# Godot Signal Callback Runtime Registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 typed/full API 的 `connectXxx(fn)` 不停留在类型 facade，而是真实注册为 callbackId，并能被 native `godot.signal` 事件回调。

**Architecture:** native 层继续只接收稳定的 `callbackId: string`，JS typed API 层负责把函数对象注册到模块级 callback registry。`GodotJsBehaviourHost.receiveEvent()` 作为 native bootstrap 的事件入口，接收 `godot.signal` 后分发到 registry。

**Tech Stack:** TypeScript、Node.js 回归测试、Godot typed binding 生成器、Superpowers TDD。

---

### Task 1: typed signal callback registry

**Files:**
- Modify: `js-core/godot-typed-api.ts`
- Test: `tests/godot-typed-signal-callback-registry-regression.mjs`

- [ ] **Step 1: Write the failing test**

Create `tests/godot-typed-signal-callback-registry-regression.mjs` with this behavior:

```js
import assert from "node:assert/strict";

import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_SIGNAL_IDS,
  Node,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";

const bridge = createMemoryTypedBindingBridge();
const node = new Node(bridge.wrapTypedObject(GODOT_TYPED_CLASS_IDS.Node, "node_1"));
const received = [];

node.connectReady((...args) => {
  received.push(args);
});

assert.equal(bridge.signalConnections.length, 1);
const connection = bridge.signalConnections[0];
assert.equal(connection.classId, GODOT_TYPED_CLASS_IDS.Node);
assert.equal(connection.signalId, GODOT_TYPED_SIGNAL_IDS["Node.ready"]);
assert.match(connection.callbackId, /^jsb_signal_cb_\d+$/);

assert.equal(
  dispatchTypedSignalCallback({
    callbackId: connection.callbackId,
    signalName: "ready",
    args: ["payload"],
  }),
  true,
);
assert.deepEqual(received, [["payload"]]);
assert.equal(dispatchTypedSignalCallback({ callbackId: "missing", signalName: "ready", args: [] }), false);

console.log("Godot typed signal callback registry regression passed.");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd run build && node tests/godot-typed-signal-callback-registry-regression.mjs`

Expected: FAIL because `dispatchTypedSignalCallback` is not exported and generated `connectReady` still requires `callbackId: string`.

- [ ] **Step 3: Write minimal implementation**

In `js-core/godot-typed-api.ts` add:

```ts
export type TypedSignalCallback = (...args: readonly GodotVariant[]) => unknown;
export interface TypedSignalEventPayload {
  readonly callbackId?: unknown;
  readonly signalName?: unknown;
  readonly args?: readonly GodotVariant[];
}
```

Add module-level registry functions:

```ts
const typedSignalCallbacks = new Map<string, TypedSignalCallback>();
let nextTypedSignalCallbackId = 1;

export function registerTypedSignalCallback(callback: TypedSignalCallback): string {
  const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
  typedSignalCallbacks.set(callbackId, callback);
  return callbackId;
}

export function unregisterTypedSignalCallback(callbackId: string): boolean {
  return typedSignalCallbacks.delete(callbackId);
}

export function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean {
  const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
  const callback = typedSignalCallbacks.get(callbackId);
  if (typeof callback !== "function") {
    return false;
  }
  callback(...(Array.isArray(payload.args) ? payload.args : []));
  return true;
}
```

Change `TypedGodotObject.connectTypedSignalById(signalId, callback)` to accept `string | TypedSignalCallback`; if it receives a function, call `registerTypedSignalCallback(callback)` and pass the generated string to native.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd run build && node tests/godot-typed-signal-callback-registry-regression.mjs`

Expected: PASS.

### Task 2: BehaviourHost signal event entry

**Files:**
- Modify: `js-core/behaviour-runtime.ts`
- Test: `tests/godot-behaviour-signal-event-regression.mjs`

- [ ] **Step 1: Write the failing test**

Create `tests/godot-behaviour-signal-event-regression.mjs`:

```js
import assert from "node:assert/strict";

import {
  GodotJsBehaviourHost,
  createMemoryTypedBindingBridge,
  registerTypedSignalCallback,
} from "../dist/js-core/index.js";

const bridge = {
  call() {
    return null;
  },
};
const typedBridge = createMemoryTypedBindingBridge();
const host = new GodotJsBehaviourHost({}, bridge, { typedBridge });
const received = [];
const callbackId = registerTypedSignalCallback((value) => received.push(value));

assert.deepEqual(
  host.receiveEvent({
    type: "godot.signal",
    payload: { callbackId, signalName: "pressed", args: ["ok"] },
  }),
  { status: "signal_dispatched", callbackId },
);
assert.deepEqual(received, ["ok"]);
assert.deepEqual(
  host.receiveEvent({
    type: "godot.signal",
    payload: { callbackId: "missing", signalName: "pressed", args: [] },
  }),
  { status: "signal_callback_missing", callbackId: "missing" },
);
assert.deepEqual(host.receiveEvent({ type: "wechat.touch_start", payload: {} }), { status: "ignored" });

