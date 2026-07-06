# MethodBind ptrcall 4-8 参数签名族 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 `MethodBind::ptrcall` 通用签名族从 0-3 参数扩展到 0-8 参数，并用真实 Godot 4 参数 API 验证 runtime 命中。

**Architecture:** Full API Registry 仍是唯一 API 来源；analyzer 输出结构化候选和参数上限证据，generator 生成 MethodBind metadata，native runtime 使用固定容量 8 参数 slot 统一分发。Runtime 验收选用 `TextEdit.search(String,int,int,int): Vector2i`，不新增平台特调、业务特调或 PAPI fallback。

**Tech Stack:** Node.js CJS 工具链、Godot 4 GDExtension C++、Godot headless validation、TypeScript generated typed binding、Superpowers TDD。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `docs/superpowers/specs/2026-07-07-methodbind-ptrcall-4-8-args-design.md` | 本阶段设计边界 |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 输出 0-8 参数结构化 MethodBind 候选 |
| `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` | 生成证据，不提交 |
| `tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs` | 静态 RED/GREEN 门禁 |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | ptrcall 固定容量常量和 metadata slot |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` | 固定容量参数解析和 dispatch |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 生成 8 槽位 argument class id metadata |
| `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` | 生成 MethodBind hotspot metadata |
| `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd` | Godot runtime 验证脚本 |
| `tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs` | headless runner |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 最终审计字段 |
| `docs/project/full-commercial-framework-final-audit.md` | 生成审计报告 |
| `docs/project/godotjs-full-commercial-gap-audit.md` | GodotJS 差距描述 |
| `package.json` | 新增并聚合门禁 |

## Task 1: Analyzer 结构化 0-8 参数候选

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Create: `tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.equal(report.methodBindSignatureFamilyMaxArgs, 8, "MethodBind signature family max args must be 8.");
assert.ok(
  Number.isInteger(report.methodBindExtendedArgSignatureFamilyCandidates) &&
    report.methodBindExtendedArgSignatureFamilyCandidates > 0,
  "extended 4-8 arg candidate count must be present.",
);

const candidates = report.methodBindSignatureFamilyCandidates || [];
const textEditSearch = candidates.find((item) => item.member === "TextEdit.search");
assert.ok(textEditSearch, "TextEdit.search must be generated as a 4-arg MethodBind candidate.");
assert.equal(textEditSearch.argumentCount, 4);
assert.deepEqual(textEditSearch.argumentTypes, ["String", "int", "int", "int"]);
assert.equal(textEditSearch.returnType, "Vector2i");
assert.equal(textEditSearch.signatureKey, "method:Vector2i(String,int,int,int)");

assert.ok(
  candidates.some((item) => Number(item.argumentCount) >= 5 && Number(item.argumentCount) <= 8),
  "5-8 arg candidates must be represented in the structured report.",
);

assert.match(registryHeader, /JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*8/);
assert.match(registryHeader, /argument_class_ids\[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\]/);
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr\s+active_args\[3\]/);
assert.doesNotMatch(registryCpp, /\{\s*nullptr,\s*nullptr,\s*nullptr\s*\}/);
assert.match(generatedCpp, /jsb_methodbind_hotspot_TextEdit_search/);
assert.match(generatedCpp, /method:Vector2i\(String,int,int,int\)/);
assert.doesNotMatch(registryCpp, /TextEdit\.search|is_text_edit_search/);

assert.ok(packageJson.scripts?.["test:godot-methodbind-ptrcall-extended-arg-signature-family"]);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-extended-arg-signature-family/,
);

console.log("Godot MethodBind ptrcall extended-arg signature-family regression passed.");
```

- [ ] **Step 2: 运行 RED**

Run:

```powershell
node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs
```

Expected: FAIL，至少因为 `methodBindSignatureFamilyMaxArgs` 不存在且 native 常量仍为 3。

- [ ] **Step 3: 修改 analyzer**

In `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`, add near the MethodBind type sets:

```js
const methodBindPtrcallMaxArgs = 8;
```

Change `isMethodBindSignatureFamilyCandidate()`:

```js
    args.length <= methodBindPtrcallMaxArgs &&
```

When pushing `methodBindSignatureFamilyCandidates`, replace the object with:

```js
      const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
      methodBindSignatureFamilyCandidates.push({
        member,
        kind: "method",
        reason: "methodbind-signature-family",
        signatureKey,
        returnType: method.returnType || "void",
        argumentTypes,
        argumentCount: argumentTypes.length,
      });
```

Add report fields before writing:

```js
const methodBindExtendedArgSignatureFamilyCandidates =
  methodBindSignatureFamilyCandidates.filter((item) => item.argumentCount >= 4 && item.argumentCount <= methodBindPtrcallMaxArgs).length;
