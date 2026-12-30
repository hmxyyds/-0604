import * as THREE from 'three';
import { INITIAL_BARRICADES, SAFE_ZONES } from './constants.ts';
import { loadGltfAsset } from './assets.ts';

export interface Batch2PropHandles {
  extraPropsGroup: THREE.Group;
  fallbackToHide: {
    huabiao: THREE.Object3D[];
    underpasses: THREE.Object3D[];
    noticeBoards: THREE.Object3D[];
    tents: THREE.Object3D[];
    trees: THREE.Object3D[];
    lampPoles: THREE.Object3D[];
  };
}

/**
 * Asynchronously enriches the district with all 14 Batch 2 static GLB models:
 * huabiao, subway_entrance, poster_wall, tent, tree, barricade, street_lamp,
 * banner, megaphone, bench, trash_bin, traffic_cone, bus, and truck.
 */
export async function loadBatch2WorldProps(
  root: THREE.Group,
  barricadeMeshes: Map<string, THREE.Object3D>,
  treeCoords: Array<[number, number]>,
  lampPositions: Array<[number, number]>,
  fallback: Batch2PropHandles['fallbackToHide'],
  shadowTex?: THREE.CanvasTexture,
  onTreeFactory?: (updateSway: (timeSec: number) => void) => void,
): Promise<THREE.Group> {
  const extraPropsGroup = new THREE.Group();
  root.add(extraPropsGroup);

  const addGroundAo = (parent: THREE.Object3D, x: number, z: number, sx: number, sz: number, opacity = 0.56) => {
    if (!shadowTex) return;
    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, 0.025, z);
    parent.add(disc);
  };

  // 1. Ceremonial Huabiao columns flanking north gatehouse
  void loadGltfAsset('huabiao').then((sample) => {
    if (!sample) return;
    fallback.huabiao.forEach((o) => (o.visible = false));
    [-13.5, 13.5].forEach(async (hx) => {
      const a = await loadGltfAsset('huabiao');
      if (!a) return;
      a.scene.position.set(hx, 0, -32.5);
      root.add(a.scene);
      addGroundAo(root, hx, -32.5, 2.4, 2.4, 0.5);
    });
  });

  // 2. Subway / underpass entrances (centered at exact U-wall coords x=+-31, z=33, open north mouth -Z)
  void loadGltfAsset('subway_entrance').then((sample) => {
    if (!sample) return;
    fallback.underpasses.forEach((o) => (o.visible = false));
    SAFE_ZONES.filter((z) => z.kind === 'underpass').forEach(async (zone) => {
      const a = await loadGltfAsset('subway_entrance');
      if (!a) return;
      a.scene.position.set(zone.x, 0, 33);
      root.add(a.scene);
    });
  });

  // 3. Poster walls flush against north red wall (-36.5) with paper side (+Z after PI rot) facing square
  void loadGltfAsset('poster_wall').then((sample) => {
    if (!sample) return;
    fallback.noticeBoards.forEach((o) => (o.visible = false));
    [-29, 29].forEach(async (bx) => {
      const a = await loadGltfAsset('poster_wall');
      if (!a) return;
      a.scene.position.set(bx, 0, -36.22);
      a.scene.rotation.y = Math.PI;
      a.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false;
      });
      root.add(a.scene);
    });
  });

  // 4. Student camp tents (axis-aligned ry=0 to match exact tent-a/tent-b AABB colliders)
  void loadGltfAsset('tent').then((sample) => {
    if (!sample) return;
    fallback.tents.forEach((o) => (o.visible = false));
    const specs: Array<[number, number, number]> = [
      [-21.5, 11.9, 0],
      [-19.1, 16.9, 0],
    ];
    specs.forEach(async ([tx, tz, ry]) => {
      const a = await loadGltfAsset('tent');
      if (!a) return;
      a.scene.position.set(tx, -0.02, tz);
      a.scene.rotation.y = ry;
      a.scene.scale.setScalar(0.85);
      root.add(a.scene);
      addGroundAo(root, tx, tz, 3.6, 5.2, 0.62);
    });
  });

  // 5. Realistic multi-branched curved-trunk Beijing trees (Scholar & Ginkgo) with granite pits
  void import('./cinemaProps.ts').then(({ createRealisticTreeFactory }) => {
    const factory = createRealisticTreeFactory();
    fallback.trees.forEach((o) => (o.visible = false));
    treeCoords.forEach(([x, z], i) => {
      const s = 0.9 + (i % 4) * 0.11;
      const tree = factory.createTree(i * 31 + 7, s, true);
      tree.position.set(x, 0, z);
      tree.rotation.y = (i * 1.7) % (Math.PI * 2);
      root.add(tree);
      addGroundAo(root, x, z, 5.4 * s, 5.4 * s, 0.46);
    });
    onTreeFactory?.(factory.updateSway);
  });

  // 6. Roadblock barricades replacing boxy placeholders (kept inside barricadeMeshes so tanks crush them!)
  void loadGltfAsset('barricade').then((sample) => {
    if (!sample) return;
    INITIAL_BARRICADES.forEach(async (bar) => {
      const existing = barricadeMeshes.get(bar.id);
      if (!existing) return;
      const a = await loadGltfAsset('barricade');
      if (!a) return;
      a.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false;
      });
      const w = bar.maxX - bar.minX;
      const d = bar.maxZ - bar.minZ;
      const horizontal = w >= d;
      const len = Math.max(w, d);
      const count = Math.max(1, Math.round(len / 2.5));
      const wrap = new THREE.Group();
      wrap.position.set((bar.minX + bar.maxX) / 2, 0, (bar.minZ + bar.maxZ) / 2);
      if (!horizontal) wrap.rotation.y = Math.PI / 2;

      for (let i = 0; i < count; i++) {
        const piece = i === 0 ? a.scene : a.scene.clone(true);
        const offset = (i - (count - 1) / 2) * 2.45;
        piece.position.set(offset, 0, 0);
        wrap.add(piece);
      }
      wrap.visible = existing.visible;
      existing.visible = false;
      root.add(wrap);
      barricadeMeshes.set(bar.id, wrap);
    });
  });

  // 7. Real street lamps replacing plain poles (disable castShadow on 20 slender poles for mobile FPS)
  void loadGltfAsset('street_lamp').then((sample) => {
    if (!sample) return;
    fallback.lampPoles.forEach((o) => (o.visible = false));
    lampPositions.forEach(async ([x, z], idx) => {
      const a = await loadGltfAsset('street_lamp');
      if (!a) return;
      a.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false;
      });
      a.scene.position.set(x, 0, z);
      a.scene.scale.set(1.3, 1.68, 1.3);
      a.scene.rotation.y = z < -20 ? 0 : z < 0 ? Math.PI : x < 0 ? Math.PI / 2 : -Math.PI / 2;
      if (idx >= 12) {
        extraPropsGroup.add(a.scene);
      } else {
        root.add(a.scene);
      }
    });
  });

  // 8. Square storytelling props (small props skip shadow casting to keep mobile FPS smooth!)
  const place = (
    key: 'banner' | 'megaphone' | 'bench' | 'trash_bin' | 'traffic_cone' | 'bus' | 'truck',
    placements: Array<{ x: number; y?: number; z: number; ry?: number; scale?: number; ao?: [number, number] }>,
    intoExtra = true,
    castShadow = false,
  ) => {
    const targetParent = intoExtra ? extraPropsGroup : root;
    placements.forEach(async (p) => {
      const a = await loadGltfAsset(key);
      if (!a) return;
      if (!castShadow) {
        a.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = false;
        });
      }
      a.scene.position.set(p.x, p.y ?? 0, p.z);
      if (p.ry) a.scene.rotation.y = p.ry;
      if (p.scale) a.scene.scale.setScalar(p.scale);
      targetParent.add(a.scene);
      if (p.ao) addGroundAo(targetParent, p.x, p.z, p.ao[0], p.ao[1], 0.54);
    });
  };

  place('banner', [
    { x: -16.8, z: 9.0, ry: 0.25 },
    { x: 3.8, z: 9.4, ry: -0.3 },
  ]);
  place('megaphone', [
    { x: 0.9, y: 0.36, z: 9.5, ry: -0.25, scale: 1.35 },
  ]);
  // Always keep collidable benches/trash/vehicles visible (even on low quality!) so colliders never feel invisible
  place('bench', [
    { x: -29, z: 14, ry: Math.PI / 2, ao: [1.1, 2.2] },
    { x: -29, z: 22, ry: Math.PI / 2, ao: [1.1, 2.2] },
    { x: 29, z: 14, ry: -Math.PI / 2, ao: [1.1, 2.2] },
    { x: 29, z: 22, ry: -Math.PI / 2, ao: [1.1, 2.2] },
  ], false, false);
  place('trash_bin', [
    { x: -34, y: -0.02, z: -11, ao: [0.95, 0.75] },
    { x: 34, y: -0.02, z: -11, ao: [0.95, 0.75] },
    { x: -24, y: -0.02, z: 32, ao: [0.95, 0.75] },
    { x: 24, y: -0.02, z: 32, ao: [0.95, 0.75] },
  ], false, false);
  place('traffic_cone', [
    { x: -13.2, z: -15.1 },
    { x: -4.8, z: -15.1 },
    { x: 4.8, z: -15.1 },
    { x: 13.2, z: -15.1 },
    { x: -3.9, z: -12.3 },
    { x: 3.9, z: -12.3 },
    { x: -27.5, z: 31.0 },
    { x: 27.5, z: 31.0 },
  ], true, false);

  // 9. Atmospheric parked vehicles on far avenue staging curbs (always visible to match colliders)
  place('bus', [
    { x: -58, z: -29.2, ry: Math.PI / 2, ao: [11.2, 4.0] },
  ], false, true);
  place('truck', [
    { x: 58, z: -29.2, ry: -Math.PI / 2, ao: [7.6, 3.6] },
  ], false, true);

  return extraPropsGroup;
}
