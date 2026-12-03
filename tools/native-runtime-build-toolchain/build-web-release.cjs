#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writeNativeRuntimeArtifactProvenance } = require("./native-runtime-artifact-freshness.cjs");
const { generateWebCompactBindingsData } = require("./generate-web-compact-bindings.cjs");

const root = path.resolve(__dirname, "..", "..");
const runtimeDir = path.join(root, "native", "jsbradge_runtime");
const webSconstructRelativePath = path.join("web", "web_sconstruct.py");
const python = resolvePython();
const emsdkRoot = path.join(root, ".tools", "emsdk");
const artifactPath = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "web", "release", "jsbradge_runtime.wasm");
const jobs = Math.max(1, Math.min(os.cpus().length, 16));
generateWebCompactBindingsData({ root });
if (fs.existsSync(artifactPath)) {
  fs.unlinkSync(artifactPath);
}

const result = process.platform === "win32"
  ? runWindowsBuild()
  : runPosixBuild();

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
writeNativeRuntimeArtifactProvenance({
  root,
  artifactPath,
  artifactLabel: "web-release-wasm",
  build: {
    platform: "web",
    arch: "wasm32",
    target: "template_release",
    threads: "no",
    runtimeVariant: "minigame-host",
  },
});

function runWindowsBuild() {
  const envScript = path.join(emsdkRoot, "emsdk_env.bat");
  assertFile(envScript, "Emscripten 环境脚本");
  const buildEnv = captureWindowsEnvironment(envScript);
  return childProcess.spawnSync(python, [
    "-m",
    "SCons",
    "-C",
    runtimeDir,
    "-f",
    webSconstructRelativePath,
    `-j${jobs}`,
    "platform=web",
    "arch=wasm32",
    "target=template_release",
    "threads=no",
  ], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...buildEnv, EMSDK_QUIET: "1" },
  });
}

function captureWindowsEnvironment(envScript) {
  const commandInput = `@call "${envScript}" >nul\r\n@set\r\n@exit /b\r\n`;
  const result = childProcess.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/q"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, EMSDK_QUIET: "1" },
    input: commandInput,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`加载 Emscripten 环境失败：${String(result.stderr || result.stdout || "unknown error").trim()}`);
  }
  const environment = { ...process.env };
  for (const line of String(result.stdout || "").split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    environment[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return environment;
}

function runPosixBuild() {
  const envScript = path.join(emsdkRoot, "emsdk_env.sh");
  assertFile(envScript, "Emscripten 环境脚本");
  const command = [
    `source ${shellQuote(envScript)} >/dev/null`,
    `EMSDK_QUIET=1 ${shellQuote(python)} -m SCons -C ${shellQuote(runtimeDir)} -f ${shellQuote(webSconstructRelativePath)} platform=web arch=wasm32 target=template_release threads=no`,
  ].join(" && ");
  return childProcess.spawnSync("bash", ["-lc", command], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, EMSDK_QUIET: "1" },
  });
}

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", process.platform === "win32" ? "python.exe" : "python"),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate) || fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到可用于 SCons 的 Python 3。请安装项目内 .tools/py-scons 或设置 PYTHON。");
}

function assertFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label}不存在：${filePath}`);
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}
