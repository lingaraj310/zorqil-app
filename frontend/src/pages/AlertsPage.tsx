import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Check } from "lucide-react";
import { endpoints } from "../api/endpoints";
import { StatusBadge } from "../components/common/StatusBadge";
import type { NavPageId } from "../components/layout/AppLayout";
import { useLiveStream } from "../context/LiveStreamContext";
import type { StockAlertItem } from "../types/inventra";
import { formatShortDate } from "../utils/format";

export const AlertsPage: React.FC<{ onNavigate: (p: NavPageId) => void }> = ({
  onNavigate,
}) => {
  const { eventTick } = useLiveStream();
  const [alerts, setAlerts] = useState<StockAlertItem[]>([]);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const load = useCallback(async () => {
    const res = await endpoints.alerts(onlyUnread);
    setAlerts(res);
  }, [onlyUnread]);

  useEffect(() => {
    void load();
  }, [load, eventTick]);

  const acknowledge = async (id: number) => {
    await endpoints.ackAlert(id);
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          <span>Threshold & Zone-Mismatch Notifications</span>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg">
          <input
            type="checkbox"
            checked={onlyUnread}
            onChange={(e) => setOnlyUnread(e.target.checked)}
          />
          Show Unread Only
        </label>
      </div>

      <div className="space-y-3">
        {alerts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
            No alerts matching filter. Store stock thresholds are healthy.
          </div>
        ) : (
          alerts.map((a) => (
            <div
              key={a.id}
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 ${a.acknowledged
                  ? "border-slate-200 dark:border-slate-800 opacity-70"
                  : "border-amber-300 dark:border-amber-800"
                }`}
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={a.severity} />
                  <StatusBadge status="STANDBY" label={a.alert_type} />
                  {a.is_simulated && <StatusBadge status="SIMULATED" />}
                  <span className="font-semibold text-sm">{a.title}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{a.message}</p>
                <p className="text-[11px] text-slate-400">
                  {a.sku || ""} · {a.zone_id || "Storewide"} · {formatShortDate(a.created_at)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() =>
                    onNavigate(a.alert_type === "ZONE_MISMATCH" ? "accuracy" : "warehouse")
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Inspect
                  <ArrowRight className="w-3 h-3" />
                </button>
                {!a.acknowledged && (
                  <button
                    onClick={() => void acknowledge(a.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Acknowledge
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

