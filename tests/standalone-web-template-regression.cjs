#!/usr/bin/env node
"use strict";

// 独立 Web 静态单 Wasm 模板分发、受管预设选择、旧包兼容、坏包防污染、用户配置保留与多预设解析专项回归。
// 支持 --archive-dir / --runtime-mirror-dir / --side / --version / --report-json / --skip-godot。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { packageGodotAddon } = require("../tools/package-godot-addon/package-godot-addon.cjs");
const {
  PLATFORM_ARCHIVES,
  PROJECT_PLATFORM_SENTINEL_FILES,
  detectHostDesktopPlatform,
} = require("../tools/native-runtime-build-toolchain/download-runtime-binaries.cjs");
const {
  WEB_PROVENANCE_REL,
  WEB_SIDE_REL,
  WEB_TEMPLATE_REL,
  packageWebRuntimeArchive,
  verifyMergedAllPlatformsArchive,
  verifyReleaseDistributionDir,
  verifyWebRuntimeArchive,
} = require("../tools/native-runtime-build-toolchain/package-web-runtime.cjs");
const {
  MANAGED_WEB_OPTIONS_MARKER,
  MANAGED_WEB_OPTIONS_MARKER_LEGACY,
  MANAGED_WEB_OPTIONS_MARKER_STATIC,
  MANAGED_WEB_PRESET_MARKER,
  REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  REQUIRED_FAST_TYPED_ABI_EXPORTS,
  REQUIRED_TYPED_ABI_EXPORTS,
  STATIC_WEB_TEMPLATE_REL_PATH,
  STATIC_WEB_TEMPLATE_RES_PATH,
  readZipEntriesStrict,
  validateProjectWebStaticTemplateZip,
} = require("../tools/godottsx-cli/web-export-preset.cjs");
const { resolveWebExportPresetFromText } = require("./run-godot-web-export.cjs");

const repoRoot = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    runtimeMirrorDir: "",
    sidePath: "",
    godotBin: "",
    requireGodot: false,
    version: "v0.2.0-rc.web",
    reportJson: "",
    skipGodot: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--archive-dir" && argv[i + 1]) options.archiveDir = path.resolve(argv[++i]);
    else if (a.startsWith("--archive-dir=")) options.archiveDir = path.resolve(a.slice("--archive-dir=".length));
    else if (a === "--runtime-mirror-dir" && argv[i + 1]) options.runtimeMirrorDir = path.resolve(argv[++i]);
    else if (a.startsWith("--runtime-mirror-dir=")) options.runtimeMirrorDir = path.resolve(a.slice("--runtime-mirror-dir=".length));
    else if (a === "--side" && argv[i + 1]) options.sidePath = path.resolve(argv[++i]);
    else if (a.startsWith("--side=")) options.sidePath = path.resolve(a.slice("--side=".length));
    else if (a === "--godot" && argv[i + 1]) options.godotBin = path.resolve(argv[++i]);
    else if (a.startsWith("--godot=")) options.godotBin = path.resolve(a.slice("--godot=".length));
    else if (a === "--require-godot") options.requireGodot = true;
    else if (a === "--version" && argv[i + 1]) options.version = String(argv[++i]).trim();
    else if (a.startsWith("--version=")) options.version = a.slice("--version=".length).trim();
    else if (a === "--report-json" && argv[i + 1]) options.reportJson = path.resolve(argv[++i]);
    else if (a.startsWith("--report-json=")) options.reportJson = path.resolve(a.slice("--report-json=".length));
    else if (a === "--skip-godot") options.skipGodot = true;
  }
  return options;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function normPath(p) {
  const s = path.resolve(p).replace(/\\/g, "/");
  return process.platform === "win32" ? s.toLowerCase() : s;
}

function encodeUleb128(value) {
  const out = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
  } while (v !== 0);
  return Buffer.from(out);
}

function buildWasmSection(sectionId, payload) {
  return Buffer.concat([Buffer.from([sectionId]), encodeUleb128(payload.length), payload]);
}

// 构造合法最小 WebAssembly 二进制模块（用于负控验证缺同址导出与诊断导出拒绝）
function buildSyntheticWasmWithExports(exportNames) {
  const magic = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  // Type section: 1 function type () -> ()
  const typeSection = buildWasmSection(1, Buffer.from([0x01, 0x60, 0x00, 0x00]));
  // Function section: 1 function using type 0
  const funcSection = buildWasmSection(3, Buffer.from([0x01, 0x00]));
  // Export section: export function 0 under each requested name
  const exportParts = [encodeUleb128(exportNames.length)];
  for (const name of exportNames) {
    const nb = Buffer.from(name, "utf8");
    exportParts.push(encodeUleb128(nb.length), nb, Buffer.from([0x00, 0x00]));
  }
  const exportSection = buildWasmSection(7, Buffer.concat(exportParts));
  // Code section: 1 empty function body (0 locals, end)
  const codeSection = buildWasmSection(10, Buffer.from([0x01, 0x02, 0x00, 0x0b]));
  return Buffer.concat([magic, typeSection, funcSection, exportSection, codeSection]);
}

function computeCrc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const crc = computeCrc32(rawBuf);
    const comp = zlib.deflateRawSync(rawBuf, { level: 6 });
    const useStore = comp.length >= rawBuf.length;
    const body = useStore ? rawBuf : comp;
    const method = useStore ? 0 : 8;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cd, eocd]);
}

function readZipEntriesSimple(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, `无效 ZIP：${zipPath}`);
  const count = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const raw = buf.subarray(localOffset + 30 + lNameLen + lExtraLen, localOffset + 30 + lNameLen + lExtraLen + compSize);
    entries.push({ name, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw) });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipToDir(zipPath, destDir) {
  for (const entry of readZipEntriesSimple(zipPath)) {
    const dst = path.join(destDir, entry.name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, entry.data);
  }
}

function extractTarGzToDir(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", tarPath, "-C", destDir], { cwd: destDir, encoding: "utf8" });
  assert.equal(res.status, 0, `解压 tar.gz 失败：${res.stderr}`);
}

function packDirToTarGz(stageDir, outTarPath) {
  fs.mkdirSync(path.dirname(outTarPath), { recursive: true });
  const res = childProcess.spawnSync("tar", ["-czf", outTarPath, "-C", stageDir, "."], { encoding: "utf8" });
  assert.equal(res.status, 0, `打包 tar.gz 失败：${res.stderr}`);
}

function buildIsolatedEnv(cacheDir, homeDir) {
  const env = { ...process.env };
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  delete env.GODOTTSX_BINARY_MIRROR_URL;
  delete env.GODOTTSX_RELEASE_TAG;
  delete env.GODOTTSX_OFFICIAL_GODOT_BIN;
  delete env.npm_config_prefix;
  env.GODOTTSX_CACHE_DIR = cacheDir;
  env.USERPROFILE = homeDir;
  env.HOME = homeDir;
  return env;
}

function createBlankProject(projectDir, name) {
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${name}"`,
      "",
      "[editor_plugins]",
      'enabled=PackedStringArray("res://addons/other_plugin/plugin.cfg")',
      "",
    ].join("\n"),
    "utf8",
  );
}

function runUnpackedCli(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `缺少独立 CLI：${cliPath}`);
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
  return { exitCode: res.status, stdout: res.stdout || "", stderr: res.stderr || "", cliPath };
}

