#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson(path.join(root, "package.json"));
const tool = path.join(root, "tools", "commercial-final-acceptance-report", "bootstrap-final-evidence-env.cjs");
const docPath = path.join(root, "docs", "project", "commercial-final-evidence-bootstrap.md");

assert.equal(
  packageJson.scripts["doctor:commercial-final-evidence"],
  "node tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-evidence-bootstrap"],
  "node tests/commercial-final-evidence-bootstrap-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-evidence-bootstrap/,
  "commercial gate must cover final evidence bootstrap.",
);
assert.ok(fs.existsSync(tool), "final evidence bootstrap tool must exist.");
assert.ok(fs.existsSync(docPath), "final evidence bootstrap Chinese doc must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-bootstrap-"));
const searchRoot = path.join(tmpRoot, "vendor");
const sdkRoot = path.join(searchRoot, "cocos-enhance-kit-2.0.0-v2.4.13", "cocos2d-x", "external");
const reportDir = path.join(tmpRoot, "reports");
const intakeRoot = path.join(tmpRoot, "final-evidence-intake");
createPartialV8Sdk(sdkRoot);

const result = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: searchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: reportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: intakeRoot,
  },
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, result.stderr || result.stdout);

const checkResult = childProcess.spawnSync(process.execPath, [tool, "--check"], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: searchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: reportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: intakeRoot,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const report = readJson(path.join(reportDir, "final-evidence-bootstrap.json"));
const markdown = fs.readFileSync(path.join(reportDir, "final-evidence-bootstrap.md"), "utf8");
const powershell = fs.readFileSync(path.join(reportDir, "final-evidence-env.ps1"), "utf8");
const nextActions = readJson(path.join(reportDir, "final-evidence-next-actions.json"));
const nextActionsMarkdown = fs.readFileSync(path.join(reportDir, "final-evidence-next-actions.md"), "utf8");
const nextActionsPowerShell = fs.readFileSync(path.join(reportDir, "final-evidence-next-actions.ps1"), "utf8");
const doc = fs.readFileSync(docPath, "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs");
assert.equal(report.canNotifyFinalAcceptance, false);
assert.deepEqual(report.dependencyRoots, [sdkRoot]);
assert.deepEqual(report.discoveryLimits.searchRoots, [searchRoot]);
assert.equal(report.discoveryLimits.maxDepth, 6);
assert.equal(report.discoveryLimits.maxEntries, 5000);
assert.ok(
  report.discoveryLimits.entriesVisited > 0 && report.discoveryLimits.entriesVisited <= report.discoveryLimits.maxEntries,
  "bootstrap discovery must report bounded filesystem traversal.",
);
assert.ok(
  report.dependencyRootSources.some(item =>
    item.root === sdkRoot &&
    item.source === "auto-discovered" &&
    item.searchRoot === searchRoot &&
    item.marker === "v8-android-arm64"
  ),
  "bootstrap must mark the discovered Cocos-style V8 SDK root as auto-discovered.",
);
assert.equal(report.suggestedEnvironment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS, sdkRoot);
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR, /native-v8-target-evidence[\\/]input/);
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR, /native-jsc-target-evidence[\\/]input/);
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR, /native-target-platform-evidence[\\/]input/);
assert.equal(report.dependencyScan.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.equal(report.dependencyScan.engines.v8.requiredTargets.windowsX64.dependencyStatus, "missing");
assert.equal(report.dependencyScan.engines.javascriptcore.commercialDependencyReady, false);
assert.equal(typeof report.targetEvidence.v8.adbDeviceState.adbAvailable, "boolean");
assert.match(report.targetEvidence.v8.adbDeviceState.status, /^(authorized|unauthorized|offline|other-state|no-devices|adb-unavailable)$/);
assert.ok(Array.isArray(report.targetEvidence.v8.adbDeviceState.authorizedDevices));
assert.ok(report.targetEvidence.v8.adbDeviceState.recommendation.includes("Android"));
assert.ok(
  report.missingExternalEvidence.some(item => item.includes("V8 Windows x64")),
  "bootstrap must keep Windows x64 V8 as external missing evidence.",
);
assert.ok(
  report.missingExternalEvidence.some(item => item.includes("JavaScriptCore")),
  "bootstrap must keep JavaScriptCore as external missing evidence.",
);
assert.ok(
  report.nextCommands.includes("npm run preflight:commercial-final-evidence-package"),
  "bootstrap must route back into preflight.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-v8-target-evidence"),
  "bootstrap must include aggregate V8 target evidence collection.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-jsc-target-evidence"),
  "bootstrap must include aggregate JSC target evidence collection.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-target-platform-evidence"),
  "bootstrap must include aggregate native target evidence collection.",
);
assert.equal(report.generatedFiles.nextActionsJson, path.relative(root, path.join(reportDir, "final-evidence-next-actions.json")).replace(/\\/g, "/"));
assert.equal(report.generatedFiles.nextActionsMarkdown, path.relative(root, path.join(reportDir, "final-evidence-next-actions.md")).replace(/\\/g, "/"));
assert.equal(report.generatedFiles.nextActionsPowerShell, path.relative(root, path.join(reportDir, "final-evidence-next-actions.ps1")).replace(/\\/g, "/"));
assert.equal(nextActions.schemaVersion, 1);
assert.equal(nextActions.generatedBy, "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs");
assert.equal(nextActions.canNotifyFinalAcceptance, false);
assert.ok(
  nextActions.claimBoundary.includes("所有阻断项闭合前不能通知最终验收"),
  "next actions must keep the final claim boundary explicit.",
);
assert.deepEqual(
  nextActions.groups.map(group => group.id),
  [
    "native-runtime-backend-dependencies",
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
    "final-commercial-closure",
  ],
);
const v8NextAction = nextActions.groups.find(group => group.id === "native-v8-target-evidence");
assert.ok(v8NextAction.steps.some(step => step.kind === "manual-evidence" && /windows\.json/.test(step.description)));
assert.ok(v8NextAction.steps.some(step => step.kind === "manual-evidence" && /android\.json/.test(step.description)));
assert.ok(v8NextAction.steps.some(step => step.kind === "manual-evidence" && /Android adb 状态/.test(step.description)));
assert.ok(v8NextAction.steps.some(step => step.kind === "run-command" && step.command === "npm run validate:native-v8-target-evidence-closed"));
const dependencyNextAction = nextActions.groups.find(group => group.id === "native-runtime-backend-dependencies");
assert.ok(dependencyNextAction.steps.some(step => step.kind === "manual-evidence" && /V8 Windows x64 SDK/.test(step.description)));
assert.ok(dependencyNextAction.steps.some(step => step.kind === "manual-evidence" && /JavaScriptCore SDK/.test(step.description)));
assert.match(nextActionsMarkdown, /最终商业证据下一步执行计划/);
assert.match(nextActionsMarkdown, /不能通知最终验收/);
assert.match(nextActionsMarkdown, /授权 Android 设备/);
assert.match(nextActionsPowerShell, /Invoke-CommercialFinalEvidenceNextAction/);
assert.match(nextActionsPowerShell, /param\(\[switch\]\$RunChecks\)/);
assert.match(nextActionsPowerShell, /if \(\$RunChecks\)/);
assert.match(nextActionsPowerShell, /\[command\]/);
assert.match(nextActionsPowerShell, /\[manual\]/);
assert.match(nextActionsPowerShell, /\$env:JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(nextActionsPowerShell, /npm run doctor:commercial-final-evidence/);
assert.match(nextActionsPowerShell, /npm run preflight:commercial-final-evidence-package/);
const nextActionsPowerShellRun = childProcess.spawnSync("powershell", [
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  path.join(reportDir, "final-evidence-next-actions.ps1"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(nextActionsPowerShellRun.status, 0, nextActionsPowerShellRun.stderr || nextActionsPowerShellRun.stdout);
assert.match(nextActionsPowerShellRun.stdout, /\[manual\]/);
assert.match(nextActionsPowerShellRun.stdout, /\[command\] npm run preflight:commercial-final-evidence-package/);
assert.doesNotMatch(
  `${nextActionsPowerShellRun.stdout}\n${nextActionsPowerShellRun.stderr}`,
  /Native runtime backend dependency report generated/,
  "next-actions PowerShell default mode must not execute collection or validation commands.",
);
assert.equal(report.evidenceIntakeScaffold.root, intakeRoot);
assert.deepEqual(
  report.evidenceIntakeScaffold.groups.map(group => group.id),
  [
    "native-runtime-backend-dependencies",
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ],
);
const v8Scaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === "native-v8-target-evidence");
assert.equal(v8Scaffold.inputEnv, "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR");
assert.deepEqual(v8Scaffold.expectedEvidenceFiles, ["windows.json", "android.json"]);
assert.ok(v8Scaffold.requiredSignals.includes("runtimeBackend=v8"));
assert.ok(v8Scaffold.requiredSignals.includes("BasketballController.onPointerPressed"));
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.collectedBy"));
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.collectorCommand"));
assert.ok(
  v8Scaffold.requiredSignals.some(signal => /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/.test(signal)),
  "V8 scaffold must show the exact collector command prefix.",
);
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.startupLogSha256"));
for (const id of [
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]) {
  const scaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === id);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.collectedBy"), `${id} must require collector source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.collectorCommand"), `${id} must require exact collector command source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.artifactSha256"), `${id} must require artifact source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.startupLogSha256"), `${id} must require startup log source audit.`);
}
const v8InputDir = path.join(intakeRoot, "native-v8-target-evidence", "input");
const v8ReadmePath = path.join(v8InputDir, "README.md");
const v8ManifestPath = path.join(v8InputDir, "_intake", "evidence-intake-manifest.json");
assert.ok(fs.existsSync(v8ReadmePath), "doctor must create a V8 target evidence intake README.");
assert.ok(fs.existsSync(v8ManifestPath), "doctor must create a V8 target evidence intake manifest outside top-level JSON scan.");
assert.deepEqual(
  fs.readdirSync(v8InputDir).filter(entry => entry.endsWith(".json")),
  [],
  "doctor must not place scaffold JSON at the top level of validator input directories.",
);
const v8Readme = fs.readFileSync(v8ReadmePath, "utf8");
const v8Manifest = readJson(v8ManifestPath);
assert.match(v8Readme, /native-v8-target-evidence/);
assert.match(v8Readme, /windows\.json/);
assert.match(v8Readme, /android\.json/);
assert.match(v8Readme, /runtimeBackend=v8/);
assert.match(v8Readme, /BasketballController\.onPointerPressed/);
assert.match(v8Readme, /sourceAudit\.collectedBy/);
assert.match(v8Readme, /sourceAudit\.collectorCommand/);
assert.match(v8Readme, /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/);
assert.match(v8Readme, /sourceAudit\.startupLogSha256/);
assert.equal(v8Manifest.schemaVersion, 1);
assert.equal(v8Manifest.templateOnly, true);
assert.equal(v8Manifest.inputEnv, "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR");
assert.deepEqual(v8Manifest.expectedEvidenceFiles, ["windows.json", "android.json"]);
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.collectedBy"));
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.collectorCommand"));
assert.ok(
  v8Manifest.requiredSignals.some(signal => /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/.test(signal)),
  "V8 intake manifest must show the exact collector command prefix.",
);
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.startupLogSha256"));
for (const group of report.evidenceIntakeScaffold.groups) {
  assert.ok(fs.existsSync(group.readmePath), `${group.id} README must exist.`);
  assert.ok(fs.existsSync(group.manifestPath), `${group.id} intake manifest must exist.`);
}

assert.match(powershell, /\$env:JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(powershell, /\$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(powershell, /New-Item -ItemType Directory -Force/);
assert.match(markdown, /最终商业证据准备报告/);
assert.match(markdown, /不能通知最终验收/);
assert.match(markdown, /V8 Windows x64/);
assert.match(markdown, /JavaScriptCore/);
assert.match(doc, /最终商业证据准备/);
assert.match(doc, /doctor:commercial-final-evidence/);
assert.match(doc, /final-evidence-env\.ps1/);
assert.match(doc, /final-evidence-next-actions\.ps1/);
assert.match(doc, /证据投递脚手架/);
assert.match(doc, /JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT/);
assert.doesNotMatch(`${markdown}\n${nextActionsMarkdown}\n${doc}`, /鏈|閿|涓嶅緱|鍟嗕笟/);
assert.doesNotMatch(`${markdown}\n${doc}`, /MVP|demo|可以通知最终验收/);

const crowdedTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-crowded-"));
const crowdedSearchRoot = path.join(crowdedTmpRoot, "vendor");
const crowdedSdkRoot = path.join(
  crowdedSearchRoot,
  "zz-cocos-enhance-kit-2.0.0-v2.4.13",
  "cocos-enhance-kit-2.0.0-v2.4.13",
  "cocos2d-x",
  "external",
);
const crowdedReportDir = path.join(crowdedTmpRoot, "reports");
const crowdedIntakeRoot = path.join(crowdedTmpRoot, "intake");
for (let index = 0; index < 80; index += 1) {
  fs.mkdirSync(path.join(crowdedSearchRoot, `aaa-unrelated-${String(index).padStart(2, "0")}`, "deep", "tree"), { recursive: true });
}
createPartialV8Sdk(crowdedSdkRoot);

const crowdedResult = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: crowdedSearchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: crowdedReportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: crowdedIntakeRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES: "20",
  },
});
if (crowdedResult.stdout) process.stdout.write(crowdedResult.stdout);
if (crowdedResult.stderr) process.stderr.write(crowdedResult.stderr);
assert.equal(crowdedResult.status, 0, crowdedResult.stderr || crowdedResult.stdout);
const crowdedReport = readJson(path.join(crowdedReportDir, "final-evidence-bootstrap.json"));
assert.deepEqual(crowdedReport.dependencyRoots, [crowdedSdkRoot]);
assert.ok(
  crowdedReport.dependencyRootSources.some(item =>
    item.root === crowdedSdkRoot &&
    item.source === "auto-discovered" &&
    item.searchRoot === crowdedSearchRoot &&
    item.marker === "v8-android-arm64"
  ),
  "bootstrap must prioritize common Cocos SDK layouts before generic traversal exhausts the directory budget.",
);
assert.ok(
  crowdedReport.discoveryLimits.entriesVisited <= crowdedReport.discoveryLimits.maxEntries,
  "prioritized discovery must still respect the configured directory budget.",
);

const multiRootTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-multiroot-"));
const unrelatedSearchRoot = path.join(multiRootTmpRoot, "unrelated");
const validSearchRoot = path.join(multiRootTmpRoot, "valid");
const multiRootSdkRoot = path.join(validSearchRoot, "cocos-enhance-kit", "cocos2d-x", "external");
const multiRootReportDir = path.join(multiRootTmpRoot, "reports");
const multiRootIntakeRoot = path.join(multiRootTmpRoot, "intake");
for (let index = 0; index < 80; index += 1) {
  fs.mkdirSync(path.join(unrelatedSearchRoot, `unrelated-${String(index).padStart(2, "0")}`, "deep", "tree"), { recursive: true });
}
createPartialV8Sdk(multiRootSdkRoot);
const multiRootResult = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: [unrelatedSearchRoot, validSearchRoot].join(path.delimiter),
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: multiRootReportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: multiRootIntakeRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES: "20",
  },
});
if (multiRootResult.stdout) process.stdout.write(multiRootResult.stdout);
if (multiRootResult.stderr) process.stderr.write(multiRootResult.stderr);
assert.equal(multiRootResult.status, 0, multiRootResult.stderr || multiRootResult.stdout);
const multiRootReport = readJson(path.join(multiRootReportDir, "final-evidence-bootstrap.json"));
const multiRootNextActions = readJson(path.join(multiRootReportDir, "final-evidence-next-actions.json"));
assert.deepEqual(multiRootReport.dependencyRoots, [multiRootSdkRoot]);
assert.deepEqual(
  multiRootReport.discoveryLimits.searchRootReports.map(item => item.root),
  [unrelatedSearchRoot, validSearchRoot],
);
assert.equal(multiRootReport.discoveryLimits.searchRootReports[0].truncated, true);
assert.equal(multiRootReport.discoveryLimits.searchRootReports[1].truncated, false);
assert.equal(multiRootReport.discoveryGuidance.searchComplete, false);
assert.deepEqual(multiRootReport.discoveryGuidance.truncatedSearchRoots, [unrelatedSearchRoot]);
assert.equal(
  multiRootReport.discoveryGuidance.env,
  "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS",
);
assert.match(multiRootReport.discoveryGuidance.recommendation, /显式搜索根/);
assert.ok(
  multiRootNextActions.groups
    .find(group => group.id === "native-runtime-backend-dependencies")
    .steps.some(step => step.kind === "manual-evidence" && /JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS/.test(step.description)),
  "next actions must tell the user how to remove truncated SDK discovery ambiguity.",
);

