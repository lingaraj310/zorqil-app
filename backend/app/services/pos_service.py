import secrets
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.exceptions import InventraError
from ..core.logging_config import trace_id_ctx
from ..models.audit import InventoryMovement
from ..models.pos import PosTransaction, PosTransactionItem
from ..models.product import Product
from ..models.rfid import Device, RfidTag
from ..schemas.pos import PosCheckoutRequest, PosTransactionIn
from .inventory_service import evaluate_stock_alerts, get_or_create_settings


def _round2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _compute_gst_split(
    line_total_incl: Decimal, gst_rate: Decimal, intra_state: bool
) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    """Compute Taxable Value + CGST/SGST (intra-state) or IGST (inter-state) from tax-inclusive INR."""
    divisor = Decimal("1.00") + (gst_rate / Decimal("100.00"))
    taxable = _round2(line_total_incl / divisor)
    total_tax = _round2(line_total_incl - taxable)
    if intra_state:
        cgst = _round2(total_tax / Decimal("2.00"))
        sgst = _round2(total_tax - cgst)
        igst = Decimal("0.00")
    else:
        cgst = Decimal("0.00")
        sgst = Decimal("0.00")
        igst = total_tax
    return taxable, cgst, sgst, igst


def record_pos_transaction(
    db: Session,
    payload: PosTransactionIn,
    cashier_username: str,
    source_channel: str = "EXTERNAL_POS_WEBHOOK",
) -> tuple[PosTransaction, bool]:
    """Idempotently record a POS sale/void, compute GST, and deduct RFID inventory."""
    existing = db.scalar(
        select(PosTransaction).where(
            PosTransaction.pos_vendor == payload.pos_vendor,
            PosTransaction.idempotency_key == payload.idempotency_key,
        )
    )
    if existing:
        return existing, True  # Idempotent replay -> no double deduction!

    setting = get_or_create_settings(db)
    intra_state = payload.customer_state.strip().lower() == setting.store_state.strip().lower()
    trace_id = trace_id_ctx.get("-")

    pos_dev = db.get(Device, "pos-counter-01")
    if pos_dev:
        pos_dev.status = "ONLINE"
        pos_dev.last_heartbeat_at = datetime.now(timezone.utc)

    tx = PosTransaction(
        invoice_id=payload.invoice_id,
        idempotency_key=payload.idempotency_key,
        pos_vendor=payload.pos_vendor,
        source_channel=source_channel,
        event_type=payload.event_type,
        payment_method=payload.payment_method,
        customer_name=payload.customer_name,
        customer_state=payload.customer_state,
        subtotal_taxable=Decimal("0.00"),
        cgst_amount=Decimal("0.00"),
        sgst_amount=Decimal("0.00"),
        igst_amount=Decimal("0.00"),
        total_amount=Decimal("0.00"),
        cashier_username=cashier_username,
        is_simulated=payload.is_simulated,
    )
    db.add(tx)
    db.flush()

    subtotal_taxable = Decimal("0.00")
    total_cgst = Decimal("0.00")
    total_sgst = Decimal("0.00")
    total_igst = Decimal("0.00")
    grand_total = Decimal("0.00")

    for line in payload.line_items:
        tag: RfidTag | None = None
        product: Product | None = None

        if line.epc:
            epc_norm = line.epc.strip().upper()
            tag = db.get(RfidTag, epc_norm)
            if not tag:
                raise InventraError("TAG_NOT_FOUND", f"EPC '{epc_norm}' not found for billing", 404)
            if tag.status == "SOLD" and payload.event_type == "SALE_COMPLETED":
                raise InventraError("TAG_ALREADY_SOLD", f"EPC '{epc_norm}' is already SOLD", 409)
            product = db.get(Product, tag.sku)
        elif line.sku:
            product = db.get(Product, line.sku.strip().upper())
        elif line.barcode:
            product = db.scalar(select(Product).where(Product.gtin_barcode == line.barcode.strip()))

        if not product:
            raise InventraError("PRODUCT_NOT_FOUND", "Line item SKU/Barcode/EPC could not be resolved", 404)

        qty = 1 if tag else line.quantity
        unit_price = line.unit_price if line.unit_price is not None else product.selling_price
        line_total = _round2(unit_price * qty)
        taxable, cgst, sgst, igst = _compute_gst_split(line_total, product.gst_rate, intra_state)

        subtotal_taxable += taxable
        total_cgst += cgst
        total_sgst += sgst
        total_igst += igst
        grand_total += line_total

        tags_to_deduct: list[RfidTag] = []
        if tag:
            tags_to_deduct = [tag]
        elif payload.event_type == "SALE_COMPLETED":
            tags_to_deduct = db.scalars(
                select(RfidTag)
                .where(RfidTag.sku == product.sku, RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE"]))
                .limit(qty)
            ).all()
            if len(tags_to_deduct) < qty:
                raise InventraError(
                    "INSUFFICIENT_STOCK",
                    f"Insufficient stock for SKU '{product.sku}' (requested {qty}, available {len(tags_to_deduct)})",
                    409,
                )

        if payload.event_type == "SALE_COMPLETED":
            for t in tags_to_deduct:
                old_status = t.status
                old_zone = t.current_zone_id
                t.status = "SOLD"
                t.current_zone_id = "G3-POS"
                db.add(
                    InventoryMovement(
                        epc=t.epc,
                        sku=t.sku,
                        event_type="SOLD_POS",
                        from_status=old_status,
                        to_status="SOLD",
                        from_zone_id=old_zone,
                        to_zone_id="G3-POS",
                        actor=cashier_username,
                        reference_id=payload.invoice_id,
                        trace_id=trace_id,
                        notes=f"POS {payload.payment_method} billing",
                        is_simulated=payload.is_simulated,
                    )
                )

        db.add(
            PosTransactionItem(
                transaction_id=tx.id,
                sku=product.sku,
                epc=tags_to_deduct[0].epc if len(tags_to_deduct) == 1 else (tag.epc if tag else None),
                product_name=product.name,
                hsn_code=product.hsn_code,
                quantity=qty,
                unit_price=unit_price,
                taxable_value=taxable,
                gst_rate=product.gst_rate,
                cgst_amount=cgst,
                sgst_amount=sgst,
                igst_amount=igst,
                line_total=line_total,
            )
        )

    tx.subtotal_taxable = subtotal_taxable
    tx.cgst_amount = total_cgst
    tx.sgst_amount = total_sgst
    tx.igst_amount = total_igst
    tx.total_amount = grand_total

    db.commit()
    db.refresh(tx)
    evaluate_stock_alerts(db)
    return tx, False


def checkout_from_terminal(db: Session, req: PosCheckoutRequest, cashier_username: str) -> PosTransaction:
    """Interactive Page 6 POS checkout helper converting EPCs/SKUs into an idempotent invoice."""
    from ..schemas.pos import PosLineItemIn

    line_items: list[PosLineItemIn] = []
    for epc in req.epcs:
        line_items.append(PosLineItemIn(epc=epc, quantity=1))
    for item in req.skus:
        line_items.append(PosLineItemIn(sku=item["sku"], quantity=int(item.get("quantity", 1))))

    if not line_items:
        raise InventraError("POS_EMPTY_CART", "Add at least one RFID EPC or SKU to checkout", 400)

    suffix = secrets.token_hex(3).upper()
    invoice_id = f"INV-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{suffix}"
    tx_in = PosTransactionIn(
        pos_vendor="INVENTRA_COUNTER_POS",
        invoice_id=invoice_id,
        idempotency_key=f"COUNTER-{invoice_id}",
        event_type="SALE_COMPLETED",
        payment_method=req.payment_method,
        customer_name=req.customer_name,
        customer_state=req.customer_state,
        line_items=line_items,
        is_simulated=req.is_simulated,
    )
    tx, _ = record_pos_transaction(db, tx_in, cashier_username=cashier_username, source_channel="COUNTER_POS")
    return tx

