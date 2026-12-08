import secrets
from datetime import datetime, timezone
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..core.exceptions import InventraError
from ..core.logging_config import trace_id_ctx
from ..models.audit import InventoryMovement, StockAlert
from ..models.product import Product
from ..models.rfid import Device, RfidObservation, RfidTag, ScanSession
from ..models.zone import StoreZone
from ..schemas.rfid import EncodeTagRequest, ObservationBatchIn, ScanSessionCreate
from .inventory_service import evaluate_stock_alerts, get_or_create_settings


def generate_sgtin_epc(seq_hint: int | None = None) -> str:
    """Generate a valid 24-hex (96-bit) GS1 SGTIN-style EPC identifier."""
    suffix = secrets.token_hex(4).upper() if seq_hint is None else f"{seq_hint:08X}"
    return f"E280117000000201{suffix}"


def encode_tags(db: Session, payload: EncodeTagRequest, actor: str) -> list[RfidTag]:
    product = db.get(Product, payload.sku)
    if not product:
        raise InventraError("SKU_NOT_FOUND", f"Product SKU '{payload.sku}' does not exist", 404)
    zone = db.get(StoreZone, payload.zone_id)
    if not zone:
        raise InventraError("ZONE_NOT_FOUND", f"Zone '{payload.zone_id}' does not exist", 404)

    if payload.epc and payload.count > 1:
        raise InventraError(
            "INVALID_BATCH_WITH_EPC",
            "Cannot assign one specific EPC across multiple tags; leave EPC blank for batch SGTIN generation.",
            400,
        )

    trace_id = trace_id_ctx.get("-")
    created: list[RfidTag] = []
    for idx in range(payload.count):
        if payload.epc and idx == 0:
            epc = payload.epc.strip().upper()
            existing = db.get(RfidTag, epc)
            if existing:
                raise InventraError(
                    "EPC_ALREADY_REGISTERED",
                    f"EPC '{epc}' is already bound to SKU '{existing.sku}' ({existing.current_zone_id}, {existing.status}).",
                    409,
                )
        else:
            epc = generate_sgtin_epc()
            while db.get(RfidTag, epc):
                epc = generate_sgtin_epc()

        tag = RfidTag(
            epc=epc,
            sku=product.sku,
            status=payload.status,
            current_zone_id=zone.zone_id,
            is_simulated=payload.is_simulated,
        )
        db.add(tag)
        db.execute(
            update(RfidObservation)
            .where(RfidObservation.epc == epc, RfidObservation.matched_known_tag == False)  # noqa: E712
            .values(matched_known_tag=True)
        )
        db.add(
            InventoryMovement(
                epc=epc,
                sku=product.sku,
                event_type="ENCODED",
                from_status=None,
                to_status=payload.status,
                from_zone_id=None,
                to_zone_id=zone.zone_id,
                actor=actor,
                trace_id=trace_id,
                notes=f"EPC encoded onto {product.name} ({product.size})",
                is_simulated=payload.is_simulated,
            )
        )
        created.append(tag)

    db.commit()
    for t in created:
        db.refresh(t)
    evaluate_stock_alerts(db)
    return created


def start_scan_session(db: Session, payload: ScanSessionCreate, staff_username: str) -> ScanSession:
    if not db.get(StoreZone, payload.zone_id):
        raise InventraError("ZONE_NOT_FOUND", f"Zone '{payload.zone_id}' does not exist", 404)
    session_id = f"sess_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(2)}"
    sess = ScanSession(
        session_id=session_id,
        device_id=payload.device_id,
        zone_id=payload.zone_id,
        staff_username=staff_username,
        status="ACTIVE",
        is_simulated=payload.is_simulated,
    )
    db.add(sess)

    dev = db.get(Device, payload.device_id)
    if dev:
        dev.status = "ONLINE"
        dev.last_heartbeat_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(sess)
    return sess


def close_scan_session(db: Session, session_id: str) -> ScanSession:
    sess = db.get(ScanSession, session_id)
    if not sess:
        raise InventraError("SESSION_NOT_FOUND", f"Scan session '{session_id}' not found", 404)
    sess.status = "COMPLETED"
    sess.ended_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sess)
    return sess


