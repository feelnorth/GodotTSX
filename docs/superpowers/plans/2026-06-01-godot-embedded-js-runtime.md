# Godot Embedded JS Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Puerts-like dual runtime where Godot editor/Windows/Android/iOS use an embedded JS engine and WeChat/Douyin mini-games use their host JS VM, while all targets share one TS bundle contract, PAPI, Godot API facade, and Behaviour lifecycle.

**Architecture:** Introduce a `JsRuntimeBackend` contract in `js-core`, adapt the existing Node and mini-game hosts to that contract, then add a native `JsBradgeRuntime` GDExtension backed by QuickJS-ng. Godot nodes receive TS behaviour through a node-mounted `JsBehaviourHost`/`JsScriptComponent` path first; ScriptLanguage-level `.ts/.js` native script mounting remains a later editor-experience layer.

**Tech Stack:** TypeScript/ESM, Node regression tests, Godot 4.6 GDScript, GDExtension C++ with `godot-cpp`, QuickJS-ng C API, existing WeChat/Douyin package tools and SDK adapters.

---

## Scope Check

The spec spans multiple platform subsystems. This plan keeps them in one staged master plan because the user requirement is a single Puerts-like commercial runtime, but each task produces a separate, testable gate and can be executed with its own review. Execution must stop at the end of each stage if the current gate fails.

Authoritative references used while writing the plan:

- Godot official C++/GDExtension docs: https://docs.godotengine.org/en/stable/tutorials/scripting/cpp/index.html
- Godot official GDExtension C++ example: https://docs.godotengine.org/en/4.4/tutorials/scripting/gdextension/gdextension_cpp_example.html
- QuickJS-ng repository: https://github.com/quickjs-ng/quickjs
- GodotJS repository and docs: https://github.com/godotjs/GodotJS and https://godotjs.github.io/
- Current spec: `docs/superpowers/specs/2026-06-01-godot-embedded-js-runtime-design.md`

## File Structure

Create and modify files under these boundaries:

- `js-core/js-runtime-backend.ts`
  Runtime contract, manifest validation, snapshots, backend identifiers.
- `js-core/node-dev-backend.ts`
  Node development backend adapter that wraps the current behaviour runtime semantics without pretending to be native embedded.
- `js-core/minigame-host-backend.ts`
  Mini-game host backend contract helpers for WeChat and Douyin package manifests.
- `mini-game-host/shared-sdk/runtime-backend.js`
  CommonJS helper used by WeChat/Douyin packages to stamp `backend.kind = "minigame-host"`.
- `native/jsbradge_runtime/`
  New GDExtension source tree. Keep C++ files focused: one file for registration, one for QuickJS runtime, one for Godot bridge conversion.
- `godot-js-bridge-demo/addons/jsbradge_runtime/`
  Godot addon entry, `.gdextension`, runtime scripts, and editor-visible node component scripts.
- `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
  Existing host evolves into node-mounted TS component glue; gameplay remains outside GDScript.
- `tools/package-wechat-minigame/` and `tools/package-douyin-minigame/`
  Add backend manifest stamping and guards that prevent native JS engine artifacts from entering mini-game packages.
- `docs/project/mini-game-platform-commercial-matrix.md`
  Later stage only: record native backend and mini-game backend evidence after tests exist.

## Task 1: JS Runtime Backend Contract

**Files:**

- Create: `js-core/js-runtime-backend.ts`
- Create: `tests/js-runtime-backend-contract-regression.mjs`
- Modify: `js-core/index.ts`
- Modify: `package.json`

- [ ] **Step 1: Write the failing contract test**

Create `tests/js-runtime-backend-contract-regression.mjs`:

```js
import assert from "node:assert/strict";
import {
  createJsBundleManifest,
  createRuntimeSnapshot,
  validateJsBundleManifest,
  validateRuntimeBackendDescriptor,
} from "../dist/js-core/index.js";

const manifest = createJsBundleManifest({
  name: "puerts-basketball",
  entry: "entry.js",
  factory: "createGodotJsBehaviourHost",
  moduleFormat: "commonjs",
  resources: ["entry.js", "JSGameManager.js", "JSBallBehaviour.js"],
  sourceMap: false,
  runtimeContract: "jsbradge-jsenv-v1",
  supportedBackends: ["quickjs-ng", "wechat-jsvm", "douyin-jsvm", "nodejs"],
  businessLogicOwner: "typescript",
});

assert.deepEqual(validateJsBundleManifest(manifest), []);
assert.deepEqual(validateJsBundleManifest({ ...manifest, entry: "" }), ["entry is required"]);
assert.deepEqual(validateJsBundleManifest({ ...manifest, factory: "createVisualDemo" }), [
  "factory must be createGodotJsBehaviourHost",
]);
assert.deepEqual(validateJsBundleManifest({ ...manifest, businessLogicOwner: "gdscript" }), [
  "businessLogicOwner must be typescript",
]);

const nativeSnapshot = createRuntimeSnapshot({
  backend: {
    id: "editor-quickjs-ng",
    kind: "native-embedded",
    engine: "quickjs-ng",
  },
  initialized: true,
  bundleName: "puerts-basketball",
  instanceCount: 2,
  recentLogs: [],
});

assert.deepEqual(validateRuntimeBackendDescriptor(nativeSnapshot.backend), []);
assert.equal(nativeSnapshot.backend.kind, "native-embedded");
assert.equal(nativeSnapshot.initialized, true);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "wechat",
  kind: "native-embedded",
  engine: "wechat-jsvm",
}), ["engine wechat-jsvm is only valid for minigame-host"]);

