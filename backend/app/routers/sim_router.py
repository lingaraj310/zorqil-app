from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import require_roles
from ..core.ws_manager import ws_manager
from ..services.simulator_service import (
    purge_simulation_data,
    simulate_external_online_order,
    simulate_handheld_sweep,
    simulate_pos_sale,
)

router = APIRouter(prefix="/api/v1/sim", tags=["Prototype Simulator (Isolated)"])


class SimSweepIn(BaseModel):
    zone_id: str = "G1-SHIRTS"
    tag_count: int = Field(default=12, ge=1, le=50)
    include_stray_noise: bool = True


class SimPosIn(BaseModel):
    count: int = Field(default=1, ge=1, le=10)
    payment_method: str = "UPI"


@router.post("/handheld-sweep")
async def run_sim_sweep(
    payload: SimSweepIn,
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    res = simulate_handheld_sweep(
        db,
        zone_id=payload.zone_id,
        tag_count=payload.tag_count,
        include_stray_noise=payload.include_stray_noise,
        actor=user.username,
    )
    await ws_manager.broadcast("RFID_SCAN_BATCH", res)
    return res


@router.post("/pos-sale")
async def run_sim_pos(
    payload: SimPosIn,
    user=Depends(require_roles(["manager", "cashier"])),
    db: Session = Depends(get_db),
):
    tx = simulate_pos_sale(db, count=payload.count, payment_method=payload.payment_method, actor=user.username)
    await ws_manager.broadcast(
        "POS_SALE_COMPLETED",
        {
            "invoice_id": tx.invoice_id,
            "total_amount": float(tx.total_amount),
            "payment_method": tx.payment_method,
            "is_simulated": True,
        },
    )
    return {"invoice_id": tx.invoice_id, "total_amount": float(tx.total_amount), "is_simulated": True}


@router.post("/online-order")
async def run_sim_online_order(
    user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    order = simulate_external_online_order(db, actor=user.username)
    await ws_manager.broadcast(
        "ONLINE_ORDER_SYNCED",
        {"external_order_id": order.external_order_id, "sku": order.sku, "is_simulated": True},
    )
    return order


@router.post("/purge")
async def purge_sim(
    _user=Depends(require_roles(["manager"])),
    db: Session = Depends(get_db),
):
    summary = purge_simulation_data(db)
    await ws_manager.broadcast("SIMULATION_PURGED", summary)
    return summary

