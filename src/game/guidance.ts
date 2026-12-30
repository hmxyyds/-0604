import type { ChapterDef, ObjectiveStatus, WantedLevel, WorldInteractableState } from '../types.ts';
import { INTERACTABLES, SAFE_ZONES } from './constants.ts';
import { distance2D } from './physics.ts';

export interface GuidanceContext {
  chapter: ChapterDef;
  playerX: number;
  playerZ: number;
  postersDone: number;
  suppliesDelivered: number;
  carryingSupply: boolean;
  mountedBike: boolean;
  barricadeBurned: boolean;
  bar5Crushed: boolean;
  momentum: number;
  wantedLevel: WantedLevel;
  survivalRemaining: number | null;
  interactStates: WorldInteractableState[];
}

function getZonePos(id: string, fallbackX: number, fallbackZ: number): { x: number; z: number } {
  const z = SAFE_ZONES.find((s) => s.id === id);
  return z ? { x: z.x, z: z.z } : { x: fallbackX, z: fallbackZ };
}

function getInteractPos(id: string, fallbackX: number, fallbackZ: number): { x: number; z: number } {
  const i = INTERACTABLES.find((s) => s.id === id);
  return i ? { x: i.x, z: i.z } : { x: fallbackX, z: fallbackZ };
}

export function buildChapterObjectives(ctx: GuidanceContext): ObjectiveStatus[] {
  if (ctx.chapter.id === 'chapter-1') {
    return [
      {
        id: 'obj-poster',
        label: '在北侧红墙张贴大字报',
        done: ctx.postersDone >= 2,
        progressText: `${ctx.postersDone}/2`,
      },
      {
        id: 'obj-momentum',
        label: '积累声势值（可去纪念碑演讲）',
        done: ctx.momentum >= ctx.chapter.targetMomentum,
        progressText: `${Math.round(ctx.momentum)}/${ctx.chapter.targetMomentum}`,
      },
      {
        id: 'obj-exit',
        label: '前往西侧地下通道低调撤离',
        done: false,
      },
    ];
  }
  if (ctx.chapter.id === 'chapter-2') {
    return [
      {
        id: 'obj-supply',
        label: '护送胡同补给物资至学生营地',
        done: ctx.suppliesDelivered >= 2,
        progressText: `${ctx.suppliesDelivered}/2`,
      },
      {
        id: 'obj-radical',
        label: '（可选）点燃广场北口路障',
        done: ctx.barricadeBurned,
        progressText: ctx.barricadeBurned ? '已点燃' : ctx.bar5Crushed ? '已被碾毁' : '高危 +2★',
      },
      {
        id: 'obj-exit',
        label: '物资送达后前往西侧地下通道撤离',
        done: false,
      },
    ];
  }
  return [
    {
      id: 'obj-survive',
      label: '坚持至封锁倒计时结束',
      done: ctx.survivalRemaining === 0,
      progressText: ctx.survivalRemaining === 0 ? '已完成' : '进行中',
    },
    {
      id: 'obj-momentum',
      label: '尽可能保留或提升声势值',
      done: ctx.momentum >= ctx.chapter.targetMomentum,
      progressText: `${Math.round(ctx.momentum)}/${ctx.chapter.targetMomentum}`,
    },
  ];
}

export function computeChapterGuidance(ctx: GuidanceContext): {
  tutorialHint: { step: string; text: string } | null;
  waypoint: { x: number; z: number; label: string; distance: number } | null;
} {
  const mkWp = (x: number, z: number, label: string) => ({
    x,
    z,
    label,
    distance: Math.max(0, Math.round(distance2D(ctx.playerX, ctx.playerZ, x, z))),
  });

  const westExit = getZonePos('underpass-west', -31, 32.0);
  const eastExit = getZonePos('underpass-east', 31, 32.0);
  const speech = getInteractPos('monument-speech', 0, 9.2);
  const campDrop = getInteractPos('camp-dropoff', -16.8, 12.2);

  if (ctx.chapter.id === 'chapter-1') {
    const pendingPoster = ctx.interactStates.find((s) => s.def.kind === 'poster' && !s.completed);
    if (pendingPoster) {
      return {
        tutorialHint: {
          step: `${ctx.postersDone + 1}/3`,
          text: '前往红墙公告栏，长按互动',
        },
        waypoint: mkWp(pendingPoster.def.x, pendingPoster.def.z, '公告栏'),
      };
    }
    if (ctx.momentum < ctx.chapter.targetMomentum) {
      return {
        tutorialHint: {
          step: '2/3',
          text: '前往中央台阶，长按互动积攒声势',
        },
        waypoint: mkWp(speech.x, speech.z, '中央台阶'),
      };
    }
    return {
      tutorialHint: {
        step: '3/3',
        text: '前往西南地下通道撤离',
      },
      waypoint: mkWp(westExit.x, westExit.z, '地下通道'),
    };
  }

  if (ctx.chapter.id === 'chapter-2') {
    if (ctx.carryingSupply) {
      return {
        tutorialHint: {
          step: '护送中',
          text: ctx.mountedBike ? '骑车将物资送回营地' : '背负物资送回营地（可骑车）',
        },
        waypoint: mkWp(campDrop.x, campDrop.z, '营地'),
      };
    }
    const nextSupply = ctx.interactStates.find((s) => s.def.kind === 'supply_pickup' && !s.completed);
    if (nextSupply) {
      return {
        tutorialHint: {
          step: `${ctx.suppliesDelivered + 1}/3`,
          text: ctx.mountedBike ? '骑行前往补给点' : '可先骑附近自行车前往补给点',
        },
        waypoint: mkWp(nextSupply.def.x, nextSupply.def.z, '补给点'),
      };
    }
    return {
      tutorialHint: {
        step: '3/3',
        text: '物资齐备，前往西南通道撤离',
      },
      waypoint: mkWp(westExit.x, westExit.z, '地下通道'),
    };
  }

  if (ctx.wantedLevel >= 4) {
    const target =
      ctx.playerX <= 0
        ? { x: westExit.x, z: westExit.z, label: '西通道' }
        : { x: eastExit.x, z: eastExit.z, label: '东通道' };
    return {
      tutorialHint: {
        step: '突围',
        text: '躲入两侧窄巷或地下通道',
      },
      waypoint: mkWp(target.x, target.z, target.label),
    };
  }
  return {
    tutorialHint: {
      step: '突围',
      text: '隐蔽周旋至倒计时结束',
    },
    waypoint: mkWp(westExit.x, westExit.z, '地下通道'),
  };
}
