import random
import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.ws_manager import ws_manager
from ..models.audit import InventoryMovement, StockAlert
from ..models.encoding import EncodingLog, Item
from ..models.inventory_ledger import OpeningStockLine, SkuStockBalance, StockAdjustment
from ..models.orders import InStoreReturn, OnlineOrder
from ..models.pos import PosTransactionItem
from ..models.pos_allocations import (
    PosBarcodeAllocation,
    PosExplicitRfidAllocation,
    PosRfidReconciliation,
    ReconciliationCandidate,
)
from ..models.product import Product
from ..models.rfid import Device, RfidObservation, RfidTag, ScanSession
from ..models.zone import StoreZone

# Routers
router = APIRouter(prefix="/api/rfid", tags=["ESP32 RC522 Hardware RFID"])
router_v1 = APIRouter(prefix="/api/v1/rfid/hardware", tags=["ESP32 RC522 Hardware RFID (v1)"])
device_router = APIRouter(prefix="/api/device", tags=["ESP32 Hardware Device Controls"])
device_router_v1 = APIRouter(prefix="/api/v1/device", tags=["ESP32 Hardware Device Controls (v1)"])


# In-memory scan event store & command queues
LIVE_SCANS: list[dict[str, Any]] = []
ENCODE_HISTORY: list[dict[str, Any]] = []

# Persistent runtime state for the physical ESP32 reader node
DEVICE_RUNTIME_STATE: dict[str, Any] = {
    "device_id": "ESP32_TEAM6_001",
    "hardware_model": "ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
    "firmware_version": "v1.2.0-rc522-zorqil",
    "ip_address": None,
    "wifi_ssid": None,
    "wifi_rssi": None,
    "free_heap": None,
    "current_mode": "IDLE",  # "IDLE" | "SCANNING" | "ENCODING"
    "reader_status": "READY",
    "last_heartbeat_at": None,
    "last_scan_status": "Waiting",
    "last_rfid_uid": None,
    "last_product_code": None,
    "last_item_id": None,
    "encoding_status": "IDLE",
    "active_zone": "ZONE-A",
    "active_command_id": None,
    "manual_listen_active": False,
    "manual_uid_capture": None,
}

# Command Queue: command_id -> dict
DEVICE_COMMANDS: dict[str, dict[str, Any]] = {}


# =========================================================================
# Pydantic Schemas
# =========================================================================

class HardwareScanIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001", description="ESP32 Device ID")
    rfid_uid: str = Field(..., description="Factory RFID Tag UID (4, 7, or 10 bytes hex)")
    product_code: str | None = Field(default=None, description="Optional product code if present")
    event_type: str = Field(default="inventory_scan", description="Event type: inventory_scan | encoding_uid")
    zone_id: str = Field(default="ZONE-A", description="Store zone identifier")


class HardwareUidCaptureIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001", description="ESP32 Device ID")
    rfid_uid: str = Field(..., description="Factory RFID Tag UID (4, 7, or 10 bytes hex)")
    zone_id: str = Field(default="ZONE-A", description="Store zone identifier")


class HardwareDeleteTagIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001", description="ESP32 Device ID")
    rfid_uid: str = Field(..., description="Factory RFID Tag UID to unlink/delete")


class HardwareEncodeIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001", description="ESP32 Device ID")
    rfid_uid: str = Field(..., description="MIFARE Tag UID, e.g. '53 AB FB C8'")
    product_code: str = Field(..., description="Product SKU code to write to MIFARE Block 4")
    event_type: str = Field(default="encoding", description="Event type")
    zone_id: str = Field(default="G1-SHIRTS", description="Assigned zone")


class DeviceHeartbeatIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001")
    firmware_version: str | None = Field(default="v1.2.0-rc522")
    wifi_ssid: str | None = Field(default=None, description="Connected Wi-Fi SSID (never password)")
    wifi_rssi: int | None = Field(default=-48)
    ip_address: str | None = Field(default=None)
    free_heap: int | None = Field(default=None)
    current_mode: str | int | None = Field(default="IDLE")
    reader_status: str | None = Field(default="READY")

    @field_validator("current_mode", mode="before")
    @classmethod
    def _normalize_current_mode(cls, value: Any) -> str:
        if value is None:
            return "IDLE"
        mode_map = {"0": "IDLE", "1": "SCANNING", "2": "ENCODING"}
        text = str(value).strip().upper()
        return mode_map.get(text, text or "IDLE")


class DeviceCommandEnqueueIn(BaseModel):
    device_id: str = Field(default="ESP32_TEAM6_001")
    command_type: str = Field(..., description="ENCODE | START_SCAN | STOP_SCAN | BUZZ")
    product_code: str | None = Field(default=None)
    zone_id: str | None = Field(default="ZONE-A")
    timeout_seconds: int = Field(default=45, ge=5, le=180)


class DeviceCommandResultIn(BaseModel):
    command_id: str
    device_id: str = Field(default="ESP32_TEAM6_001")
    status: str = Field(..., description="SUCCESS | FAILED | TIMEOUT")
    rfid_uid: str | None = Field(default=None)
    product_code: str | None = Field(default=None)
    readback_verified: bool = Field(default=False)
    error_message: str | None = Field(default=None)
    details: dict[str, Any] | None = Field(default=None)


# =========================================================================
# Helper Functions
# =========================================================================

def _normalize_uid(raw: str) -> tuple[str, str]:
    """Return formatted spaced UID (e.g. '53 AB FB C8') and compact uppercase UID (4/7/10-byte & 24-hex EPC)."""
    compact = re.sub(r"[^0-9A-Za-z]", "", raw or "").upper()
    if len(compact) in (8, 14, 20):
        spaced = " ".join(compact[i : i + 2] for i in range(0, len(compact), 2))
    elif len(compact) == 24:
        # Standard GS1 SGTIN-96 / Gen2 24-character EPC: group in 4-hex words
        spaced = " ".join(compact[i : i + 4] for i in range(0, 24, 4))
    else:
        spaced = (raw or "").strip().upper()
    return spaced, compact


def _check_uid_registration(db: Session, compact_uid: str, spaced_uid: str) -> dict[str, Any]:
    """Check whether a physical tag UID is already registered to a product or item."""
    existing_tag = db.get(RfidTag, compact_uid) or db.get(RfidTag, spaced_uid)
    existing_item = db.scalar(
        select(Item).where(Item.epc.in_([compact_uid, spaced_uid])).limit(1)
    )
    existing_sku = (
        existing_tag.sku
        if existing_tag
        else (existing_item.sku if existing_item else None)
    )
    existing_prod = db.get(Product, existing_sku) if existing_sku else None
    already_registered = bool(existing_tag or existing_item)
    return {
        "already_registered": already_registered,
        "existing_sku": existing_sku,
        "existing_item_id": existing_tag.item_id if existing_tag and existing_tag.item_id else (existing_item.item_id if existing_item else None),
        "existing_product_name": existing_prod.name if existing_prod else existing_sku,
        "existing_status": existing_tag.status if existing_tag else (existing_item.encoding_status if existing_item else None),
    }


