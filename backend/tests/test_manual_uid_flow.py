from fastapi.testclient import TestClient


def test_manual_uid_capture_store_and_scan_4_7_10_bytes(client: TestClient):
    """Verify UID-only capture (4/7/10 bytes), dress registration, duplicate prevention, and scan lookup."""
    test_cases = [
        {
            "raw_uid": "a1b2c3d4",
            "expected_spaced": "A1 B2 C3 D4",
            "expected_compact": "A1B2C3D4",
            "expected_bytes": 4,
            "name": "Emerald A-Line Midi Dress",
            "category": "Dress",
            "brand": "ZORQIL",
            "size": "M",
            "color": "Emerald Green",
            "price": 1599.0,
            "via_scan_event": False,
        },
        {
            "raw_uid": "04 11 22 33 44 55 66",
            "expected_spaced": "04 11 22 33 44 55 66",
            "expected_compact": "04112233445566",
            "expected_bytes": 7,
            "name": "Oxford Sky Blue Shirt",
            "category": "Shirt",
            "brand": "ZORQIL",
            "size": "L",
            "color": "Sky Blue",
            "price": 1199.0,
            "via_scan_event": True,
        },
        {
            "raw_uid": "01:02:03:04:05:06:07:08:09:0A",
            "expected_spaced": "01 02 03 04 05 06 07 08 09 0A",
            "expected_compact": "0102030405060708090A",
            "expected_bytes": 10,
            "name": "Tailored Charcoal Trousers",
            "category": "Pant",
            "brand": "ZORQIL Executive",
            "size": "32",
            "color": "Charcoal Black",
            "price": 1799.0,
            "via_scan_event": False,
        },
    ]

    # Activate Manual Adding listener
    sess_res = client.post("/api/v1/encoding/manual/session", json={"active": True})
    assert sess_res.status_code == 200
    assert sess_res.json()["active"] is True

    for case in test_cases:
        # 1. Hardware sends UID (either via /api/rfid/encoding-uid or /api/rfid/scan event_type="encoding_uid")
        if case["via_scan_event"]:
            cap_res = client.post(
                "/api/rfid/scan",
                json={
                    "device_id": "ESP32_TEAM6_001",
                    "rfid_uid": case["raw_uid"],
                    "event_type": "encoding_uid",
                },
            )
        else:
            cap_res = client.post(
                "/api/rfid/encoding-uid",
                json={"device_id": "ESP32_TEAM6_001", "rfid_uid": case["raw_uid"]},
            )
        assert cap_res.status_code == 200, cap_res.text
        cap_json = cap_res.json()
        assert cap_json["rfid_uid"] == case["expected_spaced"]
        assert cap_json["compact_uid"] == case["expected_compact"]
        assert cap_json["uid_bytes"] == case["expected_bytes"]
        assert cap_json["already_registered"] is False

        # Polling endpoint sees latest UID
        poll_res = client.get("/api/v1/encoding/manual/latest-uid")
        assert poll_res.status_code == 200
        assert poll_res.json()["captured"]["compact_uid"] == case["expected_compact"]

        # 2. User fills dress details & clicks Store
        store_res = client.post(
            "/api/v1/encoding/manual/store",
            json={
                "rfid_uid": case["expected_spaced"],
                "product_name": case["name"],
                "category": case["category"],
                "brand": case["brand"],
                "size": case["size"],
                "color": case["color"],
                "selling_price": case["price"],
            },
        )
        assert store_res.status_code == 200, store_res.text
        stored = store_res.json()
        assert stored["status"] == "stored"
        assert stored["rfid_uid"] == case["expected_spaced"]
        assert stored["compact_uid"] == case["expected_compact"]
        assert stored["product_name"] == case["name"]
        assert stored["sku"]
        assert stored["gtin_barcode"]

        # 3. Duplicate registration for the same UID is rejected with 409
        dup_res = client.post(
            "/api/v1/encoding/manual/store",
            json={
                "rfid_uid": case["raw_uid"],
                "product_name": "Duplicate Attempt",
                "category": "Dress",
                "brand": "ZORQIL",
                "size": "S",
                "color": "Red",
                "selling_price": 999.0,
            },
        )
        assert dup_res.status_code == 409

        # 4. Deactivate manual mode, then scan tag on Inventory Scanning -> returns complete dress details
        client.post("/api/v1/encoding/manual/session", json={"active": False})
        scan_res = client.post(
            "/api/rfid/scan",
            json={
                "device_id": "ESP32_TEAM6_001",
                "rfid_uid": case["raw_uid"],
                "event_type": "inventory_scan",
                "zone_id": "ZONE-A",
            },
        )
        assert scan_res.status_code == 200, scan_res.text
        scan_json = scan_res.json()
        assert scan_json["scan_status"] == "MATCHED"
        assert scan_json["rfid_uid"] == case["expected_spaced"]
        assert scan_json["compact_uid"] == case["expected_compact"]
        assert scan_json["uid_bytes"] == case["expected_bytes"]
        assert scan_json["product_name"] == case["name"]
        assert scan_json["brand"] == case["brand"]
        assert scan_json["category"] == case["category"]
        assert scan_json["size"] == case["size"]
        assert scan_json["color"] == case["color"]
        assert scan_json["price"] == case["price"]
        assert scan_json["sku"] == stored["sku"]
        assert scan_json["gtin_barcode"] == stored["gtin_barcode"]

        # Re-enable manual mode for next iteration
        client.post("/api/v1/encoding/manual/session", json={"active": True})

    client.post("/api/v1/encoding/manual/session", json={"active": False})


