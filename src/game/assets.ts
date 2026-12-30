import type * as THREE from 'three';

/**
 * Optional glTF (.glb) asset swap registry.
 * Place optimized .glb files under public/models/ and map their keys here
 * to replace procedural realistic meshes without changing gameplay code.
 */
export const OPTIONAL_MODEL_URLS: Partial<Record<ModelAssetKey, string>> = {
  // Example future upgrades:
  // student: './models/student.glb',
  // tank: './models/tank.glb',
  // apc: './models/apc.glb',
};

export type ModelAssetKey =
  | 'student'
  | 'citizen'
  | 'guard'
  | 'baton'
  | 'apc'
  | 'tank';

const cache = new Map<string, Promise<THREE.Object3D | null>>();

/**
 * Loads an optional external .glb asset if configured, returning a cloned Object3D
 * or null so the caller seamlessly falls back to its procedural realistic model.
 */
export async function loadOptionalModel(key: ModelAssetKey): Promise<THREE.Object3D | null> {
  const url = OPTIONAL_MODEL_URLS[key];
  if (!url) return null;

  let pending = cache.get(url);
  if (!pending) {
    pending = (async () => {
      try {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const loader = new GLTFLoader();
        return await new Promise<THREE.Object3D | null>((resolve) => {
          loader.load(
            url,
            (gltf) => {
              gltf.scene.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  child.castShadow = true;
                  child.receiveShadow = true;
                }
              });
              resolve(gltf.scene);
            },
            undefined,
            () => resolve(null),
          );
        });
      } catch {
        return null;
      }
    })();
    cache.set(url, pending);
  }

  const base = await pending;
  return base ? base.clone(true) : null;
}
