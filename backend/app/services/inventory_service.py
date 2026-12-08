from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..core.exceptions import InventraError
from ..core.logging_config import trace_id_ctx
from ..models.audit import InventoryMovement, StockAlert, StoreSetting
from ..models.orders import InStoreReturn, OnlineOrder
from ..models.pos import PosTransaction
from ..models.product import Product
from ..models.rfid import Device, RfidObservation, RfidTag, ScanSession
from ..models.zone import StoreZone
from ..schemas.inventory import ProductCreate

ACTIVE_STORE_STATUSES = {"ON_FLOOR", "IN_WAREHOUSE", "ENCODED"}


def get_or_create_settings(db: Session) -> StoreSetting:
    setting = db.get(StoreSetting, 1)
    if not setting:
        setting = StoreSetting(id=1)
        db.add(setting)
        db.commit()
        db.refresh(setting)
    return setting


def evaluate_stock_alerts(db: Session) -> list[StockAlert]:
    """Recompute SKU and category stock alerts against StoreSetting thresholds."""
    setting = get_or_create_settings(db)
    products = db.scalars(select(Product)).all()
    created_alerts: list[StockAlert] = []

    # Count active available units per SKU
    counts_rows = db.execute(
        select(RfidTag.sku, func.count(RfidTag.epc))
        .where(RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE"]))
        .group_by(RfidTag.sku)
    ).all()
    sku_counts = {sku: cnt for sku, cnt in counts_rows}

    category_totals: dict[str, int] = {}
    for prod in products:
        qty = sku_counts.get(prod.sku, 0)
        category_totals[prod.category] = category_totals.get(prod.category, 0) + qty

        threshold = prod.low_stock_threshold or setting.sku_low_stock_threshold
        existing = db.scalar(
            select(StockAlert).where(
                StockAlert.sku == prod.sku,
                StockAlert.acknowledged == False,  # noqa: E712
                StockAlert.alert_type.in_(["LOW_STOCK", "OUT_OF_STOCK"]),
            )
        )
        if qty == 0:
            if not existing or existing.alert_type != "OUT_OF_STOCK":
                if existing:
                    existing.acknowledged = True
                alert = StockAlert(
                    alert_type="OUT_OF_STOCK",
                    severity="CRITICAL",
                    title=f"Out of Stock: {prod.name} ({prod.size})",
                    message=f"SKU {prod.sku} has 0 units left on floor or warehouse.",
                    sku=prod.sku,
                    zone_id=prod.default_zone_id,
                )
                db.add(alert)
                created_alerts.append(alert)
        elif qty <= threshold:
            if not existing:
                alert = StockAlert(
                    alert_type="LOW_STOCK",
                    severity="WARNING",
                    title=f"Low Stock: {prod.name} ({prod.size})",
                    message=f"Only {qty} units remaining (threshold: {threshold}).",
                    sku=prod.sku,
                    zone_id=prod.default_zone_id,
                )
                db.add(alert)
                created_alerts.append(alert)
        elif existing:
            existing.acknowledged = True

    for cat, total_qty in category_totals.items():
        if total_qty <= setting.category_low_stock_threshold:
            cat_alert = db.scalar(
                select(StockAlert).where(
                    StockAlert.sku == f"CAT:{cat}",
                    StockAlert.acknowledged == False,  # noqa: E712
                )
            )
            if not cat_alert:
                alert = StockAlert(
                    alert_type="LOW_STOCK",
                    severity="WARNING",
                    title=f"Category Low Stock: {cat}",
                    message=f"Total active {cat} stock is {total_qty} (store threshold: {setting.category_low_stock_threshold}).",
                    sku=f"CAT:{cat}",
                )
                db.add(alert)
                created_alerts.append(alert)

    db.commit()
    return created_alerts


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _format_hour_label(hour: int) -> str:
    if hour == 0:
        return "12a"
    if hour < 12:
        return f"{hour}a"
    if hour == 12:
        return "12p"
    return f"{hour - 12}p"


def _build_hourly_revenue(txs: list[PosTransaction]) -> tuple[list[dict], str, float, int, int]:
    """Build hourly POS revenue buckets (10a to 9p or extended evening hour) plus today KPIs."""
    local_now = datetime.now().astimezone()
    today_date = local_now.date()
    completed = [tx for tx in txs if tx.event_type == "SALE_COMPLETED"]

    today_txs = [tx for tx in completed if _ensure_utc(tx.completed_at_utc).astimezone().date() == today_date]
    revenue_today = sum((float(tx.total_amount) for tx in today_txs), 0.0)
    orders_today = len(today_txs)
    sold_today = sum(sum(item.quantity for item in tx.items) for tx in today_txs)

    if today_txs:
        active_txs = today_txs
        prefix = "Today"
    elif completed:
        latest_date = _ensure_utc(completed[0].completed_at_utc).astimezone().date()
        active_txs = [tx for tx in completed if _ensure_utc(tx.completed_at_utc).astimezone().date() == latest_date]
        prefix = latest_date.strftime("%d %b")
    else:
        active_txs = []
        prefix = "Today"

    max_tx_hour = max(
        (_ensure_utc(tx.completed_at_utc).astimezone().hour for tx in active_txs),
        default=21,
    )
    start_hour = min([10, *(_ensure_utc(tx.completed_at_utc).astimezone().hour for tx in active_txs)]) if active_txs else 10
    start_hour = max(8, min(start_hour, 10))
    end_hour = max(21, min(23, max_tx_hour))

    buckets: dict[int, dict] = {
        h: {"hour": h, "label": _format_hour_label(h), "revenue": 0.0, "orders": 0}
        for h in range(start_hour, end_hour + 1)
    }
    for tx in active_txs:
        hr = _ensure_utc(tx.completed_at_utc).astimezone().hour
        if hr in buckets:
            buckets[hr]["revenue"] = round(buckets[hr]["revenue"] + float(tx.total_amount), 2)
            buckets[hr]["orders"] += 1

    window_label = f"{prefix} · {start_hour:02d}:00 to {end_hour:02d}:00"
    return list(buckets.values()), window_label, round(revenue_today, 2), orders_today, sold_today


def _build_weekly_revenue(
    txs: list[PosTransaction],
    online_orders: list[OnlineOrder],
) -> tuple[list[dict], float, int]:
    """Build 7-day combined POS + Online revenue and units sold series ending today."""
    today = datetime.now().astimezone().date()
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    buckets: dict[object, dict] = {
        day: {
            "date": day.isoformat(),
            "label": day.strftime("%a"),
            "pos_revenue": 0.0,
            "online_revenue": 0.0,
            "revenue": 0.0,
            "units": 0,
        }
        for day in days
    }

    for tx in txs:
        if tx.event_type != "SALE_COMPLETED":
            continue
        day = _ensure_utc(tx.completed_at_utc).astimezone().date()
        if day in buckets:
            amt = float(tx.total_amount)
            qty = sum(item.quantity for item in tx.items) or 1
            buckets[day]["pos_revenue"] = round(buckets[day]["pos_revenue"] + amt, 2)
            buckets[day]["revenue"] = round(buckets[day]["revenue"] + amt, 2)
            buckets[day]["units"] += qty

    for order in online_orders:
        if order.status == "RETURN_RECEIVED_RESTOCKED":
            continue
        day = _ensure_utc(order.ordered_at).astimezone().date()
        if day in buckets:
            amt = float(order.total_amount)
            buckets[day]["online_revenue"] = round(buckets[day]["online_revenue"] + amt, 2)
            buckets[day]["revenue"] = round(buckets[day]["revenue"] + amt, 2)
            buckets[day]["units"] += int(order.quantity or 1)

    series = list(buckets.values())
    total_rev = round(sum(d["revenue"] for d in series), 2)
    total_units = sum(d["units"] for d in series)
    return series, total_rev, total_units


def _build_monthly_financials(
    txs: list[PosTransaction],
    online_orders: list[OnlineOrder],
    products: dict[str, Product],
) -> list[dict]:
    """Build Jan-Dec monthly profit, revenue, and units breakdown for the current year."""
    current_year = datetime.now().astimezone().year
    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    buckets: dict[int, dict] = {
        m: {
            "month": m,
            "label": month_names[m - 1],
            "pos_revenue": 0.0,
            "online_revenue": 0.0,
            "pos_profit": 0.0,
            "online_profit": 0.0,
            "revenue": 0.0,
            "profit": 0.0,
            "pos_units": 0,
            "online_units": 0,
            "units": 0,
        }
        for m in range(1, 13)
    }

    for tx in txs:
        if tx.event_type != "SALE_COMPLETED":
            continue
        dt = _ensure_utc(tx.completed_at_utc).astimezone()
        if dt.year != current_year:
            continue
        b = buckets[dt.month]
        rev = float(tx.total_amount)
        cost = 0.0
        qty = 0
        for item in tx.items:
            prod = products.get(item.sku)
            item_qty = int(item.quantity or 1)
            qty += item_qty
            if prod:
                cost += float(prod.cost_price) * item_qty
        profit = max(0.0, float(tx.subtotal_taxable) - cost)
        b["pos_revenue"] = round(b["pos_revenue"] + rev, 2)
        b["pos_profit"] = round(b["pos_profit"] + profit, 2)
        b["pos_units"] += qty or 1

    for order in online_orders:
        if order.status == "RETURN_RECEIVED_RESTOCKED":
            continue
        dt = _ensure_utc(order.ordered_at).astimezone()
        if dt.year != current_year:
            continue
        b = buckets[dt.month]
        rev = float(order.total_amount)
        qty = int(order.quantity or 1)
        prod = products.get(order.sku)
        if prod:
            taxable = rev / (1.0 + float(prod.gst_rate) / 100.0)
            profit = max(0.0, taxable - float(prod.cost_price) * qty)
        else:
            profit = 0.0
        b["online_revenue"] = round(b["online_revenue"] + rev, 2)
        b["online_profit"] = round(b["online_profit"] + profit, 2)
        b["online_units"] += qty

    for b in buckets.values():
        b["revenue"] = round(b["pos_revenue"] + b["online_revenue"], 2)
        b["profit"] = round(b["pos_profit"] + b["online_profit"], 2)
        b["units"] = b["pos_units"] + b["online_units"]

    return list(buckets.values())


def _build_online_orders_summary(
    online_orders: list[OnlineOrder],
    products: dict[str, Product],
) -> dict:
    """Summarize omnichannel order fulfillment counts, revenue, and latest 5 orders."""
    status_counts = {
        "placed": sum(1 for o in online_orders if o.status == "SYNCED_PLACED"),
        "packed": sum(1 for o in online_orders if o.status == "PACKED"),
        "shipped": sum(1 for o in online_orders if o.status == "SHIPPED"),
        "delivered": sum(1 for o in online_orders if o.status == "DELIVERED"),
        "return_requested": sum(1 for o in online_orders if o.status == "RETURN_REQUESTED"),
        "restocked": sum(1 for o in online_orders if o.status == "RETURN_RECEIVED_RESTOCKED"),
    }
    net_revenue = sum(
        (float(o.total_amount) for o in online_orders if o.status != "RETURN_RECEIVED_RESTOCKED"),
        0.0,
    )
    recent = []
    for o in online_orders[:5]:
        prod = products.get(o.sku)
        recent.append({
            "id": o.id,
            "external_order_id": o.external_order_id,
            "platform_name": o.platform_name,
            "customer_name": o.customer_name,
            "customer_state": o.customer_state,
            "sku": o.sku,
            "product_name": prod.name if prod else o.sku,
            "epc": o.epc,
            "quantity": o.quantity,
            "total_amount": float(o.total_amount),
            "status": o.status,
            "ordered_at": _ensure_utc(o.ordered_at).isoformat(),
        })
    return {
        "total_orders": len(online_orders),
        "total_revenue_inr": round(net_revenue, 2),
        "status_counts": status_counts,
        "recent": recent,
    }


def _build_live_activity(
    txs: list[PosTransaction],
    returns: list[InStoreReturn],
    online_orders: list[OnlineOrder],
    movements: list[InventoryMovement],
    products: dict[str, Product],
    zones: dict[str, StoreZone],
) -> list[dict]:
    """Assemble chronological store activity items for the Overview live feed."""
    events: list[tuple[datetime, dict]] = []

    for tx in txs[:5]:
        qty = sum(item.quantity for item in tx.items) or 1
        events.append((
            _ensure_utc(tx.completed_at_utc),
            {
                "id": f"pos-{tx.id}",
                "kind": "POS",
                "tone": "emerald",
                "title": f"{qty} item{'s' if qty != 1 else ''} read at POS",
                "subtitle": f"{tx.invoice_id} · ₹{float(tx.total_amount):,.0f}",
                "timestamp": _ensure_utc(tx.completed_at_utc).isoformat(),
            },
        ))

    for ret in returns[:5]:
        prod = products.get(ret.sku)
        name = prod.name if prod else ret.sku
        is_restocked = ret.status == "RECEIVED_RESTOCKED"
        ts = _ensure_utc(ret.received_at or ret.created_at)
        events.append((
            ts,
            {
                "id": f"ret-{ret.id}",
                "kind": "RETURN",
                "tone": "amber" if is_restocked else "orange",
                "title": "Return restocked" if is_restocked else "Return awaiting review",
                "subtitle": f"{name} · {ret.reason}",
                "timestamp": ts.isoformat(),
            },
        ))

    for ord_item in online_orders[:5]:
        ts = _ensure_utc(ord_item.updated_at or ord_item.ordered_at)
        events.append((
            ts,
            {
                "id": f"online-{ord_item.id}",
                "kind": "ONLINE_ORDER",
                "tone": "blue",
                "title": f"Online order {ord_item.status.replace('_', ' ').lower()}",
                "subtitle": f"{ord_item.external_order_id} · {ord_item.platform_name} · ₹{float(ord_item.total_amount):,.0f}",
                "timestamp": ts.isoformat(),
            },
        ))

    for mv in movements[:8]:
        if mv.event_type == "SOLD_POS":
            continue
        prod = products.get(mv.sku)
        name = prod.name if prod else mv.sku
        zone_obj = zones.get(mv.to_zone_id or "")
        zone_txt = zone_obj.name if zone_obj else (mv.to_zone_id or "Floor")
        title_map = {
            "SCANNED": "Tag read streamed",
            "ENCODED": "RFID tag encoded",
            "TRANSFERRED": "Stock transferred",
            "RETURN_RESTOCKED": "Return restocked",
            "RESERVED_ONLINE": "Reserved for order",
        }
        ts = _ensure_utc(mv.created_at)
        events.append((
            ts,
            {
                "id": f"mv-{mv.id}",
                "kind": mv.event_type,
                "tone": "blue" if mv.event_type in ("SCANNED", "ENCODED") else "violet",
                "title": title_map.get(mv.event_type, mv.event_type.replace("_", " ").title()),
                "subtitle": f"{name} · {mv.to_zone_id or '—'} · {zone_txt}",
                "timestamp": ts.isoformat(),
            },
        ))

    events.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in events[:8]]


