import type { Aabb2D, Vec2 } from '../types.ts';
import { HUTONG_REGIONS, WORLD_BOUNDS } from './constants.ts';

export interface WorldBounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CollisionOptions {
  isTank: boolean;
  allowVaultBypass: boolean;
  ignoreIds?: Set<string>;
  bounds?: WorldBounds2D;
}

/**
 * Resolves a circle moving on the XZ plane against solid AABB colliders.
 * Tanks respect `tankOnly` exclusion zones keeping them strictly out of narrow hutongs.
 */
export function resolveCircleCollisions(
  x: number,
  z: number,
  radius: number,
  colliders: Aabb2D[],
  options: CollisionOptions,
): Vec2 {
  const b = options.bounds ?? WORLD_BOUNDS;
  let rx = Math.max(b.minX + radius, Math.min(b.maxX - radius, x));
  let rz = Math.max(b.minZ + radius, Math.min(b.maxZ - radius, z));

  // Run two passes for clean corner sliding inside narrow hutong corridors
  for (let pass = 0; pass < 2; pass++) {
    for (const box of colliders) {
      if (options.ignoreIds?.has(box.id)) continue;
      if (box.tankOnly && !options.isTank) continue;
      if (options.allowVaultBypass && box.vaultable) continue;
      if (options.isTank && box.crushable) continue;

      const closestX = Math.max(box.minX, Math.min(rx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(rz, box.maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          // Inside box center: eject along shallowest axis
          const penLeft = Math.abs(rx - box.minX);
          const penRight = Math.abs(box.maxX - rx);
          const penTop = Math.abs(rz - box.minZ);
          const penBottom = Math.abs(box.maxZ - rz);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) rx = box.minX - radius;
          else if (minPen === penRight) rx = box.maxX + radius;
          else if (minPen === penTop) rz = box.minZ - radius;
          else rz = box.maxZ + radius;
        }
      }
    }
  }

  rx = Math.max(b.minX + radius, Math.min(b.maxX - radius, rx));
  rz = Math.max(b.minZ + radius, Math.min(b.maxZ - radius, rz));
  return { x: rx, z: rz };
}

export function isInHutong(x: number, z: number): boolean {
  return HUTONG_REGIONS.some(
    (r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ,
  );
}

/** Liang–Barsky 2D segment vs AABB intersection test */
export function segmentIntersectsAabb(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  box: Aabb2D,
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let t0 = 0;
  let t1 = 1;

  const checks: Array<[number, number]> = [
    [-dx, x1 - box.minX],
    [dx, box.maxX - x1],
    [-dz, z1 - box.minZ],
    [dz, box.maxZ - z1],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function hasLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  colliders: Aabb2D[],
): boolean {
  for (const box of colliders) {
    if (!box.blocksSight) continue;
    if (segmentIntersectsAabb(x1, z1, x2, z2, box)) {
      return false;
    }
  }
  return true;
}

export function findNearestVaultableBarricade(
  x: number,
  z: number,
  maxDist: number,
  barricades: Aabb2D[],
  crushedIds?: Set<string>,
): Aabb2D | null {
  let best: Aabb2D | null = null;
  let bestDist = maxDist;
  for (const b of barricades) {
    if (!b.vaultable) continue;
    if (crushedIds?.has(b.id)) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dist = Math.hypot(x - cx, z - cz);
    if (dist <= bestDist) {
      bestDist = dist;
      best = b;
    }
  }
  return best;
}

export function circleHitsAabb(
  x: number,
  z: number,
  radius: number,
  box: Aabb2D,
): boolean {
  const cx = Math.max(box.minX, Math.min(x, box.maxX));
  const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz <= radius * radius;
}

export function distance2D(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x2 - x1, z2 - z1);
}

/**
 * Returns walkable ground elevation at (x, z) so characters and bicycles
 * step smoothly onto the Monument lower terrace (step1) and north stairs.
 */
export function getGroundHeight(x: number, z: number): number {
  // North ceremonial staircase ramp from z=9.1 (y=0) to z=11.1 (y=0.72)
  if (Math.abs(x) <= 3.5 && z >= 9.0 && z <= 11.2) {
    const t = Math.max(0, Math.min(1, (z - 9.0) / 2.2));
    return t * 0.72;
  }
  // Monument lower marble terrace step1 (matches BoxGeometry(15.2, 0.72, 15.2) at (0, 0.36, 16.8))
  if (x >= -7.6 && x <= 7.6 && z >= 9.2 && z <= 24.4) {
    return 0.72;
  }
  return 0;
}
