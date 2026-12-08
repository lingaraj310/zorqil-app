import json
from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import get_current_user
from ..services.report_service import (
    build_gstr1_json,
    export_report_csv,
    export_report_pdf,
    export_report_xlsx,
    get_report_preview,
)

router = APIRouter(prefix="/api/v1/reports", tags=["Tax & Audit Reports"])


@router.get("/preview")
def preview_report(
    report_type: str = "gst_sales",
    include_simulated: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_report_preview(db, report_type=report_type, include_simulated=include_simulated)


@router.get("/export/csv")
def download_csv(
    report_type: str = "gst_sales",
    include_simulated: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = export_report_csv(db, report_type=report_type, include_simulated=include_simulated)
    filename = f"Zorqil_{report_type}.csv"
    return Response(
        content=data,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/xlsx")
def download_xlsx(
    include_simulated: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = export_report_xlsx(db, include_simulated=include_simulated)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Zorqil_GST_Audit_Workbook.xlsx"'},
    )


@router.get("/export/pdf")
def download_pdf(
    report_type: str = "gst_sales",
    include_simulated: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = export_report_pdf(db, report_type=report_type, include_simulated=include_simulated)
    filename = f"Zorqil_Statutory_{report_type}.pdf"
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/gstr1-json")
def download_gstr1_json(
    include_simulated: bool = False,
    _user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    payload = build_gstr1_json(db, include_simulated=include_simulated)
    raw = json.dumps(payload, indent=2).encode("utf-8")
    return Response(
        content=raw,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="Zorqil_GSTR1.json"'},
    )

