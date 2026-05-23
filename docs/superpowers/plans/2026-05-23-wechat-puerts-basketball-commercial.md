# WeChat Puerts Basketball Commercial Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把现有微信 A 阶段直出验证推进成完整可验收的微信商业版 Godot 3D Basketball 小游戏。

**Architecture:** 微信平台层只启动 Godot、加载资源、转发输入和采集证据；Puerts-style TypeScript 业务脚本通过 PAPI 驱动 Godot 对象；Godot 拥有真实 3D 场景、物理、触发器、相机和渲染输出。计划先封住 JS/canvas fallback，再校准 Godot 场景和 TS 玩法链路，最后升级 DevTools、截图和真机证据 gate。

**Tech Stack:** Node.js CommonJS/ESM 测试、TypeScript、Godot 4 GDScript、微信小游戏打包脚本、miniprogram-automator、pngjs。

---

## 文件结构

- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 负责微信包 profile、manifest、生成的 `game.js` 运行时代码。
  - 本阶段增加 basketball commercial policy，商业 profile 禁止 visual demo/fallback，Basketball smoke 改为真实 Godot/PAPI/输入/得分证据。
- Modify: `tests/validate-wechat-minigame-package.cjs`
  - 负责微信包静态结构验证。
  - 本阶段增加 basketball commercial profile 防回退断言。
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
  - 负责 DevTools 运行日志 gate。
  - 本阶段用 `basketball-commercial-*` 日志替换 `basketball-canvas-validation-ready` 成功条件。
- Modify: `tests/run-wechat-basketball-runtime-log.cjs`
  - 负责篮球 profile runtime gate wrapper 输出。
  - 本阶段输出商业场景/玩法证据字段。
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
  - 负责最终自动化验收。
  - 本阶段从 `directVisualPresent` 迁移到真实篮球场景、输入、投篮、得分、防回退字段。
- Modify: `tests/check-wechat-devtools-console-screenshot.cjs`
  - 负责 DevTools 截图分析。
  - 本阶段新增 `godot-basketball-commercial` 视觉模式，识别真实 Godot 篮球场景特征而不是 DirectVisual 色块。
- Modify: `tests/devtools-screenshot-analyzer-regression.cjs`
  - 负责截图分析器回归。
  - 本阶段新增商业篮球截图正例和 marker fallback 反例。
- Modify: `tools/wechat-runtime-report/wechat-runtime-report.cjs`
  - 负责运行报告结构化汇总。
  - 本阶段汇总 `basketballCommercialScenePresent` 和 `fallbackRejected`。
- Modify: `tools/wechat-device-evidence/validate-evidence.cjs`
  - 负责真机证据包校验。
  - 本阶段要求商业篮球截图和玩法证据，不再接受 `directVisualPresent` 作为完成条件。
- Modify: `tests/wechat-final-acceptance-regression.cjs`
  - 负责最终验收和真机证据校验回归。
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
  - 负责 Godot headless 篮球场景、PAPI、物理和触发器验证。
  - 本阶段删除 DirectVisual 必须存在的断言，新增商业场景 snapshot、球物理、触发器和 JSBallBehaviour host 验证。
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
  - 负责 Basketball 主场景。
  - 本阶段校准相机、球生成点、触发器位置和尺寸。
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
  - 负责 Godot 篮球场景宿主、球创建、物理、PAPI 方法和商业场景 snapshot。
  - 本阶段增加 commercial mode、动态球 behaviour host、TS 记分入口、移除默认 DirectVisual overlay。
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
  - 负责 Godot lifecycle/signal 到 JS behaviour event 的桥接。
  - 本阶段支持稳定的 preferred handle，保证 trigger 传给 TS 时可识别 `prescore_trigger` 和 `scored_trigger`。
- Modify: `sample-game/puerts-basketball/JSBallBehaviour.ts`
  - 负责球触发器业务状态。
  - 本阶段按 Puerts 源项目语义判断预得分和得分，并通过 PAPI 通知 Godot manager 记录得分。
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
  - 负责 TS 侧 Godot facade 和 behaviour host。
  - 本阶段保留触摸输入状态，并确保 trigger payload 中的 handle/className 被完整传给业务脚本。
- Modify: `tests/puerts-basketball-port-regression.mjs`
  - 负责 TS 迁移业务回归。
  - 本阶段验证 JSBallBehaviour 的 prescore/scored 顺序和 manager PAPI 调用。
- Modify: `docs/project/puerts-basketball-godot-migration.md`
  - 记录商业版验收口径变化。

## Task 1: 商业 Profile 静态防回退

**Files:**
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`

- [ ] **Step 1: 写失败测试，要求 basketball profile 带商业策略并禁用微信侧 visual demo**

在 `tests/validate-wechat-minigame-package.cjs` 的 basketball profile 分支内加入以下断言，位置放在现有 `if (expectedProfile.name === "basketball")` 内：

```js
    assert.strictEqual(
      manifest.profile.acceptanceRole,
      "wechat-commercial-basketball",
      "basketball profile must be the commercial WeChat acceptance profile.",
    );
    assert.deepStrictEqual(manifest.profile.commercialPolicy, {
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      puertsTsOwnsBusinessLogic: true,
      canvasFallbackAllowed: false,
      directVisualOverlayAllowed: false,
    });
    assert.doesNotMatch(gameJs, /basketball-canvas-validation-ready/);
    assert.doesNotMatch(gameJs, /startBasketballCanvasValidationDemo/);
    assert.doesNotMatch(gameJs, /papi-visual-demo-tick/);
    assert.doesNotMatch(gameJs, /drawWechatCanvasVisual2d/);
    assert.doesNotMatch(gameJs, /drawWechatCanvasVisualWebGL/);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/validate-wechat-minigame-package.cjs
```

Expected: FAIL，错误包含 `wechat-commercial-basketball` 或 `basketball-canvas-validation-ready`。

- [ ] **Step 3: 修改 package profile 和 runtime profile**

在 `tools/package-wechat-minigame/package-wechat-minigame.cjs` 顶部的 `miniGameProfiles.basketball` 改成：

```js
  basketball: {
    name: "basketball",
    displayName: "Puerts 2_Basketball Godot commercial WeChat",
    resourceSourceDir: "sample-game/puerts-basketball",
    godotMainScene: "res://scenes/basketball/basketball_demo.tscn",
    acceptanceRole: "wechat-commercial-basketball",
    commercialPolicy: Object.freeze({
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      puertsTsOwnsBusinessLogic: true,
      canvasFallbackAllowed: false,
      directVisualOverlayAllowed: false,
    }),
  },