```

And include in `report`:

```js
  methodBindSignatureFamilyMaxArgs: methodBindPtrcallMaxArgs,
  methodBindExtendedArgSignatureFamilyCandidates,
```

- [ ] **Step 4: 加脚本**

Modify `package.json` scripts:

```json
{
  "test:godot-methodbind-ptrcall-extended-arg-signature-family": "npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs && node tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs"
}
```

Do not append to aggregate yet; the runtime runner is created in Task 4. For this task, run the static test directly after generation.

- [ ] **Step 5: 生成并确认 RED 进入下一失败**

Run:

```powershell
npm.cmd run generate:godot-typed-fast-path
node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs
```

Expected: FAIL now moves to native constant/generated metadata assertions.

## Task 2: Native 固定容量扩展到 8

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: 修改 header 常量**

Change:

```cpp
static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 3;
```

to:

```cpp
static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 8;
```

Keep:

```cpp
uint32_t argument_class_ids[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS] = {};
```

If the initializer is still `{ 0, 0, 0 }`, replace it with `{}`.

- [ ] **Step 2: 修改 cpp 固定数组初始化**

In `dispatch_signature_family_methodbind_ptrcall()`, replace:

```cpp
GDExtensionConstTypePtr active_args[kMaxMethodBindPtrcallArgs] = { nullptr, nullptr, nullptr };
```

with:

```cpp
GDExtensionConstTypePtr active_args[kMaxMethodBindPtrcallArgs] = {};
```

Do not introduce `std::vector` in this dispatch function.

- [ ] **Step 3: 运行静态 RED/GREEN**

Run:

```powershell
node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs
```

Expected: FAIL now moves to generated `TextEdit.search` metadata or missing runner assertions.

## Task 3: Generator 输出 8 槽位 metadata

**Files:**
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Regenerate: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **Step 1: 扩展 argument class id 固定槽位**

In `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`, update `fixedMethodBindArgumentClassIds()` to pad to 8:

```js
function fixedMethodBindArgumentClassIds(argumentTypes) {
  const values = argumentTypes.map(classIdLiteralForType);
  while (values.length < 8) {
    values.push(0);
  }
  return values.slice(0, 8);
}
```

If the function already exists with `3`, replace only the capacity.

- [ ] **Step 2: 重新生成 ptrcall bindings**

Run:

```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

Expected: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` contains `jsb_methodbind_hotspot_TextEdit_search`.

- [ ] **Step 3: 运行静态门禁**

Run:

```powershell
node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs
```

Expected: FAIL only because runtime runner file/script is not created or aggregate script not wired.

## Task 4: Godot headless runtime 验证

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 创建 Godot 验证脚本**

Create `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd`:

```gdscript
extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _typed_handle_from_ref(object_ref: Dictionary) -> int:
	var typed_value: Dictionary = object_ref.get("value", {})
	return int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))


