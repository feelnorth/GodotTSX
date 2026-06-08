# Godot 编辑器商业化 TS 开发流程 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Godot 编辑器内的 `.ts/.js` 原生脚本槽位从“能挂载并记录事件”升级为“能加载 TS bundle、实例化 TS class、执行生命周期、显示 Inspector exports、输出可定位诊断，并具备可审计后端选择”的商业开发流程。

**Architecture:** 以现有 `JsBradgeScriptLanguage`、`JsBradgeScriptInstance`、`JsBradgeRuntime`、QuickJS-ng GDExtension 为主线，不回退到 `JsScriptComponent` 作为商业验收路径。新增 native bundle loader、TS instance registry、Inspector export bridge、diagnostic/source map bridge、backend selector，并让编辑器、Windows、Android 继续共用同一套 manifest 和 runtime contract。小游戏平台仍使用宿主 JS VM，本计划只补齐 Godot 编辑器/原生开发体验。

**Tech Stack:** Godot 4.6.2、GDExtension C++、QuickJS-ng、TypeScript bundle manifest、Node.js 回归脚本、Godot headless 验收、Superpowers 文档流程。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 TS bundle 加载、TS class 实例化、生命周期 dispatch、Inspector exports、诊断/source map、后端选择和 Windows/Android 导出检查。

**验收边界：** 已通过 `npm run test:godot-editor-commercial-authoring-flow`、`npm run test:godot-editor-commercial-runtime`、`npm run test:godot-windows-embedded-export`、`npm run test:godot-android-embedded-export`；小游戏平台仍走宿主 JS VM，本计划只闭合 Godot 编辑器/原生开发体验。

---

## 文件结构

- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
  - 增加 QuickJS function call、global object 安装、JSON 结果读取、异常对象结构化能力。
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
  - 实现 `evaluate()` 之外的 `call_function()`、`set_global_json()`、`get_last_error()`。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
  - 增加 bundle manifest、script instance registry、backend selector、diagnostics、reload state。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
  - 加载 manifest 和 JS resources，实例化 TS class，真实派发生命周期事件。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`
  - 把 script instance 注册到 runtime，并把生命周期事件传给真实 TS instance。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.h`
  - 保存 instance handle、metadata、exported properties cache。
- Modify: `native/jsbradge_runtime/src/jsbradge_script.cpp`
  - 让 `_get_script_property_list()`、默认值、setter/getter 与 `@jsbradge exports` 对齐。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.h`
  - 扩展 `exports` 元数据字段，增加默认值、hint、usage。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp`
  - 解析 `@jsbradge exports speed:number=4.5,enabled:boolean=true` 这种商业格式。
- Create: `sample-game/editor-commercial-flow/entry.ts`
  - 新编辑器商业样例入口，导出 `createGodotJsBehaviourHost` 和可实例化 class。
- Create: `sample-game/editor-commercial-flow/EditorPlayerController.ts`
  - 验证生命周期、input、exports、异常诊断的 TS class。
- Create: `sample-game/editor-commercial-flow/jsbradge.bundle.json`
  - 同源 bundle manifest。
- Create: `godot-js-bridge-demo/scenes/native_script_slot/editor_commercial_runtime_demo.tscn`
  - 原生 script 槽位商业运行场景。
- Create: `godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd`
  - Godot headless 验收：生命周期真实执行、exports 可读写、诊断可定位。
- Create: `tests/native-editor-runtime-dispatch-regression.cjs`
  - 静态门禁：禁止 `native_runtime_scaffold` 作为成功返回，要求真实 dispatch result。
- Create: `tests/run-godot-editor-commercial-runtime-validation.cjs`
  - 执行 headless Godot 商业运行场景。
- Create: `tests/native-inspector-exports-regression.cjs`
  - 检查 metadata parser 和 Script property list 代码路径。
- Create: `tests/native-runtime-backend-selector-regression.cjs`
  - 检查 editor/windows/android/iOS/macOS 后端选择 manifest。
- Modify: `package.json`
  - 新增 `test:godot-editor-commercial-runtime`、`test:native-inspector-exports`、`test:native-runtime-backend-selector`、`test:godot-editor-commercial-authoring-flow`。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 实现完成后更新状态，不在执行前修改结论。
- Create: `docs/project/godot-editor-commercial-authoring-manual-acceptance.md`
  - 人工验收步骤：创建脚本、挂节点、运行、看日志、改 exports、重载。

---

### Task 1: 原生 Runtime Dispatch Contract

**Files:**
- Create: `tests/native-editor-runtime-dispatch-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写失败测试，禁止 scaffold dispatch 继续作为成功路径**

Create `tests/native-editor-runtime-dispatch-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.cpp"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.h"), "utf8");