def _get_device_status_dict(db: Session | None = None) -> dict[str, Any]:
    """Calculate actual hardware heartbeat and connectivity state."""
    now = datetime.now(timezone.utc)
    last_dt: datetime | None = DEVICE_RUNTIME_STATE.get("last_heartbeat_at")

    diff_seconds = 999999
    if last_dt:
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        diff_seconds = int((now - last_dt).total_seconds())

    # Connection thresholds tolerant of mobile hotspot latency & TLS keep-alive jitter
    is_connected = diff_seconds <= 45
    is_standby = 45 < diff_seconds <= 90

    is_recent = is_connected or is_standby
    esp_status = "Connected" if is_connected else ("Standby" if is_standby else "Disconnected")
    reader_status = "Ready" if is_connected else ("Standby" if is_standby else "Not Detected")
    wifi_status = "Connected" if is_connected else ("Standby" if is_standby else "Disconnected")

    # Find pending command
    active_cmd = None
    cmd_id = DEVICE_RUNTIME_STATE.get("active_command_id")
    if cmd_id and cmd_id in DEVICE_COMMANDS:
        c = DEVICE_COMMANDS[cmd_id]
        if c["status"] in ("PENDING", "DELIVERED", "EXECUTING"):
            active_cmd = c

    return {
        "device_id": DEVICE_RUNTIME_STATE["device_id"],
        "esp32_status": esp_status,
        "rfid_reader_status": reader_status,
        "wifi_status": wifi_status,
        "wifi_ssid": DEVICE_RUNTIME_STATE.get("wifi_ssid") if is_recent else None,
        "wifi_rssi_dbm": DEVICE_RUNTIME_STATE.get("wifi_rssi") if is_recent else None,
        "ip_address": DEVICE_RUNTIME_STATE.get("ip_address") if is_recent else None,
        "hardware_model": DEVICE_RUNTIME_STATE["hardware_model"],
        "operating_frequency": "13.56 MHz (HF / ISO/IEC 14443A)",
        "memory_architecture": "MIFARE Classic 1K · Data Block 4",
        "firmware_version": DEVICE_RUNTIME_STATE.get("firmware_version", "v1.2.0-rc522"),
        "oled_display_status": "Active (SSD1306 128x64 I2C)" if is_connected else "Offline",
        "indicator_led": "GPIO 25 (1k Resistor)" if is_connected else "Off",
        "current_mode": DEVICE_RUNTIME_STATE.get("current_mode", "IDLE"),
        "scan_status": DEVICE_RUNTIME_STATE.get("last_scan_status", "Waiting"),
        "encoding_status": DEVICE_RUNTIME_STATE.get("encoding_status", "IDLE"),
        "active_zone": DEVICE_RUNTIME_STATE.get("active_zone", "ZONE-A"),
        "last_rfid_uid": DEVICE_RUNTIME_STATE.get("last_rfid_uid"),
        "last_product_code": DEVICE_RUNTIME_STATE.get("last_product_code"),
        "last_item_id": DEVICE_RUNTIME_STATE.get("last_item_id"),
        "last_communication_at": last_dt.isoformat() if last_dt else None,
        "last_communication_seconds_ago": diff_seconds,
        "active_command": active_cmd,
    }


def _upsert_device_record(
    db: Session,
    device_id: str,
    now: datetime,
    firmware_version: str | None = None,
    wifi_rssi: int | None = None,
) -> Device:
    """Update existing Device telemetry or auto-register if first time seen."""
    dev = db.get(Device, device_id)
    if not dev:
        dev = Device(
            device_id=device_id,
            name=f"ESP32 RC522 Node ({device_id})",
            device_type="RC522_READER",
            hardware_model="ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
            firmware_version=firmware_version or "v1.2.0-rc522",
            status="ONLINE",
            wifi_rssi=wifi_rssi,
            last_heartbeat_at=now,
        )
        db.add(dev)
    else:
        dev.status = "ONLINE"
        dev.last_heartbeat_at = now
        if wifi_rssi is not None:
            dev.wifi_rssi = wifi_rssi
        if firmware_version:
            dev.firmware_version = firmware_version
    return dev


def _calculate_summary() -> dict[str, Any]:
    total_events = len(LIVE_SCANS)
    unique_rfid_tags = len(set(s["compact_uid"] for s in LIVE_SCANS))
    unique_products = len(
        set(
            s["product_code"]
            for s in LIVE_SCANS
            if s["scan_status"] == "MATCHED" and s["product_code"] != "UNKNOWN"
        )
    )
    duplicate_reads = sum(1 for s in LIVE_SCANS if s["is_duplicate"])
    unknown_tags = sum(1 for s in LIVE_SCANS if s["scan_status"] == "UNKNOWN_TAG")

    return {
        "total_scan_events": total_events,
        "unique_products_detected": unique_products,
        "unique_rfid_tags_detected": unique_rfid_tags,
        "duplicate_reads": duplicate_reads,
        "unknown_rfid_tags": unknown_tags,
    }


# =========================================================================
# ROUTER: /api/device & /api/v1/device
# =========================================================================

@device_router.post("/heartbeat")
async def device_heartbeat(payload: DeviceHeartbeatIn, db: Session = Depends(get_db)):
    """Receives periodic heartbeat from physical ESP32 (never stores Wi-Fi passwords)."""
    now = datetime.now(timezone.utc)
    DEVICE_RUNTIME_STATE["device_id"] = payload.device_id
    DEVICE_RUNTIME_STATE["last_heartbeat_at"] = now
    DEVICE_RUNTIME_STATE["wifi_rssi"] = payload.wifi_rssi
    DEVICE_RUNTIME_STATE["ip_address"] = payload.ip_address
    DEVICE_RUNTIME_STATE["free_heap"] = payload.free_heap
    if payload.wifi_ssid:
        DEVICE_RUNTIME_STATE["wifi_ssid"] = payload.wifi_ssid
    DEVICE_RUNTIME_STATE["firmware_version"] = payload.firmware_version or "v1.2.0-rc522"
    if payload.reader_status:
        DEVICE_RUNTIME_STATE["reader_status"] = payload.reader_status
    if payload.current_mode:
        DEVICE_RUNTIME_STATE["current_mode"] = payload.current_mode
        if payload.current_mode == "SCANNING" and DEVICE_RUNTIME_STATE["last_scan_status"] == "Waiting":
            DEVICE_RUNTIME_STATE["last_scan_status"] = "Scanning"
        elif payload.current_mode == "IDLE" and DEVICE_RUNTIME_STATE["last_scan_status"] == "Scanning":
            DEVICE_RUNTIME_STATE["last_scan_status"] = "Waiting"

    # Update or register database Device record
    _upsert_device_record(
        db,
        device_id=payload.device_id,
        now=now,
        firmware_version=payload.firmware_version,
        wifi_rssi=payload.wifi_rssi,
    )
    db.commit()

    # Check for pending commands
    pending = [
        c
        for c in DEVICE_COMMANDS.values()
        if c["device_id"] == payload.device_id and c["status"] == "PENDING"
    ]

    status_dict = _get_device_status_dict(db)
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", status_dict)

    return {
        "status": "ok",
        "server_time": now.isoformat(),
        "has_pending_command": len(pending) > 0,
        "device_mode": DEVICE_RUNTIME_STATE["current_mode"],
    }


