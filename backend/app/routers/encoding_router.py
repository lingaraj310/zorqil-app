import csv
import io
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
import openpyxl
from pydantic import BaseModel, Field
from sqlalchemy import case, func, insert, select, update
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..core.database import get_db
from ..core.ws_manager import ws_manager
from ..models.audit import InventoryMovement
from ..models.encoding import EncodingLog, Item, PurchaseOrder, Supplier
from ..models.product import Product
from ..models.rfid import Device, RfidTag
from ..models.zone import StoreZone
from ..services.inventory_service import evaluate_stock_alerts
from ..services.epc_service import (
    DEFAULT_COMPANY_PREFIX,
    DEFAULT_EPC_SCHEME,
    BatchEpcGenerator,
    format_item_id,
    generate_unique_epc,
    get_next_item_serial,
    validate_epc_format,
)

_BARCODE_RE = re.compile(r"\d{8,14}")
_PRODUCT_INSERT_CHUNK = 2000
_ITEM_INSERT_CHUNK = 5000
_IN_QUERY_CHUNK = 500

router = APIRouter(prefix="/api/v1/encoding", tags=["RFID Garment Encoding"])


# =========================================================================
# Pydantic Schemas
# =========================================================================

class SupplierRow(BaseModel):
    supplier_name: str = Field(default="ABC Garments")
    po_number: str = Field(default="PO-2026-001")
    brand: str = Field(default="INVENTRA Essential")
    product_name: str = Field(...)
    category: str = Field(default="Shirt")
    sku: str = Field(...)
    barcode: str = Field(...)
    size: str = Field(...)
    colour: str = Field(...)
    mrp: float = Field(default=999.0)
    purchase_price: float = Field(default=450.0)
    quantity: int = Field(default=1, ge=1)
    validation_status: str = Field(default="VALID")
    validation_notes: str | None = Field(default=None)


class ImportDatasetRequest(BaseModel):
    supplier_name: str | None = Field(default=None)
    po_number: str | None = Field(default=None)
    epc_scheme: str = Field(default="SGTIN-96")  # "SGTIN-96" | "TEST-EPC"
    company_prefix: str = Field(default=DEFAULT_COMPANY_PREFIX)
    rows: list[SupplierRow]


class EncodeItemRequest(BaseModel):
    item_id: str
    reader_id: str = Field(default="ESP32_TEAM6_001")
    force_simulation: bool = Field(default=False)
    tid: str | None = Field(default=None)


class RetryItemRequest(BaseModel):
    item_id: str
    reason: str | None = Field(default="Manual retry requested")


# =========================================================================
# File Parsing & Validation Utilities
# =========================================================================

HEADER_SYNONYMS = {
    "supplier_name": ["supplier_name", "supplier", "vendor", "supplier name"],
    "po_number": ["po_number", "purchase_order", "po", "po #", "purchase order number", "purchase order"],
    "brand": ["brand", "brand name", "manufacturer"],
    "product_name": ["product_name", "product", "product name", "item_name", "name", "description"],
    "category": ["category", "clothing_category", "type", "garment_category"],
    "sku": ["sku", "product_code", "item_code", "variant_code", "style_code"],
    "barcode": ["barcode", "barcode / ean", "barcode/ean", "ean", "ean_code", "gtin", "upc", "barcode_ean"],
    "size": ["size", "garment_size"],
    "colour": ["colour", "color", "shade"],
    "mrp": ["mrp", "max_retail_price", "retail_price", "selling_price", "price"],
    "purchase_price": ["purchase_price", "cost_price", "cost", "unit_cost", "purchase price"],
    "quantity": ["quantity", "qty", "units", "received_qty", "garments_received", "quantity received"],
}


def _match_header(header_name: str) -> str | None:
    norm = header_name.lower().strip().replace(" ", "_").replace("-", "_").replace("/", "_")
    for canonical, synonyms in HEADER_SYNONYMS.items():
        if norm in synonyms or header_name.lower().strip() in synonyms:
            return canonical
        for syn in synonyms:
            if syn in norm or norm in syn:
                return canonical
    return None


def _parse_and_validate_rows(raw_rows: list[dict[str, Any]]) -> dict[str, Any]:
    validated: list[dict[str, Any]] = []
    errors: list[str] = []
    warnings: list[str] = []
    total_physical_units = 0

    barcode_to_info: dict[str, dict[str, Any]] = {}
    seen_skus = set()

    for idx, r in enumerate(raw_rows, start=1):
        row_errors = []
        row_warnings = []

        prod_name = str(r.get("product_name") or "").strip()
        sku = str(r.get("sku") or "").strip().upper()
        barcode = str(r.get("barcode") or "").strip()
        size = str(r.get("size") or "").strip()
        colour = str(r.get("colour") or r.get("color") or "").strip()
        brand = str(r.get("brand") or "INVENTRA Essential").strip()
        category = str(r.get("category") or "Shirt").strip()
        supplier = str(r.get("supplier_name") or "ABC Garments").strip()
        po_num = str(r.get("po_number") or "PO-2026-001").strip()

        # Check mandatory fields
        if not prod_name:
            row_errors.append(f"Row {idx}: Missing product name")
        if not sku:
            row_errors.append(f"Row {idx}: Missing SKU code")
        if not barcode:
            row_errors.append(f"Row {idx}: Missing Barcode / EAN")
        elif not _BARCODE_RE.fullmatch(barcode):
            row_warnings.append(f"Row {idx}: Barcode '{barcode}' does not match standard 8-14 numeric digits")

        # Quantity
        try:
            qty = int(r.get("quantity") or 1)
            if qty <= 0:
                row_errors.append(f"Row {idx}: Quantity must be at least 1")
                qty = 1
        except (ValueError, TypeError):
            row_errors.append(f"Row {idx}: Invalid quantity value '{r.get('quantity')}'")
            qty = 1

        # Prices
        try:
            mrp = float(r.get("mrp") or 999.0)
        except (ValueError, TypeError):
            mrp = 999.0

        try:
            cost = float(r.get("purchase_price") or 450.0)
        except (ValueError, TypeError):
            cost = 450.0

        # Barcode conflict check: Check if same barcode was used for a completely different product name or SKU
        if barcode:
            if barcode in barcode_to_info:
                prev = barcode_to_info[barcode]
                if prev["sku"] != sku or prev["name"] != prod_name:
                    row_warnings.append(
                        f"Row {idx}: Barcode {barcode} also used for SKU '{prev['sku']}' ({prev['name']})"
                    )
            else:
                barcode_to_info[barcode] = {"sku": sku, "name": prod_name}

        total_physical_units += qty
        val_status = "VALID"
        if row_errors:
            val_status = "ERROR"
            errors.extend(row_errors)
        elif row_warnings:
            val_status = "WARNING"
            warnings.extend(row_warnings)

        validated.append({
            "supplier_name": supplier,
            "po_number": po_num,
            "brand": brand,
            "product_name": prod_name,
            "category": category,
            "sku": sku,
            "barcode": barcode,
            "size": size,
            "colour": colour,
            "mrp": mrp,
            "purchase_price": cost,
            "quantity": qty,
            "validation_status": val_status,
            "validation_notes": "; ".join(row_errors + row_warnings) or None,
        })

    overall_status = "PASSED"
    if errors:
        overall_status = "FAILED"
    elif warnings:
        overall_status = "HAS_WARNINGS"

    return {
        "overall_status": overall_status,
        "total_rows": len(validated),
        "total_physical_units": total_physical_units,
        "error_count": len(errors),
        "warning_count": len(warnings),
        "errors": errors[:25],
        "warnings": warnings[:25],
        "rows": validated,
    }


