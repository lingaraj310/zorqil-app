import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  LayoutGrid,
  List,
  PackageCheck,
  RefreshCw,
  Search,
  Tag,
  Warehouse,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import type { ZoneItem, ZoneSummary } from "../types/inventra";
import { getApparelImage } from "../utils/apparel";
import { formatInr } from "../utils/format";

type WarehouseTab = "available" | "queue" | "tags";
type ViewMode = "cards" | "table";

interface VariantStock {
  size: string;
  color: string;
  count: number;
  epcs: string[];
}

interface ProductStockGroup {
  sku: string;
  name: string;
  category: string;
  color: string;
  selling_price: number;
  totalUnits: number;
  variants: VariantStock[];
  allEpcs: string[];
  suggestedZone: string;
}

const FLOOR_ZONE_MAP: Record<string, string> = {
  Shirt: "G1-SHIRTS",
  Shirts: "G1-SHIRTS",
  Pant: "G2-PANTS",
  Pants: "G2-PANTS",
  Dress: "F1-DRESSES",
  Dresses: "F1-DRESSES",
  Formal: "F1-DRESSES",
};

// Color Swatch Mapping for apparel preview
const COLOR_HEX_MAP: Record<string, string> = {
  "Sky Blue": "#38bdf8",
  "Pure White": "#f8fafc",
  "Navy Blue": "#1e3a8a",
  "Navy": "#1e3a8a",
  "Deep Indigo": "#1e1b4b",
  "Khaki": "#d4b886",
  "Khaki Tan": "#c2a66e",
  "Olive Green": "#556b2f",
  "Army Olive": "#4d5d33",
  "Blush Pink": "#f472b6",
  "Emerald": "#059669",
  "Emerald Teal": "#0d9488",
  "Midnight Black": "#334155",
  "Charcoal Black": "#334155",
  "Heather Grey": "#94a3b8",
  "Crimson Check": "#dc2626",
};

