# ASSETS_CREDITS — 《长安街突围》素材清单与授权说明

整理日期：2026-12-30。所有文件均可公开托管于 GitHub Pages 并商用：
CC0 无需署名；唯一 CC-BY 文件（bicycle.glb）已在下文署名，发布时请保留本文件或等效署名页。

## 通用处理说明

- 模型统一用 glTF-Transform 处理：裁剪无用动画、dedup/prune、EXT_meshopt_compression 压缩。
  **Three.js 加载需启用 MeshoptDecoder**（`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)`），否则无法解码。
- 每个模型根部加了一个名为 `Normalize` 的包裹节点做缩放/旋转归一化（Y-up、1 unit ≈ 1 米、原点在脚底/地面）。
  角色朝向：源模型背包/面部朝向推断为正面朝 -Z（student 背包在 +Z 侧），未做旋转修正，进引擎后请目视确认；
  tank 原炮口朝 -X，已绕 Y 旋转 -90° 使炮口朝 -Z；bicycle 原车头朝 +Z，已绕 Y 旋转 180° 使车头朝 -Z。
- 贴图均为 1024×1024 WebP、单张 ≤150 KB，无缝平铺；法线为 OpenGL 格式（NormalGL），与 Three.js 默认一致。

## 模型（public/models/）

### student.glb — 444,836 B，10,198 三角面
- 来源：https://poly.pizza/m/5EGWBMpuXq （"Adventurer"）
- 作者：Quaternius；许可证：Public Domain (CC0)（模型页标注，https://creativecommons.org/publicdomain/zero/1.0/）
- 含双肩包节点 `Backpack`；网格节点：Adventurer_Head / Adventurer_Body / Adventurer_Legs / Adventurer_Feet / Backpack
- 保留动画：CharacterArmature|Idle、Idle_Neutral、Walk、Run、Interact、Roll（无 Crouch，需用 Roll/缩放下蹲或另行补动画）
- 已缩放至身高约 1.75 m（源 1.827 m × 0.958）；材质改色：上衣→浅灰夹克、内搭→米白、长裤→深藏青、背包→深灰
- 注意：10,198 面略超 8,000 预算；如需达标可用 glTF-Transform simplify 减面（会损失手指细节）

### guard.glb — 379,324 B，7,752 三角面
- 来源：https://poly.pizza/m/Btfn3G5Xv4 （"SWAT"）
- 作者：Quaternius；许可证：Public Domain (CC0)
- 网格节点：Swat_Head / Swat_Body / Swat_Legs / Swat_Feet
- 保留动画：CharacterArmature|Idle、Idle_Neutral、Walk、Run、Interact
- 已缩放至约 1.75 m；制服材质 `Swat` 由深蓝灰改色为橄榄绿，`Swat_Black` 改为深橄榄
- 与 student 同骨骼命名（CharacterArmature），动画可互换

### citizen.glb — 128,744 B，1,852 三角面
- 来源：https://poly.pizza/m/HMnuH5geEG （"Man"，T 恤短裤便衣）
- 作者：Quaternius；许可证：Public Domain (CC0)
- 网格节点：BaseHuman；保留动画：HumanArmature|Man_Idle、Man_Standing、Man_Walk、Man_Run、Man_Clapping
- 源模型身高约 4.83 m（绑定姿势量测），已缩放 ×0.356 至约 1.72 m；适合人群实例化，换装靠改 Shirt/Pants 材质色

### citizen2.glb — 107,572 B，3,140 三角面（第二款市民，白衬衫黑长裤）
- 来源：https://poly.pizza/m/3w4Bgw7Phn （"Man"）
- 作者：Polygonal Mind；许可证：Public Domain (CC0)
- 网格节点：mesh_char_18；无骨骼/动画（静态，适合远景人群）；已缩放至约 1.72 m；含一张 PNG 贴图（已随 meshopt 打包）

