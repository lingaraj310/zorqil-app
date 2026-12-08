import React, { useEffect, useRef, useState } from "react";
import { Layers, Maximize2, Minimize2, Minus, Plus, RotateCcw, Route } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useTheme } from "../../context/ThemeContext";
import type { ZoneSummary } from "../../types/inventra";
import { soundFx } from "../../utils/soundFx";
import { Store2DMiniMap } from "./Store2DMiniMap";
import {
  buildApparelZone,
  buildDispatchZone,
  buildEntranceZone,
  buildFittingZone,
  buildPosZone,
  buildWarehouseZone,
  createMaterials,
} from "./retailFixtures";
import {
  createStoreTexturePack,
  createZoneLabelSprite,
  type StoreTexturePack,
} from "./retailTextures";
import { buildStoreArchitecture } from "./storeBuilder";
import {
  FLOOR_ELEVATION,
  getCameraPresetVectors,
  getEffectiveZoneY,
  type CameraPreset,
  type FloorFilter,
  type NavigationMode,
  type StoreViewMode,
} from "./storeLayout";

export type { CameraPreset, FloorFilter, NavigationMode, StoreViewMode };

export interface BreadcrumbPoint {
  zoneId: string;
  stepNumber: number;
  label: string;
  time: string;
  x: number;
  y: number;
  z: number;
}

interface Store3DCanvasProps {
  zones: ZoneSummary[];
  floorFilter: FloorFilter;
  viewMode: StoreViewMode;
  navMode: NavigationMode;
  selectedZoneId: string | null;
  highlightedZoneId: string | null;
  flyToNonce: number;
  pulseZoneId: string | null;
  pulseNonce: number;
  cameraPreset: CameraPreset;
  presetNonce: number;
  breadcrumbTrail?: BreadcrumbPoint[] | null;
  onClearTrail?: () => void;
  onSelectZone: (zoneId: string) => void;
  onNavModeChange?: (mode: NavigationMode) => void;
}

const HEALTH_COLOR: Record<string, number> = {
  HEALTHY: 0x10b981,
  LOW: 0xf59e0b,
  CRITICAL: 0xef4444,
  EMPTY: 0xef4444,
};

function heatmapColor(ratio: number): number {
  if (ratio >= 0.85) return 0xef4444;
  if (ratio >= 0.6) return 0xf59e0b;
  if (ratio >= 0.25) return 0x10b981;
  return 0x3b82f6;
}

