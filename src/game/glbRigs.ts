import * as THREE from 'three';
import type { ArticulatedHuman, ApcRig, TankRig } from './models.ts';
import { loadGltfAsset } from './assets.ts';

export interface GltfHumanController {
  mixer: THREE.AnimationMixer;
  actions: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
    interact?: THREE.AnimationAction;
    roll?: THREE.AnimationAction;
  };
  currentName: string;
  bodyMaterials: THREE.MeshStandardMaterial[];
  root: THREE.Object3D;
}

export interface GltfTankController {
  mixer: THREE.AnimationMixer | null;
  turretNode: THREE.Object3D | null;
  trackAction: THREE.AnimationAction | null;
}

export interface GltfApcController {
  wheels: THREE.Object3D[];
}

export interface BicycleRig {
  group: THREE.Group;
  visualRoot: THREE.Group;
  basketSupply: THREE.Mesh;
  fallbackWheels: THREE.Object3D[];
}

/** Creates a classic black steel bicycle fallback rig (immediately visible before bicycle.glb loads) */
export function createBicycleRig(shadowTex?: THREE.CanvasTexture): BicycleRig {
  const group = new THREE.Group();
  const visualRoot = new THREE.Group();
  group.add(visualRoot);

  if (shadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 2.2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.62 }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.032;
    group.add(sh);
  }

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.35, metalness: 0.72 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x181818, roughness: 0.9 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.25, metalness: 0.85 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4b2f1d, roughness: 0.72 });

  const fallbackWheels: THREE.Object3D[] = [];
  const makeWheel = (zPos: number) => {
    const wPivot = new THREE.Group();
    wPivot.position.set(0, 0.34, zPos);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 8, 18), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.012, 6, 18), chromeMat);
    rim.rotation.y = Math.PI / 2;
    const spokeA = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.56, 0.012), chromeMat);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.56), chromeMat);
    wPivot.add(tire, rim, spokeA, spokeB);
    visualRoot.add(wPivot);
    fallbackWheels.push(wPivot);
  };
  makeWheel(-0.56);
  makeWheel(0.56);

  // Classic diamond frame tubes
  const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.68, 6), frameMat);
  topTube.rotation.x = Math.PI / 2 - 0.1;
  topTube.position.set(0, 0.76, -0.02);
  const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.76, 6), frameMat);
  downTube.rotation.x = 0.78;
  downTube.position.set(0, 0.55, -0.15);
  const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 6), frameMat);
  seatTube.rotation.x = -0.25;
  seatTube.position.set(0, 0.62, 0.18);
  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.62, 6), frameMat);
  fork.rotation.x = -0.26;
  fork.position.set(0, 0.64, -0.45);
  const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.52, 6), chromeMat);
  handleBar.rotation.z = Math.PI / 2;
  handleBar.position.set(0, 0.98, -0.37);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.24), leatherMat);
  saddle.position.set(0, 0.9, 0.26);
  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.42), frameMat);
  rack.position.set(0, 0.72, 0.58);
  visualRoot.add(topTube, downTube, seatTube, fork, handleBar, saddle, rack);

  // Supply crate mounted on the rear rack (toggled visible while carrying supplies on bike!)
  const basketSupply = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.26, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xc29359, roughness: 0.82 }),
  );
  basketSupply.position.set(0, 0.88, 0.6);
  basketSupply.visible = false;
  basketSupply.castShadow = true;
  group.add(basketSupply);

  return { group, visualRoot, basketSupply, fallbackWheels };
}

/** Upgrades a BicycleRig with the real CC BY 3.0 bicycle.glb plus subtle basket/headlamp accents */
export async function upgradeBicycleWithGlb(rig: BicycleRig): Promise<void> {
  const asset = await loadGltfAsset('bicycle');
  if (!asset) return;
  rig.visualRoot.clear();
  rig.fallbackWheels.length = 0;

  // Small procedural front headlamp & bell per ASSETS_CREDITS note
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.03, 0.07, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.25, metalness: 0.85 }),
  );
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 0.86, -0.58);

  const wireBasket = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.22, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.65, wireframe: true }),
  );
  wireBasket.position.set(0, 0.9, -0.66);

  rig.visualRoot.add(asset.scene, lamp, wireBasket);
}

