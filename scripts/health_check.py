"""INVENTRA Platform Health & Smoke Verification Script.

Verifies backend API availability, database connectivity, and (when authenticated)
core inventory, RFID, zone, and device status endpoints.

Usage:
    python scripts/health_check.py
    python scripts/health_check.py http://localhost:8000
    python scripts/health_check.py --url http://localhost --health-only
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any


def _request_json(
    url: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> tuple[int, Any]:
    req_headers = {"Accept": "application/json", **(headers or {})}
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        req_headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, json.loads(body) if body else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} on {method} {url}: {detail}") from exc


def check_health(
    base_url: str,
    *,
    username: str,
    password: str,
    health_only: bool = False,
) -> bool:
    base = base_url.rstrip("/")
    print("\n==========================================")
    print(f" Checking INVENTRA Health: {base}")
    print("==========================================")

    try:
        # 1. Public Health & DB Probe
        status, health = _request_json(f"{base}/api/v1/health")
        if status != 200 or not isinstance(health, dict) or health.get("status") != "ok":
            raise RuntimeError(f"Unexpected /api/v1/health payload: {health}")
        print(
            f" [PASS] /api/v1/health: {health.get('status')} "
            f"(dialect={health.get('database_dialect')}, env={health.get('env_mode')}, "
            f"ws_clients={health.get('ws_clients')})"
        )

        if health_only:
            print("\n>> Health probe PASSED (--health-only).\n")
            return True

        # 2. Authenticate for protected domain checks
        status, auth_res = _request_json(
            f"{base}/api/v1/auth/login",
            method="POST",
            payload={"username": username, "password": password},
        )
        token = (auth_res or {}).get("access_token") if isinstance(auth_res, dict) else None
        if status != 200 or not token:
            raise RuntimeError("Login succeeded without access_token")
        auth_headers = {"Authorization": f"Bearer {token}"}
        print(f" [PASS] /api/v1/auth/login: Authenticated as '{username}'")

        # 3. Overview KPIs
        status, overview = _request_json(f"{base}/api/v1/inventory/overview", headers=auth_headers)
        if status != 200 or not isinstance(overview, dict):
            raise RuntimeError("Invalid overview response")
        print(f" [PASS] /api/v1/inventory/overview: OK")

        # 4. Product Catalog
        status, catalog = _request_json(f"{base}/api/v1/inventory/catalog", headers=auth_headers)
        if status != 200 or not isinstance(catalog, list):
            raise RuntimeError("Invalid catalog response")
        print(f" [PASS] /api/v1/inventory/catalog: {len(catalog)} SKUs registered")

        # 5. Store Zones
        status, zones = _request_json(f"{base}/api/v1/inventory/zones", headers=auth_headers)
        if status != 200 or not isinstance(zones, list):
            raise RuntimeError("Invalid zones response")
        print(f" [PASS] /api/v1/inventory/zones: {len(zones)} store zones active")

        # 6. RFID Tags
        status, tags = _request_json(f"{base}/api/v1/rfid/tags", headers=auth_headers)
        if status != 200 or not isinstance(tags, list):
            raise RuntimeError("Invalid tags response")
        print(f" [PASS] /api/v1/rfid/tags: {len(tags)} active RFID tags")

        # 7. Paired Hardware Devices
        status, devices = _request_json(f"{base}/api/v1/devices/status", headers=auth_headers)
        if status != 200 or not isinstance(devices, list):
            raise RuntimeError("Invalid devices status response")
        print(f" [PASS] /api/v1/devices/status: {len(devices)} RFID devices tracked")

        print("\n>> All INVENTRA platform health checks PASSED successfully!\n")
        return True
    except Exception as exc:
        print(f"\n [FAIL] Health check failed: {exc}")
        print(
            " Ensure FastAPI backend is running: "
            "cd backend && .\\.venv\\Scripts\\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000\n"
        )
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify INVENTRA API and database health.")
    parser.add_argument(
        "positional_url",
        nargs="?",
        help="Optional base URL (e.g. http://127.0.0.1:8000)",
    )
    parser.add_argument(
        "--url",
        default=os.getenv("INVENTRA_BASE_URL", "http://127.0.0.1:8000"),
        help="Base URL of the INVENTRA backend or Nginx proxy",
    )
    parser.add_argument(
        "--username",
        default=os.getenv("INVENTRA_HEALTH_USER", "user"),
        help="Username for authenticated endpoint smoke checks",
    )
    parser.add_argument(
        "--password",
        default=os.getenv("INVENTRA_HEALTH_PASS", "123456"),
        help="Password for authenticated endpoint smoke checks",
    )
    parser.add_argument(
        "--health-only",
        action="store_true",
        help="Only verify unauthenticated /api/v1/health endpoint",
    )
    args = parser.parse_args()
    target_url = args.positional_url or args.url
    ok = check_health(
        target_url,
        username=args.username,
        password=args.password,
        health_only=args.health_only,
    )
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
