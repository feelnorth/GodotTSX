# Puerts Strict Commercial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 JsBradge 收敛为 Puerts-like 商业方案：平台层只做宿主适配，TS 通过 Godot API/PAPI 驱动真实 Godot 游戏，微信/抖音/Windows/Android 使用同源 TS 并由严格门禁证明无 demo/fallback 捷径。

**Architecture:** 先封商业风险路径，再建立 Godot Input facade 和 TS 主链路，然后重建 SDK 语义矩阵、原生 runtime 同源门禁和最终商业验收报告。每个阶段先写失败测试，再改实现，最后运行对应平台门禁并提交。

**Tech Stack:** Node.js CJS/ESM tests, TypeScript `js-core`, Godot PAPI/GDScript dispatcher, WeChat/Douyin minigame host adapters, QuickJS-ng native runtime scaffold, Superpowers docs.

---

## File Structure

- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 移除商业包里的 direct touch -> behaviour host 链路，删除或隔离 visual/fallback 旧路径。
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
  - 与微信同样封锁 direct touch -> behaviour host 链路，统一商业扫描。
- Modify: `js-core/behaviour-runtime.ts`
  - 移除 `context.input` 的商业职责，BehaviourHost 只处理生命周期/PAPI。
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
  - 移除 sample-local copy 中的 `context.input` 和 `wechat.touch_*` 处理。
- Modify: `sample-game/puerts-basketball/JSGameManager.ts`
  - 改用 Puerts-style Godot Input facade，不直接读 `context.input`。
- Modify: `js-core/generated/godot.generated.ts`
  - 增加或生成 `InputApi` 的商业输入方法。
- Modify: `tools/generate-godot-api/generate-godot-api.cjs`
  - 如果生成器会覆盖 `generated` 文件，更新输入类方法源。
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
  - 补 PAPI dispatcher 的 Input 方法和边沿状态。
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
  - 保留 Godot 场景/物理服务，避免承担商业输入玩法。
- Create: `tests/commercial-package-boundary-regression.cjs`
  - 静态扫描商业包和源码，拒绝 fallback/direct input/demo 标记。
- Create: `tests/godot-input-facade-regression.mjs`
  - 验证 TS 只能通过 Godot Input facade 获取输入语义。
- Modify: `tests/puerts-basketball-port-regression.mjs`
  - 把 direct `wechat.touch_*` smoke 改为 Godot Input facade smoke。
- Modify: `tests/basketball-local-ts-first-regression.mjs`
  - 移除 `context.input` 断言，改断言 PAPI Input 调用。
- Modify: `tests/wechat-commercial-final-acceptance.cjs`
  - 加入商业包硬失败扫描。
- Modify: `tests/douyin-commercial-final-acceptance.cjs`
  - 加入商业包硬失败扫描。
- Create: `tools/commercial-boundary/scan-commercial-boundary.cjs`
  - 可复用扫描器，供微信/抖音/最终 acceptance 调用。
- Modify: `mini-game-host/shared-sdk/capability-matrix.js`
  - 状态模型增加“方法表覆盖”并禁止其作为商业完成。
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
  - 输出真实实现/Godot 替代/平台不支持/方法表覆盖/待实现。
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  - 与新的状态模型保持一致。
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
  - 由生成器更新，不能手写伪闭合。
- Modify: `docs/project/puerts-commercial-gap-matrix.md`
  - 由生成器更新，明确 303 `WX_*` 是方法表覆盖而非完成。
- Modify: `package.json`
  - 新增 `test:commercial-boundary`、`test:godot-input-facade`，并串入 final acceptance。

---

### Task 1: 商业边界扫描器

**Files:**
- Create: `tools/commercial-boundary/scan-commercial-boundary.cjs`
- Create: `tests/commercial-package-boundary-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing test**

Create `tests/commercial-package-boundary-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");

const badDir = path.join(root, "tmp-commercial-boundary-bad");
fs.rmSync(badDir, { recursive: true, force: true });
fs.mkdirSync(badDir, { recursive: true });
fs.writeFileSync(path.join(badDir, "game.js"), `
  wx.onTouchStart(function (event) {
    dispatchGodotJsBehaviourTouchEvent("wechat.touch_start", event);
  });
  function startPapiVisualDemo() {}
  const fallbackSpec = {};
`, "utf8");

const bad = scanCommercialBoundary({ rootDir: badDir, commercial: true });
assert.equal(bad.ok, false);
assert.ok(bad.violations.some(v => v.code === "DIRECT_PLATFORM_INPUT_TO_TS"));
assert.ok(bad.violations.some(v => v.code === "VISUAL_FALLBACK_PATH"));

const goodDir = path.join(root, "tmp-commercial-boundary-good");
fs.rmSync(goodDir, { recursive: true, force: true });
fs.mkdirSync(goodDir, { recursive: true });
fs.writeFileSync(path.join(goodDir, "game.js"), `
  require("./adapter/wechat-godot-adapter.js");
  require("./godot/index.js");
`, "utf8");

