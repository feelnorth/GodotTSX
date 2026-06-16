#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
  EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE,
  EXPECTED_PAPI_DISPATCH_SMOKE_OP,
  EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
  EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
} = require(path.join(root, "tools", "commercial-final-acceptance-report", "papi-dispatch-smoke-contract.cjs"));
const packageJson = readJson("package.json");
const gate = path.join(root, "tools", "commercial-final-acceptance-report", "assert-final-evidence-package.cjs");
const currentHead = gitHead();

assert.equal(
  packageJson.scripts["validate:commercial-final-evidence-package"],
  "node tools/commercial-final-acceptance-report/assert-final-evidence-package.cjs",
);
assert.ok(fs.existsSync(gate), "最终商业证据包门禁必须存在。");

const missingEvidenceResult = runGate(createMissingEvidenceEnv());
assert.notEqual(missingEvidenceResult.status, 0, "缺少依赖和目标证据时，最终商业证据包门禁必须失败。");
const defaultOutput = `${missingEvidenceResult.stdout}\n${missingEvidenceResult.stderr}`;
assert.doesNotMatch(defaultOutput, /商业要求审计缺少未闭合项/);
assert.match(defaultOutput, /最终商业证据包未闭合/);
assert.match(defaultOutput, /current-baseline-manual-recheck/);
assert.match(defaultOutput, /native-runtime-backend-dependencies/);
assert.match(defaultOutput, /native-runtime-backend-implementation/);
assert.match(defaultOutput, /web-wasm-papi-runtime-evidence/);
assert.match(defaultOutput, /native-v8-target-evidence/);

const fixture = createFixtureEvidence();
const scopedWithoutAppleResult = runGate({
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fixture.dependencyRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: fixture.dependencyReportDir,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixture.implementationRoot,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixture.implementationReportDir,
  JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: fixture.wechatRuntimeEvidenceFile,
  DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: fixture.douyinRuntimeEvidenceFile,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: fixture.v8EvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: fixture.v8ReportDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: fixture.jscReportDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: fixture.targetEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: fixture.targetReportDir,
});
assert.equal(scopedWithoutAppleResult.status, 0, scopedWithoutAppleResult.stderr || scopedWithoutAppleResult.stdout);
assert.doesNotMatch(finalEvidenceClosedSection(scopedWithoutAppleResult.stdout), /native-jsc-target-evidence/);
assert.doesNotMatch(finalEvidenceClosedSection(scopedWithoutAppleResult.stdout), /native-target-platform-evidence/);

const missingWebWasmRuntimeResult = runGate({
  JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: path.join(fixture.bootstrapReportDir, "missing"),
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fixture.dependencyRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: fixture.dependencyReportDir,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixture.implementationRoot,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixture.implementationReportDir,
  JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: fixture.wechatRuntimeEvidenceFile,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: fixture.v8EvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: fixture.v8ReportDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: fixture.jscEvidenceDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: fixture.jscReportDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: fixture.targetEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: fixture.targetReportDir,
});
assert.notEqual(missingWebWasmRuntimeResult.status, 0, "仅缺少抖音 Web/WASM runtime 证据时，最终商业证据包门禁必须失败。");
const missingWebWasmRuntimeOutput = `${missingWebWasmRuntimeResult.stdout}\n${missingWebWasmRuntimeResult.stderr}`;
assert.match(missingWebWasmRuntimeOutput, /web-wasm-papi-runtime-evidence=/);

const missingImplementationResult = runGate({
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fixture.dependencyRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: fixture.dependencyReportDir,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixture.incompleteImplementationRoot,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixture.incompleteImplementationReportDir,
  JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: fixture.wechatRuntimeEvidenceFile,
  DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: fixture.douyinRuntimeEvidenceFile,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: fixture.v8EvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: fixture.v8ReportDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: fixture.jscEvidenceDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: fixture.jscReportDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: fixture.targetEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: fixture.targetReportDir,
});
assert.notEqual(missingImplementationResult.status, 0, "仅缺少原生运行时后端实现时，最终商业证据包门禁必须失败。");
const missingImplementationOutput = `${missingImplementationResult.stdout}\n${missingImplementationResult.stderr}`;
assert.match(missingImplementationOutput, /native-runtime-backend-implementation=未闭合/);

