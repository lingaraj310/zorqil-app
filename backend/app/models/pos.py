from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.database import Base


class PosTransaction(Base):
    __tablename__ = "pos_transactions"
    __table_args__ = (
        UniqueConstraint("pos_vendor", "idempotency_key", name="uq_pos_vendor_idempotency"),
        CheckConstraint("checkout_mode IN ('RFID', 'BARCODE')", name="ck_pos_tx_checkout_mode"),
        CheckConstraint("payment_status IN ('PENDING', 'PAID', 'FAILED', 'REFUNDED')", name="ck_pos_tx_payment_status"),
        CheckConstraint("event_type IN ('SALE_COMPLETED', 'VOIDED', 'RETURNED')", name="ck_pos_tx_event_type"),
        CheckConstraint("discount_percent >= 0 AND discount_percent <= 100", name="ck_pos_tx_discount_pct"),
        CheckConstraint(
            "discount_amount >= 0 AND gross_subtotal >= 0 AND total_amount >= 0",
            name="ck_pos_tx_amounts_non_neg",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    pos_vendor: Mapped[str] = mapped_column(String(64), nullable=False, default="INVENTRA_COUNTER_POS")
    source_channel: Mapped[str] = mapped_column(String(32), nullable=False, default="COUNTER_POS")  # COUNTER_POS | EXTERNAL_POS_WEBHOOK
    checkout_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="RFID", server_default="RFID")
    event_type: Mapped[str] = mapped_column(String(32), nullable=False, default="SALE_COMPLETED")  # SALE_COMPLETED | VOIDED | RETURNED
    payment_method: Mapped[str] = mapped_column(String(32), nullable=False, default="UPI")  # CASH | CARD | UPI
    payment_status: Mapped[str] = mapped_column(String(32), nullable=False, default="PAID", server_default="PAID")
    payment_confirmation_method: Mapped[str] = mapped_column(
        String(32), nullable=False, default="MANUAL", server_default="MANUAL"
    )
    payment_confirmed_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    payment_confirmed_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    payment_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    counter_device_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Walk-in Customer")
    customer_state: Mapped[str] = mapped_column(String(64), nullable=False, default="Karnataka")
    gross_subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0.00")
    discount_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.00"), server_default="0.00")
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0.00")
    subtotal_taxable: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    sgst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    igst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    cashier_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    cashier_username: Mapped[str] = mapped_column(String(64), nullable=False, default="user")
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    voided_by_user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    voided_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    void_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    completed_at_utc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    items: Mapped[list["PosTransactionItem"]] = relationship(
        "PosTransactionItem", back_populates="transaction", cascade="all, delete-orphan"
    )


class PosTransactionItem(Base):
    __tablename__ = "pos_transaction_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku"), nullable=False)
    barcode: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    epc: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    product_name: Mapped[str] = mapped_column(String(160), nullable=False)
    hsn_code: Mapped[str] = mapped_column(String(16), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0.00")
    taxable_value: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    gst_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    sgst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    igst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    transaction: Mapped[PosTransaction] = relationship("PosTransaction", back_populates="items")
    explicit_rfid_allocation = relationship(
        "PosExplicitRfidAllocation", back_populates="transaction_item", uselist=False, cascade="all, delete-orphan"
    )
    barcode_allocation = relationship(
        "PosBarcodeAllocation", back_populates="transaction_item", uselist=False, cascade="all, delete-orphan"
    )

