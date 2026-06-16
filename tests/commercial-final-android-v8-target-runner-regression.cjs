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
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-android-v8-target-evidence-runner.cjs");
const runbookPath = path.join(root, "docs", "project", "commercial-final-evidence-runbook.md");
const defaultRunnerJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.json");
const defaultRunnerMarkdownPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.md");
const defaultRunnerPowerShellPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.ps1");
const currentHead = gitHead();
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-android-v8-target-runner-"));
const mojibakePattern = createVisibleMojibakePattern();

assert.equal(
  packageJson.scripts["generate:commercial-final-android-v8-target-runner"],
  "node tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-android-v8-target-runner"],
  "node tests/commercial-final-android-v8-target-runner-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-android-v8-target-runner/,
  "商业总门禁必须覆盖 Android V8 目标证据执行器。",
);
assert.ok(fs.existsSync(generator), "必须提供 Android V8 目标证据执行器生成器。");

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TARGET_RUNNER_DIR: outputDir,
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
    JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TARGET_RUNNER_DIR: outputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const model = readJson(path.join(outputDir, "android-v8-target-evidence-runner.json"));
const markdown = fs.readFileSync(path.join(outputDir, "android-v8-target-evidence-runner.md"), "utf8");
const powershell = fs.readFileSync(path.join(outputDir, "android-v8-target-evidence-runner.ps1"), "utf8");
const envExample = fs.readFileSync(path.join(outputDir, "android-v8-target-evidence-runner.env.example.ps1"), "utf8");
const runbook = fs.readFileSync(runbookPath, "utf8");
const combined = `${JSON.stringify(model)}\n${markdown}\n${powershell}\n${envExample}`;

assert.equal(model.schemaVersion, 1);
assert.equal(model.generatedBy, "tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs");
assert.equal(model.sourceAudit.sourceCommit, currentHead);
assert.equal(model.sourceAudit.reportMustMatchHead, true);
assert.equal(model.canNotifyFinalAcceptance, false);
assert.match(model.claimBoundary, /不能通知最终验收/);
assert.deepEqual(model.requiredEnvironment, [
  "JSBRADGE_ANDROID_V8_SERIAL",
]);
assert.deepEqual(model.optionalEnvironment, [
  "ADB_BIN",
  "JSBRADGE_ANDROID_V8_PACKAGE",
  "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  "JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS",
  "JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS",
]);
assert.deepEqual(model.requiredDeviceSignals, [
  "ro.product.cpu.abi=arm64-v8a",
  "or ro.product.cpu.abilist contains arm64-v8a",
  "runtimeBackend=v8",
  "runtimeKind=embedded-js",
  "dispatcherBackend=native-cpp",
  "basketball-shoot",
  "BasketballController.onPointerPressed",
  "papiDispatchSmoke.dispatcherBackend=native-cpp",
  "papi.node.get",
  "papiDispatchSmoke.result=ok",
  "apkRuntimeEntry.matchesRuntimeArtifact=true",
]);
assert.deepEqual(model.forbiddenDeviceSignals, [
  "abiList missing arm64-v8a",
  "dispatcherBackend=gd-reference",
  "fallbackApplied=true",
  "selectionPolicy=fallback",
]);
assert.deepEqual(model.generatedFiles, {
  json: path.join(outputDir, "android-v8-target-evidence-runner.json"),
  markdown: path.join(outputDir, "android-v8-target-evidence-runner.md"),
  powershell: path.join(outputDir, "android-v8-target-evidence-runner.ps1"),
  envExample: path.join(outputDir, "android-v8-target-evidence-runner.env.example.ps1"),
});

