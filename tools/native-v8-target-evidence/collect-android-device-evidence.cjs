#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { summarizeAdbDeviceState } = require("../commercial-final-acceptance-report/adb-device-state.cjs");
const { EXPECTED_TS_SMOKE_LOG_PREFIX } = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "android-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-v8-target-evidence", "input");
const defaultPackageName = "org.godotengine.jsbradge";

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const packageName = options.packageName || defaultPackageName;
    const adbCommand = options.adb || process.env.ADB_BIN || "adb";
    const adbPrefixArgs = options.adbArgs || [];
    const device = resolveDevice(adbCommand, adbPrefixArgs, options.serial);
    const apk = requireExistingFile(path.join(project, "build", "android-embedded-js", "JsBradge.apk"), "Android V8 staging APK");
    const runtimeArtifact = requireExistingFile(
      path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so"),
      "Android V8 runtime artifact",
    );
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR, "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || process.env.JSBRADGE_V8_ANDROID_LIB_DIR, "--v8-lib-dir");
    const v8Libs = requireString(options.v8Libs || process.env.JSBRADGE_V8_LIBS, "--v8-libs");
    const buildCommand = options.buildCommand || defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs);
    const logPath = path.join(outputDir, "logs", "android-v8-startup.log");

    runAdb(adbCommand, adbPrefixArgs, device.serial, ["install", "-r", apk], { timeout: 180000, label: "adb_install" });
    runAdb(adbCommand, adbPrefixArgs, device.serial, ["logcat", "-c"], { timeout: 30000, label: "adb_logcat_clear" });
    runAdb(adbCommand, adbPrefixArgs, device.serial, ["shell", "monkey", "-p", packageName, "1"], { timeout: 60000, label: "adb_launch" });

    const logText = captureLogcat(adbCommand, adbPrefixArgs, device.serial, options.logcatAttempts, options.logcatDelayMs);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, logText, "utf8");

    const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
    const collectResult = childProcess.spawnSync(process.execPath, [
      collector,
      "--platform", "android",
      "--artifact", runtimeArtifact,
      "--startup-log", logPath,
      "--v8-include-dir", v8IncludeDir,
      "--v8-lib-dir", v8LibDir,
      "--v8-libs", v8Libs,
      "--target-architecture", "arm64-v8a",
      "--build-command", buildCommand,
      "--output-dir", outputDir,
    ], {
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

    console.log(`Native V8 Android device evidence collected from ${device.serial}: ${relative(path.join(outputDir, "android.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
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
      throw new Error(createAdbDeviceStateError(`no_authorized_android_device:${serial}`, adbDeviceState));
    }
    return matched;
  }
  if (devices.length === 0) {
    throw new Error(createAdbDeviceStateError("no_authorized_android_device", adbDeviceState));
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

function captureLogcat(adbCommand, adbPrefixArgs, serial, attempts = 5, delayMs = 1000) {
  const maxAttempts = Number(attempts || 5);
  const waitMs = Number(delayMs || 1000);
  let lastLog = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = runAdb(adbCommand, adbPrefixArgs, serial, ["logcat", "-d"], {
      timeout: 60000,
      label: "adb_logcat_dump",
    });
    lastLog = `${result.stdout}\n${result.stderr}`;
    if (lastLog.includes("[jsbradge-startup-summary]") && lastLog.includes(EXPECTED_TS_SMOKE_LOG_PREFIX)) {
      return lastLog;
    }
    sleep(waitMs);
  }
  return lastLog;
}

function runAdb(adbCommand, adbPrefixArgs, serial, args, options) {
  return runAdbRaw(adbCommand, [...adbPrefixArgs, "-s", serial], args, options);
}

function runAdbRaw(adbCommand, prefixArgs, args, options) {
  const result = childProcess.spawnSync(adbCommand, [...prefixArgs, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: options.timeout,
    windowsHide: true,
  });
  if (result.error) throw result.error;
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
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs) {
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
    throw new Error(`${label} must be provided.`);
  }
  return value;
}

function requireExistingFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} not found: ${filePath}`);
  }
  return path.resolve(filePath);
}

function requireExistingDirectory(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} not found: ${value}`);
  }
  return resolved;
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
