#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");

const defaults = {
  apk: ".generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk",
  artifact: "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so",
  outputDir: ".generated-checks/native-v8-target-evidence/input",
};

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const device = readJson(requireExistingFile(options.deviceInfo, "--device-info"));
    assertAndroidArm64Device(device);

    const startupLog = requireExistingFile(options.startupLog, "--startup-log");
    const apk = requireExistingFile(options.apk || defaults.apk, "--apk");
    const artifact = requireExistingFile(options.artifact || defaults.artifact, "--artifact");
    const outputDir = path.resolve(root, options.outputDir || defaults.outputDir);
    const buildCommand = options.buildCommand || defaultBuildCommand(options.v8BackendRoot);

    const collectArgs = [
      collector,
      "--platform", "android",
      "--artifact", artifact,
      "--apk", apk,
      "--startup-log", startupLog,
      "--target-architecture", "arm64-v8a",
      "--target-device-serial", requireString(device.serial, "device.serial"),
      "--target-device-primary-abi", requireString(device.primaryAbi, "device.primaryAbi"),
      "--target-device-abi-list", requireString(device.abiList, "device.abiList"),
      "--target-device-native-bridge", String(device.nativeBridge || "").trim(),
      "--build-command", buildCommand,
      "--output-dir", outputDir,
    ];
    if (options.v8BackendRoot) {
      collectArgs.push("--v8-backend-root", path.resolve(root, options.v8BackendRoot));
    }

    const result = childProcess.spawnSync(process.execPath, collectArgs, {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`Android V8 离线证据导入失败：collect-evidence exit ${result.status}`);
    }

    console.log(`Android V8 离线证据已导入：${relative(path.join(outputDir, "android.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--device-info":
        options.deviceInfo = next;
        index += 1;
        break;
      case "--startup-log":
        options.startupLog = next;
        index += 1;
        break;
      case "--apk":
        options.apk = next;
        index += 1;
        break;
      case "--artifact":
        options.artifact = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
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
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

function assertAndroidArm64Device(device) {
  if (!device || typeof device !== "object") {
    throw new Error("--device-info 必须指向 JSON 对象。");
  }
  if (String(device.nativeBridge || "").trim() !== "") {
    throw new Error("android_offline_evidence_native_bridge_must_be_empty: native bridge must be empty");
  }
  if (String(device.primaryAbi || "") !== "arm64-v8a") {
    throw new Error(`android_offline_evidence_primary_abi_must_be_arm64-v8a:${device.primaryAbi || ""}`);
  }
  const abiList = String(device.abiList || "").split(",").map(item => item.trim());
  if (!abiList.includes("arm64-v8a")) {
    throw new Error("android_offline_evidence_abi_list_missing_arm64-v8a");
  }
}

function defaultBuildCommand(v8BackendRoot) {
  const backendArg = v8BackendRoot
    ? `v8_backend_root=${path.resolve(root, v8BackendRoot)}`
    : "v8_backend_root=auto-discovered-from-native-runtime-dependency-report";
  return [
    "python -m SCons -C native/jsbradge_runtime",
    "platform=android",
    "arch=arm64",
    "target=template_release",
    "runtime_variant=v8",
    backendArg,
  ].join(" ");
}

function requireExistingFile(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} 指向的文件不存在：${value}`);
  }
  return resolved;
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} 必须提供。`);
  }
  return value;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