const closedResult = runGate({
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fixture.dependencyRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: fixture.dependencyReportDir,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixture.implementationRoot,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixture.implementationReportDir,
  JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: fixture.wechatRuntimeEvidenceFile,
  DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: fixture.douyinRuntimeEvidenceFile,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: fixture.v8EvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: fixture.v8ReportDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: fixture.jscEvidenceDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: fixture.jscReportDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: fixture.targetEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: fixture.targetReportDir,
});
assert.equal(closedResult.status, 0, closedResult.stderr || closedResult.stdout);
assert.match(closedResult.stdout, /最终商业证据包已闭合/);
assert.match(closedResult.stdout, /current-baseline-manual-recheck/);
assert.match(closedResult.stdout, /native-runtime-backend-dependencies/);
assert.match(closedResult.stdout, /native-runtime-backend-implementation/);
assert.match(closedResult.stdout, /web-wasm-papi-runtime-evidence/);
assert.match(closedResult.stdout, /native-v8-target-evidence/);

const closedWithBootstrapSuggestedDouyinResult = runGate({
  JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: fixture.bootstrapReportDir,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fixture.dependencyRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: fixture.dependencyReportDir,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: fixture.implementationRoot,
  JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: fixture.implementationReportDir,
  JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: fixture.wechatRuntimeEvidenceFile,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: fixture.v8EvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: fixture.v8ReportDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: fixture.jscEvidenceDir,
  JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: fixture.jscReportDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: fixture.targetEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: fixture.targetReportDir,
});
assert.equal(
  closedWithBootstrapSuggestedDouyinResult.status,
  0,
  closedWithBootstrapSuggestedDouyinResult.stderr || closedWithBootstrapSuggestedDouyinResult.stdout,
);
assert.match(closedWithBootstrapSuggestedDouyinResult.stdout, /web-wasm-papi-runtime-evidence/);

console.log("最终商业证据包回归门禁通过。");

function createFixtureEvidence() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-package-"));
  const dependencyRoot = path.join(tmpRoot, "dependencies");
  const dependencyReportDir = path.join(tmpRoot, "dependency-report");
  const implementationRoot = path.join(tmpRoot, "implementation");
  const implementationReportDir = path.join(tmpRoot, "implementation-report");
  const incompleteImplementationRoot = path.join(tmpRoot, "incomplete-implementation");
  const incompleteImplementationReportDir = path.join(tmpRoot, "incomplete-implementation-report");
  const v8EvidenceDir = path.join(tmpRoot, "v8-evidence");
  const jscEvidenceDir = path.join(tmpRoot, "jsc-evidence");
  const targetEvidenceDir = path.join(tmpRoot, "target-evidence");
  const v8ReportDir = path.join(tmpRoot, "v8-report");
  const jscReportDir = path.join(tmpRoot, "jsc-report");
  const targetReportDir = path.join(tmpRoot, "target-report");
  const wechatRuntimeEvidenceFile = path.join(tmpRoot, "wechat-runtime-evidence.json");
  const douyinRuntimeEvidenceFile = path.join(tmpRoot, "douyin-runtime-evidence.json");
  const bootstrapReportDir = path.join(tmpRoot, "bootstrap-report");
  fs.mkdirSync(path.join(dependencyRoot, "v8", "include"), { recursive: true });
  fs.mkdirSync(path.join(dependencyRoot, "v8", "win64", "lib"), { recursive: true });
  fs.mkdirSync(path.join(dependencyRoot, "v8", "android", "arm64-v8a"), { recursive: true });
  fs.mkdirSync(path.join(dependencyRoot, "JavaScriptCore.framework", "Headers"), { recursive: true });
  createImplementationFixture(implementationRoot);
  createImplementationFixture(incompleteImplementationRoot);
  fs.rmSync(path.join(incompleteImplementationRoot, "native", "jsbradge_runtime", "backends", "javascriptcore", "javascriptcore_runtime.cpp"));
  fs.mkdirSync(v8EvidenceDir, { recursive: true });
  fs.mkdirSync(jscEvidenceDir, { recursive: true });
  fs.mkdirSync(targetEvidenceDir, { recursive: true });

  const v8IncludeDir = path.join(dependencyRoot, "v8", "include");
  const windowsV8LibDir = path.join(dependencyRoot, "v8", "win64", "lib");
  const androidV8LibDir = path.join(dependencyRoot, "v8", "android", "arm64-v8a");
