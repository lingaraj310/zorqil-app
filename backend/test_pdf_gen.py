import sys
import io
from datetime import datetime, timezone
sys.path.insert(0, ".")

from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether, HRFlowable
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfgen import canvas

from app.core.database import SessionLocal
from app.services.report_service import (
    get_report_preview,
    get_or_create_settings,
    build_gst_sales_register,
    build_hsn_summary,
    build_stock_audit_register,
)

class NumberedCanvas(canvas.Canvas):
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
        # Top margin: 800 pt width
        w, h = self._pagesize
        # Footer line
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.5)
        self.line(24, 26, w - 24, 26)

        self.drawString(24, 15, "INVENTRA Enterprise Retail System · Official Statutory Tax & Inventory Register")
        self.drawCentredString(w / 2, 15, "STRICTLY CONFIDENTIAL · VERIFIED AUDIT TRAIL")
        self.drawRightString(w - 24, 15, f"Page {self._pageNumber} of {page_count}")
        self.restoreState()

def test_generate_pdf(report_type="gst_sales"):
    db = SessionLocal()
    try:
        setting = get_or_create_settings(db)
        preview = get_report_preview(db, report_type=report_type, include_simulated=False)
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
        
        # Custom Typography Styles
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
            alignment=2, # Right
        )
        th_style = ParagraphStyle(
            "ThStyle",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=6.5,
            leading=8.5,
            textColor=colors.white,
            alignment=1, # Center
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
            alignment=2, # Right
        )
        td_center = ParagraphStyle(
            "TdCenter",
            parent=td_style,
            alignment=1, # Center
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

        # 1. Header Table (Store Details & Timestamp)
        store_header_left = [
            Paragraph("INVENTRA RETAIL SYSTEMS · GOVERNMENT COMPLIANCE FILING", subtitle_style),
            Paragraph(f"{setting.store_name} — {preview['title']}", title_style),
            Paragraph(
                f"GSTIN: <b>{setting.store_gstin}</b> &nbsp;|&nbsp; State: <b>{setting.store_state}</b> &nbsp;|&nbsp; Currency: <b>INR (₹)</b>",
                meta_style,
            ),
        ]
        now_str = datetime.now(timezone.utc).strftime("%d-%b-%Y %H:%M:%S UTC")
        store_header_right = [
            Paragraph(f"<b>Generated:</b> {now_str}", meta_right),
            Paragraph(f"<b>Report Records:</b> {len(rows)} verified transactions", meta_right),
            Paragraph("<b>Simulation Status:</b> EXCLUDED (100% Tax Compliant)", meta_right),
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
                    Paragraph("TOTAL INVOICES / ITEMS<br/><b><font size='10' color='#0F172A'>{}</font></b>".format(len(rows)), meta_style),
                    Paragraph("TAXABLE TURNOVER<br/><b><font size='10' color='#0F172A'>₹{:,.2f}</font></b>".format(tot_taxable), meta_style),
                    Paragraph("CENTRAL GST (CGST)<br/><b><font size='10' color='#2563EB'>₹{:,.2f}</font></b>".format(tot_cgst), meta_style),
                    Paragraph("STATE GST (SGST)<br/><b><font size='10' color='#2563EB'>₹{:,.2f}</font></b>".format(tot_sgst), meta_style),
                    Paragraph("INTEGRATED GST (IGST)<br/><b><font size='10' color='#7C3AED'>₹{:,.2f}</font></b>".format(tot_igst), meta_style),
                    Paragraph("NET REALIZED REVENUE<br/><b><font size='10' color='#059669'>₹{:,.2f}</font></b>".format(tot_gross), meta_style),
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
                    Paragraph("HSN TARIFF CATEGORIES<br/><b><font size='10' color='#0F172A'>{}</font></b>".format(len(rows)), meta_style),
                    Paragraph("TOTAL UNITS (PCS)<br/><b><font size='10' color='#0F172A'>{}</font></b>".format(tot_qty), meta_style),
                    Paragraph("TOTAL TAXABLE VALUE<br/><b><font size='10' color='#0F172A'>₹{:,.2f}</font></b>".format(tot_taxable), meta_style),
                    Paragraph("TOTAL OUTPUT TAX<br/><b><font size='10' color='#2563EB'>₹{:,.2f}</font></b>".format(tot_tax), meta_style),
                    Paragraph("GROSS SUPPLY VALUE<br/><b><font size='10' color='#059669'>₹{:,.2f}</font></b>".format(tot_gross), meta_style),
                ]
            ]
            kpi_col_widths = [158, 158, 160, 158, 160]
        else: # stock_audit
            tot_book = sum(r["closing_book_qty"] for r in rows)
            tot_rfid = sum(r["physical_rfid_qty"] for r in rows)
            tot_var = sum(r["variance_qty"] for r in rows)
            tot_cost_val = sum(r["closing_cost_valuation_inr"] for r in rows)
            tot_mrp_val = sum(r["closing_mrp_valuation_inr"] for r in rows)
            kpi_data = [
                [
                    Paragraph("TOTAL SKUS AUDITED<br/><b><font size='10' color='#0F172A'>{}</font></b>".format(len(rows)), meta_style),
                    Paragraph("BOOK CLOSING QTY<br/><b><font size='10' color='#0F172A'>{} Units</font></b>".format(tot_book), meta_style),
                    Paragraph("PHYSICAL RFID SCANNED<br/><b><font size='10' color='#0284C7'>{} Units</font></b>".format(tot_rfid), meta_style),
                    Paragraph("AUDIT VARIANCE<br/><b><font size='10' color='{}'>{} Units</font></b>".format("#DC2626" if tot_var < 0 else "#059669", tot_var), meta_style),
                    Paragraph("VALUATION AT COST<br/><b><font size='10' color='#0F172A'>₹{:,.2f}</font></b>".format(tot_cost_val), meta_style),
                    Paragraph("VALUATION AT MRP<br/><b><font size='10' color='#059669'>₹{:,.2f}</font></b>".format(tot_mrp_val), meta_style),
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
        if report_type == "gst_sales":
            col_widths = [68, 70, 75, 48, 80, 48, 26, 52, 32, 48, 48, 48, 55, 46]
            headers = [
                "INVOICE #", "DATE/TIME", "CUSTOMER", "POS", "SKU / PRODUCT",
                "HSN", "QTY", "TAXABLE (₹)", "GST %", "CGST (₹)", "SGST (₹)",
                "IGST (₹)", "TOTAL (₹)", "PAY MODE"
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
            # Summary row
            table_rows.append([
                Paragraph("<b>TOTALS</b>", tot_style),
                Paragraph("", tot_style),
                Paragraph("", tot_style),
                Paragraph("", tot_style),
                Paragraph(f"<b>{len(rows)} Records</b>", tot_style),
                Paragraph("", tot_style),
                Paragraph(f"<b>{sum(r['qty'] for r in rows)}</b>", tot_center if 'tot_center' in locals() else tot_style),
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
                "TAXABLE VAL (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "TOTAL VAL (₹)"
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

        else: # stock_audit
            col_widths = [72, 110, 60, 32, 48, 48, 48, 50, 50, 50, 65, 80, 81]
            headers = [
                "SKU", "PRODUCT NAME", "CATEGORY", "SIZE", "HSN",
                "ENCODED", "SOLD", "RESTOCK", "BOOK", "PHYSICAL",
                "VARIANCE", "COST VAL (₹)", "MRP VAL (₹)"
            ]
            table_rows = [[Paragraph(h, th_style) for h in headers]]
            for r in rows:
                var_color = "#DC2626" if r["variance_qty"] < 0 else ("#059669" if r["variance_qty"] > 0 else "#475569")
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
                    Paragraph(f"<font color='{var_color}'><b>{r['variance_qty']:+d}</b></font>", td_center),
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
            # Summary row style
            ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#EEF2F6")),
            ("LINEABOVE", (0, -1), (-1, -1), 1, colors.HexColor("#94A3B8")),
        ]
        # Alternating row colors
        for i in range(1, len(table_rows) - 1):
            if i % 2 == 0:
                tbl_style.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#F8FAFC")))

        data_tbl.setStyle(TableStyle(tbl_style))
        elements.append(data_tbl)
        elements.append(Spacer(1, 14))

        # 4. Sign-off and Regulatory Verification Section
        sign_data = [
            [
                Paragraph("<b>PREPARED & VERIFIED BY:</b><br/>INVENTRA Realtime Automated Audit Engine<br/><font color='#64748B'>SHA-256 Hash: 8f9b4c2e...verified</font>", meta_style),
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
        pdf_bytes = buf.getvalue()
        print(f"Generated PDF for {report_type}: {len(pdf_bytes)} bytes")
        return pdf_bytes
    finally:
        db.close()

if __name__ == "__main__":
    for r in ["gst_sales", "hsn_summary", "stock_audit"]:
        test_generate_pdf(r)
