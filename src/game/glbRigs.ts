import * as THREE from 'three';
import type { ArticulatedHuman, ApcRig, TankRig } from './models.ts';
import { loadGltfAsset } from './assets.ts';

export interface HumanBoneRefs {
  body?: THREE.Bone;
  hips?: THREE.Bone;
  abdomen?: THREE.Bone;
  torso?: THREE.Bone;
  chest?: THREE.Bone;
  neck?: THREE.Bone;
  head?: THREE.Bone;
  upperArmL?: THREE.Bone;
  lowerArmL?: THREE.Bone;
  wristL?: THREE.Bone;
  upperArmR?: THREE.Bone;
  lowerArmR?: THREE.Bone;
  wristR?: THREE.Bone;
  upperLegL?: THREE.Bone;
  lowerLegL?: THREE.Bone;
  upperLegR?: THREE.Bone;
  lowerLegR?: THREE.Bone;
  footL?: THREE.Bone;
  footR?: THREE.Bone;
}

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
  /** Outer pivot facing -Z (matches game forward axis) */
  root: THREE.Group;
  /** Inner GLTF scene rotated PI so Quaternius +Z faces -Z */
  modelScene: THREE.Object3D;
  bones: HumanBoneRefs;
  restPose: Map<THREE.Bone, { pos: THREE.Vector3; quat: THREE.Quaternion }>;
  wasRiding: boolean;
  rideBlend: number;
  crankAngle: number;
  crankVel: number;
  bikeTime: number;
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
  basketSupply.position.set(0, 0.88, 0.62);
  basketSupply.visible = false;
  basketSupply.castShadow = true;
  visualRoot.add(basketSupply);

  return { group, visualRoot, basketSupply, fallbackWheels };
}

/** Upgrades a BicycleRig with the real CC BY 3.0 bicycle.glb plus subtle basket/headlamp accents */
export async function upgradeBicycleWithGlb(rig: BicycleRig): Promise<void> {
  const asset = await loadGltfAsset('bicycle');
  if (!asset) return;
  rig.visualRoot.clear();
  rig.fallbackWheels.length = 0;

  // Small procedural front headlamp & wire basket per ASSETS_CREDITS note (bike faces -Z)
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.03, 0.07, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.25, metalness: 0.85 }),
  );
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 0.88, -0.58);

  const wireBasket = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.22, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.65, wireframe: true }),
  );
  wireBasket.position.set(0, 0.92, -0.66);

  rig.visualRoot.add(asset.scene, lamp, wireBasket, rig.basketSupply);
}

export interface VanRig {
  group: THREE.Group;
  visualRoot: THREE.Group;
  wheels: THREE.Object3D[];
}

export function createVanRig(shadowTex?: THREE.CanvasTexture): VanRig {
  const group = new THREE.Group();
  const visualRoot = new THREE.Group();
  group.add(visualRoot);

  if (shadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 4.8),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.65 }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.032;
    group.add(sh);
  }

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.85, 3.85),
    new THREE.MeshStandardMaterial({ color: 0xd9d6cc, roughness: 0.62, metalness: 0.18 }),
  );
  body.position.set(0, 1.28, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  visualRoot.add(body);

  const wheels: THREE.Object3D[] = [];
  const wMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 });
  for (const [wx, wz] of [[-0.82, -1.18], [0.82, -1.18], [-0.82, 1.18], [0.82, 1.18]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10), wMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.4, wz);
    visualRoot.add(w);
    wheels.push(w);
  }
  return { group, visualRoot, wheels };
}

