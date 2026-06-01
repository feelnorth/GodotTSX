# Godot TS/JS 原生脚本挂载 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `.ts` / `.js` 能作为 Godot 原生 `Script` 资源挂到节点 `script` 槽位，并继续复用现有内嵌 JS 引擎与小游戏宿主 JS VM 双运行时。

**Architecture:** 在 GDExtension 中新增 `JsBradgeScriptLanguage`、`JsBradgeScript`、`JsBradgeScriptInstance` 和 `.ts/.js` 资源加载器，通过 `Engine::register_script_language` / `ResourceLoader` 注册。脚本实例只负责把 Godot 生命周期转成现有 `JsBradgeRuntime.dispatch_behaviour_event`，不新增第二套业务运行时；小游戏导出通过共享的脚本槽位资源收集器把同一份 TS/JS bundle 打进微信/抖音包。

**Tech Stack:** Godot 4.6 GDExtension C++、godot-cpp、QuickJS-ng、GDScript headless validation、Node.js package validators、Superpowers TDD/review workflow。

---

## Scope Check

本计划只实现 spec 中的 Level 2 原生脚本挂载体验，保持 iOS macOS runner 验收为独立平台验收项。本计划不实现完整 TypeScript 类型检查、语言服务器、断点调试和 Inspector TS 导出属性映射。

权威上下文：

- Spec：`docs/superpowers/specs/2026-06-01-godot-ts-script-language-design.md`
- Godot extension API fixture：`godot-js-bridge-demo/extension_api.json`
- Godot `Script` 文档：https://docs.godotengine.org/en/4.6/classes/class_script.html
- Godot `ResourceFormatLoader` 文档：https://docs.godotengine.org/en/4.6/engine_details/engine_api/custom_resource_format_loaders.html
- Godot `ScriptLanguageExtension` 文档：https://docs.godotengine.org/en/4.4/classes/class_scriptlanguageextension.html

## File Structure

- `native/jsbradge_runtime/src/jsbradge_script_metadata.h/.cpp`
  解析 `// @jsbradge ...` 注释元数据，C++ 原生运行时使用。
- `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`
  Node 侧同规则解析器，供 package 工具和回归测试使用。
- `native/jsbradge_runtime/src/jsbradge_script_language.h/.cpp`
  Godot `ScriptLanguageExtension` 实现，注册语言、扩展名、模板、基础校验和脚本创建。
- `native/jsbradge_runtime/src/jsbradge_script.h/.cpp`
  Godot `ScriptExtension` 实现，保存源代码、路径、元数据，创建脚本实例。
- `native/jsbradge_runtime/src/jsbradge_script_instance.h/.cpp`
  GDExtension script instance glue，转发 `_ready`、`_process`、`_physics_process`、`_input`、`_exit_tree`。
- `native/jsbradge_runtime/src/jsbradge_script_resource_loader.h/.cpp`
  `.ts/.js` 到 `JsBradgeScript` 的 ResourceFormatLoader。
- `native/jsbradge_runtime/src/register_types.cpp`
  在 `MODULE_INITIALIZATION_LEVEL_SCENE` 注册 `JsBradgeRuntime`、ScriptLanguage 单例和 ResourceFormatLoader。
- `native/jsbradge_runtime/src/jsbradge_runtime.h/.cpp`
  增加 dispatch history、instance count、debug snapshot，供 headless 验收证明生命周期真实触发。
- `godot-js-bridge-demo/scripts/ts/JSNativeScriptDemo.ts`
  原生脚本槽位 fixture。
- `godot-js-bridge-demo/scenes/native_script_slot/native_ts_script_slot_demo.tscn`
  直接在节点 `script` 槽位引用 `.ts` 的验收场景，不包含 `JsScriptComponent`。
- `godot-js-bridge-demo/tests/headless_native_ts_script_slot_validation.gd`
  Godot headless 验收脚本。
- `tests/native-script-language-scaffold-regression.cjs`
  静态门禁：Godot API、原生类、注册方式和禁止组件伪实现。
- `tests/jsbradge-script-metadata-regression.cjs`
  Node 解析器行为门禁。
- `tests/run-godot-native-ts-script-slot-validation.cjs`
  Godot headless runner。
- `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`
  从 `.tscn` / `.scn` 可读文本场景中收集原生脚本槽位 TS/JS 资源与 manifest。
- `tests/collect-godot-script-slot-resources-regression.cjs`
  脚本槽位资源收集门禁。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  将原生脚本槽位资源纳入微信包 TS/JS resources。
- `tools/package-douyin-minigame/package-douyin-minigame.cjs`
  将原生脚本槽位资源纳入抖音包 TS/JS resources。
- `tests/validate-wechat-minigame-package.cjs`
  微信包断言原生脚本资源存在且没有 native embedded artifact。
- `tests/validate-douyin-minigame-package.cjs`
  抖音包断言原生脚本资源存在且没有 native embedded artifact。
- `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  增加 Godot 原生 TS/JS 脚本挂载行。
- `docs/project/mini-game-platform-commercial-matrix.md`
  由生成器更新。
- `tests/mini-game-platform-commercial-matrix-regression.cjs`
  增加矩阵断言。
- `package.json`
  新增测试脚本。

## Task 1: ScriptLanguage API Feasibility Gate

**Files:**

- Create: `tests/native-script-language-scaffold-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the API feasibility regression**

Create `tests/native-script-language-scaffold-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const extensionApi = JSON.parse(fs.readFileSync(path.join(root, "godot-js-bridge-demo", "extension_api.json"), "utf8"));

function classByName(name) {
  return extensionApi.classes.find(cls => cls.name === name);
}

function methodNames(name) {
  const cls = classByName(name);
  assert.ok(cls, `Godot extension_api.json must expose ${name}.`);
  return new Set((cls.methods || []).map(method => method.name));
}

for (const [className, requiredMethods] of Object.entries({
  ScriptLanguageExtension: ["_get_name", "_get_extension", "_get_recognized_extensions", "_create_script", "_validate"],
  ScriptExtension: ["_can_instantiate", "_instance_create", "_get_source_code", "_set_source_code", "_get_language"],
  ResourceFormatLoader: ["_get_recognized_extensions", "_handles_type", "_get_resource_type", "_load"],
})) {
  const methods = methodNames(className);
  for (const method of requiredMethods) {
    assert.ok(methods.has(method), `${className} must expose ${method}.`);
  }
}

console.log("Native TS/JS ScriptLanguage API feasibility regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:native-script-language-scaffold": "node tests/native-script-language-scaffold-regression.cjs"
```

Run:

```powershell
npm run test:native-script-language-scaffold
```

Expected: PASS because the local Godot 4.6 extension API fixture exposes the exact native extension classes needed by this plan.

- [ ] **Step 3: Commit**

```powershell
git add package.json tests/native-script-language-scaffold-regression.cjs
git commit -m "test: add native ts script language scaffold gate"
```

## Task 2: Shared TS/JS Script Metadata Parser

**Files:**

- Create: `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`
- Create: `tests/jsbradge-script-metadata-regression.cjs`
- Create: `native/jsbradge_runtime/src/jsbradge_script_metadata.h`
- Create: `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp`
- Modify: `package.json`

- [ ] **Step 1: Write the failing metadata parser regression**

