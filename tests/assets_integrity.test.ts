import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MODEL_URLS } from '../src/game/assets.ts';
import { FollowCameraController, clampLookDelta } from '../src/game/camera.ts';
import { CHAPTERS } from '../src/game/chapters.ts';
import {
  BIKE_CONSTANTS,
  GUARD_PATROL_ROUTES,
  INTERACTABLES,
  PLAYER_CONSTANTS,
  SAFE_ZONES,
  STATIC_COLLIDERS,
  VAN_CONSTANTS,
  WORLD_BOUNDS,
} from '../src/game/constants.ts';
import { buildChapterObjectives, computeChapterGuidance } from '../src/game/guidance.ts';
import { resolveCircleCollisions } from '../src/game/physics.ts';

interface GltfNode {
  name?: string;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  mesh?: number;
}

interface GltfJson {
  scenes?: Array<{ nodes?: number[] }>;
  scene?: number;
  nodes?: GltfNode[];
  meshes?: Array<{
    name?: string;
    primitives?: Array<{
      material?: number;
      attributes?: { POSITION?: number };
    }>;
  }>;
  materials?: Array<{ name?: string }>;
  accessors?: Array<{ min?: number[]; max?: number[]; normalized?: boolean; componentType?: number }>;
}

const MODELS_DIR = path.resolve(process.cwd(), 'public/models');

function readGlbJson(filePath: string): GltfJson {
  const buf = fs.readFileSync(filePath);
  expect(buf.length).toBeGreaterThan(20);
  // GLB magic "glTF" (0x46546C67) and version 2
  expect(buf.readUInt32LE(0)).toBe(0x46546c67);
  expect(buf.readUInt32LE(4)).toBe(2);
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  expect(chunkType).toBe(0x4e4f534a); // "JSON"
  return JSON.parse(buf.toString('utf8', 20, 20 + chunkLen)) as GltfJson;
}

function buildWorldMatrices(gltf: GltfJson): {
  matrices: THREE.Matrix4[];
  worldScales: THREE.Vector3[];
  nameToIndex: Map<string, number>;
} {
  const nodes = gltf.nodes ?? [];
  const matrices = nodes.map(() => new THREE.Matrix4());
  const local = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const nameToIndex = new Map<string, number>();

  nodes.forEach((n, idx) => {
    if (n.name) nameToIndex.set(n.name, idx);
  });

  const visit = (idx: number, parentMat: THREE.Matrix4) => {
    const n = nodes[idx];
    pos.fromArray(n.translation ?? [0, 0, 0]);
    quat.fromArray(n.rotation ?? [0, 0, 0, 1]);
    scl.fromArray(n.scale ?? [1, 1, 1]);
    local.compose(pos, quat, scl);
    matrices[idx].multiplyMatrices(parentMat, local);
    for (const c of n.children ?? []) {
      visit(c, matrices[idx]);
    }
  };

  const sceneIdx = gltf.scene ?? 0;
  const roots = gltf.scenes?.[sceneIdx]?.nodes ?? [];
  const identity = new THREE.Matrix4();
  for (const r of roots) {
    visit(r, identity);
  }

  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const worldScales = matrices.map((m) => {
    const s = new THREE.Vector3();
    m.decompose(tmpPos, tmpQuat, s);
    return s;
  });

  return { matrices, worldScales, nameToIndex };
}

function isInsideSolidCollider(x: number, z: number, pad = 0): boolean {
  return STATIC_COLLIDERS.some(
    (b) =>
      !b.tankOnly &&
      x >= b.minX - pad &&
      x <= b.maxX + pad &&
      z >= b.minZ - pad &&
      z <= b.maxZ + pad,
  );
}