console.log("Commercial final evidence bootstrap regression passed.");

function createPartialV8Sdk(base) {
  const androidInclude = path.join(base, "android", "arm64-v8a", "include", "v8");
  const androidLib = path.join(base, "android", "arm64-v8a", "v8");
  const win32Include = path.join(base, "win32", "include", "v8");
  const win32Lib = path.join(base, "win32", "libs");
  fs.mkdirSync(path.join(androidInclude, "libplatform"), { recursive: true });
  fs.mkdirSync(androidLib, { recursive: true });
  fs.mkdirSync(path.join(win32Include, "libplatform"), { recursive: true });
  fs.mkdirSync(win32Lib, { recursive: true });
  fs.writeFileSync(path.join(androidInclude, "v8.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(androidInclude, "libplatform", "libplatform.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(win32Include, "v8.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(win32Include, "libplatform", "libplatform.h"), "/* fixture */\n", "utf8");
  writeArElfFixture(path.join(androidLib, "libv8_monolith.a"), 0xb7);
  writeCoffArchiveFixture(path.join(win32Lib, "v8.dll.lib"), 0x14c);
}

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  writeArchive(file, "v8.o/           ", elf);
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  writeArchive(file, "v8.obj/         ", coff);
}

function writeArchive(file, name, data) {
  const header = Buffer.alloc(60, " ");
  Buffer.from(name).copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(data.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, data]));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