Create `tests/jsbradge-script-metadata-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { parseJsBradgeScriptMetadata } = require(path.join(root, "tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs"));

const source = [
  "// @jsbradge class JSNativeScriptDemo",
  "// @jsbradge manifest res://../sample-game/puerts-basketball/jsbradge.bundle.json",
  "// @jsbradge runtime ../../JsBradgeRuntime",
  "// @jsbradge autoProcess false",
  "export function start() {}",
].join("\n");

assert.deepEqual(parseJsBradgeScriptMetadata(source), {
  className: "JSNativeScriptDemo",
  bundleManifestPath: "res://../sample-game/puerts-basketball/jsbradge.bundle.json",
  runtimePath: "../../JsBradgeRuntime",
  autoProcess: false,
});

assert.deepEqual(parseJsBradgeScriptMetadata("// @jsbradge class Player\n"), {
  className: "Player",
  bundleManifestPath: "",
  runtimePath: "",
  autoProcess: true,
});

assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge manifest res://game.json"), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge class"), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge autoProcess maybe\n// @jsbradge class Demo"), /jsbradge_auto_process_invalid/);

const nativeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.h"), "utf8");
const nativeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.cpp"), "utf8");
assert.match(nativeHeader, /struct JsBradgeScriptMetadata/);
assert.match(nativeHeader, /class_name/);
assert.match(nativeHeader, /bundle_manifest_path/);
assert.match(nativeHeader, /runtime_path/);
assert.match(nativeHeader, /auto_process/);
assert.match(nativeSource, /@jsbradge/);
assert.match(nativeSource, /jsbradge_class_missing/);
assert.match(nativeSource, /jsbradge_auto_process_invalid/);

console.log("JsBradge script metadata regression passed.");
```

- [ ] **Step 2: Add npm script**

Modify `package.json`:

```json
"test:jsbradge-script-metadata": "node tests/jsbradge-script-metadata-regression.cjs"
```

Run:

```powershell
npm run test:jsbradge-script-metadata
```

Expected: FAIL because the parser does not exist.

- [ ] **Step 3: Implement Node parser**

Create `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`:

```js
"use strict";

function parseJsBradgeScriptMetadata(source) {
  const result = {
    className: "",
    bundleManifestPath: "",
    runtimePath: "",
    autoProcess: true,
  };

  for (const line of String(source).split(/\r?\n/)) {
    const match = line.match(/^\s*\/\/\s*@jsbradge\s+(\w+)(?:\s+(.+?))?\s*$/);
    if (!match) continue;
    const key = match[1];
    const value = (match[2] || "").trim();
    if (key === "class") {
      result.className = value;
    } else if (key === "manifest") {
      result.bundleManifestPath = value;
    } else if (key === "runtime") {
      result.runtimePath = value;
    } else if (key === "autoProcess") {
      if (value !== "true" && value !== "false") throw new Error("jsbradge_auto_process_invalid");
      result.autoProcess = value === "true";
    }
  }

  if (!result.className) {
    throw new Error("jsbradge_class_missing");
  }
  return result;
}

module.exports = { parseJsBradgeScriptMetadata };
```

- [ ] **Step 4: Implement native parser**

Create `native/jsbradge_runtime/src/jsbradge_script_metadata.h`:

```cpp
#pragma once

#include <godot_cpp/variant/string.hpp>

namespace godot {

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  String error;
};

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source_code);

} // namespace godot
```

Create `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp` with a line-based parser:

```cpp
#include "jsbradge_script_metadata.h"

#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

static String trim_jsbradge_value(const String &value) {
  return value.strip_edges();
}

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source_code) {
  JsBradgeScriptMetadata metadata;
  PackedStringArray lines = source_code.split("\n");
  for (int i = 0; i < lines.size(); i++) {
    String line = String(lines[i]).strip_edges();
    if (!line.begins_with("//")) {
      continue;
    }
    line = line.substr(2).strip_edges();
    if (!line.begins_with("@jsbradge")) {
      continue;
    }
    String directive = line.substr(String("@jsbradge").length()).strip_edges();
    int space = directive.find(" ");
    String key = space >= 0 ? directive.substr(0, space).strip_edges() : directive;
    String value = space >= 0 ? trim_jsbradge_value(directive.substr(space + 1)) : "";
    if (key == "class") {
      metadata.class_name = value;
    } else if (key == "manifest") {
      metadata.bundle_manifest_path = value;
    } else if (key == "runtime") {
      metadata.runtime_path = value;
    } else if (key == "autoProcess") {
      if (value == "true") {
        metadata.auto_process = true;
      } else if (value == "false") {
        metadata.auto_process = false;
      } else {
        metadata.error = "jsbradge_auto_process_invalid";
        return metadata;
      }
    }
  }
  if (metadata.class_name.is_empty()) {
    metadata.error = "jsbradge_class_missing";
  }
  return metadata;
}

} // namespace godot
```

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:jsbradge-script-metadata
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add package.json tools/jsbradge-script-metadata tests/jsbradge-script-metadata-regression.cjs native/jsbradge_runtime/src/jsbradge_script_metadata.*
git commit -m "feat: add jsbradge script metadata parser"
```

## Task 3: Native ScriptLanguage, Script Resource, and Resource Loader

**Files:**

- Create: `native/jsbradge_runtime/src/jsbradge_script_language.h/.cpp`
- Create: `native/jsbradge_runtime/src/jsbradge_script.h/.cpp`
- Create: `native/jsbradge_runtime/src/jsbradge_script_resource_loader.h/.cpp`
- Modify: `native/jsbradge_runtime/src/register_types.cpp`
- Modify: `tests/native-script-language-scaffold-regression.cjs`

- [ ] **Step 1: Extend the static regression for native files and registration**

Append the following block to `tests/native-script-language-scaffold-regression.cjs` after the extension API method assertions:

```js
const expectedFiles = [
  "native/jsbradge_runtime/src/jsbradge_script_metadata.h",
  "native/jsbradge_runtime/src/jsbradge_script_metadata.cpp",
  "native/jsbradge_runtime/src/jsbradge_script_language.h",
  "native/jsbradge_runtime/src/jsbradge_script_language.cpp",
  "native/jsbradge_runtime/src/jsbradge_script.h",
  "native/jsbradge_runtime/src/jsbradge_script.cpp",
  "native/jsbradge_runtime/src/jsbradge_script_resource_loader.h",
  "native/jsbradge_runtime/src/jsbradge_script_resource_loader.cpp",
];

