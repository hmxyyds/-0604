# 《长安街突围》第二批精细化素材 — 来源与授权说明

收集日期：2026-12-30。约束同第一批：Y-up、1 unit ≈ 1 米、原点在地面中心、模型 meshopt 压缩（`EXT_meshopt_compression`，Three.js 需 `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)`）、贴图 1024×1024 WebP 单张 ≤150 KB。
所有模型已用根节点缩放/平移归一化到米制并接地；静态模型经 gltfpack 合并后节点名多被合并（仅保留根节点），下表节点名为源文件节点名。角色/车辆正面朝向未逐一目视验证，进引擎请确认一次（车辆长轴已对齐 Z 轴）。

## 模型（public/models/，16 个，合计约 456 KB）

| 文件 | 大小 | 三角面 | 尺寸(米) | 来源 | 作者 | 许可证 |
|---|---|---|---|---|---|---|
| citizen_female.glb | 86 KB | 2,776 | 高 1.65 | https://poly.pizza/m/jpKRgGDxhk （Woman Casual） | Quaternius | CC0 1.0 |
| citizen_old.glb | 13 KB | 768 | 高 1.68 | https://poly.pizza/m/mED3MPaQ6i （Grandpa） | scaranto | CC0 1.0 |
| tree.glb | 13 KB | 2,412 | 高 6.0，冠幅 4.6×2.8 | https://poly.pizza/m/i4QMw4L64D （Tree） | Quaternius | CC0 1.0 |
| tent.glb | 11 KB | 784 | 3.1×2.2×5.3 | https://poly.pizza/m/5Q7qIrfDxA （Tent） | Quaternius | CC0 1.0 |
| street_lamp.glb | 26 KB | 424 | 高 4.5 | https://poly.pizza/m/Zp1b44poac （Street lamp） | Isa Lousberg | CC0 1.0 |
| barricade.glb | 5 KB | 744 | 2.5×1.2×0.7 | https://poly.pizza/m/FKPty4JRap （Barricade） | iPoly3D | CC0 1.0 |
| truck.glb | 61 KB | 7,474 | 宽 2.85，高 3.0，长 6.5（非等比修正） | https://poly.pizza/m/cXw6oiFtZ8 （Truck） | Quaternius | CC0 1.0 |
| bus.glb | 15 KB | 2,226 | 宽 3.18，高 3.1，长 10.0 | https://poly.pizza/m/4CPpvEmrMoF （Bus） | Poly by Google | **CC BY 3.0（需署名）** |
| megaphone.glb | 4 KB | 222 | 长 0.35 | https://poly.pizza/m/6ylnerfBjXZ （Bullhorn） | Poly by Google | **CC BY 3.0（需署名）** |
| banner.glb | 9 KB | 564 | 1.89×3.04 | https://poly.pizza/m/svYG8KZxjq （Banner） | Quaternius | CC0 1.0 |
| trash_bin.glb | 5 KB | 260 | 高 0.78 | https://poly.pizza/m/i7HDuYDLkx （Trashcan Small） | Quaternius | CC0 1.0 |
| bench.glb | 6 KB | 376 | 长 1.81，高 0.86 | https://poly.pizza/m/jLxjFxFRpw （Bench） | Quaternius | CC0 1.0 |
| traffic_cone.glb | 4 KB | 168 | 高 0.64 | https://poly.pizza/m/lAx8JytxGD （Traffic Cone） | Quaternius | CC0 1.0 |
| huabiao.glb | 6 KB | 1,196 | 高 7.58 | 脚本程序化自建（方座+八角座+柱身+十字云板+蹲兽简化轮廓） | 本项目 | CC0（自生成） |
| subway_entrance.glb | 4 KB | 376 | 3.5×2.9×5.3 | 脚本程序化自建（侧墙+顶棚+蓝色标识牌+台阶+栏杆） | 本项目 | CC0（自生成） |
| poster_wall.glb | 167 KB | 32 | 6.35×2.78 | 脚本程序化自建（墙体+4 张大字报面，内嵌 512 贴图） | 本项目 | CC0（自生成） |