function pickAction(
  mixer: THREE.AnimationMixer,
  clips: THREE.AnimationClip[],
  patterns: RegExp[],
): THREE.AnimationAction | undefined {
  for (const pat of patterns) {
    const clip = clips.find((c) => pat.test(c.name));
    if (clip) return mixer.clipAction(clip);
  }
  return undefined;
}

/** Replaces a procedural human rig visually with student.glb / guard.glb (+ baton.glb for baton role) */
export async function upgradeHumanWithGlb(
  rig: ArticulatedHuman,
  role: 'student' | 'guard' | 'baton',
): Promise<GltfHumanController | null> {
  const key = role === 'student' ? 'student' : 'guard';
  const asset = await loadGltfAsset(key);
  if (!asset) return null;

  // Attach real baton.glb to right hand bone if baton officer
  if (role === 'baton') {
    const batonAsset = await loadGltfAsset('baton_prop');
    if (batonAsset) {
      let handBone: THREE.Object3D | null = null;
      asset.scene.traverse((obj) => {
        if (!handBone && /hand[._ ]?r|righthand|wrist[._ ]?r/i.test(obj.name)) {
          handBone = obj;
        }
      });
      if (handBone) {
        batonAsset.scene.position.set(0, 0.04, 0.02);
        batonAsset.scene.rotation.set(Math.PI / 2, 0, 0);
        (handBone as THREE.Object3D).add(batonAsset.scene);
      } else {
        batonAsset.scene.position.set(0.32, 0.95, -0.2);
        batonAsset.scene.rotation.x = Math.PI / 3;
        asset.scene.add(batonAsset.scene);
      }
    }
  }

  // Collect torso/jacket materials so citizen-jacket disguise swap tints the student GLB cleanly!
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];
  asset.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (/body|shirt|jacket|swat|torso/i.test(m.name)) {
        mats.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) {
            bodyMaterials.push(mat);
          }
        });
      }
    }
  });

  // Ensure student materials are unique instances so disguise tint never mutates cached clones
  if (role === 'student') {
    asset.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && /body/i.test(obj.name)) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else {
          mesh.material = mesh.material.clone();
        }
      }
    });
    bodyMaterials.length = 0;
    asset.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && /body/i.test(obj.name)) {
        const mesh = obj as THREE.Mesh;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        list.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) bodyMaterials.push(mat);
        });
      }
    });
  }

  const mixer = new THREE.AnimationMixer(asset.scene);
  const actions = {
    idle: pickAction(mixer, asset.animations, [/idle_neutral/i, /idle/i]),
    walk: pickAction(mixer, asset.animations, [/walk/i]),
    run: pickAction(mixer, asset.animations, [/run/i]),
    interact: pickAction(mixer, asset.animations, [/interact/i]),
    roll: pickAction(mixer, asset.animations, [/roll/i]),
  };
  actions.idle?.play();

  rig.body.visible = false;
  rig.group.add(asset.scene);

  return {
    mixer,
    actions,
    currentName: 'idle',
    bodyMaterials,
    root: asset.scene,
  };
}

