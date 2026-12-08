from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class InventoryMovement(Base):
    """Immutable EPCIS-style ledger recording every item/stock state transition."""

    __tablename__ = "inventory_movements"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_inv_movements_qty_pos"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    epc: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    sku: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    allocation_source: Mapped[str | None] = mapped_column(String(32), nullable=True)  # EXPLICIT_RFID | NON_RFID_POOL | UNATTRIBUTED_RFID | RECONCILED_RFID
    event_type: Mapped[str] = mapped_column(
        String(40), nullable=False, index=True
    )  # ENCODED | SCANNED | TRANSFERRED | SOLD_POS | SOLD_POS_NON_RFID | SOLD_POS_UNATTRIBUTED_RFID | RECONCILED_SOLD | VOID_RESTORED_RFID | SOLD_ONLINE | RETURN_LOGGED | RESTOCKED
    from_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    to_status: Mapped[str] = mapped_column(String(32), nullable=False)
    from_zone_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    to_zone_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    actor_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    actor: Mapped[str] = mapped_column(String(64), nullable=False)
    reference_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    trace_id: Mapped[str] = mapped_column(String(32), nullable=False, default="-")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class StockAlert(Base):
    __tablename__ = "stock_alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    alert_type: Mapped[str] = mapped_column(
        String(32), nullable=False, index=True
    )  # LOW_STOCK | OUT_OF_STOCK | ZONE_MISMATCH | DEVICE_OFFLINE
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="WARNING")  # INFO | WARNING | CRITICAL
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    sku: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    zone_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class StoreSetting(Base):
    __tablename__ = "store_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    store_name: Mapped[str] = mapped_column(String(120), nullable=False, default="INVENTRA Apparel Retail")
    store_gstin: Mapped[str] = mapped_column(String(32), nullable=False, default="29ABCDE1234F1Z5")
    store_state: Mapped[str] = mapped_column(String(64), nullable=False, default="Karnataka")
    currency_symbol: Mapped[str] = mapped_column(String(8), nullable=False, default="₹")
    category_low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    sku_low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    min_rssi_threshold_dbm: Mapped[int] = mapped_column(Integer, nullable=False, default=-68)
    splash_duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=2200)
    default_theme: Mapped[str] = mapped_column(String(16), nullable=False, default="light")
    pos_vendor_name: Mapped[str] = mapped_column(String(64), nullable=False, default="Odoo / Generic Webhook POS")
    pos_reader_model: Mapped[str] = mapped_column(String(64), nullable=False, default="CHAFON CF-RU5102 (865-868 MHz)")
    handheld_reader_model: Mapped[str] = mapped_column(String(64), nullable=False, default="CHAFON MU910-M + ESP32-S3")
    opening_stock_activated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    max_cashier_discount_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("10.00"), server_default="10.00"
    )
    max_manager_discount_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("50.00"), server_default="50.00"
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