动画：仅 citizen_female 带骨骼动画，已裁剪保留 4 个剪辑：`HumanArmature|Female_Idle`、`HumanArmature|Female_Walk`、`HumanArmature|Female_Run`、`HumanArmature|Female_Clapping`。citizen_old 为静态模型（无动画），适合人群实例化/站立人群；移动人群建议用 citizen_female 与第一批 citizen 换色复用。
源节点名：citizen_female 含 HumanArmature/Body/Hips/Torso/Head 等骨骼节点；truck 含 Truck/FrontWheel_L/FrontWheel_R/BackWheels；其余静态模型源节点为 RootNode + 单个网格节点（Tent、street_lantern、barricade、Bench_1、TrafficCone、Trashcan_Small1、Tree_3、Banner、Bus、Geo_BullHorn）。

CC BY 3.0 署名文案（bus、megaphone，保留在仓库 credits 中即可）：
> Bus and Bullhorn models by Poly by Google, licensed under CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/), via poly.pizza.

## 贴图（public/textures/，23 张，合计约 1.6 MB）

每套含 albedo / normal(GL) / roughness，1024×1024 WebP，单张 ≤150 KB；ambientCG 素材均为 CC0（许可证页 https://ambientcg.com/license ）。

| 贴图套 | 来源 | 处理 |
|---|---|---|
| granite_steps_* | ambientCG Granite002A（https://ambientcg.com/view?id=Granite002A）CC0 | 提亮、压缩 |
| white_marble_pillar_* | ambientCG Marble012（https://ambientcg.com/view?id=Marble012）CC0 | 提亮至汉白玉感 |
| tent_canvas_* | ambientCG Fabric061（https://ambientcg.com/view?id=Fabric061）CC0 | 调色为军绿帆布 + 条纹叠加 |
| tree_bark_* | ambientCG Bark014（https://ambientcg.com/view?id=Bark014）CC0 | 压缩 |
| poster_paper_text_* | 脚本程序化生成 CC0 | 做旧纸面 + 抽象墨迹笔画（无可读文字），法线由高度派生 |
| billboard_* | 脚本程序化生成 CC0 | 带边框广告牌面 + 做旧污痕（非无缝，整面使用） |
| leaves_* | 脚本程序化生成 CC0 | 树叶团簇，法线由高度派生 |
| sky_dawn.webp | Poly Haven qwantani_dawn_puresky（https://polyhaven.com/a/qwantani_dawn_puresky）CC0 | 官方 Tonemapped JPG 缩至 2048×1024 WebP（13 KB） |
| sky_night.webp | Poly Haven qwantani_night_puresky（https://polyhaven.com/a/qwantani_night_puresky）CC0 | 同上（114 KB） |

注：granite_steps / white_marble_pillar 的 normal 图接近纯色（石材表面平坦），文件仅约 2 KB，属正常；tree 模型自带材质颜色，tree_bark/leaves 供自建树或换材质时使用。

## 缺口与替代候选

- **老年市民带动画**：CC0 无合适带 Idle/Walk 的老年角色，citizen_old 为静态 Grandpa；替代路径为用 Quaternius Ultimate Modular Men/Women（CC0，https://quaternius.com ）角色换灰白色头发材质复用动画。
- **写实公交/扩音喇叭 CC0**：Poly Pizza 上公交与喇叭均为 CC BY，本批采用 Poly by Google 的 CC BY 3.0 版本并署名（允许商用与公开托管）；如需纯 CC0，可后续程序化自建公交车体。
- **华表/地下通道/大字报墙**：无 CC0 现成模型，已程序化自建简化轮廓；华表云板为十字交叉板、蹲兽为简化形体，精细化可在此基础上加浮雕贴图（white_marble_pillar）。
- **行道树**：tree.glb 为 Quaternius 低多边形树（有分叉树干+树冠层次，优于圆锥），但非写实；写实化可配合 tree_bark + leaves 贴图换材质，或实例化多棵并随机旋转/缩放掩盖重复。
- **坦克黑剪影**：本批未换坦克（第一批 tank.glb 已有圆顶炮塔）；夜间发黑主要是光照问题，建议配合 sky_night 环境光 + 车灯光束，而非换模型。

## 许可证总体情况

除 bus.glb、megaphone.glb 为 CC BY 3.0 需保留署名外，其余全部 CC0（Quaternius / Isa Lousberg / iPoly3D / scaranto / ambientCG / Poly Haven / 自生成），均可商用并公开托管于 GitHub Pages。

