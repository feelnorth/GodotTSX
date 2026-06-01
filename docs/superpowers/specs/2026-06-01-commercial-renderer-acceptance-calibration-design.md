# 商业 Renderer 与最终验收口径校准设计

## 背景

当前项目已经完成微信、抖音平台 SDK 能力矩阵、商业 TS Authoring 闭环、Godot 原生 `.ts/.js` 脚本槽位、编辑器/Windows/Android 内嵌 JS 运行时、微信/抖音小游戏包结构验证等阶段性门禁。

但商业级表述仍存在口径冲突：

- `docs/project/puerts-commercial-gap-matrix.md` 写明“微信平台 Puerts 商业级矩阵门禁已闭合”，它实际覆盖的是微信平台 API/SDK 能力矩阵。
- `docs/project/puerts-style-implementation-plan.md` 仍保留 TODO-P4-4“商业 Renderer 路线落地”和 TODO-P4-5“接口测试统一生成”未完成。
- `tools/wechat-commercial-release/report-commercial-release.cjs` 要求商业发布包使用 `godot-webgl-direct`，但当前 direct 探针结论表明原版 Godot Compatibility WebGL shader 在微信 WebGL2 中触发 `GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)`，不能作为默认商业 Renderer。
- 用户明确要求最终验收必须是 Godot 游戏导出的小游戏，不允许用小游戏侧业务重绘、marker、DirectVisual 或 fallback 伪装商业完成。

因此下一阶段不是宣布商业级完成，而是统一“什么已经闭合、什么仍未闭合、什么证据能推进闭合”的判断规则，并把 Renderer 路线做成可执行、可审计的门禁。

## 目标

本阶段目标是建立商业 Renderer 与最终验收口径的统一规则：

1. 将“平台 SDK/API 能力闭合”和“Godot Renderer 最终商业闭合”拆成两个独立状态。
2. 修正文档和生成器中过度宽泛的“商业级闭合”表述，避免把平台 API 矩阵通过误读为整个 Puerts-like 商业方案完成。
3. 明确微信商业发布包在 Renderer 未闭合前不得通过 `test:wechat-commercial-release` 伪装最终商业包。
4. 给 TODO-P4-4 建立路线决策矩阵：`godot-webgl-direct`、`godot-webgl-shader-trimmed`、`minigame-renderer` 三类方案都必须有边界、证据和失败原因。
5. 增加自动化验收，确保任何商业完成表述都必须同时满足平台能力、业务 TS、Godot 渲染、包体、真机或 DevTools 证据。

## 非目标

本阶段不直接实现 Godot engine shader 裁剪，也不直接开发完整小游戏 custom renderer。

原因是这两个方向都属于高风险实现项，需要先通过本 spec 统一验收口径、生成决策矩阵和失败证据格式，再进入单独实施计划。否则容易再次出现“某个 smoke 过了，但商业完成口径没有闭合”的问题。

本阶段也不把 iOS/macOS runner 视为已完成。iOS 仍保留现有硬门禁：只有 macOS runner 上真实通过 `test:godot-ios-embedded-export` 或最终商业聚合门禁后，才能纳入完整闭合。

## 状态模型

新增统一商业状态模型，文档和报告都使用这组状态：

- `platform-sdk-closed`：平台 API/SDK 能力矩阵闭合，例如微信 `WX_*` 入口和抖音 Stage E。
- `authoring-closed`：TS 脚本、bundle manifest、Godot headless、小游戏包资源闭环通过。
- `renderer-investigating`：Godot Renderer 路线仍在探针或裁剪阶段，不能作为最终商业发布。
- `renderer-blocked`：某 Renderer 路线有明确阻断原因，例如 shader uniform limit。
- `renderer-closed`：Godot 游戏画面由 Godot 导出产物在目标小游戏环境中呈现，不依赖业务重绘、marker 或 fallback。
- `final-commercial-closed`：平台 SDK、TS Authoring、Renderer、包体、发布报告、目标平台人工或自动证据全部闭合。

微信当前应表达为：

- 平台 SDK：`platform-sdk-closed`
- TS Authoring：`authoring-closed`
- Renderer：`renderer-blocked` 或 `renderer-investigating`
- 最终商业闭合：未闭合

抖音当前应表达为：

- 平台 SDK：`platform-sdk-closed`
- 包结构：已门禁
- Renderer 与最终商业闭合：沿用同一 Renderer 状态，不提前声明最终闭合

## Renderer 路线矩阵

新增 Renderer 决策矩阵，由脚本生成中文文档，记录每条路线的用途、状态、证据命令和禁止事项。

### `godot-webgl-direct`

含义：直接使用 Godot Web/WASM 导出的 WebGL 渲染路径。

当前状态：`renderer-blocked`，阻断原因是微信 WebGL2 uniform limit 与 Godot Compatibility shader 不兼容。

允许用途：继续作为诊断探针和未来修复后的候选路线。

禁止用途：不得作为商业发布完成证据，不得绕过 `godot-render-blocked` 结果。

### `godot-webgl-shader-trimmed`

