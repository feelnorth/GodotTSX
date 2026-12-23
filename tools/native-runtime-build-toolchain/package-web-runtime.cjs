#!/usr/bin/env node
"use strict";

// 正式 Web 运行时归档（godottsx-runtime-web-wasm.tar.gz）打包与校验工具：
// 1) 将 Web 侧模块（godottsx_runtime.wasm）、同次来源文件（.provenance.json）与已验收的默认 full 静态单 Wasm 模板
//    （godot-js-bridge-demo/export_templates/web_nothreads_release.zip）按严格白名单打入 Web 单平台归档；
// 2) 使用 build-web-minigame-engine-template.cjs 的 validateStaticTemplateZip 对实际输入与归档解压出的实物做全量契约校验，
//    严禁缺失、空文件、损坏 ZIP、缺同址导出或诊断构建进入发行链，且不写死具体 SHA-256 常量；
// 3) 同步提供对单平台归档、all-platforms 合并包以及整个 release-files 目录（含 addon/toolchain 去重与 SHA256SUMS.txt）的本地校验入口，
//    供 .github/workflows/release-binaries.yml 与离线模拟验收共用同一逻辑。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  readZipEntries,
  validateStaticTemplateZip,
} = require("../godot-web-minigame-template/build-web-minigame-engine-template.cjs");
const {
  assertCleanBinaryPathResults,
  inspectBinaryMemberBytes,
  isInspectableMemberName,
  verifyTarGzArchiveBinaryPaths,
  verifyZipArchiveBinaryPaths,
} = require("./check-release-binary-paths.cjs");

const repoRoot = path.resolve(__dirname, "..", "..");

const WINDOWS_RELEASE_ARCHIVE_NAME = "godottsx-runtime-windows-x86_64.tar.gz";
const WINDOWS_FOUR_VARIANT_EXPECTED_DLL_COPIES = Object.freeze([
  [
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
  ],
  [
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll",
  ],
  [
    ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll",
  ],
  [
    ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll",
  ],
]);
const WINDOWS_FOUR_VARIANT_DISTINCT_DLLS = Object.freeze([
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
  ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll",
  ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll",
  ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll",
]);

const WEB_SIDE_REL = "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm";
const WEB_PROVENANCE_REL = "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm.provenance.json";
const WEB_TEMPLATE_REL = "godot-js-bridge-demo/export_templates/web_nothreads_release.zip";

const EXPECTED_WEB_ARCHIVE_ENTRIES = Object.freeze([
  WEB_SIDE_REL,
  WEB_PROVENANCE_REL,
  WEB_TEMPLATE_REL,
]);

const HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL = "tools/godottsx-hotupdate/bin/qjs_compiler.wasm";
const HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL = "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br";
const HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL = "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm";
const HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY = `libs/godottsx/${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL}`;
const HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY = `libs/godottsx/${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL}`;
const HOTUPDATE_TOOLCHAIN_MANIFEST_ENTRY = "libs/godottsx/prebuilt/toolchain-manifest.json";

const REQUIRED_HOTUPDATE_COMPILER_EXPORTS = Object.freeze([
  "jb_qjs_compile_commonjs_bytecode",
  "jb_hu_init",
  "jb_hu_alloc",
  "jb_hu_free",
  "jb_hu_get_last_error",
]);

const REQUIRED_HOTUPDATE_VM_EXPORTS = Object.freeze([
  "jb_hu_init",
  "jb_hu_dispose",
  "jb_hu_alloc",
  "jb_hu_free",
  "jb_hu_set_master_key",
  "jb_hu_load_vendor_jse",
  "jb_hu_load_jse",
  "jb_hu_instantiate_gdclass",
  "jb_hu_call_instance_json",
]);

function parseTarOctal(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  if (slice.length > 0 && (slice[0] & 0x80) !== 0) {
    let val = 0n;
    for (let i = 1; i < slice.length; i += 1) {
      val = (val << 8n) | BigInt(slice[i]);
    }
    return Number(val);
  }
  const str = slice.toString("ascii").replace(/\0.*$/, "").trim();
  return str ? parseInt(str, 8) : 0;
}

function readTarString(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return (zero >= 0 ? slice.subarray(0, zero) : slice).toString("utf8");
}

function parsePaxRecords(buf) {
  const map = {};
  let offset = 0;
  while (offset < buf.length) {
    const spaceIdx = buf.indexOf(0x20, offset);
    if (spaceIdx <= offset) break;
    const recLen = parseInt(buf.subarray(offset, spaceIdx).toString("ascii"), 10);
    if (!Number.isFinite(recLen) || recLen <= 0 || offset + recLen > buf.length) break;
    const record = buf.subarray(spaceIdx + 1, offset + recLen - 1).toString("utf8");
    const eqIdx = record.indexOf("=");
    if (eqIdx > 0) {
      map[record.slice(0, eqIdx)] = record.slice(eqIdx + 1);
    }
    offset += recLen;
  }
  return map;
}