console.log("JS runtime backend contract regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:js-runtime-backend-contract": "npm run build && node tests/js-runtime-backend-contract-regression.mjs"
```

Run: `npm run test:js-runtime-backend-contract`

Expected: FAIL with an export or module-not-found error for `createJsBundleManifest`.

- [ ] **Step 3: Implement the contract module**

Create `js-core/js-runtime-backend.ts`:

```ts
export type JsRuntimeBackendKind = "native-embedded" | "minigame-host" | "node-dev";

export type JsRuntimeEngine =
  | "quickjs"
  | "quickjs-ng"
  | "v8"
  | "javascriptcore"
  | "wechat-jsvm"
  | "douyin-jsvm"
  | "nodejs";

export type JsBundleModuleFormat = "commonjs" | "esm";

export interface JsRuntimeBackendDescriptor {
  readonly id: string;
  readonly kind: JsRuntimeBackendKind;
  readonly engine: JsRuntimeEngine;
}

export interface JsBundleManifest {
  readonly name: string;
  readonly entry: string;
  readonly factory: "createGodotJsBehaviourHost";
  readonly moduleFormat: JsBundleModuleFormat;
  readonly resources: readonly string[];
  readonly sourceMap: boolean;
  readonly runtimeContract: "jsbradge-jsenv-v1";
  readonly supportedBackends: readonly JsRuntimeEngine[];
  readonly businessLogicOwner: "typescript";
}

export interface RuntimeLogEntry {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly event: string;
  readonly detail?: unknown;
  readonly timestamp?: number;
}

export interface JsRuntimeSnapshot {
  readonly backend: JsRuntimeBackendDescriptor;
  readonly initialized: boolean;
  readonly bundleName: string;
  readonly instanceCount: number;
  readonly recentLogs: readonly RuntimeLogEntry[];
}

export interface CreateJsBundleManifestInput {
  readonly name: string;
  readonly entry: string;
  readonly factory: string;
  readonly moduleFormat: JsBundleModuleFormat;
  readonly resources: readonly string[];
  readonly sourceMap: boolean;
  readonly runtimeContract: string;
  readonly supportedBackends: readonly JsRuntimeEngine[];
  readonly businessLogicOwner: string;
}

export function createJsBundleManifest(input: CreateJsBundleManifestInput): JsBundleManifest {
  const manifest = {
    name: input.name,
    entry: input.entry,
    factory: input.factory,
    moduleFormat: input.moduleFormat,
    resources: [...input.resources],
    sourceMap: input.sourceMap,
    runtimeContract: input.runtimeContract,
    supportedBackends: [...input.supportedBackends],
    businessLogicOwner: input.businessLogicOwner,
  } as JsBundleManifest;
  const errors = validateJsBundleManifest(manifest);
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
  return manifest;
}

export function validateJsBundleManifest(value: unknown): string[] {
  const errors: string[] = [];
  const manifest = value as Partial<JsBundleManifest>;
  if (!manifest || typeof manifest !== "object") return ["manifest must be an object"];
  if (!manifest.name) errors.push("name is required");
  if (!manifest.entry) errors.push("entry is required");
  if (manifest.factory !== "createGodotJsBehaviourHost") errors.push("factory must be createGodotJsBehaviourHost");
  if (manifest.moduleFormat !== "commonjs" && manifest.moduleFormat !== "esm") errors.push("moduleFormat is invalid");
  if (!Array.isArray(manifest.resources)) errors.push("resources must be an array");
  if (manifest.runtimeContract !== "jsbradge-jsenv-v1") errors.push("runtimeContract must be jsbradge-jsenv-v1");
  if (!Array.isArray(manifest.supportedBackends) || manifest.supportedBackends.length === 0) {
    errors.push("supportedBackends must be a non-empty array");
  }
  if (manifest.businessLogicOwner !== "typescript") errors.push("businessLogicOwner must be typescript");
  return errors;
}

export function createRuntimeSnapshot(snapshot: JsRuntimeSnapshot): JsRuntimeSnapshot {
  const errors = validateRuntimeBackendDescriptor(snapshot.backend);
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
  return {
    backend: snapshot.backend,
    initialized: snapshot.initialized,
    bundleName: snapshot.bundleName,
    instanceCount: snapshot.instanceCount,
    recentLogs: snapshot.recentLogs.slice(-100),
  };
}

export function validateRuntimeBackendDescriptor(value: unknown): string[] {
  const errors: string[] = [];
  const backend = value as Partial<JsRuntimeBackendDescriptor>;
  if (!backend || typeof backend !== "object") return ["backend must be an object"];
  if (!backend.id) errors.push("backend.id is required");
  if (!["native-embedded", "minigame-host", "node-dev"].includes(String(backend.kind))) errors.push("backend.kind is invalid");
  if (!backend.engine) errors.push("backend.engine is required");
  if (backend.kind === "minigame-host" && backend.engine !== "wechat-jsvm" && backend.engine !== "douyin-jsvm") {
    errors.push(`engine ${backend.engine} is not valid for minigame-host`);
  }
  if (backend.kind === "native-embedded" && (backend.engine === "wechat-jsvm" || backend.engine === "douyin-jsvm" || backend.engine === "nodejs")) {
    errors.push(`engine ${backend.engine} is only valid for ${backend.engine === "nodejs" ? "node-dev" : "minigame-host"}`);
  }
  if (backend.kind === "node-dev" && backend.engine !== "nodejs") errors.push(`engine ${backend.engine} is not valid for node-dev`);
  return errors;
}
```

- [ ] **Step 4: Export the module**

Modify `js-core/index.ts`:

```ts
export * from "./js-runtime-backend.js";
```

- [ ] **Step 5: Verify**

Run: `npm run test:js-runtime-backend-contract`

Expected: PASS and prints `JS runtime backend contract regression passed.`

- [ ] **Step 6: Commit**

```powershell
git add package.json js-core/index.ts js-core/js-runtime-backend.ts tests/js-runtime-backend-contract-regression.mjs
git commit -m "feat: add js runtime backend contract"
```

## Task 2: NodeDevBackend Contract Adapter

**Files:**

- Create: `js-core/node-dev-backend.ts`
- Create: `tests/node-dev-backend-contract-regression.mjs`
- Modify: `js-core/index.ts`
- Modify: `package.json`

- [ ] **Step 1: Write the failing NodeDevBackend test**

Create `tests/node-dev-backend-contract-regression.mjs`:

```js
import assert from "node:assert/strict";
import {
  createDefaultGodotBehaviourContext,
  createNodeDevBackend,
  vector3,
} from "../dist/js-core/index.js";

const apiCalls = [];
const bridge = {
  async call(op, params) {
    apiCalls.push({ op, params });
    if (op === "papi.object.call" && params.method === "spawn_ball") {
      return { __godotType: "ObjectRef", handle: "ball_1", className: "RigidBody3D" };
    }
    return null;
  },
};

const manifest = {
  name: "contract-game",
  entry: "entry.js",
  factory: "createGodotJsBehaviourHost",
  moduleFormat: "commonjs",
  resources: ["entry.js"],
  sourceMap: false,
  runtimeContract: "jsbradge-jsenv-v1",
  supportedBackends: ["nodejs"],
  businessLogicOwner: "typescript",
};

function createGodotJsBehaviourHost(bridgeForHost, context) {
  return {
    snapshot: { instanceCount: 0, handles: [] },
    async dispatchEvent(event) {
      if (event.type === "godot.behaviour.start") {
        await bridgeForHost.call("papi.object.call", {
          target: "manager",
          method: "spawn_ball",
          args: [vector3(1, 2, 3)],
        });
        context.recordEvent?.("contract-started", { handle: event.payload.handle });
        return { status: "started", handle: event.payload.handle };
      }
      return { status: "ignored" };
    },
  };
}

const logs = [];
const backend = createNodeDevBackend({
  createGodotJsBehaviourHost,
  bridge,
  context: createDefaultGodotBehaviourContext(bridge),
  recordLog: log => logs.push(log),
});

await backend.initialize({ manifest });
await backend.loadBundle(manifest);
const result = await backend.dispatchBehaviourEvent({
  type: "godot.behaviour.start",
  payload: { className: "JSGameManager", handle: "manager" },
});

assert.equal(backend.descriptor.kind, "node-dev");
assert.equal(backend.descriptor.engine, "nodejs");
assert.equal(result.status, "started");
assert.equal(apiCalls[0].op, "papi.object.call");
assert.equal(logs[0].event, "contract-started");
assert.equal(backend.getSnapshot().backend.kind, "node-dev");

console.log("NodeDevBackend contract regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:node-dev-backend-contract": "npm run build && node tests/node-dev-backend-contract-regression.mjs"
```

Run: `npm run test:node-dev-backend-contract`

Expected: FAIL because `createNodeDevBackend` is not exported.

- [ ] **Step 3: Implement NodeDevBackend**

Create `js-core/node-dev-backend.ts`:

```ts
import type {
  GodotBehaviourContext,
  GodotBehaviourEvent,
  GodotBridge,
  GodotJsBehaviourHost,
} from "./behaviour-runtime.js";
import {
  createRuntimeSnapshot,
  type JsBundleManifest,
  type JsRuntimeBackendDescriptor,
  type JsRuntimeSnapshot,
  type RuntimeLogEntry,
  validateJsBundleManifest,
} from "./js-runtime-backend.js";

export interface NodeDevBackendOptions {
  readonly createGodotJsBehaviourHost: (bridge: GodotBridge, context: GodotBehaviourContext) => GodotJsBehaviourHost;
  readonly bridge: GodotBridge;
  readonly context: GodotBehaviourContext;
  readonly recordLog?: (log: RuntimeLogEntry) => void;
}

export interface NodeDevBackendInitializeOptions {
  readonly manifest: JsBundleManifest;
}

export class NodeDevBackend {
  readonly descriptor: JsRuntimeBackendDescriptor = {
    id: "node-dev",
    kind: "node-dev",
    engine: "nodejs",
  };

  private host: GodotJsBehaviourHost | null = null;
  private manifest: JsBundleManifest | null = null;
  private initialized = false;
  private readonly recentLogs: RuntimeLogEntry[] = [];

  constructor(private readonly options: NodeDevBackendOptions) {}

  async initialize(options: NodeDevBackendInitializeOptions): Promise<JsRuntimeSnapshot> {
    this.assertManifest(options.manifest);
    this.manifest = options.manifest;
    this.host = this.options.createGodotJsBehaviourHost(this.options.bridge, {
      ...this.options.context,
      recordEvent: (event, detail) => this.recordLog("info", event, detail),
    });
    this.initialized = true;
    return this.getSnapshot();
  }

  async loadBundle(manifest: JsBundleManifest): Promise<void> {
    this.assertManifest(manifest);
    this.manifest = manifest;
  }

  async dispatchBehaviourEvent(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    if (!this.host) throw new Error("node_dev_backend_not_initialized");
    return this.host.dispatchEvent(event);
  }

  async dispose(): Promise<void> {
    this.host = null;
    this.initialized = false;
  }

  tick(_delta: number): void {
    return;
  }

  getSnapshot(): JsRuntimeSnapshot {
    return createRuntimeSnapshot({
      backend: this.descriptor,
      initialized: this.initialized,
      bundleName: this.manifest?.name ?? "",
      instanceCount: this.host?.snapshot.instanceCount ?? 0,
      recentLogs: this.recentLogs,
    });
  }

  private recordLog(level: RuntimeLogEntry["level"], event: string, detail?: unknown): void {
    const log = { level, event, detail, timestamp: Date.now() };
    this.recentLogs.push(log);
    while (this.recentLogs.length > 100) this.recentLogs.shift();
    this.options.recordLog?.(log);
  }

  private assertManifest(manifest: JsBundleManifest): void {
    const errors = validateJsBundleManifest(manifest);
    if (errors.length > 0) throw new Error(errors.join("; "));
  }
}

export function createNodeDevBackend(options: NodeDevBackendOptions): NodeDevBackend {
  return new NodeDevBackend(options);
}
```

- [ ] **Step 4: Export the adapter**

Modify `js-core/index.ts`:

```ts
export * from "./node-dev-backend.js";
```

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:node-dev-backend-contract
npm run test:editor-ts-host-node
```

Expected: both PASS.

- [ ] **Step 6: Commit**

```powershell
git add package.json js-core/index.ts js-core/node-dev-backend.ts tests/node-dev-backend-contract-regression.mjs
git commit -m "feat: add node dev runtime backend"
```

## Task 3: MiniGameHostBackend Manifest and Package Guards

**Files:**

- Create: `mini-game-host/shared-sdk/runtime-backend.js`
- Create: `tests/minigame-host-backend-contract-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing mini-game backend test**

Create `tests/minigame-host-backend-contract-regression.cjs`:

```js
const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeBackend = require(path.join(root, "mini-game-host", "shared-sdk", "runtime-backend.js"));

const wechat = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "wechat",
  bundleName: "puerts-basketball",
});

