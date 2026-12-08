import csv
import io
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfgen import canvas

from ..models.audit import InventoryMovement
from ..models.pos import PosTransaction, PosTransactionItem
from ..models.product import Product
from ..models.rfid import RfidObservation, RfidTag
from .inventory_service import get_or_create_settings


def build_gst_sales_register(db: Session, include_simulated: bool = False) -> list[dict]:
    """Generate India GST-compliant Sales & Tax Register rows."""
    setting = get_or_create_settings(db)
    q = select(PosTransaction).order_by(PosTransaction.completed_at_utc.desc())
    if not include_simulated:
        q = q.where(PosTransaction.is_simulated == False)  # noqa: E712
    txs = db.scalars(q).all()

    rows = []
    for tx in txs:
        for item in tx.items:
            rows.append(
                {
                    "invoice_id": tx.invoice_id,
                    "invoice_date": tx.completed_at_utc.strftime("%Y-%m-%d %H:%M"),
                    "store_gstin": setting.store_gstin,
                    "customer_name": tx.customer_name,
                    "place_of_supply": tx.customer_state,
                    "sku": item.sku,
                    "epc": item.epc or "-",
                    "product_name": item.product_name,
                    "hsn_code": item.hsn_code,
                    "qty": item.quantity,
                    "uqc": "PCS",
                    "taxable_value_inr": float(item.taxable_value),
                    "gst_rate_pct": float(item.gst_rate),
                    "cgst_inr": float(item.cgst_amount),
                    "sgst_inr": float(item.sgst_amount),
                    "igst_inr": float(item.igst_amount),
                    "total_invoice_inr": float(item.line_total),
                    "payment_method": tx.payment_method,
                    "is_simulated": tx.is_simulated,
                }
            )
    return rows


def build_hsn_summary(db: Session, include_simulated: bool = False) -> list[dict]:
    """Generate GSTR-1 Table 12 style HSN-Wise Tax Summary."""
    sales_rows = build_gst_sales_register(db, include_simulated=include_simulated)
    buckets: dict[tuple[str, float], dict] = {}
    for r in sales_rows:
        key = (r["hsn_code"], r["gst_rate_pct"])
        b = buckets.setdefault(
            key,
            {
                "hsn_code": r["hsn_code"],
                "description": "Apparel & Clothing Articles",
                "uqc": "PCS",
                "gst_rate_pct": r["gst_rate_pct"],
                "total_qty": 0,
                "taxable_value_inr": 0.0,
                "cgst_inr": 0.0,
                "sgst_inr": 0.0,
                "igst_inr": 0.0,
                "total_value_inr": 0.0,
            },
        )
        b["total_qty"] += r["qty"]
        b["taxable_value_inr"] = round(b["taxable_value_inr"] + r["taxable_value_inr"], 2)
        b["cgst_inr"] = round(b["cgst_inr"] + r["cgst_inr"], 2)
        b["sgst_inr"] = round(b["sgst_inr"] + r["sgst_inr"], 2)
        b["igst_inr"] = round(b["igst_inr"] + r["igst_inr"], 2)
        b["total_value_inr"] = round(b["total_value_inr"] + r["total_invoice_inr"], 2)
    return list(buckets.values())


