# Puerts Basketball 到 Godot 表现一致性基线设计

## 背景

微信商业版 Basketball 的最终目标不是“微信侧能打开 Godot”或“自动化日志字段通过”，而是把 Puerts Unity `projects/2_Basketball` 迁移成 Godot 游戏，并由 Godot 导出微信小游戏。当前仓库已经把 Puerts 原工程、Puerts-style TypeScript 业务结构、Godot Basketball 场景、资源导入、物理/触发器 smoke 和微信商业 gate 放进主线，但还缺少一个更前置的闭环：先证明 Godot 本地版本与 Puerts Unity 原版在可见表现和玩法行为上对齐，再进入微信导出对比。

用户提供的微信开发者工具截图显示当前候选包画面为黑屏，只出现 Godot engine 日志。这种状态不能算原版表现迁移完成，也不能作为商业验收通过依据。

## 设计结论

新增一个前置阶段：**Puerts Unity 原版基线 -> Godot 本地等价迁移 -> 双微信包对比验收**。

本阶段不继续扩大微信 gate，也不启动抖音等其它平台。先把原版篮球游戏跑起来并固化可对比证据，再校准 Godot 场景、相机、球、触发器、物理和 TS 行为，最后才回到微信小游戏里做 Puerts 导出版与 Godot 导出版的表现对比。

## 硬约束

1. 原版参考必须来自 `puerts/puerts_unity_webgl_demo/projects/2_Basketball`，不能用猜测替代。
2. Godot 候选必须仍然是 Godot 游戏；微信 `game.js`、adapter 和平台 glue code 不能实现篮球玩法、得分、球运动或画面重绘。
3. Puerts-style TypeScript 可以运行在小游戏 JS VM，但必须通过 PAPI/BridgeRuntime 操作 Godot 对象。
4. Godot 本地一致性没有完成前，不声明微信商业版 Basketball 完成。
5. 微信验收必须同时保留 Puerts Unity 导出的微信小游戏 reference 和 Godot 导出的微信小游戏 candidate，不能只验候选包。
6. 任何黑屏、纯日志、marker fallback、DirectVisual 色块、canvas validation 或微信侧自绘都不能算表现一致。
7. 文档、计划和验收记录默认中文；代码标识符和命令保留英文。

## 范围

本阶段覆盖：

- 运行 Puerts Unity 原版 Basketball 并采集基线。
- 运行 Puerts 已导出的微信小游戏 reference，并采集 DevTools/截图/日志基线。
- 对齐 Godot 本地 Basketball 场景与 Puerts 原版表现。
- 固化可重复的本地一致性 gate。
- 再运行 Godot 导出的微信小游戏 candidate，与 reference 做截图、日志和交互行为对比。

本阶段不覆盖：

- 抖音、QQ、快手等其它小游戏平台。
- 重写一套微信侧篮球渲染或玩法。
- 追求 Unity 材质、光照、后处理 100% 像素级一致。
- 完整模拟 Unity API 运行时。

## 原版基线采集

参考源文件：

- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/BasketballDemo.unity`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/Prefabs/Ball.prefab`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSGameManager.mts`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSBallBehaviour.mts`
- `puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame/`

需要采集的基线：

- 首屏截图：球场、篮架、篮板、篮筐、球、相机视角。
- 场景参数：相机位置/FOV、球生成点、`PrescoreTrigger`、`ScoredTrigger`、球 prefab 半径/质量/材质。
- 玩法参数：按下时间 `0-1000ms` 映射 power，速度 `Vector3(1 + 2 * power, 3 + 6 * power, 0)`，发球后 `500ms` 生成新球。
- 行为证据：按下、松开、球从静止变为运动、先过 `PrescoreTrigger` 再过 `ScoredTrigger` 后输出“得分”。
- 微信 reference 证据：Puerts Unity 导出的微信小游戏能在 DevTools 打开，并有可见篮球画面和无 fatal runtime error。

基线产物建议放到：

- `.generated-checks/puerts-reference/basketball-unity/`
- `.generated-checks/puerts-reference/basketball-wechat/`

