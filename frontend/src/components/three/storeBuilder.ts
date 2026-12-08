import * as THREE from "three";
import {
  FIRST_SHELL,
  FLOOR_ELEVATION,
  GROUND_SHELL,
  MEZZANINE_PILLARS,
  type FloorFilter,
} from "./storeLayout";
import type { StoreTexturePack } from "./retailTextures";

/** Build cutaway perimeter architecture, oak/concrete floors, atrium staircase & ceiling LEDs. */
export function buildStoreArchitecture(
  group: THREE.Group,
  floorFilter: FloorFilter,
  showWalls: boolean,
  textures: StoreTexturePack
) {
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.78,
    metalness: 0.02,
  });
  const wallCapMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
  });
  const slatAccentMat = new THREE.MeshStandardMaterial({
    map: textures.woodSlatWallTex,
    roughness: 0.65,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.28,
    roughness: 0.08,
    metalness: 0.1,
  });

  const addCutawayWall = (
    x: number,
    yBase: number,
    z: number,
    w: number,
    h: number,
    d: number,
    withWoodFrieze = false
  ) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    wall.position.set(x, yBase + h / 2, z);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Architectural dark cutaway cap along the top edge (matches clean floorplan renders)
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.01, 0.05, d + 0.01), wallCapMat);
    cap.position.set(x, yBase + h + 0.025, z);
    group.add(cap);

    if (withWoodFrieze) {
      const frieze = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.1, 0.42, d + 0.02),
        slatAccentMat
      );
      frieze.position.set(x, yBase + h - 0.24, z);
      group.add(frieze);
    }
  };

  // --- GROUND FLOOR SHELL ---
  if (floorFilter === "ALL" || floorFilter === 0) {
    const retailDepth = 12.1;
    const retailCZ = 2.75; // covers z = -3.3 to z = +8.8
    const retailSlab = new THREE.Mesh(
      new THREE.BoxGeometry(GROUND_SHELL.width, GROUND_SHELL.slabThickness, retailDepth),
      new THREE.MeshStandardMaterial({ map: textures.oakFloorTex, roughness: 0.55 })
    );
    retailSlab.position.set(GROUND_SHELL.cx, -GROUND_SHELL.slabThickness / 2, retailCZ);
    retailSlab.receiveShadow = true;
    group.add(retailSlab);

    // Distinct concrete stockroom floor inset for Backroom Warehouse & Fitting wing
    const backDepth = 4.7;
    const backCZ = -5.65; // covers z = -8.0 to -3.3
    const backSlab = new THREE.Mesh(
      new THREE.BoxGeometry(GROUND_SHELL.width, GROUND_SHELL.slabThickness, backDepth),
      new THREE.MeshStandardMaterial({ map: textures.concreteFloorTex, roughness: 0.72 })
    );
    backSlab.position.set(GROUND_SHELL.cx, -GROUND_SHELL.slabThickness / 2, backCZ);
    backSlab.receiveShadow = true;
    group.add(backSlab);

    if (showWalls) {
      const wh = floorFilter === "ALL" ? 2.4 : GROUND_SHELL.wallHeight;
      const wt = GROUND_SHELL.wallThickness;

      // Left, Right, and Back cutaway perimeter walls
      addCutawayWall(-GROUND_SHELL.width / 2 + wt / 2, 0, GROUND_SHELL.cz, wt, wh, GROUND_SHELL.depth, true);
      addCutawayWall(GROUND_SHELL.width / 2 - wt / 2, 0, GROUND_SHELL.cz, wt, wh, GROUND_SHELL.depth, true);
      addCutawayWall(GROUND_SHELL.cx, 0, GROUND_SHELL.cz - GROUND_SHELL.depth / 2 + wt / 2, GROUND_SHELL.width, wh, wt, true);

      // Partition wall separating Showroom & Backroom Warehouse (with open stock doorway gap at x = +2.4)
      addCutawayWall(-3.3, 0, GROUND_SHELL.backroomDividerZ, 9.8, wh * 0.88, 0.18, false);
      addCutawayWall(5.9, 0, GROUND_SHELL.backroomDividerZ, 4.6, wh * 0.88, 0.18, false);
    }

    // Storefront Floor-to-Ceiling Glass Window Portals
    const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.35, 0.08), glassMat);
    leftGlass.position.set(-5.7, 1.18, 8.65);
    group.add(leftGlass);
    const rightGlass = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.35, 0.08), glassMat);
    rightGlass.position.set(5.7, 1.18, 8.65);
    group.add(rightGlass);
  }

  // --- FIRST FLOOR (MEZZANINE OR GROUND-SHIFTED L1) ---
  if (floorFilter === "ALL" || floorFilter === 1) {
    const f1Y = floorFilter === 1 ? 0 : FLOOR_ELEVATION;
    const isStacked = floorFilter === "ALL";

    const upperSlab = new THREE.Mesh(
      new THREE.BoxGeometry(FIRST_SHELL.width, FIRST_SHELL.slabThickness, FIRST_SHELL.depth),
      new THREE.MeshStandardMaterial({
        map: textures.terrazzoFloorTex,
        transparent: isStacked,
        opacity: isStacked ? 0.72 : 1.0,
        roughness: 0.45,
      })
    );
    upperSlab.position.set(FIRST_SHELL.cx, f1Y - FIRST_SHELL.slabThickness / 2, FIRST_SHELL.cz);
    upperSlab.receiveShadow = true;
    group.add(upperSlab);

    // Tempered glass mezzanine balustrade + brushed handrail overlooking ground floor
    const railGlass = new THREE.Mesh(
      new THREE.BoxGeometry(FIRST_SHELL.width, FIRST_SHELL.railHeight, 0.05),
      glassMat
    );
    railGlass.position.set(FIRST_SHELL.cx, f1Y + FIRST_SHELL.railHeight / 2, FIRST_SHELL.cz + FIRST_SHELL.depth / 2 - 0.04);
    group.add(railGlass);

    const railCap = new THREE.Mesh(
      new THREE.BoxGeometry(FIRST_SHELL.width + 0.04, 0.05, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xd6b084, roughness: 0.5 })
    );
    railCap.position.set(FIRST_SHELL.cx, f1Y + FIRST_SHELL.railHeight + 0.025, FIRST_SHELL.cz + FIRST_SHELL.depth / 2 - 0.04);
    group.add(railCap);

    // When isolated on L1, show architectural side walls + overhead linear track lighting
    if (!isStacked && showWalls) {
      const wt = 0.18;
      addCutawayWall(FIRST_SHELL.cx - FIRST_SHELL.width / 2 + wt / 2, 0, FIRST_SHELL.cz, wt, FIRST_SHELL.wallHeight, FIRST_SHELL.depth, true);
      addCutawayWall(FIRST_SHELL.cx + FIRST_SHELL.width / 2 - wt / 2, 0, FIRST_SHELL.cz, wt, FIRST_SHELL.wallHeight, FIRST_SHELL.depth, true);
      addCutawayWall(FIRST_SHELL.cx, 0, FIRST_SHELL.cz - FIRST_SHELL.depth / 2 + wt / 2, FIRST_SHELL.width, FIRST_SHELL.wallHeight, wt, true);
    }

    // Overhead recessed LED linear track fixture strips (subtle boutique accent)
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.75,
    });
    [-3.2, 3.2].forEach((lx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 5.4), ledMat);
      strip.position.set(FIRST_SHELL.cx + lx, f1Y + 2.85, FIRST_SHELL.cz);
      group.add(strip);
    });

    if (isStacked) {
      // Staircase from Ground Floor up to First Floor Mezzanine
      const steps = 12;
      const startZ = 7.4;
      const endZ = 4.65;
      const treadMat = new THREE.MeshStandardMaterial({ color: 0xd6b084, roughness: 0.55 });
      const stringerMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.35 });
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const tread = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 0.32), treadMat);
        tread.position.set(6.45, 0.24 + t * 3.82, startZ - t * (startZ - endZ));
        tread.castShadow = true;
        group.add(tread);
      }
      const stairHandrail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.75, 3.7), glassMat);
      stairHandrail.rotation.x = 0.78;
      stairHandrail.position.set(5.84, 2.42, 6.0);
      group.add(stairHandrail);

      // Clean mezzanine support columns
      const pillarGeo = new THREE.CylinderGeometry(0.13, 0.13, FLOOR_ELEVATION - 0.1, 16);
      MEZZANINE_PILLARS.forEach(([px, pz]) => {
        const col = new THREE.Mesh(pillarGeo, stringerMat);
        col.position.set(px, FLOOR_ELEVATION / 2 - 0.05, pz);
        col.castShadow = true;
        group.add(col);
      });
    }
  }
}

