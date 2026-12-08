import hashlib
import hmac
import json

from app.core.config import settings


def _sign_webhook(payload: dict) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return hmac.new(settings.POS_WEBHOOK_SECRET.encode("utf-8"), raw, hashlib.sha256).hexdigest()


def test_interactive_pos_checkout_and_gst(client, cashier_headers):
    # Encode an item specifically for POS checkout
    # Manager/staff encodes tag; check with cashier checkout
    tags_resp = client.get("/api/v1/rfid/tags?status=ON_FLOOR&zone_id=G1-SHIRTS", headers=cashier_headers)
    assert tags_resp.status_code == 200
    epc_to_sell = tags_resp.json()[0]["epc"]

    checkout = client.post(
        "/api/v1/pos/checkout",
        headers=cashier_headers,
        json={
            "epcs": [epc_to_sell],
            "payment_method": "UPI",
            "customer_name": "Aarav Sharma",
            "customer_state": "Karnataka",
            "is_simulated": False,
        },
    )
    assert checkout.status_code == 200
    tx = checkout.json()
    assert float(tx["total_amount"]) > 0
    # Intra-state Karnataka -> CGST + SGST > 0, IGST == 0
    assert float(tx["cgst_amount"]) > 0
    assert float(tx["sgst_amount"]) > 0
    assert float(tx["igst_amount"]) == 0.0

    # Verify EPC status became SOLD
    tag_check = client.get(f"/api/v1/rfid/tags?search={epc_to_sell}", headers=cashier_headers)
    assert tag_check.json()[0]["status"] == "SOLD"


def test_external_pos_webhook_hmac_and_idempotency(client, manager_headers):
    tags_resp = client.get("/api/v1/rfid/tags?status=ON_FLOOR&zone_id=G2-PANTS", headers=manager_headers)
    pant_tag = tags_resp.json()[0]

    payload = {
        "pos_vendor": "RETAIL_POS_V1",
        "invoice_id": "INV-PYTEST-9001",
        "idempotency_key": "idem-pytest-9001",
        "event_type": "SALE_COMPLETED",
        "payment_method": "CARD",
        "customer_name": "Interstate Buyer",
        "customer_state": "Maharashtra",
        "line_items": [{"epc": pant_tag["epc"], "sku": pant_tag["sku"], "quantity": 1}],
        "is_simulated": False,
    }
    raw_body = json.dumps(payload).encode("utf-8")
    sig = hmac.new(settings.POS_WEBHOOK_SECRET.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()

    first = client.post(
        "/api/v1/pos/transactions",
        content=raw_body,
        headers={"Content-Type": "application/json", "X-POS-Signature": sig},
    )
    assert first.status_code == 200, first.text
    assert first.json()["idempotent_replay"] is False
    # Interstate Maharashtra -> IGST > 0
    assert float(first.json()["transaction"]["igst_amount"]) > 0

    # Replay same idempotency key must not duplicate invoice or double-deduct stock
    second = client.post(
        "/api/v1/pos/transactions",
        content=raw_body,
        headers={"Content-Type": "application/json", "X-POS-Signature": sig},
    )
    assert second.status_code == 200
    assert second.json()["idempotent_replay"] is True
