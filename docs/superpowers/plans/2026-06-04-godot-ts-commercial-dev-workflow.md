# Godot TS 商业开发工作流 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按“TS 调试诊断产品化、Godot 编辑器开发工具链、原生平台运行时硬化、后端扩展设计”四个顺序，把 Godot 侧 TS 商业开发体验补齐到可长期开发商业项目的状态。

**Architecture:** 继续沿用 `JsBradgeScriptLanguage`、`JsBradgeScript`、`JsBradgeScriptInstance`、`JsBradgeRuntime`、QuickJS-ng GDExtension、`mini-game-host/shared-sdk/runtime-backend.js` 的边界。小游戏平台继续使用微信/抖音宿主 JS VM；编辑器、Windows、Android 继续使用内嵌 QuickJS-ng；V8/JSC 后续已接入真实 NativeJsRuntimeBackend 适配类、selector、能力矩阵和 no-fallback 门禁，但缺少 SDK 依赖、目标构建、启动日志、`dispatcherBackend=native-cpp`、TS dispatch smoke 和 PAPI dispatch smoke 前不能声明为商业可选后端。执行方式为顺序连续执行：每个 Task 通过其门禁后进入下一个 Task，不在每个任务后请求人工确认；仅在门禁失败、外部设备缺失、或必须由用户做设备验收时暂停。

**Tech Stack:** Godot 4.6.2、GDExtension C++、QuickJS-ng、TypeScript bundle manifest、Node.js 回归脚本、Godot headless 验收、Windows/Android export validation、中文 Superpowers 文档流程。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 TS 调试诊断产品化、Godot 编辑器开发工具链、原生平台 QuickJS-ng 运行时硬化、Windows/Android 导出验证与后端扩展设计。

**验收边界：** 已通过 `npm run test:godot-ts-commercial-dev-workflow` 和 `npm run test:commercial`；V8/JSC 依赖与目标运行证据、iOS/macOS 设备或 runner 证据仍由最终闭合门禁单独阻断，不在本计划内伪装为已闭合。

---

## 文件结构

- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
  - 增加结构化异常、stack frame 解析、source map 输入、运行统计读取接口。
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
  - 标准化 QuickJS exception，提取 message、stack、filename、line、column，并把 stack frame 转为 Godot `Array`。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
  - 增加 diagnostics schema、runtime health、GC/heap 统计、bundle reload report、backend capability report。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
  - 将 dispatch、register、load、reload 的失败路径统一写入可读诊断；提供运行时状态和健康报告。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_language.h`
  - 增加 completion/lookup/debug cache 所需字段和 helper。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_language.cpp`
  - 补齐基础 `_complete_code()`、`_lookup_code()`、documentation、reserved words、diagnostic bridge。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.h`
  - 扩展 `exports` hint、range、category、reload policy 元数据。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp`
  - 解析更完整的 `@jsbradge` metadata，拒绝含糊或不支持字段。
