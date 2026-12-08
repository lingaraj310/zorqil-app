import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  List,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { RadialGauge } from "../components/common/RadialGauge";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import type { ReconciliationSummary } from "../types/inventra";
import { formatRelativeAge } from "../utils/format";

type DiscrepancyTab = "misplaced" | "missing";
type ZoneSort = "worst" | "issues" | "name";
type GroupMode = "sku" | "epc";

const PAGE_SIZE = 10;

interface GroupedMissingRow {
  key: string;
  sku: string;
  name: string;
  expected_zone: string;
  epcs: string[];
  latest_seen_at: string | null;
}

interface GroupedMisplacedRow {
  key: string;
  sku: string;
  name: string;
  expected_zone: string;
  scanned_zone: string;
  epcs: string[];
}

export const AccuracyPage: React.FC = () => {
  const { eventTick } = useLiveStream();
  const [data, setData] = useState<ReconciliationSummary | null>(null);
  const [loading, setLoading] = useState(false);

  // Zone breakdown controls (scales to many zones)
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [zoneSearch, setZoneSearch] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [zoneSort, setZoneSort] = useState<ZoneSort>("worst");

  // Discrepancy workbench controls (scales to many products)
  const [activeTab, setActiveTab] = useState<DiscrepancyTab>("missing");
  const [groupMode, setGroupMode] = useState<GroupMode>("sku");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await endpoints.reconciliation(true);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  // Default to whichever tab actually has items on initial load
  useEffect(() => {
    if (!data) return;
    if (data.misplaced_items.length > 0 && data.missing_items.length === 0) {
      setActiveTab("misplaced");
    }
  }, [data]);

  // Reset pagination when filters change
  useEffect(() => {
    setPage(1);
  }, [activeTab, groupMode, selectedZone, query]);

  const acc = data?.overall_accuracy_pct ?? 0;
  const targetPct = data?.pilot_target_pct ?? 99.2;
  const totalDiscrepancies = (data?.missing_count ?? 0) + (data?.misplaced_count ?? 0);

  const visibleZones = useMemo(() => {
    const q = zoneSearch.trim().toLowerCase();
    const list = (data?.per_zone || []).filter((z) => {
      if (issuesOnly && z.missing + z.misplaced === 0) return false;
      if (q && !z.zone_id.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (zoneSort === "worst") return a.accuracy_pct - b.accuracy_pct;
      if (zoneSort === "issues") return b.missing + b.misplaced - (a.missing + a.misplaced);
      return a.zone_id.localeCompare(b.zone_id);
    });
  }, [data?.per_zone, zoneSearch, issuesOnly, zoneSort]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredMisplaced = useMemo(() => {
    return (data?.misplaced_items || []).filter((item) => {
      if (selectedZone && item.expected_zone !== selectedZone && item.scanned_zone !== selectedZone) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.sku.toLowerCase().includes(normalizedQuery) ||
        item.epc.toLowerCase().includes(normalizedQuery) ||
        item.expected_zone.toLowerCase().includes(normalizedQuery) ||
        item.scanned_zone.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [data?.misplaced_items, selectedZone, normalizedQuery]);

  const filteredMissing = useMemo(() => {
    return (data?.missing_items || []).filter((item) => {
      if (selectedZone && item.expected_zone !== selectedZone) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.sku.toLowerCase().includes(normalizedQuery) ||
        item.epc.toLowerCase().includes(normalizedQuery) ||
        item.expected_zone.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [data?.missing_items, selectedZone, normalizedQuery]);

  const groupedMisplaced = useMemo<GroupedMisplacedRow[]>(() => {
    const map = new Map<string, GroupedMisplacedRow>();
    for (const item of filteredMisplaced) {
      const key = `${item.sku}::${item.expected_zone}::${item.scanned_zone}`;
      const existing = map.get(key);
      if (existing) {
        existing.epcs.push(item.epc);
      } else {
        map.set(key, {
          key,
          sku: item.sku,
          name: item.name,
          expected_zone: item.expected_zone,
          scanned_zone: item.scanned_zone,
          epcs: [item.epc],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.epcs.length - a.epcs.length);
  }, [filteredMisplaced]);

  const groupedMissing = useMemo<GroupedMissingRow[]>(() => {
    const map = new Map<string, GroupedMissingRow>();
    for (const item of filteredMissing) {
      const key = `${item.sku}::${item.expected_zone}`;
      const existing = map.get(key);
      if (existing) {
        existing.epcs.push(item.epc);
        if (item.last_seen_at && (!existing.latest_seen_at || item.last_seen_at > existing.latest_seen_at)) {
          existing.latest_seen_at = item.last_seen_at;
        }
      } else {
        map.set(key, {
          key,
          sku: item.sku,
          name: item.name,
          expected_zone: item.expected_zone,
          epcs: [item.epc],
          latest_seen_at: item.last_seen_at,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.epcs.length - a.epcs.length);
  }, [filteredMissing]);

  const activeRowsCount =
    activeTab === "misplaced"
      ? groupMode === "sku"
        ? groupedMisplaced.length
        : filteredMisplaced.length
      : groupMode === "sku"
      ? groupedMissing.length
      : filteredMissing.length;

  const totalPages = Math.max(1, Math.ceil(activeRowsCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const exportAuditCsv = () => {
    if (!data) return;
    const rows: string[] = [
      "Type,EPC,SKU,Garment,Expected Zone,Found In Zone,Last Seen",
      ...data.misplaced_items.map(
        (m) =>
          `"Misplaced","${m.epc}","${m.sku}","${m.name.replace(/"/g, '""')}","${m.expected_zone}","${m.scanned_zone}","Now"`
      ),
      ...data.missing_items.map(
        (m) =>
          `"Missing","${m.epc}","${m.sku}","${m.name.replace(/"/g, '""')}","${m.expected_zone}","","${m.last_seen_at || "Never"}"`
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `inventra-stock-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white font-display tracking-tight">
              Stock Accuracy &amp; Audit
            </h1>
            {data && (
              <StatusBadge
                status={data.pilot_pass ? "HEALTHY" : "WARNING"}
                label={
                  data.pilot_pass
                    ? `On Target (≥ ${targetPct}%)`
                    : `Needs Audit (< ${targetPct}%)`
                }
              />
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Compare expected store book stock against the latest handheld RFID cycle counts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportAuditCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 shadow-sm transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Audit CSV
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold hover:opacity-90 shadow-sm transition-opacity"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Recalculate
          </button>
        </div>
      </div>

      {/* Top Row: Store Accuracy Card (4 cols) + Scalable Zone Breakdown (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white font-display">
                Store Accuracy
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Target ≥ {targetPct}% across {data?.per_zone.length ?? 0} zones
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {totalDiscrepancies === 0 ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Clean
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3 text-amber-500" /> {totalDiscrepancies} to fix
                </>
              )}
            </span>
          </div>

          <div className="flex items-center justify-center py-1">
            <RadialGauge
              value={acc}
              size={132}
              strokeWidth={11}
              label={`${acc}%`}
              sublabel="Accuracy"
              tone={data?.pilot_pass ? "emerald" : "amber"}
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Expected</div>
              <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {data?.total_expected ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2.5">
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Matched</div>
              <div className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                {data?.matched_count ?? 0}
              </div>
            </div>
            <div
              className={`rounded-xl px-3 py-2.5 ${
                totalDiscrepancies > 0
                  ? "bg-rose-50/80 dark:bg-rose-950/30"
                  : "bg-slate-50 dark:bg-slate-800/60"
              }`}
            >
              <div
                className={`text-[11px] ${
                  totalDiscrepancies > 0
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                Issues
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  totalDiscrepancies > 0
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-slate-900 dark:text-white"
                }`}
              >
                {totalDiscrepancies}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Scalable Zone Breakdown (searchable, sortable, scrollable) */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white font-display">
                Zone Breakdown
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Sorted by priority · click a zone to filter products below
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={zoneSearch}
                  onChange={(e) => setZoneSearch(e.target.value)}
                  placeholder="Filter zone..."
                  className="w-32 sm:w-36 pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <button
                type="button"
                onClick={() => setIssuesOnly((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  issuesOnly
                    ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200"
                    : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                Issues only
              </button>

              <select
                value={zoneSort}
                onChange={(e) => setZoneSort(e.target.value as ZoneSort)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="worst">Lowest accuracy</option>
                <option value="issues">Most issues</option>
                <option value="name">Zone A–Z</option>
              </select>

              {selectedZone && (
                <button
                  type="button"
                  onClick={() => setSelectedZone(null)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300"
                >
                  {selectedZone}
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[268px] overflow-y-auto pr-1">
            {visibleZones.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                No zones match the current filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleZones.map((z) => {
                  const isSelected = selectedZone === z.zone_id;
                  const isHealthy = z.accuracy_pct >= 99;
                  const isWarn = z.accuracy_pct >= 95 && z.accuracy_pct < 99;
                  const dotColor = isHealthy
                    ? "bg-emerald-500"
                    : isWarn
                    ? "bg-amber-500"
                    : "bg-rose-500";
                  const barColor = isHealthy
                    ? "bg-emerald-500"
                    : isWarn
                    ? "bg-amber-500"
                    : "bg-rose-500";
                  const pctBadge = isHealthy
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                    : isWarn
                    ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                    : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300";

                  return (
                    <button
                      key={z.zone_id}
                      type="button"
                      onClick={() => setSelectedZone(isSelected ? null : z.zone_id)}
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        isSelected
                          ? "border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/50 dark:bg-blue-950/30"
                          : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:bg-white dark:hover:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 font-mono text-xs font-bold text-slate-900 dark:text-white">
                          <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                          {z.zone_id}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${pctBadge}`}>
                          {z.accuracy_pct}%
                        </span>
                      </div>

                      <div className="mt-2.5 h-2 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                          style={{ width: `${Math.max(3, Math.min(100, z.accuracy_pct))}%` }}
                        />
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          <strong className="font-semibold text-slate-700 dark:text-slate-200">{z.scanned}</strong> / {z.expected} scanned
                        </span>
                        <div className="flex items-center gap-1.5 tabular-nums">
                          {z.missing > 0 && (
                            <span className="rounded-md bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                              {z.missing} missing
                            </span>
                          )}
                          {z.misplaced > 0 && (
                            <span className="rounded-md bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                              {z.misplaced} misplaced
                            </span>
                          )}
                          {z.missing === 0 && z.misplaced === 0 && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                              Matched
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Product-Scaled Discrepancy Workbench */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("missing")}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === "missing"
                  ? "bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 ring-1 ring-rose-300/70 dark:ring-rose-700/60"
                  : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              Missing / Unscanned
              <span className="rounded-full bg-white/80 dark:bg-slate-900/80 px-2 py-0.5 text-[11px] tabular-nums">
                {filteredMissing.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("misplaced")}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === "misplaced"
                  ? "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 ring-1 ring-amber-300/70 dark:ring-amber-700/60"
                  : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              Misplaced Items
              <span className="rounded-full bg-white/80 dark:bg-slate-900/80 px-2 py-0.5 text-[11px] tabular-nums">
                {filteredMisplaced.length}
              </span>
            </button>
          </div>

          {/* Group Mode + Search */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950/60">
              <button
                type="button"
                onClick={() => setGroupMode("sku")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  groupMode === "sku"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                By Product (SKU)
              </button>
              <button
                type="button"
                onClick={() => setGroupMode("epc")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  groupMode === "epc"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                By Tag (EPC)
              </button>
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search product, SKU, or EPC..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800/80">
          {activeTab === "missing" ? (
            groupMode === "sku" ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Product &amp; SKU</th>
                    <th className="py-2.5 px-3 font-semibold">Expected Zone</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Missing Qty</th>
                    <th className="py-2.5 px-3 font-semibold">Last Scanned</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Tags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {groupedMissing.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                        All expected items accounted for in RFID scans.
                      </td>
                    </tr>
                  ) : (
                    groupedMissing.slice(startIdx, startIdx + PAGE_SIZE).map((g) => {
                      const isOpen = !!expandedKeys[g.key];
                      return (
                        <React.Fragment key={g.key}>
                          <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-800 dark:text-slate-100">{g.name}</div>
                              <div className="text-[11px] font-mono text-slate-400">{g.sku}</div>
                            </td>
                            <td className="py-3 px-3">
                              <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono font-semibold text-slate-700 dark:text-slate-200">
                                {g.expected_zone}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right">
                              <span className="inline-flex items-center rounded-full bg-rose-50 dark:bg-rose-950/60 px-2.5 py-0.5 font-bold tabular-nums text-rose-700 dark:text-rose-300">
                                {g.epcs.length} {g.epcs.length === 1 ? "unit" : "units"}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                              <span className="inline-flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                                {g.latest_seen_at ? `${formatRelativeAge(g.latest_seen_at)} ago` : "Never scanned"}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => toggleExpand(g.key)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {isOpen ? "Hide EPCs" : "View EPCs"}
                                {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              </button>
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-slate-50/60 dark:bg-slate-950/40">
                              <td colSpan={5} className="px-4 py-3">
                                <div className="flex flex-wrap gap-1.5">
                                  {g.epcs.map((epc) => (
                                    <span
                                      key={epc}
                                      className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-600 dark:text-slate-300"
                                    >
                                      {epc}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Product &amp; SKU</th>
                    <th className="py-2.5 px-3 font-semibold">RFID Tag (EPC)</th>
                    <th className="py-2.5 px-3 font-semibold">Expected Zone</th>
                    <th className="py-2.5 px-4 font-semibold">Last Scanned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredMissing.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                        All expected items accounted for in RFID scans.
                      </td>
                    </tr>
                  ) : (
                    filteredMissing.slice(startIdx, startIdx + PAGE_SIZE).map((r) => (
                      <tr key={r.epc} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</div>
                          <div className="text-[11px] font-mono text-slate-400">{r.sku}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300">{r.epc}</td>
                        <td className="py-3 px-3">
                          <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono font-semibold text-slate-700 dark:text-slate-200">
                            {r.expected_zone}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                          {r.last_seen_at ? `${formatRelativeAge(r.last_seen_at)} ago` : "Never scanned"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )
          ) : groupMode === "sku" ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-4 font-semibold">Product &amp; SKU</th>
                  <th className="py-2.5 px-3 font-semibold">Zone Mismatch</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Misplaced Qty</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {groupedMisplaced.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                      All scanned garments are in their expected zones.
                    </td>
                  </tr>
                ) : (
                  groupedMisplaced.slice(startIdx, startIdx + PAGE_SIZE).map((g) => {
                    const isOpen = !!expandedKeys[g.key];
                    return (
                      <React.Fragment key={g.key}>
                        <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">{g.name}</div>
                            <div className="text-[11px] font-mono text-slate-400">{g.sku}</div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="inline-flex items-center gap-1.5 font-mono">
                              <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-700 dark:text-slate-200">
                                {g.expected_zone}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-400" />
                              <span className="rounded-md bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                                Found in {g.scanned_zone}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <span className="inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 font-bold tabular-nums text-amber-700 dark:text-amber-300">
                              {g.epcs.length} {g.epcs.length === 1 ? "unit" : "units"}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => toggleExpand(g.key)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {isOpen ? "Hide EPCs" : "View EPCs"}
                              {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/60 dark:bg-slate-950/40">
                            <td colSpan={4} className="px-4 py-3">
                              <div className="flex flex-wrap gap-1.5">
                                {g.epcs.map((epc) => (
                                  <span
                                    key={epc}
                                    className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-600 dark:text-slate-300"
                                  >
                                    {epc}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-4 font-semibold">Product &amp; SKU</th>
                  <th className="py-2.5 px-3 font-semibold">RFID Tag (EPC)</th>
                  <th className="py-2.5 px-3 font-semibold">Zone Mismatch</th>
                  <th className="py-2.5 px-4 font-semibold">Suggested Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredMisplaced.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                      All scanned garments are in their expected zones.
                    </td>
                  </tr>
                ) : (
                  filteredMisplaced.slice(startIdx, startIdx + PAGE_SIZE).map((r) => (
                    <tr key={r.epc} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</div>
                        <div className="text-[11px] font-mono text-slate-400">{r.sku}</div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300">{r.epc}</td>
                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1.5 font-mono">
                          <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-700 dark:text-slate-200">
                            {r.expected_zone}
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span className="rounded-md bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                            Found in {r.scanned_zone}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        Return to <span className="font-mono font-semibold">{r.expected_zone}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        {activeRowsCount > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-1 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, activeRowsCount)} of {activeRowsCount}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2 font-medium tabular-nums">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