def get_overview_summary(db: Session, include_simulated: bool = True) -> dict:
    """Aggregate KPIs, till curve, zone occupancy, and live activity for Overview Page 2."""
    tag_q = select(RfidTag)
    if not include_simulated:
        tag_q = tag_q.where(RfidTag.is_simulated == False)  # noqa: E712
    tags = db.scalars(tag_q).all()

    products = {p.sku: p for p in db.scalars(select(Product)).all()}
    zones_list = db.scalars(select(StoreZone)).all()
    zones_map = {z.zone_id: z for z in zones_list}
    devices = db.scalars(select(Device)).all()

    on_floor = sum(1 for t in tags if t.status == "ON_FLOOR")
    in_warehouse = sum(1 for t in tags if t.status == "IN_WAREHOUSE")
    sold = sum(1 for t in tags if t.status == "SOLD")
    return_transit = sum(1 for t in tags if t.status == "RETURN_IN_TRANSIT")
    encoded_only = sum(1 for t in tags if t.status == "ENCODED")
    reserved_online = sum(1 for t in tags if t.status == "RESERVED_ONLINE")

    category_breakdown: dict[str, dict[str, int]] = {}
    for t in tags:
        prod = products.get(t.sku)
        cat = prod.category if prod else "Other"
        bucket = category_breakdown.setdefault(cat, {"on_floor": 0, "in_warehouse": 0, "sold": 0, "total": 0})
        bucket["total"] += 1
        if t.status == "ON_FLOOR":
            bucket["on_floor"] += 1
        elif t.status == "IN_WAREHOUSE":
            bucket["in_warehouse"] += 1
        elif t.status == "SOLD":
            bucket["sold"] += 1

    accuracy = get_reconciliation(db, include_simulated=include_simulated)
    unread_alerts = db.scalar(
        select(func.count(StockAlert.id)).where(StockAlert.acknowledged == False)  # noqa: E712
    ) or 0

    pos_q = select(PosTransaction).options(selectinload(PosTransaction.items))
    if not include_simulated:
        pos_q = pos_q.where(PosTransaction.is_simulated == False)  # noqa: E712
    txs = db.scalars(pos_q.order_by(PosTransaction.completed_at_utc.desc())).all()
    completed_txs = [tx for tx in txs if tx.event_type == "SALE_COMPLETED"]
    revenue_total = sum((float(tx.total_amount) for tx in completed_txs), 0.0)
    hourly_revenue, till_window_label, revenue_today, orders_today, sold_today = _build_hourly_revenue(txs)
    avg_order = (
        round(revenue_today / orders_today, 2)
        if orders_today > 0
        else (round(revenue_total / len(completed_txs), 2) if completed_txs else 0.0)
    )

    ret_q = select(InStoreReturn)
    if not include_simulated:
        ret_q = ret_q.where(InStoreReturn.is_simulated == False)  # noqa: E712
    returns = db.scalars(ret_q.order_by(InStoreReturn.created_at.desc())).all()
    online_q = select(OnlineOrder)
    if not include_simulated:
        online_q = online_q.where(OnlineOrder.is_simulated == False)  # noqa: E712
    online_orders = db.scalars(online_q.order_by(OnlineOrder.ordered_at.desc())).all()
    online_returns = [
        o for o in online_orders if o.status in ("RETURN_REQUESTED", "RETURN_RECEIVED_RESTOCKED")
    ]
    weekly_revenue, weekly_revenue_total, weekly_units_total = _build_weekly_revenue(txs, online_orders)
    monthly_financials = _build_monthly_financials(txs, online_orders, products)
    online_orders_summary = _build_online_orders_summary(online_orders, products)

    open_returns = sum(1 for r in returns if r.status == "RETURN_IN_TRANSIT") + sum(
        1 for o in online_returns if o.status == "RETURN_REQUESTED"
    )
    restocked_count = sum(1 for r in returns if r.status == "RECEIVED_RESTOCKED") + sum(
        1 for o in online_returns if o.status == "RETURN_RECEIVED_RESTOCKED"
    )
    refunded_total = sum((float(r.refund_amount) for r in returns), 0.0) + sum(
        (float(o.total_amount) for o in online_returns if o.status == "RETURN_RECEIVED_RESTOCKED"),
        0.0,
    )

    last_obs_q = select(RfidObservation.observed_at_utc).order_by(RfidObservation.observed_at_utc.desc()).limit(1)
    if not include_simulated:
        last_obs_q = (
            select(RfidObservation.observed_at_utc)
            .where(RfidObservation.is_simulated == False)  # noqa: E712
            .order_by(RfidObservation.observed_at_utc.desc())
            .limit(1)
        )
    last_scan_dt = db.scalar(last_obs_q)
    if not last_scan_dt:
        last_scan_dt = db.scalar(select(ScanSession.started_at).order_by(ScanSession.started_at.desc()).limit(1))

    mov_q = select(InventoryMovement)
    if not include_simulated:
        mov_q = mov_q.where(InventoryMovement.is_simulated == False)  # noqa: E712
    recent_movements = db.scalars(mov_q.order_by(InventoryMovement.created_at.desc()).limit(15)).all()

    live_activity = _build_live_activity(txs, returns, online_orders, recent_movements, products, zones_map)

    return {
        "kpis": {
            "total_tagged": len(tags),
            "on_floor": on_floor,
            "in_warehouse": in_warehouse,
            "sold": sold,
            "sold_today": sold_today,
            "return_in_transit": return_transit,
            "reserved_online": reserved_online,
            "encoded_only": encoded_only,
            "accuracy_pct": accuracy["overall_accuracy_pct"],
            "variance_units": accuracy["missing_count"] + accuracy["misplaced_count"],
            "zones_checked": len(accuracy["per_zone"]),
            "unread_alerts": unread_alerts,
            "pos_revenue_inr": round(revenue_total, 2),
            "pos_invoice_count": len(completed_txs),
            "revenue_today_inr": revenue_today,
            "orders_today": orders_today,
            "avg_order_inr": avg_order,
            "open_returns": open_returns,
            "refunded_total_inr": round(refunded_total, 2),
            "restocked_count": restocked_count,
            "last_scan_at": _ensure_utc(last_scan_dt).isoformat() if last_scan_dt else None,
        },
        "hourly_revenue": hourly_revenue,
        "till_window_label": till_window_label,
        "weekly_revenue": weekly_revenue,
        "weekly_revenue_total": weekly_revenue_total,
        "weekly_units_total": weekly_units_total,
        "monthly_financials": monthly_financials,
        "online_orders_summary": online_orders_summary,
        "zone_reconciliation": accuracy["per_zone"],
        "live_activity": live_activity,
        "category_breakdown": category_breakdown,
        "zones": get_zone_summaries(db, include_simulated=include_simulated),
        "devices": [
            {
                "device_id": d.device_id,
                "name": d.name,
                "device_type": d.device_type,
                "hardware_model": d.hardware_model,
                "status": d.status,
                "battery_pct": d.battery_pct,
                "wifi_rssi": d.wifi_rssi,
                "last_heartbeat_at": d.last_heartbeat_at,
            }
            for d in devices
        ],
        "recent_movements": [
            {
                "id": m.id,
                "epc": m.epc,
                "sku": m.sku,
                "event_type": m.event_type,
                "from_zone_id": m.from_zone_id,
                "to_zone_id": m.to_zone_id,
                "actor": m.actor,
                "notes": m.notes,
                "is_simulated": m.is_simulated,
                "created_at": m.created_at,
            }
            for m in recent_movements
        ],
    }


