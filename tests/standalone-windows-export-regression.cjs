#!/usr/bin/env node
"use strict";

// 独立发行包（godottsx-addon.zip + godottsx-toolchain.tar.gz + 真实四变体 Windows 运行库归档）
// 脱仓 Windows x86_64 保护导出（export-windows）与补丁（hotupdate-build --target windows / all）端到端验收回归：
// 1) 归档结构与依赖隔离：验证工具链仅新增最小 Windows 导出与混淆模块（无原生链接器/构建链/MSVC/源码树），
//    脱仓解压至含中文与空格的外部临时项目后，所有模块仅从 libs/godottsx 解析，零仓库回退、零本机盘符路径；
// 2) 纯 Node 能力边界与缺件负控（--skip-godot 亦执行）：显式拒绝 --gdclass-aot、--trim-bindings、
//    .aot.ts、// @godottsx-aot；校验缺所选 shipping DLL、错档位 shipping DLL、普通开发态冒充 shipping、
//    缺 ast-obfuscator.cjs、损坏/缺失 toolchain-manifest.json、非法 --out 目标文件均准确报错不降级；
// 3) 真实 Windows 四变体 + 官方 Godot 4.6.2 + 官方 Windows release 模板全链路实跑（compact 与 speed 双档）：
//    - 经本地回环离线镜像安装真实 Windows 四变体运行库，记录两档实际开发编译 DLL 与 shipping DLL 路径与摘要；
//    - 项目同时包含 @gdclass 脚本与普通业务辅助模块（含循环计算），验证不误触发原生重链且在导出 EXE 中真实执行；
//    - 核验 export-windows 交付三件（EXE / gd_native_core.dll / PCK）与模板摘要一致、engineRebuilt=false、
//      真实 aot-audit-report.json、--no-aot 正常导出，以及 PCK 无业务明文/源码映射/私钥/构建依赖；
//    - 在全新纯交付目录运行导出 EXE 观察第一版真实场景改名标记且零错误；
//    - 核验 hotupdate-build --target windows 交付 patch.windows.pck + hotupdate.windows.manifest.json，
//      不清空已有 <out>/windows/ 哨兵与小游戏产物，零临时残留；仅替换 PCK 后重启首版 EXE+DLL 观察第二版标记；
//    - 核验同目录版本升级（1.0.2 -> 1.0.3）、--target all 共存与小游戏符号隔离，
//      以及真实文件只读条件触发的替换失败回滚（补丁与普通导出均恢复旧版逐字节一致、零残留，回滚后 EXE 仍运行旧版）。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  STANDALONE_WINDOWS_EXPORT_FILES,
  packageGodotAddon,
} = require("../tools/package-godot-addon/package-godot-addon.cjs");
const {
  detectHostDesktopPlatform,
} = require("../tools/native-runtime-build-toolchain/download-runtime-binaries.cjs");

const repoRoot = path.resolve(__dirname, "..");

