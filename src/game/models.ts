import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures.ts';

export interface ArticulatedHuman {
  group: THREE.Group;
  body: THREE.Group;
  torsoPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  carryPack: THREE.Mesh;
  baton?: THREE.Group;
  headLightCone?: THREE.Mesh;
}

export interface TankRig {
  group: THREE.Group;
  turret: THREE.Group;
  searchlightCone: THREE.Mesh;
  headlightLeft: THREE.PointLight | null;
  searchlightSpot: THREE.Mesh;
}

export interface ApcRig {
  group: THREE.Group;
  turret: THREE.Group;
  beaconLeft: THREE.Mesh;
  beaconRight: THREE.Mesh;
}

let cachedClothTex: THREE.CanvasTexture | null = null;
function getClothMicroTexture(): THREE.CanvasTexture {
  if (cachedClothTex) return cachedClothTex;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const shade = 224 + (((x * 13 + y * 29) & 15) - 7);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 2, 1);
    }
  }
  // Subtle cross-weave streaks
  ctx.fillStyle = 'rgba(0,0,0,0.035)';
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedClothTex = tex;
  return tex;
}

function addContactShadow(parent: THREE.Group, tex: THREE.CanvasTexture | undefined, w: number, d: number): void {
  if (!tex) return;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.035;
  parent.add(shadow);
}

/** Smoothly sculpted adult upper torso (hip → waist taper → ribcage → broad rounded shoulders) */
function createTorsoGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.145, 0.0),
    new THREE.Vector2(0.158, 0.08), // Hem flare
    new THREE.Vector2(0.142, 0.2),  // Waist taper
    new THREE.Vector2(0.168, 0.36), // Lower chest
    new THREE.Vector2(0.184, 0.48), // Broad chest/lats
    new THREE.Vector2(0.16, 0.56),  // Shoulder slope
    new THREE.Vector2(0.075, 0.59), // Neckline
    new THREE.Vector2(0.0, 0.59),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  // Flatten front-to-back into realistic human elliptical ribcage proportions
  geo.scale(1.24, 1.0, 0.72);
  geo.computeVertexNormals();
  return geo;
}

/** Gently tapered organic limb segment (capsule-like taper without bulbous ends) */
function createLimbGeometry(topR: number, botR: number, len: number): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(topR, botR, len, 10);
  geo.translate(0, -len / 2, 0);
  return geo;
}

let sharedTorsoGeo: THREE.LatheGeometry | null = null;
let sharedThighGeo: THREE.CylinderGeometry | null = null;
let sharedCalfGeo: THREE.CylinderGeometry | null = null;
let sharedUpperArmGeo: THREE.CylinderGeometry | null = null;
let sharedForearmGeo: THREE.CylinderGeometry | null = null;

/**
 * Builds a GTA-proportioned (~1.76m, 7.5-head anatomy) articulated 3D human character
 * with shoulders/chest/waist silhouette, sculpted head/face/hair, backpack or tactical gear,
 * articulated elbows & knees, sneakers/boots, and cloth micro-weave PBR material.
 */
