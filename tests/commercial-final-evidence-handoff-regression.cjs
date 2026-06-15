#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-evidence-handoff.cjs");
const finalAcceptanceReportPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";
const handoffJsonPath = ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json";
const handoffMarkdownPath = ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md";
const mojibakePattern = createVisibleMojibakePattern();
const currentHead = gitHead();
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-handoff-"));
const jscDiagnosticsInputDir = path.join(tmpRoot, "jsc-diagnostics-input");
const nativeTargetDiagnosticsInputDir = path.join(tmpRoot, "native-target-diagnostics-input");

assert.equal(
  packageJson.scripts["report:commercial-final-evidence-handoff"],
  "node tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-evidence-handoff"],
  "node tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs && node tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs --check && node tests/commercial-final-evidence-handoff-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-evidence-handoff/,
  "commercial gate must include final evidence handoff.",
);
assert.ok(fs.existsSync(generator), "final evidence handoff generator must exist.");
const generatorSource = fs.readFileSync(generator, "utf8");
for (const requiredText of [
  "最终商业阻断诊断生成失败。",
  "最终商业证据启动环境生成失败。",
  "最终商业证据预检生成失败。",
  "缺少最终商业证据预检报告：",
  "缺少最终商业证据交接包：",
  "最终商业证据交接包不是最新：",
  "Android V8 装配项目就绪=",
  "APK 运行时入口：",
  "Puerts backend-v8：就绪=",
]) {
  assert.match(generatorSource, new RegExp(escapeRegExp(requiredText)), `generator source must contain readable Chinese text: ${requiredText}`);
}
assert.doesNotMatch(
  generatorSource,
  /Commercial final (blocker diagnostics|evidence bootstrap|evidence preflight|evidence handoff)|Android V8 staging ready|APK runtime entry|Puerts backend-v8：ready/,
  "generator source must not expose English commercial-final error text to users.",
);
writeTargetDiagnosticsFixtures({
  jscInputDir: jscDiagnosticsInputDir,
  nativeTargetInputDir: nativeTargetDiagnosticsInputDir,
  generatedBy: "tests/commercial-final-evidence-handoff-regression.cjs",
});

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: jscDiagnosticsInputDir,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: nativeTargetDiagnosticsInputDir,
  },
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, result.stderr || result.stdout);

const checkResult = childProcess.spawnSync(process.execPath, [generator, "--check"], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: jscDiagnosticsInputDir,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: nativeTargetDiagnosticsInputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);
assert.match(checkResult.stdout, /最终商业证据交接包已是最新。/);

assert.ok(fs.existsSync(path.join(root, handoffJsonPath)), "handoff JSON must be generated.");
assert.ok(fs.existsSync(path.join(root, handoffMarkdownPath)), "handoff Markdown must be generated.");
const handoff = readJson(handoffJsonPath);
const finalAcceptanceReport = readJson(finalAcceptanceReportPath);
const webWasmPapiRuntimeEvidenceClosed =
  finalAcceptanceReport.computedFinalClosureReadiness?.gates?.webWasmPapiRuntimeEvidence?.closed === true;
const markdown = fs.readFileSync(path.join(root, handoffMarkdownPath), "utf8");
const handoffText = `${JSON.stringify(handoff)}\n${markdown}`;
assert.doesNotMatch(handoffText, mojibakePattern, "handoff must be readable Chinese without mojibake.");
assert.doesNotMatch(handoffText, /MVP|可以最终验收完整商业级|完整商业级已闭合/i);