const good = scanCommercialBoundary({ rootDir: goodDir, commercial: true });
assert.equal(good.ok, true);
assert.deepEqual(good.violations, []);

fs.rmSync(badDir, { recursive: true, force: true });
fs.rmSync(goodDir, { recursive: true, force: true });

console.log("Commercial package boundary regression passed.");
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
node tests/commercial-package-boundary-regression.cjs
```

Expected: FAIL with `Cannot find module '../tools/commercial-boundary/scan-commercial-boundary.cjs'`.

- [ ] **Step 3: Implement the scanner**

Create `tools/commercial-boundary/scan-commercial-boundary.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const RULES = [
  {
    code: "DIRECT_PLATFORM_INPUT_TO_TS",
    pattern: /dispatchGodotJsBehaviourTouchEvent|wechat\.touch_|douyin\.touch_|touch_start|touch_end/,
    message: "Commercial packages must not route platform touch events directly into TS behaviour state.",
  },
  {
    code: "VISUAL_FALLBACK_PATH",
    pattern: /startPapiVisualDemo|startBasketballCanvasValidationDemo|DirectVisual|marker fallback|visualSpec|fallbackSpec/i,
    message: "Commercial packages must not include visual demo, marker, DirectVisual, or fallback rendering paths.",
  },
  {
    code: "HEADLESS_AS_RESULT",
    pattern: /headless-canvas-validation|--headless/,
    message: "Commercial renderer packages must not use headless validation as the visible result.",
  },
  {
    code: "NATIVE_JS_ENGINE_IN_MINIGAME",
    pattern: /quickjs|quickjs-ng|v8_context|javascriptcore|jsbradge_runtime\.(dll|so|dylib|framework)/i,
    message: "Mini-game packages must use the host JS VM and must not contain native JS engine artifacts.",
  },
  {
    code: "BUSINESS_CANVAS_REDRAW",
    pattern: /drawBasketball|businessCanvas|canvasBusiness|gameplayCanvas/i,
    message: "Platform canvas code must not redraw game business visuals.",
  },
];

