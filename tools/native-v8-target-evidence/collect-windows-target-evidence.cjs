#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "windows-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-v8-target-evidence", "input");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const runtimeArtifactPath = path.join(project, "build", "windows-embedded-js", "jsbradge_runtime.dll");
    const defaultExe = path.join(project, "build", "windows-embedded-js", "JsBradge.exe");
    const launchCommand = requireString(options.launchCommand || defaultExe, "--launch-command");
    const launchArgs = options.launchArgs || [];
    if (!fileExists(runtimeArtifactPath)) {
      throw new Error(createWindowsV8CollectionDiagnostics({
        runtimeArtifactPath,
        launchCommand,
        v8IncludeValue: options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR || "",
        v8LibValue: options.v8LibDir || process.env.JSBRADGE_V8_WINDOWS_LIB_DIR || "",
        v8LibsValue: options.v8Libs || process.env.JSBRADGE_V8_LIBS || "",
      }));
    }
    const runtimeArtifact = path.resolve(runtimeArtifactPath);
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR, "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || process.env.JSBRADGE_V8_WINDOWS_LIB_DIR, "--v8-lib-dir");
    const v8Libs = requireString(options.v8Libs || process.env.JSBRADGE_V8_LIBS, "--v8-libs");
    const buildCommand = options.buildCommand || defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs);
    const logPath = path.join(outputDir, "logs", "windows-v8-startup.log");

    if (!isCommandName(launchCommand)) {
      requireExistingFile(launchCommand, "--launch-command");
    }
    const launch = childProcess.spawnSync(launchCommand, launchArgs, {
      cwd: path.join(project, "build", "windows-embedded-js"),
      encoding: "utf8",
      timeout: Number(options.timeoutMs || 60000),
      windowsHide: true,
    });
    if (launch.error) throw launch.error;
    const logText = `${launch.stdout || ""}\n${launch.stderr || ""}`;
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, logText, "utf8");
    if (launch.status !== 0) {
      throw new Error(`windows_target_launch_failed:${launch.status}`);
    }

    const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
    const collectResult = childProcess.spawnSync(process.execPath, [
      collector,
      "--platform", "windows",
      "--artifact", runtimeArtifact,
      "--startup-log", logPath,
      "--v8-include-dir", v8IncludeDir,
      "--v8-lib-dir", v8LibDir,
      "--v8-libs", v8Libs,
      "--target-architecture", "x64",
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
      throw new Error(`windows_v8_evidence_collection_failed:${collectResult.status}`);
    }

    console.log(`Native V8 Windows target evidence collected: ${relative(path.join(outputDir, "windows.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createWindowsV8CollectionDiagnostics(input) {
  return [
    "Windows V8 采集诊断",
    `runtime artifact=${fileExists(input.runtimeArtifactPath) ? "存在" : "缺失"} ${input.runtimeArtifactPath}`,
    `launch command=${isCommandName(input.launchCommand) || fileExists(input.launchCommand) ? "存在或命令名" : "缺失"} ${input.launchCommand}`,
    `JSBRADGE_V8_INCLUDE_DIR=${input.v8IncludeValue || "(empty)"}`,
    `JSBRADGE_V8_WINDOWS_LIB_DIR=${input.v8LibValue || "(empty)"}`,
    `JSBRADGE_V8_LIBS=${input.v8LibsValue || "(empty)"}`,
    "要求=Windows targetArchitecture=x64，runtimeBackend=v8，runtimeKind=embedded-js，且启动日志包含 basketball-shoot TS dispatch smoke。",
    "下一步=先生成 Windows x64 V8 runtime artifact 和可启动 Windows target，再运行 npm run collect:native-v8-windows-target-evidence。",
  ].join("；");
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
      case "--launch-command":
        options.launchCommand = next;
        index += 1;
        break;
      case "--launch-arg":
        options.launchArgs = options.launchArgs || [];
        options.launchArgs.push(next);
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

function defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs) {
  return [
    "python -m SCons -C native/jsbradge_runtime",
    "platform=windows",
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
  const resolved = path.resolve(root, filePath);
  if (!fileExists(resolved)) {
    throw new Error(`${label} not found: ${filePath}`);
  }
  return resolved;
}

function fileExists(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function requireExistingDirectory(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} not found: ${value}`);
  }
  return resolved;
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