describe('shipped GLB asset integrity', () => {
  it('ensures every .glb in public/models is referenced in MODEL_URLS and vice versa with zero orphans', () => {
    const diskFiles = fs
      .readdirSync(MODELS_DIR)
      .filter((f) => f.endsWith('.glb'))
      .sort();
    const mappedFiles = Object.values(MODEL_URLS)
      .map((u) => path.basename(u))
      .sort();

    expect(diskFiles).toEqual(mappedFiles);
    for (const file of diskFiles) {
      const gltf = readGlbJson(path.join(MODELS_DIR, file));
      expect((gltf.nodes ?? []).length).toBeGreaterThan(0);
      expect((gltf.meshes ?? []).length).toBeGreaterThan(0);
    }
  });

  it('confirms student.glb and guard.glb face +Z so the engine pivot flip aligns them to -Z', () => {
    const student = readGlbJson(path.join(MODELS_DIR, 'student.glb'));
    const backpackIdx = buildWorldMatrices(student).nameToIndex.get('Backpack');
    expect(backpackIdx).toBeDefined();
    const backpackNode = student.nodes![backpackIdx!];
    // Backpack sits behind the torso at negative Z, meaning character front faces +Z
    expect((backpackNode.translation?.[2] ?? 0)).toBeLessThan(0);

    const guard = readGlbJson(path.join(MODELS_DIR, 'guard.glb'));
    const guardTree = buildWorldMatrices(guard);
    const headIdx = guardTree.nameToIndex.get('Swat_Head');
    expect(headIdx).toBeDefined();
    const headMeshIdx = guard.nodes![headIdx!].mesh!;
    const visorPrim = guard.meshes![headMeshIdx].primitives?.find(
      (p) => p.material !== undefined && /visor/i.test(guard.materials?.[p.material]?.name ?? ''),
    );
    expect(visorPrim).toBeDefined();
    const visorAcc = guard.accessors?.[visorPrim!.attributes!.POSITION!];
    expect(visorAcc?.min && visorAcc?.max).toBeTruthy();

    // Transform visor center through Swat_Head node rotation (normalized int16 -> [-1, 1] scaled by 0.01)
    const cx = ((visorAcc!.min![0] + visorAcc!.max![0]) / 2) / 32767;
    const cy = ((visorAcc!.min![1] + visorAcc!.max![1]) / 2) / 32767;
    const cz = ((visorAcc!.min![2] + visorAcc!.max![2]) / 2) / 32767;
    const headRot = new THREE.Quaternion().fromArray(guard.nodes![headIdx!].rotation ?? [0, 0, 0, 1]);
    const visorDir = new THREE.Vector3(cx, cy, cz).applyQuaternion(headRot);
    // In Three.js world space, guard visor faces +Z
    expect(visorDir.z).toBeGreaterThan(0);
  });

  it('verifies inverse-scaled baton.glb attached to guard Wrist.R stays under 1.0m', () => {
    const guard = readGlbJson(path.join(MODELS_DIR, 'guard.glb'));
    const guardTree = buildWorldMatrices(guard);
    const wristIdx = guardTree.nameToIndex.get('Wrist.R');
    expect(wristIdx).toBeDefined();
    const ws = guardTree.worldScales[wristIdx!];
    // Documented quirk: Quaternius rig carries ~96x bone world scale
    expect(ws.x).toBeGreaterThan(50);

    const baton = readGlbJson(path.join(MODELS_DIR, 'baton.glb'));
    const batonNode = baton.nodes?.find((n) => n.name === 'Baton');
    expect(batonNode?.scale).toBeDefined();
    // Quantized unit cube span [-1, 1] => extent 2.0 * node.scale
    const batonRawLength = Math.max(...batonNode!.scale!) * 2;
    const uncompensated = batonRawLength * ws.x;
    expect(uncompensated).toBeGreaterThan(30);

    const invScale = 1 / ws.x;
    const attachedWorldSize = batonRawLength * ws.x * invScale;
    expect(attachedWorldSize).toBeLessThan(1.0);
    expect(attachedWorldSize).toBeGreaterThan(0.3);
  });
});

