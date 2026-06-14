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

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.generatedBy, "tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs");
assert.equal(manifest.sourceAudit.sourceCommit, currentHead);
assert.equal(manifest.sourceAudit.reportCommit, currentHead);
assert.equal(manifest.claimBoundary.canNotifyFinalAcceptance, false);
assert.equal(manifest.finalFullPlatformCommercialClosed, false);
assert.deepEqual(manifest.finalBlockers, [
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
  "ios-device-validation-required",
  "macos-runner-validation-required",
]);
assert.deepEqual(manifest.finalEvidenceBlockers, [
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]);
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
assert.match(readme, /当前不能通知最终验收/);
assert.match(readme, /sourceCommit/);
assert.match(readme, /bash apple-target-evidence-runner\.sh --preflight-only/);
assert.match(readme, /bash apple-target-evidence-runner\.sh/);
assert.match(readme, /native-jsc-target-evidence/);
assert.match(readme, /native-target-platform-evidence/);
assert.match(readme, /validate:commercial-final-closure/);
assert.doesNotMatch(combinedText, mojibakePattern, "Apple 目标证据交接包必须保持中文可读。");
assert.doesNotMatch(
  combinedText,
  /MVP|demo 性质|可以最终验收|"finalFullPlatformCommercialClosed":true|finalFullPlatformCommercialClosed：`true`/i,
);
assert.match(runbook, /generate:commercial-final-apple-evidence-transfer/);
assert.match(runbook, /apple-target-evidence-transfer/);
assert.match(runbook, /apple-target-evidence-transfer-manifest\.json/);
assert.match(runbook, /README\.md/);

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
