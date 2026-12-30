export type QualityTier = 'low' | 'medium' | 'high';

export type CameraMode = 'third' | 'first';

export type TimeOfDay = 'morning' | 'dusk' | 'night';

export type ChapterId = 'chapter-1' | 'chapter-2' | 'chapter-3';

export type EndingType = 'peaceful_exit' | 'held_out' | 'arrested';

export type GameMode = 'title' | 'prologue' | 'playing' | 'paused' | 'ended';

export type WantedLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Aabb2D {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  blocksSight: boolean;
  /** True for low barricades the player can Space-vault and tanks can crush */
  vaultable?: boolean;
  /** True for non-permanent roadblocks tanks can crush through */
  crushable?: boolean;
  /** True for hutong/alley walls or tight corridors tanks must stay out of */
  tankOnly?: boolean;
  kind:
    | 'city_wall'
    | 'gatehouse'
    | 'memorial_hall'
    | 'monument'
    | 'hutong'
    | 'barricade'
    | 'camp_tent'
    | 'railing'
    | 'underpass_wall'
    | 'prop'
    | 'tank_blocker'
    | 'boundary';
}

export type GameEntryMode = 'classic' | 'open_world';

export type VehicleKind = 'bicycle' | 'van';

export type DistrictId =
  | 'square'
  | 'hutong_west'
  | 'hospital_east'
  | 'print_south'
  | 'stations';

export interface DistrictDef {
  id: DistrictId;
  name: string;
  subtitle: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  tintHex: number;
}

export interface SafeZone {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  kind: 'underpass' | 'crowd' | 'camp';
}

export interface InteractableDef {
  id: string;
  label: string;
  actionLabel: string;
  kind:
    | 'poster'
    | 'speech'
    | 'supply_pickup'
    | 'supply_drop'
    | 'jacket_swap'
    | 'burn_barricade'
    | 'exit_gate'
    | 'safehouse'
    | 'clinic'
    | 'mission_pickup'
    | 'mission_drop'
    | 'mission_beacon';
  x: number;
  z: number;
  radius: number;
  holdSeconds: number;
  chapterIds?: ChapterId[];
  oneTime?: boolean;
  missionId?: string;
}

export interface MissionStepDef {
  label: string;
  kind: 'poster' | 'pickup' | 'drop' | 'beacon' | 'survive';
  x: number;
  z: number;
  radius: number;
  holdSeconds: number;
}

export interface MissionDef {
  id: string;
  title: string;
  category: 'main' | 'side';
  districtId: DistrictId;
  timeOfDay: TimeOfDay;
  startWantedHeat: number;
  rewardMomentum: number;
  summary: string;
  steps: MissionStepDef[];
  survivalSeconds?: number;
}

export interface OpenWorldSave {
  completedMissions: string[];
  sideQuestsDone: number;
  discoveredDistricts: DistrictId[];
  activeTimeOfDay: TimeOfDay;
  safehousePos: Vec2;
  openWorldMomentum: number;
  bestWantedEvaded: number;
}

export interface ChapterProgress {
  completed: boolean;
  bestMomentum: number;
  bestSurvivalSeconds: number;
  bestTimeSeconds: number | null;
}

export interface SaveData {
  version: number;
  unlockedChapters: ChapterId[];
  lastChapterId: ChapterId;
  progress: Record<ChapterId, ChapterProgress>;
  unlockedEndings: EndingType[];
  openWorld: OpenWorldSave;
  settings: {
    quality: QualityTier;
    sensitivity: number;
    muted: boolean;
    haptics: boolean;
    sfxVolume: number;
    ambienceVolume: number;
    cameraMode: CameraMode;
    headBob: boolean;
  };
}

export interface ObjectiveStatus {
  id: string;
  label: string;
  done: boolean;
  progressText?: string;
}

export interface ChapterDef {
  id: ChapterId;
  index: number;
  title: string;
  subtitle: string;
  timeOfDay: TimeOfDay;
  startWantedHeat: number;
  minWantedFloor: WantedLevel;
  targetMomentum: number;
  survivalTargetSeconds: number | null;
  playerSpawn: Vec2;
  playerYaw: number;
  initialGuards: number;
  initialBatonGuards: number;
  initialApcs: number;
  initialTanks: number;
  bicycleSpawns: Vec2[];
  summary: string;
  objectiveSummary: string;
  briefing: string;
  spawnTearGasOnStart?: boolean;
}

export interface EndingInfo {
  type: EndingType;
  title: string;
  subtitle: string;
  detail: string;
}

export interface HudPrompt {
  id: string;
  label: string;
  actionLabel: string;
  kind: InteractableDef['kind'] | 'bicycle' | 'van';
  progress: number;
  isRadical: boolean;
  cooldownLeft: number;
}

export interface MinimapEntity {
  x: number;
  z: number;
  kind:
    | 'player'
    | 'guard'
    | 'baton'
    | 'apc'
    | 'tank'
    | 'bicycle'
    | 'van'
    | 'objective'
    | 'underpass'
    | 'jacket'
    | 'safehouse'
    | 'clinic'
    | 'crowd'
    | 'gas'
    | 'camp';
  yaw?: number;
  alerted?: boolean;
}

export interface HudSnapshot {
  mode: GameMode;
  entryMode: GameEntryMode;
  chapter: ChapterDef;
  districtName: string;
  activeMissionTitle: string | null;
  completedMissionCount: number;
  totalMainMissions: number;
  timeOfDay: TimeOfDay;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  wantedLevel: WantedLevel;
  wantedHeat: number;
  wantedSpotted: boolean;
  wantedCooldownRatio: number;
  momentum: number;
  targetMomentum: number;
  elapsedSeconds: number;
  survivalRemaining: number | null;
  isCrouching: boolean;
  isRidingBike: boolean;
  vehicleKind: VehicleKind | null;
  isHiddenInCrowd: boolean;
  isInUnderpass: boolean;
  isCarryingSupply: boolean;
  isInTearGas: boolean;
  isBlackout: boolean;
  hitFlash: number;
  gasIntensity: number;
  statusBanner: string | null;
  objectives: ObjectiveStatus[];
  tutorialHint: { step: string; text: string } | null;
  waypoint: { x: number; z: number; label: string; distance: number } | null;
  prompt: HudPrompt | null;
  minimap: MinimapEntity[];
  ending: {
    info: EndingInfo;
    momentum: number;
    elapsedSeconds: number;
    maxWanted: WantedLevel;
    tankEvadeSeconds: number;
    isNewBest: boolean;
  } | null;
  fpsEstimate: number;
  disguiseActive: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  cameraYaw: number;
  headBob: boolean;
  threatArcs: ThreatArc[];
  assetProgress: { loaded: number; total: number; failed?: number };
  cinemaProgress: { loaded: number; total: number; ready: boolean; failed?: number };
}

export interface ThreatArc {
  angleRad: number; // 0 = ahead, +PI/2 = right, -PI/2 = left, +/-PI = behind
  intensity: number; // 0..1
  kind: 'tank' | 'guard' | 'objective';
}

export interface WorldInteractableState {
  def: InteractableDef;
  completed: boolean;
  cooldown: number;
}
