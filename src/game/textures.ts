import * as THREE from 'three';

export interface ProceduralTextureSet {
  squarePaver: THREE.CanvasTexture;
  squarePaverRough: THREE.CanvasTexture;
  squarePaverBump: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  redWall: THREE.CanvasTexture;
  redWallBump: THREE.CanvasTexture;
  hutongBrick: THREE.CanvasTexture;
  hutongBrickBump: THREE.CanvasTexture;
  goldTile: THREE.CanvasTexture;
  granite: THREE.CanvasTexture;
  marble: THREE.CanvasTexture;
  monumentRelief: THREE.CanvasTexture;
  barricade: THREE.CanvasTexture;
  tankArmor: THREE.CanvasTexture;
  softSmoke: THREE.CanvasTexture;
  lampGlow: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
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
  wrap = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Refined realistic Beijing granite plaza slabs with soft mortar and natural variation */
function buildSquarePavers(): [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [r, rctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);
  const rand = seededRand(1989);

  ctx.fillStyle = '#9c968b';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#bcbcbc';
  rctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const rh = size / rows;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const shade = Math.round(156 + (rand() - 0.5) * 20);
      const warm = Math.round((rand() - 0.42) * 10);
      const x = gx * cw;
      const y = gy * rh;
      const grad = ctx.createLinearGradient(x, y, x + cw, y + rh);
      grad.addColorStop(0, `rgb(${shade + warm + 3}, ${shade + Math.round(warm * 0.45) + 2}, ${shade - 4})`);
      grad.addColorStop(1, `rgb(${shade + warm - 4}, ${shade + Math.round(warm * 0.45) - 4}, ${shade - 10})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      const roughVal = Math.round(168 + rand() * 58);
      rctx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      const bv = Math.round(168 + (rand() - 0.5) * 24);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
    }
  }

  // Fine granite grain & subtle weathering patches
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.48;
    const v = bright ? 245 : 65;
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},${0.025 + rand() * 0.045})`;
    ctx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 36; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const pr = 18 + rand() * 44;
    const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
    g.addColorStop(0, `rgba(72,66,58,${0.05 + rand() * 0.06})`);
    g.addColorStop(1, 'rgba(72,66,58,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }

  // Soft beveled mortar seams (subtle, never cartoonish black grids)
  ctx.strokeStyle = 'rgba(78, 72, 64, 0.34)';
  ctx.lineWidth = 2;
  bctx.strokeStyle = '#505050';
  bctx.lineWidth = 4;
  for (let i = 0; i <= cols; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cw, 0);
    ctx.lineTo(i * cw, size);
    ctx.stroke();
    bctx.beginPath();
    bctx.moveTo(i * cw, 0);
    bctx.lineTo(i * cw, size);
    bctx.stroke();
  }
  for (let i = 0; i <= rows; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * rh);
    ctx.lineTo(size, i * rh);
    ctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, i * rh);
    bctx.lineTo(size, i * rh);
    bctx.stroke();
  }

  return [
    finishTexture(c, 22, 16, true),
    finishTexture(r, 22, 16, false),
    finishTexture(b, 22, 16, false),
  ];
}

function buildAsphalt(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [r, rctx] = makeCanvas(size);
  const rand = seededRand(4207);

  ctx.fillStyle = '#2d3034';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, size, size);

  // Polished tire tracks (lower roughness reflects dusk/night streetlights beautifully)
  for (let band = 0; band < 4; band++) {
    const y = 64 + band * 128;
    const grad = ctx.createLinearGradient(0, y - 34, 0, y + 34);
    grad.addColorStop(0, 'rgba(16,18,20,0)');
    grad.addColorStop(0.5, 'rgba(14,16,19,0.28)');
    grad.addColorStop(1, 'rgba(16,18,20,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - 34, size, 68);

    const rgrad = rctx.createLinearGradient(0, y - 28, 0, y + 28);
    rgrad.addColorStop(0, 'rgba(180,180,180,0)');
    rgrad.addColorStop(0.5, 'rgba(92,92,92,0.7)');
    rgrad.addColorStop(1, 'rgba(180,180,180,0)');
    rctx.fillStyle = rgrad;
    rctx.fillRect(0, y - 28, size, 56);
  }

  for (let i = 0; i < 12000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const b = Math.round(32 + rand() * 58);
    ctx.fillStyle = `rgba(${b},${b + 2},${b + 4},0.75)`;
    ctx.fillRect(x, y, rand() > 0.72 ? 2 : 1, 1);
  }

  // Subtle asphalt patch repairs & hairline cracks
  ctx.strokeStyle = 'rgba(14,15,17,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(40, 82);
  ctx.lineTo(138, 108);
  ctx.lineTo(240, 96);
  ctx.lineTo(360, 144);
  ctx.stroke();

  return [finishTexture(c, 18, 3, true), finishTexture(r, 18, 3, false)];
}

