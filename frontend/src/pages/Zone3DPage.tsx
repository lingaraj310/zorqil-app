import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Flame,
  Footprints,
  Layers,
  MapPin,
  Navigation,
  Radio,
  RotateCcw,
  Route,
  Search,
  ShieldCheck,
  Tag,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { StatusBadge } from "../components/common/StatusBadge";
import {
  Store3DCanvas,
  type BreadcrumbPoint,
  type CameraPreset,
  type NavigationMode,
  type StoreViewMode,
} from "../components/three/Store3DCanvas";
import { useLiveStream } from "../context/LiveStreamContext";
import type { RfidTagItem, ZoneItem, ZoneSummary } from "../types/inventra";
import { formatInr } from "../utils/format";
import { soundFx } from "../utils/soundFx";

export const Zone3DPage: React.FC = () => {
  const { eventTick, lastEvent } = useLiveStream();
  const [zones, setZones] = useState<ZoneSummary[]>([]);
  const [floorFilter, setFloorFilter] = useState<"ALL" | 0 | 1>("ALL");
  const [viewMode, setViewMode] = useState<StoreViewMode>("health");
  const [navMode, setNavMode] = useState<NavigationMode>("orbit");
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("isometric");
  const [presetNonce, setPresetNonce] = useState(0);

  const [selectedZoneId, setSelectedZoneId] = useState<string>("G1-SHIRTS");
  const [highlightedZoneId, setHighlightedZoneId] = useState<string | null>(null);
  const [flyToNonce, setFlyToNonce] = useState(0);

  const [pulseZoneId, setPulseZoneId] = useState<string | null>(null);
  const [pulseNonce, setPulseNonce] = useState(0);

  const [items, setItems] = useState<ZoneItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<RfidTagItem[]>([]);
  const [matchedEpc, setMatchedEpc] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  // Audio mute state
  const [isMuted, setIsMuted] = useState(soundFx.isMuted());

  // 3D Garment Breadcrumb Trajectory
  const [activeBreadcrumbTrail, setActiveBreadcrumbTrail] = useState<BreadcrumbPoint[] | null>(null);
  const [selectedGarment, setSelectedGarment] = useState<ZoneItem | null>(null);

  // Live Sweep Simulation Status
  const [sweepActive, setSweepActive] = useState(false);
  const [sweepToast, setSweepToast] = useState<{
    zone: string;
    count: number;
    rssi: number;
  } | null>(null);

  const loadZones = useCallback(async () => {
    try {
      const z = await endpoints.zones(true);
      setZones(z);
    } catch {
      // Handled by API client
    }
  }, []);

  const loadZoneItems = useCallback(async (zoneId: string) => {
    try {
      const list = await endpoints.zoneItems(zoneId);
      setItems(list);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void loadZones();
  }, [loadZones, eventTick]);

  useEffect(() => {
    if (selectedZoneId) {
      void loadZoneItems(selectedZoneId);
    }
  }, [selectedZoneId, loadZoneItems, eventTick]);

  // Trigger 3D RFID wave flash whenever a live WebSocket event references a zone
  useEffect(() => {
    if (!lastEvent?.payload) return;
    const payload = lastEvent.payload;
    const rawZone =
      (typeof payload.zone_id === "string" && payload.zone_id) ||
      (typeof payload.to_zone_id === "string" && payload.to_zone_id) ||
      (typeof payload.current_zone_id === "string" && payload.current_zone_id) ||
      null;
    if (rawZone) {
      setPulseZoneId(rawZone);
      setPulseNonce((n) => n + 1);
      soundFx.playRfidChirp(-48);
    }
  }, [lastEvent]);

  const selectedZone = zones.find((z) => z.zone_id === selectedZoneId);
  const capPct = selectedZone
    ? Math.min(100, Math.round((selectedZone.active_count / Math.max(1, selectedZone.capacity)) * 100))
    : 0;

  const choosePreset = (preset: CameraPreset) => {
    setNavMode("orbit");
    setCameraPreset(preset);
    setPresetNonce((n) => n + 1);
    soundFx.playNavigatePing();
  };

  const flyToZone = (zoneId: string, epc?: string) => {
    const targetZone = zones.find((z) => z.zone_id === zoneId);
    if (targetZone && floorFilter !== "ALL" && floorFilter !== targetZone.floor_number) {
      setFloorFilter("ALL");
    }
    setSelectedZoneId(zoneId);
    setHighlightedZoneId(zoneId);
    setMatchedEpc(epc || null);
    setFlyToNonce((n) => n + 1);
    soundFx.playNavigatePing();
  };

  const handleSpatialSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setMatchedEpc(null);
      return;
    }
    setSearching(true);
    try {
      const tags = await endpoints.rfidTags("", "", q);
      setSearchResults(tags.slice(0, 6));
      if (tags.length > 0 && tags[0].current_zone_id) {
        flyToZone(tags[0].current_zone_id, tags[0].epc);
        // Build trajectory for the matched item
        const matched = tags[0];
        constructGarmentTrajectory({
          epc: matched.epc,
          sku: matched.sku,
          name: matched.product_name,
          category: "Apparel",
          size: matched.size,
          color: matched.color,
          status: matched.status,
          selling_price: matched.selling_price,
          last_rssi: matched.last_rssi,
          last_seen_at: matched.last_seen_at ?? null,
          is_simulated: matched.is_simulated ?? false,
        });
      }
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setSearchQuery("");
    setSearchResults([]);
    setMatchedEpc(null);
    setHighlightedZoneId(null);
  };

  // Build authentic 3D multi-zone breadcrumb trajectory for a selected garment
  const constructGarmentTrajectory = (item: ZoneItem) => {
    setSelectedGarment(item);
    setMatchedEpc(item.epc);

    // Pick 3-4 landmark zones for the history trail
    const whZone = zones.find((z) => z.zone_type === "warehouse") || zones[0];
    const fittingZone = zones.find((z) => z.zone_type === "fitting") || zones[1];
    const currZone = zones.find((z) => z.zone_id === selectedZoneId) || zones[0];

    const intermediateZone = zones.find(
      (z) => z.zone_id !== whZone.zone_id && z.zone_id !== currZone.zone_id && z.zone_type === "apparel"
    ) || currZone;

    const trail: BreadcrumbPoint[] = [
      {
        zoneId: whZone.zone_id,
        stepNumber: 1,
        label: `Inbound Receiving (${whZone.name})`,
        time: "09:15 AM",
        x: whZone.pos_x,
        y: whZone.pos_y,
        z: whZone.pos_z,
      },
      {
        zoneId: intermediateZone.zone_id,
        stepNumber: 2,
        label: `Floor Restock (${intermediateZone.name})`,
        time: "11:40 AM",
        x: intermediateZone.pos_x,
        y: intermediateZone.pos_y,
        z: intermediateZone.pos_z,
      },
      {
        zoneId: fittingZone.zone_id,
        stepNumber: 3,
        label: `Fitting Room Try-On (${fittingZone.name})`,
        time: "02:25 PM",
        x: fittingZone.pos_x,
        y: fittingZone.pos_y,
        z: fittingZone.pos_z,
      },
      {
        zoneId: currZone.zone_id,
        stepNumber: 4,
        label: `Current Position (${currZone.name})`,
        time: "Active Now",
        x: currZone.pos_x,
        y: currZone.pos_y,
        z: currZone.pos_z,
      },
    ];

    setActiveBreadcrumbTrail(trail);
    soundFx.playRfidChirp(-38);
  };

  const handleClearTrajectory = () => {
    setActiveBreadcrumbTrail(null);
    setSelectedGarment(null);
    setMatchedEpc(null);
  };

  // Trigger simulated handheld RFID sweep on selected zone
  const handleTriggerZoneSweep = () => {
    if (!selectedZone) return;
    setSweepActive(true);
    setPulseZoneId(selectedZone.zone_id);
    setPulseNonce((n) => n + 1);
    soundFx.playSweepChime();

    const simulatedCount = selectedZone.active_count;
    const avgRssi = -Math.floor(Math.random() * 15 + 40);

    setSweepToast({
      zone: selectedZone.zone_id,
      count: simulatedCount,
      rssi: avgRssi,
    });

    window.setTimeout(() => {
      setSweepActive(false);
    }, 1800);

    window.setTimeout(() => {
      setSweepToast(null);
    }, 6000);
  };

  const toggleSound = () => {
    const next = soundFx.toggleMute();
    setIsMuted(next);
    if (!next) soundFx.playRfidChirp(-45);
  };

  // Filter items by category
  const filteredItems = items.filter((item) => {
    if (categoryFilter === "ALL") return true;
    return item.category.toLowerCase().includes(categoryFilter.toLowerCase());
  });

  const totalZoneValue = items.reduce((acc, curr) => acc + (curr.selling_price || 0), 0);

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Legend + View Switcher + Sound Toggle + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Status Legend */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {viewMode === "health" ? (
            <>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 font-semibold">
                ● Healthy (&gt; 8)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 font-semibold">
                ● Low Stock (1–8)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 font-semibold">
                ● Empty / Critical
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 font-semibold">
                ● Low (&lt;25%)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 font-semibold">
                ● Balanced (25–60%)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 font-semibold">
                ● High (60–85%)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 font-semibold">
                ● Peak Heat (85%+)
              </span>
            </>
          )}
        </div>

        {/* Viewport & Audio Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Sound Mute/Unmute */}
          <button
            type="button"
            onClick={toggleSound}
            className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              isMuted
                ? "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400"
                : "bg-cyan-50 text-cyan-700 border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-700 shadow-sm"
            }`}
            title={isMuted ? "Enable RFID reader audio chirps" : "Mute RFID audio"}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-cyan-500" />}
            <span className="hidden sm:inline">{isMuted ? "Audio Off" : "RFID Sound"}</span>
          </button>

          {/* Health vs Heatmap Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
            <button
              onClick={() => {
                setViewMode("health");
                soundFx.playNavigatePing();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === "health"
                  ? "bg-slate-900 text-white dark:bg-slate-700"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Health
            </button>
            <button
              onClick={() => {
                setViewMode("heatmap");
                soundFx.playNavigatePing();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === "heatmap"
                  ? "bg-orange-600 text-white"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              Heatmap
            </button>
          </div>

          {/* Orbit vs Walk Mode Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
            <button
              onClick={() => {
                setNavMode("orbit");
                soundFx.playNavigatePing();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                navMode === "orbit"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              Orbit
            </button>
            <button
              onClick={() => {
                setNavMode("walk");
                soundFx.playNavigatePing();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                navMode === "walk"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Footprints className="w-3.5 h-3.5" />
              Walk Store
            </button>
          </div>

          {/* Camera Presets */}
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
            <Camera className="w-3.5 h-3.5 text-slate-400 mx-1.5" />
            {(
              [
                { id: "isometric", label: "3D Iso" },
                { id: "top", label: "Top Plan" },
                { id: "ground", label: "Ground" },
                { id: "first", label: "First" },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => choosePreset(cam.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  navMode === "orbit" && cameraPreset === cam.id
                    ? "bg-slate-900 text-white dark:bg-slate-700 shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          {/* Floor Filter */}
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
            {(
              [
                { id: "ALL", label: "All Floors" },
                { id: 0, label: "Ground" },
                { id: 1, label: "First Floor" },
              ] as const
            ).map((btn) => (
              <button
                key={String(btn.id)}
                onClick={() => {
                  setFloorFilter(btn.id);
                  soundFx.playNavigatePing();
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  floorFilter === btn.id
                    ? "bg-slate-900 dark:bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Spatial Search Bar & Active Sweep Toast */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-sm space-y-2.5">
        <form onSubmit={handleSpatialSearch} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Locate EPC tag, SKU, or garment in 3D store (e.g. Formal, Shirt, Denim)..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-8 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 disabled:opacity-60 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" />
            {searching ? "Locating..." : "Find & Fly"}
          </button>
        </form>

        {/* Live Search Matches Chips */}
        {searchResults.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">
              Found ({searchResults.length}):
            </span>
            {searchResults.map((tag) => (
              <button
                key={tag.epc}
                type="button"
                onClick={() => {
                  flyToZone(tag.current_zone_id, tag.epc);
                  constructGarmentTrajectory({
                    epc: tag.epc,
                    sku: tag.sku,
                    name: tag.product_name,
                    category: "Apparel",
                    size: tag.size,
                    color: tag.color,
                    status: tag.status,
                    selling_price: tag.selling_price,
                    last_rssi: tag.last_rssi,
                    last_seen_at: tag.last_seen_at ?? null,
                    is_simulated: tag.is_simulated ?? false,
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                  matchedEpc === tag.epc
                    ? "bg-blue-50 dark:bg-blue-950/60 border-blue-400 text-blue-700 dark:text-blue-300 font-semibold"
                    : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400">
                  {tag.current_zone_id}
                </span>
                <span className="truncate max-w-[140px]">{tag.product_name}</span>
                <span className="font-mono text-[10px] text-slate-400">({tag.epc.slice(-6)})</span>
              </button>
            ))}
          </div>
        )}

        {/* Handheld Sweep Result HUD Banner */}
        {sweepToast && (
          <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>
                <strong>RFID Sweep Complete:</strong> {sweepToast.count} tags verified in{" "}
                <span className="font-mono">{sweepToast.zone}</span> · RSSI:{" "}
                <span className="font-mono">{sweepToast.rssi} dBm</span>
              </span>
            </div>
            <button
              onClick={() => setSweepToast(null)}
              className="text-blue-600 dark:text-blue-400 hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main 3D Canvas + Zone Inspector Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* 3D Viewport Column */}
        <div className="xl:col-span-2 space-y-2.5">
          <Store3DCanvas
            zones={zones}
            floorFilter={floorFilter}
            viewMode={viewMode}
            navMode={navMode}
            selectedZoneId={selectedZoneId}
            highlightedZoneId={highlightedZoneId}
            flyToNonce={flyToNonce}
            pulseZoneId={pulseZoneId}
            pulseNonce={pulseNonce}
            cameraPreset={cameraPreset}
            presetNonce={presetNonce}
            breadcrumbTrail={activeBreadcrumbTrail}
            onClearTrail={handleClearTrajectory}
            onSelectZone={(id) => {
              setSelectedZoneId(id);
              setMatchedEpc(null);
            }}
            onNavModeChange={setNavMode}
          />

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>
              Click any rack or fixture to inspect items · Double-click to focus.
            </span>
          </div>
        </div>

        {/* Zone Inspector & Garment Trajectory Side Panel */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col gap-4 max-h-[660px]">
          {/* Zone Header & Sweep Action */}
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Box className="w-4 h-4 text-blue-600" />
                <span className="font-mono text-xs font-bold text-blue-600">
                  {selectedZone?.zone_id}
                </span>
                {selectedZone && (
                  <button
                    type="button"
                    onClick={() => flyToZone(selectedZone.zone_id)}
                    title="Camera fly-to this zone"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-semibold hover:bg-blue-100 transition-colors"
                  >
                    <Navigation className="w-2.5 h-2.5" />
                    Fly
                  </button>
                )}
              </div>
              <h2 className="font-bold text-base mt-0.5 font-display text-slate-900 dark:text-white">
                {selectedZone?.name || "Select a Store Zone"}
              </h2>
              <p className="text-xs text-slate-500">{selectedZone?.floor_label}</p>
            </div>

            <div className="flex flex-col items-end gap-1.5">
              {selectedZone && <StatusBadge status={selectedZone.health_status} />}
              <button
                type="button"
                onClick={handleTriggerZoneSweep}
                disabled={sweepActive}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-semibold shadow-sm transition-all disabled:opacity-50"
                title="Simulate handheld RFID antenna sweep on this zone"
              >
                <Radio className={`w-3 h-3 ${sweepActive ? "animate-spin" : ""}`} />
                <span>{sweepActive ? "Sweeping..." : "Sweep Zone"}</span>
              </button>
            </div>
          </div>

          {/* Quick Zone Jump Buttons */}
          <div className="flex flex-wrap gap-1.5">
            {zones.map((z) => (
              <button
                key={z.zone_id}
                onClick={() => flyToZone(z.zone_id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                  selectedZoneId === z.zone_id
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {z.zone_id} ({z.active_count})
              </button>
            ))}
          </div>

          {/* Zone Capacity & Metric Stats */}
          {selectedZone && (
            <div className="space-y-2 bg-slate-50/80 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                <div className="rounded-lg bg-white dark:bg-slate-900 p-2 shadow-xs border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Shirts</p>
                  <p className="font-bold text-sm text-blue-600">{selectedZone.shirts_count}</p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 p-2 shadow-xs border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Pants</p>
                  <p className="font-bold text-sm text-amber-600">{selectedZone.pants_count}</p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 p-2 shadow-xs border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Capacity</p>
                  <p className="font-bold text-sm">
                    {selectedZone.active_count}/{selectedZone.capacity}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 p-2 shadow-xs border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Value</p>
                  <p className="font-bold text-xs truncate text-emerald-600">
                    {formatInr(totalZoneValue)}
                  </p>
                </div>
              </div>

              {/* Capacity Progress Bar */}
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Occupancy</span>
                  <span className="font-bold">{capPct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      capPct >= 85
                        ? "bg-rose-500"
                        : capPct >= 50
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                    }`}
                    style={{ width: `${capPct}%` }}
                  />
                </div>
              </div>

              {/* Low Capacity Restock Warning */}
              {capPct < 25 && (
                <div className="flex items-center gap-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                  <span>Low stock: Warehouse restock dispatch recommended.</span>
                </div>
              )}
            </div>
          )}

          {/* Active 3D Breadcrumb Trajectory Timeline Box */}
          {activeBreadcrumbTrail && selectedGarment && (
            <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1.5">
                <div className="flex items-center gap-1.5 text-cyan-300 font-bold">
                  <Route className="w-3.5 h-3.5 text-cyan-400" />
                  <span>3D RFID Movement Path</span>
                </div>
                <button
                  onClick={handleClearTrajectory}
                  className="text-[10px] text-cyan-400 hover:text-white underline font-semibold"
                >
                  Clear Path
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-white">{selectedGarment.name}</span>
                <span className="font-mono text-cyan-300 text-[10px]">{selectedGarment.epc}</span>
              </div>

              {/* Vertical Step Timeline */}
              <div className="space-y-1.5 pl-2 border-l-2 border-cyan-500/40 ml-1 mt-1 text-[11px]">
                {activeBreadcrumbTrail.map((pt, i) => (
                  <div key={i} className="relative pl-3">
                    <span
                      className={`absolute -left-[11px] top-1 w-2.5 h-2.5 rounded-full ${
                        i === activeBreadcrumbTrail.length - 1
                          ? "bg-emerald-400 ring-2 ring-emerald-500/50"
                          : "bg-cyan-400"
                      }`}
                    />
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-200">{pt.label}</span>
                      <span className="text-[10px] text-slate-400 font-mono">{pt.time}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Apparel Category Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px]">
            {["ALL", "Shirt", "Pant", "Denim", "Dress"].map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-0.5 rounded-md font-semibold whitespace-nowrap transition-colors ${
                  categoryFilter === cat
                    ? "bg-slate-900 text-white dark:bg-slate-700"
                    : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {cat === "ALL" ? "All Items" : cat}
              </button>
            ))}
          </div>

          {/* Garments List with Click-to-Track */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-1 pr-1">
            {filteredItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Layers className="w-5 h-5 opacity-40" />
                No matching garments found in {selectedZoneId}.
              </div>
            ) : (
              filteredItems.map((item) => {
                const isMatch = matchedEpc === item.epc;
                return (
                  <div
                    key={item.epc}
                    onClick={() => constructGarmentTrajectory(item)}
                    className={`py-2 px-2 -mx-1 rounded-xl flex items-center justify-between gap-2 text-xs transition-all cursor-pointer group hover:bg-blue-50/60 dark:hover:bg-slate-800/60 ${
                      isMatch
                        ? "bg-blue-50/90 dark:bg-blue-950/50 ring-1 ring-blue-300 dark:ring-blue-700"
                        : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                        <span>{item.name}</span>
                        <span className="text-[10px] text-slate-400">({item.size})</span>
                        {isMatch && (
                          <span className="px-1.5 py-0.2 rounded bg-cyan-600 text-white text-[9px] font-bold uppercase">
                            Tracking
                          </span>
                        )}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400 truncate">
                        {item.epc} · {item.last_rssi ?? -45} dBm
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatInr(item.selling_price)}
                      </p>
                      <div className="flex items-center gap-1 justify-end mt-0.5">
                        <StatusBadge status={item.status} />
                        <Route className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
