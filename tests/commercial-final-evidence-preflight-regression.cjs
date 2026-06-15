#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const checklist = JSON.parse(fs.readFileSync(path.join(root, "docs/project/commercial-final-evidence-package-checklist.json"), "utf8"));
const preflight = path.join(root, "tools", "commercial-final-acceptance-report", "preflight-final-evidence-package.cjs");
const currentHead = gitHead();
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-preflight-"));
const reportDir = path.join(tmpRoot, "report");
const dependencyRoot = path.join(tmpRoot, "dependency-root");
const reportJsonPath = path.join(reportDir, "final-evidence-preflight.json");
const reportMarkdownPath = path.join(reportDir, "final-evidence-preflight.md");
fs.mkdirSync(dependencyRoot, { recursive: true });

assert.equal(
  packageJson.scripts["preflight:commercial-final-evidence-package"],
  "node tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
);
assert.ok(fs.existsSync(preflight), "final evidence preflight tool must exist.");

const result = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: dependencyRoot,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: reportDir,
  },
});

assert.notEqual(result.status, 0, "preflight must fail when required evidence inputs are not configured.");
const output = `${result.stdout}\n${result.stderr}`;
const mojibakePattern = createMojibakePattern();
assert.doesNotMatch(output, mojibakePattern, "preflight console output must be readable Chinese without mojibake.");
assert.match(output, /最终商业证据预检未通过/);
assert.match(output, /native-runtime-backend-dependencies=inputs-configured/);
assert.doesNotMatch(output, /缺少或路径不可用：JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR/);
assert.match(output, /JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(output, /JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR/);
assert.match(output, /JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR/);
assert.match(output, /current-baseline-manual-recheck=closed/);
assert.match(output, /native-runtime-backend-implementation=closed/);
assert.match(output, /npm run validate:native-runtime-backend-implementation-closed/);
assert.match(output, /web-wasm-papi-runtime-evidence=missing-inputs/);
assert.match(output, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE/);
assert.match(output, /npm run test:douyin-renderer-runtime-evidence-final/);
assert.match(output, /npm run collect:native-v8-target-evidence/);
assert.match(output, /npm run collect:native-v8-windows-target-evidence/);
assert.match(output, /npm run collect:native-v8-android-device-evidence/);
assert.match(output, /npm run collect:native-target-platform-evidence/);
assert.match(output, /npm run collect:native-target-ios-evidence/);
assert.match(output, /npm run collect:native-target-macos-evidence/);
assert.match(output, /npm run collect:native-jsc-target-evidence/);
assert.match(output, /npm run collect:native-jsc-ios-target-evidence/);
assert.match(output, /npm run collect:native-jsc-macos-target-evidence/);
assert.match(output, /runtimeBackend=javascriptcore/);
assert.match(output, /PAPI dispatch smoke/);
assert.match(output, /papi\.node\.get/);
assert.match(output, /BasketballController/);
assert.match(output, /Windows x64/);
assert.match(output, /Android arm64-v8a/);
assert.match(output, /targetArchitecture=x64/);
assert.match(output, /targetArchitecture=arm64-v8a/);
assert.match(output, /targetArchitecture=arm64/);
assert.match(output, /targetArchitecture=universal/);
assert.match(output, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(output, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(output, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(output, /npm run validate:commercial-final-evidence-package/);
assert.match(output, /下一步执行计划/);
assert.match(output, /final-evidence-next-actions\.ps1/);
assert.doesNotMatch(output, /最终商业证据预检已通过/);

assert.ok(fs.existsSync(reportJsonPath), "preflight JSON report must be generated.");
assert.ok(fs.existsSync(reportMarkdownPath), "preflight Markdown report must be generated.");
const report = JSON.parse(fs.readFileSync(reportJsonPath, "utf8"));
const markdown = fs.readFileSync(reportMarkdownPath, "utf8");
const reportText = `${JSON.stringify(report)}\n${markdown}`;
assert.doesNotMatch(reportText, mojibakePattern, "preflight reports must be readable Chinese without mojibake.");
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs");
assert.equal(report.ok, false);
assert.ok(report.nextActionPlan.files.powershell.endsWith("final-evidence-next-actions.ps1"));
assert.ok(report.nextActionPlan.files.markdown.endsWith("final-evidence-next-actions.md"));
assert.deepEqual(
  report.groups.map(group => group.id),
  checklist.requiredEvidenceGroups.map(group => group.id),
  "preflight group order must match final evidence package checklist order.",
);
for (const group of report.groups) {
  const checklistGroup = checklist.requiredEvidenceGroups.find(item => item.id === group.id);
  assert.ok(checklistGroup, `preflight group must exist in checklist: ${group.id}`);
  assert.deepEqual(
    group.commands,
    checklistGroup.requiredCommands,
    `preflight commands must come from final evidence checklist for ${group.id}.`,
  );
  assert.equal(
    group.acceptanceCriterion,
    checklistGroup.acceptanceCriterion,
    `preflight acceptance criterion must come from final evidence checklist for ${group.id}.`,
  );
}
assert.ok(report.groups.some(group => group.id === "current-baseline-manual-recheck" && group.status === "closed"));
assert.ok(report.groups.some(group =>
  group.id === "native-runtime-backend-implementation" &&
  group.status === "closed" &&
  group.commands.includes("npm run validate:native-runtime-backend-implementation-closed")
));
assert.ok(report.groups.some(group =>
  group.id === "web-wasm-papi-runtime-evidence" &&
  group.status === "missing-inputs" &&
  group.missingInputs.some(input => input.name === "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE") &&
  group.commands.includes("npm run test:douyin-renderer-runtime-evidence-final")
));
assert.ok(report.groups.some(group =>
  group.id === "native-runtime-backend-dependencies" &&
  group.status === "inputs-configured" &&
  group.inputs.length === 0 &&
  group.optionalInputs.some(input => input.name === "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS" && input.required === false) &&
  group.optionalInputs.some(input => input.name === "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR" && input.required === false) &&
  !group.missingInputs.some(input => input.name === "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR")
));
assert.ok(!report.groups.some(group => group.status === "ready"), "preflight must not use ready because it does not prove evidence closure.");
assert.ok(report.groups.some(group =>
  group.id === "native-v8-target-evidence" &&
  group.status === "missing-inputs" &&
  group.missingInputs.some(input => input.name === "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR")
));
assert.match(markdown, /# 最终商业证据预检报告/);
assert.match(markdown, /预检通过：否/);
assert.match(markdown, /inputs-configured/);
assert.match(markdown, /只表示必填输入路径已配置/);
assert.match(markdown, /不表示证据内容已经闭合/);
assert.match(markdown, /native-runtime-backend-implementation/);
assert.match(markdown, /npm run validate:native-runtime-backend-implementation-closed/);
assert.match(markdown, /web-wasm-papi-runtime-evidence/);
assert.match(markdown, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE/);
assert.match(markdown, /npm run test:douyin-renderer-runtime-evidence-final/);
assert.match(markdown, /native-v8-target-evidence/);
assert.match(markdown, /JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(markdown, /PAPI dispatch smoke/);
assert.match(markdown, /papi\.node\.get/);
assert.match(markdown, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(markdown, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(markdown, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(markdown, /npm run validate:commercial-final-evidence-package/);
assert.match(markdown, /下一步执行计划/);
assert.match(markdown, /final-evidence-next-actions\.ps1/);

const suggestedReportDir = path.join(tmpRoot, "suggested-report");
const suggestedDependencyRoot = path.join(tmpRoot, "suggested-dependency-root");
const suggestedDouyinRuntimeEvidenceFile = path.join(tmpRoot, "suggested-manual", "douyin-renderer-runtime-evidence.json");
const suggestedV8TargetEvidenceDir = path.join(tmpRoot, "suggested-v8-target-evidence");
const fakeAdbScript = path.join(tmpRoot, "fake-adb.cjs");
const fakeAdbCommand = path.join(tmpRoot, "fake-adb.cmd");
fs.mkdirSync(suggestedReportDir, { recursive: true });
fs.mkdirSync(suggestedDependencyRoot, { recursive: true });
fs.mkdirSync(suggestedV8TargetEvidenceDir, { recursive: true });
fs.mkdirSync(path.join(suggestedV8TargetEvidenceDir, "_intake"), { recursive: true });
fs.writeFileSync(fakeAdbScript, `
if (process.argv[2] === "devices") {
  console.log("List of devices attached\\nemulator-5554\\tdevice\\n");
  process.exit(0);
}
console.error("unsupported fake adb command", process.argv.slice(2).join(" "));
process.exit(1);
`, "utf8");
fs.writeFileSync(fakeAdbCommand, `@echo off\r\n"${process.execPath}" "${fakeAdbScript}" %*\r\n`, "utf8");
fs.writeFileSync(path.join(suggestedV8TargetEvidenceDir, "windows.json"), "{\"templateOnly\":false}\n", "utf8");
fs.writeFileSync(path.join(suggestedV8TargetEvidenceDir, "_intake", "evidence-intake-manifest.json"), `${JSON.stringify({
  schemaVersion: 1,
  templateOnly: true,
  evidenceGroupId: "native-v8-target-evidence",
  inputEnv: "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  expectedEvidenceFiles: ["windows.json", "android.json"],
  strictClosureCommand: "npm run validate:native-v8-target-evidence-closed",
  requiredSignals: ["runtimeBackend=v8", "BasketballController.onPointerPressed"],
}, null, 2)}\n`, "utf8");
fs.writeFileSync(path.join(suggestedReportDir, "final-evidence-bootstrap.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
  suggestedEnvironment: {
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: suggestedDouyinRuntimeEvidenceFile,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: suggestedDependencyRoot,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: suggestedV8TargetEvidenceDir,
  },
  dependencyScan: {
    finalCommercialDependencyClosed: false,
    engines: {
      v8: {
        dependencyStatus: "missing",
        commercialDependencyReady: false,
        requiredTargets: {
          windowsX64: {
            dependencyStatus: "missing",
            libraries: [],
            rejectedLibraries: [
              {
                library: "fixture/win32/libs/v8.dll.lib",
                architecture: "x86",
                machine: "0x14c",
                reason: "requires-windows-x64-coff-or-pe",
              },
            ],
          },
          androidArm64: {
            dependencyStatus: "present",
            libraries: ["fixture/android/arm64-v8a/v8/libv8_monolith.a"],
            rejectedLibraries: [],
          },
        },
      },
      javascriptcore: {
        dependencyStatus: "missing",
        commercialDependencyReady: false,
      },
    },
  },
  targetEvidence: {
    v8: {
      windowsRuntimeArtifact: { path: "fixture/windows/jsbradge_runtime.dll", exists: false, sizeBytes: 0 },
      androidRuntimeArtifact: { path: "fixture/android/libjsbradge_runtime.so", exists: true, sizeBytes: 1234 },
      androidApk: { path: "fixture/android/JsBradge.apk", exists: true, sizeBytes: 5678 },
      authorizedAndroidDevices: ["emulator-5554"],
      adbDeviceState: {
        adbAvailable: true,
        command: "adb",
        status: "authorized",
        authorizedDevices: ["emulator-5554"],
        unauthorizedDevices: [],
        offlineDevices: [],
        otherDevices: [],
        rawOutput: "List of devices attached\nemulator-5554\tdevice\n",
        error: "",
        recommendation: "已发现授权 Android 设备；可运行 collect:native-v8-android-device-evidence 采集 V8 Android target evidence。",
      },
      androidDeviceDiagnostics: {
        diagnosticKind: "android-v8-device-abi",
        ok: false,
        reason: "android_v8_target_requires_real_arm64_device",
        serial: "emulator-5554",
        requiredPrimaryAbi: "arm64-v8a",
        deviceAbi: {
          primaryAbi: "x86_64",
          abiList: "x86_64,arm64-v8a,x86,armeabi-v7a,armeabi",
          nativeBridge: "libnb.so",
        },
        nextCommand: "npm run collect:native-v8-android-device-evidence",
        nextAction: "请使用真实 arm64-v8a Android 设备或主 ABI 为 arm64-v8a 的目标环境重新采集；x86_64 native bridge 不能替代真实 Android V8 商业目标证据。",
      },
    },
  },
  missingExternalEvidence: [
    "V8 Windows x64 SDK：需要 v8.h、libplatform.h 和 Windows x64 COFF/PE 可链接库。",
    "JavaScriptCore 依赖：需要 Apple 系统 framework 链接规则，或显式 JavaScriptCore.framework、JavaScriptCore.h、JSContextRef.h 和 x64+arm64 Mach-O framework binary。",
    "V8 Android target evidence：需要 Android V8 APK、runtime artifact、授权设备、dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke 日志。",
  ],
}, null, 2)}\n`, "utf8");

const suggestedResult = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    ADB_BIN: fakeAdbCommand,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: suggestedReportDir,
  },
});

assert.notEqual(suggestedResult.status, 0, "preflight must still fail when inputs are missing even if doctor has suggestions.");
const suggestedOutput = `${suggestedResult.stdout}\n${suggestedResult.stderr}`;
assert.doesNotMatch(suggestedOutput, mojibakePattern, "preflight suggestion output must be readable Chinese without mojibake.");
assert.match(suggestedOutput, /建议值/);
assert.match(suggestedOutput, /doctor:commercial-final-evidence/);
assert.doesNotMatch(suggestedOutput, /缺少或路径不可用：JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
const suggestedReport = JSON.parse(fs.readFileSync(path.join(suggestedReportDir, "final-evidence-preflight.json"), "utf8"));
const suggestedMarkdown = fs.readFileSync(path.join(suggestedReportDir, "final-evidence-preflight.md"), "utf8");
const dependencyOptionalInput = suggestedReport.groups
  .find(group => group.id === "native-runtime-backend-dependencies")
  .optionalInputs
  .find(input => input.name === "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS");
assert.equal(dependencyOptionalInput.suggestedValue, suggestedDependencyRoot);
assert.equal(dependencyOptionalInput.suggestionSource, "doctor:commercial-final-evidence");
assert.equal(dependencyOptionalInput.suggestedValueExists, true);
assert.equal(dependencyOptionalInput.suggestedDoctor.kind, "dependency-scan");
assert.equal(dependencyOptionalInput.suggestedDoctor.finalCommercialDependencyClosed, false);
assert.equal(dependencyOptionalInput.suggestedDoctor.v8WindowsX64.dependencyStatus, "missing");
assert.equal(dependencyOptionalInput.suggestedDoctor.v8AndroidArm64.dependencyStatus, "present");
assert.equal(dependencyOptionalInput.suggestedDoctor.javascriptcore.dependencyStatus, "missing");
assert.equal(dependencyOptionalInput.suggestedDoctor.rejectedWindowsLibraries[0].architecture, "x86");
assert.match(dependencyOptionalInput.suggestedDoctor.missingExternalEvidence.join("\n"), /V8 Windows x64/);
assert.match(dependencyOptionalInput.suggestedDoctor.missingExternalEvidence.join("\n"), /JavaScriptCore 依赖/);
const missingDouyinInput = suggestedReport.groups
  .find(group => group.id === "web-wasm-papi-runtime-evidence")
  .missingInputs
  .find(input => input.name === "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE");
assert.equal(missingDouyinInput.suggestedValue, suggestedDouyinRuntimeEvidenceFile);
assert.equal(missingDouyinInput.suggestionSource, "doctor:commercial-final-evidence");
assert.equal(missingDouyinInput.suggestedValueExists, false);
assert.equal(missingDouyinInput.suggestedDoctor.kind, "douyin-runtime-evidence");
assert.equal(missingDouyinInput.suggestedDoctor.requiredFinalLog, "papi-smoke-passed");
assert.equal(missingDouyinInput.suggestedDoctor.evidenceFile.path, suggestedDouyinRuntimeEvidenceFile.replace(/\\/g, "/"));
assert.equal(missingDouyinInput.suggestedDoctor.evidenceFile.exists, false);
assert.equal(missingDouyinInput.suggestedDoctor.consoleLog.path, path.join(path.dirname(suggestedDouyinRuntimeEvidenceFile), "douyin-console.txt").replace(/\\/g, "/"));
assert.equal(missingDouyinInput.suggestedDoctor.consoleLog.exists, false);
assert.match(suggestedOutput, /抖音 runtime 证据=missing-douyin-runtime-evidence/);
assert.match(suggestedOutput, /真实 console=douyin-console\.txt 缺失/);
assert.match(suggestedOutput, /collect:douyin-renderer-runtime-evidence/);
assert.match(suggestedOutput, /静态包 instrumentation 不能替代 runtime observation/);
assert.match(suggestedMarkdown, /抖音 runtime 证据=missing-douyin-runtime-evidence/);
assert.match(suggestedMarkdown, /真实 console=douyin-console\.txt 缺失/);
assert.match(suggestedMarkdown, /collect:douyin-renderer-runtime-evidence/);
assert.match(suggestedMarkdown, /静态包 instrumentation 不能替代 runtime observation/);
const missingV8Input = suggestedReport.groups
  .find(group => group.id === "native-v8-target-evidence")
  .missingInputs
  .find(input => input.name === "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR");
assert.equal(missingV8Input.suggestedValue, suggestedV8TargetEvidenceDir);
assert.equal(missingV8Input.suggestionSource, "doctor:commercial-final-evidence");
assert.equal(missingV8Input.suggestedValueExists, true);
assert.deepEqual(missingV8Input.suggestedIntake.expectedEvidenceFiles, ["windows.json", "android.json"]);
assert.deepEqual(missingV8Input.suggestedIntake.presentEvidenceFiles, ["windows.json"]);
assert.deepEqual(missingV8Input.suggestedIntake.missingEvidenceFiles, ["android.json"]);
assert.equal(missingV8Input.suggestedIntake.strictClosureCommand, "npm run validate:native-v8-target-evidence-closed");
assert.equal(missingV8Input.suggestedDoctor.kind, "v8-target-evidence");
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.androidRuntimeArtifact.exists, true);
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.androidApk.exists, true);
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.windowsRuntimeArtifact.exists, false);
assert.deepEqual(missingV8Input.suggestedDoctor.targetEvidence.authorizedAndroidDevices, ["emulator-5554"]);
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.adbDeviceState.status, "authorized");
assert.deepEqual(missingV8Input.suggestedDoctor.targetEvidence.adbDeviceState.authorizedDevices, ["emulator-5554"]);
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.liveAdbDeviceState.status, "authorized");
assert.deepEqual(missingV8Input.suggestedDoctor.targetEvidence.liveAdbDeviceState.authorizedDevices, ["emulator-5554"]);
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.androidDeviceDiagnostics.reason, "android_v8_target_requires_real_arm64_device");
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.androidDeviceDiagnostics.deviceAbi.primaryAbi, "x86_64");
assert.equal(missingV8Input.suggestedDoctor.targetEvidence.androidDeviceDiagnostics.deviceAbi.nativeBridge, "libnb.so");
assert.match(suggestedOutput, /android\.json/);
assert.match(suggestedOutput, /投递目录状态/);
assert.match(suggestedOutput, /ADB 缓存状态=authorized/);
assert.match(suggestedOutput, /当前 ADB 状态=authorized/);
assert.match(suggestedOutput, /当前授权 Android 设备=emulator-5554/);
assert.match(suggestedOutput, /ADB 建议=当前授权设备不能作为 Android V8 商业目标证据/);
assert.match(suggestedOutput, /授权 Android 设备/);
assert.match(suggestedOutput, /Android V8 ABI=android_v8_target_requires_real_arm64_device/);
assert.match(suggestedOutput, /Android V8 采集状态=当前授权设备不能作为 Android V8 商业目标证据/);
assert.doesNotMatch(suggestedOutput, /可运行 collect:native-v8-android-device-evidence/);
assert.match(suggestedOutput, /primaryAbi=x86_64/);
assert.match(suggestedOutput, /nativeBridge=libnb\.so/);
assert.match(suggestedOutput, /x86_64 native bridge/);
assert.match(suggestedMarkdown, /建议值/);
assert.match(suggestedMarkdown, /doctor:commercial-final-evidence/);
assert.match(suggestedMarkdown, /android\.json/);
assert.match(suggestedMarkdown, /投递目录状态/);
assert.match(suggestedMarkdown, /ADB 缓存状态=authorized/);
assert.match(suggestedMarkdown, /当前 ADB 状态=authorized/);
assert.match(suggestedMarkdown, /当前授权 Android 设备=emulator-5554/);
assert.match(suggestedMarkdown, /ADB 建议=当前授权设备不能作为 Android V8 商业目标证据/);
assert.match(suggestedMarkdown, /授权 Android 设备/);
assert.match(suggestedMarkdown, /Android V8 ABI=android_v8_target_requires_real_arm64_device/);
assert.match(suggestedMarkdown, /Android V8 采集状态=当前授权设备不能作为 Android V8 商业目标证据/);
assert.doesNotMatch(suggestedMarkdown, /可运行 collect:native-v8-android-device-evidence/);
assert.match(suggestedMarkdown, /primaryAbi=x86_64/);
assert.match(suggestedMarkdown, /nativeBridge=libnb\.so/);
assert.match(suggestedMarkdown, /missing-inputs/);

const configuredV8Result = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: suggestedV8TargetEvidenceDir,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: suggestedReportDir,
  },
});
assert.notEqual(configuredV8Result.status, 0, "preflight must still fail while Apple evidence inputs are missing.");
const configuredV8Output = `${configuredV8Result.stdout}\n${configuredV8Result.stderr}`;
assert.match(configuredV8Output, /native-v8-target-evidence=inputs-configured/);
assert.match(configuredV8Output, /投递目录状态/);
assert.match(configuredV8Output, /已有 windows\.json/);
assert.match(configuredV8Output, /缺少 android\.json/);
const configuredV8Markdown = fs.readFileSync(path.join(suggestedReportDir, "final-evidence-preflight.md"), "utf8");
assert.match(configuredV8Markdown, /native-v8-target-evidence/);
assert.match(configuredV8Markdown, /投递目录状态/);
assert.match(configuredV8Markdown, /已有 windows\.json/);
assert.match(configuredV8Markdown, /缺少 android\.json/);

const closedSuggestedReportDir = path.join(tmpRoot, "closed-suggested-report");
const closedSuggestedV8TargetEvidenceDir = path.join(tmpRoot, "closed-suggested-v8-target-evidence");
fs.mkdirSync(path.join(closedSuggestedV8TargetEvidenceDir, "_intake"), { recursive: true });
writeEvidenceJson(path.join(closedSuggestedV8TargetEvidenceDir, "windows.json"), { sourceCommit: currentHead });
writeEvidenceJson(path.join(closedSuggestedV8TargetEvidenceDir, "android.json"), { sourceCommit: currentHead });
fs.writeFileSync(path.join(closedSuggestedV8TargetEvidenceDir, "_intake", "evidence-intake-manifest.json"), `${JSON.stringify({
  schemaVersion: 1,
  templateOnly: true,
  evidenceGroupId: "native-v8-target-evidence",
  inputEnv: "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  expectedEvidenceFiles: ["windows.json", "android.json"],
  sourceCommitMustMatch: currentHead,
  strictClosureCommand: "npm run validate:native-v8-target-evidence-closed",
  requiredSignals: ["runtimeBackend=v8", "BasketballController.onPointerPressed"],
}, null, 2)}\n`, "utf8");
fs.mkdirSync(closedSuggestedReportDir, { recursive: true });
fs.writeFileSync(path.join(closedSuggestedReportDir, "final-evidence-bootstrap.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
  suggestedEnvironment: {
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: closedSuggestedV8TargetEvidenceDir,
  },
  targetEvidence: {
    v8: {
      evidenceReport: {
        path: "fixture/native-v8-target-evidence-report.json",
        exists: true,
        finalClosed: true,
        templateCheckOnly: false,
      },
      windowsRuntimeArtifact: { path: "fixture/windows/jsbradge_runtime.dll", exists: true, sizeBytes: 1234 },
      androidRuntimeArtifact: { path: "fixture/android/libjsbradge_runtime.so", exists: true, sizeBytes: 1234 },
      androidApk: { path: "fixture/android/JsBradge.apk", exists: true, sizeBytes: 5678 },
    },
  },
  missingExternalEvidence: [
    "JavaScriptCore 目标证据：需要 iOS/macOS 启动日志。",
  ],
}, null, 2)}\n`, "utf8");

const closedSuggestedResult = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: closedSuggestedReportDir,
  },
});
assert.notEqual(closedSuggestedResult.status, 0, "preflight must still fail while Apple evidence inputs are missing.");
const closedSuggestedOutput = `${closedSuggestedResult.stdout}\n${closedSuggestedResult.stderr}`;
assert.match(closedSuggestedOutput, /native-v8-target-evidence=closed/);
assert.doesNotMatch(closedSuggestedOutput, /缺少或路径不可用：JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(closedSuggestedOutput, /严格闭合命令：npm run validate:native-v8-target-evidence-closed/);
const closedSuggestedReport = JSON.parse(fs.readFileSync(path.join(closedSuggestedReportDir, "final-evidence-preflight.json"), "utf8"));
const closedSuggestedV8Group = closedSuggestedReport.groups.find(group => group.id === "native-v8-target-evidence");
assert.equal(closedSuggestedV8Group.status, "closed");
assert.equal(closedSuggestedV8Group.ok, true);
assert.deepEqual(closedSuggestedV8Group.missingInputs, []);
assert.equal(closedSuggestedV8Group.inputs[0].resolution, "closed-suggested-evidence");
assert.equal(closedSuggestedV8Group.inputs[0].suggestedIntake.sourceCommitMustMatch, currentHead);
assert.deepEqual(closedSuggestedV8Group.inputs[0].suggestedIntake.sourceCommitMismatches, []);

const staleSuggestedReportDir = path.join(tmpRoot, "stale-suggested-report");
const staleSuggestedV8TargetEvidenceDir = path.join(tmpRoot, "stale-suggested-v8-target-evidence");
fs.mkdirSync(path.join(staleSuggestedV8TargetEvidenceDir, "_intake"), { recursive: true });
writeEvidenceJson(path.join(staleSuggestedV8TargetEvidenceDir, "windows.json"), { sourceCommit: currentHead });
writeEvidenceJson(path.join(staleSuggestedV8TargetEvidenceDir, "android.json"), { sourceCommit: "0".repeat(40) });
fs.writeFileSync(path.join(staleSuggestedV8TargetEvidenceDir, "_intake", "evidence-intake-manifest.json"), `${JSON.stringify({
  schemaVersion: 1,
  templateOnly: true,
  evidenceGroupId: "native-v8-target-evidence",
  inputEnv: "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  expectedEvidenceFiles: ["windows.json", "android.json"],
  sourceCommitMustMatch: currentHead,
  strictClosureCommand: "npm run validate:native-v8-target-evidence-closed",
  requiredSignals: ["runtimeBackend=v8", "BasketballController.onPointerPressed", "sourceAudit.sourceCommit"],
}, null, 2)}\n`, "utf8");
fs.mkdirSync(staleSuggestedReportDir, { recursive: true });
fs.writeFileSync(path.join(staleSuggestedReportDir, "final-evidence-bootstrap.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
  suggestedEnvironment: {
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: staleSuggestedV8TargetEvidenceDir,
  },
  targetEvidence: {
    v8: {
      evidenceReport: {
        path: "fixture/native-v8-target-evidence-report.json",
        exists: true,
        finalClosed: true,
        templateCheckOnly: false,
      },
      windowsRuntimeArtifact: { path: "fixture/windows/jsbradge_runtime.dll", exists: true, sizeBytes: 1234 },
      androidRuntimeArtifact: { path: "fixture/android/libjsbradge_runtime.so", exists: true, sizeBytes: 1234 },
      androidApk: { path: "fixture/android/JsBradge.apk", exists: true, sizeBytes: 5678 },
    },
  },
}, null, 2)}\n`, "utf8");

const staleSuggestedResult = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: staleSuggestedReportDir,
  },
});
assert.notEqual(staleSuggestedResult.status, 0, "preflight must not close suggested evidence when returned JSON is bound to an old source commit.");
const staleSuggestedOutput = `${staleSuggestedResult.stdout}\n${staleSuggestedResult.stderr}`;
assert.match(staleSuggestedOutput, /sourceAudit\.sourceCommit/);
assert.match(staleSuggestedOutput, new RegExp(currentHead));
assert.match(staleSuggestedOutput, /android\.json/);
assert.doesNotMatch(staleSuggestedOutput, /native-v8-target-evidence=closed/);
const staleSuggestedReport = JSON.parse(fs.readFileSync(path.join(staleSuggestedReportDir, "final-evidence-preflight.json"), "utf8"));
const staleSuggestedV8Group = staleSuggestedReport.groups.find(group => group.id === "native-v8-target-evidence");
assert.equal(staleSuggestedV8Group.status, "missing-inputs");
assert.equal(staleSuggestedV8Group.inputs[0].resolution, "missing");
assert.equal(staleSuggestedV8Group.inputs[0].suggestedIntake.sourceCommitMustMatch, currentHead);
assert.deepEqual(staleSuggestedV8Group.inputs[0].suggestedIntake.sourceCommitMismatches, [
  {
    file: "android.json",
    actual: "0".repeat(40),
    expected: currentHead,
  },
]);

const closedDouyinReportDir = path.join(tmpRoot, "closed-douyin-runtime-report");
const closedDouyinEvidenceDir = path.join(tmpRoot, "closed-douyin-runtime-evidence");
const closedDouyinEvidenceFile = path.join(closedDouyinEvidenceDir, "douyin-renderer-runtime-evidence.json");
fs.mkdirSync(path.join(closedDouyinEvidenceDir, "_intake"), { recursive: true });
fs.writeFileSync(path.join(closedDouyinEvidenceDir, "douyin-console.txt"), [
  "[jsbradge-papi-smoke] papi-smoke-passed dispatcherBackend=web-wasm-cpp op=papi.node.get target=BasketballController elapsedMs=1",
  "",
].join("\n"), "utf8");
fs.writeFileSync(path.join(closedDouyinEvidenceDir, "douyin-console-screenshot.json"), "{\"ok\":true}\n", "utf8");
fs.writeFileSync(closedDouyinEvidenceFile, "{\"ok\":true}\n", "utf8");
fs.writeFileSync(path.join(closedDouyinEvidenceDir, "_intake", "evidence-intake-manifest.json"), `${JSON.stringify({
  schemaVersion: 1,
  templateOnly: true,
  evidenceGroupId: "web-wasm-papi-runtime-evidence",
  inputEnv: "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE",
  expectedEvidenceFiles: [
    "douyin-console.txt",
    "douyin-console-screenshot.json",
    "douyin-renderer-runtime-evidence.json",
  ],
  strictClosureCommand: "npm run test:douyin-renderer-runtime-evidence-final",
  requiredSignals: [
    "papi-smoke-passed",
    "dispatcherBackend=web-wasm-cpp",
    "papi.node.get",
    "BasketballController",
  ],
}, null, 2)}\n`, "utf8");
fs.mkdirSync(closedDouyinReportDir, { recursive: true });
fs.writeFileSync(path.join(closedDouyinReportDir, "final-evidence-bootstrap.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
  suggestedEnvironment: {
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: closedDouyinEvidenceFile,
  },
  webWasmPapiRuntimeEvidence: {
    runtimeObservationClosed: true,
    dispatcherBackend: "web-wasm-cpp",
    wechatElapsedMsObserved: true,
    douyinElapsedMsObserved: true,
    missingRuntimeObservationPlatforms: [],
  },
}, null, 2)}\n`, "utf8");

const closedDouyinResult = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR: closedDouyinReportDir,
  },
});
assert.notEqual(closedDouyinResult.status, 0, "preflight must still fail while native target evidence inputs are missing.");
const closedDouyinOutput = `${closedDouyinResult.stdout}\n${closedDouyinResult.stderr}`;
assert.match(closedDouyinOutput, /web-wasm-papi-runtime-evidence=closed/);
assert.doesNotMatch(closedDouyinOutput, /缺少或路径不可用：DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE/);
assert.match(closedDouyinOutput, /test:douyin-renderer-runtime-evidence-final/);
const closedDouyinReport = JSON.parse(fs.readFileSync(path.join(closedDouyinReportDir, "final-evidence-preflight.json"), "utf8"));
const closedDouyinGroup = closedDouyinReport.groups.find(group => group.id === "web-wasm-papi-runtime-evidence");
assert.equal(closedDouyinGroup.status, "closed");
assert.equal(closedDouyinGroup.ok, true);
assert.deepEqual(closedDouyinGroup.missingInputs, []);
assert.equal(closedDouyinGroup.inputs[0].resolution, "closed-suggested-evidence");

console.log("最终商业证据预检回归门禁通过。");

function createMojibakePattern() {
  return new RegExp([
    "\\u951b",
    "\\u9286",
    "\\u9429",
    "\\u935f",
    "\\u95c2",
    "\\u7039",
    "\\u6d93",
    "\\u4e40",
    "\\u4e7a",
    "\\u4e64",
    "\\u20ac\\?",
    "\\u93c8",
    "\\u7f01",
    "\\u59ab",
    "\\u6960",
    "\\u93b9",
    "\\u95ab",
    "\\u935a",
    "\\u6e1a",
    "\\u9367",
    "\\u6ad2",
  ].join("|"), "u");
}

function escapeRegExp(value) {
  return String(value).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function writeEvidenceJson(filePath, options) {
  fs.writeFileSync(filePath, `${JSON.stringify({
    templateOnly: false,
    sourceAudit: {
      sourceCommit: options.sourceCommit,
    },
  }, null, 2)}\n`, "utf8");
}