assert.doesNotMatch(runtimeSource, /native_runtime_scaffold/);
assert.match(runtimeHeader, /Dictionary dispatch_behaviour_event/);
assert.match(runtimeHeader, /Dictionary call_ts_instance/);
assert.match(runtimeHeader, /Dictionary register_ts_instance/);
assert.match(runtimeHeader, /Dictionary load_bundle_manifest/);
assert.match(runtimeSource, /call_ts_instance/);
assert.match(runtimeSource, /quickjs\.call_function/);
assert.match(runtimeSource, /__jsbradgeNativeDispatch/);
assert.match(runtimeSource, /dispatchResult/);
assert.match(runtimeSource, /durationMs/);
assert.match(runtimeSource, /lastError/);
assert.match(quickjsHeader, /call_function/);
assert.match(quickjsSource, /JS_Call/);
assert.match(quickjsSource, /JS_ParseJSON|JS_JSONStringify/);

console.log("Native editor runtime dispatch contract regression passed.");
```

- [x] **Step 2: 挂载 npm 脚本**

Modify `package.json` scripts:

```json
"test:native-editor-runtime-dispatch": "node tests/native-editor-runtime-dispatch-regression.cjs"
```

- [x] **Step 3: 运行测试确认失败**

Run:

```powershell
npm run test:native-editor-runtime-dispatch
```

Expected: FAIL，原因包含 `native_runtime_scaffold` 或缺少 `call_function`。

- [x] **Step 4: 提交失败测试**

Run:

```powershell
git add package.json tests/native-editor-runtime-dispatch-regression.cjs
git commit -m "test: add native editor runtime dispatch contract"
```

---

### Task 2: QuickJS-ng Bundle Loader 与 TS Instance Registry

**Files:**
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`

- [x] **Step 1: 扩展 QuickJS runtime 头文件**

Modify `native/jsbradge_runtime/src/quickjs_runtime.h` to include:

```cpp
class QuickJsRuntime {
public:
  QuickJsRuntime();
  ~QuickJsRuntime();

  bool initialize();
  String evaluate(const String &source, const String &filename);
  Dictionary call_function(const String &function_name, const Dictionary &payload);
  Dictionary set_global_json(const String &name, const Dictionary &value);
  Dictionary get_last_error() const;
  void dispose();

private:
  Dictionary make_error(const String &code, const String &message, const String &filename = "") const;
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;

  JSRuntime *runtime = nullptr;
  JSContext *context = nullptr;
  Dictionary last_error;
};
```

- [x] **Step 2: 实现 QuickJS function call**

Modify `native/jsbradge_runtime/src/quickjs_runtime.cpp` with these behaviours:

```cpp
Dictionary QuickJsRuntime::call_function(const String &function_name, const Dictionary &payload) {
  Dictionary result;
  if (context == nullptr) {
    return make_error("quickjs_runtime_not_initialized", "QuickJS runtime is not initialized.");
  }

  JSValue global = JS_GetGlobalObject(context);
  CharString name_utf8 = function_name.utf8();
  JSValue function = JS_GetPropertyStr(context, global, name_utf8.get_data());
  if (!JS_IsFunction(context, function)) {
    JS_FreeValue(context, function);
    JS_FreeValue(context, global);
    return make_error("quickjs_function_missing", "QuickJS global function is missing.", function_name);
  }

  const String payload_json = dictionary_to_json(payload);
  CharString payload_utf8 = payload_json.utf8();
  JSValue json = JS_ParseJSON(context, payload_utf8.get_data(), payload_utf8.length(), "<jsbradge-payload>");
  if (JS_IsException(json)) {
    JS_FreeValue(context, function);
    JS_FreeValue(context, global);
    return make_error("quickjs_payload_parse_failed", "Failed to parse payload JSON.", function_name);
  }

  JSValue argv[1] = { json };
  JSValue call_result = JS_Call(context, function, global, 1, argv);
  JS_FreeValue(context, json);
  JS_FreeValue(context, function);
  JS_FreeValue(context, global);

  if (JS_IsException(call_result)) {
    JSValue exception = JS_GetException(context);
    const char *message = JS_ToCString(context, exception);
    Dictionary error = make_error("quickjs_exception", message == nullptr ? "QuickJS exception." : String(message), function_name);
    JS_FreeCString(context, message);
    JS_FreeValue(context, exception);
    JS_FreeValue(context, call_result);
    last_error = error;
    return error;
  }

  JSValue json_result = JS_JSONStringify(context, call_result, JS_UNDEFINED, JS_UNDEFINED);
  JS_FreeValue(context, call_result);
  const char *text = JS_ToCString(context, json_result);
  Dictionary parsed = json_to_dictionary(text == nullptr ? "{}" : String(text));
  JS_FreeCString(context, text);
  JS_FreeValue(context, json_result);
  result["ok"] = true;
  result["value"] = parsed;
  return result;
}
```

