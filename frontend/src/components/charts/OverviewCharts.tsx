import React, { useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, Globe } from "lucide-react";
import type {
  HourlyRevenuePoint,
  MonthlyFinancialPoint,
  OnlineOrdersOverviewSummary,
  WeeklyRevenuePoint,
  ZoneReconciliationStat,
} from "../../types/inventra";
import { formatInrWhole, formatRelativeAge } from "../../utils/format";
import { useEaseProgress } from "../../utils/useAnimatedValue";
import { StatusBadge } from "../common/StatusBadge";

export function formatCompactInr(value: number): string {
  if (value <= 0) return "₹0";
  if (value >= 1000) return `₹${(value / 1000).toFixed(1)}k`;
  return formatInrWhole(value);
}

function buildMonotonePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(2);
    d += ` C ${cx} ${p0.y.toFixed(2)}, ${cx} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return d;
}

/** Smooth hourly POS revenue area chart matching Store Overview aesthetics. */
export const TillRevenueChart: React.FC<{ points: HourlyRevenuePoint[] }> = ({ points }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const progress = useEaseProgress("till-rev", 900);

  const width = 680;
  const height = 228;
  const pad = { top: 18, right: 18, bottom: 28, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const baseLineY = pad.top + plotH;

  const { maxY, ticks, baseCoords } = useMemo(() => {
    const safePts = points.length > 0 ? points : [{ hour: 10, label: "10a", revenue: 0, orders: 0 }];
    const peak = Math.max(...safePts.map((p) => p.revenue), 0);
    const rawMax = peak > 0 ? peak * 1.18 : 2000;
    const step = rawMax <= 1000 ? 250 : rawMax <= 5000 ? 1000 : rawMax <= 20000 ? 2500 : 5000;
    const computedMax = Math.ceil(rawMax / step) * step;
    const yTicks = [0, 1, 2, 3, 4].map((i) => Math.round((computedMax / 4) * i));

    const mapped = safePts.map((p, i) => {
      const x =
        safePts.length === 1
          ? pad.left + plotW / 2
          : pad.left + (i / (safePts.length - 1)) * plotW;
      const y = pad.top + plotH - (p.revenue / Math.max(1, computedMax)) * plotH;
      return { ...p, x, y };
    });

    return {
      maxY: computedMax,
      ticks: yTicks,
      baseCoords: mapped,
    };
  }, [points, plotW, plotH]);

  const coords = baseCoords.map((pt) => ({
    ...pt,
    y: baseLineY - (baseLineY - pt.y) * progress,
  }));
  const linePath = buildMonotonePath(coords);
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseLineY} L ${coords[0].x.toFixed(2)} ${baseLineY} Z`
      : "";

  const active = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div className="relative w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 overflow-visible">
        <defs>
          <linearGradient id="inventraTillFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal dashed gridlines + Y labels */}
        {ticks.map((val) => {
          const y = pad.top + plotH - (val / Math.max(1, maxY)) * plotH;
          return (
            <g key={val}>
              <line
                x1={pad.left}
                y1={y}
                x2={width - pad.right}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
                strokeDasharray={val === 0 ? undefined : "3 4"}
              />
              <text
                x={pad.left - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[11px] font-medium tabular-nums"
              >
                {val === 0 ? "0" : formatInrWhole(val)}
              </text>
            </g>
          );
        })}

        {/* Area & line */}
        {areaPath && <path d={areaPath} fill="url(#inventraTillFill)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#3b82f6"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}

        {/* Active hover guide */}
        {active && (
          <g>
            <line
              x1={active.x}
              y1={pad.top}
              x2={active.x}
              y2={pad.top + plotH}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle cx={active.x} cy={active.y} r="5" fill="#2563eb" stroke="#ffffff" strokeWidth="2" />
          </g>
        )}

        {/* X axis hour labels + invisible hover columns */}
        {coords.map((pt, idx) => {
          const colW = coords.length > 1 ? plotW / (coords.length - 1) : plotW;
          return (
            <g key={pt.hour}>
              <text
                x={pt.x}
                y={height - 6}
                textAnchor="middle"
                className={`text-[11px] font-medium tabular-nums ${
                  hoverIdx === idx
                    ? "fill-blue-600 dark:fill-blue-400 font-semibold"
                    : "fill-slate-400 dark:fill-slate-500"
                }`}
              >
                {pt.label}
              </text>
              <rect
                x={pt.x - colW / 2}
                y={pad.top}
                width={colW}
                height={plotH + 18}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          );
        })}
      </svg>

      {active && (
        <div
          className="pointer-events-none absolute top-2 right-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-1.5 shadow-md text-xs backdrop-blur-sm"
        >
          <span className="font-semibold text-slate-800 dark:text-slate-100">{active.hour}:00</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">
            {formatInrWhole(active.revenue)}
          </span>
          <span className="ml-1.5 text-slate-400 tabular-nums">
            ({active.orders} {active.orders === 1 ? "order" : "orders"})
          </span>
        </div>
      )}
    </div>
  );
};

