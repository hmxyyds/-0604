import type { Aabb2D, DistrictDef, DistrictId, InteractableDef, Vec2 } from '../types.ts';
import { STATIC_COLLIDERS } from './constants.ts';

/** Seamless 300m x 220m open world bounds centered on Chang'an Ave & Square */
export const OPEN_WORLD_BOUNDS = {
  minX: -148,
  maxX: 148,
  minZ: -44,
  maxZ: 152,
} as const;

export const OPEN_WORLD_ROAD = {
  minZ: -31,
  maxZ: -13,
  centerZ: -22,
  westEntryX: -140,
  eastEntryX: 140,
} as const;

export const DISTRICTS: DistrictDef[] = [
  {
    id: 'square',
    name: '中心广场与长安街',
    subtitle: '开阔大道 · 坦克巡防主轴',
    minX: -50,
    maxX: 50,
    minZ: -44,
    maxZ: 52,
    tintHex: 0x9c968b,
  },
  {
    id: 'stations',
    name: '东西公交枢纽',
    subtitle: '长安街两端 · 车辆停靠与联络站',
    minX: -150,
    maxX: 150,
    minZ: -44,
    maxZ: -12,
    tintHex: 0x45494f,
  },
  {
    id: 'hutong_west',
    name: '西胡同安全屋片区',
    subtitle: '灰砖窄巷 · 坦克禁入 / 可存档休整',
    minX: -150,
    maxX: -50,
    minZ: -12,
    maxZ: 112,
    tintHex: 0x5c665b,
  },
  {
    id: 'hospital_east',
    name: '东街医院与急救站',
    subtitle: '补给与治疗点 · 救护车停靠区',
    minX: 50,
    maxX: 150,
    minZ: -12,
    maxZ: 112,
    tintHex: 0x6f7b7f,
  },
  {
    id: 'print_south',
    name: '南城印刷坊与茶馆',
    subtitle: '绕过纪念堂两侧 · 传单与接头核心',
    minX: -74,
    maxX: 74,
    minZ: 52,
    maxZ: 154,
    tintHex: 0x7a6856,
  },
];

