#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-evidence-handoff.cjs");
const handoffJsonPath = ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json";
const handoffMarkdownPath = ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md";
const mojibakePattern = createMojibakePattern();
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

assert.ok(fs.existsSync(path.join(root, handoffJsonPath)), "handoff JSON must be generated.");
assert.ok(fs.existsSync(path.join(root, handoffMarkdownPath)), "handoff Markdown must be generated.");
const handoff = readJson(handoffJsonPath);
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
assert.deepEqual(handoff.blockerIds, [
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]);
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
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
    "final-commercial-closure",
  ],
);
assert.ok(
  handoff.nextActionPlan.groups
    .find(group => group.id === "native-v8-target-evidence")
    .steps.some(step => step.kind === "manual-evidence" && /授权 Android 设备/.test(step.description)),
  "handoff nextActionPlan must expose Android authorization as a manual evidence requirement.",
);
assert.ok(
  !handoff.manualEvidenceBoundaries.some(item => item.id === "native-runtime-backend-dependencies"),
  "handoff must not keep native runtime dependencies as manual evidence when Puerts backend-v8 and JSC dependency gates are closed.",
);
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

assertBoundary("native-v8-target-evidence", {
  inputs: ["JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR"],
  platforms: ["windows", "android"],
  commands: ["npm run collect:native-v8-windows-target-evidence", "npm run collect:native-v8-android-device-evidence"],
  text: /sourceAudit|TS dispatch smoke|basketball-shoot|BasketballController\.onPointerPressed/,
});
const v8Boundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-v8-target-evidence");
assert.equal(
  v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.path,
  ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json",
);
assert.equal(v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.exists, true);
assert.equal(v8Boundary.bootstrap.targetEvidence.androidDeviceDiagnostics.reason, "no_authorized_android_device");
assert.equal(v8Boundary.bootstrap.targetEvidence.puertsBackend.ready, true);
assert.equal(v8Boundary.bootstrap.targetEvidence.puertsBackend.provider, "puerts-backend-v8");
assert.equal(v8Boundary.bootstrap.targetEvidence.puertsBackend.version, "13.6.233.17");
assert.equal(v8Boundary.bootstrap.targetEvidence.puertsBackend.noManualIncludeLibRequired, true);
assert.match(v8Boundary.bootstrap.targetEvidence.puertsBackend.backendRoot, /\.third_party_cache[\\/]puerts-backend-v8[\\/]v8_13\.6\.233\.17/);
assert.match(markdown, /android-device-diagnostics\.json/);
assert.match(markdown, /Puerts backend-v8/);
assert.match(markdown, /noManualIncludeLibRequired=true/);
assertV8TargetBootstrapSummary();
assertAndroidV8StagingSummary();
assertPreflightSuggestion("native-v8-target-evidence", {
  input: "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  expectedEvidenceFiles: ["windows.json", "android.json"],
  missingEvidenceFiles: ["android.json"],
});
assertBoundary("native-jsc-target-evidence", {
  inputs: ["JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR"],
  platforms: ["ios", "macos"],
  commands: ["npm run collect:native-jsc-ios-target-evidence", "npm run collect:native-jsc-macos-target-evidence"],
  text: /sourceAudit|runtimeBackend=javascriptcore|JavaScriptCore/,
});
const jscBoundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-jsc-target-evidence");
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
  text: /iOS physical-device|macOS target-machine|真实目标/,
});
const nativeTargetBoundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-target-platform-evidence");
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
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /doctor 摘要/);
assert.match(markdown, /Android runtime/);
assert.match(markdown, /targetArchitecture=arm64-v8a/);
assert.match(markdown, /授权 Android 设备/);
assert.match(markdown, /投递目录状态/);
assert.match(markdown, /windows\.json, android\.json/);
assert.match(markdown, /inputs-configured/);
assert.match(markdown, /下一步执行计划/);
assert.match(markdown, /final-evidence-next-actions\.ps1/);
assert.match(markdown, /sourceAudit\.collectedBy/);
assert.match(markdown, /sourceAudit\.collectorCommand/);
assert.match(markdown, /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /node tools\/native-jsc-target-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /node tools\/native-target-platform-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /sourceAudit\.startupLogSha256/);
assert.match(markdown, /native-v8-target-evidence -> manual-evidence/);
assert.doesNotMatch(markdown, /\| \|$/m, "handoff markdown tables must not render trailing empty columns.");

console.log("Commercial final evidence handoff regression passed.");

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

function assertV8TargetBootstrapSummary() {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-v8-target-evidence");
  assert.ok(boundary.bootstrap, "V8 target boundary must include bootstrap summary.");
  assert.ok(boundary.bootstrap.targetEvidence, "V8 target bootstrap summary must include target evidence.");
  assert.equal(typeof boundary.bootstrap.targetEvidence.androidApk.exists, "boolean");
  assert.equal(typeof boundary.bootstrap.targetEvidence.androidRuntimeArtifact.exists, "boolean");
  assert.equal(typeof boundary.bootstrap.targetEvidence.windowsRuntimeArtifact.exists, "boolean");
  assert.ok(Array.isArray(boundary.bootstrap.targetEvidence.authorizedAndroidDevices));
  assert.ok(boundary.bootstrap.targetEvidence.adbDeviceState, "V8 target bootstrap summary must include adb device state.");
  assert.match(boundary.bootstrap.targetEvidence.adbDeviceState.status, /^(authorized|unauthorized|offline|other-state|no-devices|adb-unavailable)$/);
  assert.ok(boundary.bootstrap.targetEvidence.adbDeviceState.recommendation.includes("Android"));
}

function assertAndroidV8StagingSummary() {
  const boundary = handoff.manualEvidenceBoundaries.find(item => item.id === "native-v8-target-evidence");
  const staging = boundary.bootstrap.targetEvidence.androidV8Staging;
  assert.ok(staging, "V8 target handoff must expose Android V8 staging summary.");
  assert.equal(staging.stagingProjectReady, true);
  assert.equal(staging.apkRuntimeEntry.path, "lib/arm64-v8a/libjsbradge_runtime.so");
  assert.equal(staging.apkRuntimeEntry.exists, true);
  assert.equal(staging.apkRuntimeEntry.matchesRuntimeArtifact, true);
  assert.deepEqual(staging.remainingEvidence, ["target-launch-log", "ts-dispatch-smoke"]);
  assert.match(markdown, /Android V8 staging ready/);
  assert.match(markdown, /APK runtime entry/);
  assert.match(markdown, /matchesRuntimeArtifact=true/);
  assert.match(markdown, /target-launch-log/);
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
