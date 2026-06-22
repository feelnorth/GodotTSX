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
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-apple-target-evidence-transfer.cjs");
const runbookPath = path.join(root, "docs", "project", "commercial-final-evidence-runbook.md");
const defaultTransferManifestPath = path.join(
  root,
  ".generated-checks",
  "commercial-final-acceptance",
  "apple-target-evidence-transfer",
  "apple-target-evidence-transfer-manifest.json",
);
const currentHead = gitHead();
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-apple-evidence-transfer-"));
const mojibakePattern = createVisibleMojibakePattern();
const runbook = fs.readFileSync(runbookPath, "utf8");

assert.equal(
  packageJson.scripts["generate:commercial-final-apple-evidence-transfer"],
  "node tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-apple-evidence-transfer"],
  "node tests/commercial-final-apple-evidence-transfer-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-apple-evidence-transfer/,
  "商业总门禁必须覆盖 Apple 目标证据交接包。",
);
assert.ok(fs.existsSync(generator), "必须提供 Apple 目标证据交接包生成器。");

const defaultResult = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: envWithout("JSBRADGE_COMMERCIAL_FINAL_APPLE_TRANSFER_DIR"),
});
if (defaultResult.stdout) process.stdout.write(defaultResult.stdout);
if (defaultResult.stderr) process.stderr.write(defaultResult.stderr);
assert.equal(defaultResult.status, 0, defaultResult.stderr || defaultResult.stdout);

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_APPLE_TRANSFER_DIR: outputDir,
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
    JSBRADGE_COMMERCIAL_FINAL_APPLE_TRANSFER_DIR: outputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const manifestPath = path.join(outputDir, "apple-target-evidence-transfer-manifest.json");
const readmePath = path.join(outputDir, "README.md");
assert.ok(fs.existsSync(manifestPath), "交接包必须生成 manifest。");
assert.ok(fs.existsSync(readmePath), "交接包必须生成中文 README。");

const manifest = readJson(manifestPath);
const readme = fs.readFileSync(readmePath, "utf8");
const combinedText = `${JSON.stringify(manifest)}\n${readme}`;
const finalAcceptanceReport = readJson(path.join(outputDir, "commercial-final-acceptance-report.json"));

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.generatedBy, "tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs");
assert.equal(manifest.sourceAudit.sourceCommit, currentHead);
assert.equal(manifest.sourceAudit.reportCommit, currentHead);
assert.equal(manifest.claimBoundary.canNotifyFinalAcceptance, false);
assert.equal(
  manifest.finalFullPlatformCommercialClosed,
  finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed,
  "Apple 证据交接包必须继承当前最终报告的闭合状态；iOS/macOS 是否可通知由 claimBoundary 单独约束。",
);
assert.deepEqual(manifest.finalBlockers, finalAcceptanceReport.conclusion.finalBlockers);
assert.deepEqual(manifest.finalEvidenceBlockers, finalAcceptanceReport.conclusion.finalEvidenceBlockers);
assert.deepEqual(manifest.requiredAppleEvidenceGroups, [
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]);
assert.deepEqual(manifest.closedBaselinePlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);
assert.ok(
  manifest.runOrder.some(item => item.command === "bash apple-target-evidence-runner.sh --preflight-only"),
  "交接包必须包含 Apple runner 预检命令。",
);
assert.ok(
  manifest.runOrder.some(item => item.command === "bash apple-target-evidence-runner.sh"),
  "交接包必须包含 Apple runner 完整执行命令。",
);
assert.ok(
  manifest.runOrder.some(item => item.command === "npm run validate:commercial-final-closure"),
  "交接包必须保留最终闭合门禁命令。",
);
assert.deepEqual(
  manifest.returnInstructions,
  {
    purpose: "apple-target-evidence-return-and-windows-revalidation",
    requiredReturnedDirectories: [
      ".generated-checks/native-jsc-target-evidence/input",
      ".generated-checks/native-target-platform-evidence/input",
    ],
    requiredReturnedFiles: [
      ".generated-checks/native-jsc-target-evidence/input/ios.json",
      ".generated-checks/native-jsc-target-evidence/input/macos.json",
      ".generated-checks/native-jsc-target-evidence/input/logs/ios-jsc-startup.log",
      ".generated-checks/native-jsc-target-evidence/input/logs/macos-jsc-startup.log",
      ".generated-checks/native-target-platform-evidence/input/ios.json",
      ".generated-checks/native-target-platform-evidence/input/macos.json",
      ".generated-checks/native-target-platform-evidence/input/logs/ios-startup.log",
      ".generated-checks/native-target-platform-evidence/input/logs/macos-startup.log",
    ],
    optionalDiagnosticFiles: [
      ".generated-checks/native-jsc-target-evidence/input/_diagnostics/ios-jsc-target-diagnostics.json",
      ".generated-checks/native-jsc-target-evidence/input/_diagnostics/macos-jsc-target-diagnostics.json",
      ".generated-checks/native-target-platform-evidence/input/_diagnostics/ios-target-diagnostics.json",
      ".generated-checks/native-target-platform-evidence/input/_diagnostics/macos-target-diagnostics.json",
    ],
    requiredWindowsRevalidationCommands: [
      "npm run validate:native-jsc-target-evidence",
      "npm run validate:native-target-platform-evidence",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
      "npm run test:commercial-final-current-state",
    ],
    sourceCommitMustMatch: currentHead,
    finalClaimAllowedOnlyAfterClosureGate: true,
  },
  "Apple 交接包必须结构化声明 Apple 侧证据回传目录和 Windows 侧复验命令。",
);
assert.deepEqual(
  manifest.targetExecutionCommands,
  [
    "npm run test:godot-ios-jsc-export",
    "npm run test:godot-macos-jsc-export",
    "npm run collect:native-jsc-ios-target-evidence",
    "npm run collect:native-jsc-macos-target-evidence",
    "npm run collect:native-jsc-target-evidence",
    "npm run validate:native-jsc-target-evidence-closed",
    "npm run test:godot-ios-embedded-export",
    "npm run test:godot-macos-embedded-export",
    "npm run collect:native-target-ios-evidence",
    "npm run collect:native-target-macos-evidence",
    "npm run collect:native-target-platform-evidence",
    "npm run validate:native-target-platform-evidence-closed",
    "npm run validate:commercial-final-evidence-package",
    "npm run validate:commercial-final-closure",
  ],
  "Apple 交接包必须结构化声明目标环境内部命令顺序。",
);

