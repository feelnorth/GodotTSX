#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const scannerPath = path.join(root, "tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs");
const reportPath = path.join(root, ".generated-checks/native-runtime-backend-dependencies/native-runtime-backend-dependencies.json");
const markdownPath = path.join(root, ".generated-checks/native-runtime-backend-dependencies/native-runtime-backend-dependencies.md");

assert.equal(
  packageJson.scripts["generate:native-runtime-backend-dependencies"],
  "node tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs",
);
assert.equal(
  packageJson.scripts["test:native-runtime-backend-dependencies"],
  "npm run bootstrap:puerts-v8-backend && node tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs && node tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs --check && node tests/native-runtime-backend-dependencies-regression.cjs && node tests/native-runtime-backend-dependencies-strict-regression.cjs && npm run test:puerts-v8-backend-bootstrap",
);
assert.ok(fs.existsSync(scannerPath), "native runtime backend dependency scanner must exist");
assert.ok(fs.existsSync(reportPath), "native runtime backend dependency JSON report must exist");
assert.ok(fs.existsSync(markdownPath), "native runtime backend dependency Markdown report must exist");
const scannerSource = fs.readFileSync(scannerPath, "utf8");
assert.match(scannerSource, /function writeFileAtomic/, "dependency scanner must use atomic report writes.");
assert.match(scannerSource, /fs\.renameSync\(tempPath, filePath\)/, "dependency scanner must publish reports with atomic rename.");
assert.doesNotMatch(scannerSource, /fs\.writeFileSync\(jsonPath,\s*json,\s*"utf8"\)/, "dependency scanner must not write JSON report directly.");
assert.doesNotMatch(scannerSource, /fs\.writeFileSync\(markdownPath,\s*markdown,\s*"utf8"\)/, "dependency scanner must not write Markdown report directly.");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs");
assert.equal(report.finalCommercialDependencyClosed, true);
assert.deepEqual(report.blockingMissingEngines, []);
assert.ok(Array.isArray(report.scanRoots), "dependency report must expose scanned roots.");
assert.deepEqual(report.scanRoots.filter(item => item.kind === "default-third-party").map(item => item.path), [
  "native/jsbradge_runtime/third_party",
]);
assert.equal(report.scanRoots.find(item => item.kind === "default-third-party").exists, true);
assert.ok(
  report.scanRoots.some(item =>
    item.kind === "puerts-backend-v8-bootstrap" &&
    /(^|\/)\.third_party_cache\/puerts-backend-v8\/v8_13\.6\.233\.17$/.test(item.path) &&
    item.exists === true),
  "default dependency report must consume Puerts backend-v8 bootstrap evidence.",
);

assert.equal(report.engines["quickjs-ng"].dependencyStatus, "present");
assert.equal(report.engines["quickjs-ng"].commercialDependencyReady, true);
assert.match(report.engines["quickjs-ng"].evidence.headers.join("\n"), /quickjs\.h/);
assert.match(report.engines["quickjs-ng"].evidence.sources.join("\n"), /quickjs\.c/);
assertEvidenceDetail(report.engines["quickjs-ng"], "header", /quickjs\.h$/);
assertEvidenceDetail(report.engines["quickjs-ng"], "source", /quickjs\.c$/);

