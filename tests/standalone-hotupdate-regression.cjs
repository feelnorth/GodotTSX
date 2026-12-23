#!/usr/bin/env node
"use strict";

// 独立发行工具链（godottsx-addon.zip + godottsx-toolchain.tar.gz）脱仓小游戏热更新与离线符号化闭环回归：
// 1) 校验工具链热更新脚本、两份受控预编译 WASM（精确路径、非空、角色导出与受控源件逐字节一致）及 QuickJS-ng 完整 MIT 许可；
// 2) 直接覆盖 verifyReleaseDistributionDir 发行目录门禁（新最终归档通过、旧版无热更新归档兼容，以及缺编译器/缺 VM/假文件/坏 Brotli/换名编译器/错路径/多余 WASM/重复同路径负控，均重算外层 SHA256SUMS 断言具体拒绝原因）；
// 3) 在含中文与空格的空白临时项目中脱仓解压 CLI 与随包 SDK，校验模块解析隔离（零仓库/全局回退）与无本机盘符路径；
// 4) 使用隔离随机测试密钥（永不输出或记录）连续构建 1.0.1 / 1.0.2 两版小游戏热更新包，开启全部门禁，校验清单/摘要/稳定 vendorContentId/输出目录纯净与离线符号表边界；
// 5) 在独立隔离 Node 子进程中用随包运行客户端与解压 VM 实际加载单包与 vendor/logic 分包，验证两版本业务返回 [22, 46]（分包复用首版 vendor）；
// 6) 验证离线 symbolicate 解析已知夹具及真实生成的 Tier-2 符号表；
// 7) 负控验证移除编译器、运行 VM、符号化模块后命令必败、原因准确、不产出不完整清单且不损坏已有有效输出与输入。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  QUICKJS_NG_LICENSE_DST_REL,
  STANDALONE_HOTUPDATE_SCRIPT_FILES,
  packageGodotAddon,
} = require("../tools/package-godot-addon/package-godot-addon.cjs");
const {
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL,
  HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL,
  WEB_PROVENANCE_REL,
  WEB_SIDE_REL,
  WEB_TEMPLATE_REL,
  packageWebRuntimeArchive,
  verifyReleaseDistributionDir,
  verifyToolchainHotUpdateWasmPolicy,
} = require("../tools/native-runtime-build-toolchain/package-web-runtime.cjs");

const repoRoot = path.resolve(__dirname, "..");

const ACTOR_SOURCE_TEMPLATE = [
  'import { GodotBehaviour, Node, Vector2, gdclass } from "godottsx/godot";',
  "",
  '@gdclass({ name: "DeliveryActor", base: "Node" })',
  "export class DeliveryActor extends GodotBehaviour<Node> {",
  "  readScore(): number {",
  "    const offset = new Vector2(3, 4).length();",
  "    return offset + VALUE;",
  "  }",
  "",
  "  /** @fast */",
  "  computeTier2Bonus(x: number, y: number): number {",
  "    return x * 2 + y + VALUE;",
  "  }",
  "}",
  "",
].join("\n");

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    runtimeMirrorDir: "",
    legacyReleaseDir: "",
    reportJson: "",
    version: "v0.1.0-dev.r2a.hotupdate",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--archive-dir" && argv[i + 1]) {
      options.archiveDir = path.resolve(argv[++i]);
    } else if (arg.startsWith("--archive-dir=")) {
      options.archiveDir = path.resolve(arg.slice("--archive-dir=".length));
    } else if (arg === "--runtime-mirror-dir" && argv[i + 1]) {
      options.runtimeMirrorDir = path.resolve(argv[++i]);
    } else if (arg.startsWith("--runtime-mirror-dir=")) {
      options.runtimeMirrorDir = path.resolve(arg.slice("--runtime-mirror-dir=".length));
    } else if (arg === "--legacy-release-dir" && argv[i + 1]) {
      options.legacyReleaseDir = path.resolve(argv[++i]);
    } else if (arg.startsWith("--legacy-release-dir=")) {
      options.legacyReleaseDir = path.resolve(arg.slice("--legacy-release-dir=".length));
    } else if (arg === "--report-json" && argv[i + 1]) {
      options.reportJson = path.resolve(argv[++i]);
    } else if (arg.startsWith("--report-json=")) {
      options.reportJson = path.resolve(arg.slice("--report-json=".length));
    } else if (arg === "--version" && argv[i + 1]) {
      options.version = String(argv[++i]).trim();
    } else if (arg.startsWith("--version=")) {
      options.version = arg.slice("--version=".length).trim();
    }
  }
  return options;
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function normPath(value) {
  const normalized = path.resolve(value).replace(/\\/g, "/");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function sanitizeString(value, replacements) {
  let out = String(value ?? "");
  for (const [needle, repl] of replacements) {
    if (!needle) continue;
    const winForm = needle.replace(/\//g, "\\");
    const posixForm = needle.replace(/\\/g, "/");
    out = out.split(winForm).join(repl).split(posixForm).join(repl);
  }
  return out;
}

function sanitizeDeep(value, replacements) {
  if (typeof value === "string") return sanitizeString(value, replacements);
  if (Array.isArray(value)) return value.map((item) => sanitizeDeep(item, replacements));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeDeep(v, replacements);
    }
    return out;
  }
  return value;
}

function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, `无效 ZIP 归档：${zipPath}`);
  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let pos = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50, "ZIP Central Directory 签名无效");
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    assert.equal(buf.readUInt32LE(localOffset), 0x04034b50, `ZIP Local Header 签名无效：${name}`);
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawComp = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(rawComp) : zlib.inflateRawSync(rawComp);
    assert.equal(data.length, uncompSize, `ZIP 解压长度不一致：${name}`);
    entries.push({ name, data });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipToDir(zipPath, destDir) {
  for (const entry of readZipEntries(zipPath)) {
    assert.ok(!entry.name.startsWith("/") && !entry.name.split("/").includes(".."));
    const dst = path.join(destDir, entry.name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, entry.data);
  }
}

function parseTarOctal(buf, start, len) {
  const str = buf.subarray(start, start + len).toString("ascii").replace(/\0.*$/, "").trim();
  return str ? parseInt(str, 8) : 0;
}

function readTarString(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return (zero >= 0 ? slice.subarray(0, zero) : slice).toString("utf8");
}

function readTarGzFilesInMemory(tarGzPath) {
  const tarBuf = zlib.gunzipSync(fs.readFileSync(tarGzPath));
  const files = [];
  let offset = 0;
  let pendingLongName = "";
  let pendingPaxPath = "";
  while (offset + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(offset, offset + 512);
    if (hdr.every((b) => b === 0)) break;
    const typeFlag = String.fromCharCode(hdr[156] || 0x30);
    const size = parseTarOctal(hdr, 124, 12);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const nextOffset = dataStart + Math.ceil(size / 512) * 512;
    if (typeFlag === "L") {
      pendingLongName = tarBuf.subarray(dataStart, dataEnd).toString("utf8").replace(/\0+$/, "");
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "x") {
      const text = tarBuf.subarray(dataStart, dataEnd).toString("utf8");
      const m = text.match(/^\d+ path=(.+)$/m);
      if (m) pendingPaxPath = m[1];
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "g") {
      offset = nextOffset;
      continue;
    }
    let name = pendingLongName || pendingPaxPath;
    if (!name) {
      const n = readTarString(hdr, 0, 100);
      const p = readTarString(hdr, 345, 155);
      name = p ? `${p}/${n}` : n;
    }
    pendingLongName = "";
    pendingPaxPath = "";
    name = name.replace(/\\/g, "/").replace(/^\.\//, "");
    if ((typeFlag === "0" || typeFlag === "\0") && name && !name.endsWith("/")) {
      files.push({ name, data: Buffer.from(tarBuf.subarray(dataStart, dataEnd)) });
    }
    offset = nextOffset;
  }
  return files;
}

function writeTarHeader(name, size, typeFlag = "0") {
  const hdr = Buffer.alloc(512, 0);
  const nameBuf = Buffer.from(name, "utf8");
  if (nameBuf.length <= 100) {
    nameBuf.copy(hdr, 0);
  } else {
    const splitIdx = name.lastIndexOf("/", 155);
    assert.ok(splitIdx > 0 && name.length - splitIdx - 1 <= 100, `测试 tar 路径超长：${name}`);
    Buffer.from(name.slice(splitIdx + 1), "utf8").copy(hdr, 0);
    Buffer.from(name.slice(0, splitIdx), "utf8").copy(hdr, 345);
  }
  hdr.write("0000644\0", 100, "ascii");
  hdr.write("0000000\0", 108, "ascii");
  hdr.write("0000000\0", 116, "ascii");
  hdr.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "ascii");
  hdr.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, "ascii");
  hdr.fill(0x20, 148, 156);
  hdr[156] = typeFlag.charCodeAt(0);
  hdr.write("ustar\0", 257, "ascii");
  hdr.write("00", 263, "ascii");
  let checksum = 0;
  for (let i = 0; i < 512; i += 1) checksum += hdr[i];
  hdr.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
  return hdr;
}

