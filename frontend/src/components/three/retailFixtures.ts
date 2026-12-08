import * as THREE from "three";
import type { ZoneSummary } from "../../types/inventra";
import type { StoreTexturePack } from "./retailTextures";

export interface FixtureBuildContext {
  group: THREE.Group;
  clickableObjects: THREE.Object3D[];
  textures: StoreTexturePack;
}

const APPAREL_PALETTES: Record<string, number[]> = {
  "G1-SHIRTS": [0x2563eb, 0x60a5fa, 0xf8fafc, 0x1e3a8a, 0x94a3b8],
  "G2-PANTS": [0x1e293b, 0x334155, 0x0e7490, 0x475569, 0x78716c],
  "F1-DRESSES": [0x0f766e, 0x9d174d, 0xd97706, 0x4338ca, 0xf5f5f4],
};

/** Sculpted shirt/dress hanger silhouette via ExtrudeGeometry (shoulders + sleeves + hem). */
function createGarmentGeometry(isDress = false): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const hemW = isDress ? 0.22 : 0.16;
  const height = isDress ? 0.88 : 0.72;

  s.moveTo(-hemW, -height);
  s.lineTo(hemW, -height);
  s.lineTo(0.15, -0.22);
  s.lineTo(0.24, -0.26); // right sleeve cuff
  s.lineTo(0.26, -0.08); // right sleeve top
  s.lineTo(0.16, 0.04); // right shoulder
  s.lineTo(0.055, 0.06); // right collar
  s.quadraticCurveTo(0, -0.02, -0.055, 0.06); // neckline
  s.lineTo(-0.16, 0.04); // left shoulder
  s.lineTo(-0.26, -0.08); // left sleeve top
  s.lineTo(-0.24, -0.26); // left sleeve cuff
  s.lineTo(-0.15, -0.22);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.center();
  // Rotate so garment breadth runs along Z (hanging perpendicular to X rail)
  geo.rotateY(Math.PI / 2);
  return geo;
}

const shirtGeo = createGarmentGeometry(false);
const dressGeo = createGarmentGeometry(true);
const hangerHookGeo = new THREE.TorusGeometry(0.032, 0.007, 6, 12, Math.PI * 1.25);
const foldedClothGeo = new THREE.BoxGeometry(0.32, 0.055, 0.24);
const cartonGeo = new THREE.BoxGeometry(0.54, 0.44, 0.5);

export function createMaterials() {
  return {
    matteSteel: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.38,
      metalness: 0.65,
    }),
    brushedChrome: new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.22,
      metalness: 0.88,
    }),
    warmOak: new THREE.MeshStandardMaterial({
      color: 0xd6b084,
      roughness: 0.62,
      metalness: 0.04,
    }),
    lightOak: new THREE.MeshStandardMaterial({
      color: 0xe6cfa8,
      roughness: 0.58,
      metalness: 0.02,
    }),
    plasterWhite: new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.82,
      metalness: 0.0,
    }),
    kraftCarton: new THREE.MeshStandardMaterial({
      color: 0xc58d52,
      roughness: 0.78,
      metalness: 0.02,
    }),
    mirrorSurface: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.06,
      metalness: 0.94,
    }),
  };
}

