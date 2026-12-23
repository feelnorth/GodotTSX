#!/usr/bin/env node
"use strict";

// 构建 iOS 原生 GDExtension 运行时静态库并封装为 XCFramework（libgodottsx_runtime.ios.<target>.xcframework 与 libgodot-cpp.ios.<target>.xcframework）。
// 零外部 JS 引擎下载：直接链接 Apple 系统内置 JavaScriptCore.framework，支持真机 arm64 与模拟器 arm64 + x86_64（lipo 合并后打包为 .xcframework）。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");

function parseIosBuildArgs(argv = process.argv.slice(2)) {
  const options = {
    debug: false,
    minVersion: process.env.GODOTTSX_IOS_MIN_VERSION || "13.0",
    jobs: Math.max(1, Number(process.env.GODOTTSX_IOS_BUILD_JOBS || os.cpus().length || 4)),
    skipSimulator: false,
    dryRun: false,
  };
  for (const arg of argv) {
    if (arg === "--debug") {
      options.debug = true;
    } else if (arg === "--skip-simulator") {
      options.skipSimulator = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg.startsWith("--min-version=")) {
      options.minVersion = arg.slice("--min-version=".length).trim();
    } else if (arg.startsWith("--jobs=")) {
      options.jobs = Number(arg.slice("--jobs=".length).trim());
    } else {
      throw new Error(`不支持的 iOS 运行时构建参数：${arg}`);
    }
  }
  if (!/^\d+(?:\.\d+)*$/u.test(options.minVersion)) {
    throw new Error(`无效的 iOS 最低部署版本：${options.minVersion}`);
  }
  if (!Number.isSafeInteger(options.jobs) || options.jobs < 1) {
    throw new Error(`iOS 构建并行度必须是正整数：${options.jobs}`);
  }
  return options;
}

function resolvePythonCommand() {
  if (process.env.GODOTTSX_PYTHON && process.env.GODOTTSX_PYTHON.trim()) {
    return process.env.GODOTTSX_PYTHON.trim();
  }
  return process.platform === "win32" ? "python" : "python3";
}