## 第三批（M2 开放世界拓展 · 全部 CC0）

| 文件 | 来源与作者 | 许可证 | 备注 |
| --- | --- | --- | --- |
| `public/textures/sky_dusk.webp` | Poly Haven `qwantani_dusk_1_puresky`（https://polyhaven.com/a/qwantani_dusk_1_puresky ） | CC0 1.0 | Tonemapped JPG 缩放为 2048×1024 WebP（14.8 KB） |
| `public/models/ambulance.glb` | Quaternius Public Transport Pack（via `codepawl/quaternius-glb` `publictransport__Ambulance.glb`） | CC0 1.0 | meshopt 压缩，24 KB，东街医院急救站静置/街景 |
| `public/models/van.glb` | Kenney Car Kit（https://kenney.nl/assets/car-kit ，via `codepawl/kenney-glb` `car-kit__van.glb`） | CC0 1.0 | meshopt 压缩，21 KB，可驾驶货运厢车（载货不减速、减伤更高） |
| `public/models/sedan.glb` | Quaternius Cars Pack（via `codepawl/quaternius-glb` `cars__NormalCar1.glb`） | CC0 1.0 | meshopt 压缩，51 KB，开放世界街区民用轿车布景 |

## 第四批（电影级实时 PBR 包 · 全部 Poly Haven CC0）

进入游戏后异步流式加载于 `public/cinema/`（总计约 8.8 MB；清晨包约 5.57 MB，标题页零下载，进局后按「路面 → 石板 → 红墙 → HDR + 其余材质」静默升级）。

### 线性 HDRI 环境天空盒（`public/cinema/hdri/`）

| 文件 | 来源与作者 | 分辨率 / 大小 | 许可证 |
| --- | --- | --- | --- |
| `morning.hdr` | Poly Haven `zhengyang_gate`（Greg Zaal，https://polyhaven.com/a/zhengyang_gate ） | 1K / 1.39 MB | CC0 1.0 |
| `dusk.hdr` | Poly Haven `sunset_jhbcentral`（Greg Zaal, Dimitrios Savva，https://polyhaven.com/a/sunset_jhbcentral ） | 1K / 1.50 MB | CC0 1.0 |
| `night.hdr` | Poly Haven `cobblestone_street_night`（Greg Zaal, Jenelle van Heerden，https://polyhaven.com/a/cobblestone_street_night ） | 1K / 1.68 MB | CC0 1.0 |

### 分级 PBR 材质包（`public/cinema/textures/`，约 4.17 MB，Diffuse + nor_gl + Rough + AO WebP）

| 材质名 | 来源与作者 | 处理 | 许可证 |
| --- | --- | --- | --- |
| `asphalt_road_*` | Poly Haven `asphalt_02`（Rob Tuytel，https://polyhaven.com/a/asphalt_02 ） | 近景核心：1.5K/1K WebP 重压 | CC0 1.0 |
| `square_paver_*` | Poly Haven `precast_stone_paving`（Dimitrios Savva，https://polyhaven.com/a/precast_stone_paving ） | 近景核心：2K/1K WebP 重压 | CC0 1.0 |
| `red_wall_*` | Poly Haven `painted_plaster_wall`（Amal Kumar，https://polyhaven.com/a/painted_plaster_wall ） | 近景核心：宫墙红 2K/1K WebP 重压 | CC0 1.0 |
| `hutong_brick_*` | Poly Haven `brick_4`（Rob Tuytel，https://polyhaven.com/a/brick_4 ） | 次要：老北京青灰砖 1K / 512 AO WebP | CC0 1.0 |
| `white_marble_pillar_*` | Poly Haven `marble_01`（Rob Tuytel，https://polyhaven.com/a/marble_01 ） | 次要：1K / 512 AO WebP | CC0 1.0 |
| `granite_steps_*` | Poly Haven `granite_tile_03`（Charlotte Baglioni，https://polyhaven.com/a/granite_tile_03 ） | 次要：1K / 512 AO WebP | CC0 1.0 |
| `concrete_barricade_*` | Poly Haven `concrete_wall_003`（Dimitrios Savva, Rico Cilliers，https://polyhaven.com/a/concrete_wall_003 ） | 次要：1K / 512 AO WebP | CC0 1.0 |