Use Godot `JSON::parse_string()` and `JSON::stringify()` in `dictionary_to_json()` / `json_to_dictionary()`.

- [x] **Step 3: 扩展 JsBradgeRuntime 数据结构**

Modify `native/jsbradge_runtime/src/jsbradge_runtime.h` with:

```cpp
struct NativeScriptRecord {
  String handle;
  String class_name;
  String manifest_path;
  String source_path;
  String owner;
};

Dictionary register_ts_instance(const Dictionary &payload);
Dictionary call_ts_instance(const String &event_type, const Dictionary &payload);
Dictionary make_dispatch_error(const String &code, const String &message, const Dictionary &payload) const;
Dictionary make_dispatch_ok(const String &event_type, const Dictionary &payload, const Dictionary &js_result, uint64_t duration_usec) const;

HashMap<String, NativeScriptRecord> script_records;
Dictionary loaded_bundle_manifest;
bool bundle_loaded = false;
```

- [x] **Step 4: 实现 manifest 加载和 native dispatch bootstrap**

Modify `JsBradgeRuntime::load_bundle_manifest()`:

```cpp
void JsBradgeRuntime::load_bundle_manifest(const Dictionary &manifest) {
  loaded_bundle_manifest = manifest.duplicate(true);
  if (manifest.has("name")) {
    bundle_name = String(manifest["name"]);
  }
  quickjs.initialize();
  const String bootstrap =
      "globalThis.__jsbradgeNativeInstances = globalThis.__jsbradgeNativeInstances || {}; "
      "globalThis.__jsbradgeNativeDispatch = function(event) { "
      "  const instances = globalThis.__jsbradgeNativeInstances; "
      "  const handle = event && event.payload && event.payload.handle; "
      "  const instance = instances[handle]; "
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle }; "
      "  const type = event.type || ''; "
      "  const method = type === 'godot.behaviour.start' ? 'start' : "
      "    type === 'godot.behaviour.update' ? 'update' : "
      "    type === 'godot.behaviour.physics_update' ? 'physicsUpdate' : "
      "    type === 'godot.behaviour.input' ? 'input' : "
      "    type === 'godot.behaviour.dispose' ? 'dispose' : ''; "
      "  if (!method || typeof instance[method] !== 'function') return { ok:true, skipped:true, method }; "
      "  const value = instance[method](event.payload || {}); "
      "  return { ok:true, method, value: value === undefined ? null : value }; "
      "};";
  quickjs.evaluate(bootstrap, "jsbradge-native-bootstrap.js");
  bundle_loaded = true;
}
```

- [x] **Step 5: 实现 instance 注册**

Add:

```cpp
Dictionary JsBradgeRuntime::register_ts_instance(const Dictionary &payload) {
  Dictionary result;
  const String handle = String(payload.get("handle", ""));
  const String class_name = String(payload.get("className", ""));
  if (handle.is_empty() || class_name.is_empty()) {
    return make_dispatch_error("ts_instance_metadata_invalid", "TS instance handle or className is missing.", payload);
  }

  NativeScriptRecord record;
  record.handle = handle;
  record.class_name = class_name;
  record.manifest_path = String(payload.get("manifestPath", ""));
  record.source_path = String(payload.get("sourcePath", ""));
  record.owner = String(payload.get("owner", ""));
  script_records[handle] = record;

  Dictionary js_payload;
  js_payload["handle"] = handle;
  js_payload["className"] = class_name;
  js_payload["sourcePath"] = record.source_path;
  quickjs.call_function("__jsbradgeNativeRegisterInstance", js_payload);

  result["ok"] = true;
  result["handle"] = handle;
  return result;
}
```

The implementation must install `__jsbradgeNativeRegisterInstance` during bootstrap:

```js
globalThis.__jsbradgeNativeRegisterInstance = function(payload) {
  const className = payload.className;
  const Ctor = globalThis[className];
  if (typeof Ctor === 'function') {
    globalThis.__jsbradgeNativeInstances[payload.handle] = new Ctor();
    return { ok:true, className };
  }
  return { ok:false, errorCode:'ts_class_constructor_missing', className };
};
```

构造函数缺失必须硬失败，不能创建占位实例，也不能把 metadata-only 路径伪装成商业运行成功。

- [x] **Step 6: 替换 scaffold dispatch**

Modify `JsBradgeRuntime::dispatch_behaviour_event()`:

```cpp
Dictionary JsBradgeRuntime::dispatch_behaviour_event(const Dictionary &event) {
  const uint64_t started = Time::get_singleton()->get_ticks_usec();
  recent_events.push_back(event);
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }
  Dictionary payload = event.has("payload") ? Dictionary(event["payload"]) : Dictionary();
  const String event_type = String(event.get("type", ""));
  Dictionary js_result = call_ts_instance(event_type, payload);
  const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
  Dictionary dispatch_result = make_dispatch_ok(event_type, payload, js_result, duration);
  recent_dispatch_results.push_back(dispatch_result);
  while (recent_dispatch_results.size() > 200) {
    recent_dispatch_results.remove_at(0);
  }
  return dispatch_result;
}
```

