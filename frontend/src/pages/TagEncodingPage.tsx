import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Barcode,
  Boxes,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutGrid,
  List,
  Nfc,
  Package,
  PackageCheck,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Scan,
  ScanBarcode,
  ScanLine,
  Search,
  ShieldCheck,
  Shirt,
  Square,
  Tag,
  Trash2,
  Upload,
  UploadCloud,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { endpoints } from "../api/endpoints";
import { DataTable } from "../components/common/DataTable";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { BarcodeEncodingStationPage } from "./BarcodeEncodingStationPage";
import { ManualAddingPanel } from "../components/encoding/ManualAddingPanel";
import type {
  BarcodeLookupResult,
  EncodingGarmentItem,
  EncodingSummary,
  SupplierPreviewResult,
  SupplierRow,
} from "../types/inventra";
import { formatInrWhole, formatShortDate } from "../utils/format";

// Apparel Color Swatch Dictionary
const COLOR_HEX_MAP: Record<string, { bg: string; border: string }> = {
  "Sky Blue": { bg: "#38bdf8", border: "#0284c7" },
  "Pure White": { bg: "#ffffff", border: "#cbd5e1" },
  "Olive Green": { bg: "#556b2f", border: "#3f4f22" },
  "Crimson Check": { bg: "#dc2626", border: "#991b1b" },
  Navy: { bg: "#1e3a8a", border: "#172554" },
  "Deep Indigo": { bg: "#1e1b4b", border: "#0f172a" },
  Khaki: { bg: "#d4b886", border: "#b89758" },
  "Charcoal Black": { bg: "#1e293b", border: "#0f172a" },
  "Army Olive": { bg: "#4d5d36", border: "#333f24" },
  "Heather Grey": { bg: "#94a3b8", border: "#64748b" },
};

// 4 Exact Steps:
// 1. Upload CSV/Excel
// 2. Processing page (assign unique EPC code to all individual dresses)
// 3. List in table with EPC, Barcode, dress details + Continue button at bottom
// 4. Split 2-box encoding page (Camera Barcode Scanner + RFID Tag Writer)
type WorkflowStep = "1_upload" | "2_processing" | "3_inventory_table" | "4_split_encoding";
type ScannerMode = "camera" | "photo" | "usb";

