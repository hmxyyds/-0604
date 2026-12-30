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
const cache = new Map<ModelAssetKey, Promise<LoadedGltfAsset | null>>();
const settledKeys = new Set<ModelAssetKey>();
const requestedKeys = new Set<ModelAssetKey>();

export function getAssetLoadProgress(): { loaded: number; total: number } {
  return { loaded: settledKeys.size, total: requestedKeys.size };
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
 */
export async function loadGltfAsset(key: ModelAssetKey): Promise<LoadedGltfAsset | null> {
  const url = MODEL_URLS[key];
  requestedKeys.add(key);
  let pending = cache.get(key);
  if (!pending) {
    pending = (async () => {
      const ctx = await getConfiguredLoader();
      if (!ctx) {
        settledKeys.add(key);
        return null;
      }
      return new Promise<LoadedGltfAsset | null>((resolve) => {
        ctx.loader.load(
          url,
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
          undefined,
          () => {
            settledKeys.add(key);
            resolve(null);
          },
        );
      });
    })();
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

export function waitForHeroModels(timeoutMs = 2600): Promise<void> {
  const gate = heroBarrier ?? preloadHeroModels();
  const timer = new Promise<void>((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
  return Promise.race([gate, timer]);
}
