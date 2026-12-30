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
        tex.anisotropy = 8;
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

export interface WalkerAgent {
  obj: THREE.Object3D;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  speed: number;
  progress: number;
  dir: 1 | -1;
}

export interface CrowdGlbCluster {
  root: THREE.Group;
  mixers: THREE.AnimationMixer[];
  walkers: WalkerAgent[];
}

// Authentic late-80s Beijing everyday garment palette so passersby feel individualized
const CLOTHING_PALETTE = [
  0xc8d2da, // crisp pale shirt / slate
  0x7c8fa3, // blue-grey jacket
  0x8a9a80, // muted olive
  0xa8927c, // warm khaki
  0x8f7674, // muted burgundy
  0x6b7075, // charcoal grey
  0x9fa08c, // stone beige
  0xb59c6c, // soft mustard cardigan
];

function styleCitizenMaterials(root: THREE.Object3D, tintHex: number): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const isCloth = /shirt|torso|body|jacket|coat|dress|pants|top|clothes/i.test(obj.name);
    const cloneMat = (m: THREE.Material) => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m;
      const cm = m.clone();
      cm.roughness = Math.max(cm.roughness, 0.72);
      cm.envMapIntensity = 0.85;
      if (isCloth || !/skin|head|face|hair|eye/i.test(m.name)) {
        cm.color.multiply(new THREE.Color(tintHex));
      }
      return cm;
    };
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(cloneMat)
      : cloneMat(mesh.material);
  });
}

function addCitizenShadow(
  parent: THREE.Object3D,
  x: number,
  z: number,
  shadowTex?: THREE.CanvasTexture,
): THREE.Mesh | null {
  if (!shadowTex) return null;
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.95),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(x, 0.024, z);
  parent.add(disc);
  return disc;
}

/**
 * Upgrades the plaza crowd clusters with diverse, grounded animated citizen models
 * (varied everyday clothing palette, heights, contact AO shadows) plus sidewalk walkers
 * patrolling gently along Chang'an Ave & Square flanks so the city feels alive.
 */
export async function loadGlbCrowdClusters(
  transforms: Array<{ x: number; z: number; rotY: number; scaleY: number; phase: number }>,
  parent: THREE.Object3D,
  onReady: (cluster: CrowdGlbCluster) => void,
  shadowTex?: THREE.CanvasTexture,
): Promise<void> {
  const keys: ModelAssetKey[] = ['citizen', 'citizen_female'];
  const samples = await Promise.all(keys.map((k) => loadGltfAsset(k)));
  const availableKeys = keys.filter((_, i) => samples[i] !== null);
  if (availableKeys.length === 0) return;

  const group = new THREE.Group();
  const mixers: THREE.AnimationMixer[] = [];
  const walkers: WalkerAgent[] = [];

  // Double crowd density (~18-22 animated citizens) while keeping skinning smooth
  const chosen = transforms.filter((_, i) => i % 2 === 0).slice(0, 22);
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
    styleCitizenMaterials(asset.scene, CLOTHING_PALETTE[i % CLOTHING_PALETTE.length]);
    asset.scene.position.set(tr.x, 0, tr.z);
    asset.scene.rotation.y = tr.rotY;
    const hScale = tr.scaleY * (0.94 + ((i * 37) % 14) * 0.01);
    asset.scene.scale.setScalar(hScale);
    addCitizenShadow(group, tr.x, tr.z, shadowTex);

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

  // Add 6 living sidewalk walkers strolling gentle loops near the avenue & flanks
  const walkerPaths: Array<[number, number, number, number]> = [
    [-34, -10.4, -12, -10.4],
    [12, -10.4, 34, -10.4],
    [-31, 4, -31, 26],
    [31, 24, 31, 2],
    [-20, 30, -4, 30],
    [4, 30, 20, 30],
  ];
  const walkerLoaded = await Promise.all(
    walkerPaths.map(async (seg, idx) => {
      const key = availableKeys[(idx + 1) % availableKeys.length];
      const asset = await loadGltfAsset(key);
      return asset ? { seg, idx, asset } : null;
    }),
  );

  for (const w of walkerLoaded) {
    if (!w) continue;
    const { seg, idx, asset } = w;
    styleCitizenMaterials(asset.scene, CLOTHING_PALETTE[(idx + 3) % CLOTHING_PALETTE.length]);
    const wrap = new THREE.Group();
    const s = 0.96 + (idx % 3) * 0.04;
    asset.scene.scale.setScalar(s);
    // Quaternius citizens face +Z; wrap aligns facing direction cleanly along walk tangent
    wrap.add(asset.scene);
    addCitizenShadow(wrap, 0, 0, shadowTex);

    const progress = (idx * 0.29) % 1;
    const x = THREE.MathUtils.lerp(seg[0], seg[2], progress);
    const z = THREE.MathUtils.lerp(seg[1], seg[3], progress);
    wrap.position.set(x, 0, z);
    wrap.rotation.y = Math.atan2(seg[2] - seg[0], seg[3] - seg[1]);

    if (asset.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(asset.scene);
      const walkClip =
        asset.animations.find((c) => /walk/i.test(c.name)) ?? asset.animations[0];
      const act = mixer.clipAction(walkClip);
      act.time = (idx * 0.45) % Math.max(0.5, walkClip.duration);
      act.play();
      mixers.push(mixer);
    }

    walkers.push({
      obj: wrap,
      x0: seg[0],
      z0: seg[1],
      x1: seg[2],
      z1: seg[3],
      speed: 1.15 + (idx % 3) * 0.22,
      progress,
      dir: 1,
    });
    group.add(wrap);
  }

  if (group.children.length > 0) {
    parent.add(group);
    onReady({ root: group, mixers, walkers });
  }
}
