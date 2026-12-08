def test_in_store_return_and_auto_restock_on_arrival(client, manager_headers):
    # Pick a SOLD tag (or sell one first)
    tags_resp = client.get("/api/v1/rfid/tags?status=ON_FLOOR&zone_id=G1-SHIRTS", headers=manager_headers)
    epc = tags_resp.json()[0]["epc"]

    sale = client.post(
        "/api/v1/pos/checkout",
        headers=manager_headers,
        json={"epcs": [epc], "payment_method": "CASH", "customer_state": "Karnataka"},
    )
    assert sale.status_code == 200
    invoice_id = sale.json()["invoice_id"]

    # Log return -> enters RETURN_IN_TRANSIT (not yet on shelf)
    ret_resp = client.post(
        "/api/v1/returns",
        headers=manager_headers,
        json={"invoice_id": invoice_id, "epc": epc, "reason": "Size Exchange", "condition": "GOOD"},
    )
    assert ret_resp.status_code == 200
    ret = ret_resp.json()
    assert ret["status"] == "RETURN_IN_TRANSIT"

    tag_transit = client.get(f"/api/v1/rfid/tags?search={epc}", headers=manager_headers).json()[0]
    assert tag_transit["status"] == "RETURN_IN_TRANSIT"

    # Physical garment arrives back at store -> receive restocks back to ON_FLOOR in target zone
    rec_resp = client.post(
        f"/api/v1/returns/{ret['id']}/receive",
        headers=manager_headers,
        json={"target_zone_id": "G1-SHIRTS"},
    )
    assert rec_resp.status_code == 200
    assert rec_resp.json()["status"] == "RECEIVED_RESTOCKED"

    tag_restocked = client.get(f"/api/v1/rfid/tags?search={epc}", headers=manager_headers).json()[0]
    assert tag_restocked["status"] == "ON_FLOOR"
    assert tag_restocked["current_zone_id"] == "G1-SHIRTS"


def test_online_order_return_auto_restocks_inventory(client, manager_headers):
    sync = client.post(
        "/api/v1/online-orders/sync",
        headers=manager_headers,
        json={
            "external_order_id": "ECOM-PYTEST-501",
            "platform_name": "Shopify India",
            "customer_name": "Neha Verma",
            "customer_state": "Karnataka",
            "sku": "PANT-CHN-KHK-32",
            "quantity": 1,
            "is_simulated": False,
        },
    )
    assert sync.status_code == 200
    order = sync.json()
    order_id = order["id"]
    epc = order["epc"]
    assert epc is not None

    # Advance status -> DELIVERED -> RETURN_REQUESTED -> RETURN_RECEIVED_RESTOCKED
    for st in ("PACKED", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"):
        r = client.patch(
            f"/api/v1/online-orders/{order_id}/status",
            headers=manager_headers,
            json={"status": st},
        )
        assert r.status_code == 200

    restock = client.patch(
        f"/api/v1/online-orders/{order_id}/status",
        headers=manager_headers,
        json={"status": "RETURN_RECEIVED_RESTOCKED", "target_zone_id": "G2-PANTS"},
    )
    assert restock.status_code == 200
    assert restock.json()["status"] == "RETURN_RECEIVED_RESTOCKED"

    tag_now = client.get(f"/api/v1/rfid/tags?search={epc}", headers=manager_headers).json()[0]
    assert tag_now["status"] == "ON_FLOOR"
    assert tag_now["current_zone_id"] == "G2-PANTS"
