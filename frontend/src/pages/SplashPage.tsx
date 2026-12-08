import React, { useEffect } from "react";
import { ArrowRight, Radio } from "lucide-react";

interface SplashPageProps {
  durationMs?: number;
  onComplete: () => void;
}

export const SplashPage: React.FC<SplashPageProps> = ({
  durationMs = 1800,
  onComplete,
}) => {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, onComplete]);

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50/70 to-indigo-100/60 dark:from-slate-950 dark:via-slate-900 dark:to-blue-950/30 px-6">
      {/* Subtle Grid Pattern */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35] dark:opacity-[0.15]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, rgba(37, 99, 235, 0.25) 1px, transparent 0)",
          backgroundSize: "28px 28px",
        }}
      />

      <div className="relative z-10 flex flex-col items-center">
        <div className="mb-6 flex flex-col items-center">
          <div className="p-4 sm:p-5 rounded-3xl bg-white shadow-2xl shadow-blue-500/25 border border-slate-100 ring-4 ring-blue-500/15 animate-float-slow">
            <img
              src="/zorqil-full-card.png"
              alt="Zorqil Inventory Management Official Logo"
              className="h-20 sm:h-24 w-auto object-contain"
            />
          </div>
        </div>

        <div className="text-center max-w-md space-y-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/90 dark:bg-slate-900/90 border border-blue-200/80 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-semibold shadow-sm">
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            UHF RFID 865–868 MHz Retail OS
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Real-time apparel visibility, 3D retail floor twin, GST POS billing & statutory audit readiness.
          </p>
        </div>

        {/* Smooth Progress Track */}
        <div className="mt-7 w-56 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 animate-progress-origin"
            style={{ animationDuration: `${durationMs}ms` }}
          />
        </div>

        <button
          onClick={onComplete}
          className="mt-6 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 shadow-sm transition-all"
        >
          Enter Console
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