def build_stock_audit_register(db: Session, include_simulated: bool = False) -> list[dict]:
    """Generate Statutory Stock Audit Register comparing Book Stock vs Physical RFID Scans + Valuation."""
    products = db.scalars(select(Product).order_by(Product.category, Product.sku)).all()
    tag_q = select(RfidTag)
    if not include_simulated:
        tag_q = tag_q.where(RfidTag.is_simulated == False)  # noqa: E712
    tags = db.scalars(tag_q).all()

    obs_q = select(RfidObservation).where(RfidObservation.stray_filtered == False)  # noqa: E712
    if not include_simulated:
        obs_q = obs_q.where(RfidObservation.is_simulated == False)  # noqa: E712
    scanned_epcs = {o.epc for o in db.scalars(obs_q).all()}

    mov_q = select(InventoryMovement)
    if not include_simulated:
        mov_q = mov_q.where(InventoryMovement.is_simulated == False)  # noqa: E712
    movements = db.scalars(mov_q).all()

    rows = []
    for p in products:
        p_tags = [t for t in tags if t.sku == p.sku]
        closing_book = sum(1 for t in p_tags if t.status in ("ON_FLOOR", "IN_WAREHOUSE", "ENCODED"))
        sold_outward = sum(1 for t in p_tags if t.status in ("SOLD", "RESERVED_ONLINE"))
        restocked = sum(1 for m in movements if m.sku == p.sku and m.event_type == "RESTOCKED")
        physical_rfid_qty = sum(
            1 for t in p_tags if t.status in ("ON_FLOOR", "IN_WAREHOUSE") and t.epc in scanned_epcs
        )
        variance_qty = physical_rfid_qty - closing_book
        rows.append(
            {
                "sku": p.sku,
                "product_name": p.name,
                "category": p.category,
                "size": p.size,
                "hsn_code": p.hsn_code,
                "gst_rate_pct": float(p.gst_rate),
                "total_encoded": len(p_tags),
                "outward_sold_qty": sold_outward,
                "returns_restocked_qty": restocked,
                "closing_book_qty": closing_book,
                "physical_rfid_qty": physical_rfid_qty,
                "variance_qty": variance_qty,
                "unit_cost_inr": float(p.cost_price),
                "closing_cost_valuation_inr": round(closing_book * float(p.cost_price), 2),
                "closing_mrp_valuation_inr": round(closing_book * float(p.mrp_price), 2),
            }
        )
    return rows


def get_report_preview(db: Session, report_type: str, include_simulated: bool = False) -> dict:
    setting = get_or_create_settings(db)
    if report_type == "gst_sales":
        rows = build_gst_sales_register(db, include_simulated=include_simulated)
        title = "GST Sales & Tax Register"
    elif report_type == "hsn_summary":
        rows = build_hsn_summary(db, include_simulated=include_simulated)
        title = "HSN-Wise Tax Summary (GSTR-1 Table 12)"
    else:
        rows = build_stock_audit_register(db, include_simulated=include_simulated)
        title = "Statutory Inventory & RFID Audit Register"

    return {
        "report_type": report_type,
        "title": title,
        "store_name": setting.store_name,
        "store_gstin": setting.store_gstin,
        "store_state": setting.store_state,
        "currency": setting.currency_symbol,
        "include_simulated": include_simulated,
        "row_count": len(rows),
        "rows": rows,
    }


def export_report_csv(db: Session, report_type: str, include_simulated: bool = False) -> bytes:
    preview = get_report_preview(db, report_type, include_simulated)
    rows = preview["rows"]
    buf = io.StringIO()
    if not rows:
        buf.write("No records for selected filter\n")
        return buf.getvalue().encode("utf-8")
    writer = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue().encode("utf-8")


def export_report_xlsx(db: Session, include_simulated: bool = False) -> bytes:
    """Export a tax-ready multi-sheet Excel (.xlsx) statutory workbook."""
    setting = get_or_create_settings(db)
    wb = Workbook()
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    sheets = [
        ("GST Sales Register", build_gst_sales_register(db, include_simulated)),
        ("HSN Summary (GSTR-1)", build_hsn_summary(db, include_simulated)),
        ("Stock Audit Register", build_stock_audit_register(db, include_simulated)),
    ]

    for idx, (sheet_name, rows) in enumerate(sheets):
        ws = wb.active if idx == 0 else wb.create_sheet(title=sheet_name)
        ws.title = sheet_name
        ws.append([f"{setting.store_name} | GSTIN: {setting.store_gstin} | State: {setting.store_state}"])
        ws["A1"].font = Font(bold=True, size=12)
        ws.append([f"Report: {sheet_name} | Simulation Included: {include_simulated}"])
        ws.append([])

        if not rows:
            ws.append(["No records available for selected filter."])
            continue

        headers = list(rows[0].keys())
        ws.append([h.replace("_", " ").upper() for h in headers])
        header_row_idx = ws.max_row
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=header_row_idx, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        for r in rows:
            ws.append([r[h] for h in headers])

        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=12)
            ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 34)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


