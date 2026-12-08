import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, Clock, RefreshCw, ScanLine } from "lucide-react";
import { endpoints } from "../api/endpoints";
import {
  CategoryMixDonut,
  formatCompactInr,
  OnlineOrdersOverviewCard,
  TillRevenueChart,
  WeeklyRevenueUnitsChart,
  ZoneAccuracyBarChart,
} from "../components/charts/OverviewCharts";
import type { NavPageId } from "../components/layout/AppLayout";
import { useAuth } from "../context/AuthContext";
import { useLiveStream } from "../context/LiveStreamContext";
import type { OverviewSummary } from "../types/inventra";
import { formatInrWhole, formatRelativeAge } from "../utils/format";

const ACTIVITY_DOT: Record<string, string> = {
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  orange: "bg-orange-500",
  blue: "bg-blue-500",
  violet: "bg-violet-500",
};

const CATEGORY_COLORS: Record<string, string> = {
  Shirt: "#3b82f6",
  Shirts: "#3b82f6",
  Pant: "#f59e0b",
  Pants: "#f59e0b",
  Denim: "#10b981",
  Dress: "#8b5cf6",
  Dresses: "#8b5cf6",
  Formal: "#06b6d4",
};

export const OverviewPage: React.FC<{ onNavigate: (p: NavPageId) => void }> = ({
  onNavigate,
}) => {
  const { settings } = useAuth();
  const { eventTick } = useLiveStream();
  const [data, setData] = useState<OverviewSummary | null>(null);
  const [includeSim, setIncludeSim] = useState(true);
  const [revenueView, setRevenueView] = useState<"till" | "weekly">("till");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const res = await endpoints.overview(includeSim);
        setData(res);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [includeSim]
  );

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  if (loading && !data) {
    return (
      <div className="space-y-5 animate-pulse" aria-label="Loading store overview">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="h-3 w-44 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-7 w-52 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3.5 w-72 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-28 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-9 w-9 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-9 w-28 rounded-lg bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
            >
              <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-9 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="h-7 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-7 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          <div className="lg:col-span-4 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  const k = data?.kpis;
  const accPct = k?.accuracy_pct ?? 0;
  const storeEyebrow = `${(settings?.store_name || "Zorqil Apparel Retail").toUpperCase()} · ${(
    settings?.store_state || "KARNATAKA"
  ).toUpperCase()}`;

  const totalOrders =
    (k?.orders_today ?? 0) > 0
      ? k?.orders_today ?? 0
      : k?.pos_invoice_count ?? 0;

  const displayRevenue =
    (k?.orders_today ?? 0) > 0
      ? k?.revenue_today_inr ?? 0
      : k?.pos_revenue_inr ?? 0;

  const categoryEntries = Object.entries(data?.category_breakdown || {}).map(([name, stats]) => ({
    name: name === "Shirt" ? "Shirts" : name === "Pant" ? "Pants" : name,
    value: stats.on_floor + stats.in_warehouse,
    color: CATEGORY_COLORS[name] || "#6366f1",
  }));

  const occupancyZones = (data?.zones || []).filter(
    (z) => z.capacity > 0 && (z.zone_type === "apparel" || z.zone_type === "warehouse")
  );

  return (
    <div className="space-y-5">
      {/* Overview Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {storeEyebrow}
          </p>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
            Store overview
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {settings?.env_mode !== "production" && (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSim}
                onChange={(e) => setIncludeSim(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Include Sim
            </label>
          )}
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {k?.last_scan_at ? `Scanned ${formatRelativeAge(k.last_scan_at, " ago")}` : "No scans yet"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            title="Refresh overview"
            aria-label="Refresh overview"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-blue-500" : ""}`} />
          </button>
          <button
            onClick={() => onNavigate("scanning")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
          >
            <ScanLine className="w-3.5 h-3.5" />
            Start scan
          </button>
        </div>
      </div>

      {/* Conditional Unread Alerts Banner */}
      {(k?.unread_alerts ?? 0) > 0 && (
        <div
          onClick={() => onNavigate("alerts")}
          className="cursor-pointer flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 text-xs transition-colors hover:bg-amber-100/80 dark:hover:bg-amber-950/55"
        >
          <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong className="font-bold tabular-nums">{k?.unread_alerts}</strong> unread floor or shrinkage{" "}
              {k?.unread_alerts === 1 ? "alert" : "alerts"} awaiting review
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
            Open Alerts
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>
      )}

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Units on the floor */}
        <div
          onClick={() => onNavigate("catalog")}
          className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Units on the floor
            </span>
            {(k?.total_tagged ?? 0) > 0 && (
              <span className="rounded px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/60 text-[10px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
                {Math.round(((k?.on_floor ?? 0) / Math.max(1, k?.total_tagged ?? 1)) * 100)}% fleet
              </span>
            )}
          </div>
          <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums font-display">
            {(k?.on_floor ?? 0).toLocaleString()}
          </p>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-400">Tagged</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {(k?.total_tagged ?? 0).toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Sold today</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {(k?.sold_today ?? 0).toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* 2. Revenue today */}
        <div
          onClick={() => onNavigate("pos")}
          className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {(k?.orders_today ?? 0) > 0 ? "Revenue today" : "POS revenue"}
          </span>
          <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums font-display">
            {formatInrWhole(displayRevenue)}
          </p>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-400">Orders</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {totalOrders.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Average</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {formatInrWhole(k?.avg_order_inr ?? 0)}
              </p>
            </div>
          </div>
        </div>

        {/* 3. Inventory accuracy */}
        <div
          onClick={() => onNavigate("accuracy")}
          className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Inventory accuracy
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                accPct >= 99.2
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
              }`}
            >
              {accPct >= 99.2 ? "On target" : "Target 99.2%"}
            </span>
          </div>
          <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums font-display">
            {accPct.toFixed(1)}%
          </p>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-400">Variance</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {(k?.variance_units ?? 0).toLocaleString()} units
              </p>
            </div>
            <div>
              <p className="text-slate-400">Zones checked</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {(k?.zones_checked ?? 0).toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* 4. Open returns */}
        <div
          onClick={() => onNavigate("returns")}
          className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Open returns
            </span>
            {(k?.open_returns ?? 0) > 0 && (
              <span className="rounded px-1.5 py-0.5 bg-amber-50 dark:bg-amber-950/60 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                Action needed
              </span>
            )}
          </div>
          <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums font-display">
            {(k?.open_returns ?? 0).toLocaleString()}
          </p>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-400">Refunded</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {formatInrWhole(k?.refunded_total_inr ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Restocked</p>
              <p className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                {(k?.restocked_count ?? 0).toLocaleString()}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Revenue Card (8 cols) + Live Activity (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8 h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                {revenueView === "till" ? "Revenue through the till" : "Revenue & units sold"}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {revenueView === "till"
                  ? data?.till_window_label || "Today · 10:00 to 21:00"
                  : "Last 7 trading days, POS + online"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setRevenueView("till")}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    revenueView === "till"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  }`}
                >
                  Today · Till
                </button>
                <button
                  type="button"
                  onClick={() => setRevenueView("weekly")}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    revenueView === "weekly"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  }`}
                >
                  7D · POS + Online
                </button>
              </div>

              {revenueView === "till" ? (
                <span className="text-xs font-medium text-slate-400 tabular-nums">
                  {totalOrders.toLocaleString()} {totalOrders === 1 ? "order" : "orders"}
                </span>
              ) : (
                <div className="text-right leading-tight">
                  <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatCompactInr(data?.weekly_revenue_total ?? 0)}
                  </p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    7-day · {(data?.weekly_units_total ?? 0).toLocaleString()} units
                  </p>
                </div>
              )}
            </div>
          </div>

          {revenueView === "till" ? (
            <TillRevenueChart points={data?.hourly_revenue || []} />
          ) : (
            <WeeklyRevenueUnitsChart points={data?.weekly_revenue || []} />
          )}
        </div>

        <div className="lg:col-span-4 h-full flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
              Live activity
            </h3>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 flex-1 max-h-[245px] overflow-y-auto pr-1">
            {(data?.live_activity || []).length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                No recent store events yet.
              </p>
            ) : (
              (data?.live_activity || []).map((item) => (
                <div
                  key={item.id}
                  onClick={() =>
                    onNavigate(
                      item.kind === "POS"
                        ? "pos"
                        : item.kind === "RETURN"
                        ? "returns"
                        : item.kind === "ONLINE_ORDER"
                        ? "online-orders"
                        : "scanning"
                    )
                  }
                  className="py-2.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-lg px-1.5 -mx-1.5 transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        ACTIVITY_DOT[item.tone] || "bg-blue-500"
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0 mt-0.5">
                    {formatRelativeAge(item.timestamp)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Row 3: Category Mix Donut (5 cols) + Zone Occupancy (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                Category mix
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Active floor &amp; warehouse share
              </p>
            </div>
            <button
              onClick={() => onNavigate("catalog")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Catalog
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="my-auto">
            <CategoryMixDonut
              entries={categoryEntries}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
            />
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span>Active inventory units</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {((k?.on_floor ?? 0) + (k?.in_warehouse ?? 0)).toLocaleString()} units
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                  Zone occupancy
                </h3>
                {selectedCategory && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(null)}
                    className="inline-flex items-center gap-1 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
                  >
                    Filter: {selectedCategory} · Clear
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Live capacity across floor &amp; reserve racks
              </p>
            </div>
            <button
              onClick={() => onNavigate("zone3d")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
            >
              Open 3D view
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-3.5">
            {occupancyZones.map((z) => {
              const pct = Math.min(100, Math.round((z.active_count / Math.max(1, z.capacity)) * 100));
              const fillClass =
                z.health_status === "CRITICAL"
                  ? "bg-rose-500"
                  : z.health_status === "LOW"
                  ? "bg-amber-500"
                  : "bg-blue-500";
              const matchesCategory = !selectedCategory
                ? true
                : selectedCategory === "Shirts"
                ? z.shirts_count > 0
                : selectedCategory === "Pants"
                ? z.pants_count > 0
                : z.other_count > 0 || z.name.toLowerCase().includes(selectedCategory.toLowerCase());
              const needsRestock = z.health_status === "CRITICAL" || z.health_status === "LOW";
              return (
                <div
                  key={z.zone_id}
                  onClick={() => onNavigate("zone3d")}
                  className={`group cursor-pointer space-y-1.5 rounded-lg px-2 py-1 -mx-2 transition-all ${
                    selectedCategory && !matchesCategory
                      ? "opacity-35"
                      : selectedCategory && matchesCategory
                      ? "bg-blue-50/50 dark:bg-blue-950/25 ring-1 ring-blue-500/25"
                      : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                        {z.zone_id} <span className="text-slate-300 dark:text-slate-600">·</span>{" "}
                        <span className="font-medium text-slate-500 dark:text-slate-400">{z.name}</span>
                      </span>
                      {needsRestock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate("warehouse");
                          }}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 transition-colors ${
                            z.health_status === "CRITICAL"
                              ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                              : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100"
                          }`}
                        >
                          {z.health_status === "CRITICAL" ? "Critical · Restock" : "Low · Restock"}
                        </button>
                      )}
                    </div>
                    <span className="text-slate-400 tabular-nums font-medium shrink-0">
                      {z.active_count.toLocaleString()} / {z.capacity} · L{z.floor_number}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${fillClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 4: Expected vs Scanned (6 cols) + Orders to Pick / Pack (6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-6 h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                Expected vs scanned by zone
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                RFID audit accuracy per active zone
              </p>
            </div>
            <button
              onClick={() => onNavigate("accuracy")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
            >
              Accuracy view
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <ZoneAccuracyBarChart
            zones={data?.zone_reconciliation || []}
            onZoneClick={() => onNavigate("accuracy")}
          />
        </div>

        <div className="lg:col-span-6">
          <OnlineOrdersOverviewCard
            summary={data?.online_orders_summary}
            onOpenOrders={() => onNavigate("online-orders")}
          />
        </div>
      </div>
    </div>
  );
};