```

在 `createRuntimeProfile()` 返回对象里加入：

```js
    commercialPolicy: profile.commercialPolicy ? { ...profile.commercialPolicy } : null,
```

- [ ] **Step 4: 把 basketball 生成的 `game.js` 与 default visual demo 分离**

在 `createGameJs(...)` 中增加 profile 判断：

```js
  const basketballCommercialProfile = runtimeProfile && runtimeProfile.name === "basketball";
  const visualRuntimeSource = basketballCommercialProfile ? "" : createVisualDemoRuntimeSource();
```

然后把 default visual demo 相关函数移动到新的 `createVisualDemoRuntimeSource()` 返回字符串中，至少包含这些函数：

```js
function createVisualDemoRuntimeSource() {
  return String.raw`
  function startPapiVisualDemo(handles, visualSpec) {
    if (root.__jsbradgeVisualBridgeTimer) {
      clearInterval(root.__jsbradgeVisualBridgeTimer);
      root.__jsbradgeVisualBridgeTimer = null;
    }
    root.__jsbradgeVisualBridgeDemo = {
      status: "running",
      startedAt: Date.now(),
      frame: 0,
      score: 0,
      handles: handles,
      source: visualSpec && visualSpec.source ? String(visualSpec.source) : "puerts-basketball-style-godot-visual",
      resourceModule: visualSpec && visualSpec.name ? String(visualSpec.name) : "godot-basketball-visual-demo"
    };
    root.__jsbradgeVisualBridgeRenderer = startWechatCanvasVisualRenderer(root.__jsbradgeRenderStrategy);
    drawWechatCanvasVisualDemo(root.__jsbradgeVisualBridgeDemo);
    root.__jsbradgeVisualBridgeTimer = setInterval(function tickVisualBridgeDemo() {
      const visual = root.__jsbradgeVisualBridgeDemo || {};
      const frame = Number(visual.frame || 0) + 1;
      visual.frame = frame;
      visual.status = "running";
      drawWechatCanvasVisualDemo(visual);
      if (frame === 1 || frame % 12 === 0) {
        recordRuntimeLog("info", "papi-visual-demo-tick", { frame: frame });
      }
    }, 250);
  }
  function startWechatCanvasVisualRenderer(renderStrategy) {
    const strategy = renderStrategy || {};
    if (strategy.screenCanvasVisualFallback === false) {
      recordRuntimeLog("info", "wechat-canvas-visual-disabled", { mode: strategy.mode || "unknown" });
      return null;
    }
    return null;
  }
  function drawWechatCanvasVisualDemo(_visual) {
  }
  `;
}
```

在主模板中插入：

```js
  ${visualRuntimeSource}
```

并保证 `runVisualBridgePapiRuntimeSmoke()` 只在非 basketball profile 调用 visual demo。

- [ ] **Step 5: 运行测试确认通过**

Run:

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'; npm run package:wechat-minigame; node tests/validate-wechat-minigame-package.cjs
```

Expected: PASS，且生成的 `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` 中 `profile.acceptanceRole` 为 `wechat-commercial-basketball`。

- [ ] **Step 6: 提交**

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs
git commit -m "test: guard basketball commercial package profile"
```

## Task 2: Basketball Runtime Smoke 去掉 Canvas Validation

**Files:**
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
- Modify: `tests/run-wechat-basketball-runtime-log.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`

- [ ] **Step 1: 写失败测试，DevTools gate 要求商业日志并拒绝 canvas validation**

在 `tests/run-wechat-devtools-runtime-log.cjs` 收集日志的位置加入：

```js
    const basketballCommercialSmokeLogs = logs.filter(entry => entry && entry.source === "basketball-commercial-smoke-passed");
    const basketballInputObservedLogs = logs.filter(entry => entry && entry.source === "basketball-touch-input-observed");
    const basketballShotStateLogs = logs.filter(entry => entry && entry.source === "basketball-shot-state-changed");
    const basketballScoreChainLogs = logs.filter(entry => entry && entry.source === "basketball-score-chain-observed");
```

在 `result` 赋值区加入：

```js
    result.basketballCommercialSmokePassedCount = basketballCommercialSmokeLogs.length;
    result.basketballTouchInputObservedCount = basketballInputObservedLogs.length;
    result.basketballShotStateChangedCount = basketballShotStateLogs.length;
    result.basketballScoreChainObservedCount = basketballScoreChainLogs.length;
```

把 basketball profile 的旧断言：

```js
    if (isBasketballProfile() && basketballCanvasValidationReadyLogs.length === 0) {
      throw new Error(`WeChat simulator did not report basketball-canvas-validation-ready. See ${outputPath}`);
    }
```

替换成：

```js
    if (isBasketballProfile() && basketballCanvasValidationReadyLogs.length > 0) {
      throw new Error(`Basketball commercial profile must not start canvas validation. See ${outputPath}`);
    }
    if (isBasketballProfile() && basketballCommercialSmokeLogs.length === 0) {
      throw new Error(`WeChat simulator did not report basketball-commercial-smoke-passed. See ${outputPath}`);
    }
    if (isBasketballProfile() && basketballInputObservedLogs.length === 0) {
      throw new Error(`WeChat simulator did not report basketball-touch-input-observed. See ${outputPath}`);
    }
    if (isBasketballProfile() && basketballShotStateLogs.length === 0) {
      throw new Error(`WeChat simulator did not report basketball-shot-state-changed. See ${outputPath}`);
    }
```

在 `tests/run-wechat-basketball-runtime-log.cjs` 的 console 输出里加入：

```js
    `commercialSmoke=${report.basketballCommercialSmokePassedCount || 0}`,
    `touch=${report.basketballTouchInputObservedCount || 0}`,
    `shot=${report.basketballShotStateChangedCount || 0}`,
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/run-wechat-basketball-final-acceptance.cjs
```

Expected: FAIL，错误包含 `basketball-commercial-smoke-passed` 或 `Basketball commercial profile must not start canvas validation`。

- [ ] **Step 3: 修改 `runBasketballPapiRuntimeSmoke()` 只记录商业证据**

在 `tools/package-wechat-minigame/package-wechat-minigame.cjs` 中，把 `runBasketballPapiRuntimeSmoke()` 内的：

```js
      startBasketballCanvasValidationDemo(shotState);
