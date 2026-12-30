import './style.css';
import { GameEngine } from './game/engine.ts';
import { HudController } from './ui/hud.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('缺少游戏画布或 UI 容器节点');
}

let hud: HudController | null = null;
const engine = new GameEngine(canvas, (snapshot, save) => {
  hud?.render(snapshot, save);
});
hud = new HudController(uiRoot, engine);

// Render initial title state immediately
window.addEventListener('beforeunload', () => {
  hud?.dispose();
  engine.dispose();
});