export function createHumanRig(
  role: 'student' | 'guard' | 'baton',
  shadowTex?: THREE.CanvasTexture,
): ArticulatedHuman {
  sharedTorsoGeo ??= createTorsoGeometry();
  sharedThighGeo ??= createLimbGeometry(0.095, 0.074, 0.42);
  sharedCalfGeo ??= createLimbGeometry(0.07, 0.052, 0.42);
  sharedUpperArmGeo ??= createLimbGeometry(0.068, 0.056, 0.29);
  sharedForearmGeo ??= createLimbGeometry(0.054, 0.044, 0.26);

  const clothTex = getClothMicroTexture();
  const group = new THREE.Group();
  addContactShadow(group, shadowTex, 1.4, 1.4);

  const body = new THREE.Group();
  group.add(body);

  const skinMat = new THREE.MeshStandardMaterial({
    color: role === 'student' ? 0xd9ad8b : 0xc99c7b,
    roughness: 0.64,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1a1715, roughness: 0.82, metalness: 0.06 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1816 });

  let shirtColor = 0xe4e0d5; // Student light woven shirt/jacket
  let pantsColor = 0x2a394c; // Indigo-slate denim jeans
  let shoeColor = 0xdedad0;  // Canvas sneakers
  if (role === 'guard') {
    shirtColor = 0x4d563c;
    pantsColor = 0x3b4430;
    shoeColor = 0x1a1917;
  } else if (role === 'baton') {
    shirtColor = 0x36402c;
    pantsColor = 0x283022;
    shoeColor = 0x171615;
  }

  const shirtMat = new THREE.MeshStandardMaterial({
    color: shirtColor,
    map: clothTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsColor,
    map: clothTex,
    roughness: 0.84,
    metalness: 0.03,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: shoeColor, roughness: 0.68, metalness: 0.05 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x232220, roughness: 0.92 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x483d32, roughness: 0.88 });
  const metalBuckleMat = new THREE.MeshStandardMaterial({ color: 0xb0a380, roughness: 0.35, metalness: 0.72 });

  // Pelvis / Hips anchor (y = 0.88m)
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.162, 0.16, 12), pantsMat);
  pelvis.scale.set(1.22, 1.0, 0.78);
  pelvis.position.y = 0.88;
  pelvis.castShadow = true;
  body.add(pelvis);

  // Leather belt + buckle
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.172, 0.172, 0.046, 12),
    new THREE.MeshStandardMaterial({ color: 0x241d17, roughness: 0.56, metalness: 0.18 }),
  );
  belt.scale.set(1.22, 1.0, 0.78);
  belt.position.y = 0.955;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.048, 0.025), metalBuckleMat);
  buckle.position.set(0, 0.955, -0.138);
  body.add(belt, buckle);

  // Upper torso pivot (allows subtle GTA-style hip-to-shoulder twist!)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.92;
  body.add(torsoPivot);

  const torso = new THREE.Mesh(sharedTorsoGeo, shirtMat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  torsoPivot.add(torso);

  // Rounded deltoid shoulder caps bridging upper torso and arms cleanly
  const shoulderGeo = new THREE.SphereGeometry(0.088, 10, 8);
  const shL = new THREE.Mesh(shoulderGeo, shirtMat);
  shL.position.set(-0.225, 0.49, 0);
  shL.scale.set(1.0, 0.92, 0.9);
  const shR = shL.clone();
  shR.position.x = 0.225;
  torsoPivot.add(shL, shR);

  // Front shirt placket / zipper line & subtle collar lapels
  const placket = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.46, 0.015),
    new THREE.MeshStandardMaterial({ color: role === 'student' ? 0xcac5b8 : 0x2d3324, roughness: 0.8 }),
  );
  placket.position.set(0, 0.29, -0.132);
  torsoPivot.add(placket);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.024, 7, 12), shirtMat);
  collar.rotation.x = Math.PI / 2 - 0.14;
  collar.position.set(0, 0.565, 0.005);
  torsoPivot.add(collar);

  if (role === 'student') {
    // Detailed canvas backpack with front zip pocket, top handle & shoulder straps
    const bagMain = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.135), strapMat);
    bagMain.position.set(0, 0.33, 0.18);
    bagMain.castShadow = true;
    const bagPocket = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.16, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x3b3228, roughness: 0.9 }),
    );
    bagPocket.position.set(0, 0.25, 0.255);
    const bagTop = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.27, 8), strapMat);
    bagTop.rotation.z = Math.PI / 2;
    bagTop.position.set(0, 0.505, 0.178);
    torsoPivot.add(bagMain, bagPocket, bagTop);

    for (const sx of [-0.105, 0.105]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.42, 0.022), strapMat);
      strap.position.set(sx, 0.35, -0.12);
      strap.rotation.x = 0.06;
      const topStrap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.025, 0.26), strapMat);
      topStrap.position.set(sx, 0.565, 0.015);
      torsoPivot.add(strap, topStrap);
    }
  } else {
    // Officer uniform breast pockets, epaulets & utility belt pouches
    for (const px of [-0.095, 0.095]) {
      const pocket = new THREE.Mesh(
        new THREE.BoxGeometry(0.092, 0.105, 0.02),
        new THREE.MeshStandardMaterial({ color: role === 'baton' ? 0x2c3423 : 0x3e4630, roughness: 0.8 }),
      );
      pocket.position.set(px, 0.38, -0.126);
      const epaulet = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.022, 0.055), shirtMat);
      epaulet.position.set(px * 1.9, 0.558, 0);
      epaulet.rotation.z = px < 0 ? 0.28 : -0.28;
      torsoPivot.add(pocket, epaulet);
    }
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.06), strapMat);
    pouch.position.set(0.18, 0.02, -0.05);
    torsoPivot.add(pouch);
  }

  // Carry supply box (toggled visible when escorting supplies in Chapter 2)
  const carryPack = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.28, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xc29359, roughness: 0.82 }),
  );
  carryPack.position.set(0, 0.24, -0.28);
  carryPack.visible = false;
  carryPack.castShadow = true;
  torsoPivot.add(carryPack);

  // Neck + Sculpted Head (jaw taper, nose bridge, ears, eyebrows, eyes)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.064, 0.12, 10), skinMat);
  neck.position.y = 0.62;
  torsoPivot.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.745, -0.006);
  torsoPivot.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 12), skinMat);
  cranium.scale.set(0.92, 1.12, 1.0);
  cranium.castShadow = true;
  headGroup.add(cranium);

  // Subtle chin/jawline contour
  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.056, 0.08, 10), skinMat);
  jaw.scale.set(1.0, 1.0, 0.96);
  jaw.position.set(0, -0.082, -0.026);
  headGroup.add(jaw);

  // Ears
  const earGeo = new THREE.SphereGeometry(0.026, 7, 7);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.106, 0.0, 0.005);
  earL.scale.set(0.45, 1.15, 0.8);
  const earR = earL.clone();
  earR.position.x = 0.106;
  headGroup.add(earL, earR);

  // Nose bridge & restrained realistic eyes/brows facing forward (-Z)
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.052, 0.036), skinMat);
  nose.position.set(0, -0.008, -0.118);
  nose.rotation.x = -0.18;
  headGroup.add(nose);

  for (const ex of [-0.04, 0.04]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), eyeMat);
    eye.position.set(ex, 0.018, -0.108);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.009, 0.012), hairMat);
    brow.position.set(ex, 0.042, -0.112);
    headGroup.add(eye, brow);
  }

  if (role === 'student') {
    // Layered swept hair volume + iconic thin red cloth headband
    const hairTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat,
    );
    hairTop.position.set(0, 0.016, 0.012);
    hairTop.scale.set(0.96, 1.08, 1.06);
    const hairBack = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.095, 0.11, 10), hairMat);
    hairBack.position.set(0, -0.025, 0.036);
    const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.05), hairMat);
    fringe.position.set(0.012, 0.092, -0.088);
    fringe.rotation.z = -0.09;
    const headband = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.018, 6, 16),
      new THREE.MeshStandardMaterial({ color: 0xb5372a, roughness: 0.78 }),
    );
    headband.rotation.x = Math.PI / 2 - 0.1;
    headband.position.set(0, 0.068, 0.004);
    headband.scale.set(0.97, 1.08, 1.0);
    // Ribbon knot trailing slightly behind head
    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(0.024, 0.14, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xb5372a, roughness: 0.8 }),
    );
    tail.position.set(0.015, 0.015, 0.135);
    tail.rotation.x = 0.25;
    headGroup.add(hairTop, hairBack, fringe, headband, tail);
  } else {
    const helmetMat = new THREE.MeshStandardMaterial({
      color: role === 'baton' ? 0x283122 : 0x414d33,
      roughness: 0.36,
      metalness: 0.38,
    });
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.142, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.56),
      helmetMat,
    );
    helmet.position.set(0, 0.025, 0.004);
    helmet.scale.set(0.98, 0.94, 1.08);
    helmet.castShadow = true;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.02, 0.12), helmetMat);
    brim.position.set(0, 0.044, -0.11);
    brim.rotation.x = 0.16;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.009, 5, 12, Math.PI), strapMat);
    strap.rotation.z = Math.PI;
    strap.position.set(0, -0.02, -0.015);
    headGroup.add(helmet, brim, strap);
  }

  // Two-segment articulated legs with knees and sculpted sneakers/boots
  const makeLeg = (xOff: number) => {
    const hip = new THREE.Group();
    hip.position.set(xOff, 0.84, 0);

    const thigh = new THREE.Mesh(sharedThighGeo!, pantsMat);
    thigh.castShadow = true;
    hip.add(thigh);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), pantsMat);
    kneeJoint.position.y = -0.42;
    hip.add(kneeJoint);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const calf = new THREE.Mesh(sharedCalfGeo!, pantsMat);
    calf.castShadow = true;
    knee.add(calf);

    // Sculpted sneaker / combat boot with sole
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.415, -0.032);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.075, 0.22), shoeMat);
    upper.position.y = 0.028;
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), shoeMat);
    toe.scale.set(1.0, 0.72, 1.15);
    toe.position.set(0, 0.02, -0.1);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.026, 0.245), soleMat);
    sole.position.set(0, -0.012, -0.012);
    shoeGroup.add(upper, toe, sole);
    knee.add(shoeGroup);

    body.add(hip);
    return { hip, knee };
  };

  const legL = makeLeg(-0.105);
  const legR = makeLeg(0.105);

  // Two-segment articulated arms with elbows and hands
  const makeArm = (xOff: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xOff, 0.49, 0);

    const upper = new THREE.Mesh(sharedUpperArmGeo!, shirtMat);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.054, 8, 7), role === 'student' ? skinMat : shirtMat);
    elbowBall.position.y = -0.29;
    shoulder.add(elbowBall);

    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    shoulder.add(elbow);

    const forearmMat = role === 'student' ? skinMat : shirtMat; // Rolled-sleeve look for student!
    const forearm = new THREE.Mesh(sharedForearmGeo!, forearmMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 7), skinMat);
    hand.scale.set(0.88, 1.15, 0.72);
    hand.position.y = -0.275;
    elbow.add(hand);

    torsoPivot.add(shoulder);
    return { shoulder, elbow };
  };

  const armL = makeArm(-0.24);
  const armR = makeArm(0.24);

  let baton: THREE.Group | undefined;
  if (role === 'baton') {
    baton = new THREE.Group();
    baton.position.set(0, -0.28, -0.02);
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.68, 8),
      new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.3, metalness: 0.5 }),
    );
    grip.rotation.x = Math.PI / 2;
    grip.position.z = -0.28;
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.14, 6),
      new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.4 }),
    );
    handle.position.set(0, 0.06, -0.1);
    baton.add(grip, handle);
    armR.elbow.add(baton);
  }

  let headLightCone: THREE.Mesh | undefined;
  if (role === 'guard' || role === 'baton') {
    const ringGeo = new THREE.RingGeometry(0.68, 0.82, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: role === 'baton' ? 0xd98438 : 0xf2d99a,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    headLightCone = new THREE.Mesh(ringGeo, ringMat);
    headLightCone.position.set(0, 0.055, 0);
    group.add(headLightCone);
  }

  return {
    group,
    body,
    torsoPivot,
    leftLeg: legL.hip,
    rightLeg: legR.hip,
    leftKnee: legL.knee,
    rightKnee: legR.knee,
    leftArm: armL.shoulder,
    rightArm: armR.shoulder,
    leftElbow: armL.elbow,
    rightElbow: armR.elbow,
    shirtMat,
    carryPack,
    baton,
    headLightCone,
  };
}

