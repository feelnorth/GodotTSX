# 商业 TS 开发体验闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐 Godot 原生 `.ts/.js` 脚本槽位的商业 TS-first 开发体验，让模板、metadata、bundle manifest、生命周期诊断、小游戏包和商业矩阵形成同一套可验收闭环。

**Architecture:** 在现有 `JsBradgeScriptLanguage` / `JsBradgeScript` / `JsBradgeScriptInstance` 基础上升级 metadata 和诊断，不改 Godot 编辑器源码。Node 工具负责脚手架、manifest 校验和小游戏资源收集；native GDExtension 负责 Godot 运行时 metadata、生命周期 payload 和 headless 证据；微信/抖音包继续只使用宿主 JS VM。

**Tech Stack:** Godot 4.6 GDExtension C++、godot-cpp、QuickJS-ng、Node.js CommonJS 工具、Godot headless validation、WeChat/Douyin package validators、Superpowers TDD/review workflow。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖商业 TS 脚本模板、metadata 规范、同源 bundle manifest、生命周期诊断、Godot headless authoring 验收、微信/抖音包体验证和商业矩阵接入。

**验收边界：** 已通过 `npm run test:commercial-ts-authoring-acceptance` 和 `npm run test:cross-platform-commercial-acceptance`；本计划不声明 TypeScript LSP、完整 Inspector 自动属性面板、iOS/macOS runner 或 V8/JSC 目标证据闭合。

---

## Scope Check

本计划只实现 spec 中的“商业 TS authoring 闭环”：脚本模板、metadata 规范升级、同源 bundle manifest、运行时事件 payload、商业诊断、微信/抖音包体验收、中文文档与矩阵。它不实现 TypeScript LSP、断点调试、Inspector 自动导出属性面板，也不闭合 macOS/iOS runner。

权威上下文：

- Spec：`docs/superpowers/specs/2026-06-01-commercial-ts-authoring-experience-design.md`
- 上阶段原生脚本槽位计划：`docs/superpowers/plans/2026-06-01-godot-ts-script-language.md`
- 当前 metadata parser：`tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`
- 当前 collector：`tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`
- 当前 native metadata：`native/jsbradge_runtime/src/jsbradge_script_metadata.*`
- 当前 native instance：`native/jsbradge_runtime/src/jsbradge_script_instance.*`

## File Structure

- `tests/jsbradge-script-metadata-regression.cjs`
  扩展商业 metadata 正负向测试：`owner`、`lifecycle`、`exports`、商业模式必填 manifest。
- `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`
  Node metadata parser，继续兼容旧脚本，新增 `commercial` 选项与稳定错误码。
- `native/jsbradge_runtime/src/jsbradge_script_metadata.h/.cpp`
  C++ metadata parser 同步字段和错误码。
- `tests/jsbradge-commercial-script-scaffold-regression.cjs`
  验证脚手架生成 TS 模板、bundle manifest 和中文指南片段。
- `tools/create-jsbradge-script/create-jsbradge-script.cjs`
  商业 TS 脚本命令行脚手架。
- `docs/project/commercial-ts-authoring-guide.md`
  中文商业 TS authoring 指南。
- `tests/jsbradge-commercial-bundle-manifest-regression.cjs`
  验证 bundle manifest schema、owner、script source/class 对齐和平台列表。
- `tools/jsbradge-bundle-manifest/validate-jsbradge-bundle-manifest.cjs`
  可复用 manifest validator。
- `sample-game/commercial-ts-authoring/jsbradge.bundle.json`
  商业 TS authoring 样板 bundle manifest。
- `godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts`
  商业 TS authoring 样板脚本。
- `godot-js-bridge-demo/scenes/native_script_slot/commercial_ts_authoring_demo.tscn`
  直接挂 `.ts` 到 `script` 槽位的商业样板场景。
- `godot-js-bridge-demo/tests/headless_commercial_ts_authoring_validation.gd`
  Godot headless 商业 authoring 验收。
- `tests/run-godot-commercial-ts-authoring-validation.cjs`
  启动 Godot headless 验收的 Node runner。
- `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`
  补齐 payload：`className`、`manifestPath`、`owner`、`input` 摘要，并拒绝 runtime 缺失。
- `native/jsbradge_runtime/src/jsbradge_runtime.h/.cpp`
  debug snapshot 增加商业脚本诊断列表。
- `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`
  收集 manifest、owner、package path 映射并拒绝同节点 `JsScriptComponent` fallback。
- `tests/collect-godot-script-slot-resources-regression.cjs`
  覆盖商业样板和负向场景。
- `tests/validate-wechat-minigame-package.cjs`
  微信包断言 `scriptBusinessOwner=typescript`、商业脚本资源和 manifest。
- `tests/validate-douyin-minigame-package.cjs`
  抖音包断言同上。
