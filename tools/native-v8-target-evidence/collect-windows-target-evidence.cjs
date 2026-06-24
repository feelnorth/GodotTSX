#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  hasExplicitV8SdkInput,
  resolveConfiguredPuertsV8BackendRoot,
  resolvePuertsV8Backend,
} = require("./puerts-v8-backend.cjs");
const { assertNativeRuntimeArtifactFresh } = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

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
    const gdextensionRuntimeArtifactPath = path.join(
      project,
      "build",
      "windows-embedded-js",
      "addons",
      "jsbradge_runtime",
      "bin",
      "windows",
      "release",
      "jsbradge_runtime.dll",
    );
    const defaultExe = path.join(project, "build", "windows-embedded-js", "JsBradge.exe");
    const launchCommand = requireString(options.launchCommand || defaultExe, "--launch-command");
    const launchArgs = options.launchArgs || [];
    const hasExplicitSdk = hasExplicitV8SdkInput([
      options.v8IncludeDir,
      process.env.JSBRADGE_V8_INCLUDE_DIR,
      options.v8LibDir,
      process.env.JSBRADGE_V8_WINDOWS_LIB_DIR,
      options.v8Libs,
      process.env.JSBRADGE_V8_LIBS,
    ]);
    const v8BackendRoot = resolveConfiguredPuertsV8BackendRoot({
      rootDir: root,
      explicitBackendRoot: options.v8BackendRoot,
      allowDiscovery: !hasExplicitSdk,
    });
    const v8Backend = v8BackendRoot ? resolvePuertsV8Backend(v8BackendRoot, "windows") : null;
    const logPath = path.join(outputDir, "logs", "windows-v8-startup.log");
    const godotLogPath = path.join(outputDir, "logs", "windows-v8-godot.log");
    const effectiveLaunchArgs = withExplicitGodotLogFile(launchArgs, godotLogPath);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });

    exportWindowsTargetIfDefaultLaunch({
      project,
      launchCommand,
      defaultExe,
      outputDir,
      skipExport: options.skipExport || process.env.JSBRADGE_NATIVE_V8_WINDOWS_SKIP_EXPORT === "1",
      timeoutMs: Number(options.exportTimeoutMs || process.env.JSBRADGE_NATIVE_V8_WINDOWS_EXPORT_TIMEOUT_MS || 180000),
    });

    if (!fileExists(runtimeArtifactPath)) {
      throw new Error(createWindowsV8CollectionDiagnostics({
        runtimeArtifactPath,
        launchCommand,
        v8BackendRootValue: v8BackendRoot,
        v8IncludeValue: options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR || "",
        v8LibValue: options.v8LibDir || process.env.JSBRADGE_V8_WINDOWS_LIB_DIR || "",
        v8LibsValue: options.v8Libs || process.env.JSBRADGE_V8_LIBS || "",
      }));
    }
    assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: resolveFreshnessSourceArtifact(project, runtimeArtifactPath),
      artifactLabel: "windows-v8-x64",
    });
    materializeWindowsGDExtensionRuntime(runtimeArtifactPath, gdextensionRuntimeArtifactPath);
    const runtimeArtifact = path.resolve(runtimeArtifactPath);
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || process.env.JSBRADGE_V8_INCLUDE_DIR || (v8Backend && v8Backend.includeDir), "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || process.env.JSBRADGE_V8_WINDOWS_LIB_DIR || (v8Backend && v8Backend.libDir), "--v8-lib-dir");
    const v8Libs = requireString(options.v8Libs || process.env.JSBRADGE_V8_LIBS || (v8Backend && v8Backend.libs), "--v8-libs");
    const buildCommand = options.buildCommand || defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot);

    if (!isCommandName(launchCommand)) {
      requireExistingFile(launchCommand, "--launch-command");
    }
    const launch = childProcess.spawnSync(launchCommand, effectiveLaunchArgs, {
      cwd: path.join(project, "build", "windows-embedded-js"),
      encoding: "utf8",
      timeout: Number(options.timeoutMs || 60000),
      windowsHide: true,
    });
    if (launch.error) throw launch.error;
    const logText = `${launch.stdout || ""}\n${launch.stderr || ""}`;
    fs.writeFileSync(logPath, logText, "utf8");
    if (launch.status !== 0) {
      throw new Error(`windows_target_launch_failed:${launch.status}`);
    }

    const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
    const collectArgs = [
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
      throw new Error(`windows_v8_evidence_collection_failed:${collectResult.status}`);
    }

    console.log(`已采集原生 V8 Windows 目标证据：${relative(path.join(outputDir, "windows.json"))}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function resolveFreshnessSourceArtifact(project, fallbackArtifactPath) {
  const manifestPath = path.join(project, "addons", "jsbradge_runtime", "native-runtime-selection.json");
  if (!fileExists(manifestPath)) {
    return fallbackArtifactPath;
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const sourceArtifact = String(manifest.sourceArtifact || "");
    if (sourceArtifact) {
      const candidate = path.join(root, "godot-js-bridge-demo", sourceArtifact);
      if (fileExists(candidate)) {
        return candidate;
      }
      const projectCandidate = path.join(project, sourceArtifact);
      if (fileExists(projectCandidate)) {
        return projectCandidate;
      }
    }
  } catch {
    return fallbackArtifactPath;
  }
  return fallbackArtifactPath;
}

function materializeWindowsGDExtensionRuntime(sourceArtifact, targetArtifact) {
  fs.mkdirSync(path.dirname(targetArtifact), { recursive: true });
  if (!fileExists(targetArtifact) ||
    fs.statSync(targetArtifact).size !== fs.statSync(sourceArtifact).size ||
    fs.readFileSync(targetArtifact).compare(fs.readFileSync(sourceArtifact)) !== 0) {
    fs.copyFileSync(sourceArtifact, targetArtifact);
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
    "要求=Windows targetArchitecture=x64，runtimeBackend=v8，runtimeKind=embedded-js，dispatcherBackend=native-typed-binding，且启动日志包含 basketball-shoot TS dispatch smoke 和 typed binding smoke。",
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
      case "--v8-backend-root":
        options.v8BackendRoot = next;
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
      case "--export-timeout-ms":
        options.exportTimeoutMs = next;
        index += 1;
        break;
      case "--skip-export":
        options.skipExport = true;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function exportWindowsTargetIfDefaultLaunch({ project, launchCommand, defaultExe, outputDir, skipExport, timeoutMs }) {
  if (skipExport) return;
  if (isCommandName(launchCommand)) return;
  if (path.resolve(launchCommand) !== path.resolve(defaultExe)) return;
  if (!fileExists(path.join(project, "project.godot")) || !fileExists(path.join(project, "export_presets.cfg"))) return;

  const godot = resolveGodotExecutable();
  if (!godot) {
    throw new Error("windows_v8_target_export_godot_missing:set GODOT_BIN or GODOT4_BIN");
  }

  const exportLogPath = path.join(outputDir, "logs", "windows-v8-export.log");
  fs.mkdirSync(path.dirname(exportLogPath), { recursive: true });
  const result = childProcess.spawnSync(godot, [
    "--headless",
    "--path",
    project,
    "--export-release",
    "Windows Embedded JS",
    defaultExe,
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: timeoutMs,
    windowsHide: true,
  });
  fs.writeFileSync(exportLogPath, `${result.stdout || ""}\n${result.stderr || ""}`, "utf8");
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`windows_v8_target_export_failed:${result.status}:${relative(exportLogPath)}`);
  }
}

function resolveGodotExecutable() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
    "godot",
    "godot4",
  ].filter(Boolean);
  return candidates.find(candidate => isCommandName(candidate) || fileExists(candidate)) || "";
}

function defaultBuildCommand(v8IncludeDir, v8LibDir, v8Libs, v8BackendRoot) {
  if (v8BackendRoot) {
    return [
      "python -m SCons -C native/jsbradge_runtime",
      "platform=windows",
      "target=template_release",
      "runtime_variant=v8",
      `v8_backend_root=${v8BackendRoot}`,
    ].join(" ");
  }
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

function withExplicitGodotLogFile(launchArgs, logPath) {
  const args = Array.isArray(launchArgs) ? [...launchArgs] : [];
  if (args.includes("--log-file")) {
    return args;
  }
  return [...args, "--log-file", logPath];
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} 必须提供。`);
  }
  return value;
}

function requireExistingFile(filePath, label) {
  const resolved = path.resolve(root, filePath);
  if (!fileExists(resolved)) {
    throw new Error(`${label} 指向的文件不存在：${filePath}`);
  }
  return resolved;
}

function fileExists(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function requireExistingDirectory(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} 指向的目录不存在：${value}`);
  }
  return resolved;
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