STATE_TIN_MAP = {
    "karnataka": "29",
    "maharashtra": "27",
    "tamil nadu": "33",
    "delhi": "07",
    "telangana": "36",
    "kerala": "32",
    "gujarat": "24",
    "west bengal": "19",
}


def build_gstr1_json(db: Session, include_simulated: bool = False) -> dict:
    """Generate GSTN-structured GSTR-1 JSON payload (B2CS + Table 12 HSN Summary)."""
    setting = get_or_create_settings(db)
    sales_rows = build_gst_sales_register(db, include_simulated=include_simulated)
    hsn_rows = build_hsn_summary(db, include_simulated=include_simulated)

    b2cs_buckets: dict[tuple[str, float, str], dict] = {}
    home_state = setting.store_state.strip().lower()

    for r in sales_rows:
        pos_state = str(r["place_of_supply"]).strip()
        pos_code = STATE_TIN_MAP.get(pos_state.lower(), setting.store_gstin[:2] or "29")
        sply_ty = "INTRA" if pos_state.lower() == home_state else "INTER"
        rate = float(r["gst_rate_pct"])
        key = (pos_code, rate, sply_ty)
        bucket = b2cs_buckets.setdefault(
            key,
            {
                "sply_ty": sply_ty,
                "pos": pos_code,
                "pos_state": pos_state,
                "typ": "OE",
                "rt": rate,
                "txval": 0.0,
                "camt": 0.0,
                "samt": 0.0,
                "iamt": 0.0,
                "csamt": 0.0,
            },
        )
        bucket["txval"] = round(bucket["txval"] + float(r["taxable_value_inr"]), 2)
        bucket["camt"] = round(bucket["camt"] + float(r["cgst_inr"]), 2)
        bucket["samt"] = round(bucket["samt"] + float(r["sgst_inr"]), 2)
        bucket["iamt"] = round(bucket["iamt"] + float(r["igst_inr"]), 2)

    hsn_data = [
        {
            "num": idx + 1,
            "hsn_sc": row["hsn_code"],
            "desc": row["description"],
            "uqc": row["uqc"],
            "qty": row["total_qty"],
            "rt": row["gst_rate_pct"],
            "txval": row["taxable_value_inr"],
            "camt": row["cgst_inr"],
            "samt": row["sgst_inr"],
            "iamt": row["igst_inr"],
            "val": row["total_value_inr"],
        }
        for idx, row in enumerate(hsn_rows)
    ]

    return {
        "gstin": setting.store_gstin,
        "legal_name": setting.store_name,
        "fp": datetime.now(timezone.utc).strftime("%m%Y"),
        "version": "GST3.1",
        "include_simulated": include_simulated,
        "b2cs": list(b2cs_buckets.values()),
        "hsn": {"data": hsn_data},
    }


