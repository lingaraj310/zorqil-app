import { apiDownloadBlob, apiRequest } from "./httpClient";
import type {
  AuthUser,
  BarcodeLookupResult,
  DeviceStatus,
  EncodingGarmentItem,
  EncodingSummary,
  HardwareEncodeResult,
  HardwareScanRecord,
  HardwareStatus,
  HardwareSummary,
  InStoreReturn,
  InventoryMovementRow,
  LoginResponse,
  ManualCapturedUid,
  ManualStoreResponse,
  ObservationRow,
  OnlineOrder,
  OverviewSummary,
  PosTransaction,
  ProductItem,
  ReconciliationSummary,
  ReportPreview,
  RfidTagItem,
  ScanSessionItem,
  StockAlertItem,
  StoreSettings,
  SupplierPreviewResult,
  SupplierRow,
  ZoneItem,
  ZoneSummary,
} from "../types/inventra";

export const endpoints = {
  health: () =>
    apiRequest<{
      status: string;
      service: string;
      env_mode: string;
      database_dialect: string;
      ws_clients: number;
    }>("/api/v1/health"),

  login: (username: string, password: string) =>
    apiRequest<LoginResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  me: () => apiRequest<AuthUser>("/api/v1/auth/me"),

  users: () => apiRequest<AuthUser[]>("/api/v1/auth/users"),

  createUser: (payload: {
    username: string;
    full_name: string;
    password: string;
    role: string;
  }) =>
    apiRequest<AuthUser>("/api/v1/auth/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: number,
    payload: { full_name?: string; role?: string; is_active?: boolean; password?: string }
  ) =>
    apiRequest<AuthUser>(`/api/v1/auth/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  overview: (includeSimulated = true) =>
    apiRequest<OverviewSummary>(
      `/api/v1/inventory/overview?include_simulated=${includeSimulated}`
    ),

  catalog: (category = "", search = "") => {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (search) params.set("search", search);
    const qs = params.toString();
    return apiRequest<ProductItem[]>(`/api/v1/inventory/catalog${qs ? `?${qs}` : ""}`);
  },

  createProduct: (payload: Record<string, unknown>) =>
    apiRequest<ProductItem>("/api/v1/inventory/catalog", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  zones: (includeSimulated = true) =>
    apiRequest<ZoneSummary[]>(
      `/api/v1/inventory/zones?include_simulated=${includeSimulated}`
    ),

  zoneItems: (zoneId: string) =>
    apiRequest<ZoneItem[]>(`/api/v1/inventory/zones/${encodeURIComponent(zoneId)}/items`),

  reconciliation: (includeSimulated = true) =>
    apiRequest<ReconciliationSummary>(
      `/api/v1/inventory/reconciliation?include_simulated=${includeSimulated}`
    ),

  warehouseStock: () =>
    apiRequest<ZoneItem[] | { zone_id: string; count: number; items: ZoneItem[] }>("/api/v1/inventory/warehouse"),

  transferWarehouse: (epcs: string[], target_zone_id: string) =>
    apiRequest<{ moved_count: number; moved: Array<Record<string, string>> }>(
      "/api/v1/inventory/warehouse/transfer",
      {
        method: "POST",
        body: JSON.stringify({ epcs, target_zone_id }),
      }
    ),

  alerts: (onlyUnread = false) =>
    apiRequest<StockAlertItem[]>(`/api/v1/inventory/alerts?only_unread=${onlyUnread}`),

  ackAlert: (alertId: number) =>
    apiRequest<StockAlertItem>(`/api/v1/inventory/alerts/${alertId}/ack`, {
      method: "POST",
    }),

  movements: (limit = 50) =>
    apiRequest<InventoryMovementRow[]>(`/api/v1/inventory/movements?limit=${limit}`),

  rfidTags: (status = "", zoneId = "", search = "") => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (zoneId) p.set("zone_id", zoneId);
    if (search) p.set("search", search);
    const qs = p.toString();
    return apiRequest<RfidTagItem[]>(`/api/v1/rfid/tags${qs ? `?${qs}` : ""}`);
  },

  encodeTags: (payload: {
    sku: string;
    zone_id: string;
    epc?: string | null;
    status: string;
    count: number;
    is_simulated?: boolean;
  }) =>
    apiRequest<{
      encoded_count: number;
      tags: Array<{ epc: string; sku: string; status: string; zone_id: string }>;
    }>("/api/v1/rfid/encode", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  scanSessions: () => apiRequest<ScanSessionItem[]>("/api/v1/rfid/scan-sessions"),

  startScanSession: (device_id: string, zone_id: string, is_simulated = false) =>
    apiRequest<ScanSessionItem>("/api/v1/rfid/scan-sessions", {
      method: "POST",
      body: JSON.stringify({ device_id, zone_id, is_simulated }),
    }),

  closeScanSession: (sessionId: string) =>
    apiRequest<ScanSessionItem>(
      `/api/v1/rfid/scan-sessions/${encodeURIComponent(sessionId)}/close`,
      { method: "POST" }
    ),

  observations: (sessionId = "", limit = 80) => {
    const p = new URLSearchParams({ limit: String(limit) });
    if (sessionId) p.set("session_id", sessionId);
    return apiRequest<ObservationRow[]>(`/api/v1/rfid/observations?${p.toString()}`);
  },

  postObservations: (payload: {
    device_id: string;
    reader_model?: string;
    session_id: string;
    batch_id: string;
    zone_id: string;
    source_mode?: "PHYSICAL_HARDWARE" | "SIMULATION";
    observations: Array<{ epc: string; rssi_dbm: number; read_count?: number }>;
  }) =>
    apiRequest<Record<string, unknown>>("/api/v1/rfid/observations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  posTransactions: () => apiRequest<PosTransaction[]>("/api/v1/pos/transactions"),

  posCheckout: (payload: {
    epcs: string[];
    skus?: Array<{ sku: string; quantity: number }>;
    payment_method: string;
    customer_name: string;
    customer_state: string;
    is_simulated?: boolean;
  }) =>
    apiRequest<PosTransaction>("/api/v1/pos/checkout", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  returnsList: () => apiRequest<InStoreReturn[]>("/api/v1/returns"),

  createReturn: (payload: {
    invoice_id: string;
    epc: string;
    reason: string;
    condition: string;
    is_simulated?: boolean;
  }) =>
    apiRequest<InStoreReturn>("/api/v1/returns", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  receiveReturn: (returnId: number, target_zone_id: string) =>
    apiRequest<InStoreReturn>(`/api/v1/returns/${returnId}/receive`, {
      method: "POST",
      body: JSON.stringify({ target_zone_id }),
    }),

  onlineOrders: () => apiRequest<OnlineOrder[]>("/api/v1/online-orders"),

  syncOnlineOrder: (payload: {
    external_order_id: string;
    platform_name: string;
    customer_name: string;
    customer_state: string;
    sku: string;
    quantity: number;
    is_simulated?: boolean;
  }) =>
    apiRequest<OnlineOrder>("/api/v1/online-orders/sync", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateOnlineOrderStatus: (orderId: number, status: string, target_zone_id = "G1-SHIRTS") =>
    apiRequest<OnlineOrder>(`/api/v1/online-orders/${orderId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, target_zone_id }),
    }),

  reportPreview: (reportType: string, includeSimulated = false) =>
    apiRequest<ReportPreview>(
      `/api/v1/reports/preview?report_type=${encodeURIComponent(
        reportType
      )}&include_simulated=${includeSimulated}`
    ),

  downloadReportCsv: (reportType: string, includeSimulated = false) =>
    apiDownloadBlob(
      `/api/v1/reports/export/csv?report_type=${encodeURIComponent(
        reportType
      )}&include_simulated=${includeSimulated}`,
      `zorqil_${reportType}.csv`
    ),

  downloadReportPdf: (reportType: string, includeSimulated = false) =>
    apiDownloadBlob(
      `/api/v1/reports/export/pdf?report_type=${encodeURIComponent(
        reportType
      )}&include_simulated=${includeSimulated}`,
      `Zorqil_Statutory_${reportType}.pdf`
    ),

  downloadReportXlsx: (includeSimulated = false) =>
    apiDownloadBlob(
      `/api/v1/reports/export/xlsx?include_simulated=${includeSimulated}`,
      "zorqil_statutory_tax_audit.xlsx"
    ),

  downloadReportGstr1Json: (includeSimulated = false) =>
    apiDownloadBlob(
      `/api/v1/reports/export/gstr1-json?include_simulated=${includeSimulated}`,
      "Zorqil_GSTR1.json"
    ),

  settings: () => apiRequest<StoreSettings>("/api/v1/settings"),

  updateSettings: (payload: Partial<StoreSettings>) =>
    apiRequest<StoreSettings>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deviceStatus: () => apiRequest<DeviceStatus[]>("/api/v1/devices/status"),

  pairDevice: (payload: {
    device_id: string;
    name: string;
    device_type: "HANDHELD_ESP32" | "POS_COUNTER";
    hardware_model: string;
    firmware_version?: string;
  }) =>
    apiRequest<DeviceStatus>("/api/v1/devices/pair", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  pingDevice: (deviceId: string, batteryPct = 95, wifiRssi = -52) =>
    apiRequest<DeviceStatus>(
      `/api/v1/devices/${encodeURIComponent(
        deviceId
      )}/heartbeat?battery_pct=${batteryPct}&wifi_rssi=${wifiRssi}`,
      { method: "POST" }
    ),

  unpairDevice: (deviceId: string) =>
    apiRequest<{ deleted: boolean; device_id: string }>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}`,
      { method: "DELETE" }
    ),

  simHandheldSweep: (zone_id = "G1-SHIRTS", tag_count = 12, include_stray_noise = true) =>
    apiRequest<Record<string, unknown>>("/api/v1/sim/handheld-sweep", {
      method: "POST",
      body: JSON.stringify({ zone_id, tag_count, include_stray_noise }),
    }),

  simPosSale: (count = 1, payment_method = "UPI") =>
    apiRequest<{ invoice_id: string; total_amount: number; is_simulated: boolean }>(
      "/api/v1/sim/pos-sale",
      {
        method: "POST",
        body: JSON.stringify({ count, payment_method }),
      }
    ),

  simOnlineOrder: () =>
    apiRequest<OnlineOrder>("/api/v1/sim/online-order", { method: "POST" }),

  simPurge: () =>
    apiRequest<Record<string, number>>("/api/v1/sim/purge", { method: "POST" }),

  // ESP32-WROOM-32D + RC522 (13.56 MHz HF) Hardware Prototype Endpoints
  hardwareStatus: () => apiRequest<HardwareStatus>("/api/rfid/status"),

  hardwareScan: (payload: {
    device_id?: string;
    rfid_uid: string;
    product_code?: string;
    event_type?: string;
    zone_id?: string;
  }) =>
    apiRequest<HardwareScanRecord>("/api/rfid/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  hardwareEncode: (payload: {
    device_id?: string;
    rfid_uid: string;
    product_code: string;
    event_type?: string;
    zone_id?: string;
  }) =>
    apiRequest<HardwareEncodeResult>("/api/rfid/encode", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  hardwareSummary: () => apiRequest<HardwareSummary>("/api/rfid/summary"),

  hardwareHistory: (params?: { date?: string; zone?: string; product?: string; status?: string }) => {
    const p = new URLSearchParams();
    if (params?.date) p.set("date", params.date);
    if (params?.zone) p.set("zone", params.zone);
    if (params?.product) p.set("product", params.product);
    if (params?.status) p.set("status", params.status);
    const qs = p.toString();
    return apiRequest<{ total: number; summary: HardwareSummary; scans: HardwareScanRecord[] }>(
      `/api/rfid/history${qs ? `?${qs}` : ""}`
    );
  },

  hardwareEncodeHistory: () => apiRequest<HardwareEncodeResult[]>("/api/rfid/encode-history"),

  hardwareClearHistory: () =>
    apiRequest<{ status: string; summary: HardwareSummary }>("/api/rfid/clear-history", {
      method: "POST",
    }),

  hardwareDemoGarments: () =>
    apiRequest<{ total: number; garments: import("../types/inventra").DemoGarmentOption[] }>(
      "/api/rfid/demo-garments"
    ),

  hardwareSimulateScan: (options?: {
    sampleIndex?: number;
    sku?: string;
    itemId?: string;
    barcode?: string;
    epc?: string;
    zoneId?: string;
    unknownTag?: boolean;
    randomGarment?: boolean;
  }) => {
    const p = new URLSearchParams();
    if (options?.sampleIndex !== undefined) p.set("sample_index", String(options.sampleIndex));
    if (options?.sku) p.set("sku", options.sku);
    if (options?.itemId) p.set("item_id", options.itemId);
    if (options?.barcode) p.set("barcode", options.barcode);
    if (options?.epc) p.set("epc", options.epc);
    if (options?.zoneId) p.set("zone_id", options.zoneId);
    if (options?.unknownTag) p.set("unknown_tag", "true");
    if (options?.randomGarment) p.set("random_garment", "true");
    const qs = p.toString();
    return apiRequest<HardwareScanRecord>(`/api/rfid/simulate-scan${qs ? `?${qs}` : ""}`, {
      method: "POST",
    });
  },

  hardwareHeartbeat: (payload: { device_id?: string; wifi_rssi?: number; status?: string }) =>
    apiRequest<{ status: string; hardware: HardwareStatus }>("/api/rfid/heartbeat", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // ESP32 Physical Device Command Queue Endpoints
  esp32Status: () => apiRequest<HardwareStatus>("/api/device/status"),

  deviceEnqueueCommand: (payload: {
    device_id?: string;
    command_type: "ENCODE" | "START_SCAN" | "STOP_SCAN" | "BUZZ";
    product_code?: string;
    zone_id?: string;
    timeout_seconds?: number;
  }) =>
    apiRequest<{ status: string; command_id: string; command: Record<string, unknown> }>(
      "/api/device/commands/enqueue",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  devicePollCommands: (deviceId = "ESP32_TEAM6_001") =>
    apiRequest<{ has_command: boolean; command?: Record<string, unknown>; device_mode?: string }>(
      `/api/device/commands?device_id=${encodeURIComponent(deviceId)}`
    ),

  deviceCommandResult: (payload: {
    command_id: string;
    device_id?: string;
    status: "SUCCESS" | "FAILED" | "TIMEOUT";
    rfid_uid?: string;
    product_code?: string;
    readback_verified?: boolean;
    error_message?: string | null;
  }) =>
    apiRequest<{ status: string; command_id: string; certificate?: HardwareEncodeResult }>(
      "/api/device/command-result",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  // =========================================================================
  // RFID Garment Encoding Page API Endpoints
  // =========================================================================
  encodingSummary: () => apiRequest<EncodingSummary>("/api/v1/encoding/summary"),

  encodingPreviewFile: (formData: FormData) =>
    apiRequest<SupplierPreviewResult>("/api/v1/encoding/preview-file", {
      method: "POST",
      body: formData,
    }),

  encodingImportFile: (formData: FormData) =>
    apiRequest<{
      status: string;
      purchase_order_id: number;
      purchase_order_number: string;
      supplier_name: string;
      total_products: number;
      total_physical_items: number;
      epcs_generated: number;
      message: string;
    }>("/api/v1/encoding/import-file", {
      method: "POST",
      body: formData,
    }),

  encodingImportDataset: (payload: {
    supplier_name?: string;
    po_number?: string;
    epc_scheme?: string;
    company_prefix?: string;
    rows: SupplierRow[];
  }) =>
    apiRequest<{
      status: string;
      purchase_order_id: number;
      purchase_order_number: string;
      supplier_name: string;
      total_products: number;
      total_physical_items: number;
      epcs_generated: number;
      message: string;
    }>("/api/v1/encoding/import-dataset", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  encodingItems: (params?: {
    status?: string;
    barcode?: string;
    sku?: string;
    search?: string;
    category?: string;
    brand?: string;
    page?: number;
    page_size?: number;
  }) => {
    const p = new URLSearchParams();
    if (params?.status) p.set("status", params.status);
    if (params?.barcode) p.set("barcode", params.barcode);
    if (params?.sku) p.set("sku", params.sku);
    if (params?.search) p.set("search", params.search);
    if (params?.category) p.set("category", params.category);
    if (params?.brand) p.set("brand", params.brand);
    if (params?.page) p.set("page", String(params.page));
    if (params?.page_size) p.set("page_size", String(params.page_size));
    const qs = p.toString();
    return apiRequest<{
      total: number;
      page: number;
      page_size: number;
      total_pages: number;
      items: EncodingGarmentItem[];
    }>(`/api/v1/encoding/items${qs ? `?${qs}` : ""}`);
  },

  encodingBarcodeLookup: (barcode: string) =>
    apiRequest<BarcodeLookupResult>(
      `/api/v1/encoding/barcode-lookup?barcode=${encodeURIComponent(barcode)}`
    ),

  encodingEncodeItem: (payload: {
    item_id: string;
    reader_id?: string;
    force_simulation?: boolean;
    tid?: string;
  }) =>
    apiRequest<{
      status: string;
      item_id: string;
      sku: string;
      product_name: string;
      brand: string;
      size: string;
      color: string;
      barcode: string;
      epc: string;
      verification_result: string;
      encoded_at: string;
      reader_id: string;
      message: string;
    }>("/api/v1/encoding/encode-item", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  encodingRetryItem: (item_id: string, reason?: string) =>
    apiRequest<{ status: string; item_id: string; encoding_status: string }>(
      "/api/v1/encoding/retry-item",
      {
        method: "POST",
        body: JSON.stringify({ item_id, reason }),
      }
    ),

  encodingLogs: (limit = 50) =>
    apiRequest<
      Array<{
        log_id: number;
        item_id: string;
        epc: string;
        barcode: string;
        reader_id: string;
        operation: string;
        result: string;
        error_message?: string;
        timestamp: string;
      }>
    >(`/api/v1/encoding/logs?limit=${limit}`),

  encodingLoadSample: () =>
    apiRequest<{
      status: string;
      purchase_order_id: number;
      purchase_order_number: string;
      supplier_name: string;
      total_products: number;
      total_physical_items: number;
      epcs_generated: number;
      message: string;
    }>("/api/v1/encoding/load-sample", { method: "POST" }),

  encodingReset: () =>
    apiRequest<{ status: string; message: string }>("/api/v1/encoding/reset", {
      method: "POST",
    }),

  // =========================================================================
  // SINGLE-GARMENT RFID ENCODING STATION (USB BARCODE SCANNER)
  // =========================================================================
  inventoryBarcode: (barcode: string) =>
    apiRequest<ProductItem>(`/api/v1/inventory/barcode/${encodeURIComponent(barcode)}`),

  stationPrepareGarment: (payload: { barcode: string; device_id?: string; zone_id?: string }) =>
    apiRequest<{
      status: string;
      item_id: string;
      command_id: string;
      barcode: string;
      device_id: string;
      target_zone: string;
      identifier_to_write: string;
      memory_block: number;
      stage: string;
      product: ProductItem;
      created_at: string;
    }>("/api/v1/encoding/station/prepare-garment", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  stationRetryGarment: (payload: { item_id: string; device_id?: string }) =>
    apiRequest<{
      status: string;
      item_id: string;
      command_id: string;
      barcode: string;
      device_id: string;
      stage: string;
    }>("/api/v1/encoding/station/retry-garment", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  stationSimulateEncode: (payload: {
    item_id: string;
    command_id?: string;
    device_id?: string;
    simulate_failure?: boolean;
    simulated_uid?: string;
    error_message?: string;
  }) =>
    apiRequest<Record<string, unknown>>("/api/v1/encoding/station/simulate-encode", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  stationHistory: (limit = 25) =>
    apiRequest<
      Array<{
        item_id: string;
        sku: string;
        barcode: string;
        epc: string;
        encoding_status: string;
        serial_number: number;
        device_id?: string;
        last_error?: string | null;
        encoded_at?: string | null;
        created_at: string;
        product_name: string;
        brand: string;
        category: string;
        size: string;
        color: string;
        price: number;
      }>
    >(`/api/v1/encoding/station/history?limit=${limit}`),

  stationCommandStatus: (commandId: string) =>
    apiRequest<{
      command_id: string;
      command_status: string;
      item_id?: string | null;
      item_encoding_status?: string | null;
      rfid_uid?: string | null;
      readback_verified: boolean;
      error_message?: string | null;
      delivered_at?: string | null;
      completed_at?: string | null;
    }>(`/api/v1/encoding/station/command-status/${encodeURIComponent(commandId)}`),

  // =========================================================================
  // MANUAL UID-ONLY GARMENT ENCODING (ESP32 FACTORY UID + FORM)
  // =========================================================================
  encodingCaptureUid: (payload: { device_id?: string; rfid_uid: string; zone_id?: string }) =>
    apiRequest<{ status: string } & ManualCapturedUid>("/api/rfid/encoding-uid", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  encodingManualSession: (payload: { active: boolean; device_id?: string }) =>
    apiRequest<{
      active: boolean;
      device_mode: string;
      latest_uid: ManualCapturedUid | null;
    }>("/api/v1/encoding/manual/session", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  encodingManualLatestUid: () =>
    apiRequest<{
      active: boolean;
      captured: ManualCapturedUid | null;
      hardware: HardwareStatus;
    }>("/api/v1/encoding/manual/latest-uid"),

  encodingManualClearUid: () =>
    apiRequest<{ status: string }>("/api/v1/encoding/manual/clear-uid", {
      method: "POST",
    }),

  encodingManualStore: (payload: {
    rfid_uid: string;
    product_name: string;
    category: string;
    brand: string;
    size: string;
    color: string;
    fabric?: string;
    selling_price: number;
    mrp_price?: number;
    cost_price?: number;
    sku?: string;
    gtin_barcode?: string;
    hsn_code?: string;
    zone_id?: string;
    status?: string;
    device_id?: string;
  }) =>
    apiRequest<ManualStoreResponse>("/api/v1/encoding/manual/store", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