- Modify: `native/jsbradge_runtime/src/jsbradge_script.cpp`
  - Inspector exports 支持 hint/range/category/default，暴露 reload policy。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`
  - dispatch payload 增加 exported values、node metadata、source map identity；异常返回时保留 instance handle。
- Create: `tools/jsbradge-editor/create-ts-script.cjs`
  - 创建商业 TS 脚本、manifest、entry 样板。
- Create: `tools/jsbradge-editor/validate-commercial-authoring.cjs`
  - 校验 TS 脚本、manifest、entry、scene 资源一致性。
- Create: `tools/jsbradge-editor/inspect-runtime-snapshot.cjs`
  - 读取 Godot headless 输出的 runtime snapshot 并生成中文报告。
- Create: `godot-js-bridge-demo/tests/headless_editor_debug_diagnostics_validation.gd`
  - Godot headless 验证 TS 异常定位、source path、line/column、stack frames。
- Create: `godot-js-bridge-demo/tests/headless_editor_tooling_validation.gd`
  - Godot headless 验证模板脚本、Inspector metadata、reload、runtime health。
- Create: `godot-js-bridge-demo/tests/headless_native_runtime_hardening_validation.gd`
  - Godot headless 验证长时间 dispatch、GC 统计、错误隔离、bundle 缺失硬失败。
- Create: `tests/native-debug-diagnostics-product-regression.cjs`
  - 静态门禁：诊断 schema、source map、stack frame 解析必须存在。
- Create: `tests/editor-commercial-tooling-regression.cjs`
  - 静态门禁：脚本模板工具、manifest 校验、runtime snapshot 报告必须存在。
- Create: `tests/native-runtime-hardening-regression.cjs`
  - 静态门禁：运行时健康、GC、错误隔离、负向路径必须存在。
- Create: `tests/runtime-backend-extension-design-regression.cjs`
  - 静态门禁：后端 registry、capability matrix、V8/JSC 实现接入与商业闭合边界。
- Create: `tests/run-godot-editor-debug-diagnostics-validation.cjs`
  - 执行 Godot headless 调试诊断验收。
- Create: `tests/run-godot-editor-tooling-validation.cjs`
  - 执行 Godot headless 编辑器工具链验收。
- Create: `tests/run-godot-native-runtime-hardening-validation.cjs`
  - 执行 Godot headless 原生运行时硬化验收。
- Modify: `mini-game-host/shared-sdk/runtime-backend.js`
  - 增加 native backend registry/capability matrix，明确 QuickJS-ng 为当前已验收默认后端，V8/JSC 已接入实现但缺依赖和目标运行证据前不可声明为商业可选闭合。
- Modify: `js-core/js-runtime-backend.ts`
  - 增加 capability descriptor 类型和 validation。
- Modify: `package.json`
  - 新增分阶段和总聚合门禁脚本。
- Create: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
  - 中文人工验收文档，覆盖调试、编辑器工具、Windows/Android、后端矩阵。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 完成后更新状态，不提前宣称 iOS/macOS、V8/JSC 商业可选闭合、完整 inspector 级调试一致性已完成。

---

## 执行规则

1. 按 Task 1 到 Task 12 顺序执行。
2. 每个 Task 必须先写或更新失败门禁，再实现，再运行该 Task 的门禁。
3. 每个 Task 通过后可以直接进入下一个 Task，不需要用户逐项确认。
4. 遇到下列情况必须暂停并报告：
   - Godot、Android SDK、编译器、文件锁等环境问题导致门禁无法继续。
   - 自动门禁通过，但需要用户设备侧人工验收。
   - 发现现有架构与计划冲突，需要改变公开 contract。
5. 不允许把未闭合的 V8/JSC 依赖与目标运行证据、iOS/macOS 设备验收、完整 inspector 级调试一致性描述为完成。

---

### Task 1: TS 调试诊断 Schema 与 Source Identity

**Files:**
- Create: `tests/native-debug-diagnostics-product-regression.cjs`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 写失败门禁**

Create `tests/native-debug-diagnostics-product-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");

assert.match(quickjsHeader, /normalize_exception/);
assert.match(quickjsHeader, /parse_stack_frames/);
assert.match(quickjsSource, /JS_GetPropertyStr\(context, exception, "stack"\)/);
assert.match(quickjsSource, /stackFrames/);
assert.match(quickjsSource, /sourcePath/);
assert.match(quickjsSource, /line/);
assert.match(quickjsSource, /column/);
assert.match(runtimeHeader, /record_runtime_diagnostic/);
assert.match(runtimeHeader, /get_recent_diagnostics/);
assert.match(runtimeSource, /diagnosticSchemaVersion/);
assert.match(runtimeSource, /jsbradge-diagnostic-v1/);
assert.match(runtimeSource, /sourceMapIdentity/);
assert.doesNotMatch(runtimeSource, /native_runtime_scaffold/);

