#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const scannerPath = path.join(root, "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs");
const closedGatePath = path.join(root, "tools/native-runtime-backend-implementation/assert-implementation-closed.cjs");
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
assert.equal(
  packageJson.scripts["validate:native-runtime-backend-implementation-closed"],
  "node tools/native-runtime-backend-implementation/assert-implementation-closed.cjs",
);
assert.ok(fs.existsSync(scannerPath), "native runtime backend implementation scanner must exist.");
assert.ok(fs.existsSync(closedGatePath), "native runtime backend implementation closed gate must exist.");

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
assert.equal(report.finalCommercialImplementationClosed, true);
assert.deepEqual(report.blockingMissingEngines, []);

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
assert.match(report.engines["quickjs-ng"].evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.h/);
assert.match(report.engines["quickjs-ng"].evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.cpp/);
assert.match(report.engines["quickjs-ng"].evidence.buildIntegration.join("\n"), /SConstruct/);

assertEngine(report, "v8", {
  implementationStatus: "implemented",
  commercialImplementationReady: true,
  adapterClass: "V8Runtime",
  buildGate: "test:native-v8-runtime",
});
assert.match(report.engines.v8.evidence.headers.join("\n"), /v8_runtime\.h/);
assert.match(report.engines.v8.evidence.sources.join("\n"), /v8_runtime\.cpp/);
assert.match(report.engines.v8.evidence.nativeInterface.join("\n"), /NativeJsRuntimeBackend/);
assert.match(report.engines.v8.evidence.runtimeMethods.join("\n"), /evaluate/);
assert.match(report.engines.v8.evidence.runtimeMethods.join("\n"), /call_function/);
assert.match(report.engines.v8.evidence.runtimeMethods.join("\n"), /get_backend_descriptor/);
assert.match(report.engines.v8.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.h/);
assert.match(report.engines.v8.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.cpp/);
assert.match(report.engines.v8.evidence.buildIntegration.join("\n"), /SConstruct/);
assert.doesNotMatch(report.engines.v8.missingEvidence.join("\n"), /test:native-v8-runtime/);
assert.doesNotMatch(report.engines.v8.missingEvidence.join("\n"), /debug hook wiring/);
assert.deepEqual(report.engines.v8.evidence.unsupportedCapabilities, []);

assertEngine(report, "javascriptcore", {
  implementationStatus: "implemented",
  commercialImplementationReady: true,
  adapterClass: "JavaScriptCoreRuntime",
  buildGate: "test:native-javascriptcore-runtime",
});
assert.match(report.engines.javascriptcore.evidence.headers.join("\n"), /javascriptcore_runtime\.h/);
assert.match(report.engines.javascriptcore.evidence.sources.join("\n"), /javascriptcore_runtime\.cpp/);
assert.match(report.engines.javascriptcore.evidence.nativeInterface.join("\n"), /NativeJsRuntimeBackend/);
assert.match(report.engines.javascriptcore.evidence.runtimeMethods.join("\n"), /evaluate/);
assert.match(report.engines.javascriptcore.evidence.runtimeMethods.join("\n"), /call_function/);
assert.match(report.engines.javascriptcore.evidence.runtimeMethods.join("\n"), /get_backend_descriptor/);
assert.match(report.engines.javascriptcore.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.h/);
assert.match(report.engines.javascriptcore.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.cpp/);
assert.match(report.engines.javascriptcore.evidence.buildIntegration.join("\n"), /SConstruct/);
assert.doesNotMatch(report.engines.javascriptcore.missingEvidence.join("\n"), /test:native-javascriptcore-runtime/);
assert.doesNotMatch(report.engines.javascriptcore.missingEvidence.join("\n"), /debug hook wiring/);
assert.deepEqual(report.engines.javascriptcore.evidence.unsupportedCapabilities, []);

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-impl-"));
const fixtureRuntimeDir = path.join(fixtureRoot, "native", "jsbradge_runtime");
const fixtureReportDir = path.join(fixtureRoot, "reports");
fs.mkdirSync(path.join(fixtureRuntimeDir, "src"), { recursive: true });
fs.mkdirSync(path.join(fixtureRuntimeDir, "core"), { recursive: true });
fs.mkdirSync(path.join(fixtureRuntimeDir, "build", "scons"), { recursive: true });
writeJson(path.join(fixtureRoot, "package.json"), {
  scripts: {
    "test:native-quickjs-runtime": "node fixture-quickjs-runtime-test.cjs",
    "test:native-v8-runtime": "node fixture-v8-runtime-test.cjs",
    "test:native-javascriptcore-runtime": "node fixture-jsc-runtime-test.cjs",
  },
});
writeBackendFixture(fixtureRuntimeDir, {
  adapterClass: "QuickJsRuntime",
  fileBase: "quickjs_runtime",
});
writeBackendFixture(fixtureRuntimeDir, {
  adapterClass: "V8Runtime",
  fileBase: "v8_runtime",
});
writeBackendFixture(fixtureRuntimeDir, {
  adapterClass: "JavaScriptCoreRuntime",
  fileBase: "javascriptcore_runtime",
});
fs.writeFileSync(
  path.join(fixtureRuntimeDir, "core", "jsbradge_runtime.h"),
  [
    "#pragma once",
    "#include \"quickjs_runtime.h\"",
    "#include \"v8_runtime.h\"",
    "#include \"javascriptcore_runtime.h\"",
    "class JsBradgeRuntime {",
    "  QuickJsRuntime quickjs;",
    "  V8Runtime v8;",
    "  JavaScriptCoreRuntime javascriptcore;",
    "};",
  ].join("\n"),
  "utf8",
);
fs.writeFileSync(
  path.join(fixtureRuntimeDir, "core", "jsbradge_runtime.cpp"),
  [
    "#include \"jsbradge_runtime.h\"",
    "const char *quickjs_engine = \"quickjs-ng\";",
    "NativeJsRuntimeBackend *select_quickjs_runtime_backend_instance() {",
    "  return &quickjs;",
    "}",
    "NativeJsRuntimeBackend *select_runtime_backend_instance() {",
    "  return &v8;",
    "}",
    "NativeJsRuntimeBackend *select_javascriptcore_runtime_backend_instance() {",
    "  return &javascriptcore;",
    "}",
  ].join("\n"),
  "utf8",
);
fs.writeFileSync(
  path.join(fixtureRuntimeDir, "SConstruct"),
  "from runtime_sources import get_runtime_sources\nsources = get_runtime_sources()\n",
  "utf8",
);
fs.writeFileSync(
  path.join(fixtureRuntimeDir, "build", "scons", "runtime_sources.py"),
  [
    "BACKEND_SOURCES = [",
    "    \"backends/quickjs/quickjs_runtime.cpp\",",
    "    \"backends/v8/v8_runtime.cpp\",",
    "    \"backends/javascriptcore/javascriptcore_runtime.cpp\",",
    "]",
    "",
    "def get_runtime_sources():",
    "    return BACKEND_SOURCES",
    "",
  ].join("\n"),
  "utf8",
);

childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixtureRoot,
    JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixtureReportDir,
  },
  stdio: "pipe",
});
const fixtureReport = JSON.parse(
  fs.readFileSync(path.join(fixtureReportDir, "native-runtime-backend-implementation.json"), "utf8"),
);
assert.equal(fixtureReport.engines.v8.implementationStatus, "implemented");
assert.equal(fixtureReport.engines.v8.commercialImplementationReady, true);
assert.equal(fixtureReport.engines.v8.buildGate, "test:native-v8-runtime");
assert.match(fixtureReport.engines.v8.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.h/);
assert.match(fixtureReport.engines.v8.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.cpp/);
assert.match(fixtureReport.engines.v8.evidence.buildIntegration.join("\n"), /SConstruct/);
assert.match(fixtureReport.engines.v8.evidence.buildIntegration.join("\n"), /build\/scons\/runtime_sources\.py/);
assert.doesNotMatch(fixtureReport.engines.v8.missingEvidence.join("\n"), /test:native-v8-runtime/);
assert.equal(fixtureReport.engines.javascriptcore.implementationStatus, "implemented");
assert.equal(fixtureReport.engines.javascriptcore.commercialImplementationReady, true);
assert.equal(fixtureReport.engines.javascriptcore.buildGate, "test:native-javascriptcore-runtime");
assert.match(fixtureReport.engines.javascriptcore.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.h/);
assert.match(fixtureReport.engines.javascriptcore.evidence.selectorIntegration.join("\n"), /core\/jsbradge_runtime\.cpp/);
assert.match(fixtureReport.engines.javascriptcore.evidence.buildIntegration.join("\n"), /SConstruct/);
assert.match(fixtureReport.engines.javascriptcore.evidence.buildIntegration.join("\n"), /build\/scons\/runtime_sources\.py/);
assert.equal(fixtureReport.finalCommercialImplementationClosed, true);
assert.deepEqual(fixtureReport.blockingMissingEngines, []);

const markdown = fs.readFileSync(markdownPath, "utf8");
assert.match(markdown, /# 原生 JS Runtime 后端实现证据报告/);
assert.match(markdown, /QuickJS-ng/);
assert.match(markdown, /V8/);
assert.match(markdown, /JavaScriptCore/);
assert.match(markdown, /NativeJsRuntimeBackend/);
assert.match(markdown, /test:native-v8-runtime/);
assert.match(markdown, /test:native-javascriptcore-runtime/);
assert.doesNotMatch(markdown, /MVP|demo|placeholder|stub|完整最终商业级已完成/);

console.log("Native runtime backend implementation regression passed.");

function assertEngine(report, engine, expected) {
  const item = report.engines[engine];
  assert.ok(item, `report must include ${engine}`);
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(item[key], value, `${engine}.${key}`);
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function writeBackendFixture(runtimeDir, options) {
  const backendDir = backendDirForFileBase(options.fileBase);
  fs.mkdirSync(path.join(runtimeDir, backendDir), { recursive: true });
  fs.writeFileSync(
    path.join(runtimeDir, backendDir, `${options.fileBase}.h`),
    [
      "#pragma once",
      "class NativeJsRuntimeBackend {};",
      `class ${options.adapterClass} : public NativeJsRuntimeBackend {`,
      "  void get_backend_descriptor();",
      "  void evaluate();",
      "  void call_function();",
      "  void set_global_json();",
      "};",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(runtimeDir, backendDir, `${options.fileBase}.cpp`),
    [
      `#include "${options.fileBase}.h"`,
      `void ${options.adapterClass}::get_backend_descriptor() {}`,
      `void ${options.adapterClass}::evaluate() {}`,
      `void ${options.adapterClass}::call_function() {}`,
      `void ${options.adapterClass}::set_global_json() {}`,
    ].join("\n"),
    "utf8",
  );
}

function backendDirForFileBase(fileBase) {
  if (fileBase === "quickjs_runtime") return path.join("backends", "quickjs");
  if (fileBase === "v8_runtime") return path.join("backends", "v8");
  if (fileBase === "javascriptcore_runtime") return path.join("backends", "javascriptcore");
  throw new Error(`Unsupported backend fixture: ${fileBase}`);
}