function buildRedWall(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);
  const rand = seededRand(8812);

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#8d2a23');
  grad.addColorStop(0.5, '#7e221d');
  grad.addColorStop(1, '#641a16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 4 + rand() * 20;
    const h = 4 + rand() * 14;
    const dark = rand() > 0.44;
    ctx.fillStyle = dark ? 'rgba(54,10,8,0.065)' : 'rgba(182,78,58,0.065)';
    ctx.fillRect(x, y, w, h);
    bctx.fillStyle = dark ? 'rgba(104,104,104,0.18)' : 'rgba(154,154,154,0.18)';
    bctx.fillRect(x, y, w * 0.6, h * 0.6);
  }

  for (let x = 0; x < size; x += 9) {
    const alpha = 0.04 + rand() * 0.11;
    const len = 65 + rand() * 180;
    const g = ctx.createLinearGradient(x, 0, x, len);
    g.addColorStop(0, `rgba(38,8,6,${alpha})`);
    g.addColorStop(1, 'rgba(38,8,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rand() * 6, len);
  }

  // Faint plaster stone skirt along bottom edge
  const skirt = ctx.createLinearGradient(0, size * 0.82, 0, size);
  skirt.addColorStop(0, 'rgba(28,10,8,0)');
  skirt.addColorStop(1, 'rgba(28,10,8,0.42)');
  ctx.fillStyle = skirt;
  ctx.fillRect(0, size * 0.82, size, size * 0.18);

  return [finishTexture(c, 4, 1, true), finishTexture(b, 4, 1, false)];
}

function buildHutongBrick(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);
  const rand = seededRand(3104);

  ctx.fillStyle = '#4f4c46';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 0, size, size);

  const brickH = 22;
  const brickW = 54;
  for (let row = 0; row < size / brickH; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < size / brickW + 1; col++) {
      const bx = col * brickW + offset;
      const by = row * brickH;
      const base = Math.round(98 + (rand() - 0.5) * 34);
      const warm = Math.round((rand() - 0.5) * 14);
      ctx.fillStyle = `rgb(${base + warm}, ${base + Math.round(warm * 0.35)}, ${base - 4})`;
      ctx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);

      const bv = Math.round(156 + (rand() - 0.5) * 38);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);
    }
  }

  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = `rgba(26,24,22,${rand() * 0.14})`;
    ctx.fillRect(rand() * size, rand() * size, 3, 2);
  }
  const baseGrad = ctx.createLinearGradient(0, size * 0.72, 0, size);
  baseGrad.addColorStop(0, 'rgba(32,30,26,0)');
  baseGrad.addColorStop(1, 'rgba(24,22,18,0.42)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, size * 0.72, size, size * 0.28);

  return [finishTexture(c, 3, 1.5, true), finishTexture(b, 3, 1.5, false)];
}

function buildGoldTile(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(7721);

  ctx.fillStyle = '#9b7424';
  ctx.fillRect(0, 0, size, size);

  const ribW = 16;
  for (let x = 0; x < size; x += ribW) {
    const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
    g.addColorStop(0, '#5e4212');
    g.addColorStop(0.35, '#deb148');
    g.addColorStop(0.55, '#c2922f');
    g.addColorStop(1, '#4c340e');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, ribW, size);
  }
  for (let y = 0; y < size; y += 24) {
    ctx.fillStyle = `rgba(42,24,4,${0.22 + rand() * 0.12})`;
    ctx.fillRect(0, y, size, 3);
    ctx.fillStyle = 'rgba(255,232,162,0.16)';
    ctx.fillRect(0, y + 3, size, 2);
  }
  return finishTexture(c, 5, 2, true);
}

function buildGranite(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(505);

  ctx.fillStyle = '#c5beb0';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3600; i++) {
    const v = Math.round(160 + (rand() - 0.5) * 62);
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.4)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  ctx.strokeStyle = 'rgba(92,86,78,0.28)';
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