- `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  增加“商业 TS authoring 闭环”能力行。
- `tests/mini-game-platform-commercial-matrix-regression.cjs`
  增加矩阵、中文、门禁脚本断言。
- `package.json`
  新增测试脚本和商业 authoring 聚合脚本。

## Task 1: 商业 Metadata Parser

**Files:**

- Modify: `tests/jsbradge-script-metadata-regression.cjs`
- Modify: `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp`

- [x] **Step 1: 写失败测试，覆盖商业 metadata 字段**

Append to `tests/jsbradge-script-metadata-regression.cjs` before native file assertions:

```js
const commercialSource = [
  "// @jsbradge class PlayerController",
  "// @jsbradge manifest res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  "// @jsbradge runtime ../../JsBradgeRuntime",
  "// @jsbradge lifecycle start,update,physics_update,input,dispose",
  "// @jsbradge owner typescript",
  "// @jsbradge exports speed:number,enabled:boolean",
  "export class PlayerController {}",
].join("\n");

assert.deepEqual(parseJsBradgeScriptMetadata(commercialSource, { commercial: true }), {
  className: "PlayerController",
  bundleManifestPath: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  runtimePath: "../../JsBradgeRuntime",
  autoProcess: true,
  lifecycle: ["start", "update", "physics_update", "input", "dispose"],
  owner: "typescript",
  exports: [
    { name: "speed", type: "number" },
    { name: "enabled", type: "boolean" },
  ],
});

assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class MissingManifest\n// @jsbradge owner typescript", { commercial: true }),
  /jsbradge_manifest_missing/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadOwner\n// @jsbradge manifest res:\/\/x.json\n// @jsbradge owner gdscript", { commercial: true }),
  /jsbradge_owner_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadLifecycle\n// @jsbradge manifest res:\/\/x.json\n// @jsbradge owner typescript\n// @jsbradge lifecycle start,tick", { commercial: true }),
  /jsbradge_lifecycle_invalid/,
);
```

Run:

```powershell
npm run test:jsbradge-script-metadata
```

Expected: FAIL because parser does not return `lifecycle` / `owner` / `exports` and does not enforce commercial manifest/owner.

- [x] **Step 2: 实现 Node parser 商业字段**

Modify `tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs`:

```js
"use strict";

const ALLOWED_LIFECYCLE = new Set(["start", "update", "physics_update", "input", "dispose"]);

function parseJsBradgeScriptMetadata(source, options = {}) {
  const commercial = options.commercial === true;
  const metadata = {
    className: "",
    bundleManifestPath: "",
    runtimePath: "",
    autoProcess: true,
    lifecycle: [],
    owner: "",
    exports: [],
  };

  for (const rawLine of String(source || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = /^\/\/\s*@jsbradge\s+([A-Za-z][A-Za-z0-9_]*)(?:\s+(.+))?$/.exec(line);
    if (!match) continue;
    const key = match[1];
    const value = (match[2] || "").trim();
    if (key === "class") {
      if (value.length > 0) metadata.className = value;
    } else if (key === "manifest") {
      metadata.bundleManifestPath = value;
    } else if (key === "runtime") {
      metadata.runtimePath = value;
    } else if (key === "autoProcess") {
      if (value !== "true" && value !== "false") throw new Error("jsbradge_auto_process_invalid");
      metadata.autoProcess = value === "true";
    } else if (key === "lifecycle") {
      metadata.lifecycle = parseLifecycle(value);
    } else if (key === "owner") {
      metadata.owner = value;
    } else if (key === "exports") {
      metadata.exports = parseExports(value);
    }
  }

  if (!metadata.className) throw new Error("jsbradge_class_missing");
  if (commercial && !metadata.bundleManifestPath) throw new Error("jsbradge_manifest_missing");
  if (commercial && metadata.owner !== "typescript") throw new Error("jsbradge_owner_invalid");
  return metadata;
}

function parseLifecycle(value) {
  if (!value) return [];
  const result = value.split(",").map(item => item.trim()).filter(Boolean);
  for (const item of result) {
    if (!ALLOWED_LIFECYCLE.has(item)) throw new Error("jsbradge_lifecycle_invalid");
  }
  return result;
}

function parseExports(value) {
  if (!value) return [];
  return value.split(",").map(item => {
    const [name, type = "variant"] = item.split(":").map(part => part.trim());
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name || "")) throw new Error("jsbradge_exports_invalid");
    return { name, type: type || "variant" };
  });
}

