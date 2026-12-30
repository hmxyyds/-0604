import type { Aabb2D, InteractableDef, SafeZone } from '../types.ts';

export const SAVE_STORAGE_KEY = 'changan_escape_save_v1';
export const SAVE_VERSION = 2;

export const WORLD_BOUNDS = {
  minX: -74,
  maxX: 74,
  minZ: -38,
  maxZ: 50,
} as const;

export const ROAD_BOUNDS = {
  minZ: -31,
  maxZ: -13,
  centerZ: -22,
  westEntryX: -68,
  eastEntryX: 68,
} as const;

export const PLAYER_CONSTANTS = {
  radius: 0.45,
  walkSpeed: 5.4,
  sprintSpeed: 8.8,
  crouchSpeed: 3.1,
  carryMultiplier: 0.72,
  tearGasMultiplier: 0.56,
  maxHp: 100,
  maxStamina: 100,
  staminaDrainPerSec: 26,
  staminaRegenPerSec: 18,
  vaultDuration: 0.48,
  vaultDistance: 2.35,
  jacketCooldownSeconds: 18,
  disguiseDurationSeconds: 10,
} as const;

export const BIKE_CONSTANTS = {
  radius: 0.56,
  mountRadius: 2.6,
  cruiseSpeed: 9.8,
  sprintSpeed: 13.4,
  carryMultiplier: 0.88,
  tearGasMultiplier: 0.74,
  staminaDrainPerSec: 15,
  damageReduction: 0.55,
  wheelRadius: 0.34,
} as const;

export const VAN_CONSTANTS = {
  radius: 1.05,
  mountRadius: 3.2,
  cruiseSpeed: 10.6,
  sprintSpeed: 14.8,
  carryMultiplier: 1.0,
  tearGasMultiplier: 0.88,
  staminaDrainPerSec: 10,
  damageReduction: 0.35,
  wheelRadius: 0.42,
} as const;

export const ENEMY_CONSTANTS = {
  guardRadius: 0.5,
  guardPatrolSpeed: 2.4,
  guardAlertSpeed: 4.1,
  batonChaseSpeed: 5.5,
  guardSightRange: 20,
  guardSightCos: Math.cos((58 * Math.PI) / 180),
  apcRadius: 2.0,
  apcSpeed: 5.8,
  tankRadius: 2.35,
  tankSpeed: 6.9,
  tankTurnRate: 1.55,
  tankSightRange: 30,
  tankBlastCooldown: 4.8,
  tankBlastWarnDuration: 1.45,
  tankBlastRadius: 4.4,
  tankBlastDamage: 24,
  batonHitCooldown: 1.25,
  batonDamage: 12,
  gasRadius: 6.4,
  gasDamagePerSec: 3.0,
} as const;

export const WANTED_CONSTANTS = {
  minHeat: 0,
  maxHeat: 5,
  /** Seconds unseen outside hiding before decaying 1 heat point */
  normalDecayPerSec: 0.09,
  /** Faster decay inside hutong / crowd blend */
  crowdDecayPerSec: 0.24,
  /** Fastest decay inside underpass */
  underpassDecayPerSec: 0.42,
  /** Heat gain rate per second when visibly doing a poster/speech task */
  spottedTaskGainPerSec: 0.34,
  /** Mild gain when merely spotted while trespassing near patrols */
  spottedIdleGainPerSec: 0.14,
  burnBarricadeHeatDelta: 2.05,
  jacketSwapHeatDelta: -1.05,
  speechMomentumPerSec: 12,
  speechHeatPerSec: 0.19,
} as const;

export const TREE_COORDS: Array<[number, number]> = [
  [-64, -34.2], [-54, -34.2], [-44, -34.2],
  [44, -34.2], [54, -34.2], [64, -34.2],
  [-34, 42], [-28, 42], [28, 42], [34, 42],
];

export const LAMP_POSITIONS: Array<[number, number]> = (() => {
  const arr: Array<[number, number]> = [];
  for (let x = -60; x <= 60; x += 20) {
    arr.push([x, -32.2], [x, -12.2]);
  }
  for (const z of [2, 18, 34]) {
    arr.push([-34.8, z], [34.8, z]);
  }
  return arr;
})();