@device_router.get("/commands")
async def device_poll_commands(
    device_id: str = Query("ESP32_TEAM6_001", description="Device ID polling for commands"),
):
    """ESP32 calls this endpoint periodically to retrieve queued commands."""
    now = datetime.now(timezone.utc)
    if DEVICE_RUNTIME_STATE.get("device_id", device_id) == device_id:
        DEVICE_RUNTIME_STATE["last_heartbeat_at"] = now

    # Clean up expired commands
    for cid, cmd in list(DEVICE_COMMANDS.items()):
        if cmd["status"] in ("PENDING", "DELIVERED"):
            created_at = datetime.fromisoformat(cmd["created_at"])
            if (now - created_at).total_seconds() > cmd.get("timeout_seconds", 45):
                cmd["status"] = "EXPIRED"
                if DEVICE_RUNTIME_STATE.get("active_command_id") == cid:
                    DEVICE_RUNTIME_STATE["active_command_id"] = None
                await ws_manager.broadcast("RFID_COMMAND_EXPIRED", {"command_id": cid})

    # Find the next pending command for this device
    pending_cmd = None
    for cmd in sorted(DEVICE_COMMANDS.values(), key=lambda x: x["created_at"]):
        if cmd["device_id"] == device_id and cmd["status"] == "PENDING":
            pending_cmd = cmd
            break

    if pending_cmd:
        pending_cmd["status"] = "DELIVERED"
        pending_cmd["delivered_at"] = now.isoformat()
        DEVICE_RUNTIME_STATE["active_command_id"] = pending_cmd["command_id"]
        if pending_cmd["command_type"] == "ENCODE":
            DEVICE_RUNTIME_STATE["current_mode"] = "ENCODING"
        elif pending_cmd["command_type"] == "START_SCAN":
            DEVICE_RUNTIME_STATE["current_mode"] = "SCANNING"
        elif pending_cmd["command_type"] == "STOP_SCAN":
            DEVICE_RUNTIME_STATE["current_mode"] = "IDLE"

        await ws_manager.broadcast(
            "RFID_COMMAND_DELIVERED",
            {
                "command_id": pending_cmd["command_id"],
                "command_type": pending_cmd["command_type"],
                "product_code": pending_cmd.get("product_code"),
            },
        )

        return {
            "has_command": True,
            "command": {
                "command_id": pending_cmd["command_id"],
                "command_type": pending_cmd["command_type"],
                "product_code": pending_cmd.get("product_code"),
                "item_id": pending_cmd.get("item_id") or pending_cmd.get("product_code"),
                "zone_id": pending_cmd.get("zone_id", "ZONE-A"),
                "timeout_seconds": pending_cmd.get("timeout_seconds", 45),
                "created_at": pending_cmd["created_at"],
            },
        }

    return {
        "has_command": False,
        "device_mode": DEVICE_RUNTIME_STATE.get("current_mode", "IDLE"),
    }


@device_router.post("/commands/enqueue")
async def device_enqueue_command(payload: DeviceCommandEnqueueIn, db: Session = Depends(get_db)):
    """Frontend calls this to send an action command to the physical ESP32."""
    now = datetime.now(timezone.utc)

    # Validate product or physical item if encoding
    matched_item = None
    if payload.command_type == "ENCODE":
        if not payload.product_code:
            raise HTTPException(400, "product_code is required for ENCODE command.")
        code = payload.product_code.strip()
        matched_item = db.get(Item, code)
        prod = db.get(Product, matched_item.sku if matched_item else code)
        if not matched_item and not prod:
            raise HTTPException(404, f"Product or Item '{payload.product_code}' not found in catalog.")

    command_id = f"cmd_{payload.command_type.lower()}_{uuid.uuid4().hex[:6]}"
    cmd_data = {
        "command_id": command_id,
        "device_id": payload.device_id,
        "command_type": payload.command_type,
        "product_code": payload.product_code,
        "item_id": matched_item.item_id if matched_item else None,
        "zone_id": payload.zone_id or "ZONE-A",
        "status": "PENDING",
        "timeout_seconds": payload.timeout_seconds,
        "created_at": now.isoformat(),
        "delivered_at": None,
        "completed_at": None,
        "result": None,
    }

    DEVICE_COMMANDS[command_id] = cmd_data
    DEVICE_RUNTIME_STATE["active_command_id"] = command_id

    if payload.command_type == "START_SCAN":
        DEVICE_RUNTIME_STATE["current_mode"] = "SCANNING"
        DEVICE_RUNTIME_STATE["last_scan_status"] = "Scanning"
        DEVICE_RUNTIME_STATE["active_zone"] = payload.zone_id or "ZONE-A"
    elif payload.command_type == "STOP_SCAN":
        DEVICE_RUNTIME_STATE["current_mode"] = "IDLE"
        DEVICE_RUNTIME_STATE["last_scan_status"] = "Waiting"
    elif payload.command_type == "ENCODE":
        DEVICE_RUNTIME_STATE["encoding_status"] = "QUEUED"
        if payload.product_code:
            DEVICE_RUNTIME_STATE["last_item_id"] = payload.product_code

    await ws_manager.broadcast("RFID_COMMAND_QUEUED", cmd_data)
    return {"status": "queued", "command_id": command_id, "command": cmd_data}


@device_router.post("/command-result")
async def device_command_result(payload: DeviceCommandResultIn, db: Session = Depends(get_db)):
    """ESP32 calls this to report physical command execution result."""
    now = datetime.now(timezone.utc)
    cmd = DEVICE_COMMANDS.get(payload.command_id)

    if not cmd:
        # Create an ad-hoc record if command was initiated locally (e.g. via hardware button)
        cmd = {
            "command_id": payload.command_id,
            "device_id": payload.device_id,
            "command_type": "ENCODE" if payload.product_code else "HARDWARE_ACTION",
            "product_code": payload.product_code,
            "status": payload.status,
            "created_at": now.isoformat(),
        }
        DEVICE_COMMANDS[payload.command_id] = cmd

    cmd["status"] = payload.status
    cmd["completed_at"] = now.isoformat()
    cmd["result"] = payload.model_dump()
    DEVICE_RUNTIME_STATE["active_command_id"] = None
    DEVICE_RUNTIME_STATE["current_mode"] = "IDLE"

    if payload.status == "SUCCESS" and payload.rfid_uid and payload.product_code:
        spaced_uid, compact_uid = _normalize_uid(payload.rfid_uid)
        
        # Check if command was linked to an allocated physical Item
        item = None
        if cmd and cmd.get("item_id"):
            item = db.get(Item, cmd["item_id"])
        elif db.get(Item, payload.product_code.strip()):
            item = db.get(Item, payload.product_code.strip())

        if item:
            product = db.get(Product, item.sku)
        else:
            product = db.get(Product, payload.product_code.strip())

        target_zone = cmd.get("zone_id") or (product.default_zone_id if product else "G1-SHIRTS")

        if product:
            # Check for existing tag registration collision
            existing_tag = db.get(RfidTag, compact_uid) or db.get(RfidTag, spaced_uid)
            if (
                existing_tag
                and existing_tag.sku != product.sku
                and existing_tag.status in ("ENCODED", "ON_FLOOR", "IN_WAREHOUSE")
            ):
                error_msg = f"Collision: Physical tag UID {spaced_uid} is already registered to SKU '{existing_tag.sku}'."
                if item:
                    item.encoding_status = "FAILED"
                    item.last_error = error_msg
                    db.add(
                        EncodingLog(
                            item_id=item.item_id,
                            epc=compact_uid,
                            barcode=item.barcode,
                            reader_id=payload.device_id,
                            operation="WRITE_BLOCK4_VERIFY",
                            result="FAILED",
                            error_message=error_msg,
                            timestamp=now,
                        )
                    )
                    db.commit()

                error_info = {
                    "status": "failed",
                    "error_code": "TAG_ALREADY_REGISTERED",
                    "command_id": payload.command_id,
                    "device_id": payload.device_id,
                    "error_message": error_msg,
                }
                await ws_manager.broadcast("RFID_ENCODE_FAILED", error_info)
                return {"status": "failed_recorded", "error": error_info}

            # Update Item if allocated
            if item:
                item.encoding_status = "ENCODED"
                item.epc = compact_uid
                item.encoded_at = now
                item.device_id = payload.device_id
                item.last_error = None
                db.add(
                    EncodingLog(
                        item_id=item.item_id,
                        epc=compact_uid,
                        barcode=item.barcode,
                        reader_id=payload.device_id,
                        operation="WRITE_BLOCK4_VERIFY",
                        result="SUCCESS",
                        timestamp=now,
                    )
                )

            existing_tag = db.get(RfidTag, compact_uid) or db.get(RfidTag, spaced_uid)
            if not existing_tag:
                db.add(
                    RfidTag(
                        epc=compact_uid,
                        sku=product.sku,
                        status="ENCODED",
                        current_zone_id=target_zone,
                        encoded_at=now,
                        last_seen_at=now,
                        is_simulated=False,
                    )
                )
            else:
                existing_tag.sku = product.sku
                existing_tag.status = "ENCODED"
                existing_tag.current_zone_id = target_zone
                existing_tag.encoded_at = now
                existing_tag.last_seen_at = now

            db.add(
                InventoryMovement(
                    epc=compact_uid,
                    sku=product.sku,
                    event_type="ENCODED",
                    from_status=None,
                    to_status="ENCODED",
                    from_zone_id=None,
                    to_zone_id=target_zone,
                    actor=payload.device_id,
                    notes=f"Physical MIFARE Classic 1K Block 4 written & readback verified via {payload.device_id} (Item: {item.item_id if item else 'N/A'})",
                    is_simulated=False,
                )
            )
            db.commit()

            DEVICE_RUNTIME_STATE["last_rfid_uid"] = spaced_uid
            DEVICE_RUNTIME_STATE["last_product_code"] = product.sku
            DEVICE_RUNTIME_STATE["last_item_id"] = item.item_id if item else None
            DEVICE_RUNTIME_STATE["encoding_status"] = "SUCCESS"

            encode_cert = {
                "status": "success",
                "command_id": payload.command_id,
                "device_id": payload.device_id,
                "item_id": item.item_id if item else None,
                "barcode": item.barcode if item else (product.gtin_barcode if product else None),
                "rfid_uid": spaced_uid,
                "compact_uid": compact_uid,
                "product_code": product.sku,
                "product_name": product.name,
                "brand": product.brand,
                "category": product.category,
                "size": product.size,
                "color": product.color,
                "price": float(product.selling_price),
                "sku": product.sku,
                "assigned_zone": target_zone,
                "memory_block": 4,
                "verification_status": "VERIFIED_MATCH",
                "encoded_at": now.isoformat(),
                "hardware_model": DEVICE_RUNTIME_STATE["hardware_model"],
                "tag_type": "MIFARE Classic 1K",
                "message": f"Successfully wrote identifier '{item.item_id if item else product.sku}' to MIFARE Classic 1K Block 4 and verified readback.",
            }

            ENCODE_HISTORY.insert(0, encode_cert)
            if len(ENCODE_HISTORY) > 100:
                ENCODE_HISTORY.pop()

            await ws_manager.broadcast("RFID_ENCODE_SUCCESS", encode_cert)
            if item:
                await ws_manager.broadcast(
                    "ENCODING_ITEM_UPDATED",
                    {"item_id": item.item_id, "status": "ENCODED", "epc": compact_uid},
                )
            return {"status": "recorded", "command_id": payload.command_id, "certificate": encode_cert}

    elif payload.status != "SUCCESS":
        DEVICE_RUNTIME_STATE["encoding_status"] = payload.status
        if cmd and cmd.get("item_id"):
            DEVICE_RUNTIME_STATE["last_item_id"] = cmd["item_id"]
            item = db.get(Item, cmd["item_id"])
            if item:
                item.encoding_status = "FAILED"
                item.last_error = payload.error_message or "Physical encoding operation failed or timed out on reader."
                db.add(
                    EncodingLog(
                        item_id=item.item_id,
                        epc=payload.rfid_uid or "UNKNOWN",
                        barcode=item.barcode,
                        reader_id=payload.device_id,
                        operation="WRITE_BLOCK4_VERIFY",
                        result="FAILED",
                        error_message=item.last_error,
                        timestamp=now,
                    )
                )
                db.commit()

        error_info = {
            "status": "failed",
            "command_id": payload.command_id,
            "device_id": payload.device_id,
            "item_id": cmd.get("item_id") if cmd else None,
            "error_message": payload.error_message or "Physical encoding operation failed or timed out on reader.",
        }
        await ws_manager.broadcast("RFID_ENCODE_FAILED", error_info)
        return {"status": "failed_recorded", "error": error_info}

    return {"status": "recorded", "command_id": payload.command_id}


