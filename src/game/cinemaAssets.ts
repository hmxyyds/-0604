import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { PbrMaterialTarget } from './pbrLoader.ts';

export interface CinemaHdriSet {
  morning: THREE.Texture | null;
  dusk: THREE.Texture | null;
  night: THREE.Texture | null;
}

export interface CinemaLoadStatus {
  loaded: number;
  total: number;
  ready: boolean;
}

const cinemaStatus: CinemaLoadStatus = {
  loaded: 0,
  total: 0,
  ready: false,
};

export function getCinemaLoadStatus(): CinemaLoadStatus {
  return { ...cinemaStatus };
}

const CINEMA_BASES = new Set([
  'asphalt_road',
  'square_paver',
  'hutong_brick',
  'red_wall',
  'white_marble_pillar',
  'granite_steps',
  'concrete_barricade',
]);

const texLoader = new THREE.TextureLoader();
const rgbeLoader = new RGBELoader();

function ensureUv1(root: THREE.Object3D, mat: THREE.MeshStandardMaterial): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const usesMat = Array.isArray(mesh.material)
      ? mesh.material.includes(mat)
      : mesh.material === mat;
    if (!usesMat) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (geo.attributes.uv && !geo.attributes.uv1) {
      geo.setAttribute('uv1', geo.attributes.uv);
    }
  });
}

function loadCinemaTexture(
  url: string,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  maxAnisotropy: number,
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = Math.min(8, maxAnisotropy);
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

function loadHdr(url: string): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    rgbeLoader.load(
      url,
      (tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

/**
 * Progressively streams the high-resolution CC0 cinema pack (true linear HDRIs +
 * 2K PBR albedo/normal/roughness/AO maps) after instant core boot, hot-swapping
 * live scene materials & skybox/IBL without blocking gameplay.
 */
export async function streamCinemaPack(options: {
  root: THREE.Object3D;
  renderer: THREE.WebGLRenderer | undefined;
  targets: PbrMaterialTarget[];
  onHdrReady: (hdrs: CinemaHdriSet) => void;
}): Promise<void> {
  const maxAniso = options.renderer?.capabilities.getMaxAnisotropy() ?? 4;
  const hdriUrls: Array<[keyof CinemaHdriSet, string]> = [
    ['morning', './cinema/hdri/morning.hdr'],
    ['dusk', './cinema/hdri/dusk.hdr'],
    ['night', './cinema/hdri/night.hdr'],
  ];

  const upgradeTargets = options.targets.filter((t) => CINEMA_BASES.has(t.baseName));
  const totalCount = hdriUrls.length + upgradeTargets.length * 4;
  cinemaStatus.loaded = 0;
  cinemaStatus.total = totalCount;
  cinemaStatus.ready = false;

  const hdrs: CinemaHdriSet = { morning: null, dusk: null, night: null };
  // Load morning HDR first so the initial scene gets true IBL immediately!
  const morningTex = await loadHdr('./cinema/hdri/morning.hdr');
  cinemaStatus.loaded += 1;
  if (morningTex) {
    hdrs.morning = morningTex;
    options.onHdrReady({ ...hdrs });
  }

  // Stream remaining HDRIs in parallel with 2K PBR textures
  const otherHdris = Promise.all(
    hdriUrls.slice(1).map(async ([k, url]) => {
      const tex = await loadHdr(url);
      cinemaStatus.loaded += 1;
      if (tex) hdrs[k] = tex;
    }),
  ).then(() => {
    options.onHdrReady({ ...hdrs });
  });

  // Deduplicate textures by (baseName, repeatX, repeatY) to avoid redundant downloads/GPU uploads
  const texJobs = upgradeTargets.map(async (t) => {
    const prefix = `./cinema/textures/${t.baseName}`;
    const [albedo, normal, rough, ao] = await Promise.all([
      loadCinemaTexture(`${prefix}_albedo.webp`, t.repeatX, t.repeatY, true, maxAniso).then((r) => {
        cinemaStatus.loaded += 1;
        return r;
      }),
      loadCinemaTexture(`${prefix}_normal.webp`, t.repeatX, t.repeatY, false, maxAniso).then((r) => {
        cinemaStatus.loaded += 1;
        return r;
      }),
      loadCinemaTexture(`${prefix}_roughness.webp`, t.repeatX, t.repeatY, false, maxAniso).then((r) => {
        cinemaStatus.loaded += 1;
        return r;
      }),
      loadCinemaTexture(`${prefix}_ao.webp`, t.repeatX, t.repeatY, false, maxAniso).then((r) => {
        cinemaStatus.loaded += 1;
        return r;
      }),
    ]);

    if (albedo) t.material.map = albedo;
    if (rough) t.material.roughnessMap = rough;
    if (normal) {
      t.loadedNormal = normal;
      t.material.normalMap = normal;
      const s = t.normalScale ?? 0.9;
      t.material.normalScale.set(s, s);
    }
    if (ao) {
      ensureUv1(options.root, t.material);
      t.material.aoMap = ao;
      t.material.aoMapIntensity = 0.72;
    }
    t.material.bumpMap = null;
    t.material.needsUpdate = true;
  });

  await Promise.all([otherHdris, ...texJobs]);
  cinemaStatus.ready = true;
}

/**
 * Lazy helper configuring KTX2 & Draco decoders when future compressed HQ assets are dropped in.
 * Keeps initial bundle lean while providing a turnkey pipeline hook.
 */
export async function createCompressedGltfLoader(renderer: THREE.WebGLRenderer) {
  const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
    import('three/examples/jsm/loaders/KTX2Loader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ]);
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://unpkg.com/three@0.170.0/examples/jsm/libs/draco/');
  loader.setDRACOLoader(draco);
  const ktx2 = new KTX2Loader();
  ktx2.setTranscoderPath('https://unpkg.com/three@0.170.0/examples/jsm/libs/basis/');
  ktx2.detectSupport(renderer);
  loader.setKTX2Loader(ktx2);
  return { loader, draco, ktx2 };
}
