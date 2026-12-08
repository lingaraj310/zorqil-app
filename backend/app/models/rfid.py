from datetime import datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class RfidTag(Base):
    __tablename__ = "rfid_tags"

    epc: Mapped[str] = mapped_column(String(32), primary_key=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku"), nullable=False, index=True)
    item_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("items.item_id", ondelete="SET NULL"), nullable=True, unique=True, index=True
    )
    sold_invoice_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="ENCODED", index=True
    )  # ENCODED | IN_WAREHOUSE | ON_FLOOR | RESERVED_ONLINE | SOLD | RETURN_IN_TRANSIT | QUARANTINED | MISSING_SHRINKAGE
    current_zone_id: Mapped[str] = mapped_column(
        String(40), ForeignKey("store_zones.zone_id"), nullable=False, index=True
    )
    last_rssi: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    encoded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)


class Device(Base):
    __tablename__ = "devices"

    device_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    device_type: Mapped[str] = mapped_column(String(40), nullable=False)  # HANDHELD_ESP32 | POS_COUNTER
    hardware_model: Mapped[str] = mapped_column(String(80), nullable=False)
    firmware_version: Mapped[str] = mapped_column(String(40), nullable=False, default="v1.0.0-pending")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="STANDBY")  # ONLINE | STANDBY | OFFLINE
    battery_pct: Mapped[int | None] = mapped_column(Integer, nullable=True)
    wifi_rssi: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ScanSession(Base):
    __tablename__ = "scan_sessions"
    __table_args__ = (
        CheckConstraint("scope_type IN ('ZONE_SWEEP', 'FULL_STORE')", name="ck_scan_sessions_scope_type"),
    )

    session_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    device_id: Mapped[str] = mapped_column(String(64), nullable=False)
    zone_id: Mapped[str] = mapped_column(String(40), ForeignKey("store_zones.zone_id"), nullable=False)
    scope_type: Mapped[str] = mapped_column(String(24), nullable=False, default="ZONE_SWEEP", server_default="ZONE_SWEEP")
    staff_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    staff_username: Mapped[str] = mapped_column(String(64), nullable=False, default="user")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="ACTIVE")  # ACTIVE | COMPLETED
    raw_read_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unique_epc_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duplicate_read_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    filtered_stray_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RfidObservation(Base):
    __tablename__ = "rfid_observations"
    __table_args__ = (
        UniqueConstraint("device_id", "batch_id", "epc", name="uq_obs_device_batch_epc"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scan_sessions.session_id"), nullable=False, index=True
    )
    device_id: Mapped[str] = mapped_column(String(64), nullable=False)
    batch_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    epc: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    rssi_dbm: Mapped[int] = mapped_column(Integer, nullable=False)
    read_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    matched_known_tag: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    zone_mismatch: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    stray_filtered: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    observed_at_utc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

