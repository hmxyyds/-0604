import * as THREE from 'three';
import type {
  CameraMode,
  ChapterDef,
  ChapterId,
  DistrictId,
  EndingType,
  GameEntryMode,
  GameMode,
  HudPrompt,
  HudSnapshot,
  MinimapEntity,
  MissionDef,
  QualityTier,
  SaveData,
  ThreatArc,
  TimeOfDay,
  VehicleKind,
  WantedLevel,
  WorldInteractableState,
} from '../types.ts';
import { getAssetLoadProgress, preloadHeroModels } from './assets.ts';
import { SoundEngine } from './audio.ts';
import { FollowCameraController } from './camera.ts';
import { CHAPTER_MAP, ENDINGS } from './chapters.ts';
import { getCinemaLoadStatus } from './cinemaAssets.ts';
import { type CinemaPostPipeline, createCinemaPostPipeline, isSoftwareWebGL } from './cinemaPost.ts';
import { FirstPersonRig } from './fpvRig.ts';
import {
  DynamicResolutionController,
  bearingToStereoPan,
  computeRelativeBearing,
  isInViewCone,
} from './spatialOptimizer.ts';
import {
  APC_STOP_POINTS,
  BIKE_CONSTANTS,
  ENEMY_CONSTANTS,
  GUARD_PATROL_ROUTES,
  INITIAL_BARRICADES,
  INTERACTABLES,
  PLAYER_CONSTANTS,
  ROAD_BOUNDS,
  SAFE_ZONES,
  STATIC_COLLIDERS,
  TANK_PATROL_WAYPOINTS,
  VAN_CONSTANTS,
  WANTED_CONSTANTS,
  WORLD_BOUNDS,
} from './constants.ts';
import {
  OPEN_WORLD_BICYCLE_SPAWNS,
  OPEN_WORLD_BOUNDS,
  OPEN_WORLD_COLLIDERS,
  OPEN_WORLD_GUARD_ROUTES,
  OPEN_WORLD_HUTONG_REGIONS,
  OPEN_WORLD_ROAD,
  OPEN_WORLD_SAFEHOUSES,
  OPEN_WORLD_VAN_SPAWNS,
  getDistrictAt,
  getDistrictById,
} from './districts.ts';
import { disposeProceduralTree } from './disposal.ts';
import {
  type BicycleRig,
  type GltfApcController,
  type GltfHumanController,
  type GltfTankController,
  type VanRig,
  createBicycleRig,
  createVanRig,
  stepGltfHuman,
  upgradeApcWithGlb,
  upgradeBicycleWithGlb,
  upgradeHumanWithGlb,
  upgradeTankWithGlb,
  upgradeVanWithGlb,
} from './glbRigs.ts';
import { buildChapterObjectives, computeChapterGuidance } from './guidance.ts';
import { HapticsEngine } from './haptics.ts';
import { InputManager } from './input.ts';
import { MAIN_MISSION_IDS, OPEN_WORLD_MISSIONS } from './missions.ts';
import {
  type ApcRig,
  type ArticulatedHuman,
  type TankRig,
  animateHuman,
  createApcRig,
  createHumanRig,
  createTankRig,
} from './models.ts';
import {
  distance2D,
  findNearestVaultableBarricade,
  getGroundHeight,
  hasLineOfSight,
  isInHutong,
  resolveCircleCollisions,
} from './physics.ts';
import {
  clearSave,
  hasExistingProgress,
  hasOpenWorldProgress,
  loadSave,
  recordChapterOutcome,
  saveGame,
  updateOpenWorld,
  updateSettings,
} from './save.ts';
import { type ProceduralTextureSet, createProceduralTextures } from './textures.ts';
import {
  type WantedState,
  applyWantedDelta,
  createWantedState,
  stepWanted,
} from './wanted.ts';
import { type WorldHandles, buildWorld } from './world.ts';

interface GuardAgent {
  id: string;
  role: 'guard' | 'baton';
  rig: ArticulatedHuman;
  gltfCtrl: GltfHumanController | null;
  x: number;
  z: number;
  yaw: number;
  route: Array<{ x: number; z: number }>;
  routeIdx: number;
  alerted: boolean;
  hitCooldown: number;
  lastKnownX: number;
  lastKnownZ: number;
}

interface ApcAgent {
  id: string;
  rig: ApcRig;
  gltfCtrl: GltfApcController | null;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  gasCooldown: number;
}

interface TankAgent {
  id: string;
  rig: TankRig;
  gltfCtrl: GltfTankController | null;
  x: number;
  z: number;
  yaw: number;
  turretYaw: number;
  waypointIdx: number;
  blastCooldown: number;
  activeWarning: {
    x: number;
    z: number;
    elapsed: number;
    duration: number;
    radius: number;
    mesh: THREE.Mesh;
    ring: THREE.Mesh;
  } | null;
}

interface BicycleAgent {
  id: string;
  rig: BicycleRig;
  x: number;
  z: number;
  yaw: number;
  wheelAngle: number;
}

interface VanAgent {
  id: string;
  rig: VanRig;
  x: number;
  z: number;
  yaw: number;
  wheelAngle: number;
}

interface GasCloud {
  x: number;
  z: number;
  radius: number;
  age: number;
  maxAge: number;
  group: THREE.Group;
}