module.exports = { parseJsBradgeScriptMetadata, parseLifecycle, parseExports };
```

- [x] **Step 3: 更新旧测试期望**

The existing non-commercial tests must include default fields:

```js
assert.deepEqual(parseJsBradgeScriptMetadata(source), {
  className: "JSNativeScriptDemo",
  bundleManifestPath: "res://../sample-game/puerts-basketball/jsbradge.bundle.json",
  runtimePath: "../../JsBradgeRuntime",
  autoProcess: false,
  lifecycle: [],
  owner: "",
  exports: [],
});
```

and:

```js
assert.deepEqual(parseJsBradgeScriptMetadata("// @jsbradge class Player\n"), {
  className: "Player",
  bundleManifestPath: "",
  runtimePath: "",
  autoProcess: true,
  lifecycle: [],
  owner: "",
  exports: [],
});
```

- [x] **Step 4: 更新 native metadata 结构**

Modify `native/jsbradge_runtime/src/jsbradge_script_metadata.h`:

```cpp
struct JsBradgeScriptExport {
  String name;
  String type;
};

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  PackedStringArray lifecycle;
  String owner;
  Array exports;
  String error;
};
```

Ensure the header includes:

```cpp
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
```

- [x] **Step 5: 更新 native parser**

Modify `native/jsbradge_runtime/src/jsbradge_script_metadata.cpp` so `parse_jsbradge_script_metadata` recognizes `lifecycle`, `owner`, and `exports`. Add helper:

```cpp
static bool is_allowed_lifecycle(const String &value) {
  return value == "start" || value == "update" || value == "physics_update" || value == "input" || value == "dispose";
}
```

When parsing `lifecycle`, split by comma, strip values, and set `metadata.error = "jsbradge_lifecycle_invalid"` if any value is unknown. For `owner`, assign `metadata.owner = value`. For `exports`, store dictionaries shaped as `{ "name": name, "type": type }` in `metadata.exports`. Keep class missing and autoProcess errors unchanged.

- [x] **Step 6: 扩展 native 静态断言**

Append to `tests/jsbradge-script-metadata-regression.cjs` native assertions:

```js
assert.match(nativeHeader, /lifecycle/);
assert.match(nativeHeader, /owner/);
assert.match(nativeHeader, /exports/);
assert.match(nativeSource, /jsbradge_lifecycle_invalid/);
assert.match(nativeSource, /owner/);
```

Run:

```powershell
npm run test:jsbradge-script-metadata
```

Expected: PASS.

- [x] **Step 7: Commit**

```powershell
git add tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs tests/jsbradge-script-metadata-regression.cjs native/jsbradge_runtime/src/jsbradge_script_metadata.h native/jsbradge_runtime/src/jsbradge_script_metadata.cpp
git commit -m "feat: extend jsbradge commercial script metadata"
```

## Task 2: 商业 TS 脚手架与中文指南

**Files:**

- Create: `tests/jsbradge-commercial-script-scaffold-regression.cjs`
- Create: `tools/create-jsbradge-script/create-jsbradge-script.cjs`
- Create: `docs/project/commercial-ts-authoring-guide.md`
- Modify: `package.json`

- [x] **Step 1: 写失败测试**

Create `tests/jsbradge-commercial-script-scaffold-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-authoring-"));
const scriptPath = path.join(tmp, "PlayerController.ts");
const manifestPath = path.join(tmp, "jsbradge.bundle.json");

const result = childProcess.spawnSync(
  process.execPath,
  [
    path.join(root, "tools/create-jsbradge-script/create-jsbradge-script.cjs"),
    "--class",
    "PlayerController",
    "--script",
    scriptPath,
    "--manifest",
    manifestPath,
    "--runtime",
    "../../JsBradgeRuntime",
  ],
  { cwd: root, encoding: "utf8" },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0);

const source = fs.readFileSync(scriptPath, "utf8");
assert.match(source, /@jsbradge class PlayerController/);
assert.match(source, /@jsbradge owner typescript/);
assert.match(source, /@jsbradge lifecycle start,update,physics_update,input,dispose/);
assert.match(source, /export class PlayerController/);
assert.match(source, /physicsUpdate\(context\)/);

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.owner, "typescript");
assert.equal(manifest.scripts[0].className, "PlayerController");
assert.equal(manifest.scripts[0].source, scriptPath.replace(/\\/g, "/"));
assert.deepEqual(manifest.platforms, ["editor", "windows", "android", "ios", "wechat", "douyin"]);

const guide = fs.readFileSync(path.join(root, "docs/project/commercial-ts-authoring-guide.md"), "utf8");
assert.match(guide, /^# 商业 TS Authoring 指南/m);
assert.match(guide, /@jsbradge owner typescript/);
assert.match(guide, /jsbradge_manifest_missing/);
assert.doesNotMatch(guide, /TBD|TODO|待定/);

console.log("Commercial TS script scaffold regression passed.");
```

Modify `package.json` scripts:

```json
"test:commercial-ts-script-scaffold": "node tests/jsbradge-commercial-script-scaffold-regression.cjs"
```

Run:

```powershell
npm run test:commercial-ts-script-scaffold
```

Expected: FAIL because the scaffolder and guide do not exist.

- [x] **Step 2: 实现脚手架**

Create `tools/create-jsbradge-script/create-jsbradge-script.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const args = parseArgs(process.argv.slice(2));
const className = requireValue(args.class, "--class");
const scriptPath = path.resolve(requireValue(args.script, "--script"));
const manifestPath = path.resolve(requireValue(args.manifest, "--manifest"));
const runtimePath = args.runtime || "../../JsBradgeRuntime";
const lifecycle = "start,update,physics_update,input,dispose";

if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(className)) {
  throw new Error("jsbradge_class_name_invalid");
}

fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(scriptPath, renderScript({ className, manifestPath, runtimePath, lifecycle }), "utf8");
fs.writeFileSync(manifestPath, JSON.stringify(renderManifest({ className, scriptPath }), null, 2) + "\n", "utf8");
console.log(`Commercial TS script generated: ${scriptPath}`);
console.log(`Commercial bundle manifest generated: ${manifestPath}`);

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key || !key.startsWith("--") || value === undefined) throw new Error(`invalid_argument: ${key || ""}`);
    result[key.slice(2)] = value;
  }
  return result;
}

function requireValue(value, name) {
  if (!value) throw new Error(`missing_argument: ${name}`);
  return value;
}

function renderScript({ className, manifestPath, runtimePath, lifecycle }) {
  const normalizedManifest = manifestPath.replace(/\\/g, "/");
  return [
    `// @jsbradge class ${className}`,
    `// @jsbradge manifest ${normalizedManifest}`,
    `// @jsbradge runtime ${runtimePath}`,
    `// @jsbradge lifecycle ${lifecycle}`,
    "// @jsbradge owner typescript",
    "",
    `export class ${className} {`,
    "  start(context) {}",
    "  update(context) {}",
    "  physicsUpdate(context) {}",
    "  input(context) {}",
    "  dispose(context) {}",
    "}",
    "",
  ].join("\n");
}

function renderManifest({ className, scriptPath }) {
  return {
    name: className,
    entry: "entry.js",
    owner: "typescript",
    scripts: [{ className, source: scriptPath.replace(/\\/g, "/") }],
    platforms: ["editor", "windows", "android", "ios", "wechat", "douyin"],
  };
}
```

- [x] **Step 3: 编写中文指南**

Create `docs/project/commercial-ts-authoring-guide.md`:

```md
# 商业 TS Authoring 指南

本指南说明如何在 Godot 工程中用 `.ts/.js` 作为原生 `Script` 资源开发游戏逻辑。小游戏平台侧只负责宿主能力、资源加载和输入转发，不能写游戏业务逻辑。

## 新建脚本

运行：

```powershell
npm run create:jsbradge-script -- --class PlayerController --script godot-js-bridge-demo/scripts/ts/PlayerController.ts --manifest sample-game/player/jsbradge.bundle.json --runtime ../../JsBradgeRuntime
```

生成的脚本必须包含：

```ts
// @jsbradge class PlayerController
// @jsbradge manifest sample-game/player/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
```

## Metadata 错误码

| 错误码 | 含义 |
| --- | --- |
| `jsbradge_class_missing` | 缺少 `class` |
| `jsbradge_manifest_missing` | 商业脚本缺少 `manifest` |
| `jsbradge_owner_invalid` | `owner` 不是 `typescript` |
| `jsbradge_lifecycle_invalid` | `lifecycle` 包含未知事件 |
| `jsbradge_manifest_not_found` | manifest 路径无法解析 |
| `jsbradge_runtime_missing` | 运行时节点查找失败 |
```

Then add a short “商业边界” section:

```md
## 商业边界

- 商业验收只接受原生 `script` 槽位挂载 `.ts/.js`。
- `JsScriptComponent` 只作为兼容层，不作为本阶段商业 authoring 证据。
- 微信/抖音包不得包含 QuickJS、DLL、SO、dylib、xcframework 等内嵌 JS 引擎 artifact。
- 不能把 marker、DirectVisual 或 validation fallback 当商业成果。
```

- [x] **Step 4: 添加 npm scripts 并验证**

Add to `package.json`:

```json
"create:jsbradge-script": "node tools/create-jsbradge-script/create-jsbradge-script.cjs"
```

Run:

```powershell
npm run test:commercial-ts-script-scaffold
```

Expected: PASS.

- [x] **Step 5: Commit**

```powershell
git add package.json tools/create-jsbradge-script tests/jsbradge-commercial-script-scaffold-regression.cjs docs/project/commercial-ts-authoring-guide.md
git commit -m "feat: add commercial ts authoring scaffold"
```

## Task 3: Bundle Manifest Validator and Commercial Sample

**Files:**

- Create: `tests/jsbradge-commercial-bundle-manifest-regression.cjs`
- Create: `tools/jsbradge-bundle-manifest/validate-jsbradge-bundle-manifest.cjs`
- Create: `sample-game/commercial-ts-authoring/jsbradge.bundle.json`
- Create: `godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts`
- Modify: `package.json`

- [x] **Step 1: 写失败测试**

Create `tests/jsbradge-commercial-bundle-manifest-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { validateJsBradgeBundleManifest } = require("../tools/jsbradge-bundle-manifest/validate-jsbradge-bundle-manifest.cjs");

const root = path.resolve(__dirname, "..");
const manifestPath = path.join(root, "sample-game/commercial-ts-authoring/jsbradge.bundle.json");
const scriptPath = path.join(root, "godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts");