for (const relativePath of expectedFiles) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} is required.`);
}

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/register_types.cpp"), "utf8");
assert.match(registerTypes, /JsBradgeScriptLanguage::get_or_create_singleton/);
assert.match(registerTypes, /JsBradgeScriptLanguage::delete_singleton/);
assert.match(registerTypes, /ResourceLoader::get_singleton\(\)->add_resource_format_loader/);
assert.match(registerTypes, /MODULE_INITIALIZATION_LEVEL_SCENE/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeRuntime>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScript>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScriptLanguage>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScriptResourceLoader>/);
assert.doesNotMatch(registerTypes, /JsScriptComponent/);

const scriptLanguage = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_language.cpp"), "utf8");
assert.match(scriptLanguage, /Engine::get_singleton\(\)->register_script_language/);
assert.match(scriptLanguage, /Engine::get_singleton\(\)->unregister_script_language/);
assert.match(scriptLanguage, /String JsBradgeScriptLanguage::_get_name/);
assert.match(scriptLanguage, /return "JsBradgeTS"/);
assert.match(scriptLanguage, /String JsBradgeScriptLanguage::_get_extension/);
assert.match(scriptLanguage, /return "ts"/);
assert.match(scriptLanguage, /JsBradgeScript/);
assert.match(scriptLanguage, /extensions\.push_back\("ts"\)/);
assert.match(scriptLanguage, /extensions\.push_back\("js"\)/);

const scriptResource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script.cpp"), "utf8");
assert.match(scriptResource, /StringName JsBradgeScript::_get_instance_base_type/);
assert.match(scriptResource, /return "Node"/);
assert.match(scriptResource, /parse_jsbradge_script_metadata/);
assert.match(scriptResource, /_instance_create/);
assert.doesNotMatch(scriptResource, /JsScriptComponent/);

const loader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_resource_loader.cpp"), "utf8");
assert.match(loader, /_get_recognized_extensions/);
assert.match(loader, /FileAccess::open/);
assert.match(loader, /Ref<JsBradgeScript>/);
assert.match(loader, /set_source_path/);
```

Run:

```powershell
npm run test:native-script-language-scaffold
```

Expected: FAIL until C++ classes are implemented.

- [ ] **Step 2: Implement `JsBradgeScriptLanguage`**

Create `native/jsbradge_runtime/src/jsbradge_script_language.h`:

```cpp
#pragma once

#include <godot_cpp/classes/script_language_extension.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeScriptLanguage : public ScriptLanguageExtension {
  GDCLASS(JsBradgeScriptLanguage, ScriptLanguageExtension)

public:
  String _get_name() const override;
  String _get_type() const override;
  String _get_extension() const override;
  PackedStringArray _get_recognized_extensions() const override;
  Object *_create_script() const override;
  Dictionary _validate(const String &script, const String &path, bool validate_functions, bool validate_errors,
      bool validate_warnings, bool validate_safe_lines) const override;

  static JsBradgeScriptLanguage *get_singleton();
  static JsBradgeScriptLanguage *get_or_create_singleton();
  static void delete_singleton();

protected:
  static void _bind_methods();

private:
  static JsBradgeScriptLanguage *singleton;
};

} // namespace godot
```

Create `native/jsbradge_runtime/src/jsbradge_script_language.cpp`:

```cpp
#include "jsbradge_script_language.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptLanguage::_bind_methods() {}

String JsBradgeScriptLanguage::_get_name() const { return "JsBradgeTS"; }
String JsBradgeScriptLanguage::_get_type() const { return "JsBradgeScript"; }
String JsBradgeScriptLanguage::_get_extension() const { return "ts"; }

PackedStringArray JsBradgeScriptLanguage::_get_recognized_extensions() const {
  PackedStringArray extensions;
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

Object *JsBradgeScriptLanguage::_create_script() const {
  return memnew(JsBradgeScript);
}

Dictionary JsBradgeScriptLanguage::_validate(const String &script, const String &path, bool, bool, bool, bool) const {
  Dictionary result;
  result["valid"] = script.contains("@jsbradge class");
  result["path"] = path;
  if (!bool(result["valid"])) {
    PackedStringArray errors;
    errors.push_back("jsbradge_class_missing");
    result["errors"] = errors;
  }
  return result;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_singleton() {
  return singleton;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_or_create_singleton() {
  if (singleton == nullptr) {
    singleton = memnew(JsBradgeScriptLanguage);
    Engine::get_singleton()->register_script_language(singleton);
  }
  return singleton;
}

void JsBradgeScriptLanguage::delete_singleton() {
  if (singleton != nullptr) {
    Engine::get_singleton()->unregister_script_language(singleton);
    memdelete(singleton);
    singleton = nullptr;
  }
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::singleton = nullptr;

} // namespace godot
```

- [ ] **Step 3: Implement `JsBradgeScript`**

Create `native/jsbradge_runtime/src/jsbradge_script.h`:

```cpp
#pragma once

#include "jsbradge_script_metadata.h"

#include <godot_cpp/classes/script_extension.hpp>
#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeScript : public ScriptExtension {
  GDCLASS(JsBradgeScript, ScriptExtension)

public:
  bool _can_instantiate() const override;
  StringName _get_instance_base_type() const override;
  void *_instance_create(Object *for_object) const override;
  bool _has_source_code() const override;
  String _get_source_code() const override;
  void _set_source_code(const String &code) override;
  Error _reload(bool keep_state) override;
  ScriptLanguage *_get_language() const override;
  bool _is_valid() const override;

  void set_source_path(const String &path);
  String get_source_path() const;
  JsBradgeScriptMetadata get_metadata() const;

protected:
  static void _bind_methods();

private:
  String source_path;
  String source_code;
  JsBradgeScriptMetadata metadata;
};

} // namespace godot
```

Create `native/jsbradge_runtime/src/jsbradge_script.cpp`:

```cpp
#include "jsbradge_script.h"

#include "jsbradge_script_language.h"

#include <godot_cpp/core/class_db.hpp>

namespace godot {

void JsBradgeScript::_bind_methods() {
  ClassDB::bind_method(D_METHOD("set_source_path", "path"), &JsBradgeScript::set_source_path);
  ClassDB::bind_method(D_METHOD("get_source_path"), &JsBradgeScript::get_source_path);
}

bool JsBradgeScript::_can_instantiate() const { return metadata.error.is_empty(); }
StringName JsBradgeScript::_get_instance_base_type() const { return "Node"; }
bool JsBradgeScript::_has_source_code() const { return true; }
String JsBradgeScript::_get_source_code() const { return source_code; }
void JsBradgeScript::_set_source_code(const String &code) {
  source_code = code;
  metadata = parse_jsbradge_script_metadata(source_code);
}
Error JsBradgeScript::_reload(bool) {
  metadata = parse_jsbradge_script_metadata(source_code);
  return metadata.error.is_empty() ? OK : ERR_PARSE_ERROR;
}
ScriptLanguage *JsBradgeScript::_get_language() const {
  return JsBradgeScriptLanguage::get_singleton();
}
bool JsBradgeScript::_is_valid() const { return metadata.error.is_empty(); }
void JsBradgeScript::set_source_path(const String &path) { source_path = path; }
String JsBradgeScript::get_source_path() const { return source_path; }
JsBradgeScriptMetadata JsBradgeScript::get_metadata() const { return metadata; }

void *JsBradgeScript::_instance_create(Object *for_object) const {
  return nullptr;
}

} // namespace godot
```

- [ ] **Step 4: Implement resource loader**

Create `native/jsbradge_runtime/src/jsbradge_script_resource_loader.h/.cpp`:

```cpp
#pragma once

#include <godot_cpp/classes/resource_format_loader.hpp>

namespace godot {

class JsBradgeScriptResourceLoader : public ResourceFormatLoader {
  GDCLASS(JsBradgeScriptResourceLoader, ResourceFormatLoader)

public:
  PackedStringArray _get_recognized_extensions() const override;
  bool _handles_type(const StringName &type) const override;
  String _get_resource_type(const String &path) const override;
  Variant _load(const String &path, const String &original_path, bool use_sub_threads, int32_t cache_mode) const override;

protected:
  static void _bind_methods();
};

} // namespace godot
```

