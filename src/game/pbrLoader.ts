import * as THREE from 'three';
import { loadGltfAsset } from './assets.ts';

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

/**
 * Asynchronously replaces procedural Canvas PBR maps with real 1024px WebP maps
 * from public/textures/. Safe fallback: if any file fails to load, the existing
 * procedural texture stays untouched.
 */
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

export interface CrowdGlbCluster {
  root: THREE.Group;
  mixers: THREE.AnimationMixer[];
}

/**
 * Asynchronously upgrades the 4 crowd safe clusters with real CC0 citizen.glb
 * (animated idle/clapping) and citizen2.glb (static white shirt / black pants).
 */
export async function loadGlbCrowdClusters(
  transforms: Array<{ x: number; z: number; rotY: number; scaleY: number; phase: number }>,
  parent: THREE.Object3D,
  onReady: (cluster: CrowdGlbCluster) => void,
): Promise<void> {
  const [c1Sample, c2Sample] = await Promise.all([
    loadGltfAsset('citizen'),
    loadGltfAsset('citizen2'),
  ]);
  if (!c1Sample && !c2Sample) return;

  const group = new THREE.Group();
  const mixers: THREE.AnimationMixer[] = [];
  // Spawn a balanced visual mix (~5 per cluster = 20 total) so mobile stays fast
  const chosen = transforms.filter((_, i) => i % 2 === 0 || i < 4);

  for (let i = 0; i < chosen.length; i++) {
    const tr = chosen[i];
    const useFirst = i % 2 === 0 ? Boolean(c1Sample) : !c2Sample;
    const asset = await loadGltfAsset(useFirst ? 'citizen' : 'citizen2');
    if (!asset) continue;

    asset.scene.position.set(tr.x, 0, tr.z);
    asset.scene.rotation.y = tr.rotY;
    asset.scene.scale.setScalar(tr.scaleY);

    if (useFirst && asset.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(asset.scene);
      const clip =
        asset.animations.find((c) => (i % 6 === 0 ? /clapping/i : /idle|standing/i).test(c.name)) ??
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