function makeUnderpassWalls(idPrefix: string, ux: number, uz: number): Aabb2D[] {
  // Matches subway_entrance.glb: width 3.48 (x +-1.74), depth 5.31 (z +-2.6), open north entrance (-Z)
  return [
    { id: `${idPrefix}-l`, minX: ux - 1.78, maxX: ux - 1.32, minZ: uz - 2.6, maxZ: uz + 2.6, height: 2.9, blocksSight: true, kind: 'underpass_wall' },
    { id: `${idPrefix}-r`, minX: ux + 1.32, maxX: ux + 1.78, minZ: uz - 2.6, maxZ: uz + 2.6, height: 2.9, blocksSight: true, kind: 'underpass_wall' },
    { id: `${idPrefix}-b`, minX: ux - 1.78, maxX: ux + 1.78, minZ: uz + 2.22, maxZ: uz + 2.68, height: 2.9, blocksSight: true, kind: 'underpass_wall' },
  ];
}

/** Static solid colliders in the district (meters, XZ plane) — matched strictly to visual geometry */
export const STATIC_COLLIDERS: Aabb2D[] = [
  // North Red City Wall (west & east wings + central gatehouse)
  { id: 'wall-west', minX: -76, maxX: -22, minZ: -44, maxZ: -36.5, height: 9, blocksSight: true, kind: 'city_wall' },
  { id: 'wall-east', minX: 22, maxX: 76, minZ: -44, maxZ: -36.5, height: 9, blocksSight: true, kind: 'city_wall' },
  { id: 'gatehouse', minX: -22, maxX: 22, minZ: -46, maxZ: -36.0, height: 15, blocksSight: true, kind: 'gatehouse' },

  // North gatehouse white marble balustrade railing & Huabiao columns
  { id: 'gate-railing', minX: -18, maxX: 18, minZ: -33.15, maxZ: -32.65, height: 0.95, blocksSight: false, kind: 'railing' },
  { id: 'huabiao-west', minX: -14.3, maxX: -12.7, minZ: -33.3, maxZ: -31.7, height: 7.6, blocksSight: true, kind: 'prop' },
  { id: 'huabiao-east', minX: 12.7, maxX: 14.3, minZ: -33.3, maxZ: -31.7, height: 7.6, blocksSight: true, kind: 'prop' },

  // Poster walls flush against north red wall (-36.5 + 0.28 half-depth = -36.22)
  { id: 'poster-wall-west', minX: -32.2, maxX: -25.8, minZ: -36.5, maxZ: -35.9, height: 2.8, blocksSight: false, kind: 'prop' },
  { id: 'poster-wall-east', minX: 25.8, maxX: 32.2, minZ: -36.5, maxZ: -35.9, height: 2.8, blocksSight: false, kind: 'prop' },

  // Central flagpole marble base (0, -8.5)
  { id: 'flagpole-base', minX: -0.9, maxX: 0.9, minZ: -9.4, maxZ: -7.6, height: 18.5, blocksSight: false, kind: 'prop' },

  // South Memorial Hall plinth & colonnade outer bounds (matches 53x14 plinth centered at z=48.2)
  { id: 'memorial-hall', minX: -26.5, maxX: 26.5, minZ: 41.2, maxZ: 55.2, height: 11, blocksSight: true, kind: 'memorial_hall' },

  // Central Monument upper terrace step2 (11.6x11.6 at z=16.8); lower step1 & north stairs remain walkable via getGroundHeight()
  { id: 'monument-core', minX: -5.8, maxX: 5.8, minZ: 11.0, maxZ: 22.6, height: 22, blocksSight: true, kind: 'monument' },
  // Prevent heavy tanks from clipping through the raised 0.72m step1 terrace
  { id: 'monument-step1-tank', minX: -7.6, maxX: 7.6, minZ: 9.2, maxZ: 24.4, height: 0.72, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },

  // Student camp tents (matches tent.glb 3.11x5.3 scaled 0.85 = 2.64x4.5m, ry=0)
  { id: 'tent-a', minX: -22.85, maxX: -20.15, minZ: 9.65, maxZ: 14.15, height: 2.2, blocksSight: false, kind: 'camp_tent' },
  { id: 'tent-b', minX: -20.45, maxX: -17.75, minZ: 14.65, maxZ: 19.15, height: 2.2, blocksSight: false, kind: 'camp_tent' },

  // Plaza benches (bench.glb 1.81x0.66m rotated +-PI/2 -> 0.66x1.81m)
  { id: 'bench-nw', minX: -29.36, maxX: -28.64, minZ: 13.08, maxZ: 14.92, height: 0.86, blocksSight: false, kind: 'prop' },
  { id: 'bench-sw', minX: -29.36, maxX: -28.64, minZ: 21.08, maxZ: 22.92, height: 0.86, blocksSight: false, kind: 'prop' },
  { id: 'bench-ne', minX: 28.64, maxX: 29.36, minZ: 13.08, maxZ: 14.92, height: 0.86, blocksSight: false, kind: 'prop' },
  { id: 'bench-se', minX: 28.64, maxX: 29.36, minZ: 21.08, maxZ: 22.92, height: 0.86, blocksSight: false, kind: 'prop' },

  // Trash bins (trash_bin.glb 0.55x0.34m)
  { id: 'trash-nw', minX: -34.3, maxX: -33.7, minZ: -11.22, maxZ: -10.78, height: 0.78, blocksSight: false, kind: 'prop' },
  { id: 'trash-ne', minX: 33.7, maxX: 34.3, minZ: -11.22, maxZ: -10.78, height: 0.78, blocksSight: false, kind: 'prop' },
  { id: 'trash-sw', minX: -24.3, maxX: -23.7, minZ: 31.78, maxZ: 32.22, height: 0.78, blocksSight: false, kind: 'prop' },
  { id: 'trash-se', minX: 23.7, maxX: 24.3, minZ: 31.78, maxZ: 32.22, height: 0.78, blocksSight: false, kind: 'prop' },

  // Parked staging vehicles on far avenue curb (clear of z=-22 tank lane)
  { id: 'parked-bus', minX: -63.0, maxX: -53.0, minZ: -30.8, maxZ: -27.6, height: 3.1, blocksSight: true, kind: 'prop' },
  { id: 'parked-truck', minX: 54.75, maxX: 61.25, minZ: -30.65, maxZ: -27.75, height: 3.03, blocksSight: true, kind: 'prop' },

  // Underpass U-shaped walls (enterable from open north mouth at -Z)
  ...makeUnderpassWalls('underpass-w', -31, 33),
  ...makeUnderpassWalls('underpass-e', 31, 33),

  // Street lamp poles & tree trunks
  ...LAMP_POSITIONS.map(([x, z], i): Aabb2D => ({
    id: `lamp-${i}`, minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3, height: 7.5, blocksSight: false, kind: 'prop',
  })),
  ...TREE_COORDS.map(([x, z], i): Aabb2D => ({
    id: `tree-${i}`, minX: x - 0.42, maxX: x + 0.42, minZ: z - 0.42, maxZ: z + 0.42, height: 6.0, blocksSight: false, kind: 'prop',
  })),

  // West Hutong courtyard blocks (corridors are 3.0–3.8m wide, tanks excluded by tank_blocker zones)
  { id: 'wh-1', minX: -70, maxX: -56, minZ: -9, maxZ: 2, height: 6.0, blocksSight: true, kind: 'hutong' },
  { id: 'wh-2', minX: -52.5, maxX: -39, minZ: -9, maxZ: 2, height: 5.5, blocksSight: true, kind: 'hutong' },
  { id: 'wh-3', minX: -70, maxX: -58, minZ: 6, maxZ: 17, height: 6.2, blocksSight: true, kind: 'hutong' },
  { id: 'wh-4', minX: -52.5, maxX: -39, minZ: 6, maxZ: 14, height: 5.2, blocksSight: true, kind: 'hutong' },
  { id: 'wh-5', minX: -70, maxX: -56, minZ: 22, maxZ: 34, height: 5.8, blocksSight: true, kind: 'hutong' },
  { id: 'wh-6', minX: -51.5, maxX: -39, minZ: 25, maxZ: 38, height: 6.4, blocksSight: true, kind: 'hutong' },

  // East Hutong courtyard blocks (mirrors west network with alternate twists)
  { id: 'eh-1', minX: 39, maxX: 52.5, minZ: -9, maxZ: 2, height: 5.6, blocksSight: true, kind: 'hutong' },
  { id: 'eh-2', minX: 56, maxX: 70, minZ: -9, maxZ: 2, height: 6.2, blocksSight: true, kind: 'hutong' },
  { id: 'eh-3', minX: 39, maxX: 52.5, minZ: 6, maxZ: 14, height: 5.4, blocksSight: true, kind: 'hutong' },
  { id: 'eh-4', minX: 58, maxX: 70, minZ: 6, maxZ: 17, height: 6.0, blocksSight: true, kind: 'hutong' },
  { id: 'eh-5', minX: 39, maxX: 51.5, minZ: 25, maxZ: 38, height: 6.1, blocksSight: true, kind: 'hutong' },
  { id: 'eh-6', minX: 56, maxX: 70, minZ: 22, maxZ: 34, height: 5.7, blocksSight: true, kind: 'hutong' },

  // Explicit tank-exclusion zones keeping heavy armor strictly out of narrow hutongs
  { id: 'tank-block-west', minX: -75, maxX: -36.5, minZ: -12.0, maxZ: 48, height: 4, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },
  { id: 'tank-block-east', minX: 36.5, maxX: 75, minZ: -12.0, maxZ: 48, height: 4, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },
];

