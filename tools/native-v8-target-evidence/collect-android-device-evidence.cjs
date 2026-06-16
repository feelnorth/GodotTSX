#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { summarizeAdbDeviceState } = require("../commercial-final-acceptance-report/adb-device-state.cjs");
const { EXPECTED_TS_SMOKE_LOG_PREFIX } = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");
const { EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX } = require("../commercial-final-acceptance-report/papi-dispatch-smoke-contract.cjs");
const {
  hasExplicitV8SdkInput,
  resolveConfiguredPuertsV8BackendRoot,
  resolvePuertsV8Backend,
} = require("./puerts-v8-backend.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "android-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-v8-target-evidence", "input");
const defaultPackageName = "org.godotengine.jsbradge";
const adbOutputMaxBuffer = 32 * 1024 * 1024;
const utf8Bom = "\ufeff";

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const packageName = options.packageName || defaultPackageName;
    const adbCommand = options.adb || process.env.ADB_BIN || "adb";
    const adbPrefixArgs = options.adbArgs || [];
    const hasExplicitSdk = hasExplicitV8SdkInput([
      options.v8IncludeDir,
      process.env.JSBRADGE_V8_INCLUDE_DIR,
      options.v8LibDir,
      process.env.JSBRADGE_V8_ANDROID_LIB_DIR,
      options.v8Libs,
      process.env.JSBRADGE_V8_LIBS,
    ]);
    const v8BackendRoot = resolveConfiguredPuertsV8BackendRoot({
      rootDir: root,
      explicitBackendRoot: options.v8BackendRoot,
      allowDiscovery: !hasExplicitSdk,
    });
    const v8Backend = v8BackendRoot ? resolvePuertsV8Backend(v8BackendRoot, "android") : null;
    const device = resolveDeviceWithDiagnostics({
      adbCommand,
      adbPrefixArgs,
      serial: options.serial,
      outputDir,
    });
    const deviceAbi = assertAndroidV8TargetDeviceAbi({
      adbCommand,
      adbPrefixArgs,
      serial: device.serial,
      outputDir,
    });
    const apk = requireExistingFile(path.join(project, "build", "android-embedded-js", "JsBradge.apk"), "Android V8 staging APK");
    const runtimeArtifact = requireExistingFile(
      path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so"),
      "Android V8 runtime artifact",
    );
    requireApkRuntimeEntryMatchesArtifact(apk, "lib/arm64-v8a/libjsbradge_runtime.so", runtimeArtifact);
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR || (v8Backend && v8Backend.includeDir), "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || process.env.JSBRADGE_V8_ANDROID_LIB_DIR || (v8Backend && v8Backend.libDir), "--v8-lib-dir");
    const v8Libs = requireString(options.v8Libs || process.env.JSBRADGE_V8_LIBS || (v8Backend && v8Backend.libs), "--v8-libs");
    const buildCommand = options.buildCommand || defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot);
    const logPath = path.join(outputDir, "logs", "android-v8-startup.log");

    ensureAndroidUserUnlocked({
      adbCommand,
      adbPrefixArgs,
      serial: device.serial,
      timeoutMs: options.userUnlockTimeoutMs,
    });
    waitForAndroidPrimaryStorageMounted({
      adbCommand,
      adbPrefixArgs,
      serial: device.serial,
      outputDir,
      attempts: options.storageMountAttempts,
      delayMs: options.storageMountDelayMs,
      timeoutMs: options.storageMountTimeoutMs,
    });
    runAdb(adbCommand, adbPrefixArgs, device.serial, ["install", "-r", apk], {
      timeout: parsePositiveInteger(options.installTimeoutMs, 600000),
      label: "adb_install",
    });
    runAdb(adbCommand, adbPrefixArgs, device.serial, ["logcat", "-c"], { timeout: 30000, label: "adb_logcat_clear" });
    launchAndroidApp(adbCommand, adbPrefixArgs, device.serial, packageName);

    const logText = captureLogcat(adbCommand, adbPrefixArgs, device.serial, options.logcatAttempts, options.logcatDelayMs);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, logText, "utf8");

    const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
    const collectArgs = [
      collector,
      "--platform", "android",
      "--artifact", runtimeArtifact,
      "--apk", apk,
      "--startup-log", logPath,
      "--v8-include-dir", v8IncludeDir,
      "--v8-lib-dir", v8LibDir,
      "--v8-libs", v8Libs,
      "--target-architecture", "arm64-v8a",
      "--target-device-serial", device.serial,
      "--target-device-primary-abi", deviceAbi.primaryAbi,
      "--target-device-abi-list", deviceAbi.abiList,
      "--target-device-native-bridge", deviceAbi.nativeBridge,
      "--build-command", buildCommand,
      "--output-dir", outputDir,
    ];
    if (v8BackendRoot) {
      collectArgs.push("--v8-backend-root", v8BackendRoot);
    }
    const collectResult = childProcess.spawnSync(process.execPath, collectArgs, {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (collectResult.stdout) process.stdout.write(collectResult.stdout);
    if (collectResult.stderr) process.stderr.write(collectResult.stderr);
    if (collectResult.error) throw collectResult.error;
    if (collectResult.status !== 0) {
      throw new Error(`android_v8_evidence_collection_failed:${collectResult.status}`);
    }

    console.log(`已从 Android 设备 ${device.serial} 采集原生 V8 目标证据：${relative(path.join(outputDir, "android.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function resolveDeviceWithDiagnostics({ adbCommand, adbPrefixArgs, serial, outputDir }) {
  try {
    return resolveDevice(adbCommand, adbPrefixArgs, serial);
  } catch (error) {
    if (error && error.adbDeviceState) {
      writeAndroidDeviceDiagnostics({
        outputDir,
        reason: error.reasonCode || "adb_device_unavailable",
        adbCommand,
        adbPrefixArgs,
        serial,
        adbDeviceState: error.adbDeviceState,
      });
    }
    throw error;
  }
}

function resolveDevice(adbCommand, adbPrefixArgs, serial) {
  const adbDeviceState = inspectAdbDeviceState(adbCommand, adbPrefixArgs);
  const devices = adbDeviceState.authorizedDevices.map(deviceSerial => ({
    serial: deviceSerial,
    state: "device",
  }));
  if (serial) {
    const matched = devices.find(device => device.serial === serial);
    if (!matched) {
      throw createAdbDeviceStateException(`no_authorized_android_device:${serial}`, adbDeviceState);
    }
    return matched;
  }
  if (devices.length === 0) {
    throw createAdbDeviceStateException("no_authorized_android_device", adbDeviceState);
  }
  if (devices.length > 1) {
    throw new Error(`multiple_android_devices:${devices.map(device => device.serial).join(",")}; pass --serial`);
  }
  return devices[0];
}

function inspectAdbDeviceState(adbCommand, adbPrefixArgs) {
  const result = childProcess.spawnSync(adbCommand, [...adbPrefixArgs, "devices"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: adbOutputMaxBuffer,
    windowsHide: true,
  });

  return summarizeAdbDeviceState({
    ok: !result.error && result.status === 0,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? result.error.message || String(result.error) : "",
    command: [adbCommand, ...adbPrefixArgs].join(" "),
  });
}

function createAdbDeviceStateError(code, state) {
  return [
    code,
    `ADB 状态=${state.status}`,
    `授权设备=${formatList(state.authorizedDevices)}`,
    `未授权设备=${formatList(state.unauthorizedDevices)}`,
    `offline 设备=${formatList(state.offlineDevices)}`,
    `建议=${state.recommendation}`,
  ].join("；");
}

function createAdbDeviceStateException(code, state) {
  const error = new Error(createAdbDeviceStateError(code, state));
  error.reasonCode = String(code).split(":")[0];
  error.adbDeviceState = state;
  return error;
}

function writeAndroidDeviceDiagnostics({ outputDir, reason, adbCommand, adbPrefixArgs, serial, adbDeviceState }) {
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  discardStaleAndroidEvidence(outputDir);
  const report = {
    schemaVersion: 1,
    generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
    ok: false,
    reason,
    generatedAt: new Date().toISOString(),
    outputDir: relative(outputDir),
    adbCommand,
    adbArgs: adbPrefixArgs,
    requestedSerial: serial || "",
    adbDeviceState,
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: adbDeviceState.recommendation || "连接 Android 设备，开启 USB 调试并授权后重新采集 Android V8 target evidence。",
  };
  fs.mkdirSync(diagnosticsDir, { recursive: true });
  fs.rmSync(path.join(outputDir, "android-device-diagnostics.json"), { force: true });
  fs.rmSync(path.join(outputDir, "android-device-diagnostics.md"), { force: true });
  fs.writeFileSync(path.join(diagnosticsDir, "android-device-diagnostics.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  writeUtf8BomTextFile(path.join(diagnosticsDir, "android-device-diagnostics.md"), renderAndroidDeviceDiagnosticsMarkdown(report));
}

function renderAndroidDeviceDiagnosticsMarkdown(report) {
  return [
    "# Android V8 target evidence 设备诊断",
    "",
    "> 该文件由 Android V8 target evidence 采集器在无法选择授权设备时生成。它不是闭合证据，只用于说明当前为什么不能采集真实 Android V8 target evidence。",
    "",
    `- ok: ${report.ok}`,
    `- reason: ${report.reason}`,
    `- ADB 状态: ${report.adbDeviceState.status}`,
    `- 授权设备: ${formatList(report.adbDeviceState.authorizedDevices)}`,
    `- 未授权设备: ${formatList(report.adbDeviceState.unauthorizedDevices)}`,
    `- offline 设备: ${formatList(report.adbDeviceState.offlineDevices)}`,
    `- 建议: ${report.nextAction}`,
    `- 下一步命令: \`${report.nextCommand}\``,
    "",
  ].join("\n");
}

function assertAndroidV8TargetDeviceAbi({ adbCommand, adbPrefixArgs, serial, outputDir }) {
  const deviceAbi = inspectAndroidDeviceAbi(adbCommand, adbPrefixArgs, serial);
  const nativeBridge = String(deviceAbi.nativeBridge || "").trim();
  const abiList = String(deviceAbi.abiList || "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);
  if (deviceAbi.primaryAbi === "arm64-v8a" || abiList.includes("arm64-v8a")) {
    return deviceAbi;
  }
  writeAndroidDeviceAbiDiagnostics({
    outputDir,
    serial,
    deviceAbi,
  });
  throw new Error([
    "android_v8_target_requires_arm64_runtime_capable_device_or_emulator",
    `serial=${serial}`,
    `primaryAbi=${deviceAbi.primaryAbi || "unknown"}`,
    `abiList=${deviceAbi.abiList || "unknown"}`,
    `nativeBridge=${nativeBridge || "none"}`,
  ].join("; "));
}

function inspectAndroidDeviceAbi(adbCommand, adbPrefixArgs, serial) {
  return {
    primaryAbi: runAdbGetprop(adbCommand, adbPrefixArgs, serial, "ro.product.cpu.abi"),
    abiList: runAdbGetprop(adbCommand, adbPrefixArgs, serial, "ro.product.cpu.abilist"),
    nativeBridge: runAdbGetprop(adbCommand, adbPrefixArgs, serial, "ro.dalvik.vm.native.bridge"),
  };
}

function runAdbGetprop(adbCommand, adbPrefixArgs, serial, property) {
  const result = runAdb(adbCommand, adbPrefixArgs, serial, ["shell", "getprop", property], {
    timeout: 30000,
    label: `adb_getprop_${property.replace(/[^a-z0-9]+/gi, "_")}`,
  });
  return String(result.stdout || "").trim();
}

function writeAndroidDeviceAbiDiagnostics({ outputDir, serial, deviceAbi }) {
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  const nativeBridge = String(deviceAbi.nativeBridge || "").trim();
  discardStaleAndroidEvidence(outputDir);
  const report = {
    schemaVersion: 1,
    generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
    ok: false,
    reason: "android_v8_target_requires_arm64_runtime_capable_device_or_emulator",
    generatedAt: new Date().toISOString(),
    serial,
    requiredRuntimeAbi: "arm64-v8a",
    deviceAbi,
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: "请使用支持 arm64-v8a runtime ABI 的真机或模拟器重新采集 Android V8 target evidence；x86_64 模拟器可通过 native bridge 验证，但 abiList 必须包含 arm64-v8a。",
  };
  fs.mkdirSync(diagnosticsDir, { recursive: true });
  fs.writeFileSync(path.join(diagnosticsDir, "android-v8-device-abi-diagnostics.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  writeUtf8BomTextFile(path.join(diagnosticsDir, "android-v8-device-abi-diagnostics.md"), [
    "# Android V8 target evidence ABI 诊断",
    "",
    "> 该文件由 Android V8 target evidence 采集器生成。它不是闭合证据，只说明当前设备为什么不能用于 Android V8 商业目标证据采集。",
    "",
    `- ok: ${report.ok}`,
    `- reason: ${report.reason}`,
    `- serial: ${serial}`,
    `- requiredPrimaryAbi: ${report.requiredPrimaryAbi}`,
    `- primaryAbi: ${deviceAbi.primaryAbi || "unknown"}`,
    `- abiList: ${deviceAbi.abiList || "unknown"}`,
    `- nativeBridge: ${nativeBridge || "none"}`,
    `- 下一步: ${report.nextAction}`,
    `- 命令: \`${report.nextCommand}\``,
    "",
  ].join("\n"));
}

function captureLogcat(adbCommand, adbPrefixArgs, serial, attempts = 30, delayMs = 1000) {
  const maxAttempts = Number(attempts || 5);
  const waitMs = Number(delayMs || 1000);
  let lastLog = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = runAdb(adbCommand, adbPrefixArgs, serial, ["logcat", "-d"], {
      timeout: 60000,
      label: "adb_logcat_dump",
    });
    lastLog = `${result.stdout}\n${result.stderr}`;
    if (
      lastLog.includes("[jsbradge-startup-summary]") &&
      lastLog.includes("runtimeBackend=v8") &&
      lastLog.includes("runtimeKind=embedded-js") &&
      lastLog.includes("dispatcherBackend=native-cpp") &&
      lastLog.includes(EXPECTED_TS_SMOKE_LOG_PREFIX) &&
      lastLog.includes(EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX)
    ) {
      return lastLog;
    }
    sleep(waitMs);
  }
  return lastLog;
}

function launchAndroidApp(adbCommand, adbPrefixArgs, serial, packageName) {
  const component = resolveAndroidLauncherComponent(adbCommand, adbPrefixArgs, serial, packageName);
  runAdb(adbCommand, adbPrefixArgs, serial, ["shell", "am", "start", "-n", component], { timeout: 30000, label: "adb_launch" });
}

function resolveAndroidLauncherComponent(adbCommand, adbPrefixArgs, serial, packageName) {
  const result = runAdb(adbCommand, adbPrefixArgs, serial, [
    "shell",
    "cmd",
    "package",
    "resolve-activity",
    "--brief",
    packageName,
  ], { timeout: 30000, label: "adb_resolve_launcher" });
  const component = `${result.stdout || ""}\n${result.stderr || ""}`
    .split(/\r?\n/)
    .map(line => line.trim())
    .reverse()
    .find(line => /^[^\s/]+\/[^\s/]+$/.test(line));
  if (!component) {
    throw new Error(`adb_resolve_launcher_failed:${packageName}`);
  }
  return component;
}

function ensureAndroidUserUnlocked({ adbCommand, adbPrefixArgs, serial, timeoutMs }) {
  const commandTimeoutMs = parsePositiveInteger(timeoutMs, 10000);
  return childProcess.spawnSync(adbCommand, [...adbPrefixArgs, "-s", serial, "shell", "cmd", "activity", "unlock-user", "0", "00", "00"], {
    cwd: root,
    encoding: "utf8",
    timeout: commandTimeoutMs,
    maxBuffer: adbOutputMaxBuffer,
    windowsHide: true,
  });
}

function waitForAndroidPrimaryStorageMounted({ adbCommand, adbPrefixArgs, serial, outputDir, attempts, delayMs, timeoutMs }) {
  const maxAttempts = parsePositiveInteger(attempts, 30);
  const waitMs = parseNonNegativeInteger(delayMs, 1000);
  const commandTimeoutMs = parsePositiveInteger(timeoutMs, 5000);
  let lastState = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const state = inspectAndroidPrimaryStorageMount(adbCommand, adbPrefixArgs, serial, commandTimeoutMs);
    lastState = state;
    if (state.mounted) {
      return state;
    }
    if (attempt < maxAttempts) {
      sleep(waitMs);
    }
  }

  writeAndroidStorageDiagnostics({
    outputDir,
    serial,
    attempts: maxAttempts,
    delayMs: waitMs,
    timeoutMs: commandTimeoutMs,
    lastState,
  });
  throw new Error(renderAndroidStorageMountError({ serial, attempts: maxAttempts, lastState }));
}

