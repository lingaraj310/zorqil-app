import base64
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Iterable

from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .exceptions import InventraError

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash password with PBKDF2-HMAC-SHA256 and random 16-byte salt."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify plaintext password against stored PBKDF2 hash in constant time."""
    try:
        algo, salt, hex_digest = stored_hash.split("$", 2)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), hex_digest)
    except ValueError:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(user_id: int, username: str, role: str, full_name: str) -> str:
    """Create HMAC-SHA256 signed JWT token."""
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    exp = int((datetime.now(timezone.utc) + timedelta(hours=settings.TOKEN_TTL_HOURS)).timestamp())
    payload = _b64url_encode(
        json.dumps(
            {
                "sub": str(user_id),
                "username": username,
                "role": role,
                "full_name": full_name,
                "exp": exp,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict:
    """Verify JWT signature and expiration."""
    try:
        header_b64, payload_b64, sig_b64 = token.split(".")
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(
            settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64url_decode(sig_b64), expected_sig):
            raise InventraError("AUTH_INVALID_TOKEN", "Invalid authentication token", 401)
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if payload.get("exp", 0) < int(datetime.now(timezone.utc).timestamp()):
            raise InventraError("AUTH_TOKEN_EXPIRED", "Session expired. Please log in again.", 401)
        return payload
    except InventraError:
        raise
    except Exception as exc:
        raise InventraError("AUTH_INVALID_TOKEN", "Malformed authentication token", 401) from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
):
    """Resolve authenticated User ORM object from Bearer token."""
    from ..models.user import User

    if not credentials or not credentials.credentials:
        raise InventraError("AUTH_REQUIRED", "Authentication credentials required", 401)

    payload = decode_access_token(credentials.credentials)
    user = db.get(User, int(payload["sub"]))
    if not user or not user.is_active:
        raise InventraError("AUTH_USER_INACTIVE", "User account is inactive or missing", 401)
    return user


def require_roles(allowed_roles: Iterable[str]):
    """RBAC dependency factory enforcing allowed user roles."""
    allowed = set(allowed_roles)

    def _checker(user=Depends(get_current_user)):
        if user.role not in allowed:
            raise InventraError(
                "AUTH_FORBIDDEN",
                f"Role '{user.role}' is not authorized for this action",
                403,
            )
        return user

    return _checker


def verify_device_or_user(
    x_device_key: str | None = Header(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
):
    """Accept either an authenticated ESP32-S3 device API key or a logged-in dashboard user."""
    if x_device_key:
        if hmac.compare_digest(x_device_key, settings.DEVICE_API_KEY):
            return {"kind": "device", "actor": "esp32-s3-device"}
        raise InventraError("DEVICE_AUTH_FAILED", "Invalid X-Device-Key", 401)
    user = get_current_user(credentials, db)
    return {"kind": "user", "actor": user.username, "role": user.role}


async def verify_pos_webhook_or_user(
    request: Request,
    x_pos_signature: str | None = Header(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
):
    """Verify POS webhook HMAC-SHA256 signature OR logged-in Cashier/Manager user."""
    if x_pos_signature:
        raw_body = await request.body()
        expected = hmac.new(
            settings.POS_WEBHOOK_SECRET.encode("utf-8"), raw_body, hashlib.sha256
        ).hexdigest()
        sig_clean = x_pos_signature.removeprefix("sha256=")
        if hmac.compare_digest(sig_clean, expected):
            return {"kind": "pos_webhook", "actor": "external-pos"}
        raise InventraError("POS_SIGNATURE_INVALID", "Invalid X-POS-Signature HMAC", 401)
    user = get_current_user(credentials, db)
    if user.role not in {"manager", "cashier", "staff"}:
        raise InventraError("AUTH_FORBIDDEN", "Unauthorized role for POS action", 403)
    return {"kind": "user", "actor": user.username, "role": user.role}