### baton.glb — 5,940 B，302 三角面
- 来源：https://poly.pizza/m/8KQCnj6CCM （"Baton"，带侧柄警棍）
- 作者：Pichuliru；许可证：Public Domain (CC0)
- 节点：Baton；尺寸约 0.05 × 0.60 × 0.16 m，原点在握柄附近（y 范围 -0.17..0.43），挂到手部骨骼时按需偏移

### tank.glb — 141,148 B，6,544 三角面
- 来源：https://poly.pizza/m/cW3zvvkMOM （"Tank"，橄榄绿、圆顶炮塔轮廓）
- 作者：Quaternius；许可证：Public Domain (CC0)
- 节点：Tank_body（车体）、**Tank_Turret（炮塔，可单独绕 Y 旋转）**、Tank_Gun（炮管，独立节点）、TrackMesh.L / TrackMesh.R（履带）
- 保留动画：TankArmature|Tank_Forward、Tank_Backwards、Tank_TurningLeft、Tank_TurningRight（履带滚动）
- 源尺寸约 14.87 × 6.76 × 10.54，已等比缩放至车长约 6.5 m 并旋转炮口朝 -Z；
  注意源模型比例偏卡通（车宽/高相对偏大，缩放后宽约 4.6 m、高约 3.0 m），如需更接近真实比例可对 Normalize 节点做非等比缩放（x 0.75 / y 0.85）

### apc.glb — 25,888 B，1,668 三角面（自生成，CC0）
- 来源：无合适 CC0 轮式装甲车可下载（Poly Pizza 相关结果均为 CC-BY 或履带车辆），故用脚本（trimesh）程序化建模，自行释放为 CC0
- 规格：长约 5.35 m（含车灯）、宽 2.5 m（后视镜展开 3.28 m）、高约 2.14 m（机枪顶 2.55 m），车头朝 -Z，原点在地面中心
- 节点：hull_lower / hull_upper / hull_glacis / hull_roof 等车体件、**turret（炮塔独立节点）**、turret_mg、wheel_L1..L3 / wheel_R1..R3 + hub_*（六轮独立节点，可滚动）、headlight_L/R、windshield_L/R、door_L/R、rear_door
- 材质：Olive / OliveDark / Tire / Hub / Glass / Headlight（纯色 PBR，无贴图）

### bicycle.glb — 65,524 B，4,792 三角面
- 来源：https://poly.pizza/m/5pBoRkAPQk6 （"Bicycle"，弯梁城市车、带后座货架）
- 作者：Poly by Google；许可证：**Creative Commons Attribution 3.0 (CC BY 3.0)**，https://creativecommons.org/licenses/by/3.0/
  署名（发布时保留）：Bicycle by Poly by Google, licensed under CC BY 3.0, via Poly Pizza
- 节点：Null.1（单网格多材质）；已缩放至车长 1.9 m、车高约 1.16 m，车轮接地面 y=0，车头朝 -Z
- 改色：车架粉红→黑色，车座/把套绿→深棕（CC BY 允许修改，修改已在此注明）
- 与二八大杠差异：弯梁而非直梁、无车筐/挡泥板细节；如需车筐可另加程序化小模型

## 贴图（public/textures/，每套 albedo / normal / roughness，1024×1024 WebP）

ambientCG 全部素材为 CC0（许可证页 https://ambientcg.com/license ："All ambientCG assets are provided
under the Creative Commons CC0 1.0 Universal License… You can include the raw files in your project,
for example a video game."），作者为 ambientCG（Lennart Demes）。下载的是 1K-JPG 包，取 Color / NormalGL /
Roughness 三图转 WebP 并按需调色。

