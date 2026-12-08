import React from "react";

interface RadialGaugeProps {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  label: string;
  sublabel?: string;
  tone?: "emerald" | "blue" | "amber" | "rose";
}

const COLOR_MAP = {
  emerald: { stroke: "#10b981", text: "text-emerald-600 dark:text-emerald-400" },
  blue: { stroke: "#2563eb", text: "text-blue-600 dark:text-blue-400" },
  amber: { stroke: "#f59e0b", text: "text-amber-600 dark:text-amber-400" },
  rose: { stroke: "#ef4444", text: "text-rose-600 dark:text-rose-400" },
};

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  max = 100,
  size = 112,
  strokeWidth = 10,
  label,
  sublabel,
  tone = "emerald",
}) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(max, value));
  const offset = circumference - (clamped / max) * circumference;
  const palette = COLOR_MAP[tone];

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            fill="transparent"
            className="text-slate-100 dark:text-slate-800"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={palette.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-all duration-300 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={`text-lg font-bold tabular-nums leading-none ${palette.text}`}>
            {label}
          </span>
          {sublabel && (
            <span className="text-[10px] font-medium text-slate-400 mt-1">{sublabel}</span>
          )}
        </div>
      </div>
    </div>
  );
};