// Rich fallback dummy stock in case database is freshly wiped or empty
const DUMMY_WAREHOUSE_ITEMS: ZoneItem[] = [
  { epc: "E280117000000201000000E1", sku: "SHIRT-OXF-BLU-M", name: "Classic Oxford Shirt", category: "Shirt", size: "M", color: "Sky Blue", selling_price: 899, status: "IN_WAREHOUSE", last_rssi: -55, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E2", sku: "SHIRT-OXF-BLU-L", name: "Classic Oxford Shirt", category: "Shirt", size: "L", color: "Sky Blue", selling_price: 899, status: "IN_WAREHOUSE", last_rssi: -54, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E3", sku: "SHIRT-OXF-WHT-S", name: "Formal Crisp White Shirt", category: "Shirt", size: "S", color: "Pure White", selling_price: 1199, status: "IN_WAREHOUSE", last_rssi: -56, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E4", sku: "SHIRT-OXF-WHT-M", name: "Formal Crisp White Shirt", category: "Shirt", size: "M", color: "Pure White", selling_price: 1199, status: "IN_WAREHOUSE", last_rssi: -53, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E5", sku: "SHIRT-OXF-WHT-L", name: "Formal Crisp White Shirt", category: "Shirt", size: "L", color: "Pure White", selling_price: 1199, status: "IN_WAREHOUSE", last_rssi: -55, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E6", sku: "SHIRT-LIN-OLV-M", name: "Linen Casual Resort Shirt", category: "Shirt", size: "M", color: "Olive Green", selling_price: 1349, status: "IN_WAREHOUSE", last_rssi: -52, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E7", sku: "SHIRT-LIN-OLV-L", name: "Linen Casual Resort Shirt", category: "Shirt", size: "L", color: "Olive Green", selling_price: 1349, status: "IN_WAREHOUSE", last_rssi: -54, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E8", sku: "PANT-DNM-IND-30", name: "Slim Tapered Indigo Jeans", category: "Pant", size: "30", color: "Deep Indigo", selling_price: 1599, status: "IN_WAREHOUSE", last_rssi: -56, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000E9", sku: "PANT-DNM-IND-32", name: "Slim Tapered Indigo Jeans", category: "Pant", size: "32", color: "Deep Indigo", selling_price: 1599, status: "IN_WAREHOUSE", last_rssi: -55, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000EA", sku: "PANT-DNM-IND-34", name: "Slim Tapered Indigo Jeans", category: "Pant", size: "34", color: "Deep Indigo", selling_price: 1599, status: "IN_WAREHOUSE", last_rssi: -57, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000EB", sku: "PANT-CHN-KHK-32", name: "Stretch Chino Trousers", category: "Pant", size: "32", color: "Khaki", selling_price: 1199, status: "IN_WAREHOUSE", last_rssi: -54, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000EC", sku: "PANT-CHN-KHK-34", name: "Stretch Chino Trousers", category: "Pant", size: "34", color: "Khaki", selling_price: 1199, status: "IN_WAREHOUSE", last_rssi: -53, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000ED", sku: "PANT-CRG-OLV-30", name: "Utility Cargo Pants", category: "Pant", size: "30", color: "Army Olive", selling_price: 1499, status: "IN_WAREHOUSE", last_rssi: -55, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000EE", sku: "DRESS-MIDI-EMR-M", name: "Emerald Pleated Midi Dress", category: "Dress", size: "M", color: "Emerald", selling_price: 2299, status: "IN_WAREHOUSE", last_rssi: -53, last_seen_at: null, is_simulated: true },
  { epc: "E280117000000201000000EF", sku: "FORMAL-BLZ-NVY-L", name: "Structured Formal Blazer", category: "Formal", size: "L", color: "Navy Blue", selling_price: 2999, status: "IN_WAREHOUSE", last_rssi: -50, last_seen_at: null, is_simulated: true },
];

export const WarehousePage: React.FC = () => {
  const { eventTick } = useLiveStream();
  const [items, setItems] = useState<ZoneItem[]>([]);
  const [zones, setZones] = useState<ZoneSummary[]>([]);
  const [isUsingDummy, setIsUsingDummy] = useState(false);
  const [loading, setLoading] = useState(false);

  // Tab & View Mode
  const [activeTab, setActiveTab] = useState<WarehouseTab>("available");
  const [viewMode, setViewMode] = useState<ViewMode>("cards");

  // Category filter
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");

  // Selection & Transfers
  const [selectedEpcs, setSelectedEpcs] = useState<string[]>([]);
  const [targetZone, setTargetZone] = useState("G1-SHIRTS");
  const [cardTargetZones, setCardTargetZones] = useState<Record<string, string>>({});
  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedSkus, setExpandedSkus] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [whRes, zonesRes] = await Promise.all([
        endpoints.warehouseStock(),
        endpoints.zones(true),
      ]);

      const loaded: ZoneItem[] = Array.isArray(whRes)
        ? whRes
        : (whRes as { items?: ZoneItem[] })?.items || [];

      if (loaded.length > 0) {
        setItems(loaded);
        setIsUsingDummy(false);
      } else {
        setItems(DUMMY_WAREHOUSE_ITEMS);
        setIsUsingDummy(true);
      }

      setZones(zonesRes || []);
    } catch {
      setItems(DUMMY_WAREHOUSE_ITEMS);
      setIsUsingDummy(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  // Normalization helper for category filtering
  const normalizeCategory = (cat: string) => {
    const c = (cat || "").toLowerCase();
    if (c.includes("shirt")) return "Shirts";
    if (c.includes("pant") || c.includes("jean") || c.includes("trouser")) return "Pants";
    if (c.includes("dress") || c.includes("formal") || c.includes("blazer")) return "Dresses & Formal";
    return cat || "Other";
  };

  // Aggregate warehouse items by Product SKU/Name
  const productStockGroups = useMemo<ProductStockGroup[]>(() => {
    const map = new Map<string, ProductStockGroup>();

    for (const item of items) {
      const productKey = `${item.name}::${item.category}`;
      let prod = map.get(productKey);

      if (!prod) {
        prod = {
          sku: item.sku,
          name: item.name,
          category: item.category,
          color: item.color,
          selling_price: item.selling_price,
          totalUnits: 0,
          variants: [],
          allEpcs: [],
          suggestedZone: FLOOR_ZONE_MAP[item.category] || "G1-SHIRTS",
        };
        map.set(productKey, prod);
      }

      prod.totalUnits += 1;
      prod.allEpcs.push(item.epc);

      const variantMatch = prod.variants.find(
        (v) => v.size === item.size && v.color === item.color
      );
      if (variantMatch) {
        variantMatch.count += 1;
        variantMatch.epcs.push(item.epc);
      } else {
        prod.variants.push({
          size: item.size,
          color: item.color,
          count: 1,
          epcs: [item.epc],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.totalUnits - a.totalUnits);
  }, [items]);

  // Total warehouse stock valuation
  const totalWarehouseValue = useMemo(() => {
    return items.reduce((sum, item) => sum + (item.selling_price || 0), 0);
  }, [items]);

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: items.length };
    for (const item of items) {
      const norm = normalizeCategory(item.category);
      counts[norm] = (counts[norm] || 0) + 1;
    }
    return counts;
  }, [items]);

  // Compute smart restock recommendations per sales floor zone
  const restockQueue = useMemo(() => {
    const floorZones = zones.filter((z) =>
      ["G1-SHIRTS", "G2-PANTS", "F1-DRESSES"].includes(z.zone_id)
    );

    return floorZones.map((z) => {
      const needed = Math.max(0, z.capacity - z.active_count);
      const isUrgent = z.health_status === "CRITICAL" || z.health_status === "LOW";

      const availableItems = items.filter((i) => {
        const norm = normalizeCategory(i.category);
        if (z.zone_id === "G1-SHIRTS") return norm === "Shirts";
        if (z.zone_id === "G2-PANTS") return norm === "Pants";
        if (z.zone_id === "F1-DRESSES") return norm === "Dresses & Formal";
        return false;
      });

      const replenishCount = Math.min(needed, availableItems.length);
      const replenishEpcs = availableItems.slice(0, replenishCount).map((i) => i.epc);

      return {
        zone: z,
        needed,
        isUrgent,
        targetCategory:
          z.zone_id === "G1-SHIRTS"
            ? "Shirts"
            : z.zone_id === "G2-PANTS"
            ? "Pants"
            : "Dresses & Formal",
        availableCount: availableItems.length,
        replenishCount,
        replenishEpcs,
      };
    });
  }, [zones, items]);

  const urgentZonesWithStock = useMemo(() => {
    return restockQueue.filter((q) => q.replenishCount > 0);
  }, [restockQueue]);

  // Quick Restock action
  const handleQuickRestock = async (zoneId: string, epcsToMove: string[]) => {
    if (epcsToMove.length === 0) return;
    setBusyZoneId(zoneId);
    setMsg(null);
    try {
      if (isUsingDummy) {
        setItems((prev) => prev.filter((i) => !epcsToMove.includes(i.epc)));
        setMsg({
          type: "success",
          text: `Transferred ${epcsToMove.length} reserve garment(s) from Backroom to ${zoneId}.`,
        });
      } else {
        const res = await endpoints.transferWarehouse(epcsToMove, zoneId);
        setMsg({
          type: "success",
          text: `Restocked ${res.moved_count} garment(s) from Backroom to ${zoneId}.`,
        });
        await load();
      }
    } catch (err: unknown) {
      setMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to transfer inventory.",
      });
    } finally {
      setBusyZoneId(null);
    }
  };

  // Transfer specific product units
  const handleTransferUnits = async (epcs: string[], target: string, count: number) => {
    const slice = epcs.slice(0, count);
    if (slice.length === 0) return;
    setMsg(null);
    try {
      if (isUsingDummy) {
        setItems((prev) => prev.filter((i) => !slice.includes(i.epc)));
        setMsg({
          type: "success",
          text: `Transferred ${slice.length} unit(s) to ${target}.`,
        });
      } else {
        const res = await endpoints.transferWarehouse(slice, target);
        setMsg({
          type: "success",
          text: `Moved ${res.moved_count} unit(s) to ${target}.`,
        });
        await load();
      }
    } catch (err: unknown) {
      setMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to transfer inventory.",
      });
    }
  };

  // Manual Bulk Transfer for selected EPCs
  const handleTransferSelected = async () => {
    if (selectedEpcs.length === 0) return;
    setMsg(null);
    try {
      if (isUsingDummy) {
        setItems((prev) => prev.filter((i) => !selectedEpcs.includes(i.epc)));
        setMsg({
          type: "success",
          text: `Transferred ${selectedEpcs.length} garment(s) to ${targetZone}.`,
        });
        setSelectedEpcs([]);
      } else {
        const res = await endpoints.transferWarehouse(selectedEpcs, targetZone);
        setMsg({
          type: "success",
          text: `Transferred ${res.moved_count} garment(s) from G5-WAREHOUSE to ${targetZone}.`,
        });
        setSelectedEpcs([]);
        await load();
      }
    } catch (err: unknown) {
      setMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to transfer inventory.",
      });
    }
  };

  const toggleSelectEpc = (epc: string) => {
    setSelectedEpcs((prev) =>
      prev.includes(epc) ? prev.filter((x) => x !== epc) : [...prev, epc]
    );
  };

  const toggleSelectAll = () => {
    if (selectedEpcs.length === filteredItems.length) {
      setSelectedEpcs([]);
    } else {
      setSelectedEpcs(filteredItems.map((i) => i.epc));
    }
  };

  const toggleSkuExpand = (key: string) => {
    setExpandedSkus((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProducts = useMemo(() => {
    return productStockGroups.filter((p) => {
      const normCat = normalizeCategory(p.category);
      if (selectedCategory !== "ALL" && normCat !== selectedCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        p.name.toLowerCase().includes(normalizedQuery) ||
        p.sku.toLowerCase().includes(normalizedQuery) ||
        p.category.toLowerCase().includes(normalizedQuery) ||
        p.variants.some(
          (v) =>
            v.size.toLowerCase().includes(normalizedQuery) ||
            v.color.toLowerCase().includes(normalizedQuery)
        )
      );
    });
  }, [productStockGroups, selectedCategory, normalizedQuery]);

  const filteredItems = useMemo(() => {
    return items.filter((i) => {
      const normCat = normalizeCategory(i.category);
      if (selectedCategory !== "ALL" && normCat !== selectedCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        i.name.toLowerCase().includes(normalizedQuery) ||
        i.sku.toLowerCase().includes(normalizedQuery) ||
        i.epc.toLowerCase().includes(normalizedQuery) ||
        i.category.toLowerCase().includes(normalizedQuery) ||
        i.size.toLowerCase().includes(normalizedQuery) ||
        i.color.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [items, selectedCategory, normalizedQuery]);

  return (
    <div className="space-y-4">
      {/* ========================================================================= */}
      {/* 1. TOP COMMAND BAR: TITLE + TELEMETRY PILLS + REFRESH                     */}
      {/* ========================================================================= */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Warehouse className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight font-display">
                Warehouse Stock &amp; Floor Restock
              </h2>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                G5-WAREHOUSE
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Backroom reserve inventory, rack capacity deficits, and sales floor transfers.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-blue-600" : ""}`} />
              <span>Refresh Stock</span>
            </button>
          </div>
        </div>

        {/* 4-Card KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-medium">
              <span>Reserve Units</span>
              <Boxes className="w-3.5 h-3.5 text-blue-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums flex items-baseline gap-1.5">
              {items.length}
              <span className="text-xs font-normal text-slate-400">garments</span>
            </div>
            <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
              <span>Backroom Fill</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300 font-mono">
                {Math.round((items.length / 120) * 100)}% (120 cap)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600"
                style={{ width: `${Math.min(100, Math.round((items.length / 120) * 100))}%` }}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-medium">
              <span>Unique Styles</span>
              <Layers className="w-3.5 h-3.5 text-slate-500" />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums flex items-baseline gap-1.5">
              {productStockGroups.length}
              <span className="text-xs font-normal text-slate-400">SKUs</span>
            </div>
            <p className="text-[11px] text-slate-500 pt-1 truncate">
              {categoryCounts["Shirts"] || 0} Shirts · {categoryCounts["Pants"] || 0} Pants · {categoryCounts["Dresses & Formal"] || 0} Dresses
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-medium">
              <span>Reserve Valuation</span>
              <Tag className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatInr(totalWarehouseValue)}
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              ₹{Math.round(totalWarehouseValue / Math.max(1, items.length))} avg unit retail
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-medium">
              <span>Floor Restock Status</span>
              <AlertTriangle className={`w-3.5 h-3.5 ${urgentZonesWithStock.length > 0 ? "text-amber-500" : "text-emerald-600"}`} />
            </div>
            <div className="text-xl font-bold tabular-nums">
              {urgentZonesWithStock.length > 0 ? (
                <span className="text-amber-600 dark:text-amber-400">
                  {urgentZonesWithStock.length} Racks Low
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400">Racks Stocked</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              {urgentZonesWithStock.length > 0
                ? "Reserve units ready to move"
                : "All floor racks within target"}
            </p>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. LOW FLOOR STOCK — QUICK REPLENISH                                      */}
      {/* ========================================================================= */}
      {urgentZonesWithStock.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Low Floor Stock — Quick Replenish
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Matched with available G5-WAREHOUSE reserve
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {urgentZonesWithStock.map((q) => {
              const isBusy = busyZoneId === q.zone.zone_id;
              const occPct = Math.round((q.zone.active_count / Math.max(1, q.zone.capacity)) * 100);

              return (
                <div
                  key={q.zone.zone_id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {q.zone.zone_id}
                      </div>
                      <div className="text-[11px] text-slate-500">{q.zone.name}</div>
                    </div>
                    <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                      {occPct}% full
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>Capacity gap:</span>
                    <strong className="text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                      {q.needed} needed
                    </strong>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleQuickRestock(q.zone.zone_id, q.replenishEpcs)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold text-xs transition disabled:opacity-50"
                  >
                    {isBusy ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Moving...</span>
                      </>
                    ) : (
                      <>
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>Move +{q.replenishCount} {q.targetCategory} to Rack</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Feedback Toast */}
      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            msg.type === "success"
              ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
              : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {msg.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{msg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMsg(null)}
            className="text-xs font-bold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. MAIN WAREHOUSE INVENTORY SECTION                                       */}
      {/* ========================================================================= */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("available")}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === "available"
                  ? "bg-slate-900 dark:bg-blue-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <PackageCheck className="w-3.5 h-3.5" />
              <span>Available Stock</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === "available" ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                {items.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === "queue"
                  ? "bg-slate-900 dark:bg-blue-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>Floor Restock Queue</span>
              {urgentZonesWithStock.length > 0 && (
                <span className="rounded bg-amber-500 text-white px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                  {urgentZonesWithStock.length} Low
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("tags")}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === "tags"
                  ? "bg-slate-900 dark:bg-blue-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Individual EPCs</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === "tags" ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                {items.length}
              </span>
            </button>
          </div>

          {/* View Mode & Search */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            {activeTab === "available" && (
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  className={`p-1.5 rounded text-xs transition ${
                    viewMode === "cards"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold"
                      : "text-slate-400 hover:text-slate-600"
                  }`}
                  title="Card View"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`p-1.5 rounded text-xs transition ${
                    viewMode === "table"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold"
                      : "text-slate-400 hover:text-slate-600"
                  }`}
                  title="Table View"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search style, SKU, size, or color..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>
        </div>

        {/* TAB 1: Available Products & Units */}
        {activeTab === "available" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {["ALL", "Shirts", "Pants", "Dresses & Formal"].map((cat) => {
                  const count = categoryCounts[cat] || 0;
                  const isSelected = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        isSelected
                          ? "bg-slate-900 dark:bg-blue-600 text-white"
                          : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span>{cat === "ALL" ? "All Garments" : cat}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          isSelected ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="text-xs text-slate-500 tabular-nums">
                Showing <strong className="text-slate-800 dark:text-slate-200">{filteredProducts.length}</strong> styles ·{" "}
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {filteredItems.length} units in reserve
                </span>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                No warehouse products match your filter criteria.
              </div>
            ) : viewMode === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredProducts.map((p) => {
                  const isOpen = !!expandedSkus[p.sku];
                  const totalValue = p.selling_price * p.totalUnits;
                  const target = cardTargetZones[p.sku] || p.suggestedZone;
                  const imgSrc = getApparelImage(p.sku, p.name, p.category, p.color);

                  return (
                    <div
                      key={p.sku}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-3">
                          <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200 dark:border-slate-700">
                            <img
                              src={imgSrc}
                              alt={p.name}
                              className="w-full h-full object-cover object-top"
                              loading="lazy"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2 mb-0.5">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {p.category} · <span className="font-mono">{p.sku}</span>
                              </span>
                              <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                                {p.totalUnits} {p.totalUnits === 1 ? "unit" : "units"}
                              </span>
                            </div>
                            <h3 className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                              {p.name}
                            </h3>
                            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                              {formatInr(p.selling_price)} unit MRP
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {p.variants.map((v) => {
                            const swatchHex = COLOR_HEX_MAP[v.color] || "#94a3b8";
                            return (
                              <div
                                key={`${v.size}-${v.color}`}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2 py-0.5 text-[11px]"
                              >
                                <span
                                  className="w-2 h-2 rounded-full border border-black/10 shrink-0"
                                  style={{ backgroundColor: swatchHex }}
                                  title={v.color}
                                />
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {v.size}
                                </span>
                                <span className="text-slate-400">{v.color}</span>
                                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                  ×{v.count}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={target}
                            onChange={(e) =>
                              setCardTargetZones((prev) => ({ ...prev, [p.sku]: e.target.value }))
                            }
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-medium text-slate-800 dark:text-slate-200 outline-none"
                            title="Target rack"
                          >
                            <option value="G1-SHIRTS">G1-SHIRTS (Display Floor)</option>
                            <option value="G2-PANTS">G2-PANTS (Display Floor)</option>
                            <option value="F1-DRESSES">F1-DRESSES (Display Floor)</option>
                            <option value="F2-DISPATCH">F2-DISPATCH (Staging)</option>
                          </select>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleTransferUnits(p.allEpcs, target, 1)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition"
                              title="Transfer 1 unit to rack"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span>Restock 1</span>
                            </button>

                            {p.totalUnits > 1 && (
                              <button
                                type="button"
                                onClick={() => handleTransferUnits(p.allEpcs, target, p.totalUnits)}
                                className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                                title="Transfer all units to rack"
                              >
                                All ({p.totalUnits})
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Collapsible EPC tags */}
                        <div className="flex items-center justify-between text-[11px] pt-1">
                          <button
                            type="button"
                            onClick={() => toggleSkuExpand(p.sku)}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-blue-600 font-medium transition"
                          >
                            {isOpen ? "Hide RFID Tags" : `Inspect ${p.allEpcs.length} EPC Tags`}
                            {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                          <span className="text-slate-400 font-mono">
                            Stock MRP: {formatInr(totalValue)}
                          </span>
                        </div>

                        {isOpen && (
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 border border-slate-200/80 dark:border-slate-700 space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Physical EPCs in Carton:
                            </div>
                            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                              {p.allEpcs.map((epc) => (
                                <span
                                  key={epc}
                                  className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300"
                                >
                                  {epc}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/90 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3">Product / Thumbnail</th>
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Variants</th>
                      <th className="py-2.5 px-3 text-right">Available Qty</th>
                      <th className="py-2.5 px-3 text-right">Unit MRP</th>
                      <th className="py-2.5 px-3 text-right">Stock Valuation</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProducts.map((p) => {
                      const imgSrc = getApparelImage(p.sku, p.name, p.category, p.color);
                      return (
                        <tr key={p.sku} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={imgSrc}
                                alt={p.name}
                                className="w-9 h-9 rounded-lg object-cover object-top border border-slate-200"
                              />
                              <span className="font-semibold text-slate-900 dark:text-white">{p.name}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{p.sku}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 font-medium">
                            {p.category}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap gap-1 max-w-xs">
                              {p.variants.map((v) => (
                                <span
                                  key={`${v.size}-${v.color}`}
                                  className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium"
                                >
                                  {v.size}/{v.color}: <strong>{v.count}</strong>
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                            {p.totalUnits}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {formatInr(p.selling_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatInr(p.selling_price * p.totalUnits)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleTransferUnits(p.allEpcs, p.suggestedZone, 1)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold text-xs transition"
                            >
                              <ArrowRight className="w-3 h-3" />
                              <span>Restock 1 → {p.suggestedZone}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Floor Restock Queue */}
        {activeTab === "queue" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <p>
                Sales floor display racks with active capacity deficits and matching reserve units in the backroom.
              </p>
              <span className="font-semibold text-blue-600">
                1-Click Restock pushes reserve garments directly to floor racks
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {restockQueue.map((q) => {
                const isBusy = busyZoneId === q.zone.zone_id;
                const canRestock = q.replenishCount > 0;
                const pct = Math.round((q.zone.active_count / Math.max(1, q.zone.capacity)) * 100);

                return (
                  <div
                    key={q.zone.zone_id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-sm font-bold text-slate-900 dark:text-white">
                            {q.zone.zone_id}
                            <span className="text-xs font-normal text-slate-400">· Level {q.zone.floor_number}</span>
                          </div>
                          <p className="text-xs text-slate-500 font-medium">
                            {q.zone.name} ({q.targetCategory})
                          </p>
                        </div>
                        <StatusBadge
                          status={q.isUrgent ? "CRITICAL" : "HEALTHY"}
                          label={q.isUrgent ? "Low Stock" : "Normal"}
                        />
                      </div>

                      {/* Capacity Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>Floor Occupancy</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                            {q.zone.active_count} / {q.zone.capacity} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${q.isUrgent ? "bg-rose-500" : "bg-emerald-500"}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>

                      {/* Backroom Availability stats */}
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between text-slate-500">
                          <span>Reserve in Backroom:</span>
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {q.availableCount} units
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>Recommended Restock:</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            +{q.replenishCount} units
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!canRestock || isBusy}
                      onClick={() => handleQuickRestock(q.zone.zone_id, q.replenishEpcs)}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-40 transition"
                    >
                      {isBusy ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Restocking...</span>
                        </>
                      ) : canRestock ? (
                        <>
                          <ArrowRight className="w-3.5 h-3.5" />
                          <span>Restock +{q.replenishCount} {q.targetCategory} to Floor</span>
                        </>
                      ) : (
                        "Rack Fully Stocked"
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: Raw Individual RFID Tags with Bulk Selector */}
        {activeTab === "tags" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="select-all"
                  checked={selectedEpcs.length === filteredItems.length && filteredItems.length > 0}
                  onChange={toggleSelectAll}
                  className="rounded border-slate-300 text-blue-600"
                />
                <label htmlFor="select-all" className="font-semibold text-slate-700 dark:text-slate-300">
                  Select All ({selectedEpcs.length} of {filteredItems.length} selected)
                </label>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Destination:</span>
                <select
                  value={targetZone}
                  onChange={(e) => setTargetZone(e.target.value)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-mono font-semibold"
                >
                  <option value="G1-SHIRTS">G1-SHIRTS (Display Floor)</option>
                  <option value="G2-PANTS">G2-PANTS (Display Floor)</option>
                  <option value="F1-DRESSES">F1-DRESSES (Display Floor)</option>
                  <option value="F2-DISPATCH">F2-DISPATCH (Staging)</option>
                </select>

                <button
                  type="button"
                  disabled={selectedEpcs.length === 0}
                  onClick={handleTransferSelected}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-semibold shadow-xs disabled:opacity-40 transition"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Transfer Selected ({selectedEpcs.length})</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3 w-10"></th>
                    <th className="py-2.5 px-3 font-mono">EPC Hex</th>
                    <th className="py-2.5 px-3">Garment Style</th>
                    <th className="py-2.5 px-3">SKU &amp; Variant</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3 text-right">Price</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                        Backroom warehouse G5-WAREHOUSE has no matching garments.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((r) => {
                      const isSelected = selectedEpcs.includes(r.epc);
                      const itemImg = getApparelImage(r.sku, r.name, r.category, r.color);

                      return (
                        <tr
                          key={r.epc}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition ${
                            isSelected ? "bg-blue-50/50 dark:bg-blue-950/30" : ""
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectEpc(r.epc)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{r.epc}</td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <img
                                src={itemImg}
                                alt={r.name}
                                className="w-8 h-8 rounded-lg object-cover object-top border border-slate-200 shrink-0"
                              />
                              <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-mono text-slate-500 text-[11px]">{r.sku}</span>
                            <span className="text-slate-400"> · </span>
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {r.size} / {r.color}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 font-medium">
                            {r.category}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                            {formatInr(r.selling_price)}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusBadge status={r.status} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
