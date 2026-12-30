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
          step: `引导 ${ctx.postersDone + 1}/3`,
          text: '跟随脚下金色箭头前往北侧红墙公告栏，靠近后长按 E / 互动键张贴大字报；注意避开岗哨视线。',
        },
        waypoint: mkWp(pendingPoster.def.x, pendingPoster.def.z, pendingPoster.def.label),
      };
    }
    if (ctx.momentum < ctx.chapter.targetMomentum) {
      return {
        tutorialHint: {
          step: '引导 2/3',
          text: '大字报已贴完！前往广场中央纪念碑北侧台阶，长按 E 读稿演讲攒满声势值（达到 100）。',
        },
        waypoint: mkWp(speech.x, speech.z, '纪念碑演讲台'),
      };
    }
    return {
      tutorialHint: {
        step: '引导 3/3',
        text: '目标全部达成！跟随箭头退往西南角地下通道，长按 E 低调撤离即可通关并解锁下一关。',
      },
      waypoint: mkWp(westExit.x, westExit.z, '西侧地下通道撤离口'),
    };
  }

  if (ctx.chapter.id === 'chapter-2') {
    if (ctx.carryingSupply) {
      return {
        tutorialHint: {
          step: '护送中',
          text: ctx.mountedBike
            ? '物资已装在自行车后座！高速穿行避开瓦斯与警棍兵，送回西南角学生营地。'
            : '正背负补给（移速降低）。小地图青色点为自行车，骑车可高速运送并减伤！',
        },
        waypoint: mkWp(campDrop.x, campDrop.z, '学生营地物资站'),
      };
    }
    const nextSupply = ctx.interactStates.find((s) => s.def.kind === 'supply_pickup' && !s.completed);
    if (nextSupply) {
      return {
        tutorialHint: {
          step: `引导 ${ctx.suppliesDelivered + 1}/3`,
          text: ctx.mountedBike
            ? '正在骑行！直奔胡同补给点装上物资，路上按 E 可随时下车混入人群或换衣降星。'
            : '出生点旁停着一辆自行车（小地图青色点），靠近按 E 上车即可高速躲避警棍兵与瓦斯！',
        },
        waypoint: mkWp(nextSupply.def.x, nextSupply.def.z, nextSupply.def.label),
      };
    }
    return {
      tutorialHint: {
        step: '引导 3/3',
        text: '2 份物资已全部送达！前往西侧地下通道低调撤离即可通关（亦可挑战点燃北口路障引坦克）。',
      },
      waypoint: mkWp(westExit.x, westExit.z, '西侧地下通道撤离口'),
    };
  }

  if (ctx.wantedLevel >= 4) {
    const target =
      ctx.playerX <= 0
        ? { x: westExit.x, z: westExit.z, label: '西侧地下通道（躲避坦克）' }
        : { x: eastExit.x, z: eastExit.z, label: '东侧地下通道（躲避坦克）' };
    return {
      tutorialHint: {
        step: '生存引导',
        text: '坦克无法进入两侧胡同窄巷！可骑附近自行车冲入胡同或地下通道，撑过倒计时即可通关。',
      },
      waypoint: mkWp(target.x, target.z, target.label),
    };
  }
  return {
    tutorialHint: {
      step: '生存引导',
      text: '保持隐蔽或绕行胡同周旋，倒计时归零即可达成「坚持到最后」结局。',
    },
    waypoint: mkWp(westExit.x, westExit.z, '地下通道安全区'),
  };
}