function inspectTarGzRawMembers(archivePath, captureNamesSet) {
  if (!fs.existsSync(archivePath) || fs.statSync(archivePath).size === 0) {
    throw new Error(`归档文件不存在或为空：${archivePath}`);
  }
  let tarBuf;
  try {
    tarBuf = zlib.gunzipSync(fs.readFileSync(archivePath));
  } catch (error) {
    throw new Error(`解压 tar.gz 失败（${path.basename(archivePath)}）：${error.message}`);
  }
  const members = [];
  let offset = 0;
  let pendingPax = null;
  let pendingLongName = "";

  while (offset + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (hdr[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const typeFlag = String.fromCharCode(hdr[156] || 0x30);
    const size = parseTarOctal(hdr, 124, 12);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tarBuf.length) {
      throw new Error(`tar 归档截断或条目长度越界（${path.basename(archivePath)}）`);
    }
    const nextOffset = dataStart + Math.ceil(size / 512) * 512;

    if (typeFlag === "x") {
      pendingPax = parsePaxRecords(tarBuf.subarray(dataStart, dataEnd));
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "g") {
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "L") {
      pendingLongName = tarBuf.subarray(dataStart, dataEnd).toString("utf8").replace(/\0+$/, "");
      offset = nextOffset;
      continue;
    }

    let rawName = pendingLongName;
    if (!rawName && pendingPax && pendingPax.path) {
      rawName = pendingPax.path;
    }
    if (!rawName) {
      const namePart = readTarString(hdr, 0, 100);
      const prefixPart = readTarString(hdr, 345, 155);
      rawName = prefixPart ? `${prefixPart}/${namePart}` : namePart;
    }
    const effectiveSize = pendingPax && pendingPax.size !== undefined ? Number(pendingPax.size) : size;
    pendingPax = null;
    pendingLongName = "";

    const normalized = normalizeArchiveEntryName(rawName);
    if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
      throw new Error(`归档 ${path.basename(archivePath)} 包含非法越界路径：${normalized}`);
    }
    const isRegularFile = typeFlag === "0" || typeFlag === "\0";
    const isDirectory = typeFlag === "5" || normalized.endsWith("/");
    if (!isDirectory && normalized && normalized !== ".") {
      const shouldCapture = isRegularFile && captureNamesSet && captureNamesSet.has(normalized);
      members.push({
        name: normalized,
        typeFlag,
        isRegularFile,
        size: effectiveSize,
        data: shouldCapture ? Buffer.from(tarBuf.subarray(dataStart, dataEnd)) : null,
      });
    }
    offset = nextOffset;
  }
  return members;
}

