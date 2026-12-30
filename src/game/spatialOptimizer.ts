import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Returns the relative bearing angle (in radians) from camera forward to offset (dx, dz):
 * 0 = straight ahead, +PI/2 = right, -PI/2 = left, +/-PI = directly behind.
 */
export function computeRelativeBearing(yaw: number, dx: number, dz: number): number {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const fwdDot = dx * -sinY + dz * -cosY;
  const rightDot = dx * cosY + dz * -sinY;
  return Math.atan2(rightDot, fwdDot);
}

/** Converts a relative bearing angle to WebAudio stereo pan (-1 left .. +1 right). */
export function bearingToStereoPan(angleRad: number): number {
  return Math.max(-1, Math.min(1, Math.sin(angleRad)));
}

/** Fast zero-allocation cone + distance visibility test for skipping behind-camera updates. */
export function isInViewCone(
  camX: number,
  camZ: number,
  camYaw: number,
  targetX: number,
  targetZ: number,
  halfAngleCos = 0.25,
  maxDist = 110,
): boolean {
  const dx = targetX - camX;
  const dz = targetZ - camZ;
  const distSq = dx * dx + dz * dz;
  if (distSq > maxDist * maxDist) return false;
  if (distSq < 16) return true; // Keep nearby actors always active
  const invLen = 1 / Math.sqrt(distSq);
  const fwdDot = (dx * -Math.sin(camYaw) + dz * -Math.cos(camYaw)) * invLen;
  return fwdDot >= halfAngleCos;
}

/**
 * Merges static non-instanced child Meshes sharing the exact same Material instance
 * and vertex attribute layout into single batched meshes via BufferGeometryUtils.
 * Dramatically cuts WebGL Draw Calls for complex architectural props (gatehouse, memorial, hutongs).
 */
export function mergeStaticByMaterial(root: THREE.Group, skipSet?: Set<THREE.Object3D>): number {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      geos: THREE.BufferGeometry[];
      originals: THREE.Mesh[];
    }
  >();

  root.traverse((obj) => {
    if (skipSet?.has(obj)) return;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) return;
    if ((mesh as unknown as { isReflector?: boolean }).isReflector) return;
    // Skip transparent materials so depth sorting remains correct
    if (mesh.material.transparent) return;
    // Skip meshes owned by marked parent groups (e.g. dynamic flame/barricade/fallback)
    let p: THREE.Object3D | null = mesh.parent;
    while (p && p !== root) {
      if (skipSet?.has(p)) return;
      p = p.parent;
    }

    const geo = mesh.geometry;
    if (!geo.attributes.position || !geo.attributes.normal || !geo.attributes.uv) return;
    const hasUv1 = Boolean(geo.attributes.uv1);
    const key = `${mesh.material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${hasUv1 ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        geos: [],
        originals: [],
      };
      buckets.set(key, b);
    }

    const clone = geo.index ? geo.toNonIndexed() : geo.clone();
    // Strip extra custom attributes that could break mergeGeometries compatibility
    for (const attr of Object.keys(clone.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'uv1') {
        clone.deleteAttribute(attr);
      }
    }
    const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
    clone.applyMatrix4(relMat);
    b.geos.push(clone);
    b.originals.push(mesh);
  });

  let savedDrawCalls = 0;
  for (const b of buckets.values()) {
    if (b.originals.length < 3) {
      b.geos.forEach((g) => g.dispose());
      continue;
    }
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;

    const batched = new THREE.Mesh(merged, b.material);
    batched.castShadow = b.castShadow;
    batched.receiveShadow = b.receiveShadow;
    root.add(batched);

    for (const orig of b.originals) {
      orig.parent?.remove(orig);
    }
    savedDrawCalls += b.originals.length - 1;
  }
  return savedDrawCalls;
}

/**
 * Adaptive Dynamic Resolution Scaling (DRS) controller with hysteresis so the
 * pixel ratio adjusts smoothly to keep gameplay fluid without flickering every frame.
 */
export class DynamicResolutionController {
  public currentRatio: number;
  private readonly minRatio: number;
  private readonly maxRatio: number;
  private accumTime = 0;
  private frames = 0;
  private cooldown = 0;

  constructor(initialRatio = 1.25, minRatio = 0.72, maxRatio = 1.75) {
    this.minRatio = minRatio;
    this.maxRatio = Math.max(minRatio, maxRatio);
    this.currentRatio = Math.max(this.minRatio, Math.min(this.maxRatio, initialRatio));
  }

  /**
   * Feeds real unclamped frame delta (seconds). Returns new pixelRatio when changed,
   * or null if no adjustment is needed.
   */
  public sample(rawDtSec: number, isSoftware: boolean): number | null {
    if (isSoftware) return null;
    if (this.cooldown > 0) {
      this.cooldown -= rawDtSec;
      return null;
    }
    this.accumTime += Math.min(1.0, Math.max(0.001, rawDtSec));
    this.frames += 1;
    if (this.accumTime < 1.2) return null;

    const fps = this.frames / this.accumTime;
    this.accumTime = 0;
    this.frames = 0;

    let next = this.currentRatio;
    if (fps < 34 && this.currentRatio > this.minRatio) {
      next = Math.max(this.minRatio, this.currentRatio - 0.14);
    } else if (fps < 44 && this.currentRatio > this.minRatio + 0.08) {
      next = Math.max(this.minRatio, this.currentRatio - 0.08);
    } else if (fps > 56 && this.currentRatio < this.maxRatio) {
      next = Math.min(this.maxRatio, this.currentRatio + 0.08);
    }

    if (Math.abs(next - this.currentRatio) < 0.02) return null;
    this.currentRatio = Math.round(next * 100) / 100;
    this.cooldown = 1.5;
    return this.currentRatio;
  }
}