function buildMarble(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(1212);
  ctx.fillStyle = '#ddd8ce';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 22; i++) {
    ctx.strokeStyle = `rgba(148,142,132,${0.08 + rand() * 0.14})`;
    ctx.lineWidth = 1 + rand() * 2.5;
    ctx.beginPath();
    let x = rand() * size;
    let y = 0;
    ctx.moveTo(x, y);
    while (y < size) {
      x += (rand() - 0.5) * 32;
      y += 28;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finishTexture(c, 2, 1, true);
}

function buildMonumentRelief(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#c2b9a8';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#8b816f';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.strokeStyle = '#ebe4d6';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, size - 40, size - 40);
  // Subtle geometric carved frieze motif
  ctx.fillStyle = '#a49a89';
  for (let x = 36; x < size - 40; x += 28) {
    ctx.fillRect(x, 60, 14, 130);
    ctx.fillStyle = '#b4aa98';
    ctx.fillRect(x + 3, 74, 8, 98);
    ctx.fillStyle = '#a49a89';
  }
  return finishTexture(c, 1, 1, true, false);
}

function buildBarricadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(992);

  ctx.fillStyle = '#9e9b93';
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 44, size, 96);
  ctx.clip();
  ctx.fillStyle = '#d49a2a';
  ctx.fillRect(0, 44, size, 96);
  ctx.fillStyle = '#202124';
  for (let x = -size; x < size * 2; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, 44);
    ctx.lineTo(x + 26, 44);
    ctx.lineTo(x - 18, 140);
    ctx.lineTo(x - 44, 140);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  for (let i = 0; i < 1100; i++) {
    ctx.fillStyle = `rgba(38,36,34,${rand() * 0.16})`;
    ctx.fillRect(rand() * size, rand() * size, 3, 2);
  }
  return finishTexture(c, 1, 1, true);
}

function buildTankArmor(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededRand(6401);

  ctx.fillStyle = '#434d3c';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2000; i++) {
    const shade = Math.round(54 + (rand() - 0.5) * 32);
    ctx.fillStyle = `rgba(${shade},${shade + 9},${shade - 6},0.22)`;
    ctx.fillRect(rand() * size, rand() * size, 4, 3);
  }
  ctx.strokeStyle = 'rgba(22,26,20,0.48)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.beginPath();
  ctx.moveTo(10, size / 2);
  ctx.lineTo(size - 10, size / 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(24,28,22,0.68)';
  for (let x = 22; x < size - 16; x += 24) {
    ctx.beginPath();
    ctx.arc(x, 18, 2.2, 0, Math.PI * 2);
    ctx.arc(x, size - 18, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return finishTexture(c, 1, 1, true);
}

function buildRadialSprite(inner: string, mid: string, outer: string): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finishTexture(c, 1, 1, true, false);
}

export function createProceduralTextures(): ProceduralTextureSet {
  const [squarePaver, squarePaverRough, squarePaverBump] = buildSquarePavers();
  const [asphalt, asphaltRough] = buildAsphalt();
  const [redWall, redWallBump] = buildRedWall();
  const [hutongBrick, hutongBrickBump] = buildHutongBrick();
  const goldTile = buildGoldTile();
  const granite = buildGranite();
  const marble = buildMarble();
  const monumentRelief = buildMonumentRelief();
  const barricade = buildBarricadeTexture();
  const tankArmor = buildTankArmor();
  const softSmoke = buildRadialSprite(
    'rgba(195, 208, 134, 0.56)',
    'rgba(162, 176, 108, 0.28)',
    'rgba(130, 144, 88, 0)',
  );
  const lampGlow = buildRadialSprite(
    'rgba(255, 236, 186, 0.92)',
    'rgba(255, 198, 108, 0.34)',
    'rgba(255, 170, 72, 0)',
  );
  const contactShadow = buildRadialSprite(
    'rgba(0, 0, 0, 0.58)',
    'rgba(0, 0, 0, 0.24)',
    'rgba(0, 0, 0, 0)',
  );

  const all = [
    squarePaver,
    squarePaverRough,
    squarePaverBump,
    asphalt,
    asphaltRough,
    redWall,
    redWallBump,
    hutongBrick,
    hutongBrickBump,
    goldTile,
    granite,
    marble,
    monumentRelief,
    barricade,
    tankArmor,
    softSmoke,
    lampGlow,
    contactShadow,
  ];

  return {
    squarePaver,
    squarePaverRough,
    squarePaverBump,
    asphalt,
    asphaltRough,
    redWall,
    redWallBump,
    hutongBrick,
    hutongBrickBump,
    goldTile,
    granite,
    marble,
    monumentRelief,
    barricade,
    tankArmor,
    softSmoke,
    lampGlow,
    contactShadow,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