/** Mannequin + illuminated lightbox editorial display + RFID entrance gates. */
export function buildEntranceZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects, textures } = ctx;

  // Dual boutique entrance pedestals + tailored mannequins
  [-1.95, 1.95].forEach((ox, idx) => {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.26, 0.88), mats.plasterWhite);
    ped.position.set(zone.pos_x + ox, yBase + 0.13, zone.pos_z + 0.65);
    ped.castShadow = true;
    ped.receiveShadow = true;
    ped.userData = { zoneId: zone.zone_id };
    group.add(ped);
    clickableObjects.push(ped);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.72, 12),
      mats.brushedChrome
    );
    pole.position.set(zone.pos_x + ox, yBase + 0.62, zone.pos_z + 0.65);
    group.add(pole);

    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.15, 0.72, 16),
      new THREE.MeshStandardMaterial({
        color: idx === 0 ? 0x1e293b : 0x0f766e,
        roughness: 0.6,
      })
    );
    torso.position.set(zone.pos_x + ox, yBase + 1.24, zone.pos_z + 0.65);
    torso.castShadow = true;
    torso.userData = { zoneId: zone.zone_id };
    group.add(torso);
    clickableObjects.push(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 16), mats.lightOak);
    head.position.set(zone.pos_x + ox, yBase + 1.72, zone.pos_z + 0.65);
    group.add(head);
  });

  // Backlit vertical campaign lightbox frame (inspired by flagship floorplan)
  const lightboxFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.05, 1.15), mats.plasterWhite);
  lightboxFrame.position.set(zone.pos_x - 2.65, yBase + 1.03, zone.pos_z - 0.55);
  lightboxFrame.castShadow = true;
  lightboxFrame.userData = { zoneId: zone.zone_id };
  group.add(lightboxFrame);
  clickableObjects.push(lightboxFrame);

  const poster = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 1.88),
    new THREE.MeshStandardMaterial({
      map: textures.editorialPosterTex,
      emissive: 0xffffff,
      emissiveMap: textures.editorialPosterTex,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    })
  );
  poster.rotation.y = Math.PI / 2;
  poster.position.set(zone.pos_x - 2.58, yBase + 1.04, zone.pos_z - 0.55);
  group.add(poster);

  // Sleek acrylic/aluminum UHF RFID anti-theft security pedestals at doorway
  [-1.15, 1.15].forEach((gx) => {
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.52, 0.44), mats.brushedChrome);
    gate.position.set(zone.pos_x + gx, yBase + 0.76, zone.pos_z + 1.15);
    gate.castShadow = true;
    gate.userData = { zoneId: zone.zone_id };
    group.add(gate);
    clickableObjects.push(gate);

    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 1.32, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.55,
      })
    );
    strip.position.set(zone.pos_x + gx, yBase + 0.78, zone.pos_z + 1.15);
    group.add(strip);
  });
}