def test_hardware_delete_tag_details_flow(client: TestClient, manager_headers: dict[str, str]):
    """Verify delete_lookup, /api/rfid/delete-tag unlink, catalog cleanup, and re-registration."""
    raw_uid = "04 99 88 77 66 55 44"
    store_res = client.post(
        "/api/v1/encoding/manual/store",
        json={
            "rfid_uid": raw_uid,
            "product_name": "Delete Test Floral Dress",
            "category": "Dress",
            "brand": "ZORQIL",
            "size": "S",
            "color": "Emerald Green",
            "selling_price": 1399.0,
        },
    )
    assert store_res.status_code == 200, store_res.text
    stored_sku = store_res.json()["sku"]

    cat_before = client.get("/api/v1/inventory/catalog", headers=manager_headers)
    assert cat_before.status_code == 200
    assert any(p["sku"] == stored_sku for p in cat_before.json())

    # Lookup in delete mode returns MATCHED without creating an inventory scan entry
    lookup_res = client.post(
        "/api/rfid/scan",
        json={
            "device_id": "ESP32_TEAM6_001",
            "rfid_uid": raw_uid,
            "event_type": "delete_lookup",
        },
    )
    assert lookup_res.status_code == 200, lookup_res.text
    assert lookup_res.json()["scan_status"] == "MATCHED"
    assert lookup_res.json()["product_name"] == "Delete Test Floral Dress"

    # Delete tag details -> unlinks tag and deletes orphaned manual product from catalog
    del_res = client.post(
        "/api/rfid/delete-tag",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": raw_uid},
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["status"] == "deleted"
    assert del_res.json()["product_deleted"] is True

    cat_after = client.get("/api/v1/inventory/catalog", headers=manager_headers)
    assert cat_after.status_code == 200
    assert all(p["sku"] != stored_sku for p in cat_after.json())

    # Deleting again returns not_found
    del_again = client.post(
        "/api/rfid/delete-tag",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": raw_uid},
    )
    assert del_again.status_code == 200
    assert del_again.json()["status"] == "not_found"

    # Subsequent scan returns UNKNOWN_TAG
    scan_after = client.post(
        "/api/rfid/scan",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": raw_uid, "event_type": "inventory_scan"},
    )
    assert scan_after.status_code == 200
    assert scan_after.json()["scan_status"] == "UNKNOWN_TAG"


def test_hardware_delete_tag_preserves_shared_sku(client: TestClient, manager_headers: dict[str, str]):
    """Deleting one tag of a shared SKU must unlink only that tag and keep the SKU + sibling items."""
    shared_sku = "SHARED-DEL-TEST-001"
    imp_resp = client.post(
        "/api/v1/encoding/import-dataset",
        headers=manager_headers,
        json={
            "epc_scheme": "SGTIN-96",
            "rows": [
                {
                    "supplier_name": "ZORQIL Studio",
                    "po_number": "PO-SHARED-1",
                    "brand": "ZORQIL",
                    "product_name": "Shared Linen Tunic",
                    "category": "Shirt",
                    "sku": shared_sku,
                    "barcode": "8907770000123",
                    "size": "M",
                    "colour": "Ivory",
                    "mrp": 1499,
                    "purchase_price": 750,
                    "quantity": 2,
                }
            ],
        },
    )
    assert imp_resp.status_code == 200, imp_resp.text

    items_resp = client.get(f"/api/v1/encoding/items?sku={shared_sku}&page=1&page_size=10", headers=manager_headers)
    assert items_resp.status_code == 200
    epcs = [it["epc"] for it in items_resp.json()["items"]]
    assert len(epcs) == 2

    del_res = client.post(
        "/api/rfid/delete-tag",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": epcs[0]},
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["status"] == "deleted"
    assert del_res.json()["product_deleted"] is False

    # Shared SKU still remains in catalog and second EPC remains intact
    cat_after = client.get("/api/v1/inventory/catalog", headers=manager_headers)
    assert cat_after.status_code == 200
    assert any(p["sku"] == shared_sku for p in cat_after.json())
    items_after = client.get(f"/api/v1/encoding/items?sku={shared_sku}&page=1&page_size=10", headers=manager_headers)
    assert items_after.status_code == 200
    assert items_after.json()["total"] == 1
    assert items_after.json()["items"][0]["epc"] == epcs[1]


def test_uid_53abfbc8_is_unregistered_and_usable_as_new(client: TestClient):
    """UID 53 AB FB C8 must not fall back to legacy TSHIRT001 and must register cleanly as a new tag."""
    uid = "53 AB FB C8"
    scan_res = client.post(
        "/api/rfid/scan",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": uid, "event_type": "inventory_scan"},
    )
    assert scan_res.status_code == 200, scan_res.text
    assert scan_res.json()["scan_status"] == "UNKNOWN_TAG"
    assert scan_res.json()["sku"] == "UNKNOWN"

    enc_res = client.post(
        "/api/rfid/encoding-uid",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": uid, "zone_id": "ZONE-A"},
    )
    assert enc_res.status_code == 200, enc_res.text
    assert enc_res.json()["already_registered"] is False

    store_res = client.post(
        "/api/v1/encoding/manual/store",
        json={
            "rfid_uid": uid,
            "product_name": "Royal Satin Evening Gown",
            "category": "Dress",
            "brand": "ZORQIL",
            "size": "M",
            "color": "Sapphire",
            "selling_price": 2499.0,
        },
    )
    assert store_res.status_code == 200, store_res.text
    stored_sku = store_res.json()["sku"]
    assert stored_sku != "TSHIRT001"

    matched = client.post(
        "/api/rfid/scan",
        json={"device_id": "ESP32_TEAM6_001", "rfid_uid": uid, "event_type": "inventory_scan"},
    )
    assert matched.status_code == 200
    assert matched.json()["scan_status"] == "MATCHED"
    assert matched.json()["sku"] == stored_sku
    assert matched.json()["product_name"] == "Royal Satin Evening Gown"
