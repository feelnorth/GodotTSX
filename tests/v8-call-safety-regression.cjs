"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createV8CallSafetySource } = require("./helpers/v8-call-safety-source.cjs");

const root = path.resolve(__dirname, "..");
const source = createV8CallSafetySource();
new Function("sdk", "api", source); // 只检查嵌入 JS 语法，不运行 Godot。
for (const check of ["zeroArgFloatResult", "hotDisposedReceiver", "disposedBoolReceiver", "disposedFloatReceiver",
  "cascadeReceiverBeforeDrain", "cascadePropertyBeforeDrain", "cascadeArgumentBeforeDrain",
  "borrowedWrongClass", "nestedCascadeBeforeDrain", "synchronousEngineCallbacks",
  "conversionGenerationRevalidation", "replacementUnchanged"]) {
  assert.ok(source.includes(check), `missing safety case ${check}`);
}
assert.doesNotMatch(source, /performance\.now|Date\.now|hrtime|drain_gc|safepoint\(/u);
const runner = fs.readFileSync(path.join(root, "tests/run-v8-fast-api-dispatch-diagnostic.cjs"), "utf8");
for (const evidence of ["assertNativeRuntimeArtifactFresh", "runtimeSha256", "hostSha256",
  "runtimeProvenance", "output.log", "evidence.json", 'JSBRADGE_V8_FAST_API: "1"']) {
  assert.ok(runner.includes(evidence), `missing safety provenance ${evidence}`);
}
for (const stage of ["fixture-entry", "runtime-constructed", "runtime-initialized", "bundle-loading",
  "bundle-load-returned", "hot-loop-enter", "hot-loop-returned", "cleanup-finish-enter"]) {
  assert.ok(runner.includes(`print("fast_api_diagnostic_stage:${stage}")`), `missing diagnostic stage ${stage}`);
}
assert.ok(runner.includes("stageTrace: run.output.split"), "stage markers must be retained in immutable evidence");
const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
assert.match(scripts["test:v8-call-safety"], /--mode=safety --runtime=release/u);
assert.match(scripts["test:v8-call-safety"], /--mode=safety --runtime=test-probes/u);
assert.match(scripts["test:windows-v8-development-stage"], /npm run test:v8-call-safety/u);
require("./v8-fast-api-method-regression.cjs");
require("./v8-typed-object-arena-regression.cjs");
console.log("V8 release/test-probes 调用安全测试入口与非计时证据门禁通过。");
