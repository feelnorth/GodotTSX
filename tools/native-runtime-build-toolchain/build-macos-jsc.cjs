#!/usr/bin/env node
"use strict";

// 构建 macOS 原生 GDExtension 运行时动态库（libgodottsx_runtime.dylib）。
// 零外部 JS 引擎下载：直接链接 Apple 系统内置 JavaScriptCore.framework，支持 arm64 / x86_64 / universal (lipo 合并)。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");
const VALID_ARCHS = new Set(["universal", "arm64", "x86_64"]);

function parseMacOsBuildArgs(argv = process.argv.slice(2)) {
  const options = {
    arch: "universal",
    debug: false,
    jobs: Math.max(1, Number(process.env.GODOTTSX_MACOS_BUILD_JOBS || os.cpus().length || 4)),
    dryRun: false,
  };
  for (const arg of argv) {
    if (arg === "--debug") {
      options.debug = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg.startsWith("--arch=")) {
      options.arch = arg.slice("--arch=".length).trim().toLowerCase();
    } else if (arg.startsWith("--jobs=")) {
      options.jobs = Number(arg.slice("--jobs=".length).trim());
    } else {
      throw new Error(`不支持的 macOS 运行时构建参数：${arg}`);
    }
  }
  if (!VALID_ARCHS.has(options.arch)) {
    throw new Error(`不支持的 macOS 架构：${options.arch}（可选：universal, arm64, x86_64）`);
  }
  if (!Number.isSafeInteger(options.jobs) || options.jobs < 1) {
    throw new Error(`macOS 构建并行度必须是正整数：${options.jobs}`);
  }
  return options;
}

function resolvePythonCommand() {
  if (process.env.GODOTTSX_PYTHON && process.env.GODOTTSX_PYTHON.trim()) {
    return process.env.GODOTTSX_PYTHON.trim();
  }
  return process.platform === "win32" ? "python" : "python3";
}

function buildMacOsPlan(root, options) {
  const runtimeDir = path.join(root, "native", "godottsx_runtime");
  const target = options.debug ? "template_debug" : "template_release";
  const configDir = options.debug ? "debug" : "release";
  const outputPath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "macos",
    configDir,
    "libgodottsx_runtime.dylib",
  );
  const slices = options.arch === "universal" ? ["arm64", "x86_64"] : [options.arch];
  const sconsCommands = slices.map((sliceArch) => ({
    arch: sliceArch,
    command: resolvePythonCommand(),
    args: [
      "-m",
      "SCons",
      "-C",
      runtimeDir,
      `-j${options.jobs}`,
      "platform=macos",
      `arch=${sliceArch}`,
      `target=${target}`,
      "cxxflags=-std=c++20",
    ],
  }));
  return {
    platform: "macos",
    backend: "javascriptcore",
    arch: options.arch,
    slices,
    target,
    configDir,
    outputPath,
    sconsCommands,
    usesLipoUniversal: options.arch === "universal",
  };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runCommandOrThrow(command, args, cwd) {
  const res = childProcess.spawnSync(command, args, {
    cwd,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: "inherit",
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`命令执行失败（exit=${res.status}）：${command} ${args.join(" ")}`);
  }
}

function buildMacOsRuntime(argv = process.argv.slice(2), root = DEFAULT_ROOT) {
  const options = parseMacOsBuildArgs(argv);
  const plan = buildMacOsPlan(root, options);
  if (options.dryRun) {
    return { ok: true, dryRun: true, plan };
  }
  if (process.platform !== "darwin") {
    throw new Error("macOS 原生运行时动态库（.dylib）必须在 macOS 主机或 GitHub Actions macos-latest 环境下编译。");
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-macos-slices-"));
  try {
    const sliceOutputs = [];
    for (const step of plan.sconsCommands) {
      if (fs.existsSync(plan.outputPath)) {
        fs.unlinkSync(plan.outputPath);
      }
      runCommandOrThrow(step.command, step.args, root);
      if (!fs.existsSync(plan.outputPath)) {
        throw new Error(`SCons 构建完成但未产出 macOS 动态库：${plan.outputPath}`);
      }
      if (plan.usesLipoUniversal) {
        const sliceCopy = path.join(stageDir, `libgodottsx_runtime.${step.arch}.dylib`);
        fs.copyFileSync(plan.outputPath, sliceCopy);
        sliceOutputs.push(sliceCopy);
      }
    }

    if (plan.usesLipoUniversal) {
      runCommandOrThrow("lipo", ["-create", ...sliceOutputs, "-output", plan.outputPath], root);
    }

    const sha256 = sha256File(plan.outputPath);
    const provenancePath = `${plan.outputPath}.provenance.json`;
    const provenance = {
      schema: "godottsx-native-runtime-provenance-v1",
      platform: "macos",
      arch: plan.arch,
      slices: plan.slices,
      target: plan.target,
      runtimeVariant: "javascriptcore",
      artifactSha256: sha256,
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(provenancePath, JSON.stringify(provenance, null, 2) + "\n", "utf8");
    return { ok: true, dryRun: false, outputPath: plan.outputPath, provenancePath, sha256, plan };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    const res = buildMacOsRuntime(process.argv.slice(2));
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`[build-macos-jsc] ERROR: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  }
}

module.exports = {
  parseMacOsBuildArgs,
  buildMacOsPlan,
  buildMacOsRuntime,
};