assert.deepEqual(wechat.backend, {
  id: "wechat-minigame",
  kind: "minigame-host",
  engine: "wechat-jsvm",
});
assert.equal(wechat.bundleName, "puerts-basketball");
assert.equal(wechat.embeddedJsEngineIncluded, false);

const douyin = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "douyin",
  bundleName: "puerts-basketball",
});

assert.equal(douyin.backend.engine, "douyin-jsvm");
assert.throws(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "native/quickjs-ng.dll"]),
  /embedded_js_engine_artifact_forbidden/,
);
assert.doesNotThrow(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "puerts_minigame_js_resources/entry.js"]),
);

console.log("MiniGameHostBackend contract regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:minigame-host-backend-contract": "node tests/minigame-host-backend-contract-regression.cjs"
```

Run: `npm run test:minigame-host-backend-contract`

Expected: FAIL because `runtime-backend.js` does not exist.

- [ ] **Step 3: Implement shared mini-game helper**

Create `mini-game-host/shared-sdk/runtime-backend.js`:

```js
"use strict";

const FORBIDDEN_NATIVE_ENGINE_PATTERNS = [
  /quickjs/i,
  /quickjs-ng/i,
  /libqjs/i,
  /v8_context_snapshot/i,
  /libv8/i,
  /javascriptcore/i,
  /jsbradge_runtime\.(dll|so|dylib|a)$/i,
];

function createMiniGameRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const bundleName = String(options && options.bundleName ? options.bundleName : "");
  if (platform !== "wechat" && platform !== "douyin") {
    throw new Error(`unsupported_minigame_platform:${platform}`);
  }
  if (!bundleName) {
    throw new Error("bundleName is required");
  }
  return {
    backend: {
      id: platform === "wechat" ? "wechat-minigame" : "douyin-minigame",
      kind: "minigame-host",
      engine: platform === "wechat" ? "wechat-jsvm" : "douyin-jsvm",
    },
    bundleName,
    embeddedJsEngineIncluded: false,
    runtimeContract: "jsbradge-jsenv-v1",
  };
}

function assertNoEmbeddedJsEngineArtifacts(files) {
  for (const file of files) {
    for (const pattern of FORBIDDEN_NATIVE_ENGINE_PATTERNS) {
      if (pattern.test(file)) {
        throw new Error(`embedded_js_engine_artifact_forbidden:${file}`);
      }
    }
  }
}

module.exports = {
  createMiniGameRuntimeBackendManifest,
  assertNoEmbeddedJsEngineArtifacts,
};
```

- [ ] **Step 4: Stamp WeChat package manifest**

In `tools/package-wechat-minigame/package-wechat-minigame.cjs`, require the helper:

```js
const { createMiniGameRuntimeBackendManifest, assertNoEmbeddedJsEngineArtifacts } = require("../../mini-game-host/shared-sdk/runtime-backend.js");
```

When building `jsbradge.package.json`, add:

```js
runtimeBackend: createMiniGameRuntimeBackendManifest({
  platform: "wechat",
  bundleName: profile.resourceSourceDir || "sample-game/puerts-basketball",
}),
```

Before writing the manifest, collect output-relative files and call:

```js
assertNoEmbeddedJsEngineArtifacts(packageFiles);
```

- [ ] **Step 5: Stamp Douyin package manifest**

Apply the same pattern in `tools/package-douyin-minigame/package-douyin-minigame.cjs`, using:

```js
runtimeBackend: createMiniGameRuntimeBackendManifest({
  platform: "douyin",
  bundleName: profile.resourceSourceDir || "sample-game/puerts-basketball",
}),
```

- [ ] **Step 6: Add package validators**

In `tests/validate-wechat-minigame-package.cjs`, after reading `jsbradge.package.json`, assert:

```js
assert.equal(packageManifest.runtimeBackend.backend.kind, "minigame-host");
assert.equal(packageManifest.runtimeBackend.backend.engine, "wechat-jsvm");
assert.equal(packageManifest.runtimeBackend.embeddedJsEngineIncluded, false);
```

In `tests/validate-douyin-minigame-package.cjs`, assert:

```js
assert.equal(packageManifest.runtimeBackend.backend.kind, "minigame-host");
assert.equal(packageManifest.runtimeBackend.backend.engine, "douyin-jsvm");
assert.equal(packageManifest.runtimeBackend.embeddedJsEngineIncluded, false);
```

- [ ] **Step 7: Verify**

Run:

```powershell
npm run test:minigame-host-backend-contract
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: all PASS.

