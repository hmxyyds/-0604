# Colab Blender GPU 光照 / AO 烘焙流水线

在 Google Colab 的 T4 / L4 / A100 GPU 上使用 **Blender 4.3 Cycles** 离线烘焙场景的 **光线追踪接触阴影（AO）** 与 **宫墙红漫反射间接光（GI）**，生成轻量 WebP 贴图回填网页端，几乎零额外手机 GPU 开销。

## 文件说明
- `export_scene_layout.mjs`：直接从 [src/game/constants.ts](../../src/game/constants.ts) 和 [src/game/districts.ts](../../src/game/districts.ts) 导出精确尺寸与坐标，避免和游戏碰撞/建模漂移。
- `scene_layout.json`：导出的世界坐标布局（Three.js Y-up，米制）。
- `bake_scene_lightmap.py`：Blender 4.3 Cycles GPU 烘焙脚本（自动检测 `OPTIX`/`CUDA`/`HIP`/`CPU`），输出：
  - `core_ground_ao.webp`（2048×2048，中心广场 + 长安街 + 胡同接触阴影）
  - `core_ground_gi.webp`（1024×1024，基于 `morning.hdr` 与宫墙红的间接漫反射）
  - `openworld_ground_ao.webp`（2048×2048/1536×1536，300m×220m 开放世界外围接触阴影）
  - `manifest.json`（自动标记 `"enabled": true`）
  - `previews/*.png`（顶视 AO/GI 预览图 + 街道平视 Cycles 渲染图）
- `Changan_Lightmap_Bake.ipynb`：一键运行的 Google Colab 笔记本。

## 使用方法
1. **（可选）布局改动后重新导出**：
   ```bash
   node --experimental-strip-types tools/colab/export_scene_layout.mjs
   ```
2. **在 Google Colab 运行**：
   - 打开 `Changan_Lightmap_Bake.ipynb`（可在 Colab 选择「GitHub」标签填入 `hmxyyds/-0604`，或直接上传此 `.ipynb` 文件）。
   - 切换运行时为 **T4 GPU**，按顺序运行 1～5 步，下载 `baked_lightmaps.zip`。
3. **回填生效**：
   - 将 zip 内所有文件解压到 `public/cinema/lightmaps/` 并提交推送。
   - [src/game/lightmapLoader.ts](../../src/game/lightmapLoader.ts) 会在 `manifest.json` 的 `enabled` 为 `true` 时自动加载叠加（未启用时保持零 404、零开销）。