fs.writeFileSync(path.join(v8IncludeDir, "v8.h"), "/* v8 */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "libplatform.h"), "/* libplatform */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "v8-inspector.h"), "/* v8 inspector */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsV8LibDir, "v8.dll.lib"), 0x8664);
  writeArElfFixture(path.join(androidV8LibDir, "libv8_monolith.a"), 0xb7);
  fs.writeFileSync(path.join(dependencyRoot, "JavaScriptCore.framework", "Headers", "JavaScriptCore.h"), "/* jsc */\n", "utf8");
  fs.writeFileSync(path.join(dependencyRoot, "JavaScriptCore.framework", "Headers", "JSContextRef.h"), "/* jsc context */\n", "utf8");
  writeMachOFatFixture(path.join(dependencyRoot, "JavaScriptCore.framework", "JavaScriptCore"), [0x01000007, 0x0100000c]);

  const windowsV8ArtifactPath = path.join(tmpRoot, "jsbradge_runtime.dll");
  const androidV8ArtifactPath = path.join(tmpRoot, "libjsbradge_runtime.so");
  const androidV8ApkPath = path.join(tmpRoot, "JsBradgeV8.apk");
  const v8LogPath = path.join(tmpRoot, "v8-startup.log");
  const v8Summary = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled";
  writePeFixture(windowsV8ArtifactPath, 0x8664);
  writeElfFixture(androidV8ArtifactPath, 0xb7);
  writeZipWithStoredEntries(androidV8ApkPath, [
    ["lib/arm64-v8a/libjsbradge_runtime.so", fs.readFileSync(androidV8ArtifactPath)],
  ]);
  fs.writeFileSync(v8LogPath, `${v8Summary}\n${tsSmokeLine()}\n${EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE}\n`, "utf8");
  writeJson(path.join(v8EvidenceDir, "windows.json"), v8Evidence({
    platform: "windows",
    artifactKind: "gdextension-dynamic-library",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
    artifactPath: windowsV8ArtifactPath,
    artifactSha256: sha256File(windowsV8ArtifactPath),
    includeDir: v8IncludeDir,
    libDir: windowsV8LibDir,
    libs: ["v8.dll.lib"],
    targetArchitecture: "x64",
    startupLogPath: v8LogPath,
    startupSummaryLine: v8Summary,
  }));
  writeJson(path.join(v8EvidenceDir, "android.json"), v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/arm64-v8a v8_libs=v8_monolith",
    artifactPath: androidV8ArtifactPath,
    artifactSha256: sha256File(androidV8ArtifactPath),
    includeDir: v8IncludeDir,
    libDir: androidV8LibDir,
    libs: ["v8_monolith"],
    targetArchitecture: "arm64-v8a",
    apkPath: androidV8ApkPath,
    startupLogPath: v8LogPath,
    startupSummaryLine: v8Summary,
  }));

  const iosJscArtifactPath = path.join(tmpRoot, "JsBradgeJsc.ipa");
  const macosJscArtifactPath = path.join(tmpRoot, "JsBradgeJsc.zip");
  const jscLogPath = path.join(tmpRoot, "jsc-startup.log");
  const jscSummary = "[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-cpp";
  writeZipFixture(iosJscArtifactPath, [
    ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
  ]);
  writeZipFixture(macosJscArtifactPath, [
    ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
  ]);
  fs.writeFileSync(jscLogPath, `${jscSummary}\n${tsSmokeLine()}\n${EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE}\n`, "utf8");
  writeJson(path.join(jscEvidenceDir, "ios.json"), jscEvidence({
    platform: "ios",
    artifactKind: "ipa",
    targetArchitecture: "arm64",
    artifactPath: iosJscArtifactPath,
    artifactSha256: sha256File(iosJscArtifactPath),
    startupLogPath: jscLogPath,
    startupSummaryLine: jscSummary,
    deviceKind: "physical-device",
    model: "iPhone JSC fixture",
    osVersion: "iOS 18.0",
    runner: "macOS runner fixture",
  }));
  writeJson(path.join(jscEvidenceDir, "macos.json"), jscEvidence({
    platform: "macos",
    artifactKind: "zip",
    targetArchitecture: "universal",
    artifactPath: macosJscArtifactPath,
    artifactSha256: sha256File(macosJscArtifactPath),
    startupLogPath: jscLogPath,
    startupSummaryLine: jscSummary,
    deviceKind: "target-machine",
    model: "Mac JSC fixture",
    osVersion: "macOS 15.0",
    runner: "macOS runner fixture",
  }));

  const iosTargetArtifactPath = path.join(tmpRoot, "JsBradge.ipa");
  const macosTargetArtifactPath = path.join(tmpRoot, "JsBradge.zip");
  const targetLogPath = path.join(tmpRoot, "target-startup.log");
  const targetSummary = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-cpp";
  writeZipFixture(iosTargetArtifactPath, [
    ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
  ]);
  writeZipFixture(macosTargetArtifactPath, [
    ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
  ]);
  fs.writeFileSync(targetLogPath, `${targetSummary}\n${tsSmokeLine()}\n${EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE}\n`, "utf8");
  writeJson(path.join(targetEvidenceDir, "ios.json"), targetEvidence({
    platform: "ios",
    artifactKind: "ipa",
    exportCommand: "npm run test:godot-ios-embedded-export",
    targetArchitecture: "arm64",
    artifactPath: iosTargetArtifactPath,
    artifactSha256: sha256File(iosTargetArtifactPath),
    startupLogPath: targetLogPath,
    startupSummaryLine: targetSummary,
    deviceKind: "physical-device",
    model: "iPhone fixture",
    osVersion: "iOS 18.0",
    runner: "macOS runner fixture",
  }));
  writeJson(path.join(targetEvidenceDir, "macos.json"), targetEvidence({
    platform: "macos",
    artifactKind: "zip",
    exportCommand: "npm run test:godot-macos-embedded-export",
    targetArchitecture: "universal",
    artifactPath: macosTargetArtifactPath,
    artifactSha256: sha256File(macosTargetArtifactPath),
    startupLogPath: targetLogPath,
    startupSummaryLine: targetSummary,
    deviceKind: "target-machine",
    model: "Mac fixture",
    osVersion: "macOS 15.0",
    runner: "macOS runner fixture",
  }));
  writeJson(wechatRuntimeEvidenceFile, webWasmRuntimeEvidence("wechat"));
  writeJson(douyinRuntimeEvidenceFile, webWasmRuntimeEvidence("douyin"));
  fs.mkdirSync(bootstrapReportDir, { recursive: true });
  writeJson(path.join(bootstrapReportDir, "final-evidence-bootstrap.json"), {
    schemaVersion: 1,
    suggestedEnvironment: {
      DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: douyinRuntimeEvidenceFile,
    },
  });

  return {
    dependencyRoot,
    dependencyReportDir,
    implementationRoot,
    implementationReportDir,
    incompleteImplementationRoot,
    incompleteImplementationReportDir,
    v8EvidenceDir,
    v8ReportDir,
    jscEvidenceDir,
    jscReportDir,
    targetEvidenceDir,
    targetReportDir,
    wechatRuntimeEvidenceFile,
    douyinRuntimeEvidenceFile,
    bootstrapReportDir,
  };
}

