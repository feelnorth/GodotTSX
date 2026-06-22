#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  renderTargetEvidenceDiagnosticsText,
  writeTargetEvidenceDiagnostics,
} = require("../native-target-evidence-diagnostics.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, "godot-js-bridge-demo");
const defaultOutputDir = path.join(root, ".generated-checks", "native-jsc-target-evidence", "input");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || process.env.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR || defaultOutputDir);
    const artifactInput = options.artifact || process.env.JSBRADGE_MACOS_JSC_ARTIFACT || path.join(project, "build", "macos-jsc", "JsBradge.zip");
    const launchCommandInput = options.launchCommand || process.env.JSBRADGE_MACOS_JSC_TARGET_RUNNER || "";
    const diagnostics = createMacosJscTargetCollectionDiagnostics({
      artifactPath: path.resolve(root, artifactInput),
      launchCommand: launchCommandInput,
      outputDir,
    });
    const artifact = requireExistingFile(artifactInput, "--artifact", diagnostics);
    const launchCommand = requireString(launchCommandInput, "--launch-command", diagnostics);
    const launchArgs = options.launchArgs || [];
    const deviceModel = requireString(options.deviceModel || process.env.JSBRADGE_APPLE_MACOS_DEVICE_MODEL, "--device-model");
    const osVersion = requireString(options.osVersion || process.env.JSBRADGE_APPLE_MACOS_OS_VERSION, "--os-version");
    const runner = requireString(options.runner || process.env.JSBRADGE_APPLE_RUNNER, "--runner");
    const logPath = path.join(outputDir, "logs", "macos-jsc-startup.log");
    const timeoutMs = Number(options.timeoutMs || 60000);

    if (!isCommandName(launchCommand)) {
      requireExistingFile(launchCommand, "--launch-command", diagnostics);
    }
    const launch = childProcess.spawnSync(launchCommand, launchArgs, {
      cwd: project,
      encoding: "utf8",
      timeout: timeoutMs,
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
      targetLaunch: {
        command: launchCommand,
        args: launchArgs,
        cwd: project,
        timeoutMs,
      },
      outputDir,
    });
    console.log(`原生 JSC macOS 目标证据已采集：${relative(path.join(outputDir, "macos.json"))}`);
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
    "--target-launch-command", options.targetLaunch.command,
    ...options.targetLaunch.args.flatMap(arg => ["--target-launch-arg", arg]),
    "--target-launch-cwd", options.targetLaunch.cwd,
    "--target-launch-timeout-ms", String(options.targetLaunch.timeoutMs),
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
        throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

function createMacosJscTargetCollectionDiagnostics(input) {
  return {
    generatedBy: "tools/native-jsc-target-evidence/collect-macos-target-evidence.cjs",
    fileBaseName: "macos-jsc-target-diagnostics",
    title: "原生 JSC macOS 目标采集诊断",
    platform: "macos",
    artifactPath: input.artifactPath,
    launchCommand: input.launchCommand,
    outputDir: input.outputDir,
    runnerEnvName: "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
    runtimeBackend: "javascriptcore",
    runtimeKind: "embedded-js",
    dispatcherBackend: "native-typed-binding",
    targetArchitecture: "universal",
    nextCommand: "npm run collect:native-jsc-macos-target-evidence",
  };
}

function requireString(value, label, diagnostics) {
  if (typeof value !== "string" || value.trim() === "") {
    if (diagnostics) failWithDiagnostics(diagnostics, "missing_required_option");
    throw new Error(`${label} 必须提供。`);
  }
  return value;
}

function requireExistingFile(filePath, label, diagnostics) {
  const resolved = path.resolve(root, filePath);
  if (!fileExists(resolved)) {
    if (diagnostics) failWithDiagnostics(diagnostics, label === "--launch-command" ? "missing_launch_command" : "missing_artifact");
    throw new Error(`${label} 指向的文件不存在：${filePath}`);
  }
  return resolved;
}

function failWithDiagnostics(diagnostics, reason) {
  const report = { ...diagnostics, reason };
  writeTargetEvidenceDiagnostics(report);
  throw new Error(renderTargetEvidenceDiagnosticsText(report));
}

function fileExists(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