含义：通过 Godot engine build、导出模板或 shader 裁剪，让 Godot WebGL 能在微信 WebGL2 限制内运行。

当前状态：`renderer-investigating`。

验收证据：必须有可复现构建、微信 DevTools 或真机运行证据、Godot 画面非空截图、输入事件到 Godot 场景的闭环日志、无红错。

禁止事项：不得只修改包 manifest 或 runtime 参数就标记成功。

### `minigame-renderer`

含义：为小游戏环境实现引擎级或渲染层适配，让 Godot 场景数据驱动画面输出。

当前状态：`renderer-investigating`。

验收证据：必须证明渲染数据来自 Godot 场景或 Godot 导出资源，而不是在小游戏侧重写篮球、角色、关卡等业务逻辑。

禁止事项：不得复用 marker fallback、DirectVisual、screen canvas 业务重绘作为商业结果。

## 文档与报告调整

需要修正以下文档或生成器：

- `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
  - 将“微信平台 Puerts 商业级矩阵门禁已闭合”改为“微信平台 SDK/API 矩阵门禁已闭合”。
  - 增加说明：这不等价于 Godot Renderer 和最终商业闭合。
- `docs/project/puerts-commercial-gap-matrix.md`
  - 由生成器重建。
- `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  - 新增 Renderer 状态行，明确微信/抖音平台能力与 Renderer 最终闭合分离。
- `docs/project/mini-game-platform-commercial-matrix.md`
  - 由生成器重建。
- `tools/wechat-commercial-release/report-commercial-release.cjs`
  - 保持拒绝 validation/fallback 的商业发布原则。
  - 在 Renderer 未闭合时，错误信息必须说明“平台 SDK 可闭合，但商业发布 Renderer 未闭合”，避免误导。
- `docs/project/wechat-js-bridge-plan.md`
  - 更新当前阶段描述，删除或修正已经过期的“最新 DevTools 仍有 Console 红错”等历史冲突描述。
- `docs/project/puerts-style-implementation-plan.md`
  - 保留 TODO-P4-4 未完成，但补充本阶段会产生 Renderer 决策矩阵和验收门禁。

## 自动化验收

新增或扩展以下测试：

- `test:commercial-renderer-acceptance-calibration`
  - 检查商业状态模型文档存在。
  - 检查微信平台 gap 矩阵不再把 SDK/API 闭合表述为整个商业方案最终闭合。
  - 检查 mini-game 商业矩阵包含 Renderer 状态行。
  - 检查商业发布报告对 fallback/validation 仍然拒绝。
  - 检查商业发布报告在缺少 `godot-webgl-direct` 或 Renderer 证据时给出清晰错误。
- `test:mini-game-platform-commercial-matrix`
  - 纳入 Renderer 状态行断言。
- `test:wechat-commercial-release`
  - 保持现有拒绝 fallback/validation 的测试，并增加口径错误信息断言。

本阶段不要求 `test:wechat-commercial-release` 在默认包上通过，因为默认包仍可能是 validation/headless 策略。商业发布报告只有在明确商业 release profile、Renderer 策略和证据满足条件时才允许通过。

## 验收标准

本阶段完成后，必须满足：

1. 所有中文文档明确区分平台 SDK 闭合、TS Authoring 闭合、Renderer 闭合和最终商业闭合。
2. 没有文档再把微信 API 矩阵完成直接称为“整个 Puerts-like 商业方案完成”。
3. Renderer 路线矩阵能指出当前 direct 路线阻断原因，并为后续 shader 裁剪或小游戏 renderer 实施计划提供输入。
4. 自动化测试能阻止 fallback、marker、DirectVisual、小游戏业务重绘被写成商业发布结果。
5. Windows runner 上 `test:commercial-renderer-acceptance-calibration`、`test:mini-game-platform-commercial-matrix`、`test:wechat-commercial-release` 通过。
6. iOS/macOS runner 状态继续保留 pending，不参与本阶段完成声明。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 文档口径变严，看起来像“倒退” | 用户误以为已经完成的微信能力被撤销 | 明确拆分 SDK/API 闭合与 Renderer 最终闭合，保留已有成果，只修正完成口径 |
| 商业发布报告过严导致默认包失败 | 开发期验证不便 | 默认包继续走 package validator；商业发布报告只用于 commercial release profile |
| Renderer 路线仍无法短期落地 | 最终商业闭合延期 | 本阶段产出清晰证据和路线矩阵，后续单独实现 shader 裁剪或 renderer |
| 旧文档含历史红错描述 | 口径混乱 | 本阶段清理过期状态，保留历史记录但标明已过期或阶段性 |

## 后续阶段

本阶段完成并通过 review 后，下一阶段应在以下两条路线中二选一进入实现：

1. `godot-webgl-shader-trimmed`：围绕 Godot Web shader 裁剪、模板构建和微信 WebGL2 限制做工程验证。
2. `minigame-renderer`：围绕 Godot 场景数据驱动的小游戏渲染适配做架构设计，严格禁止业务逻辑重写。

选择哪条路线必须基于本阶段生成的 Renderer 决策矩阵和探针证据，而不是肉眼猜测。
