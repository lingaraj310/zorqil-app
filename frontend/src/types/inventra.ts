export type UserRole = "manager" | "staff" | "cashier";

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface ZoneSummary {
  zone_id: string;
  name: string;
  floor_number: number;
  floor_label: string;
  zone_type: string;
  capacity: number;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  width: number;
  depth: number;
  color_hex: string;
  active_count: number;
  shirts_count: number;
  pants_count: number;
  other_count: number;
  health_status: "HEALTHY" | "LOW" | "CRITICAL" | "EMPTY";
}

export interface ZoneItem {
  epc: string;
  sku: string;
  name: string;
  category: string;
  size: string;
  color: string;
  selling_price: number;
  status: string;
  last_rssi: number | null;
  last_seen_at: string | null;
  is_simulated: boolean;
}

export interface DeviceStatus {
  device_id: string;
  name: string;
  device_type: string;
  hardware_model: string;
  firmware_version?: string;
  status: string;
  battery_pct: number | null;
  wifi_rssi: number | null;
  last_heartbeat_at: string | null;
}

export interface InventoryMovementRow {
  id: number;
  epc: string;
  sku: string;
  event_type: string;
  from_status?: string | null;
  to_status?: string | null;
  from_zone_id: string | null;
  to_zone_id: string | null;
  actor: string;
  reference_id?: string | null;
  notes: string;
  is_simulated: boolean;
  created_at: string;
}

export interface HourlyRevenuePoint {
  hour: number;
  label: string;
  revenue: number;
  orders: number;
}

export interface WeeklyRevenuePoint {
  date: string;
  label: string;
  pos_revenue: number;
  online_revenue: number;
  revenue: number;
  units: number;
}

export interface MonthlyFinancialPoint {
  month: number;
  label: string;
  pos_revenue: number;
  online_revenue: number;
  pos_profit: number;
  online_profit: number;
  revenue: number;
  profit: number;
  pos_units: number;
  online_units: number;
  units: number;
}

export interface ZoneReconciliationStat {
  zone_id: string;
  expected: number;
  scanned: number;
  matched: number;
  missing: number;
  misplaced: number;
  accuracy_pct: number;
}

export interface OnlineOrdersOverviewSummary {
  total_orders: number;
  total_revenue_inr: number;
  status_counts: {
    placed: number;
    packed: number;
    shipped: number;
    delivered: number;
    return_requested: number;
    restocked: number;
  };
  recent: Array<{
    id: number;
    external_order_id: string;
    platform_name: string;
    customer_name: string;
    customer_state: string;
    sku: string;
    product_name: string;
    epc: string | null;
    quantity: number;
    total_amount: number;
    status: string;
    ordered_at: string;
  }>;
}

export interface LiveActivityItem {
  id: string;
  kind: string;
  tone: "emerald" | "amber" | "orange" | "blue" | "violet";
  title: string;
  subtitle: string;
  timestamp: string;
}

export interface OverviewSummary {
  kpis: {
    total_tagged: number;
    on_floor: number;
    in_warehouse: number;
    sold: number;
    sold_today: number;
    return_in_transit: number;
    reserved_online: number;
    encoded_only: number;
    accuracy_pct: number;
    variance_units: number;
    zones_checked: number;
    unread_alerts: number;
    pos_revenue_inr: number;
    pos_invoice_count: number;
    revenue_today_inr: number;
    orders_today: number;
    avg_order_inr: number;
    open_returns: number;
    refunded_total_inr: number;
    restocked_count: number;
    last_scan_at: string | null;
  };
  hourly_revenue: HourlyRevenuePoint[];
  till_window_label: string;
  weekly_revenue: WeeklyRevenuePoint[];
  weekly_revenue_total: number;
  weekly_units_total: number;
  monthly_financials: MonthlyFinancialPoint[];
  online_orders_summary: OnlineOrdersOverviewSummary;
  zone_reconciliation: ZoneReconciliationStat[];
  live_activity: LiveActivityItem[];
  category_breakdown: Record<
    string,
    { on_floor: number; in_warehouse: number; sold: number; total: number }
  >;
  zones: ZoneSummary[];
  devices: DeviceStatus[];
  recent_movements: InventoryMovementRow[];
}

export interface ProductItem {
  sku: string;
  gtin_barcode: string;
  name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  fabric: string;
  cost_price: number;
  mrp_price: number;
  selling_price: number;
  hsn_code: string;
  gst_rate: number;
  low_stock_threshold: number;
  default_zone_id: string;
  on_floor_count: number;
  warehouse_count: number;
  sold_count: number;
}

