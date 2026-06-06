#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const scannerPath = path.join(root, "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs");
const reportPath = path.join(root, ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json");
const markdownPath = path.join(root, ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.md");

assert.equal(
  packageJson.scripts["generate:native-runtime-backend-implementation"],
  "node tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs",
);
assert.equal(
  packageJson.scripts["test:native-runtime-backend-implementation"],
  "node tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs && node tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs --check && node tests/native-runtime-backend-implementation-regression.cjs",
);
assert.ok(fs.existsSync(scannerPath), "native runtime backend implementation scanner must exist.");

const result = childProcess.spawnSync(process.execPath, [scannerPath], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);

assert.ok(fs.existsSync(reportPath), "native runtime backend implementation JSON report must exist.");
assert.ok(fs.existsSync(markdownPath), "native runtime backend implementation Markdown report must exist.");

const checkResult = childProcess.spawnSync(process.execPath, [scannerPath, "--check"], {
  cwd: root,
  encoding: "utf8",
});
if (checkResult.stdout) process.stdout.write(checkResult.stdout);
if (checkResult.stderr) process.stderr.write(checkResult.stderr);
if (checkResult.error) throw checkResult.error;
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs");
assert.equal(report.finalCommercialImplementationClosed, false);
assert.deepEqual(report.blockingMissingEngines, ["v8", "javascriptcore"]);

assertEngine(report, "quickjs-ng", {
  implementationStatus: "implemented",
  commercialImplementationReady: true,
  adapterClass: "QuickJsRuntime",
  buildGate: "test:native-quickjs-runtime",
});
assert.match(report.engines["quickjs-ng"].evidence.headers.join("\n"), /quickjs_runtime\.h/);
assert.match(report.engines["quickjs-ng"].evidence.sources.join("\n"), /quickjs_runtime\.cpp/);
assert.match(report.engines["quickjs-ng"].evidence.nativeInterface.join("\n"), /NativeJsRuntimeBackend/);
assert.match(report.engines["quickjs-ng"].evidence.runtimeMethods.join("\n"), /evaluate/);
assert.match(report.engines["quickjs-ng"].evidence.runtimeMethods.join("\n"), /call_function/);
assert.match(report.engines["quickjs-ng"].evidence.runtimeMethods.join("\n"), /get_backend_descriptor/);

assertEngine(report, "v8", {
  implementationStatus: "missing",
  commercialImplementationReady: false,
  adapterClass: "V8Runtime",
  buildGate: "manual:v8-backend-implementation",
});
assert.match(report.engines.v8.missingEvidence.join("\n"), /src\/v8_runtime\.h/);
assert.match(report.engines.v8.missingEvidence.join("\n"), /src\/v8_runtime\.cpp/);
assert.match(report.engines.v8.missingEvidence.join("\n"), /test:native-v8-runtime/);

assertEngine(report, "javascriptcore", {
  implementationStatus: "missing",
  commercialImplementationReady: false,
  adapterClass: "JavaScriptCoreRuntime",
  buildGate: "manual:jsc-backend-implementation",
});
assert.match(report.engines.javascriptcore.missingEvidence.join("\n"), /src\/javascriptcore_runtime\.h/);
assert.match(report.engines.javascriptcore.missingEvidence.join("\n"), /src\/javascriptcore_runtime\.cpp/);
assert.match(report.engines.javascriptcore.missingEvidence.join("\n"), /test:native-javascriptcore-runtime/);

const markdown = fs.readFileSync(markdownPath, "utf8");
assert.match(markdown, /# 原生 JS Runtime 后端实现证据报告/);
assert.match(markdown, /QuickJS-ng/);
assert.match(markdown, /V8/);
assert.match(markdown, /JavaScriptCore/);
assert.match(markdown, /NativeJsRuntimeBackend/);
assert.match(markdown, /manual:v8-backend-implementation/);
assert.match(markdown, /manual:jsc-backend-implementation/);
assert.doesNotMatch(markdown, /MVP|demo|placeholder|stub|完整最终商业级已完成/);

console.log("Native runtime backend implementation regression passed.");

function assertEngine(report, engine, expected) {
  const item = report.engines[engine];
  assert.ok(item, `report must include ${engine}`);
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(item[key], value, `${engine}.${key}`);
  }
}