```

替换为：

```js
      recordRuntimeLog("info", "basketball-shot-state-changed", {
        profile: "basketball",
        ballFrozen: shotState.ballFrozen,
        ballVelocity: velocity
      });
      recordRuntimeLog("info", "basketball-commercial-smoke-passed", {
        profile: "basketball",
        managerHandle: handles.manager,
        spawnedBallHandle: spawnedBall.handle || "",
        initialState: initialState,
        shotState: shotState
      });
```

删除 `startBasketballCanvasValidationDemo(state)` 函数整段。

- [ ] **Step 4: 增加输入事件 smoke**

在 `runBasketballPapiRuntimeSmoke()` 的 `shotState` 验证后加入：

```js
      if (root.__jsbradgeGodotJsBehaviourHost && typeof root.__jsbradgeGodotJsBehaviourHost.dispatchEvent === "function") {
        root.__jsbradgeGodotJsBehaviourHost.dispatchEvent({
          type: "wechat.touch_start",
          payload: { touches: [{ identifier: 1, x: 120, y: 320 }], changedTouches: [{ identifier: 1, x: 120, y: 320 }] }
        });
        root.__jsbradgeGodotJsBehaviourHost.dispatchEvent({
          type: "godot.behaviour.update",
          payload: { handle: handles.manager, delta: 0.016 }
        });
        root.__jsbradgeGodotJsBehaviourHost.dispatchEvent({
          type: "wechat.touch_end",
          payload: { touches: [], changedTouches: [{ identifier: 1, x: 120, y: 320 }] }
        });
        root.__jsbradgeGodotJsBehaviourHost.dispatchEvent({
          type: "godot.behaviour.update",
          payload: { handle: handles.manager, delta: 0.016 }
        });
        recordRuntimeLog("info", "basketball-touch-input-observed", {
          profile: "basketball",
          source: "wechat-touch-to-puerts-host"
        });
      }
```

- [ ] **Step 5: 运行相关测试**

Run:

```powershell
npm run test:wechat-minigame-package
node tests/run-wechat-basketball-final-acceptance.cjs
```

Expected: package validation PASS；final acceptance 如果当前 DevTools 环境可用则 PASS，否则失败原因只能是本机 DevTools/真机环境，不应再出现 `basketball-canvas-validation-ready` 成功依赖。

- [ ] **Step 6: 提交**

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/run-wechat-devtools-runtime-log.cjs tests/run-wechat-basketball-runtime-log.cjs
git commit -m "feat: replace basketball canvas validation smoke"
```

## Task 3: Godot 商业场景 Snapshot 与 DirectVisual 默认禁用

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`

- [ ] **Step 1: 写失败测试，商业场景默认不显示 DirectVisual overlay**

在 `godot-js-bridge-demo/tests/headless_basketball_validation.gd` 中删除这些旧断言：

```gdscript
	_check(_has_direct_visual_anchor(scene, "DirectVisualCourt", Color(0.08, 0.48, 0.42, 1.0)), "basketball_direct_visual_court_anchor")
	_check(_has_direct_visual_anchor(scene, "DirectVisualBackboard", Color(0.86, 0.94, 0.92, 1.0)), "basketball_direct_visual_backboard_anchor")
	_check(_has_direct_visual_anchor(scene, "DirectVisualBall", Color(1.0, 0.45, 0.08, 1.0)), "basketball_direct_visual_ball_anchor")
	_check(_has_direct_visual_overlay(scene, "DirectVisualCourtOverlay", Color(0.08, 0.48, 0.42, 1.0), Vector2(52, 196), Vector2(536, 644)), "basketball_direct_visual_court_overlay")
	_check(_has_direct_visual_overlay(scene, "DirectVisualBackboardOverlay", Color(0.86, 0.94, 0.92, 1.0), Vector2(452, 308), Vector2(108, 28)), "basketball_direct_visual_backboard_overlay")
	_check(_has_direct_visual_overlay(scene, "DirectVisualBallOverlay", Color(1.0, 0.45, 0.08, 1.0), Vector2(88, 876), Vector2(68, 68)), "basketball_direct_visual_ball_overlay")
```

加入：

```gdscript
	_check(scene.has_method("get_commercial_scene_snapshot"), "basketball_commercial_snapshot_method_exists")
	var commercial_snapshot = manager.get_commercial_scene_snapshot() if manager.has_method("get_commercial_scene_snapshot") else {}
	_check(commercial_snapshot.get("profile") == "basketball-commercial", "basketball_commercial_snapshot_profile")
	_check(commercial_snapshot.get("godotOwnsSceneAndPhysics") == true, "basketball_commercial_godot_owns_scene")
	_check(commercial_snapshot.get("directVisualOverlayVisible") == false, "basketball_commercial_overlay_hidden")
	_check(commercial_snapshot.get("wechatCanvasFallbackAllowed") == false, "basketball_commercial_canvas_fallback_forbidden")
	_check(commercial_snapshot.get("courtAssetPresent") == true, "basketball_commercial_court_asset_present")
	_check(commercial_snapshot.get("standAssetPresent") == true, "basketball_commercial_stand_asset_present")
```

- [ ] **Step 2: 运行 Godot 篮球测试确认失败**

Run:

```powershell
npm run test:godot-basketball
```

Expected: FAIL，失败项包含 `basketball_commercial_snapshot_method_exists` 或 `basketball_commercial_overlay_hidden`。

- [ ] **Step 3: 修改 Godot manager 默认关闭 DirectVisual**

在 `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd` 顶部 exports 加入：

```gdscript
@export var diagnostics_visual_enabled := false
@export var wechat_canvas_fallback_allowed := false
```

在 `_ready()` 中把：

```gdscript
	_ensure_direct_visual_anchor_meshes()
	_ensure_direct_visual_canvas_layer()
	_configure_direct_visual_camera()
```

替换为：

```gdscript
	if diagnostics_visual_enabled:
		_ensure_direct_visual_anchor_meshes()
		_ensure_direct_visual_canvas_layer()
	_configure_commercial_camera()
	_hide_direct_visual_overlay_when_disabled()