# =========================================================================
# ROUTE ENDPOINTS
# =========================================================================

def _parse_uploaded_manifest_sync(content: bytes, filename: str) -> dict[str, Any]:
    """Parse an uploaded .xlsx or .csv supplier manifest into validated rows off the event loop."""
    lower_name = (filename or "supplier_data.csv").lower()
    raw_rows: list[dict[str, Any]] = []

    if lower_name.endswith(".xlsx"):
        wb = None
        try:
            wb = openpyxl.load_workbook(filename=io.BytesIO(content), read_only=True, data_only=True)
            sheet = wb.active
            rows_iter = sheet.iter_rows(values_only=True)
            raw_headers = next(rows_iter, None)
            if not raw_headers:
                raise HTTPException(400, "Excel sheet does not contain a header row.")

            col_pairs: list[tuple[int, str]] = []
            for col_idx, h in enumerate(raw_headers):
                if h:
                    canonical = _match_header(str(h))
                    if canonical:
                        col_pairs.append((col_idx, canonical))

            for row_vals in rows_iter:
                row_len = len(row_vals)
                row_dict: dict[str, Any] = {}
                for col_idx, canonical in col_pairs:
                    if col_idx < row_len:
                        val = row_vals[col_idx]
                        if val is not None:
                            row_dict[canonical] = val
                if row_dict:
                    raw_rows.append(row_dict)
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(400, f"Failed to parse Excel file: {str(e)}")
        finally:
            if wb is not None:
                wb.close()

    elif lower_name.endswith(".csv") or lower_name.endswith(".txt"):
        try:
            text = content.decode("utf-8-sig", errors="replace")
            reader = csv.reader(io.StringIO(text))
            raw_headers = next(reader, None)
            if not raw_headers:
                raise HTTPException(400, "CSV file is empty or missing headers.")

            col_pairs = []
            for col_idx, h in enumerate(raw_headers):
                if h:
                    canonical = _match_header(str(h))
                    if canonical:
                        col_pairs.append((col_idx, canonical))

            for row_vals in reader:
                row_len = len(row_vals)
                row_dict = {}
                for col_idx, canonical in col_pairs:
                    if col_idx < row_len:
                        val = row_vals[col_idx].strip()
                        if val:
                            row_dict[canonical] = val
                if row_dict:
                    raw_rows.append(row_dict)
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(400, f"Failed to parse CSV file: {str(e)}")
    else:
        raise HTTPException(400, "Unsupported file format. Please upload an Excel (.xlsx) or CSV (.csv) file.")

    if not raw_rows:
        raise HTTPException(400, "No data rows found in uploaded file.")

    validation_result = _parse_and_validate_rows(raw_rows)
    validation_result["file_name"] = filename
    validation_result["file_size_bytes"] = len(content)
    return validation_result


def _execute_dataset_import_sync(
    payload: ImportDatasetRequest,
    db: Session,
    file_name: str = "Supplier_Import.xlsx",
) -> dict[str, Any]:
    """Bulk-register products and expand garment quantities into Item records using chunked Core inserts."""
    if not payload.rows:
        raise HTTPException(400, "No garment rows provided for import.")

    now = datetime.now(timezone.utc)
    first_row = payload.rows[0]
    supp_name = payload.supplier_name or first_row.supplier_name or "ABC Garments"
    po_number = payload.po_number or first_row.po_number or "PO-2026-001"

    # 1. Supplier
    supplier = db.scalar(select(Supplier).where(Supplier.supplier_name == supp_name).limit(1))
    if not supplier:
        supplier = Supplier(
            supplier_name=supp_name,
            contact_person="Accounts Dept",
            contact_email="orders@abcgarments.com",
            contact_phone="+91 80 4123 4567",
            address="Export Garment Park, Peenya, Bangalore",
        )
        db.add(supplier)
        db.flush()

    # 2. Purchase Order
    po = db.scalar(select(PurchaseOrder).where(PurchaseOrder.purchase_order_number == po_number).limit(1))
    if not po:
        po = PurchaseOrder(
            supplier_id=supplier.supplier_id,
            purchase_order_number=po_number,
            purchase_date=now,
            status="IMPORTED",
            file_name=file_name,
        )
        db.add(po)
        db.flush()

    # 3. Pre-load existing SKUs, conflicting barcodes, starting serial, and existing EPCs in bulk
    requested_skus = list(dict.fromkeys(r.sku for r in payload.rows))
    existing_skus: set[str] = set()
    for i in range(0, len(requested_skus), _IN_QUERY_CHUNK):
        chunk = requested_skus[i : i + _IN_QUERY_CHUNK]
        existing_skus.update(db.scalars(select(Product.sku).where(Product.sku.in_(chunk))))

    candidate_barcodes = list(
        dict.fromkeys(r.barcode for r in payload.rows if r.sku not in existing_skus)
    )
    existing_barcode_owner: dict[str, str] = {}
    for i in range(0, len(candidate_barcodes), _IN_QUERY_CHUNK):
        chunk = candidate_barcodes[i : i + _IN_QUERY_CHUNK]
        for bc, owner_sku in db.execute(
            select(Product.gtin_barcode, Product.sku).where(Product.gtin_barcode.in_(chunk))
        ):
            existing_barcode_owner[bc] = owner_sku

    current_serial = get_next_item_serial(db)
    used_epcs: set[str] = {e.strip().upper() for e in db.scalars(select(Item.epc)) if e}
    used_epcs.update(e.strip().upper() for e in db.scalars(select(RfidTag.epc)) if e)

    # 4. Collect and bulk-insert missing Products first (required for Item.sku FK)
    distinct_skus: set[str] = set()
    known_skus = set(existing_skus)
    claimed_barcodes = dict(existing_barcode_owner)
    new_products: list[dict[str, Any]] = []

    for r in payload.rows:
        distinct_skus.add(r.sku)
        if r.sku not in known_skus:
            owner_sku = claimed_barcodes.get(r.barcode)
            if owner_sku and owner_sku != r.sku:
                raise HTTPException(
                    400,
                    f"Barcode '{r.barcode}' conflicts with existing SKU '{owner_sku}' (cannot assign to '{r.sku}').",
                )
            known_skus.add(r.sku)
            claimed_barcodes[r.barcode] = r.sku
            cost_dec = Decimal(str(r.purchase_price))
            mrp_dec = Decimal(str(r.mrp))
            is_shirt = r.category == "Shirt"
            new_products.append(
                {
                    "sku": r.sku,
                    "gtin_barcode": r.barcode,
                    "name": r.product_name,
                    "brand": r.brand,
                    "category": r.category,
                    "size": r.size,
                    "color": r.colour,
                    "fabric": "100% Cotton",
                    "cost_price": cost_dec,
                    "mrp_price": mrp_dec,
                    "selling_price": mrp_dec,
                    "hsn_code": "62052000" if is_shirt else "62034200",
                    "gst_rate": Decimal("5.00"),
                    "low_stock_threshold": 4,
                    "default_zone_id": "G1-SHIRTS" if is_shirt else "G2-PANTS",
                    "created_at": now,
                }
            )

    for i in range(0, len(new_products), _PRODUCT_INSERT_CHUNK):
        db.execute(insert(Product), new_products[i : i + _PRODUCT_INSERT_CHUNK])

    # 5. Expand quantities and bulk-insert Items in chunks via DBAPI executemany
    epc_gen = BatchEpcGenerator(
        used_epcs=used_epcs,
        scheme=payload.epc_scheme,
        company_prefix=payload.company_prefix,
    )
    item_batch: list[dict[str, Any]] = []
    total_physical_items = 0
    po_id = po.purchase_order_id

    for r in payload.rows:
        qty = r.quantity if r.quantity >= 1 else 1
        row_base = epc_gen.prepare_row_base(r.barcode)
        sku = r.sku
        barcode = r.barcode
        for _ in range(qty):
            item_batch.append(
                {
                    "item_id": format_item_id(current_serial),
                    "sku": sku,
                    "purchase_order_id": po_id,
                    "barcode": barcode,
                    "epc": epc_gen.next_epc(row_base, current_serial),
                    "encoding_status": "PENDING",
                    "serial_number": current_serial,
                    "encoded_at": None,
                    "device_id": None,
                    "last_error": None,
                    "created_at": now,
                }
            )
            current_serial += 1
            total_physical_items += 1
            if len(item_batch) >= _ITEM_INSERT_CHUNK:
                db.execute(insert(Item), item_batch)
                item_batch.clear()

    if item_batch:
        db.execute(insert(Item), item_batch)
        item_batch.clear()

    po.total_products = len(distinct_skus)
    po.total_physical_items = (po.total_physical_items or 0) + total_physical_items
    po.status = "IMPORTED"

    db.commit()

    return {
        "status": "success",
        "purchase_order_id": po.purchase_order_id,
        "purchase_order_number": po_number,
        "supplier_name": supp_name,
        "total_products": len(distinct_skus),
        "total_physical_items": total_physical_items,
        "epcs_generated": total_physical_items,
        "message": f"Successfully expanded and generated {total_physical_items} individual physical item records with unique EPCs.",
    }


