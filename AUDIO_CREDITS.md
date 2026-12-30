# 《长安街突围》音效素材 — 来源与授权说明

收集日期：2026-12-30。所有音频均为 **CC0 1.0（Public Domain）**，免署名、可商用、可公开托管于 GitHub Pages，合计约 **152 KB**（MP3 格式，兼容 iOS Safari / Android Chrome / 桌面浏览器）。若离线或加载失败，游戏引擎自动回退至增强版 Web Audio 实时合成音效。

| 文件 (`public/audio/`) | 大小 | 用途 | 来源 | 许可证 |
|---|---|---|---|---|
| `bike_bell.mp3` | 53 KB | 自行车双响铃声 | BigSoundBank `Bell Bike #2` (https://bigsoundbank.com/bell-bike-2-s0275.html) | CC0 1.0 |
| `blast.mp3` | 17 KB | 坦克震荡波近距爆炸 / 点燃路障 | BigSoundBank `Explosion #2` (https://bigsoundbank.com/explosion-2-s1808.html) | CC0 1.0 |
| `blast_far.mp3` | 12 KB | 远距低沉轰鸣层次叠加 | BigSoundBank `Explosion #1` (https://bigsoundbank.com/explosion-1-s1807.html) | CC0 1.0 |
| `chime.mp3` | 22 KB | 任务完成 / 交付提示音 | OpenGameArt `100 CC0 SFX` via `korlibs/korge-free-sfx` (`bell_01.mp3`) | CC0 1.0 |
| `hit.mp3` | 5.9 KB | 警棍拦截 / 轻撞击反馈 | OpenGameArt `100 CC0 SFX` via `korlibs/korge-free-sfx` (`hit_02.mp3`) | CC0 1.0 |
| `metal_crash.mp3` | 17 KB | 路障碾压 / 金属碎裂叠加 | OpenGameArt `100 CC0 SFX` via `korlibs/korge-free-sfx` (`metal_04.mp3`) | CC0 1.0 |
| `wood_step.mp3` | 6.7 KB | 翻越 / 地面木质或硬质接触辅助音 | OpenGameArt `100 CC0 SFX` via `korlibs/korge-free-sfx` (`wooden_01.mp3`) | CC0 1.0 |

## 背景音乐（`public/audio/bgm_main.mp3`，单曲循环）

由仓库作者直接上传（原文件 `12月31日 关注时间留住青春.mp3`，实际为 AAC/M4A 容器，已通过 `ffmpeg` 转码为标准 `64 kbps` 双声道 44.1 kHz MP3 并做 `-18 LUFS` 响度统一），通过 HTML5 `<audio loop>` 按需流式循环播放。

| 文件 (`public/audio/`) | 时长 | 来源 | 授权说明 |
|---|---|---|---|
| `bgm_main.mp3` | ~2:05 | 仓库作者上传（`63ba36d`） | 由仓库维护者确认公开托管授权 |

## 程序化实时合成音层（无文件体积）
- 近距人群嘈杂环境声（已移除持续城市风声白噪音，仅在靠近人群时轻柔淡入）
- 坦克低频柴油引擎轰鸣与履带节奏（支持左右立体声定位）
- 双音警笛（通缉升星）
- 催泪瓦斯嘶嘶气雾声
- 自行车链条/飞轮滑行微响
- 广场熄灯断电降频轰鸣
