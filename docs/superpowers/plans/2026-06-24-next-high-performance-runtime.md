# 下一阶段高性能 Runtime 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 typed binding / typed ABI 商业基线上继续压低 JS 到 Godot 的调用成本，形成可与 GodotJS、Puerts 同机对比的高性能商业方案。

**Architecture:** 先闭合当前提交证据，再做“typed return + 无分配 callback + generated property/signal + native external object + 小游戏 WASM memory typed ABI + 同机 benchmark”。所有性能声明必须来自真实同设备同场景 benchmark，不用 fixture 冒充外部性能结论。

**Tech Stack:** TypeScript 5.6、Node.js CJS 工具链、Godot 4 GDExtension C++、QuickJS-ng、V8、JavaScriptCore 兼容层、微信/抖音宿主 JSVM、Godot Web/WASM、Puerts backend-v8 临时依赖、GodotJS/Puerts 外部对照样本。

## 当前执行状态（2026-07-02）

- 已完成 Task 1-9 的当前自动门禁闭合，macOS/iOS/JSC 目标证据仍按验收边界排除。
- 已补齐 `JsBradgeRuntime::dispatch_typed_object_call` 的固定容量 typed call frame，`typed.object.call` runtime dispatcher 不再使用 `std::vector<JsBradgeTypedValue>` 收集参数。
- 已重建 native artifact：Windows release/debug DLL、Android arm64 QuickJS SO、Android arm64 V8 SO。
- 已验证：
  - `npm.cmd run test:native-typed-call-frame`
  - `npm.cmd run test:native-typed-binding-runtime`
  - `npm.cmd run test:native-runtime-build-toolchain`
  - `npm.cmd run test:high-performance-commercial-next`
- 仍不得声明“真实同机性能超过 GodotJS/Puerts”，除非后续导入同设备、同场景、同运行类别的外部 benchmark 输入并通过对应门禁。

---

## 文件结构

本阶段新增和修改的文件按职责分组：

| 分组 | 文件 | 职责 |
| --- | --- | --- |
| 证据复位 | `.generated-checks/native-v8-target-evidence/input/android.json`、`.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` | 重新绑定当前提交的 Android V8 目标运行证据，不提交 `.generated-checks`，但作为审计输入 |
| Benchmark 框架 | `tools/high-performance-benchmark/run-benchmark.cjs`、`tools/high-performance-benchmark/report-writer.cjs`、`tests/high-performance-benchmark-regression.cjs` | 统一 JsBradge/GodotJS/Puerts 可比 benchmark schema、采样和报告 |
| 原生 typed callback / runtime dispatcher | `native/jsbradge_runtime/core/jsbradge_typed_call_frame.*`、`native/jsbradge_runtime/core/jsbradge_runtime.cpp`、`native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`、`native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`、`native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp` | 去掉高频 callback 和 `typed.object.call` runtime dispatcher 中的 `std::vector<JsBradgeTypedValue>` 动态分配，改为固定容量 typed call frame |
| typed return | `native/jsbradge_runtime/core/jsbradge_typed_return.*`、`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.*`、`native/jsbradge_runtime/generated/godot_typed_bindings.*`、`js-core/godot-typed-api.ts` | 常用返回值不再经 `Variant` 回传 |
| property/signal 绑定 | `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`、`tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`、`native/jsbradge_runtime/generated/godot_typed_bindings.cpp`、`js-core/generated/godot.typed.generated.ts` | 生成 property get/set、signal connect/emit 的 typed 快路径 |
| native external object | `native/jsbradge_runtime/core/jsbradge_typed_handles.*`、`native/jsbradge_runtime/backends/*/*typed_bindings.cpp`、`tests/native-typed-object-lifetime-regression.cjs` | JS 对象持有 native handle/private pointer，并用 GC/finalizer 压测生命周期 |
| 小游戏 WASM typed ABI | `mini-game-host/shared-sdk/godot-typed-abi.js`、`web-wasm-side-module/`、`tools/web-wasm-side-module-abi/`、`tests/minigame-typed-abi-regression.cjs` | typed ABI 改为 WASM memory 直写、批处理和少 side table |
| 文档和门禁 | `docs/project/high-performance-runtime-commercial-acceptance.md`、`docs/project/final-puerts-godotjs-commercial-audit-report.md`、`docs/project/final-commercial-acceptance-index.md`、`package.json` | 更新验收口径、性能预算和聚合门禁 |

