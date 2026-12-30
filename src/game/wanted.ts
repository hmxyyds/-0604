import type { WantedLevel } from '../types.ts';
import { WANTED_CONSTANTS } from './constants.ts';

export interface WantedState {
  heat: number;
  level: WantedLevel;
  minFloor: WantedLevel;
  maxReached: WantedLevel;
  /** Seconds since last seen by any enemy */
  unseenSeconds: number;
  /** Current cooldown ratio 0..1 while cooling down */
  cooldownRatio: number;
  spotted: boolean;
}

export interface WantedStepContext {
  spotted: boolean;
  doingTask: boolean;
  inCrowdCrouched: boolean;
  inUnderpass: boolean;
  inHutong: boolean;
  disguiseActive: boolean;
}

export function heatToWantedLevel(heat: number): WantedLevel {
  const clamped = Math.max(WANTED_CONSTANTS.minHeat, Math.min(WANTED_CONSTANTS.maxHeat, heat));
  return Math.floor(clamped) as WantedLevel;
}

export function createWantedState(startHeat: number, minFloor: WantedLevel): WantedState {
  const heat = Math.max(minFloor, Math.min(WANTED_CONSTANTS.maxHeat, startHeat));
  const level = heatToWantedLevel(heat);
  return {
    heat,
    level,
    minFloor,
    maxReached: level,
    unseenSeconds: 0,
    cooldownRatio: 0,
    spotted: false,
  };
}

export function applyWantedDelta(state: WantedState, delta: number): WantedState {
  const heat = Math.max(state.minFloor, Math.min(WANTED_CONSTANTS.maxHeat, state.heat + delta));
  const level = heatToWantedLevel(heat);
  return {
    ...state,
    heat,
    level,
    maxReached: Math.max(state.maxReached, level) as WantedLevel,
    unseenSeconds: delta > 0 ? 0 : state.unseenSeconds,
  };
}

export function stepWanted(
  state: WantedState,
  dt: number,
  ctx: WantedStepContext,
): WantedState {
  const safeDt = Math.max(0, dt);
  let heat = state.heat;
  let unseenSeconds = state.unseenSeconds;
  let cooldownRatio = 0;

  if (ctx.spotted) {
    unseenSeconds = 0;
    const rate = ctx.doingTask
      ? WANTED_CONSTANTS.spottedTaskGainPerSec
      : WANTED_CONSTANTS.spottedIdleGainPerSec;
    const disguiseMul = ctx.disguiseActive ? 0.45 : 1.0;
    heat += rate * disguiseMul * safeDt;
  } else {
    unseenSeconds += safeDt;
    if (heat > state.minFloor) {
      let decay: number = WANTED_CONSTANTS.normalDecayPerSec;
      if (ctx.inUnderpass) {
        decay = WANTED_CONSTANTS.underpassDecayPerSec;
      } else if (ctx.inCrowdCrouched || ctx.inHutong) {
        decay = WANTED_CONSTANTS.crowdDecayPerSec;
      }
      if (ctx.disguiseActive) {
        decay *= 1.35;
      }
      const nextHeat = Math.max(state.minFloor, heat - decay * safeDt);
      cooldownRatio = Math.min(1, unseenSeconds / 6.0);
      heat = nextHeat;
    }
  }

  heat = Math.max(state.minFloor, Math.min(WANTED_CONSTANTS.maxHeat, heat));
  const level = heatToWantedLevel(heat);

  return {
    heat,
    level,
    minFloor: state.minFloor,
    maxReached: Math.max(state.maxReached, level) as WantedLevel,
    unseenSeconds,
    cooldownRatio: ctx.spotted ? 0 : cooldownRatio,
    spotted: ctx.spotted,
  };
}
