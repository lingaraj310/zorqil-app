from pydantic import BaseModel


class ReportFilterParams(BaseModel):
    report_type: str = "gst_sales"  # gst_sales | hsn_summary | stock_audit
    include_simulated: bool = False

