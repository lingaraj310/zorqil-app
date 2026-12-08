from datetime import datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.database import Base


class SkuStockBalance(Base):
    """Per-SKU inventory pool balances separating Non-RFID stock from pending unattributed RFID sales."""

    __tablename__ = "sku_stock_balances"
    __table_args__ = (
        CheckConstraint("non_rfid_qty >= 0", name="ck_sku_stock_non_rfid_non_neg"),
        CheckConstraint("pending_rfid_sold_qty >= 0", name="ck_sku_stock_pending_rfid_non_neg"),
        CheckConstraint("sold_non_rfid_qty >= 0", name="ck_sku_stock_sold_non_rfid_non_neg"),
        CheckConstraint("sold_unattributed_rfid_qty >= 0", name="ck_sku_stock_sold_unattr_non_neg"),
        CheckConstraint("return_in_transit_non_rfid_qty >= 0", name="ck_sku_stock_ret_non_rfid_non_neg"),
        CheckConstraint("return_in_transit_unreconciled_qty >= 0", name="ck_sku_stock_ret_unrec_non_neg"),
    )

    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="CASCADE"), primary_key=True)
    non_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    pending_rfid_sold_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    sold_non_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    sold_unattributed_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    return_in_transit_non_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    return_in_transit_unreconciled_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class StockAdjustment(Base):
    """Immutable audit log for manual stock-ins, write-offs, opening-stock initialization, and shrinkage."""

    __tablename__ = "stock_adjustments"
    __table_args__ = (
        CheckConstraint(
            "adjustment_type IN ('STOCK_IN', 'DAMAGE_WRITE_OFF', 'COUNT_CORRECTION', 'OPENING_STOCK_INIT', 'SHRINKAGE')",
            name="ck_stock_adj_type",
        ),
        CheckConstraint(
            "pool_target IN ('NON_RFID', 'RFID_PENDING', 'RFID_TAG')",
            name="ck_stock_adj_pool",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    adjustment_ref: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    adjustment_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    pool_target: Mapped[str] = mapped_column(String(24), nullable=False)
    resolved_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    delta_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    reference_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    actor_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    actor_username: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class OpeningStockBatch(Base):
    """Controlled opening-stock reconciliation and manager approval workflow."""

    __tablename__ = "opening_stock_batches"
    __table_args__ = (
        CheckConstraint("status IN ('DRAFT', 'APPROVED', 'REJECTED')", name="ck_opening_batch_status"),
        CheckConstraint(
            "duplicate_uid_count >= 0 AND invalid_mapping_count >= 0 AND unresolved_variance_count >= 0",
            name="ck_opening_batch_counts_non_neg",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="DRAFT", server_default="DRAFT")
    duplicate_uid_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    invalid_mapping_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    unresolved_variance_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    approved_by_user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    approved_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    lines: Mapped[list["OpeningStockLine"]] = relationship(
        "OpeningStockLine", back_populates="batch", cascade="all, delete-orphan"
    )
    conflicts: Mapped[list["OpeningStockConflict"]] = relationship(
        "OpeningStockConflict", back_populates="batch", cascade="all, delete-orphan"
    )


class OpeningStockLine(Base):
    """Per-SKU opening-stock comparison between system RFID count, physical RFID count, and Non-RFID stock."""

    __tablename__ = "opening_stock_lines"
    __table_args__ = (
        UniqueConstraint("batch_id", "sku", name="uq_opening_line_batch_sku"),
        CheckConstraint(
            "rfid_system_qty >= 0 AND physical_rfid_count >= 0 AND verified_non_rfid_qty >= 0",
            name="ck_opening_line_qtys_non_neg",
        ),
        CheckConstraint(
            "variance_status IN ('PENDING', 'MATCHED', 'RECOUNT_CORRECTED', 'PHANTOM_QUARANTINED', 'ADJUSTMENT_APPROVED')",
            name="ck_opening_line_variance_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("opening_stock_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    rfid_system_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    physical_rfid_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    verified_non_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    rfid_variance_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    variance_status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING", server_default="PENDING")
    adjustment_ref: Mapped[str | None] = mapped_column(String(40), nullable=True)
    resolution_notes: Mapped[str | None] = mapped_column(String(255), nullable=True)
    resolved_by_user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    resolved_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    batch: Mapped[OpeningStockBatch] = relationship("OpeningStockBatch", back_populates="lines")


class OpeningStockConflict(Base):
    """Detected duplicate RFID UIDs or invalid Item/RfidTag mappings awaiting canonical manager decision."""

    __tablename__ = "opening_stock_conflicts"
    __table_args__ = (
        CheckConstraint(
            "conflict_type IN ('DUPLICATE_FORMATTED_UID', 'ORPHAN_TAG_SKU', 'MISSING_ITEM_LINK', 'SKU_MISMATCH')",
            name="ck_opening_conflict_type",
        ),
        CheckConstraint("resolution_status IN ('UNRESOLVED', 'RESOLVED')", name="ck_opening_conflict_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("opening_stock_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    normalized_epc: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    conflict_type: Mapped[str] = mapped_column(String(32), nullable=False)
    conflicting_epcs_json: Mapped[str] = mapped_column(Text, nullable=False)
    details_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_status: Mapped[str] = mapped_column(String(24), nullable=False, default="UNRESOLVED", server_default="UNRESOLVED")
    canonical_epc: Mapped[str | None] = mapped_column(String(32), nullable=True)
    resolved_by_user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    resolved_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    batch: Mapped[OpeningStockBatch] = relationship("OpeningStockBatch", back_populates="conflicts")


class RfidQuarantineRecord(Base):
    """Preserved audit snapshot whenever duplicate, invalid, or phantom RFID tags are quarantined (never deleted)."""

    __tablename__ = "rfid_quarantine_records"
    __table_args__ = (
        CheckConstraint(
            "conflict_type IN ('DUPLICATE_FORMATTED_UID', 'ORPHAN_TAG_SKU', 'MISSING_ITEM_LINK', 'SKU_MISMATCH', 'PHANTOM_TAG')",
            name="ck_quarantine_conflict_type",
        ),
        CheckConstraint(
            "resolution_action IN ('QUARANTINED_DUPLICATE', 'QUARANTINED_INVALID', 'QUARANTINED_PHANTOM')",
            name="ck_quarantine_resolution_action",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("opening_stock_batches.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    conflict_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("opening_stock_conflicts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    original_epc: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    original_sku: Mapped[str] = mapped_column(String(64), nullable=False)
    original_status: Mapped[str] = mapped_column(String(32), nullable=False)
    original_zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    canonical_epc: Mapped[str | None] = mapped_column(String(32), nullable=True)
    conflict_type: Mapped[str] = mapped_column(String(32), nullable=False)
    resolution_action: Mapped[str] = mapped_column(String(32), nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    resolved_by_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    resolved_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    resolved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