- [x] **Step 7: 更新 script instance ready 注册**

Modify `notification_func()` in `jsbradge_script_instance.cpp` so `NOTIFICATION_READY` calls:

```cpp
runtime->call("initialize_runtime", options);
runtime->call("load_bundle_manifest", make_manifest_dictionary(instance));
runtime->call("register_ts_instance", make_payload(instance));
runtime->call("register_script_instance");
```

- [x] **Step 8: 运行门禁**

Run:

```powershell
npm run test:native-editor-runtime-dispatch
npm run test:native-quickjs-runtime
npm run test:godot-native-ts-script-slot
```

Expected: all PASS.

- [x] **Step 9: 提交**

Run:

```powershell
git add native/jsbradge_runtime/src tests/native-editor-runtime-dispatch-regression.cjs package.json
git commit -m "feat: dispatch native ts lifecycle through quickjs"
```

---

### Task 3: 编辑器商业运行场景与真实 TS 方法验收

**Files:**
- Create: `sample-game/editor-commercial-flow/EditorPlayerController.ts`
- Create: `sample-game/editor-commercial-flow/entry.ts`
- Create: `sample-game/editor-commercial-flow/jsbradge.bundle.json`
- Create: `godot-js-bridge-demo/scenes/native_script_slot/editor_commercial_runtime_demo.tscn`
- Create: `godot-js-bridge-demo/scripts/ts/EditorCommercialRuntimeDemo.ts`
- Create: `godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd`
- Create: `tests/run-godot-editor-commercial-runtime-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 新增 TS class fixture**

Create `godot-js-bridge-demo/scripts/ts/EditorCommercialRuntimeDemo.ts`:

```ts
// @jsbradge class EditorCommercialRuntimeDemo
// @jsbradge manifest res://../sample-game/editor-commercial-flow/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number=4.5,enabled:boolean=true

export class EditorCommercialRuntimeDemo {
  start(context) {}
  update(context) {}
  physicsUpdate(context) {}
  input(context) {}
  dispose(context) {}
}
```

- [x] **Step 2: 新增 native QuickJS 可执行样例 JS**

Create `sample-game/editor-commercial-flow/entry.ts`:

```ts
export class EditorCommercialRuntimeDemo {
  private startCount = 0;
  private updateCount = 0;
  private inputCount = 0;

  start(context: Record<string, unknown>) {
    this.startCount += 1;
    return { event: "start", startCount: this.startCount, nodePath: context.nodePath ?? "" };
  }

  update(context: Record<string, unknown>) {
    this.updateCount += 1;
    return { event: "update", updateCount: this.updateCount, delta: context.delta ?? 0 };
  }

  physicsUpdate(context: Record<string, unknown>) {
    return { event: "physicsUpdate", delta: context.delta ?? 0 };
  }

  input(context: Record<string, unknown>) {
    this.inputCount += 1;
    return { event: "input", inputCount: this.inputCount, input: context.input ?? null };
  }

  dispose() {
    return { event: "dispose" };
  }
}

globalThis.EditorCommercialRuntimeDemo = EditorCommercialRuntimeDemo;
```

- [x] **Step 3: 新增 bundle manifest**

Create `sample-game/editor-commercial-flow/jsbradge.bundle.json`:

```json
{
  "name": "editor-commercial-flow",
  "entry": "entry.js",
  "factory": "createGodotJsBehaviourHost",
  "moduleFormat": "global",
  "resources": ["entry.js"],
  "sourceMap": false,
  "runtimeContract": "jsbradge-jsenv-v1",
  "supportedBackends": ["quickjs-ng", "wechat-jsvm", "douyin-jsvm", "nodejs"],
  "businessLogicOwner": "typescript",
  "scripts": [
    {
      "className": "EditorCommercialRuntimeDemo",
      "source": "res://scripts/ts/EditorCommercialRuntimeDemo.ts"
    }
  ]
}
```

- [x] **Step 4: 新增 Godot 场景**

Create `godot-js-bridge-demo/scenes/native_script_slot/editor_commercial_runtime_demo.tscn`:

```ini
[gd_scene load_steps=2 format=3 uid="uid://editor_commercial_runtime_demo"]

[ext_resource type="Script" path="res://scripts/ts/EditorCommercialRuntimeDemo.ts" id="1_editor_commercial_ts"]

[node name="EditorCommercialRuntimeDemo" type="Node3D"]

[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="."]

