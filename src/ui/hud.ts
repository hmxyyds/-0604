import { CHAPTERS, getNextChapterId } from '../game/chapters.ts';
import {
  ROAD_BOUNDS,
  STATIC_COLLIDERS,
  WORLD_BOUNDS,
} from '../game/constants.ts';
import { OPEN_WORLD_BOUNDS, OPEN_WORLD_COLLIDERS } from '../game/districts.ts';
import type { GameEngine } from '../game/engine.ts';
import type {
  ChapterId,
  HudSnapshot,
  MinimapEntity,
  QualityTier,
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
  private selectedChapter: ChapterId;
  private portraitDismissed = false;
  private lastMode: HudSnapshot['mode'] | null = null;
  private lastSaveSignature = '';
  private lastPortraitShown = false;

  // Cached playing HUD references (avoid rebuilding DOM every frame)
  private fxHit: HTMLDivElement | null = null;
  private fxGas: HTMLDivElement | null = null;
  private hpFill: HTMLDivElement | null = null;
  private hpVal: HTMLSpanElement | null = null;
  private staminaFill: HTMLDivElement | null = null;
  private staminaVal: HTMLSpanElement | null = null;
  private momFill: HTMLDivElement | null = null;
  private momVal: HTMLSpanElement | null = null;
  private statusPills: HTMLDivElement | null = null;
  private objList: HTMLDivElement | null = null;
  private countdownEl: HTMLDivElement | null = null;
  private bannerEl: HTMLDivElement | null = null;
  private starEls: HTMLSpanElement[] = [];
  private minimapCanvas: HTMLCanvasElement | null = null;
  private interactWrap: HTMLButtonElement | null = null;
  private interactTitle: HTMLDivElement | null = null;
  private interactAction: HTMLDivElement | null = null;
  private interactBar: HTMLDivElement | null = null;
  private crouchBtn: HTMLButtonElement | null = null;
  private touchInteractBtn: HTMLButtonElement | null = null;
  private tutorialDismissed = false;
  private tutorialCard: HTMLDivElement | null = null;
  private tutorialStepEl: HTMLSpanElement | null = null;
  private tutorialTextEl: HTMLDivElement | null = null;
  private waypointChip: HTMLDivElement | null = null;
  private quickMuteBtn: HTMLButtonElement | null = null;
  private cameraModeBtn: HTMLButtonElement | null = null;
  private fpvReticle: HTMLDivElement | null = null;
  private titleAssetProgressEl: HTMLSpanElement | null = null;
  private minimapBg: HTMLCanvasElement | null = null;
  private owMinimapBg: HTMLCanvasElement | null = null;

  // Dirty-check caches to avoid redundant DOM writes at 15Hz
  private lastPillsHtml = '';
  private lastObjHtml = '';
  private lastInteractBtnHtml = '';
  private lastWaypointText = '';
  private lastTutorialKey = '';
  private lastBannerText = '';
  private lastPromptKey = '';
  private lastCountdownText = '';
  private lastStarClasses: string[] = [];
  private lastAssetProgressText = '';
  private lastMutedState: boolean | null = null;
  private lastCameraMode: HudSnapshot['cameraMode'] | null = null;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    this.selectedChapter = engine.getSaveData().lastChapterId;
    window.addEventListener('resize', this.handleOrientationCheck);
  }

  private handleOrientationCheck = (): void => {
    const shouldShow = this.shouldShowRotatePrompt();
    if (shouldShow !== this.lastPortraitShown) {
      this.lastPortraitShown = shouldShow;
      const existing = this.root.querySelector('.rotate-banner');
      if (shouldShow && !existing) {
        this.root.appendChild(this.createRotateBanner());
      } else if (!shouldShow && existing) {
        existing.remove();
      }
    }
  };

  private shouldShowRotatePrompt(): boolean {
    if (this.portraitDismissed) return false;
    return window.innerHeight > window.innerWidth * 1.08 && window.innerWidth < 760;
  }

  private createRotateBanner(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'rotate-banner hud-interactive';
    el.innerHTML = `
      <div class="rotate-icon"></div>
      <div style="font-size:17px;font-weight:700;">建议横屏游玩</div>
      <div style="font-size:13px;color:var(--ink-muted);max-width:260px;">
        旋转手机至横屏可获得完整长安街视野与左手摇杆 / 右手滑屏镜头体验。
      </div>
      <button id="dismiss-rotate-btn" class="btn btn-primary btn-sm">仍要竖屏继续</button>
    `;
    el.querySelector('#dismiss-rotate-btn')?.addEventListener('click', () => {
      this.portraitDismissed = true;
      this.lastPortraitShown = false;
      el.remove();
    });
    return el;
  }

  public render(snap: HudSnapshot, save: SaveData): void {
    const saveSig = `${save.unlockedChapters.join(',')}|${save.unlockedEndings.join(',')}|${save.settings.quality}|${save.settings.muted}|${save.settings.sensitivity.toFixed(1)}|${save.settings.cameraMode}|${save.settings.headBob}`;
    const needsRebuild = snap.mode !== this.lastMode || (snap.mode !== 'playing' && saveSig !== this.lastSaveSignature);

    if (needsRebuild) {
      this.lastMode = snap.mode;
      this.lastSaveSignature = saveSig;
      this.clearCachedRefs();
      this.root.innerHTML = '';

      if (snap.mode === 'title') {
        this.buildTitleScreen(save);
      } else if (snap.mode === 'playing') {
        this.buildPlayingHud(save);
      } else if (snap.mode === 'paused') {
        this.buildPlayingHud(save);
        this.buildPauseModal(save, snap);
      } else if (snap.mode === 'ended') {
        this.buildEndingModal(snap, save);
      }

      this.lastPortraitShown = this.shouldShowRotatePrompt();
      if (this.lastPortraitShown) {
        this.root.appendChild(this.createRotateBanner());
      }
    }

    if (snap.mode === 'title') {
      this.updateTitleProgress(snap);
    } else if (snap.mode === 'playing' || snap.mode === 'paused') {
      this.updatePlayingHud(snap);
    }
  }

  private clearCachedRefs(): void {
    this.fxHit = null;
    this.fxGas = null;
    this.hpFill = null;
    this.hpVal = null;
    this.staminaFill = null;
    this.staminaVal = null;
    this.momFill = null;
    this.momVal = null;
    this.statusPills = null;
    this.objList = null;
    this.countdownEl = null;
    this.bannerEl = null;
    this.starEls = [];
    this.minimapCanvas = null;
    this.interactWrap = null;
    this.interactTitle = null;
    this.interactAction = null;
    this.interactBar = null;
    this.crouchBtn = null;
    this.touchInteractBtn = null;
    this.tutorialCard = null;
    this.tutorialStepEl = null;
    this.tutorialTextEl = null;
    this.waypointChip = null;
    this.quickMuteBtn = null;
    this.cameraModeBtn = null;
    this.fpvReticle = null;
    this.titleAssetProgressEl = null;
    this.lastPillsHtml = '';
    this.lastObjHtml = '';
    this.lastInteractBtnHtml = '';
    this.lastWaypointText = '';
    this.lastTutorialKey = '';
    this.lastBannerText = '';
    this.lastPromptKey = '';
    this.lastCountdownText = '';
    this.lastStarClasses = [];
    this.lastAssetProgressText = '';
    this.lastMutedState = null;
    this.lastCameraMode = null;
  }

  private buildTitleScreen(save: SaveData): void {
    const overlay = document.createElement('div');
    overlay.className = 'screen-overlay hud-interactive';

    const unlocked = new Set(save.unlockedChapters);
    if (!unlocked.has(this.selectedChapter)) {
      this.selectedChapter = save.unlockedChapters[0] ?? 'chapter-1';
    }

    const cardsHtml = CHAPTERS.map((ch) => {
      const isUnlocked = unlocked.has(ch.id);
      const prog = save.progress[ch.id];
      const badge = prog.completed ? '已通关' : isUnlocked ? '可游玩' : '未解锁';
      const timeLabel = prog.bestTimeSeconds ? `最快 ${formatTime(prog.bestTimeSeconds)}` : `目标声势 ${ch.targetMomentum}`;
      return `
        <button
          class="chapter-card ${this.selectedChapter === ch.id ? 'selected' : ''}"
          data-chapter="${ch.id}"
          id="btn-select-${ch.id}"
          ${isUnlocked ? '' : 'disabled'}
        >
          <div class="chapter-meta">
            <span>${ch.subtitle}</span>
            <span>${badge}</span>
          </div>
          <div class="chapter-title">${ch.title}</div>
          <div class="chapter-desc">${ch.summary}</div>
          <div class="chapter-stats">
            <span>最佳声势 ${prog.bestMomentum}</span>
            <span>${timeLabel}</span>
          </div>
        </button>
      `;
    }).join('');

    const q = save.settings.quality;
    const endingCount = save.unlockedEndings.length;
    const ow = save.openWorld;

    overlay.innerHTML = `
      <div class="title-top">
        <div class="title-kicker">3D Web Open World &amp; Classic Demo · 本地自动存档</div>
        <h1 class="title-heading">长安街突围</h1>
        <p class="title-sub">
          全新无缝 300m×220m 开放街区已上线：中心广场、西胡同安全屋、东街医院急救站、南城印刷坊与东西公交枢纽。可骑自行车或驾驶货运厢车穿行窄巷——坦克无法进入胡同。
        </p>
        <div class="title-actions">
          <button id="btn-start-open-world" class="btn btn-primary">进入开放世界（自由漫游）</button>
          <button id="btn-start-game" class="btn">经典模式：选中关卡</button>
          <button id="btn-jump-ch2" class="btn btn-sm">第 2 关</button>
          <button id="btn-unlock-all" class="btn btn-sm">第 3 关</button>
        </div>
      </div>

      <div class="chapter-strip">${cardsHtml}</div>

      <div class="title-footer">
        <div>
          开放世界：主线 ${ow.completedMissions.length}/6 · 街区 ${ow.discoveredDistricts.length}/5 · 支线 ${ow.sideQuestsDone} · 结局 ${endingCount}/3
          <span id="title-asset-progress" class="asset-progress"></span>
          <span style="opacity:0.65;margin-left:8px;">Bicycle, Bus &amp; Bullhorn by Poly by Google (CC BY 3.0) · Van/Ambulance/Sedan by Kenney &amp; Quaternius (CC0)</span>
        </div>
        <div class="footer-controls">
          <span>画质</span>
          <button class="btn btn-sm ${q === 'low' ? 'btn-active' : ''}" data-quality="low" id="btn-q-low">低</button>
          <button class="btn btn-sm ${q === 'medium' ? 'btn-active' : ''}" data-quality="medium" id="btn-q-medium">中</button>
          <button class="btn btn-sm ${q === 'high' ? 'btn-active' : ''}" data-quality="high" id="btn-q-high">高</button>
          <button class="btn btn-sm ${save.settings.muted ? 'btn-active' : ''}" id="btn-toggle-mute">
            ${save.settings.muted ? '音效：关' : '音效：开'}
          </button>
          <button class="btn btn-sm btn-danger" id="btn-reset-save">重置存档</button>
        </div>
      </div>
    `;

    overlay.querySelectorAll<HTMLButtonElement>('.chapter-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.chapter as ChapterId;
        this.selectedChapter = id;
        overlay.querySelectorAll('.chapter-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
      });
      card.addEventListener('dblclick', () => {
        const id = card.dataset.chapter as ChapterId;
        if (!card.disabled) this.engine.startChapter(id);
      });
    });

    overlay.querySelector('#btn-start-open-world')?.addEventListener('click', () => {
      this.engine.startOpenWorld();
    });

    overlay.querySelector('#btn-start-game')?.addEventListener('click', () => {
      this.engine.startChapter(this.selectedChapter);
    });

    overlay.querySelector('#btn-jump-ch2')?.addEventListener('click', () => {
      this.engine.startChapter('chapter-2');
    });

    overlay.querySelector('#btn-unlock-all')?.addEventListener('click', () => {
      const next = CHAPTERS.find((c) => c.id === 'chapter-3');
      if (next) {
        this.engine.startChapter('chapter-3');
      }
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = btn.dataset.quality as QualityTier;
        this.engine.applyQuality(tier);
        this.lastSaveSignature = '';
        overlay.querySelectorAll('[data-quality]').forEach((b) => b.classList.remove('btn-active'));
        btn.classList.add('btn-active');
      });
    });

    overlay.querySelector('#btn-toggle-mute')?.addEventListener('click', (e) => {
      const nextMuted = !this.engine.getSaveData().settings.muted;
      this.engine.setMuted(nextMuted);
      const btn = e.currentTarget as HTMLButtonElement;
      btn.textContent = nextMuted ? '音效：关' : '音效：开';
      btn.classList.toggle('btn-active', nextMuted);
    });

    overlay.querySelector('#btn-reset-save')?.addEventListener('click', () => {
      this.engine.resetSaveData();
      this.selectedChapter = 'chapter-1';
    });

    this.titleAssetProgressEl = overlay.querySelector('#title-asset-progress');
    this.root.appendChild(overlay);
  }

  private buildPlayingHud(save: SaveData): void {
    const layer = document.createElement('div');
    layer.className = 'hud-layer';
    layer.innerHTML = `
      <div class="fx-vignette"></div>
      <div class="fx-hit"></div>
      <div class="fx-gas"></div>
      <div id="fpv-reticle" style="display:${save.settings.cameraMode === 'first' ? 'block' : 'none'};"></div>

      <div class="hud-top-left">
        <div class="meter-row">
          <span class="meter-label">生命</span>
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
        <div class="status-pills" id="status-pills"></div>
      </div>

      <div class="hud-objectives" id="hud-objectives"></div>

      <div class="hud-top-center">
        <div class="countdown-box" id="countdown-box" style="display:none;"></div>
        <div class="waypoint-chip" id="waypoint-chip" style="display:none;"></div>
        <div class="banner-toast" id="banner-toast" style="display:none;"></div>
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
          <button class="btn btn-sm hud-interactive ${save.settings.cameraMode === 'first' ? 'btn-active' : ''}" id="btn-camera-mode" title="切换第一/第三人称 (V)">
            ${save.settings.cameraMode === 'first' ? '1P' : '3P'}
          </button>
          <button class="btn btn-sm hud-interactive ${save.settings.muted ? 'btn-active' : ''}" id="btn-quick-mute" title="静音切换">
            ${save.settings.muted ? '🔇' : '🔊'}
          </button>
          <button class="btn btn-sm hud-interactive" id="btn-pause">暂停</button>
        </div>
        <div class="minimap-wrap">
          <canvas id="minimap-canvas" width="252" height="184"></canvas>
        </div>
      </div>

      <button class="interact-prompt hud-interactive" id="interact-prompt" style="display:none;">
        <div class="interact-title" id="interact-title"></div>
        <div class="interact-action" id="interact-action"></div>
        <div class="interact-progress"><div id="interact-bar" style="width:0%"></div></div>
      </button>

      <div class="tutorial-card hud-interactive" id="tutorial-card" style="display:none;">
        <div class="tutorial-head">
          <span class="tutorial-step" id="tutorial-step">引导</span>
          <button class="tutorial-close" id="btn-dismiss-tutorial">关闭提示 ×</button>
        </div>
        <div id="tutorial-text"></div>
      </div>

      <div class="joystick-base" id="joystick-base">
        <div class="joystick-knob" id="joystick-knob"></div>
      </div>

      <div class="touch-actions hud-interactive">
        <button class="act-btn act-interact" id="btn-touch-interact">互动<small>E</small></button>
        <button class="act-btn" id="btn-touch-vault">翻越<small>Space</small></button>
        <button class="act-btn" id="btn-touch-crouch">蹲下<small>C</small></button>
        <button class="act-btn" id="btn-touch-sprint">奔跑<small>Shift</small></button>
      </div>

      <div class="desktop-hint">WASD 移动 · 拖拽鼠标旋转镜头 · V 切换视角 · Shift 奔跑 · Space 翻越 · C 蹲下隐蔽 · E 长按互动</div>
    `;

    this.root.appendChild(layer);

    this.fxHit = layer.querySelector('.fx-hit');
    this.fxGas = layer.querySelector('.fx-gas');
    this.fpvReticle = layer.querySelector('#fpv-reticle');
    this.hpFill = layer.querySelector('#hp-fill');
    this.hpVal = layer.querySelector('#hp-val');
    this.staminaFill = layer.querySelector('#stamina-fill');
    this.staminaVal = layer.querySelector('#stamina-val');
    this.momFill = layer.querySelector('#mom-fill');
    this.momVal = layer.querySelector('#mom-val');
    this.statusPills = layer.querySelector('#status-pills');
    this.objList = layer.querySelector('#hud-objectives');
    this.countdownEl = layer.querySelector('#countdown-box');
    this.waypointChip = layer.querySelector('#waypoint-chip');
    this.bannerEl = layer.querySelector('#banner-toast');
    this.starEls = Array.from(layer.querySelectorAll('#wanted-stars .star'));
    this.minimapCanvas = layer.querySelector('#minimap-canvas');
    this.interactWrap = layer.querySelector('#interact-prompt');
    this.interactTitle = layer.querySelector('#interact-title');
    this.interactAction = layer.querySelector('#interact-action');
    this.interactBar = layer.querySelector('#interact-bar');
    this.crouchBtn = layer.querySelector('#btn-touch-crouch');
    this.touchInteractBtn = layer.querySelector('#btn-touch-interact');
    this.tutorialCard = layer.querySelector('#tutorial-card');
    this.tutorialStepEl = layer.querySelector('#tutorial-step');
    this.tutorialTextEl = layer.querySelector('#tutorial-text');
    this.cameraModeBtn = layer.querySelector('#btn-camera-mode');
    this.quickMuteBtn = layer.querySelector('#btn-quick-mute');

    layer.querySelector('#btn-dismiss-tutorial')?.addEventListener('click', () => {
      this.tutorialDismissed = true;
      if (this.tutorialCard) this.tutorialCard.style.display = 'none';
    });

    const input = this.engine.getInputManager();
    input.bindJoystickElements(
      layer.querySelector('#joystick-base'),
      layer.querySelector('#joystick-knob'),
    );

    this.cameraModeBtn?.addEventListener('click', () => {
      this.engine.toggleCameraMode();
    });
    this.quickMuteBtn?.addEventListener('click', () => {
      const nextMuted = !this.engine.getSaveData().settings.muted;
      this.engine.setMuted(nextMuted);
    });
    layer.querySelector('#btn-pause')?.addEventListener('click', () => this.engine.setPaused(true));

    const bindHold = (el: HTMLElement | null, setter: (held: boolean) => void) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        el.classList.add('active');
        setter(true);
      });
      const release = () => {
        el.classList.remove('active');
        setter(false);
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    };

    bindHold(layer.querySelector('#btn-touch-sprint'), (h) => input.setTouchSprint(h));
    bindHold(this.touchInteractBtn, (h) => input.setTouchInteract(h));
    bindHold(this.interactWrap, (h) => input.setTouchInteract(h));

    layer.querySelector('#btn-touch-vault')?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      input.queueVault();
    });

    this.crouchBtn?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      input.toggleTouchCrouch();
      this.crouchBtn?.classList.toggle('active', input.isCrouchToggled());
    });
  }

  private buildPauseModal(save: SaveData, snap: HudSnapshot): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop hud-interactive';
    const q = save.settings.quality;
    const isOw = snap.entryMode === 'open_world';
    const todLabel = (t: HudSnapshot['timeOfDay']) =>
      t === 'morning' ? '清晨' : t === 'dusk' ? '黄昏' : '深夜';
    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="modal-title">已暂停</div>
        <div class="modal-sub">${isOw ? `开放世界 · ${snap.districtName}` : snap.chapter.title} · 估计帧率 ${snap.fpsEstimate} FPS</div>

        ${
          isOw
            ? `<div class="setting-row">
                <span>时段切换（光影 / 天空盒）</span>
                <button id="pause-time-btn" class="btn btn-sm btn-active">${todLabel(snap.timeOfDay)} → 切换</button>
              </div>`
            : ''
        }
        <div class="setting-row">
          <span>画质档位</span>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm ${q === 'low' ? 'btn-active' : ''}" data-q="low">低</button>
            <button class="btn btn-sm ${q === 'medium' ? 'btn-active' : ''}" data-q="medium">中</button>
            <button class="btn btn-sm ${q === 'high' ? 'btn-active' : ''}" data-q="high">高</button>
          </div>
        </div>
        <div class="setting-row">
          <span>视角模式</span>
          <button id="pause-cam-btn" class="btn btn-sm ${save.settings.cameraMode === 'first' ? 'btn-active' : ''}">
            ${save.settings.cameraMode === 'first' ? '第一人称' : '第三人称'}
          </button>
        </div>
        <div class="setting-row">
          <span>视角晃动（防眩晕）</span>
          <button id="pause-bob-btn" class="btn btn-sm ${save.settings.headBob ? 'btn-active' : ''}">
            ${save.settings.headBob ? '已开启' : '已关闭'}
          </button>
        </div>
        <div class="setting-row">
          <span>镜头灵敏度</span>
          <input id="sens-slider" type="range" min="0.4" max="2.2" step="0.1" value="${save.settings.sensitivity}" />
        </div>
        <div class="setting-row">
          <span>音效</span>
          <button id="pause-mute-btn" class="btn btn-sm ${save.settings.muted ? 'btn-active' : ''}">
            ${save.settings.muted ? '已静音' : '开启中'}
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
          <span>震动反馈 <small style="opacity:0.6;font-size:10px;">(Android 支持，iOS 暂不支持)</small></span>
          <button id="pause-haptics-btn" class="btn btn-sm ${save.settings.haptics ? 'btn-active' : ''}">
            ${save.settings.haptics ? '已开启' : '已关闭'}
          </button>
        </div>

        <div class="modal-actions">
          <button id="btn-back-title" class="btn">返回主菜单</button>
          <button id="btn-restart-ch" class="btn">${isOw ? '回到安全屋' : '重玩本关'}</button>
          <button id="btn-resume" class="btn btn-primary">继续游戏</button>
        </div>
      </div>
    `;

    backdrop.querySelector('#pause-time-btn')?.addEventListener('click', (e) => {
      const next = this.engine.cycleOpenWorldTimeOfDay();
      (e.currentTarget as HTMLButtonElement).textContent = `${todLabel(next)} → 切换`;
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.applyQuality(btn.dataset.q as QualityTier);
        backdrop.querySelectorAll('[data-q]').forEach((b) => b.classList.remove('btn-active'));
        btn.classList.add('btn-active');
      });
    });
    backdrop.querySelector('#pause-cam-btn')?.addEventListener('click', (e) => {
      const next = this.engine.getSaveData().settings.cameraMode === 'first' ? 'third' : 'first';
      this.engine.setCameraMode(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next === 'first' ? '第一人称' : '第三人称';
      b.classList.toggle('btn-active', next === 'first');
    });
    backdrop.querySelector('#pause-bob-btn')?.addEventListener('click', (e) => {
      const next = !this.engine.getSaveData().settings.headBob;
      this.engine.setHeadBob(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next ? '已开启' : '已关闭';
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
      b.textContent = next ? '已静音' : '开启中';
      b.classList.toggle('btn-active', next);
    });
    backdrop.querySelector('#pause-haptics-btn')?.addEventListener('click', (e) => {
      const next = !this.engine.getSaveData().settings.haptics;
      this.engine.setHaptics(next);
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = next ? '已开启' : '已关闭';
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

  private buildEndingModal(snap: HudSnapshot, _save: SaveData): void {
    if (!snap.ending) return;
    const { info, momentum, elapsedSeconds, maxWanted, tankEvadeSeconds, isNewBest } = snap.ending;
    const nextId = info.type === 'arrested' ? null : getNextChapterId(snap.chapter.id);

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop hud-interactive';
    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="title-kicker">${isNewBest ? '新纪录 · 已自动存档' : '已自动存档'}</div>
        <div class="modal-title">${info.title}</div>
        <div class="modal-sub">${info.subtitle}<br/>${info.detail}</div>

        <div class="stat-grid">
          <div class="stat-box">
            <div class="stat-label">本关声势值</div>
            <div class="stat-value">${momentum}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">本关用时</div>
            <div class="stat-value">${formatTime(elapsedSeconds)}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">最高通缉等级</div>
            <div class="stat-value">${maxWanted} 级</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">坦克追击周旋</div>
            <div class="stat-value">${Math.floor(tankEvadeSeconds)}s</div>
          </div>
        </div>

        <div class="modal-actions">
          <button id="end-title-btn" class="btn">返回选关</button>
          <button id="end-retry-btn" class="btn">重玩本关</button>
          ${nextId ? `<button id="end-next-btn" class="btn btn-primary">进入下一关</button>` : ''}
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

  private updateTitleProgress(snap: HudSnapshot): void {
    if (!this.titleAssetProgressEl) return;
    const { loaded, total } = snap.assetProgress;
    let text = '';
    if (total > 0 && loaded < total) {
      const pct = Math.min(99, Math.round((loaded / total) * 100));
      text = ` · 素材加载中 ${loaded}/${total} (${pct}%)`;
    } else if (total > 0) {
      text = ' · 素材已就绪';
    }
    if (text !== this.lastAssetProgressText) {
      this.lastAssetProgressText = text;
      this.titleAssetProgressEl.textContent = text;
    }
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

    if (snap.cameraMode !== this.lastCameraMode) {
      this.lastCameraMode = snap.cameraMode;
      const isFpv = snap.cameraMode === 'first';
      if (this.cameraModeBtn) {
        this.cameraModeBtn.textContent = isFpv ? '1P' : '3P';
        this.cameraModeBtn.classList.toggle('btn-active', isFpv);
      }
      if (this.fpvReticle) {
        this.fpvReticle.style.display = isFpv ? 'block' : 'none';
      }
    }

    if (this.crouchBtn) {
      this.crouchBtn.classList.toggle('active', snap.isCrouching);
    }

    if (this.statusPills) {
      const pills: string[] = [];
      if (snap.entryMode === 'open_world') {
        pills.push(`<span class="pill pill-stealth">${snap.districtName}</span>`);
      }
      if (snap.vehicleKind === 'van') pills.push('<span class="pill pill-stealth">货运厢车 · 载货不减速</span>');
      else if (snap.isRidingBike) pills.push('<span class="pill pill-stealth">骑行中 · 移速提升/减伤</span>');
      if (snap.isInUnderpass) pills.push('<span class="pill pill-stealth">地下通道 · 隐蔽</span>');
      else if (snap.isHiddenInCrowd) pills.push('<span class="pill pill-stealth">人群隐蔽中</span>');
      if (snap.disguiseActive) pills.push('<span class="pill pill-stealth">市民外套伪装</span>');
      if (snap.isCarryingSupply) pills.push(snap.vehicleKind === 'van' ? '<span class="pill pill-warn">车厢载有物资</span>' : snap.isRidingBike ? '<span class="pill pill-warn">后座载有物资</span>' : '<span class="pill pill-warn">搬运物资（减速）</span>');
      if (snap.isInTearGas) pills.push('<span class="pill pill-danger">催泪瓦斯影响</span>');
      if (snap.isBlackout) pills.push('<span class="pill pill-danger">广场熄灯</span>');
      const pillsHtml = pills.join('');
      if (pillsHtml !== this.lastPillsHtml) {
        this.lastPillsHtml = pillsHtml;
        this.statusPills.innerHTML = pillsHtml;
      }
    }

    if (this.touchInteractBtn) {
      const btnHtml =
        snap.prompt?.kind === 'bicycle' || snap.prompt?.kind === 'van'
          ? '上车<small>E</small>'
          : snap.isRidingBike && !snap.prompt
            ? '下车<small>E</small>'
            : '互动<small>E</small>';
      if (btnHtml !== this.lastInteractBtnHtml) {
        this.lastInteractBtnHtml = btnHtml;
        this.touchInteractBtn.innerHTML = btnHtml;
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

    if (this.countdownEl) {
      const text = snap.survivalRemaining !== null ? `撑过封锁倒计时 ${Math.ceil(snap.survivalRemaining)}s` : '';
      if (text !== this.lastCountdownText) {
        this.lastCountdownText = text;
        if (text) {
          this.countdownEl.style.display = 'block';
          this.countdownEl.textContent = text;
        } else {
          this.countdownEl.style.display = 'none';
        }
      }
    }

    if (this.waypointChip) {
      const text = snap.waypoint ? `目标：${snap.waypoint.label} · ${snap.waypoint.distance}m` : '';
      if (text !== this.lastWaypointText) {
        this.lastWaypointText = text;
        if (text) {
          this.waypointChip.style.display = 'block';
          this.waypointChip.textContent = text;
        } else {
          this.waypointChip.style.display = 'none';
        }
      }
    }

    if (this.tutorialCard && this.tutorialStepEl && this.tutorialTextEl) {
      const show = !this.tutorialDismissed && Boolean(snap.tutorialHint) && !snap.prompt;
      const key = show && snap.tutorialHint ? `${snap.tutorialHint.step}|${snap.tutorialHint.text}` : '';
      if (key !== this.lastTutorialKey) {
        this.lastTutorialKey = key;
        if (show && snap.tutorialHint) {
          this.tutorialCard.style.display = 'block';
          this.tutorialStepEl.textContent = snap.tutorialHint.step;
          this.tutorialTextEl.textContent = snap.tutorialHint.text;
        } else {
          this.tutorialCard.style.display = 'none';
        }
      }
    }

    if (this.bannerEl) {
      const text = snap.statusBanner ?? '';
      if (text !== this.lastBannerText) {
        this.lastBannerText = text;
        if (text) {
          this.bannerEl.style.display = 'block';
          this.bannerEl.textContent = text;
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
          this.interactAction.textContent = `${snap.prompt.actionLabel} [E]`;
          this.interactBar.style.width = `${pct}%`;
          this.touchInteractBtn?.classList.toggle('radical', snap.prompt.isRadical);
        }
      } else if (this.lastPromptKey !== '') {
        this.lastPromptKey = '';
        this.interactWrap.style.display = 'none';
        this.touchInteractBtn?.classList.remove('radical');
      }
    }

    if (this.minimapCanvas) {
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
