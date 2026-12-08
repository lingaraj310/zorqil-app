from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..core.database import get_db
from ..core.exceptions import InventraError
from ..core.security import get_current_user, require_roles, verify_pos_webhook_or_user
from ..core.ws_manager import ws_manager
from ..models.pos import PosTransaction
from ..models.rfid import RfidTag
from ..schemas.orders import ReturnCreateIn
from ..schemas.pos import PosCheckoutRequest, PosReturnWebhookIn, PosTransactionIn, PosTransactionOut
from ..services.orders_service import log_in_store_return
from ..services.pos_service import checkout_from_terminal, record_pos_transaction

router = APIRouter(prefix="/api/v1/pos", tags=["Point of Sale (POS)"])


@router.get("/transactions", response_model=list[PosTransactionOut])
def list_pos_transactions(
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(PosTransaction)
        .options(selectinload(PosTransaction.items))
        .order_by(PosTransaction.completed_at_utc.desc())
        .limit(50)
    ).all()


@router.post("/transactions")
async def ingest_external_pos_transaction(
    payload: PosTransactionIn,
    actor=Depends(verify_pos_webhook_or_user),
    db: Session = Depends(get_db),
):
    """Receive completed sale invoice from external POS webhook/connector with idempotency."""
    tx, is_replay = record_pos_transaction(
        db, payload, cashier_username=actor["actor"], source_channel="EXTERNAL_POS_WEBHOOK"
    )
    if not is_replay:
        await ws_manager.broadcast(
            "POS_SALE_COMPLETED",
            {
                "invoice_id": tx.invoice_id,
                "total_amount": float(tx.total_amount),
                "payment_method": tx.payment_method,
                "source_channel": tx.source_channel,
                "is_simulated": tx.is_simulated,
            },
        )
    return {"idempotent_replay": is_replay, "transaction": PosTransactionOut.model_validate(tx)}


@router.post("/checkout", response_model=PosTransactionOut)
async def terminal_checkout(
    payload: PosCheckoutRequest,
    user=Depends(require_roles(["manager", "cashier", "staff"])),
    db: Session = Depends(get_db),
):
    """Interactive POS Billing Counter checkout (scans EPCs -> deducts stock -> GST invoice)."""
    tx = checkout_from_terminal(db, payload, cashier_username=user.username)
    await ws_manager.broadcast(
        "POS_SALE_COMPLETED",
        {
            "invoice_id": tx.invoice_id,
            "total_amount": float(tx.total_amount),
            "payment_method": tx.payment_method,
            "source_channel": tx.source_channel,
            "is_simulated": tx.is_simulated,
        },
    )
    return tx


@router.post("/returns")
async def pos_return_webhook(
    payload: PosReturnWebhookIn,
    actor=Depends(verify_pos_webhook_or_user),
    db: Session = Depends(get_db),
):
    epc = payload.epc
    if not epc and payload.sku:
        sold_tag = db.scalar(
            select(RfidTag).where(RfidTag.sku == payload.sku.upper(), RfidTag.status == "SOLD").limit(1)
        )
        if not sold_tag:
            raise InventraError("SOLD_TAG_NOT_FOUND", f"No SOLD EPC found for SKU '{payload.sku}'", 404)
        epc = sold_tag.epc
    if not epc:
        raise InventraError("EPC_REQUIRED", "Provide epc or sku for POS return", 400)

    ret = log_in_store_return(
        db,
        ReturnCreateIn(
            invoice_id=payload.invoice_id,
            epc=epc,
            reason=payload.reason,
            condition=payload.condition,
            is_simulated=payload.is_simulated,
        ),
        actor=actor["actor"],
    )
    await ws_manager.broadcast("RETURN_LOGGED", {"return_ref": ret.return_ref, "epc": ret.epc})
    return ret