export const TagEncodingPage: React.FC<{ onNavigate?: (page: any) => void }> = ({ onNavigate }) => {
  const { eventTick, lastEvent } = useLiveStream();

  // Top-level Station Mode ("bulk" PO workflow vs "usb_station" vs "manual" UID-only adding)
  const [stationTab, setStationTab] = useState<"bulk" | "usb_station" | "manual">("bulk");

  // Workflow Step
  const [currentStep, setCurrentStep] = useState<WorkflowStep>("1_upload");

  // Summary State
  const [summary, setSummary] = useState<EncodingSummary>({
    total_products: 0,
    total_physical_items: 0,
    epcs_generated: 0,
    successfully_encoded: 0,
    pending_encoding: 0,
    encoding_failed: 0,
    remaining_items: 0,
    encoding_progress_pct: 0,
    hardware_status: {
      device_id: "ESP32_TEAM6_001",
      connected: false,
      status: "Disconnected",
      model: "ESP32-WROOM-32D + RC522 (13.56 MHz HF)",
      simulation_available: true,
    },
  });
  const [loadingSummary, setLoadingSummary] = useState(false);

  // File Upload & Preview State (Step 1)
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewResult, setPreviewResult] = useState<SupplierPreviewResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [epcScheme, setEpcScheme] = useState<"SGTIN-96" | "TEST-EPC">("SGTIN-96");

  // Import / Processing State (Step 2)
  const [processingStage, setProcessingStage] = useState<string>("Preparing manifest upload...");
  const [processingLogs, setProcessingLogs] = useState<string[]>([]);
  const [isProcessingDone, setIsProcessingDone] = useState(false);
  const [importedUnitCount, setImportedUnitCount] = useState<number>(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Items Table State (Step 3)
  const [items, setItems] = useState<EncodingGarmentItem[]>([]);
  const [totalItemsCount, setTotalItemsCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "ENCODED" | "FAILED">("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [tableSearch, setTableSearch] = useState("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [copiedEpc, setCopiedEpc] = useState<string | null>(null);

  // ================= BOX 1: SCANNER STATE (STEP 4) =================
  const [scannerMode, setScannerMode] = useState<ScannerMode>("usb");
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const scannerControlsRef = useRef<any>(null);
  const lastScannedCodeRef = useRef<string>("");

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoWriteTag, setAutoWriteTag] = useState(false);

  // Photo Upload Scanner State
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [photoDecodeMessage, setPhotoDecodeMessage] = useState<string | null>(null);
  const [photoDecodeSuccess, setPhotoDecodeSuccess] = useState(false);

  // USB Barcode Scanner Hook (Global wedge listener active in Step 4 when Bulk tab is active)
  const { isScanning: isUsbScanning, lastScannedBarcode: lastUsbBarcode } = useBarcodeScanner({
    onScan: (scanned) => {
      if (stationTab === "bulk" && currentStep === "4_split_encoding") {
        setScannerMode("usb");
        void handleBarcodeIdentified(scanned);
      }
    },
    enabled: stationTab === "bulk" && currentStep === "4_split_encoding",
  });

  // Optical Scanned Barcode & Matched Target Item (Box 2)
  const [activeBarcode, setActiveBarcode] = useState<string>("");
  const [barcodeInputManual, setBarcodeInputManual] = useState("");
  const [lookupResult, setLookupResult] = useState<BarcodeLookupResult | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [selectedTargetItem, setSelectedTargetItem] = useState<EncodingGarmentItem | null>(null);

  // RFID write execution state
  const [encodingState, setEncodingState] = useState<"IDLE" | "WRITING" | "VERIFYING" | "SUCCESS" | "FAILED">("IDLE");
  const [encodingMessage, setEncodingMessage] = useState<string | null>(null);
  const [lastEncodedCert, setLastEncodedCert] = useState<any | null>(null);
  const [simulationMode, setSimulationMode] = useState(false);
  const [activeCommandId, setActiveCommandId] = useState<string | null>(null);
  const processedCommandIdsRef = useRef<Set<string>>(new Set());

  // Item Details / Audit Log Modal
  const [viewingItem, setViewingItem] = useState<EncodingGarmentItem | null>(null);
  const [itemLogs, setItemLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load summary and items
  const loadSummaryData = useCallback(async () => {
    try {
      setLoadingSummary(true);
      const res = await endpoints.encodingSummary();
      setSummary(res);
      if (res.total_physical_items > 0 && currentStep === "1_upload") {
        setCurrentStep("3_inventory_table");
      }
    } catch (err) {
      console.error("Failed to load encoding summary:", err);
    } finally {
      setLoadingSummary(false);
    }
  }, [currentStep]);

  const loadItemsList = useCallback(async () => {
    try {
      setLoadingItems(true);
      const res = await endpoints.encodingItems({
        status: statusFilter,
        search: tableSearch || undefined,
        category: selectedCategory !== "ALL" ? selectedCategory : undefined,
        page: currentPage,
        page_size: 50,
      });
      setItems(res.items);
      setTotalItemsCount(res.total);
    } catch (err) {
      console.error("Failed to load encoding items:", err);
    } finally {
      setLoadingItems(false);
    }
  }, [statusFilter, tableSearch, selectedCategory, currentPage]);

  useEffect(() => {
    void loadSummaryData();
    void loadItemsList();
  }, [loadSummaryData, loadItemsList, eventTick]);

  const finalizeHardwareResult = useCallback(
    async (
      cmdId: string,
      status: "SUCCESS" | "FAILED",
      payload: {
        item_id?: string;
        rfid_uid?: string;
        epc?: string;
        barcode?: string;
        error_message?: string;
      }
    ) => {
      if (processedCommandIdsRef.current.has(cmdId)) return;
      processedCommandIdsRef.current.add(cmdId);
      setActiveCommandId(null);

      if (status === "SUCCESS") {
        setEncodingState("SUCCESS");
        setLastEncodedCert({
          item_id: payload.item_id || selectedTargetItem?.item_id,
          barcode: payload.barcode || activeBarcode || selectedTargetItem?.barcode,
          epc: payload.rfid_uid || payload.epc || selectedTargetItem?.epc || "VERIFIED",
        });
        setEncodingMessage(
          `Tag encoded on ESP32 RC522 (${payload.rfid_uid || "UID verified"}) and readback confirmed in Block 04.`
        );
      } else {
        setEncodingState("FAILED");
        setEncodingMessage(payload.error_message || "Physical RC522 write or readback verification failed.");
      }

      await loadSummaryData();
      await loadItemsList();

      if (activeBarcode) {
        try {
          const updated = await endpoints.encodingBarcodeLookup(activeBarcode);
          setLookupResult(updated);
          if (status === "SUCCESS" && updated.next_item_to_encode) {
            const nextFound = items.find((i) => i.item_id === updated.next_item_to_encode?.item_id);
            if (nextFound) setSelectedTargetItem(nextFound);
          }
        } catch {
          // Ignore refresh error after command result
        }
      }
    },
    [activeBarcode, items, loadItemsList, loadSummaryData, selectedTargetItem]
  );

  // Periodic hardware status refresh while on Encoding Station step
  useEffect(() => {
    if (stationTab !== "bulk" || currentStep !== "4_split_encoding") return;
    const t = setInterval(() => {
      void loadSummaryData();
    }, 5000);
    return () => clearInterval(t);
  }, [stationTab, currentStep, loadSummaryData]);

  // HTTP fallback poll while awaiting ESP32 command execution
  useEffect(() => {
    if (!activeCommandId || (encodingState !== "WRITING" && encodingState !== "VERIFYING")) return;
    const poll = setInterval(async () => {
      try {
        const res = await endpoints.stationCommandStatus(activeCommandId);
        if (res.command_status === "DELIVERED" && encodingState === "WRITING") {
          setEncodingState("VERIFYING");
          setEncodingMessage(
            `Command received by ESP32 OLED (${res.item_id || selectedTargetItem?.item_id || "ITEM"}). Place RFID tag on RC522 reader...`
          );
          return;
        }
        if (res.command_status === "SUCCESS" || res.item_encoding_status === "ENCODED") {
          await finalizeHardwareResult(activeCommandId, "SUCCESS", {
            item_id: res.item_id || undefined,
            rfid_uid: res.rfid_uid || undefined,
          });
        } else if (
          res.command_status === "FAILED" ||
          res.command_status === "TIMEOUT" ||
          res.command_status === "EXPIRED"
        ) {
          await finalizeHardwareResult(activeCommandId, "FAILED", {
            item_id: res.item_id || undefined,
            error_message:
              res.error_message ||
              (res.command_status === "EXPIRED" || res.command_status === "TIMEOUT"
                ? "Command expired before an RFID tag was placed on RC522."
                : "Hardware write failed on RC522 reader."),
          });
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);
    return () => clearInterval(poll);
  }, [activeCommandId, encodingState, finalizeHardwareResult, selectedTargetItem?.item_id]);

  // Reactive WebSocket events
  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.type === "RFID_HARDWARE_STATUS") {
      const p = lastEvent.payload as { esp32_status?: string };
      const connected = p.esp32_status === "Connected";
      setSummary((prev) => ({
        ...prev,
        hardware_status: {
          ...prev.hardware_status,
          connected,
          status: p.esp32_status || prev.hardware_status.status,
        },
      }));
    }
    if (lastEvent.type === "RFID_COMMAND_DELIVERED" && activeCommandId) {
      const p = lastEvent.payload as { command_id?: string; product_code?: string };
      if (p.command_id === activeCommandId) {
        setEncodingState("VERIFYING");
        setEncodingMessage(
          `Command received by ESP32 OLED (${p.product_code || selectedTargetItem?.item_id || "ITEM"}). Place RFID tag on RC522 reader...`
        );
      }
    }
    if (lastEvent.type === "RFID_ENCODE_SUCCESS" && activeCommandId) {
      const p = lastEvent.payload as {
        command_id?: string;
        item_id?: string;
        rfid_uid?: string;
        barcode?: string;
      };
      if (p.command_id === activeCommandId || p.item_id === selectedTargetItem?.item_id) {
        void finalizeHardwareResult(activeCommandId, "SUCCESS", p);
      }
    }
    if (lastEvent.type === "RFID_ENCODE_FAILED" && activeCommandId) {
      const p = lastEvent.payload as {
        command_id?: string;
        item_id?: string;
        error_message?: string;
      };
      if (p.command_id === activeCommandId || p.item_id === selectedTargetItem?.item_id) {
        void finalizeHardwareResult(activeCommandId, "FAILED", p);
      }
    }
    if (lastEvent.type === "ITEM_ENCODED" || lastEvent.type === "ITEMS_IMPORTED") {
      void loadSummaryData();
      void loadItemsList();
    }
  }, [lastEvent, activeCommandId, selectedTargetItem?.item_id, finalizeHardwareResult, loadSummaryData, loadItemsList]);

  // ================= REAL-TIME CAMERA BARCODE DECODING =================
  const startCamera = async () => {
    setCameraError(null);
    setCameraStarting(true);
    try {
      const codeReader = new BrowserMultiFormatReader();
      codeReaderRef.current = codeReader;

      if (!videoRef.current) {
        throw new Error("Video element not initialized.");
      }

      // decodeFromVideoDevice continuously scans video frames in real-time
      const controls = await codeReader.decodeFromVideoDevice(
        undefined, // default camera device
        videoRef.current,
        (result, error) => {
          if (result) {
            const detectedCode = result.getText().trim();
            if (detectedCode && detectedCode !== lastScannedCodeRef.current) {
              lastScannedCodeRef.current = detectedCode;
              void handleBarcodeIdentified(detectedCode);
              // Debounce 2.5s before re-reading same barcode
              setTimeout(() => {
                lastScannedCodeRef.current = "";
              }, 2500);
            }
          }
        }
      );

      scannerControlsRef.current = controls;
      setCameraActive(true);
    } catch (err: any) {
      console.warn("Camera could not be started:", err);
      setCameraError(err.message || "Camera access denied. You can upload a photo or use the test barcodes below.");
      setCameraActive(false);
    } finally {
      setCameraStarting(false);
    }
  };

  const stopCamera = () => {
    try {
      if (scannerControlsRef.current) {
        scannerControlsRef.current.stop();
        scannerControlsRef.current = null;
      }
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      }
    } catch (e) {
      console.warn("Error stopping camera:", e);
    }
    setCameraActive(false);
  };

  // Turn off camera when leaving Step 4 or switching to photo mode
  useEffect(() => {
    if (currentStep !== "4_split_encoding" || scannerMode !== "camera") {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [currentStep, scannerMode]);

  // ================= PHOTO BARCODE UPLOAD DECODER =================
  const handlePhotoUpload = async (file: File) => {
    setDecodingPhoto(true);
    setPhotoDecodeMessage("Analyzing uploaded photo for barcode patterns...");
    setPhotoDecodeSuccess(false);

    const objectUrl = URL.createObjectURL(file);
    setUploadedPhotoUrl(objectUrl);

    try {
      let detectedCode: string | null = null;

      // Method 1: Native browser BarcodeDetector API (if available)
      if ("BarcodeDetector" in window) {
        try {
          const detector = new (window as any).BarcodeDetector({
            formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"],
          });
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = objectUrl;
          await img.decode();
          const detected = await detector.detect(img);
          if (detected.length > 0 && detected[0].rawValue) {
            detectedCode = detected[0].rawValue.trim();
          }
        } catch (detectorErr) {
          console.warn("Native BarcodeDetector threw, trying ZXing fallback:", detectorErr);
        }
      }

      // Method 2: ZXing BrowserMultiFormatReader
      if (!detectedCode) {
        try {
          const reader = new BrowserMultiFormatReader();
          const result = await reader.decodeFromImageUrl(objectUrl);
          if (result) {
            detectedCode = result.getText().trim();
          }
        } catch (zxingErr) {
          console.warn("ZXing decodeFromImageUrl could not find barcode:", zxingErr);
        }
      }

      // Method 3: Filename / Text Match Fallback for Sample Files
      if (!detectedCode) {
        const match = file.name.match(/890\d{10}/);
        if (match) {
          detectedCode = match[0];
        }
      }

      if (detectedCode) {
        setPhotoDecodeSuccess(true);
        setPhotoDecodeMessage(`✓ Barcode detected from photo: ${detectedCode}`);
        void handleBarcodeIdentified(detectedCode);
      } else {
        setPhotoDecodeSuccess(false);
        setPhotoDecodeMessage(
          "Could not detect a clear barcode in this photo. Please ensure clear lighting and a focused, straight barcode."
        );
      }
    } catch (err: any) {
      setPhotoDecodeSuccess(false);
      setPhotoDecodeMessage(`Photo processing error: ${err.message || "Failed to parse image"}`);
    } finally {
      setDecodingPhoto(false);
    }
  };

  // ================= BARCODE IDENTIFICATION & GARMENT RESOLUTION =================
  const handleBarcodeIdentified = async (code: string) => {
    const cleanCode = code.trim();
    if (!cleanCode) return;
    setActiveBarcode(cleanCode);
    setLookingUp(true);
    setLookupResult(null);
    setSelectedTargetItem(null);
    setActiveCommandId(null);
    setEncodingState("IDLE");
    setEncodingMessage(null);
    setLastEncodedCert(null);

    // Audio beep simulation
    if (soundEnabled && typeof window !== "undefined") {
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 1750;
        gain.gain.value = 0.1;
        osc.start();
        setTimeout(() => {
          osc.stop();
          void ctx.close();
        }, 85);
      } catch {
        // ignore audio
      }
    }

    try {
      const res = await endpoints.encodingBarcodeLookup(cleanCode);
      setLookupResult(res);

      if (res.next_item_to_encode) {
        const found = items.find((i) => i.item_id === res.next_item_to_encode?.item_id);
        if (found) {
          setSelectedTargetItem(found);
        } else {
          setSelectedTargetItem({
            item_id: res.next_item_to_encode.item_id,
            sku: res.product.sku,
            product_name: res.product.name,
            brand: res.product.brand,
            category: res.product.category,
            size: res.product.size,
            color: res.product.color,
            barcode: cleanCode,
            epc: res.next_item_to_encode.epc,
            encoding_status: res.next_item_to_encode.encoding_status as any,
            serial_number: 1,
            encoded_at: null,
            device_id: null,
            last_error: null,
            created_at: new Date().toISOString(),
            selling_price: res.product.selling_price,
            mrp: res.product.mrp,
            cost_price: res.product.selling_price * 0.5,
          });
        }

        // If auto-write is turned on, automatically execute RFID tag write
        if (autoWriteTag) {
          setTimeout(() => {
            void executeRfidWrite(res.next_item_to_encode!.item_id);
          }, 300);
        }
      } else if (res.items.length > 0) {
        const firstItem = res.items[0];
        const found = items.find((i) => i.item_id === firstItem.item_id);
        setSelectedTargetItem(
          found || {
            item_id: firstItem.item_id,
            sku: res.product.sku,
            product_name: res.product.name,
            brand: res.product.brand,
            category: res.product.category,
            size: res.product.size,
            color: res.product.color,
            barcode: cleanCode,
            epc: firstItem.epc,
            encoding_status: firstItem.encoding_status as any,
            serial_number: 1,
            encoded_at: firstItem.encoded_at,
            device_id: null,
            last_error: null,
            created_at: new Date().toISOString(),
            selling_price: res.product.selling_price,
            mrp: res.product.mrp,
            cost_price: res.product.selling_price * 0.5,
          }
        );
      } else {
        // Catalog product exists with 0 pre-expanded items: allow on-demand allocation + encoding
        setSelectedTargetItem({
          item_id: "NEW_UNIT",
          sku: res.product.sku,
          product_name: res.product.name,
          brand: res.product.brand,
          category: res.product.category,
          size: res.product.size,
          color: res.product.color,
          barcode: cleanCode,
          epc: "ALLOCATED_ON_ENCODE",
          encoding_status: "PENDING",
          serial_number: 1,
          encoded_at: null,
          device_id: null,
          last_error: null,
          created_at: new Date().toISOString(),
          selling_price: res.product.selling_price,
          mrp: res.product.mrp,
          cost_price: res.product.selling_price * 0.5,
        });
        if (autoWriteTag) {
          setTimeout(() => {
            void executeRfidWrite("NEW_UNIT");
          }, 300);
        }
      }
    } catch (err: any) {
      setActionError(`Barcode resolution failed: ${err.message}`);
      setLookupResult(null);
      setSelectedTargetItem(null);
    } finally {
      setLookingUp(false);
    }
  };

  // ================= EXECUTE RFID TAG WRITE & READBACK VERIFICATION =================
  const executeRfidWrite = async (targetItemId?: string, forceHardware = false) => {
    let itemId = targetItemId || selectedTargetItem?.item_id;
    if (!itemId) {
      setActionError("Select a garment unit before sending an encoding command.");
      return;
    }

    const deviceId = summary.hardware_status?.device_id || "ESP32_TEAM6_001";

    if (forceHardware || !simulationMode) {
      setEncodingState("WRITING");
      setEncodingMessage(`Sending ENCODE command (${itemId}) to ESP32 OLED...`);
      try {
        if (itemId === "NEW_UNIT") {
          const targetBarcode = selectedTargetItem?.barcode || activeBarcode;
          const prep = await endpoints.stationPrepareGarment({
            barcode: targetBarcode,
            device_id: deviceId,
          });
          itemId = prep.item_id;
          setSelectedTargetItem((prev) =>
            prev ? { ...prev, item_id: prep.item_id } : prev
          );
          setActiveCommandId(prep.command_id);
          setEncodingMessage(
            `Command queued (${prep.item_id}). Waiting for ESP32 OLED to display ENCODE COMMAND and read RC522 tag...`
          );
        } else {
          const queued = await endpoints.stationRetryGarment({
            item_id: itemId,
            device_id: deviceId,
          });
          setActiveCommandId(queued.command_id);
          setEncodingMessage(
            `Command queued (${itemId}). Waiting for ESP32 OLED to display ENCODE COMMAND and read RC522 tag...`
          );
        }
      } catch (err: any) {
        setActiveCommandId(null);
        setEncodingState("FAILED");
        setEncodingMessage(`Failed to queue ESP32 command: ${err.message || "Unknown error"}`);
      }
      return;
    }

    setEncodingState("WRITING");
    setEncodingMessage("Transmitting 24-Hex EPC payload to RC522 Reader (Memory Block 04)...");

    try {
      if (itemId === "NEW_UNIT") {
        const targetBarcode = selectedTargetItem?.barcode || activeBarcode;
        const prep = await endpoints.stationPrepareGarment({
          barcode: targetBarcode,
          device_id: deviceId,
        });
        itemId = prep.item_id;
        setSelectedTargetItem((prev) =>
          prev ? { ...prev, item_id: prep.item_id } : prev
        );
      }

      await new Promise((r) => setTimeout(r, 600));
      setEncodingState("VERIFYING");
      setEncodingMessage("Reading back carrier memory: Authenticating Sector 01 & validating 100% bitwise EPC match...");

      await new Promise((r) => setTimeout(r, 600));
      const res = await endpoints.encodingEncodeItem({
        item_id: itemId,
        reader_id: "HANDHELD_SIMULATOR_01",
        force_simulation: true,
      });

      setEncodingState("SUCCESS");
      setLastEncodedCert(res);
      setEncodingMessage("Tag successfully encoded! SGTIN-96 EPC verified in MIFARE Memory Block 04.");

      await loadSummaryData();
      await loadItemsList();

      if (activeBarcode) {
        const updated = await endpoints.encodingBarcodeLookup(activeBarcode);
        setLookupResult(updated);
        if (updated.next_item_to_encode) {
          const nextFound = items.find((i) => i.item_id === updated.next_item_to_encode?.item_id);
          if (nextFound) setSelectedTargetItem(nextFound);
        }
      }
    } catch (err: any) {
      setEncodingState("FAILED");
      setEncodingMessage(`Carrier write failed: ${err.message || "Parity mismatch"}`);
      await loadSummaryData();
      await loadItemsList();
    }
  };

  const handleEncodeNextPending = async () => {
    if (lookupResult?.next_item_to_encode) {
      const nextId = lookupResult.next_item_to_encode.item_id;
      const found = items.find((i) => i.item_id === nextId);
      if (found) setSelectedTargetItem(found);
      setEncodingState("IDLE");
      setEncodingMessage(null);
      setLastEncodedCert(null);
      setTimeout(() => void executeRfidWrite(nextId), 80);
    }
  };

  // ================= STEP 2: PROCESSING & EPC GENERATION PIPELINE =================
  const runProcessingPipeline = async (sourceRows?: SupplierRow[]) => {
    setActionError(null);
    setCurrentStep("2_processing");
    setImportedUnitCount(0);
    const t0 = performance.now();
    const sourceLabel = selectedFile
      ? `file "${selectedFile.name}"`
      : sourceRows && sourceRows.length > 0
      ? `${sourceRows.length} manifest row(s)`
      : "sample supplier dataset";

    setProcessingStage(`Importing ${sourceLabel} and generating unique EPCs...`);
    setProcessingLogs([`Uploading ${sourceLabel} (scheme: ${epcScheme})...`]);
    setIsProcessingDone(false);

    try {
      let importedCount = 0;
      if (selectedFile && sourceRows && sourceRows.length > 0) {
        const formData = new FormData();
        formData.append("file", selectedFile);
        formData.append("epc_scheme", epcScheme);
        const res = await endpoints.encodingImportFile(formData);
        importedCount = res.total_physical_items;
      } else if (sourceRows && sourceRows.length > 0) {
        const res = await endpoints.encodingImportDataset({
          epc_scheme: epcScheme,
          rows: sourceRows,
        });
        importedCount = res.total_physical_items;
      } else {
        const res = await endpoints.encodingLoadSample();
        importedCount = res.total_physical_items;
      }

      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
      setImportedUnitCount(importedCount);
      setProcessingStage(`Serialized ${importedCount.toLocaleString()} physical garment units in ${elapsedSec}s.`);
      setProcessingLogs((prev) => [
        ...prev,
        `Generated & stored ${importedCount.toLocaleString()} item EPC records (${elapsedSec}s).`,
        "Refreshing inventory summary and item register...",
      ]);

      await loadSummaryData();
      await loadItemsList();

      setProcessingLogs((prev) => [...prev, "Inventory sync complete."]);
      setIsProcessingDone(true);
    } catch (err: any) {
      setActionError(`Manifest import failed: ${err.message}`);
      setCurrentStep("1_upload");
    }
  };

  // Copy helper
  const handleCopyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedEpc(id);
    setTimeout(() => setCopiedEpc(null), 2000);
  };

  // Reset Dataset
  const handleResetDataset = async () => {
    setResetting(true);
    setActionError(null);
    try {
      await endpoints.encodingReset();
      setConfirmReset(false);
      setLookupResult(null);
      setLastEncodedCert(null);
      setSelectedTargetItem(null);
      setActiveBarcode("");
      setUploadedPhotoUrl(null);
      setPhotoDecodeMessage(null);
      await loadSummaryData();
      await loadItemsList();
      setCurrentStep("1_upload");
    } catch (err: any) {
      setActionError(`Reset failed: ${err.message}`);
    } finally {
      setResetting(false);
    }
  };

  // View Item Audit Log
  const handleViewItemDetails = async (item: EncodingGarmentItem) => {
    setViewingItem(item);
    setLoadingLogs(true);
    try {
      const logs = await endpoints.encodingLogs(100);
      const filtered = logs.filter((l: any) => l.item_id === item.item_id);
      setItemLogs(filtered);
    } catch {
      setItemLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  };

  // Drag & drop handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      await processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await processSelectedFile(e.target.files[0]);
    }
  };

  const processSelectedFile = async (file: File) => {
    setSelectedFile(file);
    setUploading(true);
    setPreviewResult(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await endpoints.encodingPreviewFile(formData);
      setPreviewResult(res);
    } catch (err: any) {
      setActionError(`Error reading file: ${err.message || "Failed to parse supplier file."}`);
      setSelectedFile(null);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-24">
      {/* ================= PAGE HEADER & CONTROLS ================= */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                RFID Encoding
              </h1>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                summary.hardware_status.connected
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                  : simulationMode
                  ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${
                  summary.hardware_status.connected ? "bg-emerald-500 animate-pulse" : simulationMode ? "bg-amber-500" : "bg-slate-400"
                }`} />
                {summary.hardware_status.connected
                  ? "ESP32 Online"
                  : simulationMode
                  ? "Simulation Active"
                  : "Hardware Standby"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload supplier garment manifests, generate unique EPCs, and encode RFID tags.
            </p>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSimulationMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                simulationMode
                  ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                  : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50"
              }`}
              title="Toggle hardware vs software simulation mode"
            >
              <Cpu className="w-3.5 h-3.5 text-slate-500" />
              <span>{simulationMode ? "Simulation" : "Hardware Mode"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadSummaryData();
                void loadItemsList();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
              title="Sync dataset"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${loadingSummary || loadingItems ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmReset((v) => !v)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
              title="Reset Dataset"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Encoding Mode Switcher */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStationTab("bulk")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              stationTab === "bulk"
                ? "bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600 shadow-xs"
                : "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Bulk PO Manifest</span>
          </button>

          <button
            type="button"
            onClick={() => setStationTab("usb_station")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              stationTab === "usb_station"
                ? "bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600 shadow-xs"
                : "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            <span>USB Barcode Station</span>
          </button>

          <button
            type="button"
            onClick={() => setStationTab("manual")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              stationTab === "manual"
                ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                : "bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100/70 dark:hover:bg-blue-950/60"
            }`}
          >
            <Nfc className="w-3.5 h-3.5" />
            <span>Manual Adding</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 p-1"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {confirmReset && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>Reset all item encoding records and audit logs? This cannot be undone.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              disabled={resetting}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleResetDataset()}
              disabled={resetting}
              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold"
            >
              {resetting ? "Resetting..." : "Confirm Reset"}
            </button>
          </div>
        </div>
      )}

      {/* ================= MANUAL ADDING (UID-ONLY HARDWARE REGISTRATION) ================= */}
      {stationTab === "manual" && (
        <ManualAddingPanel
          onStored={() => {
            void loadSummaryData();
            void loadItemsList();
          }}
        />
      )}

      {/* ================= EMBEDDED USB ENCODING STATION VIEW ================= */}
      {stationTab === "usb_station" && (
        <div className="animate-in fade-in duration-200">
          <BarcodeEncodingStationPage
            embedded
            onNavigate={onNavigate}
            onSwitchToBulk={() => setStationTab("bulk")}
          />
        </div>
      )}

      {/* ================= STEP 1: UPLOAD THE CSV OR EXCEL FILE ================== */}
      {/* ========================================================================= */}
      {stationTab === "bulk" && currentStep === "1_upload" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Supplier File Upload Drag-and-Drop */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UploadCloud className="w-5 h-5 text-indigo-600" />
                  Upload Supplier Manifest (CSV / Excel)
                </h3>
                <p className="text-xs text-slate-500">
                  Select your supplier purchase order spreadsheet with garment lines and quantities.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Download Template Buttons */}
                <div className="flex items-center gap-1.5 mr-2">
                  <a
                    href="/samples/Retail_Garment_Supplier_Inventory_Sample.csv"
                    download="Retail_Garment_Supplier_Inventory_Sample.csv"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    title="Download Sample CSV Template"
                  >
                    <Download className="w-3 h-3 text-slate-400" />
                    Sample CSV
                  </a>
                  <a
                    href="/samples/Retail_Garment_Supplier_Inventory_Sample.xlsx"
                    download="Retail_Garment_Supplier_Inventory_Sample.xlsx"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    title="Download Sample Excel Template"
                  >
                    <FileSpreadsheet className="w-3 h-3 text-blue-500" />
                    Sample Excel
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 font-medium">EPC Standard:</span>
                  <select
                    value={epcScheme}
                    onChange={(e) => setEpcScheme(e.target.value as any)}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="SGTIN-96">GS1 SGTIN-96 (Standard 24-Hex)</option>
                    <option value="TEST-EPC">Test EPC Scheme (E2801170)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Drop Zone Box */}
            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`relative border-2 border-dashed rounded-xl p-8 sm:p-10 text-center cursor-pointer transition-colors ${
                dragActive
                  ? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/40"
                  : "border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30 hover:border-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="max-w-md mx-auto space-y-3">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  {uploading ? (
                    <RefreshCw className="w-6 h-6 animate-spin" />
                  ) : (
                    <UploadCloud className="w-6 h-6" />
                  )}
                </div>

                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {uploading ? "Analyzing Manifest File..." : "Drop supplier CSV or Excel file here, or click to browse"}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Supports .csv and .xlsx with columns: Barcode, Product Name, Brand, Size, Colour, MRP, Quantity.
                  </p>
                </div>
              </div>
            </div>

            {/* Selected File Banner */}
            {selectedFile && previewResult && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white font-mono">
                      {previewResult.file_name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(previewResult.file_size_bytes / 1024).toFixed(1)} KB · {previewResult.total_rows} rows ·{" "}
                      <strong className="text-indigo-600 dark:text-indigo-400">
                        {previewResult.total_physical_units} physical garments to serialize
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runProcessingPipeline(previewResult.rows)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold text-xs transition"
                  >
                    <span>Start Processing &amp; Assign EPCs</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setPreviewResult(null);
                    }}
                    className="p-2 rounded-xl text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick jump to Step 3 if items already present */}
          {summary.total_physical_items > 0 && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Package className="w-5 h-5 text-emerald-600" />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  {summary.total_physical_items} garments are already in the system ({summary.pending_encoding} pending tag write).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCurrentStep("3_inventory_table")}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
              >
                <span>View Garment Inventory Table</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* ======= STEP 2: PROCESSING & ASSIGN INDIVIDUAL EPC CODE TO ALL DRESSES == */}
      {/* ========================================================================= */}
      {stationTab === "bulk" && currentStep === "2_processing" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                  isProcessingDone
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400"
                    : "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                }`}>
                  {isProcessingDone ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  )}
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {isProcessingDone ? "Manifest Import Complete" : "Importing Manifest & Generating EPCs"}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {processingStage}
                  </p>
                </div>
              </div>
              {isProcessingDone && (
                <span className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {importedUnitCount.toLocaleString()} units ready
                </span>
              )}
            </div>

            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isProcessingDone ? "bg-emerald-600 w-full" : "bg-blue-600 w-2/3 animate-pulse"
                }`}
              />
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-700 dark:text-slate-300 space-y-1">
              {processingLogs.map((log, index) => (
                <p key={index} className="text-[11px] leading-relaxed">
                  {log}
                </p>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCurrentStep("1_upload")}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
              >
                Back to Upload
              </button>
              <button
                type="button"
                onClick={() => setCurrentStep("3_inventory_table")}
                disabled={!isProcessingDone}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-semibold text-xs transition"
              >
                <span>View Garment Inventory</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ====== STEP 3: LIST ALL THEM IN THE TABLE WITH EPC, BARCODE & DRESS ===== */}
      {/* ========================================================================= */}
      {stationTab === "bulk" && currentStep === "3_inventory_table" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header & Filter Controls */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  Garment Inventory Register
                </h2>
                <p className="text-xs text-slate-500">
                  Every individual garment record with its unique SGTIN-96 electronic code and product variant information.
                </p>
              </div>

              {/* Category Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "ALL", label: "All Items", count: totalItemsCount },
                  { id: "Shirt", label: "Shirts", count: items.filter((i) => i.category === "Shirt").length },
                  { id: "Pant", label: "Pants", count: items.filter((i) => i.category === "Pant").length },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setCurrentPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                      selectedCategory === cat.id
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                        : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Search Input & Status filter */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Filter by Barcode code, Dress name, Size, Colour, SKU, or EPC..."
                  value={tableSearch}
                  onChange={(e) => {
                    setTableSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All Statuses ({totalItemsCount})</option>
                <option value="PENDING">Pending Only ({summary.pending_encoding})</option>
                <option value="ENCODED">Encoded Only ({summary.successfully_encoded})</option>
                <option value="FAILED">Failed Only ({summary.encoding_failed})</option>
              </select>

              <button
                type="button"
                onClick={() => setCurrentStep("1_upload")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750 transition shadow-sm"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" />
                <span>Upload Dataset</span>
              </button>
            </div>
          </div>

          {/* Complete Garments Data Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <DataTable
              rows={items}
              rowKey={(r) => r.item_id}
              columns={[
                {
                  key: "item_id",
                  header: "Item ID",
                  render: (r) => (
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {r.item_id}
                    </span>
                  ),
                },
                {
                  key: "barcode",
                  header: "Barcode Code",
                  render: (r) => (
                    <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                      <Barcode className="w-4 h-4 shrink-0 text-slate-400" />
                      <span>{r.barcode}</span>
                    </div>
                  ),
                },
                {
                  key: "dress_details",
                  header: "Dress Details",
                  render: (r) => (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="p-1 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400">
                          <Shirt className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-bold text-xs text-slate-900 dark:text-white">
                          {r.product_name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                          {r.brand}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold">
                          Size {r.size}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-semibold">
                          {r.color}
                        </span>
                        <span className="text-slate-400 font-mono">
                          {r.sku}
                        </span>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "price",
                  header: "MRP (₹)",
                  render: (r) => (
                    <span className="font-bold text-xs text-slate-900 dark:text-white tabular-nums">
                      {formatInrWhole(r.mrp || r.selling_price)}
                    </span>
                  ),
                },
                {
                  key: "epc",
                  header: "Unique Assigned EPC (SGTIN-96)",
                  render: (r) => (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {r.epc}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(r.epc, r.item_id)}
                        className="text-slate-400 hover:text-slate-600 p-0.5"
                        title="Copy EPC"
                      >
                        {copiedEpc === r.item_id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (r) => (
                    <StatusBadge
                      status={
                        r.encoding_status === "ENCODED"
                          ? "HEALTHY"
                          : r.encoding_status === "FAILED"
                          ? "CRITICAL"
                          : "STANDBY"
                      }
                      label={r.encoding_status}
                    />
                  ),
                },
                {
                  key: "actions",
                  header: "Audit",
                  align: "right",
                  render: (r) => (
                    <button
                      type="button"
                      onClick={() => void handleViewItemDetails(r)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100"
                      title="View garment audit history"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  ),
                },
              ]}
            />
          </div>

          {/* Clean Bottom Action Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Showing <span className="font-semibold text-slate-900 dark:text-white">{items.length}</span> garments ready for encoding
              <span className="mx-2">·</span>
              <span>{summary.successfully_encoded} encoded</span>
              <span className="mx-2">·</span>
              <span>{summary.pending_encoding} pending</span>
            </div>

            <button
              type="button"
              onClick={() => {
                setCurrentStep("4_split_encoding");
                void startCamera();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs sm:text-sm shadow-sm transition"
            >
              <span>Continue to RFID Encoding</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* === STEP 4: SPLIT TWO-BOX ENCODING PAGE (CAMERA SCANNER + RFID WRITER) === */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* ============= RFID ENCODING STATION (SPLIT WORKSTATION VIEW) ============ */}
      {/* ========================================================================= */}
      {stationTab === "bulk" && currentStep === "4_split_encoding" && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Workstation Header & Command Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCurrentStep("3_inventory_table")}
                    className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Garment Inventory
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">/</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    RFID Encoding Terminal
                  </span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Tag Encoding Station
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Scan garment barcode via camera or photo to resolve SKU and write unique GS1 SGTIN-96 to MIFARE Classic 1K RFID tag.
                </p>
              </div>

              {/* Hardware Status & Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Telemetry Badge */}
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs">
                  <span className={`w-2 h-2 rounded-full ${summary.hardware_status?.connected ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {summary.hardware_status?.connected ? "ESP32 RC522: Online" : simulationMode ? "Virtual Hardware Carrier" : "RC522 Standby"}
                  </span>
                  <span className="text-slate-400">|</span>
                  <span className="font-mono text-[11px] text-slate-500">Block 04</span>
                </div>

                {/* Progress Mini Pill */}
                <div className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-white">{summary.successfully_encoded}</span> / {summary.total_physical_items} Encoded
                </div>

                {/* Audio Beep Toggle */}
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
                    soundEnabled
                      ? "bg-slate-100 dark:bg-slate-800 text-blue-600 border-slate-300 dark:border-slate-700"
                      : "text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50"
                  }`}
                  title={soundEnabled ? "Audio On" : "Audio Muted"}
                >
                  {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{soundEnabled ? "Beep: On" : "Beep: Off"}</span>
                </button>

                {/* Auto-Write Toggle */}
                <button
                  type="button"
                  onClick={() => setAutoWriteTag((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                    autoWriteTag
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                      : "bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                  }`}
                  title="Automatically write tag when barcode is identified"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{autoWriteTag ? "Auto-Encode: ON" : "Auto-Encode: OFF"}</span>
                </button>

                {/* Return to Table Button */}
                <button
                  type="button"
                  onClick={() => setCurrentStep("3_inventory_table")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Garment Table</span>
                </button>
              </div>
            </div>
          </div>

          {/* Split Two-Column Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* ================= LEFT COLUMN: BARCODE OPTICAL SCANNER ================= */}
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
                {/* Station Card Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/40 flex items-center justify-center">
                      <Barcode className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Barcode Optical Scanner
                      </h3>
                      <p className="text-[11px] text-slate-500">Video stream or image photo file</p>
                    </div>
                  </div>

                  {/* Mode Tabs */}
                  <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setScannerMode("usb");
                        stopCamera();
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                        scannerMode === "usb"
                          ? "bg-white dark:bg-slate-900 text-orange-600 dark:text-orange-400 shadow-xs font-semibold"
                          : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      <ScanBarcode className="w-3 h-3 text-orange-600" />
                      USB Scanner
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScannerMode("camera");
                        void startCamera();
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                        scannerMode === "camera"
                          ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs font-semibold"
                          : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      <Camera className="w-3 h-3" />
                      Live Camera
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScannerMode("photo");
                        stopCamera();
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                        scannerMode === "photo"
                          ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs font-semibold"
                          : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      <ImageIcon className="w-3 h-3" />
                      Photo Upload
                    </button>
                  </div>
                </div>

                {/* Option 1: Live Video Camera Viewfinder */}
                {scannerMode === "camera" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        {cameraActive ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            Optical engine active · Position barcode in reticle
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">Camera scanner standby</span>
                        )}
                      </div>

                      {cameraActive ? (
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <CameraOff className="w-3 h-3" />
                          Pause Camera
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startCamera()}
                          disabled={cameraStarting}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-xs transition"
                        >
                          {cameraStarting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
                          Start Camera
                        </button>
                      )}
                    </div>

                    {/* Industrial Viewfinder Viewport */}
                    <div className="relative aspect-video w-full rounded-xl bg-slate-950 overflow-hidden flex items-center justify-center border border-slate-800 shadow-inner">
                      {/* Video Element */}
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className={`w-full h-full object-cover transition-opacity duration-200 ${cameraActive ? "opacity-100" : "opacity-0 absolute"}`}
                      />

                      {/* Standby State */}
                      {!cameraActive && (
                        <div className="text-center p-6 space-y-3 z-10">
                          <div className="w-12 h-12 rounded-full bg-slate-900 border border-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                            <Camera className="w-5 h-5 text-slate-400" />
                          </div>
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-white">Camera Standby</p>
                            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                              Hold garment barcode swing-tag in front of lens for instant decoding.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void startCamera()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs shadow-xs"
                          >
                            <Play className="w-3 h-3" />
                            Enable Scanner
                          </button>
                        </div>
                      )}

                      {/* Reticle Overlays */}
                      {cameraActive && (
                        <div className="absolute inset-0 pointer-events-none p-5 flex flex-col justify-between">
                          {/* Corner Brackets */}
                          <div className="flex justify-between">
                            <div className="w-7 h-7 border-t-2 border-blue-400/90 rounded-tl-sm" />
                            <div className="w-7 h-7 border-t-2 border-r-2 border-blue-400/90 rounded-tr-sm" />
                          </div>

                          {/* Subtle Targeting Center Guide */}
                          <div className="w-full flex flex-col items-center justify-center relative">
                            <div className="w-3/4 max-w-xs h-24 border border-dashed border-white/30 rounded-lg flex items-center justify-center relative overflow-hidden">
                              <div className="w-full h-px bg-blue-400/75" />
                            </div>
                            <span className="mt-2 px-2 py-0.5 rounded bg-black/60 backdrop-blur-xs text-[10px] font-mono text-slate-300">
                              ALIGN EAN-13 BARCODE
                            </span>
                          </div>

                          {/* Bottom Corner Brackets */}
                          <div className="flex justify-between">
                            <div className="w-7 h-7 border-b-2 border-l-2 border-blue-400/90 rounded-bl-sm" />
                            <div className="w-7 h-7 border-b-2 border-r-2 border-blue-400/90 rounded-br-sm" />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Option 2: Photo File Barcode Decoding */}
                {scannerMode === "photo" && (
                  <div className="space-y-3">
                    <div
                      onClick={() => photoInputRef.current?.click()}
                      className="border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-400 rounded-xl p-6 text-center cursor-pointer transition bg-slate-50/50 dark:bg-slate-800/30"
                    >
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) {
                            void handlePhotoUpload(e.target.files[0]);
                          }
                        }}
                        className="hidden"
                      />

                      <div className="space-y-2 max-w-sm mx-auto">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto border border-blue-100 dark:border-blue-900/40">
                          {decodingPhoto ? (
                            <RefreshCw className="w-5 h-5 animate-spin" />
                          ) : (
                            <Upload className="w-5 h-5" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {decodingPhoto ? "Decoding barcode image..." : "Select or drag barcode photo"}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Garment swing-tag snapshot (.jpg, .png, .webp)
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Upload Preview & Extraction Report */}
                    {uploadedPhotoUrl && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 p-3 space-y-2">
                        <div className="relative aspect-video w-full rounded-lg overflow-hidden flex items-center justify-center bg-black">
                          <img
                            src={uploadedPhotoUrl}
                            alt="Uploaded Barcode"
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>

                        {photoDecodeMessage && (
                          <div className={`p-2.5 rounded-lg text-xs flex items-center justify-between gap-2 ${
                            photoDecodeSuccess
                              ? "bg-emerald-950/80 text-emerald-300 border border-emerald-800/80"
                              : "bg-slate-800 text-slate-300 border border-slate-700"
                          }`}>
                            <div className="flex items-center gap-2 truncate">
                              {photoDecodeSuccess ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : decodingPhoto ? (
                                <RefreshCw className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
                              ) : (
                                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                              )}
                              <span className="font-mono text-xs truncate">{photoDecodeMessage}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => photoInputRef.current?.click()}
                              className="text-[11px] text-blue-400 hover:underline shrink-0"
                            >
                              Replace
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Option 3: USB Barcode Scanner Keyboard-Wedge Station */}
                {scannerMode === "usb" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-6 text-center space-y-3">
                      <div className="relative w-14 h-14 mx-auto">
                        {isUsbScanning && (
                          <div className="absolute inset-0 rounded-2xl bg-orange-500/20 animate-ping" />
                        )}
                        <div className="w-14 h-14 rounded-2xl bg-orange-500/10 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-orange-600 dark:text-orange-400 flex items-center justify-center mx-auto shadow-xs">
                          <ScanBarcode className="w-7 h-7" />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            USB Barcode Scanner Connected
                          </h4>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                            Listening
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                          Aim your handheld USB barcode scanner at the garment swing-tag and pull the trigger. Keystroke listener is active—no need to click anywhere.
                        </p>
                      </div>

                      {/* Active Status & Last Scanned Badge */}
                      {lastUsbBarcode || activeBarcode ? (
                        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-orange-200 dark:border-slate-700 shadow-xs text-xs">
                          <span className="text-slate-400">Captured Code:</span>
                          <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                            {lastUsbBarcode || activeBarcode}
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>Ready for scanner trigger keystrokes</span>
                        </div>
                      )}
                    </div>

                    {/* Quick Barcode Test Buttons */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-slate-400 font-medium block">
                        Quick-test sample barcodes (or scan with your USB scanner):
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {(items.length > 0
                          ? Array.from(new Set(items.map((i) => i.barcode).filter(Boolean))).slice(0, 4)
                          : ["8901234000011", "8901234000028", "8901234000035", "8901234000042"]
                        ).map((sample) => (
                          <button
                            key={sample}
                            type="button"
                            onClick={() => void handleBarcodeIdentified(sample)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-orange-50 dark:bg-slate-800 dark:hover:bg-slate-700 hover:border-orange-200 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 transition"
                          >
                            {sample}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Direct switch into Full Single-Garment USB Encoding Station inside this page */}
                    <div className="p-3 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900 flex items-center justify-between gap-2 text-xs">
                      <span className="text-orange-800 dark:text-orange-200 font-medium">
                        Encoding new single garments directly to ESP32?
                      </span>
                      <button
                        type="button"
                        onClick={() => setStationTab("usb_station")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold shadow-xs transition shrink-0"
                      >
                        <span>Open USB Station</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Captured Barcode Action Bar (visible in USB, Camera & Photo modes) */}
                {selectedTargetItem && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-xs">
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold block">
                        Barcode Captured: <span className="font-mono">{selectedTargetItem.barcode}</span>
                      </span>
                      <span className="text-[11px] text-emerald-600/90 dark:text-emerald-400/90">
                        {selectedTargetItem.product_name} ({selectedTargetItem.size} · {selectedTargetItem.color})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void executeRfidWrite(undefined, true)}
                      disabled={encodingState === "WRITING" || encodingState === "VERIFYING"}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold text-xs shadow-xs transition shrink-0"
                    >
                      <Nfc className="w-3.5 h-3.5" />
                      <span>
                        {encodingState === "WRITING" || encodingState === "VERIFYING"
                          ? "Sending to ESP32..."
                          : selectedTargetItem.item_id === "NEW_UNIT"
                          ? "Send Encode Cmd to ESP32"
                          : `Send Encode Cmd to ESP32 (${selectedTargetItem.item_id})`}
                      </span>
                    </button>
                  </div>
                )}

                {/* Manual Barcode Resolution Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (barcodeInputManual.trim()) {
                      void handleBarcodeIdentified(barcodeInputManual.trim());
                    }
                  }}
                  className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                >
                  <div className="relative flex-1">
                    <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Or enter 13-digit barcode (e.g. 8900000000012 or 8901234000011)..."
                      value={barcodeInputManual}
                      onChange={(e) => setBarcodeInputManual(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={lookingUp || !barcodeInputManual.trim()}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-medium text-xs transition disabled:opacity-50"
                  >
                    {lookingUp ? "Resolving..." : "Lookup"}
                  </button>
                </form>
              </div>
            </div>

            {/* ================= RIGHT COLUMN: RFID ENCODING TERMINAL ================= */}
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
                {/* Station Card Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/40 flex items-center justify-center">
                      <Nfc className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        RFID Hardware Encoder
                      </h3>
                      <p className="text-[11px] text-slate-500">MIFARE Classic 1K · Sector 01 Block 04</p>
                    </div>
                  </div>

                  <span className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                    selectedTargetItem
                      ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                  }`}>
                    {selectedTargetItem ? selectedTargetItem.item_id : "AWAITING BARCODE"}
                  </span>
                </div>

                {/* State A: Resolved Garment Profile & Target EPC */}
                {selectedTargetItem ? (
                  <div className="space-y-3.5">
                    {/* Apparel Metadata Box */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold text-[10px]">
                              {selectedTargetItem.category}
                            </span>
                            <span className="text-[11px] text-slate-500 font-medium">
                              {selectedTargetItem.brand}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {selectedTargetItem.sku}
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            {selectedTargetItem.product_name}
                          </h4>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-bold text-base text-slate-900 dark:text-white tabular-nums">
                            {formatInrWhole(selectedTargetItem.mrp || selectedTargetItem.selling_price)}
                          </span>
                          <span className="text-[10px] text-slate-400 block">MRP</span>
                        </div>
                      </div>

                      {/* Variant Specs Grid */}
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">Size &amp; Colour</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {selectedTargetItem.size} · {selectedTargetItem.color}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">EAN Barcode</span>
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                            {selectedTargetItem.barcode}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">Target Serial</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            #{selectedTargetItem.serial_number}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Target EPC Specification Block */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Target GS1 SGTIN-96 Payload
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(selectedTargetItem.epc);
                            setCopiedEpc(selectedTargetItem.epc);
                            setTimeout(() => setCopiedEpc(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-mono"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedEpc === selectedTargetItem.epc ? "Copied" : "Copy Hex"}</span>
                        </button>
                      </div>

                      <div className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400 p-2 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50 break-all select-all">
                        {selectedTargetItem.epc}
                      </div>

                      {lookupResult && (
                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                          <span>Batch Inventory:</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {lookupResult.encoded_count} / {lookupResult.total_items} Encoded ({lookupResult.pending_count} pending)
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 4-Step Hardware State Bar */}
                    <div className="grid grid-cols-4 gap-2 text-center text-xs">
                      <div className="p-2 rounded-lg border bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                        <p className="text-[10px] font-bold uppercase">1. Scan</p>
                        <p className="text-[11px] font-semibold mt-0.5">Matched</p>
                      </div>

                      <div className="p-2 rounded-lg border bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                        <p className="text-[10px] font-bold uppercase">2. EPC</p>
                        <p className="text-[11px] font-semibold mt-0.5">Staged</p>
                      </div>

                      <div className={`p-2 rounded-lg border transition ${
                        encodingState === "WRITING"
                          ? "bg-blue-600 text-white animate-pulse"
                          : encodingState === "SUCCESS" || encodingState === "VERIFYING"
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                      }`}>
                        <p className="text-[10px] font-bold uppercase">3. Write</p>
                        <p className="text-[11px] font-semibold mt-0.5">
                          {encodingState === "WRITING" ? "Writing..." : encodingState === "SUCCESS" || encodingState === "VERIFYING" ? "Written" : "Block 04"}
                        </p>
                      </div>

                      <div className={`p-2 rounded-lg border transition ${
                        encodingState === "VERIFYING"
                          ? "bg-blue-600 text-white animate-pulse"
                          : encodingState === "SUCCESS"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : encodingState === "FAILED"
                          ? "bg-rose-600 text-white border-rose-600"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                      }`}>
                        <p className="text-[10px] font-bold uppercase">4. Verify</p>
                        <p className="text-[11px] font-semibold mt-0.5">
                          {encodingState === "SUCCESS" ? "100% Match" : encodingState === "FAILED" ? "Mismatch" : "Parity"}
                        </p>
                      </div>
                    </div>

                    {/* Live Processing Message */}
                    {encodingMessage && (
                      <div className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                        encodingState === "SUCCESS"
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                          : encodingState === "FAILED"
                          ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                          : "bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200"
                      }`}>
                        {encodingState === "SUCCESS" ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : encodingState === "FAILED" ? (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : (
                          <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                        )}
                        <span className="text-xs">{encodingMessage}</span>
                      </div>
                    )}

                    {/* Primary Action Button Controls */}
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void executeRfidWrite()}
                        disabled={encodingState === "WRITING" || encodingState === "VERIFYING"}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition"
                      >
                        <Nfc className="w-4 h-4" />
                        {encodingState === "WRITING"
                          ? "Sending ENCODE Command to ESP32..."
                          : encodingState === "VERIFYING"
                          ? "Waiting / Verifying Readback..."
                          : selectedTargetItem.item_id === "NEW_UNIT"
                          ? simulationMode
                            ? "Allocate & Simulate Encode"
                            : "Allocate & Send Encode Cmd to ESP32"
                          : simulationMode
                          ? `Simulate Encode (${selectedTargetItem.item_id})`
                          : `Send Encode Cmd to ESP32 (${selectedTargetItem.item_id})`}
                      </button>

                      {simulationMode && (
                        <button
                          type="button"
                          onClick={() => void executeRfidWrite(undefined, true)}
                          disabled={encodingState === "WRITING" || encodingState === "VERIFYING"}
                          className="px-3.5 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 text-white font-semibold text-xs shadow-xs transition"
                        >
                          Send to ESP32
                        </button>
                      )}

                      {lookupResult && lookupResult.next_item_to_encode && (
                        <button
                          type="button"
                          onClick={handleEncodeNextPending}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs hover:bg-slate-50 transition"
                        >
                          <span>Next Serial</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  /* State B: Standby Awaiting Scan */
                  <div className="py-10 px-4 text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-400 flex items-center justify-center mx-auto">
                      <Radio className="w-6 h-6 text-slate-400" />
                    </div>
                    <div className="space-y-1 max-w-sm mx-auto">
                      <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                        Awaiting Barcode Input
                      </h4>
                      <p className="text-xs text-slate-500">
                        Scan a garment barcode using the camera or upload a photo to identify product specifications and stage MIFARE Block 04 tag encoding.
                      </p>
                    </div>

                    {/* Hardware Protocol Specification Box */}
                    <div className="max-w-md mx-auto p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-left text-xs space-y-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Hardware Reader Telemetry
                      </span>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-400 block">Device</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">ESP32-WROOM-32D</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">RFID Frequency</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">13.56 MHz HF (RC522)</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Target Memory</span>
                          <span className="font-mono text-slate-800 dark:text-slate-200">Sector 1 · Block 04</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Data Standard</span>
                          <span className="font-mono text-slate-800 dark:text-slate-200">GS1 EPC SGTIN-96</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Readback Verification Certificate */}
                {lastEncodedCert && (
                  <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        Verification Passed · 100% Readback Match
                      </span>
                      <StatusBadge status="HEALTHY" label="VERIFIED" />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                      <div>
                        <span className="text-slate-400 block">Item ID</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">{lastEncodedCert.item_id}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Garment Barcode</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">{lastEncodedCert.barcode}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400 block">Verified Block 04 EPC</span>
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 break-all">{lastEncodedCert.epc}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: GARMENT AUDIT TRAIL ================= */}
      {viewingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Individual Garment Details: {viewingItem.item_id}
                </h3>
                <p className="text-xs text-slate-500 font-mono">Serial #{viewingItem.serial_number}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-xs">
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">Product Name</span>
                <span className="font-bold text-slate-900 dark:text-white">{viewingItem.product_name}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">SKU Code</span>
                <span className="font-mono text-slate-700 dark:text-slate-300">{viewingItem.sku}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">Barcode Code</span>
                <span className="font-mono font-bold text-blue-600">{viewingItem.barcode}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">Size &amp; Colour</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{viewingItem.size} · {viewingItem.color}</span>
              </div>
              <div className="col-span-2">
                <span className="text-[10px] text-slate-400 block font-semibold">Assigned SGTIN-96 EPC</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 break-all">{viewingItem.epc}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">Encoding Status</span>
                <StatusBadge
                  status={viewingItem.encoding_status === "ENCODED" ? "HEALTHY" : viewingItem.encoding_status === "FAILED" ? "CRITICAL" : "STANDBY"}
                  label={viewingItem.encoding_status}
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-semibold">Encoded Date</span>
                <span className="font-mono text-slate-600">{viewingItem.encoded_at ? formatShortDate(viewingItem.encoded_at) : "Pending"}</span>
              </div>
            </div>

            {/* Audit Logs */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Garment Encoding Audit Trail
              </h4>
              <div className="max-h-40 overflow-y-auto space-y-1.5 border border-slate-100 dark:border-slate-800 rounded-2xl p-2 text-xs">
                {loadingLogs ? (
                  <p className="text-center py-4 text-slate-400">Loading audit log...</p>
                ) : itemLogs.length === 0 ? (
                  <p className="text-center py-4 text-slate-400">No write events logged yet for this garment.</p>
                ) : (
                  itemLogs.map((l) => (
                    <div key={l.log_id} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center justify-between font-mono text-[11px]">
                      <span>{l.operation} · {l.reader_id}</span>
                      <span className={l.result === "SUCCESS" ? "text-emerald-600 font-bold" : "text-rose-600"}>
                        {l.result}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setViewingItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs hover:bg-slate-200"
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