export async function upgradeVanWithGlb(rig: VanRig): Promise<THREE.Object3D[]> {
  const asset = await loadGltfAsset('van');
  if (!asset) return rig.wheels;
  // Kenney Car Kit faces +Z; flip to game forward -Z and scale to ~3.9m realistic urban van
  asset.scene.rotation.y = Math.PI;
  asset.scene.scale.setScalar(1.42);
  const wheels: THREE.Object3D[] = [];
  asset.scene.traverse((obj) => {
    if (/wheel/i.test(obj.name)) wheels.push(obj);
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  rig.visualRoot.clear();
  rig.visualRoot.add(asset.scene);
  rig.wheels = wheels;
  return wheels;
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

const BONE_MAP: Array<[keyof HumanBoneRefs, string]> = [
  ['body', 'Body'],
  ['hips', 'Hips'],
  ['abdomen', 'Abdomen'],
  ['torso', 'Torso'],
  ['chest', 'Chest'],
  ['neck', 'Neck'],
  ['head', 'Head'],
  ['upperArmL', 'UpperArmL'],
  ['lowerArmL', 'LowerArmL'],
  ['wristL', 'WristL'],
  ['upperArmR', 'UpperArmR'],
  ['lowerArmR', 'LowerArmR'],
  ['wristR', 'WristR'],
  ['upperLegL', 'UpperLegL'],
  ['lowerLegL', 'LowerLegL'],
  ['upperLegR', 'UpperLegR'],
  ['lowerLegR', 'LowerLegR'],
  ['footL', 'FootL'],
  ['footR', 'FootR'],
];

/** Replaces a procedural human rig visually with student.glb / guard.glb (+ baton.glb for baton role) */
export async function upgradeHumanWithGlb(
  rig: ArticulatedHuman,
  role: 'student' | 'guard' | 'baton',
): Promise<GltfHumanController | null> {
  const key = role === 'student' ? 'student' : 'guard';
  const asset = await loadGltfAsset(key);
  if (!asset) return null;

  // Quaternius student.glb & guard.glb face +Z (eyes/visor at +Z, backpack at -Z);
  // wrap in a pivot facing game-forward -Z.
  const pivot = new THREE.Group();
  asset.scene.rotation.y = Math.PI;
  pivot.add(asset.scene);

  // Attach real baton.glb to right hand bone if baton officer.
  // NOTE: Quaternius CharacterArmature bones carry ~96x worldScale; divide by bone worldScale
  // so the 0.60m baton stays hand-sized instead of stretching into a giant 57m black pillar!
  if (role === 'baton') {
    const batonAsset = await loadGltfAsset('baton_prop');
    if (batonAsset) {
      batonAsset.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      asset.scene.updateMatrixWorld(true);
      let handBone: THREE.Object3D | null = null;
      asset.scene.traverse((obj) => {
        if (!handBone && /hand[._ ]?r|righthand|wrist[._ ]?r/i.test(obj.name)) {
          handBone = obj;
        }
      });
      if (handBone) {
        const ws = new THREE.Vector3();
        (handBone as THREE.Object3D).getWorldScale(ws);
        const holder = new THREE.Group();
        holder.scale.set(
          ws.x > 1e-4 ? 1 / ws.x : 1,
          ws.y > 1e-4 ? 1 / ws.y : 1,
          ws.z > 1e-4 ? 1 / ws.z : 1,
        );
        batonAsset.scene.position.set(0, 0.04, 0.02);
        batonAsset.scene.rotation.set(Math.PI / 2, 0, 0);
        holder.add(batonAsset.scene);
        (handBone as THREE.Object3D).add(holder);
      } else {
        batonAsset.scene.position.set(-0.32, 0.95, 0.2);
        batonAsset.scene.rotation.x = Math.PI / 3;
        asset.scene.add(batonAsset.scene);
      }
    }
  }

  // Collect torso/jacket materials so citizen-jacket disguise swap tints the student GLB cleanly
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];
  if (role === 'student') {
    asset.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && /body/i.test(obj.name)) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else {
          mesh.material = mesh.material.clone();
        }
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        list.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) bodyMaterials.push(mat);
        });
      }
    });
  } else {
    asset.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && /body|shirt|jacket|swat|torso/i.test(obj.name)) {
        const m = obj as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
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
  mixer.update(0.01);

  const bones: HumanBoneRefs = {};
  const restPose = new Map<THREE.Bone, { pos: THREE.Vector3; quat: THREE.Quaternion }>();
  asset.scene.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const b = obj as THREE.Bone;
      restPose.set(b, { pos: b.position.clone(), quat: b.quaternion.clone() });
      for (const [k, name] of BONE_MAP) {
        if (b.name === name) bones[k] = b;
      }
    }
  });

  rig.body.visible = false;
  rig.group.add(pivot);

  return {
    mixer,
    actions,
    currentName: 'idle',
    bodyMaterials,
    root: pivot,
    modelScene: asset.scene,
    bones,
    restPose,
    wasRiding: false,
    rideBlend: 0,
    crankAngle: 0.45,
    crankVel: 0,
    bikeTime: 0,
  };
}

