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
const { buildCurrentCommonJsSdk } = require("./sdk-commonjs-builder.cjs");
const { stageStandaloneWebExportTools } = require("./standalone-web-tools.cjs");

const repoRoot = path.resolve(__dirname, "..", "..");

const STANDALONE_TOOL_FILES = Object.freeze([
  "tools/godottsx-cli/godottsx-cli.cjs",
  "tools/godottsx-cli/web-export-preset.cjs",
  "tools/godottsx-script-metadata/project-typescript.cjs",
  "tools/godottsx-script-metadata/lifecycle-migration.cjs",
  "tools/godottsx-script-metadata/parse-godottsx-script-metadata.cjs",
  "tools/godottsx-script-metadata/gdclass-lifecycle.cjs",
  "tools/godottsx-script-metadata/gdclass-lifecycle.json",
  "tools/godottsx-trim/trim-config-and-scanner.cjs",
  "tools/godottsx-project-types/generate-project-env-dts.cjs",
  "tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs",
  "tools/godottsx-vector-scalarizer/inline-struct-cursors.cjs",
  "tools/godottsx-vector-scalarizer/inline-private-class-fields.cjs",
  "tools/godottsx-asset-bundle/pck-writer.cjs",
  "tools/godottsx-asset-bundle/bundle-config.cjs",
  "tools/godottsx-asset-bundle/compile-asset-bundles.cjs",
  "tools/native-runtime-build-toolchain/download-runtime-binaries.cjs",
]);

const STANDALONE_HOTUPDATE_SCRIPT_FILES = Object.freeze([
  "tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs",
  "tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs",
  "tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs",
  "tools/godottsx-hotupdate/symbolicate-hotupdate-error.cjs",
]);

const STANDALONE_WINDOWS_EXPORT_FILES = Object.freeze([
  "tools/godottsx-cli/standalone-windows-export.cjs",
  "tools/godottsx-obfuscator/ast-obfuscator.cjs",
]);

const STANDALONE_HOTUPDATE_WASM_COMPILER_REL = "tools/godottsx-hotupdate/bin/qjs_compiler.wasm";
const STANDALONE_HOTUPDATE_WASM_VM_BR_REL = "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br";
const STANDALONE_HOTUPDATE_WASM_VM_RAW_REL = "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm";
const QUICKJS_NG_LICENSE_SRC_REL = "native/godottsx_runtime/third_party/quickjs-ng/LICENSE";
const QUICKJS_NG_LICENSE_DST_REL = "licenses/quickjs-ng-LICENSE.txt";
const THIRD_PARTY_NOTICES_REL = "THIRD_PARTY_NOTICES.md";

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

const SEMVER_CORE_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function readRootProductBaseVersion() {
  const pkgPath = path.join(repoRoot, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const raw = String(pkg && pkg.version ? pkg.version : "").trim();
  if (!SEMVER_CORE_RE.test(raw)) {
    throw new Error(`根 package.json 缺少合法的基础语义版本（期望 MAJOR.MINOR.PATCH，实际 ${JSON.stringify(raw)}）：${pkgPath}`);
  }
  return raw;
}

function parseArgs(argv) {
  const baseVersion = readRootProductBaseVersion();
  const envTag = String(process.env.GODOTTSX_RELEASE_TAG || "").trim();
  const options = {
    outDir: path.join(repoRoot, ".generated-checks", "godot-addon-dist"),
    baseVersion,
    version: envTag || `v${baseVersion}`,
    repo: String(process.env.GODOTTSX_RELEASE_REPO || "feelnorth/GodotTSX").trim() || "feelnorth/GodotTSX",
    skipToolchain: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      options.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--out=")) {
      options.outDir = path.resolve(arg.slice("--out=".length));
    } else if (arg === "--version" && argv[i + 1] !== undefined) {
      const explicit = String(argv[i + 1]).trim();
      if (!explicit) {
        throw new Error("参数 --version 不能为空。");
      }
      options.version = explicit;
      i += 1;
    } else if (arg.startsWith("--version=")) {
      const explicit = arg.slice("--version=".length).trim();
      if (!explicit) {
        throw new Error("参数 --version 不能为空。");
      }
      options.version = explicit;
    } else if (arg === "--repo" && argv[i + 1]) {
      options.repo = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
    } else if (arg === "--skip-toolchain") {
      options.skipToolchain = true;
    }
  }
  if (!options.version) {
    throw new Error("无法解析有效的打包版本标识。");
  }
  return options;
}

