import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  Link2,
  Monitor,
  Plus,
  Save,
  ScanLine,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { StatusBadge } from "../components/common/StatusBadge";
import { VoiceSettingsPanel } from "../components/settings/VoiceSettingsPanel";
import { useAuth } from "../context/AuthContext";
import { useLiveStream } from "../context/LiveStreamContext";
import { useTheme } from "../context/ThemeContext";
import type { AuthUser, DeviceStatus, StoreSettings } from "../types/inventra";
import { formatShortDate } from "../utils/format";

export const SettingsPage: React.FC = () => {
  const { user, settings, refreshSettings } = useAuth();
  const { wsConnected, eventTick } = useLiveStream();
  const { setTheme } = useTheme();

  const [form, setForm] = useState<StoreSettings | null>(settings);
  const [devices, setDevices] = useState<DeviceStatus[]>([]);
  const [handheldId, setHandheldId] = useState("esp32s3-handheld-01");
  const [posId, setPosId] = useState("pos-counter-01");
  const [idsInitialized, setIdsInitialized] = useState(false);

  const [autoPairOnSave, setAutoPairOnSave] = useState(true);
  const [autoSyncReads, setAutoSyncReads] = useState(true);

  const [extraPair, setExtraPair] = useState({
    device_id: "",
    name: "",
    device_type: "HANDHELD_ESP32" as "HANDHELD_ESP32" | "POS_COUNTER",
    hardware_model: "CHAFON MU910-M + ESP32-S3",
  });

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newUser, setNewUser] = useState({
    username: "",
    full_name: "",
    password: "",
    role: "staff",
  });

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isManager = user?.role === "manager";
  const canPair = user?.role === "manager" || user?.role === "staff";

  const loadDevices = useCallback(async () => {
    try {
      const list = await endpoints.deviceStatus();
      setDevices(list);
      if (!idsInitialized) {
        const hh = list.find((d) => d.device_type === "HANDHELD_ESP32");
        const pos = list.find((d) => d.device_type === "POS_COUNTER");
        if (hh) setHandheldId(hh.device_id);
        if (pos) setPosId(pos.device_id);
        setIdsInitialized(true);
      }
    } catch {
      // ignore if offline
    }
  }, [idsInitialized]);

  const loadUsers = useCallback(async () => {
    if (!isManager) return;
    try {
      const list = await endpoints.users();
      setUsers(list);
    } catch {
      // ignore if unauthorized
    }
  }, [isManager]);

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices, eventTick]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  if (!form) {
    return <div className="p-6 text-sm text-slate-500">Loading store settings...</div>;
  }

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const updated = await endpoints.updateSettings({
        store_name: form.store_name,
        store_gstin: form.store_gstin,
        store_state: form.store_state,
        category_low_stock_threshold: Number(form.category_low_stock_threshold),
        sku_low_stock_threshold: Number(form.sku_low_stock_threshold),
        min_rssi_threshold_dbm: Number(form.min_rssi_threshold_dbm),
        splash_duration_ms: Number(form.splash_duration_ms),
        default_theme: form.default_theme,
        pos_vendor_name: form.pos_vendor_name,
        pos_reader_model: form.pos_reader_model,
        handheld_reader_model: form.handheld_reader_model,
      });
      setForm(updated);
      if (updated.default_theme === "dark" || updated.default_theme === "light") {
        setTheme(updated.default_theme);
      }

      if (autoPairOnSave && canPair) {
        if (handheldId.trim()) {
          await endpoints.pairDevice({
            device_id: handheldId.trim(),
            name: "Primary Handheld UHF Scanner",
            device_type: "HANDHELD_ESP32",
            hardware_model: updated.handheld_reader_model || "CHAFON MU910-M + ESP32-S3",
          });
        }
        if (posId.trim()) {
          await endpoints.pairDevice({
            device_id: posId.trim(),
            name: "Billing Desk POS Reader",
            device_type: "POS_COUNTER",
            hardware_model: updated.pos_reader_model || "CHAFON CF-RU5102",
          });
        }
      }

      await refreshSettings();
      await loadDevices();
      setMsg(
        autoPairOnSave
          ? `Settings saved & paired hardware IDs (${handheldId.trim()}, ${posId.trim()}) connected to dashboard.`
          : "Store configuration & RFID thresholds saved."
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handlePairExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraPair.device_id.trim()) return;
    setMsg(null);
    try {
      const dev = await endpoints.pairDevice({
        device_id: extraPair.device_id.trim(),
        name: extraPair.name.trim() || `Hardware Node ${extraPair.device_id.trim()}`,
        device_type: extraPair.device_type,
        hardware_model: extraPair.hardware_model.trim() || "ESP32-S3 UHF Prototype",
      });
      setExtraPair({
        device_id: "",
        name: "",
        device_type: "HANDHELD_ESP32",
        hardware_model: "CHAFON MU910-M + ESP32-S3",
      });
      await loadDevices();
      setMsg(`Paired hardware '${dev.device_id}' — live packets from this ID will now update the dashboard.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to pair device ID");
    }
  };

  const handlePingDevice = async (deviceId: string) => {
    setMsg(null);
    try {
      const dev = await endpoints.pingDevice(deviceId);
      await loadDevices();
      setMsg(`Verified live heartbeat from '${dev.device_id}' (${dev.status}).`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to ping device");
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    setMsg(null);
    try {
      await endpoints.unpairDevice(deviceId);
      await loadDevices();
      setMsg(`Unpaired device '${deviceId}'.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to remove device");
    }
  };

  const copyDeviceIngestExample = async (dev: DeviceStatus) => {
    const snippet = JSON.stringify(
      {
        endpoint: "POST /api/v1/rfid/observations",
        headers: { "X-Device-API-Key": "<DEVICE_API_KEY>" },
        body: {
          session_id: "sess_live_01",
          batch_id: "batch_001",
          device_id: dev.device_id,
          zone_id: "G1-SHIRTS",
          reader_model: dev.hardware_model,
          source_mode: "LIVE",
          observations: [{ epc: "E28011700000020100000001", rssi_dbm: -54, read_count: 1 }],
        },
      },
      null,
      2
    );
    await navigator.clipboard.writeText(snippet);
    setCopiedId(dev.device_id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePurge = async () => {
    const res = await endpoints.simPurge();
    setMsg(
      `Purged simulated data: ${res.purged_observations ?? 0} observations, ${res.purged_pos_transactions ?? 0} POS bills.`
    );
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const created = await endpoints.createUser(newUser);
      setNewUser({ username: "", full_name: "", password: "", role: "staff" });
      setMsg(`Created user '${created.username}' with role '${created.role}'.`);
      await loadUsers();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to create user");
    }
  };

  const toggleUserActive = async (target: AuthUser) => {
    setMsg(null);
    try {
      const updated = await endpoints.updateUser(target.id, { is_active: !target.is_active });
      setMsg(`User '${updated.username}' is now ${updated.is_active ? "ACTIVE" : "DISABLED"}.`);
      await loadUsers();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to update user");
    }
  };

  const fieldCls =
    "w-full rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/75 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-500/25 disabled:opacity-65";

  return (
    <div className="space-y-5">
      {/* Top Action Subheader */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Thresholds, prototype hardware IDs, and how incoming device reads stream to your dashboard.
        </p>
        <div className="flex items-center gap-2.5">
          <StatusBadge
            status={form.env_mode === "production" ? "HEALTHY" : "SIMULATED"}
            label={`ENV_MODE=${form.env_mode.toUpperCase()}`}
          />
          {/* Browser Voice Assistant & Spoken Announcements */}
      <VoiceSettingsPanel />

      {isManager && (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold px-4 py-2 disabled:opacity-60 transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving..." : "Save changes"}
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/40 px-4 py-2.5 text-xs font-medium text-blue-800 dark:text-blue-200">
          {msg}
        </div>
      )}

      {/* Two-Column Store Profile + RFID Devices Grid */}
      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Card: Store profile */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-bold text-sm font-display">Store profile</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Store name
              </label>
              <input
                disabled={!isManager}
                value={form.store_name}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                className={fieldCls}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Home state
                </label>
                <input
                  disabled={!isManager}
                  value={form.store_state}
                  onChange={(e) => setForm({ ...form, store_state: e.target.value })}
                  className={fieldCls}
                />
                <p className="text-[11px] text-slate-400 mt-1">Drives CGST/SGST for in-state sales.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Currency
                </label>
                <select disabled value={form.currency_symbol} className={fieldCls}>
                  <option value="₹">INR · ₹</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  GSTIN
                </label>
                <input
                  disabled={!isManager}
                  value={form.store_gstin}
                  onChange={(e) => setForm({ ...form, store_gstin: e.target.value })}
                  className={`${fieldCls} font-mono`}
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Printed on bills and used in GSTR-1 export.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Default theme
                </label>
                <select
                  disabled={!isManager}
                  value={form.default_theme}
                  onChange={(e) => setForm({ ...form, default_theme: e.target.value })}
                  className={fieldCls}
                >
                  <option value="light">Light Clean Retail</option>
                  <option value="dark">Dark Mode</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Category low-stock threshold
                </label>
                <input
                  disabled={!isManager}
                  type="number"
                  value={form.category_low_stock_threshold}
                  onChange={(e) =>
                    setForm({ ...form, category_low_stock_threshold: Number(e.target.value) })
                  }
                  className={`${fieldCls} tabular-nums`}
                />
                <p className="text-[11px] text-slate-400 mt-1">Triggers category reorder alerts.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  SKU low-stock threshold
                </label>
                <input
                  disabled={!isManager}
                  type="number"
                  value={form.sku_low_stock_threshold}
                  onChange={(e) =>
                    setForm({ ...form, sku_low_stock_threshold: Number(e.target.value) })
                  }
                  className={`${fieldCls} tabular-nums`}
                />
                <p className="text-[11px] text-slate-400 mt-1">Flags low-on-rack SKUs.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Card: RFID devices & Auto-Connect */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-bold text-sm font-display">RFID devices</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Enter your prototype Device IDs — incoming hardware telemetry automatically streams onto Scanning, Overview, POS &amp; 3D Store pages.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Handheld reader ID
                </label>
                <input
                  disabled={!isManager}
                  value={handheldId}
                  onChange={(e) => setHandheldId(e.target.value)}
                  placeholder="esp32s3-handheld-01"
                  className={`${fieldCls} font-mono`}
                />
                <p className="text-[11px] text-slate-400 mt-1">Used for ESP32-S3 cycle counts.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Handheld hardware model
                </label>
                <input
                  disabled={!isManager}
                  value={form.handheld_reader_model}
                  onChange={(e) => setForm({ ...form, handheld_reader_model: e.target.value })}
                  className={fieldCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  POS reader ID
                </label>
                <input
                  disabled={!isManager}
                  value={posId}
                  onChange={(e) => setPosId(e.target.value)}
                  placeholder="pos-counter-01"
                  className={`${fieldCls} font-mono`}
                />
                <p className="text-[11px] text-slate-400 mt-1">Fixed reader at the billing desk.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  POS hardware model
                </label>
                <input
                  disabled={!isManager}
                  value={form.pos_reader_model}
                  onChange={(e) => setForm({ ...form, pos_reader_model: e.target.value })}
                  className={fieldCls}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Read threshold (RSSI dBm)
              </label>
              <input
                disabled={!isManager}
                type="number"
                min={-100}
                max={-20}
                value={form.min_rssi_threshold_dbm}
                onChange={(e) => setForm({ ...form, min_rssi_threshold_dbm: Number(e.target.value) })}
                className={`${fieldCls} font-mono tabular-nums`}
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Reads weaker than this are treated as stray and ignored.
              </p>
            </div>

            {/* Clean Toggle Cards matching reference */}
            <div className="space-y-2.5 pt-1">
              <div className="rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Auto-connect &amp; pair device IDs on save
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Automatically registers entered hardware IDs so incoming packets connect immediately.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoPairOnSave}
                  onClick={() => setAutoPairOnSave((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                    autoPairOnSave ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-all mt-0.5 ${
                      autoPairOnSave ? "ml-5" : "ml-0.5"
                    }`}
                  />
                </button>
              </div>

              <div className="rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Auto sync reads ({wsConnected ? "WebSocket Live" : "Reconnecting"})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Push every read from connected hardware straight to the dashboard live.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSyncReads}
                  onClick={() => setAutoSyncReads((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                    autoSyncReads ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      autoSyncReads ? "ml-5" : "ml-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Bottom Full-Width Card: Device Status + Connect Prototype ID */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="font-bold text-sm font-display">Device status &amp; hardware auto-connect</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Any paired hardware ID sending data via{" "}
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  POST /api/v1/rfid/observations
                </span>{" "}
                or heartbeat automatically lights up live here.
              </p>
            </div>
          </div>
        </div>

        {/* Connected Hardware Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {devices.map((dev) => (
            <div
              key={dev.device_id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {dev.device_id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {dev.name} · {dev.hardware_model}
                  </p>
                </div>
                <StatusBadge status={dev.status} />
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-800 pt-2.5 tabular-nums">
                <div>
                  <p className="text-slate-400">Type</p>
                  <p className="font-medium text-slate-700 dark:text-slate-200 truncate">{dev.device_type}</p>
                </div>
                <div>
                  <p className="text-slate-400">Signal / Batt</p>
                  <p className="font-medium text-slate-700 dark:text-slate-200">
                    {dev.wifi_rssi ? `${dev.wifi_rssi} dBm` : "USB/AC"}{" "}
                    {dev.battery_pct != null ? `· ${dev.battery_pct}%` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Last Ping</p>
                  <p className="font-medium text-slate-700 dark:text-slate-200 truncate">
                    {formatShortDate(dev.last_heartbeat_at)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePingDevice(dev.device_id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Activity className="w-3 h-3 text-emerald-500" />
                    Test Ping
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyDeviceIngestExample(dev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copiedId === dev.device_id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" />
                        Copied JSON
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-slate-400" />
                        Copy Payload
                      </>
                    )}
                  </button>
                </div>
                {/* Browser Voice Assistant & Spoken Announcements */}
      <VoiceSettingsPanel />

      {isManager && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveDevice(dev.device_id)}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Unpair
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Quick Pair Additional Prototype Form */}
        {canPair && (
          <form
            onSubmit={handlePairExtra}
            className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs items-center"
          >
            <input
              required
              placeholder="New Hardware ID (e.g. HH-ESP32-02)"
              value={extraPair.device_id}
              onChange={(e) => setExtraPair({ ...extraPair, device_id: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 font-mono outline-none"
            />
            <input
              placeholder="Label (e.g. Gate Portal / Floor 1)"
              value={extraPair.name}
              onChange={(e) => setExtraPair({ ...extraPair, name: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 outline-none"
            />
            <select
              value={extraPair.device_type}
              onChange={(e) =>
                setExtraPair({
                  ...extraPair,
                  device_type: e.target.value as "HANDHELD_ESP32" | "POS_COUNTER",
                })
              }
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 outline-none"
            >
              <option value="HANDHELD_ESP32">HANDHELD_ESP32</option>
              <option value="POS_COUNTER">POS_COUNTER</option>
            </select>
            <input
              placeholder="Hardware Model"
              value={extraPair.hardware_model}
              onChange={(e) => setExtraPair({ ...extraPair, hardware_model: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-3 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Pair Device ID
            </button>
          </form>
        )}
      </div>

      {/* Staff & RBAC User Management + Simulation Purge (Manager Only) */}
      {/* Browser Voice Assistant & Spoken Announcements */}
      <VoiceSettingsPanel />

      {isManager && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-bold text-sm font-display">Store Users &amp; RBAC Access Control</h2>
            </div>
            {form.env_mode !== "production" && (
              <button
                type="button"
                onClick={handlePurge}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purge Simulated Test Data
              </button>
            )}
          </div>

          <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
            <input
              required
              placeholder="Username"
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 outline-none"
            />
            <input
              required
              placeholder="Full Name"
              value={newUser.full_name}
              onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 outline-none"
            />
            <input
              required
              type="password"
              placeholder="Password"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800 px-3 py-2 outline-none"
            />
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 outline-none"
            >
              <option value="staff">staff</option>
              <option value="cashier">cashier</option>
              <option value="manager">manager</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-white font-semibold py-2 px-3 hover:bg-blue-700"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add User
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {users.map((u) => (
              <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-slate-400" />
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{u.full_name}</span>{" "}
                    <span className="font-mono text-slate-500">@{u.username}</span>{" "}
                    <span className="ml-1 uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {u.role}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={u.is_active ? "ONLINE" : "OFFLINE"} label={u.is_active ? "ACTIVE" : "DISABLED"} />
                  {u.username !== user?.username && (
                    <button
                      type="button"
                      onClick={() => void toggleUserActive(u)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {u.is_active ? "Disable" : "Enable"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
