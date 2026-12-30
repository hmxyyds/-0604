import type { MissionDef } from '../types.ts';

export const OPEN_WORLD_MISSIONS: MissionDef[] = [
  {
    id: 'm1-posters',
    title: '主线 1 · 红墙传声',
    category: 'main',
    districtId: 'square',
    timeOfDay: 'morning',
    startWantedHeat: 0,
    rewardMomentum: 60,
    summary: '在中心广场北侧红墙两处公告栏张贴传单，建立初步联络网。',
    steps: [
      { label: '红墙西侧公告栏', kind: 'poster', x: -29, z: -34.2, radius: 3.6, holdSeconds: 2.0 },
      { label: '红墙东侧公告栏', kind: 'poster', x: 29, z: -34.2, radius: 3.6, holdSeconds: 2.0 },
    ],
  },
  {
    id: 'm2-printshop',
    title: '主线 2 · 南城油印',
    category: 'main',
    districtId: 'print_south',
    timeOfDay: 'morning',
    startWantedHeat: 0.4,
    rewardMomentum: 80,
    summary: '绕过纪念堂两侧前往南城印刷坊取出油印底稿，运回西胡同安全屋。',
    steps: [
      { label: '南城油印作坊取稿', kind: 'pickup', x: -26, z: 84, radius: 3.8, holdSeconds: 1.5 },
      { label: '送回西胡同安全屋', kind: 'drop', x: -107, z: 56, radius: 4.4, holdSeconds: 1.2 },
    ],
  },
  {
    id: 'm3-supplies',
    title: '主线 3 · 东街急救',
    category: 'main',
    districtId: 'hospital_east',
    timeOfDay: 'dusk',
    startWantedHeat: 1.1,
    rewardMomentum: 95,
    summary: '黄昏雾起，前往东街医院领取急救药品箱，可用厢车或自行车运回学生营地。',
    steps: [
      { label: '医院急救药品箱', kind: 'pickup', x: 104, z: 30, radius: 3.8, holdSeconds: 1.4 },
      { label: '送抵中心广场营地', kind: 'drop', x: -16.8, z: 12.2, radius: 4.4, holdSeconds: 1.2 },
    ],
  },
  {
    id: 'm4-stations',
    title: '主线 4 · 枢纽接应',
    category: 'main',
    districtId: 'stations',
    timeOfDay: 'dusk',
    startWantedHeat: 2.0,
    rewardMomentum: 110,
    summary: '长安街东西公交站接头，注意避开封路装甲车与巡逻警棍兵。',
    steps: [
      { label: '西郊公交站接头点', kind: 'beacon', x: -106, z: -24, radius: 4.2, holdSeconds: 1.5 },
      { label: '东郊公交站接头点', kind: 'beacon', x: 106, z: -24, radius: 4.2, holdSeconds: 1.5 },
    ],
  },
  {
    id: 'm5-convoy',
    title: '主线 5 · 暮色护送',
    category: 'main',
    districtId: 'print_south',
    timeOfDay: 'dusk',
    startWantedHeat: 2.8,
    rewardMomentum: 130,
    summary: '携带关键胶卷穿过长安街封锁，送往南门茶馆联络人处。',
    steps: [
      { label: '东街后巷取胶卷', kind: 'pickup', x: 109, z: 69, radius: 4.0, holdSeconds: 1.4 },
      { label: '南门茶馆交付点', kind: 'drop', x: 26, z: 84, radius: 4.2, holdSeconds: 1.4 },
    ],
  },
  {
    id: 'm6-nightwatch',
    title: '主线 6 · 黎明前夜',
    category: 'main',
    districtId: 'square',
    timeOfDay: 'night',
    startWantedHeat: 4.05,
    rewardMomentum: 180,
    summary: '深夜全面封锁，坦克驶入长安街。利用窄巷、车辆与地下通道坚持 75 秒。',
    survivalSeconds: 75,
    steps: [
      { label: '抵达南门牌坊集合点', kind: 'beacon', x: 0, z: 132, radius: 5.0, holdSeconds: 1.2 },
    ],
  },
  // Repeatable side quests
  {
    id: 'sq-deliver',
    title: '支线 · 胡同快件',
    category: 'side',
    districtId: 'hutong_west',
    timeOfDay: 'morning',
    startWantedHeat: 0,
    rewardMomentum: 35,
    summary: '骑自行车或开厢车快速将西胡同家书送至南门茶馆。',
    steps: [
      { label: '西胡同口取信', kind: 'pickup', x: -74, z: 22, radius: 3.8, holdSeconds: 1.1 },
      { label: '南门茶馆投递', kind: 'drop', x: 26, z: 84, radius: 4.2, holdSeconds: 1.1 },
    ],
  },
  {
    id: 'sq-speech',
    title: '支线 · 街头演说',
    category: 'side',
    districtId: 'square',
    timeOfDay: 'morning',
    startWantedHeat: 0,
    rewardMomentum: 28,
    summary: '在纪念碑北侧台阶或南门广场号召市民，提升开放世界声势。',
    steps: [
      { label: '南门广场宣讲点', kind: 'beacon', x: 0, z: 88, radius: 4.4, holdSeconds: 2.2 },
    ],
  },
];

export const MAIN_MISSION_IDS = OPEN_WORLD_MISSIONS.filter((m) => m.category === 'main').map((m) => m.id);
