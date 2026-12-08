def test_health_endpoint(client):
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "INVENTRA Backend"
    assert "X-Trace-Id" in resp.headers


def test_standard_login_and_invalid_password(client):
    ok = client.post("/api/v1/auth/login", json={"username": "user", "password": "123456"})
    assert ok.status_code == 200
    data = ok.json()
    assert data["user"]["username"] == "user"
    assert data["user"]["role"] == "manager"

    bad = client.post("/api/v1/auth/login", json={"username": "user", "password": "wrong"})
    assert bad.status_code == 401
    assert bad.json()["code"] == "AUTH_INVALID_CREDENTIALS"


def test_me_and_rbac_enforcement(client, manager_headers, staff_headers, cashier_headers):
    me = client.get("/api/v1/auth/me", headers=manager_headers)
    assert me.status_code == 200
    assert me.json()["username"] == "user"

    # Unauthenticated access rejected
    assert client.get("/api/v1/settings").status_code == 401

    # Staff & cashier cannot modify manager-only store settings
    r_staff = client.put("/api/v1/settings", headers=staff_headers, json={"low_stock_default_threshold": 5})
    assert r_staff.status_code == 403
    r_cashier = client.put("/api/v1/settings", headers=cashier_headers, json={"low_stock_default_threshold": 5})
    assert r_cashier.status_code == 403

    # Cashier cannot purge simulation data
    r_purge = client.post("/api/v1/sim/purge", headers=cashier_headers)
    assert r_purge.status_code == 403

    # Staff cannot list/create users
    assert client.get("/api/v1/auth/users", headers=staff_headers).status_code == 403


def test_manager_user_management(client, manager_headers):
    users = client.get("/api/v1/auth/users", headers=manager_headers)
    assert users.status_code == 200
    assert any(u["username"] == "user" for u in users.json())

    created = client.post(
        "/api/v1/auth/users",
        headers=manager_headers,
        json={
            "username": "floor_assoc_1",
            "full_name": "Floor Associate",
            "password": "Pass@2026",
            "role": "staff",
        },
    )
    assert created.status_code == 200
    uid = created.json()["id"]

    # New user can log in
    login = client.post("/api/v1/auth/login", json={"username": "floor_assoc_1", "password": "Pass@2026"})
    assert login.status_code == 200

    # Manager deactivates account -> login blocked
    disabled = client.patch(f"/api/v1/auth/users/{uid}", headers=manager_headers, json={"is_active": False})
    assert disabled.status_code == 200
    assert disabled.json()["is_active"] is False

    blocked = client.post("/api/v1/auth/login", json={"username": "floor_assoc_1", "password": "Pass@2026"})
    assert blocked.status_code == 403


def test_websocket_requires_valid_token(client, manager_headers):
    import pytest
    from starlette.websockets import WebSocketDisconnect

    # Without token -> closes immediately
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/inventra/live"):
            pass

    token = manager_headers["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/inventra/live?token={token}") as ws:
        assert ws is not None


def test_hardware_device_pairing_and_heartbeat(client, manager_headers):
    paired = client.post(
        "/api/v1/devices/pair",
        headers=manager_headers,
        json={
            "device_id": "HH-PROTO-09",
            "name": "Prototype Handheld ESP32",
            "device_type": "HANDHELD_ESP32",
            "hardware_model": "CHAFON MU910-M + ESP32-S3",
        },
    )
    assert paired.status_code == 200
    assert paired.json()["device_id"] == "HH-PROTO-09"
    assert paired.json()["status"] == "ONLINE"

    ping = client.post(
        "/api/v1/devices/HH-PROTO-09/heartbeat?battery_pct=96&wifi_rssi=-48",
        headers=manager_headers,
    )
    assert ping.status_code == 200
    assert ping.json()["battery_pct"] == 96

    devices = client.get("/api/v1/devices/status", headers=manager_headers)
    assert devices.status_code == 200
    assert any(d["device_id"] == "HH-PROTO-09" for d in devices.json())

    removed = client.delete("/api/v1/devices/HH-PROTO-09", headers=manager_headers)
    assert removed.status_code == 200
    assert removed.json()["deleted"] is True