function createMissingEvidenceEnv() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-missing-"));
  const emptyDir = path.join(tmpRoot, "empty");
  const reportDir = path.join(tmpRoot, "reports");
  const missingFile = path.join(tmpRoot, "missing-runtime-evidence.json");
  fs.mkdirSync(emptyDir, { recursive: true });
  fs.mkdirSync(reportDir, { recursive: true });
  return {
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: reportDir,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: emptyDir,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: path.join(tmpRoot, "dependency-report"),
    JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT: emptyDir,
    JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR: path.join(tmpRoot, "implementation-report"),
    JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE: missingFile,
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: missingFile,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: emptyDir,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "v8-report"),
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: emptyDir,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "jsc-report"),
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: emptyDir,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "target-report"),
  };
}

function createImplementationFixture(implementationRoot) {
  const runtimeDir = path.join(implementationRoot, "native", "jsbradge_runtime");
  fs.mkdirSync(path.join(runtimeDir, "src"), { recursive: true });
  fs.mkdirSync(path.join(runtimeDir, "core"), { recursive: true });
  fs.mkdirSync(path.join(runtimeDir, "build", "scons"), { recursive: true });
  writeJson(path.join(implementationRoot, "package.json"), {
    scripts: {
      "test:native-quickjs-runtime": "node fixture-quickjs-runtime-test.cjs",
      "test:native-v8-runtime": "node fixture-v8-runtime-test.cjs",
      "test:native-javascriptcore-runtime": "node fixture-jsc-runtime-test.cjs",
    },
  });
  writeBackendFixture(runtimeDir, {
    adapterClass: "QuickJsRuntime",
    fileBase: "quickjs_runtime",
  });
  writeBackendFixture(runtimeDir, {
    adapterClass: "V8Runtime",
    fileBase: "v8_runtime",
  });
  writeBackendFixture(runtimeDir, {
    adapterClass: "JavaScriptCoreRuntime",
    fileBase: "javascriptcore_runtime",
  });
  fs.writeFileSync(
    path.join(runtimeDir, "core", "jsbradge_runtime.h"),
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
    path.join(runtimeDir, "core", "jsbradge_runtime.cpp"),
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
    path.join(runtimeDir, "SConstruct"),
    "from runtime_sources import get_runtime_sources\nsources = get_runtime_sources()\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(runtimeDir, "build", "scons", "runtime_sources.py"),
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

function v8Evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    buildCommand: options.buildCommand,
    v8Sdk: {
      includeDir: options.includeDir,
      libDir: options.libDir,
      libs: options.libs,
      targetArchitecture: options.targetArchitecture,
    },
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    ...(options.platform === "android" ? {
      targetDevice: {
        serial: "android-arm64-fixture",
        primaryAbi: "arm64-v8a",
        abiList: "arm64-v8a,armeabi-v7a,armeabi",
        nativeBridge: "",
      },
      apkRuntimeEntry: {
        apkPath: options.apkPath,
        apkSha256: sha256File(options.apkPath),
        apkBytes: fs.statSync(options.apkPath).size,
        path: "lib/arm64-v8a/libjsbradge_runtime.so",
        sizeBytes: fs.statSync(options.artifactPath).size,
        sha256: options.artifactSha256,
        artifactSha256: options.artifactSha256,
        compressionMethod: 0,
        matchesRuntimeArtifact: true,
      },
    } : {}),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-cpp",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    papiDispatchSmoke: papiDispatchSmokeEvidence(),
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    sourceAudit: sourceAudit("tools/native-v8-target-evidence/collect-evidence.cjs", options),
  };
}

function targetEvidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    exportCommand: options.exportCommand,
    targetArchitecture: options.targetArchitecture,
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    packagedExecutable: packagedExecutable(options.platform),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "quickjs-ng",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-cpp",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    papiDispatchSmoke: papiDispatchSmokeEvidence(),
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    manualDevice: {
      deviceKind: options.deviceKind,
      model: options.model,
      osVersion: options.osVersion,
      runner: options.runner,
    },
    targetLaunch: targetLaunch(options.platform),
    sourceAudit: sourceAudit("tools/native-target-platform-evidence/collect-evidence.cjs", options),
  };
}

function tsSmokeLine() {
  return "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
}

function papiDispatchSmokeEvidence() {
  return {
    ok: true,
    dispatcherBackend: EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
    op: EXPECTED_PAPI_DISPATCH_SMOKE_OP,
    target: EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
    result: EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
  };
}

function jscEvidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    targetArchitecture: options.targetArchitecture,
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    packagedExecutable: packagedExecutable(options.platform),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "javascriptcore",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-cpp",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    papiDispatchSmoke: papiDispatchSmokeEvidence(),
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    manualDevice: {
      deviceKind: options.deviceKind,
      model: options.model,
      osVersion: options.osVersion,
      runner: options.runner,
    },
    targetLaunch: targetLaunch(options.platform),
    sourceAudit: sourceAudit("tools/native-jsc-target-evidence/collect-evidence.cjs", options),
  };
}

