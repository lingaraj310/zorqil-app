import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Lock,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  User,
  X,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { DataTable } from "../components/common/DataTable";
import { useAuth } from "../context/AuthContext";
import { useLiveStream } from "../context/LiveStreamContext";
import type { PosTransaction, PosTransactionLine, RfidTagItem } from "../types/inventra";
import { getApparelImage } from "../utils/apparel";
import { formatInr, formatShortDate } from "../utils/format";

// Web Audio API helper for realistic POS audio chirps
const playPosBeep = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1800, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // Ignore
  }
};

const playPosSuccess = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1046.5, now); // C6
    osc.frequency.setValueAtTime(1318.5, now + 0.08); // E6
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  } catch {
    // Ignore
  }
};

export const PosPage: React.FC = () => {
  const { settings } = useAuth();
  const { eventTick, wsConnected } = useLiveStream();
  const [availableTags, setAvailableTags] = useState<RfidTagItem[]>([]);
  const [allTags, setAllTags] = useState<RfidTagItem[]>([]);
  const [transactions, setTransactions] = useState<PosTransaction[]>([]);
  const [cartEpcs, setCartEpcs] = useState<string[]>([]);
  const [epcInput, setEpcInput] = useState("");
  const [wedgeMode, setWedgeMode] = useState(true);
  const [receiptMode, setReceiptMode] = useState<"a4" | "thermal">("a4");
  const epcInputRef = useRef<HTMLInputElement | null>(null);

  // Cashier & Customer Info
  const [customerName, setCustomerName] = useState("User 1");
  const [customerState, setCustomerState] = useState("Karnataka");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "CARD" | "CASH">("UPI");
  const [cashTendered, setCashTendered] = useState<string>("");
  const [discountPercent, setDiscountPercent] = useState<number>(0);

  // RFID Lifecycle Telemetry & EAS Security State
  const [rfidTrayStatus, setRfidTrayStatus] = useState<string | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<string | null>(null);
  const [detectedSoldTag, setDetectedSoldTag] = useState<{ epc: string; tag?: RfidTagItem; tx?: PosTransaction } | null>(null);

  // Dynamic UPI QR Modal
  const [showUpiModal, setShowUpiModal] = useState(false);

  // Navigation & Modals
  const [activeTab, setActiveTab] = useState<"register" | "journal" | "customers">("register");
  const [activeReceipt, setActiveReceipt] = useState<PosTransaction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Customer Purchase Inspection Modal
  const [inspectCustomerName, setInspectCustomerName] = useState<string | null>(null);
  const [inspectCustomerSearch, setInspectCustomerSearch] = useState<string>("");

  // Visual Catalog Controls
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogCategory, setCatalogCategory] = useState("ALL");

  const load = useCallback(async () => {
    try {
      const [floorTags, tagsAll, txs] = await Promise.all([
        endpoints.rfidTags("ON_FLOOR"),
        endpoints.rfidTags(),
        endpoints.posTransactions(),
      ]);
      setAvailableTags(floorTags);
      setAllTags(tagsAll);
      setTransactions(txs);
    } catch (err) {
      console.error("Failed to load POS data:", err);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  useEffect(() => {
    if (wedgeMode && activeTab === "register" && !activeReceipt && !inspectCustomerName && !showUpiModal) {
      epcInputRef.current?.focus();
    }
  }, [wedgeMode, cartEpcs.length, activeTab, activeReceipt, inspectCustomerName, showUpiModal]);

  // Handle ESC key to dismiss modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showUpiModal) setShowUpiModal(false);
        else if (inspectCustomerName) setInspectCustomerName(null);
        else if (activeReceipt) setActiveReceipt(null);
        else if (showCustomerDropdown) setShowCustomerDropdown(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeReceipt, inspectCustomerName, showUpiModal, showCustomerDropdown]);

  // Cart Management with RFID Serial Validation
  const addEpcToCart = (epc: string) => {
    const cleaned = epc.trim().toUpperCase();
    if (!cleaned) return;

    if (cartEpcs.includes(cleaned)) {
      setError(`RFID Tag ${cleaned.slice(-8)} is already on the counter tray.`);
      return;
    }

    // Check if tag is already marked as SOLD in database (Fraud prevention / Return check)
    const existingSold = allTags.find((t) => t.epc === cleaned && t.status === "SOLD");
    if (existingSold) {
      const pastTx = transactions.find((tx) => tx.items.some((it) => it.epc === cleaned));
      setDetectedSoldTag({ epc: cleaned, tag: existingSold, tx: pastTx });
      playPosBeep();
      setEpcInput("");
      return;
    }

    playPosBeep();
    setCartEpcs((prev) => [...prev, cleaned]);
    setRfidTrayStatus(`Added tag ${cleaned.slice(-8)} to bill`);
    setTimeout(() => setRfidTrayStatus(null), 2500);
    setEpcInput("");
    setError(null);
  };

  const removeEpcFromCart = (epc: string) => {
    setCartEpcs((prev) => prev.filter((x) => x !== epc));
  };

  const clearCart = () => {
    setCartEpcs([]);
    setCashTendered("");
    setDiscountPercent(0);
    setRfidTrayStatus(null);
    setDetectedSoldTag(null);
    setError(null);
  };

  // Group on-floor tags by SKU for the visual catalog
  const catalogGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        sku: string;
        name: string;
        category: string;
        size: string;
        color: string;
        selling_price: number;
        mrp_price: number;
        availableTags: RfidTagItem[];
      }
    >();

    for (const tag of availableTags) {
      if (!map.has(tag.sku)) {
        map.set(tag.sku, {
          sku: tag.sku,
          name: tag.product_name,
          category: tag.category,
          size: tag.size,
          color: tag.color,
          selling_price: tag.selling_price,
          mrp_price: Math.round(tag.selling_price * 1.25),
          availableTags: [],
        });
      }
      map.get(tag.sku)!.availableTags.push(tag);
    }

    return Array.from(map.values());
  }, [availableTags]);

  const filteredCatalog = useMemo(() => {
    return catalogGroups.filter((g) => {
      const matchCat =
        catalogCategory === "ALL" ||
        g.category.toLowerCase().includes(catalogCategory.toLowerCase());
      const q = catalogSearch.toLowerCase().trim();
      const matchSearch =
        !q ||
        g.name.toLowerCase().includes(q) ||
        g.sku.toLowerCase().includes(q) ||
        g.color.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [catalogGroups, catalogCategory, catalogSearch]);

  const handleProductCardClick = (sku: string) => {
    const group = catalogGroups.find((g) => g.sku === sku);
    if (!group) return;

    const uncarted = group.availableTags.find((t) => !cartEpcs.includes(t.epc));
    if (uncarted) {
      addEpcToCart(uncarted.epc);
    } else {
      setError(`All units of ${group.name} are already on the counter tray.`);
    }
  };

  // Simulate dropping 3 garments simultaneously on the RFID desktop antenna
  const handleSimulateTrayDrop = () => {
    const uncarted = availableTags.filter((t) => !cartEpcs.includes(t.epc));
    if (uncarted.length === 0) {
      setError("No additional on-floor RFID tags available on sales rack.");
      return;
    }
    const shuffled = [...uncarted].sort(() => 0.5 - Math.random());
    const picked = shuffled.slice(0, Math.min(3, shuffled.length));
    playPosBeep();
    setCartEpcs((prev) => [...prev, ...picked.map((p) => p.epc)]);
    setRfidTrayStatus(`Added ${picked.length} test garment(s) to register cart`);
    setTimeout(() => setRfidTrayStatus(null), 3000);
    setError(null);
  };

  // Cart item objects
  const cartItems = useMemo(() => {
    return cartEpcs.map((epc) => {
      const found = availableTags.find((t) => t.epc === epc);
      return { epc, tag: found };
    });
  }, [cartEpcs, availableTags]);

  const grossSubtotal = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + (item.tag?.selling_price || 0), 0);
  }, [cartItems]);

  const discountAmount = useMemo(() => {
    if (discountPercent <= 0) return 0;
    return Math.round((grossSubtotal * discountPercent) / 100);
  }, [grossSubtotal, discountPercent]);

  const finalTotal = Math.max(0, grossSubtotal - discountAmount);

  const numericTendered = parseFloat(cashTendered) || 0;
  const changeDue = Math.max(0, numericTendered - finalTotal);

  const shiftMetrics = useMemo(() => {
    const totalRev = transactions.reduce((s, t) => s + Number(t.total_amount), 0);
    const count = transactions.length;
    return { totalRev, count };
  }, [transactions]);

  // Customer Profiles & Purchase Dossier
  const customerProfiles = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        state: string;
        orderCount: number;
        totalSpent: number;
        lastPurchaseDate: string;
        transactions: PosTransaction[];
        items: Array<
          PosTransactionLine & {
            invoice_id: string;
            completed_at_utc: string;
            payment_method: string;
          }
        >;
      }
    >();

    for (const tx of transactions) {
      const cName = tx.customer_name?.trim() || "Walk-in Customer";
      if (!map.has(cName)) {
        map.set(cName, {
          name: cName,
          state: tx.customer_state || "Karnataka",
          orderCount: 0,
          totalSpent: 0,
          lastPurchaseDate: tx.completed_at_utc,
          transactions: [],
          items: [],
        });
      }
      const prof = map.get(cName)!;
      prof.orderCount += 1;
      prof.totalSpent += Number(tx.total_amount || 0);
      prof.transactions.push(tx);
      if (new Date(tx.completed_at_utc) > new Date(prof.lastPurchaseDate)) {
        prof.lastPurchaseDate = tx.completed_at_utc;
        prof.state = tx.customer_state || prof.state;
      }
      for (const it of tx.items || []) {
        prof.items.push({
          ...it,
          invoice_id: tx.invoice_id,
          completed_at_utc: tx.completed_at_utc,
          payment_method: tx.payment_method,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  }, [transactions]);

  const activeInspectedProfile = useMemo(() => {
    if (!inspectCustomerName) return null;
    return (
      customerProfiles.find(
        (c) => c.name.toLowerCase() === inspectCustomerName.toLowerCase()
      ) || null
    );
  }, [inspectCustomerName, customerProfiles]);

  const filteredInspectedItems = useMemo(() => {
    if (!activeInspectedProfile) return [];
    const q = inspectCustomerSearch.toLowerCase().trim();
    if (!q) return activeInspectedProfile.items;
    return activeInspectedProfile.items.filter(
      (it) =>
        it.product_name.toLowerCase().includes(q) ||
        it.sku.toLowerCase().includes(q) ||
        (it.epc && it.epc.toLowerCase().includes(q))
    );
  }, [activeInspectedProfile, inspectCustomerSearch]);

  // Complete checkout
  const completeSale = async () => {
    if (cartEpcs.length === 0) return;
    setIsProcessing(true);
    setError(null);
    setCheckoutStep("Processing payment & updating inventory...");

    try {
      const tx = await endpoints.posCheckout({
        epcs: cartEpcs,
        payment_method: paymentMethod,
        customer_name: customerName.trim() || "Walk-in Customer",
        customer_state: customerState,
        is_simulated: false,
      });
      playPosSuccess();
      setCartEpcs([]);
      setCashTendered("");
      setActiveReceipt(tx);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "POS checkout failed");
    } finally {
      setIsProcessing(false);
      setCheckoutStep(null);
    }
  };

  return (
    <div className="space-y-4 font-sans text-slate-800 dark:text-slate-100">
      {/* ========================================================================= */}
      {/* 1. APP BAR & HARDWARE STATUS                                              */}
      {/* ========================================================================= */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h1 className="font-semibold text-sm tracking-tight text-slate-900 dark:text-white">
              Point of Sale
            </h1>
          </div>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span className="text-xs text-slate-500">
            {settings?.store_name || "Zorqil Apparel"} · {settings?.store_state || "Karnataka"}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-md font-medium border ${
              wsConnected
                ? "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800"
                : "text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? "bg-emerald-500" : "bg-slate-400"}`} />
            {settings?.pos_reader_model || "POS Reader"} · {wsConnected ? "Live Sync" : "Offline"}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs text-slate-500 font-mono hidden md:block">
            Shift: <strong className="text-slate-900 dark:text-white">{formatInr(shiftMetrics.totalRev)}</strong> ({shiftMetrics.count} bills)
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab("register")}
              className={`px-3 py-1 rounded-md transition ${
                activeTab === "register"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs font-semibold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("journal")}
              className={`px-3 py-1 rounded-md transition ${
                activeTab === "journal"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs font-semibold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
            >
              Journal ({transactions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("customers")}
              className={`px-3 py-1 rounded-md transition ${
                activeTab === "customers"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs font-semibold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
            >
              Customers ({customerProfiles.length})
            </button>
          </div>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* 2. MAIN REGISTER VIEW                                                     */}
      {/* ========================================================================= */}
      {activeTab === "register" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: Apparel Catalog & Integrated Scanner (7 cols) */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-3">
            {/* Integrated RFID Smart Counter Scanner */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center gap-2.5 shadow-2xs">
              <div className="relative flex-1 w-full">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={epcInputRef}
                  type="text"
                  value={epcInput}
                  onChange={(e) => setEpcInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addEpcToCart(epcInput)}
                  placeholder="Scan tag barcode / enter EPC (Enter)..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:bg-white focus:ring-1 focus:ring-slate-900 dark:focus:ring-white outline-none"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={handleSimulateTrayDrop}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                  title="Add 3 sample floor items to bill for testing"
                >
                  <span>Add 3 Test Items</span>
                </button>
              </div>
            </div>

            {/* Live RFID Feedback Toast */}
            {rfidTrayStatus && (
              <div className="text-[11px] font-mono px-3 py-1.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  {rfidTrayStatus}
                </span>
              </div>
            )}

            {/* Previously Sold Item Detected Banner (Instant Fraud-Proof Return) */}
            {detectedSoldTag && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs flex items-center justify-between gap-3 text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <strong className="block font-semibold">
                      Previously Sold Garment Recognized ({detectedSoldTag.tag?.product_name || detectedSoldTag.epc.slice(-8)})
                    </strong>
                    <span className="text-[11px] text-amber-700 dark:text-amber-300 font-mono">
                      Sold on {detectedSoldTag.tx?.invoice_id || "INV-HISTORICAL"} to {detectedSoldTag.tx?.customer_name || "Customer"} · EPC: {detectedSoldTag.epc}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (detectedSoldTag.tx) setActiveReceipt(detectedSoldTag.tx);
                    }}
                    className="px-2.5 py-1 rounded bg-amber-600 text-white font-medium hover:bg-amber-700 transition"
                  >
                    View Original Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetectedSoldTag(null)}
                    className="p-1 text-amber-500 hover:text-amber-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Category Filter Pills & Search */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1">
                {[
                  { id: "ALL", label: "All Items" },
                  { id: "Shirt", label: "Shirts" },
                  { id: "Pant", label: "Pants" },
                  { id: "Dress", label: "Dresses" },
                  { id: "Formal", label: "Formals" },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatalogCategory(c.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition ${
                      catalogCategory === c.id
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-2xs font-semibold"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Filter apparel styles..."
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none w-44"
              />
            </div>

            {/* Product Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredCatalog.map((prod) => {
                const availableCount = prod.availableTags.filter(
                  (t) => !cartEpcs.includes(t.epc)
                ).length;
                const imgSrc = getApparelImage(prod.sku, prod.name, prod.category, prod.color);

                return (
                  <div
                    key={prod.sku}
                    onClick={() => handleProductCardClick(prod.sku)}
                    className={`bg-white dark:bg-slate-900 border rounded-xl p-2.5 flex flex-col justify-between transition-colors cursor-pointer ${
                      availableCount > 0
                        ? "border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600"
                        : "border-slate-100 dark:border-slate-800/40 opacity-50 cursor-not-allowed"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="w-full h-28 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 relative">
                        <img
                          src={imgSrc}
                          alt={prod.name}
                          className="w-full h-full object-cover object-top"
                          loading="lazy"
                        />
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-900/85 text-white font-mono">
                          {prod.size}
                        </span>
                      </div>

                      <div>
                        <h4 className="font-medium text-xs text-slate-900 dark:text-white line-clamp-1">
                          {prod.name}
                        </h4>
                        <p className="text-[10px] text-slate-400 font-mono truncate">{prod.sku}</p>
                      </div>
                    </div>

                    <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatInr(prod.selling_price)}
                      </span>
                      <span className={`text-[10px] font-medium ${availableCount > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}>
                        {availableCount > 0 ? `${availableCount} in rack` : "Sold out"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT: Unified Minimalist Register Till (5 cols) */}
          <div className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs space-y-3.5 sticky top-4">
            {/* Till Header & Customer */}
            <div className="space-y-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-slate-900 dark:text-white">Active Register</span>
                  <span className="px-1.5 py-0.2 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {cartItems.length} items
                  </span>
                </div>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-xs text-slate-400 hover:text-rose-600 transition"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Single Clean Customer Strip */}
              <div className="relative">
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {/* Clicking customer name opens purchase history! */}
                    <button
                      type="button"
                      onClick={() => setInspectCustomerName(customerName)}
                      className="font-medium text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 underline decoration-slate-300 dark:decoration-slate-600 hover:decoration-blue-600 truncate text-left"
                      title="Click to view all garments bought by this customer"
                    >
                      {customerName}
                    </button>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      ({customerState.slice(0, 2).toUpperCase()})
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setInspectCustomerName(customerName)}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium px-1"
                    >
                      History
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCustomerDropdown(!showCustomerDropdown)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Dropdown Customer Quick Selector */}
                {showCustomerDropdown && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg z-20 py-1 text-xs">
                    <p className="px-3 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                      Select Customer
                    </p>
                    {customerProfiles.slice(0, 5).map((cp) => (
                      <button
                        key={cp.name}
                        type="button"
                        onClick={() => {
                          setCustomerName(cp.name);
                          setCustomerState(cp.state);
                          setShowCustomerDropdown(false);
                        }}
                        className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200">{cp.name}</span>
                        <span className="text-[10px] text-slate-400">{cp.items.length} garments · {cp.state}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Cart Line Items with EAS Tag Security Bit */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto pr-1 space-y-1">
              {cartItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 space-y-1">
                  <p>Register tray is empty.</p>
                  <p className="text-[11px] text-slate-400">Scan barcode or tap apparel from catalog.</p>
                </div>
              ) : (
                cartItems.map(({ epc, tag }) => {
                  const img = getApparelImage(tag?.sku, tag?.product_name, tag?.category, tag?.color);
                  return (
                    <div key={epc} className="pt-2 first:pt-0 flex items-center justify-between gap-2.5 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src={img}
                          alt={tag?.product_name || "Apparel"}
                          className="w-8 h-8 rounded object-cover object-top border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">
                            {tag?.product_name || epc}
                          </p>
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                            <span>{tag?.size || "-"}</span>
                            <span>·</span>
                            <span className="truncate max-w-[80px]" title={epc}>...{epc.slice(-6)}</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-sans font-semibold">
                              <Lock className="w-2.5 h-2.5" />
                              <span>EAS Armed</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                          {tag ? formatInr(tag.selling_price) : "-"}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeEpcFromCart(epc)}
                          className="p-1 text-slate-300 hover:text-rose-600 transition"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Quick Discount Segment */}
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 font-medium text-[11px]">Discount:</span>
              <div className="flex items-center gap-1">
                {[0, 5, 10, 15].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountPercent(pct)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                      discountPercent === pct
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                    }`}
                  >
                    {pct === 0 ? "0%" : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Financial Accounting Breakdown */}
            <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal:</span>
                <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                  {formatInr(grossSubtotal)}
                </span>
              </div>

              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Discount ({discountPercent}%):</span>
                  <span className="tabular-nums">- {formatInr(discountAmount)}</span>
                </div>
              )}

              <div className="flex justify-between text-slate-400 text-[11px]">
                <span>GST (5% / 12%):</span>
                <span className="font-mono">Included in price</span>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-baseline">
                <span className="font-semibold text-sm text-slate-900 dark:text-white">Total Due:</span>
                <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatInr(finalTotal)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-[11px] font-medium text-slate-500">
                <span>Payment Tender:</span>
                {paymentMethod === "UPI" && finalTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowUpiModal(true)}
                    className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  >
                    <QrCode className="w-3 h-3" />
                    <span>Show UPI QR</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800 text-xs font-medium">
                {(["UPI", "CARD", "CASH"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`py-1.5 rounded-md transition ${
                      paymentMethod === m
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs font-semibold"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                    }`}
                  >
                    {m === "UPI" ? "UPI QR" : m === "CARD" ? "Card POS" : "Cash"}
                  </button>
                ))}
              </div>
            </div>

            {/* Cash Tender Calculation */}
            {paymentMethod === "CASH" && (
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Cash Received:</span>
                  <div className="flex gap-1">
                    {[500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashTendered(String(amt))}
                        className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono"
                      >
                        ₹{amt}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setCashTendered(String(finalTotal))}
                      className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono"
                    >
                      Exact
                    </button>
                  </div>
                </div>

                <input
                  type="number"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder="Enter cash amount..."
                  className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                />

                {numericTendered > 0 && (
                  <div className="flex justify-between font-semibold pt-1 border-t border-slate-100 dark:border-slate-700">
                    <span>Change Due:</span>
                    <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatInr(changeDue)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* RFID Security Protocol Notice */}
            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1 font-mono">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>EAS Auto-Disarm:</span>
              </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 font-sans">
                Enabled on Charge
              </span>
            </div>

            {/* Primary Checkout Button with Live RFID State Pipeline */}
            <button
              type="button"
              disabled={cartEpcs.length === 0 || isProcessing}
              onClick={completeSale}
              className="w-full py-2.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100 active:scale-[0.99] font-medium text-xs transition shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {checkoutStep
                  ? checkoutStep
                  : cartEpcs.length === 0
                  ? "Cart is empty"
                  : `Charge ${formatInr(finalTotal)} & Print Invoice`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. TRANSACTION AUDIT JOURNAL VIEW                                         */}
      {/* ========================================================================= */}
      {activeTab === "journal" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                Sales Transaction Journal
              </h3>
              <p className="text-xs text-slate-500">
                Click any customer name to inspect their full itemized purchases.
              </p>
            </div>
            <span className="text-xs text-slate-400 font-mono">{transactions.length} invoices recorded</span>
          </div>

          <DataTable
            rows={transactions}
            rowKey={(r) => r.invoice_id}
            columns={[
              {
                key: "inv",
                header: "Invoice",
                render: (r) => (
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                    {r.invoice_id}
                  </span>
                ),
              },
              {
                key: "cust",
                header: "Customer (Click to Inspect)",
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => setInspectCustomerName(r.customer_name)}
                    className="text-xs font-medium text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 underline decoration-slate-300 hover:decoration-blue-600 text-left"
                    title={`Click to view all garments bought by ${r.customer_name}`}
                  >
                    {r.customer_name}
                  </button>
                ),
              },
              {
                key: "items",
                header: "Items",
                render: (r) => (
                  <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    {r.items.length} units
                  </span>
                ),
              },
              {
                key: "total",
                header: "Total Amount",
                align: "right",
                render: (r) => (
                  <span className="font-semibold text-xs tabular-nums text-slate-900 dark:text-white">
                    {formatInr(r.total_amount)}
                  </span>
                ),
              },
              {
                key: "pay",
                header: "Payment",
                render: (r) => (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                    {r.payment_method}
                  </span>
                ),
              },
              {
                key: "time",
                header: "Date/Time",
                render: (r) => (
                  <span className="text-xs text-slate-400 font-mono">
                    {formatShortDate(r.completed_at_utc)}
                  </span>
                ),
              },
              {
                key: "act",
                header: "Action",
                align: "right",
                render: (r) => (
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInspectCustomerName(r.customer_name)}
                      className="px-2 py-1 text-xs font-medium rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                    >
                      History
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveReceipt(r)}
                      className="px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      Bill
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. CUSTOMER DIRECTORY VIEW                                                */}
      {/* ========================================================================= */}
      {activeTab === "customers" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-semibold text-sm text-slate-900 dark:text-white">Customer Directory</h3>
              <p className="text-xs text-slate-500">
                Click any customer to inspect their purchased dresses, sizes, and serial tags.
              </p>
            </div>
            <span className="text-xs text-slate-400 font-mono">{customerProfiles.length} registered buyers</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {customerProfiles.map((cust) => (
              <div
                key={cust.name}
                className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3 bg-slate-50/40 dark:bg-slate-800/20"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-semibold text-xs text-slate-900 dark:text-white">{cust.name}</h4>
                    <p className="text-[10px] text-slate-400 font-mono">{cust.state} · {cust.orderCount} orders</p>
                  </div>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                    {cust.items.length} garments
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 text-[11px]">Total Volume:</span>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatInr(cust.totalSpent)}
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => setInspectCustomerName(cust.name)}
                    className="flex-1 py-1.5 px-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium text-center hover:opacity-90 transition"
                  >
                    Inspect Purchases
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerName(cust.name);
                      setCustomerState(cust.state);
                      setActiveTab("register");
                    }}
                    className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition"
                  >
                    Select
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. CUSTOMER PURCHASE HISTORY MODAL (USER 1 DOSSIER)                       */}
      {/* ========================================================================= */}
      {inspectCustomerName && activeInspectedProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 sm:p-6 overflow-y-auto"
          onClick={() => setInspectCustomerName(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden my-auto flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Customer Purchase History: {activeInspectedProfile.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                    {activeInspectedProfile.state}
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Total lifetime spend: <strong className="text-slate-700 dark:text-slate-300">{formatInr(activeInspectedProfile.totalSpent)}</strong> · {activeInspectedProfile.items.length} garments purchased across {activeInspectedProfile.orderCount} orders
                </p>
              </div>

              <button
                type="button"
                onClick={() => setInspectCustomerName(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search filter */}
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
              <input
                type="text"
                value={inspectCustomerSearch}
                onChange={(e) => setInspectCustomerSearch(e.target.value)}
                placeholder="Filter purchased dresses, SKUs, or EPCs..."
                className="w-full px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none"
              />
            </div>

            {/* Garments List */}
            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {filteredInspectedItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">No items found matching filter.</p>
              ) : (
                filteredInspectedItems.map((item, idx) => {
                  const img = getApparelImage(item.sku, item.product_name);
                  const parentTx = activeInspectedProfile.transactions.find(
                    (t) => t.invoice_id === item.invoice_id
                  );

                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 flex items-center justify-between gap-3 text-xs hover:border-slate-300 dark:hover:border-slate-700 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={img}
                          alt={item.product_name}
                          className="w-12 h-14 rounded object-cover object-top border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <h4 className="font-semibold text-slate-900 dark:text-white truncate">
                            {item.product_name}
                          </h4>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {item.sku} · HSN {item.hsn_code}
                          </p>
                          {item.epc && (
                            <p className="text-[10px] font-mono text-slate-500 truncate" title={item.epc}>
                              EPC: {item.epc}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <span className="font-semibold text-slate-900 dark:text-white tabular-nums block">
                          {formatInr(item.line_total)}
                        </span>
                        {parentTx && (
                          <button
                            type="button"
                            onClick={() => setActiveReceipt(parentTx)}
                            className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline block font-mono"
                          >
                            {item.invoice_id}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setCustomerName(activeInspectedProfile.name);
                  setCustomerState(activeInspectedProfile.state);
                  setInspectCustomerName(null);
                  setActiveTab("register");
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-medium"
              >
                Set as Active Customer
              </button>
              <button
                type="button"
                onClick={() => setInspectCustomerName(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. UPI QR POPUP MODAL                                                     */}
      {/* ========================================================================= */}
      {showUpiModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setShowUpiModal(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-center space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold">
              <span>UPI QR Terminal</span>
              <button type="button" onClick={() => setShowUpiModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-3 bg-white border border-slate-200 rounded-lg mx-auto w-40 h-40 flex items-center justify-center shadow-inner">
              <QrCode className="w-32 h-32 text-slate-900" />
            </div>

            <div className="space-y-0.5">
              <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatInr(finalTotal)}
              </span>
              <p className="text-[10px] text-slate-400 font-mono">zorqil.store108@icici</p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowUpiModal(false);
                void completeSale();
              }}
              className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition"
            >
              Simulate Payment Received
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 7. PRINTABLE GST TAX INVOICE MODAL DIALOG (WITH EAS GATE CLEARANCE)       */}
      {/* ========================================================================= */}
      {activeReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 sm:p-6 overflow-y-auto"
          onClick={() => setActiveReceipt(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden my-auto ${
              receiptMode === "thermal" ? "max-w-md" : "max-w-2xl"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                <span className="font-semibold text-xs text-slate-900 dark:text-white">
                  Tax Invoice: {activeReceipt.invoice_id}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={receiptMode}
                  onChange={(e) => setReceiptMode(e.target.value as "a4" | "thermal")}
                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                >
                  <option value="a4">A4 Invoice</option>
                  <option value="thermal">80mm Slip</option>
                </select>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveReceipt(null)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* RFID Security Clearance Banner */}
            <div className="px-5 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-100 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>RFID EAS Tag Security Cleared: {activeReceipt.items.length} garments disarmed</span>
              </span>
              <span className="font-mono text-[10px]">Gate Exit: PASSED</span>
            </div>

            {/* Invoice Body */}
            <div
              className={`p-5 space-y-3 max-h-[75vh] overflow-y-auto text-xs ${
                receiptMode === "thermal" ? "font-mono max-w-sm mx-auto" : ""
              }`}
            >
              <div className="text-center pb-3 border-b border-slate-200 dark:border-slate-700 space-y-0.5">
                <h2 className="font-bold text-sm tracking-wide text-slate-900 dark:text-white uppercase">
                  {settings?.store_name || "ZORQIL APPAREL RETAIL"}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {settings?.store_state || "Karnataka"} · Retail Store
                </p>
                <p className="text-[10px] font-mono text-slate-400">
                  GSTIN: {settings?.store_gstin || "29ABCDE1234F1Z5"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] py-1 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <p><span className="text-slate-400">Invoice: </span><strong className="font-mono">{activeReceipt.invoice_id}</strong></p>
                  <p><span className="text-slate-400">Date: </span><span>{formatShortDate(activeReceipt.completed_at_utc)}</span></p>
                </div>
                <div className="text-right">
                  <p><span className="text-slate-400">Customer: </span><strong>{activeReceipt.customer_name}</strong></p>
                  <p><span className="text-slate-400">State: </span><span>{activeReceipt.customer_state}</span></p>
                </div>
              </div>

              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase text-slate-400">
                    <th className="py-1.5">Item & Serial Tag</th>
                    <th className="py-1.5 font-mono">HSN</th>
                    <th className="py-1.5 text-right">Taxable</th>
                    <th className="py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeReceipt.items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-1.5 font-medium">
                        {it.product_name}
                        <div className="text-[10px] text-slate-400 font-mono">
                          {it.sku} {it.epc ? `· EPC ...${it.epc.slice(-6)}` : ""}
                        </div>
                      </td>
                      <td className="py-1.5 font-mono text-slate-500">{it.hsn_code}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatInr(it.taxable_value)}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums">{formatInr(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-end text-xs">
                <div className="w-56 space-y-1">
                  <div className="flex justify-between text-slate-500">
                    <span>Taxable:</span>
                    <span className="tabular-nums">{formatInr(activeReceipt.subtotal_taxable)}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[11px]">
                    <span>GST (CGST+SGST):</span>
                    <span className="tabular-nums font-mono">{formatInr(Number(activeReceipt.cgst_amount) + Number(activeReceipt.sgst_amount))}</span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 flex justify-between font-bold text-sm text-slate-900 dark:text-white">
                    <span>Net Paid ({activeReceipt.payment_method}):</span>
                    <span className="tabular-nums">{formatInr(activeReceipt.total_amount)}</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-dashed border-slate-200 dark:border-slate-700 text-center text-[10px] text-slate-400 space-y-0.5">
                <p>Thank you for shopping with Zorqil Apparel.</p>
                <p className="font-mono">Security bit cleared · Genuine serialized apparel guarantee</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