// Reusable scratch vectors/quaternions for zero-GC cycling IK solver
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vKnee = new THREE.Vector3();
const _vCurY = new THREE.Vector3();
const _qBone = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qNew = new THREE.Quaternion();
const _upY = new THREE.Vector3(0, 1, 0);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _invPivot = new THREE.Matrix4();
const _pivotMat = new THREE.Matrix4();
const _pivotQuat = new THREE.Quaternion();
const _invPivotQuat = new THREE.Quaternion();

function aimBonePivotDir(bone: THREE.Bone, targetWorldDir: THREE.Vector3): void {
  bone.updateWorldMatrix(true, false);
  bone.getWorldQuaternion(_qBone);
  _vCurY.copy(_upY).applyQuaternion(_qBone).normalize();
  _vDir.copy(targetWorldDir).normalize();
  _qDelta.setFromUnitVectors(_vCurY, _vDir);
  _qNew.copy(_qDelta).multiply(_qBone);
  bone.parent!.getWorldQuaternion(_qParent);
  bone.quaternion.copy(_qParent.invert().multiply(_qNew));
  bone.updateMatrixWorld(true);
}

function solveTwoBoneChain(
  pivot: THREE.Object3D,
  upper: THREE.Bone,
  lower: THREE.Bone,
  endPosPivot: THREE.Vector3,
  polePivot: THREE.Vector3,
  l1: number,
  l2: number,
  outJointPivot?: THREE.Vector3,
): THREE.Vector3 {
  pivot.updateMatrixWorld(true);
  _pivotMat.copy(pivot.matrixWorld);
  _invPivot.copy(_pivotMat).invert();
  pivot.getWorldQuaternion(_pivotQuat);
  _invPivotQuat.copy(_pivotQuat).invert();

  upper.getWorldPosition(_vA).applyMatrix4(_invPivot);
  _vC.copy(endPosPivot);

  _vDir.subVectors(_vC, _vA);
  const rawDist = _vDir.length();
  const maxReach = (l1 + l2) * 0.992;
  const dist = Math.max(0.06, Math.min(rawDist, maxReach));
  _vDir.divideScalar(rawDist || 1);

  const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Project pole vector perpendicular to target ray
  _vBend.copy(polePivot).addScaledVector(_vDir, -polePivot.dot(_vDir));
  if (_vBend.lengthSq() < 1e-5) _vBend.set(0, 0, -1);
  _vBend.normalize();

  _vKnee.copy(_vA).addScaledVector(_vDir, l1 * cosA).addScaledVector(_vBend, l1 * sinA);
  if (outJointPivot) outJointPivot.copy(_vKnee);

  // Aim upper bone (A -> Knee) in world space
  _vB.subVectors(_vKnee, _vA).applyQuaternion(_pivotQuat);
  aimBonePivotDir(upper, _vB);

  // Recompute actual lower origin and aim lower bone (Knee -> Target) in world space
  lower.getWorldPosition(_vB).applyMatrix4(_invPivot);
  _vB.subVectors(_vC, _vB).applyQuaternion(_pivotQuat);
  aimBonePivotDir(lower, _vB);

  // Return solved world position of end target for foot attachment
  return _vC.clone().applyMatrix4(_pivotMat);
}

// Extra scratch objects for zero-GC cycling animation
const _bikeBodyTarget = new THREE.Vector3();
const _worldX = new THREE.Vector3();
const _worldY = new THREE.Vector3();
const _gripL = new THREE.Vector3();
const _gripR = new THREE.Vector3();
const _poleArmL = new THREE.Vector3(-0.85, -0.5, 0.4);
const _poleArmR = new THREE.Vector3(0.85, -0.5, 0.4);
const _poleLegL = new THREE.Vector3(-0.18, 0.22, -1);
const _poleLegR = new THREE.Vector3(0.18, 0.22, -1);
const _footTargetL = new THREE.Vector3();
const _footTargetR = new THREE.Vector3();
const _footFwdL = new THREE.Vector3();
const _footFwdR = new THREE.Vector3();
const _footOutL = new THREE.Vector3();
const _footOutR = new THREE.Vector3();
const _savedPos = new Map<THREE.Bone, THREE.Vector3>();
const _savedQuat = new Map<THREE.Bone, THREE.Quaternion>();