这些产物不默认提交大体积截图或二进制，但文档需要记录采集命令、时间、关键参数和截图路径。

## Godot 等价迁移目标

Godot 本地版本先对齐以下内容：

- 首屏构图：相机能看到篮球场和篮架主体，不允许黑屏。
- 资源所有权：球场、篮架、球来自 Godot 场景/资源，不来自微信侧重绘。
- 球生成点：与 Puerts 原版的相对位置一致，发球前为冻结/kinematic 状态。
- 投篮行为：power 计算和初速度公式与 Puerts TS 保持一致。
- 新球生成：发球后约 `500ms` 生成下一颗球。
- 得分链路：同一颗球先触发预得分，再触发得分，才计分。
- 日志与状态：Godot/TS 能输出可结构化验证的 press、release、shot、prescore、score 状态。

Godot 坐标不要求机械复制 Unity 坐标，但视觉和玩法效果必须可对比。若需要坐标系换算，必须记录换算规则。

## 双微信包对比验收

微信阶段要区分两个包：

1. **Reference**：Puerts Unity 导出的微信小游戏。
2. **Candidate**：Godot 导出的微信小游戏。

对比维度：

- 首屏是否都能看到篮球场、篮架和球。
- 发球输入是否都能触发球运动。
- 得分链路是否都能被日志或状态证明。
- Candidate 是否没有微信侧篮球玩法逻辑、没有 canvas 重绘、没有 marker fallback。
- Candidate 的截图不能是黑屏、纯日志画面或 DirectVisual 色块。

最终商业验收报告必须同时引用 reference 和 candidate 的证据。只有 candidate 自己通过 runtime 字段，不足以说明原版迁移成功。

## 自动化 Gate 设计

新增或调整的 gate：

- `test:puerts-basketball-reference`：检查 Puerts 原版源码/导出包存在，抽取关键参数并生成 reference manifest。
- `test:godot-basketball-parity`：在 Godot headless 或可截图环境中校验场景参数、球物理、触发器、投篮行为和首屏非黑屏。
- `test:wechat-basketball-reference`：打开 Puerts Unity 微信 reference，采集截图和 runtime log。
- `test:wechat-basketball-parity`：打开 Godot 微信 candidate，与 reference manifest 对比关键表现证据。

如果本机 DevTools/automator 截图能力不可用，必须记录为环境阻塞，不得把缺失截图当通过。

## 完成定义

本阶段完成时必须满足：

- Puerts Unity 原版 Basketball 的场景、TS 行为和微信导出 reference 已被采集为基线。
- Godot 本地 Basketball 首屏可见，且与 reference 的核心构图和玩法参数对齐。
- Godot 本地投篮和得分链路可重复验证。
- Godot 微信 candidate 能显示真实 Godot Basketball 画面，不是黑屏或 fallback。
- Puerts 微信 reference 与 Godot 微信 candidate 的对比报告可读、可复现。
- 文档明确记录仍不一致的视觉差异和后续校准项。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| Unity 与 Godot 坐标/物理不同 | 投篮轨迹无法直接复制 | 记录换算规则，以可玩效果和触发链路为准校准 |
| 本机无法运行 Unity 或 DevTools 截图 | 无法采集 reference | 先生成源码参数 manifest，并把截图采集列为环境阻塞 |
| Godot 微信包黑屏但日志正常 | runtime gate 误判 | 新增非黑屏、场景组件和 reference 对比 gate |
| 为追求一致性误把逻辑写到微信侧 | 破坏迁移目标 | 防回退扫描继续保留，微信侧只允许平台职责 |
| 截图像素级差异过大 | 误判失败 | 不做像素级完全一致，比较场景组件、空间关系、交互状态和关键颜色/形状 |

## 后续流程

本 spec 通过 review 后，进入 Superpowers `writing-plans`，拆成可执行任务。下一份计划应先完成 reference 基线采集，再做 Godot 本地表现对齐，最后才恢复微信 candidate 对比验收。