function writeTarGzFromFiles(files, outTarGzPath) {
  const chunks = [];
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, "utf8");
    const nameBytes = Buffer.from(file.name, "utf8");
    if (nameBytes.length > 100) {
      const longPayload = Buffer.concat([nameBytes, Buffer.from([0])]);
      chunks.push(writeTarHeader("././@LongLink", longPayload.length, "L"));
      chunks.push(longPayload);
      const longPad = (512 - (longPayload.length % 512)) % 512;
      if (longPad > 0) chunks.push(Buffer.alloc(longPad, 0));
      chunks.push(writeTarHeader(file.name.slice(0, 99), data.length, "0"));
    } else {
      chunks.push(writeTarHeader(file.name, data.length, "0"));
    }
    chunks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad > 0) chunks.push(Buffer.alloc(pad, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  const gz = zlib.gzipSync(Buffer.concat(chunks), { level: 1 });
  fs.mkdirSync(path.dirname(outTarGzPath), { recursive: true });
  fs.writeFileSync(outTarGzPath, gz);
}

function extractTarGzToDir(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", tarPath, "-C", destDir], {
    cwd: destDir,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `解压 tar.gz 失败：${res.stderr}`);
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(abs));
    else if (ent.isFile()) out.push(abs);
  }
  return out;
}

function writeReleaseDirChecksums(releaseDir) {
  const names = fs
    .readdirSync(releaseDir)
    .filter((name) => name.endsWith(".tar.gz") || name.endsWith(".zip"))
    .sort();
  const lines = names.map((name) => `${sha256File(path.join(releaseDir, name))}  ${name}`);
  fs.writeFileSync(path.join(releaseDir, "SHA256SUMS.txt"), `${lines.join("\n")}\n`, "utf8");
}

function buildIsolatedEnv(rootDir, ephemeralHexKey) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(NODE_|GODOTTSX_|WECHAT_|DOUYIN_|npm_config_prefix)/i.test(k)) {
      continue;
    }
    env[k] = v;
  }
  env.npm_config_offline = "true";
  for (const key of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "GODOTTSX_CACHE_DIR"]) {
    const dir = path.join(rootDir, key);
    fs.mkdirSync(dir, { recursive: true });
    env[key] = dir;
  }
  if (ephemeralHexKey) {
    env.GODOTTSX_RELEASE_KEY = ephemeralHexKey;
  }
  return env;
}

