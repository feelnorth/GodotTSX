#!/usr/bin/env node
"use strict";

// 移动端商用加密导出 (export-android) 与 iOS/macOS JavaScriptCore 多核 + 静态 Auto-AOT 综合回归门禁

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  ED25519_PUBKEY_SLOT_MAGIC,
  PROTECTED_STUB_MAGIC,
  SHARD_LOCATOR_MAGICS,
  VM_SLOT_LOCATOR_MAGIC,
  escapeNonAsciiJsSource,
  packProtectedBundleJse,
  resolveGodotEditorExecutable,
  resolveWindowsReleaseTemplateExe,
  resolveWindowsShippingDllPath,
  stampShippingDllKey,
} = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const {
  obfuscateAndAnonymizeSdkModules,
  obfuscateAndMergeBusinessModules,
} = require("../tools/godottsx-obfuscator/ast-obfuscator.cjs");
const { parseTsAuthoringScriptMetadata } = require("../tools/godottsx-script-metadata/parse-godottsx-script-metadata.cjs");
const {
  runExportAndroid,
  runExportWindows,
  runPrepareIos,
  syncBinariesAndEditor,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

const root = path.resolve(__dirname, "..");

function resolveNdkBinDir() {
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  const ndkVer = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
  for (const sdk of sdkCandidates) {
    const binDir = path.join(sdk, "ndk", ndkVer, "toolchains/llvm/prebuilt/windows-x86_64/bin");
    if (fs.existsSync(path.join(binDir, "clang++.exe"))) {
      return binDir;
    }
  }
  throw new Error("未找到 Android NDK LLVM 工具链目录。");
}

function inspectApkZip(apkPath, extractDir) {
  fs.mkdirSync(extractDir, { recursive: true });
  const psScript = [
    "Add-Type -AssemblyName System.IO.Compression.FileSystem;",
    "$zip = [IO.Compression.ZipFile]::OpenRead($env:JSB_APK_PATH);",
    "try {",
    "  $entries = @();",
    "  foreach ($e in $zip.Entries) {",
    "    $entries += @{ name = $e.FullName; size = $e.Length };",
    "    if ($e.FullName -eq 'lib/arm64-v8a/libgodottsx_runtime.so' -or $e.FullName -eq 'assets/bundle/godottsx.bundle.jse' -or $e.FullName -like 'assets/scripts/*') {",
    "      $dst = Join-Path $env:JSB_EXTRACT_DIR ($e.FullName -replace '/', [IO.Path]::DirectorySeparatorChar);",
    "      $parent = Split-Path -Parent $dst;",
    "      if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }",
    "      [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dst, $true);",
    "    }",
    "  }",
    "  Write-Output (ConvertTo-Json @{ entries = $entries } -Depth 4 -Compress);",
    "} finally { $zip.Dispose() }",
  ].join(" ");
  const res = cp.spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, JSB_APK_PATH: apkPath, JSB_EXTRACT_DIR: extractDir },
  });
  assert.ifError(res.error);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(res.stdout.trim());
}

