#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { summarizeAdbDeviceState } = require("../commercial-final-acceptance-report/adb-device-state.cjs");
const { EXPECTED_TS_SMOKE_LOG_PREFIX } = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");
const { EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX } = require("../commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");
const {
  hasExplicitV8SdkInput,
  resolveConfiguredPuertsV8BackendRoot,
  resolvePuertsV8Backend,
} = require("./puerts-v8-backend.cjs");
const { assertNativeRuntimeArtifactFresh } = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "android-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-v8-target-evidence", "input");
const defaultPackageName = "org.godotengine.jsbradge";
const adbOutputMaxBuffer = 32 * 1024 * 1024;
const utf8Bom = "\ufeff";
const defaultMumuAdbConnectEndpoint = "127.0.0.1:16384";
const androidTargetContracts = {
  x86_64: {
    targetArchitecture: "x86_64",
    runtimeArch: "x86_64",
    apkAbi: "x86_64",
    v8BackendArch: "x64",
    sconsArch: "x86_64",
  },
};

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const packageName = options.packageName || defaultPackageName;
    const adbDefaults = resolveAndroidAdbDefaults(options);
    const adbCommand = adbDefaults.command;
    const adbPrefixArgs = options.adbArgs || adbDefaults.prefixArgs || [];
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
    const adbConnectEndpoints = resolveAdbConnectEndpoints(options.adbConnectEndpoints, adbDefaults.connectEndpoints);
    const mumuDiagnostics = inspectMumuDiagnostics({
      adbCommand,
      shellConfigPaths: resolveMumuShellConfigPaths(options.mumuShellConfigs),
    });
    const device = resolveDeviceWithDiagnostics({
      adbCommand,
      adbPrefixArgs,
      serial: options.serial,
      outputDir,
      adbConnectEndpoints,
      mumuDiagnostics,
    });
    const deviceAbi = inspectAndroidDeviceAbi(adbCommand, adbPrefixArgs, device.serial);
    const targetContract = selectAndroidV8TargetContract({
      requestedTargetArchitecture: options.targetArchitecture,
      deviceAbi,
      outputDir,
      serial: device.serial,
    });
    const v8Backend = v8BackendRoot ? resolvePuertsV8Backend(v8BackendRoot, "android", targetContract.v8BackendArch) : null;
    assertAndroidV8TargetDeviceAbi({
      adbCommand,
      adbPrefixArgs,
      serial: device.serial,
      outputDir,
      deviceAbi,
      targetContract,
    });
    const apk = requireExistingFile(path.join(project, "build", "android-embedded-js", "JsBradge.apk"), "Android V8 staging APK");
    const runtimeArtifact = requireExistingFile(
      path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", targetContract.runtimeArch, "libjsbradge_runtime.so"),
      "Android V8 runtime artifact",
    );
    assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: resolveFreshnessSourceArtifact(project, runtimeArtifact),
      artifactLabel: `android-v8-${targetContract.runtimeArch}`,
    });
    const apkRuntimeEntry = `lib/${targetContract.apkAbi}/libjsbradge_runtime.so`;
    requireApkRuntimeEntryMatchesArtifact(apk, apkRuntimeEntry, runtimeArtifact);
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR || (v8Backend && v8Backend.includeDir), "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || process.env.JSBRADGE_V8_ANDROID_LIB_DIR || (v8Backend && v8Backend.libDir), "--v8-lib-dir");
    const v8Libs = requireString(options.v8Libs || process.env.JSBRADGE_V8_LIBS || (v8Backend && v8Backend.libs), "--v8-libs");
    const buildCommand = options.buildCommand || defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot, targetContract);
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
      "--target-architecture", targetContract.targetArchitecture,
      "--apk-runtime-entry", apkRuntimeEntry,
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

