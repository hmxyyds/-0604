import * as THREE from 'three';
import { loadOptionalModel } from './assets.ts';
import {
  OPEN_WORLD_SAFEHOUSES,
  OPEN_WORLD_SCENERY_VEHICLES,
  OPEN_WORLD_STATIC_EXTRA,
} from './districts.ts';
import type { ProceduralTextureSet } from './textures.ts';

function makeDistrictSign(text: string, bg: string, fg: string): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = fg;
  ctx.font = 'bold 48px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.4),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
}

export interface OpenWorldLayer {
  group: THREE.Group;
  setEnabled: (enabled: boolean) => void;
  updateCulling: (playerX: number, playerZ: number) => void;
}

/**
 * Builds the outer districts extending seamlessly beyond the core Square & Chang'an Ave
 * to form a 300m x 220m open world. Reuses shared textures and applies 95m distance culling
 * on props/scenery vehicles for steady mobile FPS.
 */
export function buildOpenWorldLayer(textures: ProceduralTextureSet): OpenWorldLayer {
  const group = new THREE.Group();
  group.visible = false;

  const cullItems: Array<{ obj: THREE.Object3D; x: number; z: number; maxDist: number }> = [];
  const registerCull = (obj: THREE.Object3D, x: number, z: number, maxDist = 96) => {
    group.add(obj);
    cullItems.push({ obj, x, z, maxDist });
  };

  // Outer ground slab (extends below core y=0 at y=-0.04 so zero Z-fighting with core square)
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(316, 224),
    new THREE.MeshStandardMaterial({
      color: 0x77736a,
      map: textures.squarePaver,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.set(0, -0.04, 52);
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // District pavement tints (subtle visual identity for each quarter)
  const addPatch = (minX: number, maxX: number, minZ: number, maxZ: number, color: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(maxX - minX, maxZ - minZ),
      new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.02 }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set((minX + maxX) / 2, -0.02, (minZ + maxZ) / 2);
    m.receiveShadow = true;
    group.add(m);
  };
  addPatch(-150, -74, -12, 110, 0x5c5e56); // west hutong slate
  addPatch(74, 150, -12, 110, 0x8d9596); // east hospital pale concrete
  addPatch(-74, 74, 52, 150, 0x7d7061); // south print boulevard warm stone

  // Extended Chang'an Ave asphalt (west & east wings beyond core x=+-74)
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    roughnessMap: textures.asphaltRough,
    roughness: 0.88,
    metalness: 0.05,
  });
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(78, 18), roadMat);
    wing.rotation.x = -Math.PI / 2;
    wing.position.set(side * 112, -0.015, -22);
    wing.receiveShadow = true;
    group.add(wing);

    // Dashed centerline continuation
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe6d69a });
    for (let x = 78; x <= 144; x += 10) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 0.28), lineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(side * x, 0.005, -22);
      group.add(dash);
    }
  }

  // Materials matching core aesthetics
  const redWallMat = new THREE.MeshStandardMaterial({
    color: 0x8a2c24,
    map: textures.redWall,
    bumpMap: textures.redWallBump,
    bumpScale: 0.06,
    roughness: 0.84,
  });
  const hutongMat = new THREE.MeshStandardMaterial({
    color: 0x7c7a74,
    map: textures.hutongBrick,
    bumpMap: textures.hutongBrickBump,
    bumpScale: 0.05,
    roughness: 0.88,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b3d3f, roughness: 0.92 });
  const clinicMat = new THREE.MeshStandardMaterial({
    color: 0xd8dddc,
    map: textures.marble,
    roughness: 0.65,
  });
  const goldRoofMat = new THREE.MeshStandardMaterial({
    color: 0xc29336,
    map: textures.goldTile,
    roughness: 0.55,
  });

  // Render outer district colliders 1:1 from OPEN_WORLD_STATIC_EXTRA (zero drift!)
  const winMat = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.35, metalness: 0.45 });
  for (const box of OPEN_WORLD_STATIC_EXTRA) {
    if (box.tankOnly) continue;
    const w = box.maxX - box.minX;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) / 2;
    const cz = (box.minZ + box.maxZ) / 2;
    const mat =
      box.kind === 'city_wall'
        ? redWallMat
        : box.kind === 'memorial_hall'
          ? clinicMat
          : hutongMat;
    const building = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, box.height, d), mat);
    mesh.position.set(0, box.height / 2, 0);
    mesh.castShadow = box.id.includes('gate') || box.id.includes('clinic');
    mesh.receiveShadow = true;
    building.add(mesh);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.36, 0.72, d + 0.36),
      box.kind === 'city_wall' ? goldRoofMat : roofMat,
    );
    cap.position.set(0, box.height + 0.24, 0);
    building.add(cap);

    // Subtle facade windows on non-wall buildings so street edges never look blank
    if (box.kind !== 'city_wall' && w >= 12 && box.height >= 5.5) {
      const cols = Math.min(5, Math.max(2, Math.floor(w / 6)));
      const rows = box.height >= 8.5 ? 2 : 1;
      for (let r = 0; r < rows; r++) {
        const wy = rows === 2 ? 2.8 + r * 3.1 : Math.min(3.2, box.height * 0.52);
        for (let c = 0; c < cols; c++) {
          const wx = (c - (cols - 1) / 2) * (w / (cols + 0.6));
          const winF = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.85, 0.14), winMat);
          winF.position.set(wx, wy, d / 2 + 0.03);
          const winB = winF.clone();
          winB.position.z = -d / 2 - 0.03;
          building.add(winF, winB);
        }
      }
    }

    building.position.set(cx, 0, cz);
    registerCull(building, cx, cz, 145);
  }

  // Distinct Chinese landmark signs for immediate spatial orientation
  const signs: Array<{ text: string; bg: string; fg: string; x: number; y: number; z: number; ry: number }> = [
    { text: '西胡同安全屋 · 休整存档', bg: '#213a31', fg: '#7ae2b8', x: -107, y: 3.4, z: 51.2, ry: 0 },
    { text: '东街后巷安全屋 · 休整存档', bg: '#213a31', fg: '#7ae2b8', x: 109, y: 3.4, z: 64.5, ry: 0 },
    { text: '✚ 东街社区急救站', bg: '#f4f6f6', fg: '#b8322a', x: 108, y: 5.8, z: 24.4, ry: 0 },
    { text: '南城油印作坊', bg: '#3e2d20', fg: '#f0be59', x: -44, y: 4.6, z: 73.6, ry: Math.PI },
    { text: '南门茶馆联络站', bg: '#3e2d20', fg: '#f0be59', x: 44, y: 4.6, z: 73.6, ry: Math.PI },
    { text: '西郊公交枢纽', bg: '#1e324a', fg: '#9cc7f5', x: -114, y: 4.6, z: -31.9, ry: 0 },
    { text: '东郊公交枢纽', bg: '#1e324a', fg: '#9cc7f5', x: 114, y: 4.6, z: -31.9, ry: 0 },
    { text: '南门牌坊', bg: '#70221c', fg: '#f0d48a', x: 0, y: 7.4, z: 139.6, ry: Math.PI },
  ];
  for (const s of signs) {
    const sign = makeDistrictSign(s.text, s.bg, s.fg);
    sign.position.set(s.x, s.y, s.z);
    sign.rotation.y = s.ry;
    registerCull(sign, s.x, s.z, 110);
  }

  // Subtle glowing ground beacons for safehouses & clinic (always readable at night/dusk)
  for (const sh of OPEN_WORLD_SAFEHOUSES) {
    const color = sh.kind === 'clinic' ? 0x62d4ff : 0x5eead4;
    const beaconGroup = new THREE.Group();
    beaconGroup.position.set(sh.x, 0.06, sh.z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.9, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 3.2, 8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25 }),
    );
    pillar.position.y = 1.6;
    beaconGroup.add(ring, pillar);
    registerCull(beaconGroup, sh.x, sh.z, 110);
  }

  // Load real CC0 scenery vehicles (ambulance, bus, truck, sedan) into outer districts
  for (const item of OPEN_WORLD_SCENERY_VEHICLES) {
    const holder = new THREE.Group();
    holder.position.set(item.x, 0, item.z);
    holder.rotation.y = item.yaw;
    registerCull(holder, item.x, item.z, 92);
    void loadOptionalModel(item.model).then((sceneObj) => {
      if (!sceneObj) return;
      if (item.model === 'ambulance' || item.model === 'sedan') {
        sceneObj.rotation.y = Math.PI;
      }
      sceneObj.scale.setScalar(item.scale);
      sceneObj.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = false;
          o.receiveShadow = true;
        }
      });
      holder.add(sceneObj);
    });
  }

  const updateCulling = (playerX: number, playerZ: number) => {
    if (!group.visible) return;
    for (const c of cullItems) {
      const dx = c.x - playerX;
      const dz = c.z - playerZ;
      c.obj.visible = dx * dx + dz * dz <= c.maxDist * c.maxDist;
    }
  };

  return {
    group,
    setEnabled: (enabled: boolean) => {
      group.visible = enabled;
    },
    updateCulling,
  };
}