/** Boutique steel + oak apparel gondolas, folded stack tables & instanced sculpted garments. */
export function buildApparelZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects } = ctx;
  const palette = APPAREL_PALETTES[zone.zone_id] || APPAREL_PALETTES["G1-SHIRTS"];
  const isDressZone = zone.zone_id === "F1-DRESSES";

  const rackCount = Math.min(3, Math.max(2, Math.ceil(zone.active_count / 24)));
  const rackW = zone.width * 0.66;
  const piecesPerRail = 9;

  // Prepare InstancedMesh capacities for this zone
  const maxGarments = rackCount * piecesPerRail;
  const garmentMesh = new THREE.InstancedMesh(
    isDressZone ? dressGeo : shirtGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.04 }),
    maxGarments
  );
  garmentMesh.castShadow = true;
  garmentMesh.receiveShadow = true;
  garmentMesh.userData = { zoneId: zone.zone_id };

  const hookMesh = new THREE.InstancedMesh(hangerHookGeo, mats.brushedChrome, maxGarments);

  const foldedStacksPerTable = 8; // 2 stacks * 4 layers high
  const foldedMesh = new THREE.InstancedMesh(
    foldedClothGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.72 }),
    foldedStacksPerTable * 2
  );
  foldedMesh.castShadow = true;
  foldedMesh.userData = { zoneId: zone.zone_id };

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let gIdx = 0;

  for (let i = 0; i < rackCount; i++) {
    const offsetZ = (i - (rackCount - 1) / 2) * (zone.depth / Math.max(2, rackCount)) * 0.62;
    const rz = zone.pos_z + offsetZ;

    // Matte black rectangular steel frame + oak top shelf
    const topShelf = new THREE.Mesh(
      new THREE.BoxGeometry(rackW + 0.14, 0.06, 0.56),
      mats.warmOak
    );
    topShelf.position.set(zone.pos_x, yBase + 1.56, rz);
    topShelf.castShadow = true;
    topShelf.receiveShadow = true;
    topShelf.userData = { zoneId: zone.zone_id };
    group.add(topShelf);
    clickableObjects.push(topShelf);

    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, rackW - 0.06, 10),
      mats.brushedChrome
    );
    rail.rotation.z = Math.PI / 2;
    rail.position.set(zone.pos_x, yBase + 1.44, rz);
    group.add(rail);

    // Side upright steel ladder frames + base plinth
    [-rackW / 2, rackW / 2].forEach((lx) => {
      [-0.22, 0.22].forEach((lz) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.54, 0.045), mats.matteSteel);
        leg.position.set(zone.pos_x + lx, yBase + 0.77, rz + lz);
        leg.castShadow = true;
        group.add(leg);
      });
    });

    const baseDeck = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.08, 0.5), mats.lightOak);
    baseDeck.position.set(zone.pos_x, yBase + 0.06, rz);
    baseDeck.receiveShadow = true;
    group.add(baseDeck);

    // Populate sculpted hanging garments along rail
    for (let g = 0; g < piecesPerRail; g++) {
      const gx = zone.pos_x + ((g - (piecesPerRail - 1) / 2) / piecesPerRail) * (rackW * 0.86);
      const yHang = yBase + (isDressZone ? 0.92 : 1.01);
      dummy.position.set(gx, yHang, rz);
      dummy.rotation.set(0, ((g % 3) - 1) * 0.04, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      garmentMesh.setMatrixAt(gIdx, dummy.matrix);

      color.setHex(palette[(i * 2 + g) % palette.length]);
      garmentMesh.setColorAt(gIdx, color);

      // Matching hanger hook
      dummy.position.set(gx, yBase + 1.465, rz);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      hookMesh.setMatrixAt(gIdx, dummy.matrix);

      gIdx++;
    }
  }

  garmentMesh.instanceMatrix.needsUpdate = true;
  if (garmentMesh.instanceColor) garmentMesh.instanceColor.needsUpdate = true;
  hookMesh.instanceMatrix.needsUpdate = true;
  group.add(garmentMesh);
  group.add(hookMesh);
  clickableObjects.push(garmentMesh);

  // Foreground folded-apparel oak display table (as seen in Photo 1 & 2)
  const tableZ = zone.pos_z + zone.depth * 0.34;
  const tableX = zone.pos_x;
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 0.78), mats.warmOak);
  tableTop.position.set(tableX, yBase + 0.74, tableZ);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  tableTop.userData = { zoneId: zone.zone_id };
  group.add(tableTop);
  clickableObjects.push(tableTop);

  [-0.68, 0.68].forEach((lx) => {
    [-0.32, 0.32].forEach((lz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, 0.04), mats.matteSteel);
      leg.position.set(tableX + lx, yBase + 0.36, tableZ + lz);
      group.add(leg);
    });
  });

  // Folded garment stacks on the display table
  let fIdx = 0;
  [-0.45, 0, 0.45].slice(0, 2).forEach((sx, sCol) => {
    [-0.14, 0.14].forEach((sz, sRow) => {
      for (let h = 0; h < 4; h++) {
        dummy.position.set(tableX + sx, yBase + 0.805 + h * 0.058, tableZ + sz);
        dummy.rotation.set(0, (h % 2 === 0 ? 0.04 : -0.04), 0);
        dummy.updateMatrix();
        foldedMesh.setMatrixAt(fIdx, dummy.matrix);
        color.setHex(palette[(sCol + sRow + h) % palette.length]);
        foldedMesh.setColorAt(fIdx, color);
        fIdx++;
      }
    });
  });
  foldedMesh.instanceMatrix.needsUpdate = true;
  if (foldedMesh.instanceColor) foldedMesh.instanceColor.needsUpdate = true;
  group.add(foldedMesh);
  clickableObjects.push(foldedMesh);
}

