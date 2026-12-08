from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..core.ws_manager import ws_manager
from ..models.orders import InStoreReturn, OnlineOrder
from ..schemas.orders import (
    InStoreReturnOut,
    OnlineOrderOut,
    OnlineOrderStatusIn,
    OnlineOrderSyncIn,
    ReturnCreateIn,
    ReturnReceiveIn,
)
from ..services.orders_service import (
    log_in_store_return,
    receive_return_at_store,
    sync_online_order,
    update_online_order_status,
)

router = APIRouter(prefix="/api/v1", tags=["Returns & Online Orders"])


@router.get("/returns", response_model=list[InStoreReturnOut])
def list_returns(_user=Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(InStoreReturn).order_by(InStoreReturn.created_at.desc())).all()


@router.post("/returns", response_model=InStoreReturnOut)
async def create_return(
    payload: ReturnCreateIn,
    user=Depends(require_roles(["manager", "staff", "cashier"])),
    db: Session = Depends(get_db),
):
    ret = log_in_store_return(db, payload, actor=user.username)
    await ws_manager.broadcast("RETURN_LOGGED", {"return_ref": ret.return_ref, "epc": ret.epc})
    return ret


@router.post("/returns/{return_id}/receive", response_model=InStoreReturnOut)
async def confirm_return_arrival(
    return_id: int,
    payload: ReturnReceiveIn,
    user=Depends(require_roles(["manager", "staff", "cashier"])),
    db: Session = Depends(get_db),
):
    """Confirm returned garment physically arrived back at retail store -> restock into inventory."""
    ret = receive_return_at_store(db, return_id, payload.target_zone_id, actor=user.username)
    await ws_manager.broadcast(
        "RETURN_RESTOCKED",
        {"return_ref": ret.return_ref, "epc": ret.epc, "zone_id": payload.target_zone_id},
    )
    return ret


@router.get("/online-orders", response_model=list[OnlineOrderOut])
def list_online_orders(_user=Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(OnlineOrder).order_by(OnlineOrder.ordered_at.desc())).all()


@router.post("/online-orders/sync", response_model=OnlineOrderOut)
async def sync_external_order(
    payload: OnlineOrderSyncIn,
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    order = sync_online_order(db, payload, actor=user.username)
    await ws_manager.broadcast(
        "ONLINE_ORDER_SYNCED",
        {"external_order_id": order.external_order_id, "sku": order.sku, "epc": order.epc},
    )
    return order


@router.patch("/online-orders/{order_id}/status", response_model=OnlineOrderOut)
async def advance_online_order(
    order_id: int,
    payload: OnlineOrderStatusIn,
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    order = update_online_order_status(
        db, order_id, payload.status, payload.target_zone_id, actor=user.username
    )
    await ws_manager.broadcast(
        "ONLINE_ORDER_UPDATED",
        {"external_order_id": order.external_order_id, "status": order.status},
    )
    return order