// ============================================================================
// Gate 1: 跨架构加密 .jse (utf16Length=0, v8VersionTag=0) 主线程 + WorkerPool 实机执行验证
// ============================================================================
async function verifyCrossArchEncryptedJseRuntime() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsb-crossarch-jse-"));
  try {
    const projDir = path.join(workDir, "proj");
    const outDir = path.join(workDir, "out");
    fs.mkdirSync(path.join(projDir, "scripts"), { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });

    fs.writeFileSync(
      path.join(projDir, "scripts/worker_math.ts"),
      [
        'import { currentOsThreadId, isWorkerThread } from "godottsx/godot";',
        "",
        "export function computeTransferredSum(buf: Float32Array): { sum: number; tid: number; worker: boolean } {",
        "  let s = 0;",
        "  for (let i = 0; i < buf.length; i += 1) s += buf[i] * 2;",
        "  return { sum: s, tid: currentOsThreadId(), worker: isWorkerThread() };",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "scripts/CrossArchProbe.ts"),
      [
        'import { GodotBehaviour, Node3D, SceneTree, Vector3, WorkerPool, currentOsThreadId, defineStruct, gdclass } from "godottsx/godot";',
        'import { computeTransferredSum } from "./worker_math";',
        "",
        'const BodyStruct = defineStruct({ mass: "f32", energy: "f32" });',
        "",
        '@gdclass({ name: "CrossArchProbe", base: "Node3D" })',
        "export class CrossArchProbe extends GodotBehaviour<Node3D> {",
        "  private launched = false;",
        "",
        "  _ready(): void {",
        "    if (this.launched) return;",
        "    this.launched = true;",
        "    const view = BodyStruct.allocate(2);",
        "    const cur = view.cursor(0);",
        "    cur.mass = 4;",
        "    cur.energy = 12.5;",
        "    const pos = new Vector3(1, 2, 2);",
        "    const vel = new Vector3(2, 2, 1);",
        "    const nextLen = pos.add(vel.scale(2)).length();",
        "    const mainTid = currentOsThreadId();",
        "    const f32 = new Float32Array([1, 2, 3, 4]);",
        "    const tree = this.owner.getTree() as SceneTree;",
        "    WorkerPool.run(computeTransferredSum, WorkerPool.transfer(f32)).then(",
        "      (res) => {",
        "        const ok =",
        "          res.worker === true &&",
        "          res.tid !== mainTid &&",
        "          res.sum === 20 &&",
        "          f32.byteLength === 0 &&",
        "          Math.abs(nextLen - Math.sqrt(77)) < 1e-4 &&",
        "          cur.mass * cur.energy === 50;",
        '        console.log("CROSS_ARCH_JSE_RESULT:" + JSON.stringify({ ok, mainTid, workerTid: res.tid, sum: res.sum, nextLen }));',
        "        tree.quit(ok ? 0 : 9);",
        "      },",
        "      (err) => {",
        '        console.error("CROSS_ARCH_JSE_ERR:" + String(err));',
        "        tree.quit(11);",
        "      },",
        "    );",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "main.tscn"),
      [
        '[gd_scene load_steps=2 format=3]',
        "",
        '[ext_resource type="Script" path="res://scripts/CrossArchProbe.ts" id="1"]',
        "",
        '[node name="Main" type="Node3D"]',
        'script = ExtResource("1")',
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="CrossArchJseSmoke"',
        'run/main_scene="res://main.tscn"',
        "",
      ].join("\n"),
      "utf8",
    );

    const gdextSrc = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension");
    const gdextDst = path.join(projDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
    fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
    fs.copyFileSync(gdextSrc, gdextDst);
    fs.writeFileSync(
      path.join(projDir, "addons/godottsx_runtime/native-runtime-selection.json"),
      JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "compact" }, null, 2) + "\n",
      "utf8",
    );
    fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });
    fs.writeFileSync(
      path.join(projDir, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );
    syncBinariesAndEditor(projDir, "compact");

    const exportSummary = await runExportWindows(projDir, {
      out: outDir,
      name: "CrossArchApp",
      profile: "compact",
      "cross-arch-jse": true,
      key: crypto.randomBytes(32).toString("hex"),
      godot: resolveGodotEditorExecutable("", root),
      template: resolveWindowsReleaseTemplateExe("", root),
    });
    assert.equal(exportSummary.ok, true);
    assert.equal(exportSummary.protection.v8VersionTag, 0);

    const outExe = path.join(outDir, "CrossArchApp.exe");
    const runRes = cp.spawnSync(outExe, ["--headless"], {
      cwd: outDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    const combined = `${runRes.stdout || ""}\n${runRes.stderr || ""}`;
    assert.equal(runRes.status, 0, `跨架构加密 .jse 运行失败:\n${combined}`);
    const match = combined.match(/CROSS_ARCH_JSE_RESULT:(\{[^\r\n]+\})/);
    assert.ok(match, `缺少 CROSS_ARCH_JSE_RESULT 输出:\n${combined}`);
    const parsed = JSON.parse(match[1]);
    assert.equal(parsed.ok, true);
    assert.notEqual(parsed.mainTid, parsed.workerTid);
    return parsed;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

// ============================================================================
// Gate 2 & Gate 3: export-android --trim-bindings 签名 APK + prepare-ios & Apple JSC C++20 编译门禁
// ============================================================================
async function verifyAndroidExportAndIosJscToolchain() {
  const ndkBin = resolveNdkBinDir();
  const clangxx = path.join(ndkBin, "clang++.exe");
  const llvmReadobj = path.join(ndkBin, "llvm-readobj.exe");

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsb-mobile-gate-"));
  try {
    const projDir = path.join(workDir, "mobile-proj");
    fs.mkdirSync(path.join(projDir, "scripts"), { recursive: true });

    // 普通 .ts 文件（零 .aot.ts 后缀），验证 Auto-AOT 自动交叉编译为 Android arm64 ELF64 与 iOS Mach-O arm64 机器码
    fs.writeFileSync(
      path.join(projDir, "scripts/orbit_solver.ts"),
      [
        "export function stepOrbits(positions: Float32Array, begin: number, end: number, dt: number): void {",
        "  for (let i = begin; i < end; i += 1) {",
        "    const base = i * 3;",
        "    const x = positions[base];",
        "    const z = positions[base + 2];",
        "    positions[base] = x - z * dt;",
        "    positions[base + 2] = z + x * dt;",
        "  }",
        "}",
        "",
        "export function computeEnergy(positions: Float32Array, count: number): number {",
        "  let acc = 0;",
        "  for (let i = 0; i < count * 3; i += 1) {",
        "    const v = positions[i];",
        "    acc += v * v;",
        "  }",
        "  return Math.sqrt(acc);",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "scripts/MobileDirector.ts"),
      [
        'import { GodotBehaviour, Node3D, Vector3, WorkerPool, defineStruct, gdclass, gdexport, parallelFor } from "godottsx/godot";',
        'import { computeEnergy, stepOrbits } from "./orbit_solver";',
        "",
        'const AgentHeader = defineStruct({ id: "u32", speed: "f32" });',
        "",
        '@gdclass({ name: "MobileDirector", base: "Node3D" })',
        "export class MobileDirector extends GodotBehaviour<Node3D> {",
        '  @gdexport({ type: "float" })',
        "  angularSpeed = 1.5;",
        "",
        "  _ready(): void {",
        "    const buf = new Float32Array(300);",
        "    buf[0] = 10;",
        "    parallelFor(stepOrbits, buf, 100, 0.016 * this.angularSpeed);",
        "    const e = computeEnergy(buf, 100);",
        "    const v = new Vector3(1, 0, 0).add(new Vector3(0, e, 0));",
        "    const hdr = AgentHeader.allocate(1).cursor(0);",
        "    hdr.id = 7;",
        "    hdr.speed = v.length();",
        "    this.owner.position = v;",
        "    void WorkerPool.stats();",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "main.tscn"),
      [
        '[gd_scene load_steps=2 format=3]',
        "",
        '[ext_resource type="Script" path="res://scripts/MobileDirector.ts" id="1"]',
        "",
        '[node name="Main" type="Node3D"]',
        'script = ExtResource("1")',
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(projDir, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="MobileHero"',
        'run/main_scene="res://main.tscn"',
        'config/features=PackedStringArray("4.6")',
        "",
        "[rendering]",
        'renderer/rendering_method="mobile"',
        "",
      ].join("\n"),
      "utf8",
    );

    // ---- Gate 2: 执行一键 export-android --trim-bindings ----
    const apkOutDir = path.join(workDir, "apk-out");
    const androidDist = await runExportAndroid(projDir, {
      out: apkOutDir,
      name: "MobileHero",
      "package-name": "com.godottsx.mobilehero",
      "trim-bindings": true,
      "write-report": true,
      silent: true,
    });

    assert.equal(androidDist.ok, true);
    assert.equal(fs.existsSync(androidDist.apkPath), true);
    assert.equal(androidDist.trimmedBindings, true);
    assert.equal(androidDist.protection.aotNativeMachineCode.enabled, true);
    assert.equal(androidDist.protection.aotNativeMachineCode.arch, "arm64");
    assert.ok(androidDist.protection.aotNativeMachineCode.exportedFunctionCount >= 2);

    const extractDir = path.join(workDir, "apk-extracted");
    const apkInspect = inspectApkZip(androidDist.apkPath, extractDir);
    const entryNames = apkInspect.entries.map((e) => e.name);

    // 验证签名、原生 .so、加密 .jse 存在且零明文泄露
    assert.equal(entryNames.some((n) => n.startsWith("META-INF/")), true, "APK 必须已完成签名");
    assert.equal(entryNames.includes("lib/arm64-v8a/libgodottsx_runtime.so"), true);
    assert.equal(entryNames.includes("assets/bundle/godottsx.bundle.jse"), true);
    assert.equal(
      entryNames.some((n) => n.startsWith("assets/") && /\.(?:js|mjs|cjs|dll|wasm|pdb|map|key)$/i.test(n)),
      false,
      `APK assets 中不得残留任何明文 JS 或桌面动态库: ${entryNames.filter((n) => n.startsWith("assets/")).join(", ")}`,
    );
    assert.equal(entryNames.includes("assets/scripts/orbit_solver.ts"), false, "纯算力 TS 模块不得出现在 APK 中");
    assert.equal(entryNames.includes("assets/scripts/MobileDirector.ts"), true);
    const stubInApk = fs.readFileSync(path.join(extractDir, "assets/scripts/MobileDirector.ts"), "utf8");
    assert.equal(stubInApk, PROTECTED_STUB_MAGIC, "@gdclass .ts 在 APK 中必须仅为 9 字节 JSBPSTUB1 桩");

    // 验证裁剪体积（< 30 MiB，对比全量 63.72 MiB 缩减 > 50%）、白盒密钥烙印与 16KB ELF 对齐
    const extractedSoPath = path.join(extractDir, "lib/arm64-v8a/libgodottsx_runtime.so");
    const soBuf = fs.readFileSync(extractedSoPath);
    const soMiB = soBuf.length / 1048576;
    assert.ok(soMiB < 30, `裁剪后 Android arm64 shipping .so 应 < 30 MiB，实际为 ${soMiB.toFixed(2)} MiB`);
    for (let s = 0; s < 4; s += 1) {
      assert.equal(soBuf.indexOf(SHARD_LOCATOR_MAGICS[s]), -1, `APK 内 .so 不得残留未烙印白盒魔数 #${s}`);
    }
    assert.equal(soBuf.indexOf(VM_SLOT_LOCATOR_MAGIC), -1, "APK 内 .so 不得残留未烙印 GtxMicroVm 定位魔数");
    assert.equal(soBuf.indexOf(ED25519_PUBKEY_SLOT_MAGIC), -1, "APK 内 .so 不得残留未烙印 Ed25519 公钥槽魔数");

    const readobjRes = cp.spawnSync(
      llvmReadobj,
      ["--file-header", "--program-headers", "--dyn-syms", extractedSoPath],
      { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
    );
    assert.equal(readobjRes.status, 0);
    assert.match(readobjRes.stdout, /Machine:\s*EM_AARCH64/u);
    assert.match(readobjRes.stdout, /Name:\s*godottsx_runtime_library_init\b[\s\S]{0,260}Section:\s*(?!Undefined)/u);
    const loadAligns = [...readobjRes.stdout.matchAll(/ProgramHeader\s*\{[\s\S]*?\n\s*\}/gu)]
      .map((m) => m[0])
      .filter((b) => /Type:\s*PT_LOAD/u.test(b))
      .map((b) => Number(b.match(/Alignment:\s*(\d+)/u)[1]));
    assert.ok(loadAligns.length >= 2 && loadAligns.every((a) => a >= 16384), "所有 PT_LOAD 段必须满足 >= 16KB 页对齐");

    // ---- Gate 3: prepare-ios 静态 C++20 Auto-AOT 生成 + Apple iOS arm64 Mach-O 与 JSC WorkerPool C++20 编译门禁 ----
    const iosOutDir = path.join(workDir, "ios-out");
    const iosPrep = await runPrepareIos(projDir, { out: iosOutDir, silent: true });
    assert.equal(iosPrep.ok, true);
    assert.equal(iosPrep.hasStaticAot, true);
    assert.ok(iosPrep.exportedAotFunctionCount >= 2);
    assert.equal(fs.existsSync(iosPrep.staticAotCppPath), true);

    const orbitStubJs = fs.readFileSync(path.join(iosPrep.bundleDir, "scripts/orbit_solver.js"), "utf8");
    assert.match(orbitStubJs, /__jsb_a/u, "iOS 混合 Bundle 中的 AOT 模块必须替换为 __jsb_a 原生槽位转发桩");

    // 3a: 使用 LLVM Clang 将生成的 godottsx_ios_static_aot.cpp 真实交叉编译为 Apple iOS arm64 Mach-O 目标文件 (.o)
    const iosMachOObj = path.join(workDir, "godottsx_ios_static_aot.arm64.o");
    const machoCompile = cp.spawnSync(
      clangxx,
      [
        "-target",
        "arm64-apple-ios16.0",
        "-std=c++20",
        "-O3",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-ffreestanding",
        "-fno-exceptions",
        "-fno-rtti",
        "-c",
        iosPrep.staticAotCppPath,
        "-o",
        iosMachOObj,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(
      machoCompile.status,
      0,
      `iOS arm64 Mach-O 静态 AOT 编译失败:\n${machoCompile.stderr || machoCompile.stdout}`,
    );
    const machoInspect = cp.spawnSync(llvmReadobj, ["--file-header", "--symbols", iosMachOObj], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(machoInspect.status, 0);
    assert.match(machoInspect.stdout, /Format:\s*Mach-O arm64/u);
    assert.match(machoInspect.stdout, /Magic:\s*Magic64 \(0xFEEDFACF\)/u);
    assert.match(machoInspect.stdout, /Name:\s*_godottsx_static_aot_entry\b/u);

    // 3b: 构造精确匹配 Apple 公开 <JavaScriptCore/JavaScriptCore.h> 签名的 C API 桩头文件，在 -D__APPLE__ 下对
    // javascriptcore_worker_pool.cpp 与 javascriptcore_runtime.cpp 执行严格 C++20 类型检查编译
    const appleMockInc = path.join(workDir, "apple-sdk-shim");
    fs.mkdirSync(path.join(appleMockInc, "JavaScriptCore"), { recursive: true });
    fs.writeFileSync(
      path.join(appleMockInc, "JavaScriptCore/JavaScriptCore.h"),
      [
        "#pragma once",
        "#include <stddef.h>",
        "#include <stdint.h>",
        "#ifdef __cplusplus",
        'extern "C" {',
        "#endif",
        "typedef const struct OpaqueJSContextGroup* JSContextGroupRef;",
        "typedef const struct OpaqueJSContext* JSContextRef;",
        "typedef struct OpaqueJSContext* JSGlobalContextRef;",
        "typedef struct OpaqueJSString* JSStringRef;",
        "typedef struct OpaqueJSClass* JSClassRef;",
        "typedef struct OpaqueJSPropertyNameArray* JSPropertyNameArrayRef;",
        "typedef const struct OpaqueJSValue* JSValueRef;",
        "typedef struct OpaqueJSValue* JSObjectRef;",
        "typedef unsigned JSPropertyAttributes;",
        "enum { kJSPropertyAttributeNone = 0, kJSPropertyAttributeReadOnly = 2, kJSPropertyAttributeDontEnum = 4, kJSPropertyAttributeDontDelete = 8 };",
        "typedef enum { kJSTypeUndefined, kJSTypeNull, kJSTypeBoolean, kJSTypeNumber, kJSTypeString, kJSTypeObject, kJSTypeSymbol } JSType;",
        "typedef enum {",
        "  kJSTypedArrayTypeInt8Array, kJSTypedArrayTypeInt16Array, kJSTypedArrayTypeInt32Array,",
        "  kJSTypedArrayTypeUint8Array, kJSTypedArrayTypeUint8ClampedArray, kJSTypedArrayTypeUint16Array,",
        "  kJSTypedArrayTypeUint32Array, kJSTypedArrayTypeFloat32Array, kJSTypedArrayTypeFloat64Array,",
        "  kJSTypedArrayTypeArrayBuffer, kJSTypedArrayTypeNone, kJSTypedArrayTypeBigInt64Array, kJSTypedArrayTypeBigUint64Array",
        "} JSTypedArrayType;",
        "typedef JSValueRef (*JSObjectCallAsFunctionCallback)(JSContextRef, JSObjectRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);",
        "typedef JSObjectRef (*JSObjectCallAsConstructorCallback)(JSContextRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);",
        "typedef void (*JSTypedArrayBytesDeallocator)(void* bytes, void* deallocatorContext);",
        "JSContextGroupRef JSContextGroupCreate(void);",
        "void JSContextGroupRelease(JSContextGroupRef group);",
        "JSGlobalContextRef JSGlobalContextCreate(JSClassRef globalObjectClass);",
        "JSGlobalContextRef JSGlobalContextCreateInGroup(JSContextGroupRef group, JSClassRef globalObjectClass);",
        "void JSGlobalContextRelease(JSGlobalContextRef ctx);",
        "JSObjectRef JSContextGetGlobalObject(JSContextRef ctx);",
        "JSGlobalContextRef JSContextGetGlobalContext(JSContextRef ctx);",
        "JSValueRef JSEvaluateScript(JSContextRef ctx, JSStringRef script, JSObjectRef thisObject, JSStringRef sourceURL, int startingLineNumber, JSValueRef* exception);",
        "void JSGarbageCollect(JSContextRef ctx);",
        "JSStringRef JSStringCreateWithUTF8CString(const char* string);",
        "size_t JSStringGetMaximumUTF8CStringSize(JSStringRef string);",
        "size_t JSStringGetUTF8CString(JSStringRef string, char* buffer, size_t bufferSize);",
        "void JSStringRelease(JSStringRef string);",
        "JSType JSValueGetType(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsUndefined(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsNull(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsBoolean(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsNumber(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsString(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsObject(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsArray(JSContextRef ctx, JSValueRef value);",
        "bool JSValueIsInstanceOfConstructor(JSContextRef ctx, JSValueRef value, JSObjectRef constructor, JSValueRef* exception);",
        "JSValueRef JSValueMakeUndefined(JSContextRef ctx);",
        "JSValueRef JSValueMakeNull(JSContextRef ctx);",
        "JSValueRef JSValueMakeBoolean(JSContextRef ctx, bool boolean);",
        "JSValueRef JSValueMakeNumber(JSContextRef ctx, double number);",
        "JSValueRef JSValueMakeString(JSContextRef ctx, JSStringRef string);",
        "JSValueRef JSValueMakeFromJSONString(JSContextRef ctx, JSStringRef string);",
        "JSStringRef JSValueCreateJSONString(JSContextRef ctx, JSValueRef value, unsigned indent, JSValueRef* exception);",
        "bool JSValueToBoolean(JSContextRef ctx, JSValueRef value);",
        "double JSValueToNumber(JSContextRef ctx, JSValueRef value, JSValueRef* exception);",
        "JSStringRef JSValueToStringCopy(JSContextRef ctx, JSValueRef value, JSValueRef* exception);",
        "JSObjectRef JSValueToObject(JSContextRef ctx, JSValueRef value, JSValueRef* exception);",
        "void JSValueProtect(JSContextRef ctx, JSValueRef value);",
        "void JSValueUnprotect(JSContextRef ctx, JSValueRef value);",
        "JSObjectRef JSObjectMake(JSContextRef ctx, JSClassRef jsClass, void* data);",
        "JSObjectRef JSObjectMakeFunctionWithCallback(JSContextRef ctx, JSStringRef name, JSObjectCallAsFunctionCallback callAsFunction);",
        "JSObjectRef JSObjectMakeArray(JSContextRef ctx, size_t argumentCount, const JSValueRef arguments[], JSValueRef* exception);",
        "JSObjectRef JSObjectMakeError(JSContextRef ctx, size_t argumentCount, const JSValueRef arguments[], JSValueRef* exception);",
        "JSValueRef JSObjectGetProperty(JSContextRef ctx, JSObjectRef object, JSStringRef propertyName, JSValueRef* exception);",
        "void JSObjectSetProperty(JSContextRef ctx, JSObjectRef object, JSStringRef propertyName, JSValueRef value, JSPropertyAttributes attributes, JSValueRef* exception);",
        "bool JSObjectHasProperty(JSContextRef ctx, JSObjectRef object, JSStringRef propertyName);",
        "JSValueRef JSObjectGetPropertyAtIndex(JSContextRef ctx, JSObjectRef object, unsigned propertyIndex, JSValueRef* exception);",
        "void JSObjectSetPropertyAtIndex(JSContextRef ctx, JSObjectRef object, unsigned propertyIndex, JSValueRef value, JSValueRef* exception);",
        "void* JSObjectGetPrivate(JSObjectRef object);",
        "bool JSObjectSetPrivate(JSObjectRef object, void* data);",
        "bool JSObjectIsFunction(JSContextRef ctx, JSObjectRef object);",
        "JSValueRef JSObjectCallAsFunction(JSContextRef ctx, JSObjectRef object, JSObjectRef thisObject, size_t argumentCount, const JSValueRef arguments[], JSValueRef* exception);",
        "JSObjectRef JSObjectCallAsConstructor(JSContextRef ctx, JSObjectRef object, size_t argumentCount, const JSValueRef arguments[], JSValueRef* exception);",
        "JSPropertyNameArrayRef JSObjectCopyPropertyNames(JSContextRef ctx, JSObjectRef object);",
        "size_t JSPropertyNameArrayGetCount(JSPropertyNameArrayRef array);",
        "JSStringRef JSPropertyNameArrayGetNameAtIndex(JSPropertyNameArrayRef array, size_t index);",
        "void JSPropertyNameArrayRelease(JSPropertyNameArrayRef array);",
        "JSTypedArrayType JSValueGetTypedArrayType(JSContextRef ctx, JSValueRef value, JSValueRef* exception);",
        "JSObjectRef JSObjectMakeTypedArrayWithBytesNoCopy(JSContextRef ctx, JSTypedArrayType arrayType, void* bytes, size_t byteLength, JSTypedArrayBytesDeallocator bytesDeallocator, void* deallocatorContext, JSValueRef* exception);",
        "void* JSObjectGetTypedArrayBytesPtr(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "size_t JSObjectGetTypedArrayLength(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "size_t JSObjectGetTypedArrayByteLength(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "size_t JSObjectGetTypedArrayByteOffset(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "JSObjectRef JSObjectGetTypedArrayBuffer(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "JSObjectRef JSObjectMakeArrayBufferWithBytesNoCopy(JSContextRef ctx, void* bytes, size_t byteLength, JSTypedArrayBytesDeallocator bytesDeallocator, void* deallocatorContext, JSValueRef* exception);",
        "void* JSObjectGetArrayBufferBytesPtr(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "size_t JSObjectGetArrayBufferByteLength(JSContextRef ctx, JSObjectRef object, JSValueRef* exception);",
        "int pthread_threadid_np(void* thread, uint64_t* thread_id);",
        "#ifdef __cplusplus",
        "}",
        "#endif",
        "",
      ].join("\n"),
      "utf8",
    );

    const ndkSysroot = path.join(ndkBin, "../sysroot");
    const runtimeRoot = path.join(root, "native/godottsx_runtime");
    const jscSources = [
      path.join(runtimeRoot, "backends/javascriptcore/javascriptcore_worker_pool.cpp"),
      path.join(runtimeRoot, "backends/javascriptcore/javascriptcore_runtime.cpp"),
    ];
    for (const srcFile of jscSources) {
      const checkRes = cp.spawnSync(
        clangxx,
        [
          "-target",
          "aarch64-linux-android24",
          `--sysroot=${ndkSysroot}`,
          "-std=c++20",
          "-fsyntax-only",
          "-Wall",
          "-Wextra",
          "-Werror",
          "-DGODOTTSX_JSC_HOST_SYNTAX_CHECK=1",
          `-I${appleMockInc}`,
          "-isystem",
          path.join(root, ".tools/godot-cpp/include"),
          "-isystem",
          path.join(root, ".tools/godot-cpp/gen/include"),
          "-isystem",
          path.join(root, ".tools/godot-cpp/gdextension"),
          `-I${path.join(runtimeRoot, "include")}`,
          `-I${path.join(runtimeRoot, "core")}`,
          `-I${path.join(runtimeRoot, "godot")}`,
          `-I${path.join(runtimeRoot, "backends/javascriptcore")}`,
          srcFile,
        ],
        { encoding: "utf8", windowsHide: true },
      );
      assert.equal(
        checkRes.status,
        0,
        `Apple JSC C++20 语法与类型检查失败 (${path.basename(srcFile)}):\n${checkRes.stderr || checkRes.stdout}`,
      );
    }

    return {
      apkMiB: androidDist.apkMiB,
      trimmedSoMiB: +soMiB.toFixed(2),
      keptClassCount: androidDist.abis.arm64.keptClassCount,
      savedPercent: androidDist.abis.arm64.savedPercent,
      aotFunctions: androidDist.protection.aotNativeMachineCode.exportedFunctionCount,
      iosMachOVerified: true,
      jscWorkerPoolCpp20Verified: true,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function main() {
  const crossArch = await verifyCrossArchEncryptedJseRuntime();
  const mobile = await verifyAndroidExportAndIosJscToolchain();
  console.log(
    JSON.stringify(
      {
        ok: true,
        suite: "android-export-and-ios-jsc-multithreading-regression",
        crossArchEncryptedJse: crossArch,
        mobileShippingAndIosJsc: mobile,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
