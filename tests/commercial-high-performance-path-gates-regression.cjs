#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const boundary = readJson("docs/project/commercial-acceptance-boundary.json");
const boundaryMarkdown = read("docs/project/commercial-acceptance-boundary.md");
const finalGoal = read("docs/project/final-commercial-goal.md");

assert.equal(
  packageJson.scripts["test:commercial-high-performance-path-gates"],
  "node tests/commercial-high-performance-path-gates-regression.cjs",
);

const requiredHighPerformanceGates = [
  {
    script: "test:native-typed-binding-runtime",
    evidence: "TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall",
  },
  {
    script: "test:godot-typed-api",
    evidence: "TypeScript 侧通过 generated typed API 调用 Godot 对象、值类型和输入路径，不通过 papi.object.call/get/set。",
  },
  {
    script: "test:minigame-typed-abi",
    evidence: "TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct",
  },
  {
    script: "test:native-typed-binding-performance-report",
    evidence: "dispatcherBackend=native-typed-binding",
  },
  {
    script: "test:minigame-typed-abi-performance-report",
    evidence: "typed-abi-smoke-passed",
  },
  {
    script: "test:commercial-no-papi-hotpath",
    evidence: "PAPI 不属于商业热路径",
  },
];

const legacyPapiHotPathGates = [
  "test:native-godot-papi-dispatcher",
  "test:native-godot-papi-conformance",
  "test:web-wasm-cpp-dispatcher",
  "test:native-papi-performance-report",
  "test:web-wasm-papi-performance-report",
];

assert.match(finalGoal, /TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind\/ptrcall/);
assert.match(finalGoal, /TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct/);
assert.match(finalGoal, /PAPI 不属于商业热路径/);
assert.doesNotMatch(finalGoal, /C\+\+ Godot PAPI Dispatcher -> Godot/);
assert.doesNotMatch(finalGoal, /dispatcherBackend=web-wasm-cpp/);
assert.doesNotMatch(finalGoal, /papi-smoke-passed/);

assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:high-performance-runtime-commercial/,
  "test:commercial 必须运行 typed binding / typed ABI 高性能商业门禁。",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:high-performance-runtime-commercial-docs/,
  "test:commercial 必须运行高性能商业文档门禁。",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-high-performance-path-gates/,
  "test:commercial 必须覆盖高性能路径总门禁。",
);

for (const gate of requiredHighPerformanceGates) {
  assert.ok(packageJson.scripts[gate.script], `${gate.script} 必须存在。`);
  assert.match(
    packageJson.scripts["test:high-performance-runtime-commercial"],
    new RegExp(escapeRegExp(`test:${gate.script.split("test:")[1]}`)),
    `test:high-performance-runtime-commercial 必须包含 ${gate.script}。`,
  );
  assert.ok(
    boundary.automaticGates.some(item => item.script === gate.script && String(item.evidence || "").includes(gate.evidence)),
    `商业验收边界 automaticGates 必须包含 ${gate.script} 以及 typed 高性能路径证据。`,
  );
  assert.match(boundaryMarkdown, new RegExp(escapeRegExp(`npm run ${gate.script}`)));
  assert.match(boundaryMarkdown, new RegExp(escapeRegExp(gate.evidence)));
}

for (const legacyGate of legacyPapiHotPathGates) {
  assert.doesNotMatch(
    packageJson.scripts["test:commercial"],
    new RegExp(escapeRegExp(`npm run ${legacyGate}`)),
    `${legacyGate} 不得作为商业高性能热路径门禁运行。`,
  );
  assert.ok(
    !boundary.automaticGates.some(item => item.script === legacyGate),
    `${legacyGate} 不得出现在商业验收边界热路径 automaticGates 中。`,
  );
}

console.log("商业高性能路径门禁回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