function verifyToolchainHotUpdateWasmPolicy(toolchainTarPath, options = {}) {
  const absArchive = path.resolve(toolchainTarPath);
  const sourceRoot = path.resolve(options.repoRoot || repoRoot);
  const requireHotUpdateAssets = options.requireHotUpdateAssets === true;
  const captureNames = new Set([
    HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
    HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
    HOTUPDATE_TOOLCHAIN_MANIFEST_ENTRY,
  ]);
  const members = inspectTarGzRawMembers(absArchive, captureNames);

  const templateLeaks = [];
  const forbiddenWasmEntries = [];
  const compilerMembers = [];
  const vmBrMembers = [];
  const manifestMembers = [];
  let hasHotUpdateToolFiles = false;

  for (const member of members) {
    const name = member.name;
    if (/web_nothreads_release|export_templates\//i.test(name)) {
      templateLeaks.push(name);
      continue;
    }
    if (name === HOTUPDATE_TOOLCHAIN_MANIFEST_ENTRY) {
      manifestMembers.push(member);
    }
    if (name.startsWith("libs/godottsx/tools/godottsx-hotupdate/")) {
      hasHotUpdateToolFiles = true;
    }
    if (name === HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY) {
      compilerMembers.push(member);
      continue;
    }
    if (name === HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY) {
      vmBrMembers.push(member);
      continue;
    }
    if (/\.wasm(?:\.(?:br|gz))?$/i.test(name)) {
      forbiddenWasmEntries.push(name);
    }
  }

  if (templateLeaks.length > 0) {
    throw new Error(`godottsx-toolchain.tar.gz 不得携带重复静态模板或导出模板目录：${templateLeaks.join(", ")}`);
  }
  if (forbiddenWasmEntries.length > 0) {
    throw new Error(
      `godottsx-toolchain.tar.gz 仅允许受控热更新编译器与压缩 VM 两个精确路径，禁止其他 WASM 条目：${forbiddenWasmEntries.join(", ")}`,
    );
  }
  if (compilerMembers.length > 1) {
    throw new Error(
      `godottsx-toolchain.tar.gz 包含重复的热更新编译器路径（共 ${compilerMembers.length} 项）：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`,
    );
  }
  if (vmBrMembers.length > 1) {
    throw new Error(
      `godottsx-toolchain.tar.gz 包含重复的热更新压缩运行 VM 路径（共 ${vmBrMembers.length} 项）：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
    );
  }

  let manifestDeclaresHotUpdate = false;
  if (manifestMembers.length === 1 && manifestMembers[0].isRegularFile && manifestMembers[0].data) {
    try {
      const parsedManifest = JSON.parse(manifestMembers[0].data.toString("utf8"));
      if (parsedManifest && typeof parsedManifest === "object" && parsedManifest.hotUpdateTools) {
        manifestDeclaresHotUpdate = true;
      }
    } catch {
      // 清单损坏将由下游校验拦截，此处不吞异常地误判为合法旧包
    }
  }

  const hasHotUpdateSignal =
    compilerMembers.length > 0 ||
    vmBrMembers.length > 0 ||
    hasHotUpdateToolFiles ||
    manifestDeclaresHotUpdate;

  if (!hasHotUpdateSignal && !requireHotUpdateAssets) {
    return {
      ok: true,
      mode: "legacy-no-hotupdate",
      hasHotUpdateAssets: false,
      entryCount: members.length,
      entries: members.map((m) => m.name),
    };
  }

  if (compilerMembers.length !== 1) {
    throw new Error(
      `godottsx-toolchain.tar.gz 缺少热更新编译器：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`,
    );
  }
  if (vmBrMembers.length !== 1) {
    throw new Error(
      `godottsx-toolchain.tar.gz 缺少热更新压缩运行 VM：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
    );
  }

  const compilerMember = compilerMembers[0];
  const vmBrMember = vmBrMembers[0];
  if (!compilerMember.isRegularFile || !compilerMember.data || compilerMember.data.length === 0) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新编译器必须为非空普通文件：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`);
  }
  if (!vmBrMember.isRegularFile || !vmBrMember.data || vmBrMember.data.length === 0) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新压缩运行 VM 必须为非空普通文件：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`);
  }

  const compilerBytes = compilerMember.data;
  if (
    compilerBytes.length < 8 ||
    compilerBytes[0] !== 0x00 ||
    compilerBytes[1] !== 0x61 ||
    compilerBytes[2] !== 0x73 ||
    compilerBytes[3] !== 0x6d
  ) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新编译器不是合法 WASM 文件：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`);
  }
  let compilerMod;
  try {
    compilerMod = new WebAssembly.Module(compilerBytes);
  } catch (error) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新编译器 WebAssembly.Module 校验失败：${error.message}`);
  }
  const compilerExports = new Map(WebAssembly.Module.exports(compilerMod).map((e) => [e.name, e.kind]));
  if (compilerExports.get("memory") !== "memory") {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新编译器缺少 memory 导出：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`);
  }
  for (const fnName of REQUIRED_HOTUPDATE_COMPILER_EXPORTS) {
    if (compilerExports.get(fnName) !== "function") {
      throw new Error(
        `godottsx-toolchain.tar.gz 中的热更新编译器缺少必需导出接口 ${fnName}：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`,
      );
    }
  }

  const vmBrBytes = vmBrMember.data;
  let vmDecompressed;
  try {
    vmDecompressed = zlib.brotliDecompressSync(vmBrBytes);
  } catch (error) {
    throw new Error(
      `godottsx-toolchain.tar.gz 中的热更新压缩运行 VM Brotli 解压失败（${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}）：${error.message}`,
    );
  }
  if (
    !Buffer.isBuffer(vmDecompressed) ||
    vmDecompressed.length < 8 ||
    vmDecompressed[0] !== 0x00 ||
    vmDecompressed[1] !== 0x61 ||
    vmDecompressed[2] !== 0x73 ||
    vmDecompressed[3] !== 0x6d
  ) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新压缩运行 VM 解压后不是合法 WASM 文件：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`);
  }
  let vmMod;
  try {
    vmMod = new WebAssembly.Module(vmDecompressed);
  } catch (error) {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新运行 VM WebAssembly.Module 校验失败：${error.message}`);
  }
  const vmExports = new Map(WebAssembly.Module.exports(vmMod).map((e) => [e.name, e.kind]));
  if (vmExports.get("memory") !== "memory") {
    throw new Error(`godottsx-toolchain.tar.gz 中的热更新运行 VM 缺少 memory 导出：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`);
  }
  for (const fnName of REQUIRED_HOTUPDATE_VM_EXPORTS) {
    if (vmExports.get(fnName) !== "function") {
      throw new Error(
        `godottsx-toolchain.tar.gz 中的热更新运行 VM 缺少必需导出接口 ${fnName}：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
      );
    }
  }
  if (vmExports.has("jb_qjs_compile_commonjs_bytecode")) {
    throw new Error(
      `godottsx-toolchain.tar.gz 中的热更新运行 VM 不得为换名编译器（检测到 jb_qjs_compile_commonjs_bytecode）：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
    );
  }

  // 与仓库受控同批源件逐字节核验（不写死摘要常量）
  const expectedCompilerPath = path.join(sourceRoot, HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL);
  const expectedVmBrPath = path.join(sourceRoot, HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL);
  const expectedVmRawPath = path.join(sourceRoot, HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL);
  if (!fs.existsSync(expectedCompilerPath) || !fs.existsSync(expectedVmBrPath) || !fs.existsSync(expectedVmRawPath)) {
    throw new Error(
      `无法与仓库受控热更新预编译源件比对：缺少 ${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL}、${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL} 或 ${HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL}。`,
    );
  }
  if (!compilerBytes.equals(fs.readFileSync(expectedCompilerPath))) {
    throw new Error(
      `godottsx-toolchain.tar.gz 中的热更新编译器与仓库受控源件字节不一致：${HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY}`,
    );
  }
  if (!vmBrBytes.equals(fs.readFileSync(expectedVmBrPath))) {
    throw new Error(
      `godottsx-toolchain.tar.gz 中的热更新压缩运行 VM 与仓库受控源件字节不一致：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
    );
  }
  if (!vmDecompressed.equals(fs.readFileSync(expectedVmRawPath))) {
    throw new Error(
      `godottsx-toolchain.tar.gz 中的热更新运行 VM 解压内容与受控原始 VM 字节不一致：${HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY}`,
    );
  }

  const hotUpdatePathAudit = assertCleanBinaryPathResults(
    [
      ...inspectBinaryMemberBytes(HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY, compilerBytes),
      ...inspectBinaryMemberBytes(HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY, vmBrBytes),
    ],
    "godottsx-toolchain.tar.gz 热更新 WASM",
  );

  return {
    ok: true,
    mode: "hotupdate-verified",
    hasHotUpdateAssets: true,
    entryCount: members.length,
    entries: members.map((m) => m.name),
    binaryPathAudit: hotUpdatePathAudit,
    compiler: {
      entry: HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
      bytes: compilerBytes.length,
      sha256: crypto.createHash("sha256").update(compilerBytes).digest("hex"),
    },
    vmBrotli: {
      entry: HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
      bytes: vmBrBytes.length,
      sha256: crypto.createHash("sha256").update(vmBrBytes).digest("hex"),
      decompressedBytes: vmDecompressed.length,
      decompressedSha256: crypto.createHash("sha256").update(vmDecompressed).digest("hex"),
    },
  };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m) {
      map.set(m[2].trim(), m[1].toLowerCase());
    }
  }
  return map;
}

