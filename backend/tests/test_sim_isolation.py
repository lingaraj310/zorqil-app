from app.core.config import settings


def test_simulation_isolation_purge_and_production_guard(client, manager_headers):
    # Run simulated sweep, POS sale, and online order
    s_sweep = client.post(
        "/api/v1/sim/handheld-sweep",
        headers=manager_headers,
        json={"zone_id": "G1-SHIRTS", "tag_count": 5, "include_stray_noise": True},
    )
    assert s_sweep.status_code == 200

    s_pos = client.post(
        "/api/v1/sim/pos-sale",
        headers=manager_headers,
        json={"count": 1, "payment_method": "CARD"},
    )
    assert s_pos.status_code == 200
    sim_invoice_id = s_pos.json()["invoice_id"]

    s_order = client.post("/api/v1/sim/online-order", headers=manager_headers)
    assert s_order.status_code == 200

    # Tax report excludes simulated sales by default
    rpt_real = client.get(
        "/api/v1/reports/preview?report_type=gst_sales&include_simulated=false",
        headers=manager_headers,
    )
    assert rpt_real.status_code == 200
    invoice_ids = [row["invoice_id"] for row in rpt_real.json()["rows"]]
    assert sim_invoice_id not in invoice_ids

    # XLSX government report export returns valid Excel zip magic bytes (PK)
    xlsx = client.get("/api/v1/reports/export/xlsx?include_simulated=false", headers=manager_headers)
    assert xlsx.status_code == 200
    assert xlsx.content[:2] == b"PK"

    # GSTR-1 JSON export returns valid GSTN structure
    gstr1 = client.get("/api/v1/reports/export/gstr1-json?include_simulated=false", headers=manager_headers)
    assert gstr1.status_code == 200
    g_data = gstr1.json()
    assert g_data["version"] == "GST3.1"
    assert "b2cs" in g_data and "data" in g_data["hsn"]

    # Purge wipes simulated transactions and orders while keeping real stock
    purge = client.post("/api/v1/sim/purge", headers=manager_headers)
    assert purge.status_code == 200
    assert purge.json()["purged_pos_transactions"] >= 1

    # Production mode strictly disables /api/v1/sim/* endpoints
    prev_mode = settings.ENV_MODE
    try:
        settings.ENV_MODE = "production"
        blocked = client.post(
            "/api/v1/sim/handheld-sweep",
            headers=manager_headers,
            json={"zone_id": "G1-SHIRTS", "tag_count": 3, "include_stray_noise": False},
        )
        assert blocked.status_code == 403
        assert blocked.json()["code"] == "SIMULATOR_DISABLED_IN_PRODUCTION"
    finally:
        settings.ENV_MODE = prev_mode