function inspectAndroidPrimaryStorageMount(adbCommand, adbPrefixArgs, serial, timeoutMs) {
  const result = childProcess.spawnSync(adbCommand, [...adbPrefixArgs, "-s", serial, "shell", "dumpsys", "mount"], {
    cwd: root,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: adbOutputMaxBuffer,
    windowsHide: true,
  });
  const stdout = result.stdout || "";
  const stderr = result.stderr || "";
  const text = `${stdout}\n${stderr}`;
  const primaryStorageBlock = extractPrimaryStorageBlock(text);
  return {
    ok: !result.error && result.status === 0,
    mounted: !result.error && result.status === 0 && hasMountedPrimaryStorage(text),
    stdout,
    stderr,
    error: result.error ? result.error.message || String(result.error) : "",
    status: result.status,
    primaryStorageLine: primaryStorageBlock.join(" | "),
  };
}

function extractPrimaryStorageBlock(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => line.includes("VolumeInfo{emulated;0}"));
  if (start < 0) {
    const primaryStorageLine = lines.find(line => line.includes("Primary storage UUID"));
    return primaryStorageLine ? [primaryStorageLine] : [];
  }
  const block = [];
  for (let index = start; index < Math.min(lines.length, start + 8); index += 1) {
    const line = lines[index].trim();
    if (line) {
      block.push(line);
    }
    if (index > start && /^VolumeInfo\{/.test(line)) {
      break;
    }
  }
  return block;
}