export const OPEN_WORLD_STATIC_EXTRA: Aabb2D[] = [
  // Extended North Red City Wall wings reaching outer bus hubs
  { id: 'ow-wall-far-w', minX: -152, maxX: -76, minZ: -44, maxZ: -36.5, height: 9, blocksSight: true, kind: 'city_wall' },
  { id: 'ow-wall-far-e', minX: 76, maxX: 152, minZ: -44, maxZ: -36.5, height: 9, blocksSight: true, kind: 'city_wall' },

  // West & East Bus Hub terminal buildings (clear of z=-31..-13 Chang'an Ave)
  { id: 'ow-west-station', minX: -130, maxX: -98, minZ: -36.5, maxZ: -32.2, height: 6.8, blocksSight: true, kind: 'hutong' },
  { id: 'ow-east-station', minX: 98, maxX: 130, minZ: -36.5, maxZ: -32.2, height: 6.8, blocksSight: true, kind: 'hutong' },

  // West Hutong Safehouse Quarter (6-10m navigable alleys for bikes/vans, blocked to tanks)
  { id: 'ow-wh-1', minX: -102, maxX: -82, minZ: 0, maxZ: 16, height: 6.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-wh-2', minX: -134, maxX: -112, minZ: 0, maxZ: 18, height: 5.8, blocksSight: true, kind: 'hutong' },
  { id: 'ow-wh-3', minX: -102, maxX: -82, minZ: 28, maxZ: 46, height: 6.4, blocksSight: true, kind: 'hutong' },
  { id: 'ow-wh-4', minX: -134, maxX: -112, minZ: 32, maxZ: 50, height: 6.0, blocksSight: true, kind: 'hutong' },
  { id: 'ow-wh-5', minX: -102, maxX: -82, minZ: 62, maxZ: 82, height: 6.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-wh-6', minX: -134, maxX: -112, minZ: 64, maxZ: 84, height: 5.6, blocksSight: true, kind: 'hutong' },

  // East Street Hospital & Supply Quarter
  { id: 'ow-eh-clinic', minX: 94, maxX: 122, minZ: 6, maxZ: 24, height: 9.2, blocksSight: true, kind: 'memorial_hall' },
  { id: 'ow-eh-wing', minX: 130, maxX: 144, minZ: 6, maxZ: 28, height: 7.4, blocksSight: true, kind: 'hutong' },
  { id: 'ow-eh-1', minX: 84, maxX: 102, minZ: 42, maxZ: 60, height: 6.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-eh-2', minX: 116, maxX: 136, minZ: 44, maxZ: 64, height: 6.6, blocksSight: true, kind: 'hutong' },
  { id: 'ow-eh-3', minX: 84, maxX: 104, minZ: 74, maxZ: 92, height: 5.8, blocksSight: true, kind: 'hutong' },
  { id: 'ow-eh-4', minX: 116, maxX: 136, minZ: 76, maxZ: 94, height: 6.2, blocksSight: true, kind: 'hutong' },

  // South Print Shop & Tea House District (accessible via flanks of Memorial Hall at |x| = 26.5..36.5)
  { id: 'ow-ps-print', minX: -56, maxX: -32, minZ: 74, maxZ: 94, height: 7.5, blocksSight: true, kind: 'hutong' },
  { id: 'ow-ps-teahouse', minX: 32, maxX: 56, minZ: 74, maxZ: 94, height: 7.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-ps-apt-w', minX: -58, maxX: -32, minZ: 112, maxZ: 134, height: 10.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-ps-apt-e', minX: 32, maxX: 58, minZ: 112, maxZ: 134, height: 10.2, blocksSight: true, kind: 'hutong' },
  { id: 'ow-ps-gate', minX: -18, maxX: 18, minZ: 140, maxZ: 148, height: 11.5, blocksSight: true, kind: 'city_wall' },

  // Outer tank-exclusion barriers keeping heavy armor strictly on Chang'an Ave & Square
  { id: 'ow-tank-west', minX: -152, maxX: -74, minZ: -12, maxZ: 154, height: 4, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },
  { id: 'ow-tank-east', minX: 74, maxX: 152, minZ: -12, maxZ: 154, height: 4, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },
  { id: 'ow-tank-south', minX: -74, maxX: 74, minZ: 54, maxZ: 154, height: 4, blocksSight: false, tankOnly: true, kind: 'tank_blocker' },
];

export const OPEN_WORLD_COLLIDERS: Aabb2D[] = [
  ...STATIC_COLLIDERS,
  ...OPEN_WORLD_STATIC_EXTRA,
];

export const OPEN_WORLD_HUTONG_REGIONS = [
  { minX: -148, maxX: -37.5, minZ: -11.5, maxZ: 112 },
  { minX: 37.5, maxX: 148, minZ: -11.5, maxZ: 112 },
  { minX: -74, maxX: 74, minZ: 56, maxZ: 148 },
] as const;

export const OPEN_WORLD_SAFEHOUSES: InteractableDef[] = [
  {
    id: 'safehouse-west',
    label: '西胡同四合院安全屋',
    actionLabel: '休整·存档·降星·换时段',
    kind: 'safehouse',
    x: -107,
    z: 56,
    radius: 4.0,
    holdSeconds: 1.0,
    oneTime: false,
  },
  {
    id: 'safehouse-east',
    label: '东街后巷安全屋',
    actionLabel: '休整·存档·降星·换时段',
    kind: 'safehouse',
    x: 109,
    z: 69,
    radius: 4.0,
    holdSeconds: 1.0,
    oneTime: false,
  },
  {
    id: 'clinic-east',
    label: '东街社区急救站',
    actionLabel: '包扎治疗（生命回满）',
    kind: 'clinic',
    x: 108,
    z: 30,
    radius: 4.0,
    holdSeconds: 1.1,
    oneTime: false,
  },
];

export const OPEN_WORLD_BICYCLE_SPAWNS: Vec2[] = [
  { x: -12.5, z: 14.5 },
  { x: -100, z: 54 },
  { x: 102, z: 32 },
  { x: -18, z: 68 },
  { x: 24, z: 72 },
  { x: -94, z: -26 },
];

export const OPEN_WORLD_VAN_SPAWNS: Vec2[] = [
  { x: -124, z: -26 },
  { x: 96, z: 34 },
  { x: 16, z: 92 },
];

export interface SceneryPlacement {
  model: 'ambulance' | 'sedan' | 'bus' | 'truck';
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export const OPEN_WORLD_SCENERY_VEHICLES: SceneryPlacement[] = [
  { model: 'ambulance', x: 120, z: 31, yaw: Math.PI / 2, scale: 1.0 },
  { model: 'bus', x: -116, z: -29, yaw: Math.PI / 2, scale: 1.0 },
  { model: 'truck', x: 118, z: -29, yaw: -Math.PI / 2, scale: 1.0 },
  { model: 'sedan', x: -76, z: 22, yaw: 0, scale: 1.0 },
  { model: 'sedan', x: 26, z: 104, yaw: Math.PI, scale: 1.0 },
  { model: 'sedan', x: -26, z: 102, yaw: 0, scale: 1.0 },
];

export const OPEN_WORLD_GUARD_ROUTES: Array<Array<Vec2>> = [
  [
    { x: -120, z: -18 },
    { x: -80, z: -18 },
    { x: -80, z: -26 },
    { x: -120, z: -26 },
  ],
  [
    { x: 80, z: -18 },
    { x: 120, z: -18 },
    { x: 120, z: -26 },
    { x: 80, z: -26 },
  ],
  [
    { x: -18, z: 62 },
    { x: 18, z: 62 },
    { x: 18, z: 122 },
    { x: -18, z: 122 },
  ],
  [
    { x: -74, z: 22 },
    { x: -108, z: 22 },
    { x: -108, z: 4 },
    { x: -74, z: 4 },
  ],
  [
    { x: 74, z: 34 },
    { x: 108, z: 34 },
    { x: 108, z: 68 },
    { x: 74, z: 68 },
  ],
];

export const OPEN_WORLD_CROWD_SPOTS: Array<{ x: number; z: number; count: number }> = [
  { x: -108, z: 62, count: 2 },
  { x: 108, z: 38, count: 2 },
  { x: -14, z: 86, count: 2 },
  { x: 16, z: 86, count: 2 },
  { x: -106, z: -16, count: 2 },
  { x: 106, z: -16, count: 2 },
];

export function getDistrictAt(x: number, z: number): DistrictDef {
  if (z < -12 && Math.abs(x) >= 50) return DISTRICTS[1]; // stations
  if (z >= 52 && Math.abs(x) <= 74) return DISTRICTS[4]; // print_south
  if (x < -50 && z >= -12) return DISTRICTS[2]; // hutong_west
  if (x > 50 && z >= -12) return DISTRICTS[3]; // hospital_east
  return DISTRICTS[0]; // square
}

export function getDistrictById(id: DistrictId): DistrictDef {
  return DISTRICTS.find((d) => d.id === id) ?? DISTRICTS[0];
}