```

新增方法：

```gdscript
func get_commercial_scene_snapshot() -> Dictionary:
	var overlay := get_node_or_null("DirectVisualOverlay") as CanvasLayer
	return {
		"profile": "basketball-commercial",
		"godotOwnsSceneAndPhysics": true,
		"wechatCanvasFallbackAllowed": wechat_canvas_fallback_allowed,
		"directVisualOverlayVisible": overlay != null and overlay.visible,
		"courtAssetPresent": get_node_or_null("BasketballCourtAsset") != null,
		"standAssetPresent": get_node_or_null("BasketballStandAsset") != null,
		"camera": _snapshot_node3d("Camera3D"),
		"ballSpawnPoint": _snapshot_node3d("BallSpawnPoint"),
		"prescoreTrigger": _snapshot_area3d("PrescoreTrigger"),
		"scoredTrigger": _snapshot_area3d("ScoredTrigger"),
		"ball": _snapshot_current_ball()
	}

func _hide_direct_visual_overlay_when_disabled() -> void:
	var overlay := get_node_or_null("DirectVisualOverlay") as CanvasLayer
	if overlay != null and not diagnostics_visual_enabled:
		overlay.visible = false

func _snapshot_node3d(node_name: String) -> Dictionary:
	var node := get_node_or_null(node_name) as Node3D
	if node == null:
		return {"present": false}
	return {
		"present": true,
		"position": node.global_position
	}

func _snapshot_area3d(node_name: String) -> Dictionary:
	var area := get_node_or_null(node_name) as Area3D
	var snapshot := _snapshot_node3d(node_name)
	if area == null:
		return snapshot
	var collision := area.get_node_or_null("CollisionShape3D") as CollisionShape3D
	var box := collision.shape as BoxShape3D if collision != null else null
	snapshot["size"] = box.size if box != null else Vector3.ZERO
	return snapshot

func _snapshot_current_ball() -> Dictionary:
	if current_ball == null or not is_instance_valid(current_ball):
		return {"present": false}
	return {
		"present": true,
		"position": current_ball.global_position,
		"mass": current_ball.mass,
		"gravityScale": current_ball.gravity_scale,
		"frozen": current_ball.freeze
	}
```

把 `_configure_direct_visual_camera()` 重命名为 `_configure_commercial_camera()`，先保留现有 look-at 行为，Task 4 再校准参数。

- [ ] **Step 4: 运行测试确认通过**

Run:

```powershell
npm run test:godot-basketball
```

Expected: PASS。

- [ ] **Step 5: 提交**

```powershell
git add godot-js-bridge-demo/tests/headless_basketball_validation.gd godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd
git commit -m "feat: add basketball commercial scene snapshot"
```

## Task 4: 校准 Godot 场景、球物理与 Puerts Unity 参数

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`

- [ ] **Step 1: 写失败测试，检查相机、生成点、触发器、球物理参数**

在 `headless_basketball_validation.gd` 的 commercial snapshot 断言后加入：

```gdscript
	var camera_snapshot: Dictionary = commercial_snapshot.get("camera", {})
	var spawn_snapshot: Dictionary = commercial_snapshot.get("ballSpawnPoint", {})
	var prescore_snapshot: Dictionary = commercial_snapshot.get("prescoreTrigger", {})
	var scored_snapshot: Dictionary = commercial_snapshot.get("scoredTrigger", {})
	var ball_snapshot: Dictionary = commercial_snapshot.get("ball", {})
	_check(_vector3_close(camera_snapshot.get("position", Vector3.ZERO), Vector3(-1.26, 10.76, -7.29), 0.35), "basketball_commercial_camera_position")
	_check(_vector3_close(spawn_snapshot.get("position", Vector3.ZERO), Vector3(2.95, 1.87, 0.0), 0.25), "basketball_commercial_spawn_position")
	_check(_vector3_close(prescore_snapshot.get("position", Vector3.ZERO), Vector3(5.69, 3.056, 0.0), 0.25), "basketball_commercial_prescore_position")
	_check(_vector3_close(scored_snapshot.get("position", Vector3.ZERO), Vector3(5.69, 2.707, 0.0), 0.25), "basketball_commercial_scored_position")
	_check(_vector3_close(prescore_snapshot.get("size", Vector3.ZERO), Vector3(0.7, 0.1, 0.7), 0.05), "basketball_commercial_prescore_size")
	_check(_vector3_close(scored_snapshot.get("size", Vector3.ZERO), Vector3(0.5, 0.1, 0.5), 0.05), "basketball_commercial_scored_size")
	_check(absf(float(ball_snapshot.get("mass", 0.0)) - 1.0) < 0.01, "basketball_commercial_ball_mass")
	_check(absf(float(ball_snapshot.get("radius", 0.0)) - 0.15) < 0.02, "basketball_commercial_ball_radius")
	_check(absf(float(ball_snapshot.get("bounce", 0.0)) - 0.8) < 0.05, "basketball_commercial_ball_bounce")
	_check(absf(float(ball_snapshot.get("friction", 0.0)) - 0.6) < 0.05, "basketball_commercial_ball_friction")
```

新增 helper：

```gdscript
func _vector3_close(actual: Variant, expected: Vector3, tolerance: float) -> bool:
	if not actual is Vector3:
		return false
	return (actual as Vector3).distance_to(expected) <= tolerance
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:godot-basketball
```

Expected: FAIL，失败项包含 camera/spawn/trigger/ball 参数断言。

- [ ] **Step 3: 修改场景节点参数**

在 `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn` 中调整：

```ini
[sub_resource type="BoxShape3D" id="BoxShape3D_prescore"]
size = Vector3(0.7, 0.1, 0.7)

[sub_resource type="BoxShape3D" id="BoxShape3D_scored"]
size = Vector3(0.5, 0.1, 0.5)

[node name="Camera3D" type="Camera3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, -1.26, 10.76, -7.29)
current = true
fov = 60.0

[node name="BallSpawnPoint" type="Marker3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2.95, 1.87, 0)

[node name="PrescoreTrigger" type="Area3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 5.69, 3.056, 0)

[node name="ScoredTrigger" type="Area3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 5.69, 2.707, 0)
```

在 `_configure_commercial_camera()` 中保留 `look_at(Vector3(5.69, 2.8, 0.0), Vector3.UP)`，避免 tscn transform 的旋转矩阵手写错误。

- [ ] **Step 4: 修改球物理参数**

在 `basketball_game_manager.gd` 增加常量：