export const Store3DCanvas: React.FC<Store3DCanvasProps> = ({
  zones,
  floorFilter,
  viewMode,
  navMode,
  selectedZoneId,
  highlightedZoneId,
  flyToNonce,
  pulseZoneId,
  pulseNonce,
  cameraPreset,
  presetNonce,
  breadcrumbTrail,
  onClearTrail,
  onSelectZone,
  onNavModeChange,
}) => {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectZone);
  onSelectRef.current = onSelectZone;
  const onNavModeRef = useRef(onNavModeChange);
  onNavModeRef.current = onNavModeChange;

  const navModeRef = useRef<NavigationMode>(navMode);
  navModeRef.current = navMode;

  const floorFilterRef = useRef<FloorFilter>(floorFilter);
  floorFilterRef.current = floorFilter;

  const zonesRef = useRef<ZoneSummary[]>(zones);
  zonesRef.current = zones;

  const [hoveredZone, setHoveredZone] = useState<ZoneSummary | null>(null);
  const [showWalls, setShowWalls] = useState(true);
  const [camPos, setCamPos] = useState({ x: 14.2, z: 16.8 });
  const [camLook, setCamLook] = useState({ x: 0, z: 0.4 });
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = () => {
    const el = containerRef.current?.parentElement;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      void document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    dynamicGroup: THREE.Group;
    clickableObjects: THREE.Object3D[];
    zonePads: Map<string, THREE.Mesh>;
    pulseRing: THREE.Mesh | null;
    rfidWaveRing: THREE.Mesh | null;
    rfidWaveStart: number;
    trailPhoton: THREE.Mesh | null;
    trailCurve: THREE.CatmullRomCurve3 | null;
    trailProgress: number;
    flyAnim: {
      active: boolean;
      targetPos: THREE.Vector3;
      targetLook: THREE.Vector3;
    };
    textures: StoreTexturePack;
    hoveredId: string | null;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 560;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(theme === "dark" ? 0x0b1120 : 0xf2f4f7);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
    camera.position.set(14.2, 13.4, 16.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 0.35;
    controls.maxDistance = 38;
    controls.target.set(0, 1.1, 0.4);

    // Architectural studio lighting (hemisphere + crisp soft-shadow key light + warm showroom accents)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.92));

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.12);
    sunLight.position.set(13, 22, 14);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 55;
    sunLight.shadow.camera.left = -12;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 12;
    sunLight.shadow.camera.bottom = -12;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const rimFill = new THREE.DirectionalLight(0x93c5fd, 0.32);
    rimFill.position.set(-14, 10, -10);
    scene.add(rimFill);

    const boutiqueWarm = new THREE.PointLight(0xfef3c7, 0.65, 16);
    boutiqueWarm.position.set(0, 3.6, 5.2);
    scene.add(boutiqueWarm);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const textures = createStoreTexturePack();

    const state = {
      scene,
      camera,
      controls,
      dynamicGroup,
      clickableObjects: [] as THREE.Object3D[],
      zonePads: new Map<string, THREE.Mesh>(),
      pulseRing: null as THREE.Mesh | null,
      rfidWaveRing: null as THREE.Mesh | null,
      rfidWaveStart: 0,
      trailPhoton: null as THREE.Mesh | null,
      trailCurve: null as THREE.CatmullRomCurve3 | null,
      trailProgress: 0,
      flyAnim: {
        active: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
      },
      textures,
      hoveredId: null as string | null,
    };
    sceneRefs.current = state;

    const handleControlsStart = () => {
      state.flyAnim.active = false;
    };
    controls.addEventListener("start", handleControlsStart);

    const keysDown = new Set<string>();
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "Escape" && navModeRef.current === "walk") {
        onNavModeRef.current?.("orbit");
        return;
      }
      keysDown.add(e.code);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(state.clickableObjects, false);
      const hitZoneId = (hits[0]?.object.userData?.zoneId as string | undefined) || null;
      if (hitZoneId !== state.hoveredId) {
        if (state.hoveredId) {
          const prevPad = state.zonePads.get(state.hoveredId);
          if (prevPad && prevPad.material instanceof THREE.MeshStandardMaterial) {
            prevPad.material.emissive.setHex(0x000000);
          }
        }
        state.hoveredId = hitZoneId;
        if (hitZoneId) {
          const nextPad = state.zonePads.get(hitZoneId);
          if (nextPad && nextPad.material instanceof THREE.MeshStandardMaterial) {
            nextPad.material.emissive.setHex(0x2563eb);
            nextPad.material.emissiveIntensity = 0.26;
          }
          renderer.domElement.style.cursor = "pointer";
          setHoveredZone(zonesRef.current.find((z) => z.zone_id === hitZoneId) || null);
        } else {
          renderer.domElement.style.cursor = "grab";
          setHoveredZone(null);
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(state.clickableObjects, false);
      if (hits.length > 0 && hits[0].object.userData?.zoneId) {
        soundFx.playRfidChirp(-42);
        onSelectRef.current(hits[0].object.userData.zoneId as string);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    let animId = 0;
    let frameCount = 0;
    const clock = new THREE.Clock();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    const moveVec = new THREE.Vector3();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      frameCount++;

      if (frameCount % 6 === 0) {
        setCamPos({ x: camera.position.x, z: camera.position.z });
        setCamLook({ x: controls.target.x, z: controls.target.z });
      }

      if (state.trailPhoton && state.trailCurve) {
        state.trailProgress = (state.trailProgress + dt * 0.35) % 1.0;
        const pt = state.trailCurve.getPoint(state.trailProgress);
        state.trailPhoton.position.copy(pt);
      }

      if (state.pulseRing) {
        const s = 1 + 0.08 * Math.sin(elapsed * 4);
        state.pulseRing.scale.set(s, s, 1);
      }

      if (state.rfidWaveRing && state.rfidWaveStart > 0) {
        const age = performance.now() - state.rfidWaveStart;
        if (age > 2200) {
          state.rfidWaveRing.visible = false;
          state.rfidWaveStart = 0;
        } else {
          state.rfidWaveRing.visible = true;
          const p = (age % 1100) / 1100;
          const s = 0.7 + p * 0.9;
          state.rfidWaveRing.scale.set(s, s, 1);
          if (state.rfidWaveRing.material instanceof THREE.MeshBasicMaterial) {
            state.rfidWaveRing.material.opacity = 0.9 * (1 - p);
          }
        }
      }

      if (state.flyAnim.active) {
        camera.position.lerp(state.flyAnim.targetPos, 0.09);
        controls.target.lerp(state.flyAnim.targetLook, 0.09);
        if (
          camera.position.distanceTo(state.flyAnim.targetPos) < 0.06 &&
          controls.target.distanceTo(state.flyAnim.targetLook) < 0.06
        ) {
          state.flyAnim.active = false;
        }
      }

      if (navModeRef.current === "walk" && keysDown.size > 0) {
        camera.getWorldDirection(forward);
        forward.y = 0;
        if (forward.lengthSq() > 0.0001) forward.normalize();
        right.crossVectors(forward, camera.up).normalize();
        moveVec.set(0, 0, 0);

        if (keysDown.has("KeyW") || keysDown.has("ArrowUp")) moveVec.add(forward);
        if (keysDown.has("KeyS") || keysDown.has("ArrowDown")) moveVec.sub(forward);
        if (keysDown.has("KeyD") || keysDown.has("ArrowRight")) moveVec.add(right);
        if (keysDown.has("KeyA") || keysDown.has("ArrowLeft")) moveVec.sub(right);

        if (moveVec.lengthSq() > 0) {
          moveVec.normalize().multiplyScalar(5.2 * dt);
          const nx = THREE.MathUtils.clamp(camera.position.x + moveVec.x, -7.6, 7.6);
          const nz = THREE.MathUtils.clamp(camera.position.z + moveVec.z, -7.2, 8.8);
          const dx = nx - camera.position.x;
          const dz = nz - camera.position.z;
          camera.position.x = nx;
          camera.position.z = nz;
          controls.target.x += dx;
          controls.target.z += dz;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      controls.removeEventListener("start", handleControlsStart);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      textures.dispose();
      controls.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, []);

  // Update background smoothly on theme toggle
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.scene.background = new THREE.Color(theme === "dark" ? 0x0b1120 : 0xf2f4f7);
  }, [theme]);

  // Switch Orbit <-> Eye-level Walk Mode cleanly (supports ground-shifted L1)
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.flyAnim.active = false;
    if (navMode === "walk") {
      const eyeY = floorFilter === 1 ? 1.65 : 1.68;
      refs.controls.minDistance = 0.15;
      refs.controls.maxDistance = 1.5;
      refs.camera.position.set(0, eyeY, floorFilter === 1 ? 4.0 : 8.1);
      refs.controls.target.set(0, eyeY - 0.04, floorFilter === 1 ? 3.2 : 7.3);
    } else {
      refs.controls.minDistance = 4;
      refs.controls.maxDistance = 38;
      const { pos, look } = getCameraPresetVectors(cameraPreset, floorFilter);
      refs.flyAnim.targetPos.set(...pos);
      refs.flyAnim.targetLook.set(...look);
      refs.flyAnim.active = true;
    }
    refs.controls.update();
  }, [navMode, floorFilter]);

  // Smooth Camera Presets (only in Orbit mode)
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs || navModeRef.current === "walk") return;
    const { pos, look } = getCameraPresetVectors(cameraPreset, floorFilterRef.current);
    refs.flyAnim.targetPos.set(...pos);
    refs.flyAnim.targetLook.set(...look);
    refs.flyAnim.active = true;
  }, [cameraPreset, presetNonce]);

  // Smooth Spatial Search / Zone Fly-To
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs || flyToNonce === 0) return;
    const zoneId = highlightedZoneId || selectedZoneId;
    const zone = zonesRef.current.find((z) => z.zone_id === zoneId);
    if (!zone) return;

    const effectiveY = getEffectiveZoneY(zone, floorFilter);
    if (navModeRef.current === "walk") {
      const eyeY = effectiveY + 1.65;
      const startZ = Math.min(8.5, zone.pos_z + zone.depth / 2 + 1.8);
      refs.flyAnim.targetPos.set(zone.pos_x, eyeY, startZ);
      refs.flyAnim.targetLook.set(zone.pos_x, eyeY - 0.15, zone.pos_z);
    } else {
      refs.flyAnim.targetPos.set(zone.pos_x + 4.8, effectiveY + 4.6, zone.pos_z + 5.8);
      refs.flyAnim.targetLook.set(zone.pos_x, effectiveY + 0.9, zone.pos_z);
    }
    refs.flyAnim.active = true;
  }, [flyToNonce, highlightedZoneId, selectedZoneId, floorFilter]);

  // Trigger Live WebSocket RFID Pulse Wave
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs || pulseNonce === 0 || !pulseZoneId) return;
    const zone = zonesRef.current.find((z) => z.zone_id === pulseZoneId);
    if (!zone || !refs.rfidWaveRing) return;
    const yBase = getEffectiveZoneY(zone, floorFilterRef.current);
    refs.rfidWaveRing.position.set(zone.pos_x, yBase + 0.22, zone.pos_z);
    refs.rfidWaveStart = performance.now();
  }, [pulseNonce, pulseZoneId]);

  // Build Architectural Shell + Realistic Retail Fixtures + Instanced Apparel
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    const { dynamicGroup, textures } = refs;
    while (dynamicGroup.children.length > 0) {
      dynamicGroup.remove(dynamicGroup.children[0]);
    }
    refs.clickableObjects = [];
    refs.zonePads.clear();
    refs.pulseRing = null;

    const rfidWaveRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.38, 40),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    rfidWaveRing.rotation.x = -Math.PI / 2;
    rfidWaveRing.visible = false;
    dynamicGroup.add(rfidWaveRing);
    refs.rfidWaveRing = rfidWaveRing;

    buildStoreArchitecture(dynamicGroup, floorFilter, showWalls, textures);

    const mats = createMaterials();
    const visibleZones = zones.filter(
      (z) => floorFilter === "ALL" || z.floor_number === floorFilter
    );

    const fixtureCtx = {
      group: dynamicGroup,
      clickableObjects: refs.clickableObjects,
      textures,
    };

    visibleZones.forEach((zone) => {
      const yBase = getEffectiveZoneY(zone, floorFilter);
      const utilRatio = zone.active_count / Math.max(1, zone.capacity);
      const statusColor =
        viewMode === "heatmap"
          ? heatmapColor(utilRatio)
          : HEALTH_COLOR[zone.health_status] ?? 0x10b981;
      const isSelected = selectedZoneId === zone.zone_id;

      // Subtle architectural zone footprint border + tinted interactive pad
      const padColor = viewMode === "heatmap" ? statusColor : new THREE.Color(zone.color_hex || "#2563eb");
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(zone.width, 0.035, zone.depth),
        new THREE.MeshStandardMaterial({
          color: isSelected && viewMode === "health" ? 0x2563eb : padColor,
          transparent: true,
          opacity: isSelected ? 0.42 : viewMode === "heatmap" ? 0.36 : 0.14,
          roughness: 0.6,
        })
      );
      pad.position.set(zone.pos_x, yBase + 0.018, zone.pos_z);
      pad.userData = { zoneId: zone.zone_id };
      pad.receiveShadow = true;
      dynamicGroup.add(pad);
      refs.clickableObjects.push(pad);
      refs.zonePads.set(zone.zone_id, pad);

      const perimeter = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(zone.width + 0.04, 0.04, zone.depth + 0.04)),
        new THREE.LineBasicMaterial({
          color: statusColor,
          transparent: true,
          opacity: isSelected ? 0.95 : 0.55,
        })
      );
      perimeter.position.copy(pad.position);
      dynamicGroup.add(perimeter);

      if (viewMode === "heatmap") {
        const colH = Math.max(0.25, Math.min(2.4, utilRatio * 2.3));
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, colH, 16),
          new THREE.MeshStandardMaterial({
            color: statusColor,
            emissive: statusColor,
            emissiveIntensity: 0.35,
            transparent: true,
            opacity: 0.85,
          })
        );
        col.position.set(
          zone.pos_x + zone.width * 0.4,
          yBase + 0.04 + colH / 2,
          zone.pos_z - zone.depth * 0.36
        );
        dynamicGroup.add(col);
      }

      if (isSelected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(
            Math.min(zone.width, zone.depth) * 0.34,
            Math.min(zone.width, zone.depth) * 0.42,
            36
          ),
          new THREE.MeshBasicMaterial({
            color: 0x2563eb,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(zone.pos_x, yBase + 0.045, zone.pos_z);
        dynamicGroup.add(ring);
        refs.pulseRing = ring;
      }

      if (zone.zone_type === "apparel") {
        buildApparelZone(fixtureCtx, zone, yBase, mats);
      } else if (zone.zone_type === "warehouse") {
        buildWarehouseZone(fixtureCtx, zone, yBase, mats);
      } else if (zone.zone_type === "pos") {
        buildPosZone(fixtureCtx, zone, yBase, mats);
      } else if (zone.zone_type === "fitting") {
        buildFittingZone(fixtureCtx, zone, yBase, mats);
      } else if (zone.zone_type === "dispatch") {
        buildDispatchZone(fixtureCtx, zone, yBase, mats);
      } else {
        buildEntranceZone(fixtureCtx, zone, yBase, mats);
      }

      const labelText =
        viewMode === "heatmap"
          ? `${zone.zone_id} · ${Math.round(utilRatio * 100)}%`
          : `${zone.zone_id} · ${zone.active_count}`;
      const label = createZoneLabelSprite(labelText, isSelected);
      label.position.set(zone.pos_x, yBase + 2.35, zone.pos_z);
      dynamicGroup.add(label);
    });

    // 3D Breadcrumb Trajectory Path
    if (breadcrumbTrail && breadcrumbTrail.length >= 2) {
      const curvePoints = breadcrumbTrail.map((p) => new THREE.Vector3(p.x, p.y + 0.35, p.z));
      const curve = new THREE.CatmullRomCurve3(curvePoints, false, "centripetal");
      const tubeGeo = new THREE.TubeGeometry(curve, 50, 0.042, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.85,
      });
      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      dynamicGroup.add(tubeMesh);

      // Add waypoints
      curvePoints.forEach((pt, idx) => {
        const isEnd = idx === curvePoints.length - 1;
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 16, 16),
          new THREE.MeshStandardMaterial({
            color: isEnd ? 0x10b981 : 0x06b6d4,
            emissive: isEnd ? 0x10b981 : 0x06b6d4,
            emissiveIntensity: 0.7,
          })
        );
        sphere.position.copy(pt);
        dynamicGroup.add(sphere);

        const beaconRing = new THREE.Mesh(
          new THREE.RingGeometry(0.24, 0.34, 28),
          new THREE.MeshBasicMaterial({
            color: isEnd ? 0x10b981 : 0x06b6d4,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.75,
          })
        );
        beaconRing.rotation.x = -Math.PI / 2;
        beaconRing.position.set(pt.x, pt.y - 0.32, pt.z);
        dynamicGroup.add(beaconRing);
      });

      // Animated traveling photon particle
      const photon = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      dynamicGroup.add(photon);
      refs.trailPhoton = photon;
      refs.trailCurve = curve;
      refs.trailProgress = 0;
    } else {
      refs.trailPhoton = null;
      refs.trailCurve = null;
    }
  }, [zones, floorFilter, viewMode, selectedZoneId, showWalls, breadcrumbTrail]);

  const handleZoom = (factor: number) => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.flyAnim.active = false;
    const offset = refs.camera.position.clone().sub(refs.controls.target);
    const nextDist = THREE.MathUtils.clamp(offset.length() * factor, 4, 36);
    offset.setLength(nextDist);
    refs.camera.position.copy(refs.controls.target.clone().add(offset));
    refs.controls.update();
  };

  const handleResetView = () => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const { pos, look } = getCameraPresetVectors("isometric", floorFilter);
    refs.flyAnim.targetPos.set(...pos);
    refs.flyAnim.targetLook.set(...look);
    refs.flyAnim.active = true;
  };

  return (
    <div className={`relative ${isFullscreen ? "fixed inset-0 z-50 bg-slate-950 p-4" : ""}`}>
      <div
        ref={containerRef}
        className={`w-full ${
          isFullscreen ? "h-full" : "h-[500px] lg:h-[580px]"
        } rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 cursor-grab active:cursor-grabbing`}
      />

      {/* 2D Architectural Radar Mini-Map */}
      <Store2DMiniMap
        zones={zones}
        floorFilter={floorFilter}
        selectedZoneId={selectedZoneId}
        cameraPos={camPos}
        cameraLook={camLook}
        onSelectZone={(id) => {
          soundFx.playRfidChirp(-42);
          onSelectZone(id);
        }}
      />

      {/* Breadcrumb Trajectory Active Pill */}
      {breadcrumbTrail && breadcrumbTrail.length >= 2 && (
        <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-blue-500/40 text-blue-200 text-xs font-semibold">
          <Route className="w-3.5 h-3.5 text-cyan-400" />
          <span>3D RFID Trajectory Active ({breadcrumbTrail.length} Waypoints)</span>
          {onClearTrail && (
            <button
              type="button"
              onClick={onClearTrail}
              className="ml-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold uppercase transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Hover Zone Floating HUD (positioned next to mini-map) */}
      {hoveredZone && (
        <div className="pointer-events-none absolute bottom-14 left-3.5 z-20 rounded-xl bg-slate-900/90 text-white px-3.5 py-2.5 shadow-lg backdrop-blur-sm border border-white/10 text-xs space-y-1 max-w-[240px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-bold text-blue-300">{hoveredZone.zone_id}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 font-semibold">
              {Math.round((hoveredZone.active_count / Math.max(1, hoveredZone.capacity)) * 100)}% cap
            </span>
          </div>
          <p className="font-semibold text-white truncate">{hoveredZone.name}</p>
          <p className="text-[11px] text-slate-300 tabular-nums">
            Active: {hoveredZone.active_count}/{hoveredZone.capacity} · Shirts {hoveredZone.shirts_count} · Pants {hoveredZone.pants_count}
          </p>
        </div>
      )}

      {/* Floating Bottom-Right Architectural Viewport Controls */}
      <div className="absolute bottom-3.5 right-3.5 z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? "Exit Fullscreen" : "Fullscreen View"}
          className="w-9 h-9 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-md backdrop-blur-sm flex items-center justify-center transition-colors"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setShowWalls((w) => !w)}
          title={showWalls ? "Hide cutaway walls" : "Show cutaway walls"}
          aria-label={showWalls ? "Hide cutaway walls" : "Show cutaway walls"}
          className={`w-9 h-9 rounded-xl border shadow-md backdrop-blur-sm flex items-center justify-center transition-colors ${
            showWalls
              ? "bg-white/95 dark:bg-slate-900/95 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              : "bg-blue-600 border-blue-500 text-white"
          }`}
        >
          <Layers className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title="Reset camera angle"
          aria-label="Reset camera angle"
          className="w-9 h-9 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-md backdrop-blur-sm flex items-center justify-center transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <div className="flex flex-col rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-md backdrop-blur-sm overflow-hidden">
          <button
            type="button"
            onClick={() => handleZoom(0.82)}
            title="Zoom in"
            aria-label="Zoom in"
            className="w-9 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200/70 dark:border-slate-800"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.22)}
            title="Zoom out"
            aria-label="Zoom out"
            className="w-9 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Walk Mode Controls HUD */}
      {navMode === "walk" && (
        <div className="absolute bottom-3.5 left-3.5 rounded-xl bg-slate-900/90 text-white px-3.5 py-2 shadow-lg backdrop-blur-sm border border-white/10 text-[11px] flex items-center gap-3">
          <span>
            <strong className="text-blue-300">Walk Mode:</strong> WASD / Arrow Keys to walk · Drag to look · Click rack to inspect ·{" "}
            <kbd className="px-1 py-0.5 rounded bg-white/15 font-mono text-[10px]">Esc</kbd> for Orbit
          </span>
        </div>
      )}
    </div>
  );
};
