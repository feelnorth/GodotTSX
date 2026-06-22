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
const generatorSource = fs.readFileSync(generator, "utf8");
const currentHead = gitHead();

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
const envExample = fs.readFileSync(path.join(outputDir, "apple-target-evidence-runner.env.example"), "utf8");
const runbook = fs.readFileSync(runbookPath, "utf8");

assert.equal(model.schemaVersion, 1);
assert.equal(model.generatedBy, "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs");
assert.equal(model.sourceAudit.sourceCommit, currentHead);
assert.equal(model.sourceAudit.reportMustMatchHead, true);
assert.match(model.sourceAudit.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
assert.equal(model.canNotifyFinalAcceptance, false);
assert.match(model.claimBoundary, /不能通知最终验收/);
assert.equal(
  model.preflightCommand,
  "bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh --preflight-only",
);
assert.deepEqual(
  model.evidenceGroups.map(group => group.id),
  [
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ],
);
for (const signal of [
  "typedBindingSmoke.dispatcherContract=native-typed-binding",
  "typedBindingSmoke.objectStore=ok",
  "typedBindingSmoke.result=ok",
]) {
  assert.ok(model.requiredSmokeSignals.includes(signal), `Apple 目标证据执行器必须声明 typed binding smoke 信号：${signal}`);
  assert.match(markdown, new RegExp(escapeRegExp(signal)), `Apple 目标证据说明必须包含 typed binding smoke 信号：${signal}`);
  assert.match(shell, new RegExp(escapeRegExp(signal)), `Apple 目标证据脚本必须包含 typed binding smoke 信号：${signal}`);
}
assert.deepEqual(
  model.forbiddenFallbackSignals,
  [
    "dispatcherBackend=gd-reference",
    "fallbackApplied=true",
    "selectionPolicy=fallback",
    "headless/static-only evidence",
  ],
);
for (const signal of model.forbiddenFallbackSignals) {
  assert.match(markdown, new RegExp(escapeRegExp(signal)), `Apple 目标证据说明必须声明禁止回退信号：${signal}`);
  assert.match(shell, new RegExp(escapeRegExp(signal)), `Apple 目标证据脚本必须声明禁止回退信号：${signal}`);
}
assert.deepEqual(
  model.requiredEnvironment,
  [
    "JSBRADGE_APPLE_IOS_DEVICE_MODEL",
    "JSBRADGE_APPLE_IOS_OS_VERSION",
    "JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
    "JSBRADGE_APPLE_MACOS_OS_VERSION",
    "JSBRADGE_APPLE_RUNNER",
    "JSBRADGE_IOS_JSC_TARGET_RUNNER",
    "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
    "JSBRADGE_IOS_TARGET_RUNNER",
    "JSBRADGE_MACOS_TARGET_RUNNER",
  ],
);
assert.deepEqual(
  model.optionalEnvironment,
  [
    "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
    "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
  ],
);
assert.deepEqual(
  model.generatedFiles,
  {
    json: path.join(outputDir, "apple-target-evidence-runner.json"),
    markdown: path.join(outputDir, "apple-target-evidence-runner.md"),
    shell: path.join(outputDir, "apple-target-evidence-runner.sh"),
    envExample: path.join(outputDir, "apple-target-evidence-runner.env.example"),
  },
);

for (const command of [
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
]) {
  assert.match(shell, new RegExp(escapeRegExp(command)), `shell runner must include ${command}`);
  assert.match(markdown, new RegExp(escapeRegExp(command)), `markdown runner must include ${command}`);
}

for (const token of [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  "SCRIPT_DIR=\"$(cd \"$(dirname \"${BASH_SOURCE[0]}\")\" && pwd)\"",
  "REPO_ROOT=\"$(cd \"$SCRIPT_DIR/../..\" && pwd)\"",
  "cd \"$REPO_ROOT\"",
  "require_command",
  "require_command git",
  "require_command npm",
  "require_command xcodebuild",
  "require_command unzip",
  "require_command strings",
  "require_command plutil",
  "PREFLIGHT_ONLY=0",
  "--preflight-only",
  "PREFLIGHT_ONLY=1",
  "Apple 目标证据预检通过，未执行导出或证据采集。",
  "require_clean_git_worktree",
  "git status --short",
  "git rev-parse HEAD",
  `JSBRADGE_RUNNER_SOURCE_COMMIT="${currentHead}"`,
  "CURRENT_SOURCE_COMMIT=\"$(git rev-parse HEAD)\"",
  "if [[ \"$CURRENT_SOURCE_COMMIT\" != \"$JSBRADGE_RUNNER_SOURCE_COMMIT\" ]]; then",
  "Apple 目标证据执行器绑定的提交与当前工作区 HEAD 不一致",
  "JSBRADGE_SOURCE_COMMIT=\"$(git rev-parse HEAD)\"",
  "export JSBRADGE_SOURCE_COMMIT",
  "JSBRADGE_IOS_JSC_ARTIFACT=\"${JSBRADGE_IOS_JSC_ARTIFACT:-godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa}\"",
  "JSBRADGE_MACOS_JSC_ARTIFACT=\"${JSBRADGE_MACOS_JSC_ARTIFACT:-godot-js-bridge-demo/build/macos-jsc/JsBradge.zip}\"",
  "JSBRADGE_IOS_ARTIFACT=\"${JSBRADGE_IOS_ARTIFACT:-godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa}\"",
  "JSBRADGE_MACOS_ARTIFACT=\"${JSBRADGE_MACOS_ARTIFACT:-godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip}\"",
  "require_env JSBRADGE_APPLE_IOS_DEVICE_MODEL",
  "require_env JSBRADGE_APPLE_IOS_OS_VERSION",
  "require_env JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
  "require_env JSBRADGE_APPLE_MACOS_OS_VERSION",
  "require_env JSBRADGE_APPLE_RUNNER",
  "require_env JSBRADGE_IOS_JSC_TARGET_RUNNER",
  "require_env JSBRADGE_MACOS_JSC_TARGET_RUNNER",
  "require_env JSBRADGE_IOS_TARGET_RUNNER",
  "require_env JSBRADGE_MACOS_TARGET_RUNNER",
  "require_file \"$JSBRADGE_IOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_IOS_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_ARTIFACT\"",
  "--launch-command \"$JSBRADGE_MACOS_JSC_TARGET_RUNNER\"",
  "--launch-command \"$JSBRADGE_MACOS_TARGET_RUNNER\"",
  "export JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
  "export JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
  "runtimeBackend=javascriptcore",
  "runtimeBackend=quickjs-ng",
  "dispatcherBackend=native-typed-binding",
  "BasketballController.onPointerPressed",
  "typedBindingSmoke.dispatcherContract=native-typed-binding",
  "typedBindingSmoke.objectStore=ok",
  "typedBindingSmoke.result=ok",
  "dispatcherBackend=gd-reference",
  "fallbackApplied=true",
  "headless/static-only evidence",
]) {
  assert.match(shell, new RegExp(escapeRegExp(token)), `shell runner must include ${token}`);
}

assert.match(markdown, /干净工作区/);
assert.match(markdown, /JSBRADGE_SOURCE_COMMIT/);
assert.match(markdown, /macOS .*artifact.*必须始终显式提供对应 runner/);
assert.match(markdown, /可以从任意工作目录执行/);
assert.match(markdown, /xcodebuild/);
assert.match(markdown, /apple-target-evidence-runner\.env\.example/);
assert.match(markdown, /--preflight-only/);
assert.match(markdown, /预检模式只检查命令、工作区和环境变量，不要求构建产物已存在/);
assert.match(runbook, /--preflight-only/);
assert.match(runbook, /预检模式只检查命令、工作区和环境变量，不要求构建产物已存在/);

const preflightExitIndex = shell.indexOf("Apple 目标证据预检通过，未执行导出或证据采集。");
const firstExportCommandIndex = shell.indexOf("npm run test:godot-ios-jsc-export");
assert.ok(preflightExitIndex > 0, "shell runner must contain a preflight-only success exit.");
assert.ok(
  preflightExitIndex < firstExportCommandIndex,
  "preflight-only exit must appear before export and evidence collection commands.",
);

const finalExportCommandIndex = shell.indexOf("npm run test:godot-macos-embedded-export");
assert.ok(finalExportCommandIndex > firstExportCommandIndex, "shell runner must export all Apple artifacts before evidence collection.");
for (const artifactCheck of [
  "require_file \"$JSBRADGE_IOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_JSC_ARTIFACT\"",
  "require_file \"$JSBRADGE_IOS_ARTIFACT\"",
  "require_file \"$JSBRADGE_MACOS_ARTIFACT\"",
]) {
  const artifactCheckIndex = shell.indexOf(artifactCheck);
  assert.ok(artifactCheckIndex > finalExportCommandIndex, `${artifactCheck} must run after Apple artifact export commands.`);
}

for (const name of [
  ...model.requiredEnvironment,
  ...model.artifactEnvironment,
  ...model.optionalEnvironment,
]) {
  assert.match(envExample, new RegExp(`^export ${escapeRegExp(name)}=`, "m"), `env example must expose ${name}`);
}
assert.match(envExample, /# 必填：Apple 目标设备、runner 与启动命令/);
assert.match(envExample, /# 可选：覆盖构建产物路径/);
assert.match(envExample, /# 可选：覆盖证据投递目录/);
assert.match(envExample, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(envExample, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(envExample, /不能依赖默认 macos-inspect 路径/);
assert.doesNotMatch(envExample, /finalFullPlatformCommercialClosed=true|可以最终验收|MVP|demo 性质/i);

for (const forbidden of [
  /MVP/i,
  /demo 性质/i,
  /可以最终验收/,
  /跳过真机/,
  /伪造证据/,
  /mock/i,
]) {
  assert.doesNotMatch(`${shell}\n${markdown}`, forbidden);
}

assert.match(runbook, /generate:commercial-final-apple-target-runner/);
assert.match(runbook, /apple-target-evidence-runner\.sh/);
assert.match(runbook, /apple-target-evidence-runner\.env\.example/);
assert.match(runbook, /JSBRADGE_APPLE_IOS_DEVICE_MODEL/);
assert.match(runbook, /JSBRADGE_APPLE_MACOS_DEVICE_MODEL/);
assert.match(generatorSource, /缺少 Apple 目标证据执行器/, "Apple 目标证据执行器缺失提示必须使用中文。");
assert.doesNotMatch(generatorSource, /Apple target evidence runner is missing/i, "Apple 目标证据执行器不能保留英文缺失提示。");
assert.match(generatorSource, /已生成最终商业 Apple 目标证据执行器/, "Apple 目标证据执行器生成提示必须使用中文。");
assert.doesNotMatch(generatorSource, /Commercial final Apple target evidence runner generated/i, "Apple 目标证据执行器不能保留英文生成提示。");
assert.match(generatorSource, /最终商业 Apple 目标证据执行器已是最新/, "Apple 目标证据执行器检查提示必须使用中文。");
assert.doesNotMatch(generatorSource, /Commercial final Apple target evidence runner is up to date/i, "Apple 目标证据执行器不能保留英文检查提示。");
assert.match(generatorSource, /Apple 目标证据执行器不是最新/, "Apple 目标证据执行器过期提示必须使用中文。");
assert.doesNotMatch(generatorSource, /Apple target evidence runner is stale/i, "Apple 目标证据执行器不能保留英文过期提示。");

console.log("最终商业 Apple 目标执行器回归门禁通过。");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
