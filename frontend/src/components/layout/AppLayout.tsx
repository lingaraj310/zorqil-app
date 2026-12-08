import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  Cpu,
  FileBarChart2,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Nfc,
  Radio,
  RotateCcw,
  Search,
  Settings,
  ShoppingCart,
  Sun,
  Tag,
  User,
  Volume2,
  VolumeX,
  Warehouse,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLiveStream } from "../../context/LiveStreamContext";
import { useTheme } from "../../context/ThemeContext";
import { useVoice } from "../../context/VoiceContext";
import { SimulatorDrawer } from "./SimulatorDrawer";

export type NavPageId =
  | "overview"
  | "scanning"
  | "encoding"
  | "catalog"
  | "zone3d"
  | "pos"
  | "accuracy"
  | "returns"
  | "online-orders"
  | "reports"
  | "warehouse"
  | "alerts"
  | "settings";

interface NavItem {
  id: NavPageId;
  label: string;
  group: "Operations" | "Commerce & Floor" | "Compliance & System";
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", group: "Operations", icon: LayoutDashboard },
  { id: "scanning", label: "Inventory Scanning", group: "Operations", icon: Radio },
  { id: "encoding", label: "Tag Encoding", group: "Operations", icon: Nfc },
  { id: "zone3d", label: "Zone 3D Store View", group: "Operations", icon: Box },
  { id: "accuracy", label: "Accuracy Comparison", group: "Operations", icon: CheckCircle2 },
  { id: "catalog", label: "Product Catalog", group: "Commerce & Floor", icon: Tag },
  { id: "pos", label: "Point of Sales (POS)", group: "Commerce & Floor", icon: ShoppingCart },
  { id: "returns", label: "Returns Details", group: "Commerce & Floor", icon: RotateCcw },
  { id: "online-orders", label: "Online Orders", group: "Commerce & Floor", icon: Globe },
  { id: "warehouse", label: "Warehouse & Restock", group: "Commerce & Floor", icon: Warehouse },
  { id: "reports", label: "Report Generation", group: "Compliance & System", icon: FileBarChart2 },
  { id: "alerts", label: "Stock Alerts", group: "Compliance & System", icon: AlertTriangle },
  { id: "settings", label: "Settings", group: "Compliance & System", icon: Settings },
];

const GROUPS: NavItem["group"][] = [
  "Operations",
  "Commerce & Floor",
  "Compliance & System",
];