function collectEditorAddonEntries(version, repo, baseVersion = readRootProductBaseVersion()) {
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
    baseVersion,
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
    `This lightweight editor package belongs to GodotTSX release \`${version}\`. Keep addon, toolchain, and runtime archives from the same release.`,
    `此轻量编辑器插件属于 GodotTSX \`${version}\` 发行条目的一部分，请勿混用不同版本的资产。`,
    "",
    "## First steps / 快速开始",
    "1. Download `godottsx-addon.zip`, `godottsx-toolchain.tar.gz`, the runtime archive(s) you need (e.g., `godottsx-runtime-windows-x86_64.tar.gz`, `godottsx-runtime-macos-universal.tar.gz`, `godottsx-runtime-linux-x86_64.tar.gz`, `godottsx-runtime-android.tar.gz`, `godottsx-runtime-ios.tar.gz`, `godottsx-runtime-web-wasm.tar.gz`, or `godottsx-runtime-all-platforms.tar.gz`), and `SHA256SUMS.txt` from the same release entry, and verify the selected archives against `SHA256SUMS.txt` before extracting or copying.",
    "   从同一个发行条目下载插件、独立工具链、所需运行时归档和 `SHA256SUMS.txt`，在解压和复制前先按 `SHA256SUMS.txt` 校验所选归档。",
    "2. Extract `addons/` into a Godot 4.6+ (4.6 / 4.7 / 4.8) project root (keep existing scenes, scripts, and config). For Godot Asset Library installation, use `godottsx-assetlib.zip` which wraps `addons/` in a single root folder for Godot's default 'Ignore asset root' behavior.",
    "   将 `addons/` 解压到 Godot 4.6+（4.6 / 4.7 / 4.8）项目根目录（保留项目原有场景、脚本和配置）。若通过 Godot 官方插件商店安装，请使用自带顶层外壳目录的 `godottsx-assetlib.zip`。",
    "3. Open **Project -> Project Settings -> Plugins** and enable **GodotTSX Studio**.",
    "   打开 **项目 -> 项目设置 -> 插件**，启用 **GodotTSX Studio**。",
    `4. In **GodotTSX Installer**, select release tag \`${version}\` (or \`latest\` for the newest formal release), choose \`compact\` or \`speed\`, and click **「一键安装所选平台并初始化项目」**.`,
    `   在 **GodotTSX Installer** 中，选择发布标签 \`${version}\`（或保持 \`latest\` 获取最新正式版），选择 \`compact\` 或 \`speed\`，再点击 **「一键安装所选平台并初始化项目」**。`,
    "5. Click **「重启编辑器激活插件」**, then create a `.ts` script and run the project.",
    "   点击 **「重启编辑器激活插件」**，然后创建 `.ts` 脚本并运行场景。",
    "",
    "## 离线安装 / Offline install",
    "Before clicking install in an offline environment, either extract `godottsx-toolchain.tar.gz` into the project root or place it alongside the verified runtime archive(s) and `SHA256SUMS.txt` under `%USERPROFILE%\\.godottsx\\cache\\<releaseTag>\\`.",
    "离线环境点击安装前，请先把 `godottsx-toolchain.tar.gz` 解压到项目根目录（或与已校验的运行时归档、`SHA256SUMS.txt` 一起放入 `%USERPROFILE%\\.godottsx\\cache\\<releaseTag>\\`）。",
    "",
    "You can also run the standalone CLI from the project root:",
    `\`node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs install-runtime --project "<project>" --platforms host --profile compact --version ${version} --with-starter\``,
    `也可以在项目根目录运行独立 CLI 完成离线安装与 \`doctor\` 检查（将标签设为 \`${version}\`）。`,
    "",
    "Full bilingual documentation / 完整双语文档：",
    `- 中文文档：https://github.com/${repo}/blob/main/doc/README.md`,
    `- English Docs: https://github.com/${repo}/blob/main/doc/en/README.md`,
    `- Releases: https://github.com/${repo}/releases`,
    "",
    "Help: `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs --help`",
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

function copyDtsTree(srcDir, dstDir, relPrefix = "") {
  const copied = [];
  if (!fs.existsSync(srcDir)) return copied;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const item of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, item.name);
    const dst = path.join(dstDir, item.name);
    const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      copied.push(...copyDtsTree(src, dst, rel));
    } else if (item.isFile() && item.name.endsWith(".d.ts")) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      copied.push(rel);
    }
  }
  copied.sort();
  return copied;
}

