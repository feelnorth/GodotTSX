#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const nativeReport = JSON.parse(
  fs.readFileSync(path.join(root, ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json"), "utf8"),
);
const minigameReport = JSON.parse(
  fs.readFileSync(path.join(root, ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json"), "utf8"),
);
const benchmarkReport = JSON.parse(
  fs.readFileSync(path.join(root, ".generated-checks/high-performance-benchmark/high-performance-benchmark.json"), "utf8"),
);
const acceptanceDoc = fs.readFileSync(
  path.join(root, "docs/project/high-performance-runtime-commercial-acceptance.md"),
  "utf8",
);

assert.ok(nativeReport.speedup >= 2.5, "native typed binding must stay at least 2.5x faster than old PAPI baseline fixture");
assert.ok(nativeReport.objectLifetime.staleHandleRejected, "native typed object stale handles must be rejected");
assert.ok(nativeReport.objectLifetime.finalizerObserved, "native typed object finalizer or dispose cleanup must be observed");
assert.ok(minigameReport.platforms.wechat.speedup >= 2.2, "wechat typed ABI must stay at least 2.2x faster than old PAPI baseline fixture");
assert.ok(minigameReport.platforms.douyin.speedup >= 2.2, "douyin typed ABI must stay at least 2.2x faster than old PAPI baseline fixture");
assert.ok(minigameReport.platforms.wechat.batch.avgPerCallDispatchMs < minigameReport.platforms.wechat.typed.avgDispatchMs);
assert.ok(minigameReport.platforms.douyin.batch.avgPerCallDispatchMs < minigameReport.platforms.douyin.typed.avgDispatchMs);
assert.equal(nativeReport.finalExternalPerformanceClaimAllowed, false);
assert.equal(minigameReport.finalExternalPerformanceClaimAllowed, false);
for (const scenario of benchmarkReport.scenarios) {
  assert.equal(scenario.externalPerformanceClaimAllowed, scenario.comparableWithGodotJS && scenario.comparableWithPuerts);
}

assert.match(packageJson.scripts["test:high-performance-commercial-next"] || "", /test:native-typed-call-frame/);
assert.match(packageJson.scripts["test:high-performance-commercial-next"] || "", /test:minigame-typed-abi-batch/);
assert.match(packageJson.scripts["test:high-performance-commercial-next"] || "", /test:high-performance-benchmark-external-comparison/);
assert.match(packageJson.scripts["test:high-performance-commercial-next"] || "", /test:godot-commercial-benchmark/);
assert.match(acceptanceDoc, /下一阶段高性能验收必须同时满足/);
assert.match(acceptanceDoc, /callback 参数不使用 `std::vector` 动态分配/);
assert.match(acceptanceDoc, /没有同机 GodotJS\/Puerts benchmark 时，不允许声明外部性能领先/);

console.log("High performance budget regression passed.");
