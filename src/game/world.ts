import * as THREE from 'three';
import type { Aabb2D, QualityTier, TimeOfDay } from '../types.ts';
import {
  INITIAL_BARRICADES,
  INTERACTABLES,
  LAMP_POSITIONS,
  ROAD_BOUNDS,
  SAFE_ZONES,
  STATIC_COLLIDERS,
  TREE_COORDS,
} from './constants.ts';
import type { ProceduralTextureSet } from './textures.ts';
import {
  type CrowdGlbCluster,
  type PbrMaterialTarget,
  type SkyboxPair,
  loadEquirectSkyboxes,
  loadGlbCrowdClusters,
  upgradeMaterialsWithWebp,
} from './pbrLoader.ts';
import { type Batch2PropHandles, loadBatch2WorldProps } from './worldProps.ts';
import { buildOpenWorldLayer } from './openWorldBuilder.ts';
import { type CinemaHdriSet, ensureCinemaHdri, streamCinemaPack } from './cinemaAssets.ts';
import { isSoftwareWebGL } from './cinemaPost.ts';
import { createWetRoadPuddles } from './wetRoad.ts';
import { attachBakedLightmaps } from './lightmapLoader.ts';
import { isInViewCone, mergeStaticByMaterial } from './spatialOptimizer.ts';

export interface WorldHandles {
  root: THREE.Group;
  barricadeMeshes: Map<string, THREE.Object3D>;
  interactableMarkers: Map<string, { group: THREE.Group; ring: THREE.Mesh; beacon: THREE.Mesh }>;
  crowdInstancedMesh: THREE.InstancedMesh;
  crowdBaseTransforms: Array<{ x: number; z: number; rotY: number; scaleY: number; phase: number }>;
  lampHeadMaterial: THREE.MeshBasicMaterial;
  streetLights: THREE.PointLight[];
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fillLight: THREE.DirectionalLight;
  applyTimeOfDay: (tod: TimeOfDay, blackout: boolean) => void;
  applyQuality: (tier: QualityTier) => void;
  updateCrowdSway: (time: number, dt?: number, camX?: number, camZ?: number, camYaw?: number) => void;
  updateShadowFocus: (x: number, z: number, camYaw?: number) => void;
  setOpenWorldMode: (enabled: boolean) => void;
  updateOpenWorldCulling: (x: number, z: number) => void;
  resetBarricades: () => void;
  burnBarricadeVisual: (id: string) => THREE.Object3D;
  startCinemaStreaming: () => void;
}

function makeTextSign(text: string, bg: string, fg: string, width = 512, height = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, width - 16, height - 16);
  ctx.fillStyle = fg;
  ctx.font = 'bold 54px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTiledBox(
  box: Aabb2D,
  material: THREE.Material,
  castShadow = true,
): THREE.Mesh {
  const w = box.maxX - box.minX;
  const d = box.maxZ - box.minZ;
  const h = box.height;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set((box.minX + box.maxX) / 2, h / 2, (box.minZ + box.maxZ) / 2);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunGlow: { value: number };
  };
} {
  const uniforms = {
    uTopColor: { value: new THREE.Color(0x5278a3) },
    uHorizonColor: { value: new THREE.Color(0xdccdb8) },
    uBottomColor: { value: new THREE.Color(0x4a453c) },
    uSunDir: { value: new THREE.Vector3(0.55, 0.35, 0.65).normalize() },
    uSunColor: { value: new THREE.Color(0xfff0d0) },
    uSunGlow: { value: 0.9 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunGlow;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(uHorizonColor, uBottomColor, clamp(-h * 3.0, 0.0, 1.0));
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmt, 8.0) * 0.24 * uSunGlow;
        col += uSunColor * pow(sunAmt, 140.0) * 0.95 * uSunGlow;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(210, 24, 16), mat);
  return { mesh, uniforms };
}

