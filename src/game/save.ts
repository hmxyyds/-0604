import type {
  ChapterId,
  ChapterProgress,
  DistrictId,
  EndingType,
  OpenWorldSave,
  QualityTier,
  SaveData,
  TimeOfDay,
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
const VALID_TIMES: TimeOfDay[] = ['morning', 'dusk', 'night'];
const VALID_DISTRICTS: DistrictId[] = [
  'square',
  'hutong_west',
  'hospital_east',
  'print_south',
  'stations',
];

export function defaultOpenWorldSave(): OpenWorldSave {
  return {
    completedMissions: [],
    sideQuestsDone: 0,
    discoveredDistricts: ['square'],
    activeTimeOfDay: 'morning',
    safehousePos: { x: -107, z: 56 },
    openWorldMomentum: 0,
    bestWantedEvaded: 0,
  };
}

function sanitizeOpenWorld(raw: unknown): OpenWorldSave {
  const def = defaultOpenWorldSave();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const completedMissions = Array.isArray(obj.completedMissions)
    ? Array.from(new Set(obj.completedMissions.filter((id): id is string => typeof id === 'string')))
    : [];
  const discoveredDistricts = Array.isArray(obj.discoveredDistricts)
    ? Array.from(
        new Set(
          obj.discoveredDistricts.filter((d): d is DistrictId =>
            VALID_DISTRICTS.includes(d as DistrictId),
          ),
        ),
      )
    : ['square' as DistrictId];
  if (!discoveredDistricts.includes('square')) discoveredDistricts.unshift('square');
  const activeTimeOfDay = VALID_TIMES.includes(obj.activeTimeOfDay as TimeOfDay)
    ? (obj.activeTimeOfDay as TimeOfDay)
    : 'morning';
  const rawPos = obj.safehousePos as Record<string, unknown> | undefined;
  const sx =
    rawPos && typeof rawPos.x === 'number' && Number.isFinite(rawPos.x)
      ? Math.max(-145, Math.min(145, rawPos.x))
      : def.safehousePos.x;
  const sz =
    rawPos && typeof rawPos.z === 'number' && Number.isFinite(rawPos.z)
      ? Math.max(-40, Math.min(148, rawPos.z))
      : def.safehousePos.z;
  return {
    completedMissions,
    sideQuestsDone:
      typeof obj.sideQuestsDone === 'number' && Number.isFinite(obj.sideQuestsDone)
        ? Math.max(0, Math.floor(obj.sideQuestsDone))
        : 0,
    discoveredDistricts,
    activeTimeOfDay,
    safehousePos: { x: sx, z: sz },
    openWorldMomentum:
      typeof obj.openWorldMomentum === 'number' && Number.isFinite(obj.openWorldMomentum)
        ? Math.max(0, Math.round(obj.openWorldMomentum))
        : 0,
    bestWantedEvaded:
      typeof obj.bestWantedEvaded === 'number' && Number.isFinite(obj.bestWantedEvaded)
        ? Math.max(0, Math.floor(obj.bestWantedEvaded))
        : 0,
  };
}

export function detectDefaultQuality(): QualityTier {
  // Always default to maximum cinematic quality; runtime software/slow-GPU guards handle safety automatically.
  return 'high';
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
    openWorld: defaultOpenWorldSave(),
    settings: {
      quality: defaultQuality,
      sensitivity: 1.0,
      muted: false,
      haptics: true,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
      headBob: true,
      cameraMode: 'first',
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

    // Seamless v1 -> v2 migration: parsed.openWorld is missing on v1 saves and safely defaults
    const openWorld = sanitizeOpenWorld(parsed.openWorld);

    return {
      version: SAVE_VERSION,
      unlockedChapters: uniqueUnlocked,
      lastChapterId,
      progress,
      unlockedEndings,
      openWorld,
      settings: {
        quality,
        sensitivity: clampSensitivity(rawSettings.sensitivity),
        muted: Boolean(rawSettings.muted),
        haptics: rawSettings.haptics !== undefined ? Boolean(rawSettings.haptics) : true,
        sfxVolume: clampVolume(rawSettings.sfxVolume, 0.85),
        ambienceVolume: clampVolume(rawSettings.ambienceVolume, 0.65),
        cameraMode: rawSettings.cameraMode === 'first' ? 'first' : 'third',
        headBob: rawSettings.headBob !== undefined ? Boolean(rawSettings.headBob) : true,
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
      cameraMode:
        patch.cameraMode === 'first' || patch.cameraMode === 'third'
          ? patch.cameraMode
          : data.settings.cameraMode,
      headBob: patch.headBob !== undefined ? Boolean(patch.headBob) : data.settings.headBob,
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

export function updateOpenWorld(
  data: SaveData,
  patch: Partial<OpenWorldSave>,
): SaveData {
  return {
    ...data,
    openWorld: sanitizeOpenWorld({
      ...data.openWorld,
      ...patch,
    }),
  };
}

export function hasOpenWorldProgress(data: SaveData): boolean {
  const ow = data.openWorld;
  return (
    ow.completedMissions.length > 0 ||
    ow.sideQuestsDone > 0 ||
    ow.openWorldMomentum > 0 ||
    ow.discoveredDistricts.length > 1
  );
}

export function hasExistingProgress(data: SaveData): boolean {
  if (hasOpenWorldProgress(data)) return true;
  if (data.unlockedEndings.length > 0) return true;
  if (data.unlockedChapters.length > 1) return true;
  return VALID_CHAPTERS.some((id) => {
    const p = data.progress[id];
    return p.completed || p.bestMomentum > 0 || p.bestTimeSeconds !== null;
  });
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