for (const token of [
  "param([switch]$PreflightOnly)",
  "git rev-parse HEAD",
  `JSBRADGE_RUNNER_SOURCE_COMMIT='${currentHead}'`,
  "git status --short",
  "require_env 'JSBRADGE_ANDROID_V8_SERIAL'",
  "require_command 'git'",
  "require_command 'npm'",
  "require_command $AdbCommand",
  "ro.product.cpu.abi",
  "ro.product.cpu.abilist",
  "ro.dalvik.vm.native.bridge",
  "arm64-v8a",
  "npm run collect:native-v8-windows-target-evidence",
  "npm run collect:native-v8-android-device-evidence",
  "npm run collect:native-v8-target-evidence",
  "npm run validate:native-v8-target-evidence-closed",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:commercial-final-closure",
]) {
  assert.match(powershell, new RegExp(escapeRegExp(token)), `PowerShell runner 必须包含 ${token}`);
  assert.match(markdown, new RegExp(escapeRegExp(token)), `Markdown 说明必须包含 ${token}`);
}

for (const token of [
  "libnb.so",
  "primaryAbi=x86_64",
  "nativeBridge=libnb.so",
]) {
  assert.match(markdown, new RegExp(escapeRegExp(token)), `Markdown 说明必须包含模拟器验收示例 ${token}`);
}

for (const name of [...model.requiredEnvironment, ...model.optionalEnvironment]) {
  assert.match(envExample, new RegExp(`^\\$env:${escapeRegExp(name)}=`, "m"), `环境模板必须暴露 ${name}`);
}

assert.match(runbook, /generate:commercial-final-android-v8-target-runner/);
assert.match(runbook, /android-v8-target-evidence-runner\.ps1/);
assert.match(runbook, /android-v8-target-evidence-runner\.env\.example\.ps1/);
assert.match(runbook, /JSBRADGE_ANDROID_V8_SERIAL/);
assert.match(runbook, /ro\.product\.cpu\.abi=arm64-v8a/);
assert.match(runbook, /ro\.product\.cpu\.abilist.*arm64-v8a/);
assert.match(runbook, /ro\.product\.cpu\.abi=x86_64[\s\S]*ro\.dalvik\.vm\.native\.bridge=libnb\.so/);
assert.doesNotMatch(runbook, /x86_64`? 模拟器[\s\S]{0,40}不能闭合 Android V8 商业目标证据/);
assert.match(combined, /dispatcherBackend=native-cpp/);
assert.match(combined, /PAPI dispatch smoke/);
assert.match(combined, /papi\.node\.get/);
assert.match(combined, /papiDispatchSmoke\.result=ok/);
assert.match(powershell, /function quote_cmd_arg/, "PowerShell runner 必须提供命令行参数转义函数，支持 ADB_BIN 和证据目录带空格。");
assert.match(powershell, /--adb \$\(quote_cmd_arg \$AdbCommand\)/, "Android V8 采集命令必须转义 ADB_BIN，避免 Android SDK 安装路径带空格时失败。");
assert.match(powershell, /--output-dir \$\(quote_cmd_arg \$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR\)/, "Android V8 采集命令必须转义 evidence output dir，避免交接包目录带空格时失败。");
assert.match(powershell, /--serial \$\(quote_cmd_arg \$env:JSBRADGE_ANDROID_V8_SERIAL\)/, "Android V8 采集命令必须统一转义 serial 参数。");

const defaultModel = readJson(defaultRunnerJsonPath);
const defaultMarkdown = fs.readFileSync(defaultRunnerMarkdownPath, "utf8");
const defaultPowerShell = fs.readFileSync(defaultRunnerPowerShellPath, "utf8");
assert.equal(defaultModel.sourceAudit.sourceCommit, currentHead, "默认 Android V8 目标证据执行器必须绑定当前 HEAD。");
assert.match(defaultMarkdown, new RegExp(escapeRegExp(`JSBRADGE_RUNNER_SOURCE_COMMIT='${currentHead}'`)));
assert.match(defaultPowerShell, new RegExp(escapeRegExp(`$env:JSBRADGE_RUNNER_SOURCE_COMMIT='${currentHead}'`)));

assert.doesNotMatch(combined, mojibakePattern, "Android V8 目标证据执行器必须保持中文可读，不能包含乱码。");
assert.doesNotMatch(combined, /MVP|demo 性质|可以最终验收|finalFullPlatformCommercialClosed=true/i);

console.log("最终商业 Android V8 目标证据执行器回归门禁通过。");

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

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