function scanCommercialBoundary(options) {
  const rootDir = path.resolve(options.rootDir);
  const violations = [];
  for (const filePath of walk(rootDir)) {
    if (!/\.(js|cjs|mjs|json|md|ts)$/i.test(filePath)) continue;
    const relativePath = path.relative(rootDir, filePath).replace(/\\/g, "/");
    const source = fs.readFileSync(filePath, "utf8");
    for (const rule of RULES) {
      if (rule.pattern.test(source)) {
        violations.push({ code: rule.code, file: relativePath, message: rule.message });
      }
    }
  }
  return { ok: violations.length === 0, violations };
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      result.push(...walk(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

if (require.main === module) {
  const target = process.argv[2] || process.cwd();
  const result = scanCommercialBoundary({ rootDir: target, commercial: true });
  if (!result.ok) {
    console.error(JSON.stringify(result, null, 2));
    process.exit(1);
  }
  console.log("Commercial boundary scan passed.");
}

module.exports = { RULES, scanCommercialBoundary };
```

- [ ] **Step 4: Add npm script**

In `package.json`, add:

```json
"test:commercial-boundary": "node tests/commercial-package-boundary-regression.cjs"
```

- [ ] **Step 5: Run test to verify it passes**

Run:

```bash
node tests/commercial-package-boundary-regression.cjs
npm run test:commercial-boundary
```

Expected: both PASS with `Commercial package boundary regression passed.`

- [ ] **Step 6: Commit**

```bash
git add tools/commercial-boundary/scan-commercial-boundary.cjs tests/commercial-package-boundary-regression.cjs package.json
git commit -m "test: add commercial boundary scanner"
```

---

### Task 2: 封锁微信/抖音商业包 direct input 和 fallback 路径

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `tests/wechat-commercial-final-acceptance.cjs`
- Modify: `tests/douyin-commercial-final-acceptance.cjs`

- [ ] **Step 1: Write failing acceptance checks**

In both final acceptance tests, import scanner:

```js
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");
```

After resolving package output directory, add:

```js
const boundary = scanCommercialBoundary({ rootDir: packageDir, commercial: true });
assert.equal(boundary.ok, true, `Commercial boundary violations: ${JSON.stringify(boundary.violations, null, 2)}`);
```

Use the existing package directory variable in each test. If no variable exists, define:

```js
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
```

for WeChat and:

```js
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
```

for Douyin.

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
```

Expected: FAIL listing direct input/fallback symbols currently generated into package sources.

- [ ] **Step 3: Remove direct platform input hooks from packagers**

In `tools/package-wechat-minigame/package-wechat-minigame.cjs`:

- Remove call to `installGodotJsBehaviourInputHooks()` inside `installGodotJsBehaviourRuntime`.
- Remove function `installGodotJsBehaviourInputHooks`.
- Remove function `dispatchGodotJsBehaviourTouchEvent`.
- Remove `recordGodotJsBehaviourInputEvent`.
- Remove `normalizeTouchPayload` if only used by direct behaviour input.
- Keep adapter DOM/canvas input in `wechat-host/wechat-godot-adapter.js`.

In `tools/package-douyin-minigame/package-douyin-minigame.cjs`:

- Remove call to `installGodotJsBehaviourInputHooks()`.
- Remove `tt.onTouchStart/Move/End/Cancel -> dispatchGodotJsBehaviourEvent({ type: "wechat.touch_*" })`.
- Keep adapter DOM/canvas input in `douyin-host/douyin-godot-adapter.js`.

- [ ] **Step 4: Remove reachable visual fallback paths from commercial runtime source**

In WeChat packager:

- Ensure basketball commercial profile never emits `startPapiVisualDemo`, `startBasketballCanvasValidationDemo`, `loadPuertsMiniGameVisualSpec`, `fallbackSpec`, or `drawWechatCanvasVisualDemo`.
- If non-commercial diagnostics still need these functions, move them behind a non-commercial source generator named `createDiagnosticVisualRuntimeSource()` and do not call it for `runtimeProfile.name === "basketball"`.

In Douyin packager:

- Ensure no generated commercial source contains visual/fallback/headless-as-result strings.

- [ ] **Step 5: Run boundary and package tests**

Run:

```bash
npm run test:commercial-boundary
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
```

Expected: all PASS; generated packages do not contain direct TS input or fallback rendering symbols.

- [ ] **Step 6: Commit**

```bash
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/wechat-commercial-final-acceptance.cjs tests/douyin-commercial-final-acceptance.cjs
git commit -m "fix: block commercial direct input and fallback paths"
```

---

### Task 3: Godot Input facade API

**Files:**
- Create: `tests/godot-input-facade-regression.mjs`
- Modify: `js-core/generated/godot.generated.ts`
- Modify: `tools/generate-godot-api/generate-godot-api.cjs`
- Modify: `api-fixtures/godot-extension-api.sample.json`
- Modify: `package.json`

- [ ] **Step 1: Write failing test**

Create `tests/godot-input-facade-regression.mjs`:

```js
#!/usr/bin/env node
import assert from "node:assert/strict";
import { GodotApiClient, createMemoryBridgeHost } from "../dist/js-core/index.js";
import { GodotGeneratedApi } from "../dist/js-core/generated/godot.generated.js";

const calls = [];
const host = createMemoryBridgeHost({
  async handle(command) {
    const payload = command.payload;
    calls.push(payload);
    if (payload.op === "papi.singleton.get") {
      return { ok: true, value: { __godotType: "ObjectRef", handle: "Input", className: "Input" } };
    }
    if (payload.op === "papi.object.call") {
      if (payload.params.method === "get_mouse_button_down") return { ok: true, value: true };
      if (payload.params.method === "get_mouse_button_up") return { ok: true, value: false };
      if (payload.params.method === "get_mouse_button") return { ok: true, value: true };
      if (payload.params.method === "get_touch_count") return { ok: true, value: 1 };
      if (payload.params.method === "is_action_pressed") return { ok: true, value: true };
    }
    return { ok: false, error: `unexpected ${payload.op}` };
  },
});

const api = new GodotGeneratedApi(new GodotApiClient(host));
const input = await api.getInput();

assert.equal(await input.callGetMouseButtonDown(0), true);
assert.equal(await input.callGetMouseButtonUp(0), false);
assert.equal(await input.callGetMouseButton(0), true);
assert.equal(await input.callGetTouchCount(), 1);
assert.equal(await input.callIsActionPressed("shoot"), true);

assert.ok(calls.some(call => call.params?.method === "get_mouse_button_down"));
assert.ok(calls.some(call => call.params?.method === "get_touch_count"));

console.log("Godot input facade regression passed.");
```

- [ ] **Step 2: Run test to verify failure**

Run:

```bash
npm run build
node tests/godot-input-facade-regression.mjs
```

Expected: FAIL because `callGetMouseButtonDown` or `callGetTouchCount` is missing.

- [ ] **Step 3: Extend API fixture and generator**

Update `api-fixtures/godot-extension-api.sample.json` so `Input` includes methods:

```json
{
  "name": "get_mouse_button_down",
  "return_type": "bool",
  "arguments": [{ "name": "button", "type": "int" }]
},
{
  "name": "get_mouse_button_up",
  "return_type": "bool",
  "arguments": [{ "name": "button", "type": "int" }]
},
{
  "name": "get_mouse_button",
  "return_type": "bool",
  "arguments": [{ "name": "button", "type": "int" }]
},
{
  "name": "get_touch_count",
  "return_type": "int",
  "arguments": []
}
```

If the generator filters Input methods, update `tools/generate-godot-api/generate-godot-api.cjs` whitelist to include:

```js
"get_mouse_button_down",
"get_mouse_button_up",
"get_mouse_button",
"get_touch_count",
```

- [ ] **Step 4: Regenerate and build**

Run:

```bash
npm run generate:godot-api
npm run build
```

Expected: generated `InputApi` contains:

```ts
callGetMouseButtonDown(button: number): Promise<boolean>
callGetMouseButtonUp(button: number): Promise<boolean>
callGetMouseButton(button: number): Promise<boolean>
callGetTouchCount(): Promise<number>
```

- [ ] **Step 5: Add npm script**

In `package.json`, add:

```json
"test:godot-input-facade": "npm run build && node tests/godot-input-facade-regression.mjs"
```

- [ ] **Step 6: Run test to verify pass**

Run:

```bash
npm run test:godot-input-facade
npm run test:godot-api
```

Expected: both PASS.

- [ ] **Step 7: Commit**

```bash
git add api-fixtures/godot-extension-api.sample.json tools/generate-godot-api/generate-godot-api.cjs js-core/generated/godot.generated.ts tests/godot-input-facade-regression.mjs package.json
git commit -m "feat: add Godot input facade"
```

---

### Task 4: Godot dispatcher input semantics

**Files:**
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`

- [ ] **Step 1: Write failing Godot validation assertions**

In `godot-js-bridge-demo/tests/headless_basketball_validation.gd`, add a validation that calls PAPI Input methods after `Input.parse_input_event`:

```gdscript
func _validate_papi_input_facade() -> void:
	var down := InputEventMouseButton.new()
	down.button_index = MOUSE_BUTTON_LEFT
	down.pressed = true
	Input.parse_input_event(down)
	_check(await _call_papi_bool("Input", "get_mouse_button_down", [MOUSE_BUTTON_LEFT]) == true, "papi_input_mouse_down")
	_check(await _call_papi_bool("Input", "get_mouse_button", [MOUSE_BUTTON_LEFT]) == true, "papi_input_mouse_pressed")

	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_LEFT
	up.pressed = false
	Input.parse_input_event(up)
	_check(await _call_papi_bool("Input", "get_mouse_button_up", [MOUSE_BUTTON_LEFT]) == true, "papi_input_mouse_up")
```

If helper `_call_papi_bool` does not exist, add:

```gdscript
func _call_papi_bool(target_name: String, method_name: String, args: Array) -> bool:
	var result := await _bridge.call_api({
		"op": "papi.object.call",
		"params": {
			"target": target_name,
			"method": method_name,
			"args": args,
		}
	})
	return bool(result.get("value", false))
```

Call `_validate_papi_input_facade()` from the main validation flow.

- [ ] **Step 2: Run validation to verify failure**

Run:

```bash
npm run test:godot-basketball
```

Expected: FAIL because PAPI dispatcher does not implement these Input methods.

- [ ] **Step 3: Implement dispatcher methods**

In `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`, when `papi.object.call` targets `Input` or singleton Input, route:

```gdscript
"get_mouse_button_down":
	return _ok(Input.is_mouse_button_pressed(int(args[0])) and _input_edges.get("mouse_down", false))
"get_mouse_button_up":
	return _ok(_input_edges.get("mouse_up", false))
"get_mouse_button":
	return _ok(Input.is_mouse_button_pressed(int(args[0])))
"get_touch_count":
	return _ok(_current_touch_count)
```

Track edges from Godot `_input(event)`:

```gdscript
var _input_edges := {"mouse_down": false, "mouse_up": false}
var _current_touch_count := 0

func record_input_event(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		_input_edges["mouse_down"] = event.pressed
		_input_edges["mouse_up"] = not event.pressed
	if event is InputEventScreenTouch:
		_current_touch_count = 1 if event.pressed else 0
```

Clear one-frame edges after TS update dispatch:

```gdscript
func _consume_input_edges() -> void:
	_input_edges["mouse_down"] = false
	_input_edges["mouse_up"] = false
```

- [ ] **Step 4: Run validation**

Run:

```bash
npm run test:godot-basketball
npm run test:gdscript-bridge
```

Expected: both PASS.

- [ ] **Step 5: Commit**

```bash
git add godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd godot-js-bridge-demo/tests/headless_basketball_validation.gd
git commit -m "feat: bridge Godot input facade through PAPI"
```

---

### Task 5: 移除 BehaviourHost 输入状态职责

**Files:**
- Modify: `js-core/behaviour-runtime.ts`
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
- Modify: `tests/editor-ts-host-protocol-regression.mjs`
- Modify: `tests/basketball-local-ts-first-regression.mjs`
- Modify: `tests/puerts-basketball-port-regression.mjs`
- Modify: `tests/export-interface-types.ts`

- [ ] **Step 1: Write failing assertions**

In `tests/puerts-basketball-port-regression.mjs`, add:

```js
const baseSource = await fs.promises.readFile(new URL("../sample-game/puerts-basketball/Base/godot.ts", import.meta.url), "utf8");
assert.equal(/wechat\.touch_|context\.input|mouseDown|mouseUp|touchCount/.test(baseSource), false, "Basketball commercial TS base must not own platform input state.");
```

In `tests/basketball-local-ts-first-regression.mjs`, replace direct `context.input` mutation with a fake bridge that returns Input facade values from `papi.object.call`.

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
```

Expected: FAIL because current runtime still exposes/uses `context.input`.

- [ ] **Step 3: Remove input from core behaviour context**

In `js-core/behaviour-runtime.ts`:

- Remove `GodotBehaviourInputState`.
- Remove `input` from `GodotBehaviourContext`.
- Remove `input` from `GodotBehaviourContextOptions`.
- Remove `applyInputEvent`.
- Remove calls to `this.applyInputEvent(event)`.
- Keep lifecycle methods unchanged.

The context shape becomes:

```ts
export interface GodotBehaviourContext {
  readonly bridge: GodotBridge;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}
```

- [ ] **Step 4: Remove input from basketball Base copy**

Apply the same removal to `sample-game/puerts-basketball/Base/godot.ts`.

- [ ] **Step 5: Update tests and type expectations**

Remove assertions that expect:

```ts
context.input.mouseDown
context.input.mouseUp
context.input.touchCount
```

Replace with bridge call expectations:

```js
assert.ok(calls.some(call => call.params?.method === "get_mouse_button_down"));
assert.ok(calls.some(call => call.params?.method === "get_touch_count"));
```

- [ ] **Step 6: Run tests**

Run:

```bash
npm run build
npm run test:js-core
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
npm run test:exports
```

Expected: all PASS and `rg -n "context\\.input|wechat\\.touch_|mouseDown|mouseUp|touchCount" js-core sample-game/puerts-basketball tests/puerts-basketball-port-regression.mjs tests/basketball-local-ts-first-regression.mjs` only finds allowed negative-test text or no results.

- [ ] **Step 7: Commit**

```bash
git add js-core/behaviour-runtime.ts sample-game/puerts-basketball/Base/godot.ts tests/editor-ts-host-protocol-regression.mjs tests/basketball-local-ts-first-regression.mjs tests/puerts-basketball-port-regression.mjs tests/export-interface-types.ts
git commit -m "fix: remove platform input state from TS behaviour host"
```

---

### Task 6: 篮球 TS 改用 Godot Input facade

**Files:**
- Modify: `sample-game/puerts-basketball/JSGameManager.ts`
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
- Modify: `tests/puerts-basketball-port-regression.mjs`
- Modify: `tests/basketball-local-ts-first-regression.mjs`

- [ ] **Step 1: Write failing test expectations**

In basketball port tests, fake bridge returns:

```js
if (params.method === "get_mouse_button_down") return true;
if (params.method === "get_touch_count") return 0;
if (params.method === "get_mouse_button_up") return true;
```

Assert shot happens only after TS calls Godot Input methods:

```js
assert.ok(calls.some(call => call.params?.method === "get_mouse_button_down"));
assert.ok(calls.some(call => call.params?.method === "get_mouse_button_up"));
assert.ok(!calls.some(call => String(call.type || "").includes("wechat.touch")));
```

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
npm run test:puerts-basketball-port
```

Expected: FAIL because `JSGameManager` still reads removed `context.input`.

- [ ] **Step 3: Add minimal Input facade helper to basketball Base**

In `sample-game/puerts-basketball/Base/godot.ts`, add:

```ts
export class GodotInputFacade {
  constructor(private readonly bridge: GodotBridge) {}

  async GetMouseButtonDown(button: number): Promise<boolean> {
    return this.callInput<boolean>("get_mouse_button_down", [button]);
  }

  async GetMouseButtonUp(button: number): Promise<boolean> {
    return this.callInput<boolean>("get_mouse_button_up", [button]);
  }

  async GetMouseButton(button: number): Promise<boolean> {
    return this.callInput<boolean>("get_mouse_button", [button]);
  }

  async getTouchCount(): Promise<number> {
    return this.callInput<number>("get_touch_count", []);
  }

  private async callInput<TValue>(method: string, args: readonly GodotVariantInput[]): Promise<TValue> {
    return this.bridge.call<TValue>("papi.object.call", {
      target: "Input",
      method,
      args,
    });
  }
}

export interface GodotNamespaceFacade {
  readonly Input: GodotInputFacade;
}

export function createGodotNamespace(bridge: GodotBridge): GodotNamespaceFacade {
  return { Input: new GodotInputFacade(bridge) };
}
```

Add `readonly CS: GodotNamespaceFacade` to `GodotBehaviourContext`, initialized in `createDefaultGodotBehaviourContext`.

- [ ] **Step 4: Change basketball TS**

In `JSGameManager.Update()`:

```ts
const input = this.context.CS.Input;
const touchCount = await input.getTouchCount();
const mouseDown = await input.GetMouseButtonDown(0);
if (!this.pressed && (mouseDown || touchCount !== 0)) {
  this.pressed = this.context.now();
  this.useTouch = touchCount !== 0;
}
const released = this.useTouch ? (await input.getTouchCount()) === 0 : await input.GetMouseButtonUp(0);
if (this.pressed && released) {
  const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
  await this.shootBall(power);
  this.pressed = 0;
  this.useTouch = false;
}
```

- [ ] **Step 5: Run tests**

Run:

```bash
npm run build
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
npm run test:godot-input-facade
```

Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add sample-game/puerts-basketball/JSGameManager.ts sample-game/puerts-basketball/Base/godot.ts tests/puerts-basketball-port-regression.mjs tests/basketball-local-ts-first-regression.mjs
git commit -m "feat: drive basketball input through Godot facade"
```

---

### Task 7: SDK 语义矩阵状态模型

**Files:**
- Modify: `mini-game-host/shared-sdk/capability-matrix.js`
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `tests/mini-game-platform-contract-regression.cjs`
- Modify: `tests/puerts-commercial-gap-matrix-regression.cjs`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`

- [ ] **Step 1: Write failing tests**

Update tests to require statuses:

```js
assert.ok(capabilityMatrix.STATUSES.includes("真实实现"));
assert.ok(capabilityMatrix.STATUSES.includes("Godot 替代"));
assert.ok(capabilityMatrix.STATUSES.includes("平台不支持明确失败"));
assert.ok(capabilityMatrix.STATUSES.includes("方法表覆盖"));
assert.ok(capabilityMatrix.STATUSES.includes("待实现"));
assert.equal(capabilityMatrix.assertCommercialClosed([{ status: "方法表覆盖", group: "wx-api" }]).code, "CAPABILITY_MATRIX_NOT_COMMERCIAL");
assert.equal(capabilityMatrix.assertCommercialClosed([{ status: "待实现", group: "ad" }]).code, "CAPABILITY_MATRIX_OPEN");
```

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
npm run test:mini-game-platform-contract
npm run test:puerts-commercial-gap
npm run test:mini-game-platform-commercial-matrix
```

Expected: FAIL because status model lacks strict commercial closure.

- [ ] **Step 3: Implement strict status model**

In `capability-matrix.js`, set:

```js
var STATUSES = Object.freeze([
  '真实实现',
  'Godot 替代',
  '平台不支持明确失败',
  '方法表覆盖',
  '待实现',
]);
```

Add:

```js
function assertCommercialClosed(rows) {
  var openRows = (rows || []).filter(function (row) {
    return row && (row.status === '待实现' || row.status === '方法表覆盖');
  });
  if (openRows.length > 0) {
    return fail(openRows.some(function (row) { return row.status === '待实现'; }) ? 'CAPABILITY_MATRIX_OPEN' : 'CAPABILITY_MATRIX_NOT_COMMERCIAL', 'Capability matrix is not commercially closed', openRows);
  }
  return ok(true);
}
```

Export `assertCommercialClosed`.

- [ ] **Step 4: Update generators**

In both matrix generators:

- Change `已覆盖` to `真实实现` only when there is a real module and tests covering success/failure.
- Change generic `WX_*` method table row to `方法表覆盖`.
- Change Unity internals to `Godot 替代`.
- Change unsupported platform rows to `平台不支持明确失败`.
- Keep real gaps as `待实现`.

- [ ] **Step 5: Regenerate docs**

Run the generator commands used by current tests. If no npm script exists, run:

```bash
node tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs
node tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs
```

Expected: docs are regenerated in Chinese and no mojibake is introduced.

- [ ] **Step 6: Run tests**

```bash
npm run test:mini-game-platform-contract
npm run test:puerts-commercial-gap
npm run test:mini-game-platform-commercial-matrix
```

Expected: PASS; matrices no longer call method table coverage a commercial closure.

- [ ] **Step 7: Commit**

```bash
git add mini-game-host/shared-sdk/capability-matrix.js tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs tests/mini-game-platform-contract-regression.cjs tests/puerts-commercial-gap-matrix-regression.cjs tests/mini-game-platform-commercial-matrix-regression.cjs docs/project/puerts-commercial-gap-matrix.md docs/project/mini-game-platform-commercial-matrix.md
git commit -m "fix: make SDK capability matrix commercially strict"
```

---

### Task 8: SDK facade 语义测试补强

**Files:**
- Modify: `tests/godot-wechat-sdk-regression.cjs`
- Modify: `tests/godot-douyin-sdk-regression.cjs`
- Modify: `tests/douyin-core-api-stage-b-regression.cjs`
- Modify: `tests/douyin-media-resource-stage-c-regression.cjs`
- Modify: `tests/douyin-platform-extensions-stage-d-regression.cjs`
- Modify: `tests/godot-wechat-core-api-stage-b-regression.cjs`
- Modify: `tests/godot-wechat-media-resource-stage-c-regression.cjs`

- [ ] **Step 1: Add semantic assertions for each facade group**

For every facade group, require:

```js
assert.equal(successResult.ok, true);
assert.equal(unavailableResult.ok, false);
assert.match(unavailableResult.code, /UNAVAILABLE|NOT_SUPPORTED/);
assert.equal(typeof unsubscribeOrDestroy, "function");
```

Apply to these groups:

- lifecycle show/hide/error/unhandled rejection.
- network request/download/upload task abort/progress/headers.
- storage sync read/write/remove.
- filesystem read/write/mkdir/stat failure.
- audio create/play/pause/stop/destroy/interruption.
- keyboard show/update/hide/input/confirm/complete.
- open data postMessage/sharedCanvas unavailable.
- share/auth/user success and unavailable.
- ad/cloud/bluetooth/socket unsupported or real wrapper paths.

- [ ] **Step 2: Run tests to expose weak facades**

Run:

```bash
npm run test:godot-wechat-sdk
npm run test:wechat-core-api-stage-b
npm run test:wechat-media-resource-stage-c
npm run test:godot-douyin-sdk
npm run test:douyin-core-api-stage-b
npm run test:douyin-media-resource-stage-c
npm run test:douyin-platform-extensions-stage-d
```

Expected: FAIL for any facade that silently succeeds or lacks unsubscribe/destroy path.

- [ ] **Step 3: Fix facade implementations**

For each failure:

- Return `response.unavailable(apiName)` or `fail("WX_API_UNAVAILABLE", ...)` when native API is absent.
- Wrap event registration with an unsubscribe function.
- Wrap destroy/abort idempotently.
- Normalize thrown native errors into stable `*_FAILED` code.
- Do not implement platform-specific game logic.

- [ ] **Step 4: Run tests**

Run the same seven commands from Step 2.

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add wechat-host/godot-sdk douyin-host/godot-sdk tests/godot-wechat-sdk-regression.cjs tests/godot-douyin-sdk-regression.cjs tests/douyin-core-api-stage-b-regression.cjs tests/douyin-media-resource-stage-c-regression.cjs tests/douyin-platform-extensions-stage-d-regression.cjs tests/godot-wechat-core-api-stage-b-regression.cjs tests/godot-wechat-media-resource-stage-c-regression.cjs
git commit -m "test: harden minigame SDK facade semantics"
```

---

### Task 9: 同源 TS bundle 与运行时后端门禁

**Files:**
- Modify: `tests/embedded-js-runtime-commercial-acceptance.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `mini-game-host/shared-sdk/runtime-backend.js`

- [ ] **Step 1: Add cross-platform manifest assertions**

In cross-platform acceptance, assert:

```js
assert.equal(wechatManifest.runtimeBackend.kind, "minigame-host");
assert.equal(wechatManifest.runtimeBackend.engine, "wechat-jsvm");
assert.equal(douyinManifest.runtimeBackend.kind, "minigame-host");
assert.equal(douyinManifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(windowsManifest.runtimeBackend.kind, "native-embedded");
assert.equal(windowsManifest.runtimeBackend.engine, "quickjs-ng");
assert.equal(androidManifest.runtimeBackend.kind, "native-embedded");
assert.equal(androidManifest.runtimeBackend.engine, "quickjs-ng");
assert.deepEqual(wechatManifest.tsBundle.digest, douyinManifest.tsBundle.digest);
```

- [ ] **Step 2: Run tests to verify gaps**

Run:

```bash
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: FAIL if package manifests do not expose TS bundle digest or backend consistently.

- [ ] **Step 3: Implement manifest fields**

Update package validators and packagers so `jsbradge.package.json` contains:

```json
{
  "runtimeBackend": {
    "kind": "minigame-host",
    "engine": "wechat-jsvm"
  },
  "tsBundle": {
    "source": "sample-game/puerts-basketball",
    "manifest": "puerts_minigame_js_resources/jsbradge.bundle.json",
    "digest": "<sha256>"
  },
  "scriptBusinessOwner": "typescript"
}
```

For native export manifests, use:

```json
{
  "runtimeBackend": {
    "kind": "native-embedded",
    "engine": "quickjs-ng"
  }
}
```

- [ ] **Step 4: Run tests**

Run the four commands from Step 2.

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add mini-game-host/shared-sdk/runtime-backend.js tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/embedded-js-runtime-commercial-acceptance.cjs tests/cross-platform-commercial-acceptance.cjs tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs
git commit -m "feat: enforce same TS bundle across runtimes"
```

---

### Task 10: 最终商业 release report 只在全门禁通过时闭合

**Files:**
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tools/douyin-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`
- Modify: `tests/douyin-commercial-release-regression.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`

- [ ] **Step 1: Write failing release report assertions**

Add assertions:

```js
assert.equal(report.finalCommercialClosed, false);
assert.ok(report.blockers.includes("capability-matrix-method-table-only") || report.blockers.includes("manual-platform-validation-required"));
assert.equal(/demo|MVP|fallback complete/i.test(JSON.stringify(report)), false);
```

For the positive fixture, assert:

```js
assert.equal(report.finalCommercialClosed, true);
assert.equal(report.renderer.godotWebglDirect, true);
assert.equal(report.business.owner, "typescript");
assert.equal(report.platform.noBusinessLogic, true);
assert.equal(report.input.source, "godot-input-facade");
```

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
npm run test:wechat-commercial-release
npm run test:douyin-commercial-release
npm run test:cross-platform-commercial-acceptance
```

Expected: FAIL because current reports overstate closure or lack blockers.

- [ ] **Step 3: Implement strict report schema**

Release report must include:

```json
{
  "finalCommercialClosed": false,
  "closedStages": ["A", "B"],
  "blockers": [],
  "renderer": { "godotWebglDirect": true, "fallbackRejected": true },
  "input": { "source": "godot-input-facade" },
  "business": { "owner": "typescript", "sameBundle": true },
  "platform": { "noBusinessLogic": true, "noBusinessRedraw": true },
  "sdk": { "matrixCommercialClosed": false }
}
```

Only set `finalCommercialClosed: true` when all strict matrices and package scans pass.

- [ ] **Step 4: Run tests**

Run commands from Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/wechat-commercial-release/report-commercial-release.cjs tools/douyin-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs tests/douyin-commercial-release-regression.cjs tests/cross-platform-commercial-acceptance.cjs
git commit -m "fix: make commercial release reports evidence-gated"
```

---

### Task 11: 全量回归与文档更新

**Files:**
- Modify: `docs/project/adapter-puerts-parity-audit.md`
- Modify: `docs/project/architecture.md`
- Modify: `docs/project/commercial-ts-authoring-guide.md`
- Modify: `docs/project/ts-development-manual-acceptance.md`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `docs/project/puerts-commercial-gap-matrix.md`

- [ ] **Step 1: Update docs after implementation**

Update docs with these exact statements:

- 当前商业主链路禁止平台直连 TS 输入。
- TS 玩法通过 Godot Input facade 和 PAPI 驱动 Godot。
- 微信/抖音小游戏使用宿主 JS VM。
- Windows/Android 使用 QuickJS-ng。
- `WX_*` 303 方法表是方法表覆盖，不单独代表商业闭合。
- 未验收平台必须写明未验收，不能写成完成。

- [ ] **Step 2: Run full commercial gate**

Run:

```bash
npm run test:commercial-boundary
npm run test:godot-input-facade
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
npm run test:commercial-startup-diagnostics
git diff --check
```

Expected: all PASS.

- [ ] **Step 3: Run broad regression**

Run:

```bash
npm run test:js-core
npm run test:godot-api
npm run test:godot-wechat-sdk
npm run test:godot-douyin-sdk
npm run test:mini-game-platform-contract
npm run test:puerts-commercial-gap
npm run test:mini-game-platform-commercial-matrix
npm run test:exports
```

Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add docs/project/adapter-puerts-parity-audit.md docs/project/architecture.md docs/project/commercial-ts-authoring-guide.md docs/project/ts-development-manual-acceptance.md docs/project/mini-game-platform-commercial-matrix.md docs/project/puerts-commercial-gap-matrix.md
git commit -m "docs: document strict Puerts commercial runtime"
```

---

### Task 12: Completion review gate

**Files:**
- No code changes expected unless review finds issues.

- [ ] **Step 1: Request code review**

Use `superpowers:requesting-code-review` against the full implementation range:

```bash
git log --oneline --decorate -12
git rev-parse HEAD
```

Review focus:

- Any remaining platform direct-to-TS input.
- Any fallback/demo visual path in commercial packages.
- Any SDK method table being treated as semantic completion.
- Any final report overclaiming commercial closure.
- Any tests still proving internal host events instead of engine semantics.

- [ ] **Step 2: Fix critical/important review findings**

For each finding, write or update a failing test first, fix implementation, rerun affected tests, and commit.

- [ ] **Step 3: Final verification before user验收**

Run:

```bash
npm run test:commercial-boundary
npm run test:godot-input-facade
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
npm run test:cross-platform-commercial-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
git status --short
git diff --check
```

Expected:

- All tests PASS.
- `git diff --check` prints nothing.
- `git status --short` shows either clean or only intended uncommitted verification artifacts.

- [ ] **Step 4: Only then notify user for final验收**

Final验收 message must include:

- Exact commits included.
- Exact tests run and passed.
- Platforms ready for人工验收.
- Explicit unsupported/unverified platforms.
- No claim beyond evidence.

Do not send final验收 message before this task is complete.

