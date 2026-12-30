import * as THREE from 'three';

function makeBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3f362f';
  ctx.fillRect(0, 0, 256, 512);
  // Deep vertical bark furrows
  for (let i = 0; i < 640; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    const h = 24 + Math.random() * 78;
    const w = 1.2 + Math.random() * 3.8;
    const shade = 36 + Math.floor(Math.random() * 54);
    ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.87)}, ${Math.floor(shade * 0.72)})`;
    ctx.fillRect(x, y, w, h);
  }
  // Subtle horizontal bark lenticels & lichen flecks
  for (let i = 0; i < 120; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(104, 112, 82, 0.25)' : 'rgba(26, 20, 16, 0.42)';
    ctx.fillRect(x, y, 6 + Math.random() * 14, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFoliageClusterTexture(species: 'scholar' | 'ginkgo'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Branching twigs radiating from stem bottom
  ctx.strokeStyle = species === 'ginkgo' ? '#4a3d2b' : '#352e23';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(128, 242);
  ctx.quadraticCurveTo(123, 152, 128, 48);
  ctx.moveTo(126, 178);
  ctx.lineTo(62, 112);
  ctx.moveTo(126, 168);
  ctx.lineTo(196, 108);
  ctx.moveTo(127, 124);
  ctx.lineTo(80, 68);
  ctx.moveTo(127, 120);
  ctx.lineTo(176, 72);
  ctx.stroke();

  const palette =
    species === 'ginkgo'
      ? ['#536b2c', '#698033', '#7f9337', '#95a13d', '#445925', '#a9ad47']
      : ['#263f22', '#33542a', '#426632', '#527939', '#618841', '#21351e'];

  const leafCount = species === 'ginkgo' ? 68 : 76;
  for (let i = 0; i < leafCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.pow(Math.random(), 0.68) * 102;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 122 + Math.sin(angle) * rad * 0.9;
    const rot = Math.random() * Math.PI * 2;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = palette[i % palette.length];
    if (species === 'ginkgo') {
      // Fan-shaped Ginkgo silhouette
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.arc(0, 10, 17 + Math.random() * 6, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.closePath();
      ctx.fill();
    } else {
      const rx = 12 + Math.random() * 14;
      const ry = 6 + Math.random() * 8;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 210, 122, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.72, 0);
      ctx.lineTo(rx * 0.72, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface RealisticTreeResources {
  createTree: (seed: number, scale: number, withStonePit?: boolean) => THREE.Group;
  updateSway: (timeSec: number) => void;
  dispose: () => void;
}

/**
 * Generates lush, organic Beijing avenue trees (alternating Sophora Scholar Trees
 * & warm-edged Ginkgo Trees) with curved TubeGeometry trunks, multi-level forked
 * limbs, textured bark, alpha-tested layered foliage cards, granite tree pits,
 * and gentle wind canopy sway.
 */
export function createRealisticTreeFactory(): RealisticTreeResources {
  const barkTex = makeBarkTexture();
  const scholarTex = makeFoliageClusterTexture('scholar');
  const ginkgoTex = makeFoliageClusterTexture('ginkgo');

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  const scholarMat = new THREE.MeshStandardMaterial({
    map: scholarTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.02,
  });
  const ginkgoMat = new THREE.MeshStandardMaterial({
    map: ginkgoTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.03,
  });
  const pitCurbMat = new THREE.MeshStandardMaterial({
    color: 0x8e8980,
    roughness: 0.85,
    metalness: 0.04,
  });
  const pitSoilMat = new THREE.MeshStandardMaterial({
    color: 0x332b23,
    roughness: 0.98,
    metalness: 0.01,
  });

  const cardGeo = new THREE.PlaneGeometry(2.5, 2.5);
  const pitSoilGeo = new THREE.PlaneGeometry(1.9, 1.9);
  const pitSideGeoH = new THREE.BoxGeometry(2.26, 0.22, 0.18);
  const pitSideGeoV = new THREE.BoxGeometry(0.18, 0.22, 1.9);

  const canopyRefs: Array<{ group: THREE.Group; phase: number }> = [];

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

  const createTree = (seed: number, scale = 1, withStonePit = true): THREE.Group => {
    const group = new THREE.Group();
    const isGinkgo = seed % 3 === 0;
    const leafMat = isGinkgo ? ginkgoMat : scholarMat;

    // Granite stone tree-pit border + dark soil bed seated firmly on paving
    if (withStonePit) {
      const soil = new THREE.Mesh(pitSoilGeo, pitSoilMat);
      soil.rotation.x = -Math.PI / 2;
      soil.position.y = 0.032;
      soil.receiveShadow = true;
      const nBar = new THREE.Mesh(pitSideGeoH, pitCurbMat);
      nBar.position.set(0, 0.11, -1.04);
      const sBar = nBar.clone();
      sBar.position.z = 1.04;
      const wBar = new THREE.Mesh(pitSideGeoV, pitCurbMat);
      wBar.position.set(-1.04, 0.11, 0);
      const eBar = wBar.clone();
      eBar.position.x = 1.04;
      group.add(soil, nBar, sBar, wBar, eBar);
    }

    // Organic curved trunk via CatmullRomCurve3 + TubeGeometry
    const leanX = (pseudoRand(seed + 1) - 0.5) * 0.55;
    const leanZ = (pseudoRand(seed + 2) - 0.5) * 0.55;
    const trunkH = 3.25 + pseudoRand(seed + 3) * 0.65;
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.05, 0),
      new THREE.Vector3(leanX * 0.25, trunkH * 0.35, -leanZ * 0.2),
      new THREE.Vector3(leanX * 0.72, trunkH * 0.72, leanZ * 0.55),
      new THREE.Vector3(leanX, trunkH, leanZ),
    ]);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 8, 0.27, 8, false);
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    // Flared root buttresses at base
    const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.48, 0.58, 9), barkMat);
    flare.position.set(0, 0.24, 0);
    flare.receiveShadow = true;
    group.add(flare);

    const trunkTop = new THREE.Vector3(leanX, trunkH, leanZ);
    const canopy = new THREE.Group();
    canopy.position.copy(trunkTop);
    group.add(canopy);
    canopyRefs.push({ group: canopy, phase: seed * 0.37 });

    const branchCount = 5;
    for (let i = 0; i < branchCount; i++) {
      const ang = (i / branchCount) * Math.PI * 2 + (pseudoRand(seed + i * 7) - 0.5) * 0.55;
      const spread = 1.55 + pseudoRand(seed + i * 11) * 1.15;
      const rise = 2.0 + pseudoRand(seed + i * 13) * 1.45;
      const startLocal = new THREE.Vector3(0, -0.22, 0);
      const mid = new THREE.Vector3(
        Math.cos(ang) * spread * 0.65,
        rise * 0.64,
        Math.sin(ang) * spread * 0.65,
      );
      canopy.add(buildBranch(startLocal, mid, 0.16, 0.08, 6));

      for (let sub = 0; sub < 2; sub++) {
        const sAng = ang + (sub === 0 ? -0.48 : 0.48) + (pseudoRand(seed + i * 19 + sub) - 0.5) * 0.3;
        const tip = new THREE.Vector3(
          mid.x + Math.cos(sAng) * (1.0 + pseudoRand(seed + i * 23 + sub) * 0.72),
          mid.y + 0.9 + pseudoRand(seed + i * 29 + sub) * 0.85,
          mid.z + Math.sin(sAng) * (1.0 + pseudoRand(seed + i * 31 + sub) * 0.72),
        );
        canopy.add(buildBranch(mid, tip, 0.08, 0.032, 5));

        for (let k = 0; k < 3; k++) {
          const card = new THREE.Mesh(cardGeo, leafMat);
          card.position.set(
            tip.x + (pseudoRand(seed + i * 37 + sub * 11 + k) - 0.5) * 0.9,
            tip.y + (pseudoRand(seed + i * 41 + sub * 13 + k) - 0.25) * 0.7,
            tip.z + (pseudoRand(seed + i * 43 + sub * 17 + k) - 0.5) * 0.9,
          );
          card.rotation.set(
            (pseudoRand(seed + k * 7 + i) - 0.5) * 0.92,
            (k / 3) * Math.PI + pseudoRand(seed + i * 53 + sub) * Math.PI,
            (pseudoRand(seed + k * 13 + sub) - 0.5) * 0.62,
          );
          const s = 0.88 + pseudoRand(seed + i * 59 + k * 3) * 0.48;
          card.scale.setScalar(s);
          canopy.add(card);
        }
      }
    }

    // Lush crown apex foliage clusters
    for (let k = 0; k < 6; k++) {
      const card = new THREE.Mesh(cardGeo, leafMat);
      card.position.set(
        (pseudoRand(seed + k * 19 + 99) - 0.5) * 1.6,
        3.25 + pseudoRand(seed + k * 23 + 99) * 1.1,
        (pseudoRand(seed + k * 29 + 99) - 0.5) * 1.6,
      );
      card.rotation.set(
        -0.42 + (pseudoRand(seed + k * 31) - 0.5) * 0.5,
        (k / 6) * Math.PI * 2,
        (pseudoRand(seed + k * 37) - 0.5) * 0.5,
      );
      card.scale.setScalar(1.08 + pseudoRand(seed + k * 41) * 0.36);
      canopy.add(card);
    }

    group.scale.setScalar(scale);
    return group;
  };

  const updateSway = (timeSec: number) => {
    for (const c of canopyRefs) {
      c.group.rotation.z = Math.sin(timeSec * 1.05 + c.phase) * 0.018;
      c.group.rotation.x = Math.cos(timeSec * 0.82 + c.phase * 1.3) * 0.012;
    }
  };

  return {
    createTree,
    updateSway,
    dispose() {
      barkTex.dispose();
      scholarTex.dispose();
      ginkgoTex.dispose();
      barkMat.dispose();
      scholarMat.dispose();
      ginkgoMat.dispose();
      pitCurbMat.dispose();
      pitSoilMat.dispose();
      cardGeo.dispose();
      pitSoilGeo.dispose();
      pitSideGeoH.dispose();
      pitSideGeoV.dispose();
    },
  };
}
