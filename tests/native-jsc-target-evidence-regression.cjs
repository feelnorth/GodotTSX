#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const currentHead = gitHead();
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "native-jsc-target-evidence", "validate-evidence.cjs");
const collector = path.join(root, "tools", "native-jsc-target-evidence", "collect-evidence.cjs");
const strictGate = path.join(root, "tools", "native-jsc-target-evidence", "assert-evidence-closed.cjs");
const packagedExecutableHelper = path.join(root, "tools", "packaged-executable-evidence.cjs");
const sourceAuditHelper = path.join(root, "tools", "evidence-source-audit", "source-audit.cjs");
const templateJsonPath = "docs/project/native-jsc-target-evidence-template.json";
const templateMarkdownPath = "docs/project/native-jsc-target-evidence.md";
const reportJsonPath = ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json";
const templateCheckReportJsonPath = ".generated-checks/native-jsc-target-evidence/template-check/native-jsc-target-evidence-report.json";

assert.equal(packageJson.scripts["collect:native-jsc-target-evidence"], "node tools/native-jsc-target-evidence/collect-evidence.cjs");
assert.equal(packageJson.scripts["validate:native-jsc-target-evidence"], "node tools/native-jsc-target-evidence/validate-evidence.cjs");
assert.equal(packageJson.scripts["validate:native-jsc-target-evidence-closed"], "node tools/native-jsc-target-evidence/assert-evidence-closed.cjs");
assert.equal(
  packageJson.scripts["test:native-jsc-target-evidence"],
  "node tools/native-jsc-target-evidence/validate-evidence.cjs --template-check && npm run test:native-jsc-apple-export-toolchain && node tests/native-jsc-target-evidence-regression.cjs && node tests/native-jsc-target-evidence-strict-regression.cjs && node tests/native-jsc-target-runner-regression.cjs",
);
assert.equal(
  packageJson.scripts["test:native-jsc-apple-export-toolchain"],
  "node tests/native-jsc-apple-export-toolchain-regression.cjs",
);
assert.ok(fs.existsSync(validator), "native JSC target evidence validator must exist.");
assert.ok(fs.existsSync(collector), "native JSC target evidence collector must exist.");
assert.ok(fs.existsSync(strictGate), "native JSC target strict gate must exist.");
assert.ok(fs.existsSync(path.join(root, templateJsonPath)), "native JSC target evidence JSON template must exist.");
assert.ok(fs.existsSync(path.join(root, templateMarkdownPath)), "native JSC target evidence documentation must exist.");
const templateMarkdown = fs.readFileSync(path.join(root, templateMarkdownPath), "utf8");
assert.match(templateMarkdown, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(templateMarkdown, /不能依赖默认 `macos-inspect` 路径冒充目标机启动证据/);

const validatorSource = fs.readFileSync(validator, "utf8");
assert.doesNotMatch(
  validatorSource,
  /Native JSC target evidence validation failed|must contain an arm64|must contain a universal| expected .* got /i,
  "JSC 目标证据验证器的用户可见失败诊断必须使用中文。",
);
for (const [helperPath, label] of [
  [packagedExecutableHelper, "packagedExecutable 证据 helper"],
  [sourceAuditHelper, "sourceAudit 证据 helper"],
]) {
  assert.doesNotMatch(
    fs.readFileSync(helperPath, "utf8"),
    /must be|must contain|expected .* got|does not match|is required|unsupported_zip_compression/i,
    `${label} 的用户可见失败诊断必须使用中文。`,
  );
}

const template = readJson(templateJsonPath);
assert.equal(template.schemaVersion, 1);
assert.equal(template.templateOnly, true);
assert.deepEqual(template.platformsRequiredForJscClosure, ["ios", "macos"]);
assert.ok(template.requiredFields.includes("startupDiagnostics.runtimeBackend.engine"));
assert.ok(template.requiredFields.includes("tsDispatchSmoke.observedTsHandler"));
assert.ok(template.requiredFields.includes("startupDiagnostics.dispatcherBackend"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.dispatcherContract"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.objectStore"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.target"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.result"));
assert.ok(template.requiredFields.includes("packagedExecutable.path"));
assert.ok(template.requiredFields.includes("packagedExecutable.sha256"));
assert.ok(template.requiredFields.includes("packagedExecutable.sizeBytes"));
assert.ok(template.requiredFields.includes("packagedExecutable.architectures"));
assert.ok(template.requiredFields.includes("sourceAudit.sourceCommit"));

const templateCheckSentinel = {
  schemaVersion: 1,
  generatedBy: "tests/native-jsc-target-evidence-regression.cjs",
  sentinel: "template-check-must-not-overwrite-current-report",
};
const currentReportPath = path.join(root, reportJsonPath);
const previousCurrentReport = readOptionalFile(currentReportPath);
writeJson(currentReportPath, templateCheckSentinel);
const templateResult = childProcess.spawnSync(process.execPath, [validator, "--template-check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(templateResult.status, 0, templateResult.stderr || templateResult.stdout);
assert.deepEqual(
  readJson(reportJsonPath),
  templateCheckSentinel,
  "template-check must not overwrite the current JSC target evidence report.",
);
const templateReport = readJson(templateCheckReportJsonPath);
assert.equal(templateReport.finalJscTargetEvidenceClosed, false);
assert.equal(templateReport.platforms.ios.closed, false);
assert.equal(templateReport.platforms.macos.closed, false);
restoreOptionalFile(currentReportPath, previousCurrentReport);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-jsc-target-evidence-"));
const testReportDir = path.join(tmpRoot, "reports");
const testReportJsonPath = path.join(testReportDir, "native-jsc-target-evidence-report.json");
const evidenceDir = path.join(tmpRoot, "evidence");
const logsDir = path.join(tmpRoot, "logs");
fs.mkdirSync(evidenceDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });

const iosArtifact = path.join(tmpRoot, "JsBradge.ipa");
const macosArtifact = path.join(tmpRoot, "JsBradge.zip");
writeZipFixture(iosArtifact, [["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)]]);
writeZipFixture(macosArtifact, [["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])]]);
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-typed-binding";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const typedBindingSmokeLine = "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok";
const iosLog = path.join(logsDir, "ios-jsc-startup.log");
const macosLog = path.join(logsDir, "macos-jsc-startup.log");
fs.writeFileSync(iosLog, `${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");
fs.writeFileSync(macosLog, `${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");

for (const [platform, artifact, logPath, model, osVersion, runnerName] of [
  ["ios", iosArtifact, iosLog, "iPhone JSC fixture", "iOS 18.0", "macOS runner fixture"],
  ["macos", macosArtifact, macosLog, "Mac JSC fixture", "macOS 15.0", "macOS runner fixture"],
]) {
  const result = childProcess.spawnSync(process.execPath, [
    collector,
    "--platform", platform,
    "--artifact", artifact,
    "--startup-log", logPath,
    "--device-model", model,
    "--os-version", osVersion,
    "--runner", runnerName,
    ...targetLaunchArgs(platform),
    "--output-dir", evidenceDir,
  ], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
writeJson(path.join(evidenceDir, "_diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tests/native-jsc-target-evidence-regression.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "ios-jsc-target-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tools/native-jsc-target-evidence/collect-ios-target-evidence.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "macos-jsc-target-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tools/native-jsc-target-evidence/collect-macos-target-evidence.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "evidence-intake-manifest.json"), {
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
  inputs: [],
});

const iosEvidence = readJsonFrom(path.join(evidenceDir, "ios.json"));
const macosEvidence = readJsonFrom(path.join(evidenceDir, "macos.json"));
assert.equal(iosEvidence.sourceAudit.schemaVersion, 1);
assert.equal(iosEvidence.sourceAudit.collectedBy, "tools/native-jsc-target-evidence/collect-evidence.cjs");
assert.equal(iosEvidence.sourceAudit.artifactSha256, sha256File(iosArtifact));
assert.equal(iosEvidence.sourceAudit.startupLogSha256, sha256File(iosLog));
assert.equal(iosEvidence.sourceAudit.sourceCommit, currentHead);
assert.match(iosEvidence.sourceAudit.collectorCommand, /collect-evidence\.cjs/);
assert.deepEqual(iosEvidence.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-ios-jsc-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 120000,
});
assert.equal(iosEvidence.packagedExecutable.path, "Payload/JsBradge.app/JsBradge");
assert.deepEqual(iosEvidence.packagedExecutable.architectures, ["arm64"]);
assert.equal(iosEvidence.typedBindingSmoke.ok, true);
assert.equal(iosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(iosEvidence.typedBindingSmoke.objectStore, "ok");
assert.equal(iosEvidence.typedBindingSmoke.target, "BasketballController");
assert.equal(iosEvidence.typedBindingSmoke.result, "ok");
assert.equal(macosEvidence.sourceAudit.collectedBy, "tools/native-jsc-target-evidence/collect-evidence.cjs");
assert.equal(macosEvidence.sourceAudit.artifactSha256, sha256File(macosArtifact));
assert.equal(macosEvidence.sourceAudit.startupLogSha256, sha256File(macosLog));
assert.equal(macosEvidence.sourceAudit.sourceCommit, currentHead);
assert.deepEqual(macosEvidence.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-macos-jsc-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 60000,
});
assert.equal(macosEvidence.packagedExecutable.path, "JsBradge.app/Contents/MacOS/JsBradge");
assert.deepEqual(macosEvidence.packagedExecutable.architectures, ["x64", "arm64"]);
assert.equal(macosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");

const validationResult = childProcess.spawnSync(process.execPath, [validator, evidenceDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);
const report = readJsonFrom(testReportJsonPath);
assert.equal(report.finalJscTargetEvidenceClosed, true);
assert.equal(report.platforms.ios.closed, true);
assert.equal(report.platforms.ios.startupDiagnostics.runtimeBackend.engine, "javascriptcore");
assert.equal(report.platforms.ios.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.ios.targetArchitecture, "arm64");
assert.equal(report.platforms.ios.sourceAudit.collectedBy, "tools/native-jsc-target-evidence/collect-evidence.cjs");
assert.equal(report.platforms.ios.sourceAudit.sourceCommit, currentHead);
assert.equal(report.platforms.ios.packagedExecutable.path, "Payload/JsBradge.app/JsBradge");
assert.deepEqual(report.platforms.ios.packagedExecutable.architectures, ["arm64"]);
assert.equal(report.platforms.ios.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(report.platforms.ios.typedBindingSmoke.objectStore, "ok");
assert.equal(report.platforms.ios.typedBindingSmoke.target, "BasketballController");
assert.equal(report.platforms.ios.typedBindingSmoke.result, "ok");
assert.equal(report.platforms.macos.closed, true);
assert.equal(report.platforms.macos.startupDiagnostics.runtimeBackend.engine, "javascriptcore");
assert.equal(report.platforms.macos.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.macos.targetArchitecture, "universal");
assert.equal(report.platforms.macos.sourceAudit.startupLogSha256, sha256File(macosLog));
assert.equal(report.platforms.macos.sourceAudit.sourceCommit, currentHead);
assert.equal(report.platforms.macos.packagedExecutable.path, "JsBradge.app/Contents/MacOS/JsBradge");
assert.deepEqual(report.platforms.macos.packagedExecutable.architectures, ["x64", "arm64"]);
assert.equal(report.platforms.macos.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.deepEqual(report.evidenceInputs, [
  path.join(evidenceDir, "ios.json").replace(/\\/g, "/"),
  path.join(evidenceDir, "macos.json").replace(/\\/g, "/"),
].map(filePath => path.relative(root, filePath).replace(/\\/g, "/")));

assertJscCommercialDeviceRejected("iOS simulator-only evidence cannot close JSC target validation", {
  ...iosEvidence,
  manualDevice: {
    ...iosEvidence.manualDevice,
    deviceKind: "simulator-only",
  },
});
assertJscCommercialDeviceRejected("headless evidence cannot close JSC target validation", {
  ...macosEvidence,
  manualDevice: {
    ...macosEvidence.manualDevice,
    deviceKind: "headless",
  },
});
assertJscCommercialDeviceRejected("static-only evidence cannot close JSC target validation", {
  ...macosEvidence,
  manualDevice: {
    ...macosEvidence.manualDevice,
    deviceKind: "static-only",
  },
});

const macosInspectLaunchEvidence = {
  ...macosEvidence,
  targetLaunch: {
    ...macosEvidence.targetLaunch,
    command: path.join(tmpRoot, "macos-inspect", "JsBradge.app", "Contents", "MacOS", "JsBradge"),
  },
};
const macosInspectLaunchPath = path.join(tmpRoot, "macos-inspect-jsc-target-launch.json");
writeJson(macosInspectLaunchPath, macosInspectLaunchEvidence);
const macosInspectLaunchResult = childProcess.spawnSync(process.execPath, [validator, macosInspectLaunchPath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(macosInspectLaunchResult.status, 0, "JSC validator must reject macOS macos-inspect targetLaunch evidence.");
assert.match(`${macosInspectLaunchResult.stdout}\n${macosInspectLaunchResult.stderr}`, /macos-inspect/);

const missingAudit = { ...iosEvidence };
delete missingAudit.sourceAudit;
const missingAuditPath = path.join(tmpRoot, "missing-jsc-source-audit.json");
fs.writeFileSync(missingAuditPath, `${JSON.stringify(missingAudit, null, 2)}\n`, "utf8");
const missingAuditResult = childProcess.spawnSync(process.execPath, [validator, missingAuditPath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(missingAuditResult.status, 0, "JSC validator must reject evidence without sourceAudit.");

const mismatchedAuditPath = path.join(tmpRoot, "mismatched-jsc-source-audit.json");
fs.writeFileSync(mismatchedAuditPath, `${JSON.stringify({
  ...iosEvidence,
  sourceAudit: {
    ...iosEvidence.sourceAudit,
    startupLogSha256: "0".repeat(64),
  },
}, null, 2)}\n`, "utf8");
const mismatchedAuditResult = childProcess.spawnSync(process.execPath, [validator, mismatchedAuditPath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(mismatchedAuditResult.status, 0, "JSC validator must reject mismatched sourceAudit startupLogSha256.");

const mismatchedCommitPath = path.join(tmpRoot, "mismatched-jsc-source-commit.json");
fs.writeFileSync(mismatchedCommitPath, `${JSON.stringify({
  ...iosEvidence,
  sourceAudit: {
    ...iosEvidence.sourceAudit,
    sourceCommit: "0".repeat(40),
  },
}, null, 2)}\n`, "utf8");
const mismatchedCommitResult = childProcess.spawnSync(process.execPath, [validator, mismatchedCommitPath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(mismatchedCommitResult.status, 0, "JSC validator must reject sourceAudit from a different commit.");

const missingExecutableEvidence = { ...iosEvidence };
delete missingExecutableEvidence.packagedExecutable;
const missingExecutablePath = path.join(tmpRoot, "missing-jsc-packaged-executable.json");
fs.writeFileSync(missingExecutablePath, `${JSON.stringify(missingExecutableEvidence, null, 2)}\n`, "utf8");
const missingExecutableResult = childProcess.spawnSync(process.execPath, [validator, missingExecutablePath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(missingExecutableResult.status, 0, "JSC validator must reject evidence without packagedExecutable.");

const mismatchedExecutablePath = path.join(tmpRoot, "mismatched-jsc-packaged-executable.json");
fs.writeFileSync(mismatchedExecutablePath, `${JSON.stringify({
  ...iosEvidence,
  packagedExecutable: {
    ...iosEvidence.packagedExecutable,
    sha256: "0".repeat(64),
  },
}, null, 2)}\n`, "utf8");
const mismatchedExecutableResult = childProcess.spawnSync(process.execPath, [validator, mismatchedExecutablePath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(mismatchedExecutableResult.status, 0, "JSC validator must reject mismatched packagedExecutable sha256.");

const missingDispatcherEvidence = {
  ...iosEvidence,
  startupDiagnostics: {
    ...iosEvidence.startupDiagnostics,
  },
};
delete missingDispatcherEvidence.startupDiagnostics.dispatcherBackend;
const missingDispatcherPath = path.join(tmpRoot, "missing-jsc-dispatcher-backend.json");
fs.writeFileSync(missingDispatcherPath, `${JSON.stringify(missingDispatcherEvidence, null, 2)}\n`, "utf8");
const missingDispatcherResult = childProcess.spawnSync(process.execPath, [validator, missingDispatcherPath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(missingDispatcherResult.status, 0, "JSC validator must reject evidence without startupDiagnostics.dispatcherBackend=native-typed-binding.");

const missingTypedBindingSmoke = { ...iosEvidence };
delete missingTypedBindingSmoke.typedBindingSmoke;
const missingTypedBindingSmokePath = path.join(tmpRoot, "missing-jsc-typed-binding-smoke.json");
fs.writeFileSync(missingTypedBindingSmokePath, `${JSON.stringify(missingTypedBindingSmoke, null, 2)}\n`, "utf8");
const missingTypedBindingSmokeEvidenceResult = childProcess.spawnSync(process.execPath, [validator, missingTypedBindingSmokePath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(missingTypedBindingSmokeEvidenceResult.status, 0, "JSC validator must reject evidence without typedBindingSmoke.");

const wrongTypedBindingSmokePath = path.join(tmpRoot, "wrong-jsc-typed-binding-smoke.json");
fs.writeFileSync(wrongTypedBindingSmokePath, `${JSON.stringify({
  ...iosEvidence,
  typedBindingSmoke: {
    ok: true,
    dispatcherContract: "gd-reference",
    objectStore: "ok",
    target: "BasketballController",
    result: "ok",
  },
}, null, 2)}\n`, "utf8");
const wrongTypedBindingSmokeEvidenceResult = childProcess.spawnSync(process.execPath, [validator, wrongTypedBindingSmokePath], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
  },
});
assert.notEqual(wrongTypedBindingSmokeEvidenceResult.status, 0, "JSC validator must reject typedBindingSmoke that is not native-typed-binding.");

const looseDispatcherLog = path.join(logsDir, "jsc-startup-without-dispatcher.log");
fs.writeFileSync(looseDispatcherLog, "[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js\n", "utf8");
const looseDispatcherResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", looseDispatcherLog,
  "--device-model", "iPhone JSC fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "loose-dispatcher-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(looseDispatcherResult.status, 0, "JSC collector must reject startup logs without dispatcherBackend=native-typed-binding.");
assert.match(`${looseDispatcherResult.stdout}\n${looseDispatcherResult.stderr}`, /dispatcherBackend=native-typed-binding/);

const badLog = path.join(logsDir, "quickjs-startup.log");
fs.writeFileSync(badLog, "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js\n", "utf8");
const badResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", badLog,
  "--device-model", "iPhone JSC fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badResult.status, 0, "collector must reject non-JavaScriptCore startup logs.");
assert.match(`${badResult.stdout}\n${badResult.stderr}`, /javascriptcore|TS dispatch smoke/i);

const wrongSmokeLog = path.join(logsDir, "wrong-smoke.log");
fs.writeFileSync(wrongSmokeLog, `${startupSummaryLine}\n[jsbradge-ts-dispatch-smoke] ok=true event=ui-click handler=OtherController.onClick\n`, "utf8");
const wrongSmokeResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", wrongSmokeLog,
  "--device-model", "iPhone JSC fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "wrong-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(wrongSmokeResult.status, 0, "collector must reject non-basketball TS dispatch smoke.");
assert.match(`${wrongSmokeResult.stdout}\n${wrongSmokeResult.stderr}`, /BasketballController\.onPointerPressed|basketball-shoot/i);

const missingTypedBindingSmokeLog = path.join(logsDir, "missing-typed-binding-smoke.log");
fs.writeFileSync(missingTypedBindingSmokeLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");
const missingTypedBindingSmokeLogResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", missingTypedBindingSmokeLog,
  "--device-model", "iPhone JSC fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "missing-typed-binding-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingTypedBindingSmokeLogResult.status, 0, "collector must reject startup logs without native typed binding smoke.");
assert.match(`${missingTypedBindingSmokeLogResult.stdout}\n${missingTypedBindingSmokeLogResult.stderr}`, /typed binding smoke|typedBindingSmoke/i);

const wrongTypedBindingSmokeLog = path.join(logsDir, "wrong-typed-binding-smoke.log");
fs.writeFileSync(wrongTypedBindingSmokeLog, `${startupSummaryLine}\n${tsSmokeLine}\n[jsbradge-typed-binding-smoke] ok=true dispatcherContract=gd-reference objectStore=ok target=BasketballController result=ok\n`, "utf8");
const wrongTypedBindingSmokeLogResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", wrongTypedBindingSmokeLog,
  "--device-model", "iPhone JSC fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "wrong-typed-binding-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(wrongTypedBindingSmokeLogResult.status, 0, "collector must reject typed binding smoke that is not native-typed-binding.");
assert.match(`${wrongTypedBindingSmokeLogResult.stdout}\n${wrongTypedBindingSmokeLogResult.stderr}`, /native-typed-binding|objectStore=ok/i);

console.log("原生 JSC 目标证据回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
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

function assertJscCommercialDeviceRejected(label, candidate) {
  const candidatePath = path.join(tmpRoot, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
  writeJson(candidatePath, candidate);
  const result = childProcess.spawnSync(process.execPath, [validator, candidatePath], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
    },
  });
  assert.notEqual(result.status, 0, label);
  assert.match(
    `${result.stdout}\n${result.stderr}`,
    /不能作为 JSC 商业目标机验收/,
    `${label} 必须输出明确的 JSC 商业目标机拒绝原因。`,
  );
}

function targetLaunchArgs(platform) {
  return [
    "--target-launch-command", process.execPath,
    "--target-launch-arg", `--jsbradge-${platform}-jsc-target-fixture`,
    "--target-launch-cwd", tmpRoot,
    "--target-launch-timeout-ms", platform === "ios" ? "120000" : "60000",
  ];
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