const HELPER_SECRET_TOKEN = "WIN_HELPER_SECRET_TOKEN_7741";
const ACTOR_SECRET_TOKEN = "WIN_ACTOR_SECRET_TOKEN_8832";

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    runtimeMirrorDir: "",
    version: "v0.2.0-dev.r2b2.windows",
    godotBin: "",
    templateExe: "",
    requireGodot: false,
    skipGodot: false,
    reportJson: "",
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
    } else if (arg === "--version" && argv[i + 1]) {
      options.version = String(argv[++i]).trim();
    } else if (arg.startsWith("--version=")) {
      options.version = arg.slice("--version=".length).trim();
    } else if (arg === "--godot" && argv[i + 1]) {
      options.godotBin = path.resolve(argv[++i]);
    } else if (arg.startsWith("--godot=")) {
      options.godotBin = path.resolve(arg.slice("--godot=".length));
    } else if (arg === "--template" && argv[i + 1]) {
      options.templateExe = path.resolve(argv[++i]);
    } else if (arg.startsWith("--template=")) {
      options.templateExe = path.resolve(arg.slice("--template=".length));
    } else if (arg === "--require-godot") {
      options.requireGodot = true;
    } else if (arg === "--skip-godot") {
      options.skipGodot = true;
    } else if (arg === "--report-json" && argv[i + 1]) {
      options.reportJson = path.resolve(argv[++i]);
    } else if (arg.startsWith("--report-json=")) {
      options.reportJson = path.resolve(arg.slice("--report-json=".length));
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

function listTarGzEntries(tarPath) {
  const res = childProcess.spawnSync("tar", ["-tzf", tarPath], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(res.status, 0, `列出 tar.gz 失败：${res.stderr}`);
  return (res.stdout || "")
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter((s) => s && s !== "." && !s.endsWith("/"));
}

function extractTarGzToDir(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", tarPath, "-C", destDir], {
    cwd: destDir,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(res.status, 0, `解压 tar.gz 失败：${res.stderr}`);
}

function extractPckEntries(pckBuf) {
  assert.equal(pckBuf.subarray(0, 4).toString("ascii"), "GDPC", "无效 PCK 魔数");
  const packVersion = pckBuf.readUInt32LE(4);
  const packFlags = pckBuf.readUInt32LE(20);
  const fileBase = Number(pckBuf.readBigUInt64LE(24));
  const cursorStart = packVersion >= 3 ? Number(pckBuf.readBigUInt64LE(32)) : 24 + 8 + 64;
  const effectiveBase = packVersion >= 3 ? fileBase : (packFlags & 2) !== 0 ? fileBase : 0;

  let cursor = cursorStart;
  const fileCount = pckBuf.readUInt32LE(cursor);
  cursor += 4;
  const entries = new Map();
  for (let i = 0; i < fileCount; i += 1) {
    const pathLen = pckBuf.readUInt32LE(cursor);
    cursor += 4;
    const rawPath = pckBuf
      .subarray(cursor, cursor + pathLen)
      .toString("utf8")
      .replace(/\0+$/g, "")
      .replace(/^res:\/\//, "");
    cursor += pathLen;
    const ofs = Number(pckBuf.readBigUInt64LE(cursor));
    cursor += 8;
    const size = Number(pckBuf.readBigUInt64LE(cursor));
    cursor += 8;
    cursor += 20; // 16-byte md5 + 4-byte flags
    const absOffset = effectiveBase + ofs;
    entries.set(rawPath, {
      absOffset,
      size,
      bytes: Buffer.from(pckBuf.subarray(absOffset, absOffset + size)),
    });
  }
  return entries;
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

function snapshotDirFiles(dirPath) {
  const out = {};
  if (!fs.existsSync(dirPath)) return out;
  for (const abs of walkFiles(dirPath)) {
    const rel = path.relative(dirPath, abs).replace(/\\/g, "/");
    out[rel] = sha256File(abs);
  }
  return out;
}

function buildIsolatedEnv(rootDir, ephemeralHexKey) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(NODE_|GODOT|GODOTTSX_|WECHAT_|DOUYIN_|npm_config_prefix)/i.test(k)) {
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

function resolveGodotCandidate(explicitBin) {
  const candidates = [
    explicitBin,
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    process.env.GODOT_BIN,
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64_console.exe"),
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function resolveTemplateCandidate(explicitTemplate) {
  const origAppData = process.env.APPDATA || "";
  const candidates = [
    explicitTemplate,
    process.env.GODOTTSX_WINDOWS_RELEASE_TEMPLATE,
    origAppData ? path.join(origAppData, "Godot", "export_templates", "4.6.2.stable", "windows_release_x86_64.exe") : "",
    path.join(repoRoot, ".tools", "godot-export-templates", "4.6.2.stable", "windows_release_x86_64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function inspectWindowsFourVariantArchive(mirrorDir) {
  if (!mirrorDir) return { available: false, archivePath: "", reason: "no-mirror-dir" };
  const archivePath = path.join(mirrorDir, "godottsx-runtime-windows-x86_64.tar.gz");
  if (!fs.existsSync(archivePath)) {
    return { available: false, archivePath: "", reason: "missing-windows-archive" };
  }
  const entries = listTarGzEntries(archivePath);
  const required = [
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
    ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll",
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll",
  ];
  const missing = required.filter((req) => !entries.includes(req));
  if (missing.length > 0) {
    return {
      available: false,
      archivePath,
      reason: `not-four-variant-windows-archive (missing: ${missing.join(", ")})`,
    };
  }
  return {
    available: true,
    archivePath,
    archiveSha256: sha256File(archivePath),
    entryCount: entries.length,
  };
}

function runUnpackedCli(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `解压后的独立 CLI 不存在：${cliPath}`);
  const res = childProcess.spawnSync(process.execPath, [cliPath, ...args], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 240000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (expectOk) {
    assert.equal(
      res.status,
      0,
      `独立 CLI 执行失败 (exit=${res.status}): ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
    );
  }
  return {
    exitCode: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
  };
}

function runUnpackedCliAsync(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `解压后的独立 CLI 不存在：${cliPath}`);
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(process.execPath, [cliPath, ...args], {
      cwd: projectDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const outChunks = [];
    const errChunks = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`独立 CLI 异步执行超时：${args.join(" ")}`));
    }, 240000);
    child.stdout.on("data", (chunk) => outChunks.push(chunk));
    child.stderr.on("data", (chunk) => errChunks.push(chunk));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(outChunks).toString("utf8");
      const stderr = Buffer.concat(errChunks).toString("utf8");
      try {
        if (expectOk) {
          assert.equal(
            code,
            0,
            `独立 CLI 执行失败 (exit=${code}): ${args.join(" ")}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
          );
        }
        resolve({ exitCode: code, stdout, stderr });
      } catch (err) {
        reject(err);
      }
    });
  });
}

function parseJsonStdout(runRes, label) {
  const trimmed = String(runRes.stdout || "").trim();
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`${label} 输出不是合法 JSON：${err.message}\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`);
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

function verifyToolchainArchiveAndModuleIsolation(toolchainTarPath, tmpRoot, env) {
  const entries = listTarGzEntries(toolchainTarPath);
  for (const rel of STANDALONE_WINDOWS_EXPORT_FILES) {
    assert.ok(entries.includes(`libs/godottsx/${rel}`), `工具链归档缺少 Windows 导出模块：${rel}`);
  }
  assert.equal(
    entries.some((e) =>
      /(link-monolithic-native-runtime|build-windows-v8|build-android-v8|compile-ts-aot|aot-eligibility-and-gdclass-compiler|\.(?:obj|lib|pdb|cpp|cc|cxx|h|hpp))$/i.test(
        e,
      ),
    ),
    false,
    "独立工具链不得夹带原生链接器、C++ 源码、对象文件或未授权 AOT 构建脚本",
  );

  const probeProj = path.join(tmpRoot, "01 依赖隔离 探针");
  fs.mkdirSync(probeProj, { recursive: true });
  extractTarGzToDir(toolchainTarPath, probeProj);

  const manifestPath = path.join(probeProj, "libs", "godottsx", "prebuilt", "toolchain-manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.schema, "godottsx-standalone-toolchain-v1");
  assert.ok(manifest.windowsProtectedExport, "toolchain-manifest.json 缺少 windowsProtectedExport 声明");
  assert.equal(manifest.windowsProtectedExport.mode, "standalone-v8-signed-bytecode");
  assert.deepEqual(manifest.windowsProtectedExport.scriptFiles, [...STANDALONE_WINDOWS_EXPORT_FILES]);

  for (const rel of STANDALONE_WINDOWS_EXPORT_FILES) {
    const abs = path.join(probeProj, "libs", "godottsx", rel);
    const text = fs.readFileSync(abs, "utf8");
    assert.equal(/(?:^|[^A-Za-z0-9_])[A-Za-z]:\\/.test(text), false, `工具链文件不得含盘符路径：${rel}`);
  }

  const probeScript = [
    'const path = require("node:path");',
    'const root = path.resolve(process.cwd(), "libs/godottsx");',
    "const mods = [",
    '  "tools/godottsx-cli/standalone-windows-export.cjs",',
    '  "tools/godottsx-obfuscator/ast-obfuscator.cjs",',
    '  "tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs",',
    '  "tools/godottsx-script-metadata/project-typescript.cjs",',
    '  "tools/native-runtime-build-toolchain/download-runtime-binaries.cjs",',
    "];",
    "for (const rel of mods) require(path.join(root, rel));",
    "const loaded = Object.keys(require.cache).sort();",
    "console.log(JSON.stringify({ ok: true, count: loaded.length, loaded }));",
  ].join("\n");
  const res = childProcess.spawnSync(process.execPath, ["-e", probeScript], {
    cwd: probeProj,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(res.status, 0, `Windows 独立导出模块解析隔离探针失败：\n${res.stdout}\n${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim());
  const expectedRoot = normPath(path.join(probeProj, "libs", "godottsx"));
  const repoNorm = normPath(repoRoot);
  assert.ok(parsed.count >= 8, `加载模块数异常偏少：${parsed.count}`);
  let sawTypescript = false;
  for (const modPath of parsed.loaded) {
    const norm = normPath(modPath);
    assert.ok(norm.startsWith(`${expectedRoot}/`), `检测到越界模块加载：${modPath}`);
    assert.ok(!norm.startsWith(`${repoNorm}/`), `检测到退回源码仓库模块：${modPath}`);
    if (norm.endsWith("/node_modules/typescript/lib/typescript.js")) {
      sawTypescript = true;
    }
  }
  assert.equal(sawTypescript, true, "必须从独立工具链内置 node_modules/typescript 解析 TypeScript");
  return {
    toolchainEntryCount: entries.length,
    windowsExportScriptFiles: manifest.windowsProtectedExport.scriptFiles,
    loadedModuleCount: parsed.loaded.length,
    isolatedStrictlyUnderLibsGodottsx: true,
  };
}

const DEFAULT_SYNTH_BATCH_FP = "a".repeat(64);
const ALT_SYNTH_BATCH_FP = "b".repeat(64);

function writeSyntheticProvenanceDll(
  dllPath,
  { profile, shipping, sourceFingerprint = DEFAULT_SYNTH_BATCH_FP, omitShippingForDev = true },
) {
  fs.mkdirSync(path.dirname(dllPath), { recursive: true });
  const payload = Buffer.from(`SYNTH_DLL_${profile}_${shipping ? "shipping" : "dev"}_${sourceFingerprint}`, "utf8");
  fs.writeFileSync(dllPath, payload);
  const build = {
    platform: "windows",
    arch: "x86_64",
    target: "template_release",
    runtimeVariant: "v8",
    lifetimeBackend: "public-gdextension-v1",
    testProbes: false,
    bindingProfile: profile,
    directEngineCalls: false,
    valueFast: false,
  };
  if (shipping) {
    build.shipping = true;
  } else if (!omitShippingForDev) {
    build.shipping = false;
  }
  const prov = {
    schemaVersion: 1,
    artifactSha256: sha256Buffer(payload),
    sourceFingerprint,
    build,
  };
  fs.writeFileSync(`${dllPath}.provenance.json`, JSON.stringify(prov, null, 2) + "\n", "utf8");
}

function createProjectFiles(projectDir, { appName, profile, stageTag, stageBase, includeHelperLoop = true }) {
  fs.mkdirSync(path.join(projectDir, "scripts", "helpers"), { recursive: true });
  fs.mkdirSync(path.join(projectDir, "scenes"), { recursive: true });

  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${appName}"`,
      'run/main_scene="res://scenes/main.tscn"',
      "",
      "[editor_plugins]",
      'enabled=PackedStringArray("res://addons/godottsx_editor/plugin.cfg")',
      "",
    ].join("\n"),
    "utf8",
  );

  // 普通业务辅助模块（含循环，无 @gdclass 与 // @godottsx-aot，验证独立模式下不误触发原生重链且实际执行）
  fs.writeFileSync(
    path.join(projectDir, "scripts", "helpers", "scoreMath.ts"),
    [
      `const INTERNAL_TAG = "${HELPER_SECRET_TOKEN}";`,
      "",
      "export function computeStageScore(baseValue: number, vectorLen: number): number {",
      "  let acc = baseValue;",
      ...(includeHelperLoop
        ? [
            "  for (let i = 1; i <= 4; i += 1) {",
            "    acc += i * 3;",
            "  }",
          ]
        : ["  acc += 30;"]),
      "  const tokenGuard = INTERNAL_TAG.length > 0 ? 1 : 0;",
      "  return acc + Math.round(vectorLen) + tokenGuard;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projectDir, "scripts", "WinDeliveryActor.ts"),
    [
      'import { GodotBehaviour, Node, Vector2, gdclass } from "godottsx/godot";',
      'import { computeStageScore } from "./helpers/scoreMath";',
      "",
      `const ACTOR_TAG = "${ACTOR_SECRET_TOKEN}";`,
      "",
      '@gdclass({ name: "WinDeliveryActor", base: "Node" })',
      "export class WinDeliveryActor extends GodotBehaviour<Node> {",
      "  _ready(): void {",
      "    const vecLen = new Vector2(3, 4).length();",
      `    const score = computeStageScore(${stageBase}, vecLen);`,
      `    const suffix = ACTOR_TAG.length > 0 ? "${stageTag}" : "ERR";`,
      '    this.owner.setName(`STAGE_${suffix}_SCORE_${score}`);',
      "  }",
      "",
      "  /** @fast */",
      "  readMiniGameScore(): number {",
      `    return ${stageBase} + 5;`,
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projectDir, "scenes", "scene_observer.gd"),
    [
      "extends Node",
      "",
      "var _frames := 0",
      "",
      "func _process(_delta: float) -> void:",
      "\t_frames += 1",
      "\tif _frames < 3:",
      "\t\treturn",
      "\tvar names := []",
      "\tfor c in get_children():",
      "\t\tnames.append(String(c.name))",
      '\tvar out_path := OS.get_environment("R2B2_OBS_FILE")',
      '\tif out_path != "":',
      "\t\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
      "\t\tif f != null:",
      '\t\t\tf.store_string(JSON.stringify({"ok": true, "childNames": names}))',
      "\t\t\tf.close()",
      "\tget_tree().quit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projectDir, "scenes", "main.tscn"),
    [
      "[gd_scene load_steps=3 format=3]",
      "",
      '[ext_resource type="Script" path="res://scripts/WinDeliveryActor.ts" id="1_actor"]',
      '[ext_resource type="Script" path="res://scenes/scene_observer.gd" id="2_obs"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("2_obs")',
      "",
      '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
      "",
      '[node name="Actor" type="Node" parent="."]',
      'script = ExtResource("1_actor")',
      "",
    ].join("\n"),
    "utf8",
  );

  if (profile) {
    fs.mkdirSync(path.join(projectDir, "addons", "godottsx_runtime"), { recursive: true });
  }
}

function expectedStageMarker(stageTag, stageBase) {
  // sum(1..4)*3 = 30, new Vector2(3,4).length() = 5, tokenGuard = 1 => stageBase + 36
  return `STAGE_${stageTag}_SCORE_${stageBase + 36}`;
}

function runPureNodeBoundaryAndNegativeControls(addonZipPath, toolchainTarPath, tmpRoot, env) {
  const baseProj = path.join(tmpRoot, "02 纯Node负控基准工程");
  fs.mkdirSync(baseProj, { recursive: true });
  extractZipToDir(addonZipPath, baseProj);
  extractTarGzToDir(toolchainTarPath, baseProj);
  createProjectFiles(baseProj, {
    appName: "PureNodeNeg",
    profile: "compact",
    stageTag: "NEG",
    stageBase: 10,
  });
  const winBinRoot = path.join(baseProj, "addons", "godottsx_runtime", "bin", "windows");
  writeSyntheticProvenanceDll(path.join(winBinRoot, "release-v8", "godottsx_runtime.dll"), {
    profile: "compact",
    shipping: false,
  });
  writeSyntheticProvenanceDll(path.join(winBinRoot, "release", "godottsx_runtime.dll"), {
    profile: "compact",
    shipping: false,
  });
  writeSyntheticProvenanceDll(path.join(winBinRoot, "shipping", "compact", "godottsx_runtime.dll"), {
    profile: "compact",
    shipping: true,
  });
  fs.writeFileSync(
    path.join(baseProj, "addons", "godottsx_runtime", "native-runtime-selection.json"),
    JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "compact" }, null, 2) + "\n",
    "utf8",
  );

  const runNegCase = (name, mutateFn, cliArgsFn, expectedRegex) => {
    const caseDir = path.join(tmpRoot, `02_neg_${name}`);
    fs.cpSync(baseProj, caseDir, { recursive: true });
    if (mutateFn) mutateFn(caseDir);
    const args = cliArgsFn(caseDir);
    const res = runUnpackedCli(caseDir, args, env, false);
    assert.notEqual(res.exitCode, 0, `负控 ${name} 必须失败退出非零`);
    const combined = `${res.stdout}\n${res.stderr}`;
    assert.match(combined, expectedRegex, `负控 ${name} 错误信息不匹配：${combined}`);
    return { exitCode: res.exitCode, matched: true };
  };

  const results = {};

  // 1) 显式请求 --gdclass-aot
  results.rejectGdClassAot = runNegCase(
    "gdclass_aot",
    null,
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact", "--gdclass-aot"],
    /不支持 --gdclass-aot.*完整 GodotTSX 源码仓库/,
  );

  // 2) 显式请求 --trim-bindings
  results.rejectTrimBindings = runNegCase(
    "trim_bindings",
    null,
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact", "--trim-bindings"],
    /不支持 --trim-bindings.*完整 GodotTSX 源码仓库/,
  );

  // 3) 工程包含显式 .aot.ts 源码
  results.rejectDotAotTs = runNegCase(
    "dot_aot_ts",
    (dir) => {
      fs.writeFileSync(
        path.join(dir, "scripts", "kernel.aot.ts"),
        "export function calc(x: number): number { return x * 2; }\n",
        "utf8",
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /显式原生 AOT 源.*kernel\.aot\.ts/,
  );

  // 4) 工程包含 // @godottsx-aot 标记源码
  results.rejectPragmaAotTs = runNegCase(
    "pragma_aot_ts",
    (dir) => {
      fs.writeFileSync(
        path.join(dir, "scripts", "pragma_kernel.ts"),
        "// @godottsx-aot\nexport function calc(x: number): number { return x + 1; }\n",
        "utf8",
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /显式原生 AOT 源.*pragma_kernel\.ts/,
  );

  // 5) 缺少所选档位的 shipping DLL（仅保留另一档 speed shipping，严禁跨档回退）
  results.rejectMissingSelectedShipping = runNegCase(
    "missing_selected_shipping",
    (dir) => {
      fs.rmSync(path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact"), {
        recursive: true,
        force: true,
      });
      writeSyntheticProvenanceDll(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "speed", "godottsx_runtime.dll"),
        { profile: "speed", shipping: true },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /未找到所选档位（compact）的 Windows shipping/,
  );

  // 6) shipping 路径被放入错档位 DLL（speed provenance 冒充 compact shipping）
  results.rejectWrongProfileShipping = runNegCase(
    "wrong_profile_shipping",
    (dir) => {
      writeSyntheticProvenanceDll(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact", "godottsx_runtime.dll"),
        { profile: "speed", shipping: true },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /档位不匹配.*请求 --profile compact.*speed/,
  );

  // 7) shipping 路径被放入普通开发态 DLL（shipping=false 冒充 shipping）
  results.rejectDevAsShipping = runNegCase(
    "dev_as_shipping",
    (dir) => {
      writeSyntheticProvenanceDll(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact", "godottsx_runtime.dll"),
        { profile: "compact", shipping: false },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /不是受控 shipping 变体.*严禁使用普通开发态 DLL/,
  );

  // 8) 缺少 ast-obfuscator.cjs（严禁因缺件自动关闭保护降级）
  results.rejectMissingObfuscator = runNegCase(
    "missing_obfuscator",
    (dir) => {
      fs.rmSync(path.join(dir, "libs", "godottsx", "tools", "godottsx-obfuscator", "ast-obfuscator.cjs"), {
        force: true,
      });
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /Cannot find module.*ast-obfuscator\.cjs|ast-obfuscator/,
  );

  // 9) toolchain-manifest.json 损坏（严禁自动降级）
  results.rejectCorruptManifest = runNegCase(
    "corrupt_manifest",
    (dir) => {
      fs.writeFileSync(
        path.join(dir, "libs", "godottsx", "prebuilt", "toolchain-manifest.json"),
        "{ broken json",
        "utf8",
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /toolchain-manifest\.json 已损坏/,
  );

  // 10) 非法 --out（指向已有常规文件，必须拒绝且不破坏该文件）
  const invalidOutDir = path.join(tmpRoot, "02_neg_invalid_out_file");
  fs.cpSync(baseProj, invalidOutDir, { recursive: true });
  const blockingFile = path.join(invalidOutDir, "existing_file_target");
  fs.writeFileSync(blockingFile, "DO_NOT_OVERWRITE_SENTINEL", "utf8");
  const blockingSha = sha256File(blockingFile);
  const badOutRes = runUnpackedCli(
    invalidOutDir,
    ["hotupdate-build", "--project", invalidOutDir, "--target", "windows", "--version", "1.0.2", "--out", blockingFile],
    env,
    false,
  );
  assert.notEqual(badOutRes.exitCode, 0, "非法 --out 文件目标必须非零退出");
  assert.match(`${badOutRes.stdout}\n${badOutRes.stderr}`, /已是文件而非目录/);
  assert.equal(sha256File(blockingFile), blockingSha, "非法 --out 失败后不得修改已有文件");
  results.rejectInvalidOutFileTarget = { exitCode: badOutRes.exitCode, matched: true, fileIntact: true };

  // 11) R2 负控：shipping DLL 缺少来源校验记录（严禁按目录名放行）
  results.rejectMissingShippingRecord = runNegCase(
    "missing_shipping_record",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact", "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /缺少.*shipping.*来源校验记录/,
  );

  // 12) R2 负控：跨档位 shipping DLL 且缺来源记录（speed shipping 放入 compact 目录并删记录，严禁混用）
  results.rejectDifferentProfileShippingWithoutRecord = runNegCase(
    "diff_profile_shipping_no_record",
    (dir) => {
      const dst = path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact", "godottsx_runtime.dll");
      writeSyntheticProvenanceDll(dst, { profile: "speed", shipping: true });
      fs.rmSync(`${dst}.provenance.json`, { force: true });
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /缺少.*shipping.*来源校验记录/,
  );

  // 13) R2 负控：所有开发态候选（专用 + 活动副本）均缺少有效来源记录
  results.rejectMissingAllDevRecords = runNegCase(
    "missing_all_dev_records",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /无法核实.*开发态运行库[\s\S]*缺少.*来源校验记录/,
  );

  // 14) R2 负控：专用开发库缺记录且活动开发库为另一档位（严禁借活动备选跨档通过）
  results.rejectMissingDevRecordWrongActiveProfile = runNegCase(
    "missing_dev_wrong_active_profile",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
      writeSyntheticProvenanceDll(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll"),
        { profile: "speed", shipping: false },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /无法核实.*开发态运行库[\s\S]*档位不匹配/,
  );

  // 15) R2 负控：来源记录缺少关键身份字段（build.arch / build.bindingProfile / sourceFingerprint）
  results.rejectShippingProvenanceMissingArch = runNegCase(
    "shipping_prov_missing_arch",
    (dir) => {
      const provPath = path.join(
        dir,
        "addons",
        "godottsx_runtime",
        "bin",
        "windows",
        "shipping",
        "compact",
        "godottsx_runtime.dll.provenance.json",
      );
      const doc = JSON.parse(fs.readFileSync(provPath, "utf8"));
      delete doc.build.arch;
      fs.writeFileSync(provPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /缺少关键字段 build\.arch/,
  );

  results.rejectShippingProvenanceMissingProfile = runNegCase(
    "shipping_prov_missing_profile",
    (dir) => {
      const provPath = path.join(
        dir,
        "addons",
        "godottsx_runtime",
        "bin",
        "windows",
        "shipping",
        "compact",
        "godottsx_runtime.dll.provenance.json",
      );
      const doc = JSON.parse(fs.readFileSync(provPath, "utf8"));
      delete doc.build.bindingProfile;
      fs.writeFileSync(provPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /缺少关键字段 build\.bindingProfile/,
  );

  results.rejectShippingProvenanceMissingSourceFingerprint = runNegCase(
    "shipping_prov_missing_source_fp",
    (dir) => {
      const provPath = path.join(
        dir,
        "addons",
        "godottsx_runtime",
        "bin",
        "windows",
        "shipping",
        "compact",
        "godottsx_runtime.dll.provenance.json",
      );
      const doc = JSON.parse(fs.readFileSync(provPath, "utf8"));
      delete doc.sourceFingerprint;
      fs.writeFileSync(provPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /缺少有效的 sourceFingerprint 字段/,
  );

  // 16) R2 负控：开发库与 shipping 库同批来源 sourceFingerprint 不符
  results.rejectBatchFingerprintMismatch = runNegCase(
    "batch_fp_mismatch",
    (dir) => {
      writeSyntheticProvenanceDll(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", "compact", "godottsx_runtime.dll"),
        { profile: "compact", shipping: true, sourceFingerprint: ALT_SYNTH_BATCH_FP },
      );
    },
    (dir) => ["protect-bundle", "--project", dir, "--profile", "compact"],
    /来源批次不一致/,
  );

  return results;
}

function assertCleanProtectedPck(pckPath, expectedEphemeralKeyHex, projectDir) {
  const pckBuf = fs.readFileSync(pckPath);
  assert.ok(pckBuf.length > 0, `PCK 文件为空：${pckPath}`);
  const entries = extractPckEntries(pckBuf);
  const names = Array.from(entries.keys()).sort();

  assert.ok(entries.has("_r/core_data.pak"), `PCK 缺少加密字节码包 _r/core_data.pak：${pckPath}`);
  assert.equal(
    names.some((n) => n.endsWith(".ts") || n.endsWith(".js") || n.endsWith(".map") || n.endsWith(".key") || n.endsWith(".pem")),
    false,
    `PCK 不得含任何 .ts/.js/.map/.key/.pem 明文条目：${names.join(", ")}`,
  );
  assert.equal(
    names.some((n) => n.startsWith("libs/") || n.startsWith("node_modules/") || n.startsWith("addons/godottsx_editor/")),
    false,
    `PCK 不得含工具链、node_modules 或编辑器插件：${names.join(", ")}`,
  );

  for (const forbidden of [
    HELPER_SECRET_TOKEN,
    ACTOR_SECRET_TOKEN,
    "computeStageScore",
    "sourceMappingURL",
    expectedEphemeralKeyHex,
  ]) {
    assert.equal(
      pckBuf.includes(Buffer.from(forbidden, "utf8")),
      false,
      `PCK 原字节不得泄漏业务源码或密钥标记：${forbidden}`,
    );
  }
  const edKeyPath = path.join(projectDir, ".godottsx", "ed25519-signing.key.pem");
  if (fs.existsSync(edKeyPath)) {
    const edSeedHex = fs.readFileSync(edKeyPath, "utf8").trim();
    if (edSeedHex.length >= 32) {
      assert.equal(pckBuf.includes(Buffer.from(edSeedHex, "utf8")), false, "PCK 不得泄漏 Ed25519 私钥十六进制");
      if (/^[0-9a-f]{64}$/i.test(edSeedHex)) {
        assert.equal(pckBuf.includes(Buffer.from(edSeedHex, "hex")), false, "PCK 不得泄漏 Ed25519 私钥原始字节");
      }
    }
  }
  return {
    pckBytes: pckBuf.length,
    pckSha256: sha256Buffer(pckBuf),
    entryCount: names.length,
    hasCoreDataPak: true,
    zeroPlaintextOrSecrets: true,
  };
}

function runExportedExeAndObserveMarker(runDir, exeName, expectedMarker, baseEnv) {
  const exePath = path.join(runDir, exeName);
  const obsPath = path.join(runDir, "_r2b2_scene_obs.json");
  fs.rmSync(obsPath, { force: true });

  const runEnv = {
    ...baseEnv,
    R2B2_OBS_FILE: obsPath,
  };
  delete runEnv.GODOTTSX_RELEASE_KEY;

  const res = childProcess.spawnSync(exePath, ["--headless"], {
    cwd: runDir,
    env: runEnv,
    encoding: "utf8",
    windowsHide: true,
    // Windows 首次加载 Godot 运行时和四变体 DLL 时可能受杀毒扫描与冷缓存影响。
    // 让真实场景观察拥有足够的启动窗口，仍由退出码和观察文件严格判定结果。
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  assert.equal(
    res.status,
    0,
    `导出 EXE 运行失败 (exit=${res.status}): ${exePath}\n${combined}`,
  );
  assert.equal(
    /(?:^|\n)\s*(?:SCRIPT ERROR:|ERROR:)/m.test(combined),
    false,
    `导出 EXE 运行期存在报错：\n${combined}`,
  );
  assert.ok(fs.existsSync(obsPath), `导出 EXE 未生成真实场景观察文件：${obsPath}\n${combined}`);
  const obs = JSON.parse(fs.readFileSync(obsPath, "utf8"));
  assert.equal(obs.ok, true, "场景观察 JSON ok 必须为 true");
  assert.ok(
    Array.isArray(obs.childNames) && obs.childNames.includes(expectedMarker),
    `真实场景节点未观察到预期 TS 改名标记 ${expectedMarker}，实际节点：${JSON.stringify(obs.childNames)}`,
  );
  fs.rmSync(obsPath, { force: true });
  return {
    exitCode: res.status,
    observedMarker: expectedMarker,
    childNames: obs.childNames,
    errors: 0,
  };
}

async function runRealProfileSuite({
  profile,
  addonZipPath,
  toolchainTarPath,
  mirrorBaseUrl,
  version,
  godotBin,
  templateExe,
  templateSha256,
  tmpRoot,
}) {
  const ephemeralHexKey = crypto.randomBytes(32).toString("hex");
  const envRoot = path.join(tmpRoot, `env_${profile}`);
  const env = buildIsolatedEnv(envRoot, ephemeralHexKey);
  const cacheDir = env.GODOTTSX_CACHE_DIR;

  const projDir = path.join(tmpRoot, `03 Windows 独立导出验收 ${profile}`);
  fs.mkdirSync(projDir, { recursive: true });
  extractZipToDir(addonZipPath, projDir);
  extractTarGzToDir(toolchainTarPath, projDir);
  createProjectFiles(projDir, {
    appName: `WinGame_${profile}`,
    profile,
    stageTag: "V1",
    stageBase: 19,
    includeHelperLoop: true,
  });

  // 1) 经本地回环镜像离线安装真实四变体 Windows 运行库
  const installRes = await runUnpackedCliAsync(
    projDir,
    [
      "install-runtime",
      "--platforms",
      "windows",
      "--profile",
      profile,
      "--version",
      version,
      "--base-url",
      mirrorBaseUrl,
      "--cache-dir",
      cacheDir,
      "--project",
      projDir,
    ],
    env,
    true,
  );
  const installJson = parseJsonStdout(installRes, `${profile} install-runtime`);
  assert.equal(installJson.ok, true);
  assert.equal(installJson.doctor.ready, true);
  assert.equal(installJson.doctor.bindingProfile, profile);

  // 2) 默认正式导出（export-windows）
  const exportDir = path.join(projDir, "build", "正式导出 v1");
  const appName = `WinDemo_${profile}`;
  const expV1Res = runUnpackedCli(
    projDir,
    [
      "export-windows",
      "--project",
      projDir,
      "--profile",
      profile,
      "--godot",
      godotBin,
      "--template",
      templateExe,
      "--name",
      appName,
      "--out",
      exportDir,
      "--write-report",
    ],
    env,
    true,
  );
  const expV1 = parseJsonStdout(expV1Res, `${profile} export-windows v1`);
  assert.equal(expV1.ok, true);
  assert.equal(expV1.bindingProfile, profile);
  assert.equal(expV1.executionMode, "standalone-v8-signed-bytecode");
  assert.equal(expV1.engineRebuilt, false);
  assert.equal(expV1.exeSha256, templateSha256, `${profile} 导出 EXE 必须与官方 Windows 模板逐字节一致`);
  assert.ok(expV1.runtimeInputs && expV1.runtimeInputs.compilerDllSha256 && expV1.runtimeInputs.shippingDllSha256);
  assert.notEqual(
    expV1.runtimeInputs.compilerDllSha256,
    expV1.runtimeInputs.shippingDllSha256,
    `${profile} 开发编译 DLL 与 shipping DLL 必须为不同二进制`,
  );

  const exePath = path.join(exportDir, `${appName}.exe`);
  const pckPath = path.join(exportDir, `${appName}.pck`);
  const dllPath = path.join(exportDir, "gd_native_core.dll");
  for (const f of [exePath, pckPath, dllPath]) {
    assert.ok(fs.existsSync(f) && fs.statSync(f).size > 0, `${profile} 导出缺少交付文件：${f}`);
  }
  assert.equal(sha256File(exePath), templateSha256);
  assert.equal(sha256File(pckPath), expV1.pckSha256);
  assert.equal(sha256File(dllPath), expV1.runtimeDllSha256);

  // 核验如实审计报告（不伪造晋升、记录 @gdclass 与普通业务辅助模块）
  const auditJsonPath = path.join(exportDir, "aot-audit-report.json");
  assert.ok(fs.existsSync(auditJsonPath), `${profile} 缺少 aot-audit-report.json`);
  const auditDoc = JSON.parse(fs.readFileSync(auditJsonPath, "utf8"));
  assert.equal(auditDoc.schema, "godottsx-aot-eligibility-audit-v1");
  assert.equal(auditDoc.executionMode, "standalone-v8-signed-bytecode");
  assert.equal(auditDoc.summary.promotedCpp20Count, 0);
  assert.equal(auditDoc.summary.runtimeDeliveryTier, "standalone-signed-v8bc");
  assert.ok(auditDoc.summary.fallbackV8Count >= 2, `${profile} 审计必须覆盖 @gdclass 与业务辅助模块`);
  const fallbackFiles = auditDoc.fallbackScripts.map((s) => s.file);
  assert.ok(fallbackFiles.includes("scripts/WinDeliveryActor.ts"));
  assert.ok(fallbackFiles.includes("scripts/helpers/scoreMath.ts"));

  // 核验导出 PCK 无明文/源码映射/密钥/构建依赖
  const v1PckAudit = assertCleanProtectedPck(pckPath, ephemeralHexKey, projDir);

  // 在全新纯交付目录（仅含 EXE / DLL / PCK）运行第一版导出 EXE
  const pureV1RunDir = path.join(tmpRoot, `04 纯运行目录 v1 ${profile}`);
  fs.mkdirSync(pureV1RunDir, { recursive: true });
  fs.copyFileSync(exePath, path.join(pureV1RunDir, `${appName}.exe`));
  fs.copyFileSync(dllPath, path.join(pureV1RunDir, "gd_native_core.dll"));
  fs.copyFileSync(pckPath, path.join(pureV1RunDir, `${appName}.pck`));
  const v1Run = runExportedExeAndObserveMarker(
    pureV1RunDir,
    `${appName}.exe`,
    expectedStageMarker("V1", 19),
    env,
  );

  // 3) --no-aot 显式关闭原生 AOT 的普通导出正常执行并可运行
  const noAotDir = path.join(projDir, "build", "正式导出 no-aot");
  const noAotRes = runUnpackedCli(
    projDir,
    [
      "export-windows",
      "--project",
      projDir,
      "--profile",
      profile,
      "--godot",
      godotBin,
      "--template",
      templateExe,
      "--name",
      appName,
      "--out",
      noAotDir,
      "--no-aot",
      "--write-report",
    ],
    env,
    true,
  );
  const noAotJson = parseJsonStdout(noAotRes, `${profile} export-windows --no-aot`);
  assert.equal(noAotJson.ok, true);
  assert.equal(noAotJson.protection.aotAuditSummary.runtimeDeliveryTier, "v8-only-aot-disabled");
  const pureNoAotRunDir = path.join(tmpRoot, `04b 纯运行目录 no-aot ${profile}`);
  fs.mkdirSync(pureNoAotRunDir, { recursive: true });
  fs.copyFileSync(path.join(noAotDir, `${appName}.exe`), path.join(pureNoAotRunDir, `${appName}.exe`));
  fs.copyFileSync(path.join(noAotDir, "gd_native_core.dll"), path.join(pureNoAotRunDir, "gd_native_core.dll"));
  fs.copyFileSync(path.join(noAotDir, `${appName}.pck`), path.join(pureNoAotRunDir, `${appName}.pck`));
  const noAotRun = runExportedExeAndObserveMarker(
    pureNoAotRunDir,
    `${appName}.exe`,
    expectedStageMarker("V1", 19),
    env,
  );

  // 4) 修改脚本进入 v2，执行 hotupdate-build --target windows --version 1.0.2
  // 预先在补丁输出目录写入用户已有 <out>/windows/keep.txt、根哨兵及小游戏产物，验证绝不清空或破坏
  createProjectFiles(projDir, {
    appName: `WinGame_${profile}`,
    profile,
    stageTag: "V2",
    stageBase: 99,
    includeHelperLoop: true,
  });

  const patchDir = path.join(projDir, "build", "补丁输出 dir");
  const userWindowsKeepPath = path.join(patchDir, "windows", "keep.txt");
  const userRootKeepPath = path.join(patchDir, "keep-root.txt");
  fs.mkdirSync(path.dirname(userWindowsKeepPath), { recursive: true });
  fs.writeFileSync(userWindowsKeepPath, `KEEP_WINDOWS_DIR_${profile}`, "utf8");
  fs.writeFileSync(userRootKeepPath, `KEEP_ROOT_FILE_${profile}`, "utf8");

  // 先在同一补丁目录打一版小游戏热更新产物，验证 Windows 补丁绝不破坏已有小游戏产物
  const mgSymDir = path.join(projDir, "build", "外部符号目录");
  const mgSymV1 = path.join(mgSymDir, "mg-1.0.1.sym.json");
  runUnpackedCli(
    projDir,
    [
      "hotupdate-build",
      "--project",
      projDir,
      "--target",
      "minigame",
      "--version",
      "1.0.1",
      "--out",
      patchDir,
      "--out-sym",
      mgSymV1,
    ],
    env,
    true,
  );
  const preWinPatchMgSnap = {
    jse: sha256File(path.join(patchDir, "godottsx.minigame.jse")),
    vendor: sha256File(path.join(patchDir, "godottsx.vendor.jse")),
    logic: sha256File(path.join(patchDir, "godottsx.logic.jse")),
    vm: sha256File(path.join(patchDir, "godottsx_hotupdate_vm.wasm.br")),
    manifest: sha256File(path.join(patchDir, "hotupdate.minigame.manifest.json")),
    windowsKeep: sha256File(userWindowsKeepPath),
    rootKeep: sha256File(userRootKeepPath),
  };

  const patchV2Res = runUnpackedCli(
    projDir,
    [
      "hotupdate-build",
      "--project",
      projDir,
      "--target",
      "windows",
      "--profile",
      profile,
      "--version",
      "1.0.2",
      "--godot",
      godotBin,
      "--template",
      templateExe,
      "--out",
      patchDir,
    ],
    env,
    true,
  );
  const patchV2 = parseJsonStdout(patchV2Res, `${profile} hotupdate-build windows 1.0.2`);
  assert.equal(patchV2.ok, true);
  assert.equal(patchV2.target, "windows");
  assert.equal(patchV2.version, "1.0.2");
  assert.ok(patchV2.outputs && patchV2.outputs.windows);

  const patchPckPath = path.join(patchDir, "patch.windows.pck");
  const patchManifestPath = path.join(patchDir, "hotupdate.windows.manifest.json");
  const patchV2Manifest = JSON.parse(fs.readFileSync(patchManifestPath, "utf8"));
  assert.equal(patchV2Manifest.version, "1.0.2");
  assert.equal(patchV2Manifest.target, "windows");
  assert.equal(patchV2Manifest.pckUrl, "patch.windows.pck");
  assert.equal(patchV2Manifest.pckBytes, fs.statSync(patchPckPath).size);
  assert.equal(patchV2Manifest.pckSha256, sha256File(patchPckPath));
  assert.equal(patchV2.outputs.windows.patchPckBytes, patchV2Manifest.pckBytes);
  assert.equal(patchV2.outputs.windows.patchPckSha256, patchV2Manifest.pckSha256);

  // 验证无临时 EXE/DLL/HotPatch.pck/暂存残留，且用户 <out>/windows/keep.txt 与小游戏产物逐字节保留
  const patchDirEntries = walkFiles(patchDir).map((p) => path.relative(patchDir, p).replace(/\\/g, "/"));
  assert.equal(
    patchDirEntries.some((n) => /(?:HotPatch|\.exe$|\.dll$|\.godottsx-win-stage-|\.godottsx-win-restore-|\.sym\.json$)/i.test(n)),
    false,
    `${profile} 补丁目录不得遗留临时 EXE/DLL/HotPatch/暂存或符号文件：${patchDirEntries.join(", ")}`,
  );
  assert.equal(sha256File(userWindowsKeepPath), preWinPatchMgSnap.windowsKeep, "<out>/windows/keep.txt 必须完整保留");
  assert.equal(sha256File(userRootKeepPath), preWinPatchMgSnap.rootKeep, "<out>/keep-root.txt 必须完整保留");
  assert.equal(sha256File(path.join(patchDir, "godottsx.minigame.jse")), preWinPatchMgSnap.jse);
  assert.equal(sha256File(path.join(patchDir, "godottsx.vendor.jse")), preWinPatchMgSnap.vendor);
  assert.equal(sha256File(path.join(patchDir, "godottsx.logic.jse")), preWinPatchMgSnap.logic);
  assert.equal(sha256File(path.join(patchDir, "godottsx_hotupdate_vm.wasm.br")), preWinPatchMgSnap.vm);
  assert.equal(sha256File(path.join(patchDir, "hotupdate.minigame.manifest.json")), preWinPatchMgSnap.manifest);

  const v2PatchAudit = assertCleanProtectedPck(patchPckPath, ephemeralHexKey, projDir);

  // 仅替换 PCK 后，在全新纯目录用首版 EXE + 首版 DLL 重启运行，观察第二版真实场景标记
  const pureV2RunDir = path.join(tmpRoot, `05 纯运行目录 v2 补丁 ${profile}`);
  fs.mkdirSync(pureV2RunDir, { recursive: true });
  fs.copyFileSync(exePath, path.join(pureV2RunDir, `${appName}.exe`));
  fs.copyFileSync(dllPath, path.join(pureV2RunDir, "gd_native_core.dll"));
  fs.copyFileSync(patchPckPath, path.join(pureV2RunDir, `${appName}.pck`));
  const v2Run = runExportedExeAndObserveMarker(
    pureV2RunDir,
    `${appName}.exe`,
    expectedStageMarker("V2", 99),
    env,
  );

  // 5) 受控替换故障回滚（真实文件只读属性，零生产后门）：
  // 5a) 补丁升级 1.0.2 -> 1.0.3 时让 hotupdate.windows.manifest.json 只读，触发清单最后替换阶段真实 EPERM 故障
  createProjectFiles(projDir, {
    appName: `WinGame_${profile}`,
    profile,
    stageTag: "V3",
    stageBase: 199,
    includeHelperLoop: true,
  });
  const patchSnapBeforeFail = snapshotDirFiles(patchDir);
  fs.chmodSync(patchManifestPath, 0o444);
  let patchRollbackFail;
  try {
    patchRollbackFail = runUnpackedCli(
      projDir,
      [
        "hotupdate-build",
        "--project",
        projDir,
        "--target",
        "windows",
        "--profile",
        profile,
        "--version",
        "1.0.3",
        "--godot",
        godotBin,
        "--template",
        templateExe,
        "--out",
        patchDir,
      ],
      env,
      false,
    );
  } finally {
    fs.chmodSync(patchManifestPath, 0o666);
  }
  assert.notEqual(patchRollbackFail.exitCode, 0, `${profile} 只读清单替换故障必须非零退出`);
  assert.match(
    `${patchRollbackFail.stdout}\n${patchRollbackFail.stderr}`,
    /Windows 热更新补丁写入失败.*已恢复既有版本文件/,
    `${profile} 回滚报错应明确说明已恢复既有版本文件`,
  );
  assert.deepEqual(
    snapshotDirFiles(patchDir),
    patchSnapBeforeFail,
    `${profile} 补丁替换失败回滚后，目录所有文件（含旧版 1.0.2、windows/keep.txt 与小游戏产物）必须逐字节复原且零残留`,
  );
  // 实际运行回滚后的 patch.windows.pck，确认仍是完整可运行的 v2
  const pureRollbackRunDir = path.join(tmpRoot, `05b 纯运行目录 回滚验证 ${profile}`);
  fs.mkdirSync(pureRollbackRunDir, { recursive: true });
  fs.copyFileSync(exePath, path.join(pureRollbackRunDir, `${appName}.exe`));
  fs.copyFileSync(dllPath, path.join(pureRollbackRunDir, "gd_native_core.dll"));
  fs.copyFileSync(patchPckPath, path.join(pureRollbackRunDir, `${appName}.pck`));
  const rollbackPatchRun = runExportedExeAndObserveMarker(
    pureRollbackRunDir,
    `${appName}.exe`,
    expectedStageMarker("V2", 99),
    env,
  );

  // 5b) 普通导出替换故障回滚：向 exportDir 放无关哨兵并把 EXE 设为只读，验证重导出失败后 v1 三件与哨兵全数复原
  const exportKeepPath = path.join(exportDir, "user-export-keep.txt");
  fs.writeFileSync(exportKeepPath, `KEEP_EXPORT_${profile}`, "utf8");
  const exportSnapBeforeFail = snapshotDirFiles(exportDir);
  fs.chmodSync(exePath, 0o444);
  let exportRollbackFail;
  try {
    exportRollbackFail = runUnpackedCli(
      projDir,
      [
        "export-windows",
        "--project",
        projDir,
        "--profile",
        profile,
        "--godot",
        godotBin,
        "--template",
        templateExe,
        "--name",
        appName,
        "--out",
        exportDir,
        "--write-report",
      ],
      env,
      false,
    );
  } finally {
    fs.chmodSync(exePath, 0o666);
  }
  assert.notEqual(exportRollbackFail.exitCode, 0, `${profile} 普通导出只读 EXE 替换故障必须非零退出`);
  assert.match(
    `${exportRollbackFail.stdout}\n${exportRollbackFail.stderr}`,
    /Windows 保护导出写入失败.*已恢复既有版本文件/,
  );
  assert.deepEqual(
    snapshotDirFiles(exportDir),
    exportSnapBeforeFail,
    `${profile} 普通导出替换失败回滚后，上一版三件与无关哨兵必须逐字节复原且零暂存残留`,
  );
  const pureExportRollbackRunDir = path.join(tmpRoot, `05c 纯运行目录 导出回滚 ${profile}`);
  fs.mkdirSync(pureExportRollbackRunDir, { recursive: true });
  fs.copyFileSync(exePath, path.join(pureExportRollbackRunDir, `${appName}.exe`));
  fs.copyFileSync(dllPath, path.join(pureExportRollbackRunDir, "gd_native_core.dll"));
  fs.copyFileSync(pckPath, path.join(pureExportRollbackRunDir, `${appName}.pck`));
  const rollbackExportRun = runExportedExeAndObserveMarker(
    pureExportRollbackRunDir,
    `${appName}.exe`,
    expectedStageMarker("V1", 19),
    env,
  );

  // 6) 解除只读后，同目录通过 --target all 升级至 1.0.3，验证 Windows + 小游戏共存与符号路径隔离
  const allLeakRes = runUnpackedCli(
    projDir,
    [
      "hotupdate-build",
      "--project",
      projDir,
      "--target",
      "all",
      "--profile",
      profile,
      "--version",
      "1.0.3",
      "--godot",
      godotBin,
      "--template",
      templateExe,
      "--out",
      patchDir,
      "--out-sym",
      path.join(patchDir, "leak.sym.json"),
    ],
    env,
    false,
  );
  assert.notEqual(allLeakRes.exitCode, 0, "--target all 符号落入输出目录必须提前拒绝");
  assert.deepEqual(snapshotDirFiles(patchDir), patchSnapBeforeFail, "--target all 预检失败不得修改既有输出");

  const mgSymV3 = path.join(mgSymDir, "mg-1.0.3.sym.json");
  const allV3Res = runUnpackedCli(
    projDir,
    [
      "hotupdate-build",
      "--project",
      projDir,
      "--target",
      "all",
      "--profile",
      profile,
      "--version",
      "1.0.3",
      "--godot",
      godotBin,
      "--template",
      templateExe,
      "--out",
      patchDir,
      "--out-sym",
      mgSymV3,
    ],
    env,
    true,
  );
  const allV3 = parseJsonStdout(allV3Res, `${profile} hotupdate-build all 1.0.3`);
  assert.equal(allV3.ok, true);
  assert.equal(allV3.target, "all");
  assert.equal(allV3.version, "1.0.3");
  assert.ok(allV3.outputs.minigame && allV3.outputs.windows);
  assert.equal(sha256File(userWindowsKeepPath), preWinPatchMgSnap.windowsKeep, "--target all 不得清空 <out>/windows/keep.txt");
  assert.equal(sha256File(userRootKeepPath), preWinPatchMgSnap.rootKeep);
  assert.ok(fs.existsSync(mgSymV3));
  const mgManifestV3 = JSON.parse(fs.readFileSync(path.join(patchDir, "hotupdate.minigame.manifest.json"), "utf8"));
  const winManifestV3 = JSON.parse(fs.readFileSync(patchManifestPath, "utf8"));
  assert.equal(mgManifestV3.version, "1.0.3");
  assert.equal(winManifestV3.version, "1.0.3");
  assert.equal(winManifestV3.pckSha256, sha256File(patchPckPath));
  assert.notEqual(winManifestV3.pckSha256, patchV2Manifest.pckSha256, "1.0.3 补丁摘要应不同于 1.0.2");

  const pureV3RunDir = path.join(tmpRoot, `06 纯运行目录 v3 all ${profile}`);
  fs.mkdirSync(pureV3RunDir, { recursive: true });
  fs.copyFileSync(exePath, path.join(pureV3RunDir, `${appName}.exe`));
  fs.copyFileSync(dllPath, path.join(pureV3RunDir, "gd_native_core.dll"));
  fs.copyFileSync(patchPckPath, path.join(pureV3RunDir, `${appName}.pck`));
  const v3Run = runExportedExeAndObserveMarker(
    pureV3RunDir,
    `${appName}.exe`,
    expectedStageMarker("V3", 199),
    env,
  );

  // 7) R2 遗留名称冲突保旧矩阵：基于真实首版交付（v1）+ 修改后的 v3 源码，在五种文件/目录组合下重导出，
  //    验证提交前拒绝、零旧版修改、零遗留误删、零临时残留，且保留的首版三件在纯净目录仍可运行并观察到首版标记
  const legacyConflictMatrix = {};
  const legacyCases = [
    {
      name: "aotFileAndRuntimeDir",
      setup(dir) {
        fs.writeFileSync(path.join(dir, "godottsx_aot.dll"), "USER_LEGACY_AOT_FILE", "utf8");
        const rtDir = path.join(dir, "godottsx_runtime.dll");
        fs.mkdirSync(rtDir, { recursive: true });
        fs.writeFileSync(path.join(rtDir, "nested.txt"), "USER_NESTED_CONTENT", "utf8");
      },
      regex: /godottsx_aot\.dll（文件）.*godottsx_runtime\.dll（目录）/,
    },
    {
      name: "aotFileOnly",
      setup(dir) {
        fs.writeFileSync(path.join(dir, "godottsx_aot.dll"), "USER_AOT_ONLY", "utf8");
      },
      regex: /godottsx_aot\.dll（文件）/,
    },
    {
      name: "runtimeFileOnly",
      setup(dir) {
        fs.writeFileSync(path.join(dir, "godottsx_runtime.dll"), "USER_RUNTIME_ONLY", "utf8");
      },
      regex: /godottsx_runtime\.dll（文件）/,
    },
    {
      name: "aotDirOnly",
      setup(dir) {
        const aotDir = path.join(dir, "godottsx_aot.dll");
        fs.mkdirSync(aotDir, { recursive: true });
        fs.writeFileSync(path.join(aotDir, "keep.dat"), "USER_AOT_DIR", "utf8");
      },
      regex: /godottsx_aot\.dll（目录）/,
    },
    {
      name: "runtimeDirOnly",
      setup(dir) {
        const rtDir = path.join(dir, "godottsx_runtime.dll");
        fs.mkdirSync(rtDir, { recursive: true });
        fs.writeFileSync(path.join(rtDir, "keep.dat"), "USER_RUNTIME_DIR", "utf8");
      },
      regex: /godottsx_runtime\.dll（目录）/,
    },
  ];

  for (const lc of legacyCases) {
    const conflictOutDir = path.join(tmpRoot, `07_legacy_conflict_${profile}_${lc.name}`);
    fs.cpSync(exportDir, conflictOutDir, { recursive: true });
    lc.setup(conflictOutDir);
    const snapBefore = snapshotDirFiles(conflictOutDir);
    const conflictRes = runUnpackedCli(
      projDir,
      [
        "export-windows",
        "--project",
        projDir,
        "--profile",
        profile,
        "--godot",
        godotBin,
        "--template",
        templateExe,
        "--name",
        appName,
        "--out",
        conflictOutDir,
      ],
      env,
      false,
    );
    assert.notEqual(conflictRes.exitCode, 0, `${profile} 遗留冲突 ${lc.name} 必须非零退出`);
    assert.match(
      `${conflictRes.stdout}\n${conflictRes.stderr}`,
      lc.regex,
      `${profile} 遗留冲突 ${lc.name} 未准确指出冲突项：${conflictRes.stderr}`,
    );
    assert.deepEqual(
      snapshotDirFiles(conflictOutDir),
      snapBefore,
      `${profile} 遗留冲突 ${lc.name} 失败后不得修改旧版三件、哨兵或遗留冲突项，也不得留下临时文件`,
    );
    // 将失败后保留的旧版三件部署到全新纯净目录实跑，确认仍是完整可运行的 v1
    const verifyCleanRunDir = path.join(tmpRoot, `07b_legacy_run_${profile}_${lc.name}`);
    fs.mkdirSync(verifyCleanRunDir, { recursive: true });
    fs.copyFileSync(path.join(conflictOutDir, `${appName}.exe`), path.join(verifyCleanRunDir, `${appName}.exe`));
    fs.copyFileSync(path.join(conflictOutDir, "gd_native_core.dll"), path.join(verifyCleanRunDir, "gd_native_core.dll"));
    fs.copyFileSync(path.join(conflictOutDir, `${appName}.pck`), path.join(verifyCleanRunDir, `${appName}.pck`));
    const preservedV1Run = runExportedExeAndObserveMarker(
      verifyCleanRunDir,
      `${appName}.exe`,
      expectedStageMarker("V1", 19),
      env,
    );
    legacyConflictMatrix[lc.name] = {
      exitCode: conflictRes.exitCode,
      dirUnchanged: true,
      preservedV1Marker: preservedV1Run.observedMarker,
      errors: preservedV1Run.errors,
    };
  }

  // 8) R2 真实四变体归档 DLL 身份与来源记录正负控（在克隆项目副本上执行，严禁修改原安装工程）
  const oppositeProfile = profile === "compact" ? "speed" : "compact";
  const dedicatedSubdir = profile === "speed" ? "release-v8-speed" : "release-v8";
  const oppositeDevSubdir = oppositeProfile === "speed" ? "release-v8-speed" : "release-v8";

  const runRealDllInputCase = (caseName, mutateProjFn, expectOk, expectedErrorRegex = null) => {
    const clonedProj = path.join(tmpRoot, `08_real_dll_${profile}_${caseName}`);
    fs.cpSync(projDir, clonedProj, { recursive: true });
    const caseOutDir = path.join(tmpRoot, `08_real_dll_out_${profile}_${caseName}`);
    fs.cpSync(exportDir, caseOutDir, { recursive: true });
    const outSnapBefore = snapshotDirFiles(caseOutDir);
    mutateProjFn(clonedProj);
    const res = runUnpackedCli(
      clonedProj,
      [
        "export-windows",
        "--project",
        clonedProj,
        "--profile",
        profile,
        "--godot",
        godotBin,
        "--template",
        templateExe,
        "--name",
        appName,
        "--out",
        caseOutDir,
      ],
      env,
      expectOk,
    );
    if (!expectOk) {
      assert.notEqual(res.exitCode, 0, `${profile} 真实输入负控 ${caseName} 必须非零退出`);
      if (expectedErrorRegex) {
        assert.match(`${res.stdout}\n${res.stderr}`, expectedErrorRegex, `${profile} ${caseName} 报错不符`);
      }
      assert.deepEqual(
        snapshotDirFiles(caseOutDir),
        outSnapBefore,
        `${profile} 真实输入负控 ${caseName} 失败前不得改动既有交付目录`,
      );
      return { exitCode: res.exitCode, outputUnchanged: true };
    }
    const parsed = parseJsonStdout(res, `${profile} real dll case ${caseName}`);
    const runDir = path.join(tmpRoot, `08b_real_dll_run_${profile}_${caseName}`);
    fs.mkdirSync(runDir, { recursive: true });
    fs.copyFileSync(path.join(caseOutDir, `${appName}.exe`), path.join(runDir, `${appName}.exe`));
    fs.copyFileSync(path.join(caseOutDir, "gd_native_core.dll"), path.join(runDir, "gd_native_core.dll"));
    fs.copyFileSync(path.join(caseOutDir, `${appName}.pck`), path.join(runDir, `${appName}.pck`));
    const runCheck = runExportedExeAndObserveMarker(
      runDir,
      `${appName}.exe`,
      expectedStageMarker("V3", 199),
      env,
    );
    return {
      exitCode: res.exitCode,
      compilerDllRelPath: path.relative(clonedProj, parsed.runtimeInputs.compilerDllPath).replace(/\\/g, "/"),
      compilerDllSha256: parsed.runtimeInputs.compilerDllSha256,
      shippingDllSha256: parsed.runtimeInputs.shippingDllSha256,
      observedMarker: runCheck.observedMarker,
      errors: runCheck.errors,
    };
  };

  const realDllIdentityControls = {};
  // 8a) 真实安装仅缺 shipping 来源记录 -> 拒绝且不改动交付目录
  realDllIdentityControls.missingShippingRecord = runRealDllInputCase(
    "missing_shipping_rec",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", profile, "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
    },
    false,
    /缺少.*shipping.*来源校验记录/,
  );

  // 8b) 真实安装将另一档 shipping DLL 放入当前档位并删其来源记录 -> 拒绝且不改动交付目录
  realDllIdentityControls.crossProfileShippingWithoutRecord = runRealDllInputCase(
    "cross_profile_no_rec",
    (dir) => {
      const oppShip = path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", oppositeProfile, "godottsx_runtime.dll");
      const curShip = path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "shipping", profile, "godottsx_runtime.dll");
      fs.copyFileSync(oppShip, curShip);
      fs.rmSync(`${curShip}.provenance.json`, { force: true });
    },
    false,
    /缺少.*shipping.*来源校验记录/,
  );

  // 8c) 真实来源记录缺关键身份字段（build.arch）-> 拒绝且不改动交付目录
  realDllIdentityControls.missingProvenanceKeyField = runRealDllInputCase(
    "missing_key_field",
    (dir) => {
      const provPath = path.join(
        dir,
        "addons",
        "godottsx_runtime",
        "bin",
        "windows",
        "shipping",
        profile,
        "godottsx_runtime.dll.provenance.json",
      );
      const doc = JSON.parse(fs.readFileSync(provPath, "utf8"));
      delete doc.build.arch;
      fs.writeFileSync(provPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    },
    false,
    /缺少关键字段 build\.arch/,
  );

  // 8d) 真实来源记录同批 sourceFingerprint 不符 -> 拒绝且不改动交付目录
  realDllIdentityControls.batchFingerprintMismatch = runRealDllInputCase(
    "batch_fp_mismatch",
    (dir) => {
      const provPath = path.join(
        dir,
        "addons",
        "godottsx_runtime",
        "bin",
        "windows",
        "shipping",
        profile,
        "godottsx_runtime.dll.provenance.json",
      );
      const doc = JSON.parse(fs.readFileSync(provPath, "utf8"));
      doc.sourceFingerprint = ALT_SYNTH_BATCH_FP;
      fs.writeFileSync(provPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    },
    false,
    /来源批次不一致/,
  );

  // 8e) 正控：仅删专用开发库记录，活动副本 release/godottsx_runtime.dll 具备完整同档同批来源记录 ->
  //     必须改用可核验的活动副本并保持真实摘要一致，且导出 EXE 实跑通过
  const activeFallbackRes = runRealDllInputCase(
    "verifiable_active_dev_fallback",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", dedicatedSubdir, "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
    },
    true,
  );
  assert.equal(
    activeFallbackRes.compilerDllRelPath,
    "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    `${profile} 专用开发库缺记录时必须切换至完整核验通过的活动开发副本`,
  );
  assert.equal(
    activeFallbackRes.compilerDllSha256,
    expV1.runtimeInputs.compilerDllSha256,
    `${profile} 活动开发副本摘要必须等于真实 ${profile} 开发库摘要`,
  );
  realDllIdentityControls.verifiableActiveDevFallback = activeFallbackRes;

  // 8f) 负控：专用与活动开发库均缺来源记录（所有候选都无法核验）-> 拒绝且不改动交付目录
  realDllIdentityControls.allDevCandidatesMissingRecord = runRealDllInputCase(
    "all_dev_missing_rec",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", dedicatedSubdir, "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
    },
    false,
    /无法核实.*开发态运行库[\s\S]*缺少.*来源校验记录/,
  );

  // 8g) 负控：专用开发库缺记录，且活动副本为另一档位真实开发库及其真实记录 -> 拒绝且不改动交付目录
  realDllIdentityControls.activeFallbackWrongProfile = runRealDllInputCase(
    "active_fallback_wrong_profile",
    (dir) => {
      fs.rmSync(
        path.join(dir, "addons", "godottsx_runtime", "bin", "windows", dedicatedSubdir, "godottsx_runtime.dll.provenance.json"),
        { force: true },
      );
      const oppDev = path.join(dir, "addons", "godottsx_runtime", "bin", "windows", oppositeDevSubdir, "godottsx_runtime.dll");
      const actDev = path.join(dir, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll");
      fs.copyFileSync(oppDev, actDev);
      fs.copyFileSync(`${oppDev}.provenance.json`, `${actDev}.provenance.json`);
    },
    false,
    /无法核实.*开发态运行库[\s\S]*档位不匹配/,
  );

  // 检查 .godottsx 临时补丁工作区已清理干净
  const dotTsxEntries = fs.existsSync(path.join(projDir, ".godottsx"))
    ? fs.readdirSync(path.join(projDir, ".godottsx"))
    : [];
  assert.equal(
    dotTsxEntries.some((n) => n.startsWith("win-patch-stage-") || n.startsWith("export-win-") || n.startsWith("protect-stage-")),
    false,
    `${profile} .godottsx 目录残留临时工作区：${dotTsxEntries.join(", ")}`,
  );

  return {
    profile,
    runtimeInputs: {
      compilerDllRelPath: path.relative(projDir, expV1.runtimeInputs.compilerDllPath).replace(/\\/g, "/"),
      compilerDllBytes: expV1.runtimeInputs.compilerDllBytes,
      compilerDllSha256: expV1.runtimeInputs.compilerDllSha256,
      shippingDllRelPath: path.relative(projDir, expV1.runtimeInputs.shippingDllPath).replace(/\\/g, "/"),
      shippingDllBytes: expV1.runtimeInputs.shippingDllBytes,
      shippingDllSha256: expV1.runtimeInputs.shippingDllSha256,
    },
    exportV1: {
      executionMode: expV1.executionMode,
      engineRebuilt: expV1.engineRebuilt,
      exeBytes: expV1.exeBytes,
      exeSha256: expV1.exeSha256,
      pckBytes: expV1.pckBytes,
      pckSha256: expV1.pckSha256,
      runtimeDllBytes: expV1.runtimeDllBytes,
      runtimeDllSha256: expV1.runtimeDllSha256,
      auditSummary: auditDoc.summary,
      pckAudit: v1PckAudit,
      run: v1Run,
    },
    exportNoAot: {
      runtimeDeliveryTier: noAotJson.protection.aotAuditSummary.runtimeDeliveryTier,
      run: noAotRun,
    },
    patchV2: {
      version: patchV2Manifest.version,
      pckBytes: patchV2Manifest.pckBytes,
      pckSha256: patchV2Manifest.pckSha256,
      pckAudit: v2PatchAudit,
      runWithV1ExeAndDll: v2Run,
      preservedWindowsDirSentinel: true,
      preservedMinigameArtifacts: true,
    },
    rollbackControls: {
      patchManifestReadOnlyRestoredV2: true,
      patchRollbackRunObservedV2: rollbackPatchRun.observedMarker,
      exportExeReadOnlyRestoredV1: true,
      exportRollbackRunObservedV1: rollbackExportRun.observedMarker,
      targetAllSymLeakRejectedWithoutMutation: true,
    },
    upgradeTargetAllV3: {
      version: winManifestV3.version,
      minigameVersion: mgManifestV3.version,
      pckBytes: winManifestV3.pckBytes,
      pckSha256: winManifestV3.pckSha256,
      runWithV1ExeAndDll: v3Run,
      preservedWindowsDirSentinel: true,
    },
    legacyConflictMatrix,
    realDllIdentityControls,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r2b2 独立Win导出 "));
  const replacements = [
    [tmpRoot, "<STANDALONE_WIN_TEMP>"],
    [repoRoot, "<REPO_ROOT>"],
  ];

  const report = {
    ok: false,
    version: options.version,
    hostPlatform,
    nodeVersion: process.version,
    archiveAndIsolation: null,
    pureNodeNegativeControls: null,
    realWindowsExport: {
      ran: false,
      skippedReason: "",
      profiles: {},
    },
  };

  try {
    let addonZipPath;
    let toolchainTarPath;
    if (options.archiveDir) {
      addonZipPath = path.join(options.archiveDir, "godottsx-addon.zip");
      toolchainTarPath = path.join(options.archiveDir, "godottsx-toolchain.tar.gz");
      assert.ok(fs.existsSync(addonZipPath), `缺少指定 addon 包：${addonZipPath}`);
      assert.ok(fs.existsSync(toolchainTarPath), `缺少指定 toolchain 包：${toolchainTarPath}`);
    } else {
      const distDir = path.join(tmpRoot, "00 自打包产物");
      const pkg = packageGodotAddon(["--out", distDir, "--version", options.version]);
      assert.equal(pkg.ok, true);
      addonZipPath = pkg.addonZipPath;
      toolchainTarPath = pkg.toolchainTarPath;
    }

    const pureEnvRoot = path.join(tmpRoot, "env_pure_node");
    const pureEnv = buildIsolatedEnv(pureEnvRoot, "");

    report.archiveAndIsolation = verifyToolchainArchiveAndModuleIsolation(toolchainTarPath, tmpRoot, pureEnv);
    report.pureNodeNegativeControls = runPureNodeBoundaryAndNegativeControls(
      addonZipPath,
      toolchainTarPath,
      tmpRoot,
      pureEnv,
    );

    const godotBin = options.skipGodot ? "" : resolveGodotCandidate(options.godotBin);
    const templateExe = options.skipGodot ? "" : resolveTemplateCandidate(options.templateExe);
    const mirrorSourceDir = options.runtimeMirrorDir || options.archiveDir || "";
    const winArchiveInfo = inspectWindowsFourVariantArchive(mirrorSourceDir);

    const canRunRealWindows =
      hostPlatform === "windows" &&
      !options.skipGodot &&
      Boolean(godotBin) &&
      Boolean(templateExe) &&
      winArchiveInfo.available;

    if (!canRunRealWindows) {
      const reasons = [];
      if (hostPlatform !== "windows") reasons.push(`host=${hostPlatform}`);
      if (options.skipGodot) reasons.push("skip-godot");
      if (!godotBin) reasons.push("missing-godot-bin");
      if (!templateExe) reasons.push("missing-windows-release-template");
      if (!winArchiveInfo.available) reasons.push(winArchiveInfo.reason);
      const reasonText = reasons.join(", ");
      if (options.requireGodot) {
        throw new Error(`--require-godot 已开启，但缺少真实 Windows 实跑条件：${reasonText}`);
      }
      report.realWindowsExport.skippedReason = reasonText;
    } else {
      const templateSha256 = sha256File(templateExe);
      const mirrorDir = path.join(tmpRoot, "00 本地回环Windows镜像");
      fs.mkdirSync(mirrorDir, { recursive: true });
      const mirroredArchive = path.join(mirrorDir, "godottsx-runtime-windows-x86_64.tar.gz");
      fs.copyFileSync(winArchiveInfo.archivePath, mirroredArchive);
      fs.writeFileSync(
        path.join(mirrorDir, "SHA256SUMS.txt"),
        `${winArchiveInfo.archiveSha256}  godottsx-runtime-windows-x86_64.tar.gz\n`,
        "utf8",
      );

      const server = await startMirrorServer(mirrorDir);
      try {
        // 严格顺序执行 compact 与 speed，避免并发启动多个 Godot 进程
        for (const profile of ["compact", "speed"]) {
          report.realWindowsExport.profiles[profile] = await runRealProfileSuite({
            profile,
            addonZipPath,
            toolchainTarPath,
            mirrorBaseUrl: server.baseUrl,
            version: options.version,
            godotBin,
            templateExe,
            templateSha256,
            tmpRoot,
          });
        }
      } finally {
        await server.close();
      }

      const compactInputs = report.realWindowsExport.profiles.compact.runtimeInputs;
      const speedInputs = report.realWindowsExport.profiles.speed.runtimeInputs;
      assert.notEqual(
        compactInputs.compilerDllSha256,
        speedInputs.compilerDllSha256,
        "compact 与 speed 开发编译 DLL 摘要必须可区分",
      );
      assert.notEqual(
        compactInputs.shippingDllSha256,
        speedInputs.shippingDllSha256,
        "compact 与 speed shipping 交付 DLL 摘要必须可区分",
      );

      report.realWindowsExport.ran = true;
      report.realWindowsExport.templateSha256 = templateSha256;
      report.realWindowsExport.windowsArchiveSha256 = winArchiveInfo.archiveSha256;
    }

    report.ok = true;
    const sanitized = sanitizeDeep(report, replacements);
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, JSON.stringify(sanitized, null, 2) + "\n", "utf8");
    }
    console.log(
      `Standalone Windows export regression passed (host=${hostPlatform}, realWindowsExport=${report.realWindowsExport.ran}${report.realWindowsExport.skippedReason ? `, reason=${report.realWindowsExport.skippedReason}` : ""}).`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
