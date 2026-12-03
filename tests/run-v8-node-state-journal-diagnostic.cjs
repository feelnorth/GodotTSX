#!/usr/bin/env node
"use strict";

// Node state journal 的非计时、双 profile 语义诊断。
// 通过现有 Godot headless fixture 运行 speed/test-probes 与 compact/release；
// 只验证 enqueue/flush/cancel/fallback 和 compact 未启用，不产生 benchmark 样本。

const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const diagnostic = path.join(__dirname, "run-v8-fast-api-dispatch-diagnostic.cjs");

for (const args of [
  ["--mode=node-state-journal", "--runtime=test-probes", "--binding-profile=speed"],
  ["--mode=node-state-journal", "--runtime=release", "--binding-profile=compact"],
]) {
  const result = spawnSync(process.execPath, [diagnostic, ...args], {
    cwd: root,
    env: { ...process.env, JSBRADGE_FAST_API_DIAGNOSTIC_ITERATIONS: "1000" },
    encoding: "utf8",
    timeout: 600000,
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  process.stdout.write(output);
  assert.equal(result.status, 0, `Node state journal diagnostic failed: ${args.join(" ")}`);
}

console.log("Windows V8 Node state journal speed/compact semantic diagnostics passed (no timing claim).");
