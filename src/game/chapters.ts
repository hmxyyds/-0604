import type { ChapterDef, ChapterId, EndingInfo, EndingType } from '../types.ts';

export const CHAPTERS: ChapterDef[] = [
  {
    id: 'chapter-1',
    index: 1,
    title: '第 1 关 · 贴标与潜行',
    subtitle: '清晨 · 广场苏醒',
    timeOfDay: 'morning',
    startWantedHeat: 0,
    minWantedFloor: 0,
    targetMomentum: 100,
    survivalTargetSeconds: null,
    playerSpawn: { x: -16, z: 16 },
    playerYaw: Math.PI,
    initialGuards: 4,
    initialBatonGuards: 0,
    initialApcs: 0,
    initialTanks: 0,
    summary: '清晨广场巡逻稀疏。避开岗哨视线，在北侧红墙完成两处大字报张贴，并可在纪念碑台阶演讲积累声势。',
    objectiveSummary: '张贴 2 处大字报 · 声势达到 100 · 从地下通道低调撤离',
    briefing: '靠近红墙公告栏长按 E（或屏幕互动键）张贴；蹲下混入人群或退入东西胡同可消退通缉。',
  },
  {
    id: 'chapter-2',
    index: 2,
    title: '第 2 关 · 物资与封锁',
    subtitle: '黄昏 · 雾气起升',
    timeOfDay: 'dusk',
    startWantedHeat: 1.35,
    minWantedFloor: 1,
    targetMomentum: 120,
    survivalTargetSeconds: null,
    playerSpawn: { x: -15, z: 11 },
    playerYaw: -Math.PI / 2,
    initialGuards: 3,
    initialBatonGuards: 2,
    initialApcs: 2,
    initialTanks: 0,
    summary: '黄昏起雾，装甲车已封锁长安街部分车道并施放催泪瓦斯。从东西胡同补给点搬运物资送回营地。',
    objectiveSummary: '护送 2 份物资至学生营地 · 避开瓦斯 · 撤离或迎战高通缉',
    briefing: '负重会降低移速；胡同内院可换市民外套立即降 1 星。点燃广场北口路障会瞬间 +2 星并引坦克进场。',
    spawnTearGasOnStart: true,
  },
  {
    id: 'chapter-3',
    index: 3,
    title: '第 3 关 · 长安街突围',
    subtitle: '深夜 · 熄灯封锁',
    timeOfDay: 'night',
    startWantedHeat: 4.05,
    minWantedFloor: 3,
    targetMomentum: 160,
    survivalTargetSeconds: 75,
    playerSpawn: { x: -8, z: 3 },
    playerYaw: 0,
    initialGuards: 2,
    initialBatonGuards: 3,
    initialApcs: 2,
    initialTanks: 2,
    summary: '坦克从长安街东西两端驶入并碾压路障，探照灯扫射广场。升至 5 级将触发广场熄灯，利用窄巷与地下通道撑过倒计时。',
    objectiveSummary: '在 4–5 级追击下生存 75 秒（坦克无法进入两侧胡同）',
    briefing: '留意地面震荡预警圈，Space 可翻越路障；进入地下通道与胡同窄巷是唯一的逃生呼吸口。',
    spawnTearGasOnStart: true,
  },
];

export const CHAPTER_MAP: Record<ChapterId, ChapterDef> = {
  'chapter-1': CHAPTERS[0],
  'chapter-2': CHAPTERS[1],
  'chapter-3': CHAPTERS[2],
};

export const ENDINGS: Record<EndingType, EndingInfo> = {
  peaceful_exit: {
    type: 'peaceful_exit',
    title: '和平撤离',
    subtitle: '夜色收拢之前，你沿地下通道退入胡同深处。',
    detail: '任务目标达成，你带着留下的记录与物资离开开阔广场，等待下一个黎明。',
  },
  held_out: {
    type: 'held_out',
    title: '坚持到最后',
    subtitle: '探照灯与引擎轰鸣逐渐远去，你撑过了封锁倒计时。',
    detail: '在最艰难的夜晚，狭窄的胡同、路边的市民与彼此的守望让广场的声音得以留存。',
  },
  arrested: {
    type: 'arrested',
    title: '被捕',
    subtitle: '包围圈收紧，今天的行动被迫中止。',
    detail: '进度已自动保存。调整路线，善用人群蹲伏、胡同窄巷与换衣降星再次尝试。',
  },
};

export function getNextChapterId(current: ChapterId): ChapterId | null {
  if (current === 'chapter-1') return 'chapter-2';
  if (current === 'chapter-2') return 'chapter-3';
  return null;
}