/** Natural GTA-style locomotion animation: hip bob, shoulder counter-twist, knee/elbow flexion */
export function animateHuman(
  rig: ArticulatedHuman,
  speed: number,
  crouching: boolean,
  time: number,
): void {
  const isMoving = speed > 0.35;
  const sprinting = speed > 6.5;
  const freq = sprinting ? 12.2 : crouching ? 5.6 : 8.6;
  const phase = time * freq;

  const baseDrop = crouching ? -0.34 : 0;
  const bob = isMoving ? Math.abs(Math.sin(phase)) * (sprinting ? 0.068 : 0.036) : Math.sin(time * 2.2) * 0.008;
  rig.body.position.y += (baseDrop + bob - rig.body.position.y) * 0.24;

  const forwardLean = crouching ? 0.34 : sprinting ? 0.2 : isMoving ? 0.06 : 0.0;
  rig.torsoPivot.rotation.x += (forwardLean - rig.torsoPivot.rotation.x) * 0.2;

  if (isMoving) {
    const legAmp = Math.min(0.76, speed * 0.088);
    const armAmp = Math.min(0.84, speed * 0.095);

    const ls = Math.sin(phase);
    const rs = -ls;

    // Legs swing + realistic knee bend on recovery/backswing
    rig.leftLeg.rotation.x = ls * legAmp;
    rig.rightLeg.rotation.x = rs * legAmp;
    const baseKnee = crouching ? -0.58 : -0.05;
    rig.leftKnee.rotation.x = baseKnee - Math.max(0, -ls) * (sprinting ? 0.92 : 0.48);
    rig.rightKnee.rotation.x = baseKnee - Math.max(0, -rs) * (sprinting ? 0.92 : 0.48);

    // Opposite arms pump with natural elbow curl
    rig.leftArm.rotation.x = rs * armAmp;
    rig.rightArm.rotation.x = ls * armAmp;
    const elbowBend = sprinting ? 1.18 : 0.45;
    rig.leftElbow.rotation.x = elbowBend + Math.max(0, rs) * 0.3;
    rig.rightElbow.rotation.x = elbowBend + Math.max(0, ls) * 0.3;

    // Subtle counter-twist in shoulders (makes third-person movement feel genuinely alive!)
    rig.torsoPivot.rotation.y = -ls * (sprinting ? 0.14 : 0.08);
  } else {
    rig.leftLeg.rotation.x += ((crouching ? 0.42 : 0) - rig.leftLeg.rotation.x) * 0.18;
    rig.rightLeg.rotation.x += ((crouching ? 0.36 : 0) - rig.rightLeg.rotation.x) * 0.18;
    rig.leftKnee.rotation.x += ((crouching ? -0.78 : -0.03) - rig.leftKnee.rotation.x) * 0.18;
    rig.rightKnee.rotation.x += ((crouching ? -0.72 : -0.03) - rig.rightKnee.rotation.x) * 0.18;
    rig.leftArm.rotation.x *= 0.82;
    rig.rightArm.rotation.x *= 0.82;
    rig.leftElbow.rotation.x += ((crouching ? 0.4 : 0.18) - rig.leftElbow.rotation.x) * 0.18;
    rig.rightElbow.rotation.x += ((crouching ? 0.4 : 0.18) - rig.rightElbow.rotation.x) * 0.18;
    rig.torsoPivot.rotation.y *= 0.84;
  }
}