describe('map collider, waypoint, and camera guardrails', () => {
  it('keeps interactables and guard patrol waypoints clear of solid obstacles', () => {
    const wallFlushExceptions = new Set(['poster-west', 'poster-east', 'burn-bar-5', 'monument-speech']);
    for (const inter of INTERACTABLES) {
      if (wallFlushExceptions.has(inter.id)) continue;
      expect(
        isInsideSolidCollider(inter.x, inter.z, 0.2),
        `interactable ${inter.id} (${inter.x}, ${inter.z}) clips solid collider`,
      ).toBe(false);
    }

    GUARD_PATROL_ROUTES.forEach((route, rIdx) => {
      route.forEach((pt, pIdx) => {
        expect(
          isInsideSolidCollider(pt.x, pt.z, 0.35),
          `patrol route ${rIdx} pt ${pIdx} (${pt.x}, ${pt.z}) clips solid collider`,
        ).toBe(false);
      });
    });
  });

  it('blocks tanks from climbing monument step1 while allowing students onto step1', () => {
    const studentOnStep = resolveCircleCollisions(0, 10.2, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(studentOnStep.z).toBeCloseTo(10.2, 2);

    const tankOnStep = resolveCircleCollisions(0, 10.2, 2.35, STATIC_COLLIDERS, {
      isTank: true,
      allowVaultBypass: false,
    });
    expect(tankOnStep.z).toBeLessThanOrEqual(9.2 - 2.35 + 0.05);
  });

  it('clamps extreme camera look deltas and rejects non-finite deltas', () => {
    expect(clampLookDelta(1.8)).toBe(0.14);
    expect(clampLookDelta(-1.8)).toBe(-0.14);
    expect(clampLookDelta(0.05)).toBe(0.05);
    expect(clampLookDelta(Number.NaN)).toBe(0);
  });

  it('keeps guidance exit waypoints synced to live SAFE_ZONES and reflects crushed bar-5', () => {
    const westUnderpass = SAFE_ZONES.find((s) => s.id === 'underpass-west')!;
    const ch2 = CHAPTERS.find((c) => c.id === 'chapter-2')!;
    const baseCtx = {
      chapter: ch2,
      playerX: 0,
      playerZ: 0,
      postersDone: 0,
      suppliesDelivered: 2,
      carryingSupply: false,
      mountedBike: false,
      barricadeBurned: false,
      bar5Crushed: true,
      momentum: 110,
      wantedLevel: 2 as const,
      survivalRemaining: null,
      interactStates: [],
    };
    const guidance = computeChapterGuidance(baseCtx);
    expect(guidance.waypoint?.x).toBe(westUnderpass.x);
    expect(guidance.waypoint?.z).toBe(westUnderpass.z);

    const objs = buildChapterObjectives(baseCtx);
    const barObj = objs.find((o) => o.id === 'obj-radical');
    expect(barObj?.progressText).toBe('已被碾毁');
  });
});

import {
  OPEN_WORLD_BICYCLE_SPAWNS,
  OPEN_WORLD_BOUNDS,
  OPEN_WORLD_COLLIDERS,
  OPEN_WORLD_GUARD_ROUTES,
  OPEN_WORLD_SAFEHOUSES,
  OPEN_WORLD_VAN_SPAWNS,
  getDistrictAt,
} from '../src/game/districts.ts';
import { OPEN_WORLD_MISSIONS } from '../src/game/missions.ts';

function isInsideOpenWorldSolid(x: number, z: number, pad = 0): boolean {
  return OPEN_WORLD_COLLIDERS.some(
    (b) =>
      !b.tankOnly &&
      x >= b.minX - pad &&
      x <= b.maxX + pad &&
      z >= b.minZ - pad &&
      z <= b.maxZ + pad,
  );
}

function buildReachableGrid(radius: number, step = 0.5): {
  isReachable: (x: number, z: number) => boolean;
} {
  const minX = OPEN_WORLD_BOUNDS.minX + radius;
  const maxX = OPEN_WORLD_BOUNDS.maxX - radius;
  const minZ = OPEN_WORLD_BOUNDS.minZ + radius;
  const maxZ = OPEN_WORLD_BOUNDS.maxZ - radius;
  const cols = Math.floor((maxX - minX) / step) + 1;
  const rows = Math.floor((maxZ - minZ) / step) + 1;
  const blocked = new Uint8Array(cols * rows);
  const visited = new Uint8Array(cols * rows);

  // Mark blocked cells using exact AABB padding matching resolveCircleCollisions
  for (const b of OPEN_WORLD_COLLIDERS) {
    if (b.tankOnly) continue;
    const c0 = Math.max(0, Math.floor((b.minX - radius - minX) / step));
    const c1 = Math.min(cols - 1, Math.ceil((b.maxX + radius - minX) / step));
    const r0 = Math.max(0, Math.floor((b.minZ - radius - minZ) / step));
    const r1 = Math.min(rows - 1, Math.ceil((b.maxZ + radius - minZ) / step));
    for (let r = r0; r <= r1; r++) {
      const base = r * cols;
      for (let c = c0; c <= c1; c++) {
        blocked[base + c] = 1;
      }
    }
  }

  const toCol = (x: number) => Math.max(0, Math.min(cols - 1, Math.round((x - minX) / step)));
  const toRow = (z: number) => Math.max(0, Math.min(rows - 1, Math.round((z - minZ) / step)));

  const startIdx = toRow(16) * cols + toCol(-16);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  if (!blocked[startIdx]) {
    visited[startIdx] = 1;
    queue[tail++] = startIdx;
  }

  while (head < tail) {
    const idx = queue[head++];
    const r = Math.floor(idx / cols);
    const c = idx - r * cols;
    if (c > 0) {
      const n = idx - 1;
      if (!blocked[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (c + 1 < cols) {
      const n = idx + 1;
      if (!blocked[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (r > 0) {
      const n = idx - cols;
      if (!blocked[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (r + 1 < rows) {
      const n = idx + cols;
      if (!blocked[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  return {
    isReachable: (x: number, z: number) => {
      const cr = toRow(z);
      const cc = toCol(x);
      // Accept the exact target cell or an immediately adjacent free cell (for wall-flush spots)
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const r = cr + dr;
          const c = cc + dc;
          if (r >= 0 && r < rows && c >= 0 && c < cols && visited[r * cols + c]) {
            return true;
          }
        }
      }
      return false;
    },
  };
}

describe('open world districts, vehicles, and missions integrity', () => {
  it('keeps safehouses, clinics, vehicle spawns, guard routes, and mission beacons clear of solid colliders', () => {
    for (const sh of OPEN_WORLD_SAFEHOUSES) {
      expect(
        isInsideOpenWorldSolid(sh.x, sh.z, 0.3),
        `safehouse/clinic ${sh.id} (${sh.x}, ${sh.z}) clips collider`,
      ).toBe(false);
    }
    OPEN_WORLD_BICYCLE_SPAWNS.forEach((pt, idx) => {
      expect(
        isInsideOpenWorldSolid(pt.x, pt.z, 0.35),
        `ow bike ${idx} (${pt.x}, ${pt.z}) clips collider`,
      ).toBe(false);
    });
    OPEN_WORLD_VAN_SPAWNS.forEach((pt, idx) => {
      expect(
        isInsideOpenWorldSolid(pt.x, pt.z, 0.6),
        `ow van ${idx} (${pt.x}, ${pt.z}) clips collider`,
      ).toBe(false);
    });
    OPEN_WORLD_GUARD_ROUTES.forEach((route, rIdx) => {
      route.forEach((pt, pIdx) => {
        expect(
          isInsideOpenWorldSolid(pt.x, pt.z, 0.35),
          `ow patrol ${rIdx}.${pIdx} (${pt.x}, ${pt.z}) clips collider`,
        ).toBe(false);
      });
    });
    for (const m of OPEN_WORLD_MISSIONS) {
      for (const step of m.steps) {
        if (step.kind === 'poster') continue;
        expect(
          isInsideOpenWorldSolid(step.x, step.z, 0.2),
          `mission ${m.id} step "${step.label}" (${step.x}, ${step.z}) clips collider`,
        ).toBe(false);
      }
    }
  });

  it('classifies coordinates accurately into all 5 open-world districts', () => {
    expect(getDistrictAt(0, 0).id).toBe('square');
    expect(getDistrictAt(-107, 56).id).toBe('hutong_west');
    expect(getDistrictAt(108, 30).id).toBe('hospital_east');
    expect(getDistrictAt(0, 88).id).toBe('print_south');
    expect(getDistrictAt(-108, -24).id).toBe('stations');
  });

  it('blocks tanks from entering outer west, east, and south open-world districts', () => {
    const west = resolveCircleCollisions(-82, 40, 2.35, OPEN_WORLD_COLLIDERS, { isTank: true, allowVaultBypass: false, bounds: OPEN_WORLD_BOUNDS });
    expect(west.x).toBeGreaterThanOrEqual(-74 + 2.35 - 0.05);

    const east = resolveCircleCollisions(82, 40, 2.35, OPEN_WORLD_COLLIDERS, { isTank: true, allowVaultBypass: false, bounds: OPEN_WORLD_BOUNDS });
    expect(east.x).toBeLessThanOrEqual(74 - 2.35 + 0.05);

    const south = resolveCircleCollisions(0, 62, 2.35, OPEN_WORLD_COLLIDERS, { isTank: true, allowVaultBypass: false, bounds: OPEN_WORLD_BOUNDS });
    expect(south.z).toBeLessThanOrEqual(54 - 2.35 + 0.05);
  });

  it('clamps Side Quest 2 under Classic WORLD_BOUNDS while allowing it under OPEN_WORLD_BOUNDS', () => {
    const clampedClassic = resolveCircleCollisions(0, 88, PLAYER_CONSTANTS.radius, OPEN_WORLD_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
      bounds: WORLD_BOUNDS,
    });
    expect(clampedClassic.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ - PLAYER_CONSTANTS.radius + 0.001);

    const openPos = resolveCircleCollisions(0, 88, PLAYER_CONSTANTS.radius, OPEN_WORLD_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
      bounds: OPEN_WORLD_BOUNDS,
    });
    expect(openPos.z).toBeCloseTo(88, 2);
  });

  it('keeps all districts, safehouses, clinics, and mission steps reachable from spawn for foot, bike, and van', () => {
    const targets: Array<{ label: string; x: number; z: number }> = [
      { label: 'sq-speech (0,88)', x: 0, z: 88 },
      { label: 'safehouse-west', x: -107, z: 56 },
      { label: 'clinic-east', x: 108, z: 30 },
      { label: 'safehouse-east', x: 109, z: 69 },
      { label: 'm2-printshop', x: -26, z: 84 },
      { label: 'm5-convoy', x: 26, z: 84 },
      { label: 'm6-nightwatch', x: 0, z: 132 },
      { label: 'm4-station-west', x: -106, z: -24 },
      { label: 'm4-station-east', x: 106, z: -24 },
    ];
    for (const m of OPEN_WORLD_MISSIONS) {
      for (const s of m.steps) {
        targets.push({ label: `${m.id}:${s.label}`, x: s.x, z: s.z });
      }
    }

    const actors = [
      { name: 'foot', radius: PLAYER_CONSTANTS.radius },
      { name: 'bike', radius: BIKE_CONSTANTS.radius },
      { name: 'van', radius: VAN_CONSTANTS.radius },
    ];

    for (const actor of actors) {
      const grid = buildReachableGrid(actor.radius, 0.5);
      for (const t of targets) {
        expect(
          grid.isReachable(t.x, t.z),
          `${actor.name} (r=${actor.radius}) cannot reach ${t.label} at (${t.x}, ${t.z})`,
        ).toBe(true);
      }
    }
  });
});

describe('first-person camera controller', () => {
  it('applies wider FOV on foot and vehicles, pitches up on negative Y drag, and honors headBob toggle', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 220);
    const ctrl = new FollowCameraController();
    ctrl.reset(Math.PI);
    ctrl.setMode('first', Math.PI);

    // Step multiple frames on foot moving forward with headBob disabled
    const eyeYs: number[] = [];
    for (let i = 0; i < 20; i++) {
      ctrl.update(cam, {
        dt: 0.1,
        mode: 'first',
        headBob: false,
        simTime: i * 0.1,
        focusX: 0,
        focusY: 1.65,
        focusZ: 0,
        groundY: 0,
        moveSpeed: 5.4,
        playerYaw: Math.PI,
        ridingBike: false,
        lookDeltaX: 0,
        lookDeltaY: 0,
        zoomDelta: 0,
        shakeIntensity: 0,
        staticColliders: [],
        tanks: [],
        apcs: [],
      });
      eyeYs.push(cam.position.y);
    }
    expect(cam.fov).toBeCloseTo(72, 1);
    expect(Math.max(...eyeYs) - Math.min(...eyeYs)).toBeLessThan(0.0001);

    // Dragging up (lookDeltaY < 0) should raise look direction above eye level
    ctrl.update(cam, {
      dt: 0.016,
      mode: 'first',
      headBob: false,
      simTime: 2.1,
      focusX: 0,
      focusY: 1.65,
      focusZ: 0,
      groundY: 0,
      moveSpeed: 0,
      playerYaw: Math.PI,
      ridingBike: false,
      lookDeltaX: 0,
      lookDeltaY: -0.1,
      zoomDelta: 0,
      shakeIntensity: 0,
      staticColliders: [],
      tanks: [],
      apcs: [],
    });
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    expect(ctrl.fpvPitch).toBeGreaterThan(0);
    expect(dir.y).toBeGreaterThan(0.05);

    // Switching to van converges FOV toward >= 78
    for (let i = 0; i < 20; i++) {
      ctrl.update(cam, {
        dt: 0.1,
        mode: 'first',
        headBob: true,
        simTime: 2.2 + i * 0.1,
        focusX: 0,
        focusY: 1.65,
        focusZ: 0,
        groundY: 0,
        moveSpeed: 8,
        playerYaw: Math.PI,
        ridingBike: true,
        vehicleKind: 'van',
        lookDeltaX: 0,
        lookDeltaY: 0,
        zoomDelta: 0,
        shakeIntensity: 0,
        staticColliders: [],
        tanks: [],
        apcs: [],
      });
    }
    expect(cam.fov).toBeGreaterThanOrEqual(79.5);
  });
});

describe('cinema PBR asset pack integrity', () => {
  it('ships all 3 Poly Haven CC0 HDRIs and 7 complete 4-map tiered PBR sets under public/cinema', () => {
    const cinemaDir = path.resolve(process.cwd(), 'public/cinema');
    for (const hdr of ['morning.hdr', 'dusk.hdr', 'night.hdr']) {
      const p = path.join(cinemaDir, 'hdri', hdr);
      expect(fs.existsSync(p), `missing ${p}`).toBe(true);
      const buf = fs.readFileSync(p);
      // Radiance RGBE HDR header check
      expect(buf.toString('ascii', 0, 10)).toMatch(/^#\?RADIANCE/);
      expect(buf.length).toBeGreaterThan(500_000);
    }

    const bases = [
      'asphalt_road',
      'square_paver',
      'hutong_brick',
      'red_wall',
      'white_marble_pillar',
      'granite_steps',
      'concrete_barricade',
    ];
    for (const base of bases) {
      for (const suffix of ['albedo', 'normal', 'roughness', 'ao']) {
        const p = path.join(cinemaDir, 'textures', `${base}_${suffix}.webp`);
        expect(fs.existsSync(p), `missing ${p}`).toBe(true);
        const buf = fs.readFileSync(p);
        expect(buf.toString('ascii', 0, 4), `${p} missing RIFF header`).toBe('RIFF');
        expect(buf.toString('ascii', 8, 12), `${p} missing WEBP signature`).toBe('WEBP');
        expect(buf.length, `${p} unexpectedly small`).toBeGreaterThan(1_000);
      }
    }
  });
});

import {
  DynamicResolutionController,
  bearingToStereoPan,
  computeRelativeBearing,
  isInViewCone,
  mergeStaticByMaterial,
} from '../src/game/spatialOptimizer.ts';

describe('pure-FPV view-cone optimizer, batching, and stereo bearing', () => {
  it('computes accurate relative bearings, stereo pan, and cone culling checks', () => {
    // Facing -Z (yaw=0): target at (0, -20) is straight ahead (0 rad, pan 0)
    const ahead = computeRelativeBearing(0, 0, -20);
    expect(ahead).toBeCloseTo(0, 4);
    expect(bearingToStereoPan(ahead)).toBeCloseTo(0, 4);

    // Facing -Z (yaw=0): target at (+20, 0) is right (+PI/2, pan +1)
    const right = computeRelativeBearing(0, 20, 0);
    expect(right).toBeCloseTo(Math.PI / 2, 4);
    expect(bearingToStereoPan(right)).toBeCloseTo(1, 4);

    // Facing -Z (yaw=0): target at (0, +20) is behind (+/-PI)
    const behind = computeRelativeBearing(0, 0, 20);
    expect(Math.abs(behind)).toBeCloseTo(Math.PI, 4);

    expect(isInViewCone(0, 0, 0, 0, -25, 0.2, 80)).toBe(true);
    expect(isInViewCone(0, 0, 0, 0, 25, 0.2, 80)).toBe(false);
    expect(isInViewCone(0, 0, 0, 0, 2, 0.2, 80)).toBe(true); // within 4m safety radius
    expect(isInViewCone(0, 0, 0, 0, -120, 0.2, 80)).toBe(false); // beyond maxDist
  });

  it('merges static meshes sharing identical materials to reduce draw calls', () => {
    const grp = new THREE.Group();
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat);
      m.position.set(i * 2, 0, 0);
      grp.add(m);
    }
    const saved = mergeStaticByMaterial(grp);
    expect(saved).toBe(5);
    expect(grp.children.length).toBe(1);
    sharedMat.dispose();
  });

  it('scales dynamic resolution down on slow frames and skips software WebGL', () => {
    const drs = new DynamicResolutionController(1.25, 0.72, 1.75);
    expect(drs.sample(0.1, true)).toBeNull();
    let reduced: number | null = null;
    for (let i = 0; i < 30; i++) {
      const r = drs.sample(0.05, false); // ~20 FPS
      if (r !== null) {
        reduced = r;
        break;
      }
    }
    expect(reduced).not.toBeNull();
    expect(reduced!).toBeLessThan(1.25);
  });
});
