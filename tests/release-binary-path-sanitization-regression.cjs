#!/usr/bin/env node
"use strict";

// 发行二进制绝对源码路径检查与构建前缀映射回归：
// 1) 直接二进制扫描：覆盖典型跨平台绝对路径负例（Windows 盘符正/反斜杠、UNC、UTF-16LE、macOS /Users、Linux /home /workspace /github）
//    与合法相对路径 + Emscripten 虚拟 /emsdk 前缀正例，并确认报错文本不回显宿主机绝对前缀；
// 2) 真实嵌套 ZIP（web_nothreads_release.zip -> godot.wasm）与真实 Brotli（.wasm.br）正负控；
// 3) verifyReleaseDistributionDir 发行门禁集成：覆盖四变体 Windows 单包 + Web 单包 + 精确并集 all-platforms + SHA256SUMS 完整校验、
//    单包/合并包篡改与分叉负控、漏列 SHA256SUMS 负控，以及无 Windows 单包的旧开发夹具兼容；
// 4) 构建入口前缀映射辅助与 SConstruct / web_sconstruct.py / SCsub 跨平台约束检查。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  assertCleanBinaryPathResults,
  inspectBinaryMemberBytes,
  scanBufferForAbsoluteSourcePaths,
  verifyReleaseDirBinaryPaths,
  verifyTarGzArchiveBinaryPaths,
  verifyZipArchiveBinaryPaths,
} = require("../tools/native-runtime-build-toolchain/check-release-binary-paths.cjs");

const {
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
  WEB_PROVENANCE_REL,
  WEB_SIDE_REL,
  WEB_TEMPLATE_REL,
  WINDOWS_RELEASE_ARCHIVE_NAME,
  verifyMergedAllPlatformsArchive,
  verifyReleaseDistributionDir,
  verifyWebRuntimeArchive,
  verifyWindowsRuntimeArchive,
} = require("../tools/native-runtime-build-toolchain/package-web-runtime.cjs");

const {
  REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  REQUIRED_FAST_TYPED_ABI_EXPORTS,
  REQUIRED_TYPED_ABI_EXPORTS,
  appendEmccPrefixMapEnv,
  buildClangFilePrefixMapFlags,
} = require("../tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs");

const { buildClangPrefixMapArgs } = require("../tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs");
const { buildZipBuffer } = require("../tools/package-godot-addon/package-godot-addon.cjs");

const repoRoot = path.resolve(__dirname, "..");

function encodeUleb128(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function makeWasmSection(id, payload) {
  return Buffer.concat([Buffer.from([id]), encodeUleb128(payload.length), payload]);
}

// 构造合法的可通过 WebAssembly.Module 与小游戏特性兼容校验的最小 WASM，并在主动数据段中嵌入指定测试字符串
function buildSyntheticWasm({ exportFunctions = [], exportMemory = true, dataStrings = [] }) {
  const sections = [];
  // Type section (id=1): 1 func type () -> ()
  sections.push(makeWasmSection(1, Buffer.from([0x01, 0x60, 0x00, 0x00])));
  // Function section (id=3): 1 function of type 0
  sections.push(makeWasmSection(3, Buffer.from([0x01, 0x00])));
  // Memory section (id=5): 1 page min=1
  if (exportMemory) {
    sections.push(makeWasmSection(5, Buffer.from([0x01, 0x00, 0x01])));
  }
  // Export section (id=7)
  const exportEntries = [];
  if (exportMemory) {
    const nameBuf = Buffer.from("memory", "utf8");
    exportEntries.push(Buffer.concat([encodeUleb128(nameBuf.length), nameBuf, Buffer.from([0x02, 0x00])]));
  }
  for (const fnName of exportFunctions) {
    const nameBuf = Buffer.from(fnName, "utf8");
    exportEntries.push(Buffer.concat([encodeUleb128(nameBuf.length), nameBuf, Buffer.from([0x00, 0x00])]));
  }
  sections.push(makeWasmSection(7, Buffer.concat([encodeUleb128(exportEntries.length), ...exportEntries])));
  // Code section (id=10): 1 empty function body (0 locals, end)
  sections.push(makeWasmSection(10, Buffer.from([0x01, 0x02, 0x00, 0x0b])));
  // Data section (id=11): active segment at offset 16
  if (dataStrings.length > 0 && exportMemory) {
    const dataBuf = Buffer.concat(dataStrings.map((s) => Buffer.concat([Buffer.from(s, "utf8"), Buffer.from([0x00])])));
    const seg = Buffer.concat([
      Buffer.from([0x01, 0x00, 0x41, 0x10, 0x0b]),
      encodeUleb128(dataBuf.length),
      dataBuf,
    ]);
    sections.push(makeWasmSection(11, seg));
  }
  const wasm = Buffer.concat([Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]), ...sections]);
  // 自校验为合法 WebAssembly.Module
  new WebAssembly.Module(wasm);
  return wasm;
}

