import { getNextChapterId } from '../game/chapters.ts';
import {
  ROAD_BOUNDS,
  STATIC_COLLIDERS,
  WORLD_BOUNDS,
} from '../game/constants.ts';
import { OPEN_WORLD_BOUNDS, OPEN_WORLD_COLLIDERS } from '../game/districts.ts';
import type { GameEngine } from '../game/engine.ts';
import { hasExistingProgress } from '../game/save.ts';
import type {
  HudSnapshot,
  MinimapEntity,
  SaveData,
} from '../types.ts';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export class HudController {
  private root: HTMLElement;
  private engine: GameEngine;
  private portraitDismissed = false;
  private lastMode: HudSnapshot['mode'] | null = null;
  private lastSaveSignature = '';
  private lastPortraitShown = false;

  // User-dismissible HUD state (keeps mobile view clean and unobstructed)
  private tutorialDismissed = false;
  private dismissedBannerText = '';
  private dismissedWaypointLabel = '';
  private countdownDismissed = false;
  private pillsDismissed = false;
  private minimapHidden = false;
  private objectivesOpen = false;
  private creditsOpen = false;

  // Cached DOM references
  private titleMuteBtn: HTMLButtonElement | null = null;
  private prologueFill: HTMLDivElement | null = null;
  private prologueStatus: HTMLDivElement | null = null;
  private prologueEnterBtn: HTMLButtonElement | null = null;
  private prologueSkipBtn: HTMLButtonElement | null = null;

  private fxHit: HTMLDivElement | null = null;
  private fxGas: HTMLDivElement | null = null;
  private hpFill: HTMLDivElement | null = null;
  private hpVal: HTMLSpanElement | null = null;
  private staminaFill: HTMLDivElement | null = null;
  private staminaVal: HTMLSpanElement | null = null;
  private momFill: HTMLDivElement | null = null;
  private momVal: HTMLSpanElement | null = null;
  private statusPillsWrap: HTMLDivElement | null = null;
  private statusPills: HTMLDivElement | null = null;
  private objToggleBtn: HTMLButtonElement | null = null;
  private objPanel: HTMLDivElement | null = null;
  private objList: HTMLDivElement | null = null;
  private countdownEl: HTMLButtonElement | null = null;
  private countdownTextEl: HTMLSpanElement | null = null;
  private bannerEl: HTMLButtonElement | null = null;
  private bannerTextEl: HTMLSpanElement | null = null;
  private waypointChip: HTMLButtonElement | null = null;
  private waypointTextEl: HTMLSpanElement | null = null;
  private starEls: HTMLSpanElement[] = [];
  private minimapWrap: HTMLDivElement | null = null;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapRestoreBtn: HTMLButtonElement | null = null;
  private interactWrap: HTMLButtonElement | null = null;
  private interactTitle: HTMLDivElement | null = null;
  private interactAction: HTMLDivElement | null = null;
  private interactBar: HTMLDivElement | null = null;
  private crouchBtn: HTMLButtonElement | null = null;
  private touchInteractBtn: HTMLButtonElement | null = null;
  private tutorialCard: HTMLDivElement | null = null;
  private tutorialStepEl: HTMLSpanElement | null = null;
  private tutorialTextEl: HTMLDivElement | null = null;
  private quickMuteBtn: HTMLButtonElement | null = null;
  private threatSvg: SVGSVGElement | null = null;
  private minimapBg: HTMLCanvasElement | null = null;
  private owMinimapBg: HTMLCanvasElement | null = null;

  // Dirty-check caches
  private lastPillsHtml = '';
  private lastObjHtml = '';
  private lastInteractBtnText = '';
  private lastWaypointText = '';
  private lastWaypointLabel = '';
  private lastTutorialKey = '';
  private lastBannerText = '';
  private lastPromptKey = '';
  private lastCountdownText = '';
  private lastStarClasses: string[] = [];
  private lastMutedState: boolean | null = null;
  private lastThreatHtml = '';
  private lastPrologueText = '';
  private lastProloguePct = -1;
  private lastPrologueReady: boolean | null = null;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    window.addEventListener('resize', this.handleOrientationCheck);
  }

  private handleOrientationCheck = (): void => {
    const shouldShow = this.shouldShowRotatePrompt();
    if (shouldShow !== this.lastPortraitShown) {
      this.lastPortraitShown = shouldShow;
      const existing = this.root.querySelector('.rotate-chip');
      if (shouldShow && !existing) {
        this.root.appendChild(this.createRotateChip());
      } else if (!shouldShow && existing) {
        existing.remove();
      }
    }
  };

  private shouldShowRotatePrompt(): boolean {
    if (this.portraitDismissed || this.lastMode !== 'playing') return false;
    return window.innerHeight > window.innerWidth * 1.15 && window.innerWidth < 680;
  }

  private createRotateChip(): HTMLElement {
    const el = document.createElement('button');
    el.className = 'rotate-chip hud-interactive';
    el.type = 'button';
    el.innerHTML = '<span>横屏视野更佳</span><span class="chip-x">×</span>';
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.portraitDismissed = true;
      this.lastPortraitShown = false;
      el.remove();
    });
    return el;
  }

  public render(snap: HudSnapshot, save: SaveData): void {
    const hasSave = hasExistingProgress(save);
    const saveSig = `${hasSave ? 1 : 0}|${save.settings.muted ? 1 : 0}|${save.settings.headBob ? 1 : 0}|${save.settings.sensitivity.toFixed(1)}|${this.creditsOpen ? 1 : 0}`;
    const needsRebuild =
      snap.mode !== this.lastMode ||
      (snap.mode !== 'playing' && saveSig !== this.lastSaveSignature);

    if (needsRebuild) {
      const enteringPlaying = snap.mode === 'playing' && this.lastMode !== 'playing' && this.lastMode !== 'paused';
      if (enteringPlaying) {
        this.tutorialDismissed = false;
        this.dismissedBannerText = '';
        this.dismissedWaypointLabel = '';
        this.countdownDismissed = false;
        this.pillsDismissed = false;
        this.minimapHidden = false;
        this.objectivesOpen = false;
      }
      if (snap.mode !== 'title') {
        this.creditsOpen = false;
      }
      this.lastMode = snap.mode;
      this.lastSaveSignature = saveSig;
      this.clearCachedRefs();
      this.root.innerHTML = '';

      if (snap.mode === 'title') {
        this.buildTitleScreen(save, hasSave);
      } else if (snap.mode === 'prologue') {
        this.buildPrologueScreen();
      } else if (snap.mode === 'playing') {
        this.buildPlayingHud(save);
      } else if (snap.mode === 'paused') {
        this.buildPlayingHud(save);
        this.buildPauseModal(save, snap);
      } else if (snap.mode === 'ended') {
        this.buildEndingModal(snap);
      }

      this.lastPortraitShown = this.shouldShowRotatePrompt();
      if (this.lastPortraitShown) {
        this.root.appendChild(this.createRotateChip());
      }
    }

    if (snap.mode === 'prologue') {
      this.updatePrologueProgress(snap);
    } else if (snap.mode === 'playing' || snap.mode === 'paused') {
      this.updatePlayingHud(snap);
    } else if (snap.mode === 'title' && this.titleMuteBtn && snap.muted !== this.lastMutedState) {
      this.lastMutedState = snap.muted;
      this.titleMuteBtn.textContent = snap.muted ? '🔇' : '🔊';
    }
  }

  private clearCachedRefs(): void {
    this.titleMuteBtn = null;
    this.prologueFill = null;
    this.prologueStatus = null;
    this.prologueEnterBtn = null;
    this.prologueSkipBtn = null;
    this.fxHit = null;
    this.fxGas = null;
    this.hpFill = null;
    this.hpVal = null;
    this.staminaFill = null;
    this.staminaVal = null;
    this.momFill = null;
    this.momVal = null;
    this.statusPillsWrap = null;
    this.statusPills = null;
    this.objToggleBtn = null;
    this.objPanel = null;
    this.objList = null;
    this.countdownEl = null;
    this.countdownTextEl = null;
    this.bannerEl = null;
    this.bannerTextEl = null;
    this.waypointChip = null;
    this.waypointTextEl = null;
    this.starEls = [];
    this.minimapWrap = null;
    this.minimapCanvas = null;
    this.minimapRestoreBtn = null;
    this.interactWrap = null;
    this.interactTitle = null;
    this.interactAction = null;
    this.interactBar = null;
    this.crouchBtn = null;
    this.touchInteractBtn = null;
    this.tutorialCard = null;
    this.tutorialStepEl = null;
    this.tutorialTextEl = null;
    this.quickMuteBtn = null;
    this.threatSvg = null;
    this.lastPillsHtml = '';
    this.lastObjHtml = '';
    this.lastInteractBtnText = '';
    this.lastWaypointText = '';
    this.lastWaypointLabel = '';
    this.lastTutorialKey = '';
    this.lastBannerText = '';
    this.lastPromptKey = '';
    this.lastCountdownText = '';
    this.lastStarClasses = [];
    this.lastMutedState = null;
    this.lastThreatHtml = '';
    this.lastPrologueText = '';
    this.lastProloguePct = -1;
    this.lastPrologueReady = null;
  }

  private buildTitleScreen(save: SaveData, hasSave: boolean): void {
    const overlay = document.createElement('div');
    overlay.className = 'screen-overlay title-minimal hud-interactive';

    const actionsHtml = hasSave
      ? `
        <button id="btn-continue-game" class="btn btn-primary btn-hero">继续游戏</button>
        <button id="btn-restart-new" class="btn btn-hero btn-ghost">重新开始</button>
      `
      : `<button id="btn-start-new" class="btn btn-primary btn-hero">开始游戏</button>`;

    overlay.innerHTML = `
      <button class="corner-icon-btn" id="btn-title-mute" aria-label="静音切换">
        ${save.settings.muted ? '🔇' : '🔊'}
      </button>

      <div class="minimal-center">
        <h1 class="minimal-title">长安街突围</h1>
        <div class="minimal-actions">${actionsHtml}</div>
      </div>

      <div class="minimal-meta">
        <span>v1.7</span>
        <button class="meta-link" id="btn-open-credits" type="button">署名</button>
      </div>
    `;

    this.titleMuteBtn = overlay.querySelector('#btn-title-mute');
    this.titleMuteBtn?.addEventListener('click', () => {
      const next = !this.engine.getSaveData().settings.muted;
      this.engine.setMuted(next);
      if (this.titleMuteBtn) this.titleMuteBtn.textContent = next ? '🔇' : '🔊';
    });

    overlay.querySelector('#btn-start-new')?.addEventListener('click', () => {
      this.engine.openPrologue(false);
    });
    overlay.querySelector('#btn-continue-game')?.addEventListener('click', () => {
      this.engine.continueFromSave();
    });
    overlay.querySelector('#btn-restart-new')?.addEventListener('click', () => {
      this.engine.openPrologue(true);
    });
    overlay.querySelector('#btn-open-credits')?.addEventListener('click', () => {
      if (this.creditsOpen) return;
      this.creditsOpen = true;
      this.lastSaveSignature = '';
    });

    this.root.appendChild(overlay);
    if (this.creditsOpen) {
      this.root.appendChild(this.createCreditsModal());
    }
  }

  private createCreditsModal(): HTMLElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop hud-interactive';
    backdrop.innerHTML = `
      <div class="modal-card modal-compact">
        <div class="modal-head">
          <div class="modal-title" style="font-size:17px;margin:0;">素材署名</div>
          <button class="icon-close" id="btn-close-credits" type="button" aria-label="关闭">×</button>
        </div>
        <div class="credits-body">
          <p>本作品内容纯属虚构。</p>
          <p>BGM: "Wuxia2 (Guzheng &amp; Pipa)" by PeriTune (peritune.com), CC BY 4.0.</p>
          <p>BGM: "Ripples" &amp; "Shenyang" by Kevin MacLeod (incompetech.com), CC BY 4.0.</p>
          <p>Bicycle, Bus &amp; Bullhorn models by Poly by Google, licensed under CC BY 3.0 (poly.pizza).</p>
          <p>HDRI &amp; PBR textures by Poly Haven (CC0).</p>
          <p>Characters, props &amp; vehicles by Quaternius &amp; Kenney (CC0).</p>
        </div>
      </div>
    `;
    const close = () => {
      this.creditsOpen = false;
      backdrop.remove();
    };
    backdrop.querySelector('#btn-close-credits')?.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    return backdrop;
  }

  private buildPrologueScreen(): void {
    const overlay = document.createElement('div');
    overlay.className = 'screen-overlay prologue-screen hud-interactive';
    overlay.innerHTML = `
      <button class="corner-icon-btn" id="btn-prologue-back" type="button" aria-label="返回">×</button>

      <div class="prologue-card">
        <div class="prologue-lines">
          <p>那是一个骤然安静的春夏之交。</p>
          <p>宽阔的长街上，人群与车辙交错，</p>
          <p>零落的回声被晚风吹进深巷。</p>
          <p>有人停驻，有人奔走，在夜色里寻找出口。</p>
        </div>
        <div class="prologue-disclaimer">纯属虚构</div>

        <div class="prologue-loader">
          <div class="prologue-track"><div class="prologue-fill" id="prologue-fill" style="width:0%"></div></div>
          <div class="prologue-status" id="prologue-status">正在准备场景…</div>
        </div>

        <div class="prologue-actions">
          <button id="btn-prologue-enter" class="btn btn-primary btn-hero" type="button">准备中…</button>
          <button id="btn-prologue-skip" class="meta-link" type="button">跳过等待，直接进入</button>
        </div>
      </div>
    `;

    this.prologueFill = overlay.querySelector('#prologue-fill');
    this.prologueStatus = overlay.querySelector('#prologue-status');
    this.prologueEnterBtn = overlay.querySelector('#btn-prologue-enter');
    this.prologueSkipBtn = overlay.querySelector('#btn-prologue-skip');

    overlay.querySelector('#btn-prologue-back')?.addEventListener('click', () => {
      this.engine.returnToTitle();
    });
    this.prologueEnterBtn?.addEventListener('click', () => {
      this.engine.enterGameFromPrologue();
    });
    this.prologueSkipBtn?.addEventListener('click', () => {
      this.engine.enterGameFromPrologue();
    });

    this.root.appendChild(overlay);
  }

  private updatePrologueProgress(snap: HudSnapshot): void {
    const core = snap.assetProgress;
    const cin = snap.cinemaProgress;
    const coreRatio = core.total > 0 ? Math.min(1, core.loaded / core.total) : 0;
    const cinRatio = cin.ready ? 1 : cin.total > 0 ? Math.min(1, cin.loaded / cin.total) : 0;
    const pct = Math.round((coreRatio * 0.65 + cinRatio * 0.35) * 100);
    const coreReady = core.total > 0 && core.loaded >= core.total;
    const allReady = coreReady && cin.ready;

    if (this.prologueFill && pct !== this.lastProloguePct) {
      this.lastProloguePct = pct;
      this.prologueFill.style.width = `${Math.max(4, pct)}%`;
    }

    const status = allReady
      ? '场景已就绪'
      : coreReady
        ? `材质加载中 ${pct}%`
        : `正在准备场景 ${pct}%`;
    if (this.prologueStatus && status !== this.lastPrologueText) {
      this.lastPrologueText = status;
      this.prologueStatus.textContent = status;
    }

    if (this.prologueEnterBtn && coreReady !== this.lastPrologueReady) {
      this.lastPrologueReady = coreReady;
      this.prologueEnterBtn.textContent = coreReady ? '进入游戏' : '准备中…';
      this.prologueEnterBtn.classList.toggle('btn-loading', !coreReady);
      if (this.prologueSkipBtn) {
        this.prologueSkipBtn.style.display = coreReady ? 'none' : 'inline-block';
      }
    }
  }

  private buildPlayingHud(save: SaveData): void {
    const layer = document.createElement('div');
    layer.className = 'hud-layer';
    layer.innerHTML = `
      <div class="fx-vignette"></div>
      <div class="fx-hit"></div>
      <div class="fx-gas"></div>
      <div id="fpv-reticle"></div>
      <svg id="fpv-threat-layer" viewBox="0 0 200 200" aria-hidden="true"></svg>

      <div class="hud-top-left">
        <div class="compact-meters">
          <div class="meter-row">
            <span class="meter-label">HP</span>
            <div class="meter-track"><div class="meter-fill meter-hp" id="hp-fill"></div></div>
            <span class="meter-val" id="hp-val">100</span>
          </div>
          <div class="meter-row">
            <span class="meter-label">体力</span>
            <div class="meter-track"><div class="meter-fill meter-stamina" id="stamina-fill"></div></div>
            <span class="meter-val" id="stamina-val">100</span>
          </div>
          <div class="meter-row">
            <span class="meter-label">声势</span>
            <div class="meter-track"><div class="meter-fill meter-momentum" id="mom-fill"></div></div>
            <span class="meter-val" id="mom-val">0</span>
          </div>
        </div>

        <div class="status-pills-wrap" id="status-pills-wrap" style="display:none;">
          <div class="status-pills" id="status-pills"></div>
          <button class="pill-dismiss hud-interactive" id="btn-dismiss-pills" type="button" aria-label="隐藏状态">×</button>
        </div>

        <div class="obj-drawer">
          <button class="hud-chip hud-interactive" id="btn-toggle-obj" type="button">目标 ▸</button>
          <div class="hud-objectives" id="hud-objectives-panel" style="display:none;">
            <div class="obj-head">
              <span>当前目标</span>
              <button class="chip-x hud-interactive" id="btn-close-obj" type="button" aria-label="收起目标">×</button>
            </div>
            <div id="hud-objectives"></div>
          </div>
        </div>
      </div>

      <div class="hud-top-center">
        <button class="countdown-box hud-interactive" id="countdown-box" type="button" style="display:none;">
          <span id="countdown-text"></span><span class="chip-x">×</span>
        </button>
        <button class="waypoint-chip hud-interactive" id="waypoint-chip" type="button" style="display:none;">
          <span id="waypoint-text"></span><span class="chip-x">×</span>
        </button>
        <button class="banner-toast hud-interactive" id="banner-toast" type="button" style="display:none;">
          <span id="banner-text"></span><span class="chip-x">×</span>
        </button>
      </div>

      <div class="hud-top-right">
        <div class="wanted-row">
          <div class="wanted-stars" id="wanted-stars">
            <span class="star">★</span>
            <span class="star">★</span>
            <span class="star">★</span>
            <span class="star">★</span>
            <span class="star">★</span>
          </div>
          <button class="btn-icon hud-interactive ${save.settings.muted ? 'btn-active' : ''}" id="btn-quick-mute" type="button" aria-label="静音">
            ${save.settings.muted ? '🔇' : '🔊'}
          </button>
          <button class="btn-icon hud-interactive" id="btn-pause" type="button" aria-label="暂停">❚❚</button>
        </div>
        <div class="minimap-wrap" id="minimap-wrap">
          <canvas id="minimap-canvas" width="216" height="158"></canvas>
          <button class="map-close hud-interactive" id="btn-hide-map" type="button" aria-label="收起小地图">×</button>
        </div>
        <button class="hud-chip hud-interactive" id="btn-show-map" type="button" style="display:none;">地图</button>
      </div>

      <button class="interact-prompt hud-interactive" id="interact-prompt" type="button" style="display:none;">
        <div class="interact-title" id="interact-title"></div>
        <div class="interact-action" id="interact-action"></div>
        <div class="interact-progress"><div id="interact-bar" style="width:0%"></div></div>
      </button>

      <div class="tutorial-card" id="tutorial-card" style="display:none;">
        <span class="tutorial-step" id="tutorial-step"></span>
        <span class="tutorial-text" id="tutorial-text"></span>
        <button class="chip-x-lg hud-interactive" id="btn-dismiss-tutorial" type="button" aria-label="关闭提示">×</button>
      </div>

      <div class="joystick-base" id="joystick-base">
        <div class="joystick-knob" id="joystick-knob"></div>
      </div>

      <div class="touch-arc hud-interactive">
        <button class="act-btn act-sprint" id="btn-touch-sprint" type="button">奔跑</button>
        <button class="act-btn act-vault" id="btn-touch-vault" type="button">翻越</button>
        <button class="act-btn act-crouch" id="btn-touch-crouch" type="button">蹲下</button>
        <button class="act-btn act-interact" id="btn-touch-interact" type="button">互动</button>
      </div>

      <div class="desktop-hint">WASD 移动 · 点击环顾 · Shift 奔跑 · Space 翻越 · C 蹲下 · E 互动</div>
    `;

    this.root.appendChild(layer);

    this.fxHit = layer.querySelector('.fx-hit');
    this.fxGas = layer.querySelector('.fx-gas');
    this.threatSvg = layer.querySelector('#fpv-threat-layer');
    this.hpFill = layer.querySelector('#hp-fill');
    this.hpVal = layer.querySelector('#hp-val');
    this.staminaFill = layer.querySelector('#stamina-fill');
    this.staminaVal = layer.querySelector('#stamina-val');
    this.momFill = layer.querySelector('#mom-fill');
    this.momVal = layer.querySelector('#mom-val');
    this.statusPillsWrap = layer.querySelector('#status-pills-wrap');
    this.statusPills = layer.querySelector('#status-pills');
    this.objToggleBtn = layer.querySelector('#btn-toggle-obj');
    this.objPanel = layer.querySelector('#hud-objectives-panel');
    this.objList = layer.querySelector('#hud-objectives');
    this.countdownEl = layer.querySelector('#countdown-box');
    this.countdownTextEl = layer.querySelector('#countdown-text');
    this.waypointChip = layer.querySelector('#waypoint-chip');
    this.waypointTextEl = layer.querySelector('#waypoint-text');
    this.bannerEl = layer.querySelector('#banner-toast');
    this.bannerTextEl = layer.querySelector('#banner-text');
    this.starEls = Array.from(layer.querySelectorAll('#wanted-stars .star'));
    this.minimapWrap = layer.querySelector('#minimap-wrap');
    this.minimapCanvas = layer.querySelector('#minimap-canvas');
    this.minimapRestoreBtn = layer.querySelector('#btn-show-map');
    this.interactWrap = layer.querySelector('#interact-prompt');
    this.interactTitle = layer.querySelector('#interact-title');
    this.interactAction = layer.querySelector('#interact-action');
    this.interactBar = layer.querySelector('#interact-bar');
    this.crouchBtn = layer.querySelector('#btn-touch-crouch');
    this.touchInteractBtn = layer.querySelector('#btn-touch-interact');
    this.tutorialCard = layer.querySelector('#tutorial-card');
    this.tutorialStepEl = layer.querySelector('#tutorial-step');
    this.tutorialTextEl = layer.querySelector('#tutorial-text');
    this.quickMuteBtn = layer.querySelector('#btn-quick-mute');

    this.syncCollapsibleState();

    // Dismiss & toggle handlers
    layer.querySelector('#btn-dismiss-tutorial')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.tutorialDismissed = true;
      if (this.tutorialCard) this.tutorialCard.style.display = 'none';
    });
    this.bannerEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismissedBannerText = this.lastBannerText;
      if (this.bannerEl) this.bannerEl.style.display = 'none';
    });
    this.waypointChip?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismissedWaypointLabel = this.lastWaypointLabel;
      if (this.waypointChip) this.waypointChip.style.display = 'none';
    });
    this.countdownEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.countdownDismissed = true;
      if (this.countdownEl) this.countdownEl.style.display = 'none';
    });
    layer.querySelector('#btn-dismiss-pills')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.pillsDismissed = true;
      if (this.statusPillsWrap) this.statusPillsWrap.style.display = 'none';
    });
    this.objToggleBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.objectivesOpen = !this.objectivesOpen;
      this.syncCollapsibleState();
    });
    layer.querySelector('#btn-close-obj')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.objectivesOpen = false;
      this.syncCollapsibleState();
    });
    layer.querySelector('#btn-hide-map')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.minimapHidden = true;
      this.syncCollapsibleState();
    });
    this.minimapRestoreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.minimapHidden = false;
      this.syncCollapsibleState();
    });

    const input = this.engine.getInputManager();
    input.bindJoystickElements(
      layer.querySelector('#joystick-base'),
      layer.querySelector('#joystick-knob'),
    );

    this.quickMuteBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextMuted = !this.engine.getSaveData().settings.muted;
      this.engine.setMuted(nextMuted);
    });
    layer.querySelector('#btn-pause')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.engine.setPaused(true);
    });

    // Pointer-captured hold buttons so minor thumb roll never cancels sprint/interact
    const bindHold = (el: HTMLElement | null, setter: (held: boolean) => void) => {
      if (!el) return;
      let activeId: number | null = null;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        activeId = e.pointerId;
        el.setPointerCapture?.(e.pointerId);
        el.classList.add('active');
        setter(true);
      });
      const release = (e: PointerEvent) => {
        if (activeId !== null && e.pointerId !== activeId) return;
        activeId = null;
        el.classList.remove('active');
        setter(false);
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    bindHold(layer.querySelector('#btn-touch-sprint'), (h) => input.setTouchSprint(h));
    bindHold(this.touchInteractBtn, (h) => input.setTouchInteract(h));
    bindHold(this.interactWrap, (h) => input.setTouchInteract(h));

    layer.querySelector('#btn-touch-vault')?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      input.queueVault();
    });

    this.crouchBtn?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      input.toggleTouchCrouch();
      this.crouchBtn?.classList.toggle('active', input.isCrouchToggled());
    });
  }

  private syncCollapsibleState(): void {
    if (this.objPanel) {
      this.objPanel.style.display = this.objectivesOpen ? 'block' : 'none';
    }
    if (this.objToggleBtn) {
      this.objToggleBtn.textContent = this.objectivesOpen ? '目标 ▾' : '目标 ▸';
    }
    if (this.minimapWrap) {
      this.minimapWrap.style.display = this.minimapHidden ? 'none' : 'block';
    }
    if (this.minimapRestoreBtn) {
      this.minimapRestoreBtn.style.display = this.minimapHidden ? 'inline-flex' : 'none';
    }
  }

  private buildPauseModal(save: SaveData, snap: HudSnapshot): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop hud-interactive';
    const isOw = snap.entryMode === 'open_world';
    const todLabel = (t: HudSnapshot['timeOfDay']) =>
      t === 'morning' ? '清晨' : t === 'dusk' ? '黄昏' : '深夜';
    const cin = snap.cinemaProgress;
    const cinText = cin.ready
      ? cin.failed
        ? ` · 电影画质已就绪（${cin.failed} 项回退）`
        : ' · 电影画质已就绪'
      : cin.total > 0
        ? ` · 电影画质 ${cin.loaded}/${cin.total} (${Math.min(99, Math.round((cin.loaded / cin.total) * 100))}%)`
        : '';
    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="modal-title">已暂停</div>
        <div class="modal-sub">${isOw ? snap.districtName : snap.chapter.title} · ${snap.fpsEstimate} FPS${cinText}</div>

        ${
          isOw
            ? `<div class="setting-row">
                <span>时段</span>
                <button id="pause-time-btn" class="btn btn-sm btn-active">${todLabel(snap.timeOfDay)} → 切换</button>
              </div>`
            : ''
        }
        <div class="setting-row">
          <span>视角晃动</span>
          <button id="pause-bob-btn" class="btn btn-sm ${save.settings.headBob ? 'btn-active' : ''}">
            ${save.settings.headBob ? '开' : '关'}
          </button>
        </div>
        <div class="setting-row">
          <span>灵敏度</span>
          <input id="sens-slider" type="range" min="0.4" max="2.2" step="0.1" value="${save.settings.sensitivity}" />
        </div>
        <div class="setting-row">
          <span>音效</span>
          <button id="pause-mute-btn" class="btn btn-sm ${save.settings.muted ? 'btn-active' : ''}">
            ${save.settings.muted ? '关' : '开'}
          </button>
        </div>
        <div class="setting-row">
          <span>音效音量</span>
          <input id="sfx-slider" type="range" min="0" max="1" step="0.05" value="${save.settings.sfxVolume}" />
        </div>
        <div class="setting-row">
          <span>环境音量</span>
          <input id="amb-slider" type="range" min="0" max="1" step="0.05" value="${save.settings.ambienceVolume}" />
        </div>
        <div class="setting-row">
          <span>震动</span>
          <button id="pause-haptics-btn" class="btn btn-sm ${save.settings.haptics ? 'btn-active' : ''}">
            ${save.settings.haptics ? '开' : '关'}
          </button>
        </div>

        <div class="modal-actions">
          <button id="btn-back-title" class="btn">主菜单</button>
          <button id="btn-restart-ch" class="btn">${isOw ? '回安全屋' : '重来'}</button>
          <button id="btn-resume" class="btn btn-primary">继续</button>
        </div>
      </div>
    `;

    backdrop.querySelector('#pause-time-btn')?.addEventListener('click', (e) => {
      const next = this.engine.cycleOpenWorldTimeOfDay();
      (e.currentTarget as HTMLButtonElement).textContent = `${todLabel(next)} → 切换`;
    });
    backdrop.querySelector('#pause-bob-btn')?.addEventListener('click', (e) => {
      const next = !this.engine.getSaveData().settings.headBob;
      this.engine.setHeadBob(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next ? '开' : '关';
      b.classList.toggle('btn-active', next);
    });
    backdrop.querySelector<HTMLInputElement>('#sens-slider')?.addEventListener('input', (e) => {
      this.engine.setSensitivity(parseFloat((e.target as HTMLInputElement).value));
    });
    backdrop.querySelector<HTMLInputElement>('#sfx-slider')?.addEventListener('input', (e) => {
      this.engine.setSfxVolume(parseFloat((e.target as HTMLInputElement).value));
    });
    backdrop.querySelector<HTMLInputElement>('#amb-slider')?.addEventListener('input', (e) => {
      this.engine.setAmbienceVolume(parseFloat((e.target as HTMLInputElement).value));
    });
    backdrop.querySelector('#pause-mute-btn')?.addEventListener('click', (e) => {
      const next = !this.engine.getSaveData().settings.muted;
      this.engine.setMuted(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next ? '关' : '开';
      b.classList.toggle('btn-active', next);
    });
    backdrop.querySelector('#pause-haptics-btn')?.addEventListener('click', (e) => {
      const next = !this.engine.getSaveData().settings.haptics;
      this.engine.setHaptics(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next ? '开' : '关';
      b.classList.toggle('btn-active', next);
    });
    backdrop.querySelector('#btn-resume')?.addEventListener('click', () => this.engine.setPaused(false));
    backdrop.querySelector('#btn-restart-ch')?.addEventListener('click', () => {
      if (isOw) this.engine.returnToSafehouse();
      else this.engine.startChapter(snap.chapter.id);
    });
    backdrop.querySelector('#btn-back-title')?.addEventListener('click', () =>
      this.engine.returnToTitle(),
    );

    this.root.appendChild(backdrop);
  }

  private buildEndingModal(snap: HudSnapshot): void {
    if (!snap.ending) return;
    const { info, momentum, elapsedSeconds, maxWanted, tankEvadeSeconds, isNewBest } = snap.ending;
    const nextId = info.type === 'arrested' ? null : getNextChapterId(snap.chapter.id);

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop hud-interactive';
    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="title-kicker">${isNewBest ? '新纪录 · 已存档' : '已存档'}</div>
        <div class="modal-title">${info.title}</div>
        <div class="modal-sub">${info.subtitle}</div>

        <div class="stat-grid">
          <div class="stat-box">
            <div class="stat-label">声势</div>
            <div class="stat-value">${momentum}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">用时</div>
            <div class="stat-value">${formatTime(elapsedSeconds)}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">通缉</div>
            <div class="stat-value">${maxWanted} 级</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">周旋</div>
            <div class="stat-value">${Math.floor(tankEvadeSeconds)}s</div>
          </div>
        </div>

        <div class="modal-actions">
          <button id="end-title-btn" class="btn">主菜单</button>
          <button id="end-retry-btn" class="btn">重来</button>
          ${nextId ? `<button id="end-next-btn" class="btn btn-primary">下一段</button>` : ''}
        </div>
      </div>
    `;

    backdrop.querySelector('#end-title-btn')?.addEventListener('click', () => this.engine.returnToTitle());
    backdrop.querySelector('#end-retry-btn')?.addEventListener('click', () =>
      this.engine.startChapter(snap.chapter.id),
    );
    if (nextId) {
      backdrop.querySelector('#end-next-btn')?.addEventListener('click', () =>
        this.engine.startChapter(nextId),
      );
    }

    this.root.appendChild(backdrop);
  }

  private updatePlayingHud(snap: HudSnapshot): void {
    if (this.fxHit) this.fxHit.style.opacity = `${Math.min(1, snap.hitFlash)}`;
    if (this.fxGas) this.fxGas.style.opacity = `${Math.min(1, snap.gasIntensity)}`;

    if (this.hpFill) this.hpFill.style.width = `${(snap.hp / snap.maxHp) * 100}%`;
    if (this.hpVal) this.hpVal.textContent = `${snap.hp}`;
    if (this.staminaFill) this.staminaFill.style.width = `${(snap.stamina / snap.maxStamina) * 100}%`;
    if (this.staminaVal) this.staminaVal.textContent = `${snap.stamina}`;
    if (this.momFill)
      this.momFill.style.width = `${Math.min(100, (snap.momentum / snap.targetMomentum) * 100)}%`;
    if (this.momVal) this.momVal.textContent = `${snap.momentum}`;

    if (this.quickMuteBtn && snap.muted !== this.lastMutedState) {
      this.lastMutedState = snap.muted;
      this.quickMuteBtn.textContent = snap.muted ? '🔇' : '🔊';
      this.quickMuteBtn.classList.toggle('btn-active', snap.muted);
    }

    if (this.threatSvg) {
      const arcs = snap.threatArcs ?? [];
      let html = '';
      if (snap.mode === 'playing' && arcs.length > 0) {
        const cx = 100;
        const cy = 100;
        for (const a of arcs) {
          const r = a.kind === 'objective' ? 88 : 78;
          const span = a.kind === 'tank' ? 0.36 : a.kind === 'guard' ? 0.24 : 0.16;
          const mid = a.angleRad - Math.PI / 2;
          const x0 = (cx + Math.cos(mid - span) * r).toFixed(1);
          const y0 = (cy + Math.sin(mid - span) * r).toFixed(1);
          const x1 = (cx + Math.cos(mid + span) * r).toFixed(1);
          const y1 = (cy + Math.sin(mid + span) * r).toFixed(1);
          const color =
            a.kind === 'tank' ? '#ff4a33' : a.kind === 'guard' ? '#f59e0b' : '#f0be59';
          const sw = a.kind === 'objective' ? 2.5 : a.kind === 'tank' ? 4.5 : 3.2;
          const op = (a.intensity * (a.kind === 'objective' ? 0.65 : 0.85)).toFixed(2);
          html += `<path d="M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-opacity="${op}" />`;
        }
      }
      if (html !== this.lastThreatHtml) {
        this.lastThreatHtml = html;
        this.threatSvg.innerHTML = html;
      }
    }

    if (this.crouchBtn) {
      this.crouchBtn.classList.toggle('active', snap.isCrouching);
    }

    if (this.statusPills && this.statusPillsWrap) {
      const pills: string[] = [];
      if (snap.entryMode === 'open_world') {
        pills.push(`<span class="pill pill-stealth">${snap.districtName}</span>`);
      }
      if (snap.vehicleKind === 'van') pills.push('<span class="pill pill-stealth">厢车</span>');
      else if (snap.isRidingBike) pills.push('<span class="pill pill-stealth">骑行</span>');
      if (snap.isInUnderpass) pills.push('<span class="pill pill-stealth">隐蔽</span>');
      else if (snap.isHiddenInCrowd) pills.push('<span class="pill pill-stealth">混入</span>');
      if (snap.disguiseActive) pills.push('<span class="pill pill-stealth">伪装</span>');
      if (snap.isCarryingSupply) pills.push('<span class="pill pill-warn">载货</span>');
      if (snap.isInTearGas) pills.push('<span class="pill pill-danger">瓦斯</span>');
      if (snap.isBlackout) pills.push('<span class="pill pill-danger">熄灯</span>');
      const pillsHtml = pills.join('');
      if (pillsHtml !== this.lastPillsHtml) {
        this.lastPillsHtml = pillsHtml;
        this.statusPills.innerHTML = pillsHtml;
      }
      this.statusPillsWrap.style.display = !this.pillsDismissed && pills.length > 0 ? 'flex' : 'none';
    }

    if (this.touchInteractBtn) {
      const btnText =
        snap.prompt?.kind === 'bicycle' || snap.prompt?.kind === 'van'
          ? '上车'
          : snap.isRidingBike && !snap.prompt
            ? '下车'
            : '互动';
      if (btnText !== this.lastInteractBtnText) {
        this.lastInteractBtnText = btnText;
        this.touchInteractBtn.textContent = btnText;
      }
    }

    if (this.objList) {
      const objHtml = snap.objectives
        .map(
          (o) => `
          <div class="obj-item ${o.done ? 'done' : ''}">
            <span>${o.done ? '✓' : '·'} ${o.label}</span>
            <span>${o.progressText ?? ''}</span>
          </div>`,
        )
        .join('');
      if (objHtml !== this.lastObjHtml) {
        this.lastObjHtml = objHtml;
        this.objList.innerHTML = objHtml;
      }
    }

    if (this.countdownEl && this.countdownTextEl) {
      const text = snap.survivalRemaining !== null ? `${Math.ceil(snap.survivalRemaining)}s` : '';
      if (text !== this.lastCountdownText) {
        this.lastCountdownText = text;
        if (!text) this.countdownDismissed = false;
        this.countdownTextEl.textContent = text ? `倒计时 ${text}` : '';
      }
      this.countdownEl.style.display = !this.countdownDismissed && text ? 'inline-flex' : 'none';
    }

    if (this.waypointChip && this.waypointTextEl) {
      const label = snap.waypoint?.label ?? '';
      if (label !== this.lastWaypointLabel) {
        this.lastWaypointLabel = label;
        this.dismissedWaypointLabel = '';
      }
      const text = snap.waypoint ? `▸ ${snap.waypoint.label} ${snap.waypoint.distance}m` : '';
      if (text !== this.lastWaypointText) {
        this.lastWaypointText = text;
        this.waypointTextEl.textContent = text;
      }
      this.waypointChip.style.display =
        text && this.dismissedWaypointLabel !== label ? 'inline-flex' : 'none';
    }

    if (this.tutorialCard && this.tutorialStepEl && this.tutorialTextEl) {
      const show = !this.tutorialDismissed && Boolean(snap.tutorialHint) && !snap.prompt;
      const key = show && snap.tutorialHint ? `${snap.tutorialHint.step}|${snap.tutorialHint.text}` : '';
      if (key !== this.lastTutorialKey) {
        this.lastTutorialKey = key;
        if (show && snap.tutorialHint) {
          this.tutorialCard.style.display = 'inline-flex';
          this.tutorialStepEl.textContent = snap.tutorialHint.step;
          this.tutorialTextEl.textContent = snap.tutorialHint.text;
        } else {
          this.tutorialCard.style.display = 'none';
        }
      }
    }

    if (this.bannerEl && this.bannerTextEl) {
      const text = snap.statusBanner ?? '';
      if (text !== this.lastBannerText) {
        this.lastBannerText = text;
        if (text && text !== this.dismissedBannerText) {
          this.bannerTextEl.textContent = text;
          this.bannerEl.style.display = 'inline-flex';
        } else {
          this.bannerEl.style.display = 'none';
        }
      }
    }

    this.starEls.forEach((el, idx) => {
      const active = idx < snap.wantedLevel;
      const danger = active && snap.wantedLevel >= 4;
      const blink = active && !snap.wantedSpotted && snap.wantedCooldownRatio > 0.12;
      const cls = `star${active ? ' active' : ''}${danger ? ' danger' : ''}${blink ? ' blink' : ''}`;
      if (this.lastStarClasses[idx] !== cls) {
        this.lastStarClasses[idx] = cls;
        el.className = cls;
      }
    });

    if (this.interactWrap && this.interactTitle && this.interactAction && this.interactBar) {
      if (snap.prompt) {
        const pct = Math.round(snap.prompt.progress * 100);
        const key = `${snap.prompt.id}|${snap.prompt.label}|${snap.prompt.actionLabel}|${snap.prompt.isRadical}|${pct}`;
        if (key !== this.lastPromptKey) {
          this.lastPromptKey = key;
          this.interactWrap.style.display = 'flex';
          this.interactWrap.classList.toggle('radical', snap.prompt.isRadical);
          this.interactTitle.textContent = snap.prompt.label;
          this.interactAction.textContent = snap.prompt.actionLabel;
          this.interactBar.style.width = `${pct}%`;
          this.touchInteractBtn?.classList.toggle('radical', snap.prompt.isRadical);
        }
      } else if (this.lastPromptKey !== '') {
        this.lastPromptKey = '';
        this.interactWrap.style.display = 'none';
        this.touchInteractBtn?.classList.remove('radical');
      }
    }

    if (this.minimapCanvas && !this.minimapHidden) {
      this.drawMinimap(this.minimapCanvas, snap.minimap, snap.entryMode === 'open_world');
    }
  }

  private ensureMinimapBg(w: number, h: number, isOpenWorld: boolean): HTMLCanvasElement {
    const cached = isOpenWorld ? this.owMinimapBg : this.minimapBg;
    if (cached && cached.width === w && cached.height === h) {
      return cached;
    }
    const bg = document.createElement('canvas');
    bg.width = w;
    bg.height = h;
    const ctx = bg.getContext('2d');
    const bounds = isOpenWorld ? OPEN_WORLD_BOUNDS : WORLD_BOUNDS;
    const colliders = isOpenWorld ? OPEN_WORLD_COLLIDERS : STATIC_COLLIDERS;
    if (ctx) {
      const mapX = (x: number) =>
        ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * w;
      const mapZ = (z: number) =>
        ((z - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * h;

      // Background square
      ctx.fillStyle = '#242320';
      ctx.fillRect(0, 0, w, h);

      // Chang'an Avenue band
      ctx.fillStyle = '#3b3d40';
      const rTop = mapZ(ROAD_BOUNDS.minZ);
      const rBot = mapZ(ROAD_BOUNDS.maxZ);
      ctx.fillRect(0, rTop, w, rBot - rTop);

      // Hutong safe-from-tank side overlays
      ctx.fillStyle = 'rgba(72, 92, 76, 0.25)';
      ctx.fillRect(0, mapZ(-12), mapX(-36.5), h - mapZ(-12));
      ctx.fillRect(mapX(36.5), mapZ(-12), w - mapX(36.5), h - mapZ(-12));
      if (isOpenWorld) {
        ctx.fillStyle = 'rgba(116, 98, 76, 0.22)';
        ctx.fillRect(mapX(-74), mapZ(54), mapX(74) - mapX(-74), h - mapZ(54));
      }

      // Static buildings & walls
      for (const b of colliders) {
        if (b.tankOnly) continue;
        ctx.fillStyle =
          b.kind === 'city_wall' || b.kind === 'gatehouse'
            ? '#8c3129'
            : b.kind === 'monument' || b.kind === 'memorial_hall'
              ? '#aba392'
              : '#524e47';
        ctx.fillRect(mapX(b.minX), mapZ(b.minZ), mapX(b.maxX) - mapX(b.minX), mapZ(b.maxZ) - mapZ(b.minZ));
      }
    }
    if (isOpenWorld) this.owMinimapBg = bg;
    else this.minimapBg = bg;
    return bg;
  }

  private drawMinimap(canvas: HTMLCanvasElement, items: MinimapEntity[], isOpenWorld: boolean): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.drawImage(this.ensureMinimapBg(w, h, isOpenWorld), 0, 0);

    const bounds = isOpenWorld ? OPEN_WORLD_BOUNDS : WORLD_BOUNDS;
    const mapX = (x: number) =>
      ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * w;
    const mapZ = (z: number) =>
      ((z - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * h;

    // Dynamic entities
    for (const it of items) {
      const px = mapX(it.x);
      const pz = mapZ(it.z);
      if (it.kind === 'gas') {
        ctx.fillStyle = 'rgba(170, 188, 96, 0.45)';
        ctx.beginPath();
        ctx.arc(px, pz, isOpenWorld ? 7 : 11, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'crowd') {
        ctx.fillStyle = 'rgba(130, 165, 195, 0.35)';
        ctx.beginPath();
        ctx.arc(px, pz, isOpenWorld ? 4.5 : 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'underpass') {
        ctx.fillStyle = '#6aa7e3';
        ctx.fillRect(px - 3.5, pz - 3.5, 7, 7);
      } else if (it.kind === 'safehouse') {
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(px, pz, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f2f2b';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (it.kind === 'clinic') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(px - 4.5, pz - 4.5, 9, 9);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(px - 1, pz - 3, 2, 6);
        ctx.fillRect(px - 3, pz - 1, 6, 2);
      } else if (it.kind === 'van') {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(px - 4, pz - 3, 8, 6);
      } else if (it.kind === 'bicycle') {
        ctx.fillStyle = '#5eead4';
        ctx.beginPath();
        ctx.arc(px, pz, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f2f2b';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else if (it.kind === 'jacket') {
        ctx.fillStyle = '#5aa983';
        ctx.beginPath();
        ctx.arc(px, pz, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'objective') {
        ctx.fillStyle = '#f0be59';
        ctx.beginPath();
        ctx.arc(px, pz, 4.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'guard' || it.kind === 'baton') {
        ctx.fillStyle = it.alerted ? '#ff4a33' : it.kind === 'baton' ? '#e88b42' : '#d8cfc0';
        ctx.beginPath();
        ctx.arc(px, pz, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'apc') {
        ctx.fillStyle = '#d98838';
        ctx.fillRect(px - 4.5, pz - 3.5, 9, 7);
      } else if (it.kind === 'tank') {
        ctx.save();
        ctx.translate(px, pz);
        ctx.rotate(-(it.yaw ?? 0));
        ctx.fillStyle = '#e0422f';
        ctx.fillRect(-5, -6, 10, 12);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(-1.5, -9, 3, 5);
        ctx.restore();
      } else if (it.kind === 'player') {
        ctx.save();
        ctx.translate(px, pz);
        ctx.rotate(-(it.yaw ?? 0));
        // Translucent FPV view-cone sector showing exact forward sightline
        const coneLen = isOpenWorld ? 26 : 34;
        ctx.fillStyle = 'rgba(240, 224, 180, 0.16)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, coneLen, -Math.PI / 2 - 0.65, -Math.PI / 2 + 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(4.5, 5);
        ctx.lineTo(0, 2.5);
        ctx.lineTo(-4.5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleOrientationCheck);
  }
}
