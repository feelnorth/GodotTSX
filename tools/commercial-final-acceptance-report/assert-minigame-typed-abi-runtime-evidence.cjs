#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const reportPath = path.join(
  root,
  ".generated-checks",
  "minigame-typed-abi-performance",
  "minigame-typed-abi-performance-report.json",
);

main();

function main() {
  assert.ok(fs.existsSync(reportPath), `缺少小游戏 typed ABI 证据报告：${path.relative(root, reportPath)}`);
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "minigame-typed-abi-performance-report");
  assert.equal(report.runtimeKind, "minigame-host");
  assert.equal(report.dispatcherBackend, "web-wasm-typed-abi");
  assert.equal(report.finalExternalPerformanceClaimAllowed, false);

  for (const platform of ["wechat", "douyin"]) {
    const item = report.platforms?.[platform];
    assert.ok(item, `缺少 ${platform} typed ABI 样本。`);
    assert.equal(item.dispatcherBackend, "web-wasm-typed-abi");
    assert.equal(item.runtimeObserved, "typed-abi-smoke-passed");
    assert.equal(typeof item.runtimeBackend, "string");
    assert.ok(item.runtimeBackend.length > 0, `${platform} runtimeBackend 不能为空。`);
    assert.ok(Number.isFinite(item.sampleCount) && item.sampleCount >= 1000, `${platform} sampleCount 不足。`);
    assert.ok(Number.isFinite(item.typed?.avgDispatchMs), `${platform} typed.avgDispatchMs 无效。`);
    assert.ok(Number.isFinite(item.baselinePapi?.avgDispatchMs), `${platform} baselinePapi.avgDispatchMs 无效。`);
    assert.ok(
      item.typed.avgDispatchMs < item.baselinePapi.avgDispatchMs,
      `${platform} typed ABI 必须快于历史 baselinePapi 样本。`,
    );
  }

  console.log("小游戏 web-wasm-typed-abi runtime 证据已闭合。");
  console.log("- wechat=typed-abi-smoke-passed dispatcherBackend=web-wasm-typed-abi");
  console.log("- douyin=typed-abi-smoke-passed dispatcherBackend=web-wasm-typed-abi");
}
