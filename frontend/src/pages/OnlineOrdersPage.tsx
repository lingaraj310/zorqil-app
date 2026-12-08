import React, { useCallback, useEffect, useState } from "react";
import { Globe, PlusCircle, RotateCcw } from "lucide-react";
import { endpoints } from "../api/endpoints";
import { DataTable } from "../components/common/DataTable";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import type { OnlineOrder, ProductItem } from "../types/inventra";
import { formatInr, formatShortDate } from "../utils/format";

const NEXT_STATUS_MAP: Record<string, string | null> = {
  SYNCED_PLACED: "PACKED",
  PACKED: "SHIPPED",
  SHIPPED: "DELIVERED",
  DELIVERED: "RETURN_REQUESTED",
  RETURN_REQUESTED: "RETURN_RECEIVED_RESTOCKED",
  RETURN_RECEIVED_RESTOCKED: null,
};

export const OnlineOrdersPage: React.FC = () => {
  const { eventTick } = useLiveStream();
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [extId, setExtId] = useState(() => `WEB-${Math.floor(1000 + Math.random() * 9000)}`);
  const [platform, setPlatform] = useState("Shopify India");
  const [customer, setCustomer] = useState("Riya Patel");
  const [state, setState] = useState("Maharashtra");
  const [sku, setSku] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [oList, pList] = await Promise.all([endpoints.onlineOrders(), endpoints.catalog()]);
    setOrders(oList);
    setProducts(pList);
    if (!sku && pList.length > 0) setSku(pList[0].sku);
  }, [sku]);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  const handleSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const ord = await endpoints.syncOnlineOrder({
        external_order_id: extId,
        platform_name: platform,
        customer_name: customer,
        customer_state: state,
        sku,
        quantity: 1,
        is_simulated: false,
      });
      setExtId(`WEB-${Math.floor(1000 + Math.random() * 9000)}`);
      setMsg(`Synced e-commerce order ${ord.external_order_id} and reserved EPC ${ord.epc}.`);
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Order sync failed");
    }
  };

  const advanceOrder = async (ord: OnlineOrder, targetStatus: string) => {
    const targetZone = ord.sku.startsWith("PANT") ? "G2-PANTS" : ord.sku.startsWith("DRESS") || ord.sku.startsWith("FORMAL") ? "F1-DRESSES" : "G1-SHIRTS";
    const updated = await endpoints.updateOnlineOrderStatus(ord.id, targetStatus, targetZone);
    if (targetStatus === "RETURN_RECEIVED_RESTOCKED") {
      setMsg(`Returned parcel ${updated.external_order_id} reached store → EPC ${updated.epc} restocked to ${targetZone}.`);
    }
    await load();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSync}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Globe className="w-4 h-4 text-brand-600" />
          Sync External E-Commerce Order (Reserves Live Store EPC)
        </div>
        {msg && (
          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
            {msg}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <input value={extId} onChange={(e) => setExtId(e.target.value)} required placeholder="External Order ID" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono" />
          <input value={platform} onChange={(e) => setPlatform(e.target.value)} required placeholder="Storefront" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          <input value={customer} onChange={(e) => setCustomer(e.target.value)} required placeholder="Customer Name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          <select value={sku} onChange={(e) => setSku(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
            {products.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} ({p.on_floor_count} floor)
              </option>
            ))}
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold transition">
            <PlusCircle className="w-3.5 h-3.5" />
            Sync Order
          </button>
        </div>
      </form>

      <DataTable
        rows={orders}
        rowKey={(r) => r.id}
        columns={[
          {
            key: "id",
            header: "Order / Platform",
            render: (r) => (
              <div>
                <p className="font-mono text-xs font-semibold">{r.external_order_id}</p>
                <p className="text-[11px] text-slate-500">{r.platform_name}</p>
              </div>
            ),
          },
          {
            key: "cust",
            header: "Customer",
            render: (r) => (
              <div className="text-xs">
                <p className="font-medium">{r.customer_name}</p>
                <p className="text-slate-500">{r.customer_state}</p>
              </div>
            ),
          },
          {
            key: "sku",
            header: "SKU / Allocated EPC",
            render: (r) => (
              <div>
                <p className="text-xs font-medium">{r.sku}</p>
                <p className="font-mono text-[11px] text-slate-500">{r.epc || "Unassigned"}</p>
              </div>
            ),
          },
          { key: "amt", header: "Amount", align: "right", render: (r) => formatInr(r.total_amount) },
          {
            key: "status",
            header: "Fulfillment Status",
            render: (r) => (
              <div className="flex items-center gap-1">
                <StatusBadge status={r.status} />
                {r.is_simulated && <StatusBadge status="SIMULATED" />}
              </div>
            ),
          },
          { key: "time", header: "Ordered", render: (r) => <span className="text-xs text-slate-500">{formatShortDate(r.ordered_at)}</span> },
          {
            key: "action",
            header: "Next Workflow Step",
            align: "right",
            render: (r) => {
              const next = NEXT_STATUS_MAP[r.status];
              if (!next) return <span className="text-xs text-emerald-600 font-medium">Completed / Restocked</span>;
              return (
                <button
                  onClick={() => void advanceOrder(r, next)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-white ${
                    next === "RETURN_RECEIVED_RESTOCKED"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-slate-800 hover:bg-slate-900 dark:bg-brand-600"
                  }`}
                >
                  {next === "RETURN_RECEIVED_RESTOCKED" && <RotateCcw className="w-3 h-3" />}
                  {next.replaceAll("_", " ")}
                </button>
              );
            },
          },
        ]}
      />
    </div>
  );
};

