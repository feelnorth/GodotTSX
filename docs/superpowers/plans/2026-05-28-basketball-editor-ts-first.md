# Basketball Godot 编辑器 TS-first Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Basketball 在 Godot 本地/编辑器验收链路中也以 `sample-game/puerts-basketball` 的 TypeScript 玩法为准，GDScript 只保留场景、物理、PAPI 与本地调试宿主职责。

**Architecture:** 先把微信人工包与自动化 smoke 的边界固化成回归，再把现有 TS behaviour host 抽成可在 Node 本地复用的 host harness，最后为 Godot 编辑器增加一个显式 TS-first 本地模式。第一阶段不直接在 Godot 内嵌完整 JS VM；先用可验证的本地 TS host + Godot PAPI 边界锁住玩法所有权，再进入本地进程/Socket 桥。

**Tech Stack:** TypeScript Puerts-style behaviour、Node.js 回归测试、Godot 4 GDScript、微信小游戏 packaging、Superpowers 中文文档。

---

## 文件结构

- Modify: `tests/validate-wechat-minigame-package.cjs`
  - 固化人工微信包不自动运行 `runPapiRuntimeSmoke()`，且 Basketball profile 必须远程 `.pck`。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 保持 runtime smoke 只在自动化 runtime log/session 下启用。
- Create: `tests/basketball-local-ts-first-regression.mjs`
  - 新增本地 TS-first harness 回归，直接加载编译后的 Basketball TS bundle，验证触摸、发球、重生、预得分、得分都由 TS 事件驱动。
- Modify: `package.json`
  - 增加 `test:basketball-local-ts-first` 脚本，并纳入 `test:puerts-basketball-port` 附近的篮球链路。
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
  - 将本地 GDScript 输入入口标记为 local fallback；增加显式 `editor_ts_first_enabled` 开关，打开后本地也不走 `_input -> shoot_ball`。
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
  - 增加 TS-first 本地边界断言：显式 TS-first 模式下不预生成 GDScript-owned ball，输入不走 GDScript shortcut。
- Modify: `tests/godot-basketball-review-regression.cjs`
  - 增加静态回归，防止 Web/TS-first 模式又恢复 GDScript 输入 shortcut。
- Modify: `docs/project/puerts-basketball-godot-migration.md`
  - 记录当前状态：微信人工验收已过，下一阶段是编辑器/本地 TS-first，不再把 GDScript 玩法视为商业证据。

## Task 1: 固化微信人工包边界

**Files:**
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`

- [ ] **Step 1: 写回归断言，人工包不能自动 smoke**

在 `tests/validate-wechat-minigame-package.cjs` 中确认或新增以下断言：

```js
assert.match(gameJs, /function shouldRunPapiSmoke\(\)/);
assert.match(gameJs, /papi-smoke-skipped/);
assert.match(
  gameJs,
  /if \(!shouldRunPapiSmoke\(\)\)[\s\S]*manual-commercial-runtime[\s\S]*papi-smoke-skipped[\s\S]*Promise\.resolve/,
  "manual WeChat commercial runtime must not auto-run PAPI smoke or mutate the basketball game state.",
);
```

- [ ] **Step 2: 写回归断言，Basketball 手动/运行包必须远程 `.pck`**

在同一文件的 Basketball profile 分支中新增：

```js
const pckAsset = manifest.assets.find(asset => asset.target === "godot/index.pck");
assert.strictEqual(pckAsset.packaging, "remote", "Basketball WeChat runtime must load godot/index.pck as a remote asset.");
assert.ok(pckAsset.remoteUrl, "Basketball remote godot/index.pck must include remoteUrl.");
assert.ok(!fs.existsSync(path.join(packageDir, "godot", "index.pck")), "Remote godot/index.pck must not be copied into the mini-game package.");
assert.ok(gameJs.includes(pckAsset.remoteUrl), "game.js must include the remote godot/index.pck URL.");
```

- [ ] **Step 3: 运行包校验**

Run:

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
npm run package:wechat-minigame
node tests/validate-wechat-minigame-package.cjs
```

Expected: PASS。

- [ ] **Step 4: 提交**

```powershell
git add tests/validate-wechat-minigame-package.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs
git commit -m "test: lock manual basketball wechat package boundary"
```

## Task 2: 新增本地 TS-first harness 回归

**Files:**
- Create: `tests/basketball-local-ts-first-regression.mjs`
- Modify: `package.json`

- [ ] **Step 1: 创建本地 TS-first 测试文件**

创建 `tests/basketball-local-ts-first-regression.mjs`，内容：

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "basketball-local-ts-first");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({
  root,
  sourceDir: "sample-game/puerts-basketball",
  outputDir,
});
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const entry = require(path.join(outputDir, "entry.js"));
const calls = [];
const events = [];
const scheduled = [];
let now = 1000;
let ballIndex = 0;