[node name="CommercialScriptedNode" type="Node3D" parent="."]
script = ExtResource("1_editor_commercial_ts")
```

- [x] **Step 5: 写 headless 验收**

Create `godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("editor_commercial_runtime_missing")
		quit(1)
		return

	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if node == null:
		printerr("editor_commercial_scripted_node_missing")
		quit(1)
		return

	var input_event := InputEventAction.new()
	input_event.action = "ui_accept"
	input_event.pressed = true
	node.call("_input", input_event)
	await process_frame

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("editor_commercial_backend_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("editor_commercial_engine_invalid")
		quit(1)
		return

	var dispatch_results: Array = snapshot.get("recentDispatchResults", [])
	var saw_start := false
	var saw_update := false
	var saw_input := false
	for result in dispatch_results:
		if result.get("ok", false) != true:
			printerr("editor_commercial_dispatch_failed:%s" % JSON.stringify(result))
			quit(1)
			return
		var event_type := String(result.get("eventType", ""))
		var js_result: Dictionary = result.get("jsResult", {})
		var value: Dictionary = js_result.get("value", {})
		if event_type == "godot.behaviour.start" and String(value.get("event", "")) == "start":
			saw_start = true
		if event_type == "godot.behaviour.update" and String(value.get("event", "")) == "update":
			saw_update = true
		if event_type == "godot.behaviour.input" and String(value.get("event", "")) == "input":
			saw_input = true

	if not saw_start:
		printerr("editor_commercial_ts_start_not_executed")
		quit(1)
		return
	if not saw_update:
		printerr("editor_commercial_ts_update_not_executed")
		quit(1)
		return
	if not saw_input:
		printerr("editor_commercial_ts_input_not_executed")
		quit(1)
		return

	print("editor_commercial_runtime_validation_passed")
	quit(0)
```

- [x] **Step 6: 新增 Node runner**

Create `tests/run-godot-editor-commercial-runtime-validation.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

const godot = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_editor_commercial_runtime_validation.gd",
], {
  cwd: root,
  encoding: "utf8",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;

assert.equal(result.status, 0, result.stderr || result.stdout);
const output = result.stdout + result.stderr;
assert.match(output, /editor_commercial_runtime_validation_passed/);
assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/);
console.log("Godot editor commercial runtime validation passed.");
```

- [x] **Step 7: 挂载 npm 脚本**

Modify `package.json`:

```json
"test:godot-editor-commercial-runtime": "node tests/run-godot-editor-commercial-runtime-validation.cjs"
```

- [x] **Step 8: 运行测试确认通过**

Run:

```powershell
npm run test:godot-editor-commercial-runtime
```

Expected: PASS with `editor_commercial_runtime_validation_passed`.

- [x] **Step 9: 提交**

Run:

```powershell
git add sample-game/editor-commercial-flow godot-js-bridge-demo/scripts/ts/EditorCommercialRuntimeDemo.ts godot-js-bridge-demo/scenes/native_script_slot/editor_commercial_runtime_demo.tscn godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd tests/run-godot-editor-commercial-runtime-validation.cjs package.json
git commit -m "test: add editor commercial ts runtime validation"
```

---

### Task 4: Inspector Exports 映射

**Files:**
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_script.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`
- Create: `tests/native-inspector-exports-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态失败测试**

Create `tests/native-inspector-exports-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const metadataHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.h"), "utf8");
const metadataSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.cpp"), "utf8");
const scriptSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script.cpp"), "utf8");
const instanceSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_instance.cpp"), "utf8");

assert.match(metadataHeader, /JsBradgeScriptExportMetadata/);
assert.match(metadataHeader, /default_value/);
assert.match(metadataHeader, /property_hint/);
assert.match(metadataSource, /parse_export_default_value/);
assert.match(metadataSource, /speed:number=4\.5/);
assert.match(scriptSource, /_get_script_property_list/);
assert.match(scriptSource, /PROPERTY_USAGE_DEFAULT/);
assert.match(scriptSource, /exports_to_property_list/);
assert.match(instanceSource, /get_property_list_func/);
assert.match(instanceSource, /set_exported_property/);
assert.match(instanceSource, /get_exported_property/);