function normalizeArchiveEntryName(rawName) {
  return String(rawName || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
}

function listTarGzEntries(archivePath) {
  if (!fs.existsSync(archivePath) || fs.statSync(archivePath).size === 0) {
    throw new Error(`归档文件不存在或为空：${archivePath}`);
  }
  const res = childProcess.spawnSync("tar", ["-tzf", archivePath], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) {
    throw new Error(`读取 tar.gz 条目失败（${path.basename(archivePath)}）：${res.stderr || res.error?.message || "unknown"}`);
  }
  const rawEntries = (res.stdout || "")
    .split(/\r?\n/)
    .map(normalizeArchiveEntryName)
    .filter((line) => line && line !== "." && !line.endsWith("/"));
  for (const entry of rawEntries) {
    if (entry.startsWith("/") || entry.split("/").includes("..")) {
      throw new Error(`归档 ${path.basename(archivePath)} 包含非法越界路径：${entry}`);
    }
  }
  return rawEntries;
}

function extractTarGzToDir(archivePath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", archivePath, "-C", destDir], {
    cwd: destDir,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) {
    throw new Error(`解压 tar.gz 失败（${path.basename(archivePath)}）：${res.stderr || res.error?.message || "unknown"}`);
  }
}

function validateSideModuleWasm(sidePath, label = "Web 侧模块") {
  if (!sidePath || !fs.existsSync(sidePath)) {
    throw new Error(`缺少 ${label}：${sidePath}`);
  }
  const bytes = fs.readFileSync(sidePath);
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error(`${label} 不是合法的 WebAssembly 文件（魔数不匹配或为空）：${sidePath}`);
  }
  let wasmModule;
  try {
    wasmModule = new WebAssembly.Module(bytes);
  } catch (err) {
    throw new Error(`${label} 无法通过 WebAssembly.Module 校验：${err.message}`);
  }
  return {
    bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    dylinkSections: WebAssembly.Module.customSections(wasmModule, "dylink.0").length,
    exportCount: WebAssembly.Module.exports(wasmModule).length,
  };
}

function validateProvenanceJson(provPath, label = "Web 侧模块来源清单") {
  if (!provPath || !fs.existsSync(provPath)) {
    throw new Error(`缺少 ${label}：${provPath}`);
  }
  const raw = fs.readFileSync(provPath, "utf8");
  if (!raw.trim()) {
    throw new Error(`${label} 为空：${provPath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${label} 不是合法 JSON：${err.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} 必须是 JSON 对象：${provPath}`);
  }
  return {
    bytes: Buffer.byteLength(raw, "utf8"),
    sha256: sha256File(provPath),
  };
}