interface AppLayoutProps {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  unreadAlerts?: number;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activePage,
  onNavigate,
  unreadAlerts = 0,
  children,
}) => {
  const { user, settings, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { wsConnected, lastEvent } = useLiveStream();
  const { voice, unlockAndEnable, toggleMute, stopSpeaking } = useVoice();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickIdx, setQuickIdx] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const activeNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  const filteredNavItems = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (n) => n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q)
    );
  }, [quickQuery]);

  useEffect(() => {
    setQuickIdx(0);
  }, [quickQuery, quickJumpOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
        setQuickQuery("");
      } else if (e.key === "Escape") {
        setQuickJumpOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSimDone = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4500);
  };

  return (
    <div className="min-h-screen flex bg-[#f8fafc] dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 ${
          sidebarCollapsed ? "lg:w-[70px]" : "lg:w-60"
        } bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 lg:sticky lg:top-0 lg:h-screen flex flex-col transition-all duration-150 lg:translate-x-0 no-print ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div
          className={`h-14 border-b border-slate-200 dark:border-slate-800 flex items-center ${
            sidebarCollapsed ? "px-3 lg:justify-center justify-between" : "px-4 justify-between"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {sidebarCollapsed ? (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand Sidebar"
                className="hidden lg:flex w-8 h-8 rounded-lg bg-blue-600 border border-blue-500 p-1.5 items-center justify-center hover:bg-blue-700 transition-colors"
              >
                <img src="/zorqil-mark.png" alt="Zorqil" className="w-full h-full object-contain" />
              </button>
            ) : (
              <img src="/zorqil-mark.png" alt="Zorqil" className="w-7 h-7 object-contain shrink-0" />
            )}
            <div className={sidebarCollapsed ? "lg:hidden" : ""}>
              <span className="font-bold tracking-tight text-base block leading-none font-display text-slate-900 dark:text-white">
                ZORQIL
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 block">
                Store Operations
              </span>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav
          className={`flex-1 overflow-y-auto ${
            sidebarCollapsed ? "lg:py-2.5 lg:px-2 lg:space-y-1 py-4 px-3 space-y-5" : "py-4 px-3 space-y-5"
          }`}
        >
          {GROUPS.map((group) => (
            <div key={group} className={sidebarCollapsed ? "lg:space-y-1 space-y-1.5" : "space-y-1.5"}>
              <p
                className={`px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 ${
                  sidebarCollapsed ? "lg:hidden" : ""
                }`}
              >
                {group}
              </p>
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                const hasLiveDot = item.id === "scanning" && wsConnected;
                const hasAlertDot = item.id === "alerts" && unreadAlerts > 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onNavigate(item.id);
                      setSidebarOpen(false);
                    }}
                    title={item.label}
                    className={`relative w-full flex items-center ${
                      sidebarCollapsed
                        ? "lg:w-10 lg:h-9 lg:mx-auto lg:justify-center lg:px-0 lg:py-0 px-3 py-2 justify-between"
                        : "justify-between px-3 py-2"
                    } rounded-lg text-[13px] font-medium transition-colors ${
                      active
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-300 hover:bg-blue-50/70 hover:text-blue-700 dark:hover:bg-slate-800/80"
                    }`}
                  >
                    <span className={`flex items-center gap-2.5 min-w-0 ${sidebarCollapsed ? "lg:justify-center" : ""}`}>
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? "text-white"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      />
                      <span className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>{item.label}</span>
                    </span>
                    {hasAlertDot && (
                      <>
                        <span
                          className={`${sidebarCollapsed ? "lg:hidden " : ""}px-1.5 py-0.5 text-[10px] font-bold rounded-full tabular-nums ${
                            active
                              ? "bg-white text-blue-700"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          }`}
                        >
                          {unreadAlerts}
                        </span>
                        {sidebarCollapsed && (
                          <span className="hidden lg:block absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </>
                    )}
                    {!hasAlertDot && hasLiveDot && sidebarCollapsed && (
                      <span className="hidden lg:block absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#00d4aa] ring-2 ring-white dark:ring-slate-900" />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          {sidebarCollapsed && (
            <div
              className="hidden lg:flex items-center justify-center py-1"
              title={wsConnected ? "Live RFID Telemetry Online" : "Telemetry Reconnecting"}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  wsConnected
                    ? "bg-cyan-500 ring-4 ring-cyan-100 dark:ring-cyan-950"
                    : "bg-slate-400 ring-4 ring-slate-100 dark:ring-slate-800"
                }`}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            aria-label={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            className={`hidden lg:flex w-full items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
              sidebarCollapsed
                ? "text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 hover:bg-blue-50/70 dark:hover:bg-slate-800"
            }`}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4 shrink-0" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="h-14 px-4 lg:px-6 w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm lg:text-base font-semibold text-slate-900 dark:text-slate-100 truncate font-display">
              {activeNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQuickQuery("");
                setQuickJumpOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-500 dark:text-slate-400 transition-colors"
              title="Quick jump to any workspace view (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump...</span>
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-500">
                Ctrl+K
              </kbd>
            </button>

            {/* Live WebSocket Stream Status */}
            <div
              className={`hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                wsConnected
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                  : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
              }`}
              title={lastEvent ? `Latest live event: ${lastEvent.type}` : "WebSocket connection status"}
            >
              {wsConnected ? (
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              <span>{wsConnected ? "Live Sync" : "Offline"}</span>
              {lastEvent && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  {lastEvent.type.replaceAll("_", " ")}
                </span>
              )}
            </div>

            {settings?.env_mode !== "production" && (
              <button
                onClick={() => setSimOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Cpu className="w-3.5 h-3.5 text-slate-500" />
                <span>Test Tools</span>
              </button>
            )}

            {/* Browser Voice Quick Status / Mute Control */}
            <button
              type="button"
              onClick={() => {
                if (!voice.supported) return;
                if (voice.status === "SPEAKING") {
                  stopSpeaking();
                } else if (!voice.unlocked) {
                  unlockAndEnable();
                } else {
                  toggleMute();
                }
              }}
              disabled={!voice.supported}
              title={
                !voice.supported
                  ? "Browser speech synthesis unavailable"
                  : !voice.unlocked
                  ? "Click to enable browser voice announcements"
                  : voice.status === "SPEAKING"
                  ? "Click to stop current announcement"
                  : voice.prefs.muted || !voice.prefs.enabled
                  ? "Voice muted — click to unmute"
                  : "Voice ready — click to mute"
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                voice.status === "UNAVAILABLE"
                  ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                  : !voice.unlocked
                  ? "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                  : voice.status === "SPEAKING"
                  ? "border-blue-300 bg-blue-600 text-white"
                  : voice.status === "MUTED"
                  ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                  : "border-slate-200 bg-[#fbfcfe] text-slate-700 hover:bg-slate-100"
              }`}
            >
              {voice.status === "MUTED" || voice.status === "UNAVAILABLE" ? (
                <VolumeX className="w-3.5 h-3.5" />
              ) : (
                <Volume2 className={`w-3.5 h-3.5 ${voice.status === "SPEAKING" ? "animate-pulse" : "text-blue-600"}`} />
              )}
              <span className="hidden xl:inline">
                {voice.status === "UNAVAILABLE"
                  ? "No Voice"
                  : !voice.unlocked
                  ? "Enable Voice"
                  : voice.status === "SPEAKING"
                  ? "Speaking"
                  : voice.status === "MUTED"
                  ? "Voice Muted"
                  : "Voice Ready"}
              </span>
            </button>

            <button
              onClick={toggleTheme}
              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
              title={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
              aria-label="Toggle theme"
            >
              {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Profile Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                title={`${user?.full_name || "Store Manager"} (@${user?.username || "user"} · ${user?.role || "manager"})`}
                aria-label="Account profile"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
              >
                <User className="w-4 h-4" />
              </button>
              {profileOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 z-50 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xl">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <User className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {user?.full_name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
                            @{user?.username} · {user?.role}
                          </p>
                        </div>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 text-[10px] font-bold uppercase shrink-0">
                        {user?.role}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Sign Out Button */}
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:border-rose-300 hover:text-rose-600 dark:hover:text-rose-400 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {toast && (
          <div className="max-w-[1600px] w-full mx-auto px-4 lg:px-6 pt-4 no-print">
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <Activity className="w-4 h-4 shrink-0" />
              <span>{toast}</span>
            </div>
          </div>
        )}

        <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 lg:p-6">
          {children}
        </main>
      </div>

      <SimulatorDrawer
        open={simOpen}
        onClose={() => setSimOpen(false)}
        onActionDone={handleSimDone}
      />

      {quickJumpOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-start justify-center pt-20 px-4 no-print"
          onClick={() => setQuickJumpOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Quick navigation"
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setQuickIdx((i) => Math.min(filteredNavItems.length - 1, i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setQuickIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter" && filteredNavItems[quickIdx]) {
                    e.preventDefault();
                    onNavigate(filteredNavItems[quickIdx].id);
                    setQuickJumpOpen(false);
                  }
                }}
                placeholder="Jump to view (e.g. POS, Warehouse, Reports, 3D, Encoding)..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickJumpOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto py-1.5">
              {filteredNavItems.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-400">
                  No matching views.
                </p>
              ) : (
                filteredNavItems.map((item, idx) => {
                  const Icon = item.icon;
                  const selected = idx === quickIdx;
                  const current = item.id === activePage;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setQuickIdx(idx)}
                      onClick={() => {
                        onNavigate(item.id);
                        setQuickJumpOpen(false);
                      }}
                      className={`w-full px-4 py-2 text-left flex items-center justify-between text-xs transition-colors ${
                        selected
                          ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-slate-400" />
                        <span className="font-medium">{item.label}</span>
                        {current && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                            Active
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span>{item.group}</span>
                        {selected && <CornerDownLeft className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
