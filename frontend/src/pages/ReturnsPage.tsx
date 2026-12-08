import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { endpoints } from "../api/endpoints";
import { DataTable } from "../components/common/DataTable";
import { StatusBadge } from "../components/common/StatusBadge";
import { useLiveStream } from "../context/LiveStreamContext";
import type { InStoreReturn, RfidTagItem } from "../types/inventra";
import { formatInr, formatShortDate } from "../utils/format";

export const ReturnsPage: React.FC = () => {
  const { eventTick } = useLiveStream();
  const [returns, setReturns] = useState<InStoreReturn[]>([]);
  const [soldTags, setSoldTags] = useState<RfidTagItem[]>([]);
  const [invoiceId, setInvoiceId] = useState("INV-STORE-RETURN");
  const [epc, setEpc] = useState("");
  const [reason, setReason] = useState("Size / Fit Exchange");
  const [condition, setCondition] = useState("GOOD");
  const [restockZone, setRestockZone] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [retList, tags] = await Promise.all([
      endpoints.returnsList(),
      endpoints.rfidTags("SOLD"),
    ]);
    setReturns(retList);
    setSoldTags(tags);
    if (!epc && tags.length > 0) {
      setEpc(tags[0].epc);
    }
  }, [epc]);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const ret = await endpoints.createReturn({
        invoice_id: invoiceId,
        epc,
        reason,
        condition,
        is_simulated: false,
      });
      setMsg(`Logged return ${ret.return_ref} as RETURN_IN_TRANSIT. Click "Receive & Restock" once garment arrives at store.`);
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to log return");
    }
  };

  const handleReceive = async (ret: InStoreReturn) => {
    const zone = restockZone[ret.id] || "G1-SHIRTS";
    const updated = await endpoints.receiveReturn(ret.id, zone);
    setMsg(`Garment EPC ${updated.epc} physically received & auto-restocked into ${zone}.`);
    await load();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={submitReturn}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-sm">
          <RotateCcw className="w-4 h-4 text-brand-600" />
          Log Customer Return (Pending Physical Store Arrival)
        </div>
        {msg && (
          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
            {msg}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
          <select
            value={epc}
            onChange={(e) => setEpc(e.target.value)}
            required
            className="lg:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
          >
            <option value="">Select SOLD garment EPC...</option>
            {soldTags.map((t) => (
              <option key={t.epc} value={t.epc}>
                {t.epc} — {t.product_name} ({t.size})
              </option>
            ))}
          </select>
          <input
            value={invoiceId}
            onChange={(e) => setInvoiceId(e.target.value)}
            placeholder="Original Invoice ID"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Return Reason"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={!epc}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-50 transition"
          >
            Initiate Return
          </button>
        </div>
      </form>

      <DataTable
        rows={returns}
        rowKey={(r) => r.id}
        columns={[
          {
            key: "ref",
            header: "Return Ref / Invoice",
            render: (r) => (
              <div>
                <p className="font-mono text-xs font-semibold">{r.return_ref}</p>
                <p className="text-[11px] text-slate-500">Inv: {r.invoice_id}</p>
              </div>
            ),
          },
          {
            key: "item",
            header: "SKU / EPC",
            render: (r) => (
              <div>
                <p className="font-medium text-xs">{r.sku}</p>
                <p className="font-mono text-[11px] text-slate-500">{r.epc}</p>
              </div>
            ),
          },
          { key: "reason", header: "Reason / Cond", render: (r) => <span className="text-xs">{r.reason} ({r.condition})</span> },
          { key: "refund", header: "Refund", align: "right", render: (r) => formatInr(r.refund_amount) },
          {
            key: "status",
            header: "Status",
            render: (r) => (
              <div className="flex items-center gap-1">
                <StatusBadge status={r.status} />
                {r.is_simulated && <StatusBadge status="SIMULATED" />}
              </div>
            ),
          },
          { key: "created", header: "Logged", render: (r) => <span className="text-xs text-slate-500">{formatShortDate(r.created_at)}</span> },
          {
            key: "action",
            header: "Store Arrival & Auto-Restock",
            align: "right",
            render: (r) =>
              r.status === "RETURN_IN_TRANSIT" ? (
                <div className="inline-flex items-center gap-1.5">
                  <select
                    value={restockZone[r.id] || (r.sku.startsWith("PANT") ? "G2-PANTS" : "G1-SHIRTS")}
                    onChange={(e) => setRestockZone({ ...restockZone, [r.id]: e.target.value })}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                  >
                    <option value="G1-SHIRTS">G1-SHIRTS</option>
                    <option value="G2-PANTS">G2-PANTS</option>
                    <option value="G5-WAREHOUSE">G5-WAREHOUSE</option>
                    <option value="F1-DRESSES">F1-DRESSES</option>
                  </select>
                  <button
                    onClick={() => void handleReceive(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Receive & Restock
                  </button>
                </div>
              ) : (
                <span className="text-xs text-emerald-600 font-medium">
                  Restocked → {r.restocked_zone_id}
                </span>
              ),
          },
        ]}
      />
    </div>
  );
};