export function createTankRig(textures: ProceduralTextureSet): TankRig {
  const group = new THREE.Group();
  addContactShadow(group, textures.contactShadow, 5.4, 7.6);

  const armorMat = new THREE.MeshStandardMaterial({
    map: textures.tankArmor,
    color: 0x57614a,
    roughness: 0.56,
    metalness: 0.42,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x222520,
    roughness: 0.64,
    metalness: 0.58,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: 0x191a18,
    roughness: 0.92,
    metalness: 0.28,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.94, 5.75), armorMat);
  hull.position.y = 1.05;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.44, 1.45), armorMat);
  glacis.position.set(0, 1.15, -2.62);
  glacis.rotation.x = -0.5;
  glacis.castShadow = true;
  group.add(glacis);

  const drumGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.1, 10);
  drumGeo.rotateZ(Math.PI / 2);
  const drumL = new THREE.Mesh(drumGeo, armorMat);
  drumL.position.set(-0.72, 1.56, 2.75);
  const drumR = drumL.clone();
  drumR.position.x = 0.72;
  group.add(drumL, drumR);

  const fenderGeo = new THREE.BoxGeometry(0.7, 0.16, 6.15);
  const leftFender = new THREE.Mesh(fenderGeo, armorMat);
  leftFender.position.set(-1.74, 1.24, 0);
  const rightFender = new THREE.Mesh(fenderGeo, armorMat);
  rightFender.position.set(1.74, 1.24, 0);
  group.add(leftFender, rightFender);

  const trackGeo = new THREE.BoxGeometry(0.64, 0.9, 5.95);
  const leftTrack = new THREE.Mesh(trackGeo, treadMat);
  leftTrack.position.set(-1.7, 0.48, 0);
  leftTrack.castShadow = true;
  const rightTrack = new THREE.Mesh(trackGeo, treadMat);
  rightTrack.position.set(1.7, 0.48, 0);
  rightTrack.castShadow = true;
  group.add(leftTrack, rightTrack);

  const wheelGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.7, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.74, 8);
  hubGeo.rotateZ(Math.PI / 2);
  for (let i = -2; i <= 2; i++) {
    for (const side of [-1.7, 1.7]) {
      const w = new THREE.Mesh(wheelGeo, darkMetal);
      w.position.set(side, 0.4, i * 1.12);
      const h = new THREE.Mesh(hubGeo, armorMat);
      h.position.set(side, 0.4, i * 1.12);
      group.add(w, h);
    }
  }

  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });
  const glowMat = new THREE.SpriteMaterial({
    map: textures.lampGlow,
    transparent: true,
    depthWrite: false,
    opacity: 0.75,
  });
  for (const lx of [-1.24, 1.24]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.12), lampMat);
    lamp.position.set(lx, 1.44, -2.92);
    const halo = new THREE.Sprite(glowMat);
    halo.scale.set(1.8, 1.8, 1);
    halo.position.set(lx, 1.44, -3.05);
    group.add(lamp, halo);
  }

  const turret = new THREE.Group();
  turret.position.set(0, 1.52, 0.05);
  group.add(turret);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.42, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    armorMat,
  );
  dome.scale.set(1.06, 0.68, 1.18);
  dome.castShadow = true;
  dome.receiveShadow = true;
  turret.add(dome);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.48, 0.24, 16), darkMetal);
  collar.position.y = 0.08;
  turret.add(collar);

  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.39, 0.18, 10), darkMetal);
  hatch.position.set(0.38, 0.94, 0.22);
  const mgPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.75), darkMetal);
  mgPost.position.set(0.38, 1.08, -0.18);
  turret.add(hatch, mgPost);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 2.2, 5), darkMetal);
  antenna.position.set(-0.78, 1.65, 0.72);
  turret.add(antenna);

  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.54), armorMat);
  mantlet.position.set(0, 0.44, -1.52);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.135, 4.7, 10), darkMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.44, -3.1);
  barrel.castShadow = true;
  const evacuator = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.76, 10), armorMat);
  evacuator.rotation.x = Math.PI / 2;
  evacuator.position.set(0, 0.44, -3.9);
  turret.add(mantlet, barrel, evacuator);

  const coneGeo = new THREE.ConeGeometry(3.2, 13.5, 16, 1, true);
  coneGeo.translate(0, -6.75, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffebb8,
    transparent: true,
    opacity: 0.045,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const searchlightCone = new THREE.Mesh(coneGeo, coneMat);
  searchlightCone.position.set(0.55, 0.72, -1.25);
  turret.add(searchlightCone);

  const spotDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.24, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3c9 }),
  );
  spotDisc.rotation.y = Math.PI;
  spotDisc.position.set(0.55, 0.72, -1.32);
  const spotHalo = new THREE.Sprite(glowMat);
  spotHalo.scale.set(2.4, 2.4, 1);
  spotHalo.position.set(0.55, 0.72, -1.42);
  turret.add(spotDisc, spotHalo);

  return {
    group,
    turret,
    searchlightCone,
    headlightLeft: null,
    searchlightSpot: spotDisc,
  };
}

