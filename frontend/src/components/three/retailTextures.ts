import * as THREE from "three";

export interface StoreTexturePack {
  oakFloorTex: THREE.CanvasTexture;
  concreteFloorTex: THREE.CanvasTexture;
  terrazzoFloorTex: THREE.CanvasTexture;
  woodSlatWallTex: THREE.CanvasTexture;
  editorialPosterTex: THREE.CanvasTexture;
  dispose: () => void;
}

/** Warm European oak floor planks inspired by modern apparel flagship boutiques. */
function createOakFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#d4b48c";
    ctx.fillRect(0, 0, 512, 512);

    const plankH = 42.66;
    const tones = ["#cfb086", "#d8ba93", "#c7a479", "#dcc19d", "#cba97e"];
    for (let row = 0; row < 12; row++) {
      const y = row * plankH;
      const offset = (row % 3) * 84;
      for (let col = -1; col < 4; col++) {
        const x = col * 170 + offset;
        ctx.fillStyle = tones[(row * 3 + col + 8) % tones.length];
        ctx.fillRect(x, y, 169, plankH - 1.5);

        // Fine wood grain lines
        ctx.strokeStyle = "rgba(120, 82, 42, 0.08)";
        ctx.lineWidth = 1;
        for (let g = 6; g < plankH - 4; g += 8) {
          ctx.beginPath();
          ctx.moveTo(x + 4, y + g);
          ctx.lineTo(x + 162, y + g + ((row + col) % 2 === 0 ? 1.5 : -1.5));
          ctx.stroke();
        }
      }
      // Crisp plank seam
      ctx.fillStyle = "rgba(92, 62, 30, 0.18)";
      ctx.fillRect(0, y + plankH - 1.5, 512, 1.5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4.5, 4.5);
  return tex;
}

/** Smooth matte architectural concrete tile for the backroom warehouse bay. */
function createConcreteFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#e2e6ec";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/** Light alabaster/terrazzo floor finish for the mezzanine boutique floor. */
function createTerrazzoFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(0, 0, 256, 256);
    const specks = ["#d6cfc2", "#c4bcae", "#e5dfd3", "#b8afa0"];
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = specks[i % specks.length];
      const sx = ((i * 73) % 250) + 2;
      const sy = ((i * 137) % 250) + 2;
      ctx.fillRect(sx, sy, (i % 3) + 1.5, ((i + 1) % 3) + 1.5);
    }
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 256; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 3);
  return tex;
}

/** Architectural vertical fluted oak slat wall texture. */
function createWoodSlatWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#2b2118";
    ctx.fillRect(0, 0, 256, 128);
    for (let x = 2; x < 256; x += 12) {
      ctx.fillStyle = x % 24 === 2 ? "#be915e" : "#b38452";
      ctx.fillRect(x, 0, 7, 128);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(x, 0, 1.5, 128);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

/** Monochrome editorial fashion campaign print for the backlit entrance lightbox. */
function createEditorialPosterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, "#f8fafc");
    grad.addColorStop(1, "#dbeafe");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    // Abstract monochrome fashion silhouette
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(128, 108, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(86, 152);
    ctx.lineTo(170, 152);
    ctx.lineTo(192, 338);
    ctx.lineTo(64, 338);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 18px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("INVENTRA", 128, 260);
    ctx.font = "600 11px Inter, system-ui, sans-serif";
    ctx.fillText("SEASON EDIT", 128, 280);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStoreTexturePack(): StoreTexturePack {
  const oakFloorTex = createOakFloorTexture();
  const concreteFloorTex = createConcreteFloorTexture();
  const terrazzoFloorTex = createTerrazzoFloorTexture();
  const woodSlatWallTex = createWoodSlatWallTexture();
  const editorialPosterTex = createEditorialPosterTexture();

  return {
    oakFloorTex,
    concreteFloorTex,
    terrazzoFloorTex,
    woodSlatWallTex,
    editorialPosterTex,
    dispose: () => {
      oakFloorTex.dispose();
      concreteFloorTex.dispose();
      terrazzoFloorTex.dispose();
      woodSlatWallTex.dispose();
      editorialPosterTex.dispose();
    },
  };
}

/** Crisp pill sprite floating above each active zone. */
export function createZoneLabelSprite(text: string, isSelected: boolean): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 420;
  canvas.height = 92;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = isSelected ? "rgba(37, 99, 235, 0.96)" : "rgba(15, 23, 42, 0.86)";
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 22);
    ctx.fill();
    ctx.strokeStyle = isSelected ? "#bfdbfe" : "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 24px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.85, 0.64, 1);
  return sprite;
}

