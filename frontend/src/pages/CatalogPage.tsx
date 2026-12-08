import React, { useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  Layers,
  Plus,
  Search,
  Shirt,
  Tag,
  X,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import type { ProductItem, RfidTagItem } from "../types/inventra";
import { formatInr } from "../utils/format";
import { getApparelImage } from "../utils/apparel";

interface ProductThumbProps {
  sku?: string;
  name?: string;
  category?: string;
  color?: string;
  size?: "sm" | "md" | "lg";
}

function ProductThumb({ sku, name, category = "Shirt", color, size = "md" }: ProductThumbProps) {
  const [imgError, setImgError] = useState(false);
  const src = getApparelImage(sku, name, category, color);

  const dimClasses =
    size === "lg"
      ? "w-20 h-20 sm:w-24 sm:h-24 rounded-2xl"
      : size === "sm"
      ? "w-9 h-9 rounded-lg"
      : "w-11 h-11 sm:w-12 sm:h-12 rounded-xl";

  if (imgError) {
    const cat = (category || "").toLowerCase();
    const isBottom = cat.includes("pant") || cat.includes("jean") || cat.includes("trouser");
    const isDress = cat.includes("dress");
    const isFormal = cat.includes("formal");

    return (
      <div
        className={`${dimClasses} bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-slate-500`}
      >
        {isBottom ? (
          <Layers className="w-5 h-5" />
        ) : isDress ? (
          <Shirt className="w-5 h-5" />
        ) : isFormal ? (
          <Briefcase className="w-5 h-5" />
        ) : (
          <Shirt className="w-5 h-5" />
        )}
      </div>
    );
  }

  return (
    <div
      className={`${dimClasses} relative shrink-0 overflow-hidden border border-slate-200/90 dark:border-slate-700/80 shadow-2xs bg-slate-100 dark:bg-slate-800 group`}
    >
      <img
        src={src}
        alt={name || sku || "Apparel item"}
        onError={() => setImgError(true)}
        className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
        loading="lazy"
      />
    </div>
  );
}

export const CatalogPage: React.FC = () => {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [selectedSkus, setSelectedSkus] = useState<string[]>([]);

  const [detailProduct, setDetailProduct] = useState<ProductItem | null>(null);
  const [skuTags, setSkuTags] = useState<RfidTagItem[]>([]);

  const [adjustProduct, setAdjustProduct] = useState<ProductItem | null>(null);
  const [adjustStatus, setAdjustStatus] = useState<"ON_FLOOR" | "IN_WAREHOUSE">("ON_FLOOR");
  const [adjustZone, setAdjustZone] = useState("G1-SHIRTS");
  const [adjustCount, setAdjustCount] = useState(4);
  const [adjustBusy, setAdjustBusy] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    sku: "",
    gtin_barcode: "",
    name: "",
    brand: "INVENTRA Basics",
    category: "Shirt",
    size: "M",
    color: "Navy",
    fabric: "100% Cotton",
    cost_price: "450",
    mrp_price: "999",
    selling_price: "899",
    hsn_code: "62052000",
    low_stock_threshold: "4",
    default_zone_id: "G1-SHIRTS",
  });
  const [error, setError] = useState<string | null>(null);

  const { subscribe } = useLiveStream();

  const load = useCallback(async () => {
    const list = await endpoints.catalog(category, search);
    setProducts(list);
  }, [category, search]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return subscribe((ev) => {
      if (
        ev.type === "RFID_TAG_DELETED" ||
        ev.type === "CATALOG_UPDATED" ||
        ev.type === "ITEM_ENCODED" ||
        ev.type === "ITEMS_IMPORTED"
      ) {
        void load();
        if (ev.type === "RFID_TAG_DELETED" && detailProduct) {
          const deletedSku = ev.payload?.sku ? String(ev.payload.sku) : null;
          if (deletedSku && deletedSku === detailProduct.sku) {
            if (ev.payload?.product_deleted) {
              setDetailProduct(null);
              setSkuTags([]);
            } else {
              void endpoints
                .rfidTags("", "", detailProduct.sku)
                .then((all) => setSkuTags(all.filter((t) => t.sku === detailProduct.sku)))
                .catch(() => {});
            }
          }
        }
      }
    });
  }, [subscribe, load, detailProduct]);

  // Handle ESC key to close any active modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (detailProduct) setDetailProduct(null);
        if (adjustProduct) setAdjustProduct(null);
        if (showAdd) setShowAdd(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [detailProduct, adjustProduct, showAdd]);

  const inspectDetails = async (product: ProductItem) => {
    setDetailProduct(product);
    const all = await endpoints.rfidTags("", "", product.sku);
    setSkuTags(all.filter((t) => t.sku === product.sku));
  };

  const openAdjust = (product: ProductItem) => {
    setAdjustProduct(product);
    setAdjustZone(product.default_zone_id || "G1-SHIRTS");
    setAdjustStatus("ON_FLOOR");
    setAdjustCount(4);
    setError(null);
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    setAdjustBusy(true);
    setError(null);
    try {
      await endpoints.encodeTags({
        sku: adjustProduct.sku,
        zone_id: adjustStatus === "IN_WAREHOUSE" ? "G5-WAREHOUSE" : adjustZone,
        status: adjustStatus,
        count: Math.max(1, Number(adjustCount) || 1),
        is_simulated: true,
      });
      setAdjustProduct(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stock adjustment failed");
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await endpoints.createProduct({
        ...form,
        cost_price: Number(form.cost_price),
        mrp_price: Number(form.mrp_price),
        selling_price: Number(form.selling_price),
        low_stock_threshold: Number(form.low_stock_threshold),
      });
      setShowAdd(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create SKU");
    }
  };

  const allSelected = products.length > 0 && selectedSkus.length === products.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelectedSkus([]);
    else setSelectedSkus(products.map((p) => p.sku));
  };
  const toggleRow = (sku: string) => {
    setSelectedSkus((prev) =>
      prev.includes(sku) ? prev.filter((s) => s !== sku) : [...prev, sku]
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, name, or GTIN barcode..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm shadow-sm outline-none focus:ring-2 focus:ring-blue-500/25"
            />
          </div>
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
            {[
              { val: "", label: "All" },
              { val: "Shirt", label: "Shirts" },
              { val: "Pant", label: "Pants" },
              { val: "Dress", label: "Dresses" },
              { val: "Formal", label: "Formal" },
            ].map((cat) => (
              <button
                key={cat.label}
                type="button"
                onClick={() => setCategory(cat.val)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  category === cat.val
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Apparel SKU
        </button>
      </div>

      {selectedSkus.length > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 px-4 py-2 text-xs">
          <span className="font-semibold text-blue-800 dark:text-blue-200">
            {selectedSkus.length} SKU{selectedSkus.length > 1 ? "s" : ""} selected
          </span>
          <button
            type="button"
            onClick={() => setSelectedSkus([])}
            className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Rich Apparel Catalog Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="min-w-full divide-y divide-slate-200/80 dark:divide-slate-800 text-sm">
          <thead className="bg-slate-50/70 dark:bg-slate-950/60">
            <tr>
              <th className="w-10 px-4 py-3.5 text-left">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all products"
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Product / Thumbnail
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                SKU &amp; Barcode
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Category / Fit
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Selling Price &amp; Margin
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Stock Availability
              </th>
              <th className="px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Primary Zone
              </th>
              <th className="px-4 py-3.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {products.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No apparel SKUs match the current filter.
                </td>
              </tr>
            ) : (
              products.map((r) => {
                const marginPct =
                  r.selling_price > 0
                    ? Math.round(((r.selling_price - r.cost_price) / r.selling_price) * 100)
                    : 0;
                const totalActive = r.on_floor_count + r.warehouse_count;
                const denom = Math.max(totalActive, r.low_stock_threshold * 2, 1);
                const fillPct = Math.min(100, Math.round((r.on_floor_count / denom) * 100));
                const isOut = r.on_floor_count === 0;
                const isLow = r.on_floor_count > 0 && r.on_floor_count <= r.low_stock_threshold;
                const barColor = isOut
                  ? "bg-rose-500"
                  : isLow
                  ? "bg-amber-500"
                  : "bg-emerald-500";
                const checked = selectedSkus.includes(r.sku);

                return (
                  <tr
                    key={r.sku}
                    className={`transition-colors ${
                      checked
                        ? "bg-blue-50/50 dark:bg-blue-950/25"
                        : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <td className="px-4 py-3.5 align-middle">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRow(r.sku)}
                        aria-label={`Select ${r.name}`}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </td>

                    {/* Product / Thumbnail */}
                    <td className="px-4 py-3.5 align-middle">
                      <div className="flex items-center gap-3 min-w-[210px]">
                        <ProductThumb
                          sku={r.sku}
                          name={r.name}
                          category={r.category}
                          color={r.color}
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                            {r.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {r.brand} · {r.fabric}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* SKU & Barcode */}
                    <td className="px-4 py-3.5 align-middle">
                      <button
                        type="button"
                        onClick={() => void inspectDetails(r)}
                        className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left block"
                      >
                        {r.sku}
                      </button>
                      <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                        {r.gtin_barcode}
                      </p>
                    </td>

                    {/* Category / Fit */}
                    <td className="px-4 py-3.5 align-middle">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {r.category}
                      </span>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 whitespace-nowrap">
                        {r.size} · {r.color}
                      </p>
                    </td>

                    {/* Selling Price & Margin */}
                    <td className="px-4 py-3.5 align-middle tabular-nums">
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {formatInr(r.selling_price)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Cost: {formatInr(r.cost_price)}
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        ({marginPct}%)
                      </p>
                    </td>

                    {/* Stock Availability */}
                    <td className="px-4 py-3.5 align-middle">
                      <div className="w-40 space-y-1.5">
                        <div className="flex items-baseline justify-between text-xs tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {r.on_floor_count} Units
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            / {totalActive} Tags
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${Math.max(isOut ? 0 : 12, fillPct)}%` }}
                          />
                        </div>
                        {isOut ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            Out of Rack (0)
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Low on Rack (≤{r.low_stock_threshold})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Healthy ({r.warehouse_count} WH)
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Primary Zone */}
                    <td className="px-4 py-3.5 align-middle">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        <Layers className="w-3.5 h-3.5 text-slate-400" />
                        {r.default_zone_id}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5 align-middle text-right">
                      <div className="inline-flex items-center gap-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void inspectDetails(r)}
                          className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => openAdjust(r)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors"
                        >
                          Adjust
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Product Details & Serialized RFID EPC Tags Modal Dialog */}
      {detailProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 sm:p-6 overflow-y-auto"
          onClick={() => setDetailProduct(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-3xl rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-start justify-between gap-4 bg-slate-50/50 dark:bg-slate-950/30">
              <div className="flex items-start gap-4">
                <ProductThumb
                  sku={detailProduct.sku}
                  name={detailProduct.name}
                  category={detailProduct.category}
                  color={detailProduct.color}
                  size="lg"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                      {detailProduct.category}
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                      {detailProduct.sku}
                    </span>
                  </div>
                  <h3 className="font-bold text-lg text-slate-900 dark:text-white leading-tight">
                    {detailProduct.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {detailProduct.brand} · {detailProduct.fabric} · Size {detailProduct.size} · {detailProduct.color}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                title="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 space-y-5 max-h-[70vh] overflow-y-auto">
              {/* Key Specs & Pricing Metric Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Selling Price</span>
                  <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatInr(detailProduct.selling_price)}
                  </p>
                  <p className="text-[11px] text-slate-400 line-through">MRP {formatInr(detailProduct.mrp_price)}</p>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cost & Margin</span>
                  <p className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {detailProduct.selling_price > 0
                      ? `${Math.round(((detailProduct.selling_price - detailProduct.cost_price) / detailProduct.selling_price) * 100)}%`
                      : "0%"}
                  </p>
                  <p className="text-[11px] text-slate-500">Cost: {formatInr(detailProduct.cost_price)}</p>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Stock Location</span>
                  <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                    {detailProduct.on_floor_count} Floor / {detailProduct.warehouse_count} WH
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono">Zone: {detailProduct.default_zone_id}</p>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tax & Compliance</span>
                  <p className="text-base font-bold text-slate-900 dark:text-white font-mono">
                    {detailProduct.hsn_code}
                  </p>
                  <p className="text-[11px] text-slate-500">{detailProduct.gst_rate}% GST Rate</p>
                </div>
              </div>

              {/* Serialized RFID EPC Tags Section */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Serialized RFID EPC Tags ({skuTags.length})
                    </h4>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">
                    GTIN: {detailProduct.gtin_barcode}
                  </span>
                </div>

                {skuTags.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                    No serialized RFID tags encoded yet for this garment. Click &quot;Adjust Stock&quot; to encode tags.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {skuTags.map((t) => (
                      <div
                        key={t.epc}
                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-3 flex items-center justify-between text-xs hover:border-blue-300 dark:hover:border-blue-800 transition"
                      >
                        <div className="space-y-0.5 min-w-0 pr-2">
                          <p className="font-mono font-semibold text-slate-900 dark:text-slate-200 truncate flex items-center gap-1.5">
                            <Tag className="w-3 h-3 text-blue-500 shrink-0" />
                            <span className="truncate" title={t.epc}>{t.epc}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {t.current_zone_id} · RSSI {t.last_rssi != null ? `${t.last_rssi} dBm` : "— dBm"}
                          </p>
                        </div>
                        <StatusBadge status={t.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/30">
              <span className="text-xs text-slate-500">
                Low stock alert threshold: <strong className="text-slate-700 dark:text-slate-300">{detailProduct.low_stock_threshold} units</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const prod = detailProduct;
                    setDetailProduct(null);
                    openAdjust(prod);
                  }}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition"
                >
                  Adjust Stock
                </button>
                <button
                  type="button"
                  onClick={() => setDetailProduct(null)}
                  className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Adjust Stock / Encode RFID Tags Modal */}
      {adjustProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleAdjustSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base font-display">Adjust Stock (Encode RFID Tags)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {adjustProduct.name} ({adjustProduct.sku})
                </p>
              </div>
              <button type="button" onClick={() => setAdjustProduct(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Placement</label>
                <select
                  value={adjustStatus}
                  onChange={(e) => setAdjustStatus(e.target.value as "ON_FLOOR" | "IN_WAREHOUSE")}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="ON_FLOOR">Sales Floor Rack (ON_FLOOR)</option>
                  <option value="IN_WAREHOUSE">Warehouse Stockroom (IN_WAREHOUSE)</option>
                </select>
              </div>
              {adjustStatus === "ON_FLOOR" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Target Zone</label>
                  <select
                    value={adjustZone}
                    onChange={(e) => setAdjustZone(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="G1-SHIRTS">G1-SHIRTS</option>
                    <option value="G2-PANTS">G2-PANTS</option>
                    <option value="F1-DRESSES">F1-DRESSES</option>
                    <option value="F1-FORMALS">F1-FORMALS</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  New Garment Tags to Add
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={adjustCount}
                  onChange={(e) => setAdjustCount(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjustBusy}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60"
              >
                {adjustBusy ? "Adding..." : "Add Units"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Apparel SKU Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleAddSku}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Add New Apparel SKU</h3>
              <button type="button" onClick={() => setShowAdd(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <div className="grid grid-cols-2 gap-3 text-sm">
              <input
                required
                placeholder="SKU (e.g. SHIRT-OXF-BLK-L)"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                placeholder="GTIN Barcode"
                value={form.gtin_barcode}
                onChange={(e) => setForm({ ...form, gtin_barcode: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                placeholder="Product Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="Shirt">Shirt</option>
                <option value="Pant">Pant</option>
                <option value="Dress">Dress</option>
                <option value="Formal">Formal</option>
              </select>
              <input
                required
                placeholder="Size (M / 32)"
                value={form.size}
                onChange={(e) => setForm({ ...form, size: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                type="number"
                placeholder="Cost ₹"
                value={form.cost_price}
                onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                type="number"
                placeholder="Selling ₹"
                value={form.selling_price}
                onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                placeholder="HSN Code"
                value={form.hsn_code}
                onChange={(e) => setForm({ ...form, hsn_code: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <select
                value={form.default_zone_id}
                onChange={(e) => setForm({ ...form, default_zone_id: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="G1-SHIRTS">G1-SHIRTS</option>
                <option value="G2-PANTS">G2-PANTS</option>
                <option value="F1-DRESSES">F1-DRESSES</option>
                <option value="G5-WAREHOUSE">G5-WAREHOUSE</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium"
              >
                Save SKU
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