function targetLaunch(platform) {
  return {
    command: process.execPath,
    args: [`--jsbradge-${platform}-target-fixture`],
    cwd: root,
    timeoutMs: platform === "ios" ? 120000 : 60000,
  };
}

function webWasmRuntimeEvidence(platform) {
  const startSource = platform === "wechat" ? "wechat-papi-smoke-started" : "douyin-papi-smoke-started";
  const logs = [
    {
      level: "info",
      source: "godot-started",
      detail: { reason: "fixture" },
      timestamp: 1000,
      transport: `${platform}-fixture`,
    },
    {
      level: "info",
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: {
          canvasId: "godot-canvas",
          width: 960,
          height: 540,
          contextType: "webgl1",
          maxFragmentUniformVectors: 512,
          maxVertexUniformVectors: 1024,
          maxTextureImageUnits: 8,
          maxCombinedTextureImageUnits: 16,
        },
      },
      timestamp: 1010,
      transport: `${platform}-fixture`,
    },
    {
      level: "info",
      source: "godot-render-diagnostic",
      detail: { source: "webgl.commit_frame", detail: {} },
      timestamp: 1020,
      transport: `${platform}-fixture`,
    },
    {
      level: "info",
      source: startSource,
      detail: { reason: "fixture", startedAt: 1100 },
      timestamp: 1100,
      transport: `${platform}-fixture`,
    },
    {
      level: "info",
      source: "papi-smoke-passed",
      detail: {
        status: "passed",
        startedAt: 1100,
        completedAt: 1142,
        elapsedMs: 42,
        operations: 3,
        requiredSmoke: {
          op: "papi.node.get",
          target: "BasketballController",
          dispatcherBackend: "web-wasm-cpp",
          result: "ok",
        },
      },
      timestamp: 1142,
      transport: `${platform}-fixture`,
    },
  ];
  return {
    schemaVersion: 1,
    evidenceSource: `${platform}-fixture-runtime-evidence`,
    packageSnapshot: {
      manifest: {
        platform,
        profile: { name: "basketball" },
        godot: { renderStrategy: { mode: "godot-webgl-direct" } },
        commercialBoundary: {
          noGameBusinessLogic: true,
          noCanvasBusinessRedraw: true,
          noFallbackAsCommercialResult: true,
        },
      },
    },
    consoleScreenshot: {
      status: "passed",
      report: {
        directVisualPresent: true,
        godotBasketballScenePresent: true,
        markerFallbackAccepted: false,
        visualFrameChanged: true,
      },
    },
    logs,
  };
}