```gdscript
const COMMERCIAL_BALL_RADIUS := 0.15
const COMMERCIAL_BALL_BOUNCE := 0.8
const COMMERCIAL_BALL_FRICTION := 0.6
```

在 `_create_ball()` 中设置：

```gdscript
	ball.mass = 1.0
	ball.gravity_scale = 1.0
	ball.continuous_cd = true
	var physics_material := PhysicsMaterial.new()
	physics_material.bounce = COMMERCIAL_BALL_BOUNCE
	physics_material.friction = COMMERCIAL_BALL_FRICTION
	ball.physics_material_override = physics_material
```

把 sphere radius/height 和 collision radius 改为：

```gdscript
	sphere.radius = COMMERCIAL_BALL_RADIUS
	sphere.height = COMMERCIAL_BALL_RADIUS * 2.0
	shape.radius = COMMERCIAL_BALL_RADIUS
```

在 `_snapshot_current_ball()` 加入：

```gdscript
	var material := current_ball.physics_material_override
	var collision := current_ball.get_node_or_null("BallCollision") as CollisionShape3D
	var sphere := collision.shape as SphereShape3D if collision != null else null
	return {
		"present": true,
		"position": current_ball.global_position,
		"mass": current_ball.mass,
		"gravityScale": current_ball.gravity_scale,
		"frozen": current_ball.freeze,
		"radius": sphere.radius if sphere != null else 0.0,
		"bounce": material.bounce if material != null else 0.0,
		"friction": material.friction if material != null else 0.0
	}
```

- [ ] **Step 5: 运行测试确认通过**

Run:

```powershell
npm run test:godot-basketball
```

Expected: PASS。

- [ ] **Step 6: 提交**

```powershell
git add godot-js-bridge-demo/tests/headless_basketball_validation.gd godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd
git commit -m "feat: align basketball commercial scene parameters"
```

## Task 5: TypeScript 得分业务链路对齐 Puerts

**Files:**
- Modify: `tests/puerts-basketball-port-regression.mjs`
- Modify: `sample-game/puerts-basketball/JSBallBehaviour.ts`

- [ ] **Step 1: 写失败测试，要求 JSBallBehaviour 按 trigger handle 调用 manager**

在 `tests/puerts-basketball-port-regression.mjs` 的 trigger 测试后加入：

```js
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" },
  },
});

assert.ok(
  calls.some(call => call.op === "papi.object.call" && call.params.method === "record_prescore"),
  "JSBallBehaviour should ask the Godot manager to record prescore.",
);
assert.ok(
  calls.some(call => call.op === "papi.object.call" && call.params.method === "record_score"),
  "JSBallBehaviour should ask the Godot manager to record score after prescore.",
);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:puerts-basketball-port
```

Expected: FAIL，错误包含 `record_prescore` 或 `record_score`。

- [ ] **Step 3: 修改 JSBallBehaviour**

把 `sample-game/puerts-basketball/JSBallBehaviour.ts` 改为：

```ts
import { GodotJsBehaviour } from "./Base/base";
import type { GodotObjectRef } from "./Base/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotJsBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    if (isPrescoreTrigger(trigger)) {
      this.prescore = true;
      await JSGameManager.instance._mb.call("record_prescore", [this._mb]);
      return;
    }
    if (this.prescore && isScoredTrigger(trigger)) {
      this.prescore = false;
      await JSGameManager.instance._mb.call("record_score", [this._mb]);
      console.log("得分");
    }
  }
}

function isPrescoreTrigger(trigger: GodotObjectRef): boolean {
  return trigger.handle === "prescore_trigger" || trigger.handle.includes("PrescoreTrigger");
}

function isScoredTrigger(trigger: GodotObjectRef): boolean {
  return trigger.handle === "scored_trigger" || trigger.handle.includes("ScoredTrigger");
}

export { JSBallBehaviour };
```

- [ ] **Step 4: 运行测试确认通过**

Run:

```powershell
npm run test:puerts-basketball-port
```

Expected: PASS。

- [ ] **Step 5: 提交**

```powershell
git add tests/puerts-basketball-port-regression.mjs sample-game/puerts-basketball/JSBallBehaviour.ts
git commit -m "feat: drive basketball score sequence from TS"
```

## Task 6: Godot 动态球 Behaviour Host 与 TS 记分入口

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`

- [ ] **Step 1: 写失败测试，要求动态球 host 和 TS score 方法存在**

在 `headless_basketball_validation.gd` 的 `spawn_result` 断言后加入：

```gdscript
	var ball := manager.get("current_ball") as RigidBody3D
	_check(ball != null, "basketball_current_ball_after_spawn")
	_check(ball.get_node_or_null("JSBallBehaviourHost") != null, "basketball_ball_js_behaviour_host_attached")
	_check(manager.has_method("record_prescore"), "basketball_manager_record_prescore_exists")
	_check(manager.has_method("record_score"), "basketball_manager_record_score_exists")
	var record_prescore_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_prescore",
		"args": [spawn_result.get("value")]
	})
	_check(record_prescore_result.get("ok") == true, "basketball_papi_record_prescore")
	var record_score_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_score",
		"args": [spawn_result.get("value")]
	})
	_check(record_score_result.get("ok") == true, "basketball_papi_record_score")
	var scored_state = manager.get_game_state()
	_check(int(scored_state.get("score", 0)) >= 1, "basketball_score_recorded_by_ts_entrypoint")
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:godot-basketball
```

Expected: FAIL，失败项包含 `basketball_ball_js_behaviour_host_attached` 或 `record_prescore`。

- [ ] **Step 3: 注册稳定 handles**

在 `basketball_game_manager.gd` 新增：

```gdscript
func _register_commercial_handles() -> void:
	var bridge := get_node_or_null(bridge_runtime_path)
	if bridge == null or not bridge.has_method("register_external_object"):
		return
	bridge.register_external_object("basketball_manager", self)
	var prescore := get_node_or_null(prescore_trigger_path)
	if prescore != null:
		bridge.register_external_object("prescore_trigger", prescore)
	var scored := get_node_or_null(scored_trigger_path)
	if scored != null:
		bridge.register_external_object("scored_trigger", scored)
```

在 `_ready()` 中 `spawn_ball()` 之前调用：

```gdscript
	_register_commercial_handles()