- [ ] **Step 8: Commit**

```powershell
git add package.json mini-game-host/shared-sdk/runtime-backend.js tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/minigame-host-backend-contract-regression.cjs tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs
git commit -m "feat: mark mini game host js backends"
```

## Task 4: Native Runtime Scaffold and QuickJS-ng Build Gate

**Files:**

- Create: `native/jsbradge_runtime/README.md`
- Create: `native/jsbradge_runtime/SConstruct`
- Create: `native/jsbradge_runtime/src/register_types.cpp`
- Create: `native/jsbradge_runtime/src/register_types.h`
- Create: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Create: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Create: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Create: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Create: `godot-js-bridge-demo/addons/jsbradge_runtime/jsbradge_runtime.gdextension`
- Create: `tests/native-runtime-scaffold-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing scaffold regression**

Create `tests/native-runtime-scaffold-regression.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeDir = path.join(root, "native", "jsbradge_runtime");
const gdextensionPath = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");

for (const relativePath of [
  "SConstruct",
  "src/register_types.cpp",
  "src/register_types.h",
  "src/jsbradge_runtime.cpp",
  "src/jsbradge_runtime.h",
  "src/quickjs_runtime.cpp",
  "src/quickjs_runtime.h",
]) {
  assert.ok(fs.existsSync(path.join(nativeDir, relativePath)), `${relativePath} must exist`);
}

const runtimeHeader = fs.readFileSync(path.join(nativeDir, "src", "jsbradge_runtime.h"), "utf8");
assert.match(runtimeHeader, /class JsBradgeRuntime : public Node/);
assert.match(runtimeHeader, /load_bundle_manifest/);
assert.match(runtimeHeader, /dispatch_behaviour_event/);
assert.match(runtimeHeader, /get_runtime_snapshot/);

const quickjsHeader = fs.readFileSync(path.join(nativeDir, "src", "quickjs_runtime.h"), "utf8");
assert.match(quickjsHeader, /class QuickJsRuntime/);
assert.match(quickjsHeader, /initialize/);
assert.match(quickjsHeader, /evaluate/);

const gdextension = fs.readFileSync(gdextensionPath, "utf8");
assert.match(gdextension, /entry_symbol = "jsbradge_runtime_library_init"/);
assert.match(gdextension, /windows\.debug\.x86_64/);

console.log("Native runtime scaffold regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:native-runtime-scaffold": "node tests/native-runtime-scaffold-regression.cjs"
```

Run: `npm run test:native-runtime-scaffold`

Expected: FAIL because native files do not exist.

- [ ] **Step 3: Create GDExtension source skeleton**

Create `native/jsbradge_runtime/src/jsbradge_runtime.h`:

```cpp
#pragma once

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeRuntime : public Node {
  GDCLASS(JsBradgeRuntime, Node)

public:
  JsBradgeRuntime();
  ~JsBradgeRuntime() override;

  void initialize_runtime(const Dictionary &options);
  void load_bundle_manifest(const Dictionary &manifest);
  Dictionary dispatch_behaviour_event(const Dictionary &event);
  Dictionary get_runtime_snapshot() const;
  void dispose_runtime();

protected:
  static void _bind_methods();

private:
  bool initialized = false;
  String bundle_name;
};

} // namespace godot
```

Create `native/jsbradge_runtime/src/jsbradge_runtime.cpp`:

```cpp
#include "jsbradge_runtime.h"

#include <godot_cpp/core/class_db.hpp>

namespace godot {

JsBradgeRuntime::JsBradgeRuntime() = default;
JsBradgeRuntime::~JsBradgeRuntime() = default;

void JsBradgeRuntime::_bind_methods() {
  ClassDB::bind_method(D_METHOD("initialize_runtime", "options"), &JsBradgeRuntime::initialize_runtime);
  ClassDB::bind_method(D_METHOD("load_bundle_manifest", "manifest"), &JsBradgeRuntime::load_bundle_manifest);
  ClassDB::bind_method(D_METHOD("dispatch_behaviour_event", "event"), &JsBradgeRuntime::dispatch_behaviour_event);
  ClassDB::bind_method(D_METHOD("get_runtime_snapshot"), &JsBradgeRuntime::get_runtime_snapshot);
  ClassDB::bind_method(D_METHOD("dispose_runtime"), &JsBradgeRuntime::dispose_runtime);
}

void JsBradgeRuntime::initialize_runtime(const Dictionary &options) {
  initialized = true;
  if (options.has("bundleName")) {
    bundle_name = String(options["bundleName"]);
  }
}

void JsBradgeRuntime::load_bundle_manifest(const Dictionary &manifest) {
  if (manifest.has("name")) {
    bundle_name = String(manifest["name"]);
  }
}

Dictionary JsBradgeRuntime::dispatch_behaviour_event(const Dictionary &event) {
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
  Dictionary backend;
  backend["id"] = "editor-quickjs-ng";
  backend["kind"] = "native-embedded";
  backend["engine"] = "quickjs-ng";

  Dictionary snapshot;
  snapshot["backend"] = backend;
  snapshot["initialized"] = initialized;
  snapshot["bundleName"] = bundle_name;
  snapshot["instanceCount"] = 0;
  return snapshot;
}

void JsBradgeRuntime::dispose_runtime() {
  initialized = false;
  bundle_name = "";
}

} // namespace godot
```

Create `native/jsbradge_runtime/src/quickjs_runtime.h`:

```cpp
#pragma once

#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime {
public:
  bool initialize();
  String evaluate(const String &source, const String &filename);
  void dispose();

private:
  bool initialized = false;
};

} // namespace godot
```

Create `native/jsbradge_runtime/src/quickjs_runtime.cpp`:

```cpp
#include "quickjs_runtime.h"

namespace godot {

bool QuickJsRuntime::initialize() {
  initialized = true;
  return initialized;
}

String QuickJsRuntime::evaluate(const String &source, const String &filename) {
  if (!initialized) {
    return "quickjs_runtime_not_initialized";
  }
  return String("evaluated:") + filename + ":" + String::num_int64(source.length());
}

void QuickJsRuntime::dispose() {
  initialized = false;
}

} // namespace godot
```

- [ ] **Step 4: Register the class**

Create `native/jsbradge_runtime/src/register_types.h`:

```cpp
#pragma once

#include <godot_cpp/core/class_db.hpp>

using namespace godot;

void initialize_jsbradge_runtime_module(ModuleInitializationLevel level);
void uninitialize_jsbradge_runtime_module(ModuleInitializationLevel level);
```

Create `native/jsbradge_runtime/src/register_types.cpp`:

```cpp
#include "register_types.h"

#include "jsbradge_runtime.h"

#include <gdextension_interface.h>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>

using namespace godot;

void initialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }
  ClassDB::register_class<JsBradgeRuntime>();
}

void uninitialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }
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