export interface RfidTagItem {
  epc: string;
  sku: string;
  product_name: string;
  category: string;
  size: string;
  color: string;
  selling_price: number;
  status: string;
  current_zone_id: string;
  last_rssi: number | null;
  last_seen_at: string | null;
  encoded_at: string | null;
  is_simulated: boolean;
}

export interface ScanSessionItem {
  session_id: string;
  device_id: string;
  zone_id: string;
  staff_username: string;
  status: string;
  raw_read_count: number;
  unique_epc_count: number;
  duplicate_read_count: number;
  filtered_stray_count: number;
  is_simulated: boolean;
  started_at: string;
  ended_at: string | null;
}

export interface ObservationRow {
  id?: number;
  session_id?: string;
  device_id?: string;
  epc: string;
  sku?: string;
  zone_id: string;
  rssi_dbm: number;
  read_count: number;
  matched_known_tag: boolean;
  zone_mismatch: boolean;
  stray_filtered: boolean;
  is_simulated: boolean;
  observed_at_utc?: string;
}

export interface PosTransactionLine {
  id: number;
  sku: string;
  epc: string | null;
  product_name: string;
  hsn_code: string;
  quantity: number;
  unit_price: number;
  taxable_value: number;
  gst_rate: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  line_total: number;
}

export interface PosTransaction {
  id: number;
  invoice_id: string;
  idempotency_key: string;
  pos_vendor: string;
  source_channel: string;
  event_type: string;
  payment_method: string;
  customer_name: string;
  customer_state: string;
  subtotal_taxable: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  total_amount: number;
  cashier_username: string;
  is_simulated: boolean;
  completed_at_utc: string;
  items: PosTransactionLine[];
}

export interface ReconciliationSummary {
  total_expected: number;
  total_scanned_present: number;
  matched_count: number;
  missing_count: number;
  misplaced_count: number;
  overall_accuracy_pct: number;
  pilot_target_pct: number;
  pilot_pass: boolean;
  per_zone: Array<{
    zone_id: string;
    expected: number;
    scanned: number;
    matched: number;
    missing: number;
    misplaced: number;
    accuracy_pct: number;
  }>;
  missing_items: Array<{
    epc: string;
    sku: string;
    name: string;
    expected_zone: string;
    last_seen_at: string | null;
  }>;
  misplaced_items: Array<{
    epc: string;
    sku: string;
    name: string;
    expected_zone: string;
    scanned_zone: string;
    rssi_dbm: number;
  }>;
}

export interface InStoreReturn {
  id: number;
  return_ref: string;
  invoice_id: string;
  epc: string;
  sku: string;
  reason: string;
  condition: string;
  refund_amount: number;
  status: string;
  restocked_zone_id: string | null;
  is_simulated: boolean;
  created_at: string;
  received_at: string | null;
}

export interface OnlineOrder {
  id: number;
  external_order_id: string;
  platform_name: string;
  customer_name: string;
  customer_state: string;
  sku: string;
  epc: string | null;
  quantity: number;
  total_amount: number;
  status: string;
  is_simulated: boolean;
  ordered_at: string;
  updated_at: string;
}

export interface StockAlertItem {
  id: number;
  alert_type: string;
  severity: string;
  title: string;
  message: string;
  sku: string | null;
  zone_id: string | null;
  acknowledged: boolean;
  is_simulated: boolean;
  created_at: string;
}

export interface StoreSettings {
  store_name: string;
  store_gstin: string;
  store_state: string;
  currency_symbol: string;
  category_low_stock_threshold: number;
  sku_low_stock_threshold: number;
  min_rssi_threshold_dbm: number;
  splash_duration_ms: number;
  default_theme: string;
  pos_vendor_name: string;
  pos_reader_model: string;
  handheld_reader_model: string;
  env_mode: string;
}

export interface ReportPreview {
  report_type: string;
  title?: string;
  currency?: string;
  include_simulated: boolean;
  store_gstin: string;
  store_name: string;
  store_state: string;
  row_count: number;
  rows: Record<string, unknown>[];
}