const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "papi.object.call" && params.method === "spawn_ball") {
      ballIndex += 1;
      return { __godotType: "ObjectRef", handle: `basketball_ball_${ballIndex}`, className: "RigidBody3D" };
    }
    return null;
  },
};

const context = {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => now,
  setTimeout(callback, ms) {
    scheduled.push({ callback, ms });
    return scheduled.length;
  },
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
};

const host = entry.createGodotJsBehaviourHost(bridge, context);
await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "basketball_manager",
    object: { __godotType: "ObjectRef", handle: "basketball_manager", className: "BasketballGameManager" },
  },
});

assert.deepEqual(events.map(event => event.type), ["basketball-ts-ball-spawned"]);
assert.equal(events[0].detail.ball.handle, "basketball_ball_1");

await host.dispatchEvent({ type: "wechat.touch_start", payload: { touches: [{ identifier: 1 }] } });
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
now = 1750;
await host.dispatchEvent({ type: "wechat.touch_end", payload: { touches: [] } });
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });

const shot = events.find(event => event.type === "basketball-ts-shot");
assert.ok(shot, "local TS-first harness must emit basketball-ts-shot.");
assert.deepEqual(shot.detail.velocity, { __godotType: "Vector3", x: 2.5, y: 7.5, z: 0 });
assert.equal(scheduled[0].ms, 500);

scheduled[0].callback();
for (let index = 0; index < 5; index += 1) {
  await Promise.resolve();
}
assert.ok(events.some(event => event.type === "basketball-ts-ball-spawned" && event.detail.ball.handle === "basketball_ball_2"));

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "basketball_ball_2",
    object: { __godotType: "ObjectRef", handle: "basketball_ball_2", className: "RigidBody3D" },
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_2",
    other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" },
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_2",
    other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" },
  },
});

assert.ok(events.some(event => event.type === "basketball-ts-prescore"), "local TS-first harness must emit basketball-ts-prescore.");
assert.ok(events.some(event => event.type === "basketball-ts-score"), "local TS-first harness must emit basketball-ts-score.");
assert.deepEqual(
  calls.filter(call => call.op === "papi.object.call").map(call => call.params.method),
  ["spawn_ball", "spawn_ball", "record_prescore", "record_score"],
);
assert.ok(
  calls.some(call => call.op === "papi.object.set" && call.params.property === "linear_velocity"),
  "TS must drive Godot ball velocity through PAPI.",
);

console.log("Basketball local TS-first regression passed.");
```

- [ ] **Step 2: 运行红灯/绿灯**

Run:

```powershell
node tests/basketball-local-ts-first-regression.mjs
```

Expected: PASS，输出 `Basketball local TS-first regression passed.`。

- [ ] **Step 3: 增加 package script**

在 `package.json` 的 scripts 中增加：

```json
"test:basketball-local-ts-first": "npm run build && node tests/basketball-local-ts-first-regression.mjs"
```

- [ ] **Step 4: 运行脚本**

Run:

```powershell
npm run test:basketball-local-ts-first
```

Expected: PASS。

- [ ] **Step 5: 提交**

```powershell
git add tests/basketball-local-ts-first-regression.mjs package.json
git commit -m "test: add basketball local ts-first harness"
```

## Task 3: Godot 本地 TS-first 模式边界

**Files:**
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `tests/godot-basketball-review-regression.cjs`

- [ ] **Step 1: 增加显式开关**

在 `BasketballGameManager.gd` export 区域增加：

```gdscript
@export var editor_ts_first_enabled := false
```

把 `_should_use_local_gdscript_gameplay()` 改成：

```gdscript
func _should_use_local_gdscript_gameplay() -> bool:
	return not OS.has_feature("web") and not editor_ts_first_enabled