const manifest = validateJsBradgeBundleManifest({ root, manifestPath });
assert.equal(manifest.owner, "typescript");
assert.equal(manifest.scripts[0].className, "CommercialAuthoringDemo");
assert.match(manifest.scripts[0].source, /CommercialAuthoringDemo\.ts$/);
assert.deepEqual(manifest.platforms, ["editor", "windows", "android", "ios", "wechat", "douyin"]);

const source = fs.readFileSync(scriptPath, "utf8");
assert.match(source, /@jsbradge class CommercialAuthoringDemo/);
assert.match(source, /@jsbradge manifest res:\/\/\.\.\/sample-game\/commercial-ts-authoring\/jsbradge\.bundle\.json/);
assert.match(source, /@jsbradge owner typescript/);

assert.throws(
  () => validateJsBradgeBundleManifest({ root, manifest: { owner: "gdscript", scripts: [], platforms: [] } }),
  /jsbradge_bundle_owner_invalid/,
);
assert.throws(
  () => validateJsBradgeBundleManifest({ root, manifest: { owner: "typescript", scripts: [], platforms: ["wechat"] } }),
  /jsbradge_bundle_scripts_missing/,
);
assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifest: { owner: "typescript", scripts: [{ className: "X", source: "missing.ts" }], platforms: ["wechat"] },
  }),
  /jsbradge_bundle_script_not_found/,
);

console.log("Commercial TS bundle manifest regression passed.");
```

Add to `package.json`:

```json
"test:commercial-ts-bundle-manifest": "node tests/jsbradge-commercial-bundle-manifest-regression.cjs"
```

Run:

```powershell
npm run test:commercial-ts-bundle-manifest
```

Expected: FAIL because validator and sample do not exist.

- [x] **Step 2: 实现 validator**

Create `tools/jsbradge-bundle-manifest/validate-jsbradge-bundle-manifest.cjs`:

```js
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function validateJsBradgeBundleManifest({ root, manifestPath, manifest }) {
  const loaded = manifest || JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (loaded.owner !== "typescript") throw new Error("jsbradge_bundle_owner_invalid");
  if (!Array.isArray(loaded.scripts) || loaded.scripts.length === 0) throw new Error("jsbradge_bundle_scripts_missing");
  if (!Array.isArray(loaded.platforms) || !loaded.platforms.includes("wechat") || !loaded.platforms.includes("douyin")) {
    throw new Error("jsbradge_bundle_platforms_invalid");
  }
  for (const script of loaded.scripts) {
    if (!script || !script.className || !script.source) throw new Error("jsbradge_bundle_script_invalid");
    const sourcePath = resolveManifestPath(root, manifestPath, script.source);
    if (!fs.existsSync(sourcePath)) throw new Error("jsbradge_bundle_script_not_found");
  }
  return loaded;
}

function resolveManifestPath(root, manifestPath, value) {
  if (/^[A-Za-z]:[\\/]/.test(value)) return path.resolve(value);
  if (value.startsWith("res://")) return path.resolve(root, "godot-js-bridge-demo", value.slice("res://".length));
  if (manifestPath) return path.resolve(path.dirname(manifestPath), value);
  return path.resolve(root, value);
}

module.exports = { validateJsBradgeBundleManifest, resolveManifestPath };
```

- [x] **Step 3: 添加商业样板 TS 与 manifest**

Create `godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts`:

```ts
// @jsbradge class CommercialAuthoringDemo
// @jsbradge manifest res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number,enabled:boolean

export class CommercialAuthoringDemo {
  start(context) {}
  update(context) {}
  physicsUpdate(context) {}
  input(context) {}
  dispose(context) {}
}
```

Create `sample-game/commercial-ts-authoring/jsbradge.bundle.json`:

```json
{
  "name": "commercial-ts-authoring",
  "entry": "entry.js",
  "owner": "typescript",
  "scripts": [
    {
      "className": "CommercialAuthoringDemo",
      "source": "res://scripts/ts/CommercialAuthoringDemo.ts"
    }
  ],
  "platforms": ["editor", "windows", "android", "ios", "wechat", "douyin"]
}
```

- [x] **Step 4: Verify**

Run:

```powershell
npm run test:commercial-ts-bundle-manifest
```

Expected: PASS.

- [x] **Step 5: Commit**

```powershell
git add package.json tools/jsbradge-bundle-manifest tests/jsbradge-commercial-bundle-manifest-regression.cjs sample-game/commercial-ts-authoring godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts
git commit -m "feat: add commercial ts bundle manifest"
```

## Task 4: Native Runtime Payload and Headless Commercial Scene

**Files:**

- Create: `godot-js-bridge-demo/scenes/native_script_slot/commercial_ts_authoring_demo.tscn`
- Create: `godot-js-bridge-demo/tests/headless_commercial_ts_authoring_validation.gd`
- Create: `tests/run-godot-commercial-ts-authoring-validation.cjs`
- Modify: `native/jsbradge_runtime/src/jsbradge_script_instance.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Modify: `tests/native-script-language-scaffold-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态失败测试**

Append to `tests/native-script-language-scaffold-regression.cjs`:

```js
const nativeInstanceSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_instance.cpp"), "utf8");
assert.match(nativeInstanceSource, /className/);
assert.match(nativeInstanceSource, /manifestPath/);
assert.match(nativeInstanceSource, /owner/);
assert.match(nativeInstanceSource, /input/);

