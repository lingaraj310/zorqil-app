from datetime import datetime
from pydantic import BaseModel, Field, field_validator


class EncodeTagRequest(BaseModel):
    sku: str = Field(..., min_length=2, max_length=64)
    zone_id: str = Field(default="G1-SHIRTS")
    epc: str | None = Field(default=None, description="Optional custom 24-hex EPC; auto-generated GS1 SGTIN if omitted")
    status: str = Field(default="ON_FLOOR")
    count: int = Field(default=1, ge=1, le=50)
    is_simulated: bool = False

    @field_validator("epc")
    @classmethod
    def validate_epc_hex(cls, v: str | None) -> str | None:
        if v is None:
            return v
        cleaned = v.strip().upper()
        if len(cleaned) < 12 or len(cleaned) > 32:
            raise ValueError("EPC must be between 12 and 32 hex characters")
        int(cleaned, 16)
        return cleaned


class ScanSessionCreate(BaseModel):
    device_id: str = Field(default="esp32s3-handheld-01")
    zone_id: str = Field(default="G1-SHIRTS")
    is_simulated: bool = False


class ScanSessionOut(BaseModel):
    session_id: str
    device_id: str
    zone_id: str
    staff_username: str
    status: str
    raw_read_count: int
    unique_epc_count: int
    duplicate_read_count: int
    filtered_stray_count: int
    is_simulated: bool
    started_at: datetime
    ended_at: datetime | None = None

    model_config = {"from_attributes": True}


class ObservationItemIn(BaseModel):
    epc: str = Field(..., min_length=12, max_length=32)
    rssi_dbm: int = Field(..., ge=-110, le=0)
    read_count: int = Field(default=1, ge=1, le=500)
    observed_at_utc: datetime | None = None

    @field_validator("epc")
    @classmethod
    def normalize_epc(cls, v: str) -> str:
        cleaned = v.strip().upper()
        int(cleaned, 16)
        return cleaned


class ObservationBatchIn(BaseModel):
    device_id: str = Field(default="esp32s3-handheld-01")
    reader_model: str = Field(default="CHAFON-MU910-M")
    session_id: str
    batch_id: str = Field(..., min_length=4, max_length=64)
    zone_id: str = Field(default="G1-SHIRTS")
    source_mode: str = Field(default="PHYSICAL_HARDWARE")  # PHYSICAL_HARDWARE | SIMULATION
    observations: list[ObservationItemIn] = Field(..., min_length=1, max_length=250)


class ObservationOut(BaseModel):
    id: int
    session_id: str
    device_id: str
    epc: str
    zone_id: str
    rssi_dbm: int
    read_count: int
    matched_known_tag: bool
    zone_mismatch: bool
    stray_filtered: bool
    is_simulated: bool
    observed_at_utc: datetime

    model_config = {"from_attributes": True}