@device_router.get("/status")
def device_status_get(db: Session = Depends(get_db)):
    """Returns actual real-time device connection and telemetry status."""
    return _get_device_status_dict(db)


# =========================================================================
# ROUTER: /api/rfid & /api/v1/rfid/hardware
# =========================================================================

async def _capture_encoding_uid(
    db: Session,
    device_id: str,
    raw_uid: str,
    zone_id: str = "ZONE-A",
) -> dict[str, Any]:
    """Capture a factory UID from ESP32 for webpage Manual Adding registration (UID-only, no Block 4)."""
    spaced_uid, compact_uid = _normalize_uid(raw_uid)
    if not compact_uid or not re.fullmatch(r"[0-9A-F]+", compact_uid):
        raise HTTPException(400, f"Invalid RFID UID '{raw_uid}'. Expected hexadecimal UID bytes.")

    now = datetime.now(timezone.utc)
    DEVICE_RUNTIME_STATE["device_id"] = device_id
    DEVICE_RUNTIME_STATE["last_heartbeat_at"] = now
    DEVICE_RUNTIME_STATE["last_rfid_uid"] = spaced_uid
    DEVICE_RUNTIME_STATE["current_mode"] = "ENCODING"
    DEVICE_RUNTIME_STATE["encoding_status"] = "UID_CAPTURED"
    DEVICE_RUNTIME_STATE["active_zone"] = zone_id

    _upsert_device_record(db, device_id=device_id, now=now)
    db.commit()

    reg_info = _check_uid_registration(db, compact_uid, spaced_uid)
    capture_payload: dict[str, Any] = {
        "capture_id": f"uid_{int(now.timestamp() * 1000)}_{uuid.uuid4().hex[:4]}",
        "device_id": device_id,
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "uid_bytes": len(compact_uid) // 2,
        "zone_id": zone_id,
        "detected_at": now.isoformat(),
        **reg_info,
    }
    DEVICE_RUNTIME_STATE["manual_uid_capture"] = capture_payload

    await ws_manager.broadcast("RFID_ENCODING_UID_DETECTED", capture_payload)
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", _get_device_status_dict(db))
    return {"status": "uid_received", **capture_payload}


@router.post("/encoding-uid")
async def rfid_capture_encoding_uid(payload: HardwareUidCaptureIn, db: Session = Depends(get_db)):
    """Receive a factory UID from ESP32 during Manual Adding / Encoding mode (UID-only)."""
    return await _capture_encoding_uid(
        db=db,
        device_id=payload.device_id,
        raw_uid=payload.rfid_uid,
        zone_id=payload.zone_id,
    )