assert.equal(report.engines.v8.dependencyStatus, "present");
assert.equal(report.engines.v8.commercialDependencyReady, true);
assert.equal(report.engines.v8.requiredEvidence.headers.includes("v8.h"), true);
assert.equal(report.engines.v8.requiredEvidence.headers.includes("v8-inspector.h"), true);
assert.equal(report.engines.v8.requiredEvidence.libraries.includes("libv8 or wee8"), true);
assert.equal(report.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.equal(report.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.equal(report.engines.v8.requiredTargets.androidX64.dependencyStatus, "present");
assert.equal(report.engines.v8.backendPackages[0].provider, "puerts-backend-v8");
assert.equal(report.engines.v8.backendPackages[0].version, "13.6.233.17");

assert.equal(report.engines.javascriptcore.dependencyStatus, "present");
assert.equal(report.engines.javascriptcore.commercialDependencyReady, true);
assert.equal(report.engines.javascriptcore.artifactKind, "system-framework");
assert.equal(report.engines.javascriptcore.requiredEvidence.frameworks.includes("JavaScriptCore system framework"), true);
assert.ok(
  report.engines.javascriptcore.systemFrameworkLinkRules.some(item =>
    item.platform === "ios" &&
    item.framework === "JavaScriptCore" &&
    item.path === "native/jsbradge_runtime/SConstruct"),
  "JSC 依赖报告必须证明 iOS Apple 系统 framework 链接规则。",
);
assert.ok(
  report.engines.javascriptcore.systemFrameworkLinkRules.some(item =>
    item.platform === "macos" &&
    item.framework === "JavaScriptCore" &&
    item.path === "native/jsbradge_runtime/SConstruct"),
  "JSC 依赖报告必须证明 macOS Apple 系统 framework 链接规则。",
);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-"));
const externalRoot = path.join(tempRoot, "external");
const outputDir = path.join(tempRoot, "report");
fs.mkdirSync(path.join(externalRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(externalRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(externalRoot, "v8", "android", "arm64-v8a"), { recursive: true });
fs.mkdirSync(path.join(externalRoot, "v8", "android", "x64"), { recursive: true });
fs.writeFileSync(path.join(externalRoot, "v8", "include", "v8.h"), "/* v8 header */\n");
fs.writeFileSync(path.join(externalRoot, "v8", "include", "libplatform.h"), "/* v8 libplatform header */\n");
fs.writeFileSync(path.join(externalRoot, "v8", "include", "v8-inspector.h"), "/* v8 inspector header */\n");
writeCoffArchiveFixture(path.join(externalRoot, "v8", "win64", "lib", "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(externalRoot, "v8", "android", "arm64-v8a", "libv8_monolith.a"), 0xb7);
writeArElfFixture(path.join(externalRoot, "v8", "android", "x64", "libv8_monolith.a"), 0x3e);
fs.mkdirSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers"), { recursive: true });
fs.writeFileSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers", "JavaScriptCore.h"), "/* jsc header */\n");
fs.writeFileSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers", "JSContextRef.h"), "/* jsc context */\n");
writeMachOFatFixture(path.join(externalRoot, "JavaScriptCore.framework", "JavaScriptCore"), [0x01000007, 0x0100000c]);

childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: externalRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: outputDir,
  },
  stdio: "pipe",
});

const externalReport = JSON.parse(
  fs.readFileSync(path.join(outputDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(externalReport.engines.v8.dependencyStatus, "present");
assert.equal(externalReport.engines.v8.commercialDependencyReady, true);
assert.ok(
  externalReport.scanRoots.some(item =>
    item.kind === "configured" &&
    item.path === externalRoot.replace(/\\/g, "/") &&
    item.exists === true),
  "external dependency report must identify configured SDK scan root.",
);
assert.match(externalReport.engines.v8.evidence.headers.join("\n"), /v8\.h/);
assert.match(externalReport.engines.v8.evidence.headers.join("\n"), /libplatform\.h/);
assert.match(externalReport.engines.v8.evidence.libraries.join("\n"), /v8\.dll\.lib/);
assert.match(externalReport.engines.v8.evidence.libraries.join("\n"), /libv8_monolith\.a/);
assertEvidenceDetail(externalReport.engines.v8, "header", /v8\.h$/);
assertEvidenceDetail(externalReport.engines.v8, "library", /v8\.dll\.lib$/);
assertEvidenceDetail(externalReport.engines.v8, "library", /libv8_monolith\.a$/);
assert.equal(externalReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.match(externalReport.engines.v8.requiredTargets.windowsX64.libraries.join("\n"), /v8\.dll\.lib/);
assert.equal(externalReport.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.match(externalReport.engines.v8.requiredTargets.androidArm64.libraries.join("\n"), /libv8_monolith\.a/);
assert.equal(externalReport.engines.v8.requiredTargets.androidX64.dependencyStatus, "present");
assert.match(externalReport.engines.v8.requiredTargets.androidX64.libraries.join("\n"), /android\/x64\/libv8_monolith\.a/);
assert.equal(externalReport.engines.javascriptcore.dependencyStatus, "present");
assert.equal(externalReport.engines.javascriptcore.commercialDependencyReady, true);
assert.match(externalReport.engines.javascriptcore.evidence.frameworks.join("\n"), /JavaScriptCore\.framework/);
assertEvidenceDetail(externalReport.engines.javascriptcore, "framework", /JavaScriptCore\.framework\/JavaScriptCore$/);
assert.deepEqual(externalReport.blockingMissingEngines, []);

const puertsBackendRoot = path.join(tempRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsIncludeDir = path.join(puertsBackendRoot, "Inc");
const puertsWindowsLibDir = path.join(puertsBackendRoot, "Lib", "Win64");
const puertsAndroidLibDir = path.join(puertsBackendRoot, "Lib", "Android", "arm64-v8a");
const puertsAndroidX64LibDir = path.join(puertsBackendRoot, "Lib", "Android", "x64");
const puertsReportDir = path.join(tempRoot, "puerts-report");
fs.mkdirSync(path.join(puertsIncludeDir, "libplatform"), { recursive: true });
fs.mkdirSync(puertsWindowsLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidX64LibDir, { recursive: true });
fs.writeFileSync(path.join(puertsIncludeDir, "v8.h"), "/* puerts backend-v8 header */\n");
fs.writeFileSync(path.join(puertsIncludeDir, "v8-inspector.h"), "/* puerts backend-v8 inspector */\n");
fs.writeFileSync(path.join(puertsIncludeDir, "libplatform", "libplatform.h"), "/* puerts backend-v8 libplatform */\n");
writeCoffArchiveFixture(path.join(puertsWindowsLibDir, "wee8.lib"), 0x8664);
writeArElfFixture(path.join(puertsAndroidLibDir, "libwee8.a"), 0xb7);
writeArElfFixture(path.join(puertsAndroidX64LibDir, "libwee8.a"), 0x3e);

childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: puertsBackendRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: puertsReportDir,
  },
  stdio: "pipe",
});

const puertsReport = JSON.parse(
  fs.readFileSync(path.join(puertsReportDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(puertsReport.engines.v8.dependencyStatus, "present");
assert.equal(puertsReport.engines.v8.commercialDependencyReady, true);
assert.match(puertsReport.engines.v8.evidence.headers.join("\n"), /Inc\/v8\.h/);
assert.match(puertsReport.engines.v8.evidence.headers.join("\n"), /Inc\/libplatform\/libplatform\.h/);
assert.match(puertsReport.engines.v8.evidence.headers.join("\n"), /Inc\/v8-inspector\.h/);
assert.match(puertsReport.engines.v8.evidence.libraries.join("\n"), /Lib\/Win64\/wee8\.lib/);
assert.match(puertsReport.engines.v8.evidence.libraries.join("\n"), /Lib\/Android\/arm64-v8a\/libwee8\.a/);
assert.match(puertsReport.engines.v8.evidence.libraries.join("\n"), /Lib\/Android\/x64\/libwee8\.a/);
assert.equal(puertsReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.match(puertsReport.engines.v8.requiredTargets.windowsX64.libraries.join("\n"), /wee8\.lib/);
assert.equal(puertsReport.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.match(puertsReport.engines.v8.requiredTargets.androidArm64.libraries.join("\n"), /libwee8\.a/);
assert.equal(puertsReport.engines.v8.requiredTargets.androidX64.dependencyStatus, "present");
assert.match(puertsReport.engines.v8.requiredTargets.androidX64.libraries.join("\n"), /Lib\/Android\/x64\/libwee8\.a/);
assert.deepEqual(puertsReport.engines.v8.backendPackages, [
  {
    provider: "puerts-backend-v8",
    version: "13.6.233.17",
    packageName: "v8_13.6.233.17",
    sourceUrl: "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz",
    temporaryThirdPartyBackend: true,
    root: puertsBackendRoot.replace(/\\/g, "/"),
    includeDir: path.join(puertsBackendRoot, "Inc").replace(/\\/g, "/"),
    libraries: [
      path.join(puertsWindowsLibDir, "wee8.lib").replace(/\\/g, "/"),
      path.join(puertsAndroidLibDir, "libwee8.a").replace(/\\/g, "/"),
      path.join(puertsAndroidX64LibDir, "libwee8.a").replace(/\\/g, "/"),
    ],
  },
]);
assert.deepEqual(puertsReport.blockingMissingEngines, []);

const matrix = runtimeBackend.createNativeRuntimeCapabilityMatrix();
assert.equal(matrix.windows.quickjsNg.dependencyProbe, "native-runtime-backend-dependencies");
assert.equal(matrix.windows.quickjsNg.dependencyStatus, "present");
assert.equal(matrix.windows.v8.dependencyProbe, "native-runtime-backend-dependencies");
assert.equal(matrix.windows.v8.dependencyStatus, "present");
assert.equal(matrix.android.v8.dependencyStatus, "present");
assert.equal(matrix.ios.javascriptCore.dependencyStatus, "present");
assert.equal(matrix.macos.javascriptCore.dependencyStatus, "present");

const x86OnlyRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-x86-v8-"));
fs.mkdirSync(path.join(x86OnlyRoot, "win32", "include", "v8"), { recursive: true });
fs.mkdirSync(path.join(x86OnlyRoot, "win32", "libs"), { recursive: true });
fs.mkdirSync(path.join(x86OnlyRoot, "android", "arm64-v8a", "v8"), { recursive: true });
fs.mkdirSync(path.join(x86OnlyRoot, "android", "x64", "v8"), { recursive: true });
fs.writeFileSync(path.join(x86OnlyRoot, "win32", "include", "v8", "v8.h"), "/* v8 header */\n");
fs.writeFileSync(path.join(x86OnlyRoot, "win32", "include", "v8", "libplatform.h"), "/* v8 libplatform header */\n");
fs.writeFileSync(path.join(x86OnlyRoot, "win32", "include", "v8", "v8-inspector.h"), "/* v8 inspector header */\n");
writeCoffArchiveFixture(path.join(x86OnlyRoot, "win32", "libs", "v8.dll.lib"), 0x14c);
writePeFixture(path.join(x86OnlyRoot, "win32", "libs", "v8.dll"), 0x14c);
writeArElfFixture(path.join(x86OnlyRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a"), 0xb7);
writeArElfFixture(path.join(x86OnlyRoot, "android", "x64", "v8", "libv8_monolith.a"), 0x3e);

const x86OnlyReportDir = path.join(x86OnlyRoot, "report");
childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: x86OnlyRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: x86OnlyReportDir,
  },
  stdio: "pipe",
});

const x86OnlyReport = JSON.parse(
  fs.readFileSync(path.join(x86OnlyReportDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(x86OnlyReport.engines.v8.dependencyStatus, "missing");
assert.equal(x86OnlyReport.engines.v8.commercialDependencyReady, false);
assert.equal(x86OnlyReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "missing");
assert.deepEqual(x86OnlyReport.engines.v8.requiredTargets.windowsX64.libraries, []);
assert.deepEqual(x86OnlyReport.engines.v8.requiredTargets.windowsX64.rejectedLibraries, [
  {
    library: path.join(x86OnlyRoot, "win32", "libs", "v8.dll").replace(/\\/g, "/"),
    architecture: "x86",
    machine: "0x14c",
    sizeBytes: fs.statSync(path.join(x86OnlyRoot, "win32", "libs", "v8.dll")).size,
    sha256: sha256File(path.join(x86OnlyRoot, "win32", "libs", "v8.dll")),
    reason: "requires-windows-x64-coff-or-pe",
  },
  {
    library: path.join(x86OnlyRoot, "win32", "libs", "v8.dll.lib").replace(/\\/g, "/"),
    architecture: "x86",
    machine: "0x14c",
    sizeBytes: fs.statSync(path.join(x86OnlyRoot, "win32", "libs", "v8.dll.lib")).size,
    sha256: sha256File(path.join(x86OnlyRoot, "win32", "libs", "v8.dll.lib")),
    reason: "requires-windows-x64-coff-or-pe",
  },
]);
assert.equal(x86OnlyReport.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.equal(x86OnlyReport.engines.v8.requiredTargets.androidX64.dependencyStatus, "present");

const invalidAndroidRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-invalid-android-v8-"));
fs.mkdirSync(path.join(invalidAndroidRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(invalidAndroidRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(invalidAndroidRoot, "android", "arm64-v8a", "v8"), { recursive: true });
fs.mkdirSync(path.join(invalidAndroidRoot, "android", "x64", "v8"), { recursive: true });
fs.writeFileSync(path.join(invalidAndroidRoot, "v8", "include", "v8.h"), "/* v8 header */\n");
fs.writeFileSync(path.join(invalidAndroidRoot, "v8", "include", "libplatform.h"), "/* v8 libplatform header */\n");
fs.writeFileSync(path.join(invalidAndroidRoot, "v8", "include", "v8-inspector.h"), "/* v8 inspector header */\n");
writeCoffArchiveFixture(path.join(invalidAndroidRoot, "v8", "win64", "lib", "v8.dll.lib"), 0x8664);
fs.writeFileSync(path.join(invalidAndroidRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a"), "not-an-ar-archive\n");
fs.writeFileSync(path.join(invalidAndroidRoot, "android", "x64", "v8", "libv8_monolith.a"), "not-an-ar-archive\n");

const invalidAndroidReportDir = path.join(invalidAndroidRoot, "report");
childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: invalidAndroidRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: invalidAndroidReportDir,
  },
  stdio: "pipe",
});

const invalidAndroidReport = JSON.parse(
  fs.readFileSync(path.join(invalidAndroidReportDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(invalidAndroidReport.engines.v8.dependencyStatus, "missing");
assert.equal(invalidAndroidReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.equal(invalidAndroidReport.engines.v8.requiredTargets.androidArm64.dependencyStatus, "missing");
assert.equal(invalidAndroidReport.engines.v8.requiredTargets.androidX64.dependencyStatus, "missing");
assert.deepEqual(invalidAndroidReport.engines.v8.requiredTargets.androidArm64.libraries, []);
assert.deepEqual(invalidAndroidReport.engines.v8.requiredTargets.androidX64.libraries, []);
assert.deepEqual(invalidAndroidReport.engines.v8.requiredTargets.androidArm64.rejectedLibraries, [
  {
    library: path.join(invalidAndroidRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a").replace(/\\/g, "/"),
    architecture: "unknown",
    machine: "unknown",
    sizeBytes: fs.statSync(path.join(invalidAndroidRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a")).size,
    sha256: sha256File(path.join(invalidAndroidRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a")),
    reason: "requires-android-arm64-elf-archive",
  },
]);
assert.deepEqual(invalidAndroidReport.engines.v8.requiredTargets.androidX64.rejectedLibraries, [
  {
    library: path.join(invalidAndroidRoot, "android", "x64", "v8", "libv8_monolith.a").replace(/\\/g, "/"),
    architecture: "unknown",
    machine: "unknown",
    sizeBytes: fs.statSync(path.join(invalidAndroidRoot, "android", "x64", "v8", "libv8_monolith.a")).size,
    sha256: sha256File(path.join(invalidAndroidRoot, "android", "x64", "v8", "libv8_monolith.a")),
    reason: "requires-android-x64-elf-archive",
  },
]);

const invalidWindowsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-invalid-windows-v8-"));
fs.mkdirSync(path.join(invalidWindowsRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(invalidWindowsRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(invalidWindowsRoot, "android", "arm64-v8a", "v8"), { recursive: true });
fs.mkdirSync(path.join(invalidWindowsRoot, "android", "x64", "v8"), { recursive: true });
fs.writeFileSync(path.join(invalidWindowsRoot, "v8", "include", "v8.h"), "/* v8 header */\n");
fs.writeFileSync(path.join(invalidWindowsRoot, "v8", "include", "libplatform.h"), "/* v8 libplatform header */\n");
fs.writeFileSync(path.join(invalidWindowsRoot, "v8", "include", "v8-inspector.h"), "/* v8 inspector header */\n");
fs.writeFileSync(path.join(invalidWindowsRoot, "v8", "win64", "lib", "v8.dll.lib"), "not-a-coff-archive\n");
writeArElfFixture(path.join(invalidWindowsRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a"), 0xb7);
writeArElfFixture(path.join(invalidWindowsRoot, "android", "x64", "v8", "libv8_monolith.a"), 0x3e);

const invalidWindowsReportDir = path.join(invalidWindowsRoot, "report");
childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: invalidWindowsRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: invalidWindowsReportDir,
  },
  stdio: "pipe",
});

const invalidWindowsReport = JSON.parse(
  fs.readFileSync(path.join(invalidWindowsReportDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(invalidWindowsReport.engines.v8.dependencyStatus, "missing");
assert.equal(invalidWindowsReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "missing");
assert.deepEqual(invalidWindowsReport.engines.v8.requiredTargets.windowsX64.libraries, []);
assert.deepEqual(invalidWindowsReport.engines.v8.requiredTargets.windowsX64.rejectedLibraries, [
  {
    library: path.join(invalidWindowsRoot, "v8", "win64", "lib", "v8.dll.lib").replace(/\\/g, "/"),
    architecture: "unknown",
    machine: "unknown",
    sizeBytes: fs.statSync(path.join(invalidWindowsRoot, "v8", "win64", "lib", "v8.dll.lib")).size,
    sha256: sha256File(path.join(invalidWindowsRoot, "v8", "win64", "lib", "v8.dll.lib")),
    reason: "requires-windows-x64-coff-or-pe",
  },
]);

const invalidJscRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-invalid-jsc-"));
fs.mkdirSync(path.join(invalidJscRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(invalidJscRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(invalidJscRoot, "v8", "android", "arm64-v8a"), { recursive: true });
fs.mkdirSync(path.join(invalidJscRoot, "v8", "android", "x64"), { recursive: true });
fs.writeFileSync(path.join(invalidJscRoot, "v8", "include", "v8.h"), "/* v8 header */\n");
fs.writeFileSync(path.join(invalidJscRoot, "v8", "include", "libplatform.h"), "/* v8 libplatform header */\n");
fs.writeFileSync(path.join(invalidJscRoot, "v8", "include", "v8-inspector.h"), "/* v8 inspector header */\n");
writeCoffArchiveFixture(path.join(invalidJscRoot, "v8", "win64", "lib", "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(invalidJscRoot, "v8", "android", "arm64-v8a", "libv8_monolith.a"), 0xb7);
writeArElfFixture(path.join(invalidJscRoot, "v8", "android", "x64", "libv8_monolith.a"), 0x3e);
fs.mkdirSync(path.join(invalidJscRoot, "JavaScriptCore.framework", "Headers"), { recursive: true });
fs.writeFileSync(path.join(invalidJscRoot, "JavaScriptCore.framework", "Headers", "JavaScriptCore.h"), "/* jsc header */\n");
fs.writeFileSync(path.join(invalidJscRoot, "JavaScriptCore.framework", "Headers", "JSContextRef.h"), "/* jsc context */\n");
const invalidJscFramework = path.join(invalidJscRoot, "JavaScriptCore.framework", "JavaScriptCore");
writeMachOFatFixture(invalidJscFramework, [0x01000007]);

const invalidJscReportDir = path.join(invalidJscRoot, "report");
childProcess.execFileSync(process.execPath, [scannerPath], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: invalidJscRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: invalidJscReportDir,
  },
  stdio: "pipe",
});

const invalidJscReport = JSON.parse(
  fs.readFileSync(path.join(invalidJscReportDir, "native-runtime-backend-dependencies.json"), "utf8"),
);
assert.equal(invalidJscReport.engines.javascriptcore.dependencyStatus, "present");
assert.equal(invalidJscReport.engines.javascriptcore.commercialDependencyReady, true);
assert.deepEqual(invalidJscReport.engines.javascriptcore.rejectedFrameworks, [
  {
    framework: invalidJscFramework.replace(/\\/g, "/"),
    architectures: ["x64"],
    sizeBytes: fs.statSync(invalidJscFramework).size,
    sha256: sha256File(invalidJscFramework),
    reason: "requires-universal-x64-arm64-macho",
  },
]);
const invalidJscMarkdown = fs.readFileSync(
  path.join(invalidJscReportDir, "native-runtime-backend-dependencies.md"),
  "utf8",
);
assert.match(invalidJscMarkdown, /rejected javascriptcore framework:/);
assert.match(invalidJscMarkdown, /architectures=x64/);
assert.match(invalidJscMarkdown, /requires-universal-x64-arm64-macho/);
assert.match(invalidJscMarkdown, /sha256=/);
assert.deepEqual(invalidJscReport.blockingMissingEngines, []);

for (const [platform, capabilities] of Object.entries(matrix)) {
  for (const capability of Object.values(capabilities)) {
    assert.equal(capability.dependencyProbe, "native-runtime-backend-dependencies", `${platform}:${capability.engine} must name dependency probe`);
    assert.match(capability.dependencyGate, /test:native-runtime-backend-dependencies/, `${platform}:${capability.engine} must declare dependency gate`);
    if (capability.commercialSelectable) {
      assert.equal(capability.dependencyStatus, "present", `${platform}:${capability.engine} selectable backend must have present dependencies`);
    }
    if (capability.dependencyStatus !== "present") {
      assert.equal(capability.commercialSelectable, false, `${platform}:${capability.engine} missing dependencies cannot be commercial selectable`);
    }
  }
}

const markdown = fs.readFileSync(markdownPath, "utf8");
assert.match(markdown, /# 原生 JS Runtime 后端依赖探测报告/);
assert.match(markdown, /QuickJS-ng/);
assert.match(markdown, /V8/);
assert.match(markdown, /JavaScriptCore/);
assert.match(markdown, /Apple 系统 framework|系统 framework 链接规则/);
assert.match(markdown, /JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(markdown, /JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR/);
assert.match(markdown, /扫描根目录/);
assert.match(markdown, /native\/jsbradge_runtime\/third_party/);
assert.match(markdown, /sha256/);
assert.doesNotMatch(markdown, /\| V8 \(`v8`\) \| missing \| 否，不是商业可选后端/);
assert.doesNotMatch(markdown, /\| JavaScriptCore \(`javascriptcore`\) \| missing \| 否，不是商业可选后端/);
assert.match(markdown, /V8 缺少.*不是商业可选后端/);
assert.match(markdown, /JavaScriptCore 缺少.*不是商业可选后端/);
assert.doesNotMatch(markdown, /V8 已完成|JavaScriptCore 已完成|完整最终商业级全平台闭合/);

console.log("Native runtime backend dependencies regression passed.");

function assertEvidenceDetail(engineReport, kind, pathPattern) {
  assert.ok(Array.isArray(engineReport.evidenceDetails), "engine report must expose evidenceDetails.");
  const detail = engineReport.evidenceDetails.find(item => item.kind === kind && pathPattern.test(item.path));
  assert.ok(detail, `missing evidence detail for ${kind} ${pathPattern}`);
  assert.equal(typeof detail.sizeBytes, "number", "evidence detail must include sizeBytes.");
  assert.ok(detail.sizeBytes > 0, "evidence detail sizeBytes must be positive.");
  assert.match(detail.sha256, /^[a-f0-9]{64}$/, "evidence detail must include sha256.");
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function writePeFixture(file, machine) {
  const buffer = Buffer.alloc(128);
  buffer.write("MZ", 0, "ascii");
  buffer.writeUInt32LE(0x40, 0x3c);
  buffer.write("PE\0\0", 0x40, "ascii");
  buffer.writeUInt16LE(machine, 0x44);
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
