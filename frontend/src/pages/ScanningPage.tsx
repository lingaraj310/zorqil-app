import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Cpu,
  Eye,
  Filter,
  Layers,
  MapPin,
  Nfc,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Shirt,
  Square,
  Tag,
  Trash2,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { DataTable } from "../components/common/DataTable";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import { useVoice } from "../context/VoiceContext";
import type {
  HardwareScanRecord,
  HardwareStatus,
  HardwareSummary,
  ZoneSummary,
} from "../types/inventra";
import { formatInrWhole, formatShortDate } from "../utils/format";
import { getApparelImage } from "../utils/apparel";

// Web Audio API helper for realistic RFID antenna chirp
const playRfidBeep = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1760, ctx.currentTime); // Crisp A6 tone
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // Ignore environments where audio playback is restricted
  }
};

export const ScanningPage: React.FC = () => {
  const { eventTick, lastEvent, wsConnected } = useLiveStream();
  const { announceEvent, announceBackendError } = useVoice();

  // Hardware Reader Status Panel State
  const [hardware, setHardware] = useState<HardwareStatus | null>(null);
  const [hwLoading, setHwLoading] = useState(false);

  // Scanning Controls State
  const [selectedStore, setSelectedStore] = useState("INVENTRA Apparel Retail #108");
  const [selectedZone, setSelectedZone] = useState("ZONE-A");
  const [isScanning, setIsScanning] = useState(false);
  const [zones, setZones] = useState<ZoneSummary[]>([]);

  // Live Scans & Summary Cards
  const [scans, setScans] = useState<HardwareScanRecord[]>([]);
  const [summary, setSummary] = useState<HardwareSummary>({
    total_scan_events: 0,
    unique_products_detected: 0,
    unique_rfid_tags_detected: 0,
    duplicate_reads: 0,
    unknown_rfid_tags: 0,
  });
  const [latestScanId, setLatestScanId] = useState<string | null>(null);
  const [detailScan, setDetailScan] = useState<HardwareScanRecord | null>(null);
  const [autoOpenDialog, setAutoOpenDialog] = useState(false);

  // Scan History Filters
  const [filterDate, setFilterDate] = useState("");
  const [filterZone, setFilterZone] = useState("ALL");
  const [filterProduct, setFilterProduct] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [activeTab, setActiveTab] = useState<"live" | "history">("live");

  // Demo / Simulation Mode State
  const [demoMode, setDemoMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Load initial data and summary
  const loadData = useCallback(async () => {
    try {
      setHwLoading(true);
      const [hw, zn, hist] = await Promise.all([
        endpoints.hardwareStatus().catch(() => null),
        endpoints.zones(true),
        endpoints.hardwareHistory({
          date: filterDate || undefined,
          zone: filterZone !== "ALL" ? filterZone : undefined,
          product: filterProduct || undefined,
          status: filterStatus !== "ALL" ? filterStatus : undefined,
        }).catch(() => null),
      ]);

      if (hw) setHardware(hw);
      setZones(zn);
      if (hist) {
        setScans(hist.scans);
        setSummary(hist.summary);
        if (hist.scans.length > 0) {
          setLatestScanId((prev) => prev || hist.scans[0].id);
        }
      }
    } catch (err) {
      console.error("Failed to load scanner data:", err);
    } finally {
      setHwLoading(false);
    }
  }, [filterDate, filterZone, filterProduct, filterStatus]);

  useEffect(() => {
    void loadData();
  }, [loadData, eventTick]);

  // Periodic hardware status refresh every 6s so heartbeat staleness updates accurately
  useEffect(() => {
    const timer = setInterval(() => {
      endpoints
        .hardwareStatus()
        .then((hw) => {
          setHardware(hw);
          if (hw.current_mode === "SCANNING") setIsScanning(true);
        })
        .catch(() => {});
    }, 6000);
    return () => clearInterval(timer);
  }, []);

  // Close product detail dialog on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && detailScan) {
        setDetailScan(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailScan]);

  // Reactive WebSocket event handler
  useEffect(() => {
    if (!lastEvent) return;

    if (lastEvent.type === "RFID_SCAN_EVENT" && lastEvent.payload) {
      const record = lastEvent.payload as unknown as HardwareScanRecord;
      setLatestScanId(record.id);

      const isPhysicalHardwareRead = !record.device_id.includes("DEMO");
      if (isScanning || isPhysicalHardwareRead || hardware?.current_mode === "SCANNING") {
        if (isPhysicalHardwareRead) playRfidBeep();
        setScans((prev) => [record, ...prev.filter((s) => s.id !== record.id)]);
        if (autoOpenDialog) {
          setDetailScan(record);
        }
        void endpoints.hardwareSummary().then(setSummary).catch(() => {});
      }
    } else if (lastEvent.type === "RFID_SCAN_CLEARED" && lastEvent.payload) {
      setScans([]);
      setSummary(lastEvent.payload as unknown as HardwareSummary);
      setLatestScanId(null);
      setDetailScan(null);
    } else if (lastEvent.type === "RFID_TAG_DELETED" && lastEvent.payload) {
      const deletedUid = String((lastEvent.payload as { compact_uid?: string }).compact_uid || "");
      if (deletedUid) {
        setScans((prev) => prev.filter((s) => s.compact_uid !== deletedUid));
        setDetailScan((prev) => (prev?.compact_uid === deletedUid ? null : prev));
      }
      void endpoints.hardwareSummary().then(setSummary).catch(() => {});
    } else if (lastEvent.type === "RFID_HARDWARE_STATUS" && lastEvent.payload) {
      const hw = lastEvent.payload as unknown as HardwareStatus;
      setHardware(hw);
      if (hw.current_mode === "SCANNING") setIsScanning(true);
    }
  }, [lastEvent, isScanning, hardware?.current_mode, autoOpenDialog]);

  // Controls Handlers
  const handleStartScanning = async () => {
    setIsScanning(true);
    announceEvent("INVENTORY_MODE", { uid: "MODE" });
    try {
      await endpoints.deviceEnqueueCommand({
        device_id: hardware?.device_id || "ESP32_TEAM6_001",
        command_type: "START_SCAN",
        zone_id: selectedZone,
      });
      setNotice(`START_SCAN queued for ${hardware?.device_id || "ESP32_TEAM6_001"} in zone ${selectedZone}.`);
    } catch {
      setNotice(`Scanning enabled locally for zone ${selectedZone} (ESP32 queue offline).`);
    }
  };

  const handleStopScanning = async () => {
    setIsScanning(false);
    try {
      await endpoints.deviceEnqueueCommand({
        device_id: hardware?.device_id || "ESP32_TEAM6_001",
        command_type: "STOP_SCAN",
        zone_id: selectedZone,
      });
      setNotice(`STOP_SCAN queued for ${hardware?.device_id || "ESP32_TEAM6_001"} in zone ${selectedZone}.`);
    } catch {
      setNotice(`Scanning stopped for zone ${selectedZone}.`);
    }
  };

  const handleClearResults = async () => {
    try {
      await endpoints.hardwareClearHistory();
      setScans([]);
      setLatestScanId(null);
      setNotice("Active scan session cleared.");
    } catch (err) {
      console.error("Failed to clear scan history:", err);
    }
  };

  // Demo Trigger: simulates reading a garment from the authentic encoding dataset
  const handleSimulateScan = async () => {
    try {
      playRfidBeep();
      const res = await endpoints.hardwareSimulateScan({
        randomGarment: true,
        zoneId: selectedZone,
      });
      setLatestScanId(res.id);
      setScans((prev) => [res, ...prev.filter((s) => s.id !== res.id)]);
      const sum = await endpoints.hardwareSummary();
      setSummary(sum);
    } catch (err) {
      announceBackendError();
      console.error("Simulated scan failed:", err);
    }
  };

  const activeScan = useMemo(() => {
    if (scans.length === 0) return null;
    if (latestScanId) {
      const found = scans.find((s) => s.id === latestScanId);
      if (found) return found;
    }
    return scans[0];
  }, [scans, latestScanId]);

  const isConnected = hardware?.esp32_status === "Connected";

  // Filtered scans for History table
  const filteredHistoryScans = useMemo(() => {
    return scans.filter((s) => {
      const matchDate = !filterDate || s.scan_time.startsWith(filterDate);
      const matchZone = filterZone === "ALL" || s.assigned_zone.toUpperCase() === filterZone.toUpperCase();
      const matchStatus = filterStatus === "ALL" || s.scan_status.toUpperCase() === filterStatus.toUpperCase();
      const pTerm = filterProduct.toLowerCase().trim();
      const matchProd =
        !pTerm ||
        s.product_code.toLowerCase().includes(pTerm) ||
        s.product_name.toLowerCase().includes(pTerm) ||
        s.rfid_uid.toLowerCase().includes(pTerm);
      return matchDate && matchZone && matchStatus && matchProd;
    });
  }, [scans, filterDate, filterZone, filterStatus, filterProduct]);

  return (
    <div className="space-y-5">
      {/* ========================================================================= */}
      {/* 1. TOP COMMAND BAR: TITLE + LOCATION/ZONE PICKER + WORKFLOW CONTROLS     */}
      {/* ========================================================================= */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Page Title & Status Badge */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Inventory Scanning
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                  isConnected
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    : demoMode
                    ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isConnected ? "bg-emerald-500 animate-pulse" : demoMode ? "bg-amber-500" : "bg-slate-400"
                  }`}
                />
                {isConnected ? "Hardware Connected" : demoMode ? "Demo Mode Active" : "Hardware Standby"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Real-time RFID apparel verification via RC522 13.56 MHz desktop scanner.
            </p>
          </div>

          {/* Right: Operational Controls (Store, Zone, Start/Stop, Actions) */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Store Location */}
            <select
              value={selectedStore}
              onChange={(e) => setSelectedStore(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500"
              title="Store Location"
            >
              <option value="INVENTRA Apparel Retail #108">Store #108 (Indiranagar)</option>
              <option value="INVENTRA Reserve Warehouse #02">Warehouse #02</option>
            </select>

            {/* Inventory Zone */}
            <select
              value={selectedZone}
              onChange={(e) => setSelectedZone(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500 font-mono"
              title="Inventory Zone"
            >
              <option value="ZONE-A">ZONE-A · Display Floor</option>
              {zones.map((z) => (
                <option key={z.zone_id} value={z.zone_id}>
                  {z.zone_id} · {z.name}
                </option>
              ))}
            </select>

            {/* Start / Stop Scanning */}
            {isScanning ? (
              <button
                type="button"
                onClick={handleStopScanning}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-semibold text-xs transition-all shadow-xs"
                title="Stop RFID Scanning"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Scanning</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartScanning}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold text-xs transition-all shadow-xs"
                title="Start RFID Scanning"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Scanning</span>
              </button>
            )}

            {/* Clear Results */}
            <button
              type="button"
              onClick={handleClearResults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-300 font-medium text-xs transition"
              title="Clear active scan session results"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
              <span>Clear</span>
            </button>

            {/* Demo Mode Toggle */}
            <button
              type="button"
              onClick={() => setDemoMode((d) => !d)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                demoMode
                  ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 font-semibold"
                  : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50"
              }`}
              title="Toggle demo simulation mode"
            >
              <Cpu className="w-3.5 h-3.5 text-amber-500" />
              <span>{demoMode ? "Exit Demo" : "Demo Mode"}</span>
            </button>

            {/* Quick Simulate Scan button (Active in Demo Mode) */}
            {demoMode && (
              <button
                type="button"
                onClick={handleSimulateScan}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-medium text-xs transition shadow-xs"
                title="Simulate tag read from encoding dataset"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Simulate Scan</span>
              </button>
            )}

            {/* Refresh */}
            <button
              type="button"
              onClick={loadData}
              disabled={hwLoading}
              className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 transition"
              title="Refresh Scanner Data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${hwLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Standby Hardware Notice Banner */}
      {!isConnected && !demoMode && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Hardware reader is in standby. Enable demo mode to test scan events without physical hardware.</span>
          </div>
          <button
            type="button"
            onClick={() => setDemoMode(true)}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-medium text-xs shrink-0 transition"
          >
            Enable Demo
          </button>
        </div>
      )}

      {/* Notice Alert */}
      {notice && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/40 px-4 py-2 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-medium">
            <Volume2 className="w-3.5 h-3.5 text-blue-600" />
            {notice}
          </span>
          <button onClick={() => setNotice(null)} className="text-blue-500 hover:text-blue-700 ml-2">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ESP32 Hardware Status Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500" : hardware?.esp32_status === "Standby" ? "bg-amber-500" : "bg-rose-500"}`} />
            <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
              ESP32 Reader Status
            </h3>
            <span className="px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {hardware?.device_id || "ESP32_TEAM6_001"}
            </span>
          </div>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Stream: <strong className={wsConnected || hardware ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600"}>{wsConnected ? "WebSocket Connected" : hardware ? "HTTP Polling" : "Offline"}</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
            <span className="text-[10px] text-slate-400 block">Wi-Fi Status</span>
            <span className={`font-semibold ${hardware?.wifi_status === "Connected" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
              {hardware?.wifi_status || "Disconnected"}{hardware?.wifi_rssi_dbm != null ? ` (${hardware.wifi_rssi_dbm} dBm)` : ""}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
            <span className="text-[10px] text-slate-400 block">ESP32 IP Address</span>
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{hardware?.ip_address || "Not Assigned"}</span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
            <span className="text-[10px] text-slate-400 block">Last Heartbeat</span>
            <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
              {hardware?.last_communication_at ? `${new Date(hardware.last_communication_at).toLocaleTimeString()} (${hardware.last_communication_seconds_ago}s)` : "Never"}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
            <span className="text-[10px] text-slate-400 block">Reader / Mode</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{hardware?.rfid_reader_status || "Not Detected"} · {hardware?.current_mode || "IDLE"}</span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
            <span className="text-[10px] text-slate-400 block">Encoding / Scan Status</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{hardware?.encoding_status || "IDLE"} / {hardware?.scan_status || "Waiting"}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span>
            Last Scanned UID: <strong className="font-mono text-slate-900 dark:text-slate-100">{hardware?.last_rfid_uid || "—"}</strong>
          </span>
          <span>
            Last Item ID / SKU: <strong className="font-mono text-blue-600 dark:text-blue-400">{hardware?.last_item_id || hardware?.last_product_code || "—"}</strong>
          </span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. COMPACT SUMMARY KPI METRICS BAR                                        */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {/* Card 1: Unique Products */}
        <div className="p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Unique Products</span>
            <Shirt className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summary.unique_products_detected}
          </p>
        </div>

        {/* Card 2: Total Scans */}
        <div className="p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Scans</span>
            <Zap className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summary.total_scan_events}
          </p>
        </div>

        {/* Card 3: Unique Tags */}
        <div className="p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Unique Tags</span>
            <Tag className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summary.unique_rfid_tags_detected}
          </p>
        </div>

        {/* Card 4: Duplicate Reads */}
        <div className="p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Duplicate Reads</span>
            <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <p className="text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {summary.duplicate_reads}
          </p>
        </div>

        {/* Card 5: Unregistered Tags */}
        <div className="p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Unregistered Tags</span>
            <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <p className="text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {summary.unknown_rfid_tags}
          </p>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2B. LIVE SCANNED DRESS DETAILS SPOTLIGHT CARD                            */}
      {/* ========================================================================= */}
      {activeScan && (
        <div
          className={`rounded-2xl border overflow-hidden shadow-xs transition-colors ${
            activeScan.scan_status === "MATCHED"
              ? "border-blue-200/90 dark:border-blue-800/70 bg-white dark:bg-slate-900"
              : "border-rose-200 dark:border-rose-800/70 bg-rose-50/40 dark:bg-rose-950/20"
          }`}
        >
          {/* Spotlight Card Porcelain Header Strip */}
          <div className="px-4 sm:px-5 py-2.5 bg-[#fbfcfe] dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                Scanned Dress Details
              </span>
              {activeScan.scan_status === "MATCHED" ? (
                <StatusBadge
                  status="HEALTHY"
                  label={activeScan.is_duplicate ? `IDENTIFIED · READ #${activeScan.read_count}` : "IDENTIFIED"}
                />
              ) : (
                <StatusBadge status="CRITICAL" label="UNREGISTERED TAG" />
              )}
              {activeScan.tag_status && activeScan.scan_status === "MATCHED" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                  {activeScan.tag_status}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoOpenDialog((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  autoOpenDialog
                    ? "bg-blue-50 border-blue-300 text-blue-700"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50"
                }`}
                title="Automatically pop open the product dialog when a hardware scan arrives"
              >
                <span>{autoOpenDialog ? "Auto-Popup: On" : "Auto-Popup: Off"}</span>
              </button>

              <button
                type="button"
                onClick={() => setDetailScan(activeScan)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-2xs transition"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>View Product</span>
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex flex-col sm:flex-row items-start gap-4 min-w-0 flex-1">
              {activeScan.scan_status === "MATCHED" ? (
                <button
                  type="button"
                  onClick={() => setDetailScan(activeScan)}
                  className="group relative shrink-0 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-2xs"
                  title="Open product detail dialog"
                >
                  <img
                    src={getApparelImage(
                      activeScan.sku || activeScan.product_code,
                      activeScan.product_name,
                      activeScan.category,
                      activeScan.color
                    )}
                    alt={activeScan.product_name}
                    className="w-24 h-24 sm:w-28 sm:h-28 object-cover object-top transition-transform duration-300 group-hover:scale-105"
                  />
                </button>
              ) : (
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="w-9 h-9" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate font-display">
                    {activeScan.product_name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    SKU: <strong className="text-blue-600 dark:text-blue-400">{activeScan.product_code}</strong>
                    {" · "}UID: <strong className="text-slate-800 dark:text-slate-200">{activeScan.rfid_uid}</strong>
                    {activeScan.gtin_barcode ? ` · Barcode: ${activeScan.gtin_barcode}` : ""}
                  </p>
                </div>

                {activeScan.scan_status === "MATCHED" ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Brand</span>
                      <span className="font-semibold text-slate-900 dark:text-white truncate block">{activeScan.brand}</span>
                    </div>
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Category</span>
                      <span className="font-semibold text-slate-900 dark:text-white truncate block">{activeScan.category}</span>
                    </div>
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Size</span>
                      <span className="font-semibold text-slate-900 dark:text-white block">{activeScan.size}</span>
                    </div>
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Color</span>
                      <span className="font-semibold text-slate-900 dark:text-white truncate block">{activeScan.color}</span>
                    </div>
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Fabric</span>
                      <span className="font-semibold text-slate-900 dark:text-white truncate block">
                        {activeScan.fabric && activeScan.fabric !== "-" ? activeScan.fabric : "100% Cotton"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-[#fbfcfe] dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Zone</span>
                      <span className="font-mono font-semibold text-blue-700 dark:text-blue-400 truncate block">{activeScan.assigned_zone}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    This factory UID is not yet linked to a dress. Open <strong>RFID Encoding → Manual Adding</strong> to register it.
                  </p>
                )}
              </div>
            </div>

            {activeScan.scan_status === "MATCHED" && (
              <div className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/70 px-5 py-3.5 flex lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0 min-w-[160px]">
                <div className="lg:text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 block">
                    Selling Price
                  </span>
                  <div className="flex items-baseline gap-2 lg:justify-end">
                    <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                      {activeScan.price > 0 ? formatInrWhole(activeScan.price) : "-"}
                    </span>
                    {activeScan.mrp && activeScan.mrp > activeScan.price && (
                      <span className="text-xs text-slate-400 line-through tabular-nums">
                        {formatInrWhole(activeScan.mrp)}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {formatShortDate(activeScan.scan_time)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. FULL-WIDTH LIVE RFID SCAN STREAM & SCAN HISTORY TABLE                 */}
      {/* ========================================================================= */}
      <div className="space-y-4">
        {/* Stream Tab Switcher & Status Pill */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex items-center gap-5">
            <button
              onClick={() => setActiveTab("live")}
              className={`text-xs sm:text-sm font-bold pb-2 relative transition ${
                activeTab === "live"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              Live RFID Stream ({scans.length})
              {activeTab === "live" && (
                <span className="absolute bottom-[-9px] left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveTab("history")}
              className={`text-xs sm:text-sm font-bold pb-2 relative transition ${
                activeTab === "history"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              Search & Filter Scan History
              {activeTab === "history" && (
                <span className="absolute bottom-[-9px] left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
              )}
            </button>
          </div>

          <span className="text-[11px] font-mono">
            {isScanning ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                FEED LIVE · {selectedZone}
              </span>
            ) : (
              <span className="text-slate-400 font-medium">READY TO SCAN</span>
            )}
          </span>
        </div>

        {/* TAB A: Live RFID Scan Stream */}
        {activeTab === "live" && (
          <div className="space-y-4">
            {scans.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 p-12 text-center space-y-4">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center">
                  <Nfc className="w-6 h-6 animate-pulse" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Ready to Capture Serialized Garments
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Hold a physical RFID tag near the RC522 reader antenna, or click Simulate Scan in the top bar to test live detections.
                  </p>
                </div>

                {demoMode && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={handleSimulateScan}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs shadow-xs transition"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Simulate Garment Scan
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-4">RFID / EPC Identifier</th>
                        <th className="py-2.5 px-4">Product Code</th>
                        <th className="py-2.5 px-4">Garment Details</th>
                        <th className="py-2.5 px-4">Size / Color</th>
                        <th className="py-2.5 px-4 text-right">Price</th>
                        <th className="py-2.5 px-4">Zone</th>
                        <th className="py-2.5 px-4">Timestamp</th>
                        <th className="py-2.5 px-4 text-center">Status</th>
                        <th className="py-2.5 px-4 text-right">View</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {scans.map((r) => {
                        const isLatest = r.id === latestScanId;
                        return (
                          <tr
                            key={r.id}
                            onClick={() => {
                              setLatestScanId(r.id);
                              setDetailScan(r);
                            }}
                            className={`cursor-pointer transition-colors ${
                              isLatest
                                ? "bg-blue-50/70 dark:bg-blue-950/30 font-medium"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            }`}
                          >
                            <td className="py-2.5 px-4 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              <span className="flex items-center gap-1.5">
                                {isLatest && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />}
                                {r.rfid_uid}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                              {r.product_code}
                            </td>
                            <td className="py-2.5 px-4 text-slate-900 dark:text-white font-medium max-w-[260px] truncate">
                              <span>{r.product_name}</span>
                              {r.brand && r.brand !== "-" && (
                                <span className="block text-[10px] text-slate-400">{r.brand}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {r.size} · {r.color}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold text-slate-900 dark:text-white tabular-nums">
                              {r.price > 0 ? formatInrWhole(r.price) : "-"}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {r.assigned_zone}
                            </td>
                            <td className="py-2.5 px-4 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                              {formatShortDate(r.scan_time)}
                            </td>
                            <td className="py-2.5 px-4 text-center whitespace-nowrap">
                              {r.scan_status === "MATCHED" ? (
                                <StatusBadge status="HEALTHY" label={r.is_duplicate ? "DUP READ" : "MATCHED"} />
                              ) : r.scan_status === "UNKNOWN_TAG" ? (
                                <StatusBadge status="CRITICAL" label="UNKNOWN TAG" />
                              ) : (
                                <StatusBadge status="WARNING" label="DUPLICATE" />
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLatestScanId(r.id);
                                  setDetailScan(r);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/80 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] transition"
                              >
                                <Eye className="w-3 h-3" />
                                View
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB B: Filterable Scan History */}
        {activeTab === "history" && (
          <div className="space-y-4">
            {/* Filter Bar */}
            <div className="p-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Product / SKU / UID
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search..."
                    value={filterProduct}
                    onChange={(e) => setFilterProduct(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Zone</label>
                <select
                  value={filterZone}
                  onChange={(e) => setFilterZone(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="ALL">All Zones</option>
                  <option value="ZONE-A">ZONE-A</option>
                  {zones.map((z) => (
                    <option key={z.zone_id} value={z.zone_id}>
                      {z.zone_id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="MATCHED">Matched</option>
                  <option value="UNKNOWN_TAG">Unknown Tag</option>
                  <option value="DUPLICATE">Duplicate</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Date</label>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* History Data Table */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Showing {filteredHistoryScans.length} of {scans.length} historical scans
                </span>
                {(filterProduct || filterZone !== "ALL" || filterStatus !== "ALL" || filterDate) && (
                  <button
                    onClick={() => {
                      setFilterProduct("");
                      setFilterZone("ALL");
                      setFilterStatus("ALL");
                      setFilterDate("");
                    }}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Reset Filters
                  </button>
                )}
              </div>

              <DataTable
                rows={filteredHistoryScans}
                rowKey={(r, i) => `${r.id}-${i}`}
                columns={[
                  {
                    key: "uid",
                    header: "RFID UID",
                    render: (r) => (
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {r.rfid_uid}
                      </span>
                    ),
                  },
                  {
                    key: "code",
                    header: "Product Code",
                    render: (r) => (
                      <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                        {r.product_code}
                      </span>
                    ),
                  },
                  {
                    key: "name",
                    header: "Product Name",
                    render: (r) => <span className="text-xs font-medium">{r.product_name}</span>,
                  },
                  {
                    key: "zone",
                    header: "Zone",
                    render: (r) => <span className="font-mono text-xs">{r.assigned_zone}</span>,
                  },
                  {
                    key: "time",
                    header: "Scan Time",
                    render: (r) => (
                      <span className="text-xs text-slate-500 font-mono">
                        {formatShortDate(r.scan_time)}
                      </span>
                    ),
                  },
                  {
                    key: "result",
                    header: "Scan Result",
                    render: (r) => (
                      <div className="flex items-center gap-1.5">
                        {r.scan_status === "MATCHED" ? (
                          <StatusBadge status="HEALTHY" label={r.is_duplicate ? "DUP READ" : "MATCHED"} />
                        ) : (
                          <StatusBadge status="CRITICAL" label="UNKNOWN" />
                        )}
                      </div>
                    ),
                  },
                  {
                    key: "view",
                    header: "Details",
                    render: (r) => (
                      <button
                        type="button"
                        onClick={() => {
                          setLatestScanId(r.id);
                          setDetailScan(r);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/80 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] transition"
                      >
                        <Eye className="w-3 h-3" />
                        View
                      </button>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 4. PRODUCT DETAILS DIALOGUE BOX (MODAL)                                   */}
      {/* ========================================================================= */}
      {detailScan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          onClick={() => setDetailScan(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="scanned-product-dialog-title"
            className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden animate-in fade-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Dialog Header */}
            <div className="px-5 py-4 bg-[#fbfcfe] dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                  <Shirt className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="scanned-product-dialog-title"
                    className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate font-display"
                  >
                    Scanned Product Details
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {detailScan.device_id} · {formatShortDate(detailScan.scan_time)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailScan(null)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white transition"
                aria-label="Close product dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Dialog Body */}
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row gap-5 items-start">
                {detailScan.scan_status === "MATCHED" ? (
                  <img
                    src={getApparelImage(
                      detailScan.sku || detailScan.product_code,
                      detailScan.product_name,
                      detailScan.category,
                      detailScan.color
                    )}
                    alt={detailScan.product_name}
                    className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-cover object-top border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0 shadow-xs"
                  />
                ) : (
                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0 text-rose-600">
                    <AlertCircle className="w-10 h-10" />
                  </div>
                )}

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {detailScan.scan_status === "MATCHED" ? (
                      <StatusBadge
                        status="HEALTHY"
                        label={detailScan.is_duplicate ? `IDENTIFIED · READ #${detailScan.read_count}` : "IDENTIFIED"}
                      />
                    ) : (
                      <StatusBadge status="CRITICAL" label="UNREGISTERED TAG" />
                    )}
                    {detailScan.tag_status && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        {detailScan.tag_status}
                      </span>
                    )}
                    {detailScan.uid_bytes && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 text-slate-600">
                        {detailScan.uid_bytes}-byte UID
                      </span>
                    )}
                  </div>

                  <h4 className="text-xl font-bold text-slate-900 dark:text-white font-display">
                    {detailScan.product_name}
                  </h4>

                  {detailScan.scan_status === "MATCHED" ? (
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="text-2xl font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
                        {detailScan.price > 0 ? formatInrWhole(detailScan.price) : "-"}
                      </span>
                      {detailScan.mrp && detailScan.mrp > detailScan.price && (
                        <span className="text-xs text-slate-400 line-through tabular-nums">
                          MRP {formatInrWhole(detailScan.mrp)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-rose-700">
                      This RFID tag UID is not currently registered to any product. Use <strong>RFID Encoding → Manual Adding</strong> to associate it with dress details.
                    </p>
                  )}
                </div>
              </div>

              {/* Structured Attribute Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Tag Factory UID</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white break-all">{detailScan.rfid_uid}</span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">SKU / Code</span>
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400 break-all">{detailScan.product_code}</span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Barcode / EAN</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{detailScan.gtin_barcode || "-"}</span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Brand</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{detailScan.brand}</span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Category</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{detailScan.category}</span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Size &amp; Color</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {detailScan.size} · {detailScan.color}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Fabric</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {detailScan.fabric && detailScan.fabric !== "-" ? detailScan.fabric : "-"}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Assigned Zone</span>
                  <span className="font-mono font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    {detailScan.assigned_zone}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#fbfcfe] dark:bg-slate-800/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Item ID / Reads</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {detailScan.item_id || "-"} · {detailScan.read_count} read{detailScan.read_count === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            </div>

            {/* Dialog Footer */}
            <div className="px-5 py-3.5 bg-[#fbfcfe] dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono text-slate-400">
                {detailScan.hardware_model} · {detailScan.tag_type}
              </span>
              <button
                type="button"
                onClick={() => setDetailScan(null)}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
