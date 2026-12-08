import secrets
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.exceptions import InventraError
from ..core.logging_config import trace_id_ctx
from ..models.audit import InventoryMovement
from ..models.orders import InStoreReturn, OnlineOrder
from ..models.product import Product
from ..models.rfid import RfidTag
from ..models.zone import StoreZone
from ..schemas.orders import OnlineOrderSyncIn, ReturnCreateIn
from .inventory_service import evaluate_stock_alerts


def log_in_store_return(db: Session, payload: ReturnCreateIn, actor: str) -> InStoreReturn:
    """Log a customer return; stock stays in RETURN_IN_TRANSIT until physically received back at store."""
    epc = payload.epc.strip().upper()
    tag = db.get(RfidTag, epc)
    if not tag:
        raise InventraError("TAG_NOT_FOUND", f"EPC '{epc}' not found", 404)
    prod = db.get(Product, tag.sku)
    if not prod:
        raise InventraError("PRODUCT_NOT_FOUND", f"Product SKU '{tag.sku}' missing", 404)

    old_status = tag.status
    tag.status = "RETURN_IN_TRANSIT"
    ret_ref = f"RET-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
    ret = InStoreReturn(
        return_ref=ret_ref,
        invoice_id=payload.invoice_id,
        epc=epc,
        sku=tag.sku,
        reason=payload.reason,
        condition=payload.condition,
        refund_amount=prod.selling_price,
        status="RETURN_IN_TRANSIT",
        is_simulated=payload.is_simulated,
    )
    db.add(ret)
    db.add(
        InventoryMovement(
            epc=epc,
            sku=tag.sku,
            event_type="RETURN_LOGGED",
            from_status=old_status,
            to_status="RETURN_IN_TRANSIT",
            from_zone_id=tag.current_zone_id,
            to_zone_id="G3-POS",
            actor=actor,
            reference_id=ret_ref,
            trace_id=trace_id_ctx.get("-"),
            notes=f"Return logged ({payload.reason}); awaiting physical store arrival",
            is_simulated=payload.is_simulated,
        )
    )
    db.commit()
    db.refresh(ret)
    return ret


def receive_return_at_store(
    db: Session, return_id: int, target_zone_id: str, actor: str
) -> InStoreReturn:
    """Called when returned item physically arrives back at store -> adds back to active inventory."""
    ret = db.get(InStoreReturn, return_id)
    if not ret:
        raise InventraError("RETURN_NOT_FOUND", f"Return #{return_id} not found", 404)
    if ret.status == "RECEIVED_RESTOCKED":
        raise InventraError("RETURN_ALREADY_RESTOCKED", "Return already received and restocked", 409)
    if not db.get(StoreZone, target_zone_id):
        raise InventraError("ZONE_NOT_FOUND", f"Target zone '{target_zone_id}' not found", 404)

    tag = db.get(RfidTag, ret.epc)
    if not tag:
        raise InventraError("TAG_NOT_FOUND", f"EPC '{ret.epc}' not found", 404)

    new_status = "IN_WAREHOUSE" if target_zone_id == "G5-WAREHOUSE" else "ON_FLOOR"
    old_status = tag.status
    tag.status = new_status
    tag.current_zone_id = target_zone_id
    tag.last_seen_at = datetime.now(timezone.utc)

    ret.status = "RECEIVED_RESTOCKED"
    ret.restocked_zone_id = target_zone_id
    ret.received_at = datetime.now(timezone.utc)

    db.add(
        InventoryMovement(
            epc=tag.epc,
            sku=tag.sku,
            event_type="RESTOCKED",
            from_status=old_status,
            to_status=new_status,
            from_zone_id="G3-POS",
            to_zone_id=target_zone_id,
            actor=actor,
            reference_id=ret.return_ref,
            trace_id=trace_id_ctx.get("-"),
            notes=f"Returned item physically arrived at store and restocked to {target_zone_id}",
            is_simulated=ret.is_simulated,
        )
    )
    db.commit()
    db.refresh(ret)
    evaluate_stock_alerts(db)
    return ret