function sourceAudit(collector, options) {
  return {
    schemaVersion: 1,
    collectedBy: collector,
    collectedAt: "2026-06-09T00:00:00.000Z",
    collectorCommand: `node ${collector}`,
    artifactSha256: sha256File(options.artifactPath),
    startupLogSha256: sha256File(options.startupLogPath),
    startupLogBytes: fs.statSync(options.startupLogPath).size,
    sourceCommit: options.sourceCommit || currentHead,
  };
}

function packagedExecutable(platform) {
  const content = platform === "ios"
    ? machoThin(0x0100000c)
    : machoFat([0x01000007, 0x0100000c]);
  return {
    path: platform === "ios" ? "Payload/JsBradge.app/JsBradge" : "JsBradge.app/Contents/MacOS/JsBradge",
    sha256: sha256Buffer(content),
    sizeBytes: content.length,
    architectures: platform === "ios" ? ["arm64"] : ["x64", "arm64"],
  };
}

function runGate(env) {
  return childProcess.spawnSync(process.execPath, [gate], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function finalEvidenceClosedSection(output) {
  const marker = "最终商业证据包已闭合。";
  const index = output.lastIndexOf(marker);
  return index >= 0 ? output.slice(index) : output;
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function gitHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

function writePeFixture(file, machine) {
  const buffer = Buffer.alloc(128);
  buffer.write("MZ", 0, "ascii");
  buffer.writeUInt32LE(0x40, 0x3c);
  buffer.write("PE\0\0", 0x40, "ascii");
  buffer.writeUInt16LE(machine, 0x44);
  fs.writeFileSync(file, buffer);
}

function writeElfFixture(file, machine) {
  const buffer = Buffer.alloc(64);
  buffer.writeUInt8(0x7f, 0);
  buffer.write("ELF", 1, "ascii");
  buffer.writeUInt8(2, 4);
  buffer.writeUInt8(1, 5);
  buffer.writeUInt16LE(machine, 18);
  fs.writeFileSync(file, buffer);
}

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  const name = Buffer.from("v8.o/           ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(elf.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, elf]));
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  const name = Buffer.from("v8.obj/         ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(coff.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, coff]));
}

function writeMachOFatFixture(file, cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  fs.writeFileSync(file, header);
}

function writeZipFixture(filePath, entries) {
  const chunks = [];
  for (const [name, data] of entries) {
    const nameBuffer = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    header.writeUInt16LE(0, 28);
    chunks.push(header, nameBuffer, data);
  }
  fs.writeFileSync(filePath, Buffer.concat(chunks));
}

function writeZipWithStoredEntries(filePath, entries) {
  const chunks = [];
  const centralDirectory = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuffer = Buffer.from(name, "utf8");
    const content = Buffer.from(data);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    chunks.push(localHeader, nameBuffer, content);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralDirectory.push(centralHeader, nameBuffer);
    offset += localHeader.length + nameBuffer.length + content.length;
  }
  const centralDirectoryOffset = offset;
  const centralDirectorySize = centralDirectory.reduce((total, chunk) => total + chunk.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectorySize, 12);
  end.writeUInt32LE(centralDirectoryOffset, 16);
  end.writeUInt16LE(0, 20);
  fs.writeFileSync(filePath, Buffer.concat([...chunks, ...centralDirectory, end]));
}

function machoThin(cpuType) {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32LE(0xfeedfacf, 0);
  buffer.writeUInt32LE(cpuType, 4);
  return buffer;
}

function machoFat(cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  return header;
}
