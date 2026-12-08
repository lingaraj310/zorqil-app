from datetime import datetime
from pydantic import BaseModel, Field


class StoreSettingsOut(BaseModel):
    store_name: str
    store_gstin: str
    store_state: str
    currency_symbol: str
    category_low_stock_threshold: int
    sku_low_stock_threshold: int
    min_rssi_threshold_dbm: int
    splash_duration_ms: int
    default_theme: str
    pos_vendor_name: str
    pos_reader_model: str
    handheld_reader_model: str
    env_mode: str = "prototype"

    model_config = {"from_attributes": True}


class StoreSettingsUpdate(BaseModel):
    store_name: str | None = None
    store_gstin: str | None = None
    store_state: str | None = None
    category_low_stock_threshold: int | None = Field(default=None, ge=1, le=500)
    sku_low_stock_threshold: int | None = Field(default=None, ge=1, le=100)
    min_rssi_threshold_dbm: int | None = Field(default=None, ge=-100, le=-20)
    splash_duration_ms: int | None = Field(default=None, ge=500, le=6000)
    default_theme: str | None = None
    pos_vendor_name: str | None = None
    pos_reader_model: str | None = None
    handheld_reader_model: str | None = None


class DevicePairIn(BaseModel):
    device_id: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=120)
    device_type: str = Field(default="HANDHELD_ESP32", pattern="^(HANDHELD_ESP32|POS_COUNTER)$")
    hardware_model: str = Field(default="CHAFON MU910-M + ESP32-S3", min_length=2, max_length=80)
    firmware_version: str = Field(default="paired-ready", max_length=40)


class DeviceStatusOut(BaseModel):
    device_id: str
    name: str
    device_type: str
    hardware_model: str
    firmware_version: str
    status: str
    battery_pct: int | None
    wifi_rssi: int | None
    last_heartbeat_at: datetime | None

    model_config = {"from_attributes": True}

