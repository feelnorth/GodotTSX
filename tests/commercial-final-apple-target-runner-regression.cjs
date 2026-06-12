#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson(path.join(root, "package.json"));
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-apple-target-evidence-runner.cjs");
const runbookPath = path.join(root, "docs", "project", "commercial-final-evidence-runbook.md");

assert.equal(
  packageJson.scripts["generate:commercial-final-apple-target-runner"],
  "node tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-apple-target-runner"],
  "node tests/commercial-final-apple-target-runner-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-apple-target-runner/,
  "commercial gate must cover the Apple target evidence runner.",
);
assert.ok(fs.existsSync(generator), "Apple target evidence runner generator must exist.");

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-apple-target-runner-"));
const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_APPLE_TARGET_RUNNER_DIR: outputDir,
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
    JSBRADGE_COMMERCIAL_FINAL_APPLE_TARGET_RUNNER_DIR: outputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const model = readJson(path.join(outputDir, "apple-target-evidence-runner.json"));
const markdown = fs.readFileSync(path.join(outputDir, "apple-target-evidence-runner.md"), "utf8");
const shell = fs.readFileSync(path.join(outputDir, "apple-target-evidence-runner.sh"), "utf8");
const runbook = fs.readFileSync(runbookPath, "utf8");

assert.equal(model.schemaVersion, 1);
assert.equal(model.generatedBy, "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs");
assert.equal(model.canNotifyFinalAcceptance, false);
assert.match(model.claimBoundary, /不能通知最终验收/);
assert.deepEqual(
  model.evidenceGroups.map(group => group.id),
  [
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ],
);
assert.deepEqual(
  model.requiredEnvironment,
  [
    "JSBRADGE_APPLE_IOS_DEVICE_MODEL",
    "JSBRADGE_APPLE_IOS_OS_VERSION",
    "JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
    "JSBRADGE_APPLE_MACOS_OS_VERSION",
    "JSBRADGE_APPLE_RUNNER",
    "JSBRADGE_IOS_JSC_TARGET_RUNNER",
    "JSBRADGE_IOS_TARGET_RUNNER",
  ],
);
assert.deepEqual(
  model.generatedFiles,
  {
    json: path.join(outputDir, "apple-target-evidence-runner.json"),
    markdown: path.join(outputDir, "apple-target-evidence-runner.md"),
    shell: path.join(outputDir, "apple-target-evidence-runner.sh"),
  },
);

for (const command of [
  "npm run collect:native-jsc-ios-target-evidence",
  "npm run collect:native-jsc-macos-target-evidence",
  "npm run collect:native-jsc-target-evidence",
  "npm run validate:native-jsc-target-evidence-closed",
  "npm run collect:native-target-ios-evidence",
  "npm run collect:native-target-macos-evidence",
  "npm run collect:native-target-platform-evidence",
  "npm run validate:native-target-platform-evidence-closed",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:commercial-final-closure",
]) {
  assert.match(shell, new RegExp(escapeRegExp(command)), `shell runner must include ${command}`);
  assert.match(markdown, new RegExp(escapeRegExp(command)), `markdown runner must include ${command}`);
}

for (const token of [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  "require_clean_git_worktree",
  "git status --short",
  "git rev-parse HEAD",
  "JSBRADGE_SOURCE_COMMIT=\"$(git rev-parse HEAD)\"",
  "export JSBRADGE_SOURCE_COMMIT",
  "require_env JSBRADGE_APPLE_IOS_DEVICE_MODEL",
  "require_env JSBRADGE_APPLE_IOS_OS_VERSION",
  "require_env JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
  "require_env JSBRADGE_APPLE_MACOS_OS_VERSION",
  "require_env JSBRADGE_APPLE_RUNNER",
  "require_env JSBRADGE_IOS_JSC_TARGET_RUNNER",
  "require_env JSBRADGE_IOS_TARGET_RUNNER",
  "require_file \"$JSBRADGE_IOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_IOS_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_ARTIFACT\"",
  "export JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
  "export JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
  "runtimeBackend=javascriptcore",
  "runtimeBackend=quickjs-ng",
  "dispatcherBackend=native-cpp",
  "BasketballController.onPointerPressed",
]) {
  assert.match(shell, new RegExp(escapeRegExp(token)), `shell runner must include ${token}`);
}

assert.match(markdown, /干净工作区/);
assert.match(markdown, /JSBRADGE_SOURCE_COMMIT/);

for (const forbidden of [
  /MVP/i,
  /demo/i,
  /可以最终验收/,
  /跳过真机/,
  /伪造证据/,
  /mock/i,
]) {
  assert.doesNotMatch(`${shell}\n${markdown}`, forbidden);
}

assert.match(runbook, /generate:commercial-final-apple-target-runner/);
assert.match(runbook, /apple-target-evidence-runner\.sh/);
assert.match(runbook, /JSBRADGE_APPLE_IOS_DEVICE_MODEL/);
assert.match(runbook, /JSBRADGE_APPLE_MACOS_DEVICE_MODEL/);

console.log("Commercial final Apple target runner regression passed.");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
