from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.database import Base


class Supplier(Base):
    __tablename__ = "suppliers"

    supplier_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    supplier_name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    contact_person: Mapped[str | None] = mapped_column(String(80), nullable=True)
    contact_email: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    purchase_orders: Mapped[list["PurchaseOrder"]] = relationship("PurchaseOrder", back_populates="supplier")


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    purchase_order_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    supplier_id: Mapped[int] = mapped_column(Integer, ForeignKey("suppliers.supplier_id"), nullable=False, index=True)
    purchase_order_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    purchase_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    status: Mapped[str] = mapped_column(String(32), default="RECEIVED", nullable=False)  # RECEIVED | IMPORTED | ENCODING | COMPLETED
    total_products: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_physical_items: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    file_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    supplier: Mapped["Supplier"] = relationship("Supplier", back_populates="purchase_orders")
    items: Mapped[list["Item"]] = relationship("Item", back_populates="purchase_order")


class Item(Base):
    __tablename__ = "items"

    item_id: Mapped[str] = mapped_column(String(32), primary_key=True)  # ITEM0001, ITEM0002...
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku"), nullable=False, index=True)
    purchase_order_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("purchase_orders.purchase_order_id"), nullable=True, index=True
    )
    barcode: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    epc: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    encoding_status: Mapped[str] = mapped_column(
        String(24), default="PENDING", nullable=False, index=True
    )  # PENDING | ENCODED | FAILED
    serial_number: Mapped[int] = mapped_column(Integer, nullable=False)
    encoded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    device_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    purchase_order: Mapped["PurchaseOrder | None"] = relationship("PurchaseOrder", back_populates="items")
    logs: Mapped[list["EncodingLog"]] = relationship("EncodingLog", back_populates="item", cascade="all, delete-orphan")


class EncodingLog(Base):
    __tablename__ = "encoding_logs"

    log_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[str] = mapped_column(String(32), ForeignKey("items.item_id"), nullable=False, index=True)
    epc: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    barcode: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    reader_id: Mapped[str] = mapped_column(String(64), nullable=False)
    operation: Mapped[str] = mapped_column(String(32), nullable=False)  # WRITE_EPC | READ_VERIFY | RETRY
    result: Mapped[str] = mapped_column(String(32), nullable=False)  # SUCCESS | FAILED | MISMATCH | TIMEOUT
    error_message: Mapped[str | None] = mapped_column(String(255), nullable=True)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    item: Mapped["Item"] = relationship("Item", back_populates="logs")