```

- [ ] **Step 2: 增加本地边界快照字段**

在 `get_commercial_scene_snapshot()` 返回值中增加：

```gdscript
"editorTsFirstEnabled": editor_ts_first_enabled,
"localGdscriptGameplayEnabled": _should_use_local_gdscript_gameplay(),
```

- [ ] **Step 3: 增加 headless 断言**

在 `headless_basketball_validation.gd` 已实例化场景后增加：

```gdscript
manager.set("editor_ts_first_enabled", true)
manager.reset_game()
var ts_first_snapshot = manager.get_commercial_scene_snapshot()
_check(ts_first_snapshot.get("editorTsFirstEnabled") == true, "basketball_editor_ts_first_flag_enabled")
_check(ts_first_snapshot.get("localGdscriptGameplayEnabled") == false, "basketball_editor_ts_first_disables_local_gdscript_gameplay")
var before_ts_first_input = manager.get_game_state()
var mouse_down_ts_first := InputEventMouseButton.new()
mouse_down_ts_first.button_index = MOUSE_BUTTON_LEFT
mouse_down_ts_first.pressed = true
Input.parse_input_event(mouse_down_ts_first)
await process_frame
var after_ts_first_input = manager.get_game_state()
_check(after_ts_first_input.get("pressed") == before_ts_first_input.get("pressed"), "basketball_editor_ts_first_input_not_handled_by_gdscript")
manager.set("editor_ts_first_enabled", false)
manager.reset_game()
```

- [ ] **Step 4: 增加静态回归**

在 `tests/godot-basketball-review-regression.cjs` 增加：

```js
assert.match(
  managerSource,
  /@export var editor_ts_first_enabled := false/,
  "Basketball manager must expose an explicit local TS-first flag.",
);
assert.match(
  managerSource,
  /not OS\.has_feature\("web"\) and not editor_ts_first_enabled/,
  "Local GDScript gameplay must be disabled in Web and explicit editor TS-first mode.",
);
```

- [ ] **Step 5: 运行 Godot 回归**

Run:

```powershell
npm run test:godot-basketball-review-regression
npm run test:godot-basketball
```

Expected: both PASS。

- [ ] **Step 6: 提交**

```powershell
git add godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd godot-js-bridge-demo/tests/headless_basketball_validation.gd tests/godot-basketball-review-regression.cjs
git commit -m "test: gate basketball editor ts-first mode"
```

## Task 4: 文档收敛

**Files:**
- Modify: `docs/project/puerts-basketball-godot-migration.md`
- Modify: `docs/superpowers/specs/2026-05-28-basketball-ts-first-commercial-design.md`

- [ ] **Step 1: 更新迁移文档**

在 `docs/project/puerts-basketball-godot-migration.md` 增加：

```md
## 微信人工验收通过后的 TS-first 收敛

截至 2026-05-28，Basketball 微信人工验收已通过：Godot WebGL direct 渲染真实 Godot 3D 篮球场景，`.pck` 通过远程资源加载，人工包默认不运行 `runPapiRuntimeSmoke()`，避免自动投篮和计分污染人工画面。

下一阶段的商业目标是让 Godot 本地/编辑器验收也以 `sample-game/puerts-basketball` 的 TypeScript 玩法链路为准。`BasketballGameManager.gd` 保留场景、物理、PAPI service 和本地调试宿主职责，但在 `editor_ts_first_enabled` 或 Web 模式下不再用 `_input -> shoot_ball` 作为玩法入口。

当前本地 TS-first 证据由 `npm run test:basketball-local-ts-first` 提供；它加载同一份 Basketball TS bundle，验证触摸、发球、重生、预得分和得分均来自 TS behaviour。后续若接入 Godot 编辑器内 Node/Socket host，应继续复用这条 TS behaviour host 语义，而不是在 GDScript 里重写玩法。
```

- [ ] **Step 2: 更新 spec**

在 `docs/superpowers/specs/2026-05-28-basketball-ts-first-commercial-design.md` 的完成定义中补充：

```md
- 微信人工包必须远程加载 `.pck`，且默认跳过 PAPI smoke。
- 本地/编辑器 TS-first 阶段必须有 `test:basketball-local-ts-first` 证据。
- `editor_ts_first_enabled` 打开后，Godot 不得用 GDScript `_input -> shoot_ball` 作为玩法入口。
```

- [ ] **Step 3: 提交**

```powershell
git add docs/project/puerts-basketball-godot-migration.md docs/superpowers/specs/2026-05-28-basketball-ts-first-commercial-design.md
git commit -m "docs: record basketball editor ts-first boundary"
```

## Task 5: 阶段验证与推送

**Files:**
- No source changes expected after this task unless verification finds a defect.

- [ ] **Step 1: 运行核心回归**

Run:

```powershell
npm run test:basketball-local-ts-first
npm run test:puerts-basketball-port
npm run test:godot-basketball-review-regression
npm run test:godot-basketball
```

Expected: all PASS。

- [ ] **Step 2: 运行微信包和远程资源回归**

Run:

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-remote-assets
```

Expected: PASS。

- [ ] **Step 3: 检查 diff**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` 无输出，工作区只包含计划内变更或已经提交干净。

- [ ] **Step 4: 推送**

Run:

```powershell
git push origin main:master
```

Expected: push succeeds。

## 自查

- Spec coverage: Task 1 覆盖微信人工包边界；Task 2 覆盖本地 TS-first 玩法证据；Task 3 覆盖 Godot 编辑器/本地 GDScript shortcut 下线边界；Task 4 覆盖中文文档；Task 5 覆盖验证与推送。
- Placeholder scan: 本计划没有 TBD/TODO/“类似 Task N”占位；每个任务都有具体文件、代码片段、命令和期望结果。
- Type consistency: 统一使用 `editor_ts_first_enabled`、`test:basketball-local-ts-first`、`basketball-ts-shot`、`basketball-ts-prescore`、`basketball-ts-score`。
