# Godot Signal Callback Typed Facade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Full API Registry 生成的 Godot TS facade 补齐 Signal payload 的类型入口，减少与 GodotJS 在信号易用性上的差距，同时不把尚未闭环的运行时函数回调注册伪装成已完成能力。

**Architecture:** 生成器从 registry 的 `signals[].arguments` 读取信号参数，生成 `ClassSignalHandler` 类型别名；`connectXxx` 方法保持当前运行时真实支持的 `callbackId: string`。当前运行时仍通过已有 `connectTypedSignalById` 进入 native/minigame 信号链路；函数回调注册 ID 的真实运行时闭环单独作为下一阶段任务。

**Tech Stack:** Node.js CommonJS 生成器、TypeScript facade、Full API Registry、npm 回归门禁、中文审计文档。

---

### Task 1: Signal Handler 类型回归测试

**Files:**
- Create: `tests/godot-full-api-signal-callback-facade-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");

for (const source of [ts, dts]) {
  assert.match(source, /export type TimerTimeoutHandler = \(\) => void;/);
  assert.match(source, /connectTimeout\(callbackId: string\): void/);
  assert.match(source, /export type NavigationAgent3DWaypointReachedHandler = \(details: GodotDictionary\) => void;/);
  assert.match(source, /connectWaypointReached\(callbackId: string\): void/);
  assert.match(
    source,
    /export type Area3DBodyShapeEnteredHandler = \(bodyRid: RidVariant, body: Node3D, bodyShapeIndex: number, localShapeIndex: number\) => void;/,
  );
  assert.match(source, /connectBodyShapeEntered\(callbackId: string\): void/);
}

assert.doesNotMatch(ts, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
assert.doesNotMatch(dts, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);

console.log("Godot full API signal callback facade regression passed.");
```

- [ ] **Step 2: 运行测试确认 RED**

Run: `node tests/godot-full-api-signal-callback-facade-regression.cjs`

Expected: FAIL，原因是 `TimerTimeoutHandler`、`NavigationAgent3DWaypointReachedHandler` 等类型别名尚未生成。

- [ ] **Step 3: 把测试纳入 facade 总门禁**

在 `package.json` 的 `test:godot-full-api-typescript-facade` 中追加：

```json
"node tests/godot-full-api-signal-callback-facade-regression.cjs"
```

### Task 2: 生成 Signal Handler 类型

**Files:**
- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Generated: `js-core/generated/godot.full.generated.ts`
- Generated: `js-core/generated/godot.full.generated.d.ts`

- [ ] **Step 1: 增加 handler 命名和签名生成函数**

新增函数：

```js
function exportedSignalHandlerName(cls, signal) {
  return safeIdentifier(`${cls.name}${pascalExportName(signal.name)}Handler`, "GodotSignalHandler");
}

function emitSignalHandlerType(cls, signal) {
  const argNames = uniqueArgumentNames(signal.arguments || []);
  const args = (signal.arguments || []).map((arg, index) => `${argNames[index]}: ${tsType(arg.type)}`).join(", ");
  return `export type ${exportedSignalHandlerName(cls, signal)} = (${args}) => void;`;
}
```

- [ ] **Step 2: 保持 runtime class signal 方法签名真实**

`emitSignal` 的入参继续保持：

```ts
connectXxx(callbackId: string): void;
```

原因：当前 typed signal 运行时只接受 callbackId 字符串，尚未实现函数对象自动注册。不能让 TypeScript 类型比真实运行时能力更乐观。

- [ ] **Step 3: 修改 d.ts class signal 声明**

声明继续保持：

```ts
connectXxx(callbackId: string): void;
```

- [ ] **Step 4: 在 TS 与 d.ts 文件头部输出全部 signal handler 类型**

在类定义前加入：

```js
const signalHandlerTypes = registry.classes.flatMap((cls) => (cls.signals || []).map((signal) => emitSignalHandlerType(cls, signal))).join("\n");
```

并将其写入 `godot.full.generated.ts` 与 `godot.full.generated.d.ts`。

- [ ] **Step 5: 生成并验证 GREEN**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: PASS，生成文件包含信号参数类型别名，signal 连接方法仍只暴露真实支持的 `callbackId: string`。

### Task 3: 商业审计边界更新

**Files:**
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: 更新 GodotJS 对比报告**

把“Signal payload 仍需深化”改为“Signal payload handler 类型入口已生成，函数回调注册运行时闭环仍需深化”。

- [ ] **Step 2: 更新最终审计生成器**

增加 `signalCallbackFacadeEvidence` 检查，至少包含：

```js
"TimerTimeoutHandler",
"NavigationAgent3DWaypointReachedHandler",
"Area3DBodyShapeEnteredHandler",
"connectWaypointReached(callbackId: string)"
```

审计报告必须明确：类型入口已覆盖，connect 方法仍只暴露真实支持的 callbackId 字符串，运行时函数对象自动注册仍是下一阶段。

- [ ] **Step 3: 更新审计回归测试**

断言报告包含 `signalCallbackFacadeEvidence=true`，并包含“connect 方法仍只暴露当前运行时真实支持的 callbackId 字符串入口”和“运行时函数对象自动注册仍是下一阶段”。

- [ ] **Step 4: 运行审计门禁**

Run: `npm.cmd run test:full-commercial-framework-v2`

Expected: PASS。

### Task 4: 阶段总验证、提交和推送

**Files:**
- All modified files from Task 1-3.

- [ ] **Step 1: 运行高性能阶段门禁**

Run: `npm.cmd run test:high-performance-commercial-next`

Expected: PASS。

- [ ] **Step 2: 运行中文可读性门禁**

Run: `npm.cmd run test:commercial-source-chinese-readability`

Expected: PASS。

- [ ] **Step 3: 检查 diff**

Run: `git diff --check`

Expected: no output, exit 0。

- [ ] **Step 4: 提交并推送**

```bash
git add .
git commit -m "feat: type godot signal callback facade"
git push
```

Expected: branch `codex/full-commercial-framework` pushed successfully。

---

## 自检

- Spec 覆盖：Task 1-2 覆盖 Signal payload 类型入口；Task 3 覆盖 GodotJS 商业差距和最终审计边界；Task 4 覆盖验证、提交、推送。
- 非目标：本阶段不完成函数对象到 callbackId 的运行时自动注册，不把函数对象参数暴露为可用 API，不宣称 signal callback runtime 已完整商业闭环。
- 占位扫描：无 TBD/TODO/implement later。