function resolveIosToolchainPath() {
  if (process.env.IOS_TOOLCHAIN_PATH && process.env.IOS_TOOLCHAIN_PATH.trim()) {
    return process.env.IOS_TOOLCHAIN_PATH.trim();
  }
  if (process.platform === "darwin") {
    const res = childProcess.spawnSync("xcode-select", ["-p"], { encoding: "utf8" });
    if (!res.error && res.status === 0) {
      const devDir = String(res.stdout || "").trim();
      if (devDir) {
        const candidate = path.join(devDir, "Toolchains", "XcodeDefault.xctoolchain");
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  return "/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain";
}

function buildIosPlan(root, options) {
  const runtimeDir = path.join(root, "native", "godottsx_runtime");
  const godotCppBinDir = path.join(root, ".tools", "godot-cpp", "bin");
  const target = options.debug ? "template_debug" : "template_release";
  const configDir = options.debug ? "debug" : "release";
  const outDir = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "ios",
    configDir,
  );
  const toolchainPath = resolveIosToolchainPath();
  const makeSconsArgs = (arch, simulator) => [
    "-m",
    "SCons",
    "-C",
    runtimeDir,
    `-j${options.jobs}`,
    "platform=ios",
    `arch=${arch}`,
    `target=${target}`,
    `ios_simulator=${simulator ? "yes" : "no"}`,
    `ios_min_version=${options.minVersion}`,
    `IOS_TOOLCHAIN_PATH=${toolchainPath}`,
  ];

  const deviceRuntimeArchive = path.join(outDir, `libgodottsx_runtime.ios.${target}.a`);
  const simRuntimeArchive = path.join(outDir, `libgodottsx_runtime.ios.${target}.simulator.a`);
  const deviceGodotCppArchive = path.join(godotCppBinDir, `libgodot-cpp.ios.${target}.arm64.a`);
  const simArm64GodotCppArchive = path.join(godotCppBinDir, `libgodot-cpp.ios.${target}.arm64.simulator.a`);
  const simX64GodotCppArchive = path.join(godotCppBinDir, `libgodot-cpp.ios.${target}.x86_64.simulator.a`);

  const slices = [
    {
      id: "device-arm64",
      arch: "arm64",
      simulator: false,
      command: resolvePythonCommand(),
      args: makeSconsArgs("arm64", false),
      runtimeArchive: deviceRuntimeArchive,
      godotCppArchive: deviceGodotCppArchive,
    },
  ];
  if (!options.skipSimulator) {
    slices.push(
      {
        id: "simulator-arm64",
        arch: "arm64",
        simulator: true,
        command: resolvePythonCommand(),
        args: makeSconsArgs("arm64", true),
        runtimeArchive: simRuntimeArchive,
        godotCppArchive: simArm64GodotCppArchive,
      },
      {
        id: "simulator-x86_64",
        arch: "x86_64",
        simulator: true,
        command: resolvePythonCommand(),
        args: makeSconsArgs("x86_64", true),
        runtimeArchive: simRuntimeArchive,
        godotCppArchive: simX64GodotCppArchive,
      },
    );
  }

  return {
    platform: "ios",
    backend: "javascriptcore",
    target,
    configDir,
    minVersion: options.minVersion,
    includeSimulator: !options.skipSimulator,
    toolchainPath,
    outDir,
    runtimeXcframeworkPath: path.join(outDir, `libgodottsx_runtime.ios.${target}.xcframework`),
    godotCppXcframeworkPath: path.join(outDir, `libgodot-cpp.ios.${target}.xcframework`),
    slices,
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

function createXcframework(libraries, outputPath, cwd) {
  fs.rmSync(outputPath, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const args = ["-create-xcframework"];
  for (const libPath of libraries) {
    args.push("-library", libPath);
  }
  args.push("-output", outputPath);
  runCommandOrThrow("xcodebuild", args, cwd);
  const plistPath = path.join(outputPath, "Info.plist");
  if (!fs.existsSync(plistPath)) {
    throw new Error(`xcodebuild 未生成合法 XCFramework（缺少 Info.plist）：${outputPath}`);
  }
  return plistPath;
}

function buildIosRuntime(argv = process.argv.slice(2), root = DEFAULT_ROOT) {
  const options = parseIosBuildArgs(argv);
  const plan = buildIosPlan(root, options);
  if (options.dryRun) {
    return { ok: true, dryRun: true, plan };
  }
  if (process.platform !== "darwin") {
    throw new Error("iOS 原生运行时（.xcframework）必须在 macOS 主机或 GitHub Actions macos-latest 环境下编译。");
  }

  const canonicalTmp = fs.realpathSync.native(path.resolve(os.tmpdir()));
  const stageDir = fs.mkdtempSync(path.join(canonicalTmp, "godottsx-ios-slices-"));
  try {
    let deviceRuntimePath = "";
    let deviceGodotCppPath = "";
    const simRuntimeSlices = [];
    const simGodotCppSlices = [];

    for (const slice of plan.slices) {
      if (fs.existsSync(slice.runtimeArchive)) {
        fs.unlinkSync(slice.runtimeArchive);
      }
      runCommandOrThrow(slice.command, slice.args, root);
      if (!fs.existsSync(slice.runtimeArchive)) {
        throw new Error(`SCons 构建完成但未产出 iOS 运行时静态库（${slice.id}）：${slice.runtimeArchive}`);
      }
      if (!fs.existsSync(slice.godotCppArchive)) {
        throw new Error(`SCons 构建完成但未产出 iOS godot-cpp 静态库（${slice.id}）：${slice.godotCppArchive}`);
      }
      if (!slice.simulator) {
        deviceRuntimePath = path.join(stageDir, `libgodottsx_runtime.ios.${plan.target}.a`);
        deviceGodotCppPath = path.join(stageDir, `libgodot-cpp.ios.${plan.target}.a`);
        fs.copyFileSync(slice.runtimeArchive, deviceRuntimePath);
        fs.copyFileSync(slice.godotCppArchive, deviceGodotCppPath);
      } else {
        const rtCopy = path.join(stageDir, `libgodottsx_runtime.ios.${plan.target}.sim.${slice.arch}.a`);
        const cppCopy = path.join(stageDir, `libgodot-cpp.ios.${plan.target}.sim.${slice.arch}.a`);
        fs.copyFileSync(slice.runtimeArchive, rtCopy);
        fs.copyFileSync(slice.godotCppArchive, cppCopy);
        simRuntimeSlices.push(rtCopy);
        simGodotCppSlices.push(cppCopy);
      }
    }

    const runtimeLibraries = [deviceRuntimePath];
    const godotCppLibraries = [deviceGodotCppPath];

    if (plan.includeSimulator && simRuntimeSlices.length > 0) {
      const simRuntimeUniversal = path.join(stageDir, `libgodottsx_runtime.ios.${plan.target}.simulator.a`);
      const simGodotCppUniversal = path.join(stageDir, `libgodot-cpp.ios.${plan.target}.simulator.a`);
      if (simRuntimeSlices.length === 1) {
        fs.copyFileSync(simRuntimeSlices[0], simRuntimeUniversal);
        fs.copyFileSync(simGodotCppSlices[0], simGodotCppUniversal);
      } else {
        runCommandOrThrow("lipo", ["-create", ...simRuntimeSlices, "-output", simRuntimeUniversal], root);
        runCommandOrThrow("lipo", ["-create", ...simGodotCppSlices, "-output", simGodotCppUniversal], root);
      }
      runtimeLibraries.push(simRuntimeUniversal);
      godotCppLibraries.push(simGodotCppUniversal);
    }

    const runtimePlist = createXcframework(runtimeLibraries, plan.runtimeXcframeworkPath, root);
    const godotCppPlist = createXcframework(godotCppLibraries, plan.godotCppXcframeworkPath, root);

    // 清理散落的裸 .a 避免打包阶段混入非 XCFramework 文件
    for (const slice of plan.slices) {
      if (fs.existsSync(slice.runtimeArchive)) {
        fs.rmSync(slice.runtimeArchive, { force: true });
      }
    }

    const provenancePath = `${plan.runtimeXcframeworkPath}.provenance.json`;
    const provenance = {
      schema: "godottsx-native-runtime-provenance-v1",
      platform: "ios",
      target: plan.target,
      minVersion: plan.minVersion,
      includeSimulator: plan.includeSimulator,
      slices: plan.slices.map((s) => s.id),
      runtimeVariant: "javascriptcore",
      runtimeXcframeworkInfoPlistSha256: sha256File(runtimePlist),
      godotCppXcframeworkInfoPlistSha256: sha256File(godotCppPlist),
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(provenancePath, JSON.stringify(provenance, null, 2) + "\n", "utf8");
    return {
      ok: true,
      dryRun: false,
      runtimeXcframeworkPath: plan.runtimeXcframeworkPath,
      godotCppXcframeworkPath: plan.godotCppXcframeworkPath,
      provenancePath,
      plan,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    const res = buildIosRuntime(process.argv.slice(2));
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`[build-ios-jsc] ERROR: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  }
}

module.exports = {
  parseIosBuildArgs,
  buildIosPlan,
  buildIosRuntime,
};
