---
feature: align-godot-bridge-with-puerts-webgl
created: 2026-05-20
status: in_progress
optional_steps: []
passed_optional_steps: []
---

## 自动验证

- [x] 2026-05-23 全量收口复验通过：Gate 1 `npm run check`、`npm test`、`npm run test:puerts-basketball-port`、`npm run test:godot-basketball` 均 exit code `0`；Gate 2 `npm run test:wechat-godot-template-gate` exit code `0`；Gate 3 `npm run test:wechat-basketball-direct-diagnostic` exit code `0`，本轮 `Puerts Basketball WeChat runtime gate passed: 1589 log(s)`；Gate 4 `npm run test:wechat-basketball-final-acceptance` exit code `0`，最终报告 `status=passed`、`received=1580`、`fatalCount=0`、`abortRejectionCount=0`、`papiBasketballSmokePassedCount=2`、`rendererRuntimeReport.godotRenderBlocked=false`、`directVisualPresent=true`、`shaderFailures=[]`、`programLinkFailures=[]`，截图 `visualMode=godot-direct`、`markerFallbackAccepted=false`、`orangeMarkerPixels=484`、`lightCyanDirectPixels=345`、`courtFieldDirectPixels=38092`。
- [x] 2026-05-23 Puerts Basketball Gate 4 最终验收通过：`npm run test:wechat-basketball-final-acceptance`。结果：`status=passed`、`received=1435`、`fatalCount=0`、`abortRejectionCount=0`、`papiBasketballSmokePassedCount=2`、`rendererRuntimeReport.renderStrategy=godot-webgl-direct`、`profileName=basketball`、`godotStarted=true`、`godotRenderBlocked=false`、`blockedReason=null`、`webglVersion=webgl1`、`maxFragmentUniformVectors=261`、`shaderFailures=[]`、`programLinkFailures=[]`、`directVisualPresent=true`。Console 截图 gate `passed`，`visualMode=godot-direct`、`requireVisualMarkers=false`、`markerFallbackAccepted=false`，像素证据 `orangeMarkerPixels=484`、`lightCyanDirectPixels=345`、`courtFieldDirectPixels=38092`。该验收不依赖小游戏 JS/canvas 重绘或 marker fallback。
- [x] 2026-05-23 `godot-webgl-direct` Basketball Gate 3 通过：`npm run test:wechat-basketball-direct-diagnostic`。结果：`status=passed`、`received=1551`、`fatalCount=0`、`abortRejectionCount=0`、`rendererRuntimeReport.renderStrategy=godot-webgl-direct`、`profileName=basketball`、`godotStarted=true`、`godotRenderBlocked=false`、`shaderFailures=[]`、`programLinkFailures=[]`、`directVisualPresent=true`。Console 截图 gate `passed`，像素证据 `orangeMarkerPixels=484`、`lightCyanDirectPixels=345`、`courtFieldDirectPixels=38092`。本轮修复点：Godot 场景新增由 Godot Renderer 绘制的 `DirectVisualOverlay`，并为 Godot Web 小游戏模板补齐 `CanvasShaderGLES3` 的 `MAX_LIGHTS`/`MAX_GLOBAL_SHADER_UNIFORMS` 裁剪，避免 ColorRect 触发微信 WebGL uniform 超限；没有启用小游戏 JS/canvas 重绘。
- [x] 2026-05-23 Gate 2 模板流水线复验通过：`npm run test:wechat-godot-template-gate`。结果：Godot Web/WASM export、微信小游戏打包、WASM 兼容诊断与 `validate:godot-web-minigame-template` 均 exit code `0`，确认 CanvasShader profile patch 不破坏默认 profile 模板校验。
- [x] 2026-05-23 本地回归通过：`git diff --check`、`npm run check`、`npm run test:godot-web-minigame-template`、`npm run test:devtools-screenshot-analyzer`、`npm run test:godot-basketball`、`npm run test:wechat-basketball-package`。结果：TypeScript 静态检查、模板回归、截图分析器、Basketball headless 场景和 Basketball 微信包验证均 exit code `0`。
- [x] 2026-05-22 Basketball 专用微信 DevTools runtime gate 通过：`npm run test:wechat-basketball-runtime-log`。结果：新增脚本默认设置 `JSBRADGE_WECHAT_PROFILE=basketball`、远程 `.pck` 发布路径、本机 AppID、DevTools 项目缓存裁剪、`WECHAT_DEVTOOLS_RUNTIME_RESTARTS=2`、`WECHAT_AUTOMATOR_LAUNCH_ATTEMPTS=3`、20s 稳定等待和截图 marker gate；本次报告 `status=passed`、`received=2027`、`fatalCount=0`、`abortRejectionCount=0`、`devtoolsAbortErrorCount=0`、`profileSelectedCount=2`、`puertsMiniGameEntryLoadedCount=2`、`papiSmokePassedCount=2`、`papiBasketballSmokePassedCount=2`、`basketballCanvasValidationReadyCount=2`，Console 截图 gate `passed`，可视标记 `orange=1052`、`cyan=2528`、`yellow=1784`、`darkRed=33`。上一轮失败根因是 DevTools 项目缓存/项目窗口端口路由不稳定，不是 Basketball 业务运行时报错。
- [x] 2026-05-22 Basketball runtime gate 固化后 Godot/包/主回归通过：`node --check tests\run-wechat-basketball-runtime-log.cjs`、`npm run test:godot-basketball`、`npm run test:wechat-basketball-package`、`npm test`、`npm run test:wechat-minigame-package`。结果：Basketball headless 场景、Basketball profile 静态包、默认微信包和主 Node/TS 回归均通过。
- [x] 2026-05-22 Basketball runtime gate 固化后 OSpec 索引和变更校验通过：`node .ospec\tools\build-index-auto.cjs`、`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`。结果：索引重建成功，OSpec verify 通过，仅保留未完成 Basketball 视觉/碰撞精校、商业 Renderer 和最终接口测试的 unchecked warnings。
- [x] 2026-05-22 Basketball 微信导出 profile 静态链路通过：`npm run test:wechat-basketball-package`。结果：`JSBRADGE_WECHAT_PROFILE=basketball` 会临时把 Godot web export 主场景切到 `res://scenes/basketball/basketball_demo.tscn`，导出后恢复 `project.godot`；微信包 manifest 写入 `profile.name=basketball`、`godot.mainScene`、`resourceSourceDir=sample-game/puerts-basketball`，并校验 `entry.js`、`entry.mjs.js`、`JSGameManager.js`、`JSBallBehaviour.js`、`Base/base.js`、`Base/godot.js`。
- [x] 2026-05-22 Basketball profile 改造后默认微信包回归通过：`npm run test:wechat-minigame-package`。结果：默认 profile 仍导出 `res://scenes/main.tscn`，默认 `sample-game/minigame` 资源和原有微信包结构校验通过。
- [x] 2026-05-22 Basketball profile 改造后 Godot/TS 回归通过：`npm run test:godot-basketball`、`npm run test:puerts-basketball-port`。结果：Godot 3D Basketball headless 场景、`JsBehaviourHost`、PAPI `spawn_ball/shoot_ball/get_game_state` 和 Puerts-style TS host 仍通过。
- [x] 2026-05-22 Basketball profile 改造后主回归通过：`npm test`。结果：scaffold、js-core、gdscript bridge、wechat host、wechat wasm transport、Godot API、Puerts-style runtime、Puerts Basketball TS port、generator、commercial、exports 全部通过。
- [x] 2026-05-22 Basketball profile 改造后 OSpec 索引和变更校验通过：`node .ospec\tools\build-index-auto.cjs`、`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`。结果：索引重建成功，OSpec verify 通过，仅保留未完成 Renderer/DevTools Basketball gate/最终接口测试的 unchecked warnings。
- [x] 2026-05-21 Puerts `JsMonoBehaviour` 等价层已落地：新增 `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`，`BridgeRuntime` 增加 `register_external_object/ensure_object_ref/emit_web_event`，`sample-game/puerts-basketball/entry.ts` 导出 `createGodotJsBehaviourHost`，微信 `game.js` 会加载业务 host 并转发 `godot.behaviour.start/update/trigger_enter`。验证：`npm run test:puerts-basketball-port` 通过，模拟 Start/Update/OnTriggerEnter 可驱动 `JSGameManager/JSBallBehaviour`。
- [x] 2026-05-21 Godot Basketball 生命周期与资产基线验证通过：`npm run test:godot-basketball`。结果：`basketball_demo.tscn` 可加载 Puerts FBX asset instance，`JSGameManagerHost` 发出 start/update/trigger 事件，`spawn_ball()` 返回 `RigidBody3D ObjectRef`，`shoot_ball()` 设置 `linear_velocity`，`Area3D.body_entered(body)` 事件包含对象参数。
- [x] 2026-05-21 Puerts Basketball 源资产导入完成：复制 `Basketball_Court.fbx`、`basketball_stand.fbx`、`12.jpeg` 到 `godot-js-bridge-demo/assets/basketball/models/`，并补齐 FBX 内部贴图路径 `Users/zombieyang/Downloads/12.jpg`；运行 `D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe --headless --import --path godot-js-bridge-demo` 后生成 `.import` 与 `.godot/imported` 映射。
- [x] 2026-05-21 微信包默认导出回归通过：`npm run test:wechat-minigame-package`。结果：Godot Web export pck 包含 Basketball FBX 导入后的 `.scn/.ctex` 资源，微信小游戏包结构校验通过。
- [x] 2026-05-21 Basketball 业务 TS 微信资源包结构通过：`$env:JSBRADGE_MINIGAME_RESOURCE_SOURCE_DIR='sample-game/puerts-basketball'; npm run package:wechat-minigame; node tests\validate-wechat-minigame-package.cjs`。结果：`puerts_minigame_js_resources` 包含 `entry.js`、`entry.mjs.js`、`JSGameManager.js`、`JSBallBehaviour.js`、`Base/base.js`、`Base/godot.js`，并含 `createGodotJsBehaviourHost`。
- [x] 2026-05-21 JsBehaviourHost 与资产导入后主回归通过：`npm test`。
- [x] 2026-05-21 Puerts 3D Basketball 迁移基线已开始落地：新增 `docs/project/puerts-basketball-godot-migration.md` 固化最终验收口径，明确必须以 Puerts `projects/2_Basketball` 迁移到 Godot 后导出微信小游戏一致运行为准，marker/canvas smoke 不能作为最终验收。
- [x] 2026-05-21 Godot PAPI 事件/对象返回回归通过：`npm run test:gdscript-bridge`。结果：静态校验通过，保留 `JavaScriptBridge.create_callback` 注册入口，未引入 `JavaScriptBridge.eval`，新增对象返回 handle 和带参数 signal 事件逻辑后现有 PAPI op 仍完整。
- [x] 2026-05-21 Godot Basketball 3D headless 验证通过：`npm run test:godot-basketball`。结果：`basketball_demo.tscn` 可加载，`BasketballGameManager` 自动生成冻结球，`papi.object.call(spawn_ball)` 返回非空 `RigidBody3D ObjectRef`，`shoot_ball(0.75)` 设置 `linear_velocity.y > 3`，`Area3D.body_entered(body)` 通过 `papi.signal.connect` 记录 1 个 `ObjectRef` 参数。
- [x] 2026-05-21 Puerts-style Basketball TS 资源迁移回归通过：`npm run test:puerts-basketball-port`。结果：`sample-game/puerts-basketball` 编译为 `entry.js`、`entry.mjs.js`、`JSGameManager.js`、`JSBallBehaviour.js`、`Base/*`，模拟蓄力投篮会调用 Godot `papi.object.set` 写入 `freeze=false` 与 `linear_velocity=(2.5, 7.5, 0)`，并按 Puerts 示例延迟 500ms 重新 spawn ball。
- [x] 2026-05-21 微信 host/transport 事件桥回归通过：`npm run test:wechat-host`、`npm run test:wechat-wasm-transport`。结果：`installGlobalEventReceiver()` 可把 `__jsbradgeReceiveGodotEvent` 收到的 `godot.signal` 转入 runtime host event，dispose 后恢复全局状态。
- [x] 2026-05-21 主回归通过：`npm test`。结果：scaffold、js-core、gdscript bridge、wechat host、wechat wasm transport、Godot API、Puerts-style runtime、Puerts Basketball TS port、generator、commercial、exports 全部通过。
- [x] 2026-05-21 Godot Web 导出与微信小游戏包静态回归通过：`$env:GODOT_BIN='D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe'; npm run test:wechat-minigame-package`。结果：Godot 4.6.2 Web/WASM export 成功，导出包包含新增 Basketball 场景和脚本资源，微信小游戏包结构校验通过。
- [x] 2026-05-21 当前状态：已重新抓取微信 DevTools runtime log 和 Console 截图，红错已消除；不能再复用旧截图报告。
- [x] 2026-05-21 业务 TS 资源构建通过：`node --check tools\build-minigame-js-resources\build-minigame-js-resources.cjs`、`node tools\build-minigame-js-resources\build-minigame-js-resources.cjs --src sample-game\minigame --out .generated-checks\minigame-resources-test`。结果：生成 `entry.js`、`entry.mjs.js`、`jsbradge.minigame-resources.json`，模式为 `tsc`。
- [x] 2026-05-21 Renderer 策略与输入生命周期包结构回归通过：`node --check tools\package-wechat-minigame\package-wechat-minigame.cjs`、`node --check wechat-host\wechat-godot-adapter.js`、`node --check tests\validate-wechat-minigame-package.cjs`、`$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; npm run package:wechat-minigame`、`node tests\validate-wechat-minigame-package.cjs`。结果：包 manifest 暴露 `godot.renderStrategy.mode=headless-canvas-validation`，资源目录包含业务 TS 编译产物，adapter sandbox 覆盖 touch/show/hide/resize 转发。
- [x] 2026-05-21 Renderer 策略与输入生命周期接入后微信 DevTools gate 通过：`$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; $env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'; $env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS='1'; $env:WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS='20000'; $env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT='1'; $env:WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS='1'; $env:WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE='0'; node tests\run-wechat-devtools-runtime-log.cjs`。结果：`status=passed`、`received=200`、`fatalCount=0`、`abortRejectionCount=0`、`devtoolsAbortErrorCount=0`、`renderStrategySelectedCount=2`、`inputLifecycleInstalledCount=2`、`puertsMiniGameEntryLoadedCount=2`、`papiSmokePassedCount=2`、`papiVisualDemoReadyCount=2`、`papiVisualDemoTickCount=34`；Console 截图 gate `passed`，可视标记扫描 `orange=958`、`cyan=2528`、`yellow=3529`。
- [x] 2026-05-21 `godot-webgl-direct` 静态包验证通过：`$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'; $env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; npm run package:wechat-minigame; node tests\validate-wechat-minigame-package.cjs`。结果：manifest `godot.renderStrategy.mode=godot-webgl-direct`、`engineArgs=[]`、`screenCanvasVisualFallback=false`。
- [x] 2026-05-21 `godot-webgl-direct` DevTools 探针完成并确认为阻塞：`$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'; $env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; $env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'; $env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS='1'; $env:WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS='5000'; $env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT='1'; $env:WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS='1'; $env:WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE='0'; $env:WECHAT_DEVTOOLS_RUNTIME_RESTARTS='2'; $env:WECHAT_DEVTOOLS_RESTART_ON_PROJECT_WINDOW_MS='30000'; $env:WECHAT_RUNTIME_LOG_WAIT_MS='240000'; node tests\run-wechat-devtools-runtime-log.cjs`。预期失败，结果：`received=515`、`fatalCount=0`、`abortRejectionCount=0`、`renderStrategySelectedCount=2`、`godotRenderDiagnosticCount=37`、`godotRenderBlockedCount=21`、`godotWebglDirectScreenCanvasCount=1`、`papiSmokePassedCount=1`；Console 截图 gate 失败且 `orange/cyan/yellow=0`。结构化阻塞码：`webgl_fragment_uniform_vectors_exceeded`，原文：`Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)`。
- [x] 2026-05-21 direct 探针后已恢复默认 `headless-canvas-validation` 包并重新发布远程资源，默认微信 DevTools gate 通过：同上默认命令结果 `status=passed`、`received=110`、`fatalCount=0`、`abortRejectionCount=0`、`devtoolsAbortErrorCount=0`、`godotRenderBlockedCount=0`、`papiSmokePassedCount=1`；Console 截图 gate `passed`，可视标记扫描 `orange=1052`、`cyan=2528`、`yellow=2648`。
- [x] 2026-05-21 Renderer/direct 探针接入后主回归通过：`npm test`
- [x] 2026-05-21 Renderer/direct 探针接入后索引重新生成通过：`node .ospec\tools\build-index-auto.cjs`
- [x] 2026-05-21 Renderer/direct 探针接入后 OSpec 验证通过：`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`，保留 unchecked items 警告，因为商业 Renderer 和最终全导出接口自动化测试仍未完成。
- [x] 2026-05-21 Puerts 对齐更新后当前状态：已移除非 Puerts 的 abort suppression / 微信请求 guard / host promise 吞错逻辑；本次红错按公开 API 调用链定位到 Godot Web audio position worklet 加载，并以 Godot-only 模板补丁修复，没有压制 Console。
- [x] Puerts 小游戏源码审计清单已写入：`docs/project/puerts-minigame-source-audit.md`
- [x] 语法检查通过：`node --check wechat-host/puerts-minigame-compat.js`、`node --check wechat-host/wechat-godot-adapter.js`、`node --check tools/package-wechat-minigame/package-wechat-minigame.cjs`、`node --check tests/validate-wechat-minigame-package.cjs`
- [x] 2026-05-21 Puerts 小游戏边界拆分后主回归通过：`npm test`
- [x] 2026-05-21 Puerts 小游戏边界拆分后微信包回归通过：`$env:GODOT_BIN='D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe'; npm run test:wechat-minigame-package`
- [x] 2026-05-21 索引重新生成通过：`node .ospec\tools\build-index-auto.cjs`
- [x] 2026-05-21 OSpec 验证通过：`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`，保留 unchecked items 警告，因为 DevTools gate 和最终全接口测试仍未完成。
- [x] TypeScript build 通过：`npm run build`
- [x] 新增 Puerts-style runtime 回归通过：`npm run test:puerts-style-runtime`
- [x] 导出接口回归通过：`npm run test:exports`
- [x] 主回归通过：`npm test`
- [x] Godot demo/headless 验证通过：`npm run test:godot-demo`
- [x] 真实 Godot 4.6.2 full wrapper 编译验证通过：`npm run test:real-godot-api`
- [x] 微信小游戏包验证通过：`$env:GODOT_BIN='D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe'; npm run test:wechat-minigame-package`
- [x] 微信 WASM/template strict 诊断通过：`node tools\wechat-wasm-template\check-wechat-wasm-compatibility.cjs --strict`
- [x] 2026-05-21 微信 DevTools runtime log + Console 截图 gate 通过：`$env:GODOT_BIN='D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe'; $env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; $env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'; $env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS='1'; $env:WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS='20000'; $env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT='1'; npm run test:wechat-devtools-runtime-log`。结果：`status=passed`、`received=55`、`fatalCount=0`、`abortRejectionCount=0`、`devtoolsAbortErrorCount=0`、`papiSmokePassedCount=2`、`postSmokeStableWaitMs=20000`、Console 截图 `passed`。
- [x] 2026-05-21 Puerts Basketball-style Godot 可视验证通过：`$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; $env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS='1'; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'; $env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'; $env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT='1'; $env:WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS='1'; $env:WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE='0'; node tests\run-wechat-devtools-runtime-log.cjs`。结果：`status=passed`、`received=197`、`fatalCount=0`、`abortRejectionCount=0`、`devtoolsAbortErrorCount=0`、`puertsMiniGameEntryLoadedCount=2`、`papiSmokePassedCount=2`、`papiVisualDemoReadyCount=2`、`papiVisualDemoTickCount=24`；Console 截图 gate `passed`，可视标记扫描 `orange=1052`、`cyan=2528`、`yellow=3090`，截图路径 `.generated-checks/wechat-devtools-console-runtime.png`。
- [x] 2026-05-21 Puerts Basketball-style 可视验证后包结构回归通过：`node --check tools\package-wechat-minigame\package-wechat-minigame.cjs`、`node --check tests\validate-wechat-minigame-package.cjs`、`node --check tests\run-wechat-devtools-runtime-log.cjs`、`node tests\validate-wechat-minigame-package.cjs`
- [x] 2026-05-21 Puerts Basketball-style 可视验证后索引重新生成通过：`node .ospec\tools\build-index-auto.cjs`
- [x] 2026-05-21 Puerts Basketball-style 可视验证后 OSpec 验证通过：`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`，保留 unchecked items 警告，因为最终全导出接口自动化测试和归档仍未完成。
- [x] 2026-05-21 Godot audio position worklet 修复后主回归通过：`npm test`
- [x] 2026-05-21 Godot audio position worklet 修复后索引重新生成通过：`node .ospec\tools\build-index-auto.cjs`
- [x] 2026-05-21 Godot audio position worklet 修复后 OSpec 验证通过：`ospec verify changes\active\align-godot-bridge-with-puerts-webgl`，保留 unchecked items 警告，因为最终全接口自动化测试和归档仍未完成。
- [x] P2 Variant/错误上下文回归通过：`npm run test:gdscript-bridge`、`npm run test:godot-api`、`npm run test:exports`、`$env:GODOT_BIN='D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe'; npm run test:godot-demo`
- [x] 索引已重新生成：`ospec index build .`

