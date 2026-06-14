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
    script: "test:native-godot-papi-dispatcher",
    evidence: "TS -> Native JS Runtime -> C++ Godot PAPI Dispatcher -> Godot",
  },
  {
    script: "test:native-godot-papi-conformance",
    evidence: "native-cpp 与 gd-reference 的 PAPI 语义一致性",
  },
  {
    script: "test:web-wasm-cpp-dispatcher",
    evidence: "TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct",
  },
  {
    script: "test:web-minigame-native-runtime-isolation",
    evidence: "小游戏 Web 包不把业务 TS 切回内嵌原生 JS runtime",
  },
  {
    script: "test:native-papi-performance-report",
    evidence: "native-cpp PAPI 性能报告：avgDispatchMs、peakMemory、dispatcherBackend=native-cpp",
  },
  {
    script: "test:web-wasm-papi-performance-report",
    evidence: "web-wasm-cpp PAPI 性能报告：微信/抖音、wechat-jsvm、douyin-jsvm、elapsedMs",
  },
  {
    script: "test:web-wasm-papi-performance-report",
    evidence: "runtime-observed papi-smoke-passed",
  },
];

assert.match(finalGoal, /TS -> Native JS Runtime -> C\+\+ Godot PAPI Dispatcher -> Godot/);
assert.match(finalGoal, /TS -> 宿主 JSVM -> Web\/WASM C\+\+ Dispatcher -> Godot WebGL direct/);

for (const gate of requiredHighPerformanceGates) {
  assert.ok(packageJson.scripts[gate.script], `${gate.script} 必须存在。`);
  assert.match(
    packageJson.scripts["test:commercial"],
    new RegExp(escapeRegExp(`npm run ${gate.script}`)),
    `test:commercial 必须包含 ${gate.script}。`,
  );
  assert.ok(
    boundary.automaticGates.some(item => item.script === gate.script && String(item.evidence || "").includes(gate.evidence)),
    `商业验收边界 automaticGates 必须包含 ${gate.script} 以及高性能路径证据。`,
  );
  assert.match(boundaryMarkdown, new RegExp(escapeRegExp(`npm run ${gate.script}`)));
  assert.match(boundaryMarkdown, new RegExp(escapeRegExp(gate.evidence)));
}

assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-high-performance-path-gates/,
  "test:commercial 必须覆盖高性能路径门禁回归。",
);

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