assert.equal(handoff.schemaVersion, 1);
assert.equal(handoff.generatedBy, "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs");
assert.equal(
  handoff.sourceReports.evidenceBootstrap,
  ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.json",
);
assert.equal(
  handoff.sourceReports.evidenceNextActions,
  ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
);
assert.equal(handoff.canNotifyFinalAcceptance, false);
assert.equal(handoff.finalFullPlatformCommercialClosed, false);
assert.equal(handoff.claimBoundary.finalClaimAllowed, false);
assert.match(handoff.claimBoundary.reason, /阻断项/);
assert.deepEqual(handoff.blockerIds, finalAcceptanceReport.conclusion.finalEvidenceBlockers);
assert.equal(
  handoff.blockerIds.includes("web-wasm-papi-runtime-evidence"),
  !webWasmPapiRuntimeEvidenceClosed,
);
assert.deepEqual(handoff.currentBaselineClosedPlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);
assert.equal(handoff.nextActionPlan.canNotifyFinalAcceptance, false);
assert.equal(
  handoff.nextActionPlan.files.powershell,
  ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
);
assert.deepEqual(
  handoff.nextActionPlan.groups.map(group => group.id),
  [
    "native-runtime-backend-dependencies",
    "web-wasm-papi-runtime-evidence",
    "native-v8-target-evidence",
    "android-v8-target-evidence-runner",
    "apple-target-evidence-runner",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
    "final-commercial-closure",
  ],
);
const webWasmRuntimeNextActionGroup = handoff.nextActionPlan.groups.find(group => group.id === "web-wasm-papi-runtime-evidence");
assert.ok(webWasmRuntimeNextActionGroup, "handoff next actions must keep the web-wasm PAPI runtime group for final recheck.");
if (webWasmPapiRuntimeEvidenceClosed) {
  assert.equal(webWasmRuntimeNextActionGroup.status, "closed");
  assert.deepEqual(webWasmRuntimeNextActionGroup.missingEvidence, []);
  assert.ok(
    webWasmRuntimeNextActionGroup.steps.some(step => step.kind === "closed"),
    "closed web-wasm runtime group must disclose that runtime evidence is already closed.",
  );
  assert.ok(
    webWasmRuntimeNextActionGroup.steps.some(step => step.kind === "run-command" && step.command === "npm run test:web-wasm-papi-performance-report"),
    "closed web-wasm runtime group must keep the strict recheck command.",
  );
} else {
  assert.equal(webWasmRuntimeNextActionGroup.status, "external-evidence-required");
  assert.ok(webWasmRuntimeNextActionGroup.missingEvidence.some(item => /papi-smoke-passed/.test(item)));
  assert.ok(webWasmRuntimeNextActionGroup.missingEvidence.some(item => /dispatcherBackend=web-wasm-cpp/.test(item)));
}
const v8NextActionGroup = handoff.nextActionPlan.groups.find(group => group.id === "native-v8-target-evidence");
assert.equal(v8NextActionGroup.status, "external-evidence-required");
assert.ok(Array.isArray(v8NextActionGroup.missingEvidence));
assert.ok(
  v8NextActionGroup.steps.some(step => step.kind === "run-command" && step.command === "npm run collect:native-v8-android-device-evidence"),
  "open V8 target group must keep the Android device collection command.",
);
assert.ok(
  v8NextActionGroup.steps.some(step => step.kind === "manual-evidence" && /arm64-v8a/.test(step.description)),
  "open V8 target group must disclose the Android arm64-v8a manual evidence requirement.",
);
const androidV8RunnerNextActionGroup = handoff.nextActionPlan.groups.find(group => group.id === "android-v8-target-evidence-runner");
assert.equal(androidV8RunnerNextActionGroup.status, "external-evidence-required");
assert.ok(androidV8RunnerNextActionGroup.requiredSignals.includes("JSBRADGE_ANDROID_V8_SERIAL"));
assert.ok(androidV8RunnerNextActionGroup.requiredSignals.includes("ro.product.cpu.abi=arm64-v8a"));
assert.ok(androidV8RunnerNextActionGroup.requiredSignals.includes("ro.dalvik.vm.native.bridge="));
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-android-v8-target-runner"
  ),
  "handoff next actions must generate the Android V8 target evidence runner.",
);
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-android-v8-evidence-transfer"
  ),
  "handoff next actions must generate the Android V8 target evidence transfer package.",
);
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run test:commercial-final-android-v8-evidence-transfer"
  ),
  "handoff next actions must verify the Android V8 target evidence transfer package.",
);
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /android-v8-target-evidence-runner\.ps1/.test(step.description) &&
    /PreflightOnly/.test(step.description)
  ),
  "handoff next actions must expose Android V8 target runner preflight.",
);
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /x86_64 native bridge/.test(step.description) &&
    /不能替代真实 Android V8 商业目标证据/.test(step.description)
  ),
  "handoff next actions must reject x86_64 native bridge as Android V8 commercial target evidence.",
);
assert.ok(
  androidV8RunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /android-v8-target-evidence-transfer/.test(step.description) &&
    /\.generated-checks\/native-v8-target-evidence\/input/.test(step.description)
  ),
  "handoff next actions must explain Android V8 transfer package return and revalidation paths.",
);
const appleRunnerNextActionGroup = handoff.nextActionPlan.groups.find(group => group.id === "apple-target-evidence-runner");
assert.equal(appleRunnerNextActionGroup.status, "external-evidence-required");
assert.ok(appleRunnerNextActionGroup.requiredSignals.includes("JSBRADGE_APPLE_RUNNER"));
assert.ok(appleRunnerNextActionGroup.requiredSignals.includes("JSBRADGE_MACOS_JSC_TARGET_RUNNER"));
assert.ok(appleRunnerNextActionGroup.requiredSignals.includes("JSBRADGE_MACOS_TARGET_RUNNER"));
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-apple-target-runner"
  ),
  "handoff next actions must generate the Apple target evidence runner.",
);
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-apple-evidence-transfer"
  ),
  "handoff next actions must generate the Apple target evidence transfer package.",
);
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run test:commercial-final-apple-evidence-transfer"
  ),
  "handoff next actions must verify the Apple target evidence transfer package.",
);
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /--preflight-only/.test(step.description) &&
    /只检查命令、工作区和环境变量，不要求构建产物已存在/.test(step.description)
  ),
  "handoff next actions must expose Apple target runner preflight without requiring generated artifacts to exist.",
);
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /apple-target-evidence-runner\.sh/.test(step.description) &&
    /真实 Apple 目标环境/.test(step.description)
  ),
  "handoff next actions must require running the Apple target evidence runner in a real Apple target environment.",
);
assert.ok(
  appleRunnerNextActionGroup.steps.some(step =>
    step.kind === "manual-evidence" &&
    /apple-target-evidence-transfer/.test(step.description) &&
    /\.generated-checks\/native-jsc-target-evidence\/input/.test(step.description) &&
    /\.generated-checks\/native-target-platform-evidence\/input/.test(step.description)
  ),
  "handoff next actions must explain Apple transfer package return and revalidation paths.",
);
assert.ok(
  !handoff.manualEvidenceBoundaries.some(item => item.id === "native-runtime-backend-dependencies"),
  "handoff must not keep native runtime dependencies as manual evidence when Puerts backend-v8 and JSC dependency gates are closed.",
);
assert.ok(
  handoff.manualEvidenceBoundaries.some(item => item.id === "native-v8-target-evidence"),
  "V8 target evidence is still open, so handoff must keep it as a manual/external evidence boundary.",
);
const webWasmRuntimeBoundary = handoff.manualEvidenceBoundaries.find(item => item.id === "web-wasm-papi-runtime-evidence");
if (webWasmPapiRuntimeEvidenceClosed) {
  assert.equal(
    webWasmRuntimeBoundary,
    undefined,
    "closed web-wasm-cpp runtime evidence must not remain a manual/external evidence boundary.",
  );
} else {
  assert.ok(webWasmRuntimeBoundary, "handoff must include web-wasm-cpp runtime observation evidence boundary while it is open.");
  assert.equal(webWasmRuntimeBoundary.requiresExternalEvidence, true);
  assert.ok(webWasmRuntimeBoundary.missingEvidence.some(item => /papi-smoke-passed/.test(item)));
  assert.ok(webWasmRuntimeBoundary.missingEvidence.some(item => /dispatcherBackend=web-wasm-cpp/.test(item)));
  assert.ok(webWasmRuntimeBoundary.commands.includes("npm run test:wechat-devtools-runtime-log"));
  assert.ok(webWasmRuntimeBoundary.commands.includes("npm run test:douyin-renderer-runtime-evidence-final"));
  assert.ok(webWasmRuntimeBoundary.commands.includes("npm run test:web-wasm-papi-performance-report"));
}
const dependencyNextActionGroup = handoff.nextActionPlan.groups.find(group => group.id === "native-runtime-backend-dependencies");
assert.equal(dependencyNextActionGroup.status, "closed");
assert.deepEqual(dependencyNextActionGroup.missingEvidence, []);
assert.ok(
  dependencyNextActionGroup.steps.some(step => step.kind === "run-command" && step.command === "npm run validate:native-runtime-backend-dependencies-closed"),
  "closed dependency group must still expose the strict validation command.",
);
assert.ok(
  !dependencyNextActionGroup.steps.some(step => step.kind === "manual-evidence" || /V8 Windows x64 SDK/.test(step.description)),
  "closed dependency group must not ask for manual V8 Windows x64 SDK evidence.",
);