/** Heavy-duty industrial slotted shelving + instanced kraft cartons in Backroom Warehouse. */
export function buildWarehouseZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects } = ctx;
  const rackW = zone.width * 0.84;
  const rowOffsets = [-zone.depth * 0.24, zone.depth * 0.24];
  const shelfHeights = [0.22, 0.96, 1.7];
  const bays = 4;

  const totalCartons = rowOffsets.length * 2 * bays * 2;
  const cartonMesh = new THREE.InstancedMesh(cartonGeo, mats.kraftCarton, totalCartons);
  cartonMesh.castShadow = true;
  cartonMesh.receiveShadow = true;
  cartonMesh.userData = { zoneId: zone.zone_id };

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const boxTones = [0xc58d52, 0xb87d43, 0xd4a068, 0xa8713c];
  let cIdx = 0;

  rowOffsets.forEach((rzOff, rowIdx) => {
    const rz = zone.pos_z + rzOff;

    // Uprights
    for (let u = 0; u <= bays; u++) {
      const ux = zone.pos_x - rackW / 2 + (u / bays) * rackW;
      [-0.28, 0.28].forEach((uz) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.15, 0.06), mats.matteSteel);
        post.position.set(ux, yBase + 1.075, rz + uz);
        post.castShadow = true;
        group.add(post);
      });
    }

    // Oak/steel shelf decks + safety orange beams
    shelfHeights.forEach((sy) => {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.05, 0.62), mats.lightOak);
      deck.position.set(zone.pos_x, yBase + sy, rz);
      deck.receiveShadow = true;
      deck.userData = { zoneId: zone.zone_id };
      group.add(deck);
      clickableObjects.push(deck);
    });

    // Populate instanced cartons across lower 2 decks
    shelfHeights.slice(0, 2).forEach((sy, tierIdx) => {
      for (let b = 0; b < bays; b++) {
        const bx = zone.pos_x - rackW / 2 + ((b + 0.5) / bays) * rackW;
        [-0.28, 0.28].forEach((sx, pairIdx) => {
          dummy.position.set(bx + sx * 0.65, yBase + sy + 0.245, rz);
          dummy.rotation.set(0, ((rowIdx + b + pairIdx) % 3 - 1) * 0.04, 0);
          dummy.scale.set(0.88, 0.95, 0.92);
          dummy.updateMatrix();
          cartonMesh.setMatrixAt(cIdx, dummy.matrix);
          color.setHex(boxTones[(rowIdx + tierIdx + b + pairIdx) % boxTones.length]);
          cartonMesh.setColorAt(cIdx, color);
          cIdx++;
        });
      }
    });
  });

  cartonMesh.instanceMatrix.needsUpdate = true;
  if (cartonMesh.instanceColor) cartonMesh.instanceColor.needsUpdate = true;
  group.add(cartonMesh);
  clickableObjects.push(cartonMesh);
}

/** Timber wrap-around billing desk with dual angled tablets & RFID pad (Photo 1). */
export function buildPosZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects } = ctx;
  const w = zone.width * 0.78;
  const d = zone.depth * 0.48;

  const counterBody = new THREE.Mesh(new THREE.BoxGeometry(w, 0.94, d), mats.warmOak);
  counterBody.position.set(zone.pos_x, yBase + 0.47, zone.pos_z);
  counterBody.castShadow = true;
  counterBody.receiveShadow = true;
  counterBody.userData = { zoneId: zone.zone_id };
  group.add(counterBody);
  clickableObjects.push(counterBody);

  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.06, d + 0.08), mats.plasterWhite);
  counterTop.position.set(zone.pos_x, yBase + 0.97, zone.pos_z);
  counterTop.castShadow = true;
  group.add(counterTop);

  // Dual angled POS terminals (as in Photo 1 checkout desk)
  [-0.7, 0.25].forEach((tx) => {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 10), mats.matteSteel);
    stand.position.set(zone.pos_x + tx, yBase + 1.09, zone.pos_z);
    group.add(stand);

    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.24, 0.025),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x2563eb,
        emissiveIntensity: 0.42,
      })
    );
    screen.position.set(zone.pos_x + tx, yBase + 1.24, zone.pos_z);
    screen.rotation.x = -0.35;
    group.add(screen);
  });

  // Glowing USB UHF RFID Checkout Pad (CHAFON CF-RU5102)
  const rfidPad = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.04, 0.34),
    new THREE.MeshStandardMaterial({
      color: 0x4c1d95,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.4,
    })
  );
  rfidPad.position.set(zone.pos_x + 0.95, yBase + 1.02, zone.pos_z);
  group.add(rfidPad);
}

