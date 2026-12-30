import type {
  ChapterId,
  ChapterProgress,
  EndingType,
  QualityTier,
  SaveData,
} from '../types.ts';
import { getNextChapterId } from './chapters.ts';
import { SAVE_STORAGE_KEY, SAVE_VERSION } from './constants.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_CHAPTERS: ChapterId[] = ['chapter-1', 'chapter-2', 'chapter-3'];
const VALID_ENDINGS: EndingType[] = ['peaceful_exit', 'held_out', 'arrested'];
const VALID_QUALITIES: QualityTier[] = ['low', 'medium', 'high'];

export function detectDefaultQuality(): QualityTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'medium';
  }
  const coarse =
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mem = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency ?? 4;

  if (coarse && (mem <= 3 || cores <= 4)) return 'low';
  if (coarse) return 'medium';
  if (cores >= 6 && mem >= 6) return 'high';
  return 'medium';
}

function emptyProgress(): ChapterProgress {
  return {
    completed: false,
    bestMomentum: 0,
    bestSurvivalSeconds: 0,
    bestTimeSeconds: null,
  };
}

export function createDefaultSave(defaultQuality: QualityTier = 'medium'): SaveData {
  return {
    version: SAVE_VERSION,
    unlockedChapters: ['chapter-1'],
    lastChapterId: 'chapter-1',
    progress: {
      'chapter-1': emptyProgress(),
      'chapter-2': emptyProgress(),
      'chapter-3': emptyProgress(),
    },
    unlockedEndings: [],
    settings: {
      quality: defaultQuality,
      sensitivity: 1.0,
      muted: false,
      haptics: true,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
    },
  };
}

function clampSensitivity(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 1.0;
  return Math.max(0.4, Math.min(2.5, num));
}

function clampVolume(value: unknown, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(1, num));
}

function sanitizeProgress(raw: unknown): ChapterProgress {
  if (!raw || typeof raw !== 'object') return emptyProgress();
  const obj = raw as Record<string, unknown>;
  const bestMomentum =
    typeof obj.bestMomentum === 'number' && Number.isFinite(obj.bestMomentum)
      ? Math.max(0, Math.round(obj.bestMomentum))
      : 0;
  const bestSurvivalSeconds =
    typeof obj.bestSurvivalSeconds === 'number' && Number.isFinite(obj.bestSurvivalSeconds)
      ? Math.max(0, obj.bestSurvivalSeconds)
      : 0;
  const bestTimeSeconds =
    typeof obj.bestTimeSeconds === 'number' && Number.isFinite(obj.bestTimeSeconds) && obj.bestTimeSeconds > 0
      ? obj.bestTimeSeconds
      : null;
  return {
    completed: Boolean(obj.completed),
    bestMomentum,
    bestSurvivalSeconds,
    bestTimeSeconds,
  };
}

export function loadSave(
  storage: StorageLike | null = getBrowserStorage(),
  fallbackQuality: QualityTier = detectDefaultQuality(),
): SaveData {
  const fallback = createDefaultSave(fallbackQuality);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const unlocked = Array.isArray(parsed.unlockedChapters)
      ? parsed.unlockedChapters.filter((id): id is ChapterId =>
          VALID_CHAPTERS.includes(id as ChapterId),
        )
      : [];
    if (!unlocked.includes('chapter-1')) unlocked.unshift('chapter-1');
    const uniqueUnlocked = Array.from(new Set(unlocked));

    const lastChapterId = VALID_CHAPTERS.includes(parsed.lastChapterId as ChapterId)
      ? (parsed.lastChapterId as ChapterId)
      : uniqueUnlocked[0];

    const rawProg = (parsed.progress ?? {}) as Record<string, unknown>;
    const progress: Record<ChapterId, ChapterProgress> = {
      'chapter-1': sanitizeProgress(rawProg['chapter-1']),
      'chapter-2': sanitizeProgress(rawProg['chapter-2']),
      'chapter-3': sanitizeProgress(rawProg['chapter-3']),
    };

    const unlockedEndings = Array.isArray(parsed.unlockedEndings)
      ? Array.from(
          new Set(
            parsed.unlockedEndings.filter((e): e is EndingType =>
              VALID_ENDINGS.includes(e as EndingType),
            ),
          ),
        )
      : [];

    const rawSettings = (parsed.settings ?? {}) as Record<string, unknown>;
    const quality = VALID_QUALITIES.includes(rawSettings.quality as QualityTier)
      ? (rawSettings.quality as QualityTier)
      : fallbackQuality;

    return {
      version: SAVE_VERSION,
      unlockedChapters: uniqueUnlocked,
      lastChapterId,
      progress,
      unlockedEndings,
      settings: {
        quality,
        sensitivity: clampSensitivity(rawSettings.sensitivity),
        muted: Boolean(rawSettings.muted),
        haptics: rawSettings.haptics !== undefined ? Boolean(rawSettings.haptics) : true,
        sfxVolume: clampVolume(rawSettings.sfxVolume, 0.85),
        ambienceVolume: clampVolume(rawSettings.ambienceVolume, 0.65),
      },
    };
  } catch {
    return fallback;
  }
}