```cpp
#include "jsbradge_script_resource_loader.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptResourceLoader::_bind_methods() {}

PackedStringArray JsBradgeScriptResourceLoader::_get_recognized_extensions() const {
  PackedStringArray extensions;
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

bool JsBradgeScriptResourceLoader::_handles_type(const StringName &type) const {
  return type == StringName("Script") || type == StringName("JsBradgeScript");
}

String JsBradgeScriptResourceLoader::_get_resource_type(const String &path) const {
  if (path.ends_with(".ts") || path.ends_with(".js")) {
    return "Script";
  }
  return "";
}

Variant JsBradgeScriptResourceLoader::_load(const String &path, const String &, bool, int32_t) const {
  Ref<FileAccess> file = FileAccess::open(path, FileAccess::READ);
  if (file.is_null()) {
    return Variant();
  }
  Ref<JsBradgeScript> script;
  script.instantiate();
  script->set_source_path(path);
  script->_set_source_code(file->get_as_text());
  script->_reload(false);
  return script;
}

} // namespace godot
```

- [ ] **Step 5: Register script language and loader**

Modify `native/jsbradge_runtime/src/register_types.cpp`:

```cpp
#include "register_types.h"

#include "jsbradge_runtime.h"
#include "jsbradge_script.h"
#include "jsbradge_script_language.h"
#include "jsbradge_script_resource_loader.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>

using namespace godot;

static Ref<JsBradgeScriptResourceLoader> jsbradge_script_resource_loader;

void initialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }

  ClassDB::register_class<JsBradgeRuntime>();
  ClassDB::register_class<JsBradgeScript>();
  ClassDB::register_class<JsBradgeScriptLanguage>();
  ClassDB::register_class<JsBradgeScriptResourceLoader>();

  JsBradgeScriptLanguage::get_or_create_singleton();
  jsbradge_script_resource_loader.instantiate();
  ResourceLoader::get_singleton()->add_resource_format_loader(jsbradge_script_resource_loader);
}

void uninitialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }

  if (jsbradge_script_resource_loader.is_valid()) {
    ResourceLoader::get_singleton()->remove_resource_format_loader(jsbradge_script_resource_loader);
    jsbradge_script_resource_loader.unref();
  }
  JsBradgeScriptLanguage::delete_singleton();
}

extern "C" {
GDExtensionBool GDE_EXPORT jsbradge_runtime_library_init(
    GDExtensionInterfaceGetProcAddress get_proc_address,
    const GDExtensionClassLibraryPtr library,
    GDExtensionInitialization *initialization) {
  GDExtensionBinding::InitObject init_obj(get_proc_address, library, initialization);
  init_obj.register_initializer(initialize_jsbradge_runtime_module);
  init_obj.register_terminator(uninitialize_jsbradge_runtime_module);
  init_obj.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
  return init_obj.init();
}
}
```

- [ ] **Step 6: Build Windows extension**

Run:

```powershell
if (Test-Path native/jsbradge_runtime/godot-cpp/SConstruct) {
  python -m SCons -C native/jsbradge_runtime target=template_release platform=windows
} elseif ($env:GODOT_CPP_DIR) {
  python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=$env:GODOT_CPP_DIR
} else {
  npm run test:native-script-language-scaffold
}
```

Expected:

- With godot-cpp available: build succeeds and refreshes `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll`.
- Without godot-cpp available: static gate passes but binary gate remains pending; do not claim runtime success.

- [ ] **Step 7: Verify static gate**

Run:

```powershell
npm run test:native-script-language-scaffold
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add native/jsbradge_runtime/src tests/native-script-language-scaffold-regression.cjs godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll
git commit -m "feat: register godot ts script language"
```

If the DLL was not rebuilt because godot-cpp is unavailable, omit the DLL from `git add` and mention the missing binary build in the task report.

## Task 4: Script Instance Lifecycle and Godot Headless Acceptance

**Files:**

- Create: `native/jsbradge_runtime/src/jsbradge_script_instance.h/.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h/.cpp`
- Create: `godot-js-bridge-demo/scripts/ts/JSNativeScriptDemo.ts`
- Create: `godot-js-bridge-demo/scenes/native_script_slot/native_ts_script_slot_demo.tscn`
- Create: `godot-js-bridge-demo/tests/headless_native_ts_script_slot_validation.gd`
- Create: `tests/run-godot-native-ts-script-slot-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing Godot headless validation**

Create `godot-js-bridge-demo/tests/headless_native_ts_script_slot_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene := load("res://scenes/native_script_slot/native_ts_script_slot_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime := scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("native_script_slot_runtime_missing")
		quit(1)
		return

	var scripted_node := scene.get_node_or_null("ScriptedNode")
	if scripted_node == null:
		printerr("native_script_slot_node_missing")
		quit(1)
		return

	if scripted_node.get_node_or_null("JsScriptComponent") != null:
		printerr("native_script_slot_must_not_use_js_script_component")
		quit(1)
		return

	var script = scripted_node.get_script()
	if script == null:
		printerr("native_script_slot_script_missing")
		quit(1)
		return

	var source_path := ""
	if script.has_method("get_source_path"):
		source_path = String(script.get_source_path())
	if not source_path.ends_with("JSNativeScriptDemo.ts"):
		printerr("native_script_slot_source_path_invalid:%s" % source_path)
		quit(1)
		return

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("native_script_slot_backend_invalid")
		quit(1)
		return

	var events: Array = snapshot.get("recentEvents", [])
	var saw_start := false
	var saw_update := false
	for event in events:
		if String(event.get("type", "")) == "godot.behaviour.start":
			saw_start = true
		if String(event.get("type", "")) == "godot.behaviour.update":
			saw_update = true
	if not saw_start:
		printerr("native_script_slot_start_missing")
		quit(1)
		return
	if not saw_update:
		printerr("native_script_slot_update_missing")
		quit(1)
		return

	print("native_ts_script_slot_validation_passed")
	quit(0)
```

Create `tests/run-godot-native-ts-script-slot-validation.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const godot = process.env.GODOT_BIN || "godot";

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_native_ts_script_slot_validation.gd",
], {
  cwd: root,
  encoding: "utf8",
  timeout: 120000,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);
assert.match(result.stdout + result.stderr, /native_ts_script_slot_validation_passed/);
console.log("Godot native TS script slot validation passed.");
```

Modify `package.json`:

```json
"test:godot-native-ts-script-slot": "node tests/run-godot-native-ts-script-slot-validation.cjs"
```

Run:

```powershell
npm run test:godot-native-ts-script-slot
```

Expected: FAIL because the scene and ScriptLanguage runtime are not implemented.

- [ ] **Step 2: Add TS fixture and scene**

Create `godot-js-bridge-demo/scripts/ts/JSNativeScriptDemo.ts`:

```ts
// @jsbradge class JSNativeScriptDemo
// @jsbradge manifest res://../sample-game/puerts-basketball/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge autoProcess true

export class JSNativeScriptDemo {
  start(): void {}
  update(_delta: number): void {}
}
```

Create `godot-js-bridge-demo/scenes/native_script_slot/native_ts_script_slot_demo.tscn`:

```ini
[gd_scene load_steps=2 format=3 uid="uid://native_ts_script_slot_demo"]

[ext_resource type="Script" path="res://scripts/ts/JSNativeScriptDemo.ts" id="1_native_ts"]

[node name="NativeTsScriptSlotDemo" type="Node3D"]

[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="."]

