#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-android-v8-target-evidence-transfer.cjs");
const runbookPath = path.join(root, "docs", "project", "commercial-final-evidence-runbook.md");
const defaultTransferManifestPath = path.join(
  root,
  ".generated-checks",
  "commercial-final-acceptance",
  "android-v8-target-evidence-transfer",
  "android-v8-target-evidence-transfer-manifest.json",
);
const currentHead = gitHead();
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-android-v8-evidence-transfer-"));
const mojibakePattern = createVisibleMojibakePattern();
const runbook = fs.readFileSync(runbookPath, "utf8");

assert.equal(
  packageJson.scripts["generate:commercial-final-android-v8-evidence-transfer"],
  "node tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-android-v8-evidence-transfer"],
  "node tests/commercial-final-android-v8-evidence-transfer-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-android-v8-evidence-transfer/,
  "商业总门禁必须覆盖 Android V8 目标证据交接包。",
);
assert.ok(fs.existsSync(generator), "必须提供 Android V8 目标证据交接包生成器。");

const defaultResult = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: envWithout("JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TRANSFER_DIR"),
});
if (defaultResult.stdout) process.stdout.write(defaultResult.stdout);
if (defaultResult.stderr) process.stderr.write(defaultResult.stderr);
assert.equal(defaultResult.status, 0, defaultResult.stderr || defaultResult.stdout);

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TRANSFER_DIR: outputDir,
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
    JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TRANSFER_DIR: outputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const manifestPath = path.join(outputDir, "android-v8-target-evidence-transfer-manifest.json");
const readmePath = path.join(outputDir, "README.md");
assert.ok(fs.existsSync(manifestPath), "交接包必须生成 manifest。");
assert.ok(fs.existsSync(readmePath), "交接包必须生成中文 README。");

const manifest = readJson(manifestPath);
const readme = fs.readFileSync(readmePath, "utf8");
const finalAcceptanceReport = readJson(path.join(outputDir, "commercial-final-acceptance-report.json"));
const combinedText = `${JSON.stringify(manifest)}\n${readme}`;

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.generatedBy, "tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs");
assert.equal(manifest.sourceAudit.sourceCommit, currentHead);
assert.equal(manifest.sourceAudit.reportCommit, currentHead);
assert.equal(manifest.claimBoundary.canNotifyFinalAcceptance, false);
assert.equal(
  manifest.finalFullPlatformCommercialClosed,
  finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed === true,
);
assert.deepEqual(manifest.finalBlockers, finalAcceptanceReport.conclusion.finalBlockers);
assert.deepEqual(manifest.finalEvidenceBlockers, finalAcceptanceReport.conclusion.finalEvidenceBlockers);
assert.deepEqual(manifest.requiredAndroidEvidenceGroups, [
  "native-v8-target-evidence",
]);
assert.deepEqual(manifest.deviceRequirements, {
  runtimeAbiRequired: "x86_64",
  targetArchitectureRequired: "x86_64",
  apkRuntimeEntryRequired: "lib/x86_64/libjsbradge_runtime.so",
  acceptedTargets: [
    "primaryAbi=x86_64",
  ],
  nativeBridgeAllowed: false,
  rejects: [
    "primaryAbi!=x86_64",
    "targetArchitecture=arm64-v8a",
    "nativeBridge evidence",
  ],
});
assert.deepEqual(manifest.requiredRuntimeSignals, [
  "runtimeBackend=v8",
  "runtimeKind=embedded-js",
  "dispatcherBackend=native-typed-binding",
  "basketball-shoot",
  "BasketballController.onPointerPressed",
  "typed binding smoke",
  "typedBindingSmoke.dispatcherContract=native-typed-binding",
  "typedBindingSmoke.objectStore=ok",
  "typedBindingSmoke.result=ok",
  "apkRuntimeEntry.matchesRuntimeArtifact=true",
]);
assert.deepEqual(
  manifest.returnInstructions,
  {
    purpose: "android-v8-target-evidence-return-and-windows-revalidation",
    requiredReturnedDirectories: [
      ".generated-checks/native-v8-target-evidence/input",
    ],
    requiredReturnedFiles: [
      ".generated-checks/native-v8-target-evidence/input/windows.json",
      ".generated-checks/native-v8-target-evidence/input/android.json",
      ".generated-checks/native-v8-target-evidence/input/logs/windows-v8-startup.log",
      ".generated-checks/native-v8-target-evidence/input/logs/windows-v8-godot.log",
      ".generated-checks/native-v8-target-evidence/input/logs/android-v8-startup.log",
    ],
    optionalDiagnosticFiles: [
      ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json",
      ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-v8-device-abi-diagnostics.json",
      ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-storage-diagnostics.json",
    ],
    requiredWindowsRevalidationCommands: [
      "npm run validate:native-v8-target-evidence",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
      "npm run test:commercial-final-current-state",
    ],
    sourceCommitMustMatch: currentHead,
    finalClaimAllowedOnlyAfterClosureGate: true,
  },
  "Android V8 交接包必须结构化声明证据回传目录和 Windows 侧复验命令。",
);
assert.deepEqual(
  manifest.targetExecutionCommands,
  [
    "npm run collect:native-v8-windows-target-evidence",
    "npm run collect:native-v8-android-device-evidence",
    "npm run import:native-v8-android-device-evidence",
    "npm run collect:native-v8-target-evidence",
    "npm run validate:native-v8-target-evidence-closed",
    "npm run validate:commercial-final-evidence-package",
    "npm run validate:commercial-final-closure",
  ],
  "Android V8 交接包必须结构化声明目标环境内部命令顺序。",
);
assert.ok(
  manifest.runOrder.some(item => item.command === ". .\\android-v8-target-evidence-runner.env.example.ps1"),
  "交接包必须包含环境变量模板加载步骤。",
);
assert.ok(
  manifest.runOrder.some(item => item.command === "powershell -ExecutionPolicy Bypass -File .\\android-v8-target-evidence-runner.ps1 -PreflightOnly"),
  "交接包必须包含 Android V8 runner 预检命令。",
);
assert.ok(
  manifest.runOrder.some(item => item.command === "powershell -ExecutionPolicy Bypass -File .\\android-v8-target-evidence-runner.ps1"),
  "交接包必须包含 Android V8 runner 完整执行命令。",
);