const requiredFiles = [
  "apple-target-evidence-runner.json",
  "apple-target-evidence-runner.md",
  "apple-target-evidence-runner.sh",
  "apple-target-evidence-runner.env.example",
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
  "交接包文件清单必须稳定，便于 Apple 机器侧复核。",
);
for (const file of manifest.files) {
  const filePath = path.join(outputDir, file.path);
  assert.ok(fs.existsSync(filePath), `交接包缺少文件：${file.path}`);
  assert.equal(file.sha256, sha256(filePath), `交接包 hash 不匹配：${file.path}`);
  assert.equal(file.sizeBytes, fs.statSync(filePath).size, `交接包 size 不匹配：${file.path}`);
}
assert.equal(
  manifest.files.find(file => file.path === "apple-target-evidence-runner.sh").mode,
  "755",
);

assert.match(readme, /# Apple 目标证据交接包/);
assert.match(readme, /当前范围闭合状态/);
assert.match(readme, /Apple 目标证据交接包不能单独通知 Apple 目标验收/);
assert.match(readme, /sourceCommit/);
assert.match(readme, /bash apple-target-evidence-runner\.sh --preflight-only/);
assert.match(readme, /bash apple-target-evidence-runner\.sh/);
assert.match(readme, /native-jsc-target-evidence/);
assert.match(readme, /native-target-platform-evidence/);
assert.match(readme, /\.generated-checks\/native-jsc-target-evidence\/input/);
assert.match(readme, /\.generated-checks\/native-target-platform-evidence\/input/);
assert.match(readme, /\.generated-checks\/native-jsc-target-evidence\/input\/ios\.json/);
assert.match(readme, /\.generated-checks\/native-jsc-target-evidence\/input\/macos\.json/);
assert.match(readme, /\.generated-checks\/native-target-platform-evidence\/input\/ios\.json/);
assert.match(readme, /\.generated-checks\/native-target-platform-evidence\/input\/macos\.json/);
assert.match(readme, /collect:native-jsc-ios-target-evidence/);
assert.match(readme, /collect:native-target-macos-evidence/);
assert.match(readme, /validate:native-jsc-target-evidence/);
assert.match(readme, /validate:native-target-platform-evidence/);
assert.match(readme, /validate:commercial-final-closure/);
assert.match(readme, /test:commercial-final-current-state/);
assert.doesNotMatch(combinedText, mojibakePattern, "Apple 目标证据交接包必须保持中文可读。");
assert.doesNotMatch(
  combinedText,
  /MVP|demo 性质|可以最终验收/i,
);
assert.match(runbook, /generate:commercial-final-apple-evidence-transfer/);
assert.match(runbook, /apple-target-evidence-transfer/);
assert.match(runbook, /apple-target-evidence-transfer-manifest\.json/);
assert.match(runbook, /README\.md/);
assert.match(runbook, /\.generated-checks\/native-jsc-target-evidence\/input/);
assert.match(runbook, /\.generated-checks\/native-target-platform-evidence\/input/);
assert.match(runbook, /validate:native-jsc-target-evidence/);
assert.match(runbook, /validate:native-target-platform-evidence/);

assert.ok(fs.existsSync(defaultTransferManifestPath), "默认 Apple 目标证据交接包必须存在，供真实 iOS/macOS 环境直接执行。");
const defaultTransferManifest = readJson(defaultTransferManifestPath);
assert.equal(defaultTransferManifest.sourceAudit.sourceCommit, currentHead, "默认 Apple 目标证据交接包必须绑定当前 HEAD。");
assert.equal(defaultTransferManifest.sourceAudit.reportCommit, currentHead, "默认 Apple 目标证据交接包必须引用当前最终报告。");
assert.equal(defaultTransferManifest.returnInstructions.sourceCommitMustMatch, currentHead, "默认 Apple 目标证据回传要求必须绑定当前 HEAD。");

console.log("最终商业 Apple 目标证据交接包回归门禁通过。");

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