function runUnpackedCli(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `独立 CLI 不存在：${cliPath}`);
  const res = childProcess.spawnSync(process.execPath, [cliPath, ...args], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (expectOk) {
    assert.equal(
      res.status,
      0,
      `独立 CLI 失败 (exit=${res.status}): ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
    );
  }
  return {
    exitCode: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
  };
}

function prepareReleaseDirForGateTests(tmpRoot, addonZipPath, toolchainTarPath, options) {
  const baseReleaseDir = path.join(tmpRoot, "00_base_release_dir");
  fs.mkdirSync(baseReleaseDir, { recursive: true });
  fs.copyFileSync(addonZipPath, path.join(baseReleaseDir, "godottsx-addon.zip"));
  fs.copyFileSync(toolchainTarPath, path.join(baseReleaseDir, "godottsx-toolchain.tar.gz"));

  const mirrorDirs = [options.runtimeMirrorDir, options.archiveDir].filter(Boolean);
  let webSrc = "";
  let allSrc = "";
  for (const dir of mirrorDirs) {
    const w = path.join(dir, "godottsx-runtime-web-wasm.tar.gz");
    const a = path.join(dir, "godottsx-runtime-all-platforms.tar.gz");
    if (!webSrc && fs.existsSync(w)) webSrc = w;
    if (!allSrc && fs.existsSync(a)) allSrc = a;
  }

  const webDst = path.join(baseReleaseDir, "godottsx-runtime-web-wasm.tar.gz");
  const allDst = path.join(baseReleaseDir, "godottsx-runtime-all-platforms.tar.gz");
  if (webSrc && allSrc) {
    fs.copyFileSync(webSrc, webDst);
    fs.copyFileSync(allSrc, allDst);
  } else {
    const synthDir = path.join(tmpRoot, "00_synth_web_archive_inputs");
    fs.mkdirSync(synthDir, { recursive: true });
    const repoSide = path.join(repoRoot, WEB_SIDE_REL);
    const repoProv = path.join(repoRoot, WEB_PROVENANCE_REL);
    const repoTpl = path.join(repoRoot, WEB_TEMPLATE_REL);
    let sidePath = repoSide;
    let provPath = repoProv;
    if (!fs.existsSync(sidePath) || !fs.existsSync(provPath)) {
      sidePath = path.join(synthDir, "godottsx_runtime.wasm");
      provPath = `${sidePath}.provenance.json`;
      fs.writeFileSync(sidePath, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
      fs.writeFileSync(provPath, JSON.stringify({ schema: "synthetic-gate-fixture-v1" }, null, 2) + "\n", "utf8");
    }
    packageWebRuntimeArchive({
      sidePath,
      provenancePath: provPath,
      templatePath: repoTpl,
      outPath: webDst,
    });
    fs.copyFileSync(webDst, allDst);
  }
  writeReleaseDirChecksums(baseReleaseDir);
  return baseReleaseDir;
}

function runReleaseDirGateChecks(tmpRoot, baseReleaseDir, originalFiles, options) {
  // 正控 1：新工具链发行目录直接通过 verifyReleaseDistributionDir，且明确走 hotupdate-verified（不误走旧包兼容分支）
  const newDirCheck = verifyReleaseDistributionDir(baseReleaseDir);
  assert.equal(newDirCheck.ok, true);
  assert.equal(newDirCheck.toolchainTar.hotUpdateWasmMode, "hotupdate-verified");
  assert.ok(newDirCheck.toolchainTar.hotUpdateWasmAssets);

  const runMutatedGate = (caseName, mutateFilesFn, expectedRegex) => {
    const mutDir = path.join(tmpRoot, `00_gate_mut_${caseName}`);
    fs.cpSync(baseReleaseDir, mutDir, { recursive: true });
    const mutatedFiles = mutateFilesFn(originalFiles.map((f) => ({ name: f.name, data: Buffer.from(f.data) })));
    writeTarGzFromFiles(mutatedFiles, path.join(mutDir, "godottsx-toolchain.tar.gz"));
    writeReleaseDirChecksums(mutDir);
    if (expectedRegex === null) {
      const okRes = verifyReleaseDistributionDir(mutDir);
      assert.equal(okRes.ok, true, `正控 ${caseName} 应通过发行目录门禁`);
      return okRes;
    }
    assert.throws(
      () => verifyReleaseDistributionDir(mutDir),
      (err) => {
        const msg = String(err && err.message ? err.message : err);
        assert.doesNotMatch(msg, /SHA256SUMS/, `负控 ${caseName} 不得误撞外层校验和错误：${msg}`);
        assert.match(msg, expectedRegex, `负控 ${caseName} 拒绝原因不符：${msg}`);
        return true;
      },
      `负控 ${caseName} 必须被发行目录门禁拒绝`,
    );
    return { rejected: true };
  };

  // 正控 2：构造无热更新工具、无两件 WASM、清单无 hotUpdateTools 的旧版工具链归档，验证原门禁兼容保留
  const legacyCheck = runMutatedGate(
    "legacy_no_hotupdate",
    (files) =>
      files
        .filter((f) => !f.name.startsWith("libs/godottsx/tools/godottsx-hotupdate/"))
        .map((f) => {
          if (f.name === "libs/godottsx/prebuilt/toolchain-manifest.json") {
            const doc = JSON.parse(f.data.toString("utf8"));
            delete doc.hotUpdateTools;
            return { name: f.name, data: Buffer.from(JSON.stringify(doc, null, 2) + "\n", "utf8") };
          }
          return f;
        }),
    null,
  );
  assert.equal(legacyCheck.toolchainTar.hotUpdateWasmMode, "legacy-no-hotupdate");

  let externalLegacyVerified = false;
  if (options.legacyReleaseDir && fs.existsSync(options.legacyReleaseDir)) {
    const extLegacy = verifyReleaseDistributionDir(options.legacyReleaseDir);
    assert.equal(extLegacy.ok, true);
    assert.equal(extLegacy.toolchainTar.hotUpdateWasmMode, "legacy-no-hotupdate");
    externalLegacyVerified = true;
  }

  // 负控 G1：缺编译器（仅有 VM 与热更新工具）
  runMutatedGate(
    "missing_compiler",
    (files) => files.filter((f) => f.name !== HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY),
    /缺少热更新编译器.*qjs_compiler\.wasm/,
  );

  // 负控 G2：缺压缩运行 VM（仅有编译器）
  runMutatedGate(
    "missing_vm",
    (files) => files.filter((f) => f.name !== HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY),
    /缺少热更新压缩运行 VM.*godottsx_hotupdate_vm\.wasm\.br/,
  );

  // 负控 G3：同名假编译器文件（非合法 WASM）
  runMutatedGate(
    "fake_compiler",
    (files) =>
      files.map((f) =>
        f.name === HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY
          ? { name: f.name, data: Buffer.from("NOT_A_REAL_WASM_COMPILER_FILE") }
          : f,
      ),
    /热更新编译器不是合法 WASM|WebAssembly\.Module/,
  );

  // 负控 G4：同名损坏 Brotli 的 VM 文件
  runMutatedGate(
    "corrupt_vm_brotli",
    (files) =>
      files.map((f) =>
        f.name === HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY
          ? { name: f.name, data: Buffer.from([0xff, 0x00, 0xde, 0xad, 0xbe, 0xef]) }
          : f,
      ),
    /Brotli 解压失败/,
  );

  // 负控 G5：将编译器 Brotli 压缩后伪装成运行 VM 放入精确路径（必须被换名编译器角色检查拒绝）
  const realCompilerBytes = fs.readFileSync(path.join(repoRoot, HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL));
  const compilerDisguisedAsVmBr = zlib.brotliCompressSync(realCompilerBytes, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 },
  });
  runMutatedGate(
    "disguised_compiler_as_vm",
    (files) =>
      files.map((f) =>
        f.name === HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY ? { name: f.name, data: compilerDisguisedAsVmBr } : f,
      ),
    /换名编译器|jb_qjs_compile_commonjs_bytecode/,
  );

  // 负控 G6：错路径（将 qjs_compiler.wasm 挪到其他路径）
  runMutatedGate(
    "wrong_path_compiler",
    (files) =>
      files.map((f) =>
        f.name === HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY
          ? { name: "libs/godottsx/tools/godottsx-hotupdate/qjs_compiler.wasm", data: f.data }
          : f,
      ),
    /禁止其他 WASM 条目.*qjs_compiler\.wasm/,
  );

  // 负控 G7：额外非白名单 WASM（如未压缩 VM 或任意额外 .wasm）
  runMutatedGate(
    "extra_uncompressed_vm_wasm",
    (files) => [
      ...files,
      {
        name: `libs/godottsx/${HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL}`,
        data: Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
      },
    ],
    /禁止其他 WASM 条目.*godottsx_hotupdate_vm\.wasm/,
  );

  // 负控 G8：重复同路径（同一精确路径在 tar 流中出现两次，检验未靠覆盖解压漏判）
  runMutatedGate(
    "duplicate_compiler_entry",
    (files) => {
      const comp = files.find((f) => f.name === HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY);
      assert.ok(comp);
      return [...files, { name: comp.name, data: Buffer.from(comp.data) }];
    },
    /重复的热更新编译器路径/,
  );

  return {
    newArchivePassed: true,
    legacyCompatiblePassed: true,
    externalLegacyVerified,
    missingCompilerRejected: true,
    missingVmRejected: true,
    fakeCompilerRejected: true,
    corruptVmBrotliRejected: true,
    disguisedCompilerAsVmRejected: true,
    wrongPathRejected: true,
    extraWasmRejected: true,
    duplicateEntryRejected: true,
  };
}

function verifyHotUpdateModuleResolutionIsolation(projectDir, env) {
  const probeScript = [
    'const path = require("node:path");',
    'const root = path.resolve(process.cwd(), "libs/godottsx");',
    "const mods = [",
    '  "tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs",',
    '  "tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs",',
    '  "tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs",',
    '  "tools/godottsx-hotupdate/symbolicate-hotupdate-error.cjs",',
    '  "mini-game-host/shared-sdk/hotupdate-wasm-client.js",',
    "];",
    "for (const rel of mods) require(path.join(root, rel));",
    "const loaded = Object.keys(require.cache).sort();",
    "console.log(JSON.stringify({ ok: true, count: loaded.length, loaded }));",
  ].join("\n");
  const res = childProcess.spawnSync(process.execPath, ["-e", probeScript], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(res.status, 0, `独立热更新模块解析隔离探针失败：\n${res.stdout}\n${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim());
  const expectedRoot = normPath(path.join(projectDir, "libs", "godottsx"));
  const repoNorm = normPath(repoRoot);
  assert.ok(parsed.count >= 10, `独立热更新加载模块数偏少：${parsed.count}`);
  for (const modPath of parsed.loaded) {
    const normalized = normPath(modPath);
    assert.ok(normalized.startsWith(`${expectedRoot}/`), `检测到越界模块加载：${modPath}`);
    assert.ok(!normalized.startsWith(`${repoNorm}/`), `检测到回退源码仓模块：${modPath}`);
  }
  return parsed.loaded.length;
}

function runSingleDirVmProbe(projectDir, env, targetRelDir, vendorOverrideRelDir = "") {
  const runner = [
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const zlib = require("node:zlib");',
    'const { MiniGameDualHotUpdateVm } = require("./libs/godottsx/mini-game-host/shared-sdk/hotupdate-wasm-client.js");',
    "const targetDir = process.argv[1];",
    "const vendorDir = process.argv[2] || targetDir;",
    "async function runOne(split) {",
    '  const wasmSource = zlib.brotliDecompressSync(fs.readFileSync(path.join(targetDir, "godottsx_hotupdate_vm.wasm.br")));',
    "  const runtime = await MiniGameDualHotUpdateVm.instantiate({ wasmSource, preferColocated: false });",
    "  try {",
    '    runtime.setMasterKey(Buffer.from(process.env.GODOTTSX_RELEASE_KEY, "hex"));',
    '    if (split) runtime.loadVendorJseBundle(fs.readFileSync(path.join(vendorDir, "godottsx.vendor.jse")));',
    '    runtime.loadJseBundle(fs.readFileSync(path.join(targetDir, split ? "godottsx.logic.jse" : "godottsx.minigame.jse")));',
    '    const instance = runtime.instantiateClass("DeliveryActor", split ? 21 : 20, {});',
    '    return runtime.callInstanceMethod(instance, "readScore", []);',
    "  } finally {",
    "    runtime.dispose();",
    "  }",
    "}",
    "(async () => console.log(JSON.stringify({ single: await runOne(false), split: await runOne(true) })))()",
    "  .catch((err) => { console.error(err); process.exitCode = 1; });",
  ].join("\n");
  const res = childProcess.spawnSync(process.execPath, ["-e", runner, targetRelDir, vendorOverrideRelDir], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(
    res.status,
    0,
    `独立单目录 VM 加载验证失败（${targetRelDir}）：\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
  );
  return JSON.parse(res.stdout.trim());
}

function snapshotDirFiles(dirPath) {
  const out = {};
  if (!fs.existsSync(dirPath)) return out;
  for (const abs of walkFiles(dirPath)) {
    const rel = normPath(path.relative(dirPath, abs));
    out[rel] = sha256File(abs);
  }
  return out;
}

function assertValidMinigameReleaseDir(dirPath, expectedVersion, expectedSymPath = "", opts = {}) {
  const manifestPath = path.join(dirPath, "hotupdate.minigame.manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.version, expectedVersion, `清单版本不符：期望 ${expectedVersion}，实际 ${manifest.version}`);
  assert.equal(manifest.target, "minigame");
  for (const [prefix, fileName] of [
    ["jse", "godottsx.minigame.jse"],
    ["vendor", "godottsx.vendor.jse"],
    ["logic", "godottsx.logic.jse"],
  ]) {
    const artifact = path.join(dirPath, fileName);
    assert.ok(fs.existsSync(artifact) && fs.statSync(artifact).isFile(), `缺少交付件：${fileName}`);
    assert.equal(fs.statSync(artifact).size, manifest[`${prefix}Bytes`], `${fileName} 大小与清单不一致`);
    assert.ok(manifest[`${prefix}Bytes`] > 0);
    if (prefix !== "vendor") {
      assert.equal(sha256File(artifact), manifest[`${prefix}Sha256`], `${fileName} SHA-256 与清单不一致`);
    }
  }
  const files = walkFiles(dirPath).map((p) => path.basename(p));
  const checkSym = opts.allowPreexistingSymFiles !== true;
  assert.equal(
    files.some((n) => (checkSym && /\.sym\.json$/i.test(n)) || n.startsWith(".godottsx-hu-stage-") || n.startsWith(".godottsx-hu-restore-")),
    false,
    `发布目录不得含离线符号或临时残留文件：${files.join(", ")}`,
  );
  if (expectedSymPath) {
    assert.ok(fs.existsSync(expectedSymPath) && fs.statSync(expectedSymPath).isFile(), `缺少外部离线符号：${expectedSymPath}`);
    const symDoc = JSON.parse(fs.readFileSync(expectedSymPath, "utf8"));
    assert.equal(symDoc.version, expectedVersion);
    assert.equal(symDoc.jseSha256, manifest.jseSha256);
  }
  return manifest;
}

function runOutputIsolationAndRollbackSuite(tmpRoot, baseProjectDir, env) {
  const proj = path.join(tmpRoot, "03_output_isolation_project");
  fs.cpSync(baseProjectDir, proj, { recursive: true });
  const actorPath = path.join(proj, "scripts", "DeliveryActor.ts");
  const actorSourceFor = (val) => ACTOR_SOURCE_TEMPLATE.replace(/VALUE/g, String(val));

  // 1) 正控：default 与同前缀兄弟目录 sibling（1.0.1 -> score=22）
  fs.writeFileSync(actorPath, actorSourceFor(17), "utf8");
  const v101ActorSha = sha256File(actorPath);
  const defaultDir = path.join(proj, "build", "hotupdate", "1.0.1");
  const defaultSym = path.join(proj, ".godottsx", "symbols", "hotupdate-1.0.1.jse.sym.json");
  fs.rmSync(defaultDir, { recursive: true, force: true });
  fs.rmSync(defaultSym, { force: true });

  runUnpackedCli(proj, ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.1"], env, true);
  assert.equal(sha256File(actorPath), v101ActorSha);
  assertValidMinigameReleaseDir(defaultDir, "1.0.1", defaultSym);

  const siblingOutRel = "build/交付";
  const siblingSymRel = "build/交付 符号/actor.jse.sym.json";
  const siblingOutDir = path.join(proj, siblingOutRel);
  const siblingSymDir = path.join(proj, "build/交付 符号");
  const siblingSymPath = path.join(proj, siblingSymRel);
  runUnpackedCli(
    proj,
    ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.1", "--out", siblingOutRel, "--out-sym", siblingSymRel],
    env,
    true,
  );
  assert.equal(sha256File(actorPath), v101ActorSha);
  assertValidMinigameReleaseDir(siblingOutDir, "1.0.1", siblingSymPath);

  // 2) 切换到 1.0.2（score=46），执行 5 项冲突路径 + all 预检 + 大小写/相对路径负控
  fs.writeFileSync(actorPath, actorSourceFor(41), "utf8");
  const v102ActorSha = sha256File(actorPath);
  const blockedFile = path.join(siblingSymDir, "not-a-directory");
  fs.writeFileSync(blockedFile, "keep this file", "utf8");
  const externalSnapBefore = snapshotDirFiles(siblingSymDir);
  const defaultSnapBefore = snapshotDirFiles(defaultDir);

  const conflictCases = [
    {
      name: "nested",
      target: "minigame",
      outRel: "build/nested",
      symRel: "build/nested/private/actor.jse.sym.json",
      diagPattern: /--out-sym|拒绝写入|位于其内部/,
    },
    {
      name: "logic_collision",
      target: "minigame",
      outRel: "build/logic_collision",
      symRel: "build/logic_collision/godottsx.logic.jse",
      diagPattern: /--out-sym|拒绝写入|覆盖逻辑包/,
    },
    {
      name: "directory",
      target: "minigame",
      outRel: "build/directory",
      symRel: "build/交付 符号",
      diagPattern: /--out-sym|已是目录/,
    },
    {
      name: "file_parent",
      target: "minigame",
      outRel: "build/file_parent",
      symRel: "build/交付 符号/not-a-directory/actor.jse.sym.json",
      diagPattern: /--out-sym|父路径不是目录/,
    },
    {
      name: "default_inside_out",
      target: "minigame",
      outRel: ".godottsx/symbols",
      symRel: null,
      diagPattern: /--out|默认符号路径|位于其内部/,
    },
    {
      name: "all_target_nested",
      target: "all",
      outRel: "build/all_nested",
      symRel: "build/all_nested/private/actor.jse.sym.json",
      diagPattern: /--out-sym|拒绝写入|位于其内部/,
    },
    {
      name: "normalized_case_nested",
      target: "minigame",
      outRel: "build/CaseGuard",
      symRel: process.platform === "win32" ? "build/caseguard/sub/../actor.jse.sym.json" : "build/CaseGuard/sub/../actor.jse.sym.json",
      diagPattern: /--out-sym|拒绝写入|位于其内部/,
    },
  ];

  for (const item of conflictCases) {
    const destDir = path.join(proj, item.outRel);
    fs.cpSync(defaultDir, destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, "keep.txt"), `keep:${item.name}`, "utf8");
    fs.writeFileSync(path.join(destDir, "patch.windows.pck"), `win-pck-sentinel:${item.name}`, "utf8");
    const beforeDest = snapshotDirFiles(destDir);
    const args = ["hotupdate-build", "--project", proj, "--target", item.target, "--version", "1.0.2", "--out", item.outRel];
    if (item.symRel !== null) {
      args.push("--out-sym", item.symRel);
    }
    const failRes = runUnpackedCli(proj, args, env, false);
    assert.notEqual(failRes.exitCode, 0, `输出隔离负控 ${item.name} 必须失败退出非零`);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, item.diagPattern, `输出隔离负控 ${item.name} 报错未指明路径原因`);
    assert.deepEqual(snapshotDirFiles(destDir), beforeDest, `输出隔离负控 ${item.name} 不得修改既有旧版目录任何文件或留下残缺文件`);
    assert.deepEqual(snapshotDirFiles(siblingSymDir), externalSnapBefore, `输出隔离负控 ${item.name} 不得修改外部符号目录`);
    assert.deepEqual(snapshotDirFiles(defaultDir), defaultSnapBefore, `输出隔离负控 ${item.name} 不得修改原 1.0.1 默认输出`);
    assert.equal(sha256File(actorPath), v102ActorSha, `输出隔离负控 ${item.name} 不得修改业务源码`);
    assertValidMinigameReleaseDir(destDir, "1.0.1", "", {
      allowPreexistingSymFiles: item.name === "default_inside_out",
    });
  }

  // 2b) 存在的父目录别名（Windows 目录联接 / POSIX 符号链接指向发布目录内部）不得绕过隔离
  const aliasOutRel = "build/alias_out";
  const aliasOutDir = path.join(proj, aliasOutRel);
  const aliasInnerSub = path.join(aliasOutDir, "nested_target");
  const aliasLinkPath = path.join(proj, "build", "sym_alias_link");
  fs.cpSync(defaultDir, aliasOutDir, { recursive: true });
  fs.mkdirSync(aliasInnerSub, { recursive: true });
  fs.writeFileSync(path.join(aliasOutDir, "keep.txt"), "keep:alias_out", "utf8");
  let aliasCaseTested = false;
  try {
    fs.symlinkSync(aliasInnerSub, aliasLinkPath, process.platform === "win32" ? "junction" : "dir");
    aliasCaseTested = true;
  } catch {
    aliasCaseTested = false;
  }
  if (aliasCaseTested) {
    const beforeAliasOut = snapshotDirFiles(aliasOutDir);
    const aliasFailRes = runUnpackedCli(
      proj,
      ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.2", "--out", aliasOutRel, "--out-sym", "build/sym_alias_link/actor.jse.sym.json"],
      env,
      false,
    );
    assert.notEqual(aliasFailRes.exitCode, 0, "通过父目录别名指向发布目录内部必须被拒绝");
    assert.match(`${aliasFailRes.stdout}\n${aliasFailRes.stderr}`, /--out-sym|拒绝写入|位于其内部/);
    assert.deepEqual(snapshotDirFiles(aliasOutDir), beforeAliasOut, "父目录别名被拒绝后不得修改发布目录任何文件");
    assertValidMinigameReleaseDir(aliasOutDir, "1.0.1");
  }

  // 3) 可控真实写入/替换失败 + 失败回滚保旧 + 真实 VM 加载旧分包(22) + 同目录升级(46) + 同版本重建
  const upgradeOutRel = "build/upgrade_rollback";
  const upgradeSymRel = "build/交付 符号/upgrade.jse.sym.json";
  const upgradeOutDir = path.join(proj, upgradeOutRel);
  const upgradeSymPath = path.join(proj, upgradeSymRel);

  // 先在 upgradeOutDir 正式构建有效 1.0.1 及其对应外置符号
  fs.writeFileSync(actorPath, actorSourceFor(17), "utf8");
  runUnpackedCli(
    proj,
    ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.1", "--out", upgradeOutRel, "--out-sym", upgradeSymRel],
    env,
    true,
  );
  fs.writeFileSync(path.join(upgradeOutDir, "keep.txt"), "keep-unrelated-file", "utf8");
  fs.writeFileSync(path.join(upgradeOutDir, "patch.windows.pck"), "keep-windows-patch", "utf8");
  assertValidMinigameReleaseDir(upgradeOutDir, "1.0.1", upgradeSymPath);

  // 保存 1.0.1 原始 vendor 供后续分包升级复用
  const savedV101VendorDir = path.join(proj, "build", "_saved_v101_vendor");
  fs.mkdirSync(savedV101VendorDir, { recursive: true });
  fs.copyFileSync(path.join(upgradeOutDir, "godottsx.vendor.jse"), path.join(savedV101VendorDir, "godottsx.vendor.jse"));

  const upgradeOutSnapBeforeFail = snapshotDirFiles(upgradeOutDir);
  const upgradeSymShaBeforeFail = sha256File(upgradeSymPath);

  // 切换业务源码到 1.0.2（score=46），制造受控真实替换失败：
  // Windows 下将最后写入的 hotupdate.minigame.manifest.json 设为只读(0o444)，触发真实中途中止与全量回滚；
  // 非 Windows 平台将目标符号文件替换前通过只读符号目录触发真实写入失败。
  fs.writeFileSync(actorPath, actorSourceFor(41), "utf8");
  const lockedManifestPath = path.join(upgradeOutDir, "hotupdate.minigame.manifest.json");
  let writeFailRes;
  try {
    if (process.platform === "win32") {
      fs.chmodSync(lockedManifestPath, 0o444);
    } else {
      fs.chmodSync(upgradeOutDir, 0o555);
    }
    writeFailRes = runUnpackedCli(
      proj,
      ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.2", "--out", upgradeOutRel, "--out-sym", upgradeSymRel],
      env,
      false,
    );
  } finally {
    if (process.platform === "win32") {
      fs.chmodSync(lockedManifestPath, 0o666);
    } else {
      fs.chmodSync(upgradeOutDir, 0o755);
    }
  }
  assert.notEqual(writeFailRes.exitCode, 0, "可控写入/替换失败必须返回非零退出码");
  assert.match(
    `${writeFailRes.stdout}\n${writeFailRes.stderr}`,
    /交付写入失败|恢复既有版本|EPERM|EACCES/,
    "可控写入失败应给出明确回滚与失败原因",
  );
  assert.deepEqual(
    snapshotDirFiles(upgradeOutDir),
    upgradeOutSnapBeforeFail,
    "写入/替换失败后必须完整恢复旧版目录全部文件，且不得遗留临时文件或破坏无关哨兵/Windows文件",
  );
  assert.equal(
    sha256File(upgradeSymPath),
    upgradeSymShaBeforeFail,
    "写入/替换失败后必须完整恢复既有外置符号文件",
  );
  assert.equal(
    walkFiles(siblingSymDir).some((p) => path.basename(p).startsWith(".godottsx-hu-")),
    false,
    "写入失败后外部符号目录不得遗留临时文件",
  );
  assertValidMinigameReleaseDir(upgradeOutDir, "1.0.1", upgradeSymPath);

  // 真实 VM 复验：失败保留下来的 1.0.1 单包与分包仍可正常加载并得到原值 22
  const scoresAfterFailedWrite = runSingleDirVmProbe(proj, env, upgradeOutRel);
  assert.deepEqual(scoresAfterFailedWrite, { single: 22, split: 22 }, "写入失败保旧后，真实 VM 加载旧版必须仍返回 22");

  // 解锁后合法同目录升级到 1.0.2，再由真实 VM 复用原 1.0.1 vendor 验证分包与单包均升级到 46
  runUnpackedCli(
    proj,
    ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.2", "--out", upgradeOutRel, "--out-sym", upgradeSymRel],
    env,
    true,
  );
  assertValidMinigameReleaseDir(upgradeOutDir, "1.0.2", upgradeSymPath);
  assert.equal(fs.readFileSync(path.join(upgradeOutDir, "keep.txt"), "utf8"), "keep-unrelated-file");
  assert.equal(fs.readFileSync(path.join(upgradeOutDir, "patch.windows.pck"), "utf8"), "keep-windows-patch");

  const scoresAfterUpgrade = runSingleDirVmProbe(proj, env, upgradeOutRel, "build/_saved_v101_vendor");
  assert.deepEqual(scoresAfterUpgrade, { single: 46, split: 46 }, "同目录成功升级后，真实 VM 单包与复用首版 vendor 分包均须返回 46");

  // 合法同版本重建（1.0.2 -> 1.0.2）
  runUnpackedCli(
    proj,
    ["hotupdate-build", "--project", proj, "--target", "minigame", "--version", "1.0.2", "--out", upgradeOutRel, "--out-sym", upgradeSymRel],
    env,
    true,
  );
  assertValidMinigameReleaseDir(upgradeOutDir, "1.0.2", upgradeSymPath);
  assert.equal(fs.readFileSync(path.join(upgradeOutDir, "keep.txt"), "utf8"), "keep-unrelated-file");
  assert.equal(fs.readFileSync(path.join(upgradeOutDir, "patch.windows.pck"), "utf8"), "keep-windows-patch");

  return {
    controlsPassed: ["default", "sibling"],
    conflictsRejectedAndPreserved: conflictCases.map((c) => c.name),
    parentAliasTested: aliasCaseTested,
    controllableWriteFailureRolledBack: true,
    unrelatedSentinelAndWindowsFilesPreserved: true,
    vmScoresAfterFailedWrite: scoresAfterFailedWrite,
    vmScoresAfterInPlaceUpgrade: scoresAfterUpgrade,
    sameVersionRebuildPassed: true,
  };
}

function runDualVmChildProbe(projectDir, env) {
  const runner = [
    'const assert = require("node:assert/strict");',
    'const fs = require("node:fs");',
    'const zlib = require("node:zlib");',
    'const { MiniGameDualHotUpdateVm } = require("./libs/godottsx/mini-game-host/shared-sdk/hotupdate-wasm-client.js");',
    'const read = (version, file) => fs.readFileSync("build/hotupdate/" + version + "/" + file);',
    "async function runMode(split) {",
    '  const wasmSource = zlib.brotliDecompressSync(read("1.0.1", "godottsx_hotupdate_vm.wasm.br"));',
    "  const runtime = await MiniGameDualHotUpdateVm.instantiate({ wasmSource, preferColocated: false });",
    "  try {",
    '    runtime.setMasterKey(Buffer.from(process.env.GODOTTSX_RELEASE_KEY, "hex"));',
    '    if (split) runtime.loadVendorJseBundle(read("1.0.1", "godottsx.vendor.jse"));',
    "    const scores = [];",
    '    for (const version of ["1.0.1", "1.0.2"]) {',
    '      runtime.loadJseBundle(read(version, split ? "godottsx.logic.jse" : "godottsx.minigame.jse"));',
    '      const instance = runtime.instantiateClass("DeliveryActor", 10 + scores.length, {});',
    '      scores.push(runtime.callInstanceMethod(instance, "readScore", []));',
    "    }",
    "    assert.deepEqual(scores, [22, 46]);",
    "    return scores;",
    "  } finally {",
    "    runtime.dispose();",
    "  }",
    "}",
    "(async () => console.log(JSON.stringify({ single: await runMode(false), split: await runMode(true) })))()",
    "  .catch((err) => { console.error(err); process.exitCode = 1; });",
  ].join("\n");

  const res = childProcess.spawnSync(process.execPath, ["-e", runner], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  if (res.error) throw res.error;
  assert.equal(res.status, 0, `独立热更新双版本 VM 加载失败：\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim().split(/\r?\n/).pop());
  assert.deepEqual(parsed, { single: [22, 46], split: [22, 46] });
  return parsed;
}

function verifyStandaloneTvmCompilerMetadataSuite(tmpRoot, projectDir, env) {
  const unpackedRoot = path.join(projectDir, "libs", "godottsx");
  const webModelPath = path.join(
    unpackedRoot,
    "mini-game-host",
    "shared-sdk",
    "generated",
    "godot-typed-object-model.manifest.json",
  );
  const tvmIndexPath = path.join(
    unpackedRoot,
    "prebuilt",
    "sdk",
    "godot-tvm-object-model.index.json.br",
  );
  assert.ok(fs.existsSync(webModelPath), "独立工具链缺少运行期预处理对象模型清单");
  assert.ok(fs.existsSync(tvmIndexPath), "独立工具链缺少独立 TVM 编译器紧凑对象模型索引");
  const webModelBytes = fs.statSync(webModelPath).size;
  const tvmIndexBytes = fs.statSync(tvmIndexPath).size;
  assert.ok(webModelBytes > 1000 && webModelBytes < 512 * 1024, `运行期预处理对象模型清单必须小于 512 KiB：${webModelBytes}`);
  assert.ok(tvmIndexBytes > 1000 && tvmIndexBytes < 512 * 1024, `独立 TVM 对象模型索引必须小于 512 KiB：${tvmIndexBytes}`);

  // 确认运行期预处理清单仍保留 packedArray 语义（不膨胀成完整 14MB 清单）
  const webModelJson = JSON.parse(fs.readFileSync(webModelPath, "utf8"));
  assert.ok(webModelJson && webModelJson.classes && webModelJson.classes.Node3D, "运行期清单应保留 Node3D 基础条目");

  // 在独立子进程中仅从解包工具链加载编译器，严禁触碰仓库源码，实测 Node3D.rotateY / 属性读写 / Node2D.rotate 正控与已有动态调用回退
  const probeProj = path.join(tmpRoot, "07 独立 TVM 元数据探针工程");
  fs.mkdirSync(path.join(probeProj, "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(probeProj, "scripts", "TvmStandaloneMetaProbe.ts"),
    [
      'import { gdclass, GodotBehaviour, Node2D, Node3D, Timer, Vector3 } from "godottsx/godot";',
      "",
      '@gdclass({ name: "TvmRotateAndPropActor", base: "Node3D" })',
      "export class TvmRotateAndPropActor extends GodotBehaviour<Node3D> {",
      "  private speed: number = 1.5;",
      "  _process(delta: number): void {",
      "    this.owner.rotateY(delta * this.speed);",
      "    const wasVisible: boolean = this.owner.visible;",
      "    this.owner.visible = wasVisible;",
      "    const p: Vector3 = this.owner.position;",
      "    this.owner.position = new Vector3(p.x + delta, p.y, p.z);",
      "  }",
      "}",
      "",
      '@gdclass({ name: "TvmControlRotate2D", base: "Node2D" })',
      "export class TvmControlRotate2D extends GodotBehaviour<Node2D> {",
      "  _process(delta: number): void {",
      "    this.owner.rotate(delta);",
      "  }",
      "}",
      "",
      '@gdclass({ name: "TvmFallbackActor", base: "Timer" })',
      "export class TvmFallbackActor extends GodotBehaviour<Timer> {",
      "  _process(_delta: number): void {",
      '    this.owner.emitSignal("timeout");',
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  const probeScript = [
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const unpackedRoot = process.argv[1];',
    'const probeProj = process.argv[2];',
    'const { compileProjectTypedTsBytecode } = require(path.join(unpackedRoot, "tools", "godottsx-hotupdate", "compile-typed-ts-bytecode.cjs"));',
    'const sourceText = fs.readFileSync(path.join(probeProj, "scripts", "TvmStandaloneMetaProbe.ts"), "utf8");',
    'const res = compileProjectTypedTsBytecode({',
    '  repoRoot: unpackedRoot,',
    '  tsFiles: [{ relPath: "scripts/TvmStandaloneMetaProbe.ts", sourceText }],',
    '});',
    'const loaded = Object.keys(require.cache);',
    'const fns = (res.symbolMapFunctions || []).map((f) => ({ symbol: f.symbol, funcId: f.funcId, pcCount: Array.isArray(f.pcMap) ? f.pcMap.length : 0 }));',
    'console.log(JSON.stringify({',
    '  hasTypedVmFunctions: Boolean(res.hasTypedVmFunctions),',
    '  binaryPayloadBytes: res.binaryPayload ? res.binaryPayload.length : 0,',
    '  godotMembersCount: Array.isArray(res.godotMembers) ? res.godotMembers.length : 0,',
    '  compiledCount: fns.length,',
    '  functions: fns,',
    '  fallbackWarnings: (res.hotspotDiagnostics && res.hotspotDiagnostics.fallbackWarnings) || [],',
    '  loaded,',
    '}));',
  ].join("\n");

  const runRes = childProcess.spawnSync(process.execPath, ["-e", probeScript, unpackedRoot, probeProj], {
    cwd: probeProj,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(runRes.status, 0, `独立 TVM 元数据探针执行失败：\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`);
  const parsed = JSON.parse(runRes.stdout.trim());
  const expectedRoot = normPath(unpackedRoot);
  const repoNorm = normPath(repoRoot);
  for (const modPath of parsed.loaded) {
    const normalized = normPath(modPath);
    assert.ok(normalized.startsWith(`${expectedRoot}/`), `独立 TVM 探针检测到越界模块：${modPath}`);
    assert.ok(!normalized.startsWith(`${repoNorm}/`), `独立 TVM 探针检测到回退源码仓：${modPath}`);
  }

  assert.equal(parsed.hasTypedVmFunctions, true);
  assert.ok(parsed.binaryPayloadBytes > 0, "期望产出非空 TVM 字节码");
  assert.ok(parsed.godotMembersCount >= 4, `期望解析至少 4 个 Godot 方法/属性成员，实际 ${parsed.godotMembersCount}`);
  const rotateFn = parsed.functions.find((f) => String(f.symbol || "").includes("TvmRotateAndPropActor._process"));
  const rotate2dFn = parsed.functions.find((f) => String(f.symbol || "").includes("TvmControlRotate2D._process"));
  assert.ok(rotateFn && typeof rotateFn.funcId === "number" && rotateFn.funcId >= 0, `期望 Node3D.rotateY 与属性读写编译入 TVM 槽位，实际：${JSON.stringify(parsed.functions)}`);
  assert.ok(rotate2dFn && typeof rotate2dFn.funcId === "number" && rotate2dFn.funcId >= 0, `期望 Node2D.rotate 编译入 TVM 槽位，实际：${JSON.stringify(parsed.functions)}`);
  const fallbackFn = parsed.functions.find((f) => String(f.symbol || "").includes("TvmFallbackActor._process"));
  assert.equal(fallbackFn, undefined, `不支持的 emitSignal 应回退 Tier-1 而非编译入 TVM：${JSON.stringify(parsed.functions)}`);

  // 负控：当 toolchain-manifest.json 声明了独立 TVM 索引时，索引缺失、破损、被替换为空 classes 或另一份合法索引均必须清晰失败
  for (const mode of ["missing", "corrupt", "empty_classes", "swapped_index"]) {
    const mutRoot = path.join(tmpRoot, `07_mut_tvm_index_${mode}`);
    fs.cpSync(unpackedRoot, mutRoot, { recursive: true });
    const mutIndex = path.join(mutRoot, "prebuilt", "sdk", "godot-tvm-object-model.index.json.br");
    if (mode === "missing") {
      fs.rmSync(mutIndex, { force: true });
    } else if (mode === "corrupt") {
      fs.writeFileSync(mutIndex, Buffer.from("NOT_A_VALID_BROTLI_STREAM", "utf8"));
    } else if (mode === "empty_classes") {
      fs.writeFileSync(mutIndex, zlib.brotliCompressSync(Buffer.from(JSON.stringify({ schemaVersion: 1, classes: {} }), "utf8")));
    } else if (mode === "swapped_index") {
      const otherPayload = {
        schemaVersion: 1,
        classes: { Node2D: { classId: 1, methods: {} } },
      };
      fs.writeFileSync(mutIndex, zlib.brotliCompressSync(Buffer.from(JSON.stringify(otherPayload), "utf8")));
    }
    const failRes = childProcess.spawnSync(process.execPath, ["-e", probeScript, mutRoot, probeProj], {
      cwd: probeProj,
      env,
      encoding: "utf8",
      timeout: 60000,
    });
    assert.notEqual(failRes.status, 0, `已声明索引 ${mode} 时必须报错退出，禁止静默退回或接受替换件`);
    assert.match(failRes.stderr || "", /TVM 对象模型索引/);
  }

  // 兼容控制：旧版工具链（toolchain-manifest.json 未声明 standaloneTvmModelIndex 且无索引文件）仍可平滑回退读取 manifest.json
  const legacyRoot = path.join(tmpRoot, "07_legacy_no_tvm_index");
  fs.cpSync(unpackedRoot, legacyRoot, { recursive: true });
  fs.rmSync(path.join(legacyRoot, "prebuilt", "sdk", "godot-tvm-object-model.index.json.br"), { force: true });
  const legacyManifestPath = path.join(legacyRoot, "prebuilt", "toolchain-manifest.json");
  const legacyManifest = JSON.parse(fs.readFileSync(legacyManifestPath, "utf8"));
  if (legacyManifest.webExportTools && legacyManifest.webExportTools.categories) {
    delete legacyManifest.webExportTools.categories.standaloneTvmModelIndex;
  }
  fs.writeFileSync(legacyManifestPath, `${JSON.stringify(legacyManifest, null, 2)}\n`, "utf8");
  const legacyRes = childProcess.spawnSync(process.execPath, ["-e", probeScript, legacyRoot, probeProj], {
    cwd: probeProj,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(legacyRes.status, 0, `旧版工具链无声明时应允许兼容回退：\n${legacyRes.stderr}`);

  return {
    webModelBytes,
    tvmIndexBytes,
    binaryPayloadBytes: parsed.binaryPayloadBytes,
    godotMembersCount: parsed.godotMembersCount,
    rotateAndPropCompiledFuncId: rotateFn.funcId,
    rotate2dCompiledFuncId: rotate2dFn.funcId,
    fallbackWarningCount: parsed.fallbackWarnings.length,
    unsupportedCallFellBack: true,
    missingIndexRejected: true,
    corruptIndexRejected: true,
    emptyClassesRejected: true,
    swappedIndexRejected: true,
    legacyFallbackCompatible: true,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r2a 独立热更新 "));
  const replacements = [
    [tmpRoot, "<STANDALONE_HOTUPDATE_TEMP>"],
    [repoRoot, "<REPO_ROOT>"],
  ];

  const report = {
    ok: false,
    nodeVersion: process.version,
    archiveAndLicenseChecks: {},
    releaseDirGateChecks: {},
    moduleResolutionIsolation: {},
    closedLoopHotUpdate: {},
    symbolicateChecks: {},
    negativeControls: {},
    scopeBoundaryNote:
      "本回归在本地隔离 Node 进程中使用随包运行客户端与真实解压的 godottsx_hotupdate_vm.wasm.br 验证双版本热更新闭环，不等价于真实微信/抖音客户端宿主运行。",
  };

  try {
    // 1. 准备或复用发行归档
    let addonZipPath;
    let toolchainTarPath;
    if (options.archiveDir) {
      addonZipPath = path.join(options.archiveDir, "godottsx-addon.zip");
      toolchainTarPath = path.join(options.archiveDir, "godottsx-toolchain.tar.gz");
      assert.ok(fs.existsSync(addonZipPath), `缺少插件归档：${addonZipPath}`);
      assert.ok(fs.existsSync(toolchainTarPath), `缺少工具链归档：${toolchainTarPath}`);
    } else {
      const distDir = path.join(tmpRoot, "dist 发行产物");
      const pkg = packageGodotAddon(["--out", distDir, "--version", options.version]);
      assert.equal(pkg.ok, true);
      addonZipPath = pkg.addonZipPath;
      toolchainTarPath = pkg.toolchainTarPath;
    }

    // 校验插件包完全轻量且无 WASM，工具链精确通过热更新 WASM 策略与许可检查
    const addonEntries = readZipEntries(addonZipPath);
    assert.ok(!addonEntries.some((e) => /\.(dll|so|dylib|wasm|key|pem)$/i.test(e.name)), "轻量插件包不得包含 WASM 或原生二进制");

    const policy = verifyToolchainHotUpdateWasmPolicy(toolchainTarPath, {
      requireHotUpdateAssets: true,
      repoRoot,
    });
    assert.equal(policy.ok, true);
    assert.equal(policy.mode, "hotupdate-verified");

    const tarFiles = readTarGzFilesInMemory(toolchainTarPath);
    const byName = new Map(tarFiles.map((f) => [f.name, f.data]));
    for (const relScript of STANDALONE_HOTUPDATE_SCRIPT_FILES) {
      assert.ok(byName.has(`libs/godottsx/${relScript}`), `工具链缺少热更新脚本：${relScript}`);
    }
    assert.equal(byName.has("libs/godottsx/tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs"), false, "不得打入源码构建脚本 build-hotupdate-wasm-vm.cjs");
    assert.equal(byName.has(`libs/godottsx/${HOTUPDATE_TOOLCHAIN_WASM_VM_RAW_REL}`), false, "不得打入未压缩 godottsx_hotupdate_vm.wasm");

    // 核验 QuickJS-ng 完整 MIT 许可与第三方声明
    const qjsLicenseEntry = `libs/godottsx/${QUICKJS_NG_LICENSE_DST_REL}`;
    const noticesEntry = "libs/godottsx/THIRD_PARTY_NOTICES.md";
    assert.ok(byName.has(qjsLicenseEntry), `工具链缺少 QuickJS-ng 许可：${qjsLicenseEntry}`);
    assert.ok(byName.has(noticesEntry), `工具链缺少 THIRD_PARTY_NOTICES.md`);
    const normalizeLf = (buf) => buf.toString("utf8").replace(/\r\n/g, "\n");
    assert.equal(
      normalizeLf(byName.get(qjsLicenseEntry)),
      normalizeLf(fs.readFileSync(path.join(repoRoot, "native/godottsx_runtime/third_party/quickjs-ng/LICENSE"))),
      "工具链内 QuickJS-ng 许可正文必须与受控源文件一致（兼容 LF/CRLF 检出差异）",
    );
    assert.match(byName.get(noticesEntry).toString("utf8"), /QuickJS-ng[\s\S]*0\.15\.0[\s\S]*MIT/);

    // 核验打包后的 godottsx-bundle-crypto.cjs 与 toolchain-manifest.json 不含本机固定盘符路径
    const cryptoJsText = byName.get("libs/godottsx/tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs").toString("utf8");
    assert.equal(/(?<![A-Za-z0-9])[A-Za-z]:[/\\]/.test(cryptoJsText), false, "独立工具链内的 godottsx-bundle-crypto.cjs 不得包含本机盘符路径");
    const tcManifestRaw = byName.get("libs/godottsx/prebuilt/toolchain-manifest.json").toString("utf8");
    assert.equal(/(?<![A-Za-z0-9])[A-Za-z]:[/\\]/.test(tcManifestRaw), false, "toolchain-manifest.json 不得包含本机盘符路径");
    const tcManifest = JSON.parse(tcManifestRaw);
    assert.ok(tcManifest.licenseFiles.includes(QUICKJS_NG_LICENSE_DST_REL));
    assert.ok(tcManifest.licenseFiles.includes("THIRD_PARTY_NOTICES.md"));
    assert.ok(tcManifest.hotUpdateTools && tcManifest.hotUpdateTools.wasmAssets);

    report.archiveAndLicenseChecks = {
      toolchainBytes: fs.statSync(toolchainTarPath).size,
      toolchainSha256: sha256File(toolchainTarPath),
      toolchainEntryCount: tarFiles.length,
      compilerBytes: policy.compiler.bytes,
      compilerSha256: policy.compiler.sha256,
      vmBrotliBytes: policy.vmBrotli.bytes,
      vmBrotliSha256: policy.vmBrotli.sha256,
      vmDecompressedBytes: policy.vmBrotli.decompressedBytes,
      vmDecompressedSha256: policy.vmBrotli.decompressedSha256,
      quickjsLicenseVerified: true,
      noDrivePathInBundleCrypto: true,
    };

    // 2. 直接验证 verifyReleaseDistributionDir 门禁正负控（含重算外层 SHA256SUMS.txt）
    const baseReleaseDir = prepareReleaseDirForGateTests(tmpRoot, addonZipPath, toolchainTarPath, options);
    report.releaseDirGateChecks = runReleaseDirGateChecks(tmpRoot, baseReleaseDir, tarFiles, options);

    // 3. 空白中文带空格隔离项目解压、模块解析隔离、双版本热更新构建、真实双模式 VM 运行与离线符号化
    const ephemeralHexKey = crypto.randomBytes(32).toString("hex");
    const env = buildIsolatedEnv(path.join(tmpRoot, "隔离环境 env"), ephemeralHexKey);
    const projectDir = path.join(tmpRoot, "01 独立热更新工程 Hot Update");
    fs.mkdirSync(projectDir, { recursive: true });
    extractZipToDir(addonZipPath, projectDir);
    extractTarGzToDir(toolchainTarPath, projectDir);

    fs.writeFileSync(
      path.join(projectDir, "project.godot"),
      'config_version=5\n[application]\nconfig/name="StandaloneHotUpdateProbe"\nrun/main_scene="res://main.tscn"\n',
      "utf8",
    );
    fs.writeFileSync(path.join(projectDir, "main.tscn"), '[gd_scene format=3]\n\n[node name="Main" type="Node"]\n', "utf8");

    const loadedModCount = verifyHotUpdateModuleResolutionIsolation(projectDir, env);
    report.moduleResolutionIsolation = { loadedCount: loadedModCount, allUnderUnpackedToolchain: true };

    runUnpackedCli(projectDir, ["init", "--from-editor", "--profile", "compact", "--project", projectDir], env, true);
    const actorPath = path.join(projectDir, "scripts", "DeliveryActor.ts");
    fs.mkdirSync(path.dirname(actorPath), { recursive: true });
    fs.writeFileSync(actorPath, ACTOR_SOURCE_TEMPLATE.replace(/VALUE/g, "17"), "utf8");
    runUnpackedCli(projectDir, ["bundle", "--project", projectDir, "--release"], env, true);
    assert.ok(fs.readFileSync(path.join(projectDir, "bundle", "entry.js"), "utf8").includes("DeliveryActor"));

    const versionManifests = {};
    const versionSymPaths = {};
    const unpackedVmBrPath = path.join(projectDir, "libs", "godottsx", HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL);
    const unpackedVmBrSha = sha256File(unpackedVmBrPath);

    for (const [ver, val] of [
      ["1.0.1", "17"],
      ["1.0.2", "41"],
    ]) {
      fs.writeFileSync(actorPath, ACTOR_SOURCE_TEMPLATE.replace(/VALUE/g, val), "utf8");
      const actorShaBefore = sha256File(actorPath);
      const buildRes = runUnpackedCli(
        projectDir,
        ["hotupdate-build", "--project", projectDir, "--target", "minigame", "--version", ver],
        env,
        true,
      );
      assert.equal(sha256File(actorPath), actorShaBefore, `热更新构建不得修改业务源码（${ver}）`);
      const summary = JSON.parse(buildRes.stdout.trim());
      assert.equal(summary.ok, true);
      assert.equal(summary.version, ver);
      assert.equal(summary.target, "minigame");

      const outDir = path.join(projectDir, "build", "hotupdate", ver);
      const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "hotupdate.minigame.manifest.json"), "utf8"));
      assert.equal(manifest.version, ver);
      assert.equal(manifest.target, "minigame");
      for (const [prefix, fileName] of [
        ["jse", "godottsx.minigame.jse"],
        ["vendor", "godottsx.vendor.jse"],
        ["logic", "godottsx.logic.jse"],
      ]) {
        const artifactPath = path.join(outDir, fileName);
        assert.equal(manifest[`${prefix}Url`], fileName);
        assert.equal(fs.statSync(artifactPath).size, manifest[`${prefix}Bytes`]);
        assert.ok(manifest[`${prefix}Bytes`] > 0);
        if (prefix !== "vendor") {
          assert.equal(sha256File(artifactPath), manifest[`${prefix}Sha256`]);
        }
      }
      assert.equal(sha256File(path.join(outDir, "godottsx_hotupdate_vm.wasm.br")), unpackedVmBrSha);
      const outFiles = walkFiles(outDir).map((p) => path.basename(p));
      assert.equal(
        outFiles.some((name) => /\.(key|sym\.json|ts|js|map|pem)$/i.test(name) || name === "qjs_compiler.wasm"),
        false,
        `热更新 CDN 输出目录不得混入私钥、符号表、源码或编译器：${outFiles.join(", ")}`,
      );

      const symPath = path.join(projectDir, ".godottsx", "symbols", `hotupdate-${ver}.jse.sym.json`);
      const symDoc = JSON.parse(fs.readFileSync(symPath, "utf8"));
      assert.equal(symDoc.version, ver);
      assert.equal(symDoc.jseSha256, manifest.jseSha256);
      assert.ok(Array.isArray(symDoc.modules) && symDoc.modules.some((m) => String(m.moduleId || "").includes("DeliveryActor")));
      assert.ok(Array.isArray(symDoc.functions) && symDoc.functions.length >= 1, `真实符号表应包含已编译的 Tier-2 @fast 函数（${ver}）`);

      versionManifests[ver] = manifest;
      versionSymPaths[ver] = symPath;
    }

    assert.ok(versionManifests["1.0.1"].vendorContentId);
    assert.equal(versionManifests["1.0.1"].vendorContentId, versionManifests["1.0.2"].vendorContentId, "仅改业务值时 vendorContentId 必须稳定不变");
    assert.notEqual(versionManifests["1.0.1"].logicSha256, versionManifests["1.0.2"].logicSha256, "修改业务值后 logicSha256 必须变化");

    const vmScores = runDualVmChildProbe(projectDir, env);
    report.closedLoopHotUpdate = {
      vendorContentIdStable: true,
      logicSha256Changed: true,
      v101Bytes: {
        jse: versionManifests["1.0.1"].jseBytes,
        vendor: versionManifests["1.0.1"].vendorBytes,
        logic: versionManifests["1.0.1"].logicBytes,
      },
      v102Bytes: {
        jse: versionManifests["1.0.2"].jseBytes,
        vendor: versionManifests["1.0.2"].vendorBytes,
        logic: versionManifests["1.0.2"].logicBytes,
      },
      vmScores,
    };

    // 4. 离线符号化验证：已知夹具 + 真实生成符号表
    const fixtureSymPath = path.join(tmpRoot, "offline.sym.json");
    fs.writeFileSync(
      fixtureSymPath,
      JSON.stringify({
        version: "1.0.1",
        functions: [{ funcId: 8, file: "scripts/Probe.ts", symbol: "Probe.run", pcMap: [{ pc: 1, line: 11, column: 4 }] }],
      }),
      "utf8",
    );
    const fixtureSymRun = runUnpackedCli(
      projectDir,
      ["symbolicate", "--sym", fixtureSymPath, "--error", "JB_TVM_TRAP:fn=8:pc=2"],
      env,
      true,
    );
    const fixtureFrame = JSON.parse(fixtureSymRun.stdout.trim()).frames[0];
    assert.equal(fixtureFrame.matched, true);
    assert.equal(fixtureFrame.file, "scripts/Probe.ts");
    assert.equal(fixtureFrame.symbol, "Probe.run");
    assert.equal(fixtureFrame.line, 11);
    assert.equal(fixtureFrame.column, 4);

    const realSymDoc = JSON.parse(fs.readFileSync(versionSymPaths["1.0.1"], "utf8"));
    const targetFn = realSymDoc.functions.find((f) => String(f.symbol || "").includes("computeTier2Bonus")) || realSymDoc.functions[0];
    assert.ok(targetFn && Array.isArray(targetFn.pcMap) && targetFn.pcMap.length > 0, "真实生成符号表应包含可用 pcMap");
    const samplePc = targetFn.pcMap[0];
    const realSymRun = runUnpackedCli(
      projectDir,
      ["symbolicate", "--sym", versionSymPaths["1.0.1"], "--error", `JB_TVM_TRAP:fn=${targetFn.funcId}:pc=${samplePc.pc}`],
      env,
      true,
    );
    const realFrame = JSON.parse(realSymRun.stdout.trim()).frames[0];
    assert.equal(realFrame.matched, true);
    assert.equal(realFrame.file, targetFn.file);
    assert.equal(realFrame.symbol, targetFn.symbol);
    assert.equal(realFrame.line, samplePc.line);
    assert.equal(realFrame.column, samplePc.column);

    report.symbolicateChecks = {
      knownFixtureMatched: true,
      realGeneratedSymbolMatched: true,
      realGeneratedTargetSymbol: realFrame.symbol,
      realGeneratedTargetFile: realFrame.file,
      realGeneratedLine: realFrame.line,
      realGeneratedColumn: realFrame.column,
    };

    // 5. 运行期缺件负控（在隔离克隆项目内执行，校验已有有效输出与输入不受破坏，且不发布不完整清单）
    const runMissingArtifactClone = (label, setupFn, cliArgs, expectedDiagPattern, targetOutRel) => {
      const cloneDir = path.join(tmpRoot, `02_neg_${label}`);
      fs.cpSync(projectDir, cloneDir, { recursive: true });
      const existingValidManifest = path.join(cloneDir, "build", "hotupdate", "1.0.1", "hotupdate.minigame.manifest.json");
      const existingValidJse = path.join(cloneDir, "build", "hotupdate", "1.0.1", "godottsx.minigame.jse");
      const existingSource = path.join(cloneDir, "scripts", "DeliveryActor.ts");
      const existingManifestSha = sha256File(existingValidManifest);
      const existingJseSha = sha256File(existingValidJse);
      const existingSourceSha = sha256File(existingSource);

      let sentinelPath = "";
      let sentinelToken = "";
      if (targetOutRel) {
        const targetOutDir = path.join(cloneDir, targetOutRel);
        fs.mkdirSync(targetOutDir, { recursive: true });
        sentinelPath = path.join(targetOutDir, "keep-sentinel.txt");
        sentinelToken = `keep:${label}`;
        fs.writeFileSync(sentinelPath, sentinelToken, "utf8");
      }

      setupFn(cloneDir);
      const failRes = runUnpackedCli(cloneDir, cliArgs.map((a) => a.replace("__CLONE__", cloneDir)), env, false);
      assert.notEqual(failRes.exitCode, 0, `负控 ${label} 必须失败退出非零`);
      assert.match(`${failRes.stdout}\n${failRes.stderr}`, expectedDiagPattern, `负控 ${label} 诊断原因不准确`);
      assert.equal(sha256File(existingValidManifest), existingManifestSha, `负控 ${label} 不得破坏已有有效清单`);
      assert.equal(sha256File(existingValidJse), existingJseSha, `负控 ${label} 不得破坏已有有效包`);
      assert.equal(sha256File(existingSource), existingSourceSha, `负控 ${label} 不得修改业务源码`);
      if (targetOutRel) {
        assert.equal(fs.readFileSync(sentinelPath, "utf8"), sentinelToken, `负控 ${label} 不得清除目标目录既有哨兵`);
        assert.equal(
          fs.existsSync(path.join(cloneDir, targetOutRel, "hotupdate.minigame.manifest.json")),
          false,
          `负控 ${label} 失败时不得写入不完整 hotupdate.minigame.manifest.json`,
        );
      }
    };

    runMissingArtifactClone(
      "missing_qjs_compiler",
      (cloneDir) => fs.rmSync(path.join(cloneDir, "libs", "godottsx", HOTUPDATE_TOOLCHAIN_WASM_COMPILER_REL), { force: true }),
      ["hotupdate-build", "--project", "__CLONE__", "--target", "minigame", "--version", "1.0.3", "--out", "build/hotupdate/1.0.3"],
      /qjs_compiler\.wasm/,
      "build/hotupdate/1.0.3",
    );

    runMissingArtifactClone(
      "missing_runtime_vm",
      (cloneDir) => fs.rmSync(path.join(cloneDir, "libs", "godottsx", HOTUPDATE_TOOLCHAIN_WASM_VM_BR_REL), { force: true }),
      ["hotupdate-build", "--project", "__CLONE__", "--target", "minigame", "--version", "1.0.3", "--out", "build/hotupdate/1.0.3"],
      /godottsx_hotupdate_vm\.wasm\.br/,
      "build/hotupdate/1.0.3",
    );

    runMissingArtifactClone(
      "missing_symbolicate_module",
      (cloneDir) => fs.rmSync(path.join(cloneDir, "libs", "godottsx", "tools", "godottsx-hotupdate", "symbolicate-hotupdate-error.cjs"), { force: true }),
      ["symbolicate", "--sym", fixtureSymPath, "--error", "JB_TVM_TRAP:fn=8:pc=2"],
      /symbolicate-hotupdate-error\.cjs/,
      "",
    );

    report.negativeControls = {
      missingCompilerRejectedAndPreservedOutputs: true,
      missingRuntimeVmRejectedWithoutIncompleteManifest: true,
      missingSymbolicateModuleRejected: true,
    };

    // 6. 输出路径隔离、可控写入失败回滚保旧、真实 VM 旧版复验与同目录升级/重建回归
    const outputIsolationReport = runOutputIsolationAndRollbackSuite(tmpRoot, projectDir, env);
    report.outputIsolationAndRollback = outputIsolationReport;

    // 7. 独立工具链 TVM 编译器对象模型元数据等价性、Node3D.rotateY/属性读写正控与不支持语法回退验证
    const tvmMetadataReport = verifyStandaloneTvmCompilerMetadataSuite(tmpRoot, projectDir, env);
    report.standaloneTvmCompilerMetadata = tvmMetadataReport;

    report.ok = true;
    const sanitized = sanitizeDeep(report, replacements);
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, `${JSON.stringify(sanitized, null, 2)}\n`, "utf8");
    }
    console.log(
      `[PASS] 独立发行脱仓小游戏热更新与离线符号化回归通过（scores=${JSON.stringify(vmScores)}，gateNegatives=8/8，runtimeNegatives=3/3，outputIsolation=${outputIsolationReport.conflictsRejectedAndPreserved.length}冲突+可控回滚[22->46]）。`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