console.log("Godot behaviour signal event regression passed.");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd run build && node tests/godot-behaviour-signal-event-regression.mjs`

Expected: FAIL because `GodotJsBehaviourHost.receiveEvent` does not exist.

- [ ] **Step 3: Write minimal implementation**

In `js-core/behaviour-runtime.ts`, import `dispatchTypedSignalCallback`, add `receiveEvent(event)` to `GodotJsBehaviourHost`, and return deterministic statuses:

```ts
receiveEvent(event: GodotBehaviourEvent): { readonly status: string; readonly callbackId?: string } {
  if (event.type !== "godot.signal") return { status: "ignored" };
  const callbackId = typeof event.payload?.callbackId === "string" ? event.payload.callbackId : "";
  const dispatched = dispatchTypedSignalCallback({
    callbackId,
    signalName: event.payload?.signalName,
    args: Array.isArray(event.payload?.args) ? event.payload.args : [],
  });
  return dispatched ? { status: "signal_dispatched", callbackId } : { status: "signal_callback_missing", callbackId };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd run build && node tests/godot-behaviour-signal-event-regression.mjs`

Expected: PASS.

### Task 3: generated API signatures

**Files:**
- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tests/godot-full-api-signal-callback-facade-regression.cjs`
- Generated: `js-core/generated/godot.full.generated.ts`
- Generated: `js-core/generated/godot.full.generated.d.ts`
- Generated: `js-core/generated/godot.typed.generated.ts`
- Generated: `js-core/generated/godot.typed.generated.d.ts`

- [ ] **Step 1: Update tests first**

Change the full API facade test to require signatures like:

```js
assert.match(source, /connectTimeout\(callback: TimerTimeoutHandler \| string\): void/);
assert.match(source, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
assert.match(source, /connectBodyShapeEntered\(callback: Area3DBodyShapeEnteredHandler \| string\): void/);
```

Add source checks to `tests/godot-typed-signal-callback-registry-regression.mjs`:

```js
const typedSource = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
assert.match(typedSource, /connectReady\(callback: TypedSignalCallback \| string\): void/);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: FAIL because generated connect signatures still use `callbackId: string`.

- [ ] **Step 3: Update generators**

In the full API generator:

```js
`  ${publicName}(callback: ${exportedSignalHandlerName(cls, signal)} | string): void {`
`    this.connectTypedSignalById(GODOT_FULL_SIGNAL_IDS[${key}], callback);`
```

In declarations:

```js
lines.push(`  ${publicName}(callback: ${exportedSignalHandlerName(cls, signal)} | string): void;`);
```

In the typed binding generator:

```js
connectTypedSignal(signalId: number, callback: TypedSignalCallback | string): void
connectReady(callback: TypedSignalCallback | string): void
```

Also import `type TypedSignalCallback` in generated files.

- [ ] **Step 4: Regenerate and verify**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: PASS.

Run: `npm.cmd run build && node tests/godot-typed-signal-callback-registry-regression.mjs`

Expected: PASS.

### Task 4: audit boundary update

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: Write failing audit assertions**

Require the audit to state:

```text
函数对象自动注册到 callbackId 的运行时闭环：已完成
native 仍只接收 callbackId 字符串，函数对象只存在于 JS typed callback registry
```

- [ ] **Step 2: Run audit regression to verify it fails**

Run: `node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: FAIL because the audit still says this is the next stage.

- [ ] **Step 3: Update audit generator and docs**

Update wording to reflect the completed runtime callback registry, while keeping the boundary that arbitrary `Callable` arguments and all signal payload conversions are not claimed as complete.

- [ ] **Step 4: Run audit regression to verify it passes**

Run: `npm.cmd run generate:full-commercial-framework-final-audit && node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: PASS.

### Task 5: final verification and commit

**Files:**
- All changed files from Tasks 1-4.

- [ ] **Step 1: Run focused verification**

Run:

```bash
npm.cmd run build
node tests/godot-typed-signal-callback-registry-regression.mjs
node tests/godot-behaviour-signal-event-regression.mjs
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:godot-typed-api
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: every command exits 0.

- [ ] **Step 2: Review diff**

Run: `git diff --stat` and inspect changed runtime/generator/test/doc files.

- [ ] **Step 3: Commit and push**

Run:

```bash
git add docs/superpowers/plans/2026-07-02-godot-signal-callback-runtime-registry.md js-core/godot-typed-api.ts js-core/behaviour-runtime.ts tools/generate-godot-full-api/generate-godot-full-api.cjs tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs tests/godot-typed-signal-callback-registry-regression.mjs tests/godot-behaviour-signal-event-regression.mjs tests/godot-full-api-signal-callback-facade-regression.cjs tools/full-commercial-framework-audit/generate-final-audit.cjs tests/full-commercial-framework-final-audit-regression.cjs docs/project/full-commercial-framework-final-audit.md docs/project/godotjs-full-commercial-gap-audit.md js-core/generated/godot.full.generated.ts js-core/generated/godot.full.generated.d.ts js-core/generated/godot.typed.generated.ts js-core/generated/godot.typed.generated.d.ts dist/js-core
git commit -m "feat: register typed signal function callbacks"
git push
```

Expected: commit and push succeed.