const runtimeHeaderCommercial = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.h"), "utf8");
const runtimeSourceCommercial = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_runtime.cpp"), "utf8");
assert.match(runtimeHeaderCommercial, /commercial_script_diagnostics/);
assert.match(runtimeSourceCommercial, /commercialScriptDiagnostics/);
```

Run:

```powershell
npm run test:native-script-language-scaffold
```

Expected: FAIL until native payload and diagnostics are added.

- [x] **Step 2: 补 native payload**

Modify `native/jsbradge_runtime/src/jsbradge_script_instance.cpp` inside notification payload construction so every event includes:

```cpp
payload["sourcePath"] = self->script != nullptr ? self->script->get_source_path() : "";
payload["className"] = self->metadata.class_name;
payload["manifestPath"] = self->metadata.bundle_manifest_path;
payload["owner"] = self->metadata.owner;
```

For input notification, add a serializable summary:

```cpp
if (what == Node::NOTIFICATION_INPUT) {
  Dictionary input_summary;
  input_summary["kind"] = "InputEvent";
  payload["input"] = input_summary;
}
```

Ensure `_input` is in `has_method_func` and dispatches `godot.behaviour.input`.

- [x] **Step 3: 补 runtime 商业诊断 snapshot**

Modify `native/jsbradge_runtime/src/jsbradge_runtime.h`:

```cpp
Array commercial_script_diagnostics;
```

Bind method:

```cpp
ClassDB::bind_method(D_METHOD("record_commercial_script_diagnostic", "diagnostic"), &JsBradgeRuntime::record_commercial_script_diagnostic);
void record_commercial_script_diagnostic(const Dictionary &diagnostic);
```

Modify `native/jsbradge_runtime/src/jsbradge_runtime.cpp`:

```cpp
void JsBradgeRuntime::record_commercial_script_diagnostic(const Dictionary &diagnostic) {
  commercial_script_diagnostics.push_back(diagnostic);
}
```

Add to debug snapshot:

```cpp
snapshot["commercialScriptDiagnostics"] = commercial_script_diagnostics;
```

In `JsBradgeScriptInstance::notification_func`, when ready, call runtime diagnostic:

```cpp
Dictionary diagnostic;
diagnostic["className"] = self->metadata.class_name;
diagnostic["sourcePath"] = self->script != nullptr ? self->script->get_source_path() : "";
diagnostic["manifestPath"] = self->metadata.bundle_manifest_path;
diagnostic["owner"] = self->metadata.owner;
runtime->call("record_commercial_script_diagnostic", diagnostic);
```

- [x] **Step 4: 创建商业场景**

Create `godot-js-bridge-demo/scenes/native_script_slot/commercial_ts_authoring_demo.tscn` modeled after `native_ts_script_slot_demo.tscn`, with:

```ini
[ext_resource type="Script" path="res://scripts/ts/CommercialAuthoringDemo.ts" id="1_commercial_ts"]
[ext_resource type="Script" path="res://scripts/bridge/bridge_runtime.gd" id="2_bridge_runtime"]

[node name="CommercialTsAuthoringDemo" type="Node3D"]

[node name="JsBradgeRuntime" type="Node" parent="."]
script = ExtResource("2_bridge_runtime")

[node name="CommercialTsNode" type="Node3D" parent="."]
script = ExtResource("1_commercial_ts")
```

Do not add `JsScriptComponent`.

- [x] **Step 5: 创建 headless 验收脚本**

Create `godot-js-bridge-demo/tests/headless_commercial_ts_authoring_validation.gd`:

```gdscript
extends SceneTree

func _initialize() -> void:
  var scene := load("res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn").instantiate()
  root.add_child(scene)
  await process_frame
  await process_frame
  var node := scene.get_node("CommercialTsNode")
  var script := node.get_script()
  assert(script != null)
  assert(str(script.get_path()).ends_with("CommercialAuthoringDemo.ts"))
  var runtime := scene.get_node("JsBradgeRuntime")
  var snapshot: Dictionary = runtime.call("debug_snapshot")
  assert(snapshot.has("recentEvents"))
  var events: Array = snapshot["recentEvents"]
  assert(events.any(func(event): return event.get("type") == "godot.behaviour.start"))
  assert(events.any(func(event): return event.get("type") == "godot.behaviour.update"))
  assert(snapshot.has("commercialScriptDiagnostics"))
  var diagnostics: Array = snapshot["commercialScriptDiagnostics"]
  assert(diagnostics.any(func(item): return item.get("className") == "CommercialAuthoringDemo" and item.get("owner") == "typescript"))
  print("commercial_ts_authoring_validation_passed")
  quit(0)