console.log("Native Inspector exports regression passed.");
```

- [x] **Step 2: 扩展 metadata 结构**

Modify `native/jsbradge_runtime/src/jsbradge_script_metadata.h`:

```cpp
struct JsBradgeScriptExportMetadata {
  String name;
  String type;
  Variant default_value;
  PropertyHint property_hint = PROPERTY_HINT_NONE;
  String hint_string;
  uint32_t usage = PROPERTY_USAGE_DEFAULT;
};

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  PackedStringArray lifecycle;
  String owner;
  Vector<JsBradgeScriptExportMetadata> exports;
  String error;
};
```

- [x] **Step 3: 支持 exports 默认值解析**

Modify `parse_exports()` in `jsbradge_script_metadata.cpp` so this input:

```ts
// @jsbradge exports speed:number=4.5,enabled:boolean=true,title:string=Player
```

produces:

```cpp
speed -> type float, default 4.5
enabled -> type bool, default true
title -> type String, default "Player"
```

The parser must reject invalid names with `jsbradge_exports_invalid`.

- [x] **Step 4: Script resource 暴露 property list**

Modify `JsBradgeScript::_get_script_property_list()`:

```cpp
TypedArray<Dictionary> JsBradgeScript::_get_script_property_list() const {
  TypedArray<Dictionary> properties;
  for (const JsBradgeScriptExportMetadata &export_metadata : metadata.exports) {
    Dictionary info;
    info["name"] = export_metadata.name;
    info["type"] = variant_type_for_jsbradge_export(export_metadata.type);
    info["hint"] = export_metadata.property_hint;
    info["hint_string"] = export_metadata.hint_string;
    info["usage"] = export_metadata.usage;
    properties.push_back(info);
  }
  return properties;
}
```

- [x] **Step 5: Script instance 支持 property get/set**

Modify `jsbradge_script_instance.cpp`:

```cpp
GDExtensionBool set_func(JsBradgeScriptInstance *instance, const StringName *name, const Variant *value) {
  if (instance == nullptr || name == nullptr || value == nullptr) {
    return false;
  }
  return instance->set_exported_property(String(*name), *value);
}

GDExtensionBool get_func(JsBradgeScriptInstance *instance, const StringName *name, Variant *value) {
  if (instance == nullptr || name == nullptr || value == nullptr) {
    return false;
  }
  return instance->get_exported_property(String(*name), *value);
}
```

- [x] **Step 6: Headless 验收补充 exports**

Modify `headless_editor_commercial_runtime_validation.gd`:

```gdscript
node.set("speed", 7.25)
if abs(float(node.get("speed")) - 7.25) > 0.001:
	printerr("editor_commercial_export_speed_invalid")
	quit(1)
	return
if node.get("enabled") != true:
	printerr("editor_commercial_export_enabled_invalid")
	quit(1)
	return
```

- [x] **Step 7: 挂载 npm 脚本并运行**

Modify `package.json`:

```json
"test:native-inspector-exports": "node tests/native-inspector-exports-regression.cjs"
```

Run:

```powershell
npm run test:native-inspector-exports
npm run test:godot-editor-commercial-runtime
```

Expected: both PASS.

- [x] **Step 8: 提交**

Run:

```powershell
git add native/jsbradge_runtime/src tests/native-inspector-exports-regression.cjs godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd package.json
git commit -m "feat: expose ts metadata exports in godot inspector"
```

---

### Task 5: 调试诊断、异常定位与手动 Reload

**Files:**
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd`
- Create: `tests/native-editor-debug-diagnostics-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写诊断静态测试**

Create `tests/native-editor-debug-diagnostics-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.cpp"), "utf8");

assert.match(runtimeHeader, /reload_bundle/);
assert.match(runtimeHeader, /recentDiagnostics/);
assert.match(runtimeSource, /sourcePath/);
assert.match(runtimeSource, /line/);
assert.match(runtimeSource, /column/);
assert.match(runtimeSource, /severity/);
assert.match(runtimeSource, /runtime\.backend\.reload/);
assert.match(runtimeSource, /runtime\.dispatch\.exception/);
assert.match(quickjsSource, /stack/);
assert.match(quickjsSource, /JS_GetPropertyStr\(context, exception, "stack"\)/);

console.log("Native editor debug diagnostics regression passed.");
```

- [x] **Step 2: QuickJS exception 增加 stack**

Modify exception handling:

```cpp
JSValue stack = JS_GetPropertyStr(context, exception, "stack");
const char *stack_text = JS_ToCString(context, stack);
error["stack"] = stack_text == nullptr ? "" : String(stack_text);
JS_FreeCString(context, stack_text);
JS_FreeValue(context, stack);
```

- [x] **Step 3: runtime diagnostic 结构**

Add diagnostic dictionary shape:

```cpp
Dictionary diagnostic;
diagnostic["code"] = "runtime.dispatch.exception";
diagnostic["severity"] = "error";
diagnostic["phase"] = "dispatch";
diagnostic["message"] = String(error.get("message", ""));
diagnostic["sourcePath"] = String(payload.get("sourcePath", ""));
diagnostic["className"] = String(payload.get("className", ""));
diagnostic["eventType"] = event_type;
diagnostic["line"] = int64_t(error.get("line", 0));
diagnostic["column"] = int64_t(error.get("column", 0));
diagnostic["stack"] = String(error.get("stack", ""));
recent_diagnostics.push_back(diagnostic);
```

- [x] **Step 4: 增加手动 reload 方法**

Add `reload_bundle()`:

```cpp
Dictionary JsBradgeRuntime::reload_bundle() {
  Dictionary result;
  dispose_runtime();
  initialized = quickjs.initialize();
  if (loaded_bundle_manifest.is_empty()) {
    return make_dispatch_error("bundle_manifest_missing", "Cannot reload without a loaded manifest.", Dictionary());
  }
  load_bundle_manifest(loaded_bundle_manifest);
  result["ok"] = true;
  result["code"] = "runtime.backend.reload";
  result["bundleName"] = bundle_name;
  return result;
}
```

- [x] **Step 5: Headless 验收 reload**

Modify `headless_editor_commercial_runtime_validation.gd`:

```gdscript
var reload_result: Dictionary = runtime.call("reload_bundle")
if reload_result.get("ok", false) != true:
	printerr("editor_commercial_reload_failed:%s" % JSON.stringify(reload_result))
	quit(1)
	return
