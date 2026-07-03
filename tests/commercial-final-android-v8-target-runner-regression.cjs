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
const mumuRoot = path.join(outputDir, "MuMuPlayer");
const mumuAdb = path.join(mumuRoot, "nx_device", "12.0", "shell", process.platform === "win32" ? "adb.exe" : "adb");
const mojibakePattern = createVisibleMojibakePattern();

fs.mkdirSync(path.dirname(mumuAdb), { recursive: true });
fs.writeFileSync(mumuAdb, "", "utf8");

assert.equal(
  packageJson.scripts["generate:commercial-final-android-v8-target-runner"],
  "node tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-android-v8-target-runner"],
  "npm run generate:commercial-final-android-v8-target-runner && node tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs --check && node tests/commercial-final-android-v8-target-runner-regression.cjs",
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
    JSBRADGE_MUMU_ROOTS: mumuRoot,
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
    JSBRADGE_MUMU_ROOTS: mumuRoot,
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
assert.deepEqual(model.androidAdbDefaults, {
  provider: "mumu",
  adbBin: mumuAdb,
  adbConnectEndpoints: ["127.0.0.1:16384"],
});
assert.deepEqual(model.requiredEnvironment, [
  "JSBRADGE_ANDROID_V8_SERIAL",
]);
assert.deepEqual(model.optionalEnvironment, [
  "ADB_BIN",
  "JSBRADGE_ANDROID_V8_PACKAGE",
  "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  "JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS",
  "JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS",
  "JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS",
]);
assert.deepEqual(model.requiredDeviceSignals, [
  "ro.product.cpu.abi=x86_64",
  "Android targetArchitecture=x86_64",
  "apkRuntimeEntry.path=lib/x86_64/libjsbradge_runtime.so",
  "runtimeBackend=v8",
  "runtimeKind=embedded-js",
  "dispatcherBackend=native-typed-binding",
  "basketball-shoot",
  "BasketballController.onPointerPressed",
  "typedBindingSmoke.dispatcherContract=native-typed-binding",
  "typedBindingSmoke.objectStore=ok",
  "typedBindingSmoke.result=ok",
  "apkRuntimeEntry.matchesRuntimeArtifact=true",
]);
assert.deepEqual(model.forbiddenDeviceSignals, [
  "primaryAbi!=x86_64",
  "targetArchitecture=arm64-v8a",
  "apkRuntimeEntry.path=lib/arm64-v8a/libjsbradge_runtime.so",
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
  "function connect_adb_endpoints",
  "connect_adb_endpoints",
  "ro.product.cpu.abi",
  "ro.product.cpu.abilist",
  "ro.dalvik.vm.native.bridge",
  "x86_64",
  "npm run collect:native-v8-windows-target-evidence",
  "npm run collect:native-v8-android-device-evidence",
  "npm run collect:native-v8-target-evidence",
  "npm run validate:native-v8-target-evidence-closed",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:commercial-final-closure",
  "$env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS",
  "--adb-connect-endpoint",
]) {
  assert.match(powershell, new RegExp(escapeRegExp(token)), `PowerShell runner 必须包含 ${token}`);
  assert.match(markdown, new RegExp(escapeRegExp(token)), `Markdown 说明必须包含 ${token}`);
}

for (const token of [
  "typed binding smoke",
  "typedBindingSmoke.dispatcherContract=native-typed-binding",
  "typedBindingSmoke.result=ok",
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
assert.match(runbook, /JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS/);
assert.match(runbook, /--adb-connect-endpoint/);
assert.match(runbook, /ro\.product\.cpu\.abi=x86_64/);
assert.match(runbook, /targetArchitecture=x86_64/);
assert.doesNotMatch(runbook, /abiList contains arm64-v8a|nativeBridge=libnb\.so|PAPI dispatch smoke|papiDispatchSmoke|papi\.node\.get/);
assert.doesNotMatch(runbook, /x86_64`? 模拟器[\s\S]{0,40}不能闭合 Android V8 商业目标证据/);
assert.match(combined, /dispatcherBackend=native-typed-binding/);
assert.match(combined, /typed binding smoke/);
assert.match(combined, /typedBindingSmoke\.dispatcherContract=native-typed-binding/);
assert.match(combined, /typedBindingSmoke\.result=ok/);
assert.doesNotMatch(combined, /abiList contains arm64-v8a|nativeBridge=libnb\.so|papiDispatchSmoke|papi\.node\.get|PAPI dispatch smoke/);
assert.match(powershell, /function quote_cmd_arg/, "PowerShell runner 必须提供命令行参数转义函数，支持 ADB_BIN 和证据目录带空格。");
assert.match(powershell, /--adb \$\(quote_cmd_arg \$AdbCommand\)/, "Android V8 采集命令必须转义 ADB_BIN，避免 Android SDK 安装路径带空格时失败。");
assert.match(powershell, /--output-dir \$\(quote_cmd_arg \$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR\)/, "Android V8 采集命令必须转义 evidence output dir，避免交接包目录带空格时失败。");
assert.match(powershell, /--serial \$\(quote_cmd_arg \$env:JSBRADGE_ANDROID_V8_SERIAL\)/, "Android V8 采集命令必须统一转义 serial 参数。");

assert.match(powershell, /--target-architecture x86_64/, "Android V8 runner must collect x86_64 target evidence for emulator ABI parity.");
assert.match(powershell, /JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS/, "Android V8 runner must expose emulator adb connect endpoints.");
assert.match(powershell, /--adb-connect-endpoint/, "Android V8 runner must forward configured adb connect endpoints to the collector.");
assert.match(powershell, new RegExp(escapeRegExp(mumuAdb)), "PowerShell runner must default to detected MuMu adb when ADB_BIN is not set.");
assert.match(powershell, /127\.0\.0\.1:16384/, "PowerShell runner must default to MuMu local adb endpoint when detected.");
assert.match(markdown, /MuMu/);
assert.match(markdown, /127\.0\.0\.1:16384/);
assert.match(envExample, new RegExp(`^\\$env:ADB_BIN='${escapeRegExp(escapePowerShellForTest(mumuAdb))}'$`, "m"));
assert.match(envExample, /^\$env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS='127\.0\.0\.1:16384'$/m);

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

function escapePowerShellForTest(value) {
  return String(value).replace(/'/g, "''");
}