- [ ] **Step 5: Add build and Godot extension files**

Create `native/jsbradge_runtime/SConstruct`:

```python
#!/usr/bin/env python
import os

env = SConscript("godot-cpp/SConstruct")
env.Append(CPPPATH=["src"])

sources = Glob("src/*.cpp")
target_path = os.path.join("bin", "jsbradge_runtime")
library = env.SharedLibrary(target=target_path, source=sources)

Default(library)
```

Create `godot-js-bridge-demo/addons/jsbradge_runtime/jsbradge_runtime.gdextension`:

```ini
[configuration]
entry_symbol = "jsbradge_runtime_library_init"
compatibility_minimum = "4.3"
reloadable = true

[libraries]
windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll"
windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"
linux.debug.x86_64 = "res://addons/jsbradge_runtime/bin/linux/debug/libjsbradge_runtime.so"
linux.release.x86_64 = "res://addons/jsbradge_runtime/bin/linux/release/libjsbradge_runtime.so"
macos.debug = "res://addons/jsbradge_runtime/bin/macos/debug/libjsbradge_runtime.dylib"
macos.release = "res://addons/jsbradge_runtime/bin/macos/release/libjsbradge_runtime.dylib"
android.debug.arm64 = "res://addons/jsbradge_runtime/bin/android/debug/arm64/libjsbradge_runtime.so"
android.release.arm64 = "res://addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so"
ios.debug = "res://addons/jsbradge_runtime/bin/ios/debug/libjsbradge_runtime.a"
ios.release = "res://addons/jsbradge_runtime/bin/ios/release/libjsbradge_runtime.a"
```

- [ ] **Step 6: Add README with exact dependency rule**

Create `native/jsbradge_runtime/README.md`:

```md
# JsBradge Native Runtime

This GDExtension is the native embedded JS runtime for editor, Windows, Android, and iOS.

Dependency rules:

- `godot-cpp` must be checked out under `native/jsbradge_runtime/godot-cpp`.
- QuickJS-ng must be integrated under `native/jsbradge_runtime/third_party/quickjs-ng` before Task 6.
- Mini-game packages must not include files from this directory.

First supported backend: QuickJS-ng.
Commercial fallback backend: NodeDevBackend, marked as `node-dev`, never as native embedded.
```

- [ ] **Step 7: Verify scaffold**

Run:

```powershell
npm run test:native-runtime-scaffold
```

Expected: PASS and prints `Native runtime scaffold regression passed.`

- [ ] **Step 8: Commit**

```powershell
git add package.json native/jsbradge_runtime godot-js-bridge-demo/addons/jsbradge_runtime tests/native-runtime-scaffold-regression.cjs
git commit -m "feat: scaffold native embedded js runtime"
```

## Task 5: Node-Mounted TS Component Host

**Files:**

- Create: `godot-js-bridge-demo/addons/jsbradge_runtime/js_script_component.gd`
- Create: `tests/js-script-component-regression.cjs`
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
- Modify: `package.json`

- [ ] **Step 1: Write the failing component regression**

Create `tests/js-script-component-regression.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const componentPath = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "js_script_component.gd");
const hostPath = path.join(root, "godot-js-bridge-demo", "scripts", "bridge", "js_behaviour_host.gd");

const component = fs.readFileSync(componentPath, "utf8");
assert.match(component, /class_name JsScriptComponent/);
assert.match(component, /@export var bundle_manifest_path/);
assert.match(component, /@export var js_class_name/);
assert.match(component, /@export var runtime_path/);
assert.match(component, /func _ready\(\)/);
assert.match(component, /dispatch_behaviour_event/);

const host = fs.readFileSync(hostPath, "utf8");
assert.match(host, /editor_ts_host_client_path/);
assert.match(host, /runtime_backend_path/);
assert.match(host, /native-embedded|runtime_backend/);
assert.doesNotMatch(host, /shoot_ball|record_score|record_prescore/);

console.log("JS script component regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:js-script-component": "node tests/js-script-component-regression.cjs"
```

Run: `npm run test:js-script-component`

Expected: FAIL because `js_script_component.gd` does not exist.

- [ ] **Step 3: Create node-mounted component**

Create `godot-js-bridge-demo/addons/jsbradge_runtime/js_script_component.gd`:

```gdscript
extends Node
class_name JsScriptComponent

@export var runtime_path: NodePath = NodePath("/root/Main/JsBradgeRuntime")
@export var target_node_path: NodePath = NodePath("..")
@export_file("*.json") var bundle_manifest_path := ""
@export var js_class_name := ""
@export var object_handle := ""
@export var auto_process_updates := true

var _runtime: Object
var _target: Node
var _started := false


func _ready() -> void:
	call_deferred("_start_js_component")


func _process(delta: float) -> void:
	if not _started or not auto_process_updates:
		return
	_dispatch("godot.behaviour.update", {
		"className": js_class_name,
		"handle": object_handle,
		"delta": delta
	})


func _start_js_component() -> void:
	_runtime = get_node_or_null(runtime_path)
	_target = get_node_or_null(target_node_path)
	if _runtime == null:
		push_error("js_runtime_missing")
		return
	if _target == null:
		push_error("js_component_target_missing")
		return
	if js_class_name == "":
		push_error("js_class_name_missing")
		return
	if object_handle == "":
		object_handle = "js_component_%s_%d" % [String(_target.name).replace(" ", "_"), _target.get_instance_id()]
	if bundle_manifest_path != "" and _runtime.has_method("load_bundle_manifest"):
		_runtime.load_bundle_manifest(_load_manifest(bundle_manifest_path))
	_started = true
	_dispatch("godot.behaviour.start", {
		"className": js_class_name,
		"handle": object_handle,
		"nodePath": String(_target.get_path())
	})


func _dispatch(event_type: String, payload: Dictionary) -> void:
	if _runtime != null and _runtime.has_method("dispatch_behaviour_event"):
		_runtime.dispatch_behaviour_event({
			"type": event_type,
			"payload": payload,
			"timestamp": Time.get_ticks_msec()
		})


func _load_manifest(path: String) -> Dictionary:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {}
	var parsed = JSON.parse_string(file.get_as_text())
	if typeof(parsed) == TYPE_DICTIONARY:
		return parsed
	return {}
```

- [ ] **Step 4: Extend existing host with runtime backend path**

Modify `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`:

```gdscript
@export var runtime_backend_path: NodePath = NodePath("../JsBradgeRuntime")
```

In `_emit_behaviour_event`, before the editor TS host branch, add:

```gdscript
	var runtime_backend := get_node_or_null(runtime_backend_path)
	if runtime_backend != null and runtime_backend.has_method("dispatch_behaviour_event"):
		runtime_backend.dispatch_behaviour_event(event)
		return
```

This keeps `EditorTsHostClient` as fallback and makes native embedded backend the editor commercial path.

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:js-script-component
npm run test:godot-basketball-review-regression
```

Expected: both PASS.

- [ ] **Step 6: Commit**

```powershell
git add package.json godot-js-bridge-demo/addons/jsbradge_runtime/js_script_component.gd godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd tests/js-script-component-regression.cjs
git commit -m "feat: add node-mounted ts script component"
```

## Task 6: QuickJS-ng Embedded Execution

**Files:**

- Create: `native/jsbradge_runtime/third_party/quickjs-ng/README.md`
- Modify: `native/jsbradge_runtime/SConstruct`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
- Create: `tests/native-quickjs-runtime-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing QuickJS source integration regression**