def list_catalog_products(db: Session, category: str | None = None, search: str | None = None) -> list[dict]:
    q = select(Product)
    if category and category != "ALL":
        q = q.where(Product.category == category)
    products = db.scalars(q.order_by(Product.category, Product.sku)).all()
    tags = db.scalars(select(RfidTag)).all()

    counts: dict[str, dict[str, int]] = {}
    for t in tags:
        c = counts.setdefault(t.sku, {"on_floor": 0, "warehouse": 0, "sold": 0})
        if t.status == "ON_FLOOR":
            c["on_floor"] += 1
        elif t.status == "IN_WAREHOUSE":
            c["warehouse"] += 1
        elif t.status == "SOLD":
            c["sold"] += 1

    out = []
    term = (search or "").strip().lower()
    for p in products:
        if term and term not in p.sku.lower() and term not in p.name.lower() and term not in p.gtin_barcode.lower():
            continue
        c = counts.get(p.sku, {"on_floor": 0, "warehouse": 0, "sold": 0})
        out.append(
            {
                "sku": p.sku,
                "gtin_barcode": p.gtin_barcode,
                "name": p.name,
                "brand": p.brand,
                "category": p.category,
                "size": p.size,
                "color": p.color,
                "fabric": p.fabric,
                "cost_price": float(p.cost_price),
                "mrp_price": float(p.mrp_price),
                "selling_price": float(p.selling_price),
                "hsn_code": p.hsn_code,
                "gst_rate": float(p.gst_rate),
                "low_stock_threshold": p.low_stock_threshold,
                "default_zone_id": p.default_zone_id,
                "on_floor_count": c["on_floor"],
                "warehouse_count": c["warehouse"],
                "sold_count": c["sold"],
            }
        )
    return out


