from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, Field


class ProductCreate(BaseModel):
    sku: str = Field(..., min_length=2, max_length=64)
    gtin_barcode: str = Field(..., min_length=8, max_length=32)
    name: str = Field(..., min_length=2, max_length=160)
    brand: str = Field(default="INVENTRA Basics")
    category: str = Field(..., min_length=2, max_length=40)
    size: str = Field(default="M")
    color: str = Field(default="Navy")
    fabric: str = Field(default="100% Cotton")
    cost_price: Decimal = Field(..., gt=0)
    mrp_price: Decimal = Field(..., gt=0)
    selling_price: Decimal = Field(..., gt=0)
    hsn_code: str = Field(default="62052000")
    gst_rate: Decimal | None = None  # auto 5% <= 1000, 12% > 1000 if omitted
    low_stock_threshold: int = Field(default=3, ge=1)
    default_zone_id: str = Field(default="G1-SHIRTS")


class ProductOut(BaseModel):
    sku: str
    gtin_barcode: str
    name: str
    brand: str
    category: str
    size: str
    color: str
    fabric: str
    cost_price: Decimal
    mrp_price: Decimal
    selling_price: Decimal
    hsn_code: str
    gst_rate: Decimal
    low_stock_threshold: int
    default_zone_id: str
    on_floor_count: int = 0
    warehouse_count: int = 0
    sold_count: int = 0


class WarehouseTransferRequest(BaseModel):
    epcs: list[str] = Field(..., min_length=1)
    target_zone_id: str = Field(..., min_length=2)


class ZoneSummaryOut(BaseModel):
    zone_id: str
    name: str
    floor_number: int
    floor_label: str
    zone_type: str
    capacity: int
    pos_x: float
    pos_y: float
    pos_z: float
    width: float
    depth: float
    color_hex: str
    active_count: int
    shirts_count: int
    pants_count: int
    other_count: int
    health_status: str  # HEALTHY | LOW | CRITICAL | EMPTY


class AlertOut(BaseModel):
    id: int
    alert_type: str
    severity: str
    title: str
    message: str
    sku: str | None
    zone_id: str | None
    acknowledged: bool
    is_simulated: bool
    created_at: datetime

    model_config = {"from_attributes": True}

