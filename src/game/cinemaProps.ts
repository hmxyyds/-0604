import * as THREE from 'three';

function makeBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#473e36';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 480; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    const h = 18 + Math.random() * 64;
    const w = 1 + Math.random() * 4;
    const shade = 48 + Math.floor(Math.random() * 46);
    ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.88)}, ${Math.floor(shade * 0.74)})`;
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFoliageClusterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Draw twig stems from center bottom outward
  ctx.strokeStyle = '#3b3326';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 240);
  ctx.quadraticCurveTo(124, 150, 128, 52);
  ctx.moveTo(126, 175);
  ctx.lineTo(66, 118);
  ctx.moveTo(126, 165);
  ctx.lineTo(192, 112);
  ctx.stroke();

  // Layered realistic oval Sophora/Scholar-tree leaves with subtle color variation
  const leafPalette = ['#314c2b', '#3f6132', '#4c7138', '#5b823f', '#6d9148', '#2a4226'];
  for (let i = 0; i < 62; i++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.pow(Math.random(), 0.72) * 96;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 124 + Math.sin(angle) * rad * 0.88;
    const rx = 12 + Math.random() * 14;
    const ry = 6 + Math.random() * 8;
    const rot = Math.random() * Math.PI * 2;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = leafPalette[i % leafPalette.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle sunlit midrib highlight
    ctx.strokeStyle = 'rgba(182, 204, 118, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.7, 0);
    ctx.lineTo(rx * 0.7, 0);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface RealisticTreeResources {
  createTree: (seed: number, scale: number) => THREE.Group;
  dispose: () => void;
}

/**
 * Generates realistic multi-branched Beijing scholar trees (Sophora japonica style)
 * with curved tapered trunks, forked primary/secondary limbs, PBR bark, and
 * alpha-tested layered foliage frond cards instead of lollipop spheres.
 */
export function createRealisticTreeFactory(): RealisticTreeResources {
  const barkTex = makeBarkTexture();
  const leafTex = makeFoliageClusterTexture();
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.02,
  });
  const cardGeo = new THREE.PlaneGeometry(2.35, 2.35);

  const pseudoRand = (s: number) => {
    const x = Math.sin(s * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const buildBranch = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    rBot: number,
    rTop: number,
    segs = 6,
  ): THREE.Mesh => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1);
    const mesh = new THREE.Mesh(geo, barkMat);
    mesh.position.copy(p0).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const createTree = (seed: number, scale = 1): THREE.Group => {
    const group = new THREE.Group();
    const leanX = (pseudoRand(seed + 1) - 0.5) * 0.4;
    const leanZ = (pseudoRand(seed + 2) - 0.5) * 0.4;
    const trunkTop = new THREE.Vector3(leanX, 3.1 + pseudoRand(seed + 3) * 0.5, leanZ);
    const rootPt = new THREE.Vector3(0, -0.05, 0);
    group.add(buildBranch(rootPt, trunkTop, 0.34, 0.21, 8));

    // Root flare collar so trunk seats firmly on stone paving
    const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.46, 0.5, 8), barkMat);
    flare.position.set(0, 0.2, 0);
    flare.receiveShadow = true;
    group.add(flare);

    const branchCount = 5;
    for (let i = 0; i < branchCount; i++) {
      const ang = (i / branchCount) * Math.PI * 2 + (pseudoRand(seed + i * 7) - 0.5) * 0.55;
      const spread = 1.45 + pseudoRand(seed + i * 11) * 1.1;
      const rise = 2.0 + pseudoRand(seed + i * 13) * 1.4;
      const mid = new THREE.Vector3(
        trunkTop.x + Math.cos(ang) * spread * 0.65,
        trunkTop.y + rise * 0.62,
        trunkTop.z + Math.sin(ang) * spread * 0.65,
      );
      group.add(buildBranch(trunkTop.clone().add(new THREE.Vector3(0, -0.25, 0)), mid, 0.16, 0.08, 6));

      // Two secondary sub-limbs per main bough
      for (let sub = 0; sub < 2; sub++) {
        const sAng = ang + (sub === 0 ? -0.45 : 0.45) + (pseudoRand(seed + i * 19 + sub) - 0.5) * 0.3;
        const tip = new THREE.Vector3(
          mid.x + Math.cos(sAng) * (0.95 + pseudoRand(seed + i * 23 + sub) * 0.7),
          mid.y + 0.85 + pseudoRand(seed + i * 29 + sub) * 0.8,
          mid.z + Math.sin(sAng) * (0.95 + pseudoRand(seed + i * 31 + sub) * 0.7),
        );
        group.add(buildBranch(mid, tip, 0.08, 0.035, 5));

        // Layered crossed foliage frond cards oriented naturally around each twig tip
        for (let k = 0; k < 3; k++) {
          const card = new THREE.Mesh(cardGeo, leafMat);
          card.position.set(
            tip.x + (pseudoRand(seed + i * 37 + sub * 11 + k) - 0.5) * 0.85,
            tip.y + (pseudoRand(seed + i * 41 + sub * 13 + k) - 0.3) * 0.65,
            tip.z + (pseudoRand(seed + i * 43 + sub * 17 + k) - 0.5) * 0.85,
          );
          card.rotation.set(
            (pseudoRand(seed + k * 7 + i) - 0.5) * 0.9,
            (k / 3) * Math.PI + pseudoRand(seed + i * 53 + sub) * Math.PI,
            (pseudoRand(seed + k * 13 + sub) - 0.5) * 0.6,
          );
          const s = 0.85 + pseudoRand(seed + i * 59 + k * 3) * 0.45;
          card.scale.setScalar(s);
          group.add(card);
        }
      }
    }

    // Crown apex foliage cards to fill overhead silhouette
    for (let k = 0; k < 5; k++) {
      const card = new THREE.Mesh(cardGeo, leafMat);
      card.position.set(
        trunkTop.x + (pseudoRand(seed + k * 19 + 99) - 0.5) * 1.4,
        trunkTop.y + 3.15 + pseudoRand(seed + k * 23 + 99) * 1.0,
        trunkTop.z + (pseudoRand(seed + k * 29 + 99) - 0.5) * 1.4,
      );
      card.rotation.set(
        -0.45 + (pseudoRand(seed + k * 31) - 0.5) * 0.5,
        (k / 5) * Math.PI * 2,
        (pseudoRand(seed + k * 37) - 0.5) * 0.5,
      );
      card.scale.setScalar(1.05 + pseudoRand(seed + k * 41) * 0.35);
      group.add(card);
    }

    group.scale.setScalar(scale);
    return group;
  };

  return {
    createTree,
    dispose() {
      barkTex.dispose();
      leafTex.dispose();
      barkMat.dispose();
      leafMat.dispose();
      cardGeo.dispose();
    },
  };
}