function hasMountedPrimaryStorage(text) {
  return extractPrimaryStorageBlock(text).some(line => /\bstate=MOUNTED\b/.test(line));
}

function writeAndroidStorageDiagnostics({ outputDir, serial, attempts, delayMs, timeoutMs, lastState }) {
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  discardStaleAndroidEvidence(outputDir);
  const report = {
    schemaVersion: 1,
    generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
    ok: false,
    reason: "android_primary_storage_not_mounted",
    generatedAt: new Date().toISOString(),
    serial,
    attempts,
    delayMs,
    timeoutMs,
    lastState: sanitizeStorageStateForDiagnostics(lastState),
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: "等待模拟器或真机完成主存储挂载后重新采集 Android V8 target evidence。",
  };
  fs.mkdirSync(diagnosticsDir, { recursive: true });
  fs.writeFileSync(path.join(diagnosticsDir, "android-storage-diagnostics.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  writeUtf8BomTextFile(path.join(diagnosticsDir, "android-storage-diagnostics.md"), renderAndroidStorageDiagnosticsMarkdown(report));
}

function sanitizeStorageStateForDiagnostics(state) {
  if (!state) {
    return null;
  }
  return {
    ok: state.ok,
    mounted: state.mounted,
    status: state.status,
    error: state.error,
    primaryStorageLine: state.primaryStorageLine,
    stdoutTail: tailText(state.stdout),
    stderrTail: tailText(state.stderr),
  };
}

function tailText(value) {
  return String(value || "").slice(-4000);
}

function renderAndroidStorageDiagnosticsMarkdown(report) {
  return [
    "# Android V8 target evidence 主存储诊断",
    "",
    "> 该文件由 Android V8 target evidence 采集器在主存储未挂载时生成。它不是闭合证据，只用于说明为什么不能启动目标 App 采集真实日志。",
    "",
    `- ok: ${report.ok}`,
    `- reason: ${report.reason}`,
    `- serial: ${report.serial}`,
    `- attempts: ${report.attempts}`,
    `- delayMs: ${report.delayMs}`,
    `- timeoutMs: ${report.timeoutMs}`,
    `- lastMounted: ${report.lastState ? report.lastState.mounted : false}`,
    `- lastPrimaryStorageLine: ${report.lastState ? report.lastState.primaryStorageLine || "无" : "无"}`,
    `- 下一步: ${report.nextAction}`,
    `- 命令: \`${report.nextCommand}\``,
    "",
  ].join("\n");
}

function renderAndroidStorageMountError({ serial, attempts, lastState }) {
  const details = lastState
    ? `lastMounted=${lastState.mounted}; lastStatus=${lastState.status}; lastError=${lastState.error || "none"}; lastLine=${lastState.primaryStorageLine || "none"}`
    : "lastState=none";
  return `android_primary_storage_not_mounted:${serial}; attempts=${attempts}; ${details}`;
}

function runAdb(adbCommand, adbPrefixArgs, serial, args, options) {
  return runAdbRaw(adbCommand, [...adbPrefixArgs, "-s", serial], args, options);
}

function runAdbRaw(adbCommand, prefixArgs, args, options) {
  const result = childProcess.spawnSync(adbCommand, [...prefixArgs, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: options.timeout,
    maxBuffer: adbOutputMaxBuffer,
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(`${options.label}_failed:${result.error.message || String(result.error)}`);
  }
  if (result.status !== 0) {
    throw new Error(`${options.label}_failed:${result.stderr || result.stdout}`);
  }
  return result;
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--project":
        options.project = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--adb":
        options.adb = next;
        index += 1;
        break;
      case "--adb-arg":
        options.adbArgs = options.adbArgs || [];
        options.adbArgs.push(next);
        index += 1;
        break;
      case "--serial":
        options.serial = next;
        index += 1;
        break;
      case "--package":
        options.packageName = next;
        index += 1;
        break;
      case "--v8-include-dir":
        options.v8IncludeDir = next;
        index += 1;
        break;
      case "--v8-lib-dir":
        options.v8LibDir = next;
        index += 1;
        break;
      case "--v8-libs":
        options.v8Libs = next;
        index += 1;
        break;
      case "--v8-backend-root":
        options.v8BackendRoot = next;
        index += 1;
        break;
      case "--build-command":
        options.buildCommand = next;
        index += 1;
        break;
      case "--logcat-attempts":
        options.logcatAttempts = next;
        index += 1;
        break;
      case "--logcat-delay-ms":
        options.logcatDelayMs = next;
        index += 1;
        break;
      case "--storage-mount-attempts":
        options.storageMountAttempts = next;
        index += 1;
        break;
      case "--storage-mount-delay-ms":
        options.storageMountDelayMs = next;
        index += 1;
        break;
      case "--storage-mount-timeout-ms":
        options.storageMountTimeoutMs = next;
        index += 1;
        break;
      case "--user-unlock-timeout-ms":
        options.userUnlockTimeoutMs = next;
        index += 1;
        break;
      case "--install-timeout-ms":
        options.installTimeoutMs = next;
        index += 1;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot) {
  if (v8BackendRoot) {
    return [
      "python -m SCons -C native/jsbradge_runtime",
      "platform=android",
      "arch=arm64",
      "target=template_release",
      "runtime_variant=v8",
      `v8_backend_root=${v8BackendRoot}`,
    ].join(" ");
  }
  return [
    "python -m SCons -C native/jsbradge_runtime",
    "platform=android",
    "arch=arm64",
    "target=template_release",
    "runtime_variant=v8",
    `v8_include_dir=${v8IncludeDir}`,
    `v8_lib_dir=${v8LibDir}`,
    `v8_libs=${v8Libs}`,
  ].join(" ");
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} 必须提供。`);
  }
  return value;
}

function requireExistingFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} 指向的文件不存在：${filePath}`);
  }
  return path.resolve(filePath);
}

