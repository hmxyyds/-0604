import * as THREE from 'three';
import type { Aabb2D, CameraMode, VehicleKind } from '../types.ts';
import { distance2D } from './physics.ts';

export interface CameraObstacleRef {
  x: number;
  z: number;
}

export interface CameraUpdateInput {
  dt: number;
  mode?: CameraMode;
  headBob?: boolean;
  simTime?: number;
  focusX: number;
  focusY: number;
  focusZ: number;
  groundY?: number;
  moveSpeed: number;
  playerYaw: number;
  ridingBike: boolean;
  vehicleKind?: VehicleKind | null;
  crouching?: boolean;
  turnRate?: number;
  vaulting?: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  zoomDelta: number;
  shakeIntensity: number;
  staticColliders: Aabb2D[];
  tanks: CameraObstacleRef[];
  apcs: CameraObstacleRef[];
}

export function clampLookDelta(delta: number, limit = 0.14): number {
  if (!Number.isFinite(delta)) return 0;
  return Math.max(-limit, Math.min(limit, delta));
}

function normalizeAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Dual-mode camera supporting both third-person orbit and first-person perspective
 * (on foot, bicycle, and cargo van) with clamped drag deltas, pinch/wheel zoom,
 * gentle auto-follow, optional head bobbing, and speed-reactive FOV.
 */
export class FollowCameraController {
  public yaw = Math.PI;
  public pitch = 0.42;
  public fpvPitch = 0;
  public distance = 9.4;
  private manualCooldown = 0;
  private currentDistance = 9.4;
  private currentFov = 72;
  private currentRoll = 0;
  private lastMode: CameraMode = 'first';