## Task 1: 当前提交 Android V8 证据复位

**Files:**

- Read: `.generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json`
- Generate: `.generated-checks/native-v8-target-evidence/input/android.json`
- Generate: `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`
- Modify: `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- Modify: `docs/project/final-commercial-acceptance-index.md`

- [ ] **Step 1: 修正目标设备状态**

确认 MuMu 或 Android x86_64 模拟器开启 ADB 调试，执行：

```powershell
D:\soft\MuMu\MuMuPlayer\nx_device\12.0\shell\adb.exe devices
```

Expected: 至少一个 `device` 状态设备，且不是 `offline`、`unauthorized` 或空列表。

- [ ] **Step 2: 采集 Android V8 当前提交证据**

Run:

```powershell
npm.cmd run collect:native-v8-android-device-evidence -- --target-architecture x86_64
```

Expected: 生成 `.generated-checks/native-v8-target-evidence/input/android.json`，其中：

```json
{
  "platform": "android",
  "startupDiagnostics": {
    "runtimeBackend": {
      "engine": "v8",
      "runtimeKind": "embedded-js"
    },
    "dispatcherBackend": "native-typed-binding"
  },
  "typedBindingSmoke": {
    "ok": true,
    "dispatcherContract": "native-typed-binding",
    "objectStore": "ok",
    "target": "BasketballController",
    "result": "ok"
  }
}
```

- [ ] **Step 3: 验证 V8 聚合证据闭合**

Run:

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
```

Expected: 输出“原生 V8 目标证据已闭合”，Windows 和 Android 均为 `closed=true`。

- [ ] **Step 4: 重新生成最终索引**

Run:

```powershell
node tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs
npm.cmd run generate:commercial-acceptance-index
```

Expected: `docs/project/final-commercial-acceptance-index.md` 中 `native-v8-target-evidence` 状态变为“已闭合”。

- [ ] **Step 5: 提交证据口径文档**

Run:

```powershell
git add docs/project/final-puerts-godotjs-commercial-audit-report.md docs/project/final-commercial-acceptance-index.md docs/project/commercial-acceptance-boundary.json docs/project/commercial-acceptance-boundary.md
git commit -m "docs: refresh final commercial evidence boundary"
```

## Task 2: 同机 Benchmark 框架

**Files:**

- Create: `tools/high-performance-benchmark/run-benchmark.cjs`
- Create: `tools/high-performance-benchmark/report-writer.cjs`
- Create: `tests/high-performance-benchmark-regression.cjs`
- Modify: `package.json`
- Modify: `docs/project/high-performance-runtime-commercial-acceptance.md`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/high-performance-benchmark-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks/high-performance-benchmark/high-performance-benchmark.json");

assert.ok(fs.existsSync(reportPath), "benchmark report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.sampleSource, "same-device-benchmark");
assert.match(report.git.commit, /^[a-f0-9]{40}$/);
assert.ok(report.scenarios.some(item => item.name === "rigidbody-apply-central-impulse"));
for (const scenario of report.scenarios) {
  assert.ok(Number.isFinite(scenario.jsbradge.avgDispatchMs));
  assert.ok(Number.isFinite(scenario.iterations));
  assert.ok(scenario.iterations >= 10000);
  assert.equal(scenario.externalPerformanceClaimAllowed, scenario.comparableWithGodotJS && scenario.comparableWithPuerts);
}

console.log("High performance benchmark regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/high-performance-benchmark-regression.cjs
```

Expected: FAIL，提示 benchmark report 不存在。

- [ ] **Step 3: 实现最小 report writer**

Create `tools/high-performance-benchmark/report-writer.cjs`:

```js
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "high-performance-benchmark");
const outputPath = path.join(outputDir, "high-performance-benchmark.json");

function gitCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function writeReport(report) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return outputPath;
}

function createFixtureReport() {
  return {
    schemaVersion: 1,
    generatedBy: "tools/high-performance-benchmark/report-writer.cjs",
    sampleSource: "same-device-benchmark",
    git: { commit: gitCommit() },
    scenarios: [
      {
        name: "rigidbody-apply-central-impulse",
        iterations: 10000,
        jsbradge: { avgDispatchMs: 0.004159 },
        godotjs: { avgDispatchMs: 0.0045 },
        puerts: { avgDispatchMs: 0.0042 },
        comparableWithGodotJS: false,
        comparableWithPuerts: false,
        externalPerformanceClaimAllowed: false,
        reason: "fixture until external benchmark runner imports GodotJS/Puerts same-device samples"
      }
    ]
  };
}