```

- [x] **Step 6: 创建 Node runner**

Create `tests/run-godot-commercial-ts-authoring-validation.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const project = path.join(root, "godot-js-bridge-demo");
const godot = process.env.GODOT_BIN || "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe";
const result = childProcess.spawnSync(godot, ["--headless", "--path", project, "--script", "res://tests/headless_commercial_ts_authoring_validation.gd"], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0);
assert.match(result.stdout, /commercial_ts_authoring_validation_passed/);
console.log("Godot commercial TS authoring validation passed.");
```

Add to `package.json`:

```json
"test:godot-commercial-ts-authoring": "node tests/run-godot-commercial-ts-authoring-validation.cjs"
```

- [x] **Step 7: Build and verify**

Rebuild native extension:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=$env:TEMP\jsbradge-godot-cpp-master custom_api_file=E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\extension_api.json
python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=$env:TEMP\jsbradge-godot-cpp-master custom_api_file=E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\extension_api.json
```

Run:

```powershell
npm run test:native-script-language-scaffold
npm run test:godot-commercial-ts-authoring
npm run test:godot-native-ts-script-slot
```

Expected: all PASS.

- [x] **Step 8: Commit**

```powershell
git add package.json native/jsbradge_runtime/src godot-js-bridge-demo/scenes/native_script_slot/commercial_ts_authoring_demo.tscn godot-js-bridge-demo/tests/headless_commercial_ts_authoring_validation.gd tests/run-godot-commercial-ts-authoring-validation.cjs tests/native-script-language-scaffold-regression.cjs godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll
git commit -m "feat: validate commercial ts authoring runtime"
```

## Task 5: Collector and Package Validators

**Files:**

- Modify: `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`
- Modify: `tests/collect-godot-script-slot-resources-regression.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`

- [x] **Step 1: 扩展 collector 失败测试**

Append to `tests/collect-godot-script-slot-resources-regression.cjs`:

```js
const commercial = collectGodotScriptSlotResources({
  projectPath: path.join(root, "godot-js-bridge-demo"),
  scenePaths: ["res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn"],
  commercial: true,
});

assert.equal(commercial.scripts[0].metadata.owner, "typescript");
assert.equal(commercial.scripts[0].metadata.bundleManifestPath, "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json");
assert.ok(commercial.resources.includes("scripts/ts/CommercialAuthoringDemo.ts"));
assert.ok(commercial.resources.includes("../sample-game/commercial-ts-authoring/jsbradge.bundle.json"));
assert.ok(commercial.packageResources.some(resource => resource.businessOwner === "typescript"));
assert.ok(commercial.packageResources.some(resource => resource.packagePath === "godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts"));
```

Run:

```powershell
npm run test:collect-godot-script-slot-resources
```

Expected: FAIL because collector does not expose owner/packageResources for commercial script.

- [x] **Step 2: 实现 collector 商业输出**

Modify `tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs`:

- Pass `{ commercial: options.commercial === true }` to `parseJsBradgeScriptMetadata`.
- Add `packageResources` entries:

```js
packageResources.push({
  resource: projectRelative,
  packagePath: `godot-script-slots/${normalizePackagePath(projectRelative)}`,
  businessOwner: metadata.owner || "",
  className: metadata.className,
});
```

- Include manifest resource:

```js
if (metadata.bundleManifestPath) {
  const manifestProjectRelative = toProjectRelative(projectPath, resolveGodotPath(projectPath, metadata.bundleManifestPath));
  resources.add(manifestProjectRelative);
  packageResources.push({
    resource: manifestProjectRelative,
    packagePath: `godot-script-slots/${normalizePackagePath(manifestProjectRelative)}`,
    businessOwner: metadata.owner || "",
    className: metadata.className,
  });
}
```

Add helper:

```js
function normalizePackagePath(projectRelative) {
  return projectRelative.replace(/^\.\.\//, "_external/");
}
```

- [x] **Step 3: 更新微信/抖音 packager manifest**

In both `tools/package-wechat-minigame/package-wechat-minigame.cjs` and `tools/package-douyin-minigame/package-douyin-minigame.cjs`, ensure the package manifest includes:

```js
scriptBusinessOwner: scriptSlotResources.packageResources.some(resource => resource.businessOwner === "typescript")
  ? "typescript"
  : "",
```

and writes `packageResources` into `profile.scriptSlotResources`.

- [x] **Step 4: 更新包体验证**

In `tests/validate-wechat-minigame-package.cjs`, assert:

```js
assert.equal(manifest.profile.scriptBusinessOwner, "typescript");
assert.ok(
  manifest.profile.scriptSlotResources.packageResources.some(resource =>
    resource.resource === "scripts/ts/CommercialAuthoringDemo.ts" &&
    resource.businessOwner === "typescript"
  ),
);
assert.ok(packageFiles.includes("puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts"));
assert.ok(packageFiles.includes("puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json"));
```

Mirror the same assertions in `tests/validate-douyin-minigame-package.cjs`.

- [x] **Step 5: Verify**