/** Partitioned trial booths with full-length mirrors & warm oak benches (Photo 3). */
export function buildFittingZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects } = ctx;
  [-1.05, 1.05].forEach((ox) => {
    const bx = zone.pos_x + ox;
    const bz = zone.pos_z;

    // Back & side plaster walls forming an open-front cubicle
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.05, 0.1), mats.plasterWhite);
    backWall.position.set(bx, yBase + 1.025, bz - 0.72);
    backWall.castShadow = true;
    backWall.userData = { zoneId: zone.zone_id };
    group.add(backWall);
    clickableObjects.push(backWall);

    [-0.72, 0.72].forEach((sx) => {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 1.44), mats.plasterWhite);
      side.position.set(bx + sx, yBase + 1.025, bz);
      side.castShadow = true;
      side.userData = { zoneId: zone.zone_id };
      group.add(side);
      clickableObjects.push(side);
    });

    // Full-length rectangular dressing mirror + oak seat bench
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.62, 0.03), mats.mirrorSurface);
    mirror.position.set(bx, yBase + 1.04, bz - 0.65);
    group.add(mirror);

    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.36), mats.warmOak);
    bench.position.set(bx, yBase + 0.21, bz + 0.25);
    bench.castShadow = true;
    bench.userData = { zoneId: zone.zone_id };
    group.add(bench);
    clickableObjects.push(bench);
  });
}

/** First-floor online dispatch bench with e-commerce parcels & label printer. */
export function buildDispatchZone(
  ctx: FixtureBuildContext,
  zone: ZoneSummary,
  yBase: number,
  mats: ReturnType<typeof createMaterials>
) {
  const { group, clickableObjects } = ctx;

  const bench = new THREE.Mesh(
    new THREE.BoxGeometry(zone.width * 0.74, 0.9, 1.05),
    mats.warmOak
  );
  bench.position.set(zone.pos_x, yBase + 0.45, zone.pos_z - 0.65);
  bench.castShadow = true;
  bench.receiveShadow = true;
  bench.userData = { zoneId: zone.zone_id };
  group.add(bench);
  clickableObjects.push(bench);

  // Ready-to-ship online parcels
  [-0.85, -0.25, 0.35].forEach((ox, idx) => {
    const parcel = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.26, 0.38),
      mats.kraftCarton
    );
    parcel.position.set(zone.pos_x + ox, yBase + 1.03, zone.pos_z - 0.65);
    parcel.castShadow = true;
    parcel.userData = { zoneId: zone.zone_id };
    group.add(parcel);
    clickableObjects.push(parcel);

    if (idx === 1) {
      const topParcel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.34), mats.kraftCarton);
      topParcel.position.set(zone.pos_x + ox, yBase + 1.27, zone.pos_z - 0.65);
      topParcel.castShadow = true;
      group.add(topParcel);
    }
  });

  // Dispatch staging rack in front
  const stageTable = new THREE.Mesh(
    new THREE.BoxGeometry(zone.width * 0.68, 0.72, 0.85),
    mats.matteSteel
  );
  stageTable.position.set(zone.pos_x, yBase + 0.36, zone.pos_z + 1.15);
  stageTable.castShadow = true;
  stageTable.userData = { zoneId: zone.zone_id };
  group.add(stageTable);
  clickableObjects.push(stageTable);
}

