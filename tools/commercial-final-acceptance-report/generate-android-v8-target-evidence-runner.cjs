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
const defaultMumuAdbConnectEndpoint = "127.0.0.1:16384";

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
    androidAdbDefaults: detectAndroidAdbDefaults(),
    canNotifyFinalAcceptance: false,
    claimBoundary: "当前不能通知最终验收。该执行器只负责在 Android x86_64 V8 目标环境采集真实 V8 证据；目标 ABI 必须同构，设备 primaryAbi、APK entry、runtime artifact、V8 SDK targetArchitecture 必须全部为 x86_64。只有最终闭合门禁通过并由最终报告明确允许后，才允许进入最终验收通知。",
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
      "JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS",
    ],
    requiredDeviceSignals: [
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
    ],
    forbiddenDeviceSignals: [
      "primaryAbi!=x86_64",
      "targetArchitecture=arm64-v8a",
      "apkRuntimeEntry.path=lib/arm64-v8a/libjsbradge_runtime.so",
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
    "> 本文件由 `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs` 生成，用于在 Android x86_64 V8 目标环境采集 V8 target evidence，并复验最终证据包边界；目标 ABI 必须同构。",
    "",
    "## 声明边界",
    "",
    `- ${model.claimBoundary}`,
    "- 本执行器不替代真实 Android 设备、真实 APK、真实 runtime artifact 或真实启动日志。",
    "- 目标设备必须满足 `ro.product.cpu.abi=x86_64`；APK 内必须包含 `lib/x86_64/libjsbradge_runtime.so`，证据必须声明 `targetArchitecture=x86_64`，不允许通过 native bridge 运行其他 ABI 作为闭合证据。",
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
    "## Android ADB 默认发现",
    "",
    ...renderAndroidAdbDefaultsMarkdown(model.androidAdbDefaults),
    "",
    "## 必须出现的设备与运行信号（含 typed binding smoke。",
    "",
    ...model.requiredDeviceSignals.map(signal => `- \`${signal}\``),
    "",
    "## 禁止作为闭合证据的信。",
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
    "x86_64",
    "targetArchitecture=x86_64",
    "$env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS",
    "function connect_adb_endpoints",
    "connect_adb_endpoints",
    "--adb-connect-endpoint",
    "typed binding smoke",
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

function renderAndroidAdbDefaultsMarkdown(defaults) {
  if (!defaults || !defaults.adbBin) {
    return [
      "- 未发现 MuMu adb；默认使用 `adb`。如使用 MuMu，请在环境模板中设置 `ADB_BIN` 和 `JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS`。",
    ];
  }
  return [
    `- 已发现 ${defaults.provider} adb：\`${defaults.adbBin}\``,
    `- 默认 adb connect endpoint：\`${defaults.adbConnectEndpoints.join(",")}\``,
    "- 该默认值只降低本机采集配置成本；最终仍必须由 `native-v8-target-evidence` 证明 Android x86_64 目标真实启动、TS dispatch smoke 和 typed binding smoke。",
  ];
}

function renderEnvExample(model) {
  const defaults = {
    ADB_BIN: model.androidAdbDefaults?.adbBin || "adb",
    JSBRADGE_ANDROID_V8_PACKAGE: "org.godotengine.jsbradge",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: ".generated-checks/native-v8-target-evidence/input",
    JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS: "30",
    JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS: "1000",
    JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS: (model.androidAdbDefaults?.adbConnectEndpoints || []).join(","),
  };
  return [
    "# JsBradge Android V8 目标证据执行器环境变量模板。",
    "# 该模板只用于准备 Android x86_64 V8 目标证据，不代表最终商业闭合。目标 ABI 必须同构，不能用 native bridge 代替 x86_64 runtime 证据。",
    "",
    ...model.requiredEnvironment.map(name => `$env:${name}=''`),
    ...model.optionalEnvironment.map(name => `$env:${name}='${escapePowerShell(defaults[name] || "")}'`),
    "",
  ].join("\n");
}

function detectAndroidAdbDefaults() {
  const mumuAdb = findMumuAdb();
  if (!mumuAdb) {
    return {
      provider: "adb",
      adbBin: "adb",
      adbConnectEndpoints: [],
    };
  }
  return {
    provider: "mumu",
    adbBin: mumuAdb,
    adbConnectEndpoints: [defaultMumuAdbConnectEndpoint],
  };
}

function findMumuAdb() {
  const roots = resolveMumuRootCandidates();
  for (const rootDir of roots) {
    const direct = path.join(rootDir, "nx_device", "12.0", "shell", "adb.exe");
    if (isFile(direct)) {
      return direct;
    }
    const nxDeviceDir = path.join(rootDir, "nx_device");
    if (!isDirectory(nxDeviceDir)) {
      continue;
    }
    const versions = fs.readdirSync(nxDeviceDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort()
      .reverse();
    for (const version of versions) {
      const candidate = path.join(nxDeviceDir, version, "shell", "adb.exe");
      if (isFile(candidate)) {
        return candidate;
      }
    }
  }
  return "";
}

function resolveMumuRootCandidates() {
  const envRoots = String(process.env.JSBRADGE_MUMU_ROOTS || process.env.JSBRADGE_MUMU_ROOT || "")
    .split(/[;,]/)
    .map(item => item.trim())
    .filter(Boolean);
  const commonRoots = [
    "D:\\soft\\MuMu\\MuMuPlayer",
    "C:\\Program Files\\Netease\\MuMuPlayerGlobal-12.0",
    "C:\\Program Files\\Netease\\MuMuPlayer-12.0",
  ];
  return Array.from(new Set([...envRoots, ...commonRoots]))
    .map(item => path.resolve(item));
}

function renderPowerShell(model) {
  const defaultAdbBin = model.androidAdbDefaults?.adbBin || "adb";
  const defaultAdbConnectEndpoints = (model.androidAdbDefaults?.adbConnectEndpoints || []).join(",");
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
    "function connect_adb_endpoints {",
    "  if ([string]::IsNullOrWhiteSpace($env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS)) { return }",
    "  $env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | ForEach-Object {",
    "    Write-Host \"[JsBradge] adb connect $_\"",
    "    $Output=& $AdbCommand connect $_ 2>&1",
    "    $ExitCode=$LASTEXITCODE",
    "    if ($Output) { Write-Host ($Output | Out-String).Trim() }",
    "    if ($ExitCode -ne 0) { Write-Host \"[JsBradge] adb connect failed: $_\" }",
    "  }",
    "}",
    "",
    `$AdbCommand=if ($env:ADB_BIN) { $env:ADB_BIN } else { '${escapePowerShell(defaultAdbBin)}' }`,
    "$env:JSBRADGE_ANDROID_V8_PACKAGE=if ($env:JSBRADGE_ANDROID_V8_PACKAGE) { $env:JSBRADGE_ANDROID_V8_PACKAGE } else { 'org.godotengine.jsbradge' }",
    "$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR=if ($env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR) { $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR } else { '.generated-checks/native-v8-target-evidence/input' }",
    "$env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS=if ($env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS) { $env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS } else { '30' }",
    "$env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS=if ($env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS) { $env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS } else { '1000' }",
    `$env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS=if ($env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS) { $env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS } else { '${escapePowerShell(defaultAdbConnectEndpoints)}' }`,
    `$env:JSBRADGE_RUNNER_SOURCE_COMMIT='${escapePowerShell(model.sourceAudit.sourceCommit)}'`,
    "$CurrentSourceCommit=git rev-parse HEAD",
    "if ($CurrentSourceCommit.Trim() -ne $env:JSBRADGE_RUNNER_SOURCE_COMMIT) {",
    "  throw \"Android V8 目标证据执行器绑定的提交与当前 HEAD 不一致：runner=$env:JSBRADGE_RUNNER_SOURCE_COMMIT current=$($CurrentSourceCommit.Trim())\"",
    "}",
    "$env:JSBRADGE_SOURCE_COMMIT=$CurrentSourceCommit.Trim()",
    "",
    "require_command 'git'",
    "require_command 'npm'",
    "require_command $AdbCommand",
    "require_env 'JSBRADGE_ANDROID_V8_SERIAL'",
    "require_clean_git_worktree",
    "connect_adb_endpoints",
    "",
    "$PrimaryAbi=adb_getprop 'ro.product.cpu.abi'",
    "$AbiList=adb_getprop 'ro.product.cpu.abilist'",
    "$NativeBridge=adb_getprop 'ro.dalvik.vm.native.bridge'",
    "Write-Host \"ro.product.cpu.abi=$PrimaryAbi\"",
    "Write-Host \"ro.product.cpu.abilist=$AbiList\"",
    "Write-Host \"ro.dalvik.vm.native.bridge=$NativeBridge\"",
    "$AbiItems=$AbiList.Split(',') | ForEach-Object { $_.Trim() }",
    "$HasX64RuntimeAbi=($PrimaryAbi -eq 'x86_64')",
    "if (-not $HasX64RuntimeAbi) {",
    "  throw \"Android V8 商业目标证据要求 primaryAbi=x86_64；primaryAbi=$PrimaryAbi abiList=$AbiList nativeBridge=$NativeBridge。\"",
    "}",
    "",
    "Write-Host 'Android V8 目标环境预检通过：具备 x86_64 runtime ABI。'",
    "if ($PreflightOnly) {",
    "  Write-Host 'Android V8 目标证据预检通过，未执行证据采集。'",
    "  exit 0",
    "}",
    "",
    "New-Item -ItemType Directory -Force $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR | Out-Null",
    "Write-Host 'Android V8 目标证据必须包含以下运行信号（含 typed binding smoke）：'",
    ...model.requiredDeviceSignals.map(signal => `Write-Host '- ${escapePowerShell(signal)}'`),
    "Write-Host 'Android V8 目标证据禁止包含以下回退信号。'",
    ...model.forbiddenDeviceSignals.map(signal => `Write-Host '- ${escapePowerShell(signal)}'`),
    "",
    "invoke_step 'npm run collect:native-v8-windows-target-evidence'",
    "$AdbConnectArgs=''",
    "if ($env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS) {",
    "  $env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | ForEach-Object {",
    "    $AdbConnectArgs += \" --adb-connect-endpoint $(quote_cmd_arg $_)\"",
    "  }",
    "}",
    "$CollectAndroidCommand=\"npm run collect:native-v8-android-device-evidence -- --serial $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_SERIAL) --adb $(quote_cmd_arg $AdbCommand) --package $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_PACKAGE) --output-dir $(quote_cmd_arg $env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR) --target-architecture x86_64 --logcat-attempts $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS) --logcat-delay-ms $(quote_cmd_arg $env:JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS)\"",
    "$CollectAndroidCommand += $AdbConnectArgs",
    "invoke_step $CollectAndroidCommand",
    "invoke_step 'npm run collect:native-v8-target-evidence'",
    "invoke_step 'npm run validate:native-v8-target-evidence-closed'",
    "invoke_step 'npm run validate:commercial-final-evidence-package'",
    "invoke_step 'npm run validate:commercial-final-closure'",
    "",
  ].join("\n");
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(filePath) {
  try {
    return fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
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
