import React, { useState } from "react";
import { ChevronDown, ChevronUp, Compass, MapPin } from "lucide-react";
import type { ZoneSummary } from "../../types/inventra";
import type { FloorFilter } from "./storeLayout";

interface Store2DMiniMapProps {
  zones: ZoneSummary[];
  floorFilter: FloorFilter;
  selectedZoneId: string | null;
  cameraPos: { x: number; z: number };
  cameraLook: { x: number; z: number };
  onSelectZone: (zoneId: string) => void;
}

const HEALTH_COLORS: Record<string, string> = {
  HEALTHY: "#10b981",
  LOW: "#f59e0b",
  CRITICAL: "#ef4444",
  EMPTY: "#ef4444",
};

export const Store2DMiniMap: React.FC<Store2DMiniMapProps> = ({
  zones,
  floorFilter,
  selectedZoneId,
  cameraPos,
  cameraLook,
  onSelectZone,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  // Store 3D bounds: X from -8.5 to 8.5 (17m), Z from -8.5 to 8.5 (17m)
  // Map dimensions: 200x200 px
  const MAP_SIZE = 190;
  const WORLD_SPAN = 20; // -10 to +10

  const toMapX = (worldX: number) => {
    return ((worldX + WORLD_SPAN / 2) / WORLD_SPAN) * MAP_SIZE;
  };

  const toMapY = (worldZ: number) => {
    return ((worldZ + WORLD_SPAN / 2) / WORLD_SPAN) * MAP_SIZE;
  };

  const filteredZones = zones.filter(
    (z) => floorFilter === "ALL" || z.floor_number === floorFilter
  );

  // Compute camera yaw angle towards cameraLook
  const dx = cameraLook.x - cameraPos.x;
  const dz = cameraLook.z - cameraPos.z;
  const camAngleRad = Math.atan2(dz, dx);
  const camAngleDeg = (camAngleRad * 180) / Math.PI;

  const camMapX = toMapX(cameraPos.x);
  const camMapY = toMapY(cameraPos.z);

  return (
    <div className="absolute top-3.5 left-3.5 z-20 select-none">
      <div className="rounded-xl border border-white/15 bg-slate-950/90 p-2.5 text-white">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3 pb-1.5 border-b border-white/10">
          <div className="flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-200">
              Radar Mini-Map · {floorFilter === 1 ? "L1" : "G Floor"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="p-1 rounded text-slate-400 hover:text-white transition-colors"
            title={collapsed ? "Expand Mini-Map" : "Minimize Mini-Map"}
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>

        {!collapsed && (
          <div className="mt-2 relative">
            <svg
              width={MAP_SIZE}
              height={MAP_SIZE}
              className="rounded-xl bg-slate-900/90 border border-white/10 overflow-hidden"
            >
              {/* Architectural Grid Lines */}
              <defs>
                <pattern id="miniGrid" width="19" height="19" patternUnits="userSpaceOnUse">
                  <path d="M 19 0 L 0 0 0 19" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
                </pattern>
                {/* Camera Frustum Cone Gradient */}
                <radialGradient id="frustumGlow" cx="0%" cy="50%" r="100%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                </radialGradient>
              </defs>

              <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#miniGrid)" />

              {/* Store Outer Walls Outline */}
              <rect
                x={toMapX(-8.2)}
                y={toMapY(-8.2)}
                width={(16.4 / WORLD_SPAN) * MAP_SIZE}
                height={(16.4 / WORLD_SPAN) * MAP_SIZE}
                fill="none"
                stroke="rgba(148, 163, 184, 0.3)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
                rx="6"
              />

              {/* Warehouse dividing partition */}
              <line
                x1={toMapX(-8.2)}
                y1={toMapY(-3.15)}
                x2={toMapX(8.2)}
                y2={toMapY(-3.15)}
                stroke="rgba(148, 163, 184, 0.25)"
                strokeWidth="1"
              />

              {/* Zone Fixture Blocks */}
              {filteredZones.map((z) => {
                const zx = toMapX(z.pos_x - z.width / 2);
                const zy = toMapY(z.pos_z - z.depth / 2);
                const zw = Math.max(8, (z.width / WORLD_SPAN) * MAP_SIZE);
                const zh = Math.max(8, (z.depth / WORLD_SPAN) * MAP_SIZE);
                const isSelected = selectedZoneId === z.zone_id;
                const healthColor = HEALTH_COLORS[z.health_status] || "#3b82f6";

                return (
                  <g
                    key={z.zone_id}
                    onClick={() => onSelectZone(z.zone_id)}
                    className="cursor-pointer transition-transform hover:opacity-80"
                  >
                    <rect
                      x={zx}
                      y={zy}
                      width={zw}
                      height={zh}
                      rx="3"
                      fill={isSelected ? "#2563eb" : healthColor}
                      fillOpacity={isSelected ? 0.85 : 0.4}
                      stroke={isSelected ? "#60a5fa" : healthColor}
                      strokeWidth={isSelected ? 1.8 : 0.8}
                    />
                    <text
                      x={zx + zw / 2}
                      y={zy + zh / 2 + 3}
                      textAnchor="middle"
                      fontSize="7"
                      fontFamily="monospace"
                      fontWeight="bold"
                      fill={isSelected ? "#ffffff" : "rgba(255,255,255,0.75)"}
                    >
                      {z.zone_id.replace("G1-", "").replace("G2-", "").slice(0, 5)}
                    </text>
                  </g>
                );
              })}

              {/* Active Camera Position & Frustum Viewing Cone */}
              <g transform={`translate(${camMapX}, ${camMapY}) rotate(${camAngleDeg})`}>
                {/* Viewing Frustum Cone */}
                <polygon
                  points="0,0 38,-22 38,22"
                  fill="url(#frustumGlow)"
                  stroke="#38bdf8"
                  strokeWidth="0.8"
                  strokeDasharray="2 2"
                  strokeOpacity="0.8"
                />
                {/* Camera Center Dot */}
                <circle r="4" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.2" />
                <circle r="1.5" fill="#0284c7" />
              </g>
            </svg>

            {/* Quick Status Line */}
            <div className="flex items-center justify-between text-[9px] text-slate-400 mt-1 font-mono">
              <span className="flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-cyan-400" />
                Live Camera
              </span>
              <span>Click zone to fly</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