const requiredFiles = [
  "android-v8-target-evidence-runner.json",
  "android-v8-target-evidence-runner.md",
  "android-v8-target-evidence-runner.ps1",
  "android-v8-target-evidence-runner.env.example.ps1",
  "device.example.json",
  "commercial-final-evidence-runbook.md",
  "final-commercial-goal.md",
  "commercial-final-acceptance-report.json",
  "commercial-final-acceptance-report.md",
  "final-evidence-handoff.json",
  "final-evidence-handoff.md",
];
assert.deepEqual(
  manifest.files.map(file => file.path),
  requiredFiles,
  "交接包文件清单必须稳定，便于 Android V8 目标机器侧复核。",
);
for (const file of manifest.files) {
  const filePath = path.join(outputDir, file.path);
  assert.ok(fs.existsSync(filePath), `交接包缺少文件：${file.path}`);
  assert.equal(file.sha256, sha256(filePath), `交接包 hash 不匹配：${file.path}`);
  assert.equal(file.sizeBytes, fs.statSync(filePath).size, `交接包 size 不匹配：${file.path}`);
}

assert.match(readme, /# Android V8 目标证据交接/);
assert.match(readme, /交接包通知边界：canNotifyFinalAcceptance=`false`/);
assert.match(readme, /是否进入最终验收必须以当前提交的 validate:commercial-final-closure 和 test:commercial-final-current-state 输出为准/);
assert.match(readme, /sourceCommit/);
assert.match(readme, /ro\.product\.cpu\.abi=x86_64/);
assert.match(readme, /targetArchitecture=x86_64/);
assert.match(readme, /lib\/x86_64\/libjsbradge_runtime\.so/);
assert.match(readme, /dispatcherBackend=native-typed-binding/);
assert.match(readme, /typed binding smoke/);
assert.match(readme, /typedBindingSmoke\.dispatcherContract=native-typed-binding/);
assert.match(readme, /typedBindingSmoke\.objectStore=ok/);
assert.match(readme, /typedBindingSmoke\.result=ok/);
assert.match(readme, /npm run import:native-v8-android-device-evidence/);
assert.match(readme, /device\.json/);
assert.match(readme, /android-v8-startup\.log/);
assert.match(readme, /x86_64/);
assert.doesNotMatch(readme, /PAPI dispatch smoke|papiDispatchSmoke|papi\.node\.get|nativeBridge=libnb\.so|abiList contains arm64-v8a/);
assert.doesNotMatch(readme, /targetArchitecture=arm64-v8a|lib\/arm64-v8a\/libjsbradge_runtime\.so/);
assert.match(readme, /android-v8-target-evidence-runner\.ps1 -PreflightOnly/);
assert.match(readme, /android-v8-target-evidence-runner\.ps1/);
assert.match(readme, /\.generated-checks\/native-v8-target-evidence\/input/);
assert.match(readme, /\.generated-checks\/native-v8-target-evidence\/input\/windows\.json/);
assert.match(readme, /\.generated-checks\/native-v8-target-evidence\/input\/android\.json/);
assert.match(readme, /\.generated-checks\/native-v8-target-evidence\/input\/logs\/android-v8-startup\.log/);
assert.match(readme, /collect:native-v8-android-device-evidence/);
assert.match(readme, /validate:native-v8-target-evidence/);
assert.match(readme, /validate:commercial-final-closure/);
assert.match(readme, /test:commercial-final-current-state/);
assert.doesNotMatch(combinedText, mojibakePattern, "Android V8 目标证据交接包必须保持中文可读。");
assert.doesNotMatch(
  combinedText,
  /MVP|demo 性质|可以最终验收/i,
);

assert.match(runbook, /generate:commercial-final-android-v8-evidence-transfer/);
assert.match(runbook, /android-v8-target-evidence-transfer/);
assert.match(runbook, /android-v8-target-evidence-transfer-manifest\.json/);
assert.match(runbook, /\.generated-checks\/native-v8-target-evidence\/input/);
assert.match(runbook, /validate:native-v8-target-evidence/);

assert.ok(fs.existsSync(defaultTransferManifestPath), "默认 Android V8 目标证据交接包必须存在，供 Android V8 目标环境直接执行。");
const defaultTransferManifest = readJson(defaultTransferManifestPath);
assert.equal(defaultTransferManifest.sourceAudit.sourceCommit, currentHead, "默认 Android V8 目标证据交接包必须绑定当前 HEAD。");
assert.equal(defaultTransferManifest.sourceAudit.reportCommit, currentHead, "默认 Android V8 目标证据交接包必须引用当前最终报告。");
assert.equal(defaultTransferManifest.returnInstructions.sourceCommitMustMatch, currentHead, "默认 Android V8 目标证据回传要求必须绑定当前 HEAD。");

console.log("最终商业 Android V8 目标证据交接包回归门禁通过。");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.isAbsolute(filePath) ? filePath : path.join(root, filePath), "utf8"));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function envWithout(...names) {
  const env = { ...process.env };
  for (const name of names) {
    delete env[name];
  }
  return env;
}