Run:

```powershell
npm run test:collect-godot-script-slot-resources
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: all PASS; Web export warnings about missing wasm32 GDExtension are acceptable only if package validators confirm no native JS engine artifact is included in mini-game package.

- [x] **Step 6: Commit**

```powershell
git add tools/collect-godot-script-slot-resources tests/collect-godot-script-slot-resources-regression.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs
git commit -m "feat: package commercial ts authoring resources"
```

## Task 6: Commercial Authoring Acceptance and Matrix

**Files:**

- Modify: `package.json`
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `tests/embedded-js-runtime-commercial-acceptance.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`

- [x] **Step 1: 新增商业 authoring 聚合脚本**

Add to `package.json`:

```json
"test:commercial-ts-authoring-acceptance": "npm run test:jsbradge-script-metadata && npm run test:commercial-ts-script-scaffold && npm run test:commercial-ts-bundle-manifest && npm run test:godot-commercial-ts-authoring && npm run test:collect-godot-script-slot-resources && npm run test:wechat-minigame-package && npm run test:douyin-minigame-package"
```

Run:

```powershell
npm run test:commercial-ts-authoring-acceptance
```

Expected: PASS after Tasks 1-5.

- [x] **Step 2: 纳入 embedded/cross-platform acceptance**

Modify `tests/embedded-js-runtime-commercial-acceptance.cjs` command list to include:

```js
"test:commercial-ts-authoring-acceptance",
```

Place it after `test:godot-native-ts-script-slot`.

Modify `tests/cross-platform-commercial-acceptance.cjs` command list to include:

```js
"test:commercial-ts-authoring-acceptance",
```

Place it after `test:native-ts-script-slot-commercial-acceptance`.

- [x] **Step 3: 更新商业矩阵生成器**

In `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`, add row after “Godot 原生脚本槽位”:

```js
[
  "商业 TS Authoring 闭环",
  "模板、metadata、bundle manifest、诊断、包体验收",
  "已门禁，等待人工项目验收",
  "test:commercial-ts-authoring-acceptance",
],
```

Run:

```powershell
node tools\mini-game-platform-matrix\generate-mini-game-platform-matrix.cjs
```

- [x] **Step 4: 更新矩阵回归**

Append to `tests/mini-game-platform-commercial-matrix-regression.cjs`:

```js
assert.match(matrix, /\| 商业 TS Authoring 闭环 \| 模板、metadata、bundle manifest、诊断、包体验收 \| 已门禁，等待人工项目验收 \|/);
assert.match(matrix, /test:commercial-ts-authoring-acceptance/);
assert.match(embeddedAcceptance, /test:commercial-ts-authoring-acceptance/);
assert.match(crossPlatformAcceptance, /test:commercial-ts-authoring-acceptance/);
```

- [x] **Step 5: Verify**

Run:

```powershell
npm run test:mini-game-platform-commercial-matrix
npm run test:commercial-ts-authoring-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
git diff --check
git status --short --branch
```

Expected:

- All non-iOS commands PASS on Windows.
- Existing iOS closure remains macOS runner pending.
- `git diff --check` prints no output.

- [x] **Step 6: Commit**

```powershell
git add package.json tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs docs/project/mini-game-platform-commercial-matrix.md tests/mini-game-platform-commercial-matrix-regression.cjs tests/embedded-js-runtime-commercial-acceptance.cjs tests/cross-platform-commercial-acceptance.cjs
git commit -m "test: add commercial ts authoring acceptance"
```

## Review and Completion Gates

After each task:

1. Run the task-specific verification commands.
2. Request code review.
3. Fix Critical and Important findings before moving on.
4. Commit only verified changes.

After all tasks:

```powershell
npm run test:commercial-ts-authoring-acceptance
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:cross-platform-commercial-acceptance
npm run test:godot-ios-embedded-export
git diff --check
git status --short --branch
```

Expected on this Windows runner:

- Commercial TS authoring, embedded runtime, WeChat, Douyin, Windows and Android gates pass.
- `npm run test:godot-ios-embedded-export` fails with `ios_embedded_export_requires_macos_runner`.

Then push with:

```powershell
git push origin main:master
```

Do not claim “整个 Puerts 级商业方案最终完成” unless macOS runner also passes:

```bash
JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE=1 npm run test:cross-platform-commercial-acceptance
```

## Plan Self-Review

- Spec coverage: Task 1 covers metadata. Task 2 covers templates and guide. Task 3 covers bundle manifest. Task 4 covers native lifecycle payload and headless diagnostics. Task 5 covers package resource and owner verification. Task 6 covers commercial acceptance and matrix.
- Placeholder scan: No TBD/TODO placeholders are allowed in implementation steps. Each task includes exact files, commands, expected outcomes, and commit boundaries.
- Type consistency: `className` / `bundleManifestPath` / `runtimePath` remain Node parser names; native uses `class_name` / `bundle_manifest_path` / `runtime_path`; package manifest uses `scriptBusinessOwner` and `packageResources`.