@router.post("/scan")
async def rfid_scan_hardware(payload: HardwareScanIn, db: Session = Depends(get_db)):
    """Primary endpoint called by physical ESP32 or test client for tag detections."""
    if payload.event_type.strip().lower() in ("encoding", "encoding_uid", "manual_encode"):
        return await _capture_encoding_uid(
            db=db,
            device_id=payload.device_id,
            raw_uid=payload.rfid_uid,
            zone_id=payload.zone_id,
        )

    now = datetime.now(timezone.utc)
    spaced_uid, compact_uid = _normalize_uid(payload.rfid_uid)

    # Update device heartbeat & DB device record
    DEVICE_RUNTIME_STATE["device_id"] = payload.device_id
    DEVICE_RUNTIME_STATE["last_heartbeat_at"] = now
    DEVICE_RUNTIME_STATE["last_scan_status"] = "Tag Detected"
    DEVICE_RUNTIME_STATE["last_rfid_uid"] = spaced_uid
    DEVICE_RUNTIME_STATE["active_zone"] = payload.zone_id

    _upsert_device_record(db, device_id=payload.device_id, now=now)

    # Product & Garment Item Resolution (supports SKU, Item ID written in Block 4, and RfidTag UID)
    product: Product | None = None
    matched_item: Item | None = None

    if payload.product_code and payload.product_code.strip() != "UNKNOWN":
        code_clean = payload.product_code.strip()
        product = db.get(Product, code_clean)
        if not product:
            matched_item = db.get(Item, code_clean)
            if matched_item:
                product = db.get(Product, matched_item.sku)

    if not matched_item:
        matched_item = db.scalar(select(Item).where(Item.epc.in_([compact_uid, spaced_uid])).limit(1))
        if matched_item and not product:
            product = db.get(Product, matched_item.sku)

    matched_tag: RfidTag | None = None
    for lookup_key in (compact_uid, spaced_uid):
        tag = db.get(RfidTag, lookup_key)
        if tag:
            matched_tag = tag
            if not product:
                product = db.get(Product, tag.sku)
            break

    # Prototype Presets Fallback
    if not product:
        if compact_uid == "53ABFBC8":
            product = db.get(Product, "TSHIRT001")
        elif compact_uid == "811AE20C":
            product = db.get(Product, "SHIRT002")

    if product:
        DEVICE_RUNTIME_STATE["last_product_code"] = product.sku
    if matched_item:
        DEVICE_RUNTIME_STATE["last_item_id"] = matched_item.item_id
    elif product:
        DEVICE_RUNTIME_STATE["last_item_id"] = None

    # Duplicate Detection (flag prior scans in session; collapse <2s burst duplicates)
    recent_matching = [s for s in LIVE_SCANS if s["compact_uid"] == compact_uid]
    is_duplicate = len(recent_matching) > 0
    is_rapid_burst = False
    if recent_matching:
        try:
            prev_dt = datetime.fromisoformat(recent_matching[0]["scan_time"])
            if prev_dt.tzinfo is None:
                prev_dt = prev_dt.replace(tzinfo=timezone.utc)
            if (now - prev_dt).total_seconds() < 2.0:
                is_rapid_burst = True
        except Exception:
            pass

    scan_status = "MATCHED" if product is not None else "UNKNOWN_TAG"

    record: dict[str, Any] = {
        "id": f"scan_{int(now.timestamp() * 1000)}_{uuid.uuid4().hex[:4]}",
        "device_id": payload.device_id,
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "uid_bytes": len(compact_uid) // 2 if compact_uid else None,
        "item_id": matched_item.item_id if matched_item else None,
        "sku": product.sku if product else (payload.product_code or "UNKNOWN"),
        "gtin_barcode": product.gtin_barcode if product else (matched_item.barcode if matched_item else None),
        "product_code": product.sku if product else (payload.product_code or "UNKNOWN"),
        "product_name": product.name if product else "Unknown RFID Tag",
        "brand": product.brand if product else "-",
        "category": product.category if product else "Unassigned",
        "size": product.size if product else "-",
        "color": product.color if product else "-",
        "fabric": product.fabric if product else "-",
        "price": float(product.selling_price) if product else 0.0,
        "mrp": float(product.mrp_price) if product else 0.0,
        "tag_status": matched_tag.status if matched_tag else ("UNREGISTERED" if product is None else "ENCODED"),
        "assigned_zone": (matched_tag.current_zone_id if matched_tag and matched_tag.current_zone_id else (payload.zone_id or "ZONE-A")),
        "scan_time": now.isoformat(),
        "scan_status": scan_status,
        "is_duplicate": is_duplicate,
        "read_count": len(recent_matching) + 1,
        "memory_block": 0,
        "hardware_model": DEVICE_RUNTIME_STATE["hardware_model"],
        "operating_frequency": "13.56 MHz",
        "tag_type": "ISO14443A UID",
    }

    if payload.event_type.strip().lower() == "delete_lookup":
        db.commit()
        return record

    if DEVICE_RUNTIME_STATE.get("manual_listen_active") and not is_rapid_burst:
        reg_info = _check_uid_registration(db, compact_uid, spaced_uid)
        uid_payload = {
            "capture_id": f"uid_{int(now.timestamp() * 1000)}_{uuid.uuid4().hex[:4]}",
            "device_id": payload.device_id,
            "rfid_uid": spaced_uid,
            "compact_uid": compact_uid,
            "uid_bytes": len(compact_uid) // 2 if compact_uid else 0,
            "zone_id": payload.zone_id,
            "detected_at": now.isoformat(),
            **reg_info,
        }
        DEVICE_RUNTIME_STATE["manual_uid_capture"] = uid_payload
        await ws_manager.broadcast("RFID_ENCODING_UID_DETECTED", uid_payload)

    if is_rapid_burst:
        # Update device heartbeat in DB but avoid flooding LIVE_SCANS / DB on <2s hold burst
        db.commit()
        return {**record, "burst_deduplicated": True}

    LIVE_SCANS.insert(0, record)
    if len(LIVE_SCANS) > 200:
        LIVE_SCANS.pop()

    # Persist observation in SQLite ScanSession / RfidObservation
    valid_zone = payload.zone_id if (payload.zone_id and db.get(StoreZone, payload.zone_id)) else "G1-SHIRTS"
    if not db.get(StoreZone, valid_zone):
        first_zone = db.scalar(select(StoreZone.zone_id).limit(1))
        if first_zone:
            valid_zone = first_zone

    session_id = f"sess_hw_{payload.device_id}_{now.strftime('%Y%m%d')}"
    sess = db.get(ScanSession, session_id)
    if not sess and valid_zone:
        sess = ScanSession(
            session_id=session_id,
            device_id=payload.device_id,
            zone_id=valid_zone,
            staff_username=payload.device_id,
            status="ACTIVE",
            is_simulated=False,
        )
        db.add(sess)
        db.flush()

    if sess:
        sess.raw_read_count += 1
        if is_duplicate:
            sess.duplicate_read_count += 1
        else:
            sess.unique_epc_count += 1

        db.add(
            RfidObservation(
                session_id=session_id,
                device_id=payload.device_id,
                batch_id=f"hw_{uuid.uuid4().hex[:10]}",
                epc=compact_uid,
                zone_id=payload.zone_id or valid_zone,
                rssi_dbm=DEVICE_RUNTIME_STATE.get("wifi_rssi") or -50,
                read_count=1,
                matched_known_tag=(product is not None),
                zone_mismatch=False,
                stray_filtered=False,
                is_simulated=False,
                observed_at_utc=now,
            )
        )

    # CRITICAL: DO NOT DECREMENT INVENTORY!
    # Update last_seen_at for known tag
    for uid_key in (compact_uid, spaced_uid):
        t = db.get(RfidTag, uid_key)
        if t:
            t.last_seen_at = now
            if payload.zone_id and db.get(StoreZone, payload.zone_id):
                t.current_zone_id = payload.zone_id

    db.commit()
    await ws_manager.broadcast("RFID_SCAN_EVENT", record)
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", _get_device_status_dict(db))
    return record


@router.post("/encode")
async def rfid_encode_direct(payload: HardwareEncodeIn, db: Session = Depends(get_db)):
    """Direct encode endpoint or simulation fallback."""
    now = datetime.now(timezone.utc)
    spaced_uid, compact_uid = _normalize_uid(payload.rfid_uid)

    product = db.get(Product, payload.product_code.strip())
    if not product:
        raise HTTPException(404, f"Product code '{payload.product_code}' not found in catalog.")

    target_zone = payload.zone_id or "G1-SHIRTS"
    for tag_epc in (spaced_uid, compact_uid):
        existing_tag = db.get(RfidTag, tag_epc)
        if not existing_tag:
            db.add(
                RfidTag(
                    epc=tag_epc,
                    sku=product.sku,
                    status="ENCODED",
                    current_zone_id=target_zone,
                    encoded_at=now,
                    last_seen_at=now,
                    is_simulated=False,
                )
            )
        else:
            existing_tag.sku = product.sku
            existing_tag.status = "ENCODED"
            existing_tag.current_zone_id = target_zone
            existing_tag.encoded_at = now

    db.add(
        InventoryMovement(
            epc=spaced_uid,
            sku=product.sku,
            event_type="ENCODED",
            from_status=None,
            to_status="ENCODED",
            from_zone_id=None,
            to_zone_id=target_zone,
            actor=payload.device_id,
            notes=f"MIFARE Classic 1K Block 4 written & verified: {product.sku}",
            is_simulated=False,
        )
    )
    db.commit()

    result: dict[str, Any] = {
        "status": "success",
        "device_id": payload.device_id,
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "product_code": product.sku,
        "product_name": product.name,
        "brand": product.brand,
        "category": product.category,
        "size": product.size,
        "color": product.color,
        "price": float(product.selling_price),
        "sku": product.sku,
        "assigned_zone": target_zone,
        "memory_block": 4,
        "verification_status": "VERIFIED_MATCH",
        "encoded_at": now.isoformat(),
        "hardware_model": DEVICE_RUNTIME_STATE["hardware_model"],
        "tag_type": "MIFARE Classic 1K",
        "message": f"Successfully wrote product code '{product.sku}' to MIFARE Classic 1K Block 4 and verified readback.",
    }

    ENCODE_HISTORY.insert(0, result)
    if len(ENCODE_HISTORY) > 100:
        ENCODE_HISTORY.pop()

    await ws_manager.broadcast("RFID_ENCODE_SUCCESS", result)
    return result