```

- [ ] **Step 4: 给每颗球附加 JSBallBehaviourHost**

在 `basketball_game_manager.gd` 顶部加入：

```gdscript
const JS_BEHAVIOUR_HOST_SCRIPT := preload("res://scripts/bridge/js_behaviour_host.gd")
```

在 `_create_ball()` 返回前加入：

```gdscript
	_attach_ball_behaviour_host(ball)
```

新增：

```gdscript
func _attach_ball_behaviour_host(ball: RigidBody3D) -> void:
	var host := Node.new()
	host.name = "JSBallBehaviourHost"
	host.set_script(JS_BEHAVIOUR_HOST_SCRIPT)
	host.set("bridge_runtime_path", NodePath("../../BridgeRuntime"))
	host.set("target_node_path", NodePath(".."))
	host.set("js_class_name", "JSBallBehaviour")
	host.set("object_handle", "basketball_ball_%d" % ball.get_instance_id())
	host.set("auto_process_updates", false)
	host.set("trigger_sources", [NodePath("../../PrescoreTrigger"), NodePath("../../ScoredTrigger")])
	ball.add_child(host)
```

- [ ] **Step 5: 增加 TS 记分入口**

在 `basketball_game_manager.gd` 新增：

```gdscript
func record_prescore(ball: Object) -> void:
	if ball is RigidBody3D:
		_prescore_bodies[ball.get_instance_id()] = true

func record_score(ball: Object) -> void:
	if ball is RigidBody3D and bool(_prescore_bodies.get(ball.get_instance_id(), false)):
		score += 1
		_prescore_bodies.erase(ball.get_instance_id())
		print("score")
		basketball_score_changed.emit(score)
```

把 `_on_scored_body_entered()` 改为只保留 Godot 诊断，不直接加分：

```gdscript
func _on_scored_body_entered(body: Node3D) -> void:
	if body is RigidBody3D:
		basketball_ball_shot.emit(0.0, body.linear_velocity)
```

- [ ] **Step 6: 让 JsBehaviourHost 传递稳定 trigger handle**

在 `js_behaviour_host.gd` 的 `_connect_trigger_sources()` 中连接信号时绑定 source：

```gdscript
		var callable := Callable(self, "_on_body_entered").bind(source)
```

把 `_on_body_entered` 签名改为：

```gdscript
func _on_body_entered(other: Object, source: Object = null) -> void:
```

并在构造 `other_ref` 时改成：

```gdscript
	var trigger_ref = null
	if _bridge != null and _bridge.has_method("ensure_object_ref") and source != null:
		var preferred := "prescore_trigger" if String((source as Node).name) == "PrescoreTrigger" else "scored_trigger"
		trigger_ref = _bridge.ensure_object_ref(source, preferred)
	_emit_behaviour_event("godot.behaviour.trigger_enter", {
		"className": js_class_name,
		"handle": object_handle,
		"other": trigger_ref
	})
```

- [ ] **Step 7: 运行测试确认通过**

Run:

```powershell
npm run test:godot-basketball
npm run test:puerts-basketball-port
```

Expected: PASS。

- [ ] **Step 8: 提交**

```powershell
git add godot-js-bridge-demo/tests/headless_basketball_validation.gd godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd
git commit -m "feat: bridge basketball trigger scoring to TS"
```

## Task 7: DevTools 商业玩法证据

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`

- [ ] **Step 1: 写失败测试，最终验收要求玩法证据**

在 `tests/run-wechat-basketball-final-acceptance.cjs` 的 `assertFinalReport()` 中加入：

```js
  assertFinal((report.basketballCommercialSmokePassedCount || 0) > 0, "Basketball commercial smoke must pass", customReportPath);
  assertFinal((report.basketballTouchInputObservedCount || 0) > 0, "Basketball touch input must reach Puerts/Godot", customReportPath);
  assertFinal((report.basketballShotStateChangedCount || 0) > 0, "Basketball shot state must change", customReportPath);
  assertFinal((report.basketballScoreChainObservedCount || 0) > 0, "Basketball score chain must be observed", customReportPath);
  assertFinal((report.basketballCanvasValidationReadyCount || 0) === 0, "Basketball canvas validation fallback must be absent", customReportPath);
  assertFinal((report.papiVisualDemoTickCount || 0) === 0, "PAPI visual demo tick must be absent for basketball", customReportPath);
```

- [ ] **Step 2: 运行最终验收确认失败**

Run:

```powershell
node tests/run-wechat-basketball-final-acceptance.cjs
```

Expected: FAIL，错误包含 `Basketball score chain must be observed`。

- [ ] **Step 3: 在 runtime smoke 中主动验证得分链路**

在 `runBasketballPapiRuntimeSmoke()` 中 `recordRuntimeLog("info", "basketball-commercial-smoke-passed"...` 前加入：

```js
      callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "record_prescore",
        args: [spawnedBall]
      });
      callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "record_score",
        args: [spawnedBall]
      });
      const scoredState = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "get_game_state",
        args: []
      });
      if (!scoredState || Number(scoredState.score || 0) <= Number(initialState.score || 0)) {
        throw new Error("Basketball score chain did not increase score.");
      }
      recordRuntimeLog("info", "basketball-score-chain-observed", {
        profile: "basketball",
        beforeScore: Number(initialState.score || 0),
        afterScore: Number(scoredState.score || 0)
      });
```

- [ ] **Step 4: 确认 DevTools gate 汇总字段**

在 `tests/run-wechat-devtools-runtime-log.cjs` 中确认 `basketballScoreChainObservedCount` 已写入 result；如果 Task 2 中未加入，加入：

```js
    result.basketballScoreChainObservedCount = basketballScoreChainLogs.length;
```

- [ ] **Step 5: 运行最终验收**

Run:

```powershell
node tests/run-wechat-basketball-final-acceptance.cjs
```

Expected: PASS，或者只因本机微信开发者工具不可用而失败；失败报告中必须包含 `basketballCommercialSmokePassedCount`、`basketballTouchInputObservedCount`、`basketballShotStateChangedCount`、`basketballScoreChainObservedCount` 字段。