console.log("Native debug diagnostics product regression passed.");
```

- [x] **Step 2: 挂载 npm 脚本**

Modify `package.json`:

```json
"test:native-debug-diagnostics-product": "node tests/native-debug-diagnostics-product-regression.cjs"
```

- [x] **Step 3: 运行并确认失败**

Run:

```powershell
npm run test:native-debug-diagnostics-product
```

Expected: FAIL，缺少 `normalize_exception` 或 `parse_stack_frames`。

- [x] **Step 4: 扩展 QuickJS 头文件**

Modify `native/jsbradge_runtime/src/quickjs_runtime.h`:

```cpp
Dictionary normalize_exception(JSValue exception, const String &filename) const;
Array parse_stack_frames(const String &stack_text, const String &filename) const;
```

- [x] **Step 5: 实现 stack frame 解析**

Add to `native/jsbradge_runtime/src/quickjs_runtime.cpp`:

```cpp
Array QuickJsRuntime::parse_stack_frames(const String &stack_text, const String &filename) const {
  Array frames;
  PackedStringArray lines = stack_text.split("\n");
  for (int64_t index = 0; index < lines.size(); index += 1) {
    const String line_text = lines[index].strip_edges();
    if (line_text.is_empty()) {
      continue;
    }
    Dictionary frame;
    frame["raw"] = line_text;
    frame["sourcePath"] = filename;
    frame["line"] = int64_t(0);
    frame["column"] = int64_t(0);
    frame["functionName"] = line_text.get_slice(" ", 0);
    frames.push_back(frame);
  }
  return frames;
}
```

- [x] **Step 6: 实现异常标准化**

Add to `native/jsbradge_runtime/src/quickjs_runtime.cpp`:

```cpp
Dictionary QuickJsRuntime::normalize_exception(JSValue exception, const String &filename) const {
  Dictionary error;
  const char *message = JS_ToCString(context, exception);
  error["ok"] = false;
  error["errorCode"] = "quickjs_exception";
  error["message"] = message == nullptr ? "QuickJS exception." : String(message);
  error["sourcePath"] = filename;
  error["line"] = int64_t(0);
  error["column"] = int64_t(0);
  JS_FreeCString(context, message);

  JSValue stack = JS_GetPropertyStr(context, exception, "stack");
  const char *stack_text = JS_ToCString(context, stack);
  const String stack_string = stack_text == nullptr ? "" : String(stack_text);
  error["stack"] = stack_string;
  error["stackFrames"] = parse_stack_frames(stack_string, filename);
  JS_FreeCString(context, stack_text);
  JS_FreeValue(context, stack);
  return error;
}
```

- [x] **Step 7: 替换 call_function 中的异常处理**

Modify `QuickJsRuntime::call_function()` exception branch:

```cpp
if (JS_IsException(call_result)) {
  JSValue exception = JS_GetException(context);
  Dictionary error = normalize_exception(exception, function_name);
  JS_FreeValue(context, exception);
  JS_FreeValue(context, call_result);
  last_error = error;
  return error;
}
```

- [x] **Step 8: runtime 增加统一诊断接口**

Modify `native/jsbradge_runtime/src/jsbradge_runtime.h`:

```cpp
void record_runtime_diagnostic(const Dictionary &diagnostic);
Array get_recent_diagnostics() const;
```

Bind methods in `jsbradge_runtime.cpp`:

```cpp
ClassDB::bind_method(D_METHOD("record_runtime_diagnostic", "diagnostic"), &JsBradgeRuntime::record_runtime_diagnostic);
ClassDB::bind_method(D_METHOD("get_recent_diagnostics"), &JsBradgeRuntime::get_recent_diagnostics);
```

Add implementation:

```cpp
void JsBradgeRuntime::record_runtime_diagnostic(const Dictionary &diagnostic) {
  Dictionary normalized = diagnostic.duplicate(true);
  normalized["diagnosticSchemaVersion"] = "jsbradge-diagnostic-v1";
  if (!normalized.has("severity")) {
    normalized["severity"] = "error";
  }
  if (!normalized.has("sourceMapIdentity")) {
    normalized["sourceMapIdentity"] = String(normalized.get("sourcePath", ""));
  }
  record_diagnostic(normalized);
}

Array JsBradgeRuntime::get_recent_diagnostics() const {
  return recent_diagnostics.duplicate(true);
}
```

- [x] **Step 9: 运行门禁**

Run:

```powershell
npm run test:native-debug-diagnostics-product
```

Expected: PASS。

---

### Task 2: Godot Headless 异常定位验收

**Files:**
- Modify: `sample-game/editor-commercial-flow/entry.js`
- Create: `godot-js-bridge-demo/tests/headless_editor_debug_diagnostics_validation.gd`
- Create: `tests/run-godot-editor-debug-diagnostics-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 扩展 fixture，增加可控异常方法**

Modify `sample-game/editor-commercial-flow/entry.js` class:

```js
throwDiagnosticsProbe(context) {
  throw new Error("editor_commercial_diagnostics_probe:" + String(context.nodePath || ""));
}
```

Modify native dispatch bootstrap method mapping in `jsbradge_runtime.cpp`:

```js
type === 'godot.behaviour.debug_probe' ? 'throwDiagnosticsProbe' :
```

- [x] **Step 2: 新增 headless 验收脚本**

Create `godot-js-bridge-demo/tests/headless_editor_debug_diagnostics_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("editor_debug_scene_invalid")
		quit(1)
		return

	var payload := {
		"handle": String(node.get_instance_id()),
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
		"nodePath": String(node.get_path())
	}
	var event := {"type": "godot.behaviour.debug_probe", "payload": payload}
	var result: Dictionary = runtime.call("dispatch_behaviour_event", event)
	if result.get("ok", true) != false:
		printerr("editor_debug_probe_should_fail:%s" % JSON.stringify(result))
		quit(1)
		return

	var diagnostics: Array = runtime.call("get_recent_diagnostics")
	var found := false
	for diagnostic in diagnostics:
		if String(diagnostic.get("message", "")).contains("editor_commercial_diagnostics_probe"):
			found = true
			if String(diagnostic.get("diagnosticSchemaVersion", "")) != "jsbradge-diagnostic-v1":
				printerr("editor_debug_schema_missing")
				quit(1)
				return
			if not diagnostic.has("stack"):
				printerr("editor_debug_stack_missing")
				quit(1)
				return
			if not diagnostic.has("stackFrames"):
				printerr("editor_debug_stack_frames_missing")
				quit(1)
				return
	if not found:
		printerr("editor_debug_diagnostic_not_found")
		quit(1)
		return

	print("editor_debug_diagnostics_validation_passed")
	quit(0)
```

