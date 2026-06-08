#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, "godot-js-bridge-demo");
const defaultOutputDir = path.join(root, ".generated-checks", "native-target-platform-evidence", "input");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const artifact = requireExistingFile(
      options.artifact || path.join(project, "build", "macos-embedded-js", "JsBradge.zip"),
      "--artifact",
    );
    const defaultAppExecutable = path.join(project, "build", "macos-embedded-js", "macos-inspect", "JsBradge.app", "Contents", "MacOS", "JsBradge");
    const launchCommand = requireString(options.launchCommand || defaultAppExecutable, "--launch-command");
    const launchArgs = options.launchArgs || [];
    const deviceModel = requireString(options.deviceModel, "--device-model");
    const osVersion = requireString(options.osVersion, "--os-version");
    const runner = requireString(options.runner, "--runner");
    const logPath = path.join(outputDir, "logs", "macos-startup.log");

    if (!isCommandName(launchCommand)) {
      requireExistingFile(launchCommand, "--launch-command");
    }
    const launch = childProcess.spawnSync(launchCommand, launchArgs, {
      cwd: project,
      encoding: "utf8",
      timeout: Number(options.timeoutMs || 60000),
      windowsHide: true,
    });
    if (launch.error) throw launch.error;
    const logText = `${launch.stdout || ""}\n${launch.stderr || ""}`;
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, logText, "utf8");
    if (launch.status !== 0) {
      throw new Error(`macos_target_launch_failed:${launch.status}`);
    }

    const collector = path.join(root, "tools", "native-target-platform-evidence", "collect-evidence.cjs");
    const collectResult = childProcess.spawnSync(process.execPath, [
      collector,
      "--platform", "macos",
      "--artifact", artifact,
      "--startup-log", logPath,
      "--device-kind", "target-machine",
      "--device-model", deviceModel,
      "--os-version", osVersion,
      "--runner", runner,
      "--target-architecture", "universal",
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
      throw new Error(`macos_target_evidence_collection_failed:${collectResult.status}`);
    }

    console.log(`Native macOS target evidence collected: ${relative(path.join(outputDir, "macos.json"))}`);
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
      case "--project":
        options.project = next;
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
      case "--launch-command":
        options.launchCommand = next;
        index += 1;
        break;
      case "--launch-arg":
        options.launchArgs = options.launchArgs || [];
        options.launchArgs.push(next);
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
      case "--timeout-ms":
        options.timeoutMs = next;
        index += 1;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be provided.`);
  }
  return value;
}

function requireExistingFile(filePath, label) {
  const resolved = path.resolve(root, filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} not found: ${filePath}`);
  }
  return resolved;
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