export function buildWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  renderer?: THREE.WebGLRenderer,
): WorldHandles {
  const root = new THREE.Group();
  scene.add(root);

  const fallback: Batch2PropHandles['fallbackToHide'] = {
    huabiao: [],
    underpasses: [],
    noticeBoards: [],
    tents: [],
    trees: [],
    lampPoles: [],
  };

  // Sky dome gradient (fallback when equirectangular skybox is still loading or dusk)
  const sky = createSkyDome();
  scene.add(sky.mesh);

  // Cached real skyboxes (core WebP fallback + progressive true linear Poly Haven CC0 HDRIs)
  let skyboxes: SkyboxPair = { dawn: null, dusk: null, night: null };
  let cinemaHdrs: CinemaHdriSet = { morning: null, dusk: null, night: null };
  const swRender = renderer ? isSoftwareWebGL(renderer) : false;
  const wetRoad = createWetRoadPuddles(root, renderer);
  const openWorldLayer = buildOpenWorldLayer(textures);
  scene.add(openWorldLayer.group);
  const bakedLightmaps = attachBakedLightmaps({
    coreRoot: root,
    openWorldRoot: openWorldLayer.group,
    maxAnisotropy: renderer?.capabilities.getMaxAnisotropy() ?? 4,
  });
  let lastTod: TimeOfDay = 'morning';
  let lastBlackout = false;
  const pmrem = renderer ? new THREE.PMREMGenerator(renderer) : null;
  if (pmrem) pmrem.compileEquirectangularShader();
  const envCache = new Map<string, THREE.Texture>();
  let envEnabled = true;
  const rebuildEnv = (key: string, topHex: number, horHex: number, botHex: number) => {
    if (!pmrem || !envEnabled) {
      scene.environment = null;
      return;
    }
    const cached = envCache.get(key);
    if (cached) {
      scene.environment = cached;
      return;
    }
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(10, 10, 6);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        t: { value: new THREE.Color(topHex) },
        h: { value: new THREE.Color(horHex) },
        b: { value: new THREE.Color(botHex) },
      },
      vertexShader: `varying float vy; void main() { vy = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 t; uniform vec3 h; uniform vec3 b; varying float vy; void main() { vec3 c = vy > 0.0 ? mix(h,t,pow(vy,0.6)) : mix(h,b,-vy); gl_FragColor = vec4(c,1.0); }`,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));
    const rt = pmrem.fromScene(envScene, 0.04);
    envCache.set(key, rt.texture);
    scene.environment = rt.texture;
    envGeo.dispose();
    envMat.dispose();
  };

  // Lighting rig (calibrated for true HDR IBL + cinematic morning-mist contrast)
  const hemiLight = new THREE.HemisphereLight(0xdbe4ef, 0x4b473e, 0.72);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.65);
  sunLight.position.set(42, 62, 34);
  sunLight.castShadow = true;
  const initShadowSize = swRender ? 1024 : 2048;
  sunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 165;
  const sd = 34;
  sunLight.shadow.camera.left = -sd;
  sunLight.shadow.camera.right = sd;
  sunLight.shadow.camera.top = sd;
  sunLight.shadow.camera.bottom = -sd;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.028;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new THREE.DirectionalLight(0x90a8c8, 0.36);
  fillLight.position.set(-40, 28, -32);
  scene.add(fillLight);

  // Subtle monument uplight (glows at dusk/night unless blackout)
  const monumentUplight = new THREE.PointLight(0xffe1a8, 0, 26, 1.4);
  monumentUplight.position.set(0, 4.5, 11.5);
  scene.add(monumentUplight);

  // Pooled fire light kept permanently in scene (intensity=0 when idle) so burning a barricade never triggers shader recompilation
  const pooledFireLight = new THREE.PointLight(0xff7722, 0, 18);
  pooledFireLight.position.set(0, 2.1, -12.3);
  scene.add(pooledFireLight);

  // Ground: refined Beijing granite slabs (lightweight PBR without heavy per-pixel bump derivative)
  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.squarePaver,
    roughnessMap: textures.squarePaverRough,
    roughness: 0.88,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 132), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, 5);
  ground.receiveShadow = true;
  root.add(ground);

  // Subtle hutong side paving pads
  const hutongGroundMat = new THREE.MeshStandardMaterial({
    color: 0x4b4843,
    roughness: 0.94,
    metalness: 0.03,
  });
  const westAlleyFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 56), hutongGroundMat);
  westAlleyFloor.rotation.x = -Math.PI / 2;
  westAlleyFloor.position.set(-56, 0.014, 16);
  westAlleyFloor.receiveShadow = true;
  const eastAlleyFloor = westAlleyFloor.clone();
  eastAlleyFloor.position.set(56, 0.014, 16);
  root.add(westAlleyFloor, eastAlleyFloor);

  // Chang'an Avenue asphalt road with wet-sheen tire tracks
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    roughnessMap: textures.asphaltRough,
    roughness: 0.82,
    metalness: 0.09,
  });
  const roadDepth = ROAD_BOUNDS.maxZ - ROAD_BOUNDS.minZ;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(176, roadDepth), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.028, ROAD_BOUNDS.centerZ);
  road.receiveShadow = true;
  root.add(road);

  // Raised stone curbstones flanking Chang'an Avenue
  const curbMat = new THREE.MeshStandardMaterial({ map: textures.marble, roughness: 0.72, metalness: 0.04 });
  const curbNorth = new THREE.Mesh(new THREE.BoxGeometry(176, 0.22, 0.7), curbMat);
  curbNorth.position.set(0, 0.11, ROAD_BOUNDS.minZ - 0.35);
  curbNorth.receiveShadow = true;
  const curbSouth = new THREE.Mesh(new THREE.BoxGeometry(176, 0.22, 0.7), curbMat);
  curbSouth.position.set(0, 0.11, ROAD_BOUNDS.maxZ + 0.35);
  curbSouth.receiveShadow = true;
  root.add(curbNorth, curbSouth);

  // Lane markings & crosswalks (instanced)
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe2ddd0, transparent: true, opacity: 0.76 });
  const centerLineMat = new THREE.MeshBasicMaterial({ color: 0xd4a440, transparent: true, opacity: 0.88 });
  const yellowLine = new THREE.Mesh(new THREE.PlaneGeometry(168, 0.28), centerLineMat);
  yellowLine.rotation.x = -Math.PI / 2;
  yellowLine.position.set(0, 0.04, ROAD_BOUNDS.centerZ);
  root.add(yellowLine);

  const dashGeo = new THREE.PlaneGeometry(4.2, 0.2);
  const dashCount = 40;
  const dashes = new THREE.InstancedMesh(dashGeo, stripeMat, dashCount);
  const dummy = new THREE.Object3D();
  let di = 0;
  for (const laneZ of [-26.5, -17.5]) {
    for (let x = -72; x <= 72 && di < dashCount; x += 7.6) {
      dummy.position.set(x, 0.042, laneZ);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dashes.setMatrixAt(di++, dummy.matrix);
    }
  }
  dashes.count = di;
  root.add(dashes);

  const walkGeo = new THREE.PlaneGeometry(0.68, 4.0);
  const walks = new THREE.InstancedMesh(walkGeo, stripeMat, 22);
  let wi = 0;
  for (const cx of [-29, 0, 29]) {
    for (let o = -2.4; o <= 2.4 && wi < 22; o += 1.2) {
      dummy.position.set(cx + o, 0.043, -15.2);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      walks.setMatrixAt(wi++, dummy.matrix);
    }
  }
  walks.count = wi;
  root.add(walks);

  // Architectural PBR materials
  const redWallMat = new THREE.MeshStandardMaterial({
    map: textures.redWall,
    bumpMap: textures.redWallBump,
    bumpScale: 0.09,
    roughness: 0.82,
    metalness: 0.04,
  });
  const goldTileMat = new THREE.MeshStandardMaterial({
    map: textures.goldTile,
    roughness: 0.34,
    metalness: 0.38,
  });
  const hutongMat = new THREE.MeshStandardMaterial({
    map: textures.hutongBrick,
    bumpMap: textures.hutongBrickBump,
    bumpScale: 0.14,
    roughness: 0.9,
    metalness: 0.03,
  });
  const graniteMat = new THREE.MeshStandardMaterial({
    map: textures.granite,
    roughness: 0.72,
    metalness: 0.06,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.marble,
    roughness: 0.56,
    metalness: 0.08,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: 0x264438,
    roughness: 0.78,
    metalness: 0.1,
  });
  const roofDarkMat = new THREE.MeshStandardMaterial({
    color: 0x36383a,
    roughness: 0.84,
    metalness: 0.12,
  });
  const reliefMat = new THREE.MeshStandardMaterial({
    map: textures.monumentRelief,
    roughness: 0.68,
    metalness: 0.06,
  });

  // Warm arch glow strips (switch off during blackout)
  const gateGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd284 });
  const gateGlows: THREE.Mesh[] = [];

  for (const box of STATIC_COLLIDERS) {
    if (box.tankOnly) continue;
    if (box.kind === 'city_wall') {
      root.add(createTiledBox(box, redWallMat));
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(box.maxX - box.minX, 0.72, box.maxZ - box.minZ + 0.7),
        goldTileMat,
      );
      cap.position.set((box.minX + box.maxX) / 2, box.height + 0.25, (box.minZ + box.maxZ) / 2);
      root.add(cap);
      // Marble coping trim & parapet posts along south wall edge
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(box.maxX - box.minX, 0.36, 0.6),
        marbleMat,
      );
      trim.position.set((box.minX + box.maxX) / 2, 0.18, box.maxZ + 0.15);
      root.add(trim);
    } else if (box.kind === 'gatehouse') {
      const baseBox: Aabb2D = { ...box, height: 8.8 };
      root.add(createTiledBox(baseBox, redWallMat));
      const archMat = new THREE.MeshStandardMaterial({ color: 0x1a0e0d, roughness: 0.94 });
      const lanternMat = new THREE.MeshStandardMaterial({
        color: 0xb8241d,
        emissive: 0x5c1808,
        emissiveIntensity: 0.65,
        roughness: 0.55,
      });
      const czGate = (box.minZ + box.maxZ) / 2;

      for (const ax of [-8.5, 0, 8.5]) {
        // Recessed rectangular tunnel base + true semicircular vaulted arch top
        const tunnelBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.6, 0.92), archMat);
        tunnelBase.position.set(ax, 1.8, box.maxZ + 0.04);
        const vault = new THREE.Mesh(
          new THREE.CylinderGeometry(1.9, 1.9, 0.92, 16, 1, false, -Math.PI / 2, Math.PI),
          archMat,
        );
        vault.rotation.x = -Math.PI / 2;
        vault.position.set(ax, 3.6, box.maxZ + 0.04);

        // Curved white marble archivolt surround & keystone
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.05, 0.22, 8, 20, Math.PI),
          marbleMat,
        );
        ring.position.set(ax, 3.6, box.maxZ + 0.44);
        const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.64, 0.48), marbleMat);
        keystone.position.set(ax, 5.75, box.maxZ + 0.46);
        const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 3.65, 0.46), marbleMat);
        jambL.position.set(ax - 2.04, 1.82, box.maxZ + 0.44);
        const jambR = jambL.clone();
        jambR.position.x = ax + 2.04;

        // Warm interior tunnel lantern glow
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.85), gateGlowMat);
        glow.position.set(ax, 4.15, box.maxZ + 0.52);
        gateGlows.push(glow);
        root.add(tunnelBase, vault, ring, keystone, jambL, jambR, glow);
      }

      // Abstract ornamental crimson-gold medallion plaque frame above center arch
      const plaqueFrame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 0.22), goldTileMat);
      plaqueFrame.position.set(0, 6.9, box.maxZ + 0.22);
      const plaqueInner = new THREE.Mesh(
        new THREE.BoxGeometry(2.75, 3.15, 0.24),
        new THREE.MeshStandardMaterial({ color: 0x7e1e1a, roughness: 0.68, metalness: 0.14 }),
      );
      plaqueInner.position.set(0, 6.9, box.maxZ + 0.26);
      const plaqueRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.12, 8, 20), goldTileMat);
      plaqueRing.position.set(0, 6.9, box.maxZ + 0.42);
      root.add(plaqueFrame, plaqueInner, plaqueRing);

      // White marble Jinshui-inspired balustrade with carved square posts & bridge curb
      const rail = new THREE.Mesh(new THREE.BoxGeometry(36, 0.72, 0.42), marbleMat);
      rail.position.set(0, 0.36, box.maxZ + 3.1);
      const railCap = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.16, 0.56), marbleMat);
      railCap.position.set(0, 0.8, box.maxZ + 3.1);
      root.add(rail, railCap);
      for (let px = -17.5; px <= 17.5; px += 2.5) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.18, 0.32), marbleMat);
        post.position.set(px, 0.59, box.maxZ + 3.1);
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), marbleMat);
        finial.position.set(px, 1.24, box.maxZ + 3.1);
        root.add(post, finial);
      }

      for (const hx of [-13.5, 13.5]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 7.6, 10), marbleMat);
        col.position.set(hx, 3.8, box.maxZ + 3.5);
        col.castShadow = true;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.9, 1.7), marbleMat);
        base.position.set(hx, 0.45, box.maxZ + 3.5);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 8), marbleMat);
        cap.position.set(hx, 7.9, box.maxZ + 3.5);
        root.add(base, col, cap);
        fallback.huabiao.push(base, col, cap);
      }

      // Upper pavilion hall with green-gold bracket frieze & tiered swept hipped roof eaves
      const upper = new THREE.Mesh(new THREE.BoxGeometry(30, 5.4, 8.2), redWallMat);
      upper.position.set(0, 11.4, czGate);
      upper.castShadow = true;
      root.add(upper);

      const frieze = new THREE.Mesh(new THREE.BoxGeometry(31.4, 0.96, 8.9), friezeMat);
      frieze.position.set(0, 14.0, czGate);
      root.add(frieze);

      const lowerEave = new THREE.Mesh(new THREE.BoxGeometry(36.4, 1.05, 12.6), goldTileMat);
      lowerEave.position.set(0, 10.42, czGate);
      const upperSlope = new THREE.Mesh(new THREE.ConeGeometry(22.4, 4.5, 4), goldTileMat);
      upperSlope.rotation.y = Math.PI / 4;
      upperSlope.scale.set(1.28, 0.9, 0.46);
      upperSlope.position.set(0, 16.55, czGate);
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(24.4, 0.65, 1.18), goldTileMat);
      ridge.position.set(0, 18.25, czGate);
      root.add(lowerEave, upperSlope, ridge);

      // Swept upturned corner eaves (飞檐翘角) & ridge end ornaments (鸱吻剪影)
      for (const sx of [-1, 1]) {
        const chiwen = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.45, 5), goldTileMat);
        chiwen.position.set(sx * 12.1, 19.05, czGate);
        chiwen.rotation.z = -sx * 0.25;
        root.add(chiwen);

        for (const sz of [-1, 1]) {
          const tipLow = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.4, 4), goldTileMat);
          tipLow.position.set(sx * 18.5, 10.95, czGate + sz * 6.4);
          tipLow.rotation.set(sz * 0.45, Math.PI / 4, -sx * 0.62);
          const tipHi = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.1, 4), goldTileMat);
          tipHi.position.set(sx * 16.9, 15.1, czGate + sz * 5.2);
          tipHi.rotation.set(sz * 0.45, Math.PI / 4, -sx * 0.62);
          root.add(tipLow, tipHi);
        }
      }

      // Eave lanterns & warm glow band
      const eaveGlow = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.42), gateGlowMat);
      eaveGlow.position.set(0, 13.5, box.maxZ + 0.52);
      gateGlows.push(eaveGlow);
      root.add(eaveGlow);

      const pillarGeo = new THREE.CylinderGeometry(0.32, 0.36, 4.9, 12);
      for (let px = -12; px <= 12; px += 4) {
        const p = new THREE.Mesh(pillarGeo, redWallMat);
        p.position.set(px, 11.1, box.maxZ + 0.55);
        root.add(p);
        if (Math.abs(px) <= 8) {
          const lan = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), lanternMat);
          lan.scale.set(1.0, 0.78, 1.0);
          lan.position.set(px + 2, 13.1, box.maxZ + 0.85);
          root.add(lan);
        }
      }
    } else if (box.kind === 'memorial_hall') {
      root.add(createTiledBox(box, graniteMat));
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(53.4, 1.72, 14.4), marbleMat);
      plinth.position.set(0, 0.86, 48.2);
      plinth.receiveShadow = true;
      const frieze = new THREE.Mesh(new THREE.BoxGeometry(52.4, 0.96, 13.8), friezeMat);
      frieze.position.set(0, box.height - 0.15, 48.2);
      const soffit = new THREE.Mesh(new THREE.BoxGeometry(54.4, 0.36, 15.0), roofDarkMat);
      soffit.position.set(0, box.height + 0.36, 48.2);
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(54.8, 1.48, 15.2), goldTileMat);
      cornice.position.set(0, box.height + 1.16, 48.2);
      const upperRoof = new THREE.Mesh(new THREE.BoxGeometry(50.6, 0.92, 12.2), goldTileMat);
      upperRoof.position.set(0, box.height + 2.28, 48.2);
      root.add(plinth, frieze, soffit, cornice, upperRoof);

      // Stepped stone dentil blocks along the north eave cornice
      const dentilGeo = new THREE.BoxGeometry(0.46, 0.32, 0.42);
      const dentilInst = new THREE.InstancedMesh(dentilGeo, marbleMat, 45);
      for (let d = 0; d < 45; d++) {
        dummy.position.set(-26.4 + d * 1.2, box.height + 0.14, 40.78);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        dentilInst.setMatrixAt(d, dummy.matrix);
      }
      root.add(dentilInst);

      // Fluted 16-segment marble columns with stepped plinth base, astragal necking ring & abacus capital
      const colGeo = new THREE.CylinderGeometry(0.48, 0.56, 8.15, 16);
      const colBaseGeo = new THREE.BoxGeometry(1.52, 0.46, 1.52);
      const colTorusGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.16, 16);
      const colNeckGeo = new THREE.CylinderGeometry(0.55, 0.52, 0.16, 16);
      const colCapGeo = new THREE.BoxGeometry(1.56, 0.44, 1.56);
      for (let cx = -20; cx <= 20; cx += 4) {
        const cz = box.minZ - 0.32;
        const cBase = new THREE.Mesh(colBaseGeo, marbleMat);
        cBase.position.set(cx, 1.94, cz);
        const cTorus = new THREE.Mesh(colTorusGeo, marbleMat);
        cTorus.position.set(cx, 2.24, cz);
        const col = new THREE.Mesh(colGeo, marbleMat);
        col.position.set(cx, 6.26, cz);
        col.castShadow = true;
        col.receiveShadow = true;
        const cNeck = new THREE.Mesh(colNeckGeo, marbleMat);
        cNeck.position.set(cx, 10.22, cz);
        const cCap = new THREE.Mesh(colCapGeo, marbleMat);
        cCap.position.set(cx, 10.48, cz);
        root.add(cBase, cTorus, col, cNeck, cCap);
      }

      // Bronze-framed reflective glass windows with cross mullions catching HDR sky reflections
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.42, metalness: 0.65 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e2833, roughness: 0.12, metalness: 0.85 });
      for (const side of [-1, 1]) {
        for (const wz of [44.2, 48.2, 52.2]) {
          const xFace = side * (box.maxX + 0.05);
          const win = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 2.25), glassMat);
          win.position.set(xFace, 5.6, wz);
          const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.4, 0.14), frameMat);
          mullV.position.set(xFace, 5.6, wz);
          const mullH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 2.45), frameMat);
          mullH.position.set(xFace, 5.9, wz);
          const sill = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 2.6), marbleMat);
          sill.position.set(xFace, 3.42, wz);
          root.add(win, mullV, mullH, sill);
        }
      }
      for (let wx = -18; wx <= 18; wx += 6) {
        const zFace = box.minZ - 0.02;
        const win = new THREE.Mesh(new THREE.BoxGeometry(2.65, 4.2, 0.16), glassMat);
        win.position.set(wx, 5.6, zFace);
        const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.4, 0.24), frameMat);
        mullV.position.set(wx, 5.6, zFace);
        const mullH = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.14, 0.24), frameMat);
        mullH.position.set(wx, 5.9, zFace);
        const sill = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.2, 0.34), marbleMat);
        sill.position.set(wx, 3.42, zFace);
        root.add(win, mullV, mullH, sill);
      }

      // Grand north stepped entrance staircase with marble cheek walls & bronze terrace lamps
      for (let st = 0; st < 5; st++) {
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(11.6, 0.34, 0.56),
          graniteMat,
        );
        step.position.set(0, 0.17 + st * 0.31, box.minZ - 2.6 + st * 0.48);
        step.receiveShadow = true;
        root.add(step);
      }
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.4, 2.7), marbleMat);
        cheek.position.set(side * 6.1, 0.7, box.minZ - 1.5);
        const capBall = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 0.75), frameMat);
        capBall.position.set(side * 6.1, 1.62, box.minZ - 2.55);
        root.add(cheek, capBall);
      }
      // Subtle marble balustrade posts along plinth terrace corners
      for (let bx = -25.8; bx <= 25.8; bx += 4.3) {
        if (Math.abs(bx) < 6.4) continue;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.88, 0.32), marbleMat);
        post.position.set(bx, 2.15, box.minZ - 0.92);
        root.add(post);
      }
    } else if (box.kind === 'monument') {
      const step1 = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.72, 15.2), marbleMat);
      step1.position.set(0, 0.36, 16.8);
      step1.receiveShadow = true;
      const step2 = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.92, 11.6), marbleMat);
      step2.position.set(0, 1.16, 16.8);
      step2.receiveShadow = true;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.3, 4.4, 6.3), reliefMat);
      plinth.position.set(0, 3.65, 16.8);
      plinth.castShadow = true;
      const collar = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.45, 6.8), marbleMat);
      collar.position.set(0, 5.9, 16.8);
      const obelisk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 18.0, 2.2), graniteMat);
      obelisk.position.set(0, 14.8, 16.8);
      obelisk.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.65, 2.2, 4), marbleMat);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 24.8, 16.8);
      // Marble balustrade corners around upper terrace
      for (const [bx, bz] of [
        [-5.4, 11.2], [5.4, 11.2], [-5.4, 22.4], [5.4, 22.4],
      ]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.3, 0.45), marbleMat);
        post.position.set(bx, 2.15, bz);
        root.add(post);
      }
      for (let s = 0; s < 4; s++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 0.78), marbleMat);
        st.position.set(0, 0.14 + s * 0.24, 9.5 + s * 0.65);
        st.receiveShadow = true;
        root.add(st);
      }
      root.add(step1, step2, plinth, collar, obelisk, cap);
    } else if (box.kind === 'hutong') {
      const hw = box.maxX - box.minX;
      const hd = box.maxZ - box.minZ;
      const hcx = (box.minX + box.maxX) / 2;
      const hcz = (box.minZ + box.maxZ) / 2;
      root.add(createTiledBox(box, hutongMat));

      // Pitched grey-tile Beijing courtyard roof with overhanging eaves & ridge beam
      const baseEave = new THREE.Mesh(
        new THREE.BoxGeometry(hw + 0.85, 0.36, hd + 0.85),
        roofDarkMat,
      );
      baseEave.position.set(hcx, box.height + 0.18, hcz);
      baseEave.castShadow = true;
      const slope = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(hw, hd) * 0.64, 2.15, 4),
        roofDarkMat,
      );
      slope.rotation.y = Math.PI / 4;
      slope.scale.set((hw + 0.95) / Math.max(hw, hd), 0.95, (hd + 0.95) / Math.max(hw, hd));
      slope.position.set(hcx, box.height + 1.24, hcz);
      slope.castShadow = true;
      const ridgeBeam = new THREE.Mesh(
        new THREE.BoxGeometry(hw >= hd ? Math.max(1.5, hw * 0.56) : 0.44, 0.34, hd > hw ? Math.max(1.5, hd * 0.56) : 0.44),
        roofDarkMat,
      );
      ridgeBeam.position.set(hcx, box.height + 2.22, hcz);
      root.add(baseEave, slope, ridgeBeam);

      // Doorway canopy, carved stone drum piers & framed lattice windows facing the square
      const doorMat = new THREE.MeshStandardMaterial({ color: 0x6c241b, roughness: 0.82 });
      const winGlassMat = new THREE.MeshStandardMaterial({ color: 0x222c36, roughness: 0.16, metalness: 0.72 });
      const trimWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b3324, roughness: 0.85 });
      const dirSign = box.minX < 0 ? 1 : -1;
      const faceX = box.minX < 0 ? box.maxX + 0.08 : box.minX - 0.08;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 1.58), doorMat);
      door.position.set(faceX, 1.2, hcz);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 2.4), roofDarkMat);
      canopy.position.set(faceX + dirSign * 0.3, 2.68, hcz);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 2.05), marbleMat);
      lintel.position.set(faceX, 2.44, hcz);
      root.add(door, canopy, lintel);
      for (const pz of [-1.02, 1.02]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.34), marbleMat);
        pier.position.set(faceX + dirSign * 0.18, 0.36, hcz + pz);
        root.add(pier);
      }
      // Side lattice windows along the hutong street facade
      for (const offZ of [-hd * 0.28, hd * 0.28]) {
        if (Math.abs(offZ) < 1.8) continue;
        const wx = faceX;
        const wz = hcz + offZ;
        const pane = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 1.5), winGlassMat);
        pane.position.set(wx, 2.2, wz);
        const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.46, 0.1), trimWoodMat);
        mullV.position.set(wx, 2.2, wz);
        const mullH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 1.6), trimWoodMat);
        mullH.position.set(wx, 2.28, wz);
        const sill = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 1.75), marbleMat);
        sill.position.set(wx, 1.48, wz);
        root.add(pane, mullV, mullH, sill);
      }
    } else if (box.kind === 'camp_tent') {
      const tentGroup = new THREE.Group();
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      tentGroup.position.set(cx, 0, cz);
      tentGroup.rotation.y = 0;

      const canvasMat = new THREE.MeshStandardMaterial({
        color: box.id === 'tent-a' ? 0x365b78 : 0xaa8941,
        roughness: 0.9,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2b, roughness: 0.92 });
      const darkInterior = new THREE.MeshBasicMaterial({ color: 0x161412 });

      const bodyGeo = new THREE.CylinderGeometry(1.72, 1.72, 3.1, 3);
      bodyGeo.rotateX(Math.PI / 2);
      const canopy = new THREE.Mesh(bodyGeo, canvasMat);
      canopy.position.y = 0.88;
      canopy.scale.set(1.12, 1.0, 1.0);
      canopy.castShadow = true;
      canopy.receiveShadow = true;

      const opening = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.28, 0.12), darkInterior);
      opening.position.set(0, 0.64, -1.52);

      const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.3, 6), woodMat);
      ridge.rotation.x = Math.PI / 2;
      ridge.position.y = 2.02;

      const poleFront = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.05, 6), woodMat);
      poleFront.position.set(0, 1.02, -1.56);
      const poleBack = poleFront.clone();
      poleBack.position.set(0, 1.02, 1.56);

      const groundSheet = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.08, 3.3),
        new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.96 }),
      );
      groundSheet.position.y = 0.04;

      tentGroup.add(groundSheet, canopy, opening, ridge, poleFront, poleBack);
      root.add(tentGroup);
      fallback.tents.push(tentGroup);
    }
  }

  // Flagpole with subtle marble plinth
  const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.8, 12), marbleMat);
  poleBase.position.set(0, 0.4, -8.5);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.14, 18.5, 10),
    new THREE.MeshStandardMaterial({ color: 0xcbd0d4, metalness: 0.78, roughness: 0.25 }),
  );
  pole.position.set(0, 9.6, -8.5);
  root.add(poleBase, pole);

  // Underpass entrances (high-res crisp Chinese signboards)
  const underpassTex = makeTextSign('地下通道', '#22201c', '#e6b85c');
  const jacketTex = makeTextSign('市民补给/换衣', '#21302b', '#a8e0c2');
  for (const zone of SAFE_ZONES) {
    if (zone.kind === 'underpass') {
      const portal = new THREE.Group();
      portal.position.set(zone.x, 0, 33);
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x454440, roughness: 0.84 });
      const back = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.8, 0.6), hoodMat);
      back.position.set(0, 1.4, 2.4);
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.8, 4.6), hoodMat);
      sideL.position.set(-2.6, 1.4, 0.2);
      const sideR = sideL.clone();
      sideR.position.set(2.6, 1.4, 0.2);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.4, 4.8), hoodMat);
      roof.position.set(0, 2.85, 0.2);
      const pit = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 4.0),
        new THREE.MeshBasicMaterial({ color: 0x0f1011 }),
      );
      pit.rotation.x = -Math.PI / 2;
      pit.position.set(0, 0.03, 0.2);
      const signFront = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 0.96),
        new THREE.MeshBasicMaterial({ map: underpassTex }),
      );
      signFront.position.set(0, 3.55, -1.96);
      signFront.rotation.y = Math.PI;
      const signBack = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 0.96),
        new THREE.MeshBasicMaterial({ map: underpassTex }),
      );
      signBack.position.set(0, 3.55, -2.02);
      portal.add(back, sideL, sideR, roof, pit, signFront, signBack);
      root.add(portal);
      fallback.underpasses.push(portal);
    }
  }

  for (const sx of [-54.5, 54.5]) {
    const stall = new THREE.Group();
    stall.position.set(sx, 0, 12);
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(3.3, 0.18, 2.5),
      new THREE.MeshStandardMaterial({ color: 0x3b6355, roughness: 0.85 }),
    );
    awning.position.y = 2.6;
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x453b31, roughness: 0.9 });
    for (const [px, pz] of [
      [-1.4, -1.0], [1.4, -1.0], [-1.4, 1.0], [1.4, 1.0],
    ]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 1.3, pz);
      stall.add(post);
    }
    const signFront = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 0.92),
      new THREE.MeshBasicMaterial({ map: jacketTex }),
    );
    signFront.position.set(0, 3.25, 0.03);
    const signBack = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 0.92),
      new THREE.MeshBasicMaterial({ map: jacketTex }),
    );
    signBack.position.set(0, 3.25, -0.03);
    signBack.rotation.y = Math.PI;
    stall.add(awning, signFront, signBack);
    root.add(stall);
  }

  // Barricades
  const barricadeMat = new THREE.MeshStandardMaterial({
    map: textures.barricade,
    roughness: 0.8,
    metalness: 0.14,
  });
  const barricadeMeshes = new Map<string, THREE.Object3D>();
  for (const bar of INITIAL_BARRICADES) {
    const m = createTiledBox(bar, barricadeMat, true);
    root.add(m);
    barricadeMeshes.set(bar.id, m);
  }

  // Notice boards on north red wall (uses real poster_board WebP PBR texture when loaded)
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.92, metalness: 0.02 });
  for (const bx of [-29, 29]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.4, 3.2, 0.25), boardMat);
    board.position.set(bx, 2.2, -36.25);
    const border = new THREE.Mesh(new THREE.BoxGeometry(5.7, 3.5, 0.14), marbleMat);
    border.position.set(bx, 2.2, -36.32);
    root.add(board, border);
    fallback.noticeBoards.push(board, border);
  }

  // Classic Chang'an Ave streetlamps with warm radial glow halos
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b302d, roughness: 0.42, metalness: 0.72 });
  const lampHeadMaterial = new THREE.MeshBasicMaterial({ color: 0xffe4ad });
  const lampHaloMat = new THREE.SpriteMaterial({
    map: textures.lampGlow,
    transparent: true,
    depthWrite: false,
    opacity: 0.0,
  });
  const lampPositions = LAMP_POSITIONS;
  const lampPoleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.17, 7.6, 8),
    poleMat,
    lampPositions.length,
  );
  const lampBulbInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    lampHeadMaterial,
    lampPositions.length,
  );
  const haloGroup = new THREE.Group();
  const lampConeMat = new THREE.MeshBasicMaterial({
    color: 0xffc97a,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lampConeGeo = new THREE.ConeGeometry(3.8, 7.6, 12, 1, true);
  const lampConeInst = new THREE.InstancedMesh(lampConeGeo, lampConeMat, lampPositions.length);
  lampPositions.forEach(([x, z], i) => {
    dummy.position.set(x, 3.8, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 7.65, z);
    dummy.updateMatrix();
    lampBulbInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 3.85, z);
    dummy.updateMatrix();
    lampConeInst.setMatrixAt(i, dummy.matrix);

    const halo = new THREE.Sprite(lampHaloMat);
    halo.position.set(x, 7.65, z);
    halo.scale.set(6.2, 6.2, 1);
    haloGroup.add(halo);
  });
  root.add(lampPoleInst, lampBulbInst, lampConeInst, haloGroup);
  fallback.lampPoles.push(lampPoleInst, lampBulbInst);

  const streetLights: THREE.PointLight[] = [];
  for (const [lx, lz] of [
    [-26, -22], [26, -22], [0, 6], [-46, 12], [46, 12],
  ]) {
    const pl = new THREE.PointLight(0xffcb7f, 0, 34, 1.4);
    pl.position.set(lx, 7.2, lz);
    scene.add(pl);
    streetLights.push(pl);
  }

  // Layered pines near wall corners & memorial hall (richer 2-tier foliage!)
  const treeCoords = TREE_COORDS;
  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.24, 0.36, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.94 }),
    treeCoords.length,
  );
  const foliageLow = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.6, 4.4, 8),
    new THREE.MeshStandardMaterial({ color: 0x26422a, roughness: 0.88 }),
    treeCoords.length,
  );
  const foliageTop = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.9, 4.0, 8),
    new THREE.MeshStandardMaterial({ color: 0x2f5133, roughness: 0.88 }),
    treeCoords.length,
  );
  treeCoords.forEach(([x, z], i) => {
    dummy.position.set(x, 1.6, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.2, z);
    dummy.updateMatrix();
    foliageLow.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 6.4, z);
    dummy.updateMatrix();
    foliageTop.setMatrixAt(i, dummy.matrix);
  });
  root.add(trunkInst, foliageLow, foliageTop);
  fallback.trees.push(trunkInst, foliageLow, foliageTop);

  // Realistic paired crowd silhouettes (coat torsos + distinct rounded heads + contact shadows!)
  const crowdBaseTransforms: Array<{ x: number; z: number; rotY: number; scaleY: number; phase: number }> = [];
  const crowdZones = SAFE_ZONES.filter((z) => z.kind === 'crowd');
  crowdZones.forEach((zone, zi) => {
    const count = 9;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + zi * 0.7;
      const rad = i === 0 ? 0.5 : 1.7 + (i % 3) * 0.85;
      crowdBaseTransforms.push({
        x: zone.x + Math.cos(ang) * rad,
        z: zone.z + Math.sin(ang) * rad,
        rotY: ang + Math.PI * 0.5,
        scaleY: 0.92 + ((i * 7 + zi) % 5) * 0.04,
        phase: zi * 1.9 + i * 0.8,
      });
    }
  });
  const torsoGeo = new THREE.BoxGeometry(0.46, 0.86, 0.28);
  torsoGeo.translate(0, 1.0, 0);
  const crowdMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
  });
  const crowdInstancedMesh = new THREE.InstancedMesh(torsoGeo, crowdMat, crowdBaseTransforms.length);
  const crowdLegsInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.32, 0.62, 0.2).translate(0, 0.31, 0),
    new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.9 }),
    crowdBaseTransforms.length,
  );
  const crowdHeadsInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.145, 8, 8).translate(0, 1.6, 0),
    new THREE.MeshStandardMaterial({ color: 0xcba180, roughness: 0.7 }),
    crowdBaseTransforms.length,
  );
  const crowdHairInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.152, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.62, 0),
    new THREE.MeshStandardMaterial({ color: 0x1d1c1a, roughness: 0.86 }),
    crowdBaseTransforms.length,
  );
  const crowdShadowInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2).translate(0, 0.032, 0),
    new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.65 }),
    crowdBaseTransforms.length,
  );
  const palette = [0x4c5d72, 0x6b5c4d, 0x52645a, 0x8d8272, 0x3f4754, 0x7b4f45];
  crowdBaseTransforms.forEach((_, idx) => {
    crowdInstancedMesh.setColorAt(idx, new THREE.Color(palette[idx % palette.length]));
  });
  if (crowdInstancedMesh.instanceColor) crowdInstancedMesh.instanceColor.needsUpdate = true;
  root.add(crowdInstancedMesh, crowdLegsInst, crowdHeadsInst, crowdHairInst, crowdShadowInst);

  // Subtle floating atmospheric dust / haze motes
  const dustCount = 160;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 140;
    dustPos[i * 3 + 1] = 0.8 + Math.random() * 14;
    dustPos[i * 3 + 2] = -36 + Math.random() * 82;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xe6dcc8,
    size: 0.24,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  root.add(dustPoints);

  // Interactable rings & soft vertical beams
  const interactableMarkers = new Map<
    string,
    { group: THREE.Group; ring: THREE.Mesh; beacon: THREE.Mesh }
  >();
  for (const def of INTERACTABLES) {
    const group = new THREE.Group();
    group.position.set(def.x, 0.05, def.z);
    const color =
      def.kind === 'burn_barricade'
        ? 0xe05d38
        : def.kind === 'jacket_swap'
          ? 0x4ca683
          : def.kind === 'exit_gate'
            ? 0x72b0f2
            : 0xe6b85c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(def.radius * 0.52, def.radius * 0.65, 28),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.42, 3.6, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beacon.position.y = 1.8;
    group.add(ring, beacon);
    root.add(group);
    interactableMarkers.set(def.id, { group, ring, beacon });
  }

  // Real PBR textures: instant core WebP first, then progressive 2K cinema PBR + AO + true linear HDRI
  const pbrTargets: PbrMaterialTarget[] = [
    { material: groundMat, baseName: 'square_paver', repeatX: 84, repeatY: 62, normalScale: 0.78, skipNormalOnLow: true },
    { material: roadMat, baseName: 'asphalt_road', repeatX: 48, repeatY: 4, normalScale: 0.95, skipNormalOnLow: true },
    { material: redWallMat, baseName: 'red_wall', repeatX: 4, repeatY: 1, normalScale: 0.85 },
    { material: hutongMat, baseName: 'hutong_brick', repeatX: 3, repeatY: 1.5, normalScale: 1.05 },
    { material: goldTileMat, baseName: 'gold_tile', repeatX: 8, repeatY: 3, normalScale: 0.75 },
    { material: marbleMat, baseName: 'white_marble_pillar', repeatX: 2, repeatY: 1, normalScale: 0.65, skipNormalOnLow: true },
    { material: graniteMat, baseName: 'granite_steps', repeatX: 2, repeatY: 2, normalScale: 0.72, skipNormalOnLow: true },
    { material: barricadeMat, baseName: 'concrete_barricade', repeatX: 1, repeatY: 1, normalScale: 0.85 },
    { material: boardMat, baseName: 'poster_paper_text', repeatX: 1, repeatY: 1, normalScale: 0.35 },
  ];
  groundMat.roughness = 0.74;
  roadMat.roughness = 0.66;
  roadMat.metalness = 0.14;
  let currentTier: QualityTier = 'high';
  let glbCrowd: CrowdGlbCluster | null = null;
  let extraPropsGroup: THREE.Group | null = null;
  let treeSwayUpdater: ((timeSec: number) => void) | null = null;

  upgradeMaterialsWithWebp(pbrTargets, true);
  void loadGlbCrowdClusters(
    crowdBaseTransforms,
    root,
    (cluster) => {
      glbCrowd = cluster;
      glbCrowd.root.visible = true;
      crowdInstancedMesh.visible = false;
      crowdLegsInst.visible = false;
      crowdHeadsInst.visible = false;
      crowdHairInst.visible = false;
      crowdShadowInst.visible = false;
    },
    textures.contactShadow,
  );

  void loadBatch2WorldProps(
    root,
    barricadeMeshes,
    treeCoords,
    lampPositions,
    fallback,
    textures.contactShadow,
    (fn) => {
      treeSwayUpdater = fn;
    },
  ).then((grp) => {
    extraPropsGroup = grp;
    extraPropsGroup.visible = currentTier !== 'low';
  });

  // Merge static architectural meshes sharing materials (gatehouse arches/posts, memorial columns/steps, hutong roofs/windows)
  const mergeSkip = new Set<THREE.Object3D>([
    ...barricadeMeshes.values(),
    ...fallback.huabiao,
    ...fallback.underpasses,
    ...fallback.noticeBoards,
    ...fallback.tents,
    ...fallback.trees,
    ...fallback.lampPoles,
    ...gateGlows,
    haloGroup,
    dustPoints,
  ]);
  for (const m of interactableMarkers.values()) {
    mergeSkip.add(m.group);
  }
  if (wetRoad.mesh) mergeSkip.add(wetRoad.mesh);
  mergeStaticByMaterial(root, mergeSkip);

  let crowdSkip = false;
  let crowdAccumDt = 0;
  const updateCrowdSway = (time: number, dt = 0.016, camX?: number, camZ?: number, camYaw?: number) => {
    wetRoad.update(time);
    treeSwayUpdater?.(time);
    if (glbCrowd && glbCrowd.root.visible) {
      const hasCam = camX !== undefined && camZ !== undefined && camYaw !== undefined;
      for (const w of glbCrowd.walkers) {
        const len = Math.max(1, Math.hypot(w.x1 - w.x0, w.z1 - w.z0));
        w.progress += ((w.speed * dt) / len) * w.dir;
        if (w.progress >= 1) {
          w.progress = 1;
          w.dir = -1;
        } else if (w.progress <= 0) {
          w.progress = 0;
          w.dir = 1;
        }
        const wx = THREE.MathUtils.lerp(w.x0, w.x1, w.progress);
        const wz = THREE.MathUtils.lerp(w.z0, w.z1, w.progress);
        w.obj.position.set(wx, 0, wz);
        const dx = (w.x1 - w.x0) * w.dir;
        const dz = (w.z1 - w.z0) * w.dir;
        w.obj.rotation.y = Math.atan2(dx, dz);
        // Hide sidewalk walkers strictly outside view cone + distance
        if (hasCam) {
          w.obj.visible = isInViewCone(camX, camZ, camYaw, wx, wz, 0.12, 95);
        }
      }
      crowdAccumDt += dt;
      crowdSkip = !crowdSkip;
      if (!crowdSkip) {
        const step = crowdAccumDt;
        crowdAccumDt = 0;
        for (const m of glbCrowd.mixers) {
          const obj = m.getRoot() as THREE.Object3D;
          const anchor = obj.parent && obj.parent !== glbCrowd.root ? obj.parent : obj;
          if (!obj.visible || !anchor.visible) continue;
          if (hasCam && !isInViewCone(camX, camZ, camYaw, anchor.position.x, anchor.position.z, 0.05, 85)) {
            continue;
          }
          m.update(step);
        }
      }
    } else {
      crowdBaseTransforms.forEach((c, i) => {
        dummy.position.set(c.x, 0, c.z);
        dummy.rotation.set(Math.sin(time * 1.4 + c.phase) * 0.022, c.rotY, 0);
        dummy.scale.set(1, c.scaleY + Math.sin(time * 2.1 + c.phase) * 0.012, 1);
        dummy.updateMatrix();
        crowdInstancedMesh.setMatrixAt(i, dummy.matrix);
        crowdLegsInst.setMatrixAt(i, dummy.matrix);
        crowdHeadsInst.setMatrixAt(i, dummy.matrix);
        crowdHairInst.setMatrixAt(i, dummy.matrix);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crowdShadowInst.setMatrixAt(i, dummy.matrix);
      });
      crowdInstancedMesh.instanceMatrix.needsUpdate = true;
      crowdLegsInst.instanceMatrix.needsUpdate = true;
      crowdHeadsInst.instanceMatrix.needsUpdate = true;
      crowdHairInst.instanceMatrix.needsUpdate = true;
      crowdShadowInst.instanceMatrix.needsUpdate = true;
    }
    dustPoints.rotation.y = Math.sin(time * 0.06) * 0.08;
  };
  updateCrowdSway(0, 0.016);

  const applyEnvFromEquirect = (key: string, tex: THREE.Texture | null, topHex: number, horHex: number, botHex: number) => {
    if (!pmrem || !envEnabled) {
      scene.environment = null;
      return;
    }
    const cached = envCache.get(key);
    if (cached) {
      scene.environment = cached;
      return;
    }
    if (tex) {
      const rt = pmrem.fromEquirectangular(tex);
      envCache.set(key, rt.texture);
      scene.environment = rt.texture;
      return;
    }
    rebuildEnv(`fb-${key}`, topHex, horHex, botHex);
  };

  const applyTimeOfDay = (tod: TimeOfDay, blackout: boolean) => {
    lastTod = tod;
    lastBlackout = blackout;
    wetRoad.setTimeOfDay(tod, blackout);
    bakedLightmaps.setTimeOfDay(tod, blackout);
    if (tod === 'morning') {
      const hdr = cinemaHdrs.morning;
      const bgTex = hdr ?? skyboxes.dawn;
      if (bgTex) {
        scene.background = bgTex;
        sky.mesh.visible = false;
      } else {
        scene.background = null;
        sky.mesh.visible = true;
        sky.uniforms.uTopColor.value.setHex(0x4b77a8);
        sky.uniforms.uHorizonColor.value.setHex(0xdfd3be);
        sky.uniforms.uBottomColor.value.setHex(0x6e685c);
        sky.uniforms.uSunDir.value.set(0.6, 0.36, 0.55);
        sky.uniforms.uSunColor.value.setHex(0xfff1cc);
        sky.uniforms.uSunGlow.value = 1.0;
      }
      scene.fog = new THREE.FogExp2(0xc9c4ba, 0.0068);
      sunLight.color.setHex(0xffe9c7);
      sunLight.intensity = 2.05;
      sunLight.position.set(52, 42, 34);
      hemiLight.color.setHex(0xd4e4f7);
      hemiLight.groundColor.setHex(0x524c44);
      hemiLight.intensity = 0.78;
      fillLight.color.setHex(0x88a8cf);
      fillLight.intensity = 0.44;
      lampHeadMaterial.color.setHex(0x9ea09b);
      lampHaloMat.opacity = 0.0;
      lampConeMat.opacity = 0.0;
      monumentUplight.intensity = 0;
      gateGlows.forEach((g) => (g.visible = false));
      dustMat.color.setHex(0xede4d0);
      dustMat.opacity = 0.36;
      streetLights.forEach((l) => (l.intensity = 0));
      applyEnvFromEquirect(hdr ? 'hdr-morning' : 'eq-morning', bgTex, 0x5c89b8, 0xd8cbb6, 0x5c564a);
    } else if (tod === 'dusk') {
      const hdr = cinemaHdrs.dusk;
      if (!hdr) {
        void ensureCinemaHdri('dusk').then((tex) => {
          if (tex) {
            cinemaHdrs.dusk = tex;
            if (lastTod === 'dusk') applyTimeOfDay('dusk', lastBlackout);
          }
        });
      }
      const bgTex = hdr ?? skyboxes.dusk;
      if (bgTex) {
        scene.background = bgTex;
        sky.mesh.visible = false;
      } else {
        scene.background = null;
        sky.mesh.visible = true;
        sky.uniforms.uTopColor.value.setHex(0x2d354c);
        sky.uniforms.uHorizonColor.value.setHex(0xd98c57);
        sky.uniforms.uBottomColor.value.setHex(0x3a3029);
        sky.uniforms.uSunDir.value.set(-0.85, 0.14, -0.35);
        sky.uniforms.uSunColor.value.setHex(0xffb870);
        sky.uniforms.uSunGlow.value = 1.25;
      }
      scene.fog = new THREE.FogExp2(0x7d5d4a, 0.0088);
      sunLight.color.setHex(0xffae64);
      sunLight.intensity = 1.65;
      sunLight.position.set(-58, 19, -16);
      hemiLight.color.setHex(0xc49c82);
      hemiLight.groundColor.setHex(0x3d332d);
      hemiLight.intensity = 0.72;
      fillLight.color.setHex(0x788eb5);
      fillLight.intensity = 0.38;
      lampHeadMaterial.color.setHex(blackout ? 0x262421 : 0xffd58f);
      lampHaloMat.opacity = blackout ? 0.0 : 0.68;
      lampConeMat.opacity = blackout ? 0.0 : 0.055;
      monumentUplight.intensity = blackout ? 0 : 14;
      gateGlows.forEach((g) => (g.visible = !blackout));
      dustMat.color.setHex(0xf2cfa2);
      dustMat.opacity = 0.38;
      streetLights.forEach((l) => (l.intensity = blackout ? 0 : 18));
      applyEnvFromEquirect(hdr ? 'hdr-dusk' : 'eq-dusk', bgTex, 0x37415c, 0xcc8858, 0x38302a);
    } else {
      const hdr = cinemaHdrs.night;
      if (!hdr && !blackout) {
        void ensureCinemaHdri('night').then((tex) => {
          if (tex) {
            cinemaHdrs.night = tex;
            if (lastTod === 'night' && !lastBlackout) applyTimeOfDay('night', false);
          }
        });
      }
      const bgTex = hdr ?? skyboxes.night;
      const top = blackout ? 0x090d16 : 0x131b30;
      const hor = blackout ? 0x151b28 : 0x313c57;
      if (bgTex && !blackout) {
        scene.background = bgTex;
        sky.mesh.visible = false;
      } else {
        scene.background = null;
        sky.mesh.visible = true;
        sky.uniforms.uTopColor.value.setHex(top);
        sky.uniforms.uHorizonColor.value.setHex(hor);
        sky.uniforms.uBottomColor.value.setHex(0x0c0e12);
        sky.uniforms.uSunDir.value.set(0.32, 0.42, -0.78);
        sky.uniforms.uSunColor.value.setHex(0xa8bce0);
        sky.uniforms.uSunGlow.value = blackout ? 0.25 : 0.62;
      }
      scene.fog = new THREE.FogExp2(hor, blackout ? 0.014 : 0.0094);
      sunLight.color.setHex(0x9fb8e0);
      sunLight.intensity = blackout ? 0.56 : 1.18;
      sunLight.position.set(25, 48, 22);
      hemiLight.color.setHex(blackout ? 0x3b4a64 : 0x677ea4);
      hemiLight.groundColor.setHex(0x282d38);
      hemiLight.intensity = blackout ? 0.62 : 0.94;
      fillLight.color.setHex(0x7c96bf);
      fillLight.intensity = blackout ? 0.34 : 0.56;
      lampHeadMaterial.color.setHex(blackout ? 0x1e1f22 : 0xffe0a4);
      lampHaloMat.opacity = blackout ? 0.0 : 0.78;
      lampConeMat.opacity = blackout ? 0.0 : 0.095;
      monumentUplight.intensity = blackout ? 0 : 22;
      gateGlows.forEach((g) => (g.visible = !blackout));
      dustMat.color.setHex(0xaab5c7);
      dustMat.opacity = blackout ? 0.18 : 0.3;
      streetLights.forEach((l) => (l.intensity = blackout ? 0 : 26));
      applyEnvFromEquirect(blackout ? 'eq-night-blk' : hdr ? 'hdr-night' : 'eq-night', bgTex, top, hor, 0x202530);
    }
  };

  void loadEquirectSkyboxes().then((pair) => {
    skyboxes = pair;
    applyTimeOfDay(lastTod, lastBlackout);
  });

  const startCinemaStreaming = () => {
    void streamCinemaPack({
      root,
      renderer,
      targets: pbrTargets,
      onHdrReady: (hdrs) => {
        cinemaHdrs = hdrs;
        applyTimeOfDay(lastTod, lastBlackout);
      },
    });
  };

  const applyQuality = (tier: QualityTier) => {
    currentTier = tier;
    bakedLightmaps.setQuality(tier);
    const enableShadows = tier !== 'low';
    envEnabled = tier !== 'low';
    if (!envEnabled) scene.environment = null;
    sunLight.castShadow = enableShadows;
    dustPoints.visible = tier === 'high';
    haloGroup.visible = tier !== 'low';
    if (extraPropsGroup) extraPropsGroup.visible = tier !== 'low';
    for (const t of pbrTargets) {
      if (t.loadedNormal && t.skipNormalOnLow) {
        t.material.normalMap = tier === 'low' ? null : t.loadedNormal;
        t.material.needsUpdate = true;
      }
    }
    if (glbCrowd) {
      glbCrowd.root.visible = true;
      crowdInstancedMesh.visible = false;
      crowdLegsInst.visible = false;
      crowdHeadsInst.visible = false;
      crowdHairInst.visible = false;
      crowdShadowInst.visible = false;
    }
    const size = swRender ? 1024 : tier === 'high' ? 2048 : 1024;
    if (enableShadows && sunLight.shadow.mapSize.x !== size) {
      sunLight.shadow.mapSize.set(size, size);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    streetLights.forEach((pl, idx) => {
      pl.visible = tier === 'low' ? idx < 2 : true;
    });
  };

  const resetBarricades = () => {
    pooledFireLight.intensity = 0;
    barricadeMeshes.forEach((obj) => {
      obj.visible = true;
      obj.position.y = obj instanceof THREE.Group ? 0 : 0.575;
      obj.rotation.set(0, obj instanceof THREE.Group ? obj.rotation.y : 0, 0);
      obj.scale.set(1, 1, 1);
    });
  };

  const sunOffset = new THREE.Vector3();
  const updateShadowFocus = (x: number, z: number, camYaw?: number) => {
    if (!sunLight.castShadow) return;
    const shift = camYaw !== undefined ? 16 : 0;
    const tx = camYaw !== undefined ? x - Math.sin(camYaw) * shift : x;
    const tz = camYaw !== undefined ? z - Math.cos(camYaw) * shift : z;
    // Snap shadow camera target to 1m grid to prevent shimmering edges when walking/riding
    const sx = Math.round(tx);
    const sz = Math.round(tz);
    if (sunLight.target.position.x === sx && sunLight.target.position.z === sz) return;
    if (lastTod === 'morning') sunOffset.set(52, 42, 34);
    else if (lastTod === 'dusk') sunOffset.set(-58, 19, -16);
    else sunOffset.set(25, 48, 22);
    sunLight.target.position.set(sx, 0, sz);
    sunLight.position.set(sx + sunOffset.x, sunOffset.y, sz + sunOffset.z);
    sunLight.target.updateMatrixWorld();
  };

  const burnBarricadeVisual = (id: string): THREE.Object3D => {
    const existing = barricadeMeshes.get(id);
    const flameGroup = new THREE.Group();
    if (existing) {
      flameGroup.position.set(existing.position.x, 1.1, existing.position.z);
      pooledFireLight.position.set(existing.position.x, 2.3, existing.position.z);
    }
    pooledFireLight.intensity = 18;
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff7b29,
      transparent: true,
      opacity: 0.85,
    });
    const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 7), flameMat);
    f1.position.set(-0.8, 0.9, 0);
    const f2 = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.8, 7), flameMat);
    f2.position.set(0.1, 1.2, 0.1);
    const f3 = new THREE.Mesh(
      new THREE.ConeGeometry(0.8, 1.9, 7),
      new THREE.MeshBasicMaterial({ color: 0xffca4b, transparent: true, opacity: 0.9 }),
    );
    f3.position.set(0.9, 0.85, -0.1);
    flameGroup.add(f1, f2, f3);
    root.add(flameGroup);
    return flameGroup;
  };

  return {
    root,
    barricadeMeshes,
    interactableMarkers,
    crowdInstancedMesh,
    crowdBaseTransforms,
    lampHeadMaterial,
    streetLights,
    sunLight,
    hemiLight,
    fillLight,
    applyTimeOfDay,
    applyQuality,
    updateCrowdSway,
    updateShadowFocus,
    setOpenWorldMode: (enabled: boolean) => openWorldLayer.setEnabled(enabled),
    updateOpenWorldCulling: (x: number, z: number) => openWorldLayer.updateCulling(x, z),
    resetBarricades,
    burnBarricadeVisual,
    startCinemaStreaming,
  };
}