function resolveFreshnessSourceArtifact(project, fallbackArtifactPath) {
  const manifestPath = path.join(project, "addons", "jsbradge_runtime", "native-runtime-selection.json");
  if (!isFile(manifestPath)) {
    return fallbackArtifactPath;
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const sourceArtifact = String(manifest.sourceArtifact || "");
    if (sourceArtifact) {
      const candidate = path.join(root, "godot-js-bridge-demo", sourceArtifact);
      if (isFile(candidate)) {
        return candidate;
      }
      const projectCandidate = path.join(project, sourceArtifact);
      if (isFile(projectCandidate)) {
        return projectCandidate;
      }
    }
  } catch {
    return fallbackArtifactPath;
  }
  return fallbackArtifactPath;
}

function resolveDeviceWithDiagnostics({ adbCommand, adbPrefixArgs, serial, outputDir, adbConnectEndpoints, mumuDiagnostics }) {
  try {
    return resolveDevice(adbCommand, adbPrefixArgs, serial);
  } catch (error) {
    if (error && error.reasonCode === "no_authorized_android_device" && adbConnectEndpoints.length > 0) {
      const adbConnectAttempts = connectAdbEndpoints(adbCommand, adbPrefixArgs, adbConnectEndpoints);
      try {
        return resolveDevice(adbCommand, adbPrefixArgs, serial);
      } catch (connectError) {
        if (connectError && connectError.adbDeviceState) {
          connectError.adbDeviceState = enhanceAdbDeviceStateWithMumuDiagnostics(connectError.adbDeviceState, mumuDiagnostics);
          connectError.message = createAdbDeviceStateError(connectError.reasonCode || "adb_device_unavailable", connectError.adbDeviceState);
          writeAndroidDeviceDiagnostics({
            outputDir,
            reason: connectError.reasonCode || "adb_device_unavailable",
            adbCommand,
            adbPrefixArgs,
            serial,
            adbDeviceState: connectError.adbDeviceState,
            adbConnectAttempts,
            mumuDiagnostics,
          });
        }
        throw connectError;
      }
    }
    if (error && error.adbDeviceState) {
      error.adbDeviceState = enhanceAdbDeviceStateWithMumuDiagnostics(error.adbDeviceState, mumuDiagnostics);
      error.message = createAdbDeviceStateError(error.reasonCode || "adb_device_unavailable", error.adbDeviceState);
      writeAndroidDeviceDiagnostics({
        outputDir,
        reason: error.reasonCode || "adb_device_unavailable",
        adbCommand,
        adbPrefixArgs,
        serial,
        adbDeviceState: error.adbDeviceState,
        adbConnectAttempts: [],
        mumuDiagnostics,
      });
    }
    throw error;
  }
}

function connectAdbEndpoints(adbCommand, adbPrefixArgs, endpoints) {
  return endpoints.map(endpoint => {
    const result = spawnAdbCommand(adbCommand, [...adbPrefixArgs, "connect", endpoint], {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: adbOutputMaxBuffer,
      windowsHide: true,
    });
    const stdout = result.stdout || "";
    const stderr = result.stderr || "";
    return {
      endpoint,
      ok: isSuccessfulAdbConnectResult(result, stdout, stderr),
      status: result.status,
      stdout,
      stderr,
      error: result.error ? result.error.message || String(result.error) : "",
    };
  });
}