| 贴图 | 来源 | 处理 | 文件大小 (albedo/normal/roughness) |
|---|---|---|---|
| asphalt_road | Asphalt 033 https://ambientcg.com/a/Asphalt033 | 压暗至城市柏油色 | 37,766 / 137,580 / 149,248 B |
| red_wall | Painted Plaster 001 https://ambientcg.com/a/PaintedPlaster001 | 压暗去饱和至宫墙红 | 67,132 / 28,222 / 91,448 B |
| hutong_brick | Bricks 061 https://ambientcg.com/a/Bricks061 | 轻微偏冷调（青灰砖） | 139,640 / 116,882 / 126,332 B |
| marble | Marble 021 https://ambientcg.com/a/Marble021 | 原样（亮白细纹，近汉白玉） | 74,118 / 1,946 / 20,682 B |
| concrete_barricade | Concrete 034 https://ambientcg.com/a/Concrete034 | 源图 1024×512 纵向平铺补方；底部叠加黑黄警示斜纹（叠纹后纵向不再无缝，横向仍无缝，适合路障单面 UV） | 38,734 / 118,726 / 44,172 B |
| square_paver | 自生成（CC0） | 程序化花岗岩大方砖：2×2 板、暖灰、矿物斑点、柔和接缝；法线/粗糙度由高度派生。albedo 为压到 150 KB 内用了较低 WebP 质量，如需更锐可改 512 版 | 146,128 / 5,972 / 7,614 B |
| gold_tile | 自生成（CC0） | 程序化黄色琉璃筒瓦：半圆筒瓦垄 + 横向瓦行阴影；法线/粗糙度派生。ambientCG 的 RoofingTiles 为深色平板瓦，与筒瓦不符故未用 | 13,682 / 8,676 / 8,274 B |
| poster_board | 自生成（CC0） | 程序化做旧纸张：米白、污渍、纤维噪点、  faint 横线；无法线细节需求故法线较弱 | 4,612 / 3,878 / 3,632 B |

建议平铺尺度（repeat 对应世界尺寸）：square_paver 一张 ≈ 4 m（单板 2 m）；asphalt_road ≈ 6 m；
red_wall / hutong_brick ≈ 3 m；gold_tile 一张 ≈ 2 m（单垄约 12.5 cm）；marble ≈ 2 m。

## 缺口与替代候选

- **写实学生（白衬衫+双肩包+Crouch 动画）**：CC0 库中无完全匹配者。已用 Quaternius "Adventurer"
  改色替代（有双肩包、Idle/Walk/Run，缺 Crouch）。替代候选：
  - Quaternius Ultimate Animated Character Pack（CC0，https://quaternius.com/packs/ultimatedanimatedcharacter.html ）
    内含更多职业角色，FBX/OBJ 为主，需 Blender 转 GLB 后可挑更像学生的款；
  - Poly Pizza "student" 搜索结果（如 https://poly.pizza/m/22VipRSFWnw ，Shuo Liu）均为 CC-BY 且多为静态/卡通，未采用。
- **橄榄绿制服巡逻人员**：无现成 CC0 军装角色，已用 SWAT 改色为橄榄绿替代（骨骼动画齐全）。
  替代候选：Poly Pizza 上 CC-BY 的士兵模型（如 madtrollstudio "Military man" https://poly.pizza/m/3AiqeNLKkP ，
  需核对具体许可证并署名）未采用。
- **轮式装甲车**：无 CC0 现成模型，已自建 apc.glb（见上）。替代候选：Quaternius 车辆包
  （https://quaternius.com/packs/cars.html ，CC0）有卡车/巴士可改装，未采用。
- **二八大杠直梁自行车**：CC0 无，CC-BY 弯梁城市车改色替代（见上，保留署名即可商用）。
- **圆顶铸造炮塔坦克（如 59 式轮廓）**：Quaternius Tank 为通用圆顶炮塔低多边形，已是最接近的 CC0 选择；
  比例偏卡通，修正建议见 tank 条目。
- **Crouch 动画**：student/guard 均无；可用 Roll 动画或代码压低根节点模拟蹲伏，或从 Quaternius
  Universal Animation Library（CC0）补同骨骼动画。

## 体积总览

- public/models/ 合计约 1.28 MB（8 个 .glb，全部 ≤445 KB，远低于单文件 1.5–2 MB 预算）
- public/textures/ 合计约 1.42 MB（24 张 WebP，单张 ≤150 KB）
