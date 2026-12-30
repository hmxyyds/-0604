import type * as THREE from 'three';

export type ModelAssetKey =
  | 'student'
  | 'guard'
  | 'baton_prop'
  | 'citizen'
  | 'citizen_female'
  | 'apc'
  | 'tank'
  | 'bicycle'
  | 'tree'
  | 'tent'
  | 'street_lamp'
  | 'barricade'
  | 'truck'
  | 'bus'
  | 'megaphone'
  | 'banner'
  | 'trash_bin'
  | 'bench'
  | 'traffic_cone'
  | 'huabiao'
  | 'subway_entrance'
  | 'poster_wall'
  | 'ambulance'
  | 'van'
  | 'sedan';

export interface LoadedGltfAsset {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

export const MODEL_URLS: Record<ModelAssetKey, string> = {
  student: './models/student.glb',
  guard: './models/guard.glb',
  baton_prop: './models/baton.glb',
  citizen: './models/citizen.glb',
  citizen_female: './models/citizen_female.glb',
  apc: './models/apc.glb',
  tank: './models/tank.glb',
  bicycle: './models/bicycle.glb',
  tree: './models/tree.glb',
  tent: './models/tent.glb',
  street_lamp: './models/street_lamp.glb',
  barricade: './models/barricade.glb',
  truck: './models/truck.glb',
  bus: './models/bus.glb',
  megaphone: './models/megaphone.glb',
  banner: './models/banner.glb',
  trash_bin: './models/trash_bin.glb',
  bench: './models/bench.glb',
  traffic_cone: './models/traffic_cone.glb',
  huabiao: './models/huabiao.glb',
  subway_entrance: './models/subway_entrance.glb',
  poster_wall: './models/poster_wall.glb',
  ambulance: './models/ambulance.glb',
  van: './models/van.glb',
  sedan: './models/sedan.glb',
};

const SKINNED_KEYS = new Set<ModelAssetKey>([
  'student',
  'guard',
  'citizen',
  'citizen_female',
  'tank',
]);
const HERO_KEYS = new Set<ModelAssetKey>(['student', 'guard', 'tank', 'bicycle']);
const cache = new Map<ModelAssetKey, Promise<LoadedGltfAsset | null>>();
const settledKeys = new Set<ModelAssetKey>();
const failedKeys = new Set<ModelAssetKey>();
const requestedKeys = new Set<ModelAssetKey>();

const NON_HERO_CONCURRENCY = 4;
let nonHeroActive = 0;
const nonHeroQueue: Array<() => void> = [];

function runNonHeroSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      nonHeroActive += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          nonHeroActive -= 1;
          const next = nonHeroQueue.shift();
          if (next) next();
        });
    };
    if (nonHeroActive < NON_HERO_CONCURRENCY) {
      start();
    } else {
      nonHeroQueue.push(start);
    }
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchGlbBytes(url: string, retries = 2, timeoutMs = 15000): Promise<ArrayBuffer | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        return await res.arrayBuffer();
      }
      // Don't waste retries on permanent 404
      if (res.status === 404) return null;
    } catch {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      await delay(450 * (attempt + 1));
    }
  }
  return null;
}

export function getAssetLoadProgress(): { loaded: number; total: number; failed: number } {
  return { loaded: settledKeys.size, total: requestedKeys.size, failed: failedKeys.size };
}

let loaderPromise: Promise<{
  loader: import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;
  skeletonClone: (obj: THREE.Object3D) => THREE.Object3D;
} | null> | null = null;

async function getConfiguredLoader() {
  if (!loaderPromise) {
    loaderPromise = (async () => {
      try {
        const [{ GLTFLoader }, { MeshoptDecoder }, SkeletonUtils] = await Promise.all([
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          import('three/examples/jsm/libs/meshopt_decoder.module.js'),
          import('three/examples/jsm/utils/SkeletonUtils.js'),
        ]);
        await MeshoptDecoder.ready;
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        return { loader, skeletonClone: SkeletonUtils.clone };
      } catch {
        return null;
      }
    })();
  }
  return loaderPromise;
}

/**
 * Loads a meshopt-compressed glTF (.glb) asset with proper SkeletonUtils cloning
 * for skinned characters/tanks so multiple instances animate independently.
 * Hero assets download in parallel with decoder init and bypass the prop queue.
 */
export async function loadGltfAsset(key: ModelAssetKey): Promise<LoadedGltfAsset | null> {
  const url = MODEL_URLS[key];
  requestedKeys.add(key);
  let pending = cache.get(key);
  if (!pending) {
    const execLoad = async (): Promise<LoadedGltfAsset | null> => {
      // Kick off raw GLB download in parallel with GLTFLoader/Meshopt WASM initialization
      const [buf, ctx] = await Promise.all([fetchGlbBytes(url), getConfiguredLoader()]);
      if (!buf || !ctx) {
        failedKeys.add(key);
        settledKeys.add(key);
        return null;
      }
      const basePath = url.slice(0, url.lastIndexOf('/') + 1);
      return new Promise<LoadedGltfAsset | null>((resolve) => {
        try {
          ctx.loader.parse(
            buf,
            basePath,
            (gltf) => {
              gltf.scene.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  child.castShadow = true;
                  child.receiveShadow = true;
                }
              });
              settledKeys.add(key);
              resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
            },
            () => {
              failedKeys.add(key);
              settledKeys.add(key);
              resolve(null);
            },
          );
        } catch {
          failedKeys.add(key);
          settledKeys.add(key);
          resolve(null);
        }
      });
    };

    pending = HERO_KEYS.has(key) ? execLoad() : runNonHeroSlot(execLoad);
    cache.set(key, pending);
  }

  const base = await pending;
  if (!base) return null;
  const ctx = await getConfiguredLoader();
  if (!ctx) return null;
  const cloned = SKINNED_KEYS.has(key) ? ctx.skeletonClone(base.scene) : base.scene.clone(true);
  return { scene: cloned, animations: base.animations };
}

export async function loadOptionalModel(key: ModelAssetKey): Promise<THREE.Object3D | null> {
  const res = await loadGltfAsset(key);
  return res ? res.scene : null;
}

let heroBarrier: Promise<void> | null = null;

/**
 * Starts loading critical hero models (student, guard, tank, bicycle) immediately
 * so they win the browser HTTP connection pool before props or 2K cinema textures.
 */
export function preloadHeroModels(): Promise<void> {
  if (!heroBarrier) {
    const heroKeys: ModelAssetKey[] = ['student', 'guard', 'tank', 'bicycle'];
    heroBarrier = Promise.all(heroKeys.map((k) => loadGltfAsset(k))).then(() => undefined);
  }
  return heroBarrier;
}

export function waitForHeroModels(timeoutMs = 8000): Promise<void> {
  const gate = heroBarrier ?? preloadHeroModels();
  const timer = new Promise<void>((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
  return Promise.race([gate, timer]);
}
