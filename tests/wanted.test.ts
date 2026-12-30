import { describe, expect, it } from 'vitest';
import {
  applyWantedDelta,
  createWantedState,
  heatToWantedLevel,
  stepWanted,
} from '../src/game/wanted.ts';

describe('wanted system', () => {
  it('maps continuous heat values cleanly to 0..5 star levels', () => {
    expect(heatToWantedLevel(0)).toBe(0);
    expect(heatToWantedLevel(0.99)).toBe(0);
    expect(heatToWantedLevel(1.0)).toBe(1);
    expect(heatToWantedLevel(3.6)).toBe(3);
    expect(heatToWantedLevel(5.8)).toBe(5);
    expect(heatToWantedLevel(-2)).toBe(0);
  });

  it('raises heat when spotted and clamps at 5', () => {
    let state = createWantedState(3.8, 0);
    state = stepWanted(state, 5, {
      spotted: true,
      doingTask: true,
      inCrowdCrouched: false,
      inUnderpass: false,
      inHutong: false,
      disguiseActive: false,
    });
    expect(state.heat).toBe(5);
    expect(state.level).toBe(5);
  });

  it('decays fastest inside underpass and respects minWantedFloor', () => {
    const start = createWantedState(2.5, 1);
    const openAir = stepWanted(start, 4, {
      spotted: false,
      doingTask: false,
      inCrowdCrouched: false,
      inUnderpass: false,
      inHutong: false,
      disguiseActive: false,
    });
    const underpass = stepWanted(start, 4, {
      spotted: false,
      doingTask: false,
      inCrowdCrouched: false,
      inUnderpass: true,
      inHutong: false,
      disguiseActive: false,
    });
    expect(underpass.heat).toBeLessThan(openAir.heat);

    const floored = stepWanted(start, 20, {
      spotted: false,
      doingTask: false,
      inCrowdCrouched: false,
      inUnderpass: true,
      inHutong: false,
      disguiseActive: false,
    });
    expect(floored.heat).toBe(1);
    expect(floored.level).toBe(1);
  });

  it('applies jacket swap (-1 star) and radical barricade burn (+2 stars)', () => {
    let state = createWantedState(2.2, 0);
    state = applyWantedDelta(state, -1.05);
    expect(state.level).toBe(1);

    state = applyWantedDelta(state, 2.05);
    expect(state.level).toBe(3);
    expect(state.heat).toBeGreaterThanOrEqual(3.2);
  });
});