Create `tests/native-quickjs-runtime-regression.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeDir = path.join(root, "native", "jsbradge_runtime");
const sconstruct = fs.readFileSync(path.join(nativeDir, "SConstruct"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(nativeDir, "src", "quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(nativeDir, "src", "quickjs_runtime.cpp"), "utf8");
const runtimeSource = fs.readFileSync(path.join(nativeDir, "src", "jsbradge_runtime.cpp"), "utf8");

assert.match(sconstruct, /third_party\/quickjs-ng/);
assert.match(sconstruct, /quickjs\.c/);
assert.match(quickjsHeader, /JSRuntime \*runtime/);
assert.match(quickjsHeader, /JSContext \*context/);
assert.match(quickjsSource, /JS_NewRuntime/);
assert.match(quickjsSource, /JS_NewContext/);
assert.match(quickjsSource, /JS_Eval/);
assert.match(quickjsSource, /JS_FreeRuntime/);
assert.match(runtimeSource, /quickjs\.initialize/);
assert.match(runtimeSource, /quickjs\.evaluate/);

console.log("Native QuickJS runtime regression passed.");
```

- [ ] **Step 2: Add the npm script**

Modify `package.json` scripts:

```json
"test:native-quickjs-runtime": "node tests/native-quickjs-runtime-regression.cjs"
```

Run: `npm run test:native-quickjs-runtime`

Expected: FAIL because QuickJS C API symbols are not referenced.

- [ ] **Step 3: Add QuickJS-ng vendor rule**

Create `native/jsbradge_runtime/third_party/quickjs-ng/README.md`:

```md
# QuickJS-ng

Place QuickJS-ng source files here from https://github.com/quickjs-ng/quickjs.

Required files for the first native backend:

- quickjs.c
- quickjs.h
- quickjs-libc.c
- quickjs-libc.h
- libregexp.c
- libregexp.h
- libunicode.c
- libunicode.h
- cutils.c
- cutils.h
- dtoa.c
- dtoa.h

The implementation plan pins the backend to QuickJS-ng first. V8 and JavaScriptCore are separate later backend tasks.
```

Modify `native/jsbradge_runtime/SConstruct`:

```python
quickjs_dir = "third_party/quickjs-ng"
env.Append(CPPPATH=[quickjs_dir])
quickjs_sources = [
    f"{quickjs_dir}/quickjs.c",
    f"{quickjs_dir}/quickjs-libc.c",
    f"{quickjs_dir}/libregexp.c",
    f"{quickjs_dir}/libunicode.c",
    f"{quickjs_dir}/cutils.c",
    f"{quickjs_dir}/dtoa.c",
]
sources = Glob("src/*.cpp") + quickjs_sources
```

- [ ] **Step 4: Replace the placeholder runtime with QuickJS C API**

Modify `native/jsbradge_runtime/src/quickjs_runtime.h`:

```cpp
#pragma once

extern "C" {
#include "quickjs.h"
}

#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime {
public:
  QuickJsRuntime();
  ~QuickJsRuntime();

  bool initialize();
  String evaluate(const String &source, const String &filename);
  void dispose();

private:
  JSRuntime *runtime = nullptr;
  JSContext *context = nullptr;
};

} // namespace godot
```

Modify `native/jsbradge_runtime/src/quickjs_runtime.cpp`:

```cpp
#include "quickjs_runtime.h"

namespace godot {

QuickJsRuntime::QuickJsRuntime() = default;

QuickJsRuntime::~QuickJsRuntime() {
  dispose();
}

bool QuickJsRuntime::initialize() {
  if (runtime != nullptr && context != nullptr) {
    return true;
  }
  runtime = JS_NewRuntime();
  if (runtime == nullptr) {
    return false;
  }
  context = JS_NewContext(runtime);
  if (context == nullptr) {
    JS_FreeRuntime(runtime);
    runtime = nullptr;
    return false;
  }
  return true;
}

String QuickJsRuntime::evaluate(const String &source, const String &filename) {
  if (context == nullptr) {
    return "quickjs_runtime_not_initialized";
  }
  CharString source_utf8 = source.utf8();
  CharString filename_utf8 = filename.utf8();
  JSValue value = JS_Eval(
      context,
      source_utf8.get_data(),
      source_utf8.length(),
      filename_utf8.get_data(),
      JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(value)) {
    JSValue exception = JS_GetException(context);
    const char *message = JS_ToCString(context, exception);
    String result = message == nullptr ? "quickjs_exception" : String(message);
    JS_FreeCString(context, message);
    JS_FreeValue(context, exception);
    JS_FreeValue(context, value);
    return result;
  }
  const char *text = JS_ToCString(context, value);
  String result = text == nullptr ? "" : String(text);
  JS_FreeCString(context, text);
  JS_FreeValue(context, value);
  return result;
}

void QuickJsRuntime::dispose() {
  if (context != nullptr) {
    JS_FreeContext(context);
    context = nullptr;
  }
  if (runtime != nullptr) {
    JS_FreeRuntime(runtime);
    runtime = nullptr;
  }
}

} // namespace godot
```

- [ ] **Step 5: Call QuickJS from `JsBradgeRuntime`**

Modify `native/jsbradge_runtime/src/jsbradge_runtime.h`:

```cpp
#include "quickjs_runtime.h"
```

Add private member:

```cpp
QuickJsRuntime quickjs;
```

Modify `initialize_runtime` in `jsbradge_runtime.cpp`:

```cpp
initialized = quickjs.initialize();
```

Modify `load_bundle_manifest`:

```cpp
quickjs.evaluate("globalThis.__jsbradgeNativeRuntimeReady = true; 'ok';", "jsbradge-bootstrap.js");
```

- [ ] **Step 6: Verify static gate**

Run:

```powershell
npm run test:native-quickjs-runtime
```

Expected: PASS.

- [ ] **Step 7: Build native extension when dependencies are present**

If `native/jsbradge_runtime/godot-cpp/SConstruct` and `native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c` exist, run:

```powershell
scons -C native/jsbradge_runtime target=template_debug platform=windows
```

Expected: shared library is created under `native/jsbradge_runtime/bin/`.

If those dependencies are not present, record that the static source gate passed and do not claim binary build success.

- [ ] **Step 8: Commit**

```powershell
git add package.json native/jsbradge_runtime tests/native-quickjs-runtime-regression.cjs
git commit -m "feat: wire quickjs native runtime"
```

## Task 7: Editor Embedded Runtime Acceptance

**Files:**

- Create: `godot-js-bridge-demo/tests/headless_embedded_js_runtime_validation.gd`
- Create: `tests/run-godot-embedded-js-runtime-validation.cjs`
- Modify: `package.json`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`

- [ ] **Step 1: Write Godot headless validation**

Create `godot-js-bridge-demo/tests/headless_embedded_js_runtime_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var scene := load("res://scenes/basketball/basketball_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame

	var runtime := scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("embedded_runtime_missing")
		quit(1)
		return
	if not runtime.has_method("get_runtime_snapshot"):
		printerr("embedded_runtime_snapshot_missing")
		quit(1)
		return
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("embedded_runtime_kind_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("embedded_runtime_engine_invalid")
		quit(1)
		return

	var component := scene.find_child("JsScriptComponent", true, false)
	if component == null:
		printerr("js_script_component_missing")
		quit(1)
		return

	print("embedded_js_runtime_validation_passed")
	quit(0)
```

- [ ] **Step 2: Write Node runner**

Create `tests/run-godot-embedded-js-runtime-validation.cjs`:

```js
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
  "res://tests/headless_embedded_js_runtime_validation.gd",
], {
  cwd: root,
  encoding: "utf8",
  timeout: 120000,
});