function verifyWebRuntimeArchive(archivePath, options = {}) {
  const absArchive = path.resolve(archivePath);
  const label = options.label || `Web 单平台归档（${path.basename(absArchive)}）`;
  const entries = listTarGzEntries(absArchive);
  const sortedEntries = [...entries].sort();
  const expectedSorted = [...EXPECTED_WEB_ARCHIVE_ENTRIES].sort();

  const templateEntries = entries.filter((name) => path.posix.basename(name).toLowerCase() === "web_nothreads_release.zip");
  if (templateEntries.length !== 1 || templateEntries[0] !== WEB_TEMPLATE_REL) {
    throw new Error(
      `${label} 必须有且仅有 1 份默认静态模板（${WEB_TEMPLATE_REL}），实际匹配：${templateEntries.join(", ") || "<缺失>"}`,
    );
  }
  if (
    sortedEntries.length !== expectedSorted.length ||
    sortedEntries.some((entry, idx) => entry !== expectedSorted[idx])
  ) {
    throw new Error(
      `${label} 条目清单不符合精确分发白名单。\n期望：${expectedSorted.join(", ")}\n实际：${sortedEntries.join(", ")}`,
    );
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-web-archive-verify-"));
  try {
    extractTarGzToDir(absArchive, stageDir);
    const extractedSide = path.join(stageDir, WEB_SIDE_REL);
    const extractedProv = path.join(stageDir, WEB_PROVENANCE_REL);
    const extractedTpl = path.join(stageDir, WEB_TEMPLATE_REL);

    const sideInfo = validateSideModuleWasm(extractedSide, `${label} 内侧模块`);
    const provInfo = validateProvenanceJson(extractedProv, `${label} 内来源清单`);
    const templateValidation = validateStaticTemplateZip(extractedTpl, {
      profile: "full",
      requireColocated: true,
      forbidDiagnostics: true,
      label: `${label} 内静态模板`,
    });
    const binaryPathAudit = assertCleanBinaryPathResults(
      [
        ...inspectBinaryMemberBytes(WEB_SIDE_REL, fs.readFileSync(extractedSide)),
        ...inspectBinaryMemberBytes(WEB_TEMPLATE_REL, fs.readFileSync(extractedTpl)),
      ],
      label,
    );

    return {
      ok: true,
      archiveName: path.basename(absArchive),
      archiveBytes: fs.statSync(absArchive).size,
      archiveSha256: sha256File(absArchive),
      entries: sortedEntries,
      binaryPathAudit,
      sideModule: {
        entry: WEB_SIDE_REL,
        ...sideInfo,
      },
      provenance: {
        entry: WEB_PROVENANCE_REL,
        ...provInfo,
      },
      staticTemplate: {
        entry: WEB_TEMPLATE_REL,
        ...templateValidation,
      },
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function verifyWindowsRuntimeArchive(archivePath, options = {}) {
  const absArchive = path.resolve(archivePath);
  const label = options.label || `Windows 单平台归档（${path.basename(absArchive)}）`;
  const allEntries = listTarGzEntries(absArchive);
  const captureNames = new Set(allEntries);
  const rawMembers = inspectTarGzRawMembers(absArchive, captureNames);
  const memberByName = new Map();
  for (const m of rawMembers) {
    if (!m.isRegularFile) continue;
    if (memberByName.has(m.name)) {
      throw new Error(`${label} 包含重复文件路径：${m.name}`);
    }
    memberByName.set(m.name, m.data);
  }

  const expectedDllPaths = [
    ...WINDOWS_FOUR_VARIANT_DISTINCT_DLLS,
    ...WINDOWS_FOUR_VARIANT_EXPECTED_DLL_COPIES.map(([, copyPath]) => copyPath),
  ].sort();
  const expectedAllEntries = [
    ...expectedDllPaths,
    ...expectedDllPaths.map((p) => `${p}.provenance.json`),
  ].sort();

  const missingEntries = expectedAllEntries.filter((n) => !memberByName.has(n));
  if (missingEntries.length > 0) {
    throw new Error(`${label} 缺少正式四变体 Windows 运行库或来源记录：${missingEntries.join(", ")}`);
  }
  const actualEntriesSorted = [...memberByName.keys()].sort();
  const extraEntries = actualEntriesSorted.filter((n) => !expectedAllEntries.includes(n));
  if (extraEntries.length > 0) {
    throw new Error(`${label} 包含预期四变体白名单之外的多余文件：${extraEntries.join(", ")}`);
  }

  const shaByName = {};
  const scanCache = options.scanCache || new Map();
  const pathScanResults = [];
  for (const [name, data] of memberByName.entries()) {
    if (!data || data.length === 0) {
      throw new Error(`${label} 包含空文件：${name}`);
    }
    shaByName[name] = crypto.createHash("sha256").update(data).digest("hex");
    if (name.toLowerCase().endsWith(".dll")) {
      pathScanResults.push(...inspectBinaryMemberBytes(name, data, { scanCache }));
    }
  }
  const binaryPathAudit = assertCleanBinaryPathResults(pathScanResults, label);

  // 严格校验全部 8 份 DLL 伴随 .provenance.json 均存在、合法、含非空 64 位有效 artifactSha256 且与同目录 DLL 匹配
  const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
  const provenanceChecked = [];
  for (const dllName of expectedDllPaths) {
    const provName = `${dllName}.provenance.json`;
    const provBuf = memberByName.get(provName);
    if (!provBuf || provBuf.length === 0) {
      throw new Error(`${label} 缺少或为空的来源清单：${provName}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(provBuf.toString("utf8"));
    } catch (err) {
      throw new Error(`${label} 来源清单 JSON 解析失败（${provName}）：${err.message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${label} 来源清单不是合法 JSON 对象：${provName}`);
    }
    const provSha = typeof parsed.artifactSha256 === "string" ? parsed.artifactSha256.trim().toLowerCase() : "";
    if (!SHA256_HEX_RE.test(provSha)) {
      throw new Error(`${label} 来源清单缺少有效的 64 位 artifactSha256（${provName}）：${JSON.stringify(parsed.artifactSha256)}`);
    }
    if (provSha !== shaByName[dllName]) {
      throw new Error(
        `${label} 来源清单摘要与 DLL 不一致（${dllName}）：provenance=${provSha}，实际=${shaByName[dllName]}`,
      );
    }
    provenanceChecked.push(provName);
  }

  // 校验四组副本的 DLL 与来源记录均与源件逐字节一致，且 4 份主变体彼此互异
  for (const [srcName, copyName] of WINDOWS_FOUR_VARIANT_EXPECTED_DLL_COPIES) {
    if (shaByName[srcName] !== shaByName[copyName]) {
      throw new Error(`${label} 四变体 DLL 副本与源件字节不一致：${copyName} != ${srcName}`);
    }
    const srcProv = `${srcName}.provenance.json`;
    const copyProv = `${copyName}.provenance.json`;
    if (shaByName[srcProv] !== shaByName[copyProv]) {
      throw new Error(`${label} 四变体来源记录副本与源件字节不一致：${copyProv} != ${srcProv}`);
    }
  }
  const fourShas = WINDOWS_FOUR_VARIANT_DISTINCT_DLLS.map((n) => shaByName[n]);
  if (new Set(fourShas).size !== 4) {
    throw new Error(`${label} 四变体 Windows DLL 必须彼此可区分（当前唯一数 ${new Set(fourShas).size}）。`);
  }

  return {
    ok: true,
    present: true,
    archiveName: path.basename(absArchive),
    archiveBytes: fs.statSync(absArchive).size,
    archiveSha256: sha256File(absArchive),
    entryCount: memberByName.size,
    dllCount: expectedDllPaths.length,
    distinctVariantCount: 4,
    fourVariantComplete: true,
    provenanceCheckedCount: provenanceChecked.length,
    memberSha256ByName: shaByName,
    binaryPathAudit,
  };
}

function verifyMergedAllPlatformsArchive(archivePath, options = {}) {
  const absArchive = path.resolve(archivePath);
  const label = options.label || `全平台合并归档（${path.basename(absArchive)}）`;
  const entries = listTarGzEntries(absArchive);

  const webZipMatches = entries.filter((name) => path.posix.basename(name).toLowerCase() === "web_nothreads_release.zip");
  const allExportTemplateZips = entries.filter((name) => /(?:^|\/)export_templates\/.*\.zip$/i.test(name));
  if (webZipMatches.length !== 1 || webZipMatches[0] !== WEB_TEMPLATE_REL) {
    throw new Error(
      `${label} 必须有且仅有 1 份默认静态模板（${WEB_TEMPLATE_REL}），实际匹配：${webZipMatches.join(", ") || "<缺失>"}`,
    );
  }
  if (allExportTemplateZips.length !== 1 || allExportTemplateZips[0] !== WEB_TEMPLATE_REL) {
    throw new Error(
      `${label} 的 export_templates 目录只应包含唯一的默认静态模板，实际：${allExportTemplateZips.join(", ")}`,
    );
  }
  for (const required of EXPECTED_WEB_ARCHIVE_ENTRIES) {
    const count = entries.filter((e) => e === required).length;
    if (count !== 1) {
      throw new Error(`${label} 中 ${required} 应恰好出现 1 次，实际出现 ${count} 次。`);
    }
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-merged-verify-"));
  try {
    extractTarGzToDir(absArchive, stageDir);
    const extractedSide = path.join(stageDir, WEB_SIDE_REL);
    const extractedProv = path.join(stageDir, WEB_PROVENANCE_REL);
    const extractedTpl = path.join(stageDir, WEB_TEMPLATE_REL);

    const sideInfo = validateSideModuleWasm(extractedSide, `${label} 内 Web 侧模块`);
    const provInfo = validateProvenanceJson(extractedProv, `${label} 内 Web 来源清单`);
    const templateValidation = validateStaticTemplateZip(extractedTpl, {
      profile: "full",
      requireColocated: true,
      forbidDiagnostics: true,
      label: `${label} 内静态模板`,
    });

    if (options.expectedTemplateSha256 && templateValidation.templateSha256 !== options.expectedTemplateSha256) {
      throw new Error(
        `${label} 内静态模板 SHA-256 与 Web 单平台归档不一致：期望 ${options.expectedTemplateSha256}，实际 ${templateValidation.templateSha256}`,
      );
    }
    if (options.expectedSideSha256 && sideInfo.sha256 !== options.expectedSideSha256) {
      throw new Error(
        `${label} 内 Web 侧模块 SHA-256 与 Web 单平台归档不一致：期望 ${options.expectedSideSha256}，实际 ${sideInfo.sha256}`,
      );
    }

    const scanCache = options.scanCache || new Map();
    const mergedPathResults = [];
    for (const entry of entries) {
      if (!isInspectableMemberName(entry)) continue;
      const extractedFile = path.join(stageDir, entry);
      if (fs.existsSync(extractedFile) && fs.statSync(extractedFile).isFile()) {
        mergedPathResults.push(...inspectBinaryMemberBytes(entry, fs.readFileSync(extractedFile), { scanCache }));
      }
    }
    const binaryPathAudit = assertCleanBinaryPathResults(mergedPathResults, label);

    let matchedWindowsMembersCount = 0;
    if (options.expectedWindowsMemberSha256ByName && typeof options.expectedWindowsMemberSha256ByName === "object") {
      const expectedWinKeys = new Set(Object.keys(options.expectedWindowsMemberSha256ByName));
      const actualWinEntries = entries.filter((e) => /(?:^|\/)windows\//i.test(e));
      const extraWinEntries = actualWinEntries.filter((e) => !expectedWinKeys.has(e));
      if (extraWinEntries.length > 0) {
        throw new Error(`${label} 包含单独 Windows 归档中不存在的多余 Windows 成员：${extraWinEntries.join(", ")}`);
      }
      for (const [winEntry, expectedSha] of Object.entries(options.expectedWindowsMemberSha256ByName)) {
        const extractedWin = path.join(stageDir, winEntry);
        if (!fs.existsSync(extractedWin) || !fs.statSync(extractedWin).isFile()) {
          throw new Error(`${label} 缺少 Windows 单平台归档成员：${winEntry}`);
        }
        const actualSha = sha256File(extractedWin);
        if (actualSha !== expectedSha) {
          throw new Error(
            `${label} 中 Windows 成员 ${winEntry} 与单独 Windows 归档字节不一致：期望 ${expectedSha}，实际 ${actualSha}`,
          );
        }
        matchedWindowsMembersCount += 1;
      }
    }

    return {
      ok: true,
      archiveName: path.basename(absArchive),
      archiveBytes: fs.statSync(absArchive).size,
      archiveSha256: sha256File(absArchive),
      entryCount: entries.length,
      webTemplateEntries: webZipMatches,
      binaryPathAudit,
      ...(matchedWindowsMembersCount > 0 ? { matchedWindowsMembersCount } : {}),
      sideModule: {
        entry: WEB_SIDE_REL,
        ...sideInfo,
      },
      provenance: {
        entry: WEB_PROVENANCE_REL,
        ...provInfo,
      },
      staticTemplate: {
        entry: WEB_TEMPLATE_REL,
        ...templateValidation,
      },
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function verifyReleaseDistributionDir(releaseDir) {
  const absDir = path.resolve(releaseDir);
  const webArchivePath = path.join(absDir, "godottsx-runtime-web-wasm.tar.gz");
  const windowsArchivePath = path.join(absDir, WINDOWS_RELEASE_ARCHIVE_NAME);
  const allArchivePath = path.join(absDir, "godottsx-runtime-all-platforms.tar.gz");
  const addonZipPath = path.join(absDir, "godottsx-addon.zip");
  const assetLibZipPath = path.join(absDir, "godottsx-assetlib.zip");
  const toolchainTarPath = path.join(absDir, "godottsx-toolchain.tar.gz");
  const sumsPath = path.join(absDir, "SHA256SUMS.txt");

  const scanCache = new Map();
  const webReport = verifyWebRuntimeArchive(webArchivePath, { scanCache });
  const hasWindowsArchive = fs.existsSync(windowsArchivePath);
  const windowsReport = hasWindowsArchive
    ? verifyWindowsRuntimeArchive(windowsArchivePath, { scanCache })
    : { ok: true, present: false };
  const mergedReport = verifyMergedAllPlatformsArchive(allArchivePath, {
    scanCache,
    expectedTemplateSha256: webReport.staticTemplate.templateSha256,
    expectedSideSha256: webReport.sideModule.sha256,
    ...(hasWindowsArchive ? { expectedWindowsMemberSha256ByName: windowsReport.memberSha256ByName } : {}),
  });

  if (!fs.existsSync(addonZipPath)) {
    throw new Error(`发行目录缺少轻量插件包：${addonZipPath}`);
  }
  const addonParsed = readZipEntries(addonZipPath);
  const addonTemplateLeaks = addonParsed.names.filter(
    (name) => /web_nothreads_release|export_templates\/|\.wasm$/i.test(name),
  );
  if (addonTemplateLeaks.length > 0) {
    throw new Error(`godottsx-addon.zip 不得携带重复静态模板或 Web 运行时：${addonTemplateLeaks.join(", ")}`);
  }
  const addonBinaryPathAudit = verifyZipArchiveBinaryPaths(addonZipPath, { label: "godottsx-addon.zip" });

  const hasAssetLibZip = fs.existsSync(assetLibZipPath);
  if (hasAssetLibZip) {
    const assetLibParsed = readZipEntries(assetLibZipPath);
    const assetLibLeaks = assetLibParsed.names.filter(
      (name) => /web_nothreads_release|export_templates\/|\.wasm$/i.test(name),
    );
    if (assetLibLeaks.length > 0) {
      throw new Error(`godottsx-assetlib.zip 不得携带重复静态模板或 Web 运行时：${assetLibLeaks.join(", ")}`);
    }
    const firstSlashes = new Set(assetLibParsed.names.map((name) => name.split("/")[0]));
    if (firstSlashes.size !== 1 || firstSlashes.has("addons")) {
      throw new Error(`godottsx-assetlib.zip 必须以单一外层包装目录包裹 addons/：${Array.from(firstSlashes).join(", ")}`);
    }
    const wrapperPrefix = `${Array.from(firstSlashes)[0]}/`;
    if (!assetLibParsed.names.includes(`${wrapperPrefix}addons/godottsx_editor/plugin.cfg`)) {
      throw new Error(`godottsx-assetlib.zip 缺少 ${wrapperPrefix}addons/godottsx_editor/plugin.cfg`);
    }
    verifyZipArchiveBinaryPaths(assetLibZipPath, { label: "godottsx-assetlib.zip" });
  }

  if (!fs.existsSync(toolchainTarPath)) {
    throw new Error(`发行目录缺少独立工具链包：${toolchainTarPath}`);
  }
  const toolchainPolicy = verifyToolchainHotUpdateWasmPolicy(toolchainTarPath, {
    requireHotUpdateAssets: false,
    repoRoot,
  });
  const toolchainEntries = toolchainPolicy.entries;
  const toolchainBuildChainLeaks = toolchainEntries.filter((name) =>
    /build-web-minigame-engine-template|build-hotupdate-wasm-vm|package-web-runtime|godot-4\.6\.2-src|emsdk|(^|\/)tests(\/|$)/i.test(name),
  );
  if (toolchainBuildChainLeaks.length > 0) {
    throw new Error(`godottsx-toolchain.tar.gz 不得混入构建链、引擎源码或测试：${toolchainBuildChainLeaks.join(", ")}`);
  }
  const toolchainBinaryPathAudit = verifyTarGzArchiveBinaryPaths(toolchainTarPath, { label: "godottsx-toolchain.tar.gz" });

  if (!fs.existsSync(sumsPath)) {
    throw new Error(`发行目录缺少 SHA256SUMS.txt：${sumsPath}`);
  }
  const sumsMap = parseSha256Sums(fs.readFileSync(sumsPath, "utf8"));
  const requiredCovered = [
    "godottsx-runtime-web-wasm.tar.gz",
    ...(hasWindowsArchive ? [WINDOWS_RELEASE_ARCHIVE_NAME] : []),
    "godottsx-runtime-all-platforms.tar.gz",
    "godottsx-addon.zip",
    ...(hasAssetLibZip ? ["godottsx-assetlib.zip"] : []),
    "godottsx-toolchain.tar.gz",
  ];
  const verifiedChecksums = {};
  for (const fileName of requiredCovered) {
    const filePath = path.join(absDir, fileName);
    const actualSha = sha256File(filePath);
    const listedSha = sumsMap.get(fileName);
    if (!listedSha) {
      throw new Error(`SHA256SUMS.txt 未覆盖发行归档：${fileName}`);
    }
    if (listedSha !== actualSha) {
      throw new Error(`SHA256SUMS.txt 摘要不匹配（${fileName}）：清单 ${listedSha}，实际 ${actualSha}`);
    }
    verifiedChecksums[fileName] = {
      bytes: fs.statSync(filePath).size,
      sha256: actualSha,
    };
  }

  return {
    ok: true,
    webArchive: webReport,
    windowsArchive: hasWindowsArchive
      ? {
          ok: windowsReport.ok,
          present: true,
          archiveName: windowsReport.archiveName,
          archiveBytes: windowsReport.archiveBytes,
          archiveSha256: windowsReport.archiveSha256,
          entryCount: windowsReport.entryCount,
          dllCount: windowsReport.dllCount,
          distinctVariantCount: windowsReport.distinctVariantCount,
          fourVariantComplete: windowsReport.fourVariantComplete,
          provenanceCheckedCount: windowsReport.provenanceCheckedCount,
          binaryPathAudit: windowsReport.binaryPathAudit,
        }
      : { ok: true, present: false },
    mergedArchive: mergedReport,
    addonZip: {
      archiveName: "godottsx-addon.zip",
      bytes: fs.statSync(addonZipPath).size,
      sha256: sha256File(addonZipPath),
      entryCount: addonParsed.names.length,
      hasDuplicateTemplate: false,
      binaryPathAudit: addonBinaryPathAudit,
    },
    toolchainTar: {
      archiveName: "godottsx-toolchain.tar.gz",
      bytes: fs.statSync(toolchainTarPath).size,
      sha256: sha256File(toolchainTarPath),
      entryCount: toolchainEntries.length,
      hasDuplicateTemplate: false,
      hotUpdateWasmMode: toolchainPolicy.mode,
      binaryPathAudit: toolchainBinaryPathAudit,
      ...(toolchainPolicy.hasHotUpdateAssets
        ? {
            hotUpdateWasmAssets: {
              compiler: toolchainPolicy.compiler,
              vmBrotli: toolchainPolicy.vmBrotli,
            },
          }
        : {}),
    },
    checksums: verifiedChecksums,
  };
}

function packageWebRuntimeArchive(options = {}) {
  const sidePath = path.resolve(options.sidePath || path.join(repoRoot, WEB_SIDE_REL));
  const provenancePath = path.resolve(options.provenancePath || `${sidePath}.provenance.json`);
  const templatePath = path.resolve(options.templatePath || path.join(repoRoot, WEB_TEMPLATE_REL));
  const outPath = path.resolve(options.outPath || path.join(repoRoot, "godottsx-runtime-web-wasm.tar.gz"));

  // 1. 打包前先校验输入实物（侧模块、来源文件与默认 full 静态单 Wasm 模板）
  const inputSide = validateSideModuleWasm(sidePath, "输入 Web 侧模块");
  const inputProv = validateProvenanceJson(provenancePath, "输入 Web 来源清单");
  const inputTemplate = validateStaticTemplateZip(templatePath, {
    profile: "full",
    requireColocated: true,
    forbidDiagnostics: true,
    label: "输入默认静态 Web 模板",
  });

  // 2. 仅按精确白名单暂存 3 项文件并打成 tar.gz
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-web-package-stage-"));
  const tmpOutPath = path.join(stageDir, ".tmp-godottsx-runtime-web-wasm.tar.gz");
  try {
    const stagePayload = path.join(stageDir, "payload");
    const copyTargets = [
      [sidePath, path.join(stagePayload, WEB_SIDE_REL)],
      [provenancePath, path.join(stagePayload, WEB_PROVENANCE_REL)],
      [templatePath, path.join(stagePayload, WEB_TEMPLATE_REL)],
    ];
    for (const [src, dst] of copyTargets) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    const tarRes = childProcess.spawnSync("tar", ["-czf", tmpOutPath, "-C", stagePayload, "."], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    if (tarRes.error || tarRes.status !== 0) {
      throw new Error(`打包 Web 运行时归档失败：${tarRes.stderr || tarRes.error?.message || "unknown"}`);
    }

    // 3. 落盘前先对生成的归档实物做解压回验，确认包内实物 100% 通过校验
    const verified = verifyWebRuntimeArchive(tmpOutPath, { label: "新生成 Web 单平台归档" });
    if (verified.sideModule.sha256 !== inputSide.sha256) {
      throw new Error("打包回验失败：归档内侧模块 SHA-256 与输入不一致。");
    }
    if (verified.provenance.sha256 !== inputProv.sha256) {
      throw new Error("打包回验失败：归档内来源清单 SHA-256 与输入不一致。");
    }
    if (verified.staticTemplate.templateSha256 !== inputTemplate.templateSha256) {
      throw new Error("打包回验失败：归档内静态模板 SHA-256 与输入不一致。");
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.copyFileSync(tmpOutPath, outPath);
    return {
      ...verified,
      archiveName: path.basename(outPath),
      outPath,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const opts = {
    mode: "package",
    sidePath: "",
    provenancePath: "",
    templatePath: "",
    outPath: "",
    verifyArchivePath: "",
    verifyMergedPath: "",
    verifyReleaseDir: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--side" && argv[i + 1]) {
      opts.sidePath = argv[++i];
    } else if (arg.startsWith("--side=")) {
      opts.sidePath = arg.slice("--side=".length);
    } else if (arg === "--provenance" && argv[i + 1]) {
      opts.provenancePath = argv[++i];
    } else if (arg.startsWith("--provenance=")) {
      opts.provenancePath = arg.slice("--provenance=".length);
    } else if (arg === "--template" && argv[i + 1]) {
      opts.templatePath = argv[++i];
    } else if (arg.startsWith("--template=")) {
      opts.templatePath = arg.slice("--template=".length);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.outPath = argv[++i];
    } else if (arg.startsWith("--out=")) {
      opts.outPath = arg.slice("--out=".length);
    } else if (arg === "--verify-archive" && argv[i + 1]) {
      opts.mode = "verify-archive";
      opts.verifyArchivePath = argv[++i];
    } else if (arg.startsWith("--verify-archive=")) {
      opts.mode = "verify-archive";
      opts.verifyArchivePath = arg.slice("--verify-archive=".length);
    } else if (arg === "--verify-merged" && argv[i + 1]) {
      opts.mode = "verify-merged";
      opts.verifyMergedPath = argv[++i];
    } else if (arg.startsWith("--verify-merged=")) {
      opts.mode = "verify-merged";
      opts.verifyMergedPath = arg.slice("--verify-merged=".length);
    } else if (arg === "--verify-release-dir" && argv[i + 1]) {
      opts.mode = "verify-release-dir";
      opts.verifyReleaseDir = argv[++i];
    } else if (arg.startsWith("--verify-release-dir=")) {
      opts.mode = "verify-release-dir";
      opts.verifyReleaseDir = arg.slice("--verify-release-dir=".length);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  let result;
  if (opts.mode === "verify-archive") {
    result = verifyWebRuntimeArchive(opts.verifyArchivePath);
  } else if (opts.mode === "verify-merged") {
    result = verifyMergedAllPlatformsArchive(opts.verifyMergedPath);
  } else if (opts.mode === "verify-release-dir") {
    result = verifyReleaseDistributionDir(opts.verifyReleaseDir);
  } else {
    result = packageWebRuntimeArchive(opts);
  }
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`[package-web-runtime] 失败：${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  EXPECTED_WEB_ARCHIVE_ENTRIES,
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL,
  HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL,
  WEB_PROVENANCE_REL,
  WEB_SIDE_REL,
  WEB_TEMPLATE_REL,
  WINDOWS_RELEASE_ARCHIVE_NAME,
  listTarGzEntries,
  packageWebRuntimeArchive,
  verifyMergedAllPlatformsArchive,
  verifyReleaseDistributionDir,
  verifyToolchainHotUpdateWasmPolicy,
  verifyWebRuntimeArchive,
  verifyWindowsRuntimeArchive,
};