for (const command of [
  "npm run test:commercial",
  "npm run test:commercial-final-current-state",
  "npm run preflight:commercial-final-evidence-package",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:commercial-final-closure",
]) {
  assert.ok(handoff.automaticGates.some(gate => gate.command === command), `handoff must include automatic gate ${command}`);
  assert.match(markdown, new RegExp(escapeRegExp(command)));
}

const commercialLocalGate = handoff.automaticGates.find(gate => gate.id === "commercial-local-gate");
assert.deepEqual(
  commercialLocalGate.coveredCommands,
  [
    "npm run test:scaffold",
    "npm run test:godot-ts-commercial-dev-workflow",
    "npm run test:commercial-final-evidence-handoff",
  ],
  "commercial-local-gate must disclose its key covered subcommands so automatic and manual boundaries are reviewable.",
);
for (const command of commercialLocalGate.coveredCommands) {
  assert.match(markdown, new RegExp(escapeRegExp(command)), `handoff markdown must disclose covered command ${command}`);
}

assert.match(markdown, /bootstrap:puerts-v8-backend/);
assert.match(markdown, /web-wasm-papi-runtime-evidence/);
if (webWasmPapiRuntimeEvidenceClosed) {
  assert.match(JSON.stringify(webWasmRuntimeNextActionGroup), /papi-smoke-passed/);
  assert.match(JSON.stringify(webWasmRuntimeNextActionGroup), /dispatcherBackend=web-wasm-cpp/);
} else {
  assert.match(markdown, /papi-smoke-passed/);
  assert.match(markdown, /dispatcherBackend=web-wasm-cpp/);
}
assert.match(markdown, /validate:native-v8-target-evidence-closed/);
assertBoundary("native-v8-target-evidence", {
  inputs: ["JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR"],
  platforms: ["windows", "android"],
  commands: ["npm run collect:native-v8-windows-target-evidence", "npm run collect:native-v8-android-device-evidence"],
  text: /sourceAudit|runtimeBackend=v8|BasketballController\.onPointerPressed|targetArchitecture=arm64-v8a|apkRuntimeEntry\.matchesRuntimeArtifact|targetDevice\.serial|targetDevice\.primaryAbi|targetDevice\.abiList|targetDevice\.nativeBridge|android-v8-target-evidence-runner\.ps1|ro\.product\.cpu\.abi|ro\.dalvik\.vm\.native\.bridge/,
});
const v8Boundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-v8-target-evidence");
assertSuggestedIntakeSourceCommit(v8Boundary, currentHead, ["windows.json", "android.json"]);
if (v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics?.reason === "android_v8_target_requires_real_arm64_device") {
  assert.equal(v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.requiredPrimaryAbi, "arm64-v8a");
  assert.equal(v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.deviceAbi.primaryAbi, "x86_64");
  assert.equal(v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.deviceAbi.nativeBridge, "libnb.so");
  assert.match(
    markdown,
    /ADB \u5efa\u8bae\uff1a\u5f53\u524d\u6388\u6743\u8bbe\u5907\u4e0d\u80fd\u4f5c\u4e3a Android V8 \u5546\u4e1a\u76ee\u6807\u8bc1\u636e/,
    "handoff must not recommend Android V8 collection when the authorized device is an x86_64 native-bridge emulator.",
  );
  assert.doesNotMatch(
    markdown,
    /ADB \u5efa\u8bae\uff1a\u5df2\u53d1\u73b0\u6388\u6743 Android \u8bbe\u5907\uff1b\u53ef\u8fd0\u884c collect:native-v8-android-device-evidence \u91c7\u96c6 V8 Android target evidence\u3002/,
    "handoff must not expose generic authorized-device ADB advice for invalid Android V8 commercial devices.",
  );
  assert.match(markdown, /Android V8 采集状态/);
  assert.match(markdown, /当前授权设备不能作为 Android V8 商业目标证据/);
  assert.match(markdown, /primaryAbi=x86_64/);
  assert.match(markdown, /nativeBridge=libnb\.so/);
}
assertBoundary("native-jsc-target-evidence", {
  inputs: ["JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR"],
  platforms: ["ios", "macos"],
  commands: ["npm run collect:native-jsc-ios-target-evidence", "npm run collect:native-jsc-macos-target-evidence"],
  text: /sourceAudit|runtimeBackend=javascriptcore|JavaScriptCore|PAPI dispatch smoke|papi\.node\.get|JSBRADGE_MACOS_JSC_TARGET_RUNNER|不能依赖默认 `macos-inspect` 路径冒充目标启动证据/,
});
const jscBoundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-jsc-target-evidence");
assertSuggestedIntakeSourceCommit(jscBoundary, currentHead, ["ios.json", "macos.json"]);
assert.equal(jscBoundary.bootstrap.targetEvidence.targetDiagnostics.length, 2);
assert.ok(jscBoundary.bootstrap.targetEvidence.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(jscDiagnosticsInputDir, "_diagnostics", "ios-jsc-target-diagnostics.json") &&
  item.reason === "missing_artifact"
));
assert.ok(jscBoundary.bootstrap.targetEvidence.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(jscDiagnosticsInputDir, "_diagnostics", "macos-jsc-target-diagnostics.json") &&
  item.reason === "missing_artifact"
));
assert.match(markdown, /ios-jsc-target-diagnostics\.json/);
assert.match(markdown, /macos-jsc-target-diagnostics\.json/);
assertPreflightConfigured("native-jsc-target-evidence");
assertBoundary("native-target-platform-evidence", {
  inputs: ["JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR"],
  platforms: ["ios", "macos"],
  commands: ["npm run collect:native-target-ios-evidence", "npm run collect:native-target-macos-evidence"],
  text: /iOS physical-device|macOS target-machine|真实目标|PAPI dispatch smoke|papi\.node\.get|JSBRADGE_MACOS_TARGET_RUNNER|不能依赖默认 `macos-inspect` 路径冒充目标启动证据/,
});
const nativeTargetBoundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-target-platform-evidence");
assertSuggestedIntakeSourceCommit(nativeTargetBoundary, currentHead, ["ios.json", "macos.json"]);
assert.equal(nativeTargetBoundary.bootstrap.targetEvidence.targetDiagnostics.length, 2);
assert.ok(nativeTargetBoundary.bootstrap.targetEvidence.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(nativeTargetDiagnosticsInputDir, "_diagnostics", "ios-target-diagnostics.json") &&
  item.reason === "missing_artifact"
));
assert.ok(nativeTargetBoundary.bootstrap.targetEvidence.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(nativeTargetDiagnosticsInputDir, "_diagnostics", "macos-target-diagnostics.json") &&
  item.reason === "missing_artifact"
));
assert.match(markdown, /ios-target-diagnostics\.json/);
assert.match(markdown, /macos-target-diagnostics\.json/);
assertPreflightConfigured("native-target-platform-evidence");
assert.match(
  `${JSON.stringify(handoff.manualEvidenceBoundaries.find(item => item.id === "native-target-platform-evidence"))}\n${markdown}`,
  /sourceAudit/,
  "native-target-platform-evidence handoff must disclose sourceAudit requirements.",
);

