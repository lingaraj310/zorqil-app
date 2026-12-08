import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Barcode,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  ExternalLink,
  HelpCircle,
  History,
  Layers,
  Nfc,
  Package,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Scan,
  ScanBarcode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  Tag,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { useAuth } from "../context/AuthContext";
import { useLiveStream } from "../context/LiveStreamContext";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import type { HardwareStatus, ProductItem } from "../types/inventra";
import { formatInrWhole } from "../utils/format";

export type EncodingStage =
  | "WAITING_FOR_BARCODE"
  | "LOOKING_UP_PRODUCT"
  | "GARMENT_ID_ALLOCATED"
  | "WAITING_FOR_RFID_TAG"
  | "TAG_DETECTED"
  | "WRITING_DATA"
  | "VERIFYING_DATA"
  | "ENCODING_SUCCESSFUL"
  | "ENCODING_FAILED";

interface ActiveGarmentSession {
  barcode: string;
  item_id: string;
  command_id: string;
  product: ProductItem;
  rfid_uid?: string;
  compact_uid?: string;
  target_zone?: string;
  allocated_at: string;
  encoded_at?: string;
  error_message?: string;
}

interface EncodedHistoryItem {
  item_id: string;
  sku: string;
  barcode: string;
  epc: string;
  encoding_status: string;
  serial_number: number;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  price: number;
  encoded_at?: string | null;
  created_at: string;
}

interface BarcodeEncodingStationPageProps {
  onNavigate?: (page: string) => void;
  embedded?: boolean;
  onSwitchToBulk?: () => void;
}