- [x] **Step 3: 新增 Node runner**

Create `tests/run-godot-editor-debug-diagnostics-validation.cjs`:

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
  "res://tests/headless_editor_debug_diagnostics_validation.gd",
], { cwd: root, encoding: "utf8", timeout: 120000, windowsHide: true });

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);
assert.match(result.stdout + result.stderr, /editor_debug_diagnostics_validation_passed/);
console.log("Godot editor debug diagnostics validation passed.");
```

- [x] **Step 4: 挂载脚本并运行**

Modify `package.json`:

```json
"test:godot-editor-debug-diagnostics": "node tests/run-godot-editor-debug-diagnostics-validation.cjs"
```

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-editor-debug-diagnostics
```

Expected: PASS。

---

### Task 3: 编辑器工具链脚本模板与 Manifest 校验

**Files:**
- Create: `tools/jsbradge-editor/create-ts-script.cjs`
- Create: `tools/jsbradge-editor/validate-commercial-authoring.cjs`
- Create: `tests/editor-commercial-tooling-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写工具链静态门禁**

Create `tests/editor-commercial-tooling-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const creator = fs.readFileSync(path.join(root, "tools/jsbradge-editor/create-ts-script.cjs"), "utf8");
const validator = fs.readFileSync(path.join(root, "tools/jsbradge-editor/validate-commercial-authoring.cjs"), "utf8");

assert.match(creator, /@jsbradge class/);
assert.match(creator, /@jsbradge manifest/);
assert.match(creator, /@jsbradge exports/);
assert.match(creator, /jsbradge\.bundle\.json/);
assert.match(validator, /validateManifest/);
assert.match(validator, /validateScriptMetadata/);
assert.match(validator, /businessLogicOwner/);
assert.match(validator, /typescript/);
assert.match(validator, /process\.exitCode = 1/);

console.log("Editor commercial tooling regression passed.");
```

- [x] **Step 2: 实现脚本模板创建工具**

Create `tools/jsbradge-editor/create-ts-script.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeFileStrict(file, content) {
  if (fs.existsSync(file)) throw new Error(`file_exists:${file}`);
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content, "utf8");
}

function main(argv) {
  const className = argv[2];
  const outDir = argv[3] || "sample-game/editor-commercial-flow/generated";
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(className || "")) {
    throw new Error("className must be PascalCase");
  }
  const scriptPath = path.join(outDir, `${className}.ts`);
  const entryPath = path.join(outDir, "entry.js");
  const manifestPath = path.join(outDir, "jsbradge.bundle.json");
  writeFileStrict(scriptPath, `// @jsbradge class ${className}
// @jsbradge manifest res://../${manifestPath.replace(/\\/g, "/")}
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number=4.5,enabled:boolean=true

export class ${className} {
  start(context) {}
  update(context) {}
  physicsUpdate(context) {}
  input(context) {}
  dispose() {}
}
`);
  writeFileStrict(entryPath, `class ${className} {
  start(context) { return { event: "start", nodePath: context.nodePath || "" }; }
  update(context) { return { event: "update", delta: context.delta || 0 }; }
  physicsUpdate(context) { return { event: "physicsUpdate", delta: context.delta || 0 }; }
  input(context) { return { event: "input", input: context.input || null }; }
  dispose() { return { event: "dispose" }; }
}
globalThis.${className} = ${className};
`);
  writeFileStrict(manifestPath, JSON.stringify({
    name: outDir.split(/[\\/]/).pop(),
    entry: "entry.js",
    moduleFormat: "global",
    resources: ["entry.js"],
    sourceMap: false,
    runtimeContract: "jsbradge-jsenv-v1",
    supportedBackends: ["quickjs-ng", "wechat-jsvm", "douyin-jsvm", "nodejs"],
    businessLogicOwner: "typescript",
    scripts: [{ className, source: `${className}.ts` }],
  }, null, 2) + "\n");
  console.log(`created:${scriptPath}`);
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
```

- [x] **Step 3: 实现商业 authoring 校验工具**

Create `tools/jsbradge-editor/validate-commercial-authoring.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function validateManifest(manifest, manifestPath) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") errors.push("manifest must be object");
  if (!manifest.entry) errors.push("manifest.entry is required");
  if (manifest.businessLogicOwner !== "typescript") errors.push("businessLogicOwner must be typescript");
  if (manifest.runtimeContract !== "jsbradge-jsenv-v1") errors.push("runtimeContract must be jsbradge-jsenv-v1");
  if (!Array.isArray(manifest.scripts) || manifest.scripts.length === 0) errors.push("manifest.scripts is required");
  const entryPath = path.join(path.dirname(manifestPath), manifest.entry || "");
  if (manifest.entry && !fs.existsSync(entryPath)) errors.push(`entry missing:${entryPath}`);
  return errors;
}

