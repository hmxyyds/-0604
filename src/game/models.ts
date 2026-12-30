import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures.ts';

export interface ArticulatedHuman {
  group: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  carryPack: THREE.Mesh;
  baton?: THREE.Mesh;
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

export function createHumanRig(role: 'student' | 'guard' | 'baton'): ArticulatedHuman {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xcfa482, roughness: 0.72, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1c1b19, roughness: 0.88, metalness: 0.05 });

  let shirtColor = 0xd9d4c7; // Student white-cream shirt
  let pantsColor = 0x263140; // Dark slate trousers
  if (role === 'guard') {
    shirtColor = 0x454d38;
    pantsColor = 0x3b4230;
  } else if (role === 'baton') {
    shirtColor = 0x363d2d;
    pantsColor = 0x2a3024;
  }

  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.82, metalness: 0.02 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.86, metalness: 0.02 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.78 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), shirtMat);
  torso.position.y = 1.16;
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  // Backpack / shoulder strap for student silhouette
  if (role === 'student') {
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x4b4135, roughness: 0.9 });
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.14), strapMat);
    bag.position.set(0, 1.16, 0.17);
    bag.castShadow = true;
    body.add(bag);
  }

  // Carry supply box (toggled visible when player escorts supplies)
  const carryPack = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.26, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xb98d57, roughness: 0.85 }),
  );
  carryPack.position.set(0, 1.06, -0.26);
  carryPack.visible = false;
  carryPack.castShadow = true;
  body.add(carryPack);

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skinMat);
  head.position.y = 1.6;
  head.castShadow = true;
  body.add(head);

  if (role === 'student') {
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.29), hairMat);
    hair.position.set(0, 1.71, 0.01);
    body.add(hair);
  } else {
    const helmetMat = new THREE.MeshStandardMaterial({
      color: role === 'baton' ? 0x262d21 : 0x3b452f,
      roughness: 0.55,
      metalness: 0.18,
    });
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.32), helmetMat);
    helmet.position.set(0, 1.72, -0.01);
    helmet.castShadow = true;
    body.add(helmet);
  }

  // Legs
  const makeLeg = (xOff: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.17), pantsMat);
    thigh.position.y = -0.39;
    thigh.castShadow = true;
    pivot.add(thigh);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.25), shoeMat);
    shoe.position.set(0, -0.82, -0.04);
    pivot.add(shoe);
    body.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.12);
  const rightLeg = makeLeg(0.12);

  // Arms
  const makeArm = (xOff: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 1.4, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.13), shirtMat);
    sleeve.position.y = -0.24;
    sleeve.castShadow = true;
    pivot.add(sleeve);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.11), skinMat);
    hand.position.y = -0.52;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.28);
  const rightArm = makeArm(0.28);

  let baton: THREE.Mesh | undefined;
  if (role === 'baton') {
    baton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.03, 0.62, 6),
      new THREE.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.4, metalness: 0.4 }),
    );
    baton.rotation.x = Math.PI / 2;
    baton.position.set(0, -0.52, -0.28);
    rightArm.add(baton);
  }

  let headLightCone: THREE.Mesh | undefined;
  if (role === 'guard' || role === 'baton') {
    const coneGeo = new THREE.ConeGeometry(4.2, 13, 14, 1, true);
    coneGeo.translate(0, -6.5, 0);
    coneGeo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: role === 'baton' ? 0xd96838 : 0xf2d99a,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    headLightCone = new THREE.Mesh(coneGeo, coneMat);
    headLightCone.position.set(0, 1.35, -0.2);
    group.add(headLightCone);
  }

  return { group, body, leftLeg, rightLeg, leftArm, rightArm, shirtMat, carryPack, baton, headLightCone };
}

export function animateHuman(
  rig: ArticulatedHuman,
  speed: number,
  crouching: boolean,
  time: number,
): void {
  const targetY = crouching ? -0.34 : 0;
  rig.body.position.y += (targetY - rig.body.position.y) * 0.22;
  rig.body.rotation.x += ((crouching ? 0.34 : speed > 6.5 ? 0.14 : 0.03) - rig.body.rotation.x) * 0.2;

  if (speed > 0.3) {
    const freq = speed > 6.5 ? 12.5 : crouching ? 5.8 : 8.5;
    const amp = Math.min(0.68, speed * 0.082);
    const phase = time * freq;
    rig.leftLeg.rotation.x = Math.sin(phase) * amp;
    rig.rightLeg.rotation.x = -Math.sin(phase) * amp;
    rig.leftArm.rotation.x = -Math.sin(phase) * amp * 0.85;
    rig.rightArm.rotation.x = Math.sin(phase) * amp * 0.85;
  } else {
    rig.leftLeg.rotation.x *= 0.82;
    rig.rightLeg.rotation.x *= 0.82;
    rig.leftArm.rotation.x *= 0.82;
    rig.rightArm.rotation.x *= 0.82;
  }
}

