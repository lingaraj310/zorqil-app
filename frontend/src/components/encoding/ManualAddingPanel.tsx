import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Nfc,
  PackageCheck,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Shirt,
  Sparkles,
  Tag,
  Zap,
} from "lucide-react";
import { endpoints } from "../../api/endpoints";
import { ApiRequestError } from "../../api/httpClient";
import { useLiveStream } from "../../context/LiveStreamContext";
import { useVoice } from "../../context/VoiceContext";
import type {
  HardwareScanRecord,
  HardwareStatus,
  ManualCapturedUid,
  ManualStoreResponse,
  ProductItem,
  ZoneSummary,
} from "../../types/inventra";
import { getApparelImage } from "../../utils/apparel";
import { formatInrWhole, formatShortDate } from "../../utils/format";
import { soundFx } from "../../utils/soundFx";

const CATEGORY_OPTIONS = ["Shirt", "Pant", "Dress", "Formal", "Jacket", "Kurti", "Other"];
const SIZE_OPTIONS = ["XS", "S", "M", "L", "XL", "XXL", "28", "30", "32", "34", "36", "Free Size"];
const COLOR_SUGGESTIONS = [
  "Sky Blue",
  "Pure White",
  "Navy",
  "Charcoal Black",
  "Olive Green",
  "Emerald Green",
  "Crimson Check",
  "Khaki",
  "Deep Indigo",
  "Heather Grey",
];

function defaultZoneForCategory(category: string): string {
  const c = category.toLowerCase();
  if (c.includes("pant") || c.includes("jean") || c.includes("trouser")) return "G2-PANTS";
  if (c.includes("dress") || c.includes("kurti")) return "F1-DRESSES";
  if (c.includes("formal") || c.includes("jacket") || c.includes("suit")) return "F1-FORMALS";
  return "G1-SHIRTS";
}

function uidByteLabel(uid: string): string | null {
  const compact = uid.replace(/[^0-9A-Za-z]/g, "");
  if (!compact || compact.length % 2 !== 0) return null;
  const bytes = compact.length / 2;
  return `${bytes}-byte UID (${compact.length} hex)`;
}

interface RecentManualItem {
  item_id: string;
  sku: string;
  barcode: string;
  epc: string;
  encoding_status: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  price: number;
  encoded_at?: string | null;
  created_at: string;
}

interface ManualAddingPanelProps {
  onStored?: () => void;
}