def create_product(db: Session, payload: ProductCreate) -> Product:
    if db.get(Product, payload.sku):
        raise InventraError("SKU_EXISTS", f"SKU '{payload.sku}' already exists", 409)
    gst_rate = payload.gst_rate
    if gst_rate is None:
        gst_rate = Decimal("5.00") if payload.selling_price <= Decimal("1000.00") else Decimal("12.00")
    product = Product(
        sku=payload.sku.strip().upper(),
        gtin_barcode=payload.gtin_barcode.strip(),
        name=payload.name.strip(),
        brand=payload.brand.strip(),
        category=payload.category.strip(),
        size=payload.size.strip(),
        color=payload.color.strip(),
        fabric=payload.fabric.strip(),
        cost_price=payload.cost_price,
        mrp_price=payload.mrp_price,
        selling_price=payload.selling_price,
        hsn_code=payload.hsn_code.strip(),
        gst_rate=gst_rate,
        low_stock_threshold=payload.low_stock_threshold,
        default_zone_id=payload.default_zone_id,
    )
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


def get_zone_summaries(db: Session, include_simulated: bool = True) -> list[dict]:
    zones = db.scalars(select(StoreZone).order_by(StoreZone.floor_number, StoreZone.zone_id)).all()
    tag_q = select(RfidTag).where(RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE", "ENCODED"]))
    if not include_simulated:
        tag_q = tag_q.where(RfidTag.is_simulated == False)  # noqa: E712
    tags = db.scalars(tag_q).all()
    products = {p.sku: p for p in db.scalars(select(Product)).all()}

    by_zone: dict[str, list[RfidTag]] = {}
    for t in tags:
        by_zone.setdefault(t.current_zone_id, []).append(t)

    result = []
    for z in zones:
        z_tags = by_zone.get(z.zone_id, [])
        shirts = sum(1 for t in z_tags if products.get(t.sku) and products[t.sku].category == "Shirt")
        pants = sum(1 for t in z_tags if products.get(t.sku) and products[t.sku].category == "Pant")
        others = len(z_tags) - shirts - pants

        if z.zone_type in ("entrance", "pos", "fitting", "dispatch"):
            health = "HEALTHY"
        elif len(z_tags) == 0:
            health = "CRITICAL"
        elif len(z_tags) <= 8:
            health = "LOW"
        else:
            health = "HEALTHY"

        result.append(
            {
                "zone_id": z.zone_id,
                "name": z.name,
                "floor_number": z.floor_number,
                "floor_label": z.floor_label,
                "zone_type": z.zone_type,
                "capacity": z.capacity,
                "pos_x": z.pos_x,
                "pos_y": z.pos_y,
                "pos_z": z.pos_z,
                "width": z.width,
                "depth": z.depth,
                "color_hex": z.color_hex,
                "active_count": len(z_tags),
                "shirts_count": shirts,
                "pants_count": pants,
                "other_count": others,
                "health_status": health,
            }
        )
    return result


def get_zone_items(db: Session, zone_id: str) -> list[dict]:
    tags = db.scalars(
        select(RfidTag)
        .where(RfidTag.current_zone_id == zone_id, RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE", "ENCODED"]))
        .order_by(RfidTag.epc)
    ).all()
    products = {p.sku: p for p in db.scalars(select(Product)).all()}
    return [
        {
            "epc": t.epc,
            "sku": t.sku,
            "name": products[t.sku].name if t.sku in products else t.sku,
            "category": products[t.sku].category if t.sku in products else "Other",
            "size": products[t.sku].size if t.sku in products else "-",
            "color": products[t.sku].color if t.sku in products else "-",
            "selling_price": float(products[t.sku].selling_price) if t.sku in products else 0.0,
            "status": t.status,
            "last_rssi": t.last_rssi,
            "last_seen_at": t.last_seen_at,
            "is_simulated": t.is_simulated,
        }
        for t in tags
    ]


def transfer_warehouse_to_floor(db: Session, epcs: list[str], target_zone_id: str, actor: str) -> list[dict]:
    zone = db.get(StoreZone, target_zone_id)
    if not zone:
        raise InventraError("ZONE_NOT_FOUND", f"Zone '{target_zone_id}' does not exist", 404)
    trace_id = trace_id_ctx.get("-")
    moved = []
    for raw_epc in epcs:
        epc = raw_epc.strip().upper()
        tag = db.get(RfidTag, epc)
        if not tag:
            raise InventraError("TAG_NOT_FOUND", f"EPC '{epc}' not found", 404)
        if tag.status == "SOLD":
            raise InventraError("TAG_SOLD", f"Cannot transfer sold EPC '{epc}'", 400)
        old_zone = tag.current_zone_id
        old_status = tag.status
        tag.current_zone_id = target_zone_id
        tag.status = "IN_WAREHOUSE" if target_zone_id == "G5-WAREHOUSE" else "ON_FLOOR"
        db.add(
            InventoryMovement(
                epc=tag.epc,
                sku=tag.sku,
                event_type="TRANSFERRED",
                from_status=old_status,
                to_status=tag.status,
                from_zone_id=old_zone,
                to_zone_id=target_zone_id,
                actor=actor,
                trace_id=trace_id,
                notes=f"Moved from {old_zone} to {target_zone_id}",
                is_simulated=tag.is_simulated,
            )
        )
        moved.append({"epc": tag.epc, "sku": tag.sku, "from_zone_id": old_zone, "to_zone_id": target_zone_id})
    db.commit()
    evaluate_stock_alerts(db)
    return moved


def get_reconciliation(db: Session, include_simulated: bool = True) -> dict:
    """Compare Expected Active Store Inventory vs Latest Handheld RFID Observations."""
    tag_q = select(RfidTag).where(RfidTag.status.in_(["ON_FLOOR", "IN_WAREHOUSE"]))
    if not include_simulated:
        tag_q = tag_q.where(RfidTag.is_simulated == False)  # noqa: E712
    expected_tags = db.scalars(tag_q).all()
    products = {p.sku: p for p in db.scalars(select(Product)).all()}

    obs_q = select(RfidObservation).where(RfidObservation.stray_filtered == False)  # noqa: E712
    if not include_simulated:
        obs_q = obs_q.where(RfidObservation.is_simulated == False)  # noqa: E712
    observations = db.scalars(obs_q.order_by(RfidObservation.observed_at_utc.desc())).all()

    latest_obs_by_epc: dict[str, RfidObservation] = {}
    for obs in observations:
        if obs.epc not in latest_obs_by_epc:
            latest_obs_by_epc[obs.epc] = obs

    matched = 0
    missing_items = []
    misplaced_items = []
    zone_stats: dict[str, dict[str, int]] = {}

    for tag in expected_tags:
        zs = zone_stats.setdefault(tag.current_zone_id, {"expected": 0, "scanned": 0, "matched": 0, "missing": 0, "misplaced": 0})
        zs["expected"] += 1
        obs = latest_obs_by_epc.get(tag.epc)
        prod = products.get(tag.sku)
        if not obs:
            zs["missing"] += 1
            missing_items.append(
                {
                    "epc": tag.epc,
                    "sku": tag.sku,
                    "name": prod.name if prod else tag.sku,
                    "expected_zone": tag.current_zone_id,
                    "last_seen_at": tag.last_seen_at,
                }
            )
        elif obs.zone_id != tag.current_zone_id:
            zs["scanned"] += 1
            zs["misplaced"] += 1
            misplaced_items.append(
                {
                    "epc": tag.epc,
                    "sku": tag.sku,
                    "name": prod.name if prod else tag.sku,
                    "expected_zone": tag.current_zone_id,
                    "scanned_zone": obs.zone_id,
                    "rssi_dbm": obs.rssi_dbm,
                }
            )
        else:
            zs["scanned"] += 1
            zs["matched"] += 1
            matched += 1

    total_expected = len(expected_tags)
    scanned_total = matched + len(misplaced_items)
    overall_pct = round((matched / total_expected) * 100, 2) if total_expected > 0 else 100.0

    per_zone = []
    for z_id, s in sorted(zone_stats.items()):
        acc = round((s["matched"] / s["expected"]) * 100, 2) if s["expected"] > 0 else 100.0
        per_zone.append({"zone_id": z_id, **s, "accuracy_pct": acc})

    return {
        "total_expected": total_expected,
        "total_scanned_present": scanned_total,
        "matched_count": matched,
        "missing_count": len(missing_items),
        "misplaced_count": len(misplaced_items),
        "overall_accuracy_pct": overall_pct,
        "pilot_target_pct": 99.2,
        "pilot_pass": overall_pct >= 99.2,
        "per_zone": per_zone,
        "missing_items": missing_items[:50],
        "misplaced_items": misplaced_items[:50],
    }

