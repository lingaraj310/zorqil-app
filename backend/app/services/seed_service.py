from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.security import hash_password
from ..models.audit import InventoryMovement, StoreSetting
from ..models.orders import InStoreReturn, OnlineOrder
from ..models.product import Product
from ..models.rfid import Device, RfidObservation, RfidTag, ScanSession
from ..models.user import User
from ..models.zone import StoreZone
from ..schemas.pos import PosLineItemIn, PosTransactionIn
from .inventory_service import evaluate_stock_alerts
from .pos_service import record_pos_transaction


def ensure_prototype_hardware_seeds(db: Session) -> None:
    """Ensure ESP32-WROOM-32D hardware prototype device, ZONE-A, and prototype test products/tags exist."""
    now = datetime.now(timezone.utc)

    # 1. Device: ESP32_TEAM6_001 (ESP32-WROOM-32D + RC522 13.56 MHz)
    dev = db.get(Device, "ESP32_TEAM6_001")
    if not dev:
        db.add(
            Device(
                device_id="ESP32_TEAM6_001",
                name="ESP32-WROOM-32D RC522 Prototype",
                device_type="RC522_READER",
                hardware_model="ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
                firmware_version="v1.0.4-rc522-team6",
                status="ONLINE",
                battery_pct=100,
                wifi_rssi=-48,
                last_heartbeat_at=now,
            )
        )
    else:
        dev.status = "ONLINE"
        dev.last_heartbeat_at = now

    # 2. Store Zone: ZONE-A (for hardware integration and sample scans)
    zone_a = db.get(StoreZone, "ZONE-A")
    if not zone_a:
        db.add(
            StoreZone(
                zone_id="ZONE-A",
                name="Zone A - Apparel Display & Scan Station",
                floor_number=0,
                floor_label="Ground Floor",
                zone_type="apparel",
                capacity=50,
                pos_x=0.0,
                pos_y=0.0,
                pos_z=0.0,
                width=4.0,
                depth=4.0,
                color_hex="#0284c7",
            )
        )

    # 3. Prototype Products: TSHIRT001 and SHIRT002
    p1 = db.get(Product, "TSHIRT001")
    if not p1:
        db.add(
            Product(
                sku="TSHIRT001",
                gtin_barcode="8901234000202",
                name="Classic Cotton T-shirt",
                brand="INVENTRA Essential",
                category="Shirt",
                size="M",
                color="Heather Grey",
                fabric="100% Combed Cotton",
                cost_price=Decimal("280.00"),
                mrp_price=Decimal("699.00"),
                selling_price=Decimal("599.00"),
                hsn_code="61091000",
                gst_rate=Decimal("5.00"),
                low_stock_threshold=5,
                default_zone_id="G1-SHIRTS",
            )
        )

    p2 = db.get(Product, "SHIRT002")
    if not p2:
        db.add(
            Product(
                sku="SHIRT002",
                gtin_barcode="8901234000219",
                name="Classic Casual Shirt",
                brand="INVENTRA Casuals",
                category="Shirt",
                size="L",
                color="Sky Blue",
                fabric="Oxford Cotton",
                cost_price=Decimal("490.00"),
                mrp_price=Decimal("1199.00"),
                selling_price=Decimal("999.00"),
                hsn_code="62052000",
                gst_rate=Decimal("5.00"),
                low_stock_threshold=5,
                default_zone_id="G1-SHIRTS",
            )
        )

    db.flush()

    # 4. Clean up legacy hardcoded preset rows for 53 AB FB C8 if still bound to TSHIRT001
    for legacy_epc in ("53 AB FB C8", "53ABFBC8"):
        legacy_tag = db.get(RfidTag, legacy_epc)
        if legacy_tag and legacy_tag.sku == "TSHIRT001":
            db.delete(legacy_tag)

    # 5. Sample Prototype MIFARE Classic 1K Tags (both spaced and unspaced representations)
    prototype_tags = [
        ("81 1A E2 0C", "SHIRT002", "G1-SHIRTS"),
        ("811AE20C", "SHIRT002", "G1-SHIRTS"),
    ]
    for epc, sku, zone_id in prototype_tags:
        if not db.get(RfidTag, epc):
            db.add(
                RfidTag(
                    epc=epc,
                    sku=sku,
                    status="ON_FLOOR",
                    current_zone_id=zone_id,
                    last_rssi=None,
                    last_seen_at=now,
                    is_simulated=False,
                )
            )

    db.commit()