## 本阶段覆盖

- [x] Puerts WebGL 对照矩阵已写入 [docs/project/puerts-webgl-comparison.md](../../../docs/project/puerts-webgl-comparison.md)
- [x] Puerts 小游戏源码审计清单已写入 [docs/project/puerts-minigame-source-audit.md](../../../docs/project/puerts-minigame-source-audit.md)，并明确禁止内部 Reporter hook 和 abort 压制式验收。
- [x] 详细实施计划已写入 [docs/project/puerts-style-implementation-plan.md](../../../docs/project/puerts-style-implementation-plan.md)
- [x] `docs/project/architecture.md` 已补充 Puerts-style runtime 分层
- [x] `docs/project/wechat-js-bridge-plan.md` 已校准为“先 ABI/绑定，再平台验收”
- [x] `SKILL.md` 已明确微信 adapter 不是桥接本体，DevTools 无红错不等于商业桥接完成
- [x] `js-core/puerts-style-runtime.ts` 已实现第一阶段 Scope、ValueRef、ObjectMapper、ClassRegister、对象代理、信号连接、异常捕获和快照
- [x] `tests/puerts-style-runtime-regression.mjs` 已覆盖对象创建、属性 get/set、方法 call、对象返回值包装、信号 connect/disconnect、release、ValueRef、Scope、异常捕获
- [x] `tools/build-minigame-js-resources/build-minigame-js-resources.cjs` 已打通业务 TypeScript 到 Puerts-style 小游戏资源目录的构建链路，并兼容 Windows 全局 `tsc.cmd`
- [x] 生成器已切到 Puerts-style runtime registry 输出：`GODOT_GENERATED_PAPI_CLASS_DEFINITIONS`、`registerGeneratedGodotClasses()`、`wrapGeneratedPapiObject()`
- [x] 生成 API 类已直接继承 `GodotPapiObjectProxy`，商业样例和导出回归只验证 `papi.*` ABI
- [x] Godot 侧 `BridgeRuntime` 的 `api_call` dispatcher 已切到 `papi.node/class/object/resource/scene/singleton/signal` 操作
- [x] Godot headless 验证已覆盖 PAPI 对象创建、属性、方法、Variant、资源、场景、单例、信号、批量和释放链路，且运行无 fatal/error 输出
- [x] 自定义 Godot Web template 已补齐 `JavaScriptBridge.create_callback` 返回值传递；微信侧 `__jsbradgeDispatchJson(JSON.stringify(command))` 可同步收到 GDScript `dispatch_json` 返回值。
- [x] 微信 DevTools runtime smoke 已重新验收：最新报告拿到业务运行时日志、`papi-smoke-passed`、20s 稳定等待和当前 Console 截图，旧截图报告复用风险已消除。
- [x] 当前不再把 `AbortError: MiniProgramError / The user aborted a request.` 作为可吞掉的已知宿主噪声；本次触发源定位为 Godot Web audio position worklet 的 `ctx.audioWorklet.addModule()`，打包器改为跳过该 Godot-only worklet 加载并记录 `godot-audio-position-worklet-disabled`。
- [x] Variant codec 已扩展并在真实 Godot headless 中往返验证 `Plane`、`Basis`、`Transform2D`、`Transform3D`、`Projection`、`RID`、`Callable`、`Signal`；`RID` 作为 opaque handle/invalid RID 表达，`Callable/Signal` 作为对象引用和成员名表达。
- [x] Godot 侧 `_fail()` 现在返回 `errorCode/details/stack`；`papi.object.call` 缺失方法会返回 `method_not_found`，并携带 op、target、className、method 和 `get_stack()`，JS `GodotApiError.details` 已有回归覆盖。
- [x] Godot headless runner 已把 `SCRIPT ERROR`、`Parse Error`、`[FAIL]` 作为失败处理；微信 DevTools automator 当前已能在失败时保留运行时日志、持久化日志、DevTools 本地日志信号和 Console 截图证据链。
- [x] 微信包已显式区分 `headless-canvas-validation`、`godot-webgl-direct` 和 `custom-renderer` 策略；当前默认仍是阶段性 headless + 微信 canvas marker 验证，不声称 Godot Renderer 直出已商业可用。
- [x] `godot-webgl-direct` 已通过自动探针定位真实阻塞：原版 Godot Compatibility Renderer shader uniform 数超出微信 WebGL 限制，后续商业 Renderer 必须进入 engine shader 裁剪/改写或 `custom-renderer` 路线。
- [x] 微信 adapter 已接入公开输入/生命周期 API，并在 sandbox 中验证 touch、resize、hide/show 可转发到 window/document/canvas 事件系统。