[node name="ScriptedNode" type="Node3D" parent="."]
script = ExtResource("1_native_ts")
```

Run:

```powershell
npm run test:godot-native-ts-script-slot
```

Expected: FAIL until native script instance dispatches lifecycle events.

- [ ] **Step 3: Extend `JsBradgeRuntime` debug snapshot**

Modify `native/jsbradge_runtime/src/jsbradge_runtime.h`:

```cpp
#include <godot_cpp/variant/array.hpp>

private:
  int instance_count = 0;
  Array recent_events;

public:
  void register_script_instance();
  void unregister_script_instance();
```

Modify `native/jsbradge_runtime/src/jsbradge_runtime.cpp`:

```cpp
void JsBradgeRuntime::_bind_methods() {
  ClassDB::bind_method(D_METHOD("register_script_instance"), &JsBradgeRuntime::register_script_instance);
  ClassDB::bind_method(D_METHOD("unregister_script_instance"), &JsBradgeRuntime::unregister_script_instance);
}

void JsBradgeRuntime::register_script_instance() {
  instance_count += 1;
}

void JsBradgeRuntime::unregister_script_instance() {
  if (instance_count > 0) {
    instance_count -= 1;
  }
}

Dictionary JsBradgeRuntime::dispatch_behaviour_event(const Dictionary &event) {
  recent_events.push_back(event);
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }
  Dictionary result;
  result["status"] = "native_runtime_scaffold";
  if (event.has("payload")) {
    Dictionary payload = event["payload"];
    if (payload.has("handle")) {
      result["handle"] = payload["handle"];
    }
  }
  return result;
}

Dictionary JsBradgeRuntime::get_runtime_snapshot() const {
  Dictionary snapshot;
  snapshot["instanceCount"] = instance_count;
  snapshot["recentEvents"] = recent_events.duplicate(true);
  return snapshot;
}
```

Keep the existing backend fields when editing `get_runtime_snapshot`.

- [ ] **Step 4: Implement script instance lifecycle**

Create `native/jsbradge_runtime/src/jsbradge_script_instance.h`:

```cpp
#pragma once

#include "jsbradge_script.h"
#include "jsbradge_script_metadata.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class JsBradgeScriptInstance {
public:
  static void *create(Object *owner, JsBradgeScript *script);

private:
  JsBradgeScriptInstance(Object *owner, JsBradgeScript *script);
  ~JsBradgeScriptInstance();

  static GDExtensionBool set_func(GDExtensionScriptInstanceDataPtr instance, GDExtensionConstStringNamePtr name,
      GDExtensionConstVariantPtr value);
  static GDExtensionBool get_func(GDExtensionScriptInstanceDataPtr instance, GDExtensionConstStringNamePtr name,
      GDExtensionVariantPtr ret);
  static const GDExtensionPropertyInfo *get_property_list_func(GDExtensionScriptInstanceDataPtr instance,
      uint32_t *count);
  static void free_property_list_func(GDExtensionScriptInstanceDataPtr instance, const GDExtensionPropertyInfo *list,
      uint32_t count);
  static GDExtensionBool property_can_revert_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionConstStringNamePtr name);
  static GDExtensionBool property_get_revert_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionConstStringNamePtr name, GDExtensionVariantPtr ret);
  static GDExtensionObjectPtr get_owner_func(GDExtensionScriptInstanceDataPtr instance);
  static void get_property_state_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionScriptInstancePropertyStateAdd add_func, void *userdata);
  static const GDExtensionMethodInfo *get_method_list_func(GDExtensionScriptInstanceDataPtr instance,
      uint32_t *count);
  static void free_method_list_func(GDExtensionScriptInstanceDataPtr instance, const GDExtensionMethodInfo *list,
      uint32_t count);
  static GDExtensionVariantType get_property_type_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionConstStringNamePtr name, GDExtensionBool *valid);
  static GDExtensionBool validate_property_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionPropertyInfo *property);
  static GDExtensionBool has_method_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionConstStringNamePtr name);
  static GDExtensionInt get_method_argument_count_func(GDExtensionScriptInstanceDataPtr instance,
      GDExtensionConstStringNamePtr name, GDExtensionBool *valid);
  static void call_func(GDExtensionScriptInstanceDataPtr instance, GDExtensionConstStringNamePtr method,
      const GDExtensionConstVariantPtr *args, GDExtensionInt argument_count, GDExtensionVariantPtr ret,
      GDExtensionCallError *error);
  static void notification_func(GDExtensionScriptInstanceDataPtr instance, int32_t what, GDExtensionBool reversed);
  static void to_string_func(GDExtensionScriptInstanceDataPtr instance, GDExtensionBool *valid,
      GDExtensionStringPtr out);
  static void refcount_incremented_func(GDExtensionScriptInstanceDataPtr instance);
  static GDExtensionBool refcount_decremented_func(GDExtensionScriptInstanceDataPtr instance);
  static GDExtensionObjectPtr get_script_func(GDExtensionScriptInstanceDataPtr instance);
  static GDExtensionBool is_placeholder_func(GDExtensionScriptInstanceDataPtr instance);
  static GDExtensionScriptLanguagePtr get_language_func(GDExtensionScriptInstanceDataPtr instance);
  static void free_func(GDExtensionScriptInstanceDataPtr instance);

  void dispatch(const String &type, const Dictionary &payload);
  Node *resolve_runtime_node() const;
  static JsBradgeScriptInstance *from(GDExtensionScriptInstanceDataPtr instance);

  Object *owner = nullptr;
  JsBradgeScript *script = nullptr;
  JsBradgeScriptMetadata metadata;
  bool registered = false;
};

} // namespace godot
```

Create `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`:

```cpp
#include "jsbradge_script_instance.h"

#include "jsbradge_runtime.h"

#include <godot_cpp/classes/node_path.hpp>
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

