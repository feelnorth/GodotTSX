#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const generatedBy = "tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs";
const defaultOutputDir = path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputDir = path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TARGET_RUNNER_DIR || defaultOutputDir);

main();

function main() {
  try {
    const files = {
      json: path.join(outputDir, "android-v8-target-evidence-runner.json"),
      markdown: path.join(outputDir, "android-v8-target-evidence-runner.md"),
      powershell: path.join(outputDir, "android-v8-target-evidence-runner.ps1"),
      envExample: path.join(outputDir, "android-v8-target-evidence-runner.env.example.ps1"),
    };
    const checkMode = process.argv.includes("--check");
    const model = createModel({
      generatedAt: checkMode ? readExistingGeneratedAt(files.json) : "",
    });
    model.generatedFiles = files;

    const outputs = {
      [files.json]: `${JSON.stringify(model, null, 2)}\n`,
      [files.markdown]: withUtf8Bom(renderMarkdown(model)),
      [files.powershell]: withUtf8Bom(renderPowerShell(model)),
      [files.envExample]: withUtf8Bom(renderEnvExample(model)),
    };

    if (checkMode) {
      for (const [filePath, expected] of Object.entries(outputs)) {
        assertFresh(filePath, expected);
      }
      console.log("最终商业 Android V8 目标证据执行器已是最新。");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    for (const [filePath, content] of Object.entries(outputs)) {
      fs.writeFileSync(filePath, content, "utf8");
    }
    console.log(`已生成最终商业 Android V8 目标证据执行器：${relative(files.json)}`);
    console.log(`已生成最终商业 Android V8 目标证据执行器：${relative(files.markdown)}`);
    console.log(`已生成最终商业 Android V8 目标证据执行器：${relative(files.powershell)}`);
    console.log(`已生成最终商业 Android V8 目标证据执行器：${relative(files.envExample)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createModel(options = {}) {
  return {
    schemaVersion: 1,
    generatedBy,
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
      generatedAt: options.generatedAt || new Date().toISOString(),
    },
    canNotifyFinalAcceptance: false,
    claimBoundary: "当前不能通知最终验收。该执行器只负责在 Android V8 目标环境采集 V8 证据；目标可以是真机，也可以是 abiList 包含 arm64-v8a 的模拟器。只有最终闭合门禁通过并由最终报告明确允许后，才允许进入最终验收通知。",
    preflightCommand: "powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1 -PreflightOnly",
    requiredEnvironment: [
      "JSBRADGE_ANDROID_V8_SERIAL",
    ],
    optionalEnvironment: [
      "ADB_BIN",
      "JSBRADGE_ANDROID_V8_PACKAGE",
      "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
      "JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS",
      "JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS",
    ],
    requiredDeviceSignals: [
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
    ],
    forbiddenDeviceSignals: [
      "abiList missing arm64-v8a",
      "dispatcherBackend=gd-reference",
      "fallbackApplied=true",
      "selectionPolicy=fallback",
    ],
    commands: [
      "npm run collect:native-v8-windows-target-evidence",
      "npm run collect:native-v8-android-device-evidence",
      "npm run collect:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence-closed",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
    ],
  };
}

function renderMarkdown(model) {
  return [
    "# Android V8 目标证据执行器",
    "",
    "> 本文件由 `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs` 生成，用于在 Android V8 目标环境采集 V8 target evidence，并复验最终证据包边界；目标可以是真机，也可以是 abiList 包含 arm64-v8a 的模拟器。",
    "",
    "## 声明边界",
    "",
    `- ${model.claimBoundary}`,
    "- 本执行器不替代真实 Android 设备、真实 APK、真实 runtime artifact 或真实启动日志。",
    "- 目标可以是真机，也可以是 `ro.product.cpu.abilist` 包含 `arm64-v8a` 的模拟器；`primaryAbi=x86_64` 且 `nativeBridge=libnb.so` 的模拟器可以作为本轮 Android V8 目标证据，但必须证明 APK 真实运行、V8 后端和 smoke 证据齐全。",
    "- PowerShell 脚本会绑定当前 git commit，并在执行前检查工作区、命令、ADB 设备和 runtime ABI。",
    "- 预检模式只验证命令、工作区、环境变量和 Android 目标设备 ABI，不执行证据采集命令。",
    "",
    "## 必填环境变量",
    "",
    ...model.requiredEnvironment.map(name => `- \`${name}\``),
    "",
    "## 可选环境变量",
    "",
    ...model.optionalEnvironment.map(name => `- \`${name}\``),
    "",
    "## 必须出现的设备与运行信号（含 PAPI dispatch smoke）",
    "",
    ...model.requiredDeviceSignals.map(signal => `- \`${signal}\``),
    "",
    "## 禁止作为闭合证据的信号",
    "",
    ...model.forbiddenDeviceSignals.map(signal => `- \`${signal}\``),
    "",
    "## 执行命令",
    "",
    ...model.commands.map(command => `- \`${command}\``),
    "",
    "## PowerShell 关键约束",
    "",
    "```powershell",
    "param([switch]$PreflightOnly)",
    "git rev-parse HEAD",
    `JSBRADGE_RUNNER_SOURCE_COMMIT='${model.sourceAudit.sourceCommit}'`,
    "git status --short",
    "require_env 'JSBRADGE_ANDROID_V8_SERIAL'",
    "require_command 'git'",
    "require_command 'npm'",
    "require_command $AdbCommand",
    "ro.product.cpu.abi",
    "ro.product.cpu.abilist",
    "ro.dalvik.vm.native.bridge",
    "arm64-v8a",
    "libnb.so",
    "npm run collect:native-v8-windows-target-evidence",
    "npm run collect:native-v8-android-device-evidence",
    "npm run collect:native-v8-target-evidence",
    "npm run validate:native-v8-target-evidence-closed",
    "npm run validate:commercial-final-evidence-package",
    "npm run validate:commercial-final-closure",
    "```",
    "",
    "## 执行方式",
    "",
    "```powershell",
    ". .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1",
    "powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1 -PreflightOnly",
    "powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1",
    "```",
    "",
  ].join("\n");
}

function renderEnvExample(model) {
  const defaults = {
    ADB_BIN: "adb",
    JSBRADGE_ANDROID_V8_PACKAGE: "org.godotengine.jsbradge",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: ".generated-checks/native-v8-target-evidence/input",
    JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS: "30",
    JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS: "1000",
  };
  return [
    "# JsBradge Android V8 目标证据执行器环境变量模板。",
    "# 该模板只用于准备 Android V8 目标证据，不代表最终商业闭合。目标可以是真机，也可以是 abiList 包含 arm64-v8a 的模拟器。",
    "",
    ...model.requiredEnvironment.map(name => `$env:${name}=''`),
    ...model.optionalEnvironment.map(name => `$env:${name}='${escapePowerShell(defaults[name] || "")}'`),
    "",
  ].join("\n");
}

function renderPowerShell(model) {
  return [
    "param([switch]$PreflightOnly)",
    "$ErrorActionPreference='Stop'",
    "",
    "$ScriptDir=Split-Path -Parent $MyInvocation.MyCommand.Path",
    "$RepoRoot=Resolve-Path (Join-Path $ScriptDir '..\\..')",
    "Set-Location $RepoRoot",
    "",
    "function require_env {",
    "  param([Parameter(Mandatory=$true)][string]$Name)",
    "  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($Name))) {",
    "    throw \"缺少必填环境变量: $Name\"",
    "  }",
    "}",
    "",
    "function require_command {",
    "  param([Parameter(Mandatory=$true)][string]$CommandName)",
    "  $resolved=Get-Command $CommandName -ErrorAction SilentlyContinue",
    "  if (-not $resolved) {",
    "    throw \"缺少 Android V8 目标证据采集所需命令: $CommandName\"",
    "  }",
    "}",
    "",
    "function invoke_step {",
    "  param([Parameter(Mandatory=$true)][string]$Command)",
    "  Write-Host \"[JsBradge] $Command\"",
    "  cmd /d /s /c $Command",
    "  if ($LASTEXITCODE -ne 0) { throw \"命令执行失败: $Command\" }",
    "}",
    "",
    "function quote_cmd_arg {",
    "  param([AllowNull()][string]$Value)",
    "  if ($null -eq $Value) { return '\"\"' }",
    "  return '\"' + $Value.Replace('\"', '\\\"') + '\"'",
    "}",
    "",
    "function require_clean_git_worktree {",
    "  $StatusOutput=git status --short",
    "  if ($StatusOutput) {",
    "    Write-Host $StatusOutput",
    "    throw 'Android V8 目标证据采集要求干净工作区。'",
    "  }",
    "}",
    "",
    "function adb_getprop {",
    "  param([Parameter(Mandatory=$true)][string]$Property)",
    "  $Value=& $AdbCommand -s $env:JSBRADGE_ANDROID_V8_SERIAL shell getprop $Property",
    "  if ($LASTEXITCODE -ne 0) { throw \"ADB getprop 失败: $Property\" }",
    "  return ($Value | Out-String).Trim()",
    "}",
    "",
    "$AdbCommand=if ($env:ADB_BIN) { $env:ADB_BIN } else { 'adb' }",
    "$env:JSBRADGE_ANDROID_V8_PACKAGE=if ($env:JSBRADGE_ANDROID_V8_PACKAGE) { $env:JSBRADGE_ANDROID_V8_PACKAGE } else { 'org.godotengine.jsbradge' }",
    "$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR=if ($env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR) { $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR } else { '.generated-checks/native-v8-target-evidence/input' }",
    "$env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS=if ($env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS) { $env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS } else { '30' }",
    "$env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS=if ($env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS) { $env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS } else { '1000' }",
    `$env:JSBRADGE_RUNNER_SOURCE_COMMIT='${escapePowerShell(model.sourceAudit.sourceCommit)}'`,
    "$CurrentSourceCommit=git rev-parse HEAD",
    "if ($CurrentSourceCommit.Trim() -ne $env:JSBRADGE_RUNNER_SOURCE_COMMIT) {",
    "  throw \"Android V8 目标证据执行器绑定的提交与当前 HEAD 不一致: runner=$env:JSBRADGE_RUNNER_SOURCE_COMMIT current=$($CurrentSourceCommit.Trim())\"",
    "}",
    "$env:JSBRADGE_SOURCE_COMMIT=$CurrentSourceCommit.Trim()",
    "",
    "require_command 'git'",
    "require_command 'npm'",
    "require_command $AdbCommand",
    "require_env 'JSBRADGE_ANDROID_V8_SERIAL'",
    "require_clean_git_worktree",
    "",
    "$PrimaryAbi=adb_getprop 'ro.product.cpu.abi'",
    "$AbiList=adb_getprop 'ro.product.cpu.abilist'",
    "$NativeBridge=adb_getprop 'ro.dalvik.vm.native.bridge'",
    "Write-Host \"ro.product.cpu.abi=$PrimaryAbi\"",
    "Write-Host \"ro.product.cpu.abilist=$AbiList\"",
    "Write-Host \"ro.dalvik.vm.native.bridge=$NativeBridge\"",
    "$AbiItems=$AbiList.Split(',') | ForEach-Object { $_.Trim() }",
    "$HasArm64RuntimeAbi=($PrimaryAbi -eq 'arm64-v8a') -or ($AbiItems -contains 'arm64-v8a')",
    "if (-not $HasArm64RuntimeAbi) {",
    "  throw \"Android V8 商业目标证据要求 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a；primaryAbi=$PrimaryAbi abiList=$AbiList nativeBridge=$NativeBridge。\"",
    "}",
    "",
    "Write-Host 'Android V8 目标环境预检通过：具备 arm64-v8a runtime ABI。'",
    "if ($PreflightOnly) {",
    "  Write-Host 'Android V8 目标证据预检通过，未执行证据采集。'",
    "  exit 0",
    "}",
    "",
    "New-Item -ItemType Directory -Force $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR | Out-Null",
    "Write-Host 'Android V8 目标证据必须包含以下运行信号（含 PAPI dispatch smoke）：'",
    ...model.requiredDeviceSignals.map(signal => `Write-Host '- ${escapePowerShell(signal)}'`),
    "Write-Host 'Android V8 目标证据禁止包含以下回退信号：'",
    ...model.forbiddenDeviceSignals.map(signal => `Write-Host '- ${escapePowerShell(signal)}'`),
    "",
    "invoke_step 'npm run collect:native-v8-windows-target-evidence'",
    "$CollectAndroidCommand=\"npm run collect:native-v8-android-device-evidence -- --serial $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_SERIAL) --adb $(quote_cmd_arg $AdbCommand) --package $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_PACKAGE) --output-dir $(quote_cmd_arg $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR) --logcat-attempts $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS) --logcat-delay-ms $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS)\"",
    "invoke_step $CollectAndroidCommand",
    "invoke_step 'npm run collect:native-v8-target-evidence'",
    "invoke_step 'npm run validate:native-v8-target-evidence-closed'",
    "invoke_step 'npm run validate:commercial-final-evidence-package'",
    "invoke_step 'npm run validate:commercial-final-closure'",
    "",
  ].join("\n");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少 Android V8 目标证据执行器：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Android V8 目标证据执行器不是最新：${relative(filePath)}`);
  }
}

function readExistingGeneratedAt(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }
  try {
    const existing = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return existing.sourceAudit && typeof existing.sourceAudit.generatedAt === "string"
      ? existing.sourceAudit.generatedAt
      : "";
  } catch {
    return "";
  }
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "git rev-parse HEAD failed.");
  }
  return result.stdout.trim();
}

function escapePowerShell(value) {
  return String(value).replace(/'/g, "''");
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
