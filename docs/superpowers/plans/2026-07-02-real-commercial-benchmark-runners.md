# 真实商业性能 Benchmark Runner 接入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs` 与 `run-godotjs-benchmark.cjs` 从 fixture-only 入口升级为真实同机 runner 入口，使最终审计能使用真实 JsBradge/GodotJS 样本；C# 在没有真实 runner 前继续明确阻断，不伪造闭合。

**Architecture:** 商业 benchmark 层只负责产品级入口和样本输出位置，实际 Godot 运行由已有 `tools/godotjs-direct-benchmark/jsbradge-runner.cjs` 与 `godotjs-runner.cjs` 执行。`write-comparison-report.cjs` 继续负责样本合并、同机判断、fixture 阻断和性能声明边界。C# runner 保持显式失败，直到后续实现真实 .NET runner。

**Tech Stack:** Node.js CJS、Godot headless、GodotJS V8、JsBradge V8、现有 `.generated-checks/godotjs-direct-benchmark/*.json` 样本格式。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs` | 商业 JsBradge benchmark CLI；默认调用真实 JsBradge direct runner，`--fixture` 仅用于 deterministic gate |
| `tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs` | 商业 GodotJS benchmark CLI；默认调用真实 GodotJS direct runner，`--fixture` 仅用于 deterministic gate |
| `tools/godot-commercial-benchmark/run-csharp-benchmark.cjs` | C# benchmark CLI；无真实 runner 时保持明确失败，`--fixture` 仅用于 deterministic gate |
| `tests/godot-commercial-benchmark-runner-integration-regression.cjs` | 验证商业 runner 默认路径调用真实 direct runner，且 fixture 不会被误当真实样本 |
| `tests/godot-commercial-benchmark-regression.cjs` | 增加对新 runner 行为和脚本入口的回归覆盖 |
| `package.json` | 新增/更新商业 runner 集成测试脚本 |

## Task 1: 商业 JsBradge/GodotJS runner 接入真实 direct runner

**Files:**
- Create: `tests/godot-commercial-benchmark-runner-integration-regression.cjs`
- Modify: `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs`
- Modify: `tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-commercial-benchmark-runner-integration-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const jsbradgeRunner = require("../tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs");
const godotjsRunner = require("../tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs");

assert.equal(typeof jsbradgeRunner.runCommercialJsBradgeBenchmark, "function");
assert.equal(typeof godotjsRunner.runCommercialGodotJsBenchmark, "function");
assert.match(packageJson.scripts["test:godot-commercial-benchmark"], /test:godot-commercial-benchmark-runners/);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-commercial-runner-"));
const jsbradgeOutput = path.join(tmp, "jsbradge-sample.json");
const godotjsOutput = path.join(tmp, "godotjs-sample.json");

let jsbradgeCalled = false;
const jsbradgeResult = jsbradgeRunner.runCommercialJsBradgeBenchmark({
  outputPath: jsbradgeOutput,
  directRunner: (options) => {
    jsbradgeCalled = true;
    assert.equal(options.outputPath, jsbradgeOutput);
    fs.writeFileSync(jsbradgeOutput, sample("jsbradge"), "utf8");
    return { outputPath: jsbradgeOutput };
  },
});
assert.equal(jsbradgeCalled, true);
assert.equal(jsbradgeResult.outputPath, jsbradgeOutput);
assert.equal(JSON.parse(fs.readFileSync(jsbradgeOutput, "utf8")).fixture, undefined);

let godotjsCalled = false;
const godotjsResult = godotjsRunner.runCommercialGodotJsBenchmark({
  outputPath: godotjsOutput,
  directRunner: (options) => {
    godotjsCalled = true;
    assert.equal(options.outputPath, godotjsOutput);
    fs.writeFileSync(godotjsOutput, sample("godotjs"), "utf8");
    return { outputPath: godotjsOutput };
  },
});
assert.equal(godotjsCalled, true);
assert.equal(godotjsResult.outputPath, godotjsOutput);
assert.equal(JSON.parse(fs.readFileSync(godotjsOutput, "utf8")).fixture, undefined);

console.log("Godot commercial benchmark runner integration regression passed.");