namespace godot {

namespace {
GDExtensionScriptInstanceInfo3 make_script_instance_info() {
  GDExtensionScriptInstanceInfo3 info = {};
  info.set_func = &JsBradgeScriptInstance::set_func;
  info.get_func = &JsBradgeScriptInstance::get_func;
  info.get_property_list_func = &JsBradgeScriptInstance::get_property_list_func;
  info.free_property_list_func = &JsBradgeScriptInstance::free_property_list_func;
  info.property_can_revert_func = &JsBradgeScriptInstance::property_can_revert_func;
  info.property_get_revert_func = &JsBradgeScriptInstance::property_get_revert_func;
  info.get_owner_func = &JsBradgeScriptInstance::get_owner_func;
  info.get_property_state_func = &JsBradgeScriptInstance::get_property_state_func;
  info.get_method_list_func = &JsBradgeScriptInstance::get_method_list_func;
  info.free_method_list_func = &JsBradgeScriptInstance::free_method_list_func;
  info.get_property_type_func = &JsBradgeScriptInstance::get_property_type_func;
  info.validate_property_func = &JsBradgeScriptInstance::validate_property_func;
  info.has_method_func = &JsBradgeScriptInstance::has_method_func;
  info.get_method_argument_count_func = &JsBradgeScriptInstance::get_method_argument_count_func;
  info.call_func = &JsBradgeScriptInstance::call_func;
  info.notification_func = &JsBradgeScriptInstance::notification_func;
  info.to_string_func = &JsBradgeScriptInstance::to_string_func;
  info.refcount_incremented_func = &JsBradgeScriptInstance::refcount_incremented_func;
  info.refcount_decremented_func = &JsBradgeScriptInstance::refcount_decremented_func;
  info.get_script_func = &JsBradgeScriptInstance::get_script_func;
  info.is_placeholder_func = &JsBradgeScriptInstance::is_placeholder_func;
  info.set_fallback_func = &JsBradgeScriptInstance::set_func;
  info.get_fallback_func = &JsBradgeScriptInstance::get_func;
  info.get_language_func = &JsBradgeScriptInstance::get_language_func;
  info.free_func = &JsBradgeScriptInstance::free_func;
  return info;
}
} // namespace

JsBradgeScriptInstance::JsBradgeScriptInstance(Object *owner, JsBradgeScript *script) :
    owner(owner), script(script), metadata(script != nullptr ? script->get_metadata() : JsBradgeScriptMetadata()) {
  if (Node *node = Object::cast_to<Node>(owner)) {
    node->set_process(metadata.auto_process);
    node->set_physics_process(metadata.auto_process);
  }
}

JsBradgeScriptInstance::~JsBradgeScriptInstance() {
  if (registered) {
    if (Node *runtime = resolve_runtime_node()) {
      runtime->call("unregister_script_instance");
    }
  }
}

void *JsBradgeScriptInstance::create(Object *owner, JsBradgeScript *script) {
  JsBradgeScriptInstance *instance = memnew(JsBradgeScriptInstance(owner, script));
  static GDExtensionScriptInstanceInfo3 info = make_script_instance_info();
  return gdextension_interface::script_instance_create3(&info, instance);
}

JsBradgeScriptInstance *JsBradgeScriptInstance::from(GDExtensionScriptInstanceDataPtr instance) {
  return reinterpret_cast<JsBradgeScriptInstance *>(instance);
}

GDExtensionBool JsBradgeScriptInstance::set_func(GDExtensionScriptInstanceDataPtr, GDExtensionConstStringNamePtr,
    GDExtensionConstVariantPtr) {
  return false;
}

GDExtensionBool JsBradgeScriptInstance::get_func(GDExtensionScriptInstanceDataPtr, GDExtensionConstStringNamePtr,
    GDExtensionVariantPtr) {
  return false;
}

const GDExtensionPropertyInfo *JsBradgeScriptInstance::get_property_list_func(GDExtensionScriptInstanceDataPtr,
    uint32_t *count) {
  if (count != nullptr) {
    *count = 0;
  }
  return nullptr;
}

void JsBradgeScriptInstance::free_property_list_func(GDExtensionScriptInstanceDataPtr,
    const GDExtensionPropertyInfo *, uint32_t) {}
GDExtensionBool JsBradgeScriptInstance::property_can_revert_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionConstStringNamePtr) { return false; }
GDExtensionBool JsBradgeScriptInstance::property_get_revert_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionConstStringNamePtr, GDExtensionVariantPtr) { return false; }
GDExtensionObjectPtr JsBradgeScriptInstance::get_owner_func(GDExtensionScriptInstanceDataPtr instance) {
  JsBradgeScriptInstance *self = from(instance);
  return self != nullptr && self->owner != nullptr ? self->owner->_owner : nullptr;
}
void JsBradgeScriptInstance::get_property_state_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionScriptInstancePropertyStateAdd, void *) {}
const GDExtensionMethodInfo *JsBradgeScriptInstance::get_method_list_func(GDExtensionScriptInstanceDataPtr,
    uint32_t *count) {
  if (count != nullptr) {
    *count = 0;
  }
  return nullptr;
}
void JsBradgeScriptInstance::free_method_list_func(GDExtensionScriptInstanceDataPtr,
    const GDExtensionMethodInfo *, uint32_t) {}
GDExtensionVariantType JsBradgeScriptInstance::get_property_type_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionConstStringNamePtr, GDExtensionBool *valid) {
  if (valid != nullptr) {
    *valid = false;
  }
  return GDEXTENSION_VARIANT_TYPE_NIL;
}
GDExtensionBool JsBradgeScriptInstance::validate_property_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionPropertyInfo *) { return false; }
GDExtensionBool JsBradgeScriptInstance::has_method_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionConstStringNamePtr name) {
  const StringName method = *reinterpret_cast<const StringName *>(name);
  return method == StringName("_ready") || method == StringName("_process") || method == StringName("_physics_process");
}
GDExtensionInt JsBradgeScriptInstance::get_method_argument_count_func(GDExtensionScriptInstanceDataPtr,
    GDExtensionConstStringNamePtr name, GDExtensionBool *valid) {
  const StringName method = *reinterpret_cast<const StringName *>(name);
  if (valid != nullptr) {
    *valid = has_method_func(nullptr, name);
  }
  return method == StringName("_process") || method == StringName("_physics_process") ? 1 : 0;
}
void JsBradgeScriptInstance::call_func(GDExtensionScriptInstanceDataPtr, GDExtensionConstStringNamePtr,
    const GDExtensionConstVariantPtr *, GDExtensionInt, GDExtensionVariantPtr ret, GDExtensionCallError *error) {
  if (ret != nullptr) {
    *reinterpret_cast<Variant *>(ret) = Variant();
  }
  if (error != nullptr) {
    error->error = GDEXTENSION_CALL_OK;
  }
}
void JsBradgeScriptInstance::notification_func(GDExtensionScriptInstanceDataPtr instance, int32_t what,
    GDExtensionBool) {
  JsBradgeScriptInstance *self = from(instance);
  if (self == nullptr) {
    return;
  }
  Dictionary payload;
  payload["sourcePath"] = self->script != nullptr ? self->script->get_source_path() : "";
  if (Node *node = Object::cast_to<Node>(self->owner)) {
    payload["nodePath"] = String(node->get_path());
    if (what == Node::NOTIFICATION_PROCESS) {
      payload["delta"] = node->get_process_delta_time();
    }
    if (what == Node::NOTIFICATION_PHYSICS_PROCESS) {
      payload["delta"] = node->get_physics_process_delta_time();
    }
  }
  if (what == Node::NOTIFICATION_READY) {
    if (!self->registered) {
      if (Node *runtime = self->resolve_runtime_node()) {
        runtime->call("register_script_instance");
        self->registered = true;
      }
    }
    self->dispatch("godot.behaviour.start", payload);
  }
  if (what == Node::NOTIFICATION_PROCESS) {
    self->dispatch("godot.behaviour.update", payload);
  }
  if (what == Node::NOTIFICATION_PHYSICS_PROCESS) {
    self->dispatch("godot.behaviour.physics_update", payload);
  }
  if (what == Node::NOTIFICATION_EXIT_TREE) {
    self->dispatch("godot.behaviour.dispose", payload);
  }
}
void JsBradgeScriptInstance::to_string_func(GDExtensionScriptInstanceDataPtr, GDExtensionBool *valid,
    GDExtensionStringPtr out) {
  if (valid != nullptr) {
    *valid = true;
  }
  if (out != nullptr) {
    *reinterpret_cast<String *>(out) = "JsBradgeScriptInstance";
  }
}
void JsBradgeScriptInstance::refcount_incremented_func(GDExtensionScriptInstanceDataPtr) {}
GDExtensionBool JsBradgeScriptInstance::refcount_decremented_func(GDExtensionScriptInstanceDataPtr) { return true; }
GDExtensionObjectPtr JsBradgeScriptInstance::get_script_func(GDExtensionScriptInstanceDataPtr instance) {
  JsBradgeScriptInstance *self = from(instance);
  return self != nullptr && self->script != nullptr ? self->script->_owner : nullptr;
}
GDExtensionBool JsBradgeScriptInstance::is_placeholder_func(GDExtensionScriptInstanceDataPtr) { return false; }
GDExtensionScriptLanguagePtr JsBradgeScriptInstance::get_language_func(GDExtensionScriptInstanceDataPtr instance) {
  JsBradgeScriptInstance *self = from(instance);
  ScriptLanguage *language = self != nullptr && self->script != nullptr ? self->script->_get_language() : nullptr;
  return language != nullptr ? language->_owner : nullptr;
}
void JsBradgeScriptInstance::free_func(GDExtensionScriptInstanceDataPtr instance) {
  memdelete(from(instance));
}