export function createApcRig(textures: ProceduralTextureSet): ApcRig {
  const group = new THREE.Group();
  addContactShadow(group, textures.contactShadow, 4.4, 6.8);

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.tankArmor,
    color: 0x454f41,
    roughness: 0.54,
    metalness: 0.42,
  });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x191b19, roughness: 0.9 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.74, 1.44, 5.25), hullMat);
  hull.position.y = 1.25;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.65, 1.0), hullMat);
  nose.position.set(0, 1.15, -2.75);
  nose.rotation.x = -0.35;
  group.add(nose);

  const roofSlope = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.48, 3.85), hullMat);
  roofSlope.position.set(0, 2.02, 0.25);
  roofSlope.castShadow = true;
  group.add(roofSlope);

  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.38, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const z of [-1.85, -0.55, 0.85, 1.95]) {
    const wl = new THREE.Mesh(wheelGeo, wheelMat);
    wl.position.set(-1.42, 0.52, z);
    const wr = new THREE.Mesh(wheelGeo, wheelMat);
    wr.position.set(1.42, 0.52, z);
    group.add(wl, wr);
  }

  const turret = new THREE.Group();
  turret.position.set(0, 2.26, -0.3);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.66, 0.44, 10), hullMat);
  cup.position.y = 0.2;
  turret.add(cup);
  group.add(turret);

  const beaconMatL = new THREE.MeshBasicMaterial({ color: 0xef4f38 });
  const beaconMatR = new THREE.MeshBasicMaterial({ color: 0x4586ff });
  const beaconLeft = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.22), beaconMatL);
  beaconLeft.position.set(-0.68, 2.34, -1.2);
  const beaconRight = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.22), beaconMatR);
  beaconRight.position.set(0.68, 2.34, -1.2);
  group.add(beaconLeft, beaconRight);

  return { group, turret, beaconLeft, beaconRight };
}