function sample(engine) {
  return `${JSON.stringify({
    schemaVersion: 1,
    engine,
    sampleSource: "measured-same-device-benchmark",
    platform: "windows-x64",
    godotVersion: "4.6.2",
    jsEngine: "v8",
    buildType: "release",
    device: {
      os: "Windows",
      cpu: "same-cpu",
      gpu: "same-gpu",
      runtimeClass: "godot-v8-native"
    },
    scenarios: ["object_create_free", "method_call", "property_get_set", "vector3_write", "signal_callback"].map((name, index) => ({
      name,
      iterations: 20000,
      avgNs: 1000 + index,
      p50Ns: 1000 + index,
      p95Ns: 1100 + index,
      p99Ns: 1200 + index,
      maxNs: 1400 + index
    }))
  }, null, 2)}\n`;
}
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-commercial-benchmark-runner-integration-regression.cjs
```

Expected: FAIL，当前 runner require 后会因为缺少 `--fixture` 退出，或没有导出 `runCommercial*Benchmark`。

- [ ] **Step 3: 实现 JsBradge runner**

Modify `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs`:

```js
const { runJsBradgeBenchmark } = require("../godotjs-direct-benchmark/jsbradge-runner.cjs");
const { writeFixtureSample } = require("./write-comparison-report.cjs");

function runCommercialJsBradgeBenchmark(options = {}) {
  if (options.fixture) {
    return { outputPath: writeFixtureSample("jsbradge", options), fixture: true };
  }
  const directRunner = options.directRunner || runJsBradgeBenchmark;
  return directRunner({
    ...options,
    outputPath: options.outputPath,
  });
}

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  const result = runCommercialJsBradgeBenchmark(options);
  console.log(`JsBradge benchmark sample written: ${path.relative(root, result.outputPath)}`);
}

module.exports = { parseArgs, runCommercialJsBradgeBenchmark };
```

- [ ] **Step 4: 实现 GodotJS runner**

Modify `tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs`:

```js
const { runGodotJsBenchmark } = require("../godotjs-direct-benchmark/godotjs-runner.cjs");
const { writeFixtureSample } = require("./write-comparison-report.cjs");

function runCommercialGodotJsBenchmark(options = {}) {
  if (options.fixture) {
    return { outputPath: writeFixtureSample("godotjs", options), fixture: true };
  }
  const directRunner = options.directRunner || runGodotJsBenchmark;
  return directRunner({
    ...options,
    outputPath: options.outputPath,
  });
}

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  const result = runCommercialGodotJsBenchmark(options);
  console.log(`GodotJS benchmark sample written: ${path.relative(root, result.outputPath)}`);
}

module.exports = { parseArgs, runCommercialGodotJsBenchmark };
```

- [ ] **Step 5: 增加脚本并验证**

Modify `package.json`:

```json
{
  "test:godot-commercial-benchmark-runners": "node tests/godot-commercial-benchmark-runner-integration-regression.cjs",
  "test:godot-commercial-benchmark": "npm run generate:godot-commercial-benchmark && node tests/godot-commercial-benchmark-regression.cjs && npm run test:godot-commercial-benchmark-runners"
}
```

Run:

```powershell
npm.cmd run test:godot-commercial-benchmark-runners
npm.cmd run test:godot-commercial-benchmark
```

Expected: PASS。默认 runner 已可调用真实 direct runner；fixture 仍被 `write-comparison-report.cjs` 阻断。

- [ ] **Step 6: 提交**

Run:

```powershell
git add package.json tools/godot-commercial-benchmark tests/godot-commercial-benchmark-runner-integration-regression.cjs
git commit -m "test: connect commercial benchmark real runners"
```

## Task 2: 真实样本采集入口与最终审计联动

**Files:**
- Modify: `package.json`
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Test: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: 写 RED 测试**

Extend `tests/full-commercial-framework-final-audit-regression.cjs` to assert the report includes:

```js
assert.match(audit, /真实 runner 接入：/);
assert.match(audit, /JsBradge runner=.*真实 direct runner/);
assert.match(audit, /GodotJS runner=.*真实 direct runner/);
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/full-commercial-framework-final-audit-regression.cjs
```

Expected: FAIL，当前审计报告没有真实 runner 接入状态。

- [ ] **Step 3: 更新审计生成器**

Update `tools/full-commercial-framework-audit/generate-final-audit.cjs` to read runner source and emit:

```md
- 真实 runner 接入：JsBradge=true，GodotJS=true，C#=false
- JsBradge runner=真实 direct runner
- GodotJS runner=真实 direct runner
- C# runner=未接入真实 .NET runner，继续阻断性能声明
```

- [ ] **Step 4: 验证并提交**

Run:

```powershell
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
```

Expected: PASS。

Commit:

```powershell
git add package.json tools/full-commercial-framework-audit docs/project/full-commercial-framework-final-audit.md tests/full-commercial-framework-final-audit-regression.cjs
git commit -m "docs: audit real benchmark runner status"
```
