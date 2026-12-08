import io
import openpyxl

from app.services.epc_service import (
    BatchEpcGenerator,
    format_sgtin96_hex,
    format_test_epc_hex,
)


def _make_sample_xlsx(rows: list[list[object]]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([
        "Supplier_Name",
        "PO_Number",
        "Brand",
        "Product_Name",
        "Category",
        "SKU",
        "Barcode",
        "Size",
        "Colour",
        "MRP",
        "Purchase_Price",
        "Quantity",
    ])
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def test_batch_epc_generator_matches_scalar_helpers():
    used: set[str] = set()
    gen_sgtin = BatchEpcGenerator(used_epcs=used, scheme="SGTIN-96", company_prefix="8901234")
    base = gen_sgtin.prepare_row_base("8900000000012")
    epc1 = gen_sgtin.next_epc(base, 1)
    assert epc1 == format_sgtin96_hex("8901234", 12, 1)

    # Collision increments candidate serial smoothly
    epc2 = gen_sgtin.next_epc(base, 1)
    assert epc2 == format_sgtin96_hex("8901234", 12, 2)
    assert epc1 != epc2

    gen_test = BatchEpcGenerator(used_epcs=used, scheme="TEST-EPC", company_prefix="8901234")
    t_base = gen_test.prepare_row_base("8900000000012")
    t_epc = gen_test.next_epc(t_base, 7)
    assert t_epc == format_test_epc_hex("8900000000012", 7)


def test_encoding_preview_import_file_and_dataset_bulk(client):
    xlsx_bytes = _make_sample_xlsx([
        ["ABC Garments", "PO-TEST-100", "INVENTRA Essential", "Bulk Oxford Shirt", "Shirt", "BULK-SHIRT-001", "8909990000011", "M", "Blue", 1299, 600, 15],
        ["ABC Garments", "PO-TEST-100", "INVENTRA Essential", "Bulk Chino Pant", "Pant", "BULK-PANT-001", "8909990000028", "L", "Black", 1799, 850, 25],
    ])

    # 1. Preview file
    prev_resp = client.post(
        "/api/v1/encoding/preview-file",
        files={"file": ("bulk_test.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert prev_resp.status_code == 200, prev_resp.text
    prev = prev_resp.json()
    assert prev["overall_status"] == "PASSED"
    assert prev["total_rows"] == 2
    assert prev["total_physical_units"] == 40

    # 2. Direct /import-file
    imp_file_resp = client.post(
        "/api/v1/encoding/import-file",
        files={"file": ("bulk_test.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"epc_scheme": "SGTIN-96"},
    )
    assert imp_file_resp.status_code == 200, imp_file_resp.text
    imp_file = imp_file_resp.json()
    assert imp_file["total_products"] == 2
    assert imp_file["total_physical_items"] == 40
    assert imp_file["epcs_generated"] == 40

    # 3. Summary & Paginated items endpoints reflect bulk import
    sum_resp = client.get("/api/v1/encoding/summary")
    assert sum_resp.status_code == 200
    assert sum_resp.json()["total_physical_items"] >= 40

    items_resp = client.get("/api/v1/encoding/items?sku=BULK-SHIRT-001&page=1&page_size=50")
    assert items_resp.status_code == 200
    assert items_resp.json()["total"] == 15
    assert len({it["epc"] for it in items_resp.json()["items"]}) == 15

    # 4. Re-import via /import-dataset with existing SKUs appends unique items cleanly
    re_resp = client.post(
        "/api/v1/encoding/import-dataset",
        json={"epc_scheme": "SGTIN-96", "rows": prev["rows"]},
    )
    assert re_resp.status_code == 200, re_resp.text
    assert re_resp.json()["total_physical_items"] == 40

    items_after = client.get("/api/v1/encoding/items?sku=BULK-SHIRT-001&page=1&page_size=50")
    assert items_after.status_code == 200
    assert items_after.json()["total"] == 30
    assert len({it["epc"] for it in items_after.json()["items"]}) == 30

    # 5. Conflicting barcode for a different SKU returns clean 400 (no partial commit)
    conflict_resp = client.post(
        "/api/v1/encoding/import-dataset",
        json={
            "epc_scheme": "SGTIN-96",
            "rows": [{
                "supplier_name": "ABC Garments",
                "po_number": "PO-TEST-101",
                "brand": "INVENTRA Essential",
                "product_name": "Conflict Shirt",
                "category": "Shirt",
                "sku": "BULK-SHIRT-CONFLICT",
                "barcode": "8909990000011",
                "size": "S",
                "colour": "Red",
                "mrp": 999,
                "purchase_price": 450,
                "quantity": 2,
            }],
        },
    )
    assert conflict_resp.status_code == 400
    assert "conflicts with existing SKU" in conflict_resp.json()["detail"]


def test_barcode_capture_sends_encode_command_to_esp32(client):
    # 1. Lookup seeded catalog barcode (0 pre-expanded items -> prepare-garment allocates and queues ENCODE)
    lookup_resp = client.get("/api/v1/encoding/barcode-lookup?barcode=8901234000011")
    assert lookup_resp.status_code == 200, lookup_resp.text

    # 2. Allocate & queue ENCODE command (used for NEW_UNIT or USB station scan)
    prep_resp = client.post(
        "/api/v1/encoding/station/prepare-garment",
        json={"barcode": "8901234000011", "device_id": "ESP32_TEAM6_001"},
    )
    assert prep_resp.status_code == 200, prep_resp.text
    prep = prep_resp.json()
    assert prep["command_id"].startswith("cmd_enc_")
    item_id = prep["item_id"]

    # ESP32 polls /api/device/commands and receives the queued ENCODE command
    poll1 = client.get("/api/device/commands?device_id=ESP32_TEAM6_001")
    assert poll1.status_code == 200
    poll1_data = poll1.json()
    assert poll1_data["has_command"] is True
    assert poll1_data["command"]["command_id"] == prep["command_id"]
    assert poll1_data["command"]["command_type"] == "ENCODE"
    assert poll1_data["command"]["product_code"] == item_id

    # 3. Clicking "Send Encode Cmd to ESP32 (ITEM...)" calls /station/retry-garment and queues ENCODE
    retry_resp = client.post(
        "/api/v1/encoding/station/retry-garment",
        json={"item_id": item_id, "device_id": "ESP32_TEAM6_001"},
    )
    assert retry_resp.status_code == 200, retry_resp.text
    retry = retry_resp.json()
    assert retry["command_id"].startswith("cmd_retry_")

    poll2 = client.get("/api/device/commands?device_id=ESP32_TEAM6_001")
    assert poll2.status_code == 200
    poll2_data = poll2.json()
    assert poll2_data["has_command"] is True
    assert poll2_data["command"]["command_id"] == retry["command_id"]
    assert poll2_data["command"]["command_type"] == "ENCODE"
    assert poll2_data["command"]["product_code"] == item_id
