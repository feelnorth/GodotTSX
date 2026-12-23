#!/usr/bin/env node
"use strict";

// 构建 Linux 桌面端原生 GDExtension 运行时动态库（libgodottsx_runtime.so）。
// 零外部 JS 引擎下载：内置 QuickJS-ng C11/C++20 运行时后端，开箱兼容 Ubuntu / Arch / SteamOS (Steam Deck)。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");
const VALID_ARCHS = new Set(["x86_64", "arm64"]);

function parseLinuxBuildArgs(argv = process.argv.slice(2)) {
  const options = {
    arch: "x86_64",
    debug: false,
    jobs: Math.max(1, Number(process.env.GODOTTSX_LINUX_BUILD_JOBS || os.cpus().length || 4)),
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
      throw new Error(`不支持的 Linux 运行时构建参数：${arg}`);
    }
  }
  if (!VALID_ARCHS.has(options.arch)) {
    throw new Error(`不支持的 Linux 架构：${options.arch}（可选：x86_64, arm64）`);
  }
  if (!Number.isSafeInteger(options.jobs) || options.jobs < 1) {
    throw new Error(`Linux 构建并行度必须是正整数：${options.jobs}`);
  }
  return options;
}

function resolvePythonCommand() {
  if (process.env.GODOTTSX_PYTHON && process.env.GODOTTSX_PYTHON.trim()) {
    return process.env.GODOTTSX_PYTHON.trim();
  }
  return process.platform === "win32" ? "python" : "python3";
}

function buildLinuxPlan(root, options) {
  const runtimeDir = path.join(root, "native", "godottsx_runtime");
  const target = options.debug ? "template_debug" : "template_release";
  const configDir = options.debug ? "debug" : "release";
  const outputPath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "linux",
    configDir,
    "libgodottsx_runtime.so",
  );
  return {
    platform: "linux",
    backend: "quickjs-ng",
    arch: options.arch,
    target,
    configDir,
    outputPath,
    sconsCommand: {
      command: resolvePythonCommand(),
      args: [
        "-m",
        "SCons",
        "-C",
        runtimeDir,
        `-j${options.jobs}`,
        "platform=linux",
        `arch=${options.arch}`,
        `target=${target}`,
        "cxxflags=-std=c++20",
        "cflags=-std=gnu11",
      ],
    },
  };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function buildLinuxRuntime(argv = process.argv.slice(2), root = DEFAULT_ROOT) {
  const options = parseLinuxBuildArgs(argv);
  const plan = buildLinuxPlan(root, options);
  if (options.dryRun) {
    return { ok: true, dryRun: true, plan };
  }
  if (process.platform !== "linux") {
    throw new Error("Linux 桌面端原生运行时（.so）必须在 Linux 主机或 GitHub Actions ubuntu-latest 环境下编译。");
  }

  const res = childProcess.spawnSync(plan.sconsCommand.command, plan.sconsCommand.args, {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: "inherit",
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Linux SCons 构建失败（exit=${res.status}）`);
  }
  if (!fs.existsSync(plan.outputPath)) {
    throw new Error(`SCons 构建完成但未产出 Linux 动态库：${plan.outputPath}`);
  }

  const sha256 = sha256File(plan.outputPath);
  const provenancePath = `${plan.outputPath}.provenance.json`;
  const provenance = {
    schema: "godottsx-native-runtime-provenance-v1",
    platform: "linux",
    arch: plan.arch,
    target: plan.target,
    runtimeVariant: "quickjs-ng",
    artifactSha256: sha256,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(provenancePath, JSON.stringify(provenance, null, 2) + "\n", "utf8");
  return { ok: true, dryRun: false, outputPath: plan.outputPath, provenancePath, sha256, plan };
}

if (require.main === module) {
  try {
    const res = buildLinuxRuntime(process.argv.slice(2));
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`[build-linux-desktop] ERROR: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  }
}

module.exports = {
  parseLinuxBuildArgs,
  buildLinuxPlan,
  buildLinuxRuntime,
};