export function saveGame(
  data: SaveData,
  storage: StorageLike | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage: StorageLike | null = getBrowserStorage()): SaveData {
  try {
    storage?.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage denial errors in private browsing
  }
  return createDefaultSave(detectDefaultQuality());
}

export function updateSettings(
  data: SaveData,
  patch: Partial<SaveData['settings']>,
): SaveData {
  return {
    ...data,
    settings: {
      quality:
        patch.quality && VALID_QUALITIES.includes(patch.quality)
          ? patch.quality
          : data.settings.quality,
      sensitivity:
        patch.sensitivity !== undefined
          ? clampSensitivity(patch.sensitivity)
          : data.settings.sensitivity,
      muted: patch.muted !== undefined ? Boolean(patch.muted) : data.settings.muted,
      haptics: patch.haptics !== undefined ? Boolean(patch.haptics) : data.settings.haptics,
      sfxVolume:
        patch.sfxVolume !== undefined
          ? clampVolume(patch.sfxVolume, data.settings.sfxVolume)
          : data.settings.sfxVolume,
      ambienceVolume:
        patch.ambienceVolume !== undefined
          ? clampVolume(patch.ambienceVolume, data.settings.ambienceVolume)
          : data.settings.ambienceVolume,
    },
  };
}

export interface ChapterOutcomeInput {
  chapterId: ChapterId;
  ending: EndingType;
  completed: boolean;
  momentum: number;
  survivalSeconds: number;
  elapsedSeconds: number;
}

export function recordChapterOutcome(
  data: SaveData,
  outcome: ChapterOutcomeInput,
): { data: SaveData; isNewBest: boolean } {
  const prev = data.progress[outcome.chapterId];
  const roundedMomentum = Math.max(0, Math.round(outcome.momentum));
  const improvedMomentum = roundedMomentum > prev.bestMomentum;
  const improvedSurvival = outcome.survivalSeconds > prev.bestSurvivalSeconds;
  const improvedTime =
    outcome.completed &&
    outcome.elapsedSeconds > 0 &&
    (prev.bestTimeSeconds === null || outcome.elapsedSeconds < prev.bestTimeSeconds);

  const nextProgress: ChapterProgress = {
    completed: prev.completed || outcome.completed,
    bestMomentum: Math.max(prev.bestMomentum, roundedMomentum),
    bestSurvivalSeconds: Math.max(prev.bestSurvivalSeconds, outcome.survivalSeconds),
    bestTimeSeconds: improvedTime ? outcome.elapsedSeconds : prev.bestTimeSeconds,
  };

  const unlockedChapters = [...data.unlockedChapters];
  if (outcome.completed) {
    const nextChapter = getNextChapterId(outcome.chapterId);
    if (nextChapter && !unlockedChapters.includes(nextChapter)) {
      unlockedChapters.push(nextChapter);
    }
  }

  const unlockedEndings = data.unlockedEndings.includes(outcome.ending)
    ? [...data.unlockedEndings]
    : [...data.unlockedEndings, outcome.ending];

  return {
    data: {
      ...data,
      lastChapterId: outcome.chapterId,
      unlockedChapters,
      unlockedEndings,
      progress: {
        ...data.progress,
        [outcome.chapterId]: nextProgress,
      },
    },
    isNewBest: improvedMomentum || improvedSurvival || improvedTime,
  };
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}
