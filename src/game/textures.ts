import * as THREE from 'three';

export interface ProceduralTextureSet {
  squarePaver: THREE.CanvasTexture;
  squarePaverRough: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  redWall: THREE.CanvasTexture;
  redWallBump: THREE.CanvasTexture;
  hutongBrick: THREE.CanvasTexture;
  hutongBrickBump: THREE.CanvasTexture;
  goldTile: THREE.CanvasTexture;
  granite: THREE.CanvasTexture;
  barricade: THREE.CanvasTexture;
  tankArmor: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finishTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildSquarePavers(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [r, rctx] = makeCanvas(size);
  const rand = seededRand(1989);

  ctx.fillStyle = '#8b877d';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#cccccc';
  rctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const rh = size / rows;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const shade = Math.round(138 + (rand() - 0.5) * 26);
      const warm = Math.round((rand() - 0.45) * 10);
      ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.round(warm * 0.4)}, ${shade - 4})`;
      ctx.fillRect(gx * cw + 2, gy * rh + 2, cw - 4, rh - 4);

      const roughVal = Math.round(175 + rand() * 55);
      rctx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rctx.fillRect(gx * cw + 2, gy * rh + 2, cw - 4, rh - 4);
    }
  }

  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand() > 0.5 ? 255 : 40;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.03 + rand() * 0.05})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Joints
  ctx.strokeStyle = 'rgba(42, 40, 36, 0.58)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cols; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cw, 0);
    ctx.lineTo(i * cw, size);
    ctx.stroke();
  }
  for (let i = 0; i <= rows; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * rh);
    ctx.lineTo(size, i * rh);
    ctx.stroke();
  }

  return [finishTexture(c, 18, 14, true), finishTexture(r, 18, 14, false)];
}

function buildAsphalt(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [r, rctx] = makeCanvas(size);
  const rand = seededRand(4207);

  ctx.fillStyle = '#333639';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, size, size);

  // Subtle horizontal tire wear bands
  for (let band = 0; band < 4; band++) {
    const y = 32 + band * 64;
    const grad = ctx.createLinearGradient(0, y - 16, 0, y + 16);
    grad.addColorStop(0, 'rgba(20,22,24,0)');
    grad.addColorStop(0.5, 'rgba(18,19,21,0.22)');
    grad.addColorStop(1, 'rgba(20,22,24,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - 16, size, 32);

    rctx.fillStyle = 'rgba(140,140,140,0.45)';
    rctx.fillRect(0, y - 10, size, 20);
  }

  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const b = Math.round(35 + rand() * 55);
    ctx.fillStyle = `rgb(${b},${b + 2},${b + 3})`;
    ctx.fillRect(x, y, rand() > 0.7 ? 2 : 1, 1);
  }

  // Fine crack
  ctx.strokeStyle = 'rgba(15,16,18,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(20, 40);
  ctx.lineTo(75, 58);
  ctx.lineTo(132, 52);
  ctx.lineTo(190, 74);
  ctx.stroke();

  return [finishTexture(c, 16, 3, true), finishTexture(r, 16, 3, false)];
}

function buildRedWall(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);
  const rand = seededRand(8812);

  ctx.fillStyle = '#7e2621';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Subtle stucco mottling & vertical weathering streaks
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 3 + rand() * 14;
    const h = 3 + rand() * 10;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(62,14,12,0.08)' : 'rgba(170,68,54,0.08)';
    ctx.fillRect(x, y, w, h);
    bctx.fillStyle = dark ? 'rgba(95,95,95,0.2)' : 'rgba(160,160,160,0.2)';
    bctx.fillRect(x, y, w * 0.6, h * 0.6);
  }

  // Rain streaking from cornice down
  for (let x = 0; x < size; x += 6) {
    const alpha = 0.04 + rand() * 0.12;
    const len = 35 + rand() * 95;
    const g = ctx.createLinearGradient(x, 0, x, len);
    g.addColorStop(0, `rgba(38,10,8,${alpha})`);
    g.addColorStop(1, 'rgba(38,10,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rand() * 4, len);
  }

  // Subtle dampness at base
  const baseGrad = ctx.createLinearGradient(0, size * 0.72, 0, size);
  baseGrad.addColorStop(0, 'rgba(30,12,10,0)');
  baseGrad.addColorStop(1, 'rgba(30,12,10,0.38)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, size * 0.72, size, size * 0.28);

  return [finishTexture(c, 4, 1, true), finishTexture(b, 4, 1, false)];
}

function buildHutongBrick(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);
  const rand = seededRand(3104);

  ctx.fillStyle = '#4e4b46';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#383838';
  bctx.fillRect(0, 0, size, size);

  const brickH = 16;
  const brickW = 36;
  for (let row = 0; row < size / brickH; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < size / brickW + 1; col++) {
      const bx = col * brickW + offset;
      const by = row * brickH;
      const base = Math.round(92 + (rand() - 0.5) * 32);
      const warm = Math.round((rand() - 0.5) * 14);
      ctx.fillStyle = `rgb(${base + warm}, ${base + Math.round(warm * 0.4)}, ${base - 4})`;
      ctx.fillRect(bx + 1.5, by + 1.5, brickW - 3, brickH - 3);

      const bv = Math.round(145 + (rand() - 0.5) * 40);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(bx + 1.5, by + 1.5, brickW - 3, brickH - 3);
    }
  }

  // Slight soot/dust noise
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = `rgba(30,28,25,${rand() * 0.14})`;
    ctx.fillRect(rand() * size, rand() * size, 3, 2);
  }

  return [finishTexture(c, 3, 1.5, true), finishTexture(b, 3, 1.5, false)];
}

function buildGoldTile(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(7721);

  ctx.fillStyle = '#9c782a';
  ctx.fillRect(0, 0, size, size);

  const ribW = 16;
  for (let x = 0; x < size; x += ribW) {
    const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
    g.addColorStop(0, '#6e5018');
    g.addColorStop(0.42, '#c89b37');
    g.addColorStop(0.68, '#a67b24');
    g.addColorStop(1, '#583f12');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, ribW, size);
  }
  for (let y = 0; y < size; y += 28) {
    ctx.fillStyle = `rgba(45,28,6,${0.18 + rand() * 0.12})`;
    ctx.fillRect(0, y, size, 3);
  }
  return finishTexture(c, 4, 2, true);
}

function buildGranite(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(505);

  ctx.fillStyle = '#bab3a4';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const v = Math.round(145 + (rand() - 0.5) * 65);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.45)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  ctx.strokeStyle = 'rgba(72,68,60,0.3)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 0; x <= size; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  return finishTexture(c, 2, 3, true);
}

function buildBarricadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(992);

  ctx.fillStyle = '#99978f';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 48, size, 96);
  ctx.clip();
  ctx.fillStyle = '#d1972a';
  ctx.fillRect(0, 48, size, 96);
  ctx.fillStyle = '#252628';
  for (let x = -size; x < size * 2; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, 48);
    ctx.lineTo(x + 28, 48);
    ctx.lineTo(x - 16, 144);
    ctx.lineTo(x - 44, 144);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(38,36,34,${rand() * 0.16})`;
    ctx.fillRect(rand() * size, rand() * size, 3, 2);
  }
  return finishTexture(c, 1, 1, true);
}