interface DebrisBurst {
  group: THREE.Group;
  velocities: THREE.Vector3[];
  age: number;
}

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private post: CinemaPostPipeline;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private world: WorldHandles;
  private sound: SoundEngine;
  private haptics: HapticsEngine;
  private input: InputManager;
  private saveData: SaveData;
  private onHudUpdate: (snapshot: HudSnapshot, save: SaveData) => void;

  private mode: GameMode = 'title';
  private entryMode: GameEntryMode = 'classic';
  private chapter: ChapterDef = CHAPTER_MAP['chapter-1'];
  private wanted: WantedState = createWantedState(0, 0);

  // Open-world state
  private currentDistrictId: DistrictId = 'square';
  private activeMissionId: string | null = null;
  private activeMissionStepIdx = 0;
  private openWorldTimeOfDay: TimeOfDay = 'morning';
  private owBeaconGroup = new THREE.Group();

  // Player state
  private playerRig: ArticulatedHuman;
  private studentGltf: GltfHumanController | null = null;
  private playerX = -16;
  private playerZ = 16;
  private playerYaw = Math.PI;
  private playerSpeed = 0;
  private bikeLean = 0;
  private hp: number = PLAYER_CONSTANTS.maxHp;
  private stamina: number = PLAYER_CONSTANTS.maxStamina;
  private carryingSupply = false;
  private mountedBikeId: string | null = null;
  private mountedVehicleKind: VehicleKind | null = null;
  private prevInteractHeld = false;
  private disguiseTimer = 0;
  private hitFlash = 0;
  private gasIntensity = 0;
  private shakeIntensity = 0;
  private spawnGraceTimer = 0;
  private waypointArrow: THREE.Mesh;
  private sceneGeneration = 0;

  // Vault state
  private vaultTimer = 0;
  private vaultStartX = 0;
  private vaultStartZ = 0;
  private vaultEndX = 0;
  private vaultEndZ = 0;

  // Camera orbit controller
  private followCam = new FollowCameraController();
  private fpvRig = new FirstPersonRig();
  private drs = new DynamicResolutionController(1.5, 1.25, 2.0);
  private lastPlayerYaw = Math.PI;
  private smoothTurnRate = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private pendingZoom = 0;

  // Mission & world dynamic states
  private momentum = 0;
  private elapsedSeconds = 0;
  private tankEvadeSeconds = 0;
  private survivalRemaining: number | null = null;
  private postersDone = 0;
  private suppliesDelivered = 0;
  private barricadeBurned = false;
  private blackoutActive = false;
  private crushedBarricadeIds = new Set<string>();
  private flameObjects: THREE.Object3D[] = [];
  private interactStates: WorldInteractableState[] = [];
  private activeHoldId: string | null = null;
  private activeHoldProgress = 0;
  private statusBanner: string | null = null;
  private statusBannerTimer = 0;
  private endingState: HudSnapshot['ending'] = null;

  // Entities
  private guards: GuardAgent[] = [];
  private apcs: ApcAgent[] = [];
  private tanks: TankAgent[] = [];
  private bicycles: BicycleAgent[] = [];
  private vans: VanAgent[] = [];
  private gasClouds: GasCloud[] = [];
  private debrisBursts: DebrisBurst[] = [];
  private entityLayer = new THREE.Group();

  // Loop timing
  private rafId = 0;
  private lastFrameMs = 0;
  private simTime = 0;
  private lastHudPush = 0;
  private lastTitleRenderMs = -1;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsEstimate = 60;
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snapshot: HudSnapshot, save: SaveData) => void,
  ) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;
    this.saveData = loadSave();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.08, 320);
    this.camera.add(this.fpvRig.root);
    this.scene.add(this.camera);

    this.textures = createProceduralTextures();
    // Kick off hero models first (student/guard/tank/bicycle) so player appears ASAP
    void preloadHeroModels();
    this.world = buildWorld(this.scene, this.textures, this.renderer);
    this.post = createCinemaPostPipeline(this.renderer, this.scene, this.camera);
    this.scene.add(this.entityLayer);
    this.scene.add(this.owBeaconGroup);

    this.sound = new SoundEngine(
      this.saveData.settings.muted,
      this.saveData.settings.sfxVolume,
      this.saveData.settings.ambienceVolume,
    );
    this.haptics = new HapticsEngine(this.saveData.settings.haptics);
    this.input = new InputManager(canvas, () => this.sound.unlock());
    this.input.setSensitivity(this.saveData.settings.sensitivity);
    this.input.setActive(false);

    this.playerRig = createHumanRig('student', this.textures.contactShadow);
    this.scene.add(this.playerRig.group);

    // Subtle 3D ground chevron arrow guiding the player toward the active objective
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, -0.58);
    arrowShape.lineTo(0.36, 0.24);
    arrowShape.lineTo(0, 0.02);
    arrowShape.lineTo(-0.36, 0.24);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(Math.PI / 2);
    this.waypointArrow = new THREE.Mesh(
      arrowGeo,
      new THREE.MeshBasicMaterial({
        color: 0xeeb84b,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.waypointArrow.position.set(0, 0.14, 0);
    this.waypointArrow.visible = false;
    this.scene.add(this.waypointArrow);
    void upgradeHumanWithGlb(this.playerRig, 'student').then((ctrl) => {
      if (!ctrl || this.disposed) return;
      this.studentGltf = ctrl;
    });

    this.applyQuality('high');
    this.chapter = CHAPTER_MAP[this.saveData.lastChapterId] ?? CHAPTER_MAP['chapter-1'];
    this.loadChapterScene(this.chapter, 'title');
    this.syncTimeOfDay('morning', false);

    this.handleResize();
    window.addEventListener('resize', this.handleResize);

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  public getInputManager(): InputManager {
    return this.input;
  }

  public getSaveData(): SaveData {
    return this.saveData;
  }

  public startChapter(chapterId: ChapterId): void {
    this.sound.unlock();
    const def = CHAPTER_MAP[chapterId];
    if (!def) return;
    this.entryMode = 'classic';
    this.activeMissionId = null;
    this.activeMissionStepIdx = 0;
    this.world.setOpenWorldMode(false);
    this.chapter = def;
    this.saveData = { ...this.saveData, lastChapterId: chapterId };
    saveGame(this.saveData);
    this.loadChapterScene(def, 'playing');
    this.world.startCinemaStreaming();
    this.showBanner(def.title, 2.2);
    this.pushHud(true);
  }

  public startOpenWorld(): void {
    this.sound.unlock();
    this.entryMode = 'open_world';
    this.openWorldTimeOfDay = this.saveData.openWorld.activeTimeOfDay;
    this.world.setOpenWorldMode(true);
    this.loadOpenWorldScene();
    this.world.startCinemaStreaming();
    this.showBanner('中心广场', 1.8);
    this.pushHud(true);
  }

  public openPrologue(resetFirst = false): void {
    this.sound.unlock();
    if (resetFirst) {
      this.saveData = clearSave();
      this.input.setSensitivity(this.saveData.settings.sensitivity);
      this.sound.setMuted(this.saveData.settings.muted);
      this.sound.setVolumes(this.saveData.settings.sfxVolume, this.saveData.settings.ambienceVolume);
      this.haptics.setEnabled(this.saveData.settings.haptics);
      this.followCam.setMode(this.saveData.settings.cameraMode, this.playerYaw);
      this.applyQuality('high');
    }
    this.mode = 'prologue';
    this.input.setActive(false);
    this.sound.updateTankRumble(null, false);
    // Start buffering hero + cinema packs immediately while the player reads the prologue
    void preloadHeroModels();
    this.world.startCinemaStreaming();
    this.pushHud(true);
  }

  public enterGameFromPrologue(): void {
    this.startOpenWorld();
  }

  public continueFromSave(): void {
    this.sound.unlock();
    if (!hasExistingProgress(this.saveData)) {
      this.openPrologue(false);
      return;
    }
    if (hasOpenWorldProgress(this.saveData)) {
      this.startOpenWorld();
    } else {
      this.startChapter(this.saveData.lastChapterId);
    }
  }

  public cycleOpenWorldTimeOfDay(): TimeOfDay {
    const order: TimeOfDay[] = ['morning', 'dusk', 'night'];
    const next = order[(order.indexOf(this.openWorldTimeOfDay) + 1) % order.length];
    this.openWorldTimeOfDay = next;
    this.saveData = updateOpenWorld(this.saveData, { activeTimeOfDay: next });
    saveGame(this.saveData);
    this.syncTimeOfDay(next, this.blackoutActive);
    const label = next === 'morning' ? '清晨' : next === 'dusk' ? '黄昏' : '深夜';
    this.showBanner(`已切换时段：${label}`, 2.0);
    this.pushHud(true);
    return next;
  }

  public returnToSafehouse(): void {
    if (this.entryMode !== 'open_world') return;
    const sp = this.saveData.openWorld.safehousePos;
    this.hp = PLAYER_CONSTANTS.maxHp;
    this.stamina = PLAYER_CONSTANTS.maxStamina;
    this.playerX = sp.x;
    this.playerZ = sp.z;
    this.mountedBikeId = null;
    this.mountedVehicleKind = null;
    this.carryingSupply = false;
    this.playerRig.carryPack.visible = false;
    this.bikeLean = 0;
    this.playerSpeed = 0;
    this.playerRig.group.position.set(this.playerX, getGroundHeight(this.playerX, this.playerZ), this.playerZ);
    this.playerRig.group.rotation.set(0, Math.PI, 0);
    this.syncPlayerVisibility();
    this.followCam.reset(Math.PI, 0.42, 9.8);
    this.followCam.setMode(this.saveData.settings.cameraMode, this.playerYaw);
    this.wanted = createWantedState(0, 0);
    this.survivalRemaining = null;
    this.mode = 'playing';
    this.input.setActive(true);
    this.world.updateShadowFocus(this.playerX, this.playerZ);
    this.world.updateOpenWorldCulling(this.playerX, this.playerZ);
    const label = sp.x < 0 ? '西胡同四合院安全屋' : '东街后巷安全屋';
    this.sound.playChime(true);
    this.showBanner(`已返回${label} · 生命回满 / 通缉清除`, 3.0);
    this.pushHud(true);
  }

  public setPaused(paused: boolean): void {
    if (this.mode !== 'playing' && this.mode !== 'paused') return;
    this.mode = paused ? 'paused' : 'playing';
    this.input.setActive(!paused);
    if (paused) {
      this.sound.updateTankRumble(null, false);
    }
    this.pushHud(true);
  }

  public returnToTitle(): void {
    this.mode = 'title';
    this.entryMode = 'classic';
    this.activeMissionId = null;
    this.world.setOpenWorldMode(false);
    this.owBeaconGroup.clear();
    this.playerRig.group.visible = true;
    this.input.setActive(false);
    this.sound.updateTankRumble(null, false);
    this.endingState = null;
    this.syncTimeOfDay('morning', false);
    this.pushHud(true);
  }

  private syncTimeOfDay(tod: TimeOfDay, blackout: boolean): void {
    this.world.applyTimeOfDay(tod, blackout);
    this.post.setTimeOfDay(tod, blackout);
  }

  public applyQuality(tier: QualityTier): void {
    const sw = isSoftwareWebGL(this.renderer);
    const pixelRatioCap = sw ? 1.0 : tier === 'high' ? 2.0 : tier === 'medium' ? 1.5 : 1.0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    this.renderer.shadowMap.enabled = tier !== 'low';
    this.world.applyQuality(tier);
    this.post.setEnabled(!sw && tier !== 'low');
    this.saveData = updateSettings(this.saveData, { quality: tier });
    saveGame(this.saveData);
    this.handleResize();
  }

  public setSensitivity(sens: number): void {
    this.saveData = updateSettings(this.saveData, { sensitivity: sens });
    this.input.setSensitivity(this.saveData.settings.sensitivity);
    saveGame(this.saveData);
  }

  public setMuted(muted: boolean): void {
    this.sound.unlock();
    this.sound.setMuted(muted);
    this.saveData = updateSettings(this.saveData, { muted });
    saveGame(this.saveData);
  }

  public setSfxVolume(volume: number): void {
    this.sound.unlock();
    this.saveData = updateSettings(this.saveData, { sfxVolume: volume });
    this.sound.setVolumes(this.saveData.settings.sfxVolume, this.saveData.settings.ambienceVolume);
    saveGame(this.saveData);
  }

  public setAmbienceVolume(volume: number): void {
    this.sound.unlock();
    this.saveData = updateSettings(this.saveData, { ambienceVolume: volume });
    this.sound.setVolumes(this.saveData.settings.sfxVolume, this.saveData.settings.ambienceVolume);
    saveGame(this.saveData);
  }

  public setHaptics(enabled: boolean): void {
    this.saveData = updateSettings(this.saveData, { haptics: enabled });
    this.haptics.setEnabled(enabled);
    if (enabled) this.haptics.light();
    saveGame(this.saveData);
  }

  private syncPlayerVisibility(): void {
    const isPlayingOrPaused = this.mode === 'playing' || this.mode === 'paused';
    this.playerRig.group.visible = !isPlayingOrPaused && this.mountedVehicleKind !== 'van';
  }

  public setCameraMode(_mode: CameraMode): void {
    this.saveData = updateSettings(this.saveData, { cameraMode: 'first' });
    this.followCam.setMode('first', this.playerYaw);
    this.syncPlayerVisibility();
    saveGame(this.saveData);
    this.pushHud(true);
  }

  public setHeadBob(enabled: boolean): void {
    this.saveData = updateSettings(this.saveData, { headBob: enabled });
    saveGame(this.saveData);
    this.pushHud(true);
  }

  public resetSaveData(): SaveData {
    this.saveData = clearSave();
    this.input.setSensitivity(this.saveData.settings.sensitivity);
    this.sound.setMuted(this.saveData.settings.muted);
    this.sound.setVolumes(this.saveData.settings.sfxVolume, this.saveData.settings.ambienceVolume);
    this.haptics.setEnabled(this.saveData.settings.haptics);
    this.followCam.setMode(this.saveData.settings.cameraMode, this.playerYaw);
    this.syncPlayerVisibility();
    this.applyQuality('high');
    this.pushHud(true);
    return this.saveData;
  }

  private handleResize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h, this.renderer.getPixelRatio());
  };

  private clearDynamicEntities(): void {
    this.sceneGeneration++;
    for (const g of this.gasClouds) {
      disposeProceduralTree(g.group);
    }
    for (const b of this.debrisBursts) {
      disposeProceduralTree(b.group);
    }
    for (const tk of this.tanks) {
      if (tk.activeWarning) {
        disposeProceduralTree(tk.activeWarning.mesh);
        disposeProceduralTree(tk.activeWarning.ring);
        tk.activeWarning = null;
      }
    }
    while (this.owBeaconGroup.children.length > 0) {
      const ch = this.owBeaconGroup.children[0];
      disposeProceduralTree(ch);
      this.owBeaconGroup.remove(ch);
    }
    this.guards = [];
    this.apcs = [];
    this.tanks = [];
    this.bicycles = [];
    this.vans = [];
    this.gasClouds = [];
    this.debrisBursts = [];
    this.mountedBikeId = null;
    this.mountedVehicleKind = null;
    this.playerRig.group.visible = true;
    while (this.entityLayer.children.length > 0) {
      this.entityLayer.remove(this.entityLayer.children[0]);
    }
    for (const f of this.flameObjects) {
      disposeProceduralTree(f);
      this.world.root.remove(f);
    }
    this.flameObjects = [];
  }

  private getActiveMission(): MissionDef | null {
    if (!this.activeMissionId) return null;
    return OPEN_WORLD_MISSIONS.find((m) => m.id === this.activeMissionId) ?? null;
  }

  private getNextMainMission(): MissionDef | null {
    const done = new Set(this.saveData.openWorld.completedMissions);
    return OPEN_WORLD_MISSIONS.find((m) => m.category === 'main' && !done.has(m.id)) ?? null;
  }

  private rebuildOpenWorldBeacons(): void {
    while (this.owBeaconGroup.children.length > 0) {
      const ch = this.owBeaconGroup.children[0];
      disposeProceduralTree(ch);
      this.owBeaconGroup.remove(ch);
    }
    if (this.entryMode !== 'open_world') return;

    const addBeacon = (x: number, z: number, color: number) => {
      const grp = new THREE.Group();
      grp.position.set(x, 0.08, z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.4, 2.05, 28),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.85, 28, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.36,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      beam.position.y = 14;
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.14, 28, 8, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xfff3c4,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      core.position.y = 14;
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.55, 0),
        new THREE.MeshBasicMaterial({ color: 0xffe07d, fog: false }),
      );
      diamond.position.y = 3.6;
      grp.add(ring, beam, core, diamond);
      this.owBeaconGroup.add(grp);
    };

    for (const st of this.interactStates) {
      if (st.completed) continue;
      if (st.def.kind === 'mission_pickup' || st.def.kind === 'mission_drop' || st.def.kind === 'mission_beacon' || st.def.kind === 'poster') {
        addBeacon(st.def.x, st.def.z, 0xf2b949);
      }
    }
  }

  private refreshOpenWorldInteractables(): void {
    const base: WorldInteractableState[] = [
      ...INTERACTABLES.filter((i) => i.kind === 'jacket_swap' || i.kind === 'speech'),
      ...OPEN_WORLD_SAFEHOUSES,
    ].map((i) => ({ def: i, completed: false, cooldown: 0 }));

    const active = this.getActiveMission();
    if (active) {
      const step = active.steps[this.activeMissionStepIdx];
      if (step) {
        const kind =
          step.kind === 'pickup'
            ? 'mission_pickup'
            : step.kind === 'drop'
              ? 'mission_drop'
              : step.kind === 'poster'
                ? 'poster'
                : 'mission_beacon';
        base.push({
          def: {
            id: `ow-step-${active.id}-${this.activeMissionStepIdx}`,
            label: `${active.title} · ${step.label}`,
            actionLabel: step.kind === 'pickup' ? '长按提取物资' : step.kind === 'drop' ? '长按交付' : step.kind === 'poster' ? '长按张贴' : '长按联络',
            kind,
            x: step.x,
            z: step.z,
            radius: step.radius,
            holdSeconds: step.holdSeconds,
            oneTime: true,
            missionId: active.id,
          },
          completed: false,
          cooldown: 0,
        });
      }
    } else {
      const nextMain = this.getNextMainMission();
      if (nextMain && nextMain.steps[0]) {
        const st0 = nextMain.steps[0];
        base.push({
          def: {
            id: `ow-start-${nextMain.id}`,
            label: nextMain.title,
            actionLabel: '长按接取主线任务',
            kind: 'mission_beacon',
            x: st0.x,
            z: st0.z,
            radius: Math.max(4.0, st0.radius),
            holdSeconds: 0.9,
            oneTime: true,
            missionId: nextMain.id,
          },
          completed: false,
          cooldown: 0,
        });
      }
      // Always expose 2 repeatable side quest beacons in Open World
      for (const sq of OPEN_WORLD_MISSIONS.filter((m) => m.category === 'side')) {
        const s0 = sq.steps[0];
        base.push({
          def: {
            id: `ow-side-${sq.id}`,
            label: sq.title,
            actionLabel: '长按接取支线',
            kind: 'mission_beacon',
            x: s0.x,
            z: s0.z,
            radius: 4.0,
            holdSeconds: 0.85,
            oneTime: true,
            missionId: sq.id,
          },
          completed: false,
          cooldown: 0,
        });
      }
    }

    this.interactStates = base;
    this.world.interactableMarkers.forEach((m, id) => {
      m.group.visible = this.interactStates.some((st) => st.def.id === id);
    });
    this.rebuildOpenWorldBeacons();
  }

  private loadOpenWorldScene(): void {
    this.clearDynamicEntities();
    this.world.resetBarricades();
    this.crushedBarricadeIds.clear();

    this.mode = 'playing';
    this.input.setActive(true);
    this.input.resetCrouch();

    const firstVisit =
      this.saveData.openWorld.completedMissions.length === 0 &&
      this.saveData.openWorld.sideQuestsDone === 0 &&
      this.saveData.openWorld.discoveredDistricts.length <= 1;
    const spawn = firstVisit ? { x: -16, z: 16 } : this.saveData.openWorld.safehousePos;
    this.playerX = spawn.x;
    this.playerZ = spawn.z;
    this.playerYaw = Math.PI;
    this.followCam.reset(this.playerYaw, 0.42, 9.8);
    this.followCam.setMode(this.saveData.settings.cameraMode, this.playerYaw);
    this.syncPlayerVisibility();
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pendingZoom = 0;
    this.bikeLean = 0;
    this.playerSpeed = 0;
    this.playerRig.group.position.set(this.playerX, 0, this.playerZ);
    this.playerRig.group.rotation.set(0, this.playerYaw, 0);
    this.playerRig.shirtMat.color.setHex(0xd9d4c7);
    this.playerRig.carryPack.visible = false;
    this.prevInteractHeld = false;
    this.currentDistrictId = getDistrictAt(this.playerX, this.playerZ).id;
    this.world.updateShadowFocus(this.playerX, this.playerZ);
    this.world.updateOpenWorldCulling(this.playerX, this.playerZ);

    this.hp = PLAYER_CONSTANTS.maxHp;
    this.stamina = PLAYER_CONSTANTS.maxStamina;
    this.carryingSupply = false;
    this.disguiseTimer = 0;
    this.hitFlash = 0;
    this.gasIntensity = 0;
    this.shakeIntensity = 0;
    this.vaultTimer = 0;
    this.spawnGraceTimer = 2.0;

    this.wanted = createWantedState(0, 0);
    this.momentum = this.saveData.openWorld.openWorldMomentum;
    this.elapsedSeconds = 0;
    this.tankEvadeSeconds = 0;
    this.survivalRemaining = null;
    this.postersDone = 0;
    this.suppliesDelivered = 0;
    this.barricadeBurned = false;
    this.blackoutActive = false;
    this.activeHoldId = null;
    this.activeHoldProgress = 0;
    this.endingState = null;

    // Auto-select the next uncompleted main mission as active beacon!
    const nextMain = this.getNextMainMission();
    this.activeMissionId = nextMain?.id ?? null;
    this.activeMissionStepIdx = 0;

    this.syncTimeOfDay(this.openWorldTimeOfDay, false);
    this.refreshOpenWorldInteractables();

    // Populate open-world patrols across all districts (light count for smooth mobile FPS)
    const allRoutes = [...GUARD_PATROL_ROUTES.slice(0, 3), ...OPEN_WORLD_GUARD_ROUTES];
    allRoutes.forEach((route, i) => {
      this.spawnGuard(i >= 5 ? 'baton' : 'guard', route, i);
    });
    this.spawnApc(-42, OPEN_WORLD_ROAD.centerZ, -20, OPEN_WORLD_ROAD.centerZ, 0);
    this.spawnApc(42, OPEN_WORLD_ROAD.centerZ, 20, OPEN_WORLD_ROAD.centerZ, 1);

    OPEN_WORLD_BICYCLE_SPAWNS.forEach((pt, idx) => {
      this.spawnBicycle(pt.x, pt.z, idx === 0 ? Math.PI : 0, idx);
    });
    OPEN_WORLD_VAN_SPAWNS.forEach((pt, idx) => {
      this.spawnVan(pt.x, pt.z, idx === 0 ? Math.PI / 2 : 0, idx);
    });
  }

  private loadChapterScene(def: ChapterDef, nextMode: GameMode): void {
    this.clearDynamicEntities();
    this.world.resetBarricades();
    this.crushedBarricadeIds.clear();

    this.mode = nextMode;
    this.input.setActive(nextMode === 'playing');
    this.input.resetCrouch();

    this.playerX = def.playerSpawn.x;
    this.playerZ = def.playerSpawn.z;
    this.playerYaw = def.playerYaw;
    this.followCam.reset(def.playerYaw, 0.42, 9.4);
    if (nextMode === 'title') {
      this.followCam.setMode('third', def.playerYaw);
      this.playerRig.group.visible = true;
    } else {
      this.followCam.setMode(this.saveData.settings.cameraMode, def.playerYaw);
      this.syncPlayerVisibility();
    }
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pendingZoom = 0;
    this.bikeLean = 0;
    this.playerSpeed = 0;
    this.playerRig.group.position.set(this.playerX, 0, this.playerZ);
    this.playerRig.group.rotation.y = this.playerYaw;
    this.playerRig.group.rotation.z = 0;
    this.playerRig.shirtMat.color.setHex(0xd9d4c7);
    this.playerRig.carryPack.visible = false;
    this.mountedBikeId = null;
    this.prevInteractHeld = false;
    this.world.updateShadowFocus(this.playerX, this.playerZ);

    this.hp = PLAYER_CONSTANTS.maxHp;
    this.stamina = PLAYER_CONSTANTS.maxStamina;
    this.carryingSupply = false;
    this.disguiseTimer = 0;
    this.hitFlash = 0;
    this.gasIntensity = 0;
    this.shakeIntensity = 0;
    this.vaultTimer = 0;
    this.spawnGraceTimer = nextMode === 'playing' ? 3.0 : 0;

    this.wanted = createWantedState(def.startWantedHeat, def.minWantedFloor);
    this.momentum = 0;
    this.elapsedSeconds = 0;
    this.tankEvadeSeconds = 0;
    this.survivalRemaining = def.survivalTargetSeconds;
    this.postersDone = 0;
    this.suppliesDelivered = 0;
    this.barricadeBurned = false;
    this.blackoutActive = false;
    this.activeHoldId = null;
    this.activeHoldProgress = 0;
    this.endingState = null;

    this.syncTimeOfDay(def.timeOfDay, false);

    this.interactStates = INTERACTABLES.filter(
      (i) => !i.chapterIds || i.chapterIds.includes(def.id),
    ).map((i) => ({ def: i, completed: false, cooldown: 0 }));

    // Update marker visibility per chapter
    this.world.interactableMarkers.forEach((m, id) => {
      m.group.visible = this.interactStates.some((st) => st.def.id === id);
    });

    // Spawn patrol guards
    for (let i = 0; i < def.initialGuards; i++) {
      this.spawnGuard('guard', GUARD_PATROL_ROUTES[i % GUARD_PATROL_ROUTES.length], i);
    }
    for (let i = 0; i < def.initialBatonGuards; i++) {
      this.spawnGuard('baton', GUARD_PATROL_ROUTES[(i + 2) % GUARD_PATROL_ROUTES.length], i + 10);
    }
    for (let i = 0; i < def.initialApcs; i++) {
      const stop = APC_STOP_POINTS[i % APC_STOP_POINTS.length];
      this.spawnApc(stop.x + (i % 2 === 0 ? -12 : 12), stop.z, stop.x, stop.z, i);
    }
    for (let i = 0; i < def.initialTanks; i++) {
      this.spawnTank(i % 2 === 0 ? ROAD_BOUNDS.westEntryX : ROAD_BOUNDS.eastEntryX, ROAD_BOUNDS.centerZ, i);
    }
    def.bicycleSpawns.forEach((pt, idx) => {
      this.spawnBicycle(pt.x, pt.z, idx === 0 ? def.playerYaw : 0, idx);
    });

    if (def.spawnTearGasOnStart) {
      this.spawnGasCloud(-14, -17, 45);
      this.spawnGasCloud(14, -17, 45);
    }
  }

  private spawnBicycle(x: number, z: number, yaw: number, idx: number): void {
    const rig = createBicycleRig(this.textures.contactShadow);
    rig.group.position.set(x, 0, z);
    rig.group.rotation.y = yaw;
    this.entityLayer.add(rig.group);
    const agent: BicycleAgent = {
      id: `bike-${idx}`,
      rig,
      x,
      z,
      yaw,
      wheelAngle: 0,
    };
    this.bicycles.push(agent);
    void upgradeBicycleWithGlb(rig);
  }

  private spawnVan(x: number, z: number, yaw: number, idx: number): void {
    const rig = createVanRig(this.textures.contactShadow);
    rig.group.position.set(x, 0, z);
    rig.group.rotation.y = yaw;
    this.entityLayer.add(rig.group);
    const agent: VanAgent = {
      id: `van-${idx}`,
      rig,
      x,
      z,
      yaw,
      wheelAngle: 0,
    };
    this.vans.push(agent);
    void upgradeVanWithGlb(rig);
  }

  private spawnGuard(
    role: 'guard' | 'baton',
    route: Array<{ x: number; z: number }>,
    idx: number,
  ): void {
    const gen = this.sceneGeneration;
    const start = route[idx % route.length];
    const rig = createHumanRig(role, this.textures.contactShadow);
    rig.group.position.set(start.x, 0, start.z);
    this.entityLayer.add(rig.group);
    const agent: GuardAgent = {
      id: `${role}-${idx}-${this.guards.length}`,
      role,
      rig,
      gltfCtrl: null,
      x: start.x,
      z: start.z,
      yaw: 0,
      route,
      routeIdx: (idx + 1) % route.length,
      alerted: false,
      hitCooldown: 0,
      lastKnownX: start.x,
      lastKnownZ: start.z,
    };
    this.guards.push(agent);
    void upgradeHumanWithGlb(rig, role).then((ctrl) => {
      if (ctrl && !this.disposed && gen === this.sceneGeneration) agent.gltfCtrl = ctrl;
    });
  }

  private spawnApc(x: number, z: number, targetX: number, targetZ: number, idx: number): void {
    const gen = this.sceneGeneration;
    const rig = createApcRig(this.textures);
    rig.group.position.set(x, 0, z);
    this.entityLayer.add(rig.group);
    const agent: ApcAgent = {
      id: `apc-${idx}-${this.apcs.length}`,
      rig,
      gltfCtrl: null,
      x,
      z,
      yaw: x < targetX ? -Math.PI / 2 : Math.PI / 2,
      targetX,
      targetZ,
      gasCooldown: 8 + idx * 5,
    };
    this.apcs.push(agent);
    void upgradeApcWithGlb(rig).then((ctrl) => {
      if (ctrl && !this.disposed && gen === this.sceneGeneration) agent.gltfCtrl = ctrl;
    });
  }

  private spawnTank(x: number, z: number, idx: number): void {
    const gen = this.sceneGeneration;
    const rig = createTankRig(this.textures);
    rig.group.position.set(x, 0, z);
    const yaw = x < 0 ? -Math.PI / 2 : Math.PI / 2;
    rig.group.rotation.y = yaw;
    this.entityLayer.add(rig.group);
    const agent: TankAgent = {
      id: `tank-${idx}-${this.tanks.length}`,
      rig,
      gltfCtrl: null,
      x,
      z,
      yaw,
      turretYaw: yaw,
      waypointIdx: x < 0 ? 1 : 3,
      blastCooldown: 2.5 + idx * 1.4,
      activeWarning: null,
    };
    this.tanks.push(agent);
    void upgradeTankWithGlb(rig).then((ctrl) => {
      if (ctrl && !this.disposed && gen === this.sceneGeneration) agent.gltfCtrl = ctrl;
    });
  }

  private spawnGasCloud(x: number, z: number, maxAge = 24): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const r = i === 0 ? 0.1 : 2.1;
      const spriteMat = new THREE.SpriteMaterial({
        map: this.textures.softSmoke,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.set(Math.cos(a) * r, 1.45 + (i % 2) * 0.6, Math.sin(a) * r);
      const scale = i === 0 ? 9.2 : 6.8;
      sprite.scale.set(scale, scale * 0.64, 1);
      group.add(sprite);
    }
    this.entityLayer.add(group);
    this.gasClouds.push({
      x,
      z,
      radius: ENEMY_CONSTANTS.gasRadius,
      age: 0,
      maxAge,
      group,
    });
  }

  private spawnDebris(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0.8, z);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8d897f, roughness: 0.9 });
    const velocities: THREE.Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.4), mat);
      group.add(chunk);
      velocities.push(
        new THREE.Vector3((Math.random() - 0.5) * 9, 3.5 + Math.random() * 4.5, (Math.random() - 0.5) * 9),
      );
    }
    this.entityLayer.add(group);
    this.debrisBursts.push({ group, velocities, age: 0 });
  }

  private showBanner(text: string, duration = 2.8): void {
    this.statusBanner = text;
    this.statusBannerTimer = duration;
  }

  private getSolidColliders() {
    const activeBars = INITIAL_BARRICADES.filter((b) => !this.crushedBarricadeIds.has(b.id));
    const base = this.entryMode === 'open_world' ? OPEN_WORLD_COLLIDERS : STATIC_COLLIDERS;
    return [...base, ...activeBars];
  }

  private getActiveBounds() {
    return this.entryMode === 'open_world' ? OPEN_WORLD_BOUNDS : WORLD_BOUNDS;
  }

  private isInSafeHutong(x: number, z: number): boolean {
    if (isInHutong(x, z)) return true;
    if (this.entryMode !== 'open_world') return false;
    return OPEN_WORLD_HUTONG_REGIONS.some(
      (r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ,
    );
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.mode !== 'paused') {
      // Use real frame interval (capped at 1s to ignore tab sleep) so FPS reads accurately even below 20 FPS
      this.fpsAccum += Math.min(1.0, Math.max(0.001, rawDt));
      this.fpsFrames++;
      if (this.fpsAccum >= 0.6) {
        this.fpsEstimate = Math.max(1, Math.round(this.fpsFrames / this.fpsAccum));
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }
    }

    if (this.mode === 'playing') {
      const nextRatio = this.drs.sample(rawDt, isSoftwareWebGL(this.renderer));
      if (nextRatio !== null) {
        this.renderer.setPixelRatio(nextRatio);
        this.post.resize(
          this.canvas.clientWidth || window.innerWidth,
          this.canvas.clientHeight || window.innerHeight,
          nextRatio,
        );
      }
    }

    let shouldRender = this.mode !== 'paused';
    if (this.mode === 'title' || this.mode === 'prologue') {
      this.simTime += dt;
      this.fpvRig.update({
        visible: false,
        vehicleKind: null,
        moveSpeed: 0,
        turnRate: 0,
        crouching: false,
        interacting: false,
        vaulting: false,
        headBob: false,
        simTime: this.simTime,
        dt,
      });
      const ap = getAssetLoadProgress();
      const titleIntervalMs = ap.total > 0 && ap.loaded < ap.total ? 220 : 50;
      if (this.lastTitleRenderMs >= 0 && nowMs - this.lastTitleRenderMs < titleIntervalMs) {
        shouldRender = false;
      } else {
        this.lastTitleRenderMs = nowMs;
        this.world.updateCrowdSway(this.simTime, dt);
        this.updateTitleCamera();
      }
    } else if (this.mode === 'playing') {
      this.simTime += dt;
      this.stepSimulation(dt);
      this.world.updateCrowdSway(this.simTime, dt, this.playerX, this.playerZ, this.followCam.yaw);
      this.updateFollowCamera(dt);
      this.fpvRig.update({
        visible: true,
        vehicleKind: this.mountedVehicleKind,
        moveSpeed: this.playerSpeed,
        turnRate: this.smoothTurnRate,
        crouching: !this.mountedBikeId && this.input.isCrouchToggled(),
        interacting: this.activeHoldId !== null && this.activeHoldProgress > 0,
        vaulting: this.vaultTimer > 0,
        headBob: this.saveData.settings.headBob,
        simTime: this.simTime,
        dt,
      });
    } else if (this.mode === 'ended') {
      this.fpvRig.root.visible = false;
    }

    if (shouldRender) {
      this.post.render(this.simTime);
    }

    if (nowMs - this.lastHudPush >= 65) {
      this.lastHudPush = nowMs;
      this.pushHud(false);
    }
  };

  private updateTitleCamera(): void {
    const angle = this.simTime * 0.14 + 0.35;
    const cx = Math.sin(angle) * 44;
    const cz = Math.cos(angle) * 32 + 2;
    this.camera.position.set(cx, 17, cz);
    this.camera.lookAt(0, 6.5, -18);
  }

  private getMountedBike(): BicycleAgent | null {
    if (!this.mountedBikeId || this.mountedVehicleKind !== 'bicycle') return null;
    return this.bicycles.find((b) => b.id === this.mountedBikeId) ?? null;
  }

  private getMountedVan(): VanAgent | null {
    if (!this.mountedBikeId || this.mountedVehicleKind !== 'van') return null;
    return this.vans.find((v) => v.id === this.mountedBikeId) ?? null;
  }

  private findNearestParkedBike(maxDist: number): BicycleAgent | null {
    let best: BicycleAgent | null = null;
    let bestD = maxDist;
    for (const b of this.bicycles) {
      const d = distance2D(this.playerX, this.playerZ, b.x, b.z);
      if (d <= bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  private findNearestParkedVan(maxDist: number): VanAgent | null {
    let best: VanAgent | null = null;
    let bestD = maxDist;
    for (const v of this.vans) {
      const d = distance2D(this.playerX, this.playerZ, v.x, v.z);
      if (d <= bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private findNearestInteractableState(): WorldInteractableState | null {
    let nearest: WorldInteractableState | null = null;
    let bestDist = Infinity;
    for (const st of this.interactStates) {
      if (st.completed) continue;
      if (st.def.kind === 'burn_barricade' && this.crushedBarricadeIds.has('bar-5')) continue;
      if (st.def.kind === 'supply_drop' && !this.carryingSupply) continue;
      if (st.def.kind === 'supply_pickup' && this.carryingSupply) continue;
      if (st.def.kind === 'exit_gate' && !this.canExitChapter()) continue;
      const d = distance2D(this.playerX, this.playerZ, st.def.x, st.def.z);
      if (d <= st.def.radius && d < bestDist) {
        bestDist = d;
        nearest = st;
      }
    }
    return nearest;
  }

  private stepSimulation(dt: number): void {
    this.elapsedSeconds += dt;
    if (this.statusBannerTimer > 0) {
      this.statusBannerTimer -= dt;
      if (this.statusBannerTimer <= 0) this.statusBanner = null;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt * 1.9);
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
    if (this.spawnGraceTimer > 0) this.spawnGraceTimer = Math.max(0, this.spawnGraceTimer - dt);
    if (this.disguiseTimer > 0) {
      this.disguiseTimer = Math.max(0, this.disguiseTimer - dt);
      if (this.disguiseTimer === 0) {
        this.playerRig.shirtMat.color.setHex(0xd9d4c7);
        this.studentGltf?.bodyMaterials.forEach((m) => m.color.setHex(0xffffff));
      }
    }

    const inp = this.input.poll();
    this.pendingLookX += inp.lookDeltaX;
    this.pendingLookY += inp.lookDeltaY;
    this.pendingZoom += inp.zoomDelta;

    const colliders = this.getSolidColliders();
    const activeBounds = this.getActiveBounds();
    const interactJustPressed = inp.interactHeld && !this.prevInteractHeld;
    this.prevInteractHeld = inp.interactHeld;

    // Quick-tap E to mount/dismount bicycle or cargo van when not overlapping a station interactable
    const nearStation = this.findNearestInteractableState();
    if (interactJustPressed && !nearStation && this.vaultTimer <= 0) {
      if (this.mountedBikeId) {
        const bike = this.getMountedBike();
        const van = this.getMountedVan();
        const vx = bike ? bike.x : van ? van.x : this.playerX;
        const vz = bike ? bike.z : van ? van.z : this.playerZ;
        const vyaw = bike ? bike.yaw : van ? van.yaw : this.playerYaw;
        const sideOffset = van ? 1.55 : 0.95;
        const sideX = vx + Math.cos(vyaw) * sideOffset;
        const sideZ = vz - Math.sin(vyaw) * sideOffset;
        const dismountPos = resolveCircleCollisions(
          sideX,
          sideZ,
          PLAYER_CONSTANTS.radius,
          colliders,
          { isTank: false, allowVaultBypass: false, bounds: activeBounds },
        );
        this.playerX = dismountPos.x;
        this.playerZ = dismountPos.z;
        if (bike) bike.rig.basketSupply.visible = false;
        this.mountedBikeId = null;
        this.mountedVehicleKind = null;
        this.syncPlayerVisibility();
        this.bikeLean = 0;
        this.playerRig.group.rotation.z = 0;
        this.playerRig.carryPack.visible = this.carryingSupply;
        this.haptics.light();
        this.showBanner('已下车（蹲下可混入人群隐蔽）', 1.8);
      } else {
        const nearbyBike = this.findNearestParkedBike(BIKE_CONSTANTS.mountRadius);
        const nearbyVan = this.findNearestParkedVan(VAN_CONSTANTS.mountRadius);
        if (nearbyVan && (!nearbyBike || distance2D(this.playerX, this.playerZ, nearbyVan.x, nearbyVan.z) < distance2D(this.playerX, this.playerZ, nearbyBike.x, nearbyBike.z))) {
          this.mountedBikeId = nearbyVan.id;
          this.mountedVehicleKind = 'van';
          this.input.resetCrouch();
          this.playerX = nearbyVan.x;
          this.playerZ = nearbyVan.z;
          this.playerYaw = nearbyVan.yaw;
          this.playerRig.carryPack.visible = false;
          this.syncPlayerVisibility();
          this.haptics.light();
          this.showBanner('已进入货运厢车！载货不减速且抗打击更强，按 E 下车', 2.6);
        } else if (nearbyBike) {
          this.mountedBikeId = nearbyBike.id;
          this.mountedVehicleKind = 'bicycle';
          this.input.resetCrouch();
          this.playerX = nearbyBike.x;
          this.playerZ = nearbyBike.z;
          this.playerYaw = nearbyBike.yaw;
          this.playerRig.carryPack.visible = false;
          this.syncPlayerVisibility();
          nearbyBike.rig.basketSupply.visible = this.carryingSupply;
          this.sound.playBikeBell();
          this.haptics.bikeBell();
          this.showBanner('已骑上自行车！高速躲避追击，按 E 随时下车', 2.4);
        }
      }
    }

    const activeBike = this.getMountedBike();
    const activeVan = this.getMountedVan();
    const ridingBike = activeBike !== null;
    const drivingVan = activeVan !== null;
    const inVehicle = ridingBike || drivingVan;
    const effectiveCrouch = inVehicle ? false : inp.crouch;

    // Handle vaulting over low barricades (on foot only)
    if (this.vaultTimer > 0) {
      this.vaultTimer = Math.max(0, this.vaultTimer - dt);
      const t = 1 - this.vaultTimer / PLAYER_CONSTANTS.vaultDuration;
      this.playerX = THREE.MathUtils.lerp(this.vaultStartX, this.vaultEndX, t);
      this.playerZ = THREE.MathUtils.lerp(this.vaultStartZ, this.vaultEndZ, t);
      this.playerRig.group.position.set(
        this.playerX,
        getGroundHeight(this.playerX, this.playerZ) + Math.sin(t * Math.PI) * 1.15,
        this.playerZ,
      );
      this.playerSpeed = 7.5;
    } else {
      if (!inVehicle && inp.vaultPressed && this.stamina >= 12) {
        const bar = findNearestVaultableBarricade(
          this.playerX,
          this.playerZ,
          2.2,
          INITIAL_BARRICADES,
          this.crushedBarricadeIds,
        );
        if (bar) {
          const bcx = (bar.minX + bar.maxX) / 2;
          const bcz = (bar.minZ + bar.maxZ) / 2;
          const dirX = bcx - this.playerX;
          const dirZ = bcz - this.playerZ;
          const len = Math.hypot(dirX, dirZ) || 1;
          this.vaultStartX = this.playerX;
          this.vaultStartZ = this.playerZ;
          const target = resolveCircleCollisions(
            this.playerX + (dirX / len) * PLAYER_CONSTANTS.vaultDistance,
            this.playerZ + (dirZ / len) * PLAYER_CONSTANTS.vaultDistance,
            PLAYER_CONSTANTS.radius,
            this.entryMode === 'open_world' ? OPEN_WORLD_COLLIDERS : STATIC_COLLIDERS,
            { isTank: false, allowVaultBypass: true, bounds: activeBounds },
          );
          this.vaultEndX = target.x;
          this.vaultEndZ = target.z;
          this.vaultTimer = PLAYER_CONSTANTS.vaultDuration;
          this.stamina = Math.max(0, this.stamina - 12);
          this.sound.playVault();
          this.haptics.light();
        }
      }

      // Compute gas overlap & status zones
      const inGas = this.gasClouds.some(
        (g) => distance2D(this.playerX, this.playerZ, g.x, g.z) <= g.radius,
      );
      this.gasIntensity += ((inGas ? 1 : 0) - this.gasIntensity) * Math.min(1, dt * 4);
      if (inGas) {
        let dmgRate = effectiveCrouch ? ENEMY_CONSTANTS.gasDamagePerSec * 0.65 : ENEMY_CONSTANTS.gasDamagePerSec;
        if (drivingVan) dmgRate *= VAN_CONSTANTS.damageReduction;
        else if (ridingBike) dmgRate *= BIKE_CONSTANTS.damageReduction;
        this.applyPlayerDamage(dmgRate * dt, false);
      }

      // Camera-relative ground movement (on foot always uses FPS forward/strafe in pure FPV)
      const isFpvOnFoot = !inVehicle;
      const forwardX = -Math.sin(this.followCam.yaw);
      const forwardZ = -Math.cos(this.followCam.yaw);
      const rightX = Math.cos(this.followCam.yaw);
      const rightZ = -Math.sin(this.followCam.yaw);
      let wishX = forwardX * inp.moveY + rightX * inp.moveX;
      let wishZ = forwardZ * inp.moveY + rightZ * inp.moveX;
      const wishMag = Math.hypot(wishX, wishZ);

      const sprinting = inp.sprint && !effectiveCrouch && wishMag > 0.15 && this.stamina > 2;
      if (sprinting) {
        const drain = ridingBike ? BIKE_CONSTANTS.staminaDrainPerSec : PLAYER_CONSTANTS.staminaDrainPerSec;
        this.stamina = Math.max(0, this.stamina - drain * dt);
      } else {
        this.stamina = Math.min(
          PLAYER_CONSTANTS.maxStamina,
          this.stamina + PLAYER_CONSTANTS.staminaRegenPerSec * dt,
        );
      }

      let maxSpd: number = drivingVan
        ? sprinting
          ? VAN_CONSTANTS.sprintSpeed
          : VAN_CONSTANTS.cruiseSpeed
        : ridingBike
          ? sprinting
            ? BIKE_CONSTANTS.sprintSpeed
            : BIKE_CONSTANTS.cruiseSpeed
          : effectiveCrouch
            ? PLAYER_CONSTANTS.crouchSpeed
            : sprinting
              ? PLAYER_CONSTANTS.sprintSpeed
              : PLAYER_CONSTANTS.walkSpeed;
      if (this.carryingSupply) {
        maxSpd *= drivingVan
          ? VAN_CONSTANTS.carryMultiplier
          : ridingBike
            ? BIKE_CONSTANTS.carryMultiplier
            : PLAYER_CONSTANTS.carryMultiplier;
      }
      if (inGas) {
        maxSpd *= drivingVan
          ? VAN_CONSTANTS.tearGasMultiplier
          : ridingBike
            ? BIKE_CONSTANTS.tearGasMultiplier
            : PLAYER_CONSTANTS.tearGasMultiplier;
      }

      let turnDelta = 0;
      if (wishMag > 0.05) {
        wishX /= wishMag;
        wishZ /= wishMag;
        const moveRadius = drivingVan
          ? VAN_CONSTANTS.radius
          : ridingBike
            ? BIKE_CONSTANTS.radius
            : PLAYER_CONSTANTS.radius;
        const next = resolveCircleCollisions(
          this.playerX + wishX * maxSpd * dt,
          this.playerZ + wishZ * maxSpd * dt,
          moveRadius,
          colliders,
          { isTank: false, allowVaultBypass: false, bounds: activeBounds },
        );
        this.playerX = next.x;
        this.playerZ = next.z;
        if (isFpvOnFoot) {
          this.playerYaw = this.followCam.yaw;
        } else {
          const targetYaw = Math.atan2(-wishX, -wishZ);
          let diff = targetYaw - this.playerYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          turnDelta = diff * Math.min(1, dt * (drivingVan ? 6.2 : ridingBike ? 8.5 : 11));
          this.playerYaw += turnDelta;
        }
        this.playerSpeed = maxSpd * Math.min(1, wishMag);
        if (ridingBike) this.sound.playBikeTick(this.playerSpeed);
        else if (!drivingVan) this.sound.playFootstep(sprinting, effectiveCrouch);
      } else {
        if (isFpvOnFoot) this.playerYaw = this.followCam.yaw;
        this.playerSpeed *= drivingVan ? 0.92 : ridingBike ? 0.9 : 0.72;
        if (ridingBike && this.playerSpeed > 1.4) this.sound.playBikeTick(this.playerSpeed * 0.75);
      }

      const groundY = getGroundHeight(this.playerX, this.playerZ);
      if (activeVan) {
        activeVan.x = this.playerX;
        activeVan.z = this.playerZ;
        activeVan.yaw = this.playerYaw;
        activeVan.wheelAngle -= (this.playerSpeed * dt) / VAN_CONSTANTS.wheelRadius;
        activeVan.rig.group.position.set(activeVan.x, groundY, activeVan.z);
        activeVan.rig.group.rotation.y = activeVan.yaw;
        for (const w of activeVan.rig.wheels) {
          w.rotation.x = activeVan.wheelAngle;
        }
        this.playerRig.group.position.set(this.playerX, groundY, this.playerZ);
        this.playerRig.group.rotation.set(0, this.playerYaw, 0);
      } else if (activeBike) {
        activeBike.x = this.playerX;
        activeBike.z = this.playerZ;
        activeBike.yaw = this.playerYaw;
        activeBike.wheelAngle -= (this.playerSpeed * dt) / BIKE_CONSTANTS.wheelRadius;
        const targetLean = THREE.MathUtils.clamp(
          (turnDelta / Math.max(dt, 0.008)) * 0.032 * Math.min(1, this.playerSpeed / 8),
          -0.24,
          0.24,
        );
        this.bikeLean += (targetLean - this.bikeLean) * Math.min(1, dt * 8.5);
        activeBike.rig.group.position.set(activeBike.x, groundY, activeBike.z);
        activeBike.rig.group.rotation.y = activeBike.yaw;
        activeBike.rig.group.rotation.z = this.bikeLean;
        activeBike.rig.basketSupply.visible = this.carryingSupply;
        for (const w of activeBike.rig.fallbackWheels) {
          w.rotation.x = activeBike.wheelAngle;
        }
        this.playerRig.group.position.set(this.playerX, groundY, this.playerZ);
        this.playerRig.group.rotation.y = this.playerYaw;
        this.playerRig.group.rotation.z = this.bikeLean;
      } else {
        this.bikeLean *= 0.8;
        this.playerRig.group.position.set(this.playerX, groundY, this.playerZ);
        this.playerRig.group.rotation.y = this.playerYaw;
        this.playerRig.group.rotation.z = 0;
      }
    }

    if (this.studentGltf) {
      stepGltfHuman(
        this.studentGltf,
        dt,
        this.playerSpeed,
        effectiveCrouch,
        ridingBike,
        this.activeHoldId !== null,
        this.vaultTimer > 0,
      );
    } else {
      animateHuman(this.playerRig, ridingBike ? this.playerSpeed * 0.65 : this.playerSpeed, effectiveCrouch, this.simTime);
    }

    // Check stealth zones
    const inUnderpass = SAFE_ZONES.some(
      (z) => z.kind === 'underpass' && distance2D(this.playerX, this.playerZ, z.x, z.z) <= z.radius,
    );
    const inCrowd = SAFE_ZONES.some(
      (z) => z.kind === 'crowd' && distance2D(this.playerX, this.playerZ, z.x, z.z) <= z.radius,
    );
    const inCrowdCrouched = inCrowd && effectiveCrouch;
    const inHutong = this.isInSafeHutong(this.playerX, this.playerZ);

    // Open-world district discovery & distance culling
    if (this.entryMode === 'open_world') {
      this.world.updateOpenWorldCulling(this.playerX, this.playerZ);
      const dist = getDistrictAt(this.playerX, this.playerZ);
      if (dist.id !== this.currentDistrictId) {
        this.currentDistrictId = dist.id;
        const disc = this.saveData.openWorld.discoveredDistricts;
        if (!disc.includes(dist.id)) {
          this.saveData = updateOpenWorld(this.saveData, {
            discoveredDistricts: [...disc, dist.id],
          });
          saveGame(this.saveData);
          this.showBanner(`探索新街区：${dist.name} · ${dist.subtitle}`, 3.2);
        } else {
          this.showBanner(`进入：${dist.name}`, 2.0);
        }
      }
    }

    // Update interactable cooldowns and process hold action
    const doingTask = this.updateInteractables(dt, inp.interactHeld);

    // Update enemy AI + sight detection
    const spotted = this.updateEnemies(dt, colliders, inUnderpass, inCrowdCrouched);

    // Step Wanted System
    const prevLevel = this.wanted.level;
    this.wanted = stepWanted(this.wanted, dt, {
      spotted,
      doingTask,
      inCrowdCrouched,
      inUnderpass,
      inHutong,
      disguiseActive: this.disguiseTimer > 0,
    });
    if (this.wanted.level > prevLevel) {
      this.handleWantedEscalation(this.wanted.level);
    }

    // Track tank evasion time
    if (this.tanks.length > 0 && this.wanted.level >= 4) {
      this.tankEvadeSeconds += dt;
    }

    // Survival countdown (Classic Chapter 3 OR Open World m6-nightwatch)
    if (this.survivalRemaining !== null) {
      this.survivalRemaining = Math.max(0, this.survivalRemaining - dt);
      if (this.survivalRemaining === 0) {
        if (this.entryMode === 'open_world') {
          this.survivalRemaining = null;
          const active = this.getActiveMission();
          if (active) this.completeOpenWorldMission(active);
        } else {
          this.finishChapter('held_out', true);
        }
      }
    }

    // Animate interactable beacons & debris & gas
    this.updateAmbientEffects(dt);

    // Modulate crowd murmur & tear-gas hiss ambience
    let closestCrowd = 999;
    for (const z of SAFE_ZONES) {
      if (z.kind === 'crowd') {
        const d = distance2D(this.playerX, this.playerZ, z.x, z.z);
        if (d < closestCrowd) closestCrowd = d;
      }
    }
    const crowdIntensity = Math.max(0, 1 - closestCrowd / 28);
    this.sound.updateAmbience(crowdIntensity, this.gasIntensity);

    // Smooth turn rate for FPV steering wheel, handlebar banking, and camera roll
    let yawDiff = this.playerYaw - this.lastPlayerYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.lastPlayerYaw = this.playerYaw;
    const rawTurnRate = dt > 0.001 ? Math.max(-4, Math.min(4, yawDiff / dt)) : 0;
    this.smoothTurnRate += (rawTurnRate - this.smoothTurnRate) * Math.min(1, dt * 8);

    // Spatialized tank diesel rumble panned relative to camera yaw
    let nearestTankDist: number | null = null;
    let nearestTankPan = 0;
    for (const tk of this.tanks) {
      const dx = tk.x - this.playerX;
      const dz = tk.z - this.playerZ;
      const d = Math.hypot(dx, dz);
      if (nearestTankDist === null || d < nearestTankDist) {
        nearestTankDist = d;
        nearestTankPan = bearingToStereoPan(computeRelativeBearing(this.followCam.yaw, dx, dz));
      }
    }
    this.sound.updateTankRumble(nearestTankDist, true, nearestTankPan);
    this.world.updateShadowFocus(this.playerX, this.playerZ, this.followCam.yaw);
  }

  private handleWantedEscalation(level: WantedLevel): void {
    this.sound.playWantedUp(level);
    this.haptics.wantedUp(level);
    const labels: Record<WantedLevel, string> = {
      0: '恢复平静',
      1: '通缉 1 级 · 巡逻兵已注意到你',
      2: '通缉 2 级 · 警棍兵开始驱赶追击',
      3: '通缉 3 级 · 装甲车封路并施放催泪瓦斯',
      4: '通缉 4 级 · 坦克从长安街驶入，快进胡同！',
      5: '通缉 5 级 · 全面封锁！广场熄灯',
    };
    this.showBanner(labels[level], 3.4);

    if (level >= 2 && this.guards.filter((g) => g.role === 'baton').length < 2) {
      this.spawnGuard('baton', GUARD_PATROL_ROUTES[2], 1);
      this.spawnGuard('baton', GUARD_PATROL_ROUTES[3], 2);
    }
    if (level >= 3 && this.apcs.length < 2) {
      const idx = this.apcs.length;
      const stop = APC_STOP_POINTS[idx % APC_STOP_POINTS.length];
      this.spawnApc(idx % 2 === 0 ? -64 : 64, ROAD_BOUNDS.centerZ, stop.x, stop.z, idx);
    }
    if (level >= 4 && this.tanks.length < 2) {
      const idx = this.tanks.length;
      this.spawnTank(idx % 2 === 0 ? ROAD_BOUNDS.westEntryX : ROAD_BOUNDS.eastEntryX, ROAD_BOUNDS.centerZ, idx);
    }
    if (level >= 5 && !this.blackoutActive) {
      this.blackoutActive = true;
      this.syncTimeOfDay(this.chapter.timeOfDay, true);
      this.sound.playBlackout();
      this.haptics.blackout();
      if (this.tanks.length < 3) {
        this.spawnTank(ROAD_BOUNDS.eastEntryX, ROAD_BOUNDS.centerZ - 4, 2);
      }
    }
  }

  private updateInteractables(dt: number, held: boolean): boolean {
    let doingTask = false;
    let nearest: WorldInteractableState | null = null;
    let bestDist = Infinity;

    for (const st of this.interactStates) {
      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);
      if (st.completed) continue;
      if (st.def.kind === 'burn_barricade' && this.crushedBarricadeIds.has('bar-5')) continue;
      if (st.def.kind === 'supply_drop' && !this.carryingSupply) continue;
      if (st.def.kind === 'supply_pickup' && this.carryingSupply) continue;
      if (st.def.kind === 'exit_gate' && !this.canExitChapter()) continue;

      const d = distance2D(this.playerX, this.playerZ, st.def.x, st.def.z);
      if (d <= st.def.radius && d < bestDist) {
        bestDist = d;
        nearest = st;
      }
    }

    if (nearest && nearest.cooldown <= 0 && held) {
      doingTask =
        nearest.def.kind === 'poster' ||
        nearest.def.kind === 'speech' ||
        nearest.def.kind === 'mission_beacon';
      if (this.activeHoldId !== nearest.def.id) {
        this.activeHoldId = nearest.def.id;
        this.activeHoldProgress = 0;
      }
      this.activeHoldProgress += dt / nearest.def.holdSeconds;

      // Speech yields continuous momentum & wanted heat while holding
      if (nearest.def.kind === 'speech') {
        this.momentum += WANTED_CONSTANTS.speechMomentumPerSec * dt;
        this.wanted = applyWantedDelta(this.wanted, WANTED_CONSTANTS.speechHeatPerSec * dt);
      }

      if (this.activeHoldProgress >= 1) {
        this.completeInteractable(nearest);
        this.activeHoldProgress = 0;
        this.activeHoldId = null;
      }
    } else {
      this.activeHoldId = null;
      this.activeHoldProgress = 0;
    }

    return doingTask;
  }

  private completeOpenWorldMission(mission: MissionDef): void {
    const prev = this.saveData.openWorld;
    const isMain = mission.category === 'main';
    const completedMissions = isMain
      ? Array.from(new Set([...prev.completedMissions, mission.id]))
      : prev.completedMissions;
    const sideQuestsDone = isMain ? prev.sideQuestsDone : prev.sideQuestsDone + 1;
    this.momentum += mission.rewardMomentum;
    this.carryingSupply = false;
    this.playerRig.carryPack.visible = false;
    const bike = this.getMountedBike();
    if (bike) bike.rig.basketSupply.visible = false;

    this.saveData = updateOpenWorld(this.saveData, {
      completedMissions,
      sideQuestsDone,
      openWorldMomentum: Math.round(this.momentum),
    });
    saveGame(this.saveData);

    this.sound.playChime(true);
    this.haptics.light();
    this.showBanner(`任务完成：${mission.title} · 声势 +${mission.rewardMomentum}（已自动存档）`, 3.6);
    this.activeMissionId = null;
    this.activeMissionStepIdx = 0;
    this.survivalRemaining = null;
    this.refreshOpenWorldInteractables();
  }

  private advanceOpenWorldMissionStep(missionId: string): void {
    const mission = OPEN_WORLD_MISSIONS.find((m) => m.id === missionId);
    if (!mission) return;
    if (this.activeMissionId !== missionId) {
      this.activeMissionId = missionId;
      this.activeMissionStepIdx = 0;
      if (mission.timeOfDay !== this.openWorldTimeOfDay) {
        this.openWorldTimeOfDay = mission.timeOfDay;
        this.syncTimeOfDay(this.openWorldTimeOfDay, this.blackoutActive);
      }
      if (mission.startWantedHeat > this.wanted.heat) {
        this.wanted = createWantedState(mission.startWantedHeat, 0);
        this.handleWantedEscalation(this.wanted.level);
      }
      this.showBanner(`已接取：${mission.title} — ${mission.summary}`, 3.4);
      this.refreshOpenWorldInteractables();
      return;
    }

    const doneStep = mission.steps[this.activeMissionStepIdx];
    if (doneStep?.kind === 'pickup') {
      this.carryingSupply = true;
      const bike = this.getMountedBike();
      if (bike) {
        bike.rig.basketSupply.visible = true;
        this.playerRig.carryPack.visible = false;
      } else if (!this.getMountedVan()) {
        this.playerRig.carryPack.visible = true;
      }
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner('已取得任务物品！沿金色箭头送达目的地', 2.6);
    }

    this.activeMissionStepIdx++;
    if (this.activeMissionStepIdx >= mission.steps.length) {
      if (mission.survivalSeconds && mission.survivalSeconds > 0 && this.survivalRemaining === null) {
        this.survivalRemaining = mission.survivalSeconds;
        this.wanted = createWantedState(4.05, 3);
        this.handleWantedEscalation(this.wanted.level);
        this.showBanner(`封锁开始！利用胡同窄巷与载具撑过 ${mission.survivalSeconds}s`, 3.6);
        this.refreshOpenWorldInteractables();
        return;
      }
      this.completeOpenWorldMission(mission);
      return;
    }
    this.refreshOpenWorldInteractables();
  }

  private completeInteractable(st: WorldInteractableState): void {
    const def = st.def;
    if (def.oneTime) {
      st.completed = true;
      const m = this.world.interactableMarkers.get(def.id);
      if (m) m.group.visible = false;
    }

    if (this.entryMode === 'open_world' && def.missionId) {
      this.advanceOpenWorldMissionStep(def.missionId);
      return;
    }

    if (def.kind === 'safehouse') {
      this.hp = PLAYER_CONSTANTS.maxHp;
      this.wanted = createWantedState(0, 0);
      this.saveData = updateOpenWorld(this.saveData, {
        safehousePos: { x: def.x, z: def.z },
        openWorldMomentum: Math.round(this.momentum),
      });
      saveGame(this.saveData);
      st.cooldown = 4.0;
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner(`已在「${def.label}」休整存档 · 生命回满/通缉清除（暂停菜单可切换时段）`, 3.4);
      return;
    }
    if (def.kind === 'clinic') {
      this.hp = PLAYER_CONSTANTS.maxHp;
      st.cooldown = 6.0;
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner('已包扎治疗 · 生命值回满', 2.4);
      return;
    }

    if (def.kind === 'poster') {
      this.postersDone++;
      this.momentum += 45;
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner(`已完成大字报张贴 (${this.postersDone}/2) · 声势 +45`, 2.6);
      this.wanted = applyWantedDelta(this.wanted, 0.72);
    } else if (def.kind === 'speech') {
      this.momentum += 24;
      st.cooldown = 3.0;
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner('台阶演讲完成 · 声势大幅提升，留意巡逻！', 2.8);
    } else if (def.kind === 'supply_pickup') {
      this.carryingSupply = true;
      const bike = this.getMountedBike();
      if (bike) {
        bike.rig.basketSupply.visible = true;
        this.playerRig.carryPack.visible = false;
      } else {
        this.playerRig.carryPack.visible = true;
      }
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner(
        bike ? '物资已装上自行车后座！沿箭头送回西南角营地' : '已背上水与食物，护送至西南角学生营地（骑自行车更快）',
        3.0,
      );
    } else if (def.kind === 'supply_drop') {
      this.carryingSupply = false;
      this.playerRig.carryPack.visible = false;
      const bike = this.getMountedBike();
      if (bike) bike.rig.basketSupply.visible = false;
      this.suppliesDelivered++;
      this.momentum += 55;
      this.hp = Math.min(PLAYER_CONSTANTS.maxHp, this.hp + 15);
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner(`物资已送达 (${this.suppliesDelivered}/2) · 声势 +55`, 2.8);
    } else if (def.kind === 'jacket_swap') {
      this.disguiseTimer = PLAYER_CONSTANTS.disguiseDurationSeconds;
      this.playerRig.shirtMat.color.setHex(0x4c5e56);
      this.studentGltf?.bodyMaterials.forEach((m) => m.color.setHex(0x7c9689));
      this.wanted = applyWantedDelta(this.wanted, WANTED_CONSTANTS.jacketSwapHeatDelta);
      this.hp = Math.min(PLAYER_CONSTANTS.maxHp, this.hp + 25);
      st.cooldown = PLAYER_CONSTANTS.jacketCooldownSeconds;
      this.sound.playChime(true);
      this.haptics.light();
      this.showBanner('已换上市民外套 · 通缉 -1 级，生命 +25', 2.8);
    } else if (def.kind === 'burn_barricade') {
      this.barricadeBurned = true;
      this.momentum += 45;
      const flame = this.world.burnBarricadeVisual('bar-5');
      this.flameObjects.push(flame);
      this.wanted = applyWantedDelta(this.wanted, WANTED_CONSTANTS.burnBarricadeHeatDelta);
      this.sound.playImpact(true, true);
      this.haptics.heavyImpact();
      this.shakeIntensity = 0.7;
      this.showBanner('激进行为：路障已点燃！通缉骤升 +2 级', 3.2);
      if (this.tanks.length < 1) {
        this.spawnTank(ROAD_BOUNDS.westEntryX, ROAD_BOUNDS.centerZ, 0);
      }
      this.handleWantedEscalation(this.wanted.level);
    } else if (def.kind === 'exit_gate') {
      this.finishChapter('peaceful_exit', true);
    }
  }

  private canExitChapter(): boolean {
    if (this.chapter.id === 'chapter-1') {
      return this.postersDone >= 2 && this.momentum >= this.chapter.targetMomentum;
    }
    if (this.chapter.id === 'chapter-2') {
      return this.suppliesDelivered >= 2;
    }
    return false;
  }

  private updateEnemies(
    dt: number,
    colliders: typeof STATIC_COLLIDERS,
    inUnderpass: boolean,
    inCrowdCrouched: boolean,
  ): boolean {
    let anySpotted = false;

    // 1. Guards & Baton chasers
    for (const g of this.guards) {
      if (g.hitCooldown > 0) g.hitCooldown = Math.max(0, g.hitCooldown - dt);
      const dx = this.playerX - g.x;
      const dz = this.playerZ - g.z;
      const dist = Math.hypot(dx, dz);

      const effectiveRange =
        inUnderpass ? 0 : inCrowdCrouched ? 5.2 : this.disguiseTimer > 0 ? 11 : ENEMY_CONSTANTS.guardSightRange;

      let canSee = false;
      if (dist <= effectiveRange && hasLineOfSight(g.x, g.z, this.playerX, this.playerZ, STATIC_COLLIDERS)) {
        const fx = -Math.sin(g.yaw);
        const fz = -Math.cos(g.yaw);
        const dot = (dx * fx + dz * fz) / (dist || 1);
        if (dot >= ENEMY_CONSTANTS.guardSightCos || dist < 4.0) {
          canSee = true;
        }
      }

      if (canSee) {
        anySpotted = true;
        g.alerted = true;
        g.lastKnownX = this.playerX;
        g.lastKnownZ = this.playerZ;
      } else if (g.alerted && distance2D(g.x, g.z, g.lastKnownX, g.lastKnownZ) < 1.2) {
        g.alerted = false;
      }

      const chasing = (g.role === 'baton' && this.wanted.level >= 2 && !inUnderpass) || g.alerted;
      let tx = g.route[g.routeIdx].x;
      let tz = g.route[g.routeIdx].z;
      let spd: number = ENEMY_CONSTANTS.guardPatrolSpeed;

      if (chasing && (this.wanted.level >= 1 || g.role === 'baton')) {
        tx = g.alerted ? this.playerX : g.lastKnownX;
        tz = g.alerted ? this.playerZ : g.lastKnownZ;
        spd = g.role === 'baton' ? ENEMY_CONSTANTS.batonChaseSpeed : ENEMY_CONSTANTS.guardAlertSpeed;
      } else if (distance2D(g.x, g.z, tx, tz) < 1.2) {
        g.routeIdx = (g.routeIdx + 1) % g.route.length;
      }

      const mx = tx - g.x;
      const mz = tz - g.z;
      const mlen = Math.hypot(mx, mz);
      const activeBounds = this.getActiveBounds();
      if (mlen > 0.25) {
        const next = resolveCircleCollisions(
          g.x + (mx / mlen) * spd * dt,
          g.z + (mz / mlen) * spd * dt,
          ENEMY_CONSTANTS.guardRadius,
          colliders,
          { isTank: false, allowVaultBypass: false, bounds: activeBounds },
        );
        g.x = next.x;
        g.z = next.z;
        g.yaw = Math.atan2(-mx, -mz);
      }
      g.rig.group.position.set(g.x, getGroundHeight(g.x, g.z), g.z);
      g.rig.group.rotation.y = g.yaw;
      const gSpeed = mlen > 0.25 ? spd : 0;
      const guardVisible = dist <= 14 || isInViewCone(this.playerX, this.playerZ, this.followCam.yaw, g.x, g.z, 0.08, 105);
      if (guardVisible) {
        if (g.gltfCtrl) {
          stepGltfHuman(g.gltfCtrl, dt, gSpeed, false, false, false, false);
        } else {
          animateHuman(g.rig, gSpeed, false, this.simTime);
        }
      }
      if (g.rig.headLightCone) {
        (g.rig.headLightCone.material as THREE.MeshBasicMaterial).color.setHex(
          g.alerted ? 0xe65b39 : g.role === 'baton' ? 0xd98438 : 0xf2d99a,
        );
      }

      // Close contact interception
      if (!inUnderpass && dist < 1.18 && g.hitCooldown <= 0 && (this.wanted.level >= 1 || g.role === 'baton')) {
        g.hitCooldown = ENEMY_CONSTANTS.batonHitCooldown;
        const rawDmg = g.role === 'baton' ? ENEMY_CONSTANTS.batonDamage : 8;
        const dmgMult =
          this.mountedVehicleKind === 'van'
            ? VAN_CONSTANTS.damageReduction
            : this.mountedBikeId
              ? BIKE_CONSTANTS.damageReduction
              : 1.0;
        this.applyPlayerDamage(rawDmg * dmgMult, true);
        if (this.wanted.level === 0) {
          this.wanted = applyWantedDelta(this.wanted, 1.05);
        }
        // Push player slightly back
        const push = resolveCircleCollisions(
          this.playerX + (dx / (dist || 1)) * 1.4,
          this.playerZ + (dz / (dist || 1)) * 1.4,
          PLAYER_CONSTANTS.radius,
          colliders,
          { isTank: false, allowVaultBypass: false, bounds: activeBounds },
        );
        this.playerX = push.x;
        this.playerZ = push.z;
        if (this.carryingSupply && g.role === 'baton') {
          this.showBanner('遭到警棍兵拦截，骑自行车或钻胡同甩开！', 2.0);
        }
      }
    }

    // 2. APCs block avenues and periodically pop tear gas clouds
    for (const apc of this.apcs) {
      const dx = apc.targetX - apc.x;
      const dz = apc.targetZ - apc.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.2) {
        const moveStep = ENEMY_CONSTANTS.apcSpeed * dt;
        apc.x += (dx / d) * moveStep;
        apc.z += (dz / d) * moveStep;
        apc.yaw = Math.atan2(-dx, -dz);
        if (apc.gltfCtrl) {
          for (const w of apc.gltfCtrl.wheels) {
            w.rotation.x -= moveStep / 0.52;
          }
        }
      }
      apc.rig.group.position.set(apc.x, 0, apc.z);
      apc.rig.group.rotation.y = apc.yaw;
      const flash = Math.sin(this.simTime * 11) > 0;
      apc.rig.beaconLeft.visible = flash;
      apc.rig.beaconRight.visible = !flash;

      apc.gasCooldown -= dt;
      if (apc.gasCooldown <= 0 && this.gasClouds.length < 4 && this.wanted.level >= 2) {
        apc.gasCooldown = 14;
        const gx = Math.max(-28, Math.min(28, this.playerX + (Math.random() - 0.5) * 10));
        const gz = Math.max(-28, Math.min(20, this.playerZ + (Math.random() - 0.5) * 8));
        if (!this.isInSafeHutong(gx, gz)) {
          this.spawnGasCloud(gx, gz, 22);
        }
      }
    }

    // 3. Tanks pursue on Chang'an Ave & open square (strictly excluded from narrow hutongs!)
    const activeBounds = this.getActiveBounds();
    for (const tk of this.tanks) {
      const pdx = this.playerX - tk.x;
      const pdz = this.playerZ - tk.z;
      const pdist = Math.hypot(pdx, pdz);
      const playerInHutong = this.isInSafeHutong(this.playerX, this.playerZ);

      const canSee =
        !inUnderpass &&
        !inCrowdCrouched &&
        pdist <= ENEMY_CONSTANTS.tankSightRange &&
        hasLineOfSight(tk.x, tk.z, this.playerX, this.playerZ, colliders);

      if (canSee) {
        anySpotted = true;
      }

      // Target selection: chase player when out in the open, otherwise patrol roads/square
      let tx = TANK_PATROL_WAYPOINTS[tk.waypointIdx].x;
      let tz = TANK_PATROL_WAYPOINTS[tk.waypointIdx].z;
      if (!inUnderpass && !playerInHutong && this.wanted.level >= 4) {
        tx = Math.max(-33, Math.min(33, this.playerX));
        tz = Math.max(-29, Math.min(34, this.playerZ));
      } else if (distance2D(tk.x, tk.z, tx, tz) < 4.5) {
        tk.waypointIdx = (tk.waypointIdx + 1) % TANK_PATROL_WAYPOINTS.length;
      }

      const mdx = tx - tk.x;
      const mdz = tz - tk.z;
      const mdist = Math.hypot(mdx, mdz);
      if (mdist > 2.0) {
        const desiredYaw = Math.atan2(-mdx, -mdz);
        let diff = desiredYaw - tk.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        tk.yaw += Math.max(
          -ENEMY_CONSTANTS.tankTurnRate * dt,
          Math.min(ENEMY_CONSTANTS.tankTurnRate * dt, diff),
        );
        const fx = -Math.sin(tk.yaw);
        const fz = -Math.cos(tk.yaw);
        const next = resolveCircleCollisions(
          tk.x + fx * ENEMY_CONSTANTS.tankSpeed * dt,
          tk.z + fz * ENEMY_CONSTANTS.tankSpeed * dt,
          ENEMY_CONSTANTS.tankRadius,
          colliders,
          { isTank: true, allowVaultBypass: false, bounds: activeBounds },
        );
        tk.x = next.x;
        tk.z = next.z;
        tk.gltfCtrl?.mixer?.update(dt);
      }

      // Crush any non-permanent barricades on contact
      for (const bar of INITIAL_BARRICADES) {
        if (this.crushedBarricadeIds.has(bar.id)) continue;
        const bcx = (bar.minX + bar.maxX) / 2;
        const bcz = (bar.minZ + bar.maxZ) / 2;
        if (distance2D(tk.x, tk.z, bcx, bcz) < ENEMY_CONSTANTS.tankRadius + 1.8) {
          this.crushedBarricadeIds.add(bar.id);
          const mesh = this.world.barricadeMeshes.get(bar.id);
          if (mesh) mesh.visible = false;
          if (bar.id === 'bar-5' && !this.barricadeBurned && this.chapter.id === 'chapter-2') {
            this.showBanner('北口路障已被坦克碾毁', 2.4);
          }
          this.spawnDebris(bcx, bcz);
          this.sound.playImpact(true, true);
          this.haptics.heavyImpact();
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
        }
      }

      // Ram knockback if tank touches player
      if (!inUnderpass && pdist < ENEMY_CONSTANTS.tankRadius + 0.7) {
        this.applyPlayerDamage(28 * dt * 2.2, true);
        const push = resolveCircleCollisions(
          this.playerX + (pdx / (pdist || 1)) * 2.6,
          this.playerZ + (pdz / (pdist || 1)) * 2.6,
          PLAYER_CONSTANTS.radius,
          colliders,
          { isTank: false, allowVaultBypass: false, bounds: activeBounds },
        );
        this.playerX = push.x;
        this.playerZ = push.z;
      }

      // Smoothly rotate turret toward player
      const targetTurretYaw = canSee ? Math.atan2(-pdx, -pdz) : tk.yaw;
      let tDiff = targetTurretYaw - tk.turretYaw;
      while (tDiff > Math.PI) tDiff -= Math.PI * 2;
      while (tDiff < -Math.PI) tDiff += Math.PI * 2;
      tk.turretYaw += tDiff * Math.min(1, dt * 2.4);

      tk.rig.group.position.set(tk.x, 0, tk.z);
      tk.rig.group.rotation.y = tk.yaw;
      tk.rig.turret.rotation.y = tk.turretYaw - tk.yaw;
      if (tk.gltfCtrl?.turretNode) {
        tk.gltfCtrl.turretNode.rotation.y = tk.turretYaw - tk.yaw;
      }

      // Telegraphed concussion warning ring (fair dodgeable pressure!)
      if (tk.activeWarning) {
        tk.activeWarning.elapsed += dt;
        const frac = Math.min(1, tk.activeWarning.elapsed / tk.activeWarning.duration);
        tk.activeWarning.mesh.scale.set(frac, frac, 1);
        (tk.activeWarning.mesh.material as THREE.MeshBasicMaterial).opacity = 0.25 + frac * 0.45;
        if (tk.activeWarning.elapsed >= tk.activeWarning.duration) {
          const hitDist = distance2D(this.playerX, this.playerZ, tk.activeWarning.x, tk.activeWarning.z);
          this.spawnDebris(tk.activeWarning.x, tk.activeWarning.z);
          this.sound.playImpact(true, false);
          this.haptics.heavyImpact();
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.58);
          if (!inUnderpass && hitDist <= tk.activeWarning.radius) {
            this.applyPlayerDamage(ENEMY_CONSTANTS.tankBlastDamage, true);
          }
          disposeProceduralTree(tk.activeWarning.mesh);
          disposeProceduralTree(tk.activeWarning.ring);
          this.entityLayer.remove(tk.activeWarning.mesh, tk.activeWarning.ring);
          tk.activeWarning = null;
        }
      } else {
        tk.blastCooldown -= dt;
        if (canSee && !playerInHutong && pdist < 26 && tk.blastCooldown <= 0) {
          tk.blastCooldown = ENEMY_CONSTANTS.tankBlastCooldown;
          const r = ENEMY_CONSTANTS.tankBlastRadius;
          const fill = new THREE.Mesh(
            new THREE.CircleGeometry(r, 24),
            new THREE.MeshBasicMaterial({
              color: 0xd94b2b,
              transparent: true,
              opacity: 0.25,
              depthWrite: false,
            }),
          );
          fill.rotation.x = -Math.PI / 2;
          fill.position.set(this.playerX, 0.08, this.playerZ);
          fill.scale.set(0.05, 0.05, 1);

          const ring = new THREE.Mesh(
            new THREE.RingGeometry(r - 0.25, r, 28),
            new THREE.MeshBasicMaterial({
              color: 0xffb347,
              transparent: true,
              opacity: 0.85,
              depthWrite: false,
            }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(this.playerX, 0.09, this.playerZ);
          this.entityLayer.add(fill, ring);
          tk.activeWarning = {
            x: this.playerX,
            z: this.playerZ,
            elapsed: 0,
            duration: ENEMY_CONSTANTS.tankBlastWarnDuration,
            radius: r,
            mesh: fill,
            ring,
          };
        }
      }
    }

    return anySpotted;
  }

  private applyPlayerDamage(amount: number, withShake: boolean): void {
    if (this.spawnGraceTimer > 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = Math.min(1, this.hitFlash + (withShake ? 0.65 : 0.14));
    if (withShake) {
      this.shakeIntensity = Math.min(1, this.shakeIntensity + 0.45);
      this.sound.playImpact(false);
      this.haptics.hit();
    }
    if (this.hp <= 0 && this.mode === 'playing') {
      if (this.entryMode === 'open_world') {
        const sp = this.saveData.openWorld.safehousePos;
        this.hp = PLAYER_CONSTANTS.maxHp;
        this.playerX = sp.x;
        this.playerZ = sp.z;
        this.mountedBikeId = null;
        this.mountedVehicleKind = null;
        this.syncPlayerVisibility();
        this.carryingSupply = false;
        this.playerRig.carryPack.visible = false;
        this.wanted = createWantedState(0, 0);
        this.survivalRemaining = null;
        this.spawnGraceTimer = 3.0;
        this.sound.playChime(false);
        this.showBanner('已撤回安全屋休整（任务进度已保留）', 3.4);
      } else {
        this.finishChapter('arrested', false);
      }
    }
  }

  private updateAmbientEffects(dt: number): void {
    // Pulse interactable markers
    for (const st of this.interactStates) {
      const m = this.world.interactableMarkers.get(st.def.id);
      if (!m) continue;
      const shouldShow =
        !st.completed &&
        st.cooldown <= 0 &&
        !(st.def.kind === 'burn_barricade' && this.crushedBarricadeIds.has('bar-5')) &&
        !(st.def.kind === 'supply_drop' && !this.carryingSupply) &&
        !(st.def.kind === 'supply_pickup' && this.carryingSupply) &&
        !(st.def.kind === 'exit_gate' && !this.canExitChapter());
      m.group.visible = shouldShow;
      if (shouldShow) {
        const pulse = 1 + Math.sin(this.simTime * 3.4) * 0.08;
        m.ring.scale.set(pulse, pulse, 1);
      }
    }

    // Flicker flames on burned barricade
    for (const flame of this.flameObjects) {
      const s = 0.9 + Math.sin(this.simTime * 15) * 0.14;
      flame.scale.set(1, s, 1);
    }

    // Tear gas lifecycle
    for (let i = this.gasClouds.length - 1; i >= 0; i--) {
      const g = this.gasClouds[i];
      g.age += dt;
      g.group.rotation.y += dt * 0.18;
      if (g.age >= g.maxAge) {
        disposeProceduralTree(g.group);
        this.entityLayer.remove(g.group);
        this.gasClouds.splice(i, 1);
      }
    }

    // Debris physics
    for (let i = this.debrisBursts.length - 1; i >= 0; i--) {
      const b = this.debrisBursts[i];
      b.age += dt;
      b.group.children.forEach((child, idx) => {
        const v = b.velocities[idx];
        v.y -= 18 * dt;
        child.position.addScaledVector(v, dt);
        child.rotation.x += dt * 4;
        child.rotation.z += dt * 3;
        if (child.position.y < -0.6) {
          child.position.y = -0.6;
          v.multiplyScalar(0.3);
        }
      });
      if (b.age > 2.2) {
        disposeProceduralTree(b.group);
        this.entityLayer.remove(b.group);
        this.debrisBursts.splice(i, 1);
      }
    }
  }

  private updateFollowCamera(dt: number): void {
    const focusY = 1.65 + getGroundHeight(this.playerX, this.playerZ);
    const lookX = this.pendingLookX;
    const lookY = this.pendingLookY;
    const zoom = this.pendingZoom;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pendingZoom = 0;
    this.followCam.update(this.camera, {
      dt,
      mode: 'first',
      headBob: this.saveData.settings.headBob,
      simTime: this.simTime,
      focusX: this.playerX,
      focusY,
      focusZ: this.playerZ,
      groundY: getGroundHeight(this.playerX, this.playerZ),
      moveSpeed: this.playerSpeed,
      playerYaw: this.playerYaw,
      ridingBike: this.mountedBikeId !== null,
      vehicleKind: this.mountedVehicleKind,
      crouching: !this.mountedBikeId && this.input.isCrouchToggled(),
      turnRate: this.smoothTurnRate,
      vaulting: this.vaultTimer > 0,
      lookDeltaX: lookX,
      lookDeltaY: lookY,
      zoomDelta: zoom,
      shakeIntensity: this.shakeIntensity,
      staticColliders: this.entryMode === 'open_world' ? OPEN_WORLD_COLLIDERS : STATIC_COLLIDERS,
      tanks: this.tanks,
      apcs: this.apcs,
    });
  }

  private finishChapter(ending: EndingType, completed: boolean): void {
    this.mode = 'ended';
    this.input.setActive(false);
    this.sound.updateTankRumble(null, false);
    this.sound.playChime(completed);

    const res = recordChapterOutcome(this.saveData, {
      chapterId: this.chapter.id,
      ending,
      completed,
      momentum: this.momentum,
      survivalSeconds: this.tankEvadeSeconds,
      elapsedSeconds: this.elapsedSeconds,
    });
    this.saveData = res.data;
    saveGame(this.saveData);

    this.endingState = {
      info: ENDINGS[ending],
      momentum: Math.round(this.momentum),
      elapsedSeconds: this.elapsedSeconds,
      maxWanted: this.wanted.maxReached,
      tankEvadeSeconds: this.tankEvadeSeconds,
      isNewBest: res.isNewBest,
    };
    this.pushHud(true);
  }

  private getGuidanceContext() {
    return {
      chapter: this.chapter,
      playerX: this.playerX,
      playerZ: this.playerZ,
      postersDone: this.postersDone,
      suppliesDelivered: this.suppliesDelivered,
      carryingSupply: this.carryingSupply,
      mountedBike: this.mountedBikeId !== null,
      barricadeBurned: this.barricadeBurned,
      bar5Crushed: this.crushedBarricadeIds.has('bar-5'),
      momentum: this.momentum,
      wantedLevel: this.wanted.level,
      survivalRemaining: this.survivalRemaining,
      interactStates: this.interactStates,
    };
  }

  private buildPrompt(): HudPrompt | null {
    const best = this.findNearestInteractableState();
    if (best) {
      return {
        id: best.def.id,
        label: best.def.label,
        actionLabel: best.cooldown > 0 ? `冷却中 (${Math.ceil(best.cooldown)}s)` : best.def.actionLabel,
        kind: best.def.kind,
        progress: this.activeHoldId === best.def.id ? Math.min(1, this.activeHoldProgress) : 0,
        isRadical: best.def.kind === 'burn_barricade',
        cooldownLeft: best.cooldown,
      };
    }
    if (!this.mountedBikeId) {
      const van = this.findNearestParkedVan(VAN_CONSTANTS.mountRadius);
      const bike = this.findNearestParkedBike(BIKE_CONSTANTS.mountRadius);
      if (van && (!bike || distance2D(this.playerX, this.playerZ, van.x, van.z) < distance2D(this.playerX, this.playerZ, bike.x, bike.z))) {
        return {
          id: van.id,
          label: '街区货运厢车',
          actionLabel: '点击上车驾驶（载货不减速）',
          kind: 'van',
          progress: 0,
          isRadical: false,
          cooldownLeft: 0,
        };
      }
      if (bike) {
        return {
          id: bike.id,
          label: '街边城市自行车',
          actionLabel: '点击上车骑行',
          kind: 'bicycle',
          progress: 0,
          isRadical: false,
          cooldownLeft: 0,
        };
      }
    }
    return null;
  }

  private buildMinimap(): MinimapEntity[] {
    const items: MinimapEntity[] = [
      { x: this.playerX, z: this.playerZ, kind: 'player', yaw: this.followCam.yaw },
    ];
    for (const z of SAFE_ZONES) {
      if (z.kind === 'underpass') items.push({ x: z.x, z: z.z, kind: 'underpass' });
      else if (z.kind === 'crowd') items.push({ x: z.x, z: z.z, kind: 'crowd' });
      else if (z.kind === 'camp') items.push({ x: z.x, z: z.z, kind: 'camp' });
    }
    for (const bike of this.bicycles) {
      if (bike.id !== this.mountedBikeId) {
        items.push({ x: bike.x, z: bike.z, kind: 'bicycle' });
      }
    }
    for (const van of this.vans) {
      if (van.id !== this.mountedBikeId) {
        items.push({ x: van.x, z: van.z, kind: 'van' });
      }
    }
    for (const st of this.interactStates) {
      if (st.completed) continue;
      if (st.def.kind === 'burn_barricade' && this.crushedBarricadeIds.has('bar-5')) continue;
      if (st.def.kind === 'jacket_swap') items.push({ x: st.def.x, z: st.def.z, kind: 'jacket' });
      else if (st.def.kind === 'safehouse') items.push({ x: st.def.x, z: st.def.z, kind: 'safehouse' });
      else if (st.def.kind === 'clinic') items.push({ x: st.def.x, z: st.def.z, kind: 'clinic' });
      else if (
        !(st.def.kind === 'supply_drop' && !this.carryingSupply) &&
        !(st.def.kind === 'exit_gate' && !this.canExitChapter())
      ) {
        items.push({ x: st.def.x, z: st.def.z, kind: 'objective' });
      }
    }
    for (const gc of this.gasClouds) {
      items.push({ x: gc.x, z: gc.z, kind: 'gas' });
    }
    for (const g of this.guards) {
      items.push({ x: g.x, z: g.z, kind: g.role === 'baton' ? 'baton' : 'guard', alerted: g.alerted });
    }
    for (const apc of this.apcs) {
      items.push({ x: apc.x, z: apc.z, kind: 'apc' });
    }
    for (const tk of this.tanks) {
      items.push({ x: tk.x, z: tk.z, kind: 'tank', yaw: tk.yaw });
    }
    return items;
  }

  private pushHud(_force: boolean): void {
    const inUnderpass = SAFE_ZONES.some(
      (z) => z.kind === 'underpass' && distance2D(this.playerX, this.playerZ, z.x, z.z) <= z.radius,
    );
    const inCrowd = SAFE_ZONES.some(
      (z) => z.kind === 'crowd' && distance2D(this.playerX, this.playerZ, z.x, z.z) <= z.radius,
    );
    const guidanceCtx = this.getGuidanceContext();
    const activeMission = this.getActiveMission();
    const districtDef = getDistrictById(this.currentDistrictId);

    let guidance = computeChapterGuidance(guidanceCtx);
    let objectives = buildChapterObjectives(guidanceCtx);

    if (this.entryMode === 'open_world') {
      const targetState = this.interactStates.find((s) => !s.completed && s.def.missionId);
      if (activeMission && targetState) {
        const dist = Math.max(0, Math.round(distance2D(this.playerX, this.playerZ, targetState.def.x, targetState.def.z)));
        guidance = {
          tutorialHint: {
            step: activeMission.category === 'main' ? '主线' : '支线',
            text: activeMission.title,
          },
          waypoint: { x: targetState.def.x, z: targetState.def.z, label: targetState.def.label, distance: dist },
        };
      } else if (this.survivalRemaining !== null) {
        guidance = {
          tutorialHint: { step: '封锁', text: '躲入胡同或南城，撑过倒计时' },
          waypoint: { x: -107, z: 56, label: '安全屋', distance: Math.round(distance2D(this.playerX, this.playerZ, -107, 56)) },
        };
      } else {
        guidance = {
          tutorialHint: { step: '自由漫游', text: '主线已通，安全屋可切时段' },
          waypoint: null,
        };
      }

      objectives = [
        {
          id: 'ow-main',
          label: '主线任务进度',
          done: this.saveData.openWorld.completedMissions.length >= MAIN_MISSION_IDS.length,
          progressText: `${this.saveData.openWorld.completedMissions.length}/${MAIN_MISSION_IDS.length}`,
        },
        {
          id: 'ow-dist',
          label: '已探索街区',
          done: this.saveData.openWorld.discoveredDistricts.length >= 5,
          progressText: `${this.saveData.openWorld.discoveredDistricts.length}/5`,
        },
        {
          id: 'ow-cur',
          label: activeMission ? activeMission.title : '自由探索 / 支线',
          done: false,
          progressText: `支线 ${this.saveData.openWorld.sideQuestsDone}`,
        },
      ];
    }

    if (this.mode === 'playing' && guidance.waypoint && guidance.waypoint.distance > 3) {
      const dx = guidance.waypoint.x - this.playerX;
      const dz = guidance.waypoint.z - this.playerZ;
      const len = Math.hypot(dx, dz) || 1;
      const distAhead = this.saveData.settings.cameraMode === 'first' ? 2.5 : 1.85;
      const hoverY = getGroundHeight(this.playerX, this.playerZ) + 0.16 + Math.sin(this.simTime * 4.0) * 0.04;
      this.waypointArrow.visible = true;
      this.waypointArrow.position.set(
        this.playerX + (dx / len) * distAhead,
        hoverY,
        this.playerZ + (dz / len) * distAhead,
      );
      this.waypointArrow.rotation.y = Math.atan2(-dx, -dz);
    } else {
      this.waypointArrow.visible = false;
    }

    const threatArcs: ThreatArc[] = [];
    if (this.mode === 'playing') {
      for (const tk of this.tanks) {
        const dx = tk.x - this.playerX;
        const dz = tk.z - this.playerZ;
        const d = Math.hypot(dx, dz);
        if (d < 68) {
          threatArcs.push({
            angleRad: computeRelativeBearing(this.followCam.yaw, dx, dz),
            intensity: Math.max(0.18, Math.min(1, 1 - d / 68)),
            kind: 'tank',
          });
        }
      }
      for (const g of this.guards) {
        const dx = g.x - this.playerX;
        const dz = g.z - this.playerZ;
        const d = Math.hypot(dx, dz);
        if (d < 22 && (g.alerted || d < 12)) {
          threatArcs.push({
            angleRad: computeRelativeBearing(this.followCam.yaw, dx, dz),
            intensity: Math.max(0.16, Math.min(0.9, (g.alerted ? 1 : 0.6) * (1 - d / 24))),
            kind: 'guard',
          });
        }
      }
      if (guidance.waypoint && guidance.waypoint.distance > 4) {
        threatArcs.push({
          angleRad: computeRelativeBearing(
            this.followCam.yaw,
            guidance.waypoint.x - this.playerX,
            guidance.waypoint.z - this.playerZ,
          ),
          intensity: 0.42,
          kind: 'objective',
        });
      }
    }

    const snap: HudSnapshot = {
      mode: this.mode,
      entryMode: this.entryMode,
      chapter: this.chapter,
      districtName: districtDef.name,
      activeMissionTitle: activeMission?.title ?? null,
      completedMissionCount: this.saveData.openWorld.completedMissions.length,
      totalMainMissions: MAIN_MISSION_IDS.length,
      timeOfDay: this.entryMode === 'open_world' ? this.openWorldTimeOfDay : this.chapter.timeOfDay,
      hp: Math.round(this.hp),
      maxHp: PLAYER_CONSTANTS.maxHp,
      stamina: Math.round(this.stamina),
      maxStamina: PLAYER_CONSTANTS.maxStamina,
      wantedLevel: this.wanted.level,
      wantedHeat: this.wanted.heat,
      wantedSpotted: this.wanted.spotted,
      wantedCooldownRatio: this.wanted.cooldownRatio,
      momentum: Math.round(this.momentum),
      targetMomentum: this.entryMode === 'open_world' ? Math.max(200, Math.round(this.momentum)) : this.chapter.targetMomentum,
      elapsedSeconds: this.elapsedSeconds,
      survivalRemaining: this.survivalRemaining,
      isCrouching: !this.mountedBikeId && this.input.isCrouchToggled(),
      isRidingBike: this.mountedBikeId !== null,
      vehicleKind: this.mountedVehicleKind,
      isHiddenInCrowd: !this.mountedBikeId && inCrowd && this.input.isCrouchToggled(),
      isInUnderpass: inUnderpass,
      isCarryingSupply: this.carryingSupply,
      isInTearGas: this.gasIntensity > 0.25,
      isBlackout: this.blackoutActive,
      hitFlash: this.hitFlash,
      gasIntensity: this.gasIntensity,
      statusBanner: this.statusBanner,
      objectives,
      tutorialHint: guidance.tutorialHint,
      waypoint: guidance.waypoint,
      prompt: this.buildPrompt(),
      minimap: this.buildMinimap(),
      ending: this.endingState,
      fpsEstimate: this.fpsEstimate,
      disguiseActive: this.disguiseTimer > 0,
      muted: this.saveData.settings.muted,
      cameraMode: 'first',
      cameraYaw: this.followCam.yaw,
      headBob: this.saveData.settings.headBob,
      threatArcs,
      assetProgress: getAssetLoadProgress(),
      cinemaProgress: getCinemaLoadStatus(),
    };
    this.onHudUpdate(snap, this.saveData);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.sound.dispose();
    this.post.dispose();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