function runUnpackedCliAsync(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `缺少独立 CLI：${cliPath}`);
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(process.execPath, [cliPath, ...args], {
      cwd: projectDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out = [];
    const err = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`独立 CLI 超时：${args.join(" ")}`));
    }, 180000);
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      try {
        if (expectOk) {
          assert.equal(code, 0, `独立 CLI 失败 (exit=${code}): ${args.join(" ")}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
        }
        resolve({ exitCode: code, stdout, stderr, cliPath });
      } catch (e) {
        reject(e);
      }
    });
  });
}

function parseJsonStdout(runRes, label) {
  try {
    return JSON.parse(runRes.stdout.trim());
  } catch (err) {
    throw new Error(`${label} 非 JSON 输出：${err.message}\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`);
  }
}

async function startMirrorServer(mirrorDir) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const rawPath = String(req.url || "/").split("?")[0];
    requests.push(rawPath);
    const cleanName = path.basename(decodeURIComponent(rawPath));
    const fullPath = path.join(mirrorDir, cleanName);
    if (!cleanName || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    const data = fs.readFileSync(fullPath);
    res.writeHead(200, {
      "content-type": cleanName.endsWith(".txt") ? "text/plain" : "application/gzip",
      "content-length": data.length,
    });
    res.end(data);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function findGodotBin(explicitBin = "") {
  const candidates = [
    explicitBin,
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
    path.join(repoRoot, ".tools/godot/Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function buildCustomHtmlUserStaticTemplateZip(sourceTemplateZipPath, outZipPath) {
  const entries = readZipEntriesSimple(sourceTemplateZipPath).map((entry) => {
    if (entry.name === "godot.html") {
      return {
        name: entry.name,
        data: Buffer.concat([entry.data, Buffer.from('\n<meta name="godottsx-user-custom" content="preserve">\n', "utf8")]),
      };
    }
    return entry;
  });
  const buf = buildZipBuffer(entries);
  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  fs.writeFileSync(outZipPath, buf);
  // 必须通过完整静态模板校验，确保不是靠坏文件触发拒绝
  validateProjectWebStaticTemplateZip(outZipPath);
  return outZipPath;
}

function runMultiPresetUnitTests() {
  // 正控 1: Windows 在前、Web 在后
  const winFirstWebSecond = [
    "[preset.0]",
    'name="Windows Desktop"',
    'platform="Windows Desktop"',
    "[preset.0.options]",
    'custom_template/release=""',
    "",
    "[preset.1]",
    'name="Web"',
    'platform="Web"',
    "[preset.1.options]",
    'custom_template/debug=""',
    'custom_template/release="res://export_templates/web_nothreads_release.zip"',
    "variant/extensions_support=false",
    "variant/thread_support=false",
  ].join("\n");
  const r1 = resolveWebExportPresetFromText(winFirstWebSecond);
  assert.equal(r1.presetIndex, "1");
  assert.equal(r1.expectStaticSingleWasm, true);
  assert.equal(r1.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);

  // 正控 2: 第二个 Web 预设（前面有其他名称 Web 预设，不能误读前面 options）
  const secondWebPreset = [
    "[preset.0]",
    'name="Windows"',
    'platform="Windows Desktop"',
    "[preset.0.options]",
    'custom_template/release=""',
    "[preset.1]",
    'name="Web Custom"',
    'platform="Web"',
    "[preset.1.options]",
    'custom_template/release="res://custom/other.zip"',
    "variant/extensions_support=true",
    "[preset.2]",
    'name="Web"',
    'platform="Web"',
    "[preset.2.options]",
    'custom_template/release="res://export_templates/web_nothreads_release.zip"',
    "variant/extensions_support=false",
    "variant/thread_support=false",
  ].join("\n");
  const r2 = resolveWebExportPresetFromText(secondWebPreset);
  assert.equal(r2.presetIndex, "2");
  assert.equal(r2.expectStaticSingleWasm, true);
  assert.equal(r2.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);

  // 正控 3: BOM + CRLF + 等号空格 + 注释
  const crlfSpaced =
    "\uFEFF" +
    [
      "; top comment",
      "  [preset.0]  ",
      '  name = "Windows"  ',
      '  platform = "Windows Desktop"  ',
      "[preset.0.options]",
      'custom_template/release = ""',
      "[preset.1]",
      "; godottsx-managed-web-preset=v1",
      '  name = "Web"  ',
      '  platform = "Web"  ',
      "[preset.1.options]",
      "; godottsx-managed-web-options=v1",
      '  custom_template/release = "res://export_templates/web_nothreads_release.zip"  ',
      "  variant/extensions_support = false  ",
      "  variant/thread_support = false  ",
    ].join("\r\n") +
    "\r\n";
  const r3 = resolveWebExportPresetFromText(crlfSpaced);
  assert.equal(r3.presetIndex, "1");
  assert.equal(r3.expectStaticSingleWasm, true);
  assert.equal(r3.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
  assert.equal(r3.hasManagedMarker, true);

  // 正控 4: Lite 模板路径仍受支持
  const litePreset = [
    "[preset.0]",
    'name="Web"',
    'platform="Web"',
    "[preset.0.options]",
    'custom_template/release="res://export_templates/web_nothreads_release_2d_lite.zip"',
    "variant/extensions_support=false",
  ].join("\n");
  const r4 = resolveWebExportPresetFromText(litePreset);
  assert.equal(r4.expectStaticSingleWasm, true);
  assert.equal(r4.customTemplateRelease, "res://export_templates/web_nothreads_release_2d_lite.zip");

  // 正控 5: dlink 原路径仍受支持（空模板与自定义 dlink 模板）
  const dlinkPreset = [
    "[preset.0]",
    'name="Windows"',
    'platform="Windows Desktop"',
    "[preset.0.options]",
    "variant/extensions_support=false",
    "[preset.1]",
    'name="Web"',
    'platform="Web"',
    "[preset.1.options]",
    'custom_template/release=""',
    "variant/extensions_support=true",
  ].join("\n");
  const r5 = resolveWebExportPresetFromText(dlinkPreset);
  assert.equal(r5.presetIndex, "1");
  assert.equal(r5.expectStaticSingleWasm, false);
  assert.equal(r5.customTemplateRelease, "");

  // 负控 1: 缺失 Web 预设
  assert.throws(
    () => resolveWebExportPresetFromText('[preset.0]\nname="Windows"\nplatform="Windows Desktop"\n[preset.0.options]\ncustom_template/release=""\n'),
    /未找到名称为 "Web"/,
  );

  // 负控 2: 歧义（多个同名 Web 预设）
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        [
          '[preset.0]\nname="Web"\nplatform="Web"\n[preset.0.options]\ncustom_template/release="res://export_templates/web_nothreads_release.zip"\nvariant/extensions_support=false',
          '[preset.1]\nname="Web"\nplatform="Web"\n[preset.1.options]\ncustom_template/release=""\nvariant/extensions_support=true',
        ].join("\n"),
      ),
    /歧义|多个同名/,
  );

  // 负控 3: 名称为 Web 但 platform 不是 Web
  assert.throws(
    () => resolveWebExportPresetFromText('[preset.0]\nname="Web"\nplatform="Windows Desktop"\n[preset.0.options]\nvariant/extensions_support=false\n'),
    /platform/,
  );

  // 负控 4: 缺少同号 [preset.1.options]（不能跨段借用 preset.0.options）
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        [
          '[preset.0]\nname="Windows"\nplatform="Windows Desktop"\n[preset.0.options]\nvariant/extensions_support=false\ncustom_template/release="res://export_templates/web_nothreads_release.zip"',
          '[preset.1]\nname="Web"\nplatform="Web"',
        ].join("\n"),
      ),
    /缺少对应的 \[preset\.1\.options\]/,
  );

  // 负控 5: 重复同号 [preset.1.options]
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        [
          '[preset.1]\nname="Web"\nplatform="Web"',
          '[preset.1.options]\nvariant/extensions_support=false\ncustom_template/release="res://export_templates/web_nothreads_release.zip"',
          '[preset.1.options]\nvariant/extensions_support=true\ncustom_template/release=""',
        ].join("\n"),
      ),
    /重复的 \[preset\.1\.options\]/,
  );

  // 负控 6: 静态模式空模板路径不得绕过正式模板校验
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        '[preset.0]\nname="Web"\nplatform="Web"\n[preset.0.options]\nvariant/extensions_support=false\ncustom_template/release=""\n',
      ),
    /禁止以空值绕过/,
  );

  // 负控 7: 静态模式非法非 res://*.zip 路径
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        '[preset.0]\nname="Web"\nplatform="Web"\n[preset.0.options]\nvariant/extensions_support=false\ncustom_template/release="/abs/evil.zip"\n',
      ),
    /res:\/\/\*\.zip/,
  );

  // 负控 8: Web preset.1.options 缺失 variant/extensions_support（即使 preset.0.options 有，也不能跨段读到）
  assert.throws(
    () =>
      resolveWebExportPresetFromText(
        [
          '[preset.0]\nname="Windows"\nplatform="Windows Desktop"\n[preset.0.options]\nvariant/extensions_support=false',
          '[preset.1]\nname="Web"\nplatform="Web"\n[preset.1.options]\ncustom_template/release="res://export_templates/web_nothreads_release.zip"',
        ].join("\n"),
      ),
    /缺少合法的 variant\/extensions_support/,
  );

  return { positiveCases: 5, negativeCases: 8, passed: true };
}

function runWorkflowYamlContractCheck() {
  const wfPath = path.join(repoRoot, ".github", "workflows", "release-binaries.yml");
  const wfText = fs.readFileSync(wfPath, "utf8");
  assert.ok(
    wfText.includes("node tools/native-runtime-build-toolchain/package-web-runtime.cjs --out godottsx-runtime-web-wasm.tar.gz"),
    "release-binaries.yml build-web-wasm 必须接入 package-web-runtime.cjs 打包与校验",
  );
  assert.ok(
    wfText.includes("node tools/native-runtime-build-toolchain/package-web-runtime.cjs --verify-release-dir release-files"),
    "release-binaries.yml publish-release 必须接入 --verify-release-dir 校验单包与合并包",
  );
  assert.ok(
    !/(?<![A-Za-z])[A-Za-z]:[\\/]/.test(wfText) &&
      !/(?:^|[\s"'=])(?:\/Users\/|\/home\/)/i.test(wfText) &&
      !/--(?:side|template|provenance)\s+["']?(?:\/|\.\.\/)/i.test(wfText),
    "工作流严禁依赖本机绝对路径、个人目录或仓外专用夹具",
  );
  assert.ok(!/\t/.test(wfText), "YAML 不得包含 Tab 缩进");
  return { checked: true, path: ".github/workflows/release-binaries.yml" };
}

function runNegativeArchivePackagingTests(tmpRoot, validSidePath, validProvPath, validTemplatePath) {
  const negDir = path.join(tmpRoot, "bad-archives");
  fs.mkdirSync(negDir, { recursive: true });
  const results = {};

  // 1) 缺 ZIP（旧版仅侧模块归档）-> verifyWebRuntimeArchive 必须拒绝
  const missingZipStage = path.join(negDir, "stage-missing-zip");
  const dstSide = path.join(missingZipStage, WEB_SIDE_REL);
  const dstProv = path.join(missingZipStage, WEB_PROVENANCE_REL);
  fs.mkdirSync(path.dirname(dstSide), { recursive: true });
  fs.copyFileSync(validSidePath, dstSide);
  fs.copyFileSync(validProvPath, dstProv);
  const legacyOnlyArchive = path.join(negDir, "legacy-no-zip.tar.gz");
  packDirToTarGz(missingZipStage, legacyOnlyArchive);
  assert.throws(() => verifyWebRuntimeArchive(legacyOnlyArchive), /必须有且仅有 1 份默认静态模板|缺失/);
  assert.throws(() => verifyMergedAllPlatformsArchive(legacyOnlyArchive), /必须有且仅有 1 份默认静态模板|缺失/);
  results.missingZipRejected = true;

  // 2) 空 ZIP（0 字节）-> packageWebRuntimeArchive 与 verifyWebRuntimeArchive 均必须拒绝
  const emptyZipPath = path.join(negDir, "empty.zip");
  fs.writeFileSync(emptyZipPath, Buffer.alloc(0));
  assert.throws(
    () =>
      packageWebRuntimeArchive({
        sidePath: validSidePath,
        provenancePath: validProvPath,
        templatePath: emptyZipPath,
        outPath: path.join(negDir, "should-not-exist-empty.tar.gz"),
      }),
    /体积异常过小|为空/,
  );
  const emptyZipStage = path.join(negDir, "stage-empty-zip");
  fs.mkdirSync(path.dirname(path.join(emptyZipStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(emptyZipStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(emptyZipStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(emptyZipStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.writeFileSync(path.join(emptyZipStage, WEB_TEMPLATE_REL), Buffer.alloc(0));
  const emptyZipArchive = path.join(negDir, "empty-zip.tar.gz");
  packDirToTarGz(emptyZipStage, emptyZipArchive);
  assert.throws(() => verifyWebRuntimeArchive(emptyZipArchive), /体积异常过小|为空/);
  results.emptyZipRejected = true;

  // 3) 损坏 ZIP（非 ZIP 垃圾字节）
  const corruptZipStage = path.join(negDir, "stage-corrupt-zip");
  fs.mkdirSync(path.dirname(path.join(corruptZipStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(corruptZipStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(corruptZipStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(corruptZipStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.writeFileSync(path.join(corruptZipStage, WEB_TEMPLATE_REL), Buffer.from("NOT_A_VALID_ZIP_TEMPLATE_PAYLOAD_1234567890", "utf8"));
  const corruptZipArchive = path.join(negDir, "corrupt-zip.tar.gz");
  packDirToTarGz(corruptZipStage, corruptZipArchive);
  assert.throws(() => verifyWebRuntimeArchive(corruptZipArchive), /End-of-Central-Directory|ZIP/);
  results.corruptZipRejected = true;

  // 4) 缺同址导出的合成旧版模板 ZIP（仅有 32 项 Typed/Fast ABI，缺 24 项 jb_hu_*）
  const noColocatedWasm = buildSyntheticWasmWithExports([
    ...REQUIRED_TYPED_ABI_EXPORTS,
    ...REQUIRED_FAST_TYPED_ABI_EXPORTS,
  ]);
  const noColocatedZipBuf = buildZipBuffer([
    { name: "godot.wasm", data: noColocatedWasm },
    { name: "godot.js", data: "console.log('godot');" },
    { name: "godot.html", data: "<html></html>" },
  ]);
  const noColocatedStage = path.join(negDir, "stage-no-colocated");
  fs.mkdirSync(path.dirname(path.join(noColocatedStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(noColocatedStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(noColocatedStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(noColocatedStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.writeFileSync(path.join(noColocatedStage, WEB_TEMPLATE_REL), noColocatedZipBuf);
  const noColocatedArchive = path.join(negDir, "no-colocated-zip.tar.gz");
  packDirToTarGz(noColocatedStage, noColocatedArchive);
  assert.throws(() => verifyWebRuntimeArchive(noColocatedArchive), /同址/);
  results.missingColocatedTemplateRejected = true;

  // 5) 含诊断导出的合成模板 ZIP（32+24 全齐，但含禁止的 p3_diag 导出）
  const diagWasm = buildSyntheticWasmWithExports([
    ...REQUIRED_TYPED_ABI_EXPORTS,
    ...REQUIRED_FAST_TYPED_ABI_EXPORTS,
    ...REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
    "jb_p3_diag_counter",
  ]);
  const diagZipBuf = buildZipBuffer([
    { name: "godot.wasm", data: diagWasm },
    { name: "godot.js", data: "console.log('godot');" },
    { name: "godot.html", data: "<html></html>" },
  ]);
  const diagStage = path.join(negDir, "stage-diag");
  fs.mkdirSync(path.dirname(path.join(diagStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(diagStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(diagStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(diagStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.writeFileSync(path.join(diagStage, WEB_TEMPLATE_REL), diagZipBuf);
  const diagArchive = path.join(negDir, "diag-zip.tar.gz");
  packDirToTarGz(diagStage, diagArchive);
  assert.throws(() => verifyWebRuntimeArchive(diagArchive), /诊断导出/);
  results.diagnosticTemplateRejected = true;

  // 6) 合并包含重复模板 ZIP -> verifyMergedAllPlatformsArchive 必须拒绝
  const dupMergedStage = path.join(negDir, "stage-dup-merged");
  fs.mkdirSync(path.dirname(path.join(dupMergedStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(dupMergedStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(dupMergedStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(dupMergedStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.copyFileSync(validTemplatePath, path.join(dupMergedStage, WEB_TEMPLATE_REL));
  fs.mkdirSync(path.join(dupMergedStage, "export_templates"), { recursive: true });
  fs.copyFileSync(validTemplatePath, path.join(dupMergedStage, "export_templates", "web_nothreads_release.zip"));
  const dupMergedArchive = path.join(negDir, "dup-merged.tar.gz");
  packDirToTarGz(dupMergedStage, dupMergedArchive);
  assert.throws(() => verifyMergedAllPlatformsArchive(dupMergedArchive), /必须有且仅有 1 份默认静态模板/);
  results.duplicateMergedTemplateRejected = true;

  // 7) 真实 ZIP 完整且保留 Type/Function/Export 段但截断 Code 段的不可执行 WASM（仅凭导出表会误放行，WebAssembly.Module 必须拒收）
  const truncateWasmBeforeCodeSection = (wasmBuf) => {
    assert.ok(wasmBuf.length > 8 && wasmBuf.subarray(0, 8).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])));
    let offset = 8;
    const seen = new Set();
    while (offset < wasmBuf.length) {
      const secId = wasmBuf[offset];
      if (secId === 10) {
        assert.ok(seen.has(3) && seen.has(7), "源 WASM 必须在 Code 段前包含 Function(3) 与 Export(7) 段");
        return wasmBuf.subarray(0, offset);
      }
      seen.add(secId);
      offset += 1;
      let secSize = 0;
      let shift = 0;
      while (offset < wasmBuf.length) {
        const b = wasmBuf[offset++];
        secSize |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
      }
      offset += secSize;
    }
    throw new Error("源 WASM 缺少 Code(10) 段");
  };
  const validEntries = readZipEntriesStrict(validTemplatePath).dataByName;
  const incompleteZipEntries = [];
  for (const [entryName, entryData] of validEntries.entries()) {
    incompleteZipEntries.push({
      name: entryName,
      data: entryName === "godot.wasm" ? truncateWasmBeforeCodeSection(entryData) : entryData,
    });
  }
  const incompleteWasmZipBuf = buildZipBuffer(incompleteZipEntries);
  const incompleteWasmZipPath = path.join(negDir, "incomplete-before-code.zip");
  fs.writeFileSync(incompleteWasmZipPath, incompleteWasmZipBuf);
  // 确认 ZIP 本身合法（CRC 完整），但完整契约校验因 WebAssembly.Module 失败而拒收
  assert.ok(readZipEntriesStrict(incompleteWasmZipPath).dataByName.has("godot.wasm"));
  assert.throws(() => validateProjectWebStaticTemplateZip(incompleteWasmZipPath), /WebAssembly\.Module/);
  const incompleteWasmStage = path.join(negDir, "stage-incomplete-wasm");
  fs.mkdirSync(path.dirname(path.join(incompleteWasmStage, WEB_SIDE_REL)), { recursive: true });
  fs.copyFileSync(validSidePath, path.join(incompleteWasmStage, WEB_SIDE_REL));
  fs.copyFileSync(validProvPath, path.join(incompleteWasmStage, WEB_PROVENANCE_REL));
  fs.mkdirSync(path.dirname(path.join(incompleteWasmStage, WEB_TEMPLATE_REL)), { recursive: true });
  fs.writeFileSync(path.join(incompleteWasmStage, WEB_TEMPLATE_REL), incompleteWasmZipBuf);
  const incompleteWasmArchive = path.join(negDir, "incomplete-wasm-zip.tar.gz");
  packDirToTarGz(incompleteWasmStage, incompleteWasmArchive);
  assert.throws(() => verifyWebRuntimeArchive(incompleteWasmArchive), /WebAssembly\.Module/);
  results.incompleteWasmBeforeCodeRejected = true;

  return {
    ...results,
    archives: {
      legacyOnlyArchive,
      emptyZipArchive,
      corruptZipArchive,
      noColocatedArchive,
      diagArchive,
      dupMergedArchive,
      incompleteWasmArchive,
    },
  };
}

function prepareHostArchive(tmpRoot, hostPlatform, runtimeMirrorDir) {
  const archiveName = PLATFORM_ARCHIVES[hostPlatform];
  if (runtimeMirrorDir) {
    const provided = path.join(runtimeMirrorDir, archiveName);
    if (fs.existsSync(provided)) {
      return { archiveName, archivePath: provided, sha256: sha256File(provided), expectedHostShaByProfile: null };
    }
  }
  const stageDir = path.join(tmpRoot, "host-stage");
  if (hostPlatform === "windows") {
    const compactDll = path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
    const speedDll = path.join(repoRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
    const fallbackDll = path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    const chosenSpeed = fs.existsSync(speedDll) ? speedDll : fallbackDll;
    assert.ok(fs.existsSync(compactDll) && fs.existsSync(chosenSpeed), "缺少本机 Windows compact/speed DLL");
    const copyPair = (src, dir) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(src, path.join(dir, "godottsx_runtime.dll"));
      if (fs.existsSync(src + ".provenance.json")) {
        fs.copyFileSync(src + ".provenance.json", path.join(dir, "godottsx_runtime.dll.provenance.json"));
      }
    };
    copyPair(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8"));
    copyPair(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release"));
    copyPair(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug"));
    copyPair(chosenSpeed, path.join(stageDir, ".generated-checks/native-runtime-speed/windows/release-v8-speed"));
    const outPath = path.join(tmpRoot, archiveName);
    packDirToTarGz(stageDir, outPath);
    return {
      archiveName,
      archivePath: outPath,
      sha256: sha256File(outPath),
      expectedHostShaByProfile: { compact: sha256File(compactDll), speed: sha256File(chosenSpeed) },
    };
  }
  const rel = PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform];
  const srcLib = path.join(repoRoot, "godot-js-bridge-demo", rel);
  assert.ok(fs.existsSync(srcLib), `缺少本机宿主库：${srcLib}`);
  const dstRel = path.join(stageDir, "godot-js-bridge-demo", rel);
  const dstDbg = dstRel.replace(/[/\\]release[/\\]/, `${path.sep}debug${path.sep}`);
  for (const d of [dstRel, dstDbg]) {
    fs.mkdirSync(path.dirname(d), { recursive: true });
    fs.copyFileSync(srcLib, d);
    if (fs.existsSync(srcLib + ".provenance.json")) fs.copyFileSync(srcLib + ".provenance.json", d + ".provenance.json");
  }
  const outPath = path.join(tmpRoot, archiveName);
  packDirToTarGz(stageDir, outPath);
  const sha = sha256File(srcLib);
  return {
    archiveName,
    archivePath: outPath,
    sha256: sha256File(outPath),
    expectedHostShaByProfile: { compact: sha, speed: sha },
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r1b1 独立Web回归 "));
  const deadLoopback = "http://127.0.0.1:1";

  const report = {
    ok: false,
    hostPlatform,
    version: options.version,
    tempPathOutsideRepo: !normPath(tmpRoot).startsWith(normPath(repoRoot) + "/"),
    multiPresetUnitTests: null,
    workflowYamlCheck: null,
    distributionChecks: null,
    negativeArchiveTests: null,
    standaloneCliFlows: {},
    panelGodotHeadless: { ran: false },
  };

  try {
    // 1. 多预设正负控 + 工作流 YAML 契约检查
    report.multiPresetUnitTests = runMultiPresetUnitTests();
    report.workflowYamlCheck = runWorkflowYamlContractCheck();

    // 2. 准备真实发行包与模拟工作流合并目录
    const releaseDir = path.join(tmpRoot, "release-files");
    fs.mkdirSync(releaseDir, { recursive: true });

    let addonZipPath;
    let toolchainTarPath;
    if (options.archiveDir) {
      addonZipPath = path.join(options.archiveDir, "godottsx-addon.zip");
      toolchainTarPath = path.join(options.archiveDir, "godottsx-toolchain.tar.gz");
      fs.copyFileSync(addonZipPath, path.join(releaseDir, "godottsx-addon.zip"));
      fs.copyFileSync(toolchainTarPath, path.join(releaseDir, "godottsx-toolchain.tar.gz"));
    } else {
      const pkg = packageGodotAddon(["--out", releaseDir, "--version", options.version]);
      assert.equal(pkg.ok, true);
      addonZipPath = pkg.addonZipPath;
      toolchainTarPath = pkg.toolchainTarPath;
    }

    const hostArchive = prepareHostArchive(tmpRoot, hostPlatform, options.runtimeMirrorDir);
    fs.copyFileSync(hostArchive.archivePath, path.join(releaseDir, hostArchive.archiveName));

    const validTemplatePath = path.join(repoRoot, WEB_TEMPLATE_REL);
    const validTemplateInfo = validateProjectWebStaticTemplateZip(validTemplatePath);

    let webArchivePath = path.join(releaseDir, "godottsx-runtime-web-wasm.tar.gz");
    let validSidePath = "";
    let validProvPath = "";
    const providedWebArchive = options.runtimeMirrorDir
      ? path.join(options.runtimeMirrorDir, "godottsx-runtime-web-wasm.tar.gz")
      : "";
    if (providedWebArchive && fs.existsSync(providedWebArchive)) {
      fs.copyFileSync(providedWebArchive, webArchivePath);
      const extractForNeg = path.join(tmpRoot, "extracted-provided-web");
      extractTarGzToDir(webArchivePath, extractForNeg);
      validSidePath = path.join(extractForNeg, WEB_SIDE_REL);
      validProvPath = path.join(extractForNeg, WEB_PROVENANCE_REL);
    } else {
      validSidePath = options.sidePath || path.join(repoRoot, WEB_SIDE_REL);
      assert.ok(fs.existsSync(validSidePath), `缺少 Web 侧模块输入：${validSidePath}`);
      validProvPath = `${validSidePath}.provenance.json`;
      if (!fs.existsSync(validProvPath)) {
        validProvPath = path.join(tmpRoot, "synthetic-side.provenance.json");
        fs.writeFileSync(
          validProvPath,
          JSON.stringify({ schema: "godottsx-web-side-provenance-v1", artifactSha256: sha256File(validSidePath) }, null, 2) + "\n",
          "utf8",
        );
      }
      packageWebRuntimeArchive({
        sidePath: validSidePath,
        provenancePath: validProvPath,
        templatePath: validTemplatePath,
        outPath: webArchivePath,
      });
    }

    // 严格按 .github/workflows/release-binaries.yml 逻辑合并 all-platforms 并写 SHA256SUMS.txt
    const providedMerged = options.runtimeMirrorDir
      ? path.join(options.runtimeMirrorDir, "godottsx-runtime-all-platforms.tar.gz")
      : "";
    const mergedArchivePath = path.join(releaseDir, "godottsx-runtime-all-platforms.tar.gz");
    if (providedMerged && fs.existsSync(providedMerged)) {
      fs.copyFileSync(providedMerged, mergedArchivePath);
    } else {
      const mergedStage = path.join(tmpRoot, "merged-stage");
      fs.mkdirSync(mergedStage, { recursive: true });
      for (const f of fs.readdirSync(releaseDir).filter((n) => n.startsWith("godottsx-runtime-") && n.endsWith(".tar.gz")).sort()) {
        extractTarGzToDir(path.join(releaseDir, f), mergedStage);
      }
      packDirToTarGz(mergedStage, mergedArchivePath);
    }
    const sumEntries = fs
      .readdirSync(releaseDir)
      .filter((n) => n.endsWith(".tar.gz") || n.endsWith(".zip"))
      .sort()
      .map((n) => `${sha256File(path.join(releaseDir, n))}  ${n}`);
    fs.writeFileSync(path.join(releaseDir, "SHA256SUMS.txt"), sumEntries.join("\n") + "\n", "utf8");

    const distCheck = verifyReleaseDistributionDir(releaseDir);
    assert.equal(distCheck.ok, true);
    report.distributionChecks = {
      webArchiveBytes: distCheck.webArchive.archiveBytes,
      webArchiveSha256: distCheck.webArchive.archiveSha256,
      mergedArchiveBytes: distCheck.mergedArchive.archiveBytes,
      mergedArchiveSha256: distCheck.mergedArchive.archiveSha256,
      templateSha256: distCheck.webArchive.staticTemplate.templateSha256,
      templateWasmSha256: distCheck.webArchive.staticTemplate.wasmSha256,
      sideModuleSha256: distCheck.webArchive.sideModule.sha256,
      addonHasDuplicateTemplate: distCheck.addonZip.hasDuplicateTemplate,
      toolchainHasDuplicateTemplate: distCheck.toolchainTar.hasDuplicateTemplate,
    };

    // 3. 负向坏归档校验（确保校验的是归档包内实物）
    const negArchives = runNegativeArchivePackagingTests(tmpRoot, validSidePath, validProvPath, validTemplatePath);
    report.negativeArchiveTests = {
      missingZipRejected: negArchives.missingZipRejected,
      emptyZipRejected: negArchives.emptyZipRejected,
      corruptZipRejected: negArchives.corruptZipRejected,
      missingColocatedTemplateRejected: negArchives.missingColocatedTemplateRejected,
      diagnosticTemplateRejected: negArchives.diagnosticTemplateRejected,
      duplicateMergedTemplateRejected: negArchives.duplicateMergedTemplateRejected,
    };

    // 4. 独立工具链端到端场景（隔离缓存与 HOME，含中文与空格路径）
    const isolatedHome = path.join(tmpRoot, "隔离 HOME 目录");
    const newCacheRoot = path.join(tmpRoot, "新发行版缓存 cache");
    const verSafe = options.version.replace(/[^a-zA-Z0-9._-]/g, "_") || "latest";
    const newCacheVer = path.join(newCacheRoot, verSafe);
    fs.mkdirSync(isolatedHome, { recursive: true });
    fs.mkdirSync(newCacheVer, { recursive: true });
    for (const fileName of [hostArchive.archiveName, "godottsx-runtime-web-wasm.tar.gz"]) {
      const dst = path.join(newCacheVer, fileName);
      fs.copyFileSync(path.join(releaseDir, fileName), dst);
      fs.writeFileSync(`${dst}.sha256`, `${sha256File(dst)}  ${fileName}\n`, "utf8");
    }
    const newEnv = buildIsolatedEnv(newCacheRoot, isolatedHome);

    const legacyCacheRoot = path.join(tmpRoot, "旧版无模板缓存 cache");
    const legacyCacheVer = path.join(legacyCacheRoot, verSafe);
    fs.mkdirSync(legacyCacheVer, { recursive: true });
    fs.copyFileSync(path.join(releaseDir, hostArchive.archiveName), path.join(legacyCacheVer, hostArchive.archiveName));
    fs.writeFileSync(
      path.join(legacyCacheVer, `${hostArchive.archiveName}.sha256`),
      `${sha256File(path.join(legacyCacheVer, hostArchive.archiveName))}  ${hostArchive.archiveName}\n`,
      "utf8",
    );
    fs.copyFileSync(negArchives.archives.legacyOnlyArchive, path.join(legacyCacheVer, "godottsx-runtime-web-wasm.tar.gz"));
    fs.writeFileSync(
      path.join(legacyCacheVer, "godottsx-runtime-web-wasm.tar.gz.sha256"),
      `${sha256File(path.join(legacyCacheVer, "godottsx-runtime-web-wasm.tar.gz"))}  godottsx-runtime-web-wasm.tar.gz\n`,
      "utf8",
    );
    const legacyEnv = buildIsolatedEnv(legacyCacheRoot, isolatedHome);

    const prepareProject = (relName) => {
      const proj = path.join(tmpRoot, relName);
      createBlankProject(proj, relName.replace(/\s+/g, "_"));
      extractZipToDir(addonZipPath, proj);
      extractTarGzToDir(toolchainTarPath, proj);
      return proj;
    };

    // 4a. 首装 host + web（含幂等重复执行不重写）
    {
      const proj = prepareProject("01 首装 host+web 工程");
      const res = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--profile",
            "compact",
            "--with-starter",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "fresh host+web",
      );
      assert.equal(res.ok, true);
      assert.equal(res.toolchainMode, "standalone");
      assert.equal(res.doctor.ready, true);
      assert.equal(res.doctor.installedRuntimes.web.staticTemplateInstalled, true);
      assert.equal(res.doctor.installedRuntimes.web.webRuntimeMode, "static-single-wasm");
      assert.equal(sha256File(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);
      const parsedPreset = resolveWebExportPresetFromText(fs.readFileSync(path.join(proj, "export_presets.cfg"), "utf8"));
      assert.equal(parsedPreset.expectStaticSingleWasm, true);
      assert.equal(parsedPreset.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
      assert.equal(parsedPreset.threadSupport, false);
      assert.equal(parsedPreset.hasManagedMarker, true);

      // 重复执行幂等验证（不重写 export_presets.cfg，跳过重下载）
      const cfgPath = path.join(proj, "export_presets.cfg");
      const beforeMtime = fs.statSync(cfgPath).mtimeMs;
      const beforeText = fs.readFileSync(cfgPath, "utf8");
      const repeat = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "web",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "fresh repeat idempotent",
      );
      assert.equal(repeat.binaries.skipped, true);
      assert.equal(repeat.init.webExportPreset.updated, false);
      assert.equal(fs.readFileSync(cfgPath, "utf8"), beforeText);
      assert.equal(fs.statSync(cfgPath).mtimeMs, beforeMtime);
      report.standaloneCliFlows.freshAndIdempotent = { ok: true, action: res.init.webExportPreset.action };
    }

    // 4b. 先装宿主后追加 Web（反向档位不切宿主，受管预设从 dlink 升级为 static）
    {
      const proj = prepareProject("02 先宿主后追加 Web 工程");
      const step1 = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            hostPlatform,
            "--profile",
            "speed",
            "--with-starter",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "append step1 host",
      );
      assert.equal(step1.init.webExportPreset.action, "created-dlink");
      const step1Preset = resolveWebExportPresetFromText(fs.readFileSync(path.join(proj, "export_presets.cfg"), "utf8"));
      assert.equal(step1Preset.expectStaticSingleWasm, false);
      assert.equal(step1Preset.customTemplateRelease, "");

      const step2 = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "web",
            "--profile",
            "compact",
            "--with-starter",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "append step2 web",
      );
      assert.equal(step2.doctor.bindingProfile, "speed");
      assert.equal(step2.init.webExportPreset.action, "upgraded-managed-static");
      const step2Preset = resolveWebExportPresetFromText(fs.readFileSync(path.join(proj, "export_presets.cfg"), "utf8"));
      assert.equal(step2Preset.expectStaticSingleWasm, true);
      assert.equal(step2Preset.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
      assert.equal(step2Preset.threadSupport, false);
      report.standaloneCliFlows.appendHostThenWeb = { ok: true, step1: step1.init.webExportPreset.action, step2: step2.init.webExportPreset.action };
    }

    // 4c. 仅二进制不提前初始化 -> 后续正常 init 自动启用静态模板
    {
      const proj = prepareProject("03 仅二进制后初始化 工程");
      const binOnly = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--platforms",
            `${hostPlatform},web`,
            "--profile",
            "speed",
            "--binaries-only",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "binaries-only host+web",
      );
      assert.equal(binOnly.init, null);
      assert.equal(binOnly.bundle, null);
      assert.equal(fs.existsSync(path.join(proj, "export_presets.cfg")), false, "--binaries-only 不得提前生成 export_presets.cfg");
      assert.equal(fs.existsSync(path.join(proj, "tsconfig.json")), false, "--binaries-only 不得提前初始化 tsconfig.json");
      assert.equal(sha256File(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);

      const laterInit = parseJsonStdout(
        runUnpackedCli(proj, ["init", "--from-editor", "--with-starter", "--project", proj], newEnv, true),
        "init after binaries-only",
      );
      assert.equal(laterInit.webExportPreset.action, "created-static");
      const preset = resolveWebExportPresetFromText(fs.readFileSync(path.join(proj, "export_presets.cfg"), "utf8"));
      assert.equal(preset.expectStaticSingleWasm, true);
      assert.equal(preset.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
      report.standaloneCliFlows.binariesOnlyThenInit = { ok: true };
    }

    // 4d. 旧侧模块包兼容（无 ZIP）-> 离线不误报 -> 安全升级到新静态模板（自动缓存升级 + 显式 --force 刷新）
    {
      const proj = prepareProject("04 旧包兼容与安全升级 工程");
      const legacyRun = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--profile",
            "speed",
            "--with-starter",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            legacyCacheRoot,
            "--project",
            proj,
          ],
          legacyEnv,
          true,
        ),
        "legacy install",
      );
      assert.equal(legacyRun.doctor.ready, true);
      assert.equal(legacyRun.doctor.installedRuntimes.web.installed, true);
      assert.equal(legacyRun.doctor.installedRuntimes.web.staticTemplateInstalled, false, "旧包不得宣称已安装静态模板");
      assert.equal(legacyRun.doctor.installedRuntimes.web.webRuntimeMode, "legacy-dlink");
      assert.equal(fs.existsSync(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.ok(Array.isArray(legacyRun.binaries.notices) && legacyRun.binaries.notices.length >= 1, "旧包安装必须给出明确升级提示");
      const legacyPreset = resolveWebExportPresetFromText(fs.readFileSync(path.join(proj, "export_presets.cfg"), "utf8"));
      assert.equal(legacyPreset.expectStaticSingleWasm, false);
      assert.equal(legacyPreset.customTemplateRelease, "");

      // 空缓存 + 不可达回环下重复执行：不崩溃、不宣称静态模板已安装、给出 --force 提示
      const emptyCache = path.join(tmpRoot, "04b 空缓存");
      fs.mkdirSync(emptyCache, { recursive: true });
      const offlineLegacy = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "web",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            emptyCache,
            "--project",
            proj,
          ],
          buildIsolatedEnv(emptyCache, isolatedHome),
          true,
        ),
        "legacy offline repeat",
      );
      assert.equal(offlineLegacy.doctor.installedRuntimes.web.staticTemplateInstalled, false);
      assert.ok(offlineLegacy.binaries.notices.some((n) => n.includes("--force")));

      // 切换至包含新静态模板的缓存（不传 --force）：自动识别旧侧模块缺静态模板并安全升级
      const autoUpgrade = parseJsonStdout(
        runUnpackedCli(
          proj,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "web",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            proj,
          ],
          newEnv,
          true,
        ),
        "legacy auto upgrade from new cache",
      );
      assert.equal(autoUpgrade.doctor.installedRuntimes.web.staticTemplateInstalled, true);
      assert.equal(autoUpgrade.init.webExportPreset.action, "upgraded-managed-static");
      assert.equal(sha256File(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);

      // 另测显式 --force 从回环镜像刷新旧项目
      const projForce = prepareProject("04c 旧包显式force升级 工程");
      runUnpackedCli(
        projForce,
        [
          "install-runtime",
          "--from-editor",
          "--platforms",
          `${hostPlatform},web`,
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          legacyCacheRoot,
          "--project",
          projForce,
        ],
        legacyEnv,
        true,
      );
      const mirror = await startMirrorServer(releaseDir);
      try {
        const forceCache = path.join(tmpRoot, "04d 显式force独立缓存");
        fs.mkdirSync(forceCache, { recursive: true });
        const forceRes = parseJsonStdout(
          await runUnpackedCliAsync(
            projForce,
            [
              "install-runtime",
              "--from-editor",
              "--platforms",
              "web",
              "--force",
              "--version",
              options.version,
              "--base-url",
              mirror.baseUrl,
              "--cache-dir",
              forceCache,
              "--project",
              projForce,
            ],
            buildIsolatedEnv(forceCache, isolatedHome),
            true,
          ),
          "legacy explicit force upgrade",
        );
        assert.deepEqual(forceRes.binaries.downloaded, ["web"]);
        assert.equal(forceRes.doctor.installedRuntimes.web.staticTemplateInstalled, true);
        assert.equal(forceRes.init.webExportPreset.action, "upgraded-managed-static");
      } finally {
        await mirror.close();
      }
      report.standaloneCliFlows.legacyCompatAndUpgrade = { ok: true };
    }

    // 4e. 坏模板归档拒绝、保护原有有效模板与用户自备模板、磁盘坏模板不激活
    {
      const proj = prepareProject("05 坏包防污染与模板保护 工程");
      // 预置用户自备模板文件，验证安装不会整目录覆盖 export_templates/
      const userOwnTemplatePath = path.join(proj, "export_templates", "my_custom_web_template.zip");
      fs.mkdirSync(path.dirname(userOwnTemplatePath), { recursive: true });
      fs.writeFileSync(userOwnTemplatePath, "USER_OWN_CUSTOM_TEMPLATE_KEEP_BYTES", "utf8");

      runUnpackedCli(
        proj,
        [
          "install-runtime",
          "--from-editor",
          "--platforms",
          `${hostPlatform},web`,
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          newCacheRoot,
          "--project",
          proj,
        ],
        newEnv,
        true,
      );
      assert.equal(
        fs.readFileSync(userOwnTemplatePath, "utf8"),
        "USER_OWN_CUSTOM_TEMPLATE_KEEP_BYTES",
        "安装 Web 归档不得整目录覆盖用户自备模板",
      );
      const goodTemplateShaBefore = sha256File(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH));
      const goodSideShaBefore = sha256File(path.join(proj, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm"));

      // 依次用损坏 ZIP、缺同址 ZIP、诊断 ZIP 发起 --force 刷新 -> 全部必须拒绝且不污染现有好模板
      for (const [label, badTar] of [
        ["corrupt", negArchives.archives.corruptZipArchive],
        ["no-colocated", negArchives.archives.noColocatedArchive],
        ["diag", negArchives.archives.diagArchive],
      ]) {
        const badMirrorDir = path.join(tmpRoot, `05b bad-mirror-${label}`);
        fs.mkdirSync(badMirrorDir, { recursive: true });
        const servedTar = path.join(badMirrorDir, "godottsx-runtime-web-wasm.tar.gz");
        fs.copyFileSync(badTar, servedTar);
        fs.writeFileSync(
          path.join(badMirrorDir, "SHA256SUMS.txt"),
          `${sha256File(servedTar)}  godottsx-runtime-web-wasm.tar.gz\n`,
          "utf8",
        );
        const badCache = path.join(tmpRoot, `05c bad-cache-${label}`);
        fs.mkdirSync(badCache, { recursive: true });
        const srv = await startMirrorServer(badMirrorDir);
        try {
          const failRun = await runUnpackedCliAsync(
            proj,
            [
              "install-runtime",
              "--platforms",
              "web",
              "--force",
              "--version",
              options.version,
              "--base-url",
              srv.baseUrl,
              "--cache-dir",
              badCache,
              "--project",
              proj,
            ],
            buildIsolatedEnv(badCache, isolatedHome),
            false,
          );
          assert.notEqual(failRun.exitCode, 0, `坏模板归档（${label}）必须非零退出`);
          assert.equal(sha256File(path.join(proj, STATIC_WEB_TEMPLATE_REL_PATH)), goodTemplateShaBefore, `坏包（${label}）不得覆盖既有有效模板`);
          assert.equal(sha256File(path.join(proj, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm")), goodSideShaBefore);
          assert.equal(fs.readFileSync(userOwnTemplatePath, "utf8"), "USER_OWN_CUSTOM_TEMPLATE_KEEP_BYTES");
          assert.equal(
            fs.existsSync(path.join(badCache, verSafe, "godottsx-runtime-web-wasm.tar.gz")),
            false,
            `坏包（${label}）被拒绝后不得写入全局缓存`,
          );
        } finally {
          await srv.close();
        }
      }

      // 磁盘上直接存在损坏的 web_nothreads_release.zip -> init 绝不得激活，doctor 报 invalid
      const projBadDisk = prepareProject("05d 磁盘坏模板不激活 工程");
      fs.mkdirSync(path.join(projBadDisk, "export_templates"), { recursive: true });
      fs.writeFileSync(path.join(projBadDisk, STATIC_WEB_TEMPLATE_REL_PATH), Buffer.from("CORRUPTED_LOCAL_TEMPLATE", "utf8"));
      const badInit = parseJsonStdout(
        runUnpackedCli(projBadDisk, ["init", "--from-editor", "--project", projBadDisk], newEnv, true),
        "init with bad disk template",
      );
      assert.equal(badInit.webExportPreset.action, "created-dlink");
      assert.equal(badInit.webExportPreset.templateStatus, "invalid");
      const badDiskPreset = resolveWebExportPresetFromText(fs.readFileSync(path.join(projBadDisk, "export_presets.cfg"), "utf8"));
      assert.equal(badDiskPreset.expectStaticSingleWasm, false);
      assert.equal(badDiskPreset.customTemplateRelease, "");
      const badDoctor = parseJsonStdout(runUnpackedCli(projBadDisk, ["doctor", "--project", projBadDisk], newEnv, true), "bad disk doctor");
      assert.equal(badDoctor.installedRuntimes.web.staticTemplateInstalled, false);
      assert.equal(badDoctor.installedRuntimes.web.staticTemplateStatus, "invalid");
      assert.ok(badDoctor.issues.some((s) => s.includes("Web 静态导出模板校验失败")));
      report.standaloneCliFlows.badTemplateRejectionAndProtection = { ok: true };
    }

    // 4f. 用户配置保留矩阵（非受管空路径 dlink + CRLF 保留、受管人工改动保留、多 Web 预设只改受管、歧义保留）
    {
      // 9a: 非受管空路径 dlink 预设（无受管标记）+ CRLF + 注释 + debug + Windows preset.0 -> 不得一概切换
      const projUnmanaged = prepareProject("06a 非受管dlink保留 工程");
      const unmanagedCfg =
        [
          "; user-header-comment",
          "[preset.0]",
          'name="Windows"',
          'platform="Windows Desktop"',
          'exclude_filter="win-keep/**"',
          "[preset.0.options]",
          'custom_template/release="res://custom/win.exe"',
          "",
          "[preset.1]",
          "; user-web-comment",
          'name="Web"',
          'platform="Web"',
          'exclude_filter="my-keep/**"',
          'export_path="dist/unmanaged.html"',
          "[preset.1.options]",
          'custom_template/debug="res://custom/web_dbg.zip"',
          'custom_template/release=""',
          "variant/extensions_support=true",
          "variant/thread_support=false",
        ].join("\r\n") + "\r\n";
      fs.writeFileSync(path.join(projUnmanaged, "export_presets.cfg"), unmanagedCfg, "utf8");
      const resUnmanaged = parseJsonStdout(
        runUnpackedCli(
          projUnmanaged,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projUnmanaged,
          ],
          newEnv,
          true,
        ),
        "unmanaged dlink preserve",
      );
      assert.equal(resUnmanaged.init.webExportPreset.action, "preserved-unmanaged-preset");
      const afterUnmanaged = fs.readFileSync(path.join(projUnmanaged, "export_presets.cfg"), "utf8");
      assert.ok(afterUnmanaged.includes("\r\n"), "必须保留原有 CRLF 换行");
      assert.ok(afterUnmanaged.includes("; user-header-comment") && afterUnmanaged.includes("; user-web-comment"));
      assert.ok(afterUnmanaged.includes('custom_template/release="res://custom/win.exe"'));
      assert.ok(afterUnmanaged.includes('custom_template/debug="res://custom/web_dbg.zip"'));
      assert.ok(afterUnmanaged.includes('export_path="dist/unmanaged.html"'));
      assert.ok(afterUnmanaged.includes("my-keep/**"));
      const parsedUnmanaged = resolveWebExportPresetFromText(afterUnmanaged);
      assert.equal(parsedUnmanaged.expectStaticSingleWasm, false, "非受管空路径 dlink 预设不得被盲目切换");
      assert.equal(parsedUnmanaged.customTemplateRelease, "");

      // 9b: 有受管标记但用户已人工修改过模板路径 -> 必须保留人工改动
      const projEdited = prepareProject("06b 受管人工改动保留 工程");
      const editedCfg =
        [
          "[preset.0]",
          MANAGED_WEB_PRESET_MARKER,
          'name="Web"',
          'platform="Web"',
          'exclude_filter="build/**,export_templates/**,libs/godottsx/**,bundle/**,*.d.ts,*.map,.godottsx/**,node_modules/**,addons/godottsx_editor/**,addons/godottsx_runtime/bin/**"',
          'export_path="build/web/index.html"',
          "[preset.0.options]",
          MANAGED_WEB_OPTIONS_MARKER,
          'custom_template/debug=""',
          'custom_template/release="res://custom/user_edited.zip"',
          "variant/extensions_support=true",
          "variant/thread_support=false",
        ].join("\n") + "\n";
      fs.writeFileSync(path.join(projEdited, "export_presets.cfg"), editedCfg, "utf8");
      const resEdited = parseJsonStdout(
        runUnpackedCli(
          projEdited,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projEdited,
          ],
          newEnv,
          true,
        ),
        "managed user-edited preserve",
      );
      assert.equal(resEdited.init.webExportPreset.action, "preserved-user-modified");
      assert.equal(fs.readFileSync(path.join(projEdited, "export_presets.cfg"), "utf8"), editedCfg);

      // 9c: 多 Web 预设（自定义 Web Custom + 受管默认 Web）-> 仅更新受管 Web，严禁改写未选中预设整段（含 exclude_filter 与 CRLF）
      const projMulti = prepareProject("06c 多Web预设精准更新 工程");
      const customUnselectedBlock = [
        "[preset.1]",
        'name="Web Custom"',
        'platform="Web"',
        'exclude_filter="custom-only/**"',
        'export_path="dist/custom.html"',
        "[preset.1.options]",
        'custom_template/release="res://custom/keep.zip"',
        "variant/extensions_support=true",
      ].join("\r\n");
      const multiCfg =
        [
          "[preset.0]",
          'name="Windows"',
          'platform="Windows Desktop"',
          "[preset.0.options]",
          'custom_template/release="res://win/keep.exe"',
          "",
          customUnselectedBlock,
          "",
          "[preset.2]",
          MANAGED_WEB_PRESET_MARKER,
          'name="Web"',
          'platform="Web"',
          'exclude_filter="build/**,export_templates/**,libs/godottsx/**,bundle/**,*.d.ts,*.map,.godottsx/**,node_modules/**,addons/godottsx_editor/**,addons/godottsx_runtime/bin/**"',
          'export_path="build/web/index.html"',
          "[preset.2.options]",
          MANAGED_WEB_OPTIONS_MARKER_LEGACY,
          'custom_template/debug=""',
          'custom_template/release=""',
          "variant/extensions_support=true",
          "variant/thread_support=false",
        ].join("\r\n") + "\r\n";
      fs.writeFileSync(path.join(projMulti, "export_presets.cfg"), multiCfg, "utf8");
      const resMulti = parseJsonStdout(
        runUnpackedCli(
          projMulti,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projMulti,
          ],
          newEnv,
          true,
        ),
        "multi web selective upgrade",
      );
      assert.equal(resMulti.init.webExportPreset.action, "upgraded-managed-static");
      const afterMulti = fs.readFileSync(path.join(projMulti, "export_presets.cfg"), "utf8");
      assert.ok(afterMulti.includes("\r\n"), "多预设更新必须保留原有 CRLF");
      assert.ok(afterMulti.includes('custom_template/release="res://win/keep.exe"'));
      assert.ok(
        afterMulti.includes(customUnselectedBlock),
        "未选中的 Web Custom 预设整段（含原 exclude_filter 与 CRLF）必须逐字节保留",
      );
      assert.ok(afterMulti.includes(MANAGED_WEB_OPTIONS_MARKER_STATIC), "R1 兼容待升级标记升级后应转为 v1-static");
      const parsedMulti = resolveWebExportPresetFromText(afterMulti);
      assert.equal(parsedMulti.presetIndex, "2");
      assert.equal(parsedMulti.expectStaticSingleWasm, true);
      assert.equal(parsedMulti.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);

      // 9c-2: 已升级静态后用户手动回切 dlink -> 重复 init / install-runtime 不得反向切回静态
      const manualDlinkRaw = afterMulti
        .replace(`custom_template/release="${STATIC_WEB_TEMPLATE_RES_PATH}"`, 'custom_template/release=""')
        .replace("variant/extensions_support=false", "variant/extensions_support=true");
      assert.notEqual(manualDlinkRaw, afterMulti);
      fs.writeFileSync(path.join(projMulti, "export_presets.cfg"), manualDlinkRaw, "utf8");
      const afterManualInit = parseJsonStdout(
        runUnpackedCli(projMulti, ["init", "--from-editor", "--project", projMulti], newEnv, true),
        "manual dlink repeat init",
      );
      assert.equal(afterManualInit.webExportPreset.action, "preserved-user-manual-dlink");
      assert.equal(afterManualInit.webExportPreset.updated, false);
      assert.equal(afterManualInit.webExportPreset.selectedMode, "dlink");
      assert.equal(fs.readFileSync(path.join(projMulti, "export_presets.cfg"), "utf8"), manualDlinkRaw, "手动回切 dlink 后 init 不得改动任何字节");
      const afterManualInstall = parseJsonStdout(
        runUnpackedCli(
          projMulti,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "web",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projMulti,
          ],
          newEnv,
          true,
        ),
        "manual dlink repeat install-runtime",
      );
      assert.equal(afterManualInstall.init.webExportPreset.action, "preserved-user-manual-dlink");
      assert.equal(afterManualInstall.doctor.webExportTemplate.preset.expectStaticSingleWasm, false);
      assert.equal(fs.readFileSync(path.join(projMulti, "export_presets.cfg"), "utf8"), manualDlinkRaw, "手动回切 dlink 后 install-runtime 不得切回静态");

      // 9d: 歧义双 "Web" 预设 -> 原样保留并明确告知（含 exclude_filter 不改动）
      const projAmbig = prepareProject("06d 歧义双Web保留 工程");
      const ambigCfg =
        [
          "[preset.0]",
          MANAGED_WEB_PRESET_MARKER,
          'name="Web"',
          'platform="Web"',
          'exclude_filter="keep-a/**"',
          "[preset.0.options]",
          MANAGED_WEB_OPTIONS_MARKER,
          'custom_template/release=""',
          "variant/extensions_support=true",
          "",
          "[preset.1]",
          'name="Web"',
          'platform="Web"',
          'exclude_filter="keep-b/**"',
          "[preset.1.options]",
          'custom_template/release="res://custom/two.zip"',
          "variant/extensions_support=true",
        ].join("\n") + "\n";
      fs.writeFileSync(path.join(projAmbig, "export_presets.cfg"), ambigCfg, "utf8");
      const resAmbig = parseJsonStdout(
        runUnpackedCli(
          projAmbig,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projAmbig,
          ],
          newEnv,
          true,
        ),
        "ambiguous web preserve",
      );
      assert.equal(resAmbig.init.webExportPreset.action, "preserved-ambiguous-web-presets");
      assert.equal(resAmbig.init.webExportPreset.conflict, true);
      assert.equal(fs.readFileSync(path.join(projAmbig, "export_presets.cfg"), "utf8"), ambigCfg);

      // 9e: 异平台占用名称 "Web"（如 Windows 预设叫 "Web"）-> 严禁制造第二个同名 "Web"，整文件逐字节保留并明确报冲突
      const projOtherName = prepareProject("06e 异平台占名Web冲突 工程");
      const otherNameCfg =
        [
          "[preset.0]",
          'name="Web"',
          'platform="Windows Desktop"',
          'exclude_filter="win-only/**"',
          "[preset.0.options]",
          'custom_template/release=""',
        ].join("\n") + "\n";
      fs.writeFileSync(path.join(projOtherName, "export_presets.cfg"), otherNameCfg, "utf8");
      const resOtherName = parseJsonStdout(
        runUnpackedCli(
          projOtherName,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            `${hostPlatform},web`,
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            newCacheRoot,
            "--project",
            projOtherName,
          ],
          newEnv,
          true,
        ),
        "other platform owns Web name",
      );
      assert.equal(resOtherName.init.webExportPreset.action, "preserved-name-conflict-other-platform");
      assert.equal(resOtherName.init.webExportPreset.conflict, true);
      assert.equal(resOtherName.init.webExportPreset.selectedMode, "conflict");
      assert.ok(resOtherName.init.webExportPreset.notice.includes("Windows Desktop"));
      assert.ok(resOtherName.doctor.webExportTemplate.preset.error, "doctor 报告必须与冲突状态一致");
      assert.equal(fs.readFileSync(path.join(projOtherName, "export_presets.cfg"), "utf8"), otherNameCfg, "异平台占名冲突时不得追加第二个 Web 预设或改写任何字节");

      // 9f: 同名真实用户模板保护（通过完整静态校验、带自定义 HTML 的真实同名 web_nothreads_release.zip）
      const customSameNameZip = buildCustomHtmlUserStaticTemplateZip(
        validTemplatePath,
        path.join(tmpRoot, "user-same-name-valid-custom-html.zip"),
      );
      const customSameNameBytes = fs.readFileSync(customSameNameZip);
      assert.notEqual(sha256File(customSameNameZip), validTemplateInfo.templateSha256);

      // 9f-1: 非受管工程已放同名用户模板 -> CLI install-runtime --platforms web 必须拒绝覆盖且不写入侧模块
      const projSameNameCli = prepareProject("06f 同名用户模板CLI保护 工程");
      const dstSameName = path.join(projSameNameCli, STATIC_WEB_TEMPLATE_REL_PATH);
      fs.mkdirSync(path.dirname(dstSameName), { recursive: true });
      fs.copyFileSync(customSameNameZip, dstSameName);
      const sameNamePreset =
        [
          "[preset.0]",
          'name="Web"',
          'platform="Web"',
          'exclude_filter="keep/**"',
          "[preset.0.options]",
          `custom_template/release="${STATIC_WEB_TEMPLATE_RES_PATH}"`,
          "variant/extensions_support=false",
          "variant/thread_support=false",
        ].join("\n") + "\n";
      fs.writeFileSync(path.join(projSameNameCli, "export_presets.cfg"), sameNamePreset, "utf8");
      const sameNameCliRun = runUnpackedCli(
        projSameNameCli,
        [
          "install-runtime",
          "--from-editor",
          "--platforms",
          "web",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          newCacheRoot,
          "--project",
          projSameNameCli,
        ],
        newEnv,
        false,
      );
      assert.notEqual(sameNameCliRun.exitCode, 0, "存在非受管同名用户模板时 CLI 必须明确拒绝覆写");
      assert.match(`${sameNameCliRun.stderr}\n${sameNameCliRun.stdout}`, /受管归属|拒绝写入|下一步/);
      assert.equal(Buffer.compare(fs.readFileSync(dstSameName), customSameNameBytes), 0, "同名用户模板实际字节必须完全保留");
      assert.equal(fs.readFileSync(path.join(projSameNameCli, "export_presets.cfg"), "utf8"), sameNamePreset);
      assert.equal(
        fs.existsSync(path.join(projSameNameCli, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm")),
        false,
        "拒绝同名模板冲突必须发生在改写项目运行库载荷前",
      );

      // 9f-2: 此前由工具安装的受管模板被用户手动改写后，即使 --force 也必须拒绝静默覆盖
      const projModifiedManaged = prepareProject("06g 受管模板用户改写保护 工程");
      runUnpackedCli(
        projModifiedManaged,
        [
          "install-runtime",
          "--from-editor",
          "--platforms",
          `${hostPlatform},web`,
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          newCacheRoot,
          "--project",
          projModifiedManaged,
        ],
        newEnv,
        true,
      );
      const managedDst = path.join(projModifiedManaged, STATIC_WEB_TEMPLATE_REL_PATH);
      fs.copyFileSync(customSameNameZip, managedDst);
      const mirrorGood = await startMirrorServer(releaseDir);
      try {
        const modForceCache = path.join(tmpRoot, "06g-cache");
        fs.mkdirSync(modForceCache, { recursive: true });
        const modForceRun = await runUnpackedCliAsync(
          projModifiedManaged,
          [
            "install-runtime",
            "--platforms",
            "web",
            "--force",
            "--version",
            options.version,
            "--base-url",
            mirrorGood.baseUrl,
            "--cache-dir",
            modForceCache,
            "--project",
            projModifiedManaged,
          ],
          buildIsolatedEnv(modForceCache, isolatedHome),
          false,
        );
        assert.notEqual(modForceRun.exitCode, 0, "用户修改过的受管模板不得被 --force 静默覆盖");
        assert.equal(Buffer.compare(fs.readFileSync(managedDst), customSameNameBytes), 0);
      } finally {
        await mirrorGood.close();
      }

      // 9f-3: 两种布局同时带 ZIP 的归档，CLI 必须拒绝且零写入
      const projDupLayoutCli = prepareProject("06h 双布局重复ZIP拒绝 工程");
      const dupCache = path.join(tmpRoot, "06h-dup-cache");
      const dupCacheVer = path.join(dupCache, verSafe);
      fs.mkdirSync(dupCacheVer, { recursive: true });
      const dupWebTar = path.join(dupCacheVer, "godottsx-runtime-web-wasm.tar.gz");
      fs.copyFileSync(negArchives.archives.dupMergedArchive, dupWebTar);
      fs.writeFileSync(`${dupWebTar}.sha256`, `${sha256File(dupWebTar)}  godottsx-runtime-web-wasm.tar.gz\n`, "utf8");
      const dupCliRun = runUnpackedCli(
        projDupLayoutCli,
        [
          "install-runtime",
          "--platforms",
          "web",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          dupCache,
          "--project",
          projDupLayoutCli,
        ],
        buildIsolatedEnv(dupCache, isolatedHome),
        false,
      );
      assert.notEqual(dupCliRun.exitCode, 0, "两种布局同时带 ZIP 时 CLI 必须拒绝");
      assert.equal(fs.existsSync(path.join(projDupLayoutCli, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(projDupLayoutCli, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm")), false);

      report.standaloneCliFlows.userConfigPreservationMatrix = {
        ok: true,
        sameNameUserTemplateProtected: true,
        modifiedManagedProtected: true,
        manualDlinkPreserved: true,
        unselectedPresetBytePreserved: true,
        otherPlatformNameConflictProtected: true,
        duplicateLayoutArchiveRejected: true,
      };
    }

    // 5. 实际打包面板在 Godot 4.6.2 headless 下走真实解包（无工具链不降级校验、双布局拒收、同名用户模板保护、坏包保护、正常受支持安装）
    const godotBin = options.skipGodot ? "" : findGodotBin(options.godotBin);
    if (options.requireGodot) {
      assert.ok(godotBin, "已指定 --require-godot，但未找到 Godot 4.6.2 可执行文件（请设置 GODOTTSX_OFFICIAL_GODOT_BIN 或传 --godot）");
    }
    if (godotBin) {
      const customPanelSameNameZip = buildCustomHtmlUserStaticTemplateZip(
        validTemplatePath,
        path.join(tmpRoot, "panel-user-same-name-valid-custom-html.zip"),
      );
      const customPanelSameNameBytes = fs.readFileSync(customPanelSameNameZip);

      const panelCacheRoot = path.join(tmpRoot, "07b 面板缓存");
      const panelCacheLatest = path.join(panelCacheRoot, "latest");
      fs.mkdirSync(panelCacheLatest, { recursive: true });
      fs.copyFileSync(toolchainTarPath, path.join(panelCacheLatest, "godottsx-toolchain.tar.gz"));
      fs.copyFileSync(path.join(releaseDir, hostArchive.archiveName), path.join(panelCacheLatest, hostArchive.archiveName));
      fs.copyFileSync(webArchivePath, path.join(panelCacheLatest, "godottsx-runtime-web-wasm.tar.gz"));
      fs.copyFileSync(negArchives.archives.noColocatedArchive, path.join(panelCacheLatest, "bad-no-colocated-web.tar.gz"));
      fs.copyFileSync(negArchives.archives.incompleteWasmArchive, path.join(panelCacheLatest, "bad-incomplete-wasm-web.tar.gz"));
      fs.copyFileSync(negArchives.archives.diagArchive, path.join(panelCacheLatest, "bad-diag-web.tar.gz"));
      fs.copyFileSync(negArchives.archives.dupMergedArchive, path.join(panelCacheLatest, "bad-dup-layout-web.tar.gz"));
      fs.copyFileSync(negArchives.archives.legacyOnlyArchive, path.join(panelCacheLatest, "legacy-no-zip-web.tar.gz"));
      const panelEnv = buildIsolatedEnv(panelCacheRoot, isolatedHome);

      const managedRecordRel = ".godottsx/managed-web-template.json";
      const webSideRel = "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm";
      const runPanelExtractCase = (dirName, { toolchainMode, preinstallTemplatePath, archiveFile }) => {
        const pDir = path.join(tmpRoot, dirName);
        createBlankProject(pDir, dirName.replace(/[^A-Za-z0-9]/g, "_"));
        extractZipToDir(addonZipPath, pDir);
        if (toolchainMode === "full" || toolchainMode === "missing_validator") {
          extractTarGzToDir(toolchainTarPath, pDir);
          if (toolchainMode === "missing_validator") {
            const valScript = path.join(pDir, "libs/godottsx/tools/godottsx-cli/web-export-preset.cjs");
            assert.ok(fs.existsSync(valScript), "解压后的工具链应含 web-export-preset.cjs");
            fs.rmSync(valScript, { force: true });
            assert.ok(
              fs.existsSync(path.join(pDir, "libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs")),
              "部分工具链场景应保留 CLI 本体",
            );
          }
        }
        if (preinstallTemplatePath) {
          const dst = path.join(pDir, STATIC_WEB_TEMPLATE_REL_PATH);
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.copyFileSync(preinstallTemplatePath, dst);
        }
        const gd = path.join(pDir, "_panel_case.gd");
        fs.writeFileSync(
          gd,
          [
            "extends SceneTree",
            "func _init() -> void:",
            '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
            "  var panel: Control = installer.new()",
            '  var cache_dir := OS.get_environment("GODOTTSX_CACHE_DIR").path_join("latest")',
            `  var ok := bool(panel.call("_extract_cached_archive", {"kind": "runtime", "platform": "web", "archive": "${archiveFile}", "cache_path": cache_dir.path_join("${archiveFile}")}))`,
            '  var log_text := String(panel.get("_log_box").text) if panel.get("_log_box") != null else ""',
            "  panel.free()",
            '  print("PANEL_CASE=" + JSON.stringify({"ok": ok, "log": log_text}))',
            "  quit(0)",
            "",
          ].join("\n"),
          "utf8",
        );
        const r = childProcess.spawnSync(godotBin, ["--headless", "--path", pDir, "--script", "res://_panel_case.gd"], {
          cwd: pDir,
          env: panelEnv,
          encoding: "utf8",
          timeout: 120000,
        });
        assert.equal(r.status, 0, `${dirName} 面板脚本退出异常：\n${r.stdout}\n${r.stderr}`);
        assert.ok(!/SCRIPT ERROR/i.test(r.stderr || ""), `${dirName} 出现 SCRIPT ERROR：\n${r.stderr}`);
        const l = (r.stdout || "").split(/\r?\n/).find((s) => s.startsWith("PANEL_CASE="));
        assert.ok(l, `${dirName} 缺少 PANEL_CASE 输出：\n${r.stdout}`);
        const parsed = JSON.parse(l.slice("PANEL_CASE=".length));
        return { projectDir: pDir, accepted: parsed.ok, log: parsed.log || "" };
      };

      // 5a: 无工具链 + 目标为空 + 缺同址旧模板包 -> 必须拒收且零落盘
      const noTcEmptyOld = runPanelExtractCase("07a 面板无工具链空目标旧包", {
        toolchainMode: "none",
        preinstallTemplatePath: "",
        archiveFile: "bad-no-colocated-web.tar.gz",
      });
      assert.equal(noTcEmptyOld.accepted, false);
      assert.equal(fs.existsSync(path.join(noTcEmptyOld.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(noTcEmptyOld.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(noTcEmptyOld.projectDir, managedRecordRel)), false);

      // 5b: 无工具链 + 已有有效模板 + 缺同址旧模板包 -> 必须拒收、保护既有模板、不写侧模块和受管记录
      const noTcKeepOld = runPanelExtractCase("07b 面板无工具链保旧模板", {
        toolchainMode: "none",
        preinstallTemplatePath: validTemplatePath,
        archiveFile: "bad-no-colocated-web.tar.gz",
      });
      assert.equal(noTcKeepOld.accepted, false);
      assert.equal(sha256File(path.join(noTcKeepOld.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);
      assert.equal(fs.existsSync(path.join(noTcKeepOld.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(noTcKeepOld.projectDir, managedRecordRel)), false);

      // 5b-1: 完整工具链 + 截断 Code 段不可执行 WASM（ZIP 合法、导出表齐全但 WebAssembly.Module 失败）-> 必须拒收且零落盘
      const incompleteFull = runPanelExtractCase("07b1 面板完整工具链拒收缺Code段WASM", {
        toolchainMode: "full",
        preinstallTemplatePath: "",
        archiveFile: "bad-incomplete-wasm-web.tar.gz",
      });
      assert.equal(incompleteFull.accepted, false);
      assert.equal(fs.existsSync(path.join(incompleteFull.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(incompleteFull.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(incompleteFull.projectDir, managedRecordRel)), false);
      assert.ok(/WebAssembly\.Module/.test(incompleteFull.log), `完整工具链拒收缺 Code 段 WASM 时应报告 WebAssembly.Module 错误：${incompleteFull.log}`);

      // 5b-2: 仅插件无工具链 + 同一缺 Code 段 WASM -> 必须写前拒收、零落盘并给出工具链修复提示
      const incompleteNone = runPanelExtractCase("07b2 面板无工具链拒收缺Code段WASM", {
        toolchainMode: "none",
        preinstallTemplatePath: "",
        archiveFile: "bad-incomplete-wasm-web.tar.gz",
      });
      assert.equal(incompleteNone.accepted, false);
      assert.equal(fs.existsSync(path.join(incompleteNone.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(incompleteNone.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(incompleteNone.projectDir, managedRecordRel)), false);
      assert.ok(/web-export-preset\.cjs/.test(incompleteNone.log) && /工具链/.test(incompleteNone.log), `缺少工具链提示不足：${incompleteNone.log}`);

      // 5b-3: CLI 与清单在位但仅缺 web-export-preset.cjs + 同一缺 Code 段 WASM -> 必须写前拒收且零落盘
      const incompleteMissingVal = runPanelExtractCase("07b3 面板缺校验脚本拒收缺Code段WASM", {
        toolchainMode: "missing_validator",
        preinstallTemplatePath: "",
        archiveFile: "bad-incomplete-wasm-web.tar.gz",
      });
      assert.equal(incompleteMissingVal.accepted, false);
      assert.equal(fs.existsSync(path.join(incompleteMissingVal.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(incompleteMissingVal.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(incompleteMissingVal.projectDir, managedRecordRel)), false);
      assert.ok(/web-export-preset\.cjs/.test(incompleteMissingVal.log) && /修复|更新|安装/.test(incompleteMissingVal.log), `缺校验脚本提示不足：${incompleteMissingVal.log}`);

      // 5b-4: 缺校验脚本面对正式完整 ZIP -> 仍必须写前拒收、不写任何文件，并给出可操作的工具链修复提示
      const validMissingVal = runPanelExtractCase("07b4 面板缺校验脚本拒收正式ZIP并提示修复", {
        toolchainMode: "missing_validator",
        preinstallTemplatePath: "",
        archiveFile: "godottsx-runtime-web-wasm.tar.gz",
      });
      assert.equal(validMissingVal.accepted, false);
      assert.equal(fs.existsSync(path.join(validMissingVal.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(validMissingVal.projectDir, webSideRel)), false);
      assert.equal(fs.existsSync(path.join(validMissingVal.projectDir, managedRecordRel)), false);
      assert.ok(
        /web-export-preset\.cjs/.test(validMissingVal.log) && /安装、更新或修复/.test(validMissingVal.log) && /工具链/.test(validMissingVal.log),
        `缺校验脚本对完整 ZIP 应给出可操作的修复提示：${validMissingVal.log}`,
      );

      // 5c: 有工具链 + 诊断包 -> 必须拒收且零落盘
      const withTcDiag = runPanelExtractCase("07c 面板有工具链诊断包", {
        toolchainMode: "full",
        preinstallTemplatePath: validTemplatePath,
        archiveFile: "bad-diag-web.tar.gz",
      });
      assert.equal(withTcDiag.accepted, false);
      assert.equal(sha256File(path.join(withTcDiag.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);
      assert.equal(fs.existsSync(path.join(withTcDiag.projectDir, webSideRel)), false);

      // 5d: 两种布局同时带 ZIP -> 面板必须拒收且零落盘
      const dupLayoutPanel = runPanelExtractCase("07d 面板双布局重复ZIP", {
        toolchainMode: "full",
        preinstallTemplatePath: "",
        archiveFile: "bad-dup-layout-web.tar.gz",
      });
      assert.equal(dupLayoutPanel.accepted, false);
      assert.equal(fs.existsSync(path.join(dupLayoutPanel.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(dupLayoutPanel.projectDir, webSideRel)), false);

      // 5e: 同名真实用户模板（带自定义 HTML 且通过完整校验）-> 面板必须拒收并完整保留字节且不写侧模块
      const sameNamePanel = runPanelExtractCase("07e 面板同名用户模板保护", {
        toolchainMode: "full",
        preinstallTemplatePath: customPanelSameNameZip,
        archiveFile: "godottsx-runtime-web-wasm.tar.gz",
      });
      assert.equal(sameNamePanel.accepted, false);
      assert.equal(
        Buffer.compare(fs.readFileSync(path.join(sameNamePanel.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), customPanelSameNameBytes),
        0,
      );
      assert.equal(fs.existsSync(path.join(sameNamePanel.projectDir, webSideRel)), false);

      // 5f: 不含 ZIP 的合法旧侧模块包 -> 无工具链下仍按兼容语义通过
      const legacyPanel = runPanelExtractCase("07f 面板无ZIP旧侧模块兼容", {
        toolchainMode: "none",
        preinstallTemplatePath: "",
        archiveFile: "legacy-no-zip-web.tar.gz",
      });
      assert.equal(legacyPanel.accepted, true);
      assert.equal(fs.existsSync(path.join(legacyPanel.projectDir, STATIC_WEB_TEMPLATE_REL_PATH)), false);
      assert.equal(fs.existsSync(path.join(legacyPanel.projectDir, managedRecordRel)), false);
      assert.ok(fs.existsSync(path.join(legacyPanel.projectDir, webSideRel)));

      // 5f-2: UI 队列入口（_start_standalone_http_install(["web"], false)）缺工具链/缺校验器时自动先装工具链再通过完整校验安装 Web，且不提前激活宿主扩展
      const queueWebProj = path.join(tmpRoot, "07f2 面板UI队列自动补工具链装Web");
      createBlankProject(queueWebProj, "R3PanelQueueWebOnly");
      extractZipToDir(addonZipPath, queueWebProj);
      const queueWebGd = path.join(queueWebProj, "_panel_queue_web.gd");
      fs.writeFileSync(
        queueWebGd,
        [
          "extends SceneTree",
          "func _init() -> void:",
          '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
          "  var panel: Control = installer.new()",
          `  panel.get("_mirror_or_repo_input").text = "${deadLoopback}"`,
          '  panel.call("_start_standalone_http_install", ["web"], false)',
          '  var q: Array = panel.get("_pending_http_queue")',
          "  var q_kinds: Array = []",
          "  for item in q:",
          '    q_kinds.append(String(item.get("kind", "")))',
          "  var out := {",
          '    "queueKinds": q_kinds,',
          '    "validatorInstalled": FileAccess.file_exists("res://libs/godottsx/tools/godottsx-cli/web-export-preset.cjs"),',
          '    "webInstalled": bool(installer.call("is_platform_runtime_installed", "web")),',
          '    "templateInstalled": FileAccess.file_exists("res://export_templates/web_nothreads_release.zip"),',
          '    "recordWritten": FileAccess.file_exists("res://.godottsx/managed-web-template.json"),',
          '    "extBeforeHost": FileAccess.file_exists("res://addons/godottsx_runtime/godottsx_runtime.gdextension")',
          "  }",
          "  panel.free()",
          '  print("PANEL_QUEUE_WEB=" + JSON.stringify(out))',
          "  quit(0)",
          "",
        ].join("\n"),
        "utf8",
      );
      const queueWebRun = childProcess.spawnSync(godotBin, ["--headless", "--path", queueWebProj, "--script", "res://_panel_queue_web.gd"], {
        cwd: queueWebProj,
        env: panelEnv,
        encoding: "utf8",
        timeout: 120000,
      });
      assert.equal(queueWebRun.status, 0, `面板 UI 队列装 Web 失败：\n${queueWebRun.stdout}\n${queueWebRun.stderr}`);
      assert.ok(!/SCRIPT ERROR/i.test(queueWebRun.stderr || ""), `面板 UI 队列装 Web 出现 SCRIPT ERROR：\n${queueWebRun.stderr}`);
      const qLine = (queueWebRun.stdout || "").split(/\r?\n/).find((s) => s.startsWith("PANEL_QUEUE_WEB="));
      assert.ok(qLine, `缺少 PANEL_QUEUE_WEB 输出：\n${queueWebRun.stdout}`);
      assert.deepEqual(JSON.parse(qLine.slice("PANEL_QUEUE_WEB=".length)), {
        queueKinds: ["toolchain", "runtime"],
        validatorInstalled: true,
        webInstalled: true,
        templateInstalled: true,
        recordWritten: true,
        extBeforeHost: false,
      });
      assert.equal(sha256File(path.join(queueWebProj, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);

      // 5g: 正常受支持安装完整闭环（工具链 + 拒收坏包 + 合法 Web 单包 + 保护不同名用户模板 + 宿主 + init 选中静态模板）
      const panelProj = path.join(tmpRoot, "07 打包面板真实解包与Web选择 工程");
      createBlankProject(panelProj, "R1B1PanelWebTest");
      extractZipToDir(addonZipPath, panelProj);
      const userPanelTpl = path.join(panelProj, "export_templates", "user_panel_keep.zip");
      fs.mkdirSync(path.dirname(userPanelTpl), { recursive: true });
      fs.writeFileSync(userPanelTpl, "USER_PANEL_TEMPLATE_KEEP", "utf8");

      const gdScript = path.join(panelProj, "_r1b1_panel_web_check.gd");
      fs.writeFileSync(
        gdScript,
        [
          "extends SceneTree",
          "func _run_cli(arguments: Array) -> Dictionary:",
          '  var base := ProjectSettings.globalize_path("res://")',
          '  var cli := base.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs")',
          '  var cmd := PackedStringArray([cli] + arguments + ["--project", base])',
          "  var output: Array = []",
          '  var code := OS.execute("node", cmd, output, true)',
          '  var text := "\\n".join(output).strip_edges()',
          "  var decoder := JSON.new()",
          "  var ok := decoder.parse(text) == OK and decoder.data is Dictionary",
          '  return decoder.data if ok else {"ok": code == 0, "output": text}',
          "func _init() -> void:",
          '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
          "  var panel: Control = installer.new()",
          '  panel.call("set_cli_runner", Callable(self, "_run_cli"))',
          '  var cache_dir := OS.get_environment("GODOTTSX_CACHE_DIR").path_join("latest")',
          '  var tc_ok := bool(panel.call("_extract_cached_archive", {"kind": "toolchain", "platform": "toolchain", "archive": "godottsx-toolchain.tar.gz", "cache_path": cache_dir.path_join("godottsx-toolchain.tar.gz")}))',
          '  var bad_web_accepted := bool(panel.call("_extract_cached_archive", {"kind": "runtime", "platform": "web", "archive": "bad-no-colocated-web.tar.gz", "cache_path": cache_dir.path_join("bad-no-colocated-web.tar.gz")}))',
          '  var good_web_ok := bool(panel.call("_extract_cached_archive", {"kind": "runtime", "platform": "web", "archive": "godottsx-runtime-web-wasm.tar.gz", "cache_path": cache_dir.path_join("godottsx-runtime-web-wasm.tar.gz")}))',
          '  var presets_before_init := FileAccess.file_exists("res://export_presets.cfg")',
          '  var ext_before_host := FileAccess.file_exists("res://addons/godottsx_runtime/godottsx_runtime.gdextension")',
          `  var host_ok := bool(panel.call("_extract_cached_archive", {"kind": "runtime", "platform": "${hostPlatform}", "archive": "${hostArchive.archiveName}", "cache_path": cache_dir.path_join("${hostArchive.archiveName}")}))`,
          '  panel.set("_pending_http_after_install_init", true)',
          '  panel.call("_finish_standalone_http_install")',
          "  var out := {",
          '    "toolchainUnpacked": tc_ok,',
          '    "badWebAccepted": bad_web_accepted,',
          '    "goodWebUnpacked": good_web_ok,',
          '    "presetsBeforeInit": presets_before_init,',
          '    "extBeforeHost": ext_before_host,',
          '    "hostUnpacked": host_ok,',
          '    "presetsAfterInit": FileAccess.file_exists("res://export_presets.cfg"),',
          '    "hostInitialized": bool(installer.call("is_project_initialized_for_host"))',
          "  }",
          "  panel.free()",
          '  print("R1B1_PANEL=" + JSON.stringify(out))',
          "  quit(0)",
          "",
        ].join("\n"),
        "utf8",
      );

      const panelRun = childProcess.spawnSync(
        godotBin,
        ["--headless", "--path", panelProj, "--script", "res://_r1b1_panel_web_check.gd"],
        { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 120000 },
      );
      assert.equal(panelRun.status, 0, `面板 headless 验证失败：\n${panelRun.stdout}\n${panelRun.stderr}`);
      assert.ok(!/SCRIPT ERROR/i.test(panelRun.stderr || ""), `面板出现 SCRIPT ERROR：\n${panelRun.stderr}`);
      const line = (panelRun.stdout || "").split(/\r?\n/).find((l) => l.startsWith("R1B1_PANEL="));
      assert.ok(line, `缺少 R1B1_PANEL 输出：\n${panelRun.stdout}`);
      const panelData = JSON.parse(line.slice("R1B1_PANEL=".length));
      assert.deepEqual(panelData, {
        toolchainUnpacked: true,
        badWebAccepted: false,
        goodWebUnpacked: true,
        presetsBeforeInit: false,
        extBeforeHost: false,
        hostUnpacked: true,
        presetsAfterInit: true,
        hostInitialized: true,
      });
      assert.equal(fs.readFileSync(userPanelTpl, "utf8"), "USER_PANEL_TEMPLATE_KEEP", "面板解压 Web 不得覆盖用户自备模板");
      assert.equal(sha256File(path.join(panelProj, STATIC_WEB_TEMPLATE_REL_PATH)), validTemplateInfo.templateSha256);
      const panelPreset = resolveWebExportPresetFromText(fs.readFileSync(path.join(panelProj, "export_presets.cfg"), "utf8"));
      assert.equal(panelPreset.expectStaticSingleWasm, true);
      assert.equal(panelPreset.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
      assert.equal(panelPreset.threadSupport, false);
      report.panelGodotHeadless = {
        ran: true,
        passed: true,
        noToolchainEmptyOldRejected: true,
        noToolchainExistingOldRejected: true,
        incompleteWasmFullToolchainRejected: true,
        incompleteWasmNoToolchainRejected: true,
        incompleteWasmMissingValidatorRejected: true,
        validZipMissingValidatorRejectedWithHint: true,
        uiQueueAutoToolchainWebPassed: true,
        withToolchainDiagRejected: true,
        duplicateLayoutRejected: true,
        sameNameCustomTemplateProtected: true,
        legacyNoZipCompatAccepted: true,
        ...panelData,
      };
    }

    report.ok = true;
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, JSON.stringify(report, null, 2) + "\n", "utf8");
    }
    console.log(
      `Standalone Web template distribution & preset regression passed (host=${hostPlatform}, panelGodot=${report.panelGodotHeadless.ran}).`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