function applyBikeRidingPose(ctrl: GltfHumanController, dt: number, speed: number): void {
  const { bones, restPose, root } = ctrl;
  if (!bones.body || !bones.upperLegL || !bones.lowerLegL || !bones.upperLegR || !bones.lowerLegR) {
    return;
  }

  // Smoothly ramp mount blend (0 -> 1 over ~0.18s) instead of snapping from standing to seated
  const prevBlend = ctrl.rideBlend;
  if (prevBlend < 1) {
    ctrl.rideBlend = Math.min(1, prevBlend + dt * 5.8);
    // Capture current animated bone state once per frame when blending in
    _savedPos.clear();
    _savedQuat.clear();
    restPose.forEach((_, bone) => {
      _savedPos.set(bone, bone.position.clone());
      _savedQuat.set(bone, bone.quaternion.clone());
    });
  }

  // Smooth crank inertia so legs coast naturally to a rest instead of snapping rigid when stopping
  ctrl.bikeTime += dt;
  const targetCrankVel = speed > 0.35 ? Math.max(2.2, speed * 0.72) : 0;
  ctrl.crankVel += (targetCrankVel - ctrl.crankVel) * Math.min(1, dt * (speed > 0.35 ? 6.5 : 3.2));
  if (ctrl.crankVel > 0.04) {
    ctrl.crankAngle += ctrl.crankVel * dt;
  } else {
    // Settle gently toward a comfortable pedal-ready stance when stopped
    const restAngle = Math.round(ctrl.crankAngle / (Math.PI * 2)) * (Math.PI * 2) + 0.52;
    ctrl.crankAngle += (restAngle - ctrl.crankAngle) * Math.min(1, dt * 3.5);
  }

  // Restore clean neutral base before solving IK so rotations never accumulate drift
  restPose.forEach((entry, bone) => {
    bone.position.copy(entry.pos);
    bone.quaternion.copy(entry.quat);
  });

  root.position.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const effort = THREE.MathUtils.clamp(speed / 12.5, 0, 1);
  const pedalPhase = ctrl.crankAngle;
  const swayAmp = 0.015 + effort * 0.055;
  const sway = Math.sin(pedalPhase) * swayAmp * Math.min(1, ctrl.crankVel / 2.2);
  const bob = Math.abs(Math.sin(pedalPhase)) * (0.008 + effort * 0.018) * Math.min(1, ctrl.crankVel / 2.2);
  const breath = Math.sin(ctrl.bikeTime * 2.8) * 0.018;

  // Seat Body directly on bicycle.glb saddle with subtle hip rock & breathing
  _bikeBodyTarget.set(sway * 0.14, 0.955 + bob - effort * 0.02, 0.25 - effort * 0.025).applyMatrix4(root.matrixWorld);
  bones.body.position.copy(bones.body.parent!.worldToLocal(_bikeBodyTarget));
  bones.body.quaternion.identity();
  bones.hips?.quaternion.identity();
  bones.abdomen?.quaternion.identity();
  bones.torso?.quaternion.identity();
  bones.chest?.quaternion.identity();
  bones.neck?.quaternion.identity();
  bones.head?.quaternion.identity();
  root.updateMatrixWorld(true);

  const rotateBoneWorld = (bone: THREE.Bone | undefined, worldAxis: THREE.Vector3, angle: number) => {
    if (!bone) return;
    bone.updateWorldMatrix(true, false);
    bone.getWorldQuaternion(_qBone);
    _qDelta.setFromAxisAngle(_vDir.copy(worldAxis).normalize(), angle);
    _qNew.copy(_qDelta).multiply(_qBone);
    bone.parent!.getWorldQuaternion(_qParent);
    bone.quaternion.copy(_qParent.invert().multiply(_qNew));
    bone.updateMatrixWorld(true);
  };

  root.getWorldQuaternion(_pivotQuat);
  _worldX.copy(_xAxis).applyQuaternion(_pivotQuat);
  _worldY.copy(_upY).applyQuaternion(_pivotQuat);

  // Speed-sensitive aero tuck (higher speed leans lower over handlebars)
  const aero = effort * 0.09;
  rotateBoneWorld(bones.hips, _worldX, -0.14 - aero * 0.3);
  rotateBoneWorld(bones.abdomen, _worldX, -0.25 - aero * 0.4 + breath * 0.5);
  if (Math.abs(sway) > 1e-4) rotateBoneWorld(bones.abdomen, _worldY, -sway * 0.6);
  rotateBoneWorld(bones.torso, _worldX, -0.28 - aero * 0.45 + breath);
  rotateBoneWorld(bones.chest, _worldX, -0.25 - aero * 0.35 + breath * 0.6);
  if (Math.abs(sway) > 1e-4) rotateBoneWorld(bones.chest, _worldY, sway * 0.8);
  // Keep head smoothly stabilized looking straight ahead down the road
  rotateBoneWorld(bones.neck, _worldX, 0.36 + aero * 0.55 - breath * 0.5);
  rotateBoneWorld(bones.head, _worldX, 0.42 + aero * 0.65 - breath * 0.5);

  // Solve arms reaching directly to left (-X) and right (+X) bicycle handlebar grips
  _gripL.set(-0.27, 1.11 + sway * 0.04, -0.37);
  _gripR.set(0.27, 1.11 - sway * 0.04, -0.37);
  if (bones.upperArmL && bones.lowerArmL) {
    solveTwoBoneChain(root, bones.upperArmL, bones.lowerArmL, _gripL, _poleArmL, 0.174, 0.225);
  }
  if (bones.upperArmR && bones.lowerArmR) {
    solveTwoBoneChain(root, bones.upperArmR, bones.lowerArmR, _gripR, _poleArmR, 0.174, 0.225);
  }

  // Solve legs pedaling in opposite 180° circular orbits around crank [0, 0.31, 0.02]
  const crankY = 0.31;
  const crankZ = 0.02;
  const crankR = 0.145;
  const angleL = pedalPhase;
  const angleR = pedalPhase + Math.PI;

  _footTargetL.set(-0.145, crankY + Math.sin(angleL) * crankR, crankZ + Math.cos(angleL) * crankR);
  _footTargetR.set(0.145, crankY + Math.sin(angleR) * crankR, crankZ + Math.cos(angleR) * crankR);

  const footWorldL = solveTwoBoneChain(root, bones.upperLegL, bones.lowerLegL, _footTargetL, _poleLegL, 0.415, 0.49);
  const footWorldR = solveTwoBoneChain(root, bones.upperLegR, bones.lowerLegR, _footTargetR, _poleLegR, 0.415, 0.49);
  _footOutL.copy(footWorldL);
  _footOutR.copy(footWorldR);

  // Realistic ankle pitch: slight toe-down push on downstroke, heel-drop near bottom dead center
  root.getWorldQuaternion(_pivotQuat);
  const anklePitchL = -0.06 - Math.cos(angleL) * 0.22;
  const anklePitchR = -0.06 - Math.cos(angleR) * 0.22;
  if (bones.footL) {
    bones.footL.position.copy(bones.footL.parent!.worldToLocal(_footOutL));
    _footFwdL.set(0, anklePitchL, -1).applyQuaternion(_pivotQuat);
    aimBonePivotDir(bones.footL, _footFwdL);
  }
  if (bones.footR) {
    bones.footR.position.copy(bones.footR.parent!.worldToLocal(_footOutR));
    _footFwdR.set(0, anklePitchR, -1).applyQuaternion(_pivotQuat);
    aimBonePivotDir(bones.footR, _footFwdR);
  }

  // Smooth ease-in slerp during mount transition
  if (ctrl.rideBlend < 1) {
    const ease = 1 - Math.pow(1 - ctrl.rideBlend, 3);
    restPose.forEach((_, bone) => {
      const sp = _savedPos.get(bone);
      const sq = _savedQuat.get(bone);
      if (sp) bone.position.lerpVectors(sp, bone.position, ease);
      if (sq) bone.quaternion.slerpQuaternions(sq, bone.quaternion, ease);
    });
  }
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
  if (ridingBike) {
    if (!ctrl.wasRiding) {
      ctrl.rideBlend = 0;
      ctrl.wasRiding = true;
    }
    applyBikeRidingPose(ctrl, dt, speed);
    return;
  }

  // Restore rest bone positions once when dismounting the bicycle
  if (ctrl.wasRiding) {
    ctrl.wasRiding = false;
    ctrl.rideBlend = 0;
    ctrl.crankVel = 0;
    ctrl.restPose.forEach((entry, bone) => {
      bone.position.copy(entry.pos);
      bone.quaternion.copy(entry.quat);
    });
    const cur = ctrl.actions[ctrl.currentName as keyof GltfHumanController['actions']];
    cur?.reset().play();
  }

  let targetKey: keyof GltfHumanController['actions'] = 'idle';
  if (vaulting && ctrl.actions.roll) {
    targetKey = 'roll';
  } else if (interacting && ctrl.actions.interact) {
    targetKey = 'interact';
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
  // Negative rotation.x pitches the pivot forward toward -Z!
  const targetY = crouching ? -0.22 : 0;
  const targetScaleY = crouching ? 0.8 : 1.0;
  const targetPitch = crouching ? -0.18 : 0;
  ctrl.root.position.y += (targetY - ctrl.root.position.y) * Math.min(1, dt * 12);
  ctrl.root.scale.y += (targetScaleY - ctrl.root.scale.y) * Math.min(1, dt * 12);
  ctrl.root.rotation.x += (targetPitch - ctrl.root.rotation.x) * Math.min(1, dt * 12);

  ctrl.mixer.update(
    dt * (targetKey === 'walk' ? Math.max(0.7, speed / 4.2) : targetKey === 'run' ? Math.max(0.85, speed / 7.8) : 1.0),
  );
}

/** Upgrades procedural tank rig with tank.glb (true width/height scaling + unified Y-up turret+gun pivot) */
export async function upgradeTankWithGlb(rig: TankRig): Promise<GltfTankController | null> {
  const asset = await loadGltfAsset('tank');
  if (!asset) return null;

  // Wrap in a world-aligned scale group because internal Normalize node is rotated -90° around Y!
  const scaleWrap = new THREE.Group();
  scaleWrap.scale.set(0.78, 0.86, 1.0);
  scaleWrap.add(asset.scene);

  // Lighten very dark olive/wheel materials slightly so night/dusk tanks stay legible (never pure black silhouettes)
  asset.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material;
      if (m instanceof THREE.MeshStandardMaterial) {
        if (/wheels/i.test(m.name)) {
          m.color.setHex(0x45483a);
          m.roughness = 0.72;
          m.metalness = 0.25;
        } else if (/main_details/i.test(m.name)) {
          m.color.setHex(0x5b5f4a);
          m.roughness = 0.65;
          m.metalness = 0.28;
        } else {
          m.roughness = Math.max(m.roughness, 0.52);
          m.metalness = Math.min(m.metalness, 0.32);
        }
      }
    }
  });

  // Collect Tank_Turret and Tank_Gun and attach both to a clean Y-up turretPivot
  // (Tank_Turret itself has local X=-PI/2, so directly setting rotation.y pitched it sideways!)
  let rawTurret: THREE.Object3D | null = null;
  let rawGun: THREE.Object3D | null = null;
  asset.scene.traverse((obj) => {
    if (!rawTurret && obj.name === 'Tank_Turret') rawTurret = obj;
    if (!rawGun && obj.name === 'Tank_Gun') rawGun = obj;
  });

  scaleWrap.updateMatrixWorld(true);
  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 0, -0.05);
  rig.group.add(scaleWrap);
  rig.group.add(turretPivot);
  if (rawTurret) turretPivot.attach(rawTurret);
  if (rawGun) turretPivot.attach(rawGun);

  let mixer: THREE.AnimationMixer | null = null;
  let trackAction: THREE.AnimationAction | null = null;
  if (asset.animations.length > 0) {
    mixer = new THREE.AnimationMixer(asset.scene);
    trackAction = pickAction(mixer, asset.animations, [/tank_forward/i, /forward/i]) ?? null;
    trackAction?.play();
  }

  // Hide procedural hull/turret children while keeping contact shadow & searchlight cone!
  rig.group.children.forEach((child) => {
    if (
      child !== rig.turret &&
      child !== scaleWrap &&
      child !== turretPivot &&
      !(child instanceof THREE.Mesh && child.rotation.x === -Math.PI / 2)
    ) {
      child.visible = false;
    }
  });
  rig.turret.children.forEach((child) => {
    if (child !== rig.searchlightCone && child !== rig.searchlightSpot) {
      child.visible = false;
    }
  });
  rig.searchlightCone.position.set(0.32, 0.62, -1.05);
  rig.searchlightSpot.position.set(0.32, 0.62, -1.1);

  return { mixer, turretNode: turretPivot, trackAction };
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
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material;
      if (m instanceof THREE.MeshStandardMaterial && /tire/i.test(m.name)) {
        m.color.setHex(0x3a3c39);
      }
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
