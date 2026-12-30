import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/game/chapters.ts';
import { BIKE_CONSTANTS, INITIAL_BARRICADES, STATIC_COLLIDERS } from '../src/game/constants.ts';
import {
  findNearestVaultableBarricade,
  getGroundHeight,
  hasLineOfSight,
  isInHutong,
  resolveCircleCollisions,
} from '../src/game/physics.ts';

describe('physics and tank exclusion', () => {
  it('blocks tanks from entering narrow west and east hutong zones while letting students pass', () => {
    const all = [...STATIC_COLLIDERS, ...INITIAL_BARRICADES];
    const studentPos = resolveCircleCollisions(-48, 4.0, 0.45, all, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(studentPos.x).toBeLessThan(-40);
    expect(isInHutong(studentPos.x, studentPos.z)).toBe(true);

    const tankAttempt = resolveCircleCollisions(-42, 4.0, 2.35, all, {
      isTank: true,
      allowVaultBypass: false,
    });
    expect(tankAttempt.x).toBeGreaterThanOrEqual(-36.5 + 2.35 - 0.05);
  });

  it('pushes characters out of solid monument and city walls', () => {
    const pushed = resolveCircleCollisions(0, 15, 0.5, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    const insideMonument = pushed.x > -4.2 && pushed.x < 4.2 && pushed.z > 12.6 && pushed.z < 21.0;
    expect(insideMonument).toBe(false);
  });

  it('detects line of sight blocked by hutong walls and monument core', () => {
    expect(hasLineOfSight(0, 2, 0, 26, STATIC_COLLIDERS)).toBe(false);
    expect(hasLineOfSight(-10, -22, 10, -22, STATIC_COLLIDERS)).toBe(true);
    expect(hasLineOfSight(-54, 4, -30, 4, STATIC_COLLIDERS)).toBe(true);
    expect(hasLineOfSight(-62, 0, -45, -2, STATIC_COLLIDERS)).toBe(false);
  });

  it('finds nearby vaultable barricade for Space vaulting', () => {
    const found = findNearestVaultableBarricade(0, -13.6, 2.0, INITIAL_BARRICADES);
    expect(found?.id).toBe('bar-5');

    const none = findNearestVaultableBarricade(0, 0, 2.0, INITIAL_BARRICADES);
    expect(none).toBeNull();
  });

  it('places all chapter bicycle spawns outside solid obstacles', () => {
    const all = [...STATIC_COLLIDERS, ...INITIAL_BARRICADES];
    for (const ch of CHAPTERS) {
      expect(ch.bicycleSpawns.length).toBeGreaterThan(0);
      for (const pt of ch.bicycleSpawns) {
        const resolved = resolveCircleCollisions(pt.x, pt.z, BIKE_CONSTANTS.radius, all, {
          isTank: false,
          allowVaultBypass: false,
        });
        expect(Math.hypot(resolved.x - pt.x, resolved.z - pt.z)).toBeLessThan(0.05);
      }
      const sp = resolveCircleCollisions(ch.playerSpawn.x, ch.playerSpawn.z, 0.45, all, {
        isTank: false,
        allowVaultBypass: false,
      });
      expect(Math.hypot(sp.x - ch.playerSpawn.x, sp.z - ch.playerSpawn.z)).toBeLessThan(0.05);
    }
  });

  it('blocks railing, benches, and underpass side/back walls while allowing north underpass entry', () => {
    // North gate marble balustrade at z=-32.9
    const railPush = resolveCircleCollisions(0, -32.9, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(Math.abs(railPush.z - -32.9)).toBeGreaterThan(0.35);

    // West bench at (-29, 14)
    const benchPush = resolveCircleCollisions(-29, 14, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(Math.hypot(benchPush.x - -29, benchPush.z - 14)).toBeGreaterThan(0.45);

    // Underpass U-wall: open from north mouth (-31, 31.2), blocked from side (-32.5, 33) and back (-31, 35.4)
    const enterNorth = resolveCircleCollisions(-31, 31.2, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(Math.hypot(enterNorth.x - -31, enterNorth.z - 31.2)).toBeLessThan(0.05);

    const sideHit = resolveCircleCollisions(-32.55, 33, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(Math.abs(sideHit.x - -32.55)).toBeGreaterThan(0.1);

    const backHitIn = resolveCircleCollisions(-31, 35.4, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(backHitIn.z).toBeLessThanOrEqual(34.8);

    const backHitOut = resolveCircleCollisions(-31, 35.9, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(backHitOut.z).toBeGreaterThanOrEqual(36.1);
  });

  it('computes smooth ground elevation for Monument steps and blocks step2 core', () => {
    expect(getGroundHeight(0, 5)).toBe(0);
    expect(getGroundHeight(0, 10.1)).toBeGreaterThan(0.3);
    expect(getGroundHeight(0, 10.1)).toBeLessThan(0.45);
    expect(getGroundHeight(6.5, 16.0)).toBe(0.72);
    const corePush = resolveCircleCollisions(0, 11.5, 0.45, STATIC_COLLIDERS, {
      isTank: false,
      allowVaultBypass: false,
    });
    expect(corePush.z).toBeLessThanOrEqual(10.6);
  });
});