export function stepGltfHuman(
  ctrl: GltfHumanController,
  dt: number,
  speed: number,
  crouching: boolean,
  ridingBike: boolean,
  interacting: boolean,
  vaulting: boolean,
): void {
  let targetKey: keyof GltfHumanController['actions'] = 'idle';
  if (vaulting && ctrl.actions.roll) {
    targetKey = 'roll';
  } else if (interacting && ctrl.actions.interact) {
    targetKey = 'interact';
  } else if (ridingBike) {
    targetKey = 'idle';
  } else if (speed > 6.2 && ctrl.actions.run) {
    targetKey = 'run';
  } else if (speed > 0.35 && ctrl.actions.walk) {
    targetKey = 'walk';
  }

  if (targetKey !== ctrl.currentName) {
    const prev = ctrl.actions[ctrl.currentName as keyof GltfHumanController['actions']];
    const next = ctrl.actions[targetKey];
    if (next) {
      next.reset().fadeIn(0.16).play();
      prev?.fadeOut(0.16);
      ctrl.currentName = targetKey;
    }
  }

  // Simulate crouch compression cleanly since Quaternius Adventurer/SWAT lacks a Crouch clip
  const targetY = ridingBike ? 0.34 : crouching ? -0.22 : 0;
  const targetScaleY = crouching && !ridingBike ? 0.8 : 1.0;
  ctrl.root.position.y += (targetY - ctrl.root.position.y) * Math.min(1, dt * 12);
  ctrl.root.scale.y += (targetScaleY - ctrl.root.scale.y) * Math.min(1, dt * 12);
  ctrl.root.rotation.x += ((ridingBike ? 0.24 : crouching ? 0.16 : 0) - ctrl.root.rotation.x) * Math.min(1, dt * 12);

  ctrl.mixer.update(dt * (targetKey === 'walk' ? Math.max(0.7, speed / 4.2) : targetKey === 'run' ? Math.max(0.85, speed / 7.8) : 1.0));
}

/** Upgrades procedural tank rig with tank.glb (non-uniform realistic proportion fix + independent Tank_Turret) */
export async function upgradeTankWithGlb(rig: TankRig): Promise<GltfTankController | null> {
  const asset = await loadGltfAsset('tank');
  if (!asset) return null;

  // Apply realistic non-uniform proportion fix recommended in ASSETS_CREDITS.md
  const norm = asset.scene.getObjectByName('Normalize');
  if (norm) {
    norm.scale.multiply(new THREE.Vector3(0.75, 0.85, 1.0));
  } else {
    asset.scene.scale.multiply(new THREE.Vector3(0.75, 0.85, 1.0));
  }

  let turretNode: THREE.Object3D | null = null;
  asset.scene.traverse((obj) => {
    if (!turretNode && /tank_turret/i.test(obj.name)) {
      turretNode = obj;
    }
  });

  let mixer: THREE.AnimationMixer | null = null;
  let trackAction: THREE.AnimationAction | null = null;
  if (asset.animations.length > 0) {
    mixer = new THREE.AnimationMixer(asset.scene);
    trackAction = pickAction(mixer, asset.animations, [/tank_forward/i, /forward/i]) ?? null;
    trackAction?.play();
  }

  // Hide procedural hull/turret children while keeping contact shadow & searchlight cone!
  rig.group.children.forEach((child) => {
    if (child !== rig.turret && !(child instanceof THREE.Mesh && child.rotation.x === -Math.PI / 2)) {
      child.visible = false;
    }
  });
  rig.turret.children.forEach((child) => {
    if (child !== rig.searchlightCone && child !== rig.searchlightSpot) {
      child.visible = false;
    }
  });
  rig.searchlightCone.position.set(0.35, 0.52, -0.95);
  rig.searchlightSpot.position.set(0.35, 0.52, -1.02);
  rig.group.add(asset.scene);

  return { mixer, turretNode, trackAction };
}

/** Upgrades procedural APC rig with apc.glb and collects wheel nodes for spinning */
export async function upgradeApcWithGlb(rig: ApcRig): Promise<GltfApcController | null> {
  const asset = await loadGltfAsset('apc');
  if (!asset) return null;

  const wheels: THREE.Object3D[] = [];
  asset.scene.traverse((obj) => {
    if (/^wheel_[lr][1-3]$/i.test(obj.name)) {
      wheels.push(obj);
    }
  });

  rig.group.children.forEach((child) => {
    if (child !== rig.beaconLeft && child !== rig.beaconRight && !(child instanceof THREE.Mesh && child.rotation.x === -Math.PI / 2)) {
      child.visible = false;
    }
  });
  rig.beaconLeft.position.set(-0.62, 2.22, -0.6);
  rig.beaconRight.position.set(0.62, 2.22, -0.6);
  rig.group.add(asset.scene);

  return { wheels };
}
