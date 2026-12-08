from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class InStoreReturn(Base):
    __tablename__ = "in_store_returns"
    __table_args__ = (
        CheckConstraint(
            "return_mode IN ('EXPLICIT_RFID', 'RECONCILED_RFID', 'UNATTRIBUTED_RFID', 'NON_RFID_POOL')",
            name="ck_in_store_returns_mode",
        ),
        CheckConstraint("return_quantity > 0", name="ck_in_store_returns_qty_pos"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    return_ref: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    invoice_id: Mapped[str] = mapped_column(String(64), nullable=False)
    return_mode: Mapped[str] = mapped_column(
        String(24), nullable=False, default="EXPLICIT_RFID", server_default="EXPLICIT_RFID"
    )
    return_quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    epc: Mapped[str | None] = mapped_column(String(32), ForeignKey("rfid_tags.epc"), nullable=True, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku"), nullable=False)
    barcode_allocation_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("pos_barcode_allocations.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    explicit_allocation_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("pos_explicit_rfid_allocations.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    reason: Mapped[str] = mapped_column(String(120), nullable=False)
    condition: Mapped[str] = mapped_column(String(40), nullable=False, default="GOOD")
    refund_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="RETURN_IN_TRANSIT"
    )  # RETURN_IN_TRANSIT | RECEIVED_RESTOCKED
    restocked_zone_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    processed_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    processed_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OnlineOrder(Base):
    __tablename__ = "online_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    external_order_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    platform_name: Mapped[str] = mapped_column(String(64), nullable=False, default="Shopify / D2C Store")
    customer_name: Mapped[str] = mapped_column(String(120), nullable=False)
    customer_state: Mapped[str] = mapped_column(String(64), nullable=False, default="Maharashtra")
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku"), nullable=False)
    epc: Mapped[str | None] = mapped_column(String(32), ForeignKey("rfid_tags.epc"), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="SYNCED_PLACED"
    )  # SYNCED_PLACED | PACKED | SHIPPED | DELIVERED | RETURN_REQUESTED | RETURN_RECEIVED_RESTOCKED
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ordered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