Node *JsBradgeScriptInstance::resolve_runtime_node() const {
  Node *owner_node = Object::cast_to<Node>(owner);
  if (owner_node == nullptr) {
    return nullptr;
  }
  const String paths[] = { metadata.runtime_path, "../JsBradgeRuntime", "/root/Main/JsBradgeRuntime" };
  for (const String &path : paths) {
    if (!path.is_empty()) {
      Node *runtime = owner_node->get_node_or_null(NodePath(path));
      if (runtime != nullptr) {
        return runtime;
      }
    }
  }
  UtilityFunctions::push_error("js_script_language_runtime_missing");
  return nullptr;
}

void JsBradgeScriptInstance::dispatch(const String &type, const Dictionary &payload) {
  Node *runtime = resolve_runtime_node();
  if (runtime == nullptr) {
    return;
  }
  Dictionary event;
  event["type"] = type;
  event["payload"] = payload;
  runtime->call("dispatch_behaviour_event", event);
}

} // namespace godot
```

Modify `native/jsbradge_runtime/src/jsbradge_script.cpp`:

```cpp
#include "jsbradge_script_instance.h"

void *JsBradgeScript::_instance_create(Object *for_object) const {
  return JsBradgeScriptInstance::create(for_object, const_cast<JsBradgeScript *>(this));
}
```

Append the lifecycle assertions to `tests/native-script-language-scaffold-regression.cjs`:

```js
const scriptInstance = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_instance.cpp"), "utf8");
assert.match(scriptInstance, /GDExtensionScriptInstanceInfo3/);
assert.match(scriptInstance, /script_instance_create3/);
assert.match(scriptInstance, /godot\.behaviour\.start/);
assert.match(scriptInstance, /godot\.behaviour\.update/);
assert.match(scriptInstance, /godot\.behaviour\.physics_update/);
assert.match(scriptInstance, /godot\.behaviour\.dispose/);
assert.doesNotMatch(scriptInstance, /JsScriptComponent/);

const scriptResourceWithInstance = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script.cpp"), "utf8");
assert.match(scriptResourceWithInstance, /JsBradgeScriptInstance::create/);
```

Run:

```powershell
npm run test:native-script-language-scaffold
```

Expected: PASS and the static regression sees `GDExtensionScriptInstanceInfo3`, `godot.behaviour.start`, `godot.behaviour.update`, `godot.behaviour.dispose`, and no `JsScriptComponent`.

- [ ] **Step 5: Rebuild native extension**

Run:

```powershell
if (Test-Path native/jsbradge_runtime/godot-cpp/SConstruct) {
  python -m SCons -C native/jsbradge_runtime target=template_release platform=windows
} elseif ($env:GODOT_CPP_DIR) {
  python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=$env:GODOT_CPP_DIR
} else {
  throw "godot_cpp_missing_for_native_script_slot_build"
}
```

Expected: Windows release DLL is rebuilt.

- [ ] **Step 6: Verify Godot headless**

Run:

```powershell
npm run test:godot-native-ts-script-slot
npm run test:godot-embedded-js-runtime
npm run test:js-script-component
```

Expected:

- `test:godot-native-ts-script-slot` PASS and prints `native_ts_script_slot_validation_passed`.
- Existing embedded runtime and component tests still PASS.

- [ ] **Step 7: Commit**

```powershell
git add package.json native/jsbradge_runtime/src godot-js-bridge-demo/scripts/ts/JSNativeScriptDemo.ts godot-js-bridge-demo/scenes/native_script_slot/native_ts_script_slot_demo.tscn godot-js-bridge-demo/tests/headless_native_ts_script_slot_validation.gd tests/run-godot-native-ts-script-slot-validation.cjs godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll
git commit -m "feat: support native ts script slot lifecycle"
```

## Task 5: Mini-Game Package Collection for Native Script Slots

**Files:**

- Create: `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`
- Create: `tests/collect-godot-script-slot-resources-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write failing collector regression**

Create `tests/collect-godot-script-slot-resources-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { collectGodotScriptSlotResources } = require(path.join(root, "tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs"));

const result = collectGodotScriptSlotResources({
  projectPath: path.join(root, "godot-js-bridge-demo"),
  scenePaths: ["res://scenes/native_script_slot/native_ts_script_slot_demo.tscn"],
});

assert.deepEqual(result.scripts.map(script => script.resourcePath), ["res://scripts/ts/JSNativeScriptDemo.ts"]);
assert.equal(result.scripts[0].metadata.className, "JSNativeScriptDemo");
assert.equal(result.scripts[0].metadata.bundleManifestPath, "res://../sample-game/puerts-basketball/jsbradge.bundle.json");
assert.equal(result.scripts[0].metadata.autoProcess, true);
assert.equal(result.resources.includes("scripts/ts/JSNativeScriptDemo.ts"), true);
assert.equal(result.resources.includes("../sample-game/puerts-basketball/jsbradge.bundle.json"), true);

console.log("Godot script slot resource collection regression passed.");
```

Modify `package.json`:

```json
"test:collect-godot-script-slot-resources": "node tests/collect-godot-script-slot-resources-regression.cjs"
```

Run:

```powershell
npm run test:collect-godot-script-slot-resources
```

Expected: FAIL because the collector does not exist.

- [ ] **Step 2: Implement collector**

Create `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`:

```js
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseJsBradgeScriptMetadata } = require("../jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs");

function collectGodotScriptSlotResources({ projectPath, scenePaths }) {
  const scripts = [];
  const resources = new Set();
  for (const scenePath of scenePaths) {
    const absoluteScene = resolveGodotPath(projectPath, scenePath);
    const scene = fs.readFileSync(absoluteScene, "utf8");
    const extResources = new Map();
    for (const match of scene.matchAll(/\[ext_resource[^\]]*type="Script"[^\]]*path="([^"]+\.(?:ts|js))"[^\]]*id="([^"]+)"[^\]]*\]/g)) {
      extResources.set(match[2], match[1]);
    }
    for (const match of scene.matchAll(/script\s*=\s*ExtResource\("([^"]+)"\)/g)) {
      const resourcePath = extResources.get(match[1]);
      if (!resourcePath) continue;
      const absoluteScript = resolveGodotPath(projectPath, resourcePath);
      const source = fs.readFileSync(absoluteScript, "utf8");
      const metadata = parseJsBradgeScriptMetadata(source);
      scripts.push({ scenePath, resourcePath, metadata });
      resources.add(toProjectRelative(projectPath, absoluteScript));
      if (metadata.bundleManifestPath) {
        resources.add(toProjectRelative(projectPath, resolveGodotPath(projectPath, metadata.bundleManifestPath)));
      }
    }
  }
  return { scripts, resources: [...resources].sort() };
}

function resolveGodotPath(projectPath, godotPath) {
  if (godotPath.startsWith("res://")) {
    return path.normalize(path.join(projectPath, godotPath.slice("res://".length)));
  }
  return path.normalize(path.join(projectPath, godotPath));
}

function toProjectRelative(projectPath, absolutePath) {
  return path.relative(projectPath, absolutePath).replace(/\\/g, "/");
}

module.exports = { collectGodotScriptSlotResources };
```

