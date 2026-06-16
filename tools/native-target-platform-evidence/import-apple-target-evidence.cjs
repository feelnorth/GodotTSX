#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const collector = path.join(root, "tools", "native-target-platform-evidence", "collect-evidence.cjs");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const platform = requireChoice(options.platform, ["ios", "macos"], "--platform");
    const startupLog = requireExistingFile(options.startupLog, "--startup-log");
    assertStartupRuntime(startupLog, "runtimeBackend=quickjs-ng");
    const artifact = requireExistingFile(options.artifact, "--artifact");
    const outputDir = path.resolve(root, options.outputDir || ".generated-checks/native-target-platform-evidence/input");
    const targetArchitecture = options.targetArchitecture || (platform === "ios" ? "arm64" : "universal");
    const deviceKind = options.deviceKind || (platform === "ios" ? "physical-device" : "target-machine");

    const collectorArgs = [
      collector,
      "--platform", platform,
      "--artifact", artifact,
      "--startup-log", startupLog,
      "--device-kind", deviceKind,
      "--device-model", options.deviceModel || `${platform}-offline-target`,
      "--os-version", options.osVersion || "offline-evidence",
      "--runner", options.runner || "offline-evidence-import",
      "--target-architecture", targetArchitecture,
      "--target-launch-command", options.targetLaunchCommand || "offline-manual-launch",
      "--target-launch-cwd", path.resolve(root, options.targetLaunchCwd || "."),
      "--target-launch-timeout-ms", String(options.targetLaunchTimeoutMs || (platform === "ios" ? 120000 : 60000)),
      "--output-dir", outputDir,
    ];
    for (const arg of options.targetLaunchArgs || []) {
      collectorArgs.push("--target-launch-arg", arg);
    }

    const result = childProcess.spawnSync(process.execPath, collectorArgs, {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`原生 Apple 离线证据导入失败：collect-evidence exit ${result.status}`);
    }

    console.log(`原生 Apple 离线证据已导入：${relative(path.join(outputDir, `${platform}.json`))}`);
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
      case "--platform":
        options.platform = next;
        index += 1;
        break;
      case "--artifact":
        options.artifact = next;
        index += 1;
        break;
      case "--startup-log":
        options.startupLog = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--target-architecture":
        options.targetArchitecture = next;
        index += 1;
        break;
      case "--device-kind":
        options.deviceKind = next;
        index += 1;
        break;
      case "--device-model":
        options.deviceModel = next;
        index += 1;
        break;
      case "--os-version":
        options.osVersion = next;
        index += 1;
        break;
      case "--runner":
        options.runner = next;
        index += 1;
        break;
      case "--target-launch-command":
        options.targetLaunchCommand = next;
        index += 1;
        break;
      case "--target-launch-arg":
        options.targetLaunchArgs = options.targetLaunchArgs || [];
        options.targetLaunchArgs.push(next);
        index += 1;
        break;
      case "--target-launch-cwd":
        options.targetLaunchCwd = next;
        index += 1;
        break;
      case "--target-launch-timeout-ms":
        options.targetLaunchTimeoutMs = next;
        index += 1;
        break;
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

function assertStartupRuntime(startupLog, expectedRuntime) {
  const text = fs.readFileSync(startupLog, "utf8");
  if (!text.includes(expectedRuntime)) {
    throw new Error(`启动日志必须包含 ${expectedRuntime}`);
  }
}

function requireChoice(value, choices, label) {
  const text = requireString(value, label);
  if (!choices.includes(text)) {
    throw new Error(`${label} 必须是 ${choices.join(" 或 ")}`);
  }
  return text;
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
    throw new Error(`${label} 必须提供`);
  }
  return value;
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