def seed_database(db: Session) -> None:
    """Idempotently seed users, 3D retail zones, 50 Shirts + 50 Pants + Warehouse & First Floor stock."""
    if db.scalar(select(User.id).limit(1)) is not None:
        ensure_prototype_hardware_seeds(db)
        return

    now = datetime.now(timezone.utc)

    # 1. Standard Username & Password Users (Primary: user / 123456)
    users = [
        User(
            username="user",
            full_name="Store Manager (Primary)",
            password_hash=hash_password("123456"),
            role="manager",
        ),
        User(
            username="staff",
            full_name="Floor Operations Staff",
            password_hash=hash_password("Staff@2026"),
            role="staff",
        ),
        User(
            username="cashier",
            full_name="POS Counter Cashier",
            password_hash=hash_password("Cashier@2026"),
            role="cashier",
        ),
    ]
    db.add_all(users)

    # 2. Store Settings (INR & Karnataka GSTIN defaults)
    db.add(StoreSetting(id=1))

    # 3. Hardware Devices (Day-2 Observability)
    db.add_all(
        [
            Device(
                device_id="esp32s3-handheld-01",
                name="Handheld UHF Scanner #1",
                device_type="HANDHELD_ESP32",
                hardware_model="CHAFON MU910-M + ESP32-S3-DevKitC-1",
                firmware_version="v1.0.0-esp-idf",
                status="STANDBY",
                battery_pct=92,
                wifi_rssi=-54,
                last_heartbeat_at=now - timedelta(minutes=2),
            ),
            Device(
                device_id="pos-counter-01",
                name="Billing Desk RFID Pad",
                device_type="POS_COUNTER",
                hardware_model="CHAFON CF-RU5102 (865-868 MHz USB)",
                firmware_version="USB-VCOM-2.1",
                status="ONLINE",
                battery_pct=None,
                wifi_rssi=None,
                last_heartbeat_at=now - timedelta(seconds=30),
            ),
        ]
    )

    # 4. Retail Store 3D Floor Plan Zones (Ground Floor + First Floor + Backroom)
    zones = [
        StoreZone(
            zone_id="G0-ENTRANCE",
            name="Main Entrance & Decompression Zone",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="entrance",
            capacity=10,
            pos_x=0.0,
            pos_y=0.0,
            pos_z=6.2,
            width=6.0,
            depth=2.6,
            color_hex="#64748b",
        ),
        StoreZone(
            zone_id="G1-SHIRTS",
            name="Shirts Power Wall & Center Racks",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="apparel",
            capacity=75,
            pos_x=3.8,
            pos_y=0.0,
            pos_z=1.0,
            width=5.4,
            depth=6.2,
            color_hex="#2563eb",
        ),
        StoreZone(
            zone_id="G2-PANTS",
            name="Pants & Denim Display Zone",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="apparel",
            capacity=75,
            pos_x=-3.8,
            pos_y=0.0,
            pos_z=1.0,
            width=5.4,
            depth=6.2,
            color_hex="#0891b2",
        ),
        StoreZone(
            zone_id="G3-POS",
            name="POS Billing & Cash Wrap Counter",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="pos",
            capacity=20,
            pos_x=-3.6,
            pos_y=0.0,
            pos_z=5.6,
            width=3.6,
            depth=2.4,
            color_hex="#7c3aed",
        ),
        StoreZone(
            zone_id="G4-FITTING",
            name="Fitting & Trial Rooms",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="fitting",
            capacity=15,
            pos_x=4.2,
            pos_y=0.0,
            pos_z=-4.2,
            width=4.2,
            depth=2.8,
            color_hex="#db2777",
        ),
        StoreZone(
            zone_id="G5-WAREHOUSE",
            name="Backroom Warehouse / Storage Room",
            floor_number=0,
            floor_label="Ground Floor",
            zone_type="warehouse",
            capacity=120,
            pos_x=-1.8,
            pos_y=0.0,
            pos_z=-5.2,
            width=7.2,
            depth=3.6,
            color_hex="#d97706",
        ),
        StoreZone(
            zone_id="F1-DRESSES",
            name="First Floor Formal & Dresses",
            floor_number=1,
            floor_label="First Floor",
            zone_type="apparel",
            capacity=60,
            pos_x=-2.2,
            pos_y=4.2,
            pos_z=0.6,
            width=7.4,
            depth=6.2,
            color_hex="#059669",
        ),
        StoreZone(
            zone_id="F2-DISPATCH",
            name="Online Order Packing & Dispatch Bay",
            floor_number=1,
            floor_label="First Floor",
            zone_type="dispatch",
            capacity=40,
            pos_x=4.0,
            pos_y=4.2,
            pos_z=0.6,
            width=4.2,
            depth=6.2,
            color_hex="#ea580c",
        ),
    ]
    db.add_all(zones)
    db.flush()

    # 5. Apparel SKUs (5 Shirts, 5 Pants, 2 Formal/Dresses with India HSN & GST rules)
    products = [
        Product(sku="SHIRT-OXF-BLU-M", gtin_barcode="8901234000011", name="Classic Oxford Shirt", brand="INVENTRA Essential", category="Shirt", size="M", color="Sky Blue", fabric="100% Combed Cotton", cost_price=Decimal("480.00"), mrp_price=Decimal("999.00"), selling_price=Decimal("899.00"), hsn_code="62052000", gst_rate=Decimal("5.00"), low_stock_threshold=4, default_zone_id="G1-SHIRTS"),
        Product(sku="SHIRT-OXF-WHT-L", gtin_barcode="8901234000028", name="Formal Crisp White Shirt", brand="INVENTRA Executive", category="Shirt", size="L", color="Pure White", fabric="Twill Cotton", cost_price=Decimal("560.00"), mrp_price=Decimal("1299.00"), selling_price=Decimal("1199.00"), hsn_code="62052000", gst_rate=Decimal("12.00"), low_stock_threshold=4, default_zone_id="G1-SHIRTS"),
        Product(sku="SHIRT-LIN-OLV-M", gtin_barcode="8901234000035", name="Linen Casual Resort Shirt", brand="INVENTRA Coast", category="Shirt", size="M", color="Olive Green", fabric="Cotton-Linen Blend", cost_price=Decimal("640.00"), mrp_price=Decimal("1499.00"), selling_price=Decimal("1349.00"), hsn_code="62059090", gst_rate=Decimal("12.00"), low_stock_threshold=3, default_zone_id="G1-SHIRTS"),
        Product(sku="SHIRT-CHK-RED-S", gtin_barcode="8901234000042", name="Tartan Check Flannel Shirt", brand="INVENTRA Street", category="Shirt", size="S", color="Crimson Check", fabric="Brushed Flannel", cost_price=Decimal("450.00"), mrp_price=Decimal("999.00"), selling_price=Decimal("949.00"), hsn_code="62052000", gst_rate=Decimal("5.00"), low_stock_threshold=3, default_zone_id="G1-SHIRTS"),
        Product(sku="SHIRT-POL-NVY-XL", gtin_barcode="8901234000059", name="Knitted Pique Polo Shirt", brand="INVENTRA Sport", category="Shirt", size="XL", color="Navy", fabric="Pique Knit Cotton", cost_price=Decimal("390.00"), mrp_price=Decimal("899.00"), selling_price=Decimal("799.00"), hsn_code="61051010", gst_rate=Decimal("5.00"), low_stock_threshold=4, default_zone_id="G1-SHIRTS"),
        Product(sku="PANT-DNM-IND-32", gtin_barcode="8901234000066", name="Slim Tapered Indigo Jeans", brand="INVENTRA Denim", category="Pant", size="32", color="Deep Indigo", fabric="Stretch Denim", cost_price=Decimal("720.00"), mrp_price=Decimal("1799.00"), selling_price=Decimal("1599.00"), hsn_code="62034200", gst_rate=Decimal("12.00"), low_stock_threshold=4, default_zone_id="G2-PANTS"),
        Product(sku="PANT-CHN-KHK-32", gtin_barcode="8901234000073", name="Stretch Chino Trousers", brand="INVENTRA Essential", category="Pant", size="32", color="Khaki", fabric="Cotton Elastane", cost_price=Decimal("540.00"), mrp_price=Decimal("1199.00"), selling_price=Decimal("999.00"), hsn_code="62034200", gst_rate=Decimal("5.00"), low_stock_threshold=4, default_zone_id="G2-PANTS"),
        Product(sku="PANT-FRM-BLK-34", gtin_barcode="8901234000080", name="Tailored Formal Trousers", brand="INVENTRA Executive", category="Pant", size="34", color="Charcoal Black", fabric="Poly-Viscose", cost_price=Decimal("680.00"), mrp_price=Decimal("1599.00"), selling_price=Decimal("1449.00"), hsn_code="62034300", gst_rate=Decimal("12.00"), low_stock_threshold=3, default_zone_id="G2-PANTS"),
        Product(sku="PANT-CRG-OLV-30", gtin_barcode="8901234000097", name="Utility Cargo Pants", brand="INVENTRA Street", category="Pant", size="30", color="Army Olive", fabric="Ripstop Cotton", cost_price=Decimal("610.00"), mrp_price=Decimal("1399.00"), selling_price=Decimal("1249.00"), hsn_code="62034200", gst_rate=Decimal("12.00"), low_stock_threshold=3, default_zone_id="G2-PANTS"),
        Product(sku="PANT-JOG-GRY-32", gtin_barcode="8901234000103", name="Athletic Knit Joggers", brand="INVENTRA Sport", category="Pant", size="32", color="Heather Grey", fabric="French Terry", cost_price=Decimal("430.00"), mrp_price=Decimal("999.00"), selling_price=Decimal("899.00"), hsn_code="61034200", gst_rate=Decimal("5.00"), low_stock_threshold=3, default_zone_id="G2-PANTS"),
        Product(sku="DRESS-MIDI-EMR-M", gtin_barcode="8901234000110", name="Emerald Pleated Midi Dress", brand="INVENTRA Studio", category="Dress", size="M", color="Emerald", fabric="Crepe Georgette", cost_price=Decimal("920.00"), mrp_price=Decimal("2299.00"), selling_price=Decimal("1999.00"), hsn_code="62044390", gst_rate=Decimal("12.00"), low_stock_threshold=3, default_zone_id="F1-DRESSES"),
        Product(sku="FORMAL-BLZ-NVY-L", gtin_barcode="8901234000127", name="Structured Formal Blazer", brand="INVENTRA Executive", category="Formal", size="L", color="Midnight Navy", fabric="Wool Blend", cost_price=Decimal("1450.00"), mrp_price=Decimal("3499.00"), selling_price=Decimal("2999.00"), hsn_code="62033300", gst_rate=Decimal("12.00"), low_stock_threshold=2, default_zone_id="F1-DRESSES"),
    ]
    db.add_all(products)
    db.flush()

    # 6. Seed Exact User Scenario: 50 Shirts (G1-SHIRTS) + 50 Pants (G2-PANTS)
    #    Plus 16 Warehouse Reserve items (G5-WAREHOUSE) and 8 First Floor items (F1-DRESSES)
    shirt_skus = [p.sku for p in products if p.category == "Shirt"]
    pant_skus = [p.sku for p in products if p.category == "Pant"]
    upper_skus = [p.sku for p in products if p.category in ("Dress", "Formal")]

    all_seeded_tags: list[RfidTag] = []
    epc_counter = 1

    def make_tag(sku: str, status: str, zone_id: str, rssi: int = -52) -> RfidTag:
        nonlocal epc_counter
        epc = f"E280117000000201{epc_counter:08X}"
        epc_counter += 1
        return RfidTag(
            epc=epc,
            sku=sku,
            status=status,
            current_zone_id=zone_id,
            last_rssi=rssi,
            last_seen_at=now - timedelta(minutes=15),
            encoded_at=now - timedelta(hours=4),
            is_simulated=False,
        )

    # 50 Shirts on Floor
    for i in range(50):
        all_seeded_tags.append(make_tag(shirt_skus[i % len(shirt_skus)], "ON_FLOOR", "G1-SHIRTS", -48 - (i % 12)))

    # 50 Pants on Floor
    for i in range(50):
        all_seeded_tags.append(make_tag(pant_skus[i % len(pant_skus)], "ON_FLOOR", "G2-PANTS", -50 - (i % 11)))

    # 16 Warehouse Reserve Units (8 Shirts + 8 Pants)
    for i in range(8):
        all_seeded_tags.append(make_tag(shirt_skus[i % len(shirt_skus)], "IN_WAREHOUSE", "G5-WAREHOUSE", -55))
        all_seeded_tags.append(make_tag(pant_skus[i % len(pant_skus)], "IN_WAREHOUSE", "G5-WAREHOUSE", -56))

    # 8 First Floor Formal/Dresses (note: only 2 blazers to also demonstrate low-stock alert realism!)
    for i in range(6):
        all_seeded_tags.append(make_tag(upper_skus[0], "ON_FLOOR", "F1-DRESSES", -53))
    for i in range(2):
        all_seeded_tags.append(make_tag(upper_skus[1], "ON_FLOOR", "F1-DRESSES", -54))

    db.add_all(all_seeded_tags)
    db.flush()

    # Record initial ENCODED movements & baseline scan session so Accuracy starts clean
    baseline_sess = ScanSession(
        session_id="sess_baseline_audit_01",
        device_id="esp32s3-handheld-01",
        zone_id="G1-SHIRTS",
        staff_username="staff",
        status="COMPLETED",
        raw_read_count=len(all_seeded_tags) * 2,
        unique_epc_count=len(all_seeded_tags),
        duplicate_read_count=len(all_seeded_tags),
        filtered_stray_count=0,
        is_simulated=False,
        started_at=now - timedelta(minutes=20),
        ended_at=now - timedelta(minutes=15),
    )
    db.add(baseline_sess)
    db.flush()

    for idx, t in enumerate(all_seeded_tags):
        db.add(
            InventoryMovement(
                epc=t.epc,
                sku=t.sku,
                event_type="ENCODED",
                from_status=None,
                to_status=t.status,
                from_zone_id=None,
                to_zone_id=t.current_zone_id,
                actor="user",
                reference_id="INITIAL-OPENING-STOCK",
                trace_id="seed-001",
                notes="Initial store EPC encoding & zone placement",
                is_simulated=False,
            )
        )
        # Leave 1 item unscanned in baseline to make Accuracy page realistically informative (~99.2%!)
        if idx < len(all_seeded_tags) - 1:
            db.add(
                RfidObservation(
                    session_id=baseline_sess.session_id,
                    device_id="esp32s3-handheld-01",
                    batch_id="seed-batch-001",
                    epc=t.epc,
                    zone_id=t.current_zone_id,
                    rssi_dbm=t.last_rssi or -52,
                    read_count=2,
                    matched_known_tag=True,
                    zone_mismatch=False,
                    stray_filtered=False,
                    is_simulated=False,
                    observed_at_utc=now - timedelta(minutes=15),
                )
            )
    db.flush()

    # 7. Create 2 realistic POS sales (1 Shirt + 1 Pant extra tags so floor retains 50+50 or add 2 historical tags!)
    hist_shirt = make_tag("SHIRT-OXF-BLU-M", "ON_FLOOR", "G1-SHIRTS", -49)
    hist_pant = make_tag("PANT-DNM-IND-32", "ON_FLOOR", "G2-PANTS", -50)
    hist_return_tag = make_tag("SHIRT-LIN-OLV-M", "SOLD", "G3-POS", -52)
    db.add_all([hist_shirt, hist_pant, hist_return_tag])
    db.flush()

    record_pos_transaction(
        db,
        PosTransactionIn(
            pos_vendor="Odoo POS (l10n_in)",
            invoice_id="INV-20261111-001",
            idempotency_key="SEED-INV-001",
            payment_method="UPI",
            customer_name="Rohan Verma",
            customer_state="Karnataka",
            line_items=[PosLineItemIn(epc=hist_shirt.epc), PosLineItemIn(epc=hist_pant.epc)],
            is_simulated=False,
        ),
        cashier_username="cashier",
        source_channel="EXTERNAL_POS_WEBHOOK",
    )

    # 8. Seed 1 In-Store Return currently RETURN_IN_TRANSIT (awaiting store arrival confirmation)
    hist_return_tag.status = "RETURN_IN_TRANSIT"
    db.add(
        InStoreReturn(
            return_ref="RET-20261111-001",
            invoice_id="INV-20261110-089",
            epc=hist_return_tag.epc,
            sku=hist_return_tag.sku,
            reason="Size exchange requested (M -> L)",
            condition="GOOD",
            refund_amount=Decimal("1349.00"),
            status="RETURN_IN_TRANSIT",
            is_simulated=False,
        )
    )

    # 9. Seed 2 External E-Commerce Synced Orders
    ecomm_tag1 = make_tag("DRESS-MIDI-EMR-M", "RESERVED_ONLINE", "F2-DISPATCH", -51)
    ecomm_tag2 = make_tag("PANT-CHN-KHK-32", "RETURN_IN_TRANSIT", "F2-DISPATCH", -51)
    db.add_all([ecomm_tag1, ecomm_tag2])
    db.flush()

    db.add_all(
        [
            OnlineOrder(
                external_order_id="SHOPIFY-IN-4821",
                platform_name="Shopify India",
                customer_name="Ananya Nair",
                customer_state="Maharashtra",
                sku="DRESS-MIDI-EMR-M",
                epc=ecomm_tag1.epc,
                quantity=1,
                total_amount=Decimal("1999.00"),
                status="PACKED",
                is_simulated=False,
            ),
            OnlineOrder(
                external_order_id="SHOPIFY-IN-4799",
                platform_name="Shopify India",
                customer_name="Vikram Rao",
                customer_state="Tamil Nadu",
                sku="PANT-CHN-KHK-32",
                epc=ecomm_tag2.epc,
                quantity=1,
                total_amount=Decimal("999.00"),
                status="RETURN_REQUESTED",
                is_simulated=False,
            ),
        ]
    )

    db.commit()
    ensure_prototype_hardware_seeds(db)
    evaluate_stock_alerts(db)

