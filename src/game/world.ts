import * as THREE from 'three';
import type { Aabb2D, QualityTier, TimeOfDay } from '../types.ts';
import {
  INITIAL_BARRICADES,
  INTERACTABLES,
  ROAD_BOUNDS,
  SAFE_ZONES,
  STATIC_COLLIDERS,
} from './constants.ts';
import type { ProceduralTextureSet } from './textures.ts';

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
  updateCrowdSway: (time: number) => void;
  resetBarricades: () => void;
  burnBarricadeVisual: (id: string) => THREE.Object3D;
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

export function buildWorld(scene: THREE.Scene, textures: ProceduralTextureSet): WorldHandles {
  const root = new THREE.Group();
  scene.add(root);

  // Lighting rig
  const hemiLight = new THREE.HemisphereLight(0xdbe4ef, 0x4b473e, 0.72);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.45);
  sunLight.position.set(42, 62, 34);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 185;
  const sd = 76;
  sunLight.shadow.camera.left = -sd;
  sunLight.shadow.camera.right = sd;
  sunLight.shadow.camera.top = sd;
  sunLight.shadow.camera.bottom = -sd;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0x90a8c8, 0.35);
  fillLight.position.set(-40, 28, -32);
  scene.add(fillLight);

  // Ground: stone square base
  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.squarePaver,
    roughnessMap: textures.squarePaverRough,
    roughness: 0.9,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(176, 128), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, 5);
  ground.receiveShadow = true;
  root.add(ground);

  // Subtle hutong side paving pads
  const hutongGroundMat = new THREE.MeshStandardMaterial({
    color: 0x4c4a46,
    roughness: 0.94,
    metalness: 0.02,
  });
  const westAlleyFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 56), hutongGroundMat);
  westAlleyFloor.rotation.x = -Math.PI / 2;
  westAlleyFloor.position.set(-56, 0.015, 16);
  westAlleyFloor.receiveShadow = true;
  const eastAlleyFloor = westAlleyFloor.clone();
  eastAlleyFloor.position.set(56, 0.015, 16);
  root.add(westAlleyFloor, eastAlleyFloor);

  // Chang'an Avenue main asphalt road
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    roughnessMap: textures.asphaltRough,
    roughness: 0.88,
    metalness: 0.06,
  });
  const roadDepth = ROAD_BOUNDS.maxZ - ROAD_BOUNDS.minZ;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(170, roadDepth), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.03, ROAD_BOUNDS.centerZ);
  road.receiveShadow = true;
  root.add(road);

  // Curbs & road lane markings (instanced for minimal draw calls)
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd9d4c4, transparent: true, opacity: 0.78 });
  const centerLineMat = new THREE.MeshBasicMaterial({ color: 0xc99c3c, transparent: true, opacity: 0.85 });
  const yellowLine = new THREE.Mesh(new THREE.PlaneGeometry(164, 0.28), centerLineMat);
  yellowLine.rotation.x = -Math.PI / 2;
  yellowLine.position.set(0, 0.04, ROAD_BOUNDS.centerZ);
  root.add(yellowLine);

  const dashGeo = new THREE.PlaneGeometry(4.2, 0.2);
  const dashCount = 40;
  const dashes = new THREE.InstancedMesh(dashGeo, stripeMat, dashCount);
  const dummy = new THREE.Object3D();
  let di = 0;
  for (let laneZ of [-26.5, -17.5]) {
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

  // Crosswalk stripes linking north red wall to central square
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

  // Materials for historic landmarks and hutong bricks
  const redWallMat = new THREE.MeshStandardMaterial({
    map: textures.redWall,
    bumpMap: textures.redWallBump,
    bumpScale: 0.08,
    roughness: 0.85,
    metalness: 0.04,
  });
  const goldTileMat = new THREE.MeshStandardMaterial({
    map: textures.goldTile,
    roughness: 0.42,
    metalness: 0.25,
  });
  const hutongMat = new THREE.MeshStandardMaterial({
    map: textures.hutongBrick,
    bumpMap: textures.hutongBrickBump,
    bumpScale: 0.12,
    roughness: 0.92,
    metalness: 0.02,
  });
  const graniteMat = new THREE.MeshStandardMaterial({
    map: textures.granite,
    roughness: 0.78,
    metalness: 0.05,
  });
  const roofDarkMat = new THREE.MeshStandardMaterial({
    color: 0x3b3d3e,
    roughness: 0.86,
    metalness: 0.08,
  });

  // Build static architectural blocks from the authoritative collider list
  for (const box of STATIC_COLLIDERS) {
    if (box.tankOnly) continue; // Invisible navigation barrier for tanks
    if (box.kind === 'city_wall') {
      const m = createTiledBox(box, redWallMat);
      root.add(m);
      // Glazed coping ridge on top of red wall
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(box.maxX - box.minX, 0.65, box.maxZ - box.minZ + 0.5),
        goldTileMat,
      );
      cap.position.set((box.minX + box.maxX) / 2, box.height + 0.25, (box.minZ + box.maxZ) / 2);
      root.add(cap);
    } else if (box.kind === 'gatehouse') {
      // Base red wall platform
      const baseBox: Aabb2D = { ...box, height: 8.6 };
      root.add(createTiledBox(baseBox, redWallMat));
      // Three dark archway recesses facing the avenue
      const archMat = new THREE.MeshStandardMaterial({ color: 0x1e1312, roughness: 0.95 });
      for (const ax of [-8.5, 0, 8.5]) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.2, 0.8), archMat);
        arch.position.set(ax, 2.6, box.maxZ + 0.05);
        root.add(arch);
      }
      // Upper pavilion hall
      const upper = new THREE.Mesh(new THREE.BoxGeometry(30, 5.6, 8.2), redWallMat);
      upper.position.set(0, 11.4, (box.minZ + box.maxZ) / 2);
      upper.castShadow = true;
      root.add(upper);
      // Lower & upper eaves (golden tile roofs)
      const lowerEave = new THREE.Mesh(new THREE.BoxGeometry(34, 1.35, 11.2), goldTileMat);
      lowerEave.position.set(0, 10.6, (box.minZ + box.maxZ) / 2);
      const upperRoof = new THREE.Mesh(new THREE.BoxGeometry(32, 2.4, 9.6), goldTileMat);
      upperRoof.position.set(0, 15.2, (box.minZ + box.maxZ) / 2);
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(28, 0.7, 1.4), goldTileMat);
      ridge.position.set(0, 16.7, (box.minZ + box.maxZ) / 2);
      root.add(lowerEave, upperRoof, ridge);
      // Subtle courtyard pillars along south apron
      const pillarGeo = new THREE.CylinderGeometry(0.32, 0.36, 4.8, 8);
      for (let px = -12; px <= 12; px += 4) {
        const p = new THREE.Mesh(pillarGeo, redWallMat);
        p.position.set(px, 11.0, box.maxZ + 0.55);
        root.add(p);
      }
    } else if (box.kind === 'memorial_hall') {
      root.add(createTiledBox(box, graniteMat));
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(52, 1.6, 13.5), graniteMat);
      plinth.position.set(0, 0.8, 48.2);
      root.add(plinth);
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(50, 1.8, 12.2), goldTileMat);
      cornice.position.set(0, box.height + 0.8, 48.2);
      root.add(cornice);
      const colGeo = new THREE.CylinderGeometry(0.55, 0.62, 9.4, 8);
      for (let cx = -20; cx <= 20; cx += 4) {
        const col = new THREE.Mesh(colGeo, graniteMat);
        col.position.set(cx, 5.6, box.minZ - 0.55);
        col.castShadow = true;
        root.add(col);
      }
    } else if (box.kind === 'monument') {
      // Stepped plaza terrace + central granite obelisk
      const step1 = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.7, 14.5), graniteMat);
      step1.position.set(0, 0.35, 16.8);
      step1.receiveShadow = true;
      const step2 = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.9, 11.4), graniteMat);
      step2.position.set(0, 1.15, 16.8);
      step2.receiveShadow = true;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.2, 4.2, 6.2), graniteMat);
      plinth.position.set(0, 3.6, 16.8);
      plinth.castShadow = true;
      const obelisk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 17.5, 2.2), graniteMat);
      obelisk.position.set(0, 14.2, 16.8);
      obelisk.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.1, 4), graniteMat);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 23.9, 16.8);
      // North approach stairs
      for (let s = 0; s < 4; s++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 0.75), graniteMat);
        st.position.set(0, 0.14 + s * 0.24, 9.6 + s * 0.65);
        st.receiveShadow = true;
        root.add(st);
      }
      root.add(step1, step2, plinth, obelisk, cap);
    } else if (box.kind === 'hutong') {
      const m = createTiledBox(box, hutongMat);
      root.add(m);
      // Sloped gray-tiled hutong eaves
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(box.maxX - box.minX + 0.6, 0.85, box.maxZ - box.minZ + 0.6),
        roofDarkMat,
      );
      roof.position.set((box.minX + box.maxX) / 2, box.height + 0.42, (box.minZ + box.maxZ) / 2);
      roof.castShadow = true;
      root.add(roof);
      // Subtle courtyard doorway frame on square-facing side
      const doorMat = new THREE.MeshStandardMaterial({ color: 0x5c231c, roughness: 0.88 });
      const faceX = box.minX < 0 ? box.maxX + 0.08 : box.minX - 0.08;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.3, 1.5), doorMat);
      door.position.set(faceX, 1.15, (box.minZ + box.maxZ) / 2);
      root.add(door);
    } else if (box.kind === 'camp_tent') {
      const tentGroup = new THREE.Group();
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      tentGroup.position.set(cx, 0, cz);
      tentGroup.rotation.y = box.id === 'tent-a' ? 0.12 : -0.18;

      const canvasMat = new THREE.MeshStandardMaterial({
        color: box.id === 'tent-a' ? 0x365b78 : 0xaa8941,
        roughness: 0.9,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2b, roughness: 0.92 });
      const darkInterior = new THREE.MeshBasicMaterial({ color: 0x161412 });

      // Triangular prism body extruded cleanly using CylinderGeometry(r, r, len, 3)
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
    }
  }

  // Flagpole north of Monument
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.14, 18, 8),
    new THREE.MeshStandardMaterial({ color: 0xc2c6c9, metalness: 0.72, roughness: 0.3 }),
  );
  pole.position.set(0, 9, -8.5);
  root.add(pole);

  // Underpass entrances with clear Chinese signage
  const underpassTex = makeTextSign('地下通道', '#22201c', '#e6b85c');
  const jacketTex = makeTextSign('市民补给/换衣', '#21302b', '#a8e0c2');
  for (const zone of SAFE_ZONES) {
    if (zone.kind === 'underpass') {
      const portal = new THREE.Group();
      portal.position.set(zone.x, 0, zone.z);
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x454440, roughness: 0.86 });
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
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 0.9),
        new THREE.MeshBasicMaterial({ map: underpassTex, side: THREE.DoubleSide }),
      );
      sign.position.set(0, 3.55, -2.0);
      portal.add(back, sideL, sideR, roof, pit, sign);
      root.add(portal);
    }
  }

  // Citizen jacket/supply stall markers in West & East Hutong plazas
  for (const sx of [-54.5, 54.5]) {
    const stall = new THREE.Group();
    stall.position.set(sx, 0, 12);
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.16, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x3b6355, roughness: 0.85 }),
    );
    awning.position.y = 2.6;
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x453b31, roughness: 0.9 });
    for (const [px, pz] of [
      [-1.4, -1.0],
      [1.4, -1.0],
      [-1.4, 1.0],
      [1.4, 1.0],
    ]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 1.3, pz);
      stall.add(post);
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 0.85),
      new THREE.MeshBasicMaterial({ map: jacketTex, side: THREE.DoubleSide }),
    );
    sign.position.set(0, 3.25, 0);
    stall.add(awning, sign);
    root.add(stall);
  }

  // Barricades (crushable by tanks, vaultable by player)
  const barricadeMat = new THREE.MeshStandardMaterial({
    map: textures.barricade,
    roughness: 0.84,
    metalness: 0.12,
  });
  const barricadeMeshes = new Map<string, THREE.Object3D>();
  for (const bar of INITIAL_BARRICADES) {
    const m = createTiledBox(bar, barricadeMat, true);
    root.add(m);
    barricadeMeshes.set(bar.id, m);
  }

  // Notice boards on north red wall for poster objectives
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x2c241e, roughness: 0.9 });
  for (const bx of [-29, 29]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.1, 0.25), boardMat);
    board.position.set(bx, 2.2, -36.25);
    root.add(board);
  }

  // Streetlamps along Chang'an Ave & Square perimeter (Instanced poles + head material for blackout!)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2f3330, roughness: 0.5, metalness: 0.6 });
  const lampHeadMaterial = new THREE.MeshBasicMaterial({ color: 0xffe4ad });
  const lampPositions: Array<[number, number]> = [];
  for (let x = -60; x <= 60; x += 20) {
    lampPositions.push([x, -32.2], [x, -12.2]);
  }
  for (const z of [2, 18, 34]) {
    lampPositions.push([-34.8, z], [34.8, z]);
  }
  const lampPoleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.16, 7.6, 6),
    poleMat,
    lampPositions.length,
  );
  const lampBulbInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.32, 8, 8),
    lampHeadMaterial,
    lampPositions.length,
  );
  lampPositions.forEach(([x, z], i) => {
    dummy.position.set(x, 3.8, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 7.65, z);
    dummy.updateMatrix();
    lampBulbInst.setMatrixAt(i, dummy.matrix);
  });
  root.add(lampPoleInst, lampBulbInst);

  // Subtle street lights (low count for mobile GPU friendliness)
  const streetLights: THREE.PointLight[] = [];
  for (const [lx, lz] of [
    [-26, -22],
    [26, -22],
    [0, 6],
    [-46, 12],
    [46, 12],
  ]) {
    const pl = new THREE.PointLight(0xffcb7f, 0, 32, 1.5);
    pl.position.set(lx, 7.2, lz);
    scene.add(pl);
    streetLights.push(pl);
  }

  // Decorative pines near red wall corners (instanced trunks & foliage)
  const treeCoords: Array<[number, number]> = [
    [-64, -34.2], [-54, -34.2], [-44, -34.2],
    [44, -34.2], [54, -34.2], [64, -34.2],
    [-34, 42], [-28, 42], [28, 42], [34, 42],
  ];
  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.24, 0.34, 3.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.94 }),
    treeCoords.length,
  );
  const foliageInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.3, 6.2, 7),
    new THREE.MeshStandardMaterial({ color: 0x2d4a31, roughness: 0.9 }),
    treeCoords.length,
  );
  treeCoords.forEach(([x, z], i) => {
    dummy.position.set(x, 1.6, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 5.2, z);
    dummy.updateMatrix();
    foliageInst.setMatrixAt(i, dummy.matrix);
  });
  root.add(trunkInst, foliageInst);

  // Instanced crowd silhouettes inside the 4 safe blending clusters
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
  const crowdGeo = new THREE.CylinderGeometry(0.24, 0.28, 1.62, 6);
  crowdGeo.translate(0, 0.81, 0);
  const crowdMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
  });
  const crowdInstancedMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdBaseTransforms.length);
  const palette = [0x4c5d72, 0x6b5c4d, 0x52645a, 0x8d8272, 0x3b4049, 0x7b4f45];
  crowdBaseTransforms.forEach((_, idx) => {
    crowdInstancedMesh.setColorAt(idx, new THREE.Color(palette[idx % palette.length]));
  });
  if (crowdInstancedMesh.instanceColor) crowdInstancedMesh.instanceColor.needsUpdate = true;
  root.add(crowdInstancedMesh);

  // Subtle ground rings + vertical beacon pillars for interactables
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
      new THREE.RingGeometry(def.radius * 0.52, def.radius * 0.65, 24),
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
      new THREE.CylinderGeometry(0.18, 0.42, 3.6, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beacon.position.y = 1.8;

    group.add(ring, beacon);
    root.add(group);
    interactableMarkers.set(def.id, { group, ring, beacon });
  }

  const updateCrowdSway = (time: number) => {
    crowdBaseTransforms.forEach((c, i) => {
      dummy.position.set(c.x, 0, c.z);
      dummy.rotation.set(Math.sin(time * 1.4 + c.phase) * 0.025, c.rotY, 0);
      dummy.scale.set(1, c.scaleY + Math.sin(time * 2.1 + c.phase) * 0.015, 1);
      dummy.updateMatrix();
      crowdInstancedMesh.setMatrixAt(i, dummy.matrix);
    });
    crowdInstancedMesh.instanceMatrix.needsUpdate = true;
  };
  updateCrowdSway(0);

  const applyTimeOfDay = (tod: TimeOfDay, blackout: boolean) => {
    if (tod === 'morning') {
      scene.background = new THREE.Color(0x9fb4c7);
      scene.fog = new THREE.FogExp2(0x9fb4c7, 0.0085);
      sunLight.color.setHex(0xfff1d8);
      sunLight.intensity = 1.55;
      sunLight.position.set(42, 58, 34);
      hemiLight.color.setHex(0xdce8f5);
      hemiLight.groundColor.setHex(0x5d574c);
      hemiLight.intensity = 0.78;
      fillLight.intensity = 0.34;
      lampHeadMaterial.color.setHex(0x9ea09b);
      streetLights.forEach((l) => (l.intensity = 0));
    } else if (tod === 'dusk') {
      scene.background = new THREE.Color(0x6b584d);
      scene.fog = new THREE.FogExp2(0x6e5a4d, 0.013);
      sunLight.color.setHex(0xffb478);
      sunLight.intensity = 1.25;
      sunLight.position.set(-55, 22, -18);
      hemiLight.color.setHex(0xb89c8a);
      hemiLight.groundColor.setHex(0x3a322d);
      hemiLight.intensity = 0.62;
      fillLight.intensity = 0.28;
      lampHeadMaterial.color.setHex(blackout ? 0x262421 : 0xffd58f);
      streetLights.forEach((l) => (l.intensity = blackout ? 0 : 12));
    } else {
      const fogCol = blackout ? 0x0b0e14 : 0x1a2130;
      scene.background = new THREE.Color(fogCol);
      scene.fog = new THREE.FogExp2(fogCol, blackout ? 0.022 : 0.0145);
      sunLight.color.setHex(0x8ba2c7);
      sunLight.intensity = blackout ? 0.26 : 0.58;
      sunLight.position.set(25, 48, 22);
      hemiLight.color.setHex(blackout ? 0x263142 : 0x4b5c78);
      hemiLight.groundColor.setHex(0x181a1f);
      hemiLight.intensity = blackout ? 0.32 : 0.52;
      fillLight.intensity = blackout ? 0.14 : 0.26;
      lampHeadMaterial.color.setHex(blackout ? 0x1e1f22 : 0xffdca0);
      streetLights.forEach((l) => (l.intensity = blackout ? 0 : 20));
    }
  };

  const applyQuality = (tier: QualityTier) => {
    const enableShadows = tier !== 'low';
    sunLight.castShadow = enableShadows;
    const size = tier === 'high' ? 1024 : 512;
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
    barricadeMeshes.forEach((obj) => {
      obj.visible = true;
      obj.position.y = 0.575;
      obj.rotation.set(0, 0, 0);
      obj.scale.set(1, 1, 1);
    });
  };

  const burnBarricadeVisual = (id: string): THREE.Object3D => {
    const existing = barricadeMeshes.get(id);
    const flameGroup = new THREE.Group();
    if (existing) {
      flameGroup.position.set(existing.position.x, 1.1, existing.position.z);
    }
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
    const fireLight = new THREE.PointLight(0xff7722, 18, 18);
    fireLight.position.set(0, 2.1, 0);
    flameGroup.add(f1, f2, f3, fireLight);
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
    resetBarricades,
    burnBarricadeVisual,
  };
}
