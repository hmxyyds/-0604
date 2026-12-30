import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  detectDefaultQuality,
  hasExistingProgress,
  hasOpenWorldProgress,
  loadSave,
  recordChapterOutcome,
  saveGame,
  updateOpenWorld,
  updateSettings,
} from '../src/game/save.ts';
import { SAVE_STORAGE_KEY, SAVE_VERSION } from '../src/game/constants.ts';

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

describe('save system', () => {
  it('returns default save when storage is empty or corrupted', () => {
    const storage = makeMemoryStorage();
    expect(detectDefaultQuality()).toBe('high');
    expect(loadSave(storage, 'high').unlockedChapters).toEqual(['chapter-1']);

    storage.setItem(SAVE_STORAGE_KEY, '{broken-json');
    const recovered = loadSave(storage, 'low');
    expect(recovered.settings.quality).toBe('low');
    expect(recovered.unlockedChapters).toEqual(['chapter-1']);
  });

  it('persists chapter completion, unlocks next chapter, and keeps best scores', () => {
    const storage = makeMemoryStorage();
    let data = createDefaultSave('medium');
    const first = recordChapterOutcome(data, {
      chapterId: 'chapter-1',
      ending: 'peaceful_exit',
      completed: true,
      momentum: 120,
      survivalSeconds: 45,
      elapsedSeconds: 58,
    });
    expect(first.isNewBest).toBe(true);
    expect(first.data.unlockedChapters).toContain('chapter-2');
    expect(first.data.unlockedEndings).toContain('peaceful_exit');
    expect(first.data.progress['chapter-1'].bestTimeSeconds).toBe(58);

    saveGame(first.data, storage);
    data = loadSave(storage, 'high');
    expect(data.settings.quality).toBe('medium');

    const worse = recordChapterOutcome(data, {
      chapterId: 'chapter-1',
      ending: 'peaceful_exit',
      completed: true,
      momentum: 90,
      survivalSeconds: 20,
      elapsedSeconds: 80,
    });
    expect(worse.isNewBest).toBe(false);
    expect(worse.data.progress['chapter-1'].bestMomentum).toBe(120);
    expect(worse.data.progress['chapter-1'].bestTimeSeconds).toBe(58);
  });

  it('updates and clamps settings safely', () => {
    const data = createDefaultSave('medium');
    const updated = updateSettings(data, { quality: 'low', sensitivity: 99, muted: true });
    expect(updated.settings.quality).toBe('low');
    expect(updated.settings.sensitivity).toBeLessThanOrEqual(2.5);
    expect(updated.settings.muted).toBe(true);
  });

  it('migrates legacy v1 saves seamlessly to v2 preserving classic progress and initializing open world', () => {
    const storage = makeMemoryStorage();
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        unlockedChapters: ['chapter-1', 'chapter-2'],
        lastChapterId: 'chapter-2',
        progress: {
          'chapter-1': { completed: true, bestMomentum: 140, bestSurvivalSeconds: 22, bestTimeSeconds: 55 },
          'chapter-2': { completed: false, bestMomentum: 60, bestSurvivalSeconds: 0, bestTimeSeconds: null },
          'chapter-3': { completed: false, bestMomentum: 0, bestSurvivalSeconds: 0, bestTimeSeconds: null },
        },
        unlockedEndings: ['peaceful_exit'],
        settings: { quality: 'high', sensitivity: 1.4, muted: false, haptics: false, sfxVolume: 0.7, ambienceVolume: 0.5 },
      }),
    );

    const migrated = loadSave(storage, 'low');
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.unlockedChapters).toEqual(['chapter-1', 'chapter-2']);
    expect(migrated.progress['chapter-1'].bestMomentum).toBe(140);
    expect(migrated.settings.quality).toBe('high');
    expect(migrated.settings.haptics).toBe(false);
    expect(migrated.settings.cameraMode).toBe('third');
    expect(migrated.settings.headBob).toBe(true);
    expect(migrated.openWorld.completedMissions).toEqual([]);
    expect(migrated.openWorld.discoveredDistricts).toEqual(['square']);
    expect(migrated.openWorld.activeTimeOfDay).toBe('morning');

    const camUpdated = updateSettings(migrated, { cameraMode: 'first', headBob: false });
    saveGame(camUpdated, storage);
    const camReloaded = loadSave(storage, 'low');
    expect(camReloaded.settings.cameraMode).toBe('first');
    expect(camReloaded.settings.headBob).toBe(false);

    const progressed = updateOpenWorld(camReloaded, {
      completedMissions: ['m1-posters'],
      discoveredDistricts: ['square', 'hutong_west'],
      activeTimeOfDay: 'dusk',
      openWorldMomentum: 85,
    });
    saveGame(progressed, storage);
    const reloaded = loadSave(storage, 'low');
    expect(reloaded.openWorld.completedMissions).toEqual(['m1-posters']);
    expect(reloaded.openWorld.discoveredDistricts).toContain('hutong_west');
    expect(reloaded.openWorld.activeTimeOfDay).toBe('dusk');
    expect(reloaded.openWorld.openWorldMomentum).toBe(85);
    expect(reloaded.settings.cameraMode).toBe('first');
    expect(reloaded.settings.headBob).toBe(false);
  });

  it('distinguishes fresh saves from returning saves for title resume flow', () => {
    const fresh = createDefaultSave('high');
    expect(hasExistingProgress(fresh)).toBe(false);
    expect(hasOpenWorldProgress(fresh)).toBe(false);

    const owProg = updateOpenWorld(fresh, { discoveredDistricts: ['square', 'hutong_west'] });
    expect(hasOpenWorldProgress(owProg)).toBe(true);
    expect(hasExistingProgress(owProg)).toBe(true);

    const chProg = recordChapterOutcome(fresh, {
      chapterId: 'chapter-1',
      ending: 'peaceful_exit',
      completed: true,
      momentum: 105,
      survivalSeconds: 20,
      elapsedSeconds: 45,
    }).data;
    expect(hasOpenWorldProgress(chProg)).toBe(false);
    expect(hasExistingProgress(chProg)).toBe(true);
  });
});
