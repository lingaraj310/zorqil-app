from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.exceptions import InventraError
from ..core.security import get_current_user, require_roles
from ..core.ws_manager import ws_manager
from ..models.audit import InventoryMovement, StockAlert
from ..models.product import Product
from ..schemas.inventory import AlertOut, ProductCreate, WarehouseTransferRequest
from ..services.inventory_service import (
    create_product,
    get_overview_summary,
    get_reconciliation,
    get_zone_items,
    get_zone_summaries,
    list_catalog_products,
    transfer_warehouse_to_floor,
)

router = APIRouter(prefix="/api/v1/inventory", tags=["Inventory & Zones"])


@router.get("/overview")
def overview(
    include_simulated: bool = True,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_overview_summary(db, include_simulated=include_simulated)


@router.get("/catalog")
def get_catalog(
    category: str | None = None,
    search: str | None = None,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list_catalog_products(db, category=category, search=search)


@router.get("/barcode/{barcode}")
def get_product_by_barcode(
    barcode: str,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Lookup product details by GTIN/EAN barcode or fallback SKU."""
    clean_barcode = barcode.strip()
    prod = db.scalar(select(Product).where(Product.gtin_barcode == clean_barcode).limit(1))
    if not prod:
        prod = db.get(Product, clean_barcode)
    if not prod:
        raise InventraError("PRODUCT_NOT_FOUND", f"No catalog product found for barcode '{clean_barcode}'.", 404)
    return prod


@router.post("/catalog")
async def add_catalog_product(
    payload: ProductCreate,
    _user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    prod = create_product(db, payload)
    await ws_manager.broadcast("CATALOG_UPDATED", {"sku": prod.sku})
    return prod


@router.get("/zones")
def list_zones(
    include_simulated: bool = True,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_zone_summaries(db, include_simulated=include_simulated)


@router.get("/zones/{zone_id}/items")
def zone_items(
    zone_id: str,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_zone_items(db, zone_id)


@router.get("/reconciliation")
def reconciliation(
    include_simulated: bool = True,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_reconciliation(db, include_simulated=include_simulated)


@router.get("/warehouse")
def warehouse_stock(
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_zone_items(db, "G5-WAREHOUSE")


@router.post("/warehouse/transfer")
async def transfer_stock(
    payload: WarehouseTransferRequest,
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    moved = transfer_warehouse_to_floor(db, payload.epcs, payload.target_zone_id, actor=user.username)
    await ws_manager.broadcast("STOCK_TRANSFERRED", {"count": len(moved), "target_zone_id": payload.target_zone_id})
    return {"transferred_count": len(moved), "items": moved}


@router.get("/alerts", response_model=list[AlertOut])
def list_alerts(
    only_unread: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = select(StockAlert).order_by(StockAlert.acknowledged.asc(), StockAlert.created_at.desc())
    if only_unread:
        q = q.where(StockAlert.acknowledged == False)  # noqa: E712
    return db.scalars(q.limit(100)).all()


@router.post("/alerts/{alert_id}/ack", response_model=AlertOut)
async def acknowledge_alert(
    alert_id: int,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = db.get(StockAlert, alert_id)
    if not alert:
        raise InventraError("ALERT_NOT_FOUND", f"Alert #{alert_id} not found", 404)
    alert.acknowledged = True
    db.commit()
    db.refresh(alert)
    await ws_manager.broadcast("ALERT_ACK", {"alert_id": alert_id})
    return alert


@router.get("/movements")
def list_movements(
    limit: int = 50,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return db.scalars(select(InventoryMovement).order_by(InventoryMovement.created_at.desc()).limit(limit)).all()

