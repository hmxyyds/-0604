import * as THREE from 'three';
import type { QualityTier, TimeOfDay } from '../types.ts';

export interface BakedRegionEntry {
  file: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yOffset: number;
}

export interface LightmapManifest {
  enabled: boolean;
  version: number;
  preset?: string;
  backend?: string;
  generatedAt?: string;
  maps?: {
    coreAo?: BakedRegionEntry;
    coreGi?: BakedRegionEntry;
    openWorldAo?: BakedRegionEntry;
  };
}

export interface BakedLightmapHandle {
  setTimeOfDay: (tod: TimeOfDay, blackout: boolean) => void;
  setQuality: (tier: QualityTier) => void;
  dispose: () => void;
}

const MANIFEST_URL = './cinema/lightmaps/manifest.json';

function createAoOverlayMaterial(texture: THREE.Texture, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vec3 ao = texture2D(uMap, vUv).rgb;
        // Blend linearly toward white (no-op) to control multiply strength deterministically
        gl_FragColor = vec4(mix(vec3(1.0), ao, uIntensity), 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

function createGiOverlayMaterial(texture: THREE.Texture, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vec3 gi = texture2D(uMap, vUv).rgb;
        gl_FragColor = vec4(gi * uIntensity, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function createAlignedPlane(
  entry: BakedRegionEntry,
  mat: THREE.Material,
  renderOrder: number,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(entry.maxX - entry.minX, entry.maxZ - entry.minZ);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(
    (entry.minX + entry.maxX) * 0.5,
    entry.yOffset,
    (entry.minZ + entry.maxZ) * 0.5,
  );
  mesh.renderOrder = renderOrder;
  return mesh;
}

/**
 * Loads optional Cycles-baked AO/GI ground maps when manifest.json has enabled=true.
 * Uses CustomBlending multiply (AO) and AdditiveBlending (GI) so existing PBR materials
 * require zero shader recompilation and zero extra shadow maps on mobile GPUs.
 */
export function attachBakedLightmaps(options: {
  coreRoot: THREE.Group;
  openWorldRoot: THREE.Group;
  maxAnisotropy?: number;
}): BakedLightmapHandle {
  const aoMats: THREE.ShaderMaterial[] = [];
  const giMats: THREE.ShaderMaterial[] = [];
  const giMeshes: THREE.Mesh[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;
  let currentTod: TimeOfDay = 'morning';
  let currentBlackout = false;
  let currentTier: QualityTier = 'high';

  const applyMood = () => {
    const aoStrength =
      currentTod === 'morning' ? 0.85 : currentTod === 'dusk' ? 0.78 : currentBlackout ? 0.56 : 0.64;
    const giStrength =
      currentTier === 'low'
        ? 0.0
        : currentTod === 'morning'
          ? 0.22
          : currentTod === 'dusk'
            ? 0.14
            : currentBlackout
              ? 0.01
              : 0.04;
    for (const m of aoMats) m.uniforms.uIntensity.value = aoStrength;
    for (const m of giMats) m.uniforms.uIntensity.value = giStrength;
    for (const mesh of giMeshes) mesh.visible = giStrength > 0.005;
  };

  const loadTex = (
    loader: THREE.TextureLoader,
    file: string,
    isColor: boolean,
  ): Promise<THREE.Texture | null> =>
    new Promise((resolve) => {
      loader.load(
        `./cinema/lightmaps/${file}`,
        (t) => {
          t.wrapS = THREE.ClampToEdgeWrapping;
          t.wrapT = THREE.ClampToEdgeWrapping;
          t.anisotropy = Math.min(8, options.maxAnisotropy ?? 4);
          t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.flipY = true;
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });

  void (async () => {
    try {
      const res = await fetch(MANIFEST_URL);
      if (!res.ok) return;
      const manifest = (await res.json()) as LightmapManifest;
      if (!manifest.enabled || !manifest.maps || disposed) return;

      const loader = new THREE.TextureLoader();
      const { coreAo, coreGi, openWorldAo } = manifest.maps;

      if (coreAo) {
        const tex = await loadTex(loader, coreAo.file, false);
        if (tex && !disposed) {
          const mat = createAoOverlayMaterial(tex, 0.85);
          const mesh = createAlignedPlane(coreAo, mat, 1);
          options.coreRoot.add(mesh);
          aoMats.push(mat);
          disposables.push(tex, mat, mesh.geometry);
        }
      }

      if (coreGi) {
        const tex = await loadTex(loader, coreGi.file, true);
        if (tex && !disposed) {
          const mat = createGiOverlayMaterial(tex, 0.22);
          const mesh = createAlignedPlane(coreGi, mat, 2);
          options.coreRoot.add(mesh);
          giMats.push(mat);
          giMeshes.push(mesh);
          disposables.push(tex, mat, mesh.geometry);
        }
      }

      if (openWorldAo) {
        const tex = await loadTex(loader, openWorldAo.file, false);
        if (tex && !disposed) {
          const mat = createAoOverlayMaterial(tex, 0.85);
          const mesh = createAlignedPlane(openWorldAo, mat, 0);
          options.openWorldRoot.add(mesh);
          aoMats.push(mat);
          disposables.push(tex, mat, mesh.geometry);
        }
      }

      applyMood();
    } catch {
      // Optional baked lightmaps silently degrade when absent
    }
  })();

  return {
    setTimeOfDay(tod: TimeOfDay, blackout: boolean) {
      currentTod = tod;
      currentBlackout = blackout;
      applyMood();
    },
    setQuality(tier: QualityTier) {
      currentTier = tier;
      applyMood();
    },
    dispose() {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}