assert.equal(result.status, 0, result.stderr || result.stdout);
assert.match(result.stdout + result.stderr, /embedded_js_runtime_validation_passed/);
console.log("Godot embedded JS runtime validation passed.");
```

- [ ] **Step 3: Add the npm script**

Modify `package.json` scripts:

```json
"test:godot-embedded-js-runtime": "node tests/run-godot-embedded-js-runtime-validation.cjs"
```

Run: `npm run test:godot-embedded-js-runtime`

Expected: FAIL because the scene does not yet contain `JsBradgeRuntime` and `JsScriptComponent`.

- [ ] **Step 4: Add runtime and component nodes to Basketball scene**

Modify `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`:

```ini
[ext_resource type="Script" path="res://addons/jsbradge_runtime/js_script_component.gd" id="js_script_component"]

[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="."]

[node name="JsScriptComponent" type="Node" parent="BasketballGameManager"]
script = ExtResource("js_script_component")
runtime_path = NodePath("../../JsBradgeRuntime")
target_node_path = NodePath("..")
bundle_manifest_path = "res://../sample-game/puerts-basketball/jsbradge.bundle.json"
js_class_name = "JSGameManager"
object_handle = "basketball_manager"
```

This task must not replace `JsBradgeRuntime` with a GDScript fallback runtime. If the native class cannot be resolved, keep the test failing and finish the native build gate first.

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:godot-embedded-js-runtime
npm run test:godot-basketball-review-regression
```

Expected: both PASS. The validation must report `backend.kind = native-embedded`.

- [ ] **Step 6: Commit**

```powershell
git add package.json godot-js-bridge-demo/tests/headless_embedded_js_runtime_validation.gd tests/run-godot-embedded-js-runtime-validation.cjs godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn
git commit -m "test: add editor embedded js runtime acceptance"
```

## Task 8: Windows Native Export Gate

**Files:**

- Create: `tests/run-godot-windows-embedded-export.cjs`
- Create: `tests/windows-embedded-runtime-regression.cjs`
- Modify: `godot-js-bridge-demo/export_presets.cfg`
- Modify: `package.json`

- [ ] **Step 1: Write the Windows package regression**

Create `tests/windows-embedded-runtime-regression.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo", "export_presets.cfg"), "utf8");
assert.match(exportPresets, /\[preset\.\d+\]/);
assert.match(exportPresets, /name="Windows Embedded JS"/);
assert.match(exportPresets, /platform="Windows Desktop"/);
assert.match(exportPresets, /addons\/jsbradge_runtime/);

const gdextension = fs.readFileSync(path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"), "utf8");
assert.match(gdextension, /windows\.release\.x86_64/);

console.log("Windows embedded runtime regression passed.");
```

- [ ] **Step 2: Add scripts**

Modify `package.json` scripts:

```json
"test:windows-embedded-runtime": "node tests/windows-embedded-runtime-regression.cjs",
"test:godot-windows-embedded-export": "node tests/run-godot-windows-embedded-export.cjs"
```

Run: `npm run test:windows-embedded-runtime`

Expected: FAIL until export preset exists.

- [ ] **Step 3: Add Windows export preset**

Modify `godot-js-bridge-demo/export_presets.cfg` to include a preset:

```ini
[preset.2]
name="Windows Embedded JS"
platform="Windows Desktop"
runnable=true
dedicated_server=false
custom_features=""
export_filter="all_resources"
include_filter="addons/jsbradge_runtime/**,scenes/**,scripts/**,assets/**"
exclude_filter=""
export_path="build/windows-embedded-js/JsBradge.exe"
encryption_include_filters=""
encryption_exclude_filters=""
encrypt_pck=false
encrypt_directory=false
```

Adjust the preset index to the next free number in the file.

- [ ] **Step 4: Add export runner**

Create `tests/run-godot-windows-embedded-export.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const output = path.join(projectPath, "build", "windows-embedded-js", "JsBradge.exe");
const godot = process.env.GODOT_BIN || "godot";

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--export-release",
  "Windows Embedded JS",
  output,
], {
  cwd: root,
  encoding: "utf8",
  timeout: 180000,
});

assert.equal(result.status, 0, result.stderr || result.stdout);
assert.ok(fs.existsSync(output), `Expected ${output}`);
console.log("Godot Windows embedded JS export passed.");
```

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:windows-embedded-runtime
npm run test:godot-windows-embedded-export
```

Expected: both PASS when Windows export templates are installed. If export templates are missing, the runner must fail with the Godot export error and the task remains incomplete.

- [ ] **Step 6: Commit**

```powershell
git add package.json godot-js-bridge-demo/export_presets.cfg tests/windows-embedded-runtime-regression.cjs tests/run-godot-windows-embedded-export.cjs
git commit -m "test: add windows embedded js export gate"
```

## Task 9: Android and iOS Native Export Gates

**Files:**

- Create: `tests/native-mobile-export-config-regression.cjs`
- Create: `tests/run-godot-android-embedded-export.cjs`
- Create: `tests/run-godot-ios-embedded-export.cjs`
- Modify: `godot-js-bridge-demo/export_presets.cfg`
- Modify: `package.json`

- [ ] **Step 1: Write mobile export config regression**

Create `tests/native-mobile-export-config-regression.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo", "export_presets.cfg"), "utf8");
const gdextension = fs.readFileSync(path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"), "utf8");

assert.match(exportPresets, /name="Android Embedded JS"/);
assert.match(exportPresets, /platform="Android"/);
assert.match(exportPresets, /name="iOS Embedded JS"/);
assert.match(exportPresets, /platform="iOS"/);
assert.match(gdextension, /android\.release\.arm64/);
assert.match(gdextension, /ios\.release/);

console.log("Native mobile export config regression passed.");
```

- [ ] **Step 2: Add npm script**

Modify `package.json` scripts:

```json
"test:native-mobile-export-config": "node tests/native-mobile-export-config-regression.cjs"
```

Run: `npm run test:native-mobile-export-config`

Expected: FAIL until Android/iOS presets exist.

- [ ] **Step 3: Add Android and iOS export preset entries**

Modify `godot-js-bridge-demo/export_presets.cfg` with the next free preset indices:

```ini
[preset.3]
name="Android Embedded JS"
platform="Android"
runnable=true
export_filter="all_resources"
include_filter="addons/jsbradge_runtime/**,scenes/**,scripts/**,assets/**"
exclude_filter=""
export_path="build/android-embedded-js/JsBradge.apk"

[preset.4]
name="iOS Embedded JS"
platform="iOS"
runnable=true
export_filter="all_resources"
include_filter="addons/jsbradge_runtime/**,scenes/**,scripts/**,assets/**"
exclude_filter=""
export_path="build/ios-embedded-js/JsBradge.ipa"
```

Do not claim APK/IPA runtime success from this config test. It only proves presets and native library mappings are present.

- [ ] **Step 4: Add Android export runner**

Create `tests/run-godot-android-embedded-export.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const output = path.join(projectPath, "build", "android-embedded-js", "JsBradge.apk");
const godot = process.env.GODOT_BIN || "godot";

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--export-release",
  "Android Embedded JS",
  output,
], {
  cwd: root,
  encoding: "utf8",
  timeout: 240000,
});