function buildTankArmor(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(6401);

  ctx.fillStyle = '#404839';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i++) {
    const shade = Math.round(52 + (rand() - 0.5) * 28);
    ctx.fillStyle = `rgba(${shade},${shade + 8},${shade - 6},0.22)`;
    ctx.fillRect(rand() * size, rand() * size, 4, 3);
  }

  ctx.strokeStyle = 'rgba(22,26,20,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, size - 24, size - 24);
  ctx.beginPath();
  ctx.moveTo(12, size / 2);
  ctx.lineTo(size - 12, size / 2);
  ctx.stroke();

  // Rivets
  ctx.fillStyle = 'rgba(28,32,25,0.65)';
  for (let x = 22; x < size - 16; x += 24) {
    ctx.beginPath();
    ctx.arc(x, 20, 2.2, 0, Math.PI * 2);
    ctx.arc(x, size - 20, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  return finishTexture(c, 1, 1, true);
}

export function createProceduralTextures(): ProceduralTextureSet {
  const [squarePaver, squarePaverRough] = buildSquarePavers();
  const [asphalt, asphaltRough] = buildAsphalt();
  const [redWall, redWallBump] = buildRedWall();
  const [hutongBrick, hutongBrickBump] = buildHutongBrick();
  const goldTile = buildGoldTile();
  const granite = buildGranite();
  const barricade = buildBarricadeTexture();
  const tankArmor = buildTankArmor();

  const all = [
    squarePaver,
    squarePaverRough,
    asphalt,
    asphaltRough,
    redWall,
    redWallBump,
    hutongBrick,
    hutongBrickBump,
    goldTile,
    granite,
    barricade,
    tankArmor,
  ];

  return {
    squarePaver,
    squarePaverRough,
    asphalt,
    asphaltRough,
    redWall,
    redWallBump,
    hutongBrick,
    hutongBrickBump,
    goldTile,
    granite,
    barricade,
    tankArmor,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