function collectRelativeFileList(rootDir, baseDir = rootDir) {
  const out = [];
  for (const item of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const abs = path.join(rootDir, item.name);
    if (item.isDirectory()) {
      out.push(...collectRelativeFileList(abs, baseDir));
    } else if (item.isFile()) {
      out.push(path.relative(baseDir, abs).replace(/\\/g, "/"));
    }
  }
  out.sort();
  return out;
}

function copyMinimalTypeScriptCompiler(dstTsDir) {
  const srcTsDir = path.join(repoRoot, "node_modules", "typescript");
  if (!fs.existsSync(srcTsDir)) {
    throw new Error(`未找到打包所需的 TypeScript 编译器依赖：${srcTsDir}（请先执行 npm ci）。`);
  }
  const pkgPath = path.join(srcTsDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const requiredTopFiles = ["package.json", "LICENSE.txt", "ThirdPartyNoticeText.txt"];
  const copied = [];
  fs.mkdirSync(path.join(dstTsDir, "lib"), { recursive: true });

  for (const fileName of requiredTopFiles) {
    const src = path.join(srcTsDir, fileName);
    if (!fs.existsSync(src)) {
      throw new Error(`TypeScript 包缺少必需文件：${src}`);
    }
    fs.copyFileSync(src, path.join(dstTsDir, fileName));
    copied.push(`node_modules/typescript/${fileName}`);
  }

  const tsJsSrc = path.join(srcTsDir, "lib", "typescript.js");
  if (!fs.existsSync(tsJsSrc)) {
    throw new Error(`TypeScript 包缺少核心编译库：${tsJsSrc}`);
  }
  fs.copyFileSync(tsJsSrc, path.join(dstTsDir, "lib", "typescript.js"));
  copied.push("node_modules/typescript/lib/typescript.js");

  const srcLibDir = path.join(srcTsDir, "lib");
  const libDtsFiles = fs
    .readdirSync(srcLibDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith("lib") && entry.name.endsWith(".d.ts"))
    .map((entry) => entry.name)
    .sort();
  if (libDtsFiles.length === 0) {
    throw new Error(`TypeScript 包缺少标准库声明文件（lib*.d.ts）：${srcLibDir}`);
  }
  for (const name of libDtsFiles) {
    fs.copyFileSync(path.join(srcLibDir, name), path.join(dstTsDir, "lib", name));
    copied.push(`node_modules/typescript/lib/${name}`);
  }

  return {
    version: String(pkg.version || "unknown"),
    license: String(pkg.license || "Apache-2.0"),
    files: copied,
  };
}

function resolveGitRevShort() {
  try {
    return childProcess
      .execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" })
      .trim();
  } catch {
    return "release";
  }
}

function resolveGitCommitFull() {
  const explicit = String(process.env.GODOTTSX_SOURCE_COMMIT || "").trim();
  if (/^[0-9a-f]{40}$/i.test(explicit)) {
    return explicit.toLowerCase();
  }
  try {
    const full = childProcess
      .execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" })
      .trim();
    if (/^[0-9a-f]{40}$/i.test(full)) {
      return full.toLowerCase();
    }
  } catch {
    // 非 Git 目录打包时留空，由下游显式校验处理
  }
  return "";
}

function resolveGitWorktreeDirty() {
  if (!fs.existsSync(path.join(repoRoot, ".git"))) {
    return null;
  }
  try {
    const out = childProcess
      .execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" })
      .trim();
    return out.length > 0;
  } catch {
    return null;
  }
}

function assertGitTrackedIfGitRepo(relPaths) {
  if (!fs.existsSync(path.join(repoRoot, ".git"))) {
    return;
  }
  for (const relPath of relPaths) {
    const res = childProcess.spawnSync("git", ["ls-files", "--error-unmatch", relPath], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    if (res.error || res.status !== 0) {
      throw new Error(`热更新预编译二进制必须来自受版本控制的仓库源件：${relPath}`);
    }
  }
}

function sha256Buf(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function stageStandaloneHotUpdateTools(dstCliRoot, licenseFiles) {
  // 1. 仅按显式清单复制热更新与离线符号化必需脚本（不拷贝 build-hotupdate-wasm-vm.cjs 等源码构建脚本）
  for (const relScript of STANDALONE_HOTUPDATE_SCRIPT_FILES) {
    const src = path.join(repoRoot, relScript);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
      throw new Error(`独立工具链缺少热更新必需脚本：${relScript}`);
    }
    const dst = path.join(dstCliRoot, relScript);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }

  // 2. 校验两份受版本控制的预编译热更新二进制（原样复制，不加入未压缩 VM）
  assertGitTrackedIfGitRepo([
    STANDALONE_HOTUPDATE_WASM_COMPILER_REL,
    STANDALONE_HOTUPDATE_WASM_VM_BR_REL,
    STANDALONE_HOTUPDATE_WASM_VM_RAW_REL,
  ]);

  const compilerSrc = path.join(repoRoot, STANDALONE_HOTUPDATE_WASM_COMPILER_REL);
  const vmBrSrc = path.join(repoRoot, STANDALONE_HOTUPDATE_WASM_VM_BR_REL);
  const vmRawSrc = path.join(repoRoot, STANDALONE_HOTUPDATE_WASM_VM_RAW_REL);
  for (const [label, absPath] of [
    ["热更新编译器 WASM", compilerSrc],
    ["热更新压缩运行 VM", vmBrSrc],
    ["热更新受管原始 VM", vmRawSrc],
  ]) {
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile() || fs.statSync(absPath).size <= 0) {
      throw new Error(`独立工具链打包缺少有效${label}：${absPath}`);
    }
  }

  const compilerBytes = fs.readFileSync(compilerSrc);
  const compilerMod = new WebAssembly.Module(compilerBytes);
  const compilerExports = new Map(WebAssembly.Module.exports(compilerMod).map((e) => [e.name, e.kind]));
  if (
    compilerExports.get("memory") !== "memory" ||
    compilerExports.get("jb_qjs_compile_commonjs_bytecode") !== "function" ||
    compilerExports.get("jb_hu_init") !== "function" ||
    compilerExports.get("jb_hu_alloc") !== "function" ||
    compilerExports.get("jb_hu_free") !== "function" ||
    compilerExports.get("jb_hu_get_last_error") !== "function"
  ) {
    throw new Error(`预编译热更新编译器导出接口不符合预期：${STANDALONE_HOTUPDATE_WASM_COMPILER_REL}`);
  }

  const vmBrBytes = fs.readFileSync(vmBrSrc);
  const vmRawBytes = fs.readFileSync(vmRawSrc);
  const vmDecompressed = zlib.brotliDecompressSync(vmBrBytes);
  if (!vmDecompressed.equals(vmRawBytes)) {
    throw new Error(
      `压缩运行 VM（${STANDALONE_HOTUPDATE_WASM_VM_BR_REL}）Brotli 解压结果与受管原件（${STANDALONE_HOTUPDATE_WASM_VM_RAW_REL}）不一致。`,
    );
  }
  const vmMod = new WebAssembly.Module(vmDecompressed);
  const vmExports = new Map(WebAssembly.Module.exports(vmMod).map((e) => [e.name, e.kind]));
  if (
    vmExports.get("memory") !== "memory" ||
    vmExports.get("jb_hu_init") !== "function" ||
    vmExports.get("jb_hu_dispose") !== "function" ||
    vmExports.get("jb_hu_alloc") !== "function" ||
    vmExports.get("jb_hu_free") !== "function" ||
    vmExports.get("jb_hu_set_master_key") !== "function" ||
    vmExports.get("jb_hu_load_vendor_jse") !== "function" ||
    vmExports.get("jb_hu_load_jse") !== "function" ||
    vmExports.get("jb_hu_instantiate_gdclass") !== "function" ||
    vmExports.get("jb_hu_call_instance_json") !== "function"
  ) {
    throw new Error(`压缩运行 VM 解压后缺少必需运行接口：${STANDALONE_HOTUPDATE_WASM_VM_BR_REL}`);
  }
  if (vmExports.has("jb_qjs_compile_commonjs_bytecode")) {
    throw new Error(`压缩运行 VM 不得为编译器副本（检测到 jb_qjs_compile_commonjs_bytecode）：${STANDALONE_HOTUPDATE_WASM_VM_BR_REL}`);
  }

  const compilerDst = path.join(dstCliRoot, STANDALONE_HOTUPDATE_WASM_COMPILER_REL);
  const vmBrDst = path.join(dstCliRoot, STANDALONE_HOTUPDATE_WASM_VM_BR_REL);
  fs.mkdirSync(path.dirname(compilerDst), { recursive: true });
  fs.writeFileSync(compilerDst, compilerBytes);
  fs.writeFileSync(vmBrDst, vmBrBytes);

  // 3. 按 THIRD_PARTY_NOTICES.md 随附 QuickJS-ng 完整 MIT 许可及第三方声明并登记
  const qjsLicenseSrc = path.join(repoRoot, QUICKJS_NG_LICENSE_SRC_REL);
  const noticesSrc = path.join(repoRoot, THIRD_PARTY_NOTICES_REL);
  if (!fs.existsSync(qjsLicenseSrc) || !fs.statSync(qjsLicenseSrc).isFile()) {
    throw new Error(`缺少 QuickJS-ng 完整许可文件：${QUICKJS_NG_LICENSE_SRC_REL}`);
  }
  if (!fs.existsSync(noticesSrc) || !fs.statSync(noticesSrc).isFile()) {
    throw new Error(`缺少第三方声明文件：${THIRD_PARTY_NOTICES_REL}`);
  }
  const qjsLicenseText = fs.readFileSync(qjsLicenseSrc, "utf8");
  if (!qjsLicenseText.includes("MIT License") || !qjsLicenseText.includes("Fabrice Bellard")) {
    throw new Error(`QuickJS-ng 许可文件内容异常：${QUICKJS_NG_LICENSE_SRC_REL}`);
  }
  const qjsLicenseDst = path.join(dstCliRoot, QUICKJS_NG_LICENSE_DST_REL);
  fs.mkdirSync(path.dirname(qjsLicenseDst), { recursive: true });
  fs.copyFileSync(qjsLicenseSrc, qjsLicenseDst);
  fs.copyFileSync(noticesSrc, path.join(dstCliRoot, THIRD_PARTY_NOTICES_REL));
  licenseFiles.push(THIRD_PARTY_NOTICES_REL, QUICKJS_NG_LICENSE_DST_REL);

  return {
    scriptFiles: [...STANDALONE_HOTUPDATE_SCRIPT_FILES],
    wasmAssets: {
      compiler: {
        path: STANDALONE_HOTUPDATE_WASM_COMPILER_REL,
        bytes: compilerBytes.length,
        sha256: sha256Buf(compilerBytes),
      },
      vmBrotli: {
        path: STANDALONE_HOTUPDATE_WASM_VM_BR_REL,
        bytes: vmBrBytes.length,
        sha256: sha256Buf(vmBrBytes),
        decompressedBytes: vmDecompressed.length,
        decompressedSha256: sha256Buf(vmDecompressed),
      },
    },
    thirdPartyNotices: {
      quickjsNg: {
        version: "0.15.0",
        license: "MIT",
        licenseFile: QUICKJS_NG_LICENSE_DST_REL,
        noticesFile: THIRD_PARTY_NOTICES_REL,
      },
    },
  };
}

function stageStandaloneWindowsExportTools(dstCliRoot) {
  const staged = [];
  for (const relScript of STANDALONE_WINDOWS_EXPORT_FILES) {
    const src = path.join(repoRoot, relScript);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile() || fs.statSync(src).size <= 0) {
      throw new Error(`独立工具链缺少 Windows 导出必需模块：${relScript}`);
    }
    const text = fs.readFileSync(src, "utf8");
    if (/(?:^|[^A-Za-z0-9_])[A-Za-z]:\\/.test(text)) {
      throw new Error(`独立工具链 Windows 导出模块不得包含本机绝对盘符路径：${relScript}`);
    }
    const dst = path.join(dstCliRoot, relScript);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    staged.push(relScript);
  }
  return {
    mode: "standalone-v8-signed-bytecode",
    scriptFiles: staged,
  };
}