/** Vaultable / crushable roadblocks placed along Chang'an Ave & Square apron */
export const INITIAL_BARRICADES: Aabb2D[] = [
  { id: 'bar-1', minX: -12, maxX: -6, minZ: -15.6, maxZ: -14.6, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-2', minX: 6, maxX: 12, minZ: -15.6, maxZ: -14.6, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-3', minX: -28, maxX: -22, minZ: -23.0, maxZ: -22.0, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-4', minX: 22, maxX: 28, minZ: -23.0, maxZ: -22.0, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-5', minX: -3, maxX: 3, minZ: -12.8, maxZ: -11.8, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-6', minX: -33, maxX: -32, minZ: -2, maxZ: 4, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
  { id: 'bar-7', minX: 32, maxX: 33, minZ: -2, maxZ: 4, height: 1.15, blocksSight: false, vaultable: true, crushable: true, kind: 'barricade' },
];

export const SAFE_ZONES: SafeZone[] = [
  { id: 'underpass-west', label: '西侧地下通道', x: -31, z: 32.0, radius: 3.4, kind: 'underpass' },
  { id: 'underpass-east', label: '东侧地下通道', x: 31, z: 32.0, radius: 3.4, kind: 'underpass' },
  { id: 'crowd-nw', label: '北侧市民人群', x: -13, z: -4, radius: 4.6, kind: 'crowd' },
  { id: 'crowd-ne', label: '东侧市民人群', x: 14, z: 0, radius: 4.6, kind: 'crowd' },
  { id: 'crowd-sw', label: '西南人群聚集点', x: -10, z: 30, radius: 4.6, kind: 'crowd' },
  { id: 'crowd-se', label: '东南人群聚集点', x: 13, z: 28, radius: 4.6, kind: 'crowd' },
  { id: 'student-camp', label: '广场学生营地', x: -17, z: 12, radius: 5.2, kind: 'camp' },
];

export const HUTONG_REGIONS = [
  { minX: -74, maxX: -37.5, minZ: -11.5, maxZ: 44 },
  { minX: 37.5, maxX: 74, minZ: -11.5, maxZ: 44 },
] as const;

export const INTERACTABLES: InteractableDef[] = [
  // Chapter 1: Posters & Speech
  {
    id: 'poster-west',
    label: '红墙西侧公告栏',
    actionLabel: '长按张贴大字报',
    kind: 'poster',
    x: -29,
    z: -34.2,
    radius: 3.4,
    holdSeconds: 2.6,
    chapterIds: ['chapter-1'],
    oneTime: true,
  },
  {
    id: 'poster-east',
    label: '红墙东侧公告栏',
    actionLabel: '长按张贴大字报',
    kind: 'poster',
    x: 29,
    z: -34.2,
    radius: 3.4,
    holdSeconds: 2.6,
    chapterIds: ['chapter-1'],
    oneTime: true,
  },
  {
    id: 'monument-speech',
    label: '纪念碑北侧台阶',
    actionLabel: '站立读稿演讲',
    kind: 'speech',
    x: 0,
    z: 9.2,
    radius: 3.6,
    holdSeconds: 3.2,
    chapterIds: ['chapter-1', 'chapter-2', 'chapter-3'],
    oneTime: false,
  },
  // Chapter 2: Supply escort
  {
    id: 'supply-west',
    label: '西胡同市民补给点',
    actionLabel: '搬运水与食物',
    kind: 'supply_pickup',
    x: -54.5,
    z: 19.5,
    radius: 3.2,
    holdSeconds: 1.4,
    chapterIds: ['chapter-2'],
    oneTime: true,
  },
  {
    id: 'supply-east',
    label: '东胡同市民补给点',
    actionLabel: '搬运水与食物',
    kind: 'supply_pickup',
    x: 54.5,
    z: 19.5,
    radius: 3.2,
    holdSeconds: 1.4,
    chapterIds: ['chapter-2'],
    oneTime: true,
  },
  {
    id: 'camp-dropoff',
    label: '学生营地物资站',
    actionLabel: '交付补给物资',
    kind: 'supply_drop',
    x: -16.8,
    z: 12.2,
    radius: 4.0,
    holdSeconds: 1.1,
    chapterIds: ['chapter-2'],
    oneTime: false,
  },
  // Jacket swap (Available in all chapters — equivalent to Pay'n'Spray -1 star)
  {
    id: 'jacket-west',
    label: '西胡同换衣点（市民外套）',
    actionLabel: '更换外套降星',
    kind: 'jacket_swap',
    x: -54.5,
    z: 4.0,
    radius: 3.2,
    holdSeconds: 1.0,
    oneTime: false,
  },
  {
    id: 'jacket-east',
    label: '东胡同换衣点（市民外套）',
    actionLabel: '更换外套降星',
    kind: 'jacket_swap',
    x: 54.5,
    z: 4.0,
    radius: 3.2,
    holdSeconds: 1.0,
    oneTime: false,
  },
  // Radical action: Burn barricade (optional high-risk escalation in Chapter 2 & 3)
  {
    id: 'burn-bar-5',
    label: '广场北口路障（高危激进）',
    actionLabel: '点燃路障 (+2 通缉)',
    kind: 'burn_barricade',
    x: 0,
    z: -10.5,
    radius: 3.0,
    holdSeconds: 1.6,
    chapterIds: ['chapter-2', 'chapter-3'],
    oneTime: true,
  },
  // Safe extraction exit for peaceful ending once objectives are done
  {
    id: 'exit-underpass',
    label: '西侧地下通道撤离口',
    actionLabel: '低调撤离',
    kind: 'exit_gate',
    x: -31,
    z: 32.0,
    radius: 3.4,
    holdSeconds: 1.2,
    chapterIds: ['chapter-1', 'chapter-2'],
    oneTime: false,
  },
];

export const GUARD_PATROL_ROUTES: Array<Array<{ x: number; z: number }>> = [
  [
    { x: -26, z: -27 },
    { x: -8, z: -27 },
    { x: -8, z: -30.5 },
    { x: -26, z: -30.5 },
  ],
  [
    { x: 26, z: -27 },
    { x: 8, z: -27 },
    { x: 8, z: -30.5 },
    { x: 26, z: -30.5 },
  ],
  [
    { x: -24, z: -8 },
    { x: -4, z: -8 },
    { x: -4, z: 4 },
    { x: -24, z: 4 },
  ],
  [
    { x: 24, z: -8 },
    { x: 6, z: -8 },
    { x: 6, z: 6 },
    { x: 24, z: 6 },
  ],
  [
    { x: -16, z: 26 },
    { x: 18, z: 26 },
    { x: 18, z: 36 },
    { x: -16, z: 36 },
  ],
];

export const TANK_PATROL_WAYPOINTS: Array<{ x: number; z: number }> = [
  { x: -58, z: -22 },
  { x: -24, z: -22 },
  { x: 0, z: -22 },
  { x: 24, z: -22 },
  { x: 58, z: -22 },
  { x: 18, z: -4 },
  { x: 20, z: 22 },
  { x: -18, z: 22 },
  { x: -20, z: -4 },
];

export const APC_STOP_POINTS: Array<{ x: number; z: number }> = [
  { x: -18, z: -18 },
  { x: 18, z: -18 },
  { x: 0, z: -24 },
];
