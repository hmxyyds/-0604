import { describe, expect, it } from 'vitest';
import {
  createDefaultSave,
  loadSave,
  recordChapterOutcome,
  saveGame,
  updateSettings,
} from '../src/game/save.ts';
import { SAVE_STORAGE_KEY } from '../src/game/constants.ts';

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
});