export const BarcodeEncodingStationPage: React.FC<BarcodeEncodingStationPageProps> = ({
  onNavigate,
  embedded = false,
  onSwitchToBulk,
}) => {
  const { user } = useAuth();
  const { wsConnected, lastEvent } = useLiveStream();

  // Operating State
  const [stage, setStage] = useState<EncodingStage>("WAITING_FOR_BARCODE");
  const [manualBarcode, setManualBarcode] = useState<string>("");
  const [manualSubmitting, setManualSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeGarment, setActiveGarment] = useState<ActiveGarmentSession | null>(null);

  // Audio chimes
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);

  // Hardware Status
  const [hwStatus, setHwStatus] = useState<HardwareStatus | null>(null);
  const [loadingHw, setLoadingHw] = useState<boolean>(false);

  // Session Batch Counters
  const [sessionBatch, setSessionBatch] = useState<{
    totalScanned: number;
    successCount: number;
    failedCount: number;
  }>({
    totalScanned: 0,
    successCount: 0,
    failedCount: 0,
  });

  // History Log
  const [historyItems, setHistoryItems] = useState<EncodedHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const processedCommandIdsRef = useRef<Set<string>>(new Set());

  // Time display
  const [currentTime, setCurrentTime] = useState<string>(new Date().toLocaleTimeString());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Web Audio Chime generator
  const playSound = useCallback((type: "success" | "error" | "scan") => {
    if (!audioEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      if (type === "scan") {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.08);
      } else if (type === "success") {
        // High 2-tone pleasant chord
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.06);
          gain.gain.setValueAtTime(0.12, ctx.currentTime + idx * 0.06);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.06 + 0.25);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + idx * 0.06);
          osc.stop(ctx.currentTime + idx * 0.06 + 0.25);
        });
      } else {
        // Low buzz error tone
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(180, ctx.currentTime);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch {
      // AudioContext policy suppression fallback
    }
  }, [audioEnabled]);

  // Load hardware status & station history
  const loadHardwareStatus = useCallback(() => {
    setLoadingHw(true);
    endpoints
      .hardwareStatus()
      .then((res: HardwareStatus) => {
        setHwStatus(res);
      })
      .catch(() => {})
      .finally(() => setLoadingHw(false));
  }, []);

  const loadStationHistory = useCallback(() => {
    setLoadingHistory(true);
    endpoints
      .stationHistory(20)
      .then((res) => {
        setHistoryItems(res as EncodedHistoryItem[]);
      })
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  }, []);

  useEffect(() => {
    loadHardwareStatus();
    loadStationHistory();
    const hwTimer = setInterval(loadHardwareStatus, 6000);
    return () => clearInterval(hwTimer);
  }, [loadHardwareStatus, loadStationHistory]);

  // HTTP Polling fallback while awaiting hardware command completion (protects against missed WebSocket events)
  useEffect(() => {
    const waitingForHardware =
      stage === "WAITING_FOR_RFID_TAG" ||
      stage === "TAG_DETECTED" ||
      stage === "WRITING_DATA" ||
      stage === "VERIFYING_DATA";

    if (!waitingForHardware || !activeGarment?.command_id) return;

    const pollCmd = setInterval(async () => {
      try {
        const res = await endpoints.stationCommandStatus(activeGarment.command_id);
        if (processedCommandIdsRef.current.has(activeGarment.command_id)) return;

        if (res.command_status === "DELIVERED" && stage === "WAITING_FOR_RFID_TAG") {
          // Reader has picked up the command
          return;
        }

        if (res.command_status === "SUCCESS" || res.item_encoding_status === "ENCODED") {
          processedCommandIdsRef.current.add(activeGarment.command_id);
          setActiveGarment((prev) =>
            prev
              ? {
                  ...prev,
                  rfid_uid: res.rfid_uid || prev.rfid_uid,
                  encoded_at: res.completed_at || new Date().toISOString(),
                }
              : null
          );
          setStage("ENCODING_SUCCESSFUL");
          setSessionBatch((prev) => ({ ...prev, successCount: prev.successCount + 1 }));
          playSound("success");
          loadStationHistory();
        } else if (
          res.command_status === "FAILED" ||
          res.command_status === "TIMEOUT" ||
          res.command_status === "EXPIRED"
        ) {
          processedCommandIdsRef.current.add(activeGarment.command_id);
          setErrorMessage(
            res.error_message ||
              (res.command_status === "EXPIRED" || res.command_status === "TIMEOUT"
                ? "Command expired before RFID tag was placed on reader."
                : "Hardware encoding failed on RC522 reader.")
          );
          setStage("ENCODING_FAILED");
          setSessionBatch((prev) => ({ ...prev, failedCount: prev.failedCount + 1 }));
          playSound("error");
          loadStationHistory();
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1500);

    return () => clearInterval(pollCmd);
  }, [stage, activeGarment?.command_id, playSound, loadStationHistory]);

  // Listen to WebSocket Events for real-time ESP32 hardware coordination
  useEffect(() => {
    if (!lastEvent) return;

    if (lastEvent.type === "RFID_HARDWARE_STATUS") {
      setHwStatus(lastEvent.payload as unknown as HardwareStatus);
    }

    if (lastEvent.type === "RFID_COMMAND_DELIVERED") {
      const p = lastEvent.payload as { command_id: string };
      if (activeGarment && activeGarment.command_id === p.command_id) {
        setStage("WAITING_FOR_RFID_TAG");
      }
    }

    if (lastEvent.type === "RFID_ENCODE_SUCCESS") {
      const p = lastEvent.payload as {
        command_id: string;
        item_id?: string;
        rfid_uid: string;
        compact_uid: string;
      };
      if (activeGarment && (activeGarment.command_id === p.command_id || activeGarment.item_id === p.item_id)) {
        if (processedCommandIdsRef.current.has(activeGarment.command_id)) return;
        processedCommandIdsRef.current.add(activeGarment.command_id);
        setActiveGarment((prev) =>
          prev
            ? {
                ...prev,
                rfid_uid: p.rfid_uid,
                compact_uid: p.compact_uid,
                encoded_at: new Date().toISOString(),
              }
            : null
        );
        setStage("ENCODING_SUCCESSFUL");
        setSessionBatch((prev) => ({
          ...prev,
          successCount: prev.successCount + 1,
        }));
        playSound("success");
        loadStationHistory();
      }
    }

    if (lastEvent.type === "RFID_ENCODE_FAILED") {
      const p = lastEvent.payload as {
        command_id: string;
        item_id?: string;
        error_message: string;
      };
      if (activeGarment && (activeGarment.command_id === p.command_id || activeGarment.item_id === p.item_id)) {
        if (processedCommandIdsRef.current.has(activeGarment.command_id)) return;
        processedCommandIdsRef.current.add(activeGarment.command_id);
        setErrorMessage(p.error_message || "Encoding verification failed on RC522 reader.");
        setStage("ENCODING_FAILED");
        setSessionBatch((prev) => ({
          ...prev,
          failedCount: prev.failedCount + 1,
        }));
        playSound("error");
        loadStationHistory();
      }
    }
  }, [lastEvent, activeGarment, playSound, loadStationHistory]);

  // Execute Barcode Ingestion & Garment Allocation
  const handleProcessBarcode = useCallback(
    async (rawBarcode: string) => {
      const clean = rawBarcode.trim();
      if (!clean) return;

      playSound("scan");
      setErrorMessage(null);
      setStage("LOOKING_UP_PRODUCT");

      try {
        const prep = await endpoints.stationPrepareGarment({
          barcode: clean,
          device_id: hwStatus?.device_id || "ESP32_TEAM6_001",
        });

        setActiveGarment({
          barcode: clean,
          item_id: prep.item_id,
          command_id: prep.command_id,
          product: prep.product,
          target_zone: prep.target_zone,
          allocated_at: prep.created_at,
        });

        setSessionBatch((prev) => ({
          ...prev,
          totalScanned: prev.totalScanned + 1,
        }));

        setStage("WAITING_FOR_RFID_TAG");
      } catch (err: unknown) {
        playSound("error");
        const msg = (err as { message?: string }).message || "Product not found for scanned barcode.";
        setErrorMessage(msg);
        setStage("WAITING_FOR_BARCODE");
      }
    },
    [hwStatus?.device_id, playSound]
  );

  // Mount the USB Barcode Scanner Hook
  const { isScanning, lastScannedBarcode } = useBarcodeScanner({
    onScan: (scanned) => {
      handleProcessBarcode(scanned);
    },
    enabled:
      stage === "WAITING_FOR_BARCODE" ||
      stage === "WAITING_FOR_RFID_TAG" ||
      stage === "ENCODING_SUCCESSFUL" ||
      stage === "ENCODING_FAILED",
  });

  // Manual fallback submit
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualBarcode.trim()) return;
    setManualSubmitting(true);
    handleProcessBarcode(manualBarcode)
      .finally(() => {
        setManualSubmitting(false);
        setManualBarcode("");
      });
  };

  // Retry active garment
  const handleRetry = async () => {
    if (!activeGarment) return;
    setErrorMessage(null);
    setStage("WAITING_FOR_RFID_TAG");

    try {
      const res = await endpoints.stationRetryGarment({
        item_id: activeGarment.item_id,
        device_id: hwStatus?.device_id || "ESP32_TEAM6_001",
      });
      setActiveGarment((prev) => (prev ? { ...prev, command_id: res.command_id } : null));
    } catch (err: unknown) {
      playSound("error");
      setErrorMessage((err as { message?: string }).message || "Failed to re-queue encoding command.");
      setStage("ENCODING_FAILED");
    }
  };

  // Next Garment trigger
  const handleNextGarment = () => {
    setActiveGarment(null);
    setErrorMessage(null);
    setStage("WAITING_FOR_BARCODE");
  };

  // Simulation mode trigger (for instant UI testing without ESP32 powered)
  const handleSimulateTagWrite = async (fail = false) => {
    if (!activeGarment) return;
    setStage("WRITING_DATA");

    setTimeout(async () => {
      setStage("VERIFYING_DATA");
      try {
        await endpoints.stationSimulateEncode({
          item_id: activeGarment.item_id,
          command_id: activeGarment.command_id,
          simulate_failure: fail,
          error_message: fail ? "Simulated block 4 readback verification mismatch." : undefined,
        });
      } catch (err: unknown) {
        playSound("error");
        setErrorMessage((err as { message?: string }).message || "Simulated write failed.");
        setStage("ENCODING_FAILED");
      }
    }, 600);
  };

  const isEspConnected = hwStatus?.esp32_status === "Connected";

  const processSteps = useMemo(() => {
    const hasGarment = Boolean(activeGarment);
    const isComplete = stage === "ENCODING_SUCCESSFUL";
    const isFailed = stage === "ENCODING_FAILED";
    const isWritingOrVerifying = stage === "WRITING_DATA" || stage === "VERIFYING_DATA" || stage === "TAG_DETECTED";
    const isWaitingForTag = stage === "WAITING_FOR_RFID_TAG";

    return [
      {
        label: "1. USB Barcode",
        done: hasGarment || stage === "LOOKING_UP_PRODUCT",
        active: stage === "WAITING_FOR_BARCODE",
        failed: false,
      },
      {
        label: "2. Product Lookup",
        done: hasGarment,
        active: stage === "LOOKING_UP_PRODUCT",
        failed: Boolean(errorMessage && !hasGarment),
      },
      {
        label: "3. Garment ID Allocated",
        done: hasGarment,
        active: stage === "GARMENT_ID_ALLOCATED",
        failed: false,
      },
      {
        label: "4. Tag Tap & Write",
        done: isComplete,
        active: isWaitingForTag || isWritingOrVerifying,
        failed: isFailed,
      },
      {
        label: "5. Process Complete",
        done: isComplete,
        active: false,
        failed: isFailed,
      },
    ];
  }, [activeGarment, stage, errorMessage]);

  return (
    <div
      className={
        embedded
          ? "bg-[#FFFDF9] text-slate-800 rounded-2xl border border-orange-200/80 p-4 sm:p-6 font-sans shadow-sm"
          : "min-h-screen bg-[#FFFDF9] text-slate-800 p-4 sm:p-6 lg:p-8 font-sans"
      }
    >
      {/* 1. Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-orange-100 gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-600 border border-orange-200">
              <ScanBarcode className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Single-Garment RFID Encoding Station
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-700 border border-orange-300">
                  HF 13.56 MHz
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Barcode-to-HF RFID Tag Commissioning · Sector 1 Block 4 MIFARE Classic 1K
              </p>
            </div>
          </div>
        </div>

        {/* Right Station Status Pill */}
        <div className="flex items-center flex-wrap gap-2.5">
          {/* Quick link to bulk encoding */}
          {(onSwitchToBulk || onNavigate) && (
            <button
              onClick={() => (onSwitchToBulk ? onSwitchToBulk() : onNavigate?.("encoding"))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition shadow-sm"
              title="Switch to Bulk PO Spreadsheet Encoding"
            >
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              <span>Bulk PO Mode</span>
            </button>
          )}

          {/* Sound Toggle */}
          <button
            onClick={() => setAudioEnabled(!audioEnabled)}
            className={`p-2 rounded-lg border text-xs font-medium transition flex items-center gap-1.5 ${
              audioEnabled
                ? "bg-orange-50 text-orange-700 border-orange-200"
                : "bg-white text-slate-400 border-slate-200"
            }`}
            title={audioEnabled ? "Mute audio cues" : "Unmute audio cues"}
          >
            {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Operator Badge */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 shadow-sm text-xs">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-slate-500">Operator:</span>
            <span className="font-semibold text-slate-800">{user?.full_name || user?.username || "Staff"}</span>
          </div>

          {/* Clock */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 shadow-sm text-xs font-mono text-slate-600">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>{currentTime}</span>
          </div>

          {/* ESP32 Status Pill */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium shadow-sm transition ${
              isEspConnected
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-700 border-amber-200"
            }`}
          >
            {isEspConnected ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span>ESP32: {hwStatus?.esp32_status || "Disconnected"}</span>
            <button
              onClick={loadHardwareStatus}
              disabled={loadingHw}
              className="hover:rotate-180 transition duration-300 ml-1 text-slate-400 hover:text-slate-600"
            >
              <RefreshCw className={`w-3 h-3 ${loadingHw ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Top Station Metrics & Batch Tracker */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Session Scanned</span>
            <Barcode className="w-4 h-4 text-orange-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {sessionBatch.totalScanned}
          </p>
          <span className="text-[11px] text-slate-400">Garments scanned this run</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Encoded Success</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
            {sessionBatch.successCount}
          </p>
          <span className="text-[11px] text-emerald-600/80 font-medium">Verified written to Block 4</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Encoding Errors</span>
            <AlertCircle className="w-4 h-4 text-red-500" />
          </div>
          <p className="text-2xl font-bold text-red-600 mt-1 tabular-nums">
            {sessionBatch.failedCount}
          </p>
          <span className="text-[11px] text-red-500/80 font-medium">Mismatches / timeouts</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Hardware Model</span>
            <Cpu className="w-4 h-4 text-blue-500" />
          </div>
          <p className="text-sm font-semibold text-slate-800 mt-1 truncate">
            {hwStatus?.hardware_model?.split("+")[0] || "ESP32-WROOM"}
          </p>
          <span className="text-[11px] text-slate-400">RC522 (Block 4 Writable)</span>
        </div>
      </div>

      {/* Live End-to-End Process Completion Tracker */}
      <div className="mt-4 bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <ShieldCheck className="w-4 h-4 text-orange-600" />
            <span>Encoding Workflow Progress</span>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              stage === "ENCODING_SUCCESSFUL"
                ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                : stage === "ENCODING_FAILED"
                ? "bg-red-50 text-red-700 border-red-300"
                : stage === "WAITING_FOR_BARCODE"
                ? "bg-slate-100 text-slate-600 border-slate-200"
                : "bg-orange-50 text-orange-700 border-orange-300 animate-pulse"
            }`}
          >
            {stage === "ENCODING_SUCCESSFUL"
              ? "PROCESS COMPLETE"
              : stage === "ENCODING_FAILED"
              ? "PROCESS INCOMPLETE · ERROR"
              : stage === "WAITING_FOR_BARCODE"
              ? "STANDBY · READY FOR SCAN"
              : "IN PROGRESS · AWAITING COMPLETION"}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {processSteps.map((step) => (
            <div
              key={step.label}
              className={`px-2.5 py-2 rounded-lg border text-xs flex items-center gap-1.5 transition ${
                step.failed
                  ? "bg-red-50 border-red-200 text-red-700 font-semibold"
                  : step.done
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold"
                  : step.active
                  ? "bg-orange-50 border-orange-300 text-orange-800 font-semibold ring-2 ring-orange-500/10"
                  : "bg-slate-50 border-slate-200 text-slate-400"
              }`}
            >
              {step.failed ? (
                <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
              ) : step.done ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    step.active ? "bg-orange-500 animate-pulse" : "bg-slate-300"
                  }`}
                />
              )}
              <span className="truncate text-[11px]">{step.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Main Operational Station Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6">
        {/* Left Column: Interactive Operator Workflow (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* A. Barcode Ingestion Stage Card */}
          <div
            className={`bg-white dark:bg-slate-900 rounded-xl border transition-colors overflow-hidden ${
              stage === "WAITING_FOR_BARCODE"
                ? "border-blue-500 ring-2 ring-blue-500/10"
                : "border-slate-200 dark:border-slate-800"
            }`}
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-bold text-xs">
                  1
                </span>
                <h2 className="font-semibold text-slate-900 dark:text-white">Garment Barcode Scan (USB Scanner)</h2>
              </div>
              {isScanning && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 bg-orange-100 px-2.5 py-0.5 rounded-full animate-pulse">
                  <Zap className="w-3 h-3" /> Scanner Keystroke Ingestion...
                </span>
              )}
            </div>

            <div className="p-6">
              {stage === "WAITING_FOR_BARCODE" ? (
                <div className="text-center py-6 px-4">
                  <div className="w-16 h-16 rounded-2xl bg-orange-50 border-2 border-dashed border-orange-300 text-orange-600 mx-auto flex items-center justify-center mb-4">
                    <Barcode className="w-8 h-8 animate-pulse" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">Ready for USB Barcode Scan</h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
                    Scan the garment tag using your handheld USB barcode scanner. Keyboard-wedge
                    listening is active—no need to click into any input field.
                  </p>

                  {/* Manual Barcode Input Fallback */}
                  <form onSubmit={handleManualSubmit} className="mt-6 max-w-sm mx-auto flex gap-2">
                    <input
                      type="text"
                      data-barcode-receiver="true"
                      value={manualBarcode}
                      onChange={(e) => setManualBarcode(e.target.value)}
                      placeholder="Or enter barcode manually..."
                      className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 bg-slate-50/50"
                    />
                    <button
                      type="submit"
                      disabled={manualSubmitting || !manualBarcode.trim()}
                      className="px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg shadow-sm transition"
                    >
                      {manualSubmitting ? "..." : "Lookup"}
                    </button>
                  </form>

                  {/* Quick-test sample barcodes */}
                  <div className="mt-5 pt-4 border-t border-slate-100">
                    <span className="text-[11px] text-slate-400 font-medium block mb-2">
                      Quick-test catalog barcodes (or pull trigger on USB scanner):
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {[
                        { code: "8900000000012", label: "Oxford Shirt XS" },
                        { code: "8901234000011", label: "Oxford Shirt M" },
                        { code: "8901234000028", label: "Formal White L" },
                        { code: "8901234000066", label: "Indigo Jeans" },
                      ].map((sample) => (
                        <button
                          key={sample.code}
                          type="button"
                          onClick={() => void handleProcessBarcode(sample.code)}
                          className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-orange-50 border border-slate-200 hover:border-orange-300 text-[11px] font-mono text-slate-700 transition"
                        >
                          {sample.code} <span className="text-slate-400 font-sans">({sample.label})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center gap-3">
                    <Barcode className="w-6 h-6 text-slate-600" />
                    <div>
                      <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                        Scanned Barcode
                      </span>
                      <p className="font-mono text-base font-bold text-slate-900">
                        {activeGarment?.barcode || lastScannedBarcode || "—"}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-100 text-emerald-800">
                    <Check className="w-3.5 h-3.5" /> Barcode Captured
                  </span>
                </div>
              )}

              {/* Error Alert Box */}
              {errorMessage && (
                <div className="mt-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-start gap-3 text-sm">
                  <ShieldAlert className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold text-red-800">Scan Operation Alert</p>
                    <p className="text-xs text-red-600 mt-0.5">{errorMessage}</p>
                  </div>
                  <button
                    onClick={() => setErrorMessage(null)}
                    className="text-red-400 hover:text-red-600 text-xs"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* B. Product Information Card & Unique Garment Allocation */}
          {activeGarment && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden transition-all duration-300">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-orange-600 text-white font-bold text-xs">
                    2
                  </span>
                  <h3 className="font-semibold text-slate-900">Garment Product Details</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Allocated Garment ID:</span>
                  <span className="font-mono text-xs font-bold text-orange-700 bg-orange-100 px-2 py-0.5 rounded border border-orange-300">
                    {activeGarment.item_id}
                  </span>
                </div>
              </div>

              <div className="p-5">
                <div className="flex flex-col sm:flex-row items-start gap-5">
                  <div className="w-20 h-20 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 shrink-0 shadow-inner">
                    <Shirt className="w-10 h-10" />
                  </div>

                  <div className="flex-1 space-y-3">
                    <div>
                      <h4 className="text-lg font-bold text-slate-900">
                        {activeGarment.product.name}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                          Brand: {activeGarment.product.brand}
                        </span>
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                          Category: {activeGarment.product.category}
                        </span>
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                          Size: {activeGarment.product.size}
                        </span>
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                          Color: {activeGarment.product.color}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-slate-400">SKU Code:</span>
                        <p className="font-mono font-semibold text-slate-800">
                          {activeGarment.product.sku}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">GTIN Barcode:</span>
                        <p className="font-mono font-semibold text-slate-800">
                          {activeGarment.barcode}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Selling Price:</span>
                        <p className="font-semibold text-slate-900">
                          {formatInrWhole(activeGarment.product.selling_price)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Target Store Zone:</span>
                        <p className="font-semibold text-orange-600">
                          {activeGarment.target_zone || "G1-SHIRTS"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* C. Physical HF RFID Writer Action Card */}
          {activeGarment && (
            <div
              className={`bg-white rounded-2xl border-2 transition-all duration-300 shadow-sm overflow-hidden ${
                stage === "WAITING_FOR_RFID_TAG" || stage === "WRITING_DATA" || stage === "VERIFYING_DATA"
                  ? "border-orange-500 ring-4 ring-orange-500/10"
                  : stage === "ENCODING_SUCCESSFUL"
                  ? "border-emerald-500 bg-emerald-500/5"
                  : stage === "ENCODING_FAILED"
                  ? "border-red-500 bg-red-500/5"
                  : "border-slate-200"
              }`}
            >
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-orange-600 text-white font-bold text-xs">
                    3
                  </span>
                  <h3 className="font-semibold text-slate-900">RC522 Tag Commissioning & Verification</h3>
                </div>
                <span className="text-xs font-mono text-slate-500">Sector 1 · Block 4</span>
              </div>

              <div className="p-6 text-center">
                {/* Stage 1: Waiting for Tag Tap */}
                {stage === "WAITING_FOR_RFID_TAG" && (
                  <div className="py-4">
                    <div className="relative w-20 h-20 mx-auto mb-4">
                      <div className="absolute inset-0 rounded-full bg-orange-500/20 animate-ping" />
                      <div className="relative w-20 h-20 rounded-full bg-orange-500 text-white flex items-center justify-center shadow-lg">
                        <Nfc className="w-10 h-10" />
                      </div>
                    </div>
                    <h3 className="text-xl font-bold text-slate-900">Place RFID Tag on Reader</h3>
                    <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
                      Bring the empty MIFARE Classic 1K tag attached to this garment near the RC522
                      coil antenna.
                    </p>

                    <div className="mt-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono text-slate-700">
                      <span>Writing Payload:</span>
                      <span className="font-bold text-orange-600">{activeGarment.item_id}</span>
                      <span className="text-slate-400">|</span>
                      <span>Target: Block 4</span>
                    </div>

                    {/* Primary ESP32 Encode Command trigger + Simulation fallback */}
                    <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleRetry()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 shadow-sm transition"
                      >
                        <Nfc className="w-4 h-4" /> Send ENCODE Command to ESP32 ({activeGarment.item_id})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSimulateTagWrite(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Simulate Success Write
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSimulateTagWrite(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" /> Simulate Failure
                      </button>
                    </div>
                  </div>
                )}

                {/* Stage 2: Writing & Verifying */}
                {(stage === "WRITING_DATA" || stage === "VERIFYING_DATA") && (
                  <div className="py-6">
                    <div className="w-16 h-16 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center mx-auto mb-4 animate-spin">
                      <RefreshCw className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">
                      {stage === "WRITING_DATA" ? "Writing Garment Identifier to Block 4..." : "Reading Back & Verifying..."}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Do not move the tag away from the antenna coil.
                    </p>
                  </div>
                )}

                {/* Stage 3: Success */}
                {stage === "ENCODING_SUCCESSFUL" && (
                  <div className="py-6">
                    <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-4 shadow-sm">
                      <CheckCircle2 className="w-10 h-10" />
                    </div>
                    <h3 className="text-xl font-bold text-emerald-700">Garment Encoded Successfully!</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Readback verified on MIFARE Classic Block 4. Mapping committed to database.
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-5 max-w-lg mx-auto text-left bg-emerald-50/60 p-4 rounded-xl border border-emerald-200 text-xs">
                      <div>
                        <span className="text-slate-500">Garment ID:</span>
                        <p className="font-mono font-bold text-slate-800">{activeGarment.item_id}</p>
                      </div>
                      <div>
                        <span className="text-slate-500">Tag UID (Physical):</span>
                        <p className="font-mono font-bold text-emerald-700">
                          {activeGarment.rfid_uid || "VERIFIED"}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Status:</span>
                        <p className="font-semibold text-emerald-600">ENCODED & COMMISSIONED</p>
                      </div>
                    </div>

                    <div className="mt-6 flex items-center justify-center gap-3">
                      <button
                        onClick={handleNextGarment}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm shadow-md transition"
                      >
                        <span>Scan Next Garment</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Stage 4: Failed */}
                {stage === "ENCODING_FAILED" && (
                  <div className="py-6">
                    <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4 shadow-sm">
                      <AlertCircle className="w-10 h-10" />
                    </div>
                    <h3 className="text-xl font-bold text-red-700">Encoding Failed or Mismatch</h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      {errorMessage || "Failed to authenticate Sector 1 or readback comparison failed."}
                    </p>

                    <div className="mt-6 flex items-center justify-center gap-3">
                      <button
                        onClick={handleRetry}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-xs shadow-md transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry Same Garment ({activeGarment.item_id})</span>
                      </button>
                      <button
                        onClick={handleNextGarment}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs border border-slate-300 transition"
                      >
                        <span>Skip / Discard</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Hardware Terminal & Session Encoding Log (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Hardware Connection Card */}
          <div className="bg-white rounded-2xl border border-orange-200/70 shadow-sm p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Cpu className="w-5 h-5 text-[#F58220]" />
                <h3 className="font-semibold text-slate-900 text-sm">ESP32 Hardware & Network Status</h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  isEspConnected
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-orange-50 text-[#ED1C24] border-orange-200"
                }`}
              >
                {hwStatus?.esp32_status || "Disconnected"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mt-4 text-xs">
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Device ID</span>
                <span className="font-mono font-semibold text-slate-900">
                  {hwStatus?.device_id || "ESP32_TEAM6_001"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Wi-Fi Status</span>
                <span className={`font-semibold ${hwStatus?.wifi_status === "Connected" ? "text-emerald-700" : "text-[#ED1C24]"}`}>
                  {hwStatus?.wifi_status || "Disconnected"}
                  {hwStatus?.wifi_rssi_dbm != null ? ` (${hwStatus.wifi_rssi_dbm} dBm)` : ""}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">ESP32 IP Address</span>
                <span className="font-mono font-semibold text-slate-800">
                  {hwStatus?.ip_address || "Not Assigned"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Backend Connectivity</span>
                <span className={`font-semibold ${wsConnected || hwStatus ? "text-emerald-700" : "text-[#ED1C24]"}`}>
                  {wsConnected ? "Live Stream Online" : hwStatus ? "REST API Online" : "Offline"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Last Heartbeat</span>
                <span className="font-mono font-medium text-slate-800">
                  {hwStatus?.last_communication_at
                    ? `${new Date(hwStatus.last_communication_at).toLocaleTimeString()} (${hwStatus.last_communication_seconds_ago}s ago)`
                    : "Never"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">RFID Reader Status</span>
                <span className="font-semibold text-slate-800">
                  {hwStatus?.rfid_reader_status || "Not Detected"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Last Scanned UID</span>
                <span className="font-mono font-semibold text-slate-800">
                  {hwStatus?.last_rfid_uid || "—"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Last Scanned Item ID</span>
                <span className="font-mono font-semibold text-[#F58220]">
                  {hwStatus?.last_item_id || hwStatus?.last_product_code || "—"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Encoding Status</span>
                <span className="font-semibold text-slate-800">
                  {activeGarment ? stage.replace(/_/g, " ") : hwStatus?.encoding_status || "IDLE"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#FFFDF9] border border-slate-200/80">
                <span className="text-slate-400 block text-[11px]">Inventory Scan Status</span>
                <span className="font-semibold text-slate-800">
                  {hwStatus?.scan_status || "Waiting"} ({hwStatus?.current_mode || "IDLE"})
                </span>
              </div>
            </div>

            {/* Microcontroller Pinout Reference pill */}
            <div className="mt-4 p-3 rounded-xl bg-orange-50/60 border border-orange-200/70 text-[11px] text-slate-600 space-y-1">
              <div className="font-semibold text-[#F58220] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#F58220]" /> Physical Pin Architecture (13.56 MHz HF):
              </div>
              <div className="grid grid-cols-2 gap-x-2 font-mono text-[10px]">
                <span>RC522 SS: GPIO 5 · RST: 27</span>
                <span>SPI: 18 / 19 / 23</span>
                <span>OLED I2C: GPIO 21, 22</span>
                <span>Button / LED: GPIO 32, 25</span>
              </div>
            </div>
          </div>

          {/* Session Encoding History */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-[460px]">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-slate-600" />
                <h3 className="font-semibold text-slate-900 text-sm">Session Encoding History</h3>
              </div>
              <button
                onClick={loadStationHistory}
                disabled={loadingHistory}
                className="text-xs text-orange-600 hover:text-orange-700 font-medium flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${loadingHistory ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
              {historyItems.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  <Package className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p>No encoded garments in current session.</p>
                  <p className="mt-0.5">Scan a barcode above to begin.</p>
                </div>
              ) : (
                historyItems.map((item) => (
                  <div key={item.item_id} className="p-3 hover:bg-slate-50/80 rounded-lg transition text-xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{item.item_id}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-700 font-medium truncate max-w-[140px]">
                          {item.product_name}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.encoding_status === "ENCODED"
                            ? "bg-emerald-100 text-emerald-700"
                            : item.encoding_status === "FAILED"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-700"
                        }`}
                      >
                        {item.encoding_status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5 font-mono">
                      <span>Barcode: {item.barcode}</span>
                      <span className="text-emerald-700 font-semibold">UID: {item.epc}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
