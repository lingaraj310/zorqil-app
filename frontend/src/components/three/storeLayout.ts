import type { ZoneSummary } from "../../types/inventra";

export type FloorFilter = "ALL" | 0 | 1;
export type CameraPreset = "isometric" | "top" | "ground" | "first";
export type NavigationMode = "orbit" | "walk";
export type StoreViewMode = "health" | "heatmap";

export const FLOOR_ELEVATION = 4.2;

export const GROUND_SHELL = {
  cx: 0,
  cz: 0.4,
  width: 16.8,
  depth: 16.8,
  slabThickness: 0.24,
  wallHeight: 2.55,
  wallThickness: 0.2,
  backroomDividerZ: -3.15,
};

export const FIRST_SHELL = {
  cx: 0.2,
  cz: 0.6,
  width: 13.8,
  depth: 8.2,
  slabThickness: 0.22,
  wallHeight: 2.35,
  railHeight: 0.92,
};

/** Mezzanine support columns positioned outside rack and staircase aisles. */
export const MEZZANINE_PILLARS: Array<[number, number]> = [
  [-6.45, -3.15],
  [6.85, -3.15],
  [-6.45, 4.35],
  [6.85, 4.35],
];

/**
 * Returns the vertical Y coordinate for a zone.
 * Isolated single-floor views shift Level 1 down to y = 0 so orbit/top framing feels grounded.
 */
export function getEffectiveZoneY(zone: ZoneSummary, floorFilter: FloorFilter): number {
  if (floorFilter === 1 && zone.floor_number === 1) {
    return 0;
  }
  if (floorFilter === 0 && zone.floor_number === 0) {
    return 0;
  }
  return zone.pos_y;
}

export function getCameraPresetVectors(
  preset: CameraPreset,
  floorFilter: FloorFilter
): { pos: [number, number, number]; look: [number, number, number] } {
  const firstY = floorFilter === 1 ? 0 : FLOOR_ELEVATION;
  switch (preset) {
    case "top":
      return {
        pos: [0, 23.5, 0.05],
        look: [0, floorFilter === 1 ? 0 : 0.4, 0.4],
      };
    case "ground":
      return {
        pos: [10.8, 7.6, 13.2],
        look: [0, 0.8, 0.8],
      };
    case "first":
      return {
        pos: [11.2, firstY + 6.8, 10.6],
        look: [0.2, firstY + 0.8, 0.6],
      };
    case "isometric":
    default:
      return floorFilter === 1
        ? { pos: [12.5, 10.2, 13.5], look: [0.2, 0.9, 0.6] }
        : { pos: [14.2, 13.4, 16.8], look: [0, 1.1, 0.4] };
  }
}

