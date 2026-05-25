# Puerts WebGL / Godot WebGL Direct A 阶段历史快照

## 来源

本快照迁移自旧 OSpec active change `align-godot-bridge-with-puerts-webgl` 的最终状态。旧 OSpec 运行结构在迁移完成后删除，后续流程以 Superpowers 文档为准。

## 最终结论

Puerts Basketball A 阶段已经以 `godot-webgl-direct` 路线通过 Gate 3 和 Gate 4 自动化验收。A 阶段最终验收要求 Godot Renderer 直接输出到小游戏 canvas，不能用小游戏 JS/canvas 重绘或 marker fallback 冒充直出结果。

## 关键提交

- `81da71b feat: pass basketball direct renderer gate`
- `50a870c docs: record basketball final acceptance`
- `88fc09c docs: record direct renderer full verification`
- `8cb22e9 docs: design superpowers workflow migration`

## Gate 1 验证

- `npm run check`：exit code `0`
- `npm test`：exit code `0`
- `npm run test:puerts-basketball-port`：exit code `0`
- `npm run test:godot-basketball`：exit code `0`

## Gate 2 验证

- `npm run test:wechat-godot-template-gate`：exit code `0`
- 覆盖 Godot Web/WASM export、微信小游戏打包、WASM 兼容诊断和 Godot Web 小游戏模板校验。
- 模板经验：微信 WebGL uniform 限制会同时影响 `SceneShaderGLES3` 和 `CanvasShaderGLES3`，因此 Godot Web 小游戏模板需要 shader source profile 裁剪。

## Gate 3 验证

- `npm run test:wechat-basketball-direct-diagnostic`：exit code `0`
- 最新复验记录：`Puerts Basketball WeChat runtime gate passed: 1589 log(s)`
- 关键条件：`rendererRuntimeReport.renderStrategy=godot-webgl-direct`、`profileName=basketball`、`godotStarted=true`、`godotRenderBlocked=false`、`directVisualPresent=true`、`shaderFailures=[]`、`programLinkFailures=[]`。

## Gate 4 验证

- `npm run test:wechat-basketball-final-acceptance`：exit code `0`
- 最终报告：`status=passed`、`received=1580`、`fatalCount=0`、`abortRejectionCount=0`、`papiBasketballSmokePassedCount=2`。
- Renderer 报告：`godotRenderBlocked=false`、`blockedReason=null`、`webglVersion=webgl1`、`directVisualPresent=true`。
- 截图证据：`visualMode=godot-direct`、`markerFallbackAccepted=false`、`orangeMarkerPixels=484`、`lightCyanDirectPixels=345`、`courtFieldDirectPixels=38092`。

## 已落地能力

- Puerts-style `papi.*` ABI、`Scope`、`ValueRef`、`ObjectMapper`、`ClassRegister` 和生成 wrapper 基线。
- Godot GDScript dispatcher 覆盖对象创建、属性、方法、资源、场景、单例、信号和扩展 Variant。
- 微信小游戏包支持 `headless-canvas-validation`、`godot-webgl-direct` 和 `custom-renderer` 策略。
- Puerts Basketball TS 迁移入口、Godot `JsBehaviourHost` 等价层和 Godot 3D Basketball 场景基线。
- Godot Renderer 直出验证锚点与 `DirectVisualOverlay`，用于微信截图 gate 识别真实 Godot 输出。

## 未完成事项

- Basketball 相机、比例、篮筐碰撞、球 prefab 参数和触发器位置仍需继续对齐 Puerts Unity 示例。
- 真机证据包仍需在设备上采集并用 `npm run validate:wechat-device-evidence` 校验。
- 抖音和其他小游戏平台属于后续独立阶段。
- 全导出接口自动化测试需要等商业功能完整后统一生成。
- 若后续继续强化 Renderer 路线，必须保持 Godot Renderer 直出原则，不能退回小游戏 JS/canvas 重绘。

## 商业版承接说明

A 阶段只保留为 Godot renderer 直出链路证明；微信商业版 Basketball 的完成定义已迁移到 `docs/superpowers/specs/2026-05-23-wechat-puerts-basketball-commercial-design.md` 和对应实施计划 `docs/superpowers/plans/2026-05-23-wechat-puerts-basketball-commercial.md`。后续验收不再接受 DirectVisual 色块、marker fallback 或 canvas validation 作为最终完成条件，必须以真实 Godot Basketball 商业场景截图、Puerts/Godot 输入与投篮状态、预得分到得分链路、runtime report 和真机证据包为准。
