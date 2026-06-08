#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, "godot-js-bridge-demo");
const defaultOutputDir = path.join(root, ".generated-checks", "native-jsc-target-evidence", "input");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const artifactInput = options.artifact || path.join(project, "build", "macos-jsc", "JsBradge.zip");
    const defaultAppExecutable = path.join(project, "build", "macos-jsc", "macos-inspect", "JsBradge.app", "Contents", "MacOS", "JsBradge");
    const launchCommandInput = options.launchCommand || defaultAppExecutable;
    const diagnostics = createMacosJscTargetCollectionDiagnostics({
      artifactPath: path.resolve(root, artifactInput),
      launchCommand: launchCommandInput,
    });
    const artifact = requireExistingFile(artifactInput, "--artifact", diagnostics);
    const launchCommand = requireString(launchCommandInput, "--launch-command", diagnostics);
    const launchArgs = options.launchArgs || [];
    const deviceModel = requireString(options.deviceModel, "--device-model");
    const osVersion = requireString(options.osVersion, "--os-version");
    const runner = requireString(options.runner, "--runner");
    const logPath = path.join(outputDir, "logs", "macos-jsc-startup.log");

    if (!isCommandName(launchCommand)) {
      requireExistingFile(launchCommand, "--launch-command", diagnostics);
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
      throw new Error(`macos_jsc_target_launch_failed:${launch.status}`);
    }

    collectJscEvidence({
      platform: "macos",
      artifact,
      logPath,
      deviceModel,
      osVersion,
      runner,
      targetArchitecture: "universal",
      outputDir,
    });
    console.log(`Native JSC macOS target evidence collected: ${relative(path.join(outputDir, "macos.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function collectJscEvidence(options) {
  const collector = path.join(root, "tools", "native-jsc-target-evidence", "collect-evidence.cjs");
  const collectResult = childProcess.spawnSync(process.execPath, [
    collector,
    "--platform", options.platform,
    "--artifact", options.artifact,
    "--startup-log", options.logPath,
    "--device-model", options.deviceModel,
    "--os-version", options.osVersion,
    "--runner", options.runner,
    "--target-architecture", options.targetArchitecture,
    "--output-dir", options.outputDir,
  ], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (collectResult.stdout) process.stdout.write(collectResult.stdout);
  if (collectResult.stderr) process.stderr.write(collectResult.stderr);
  if (collectResult.error) throw collectResult.error;
  if (collectResult.status !== 0) {
    throw new Error(`jsc_target_evidence_collection_failed:${collectResult.status}`);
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

function createMacosJscTargetCollectionDiagnostics(input) {
  return [
    "Native JSC macOS target collection diagnostics",
    `artifact=${fileExists(input.artifactPath) ? "exists" : "missing"} ${input.artifactPath}`,
    `launch command=${describeLaunchCommand(input.launchCommand)} ${input.launchCommand || "(empty)"}`,
    "runtimeBackend=javascriptcore",
    "runtimeKind=embedded-js",
    "targetArchitecture=universal",
    "TS smoke=basketball-shoot handler=BasketballController.onPointerPressed",
    "next=npm run collect:native-jsc-macos-target-evidence",
  ].join("\n");
}

function requireString(value, label, diagnostics) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(diagnostics || `${label} must be provided.`);
  }
  return value;
}

function requireExistingFile(filePath, label, diagnostics) {
  const resolved = path.resolve(root, filePath);
  if (!fileExists(resolved)) {
    throw new Error(diagnostics || `${label} not found: ${filePath}`);
  }
  return resolved;
}

function fileExists(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function describeLaunchCommand(command) {
  if (typeof command !== "string" || command.trim() === "") return "missing";
  if (isCommandName(command)) return "command-name";
  return fileExists(path.resolve(root, command)) ? "exists" : "missing";
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