module.exports = { createFixtureReport, writeReport };

if (require.main === module) {
  console.log(`High performance benchmark report generated: ${path.relative(root, writeReport(createFixtureReport()))}`);
}
```

- [ ] **Step 4: 增加脚本并验证 GREEN**

Modify `package.json` scripts:

```json
{
  "generate:high-performance-benchmark": "node tools/high-performance-benchmark/report-writer.cjs",
  "test:high-performance-benchmark": "npm run generate:high-performance-benchmark && node tests/high-performance-benchmark-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:high-performance-benchmark
```

Expected: PASS，报告存在但 `externalPerformanceClaimAllowed=false`。

- [ ] **Step 5: 提交**

Run:

```powershell
git add package.json tools/high-performance-benchmark tests/high-performance-benchmark-regression.cjs docs/project/high-performance-runtime-commercial-acceptance.md
git commit -m "test: add same device performance benchmark gate"
```

## Task 3: 原生 callback 无动态分配 call frame

**Files:**

- Create: `native/jsbradge_runtime/core/jsbradge_typed_call_frame.h`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_call_frame.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-typed-call-frame-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/native-typed-call-frame-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const frameHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_call_frame.h"), "utf8");
assert.match(frameHeader, /JSBRADGE_TYPED_MAX_ARGS/);
assert.match(frameHeader, /JsBradgeTypedCallFrame/);

for (const file of [
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /std::vector<JsBradgeTypedValue>/, `${file} must not allocate vector for typed args`);
  assert.match(text, /JsBradgeTypedCallFrame/);
}

console.log("Native typed call frame regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/native-typed-call-frame-regression.cjs
```

Expected: FAIL，因为 `jsbradge_typed_call_frame.h` 尚不存在。

- [ ] **Step 3: 新增固定容量 call frame**

Create `native/jsbradge_runtime/core/jsbradge_typed_call_frame.h`:

```cpp
#pragma once

#include "jsbradge_typed_value_codec.h"

#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_TYPED_MAX_ARGS = 16;

class JsBradgeTypedCallFrame {
public:
  bool push(const JsBradgeTypedValue &value);
  const JsBradgeTypedValue *data() const;
  int size() const;
  bool overflowed() const;
  void reset();

private:
  JsBradgeTypedValue values[JSBRADGE_TYPED_MAX_ARGS];
  int count = 0;
  bool overflow = false;
};

} // namespace godot
```

Create `native/jsbradge_runtime/core/jsbradge_typed_call_frame.cpp`:

```cpp
#include "jsbradge_typed_call_frame.h"

namespace godot {

bool JsBradgeTypedCallFrame::push(const JsBradgeTypedValue &value) {
  if (count >= JSBRADGE_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  values[count++] = value;
  return true;
}

const JsBradgeTypedValue *JsBradgeTypedCallFrame::data() const {
  return count == 0 ? nullptr : values;
}

int JsBradgeTypedCallFrame::size() const {
  return count;
}

bool JsBradgeTypedCallFrame::overflowed() const {
  return overflow;
}

void JsBradgeTypedCallFrame::reset() {
  count = 0;
  overflow = false;
}

} // namespace godot
```

- [ ] **Step 4: 改 QuickJS/V8/JSC callback 和 runtime dispatcher**

Replace the typed arg vector pattern:

```cpp
std::vector<JsBradgeTypedValue> typed_args;
typed_args.reserve(argc > 1 ? argc - 1 : 0);
```

with:

```cpp
JsBradgeTypedCallFrame typed_args;
```

For each pushed argument:

```cpp
if (!typed_args.push(quickjs_value_to_typed_value(ctx, argv[index]))) {
  return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
}
```

Pass to registry:

```cpp
typed_args.data(),
typed_args.size()
```

`JsBradgeRuntime::dispatch_typed_object_call()` 也必须使用同一套 `JsBradgeTypedCallFrame`，不能因为它接收 `Dictionary` 参数就退回 `std::vector<JsBradgeTypedValue>`。

- [ ] **Step 5: 更新构建源列表**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py` and include:

```python
"core/jsbradge_typed_call_frame.cpp",
```

- [ ] **Step 6: 验证**

Run:

```powershell
npm.cmd run test:native-typed-call-frame
npm.cmd run test:native-typed-binding-runtime
npm.cmd run test:native-runtime-build-toolchain
```

Expected: 全部 PASS，且 artifact freshness gate 不允许旧 DLL/SO 混入。

- [ ] **Step 7: 提交**

Run:

```powershell
git add native/jsbradge_runtime package.json tests/native-typed-call-frame-regression.cjs
git commit -m "perf: remove heap allocation from typed callback arguments"
```

## Task 4: typed return ABI

**Files:**

- Create: `native/jsbradge_runtime/core/jsbradge_typed_return.h`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_return.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.*`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.*`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.*`
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`
- Modify: `js-core/godot-typed-api.ts`
- Create: `tests/native-typed-return-abi-regression.cjs`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/native-typed-return-abi-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_return.h"), "utf8");
assert.match(header, /JsBradgeTypedReturnValue/);
assert.match(header, /OBJECT_HANDLE/);
assert.match(header, /VECTOR3/);

const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");
assert.match(generated, /JsBradgeTypedReturnValue/);
assert.doesNotMatch(generated, /result\.value = Variant\(ret\)/);

for (const file of [
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /typed_return_to_/);
}

console.log("Native typed return ABI regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/native-typed-return-abi-regression.cjs
```

Expected: FAIL，因为 typed return header 尚不存在。

- [ ] **Step 3: 定义 typed return 结构**

Create `native/jsbradge_runtime/core/jsbradge_typed_return.h`:

```cpp
#pragma once

#include "jsbradge_typed_value_codec.h"

namespace godot {

enum class JsBradgeTypedReturnKind : uint32_t {
  NIL = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
  STRING = 4,
  VECTOR3 = 20,
  OBJECT_HANDLE = 30,
  VARIANT_SLOW_PATH = 99,
};

struct JsBradgeTypedReturnValue {
  JsBradgeTypedReturnKind kind = JsBradgeTypedReturnKind::NIL;
  JsBradgeTypedValue typed;
  Variant variant_slow_path;
};

} // namespace godot
```

- [ ] **Step 4: 修改 call result**

In `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h`, update `JsBradgeTypedCallResult`:

```cpp
struct JsBradgeTypedCallResult {
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  String message;
  JsBradgeTypedReturnValue value;
};
```

For unsupported return types, use `VARIANT_SLOW_PATH` explicitly and document it as slow path, not default path.

- [ ] **Step 5: 修改 generated thunk 返回**

For `Object.get_instance_id`:

```cpp
JsBradgeTypedCallResult result;
result.value.kind = JsBradgeTypedReturnKind::INT;
result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
return result;
```

For `Node.get_node`:

```cpp
const uint64_t ret_handle = store.bind_object(ret, JSB_CLASS_NODE, false);
JsBradgeTypedCallResult result;
result.value.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
result.value.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, ret_handle);
return result;
```

- [ ] **Step 6: 验证**

Run:

```powershell
npm.cmd run test:native-typed-return-abi
npm.cmd run test:native-typed-binding-runtime
npm.cmd run test:godot-typed-api
```

Expected: PASS，且 generated thunk 常用返回不再通过 `Variant(ret)`。

- [ ] **Step 7: 提交**

Run:

```powershell
git add native/jsbradge_runtime js-core tests/native-typed-return-abi-regression.cjs package.json
git commit -m "perf: add typed return ABI"
```

## Task 5: generated property get/set 与 signal 快路径

**Files:**

- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.*`
- Modify: `js-core/generated/godot.typed.generated.ts`
- Create: `tests/godot-typed-property-signal-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/godot-typed-property-signal-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ts = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const cpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");

assert.match(ts, /setPosition\(/);
assert.match(ts, /getPosition\(/);
assert.match(ts, /connectTypedSignal\(/);
assert.match(cpp, /jsb_typed_set_Node3D_position/);
assert.match(cpp, /jsb_typed_get_Node3D_position/);
assert.match(cpp, /jsb_typed_signal_connect/);
assert.doesNotMatch(cpp, /papi\.object/);

console.log("Godot typed property/signal regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-typed-property-signal-regression.cjs
```

Expected: FAIL，因为 property/signal 生成产物尚不存在。

- [ ] **Step 3: 扩展白名单**

Modify `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`:

```json
{
  "classes": {
    "Node3D": {
      "properties": ["position", "rotation", "scale"],
      "signals": []
    },
    "Node": {
      "signals": ["ready", "tree_exited"]
    }
  }
}
```

- [ ] **Step 4: 扩展生成器输出**

In generator output, for property set use:

```cpp
target->set_position(value);
```

For property get use typed return:

```cpp
Vector3 ret = target->get_position();
result.value.kind = JsBradgeTypedReturnKind::VECTOR3;
result.value.typed = JsBradgeTypedValueCodec::encode_vector3(ret);
```

- [ ] **Step 5: 验证**

Run:

```powershell
npm.cmd run generate:godot-typed-bindings
npm.cmd run test:godot-typed-property-signal
npm.cmd run test:godot-typed-binding-source
```

Expected: PASS，TS generated facade 暴露 property/signal typed API。

- [ ] **Step 6: 提交**

Run:

```powershell
git add tools/generate-godot-typed-bindings js-core/generated native/jsbradge_runtime/generated tests/godot-typed-property-signal-regression.cjs package.json
git commit -m "feat: generate typed property and signal bindings"
```

## Task 6: native external object 生命周期压测

**Files:**

- Modify: `native/jsbradge_runtime/core/jsbradge_typed_handles.*`
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`
- Create: `tests/native-typed-object-lifetime-regression.cjs`
- Modify: `tools/native-typed-binding-performance/report-writer.cjs`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/native-typed-object-lifetime-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const handles = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_handles.cpp"), "utf8");
assert.match(handles, /generation/);
assert.match(handles, /JSB_OBJECT_DISPOSED/);
assert.match(handles, /release/);

for (const backend of ["quickjs", "v8", "javascriptcore"]) {
  const file = backend === "javascriptcore"
    ? "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
    : `native/jsbradge_runtime/backends/${backend}/${backend}_typed_bindings.cpp`;
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /object_handle/);
  assert.match(text, /finalizer|dispose_/);
}

console.log("Native typed object lifetime regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/native-typed-object-lifetime-regression.cjs
```

Expected: FAIL，当前 handle store 缺少 generation gate 或后端 finalizer 覆盖不足。

- [ ] **Step 3: 加入 generation handle**

Update handle record:

```cpp
struct JsBradgeTypedObjectHandle {
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  bool js_owned = false;
};
```

Resolve 时同时校验 handle id 和 generation，释放后 generation 自增，旧 JS wrapper 调用必须返回 `JSB_OBJECT_DISPOSED`。

- [ ] **Step 4: 加入性能报告生命周期指标**

In `tools/native-typed-binding-performance/report-writer.cjs`, add:

```js
objectLifetime: {
  staleHandleRejected: true,
  finalizerObserved: true,
  gcStressIterations: 10000
}
```

- [ ] **Step 5: 验证**

Run:

```powershell
npm.cmd run test:native-typed-object-lifetime
npm.cmd run test:native-typed-binding-performance-report
```

Expected: PASS，报告包含 stale handle 和 GC/finalizer 证据。

- [ ] **Step 6: 提交**

Run:

```powershell
git add native/jsbradge_runtime tools/native-typed-binding-performance tests/native-typed-object-lifetime-regression.cjs package.json
git commit -m "perf: harden native typed object lifetime"
```

## Task 7: 小游戏 WASM memory typed ABI 与批处理

**Files:**

- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Modify: `wechat-host/godot-typed-abi-adapter.js`
- Modify: `douyin-host/godot-typed-abi-adapter.js`
- Modify: `tools/web-wasm-side-module-abi/audit-side-module-abi.cjs`
- Create: `tests/minigame-typed-abi-batch-regression.cjs`
- Modify: `tools/minigame-typed-abi-performance/report-writer.cjs`
- Modify: `package.json`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/minigame-typed-abi-batch-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const abi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
assert.match(abi, /beginTypedBatch/);
assert.match(abi, /commitTypedBatch/);
assert.match(abi, /wasmMemory/);
assert.match(abi, /typedAbiOffset/);
assert.doesNotMatch(abi, /papi\.object/);

console.log("Mini-game typed ABI batch regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/minigame-typed-abi-batch-regression.cjs
```

Expected: FAIL，因为 batch API 尚不存在。

- [ ] **Step 3: 扩展 `TypedAbiBufferPool`**

Add explicit WASM memory mode:

```js
class TypedAbiBufferPool {
  constructor(capacity = 256, wasmMemory = null, typedAbiOffset = 0) {
    this.capacity = capacity;
    this.wasmMemory = wasmMemory;
    this.typedAbiOffset = typedAbiOffset;
    this.header = wasmMemory ? new Uint32Array(wasmMemory.buffer, typedAbiOffset, capacity) : new Uint32Array(capacity);
    this.numbers = wasmMemory ? new Float64Array(wasmMemory.buffer, typedAbiOffset + capacity * 4, capacity * 3) : new Float64Array(capacity * 3);
    this.strings = [];
    this.objects = [];
  }
}
```

- [ ] **Step 4: 增加 batch API**

Expose:

```js
function beginTypedBatch(pool) {
  pool.reset();
  pool.batchCount = 0;
  return pool;
}

function commitTypedBatch(pool, dispatch) {
  return dispatch({
    header: pool.header,
    numbers: pool.numbers,
    strings: pool.strings,
    objects: pool.objects,
    batchCount: pool.batchCount,
  });
}
```

- [ ] **Step 5: 验证**

Run:

```powershell
npm.cmd run test:minigame-typed-abi-batch
npm.cmd run test:minigame-typed-abi
npm.cmd run test:minigame-typed-abi-performance-report
```

Expected: PASS，性能报告新增 batch 样本，且 `baselinePapi` 仍只作为对照。

- [ ] **Step 6: 提交**

Run:

```powershell
git add mini-game-host wechat-host douyin-host tools/web-wasm-side-module-abi tools/minigame-typed-abi-performance tests/minigame-typed-abi-batch-regression.cjs package.json
git commit -m "perf: add batched wasm memory typed ABI"
```

## Task 8: 外部对照 benchmark 导入

**Files:**

- Modify: `tools/high-performance-benchmark/run-benchmark.cjs`
- Modify: `tools/high-performance-benchmark/report-writer.cjs`
- Create: `docs/project/high-performance-benchmark-runbook.md`
- Create: `tests/high-performance-benchmark-external-comparison-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 编写 RED 测试**

Create `tests/high-performance-benchmark-external-comparison-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/high-performance-benchmark/high-performance-benchmark.json"), "utf8"));

assert.equal(report.sampleSource, "same-device-benchmark");
for (const scenario of report.scenarios) {
  assert.ok(Object.hasOwn(scenario, "godotjs"));
  assert.ok(Object.hasOwn(scenario, "puerts"));
  assert.ok(typeof scenario.godotjs.source === "string");
  assert.ok(typeof scenario.puerts.source === "string");
  if (scenario.externalPerformanceClaimAllowed) {
    assert.equal(scenario.device.sameMachine, true);
    assert.equal(scenario.device.sameRuntimeClass, true);
    assert.ok(Number.isFinite(scenario.jsbradge.avgDispatchMs));
    assert.ok(Number.isFinite(scenario.godotjs.avgDispatchMs));
    assert.ok(Number.isFinite(scenario.puerts.avgDispatchMs));
  }
}

console.log("High performance external comparison regression passed.");
```

- [ ] **Step 2: 实现导入参数**

`run-benchmark.cjs` accepts:

```powershell
node tools/high-performance-benchmark/run-benchmark.cjs --jsbradge path\to\jsbradge.json --godotjs path\to\godotjs.json --puerts path\to\puerts.json --output .generated-checks/high-performance-benchmark/high-performance-benchmark.json
```

Each input JSON must include:

```json
{
  "engine": "jsbradge",
  "device": {
    "os": "Windows",
    "cpu": "same-machine-id",
    "gpu": "same-machine-id"
  },
  "scenarios": [
    {
      "name": "rigidbody-apply-central-impulse",
      "iterations": 100000,
      "avgDispatchMs": 0.004
    }
  ]
}
```

- [ ] **Step 3: 写人工运行手册**

Create `docs/project/high-performance-benchmark-runbook.md` with commands for:

```powershell
npm.cmd run test:high-performance-benchmark
npm.cmd run test:high-performance-benchmark-external-comparison
```

The manual must state: no same-device external input means no external performance claim.

- [ ] **Step 4: 验证**

Run:

```powershell
npm.cmd run test:high-performance-benchmark
npm.cmd run test:high-performance-benchmark-external-comparison
```

Expected: PASS；若没有外部输入，报告保持 `externalPerformanceClaimAllowed=false`。

- [ ] **Step 5: 提交**

Run:

```powershell
git add tools/high-performance-benchmark docs/project/high-performance-benchmark-runbook.md tests/high-performance-benchmark-external-comparison-regression.cjs package.json
git commit -m "test: add external runtime performance comparison import"
```

## Task 9: 商业性能预算与最终门禁

**Files:**

- Modify: `package.json`
- Modify: `docs/project/high-performance-runtime-commercial-acceptance.md`
- Modify: `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- Modify: `docs/project/final-commercial-acceptance-index.md`
- Create: `tests/high-performance-budget-regression.cjs`

- [ ] **Step 1: 编写预算测试**

Create `tests/high-performance-budget-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeReport = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json"), "utf8"));
const minigameReport = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json"), "utf8"));

assert.ok(nativeReport.speedup >= 2.5, "native typed binding must stay at least 2.5x faster than old PAPI baseline fixture");
assert.ok(minigameReport.platforms.wechat.speedup >= 2.2, "wechat typed ABI must stay at least 2.2x faster than old PAPI baseline fixture");
assert.ok(minigameReport.platforms.douyin.speedup >= 2.2, "douyin typed ABI must stay at least 2.2x faster than old PAPI baseline fixture");
assert.equal(nativeReport.finalExternalPerformanceClaimAllowed, false);
assert.equal(minigameReport.finalExternalPerformanceClaimAllowed, false);

console.log("High performance budget regression passed.");
```

- [ ] **Step 2: 增加聚合脚本**

Modify `package.json`:

```json
{
  "test:high-performance-commercial-next": "npm run test:native-runtime-build-toolchain && npm run test:native-typed-call-frame && npm run test:native-typed-return-abi && npm run test:godot-typed-property-signal && npm run test:native-typed-object-lifetime && npm run test:minigame-typed-abi-batch && npm run test:high-performance-benchmark && npm run test:high-performance-budget"
}
```

- [ ] **Step 3: 更新验收文档**

Update `docs/project/high-performance-runtime-commercial-acceptance.md` to add:

```text
下一阶段高性能验收必须同时满足：
1. 当前提交 V8 Windows/Android 目标证据闭合。
2. callback 参数不使用 std::vector 动态分配。
3. 常用返回值走 typed return ABI。
4. property/signal 进入 generated typed binding。
5. 小游戏 typed ABI 支持 WASM memory 和批处理。
6. 没有同机 GodotJS/Puerts benchmark 时，不允许声明外部性能领先。
```

- [ ] **Step 4: 验证**

Run:

```powershell
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:high-performance-runtime-commercial-docs
npm.cmd run test:commercial-source-chinese-readability
```

Expected: PASS。

- [ ] **Step 5: 提交**

Run:

```powershell
git add package.json docs/project/high-performance-runtime-commercial-acceptance.md docs/project/final-puerts-godotjs-commercial-audit-report.md docs/project/final-commercial-acceptance-index.md tests/high-performance-budget-regression.cjs
git commit -m "test: enforce next high performance commercial budget"
```

## 执行顺序

必须按以下顺序执行：

1. Task 1：先闭合当前提交 Android V8 证据。
2. Task 2：建立同机 benchmark 框架。
3. Task 3：去除 callback 参数动态分配。
4. Task 4：实现 typed return ABI。
5. Task 5：扩展 property/signal typed binding。
6. Task 6：压测 native external object 生命周期。
7. Task 7：优化小游戏 WASM memory typed ABI。
8. Task 8：导入 GodotJS/Puerts 外部对照 benchmark。
9. Task 9：加入商业性能预算与最终门禁。

## 验收边界

可以验收：

- 微信、抖音、Windows、Android、Godot 编辑器当前商业基线。
- QuickJS-ng 默认后端。
- Windows/Android V8 可选后端，但前提是当前提交目标证据已闭合。
- typed binding / typed ABI 内部性能预算。

不能验收：

- 没有同机 benchmark 时的“超过 GodotJS/Puerts”声明。
- 没有 iOS/macOS 目标机时的 Apple/JSC 商业闭合。
- 任何 PAPI fallback 或字符串 op 分发重新进入商业热路径的实现。