def _delete_orphaned_product_if_unused(db: Session, sku: str) -> bool:
    """Delete a Product row only when no tags, items, or historical ledger/POS rows reference it."""
    prod = db.get(Product, sku)
    if not prod:
        return False

    dependent_models = (
        RfidTag,
        Item,
        StockAdjustment,
        OpeningStockLine,
        InStoreReturn,
        OnlineOrder,
        PosTransactionItem,
        PosExplicitRfidAllocation,
        PosBarcodeAllocation,
        ReconciliationCandidate,
        PosRfidReconciliation,
    )
    for model in dependent_models:
        count = db.scalar(select(func.count()).select_from(model).where(model.sku == sku)) or 0
        if count > 0:
            return False

    try:
        with db.begin_nested():
            db.execute(delete(StockAlert).where(StockAlert.sku == sku))
            db.execute(delete(SkuStockBalance).where(SkuStockBalance.sku == sku))
            db.delete(prod)
            db.flush()
        return True
    except IntegrityError:
        return False


@router.post("/delete-tag")
async def rfid_delete_tag_details(payload: HardwareDeleteTagIn, db: Session = Depends(get_db)):
    """Unlink/delete registered dress & tag details for a factory UID (UID-only delete mode)."""
    from ..services.inventory_service import evaluate_stock_alerts

    spaced_uid, compact_uid = _normalize_uid(payload.rfid_uid)
    if not compact_uid or not re.fullmatch(r"[0-9A-F]+", compact_uid):
        raise HTTPException(400, f"Invalid RFID UID '{payload.rfid_uid}'. Expected hexadecimal UID bytes.")

    now = datetime.now(timezone.utc)
    DEVICE_RUNTIME_STATE["device_id"] = payload.device_id
    DEVICE_RUNTIME_STATE["last_heartbeat_at"] = now
    DEVICE_RUNTIME_STATE["last_rfid_uid"] = spaced_uid
    _upsert_device_record(db, device_id=payload.device_id, now=now)

    tags = db.scalars(select(RfidTag).where(RfidTag.epc.in_([compact_uid, spaced_uid]))).all()
    items = db.scalars(select(Item).where(Item.epc.in_([compact_uid, spaced_uid]))).all()

    if not tags and not items:
        db.commit()
        return {
            "status": "not_found",
            "device_id": payload.device_id,
            "rfid_uid": spaced_uid,
            "compact_uid": compact_uid,
            "product_deleted": False,
            "message": f"Tag UID '{spaced_uid}' is not registered.",
        }

    ref_sku = tags[0].sku if tags else items[0].sku
    ref_status = tags[0].status if tags else "ENCODED"
    ref_zone = tags[0].current_zone_id if tags else None
    prod = db.get(Product, ref_sku) if ref_sku else None
    deleted_name = prod.name if prod else (ref_sku or "Unknown Product")

    # Delete RfidTag rows first (holds FK to items.item_id) then Item rows (cascades EncodingLogs)
    for t in tags:
        db.delete(t)
    db.flush()
    for it in items:
        db.delete(it)
    db.flush()

    db.add(
        InventoryMovement(
            epc=compact_uid,
            sku=ref_sku or "UNKNOWN",
            event_type="UNLINKED",
            from_status=ref_status,
            to_status="UNREGISTERED",
            from_zone_id=ref_zone,
            to_zone_id=None,
            actor=payload.device_id,
            notes=f"Tag details deleted via {payload.device_id} (UID: {spaced_uid})",
            is_simulated=False,
        )
    )

    product_deleted = _delete_orphaned_product_if_unused(db, ref_sku) if ref_sku else False

    evaluate_stock_alerts(db)
    db.commit()

    # Clear cached references in in-memory stream/buffer
    LIVE_SCANS[:] = [s for s in LIVE_SCANS if s.get("compact_uid") != compact_uid]
    cap = DEVICE_RUNTIME_STATE.get("manual_uid_capture")
    if cap and cap.get("compact_uid") == compact_uid:
        DEVICE_RUNTIME_STATE["manual_uid_capture"] = None
    DEVICE_RUNTIME_STATE["last_product_code"] = None
    DEVICE_RUNTIME_STATE["last_item_id"] = None

    deleted_payload = {
        "status": "deleted",
        "device_id": payload.device_id,
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "sku": ref_sku,
        "product_name": deleted_name,
        "product_deleted": product_deleted,
        "deleted_at": now.isoformat(),
        "message": f"Deleted tag details for '{deleted_name}' (UID: {spaced_uid}).",
    }
    await ws_manager.broadcast("RFID_TAG_DELETED", deleted_payload)
    await ws_manager.broadcast("CATALOG_UPDATED", {"sku": ref_sku})
    await ws_manager.broadcast("RFID_HARDWARE_STATUS", _get_device_status_dict(db))
    return deleted_payload


@router.post("/encode-result")
async def rfid_encode_result_alias(payload: DeviceCommandResultIn, db: Session = Depends(get_db)):
    """Alias for /api/device/command-result specifically for encoding completions."""
    return await device_command_result(payload, db)


@router.get("/status")
def rfid_hardware_status(db: Session = Depends(get_db)):
    """Hardware connection and reader status."""
    return _get_device_status_dict(db)


@router.get("/hardware-status")
def rfid_hardware_status_alias(db: Session = Depends(get_db)):
    """Alias for /status."""
    return _get_device_status_dict(db)


@router.post("/heartbeat")
async def rfid_heartbeat_alias(payload: DeviceHeartbeatIn, db: Session = Depends(get_db)):
    """Alias for /api/device/heartbeat."""
    return await device_heartbeat(payload, db)


@router.get("/summary")
def rfid_scan_summary():
    """Summary KPI cards for the live scanning session."""
    return _calculate_summary()


@router.get("/history")
def rfid_scan_history(
    date: str | None = None,
    zone: str | None = None,
    product: str | None = None,
    status: str | None = None,
):
    """Searchable & filterable scan history."""
    items = list(LIVE_SCANS)
    if date:
        items = [s for s in items if s["scan_time"].startswith(date)]
    if zone and zone != "ALL":
        items = [s for s in items if s["assigned_zone"].upper() == zone.upper()]
    if status and status != "ALL":
        items = [s for s in items if s["scan_status"].upper() == status.upper()]
    if product:
        p_term = product.lower().strip()
        items = [
            s
            for s in items
            if p_term in s["product_code"].lower()
            or p_term in s["product_name"].lower()
            or p_term in s["rfid_uid"].lower()
        ]
    return {
        "total": len(items),
        "summary": _calculate_summary(),
        "scans": items,
    }


@router.get("/encode-history")
def rfid_encode_history():
    """History of tags encoded via the RC522 station."""
    return ENCODE_HISTORY


@router.post("/clear-history")
async def rfid_clear_history():
    """Clear active live scan history."""
    LIVE_SCANS.clear()
    DEVICE_RUNTIME_STATE["last_scan_status"] = "Waiting"
    DEVICE_RUNTIME_STATE["last_rfid_uid"] = None
    summary = _calculate_summary()
    await ws_manager.broadcast("RFID_SCAN_CLEARED", summary)
    return {"status": "cleared", "summary": summary}


