import * as THREE from 'three';
import type { VehicleKind } from '../types.ts';

export interface FpvRigUpdateInput {
  visible: boolean;
  vehicleKind: VehicleKind | null;
  moveSpeed: number;
  turnRate: number;
  crouching: boolean;
  interacting: boolean;
  vaulting: boolean;
  headBob: boolean;
  simTime: number;
  dt: number;
}

/**
 * First-person near-view (view-model) attached to the camera:
 * - On foot: white-shirt sleeves & swinging forearms (raises hands on interact/vault)
 * - Bicycle: matte-black city handlebars, grips, brake levers, brass bell & steer tilt
 * - Cargo van: windshield A-pillars, top visor, dashboard, spinning steering wheel & rearview mirror
 */
export class FirstPersonRig {
  public readonly root = new THREE.Group();
  private footGroup = new THREE.Group();
  private bikeGroup = new THREE.Group();
  private vanGroup = new THREE.Group();

  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private bikeBar = new THREE.Group();
  private steeringWheel = new THREE.Group();
  private smoothTurn = 0;
  private smoothInteract = 0;
  private smoothVault = 0;

  constructor() {
    this.root.frustumCulled = false;

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xdab496, roughness: 0.78, metalness: 0.02 });
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.85, metalness: 0.02 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.42, metalness: 0.72 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.92, metalness: 0.04 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xcfa44e, roughness: 0.25, metalness: 0.88 });
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.82, metalness: 0.14 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.65, metalness: 0.28 });
    const mirrorGlass = new THREE.MeshStandardMaterial({ color: 0x5c7288, roughness: 0.12, metalness: 0.92 });
    const gaugeMat = new THREE.MeshBasicMaterial({ color: 0x9cd18f });

    // --- 1. On-foot forearms & shirt sleeves ---
    const makeArm = (side: -1 | 1): THREE.Group => {
      const arm = new THREE.Group();
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.24, 10), sleeveMat);
      sleeve.rotation.x = Math.PI / 2;
      sleeve.position.set(0, 0, -0.1);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.22, 10), skinMat);
      forearm.rotation.x = Math.PI / 2;
      forearm.position.set(0, -0.008, -0.27);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skinMat);
      hand.scale.set(0.85, 0.68, 1.25);
      hand.position.set(0, -0.01, -0.39);
      arm.add(sleeve, forearm, hand);
      arm.position.set(side * 0.34, -0.36, -0.18);
      arm.rotation.set(0.18, -side * 0.22, side * 0.08);
      return arm;
    };
    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    this.footGroup.add(this.leftArm, this.rightArm);

    // --- 2. Bicycle cockpit (curved handlebars, grips, brake levers, brass bell) ---
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.18, 8), darkMetal);
    stem.position.set(0, -0.38, -0.46);
    stem.rotation.x = 0.28;
    const barCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.56, 10), darkMetal);
    barCenter.rotation.z = Math.PI / 2;
    barCenter.position.set(0, -0.29, -0.48);
    this.bikeBar.add(stem, barCenter);
    for (const side of [-1, 1]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.13, 10), rubberMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(side * 0.28, -0.29, -0.455);
      grip.rotation.y = side * -0.18;
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.016), darkMetal);
      lever.position.set(side * 0.21, -0.305, -0.49);
      lever.rotation.y = side * -0.22;
      // Visible hands resting on handlebar grips
      const bHand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), skinMat);
      bHand.scale.set(1.05, 0.72, 1.15);
      bHand.position.set(side * 0.27, -0.275, -0.44);
      const bSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 0.26, 8), sleeveMat);
      bSleeve.rotation.x = 1.12;
      bSleeve.rotation.z = side * -0.35;
      bSleeve.position.set(side * 0.34, -0.39, -0.28);
      this.bikeBar.add(grip, lever, bHand, bSleeve);
    }
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), brassMat);
    bell.position.set(0.15, -0.258, -0.475);
    this.bikeBar.add(bell);
    // Subtle front basket rim at bottom edge of bicycle view
    const basketLip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.02), darkMetal);
    basketLip.position.set(0, -0.42, -0.62);
    this.bikeBar.add(basketLip);
    this.bikeGroup.add(this.bikeBar);

    // --- 3. Cargo van interior cab (A-pillars, visor, dashboard, spinning steering wheel, mirror) ---
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.28, 0.42), dashMat);
    dash.position.set(0, -0.44, -0.62);
    const hoodHint = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.04, 0.34), trimMat);
    hoodHint.position.set(0, -0.295, -0.78);
    // Instrument cluster subtle amber/green gauge
    const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.04), trimMat);
    cluster.position.set(0, -0.29, -0.56);
    const gaugeBar = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.03), gaugeMat);
    gaugeBar.position.set(0, -0.29, -0.538);

    // Windshield A-pillars framing the sides of view
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.92, 0.1), trimMat);
      pillar.position.set(side * 0.72, 0.02, -0.64);
      pillar.rotation.z = side * 0.22;
      pillar.rotation.x = 0.24;
      this.vanGroup.add(pillar);
    }
    const visorTop = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.11, 0.12), trimMat);
    visorTop.position.set(0, 0.42, -0.54);
    // Center rearview mirror silhouette
    const mirrorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), trimMat);
    mirrorStem.position.set(0, 0.34, -0.53);
    const mirrorBody = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.068, 0.025), trimMat);
    mirrorBody.position.set(0, 0.29, -0.52);
    const mirrorFace = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.052), mirrorGlass);
    mirrorFace.position.set(0, 0.29, -0.506);

    // Steering wheel oriented toward driver
    this.steeringWheel.position.set(0, -0.34, -0.44);
    this.steeringWheel.rotation.x = 0.38;
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 10, 22), rubberMat);
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.036, 12), trimMat);
    wheelHub.rotation.x = Math.PI / 2;
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.026, 0.02), trimMat);
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.15, 0.02), trimMat);
    spokeV.position.y = -0.07;
    this.steeringWheel.add(wheelRim, wheelHub, spokeH, spokeV);

    this.vanGroup.add(dash, hoodHint, cluster, gaugeBar, visorTop, mirrorStem, mirrorBody, mirrorFace, this.steeringWheel);

    this.root.add(this.footGroup, this.bikeGroup, this.vanGroup);
    this.root.visible = false;
  }

  public update(input: FpvRigUpdateInput): void {
    this.root.visible = input.visible;
    if (!input.visible) return;

    const isVan = input.vehicleKind === 'van';
    const isBike = input.vehicleKind === 'bicycle';
    this.footGroup.visible = !isVan && !isBike;
    this.bikeGroup.visible = isBike;
    this.vanGroup.visible = isVan;

    const damp = Math.min(1, input.dt * 10);
    this.smoothTurn += (input.turnRate - this.smoothTurn) * damp;
    this.smoothInteract += ((input.interacting ? 1 : 0) - this.smoothInteract) * Math.min(1, input.dt * 9);
    this.smoothVault += ((input.vaulting ? 1 : 0) - this.smoothVault) * Math.min(1, input.dt * 12);

    const bobScale = input.headBob ? 1 : 0;
    const speedNorm = Math.min(1, input.moveSpeed / 6.5);

    if (isVan) {
      this.steeringWheel.rotation.z = THREE.MathUtils.clamp(this.smoothTurn * 0.9, -1.2, 1.2);
      this.vanGroup.position.y = Math.sin(input.simTime * 16) * 0.004 * speedNorm * bobScale;
    } else if (isBike) {
      this.bikeBar.rotation.y = THREE.MathUtils.clamp(this.smoothTurn * 0.25, -0.35, 0.35);
      this.bikeBar.rotation.z = THREE.MathUtils.clamp(this.smoothTurn * 0.09, -0.14, 0.14);
      this.bikeBar.position.y = Math.sin(input.simTime * 10.5) * 0.01 * speedNorm * bobScale;
    } else {
      const freq = input.moveSpeed > 6.2 ? 11.2 : 7.8;
      const swing = Math.sin(input.simTime * freq) * 0.048 * speedNorm * bobScale;
      const bobY = Math.abs(Math.cos(input.simTime * freq)) * 0.02 * speedNorm * bobScale;
      const crouchOffset = input.crouching ? -0.04 : 0;

      // Left arm gentle counter-swing + lift when vaulting
      this.leftArm.position.set(-0.34, -0.36 + bobY + crouchOffset + this.smoothVault * 0.14, -0.18 - swing * 0.65);
      this.leftArm.rotation.set(0.18 + this.smoothVault * 0.45 + swing * 1.4, 0.22, -0.08);

      // Right arm reaches forward noticeably when interacting/posting/picking up
      this.rightArm.position.set(
        0.34 - this.smoothInteract * 0.12,
        -0.36 + bobY + crouchOffset + this.smoothInteract * 0.18 + this.smoothVault * 0.14,
        -0.18 + swing * 0.65 - this.smoothInteract * 0.22,
      );
      this.rightArm.rotation.set(
        0.18 + this.smoothInteract * 0.55 + this.smoothVault * 0.45 - swing * 1.4,
        -0.22 + this.smoothInteract * 0.14,
        0.08,
      );
    }
  }
}