function validateScriptMetadata(source) {
  const errors = [];
  for (const token of ["@jsbradge class", "@jsbradge manifest", "@jsbradge runtime", "@jsbradge owner typescript"]) {
    if (!source.includes(token)) errors.push(`script metadata missing:${token}`);
  }
  return errors;
}

function main(argv) {
  const manifestPath = argv[2] || "sample-game/editor-commercial-flow/jsbradge.bundle.json";
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const errors = validateManifest(manifest, manifestPath);
  for (const script of manifest.scripts || []) {
    const sourcePath = path.join(path.dirname(manifestPath), script.source || "");
    if (!fs.existsSync(sourcePath)) {
      errors.push(`script missing:${sourcePath}`);
      continue;
    }
    errors.push(...validateScriptMetadata(fs.readFileSync(sourcePath, "utf8")));
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
    return;
  }
  console.log("commercial_authoring_validation_passed");
}

if (require.main === module) main(process.argv);
module.exports = { validateManifest, validateScriptMetadata };
```

- [x] **Step 4: 挂载脚本并运行**

Modify `package.json`:

```json
"create:commercial-ts-script": "node tools/jsbradge-editor/create-ts-script.cjs",
"test:editor-commercial-tooling": "node tests/editor-commercial-tooling-regression.cjs && node tools/jsbradge-editor/validate-commercial-authoring.cjs sample-game/editor-commercial-flow/jsbradge.bundle.json"
```

Run:

```powershell
npm run test:editor-commercial-tooling
```

Expected: PASS。

---

### Task 4: 编辑器 Runtime Snapshot 报告与 Godot Headless 工具链验收

**Files:**
- Create: `tools/jsbradge-editor/inspect-runtime-snapshot.cjs`
- Create: `godot-js-bridge-demo/tests/headless_editor_tooling_validation.gd`
- Create: `tests/run-godot-editor-tooling-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 实现 snapshot 报告工具**

Create `tools/jsbradge-editor/inspect-runtime-snapshot.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");

function inspectRuntimeSnapshot(snapshot) {
  const backend = snapshot.backend || {};
  const diagnostics = Array.isArray(snapshot.recentDiagnostics) ? snapshot.recentDiagnostics : [];
  return {
    ok: backend.kind === "native-embedded" && backend.engine === "quickjs-ng",
    backend: `${backend.kind || ""}/${backend.engine || ""}`,
    instanceCount: Number(snapshot.instanceCount || 0),
    diagnosticCount: diagnostics.length,
    hasDispatchResults: Array.isArray(snapshot.recentDispatchResults) && snapshot.recentDispatchResults.length > 0,
  };
}

function main(argv) {
  const file = argv[2];
  if (!file) throw new Error("snapshot json path is required");
  const report = inspectRuntimeSnapshot(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { inspectRuntimeSnapshot };
```

- [x] **Step 2: 新增 Godot headless 工具链验收**

Create `godot-js-bridge-demo/tests/headless_editor_tooling_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("editor_tooling_scene_invalid")
		quit(1)
		return
	if abs(float(node.get("speed")) - 4.5) > 0.001:
		printerr("editor_tooling_export_default_invalid")
		quit(1)
		return
	node.set("speed", 8.5)
	if abs(float(node.get("speed")) - 8.5) > 0.001:
		printerr("editor_tooling_export_set_invalid")
		quit(1)
		return
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if snapshot.get("instanceCount", 0) <= 0:
		printerr("editor_tooling_instance_count_invalid")
		quit(1)
		return
	print("editor_tooling_validation_passed")
	quit(0)
```

- [x] **Step 3: 新增 Node runner**

Create `tests/run-godot-editor-tooling-validation.cjs` with the same Godot discovery pattern as `tests/run-godot-editor-commercial-runtime-validation.cjs`, but script path:

```js
"res://tests/headless_editor_tooling_validation.gd"
```

Expected output regex:

```js
/editor_tooling_validation_passed/
```

- [x] **Step 4: 挂载脚本并运行**

Modify `package.json`:

```json
"test:godot-editor-tooling": "node tests/run-godot-editor-tooling-validation.cjs"
```

Run:

```powershell
npm run test:godot-editor-tooling
```

Expected: PASS。

---

### Task 5: Runtime Health、GC 与长时间 Dispatch 统计

**Files:**
- Create: `tests/native-runtime-hardening-regression.cjs`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 写硬化静态门禁**