```

- [x] **Step 6: 运行测试**

Run:

```powershell
npm run test:native-editor-debug-diagnostics
npm run test:godot-editor-commercial-runtime
```

Expected: both PASS.

- [x] **Step 7: 提交**

Run:

```powershell
git add native/jsbradge_runtime/src tests/native-editor-debug-diagnostics-regression.cjs godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd package.json
git commit -m "feat: add native editor ts diagnostics and reload"
```

---

### Task 6: 原生 Runtime Backend Selector

**Files:**
- Create: `tests/native-runtime-backend-selector-regression.cjs`
- Modify: `mini-game-host/shared-sdk/runtime-backend.js`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `package.json`

- [x] **Step 1: 写后端选择测试**

Create `tests/native-runtime-backend-selector-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");

for (const platform of ["editor", "windows", "android", "ios", "macos"]) {
  const manifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform, engine: "quickjs-ng" });
  assert.equal(manifest.kind, "native-embedded");
  assert.equal(manifest.engine, "quickjs-ng");
  assert.equal(manifest.platform, platform);
  assert.deepEqual(manifest.availableEngines.includes("quickjs-ng"), true);
}

assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "wechat-jsvm" }),
  /unsupported_native_engine/
);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "v8" }),
  /unsupported_native_engine/
);

assert.match(runtimeSource, /select_runtime_backend/);
assert.match(runtimeSource, /requestedEngine/);
assert.match(runtimeSource, /availableEngines/);

console.log("Native runtime backend selector regression passed.");
```

- [x] **Step 2: 扩展 JS backend manifest**

Modify `mini-game-host/shared-sdk/runtime-backend.js`:

```js
function createNativeRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const requestedEngine = String(options && options.engine ? options.engine : "quickjs-ng");
  if (!/^(editor|windows|android|ios|macos)$/.test(platform)) {
    throw new Error(`unsupported_native_platform:${platform}`);
  }
  const availableByPlatform = {
    editor: ["quickjs-ng", "nodejs"],
    windows: ["quickjs-ng"],
    android: ["quickjs-ng"],
    ios: ["quickjs-ng", "javascriptcore"],
    macos: ["quickjs-ng", "javascriptcore"],
  };
  const availableEngines = availableByPlatform[platform];
  if (!availableEngines.includes(requestedEngine)) {
    throw new Error(`unsupported_native_engine:${platform}:${requestedEngine}`);
  }
  return {
    id: `${platform}-${requestedEngine}`,
    platform,
    kind: "native-embedded",
    engine: requestedEngine,
    requestedEngine,
    availableEngines,
    embeddedJsEngineIncluded: requestedEngine !== "nodejs",
    runtimeContract: "jsbradge-jsenv-v1",
  };
}
```

- [x] **Step 3: C++ runtime snapshot 记录选择**

Modify native snapshot:

```cpp
Dictionary backend;
backend["id"] = backend_id;
backend["kind"] = "native-embedded";
backend["engine"] = selected_engine;
backend["requestedEngine"] = requested_engine;
Array engines;
engines.push_back("quickjs-ng");
backend["availableEngines"] = engines;
```

- [x] **Step 4: 运行测试**

Run:

```powershell
npm run test:native-runtime-backend-selector
npm run test:js-runtime-backend-contract
npm run test:commercial-startup-diagnostics
```

Expected: all PASS.

- [x] **Step 5: 提交**

Run:

```powershell
git add mini-game-host/shared-sdk/runtime-backend.js native/jsbradge_runtime/src tests/native-runtime-backend-selector-regression.cjs package.json
git commit -m "feat: add native runtime backend selector"
```

---

### Task 7: 商业开发流程聚合门禁与人工验收文档

**Files:**
- Modify: `package.json`
- Create: `docs/project/godot-editor-commercial-authoring-manual-acceptance.md`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`

- [x] **Step 1: 新增聚合门禁**

Modify `package.json`:

```json
"test:godot-editor-commercial-authoring-flow": "npm run test:generator && npm run test:real-godot-api && npm run test:native-editor-runtime-dispatch && npm run test:native-inspector-exports && npm run test:native-editor-debug-diagnostics && npm run test:native-runtime-backend-selector && npm run test:godot-editor-commercial-runtime && npm run test:godot-windows-embedded-export && npm run test:godot-android-embedded-export"
```

- [x] **Step 2: 新增人工验收文档**

Create `docs/project/godot-editor-commercial-authoring-manual-acceptance.md`:

```markdown
# Godot 编辑器商业 TS 开发流程人工验收

日期：2026-06-04

## 1. 前置条件

- 关闭正在运行的 Godot 编辑器，再执行构建/导出命令，避免 Windows 锁住 GDExtension DLL。
- 确认当前分支已通过 `npm run test:godot-editor-commercial-authoring-flow`。

## 2. 编辑器内验收

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 打开场景 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
3. 选中 `CommercialScriptedNode`。
4. Inspector 的 Script 槽位应显示 `EditorCommercialRuntimeDemo.ts`。
5. Inspector 中应看到 `speed` 和 `enabled` 两个由 `@jsbradge exports` 映射出的属性。
6. 修改 `speed` 为 `7.25`，保存场景，重新打开场景，值应保留。
7. 运行场景，Godot 输出中应出现 `jsbradge-startup-summary` 和 `quickjs-ng` backend 信息。

## 3. 运行时验收

1. 点击运行。
2. 确认没有 `native_runtime_scaffold`。
3. 确认 runtime snapshot 中 `recentDispatchResults` 包含 `start`、`update`、`input`。
4. 修改 `EditorPlayerController.ts` 中 `update` 返回值，再执行手动 reload。
5. reload 后 update 返回值应变化。

## 4. Windows/Android 验收

1. 执行 `npm run test:godot-windows-embedded-export`。
2. 打开生成目录 `godot-js-bridge-demo/build/windows-embedded-js`，确认存在 `JsBradge.exe`、`JsBradge.pck`、`jsbradge_runtime.dll`。
3. 执行 `npm run test:godot-android-embedded-export`。
4. Android 真机安装 APK，确认启动正常。

## 5. 不通过条件

- Script 槽位变空。
- TS 生命周期只记录事件但没有真实执行 TS 方法。
- 输出中仍出现 `native_runtime_scaffold`。
- Inspector 看不到 `@jsbradge exports` 属性。
- 后端 snapshot 没有 `engine=quickjs-ng`。
- 微信/抖音包混入 QuickJS/V8/JSC/native artifact。
```

- [x] **Step 3: 更新审计报告状态**

Modify `docs/project/godot-side-commercial-readiness-audit.md` after implementation:

```markdown
更新：Godot 编辑器商业 TS 开发流程已完成以下闭合：

- 原生 QuickJS-ng runtime 已真实执行 TS class 生命周期。
- `.ts/.js` Script 槽位支持 Inspector exports。
- runtime snapshot 提供 dispatch result、diagnostics、backend selector。
- 编辑器、Windows、Android 聚合门禁通过。

仍未闭合：

- iOS/macOS 设备验收。
- V8/JSC 后端实装。
- 完整断点/单步调试。
```

- [x] **Step 4: 跑完整聚合门禁**

Run:

```powershell
npm run test:godot-editor-commercial-authoring-flow
git diff --check
```

Expected: all PASS.

- [x] **Step 5: 提交**

Run:

```powershell
git add package.json docs/project/godot-editor-commercial-authoring-manual-acceptance.md docs/project/godot-side-commercial-readiness-audit.md
git commit -m "docs: add godot editor commercial authoring acceptance"
```

---

## 自检

Spec coverage:

- QuickJS 真实执行 TS 方法：Task 1、Task 2、Task 3。
- TS script 槽位商业验收：Task 3。
- Inspector exports：Task 4。
- 调试诊断和 reload：Task 5。
- 原生 runtime 自主选择：Task 6。
- 真实 Godot API 导出进入商业门禁：Task 7 聚合包含 `test:real-godot-api`。
- 人工验收流程：Task 7。

Type consistency:

- `runtimeContract` 统一使用 `jsbradge-jsenv-v1`。
- Native backend kind 统一使用 `native-embedded`。
- 默认原生 engine 统一使用 `quickjs-ng`。
- 生命周期事件统一使用 `godot.behaviour.start/update/physics_update/input/dispose`。

执行边界:

- 本计划不把 `JsScriptComponent` 作为商业验收路径。
- 本计划不声明 iOS/macOS 最终闭合。
- 本计划不把微信/抖音小游戏适配层作为主要改动范围。
- 本计划不实现完整 V8/JSC 后端，只实现 selector 和 manifest 语义。