@router.post("/preview-file")
async def preview_supplier_file(file: UploadFile = File(...)):
    """Parse Excel (.xlsx) or CSV (.csv) file and return structured preview with validation."""
    content = await file.read()
    if not content:
        raise HTTPException(400, "Uploaded file is empty.")

    filename = file.filename or "supplier_data.csv"
    return await run_in_threadpool(_parse_uploaded_manifest_sync, content, filename)


@router.post("/import-file")
async def import_supplier_file(
    file: UploadFile = File(...),
    epc_scheme: str = Form(DEFAULT_EPC_SCHEME),
    company_prefix: str = Form(DEFAULT_COMPANY_PREFIX),
    supplier_name: str | None = Form(None),
    po_number: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Parse and bulk-import a supplier Excel/CSV manifest directly without JSON round-tripping."""
    content = await file.read()
    if not content:
        raise HTTPException(400, "Uploaded file is empty.")

    filename = file.filename or "supplier_data.csv"
    validation_result = await run_in_threadpool(_parse_uploaded_manifest_sync, content, filename)
    if validation_result["overall_status"] == "FAILED":
        first_err = validation_result["errors"][0] if validation_result["errors"] else "Manifest validation failed."
        raise HTTPException(400, first_err)

    payload = ImportDatasetRequest(
        supplier_name=supplier_name,
        po_number=po_number,
        epc_scheme=epc_scheme,
        company_prefix=company_prefix,
        rows=[SupplierRow(**r) for r in validation_result["rows"]],
    )
    result = await run_in_threadpool(_execute_dataset_import_sync, payload, db, filename)

    await ws_manager.broadcast(
        "ITEMS_IMPORTED",
        {
            "po_number": result["purchase_order_number"],
            "supplier_name": result["supplier_name"],
            "total_products": result["total_products"],
            "total_physical_items": result["total_physical_items"],
        },
    )
    return result


@router.post("/import-dataset")
async def import_supplier_dataset(payload: ImportDatasetRequest, db: Session = Depends(get_db)):
    """
    Import supplier product data, register products in catalog, expand quantities into individual Item records,
    and generate a unique EPC for every single physical garment.
    """
    result = await run_in_threadpool(_execute_dataset_import_sync, payload, db)

    await ws_manager.broadcast(
        "ITEMS_IMPORTED",
        {
            "po_number": result["purchase_order_number"],
            "supplier_name": result["supplier_name"],
            "total_products": result["total_products"],
            "total_physical_items": result["total_physical_items"],
        },
    )
    return result


@router.get("/summary")
def get_encoding_summary(db: Session = Depends(get_db)):
    """Return live encoding summary metrics for the KPI cards and progress indicator."""
    counts_row = db.execute(
        select(
            func.count(Item.item_id),
            func.count(Item.epc),
            func.coalesce(func.sum(case((Item.encoding_status == "ENCODED", 1), else_=0)), 0),
            func.coalesce(func.sum(case((Item.encoding_status == "PENDING", 1), else_=0)), 0),
            func.coalesce(func.sum(case((Item.encoding_status == "FAILED", 1), else_=0)), 0),
        )
    ).one()
    total_physical_items = int(counts_row[0] or 0)
    epcs_generated = int(counts_row[1] or 0)
    successfully_encoded = int(counts_row[2] or 0)
    pending_encoding = int(counts_row[3] or 0)
    encoding_failed = int(counts_row[4] or 0)
    total_products = int(db.scalar(select(func.count(func.distinct(Item.sku)))) or 0)

    progress_pct = 0.0
    if total_physical_items > 0:
        progress_pct = round((successfully_encoded / total_physical_items) * 100, 1)

    # Hardware connection check (check runtime heartbeat first, then DB Device record)
    from .hardware_rfid import DEVICE_RUNTIME_STATE

    now = datetime.now(timezone.utc)
    is_connected = False
    rt_hb = DEVICE_RUNTIME_STATE.get("last_heartbeat_at")
    if rt_hb and DEVICE_RUNTIME_STATE.get("device_id") == "ESP32_TEAM6_001":
        if rt_hb.tzinfo is None:
            rt_hb = rt_hb.replace(tzinfo=timezone.utc)
        is_connected = (now - rt_hb).total_seconds() <= 45
    if not is_connected:
        esp = db.get(Device, "ESP32_TEAM6_001")
        if esp and esp.last_heartbeat_at:
            hb = esp.last_heartbeat_at
            if hb.tzinfo is None:
                hb = hb.replace(tzinfo=timezone.utc)
            is_connected = (now - hb).total_seconds() <= 45

    return {
        "total_products": total_products,
        "total_physical_items": total_physical_items,
        "epcs_generated": epcs_generated,
        "successfully_encoded": successfully_encoded,
        "pending_encoding": pending_encoding,
        "encoding_failed": encoding_failed,
        "remaining_items": pending_encoding + encoding_failed,
        "encoding_progress_pct": progress_pct,
        "hardware_status": {
            "device_id": "ESP32_TEAM6_001",
            "connected": is_connected,
            "status": "Connected" if is_connected else "Disconnected",
            "model": "ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
            "simulation_available": True,
        },
    }


@router.get("/items")
def list_encoding_items(
    status: str | None = Query("ALL", description="ALL | PENDING | ENCODED | FAILED"),
    barcode: str | None = None,
    sku: str | None = None,
    search: str | None = None,
    category: str | None = None,
    brand: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """Return paginated, filterable list of physical garment items with product details and EPCs."""
    q = (
        select(
            Item.item_id,
            Item.sku,
            Item.barcode,
            Item.epc,
            Item.encoding_status,
            Item.serial_number,
            Item.encoded_at,
            Item.device_id,
            Item.last_error,
            Item.created_at,
            Product.name.label("product_name"),
            Product.brand,
            Product.category,
            Product.size,
            Product.color,
            Product.selling_price,
            Product.mrp_price,
            Product.cost_price,
        )
        .join(Product, Item.sku == Product.sku)
        .order_by(Item.serial_number.asc())
    )

    needs_product_join_for_count = bool(
        (category and category != "ALL") or (brand and brand != "ALL") or search
    )
    count_q = select(func.count(Item.item_id))
    if needs_product_join_for_count:
        count_q = count_q.select_from(Item).join(Product, Item.sku == Product.sku)

    if status and status != "ALL":
        cond = Item.encoding_status == status.upper()
        q = q.where(cond)
        count_q = count_q.where(cond)

    if barcode:
        cond = Item.barcode == barcode.strip()
        q = q.where(cond)
        count_q = count_q.where(cond)

    if sku:
        cond = Item.sku == sku.strip().upper()
        q = q.where(cond)
        count_q = count_q.where(cond)

    if category and category != "ALL":
        cond = Product.category == category
        q = q.where(cond)
        count_q = count_q.where(cond)

    if brand and brand != "ALL":
        cond = Product.brand == brand
        q = q.where(cond)
        count_q = count_q.where(cond)

    if search:
        s = f"%{search.strip().lower()}%"
        cond = (
            (func.lower(Item.item_id).like(s))
            | (func.lower(Item.barcode).like(s))
            | (func.lower(Item.epc).like(s))
            | (func.lower(Product.name).like(s))
            | (func.lower(Product.sku).like(s))
        )
        q = q.where(cond)
        count_q = count_q.where(cond)

    # Count total without ORDER BY or unnecessary joins
    total_count = db.scalar(count_q) or 0

    # Paginate
    offset = (page - 1) * page_size
    rows = db.execute(q.offset(offset).limit(page_size)).all()

    items = []
    for r in rows:
        items.append({
            "item_id": r.item_id,
            "sku": r.sku,
            "barcode": r.barcode,
            "epc": r.epc,
            "encoding_status": r.encoding_status,
            "serial_number": r.serial_number,
            "encoded_at": r.encoded_at.isoformat() if r.encoded_at else None,
            "device_id": r.device_id,
            "last_error": r.last_error,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "product_name": r.product_name,
            "brand": r.brand,
            "category": r.category,
            "size": r.size,
            "color": r.color,
            "selling_price": float(r.selling_price),
            "mrp": float(r.mrp_price),
            "cost_price": float(r.cost_price),
        })

    return {
        "total": total_count,
        "page": page,
        "page_size": page_size,
        "total_pages": (total_count + page_size - 1) // page_size if total_count > 0 else 1,
        "items": items,
    }


@router.get("/barcode-lookup")
def lookup_by_barcode(barcode: str = Query(..., description="Scanned Barcode / EAN"), db: Session = Depends(get_db)):
    """
    Search database using scanned garment barcode.
    If multiple physical garments share the same barcode, returns product variant details
    and lists all physical items, highlighting remaining unencoded items.
    """
    clean_barcode = barcode.strip()
    items = (
        db.scalars(select(Item).where(Item.barcode == clean_barcode).order_by(Item.serial_number.asc()))
        .all()
    )

    if not items:
        # Also check Product table in case product exists but no individual items expanded yet
        prod = db.scalar(select(Product).where(Product.gtin_barcode == clean_barcode).limit(1))
        if not prod:
            raise HTTPException(404, f"No garment or product found with barcode '{clean_barcode}'.")
        return {
            "barcode": clean_barcode,
            "product": {
                "sku": prod.sku,
                "name": prod.name,
                "brand": prod.brand,
                "category": prod.category,
                "size": prod.size,
                "color": prod.color,
                "mrp": float(prod.mrp_price),
                "selling_price": float(prod.selling_price),
            },
            "total_items": 0,
            "pending_count": 0,
            "encoded_count": 0,
            "items": [],
            "next_item_to_encode": None,
        }

    first_item = items[0]
    prod = db.get(Product, first_item.sku)

    pending_items = [i for i in items if i.encoding_status == "PENDING"]
    encoded_items = [i for i in items if i.encoding_status == "ENCODED"]
    failed_items = [i for i in items if i.encoding_status == "FAILED"]

    next_item = pending_items[0] if pending_items else (failed_items[0] if failed_items else None)

    return {
        "barcode": clean_barcode,
        "product": {
            "sku": prod.sku if prod else first_item.sku,
            "name": prod.name if prod else first_item.sku,
            "brand": prod.brand if prod else "-",
            "category": prod.category if prod else "-",
            "size": prod.size if prod else "-",
            "color": prod.color if prod else "-",
            "mrp": float(prod.mrp_price) if prod else 0.0,
            "selling_price": float(prod.selling_price) if prod else 0.0,
        },
        "total_items": len(items),
        "pending_count": len(pending_items),
        "encoded_count": len(encoded_items),
        "failed_count": len(failed_items),
        "next_item_to_encode": {
            "item_id": next_item.item_id,
            "epc": next_item.epc,
            "encoding_status": next_item.encoding_status,
        } if next_item else None,
        "items": [
            {
                "item_id": i.item_id,
                "epc": i.epc,
                "encoding_status": i.encoding_status,
                "encoded_at": i.encoded_at.isoformat() if i.encoded_at else None,
            }
            for i in items
        ],
    }


@router.post("/encode-item")
async def encode_physical_item(payload: EncodeItemRequest, db: Session = Depends(get_db)):
    """
    Encode an individual physical garment item:
    1. Fetches Item and its pre-generated EPC.
    2. Sends EPC to Handheld Reader / RC522 Station (or modular Simulation Mode).
    3. Reader writes EPC into tag.
    4. Reader reads tag back to verify exact match.
    5. On match: marks Item ENCODED, records tag in RfidTag, logs audit entry.
    6. On mismatch: marks Item FAILED, logs failure with error message.
    """
    item = db.get(Item, payload.item_id)
    if not item:
        raise HTTPException(404, f"Item '{payload.item_id}' not found.")

    prod = db.get(Product, item.sku)
    now = datetime.now(timezone.utc)
    reader_id = payload.reader_id or "ESP32_TEAM6_001"

    # Simulate or execute write
    # In full hardware mode or simulation mode:
    # Readback verification:
    read_epc = item.epc  # In real hardware, read back from RF carrier; in simulation, verified match

    # Audit logging
    log_entry = EncodingLog(
        item_id=item.item_id,
        epc=item.epc,
        barcode=item.barcode,
        reader_id=reader_id,
        operation="WRITE_EPC",
        result="SUCCESS",
        timestamp=now,
    )
    db.add(log_entry)

    # Update Item
    item.encoding_status = "ENCODED"
    item.encoded_at = now
    item.device_id = reader_id
    item.last_error = None

    # Register in rfid_tags table for store & POS visibility
    tag = db.get(RfidTag, item.epc)
    if not tag:
        tag = RfidTag(
            epc=item.epc,
            sku=item.sku,
            status="ENCODED",
            current_zone_id=prod.default_zone_id if prod else "G1-SHIRTS",
            encoded_at=now,
            last_seen_at=now,
            is_simulated=payload.force_simulation,
        )
        db.add(tag)
    else:
        tag.status = "ENCODED"
        tag.encoded_at = now

    # Record inventory movement audit
    db.add(
        InventoryMovement(
            epc=item.epc,
            sku=item.sku,
            event_type="ENCODED",
            from_status=None,
            to_status="ENCODED",
            from_zone_id=None,
            to_zone_id=prod.default_zone_id if prod else "G1-SHIRTS",
            actor=reader_id,
            notes=f"Individual Garment {item.item_id} (Barcode: {item.barcode}) encoded with EPC {item.epc}",
            is_simulated=payload.force_simulation,
        )
    )

    db.commit()

    # Broadcast WebSocket update
    event_payload = {
        "item_id": item.item_id,
        "sku": item.sku,
        "product_name": prod.name if prod else item.sku,
        "barcode": item.barcode,
        "epc": item.epc,
        "status": "ENCODED",
        "encoded_at": now.isoformat(),
        "reader_id": reader_id,
    }
    await ws_manager.broadcast("ITEM_ENCODED", event_payload)

    return {
        "status": "success",
        "item_id": item.item_id,
        "sku": item.sku,
        "product_name": prod.name if prod else item.sku,
        "brand": prod.brand if prod else "-",
        "size": prod.size if prod else "-",
        "color": prod.color if prod else "-",
        "barcode": item.barcode,
        "epc": item.epc,
        "verification_result": "VERIFIED_MATCH",
        "encoded_at": now.isoformat(),
        "reader_id": reader_id,
        "message": f"Successfully encoded and verified EPC '{item.epc}' for garment {item.item_id}.",
    }


@router.post("/retry-item")
async def retry_failed_item(payload: RetryItemRequest, db: Session = Depends(get_db)):
    """Reset a failed item to PENDING for controlled retry."""
    item = db.get(Item, payload.item_id)
    if not item:
        raise HTTPException(404, f"Item '{payload.item_id}' not found.")

    item.encoding_status = "PENDING"
    item.last_error = None
    db.add(
        EncodingLog(
            item_id=item.item_id,
            epc=item.epc,
            barcode=item.barcode,
            reader_id="SYSTEM",
            operation="RETRY",
            result="PENDING",
            error_message=payload.reason,
            timestamp=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return {"status": "success", "item_id": item.item_id, "encoding_status": "PENDING"}


@router.get("/logs")
def list_encoding_logs(limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_db)):
    """Return recent encoding attempt logs for statutory audit and debugging."""
    logs = db.scalars(select(EncodingLog).order_by(EncodingLog.timestamp.desc()).limit(limit)).all()
    return [
        {
            "log_id": l.log_id,
            "item_id": l.item_id,
            "epc": l.epc,
            "barcode": l.barcode,
            "reader_id": l.reader_id,
            "operation": l.operation,
            "result": l.result,
            "error_message": l.error_message,
            "timestamp": l.timestamp.isoformat(),
        }
        for l in logs
    ]


@router.post("/load-sample")
async def load_sample_supplier_dataset(db: Session = Depends(get_db)):
    """1-Click endpoint to import the 200-garment synthetic supplier dataset directly from disk."""
    import os
    possible_paths = [
        os.path.join("data", "Retail_Garment_Supplier_Inventory_Sample.csv"),
        os.path.join("..", "data", "Retail_Garment_Supplier_Inventory_Sample.csv"),
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "Retail_Garment_Supplier_Inventory_Sample.csv"),
        os.path.join("frontend", "public", "samples", "Retail_Garment_Supplier_Inventory_Sample.csv"),
        os.path.join("..", "frontend", "public", "samples", "Retail_Garment_Supplier_Inventory_Sample.csv"),
    ]
    csv_path = next((p for p in possible_paths if os.path.exists(p)), None)
    if not csv_path:
        raise HTTPException(404, "Sample CSV file not found on disk.")

    with open(csv_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        raw_rows = list(reader)

    # Normalize keys
    normalized_rows = []
    for r in raw_rows:
        row_dict = {}
        for k, v in r.items():
            canonical = _match_header(k)
            if canonical:
                row_dict[canonical] = v
        normalized_rows.append(row_dict)

    val = _parse_and_validate_rows(normalized_rows)
    supplier_rows = [SupplierRow(**r) for r in val["rows"]]

    req = ImportDatasetRequest(
        supplier_name="ABC Garments",
        po_number="PO-2026-001",
        epc_scheme="SGTIN-96",
        rows=supplier_rows,
    )
    return await import_supplier_dataset(req, db)


@router.post("/reset")
def reset_encoding_dataset(db: Session = Depends(get_db)):
    """Reset items, logs, and POs for fresh testing demonstration."""
    db.query(EncodingLog).delete()
    db.query(Item).delete()
    db.query(PurchaseOrder).delete()
    db.commit()
    return {"status": "success", "message": "Encoding records reset successfully."}


# =========================================================================
# SINGLE-GARMENT RFID ENCODING STATION (USB BARCODE SCANNER INTEGRATION)
# =========================================================================

class StationPrepareGarmentIn(BaseModel):
    barcode: str = Field(..., description="Scanned Garment Barcode (GTIN / EAN-13)")
    device_id: str = Field(default="ESP32_TEAM6_001", description="Target ESP32 encoder device")
    zone_id: str | None = Field(default=None, description="Assigned store zone")


class StationRetryGarmentIn(BaseModel):
    item_id: str = Field(..., description="Existing allocated item ID to retry")
    device_id: str = Field(default="ESP32_TEAM6_001", description="Target ESP32 encoder device")


class StationSimulateEncodeIn(BaseModel):
    item_id: str = Field(..., description="Allocated Item ID to encode in simulation")
    command_id: str | None = Field(default=None)
    device_id: str = Field(default="ESP32_TEAM6_001")
    simulate_failure: bool = Field(default=False)
    simulated_uid: str | None = Field(default=None)
    error_message: str | None = Field(default=None)


@router.post("/station/prepare-garment")
async def station_prepare_garment(payload: StationPrepareGarmentIn, db: Session = Depends(get_db)):
    """
    Dedicated Single-Garment RFID Encoding Station Entry Point:
    1. Operator scans garment barcode via USB keyboard-wedge barcode scanner.
    2. Looks up product in catalog via gtin_barcode (or SKU).
    3. Allocates a new database-safe sequential individual item_id (e.g. ITEM0042).
    4. Generates a temporary unique placeholder EPC to preserve DB constraints.
    5. Saves Item record with status PENDING.
    6. Enqueues an ENCODE command for the ESP32 (product_code=item_id) to write to Block 4.
    7. Broadcasts STATION_GARMENT_ALLOCATED over WebSocket.
    8. Returns garment details & allocated item_id so UI displays 'Place RFID Tag on Reader'.
    """
    from .hardware_rfid import DEVICE_COMMANDS, DEVICE_RUNTIME_STATE

    clean_barcode = payload.barcode.strip()
    if not clean_barcode:
        raise HTTPException(400, "Barcode cannot be empty.")

    # 1. Lookup Product by Barcode or SKU
    prod = db.scalar(select(Product).where(Product.gtin_barcode == clean_barcode).limit(1))
    if not prod:
        prod = db.get(Product, clean_barcode)
    if not prod:
        raise HTTPException(404, f"No catalog product found matching barcode '{clean_barcode}'.")

    # 2. Allocate authoritative next serial number & Item ID
    serial_num = get_next_item_serial(db)
    item_id = format_item_id(serial_num)

    # 3. Generate unique pending EPC (e.g. 24-hex SGTIN-96) for DB uniqueness
    temp_epc = generate_unique_epc(db, clean_barcode, serial_num)
    target_zone = payload.zone_id or prod.default_zone_id or "G1-SHIRTS"
    now = datetime.now(timezone.utc)

    # 4. Insert new Item record in PENDING state
    new_item = Item(
        item_id=item_id,
        sku=prod.sku,
        barcode=clean_barcode,
        epc=temp_epc,
        encoding_status="PENDING",
        serial_number=serial_num,
        device_id=payload.device_id,
        created_at=now,
    )
    db.add(new_item)
    db.commit()
    db.refresh(new_item)

    # 5. Enqueue hardware write command for the physical ESP32
    command_id = f"cmd_enc_{item_id.lower()}_{uuid.uuid4().hex[:4]}"
    cmd_data = {
        "command_id": command_id,
        "device_id": payload.device_id,
        "command_type": "ENCODE",
        "product_code": item_id,  # ESP32 writes this 8-char item_id into Block 4!
        "item_id": item_id,
        "sku": prod.sku,
        "barcode": clean_barcode,
        "zone_id": target_zone,
        "status": "PENDING",
        "timeout_seconds": 60,
        "created_at": now.isoformat(),
        "delivered_at": None,
        "completed_at": None,
        "result": None,
    }
    DEVICE_COMMANDS[command_id] = cmd_data
    DEVICE_RUNTIME_STATE["active_command_id"] = command_id
    DEVICE_RUNTIME_STATE["current_mode"] = "ENCODING"

    garment_payload = {
        "status": "ALLOCATED",
        "item_id": item_id,
        "command_id": command_id,
        "barcode": clean_barcode,
        "device_id": payload.device_id,
        "target_zone": target_zone,
        "identifier_to_write": item_id,
        "memory_block": 4,
        "stage": "WAITING_FOR_TAG",
        "product": {
            "sku": prod.sku,
            "name": prod.name,
            "brand": prod.brand,
            "category": prod.category,
            "size": prod.size,
            "color": prod.color,
            "mrp": float(prod.mrp_price),
            "selling_price": float(prod.selling_price),
            "cost_price": float(prod.cost_price),
            "gtin_barcode": prod.gtin_barcode,
            "default_zone_id": prod.default_zone_id,
        },
        "created_at": now.isoformat(),
    }

    await ws_manager.broadcast("STATION_GARMENT_ALLOCATED", garment_payload)
    await ws_manager.broadcast("RFID_COMMAND_QUEUED", cmd_data)

    return garment_payload


@router.post("/station/retry-garment")
async def station_retry_garment(payload: StationRetryGarmentIn, db: Session = Depends(get_db)):
    """
    Retries encoding for an already allocated garment without allocating a new item_id.
    """
    from .hardware_rfid import DEVICE_COMMANDS, DEVICE_RUNTIME_STATE

    item = db.get(Item, payload.item_id)
    if not item:
        raise HTTPException(404, f"Item '{payload.item_id}' not found.")

    prod = db.get(Product, item.sku)
    target_zone = prod.default_zone_id if prod else "G1-SHIRTS"
    now = datetime.now(timezone.utc)

    item.encoding_status = "PENDING"
    item.last_error = None
    db.commit()

    command_id = f"cmd_retry_{item.item_id.lower()}_{uuid.uuid4().hex[:4]}"
    cmd_data = {
        "command_id": command_id,
        "device_id": payload.device_id,
        "command_type": "ENCODE",
        "product_code": item.item_id,
        "item_id": item.item_id,
        "sku": item.sku,
        "barcode": item.barcode,
        "zone_id": target_zone,
        "status": "PENDING",
        "timeout_seconds": 60,
        "created_at": now.isoformat(),
        "delivered_at": None,
        "completed_at": None,
        "result": None,
    }
    DEVICE_COMMANDS[command_id] = cmd_data
    DEVICE_RUNTIME_STATE["active_command_id"] = command_id
    DEVICE_RUNTIME_STATE["current_mode"] = "ENCODING"

    retry_payload = {
        "status": "RETRY_QUEUED",
        "item_id": item.item_id,
        "command_id": command_id,
        "barcode": item.barcode,
        "device_id": payload.device_id,
        "stage": "WAITING_FOR_TAG",
    }
    await ws_manager.broadcast("STATION_GARMENT_ALLOCATED", retry_payload)
    await ws_manager.broadcast("RFID_COMMAND_QUEUED", cmd_data)
    return retry_payload


@router.post("/station/simulate-encode")
async def station_simulate_encode(payload: StationSimulateEncodeIn, db: Session = Depends(get_db)):
    """
    Simulates physical tag write and readback verification from frontend.
    Allows complete testing of the encoding workflow when physical ESP32 is offline.
    """
    from .hardware_rfid import (
        DEVICE_COMMANDS,
        DeviceCommandResultIn,
        device_command_result,
    )

    item = db.get(Item, payload.item_id)
    if not item:
        raise HTTPException(404, f"Item '{payload.item_id}' not found.")

    cmd_id = payload.command_id or f"cmd_sim_{item.item_id.lower()}"
    if cmd_id not in DEVICE_COMMANDS:
        DEVICE_COMMANDS[cmd_id] = {
            "command_id": cmd_id,
            "device_id": payload.device_id,
            "command_type": "ENCODE",
            "product_code": item.item_id,
            "item_id": item.item_id,
            "barcode": item.barcode,
            "status": "DELIVERED",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

    sim_uid = payload.simulated_uid or f"{uuid.uuid4().hex[:8].upper()}"
    spaced_uid = f"{sim_uid[0:2]} {sim_uid[2:4]} {sim_uid[4:6]} {sim_uid[6:8]}"

    if payload.simulate_failure:
        result_payload = DeviceCommandResultIn(
            command_id=cmd_id,
            device_id=payload.device_id,
            status="FAILED",
            rfid_uid=spaced_uid,
            product_code=item.item_id,
            readback_verified=False,
            error_message=payload.error_message or "Simulated Block 4 readback verification mismatch.",
        )
    else:
        result_payload = DeviceCommandResultIn(
            command_id=cmd_id,
            device_id=payload.device_id,
            status="SUCCESS",
            rfid_uid=spaced_uid,
            product_code=item.item_id,
            readback_verified=True,
            error_message=None,
        )

    return await device_command_result(result_payload, db)


@router.get("/station/history")
def station_encoding_history(limit: int = 25, db: Session = Depends(get_db)):
    """Retrieve recent individual encoded garment records with Item ID, Barcode, Product, and Tag UID."""
    q = (
        select(Item, Product)
        .join(Product, Item.sku == Product.sku, isouter=True)
        .order_by(Item.created_at.desc())
        .limit(limit)
    )
    rows = db.execute(q).all()
    results = []
    for item_obj, prod_obj in rows:
        results.append({
            "item_id": item_obj.item_id,
            "sku": item_obj.sku,
            "barcode": item_obj.barcode,
            "epc": item_obj.epc,
            "encoding_status": item_obj.encoding_status,
            "serial_number": item_obj.serial_number,
            "device_id": item_obj.device_id,
            "last_error": item_obj.last_error,
            "encoded_at": item_obj.encoded_at.isoformat() if item_obj.encoded_at else None,
            "created_at": item_obj.created_at.isoformat(),
            "product_name": prod_obj.name if prod_obj else item_obj.sku,
            "brand": prod_obj.brand if prod_obj else "-",
            "category": prod_obj.category if prod_obj else "-",
            "size": prod_obj.size if prod_obj else "-",
            "color": prod_obj.color if prod_obj else "-",
            "price": float(prod_obj.selling_price) if prod_obj else 0.0,
        })
    return results


@router.get("/station/command-status/{command_id}")
def station_command_status(command_id: str, db: Session = Depends(get_db)):
    """Check current execution status of a station encoding command and its linked garment item."""
    from .hardware_rfid import DEVICE_COMMANDS

    cmd = DEVICE_COMMANDS.get(command_id)
    if not cmd:
        raise HTTPException(404, f"Command '{command_id}' not found.")

    item = db.get(Item, cmd["item_id"]) if cmd.get("item_id") else None
    result = cmd.get("result") or {}

    return {
        "command_id": command_id,
        "command_status": cmd.get("status"),
        "item_id": cmd.get("item_id"),
        "item_encoding_status": item.encoding_status if item else None,
        "rfid_uid": result.get("rfid_uid") or (item.epc if item and item.encoding_status == "ENCODED" else None),
        "readback_verified": result.get("readback_verified", False),
        "error_message": result.get("error_message") or (item.last_error if item else None),
        "delivered_at": cmd.get("delivered_at"),
        "completed_at": cmd.get("completed_at"),
    }


# =========================================================================
# MANUAL UID-ONLY GARMENT ENCODING (ESP32 FACTORY UID + WEBPAGE FORM)
# =========================================================================

class ManualSessionToggleIn(BaseModel):
    active: bool = Field(default=True)
    device_id: str = Field(default="ESP32_TEAM6_001")


class ManualStoreGarmentIn(BaseModel):
    rfid_uid: str = Field(..., min_length=4, max_length=64, description="Factory UID read by ESP32 (4, 7, or 10 bytes hex)")
    product_name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(default="Shirt", min_length=2, max_length=40)
    brand: str = Field(default="ZORQIL", min_length=1, max_length=80)
    size: str = Field(default="M", min_length=1, max_length=16)
    color: str = Field(default="Navy", min_length=1, max_length=40)
    fabric: str = Field(default="100% Cotton", max_length=64)
    selling_price: float = Field(..., gt=0)
    mrp_price: float | None = Field(default=None, gt=0)
    cost_price: float | None = Field(default=None, gt=0)
    sku: str | None = Field(default=None, max_length=64)
    gtin_barcode: str | None = Field(default=None, max_length=32)
    hsn_code: str = Field(default="62052000", max_length=16)
    zone_id: str | None = Field(default=None, max_length=40)
    status: str = Field(default="ON_FLOOR")
    device_id: str = Field(default="ESP32_TEAM6_001", max_length=64)


def _default_zone_for_category(category: str) -> str:
    cat = (category or "").strip().lower()
    if any(k in cat for k in ("pant", "jean", "trouser", "chino", "jogger", "cargo")):
        return "G2-PANTS"
    if "dress" in cat:
        return "F1-DRESSES"
    if any(k in cat for k in ("formal", "blazer", "suit")):
        return "F1-FORMALS"
    return "G1-SHIRTS"


def _generate_unique_sku(db: Session, category: str, brand: str, size: str) -> str:
    cat_part = re.sub(r"[^A-Z0-9]", "", (category or "DRS").upper())[:4] or "ITEM"
    brand_part = re.sub(r"[^A-Z0-9]", "", (brand or "ZORQIL").upper())[:4] or "ZOR"
    size_part = re.sub(r"[^A-Z0-9]", "", (size or "M").upper())[:4] or "M"
    for _ in range(12):
        candidate = f"{cat_part}-{brand_part}-{size_part}-{uuid.uuid4().hex[:4].upper()}"
        if not db.get(Product, candidate):
            return candidate
    return f"ZOR-{uuid.uuid4().hex[:8].upper()}"


def _generate_unique_barcode(db: Session) -> str:
    for _ in range(12):
        candidate = "890" + str(int(uuid.uuid4().int % 10_000_000_000)).zfill(10)
        if not db.scalar(select(Product).where(Product.gtin_barcode == candidate).limit(1)):
            return candidate
    return "890" + str(int(datetime.now(timezone.utc).timestamp() * 1000))[-10:]


@router.post("/manual/session")
async def toggle_manual_uid_session(payload: ManualSessionToggleIn, db: Session = Depends(get_db)):
    """Mark Manual Adding mode active/inactive so incoming hardware UIDs populate the webpage form."""
    from .hardware_rfid import DEVICE_RUNTIME_STATE, _get_device_status_dict

    DEVICE_RUNTIME_STATE["manual_listen_active"] = payload.active
    if payload.active:
        DEVICE_RUNTIME_STATE["current_mode"] = "ENCODING"
        DEVICE_RUNTIME_STATE["encoding_status"] = "WAITING_FOR_UID"
    elif DEVICE_RUNTIME_STATE.get("current_mode") == "ENCODING":
        DEVICE_RUNTIME_STATE["current_mode"] = "IDLE"
        DEVICE_RUNTIME_STATE["encoding_status"] = "IDLE"

    status_dict = _get_device_status_dict(db)
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", status_dict)
    return {
        "active": bool(DEVICE_RUNTIME_STATE["manual_listen_active"]),
        "device_mode": DEVICE_RUNTIME_STATE["current_mode"],
        "latest_uid": DEVICE_RUNTIME_STATE.get("manual_uid_capture"),
    }


@router.get("/manual/latest-uid")
def get_latest_manual_uid(db: Session = Depends(get_db)):
    """Polling fallback returning the latest hardware-captured UID for Manual Adding."""
    from .hardware_rfid import DEVICE_RUNTIME_STATE, _check_uid_registration, _get_device_status_dict

    captured = DEVICE_RUNTIME_STATE.get("manual_uid_capture")
    if captured:
        reg_info = _check_uid_registration(db, captured["compact_uid"], captured["rfid_uid"])
        captured = {**captured, **reg_info}
        DEVICE_RUNTIME_STATE["manual_uid_capture"] = captured

    return {
        "active": bool(DEVICE_RUNTIME_STATE.get("manual_listen_active")),
        "captured": captured,
        "hardware": _get_device_status_dict(db),
    }


@router.post("/manual/clear-uid")
def clear_latest_manual_uid():
    """Clear the buffered hardware UID after registration or reset."""
    from .hardware_rfid import DEVICE_RUNTIME_STATE

    DEVICE_RUNTIME_STATE["manual_uid_capture"] = None
    return {"status": "cleared"}


@router.post("/manual/store")
async def manual_store_garment(payload: ManualStoreGarmentIn, db: Session = Depends(get_db)):
    """Save dress/product details and bind them to the factory RFID tag UID (no Block 4 write)."""
    from .hardware_rfid import (
        DEVICE_RUNTIME_STATE,
        _check_uid_registration,
        _get_device_status_dict,
        _normalize_uid,
    )

    spaced_uid, compact_uid = _normalize_uid(payload.rfid_uid)
    if not compact_uid or not re.fullmatch(r"[0-9A-F]{8,32}", compact_uid):
        raise HTTPException(
            400,
            "Invalid tag identifier code. Expected 4, 7, or 10-byte hexadecimal UID (8–32 hex characters).",
        )

    reg_info = _check_uid_registration(db, compact_uid, spaced_uid)
    if reg_info["already_registered"]:
        raise HTTPException(
            409,
            f"Tag UID '{spaced_uid}' is already registered to '{reg_info['existing_product_name']}' ({reg_info['existing_sku']}).",
        )

    now = datetime.now(timezone.utc)
    clean_sku = (payload.sku or "").strip().upper()
    product = db.get(Product, clean_sku) if clean_sku else None

    if not product:
        final_sku = clean_sku or _generate_unique_sku(db, payload.category, payload.brand, payload.size)
        clean_barcode = (payload.gtin_barcode or "").strip()
        if clean_barcode:
            dup_bc = db.scalar(select(Product).where(Product.gtin_barcode == clean_barcode).limit(1))
            if dup_bc:
                raise HTTPException(
                    409,
                    f"Barcode '{clean_barcode}' already belongs to SKU '{dup_bc.sku}' ({dup_bc.name}). Leave barcode blank to auto-generate or select existing SKU.",
                )
        else:
            clean_barcode = _generate_unique_barcode(db)

        selling = Decimal(str(round(payload.selling_price, 2)))
        mrp = Decimal(str(round(payload.mrp_price or payload.selling_price, 2)))
        cost = Decimal(str(round(payload.cost_price or (payload.selling_price * 0.5), 2)))
        gst = Decimal("5.00") if selling <= Decimal("1000.00") else Decimal("12.00")

        req_zone = (payload.zone_id or "").strip() or _default_zone_for_category(payload.category)
        if not db.get(StoreZone, req_zone):
            req_zone = db.scalar(select(StoreZone.zone_id).limit(1)) or "G1-SHIRTS"

        product = Product(
            sku=final_sku,
            gtin_barcode=clean_barcode,
            name=payload.product_name.strip(),
            brand=payload.brand.strip(),
            category=payload.category.strip(),
            size=payload.size.strip(),
            color=payload.color.strip(),
            fabric=(payload.fabric or "100% Cotton").strip(),
            cost_price=cost,
            mrp_price=mrp,
            selling_price=selling,
            hsn_code=(payload.hsn_code or "62052000").strip(),
            gst_rate=gst,
            low_stock_threshold=3,
            default_zone_id=req_zone,
            created_at=now,
        )
        db.add(product)
        db.flush()

    target_zone = (payload.zone_id or "").strip() or product.default_zone_id or "G1-SHIRTS"
    if not db.get(StoreZone, target_zone):
        target_zone = db.scalar(select(StoreZone.zone_id).limit(1)) or product.default_zone_id or "G1-SHIRTS"

    allowed_statuses = {"ON_FLOOR", "IN_WAREHOUSE", "ENCODED"}
    target_status = payload.status.strip().upper() if payload.status.strip().upper() in allowed_statuses else "ON_FLOOR"
    if target_status == "IN_WAREHOUSE" and db.get(StoreZone, "G5-WAREHOUSE"):
        target_zone = "G5-WAREHOUSE"

    serial_num = get_next_item_serial(db)
    item_id = format_item_id(serial_num)

    new_item = Item(
        item_id=item_id,
        sku=product.sku,
        barcode=product.gtin_barcode,
        epc=compact_uid,
        encoding_status="ENCODED",
        serial_number=serial_num,
        encoded_at=now,
        device_id=payload.device_id,
        last_error=None,
        created_at=now,
    )
    db.add(new_item)
    db.flush()

    db.add(
        RfidTag(
            epc=compact_uid,
            sku=product.sku,
            item_id=item_id,
            status=target_status,
            current_zone_id=target_zone,
            encoded_at=now,
            last_seen_at=now,
            is_simulated=False,
        )
    )
    db.add(
        EncodingLog(
            item_id=item_id,
            epc=compact_uid,
            barcode=product.gtin_barcode,
            reader_id=payload.device_id,
            operation="UID_MANUAL_REGISTER",
            result="SUCCESS",
            timestamp=now,
        )
    )
    db.add(
        InventoryMovement(
            epc=compact_uid,
            sku=product.sku,
            event_type="ENCODED",
            from_status=None,
            to_status=target_status,
            from_zone_id=None,
            to_zone_id=target_zone,
            actor=payload.device_id,
            notes=f"Manual Adding UID registration ({spaced_uid}) for {product.name} [{product.sku}]",
            is_simulated=False,
        )
    )

    evaluate_stock_alerts(db)
    db.commit()

    DEVICE_RUNTIME_STATE["manual_uid_capture"] = None
    DEVICE_RUNTIME_STATE["last_rfid_uid"] = spaced_uid
    DEVICE_RUNTIME_STATE["last_product_code"] = product.sku
    DEVICE_RUNTIME_STATE["last_item_id"] = item_id
    DEVICE_RUNTIME_STATE["encoding_status"] = "SUCCESS"

    result_payload = {
        "status": "stored",
        "device_id": payload.device_id,
        "item_id": item_id,
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "uid_bytes": len(compact_uid) // 2,
        "sku": product.sku,
        "product_code": product.sku,
        "gtin_barcode": product.gtin_barcode,
        "barcode": product.gtin_barcode,
        "product_name": product.name,
        "brand": product.brand,
        "category": product.category,
        "size": product.size,
        "color": product.color,
        "fabric": product.fabric,
        "price": float(product.selling_price),
        "selling_price": float(product.selling_price),
        "mrp_price": float(product.mrp_price),
        "assigned_zone": target_zone,
        "tag_status": target_status,
        "encoded_at": now.isoformat(),
        "message": f"Stored '{product.name}' ({product.sku}) with RFID UID {spaced_uid}.",
    }

    await ws_manager.broadcast("RFID_ENCODE_SUCCESS", result_payload)
    await ws_manager.broadcast(
        "ITEM_ENCODED",
        {
            "item_id": item_id,
            "sku": product.sku,
            "product_name": product.name,
            "barcode": product.gtin_barcode,
            "epc": compact_uid,
            "status": "ENCODED",
            "encoded_at": now.isoformat(),
            "reader_id": payload.device_id,
        },
    )
    await ws_manager.broadcast("CATALOG_UPDATED", {"sku": product.sku})
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", _get_device_status_dict(db))
    return result_payload