assert.match(markdown, /# 最终商业证据交接包/);
assert.match(markdown, /当前不能通知最终验收/);
assert.match(markdown, /自动门禁/);
assert.match(markdown, /人工\/外部证据边界/);
assert.match(markdown, /可选输入/);
assert.match(markdown, /确认最终报告、阻断诊断和证据交接包对应当前提交/);
assert.match(markdown, /native-v8-target-evidence/);
assert.match(markdown, /android-v8-target-evidence-runner/);
assert.match(markdown, /android-v8-target-evidence-runner\.ps1/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /doctor 摘要/);
assert.match(markdown, /投递目录状态/);
assert.match(markdown, /inputs-configured/);
assert.match(markdown, /下一步执行计划/);
assert.match(markdown, /final-evidence-next-actions\.ps1/);
assert.match(markdown, /--preflight-only/);
assert.match(markdown, /只检查命令、工作区和环境变量，不要求构建产物已存在/);
assert.match(markdown, /sourceAudit\.collectedBy/);
assert.match(markdown, /sourceAudit\.collectorCommand/);
assert.match(markdown, /node tools\/native-jsc-target-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /node tools\/native-target-platform-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /sourceAudit\.startupLogSha256/);
assert.match(markdown, /sourceAudit\.sourceCommit/);
assert.match(markdown, new RegExp(escapeRegExp(currentHead)));
assert.match(markdown, /sourceCommitMustMatch/);
assert.match(markdown, /sourceCommitEvidenceFiles/);
assert.match(markdown, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(markdown, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(markdown, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(markdown, /PAPI dispatch smoke/);
assert.match(markdown, /papi\.node\.get/);
assert.match(markdown, /test:douyin-renderer-runtime-evidence-final/);
assert.match(markdown, /native-v8-target-evidence -> run-command/);
assert.match(markdown, /android-v8-target-evidence-runner -> run-command/);
assert.doesNotMatch(markdown, /\| \|$/m, "handoff markdown tables must not render trailing empty columns.");
restoreCanonicalGeneratedReports();
assertCanonicalGeneratedReportsDoNotLeakTempDiagnostics();

console.log("最终商业证据交接包回归门禁通过。");

function assertBoundary(id, expected) {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === id);
  assert.ok(boundary, `handoff must include manual evidence boundary ${id}`);
  assert.equal(boundary.requiresExternalEvidence, true, `${id} must require external evidence.`);
  for (const input of expected.inputs) {
    assert.ok(boundary.requiredInputs.includes(input), `${id} must include required input ${input}`);
  }
  for (const input of expected.optionalInputs || []) {
    assert.ok(boundary.optionalInputs.includes(input), `${id} must include optional input ${input}`);
    assert.ok(!boundary.requiredInputs.includes(input), `${id} must not treat optional input ${input} as required.`);
  }
  for (const platform of expected.platforms) {
    assert.ok(boundary.requiredPlatforms.includes(platform), `${id} must include platform ${platform}`);
  }
  for (const command of expected.commands) {
    assert.ok(boundary.commands.includes(command), `${id} must include command ${command}`);
  }
  assert.match(`${JSON.stringify(boundary)}\n${markdown}`, expected.text, `${id} must include expected evidence text.`);
}

function assertPreflightSuggestion(id, expected) {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === id);
  assert.ok(boundary, `handoff must include manual evidence boundary ${id}`);
  assert.equal(boundary.preflight.status, "missing-inputs", `${id} must expose preflight missing-inputs status.`);
  const input = boundary.preflight.missingInputs.find(item => item.name === expected.input);
  assert.ok(input, `${id} preflight must include missing input ${expected.input}.`);
  assert.equal(input.suggestionSource, "doctor:commercial-final-evidence");
  assert.equal(input.suggestedValueExists, true);
  assert.ok(input.suggestedValue.includes(id), `${id} suggested value must point at its intake directory.`);
  assert.deepEqual(input.suggestedIntake.expectedEvidenceFiles, expected.expectedEvidenceFiles);
  assert.deepEqual(input.suggestedIntake.missingEvidenceFiles, expected.missingEvidenceFiles);
  assert.ok(input.suggestedIntake.strictClosureCommand, `${id} intake must include strict closure command.`);
}

function assertPreflightConfigured(id) {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === id);
  assert.ok(boundary, `handoff must include manual evidence boundary ${id}`);
  assert.equal(boundary.preflight.status, "inputs-configured", `${id} must expose configured input status.`);
  assert.deepEqual(boundary.preflight.missingInputs, []);
}

function assertSuggestedIntakeSourceCommit(boundary, expectedCommit, expectedFiles) {
  assert.ok(boundary, "boundary must exist before checking source commit intake.");
  assert.ok(Array.isArray(boundary.preflight.inputs), `${boundary.id} preflight must expose all input summaries.`);
  const input = boundary.preflight.missingInputs[0] || boundary.preflight.inputs[0];
  const intake = input?.suggestedIntake || input?.inputIntake;
  assert.ok(intake, `${boundary.id} must expose suggested intake details.`);
  assert.equal(intake.sourceCommitMustMatch, expectedCommit, `${boundary.id} intake must bind returned evidence to current HEAD.`);
  assert.deepEqual(intake.sourceCommitEvidenceFiles, expectedFiles, `${boundary.id} intake must list sourceCommit checked evidence files.`);
  assert.deepEqual(intake.sourceCommitMismatches, [], `${boundary.id} intake must expose sourceCommit mismatch diagnostics.`);
}

function assertDependencyBootstrapSummary() {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-runtime-backend-dependencies");
  assert.ok(boundary.bootstrap, "dependency boundary must include bootstrap summary.");
  assert.ok(Array.isArray(boundary.bootstrap.dependencyRoots), "dependency bootstrap summary must include dependency roots.");
  assert.ok(boundary.bootstrap.dependencyScan, "dependency bootstrap summary must include dependency scan.");
  assert.ok(boundary.bootstrap.dependencyScan.v8, "dependency bootstrap summary must include V8 scan.");
  assert.ok(boundary.bootstrap.dependencyScan.javascriptcore, "dependency bootstrap summary must include JavaScriptCore scan.");
  assert.ok(boundary.bootstrap.discoveryGuidance, "dependency bootstrap summary must include SDK discovery guidance.");
  assert.equal(boundary.bootstrap.discoveryGuidance.env, "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS");
  assert.match(boundary.bootstrap.discoveryGuidance.recommendation, /SDK 自动发现|显式搜索根/);
  assert.ok(
    ["present", "missing"].includes(boundary.bootstrap.dependencyScan.v8.requiredTargets.windowsX64.dependencyStatus),
    "dependency bootstrap summary must expose Windows x64 V8 status.",
  );
  assert.ok(
    ["present", "missing"].includes(boundary.bootstrap.dependencyScan.v8.requiredTargets.androidArm64.dependencyStatus),
    "dependency bootstrap summary must expose Android arm64 V8 status.",
  );
  assert.ok(Array.isArray(boundary.bootstrap.missingExternalEvidence));
}

function assertCanonicalGeneratedReportsDoNotLeakTempDiagnostics() {
  const generatedTexts = [
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
  ].map(relativePath => fs.readFileSync(path.join(root, relativePath), "utf8"));
  const generatedText = generatedTexts.join("\n");
  assert.doesNotMatch(
    generatedText.replace(/\\/g, "/"),
    new RegExp(escapeRegExp(tmpRoot.replace(/\\/g, "/"))),
    "商业证据生成物不能在回归测试后残留临时诊断目录。",
  );
  assert.doesNotMatch(
    generatedText,
    /AppData[\\/]+Local[\\/]+Temp|\/Temp\/jsbradge-final-evidence-handoff-/i,
    "商业证据生成物不能引用本机临时目录。",
  );
}

function restoreCanonicalGeneratedReports() {
  const cleanEnv = { ...process.env };
  delete cleanEnv.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR;
  delete cleanEnv.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR;
  const restoreResult = childProcess.spawnSync(process.execPath, [generator], {
    cwd: root,
    encoding: "utf8",
    env: cleanEnv,
  });
  if (restoreResult.stdout) process.stdout.write(restoreResult.stdout);
  if (restoreResult.stderr) process.stderr.write(restoreResult.stderr);
  assert.equal(restoreResult.status, 0, restoreResult.stderr || restoreResult.stdout);
}

function writeTargetDiagnosticsFixtures(options) {
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.jscInputDir, "_diagnostics", "ios-jsc-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "ios",
    runtimeBackend: "javascriptcore",
    runtimeKind: "embedded-js",
    targetArchitecture: "arm64",
    nextCommand: "npm run collect:native-jsc-ios-target-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.jscInputDir, "_diagnostics", "macos-jsc-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "macos",
    runtimeBackend: "javascriptcore",
    runtimeKind: "embedded-js",
    targetArchitecture: "universal",
    nextCommand: "npm run collect:native-jsc-macos-target-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.nativeTargetInputDir, "_diagnostics", "ios-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "ios",
    runtimeBackend: "quickjs-ng",
    runtimeKind: "embedded-js",
    targetArchitecture: "arm64",
    nextCommand: "npm run collect:native-target-ios-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.nativeTargetInputDir, "_diagnostics", "macos-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "macos",
    runtimeBackend: "quickjs-ng",
    runtimeKind: "embedded-js",
    targetArchitecture: "universal",
    nextCommand: "npm run collect:native-target-macos-evidence",
  });
}

function writeTargetDiagnosticsFixture(options) {
  const absolute = options.filePath;
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: options.generatedBy,
    ok: false,
    reason: "missing_artifact",
    platform: options.platform,
    runtimeBackend: options.runtimeBackend,
    runtimeKind: options.runtimeKind,
    targetArchitecture: options.targetArchitecture,
    nextCommand: options.nextCommand,
    nextAction: "Provide target evidence and rerun the collection command.",
  }, null, 2)}\n`, "utf8");
  fs.writeFileSync(absolute.replace(/\.json$/, ".md"), `# ${path.basename(options.filePath)}\n\n- reason: missing_artifact\n- next command: \`${options.nextCommand}\`\n`, "utf8");
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function gitHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}
