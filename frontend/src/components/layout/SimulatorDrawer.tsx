import React, { useState } from "react";
import { Cpu, Radio, ShoppingBag, ShoppingCart, Trash2, X } from "lucide-react";
import { endpoints } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";

interface SimulatorDrawerProps {
  open: boolean;
  onClose: () => void;
  onActionDone: (message: string) => void;
}

export const SimulatorDrawer: React.FC<SimulatorDrawerProps> = ({
  open,
  onClose,
  onActionDone,
}) => {
  const { settings, user } = useAuth();
  const [zoneId, setZoneId] = useState("G1-SHIRTS");
  const [tagCount, setTagCount] = useState(12);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");

  if (!open) return null;

  const isProd = settings?.env_mode?.toLowerCase() === "production";

  const runAction = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setStatusMsg("");
    try {
      const msg = await fn();
      setStatusMsg(msg);
      onActionDone(msg);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Simulator action failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px] no-print">
      <div className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Hardware & POS Simulator
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pre-hardware testing (is_simulated = true)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close Simulator"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {isProd ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-4 text-sm text-rose-700 dark:text-rose-300">
              Simulation endpoints are strictly disabled because <code>ENV_MODE=production</code>.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-purple-200 dark:border-purple-900/70 bg-purple-50/70 dark:bg-purple-950/30 p-3.5 text-xs text-purple-800 dark:text-purple-200">
                Test live CHAFON MU910-M + ESP32-S3 scans, POS checkouts, and Shopify sync before connecting physical hardware. Tax & statutory reports automatically filter out simulated rows.
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center gap-2 font-medium text-sm text-slate-900 dark:text-slate-100">
                  <Radio className="w-4 h-4 text-blue-600" />
                  1. Simulate Handheld MU910-M Zone Sweep
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Zone</label>
                    <select
                      value={zoneId}
                      onChange={(e) => setZoneId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm"
                    >
                      <option value="G1-SHIRTS">G1-SHIRTS</option>
                      <option value="G2-PANTS">G2-PANTS</option>
                      <option value="G5-WAREHOUSE">G5-WAREHOUSE</option>
                      <option value="F1-DRESSES">F1-DRESSES</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Tag Count</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={tagCount}
                      onChange={(e) => setTagCount(Number(e.target.value) || 12)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <button
                  disabled={!!busy || user?.role === "cashier"}
                  onClick={() =>
                    runAction("sweep", async () => {
                      const res = await endpoints.simHandheldSweep(zoneId, tagCount, true);
                      return `Simulated sweep on ${zoneId}: ${String(res.accepted_count)} reads processed (stray filtered: ${String(res.stray_filtered_count)}).`;
                    })
                  }
                  className="w-full py-2 px-3 rounded-lg bg-brand-600 text-white text-sm font-medium hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy === "sweep" ? "Scanning..." : "Run Handheld RFID Sweep"}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center gap-2 font-medium text-sm text-slate-900 dark:text-slate-100">
                  <ShoppingCart className="w-4 h-4 text-emerald-600" />
                  2. Simulate Counter POS Checkout
                </div>
                <button
                  disabled={!!busy || user?.role === "staff"}
                  onClick={() =>
                    runAction("pos", async () => {
                      const res = await endpoints.simPosSale(1, "UPI");
                      return `Simulated POS Invoice ${res.invoice_id} (₹${res.total_amount.toFixed(2)}).`;
                    })
                  }
                  className="w-full py-2 px-3 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busy === "pos" ? "Billing..." : "Simulate 1 POS Sale (UPI)"}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center gap-2 font-medium text-sm text-slate-900 dark:text-slate-100">
                  <ShoppingBag className="w-4 h-4 text-indigo-600" />
                  3. Simulate E-Commerce Order Sync
                </div>
                <button
                  disabled={!!busy || user?.role === "cashier"}
                  onClick={() =>
                    runAction("order", async () => {
                      const ord = await endpoints.simOnlineOrder();
                      return `Synced online order ${ord.external_order_id} (${ord.sku}).`;
                    })
                  }
                  className="w-full py-2 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy === "order" ? "Syncing..." : "Sync 1 External E-Commerce Order"}
                </button>
              </div>

              {user?.role === "manager" && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 font-medium text-sm text-rose-700 dark:text-rose-300">
                    <Trash2 className="w-4 h-4" />
                    Purge All Simulation Data
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Clears all simulated scans, test invoices, and test orders cleanly before live store pilot.
                  </p>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      runAction("purge", async () => {
                        const res = await endpoints.simPurge();
                        return `Purged simulated rows (Obs: ${res.purged_observations ?? 0}, POS: ${res.purged_pos_transactions ?? 0}, Orders: ${res.purged_online_orders ?? 0}).`;
                      })
                    }
                    className="w-full py-2 px-3 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                  >
                    {busy === "purge" ? "Purging..." : "Purge Simulation Data"}
                  </button>
                </div>
              )}
            </>
          )}

          {statusMsg && (
            <div className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200">
              {statusMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