const DONUT_PALETTE = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#f43f5e", "#06b6d4"];

export interface CategoryMixEntry {
  name: string;
  value: number;
  color: string;
}

/** Interactive SVG Donut ring for category distribution. */
export const CategoryMixDonut: React.FC<{
  entries: CategoryMixEntry[];
  selectedCategory?: string | null;
  onSelectCategory?: (name: string | null) => void;
}> = ({ entries, selectedCategory = null, onSelectCategory }) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const progress = useEaseProgress("cat-donut", 850);
  const total = entries.reduce((acc, e) => acc + e.value, 0);
  const nonZeroCount = entries.filter((e) => e.value > 0).length;

  const size = 148;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 52;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  let offsetAcc = 0;
  const segments = entries.map((e, i) => {
    const color = e.color || DONUT_PALETTE[i % DONUT_PALETTE.length];
    const fraction = total > 0 ? e.value / total : 0;
    const rawDash = fraction * circumference;
    const dashLen = e.value > 0 ? Math.max(0, rawDash - (nonZeroCount > 1 ? 3 : 0)) : 0;
    const dashOffset = -offsetAcc;
    offsetAcc += rawDash;
    return { ...e, color, dashLen, dashOffset, pct: total > 0 ? Math.round(fraction * 100) : 0 };
  });

  const focusedName = hovered || selectedCategory;
  const activeSeg = focusedName ? segments.find((s) => s.name === focusedName) : null;
  const toggleSelect = (name: string) => {
    onSelectCategory?.(selectedCategory === name ? null : name);
  };

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-5">
      <div className="relative shrink-0 mx-auto sm:mx-0">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-slate-100 dark:text-slate-800"
            strokeWidth={strokeWidth}
          />
          {segments
            .filter((seg) => seg.dashLen > 0)
            .map((seg) => {
              const isFocused = focusedName === seg.name;
              const isDimmed = Boolean(focusedName && !isFocused);
              return (
                <circle
                  key={seg.name}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isFocused ? strokeWidth + 3 : strokeWidth}
                  strokeDasharray={`${seg.dashLen * progress} ${circumference}`}
                  strokeDashoffset={seg.dashOffset}
                  strokeLinecap="butt"
                  opacity={isDimmed ? 0.38 : 1}
                  className="transition-opacity duration-200 cursor-pointer"
                  onMouseEnter={() => setHovered(seg.name)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => toggleSelect(seg.name)}
                />
              );
            })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
            {(activeSeg ? activeSeg.value : total).toLocaleString()}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mt-1 truncate max-w-[92px]">
            {activeSeg ? `${activeSeg.name} (${activeSeg.pct}%)` : "Tagged"}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-[140px] space-y-2">
        {segments.length === 0 ? (
          <p className="text-xs text-slate-400">No category tags recorded.</p>
        ) : (
          segments.map((seg) => {
            const isSelected = selectedCategory === seg.name;
            const isHovered = hovered === seg.name;
            const isEmpty = seg.value === 0;
            return (
              <button
                type="button"
                key={seg.name}
                onMouseEnter={() => setHovered(seg.name)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => toggleSelect(seg.name)}
                className={`w-full flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-blue-50 dark:bg-blue-950/40 ring-1 ring-blue-500/35"
                    : isHovered
                    ? "bg-slate-100/80 dark:bg-slate-800/80"
                    : ""
                } ${isEmpty ? "opacity-55" : ""}`}
              >
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium truncate">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                  {seg.name}
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {seg.value.toLocaleString()}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

/** Grouped bar chart comparing Expected vs Scanned RFID units across zones. */
export const ZoneAccuracyBarChart: React.FC<{
  zones: ZoneReconciliationStat[];
  onZoneClick?: () => void;
}> = ({ zones, onZoneClick }) => {
  const [hoverZone, setHoverZone] = useState<string | null>(null);
  const progress = useEaseProgress("zone-acc", 850);
  const maxVal = Math.max(...zones.flatMap((z) => [z.expected, z.scanned]), 10);
  const active = hoverZone ? zones.find((z) => z.zone_id === hoverZone) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-700" />
            Expected stock
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
            Scanned &amp; matched
          </span>
        </div>
        {active ? (
          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
            <span>
              {active.zone_id}: {active.matched}/{active.expected} matched ({active.accuracy_pct}%)
            </span>
            {(active.missing > 0 || active.misplaced > 0) && (
              <span className="rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                {active.missing} missing · {active.misplaced} misplaced
              </span>
            )}
          </div>
        ) : (
          <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            Target ≥ 99.2%
          </span>
        )}
      </div>

      {zones.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-xs text-slate-400">
          No zone reconciliation data yet. Run an RFID scan session.
        </div>
      ) : (
        <div
          className="grid gap-3 items-end pt-3"
          style={{ gridTemplateColumns: `repeat(${zones.length}, minmax(0, 1fr))` }}
        >
          {zones.map((z) => {
            const expH = Math.max(6, Math.round((z.expected / maxVal) * 116)) * progress;
            const matchH = Math.max(4, Math.round((z.matched / maxVal) * 116)) * progress;
            const barTone =
              z.accuracy_pct >= 98
                ? "bg-emerald-500"
                : z.accuracy_pct >= 90
                ? "bg-blue-500"
                : "bg-amber-500";
            return (
              <div
                key={z.zone_id}
                onClick={onZoneClick}
                onMouseEnter={() => setHoverZone(z.zone_id)}
                onMouseLeave={() => setHoverZone(null)}
                className="group flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                  {Math.round(z.accuracy_pct)}%
                </span>
                <div className="h-[120px] flex items-end gap-1.5">
                  <div
                    className="w-3.5 sm:w-4 rounded-t-md bg-slate-200 dark:bg-slate-700 group-hover:bg-slate-300 dark:group-hover:bg-slate-600 transition-colors"
                    style={{ height: `${expH}px` }}
                    title={`Expected: ${z.expected}`}
                  />
                  <div
                    className={`w-3.5 sm:w-4 rounded-t-md ${barTone} group-hover:brightness-110 transition-all duration-150`}
                    style={{ height: `${matchH}px` }}
                    title={`Matched: ${z.matched}`}
                  />
                </div>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 truncate max-w-full">
                  {z.zone_id.replace(/^(G\d|F\d)-/, "")}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface LifecycleSegment {
  label: string;
  count: number;
  colorClass: string;
  dotClass: string;
}

/** Proportional multi-segment bar visualizing garment tag lifecycle distribution. */
export const LifecycleSegmentedBar: React.FC<{ segments: LifecycleSegment[]; total: number }> = ({
  segments,
  total,
}) => {
  const progress = useEaseProgress("lifecycle-bar", 800);
  const safeTotal = Math.max(1, total);
  return (
    <div className="space-y-3">
      <div className="h-3.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-0.5 p-0.5">
        {segments
          .filter((s) => s.count > 0)
          .map((s) => (
            <div
              key={s.label}
              className={`h-full first:rounded-l-full last:rounded-r-full ${s.colorClass}`}
              style={{ width: `${(s.count / safeTotal) * 100 * progress}%` }}
              title={`${s.label}: ${s.count}`}
            />
          ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {segments.map((s) => (
          <div
            key={s.label}
            className="flex items-center justify-between rounded-xl bg-slate-50/90 dark:bg-slate-950/60 px-2.5 py-2 text-xs"
          >
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate">
              <span className={`w-2 h-2 rounded-full shrink-0 ${s.dotClass}`} />
              {s.label}
            </span>
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">
              {s.count.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

/** 7-trading-day combined POS + Online revenue curve with units tooltip. */
export const WeeklyRevenueUnitsChart: React.FC<{ points: WeeklyRevenuePoint[] }> = ({ points }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const progress = useEaseProgress("weekly-rev", 900);

  const width = 920;
  const height = 225;
  const pad = { top: 18, right: 20, bottom: 28, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const baseLineY = pad.top + plotH;

  const { maxY, ticks, baseCoords } = useMemo(() => {
    const safePts =
      points.length > 0
        ? points
        : [
            { date: "1", label: "Thu", pos_revenue: 0, online_revenue: 0, revenue: 0, units: 0 },
            { date: "2", label: "Wed", pos_revenue: 0, online_revenue: 0, revenue: 0, units: 0 },
          ];
    const peak = Math.max(...safePts.map((p) => p.revenue), 0);
    const rawMax = peak > 0 ? peak * 1.15 : 18000;
    const step = rawMax <= 2000 ? 500 : rawMax <= 10000 ? 2500 : rawMax <= 30000 ? 4500 : 10000;
    const computedMax = Math.ceil(rawMax / step) * step;
    const yTicks = [0, 1, 2, 3, 4].map((i) => Math.round((computedMax / 4) * i));

    const mapped = safePts.map((p, i) => {
      const x =
        safePts.length === 1
          ? pad.left + plotW / 2
          : pad.left + (i / (safePts.length - 1)) * plotW;
      const y = pad.top + plotH - (p.revenue / Math.max(1, computedMax)) * plotH;
      return { ...p, x, y };
    });

    return { maxY: computedMax, ticks: yTicks, baseCoords: mapped };
  }, [points, plotW, plotH]);

  const coords = baseCoords.map((pt) => ({
    ...pt,
    y: baseLineY - (baseLineY - pt.y) * progress,
  }));
  const linePath = buildMonotonePath(coords);
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseLineY} L ${coords[0].x.toFixed(2)} ${baseLineY} Z`
      : "";

  const active = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div className="relative w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 overflow-visible">
        <defs>
          <linearGradient id="inventraWeeklyLimeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a3e635" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#a3e635" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {ticks.map((val) => {
          const y = pad.top + plotH - (val / Math.max(1, maxY)) * plotH;
          return (
            <g key={val}>
              <line
                x1={pad.left}
                y1={y}
                x2={width - pad.right}
                y2={y}
                stroke="currentColor"
                className="text-slate-200/80 dark:text-slate-800"
                strokeWidth="1"
              />
              <text
                x={pad.left - 12}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[11px] font-medium tabular-nums"
              >
                {formatCompactInr(val)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#inventraWeeklyLimeFill)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            className="stroke-lime-600 dark:stroke-lime-400"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}

        {active && (
          <g>
            <line
              x1={active.x}
              y1={pad.top}
              x2={active.x}
              y2={pad.top + plotH}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle
              cx={active.x}
              cy={active.y}
              r="5"
              className="fill-lime-500 dark:fill-lime-300"
              stroke="#ffffff"
              strokeWidth="2"
            />
          </g>
        )}

        {coords.map((pt, idx) => {
          const colW = coords.length > 1 ? plotW / (coords.length - 1) : plotW;
          return (
            <g key={pt.date}>
              <text
                x={pt.x}
                y={height - 6}
                textAnchor="middle"
                className={`text-[11px] font-medium tabular-nums ${
                  hoverIdx === idx
                    ? "fill-lime-600 dark:fill-lime-300 font-semibold"
                    : "fill-slate-400 dark:fill-slate-500"
                }`}
              >
                {pt.label}
              </text>
              <rect
                x={pt.x - colW / 2}
                y={pad.top}
                width={colW}
                height={plotH + 18}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          );
        })}
      </svg>

      {active && (
        <div className="pointer-events-none absolute top-2 right-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-1.5 shadow-md text-xs backdrop-blur-sm">
          <span className="font-semibold text-slate-800 dark:text-slate-100">{active.label}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-bold text-lime-600 dark:text-lime-400 tabular-nums">
            {formatInrWhole(active.revenue)}
          </span>
          <span className="ml-1.5 text-slate-400 tabular-nums">
            · {active.units} {active.units === 1 ? "unit" : "units"} (POS {formatCompactInr(active.pos_revenue)} + Online{" "}
            {formatCompactInr(active.online_revenue)})
          </span>
        </div>
      )}
    </div>
  );
};

type MonthlyMetric = "profit" | "revenue" | "units";
type MonthlyChannel = "summary" | "pos" | "online";
type MonthlyPeriod = "yearly" | "h1" | "h2";

/** Monthly Profit striped mint-teal bar card with floating popover callout. */
export const MonthlyProfitCard: React.FC<{ data: MonthlyFinancialPoint[] }> = ({ data }) => {
  const [metric, setMetric] = useState<MonthlyMetric>("profit");
  const [channel, setChannel] = useState<MonthlyChannel>("summary");
  const [period, setPeriod] = useState<MonthlyPeriod>("yearly");
  const [hoverMonth, setHoverMonth] = useState<number | null>(null);
  const progress = useEaseProgress(`monthly-${metric}-${channel}-${period}`, 850);

  const visiblePoints = useMemo(() => {
    const filtered =
      period === "h1"
        ? data.filter((d) => d.month <= 6)
        : period === "h2"
        ? data.filter((d) => d.month >= 7)
        : data;
    return filtered.map((d) => {
      let value = 0;
      if (metric === "profit") {
        value = channel === "pos" ? d.pos_profit : channel === "online" ? d.online_profit : d.profit;
      } else if (metric === "revenue") {
        value = channel === "pos" ? d.pos_revenue : channel === "online" ? d.online_revenue : d.revenue;
      } else {
        value = channel === "pos" ? d.pos_units : channel === "online" ? d.online_units : d.units;
      }
      return { ...d, value };
    });
  }, [data, metric, channel, period]);

  const width = 920;
  const height = 250;
  const pad = { top: 26, right: 20, bottom: 28, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { maxY, ticks, bars, activeMonth } = useMemo(() => {
    const peak = Math.max(...visiblePoints.map((p) => p.value), 0);
    const rawMax =
      metric === "units"
        ? Math.max(8, peak * 1.25)
        : peak > 0
        ? peak * 1.22
        : 10000;
    const step =
      metric === "units"
        ? Math.max(1, Math.ceil(rawMax / 4))
        : rawMax <= 2000
        ? 500
        : rawMax <= 10000
        ? 2500
        : rawMax <= 40000
        ? 10000
        : 25000;
    const computedMax = step * 4;
    const yTicks = [0, 1, 2, 3, 4].map((i) => step * i);

    const slotW = plotW / Math.max(1, visiblePoints.length);
    const barW = Math.min(48, Math.max(20, slotW * 0.62));
    const computedBars = visiblePoints.map((p, i) => {
      const cx = pad.left + slotW * i + slotW / 2;
      const barH = p.value > 0 ? Math.max(14, (p.value / computedMax) * plotH) : 12;
      const y = pad.top + plotH - barH;
      const haloH = Math.min(plotH, barH + 14);
      const haloY = pad.top + plotH - haloH;
      return { ...p, cx, x: cx - barW / 2, barW, y, barH, haloY, haloH };
    });

    const latestNonZero = [...computedBars].reverse().find((b) => b.value > 0);
    const fallback = latestNonZero || computedBars[Math.floor(computedBars.length / 2)] || null;
    const focused =
      hoverMonth !== null
        ? computedBars.find((b) => b.month === hoverMonth) || fallback
        : fallback;

    return { maxY: computedMax, ticks: yTicks, bars: computedBars, activeMonth: focused };
  }, [visiblePoints, metric, hoverMonth, plotW, plotH]);

  const metricLabel = metric === "profit" ? "Profit" : metric === "revenue" ? "Revenue" : "Units";
  const formatVal = (v: number) =>
    metric === "units" ? `${v} units` : formatInrWhole(v);
  const formatAxis = (v: number) =>
    metric === "units" ? `${v}` : formatCompactInr(v);

  return (
    <div className="h-full flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[15px] font-bold text-slate-900 dark:text-white font-display">
          {metric === "profit"
            ? "Monthly Profit"
            : metric === "revenue"
            ? "Monthly Revenue"
            : "Monthly Units Sold"}
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <select
              aria-label="Select monthly metric"
              value={metric}
              onChange={(e) => setMetric(e.target.value as MonthlyMetric)}
              className="appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-3 pr-7 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              <option value="profit">Net Margin (Profit)</option>
              <option value="revenue">Gross Revenue</option>
              <option value="units">Units Sold</option>
            </select>
            <ChevronDown className="pointer-events-none w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          <div className="relative">
            <select
              aria-label="Select sales channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as MonthlyChannel)}
              className="appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-3 pr-7 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              <option value="summary">Summary</option>
              <option value="pos">POS Counter</option>
              <option value="online">Online Orders</option>
            </select>
            <ChevronDown className="pointer-events-none w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          <div className="relative">
            <select
              aria-label="Select period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as MonthlyPeriod)}
              className="appearance-none rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white pl-3 pr-7 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer transition-colors"
            >
              <option value="yearly">Yearly</option>
              <option value="h1">H1 (Jan–Jun)</option>
              <option value="h2">H2 (Jul–Dec)</option>
            </select>
            <ChevronDown className="pointer-events-none w-3.5 h-3.5 text-slate-300 absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>
        </div>
      </div>

      <div className="relative w-full select-none">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-60 overflow-visible">
          <defs>
            <pattern
              id="inventraProfitStripes"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" fill="#00bfa5" />
              <rect width="3.5" height="8" fill="#34f5d5" fillOpacity="0.45" />
            </pattern>
            <pattern
              id="inventraProfitZeroStripes"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" fill="#99f6e4" fillOpacity="0.45" />
              <rect width="3.5" height="8" fill="#ccfbf1" fillOpacity="0.5" />
            </pattern>
          </defs>

          {ticks.map((val) => {
            const y = pad.top + plotH - (val / Math.max(1, maxY)) * plotH;
            return (
              <g key={val}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={width - pad.right}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200/75 dark:text-slate-800"
                  strokeWidth="1"
                  strokeDasharray={val === 0 ? undefined : "3 4"}
                />
                <text
                  x={pad.left - 12}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[11px] font-medium tabular-nums"
                >
                  {formatAxis(val)}
                </text>
              </g>
            );
          })}

          {bars.map((b) => {
            const isActive = activeMonth?.month === b.month;
            const animBarH = b.barH * progress;
            const animY = pad.top + plotH - animBarH;
            const animHaloH = Math.min(plotH, animBarH + 14 * progress);
            const animHaloY = pad.top + plotH - animHaloH;
            return (
              <g
                key={b.month}
                className="cursor-pointer"
                onMouseEnter={() => setHoverMonth(b.month)}
                onMouseLeave={() => setHoverMonth(null)}
              >
                {/* Frosted subtle gray top cap/halo */}
                <rect
                  x={b.x}
                  y={animHaloY}
                  width={b.barW}
                  height={animHaloH}
                  rx="7"
                  className="fill-slate-100 dark:fill-slate-800/70"
                />
                {/* Striped mint-teal bar */}
                <rect
                  x={b.x}
                  y={animY}
                  width={b.barW}
                  height={animBarH}
                  rx="7"
                  fill={b.value > 0 ? "url(#inventraProfitStripes)" : "url(#inventraProfitZeroStripes)"}
                  opacity={isActive ? 1 : 0.92}
                />
                {isActive && (
                  <circle
                    cx={b.cx}
                    cy={animY}
                    r="4.5"
                    fill="#ffffff"
                    stroke="#0d9488"
                    strokeWidth="2.5"
                  />
                )}
                <text
                  x={b.cx}
                  y={height - 6}
                  textAnchor="middle"
                  className={`text-[11px] font-medium ${
                    isActive
                      ? "fill-slate-900 dark:fill-white font-bold"
                      : "fill-slate-500 dark:fill-slate-400"
                  }`}
                >
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hoverMonth !== null && activeMonth && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 shadow-sm text-center"
            style={{
              left: `${(activeMonth.cx / width) * 100}%`,
              top: `${Math.min(
                72,
                Math.max(12, ((pad.top + plotH - activeMonth.barH * progress + 12) / height) * 100)
              )}%`,
            }}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300">
              {metricLabel} ({activeMonth.label})
            </div>
            <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
              {formatVal(activeMonth.value)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

/** Compact 4-column action card highlighting pending Placed / Packed online orders. */
export const OnlineOrdersOverviewCard: React.FC<{
  summary?: OnlineOrdersOverviewSummary;
  onOpenOrders: () => void;
}> = ({ summary, onOpenOrders }) => {
  const counts = summary?.status_counts;
  const placedCount = counts?.placed ?? 0;
  const packedCount = counts?.packed ?? 0;
  const shippedCount = counts?.shipped ?? 0;
  const total = summary?.total_orders ?? 0;

  const recent = summary?.recent || [];
  const placedOnly = recent.filter(
    (ord) => ord.status === "SYNCED_PLACED" || ord.status === "PLACED"
  );
  const packOnly = recent.filter((ord) => ord.status === "PACKED");
  const actionQueue = [...placedOnly, ...packOnly];
  const displayOrders = (actionQueue.length > 0 ? actionQueue : recent).slice(0, 3);

  return (
    <div className="h-full flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="mt-0.5 w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 inline-flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-slate-900 dark:text-white font-display truncate">
              Orders to pick / pack
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 truncate">
              Online EPC reservations
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenOrders}
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
        >
          Online orders
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Action Counters */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left rounded-xl border border-blue-200/70 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-2.5 py-2 hover:bg-blue-100/70 dark:hover:bg-blue-950/50 transition-colors"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            Placed
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5">
            {placedCount.toLocaleString()}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-2.5 py-2 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Packed
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5">
            {packedCount.toLocaleString()}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-2.5 py-2 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Shipped
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5">
            {shippedCount.toLocaleString()}
          </p>
        </button>
      </div>

      {/* Top 2–3 Pending Placed / Actionable Orders */}
      <div className="space-y-1.5 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {placedOnly.length > 0 ? "Pending pick queue" : "Recent online orders"}
        </p>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {displayOrders.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-400">
              No pending online orders.
            </p>
          ) : (
            displayOrders.map((ord) => (
              <div
                key={ord.id}
                onClick={onOpenOrders}
                className="py-2 first:pt-1 last:pb-1 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-lg px-2 -mx-2 transition-colors text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-slate-900 dark:text-white truncate">
                      {ord.external_order_id}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate">
                      · {ord.platform_name}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {ord.product_name} × {ord.quantity} · {ord.customer_state}
                  </p>
                </div>

                <div className="flex flex-col items-end shrink-0 gap-0.5">
                  <StatusBadge status={ord.status} />
                  <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                    {formatInrWhole(ord.total_amount)} · {formatRelativeAge(ord.ordered_at)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Compact Footer */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-400">
        <span>
          {total.toLocaleString()} {total === 1 ? "order" : "orders"} synced
        </span>
        <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
          {formatInrWhole(summary?.total_revenue_inr ?? 0)}
        </span>
      </div>
    </div>
  );
};