export function createTankRig(textures: ProceduralTextureSet): TankRig {
  const group = new THREE.Group();

  const armorMat = new THREE.MeshStandardMaterial({
    map: textures.tankArmor,
    color: 0x555e49,
    roughness: 0.72,
    metalness: 0.28,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x242622,
    roughness: 0.82,
    metalness: 0.45,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: 0x1c1d1b,
    roughness: 0.94,
    metalness: 0.25,
  });

  // Hull (sloped front profile approximated with clean boxes)
  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.95, 5.7), armorMat);
  hull.position.y = 1.05;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.42, 1.3), armorMat);
  glacis.position.set(0, 1.18, -2.55);
  glacis.rotation.x = -0.45;
  glacis.castShadow = true;
  group.add(glacis);

  // Side fenders
  const fenderGeo = new THREE.BoxGeometry(0.66, 0.16, 6.0);
  const leftFender = new THREE.Mesh(fenderGeo, armorMat);
  leftFender.position.set(-1.72, 1.24, 0);
  const rightFender = new THREE.Mesh(fenderGeo, armorMat);
  rightFender.position.set(1.72, 1.24, 0);
  group.add(leftFender, rightFender);

  // Tracks & road wheels
  const trackGeo = new THREE.BoxGeometry(0.62, 0.88, 5.9);
  const leftTrack = new THREE.Mesh(trackGeo, treadMat);
  leftTrack.position.set(-1.68, 0.48, 0);
  leftTrack.castShadow = true;
  const rightTrack = new THREE.Mesh(trackGeo, treadMat);
  rightTrack.position.set(1.68, 0.48, 0);
  rightTrack.castShadow = true;
  group.add(leftTrack, rightTrack);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.68, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  for (let i = -2; i <= 2; i++) {
    const wl = new THREE.Mesh(wheelGeo, darkMetal);
    wl.position.set(-1.68, 0.4, i * 1.12);
    const wr = new THREE.Mesh(wheelGeo, darkMetal);
    wr.position.set(1.68, 0.4, i * 1.12);
    group.add(wl, wr);
  }

  // Headlamps
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe4a3 });
  const lampL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.12), lampMat);
  lampL.position.set(-1.25, 1.44, -2.85);
  const lampR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.12), lampMat);
  lampR.position.set(1.25, 1.44, -2.85);
  group.add(lampL, lampR);

  // Turret assembly (rotates independently toward player)
  const turret = new THREE.Group();
  turret.position.set(0, 1.56, 0.1);
  group.add(turret);

  const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.42, 0.78, 10), armorMat);
  turretBase.position.y = 0.38;
  turretBase.castShadow = true;
  turretBase.receiveShadow = true;
  turret.add(turretBase);

  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.16, 8), darkMetal);
  hatch.position.set(0.35, 0.82, 0.2);
  turret.add(hatch);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.9, 5), darkMetal);
  antenna.position.set(-0.75, 1.45, 0.65);
  turret.add(antenna);

  // Gun barrel + muzzle bore
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.13, 4.4, 8), darkMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.42, -2.8);
  barrel.castShadow = true;
  turret.add(barrel);

  const evacuator = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.72, 8), armorMat);
  evacuator.rotation.x = Math.PI / 2;
  evacuator.position.set(0, 0.42, -3.55);
  turret.add(evacuator);

  // Volumetric searchlight cone
  const coneGeo = new THREE.ConeGeometry(5.6, 25, 16, 1, true);
  coneGeo.translate(0, -12.5, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffebb8,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const searchlightCone = new THREE.Mesh(coneGeo, coneMat);
  searchlightCone.position.set(0, 0.68, -1.1);
  turret.add(searchlightCone);

  const spotDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.24, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff3c9 }),
  );
  spotDisc.rotation.y = Math.PI;
  spotDisc.position.set(0.55, 0.68, -1.16);
  turret.add(spotDisc);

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
  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.tankArmor,
    color: 0x454e41,
    roughness: 0.68,
    metalness: 0.3,
  });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1a, roughness: 0.9 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.45, 5.2), hullMat);
  hull.position.y = 1.25;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const roofSlope = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.48, 3.8), hullMat);
  roofSlope.position.set(0, 2.02, 0.25);
  roofSlope.castShadow = true;
  group.add(roofSlope);

  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.36, 10);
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
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.42, 8), hullMat);
  cup.position.y = 0.2;
  turret.add(cup);
  group.add(turret);

  const beaconMatL = new THREE.MeshBasicMaterial({ color: 0xe04832 });
  const beaconMatR = new THREE.MeshBasicMaterial({ color: 0x3b78e7 });
  const beaconLeft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.22), beaconMatL);
  beaconLeft.position.set(-0.68, 2.34, -1.2);
  const beaconRight = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.22), beaconMatR);
  beaconRight.position.set(0.68, 2.34, -1.2);
  group.add(beaconLeft, beaconRight);

  return { group, turret, beaconLeft, beaconRight };
}