function buildToolchainTarball(outTarPath, options = {}) {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-toolchain-stage-"));
  try {
    const dstCliRoot = path.join(stageDir, "libs", "godottsx");
    fs.mkdirSync(dstCliRoot, { recursive: true });
    fs.writeFileSync(path.join(dstCliRoot, ".gdignore"), "", "utf8");

    const licenseFiles = [];
    const repoLicensePath = path.join(repoRoot, "LICENSE");
    if (fs.existsSync(repoLicensePath)) {
      fs.copyFileSync(repoLicensePath, path.join(dstCliRoot, "LICENSE"));
      licenseFiles.push("LICENSE");
    }

    // 工具链只存放 .gdextension 模板，不在宿主运行库到位前提前激活 addons/godottsx_runtime/godottsx_runtime.gdextension
    const gdextSrc = path.join(
      repoRoot,
      "godot-js-bridge-demo",
      "addons",
      "godottsx_runtime",
      "godottsx_runtime.gdextension",
    );
    if (!fs.existsSync(gdextSrc)) {
      throw new Error(`未找到 godottsx_runtime.gdextension：${gdextSrc}`);
    }
    const gdextTemplateText = fs
      .readFileSync(gdextSrc, "utf8")
      .replace(/^\s*reloadable\s*=\s*true\s*$/m, "reloadable = false");
    const gdextTemplateDst = path.join(dstCliRoot, "templates", "godottsx_runtime.gdextension.template");
    fs.mkdirSync(path.dirname(gdextTemplateDst), { recursive: true });
    fs.writeFileSync(gdextTemplateDst, gdextTemplateText, "utf8");

    // 1. 仅收齐 .d.ts 类型声明到 prebuilt/types/（避免与 init 输出目录 libs/godottsx/types/ 原地覆盖，且不夹带未用的 ESM .js）
    const distJsCore = path.join(repoRoot, "dist", "js-core");
    const prebuiltTypesDir = path.join(dstCliRoot, "prebuilt", "types");
    const declarationFiles = copyDtsTree(distJsCore, prebuiltTypesDir);
    if (!declarationFiles.includes("index.d.ts") || !declarationFiles.includes("generated/godot.typed.generated.d.ts")) {
      throw new Error(`dist/js-core 缺少必需的 .d.ts 类型声明（当前仅找到 ${declarationFiles.length} 个）。`);
    }
    fs.writeFileSync(path.join(prebuiltTypesDir, "godot.d.ts"), 'export * from "./index.js";\n', "utf8");
    declarationFiles.push("godot.d.ts");
    declarationFiles.sort();

    // 2. 打包阶段预生成 compact 与 speed 两套真实 CommonJS SDK 到 prebuilt/sdk/<profile>/
    const profiles = {};
    for (const profile of ["compact", "speed"]) {
      const profileDir = path.join(dstCliRoot, "prebuilt", "sdk", profile);
      const sdkBuild = buildCurrentCommonJsSdk(repoRoot, profileDir, profile);
      profiles[profile] = {
        moduleCount: sdkBuild.modules.length,
        modules: sdkBuild.modules.map((m) => ({
          module: m.module,
          bytes: m.bytes,
          sha256: m.sha256,
        })),
      };
    }

    // 3. 按明确清单复制独立工具链必需的脚本与数据文件（不复制 tests/ 或仓库专用构建/打包目录）
    for (const relToolFile of STANDALONE_TOOL_FILES) {
      const src = path.join(repoRoot, relToolFile);
      if (!fs.existsSync(src)) {
        throw new Error(`独立工具链缺少必需脚本：${relToolFile}`);
      }
      const dst = path.join(dstCliRoot, relToolFile);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    // 3b. 按显式分类清单收齐独立 Web H5 / 微信 / 抖音小游戏打包工具、预处理清单、宿主适配器与独立 SDK 裁剪索引
    const webExportTools = stageStandaloneWebExportTools(repoRoot, dstCliRoot);

    // 3c. 按显式清单收齐独立小游戏热更新编译、离线符号化脚本、两份受控预编译 WASM 及 QuickJS-ng 完整许可
    const hotUpdateTools = stageStandaloneHotUpdateTools(dstCliRoot, licenseFiles);

    // 3d. 按显式最小清单收齐独立 Windows 保护导出模块与既有混淆器（不复制原生构建链、链接器或 AOT C++ 源码）
    const windowsProtectedExport = stageStandaloneWindowsExportTools(dstCliRoot);

    // 4. 打包最小运行期 TypeScript 编译器与许可文件，避免消费者被迫执行 npm install
    const tsBundle = copyMinimalTypeScriptCompiler(path.join(dstCliRoot, "node_modules", "typescript"));
    licenseFiles.push(
      "node_modules/typescript/LICENSE.txt",
      "node_modules/typescript/ThirdPartyNoticeText.txt",
    );

    const baseVersion = options.baseVersion || readRootProductBaseVersion();
    const resolvedVersion = String(options.version || "").trim() || `v${baseVersion}`;
    const resolvedRepo = String(options.repo || "feelnorth/GodotTSX").trim() || "feelnorth/GodotTSX";
    const gitCommit = resolveGitCommitFull();
    const sourceWorktreeDirty = resolveGitWorktreeDirty();
    const toolchainManifest = {
      schema: "godottsx-standalone-toolchain-v1",
      version: resolvedVersion,
      baseVersion,
      repo: resolvedRepo,
      gitRev: resolveGitRevShort(),
      ...(gitCommit ? { gitCommit } : {}),
      ...(sourceWorktreeDirty !== null ? { sourceWorktreeDirty } : {}),
      typescript: {
        version: tsBundle.version,
        license: tsBundle.license,
      },
      declarationCount: declarationFiles.length,
      declarations: declarationFiles,
      profiles,
      toolFiles: [...STANDALONE_TOOL_FILES],
      webExportTools,
      hotUpdateTools,
      windowsProtectedExport,
      licenseFiles,
    };
    fs.writeFileSync(
      path.join(dstCliRoot, "prebuilt", "toolchain-manifest.json"),
      JSON.stringify(toolchainManifest, null, 2) + "\n",
      "utf8",
    );

    const toolchainEntries = collectRelativeFileList(stageDir);
    const tarRes = childProcess.spawnSync("tar", ["-czf", outTarPath, "-C", stageDir, "libs"], {
      encoding: "utf8",
    });
    if (tarRes.error || tarRes.status !== 0) {
      throw new Error(`打包 godottsx-toolchain.tar.gz 失败：${tarRes.stderr || tarRes.error?.message}`);
    }
    return {
      toolchainEntries,
      toolchainManifest,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function packageGodotAddon(rawArgv = process.argv.slice(2)) {
  const options = parseArgs(rawArgv);
  fs.mkdirSync(options.outDir, { recursive: true });

  const entries = collectEditorAddonEntries(options.version, options.repo, options.baseVersion);
  const zipBuf = buildZipBuffer(entries);
  const addonZipPath = path.join(options.outDir, "godottsx-addon.zip");
  fs.writeFileSync(addonZipPath, zipBuf);
  const addonSha256 = crypto.createHash("sha256").update(zipBuf).digest("hex");

  // Also emit a Godot Asset Library archive wrapped in a single top-level root
  // folder (`godottsx-<version>/addons/godottsx_editor/...`) so Godot's default
  // `Ignore asset root` installer option strips only the wrapper folder and
  // lands the plugin cleanly at `res://addons/godottsx_editor/`.
  const safeRootName = `godottsx-${String(options.version || "addon").replace(/[^A-Za-z0-9._-]+/g, "-")}`;
  const assetLibEntries = entries.map((entry) => ({
    name: `${safeRootName}/${entry.name}`,
    data: entry.data,
  }));
  const assetLibZipBuf = buildZipBuffer(assetLibEntries);
  const assetLibZipPath = path.join(options.outDir, "godottsx-assetlib.zip");
  fs.writeFileSync(assetLibZipPath, assetLibZipBuf);
  const assetLibSha256 = crypto.createHash("sha256").update(assetLibZipBuf).digest("hex");

  let toolchainTarPath = "";
  let toolchainBytes = 0;
  let toolchainSha256 = "";
  let toolchainEntries = [];
  let toolchainManifest = null;
  if (!options.skipToolchain) {
    toolchainTarPath = path.join(options.outDir, "godottsx-toolchain.tar.gz");
    const built = buildToolchainTarball(toolchainTarPath, options);
    const tarBuf = fs.readFileSync(toolchainTarPath);
    toolchainBytes = tarBuf.length;
    toolchainSha256 = crypto.createHash("sha256").update(tarBuf).digest("hex");
    toolchainEntries = built.toolchainEntries;
    toolchainManifest = built.toolchainManifest;
  }

  const report = {
    ok: true,
    version: options.version,
    baseVersion: options.baseVersion,
    repo: options.repo,
    addonZipPath,
    addonBytes: zipBuf.length,
    addonSha256,
    assetLibZipPath,
    assetLibBytes: assetLibZipBuf.length,
    assetLibSha256,
    assetLibRootDir: `${safeRootName}/`,
    entryCount: entries.length,
    entries: entries.map((e) => e.name),
    toolchainTarPath,
    toolchainBytes,
    toolchainSha256,
    toolchainEntryCount: toolchainEntries.length,
    toolchainEntries,
    toolchainManifest,
  };
  return report;
}

if (require.main === module) {
  const report = packageGodotAddon();
  console.log(JSON.stringify(report, null, 2));
}

module.exports = {
  QUICKJS_NG_LICENSE_DST_REL,
  STANDALONE_HOTUPDATE_SCRIPT_FILES,
  STANDALONE_HOTUPDATE_WASM_COMPILER_REL,
  STANDALONE_HOTUPDATE_WASM_VM_BR_REL,
  STANDALONE_WINDOWS_EXPORT_FILES,
  buildZipBuffer,
  collectEditorAddonEntries,
  packageGodotAddon,
  readRootProductBaseVersion,
};
