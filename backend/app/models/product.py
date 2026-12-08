from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import DateTime, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class Product(Base):
    __tablename__ = "products"

    sku: Mapped[str] = mapped_column(String(64), primary_key=True)
    gtin_barcode: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    brand: Mapped[str] = mapped_column(String(80), nullable=False, default="INVENTRA Basics")
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)  # Shirt | Pant | Dress | Formal
    size: Mapped[str] = mapped_column(String(16), nullable=False)
    color: Mapped[str] = mapped_column(String(40), nullable=False)
    fabric: Mapped[str] = mapped_column(String(64), nullable=False, default="100% Cotton")
    cost_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    mrp_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    selling_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    hsn_code: Mapped[str] = mapped_column(String(16), nullable=False, default="62052000")
    gst_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("5.00"))
    low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    default_zone_id: Mapped[str] = mapped_column(String(40), nullable=False, default="G1-SHIRTS")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