- [ ] **Step 3: Verify collector**

Run:

```powershell
npm run test:collect-godot-script-slot-resources
```

Expected: PASS.

- [ ] **Step 4: Integrate package tools**

In `tools/package-wechat-minigame/package-wechat-minigame.cjs` and `tools/package-douyin-minigame/package-douyin-minigame.cjs`, import:

```js
const { collectGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
```

After resolving the Godot main scene, call:

```js
const scriptSlotResources = collectGodotScriptSlotResources({
  projectPath: GODOT_PROJECT_DIR,
  scenePaths: [godotMainScene],
});
```

When building `puerts_minigame_js_resources/jsbradge.minigame-resources.json`, append:

```js
for (const resource of scriptSlotResources.resources) {
  addMiniGameResource(resource);
}
```

The helper `addMiniGameResource` must copy from the resolved project path into `puerts_minigame_js_resources` without copying native binary artifacts. If the existing packager uses a different resource append function, wrap it with this exact behaviour and keep the native artifact guard active:

```js
assertNoEmbeddedJsEngineArtifacts(packageFiles);
```

- [ ] **Step 5: Update package validators**

In `tests/validate-wechat-minigame-package.cjs` and `tests/validate-douyin-minigame-package.cjs`, after reading `puerts_minigame_js_resources/jsbradge.minigame-resources.json`, assert:

```js
assert.ok(
  resourcesManifest.resources.includes("scripts/ts/JSNativeScriptDemo.ts"),
  "native TS script slot resource must be packaged.",
);
assert.equal(
  manifest.runtimeBackend.embeddedJsEngineIncluded,
  false,
  "mini-game package must use host JS VM, not embedded JS engine.",
);
```

Also assert package files do not include:

```js
/jsbradge_runtime\.(dll|so|dylib|a)$/
/quickjs/i
/\.xcframework\//
```

- [ ] **Step 6: Verify packages**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: both PASS, with native script slot TS resource included and no native JS engine artifact in mini-game packages.

- [ ] **Step 7: Commit**

```powershell
git add package.json tools/collect-godot-script-slot-resources tests/collect-godot-script-slot-resources-regression.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs
git commit -m "feat: package native ts script slot resources"
```

## Task 6: Commercial Acceptance and Matrix Update

**Files:**

- Modify: `package.json`
- Modify: `tests/embedded-js-runtime-commercial-acceptance.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`

- [ ] **Step 1: Add commercial acceptance script entry**

Modify `package.json`:

```json
"test:native-ts-script-slot-commercial-acceptance": "npm run test:native-script-language-scaffold && npm run test:jsbradge-script-metadata && npm run test:godot-native-ts-script-slot && npm run test:collect-godot-script-slot-resources && npm run test:wechat-minigame-package && npm run test:douyin-minigame-package"
```

Run:

```powershell
npm run test:native-ts-script-slot-commercial-acceptance
```

Expected: PASS only after Tasks 1-5 are complete.

- [ ] **Step 2: Add to embedded acceptance**

Modify `tests/embedded-js-runtime-commercial-acceptance.cjs` command list to include:

```js
"test:native-ts-script-slot-commercial-acceptance",
```

Place it after `test:godot-embedded-js-runtime` so the embedded runtime is verified before native slot packaging.

- [ ] **Step 3: Add to cross-platform acceptance**

Modify `tests/cross-platform-commercial-acceptance.cjs` command list to include:

```js
"test:native-ts-script-slot-commercial-acceptance",
```

Place it immediately after `test:embedded-js-runtime-commercial-acceptance`.

Add matrix assertions:

```js
assert.match(matrix, /Godot 原生脚本槽位 \| \.ts\/\.js Script 资源/);
assert.match(matrix, /test:native-ts-script-slot-commercial-acceptance/);
```

- [ ] **Step 4: Update matrix generator**

Modify `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` rows:

```js
["Godot 原生脚本槽位", ".ts/.js Script 资源", "已门禁，等待平台人工验收", "test:native-ts-script-slot-commercial-acceptance"],
```

Regenerate:

```powershell
node tools\mini-game-platform-matrix\generate-mini-game-platform-matrix.cjs
```

Expected: `docs/project/mini-game-platform-commercial-matrix.md` contains the new row in Chinese.

- [ ] **Step 5: Update matrix regression**

Modify `tests/mini-game-platform-commercial-matrix-regression.cjs`:

```js
assert.match(matrix, /\| Godot 原生脚本槽位 \| \.ts\/\.js Script 资源 \| 已门禁，等待平台人工验收 \|/);
assert.match(matrix, /test:native-ts-script-slot-commercial-acceptance/);
assert.match(matrix, /test:godot-native-ts-script-slot/);
```

- [ ] **Step 6: Final verification**

Run:

```powershell
npm run test:native-ts-script-slot-commercial-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
npm run test:godot-windows-embedded-export
npm run test:godot-android-embedded-export
npm run test:godot-ios-embedded-export
git diff --check
git status --short --branch
```

Expected:

- All non-iOS commands PASS on Windows.
- `npm run test:godot-ios-embedded-export` FAILS on Windows with `ios_embedded_export_requires_macos_runner`.
- The final answer must state iOS remains platform-runner pending if it has not been run on macOS.
- `git diff --check` prints no output.

- [ ] **Step 7: Commit**

```powershell
git add package.json tests/embedded-js-runtime-commercial-acceptance.cjs tests/cross-platform-commercial-acceptance.cjs tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs tests/mini-game-platform-commercial-matrix-regression.cjs docs/project/mini-game-platform-commercial-matrix.md
git commit -m "test: add native ts script slot commercial acceptance"
```

## Review and Completion Gates

After each task:

1. Run the task-specific verification commands.
2. Request spec compliance review.
3. Request code quality review.
4. Fix Critical/Important review findings before moving on.
5. Commit only verified changes.

After all tasks:

```powershell
npm run test:native-ts-script-slot-commercial-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
git diff --check
git status --short --branch
```

Then push with:

```powershell
git push origin main:master
```

Do not claim “整体商业级最终验收完成” unless macOS runner also passes:

```bash
JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE=1 npm run test:cross-platform-commercial-acceptance
```

## Plan Self-Review

- Spec coverage: Tasks 1-4 cover Godot native `.ts/.js` Script slot, runtime lifecycle, hard failure behaviour, and component non-use. Task 5 covers mini-game package resource collection and native artifact exclusion. Task 6 covers commercial matrix and final acceptance wiring.
- Placeholder scan: No placeholder steps are left; every task has exact files, commands, expected outputs, and implementation snippets.
- Type consistency: `JsBradgeScriptLanguage`, `JsBradgeScript`, `JsBradgeScriptInstance`, `JsBradgeScriptResourceLoader`, `JSNativeScriptDemo`, and script names are consistent across tasks.
