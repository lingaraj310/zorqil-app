from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, Field


class ReturnCreateIn(BaseModel):
    invoice_id: str = Field(default="MANUAL-RETURN")
    epc: str = Field(..., min_length=12, max_length=32)
    reason: str = Field(default="Size / Fit Issue")
    condition: str = Field(default="GOOD")
    is_simulated: bool = False


class ReturnReceiveIn(BaseModel):
    target_zone_id: str = Field(default="G1-SHIRTS")


class InStoreReturnOut(BaseModel):
    id: int
    return_ref: str
    invoice_id: str
    epc: str
    sku: str
    reason: str
    condition: str
    refund_amount: Decimal
    status: str
    restocked_zone_id: str | None
    is_simulated: bool
    created_at: datetime
    received_at: datetime | None

    model_config = {"from_attributes": True}


class OnlineOrderSyncIn(BaseModel):
    external_order_id: str = Field(..., min_length=3, max_length=64)
    platform_name: str = Field(default="Shopify / D2C Store")
    customer_name: str = Field(..., min_length=2)
    customer_state: str = Field(default="Maharashtra")
    sku: str
    quantity: int = Field(default=1, ge=1, le=20)
    is_simulated: bool = False


class OnlineOrderStatusIn(BaseModel):
    status: str  # PACKED | SHIPPED | DELIVERED | RETURN_REQUESTED | RETURN_RECEIVED_RESTOCKED
    target_zone_id: str = Field(default="G1-SHIRTS")


class OnlineOrderOut(BaseModel):
    id: int
    external_order_id: str
    platform_name: str
    customer_name: str
    customer_state: str
    sku: str
    epc: str | None
    quantity: int
    total_amount: Decimal
    status: str
    is_simulated: bool
    ordered_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

