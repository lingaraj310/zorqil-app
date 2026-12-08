from sqlalchemy import Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class StoreZone(Base):
    __tablename__ = "store_zones"

    zone_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    floor_number: Mapped[int] = mapped_column(Integer, nullable=False, default=0)  # 0=Ground, 1=First
    floor_label: Mapped[str] = mapped_column(String(40), nullable=False, default="Ground Floor")
    zone_type: Mapped[str] = mapped_column(String(40), nullable=False)  # entrance|apparel|pos|fitting|warehouse|dispatch
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    pos_x: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    pos_y: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    pos_z: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    width: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)
    depth: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)
    color_hex: Mapped[str] = mapped_column(String(16), nullable=False, default="#2563eb")

