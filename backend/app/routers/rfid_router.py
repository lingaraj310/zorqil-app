from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import get_current_user, require_roles, verify_device_or_user
from ..core.ws_manager import ws_manager
from ..models.product import Product
from ..models.rfid import RfidObservation, RfidTag, ScanSession
from ..schemas.rfid import EncodeTagRequest, ObservationBatchIn, ObservationOut, ScanSessionCreate, ScanSessionOut
from ..services.rfid_service import close_scan_session, encode_tags, ingest_observation_batch, start_scan_session

router = APIRouter(prefix="/api/v1/rfid", tags=["RFID Hardware & Scanning"])


@router.post("/encode")
async def encode_rfid_tags(
    payload: EncodeTagRequest,
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    tags = encode_tags(db, payload, actor=user.username)
    await ws_manager.broadcast(
        "TAG_ENCODED",
        {"sku": payload.sku, "count": len(tags), "zone_id": payload.zone_id, "epcs": [t.epc for t in tags]},
    )
    return {
        "encoded_count": len(tags),
        "tags": [{"epc": t.epc, "sku": t.sku, "status": t.status, "zone_id": t.current_zone_id} for t in tags],
    }


@router.post("/scan-sessions", response_model=ScanSessionOut)
async def create_scan_session(
    payload: ScanSessionCreate,
    actor=Depends(verify_device_or_user),
    db: Session = Depends(get_db),
):
    sess = start_scan_session(db, payload, staff_username=actor["actor"])
    await ws_manager.broadcast(
        "SCAN_SESSION_STARTED",
        {"session_id": sess.session_id, "zone_id": sess.zone_id, "device_id": sess.device_id},
    )
    return sess


@router.post("/scan-sessions/{session_id}/close", response_model=ScanSessionOut)
async def end_scan_session(
    session_id: str,
    _actor=Depends(verify_device_or_user),
    db: Session = Depends(get_db),
):
    sess = close_scan_session(db, session_id)
    await ws_manager.broadcast("SCAN_SESSION_COMPLETED", {"session_id": sess.session_id})
    return sess


@router.get("/scan-sessions", response_model=list[ScanSessionOut])
def list_scan_sessions(
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return db.scalars(select(ScanSession).order_by(ScanSession.started_at.desc()).limit(25)).all()


@router.post("/observations")
async def post_observations(
    batch: ObservationBatchIn,
    actor=Depends(verify_device_or_user),
    db: Session = Depends(get_db),
):
    result = ingest_observation_batch(db, batch, actor=actor["actor"])
    await ws_manager.broadcast("RFID_SCAN_BATCH", result)
    return result


@router.get("/observations", response_model=list[ObservationOut])
def list_observations(
    session_id: str | None = None,
    limit: int = 80,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = select(RfidObservation).order_by(RfidObservation.observed_at_utc.desc())
    if session_id:
        q = q.where(RfidObservation.session_id == session_id)
    return db.scalars(q.limit(limit)).all()


@router.get("/tags")
def list_tags(
    status: str | None = None,
    zone_id: str | None = None,
    search: str | None = None,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = select(RfidTag).order_by(RfidTag.encoded_at.desc())
    if status and status != "ALL":
        q = q.where(RfidTag.status == status)
    if zone_id and zone_id != "ALL":
        q = q.where(RfidTag.current_zone_id == zone_id)
    tags = db.scalars(q).all()
    products = {p.sku: p for p in db.scalars(select(Product)).all()}

    term = (search or "").strip().lower()
    out = []
    for t in tags:
        prod = products.get(t.sku)
        if term and term not in t.epc.lower() and term not in t.sku.lower() and not (prod and term in prod.name.lower()):
            continue
        out.append(
            {
                "epc": t.epc,
                "sku": t.sku,
                "product_name": prod.name if prod else t.sku,
                "category": prod.category if prod else "Other",
                "size": prod.size if prod else "-",
                "color": prod.color if prod else "-",
                "selling_price": float(prod.selling_price) if prod else 0.0,
                "hsn_code": prod.hsn_code if prod else "-",
                "gst_rate": float(prod.gst_rate) if prod else 5.0,
                "status": t.status,
                "current_zone_id": t.current_zone_id,
                "last_rssi": t.last_rssi,
                "last_seen_at": t.last_seen_at,
                "encoded_at": t.encoded_at,
                "is_simulated": t.is_simulated,
            }
        )
    return out