  public reset(yaw: number, pitch = 0.42, distance = 9.4): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.fpvPitch = 0;
    this.distance = distance;
    this.currentDistance = distance;
    this.manualCooldown = 0;
    this.currentFov = 72;
    this.currentRoll = 0;
  }

  public setMode(mode: CameraMode, playerYaw?: number): void {
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      if (mode === 'first') {
        this.fpvPitch = 0;
        if (playerYaw !== undefined) this.yaw = playerYaw;
        this.manualCooldown = 0;
      }
    }
  }

  public update(camera: THREE.PerspectiveCamera, input: CameraUpdateInput): void {
    const mode: CameraMode = input.mode ?? 'first';
    if (mode !== this.lastMode) {
      this.setMode(mode, input.playerYaw);
    }

    const dx = clampLookDelta(input.lookDeltaX, 0.14);
    const dy = clampLookDelta(input.lookDeltaY, 0.14);
    const hasManualLook = Math.abs(dx) > 0.0008 || Math.abs(dy) > 0.0008;
    if (hasManualLook) {
      this.manualCooldown = 2.0;
    } else if (this.manualCooldown > 0) {
      this.manualCooldown = Math.max(0, this.manualCooldown - input.dt);
    }

    this.yaw -= dx;

    if (mode === 'first') {
      // Dragging up (dy < 0) pitches look direction upward (+fpvPitch)
      this.fpvPitch = Math.max(-0.82, Math.min(0.82, this.fpvPitch - dy));

      const inVehicle = Boolean(input.vehicleKind) || input.ridingBike;
      const isVan = input.vehicleKind === 'van';
      // Gently align camera forward when riding/driving after manual look pause
      if (inVehicle && this.manualCooldown <= 0 && input.moveSpeed > 2.2) {
        const diff = normalizeAngleDiff(input.playerYaw, this.yaw);
        this.yaw += diff * Math.min(1, input.dt * (isVan ? 2.8 : 2.2));
      }

      const sprintBoost = !inVehicle && input.headBob !== false
        ? Math.max(0, Math.min(1, (input.moveSpeed - 5.8) / 3.0)) * 7.0
        : 0;
      const speedRatio = inVehicle ? Math.max(0, Math.min(1, (input.moveSpeed - 4) / 10)) : 0;
      const desiredFov = inVehicle ? 78 + speedRatio * 6 : 72 + sprintBoost;
      this.currentFov += (desiredFov - this.currentFov) * Math.min(1, input.dt * 6.5);
      if (Math.abs(camera.fov - this.currentFov) > 0.05) {
        camera.fov = this.currentFov;
        camera.updateProjectionMatrix();
      }

      const baseGround = input.groundY ?? Math.max(0, input.focusY - 1.65);
      let eyeHeight = input.crouching ? 1.16 : 1.62;
      let forwardOffset = 0.14;
      if (isVan) {
        eyeHeight = 1.66;
        forwardOffset = 1.08;
      } else if (inVehicle) {
        eyeHeight = 1.5;
        forwardOffset = 0.34;
      }

      // Subtle optional stride bob & vault lift for immersion (gated by headBob)
      let bobY = 0;
      let vaultDip = 0;
      const allowMotion = input.headBob !== false;
      if (allowMotion && input.moveSpeed > 0.6) {
        const t = input.simTime ?? 0;
        const amp = isVan ? 0.014 : inVehicle ? 0.024 : input.crouching ? 0.02 : 0.04;
        const freq = isVan ? 14 : inVehicle ? 9.5 : input.moveSpeed > 6 ? 11.5 : 8.2;
        bobY = Math.sin(t * freq) * amp * Math.min(1, input.moveSpeed / 5);
      }
      if (allowMotion && input.vaulting) {
        vaultDip = -0.14;
      }

      const targetRoll = allowMotion
        ? Math.max(-0.055, Math.min(0.055, -(input.turnRate ?? 0) * (isVan ? 0.018 : inVehicle ? 0.032 : 0.012)))
        : 0;
      this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, input.dt * 8);

      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const effPitch = this.fpvPitch + vaultDip;
      const cosP = Math.cos(effPitch);
      const sinP = Math.sin(effPitch);

      const shakeX = (Math.random() - 0.5) * input.shakeIntensity * 0.28;
      const shakeY = (Math.random() - 0.5) * input.shakeIntensity * 0.2;

      const eyeX = input.focusX + fwdX * forwardOffset + shakeX;
      const eyeY = baseGround + eyeHeight + bobY + shakeY;
      const eyeZ = input.focusZ + fwdZ * forwardOffset;

      camera.position.set(eyeX, eyeY, eyeZ);
      camera.lookAt(eyeX + fwdX * cosP * 12, eyeY + sinP * 12, eyeZ + fwdZ * cosP * 12);
      if (Math.abs(this.currentRoll) > 0.0004) {
        camera.rotateZ(this.currentRoll);
      }
      return;
    }

    // Third-person orbit camera
    this.pitch = Math.max(0.16, Math.min(1.04, this.pitch + dy));
    this.distance = Math.max(5.8, Math.min(15.5, this.distance + input.zoomDelta));

    // Gentle auto-align behind player/bike while moving once manual-drag cooldown elapses
    if (this.manualCooldown <= 0 && input.moveSpeed > 1.8) {
      const diff = normalizeAngleDiff(input.playerYaw, this.yaw);
      const rate = input.ridingBike ? 2.4 : 1.35;
      this.yaw += diff * Math.min(1, input.dt * rate);
    }

    // Subtle speed-based FOV & trailing distance pull-back when riding fast
    const speedRatio = input.ridingBike ? Math.max(0, Math.min(1, (input.moveSpeed - 4) / 9.5)) : 0;
    const desiredDist = this.distance + speedRatio * 1.45;
    const desiredFov = 60 + speedRatio * 7.5;
    this.currentFov += (desiredFov - this.currentFov) * Math.min(1, input.dt * 4.5);
    if (Math.abs(camera.fov - this.currentFov) > 0.05) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }

    let safeDist = desiredDist;
    const offsetX = Math.sin(this.yaw) * Math.cos(this.pitch);
    const offsetY = Math.sin(this.pitch);
    const offsetZ = Math.cos(this.yaw) * Math.cos(this.pitch);

    // Pull camera inward if blocked by walls, tanks, APCs, or central flagpole (0, -8.5)
    for (let step = 0.22; step <= 1.0; step += 0.12) {
      const tx = input.focusX + offsetX * desiredDist * step;
      const tz = input.focusZ + offsetZ * desiredDist * step;
      const blockedWall = input.staticColliders.some(
        (b) =>
          !b.tankOnly &&
          b.blocksSight &&
          tx >= b.minX - 0.35 &&
          tx <= b.maxX + 0.35 &&
          tz >= b.minZ - 0.35 &&
          tz <= b.maxZ + 0.35,
      );
      const blockedVehicle =
        input.tanks.some((tk) => distance2D(tx, tz, tk.x, tk.z) < 2.9) ||
        input.apcs.some((a) => distance2D(tx, tz, a.x, a.z) < 2.5);
      const blockedPole = distance2D(tx, tz, 0, -8.5) < 0.95;
      if (blockedWall || blockedVehicle || blockedPole) {
        safeDist = Math.max(2.6, desiredDist * Math.max(0.24, step - 0.12));
        break;
      }
    }

    // Smooth camera pull-in/out so occlusion transitions feel gentle instead of snapping
    const damp = safeDist < this.currentDistance ? 14 : 6;
    this.currentDistance += (safeDist - this.currentDistance) * Math.min(1, input.dt * damp);

    const shakeX = (Math.random() - 0.5) * input.shakeIntensity * 0.45;
    const shakeY = (Math.random() - 0.5) * input.shakeIntensity * 0.32;
    camera.position.set(
      input.focusX + offsetX * this.currentDistance + shakeX,
      Math.max(1.2, input.focusY + offsetY * this.currentDistance + shakeY),
      input.focusZ + offsetZ * this.currentDistance,
    );
    camera.lookAt(input.focusX, input.focusY, input.focusZ);
  }
}