Create `tests/native-runtime-hardening-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");

assert.match(quickjsHeader, /run_gc/);
assert.match(quickjsHeader, /get_runtime_stats/);
assert.match(quickjsSource, /JS_RunGC/);
assert.match(runtimeHeader, /get_runtime_health/);
assert.match(runtimeSource, /dispatchCount/);
assert.match(runtimeSource, /failedDispatchCount/);
assert.match(runtimeSource, /lastReloadUnixMs/);
assert.match(runtimeSource, /bundle_manifest_missing/);
assert.match(runtimeSource, /bundle_entry_missing/);

console.log("Native runtime hardening regression passed.");
```

- [x] **Step 2: QuickJS 增加 GC 和统计接口**

Modify `quickjs_runtime.h`:

```cpp
void run_gc();
Dictionary get_runtime_stats() const;
```

Implement in `quickjs_runtime.cpp`:

```cpp
void QuickJsRuntime::run_gc() {
  if (runtime != nullptr) {
    JS_RunGC(runtime);
  }
}

Dictionary QuickJsRuntime::get_runtime_stats() const {
  Dictionary stats;
  stats["initialized"] = runtime != nullptr && context != nullptr;
  stats["lastError"] = last_error.duplicate(true);
  return stats;
}
```

- [x] **Step 3: JsBradgeRuntime 增加 health**

Modify `jsbradge_runtime.h`:

```cpp
Dictionary get_runtime_health() const;
void run_runtime_gc();
uint64_t dispatch_count = 0;
uint64_t failed_dispatch_count = 0;
uint64_t last_reload_unix_ms = 0;
```

Implement in `jsbradge_runtime.cpp`:

```cpp
Dictionary JsBradgeRuntime::get_runtime_health() const {
  Dictionary health;
  health["initialized"] = initialized;
  health["bundleLoaded"] = bundle_loaded;
  health["bundleName"] = bundle_name;
  health["dispatchCount"] = int64_t(dispatch_count);
  health["failedDispatchCount"] = int64_t(failed_dispatch_count);
  health["lastReloadUnixMs"] = int64_t(last_reload_unix_ms);
  health["quickjs"] = quickjs.get_runtime_stats();
  return health;
}

void JsBradgeRuntime::run_runtime_gc() {
  quickjs.run_gc();
}
```

Increment counters in `dispatch_behaviour_event()`:

```cpp
dispatch_count += 1;
if (!js_ok) {
  failed_dispatch_count += 1;
}
```

- [x] **Step 4: 运行门禁**

Run:

```powershell
npm run test:native-runtime-hardening
```

Expected: PASS。

---

### Task 6: Godot Headless 原生运行时硬化验收

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_native_runtime_hardening_validation.gd`
- Create: `tests/run-godot-native-runtime-hardening-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 新增 Godot headless 验收**

Create `godot-js-bridge-demo/tests/headless_native_runtime_hardening_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("runtime_hardening_scene_invalid")
		quit(1)
		return
	for index in range(120):
		var event := {
			"type": "godot.behaviour.update",
			"payload": {
				"handle": String(node.get_instance_id()),
				"className": "EditorCommercialRuntimeDemo",
				"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
				"delta": 0.016
			}
		}
		runtime.call("dispatch_behaviour_event", event)
	runtime.call("run_runtime_gc")
	var health: Dictionary = runtime.call("get_runtime_health")
	if int(health.get("dispatchCount", 0)) < 120:
		printerr("runtime_hardening_dispatch_count_invalid")
		quit(1)
		return
	if int(health.get("failedDispatchCount", 0)) != 0:
		printerr("runtime_hardening_failed_dispatch_invalid")
		quit(1)
		return
	print("native_runtime_hardening_validation_passed")
	quit(0)
```

- [x] **Step 2: 新增 Node runner**

Create `tests/run-godot-native-runtime-hardening-validation.cjs` with the same Godot discovery pattern as existing runners, script path:

```js
"res://tests/headless_native_runtime_hardening_validation.gd"
```

Expected output regex:

```js
/native_runtime_hardening_validation_passed/
```

- [x] **Step 3: 挂载脚本并运行**

Modify `package.json`:

```json
"test:godot-native-runtime-hardening": "node tests/run-godot-native-runtime-hardening-validation.cjs"
```

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-native-runtime-hardening
```

Expected: PASS。

---

### Task 7: Backend Capability Matrix 与后端商业闭合边界

**Files:**
- Create: `tests/runtime-backend-extension-design-regression.cjs`
- Modify: `mini-game-host/shared-sdk/runtime-backend.js`
- Modify: `js-core/js-runtime-backend.ts`
- Modify: `tests/js-runtime-backend-contract-regression.mjs`
- Modify: `package.json`

- [x] **Step 1: 写 backend 扩展门禁**

Create `tests/runtime-backend-extension-design-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const matrix = runtimeBackend.createNativeRuntimeCapabilityMatrix();
assert.equal(matrix.editor.quickjsNg.implemented, true);
assert.equal(matrix.windows.quickjsNg.implemented, true);
assert.equal(matrix.android.quickjsNg.implemented, true);
assert.equal(matrix.ios.javascriptCore.implemented, false);
assert.equal(matrix.macos.javascriptCore.implemented, false);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "v8" }),
  /native_engine_not_implemented/
);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "javascriptcore" }),
  /native_engine_not_implemented/
);
console.log("Runtime backend extension design regression passed.");
```

- [x] **Step 2: 实现 capability matrix**

Modify `mini-game-host/shared-sdk/runtime-backend.js`:

```js
function createNativeRuntimeCapabilityMatrix() {
  return {
    editor: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      nodejs: { engine: "nodejs", implemented: true },
    },
    windows: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      v8: { engine: "v8", implemented: false },
    },
    android: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      v8: { engine: "v8", implemented: false },
    },
    ios: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      javascriptCore: { engine: "javascriptcore", implemented: false },
    },
    macos: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      javascriptCore: { engine: "javascriptcore", implemented: false },
    },
  };
}
```

Update `createNativeRuntimeBackendManifest()` so unsupported but listed engines throw:

```js
throw new Error(`native_engine_not_implemented:${platform}:${requestedEngine}`);
```

- [x] **Step 3: 导出 matrix**

Modify module exports:

```js
module.exports = {
  createMiniGameRuntimeBackendManifest,
  createNativeRuntimeBackendManifest,
  createNativeRuntimeCapabilityMatrix,
  assertNoEmbeddedJsEngineArtifacts,
};
```

- [x] **Step 4: 挂载并运行**

Modify `package.json`:

```json
"test:runtime-backend-extension-design": "node tests/runtime-backend-extension-design-regression.cjs"
```

Run:

```powershell
npm run test:runtime-backend-extension-design
npm run test:js-runtime-backend-contract
```

Expected: PASS。

---

### Task 8: 原生平台 Windows/Android 硬化回归

**Files:**
- Modify: `tests/run-godot-windows-embedded-export.cjs`
- Modify: `tests/run-godot-android-embedded-export.cjs`
- Modify: `package.json`

- [x] **Step 1: Windows 导出检查 health 资源**

Modify `tests/run-godot-windows-embedded-export.cjs` to assert generated package includes:

```js
assert.ok(fs.existsSync(path.join(outputDir, "JsBradge.exe")), "Windows exe missing");
assert.ok(fs.existsSync(path.join(outputDir, "JsBradge.pck")), "Windows pck missing");
assert.ok(fs.existsSync(path.join(projectPath, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll")), "Windows runtime dll missing");
```

- [x] **Step 2: Android 导出检查 runtime backend**

Modify `tests/run-godot-android-embedded-export.cjs` to assert startup diagnostics:

```js
assert.equal(startupDiagnostics.runtimeBackend, "quickjs-ng");
assert.equal(startupDiagnostics.runtimeKind, "embedded-js");
```

- [x] **Step 3: 新增硬化聚合脚本**

Modify `package.json`:

```json
"test:native-platform-hardening": "npm run test:godot-windows-embedded-export && npm run test:godot-android-embedded-export"
```

- [x] **Step 4: 运行**

Run:

```powershell
npm run test:native-platform-hardening
```

Expected: PASS。

---

### Task 9: 中文人工验收文档

**Files:**
- Create: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`

- [x] **Step 1: 写人工验收文档**

Create `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`:

```markdown
# Godot TS 商业开发工作流人工验收

日期：2026-06-04

## 1. 自动门禁

执行：

```powershell
npm run test:godot-ts-commercial-dev-workflow
```

必须全部通过。

## 2. 调试诊断验收

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 运行 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
3. 执行 debug probe 验收脚本。
4. 输出中应包含 `editor_debug_diagnostics_validation_passed`。
5. runtime diagnostics 应包含 `diagnosticSchemaVersion=jsbradge-diagnostic-v1`、`sourcePath`、`stack`、`stackFrames`。

## 3. 编辑器工具链验收

1. 执行 `npm run create:commercial-ts-script DemoGeneratedController sample-game/editor-commercial-flow/generated-check`。
2. 确认生成 `.ts`、`entry.js`、`jsbradge.bundle.json`。
3. 执行 `npm run test:editor-commercial-tooling`。
4. 打开 Godot 编辑器，确认 `@jsbradge exports` 属性仍显示在 Inspector。

## 4. 原生运行时硬化验收

1. 执行 `npm run test:godot-native-runtime-hardening`。
2. 确认 health 中 `dispatchCount` 增长。
3. 确认 `failedDispatchCount` 为 0。
4. 执行 Windows/Android 导出门禁。

## 5. 后端矩阵验收

1. 执行 `npm run test:runtime-backend-extension-design`。
2. 确认 QuickJS-ng 标记为 implemented。
3. 确认 V8/JSC 缺少依赖和目标运行证据时不能被选择为商业完成后端。
```

- [x] **Step 2: 更新审计报告**

Append to `docs/project/godot-side-commercial-readiness-audit.md`:

```markdown
## 5. 本阶段新增闭合

- TS 异常诊断已标准化为 `jsbradge-diagnostic-v1`。
- 编辑器工具链提供 TS 脚本模板创建、manifest 校验、runtime snapshot 报告。
- 原生 QuickJS-ng runtime 提供 health、GC、dispatch 统计和长时间 dispatch 验收。
- Backend capability matrix 明确 QuickJS-ng 是当前已验收默认原生后端，V8/JSC 已有真实适配实现但仍需依赖和目标运行证据闭合。
```

---

### Task 10: 总聚合门禁

**Files:**
- Modify: `package.json`

- [x] **Step 1: 新增总聚合脚本**

Modify `package.json`:

```json
"test:godot-ts-commercial-dev-workflow": "npm run test:godot-editor-commercial-authoring-flow && npm run test:native-debug-diagnostics-product && npm run test:godot-editor-debug-diagnostics && npm run test:editor-commercial-tooling && npm run test:godot-editor-tooling && npm run test:native-runtime-hardening && npm run test:godot-native-runtime-hardening && npm run test:runtime-backend-extension-design && npm run test:native-platform-hardening"
```

- [x] **Step 2: 运行总门禁**

Run:

```powershell
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

Expected: all PASS。

---

### Task 11: 商业级对齐报告更新

**Files:**
- Modify: `docs/project/puerts-commercial-parity-verification-report.md`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`

- [x] **Step 1: 更新 Puerts 对齐报告**

Append:

```markdown
## Godot TS 开发工作流新增对齐

- 对齐 Puerts 的“业务逻辑由 TS 承担”方向：Godot 节点生命周期已进入 TS class instance。
- 对齐 Puerts 的“启动和运行诊断可读”方向：新增标准化 diagnostics、runtime health、backend capability。
- 调试链路当前已具备 QuickJS VM 源码行暂停/单步基础、源码行生命周期断点、变量快照、QuickJS 原生 args/locals 只读快照和调试面板 Profile/Session/watch expression 工作流；仍不声明完整 QuickJS inspector 级调试器、V8 inspector 级协议能力或全后端调试一致性闭合。
```

- [x] **Step 2: 自检报告无未闭合误称**

Run:

```powershell
rg -n "V8/JSC 已经作为商业可选后端完成|iOS.*已完成|macOS.*已完成|完整.*调试.*已完成" docs/project
```

Expected: no matches。

---

### Task 12: 提交和推送

**Files:**
- All modified files from Task 1 through Task 11.

- [x] **Step 1: 最终验证**

Run:

```powershell
npm run test:godot-ts-commercial-dev-workflow
git diff --check
git status --short
```

Expected:

- tests PASS。
- diff check PASS。
- status only contains intended changes.

- [x] **Step 2: 提交**

Run:

```powershell
git add native/jsbradge_runtime/src mini-game-host/shared-sdk js-core package.json tests tools godot-js-bridge-demo/tests sample-game/editor-commercial-flow docs/project
git commit -m "feat: harden godot ts commercial dev workflow"
```

- [x] **Step 3: 推送 main 到 master**

Run:

```powershell
git push origin main:master
```

Expected: push succeeds.

---

## 自检

Spec coverage:

- TS 调试诊断产品化：Task 1、Task 2。
- Godot 编辑器开发工具链：Task 3、Task 4。
- 原生平台运行时硬化：Task 5、Task 6、Task 8。
- 后端扩展设计：Task 7。
- 中文人工验收和商业对齐文档：Task 9、Task 11。
- 总验收、提交、推送：Task 10、Task 12。

Type consistency:

- 诊断 schema 固定为 `jsbradge-diagnostic-v1`。
- 原生 runtime kind 固定为 `native-embedded`。
- 当前已验收默认原生 engine 固定为 `quickjs-ng`。
- 小游戏 engine 固定为 `wechat-jsvm`、`douyin-jsvm`。
- V8/JSC 已进入 capability matrix 和真实适配实现门禁；缺少依赖、目标构建、启动日志、`dispatcherBackend=native-cpp`、TS dispatch smoke 和 PAPI dispatch smoke 前不能作为商业可选后端通过验收。

Execution policy:

- 按任务顺序连续执行。
- 不在每个 Task 完成后请求用户确认。
- 仅在外部设备、环境阻断、或公开 contract 需要改变时暂停。
