# Changan Escape 3D Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a lightweight, mobile-ready, realistic 3D third-person web game demo in Three.js + TypeScript + Vite featuring a 0→5 wanted system, tanks barred from narrow hutongs, 3 GTA-style chapters, procedural PBR textures, Web Audio synth SFX, touch + desktop controls, and `localStorage` persistence.

**Architecture:** Pure simulation modules (`constants`, `save`, `wanted`, `physics`, `chapters`) decoupled from Three.js rendering (`textures`, `assets`, `models`, `world`, `audio`, `input`, `engine`) and lightweight DOM HUD (`hud.ts`). All pure logic is unit-tested via Vitest; rendering and UI are verified via production build and Playwright browser inspection across desktop and mobile landscape/portrait viewports.

**Tech Stack:** TypeScript, Three.js, Vite, Vitest, Web Audio API, HTML5 Canvas PBR textures, Vanilla CSS.

**Spec:** `docs/superpowers/specs/2026-12-30-changan-escape-design.md`

## Global Constraints

- Zero external heavy models/audio required for initial load; keep initial JS/CSS lean.
- All UI copy in Simplified Chinese (`zh-CN`).
- Zero graphic violence/gore; restrained atmospheric feedback and subtitle endings.
- Multi-touch safe mobile landscape controls + desktop WASD/Shift/Space/C/E/mouse look.
- `localStorage` auto-save with graceful fallback when storage is unavailable or corrupted.
- `.glb` asset loader hook present in `src/game/assets.ts` with fallback to procedural realistic meshes.

## Review Focus

- Corrupted or partial `localStorage` JSON must never crash startup; fall back cleanly to defaults.
- Wanted heat at 0..5 boundaries must clamp strictly and never jump above 5 or below 0; tank entry must trigger reliably at level ≥ 4 or after burning a barricade (+2 stars).
- Tanks must be physically blocked from entering narrow hutong alleys while students fit smoothly inside.
- Underpass and crowd-blend states must block enemy detection and accelerate wanted decay only while unseen.
- Multi-touch input must allow simultaneous left-joystick movement and right-side camera drag without event collisions.

---

### Task 1: Project Scaffolding & Shared Types/Constants
**Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/types.ts`, `src/game/constants.ts`
- Configure Vite (`base: './'`), TypeScript strict mode, Three.js, and Vitest.
- Define all shared interfaces, map coordinates, hutong tank-exclusion bounds, chapter IDs, ending types, and quality tiers.

### Task 2: Pure Core Modules + Unit Tests (TDD)
**Files:** `src/game/save.ts`, `src/game/wanted.ts`, `src/game/physics.ts`, `src/game/chapters.ts`, `tests/save.test.ts`, `tests/wanted.test.ts`, `tests/physics.test.ts`
- Write failing Vitest specs for save validation/persistence/unlocks, wanted heat transitions (0→5, decay, stealth, jacket swap -1, burn barricade +2), collision resolution, vaultable barricades, tank hutong blocking, and wall line-of-sight ray checks.
- Implement minimal clean modules until all tests pass.

### Task 3: Procedural PBR Textures, glTF Asset Hook & 3D Models
**Files:** `src/game/textures.ts`, `src/game/assets.ts`, `src/game/models.ts`
- Generate crisp procedural Canvas PBR textures (diffuse/roughness/bump) for square pavers, red wall, Chang'an asphalt + lanes, hutong brick, concrete barriers, monument granite, and tank armor.
- Provide `loadOptionalModel()` glTF hook with safe fallback cache.
- Build articulated realistic procedural figures (student, citizen, guard, baton officer), APC, detailed tank (treads, turret, barrel, searchlight), and landmark meshes.

### Task 4: 3D District World, Lighting & Instanced Props
**Files:** `src/game/world.ts`
- Assemble complete Tiananmen Square + Red Wall/Gatehouse + Chang'an Ave + Monument + Student Camp + Memorial Hall + East/West Hutong networks + 2 Underpasses + 2 Jacket/Supply Stalls + 4 Crowd Clusters + Barricades + Instanced lamps/trees/crowds.
- Support `morning`, `dusk`, `night` lighting presets plus dynamic blackout mode at wanted level 5.
- Expose quality tier switching (`low` / `medium` / `high`).

### Task 5: Web Audio Synthesizer & Dual-Mode Input Manager
**Files:** `src/game/audio.ts`, `src/game/input.ts`
- Synthesize footsteps, low-frequency tank rumble scaled by distance, alert chime/siren, ambient wind/crowd murmur, interact chime, hit thud, blackout power-down, with mute toggle and first-gesture unlock.
- Build multi-touch joystick + right-half camera drag + action buttons + desktop WASD/Shift/Space/C/E/mouse drag/wheel zoom.

### Task 6: Game Engine Loop, AI, Wanted Mechanics, Missions & Endings
**Files:** `src/game/engine.ts`
- Drive third-person camera with smooth collision pullback and free orbit.
- Implement patrol guards, baton chasers, APCs (roadblocks + tear gas clouds), tanks (road/square pursuit, turret tracking, searchlight cone, barricade crushing, telegraphed shockwave warning).
- Implement all 3 playable chapters (posters + speech, supply delivery + tear gas + burn barricade radical action, midnight tank survival countdown) and subtitle endings.

### Task 7: Responsive Mobile Landscape HUD, Menus & Verification
**Files:** `src/style.css`, `src/ui/hud.ts`, `src/main.ts`
- Build crisp Simplified Chinese title overlay, chapter select cards, pause/settings panel (quality, sensitivity, mute, reset save), dismissible portrait rotate prompt, minimap canvas, wanted stars, health/stamina/momentum/progress bars, tear gas blur overlay, vignette/shake feedback, touch buttons, and subtitle ending modal.
- Run `npm test`, `npm run typecheck`, `npm run build`, inspect bundle size, launch local preview server, and verify visually with Playwright / browser subagent across desktop & mobile viewports.
