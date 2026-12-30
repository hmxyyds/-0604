import * as THREE from 'three';
import type { Aabb2D } from '../types.ts';
import { distance2D } from './physics.ts';

export interface CameraObstacleRef {
  x: number;
  z: number;
}

export interface CameraUpdateInput {
  dt: number;
  focusX: number;
  focusY: number;
  focusZ: number;
  moveSpeed: number;
  playerYaw: number;
  ridingBike: boolean;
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
 * Third-person orbit camera with clamped drag deltas, pinch/wheel zoom,
 * gentle auto-follow behind the player/bike (pauses 2s after manual look),
 * speed-reactive distance & FOV pull-back, and obstacle occlusion avoidance.
 */
export class FollowCameraController {
  public yaw = Math.PI;
  public pitch = 0.42;
  public distance = 9.4;
  private manualCooldown = 0;
  private currentDistance = 9.4;
  private currentFov = 60;

  public reset(yaw: number, pitch = 0.42, distance = 9.4): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.distance = distance;
    this.currentDistance = distance;
    this.manualCooldown = 0;
    this.currentFov = 60;
  }

  public update(camera: THREE.PerspectiveCamera, input: CameraUpdateInput): void {
    const dx = clampLookDelta(input.lookDeltaX, 0.14);
    const dy = clampLookDelta(input.lookDeltaY, 0.14);
    const hasManualLook = Math.abs(dx) > 0.0008 || Math.abs(dy) > 0.0008;
    if (hasManualLook) {
      this.manualCooldown = 2.0;
    } else if (this.manualCooldown > 0) {
      this.manualCooldown = Math.max(0, this.manualCooldown - input.dt);
    }

    this.yaw -= dx;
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