function sha256Buf(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buf(fs.readFileSync(filePath));
}

function createTarGzFromMap(fileMap, outTarPath) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "rc2-tar-stage-"));
  try {
    for (const [rel, content] of Object.entries(fileMap)) {
      const dst = path.join(stage, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"));
    }
    const res = childProcess.spawnSync("tar", ["-czf", outTarPath, "-C", stage, "."], { encoding: "utf8" });
    assert.equal(res.status, 0, `tar 打包失败：${res.stderr}`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function writeSha256Sums(dir, archiveNames) {
  const lines = [...archiveNames]
    .sort()
    .map((name) => `${sha256File(path.join(dir, name))}  ${name}\n`);
  fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), lines.join(""), "utf8");
}

function testDirectBufferScanning() {
  // 1a. 合法相对路径与 Emscripten 规范虚拟路径必须放行
  const validBuf = Buffer.concat([
    Buffer.from("./src/core/class_db.cpp\0", "utf8"),
    Buffer.from(".\\native\\godottsx_runtime\\core\\godottsx_runtime.cpp\0", "utf8"),
    Buffer.from("tools/godot-web-minigame-template/custom_modules/godottsx_web_static/register_types.cpp\0", "utf8"),
    Buffer.from("godot-cpp/include/godot_cpp/core/memory.hpp\0", "utf8"),
    Buffer.from("native/godottsx_runtime/third_party/quickjs-ng/quickjs.c\0", "utf8"),
    Buffer.from("/emsdk/emscripten/system/lib/libcxxabi/src/private_typeinfo.cpp\0", "utf8"),
    Buffer.from("https://example.com/docs/sample.cpp\0", "utf8"),
  ]);
  const cleanScan = scanBufferForAbsoluteSourcePaths(validBuf);
  assert.equal(cleanScan.ok, true);
  assert.equal(cleanScan.absoluteSourcePathCount, 0);
  assert.deepEqual(cleanScan.sourceBasenames, []);

  // 1b. 典型跨平台构建机绝对路径必须全部拦截且不回显宿主机前缀
  const negativeSamples = [
    { label: "win-backslash", buf: Buffer.from("C:\\Users\\builder\\repo\\src\\win_bs.cpp\0", "utf8"), base: "win_bs.cpp", cat: "windows-drive" },
    { label: "win-forwardslash", buf: Buffer.from("D:/agent/work/proj/include/win_fs.hpp\0", "utf8"), base: "win_fs.hpp", cat: "windows-drive" },
    { label: "win-utf8-chinese", buf: Buffer.from("C:/研发 工作区/引擎/中文基名.cpp\0", "utf8"), base: "中文基名.cpp", cat: "windows-drive" },
    { label: "win-unc", buf: Buffer.from("\\\\buildbox\\share\\proj\\unc_file.c\0", "utf8"), base: "unc_file.c", cat: "windows-unc" },
    { label: "win-utf16le", buf: Buffer.from("E:\\iso\\repo\\core\\wide_file.cxx\0", "utf16le"), base: "wide_file.cxx", cat: "windows-drive-utf16le" },
    { label: "win-utf16le-chinese", buf: Buffer.from("C:/研发 工作区/引擎/路径.cpp\0", "utf16le"), base: "路径.cpp", cat: "windows-drive-utf16le" },
    { label: "win-utf16le-odd-align", buf: Buffer.concat([Buffer.from([0x00]), Buffer.from("C:/研发 工作区/引擎/对齐.cpp\0", "utf16le")]), base: "对齐.cpp", cat: "windows-drive-utf16le" },
    { label: "win-utf16le-short", buf: Buffer.from("D:/x.c\0", "utf16le"), base: "x.c", cat: "windows-drive-utf16le" },
    { label: "win-utf16le-unc", buf: Buffer.from("\\\\buildbox\\share\\研发\\宽路径.cpp\0", "utf16le"), base: "宽路径.cpp", cat: "windows-unc-utf16le" },
    { label: "macos-users", buf: Buffer.from("/Users/ci/work/GodotTSX/src/mac_impl.mm\0", "utf8"), base: "mac_impl.mm", cat: "unix-users" },
    { label: "linux-home", buf: Buffer.from("/home/runner/work/GodotTSX/GodotTSX/src/linux_impl.cpp\0", "utf8"), base: "linux_impl.cpp", cat: "unix-home" },
    { label: "ci-workspace", buf: Buffer.from("/workspace/build/native/ws_hdr.h\0", "utf8"), base: "ws_hdr.h", cat: "unix-workspace" },
    { label: "ci-github", buf: Buffer.from("/github/workspace/src/gh_mod.cc\0", "utf8"), base: "gh_mod.cc", cat: "unix-github" },
  ];

  for (const sample of negativeSamples) {
    const res = scanBufferForAbsoluteSourcePaths(sample.buf);
    assert.equal(res.ok, false, `负例 ${sample.label} 必须拦截`);
    assert.equal(res.absoluteSourcePathCount, 1, `负例 ${sample.label} 计数应为 1`);
    assert.deepEqual(res.sourceBasenames, [sample.base]);
    assert.ok(res.categories.includes(sample.cat), `负例 ${sample.label} 分类应含 ${sample.cat}，实际 ${res.categories}`);

    // 验证 assertCleanBinaryPathResults 抛出的错误信息严格脱敏（不含盘符或 /Users/ /home/）
    const memberResults = inspectBinaryMemberBytes(`bin/${sample.label}.dll`, sample.buf);
    assert.throws(
      () => assertCleanBinaryPathResults(memberResults, "test-fixture"),
      (err) => {
        assert.match(err.message, /绝对源码路径/);
        assert.ok(err.message.includes(sample.base));
        assert.doesNotMatch(err.message, /[A-Za-z]:[/\\]|\/Users\/|\/home\/|\/workspace\/|\/github\/|\\\\buildbox/);
        return true;
      },
    );
  }
}

function testNestedZipAndBrotliControls(tmpRoot) {
  const staticExports = [
    ...REQUIRED_TYPED_ABI_EXPORTS,
    ...REQUIRED_FAST_TYPED_ABI_EXPORTS,
    ...REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  ];
  const cleanStaticWasm = buildSyntheticWasm({
    exportFunctions: staticExports,
    dataStrings: [
      "./.tools/godot-cpp/src/core/class_db.cpp",
      "tools/godot-web-minigame-template/custom_modules/godottsx_web_static/register_types.cpp",
    ],
  });
  const dirtyStaticWasm = buildSyntheticWasm({
    exportFunctions: staticExports,
    dataStrings: ["D:\\secret-host\\proj\\tools\\godot-web-minigame-template\\custom_modules\\godottsx_web_static\\register_types.cpp"],
  });

  const cleanZipPath = path.join(tmpRoot, "clean_static.zip");
  const dirtyZipPath = path.join(tmpRoot, "dirty_static.zip");
  fs.writeFileSync(
    cleanZipPath,
    buildZipBuffer([
      { name: "godot.wasm", data: cleanStaticWasm },
      { name: "godot.js", data: Buffer.from("// stub\n", "utf8") },
      { name: "godot.html", data: Buffer.from("<html></html>\n", "utf8") },
    ]),
  );
  fs.writeFileSync(
    dirtyZipPath,
    buildZipBuffer([
      { name: "godot.wasm", data: dirtyStaticWasm },
      { name: "godot.js", data: Buffer.from("// stub\n", "utf8") },
      { name: "godot.html", data: Buffer.from("<html></html>\n", "utf8") },
    ]),
  );

  const cleanZipAudit = verifyZipArchiveBinaryPaths(cleanZipPath);
  assert.equal(cleanZipAudit.ok, true);
  assert.equal(cleanZipAudit.checkedCount, 1);

  assert.throws(
    () => verifyZipArchiveBinaryPaths(dirtyZipPath),
    (err) => {
      assert.match(err.message, /godot\.wasm/);
      assert.match(err.message, /register_types\.cpp/);
      assert.doesNotMatch(err.message, /D:\\secret-host/);
      return true;
    },
  );

  // 真实 Brotli (.wasm.br) 正负控
  const cleanVmWasm = buildSyntheticWasm({
    exportFunctions: ["jb_hu_init"],
    dataStrings: ["native/godottsx_runtime/third_party/quickjs-ng/quickjs.c"],
  });
  const dirtyVmWasm = buildSyntheticWasm({
    exportFunctions: ["jb_hu_init"],
    dataStrings: ["/home/ci-builder/repo/native/godottsx_runtime/third_party/quickjs-ng/quickjs.c"],
  });
  const cleanBr = zlib.brotliCompressSync(cleanVmWasm);
  const dirtyBr = zlib.brotliCompressSync(dirtyVmWasm);

  const cleanBrAudit = assertCleanBinaryPathResults(
    inspectBinaryMemberBytes("libs/godottsx/tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br", cleanBr),
    "clean-br",
  );
  assert.equal(cleanBrAudit.ok, true);
  assert.equal(cleanBrAudit.checkedCount, 1);

  assert.throws(
    () =>
      assertCleanBinaryPathResults(
        inspectBinaryMemberBytes("libs/godottsx/tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br", dirtyBr),
        "dirty-br",
      ),
    (err) => {
      assert.match(err.message, /\[brotli\]/);
      assert.match(err.message, /quickjs\.c/);
      assert.doesNotMatch(err.message, /\/home\/ci-builder/);
      return true;
    },
  );
}

function testReleaseDirIntegration(tmpRoot) {
  const staticExports = [
    ...REQUIRED_TYPED_ABI_EXPORTS,
    ...REQUIRED_FAST_TYPED_ABI_EXPORTS,
    ...REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  ];
  const cleanStaticWasm = buildSyntheticWasm({
    exportFunctions: staticExports,
    dataStrings: ["./.tools/godot-cpp/src/godot.cpp"],
  });
  const dirtyStaticWasm = buildSyntheticWasm({
    exportFunctions: staticExports,
    dataStrings: ["/home/runner/work/GodotTSX/.tools/godot-cpp/src/godot.cpp"],
  });
  const cleanSideWasm = buildSyntheticWasm({
    exportFunctions: ["godottsx_runtime_library_init"],
    dataStrings: ["./.tools/godot-cpp/src/core/class_db.cpp"],
  });
  const cleanStaticZip = buildZipBuffer([
    { name: "godot.wasm", data: cleanStaticWasm },
    { name: "godot.js", data: Buffer.from("// web\n", "utf8") },
    { name: "godot.html", data: Buffer.from("<!doctype html>\n", "utf8") },
  ]);
  const dirtyStaticZip = buildZipBuffer([
    { name: "godot.wasm", data: dirtyStaticWasm },
    { name: "godot.js", data: Buffer.from("// web\n", "utf8") },
    { name: "godot.html", data: Buffer.from("<!doctype html>\n", "utf8") },
  ]);
  const webProv = Buffer.from(JSON.stringify({ schemaVersion: 2, artifactSha256: sha256Buf(cleanSideWasm) }) + "\n", "utf8");

  const webMap = {
    [WEB_SIDE_REL]: cleanSideWasm,
    [WEB_PROVENANCE_REL]: webProv,
    [WEB_TEMPLATE_REL]: cleanStaticZip,
  };

  // 4 个互异的合成干净 Windows DLL + 伴随 provenance
  const dllCompact = Buffer.from("MZ\0SYNTH_COMPACT_DLL\0./.tools/godot-cpp/src/core/class_db.cpp\0", "utf8");
  const dllSpeed = Buffer.from("MZ\0SYNTH_SPEED_DLL\0./.tools/godot-cpp/src/core/memory.cpp\0", "utf8");
  const dllShipCompact = Buffer.from("MZ\0SYNTH_SHIP_COMPACT_DLL\0", "utf8");
  const dllShipSpeed = Buffer.from("MZ\0SYNTH_SHIP_SPEED_DLL\0", "utf8");
  const makeProv = (buf, label) =>
    Buffer.from(JSON.stringify({ schemaVersion: 2, artifactLabel: label, artifactSha256: sha256Buf(buf) }) + "\n", "utf8");

  const winMap = {
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll": dllCompact,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll.provenance.json": makeProv(dllCompact, "compact"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll": dllCompact,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll.provenance.json": makeProv(dllCompact, "compact"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll": dllCompact,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll.provenance.json": makeProv(dllCompact, "compact"),
    ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll": dllSpeed,
    ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json": makeProv(dllSpeed, "speed"),
    ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll": dllShipCompact,
    ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll.provenance.json": makeProv(dllShipCompact, "ship-compact"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll": dllShipCompact,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll.provenance.json": makeProv(dllShipCompact, "ship-compact"),
    ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll": dllShipSpeed,
    ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll.provenance.json": makeProv(dllShipSpeed, "ship-speed"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll": dllShipSpeed,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll.provenance.json": makeProv(dllShipSpeed, "ship-speed"),
  };

  const addonBuf = buildZipBuffer([
    { name: "addons/godottsx_editor/plugin.cfg", data: Buffer.from('[plugin]\nversion="0.2.0"\n', "utf8") },
  ]);
  const legacyToolchainMap = {
    "libs/godottsx/prebuilt/toolchain-manifest.json": JSON.stringify({ schema: "godottsx-standalone-toolchain-v1", version: "v0.2.0-rc.2" }),
  };

  // 正控 1：完整 5 归档（含 Windows 四变体单包 + Web 单包 + 精确并集 all-platforms）
  const fullDir = path.join(tmpRoot, "full-release-dir");
  fs.mkdirSync(fullDir, { recursive: true });
  createTarGzFromMap(webMap, path.join(fullDir, "godottsx-runtime-web-wasm.tar.gz"));
  createTarGzFromMap(winMap, path.join(fullDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...winMap }, path.join(fullDir, "godottsx-runtime-all-platforms.tar.gz"));
  fs.writeFileSync(path.join(fullDir, "godottsx-addon.zip"), addonBuf);
  createTarGzFromMap(legacyToolchainMap, path.join(fullDir, "godottsx-toolchain.tar.gz"));
  const all5 = [
    "godottsx-addon.zip",
    "godottsx-runtime-all-platforms.tar.gz",
    "godottsx-runtime-web-wasm.tar.gz",
    WINDOWS_RELEASE_ARCHIVE_NAME,
    "godottsx-toolchain.tar.gz",
  ];
  writeSha256Sums(fullDir, all5);

  const fullRes = verifyReleaseDistributionDir(fullDir);
  assert.equal(fullRes.ok, true);
  assert.equal(fullRes.windowsArchive.present, true);
  assert.equal(fullRes.windowsArchive.fourVariantComplete, true);
  assert.equal(fullRes.windowsArchive.distinctVariantCount, 4);
  assert.equal(fullRes.mergedArchive.matchedWindowsMembersCount, 16);
  assert.ok(fullRes.checksums[WINDOWS_RELEASE_ARCHIVE_NAME]);

  const dirScan = verifyReleaseDirBinaryPaths(fullDir);
  assert.equal(dirScan.ok, true);
  assert.equal(dirScan.totalViolations, 0);

  // 负控 1：Windows 单包某 DLL 含构建机绝对路径 -> 拒绝
  const dirtyWinDir = path.join(tmpRoot, "dirty-win-dir");
  fs.cpSync(fullDir, dirtyWinDir, { recursive: true });
  const leakedDll = Buffer.from("MZ\0LEAK\0E:\\private-build\\repo\\.tools\\godot-cpp\\src\\core\\class_db.cpp\0", "utf8");
  const dirtyWinMap = {
    ...winMap,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll": leakedDll,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll.provenance.json": makeProv(leakedDll, "compact"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll": leakedDll,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll.provenance.json": makeProv(leakedDll, "compact"),
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll": leakedDll,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll.provenance.json": makeProv(leakedDll, "compact"),
  };
  createTarGzFromMap(dirtyWinMap, path.join(dirtyWinDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...dirtyWinMap }, path.join(dirtyWinDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(dirtyWinDir, all5);
  assert.throws(() => verifyWindowsRuntimeArchive(path.join(dirtyWinDir, WINDOWS_RELEASE_ARCHIVE_NAME)), /绝对源码路径/);
  assert.throws(() => verifyReleaseDistributionDir(dirtyWinDir), /绝对源码路径/);

  // 负控 2：all-platforms 中 Windows 成员与单独 Windows 归档字节分叉 -> 拒绝
  const divergeDir = path.join(tmpRoot, "diverge-win-dir");
  fs.cpSync(fullDir, divergeDir, { recursive: true });
  const otherSpeedDll = Buffer.from("MZ\0DIFFERENT_CLEAN_SPEED_DLL\0./src/other.cpp\0", "utf8");
  createTarGzFromMap(
    {
      ...webMap,
      ...winMap,
      ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll": otherSpeedDll,
    },
    path.join(divergeDir, "godottsx-runtime-all-platforms.tar.gz"),
  );
  writeSha256Sums(divergeDir, all5);
  assert.throws(() => verifyReleaseDistributionDir(divergeDir), /与单独 Windows 归档字节不一致/);

  // 负控 3：all-platforms 夹带单独 Windows 归档之外的多余 Windows 成员 -> 拒绝
  const extraWinDir = path.join(tmpRoot, "extra-win-dir");
  fs.cpSync(fullDir, extraWinDir, { recursive: true });
  createTarGzFromMap(
    {
      ...webMap,
      ...winMap,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/rogue/extra.dll": Buffer.from("MZ\0CLEAN\0", "utf8"),
    },
    path.join(extraWinDir, "godottsx-runtime-all-platforms.tar.gz"),
  );
  writeSha256Sums(extraWinDir, all5);
  assert.throws(() => verifyReleaseDistributionDir(extraWinDir), /多余 Windows 成员/);

  // 负控 4：存在 Windows 单包但 SHA256SUMS.txt 漏列 -> 拒绝
  const omitSumsDir = path.join(tmpRoot, "omit-win-sums-dir");
  fs.cpSync(fullDir, omitSumsDir, { recursive: true });
  writeSha256Sums(omitSumsDir, all5.filter((n) => n !== WINDOWS_RELEASE_ARCHIVE_NAME));
  assert.throws(() => verifyReleaseDistributionDir(omitSumsDir), /SHA256SUMS\.txt 未覆盖发行归档：godottsx-runtime-windows-x86_64\.tar\.gz/);

  // 负控 5：Web 归档嵌套 ZIP 内 godot.wasm 含 Linux CI 绝对路径 -> 拒绝
  const dirtyWebDir = path.join(tmpRoot, "dirty-web-dir");
  fs.cpSync(fullDir, dirtyWebDir, { recursive: true });
  const dirtyWebMap = { ...webMap, [WEB_TEMPLATE_REL]: dirtyStaticZip };
  createTarGzFromMap(dirtyWebMap, path.join(dirtyWebDir, "godottsx-runtime-web-wasm.tar.gz"));
  createTarGzFromMap({ ...dirtyWebMap, ...winMap }, path.join(dirtyWebDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(dirtyWebDir, all5);
  assert.throws(() => verifyWebRuntimeArchive(path.join(dirtyWebDir, "godottsx-runtime-web-wasm.tar.gz")), /绝对源码路径/);
  assert.throws(() => verifyMergedAllPlatformsArchive(path.join(dirtyWebDir, "godottsx-runtime-all-platforms.tar.gz")), /绝对源码路径/);
  assert.throws(() => verifyReleaseDistributionDir(dirtyWebDir), /绝对源码路径/);

  // 负控 6：Windows 归档缺失变体（缺 shipping/speed）-> 拒绝
  const missingVarDir = path.join(tmpRoot, "missing-win-variant-dir");
  fs.cpSync(fullDir, missingVarDir, { recursive: true });
  const missingVarWinMap = { ...winMap };
  delete missingVarWinMap[".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll"];
  delete missingVarWinMap[".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll.provenance.json"];
  delete missingVarWinMap["godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll"];
  delete missingVarWinMap["godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll.provenance.json"];
  createTarGzFromMap(missingVarWinMap, path.join(missingVarDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...missingVarWinMap }, path.join(missingVarDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(missingVarDir, all5);
  assert.throws(() => verifyWindowsRuntimeArchive(path.join(missingVarDir, WINDOWS_RELEASE_ARCHIVE_NAME)), /缺少正式四变体/);
  assert.throws(() => verifyReleaseDistributionDir(missingVarDir), /缺少正式四变体/);

  // 负控 7：Windows 归档缺少伴随 .provenance.json -> 拒绝
  const missingProvDir = path.join(tmpRoot, "missing-win-prov-dir");
  fs.cpSync(fullDir, missingProvDir, { recursive: true });
  const missingProvWinMap = { ...winMap };
  delete missingProvWinMap[".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json"];
  createTarGzFromMap(missingProvWinMap, path.join(missingProvDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...missingProvWinMap }, path.join(missingProvDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(missingProvDir, all5);
  assert.throws(() => verifyWindowsRuntimeArchive(path.join(missingProvDir, WINDOWS_RELEASE_ARCHIVE_NAME)), /缺少正式四变体/);
  assert.throws(() => verifyReleaseDistributionDir(missingProvDir), /缺少正式四变体/);

  // 负控 8：Windows .provenance.json 中 artifactSha256 为空 -> 拒绝
  const emptyShaDir = path.join(tmpRoot, "empty-win-sha-dir");
  fs.cpSync(fullDir, emptyShaDir, { recursive: true });
  const emptyShaWinMap = {
    ...winMap,
    ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json": Buffer.from(
      JSON.stringify({ schemaVersion: 2, artifactLabel: "speed", artifactSha256: "" }) + "\n",
      "utf8",
    ),
  };
  createTarGzFromMap(emptyShaWinMap, path.join(emptyShaDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...emptyShaWinMap }, path.join(emptyShaDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(emptyShaDir, all5);
  assert.throws(() => verifyWindowsRuntimeArchive(path.join(emptyShaDir, WINDOWS_RELEASE_ARCHIVE_NAME)), /缺少有效的 64 位 artifactSha256/);
  assert.throws(() => verifyReleaseDistributionDir(emptyShaDir), /缺少有效的 64 位 artifactSha256/);

  // 负控 9：Windows 源件与副本的 .provenance.json 字节不一致 -> 拒绝
  const diffProvCopyDir = path.join(tmpRoot, "diff-win-prov-copy-dir");
  fs.cpSync(fullDir, diffProvCopyDir, { recursive: true });
  const diffProvWinMap = {
    ...winMap,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll.provenance.json": Buffer.from(
      JSON.stringify({ schemaVersion: 2, artifactLabel: "compact-copy-tampered", artifactSha256: sha256Buf(dllCompact) }) + "\n",
      "utf8",
    ),
  };
  createTarGzFromMap(diffProvWinMap, path.join(diffProvCopyDir, WINDOWS_RELEASE_ARCHIVE_NAME));
  createTarGzFromMap({ ...webMap, ...diffProvWinMap }, path.join(diffProvCopyDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(diffProvCopyDir, all5);
  assert.throws(() => verifyWindowsRuntimeArchive(path.join(diffProvCopyDir, WINDOWS_RELEASE_ARCHIVE_NAME)), /来源记录副本与源件字节不一致/);
  assert.throws(() => verifyReleaseDistributionDir(diffProvCopyDir), /来源记录副本与源件字节不一致/);

  // 正控 2：兼容无单独 Windows 归档的旧开发夹具（4 归档）
  const legacyNoWinDir = path.join(tmpRoot, "legacy-no-win-dir");
  fs.mkdirSync(legacyNoWinDir, { recursive: true });
  createTarGzFromMap(webMap, path.join(legacyNoWinDir, "godottsx-runtime-web-wasm.tar.gz"));
  createTarGzFromMap(webMap, path.join(legacyNoWinDir, "godottsx-runtime-all-platforms.tar.gz"));
  fs.writeFileSync(path.join(legacyNoWinDir, "godottsx-addon.zip"), addonBuf);
  createTarGzFromMap(legacyToolchainMap, path.join(legacyNoWinDir, "godottsx-toolchain.tar.gz"));
  writeSha256Sums(legacyNoWinDir, all5.filter((n) => n !== WINDOWS_RELEASE_ARCHIVE_NAME));
  const legacyRes = verifyReleaseDistributionDir(legacyNoWinDir);
  assert.equal(legacyRes.ok, true);
  assert.equal(legacyRes.windowsArchive.present, false);
  assert.equal(legacyRes.toolchainTar.hotUpdateWasmMode, "legacy-no-hotupdate");

  // 正负控 10：CI 五平台合并包（含 Linux .so、macOS .dylib、Android .so）零路径放行与 runner 绝对路径拦截
  const cleanLinuxSo = Buffer.from("\x7fELF\0CLEAN_LINUX_SO\0./.tools/godot-cpp/src/core/class_db.cpp\0", "utf8");
  const cleanMacDylib = Buffer.from("\xcf\xfa\xed\xfe\0CLEAN_MAC_DYLIB\0./.tools/godot-cpp/src/core/class_db.cpp\0", "utf8");
  const cleanAndroidSo = Buffer.from("\x7fELF\0CLEAN_ANDROID_SO\0./.tools/godot-cpp/src/core/class_db.cpp\0", "utf8");
  const multiPlatformExtraMap = {
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so": cleanLinuxSo,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib": cleanMacDylib,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so": cleanAndroidSo,
  };
  const cleanMultiDir = path.join(tmpRoot, "clean-multi-platform-dir");
  fs.cpSync(fullDir, cleanMultiDir, { recursive: true });
  createTarGzFromMap({ ...webMap, ...winMap, ...multiPlatformExtraMap }, path.join(cleanMultiDir, "godottsx-runtime-all-platforms.tar.gz"));
  writeSha256Sums(cleanMultiDir, all5);
  const cleanMultiRes = verifyReleaseDistributionDir(cleanMultiDir);
  assert.equal(cleanMultiRes.ok, true);
  assert.equal(cleanMultiRes.mergedArchive.binaryPathAudit.checkedCount, 13);

  const dirtyMacMultiDir = path.join(tmpRoot, "dirty-mac-multi-platform-dir");
  fs.cpSync(cleanMultiDir, dirtyMacMultiDir, { recursive: true });
  createTarGzFromMap(
    {
      ...webMap,
      ...winMap,
      ...multiPlatformExtraMap,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib": Buffer.from(
        "\xcf\xfa\xed\xfe\0DIRTY_MAC\0/Users/runner/work/GodotTSX/GodotTSX/.tools/godot-cpp/src/core/class_db.cpp\0",
        "utf8",
      ),
    },
    path.join(dirtyMacMultiDir, "godottsx-runtime-all-platforms.tar.gz"),
  );
  writeSha256Sums(dirtyMacMultiDir, all5);
  assert.throws(() => verifyReleaseDistributionDir(dirtyMacMultiDir), /绝对源码路径/);
}

function testBuildPrefixMapHelpersAndContracts() {
  // 1. build-web-minigame-engine-template.cjs helpers
  const sampleRoot = process.platform === "win32" ? "E:\\sample-root\\proj" : "/sample-root/proj";
  const flags = buildClangFilePrefixMapFlags(sampleRoot, [[process.platform === "win32" ? "D:\\ext\\godot-cpp" : "/ext/godot-cpp", "godot-cpp"]]);
  assert.ok(flags.some((f) => f === "-ffile-prefix-map=E:/sample-root/proj=." || f === "-ffile-prefix-map=/sample-root/proj=."));
  assert.ok(flags.some((f) => f.endsWith("=godot-cpp")));

  const envWithExisting = appendEmccPrefixMapEnv({ EMCC_CFLAGS: "-DFOO=1" }, sampleRoot);
  assert.ok(envWithExisting.EMCC_CFLAGS.startsWith("-DFOO=1 "), "不得覆盖外部自定义 EMCC_CFLAGS");
  if (process.platform === "win32") {
    assert.ok(envWithExisting.EMCC_CFLAGS.includes("'-ffile-prefix-map=E:\\sample-root\\proj=.'"), "Windows 反斜杠必须用单引号保护避免 shlex.split 吞转义");
  }

  // 2. build-hotupdate-wasm-vm.cjs helper
  const huFlags = buildClangPrefixMapArgs(repoRoot);
  assert.ok(huFlags.length >= 1 && huFlags.every((f) => f.startsWith("-ffile-prefix-map=") && f.endsWith("=.")));

  // 3. SConstruct / web_sconstruct.py / SCsub 关键防回归契约
  const sconstructTxt = fs.readFileSync(path.join(repoRoot, "native", "godottsx_runtime", "SConstruct"), "utf8");
  assert.ok(
    sconstructTxt.includes('SUPPORTED_PREFIX_MAP_PLATFORMS = ("windows", "web", "linux", "macos", "android", "ios")'),
    "SConstruct 路径映射必须覆盖全部六个平台（windows/web/linux/macos/android/ios）",
  );
  assert.ok(sconstructTxt.includes("is_windows_msvc_cl_toolchain"), "Windows 必须按实际工具链区分 MSVC cl 与 MinGW / clang-cl");
  assert.ok(sconstructTxt.includes('parse_scons_bool_argument("use_mingw"'), "必须检查 use_mingw");
  assert.ok(sconstructTxt.includes('parse_scons_bool_argument("use_llvm"'), "必须检查 use_llvm (clang-cl)");
  assert.ok(sconstructTxt.includes("scons_msvc.exists(env)"), "必须与 godot-cpp/tools/windows.py 一致核验 msvc.exists");
  assert.ok(sconstructTxt.includes("has_user_prefix_map_flags"), "必须尊重外部自定义路径映射");
  assert.ok(sconstructTxt.includes("replace_managed_pathmap=True"), "AOT 克隆环境必须合并替换受管 /pathmap 避免重复覆盖");

  const webSconstructTxt = fs.readFileSync(path.join(repoRoot, "native", "godottsx_runtime", "web", "web_sconstruct.py"), "utf8");
  assert.ok(webSconstructTxt.includes("configure_web_source_path_prefix_map(godot_cpp_env"), "web_sconstruct.py 必须在 Export(godot_cpp_env) 前配置前缀映射");
  assert.ok(webSconstructTxt.includes("has_user_prefix_map_flags"), "web_sconstruct.py 必须尊重外部自定义前缀映射");

  const scsubTxt = fs.readFileSync(path.join(repoRoot, "tools", "godot-web-minigame-template", "custom_modules", "godottsx_web_static", "SCsub"), "utf8");
  assert.ok(scsubTxt.includes("-ffile-prefix-map="), "SCsub 必须为 register_types.cpp 配置前缀映射");
}

function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-rc2-binpath-reg-"));
  try {
    testDirectBufferScanning();
    testNestedZipAndBrotliControls(tmpRoot);
    testReleaseDirIntegration(tmpRoot);
    testBuildPrefixMapHelpersAndContracts();
    console.log("Release binary path sanitization regression passed.");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
