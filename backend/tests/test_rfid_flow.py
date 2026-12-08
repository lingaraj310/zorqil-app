from app.core.config import settings


def test_seeded_overview_has_50_shirts_50_pants(client, manager_headers):
    resp = client.get("/api/v1/inventory/overview?include_simulated=false", headers=manager_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["category_breakdown"]["Shirt"]["on_floor"] + data["category_breakdown"]["Shirt"]["sold"] >= 50
    assert data["category_breakdown"]["Pant"]["on_floor"] + data["category_breakdown"]["Pant"]["sold"] >= 50


def test_rfid_encode_session_dedup_and_stray_filtering(client, manager_headers):
    # 1. Encode 2 fresh Shirt tags in G1-SHIRTS
    enc = client.post(
        "/api/v1/rfid/encode",
        headers=manager_headers,
        json={"sku": "SHIRT-OXF-BLU-M", "zone_id": "G1-SHIRTS", "status": "ON_FLOOR", "count": 2},
    )
    assert enc.status_code == 200
    epcs = [t["epc"] for t in enc.json()["tags"]]
    assert len(epcs) == 2

    # 2. Start scan session using hardware X-Device-Key
    dev_headers = {"X-Device-Key": settings.DEVICE_API_KEY}
    sess_resp = client.post(
        "/api/v1/rfid/scan-sessions",
        headers=dev_headers,
        json={"device_id": "esp32s3-handheld-01", "zone_id": "G1-SHIRTS", "is_simulated": False},
    )
    assert sess_resp.status_code == 200
    session_id = sess_resp.json()["session_id"]

    # 3. Post raw batch with duplicate reads + one weak stray read (-86 dBm)
    batch_resp = client.post(
        "/api/v1/rfid/observations",
        headers=dev_headers,
        json={
            "device_id": "esp32s3-handheld-01",
            "reader_model": "CHAFON-MU910-M",
            "session_id": session_id,
            "batch_id": "pytest-batch-001",
            "zone_id": "G1-SHIRTS",
            "source_mode": "HANDHELD_WIFI",
            "observations": [
                {"epc": epcs[0], "rssi_dbm": -48, "read_count": 3},
                {"epc": epcs[0], "rssi_dbm": -50, "read_count": 2},
                {"epc": epcs[1], "rssi_dbm": -86, "read_count": 1},  # stray filtered below -72 dBm
            ],
        },
    )
    assert batch_resp.status_code == 200, batch_resp.text
    summary = batch_resp.json()
    assert summary["session"]["raw_read_count"] == 6
    assert summary["session"]["unique_epc_count"] == 1
    assert summary["session"]["duplicate_read_count"] == 5
    assert summary["stray_filtered_count"] == 1

    # 4. Close scan session and verify reconciliation endpoint
    close_resp = client.post(f"/api/v1/rfid/scan-sessions/{session_id}/close", headers=dev_headers)
    assert close_resp.status_code == 200
    assert close_resp.json()["status"] == "COMPLETED"

    rec = client.get("/api/v1/inventory/reconciliation", headers=manager_headers)
    assert rec.status_code == 200
    assert rec.json()["overall_accuracy_pct"] > 0


def test_rfid_duplicate_custom_epc_rejected_and_observation_matched(client, manager_headers):
    dev_headers = {"X-Device-Key": settings.DEVICE_API_KEY}
    blank_epc = "E280117000000201CAFEBEEF"

    # 1. Handheld reads an unregistered blank hangtag
    obs_resp = client.post(
        "/api/v1/rfid/observations",
        headers=dev_headers,
        json={
            "device_id": "esp32s3-handheld-01",
            "reader_model": "CHAFON-MU910-M",
            "session_id": "commission-test-01",
            "batch_id": "pytest-blank-tap-001",
            "zone_id": "G5-WAREHOUSE",
            "source_mode": "PHYSICAL_HARDWARE",
            "observations": [{"epc": blank_epc, "rssi_dbm": -45, "read_count": 1}],
        },
    )
    assert obs_resp.status_code == 200
    assert obs_resp.json()["observations"][0]["matched_known_tag"] is False

    # 2. Bind that captured blank EPC to a dress SKU
    bind_resp = client.post(
        "/api/v1/rfid/encode",
        headers=manager_headers,
        json={
            "sku": "SHIRT-OXF-BLU-M",
            "zone_id": "G5-WAREHOUSE",
            "status": "IN_WAREHOUSE",
            "count": 1,
            "epc": blank_epc,
        },
    )
    assert bind_resp.status_code == 200
    assert bind_resp.json()["tags"][0]["epc"] == blank_epc

    # 3. Attempting to bind the exact same EPC again must fail with 409 conflict
    dup_resp = client.post(
        "/api/v1/rfid/encode",
        headers=manager_headers,
        json={
            "sku": "SHIRT-OXF-BLU-M",
            "zone_id": "G1-SHIRTS",
            "status": "ON_FLOOR",
            "count": 1,
            "epc": blank_epc,
        },
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json()["code"] == "EPC_ALREADY_REGISTERED"
