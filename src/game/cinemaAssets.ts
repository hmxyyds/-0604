import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TimeOfDay } from '../types.ts';
import { waitForHeroModels } from './assets.ts';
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
  failed: number;
}

const cinemaStatus: CinemaLoadStatus = {
  loaded: 0,
  total: 0,
  ready: false,
  failed: 0,
};

export function getCinemaLoadStatus(): CinemaLoadStatus {
  return { ...cinemaStatus };
}

const CINEMA_PRIORITY_ORDER = [
  'asphalt_road',
  'square_paver',
  'red_wall',
  'granite_steps',
  'hutong_brick',
  'white_marble_pillar',
  'concrete_barricade',
] as const;

const CINEMA_RANK = new Map<string, number>(CINEMA_PRIORITY_ORDER.map((name, i) => [name, i]));
const NEAR_FIELD_COUNT = 3;
let cinemaStreamStarted = false;

const texLoader = new THREE.TextureLoader();
const rgbeLoader = new RGBELoader();
const hdriPromises = new Map<keyof CinemaHdriSet, Promise<THREE.Texture | null>>();
const loadedHdrs: CinemaHdriSet = { morning: null, dusk: null, night: null };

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

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function loadCinemaTexture(
  url: string,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  maxAnisotropy: number,
  retries = 2,
): Promise<THREE.Texture | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const tex = await new Promise<THREE.Texture | null>((resolve) => {
      texLoader.load(
        url,
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(repeatX, repeatY);
          t.anisotropy = Math.min(8, maxAnisotropy);
          t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
    if (tex) return tex;
    if (attempt < retries) {
      await delay(500 * (attempt + 1));
    }
  }
  return null;
}

export function ensureCinemaHdri(tod: TimeOfDay, retries = 2): Promise<THREE.Texture | null> {
  const key: keyof CinemaHdriSet = tod === 'morning' ? 'morning' : tod === 'dusk' ? 'dusk' : 'night';
  const existing = hdriPromises.get(key);
  if (existing) return existing;

  const url = `./cinema/hdri/${key}.hdr`;
  const p = (async () => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const tex = await new Promise<THREE.Texture | null>((resolve) => {
        try {
          rgbeLoader.load(
            url,
            (t) => {
              t.mapping = THREE.EquirectangularReflectionMapping;
              t.needsUpdate = true;
              loadedHdrs[key] = t;
              resolve(t);
            },
            undefined,
            () => resolve(null),
          );
        } catch {
          resolve(null);
        }
      });
      if (tex) return tex;
      if (attempt < retries) {
        await delay(700 * (attempt + 1));
      }
    }
    return null;
  })();

  hdriPromises.set(key, p);
  return p;
}

async function runWithConcurrency(jobs: Array<() => Promise<void>>, limit = 2): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (cursor < jobs.length) {
      const idx = cursor++;
      await jobs[idx]();
    }
  });
  await Promise.all(workers);
}

/**
 * Post-entry silent cinema streamer: upgrades textures strictly in FPV visual-priority
 * order (asphalt_road -> square_paver -> red_wall -> morning HDRI + secondary 1K maps)
 * with retry backoff and idempotent once-only execution. Dusk/night HDRIs load on demand.
 */
export async function streamCinemaPack(options: {
  root: THREE.Object3D;
  renderer: THREE.WebGLRenderer | undefined;
  targets: PbrMaterialTarget[];
  onHdrReady: (hdrs: CinemaHdriSet) => void;
}): Promise<void> {
  if (cinemaStreamStarted) return;
  cinemaStreamStarted = true;

  const maxAniso = options.renderer?.capabilities.getMaxAnisotropy() ?? 4;
  const upgradeTargets = options.targets
    .filter((t) => CINEMA_RANK.has(t.baseName))
    .sort((a, b) => (CINEMA_RANK.get(a.baseName) ?? 99) - (CINEMA_RANK.get(b.baseName) ?? 99));

  const totalCount = 1 + upgradeTargets.length * 4;
  cinemaStatus.loaded = 0;
  cinemaStatus.failed = 0;
  cinemaStatus.total = totalCount;
  cinemaStatus.ready = false;

  // Let core hero models settle before background texture streaming consumes bandwidth
  await waitForHeroModels(6000);
  await delay(150);

  const buildMaterialJob = (t: PbrMaterialTarget) => async () => {
    const prefix = `./cinema/textures/${t.baseName}`;
    const loadAndTick = async (suffix: string, isColor: boolean) => {
      const res = await loadCinemaTexture(
        `${prefix}_${suffix}.webp`,
        t.repeatX,
        t.repeatY,
        isColor,
        maxAniso,
      );
      if (!res) cinemaStatus.failed += 1;
      cinemaStatus.loaded += 1;
      return res;
    };

    const [albedo, normal, rough, ao] = await Promise.all([
      loadAndTick('albedo', true),
      loadAndTick('normal', false),
      loadAndTick('roughness', false),
      loadAndTick('ao', false),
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
    if (albedo || rough || normal || ao) {
      t.material.bumpMap = null;
      t.material.needsUpdate = true;
    }
  };

  // Phase 1: upgrade road -> plaza pavers -> red wall sequentially so underfoot FPV surfaces sharpen first
  const nearTargets = upgradeTargets.slice(0, NEAR_FIELD_COUNT);
  for (const t of nearTargets) {
    await buildMaterialJob(t)();
  }

  // Phase 2: stream 1024x512 morning HDRI and secondary 1K material packs concurrently
  const hdrJob = async () => {
    const mHdr = await ensureCinemaHdri('morning');
    if (mHdr) {
      cinemaStatus.loaded += 1;
      options.onHdrReady({ ...loadedHdrs });
    } else {
      cinemaStatus.failed += 1;
      cinemaStatus.loaded += 1;
    }
  };
  const farJobs = upgradeTargets.slice(NEAR_FIELD_COUNT).map(buildMaterialJob);
  await runWithConcurrency([hdrJob, ...farJobs], 2);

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
