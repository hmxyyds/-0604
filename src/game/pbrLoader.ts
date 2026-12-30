import * as THREE from 'three';
import { type ModelAssetKey, loadGltfAsset } from './assets.ts';

export interface PbrMaterialTarget {
  material: THREE.MeshStandardMaterial;
  baseName: string;
  repeatX: number;
  repeatY: number;
  normalScale?: number;
  skipNormalOnLow?: boolean;
  loadedNormal?: THREE.Texture | null;
}

const texLoader = new THREE.TextureLoader();

function loadOne(
  url: string,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = 4;
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

export function upgradeMaterialsWithWebp(
  targets: PbrMaterialTarget[],
  useNormals: boolean,
): void {
  for (const t of targets) {
    const prefix = `./textures/${t.baseName}`;
    void Promise.all([
      loadOne(`${prefix}_albedo.webp`, t.repeatX, t.repeatY, true),
      loadOne(`${prefix}_normal.webp`, t.repeatX, t.repeatY, false),
      loadOne(`${prefix}_roughness.webp`, t.repeatX, t.repeatY, false),
    ]).then(([albedo, normal, rough]) => {
      if (albedo) t.material.map = albedo;
      if (rough) t.material.roughnessMap = rough;
      if (normal) {
        t.loadedNormal = normal;
        if (useNormals || !t.skipNormalOnLow) {
          t.material.normalMap = normal;
          const s = t.normalScale ?? 0.65;
          t.material.normalScale.set(s, s);
        }
      }
      t.material.bumpMap = null;
      t.material.needsUpdate = true;
    });
  }
}

export interface SkyboxPair {
  dawn: THREE.Texture | null;
  dusk: THREE.Texture | null;
  night: THREE.Texture | null;
}

/** Loads Poly Haven CC0 equirectangular dawn/dusk/night skyboxes for sky dome & PMREM metallic reflections */
export async function loadEquirectSkyboxes(): Promise<SkyboxPair> {
  const loadSky = (url: string) =>
    new Promise<THREE.Texture | null>((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          tex.mapping = THREE.EquirectangularReflectionMapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });

  const [dawn, dusk, night] = await Promise.all([
    loadSky('./textures/sky_dawn.webp'),
    loadSky('./textures/sky_dusk.webp'),
    loadSky('./textures/sky_night.webp'),
  ]);
  return { dawn, dusk, night };
}

export interface CrowdGlbCluster {
  root: THREE.Group;
  mixers: THREE.AnimationMixer[];
}

/**
 * Upgrades the 4 plaza crowd clusters with animated citizen models (citizen & citizen_female),
 * avoiding static T-pose citizen2/citizen_old mannequins.
 */
export async function loadGlbCrowdClusters(
  transforms: Array<{ x: number; z: number; rotY: number; scaleY: number; phase: number }>,
  parent: THREE.Object3D,
  onReady: (cluster: CrowdGlbCluster) => void,
): Promise<void> {
  const keys: ModelAssetKey[] = ['citizen', 'citizen_female'];
  const samples = await Promise.all(keys.map((k) => loadGltfAsset(k)));
  const availableKeys = keys.filter((_, i) => samples[i] !== null);
  if (availableKeys.length === 0) return;

  const group = new THREE.Group();
  const mixers: THREE.AnimationMixer[] = [];
  // Keep 12 lively animated citizens across the 4 plaza clusters (cuts mobile skinning & draw calls in half!)
  const chosen = transforms.filter((_, i) => i % 3 === 0);
  const loaded = await Promise.all(
    chosen.map(async (tr, i) => {
      const key = availableKeys[i % availableKeys.length];
      const asset = await loadGltfAsset(key);
      return asset ? { tr, i, asset } : null;
    }),
  );

  for (const item of loaded) {
    if (!item) continue;
    const { tr, i, asset } = item;
    asset.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    asset.scene.position.set(tr.x, 0, tr.z);
    asset.scene.rotation.y = tr.rotY;
    asset.scene.scale.setScalar(tr.scaleY);

    if (asset.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(asset.scene);
      const preferClap = i % 4 === 0;
      const clip =
        asset.animations.find((c) => (preferClap ? /clapping/i : /idle|standing/i).test(c.name)) ??
        asset.animations[0];
      const act = mixer.clipAction(clip);
      act.time = (tr.phase * 0.7) % Math.max(0.5, clip.duration);
      act.play();
      mixers.push(mixer);
    }
    group.add(asset.scene);
  }

  if (group.children.length > 0) {
    parent.add(group);
    onReady({ root: group, mixers });
  }
}