func _find_hotspot(report: Dictionary, member: String) -> Dictionary:
	var hotspots: Array = report.get("hotspots", [])
	for entry in hotspots:
		if entry is Dictionary and String(entry.get("member", "")) == member:
			return entry
	return {}


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _call(runtime: JsBradgeRuntime, class_id: int, object_handle: int, method_id: int, args: Array = []) -> Dictionary:
	return runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": class_id,
		"typedObjectHandle": object_handle,
		"methodId": method_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var text_edit := TextEdit.new()
	text_edit.text = "alpha\nbeta\ngamma"
	root.add_child(text_edit)
	await process_frame

	var object_ref: Dictionary = runtime.register_external_object("ptrcall_extended_arg_text_edit", text_edit, "TextEdit")
	var text_edit_handle := _typed_handle_from_ref(object_ref)
	if text_edit_handle <= 0:
		_fail("methodbind_ptrcall_extended_arg_missing_handle", object_ref)

	var result := _call(runtime, 100749, text_edit_handle, 210199, ["beta", 0, 0, 0])
	_expect_ok("TextEdit.search", result)
	var value: Variant = result.get("value")
	if !(value is Vector2i) or value != Vector2i(0, 1):
		_fail("TextEdit.search_semantic_mismatch", {"value": value, "result": result})

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "TextEdit.search")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_extended_arg_hotspot_not_hit", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != "method:Vector2i(String,int,int,int)":
		_fail("methodbind_ptrcall_extended_arg_signature_mismatch", hotspot)

	print("methodbind_ptrcall_extended_arg_signature_family_validation_passed methodBindExtendedArgSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
```

The ids above are taken from `js-core/generated/godot.typed.ids.ts`: `TextEdit=100749` and `TextEdit.search=210199`. If the generator changes those ids during implementation, update this script from `js-core/generated/godot.typed.ids.ts` in the same commit.

- [ ] **Step 2: 创建 runner**

Create `tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs`:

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

const godot = candidates.find((candidate) => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd",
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
assert.match(output, /methodbind_ptrcall_extended_arg_signature_family_validation_passed/);
assert.match(output, /methodBindExtendedArgSignatureFamilyExpansion=true/);
assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/);
console.log("Godot MethodBind ptrcall extended-arg signature-family runtime validation passed.");
```

- [ ] **Step 3: 接入 package 脚本和聚合**

In `package.json`, ensure:

```json
{
  "test:godot-methodbind-ptrcall-extended-arg-signature-family": "npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs && node tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs"
}
```

Append `&& npm run test:godot-methodbind-ptrcall-extended-arg-signature-family` to `test:godot-methodbind-ptrcall-dispatch`.

- [ ] **Step 4: 运行本阶段门禁**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-extended-arg-signature-family
```

Expected: PASS，输出包含 `methodbind_ptrcall_extended_arg_signature_family_validation_passed`。

## Task 5: 审计报告和聚合验证

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Regenerate: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `docs/project/api-overview.md`

- [ ] **Step 1: 更新审计生成器**

In `tools/full-commercial-framework-audit/generate-final-audit.cjs`, add report reads:

```js
const methodBindSignatureFamilyMaxArgs = Number(fastPath.methodBindSignatureFamilyMaxArgs || 0);
const methodBindExtendedArgSignatureFamilyCandidates = Number(fastPath.methodBindExtendedArgSignatureFamilyCandidates || 0);
```

Add audit lines in 阶段 4:

```js
`- methodBindSignatureFamilyMaxArgs=${methodBindSignatureFamilyMaxArgs}`,
`- methodBindExtendedArgSignatureFamilyCandidates=${methodBindExtendedArgSignatureFamilyCandidates}`,
`- methodBindExtendedArgSignatureFamilyBoundary=当前 MethodBind::ptrcall 固定容量参数槽已扩展到 8，并通过 TextEdit.search(String,int,int,int): Vector2i 真实 Godot headless 验证；这仍不代表全量 MethodBind ptrcall 完成。`,
```

- [ ] **Step 2: 更新审计测试**

In `tests/full-commercial-framework-final-audit-regression.cjs`, require:

```js
assert.match(audit, /methodBindSignatureFamilyMaxArgs=8/);
assert.match(audit, /methodBindExtendedArgSignatureFamilyCandidates=\d+/);
assert.match(audit, /TextEdit\.search\(String,int,int,int\): Vector2i/);
```

- [ ] **Step 3: 更新中文文档**

Update `docs/project/godotjs-full-commercial-gap-audit.md` and `docs/project/api-overview.md`:

- 把 “ptrcall/direct call 仍按更多 class、builtin class 和复杂 utility 候选推进” 改成 “ptrcall 已扩展到 0-8 参数固定容量签名族；剩余重点是更深层容器泛型、builtin class 方法和无法用固定签名表达的复杂 API”。
- 保留“不声明整体超过 GodotJS/C#”。

- [ ] **Step 4: 运行聚合验证**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-extended-arg-signature-family
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:high-performance-commercial-next
npm.cmd run generate:full-commercial-framework-final-audit
node tests/full-commercial-framework-final-audit-regression.cjs
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: all PASS。

- [ ] **Step 5: 提交并推送**

Run:

```powershell
git add docs/superpowers/specs/2026-07-07-methodbind-ptrcall-4-8-args-design.md docs/superpowers/plans/2026-07-07-methodbind-ptrcall-4-8-args.md tools/godot-typed-fast-path/analyze-typed-fast-path.cjs native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs tests/godot-methodbind-ptrcall-extended-arg-signature-family-regression.cjs tools/full-commercial-framework-audit/generate-final-audit.cjs tests/full-commercial-framework-final-audit-regression.cjs docs/project/full-commercial-framework-final-audit.md docs/project/godotjs-full-commercial-gap-audit.md docs/project/api-overview.md package.json
git commit -m "perf: expand MethodBind ptrcall to eight args"
git push
```

Expected: branch pushed with clean working tree.

---

## Self-Review

- Spec coverage: covers analyzer evidence, fixed-capacity runtime, generated metadata, Godot runtime validation, audit/docs and aggregate gates.
- 占位符扫描：未发现占位符；每个代码变更步骤都包含具体代码或精确替换说明。
- Type consistency: uses `TextEdit.search(String,int,int,int): Vector2i` consistently across analyzer, generated metadata, runtime validation and audit.
