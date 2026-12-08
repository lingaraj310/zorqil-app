import random
import secrets
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.exceptions import InventraError
from ..models.audit import InventoryMovement, StockAlert
from ..models.orders import InStoreReturn, OnlineOrder
from ..models.pos import PosTransaction, PosTransactionItem
from ..models.rfid import RfidObservation, RfidTag, ScanSession
from ..schemas.orders import OnlineOrderSyncIn
from ..schemas.pos import PosCheckoutRequest
from ..schemas.rfid import ObservationBatchIn, ObservationItemIn, ScanSessionCreate
from .inventory_service import evaluate_stock_alerts
from .orders_service import sync_online_order
from .pos_service import checkout_from_terminal
from .rfid_service import ingest_observation_batch, start_scan_session


def ensure_prototype_mode() -> None:
    if settings.ENV_MODE.lower() == "production":
        raise InventraError(
            "SIMULATOR_DISABLED_IN_PRODUCTION",
            "Simulation endpoints are blocked when ENV_MODE=production",
            403,
        )


def simulate_handheld_sweep(
    db: Session,
    zone_id: str,
    tag_count: int = 12,
    include_stray_noise: bool = True,
    actor: str = "sim-operator",
) -> dict:
    """Simulate a CHAFON MU910-M + ESP32-S3 handheld RFID sweep in a zone."""
    ensure_prototype_mode()
    sess = start_scan_session(
        db, ScanSessionCreate(device_id="esp32s3-handheld-01", zone_id=zone_id, is_simulated=True), actor
    )
    zone_tags = db.scalars(
        select(RfidTag).where(RfidTag.current_zone_id == zone_id, RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE"])).limit(tag_count)
    ).all()

    observations: list[ObservationItemIn] = []
    for t in zone_tags:
        observations.append(
            ObservationItemIn(
                epc=t.epc,
                rssi_dbm=random.randint(-61, -41),
                read_count=random.randint(2, 9),
            )
        )

    if include_stray_noise:
        other_tag = db.scalar(
            select(RfidTag).where(RfidTag.current_zone_id != zone_id, RfidTag.status == "ON_FLOOR").limit(1)
        )
        if other_tag:
            observations.append(
                ObservationItemIn(epc=other_tag.epc, rssi_dbm=-76, read_count=1)  # filtered as stray noise!
            )

    if not observations:
        return {"session_id": sess.session_id, "accepted_count": 0, "observations": [], "note": "No active tags in zone"}

    result = ingest_observation_batch(
        db,
        ObservationBatchIn(
            device_id="esp32s3-handheld-01",
            reader_model="CHAFON-MU910-M (SIM)",
            session_id=sess.session_id,
            batch_id=f"sim-batch-{secrets.token_hex(4)}",
            zone_id=zone_id,
            source_mode="SIMULATION",
            observations=observations,
        ),
        actor=actor,
    )
    return result


def simulate_pos_sale(db: Session, count: int = 1, payment_method: str = "UPI", actor: str = "sim-cashier"):
    ensure_prototype_mode()
    tags = db.scalars(select(RfidTag).where(RfidTag.status == "ON_FLOOR").limit(count)).all()
    if not tags:
        raise InventraError("NO_FLOOR_STOCK", "No ON_FLOOR items available to simulate POS checkout", 409)
    return checkout_from_terminal(
        db,
        PosCheckoutRequest(
            epcs=[t.epc for t in tags],
            payment_method=payment_method,
            customer_name="Simulated Retail Shopper",
            customer_state="Karnataka",
            is_simulated=True,
        ),
        cashier_username=actor,
    )


def simulate_external_online_order(db: Session, actor: str = "sim-ecomm"):
    ensure_prototype_mode()
    tag = db.scalar(select(RfidTag).where(RfidTag.status == "ON_FLOOR").limit(1))
    if not tag:
        raise InventraError("NO_FLOOR_STOCK", "No ON_FLOOR items available for simulated online order", 409)
    return sync_online_order(
        db,
        OnlineOrderSyncIn(
            external_order_id=f"WEB-{secrets.token_hex(3).upper()}",
            platform_name="Shopify India (SIM)",
            customer_name="Aarav Sharma (SIM)",
            customer_state="Maharashtra",
            sku=tag.sku,
            quantity=1,
            is_simulated=True,
        ),
        actor=actor,
    )


def purge_simulation_data(db: Session) -> dict:
    """Delete all is_simulated=True rows cleanly before physical hardware field trial."""
    obs_del = db.execute(delete(RfidObservation).where(RfidObservation.is_simulated == True)).rowcount  # noqa: E712
    sess_del = db.execute(delete(ScanSession).where(ScanSession.is_simulated == True)).rowcount  # noqa: E712
    sim_tx_ids = db.scalars(select(PosTransaction.id).where(PosTransaction.is_simulated == True)).all()  # noqa: E712
    if sim_tx_ids:
        db.execute(delete(PosTransactionItem).where(PosTransactionItem.transaction_id.in_(sim_tx_ids)))
    tx_del = db.execute(delete(PosTransaction).where(PosTransaction.is_simulated == True)).rowcount  # noqa: E712
    ret_del = db.execute(delete(InStoreReturn).where(InStoreReturn.is_simulated == True)).rowcount  # noqa: E712
    ord_del = db.execute(delete(OnlineOrder).where(OnlineOrder.is_simulated == True)).rowcount  # noqa: E712
    mov_del = db.execute(delete(InventoryMovement).where(InventoryMovement.is_simulated == True)).rowcount  # noqa: E712
    alt_del = db.execute(delete(StockAlert).where(StockAlert.is_simulated == True)).rowcount  # noqa: E712
    tag_del = db.execute(delete(RfidTag).where(RfidTag.is_simulated == True)).rowcount  # noqa: E712
    db.commit()
    evaluate_stock_alerts(db)
    return {
        "purged_observations": obs_del,
        "purged_sessions": sess_del,
        "purged_pos_transactions": tx_del,
        "purged_returns": ret_del,
        "purged_online_orders": ord_del,
        "purged_movements": mov_del,
        "purged_alerts": alt_del,
        "purged_tags": tag_del,
    }

