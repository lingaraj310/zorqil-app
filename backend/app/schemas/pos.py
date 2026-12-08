from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, Field


class PosLineItemIn(BaseModel):
    sku: str | None = None
    barcode: str | None = None
    epc: str | None = None
    quantity: int = Field(default=1, ge=1, le=100)
    unit_price: Decimal | None = None


class PosTransactionIn(BaseModel):
    pos_vendor: str = Field(default="EXTERNAL_POS_WEBHOOK")
    invoice_id: str = Field(..., min_length=2, max_length=64)
    idempotency_key: str = Field(..., min_length=4, max_length=128)
    event_type: str = Field(default="SALE_COMPLETED")  # SALE_COMPLETED | VOIDED
    payment_method: str = Field(default="UPI")
    customer_name: str = Field(default="Walk-in Customer")
    customer_state: str = Field(default="Karnataka")
    line_items: list[PosLineItemIn] = Field(..., min_length=1)
    is_simulated: bool = False


class PosCheckoutRequest(BaseModel):
    epcs: list[str] = Field(default_factory=list)
    skus: list[dict] = Field(default_factory=list)  # [{"sku": "...", "quantity": 1}]
    payment_method: str = Field(default="UPI")
    customer_name: str = Field(default="Walk-in Customer")
    customer_state: str = Field(default="Karnataka")
    is_simulated: bool = False


class PosReturnWebhookIn(BaseModel):
    invoice_id: str
    epc: str | None = None
    sku: str | None = None
    reason: str = Field(default="Size / Fit Issue")
    condition: str = Field(default="GOOD")
    is_simulated: bool = False


class PosTransactionItemOut(BaseModel):
    id: int
    sku: str
    epc: str | None
    product_name: str
    hsn_code: str
    quantity: int
    unit_price: Decimal
    taxable_value: Decimal
    gst_rate: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    line_total: Decimal

    model_config = {"from_attributes": True}


class PosTransactionOut(BaseModel):
    id: int
    invoice_id: str
    idempotency_key: str
    pos_vendor: str
    source_channel: str
    event_type: str
    payment_method: str
    customer_name: str
    customer_state: str
    subtotal_taxable: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    total_amount: Decimal
    cashier_username: str
    is_simulated: bool
    completed_at_utc: datetime
    items: list[PosTransactionItemOut] = []

    model_config = {"from_attributes": True}