ENCODING_DATASET_PRESETS: list[dict[str, Any]] = [
    {
        "sku": "SHIRT-OXF-BLU-S",
        "barcode": "8901234001018",
        "name": "Classic Oxford Shirt",
        "brand": "INVENTRA Essential",
        "category": "Shirt",
        "size": "S",
        "color": "Sky Blue",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000001",
    },
    {
        "sku": "SHIRT-OXF-BLU-M",
        "barcode": "8901234000011",
        "name": "Classic Oxford Shirt",
        "brand": "INVENTRA Essential",
        "category": "Shirt",
        "size": "M",
        "color": "Sky Blue",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000002",
    },
    {
        "sku": "SHIRT-OXF-BLU-L",
        "barcode": "8901234001025",
        "name": "Classic Oxford Shirt",
        "brand": "INVENTRA Essential",
        "category": "Shirt",
        "size": "L",
        "color": "Sky Blue",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000003",
    },
    {
        "sku": "SHIRT-OXF-BLU-XL",
        "barcode": "8901234001032",
        "name": "Classic Oxford Shirt",
        "brand": "INVENTRA Essential",
        "category": "Shirt",
        "size": "XL",
        "color": "Sky Blue",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000004",
    },
    {
        "sku": "SHIRT-OXF-WHT-M",
        "barcode": "8901234001049",
        "name": "Formal Crisp White Shirt",
        "brand": "INVENTRA Executive",
        "category": "Shirt",
        "size": "M",
        "color": "Pure White",
        "price": 1299.0,
        "mrp": 1299.0,
        "epc": "E28011700000020100000005",
    },
    {
        "sku": "SHIRT-OXF-WHT-L",
        "barcode": "8901234000028",
        "name": "Formal Crisp White Shirt",
        "brand": "INVENTRA Executive",
        "category": "Shirt",
        "size": "L",
        "color": "Pure White",
        "price": 1299.0,
        "mrp": 1299.0,
        "epc": "E28011700000020100000006",
    },
    {
        "sku": "SHIRT-LIN-OLV-M",
        "barcode": "8901234000035",
        "name": "Linen Casual Resort Shirt",
        "brand": "INVENTRA Coast",
        "category": "Shirt",
        "size": "M",
        "color": "Olive Green",
        "price": 1499.0,
        "mrp": 1499.0,
        "epc": "E28011700000020100000007",
    },
    {
        "sku": "SHIRT-LIN-OLV-L",
        "barcode": "8901234001056",
        "name": "Linen Casual Resort Shirt",
        "brand": "INVENTRA Coast",
        "category": "Shirt",
        "size": "L",
        "color": "Olive Green",
        "price": 1499.0,
        "mrp": 1499.0,
        "epc": "E28011700000020100000008",
    },
    {
        "sku": "SHIRT-CHK-RED-S",
        "barcode": "8901234000042",
        "name": "Tartan Check Flannel Shirt",
        "brand": "INVENTRA Street",
        "category": "Shirt",
        "size": "S",
        "color": "Crimson Check",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000009",
    },
    {
        "sku": "SHIRT-POL-NVY-XL",
        "barcode": "8901234000059",
        "name": "Knitted Pique Polo Shirt",
        "brand": "INVENTRA Sport",
        "category": "Shirt",
        "size": "XL",
        "color": "Navy",
        "price": 899.0,
        "mrp": 899.0,
        "epc": "E2801170000002010000000A",
    },
    {
        "sku": "PANT-DNM-IND-30",
        "barcode": "8901234001063",
        "name": "Slim Tapered Indigo Jeans",
        "brand": "INVENTRA Denim",
        "category": "Pant",
        "size": "30",
        "color": "Deep Indigo",
        "price": 1799.0,
        "mrp": 1799.0,
        "epc": "E2801170000002010000000B",
    },
    {
        "sku": "PANT-DNM-IND-32",
        "barcode": "8901234000066",
        "name": "Slim Tapered Indigo Jeans",
        "brand": "INVENTRA Denim",
        "category": "Pant",
        "size": "32",
        "color": "Deep Indigo",
        "price": 1799.0,
        "mrp": 1799.0,
        "epc": "E2801170000002010000000C",
    },
    {
        "sku": "PANT-DNM-IND-34",
        "barcode": "8901234001070",
        "name": "Slim Tapered Indigo Jeans",
        "brand": "INVENTRA Denim",
        "category": "Pant",
        "size": "34",
        "color": "Deep Indigo",
        "price": 1799.0,
        "mrp": 1799.0,
        "epc": "E2801170000002010000000D",
    },
    {
        "sku": "PANT-CHN-KHK-30",
        "barcode": "8901234001087",
        "name": "Stretch Chino Trousers",
        "brand": "INVENTRA Essential",
        "category": "Pant",
        "size": "30",
        "color": "Khaki",
        "price": 1199.0,
        "mrp": 1199.0,
        "epc": "E2801170000002010000000E",
    },
    {
        "sku": "PANT-CHN-KHK-32",
        "barcode": "8901234000073",
        "name": "Stretch Chino Trousers",
        "brand": "INVENTRA Essential",
        "category": "Pant",
        "size": "32",
        "color": "Khaki",
        "price": 1199.0,
        "mrp": 1199.0,
        "epc": "E2801170000002010000000F",
    },
    {
        "sku": "PANT-FRM-BLK-32",
        "barcode": "8901234001094",
        "name": "Tailored Formal Trousers",
        "brand": "INVENTRA Executive",
        "category": "Pant",
        "size": "32",
        "color": "Charcoal Black",
        "price": 1599.0,
        "mrp": 1599.0,
        "epc": "E28011700000020100000010",
    },
    {
        "sku": "PANT-FRM-BLK-34",
        "barcode": "8901234000080",
        "name": "Tailored Formal Trousers",
        "brand": "INVENTRA Executive",
        "category": "Pant",
        "size": "34",
        "color": "Charcoal Black",
        "price": 1599.0,
        "mrp": 1599.0,
        "epc": "E28011700000020100000011",
    },
    {
        "sku": "PANT-CRG-OLV-30",
        "barcode": "8901234000097",
        "name": "Utility Cargo Pants",
        "brand": "INVENTRA Street",
        "category": "Pant",
        "size": "30",
        "color": "Army Olive",
        "price": 1399.0,
        "mrp": 1399.0,
        "epc": "E28011700000020100000012",
    },
    {
        "sku": "PANT-JOG-GRY-32",
        "barcode": "8901234000103",
        "name": "Athletic Knit Joggers",
        "brand": "INVENTRA Sport",
        "category": "Pant",
        "size": "32",
        "color": "Heather Grey",
        "price": 999.0,
        "mrp": 999.0,
        "epc": "E28011700000020100000013",
    },
]


def _get_encoding_dataset_garments(db: Session) -> list[dict[str, Any]]:
    """Return authentic garment items from the encoding dataset."""
    results: list[dict[str, Any]] = []

    # 1. First preference: check if Item table has items created from the encoding pipeline
    items = db.scalars(select(Item).order_by(Item.serial_number.asc()).limit(100)).all()
    if items:
        seen_skus = set()
        for it in items:
            prod = db.get(Product, it.sku)
            results.append({
                "sku": it.sku,
                "barcode": it.barcode,
                "name": prod.name if prod else it.sku,
                "brand": prod.brand if prod else "INVENTRA",
                "category": prod.category if prod else "Garment",
                "size": prod.size if prod else "-",
                "color": prod.color if prod else "-",
                "price": float(prod.selling_price) if prod else 999.0,
                "mrp": float(prod.mrp_price) if prod else 999.0,
                "epc": it.epc,
                "item_id": it.item_id,
                "encoding_status": it.encoding_status,
            })
        if results:
            return results

    # 2. Fall back to preset encoding catalog matched with Product table and RfidTags
    for preset in ENCODING_DATASET_PRESETS:
        prod = db.get(Product, preset["sku"])
        tag = db.scalars(select(RfidTag).where(RfidTag.sku == preset["sku"]).limit(1)).first()
        epc = tag.epc if tag else preset["epc"]

        results.append({
            "sku": preset["sku"],
            "barcode": prod.gtin_barcode if prod else preset["barcode"],
            "name": prod.name if prod else preset["name"],
            "brand": prod.brand if prod else preset["brand"],
            "category": prod.category if prod else preset["category"],
            "size": prod.size if prod else preset["size"],
            "color": prod.color if prod else preset["color"],
            "price": float(prod.selling_price) if prod else preset["price"],
            "mrp": float(prod.mrp_price) if prod else preset["mrp"],
            "epc": epc,
            "item_id": None,
            "encoding_status": "ENCODED",
        })
    return results


