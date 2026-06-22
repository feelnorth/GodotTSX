#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");
const {
  EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE,
} = require("../tools/commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");

const root = path.resolve(__dirname, "..");
const currentHead = gitHead();
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
const windowsRunner = path.join(root, "tools", "native-v8-target-evidence", "collect-windows-target-evidence.cjs");
const androidRunner = path.join(root, "tools", "native-v8-target-evidence", "collect-android-device-evidence.cjs");
const templateJsonPath = "docs/project/native-v8-target-evidence-template.json";
const templateMarkdownPath = "docs/project/native-v8-target-evidence.md";
const reportJsonPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";
const reportMarkdownPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.md";
const templateCheckReportJsonPath = ".generated-checks/native-v8-target-evidence/template-check/native-v8-target-evidence-report.json";

assert.equal(
  packageJson.scripts["validate:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs --template-check && node tests/native-v8-target-evidence-regression.cjs && node tests/native-v8-target-evidence-collector-regression.cjs && node tests/native-v8-android-x86-target-evidence-regression.cjs && node tests/native-v8-windows-target-evidence-runner-regression.cjs && node tests/native-v8-android-device-evidence-runner-regression.cjs && node tests/native-v8-target-evidence-strict-regression.cjs",
);
assert.ok(fs.existsSync(validator), "native V8 target evidence validator must exist.");
assert.ok(fs.existsSync(path.join(root, templateJsonPath)), "native V8 target evidence JSON template must exist.");
assert.ok(fs.existsSync(path.join(root, templateMarkdownPath)), "native V8 target evidence documentation must exist.");
const mojibakePattern = createVisibleMojibakePattern();
const v8ToolSources = [validator, collector, windowsRunner, androidRunner]
  .map(filePath => fs.readFileSync(filePath, "utf8"))
  .join("\n");
const validatorSource = fs.readFileSync(validator, "utf8");
assert.doesNotMatch(
  validatorSource,
  mojibakePattern,
  "V8 target evidence validator source must not contain UTF-8/GBK mojibake fragments.",
);
assert.match(
  validatorSource,
  /defaultEvidenceDir\s*=\s*path\.join\(root,\s*"\.generated-checks",\s*"native-v8-target-evidence",\s*"input"\)/,
  "default V8 evidence validator must read current input directory.",
);
assert.match(
  validatorSource,
  /process\.env\.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR[\s\S]*defaultEvidenceDir/,
  "explicit evidence directory must take precedence before default input directory.",
);
assert.doesNotMatch(v8ToolSources, mojibakePattern, "V8 target evidence tool source must not contain visible mojibake.");
assert.doesNotMatch(v8ToolSources, /Native V8 target evidence (?:validation|collection) failed/i);
assert.doesNotMatch(v8ToolSources, /Native V8 aggregate target evidence collection (?:failed|passed)/i);
assert.doesNotMatch(v8ToolSources, /must be provided/i);
assert.doesNotMatch(v8ToolSources, /not found:/i);
const templateMarkdown = fs.readFileSync(path.join(root, templateMarkdownPath), "utf8");
assert.match(templateMarkdown, /v8Sdk\.targetArchitecture/);
assert.match(templateMarkdown, /--target-architecture/);
assert.match(templateMarkdown, /--apk/);
assert.match(templateMarkdown, /apkRuntimeEntry/);
assert.match(templateMarkdown, /targetDevice/);
assert.match(templateMarkdown, /x64/);
assert.match(templateMarkdown, /x86_64/);

const template = readJson(templateJsonPath);
assert.equal(template.schemaVersion, 1);
assert.equal(template.templateOnly, true);
assert.deepEqual(template.platformsRequiredForV8Closure, ["windows", "android"]);
assert.ok(template.requiredFields.includes("v8Sdk.includeDir"));
assert.ok(template.requiredFields.includes("v8Sdk.targetArchitecture"));
assert.ok(template.requiredFields.includes("startupDiagnostics.runtimeBackend.engine"));
assert.ok(template.requiredFields.includes("startupDiagnostics.dispatcherBackend"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.dispatcherContract"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.objectStore"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.target"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.result"));
assert.ok(!template.requiredFields.some(field => field.startsWith("papiDispatchSmoke.")));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.apkPath"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.apkSha256"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.apkBytes"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.path"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.sha256"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.artifactSha256"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("apkRuntimeEntry.matchesRuntimeArtifact"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("targetDevice.serial"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("targetDevice.primaryAbi"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("targetDevice.abiList"));
assert.ok(template.conditionalRequiredFields.whenPlatformAndroid.includes("targetDevice.nativeBridge"));

const templateCheckSentinel = {
  schemaVersion: 1,
  generatedBy: "tests/native-v8-target-evidence-regression.cjs",
  sentinel: "template-check-must-not-overwrite-current-report",
};
const currentReportPath = path.join(root, reportJsonPath);
const previousCurrentReport = readOptionalFile(currentReportPath);
writeJson(currentReportPath, templateCheckSentinel);
const templateCheckResult = childProcess.spawnSync(process.execPath, [validator, "--template-check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(templateCheckResult.status, 0, templateCheckResult.stderr || templateCheckResult.stdout);
assert.deepEqual(
  readJson(reportJsonPath),
  templateCheckSentinel,
  "template-check must not overwrite the current V8 target evidence report.",
);
const templateCheckReport = readJson(templateCheckReportJsonPath);
assert.equal(templateCheckReport.templateCheckOnly, true);
assert.equal(templateCheckReport.finalV8TargetEvidenceClosed, false);
restoreOptionalFile(currentReportPath, previousCurrentReport);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-target-evidence-"));
const testReportDir = path.join(tmpRoot, "reports");
const testReportJsonPath = path.join(testReportDir, "native-v8-target-evidence-report.json");
const testReportMarkdownPath = path.join(testReportDir, "native-v8-target-evidence-report.md");
const v8IncludeDir = path.join(tmpRoot, "v8", "include");
const windowsV8LibDir = path.join(tmpRoot, "v8", "win64", "lib");
const androidV8LibDir = path.join(tmpRoot, "v8", "android", "x86_64");
const androidX64V8LibDir = path.join(tmpRoot, "v8", "android", "x64");
fs.mkdirSync(v8IncludeDir, { recursive: true });
fs.mkdirSync(windowsV8LibDir, { recursive: true });
fs.mkdirSync(androidV8LibDir, { recursive: true });
fs.mkdirSync(androidX64V8LibDir, { recursive: true });
fs.writeFileSync(path.join(v8IncludeDir, "v8.h"), "/* v8 header */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "libplatform.h"), "/* libplatform header */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "v8-inspector.h"), "/* v8 inspector header */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsV8LibDir, "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(androidV8LibDir, "libv8_monolith.a"), 0x3e);
writeArElfFixture(path.join(androidX64V8LibDir, "libv8_monolith.a"), 0x3e);

const windowsArtifactPath = path.join(tmpRoot, "jsbradge_runtime.dll");
writePeFixture(windowsArtifactPath, 0x8664);
const windowsArtifactSha256 = sha256File(windowsArtifactPath);
const androidArtifactPath = path.join(tmpRoot, "libjsbradge_runtime.so");
writeElfFixture(androidArtifactPath, 0x3e);
const androidArtifactSha256 = sha256File(androidArtifactPath);
const androidApkPath = path.join(tmpRoot, "JsBradge.apk");
writeZipFixture(androidApkPath, {
  "lib/x86_64/libjsbradge_runtime.so": fs.readFileSync(androidArtifactPath),
});
const androidX64ArtifactPath = path.join(tmpRoot, "libjsbradge_runtime_x86_64.so");
writeElfFixture(androidX64ArtifactPath, 0x3e);
const androidX64ArtifactSha256 = sha256File(androidX64ArtifactPath);
const androidX64ApkPath = path.join(tmpRoot, "JsBradge-x86_64.apk");
writeZipFixture(androidX64ApkPath, {
  "lib/x86_64/libjsbradge_runtime.so": fs.readFileSync(androidX64ArtifactPath),
});
const startupLogPath = path.join(tmpRoot, "jsbradge-v8-startup.log");
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
fs.writeFileSync(startupLogPath, `target launch\n${startupSummaryLine}\n${tsSmokeLine}\n${EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE}\n`, "utf8");

const evidenceDir = path.join(tmpRoot, "valid");
fs.mkdirSync(evidenceDir);
writeJson(path.join(evidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: windowsV8LibDir,
  v8Libs: ["v8.dll.lib"],
  targetArchitecture: "x64",
}));
writeJson(path.join(evidenceDir, "android.json"), v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
  artifactPath: androidArtifactPath,
  artifactSha256: androidArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: androidV8LibDir,
  v8Libs: ["v8_monolith"],
  targetArchitecture: "x86_64",
  apkPath: androidApkPath,
}));
writeJson(path.join(evidenceDir, "android-device-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
  ok: false,
  reason: "no_authorized_android_device",
  adbDeviceState: {
    status: "no-devices",
  },
});

const validResult = runValidator([evidenceDir]);
assert.equal(validResult.status, 0, validResult.stderr || validResult.stdout);
const report = readJsonFrom(testReportJsonPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-v8-target-evidence/validate-evidence.cjs");
assert.equal(report.finalV8TargetEvidenceClosed, true);
assert.ok(
  !report.evidenceInputs.some(input => /android-device-diagnostics\.json$/.test(input)),
  "validator must ignore Android diagnostic JSON files in evidence input directories.",
);
assert.equal(report.platforms.windows.closed, true);
assert.equal(report.platforms.android.closed, true);
assert.equal(report.platforms.windows.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(report.platforms.windows.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.windows.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(report.platforms.windows.typedBindingSmoke.objectStore, "ok");
assert.equal(report.platforms.windows.typedBindingSmoke.target, "BasketballController");
assert.equal(report.platforms.windows.typedBindingSmoke.result, "ok");
assert.equal(report.platforms.windows.v8Sdk.targetArchitecture, "x64");
assert.equal(report.platforms.windows.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.equal(report.platforms.windows.sourceAudit.artifactSha256, windowsArtifactSha256);
assert.equal(report.platforms.windows.sourceAudit.startupLogSha256, sha256File(startupLogPath));
assert.equal(report.platforms.windows.sourceAudit.sourceCommit, currentHead);
assert.equal(report.platforms.android.tsDispatchSmoke.ok, true);
assert.equal(report.platforms.android.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.android.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(report.platforms.android.v8Sdk.targetArchitecture, "x86_64");
assert.equal(report.platforms.android.apkRuntimeEntry.apkPath, androidApkPath);
assert.equal(report.platforms.android.apkRuntimeEntry.apkSha256, sha256File(androidApkPath));
assert.equal(report.platforms.android.apkRuntimeEntry.apkBytes, fs.statSync(androidApkPath).size);
assert.equal(report.platforms.android.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");
assert.equal(report.platforms.android.apkRuntimeEntry.sha256, androidArtifactSha256);
assert.equal(report.platforms.android.apkRuntimeEntry.artifactSha256, androidArtifactSha256);
assert.equal(report.platforms.android.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.equal(report.platforms.android.targetDevice.serial, "fixture-device");
assert.equal(report.platforms.android.targetDevice.primaryAbi, "x86_64");
assert.equal(report.platforms.android.targetDevice.abiList, "x86_64,x86,armeabi-v7a,armeabi");
assert.equal(report.platforms.android.targetDevice.nativeBridge, "");

const emulatorEvidenceDir = path.join(tmpRoot, "emulator-valid");
fs.mkdirSync(emulatorEvidenceDir);
writeJson(path.join(emulatorEvidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: windowsV8LibDir,
  v8Libs: ["v8.dll.lib"],
  targetArchitecture: "x64",
}));
const emulatorAndroidEvidence = v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
  artifactPath: androidX64ArtifactPath,
  artifactSha256: androidX64ArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: androidX64V8LibDir,
  v8Libs: ["v8_monolith"],
  targetArchitecture: "x86_64",
  apkPath: androidX64ApkPath,
});
emulatorAndroidEvidence.targetDevice.nativeBridge = "libnb.so";
writeJson(path.join(emulatorEvidenceDir, "android.json"), emulatorAndroidEvidence);
const emulatorResult = runValidator([emulatorEvidenceDir]);
assert.equal(emulatorResult.status, 0, emulatorResult.stderr || emulatorResult.stdout);
const emulatorReport = readJsonFrom(testReportJsonPath);
assert.equal(emulatorReport.finalV8TargetEvidenceClosed, true);
assert.equal(emulatorReport.platforms.android.targetDevice.primaryAbi, "x86_64");
assert.equal(emulatorReport.platforms.android.targetDevice.abiList, "x86_64,x86,armeabi-v7a,armeabi");
assert.equal(emulatorReport.platforms.android.targetDevice.nativeBridge, "libnb.so");
assert.equal(emulatorReport.platforms.android.v8Sdk.targetArchitecture, "x86_64");
assert.equal(emulatorReport.platforms.android.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");

const partialFailureEvidenceDir = path.join(tmpRoot, "partial-failure");
fs.mkdirSync(partialFailureEvidenceDir);
writeJson(path.join(partialFailureEvidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: windowsV8LibDir,
  v8Libs: ["v8.dll.lib"],
  targetArchitecture: "x64",
}));
const staleAndroidEvidence = v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
  artifactPath: androidArtifactPath,
  artifactSha256: androidArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: androidV8LibDir,
  v8Libs: ["v8_monolith"],
  targetArchitecture: "x86_64",
  apkPath: androidApkPath,
});
staleAndroidEvidence.apkRuntimeEntry.apkSha256 = "0".repeat(64);
writeJson(path.join(partialFailureEvidenceDir, "android.json"), staleAndroidEvidence);
const partialFailureResult = runValidator([partialFailureEvidenceDir]);
assert.notEqual(partialFailureResult.status, 0, "validator must fail aggregate V8 closure when Android evidence is stale.");
const partialFailureReport = readJsonFrom(testReportJsonPath);
assert.equal(partialFailureReport.finalV8TargetEvidenceClosed, false);
assert.equal(partialFailureReport.platforms.windows.closed, true, "valid Windows V8 evidence must remain closed when Android evidence fails.");
assert.equal(partialFailureReport.platforms.android.closed, false);
assert.match(partialFailureReport.platforms.android.reason, /apkRuntimeEntry\.apkSha256/);

const puertsBackendRoot = path.join(tmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsIncludeDir = path.join(puertsBackendRoot, "Inc");
const puertsWindowsLibDir = path.join(puertsBackendRoot, "Lib", "Win64");
const puertsAndroidLibDir = path.join(puertsBackendRoot, "Lib", "Android", "x64");
fs.mkdirSync(path.join(puertsIncludeDir, "libplatform"), { recursive: true });
fs.mkdirSync(puertsWindowsLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidLibDir, { recursive: true });
fs.writeFileSync(path.join(puertsIncludeDir, "v8.h"), "/* puerts v8 header */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "v8-inspector.h"), "/* puerts v8 inspector */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "libplatform", "libplatform.h"), "/* puerts libplatform */\n", "utf8");
writeCoffArchiveFixture(path.join(puertsWindowsLibDir, "wee8.lib"), 0x8664);
writeArElfFixture(path.join(puertsAndroidLibDir, "libwee8.a"), 0x3e);
const puertsEvidenceDir = path.join(tmpRoot, "puerts-valid");
fs.mkdirSync(puertsEvidenceDir);
writeJson(path.join(puertsEvidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: `python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir: puertsIncludeDir,
  v8LibDir: puertsWindowsLibDir,
  v8Libs: ["wee8"],
  targetArchitecture: "x64",
  v8Provider: "puerts-backend-v8",
}));
writeJson(path.join(puertsEvidenceDir, "android.json"), v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: `python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  artifactPath: androidArtifactPath,
  artifactSha256: androidArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir: puertsIncludeDir,
  v8LibDir: puertsAndroidLibDir,
  v8Libs: ["wee8"],
  targetArchitecture: "x86_64",
  v8Provider: "puerts-backend-v8",
  apkPath: androidApkPath,
}));
const puertsResult = runValidator([puertsEvidenceDir]);
assert.equal(puertsResult.status, 0, puertsResult.stderr || puertsResult.stdout);
const puertsReport = readJsonFrom(testReportJsonPath);
assert.equal(puertsReport.finalV8TargetEvidenceClosed, true);
assert.equal(puertsReport.platforms.windows.v8Sdk.provider, "puerts-backend-v8");
assert.equal(puertsReport.platforms.windows.v8Sdk.version, "13.6.233.17");
assert.equal(puertsReport.platforms.windows.v8Sdk.temporaryThirdPartyBackend, true);
assert.match(puertsReport.platforms.windows.v8Sdk.sourceUrl, /github\.com\/puerts\/backend-v8/);
assert.deepEqual(puertsReport.platforms.windows.v8Sdk.libs, ["wee8"]);
assert.equal(puertsReport.platforms.android.v8Sdk.provider, "puerts-backend-v8");
assert.equal(puertsReport.platforms.android.v8Sdk.temporaryThirdPartyBackend, true);
assert.deepEqual(puertsReport.platforms.android.v8Sdk.libs, ["wee8"]);
const markdown = fs.readFileSync(testReportMarkdownPath, "utf8");
assert.doesNotMatch(markdown, mojibakePattern, "V8 target evidence report must keep readable text.");
assert.match(markdown, /V8/);
assert.match(markdown, /Windows/);
assert.match(markdown, /Android/);
assert.match(markdown, /runtimeBackend=v8/);
assert.match(markdown, /targetArchitecture=x64/);
assert.match(markdown, /targetArchitecture=x86_64/);
assert.doesNotMatch(markdown, /templateOnly.*quickjs-ng/);

assertRejected("Puerts wee8 evidence must declare temporary third-party provider", v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: `python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir: puertsIncludeDir,
  v8LibDir: puertsWindowsLibDir,
  v8Libs: ["wee8"],
  targetArchitecture: "x64",
}));
assertRejected("template evidence cannot close V8 validation", { ...v8Evidence({ platform: "windows", artifactKind: "gdextension-dynamic-library", buildCommand: "x", artifactPath: windowsArtifactPath, artifactSha256: windowsArtifactSha256, startupLogPath, startupSummaryLine, v8IncludeDir, v8LibDir: windowsV8LibDir, v8Libs: ["v8.dll.lib"], targetArchitecture: "x64" }), templateOnly: true });
assertRejected("V8 startup must use v8 engine", mutateValid({ startupDiagnostics: { launchMode: "target-launch", runtimeBackend: { engine: "quickjs-ng", runtimeKind: "embedded-js" } } }));
assertRejected("V8 SDK include dir must exist", mutateValid({ v8Sdk: { includeDir: path.join(tmpRoot, "missing"), libDir: windowsV8LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } }));
assertRejected("V8 SDK headers are required", (() => {
  const badInclude = path.join(tmpRoot, "bad-include");
  fs.mkdirSync(badInclude);
  return mutateValid({ v8Sdk: { includeDir: badInclude, libDir: windowsV8LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Windows V8 evidence must reject x86 SDK libraries", (() => {
  const x86LibDir = path.join(tmpRoot, "v8", "win32", "libs");
  fs.mkdirSync(x86LibDir, { recursive: true });
  writeCoffArchiveFixture(path.join(x86LibDir, "v8.dll.lib"), 0x14c);
  return mutateValid({ v8Sdk: { includeDir: v8IncludeDir, libDir: x86LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Windows V8 evidence must reject non x64 SDK libraries", (() => {
  const invalidWindowsLibDir = path.join(tmpRoot, "v8-invalid", "win64", "lib");
  fs.mkdirSync(invalidWindowsLibDir, { recursive: true });
  fs.writeFileSync(path.join(invalidWindowsLibDir, "v8.dll.lib"), "not-a-coff-archive\n", "utf8");
  return mutateValid({ v8Sdk: { includeDir: v8IncludeDir, libDir: invalidWindowsLibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Android V8 evidence must reject non arm64 SDK libraries", (() => {
  const androidX86LibDir = path.join(tmpRoot, "v8", "android", "x86");
  fs.mkdirSync(androidX86LibDir, { recursive: true });
  fs.writeFileSync(path.join(androidX86LibDir, "libv8_monolith.a"), "fixture android x86 v8 lib\n", "utf8");
  return {
    ...v8Evidence({
      platform: "android",
      artifactKind: "gdextension-shared-object",
      buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
      artifactPath: androidArtifactPath,
      artifactSha256: androidArtifactSha256,
      startupLogPath,
      startupSummaryLine,
      v8IncludeDir,
      v8LibDir: androidX86LibDir,
      v8Libs: ["v8_monolith"],
      targetArchitecture: "x86_64",
      apkPath: androidApkPath,
    }),
  };
})());
assertRejected("Windows V8 evidence must reject x86 artifact", (() => {
  const x86ArtifactPath = path.join(tmpRoot, "jsbradge_runtime_x86.dll");
  writePeFixture(x86ArtifactPath, 0x14c);
  return mutateValid({ artifact: { path: x86ArtifactPath, sha256: sha256File(x86ArtifactPath) } });
})());
assertRejected("Android V8 evidence must reject non arm64 artifact", (() => {
  const androidX86ArtifactPath = path.join(tmpRoot, "libjsbradge_runtime_x86.so");
  writeElfFixture(androidX86ArtifactPath, 0x03);
  return v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidX86ArtifactPath,
    artifactSha256: sha256File(androidX86ArtifactPath),
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
})());
assertRejected("Android V8 SDK must reject non arm64 library archive", (() => {
  const invalidAndroidV8LibDir = path.join(tmpRoot, "android-invalid-sdk", "android", "x86_64");
  fs.mkdirSync(invalidAndroidV8LibDir, { recursive: true });
  fs.writeFileSync(path.join(invalidAndroidV8LibDir, "libv8_monolith.a"), "not-an-arm64-ar-archive\n", "utf8");
  return v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: invalidAndroidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
})());
assertRejected("Android V8 evidence must include APK runtime entry", (() => {
  const candidate = v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
  delete candidate.apkRuntimeEntry;
  return candidate;
})());
assertRejected("Android V8 evidence must include target device audit", (() => {
  const candidate = v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
  delete candidate.targetDevice;
  return candidate;
})());
assertRejected("Android V8 evidence must reject target devices without x86_64 runtime ABI", (() => {
  const candidate = v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
  candidate.targetDevice.primaryAbi = "arm64-v8a";
  candidate.targetDevice.abiList = "arm64-v8a,armeabi-v7a,armeabi";
  candidate.targetDevice.nativeBridge = "libnb.so";
  return candidate;
})());
assertRejected("Android V8 evidence must reject APK runtime entry mismatch", (() => {
  const mismatchedApkPath = path.join(tmpRoot, "mismatched-JsBradge.apk");
  writeZipFixture(mismatchedApkPath, {
    "lib/x86_64/libjsbradge_runtime.so": Buffer.from("different runtime\n"),
  });
  return v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: mismatchedApkPath,
  });
})());
assertRejected("Android V8 evidence must reject APK hash mismatch", (() => {
  const candidate = v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "x86_64",
    apkPath: androidApkPath,
  });
  candidate.apkRuntimeEntry.apkSha256 = "0".repeat(64);
  return candidate;
})());
assertRejected("V8 artifact hash is required", mutateValid({ artifact: { path: windowsArtifactPath, sha256: "" } }));
assertRejected("V8 TS dispatch smoke is required", mutateValid({ tsDispatchSmoke: { ok: false, event: "", observedTsHandler: "" } }));
assertRejected("V8 TS dispatch smoke must be basketball handler", mutateValid({ tsDispatchSmoke: { ok: true, event: "ui-click", observedTsHandler: "OtherController.onClick" } }));
assertRejected("V8 target evidence must reject legacy native-cpp dispatcher", mutateValid({ startupDiagnostics: { launchMode: "target-launch", runtimeBackend: { engine: "v8", runtimeKind: "embedded-js" }, dispatcherBackend: "native-cpp" } }));
assertRejected("V8 target evidence must reject gd-reference dispatcher", mutateValid({ startupDiagnostics: { launchMode: "target-launch", runtimeBackend: { engine: "v8", runtimeKind: "embedded-js" }, dispatcherBackend: "gd-reference" } }));
assertRejected("V8 typed binding smoke is required", (() => {
  const candidate = mutateValid({});
  delete candidate.typedBindingSmoke;
  return candidate;
})());
assertRejected("V8 typed binding smoke must use native typed contract", mutateValid({
  typedBindingSmoke: {
    ok: true,
    dispatcherContract: "gd-reference",
    objectStore: "ok",
    target: "BasketballController",
    result: "ok",
  },
}));
assertRejected("V8 startup log must include summary line", mutateValid({ logEvidence: { startupLogPath, summaryLine: "[jsbradge-startup-summary] runtimeBackend=v8 missing" } }));
assertRejected("V8 startup log must include basketball TS smoke", (() => {
  const missingSmokeLogPath = path.join(tmpRoot, "jsbradge-v8-missing-smoke.log");
  fs.writeFileSync(missingSmokeLogPath, `${startupSummaryLine}\n`, "utf8");
  return mutateValid({ logEvidence: { startupLogPath: missingSmokeLogPath, summaryLine: startupSummaryLine } });
})());
assertRejected("V8 startup log must include typed binding smoke", (() => {
  const missingTypedLogPath = path.join(tmpRoot, "jsbradge-v8-missing-typed-smoke.log");
  fs.writeFileSync(missingTypedLogPath, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");
  return mutateValid({ logEvidence: { startupLogPath: missingTypedLogPath, summaryLine: startupSummaryLine } });
})());
assertRejected("V8 source audit is required", (() => {
  const candidate = mutateValid({});
  delete candidate.sourceAudit;
  return candidate;
})());
assertRejected("V8 source audit startup log hash must match", mutateValid({
  sourceAudit: sourceAudit({
    collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
    artifactPath: windowsArtifactPath,
    startupLogPath,
    startupLogSha256: "0".repeat(64),
  }),
}));
assertRejected("V8 source audit collector command must match expected collector path", mutateValid({
  sourceAudit: {
    ...sourceAudit({
      collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
      artifactPath: windowsArtifactPath,
      startupLogPath,
    }),
    collectorCommand: "node tools/fake-native-v8-target-evidence/collect-evidence.cjs",
  },
}));

const templateResult = runValidator(["--template-check"]);
assert.equal(templateResult.status, 0, templateResult.stderr || templateResult.stdout);
const templateReport = readJsonFrom(testReportJsonPath);
assert.equal(templateReport.finalV8TargetEvidenceClosed, false);
assert.equal(templateReport.platforms.windows.closed, false);
assert.equal(templateReport.platforms.android.closed, false);

console.log("native V8 target evidence regression passed.");

function v8Evidence(options) {
  const androidEntry = androidApkRuntimeEntryFor(options.targetArchitecture);
  const androidDevice = androidTargetDeviceFor(options.targetArchitecture);
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    buildCommand: options.buildCommand,
    v8Sdk: {
      includeDir: options.v8IncludeDir,
      libDir: options.v8LibDir,
      libs: options.v8Libs,
      targetArchitecture: options.targetArchitecture,
      ...(options.v8Provider === "puerts-backend-v8" ? {
        provider: "puerts-backend-v8",
        version: "13.6.233.17",
        packageName: "v8_13.6.233.17",
        sourceUrl: "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz",
        temporaryThirdPartyBackend: true,
      } : {}),
    },
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    ...(options.platform === "android" && options.apkPath ? {
      apkRuntimeEntry: {
        apkPath: options.apkPath,
        apkSha256: sha256File(options.apkPath),
        apkBytes: fs.statSync(options.apkPath).size,
        path: androidEntry,
        sha256: sha256File(options.artifactPath),
        artifactSha256: options.artifactSha256,
        matchesRuntimeArtifact: true,
      },
      targetDevice: {
        serial: "fixture-device",
        primaryAbi: androidDevice.primaryAbi,
        abiList: androidDevice.abiList,
        nativeBridge: "",
      },
    } : {}),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-typed-binding",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    typedBindingSmoke: {
      ok: true,
      dispatcherContract: "native-typed-binding",
      objectStore: "ok",
      target: "BasketballController",
      result: "ok",
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    sourceAudit: sourceAudit({
      collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
      artifactPath: options.artifactPath,
      startupLogPath: options.startupLogPath,
    }),
  };
}

function androidApkRuntimeEntryFor(targetArchitecture) {
  return targetArchitecture === "x86_64"
    ? "lib/x86_64/libjsbradge_runtime.so"
    : "lib/x86_64/libjsbradge_runtime.so";
}

function androidTargetDeviceFor(targetArchitecture) {
  if (targetArchitecture === "x86_64") {
    return {
      primaryAbi: "x86_64",
      abiList: "x86_64,x86,armeabi-v7a,armeabi",
    };
  }
  return {
    primaryAbi: "x86_64",
    abiList: "x86_64,armeabi-v7a,armeabi",
  };
}

function sourceAudit(options) {
  return {
    schemaVersion: 1,
    collectedBy: options.collector,
    collectedAt: "2026-06-09T00:00:00.000Z",
    collectorCommand: `node ${options.collector}`,
    artifactSha256: sha256File(options.artifactPath),
    startupLogSha256: options.startupLogSha256 || sha256File(options.startupLogPath),
    startupLogBytes: fs.statSync(options.startupLogPath).size,
    sourceCommit: options.sourceCommit || currentHead,
  };
}

function mutateValid(patch) {
  return {
    ...v8Evidence({
      platform: "windows",
      artifactKind: "gdextension-dynamic-library",
      buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
      artifactPath: windowsArtifactPath,
      artifactSha256: windowsArtifactSha256,
      startupLogPath,
      startupSummaryLine,
      v8IncludeDir,
      v8LibDir: windowsV8LibDir,
      v8Libs: ["v8.dll.lib"],
      targetArchitecture: "x64",
    }),
    ...patch,
  };
}

function assertRejected(label, candidate) {
  const invalidPath = path.join(tmpRoot, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
  writeJson(invalidPath, candidate);
  const result = runValidator([invalidPath]);
  assert.notEqual(result.status, 0, label);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.doesNotMatch(output, mojibakePattern, label);
  assert.doesNotMatch(output, /Native V8 target evidence validation failed/i, label);
  assert.match(output, /V8|android|windows|evidence|target/i, label);
}

function runValidator(args) {
  return childProcess.spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readOptionalFile(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
}

function restoreOptionalFile(filePath, content) {
  if (content === null) {
    fs.rmSync(filePath, { force: true });
    return;
  }
  fs.writeFileSync(filePath, content, "utf8");
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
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

function writeZipFixture(file, entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name, "utf8");
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  fs.writeFileSync(file, Buffer.concat([...localParts, centralDirectory, end]));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
