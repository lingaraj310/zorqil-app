from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.database import Base


class PosExplicitRfidAllocation(Base):
    """Reversible serialized allocation for explicit RFID-mode sales (never mixed with unattributed reconciliation)."""

    __tablename__ = "pos_explicit_rfid_allocations"
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE', 'REVERSED_BY_VOID', 'RETURNED')", name="ck_explicit_rfid_alloc_status"),
        Index(
            "uq_explicit_rfid_active_epc",
            "epc",
            unique=True,
            sqlite_where=text("status = 'ACTIVE'"),
            postgresql_where=text("status = 'ACTIVE'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pos_transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pos_transaction_item_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transaction_items.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    invoice_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    epc: Mapped[str] = mapped_column(String(32), ForeignKey("rfid_tags.epc", ondelete="RESTRICT"), nullable=False, index=True)
    prev_status: Mapped[str] = mapped_column(String(32), nullable=False)
    prev_zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="ACTIVE", server_default="ACTIVE")
    sold_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    sold_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    sold_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    reversed_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    reversed_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reversed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    transaction_item = relationship("PosTransactionItem", back_populates="explicit_rfid_allocation")


class PosBarcodeAllocation(Base):
    """Reversible pooled stock allocation ledger for barcode-only POS sales (Non-RFID + Pending Unattributed RFID)."""

    __tablename__ = "pos_barcode_allocations"
    __table_args__ = (
        CheckConstraint("sold_qty > 0", name="ck_barcode_alloc_sold_pos"),
        CheckConstraint(
            "non_rfid_deducted_qty >= 0 AND unattributed_rfid_deducted_qty >= 0",
            name="ck_barcode_alloc_deducted_non_neg",
        ),
        CheckConstraint(
            "sold_qty = non_rfid_deducted_qty + unattributed_rfid_deducted_qty",
            name="ck_barcode_alloc_sold_sum",
        ),
        CheckConstraint(
            "reconciled_rfid_qty >= 0 AND unreconciled_rfid_qty >= 0 AND "
            "reconciled_rfid_qty + unreconciled_rfid_qty = unattributed_rfid_deducted_qty",
            name="ck_barcode_alloc_rfid_split",
        ),
        CheckConstraint(
            "returned_non_rfid_qty >= 0 AND returned_non_rfid_qty <= non_rfid_deducted_qty",
            name="ck_barcode_ret_non_rfid",
        ),
        CheckConstraint(
            "returned_unreconciled_rfid_qty >= 0 AND returned_unreconciled_rfid_qty <= unreconciled_rfid_qty",
            name="ck_barcode_ret_unrec_rfid",
        ),
        CheckConstraint(
            "returned_reconciled_rfid_qty >= 0 AND returned_reconciled_rfid_qty <= reconciled_rfid_qty",
            name="ck_barcode_ret_rec_rfid",
        ),
        CheckConstraint(
            "allocation_status IN ('ACTIVE', 'PARTIALLY_RETURNED', 'FULLY_RETURNED', 'VOIDED')",
            name="ck_barcode_alloc_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pos_transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pos_transaction_item_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transaction_items.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    invoice_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    sold_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    non_rfid_deducted_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    unattributed_rfid_deducted_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    unreconciled_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    reconciled_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    returned_non_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    returned_unreconciled_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    returned_reconciled_rfid_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    allocation_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="ACTIVE", server_default="ACTIVE", index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )

    transaction_item = relationship("PosTransactionItem", back_populates="barcode_allocation")
    reconciliations: Mapped[list["PosRfidReconciliation"]] = relationship(
        "PosRfidReconciliation", back_populates="barcode_allocation"
    )


class ReconciliationBatch(Base):
    """Review batch derived from a COMPLETED RFID inventory sweep (never mutates tags automatically)."""

    __tablename__ = "reconciliation_batches"
    __table_args__ = (
        CheckConstraint("scope_type IN ('ZONE_SWEEP', 'FULL_STORE')", name="ck_rec_batch_scope_type"),
        CheckConstraint("status IN ('PENDING_REVIEW', 'COMMITTED', 'CANCELLED')", name="ck_rec_batch_status"),
        CheckConstraint("missing_count >= 0 AND matched_count >= 0", name="ck_rec_batch_counts_non_neg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    session_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scan_sessions.session_id", ondelete="RESTRICT"), nullable=False, index=True
    )
    scope_type: Mapped[str] = mapped_column(String(24), nullable=False)
    zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING_REVIEW", server_default="PENDING_REVIEW")
    missing_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    matched_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_by_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    committed_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    committed_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    candidates: Mapped[list["ReconciliationCandidate"]] = relationship(
        "ReconciliationCandidate", back_populates="batch", cascade="all, delete-orphan"
    )


class ReconciliationCandidate(Base):
    """Missing RFID tag from a closed sweep paired with advisory invoice suggestions pending manager review."""

    __tablename__ = "reconciliation_candidates"
    __table_args__ = (
        UniqueConstraint("batch_id", "epc", name="uq_rec_cand_batch_epc"),
        CheckConstraint(
            "decision IN ('PENDING_REVIEW', 'CONFIRM_SOLD', 'MARK_SHRINKAGE', 'SKIP_HOLD')",
            name="ck_rec_cand_decision",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("reconciliation_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    epc: Mapped[str] = mapped_column(String(32), ForeignKey("rfid_tags.epc", ondelete="RESTRICT"), nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    expected_zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    suggested_allocation_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("pos_barcode_allocations.id", ondelete="SET NULL"), nullable=True
    )
    suggested_invoice_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    candidate_options_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    ambiguity_flag: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    decision: Mapped[str] = mapped_column(
        String(24), nullable=False, default="PENDING_REVIEW", server_default="PENDING_REVIEW"
    )
    confirmed_allocation_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("pos_barcode_allocations.id", ondelete="RESTRICT"), nullable=True
    )
    decided_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    decided_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    batch: Mapped[ReconciliationBatch] = relationship("ReconciliationBatch", back_populates="candidates")


class PosRfidReconciliation(Base):
    """Manager-confirmed linkage assigning a specific missing RFID tag to an unattributed barcode sale."""

    __tablename__ = "pos_rfid_reconciliations"
    __table_args__ = (
        UniqueConstraint("candidate_id", name="uq_rec_candidate_once"),
        CheckConstraint("status IN ('ACTIVE', 'REVERSED_BY_VOID', 'RETURNED')", name="ck_pos_rfid_rec_status"),
        Index(
            "uq_pos_rfid_rec_active_epc",
            "epc",
            unique=True,
            sqlite_where=text("status = 'ACTIVE'"),
            postgresql_where=text("status = 'ACTIVE'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reconciliation_batch_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("reconciliation_batches.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    candidate_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("reconciliation_candidates.id", ondelete="RESTRICT"), nullable=False
    )
    barcode_allocation_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_barcode_allocations.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    invoice_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    epc: Mapped[str] = mapped_column(String(32), ForeignKey("rfid_tags.epc", ondelete="RESTRICT"), nullable=False, index=True)
    sku: Mapped[str] = mapped_column(String(64), ForeignKey("products.sku", ondelete="RESTRICT"), nullable=False, index=True)
    prev_status: Mapped[str] = mapped_column(String(32), nullable=False)
    prev_zone_id: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="ACTIVE", server_default="ACTIVE")
    confirmed_by_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    confirmed_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    confirmed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    reversed_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    reversed_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reversed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reversal_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    barcode_allocation: Mapped[PosBarcodeAllocation] = relationship(
        "PosBarcodeAllocation", back_populates="reconciliations"
    )


class PosRefund(Base):
    """Explicit refund audit record kept strictly independent from invoice voiding."""

    __tablename__ = "pos_refunds"
    __table_args__ = (
        CheckConstraint("refund_amount > 0", name="ck_pos_refunds_amount_pos"),
        CheckConstraint("refund_reason_type IN ('VOID_REFUND', 'RETURN_REFUND')", name="ck_pos_refunds_reason_type"),
        CheckConstraint("refund_method IN ('CASH', 'UPI', 'CARD', 'STORE_CREDIT')", name="ck_pos_refunds_method"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    refund_ref: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    pos_transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pos_transactions.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    invoice_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    return_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("in_store_returns.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    refund_reason_type: Mapped[str] = mapped_column(String(24), nullable=False)
    refund_method: Mapped[str] = mapped_column(String(24), nullable=False)
    refund_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    refund_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    refund_confirmation_method: Mapped[str] = mapped_column(
        String(32), nullable=False, default="MANUAL", server_default="MANUAL"
    )
    refunded_by_user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    refunded_by_username: Mapped[str] = mapped_column(String(64), nullable=False)
    refunded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    notes: Mapped[str | None] = mapped_column(String(255), nullable=True)