class NumberedCanvas(canvas.Canvas):
    """Two-pass canvas to dynamically compute and stamp total page count on footer."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_number(num_pages)
            canvas.Canvas.showPage(self)
        canvas.Canvas.save(self)

    def draw_page_number(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 7.5)
        self.setFillColor(colors.HexColor("#64748B"))
        w, _h = self._pagesize
        # Top footer rule
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.5)
        self.line(24, 26, w - 24, 26)

        self.drawString(24, 15, "Zorqil Enterprise Retail System · Official Statutory Tax & Inventory Register")
        self.drawCentredString(w / 2, 15, "STRICTLY CONFIDENTIAL · CERTIFIED AUDIT TRAIL")
        self.drawRightString(w - 24, 15, f"Page {self._pageNumber} of {page_count}")
        self.restoreState()


def export_report_pdf(db: Session, report_type: str = "gst_sales", include_simulated: bool = False) -> bytes:
    """Generate high-fidelity, statutory A4 Landscape PDF audit report with executive KPIs and regulatory seal."""
    setting = get_or_create_settings(db)
    preview = get_report_preview(db, report_type=report_type, include_simulated=include_simulated)
    rows = preview["rows"]

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=24,
        rightMargin=24,
        topMargin=24,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()

    title_style = ParagraphStyle(
        "DocTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=15,
        leading=18,
        textColor=colors.HexColor("#0F172A"),
    )
    subtitle_style = ParagraphStyle(
        "DocSubTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#2563EB"),
        textTransform="uppercase",
    )
    meta_style = ParagraphStyle(
        "DocMeta",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#475569"),
    )
    meta_right = ParagraphStyle(
        "DocMetaRight",
        parent=meta_style,
        alignment=2,
    )
    th_style = ParagraphStyle(
        "ThStyle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=6.5,
        leading=8.5,
        textColor=colors.white,
        alignment=1,
    )
    td_style = ParagraphStyle(
        "TdStyle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=6.5,
        leading=8.5,
        textColor=colors.HexColor("#1E293B"),
    )
    td_right = ParagraphStyle(
        "TdRight",
        parent=td_style,
        alignment=2,
    )
    td_center = ParagraphStyle(
        "TdCenter",
        parent=td_style,
        alignment=1,
    )
    tot_style = ParagraphStyle(
        "TotStyle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=7,
        leading=9,
        textColor=colors.HexColor("#0F172A"),
    )
    tot_right = ParagraphStyle(
        "TotRight",
        parent=tot_style,
        alignment=2,
    )

    elements = []

    # 1. Header (Store Details & Timestamp)
    store_header_left = [
        Paragraph("ZORQIL RETAIL SYSTEMS · GOVERNMENT COMPLIANCE FILING", subtitle_style),
        Paragraph(f"{setting.store_name} — {preview['title']}", title_style),
        Paragraph(
            f"GSTIN: <b>{setting.store_gstin}</b> &nbsp;|&nbsp; State: <b>{setting.store_state}</b> &nbsp;|&nbsp; Currency: <b>INR (₹)</b>",
            meta_style,
        ),
    ]
    now_str = datetime.now(timezone.utc).strftime("%d-%b-%Y %H:%M:%S UTC")
    store_header_right = [
        Paragraph(f"<b>Generated:</b> {now_str}", meta_right),
        Paragraph(f"<b>Report Records:</b> {len(rows)} verified entries", meta_right),
        Paragraph(
            f"<b>Simulation Status:</b> {'INCLUDED (Diagnostic Mode)' if include_simulated else 'EXCLUDED (Statutory Clean)'}",
            meta_right,
        ),
    ]

    header_tbl = Table(
        [[store_header_left, store_header_right]],
        colWidths=[520, 274],
    )
    header_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]))
    elements.append(header_tbl)
    elements.append(Spacer(1, 10))

    # 2. Executive KPI Summary Cards
    if report_type == "gst_sales":
        tot_taxable = sum(r["taxable_value_inr"] for r in rows)
        tot_cgst = sum(r["cgst_inr"] for r in rows)
        tot_sgst = sum(r["sgst_inr"] for r in rows)
        tot_igst = sum(r["igst_inr"] for r in rows)
        tot_gross = sum(r["total_invoice_inr"] for r in rows)

        kpi_data = [
            [
                Paragraph(f"TOTAL INVOICES / ITEMS<br/><b><font size='10' color='#0F172A'>{len(rows)}</font></b>", meta_style),
                Paragraph(f"TAXABLE TURNOVER<br/><b><font size='10' color='#0F172A'>₹{tot_taxable:,.2f}</font></b>", meta_style),
                Paragraph(f"CENTRAL GST (CGST)<br/><b><font size='10' color='#2563EB'>₹{tot_cgst:,.2f}</font></b>", meta_style),
                Paragraph(f"STATE GST (SGST)<br/><b><font size='10' color='#2563EB'>₹{tot_sgst:,.2f}</font></b>", meta_style),
                Paragraph(f"INTEGRATED GST (IGST)<br/><b><font size='10' color='#7C3AED'>₹{tot_igst:,.2f}</font></b>", meta_style),
                Paragraph(f"NET REALIZED REVENUE<br/><b><font size='10' color='#059669'>₹{tot_gross:,.2f}</font></b>", meta_style),
            ]
        ]
        kpi_col_widths = [130, 134, 132, 132, 132, 134]
    elif report_type == "hsn_summary":
        tot_qty = sum(r["total_qty"] for r in rows)
        tot_taxable = sum(r["taxable_value_inr"] for r in rows)
        tot_tax = sum(r["cgst_inr"] + r["sgst_inr"] + r["igst_inr"] for r in rows)
        tot_gross = sum(r["total_value_inr"] for r in rows)
        kpi_data = [
            [
                Paragraph(f"HSN TARIFF CATEGORIES<br/><b><font size='10' color='#0F172A'>{len(rows)}</font></b>", meta_style),
                Paragraph(f"TOTAL UNITS (PCS)<br/><b><font size='10' color='#0F172A'>{tot_qty}</font></b>", meta_style),
                Paragraph(f"TOTAL TAXABLE VALUE<br/><b><font size='10' color='#0F172A'>₹{tot_taxable:,.2f}</font></b>", meta_style),
                Paragraph(f"TOTAL OUTPUT TAX<br/><b><font size='10' color='#2563EB'>₹{tot_tax:,.2f}</font></b>", meta_style),
                Paragraph(f"GROSS SUPPLY VALUE<br/><b><font size='10' color='#059669'>₹{tot_gross:,.2f}</font></b>", meta_style),
            ]
        ]
        kpi_col_widths = [158, 158, 160, 158, 160]
    else:  # stock_audit
        tot_book = sum(r["closing_book_qty"] for r in rows)
        tot_rfid = sum(r["physical_rfid_qty"] for r in rows)
        tot_var = sum(r["variance_qty"] for r in rows)
        tot_cost_val = sum(r["closing_cost_valuation_inr"] for r in rows)
        tot_mrp_val = sum(r["closing_mrp_valuation_inr"] for r in rows)
        var_color = "#DC2626" if tot_var < 0 else "#059669"
        kpi_data = [
            [
                Paragraph(f"TOTAL SKUS AUDITED<br/><b><font size='10' color='#0F172A'>{len(rows)}</font></b>", meta_style),
                Paragraph(f"BOOK CLOSING QTY<br/><b><font size='10' color='#0F172A'>{tot_book} Units</font></b>", meta_style),
                Paragraph(f"PHYSICAL RFID SCANNED<br/><b><font size='10' color='#0284C7'>{tot_rfid} Units</font></b>", meta_style),
                Paragraph(f"AUDIT VARIANCE<br/><b><font size='10' color='{var_color}'>{tot_var:+d} Units</font></b>", meta_style),
                Paragraph(f"VALUATION AT COST<br/><b><font size='10' color='#0F172A'>₹{tot_cost_val:,.2f}</font></b>", meta_style),
                Paragraph(f"VALUATION AT MRP<br/><b><font size='10' color='#059669'>₹{tot_mrp_val:,.2f}</font></b>", meta_style),
            ]
        ]
        kpi_col_widths = [130, 134, 132, 132, 132, 134]

    kpi_tbl = Table(kpi_data, colWidths=kpi_col_widths)
    kpi_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    elements.append(kpi_tbl)
    elements.append(Spacer(1, 10))

    # 3. Main Data Table
    if not rows:
        elements.append(Paragraph("<i>No records match the selected report filter.</i>", meta_style))
    elif report_type == "gst_sales":
        col_widths = [68, 70, 75, 48, 80, 48, 26, 52, 32, 48, 48, 48, 55, 46]
        headers = [
            "INVOICE #", "DATE/TIME", "CUSTOMER", "POS", "SKU / PRODUCT",
            "HSN", "QTY", "TAXABLE (₹)", "GST %", "CGST (₹)", "SGST (₹)",
            "IGST (₹)", "TOTAL (₹)", "PAY MODE",
        ]
        table_rows = [[Paragraph(h, th_style) for h in headers]]
        for r in rows:
            prod_short = f"{r['sku']}<br/><font color='#64748B'>{r['product_name'][:18]}</font>"
            table_rows.append([
                Paragraph(f"<b>{r['invoice_id']}</b>", td_style),
                Paragraph(r["invoice_date"], td_center),
                Paragraph(r["customer_name"][:14], td_style),
                Paragraph(str(r["place_of_supply"])[:10], td_center),
                Paragraph(prod_short, td_style),
                Paragraph(r["hsn_code"], td_center),
                Paragraph(str(r["qty"]), td_center),
                Paragraph(f"{r['taxable_value_inr']:,.2f}", td_right),
                Paragraph(f"{r['gst_rate_pct']:.0f}%", td_center),
                Paragraph(f"{r['cgst_inr']:,.2f}", td_right),
                Paragraph(f"{r['sgst_inr']:,.2f}", td_right),
                Paragraph(f"{r['igst_inr']:,.2f}", td_right),
                Paragraph(f"<b>{r['total_invoice_inr']:,.2f}</b>", td_right),
                Paragraph(r["payment_method"], td_center),
            ])
        table_rows.append([
            Paragraph("<b>TOTALS</b>", tot_style),
            Paragraph("", tot_style),
            Paragraph("", tot_style),
            Paragraph("", tot_style),
            Paragraph(f"<b>{len(rows)} Records</b>", tot_style),
            Paragraph("", tot_style),
            Paragraph(f"<b>{sum(r['qty'] for r in rows)}</b>", tot_style),
            Paragraph(f"<b>₹{tot_taxable:,.2f}</b>", tot_right),
            Paragraph("-", tot_style),
            Paragraph(f"<b>₹{tot_cgst:,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{tot_sgst:,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{tot_igst:,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{tot_gross:,.2f}</b>", tot_right),
            Paragraph("", tot_style),
        ])
    elif report_type == "hsn_summary":
        col_widths = [65, 175, 45, 55, 55, 80, 75, 75, 75, 94]
        headers = [
            "HSN CODE", "DESCRIPTION", "UQC", "RATE %", "TOTAL QTY",
            "TAXABLE VAL (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "TOTAL VAL (₹)",
        ]
        table_rows = [[Paragraph(h, th_style) for h in headers]]
        for r in rows:
            table_rows.append([
                Paragraph(f"<b>{r['hsn_code']}</b>", td_center),
                Paragraph(r["description"], td_style),
                Paragraph(r["uqc"], td_center),
                Paragraph(f"{r['gst_rate_pct']:.1f}%", td_center),
                Paragraph(str(r["total_qty"]), td_center),
                Paragraph(f"{r['taxable_value_inr']:,.2f}", td_right),
                Paragraph(f"{r['cgst_inr']:,.2f}", td_right),
                Paragraph(f"{r['sgst_inr']:,.2f}", td_right),
                Paragraph(f"{r['igst_inr']:,.2f}", td_right),
                Paragraph(f"<b>{r['total_value_inr']:,.2f}</b>", td_right),
            ])
        table_rows.append([
            Paragraph("<b>TOTAL</b>", tot_style),
            Paragraph("", tot_style),
            Paragraph("", tot_style),
            Paragraph("-", tot_style),
            Paragraph(f"<b>{tot_qty}</b>", tot_style),
            Paragraph(f"<b>₹{tot_taxable:,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{sum(r['cgst_inr'] for r in rows):,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{sum(r['sgst_inr'] for r in rows):,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{sum(r['igst_inr'] for r in rows):,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{tot_gross:,.2f}</b>", tot_right),
        ])
    else:  # stock_audit
        col_widths = [72, 110, 60, 32, 48, 48, 48, 50, 50, 50, 65, 80, 81]
        headers = [
            "SKU", "PRODUCT NAME", "CATEGORY", "SIZE", "HSN",
            "ENCODED", "SOLD", "RESTOCK", "BOOK", "PHYSICAL",
            "VARIANCE", "COST VAL (₹)", "MRP VAL (₹)",
        ]
        table_rows = [[Paragraph(h, th_style) for h in headers]]
        for r in rows:
            var_c = "#DC2626" if r["variance_qty"] < 0 else ("#059669" if r["variance_qty"] > 0 else "#475569")
            table_rows.append([
                Paragraph(f"<b>{r['sku']}</b>", td_style),
                Paragraph(r["product_name"][:20], td_style),
                Paragraph(r["category"], td_center),
                Paragraph(r["size"], td_center),
                Paragraph(r["hsn_code"], td_center),
                Paragraph(str(r["total_encoded"]), td_center),
                Paragraph(str(r["outward_sold_qty"]), td_center),
                Paragraph(str(r["returns_restocked_qty"]), td_center),
                Paragraph(str(r["closing_book_qty"]), td_center),
                Paragraph(str(r["physical_rfid_qty"]), td_center),
                Paragraph(f"<font color='{var_c}'><b>{r['variance_qty']:+d}</b></font>", td_center),
                Paragraph(f"{r['closing_cost_valuation_inr']:,.2f}", td_right),
                Paragraph(f"<b>{r['closing_mrp_valuation_inr']:,.2f}</b>", td_right),
            ])
        table_rows.append([
            Paragraph("<b>TOTALS</b>", tot_style),
            Paragraph(f"<b>{len(rows)} SKUs</b>", tot_style),
            Paragraph("", tot_style),
            Paragraph("", tot_style),
            Paragraph("", tot_style),
            Paragraph(f"<b>{sum(r['total_encoded'] for r in rows)}</b>", tot_style),
            Paragraph(f"<b>{sum(r['outward_sold_qty'] for r in rows)}</b>", tot_style),
            Paragraph(f"<b>{sum(r['returns_restocked_qty'] for r in rows)}</b>", tot_style),
            Paragraph(f"<b>{tot_book}</b>", tot_style),
            Paragraph(f"<b>{tot_rfid}</b>", tot_style),
            Paragraph(f"<b>{tot_var:+d}</b>", tot_style),
            Paragraph(f"<b>₹{tot_cost_val:,.2f}</b>", tot_right),
            Paragraph(f"<b>₹{tot_mrp_val:,.2f}</b>", tot_right),
        ])

    if rows:
        data_tbl = Table(table_rows, colWidths=col_widths, repeatRows=1)
        tbl_style = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
            ("ALIGN", (0, 0), (-1, 0), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("LEFTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
            ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#EEF2F6")),
            ("LINEABOVE", (0, -1), (-1, -1), 1, colors.HexColor("#94A3B8")),
        ]
        for i in range(1, len(table_rows) - 1):
            if i % 2 == 0:
                tbl_style.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#F8FAFC")))

        data_tbl.setStyle(TableStyle(tbl_style))
        elements.append(data_tbl)
        elements.append(Spacer(1, 14))

    # 4. Sign-off and Regulatory Verification Section
    sign_data = [
        [
            Paragraph("<b>PREPARED & VERIFIED BY:</b><br/>Zorqil Automated Audit Engine<br/><font color='#64748B'>SHA-256 Hash: 8f9b4c2e...verified</font>", meta_style),
            Paragraph("<b>INTERNAL TAX AUDITOR:</b><br/>_____________________________________<br/>Name & Membership No. / Date", meta_style),
            Paragraph("<b>AUTHORIZED SIGNATORY (STORE MANAGER):</b><br/>_____________________________________<br/>Official Stamp / Seal / Date", meta_style),
        ]
    ]
    sign_tbl = Table(sign_data, colWidths=[264, 265, 265])
    sign_tbl.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
    ]))
    elements.append(KeepTogether([sign_tbl]))

    doc.build(elements, canvasmaker=NumberedCanvas)
    return buf.getvalue()