def sync_online_order(db: Session, payload: OnlineOrderSyncIn, actor: str) -> OnlineOrder:
    """Sync order from external e-commerce store and reserve/allocate an available RFID EPC."""
    existing = db.scalar(
        select(OnlineOrder).where(OnlineOrder.external_order_id == payload.external_order_id)
    )
    if existing:
        return existing

    prod = db.get(Product, payload.sku.strip().upper())
    if not prod:
        raise InventraError("SKU_NOT_FOUND", f"SKU '{payload.sku}' not found", 404)

    tag = db.scalar(
        select(RfidTag)
        .where(RfidTag.sku == prod.sku, RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE"]))
        .limit(1)
    )
    if not tag:
        raise InventraError("INSUFFICIENT_STOCK", f"No available RFID stock for SKU '{prod.sku}'", 409)

    old_status = tag.status
    old_zone = tag.current_zone_id
    tag.status = "RESERVED_ONLINE"
    tag.current_zone_id = "F2-DISPATCH"

    order = OnlineOrder(
        external_order_id=payload.external_order_id,
        platform_name=payload.platform_name,
        customer_name=payload.customer_name,
        customer_state=payload.customer_state,
        sku=prod.sku,
        epc=tag.epc,
        quantity=1,
        total_amount=prod.selling_price,
        status="SYNCED_PLACED",
        is_simulated=payload.is_simulated,
    )
    db.add(order)
    db.add(
        InventoryMovement(
            epc=tag.epc,
            sku=prod.sku,
            event_type="SOLD_ONLINE",
            from_status=old_status,
            to_status="RESERVED_ONLINE",
            from_zone_id=old_zone,
            to_zone_id="F2-DISPATCH",
            actor=actor,
            reference_id=payload.external_order_id,
            trace_id=trace_id_ctx.get("-"),
            notes=f"Synced from {payload.platform_name} for {payload.customer_name}",
            is_simulated=payload.is_simulated,
        )
    )
    db.commit()
    db.refresh(order)
    evaluate_stock_alerts(db)
    return order


def update_online_order_status(
    db: Session, order_id: int, new_status: str, target_zone_id: str, actor: str
) -> OnlineOrder:
    """Advance online order lifecycle; RETURN_RECEIVED_RESTOCKED adds back to store inventory."""
    order = db.get(OnlineOrder, order_id)
    if not order:
        raise InventraError("ORDER_NOT_FOUND", f"Online order #{order_id} not found", 404)

    allowed = {
        "PACKED",
        "SHIPPED",
        "DELIVERED",
        "RETURN_REQUESTED",
        "RETURN_RECEIVED_RESTOCKED",
    }
    if new_status not in allowed:
        raise InventraError("INVALID_STATUS", f"Unsupported order status '{new_status}'", 400)

    now = datetime.now(timezone.utc)
    tag = db.get(RfidTag, order.epc) if order.epc else None

    if tag:
        old_tag_status = tag.status
        if new_status in ("SHIPPED", "DELIVERED"):
            tag.status = "SOLD"
        elif new_status == "RETURN_REQUESTED":
            tag.status = "RETURN_IN_TRANSIT"
        elif new_status == "RETURN_RECEIVED_RESTOCKED":
            if not db.get(StoreZone, target_zone_id):
                raise InventraError("ZONE_NOT_FOUND", f"Zone '{target_zone_id}' not found", 404)
            restock_status = "IN_WAREHOUSE" if target_zone_id == "G5-WAREHOUSE" else "ON_FLOOR"
            tag.status = restock_status
            tag.current_zone_id = target_zone_id
            tag.last_seen_at = now
            db.add(
                InventoryMovement(
                    epc=tag.epc,
                    sku=tag.sku,
                    event_type="RESTOCKED",
                    from_status=old_tag_status,
                    to_status=restock_status,
                    from_zone_id="F2-DISPATCH",
                    to_zone_id=target_zone_id,
                    actor=actor,
                    reference_id=order.external_order_id,
                    trace_id=trace_id_ctx.get("-"),
                    notes=f"Online return arrived at store -> restocked to {target_zone_id}",
                    is_simulated=order.is_simulated,
                )
            )

    order.status = new_status
    order.updated_at = now
    db.commit()
    db.refresh(order)
    evaluate_stock_alerts(db)
    return order