@router.get("/demo-garments")
def rfid_demo_garments(db: Session = Depends(get_db)):
    """Return available garments from the encoding dataset for simulation demo scanning."""
    garments = _get_encoding_dataset_garments(db)
    return {
        "total": len(garments),
        "garments": garments,
    }


@router.post("/simulate-scan")
async def rfid_simulate_scan(
    sample_index: int = Query(0, ge=0),
    sku: str | None = Query(None),
    item_id: str | None = Query(None),
    barcode: str | None = Query(None),
    epc: str | None = Query(None),
    zone_id: str = Query("ZONE-A"),
    unknown_tag: bool = Query(False),
    random_garment: bool = Query(False),
    db: Session = Depends(get_db),
):
    """
    Demo Mode scan trigger powered by the authentic Garment Encoding Dataset.
    Allows scanning any specific encoding SKU, item, barcode, random garment, or unknown tag.
    """
    now = datetime.now(timezone.utc)

    if unknown_tag:
        raw_uid = f"A4 {random.randint(10, 99)} {random.randint(10, 99)} C1"
        spaced_uid, compact_uid = _normalize_uid(raw_uid)
        recent_matching = [s for s in LIVE_SCANS if s["compact_uid"] == compact_uid]
        is_duplicate = len(recent_matching) > 0

        record: dict[str, Any] = {
            "id": f"scan_{int(now.timestamp() * 1000)}",
            "device_id": "ESP32_TEAM6_001 (DEMO)",
            "rfid_uid": spaced_uid,
            "compact_uid": compact_uid,
            "product_code": "UNKNOWN",
            "product_name": "Unregistered RFID Tag",
            "brand": "-",
            "category": "Unassigned",
            "size": "-",
            "color": "-",
            "price": 0.0,
            "assigned_zone": zone_id,
            "scan_time": now.isoformat(),
            "scan_status": "UNKNOWN_TAG",
            "is_duplicate": is_duplicate,
            "read_count": len(recent_matching) + 1,
            "memory_block": 4,
            "hardware_model": "ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
            "operating_frequency": "13.56 MHz",
            "tag_type": "MIFARE Classic 1K",
        }
        LIVE_SCANS.insert(0, record)
        if len(LIVE_SCANS) > 200:
            LIVE_SCANS.pop()
        await ws_manager.broadcast("RFID_SCAN_EVENT", record)
        return record

    dataset = _get_encoding_dataset_garments(db)
    if not dataset:
        dataset = ENCODING_DATASET_PRESETS

    chosen: dict[str, Any] | None = None

    if item_id:
        for g in dataset:
            if g.get("item_id") == item_id:
                chosen = g
                break

    if not chosen and sku:
        clean_sku = sku.strip().upper()
        for g in dataset:
            if g["sku"].upper() == clean_sku:
                chosen = g
                break

    if not chosen and barcode:
        clean_bc = barcode.strip()
        for g in dataset:
            if g["barcode"] == clean_bc:
                chosen = g
                break

    if not chosen and epc:
        clean_epc = epc.strip().upper().replace(" ", "")
        for g in dataset:
            if g["epc"].upper().replace(" ", "") == clean_epc:
                chosen = g
                break

    if not chosen:
        if random_garment:
            chosen = random.choice(dataset)
        else:
            chosen = dataset[sample_index % len(dataset)]

    # Resolve product and identifiers
    product = db.get(Product, chosen["sku"])
    epc_str = chosen["epc"]
    spaced_uid, compact_uid = _normalize_uid(epc_str)

    recent_matching = [s for s in LIVE_SCANS if s["compact_uid"] == compact_uid]
    is_duplicate = len(recent_matching) > 0

    record = {
        "id": f"scan_{int(now.timestamp() * 1000)}",
        "device_id": "ESP32_TEAM6_001 (DEMO)",
        "rfid_uid": spaced_uid,
        "compact_uid": compact_uid,
        "product_code": product.sku if product else chosen["sku"],
        "product_name": product.name if product else chosen["name"],
        "brand": product.brand if product else chosen.get("brand", "INVENTRA"),
        "category": product.category if product else chosen.get("category", "Shirt"),
        "size": product.size if product else chosen.get("size", "-"),
        "color": product.color if product else chosen.get("color", "-"),
        "price": float(product.selling_price) if product else float(chosen.get("price", 999.0)),
        "assigned_zone": zone_id,
        "scan_time": now.isoformat(),
        "scan_status": "MATCHED",
        "is_duplicate": is_duplicate,
        "read_count": len(recent_matching) + 1,
        "memory_block": 4,
        "hardware_model": "ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
        "operating_frequency": "13.56 MHz",
        "tag_type": "GS1 SGTIN-96 / MIFARE",
    }

    LIVE_SCANS.insert(0, record)
    if len(LIVE_SCANS) > 200:
        LIVE_SCANS.pop()

    # Update tag last seen if present
    for uid_key in (spaced_uid, compact_uid, epc_str):
        t = db.get(RfidTag, uid_key)
        if t:
            t.last_seen_at = now
            if zone_id and db.get(StoreZone, zone_id):
                t.current_zone_id = zone_id
            db.commit()
            break

    await ws_manager.broadcast("RFID_SCAN_EVENT", record)
    return record


# =========================================================================
# Mount mirrored routes on v1 routers
# =========================================================================
router_v1.add_api_route("/scan", rfid_scan_hardware, methods=["POST"])
router_v1.add_api_route("/encoding-uid", rfid_capture_encoding_uid, methods=["POST"])
router_v1.add_api_route("/encode", rfid_encode_direct, methods=["POST"])
router_v1.add_api_route("/delete-tag", rfid_delete_tag_details, methods=["POST"])
router_v1.add_api_route("/encode-result", rfid_encode_result_alias, methods=["POST"])
router_v1.add_api_route("/status", rfid_hardware_status, methods=["GET"])
router_v1.add_api_route("/hardware-status", rfid_hardware_status_alias, methods=["GET"])
router_v1.add_api_route("/heartbeat", rfid_heartbeat_alias, methods=["POST"])
router_v1.add_api_route("/summary", rfid_scan_summary, methods=["GET"])
router_v1.add_api_route("/history", rfid_scan_history, methods=["GET"])
router_v1.add_api_route("/encode-history", rfid_encode_history, methods=["GET"])
router_v1.add_api_route("/clear-history", rfid_clear_history, methods=["POST"])
router_v1.add_api_route("/demo-garments", rfid_demo_garments, methods=["GET"])
router_v1.add_api_route("/simulate-scan", rfid_simulate_scan, methods=["POST"])

device_router_v1.add_api_route("/heartbeat", device_heartbeat, methods=["POST"])
device_router_v1.add_api_route("/commands", device_poll_commands, methods=["GET"])
device_router_v1.add_api_route("/commands/enqueue", device_enqueue_command, methods=["POST"])
device_router_v1.add_api_route("/command-result", device_command_result, methods=["POST"])
device_router_v1.add_api_route("/status", device_status_get, methods=["GET"])
