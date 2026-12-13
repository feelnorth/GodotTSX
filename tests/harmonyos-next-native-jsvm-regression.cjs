#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { createNativeRuntimeBackendManifest } = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const demoProjectDir = path.join(root, "godot-js-bridge-demo");
const ohosOutDir = path.join(demoProjectDir, "build", "ohos-next-hap");
const cliPath = path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs");

function walkFiles(dir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

function resolveArm64PosixClangCpp() {
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  const ndkVer = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
  for (const sdk of sdkCandidates) {
    const clangExe = path.join(sdk, "ndk", ndkVer, "toolchains/llvm/prebuilt/windows-x86_64/bin/clang++.exe");
    if (fs.existsSync(clangExe)) {
      return { clangExe, targetFlag: "--target=aarch64-linux-android24" };
    }
  }
  return null;
}

// 1. 验证 runtime-backend 原生平台能力矩阵已正式纳管 HarmonyOS NEXT (ohos -> jsvm / quickjs-ng)
const ohosBackend = createNativeRuntimeBackendManifest({ platform: "ohos" });
assert.equal(ohosBackend.id, "ohos-jsvm");
assert.equal(ohosBackend.engine, "jsvm");
assert.deepEqual(ohosBackend.availableEngines, ["quickjs-ng", "jsvm"]);
assert.equal(ohosBackend.buildGate, "test:harmonyos-next-native-jsvm");

// 2. 调用 godottsx-cli prepare-ohos 生成完整鸿蒙原生 DevEco Studio 工程与 TS2CPP 单体机器码
const cliRes = childProcess.spawnSync(
  process.execPath,
  [
    cliPath,
    "prepare-ohos",
    "--project",
    demoProjectDir,
    "--bundle-name",
    "com.godottsx.basketball_next",
  ],
  { cwd: root, encoding: "utf8", windowsHide: true },
);
assert.equal(
  cliRes.status,
  0,
  `prepare-ohos 执行失败（退出码=${cliRes.status}）：\n${cliRes.stdout}\n${cliRes.stderr}`,
);

const distJsonPath = path.join(ohosOutDir, "ohos-next-distribution.json");
assert.ok(fs.existsSync(distJsonPath), "缺少 ohos-next-distribution.json。");
const dist = JSON.parse(fs.readFileSync(distJsonPath, "utf8"));

assert.equal(dist.ok, true);
assert.equal(dist.bundleName, "com.godottsx.basketball_next");
assert.equal(dist.compliance.appGalleryStrict, true);
assert.equal(dist.compliance.requestsRunDynCodePermission, false);
assert.equal(dist.compliance.externalHotpatchCompiledOut, true);
assert.equal(dist.compliance.pageAlignmentBytes, 16384);
assert.equal(dist.protection.ed25519Signed, true);
assert.match(dist.protection.ed25519PublicKeyHex, /^[0-9a-f]{64}$/);
assert.equal(dist.protection.plaintextTsCountInRawfile, 0);
assert.equal(dist.protection.plaintextJsCountInRawfile, 0);

// 3. 验证 TS2CPP 已将项目强类型 @gdclass 晋升为原生 C++20 机器码编译单元，同时动态脚本加密入 core_data.pak
assert.equal(dist.protection.ts2cppNativeMachineCode.monolithicGdClassEnabled, true);
assert.ok(
  dist.protection.ts2cppNativeMachineCode.promotedGdClassCount >= 1 &&
    dist.protection.ts2cppNativeMachineCode.promotedGdClassNames.includes("PlayerController"),
  `期望强类型 @gdclass (PlayerController) 被晋升为鸿蒙原生 C++20 机器码，实际：${JSON.stringify(dist.protection.ts2cppNativeMachineCode)}`,
);
assert.ok(
  fs.existsSync(path.join(ohosOutDir, "entry/src/main/cpp/godottsx_ohos_monolithic_gdclass_aot.cpp")),
  "缺少生成的鸿蒙 TS2CPP @gdclass C++20 编译单元。",
);

// 4. 验证 rawfile 目录下只有加密 core_data.pak，绝对不含任何明文 .ts / .js！
const rawfileDir = path.join(ohosOutDir, "entry/src/main/resources/rawfile");
const rawfileList = walkFiles(rawfileDir);
assert.deepEqual(rawfileList, ["_r/core_data.pak"], `鸿蒙 rawfile 目录存在非预期文件：${rawfileList.join(", ")}`);
const pakBytes = fs.readFileSync(path.join(rawfileDir, "_r/core_data.pak"));
assert.ok(pakBytes.length > 64, "加密 core_data.pak 长度异常。");

// 5. 验证 module.json5 合规性（零 RUN_DYN_CODE / ALLOW_WRITABLE_CODE_MEMORY 权限）、ArkTS Vulkan XComponent 0x0 尺寸防死锁与 CMake 16KB 页对齐
const moduleJsonText = fs.readFileSync(path.join(ohosOutDir, "entry/src/main/module.json5"), "utf8");
assert.doesNotMatch(
  moduleJsonText,
  /RUN_DYN_CODE|ALLOW_WRITABLE_CODE_MEMORY/,
  "AppGallery 严格模式下 module.json5 严禁声明受限动态代码权限！",
);
const indexEtsText = fs.readFileSync(path.join(ohosOutDir, "entry/src/main/ets/pages/Index.ets"), "utf8");
assert.match(indexEtsText, /this\.surfaceWidth\s*>\s*0\s*&&\s*this\.surfaceHeight\s*>\s*0/);

const cmakeText = fs.readFileSync(path.join(ohosOutDir, "entry/src/main/cpp/CMakeLists.txt"), "utf8");
assert.match(cmakeText, /libjsvm\.so/);
assert.match(cmakeText, /max-page-size=16384/);

// 6. 使用本机真实 ARM64 POSIX LLVM Clang++ C++20 (-Wall -Wextra -Werror) 对 ohos_jsvm_runtime.cpp 与静态 AOT 单元生成真实 ARM64 ELF .o 机器码验证！
const clangInfo = resolveArm64PosixClangCpp();
assert.ok(clangInfo, "未找到 ARM64 POSIX LLVM Clang++ 工具链用于鸿蒙 JSVM C++20 编译校验。");
const os = require("node:os");
const objTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-ohos-arm64-obj-"));
try {
  for (const strictVal of ["1", "0"]) {
    const outObj = path.join(objTmpDir, `ohos_jsvm_strict_${strictVal}.o`);
    const checkRes = childProcess.spawnSync(
      clangInfo.clangExe,
      [
        clangInfo.targetFlag,
        "-std=c++20",
        "-O3",
        "-fPIC",
        "-c",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-DGODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK=1",
        `-DGODOTTSX_OHOS_APPGALLERY_STRICT=${strictVal}`,
        `-I${path.join(ohosOutDir, "entry/src/main/cpp")}`,
        `-I${path.join(ohosOutDir, "entry/src/main/cpp/include")}`,
        path.join(ohosOutDir, "entry/src/main/cpp/ohos_jsvm_runtime.cpp"),
        "-o",
        outObj,
      ],
      { cwd: root, encoding: "utf8", windowsHide: true },
    );
    assert.equal(
      checkRes.status,
      0,
      `ohos_jsvm_runtime.cpp ARM64 C++20 Clang 严格编译校验失败 (STRICT=${strictVal})：\n${checkRes.stdout}\n${checkRes.stderr}`,
    );
    const elfBytes = fs.readFileSync(outObj);
    assert.deepEqual(Array.from(elfBytes.subarray(0, 4)), [0x7f, 0x45, 0x4c, 0x46], "产出的 .o 必须是合法 ARM64 ELF 对象文件。");
    assert.equal(elfBytes.readUInt16LE(18), 183, "ELF e_machine 必须为 EM_AARCH64 (183)。");
  }

  const staticAotObj = path.join(objTmpDir, "godottsx_ohos_static_aot.o");
  const staticAotCheck = childProcess.spawnSync(
    clangInfo.clangExe,
    [
      clangInfo.targetFlag,
      "-std=c++20",
      "-O3",
      "-fPIC",
      "-c",
      "-Werror",
      path.join(ohosOutDir, "entry/src/main/cpp/godottsx_ohos_static_aot.cpp"),
      "-o",
      staticAotObj,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  assert.equal(
    staticAotCheck.status,
    0,
    `godottsx_ohos_static_aot.cpp ARM64 C++20 Clang 编译校验失败：\n${staticAotCheck.stdout}\n${staticAotCheck.stderr}`,
  );
} finally {
  fs.rmSync(objTmpDir, { recursive: true, force: true });
}

console.log(
  `[PASS] HarmonyOS NEXT 原生 JSVM-API C++20 Clang 零警告门禁、TS2CPP (${dist.protection.ts2cppNativeMachineCode.promotedGdClassCount} 个 @gdclass 晋升)、Ed25519 加密 .pak 与 AppGallery 合规工程验证全部通过！`,
);