## 尚未覆盖

- [x] 本阶段已重新运行微信 DevTools runtime log，证明模拟器中 `papi.*` dispatcher 可由微信 `game.js` 主动调用并同步返回，且 Console 截图 gate 无红错、微信屏幕 canvas 可见标记已通过自动扫描。
- [x] Basketball 专用 profile 的 DevTools runtime gate 已通过，并固化为 `npm run test:wechat-basketball-runtime-log`；脚本会自动选择 Basketball Godot scene + `sample-game/puerts-basketball`，发布远程 `.pck`，抓 runtime 日志和 Console 截图。
- [ ] Puerts Basketball FBX 已导入并替换 court/stand primitive fallback，但相机、比例、篮筐碰撞、球 prefab 参数仍需继续对照 Unity 场景精校。
- [ ] 尚未开始最终“所有导出接口自动化接口测试”，该步骤按用户要求应在功能完整后统一生成
- [ ] 尚未落地商业 Renderer：`godot-webgl-direct` 当前可诊断但不可作为生产策略，仍需裁剪/改写 Godot Web shader 或实现 `custom-renderer`

## 结果

- [x] 本阶段 Puerts-style ABI 基础链路已改为单一 `papi.*` 商业路径，微信 DevTools runtime + Console 截图 gate 已通过；下一步继续推进真机/上传、性能/生命周期审计和最终全接口自动化验收