assert.equal(result.status, 0, result.stderr || result.stdout);
assert.ok(fs.existsSync(output), `Expected ${output}`);

if (process.env.JSBRADGE_ANDROID_DEVICE_SMOKE === "1") {
  const adb = process.env.ADB_BIN || "adb";
  const install = spawnSync(adb, ["install", "-r", output], { encoding: "utf8", timeout: 120000 });
  assert.equal(install.status, 0, install.stderr || install.stdout);
  const monkey = spawnSync(adb, ["shell", "monkey", "-p", "org.godotengine.jsbradge", "1"], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(monkey.status, 0, monkey.stderr || monkey.stdout);
  console.log("Godot Android embedded JS device smoke launched.");
} else {
  console.log("Godot Android embedded JS export passed. Set JSBRADGE_ANDROID_DEVICE_SMOKE=1 to require device launch.");
}
```

- [ ] **Step 5: Add iOS export runner**

Create `tests/run-godot-ios-embedded-export.cjs`:

```js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const output = path.join(projectPath, "build", "ios-embedded-js", "JsBradge.ipa");
const godot = process.env.GODOT_BIN || "godot";

if (process.platform !== "darwin") {
  throw new Error("ios_embedded_export_requires_macos_runner");
}

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--export-release",
  "iOS Embedded JS",
  output,
], {
  cwd: root,
  encoding: "utf8",
  timeout: 300000,
});

assert.equal(result.status, 0, result.stderr || result.stdout);
assert.ok(fs.existsSync(output), `Expected ${output}`);
console.log("Godot iOS embedded JS export passed.");
```

- [ ] **Step 6: Add mobile export scripts**

Modify `package.json` scripts:

```json
"test:godot-android-embedded-export": "node tests/run-godot-android-embedded-export.cjs",
"test:godot-ios-embedded-export": "node tests/run-godot-ios-embedded-export.cjs"
```

- [ ] **Step 7: Verify config and Android export**

Run:

```powershell
npm run test:native-mobile-export-config
npm run test:godot-android-embedded-export
```

Expected: both PASS when Android export templates are installed. If a device smoke is required, run:

```powershell
$env:JSBRADGE_ANDROID_DEVICE_SMOKE="1"
npm run test:godot-android-embedded-export
```

Expected: APK installs and launches on a connected Android device.

- [ ] **Step 8: Verify iOS export on macOS**

Run on a macOS runner with iOS export templates and signing configured:

```bash
npm run test:godot-ios-embedded-export
```

Expected: PASS and `godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa` exists. Do not mark iOS complete from Windows config-only evidence.

- [ ] **Step 9: Commit**

```powershell
git add package.json godot-js-bridge-demo/export_presets.cfg tests/native-mobile-export-config-regression.cjs tests/run-godot-android-embedded-export.cjs tests/run-godot-ios-embedded-export.cjs
git commit -m "test: add mobile embedded js export gates"
```

## Task 10: Cross-Backend Commercial Acceptance Matrix

**Files:**

- Create: `tests/embedded-js-runtime-commercial-acceptance.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `package.json`

- [ ] **Step 1: Write embedded runtime acceptance runner**

Create `tests/embedded-js-runtime-commercial-acceptance.cjs`:

```js
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

const commands = [
  ["npm", ["run", "test:js-runtime-backend-contract"]],
  ["npm", ["run", "test:node-dev-backend-contract"]],
  ["npm", ["run", "test:minigame-host-backend-contract"]],
  ["npm", ["run", "test:native-runtime-scaffold"]],
  ["npm", ["run", "test:js-script-component"]],
  ["npm", ["run", "test:native-quickjs-runtime"]],
  ["npm", ["run", "test:godot-embedded-js-runtime"]],
  ["npm", ["run", "test:windows-embedded-runtime"]],
  ["npm", ["run", "test:native-mobile-export-config"]],
  ["npm", ["run", "test:godot-android-embedded-export"]],
];

for (const [command, args] of commands) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  assert.equal(result.status, 0, `${command} ${args.join(" ")} failed`);
}

console.log("Embedded JS runtime commercial acceptance passed.");
```

- [ ] **Step 2: Add npm script**

Modify `package.json` scripts:

```json
"test:embedded-js-runtime-commercial-acceptance": "node tests/embedded-js-runtime-commercial-acceptance.cjs"
```

Run: `npm run test:embedded-js-runtime-commercial-acceptance`

Expected: FAIL until previous tasks are complete.

- [ ] **Step 3: Add to cross-platform acceptance**

Modify `tests/cross-platform-commercial-acceptance.cjs` command list to include:

```js
"test:embedded-js-runtime-commercial-acceptance",
```

Place it before `test:wechat-commercial-final-acceptance` so native runtime contract failures stop the acceptance early.

- [ ] **Step 4: Update matrix**

In `docs/project/mini-game-platform-commercial-matrix.md`, add rows:

```md
| Godot 编辑器 | 内嵌 JS 引擎 | 进行中 | `npm run test:godot-embedded-js-runtime` |
| Windows | 内嵌 JS 引擎导出 | 进行中 | `npm run test:windows-embedded-runtime`、`npm run test:godot-windows-embedded-export` |
| Android | 内嵌 JS 引擎导出 | 进行中 | `npm run test:godot-android-embedded-export` |
| iOS | 内嵌 JS 引擎导出 | 进行中 | `npm run test:godot-ios-embedded-export` |
| 微信小游戏 | 宿主 JS VM | 已覆盖 | `npm run test:wechat-commercial-final-acceptance` |
| 抖音小游戏 | 宿主 JS VM | 已覆盖 | `npm run test:douyin-commercial-final-acceptance` |
```

Use existing table format if the file already contains a platform table.

- [ ] **Step 5: Verify**

Run:

```powershell
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:godot-ios-embedded-export
npm run test:cross-platform-commercial-acceptance
```

Expected: all PASS only after all dependent gates pass. The iOS export command requires a macOS runner; without that evidence, the dual-runtime target is not complete.

- [ ] **Step 6: Commit**

```powershell
git add package.json tests/embedded-js-runtime-commercial-acceptance.cjs tests/cross-platform-commercial-acceptance.cjs docs/project/mini-game-platform-commercial-matrix.md
git commit -m "test: add embedded js runtime commercial acceptance"
```

## Final Verification

After all tasks are complete, run:

```powershell
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:godot-ios-embedded-export
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
npm run test:cross-platform-commercial-acceptance
git diff --check
git status --short --branch
```

Expected:

- All test commands exit 0.
- `git diff --check` prints no output.
- `git status --short --branch` shows a clean `main...origin/master` state after commits and push.

Do not claim the final dual-runtime target is complete until the editor, Windows, Android, iOS, WeChat, and Douyin gates all have passing evidence.

## Plan Self-Review

- Spec coverage: Tasks 1-3 cover unified contract, NodeDevBackend fallback, and mini-game host VM. Tasks 4-7 cover QuickJS-ng embedded editor runtime and node-mounted TS components. Task 8 covers Windows. Task 9 introduces Android/iOS export gates. Task 10 adds commercial acceptance and matrix updates.
- Placeholders: The plan avoids empty placeholders and gives exact file paths, code snippets, commands, and expected results. Mobile runtime execution smoke is intentionally not claimed in Task 9; it is a later execution gate after native libraries are produced.
- Type consistency: `native-embedded`, `minigame-host`, `node-dev`, `quickjs-ng`, `wechat-jsvm`, `douyin-jsvm`, and `createGodotJsBehaviourHost` match the spec terminology.