function isSuccessfulAdbConnectResult(result, stdout, stderr) {
  if (result.error || result.status !== 0) {
    return false;
  }
  const text = `${stdout || ""}\n${stderr || ""}`.toLowerCase();
  if (/(cannot connect|failed to connect|unable to connect|connection refused|actively refused|refused|timed out|拒绝)/i.test(text)) {
    return false;
  }
  return /(connected to|already connected to)/i.test(text);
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
  const result = spawnAdbCommand(adbCommand, [...adbPrefixArgs, "devices"], {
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

function enhanceAdbDeviceStateWithMumuDiagnostics(state, mumuDiagnostics) {
  if (!state || !mumuDiagnostics || !mumuDiagnostics.recommendation) {
    return state;
  }
  return {
    ...state,
    recommendation: mumuDiagnostics.recommendation,
  };
}

function inspectMumuDiagnostics({ adbCommand, shellConfigPaths }) {
  const configPaths = Array.from(new Set([
    ...shellConfigPaths,
    ...inferMumuShellConfigPaths(adbCommand),
  ]));
  const configs = configPaths.map(inspectMumuShellConfig);
  const existingConfigs = configs.filter(config => config.exists);
  const disabledConfigs = existingConfigs.filter(config => config.adbDebugMode === "0" || config.adbDebugEnabled === false);
  const recommendation = disabledConfigs.length > 0
    ? "MuMu ADB 调试当前关闭（adb_debug.mode=0）；请在 MuMu 设置中开启 ADB 调试，完全重启模拟器后重新采集 Android V8 target evidence。"
    : "";
  return {
    detected: existingConfigs.length > 0,
    configs,
    adbDebugDisabled: disabledConfigs.length > 0,
    recommendation,
  };
}

function inspectMumuShellConfig(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    return {
      path: resolved,
      exists: false,
      adbDebugMode: null,
      adbDebugEnabled: null,
      error: "",
    };
  }
  try {
    const json = JSON.parse(fs.readFileSync(resolved, "utf8"));
    const mode = json && json.player && json.player.advanced && json.player.advanced.adb_debug
      ? String(json.player.advanced.adb_debug.mode ?? "")
      : "";
    return {
      path: resolved,
      exists: true,
      adbDebugMode: mode || null,
      adbDebugEnabled: mode ? mode !== "0" : null,
      error: "",
    };
  } catch (error) {
    return {
      path: resolved,
      exists: true,
      adbDebugMode: null,
      adbDebugEnabled: null,
      error: error && error.message ? error.message : String(error),
    };
  }
}

function inferMumuShellConfigPaths(adbCommand) {
  const resolved = path.resolve(adbCommand || "");
  const normalized = resolved.replace(/\\/g, "/");
  const marker = "/nx_device/";
  const markerIndex = normalized.toLowerCase().indexOf(marker);
  if (markerIndex < 0) {
    return [];
  }
  const mumuRoot = normalized.slice(0, markerIndex);
  const vmsDir = path.join(mumuRoot, "vms");
  if (!fs.existsSync(vmsDir) || !fs.statSync(vmsDir).isDirectory()) {
    return [];
  }
  return fs.readdirSync(vmsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(vmsDir, entry.name, "configs", "shell_config.json"));
}

function writeAndroidDeviceDiagnostics({ outputDir, reason, adbCommand, adbPrefixArgs, serial, adbDeviceState, adbConnectAttempts, mumuDiagnostics }) {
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
    adbConnectAttempts: adbConnectAttempts || [],
    mumuDiagnostics: mumuDiagnostics && mumuDiagnostics.detected ? mumuDiagnostics : undefined,
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: (mumuDiagnostics && mumuDiagnostics.recommendation) || adbDeviceState.recommendation || "连接 Android 设备，开启 USB 调试并授权后重新采集 Android V8 target evidence。",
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
    ...renderMumuDiagnosticsMarkdown(report.mumuDiagnostics),
    ...renderAdbConnectAttemptsMarkdown(report.adbConnectAttempts),
    `- 建议: ${report.nextAction}`,
    `- 下一步命令: \`${report.nextCommand}\``,
    "",
  ].join("\n");
}

function renderMumuDiagnosticsMarkdown(mumuDiagnostics) {
  if (!mumuDiagnostics || !mumuDiagnostics.detected) {
    return [];
  }
  return [
    "- MuMu 诊断:",
    ...mumuDiagnostics.configs.map(config => {
      const mode = config.adbDebugMode == null ? "unknown" : config.adbDebugMode;
      const enabled = config.adbDebugEnabled == null ? "unknown" : String(config.adbDebugEnabled);
      const error = config.error ? `; error=${singleLine(config.error)}` : "";
      return `  - ${config.path}: exists=${config.exists}; adb_debug.mode=${mode}; adbDebugEnabled=${enabled}${error}`;
    }),
  ];
}

function renderAdbConnectAttemptsMarkdown(attempts) {
  if (!Array.isArray(attempts) || attempts.length === 0) {
    return ["- adb connect 尝试: 无"];
  }
  return [
    "- adb connect 尝试:",
    ...attempts.map(attempt => `  - ${attempt.endpoint}: ${attempt.ok ? "ok" : "failed"}; status=${attempt.status}; stdout=${singleLine(attempt.stdout)}; stderr=${singleLine(attempt.stderr)}; error=${singleLine(attempt.error)}`),
  ];
}

function selectAndroidV8TargetContract({ requestedTargetArchitecture, deviceAbi, outputDir, serial }) {
  if (requestedTargetArchitecture) {
    const requested = normalizeAndroidTargetArchitecture(requestedTargetArchitecture);
    const contract = androidTargetContracts[requested];
    if (!contract) {
      throw new Error(`android_v8_target_unsupported_architecture:${requestedTargetArchitecture}`);
    }
    if (deviceAbi.primaryAbi === contract.apkAbi) {
      return contract;
    }
    writeAndroidDeviceAbiDiagnostics({
      outputDir,
      serial,
      deviceAbi,
      requiredRuntimeAbi: contract.apkAbi,
    });
    throw new Error(`android_v8_target_requires_x86_64_runtime_abi:required=${contract.apkAbi}; primaryAbi=${deviceAbi.primaryAbi || "unknown"}`);
  }

  const primary = normalizeAndroidTargetArchitecture(deviceAbi.primaryAbi);
  if (primary && androidTargetContracts[primary]) {
    return androidTargetContracts[primary];
  }

  writeAndroidDeviceAbiDiagnostics({
    outputDir,
    serial,
    deviceAbi,
    requiredRuntimeAbi: "x86_64",
  });
  throw new Error(`android_v8_target_requires_x86_64_runtime_abi:${deviceAbi.primaryAbi || "unknown"}`);
}

function normalizeAndroidTargetArchitecture(value) {
  const normalized = String(value || "").trim();
  if (normalized === "x64") return "x86_64";
  return normalized;
}

function assertAndroidV8TargetDeviceAbi({ deviceAbi, serial, outputDir, targetContract }) {
  const nativeBridge = String(deviceAbi.nativeBridge || "").trim();
  if (deviceAbi.primaryAbi === targetContract.apkAbi) {
    return deviceAbi;
  }
  writeAndroidDeviceAbiDiagnostics({
    outputDir,
    serial,
    deviceAbi,
    requiredRuntimeAbi: targetContract.apkAbi,
  });
  throw new Error([
    "android_v8_target_requires_x86_64_runtime_abi",
    `serial=${serial}`,
    `requiredPrimaryAbi=${targetContract.apkAbi}`,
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

function writeAndroidDeviceAbiDiagnostics({ outputDir, serial, deviceAbi, requiredRuntimeAbi }) {
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  const nativeBridge = String(deviceAbi.nativeBridge || "").trim();
  const requiredAbi = requiredRuntimeAbi || "x86_64";
  discardStaleAndroidEvidence(outputDir);
  const report = {
    schemaVersion: 1,
    generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
    ok: false,
    reason: "android_v8_target_requires_x86_64_runtime_abi",
    generatedAt: new Date().toISOString(),
    serial,
    requiredRuntimeAbi: requiredAbi,
    requiredPrimaryAbi: requiredAbi,
    deviceAbi,
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: `请使用 primaryAbi=${requiredAbi} 的 Android 目标重新采集 Android V8 target evidence；x86_64 模拟器必须使用 x86_64 runtime、APK entry 和 Android/x64 V8 SDK。`,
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
      lastLog.includes("dispatcherBackend=native-typed-binding") &&
      lastLog.includes(EXPECTED_TS_SMOKE_LOG_PREFIX) &&
      lastLog.includes(EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX)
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
  return spawnAdbCommand(adbCommand, [...adbPrefixArgs, "-s", serial, "shell", "cmd", "activity", "unlock-user", "0", "00", "00"], {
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
  const result = spawnAdbCommand(adbCommand, [...adbPrefixArgs, "-s", serial, "shell", "dumpsys", "mount"], {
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
  const result = spawnAdbCommand(adbCommand, [...prefixArgs, ...args], {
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

function spawnAdbCommand(command, args, options) {
  return childProcess.spawnSync(command, args, {
    ...options,
    shell: isWindowsCommandScript(command),
  });
}

function isWindowsCommandScript(command) {
  return /\.(cmd|bat)$/i.test(String(command || ""));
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
      case "--adb-connect-endpoint":
        options.adbConnectEndpoints = options.adbConnectEndpoints || [];
        options.adbConnectEndpoints.push(next);
        index += 1;
        break;
      case "--mumu-shell-config":
        options.mumuShellConfigs = options.mumuShellConfigs || [];
        options.mumuShellConfigs.push(next);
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
      case "--target-architecture":
        options.targetArchitecture = next;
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

function resolveAndroidAdbDefaults(options) {
  if (options.adb) {
    return {
      command: options.adb,
      prefixArgs: [],
      connectEndpoints: [],
      provider: "explicit",
    };
  }
  if (process.env.ADB_BIN) {
    return {
      command: process.env.ADB_BIN,
      prefixArgs: [],
      connectEndpoints: [],
      provider: "env",
    };
  }
  const mumuAdb = findMumuAdb();
  if (mumuAdb) {
    return {
      command: mumuAdb,
      prefixArgs: [],
      connectEndpoints: [defaultMumuAdbConnectEndpoint],
      provider: "mumu",
    };
  }
  return {
    command: "adb",
    prefixArgs: [],
    connectEndpoints: [],
    provider: "default",
  };
}

function findMumuAdb() {
  for (const rootDir of resolveMumuRootCandidates()) {
    const nxDeviceDir = path.join(rootDir, "nx_device");
    const directCandidates = [
      path.join(nxDeviceDir, "12.0", "shell", "adb.exe"),
      path.join(nxDeviceDir, "12.0", "shell", "adb.cmd"),
      path.join(nxDeviceDir, "12.0", "shell", "adb"),
    ];
    const direct = directCandidates.find(isFile);
    if (direct) {
      return direct;
    }
    if (!isDirectory(nxDeviceDir)) {
      continue;
    }
    const versions = fs.readdirSync(nxDeviceDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort()
      .reverse();
    for (const version of versions) {
      const versionCandidates = [
        path.join(nxDeviceDir, version, "shell", "adb.exe"),
        path.join(nxDeviceDir, version, "shell", "adb.cmd"),
        path.join(nxDeviceDir, version, "shell", "adb"),
      ];
      const candidate = versionCandidates.find(isFile);
      if (candidate) {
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

function resolveAdbConnectEndpoints(cliEndpoints, defaultEndpoints = []) {
  const envEndpoints = String(process.env.JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS || "")
    .split(",")
    .map(endpoint => endpoint.trim())
    .filter(Boolean);
  const configuredEndpoints = [...(cliEndpoints || []), ...envEndpoints]
    .map(endpoint => String(endpoint || "").trim())
    .filter(Boolean);
  const endpoints = configuredEndpoints.length > 0 ? configuredEndpoints : defaultEndpoints;
  return Array.from(new Set(endpoints));
}

function resolveMumuShellConfigPaths(cliPaths) {
  const envPaths = String(process.env.JSBRADGE_MUMU_SHELL_CONFIGS || process.env.JSBRADGE_MUMU_SHELL_CONFIG || "")
    .split(/[;,]/)
    .map(item => item.trim())
    .filter(Boolean);
  const paths = [...(cliPaths || []), ...envPaths]
    .map(item => String(item || "").trim())
    .filter(Boolean);
  return Array.from(new Set(paths));
}

function defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot, targetContract) {
  const arch = targetContract && targetContract.sconsArch || "arm64";
  if (v8BackendRoot) {
    return [
      "python -m SCons -C native/jsbradge_runtime",
      "platform=android",
      `arch=${arch}`,
      "target=template_release",
      "runtime_variant=v8",
      `v8_backend_root=${v8BackendRoot}`,
    ].join(" ");
  }
  return [
    "python -m SCons -C native/jsbradge_runtime",
    "platform=android",
    `arch=${arch}`,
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

function singleLine(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text || "-";
}

function sleep(ms) {
  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
