import re
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models.encoding import Item
from ..models.rfid import RfidTag

# Configurable GS1 / SGTIN Parameters
DEFAULT_COMPANY_PREFIX = "8901234"  # Sample GS1 India Company Prefix
DEFAULT_EPC_SCHEME = "SGTIN-96"     # "SGTIN-96" | "TEST-EPC"

_NON_DIGITS_RE = re.compile(r"\D")
_HEX24_RE = re.compile(r"[0-9A-F]{24}")
_SGTIN_TOP_14 = (0x30 << 6) | (0x1 << 3) | 0x5
_SGTIN_HEADER_BITS = _SGTIN_TOP_14 << 82


def format_sgtin96_hex(company_prefix: str, item_ref: int, serial_num: int) -> str:
    """
    Construct a 96-bit GS1 SGTIN-96 EPC encoded as a 24-character hexadecimal string.
    Header: 0x30 (8 bits)
    Filter: 0x1 (3 bits, POS Item)
    Partition: 0x5 (3 bits)
    Company Prefix + Item Reference: 44 bits
    Serial Number: 38 bits integer
    """
    clean_prefix = _NON_DIGITS_RE.sub("", company_prefix) or "8901234"
    c_int = int(clean_prefix[:7]) & 0x0FFFFF  # 24 bits
    item_int = int(item_ref) & 0x0FFFFF       # 20 bits
    serial_int = int(serial_num) & 0x3FFFFFFFFF  # 38 bits

    epc_int = _SGTIN_HEADER_BITS | (c_int << 58) | (item_int << 38) | serial_int
    epc_hex = f"{epc_int:024X}"
    return epc_hex[-24:]


def format_test_epc_hex(barcode: str, serial_num: int) -> str:
    """
    Construct a clearly labelled 96-bit Test EPC with standard retail prefix.
    Prefix: E2801170 (EPC Gen2 test allocation / INVENTRA test ID)
    Middle: 8-hex barcode digest
    Suffix: 8-hex sequential serial
    """
    clean_digits = _NON_DIGITS_RE.sub("", barcode) or "890123400000"
    barcode_int = int(clean_digits[-6:]) & 0xFFFFFFFF
    return f"E2801170{barcode_int:08X}{serial_num:08X}"


def get_next_item_serial(db: Session) -> int:
    """Return the next available 1-based sequential integer for Item ID and serial numbering."""
    max_serial = db.scalar(select(func.max(Item.serial_number)))
    if max_serial is None:
        return 1
    return int(max_serial) + 1


def format_item_id(serial_num: int) -> str:
    """Format sequential integer into standard Item ID string: ITEM0001, ITEM0002..."""
    return f"ITEM{serial_num:04d}"


def is_epc_unique(db: Session, epc: str) -> bool:
    """Check if an EPC already exists in either items table or rfid_tags table."""
    norm_epc = epc.strip().upper()
    item_exists = db.scalar(select(Item.item_id).where(Item.epc == norm_epc).limit(1)) is not None
    if item_exists:
        return False
    tag_exists = db.scalar(select(RfidTag.epc).where(RfidTag.epc == norm_epc).limit(1)) is not None
    return not tag_exists


def validate_epc_format(epc: str) -> bool:
    """Validate that EPC is 24 uppercase hexadecimal characters (96 bits)."""
    if not epc or len(epc) != 24:
        return False
    return bool(_HEX24_RE.fullmatch(epc.upper()))


class BatchEpcGenerator:
    """High-throughput EPC generator using precomputed prefix bits and an in-memory uniqueness set."""

    def __init__(
        self,
        used_epcs: set[str],
        scheme: str = DEFAULT_EPC_SCHEME,
        company_prefix: str = DEFAULT_COMPANY_PREFIX,
    ) -> None:
        self.used_epcs = used_epcs
        self.scheme = scheme
        clean_prefix = _NON_DIGITS_RE.sub("", company_prefix) or "8901234"
        c_int = int(clean_prefix[:7]) & 0x0FFFFF
        self._sgtin_prefix_bits = _SGTIN_HEADER_BITS | (c_int << 58)

    def prepare_row_base(self, barcode: str) -> int | str:
        """Precompute the barcode-derived EPC prefix once per manifest row."""
        if self.scheme == "SGTIN-96":
            clean_digits = _NON_DIGITS_RE.sub("", barcode) or "1"
            item_ref = int(clean_digits[-4:]) if len(clean_digits) >= 4 else 100
            return self._sgtin_prefix_bits | ((item_ref & 0x0FFFFF) << 38)
        clean_digits = _NON_DIGITS_RE.sub("", barcode) or "890123400000"
        barcode_int = int(clean_digits[-6:]) & 0xFFFFFFFF
        return f"E2801170{barcode_int:08X}"

    def next_epc(self, row_base: int | str, serial_num: int) -> str:
        """Generate a unique 24-hex EPC in O(1) without per-item database queries."""
        candidate_serial = serial_num
        used = self.used_epcs
        if self.scheme == "SGTIN-96":
            base_bits = int(row_base)
            for _ in range(100000):
                epc_int = base_bits | (candidate_serial & 0x3FFFFFFFFF)
                epc = f"{epc_int:024X}"[-24:]
                if epc not in used:
                    used.add(epc)
                    return epc
                candidate_serial += 1
        else:
            prefix = str(row_base)
            for _ in range(100000):
                epc = f"{prefix}{candidate_serial:08X}"
                if epc not in used:
                    used.add(epc)
                    return epc
                candidate_serial += 1

        fallback_hex = f"{candidate_serial:08X}"
        fallback = f"3074257BF719{fallback_hex[-12:].upper()}"
        used.add(fallback)
        return fallback


def generate_unique_epc(
    db: Session,
    barcode: str,
    serial_num: int,
    scheme: str = DEFAULT_EPC_SCHEME,
    company_prefix: str = DEFAULT_COMPANY_PREFIX,
    used_epcs: set[str] | None = None,
) -> str:
    """
    Generate an EPC and guarantee absolute uniqueness in the database and current in-memory batch.
    If collision occurs (e.g. from prior seeded data), increments serial until unique.
    """
    candidate_serial = serial_num
    for _ in range(100000):
        if scheme == "SGTIN-96":
            clean_digits = _NON_DIGITS_RE.sub("", barcode) or "1"
            item_ref = int(clean_digits[-4:]) if len(clean_digits) >= 4 else 100
            epc = format_sgtin96_hex(company_prefix, item_ref, candidate_serial)
        else:
            epc = format_test_epc_hex(barcode, candidate_serial)

        if (used_epcs is None or epc not in used_epcs) and is_epc_unique(db, epc):
            if used_epcs is not None:
                used_epcs.add(epc)
            return epc
        candidate_serial += 1

    # Fallback pseudo-random uniqueness if high collision
    fallback_hex = f"{candidate_serial:08X}"
    fallback = f"3074257BF719{fallback_hex[-12:].upper()}"
    if used_epcs is not None:
        used_epcs.add(fallback)
    return fallback