export const ManualAddingPanel: React.FC<ManualAddingPanelProps> = ({ onStored }) => {
  const { lastEvent, wsConnected } = useLiveStream();
  const { announceEvent, announceBackendError } = useVoice();

  const [hardware, setHardware] = useState<HardwareStatus | null>(null);
  const [zones, setZones] = useState<ZoneSummary[]>([]);
  const [catalog, setCatalog] = useState<ProductItem[]>([]);
  const [recentItems, setRecentItems] = useState<RecentManualItem[]>([]);

  // Captured UID state
  const [rfidUid, setRfidUid] = useState("");
  const [capturedMeta, setCapturedMeta] = useState<ManualCapturedUid | null>(null);
  const [capturePulse, setCapturePulse] = useState(false);
  const lastCaptureIdRef = useRef<string | null>(null);

  // Dress / Product form state
  const [selectedCatalogSku, setSelectedCatalogSku] = useState("");
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState("Dress");
  const [brand, setBrand] = useState("ZORQIL");
  const [size, setSize] = useState("M");
  const [color, setColor] = useState("Emerald Green");
  const [fabric, setFabric] = useState("100% Cotton");
  const [sellingPrice, setSellingPrice] = useState("1299");
  const [mrpPrice, setMrpPrice] = useState("1499");
  const [sku, setSku] = useState("");
  const [gtinBarcode, setGtinBarcode] = useState("");
  const [zoneId, setZoneId] = useState("F1-DRESSES");
  const [placementStatus, setPlacementStatus] = useState<"ON_FLOOR" | "IN_WAREHOUSE" | "ENCODED">("ON_FLOOR");

  // Submission & feedback state
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [storedResult, setStoredResult] = useState<ManualStoreResponse | null>(null);

  const loadContextData = useCallback(async () => {
    const [zn, cat, hist] = await Promise.all([
      endpoints.zones(true).catch(() => [] as ZoneSummary[]),
      endpoints.catalog().catch(() => [] as ProductItem[]),
      endpoints.stationHistory(12).catch(() => [] as RecentManualItem[]),
    ]);
    setZones(zn);
    setCatalog(cat);
    setRecentItems(hist);
  }, []);

  const applyCapturedUid = useCallback((cap: ManualCapturedUid) => {
    if (lastCaptureIdRef.current === cap.capture_id) {
      setCapturedMeta(cap);
      return;
    }
    lastCaptureIdRef.current = cap.capture_id;
    setCapturedMeta(cap);
    setRfidUid(cap.rfid_uid);
    setFormError(null);
    setStoredResult(null);
    setCapturePulse(true);
    soundFx.playRfidChirp(-42);
    window.setTimeout(() => setCapturePulse(false), 1200);
  }, []);

  // Activate backend Manual Adding listener on mount, deactivate on unmount
  useEffect(() => {
    void loadContextData();
    endpoints
      .encodingManualSession({ active: true })
      .then((res) => {
        announceEvent("ENCODING_MODE", { uid: "MODE" });
        if (res.latest_uid) {
          applyCapturedUid(res.latest_uid);
        }
      })
      .catch(() => {});

    return () => {
      void endpoints.encodingManualSession({ active: false }).catch(() => {});
    };
  }, [applyCapturedUid, loadContextData]);

  // Poll latest UID + hardware status (fast 1.2s when WS is offline, light 4s fallback when WS is live)
  useEffect(() => {
    const intervalMs = wsConnected ? 4000 : 1200;
    const timer = window.setInterval(() => {
      endpoints
        .encodingManualLatestUid()
        .then((res) => {
          setHardware(res.hardware);
          if (res.captured) {
            applyCapturedUid(res.captured);
          }
        })
        .catch(() => {});
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [applyCapturedUid, wsConnected]);

  // Instant WebSocket capture listener (supports both dedicated encoding-uid & hardware scan)
  useEffect(() => {
    if (!lastEvent) return;

    if (lastEvent.type === "RFID_HARDWARE_STATUS" && lastEvent.payload) {
      setHardware(lastEvent.payload as unknown as HardwareStatus);
    }

    if (lastEvent.type === "RFID_TAG_DELETED") {
      void loadContextData();
    }

    if (lastEvent.type === "RFID_ENCODING_UID_DETECTED" && lastEvent.payload) {
      applyCapturedUid(lastEvent.payload as unknown as ManualCapturedUid);
    }

    if (lastEvent.type === "RFID_SCAN_EVENT" && lastEvent.payload) {
      const scan = lastEvent.payload as unknown as HardwareScanRecord;
      if (!scan.device_id.includes("DEMO")) {
        applyCapturedUid({
          capture_id: scan.id,
          device_id: scan.device_id,
          rfid_uid: scan.rfid_uid,
          compact_uid: scan.compact_uid,
          uid_bytes: scan.uid_bytes || Math.floor(scan.compact_uid.length / 2),
          zone_id: scan.assigned_zone,
          detected_at: scan.scan_time,
          already_registered: scan.scan_status === "MATCHED",
          existing_sku: scan.scan_status === "MATCHED" ? scan.product_code : null,
          existing_item_id: scan.item_id ?? null,
          existing_product_name: scan.scan_status === "MATCHED" ? scan.product_name : null,
          existing_status: scan.tag_status ?? null,
        });
      }
    }
  }, [lastEvent, applyCapturedUid]);

  const handleSelectCatalogPreset = (skuValue: string) => {
    setSelectedCatalogSku(skuValue);
    if (!skuValue) {
      setSku("");
      setGtinBarcode("");
      return;
    }
    const prod = catalog.find((p) => p.sku === skuValue);
    if (!prod) return;
    setProductName(prod.name);
    setCategory(prod.category);
    setBrand(prod.brand);
    setSize(prod.size);
    setColor(prod.color);
    setFabric(prod.fabric || "100% Cotton");
    setSellingPrice(String(prod.selling_price));
    setMrpPrice(String(prod.mrp_price));
    setSku(prod.sku);
    setGtinBarcode(prod.gtin_barcode);
    setZoneId(prod.default_zone_id || defaultZoneForCategory(prod.category));
  };

  const handleClearUid = async () => {
    setRfidUid("");
    setCapturedMeta(null);
    setFormError(null);
    lastCaptureIdRef.current = null;
    await endpoints.encodingManualClearUid().catch(() => {});
  };

  const handleSimulateHardwareUid = async () => {
    const hexBytes = Array.from({ length: 4 }, () =>
      Math.floor(Math.random() * 256)
        .toString(16)
        .padStart(2, "0")
        .toUpperCase()
    ).join(" ");
    setFormError(null);
    try {
      const res = await endpoints.encodingCaptureUid({
        device_id: hardware?.device_id || "ESP32_TEAM6_001",
        rfid_uid: hexBytes,
        zone_id: zoneId,
      });
      applyCapturedUid(res);
    } catch (err) {
      announceBackendError();
      setFormError(err instanceof Error ? err.message : "Failed to simulate hardware UID.");
    }
  };

  const handleStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setStoredResult(null);

    const trimmedUid = rfidUid.trim();
    if (!trimmedUid) {
      setFormError("Present an RFID tag to the ESP32 reader first so the tag identifier code is populated.");
      return;
    }
    if (!productName.trim()) {
      setFormError("Please enter the dress / product name.");
      return;
    }
    const numericPrice = Number(sellingPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setFormError("Please enter a valid selling price greater than 0.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await endpoints.encodingManualStore({
        rfid_uid: trimmedUid,
        product_name: productName.trim(),
        category: category.trim() || "Dress",
        brand: brand.trim() || "ZORQIL",
        size: size.trim() || "M",
        color: color.trim() || "Navy",
        fabric: fabric.trim() || "100% Cotton",
        selling_price: numericPrice,
        mrp_price: Number(mrpPrice) > 0 ? Number(mrpPrice) : numericPrice,
        sku: sku.trim() || undefined,
        gtin_barcode: gtinBarcode.trim() || undefined,
        zone_id: zoneId,
        status: placementStatus,
        device_id: hardware?.device_id || "ESP32_TEAM6_001",
      });

      soundFx.playSweepChime();
      setStoredResult(res);
      setRfidUid("");
      setCapturedMeta(null);
      lastCaptureIdRef.current = null;
      await loadContextData();
      onStored?.();
    } catch (err) {
      if (!(err instanceof ApiRequestError) || err.status >= 500 || err.status === 0) {
        announceBackendError();
      }
      setFormError(err instanceof Error ? err.message : "Failed to store dress details with RFID tag.");
    } finally {
      setSubmitting(false);
    }
  };

  const isHardwareConnected = hardware?.esp32_status === "Connected";
  const previewImg = getApparelImage(sku || undefined, productName || category, category, color);
  const uidInfoLabel = uidByteLabel(rfidUid);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Hardware UID Listener Banner */}
      <div
        className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
          capturePulse
            ? "border-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/40"
            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                rfidUid
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                  : "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
              }`}
            >
              <Nfc className={`w-5 h-5 ${!rfidUid ? "animate-pulse" : ""}`} />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Manual Adding · Hardware Factory UID Registration
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                    isHardwareConnected
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isHardwareConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                    }`}
                  />
                  {isHardwareConnected ? `ESP32 Connected (${hardware?.device_id})` : "Waiting for ESP32 / Polling Active"}
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {wsConnected ? "WS Live" : "HTTP Poll"}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                1. Present an RFID card/tag on the ESP32 reader to auto-fill its unique factory UID (4, 7, or 10 bytes). 2. Enter the dress details below and click <strong>Store</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSimulateHardwareUid()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-100 transition"
              title="Simulate receiving a tag UID from the ESP32 reader"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Test UID Read</span>
            </button>
            <button
              type="button"
              onClick={() => void loadContextData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Success Banner */}
      {storedResult && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">
                {storedResult.message}
              </p>
              <p className="text-emerald-700 dark:text-emerald-300 font-mono">
                UID: <strong>{storedResult.rfid_uid}</strong> · SKU: <strong>{storedResult.sku}</strong> · Item: <strong>{storedResult.item_id}</strong> · Zone: <strong>{storedResult.assigned_zone}</strong>
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold self-start sm:self-center">
            Ready for Scanning
          </span>
        </div>
      )}

      {/* Error Banner */}
      {formError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 cols: UID Capture + Dress Details Registration Form */}
        <form
          onSubmit={handleStore}
          className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs space-y-5"
        >
          {/* Step 1: Hardware UID Slot */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-blue-600" />
                Tag Unique Identifier Code (Factory UID)
              </label>
              <div className="flex items-center gap-2">
                {uidInfoLabel && (
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-semibold border border-blue-200 dark:border-blue-800">
                    {uidInfoLabel}
                  </span>
                )}
                {rfidUid && (
                  <button
                    type="button"
                    onClick={() => void handleClearUid()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Clear UID
                  </button>
                )}
              </div>
            </div>

            <input
              type="text"
              required
              value={rfidUid}
              onChange={(e) => {
                setRfidUid(e.target.value.toUpperCase());
                setCapturedMeta(null);
              }}
              placeholder="Waiting for ESP32 tag read... (e.g. 53 AB FB C8 or 04 A1 B2 C3 D4 E5 F6)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm font-bold text-slate-900 dark:text-white tracking-wider focus:ring-2 focus:ring-blue-500"
            />

            {capturedMeta?.already_registered && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  This tag UID is already registered to <strong>{capturedMeta.existing_product_name}</strong> ({capturedMeta.existing_sku}). Scan a new unregistered tag.
                </span>
              </div>
            )}
          </div>

          {/* Optional Existing Product Prefill */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Shirt className="w-4 h-4 text-indigo-600" />
              Dress Details
            </span>
            <select
              value={selectedCatalogSku}
              onChange={(e) => handleSelectCatalogPreset(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 max-w-xs"
            >
              <option value="">Create New Dress Entry (Blank / Custom)</option>
              {catalog.map((p) => (
                <option key={p.sku} value={p.sku}>
                  Prefill: {p.name} ({p.size} · {p.color})
                </option>
              ))}
            </select>
          </div>

          {/* Step 2: Dress Attributes Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">
                Dress / Product Name *
              </label>
              <input
                type="text"
                required
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Emerald A-Line Midi Dress"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Category *</label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value;
                  setCategory(val);
                  if (!selectedCatalogSku) {
                    setZoneId(defaultZoneForCategory(val));
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Brand *</label>
              <input
                type="text"
                required
                list="zorqil-brand-list"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. ZORQIL"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white"
              />
              <datalist id="zorqil-brand-list">
                <option value="ZORQIL" />
                <option value="INVENTRA Essential" />
                <option value="INVENTRA Executive" />
                <option value="INVENTRA Coast" />
                <option value="INVENTRA Street" />
                <option value="INVENTRA Denim" />
              </datalist>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Size *</label>
              <input
                type="text"
                required
                list="zorqil-size-list"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="e.g. M / L / 32"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white"
              />
              <datalist id="zorqil-size-list">
                {SIZE_OPTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Color *</label>
              <input
                type="text"
                required
                list="zorqil-color-list"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g. Sky Blue / Pure White"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white"
              />
              <datalist id="zorqil-color-list">
                {COLOR_SUGGESTIONS.map((clr) => (
                  <option key={clr} value={clr} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Selling Price (₹) *</label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">MRP (₹)</label>
              <input
                type="number"
                min={1}
                step="0.01"
                value={mrpPrice}
                onChange={(e) => setMrpPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Fabric / Material</label>
              <input
                type="text"
                value={fabric}
                onChange={(e) => setFabric(e.target.value)}
                placeholder="e.g. 100% Cotton"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Store Zone</label>
              <select
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
              >
                {zones.length === 0 ? (
                  <>
                    <option value="G1-SHIRTS">G1-SHIRTS</option>
                    <option value="G2-PANTS">G2-PANTS</option>
                    <option value="F1-DRESSES">F1-DRESSES</option>
                    <option value="F1-FORMALS">F1-FORMALS</option>
                    <option value="G5-WAREHOUSE">G5-WAREHOUSE</option>
                  </>
                ) : (
                  zones.map((z) => (
                    <option key={z.zone_id} value={z.zone_id}>
                      {z.zone_id} · {z.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">
                SKU Code <span className="text-slate-400 font-normal">(auto if blank)</span>
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">
                Barcode / EAN <span className="text-slate-400 font-normal">(auto if blank)</span>
              </label>
              <input
                type="text"
                value={gtinBarcode}
                onChange={(e) => setGtinBarcode(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-slate-900 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Initial Tag Status</label>
              <div className="flex flex-wrap gap-2">
                {(["ON_FLOOR", "IN_WAREHOUSE", "ENCODED"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPlacementStatus(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      placementStatus === st
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {st === "ON_FLOOR"
                      ? "Sales Floor (ON_FLOOR)"
                      : st === "IN_WAREHOUSE"
                      ? "Warehouse (IN_WAREHOUSE)"
                      : "Encoded Only (ENCODED)"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              UID-only mode · Never modifies RFID card memory
            </span>
            <button
              type="submit"
              disabled={submitting || !rfidUid.trim() || Boolean(capturedMeta?.already_registered)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Storing...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Store Dress &amp; Link Tag</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right column: Live Card Preview & Recently Encoded Tags */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                Tag &amp; Dress Preview
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {zoneId}
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <img
                src={previewImg}
                alt={productName || category}
                className="w-16 h-16 rounded-xl object-cover object-top border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {productName || "Untitled Dress"}
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {brand || "ZORQIL"} · {category}
                </p>
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {size || "-"} · {color || "-"} · {Number(sellingPrice) > 0 ? formatInrWhole(Number(sellingPrice)) : "₹0"}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[11px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Tag UID:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                  {rfidUid || "Waiting for tap..."}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">SKU:</span>
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  {sku || "Auto-generated"}
                </span>
              </div>
            </div>
          </div>

          {/* Recently Stored Garments */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <PackageCheck className="w-4 h-4 text-emerald-600" />
                Recent Encoded Tags
              </h3>
              <span className="text-[10px] font-mono text-slate-400">{recentItems.length} shown</span>
            </div>

            {recentItems.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No encoded tags yet.</p>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {recentItems.map((it) => (
                  <div
                    key={it.item_id}
                    className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {it.product_name}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                        {it.price > 0 ? formatInrWhole(it.price) : "-"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {it.brand} · {it.size} · {it.color}
                      </span>
                      <span className="font-mono text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <Tag className="w-3 h-3" />
                        {it.epc}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                      <span>{it.sku}</span>
                      <span>{formatShortDate(it.encoded_at || it.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