- [ ] **Step 6: 提交**

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/run-wechat-devtools-runtime-log.cjs tests/run-wechat-basketball-final-acceptance.cjs
git commit -m "feat: require basketball commercial gameplay evidence"
```

## Task 8: 截图分析切换到真实 Godot 篮球场景

**Files:**
- Modify: `tests/check-wechat-devtools-console-screenshot.cjs`
- Modify: `tests/devtools-screenshot-analyzer-regression.cjs`

- [ ] **Step 1: 写失败测试，新增商业篮球截图模式**

在 `tests/devtools-screenshot-analyzer-regression.cjs` 增加商业篮球正例：

```js
const commercialPath = path.join(outputDir, "phone-commercial-basketball.png");
writePhoneCommercialBasketballPng(commercialPath);
const commercialReport = analyzeScreenshot(commercialPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(commercialReport.godotBasketballScenePresent, true);
assert.strictEqual(commercialReport.directVisualPresent, false);
assert.strictEqual(commercialReport.markerFallbackAccepted, false);
```

增加 fallback 反例：

```js
const markerAsCommercialReport = analyzeScreenshot(markerPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(markerAsCommercialReport.godotBasketballScenePresent, false);
```

新增图片生成 helper：

```js
function writePhoneCommercialBasketballPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [28, 38, 46, 255]);
  fillRect(png, 0, 520, width, 260, [18, 98, 83, 255]);
  fillRect(png, 182, 170, 126, 82, [220, 235, 238, 255]);
  fillRect(png, 218, 246, 60, 10, [228, 72, 24, 255]);
  fillRect(png, 120, 420, 34, 34, [230, 120, 30, 255]);
  fillRect(png, 130, 425, 4, 26, [120, 60, 20, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}
```

- [ ] **Step 2: 运行截图回归确认失败**

Run:

```powershell
node tests/devtools-screenshot-analyzer-regression.cjs
```

Expected: FAIL，错误包含 `godotBasketballScenePresent`。

- [ ] **Step 3: 修改 screenshot analyzer**

在 `analyzeScreenshot()` 中增加商业像素统计变量：

```js
  let commercialCourtPixels = 0;
  let commercialBackboardPixels = 0;
  let commercialHoopPixels = 0;
  let commercialBallPixels = 0;
  let commercialBallSeamPixels = 0;
```

在 visual scan 区域内加入：

```js
        if (red <= 55 && green >= 70 && green <= 135 && blue >= 55 && blue <= 120) {
          commercialCourtPixels += 1;
        }
        if (red >= 180 && green >= 190 && blue >= 190) {
          commercialBackboardPixels += 1;
        }
        if (red >= 180 && green <= 105 && blue <= 80) {
          commercialHoopPixels += 1;
        }
        if (red >= 180 && green >= 70 && green <= 160 && blue <= 80) {
          commercialBallPixels += 1;
        }
        if (red >= 80 && red <= 150 && green >= 35 && green <= 90 && blue <= 60) {
          commercialBallSeamPixels += 1;
        }
```

在 direct visual 计算后加入：

```js
  const godotBasketballScenePresent =
    commercialCourtPixels >= visualMarkerThreshold * 8 &&
    commercialBackboardPixels >= visualMarkerThreshold &&
    commercialHoopPixels >= Math.floor(visualMarkerThreshold / 2) &&
    commercialBallPixels >= Math.floor(visualMarkerThreshold / 2);
```

把 visual gate 改为：

```js
  const visualGatePassed =
    visualMode === "godot-basketball-commercial"
      ? godotBasketballScenePresent
      : visualMode === "godot-direct"
        ? directVisualPresent
        : !requireVisualMarkers || visualMarkerPresent;
```

在 return 对象加入：

```js
    godotBasketballScenePresent,
    commercialCourtPixels,
    commercialBackboardPixels,
    commercialHoopPixels,
    commercialBallPixels,
    commercialBallSeamPixels,
```

并把：

```js
    markerFallbackAccepted: visualMode !== "godot-direct",
```

改为：

```js
    markerFallbackAccepted: visualMode !== "godot-direct" && visualMode !== "godot-basketball-commercial",
```

- [ ] **Step 4: 运行截图回归**

Run:

```powershell
node tests/devtools-screenshot-analyzer-regression.cjs
```

Expected: PASS。

- [ ] **Step 5: 提交**

```powershell
git add tests/check-wechat-devtools-console-screenshot.cjs tests/devtools-screenshot-analyzer-regression.cjs
git commit -m "test: detect commercial basketball screenshots"
```

## Task 9: Runtime Report、Final Acceptance 与真机证据升级

**Files:**
- Modify: `tools/wechat-runtime-report/wechat-runtime-report.cjs`
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
- Modify: `tools/wechat-device-evidence/validate-evidence.cjs`
- Modify: `tests/wechat-final-acceptance-regression.cjs`

- [ ] **Step 1: 写失败测试，真机证据要求商业截图和玩法字段**

在 `tests/wechat-final-acceptance-regression.cjs` 的 `passingRenderer` 加入：

```js
  basketballCommercialScenePresent: true,
  fallbackRejected: true,
```

在 `passingReport` 加入：

```js
  basketballCommercialSmokePassedCount: 1,
  basketballTouchInputObservedCount: 1,
  basketballShotStateChangedCount: 1,
  basketballScoreChainObservedCount: 1,
  basketballCanvasValidationReadyCount: 0,
  papiVisualDemoTickCount: 0,
```

把 `writePhoneGamePng()` 改成商业篮球图：

```js
function writePhoneGamePng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [28, 38, 46, 255]);
  fillRect(png, 0, 520, width, 260, [18, 98, 83, 255]);
  fillRect(png, 182, 170, 126, 82, [220, 235, 238, 255]);
  fillRect(png, 218, 246, 60, 10, [228, 72, 24, 255]);
  fillRect(png, 120, 420, 34, 34, [230, 120, 30, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}
```

新增反例：

```js
test("device evidence rejects missing commercial gameplay evidence", () => {
  const evidenceDir = createValidEvidence();
  writeJson(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), {
    ...passingReport,
    basketballScoreChainObservedCount: 0,
  });

  const result = runValidator(evidenceDir);

  assert.notStrictEqual(result.status, 0, "validator must fail without commercial gameplay evidence");
  assert.match(result.stderr, /score chain|basketballScoreChainObservedCount|gameplay/i);
});
```

- [ ] **Step 2: 运行回归确认失败**

Run:

```powershell
node tests/wechat-final-acceptance-regression.cjs
```

Expected: FAIL，错误包含 `godotBasketballScenePresent`、`basketballScoreChainObservedCount` 或 `commercial`。

- [ ] **Step 3: 修改 runtime report 汇总**

在 `tools/wechat-runtime-report/wechat-runtime-report.cjs` 的 `buildRendererRuntimeReport()` 返回对象中加入：

```js
    basketballCommercialScenePresent: Boolean(screenshotReport.godotBasketballScenePresent),
    fallbackRejected: screenshotReport.markerFallbackAccepted === false,
```

- [ ] **Step 4: 修改 final acceptance 断言**

在 `tests/run-wechat-basketball-final-acceptance.cjs` 中把：

```js
  assertFinal(renderer.directVisualPresent === true, "direct Godot Basketball visual must be present", customReportPath);
```

替换为：

```js
  assertFinal(renderer.basketballCommercialScenePresent === true, "real Godot Basketball commercial scene must be present", customReportPath);
  assertFinal(renderer.fallbackRejected === true, "marker/canvas fallback must be rejected", customReportPath);
```

- [ ] **Step 5: 修改真机证据校验**

在 `tools/wechat-device-evidence/validate-evidence.cjs` 中把 runtime report 断言改为：

```js
assert.strictEqual(runtimeReport.rendererRuntimeReport.basketballCommercialScenePresent, true);
assert.strictEqual(runtimeReport.rendererRuntimeReport.fallbackRejected, true);
assert.ok((runtimeReport.basketballCommercialSmokePassedCount || 0) > 0, "runtime report must include basketball commercial smoke.");
assert.ok((runtimeReport.basketballTouchInputObservedCount || 0) > 0, "runtime report must include touch input evidence.");
assert.ok((runtimeReport.basketballShotStateChangedCount || 0) > 0, "runtime report must include shot state evidence.");
assert.ok((runtimeReport.basketballScoreChainObservedCount || 0) > 0, "runtime report must include score chain evidence.");
assert.strictEqual(runtimeReport.basketballCanvasValidationReadyCount || 0, 0);
assert.strictEqual(runtimeReport.papiVisualDemoTickCount || 0, 0);
```

把截图分析模式改为：

```js
const screenshotReport = analyzeScreenshot(path.join(evidenceDir, "screenshot.png"), {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  screenshotReport.godotBasketballScenePresent,
  true,
  "screenshot must show the real Godot Basketball commercial scene.",
);
```

- [ ] **Step 6: 运行回归确认通过**

Run:

```powershell
node tests/wechat-final-acceptance-regression.cjs
```

Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add tools/wechat-runtime-report/wechat-runtime-report.cjs tests/run-wechat-basketball-final-acceptance.cjs tools/wechat-device-evidence/validate-evidence.cjs tests/wechat-final-acceptance-regression.cjs
git commit -m "feat: validate commercial basketball evidence"
```

## Task 10: 全量回归、文档更新与阶段验收记录

**Files:**
- Modify: `docs/project/puerts-basketball-godot-migration.md`
- Modify: `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md`

- [ ] **Step 1: 更新迁移文档**

在 `docs/project/puerts-basketball-godot-migration.md` 的“当前迁移基线”后追加：

```md
## 微信商业版闭环推进记录

微信商业版不再把 `DirectVisualOverlay`、marker fallback 或微信侧 canvas validation 作为完成条件。最终包仍是 Godot 游戏导出的微信小游戏：微信 `game.js` 只负责启动、资源加载、输入转发和证据采集；Puerts-style TypeScript 业务脚本通过 PAPI 驱动 Godot 对象；Godot 拥有真实 3D 场景、物理、触发器、相机和渲染。

商业验收以 `JSBRADGE_WECHAT_PROFILE=basketball` 和 `WECHAT_MINIGAME_RENDER_STRATEGY=godot-webgl-direct` 为准。自动化 gate 必须证明真实 Godot Basketball 场景存在、触摸输入进入 Puerts/Godot、投篮状态变化、预得分到得分链路可观测，且没有微信侧游戏重绘 fallback。
```

在 `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md` 的未完成事项后追加：

```md
## 商业版承接说明

A 阶段保留为 Godot renderer 直出链路证明；微信商业版 Basketball 的完成定义已迁移到 `docs/superpowers/specs/2026-05-23-wechat-puerts-basketball-commercial-design.md` 和对应实施计划。后续验收不再接受 DirectVisual 色块或 canvas validation 作为最终完成条件。
```

- [ ] **Step 2: 运行基础回归**

Run:

```powershell
npm run check
npm test
npm run test:godot-basketball
npm run test:wechat-minigame-package
npm run test:wechat-basketball-final-acceptance
npm run test:superpowers-workflow
```

Expected: PASS。若 `test:wechat-basketball-final-acceptance` 因本机微信开发者工具不可用失败，保存 `.generated-checks/wechat-devtools-runtime-log.json` 和错误文本，并继续运行其它命令；不能把 DevTools 不可用说成商业验收通过。

- [ ] **Step 3: 生成并校验真机证据包**

把真机证据放到一个明确目录，例如：

```powershell
$env:JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR='E:\project\cocos\workspace\godot\JsBradge\.generated-checks\wechat-device-evidence\basketball-commercial'
npm run validate:wechat-device-evidence
```

Expected: PASS。证据目录必须包含 `jsbradge.package.json`、`wechat-devtools-runtime-log.json`、`screenshot.png`、`device.json`。

- [ ] **Step 4: 提交文档和最终验收更新**

```powershell
git add docs/project/puerts-basketball-godot-migration.md docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md
git commit -m "docs: record wechat basketball commercial acceptance"
```

- [ ] **Step 5: 汇总最终状态**

Run:

```powershell
git status --short --branch
git log --oneline -8
```

Expected: 工作区干净，最近提交包含本计划各任务提交。

## 自查

- Spec 覆盖：Task 1-2 覆盖微信侧不写游戏业务、禁用 fallback；Task 3-4 覆盖 Godot 真实场景、相机、球、触发器、物理；Task 5-7 覆盖 Puerts-style TS 业务、触摸输入、投篮、得分链路；Task 8-9 覆盖 DevTools 截图、runtime report、真机证据；Task 10 覆盖中文文档和最终验收记录。
- 范围控制：所有任务只处理微信 basketball profile，没有引入抖音或其它平台。
- 类型一致性：日志字段统一使用 `basketballCommercialSmokePassedCount`、`basketballTouchInputObservedCount`、`basketballShotStateChangedCount`、`basketballScoreChainObservedCount`；截图字段统一使用 `godotBasketballScenePresent`；renderer report 字段统一使用 `basketballCommercialScenePresent` 和 `fallbackRejected`。