def ingest_observation_batch(db: Session, batch: ObservationBatchIn, actor: str) -> dict:
    """Ingest handheld ESP32-S3 + CHAFON MU910-M observation batch with idempotency & RSSI filtering."""
    setting = get_or_create_settings(db)
    is_sim = batch.source_mode == "SIMULATION"
    trace_id = trace_id_ctx.get("-")
    now = datetime.now(timezone.utc)

    sess = db.get(ScanSession, batch.session_id)
    if not sess:
        sess = ScanSession(
            session_id=batch.session_id,
            device_id=batch.device_id,
            zone_id=batch.zone_id,
            staff_username=actor,
            status="ACTIVE",
            is_simulated=is_sim,
        )
        db.add(sess)
        db.flush()

    dev = db.get(Device, batch.device_id)
    if not dev:
        dev = Device(
            device_id=batch.device_id,
            name="Handheld RFID Reader",
            device_type="HANDHELD_ESP32",
            hardware_model=batch.reader_model,
            status="ONLINE",
            last_heartbeat_at=now,
        )
        db.add(dev)
    else:
        dev.status = "ONLINE"
        dev.last_heartbeat_at = now

    processed = []
    skipped_duplicate_batch = 0
    stray_count = 0
    mismatch_count = 0
    raw_hits = 0

    existing_session_epcs = set(
        db.scalars(
            select(RfidObservation.epc).where(
                RfidObservation.session_id == batch.session_id,
                RfidObservation.stray_filtered == False,  # noqa: E712
            )
        ).all()
    )

    seen_in_batch: set[str] = set()
    for item in batch.observations:
        if item.epc in seen_in_batch:
            raw_hits += item.read_count
            skipped_duplicate_batch += 1
            continue
        seen_in_batch.add(item.epc)

        dup = db.scalar(
            select(RfidObservation).where(
                RfidObservation.device_id == batch.device_id,
                RfidObservation.batch_id == batch.batch_id,
                RfidObservation.epc == item.epc,
            )
        )
        if dup:
            skipped_duplicate_batch += 1
            continue

        raw_hits += item.read_count
        stray_filtered = item.rssi_dbm < setting.min_rssi_threshold_dbm
        if stray_filtered:
            stray_count += 1

        tag = db.get(RfidTag, item.epc)
        matched_known = tag is not None
        zone_mismatch = False

        if tag and not stray_filtered:
            if tag.current_zone_id != batch.zone_id:
                zone_mismatch = True
                mismatch_count += 1
                db.add(
                    StockAlert(
                        alert_type="ZONE_MISMATCH",
                        severity="WARNING",
                        title=f"Misplaced Tag Detected: {tag.epc[-8:]}",
                        message=f"EPC {tag.epc} (SKU {tag.sku}) expected in {tag.current_zone_id} but scanned in {batch.zone_id} (RSSI {item.rssi_dbm} dBm).",
                        sku=tag.sku,
                        zone_id=batch.zone_id,
                        is_simulated=is_sim,
                    )
                )
            tag.last_rssi = item.rssi_dbm
            tag.last_seen_at = item.observed_at_utc or now
            if tag.status == "ENCODED":
                tag.status = "IN_WAREHOUSE" if batch.zone_id == "G5-WAREHOUSE" else "ON_FLOOR"
            db.add(
                InventoryMovement(
                    epc=tag.epc,
                    sku=tag.sku,
                    event_type="SCANNED",
                    from_status=tag.status,
                    to_status=tag.status,
                    from_zone_id=tag.current_zone_id,
                    to_zone_id=batch.zone_id,
                    actor=batch.device_id,
                    reference_id=batch.session_id,
                    trace_id=trace_id,
                    notes=f"RSSI {item.rssi_dbm} dBm, reads={item.read_count}",
                    is_simulated=is_sim,
                )
            )
            existing_session_epcs.add(item.epc)

        obs = RfidObservation(
            session_id=batch.session_id,
            device_id=batch.device_id,
            batch_id=batch.batch_id,
            epc=item.epc,
            zone_id=batch.zone_id,
            rssi_dbm=item.rssi_dbm,
            read_count=item.read_count,
            matched_known_tag=matched_known,
            zone_mismatch=zone_mismatch,
            stray_filtered=stray_filtered,
            is_simulated=is_sim,
            observed_at_utc=item.observed_at_utc or now,
        )
        db.add(obs)
        processed.append(
            {
                "epc": item.epc,
                "sku": tag.sku if tag else "UNREGISTERED",
                "rssi_dbm": item.rssi_dbm,
                "read_count": item.read_count,
                "zone_id": batch.zone_id,
                "matched_known_tag": matched_known,
                "zone_mismatch": zone_mismatch,
                "stray_filtered": stray_filtered,
                "is_simulated": is_sim,
            }
        )

    sess.raw_read_count += raw_hits
    sess.filtered_stray_count += stray_count
    sess.unique_epc_count = len(existing_session_epcs)
    sess.duplicate_read_count = max(0, sess.raw_read_count - sess.unique_epc_count)

    db.commit()
    db.refresh(sess)

    return {
        "session_id": sess.session_id,
        "batch_id": batch.batch_id,
        "accepted_count": len(processed),
        "skipped_duplicate_batch": skipped_duplicate_batch,
        "stray_filtered_count": stray_count,
        "zone_mismatch_count": mismatch_count,
        "session": {
            "session_id": sess.session_id,
            "raw_read_count": sess.raw_read_count,
            "unique_epc_count": sess.unique_epc_count,
            "duplicate_read_count": sess.duplicate_read_count,
            "filtered_stray_count": sess.filtered_stray_count,
        },
        "observations": processed,
    }