function requireApkRuntimeEntryMatchesArtifact(apkPath, expectedEntry, runtimeArtifactPath) {
  const entry = readZipEntry(apkPath, expectedEntry);
  if (!entry) {
    throw new Error(`android_v8_apk_runtime_missing:${expectedEntry}`);
  }
  const apkRuntimeSha256 = sha256Buffer(entry.content);
  const runtimeArtifactSha256 = sha256File(runtimeArtifactPath);
  if (apkRuntimeSha256 !== runtimeArtifactSha256) {
    throw new Error(`android_v8_apk_runtime_mismatch:${expectedEntry}:apk=${apkRuntimeSha256}:artifact=${runtimeArtifactSha256}`);
  }
}

function readZipEntry(zipPath, expectedEntry) {
  const buffer = fs.readFileSync(zipPath);
  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new Error(`android_v8_apk_invalid_zip:${zipPath}`);
  }
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralDirectoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`android_v8_apk_invalid_central_directory:${zipPath}`);
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) {
      throw new Error(`android_v8_apk_invalid_entry_name:${zipPath}`);
    }
    const name = buffer.subarray(nameStart, nameEnd).toString("utf8").replace(/\\/g, "/");
    if (name === expectedEntry) {
      return {
        compressionMethod,
        content: readZipLocalEntryContent(buffer, zipPath, {
          compressionMethod,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        }),
      };
    }
    offset = nameEnd + extraLength + commentLength;
  }
  return null;
}

