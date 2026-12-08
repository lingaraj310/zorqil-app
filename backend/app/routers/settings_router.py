from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.database import get_db
from ..core.exceptions import InventraError
from ..core.security import get_current_user, require_roles, verify_device_or_user
from ..core.ws_manager import ws_manager
from ..models.rfid import Device
from ..schemas.settings import DevicePairIn, DeviceStatusOut, StoreSettingsOut, StoreSettingsUpdate
from ..services.inventory_service import evaluate_stock_alerts, get_or_create_settings

router = APIRouter(prefix="/api/v1", tags=["Settings & Devices"])


@router.get("/settings", response_model=StoreSettingsOut)
def read_settings(_user=Depends(get_current_user), db: Session = Depends(get_db)):
    s = get_or_create_settings(db)
    data = StoreSettingsOut.model_validate(s)
    data.env_mode = settings.ENV_MODE
    return data


@router.put("/settings", response_model=StoreSettingsOut)
async def update_settings(
    payload: StoreSettingsUpdate,
    _user=Depends(require_roles(["manager"])),
    db: Session = Depends(get_db),
):
    s = get_or_create_settings(db)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(s, field, val)
    s.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(s)
    evaluate_stock_alerts(db)
    await ws_manager.broadcast("SETTINGS_UPDATED", {"store_name": s.store_name})
    data = StoreSettingsOut.model_validate(s)
    data.env_mode = settings.ENV_MODE
    return data


@router.get("/devices/status", response_model=list[DeviceStatusOut])
def device_status(_user=Depends(get_current_user), db: Session = Depends(get_db)):
    devices = db.scalars(select(Device).order_by(Device.device_id)).all()
    now = datetime.now(timezone.utc)
    changed = False
    for dev in devices:
        if dev.status == "ONLINE" and dev.last_heartbeat_at is not None:
            hb = dev.last_heartbeat_at
            if hb.tzinfo is None:
                hb = hb.replace(tzinfo=timezone.utc)
            timeout_sec = 35 if "ESP32_TEAM6" in dev.device_id else settings.DEVICE_HEARTBEAT_TIMEOUT_SECONDS
            if (now - hb).total_seconds() > timeout_sec:
                dev.status = "OFFLINE"
                changed = True
    if changed:
        db.commit()
    return devices


@router.post("/devices/pair", response_model=DeviceStatusOut)
async def pair_device(
    payload: DevicePairIn,
    _user=Depends(require_roles(["manager", "staff"])),
    db: Session = Depends(get_db),
):
    """Register or update a physical hardware Device ID so live telemetry auto-routes to the dashboard."""
    dev_id = payload.device_id.strip()
    now = datetime.now(timezone.utc)
    dev = db.get(Device, dev_id)
    if not dev:
        dev = Device(
            device_id=dev_id,
            name=payload.name.strip(),
            device_type=payload.device_type,
            hardware_model=payload.hardware_model.strip(),
            firmware_version=payload.firmware_version.strip(),
            status="ONLINE",
            last_heartbeat_at=now,
        )
        db.add(dev)
    else:
        dev.name = payload.name.strip()
        dev.device_type = payload.device_type
        dev.hardware_model = payload.hardware_model.strip()
        dev.firmware_version = payload.firmware_version.strip()
        dev.status = "ONLINE"
        dev.last_heartbeat_at = now
    db.commit()
    db.refresh(dev)
    await ws_manager.broadcast(
        "DEVICE_PAIRED",
        {"device_id": dev.device_id, "device_type": dev.device_type, "status": dev.status},
    )
    return dev


@router.delete("/devices/{device_id}")
async def unpair_device(
    device_id: str,
    _user=Depends(require_roles(["manager"])),
    db: Session = Depends(get_db),
):
    dev = db.get(Device, device_id)
    if not dev:
        raise InventraError("DEVICE_NOT_FOUND", f"Device '{device_id}' not registered", 404)
    db.delete(dev)
    db.commit()
    await ws_manager.broadcast("DEVICE_UNPAIRED", {"device_id": device_id})
    return {"deleted": True, "device_id": device_id}


@router.post("/devices/{device_id}/heartbeat", response_model=DeviceStatusOut)
async def device_heartbeat(
    device_id: str,
    battery_pct: int | None = None,
    wifi_rssi: int | None = None,
    firmware_version: str | None = None,
    _actor=Depends(verify_device_or_user),
    db: Session = Depends(get_db),
):
    dev = db.get(Device, device_id)
    if not dev:
        raise InventraError("DEVICE_NOT_FOUND", f"Device '{device_id}' not registered", 404)
    dev.status = "ONLINE"
    dev.last_heartbeat_at = datetime.now(timezone.utc)
    if battery_pct is not None:
        dev.battery_pct = battery_pct
    if wifi_rssi is not None:
        dev.wifi_rssi = wifi_rssi
    if firmware_version:
        dev.firmware_version = firmware_version
    db.commit()
    db.refresh(dev)
    await ws_manager.broadcast("DEVICE_HEARTBEAT", {"device_id": dev.device_id, "status": dev.status})
    return dev