export interface LiveWsEvent {
  type: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

// =========================================================================
// ESP32 RC522 (13.56 MHz HF) Hardware Prototype Integration Types
// =========================================================================

export interface HardwareScanRecord {
  id: string;
  device_id: string;
  rfid_uid: string;
  compact_uid: string;
  uid_bytes?: number | null;
  item_id?: string | null;
  sku?: string;
  gtin_barcode?: string | null;
  product_code: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  fabric?: string;
  price: number;
  mrp?: number;
  tag_status?: string;
  assigned_zone: string;
  scan_time: string;
  scan_status: "MATCHED" | "UNKNOWN_TAG" | "DUPLICATE";
  is_duplicate: boolean;
  read_count: number;
  memory_block: number;
  hardware_model: string;
  operating_frequency: string;
  tag_type: string;
}

export interface ManualCapturedUid {
  capture_id: string;
  device_id: string;
  rfid_uid: string;
  compact_uid: string;
  uid_bytes: number;
  zone_id: string;
  detected_at: string;
  already_registered: boolean;
  existing_sku?: string | null;
  existing_item_id?: string | null;
  existing_product_name?: string | null;
  existing_status?: string | null;
}

export interface ManualStoreResponse {
  status: string;
  device_id: string;
  item_id: string;
  rfid_uid: string;
  compact_uid: string;
  uid_bytes: number;
  sku: string;
  product_code: string;
  gtin_barcode: string;
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  fabric: string;
  price: number;
  selling_price: number;
  mrp_price: number;
  assigned_zone: string;
  tag_status: string;
  encoded_at: string;
  message: string;
}

export interface HardwareStatus {
  device_id: string;
  esp32_status: "Connected" | "Standby" | "Disconnected";
  rfid_reader_status: "Ready" | "Not Detected";
  wifi_status: "Connected" | "Disconnected";
  wifi_ssid: string | null;
  wifi_rssi_dbm: number | null;
  ip_address?: string | null;
  hardware_model: string;
  operating_frequency: string;
  memory_architecture: string;
  firmware_version: string;
  oled_display_status: string;
  indicator_led: string;
  current_mode?: string;
  scan_status: "Waiting" | "Scanning" | "Tag Detected";
  encoding_status?: string;
  active_zone: string;
  last_rfid_uid?: string | null;
  last_product_code?: string | null;
  last_item_id?: string | null;
  last_communication_at: string | null;
  last_communication_seconds_ago: number;
  active_command?: Record<string, unknown> | null;
}

export interface HardwareSummary {
  total_scan_events: number;
  unique_products_detected: number;
  unique_rfid_tags_detected: number;
  duplicate_reads: number;
  unknown_rfid_tags: number;
}

export interface HardwareEncodeResult {
  status: string;
  device_id: string;
  rfid_uid: string;
  compact_uid: string;
  product_code: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  price: number;
  sku: string;
  assigned_zone: string;
  memory_block: number;
  verification_status: string;
  encoded_at: string;
  hardware_model: string;
  tag_type: string;
  message: string;
}

export interface DemoGarmentOption {
  sku: string;
  barcode: string;
  name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  price: number;
  mrp: number;
  epc: string;
  item_id?: string | null;
  encoding_status?: string;
}

// =========================================================================
// RFID Garment Encoding Page Types (Supplier Upload, EPC Generation, Handheld)
// =========================================================================

export interface SupplierRow {
  supplier_name: string;
  po_number: string;
  brand: string;
  product_name: string;
  category: string;
  sku: string;
  barcode: string;
  size: string;
  colour: string;
  mrp: number;
  purchase_price: number;
  quantity: number;
  validation_status: "VALID" | "WARNING" | "ERROR";
  validation_notes?: string | null;
}

export interface SupplierPreviewResult {
  overall_status: "PASSED" | "HAS_WARNINGS" | "FAILED";
  file_name: string;
  file_size_bytes: number;
  total_rows: number;
  total_physical_units: number;
  error_count: number;
  warning_count: number;
  errors: string[];
  warnings: string[];
  rows: SupplierRow[];
}

export interface EncodingSummary {
  total_products: number;
  total_physical_items: number;
  epcs_generated: number;
  successfully_encoded: number;
  pending_encoding: number;
  encoding_failed: number;
  remaining_items: number;
  encoding_progress_pct: number;
  hardware_status: {
    device_id: string;
    connected: boolean;
    status: string;
    model: string;
    simulation_available: boolean;
  };
}

export interface EncodingGarmentItem {
  item_id: string;
  sku: string;
  barcode: string;
  epc: string;
  encoding_status: "PENDING" | "ENCODED" | "FAILED";
  serial_number: number;
  encoded_at: string | null;
  device_id: string | null;
  last_error: string | null;
  created_at: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  selling_price: number;
  mrp: number;
  cost_price: number;
}

export interface BarcodeLookupResult {
  barcode: string;
  product: {
    sku: string;
    name: string;
    brand: string;
    category: string;
    size: string;
    color: string;
    mrp: number;
    selling_price: number;
  };
  total_items: number;
  pending_count: number;
  encoded_count: number;
  failed_count: number;
  next_item_to_encode: {
    item_id: string;
    epc: string;
    encoding_status: string;
  } | null;
  items: Array<{
    item_id: string;
    epc: string;
    encoding_status: string;
    encoded_at: string | null;
  }>;
}