function readZipLocalEntryContent(buffer, zipPath, entry) {
  const localHeaderOffset = entry.localHeaderOffset;
  if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
    throw new Error(`android_v8_apk_invalid_local_header:${zipPath}`);
  }
  const nameLength = buffer.readUInt16LE(localHeaderOffset + 26);
  const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataStart = localHeaderOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error(`android_v8_apk_invalid_entry_data:${zipPath}`);
  }
  const data = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return Buffer.from(data);
  }
  if (entry.compressionMethod === 8) {
    const inflated = zlib.inflateRawSync(data);
    if (inflated.length !== entry.uncompressedSize) {
      throw new Error(`android_v8_apk_invalid_deflated_size:${zipPath}`);
    }
    return inflated;
  }
  throw new Error(`android_v8_apk_unsupported_compression:${entry.compressionMethod}`);
}

function findEndOfCentralDirectory(buffer) {
  const minimumSize = 22;
  const maxCommentLength = 0xffff;
  const start = Math.max(0, buffer.length - minimumSize - maxCommentLength);
  for (let offset = buffer.length - minimumSize; offset >= start; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      return offset;
    }
  }
  return -1;
}

function requireExistingDirectory(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} 指向的目录不存在：${value}`);
  }
  return resolved;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function discardStaleAndroidEvidence(outputDir) {
  fs.rmSync(path.join(outputDir, "android.json"), { force: true });
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  for (const fileName of [
    "android-device-diagnostics.json",
    "android-device-diagnostics.md",
    "android-v8-device-abi-diagnostics.json",
    "android-v8-device-abi-diagnostics.md",
    "android-storage-diagnostics.json",
    "android-storage-diagnostics.md",
  ]) {
    fs.rmSync(path.join(diagnosticsDir, fileName), { force: true });
  }
}

function writeUtf8BomTextFile(filePath, content) {
  fs.writeFileSync(filePath, `${utf8Bom}${content}`, "utf8");
}

function parsePositiveInteger(value, defaultValue) {
  const parsed = Number(value || defaultValue);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`invalid_positive_integer:${value}`);
  }
  return parsed;
}

function parseNonNegativeInteger(value, defaultValue) {
  const parsed = Number(value ?? defaultValue);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`invalid_non_negative_integer:${value}`);
  }
  return parsed;
}

function formatList(items) {
  return Array.isArray(items) && items.length > 0 ? items.join(",") : "无";
}

function sleep(ms) {
  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
