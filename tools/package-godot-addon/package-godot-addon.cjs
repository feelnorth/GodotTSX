#!/usr/bin/env node
"use strict";

// 打包可上传 Godot Asset Library 与 GitHub Releases 的独立插件包（godottsx-addon.zip）
// 以及配套轻量独立工具链压缩包（godottsx-toolchain.tar.gz），实现“零 clone 仓库、编辑器内类 HybridCLR 一键安装”。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const repoRoot = path.resolve(__dirname, "..", "..");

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
    const compressed = zlib.deflateRawSync(rawBuf, { level: 9 });
    const useStore = compressed.length >= rawBuf.length;
    const body = useStore ? rawBuf : compressed;
    const method = useStore ? 0 : 8;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, body);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + body.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function parseArgs(argv) {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  const options = {
    outDir: path.join(repoRoot, ".generated-checks", "godot-addon-dist"),
    version: process.env.GODOTTSX_RELEASE_TAG || `v${pkg.version || "0.1.0"}`,
    repo: process.env.GODOTTSX_RELEASE_REPO || "feelnorth/GodotTSX",
    skipToolchain: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      options.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--out=")) {
      options.outDir = path.resolve(arg.slice("--out=".length));
    } else if (arg === "--version" && argv[i + 1]) {
      options.version = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith("--version=")) {
      options.version = arg.slice("--version=".length).trim();
    } else if (arg === "--repo" && argv[i + 1]) {
      options.repo = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg === "--skip-toolchain") {
      options.skipToolchain = true;
    }
  }
  return options;
}

function collectEditorAddonEntries(version, repo) {
  const entries = [];
  const editorDir = path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_editor");
  if (!fs.existsSync(editorDir)) {
    throw new Error(`未找到 GodotTSX Studio 插件源目录：${editorDir}`);
  }
  const skippedFiles = new Set(["godottsx_cli_hint.json"]);
  for (const item of fs.readdirSync(editorDir, { withFileTypes: true })) {
    if (!item.isFile()) continue;
    if (skippedFiles.has(item.name)) continue;
    if (item.name.endsWith(".uid")) continue;
    entries.push({
      name: `addons/godottsx_editor/${item.name}`,
      data: fs.readFileSync(path.join(editorDir, item.name)),
    });
  }

  const manifest = {
    schema: "godottsx-installer-manifest-v1",
    version,
    repo,
    packagedAt: new Date().toISOString(),
  };
  entries.push({
    name: "addons/godottsx_editor/installer_manifest.json",
    data: Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8"),
  });

  const gdextPath = path.join(
    repoRoot,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "godottsx_runtime.gdextension",
  );
  if (!fs.existsSync(gdextPath)) {
    throw new Error(`未找到 godottsx_runtime.gdextension：${gdextPath}`);
  }
  // 随模板存放，避免在运行库 DLL 尚未安装前放入 addons/godottsx_runtime/ 导致 Godot 启动报红或 scan() 时重载崩溃
  entries.push({
    name: "addons/godottsx_editor/templates/godottsx_runtime.gdextension.template",
    data: fs.readFileSync(gdextPath),
  });

  const licensePath = path.join(repoRoot, "LICENSE");
  if (fs.existsSync(licensePath)) {
    entries.push({
      name: "addons/godottsx_editor/LICENSE",
      data: fs.readFileSync(licensePath),
    });
  }

  const quickReadme = [
    "# GodotTSX Studio Addon",
    "",
    "1. Copy the `addons/` folder into your Godot 4.6.2+ project root.",
    "2. Open **Project -> Project Settings -> Plugins** and enable **GodotTSX Studio**.",
    "3. In the popped-up **GodotTSX Installer** window, click **「一键安装并初始化当前项目」** to automatically download & cache the runtime binary and configure TypeScript.",
    "4. Click **「重启编辑器激活插件」** and start writing `.ts` scripts!",
    "",
    `Repository: https://github.com/${repo}`,
    `Version: ${version}`,
    "",
  ].join("\n");
  entries.push({
    name: "addons/godottsx_editor/README.md",
    data: Buffer.from(quickReadme, "utf8"),
  });

  return entries;
}

function copyDirFiltered(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const item of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, item.name);
    const dst = path.join(dstDir, item.name);
    if (item.isDirectory()) {
      copyDirFiltered(src, dst);
    } else if (item.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

function buildToolchainTarball(outTarPath) {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-toolchain-stage-"));
  try {
    const dstCliRoot = path.join(stageDir, "libs", "godottsx");
    fs.mkdirSync(dstCliRoot, { recursive: true });
    fs.writeFileSync(path.join(dstCliRoot, ".gdignore"), "", "utf8");

    const gdextSrc = path.join(
      repoRoot,
      "godot-js-bridge-demo",
      "addons",
      "godottsx_runtime",
      "godottsx_runtime.gdextension",
    );
    const gdextDst = path.join(stageDir, "addons", "godottsx_runtime", "godottsx_runtime.gdextension");
    fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
    fs.copyFileSync(gdextSrc, gdextDst);

    const distJsCore = path.join(repoRoot, "dist", "js-core");
    if (fs.existsSync(distJsCore)) {
      copyDirFiltered(distJsCore, path.join(dstCliRoot, "types"));
    }

    const cliToolsToCopy = [
      "godottsx-cli",
      "godottsx-script-metadata",
      "godottsx-trim",
      "godottsx-bundle-crypto",
      "godottsx-obfuscator",
      "godottsx-vector-scalarizer",
      "godottsx-hotupdate",
      "godottsx-aot",
      "native-runtime-build-toolchain",
    ];
    for (const toolName of cliToolsToCopy) {
      const src = path.join(repoRoot, "tools", toolName);
      if (fs.existsSync(src)) {
        copyDirFiltered(src, path.join(dstCliRoot, "tools", toolName));
      }
    }

    const tarRes = childProcess.spawnSync("tar", ["-czf", outTarPath, "-C", stageDir, "."], {
      encoding: "utf8",
    });
    if (tarRes.error || tarRes.status !== 0) {
      throw new Error(`打包 godottsx-toolchain.tar.gz 失败：${tarRes.stderr || tarRes.error?.message}`);
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function packageGodotAddon(rawArgv = process.argv.slice(2)) {
  const options = parseArgs(rawArgv);
  fs.mkdirSync(options.outDir, { recursive: true });

  const entries = collectEditorAddonEntries(options.version, options.repo);
  const zipBuf = buildZipBuffer(entries);
  const addonZipPath = path.join(options.outDir, "godottsx-addon.zip");
  fs.writeFileSync(addonZipPath, zipBuf);
  const addonSha256 = crypto.createHash("sha256").update(zipBuf).digest("hex");

  let toolchainTarPath = "";
  let toolchainBytes = 0;
  if (!options.skipToolchain) {
    toolchainTarPath = path.join(options.outDir, "godottsx-toolchain.tar.gz");
    buildToolchainTarball(toolchainTarPath);
    toolchainBytes = fs.statSync(toolchainTarPath).size;
  }

  const report = {
    ok: true,
    version: options.version,
    addonZipPath,
    addonBytes: zipBuf.length,
    addonSha256,
    entryCount: entries.length,
    entries: entries.map((e) => e.name),
    toolchainTarPath,
    toolchainBytes,
  };
  return report;
}

if (require.main === module) {
  const report = packageGodotAddon();
  console.log(JSON.stringify(report, null, 2));
}

module.exports = {
  buildZipBuffer,
  collectEditorAddonEntries,
  packageGodotAddon,
};
