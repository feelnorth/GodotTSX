#!/usr/bin/env node
"use strict";

// 独立发行包（godottsx-addon.zip + godottsx-toolchain.tar.gz）端到端验收回归：
// 1) 在源码树外的临时目录（含空格与中文）消费真实打包产物，严禁退回仓库 CLI / 源码 / 全局依赖 / NODE_PATH / 提示文件；
// 2) 验证归档纯净度（插件轻量、无提前激活 .gdextension、无测试树/完整 node_modules/开发机路径）、--help 与空项目 doctor；
// 3) 编辑器独立首装入口：compact 与 speed 双档位均跑通 init --from-editor --with-starter -> bundle -> doctor，
//    并在装有官方 Godot 4.6.2 时验证无 hint 发现独立 CLI + 真实宿主库加载与编译产物装载；
// 4) CLI 独立首装入口：经隔离回环镜像 install-runtime --platforms host --with-starter 首次安装、断网离线复用、
//    compact/speed 双档位验证以及重复初始化不破坏用户脚本/第三方插件/自定义配置；
// 5) 必败负向控制：缺失 typescript、缺失预编译 SDK、缺宿主不能就绪、损坏缓存（字节篡改/截断）均明确报错不退回仓库。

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
const { SDK_MODULES } = require("../tools/package-godot-addon/sdk-commonjs-builder.cjs");
const {
  STATIC_WEB_TEMPLATE_REL_PATH,
  STATIC_WEB_TEMPLATE_RES_PATH,
  validateProjectWebStaticTemplateZip,
} = require("../tools/godottsx-cli/web-export-preset.cjs");
const {
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
  verifyToolchainHotUpdateWasmPolicy,
} = require("../tools/native-runtime-build-toolchain/package-web-runtime.cjs");
const { resolveWebExportPresetFromText } = require("./run-godot-web-export.cjs");

const repoRoot = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    runtimeMirrorDir: "",
    version: "v0.1.0-rc.standalone",
    reportJson: "",
    windowsTemplate: "",
    skipGodot: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--archive-dir" && argv[i + 1]) {
      options.archiveDir = path.resolve(argv[++i]);
    } else if (a.startsWith("--archive-dir=")) {
      options.archiveDir = path.resolve(a.slice("--archive-dir=".length));
    } else if (a === "--runtime-mirror-dir" && argv[i + 1]) {
      options.runtimeMirrorDir = path.resolve(argv[++i]);
    } else if (a.startsWith("--runtime-mirror-dir=")) {
      options.runtimeMirrorDir = path.resolve(a.slice("--runtime-mirror-dir=".length));
    } else if (a === "--version" && argv[i + 1]) {
      options.version = String(argv[++i]).trim();
    } else if (a.startsWith("--version=")) {
      options.version = a.slice("--version=".length).trim();
    } else if (a === "--report-json" && argv[i + 1]) {
      options.reportJson = path.resolve(argv[++i]);
    } else if (a.startsWith("--report-json=")) {
      options.reportJson = path.resolve(a.slice("--report-json=".length));
    } else if (a === "--windows-template" && argv[i + 1]) {
      options.windowsTemplate = path.resolve(argv[++i]);
    } else if (a.startsWith("--windows-template=")) {
      options.windowsTemplate = path.resolve(a.slice("--windows-template=".length));
    } else if (a === "--skip-godot") {
      options.skipGodot = true;
    }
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

function sanitizeDeep(obj, replacements) {
  if (typeof obj === "string") return sanitizeString(obj, replacements);
  if (Array.isArray(obj)) return obj.map((v) => sanitizeDeep(v, replacements));
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = sanitizeDeep(v, replacements);
    }
    return out;
  }
  return obj;
}

// 纯 Node 解析 ZIP 归档（不依赖系统 python/unzip，跨 Windows/Linux 通用）
function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, `无效 ZIP 归档（未找到 EOCD）：${zipPath}`);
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
    let data;
    if (method === 0) {
      data = Buffer.from(rawComp);
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawComp);
    } else {
      throw new Error(`不支持的 ZIP 压缩方法 ${method}：${name}`);
    }
    assert.equal(data.length, uncompSize, `ZIP 解压长度不一致：${name}`);
    entries.push({ name, data });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipToDir(zipPath, destDir) {
  const entries = readZipEntries(zipPath);
  for (const entry of entries) {
    assert.ok(!entry.name.startsWith("/") && !entry.name.split("/").includes(".."), `ZIP 路径越界：${entry.name}`);
    const dst = path.join(destDir, entry.name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, entry.data);
  }
  return entries.map((e) => e.name);
}

function listTarGzEntries(tarPath) {
  const res = childProcess.spawnSync("tar", ["-tzf", tarPath], { encoding: "utf8" });
  assert.equal(res.status, 0, `列出 tar.gz 失败：${res.stderr}`);
  return res.stdout
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/^\.\//, ""))
    .filter((s) => s && !s.endsWith("/"));
}

function extractTarGzToDir(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", tarPath, "-C", destDir], {
    cwd: destDir,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `解压 tar.gz 失败：${res.stderr}`);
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

function runUnpackedCli(projectDir, args, env, expectOk = true) {
  const cliPath = path.join(projectDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
  assert.ok(fs.existsSync(cliPath), `解压后的独立 CLI 不存在：${cliPath}`);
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
      `独立 CLI 执行失败 (exit=${res.status}): ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
    );
  }
  return {
    cliPath,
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
      reject(new Error(`独立 CLI 执行超时：${args.join(" ")}`));
    }, 180000);
    child.stdout.on("data", (c) => outChunks.push(c));
    child.stderr.on("data", (c) => errChunks.push(c));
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
        resolve({ cliPath, exitCode: code, stdout, stderr });
      } catch (err) {
        reject(err);
      }
    });
  });
}

function parseJsonStdout(runRes, label) {
  const trimmed = runRes.stdout.trim();
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`${label} 输出非合法 JSON：${err.message}\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`);
  }
}

function verifyModuleResolutionIsolated(projectDir, env) {
  const probeScript = [
    'const path = require("node:path");',
    'const root = path.resolve(process.cwd(), "libs/godottsx");',
    'const mods = [',
    '  "./tools/godottsx-cli/web-export-preset.cjs",',
    '  "./tools/native-runtime-build-toolchain/download-runtime-binaries.cjs",',
    '  "./tools/godottsx-script-metadata/project-typescript.cjs",',
    '  "./tools/godottsx-script-metadata/lifecycle-migration.cjs",',
    '  "./tools/godottsx-script-metadata/parse-godottsx-script-metadata.cjs",',
    '  "./tools/godottsx-trim/trim-config-and-scanner.cjs",',
    '  "./tools/godottsx-project-types/generate-project-env-dts.cjs",',
    '  "./tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs",',
    '];',
    'for (const rel of mods) require(path.join(root, rel));',
    'const loaded = Object.keys(require.cache).sort();',
    'console.log(JSON.stringify({ ok: true, root, loaded }));',
  ].join("\n");
  const res = childProcess.spawnSync(process.execPath, ["-e", probeScript], {
    cwd: projectDir,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(res.status, 0, `模块解析隔离探针失败：\n${res.stdout}\n${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim());
  const expectedRootNorm = normPath(path.join(projectDir, "libs", "godottsx"));
  const repoRootNorm = normPath(repoRoot);
  assert.ok(parsed.loaded.length >= 10, `加载模块数异常偏少：${parsed.loaded.length}`);
  let sawTypescript = false;
  for (const modPath of parsed.loaded) {
    const n = normPath(modPath);
    assert.ok(
      n.startsWith(expectedRootNorm + "/"),
      `检测到越界模块解析（必须位于独立解压目录 libs/godottsx 下）：${modPath}`,
    );
    assert.ok(!n.startsWith(repoRootNorm + "/"), `检测到退回源码仓库模块：${modPath}`);
    if (n.endsWith("/node_modules/typescript/lib/typescript.js")) {
      sawTypescript = true;
    }
  }
  assert.equal(sawTypescript, true, "必须从独立工具链自带的 libs/godottsx/node_modules/typescript/lib/typescript.js 解析 TypeScript");
  return parsed.loaded;
}

function createBlankGodotProject(projectDir, appName, extraPlugins = ["res://addons/other_plugin/plugin.cfg"]) {
  fs.mkdirSync(projectDir, { recursive: true });
  const enabledList = extraPlugins.map((p) => `"${p}"`).join(", ");
  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${appName}"`,
      "",
      "[editor_plugins]",
      `enabled=PackedStringArray(${enabledList})`,
      "",
    ].join("\n"),
    "utf8",
  );
}

function findGodotBin() {
  const candidates = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64.exe",
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function findWindowsReleaseTemplate(explicitPath) {
  const appData = process.env.APPDATA || "";
  const candidates = [
    explicitPath,
    process.env.GODOTTSX_WINDOWS_RELEASE_TEMPLATE,
    appData ? path.join(appData, "Godot", "export_templates", "4.6.2.stable", "windows_release_x86_64.exe") : "",
    path.join(repoRoot, ".tools", "godot-export-templates", "4.6.2.stable", "windows_release_x86_64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function isFourVariantWindowsArchive(archivePath) {
  if (!archivePath || !fs.existsSync(archivePath)) return false;
  const entries = listTarGzEntries(archivePath);
  return (
    entries.includes("godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll") &&
    entries.includes(".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll") &&
    entries.includes("godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll") &&
    entries.includes("godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll")
  );
}

function prepareHostRuntimeMirror(tmpRoot, hostPlatform, runtimeMirrorDir) {
  const mirrorDir = path.join(tmpRoot, "本地回环镜像 mirror");
  fs.mkdirSync(mirrorDir, { recursive: true });
  const archiveName = PLATFORM_ARCHIVES[hostPlatform];
  assert.ok(archiveName, `未知宿主平台：${hostPlatform}`);

  if (runtimeMirrorDir) {
    const srcArchive = path.join(runtimeMirrorDir, archiveName);
    assert.ok(fs.existsSync(srcArchive), `指定镜像目录缺少宿主运行库归档：${srcArchive}`);
    const dstArchive = path.join(mirrorDir, archiveName);
    fs.copyFileSync(srcArchive, dstArchive);
    const sha = sha256File(dstArchive);
    fs.writeFileSync(path.join(mirrorDir, "SHA256SUMS.txt"), `${sha}  ${archiveName}\n`, "utf8");
    return {
      mirrorDir,
      archiveName,
      archivePath: dstArchive,
      archiveSha256: sha,
      sourceKind: "provided-release-archive",
      runtimeSources: { archive: archiveName, sha256: sha },
      expectedHostShaByProfile: null,
    };
  }

  // 本机组装与 .github/workflows/release-binaries.yml 同结构的真实宿主运行库归档（严禁伪造空二进制）
  const stageDir = path.join(tmpRoot, "runtime-archive-stage");
  fs.mkdirSync(stageDir, { recursive: true });

  if (hostPlatform === "windows") {
    const compactDll = path.join(
      repoRoot,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
    );
    const speedDll = path.join(
      repoRoot,
      ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll",
    );
    const fallbackReleaseDll = path.join(
      repoRoot,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    );
    assert.ok(fs.existsSync(compactDll), `缺少本机真实 Windows compact 运行库：${compactDll}`);
    const chosenSpeedDll = fs.existsSync(speedDll) ? speedDll : fallbackReleaseDll;
    assert.ok(fs.existsSync(chosenSpeedDll), `缺少本机真实 Windows speed 运行库：${chosenSpeedDll}`);

    const compactSha = sha256File(compactDll);
    const speedSha = sha256File(chosenSpeedDll);
    assert.notEqual(compactSha, speedSha, "Windows compact 与 speed 真实运行库 SHA-256 应可区分");

    const copyWithProv = (src, dstDir) => {
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(src, path.join(dstDir, "godottsx_runtime.dll"));
      if (fs.existsSync(src + ".provenance.json")) {
        fs.copyFileSync(src + ".provenance.json", path.join(dstDir, "godottsx_runtime.dll.provenance.json"));
      }
    };
    copyWithProv(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8"));
    copyWithProv(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release"));
    copyWithProv(compactDll, path.join(stageDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug"));
    copyWithProv(
      chosenSpeedDll,
      path.join(stageDir, ".generated-checks/native-runtime-speed/windows/release-v8-speed"),
    );

    const outArchive = path.join(mirrorDir, archiveName);
    const tarRes = childProcess.spawnSync("tar", ["-czf", outArchive, "-C", stageDir, "."], { encoding: "utf8" });
    assert.equal(tarRes.status, 0, `打包本机 Windows 运行库镜像归档失败：${tarRes.stderr}`);
    const archiveSha = sha256File(outArchive);
    fs.writeFileSync(path.join(mirrorDir, "SHA256SUMS.txt"), `${archiveSha}  ${archiveName}\n`, "utf8");
    return {
      mirrorDir,
      archiveName,
      archivePath: outArchive,
      archiveSha256: archiveSha,
      sourceKind: "real-windows-host-binaries",
      runtimeSources: {
        compact: {
          repoRelPath: "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
          bytes: fs.statSync(compactDll).size,
          sha256: compactSha,
        },
        speed: {
          repoRelPath: path.relative(repoRoot, chosenSpeedDll).replace(/\\/g, "/"),
          bytes: fs.statSync(chosenSpeedDll).size,
          sha256: speedSha,
        },
      },
      expectedHostShaByProfile: {
        compact: compactSha,
        speed: speedSha,
      },
    };
  }

  // 非 Windows 本机若存在真实宿主库则打包该真实库
  const relSentinel = PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform];
  const srcHostLib = path.join(repoRoot, "godot-js-bridge-demo", relSentinel);
  assert.ok(
    fs.existsSync(srcHostLib),
    `未提供 --runtime-mirror-dir 且本机仓库缺少真实 ${hostPlatform} 宿主运行库：${srcHostLib}`,
  );
  const hostSha = sha256File(srcHostLib);
  const dstRel = path.join(stageDir, "godot-js-bridge-demo", relSentinel);
  const dstDbg = dstRel.replace(/[/\\]release[/\\]/, `${path.sep}debug${path.sep}`);
  for (const dst of [dstRel, dstDbg]) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(srcHostLib, dst);
    if (fs.existsSync(srcHostLib + ".provenance.json")) {
      fs.copyFileSync(srcHostLib + ".provenance.json", dst + ".provenance.json");
    }
  }
  const outArchive = path.join(mirrorDir, archiveName);
  const tarRes = childProcess.spawnSync("tar", ["-czf", outArchive, "-C", stageDir, "."], { encoding: "utf8" });
  assert.equal(tarRes.status, 0, `打包本机 ${hostPlatform} 运行库镜像归档失败：${tarRes.stderr}`);
  const archiveSha = sha256File(outArchive);
  fs.writeFileSync(path.join(mirrorDir, "SHA256SUMS.txt"), `${archiveSha}  ${archiveName}\n`, "utf8");
  return {
    mirrorDir,
    archiveName,
    archivePath: outArchive,
    archiveSha256: archiveSha,
    sourceKind: `real-${hostPlatform}-host-binary`,
    runtimeSources: {
      host: {
        repoRelPath: path.relative(repoRoot, srcHostLib).replace(/\\/g, "/"),
        bytes: fs.statSync(srcHostLib).size,
        sha256: hostSha,
      },
    },
    expectedHostShaByProfile: { compact: hostSha, speed: hostSha },
  };
}

function installRuntimeInEditorLayout(archivePath, projectDir) {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-editor-rt-stage-"));
  try {
    extractTarGzToDir(archivePath, stageDir);
    const copyRec = (src, dst) => {
      if (!fs.existsSync(src)) return;
      fs.mkdirSync(dst, { recursive: true });
      for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, e.name);
        const d = path.join(dst, e.name);
        if (e.isDirectory()) copyRec(s, d);
        else fs.copyFileSync(s, d);
      }
    };
    // 严格模拟 godottsx_installer_panel.gd::_extract_cached_archive 的解压目录结构
    const demoRt = path.join(stageDir, "godot-js-bridge-demo", "addons", "godottsx_runtime");
    const directRt = path.join(stageDir, "addons", "godottsx_runtime");
    if (fs.existsSync(demoRt)) copyRec(demoRt, path.join(projectDir, "addons", "godottsx_runtime"));
    else if (fs.existsSync(directRt)) copyRec(directRt, path.join(projectDir, "addons", "godottsx_runtime"));

    for (const speedPlat of ["windows", "android"]) {
      const speedSrc = path.join(stageDir, ".generated-checks", "native-runtime-speed", speedPlat, "release-v8-speed");
      if (fs.existsSync(speedSrc)) {
        copyRec(speedSrc, path.join(projectDir, "addons", "godottsx_runtime", "bin", speedPlat, "release-v8-speed"));
      }
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function runGodotHeadlessStandaloneCheck(godotBin, projectDir, expectedCliPath, env) {
  const smokeGd = path.join(projectDir, "_r0_standalone_godot_smoke.gd");
  fs.writeFileSync(
    smokeGd,
    [
      "extends SceneTree",
      "",
      "func _init() -> void:",
      '  var plugin_script: Script = load("res://addons/godottsx_editor/plugin.gd")',
      '  var installer_script: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
      '  var export_script: Script = load("res://addons/godottsx_editor/godottsx_trim_export_panel.gd")',
      "  if plugin_script == null or installer_script == null or export_script == null:",
      '    push_error("Failed to load GodotTSX addon scripts")',
      "    quit(1)",
      "    return",
      '  var resolved_cli: String = String(plugin_script.call("resolve_cli_script_path"))',
      "  var installer_ctrl: Control = installer_script.new()",
      '  var installer_resolved_cli: String = String(installer_ctrl.call("_resolve_cli_path_including_custom_input"))',
      '  var host_initialized: bool = bool(installer_script.call("is_project_initialized_for_host"))',
      '  var gdext_class_exists: bool = ClassDB.class_exists("GodotTSXRuntime")',
      "  var runtime_initialized := false",
      "  var bundle_loaded := false",
      '  var runtime_engine := ""',
      '  var runtime_bundle_name := ""',
      "  if gdext_class_exists:",
      '    var rt: Node = ClassDB.instantiate("GodotTSXRuntime")',
      "    if rt != null:",
      '      rt.name = "R0StandaloneRuntime"',
      "      root.add_child(rt)",
      '      rt.call("initialize_runtime", {"requestedEngine": "v8"})',
      '      rt.call("load_bundle_manifest", {"manifestPath": "res://bundle/godottsx.bundle.json"})',
      '      var health: Dictionary = rt.call("get_runtime_health") if rt.has_method("get_runtime_health") else {}',
      '      var snap: Dictionary = rt.call("get_runtime_snapshot") if rt.has_method("get_runtime_snapshot") else {}',
      '      runtime_initialized = bool(health.get("initialized", false))',
      '      bundle_loaded = bool(health.get("bundleLoaded", false))',
      '      var backend: Dictionary = snap.get("backend", {}) if snap.get("backend") is Dictionary else {}',
      '      runtime_engine = String(backend.get("engine", ""))',
      '      runtime_bundle_name = String(snap.get("bundleName", ""))',
      '      if rt.has_method("dispose_runtime"):',
      '        rt.call("dispose_runtime")',
      "      root.remove_child(rt)",
      "      rt.free()",
      "  installer_ctrl.free()",
      '  print(JSON.stringify({"ok": true, "resolvedCli": resolved_cli, "installerResolvedCli": installer_resolved_cli, "hostInitialized": host_initialized, "gdextClassExists": gdext_class_exists, "runtimeInitialized": runtime_initialized, "bundleLoaded": bundle_loaded, "runtimeEngine": runtime_engine, "runtimeBundleName": runtime_bundle_name}))',
      "  quit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  // 先执行 --headless --import 让 Godot 为空白工程注册新安装的 .gdextension 到 .godot/extension_list.cfg
  const importRes = childProcess.spawnSync(
    godotBin,
    ["--headless", "--path", projectDir, "--import", "--quit"],
    { cwd: projectDir, env, encoding: "utf8", timeout: 90000 },
  );
  assert.equal(
    importRes.status,
    0,
    `Godot headless --import 失败 (exit=${importRes.status}):\n${importRes.stdout}\n${importRes.stderr}`,
  );

  const runRes = childProcess.spawnSync(
    godotBin,
    ["--headless", "--path", projectDir, "--script", "res://_r0_standalone_godot_smoke.gd"],
    { cwd: projectDir, env, encoding: "utf8", timeout: 90000 },
  );
  assert.equal(
    runRes.status,
    0,
    `Godot headless 独立工程验证失败 (exit=${runRes.status}):\n${runRes.stdout}\n${runRes.stderr}`,
  );
  const jsonLine = (runRes.stdout || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith("{") && l.includes("gdextClassExists"));
  assert.ok(jsonLine, `未找到 Godot headless 独立验证 JSON：\n${runRes.stdout}\n${runRes.stderr}`);
  const parsed = JSON.parse(jsonLine);
  assert.equal(parsed.ok, true);
  assert.equal(
    normPath(parsed.resolvedCli),
    normPath(expectedCliPath),
    `无 hint 条件下插件必须发现独立 CLI（期望 ${expectedCliPath}，实际 ${parsed.resolvedCli}）`,
  );
  assert.equal(
    normPath(parsed.installerResolvedCli),
    normPath(expectedCliPath),
    `无 hint 条件下安装面板必须发现独立 CLI（期望 ${expectedCliPath}，实际 ${parsed.installerResolvedCli}）`,
  );
  assert.equal(parsed.hostInitialized, true, "Godot 端 is_project_initialized_for_host 必须为 true");
  assert.equal(parsed.gdextClassExists, true, "Godot 4.6.2 必须真实加载 GodotTSXRuntime GDExtension");
  assert.equal(parsed.runtimeInitialized, true, "真实宿主运行库必须成功初始化 V8 运行时");
  assert.equal(parsed.bundleLoaded, true, "真实宿主运行库必须成功加载编译后的 bundle/godottsx.bundle.json");
  assert.equal(parsed.runtimeEngine, "v8", "Windows 宿主必须激活 V8 后端");
  return parsed;
}

const SEMVER_STRICT_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function deriveExpectedStandaloneSdkVersion(toolchainManifest, addonPluginBaseVersion = "0.1.0") {
  const rawVer = String((toolchainManifest && toolchainManifest.version) || "").trim();
  const stripped = rawVer.replace(/^[vV]/, "");
  if (SEMVER_STRICT_RE.test(stripped)) {
    return stripped;
  }
  const baseRaw = String((toolchainManifest && toolchainManifest.baseVersion) || addonPluginBaseVersion || "0.1.0")
    .trim()
    .replace(/^[vV]/, "");
  const baseMatch = baseRaw.match(/^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))/);
  const baseCore = baseMatch ? baseMatch[1] : "0.1.0";
  const rawRev = String(
    (toolchainManifest && toolchainManifest.gitRev) ||
      (toolchainManifest && toolchainManifest.gitCommit ? String(toolchainManifest.gitCommit).slice(0, 8) : ""),
  )
    .trim()
    .toLowerCase()
    .replace(/[^0-9a-z-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const safeRev = /^0\d+$/.test(rawRev) ? `g${rawRev}` : rawRev;
  const generic = new Set(["", "release", "standalone", "local", "latest"]);
  return safeRev && !generic.has(safeRev) ? `${baseCore}-standalone.${safeRev}` : `${baseCore}-standalone`;
}

function assertGeneratedSdkPackageContract(projectDir, expectedSdkVersion, label = "") {
  const sdkPkgPath = path.join(projectDir, "libs", "godottsx", "package.json");
  assert.ok(fs.existsSync(sdkPkgPath), `${label} 缺少生成的 libs/godottsx/package.json`);
  const sdkPkg = JSON.parse(fs.readFileSync(sdkPkgPath, "utf8"));
  assert.equal(sdkPkg.name, "godottsx", `${label} SDK package.json name 必须为 godottsx`);
  assert.equal(
    sdkPkg.version,
    expectedSdkVersion,
    `${label} 生成的 libs/godottsx/package.json 版本不符（期望 ${expectedSdkVersion}，实际 ${sdkPkg.version}）`,
  );
  assert.match(sdkPkg.version, SEMVER_STRICT_RE, `${label} SDK version 必须是合法 SemVer：${sdkPkg.version}`);
  assert.equal(sdkPkg.private, true);
  assert.equal(sdkPkg.main, "./sdk/godottsx/index.js", `${label} SDK main 入口不得被破坏`);
  assert.equal(sdkPkg.types, "./types/index.d.ts", `${label} SDK types 入口不得被破坏`);
  assert.deepEqual(
    sdkPkg.exports,
    {
      ".": {
        types: "./types/index.d.ts",
        default: "./sdk/godottsx/index.js",
      },
      "./godot": {
        types: "./types/godot.d.ts",
        default: "./sdk/godottsx/godot.js",
      },
    },
    `${label} SDK exports 映射不得被破坏`,
  );
  return sdkPkg;
}

function assertInitializedProjectArtifacts(projectDir, profile, hostPlatform, expectedHostSha, expectedSdkVersion = "") {
  const sentinelRel = PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform];
  const sentinelPath = path.join(projectDir, sentinelRel);
  assert.ok(fs.existsSync(sentinelPath) && fs.statSync(sentinelPath).size > 0, `缺少宿主运行库：${sentinelRel}`);
  if (expectedHostSha) {
    assert.equal(
      sha256File(sentinelPath),
      expectedHostSha,
      `${profile} 档位激活的宿主运行库 SHA-256 必须与真实 ${profile} 库一致`,
    );
  }
  if (hostPlatform === "windows") {
    const debugDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
    assert.ok(fs.existsSync(debugDll) && fs.statSync(debugDll).size > 0, "Windows debug 运行库必须到位");
    if (expectedHostSha) {
      assert.equal(sha256File(debugDll), expectedHostSha, "Windows debug 运行库必须与激活档位一致");
    }
  }

  const gdextPath = path.join(projectDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
  assert.ok(fs.existsSync(gdextPath), "必须存在已激活的 .gdextension");
  assert.match(fs.readFileSync(gdextPath, "utf8"), /^\s*reloadable\s*=\s*false\s*$/m, ".gdextension 必须设置 reloadable = false");

  assert.equal(
    fs.existsSync(path.join(projectDir, "addons/godottsx_editor/godottsx_cli_hint.json")),
    false,
    "独立安装项目不得生成指向开发机源码仓的 godottsx_cli_hint.json",
  );

  const projectGodotText = fs.readFileSync(path.join(projectDir, "project.godot"), "utf8");
  assert.ok(projectGodotText.includes('"res://addons/other_plugin/plugin.cfg"'), "必须保留原有无关插件");
  assert.ok(projectGodotText.includes('"res://addons/godottsx_editor/plugin.cfg"'), "必须启用 GodotTSX Studio 插件");

  // SDK 运行文件与 prebuilt 逐项核对
  const sdkRoot = path.join(projectDir, "libs/godottsx/sdk");
  const prebuiltSdkRoot = path.join(projectDir, "libs/godottsx/prebuilt/sdk", profile);
  for (const mod of [...SDK_MODULES, "godottsx/godot.js"]) {
    const installedMod = path.join(sdkRoot, mod);
    const prebuiltMod = path.join(prebuiltSdkRoot, mod);
    assert.ok(fs.existsSync(installedMod) && fs.statSync(installedMod).size > 0, `缺少 SDK 运行文件：${mod}`);
    assert.equal(sha256File(installedMod), sha256File(prebuiltMod), `SDK 文件 ${mod} 必须源自 prebuilt/${profile}`);
  }

  assert.ok(fs.existsSync(path.join(projectDir, "libs/godottsx/.gdignore")), "缺少 libs/godottsx/.gdignore");
  assert.ok(fs.existsSync(path.join(projectDir, "bundle/.gdignore")), "缺少 bundle/.gdignore");

  // 类型声明与工程配置文件（全部必须存在且非空）
  for (const rel of [
    "libs/godottsx/types/godot.d.ts",
    "libs/godottsx/types/index.d.ts",
    "libs/godottsx/types/project.env.d.ts",
    "libs/godottsx/package.json",
    "tsconfig.json",
    "package.json",
    "godottsx.trim.json",
    ".vscode/launch.json",
    "scripts/HelloGodotTSX.ts",
    "bundle/godottsx.bundle.json",
    "bundle/entry.js",
    "bundle/scripts/HelloGodotTSX.js",
    "bundle/godottsx/index.js",
    "bundle/godottsx/godot.js",
  ]) {
    const abs = path.join(projectDir, rel);
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 0, `缺少或为空的初始化/编译产物：${rel}`);
  }
  const bundleManifest = JSON.parse(fs.readFileSync(path.join(projectDir, "bundle/godottsx.bundle.json"), "utf8"));
  assert.equal(bundleManifest.entry, "entry.js");
  assert.ok(
    Array.isArray(bundleManifest.scripts) && bundleManifest.scripts.some((s) => s.className === "HelloGodotTSX"),
    "bundle 清单必须包含 HelloGodotTSX",
  );
  assert.ok(
    Array.isArray(bundleManifest.modules) && bundleManifest.modules.includes("godottsx/index.js"),
    "bundle 清单必须包含 SDK 模块",
  );
  if (expectedSdkVersion) {
    assertGeneratedSdkPackageContract(projectDir, expectedSdkVersion, `init(${profile})`);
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
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r0 独立验收 "));
  const replacements = [
    [tmpRoot, "<STANDALONE_TEMP>"],
    [repoRoot, "<REPO_ROOT>"],
  ];

  const report = {
    ok: false,
    version: options.version,
    hostPlatform,
    nodeVersion: process.version,
    tempPathFeatures: {
      hasSpaces: tmpRoot.includes(" "),
      hasChinese: /[\u4e00-\u9fff]/.test(tmpRoot),
      outsideRepo: !normPath(tmpRoot).startsWith(normPath(repoRoot) + "/"),
    },
    archives: {},
    blankProbe: {},
    moduleResolutionIsolation: {},
    editorInstallFlow: {},
    cliInstallFlow: {},
    negativeControls: {},
    r2ConsistencyChecks: {},
    godotHeadless: { available: false, ran: false, profiles: {} },
  };

  try {
    assert.equal(report.tempPathFeatures.hasSpaces, true, "临时目录必须包含空格");
    assert.equal(report.tempPathFeatures.hasChinese, true, "临时目录必须包含中文");
    assert.equal(report.tempPathFeatures.outsideRepo, true, "临时目录必须位于源码树以外");

    // 1. 获取或生成真实发行包
    let addonZipPath;
    let toolchainTarPath;
    if (options.archiveDir) {
      addonZipPath = path.join(options.archiveDir, "godottsx-addon.zip");
      toolchainTarPath = path.join(options.archiveDir, "godottsx-toolchain.tar.gz");
      assert.ok(fs.existsSync(addonZipPath), `缺少指定 addon 包：${addonZipPath}`);
      assert.ok(fs.existsSync(toolchainTarPath), `缺少指定 toolchain 包：${toolchainTarPath}`);
    } else {
      const distDir = path.join(tmpRoot, "dist 发行产物");
      const pkg = packageGodotAddon(["--out", distDir, "--version", options.version]);
      assert.equal(pkg.ok, true);
      addonZipPath = pkg.addonZipPath;
      toolchainTarPath = pkg.toolchainTarPath;
    }

    const addonEntries = readZipEntries(addonZipPath);
    const addonNames = addonEntries.map((e) => e.name);
    const addonBytes = fs.statSync(addonZipPath).size;
    const addonSha = sha256File(addonZipPath);

    const toolchainNames = listTarGzEntries(toolchainTarPath);
    const toolchainBytes = fs.statSync(toolchainTarPath).size;
    const toolchainSha = sha256File(toolchainTarPath);

    // 归档纯净度断言
    assert.ok(addonBytes > 5000 && addonBytes < 512 * 1024, `addon zip 必须轻量（当前 ${addonBytes} B）`);
    for (const reqEntry of [
      "addons/godottsx_editor/plugin.cfg",
      "addons/godottsx_editor/plugin.gd",
      "addons/godottsx_editor/godottsx_installer_panel.gd",
      "addons/godottsx_editor/installer_manifest.json",
      "addons/godottsx_editor/templates/godottsx_runtime.gdextension.template",
      "addons/godottsx_editor/LICENSE",
      "addons/godottsx_editor/README.md",
    ]) {
      assert.ok(addonNames.includes(reqEntry), `godottsx-addon.zip 缺少必需条目：${reqEntry}`);
    }
    assert.ok(!addonNames.includes("addons/godottsx_runtime/godottsx_runtime.gdextension"), "addon zip 不得提前激活 .gdextension");
    assert.ok(!addonNames.some((n) => n.endsWith("godottsx_cli_hint.json") || n.endsWith(".uid")), "addon zip 不得包含本机 hint 或 .uid");
    assert.ok(!addonNames.some((n) => /\.(dll|so|dylib|wasm|key|pem)$/i.test(n)), "addon zip 不得包含运行库或密钥");
    assert.ok(!addonNames.some((n) => /web_nothreads_release|export_templates\//i.test(n)), "addon zip 不得携带重复 Web 静态模板");
    for (const entry of addonEntries) {
      const text = entry.data.toString("utf8");
      assert.ok(!/[A-Za-z]:\\/.test(text), `addon zip 条目 ${entry.name} 不得包含 Windows 开发机路径`);
    }

    assert.ok(toolchainNames.includes("libs/godottsx/.gdignore"), "toolchain 必须包含 .gdignore");
    assert.ok(toolchainNames.includes("libs/godottsx/LICENSE"), "toolchain 必须包含项目 LICENSE");
    assert.ok(toolchainNames.includes("libs/godottsx/templates/godottsx_runtime.gdextension.template"), "toolchain 必须包含 .gdextension 模板");
    assert.ok(toolchainNames.includes("libs/godottsx/prebuilt/toolchain-manifest.json"), "toolchain 必须包含清单");
    assert.ok(toolchainNames.includes("libs/godottsx/prebuilt/types/godot.d.ts"), "toolchain 必须包含预编译 types/godot.d.ts");
    assert.ok(toolchainNames.includes("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs"), "toolchain 必须包含 CLI");
    assert.ok(toolchainNames.includes("libs/godottsx/tools/godottsx-cli/web-export-preset.cjs"), "toolchain 必须包含独立 Web 预设与模板校验模块");
    assert.ok(toolchainNames.includes("libs/godottsx/tools/godottsx-project-types/generate-project-env-dts.cjs"), "toolchain 必须包含 project-types 生成器");
    assert.ok(toolchainNames.includes("libs/godottsx/node_modules/typescript/lib/typescript.js"), "toolchain 必须包含最小 TypeScript 编译器");
    assert.ok(toolchainNames.includes("libs/godottsx/node_modules/typescript/LICENSE.txt"), "toolchain 必须包含 TypeScript LICENSE");
    for (const profile of ["compact", "speed"]) {
      for (const mod of [...SDK_MODULES, "godottsx/godot.js"]) {
        assert.ok(
          toolchainNames.includes(`libs/godottsx/prebuilt/sdk/${profile}/${mod}`),
          `toolchain 缺少预编译 ${profile} SDK 模块：${mod}`,
        );
      }
    }
    assert.ok(!toolchainNames.includes("addons/godottsx_runtime/godottsx_runtime.gdextension"), "toolchain 不得提前激活 .gdextension");
    assert.ok(!toolchainNames.some((n) => /(^|\/)(tests|godot-js-bridge-demo|\.git)(\/|$)/.test(n)), "toolchain 不得包含 tests/demo/.git");
    assert.ok(!toolchainNames.some((n) => /miniprogram-automator|lib\/tsc\.js|lib\/tsserver|lib\/locales\//.test(n)), "toolchain 不得塞入完整/无关 node_modules");
    assert.ok(
      !toolchainNames.some(
        (n) =>
          /\.(dll|so|dylib|key|pem)$/i.test(n) ||
          (/\.wasm$/i.test(n) && n !== HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY) ||
          (/\.wasm\.(?:br|gz)$/i.test(n) && n !== HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY) ||
          n.endsWith("godottsx_cli_hint.json"),
      ),
      "toolchain 除受控热更新编译器与压缩 VM 两个精确路径外，不得包含原生运行库、其他 WASM、密钥或本机 hint",
    );
    assert.ok(!toolchainNames.some((n) => /web_nothreads_release|export_templates\//i.test(n)), "toolchain 不得携带重复 Web 静态模板");
    assert.ok(!toolchainNames.some((n) => /build-web-minigame-engine-template|build-hotupdate-wasm-vm|package-web-runtime/i.test(n)), "toolchain 不得混入引擎/归档构建链脚本");
    report.archives = {
      addonZip: { name: "godottsx-addon.zip", bytes: addonBytes, sha256: addonSha, entryCount: addonNames.length, entries: addonNames },
      toolchainTar: { name: "godottsx-toolchain.tar.gz", bytes: toolchainBytes, sha256: toolchainSha, entryCount: toolchainNames.length },
    };

    const isolatedCacheRoot = path.join(tmpRoot, "独立缓存 cache");
    const isolatedHomeDir = path.join(tmpRoot, "独立用户 home");
    fs.mkdirSync(isolatedCacheRoot, { recursive: true });
    fs.mkdirSync(isolatedHomeDir, { recursive: true });
    const cleanEnv = buildIsolatedEnv(isolatedCacheRoot, isolatedHomeDir);

    // 2. 空项目解压后 --help、doctor 与模块解析隔离验证
    const blankProj = path.join(tmpRoot, "01 空白验证项目 blank");
    createBlankGodotProject(blankProj, "StandaloneBlankCheck");
    extractZipToDir(addonZipPath, blankProj);
    extractTarGzToDir(toolchainTarPath, blankProj);

    assert.equal(
      fs.existsSync(path.join(blankProj, "addons/godottsx_runtime/godottsx_runtime.gdextension")),
      false,
      "空白项目刚解压完不得提前存在激活态 .gdextension",
    );
    const toolchainManifestText = fs.readFileSync(
      path.join(blankProj, "libs/godottsx/prebuilt/toolchain-manifest.json"),
      "utf8",
    );
    assert.ok(!/[A-Za-z]:\\/.test(toolchainManifestText), "toolchain-manifest.json 不得包含开发机绝对路径");
    const toolchainManifest = JSON.parse(toolchainManifestText);
    assert.equal(toolchainManifest.schema, "godottsx-standalone-toolchain-v1");
    assert.notEqual(
      toolchainManifest.profiles.compact.modules.find((m) => m.module === "godottsx/generated/godot.typed.generated.js").sha256,
      toolchainManifest.profiles.speed.modules.find((m) => m.module === "godottsx/generated/godot.typed.generated.js").sha256,
      "预编译 compact 与 speed SDK 必须有真实差异",
    );

    // 核验插件安装清单与工具链清单版本及仓库标识配对（以发行包真实清单为准，不以 --version 缓存键充当真值）
    const addonManifestPath = path.join(blankProj, "addons", "godottsx_editor", "installer_manifest.json");
    assert.ok(fs.existsSync(addonManifestPath), "解压后的插件缺少 installer_manifest.json");
    const addonManifest = JSON.parse(fs.readFileSync(addonManifestPath, "utf8"));
    assert.equal(addonManifest.schema, "godottsx-installer-manifest-v1");
    const addonManifestVersion = String(addonManifest.version || "").trim();
    const toolchainManifestVersion = String(toolchainManifest.version || "").trim();
    assert.ok(addonManifestVersion, "插件 installer_manifest.json 缺少非空 version 字段");
    assert.ok(toolchainManifestVersion, "工具链 toolchain-manifest.json 缺少非空 version 字段");
    assert.equal(
      addonManifestVersion,
      toolchainManifestVersion,
      `插件安装清单与工具链清单版本不配对：addon installer_manifest.json version=${JSON.stringify(addonManifestVersion)}，toolchain toolchain-manifest.json version=${JSON.stringify(toolchainManifestVersion)}（请同次成对重新打包 godottsx-addon.zip 与 godottsx-toolchain.tar.gz）`,
    );
    const addonManifestRepo = String(addonManifest.repo || "").trim();
    const toolchainManifestRepo = String(toolchainManifest.repo || "").trim();
    assert.ok(addonManifestRepo, "插件 installer_manifest.json 缺少非空 repo 字段");
    assert.ok(toolchainManifestRepo, "工具链 toolchain-manifest.json 缺少非空 repo 字段");
    assert.equal(
      addonManifestRepo,
      toolchainManifestRepo,
      `插件安装清单与工具链清单仓库标识（repo）不配对：addon=${JSON.stringify(addonManifestRepo)}，toolchain=${JSON.stringify(toolchainManifestRepo)}`,
    );
    if (addonManifest.baseVersion && toolchainManifest.baseVersion) {
      assert.equal(
        addonManifest.baseVersion,
        toolchainManifest.baseVersion,
        `插件与工具链基础版本 baseVersion 不配对：addon=${addonManifest.baseVersion}，toolchain=${toolchainManifest.baseVersion}`,
      );
    }
    const pluginCfgText = fs.readFileSync(path.join(blankProj, "addons", "godottsx_editor", "plugin.cfg"), "utf8");
    const pluginCfgBaseMatch = pluginCfgText.match(/^\s*version\s*=\s*"([^"]+)"/m);
    const pluginCfgBaseVersion = pluginCfgBaseMatch ? pluginCfgBaseMatch[1].trim() : "0.1.0";
    const expectedSdkVersion = deriveExpectedStandaloneSdkVersion(toolchainManifest, pluginCfgBaseVersion);
    report.releaseVersionPairing = {
      paired: true,
      addonVersion: addonManifestVersion,
      toolchainVersion: toolchainManifestVersion,
      addonRepo: addonManifestRepo,
      toolchainRepo: toolchainManifestRepo,
      addonBaseVersion: addonManifest.baseVersion || null,
      toolchainBaseVersion: toolchainManifest.baseVersion || null,
      pluginCfgBaseVersion,
      expectedSdkVersion,
      cacheVersionFlag: options.version,
    };

    // 发行包配对关系先于受控热更新 WASM 字节校验。跨版本或跨仓库负控应先报告清单矛盾，
    // 通过配对后再验证热更新编译器和压缩 VM 与当前受控源件逐字节一致。
    const toolchainHotUpdatePolicy = verifyToolchainHotUpdateWasmPolicy(toolchainTarPath, {
      requireHotUpdateAssets: true,
      repoRoot,
    });
    assert.equal(toolchainHotUpdatePolicy.mode, "hotupdate-verified");

    const helpRun = runUnpackedCli(blankProj, ["--help"], cleanEnv, true);
    assert.ok(helpRun.stdout.includes("Commands:") && helpRun.stdout.includes("install-runtime") && helpRun.stdout.includes("bundle"));
    assert.equal(helpRun.stderr.trim(), "", "--help 不得输出 stderr 报错");

    const blankDoctorRun = runUnpackedCli(blankProj, ["doctor", "--project", blankProj], cleanEnv, true);
    const blankDoctor = parseJsonStdout(blankDoctorRun, "blank doctor");
    assert.equal(blankDoctor.ok, true);
    assert.equal(blankDoctor.ready, false, "空白项目缺少宿主运行库与初始化，ready 必须为 false");
    assert.equal(blankDoctor.toolchainMode, "standalone");
    assert.equal(normPath(blankDoctor.cliEntryPath), normPath(blankDoctorRun.cliPath));
    assert.equal(blankDoctor.projectChecks.hostRuntimeBinary, false);
    assert.equal(blankDoctor.projectChecks.gdextension, false);
    assert.equal(blankDoctor.projectChecks.tsconfig, false);
    assert.equal(blankDoctor.projectChecks.sdkTypes, false);
    assert.equal(blankDoctor.projectChecks.sdkRuntime, false);
    assert.ok(blankDoctor.issues.length >= 4, `空白项目 doctor 应指出缺失项：${JSON.stringify(blankDoctor.issues)}`);

    const loadedModules = verifyModuleResolutionIsolated(blankProj, cleanEnv);
    report.blankProbe = {
      helpExitCode: helpRun.exitCode,
      doctorExitCode: blankDoctorRun.exitCode,
      doctorReady: blankDoctor.ready,
      doctorToolchainMode: blankDoctor.toolchainMode,
      doctorIssues: blankDoctor.issues,
    };
    report.moduleResolutionIsolation = {
      loadedCount: loadedModules.length,
      allUnderUnpackedLibsGodottsx: true,
      sampleLoaded: loadedModules.slice(0, 12),
    };

    // 准备宿主运行库镜像（真实宿主二进制或 CI 传入的真实归档）
    const mirrorInfo = prepareHostRuntimeMirror(tmpRoot, hostPlatform, options.runtimeMirrorDir);
    report.runtimeMirror = {
      sourceKind: mirrorInfo.sourceKind,
      archiveName: mirrorInfo.archiveName,
      archiveSha256: mirrorInfo.archiveSha256,
      runtimeSources: mirrorInfo.runtimeSources,
    };

    const godotBin = options.skipGodot ? "" : findGodotBin();
    report.godotHeadless.available = Boolean(godotBin);

    // 3. 入口一：编辑器独立首装（compact 与 speed 双档位）
    for (const profile of ["compact", "speed"]) {
      const edProj = path.join(tmpRoot, `02 编辑器首装 ${profile}`);
      createBlankGodotProject(edProj, `EditorStandalone_${profile}`);
      extractZipToDir(addonZipPath, edProj);
      extractTarGzToDir(toolchainTarPath, edProj);
      installRuntimeInEditorLayout(mirrorInfo.archivePath, edProj);

      const initRun = runUnpackedCli(
        edProj,
        ["init", "--from-editor", "--with-starter", "--profile", profile, "--project", edProj],
        cleanEnv,
        true,
      );
      const initJson = parseJsonStdout(initRun, `editor init (${profile})`);
      assert.equal(initJson.ok, true);
      assert.equal(initJson.toolchainMode, "standalone");
      assert.equal(normPath(initJson.cliEntryPath), normPath(initRun.cliPath));
      assert.equal(initJson.bindingProfile, profile);
      assert.equal(initJson.starterScript, "scripts/HelloGodotTSX.ts");

      const bundleRun = runUnpackedCli(edProj, ["bundle", "--project", edProj], cleanEnv, true);
      const bundleJson = parseJsonStdout(bundleRun, `editor bundle (${profile})`);
      assert.equal(bundleJson.ok, true);
      assert.equal(bundleJson.toolchainMode, "standalone");
      assert.equal(normPath(bundleJson.cliEntryPath), normPath(bundleRun.cliPath));
      assert.equal(bundleJson.bindingProfile, profile);
      assert.deepEqual(bundleJson.scripts, ["HelloGodotTSX"]);

      const doctorRun = runUnpackedCli(edProj, ["doctor", "--project", edProj], cleanEnv, true);
      const doctorJson = parseJsonStdout(doctorRun, `editor doctor (${profile})`);
      assert.equal(doctorJson.ok, true);
      assert.equal(doctorJson.ready, true, `编辑器首装 ${profile} 后 doctor 必须 ready=true，issues=${JSON.stringify(doctorJson.issues)}`);
      assert.equal(doctorJson.bindingProfile, profile);
      for (const [k, v] of Object.entries(doctorJson.projectChecks)) {
        assert.equal(v, true, `editor ${profile} projectChecks.${k} 必须为 true`);
      }

      const expectedHostSha = mirrorInfo.expectedHostShaByProfile ? mirrorInfo.expectedHostShaByProfile[profile] : "";
      assertInitializedProjectArtifacts(edProj, profile, hostPlatform, expectedHostSha, expectedSdkVersion);

      // 额外验证 --release 生产单文件打包同样在独立工具链中可用，且不篡改已生成的 SDK 版本与入口
      const relBundleRun = runUnpackedCli(edProj, ["bundle", "--release", "--project", edProj], cleanEnv, true);
      const relBundleJson = parseJsonStdout(relBundleRun, `editor release bundle (${profile})`);
      assert.equal(relBundleJson.ok, true);
      assert.equal(relBundleJson.mode, "release-single-bundle");
      assert.equal(relBundleJson.sdkSlim?.reason, "standalone-prebuilt-sdk");
      assertGeneratedSdkPackageContract(edProj, expectedSdkVersion, `editor release bundle (${profile})`);
      // 恢复 dev bundle 供 Godot 调试加载
      runUnpackedCli(edProj, ["bundle", "--sourcemap", "--project", edProj], cleanEnv, true);

      let godotRes = null;
      if (godotBin) {
        godotRes = runGodotHeadlessStandaloneCheck(godotBin, edProj, initRun.cliPath, cleanEnv);
        report.godotHeadless.ran = true;
        report.godotHeadless.profiles[profile] = godotRes;
      }

      report.editorInstallFlow[profile] = {
        initExitCode: initRun.exitCode,
        bundleExitCode: bundleRun.exitCode,
        releaseBundleExitCode: relBundleRun.exitCode,
        doctorExitCode: doctorRun.exitCode,
        doctorReady: doctorJson.ready,
        sdkSource: "prebuilt/sdk/" + profile,
        hostBinarySha256: sha256File(path.join(edProj, PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform])),
        godotHeadlessPassed: Boolean(godotRes && godotRes.ok),
      };
    }

    // 4. 入口二：CLI 首装（隔离本地镜像 -> 断网离线缓存复用 -> 重复初始化无破坏）
    const cliCacheDir = path.join(tmpRoot, "CLI 隔离缓存 cache");
    const cliEnv = buildIsolatedEnv(cliCacheDir, isolatedHomeDir);
    const mirrorServer = await startMirrorServer(mirrorInfo.mirrorDir);

    const cliProjSpeed = path.join(tmpRoot, "03 CLI 首装 speed");
    createBlankGodotProject(cliProjSpeed, "CliStandaloneSpeed");
    extractZipToDir(addonZipPath, cliProjSpeed);
    extractTarGzToDir(toolchainTarPath, cliProjSpeed);

    let speedInstallJson;
    try {
      const speedInstallRun = await runUnpackedCliAsync(
        cliProjSpeed,
        [
          "install-runtime",
          "--platforms",
          "host",
          "--profile",
          "speed",
          "--with-starter",
          "--version",
          options.version,
          "--base-url",
          mirrorServer.baseUrl,
          "--cache-dir",
          cliCacheDir,
          "--project",
          cliProjSpeed,
        ],
        cliEnv,
        true,
      );
      speedInstallJson = parseJsonStdout(speedInstallRun, "cli install-runtime speed");
      assert.equal(speedInstallJson.ok, true);
      assert.equal(speedInstallJson.toolchainMode, "standalone");
      assert.equal(normPath(speedInstallJson.cliEntryPath), normPath(speedInstallRun.cliPath));
      assert.deepEqual(speedInstallJson.binaries.downloaded, [hostPlatform]);
      assert.deepEqual(speedInstallJson.binaries.installedFromLocalRepo, []);
      assert.deepEqual(speedInstallJson.binaries.installedFromCache, []);
      assert.equal(speedInstallJson.needsEditorRestart, true);
      assert.equal(speedInstallJson.doctor.ready, true);
      assert.equal(speedInstallJson.bundle.ok, true);
      assertInitializedProjectArtifacts(
        cliProjSpeed,
        "speed",
        hostPlatform,
        mirrorInfo.expectedHostShaByProfile ? mirrorInfo.expectedHostShaByProfile.speed : "",
        expectedSdkVersion,
      );
    } finally {
      await mirrorServer.close();
    }

    // 镜像服务器已彻底关闭：在第二空白工程验证断网缓存复用 + compact 档位激活
    const cliProjCompact = path.join(tmpRoot, "04 CLI 离线复用 compact");
    createBlankGodotProject(cliProjCompact, "CliStandaloneCompact");
    extractZipToDir(addonZipPath, cliProjCompact);
    extractTarGzToDir(toolchainTarPath, cliProjCompact);

    const compactOfflineRun = runUnpackedCli(
      cliProjCompact,
      [
        "install-runtime",
        "--platforms",
        "host",
        "--profile",
        "compact",
        "--with-starter",
        "--version",
        options.version,
        "--base-url",
        mirrorServer.baseUrl,
        "--cache-dir",
        cliCacheDir,
        "--project",
        cliProjCompact,
      ],
      cliEnv,
      true,
    );
    const compactOfflineJson = parseJsonStdout(compactOfflineRun, "cli install-runtime compact offline");
    assert.equal(compactOfflineJson.ok, true);
    assert.equal(compactOfflineJson.toolchainMode, "standalone");
    assert.deepEqual(compactOfflineJson.binaries.installedFromCache, [hostPlatform], "断网状态下必须命中缓存");
    assert.deepEqual(compactOfflineJson.binaries.downloaded, []);
    assert.deepEqual(compactOfflineJson.binaries.installedFromLocalRepo, []);
    assert.equal(compactOfflineJson.doctor.ready, true);
    assert.equal(compactOfflineJson.bundle.ok, true);
    assertInitializedProjectArtifacts(
      cliProjCompact,
      "compact",
      hostPlatform,
      mirrorInfo.expectedHostShaByProfile ? mirrorInfo.expectedHostShaByProfile.compact : "",
      expectedSdkVersion,
    );

    // 重复初始化保护校验（不破坏用户脚本、无关插件、自定义 tsconfig / launch.json / trim.json / package.json）
    const helloPath = path.join(cliProjSpeed, "scripts/HelloGodotTSX.ts");
    const customHello = fs.readFileSync(helloPath, "utf8") + "\n// USER_CUSTOM_MARKER_KEEP\n";
    fs.writeFileSync(helloPath, customHello, "utf8");
    const customUserScriptPath = path.join(cliProjSpeed, "scripts/UserCustomBehaviour.ts");
    fs.writeFileSync(
      customUserScriptPath,
      [
        'import { GodotBehaviour, Node, gdclass } from "godottsx/godot";',
        '@gdclass({ name: "UserCustomBehaviour", base: "Node" })',
        "export class UserCustomBehaviour extends GodotBehaviour<Node> {",
        "  _ready(): void {}",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    const pgPath = path.join(cliProjSpeed, "project.godot");
    fs.writeFileSync(
      pgPath,
      fs.readFileSync(pgPath, "utf8").replace(
        '"res://addons/other_plugin/plugin.cfg"',
        '"res://addons/other_plugin/plugin.cfg", "res://addons/second_thirdparty/plugin.cfg"',
      ),
      "utf8",
    );
    const tsCfgPath = path.join(cliProjSpeed, "tsconfig.json");
    const tsCfgObj = JSON.parse(fs.readFileSync(tsCfgPath, "utf8"));
    tsCfgObj.compilerOptions.noUnusedLocals = true;
    fs.writeFileSync(tsCfgPath, JSON.stringify(tsCfgObj, null, 2) + "\n", "utf8");

    const launchPath = path.join(cliProjSpeed, ".vscode/launch.json");
    const launchObj = JSON.parse(fs.readFileSync(launchPath, "utf8"));
    launchObj.configurations.push({ name: "User Custom Launch", type: "node", request: "launch" });
    fs.writeFileSync(launchPath, JSON.stringify(launchObj, null, 2) + "\n", "utf8");

    const trimPath = path.join(cliProjSpeed, "godottsx.trim.json");
    const trimObj = JSON.parse(fs.readFileSync(trimPath, "utf8"));
    trimObj.customUserNote = "preserve-me";
    fs.writeFileSync(trimPath, JSON.stringify(trimObj, null, 2) + "\n", "utf8");

    const pkgPath = path.join(cliProjSpeed, "package.json");
    const pkgObj = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    pkgObj.scripts = { customKeep: "echo keep" };
    fs.writeFileSync(pkgPath, JSON.stringify(pkgObj, null, 2) + "\n", "utf8");

    const reinitRun = runUnpackedCli(
      cliProjSpeed,
      ["init", "--with-starter", "--profile", "speed", "--project", cliProjSpeed],
      cliEnv,
      true,
    );
    const reinitJson = parseJsonStdout(reinitRun, "repeat init");
    assert.equal(reinitJson.ok, true);
    assert.equal(reinitJson.starterScript, "", "已有用户脚本时重复 init 不得覆盖或重建示例脚本");
    assert.equal(fs.readFileSync(helloPath, "utf8"), customHello, "重复 init 不得破坏已有脚本内容");
    assert.ok(fs.existsSync(customUserScriptPath), "重复 init 不得删除新增用户脚本");
    const pgAfter = fs.readFileSync(pgPath, "utf8");
    assert.ok(pgAfter.includes('"res://addons/other_plugin/plugin.cfg"'));
    assert.ok(pgAfter.includes('"res://addons/second_thirdparty/plugin.cfg"'));
    assert.ok(pgAfter.includes('"res://addons/godottsx_editor/plugin.cfg"'));
    assert.equal(JSON.parse(fs.readFileSync(tsCfgPath, "utf8")).compilerOptions.noUnusedLocals, true);
    assert.ok(
      JSON.parse(fs.readFileSync(launchPath, "utf8")).configurations.some((c) => c.name === "User Custom Launch"),
    );
    assert.equal(JSON.parse(fs.readFileSync(trimPath, "utf8")).customUserNote, "preserve-me");
    assert.equal(JSON.parse(fs.readFileSync(pkgPath, "utf8")).scripts.customKeep, "echo keep");
    assertGeneratedSdkPackageContract(cliProjSpeed, expectedSdkVersion, "repeat init (speed)");

    const rebundleRun = runUnpackedCli(cliProjSpeed, ["bundle", "--project", cliProjSpeed], cliEnv, true);
    const rebundleJson = parseJsonStdout(rebundleRun, "repeat bundle");
    assert.equal(rebundleJson.ok, true);
    assert.deepEqual(rebundleJson.scripts, ["HelloGodotTSX", "UserCustomBehaviour"]);
    assertGeneratedSdkPackageContract(cliProjSpeed, expectedSdkVersion, "repeat bundle (speed)");

    report.cliInstallFlow = {
      speedOnlineDownload: {
        downloaded: speedInstallJson.binaries.downloaded,
        ready: speedInstallJson.doctor.ready,
        hostBinarySha256: sha256File(path.join(cliProjSpeed, PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform])),
      },
      compactOfflineCacheReuse: {
        installedFromCache: compactOfflineJson.binaries.installedFromCache,
        downloaded: compactOfflineJson.binaries.downloaded,
        ready: compactOfflineJson.doctor.ready,
        hostBinarySha256: sha256File(path.join(cliProjCompact, PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform])),
      },
      nonDestructiveRepeatInit: {
        ok: true,
        preservedScriptsAndConfigs: true,
        rebuiltScripts: rebundleJson.scripts,
      },
    };

    // 5. 必败负向控制（均仅在独立临时副本操作，禁止退回仓库或误报成功）
    // Neg 1: 删除独立工具链内置 TypeScript 依赖 -> bundle 必须明确报错
    const negNoTsProj = path.join(tmpRoot, "05 负控 缺typescript");
    createBlankGodotProject(negNoTsProj, "NegMissingTs");
    extractZipToDir(addonZipPath, negNoTsProj);
    extractTarGzToDir(toolchainTarPath, negNoTsProj);
    installRuntimeInEditorLayout(mirrorInfo.archivePath, negNoTsProj);
    runUnpackedCli(negNoTsProj, ["init", "--from-editor", "--with-starter", "--profile", "speed", "--project", negNoTsProj], cleanEnv, true);
    fs.rmSync(path.join(negNoTsProj, "libs/godottsx/node_modules/typescript"), { recursive: true, force: true });
    const negNoTsRun = runUnpackedCli(negNoTsProj, ["bundle", "--project", negNoTsProj], cleanEnv, false);
    assert.notEqual(negNoTsRun.exitCode, 0, "负控1：移除 typescript 后 bundle 必须失败");
    assert.match(negNoTsRun.stderr + negNoTsRun.stdout, /MODULE_NOT_FOUND|typescript/i, "负控1 必须明确报缺 typescript");

    // Neg 2: 删除预编译 SDK -> init 必须明确报错且不得退回仓库
    const negNoSdkProj = path.join(tmpRoot, "06 负控 缺SDK");
    createBlankGodotProject(negNoSdkProj, "NegMissingSdk");
    extractZipToDir(addonZipPath, negNoSdkProj);
    extractTarGzToDir(toolchainTarPath, negNoSdkProj);
    installRuntimeInEditorLayout(mirrorInfo.archivePath, negNoSdkProj);
    fs.rmSync(path.join(negNoSdkProj, "libs/godottsx/prebuilt/sdk/speed"), { recursive: true, force: true });
    const negNoSdkRun = runUnpackedCli(
      negNoSdkProj,
      ["init", "--from-editor", "--profile", "speed", "--project", negNoSdkProj],
      cleanEnv,
      false,
    );
    assert.notEqual(negNoSdkRun.exitCode, 0, "负控2：移除预编译 speed SDK 后 init 必须失败");
    assert.match(negNoSdkRun.stderr + negNoSdkRun.stdout, /prebuilt|SDK/i, "负控2 必须明确报缺预编译 SDK");

    // Neg 3: 缺宿主运行库执行 init 后，doctor 不得就绪，也不得提前激活 .gdextension
    const negNoHostProj = path.join(tmpRoot, "07 负控 缺宿主运行库");
    createBlankGodotProject(negNoHostProj, "NegMissingHost");
    extractZipToDir(addonZipPath, negNoHostProj);
    extractTarGzToDir(toolchainTarPath, negNoHostProj);
    runUnpackedCli(negNoHostProj, ["init", "--from-editor", "--with-starter", "--profile", "speed", "--project", negNoHostProj], cleanEnv, true);
    const negNoHostDoctorRun = runUnpackedCli(negNoHostProj, ["doctor", "--project", negNoHostProj], cleanEnv, true);
    const negNoHostDoctor = parseJsonStdout(negNoHostDoctorRun, "neg missing host doctor");
    assert.equal(negNoHostDoctor.ready, false, "负控3：缺宿主运行库时 doctor.ready 必须为 false");
    assert.equal(negNoHostDoctor.projectChecks.hostRuntimeBinary, false);
    assert.equal(negNoHostDoctor.projectChecks.gdextension, false, "负控3：缺宿主运行库时不得激活 .gdextension");

    // Neg 4: 损坏缓存（SHA-256 篡改 + 截断压缩包）均不得报成功
    const corruptCacheDir = path.join(tmpRoot, "08 负控 损坏缓存");
    const verSafe = options.version.replace(/[^a-zA-Z0-9._-]/g, "_") || "latest";
    const srcVerCache = path.join(cliCacheDir, verSafe);
    const dstVerCache = path.join(corruptCacheDir, verSafe);
    fs.mkdirSync(dstVerCache, { recursive: true });
    for (const f of fs.readdirSync(srcVerCache)) {
      fs.copyFileSync(path.join(srcVerCache, f), path.join(dstVerCache, f));
    }
    const cachedTar = path.join(dstVerCache, mirrorInfo.archiveName);
    const origBytes = fs.readFileSync(cachedTar);
    const tamperedBytes = Buffer.from(origBytes);
    tamperedBytes[Math.min(128, tamperedBytes.length - 1)] ^= 0xff;
    fs.writeFileSync(cachedTar, tamperedBytes);

    const negCorruptProj = path.join(tmpRoot, "08 负控 损坏缓存项目");
    createBlankGodotProject(negCorruptProj, "NegCorruptCache");
    extractZipToDir(addonZipPath, negCorruptProj);
    extractTarGzToDir(toolchainTarPath, negCorruptProj);
    const negCorruptEnv = buildIsolatedEnv(corruptCacheDir, isolatedHomeDir);
    const negCorruptRun = runUnpackedCli(
      negCorruptProj,
      [
        "install-runtime",
        "--platforms",
        "host",
        "--version",
        options.version,
        "--base-url",
        mirrorServer.baseUrl,
        "--cache-dir",
        corruptCacheDir,
        "--project",
        negCorruptProj,
      ],
      negCorruptEnv,
      false,
    );
    assert.notEqual(negCorruptRun.exitCode, 0, "负控4a：被篡改的缓存归档必须校验失败");
    assert.match(negCorruptRun.stderr + negCorruptRun.stdout, /SHA-256|损坏|校验失败/i, "负控4a 必须明确报缓存校验失败");

    // 负控4b：删除 .sha256 sidecar 与 SHA256SUMS.txt 后塞入截断坏 tar，同样必须失败
    for (const f of [`${mirrorInfo.archiveName}.sha256`, "SHA256SUMS.txt"]) {
      fs.rmSync(path.join(dstVerCache, f), { force: true });
    }
    fs.writeFileSync(cachedTar, Buffer.from("NOT_A_VALID_GZIP_ARCHIVE", "utf8"));
    const negTruncRun = runUnpackedCli(
      negCorruptProj,
      [
        "install-runtime",
        "--platforms",
        "host",
        "--version",
        options.version,
        "--base-url",
        mirrorServer.baseUrl,
        "--cache-dir",
        corruptCacheDir,
        "--project",
        negCorruptProj,
      ],
      negCorruptEnv,
      false,
    );
    assert.notEqual(negTruncRun.exitCode, 0, "负控4b：损坏/截断 tar.gz 缓存必须失败");

    report.negativeControls = {
      missingTypescript: { exitCode: negNoTsRun.exitCode, failedAsExpected: true, excerpt: (negNoTsRun.stderr || negNoTsRun.stdout).split(/\r?\n/).slice(0, 6).join("\n") },
      missingPrebuiltSdk: { exitCode: negNoSdkRun.exitCode, failedAsExpected: true, excerpt: (negNoSdkRun.stderr || negNoSdkRun.stdout).split(/\r?\n/).slice(0, 6).join("\n") },
      missingHostRuntime: { doctorReady: negNoHostDoctor.ready, hostRuntimeBinary: negNoHostDoctor.projectChecks.hostRuntimeBinary, gdextension: negNoHostDoctor.projectChecks.gdextension },
      corruptedCacheShaMismatch: { exitCode: negCorruptRun.exitCode, failedAsExpected: true, excerpt: (negCorruptRun.stderr || negCorruptRun.stdout).split(/\r?\n/).slice(0, 4).join("\n") },
      corruptedCacheInvalidTar: { exitCode: negTruncRun.exitCode, failedAsExpected: true, excerpt: (negTruncRun.stderr || negTruncRun.stdout).split(/\r?\n/).slice(0, 4).join("\n") },
    };

    // 6. R2 专项一致性回归：空宿主/半损坏恢复、同档零覆盖复用、Windows 同项目双向切档、缺变体保护、Web 不切宿主、打包面板按需激活与导入日志检查
    const r2Checks = {
      sameProfileReuseNoOverwrite: null,
      emptyHostDamageAndRecovery: null,
      windowsDualProfileSwitch: { tested: false },
      webDoesNotSwitchHost: { tested: false },
      panelWebOnlyThenHost: { tested: false },
    };
    const deadLoopback = "http://127.0.0.1:1";
    const hostSentinelRel = PROJECT_PLATFORM_SENTINEL_FILES[hostPlatform];
    const hostDebugRel = hostSentinelRel.replace(/[/\\]release[/\\]/, "/debug/");

    // 6a. 同档复用不无条件重写已加载库，也不虚报重启
    {
      const relPath = path.join(cliProjSpeed, hostSentinelRel);
      const dbgPath = path.join(cliProjSpeed, hostDebugRel);
      const relStatBefore = fs.statSync(relPath);
      const dbgStatBefore = fs.statSync(dbgPath);
      const repeatSameRun = runUnpackedCli(
        cliProjSpeed,
        [
          "install-runtime",
          "--platforms",
          "host",
          "--profile",
          "speed",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          cliCacheDir,
          "--project",
          cliProjSpeed,
        ],
        cliEnv,
        true,
      );
      const repeatSameJson = parseJsonStdout(repeatSameRun, "r2 repeat same profile");
      assert.equal(repeatSameJson.ok, true);
      assert.equal(repeatSameJson.binaries.skipped, true, "同档位重复执行必须跳过下载与重写");
      assert.equal(repeatSameJson.needsEditorRestart, false, "同档位未换库不得虚报需要重启");
      assert.equal(fs.statSync(relPath).mtimeMs, relStatBefore.mtimeMs, "同档复用不得重写 release 活动库");
      assert.equal(fs.statSync(dbgPath).mtimeMs, dbgStatBefore.mtimeMs, "同档复用不得重写 debug 活动库");
      r2Checks.sameProfileReuseNoOverwrite = {
        skipped: repeatSameJson.binaries.skipped,
        needsEditorRestart: repeatSameJson.needsEditorRestart,
        releaseMtimeUnchanged: true,
        debugMtimeUnchanged: true,
      };
    }

    // 6b. 只损 debug、只损 release、两者均置空 + 保留既有 .gdextension + 有效缓存离线恢复
    {
      const recoveryProj = path.join(tmpRoot, "09 R2 空宿主与半损恢复");
      createBlankGodotProject(recoveryProj, "R2EmptyHostRecovery");
      extractZipToDir(addonZipPath, recoveryProj);
      extractTarGzToDir(toolchainTarPath, recoveryProj);

      const initRecRun = runUnpackedCli(
        recoveryProj,
        [
          "install-runtime",
          "--platforms",
          "host",
          "--profile",
          "speed",
          "--with-starter",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          cliCacheDir,
          "--project",
          recoveryProj,
        ],
        cliEnv,
        true,
      );
      const initRecJson = parseJsonStdout(initRecRun, "r2 recovery init");
      assert.equal(initRecJson.doctor.ready, true);
      const relPath = path.join(recoveryProj, hostSentinelRel);
      const dbgPath = path.join(recoveryProj, hostDebugRel);
      const gdextPath = path.join(recoveryProj, "addons/godottsx_runtime/godottsx_runtime.gdextension");
      const expectedSha = sha256File(relPath);

      const damageAndRecover = (mode) => {
        if (mode === "debug-only" || mode === "both") fs.writeFileSync(dbgPath, Buffer.alloc(0));
        if (mode === "release-only" || mode === "both") fs.writeFileSync(relPath, Buffer.alloc(0));
        if (mode === "both" && hostPlatform === "windows") {
          // 同步删除项目内变体副本以强制走可校验缓存恢复
          fs.rmSync(path.join(recoveryProj, "addons/godottsx_runtime/bin/windows/release-v8-speed"), { recursive: true, force: true });
        }
        const damagedDoc = parseJsonStdout(
          runUnpackedCli(recoveryProj, ["doctor", "--project", recoveryProj], cliEnv, true),
          `r2 doctor damaged (${mode})`,
        );
        assert.equal(damagedDoc.projectChecks.hostRuntimeBinary, false, `${mode} 置空后 hostRuntimeBinary 必须为 false`);
        assert.equal(damagedDoc.ready, false, `${mode} 置空后 doctor.ready 必须为 false`);
        assert.equal(fs.existsSync(gdextPath), true, `${mode} 诊断不得删除用户既有 .gdextension`);

        const fixJson = parseJsonStdout(
          runUnpackedCli(
            recoveryProj,
            [
              "install-runtime",
              "--platforms",
              "host",
              "--profile",
              "speed",
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--project",
              recoveryProj,
            ],
            cliEnv,
            true,
          ),
          `r2 recover (${mode})`,
        );
        assert.equal(fixJson.ok, true);
        assert.equal(fixJson.binaries.skipped, false, `${mode} 修复不得被跳过`);
        assert.equal(fixJson.needsEditorRestart, true, `${mode} 实际修复宿主库必须提示重启`);
        assert.equal(fixJson.doctor.ready, true, `${mode} 恢复后必须就绪`);
        assert.equal(sha256File(relPath), expectedSha, `${mode} 恢复后 release 摘要必须还原`);
        assert.equal(sha256File(dbgPath), expectedSha, `${mode} 恢复后 debug 摘要必须还原`);
        return {
          damagedReady: damagedDoc.ready,
          damagedHost: damagedDoc.projectChecks.hostRuntimeBinary,
          recoveredReady: fixJson.doctor.ready,
          recoveredRestart: fixJson.needsEditorRestart,
          installedFromCache: fixJson.binaries.installedFromCache,
          activatedFromProject: fixJson.binaries.activatedFromProject,
        };
      };

      r2Checks.emptyHostDamageAndRecovery = {
        debugOnly: damageAndRecover("debug-only"),
        releaseOnly: damageAndRecover("release-only"),
        bothEmptyFromCache: damageAndRecover("both"),
      };
    }

    // 6c. Windows 双档位同项目离线双向切换 + 已知双档缺变体失败保护与缓存补齐
    if (hostPlatform === "windows" && mirrorInfo.expectedHostShaByProfile) {
      const compactSha = mirrorInfo.expectedHostShaByProfile.compact;
      const speedSha = mirrorInfo.expectedHostShaByProfile.speed;
      const switchProj = path.join(tmpRoot, "10 R2 同项目双向切档");
      createBlankGodotProject(switchProj, "R2BidirectionalSwitch");
      extractZipToDir(addonZipPath, switchProj);
      extractTarGzToDir(toolchainTarPath, switchProj);

      const relDll = path.join(switchProj, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
      const dbgDll = path.join(switchProj, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
      const genRel = "godottsx/generated/godot.typed.generated.js";

      const runSwitchStep = (profile, expectSkipped, expectRestart, expectedSha) => {
        const res = parseJsonStdout(
          runUnpackedCli(
            switchProj,
            [
              "install-runtime",
              "--platforms",
              "host",
              "--profile",
              profile,
              "--with-starter",
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--project",
              switchProj,
            ],
            cliEnv,
            true,
          ),
          `r2 switch to ${profile}`,
        );
        const doc = parseJsonStdout(
          runUnpackedCli(switchProj, ["doctor", "--project", switchProj], cliEnv, true),
          `r2 doctor after ${profile}`,
        );
        assert.equal(res.ok, true);
        assert.equal(res.binaries.skipped, expectSkipped, `切到 ${profile} 的 skipped 状态不符合预期`);
        assert.equal(res.needsEditorRestart, expectRestart, `切到 ${profile} 的 needsEditorRestart 不符合预期`);
        assert.equal(doc.ready, true);
        assert.equal(doc.bindingProfile, profile);
        assert.equal(sha256File(relDll), expectedSha, `切到 ${profile} 后 release DLL 必须匹配`);
        assert.equal(sha256File(dbgDll), expectedSha, `切到 ${profile} 后 debug DLL 必须匹配`);
        for (const p of [relDll, dbgDll]) {
          const prov = JSON.parse(fs.readFileSync(p + ".provenance.json", "utf8"));
          assert.equal(prov.build?.bindingProfile, profile, `${path.basename(path.dirname(p))} provenance 必须匹配 ${profile}`);
        }
        const sel = JSON.parse(
          fs.readFileSync(path.join(switchProj, "addons/godottsx_runtime/native-runtime-selection.json"), "utf8"),
        );
        assert.equal(sel.bindingProfile, profile);
        const prebuiltSha = sha256File(path.join(switchProj, "libs/godottsx/prebuilt/sdk", profile, genRel));
        assert.equal(sha256File(path.join(switchProj, "libs/godottsx/sdk", genRel)), prebuiltSha);
        assert.equal(sha256File(path.join(switchProj, "bundle", genRel)), prebuiltSha);
        return {
          profile,
          skipped: res.binaries.skipped,
          restart: res.needsEditorRestart,
          activatedFromProject: res.binaries.activatedFromProject,
          installedFromCache: res.binaries.installedFromCache,
          releaseSha: sha256File(relDll),
          debugSha: sha256File(dbgDll),
        };
      };

      const step1Speed = runSwitchStep("speed", false, true, speedSha);
      const step2Compact = runSwitchStep("compact", false, true, compactSha);
      assert.deepEqual(step2Compact.activatedFromProject, ["windows"]);
      assert.deepEqual(step2Compact.installedFromCache, []);
      const step3CompactRepeat = runSwitchStep("compact", true, false, compactSha);
      const step4BackToSpeed = runSwitchStep("speed", false, true, speedSha);
      assert.deepEqual(step4BackToSpeed.activatedFromProject, ["windows"]);
      assert.deepEqual(step4BackToSpeed.installedFromCache, []);

      // 已知双档布局中删除目标 compact 变体 + 空缓存：切档必须明确失败，且不得改写既有 speed 选择或 DLL
      const emptyCacheDir = path.join(tmpRoot, "10b R2 空缓存");
      fs.mkdirSync(emptyCacheDir, { recursive: true });
      const emptyCacheEnv = buildIsolatedEnv(emptyCacheDir, isolatedHomeDir);
      fs.rmSync(path.join(switchProj, "addons/godottsx_runtime/bin/windows/release-v8"), { recursive: true, force: true });
      const missingVarFail = runUnpackedCli(
        switchProj,
        [
          "install-runtime",
          "--platforms",
          "host",
          "--profile",
          "compact",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          emptyCacheDir,
          "--project",
          switchProj,
        ],
        emptyCacheEnv,
        false,
      );
      assert.notEqual(missingVarFail.exitCode, 0, "缺 compact 变体且无缓存时切档必须明确失败");
      assert.equal(sha256File(relDll), speedSha, "失败后不得篡改原有 speed release DLL");
      assert.equal(sha256File(dbgDll), speedSha, "失败后不得篡改原有 speed debug DLL");
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(switchProj, "addons/godottsx_runtime/native-runtime-selection.json"), "utf8")).bindingProfile,
        "speed",
        "失败后不得写入相反选择 compact",
      );

      // 提供有效缓存后离线补齐缺失的 compact 变体并成功切换
      const step5CacheHealCompact = runSwitchStep("compact", false, true, compactSha);
      assert.deepEqual(step5CacheHealCompact.installedFromCache, ["windows"]);

      r2Checks.windowsDualProfileSwitch = {
        tested: true,
        speedInit: step1Speed,
        speedToCompact: step2Compact,
        compactRepeat: step3CompactRepeat,
        compactToSpeed: step4BackToSpeed,
        missingVariantWithoutCacheExitCode: missingVarFail.exitCode,
        missingVariantCacheHealToCompact: step5CacheHealCompact,
      };
    } else {
      r2Checks.windowsDualProfileSwitch = {
        tested: false,
        reason: `not-windows-dual-profile-host (${hostPlatform})`,
      };
    }

    // 6d & 6e. Web 单模块安装不切换宿主 + 真实打包插件面板按需激活与 Godot 导入日志检查
    const repoWebWasm = path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm");
    const mirrorWebArchive = options.runtimeMirrorDir
      ? path.join(options.runtimeMirrorDir, "godottsx-runtime-web-wasm.tar.gz")
      : "";
    let webArchivePath = "";
    if (mirrorWebArchive && fs.existsSync(mirrorWebArchive)) {
      webArchivePath = mirrorWebArchive;
    } else if (fs.existsSync(repoWebWasm)) {
      const webStage = path.join(tmpRoot, "r2-web-stage");
      const dstWasm = path.join(webStage, "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm");
      fs.mkdirSync(path.dirname(dstWasm), { recursive: true });
      fs.copyFileSync(repoWebWasm, dstWasm);
      webArchivePath = path.join(tmpRoot, "godottsx-runtime-web-wasm.tar.gz");
      const wt = childProcess.spawnSync("tar", ["-czf", webArchivePath, "-C", webStage, "."], { encoding: "utf8" });
      assert.equal(wt.status, 0, `打包 Web 临时归档失败：${wt.stderr}`);
    }

    if (webArchivePath) {
      const verSafeR2 = options.version.replace(/[^a-zA-Z0-9._-]/g, "_") || "latest";
      const verCacheDir = path.join(cliCacheDir, verSafeR2);
      fs.mkdirSync(verCacheDir, { recursive: true });
      const cachedWebTar = path.join(verCacheDir, "godottsx-runtime-web-wasm.tar.gz");
      fs.copyFileSync(webArchivePath, cachedWebTar);
      fs.writeFileSync(
        `${cachedWebTar}.sha256`,
        `${sha256File(cachedWebTar)}  godottsx-runtime-web-wasm.tar.gz\n`,
        "utf8",
      );

      // 6d. 在 speed 项目仅装 Web（即使传 --profile compact 或 --binaries-only）也不得切换宿主
      if (hostPlatform === "windows" && mirrorInfo.expectedHostShaByProfile) {
        const speedSha = mirrorInfo.expectedHostShaByProfile.speed;
        const winRel = path.join(cliProjSpeed, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
        const winDbg = path.join(cliProjSpeed, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
        const webBinOnly = parseJsonStdout(
          runUnpackedCli(
            cliProjSpeed,
            [
              "install-runtime",
              "--platforms",
              "web",
              "--profile",
              "compact",
              "--binaries-only",
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--project",
              cliProjSpeed,
            ],
            cliEnv,
            true,
          ),
          "r2 web binaries-only",
        );
        assert.equal(webBinOnly.ok, true);
        assert.equal(webBinOnly.init, null);
        assert.equal(webBinOnly.needsEditorRestart, false);
        assert.equal(sha256File(winRel), speedSha, "仅装 Web 不得切换 Windows release 宿主库");
        assert.equal(sha256File(winDbg), speedSha, "仅装 Web 不得切换 Windows debug 宿主库");
        assert.equal(webBinOnly.doctor.bindingProfile, "speed", "仅装 Web 不得改写宿主档位选择");
        assert.ok(
          fs.existsSync(path.join(cliProjSpeed, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm")),
          "Web 运行库必须成功安装",
        );
        r2Checks.webDoesNotSwitchHost = {
          tested: true,
          webInstalled: true,
          hostKeptSpeed: true,
          needsEditorRestart: webBinOnly.needsEditorRestart,
        };
      } else {
        r2Checks.webDoesNotSwitchHost = { tested: false, reason: `non-windows-host (${hostPlatform})` };
      }

      // 6e. 使用打包后的真实 godottsx_installer_panel.gd 在 Godot 4.6.2 headless 中验证：
      //     仅装 Web 不激活 .gdextension 且导入零错 -> 错误平台归档拒认 -> 补装宿主正常激活且导入零错 ->
      //     单损 debug 面板判未就绪且不删用户扩展 -> 不覆盖已有用户 .gdextension
      //     注：若归档包含静态模板 ZIP，按真实面板队列先装入同批工具链完成完整校验；无 ZIP 旧包保留裸插件无工具链直装路径
      if (godotBin) {
        const panelWebHasStaticZip = listTarGzEntries(webArchivePath).some(
          (e) => path.posix.basename(e).toLowerCase() === "web_nothreads_release.zip",
        );
        const panelProj = path.join(tmpRoot, "11 R2 面板仅Web再补宿主");
        createBlankGodotProject(panelProj, "R2PanelWebThenHost");
        extractZipToDir(addonZipPath, panelProj);

        const panelCacheRoot = path.join(tmpRoot, "11b R2 面板隔离缓存");
        const panelCacheLatest = path.join(panelCacheRoot, "latest");
        fs.mkdirSync(panelCacheLatest, { recursive: true });
        if (panelWebHasStaticZip) {
          fs.copyFileSync(toolchainTarPath, path.join(panelCacheLatest, "godottsx-toolchain.tar.gz"));
        }
        fs.copyFileSync(webArchivePath, path.join(panelCacheLatest, "godottsx-runtime-web-wasm.tar.gz"));
        fs.copyFileSync(mirrorInfo.archivePath, path.join(panelCacheLatest, mirrorInfo.archiveName));
        const panelEnv = buildIsolatedEnv(panelCacheRoot, isolatedHomeDir);

        const stepWebGd = path.join(panelProj, "_r2_panel_web_only.gd");
        const webOnlyInstallLines = panelWebHasStaticZip
          ? [
              `  panel.get("_mirror_or_repo_input").text = "${deadLoopback}"`,
              '  panel.call("_start_standalone_http_install", ["web"], false)',
              '  var unpacked_web := bool(installer.call("is_platform_runtime_installed", "web")) and FileAccess.file_exists("res://export_templates/web_nothreads_release.zip") and FileAccess.file_exists("res://libs/godottsx/tools/godottsx-cli/web-export-preset.cjs")',
            ]
          : [
              '  var web_item := {"kind": "runtime", "platform": "web", "archive": "godottsx-runtime-web-wasm.tar.gz", "cache_path": cache_dir.path_join("godottsx-runtime-web-wasm.tar.gz")}',
              '  var unpacked_web := bool(panel.call("_extract_cached_archive", web_item))',
              '  panel.set("_pending_http_after_install_init", false)',
              '  panel.call("_finish_standalone_http_install")',
            ];
        fs.writeFileSync(
          stepWebGd,
          [
            "extends SceneTree",
            "func _init() -> void:",
            '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
            "  var panel: Control = installer.new()",
            '  var cache_dir := OS.get_environment("GODOTTSX_CACHE_DIR").path_join("latest")',
            ...webOnlyInstallLines,
            '  var wrong_item := {"kind": "runtime", "platform": installer.call("detect_host_platform_id"), "archive": "godottsx-runtime-web-wasm.tar.gz", "cache_path": cache_dir.path_join("godottsx-runtime-web-wasm.tar.gz")}',
            '  var wrong_platform_accepted := bool(panel.call("_extract_cached_archive", wrong_item))',
            "  var res := {",
            '    "unpackedWeb": unpacked_web,',
            '    "wrongPlatformAccepted": wrong_platform_accepted,',
            '    "webInstalled": bool(installer.call("is_platform_runtime_installed", "web")),',
            '    "hostInstalled": bool(installer.call("is_host_runtime_installed")),',
            '    "extensionExists": FileAccess.file_exists("res://addons/godottsx_runtime/godottsx_runtime.gdextension"),',
            '    "ready": bool(installer.call("is_project_initialized_for_host"))',
            "  }",
            "  panel.free()",
            '  print("R2_PANEL_WEB=" + JSON.stringify(res))',
            "  quit(0)",
            "",
          ].join("\n"),
          "utf8",
        );

        const webStepRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--script", "res://_r2_panel_web_only.gd"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(webStepRun.status, 0, `面板仅Web脚本失败:\n${webStepRun.stdout}\n${webStepRun.stderr}`);
        assert.ok(!/SCRIPT ERROR/i.test(webStepRun.stderr || ""), `面板仅Web出现脚本错误:\n${webStepRun.stderr}`);
        const webLine = (webStepRun.stdout || "").split(/\r?\n/).find((l) => l.startsWith("R2_PANEL_WEB="));
        assert.ok(webLine, `缺少 R2_PANEL_WEB 输出:\n${webStepRun.stdout}`);
        const webPanelRes = JSON.parse(webLine.slice("R2_PANEL_WEB=".length));
        assert.deepEqual(webPanelRes, {
          unpackedWeb: true,
          wrongPlatformAccepted: false,
          webInstalled: true,
          hostInstalled: false,
          extensionExists: false,
          ready: false,
        });

        // 仅 Web 后执行 Godot --import，检查导入日志不得报 GDExtension dynamic library not found
        const webImportRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--import", "--quit"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(webImportRun.status, 0, `仅Web导入失败:\n${webImportRun.stdout}\n${webImportRun.stderr}`);
        const webImportLogs = `${webImportRun.stdout || ""}\n${webImportRun.stderr || ""}`;
        assert.ok(
          !/GDExtension dynamic library not found|godottsx_runtime\.gdextension/i.test(webImportLogs),
          `仅Web导入日志不得报 GDExtension 缺库错误:\n${webImportLogs}`,
        );

        // 同一项目继续由真实打包面板补装宿主运行库 -> 应正常激活 .gdextension，且保留既有自定义内容不被覆盖
        const stepHostGd = path.join(panelProj, "_r2_panel_add_host.gd");
        fs.writeFileSync(
          stepHostGd,
          [
            "extends SceneTree",
            "func _init() -> void:",
            '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
            "  var panel: Control = installer.new()",
            '  var cache_dir := OS.get_environment("GODOTTSX_CACHE_DIR").path_join("latest")',
            `  var host_item := {"kind": "runtime", "platform": "${hostPlatform}", "archive": "${mirrorInfo.archiveName}", "cache_path": cache_dir.path_join("${mirrorInfo.archiveName}")}`,
            '  var unpacked_host := bool(panel.call("_extract_cached_archive", host_item))',
            '  panel.set("_pending_http_after_install_init", false)',
            '  panel.call("_finish_standalone_http_install")',
            "  var res := {",
            '    "unpackedHost": unpacked_host,',
            '    "hostInstalled": bool(installer.call("is_host_runtime_installed")),',
            '    "extensionExists": FileAccess.file_exists("res://addons/godottsx_runtime/godottsx_runtime.gdextension")',
            "  }",
            "  panel.free()",
            '  print("R2_PANEL_HOST=" + JSON.stringify(res))',
            "  quit(0)",
            "",
          ].join("\n"),
          "utf8",
        );

        const hostStepRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--script", "res://_r2_panel_add_host.gd"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(hostStepRun.status, 0, `面板补装宿主失败:\n${hostStepRun.stdout}\n${hostStepRun.stderr}`);
        const hostLine = (hostStepRun.stdout || "").split(/\r?\n/).find((l) => l.startsWith("R2_PANEL_HOST="));
        assert.ok(hostLine, `缺少 R2_PANEL_HOST 输出:\n${hostStepRun.stdout}`);
        const hostPanelRes = JSON.parse(hostLine.slice("R2_PANEL_HOST=".length));
        assert.deepEqual(hostPanelRes, { unpackedHost: true, hostInstalled: true, extensionExists: true });

        // 校验用户已有 .gdextension 不被二次收尾覆盖，同时 Godot 导入零缺库报错且 GodotTSXRuntime 可加载
        const panelGdextPath = path.join(panelProj, "addons/godottsx_runtime/godottsx_runtime.gdextension");
        fs.appendFileSync(panelGdextPath, "\n; USER_CUSTOM_GDEXT_KEEP\n", "utf8");
        const preserveRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--script", "res://_r2_panel_add_host.gd"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(preserveRun.status, 0);
        assert.ok(
          fs.readFileSync(panelGdextPath, "utf8").includes("; USER_CUSTOM_GDEXT_KEEP"),
          "面板收尾不得覆盖用户已有 .gdextension",
        );

        const hostImportRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--import", "--quit"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(hostImportRun.status, 0, `补齐宿主后导入失败:\n${hostImportRun.stdout}\n${hostImportRun.stderr}`);
        const hostImportLogs = `${hostImportRun.stdout || ""}\n${hostImportRun.stderr || ""}`;
        assert.ok(
          !/GDExtension dynamic library not found/i.test(hostImportLogs),
          `补齐宿主后导入日志不得出现缺库报错:\n${hostImportLogs}`,
        );

        // 面板侧检查单损 debug 0 字节时判 hostInstalled=false 且不删除既有扩展
        const panelDbgPath = path.join(panelProj, hostDebugRel);
        const origPanelDbg = fs.readFileSync(panelDbgPath);
        fs.writeFileSync(panelDbgPath, Buffer.alloc(0));
        const dbgZeroGd = path.join(panelProj, "_r2_panel_dbg_zero.gd");
        fs.writeFileSync(
          dbgZeroGd,
          [
            "extends SceneTree",
            "func _init() -> void:",
            '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
            '  print("R2_PANEL_DBGZERO=" + JSON.stringify({"hostInstalled": bool(installer.call("is_host_runtime_installed")), "extensionStillExists": FileAccess.file_exists("res://addons/godottsx_runtime/godottsx_runtime.gdextension")}))',
            "  quit(0)",
            "",
          ].join("\n"),
          "utf8",
        );
        const dbgZeroRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelProj, "--script", "res://_r2_panel_dbg_zero.gd"],
          { cwd: panelProj, env: panelEnv, encoding: "utf8", timeout: 90000 },
        );
        fs.writeFileSync(panelDbgPath, origPanelDbg);
        assert.equal(dbgZeroRun.status, 0);
        const dbgZeroLine = (dbgZeroRun.stdout || "").split(/\r?\n/).find((l) => l.startsWith("R2_PANEL_DBGZERO="));
        assert.ok(dbgZeroLine);
        const dbgZeroRes = JSON.parse(dbgZeroLine.slice("R2_PANEL_DBGZERO=".length));
        assert.deepEqual(dbgZeroRes, { hostInstalled: false, extensionStillExists: true });

        r2Checks.panelWebOnlyThenHost = {
          tested: true,
          webOnly: webPanelRes,
          webOnlyImportClean: true,
          afterAddingHost: hostPanelRes,
          preservedUserGdextension: true,
          hostImportClean: true,
          debugZeroDetectedByPanel: dbgZeroRes,
        };
      } else {
        r2Checks.panelWebOnlyThenHost = { tested: false, reason: "godot-binary-unavailable" };
      }
    } else {
      r2Checks.panelWebOnlyThenHost = { tested: false, reason: "web-runtime-archive-unavailable" };
    }

    report.r2ConsistencyChecks = r2Checks;

    // 7. R3 组合安装与错平台归档一致性专项验证（按环境与夹具门控，不得因缺少 Windows/Web 专有夹具阻塞其他平台）
    const r3Checks = {};
    const genSdkRel = "godottsx/generated/godot.typed.generated.js";
    const webWasmRel = "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm";
    const gdextResLine = "res://addons/godottsx_runtime/godottsx_runtime.gdextension";

    const inspectInstalledProjectProfile = (projDir, expectedProfile) => {
      const doctorOut = parseJsonStdout(
        runUnpackedCli(projDir, ["doctor", "--project", projDir], cliEnv, true),
        `r3 doctor (${expectedProfile})`,
      );
      const selPath = path.join(projDir, "addons/godottsx_runtime/native-runtime-selection.json");
      assert.ok(fs.existsSync(selPath), "缺少 native-runtime-selection.json");
      const selectionObj = JSON.parse(fs.readFileSync(selPath, "utf8"));

      const compactSdkSha = sha256File(path.join(projDir, "libs/godottsx/prebuilt/sdk/compact", genSdkRel));
      const speedSdkSha = sha256File(path.join(projDir, "libs/godottsx/prebuilt/sdk/speed", genSdkRel));
      assert.notEqual(compactSdkSha, speedSdkSha, "预编译 compact/speed SDK 生成文件摘要应可区分");
      const sdkMap = { [compactSdkSha]: "compact", [speedSdkSha]: "speed" };

      const sdkActualSha = sha256File(path.join(projDir, "libs/godottsx/sdk", genSdkRel));
      const bundleActualSha = sha256File(path.join(projDir, "bundle", genSdkRel));

      const relDllPath = path.join(projDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
      const dbgDllPath = path.join(projDir, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
      const compactVariantPath = path.join(projDir, "addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
      const speedVariantPath = path.join(projDir, "addons/godottsx_runtime/bin/windows/release-v8-speed/godottsx_runtime.dll");
      const compactDllSha =
        (mirrorInfo.expectedHostShaByProfile && mirrorInfo.expectedHostShaByProfile.compact) ||
        sha256File(compactVariantPath);
      const speedDllSha =
        (mirrorInfo.expectedHostShaByProfile && mirrorInfo.expectedHostShaByProfile.speed) ||
        sha256File(speedVariantPath);
      assert.notEqual(compactDllSha, speedDllSha, "Windows compact/speed DLL 摘要应可区分");
      const dllMap = { [compactDllSha]: "compact", [speedDllSha]: "speed" };

      const relActualSha = sha256File(relDllPath);
      const dbgActualSha = sha256File(dbgDllPath);
      const extCfgPath = path.join(projDir, ".godot/extension_list.cfg");
      const extLines = fs.existsSync(extCfgPath)
        ? fs.readFileSync(extCfgPath, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        : [];
      const extensionCount = extLines.filter((l) => l === gdextResLine).length;
      const webWasmPath = path.join(projDir, webWasmRel);
      const webExists = fs.existsSync(webWasmPath) && fs.statSync(webWasmPath).size > 0;

      const profiles = {
        selection: selectionObj.bindingProfile,
        doctor: doctorOut.bindingProfile,
        release: dllMap[relActualSha] || "unknown",
        debug: dllMap[dbgActualSha] || "unknown",
        sdk: sdkMap[sdkActualSha] || "unknown",
        bundle: sdkMap[bundleActualSha] || "unknown",
      };
      assert.equal(doctorOut.ready, true, `预期 doctor.ready=true，实际为 false（${expectedProfile}）`);
      assert.deepEqual(
        profiles,
        {
          selection: expectedProfile,
          doctor: expectedProfile,
          release: expectedProfile,
          debug: expectedProfile,
          sdk: expectedProfile,
          bundle: expectedProfile,
        },
        `项目实际落盘与配置档位不一致（期望全为 ${expectedProfile}）：${JSON.stringify(profiles)}`,
      );
      assert.equal(extensionCount, 1, `extension_list.cfg 应精确登记 1 次，实际 ${extensionCount}`);
      assert.equal(webExists, true, "Web 运行库文件必须存在且非空");
      return { profiles, ready: doctorOut.ready, extensionCount, web: webExists };
    };

    if (hostPlatform === "windows" && webArchivePath) {
      // 7a. 两步新装（compact / speed，含末步不传 --profile 变体）：先宿主 --binaries-only，再 Web + 初始化
      const twoStepResults = {};
      for (const profile of ["compact", "speed"]) {
        const proj = path.join(tmpRoot, `12 R3 两步新装 ${profile}`);
        createBlankGodotProject(proj, `R3TwoStep_${profile}`);
        extractZipToDir(addonZipPath, proj);
        extractTarGzToDir(toolchainTarPath, proj);

        const step1 = parseJsonStdout(
          runUnpackedCli(
            proj,
            [
              "install-runtime",
              "--from-editor",
              "--platforms",
              "windows",
              "--profile",
              profile,
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--binaries-only",
              "--project",
              proj,
            ],
            cliEnv,
            true,
          ),
          `r3 two-step ${profile} step1`,
        );
        assert.equal(step1.ok, true);
        assert.equal(step1.init, null, "--binaries-only 不得初始化工程");
        assert.equal(step1.bundle, null, "--binaries-only 不得隐式打包");
        assert.equal(step1.needsEditorRestart, true);
        assert.equal(
          fs.existsSync(path.join(proj, "addons/godottsx_runtime/native-runtime-selection.json")),
          false,
          "--binaries-only 不得提前写入 native-runtime-selection.json",
        );
        assert.equal(fs.existsSync(path.join(proj, "tsconfig.json")), false, "--binaries-only 不得提前写入 tsconfig.json");

        // 中间态独立 doctor 亦应根据真实宿主 DLL 识别档位而非盲目回退 speed
        const midDoctor = parseJsonStdout(
          runUnpackedCli(proj, ["doctor", "--project", proj], cliEnv, true),
          `r3 two-step ${profile} mid doctor`,
        );
        assert.equal(midDoctor.bindingProfile, profile, `中间态独立 doctor 应识别真实宿主档位 ${profile}`);
        assert.equal(midDoctor.ready, false, "未初始化前 doctor.ready 应为 false");
        assert.equal(midDoctor.projectChecks.hostRuntimeBinary, true);

        const step2 = parseJsonStdout(
          runUnpackedCli(
            proj,
            [
              "install-runtime",
              "--from-editor",
              "--platforms",
              "web",
              "--profile",
              profile,
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--with-starter",
              "--project",
              proj,
            ],
            cliEnv,
            true,
          ),
          `r3 two-step ${profile} step2`,
        );
        assert.equal(step2.ok, true);
        assert.equal(step2.needsEditorRestart, false);
        assert.equal(step2.bindingProfile, profile);
        assert.equal(step2.init.bindingProfile, profile);
        assert.equal(step2.bundle.bindingProfile, profile);
        assert.equal(step2.doctor.bindingProfile, profile);
        const inspected = inspectInstalledProjectProfile(proj, profile);
        twoStepResults[profile] = {
          step1MidDoctorProfile: midDoctor.bindingProfile,
          step2InitProfile: step2.init.bindingProfile,
          step2BundleProfile: step2.bundle.bindingProfile,
          ...inspected,
        };
      }

      // 7a-extra: 首步装 compact --binaries-only，末步装 web 且不传 --profile（甚至传反档 speed）仍须以真实宿主 compact 初始化
      const projNoFlag = path.join(tmpRoot, "12b R3 两步新装 compact 无末步profile");
      createBlankGodotProject(projNoFlag, "R3TwoStepNoFlag");
      extractZipToDir(addonZipPath, projNoFlag);
      extractTarGzToDir(toolchainTarPath, projNoFlag);
      parseJsonStdout(
        runUnpackedCli(
          projNoFlag,
          [
            "install-runtime",
            "--from-editor",
            "--platforms",
            "windows",
            "--profile",
            "compact",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            cliCacheDir,
            "--binaries-only",
            "--project",
            projNoFlag,
          ],
          cliEnv,
          true,
        ),
        "r3 two-step no-flag step1",
      );
      const step2NoFlag = parseJsonStdout(
        runUnpackedCli(
          projNoFlag,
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
            cliCacheDir,
            "--with-starter",
            "--project",
            projNoFlag,
          ],
          cliEnv,
          true,
        ),
        "r3 two-step no-flag step2",
      );
      assert.equal(step2NoFlag.init.bindingProfile, "compact");
      assert.equal(step2NoFlag.bundle.bindingProfile, "compact");
      twoStepResults.compactOmittedStep2Profile = inspectInstalledProjectProfile(projNoFlag, "compact");
      r3Checks.twoStepFreshInstall = { tested: true, ...twoStepResults };

      // 7b. 已初始化两档（compact / speed）追加 Web 并传反向 --profile（允许初始化），不得切档
      const preserveResults = {};
      for (const [profile, other] of [
        ["compact", "speed"],
        ["speed", "compact"],
      ]) {
        const proj = path.join(tmpRoot, `13 R3 已初始化保档 ${profile}`);
        createBlankGodotProject(proj, `R3Preserve_${profile}`);
        extractZipToDir(addonZipPath, proj);
        extractTarGzToDir(toolchainTarPath, proj);
        parseJsonStdout(
          runUnpackedCli(
            proj,
            [
              "install-runtime",
              "--from-editor",
              "--with-starter",
              "--platforms",
              "windows",
              "--profile",
              profile,
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--project",
              proj,
            ],
            cliEnv,
            true,
          ),
          `r3 preserve ${profile} init`,
        );
        const appendWeb = parseJsonStdout(
          runUnpackedCli(
            proj,
            [
              "install-runtime",
              "--from-editor",
              "--with-starter",
              "--platforms",
              "web",
              "--profile",
              other,
              "--version",
              options.version,
              "--base-url",
              deadLoopback,
              "--cache-dir",
              cliCacheDir,
              "--project",
              proj,
            ],
            cliEnv,
            true,
          ),
          `r3 preserve ${profile} append web with ${other}`,
        );
        assert.equal(appendWeb.ok, true);
        assert.equal(appendWeb.needsEditorRestart, false);
        assert.equal(appendWeb.init.bindingProfile, profile);
        assert.equal(appendWeb.bundle.bindingProfile, profile);
        assert.equal(appendWeb.doctor.bindingProfile, profile);
        preserveResults[profile] = {
          passedOppositeProfile: other,
          needsEditorRestart: appendWeb.needsEditorRestart,
          ...inspectInstalledProjectProfile(proj, profile),
        };
      }
      r3Checks.initializedWebAppendOppositeProfile = { tested: true, ...preserveResults };

      // 7c. 错平台归档 + 已有宿主时的 --force 重装负控：必须明确报错、不写 Web、不改旧宿主/选择/SDK
      const wrongForceProj = path.join(tmpRoot, "14 R3 错平台强制重装负控");
      createBlankGodotProject(wrongForceProj, "R3WrongPlatformForce");
      extractZipToDir(addonZipPath, wrongForceProj);
      extractTarGzToDir(toolchainTarPath, wrongForceProj);
      const initCompactForWrong = parseJsonStdout(
        runUnpackedCli(
          wrongForceProj,
          [
            "install-runtime",
            "--platforms",
            "windows",
            "--profile",
            "compact",
            "--with-starter",
            "--version",
            options.version,
            "--base-url",
            deadLoopback,
            "--cache-dir",
            cliCacheDir,
            "--project",
            wrongForceProj,
          ],
          cliEnv,
          true,
        ),
        "r3 wrong-force initial compact",
      );
      assert.equal(initCompactForWrong.doctor.ready, true);
      assert.equal(fs.existsSync(path.join(wrongForceProj, webWasmRel)), false);

      const relBeforeSha = sha256File(
        path.join(wrongForceProj, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
      );
      const dbgBeforeSha = sha256File(
        path.join(wrongForceProj, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"),
      );
      const sdkBeforeSha = sha256File(path.join(wrongForceProj, "libs/godottsx/sdk", genSdkRel));
      const selBeforeRaw = fs.readFileSync(
        path.join(wrongForceProj, "addons/godottsx_runtime/native-runtime-selection.json"),
        "utf8",
      );

      const wrongMirrorDir = path.join(tmpRoot, "14b R3 错平台回环镜像");
      fs.mkdirSync(wrongMirrorDir, { recursive: true });
      const wrongWinArchive = path.join(wrongMirrorDir, "godottsx-runtime-windows-x86_64.tar.gz");
      fs.copyFileSync(webArchivePath, wrongWinArchive);
      fs.writeFileSync(
        path.join(wrongMirrorDir, "SHA256SUMS.txt"),
        `${sha256File(wrongWinArchive)}  godottsx-runtime-windows-x86_64.tar.gz\n`,
        "utf8",
      );
      const wrongMirrorServer = await startMirrorServer(wrongMirrorDir);
      let wrongForceRun;
      try {
        const sepCache = path.join(tmpRoot, "14c R3 独立错包缓存");
        fs.mkdirSync(sepCache, { recursive: true });
        wrongForceRun = await runUnpackedCliAsync(
          wrongForceProj,
          [
            "install-runtime",
            "--platforms",
            "windows",
            "--profile",
            "compact",
            "--with-starter",
            "--force",
            "--version",
            options.version,
            "--base-url",
            wrongMirrorServer.baseUrl,
            "--cache-dir",
            sepCache,
            "--project",
            wrongForceProj,
          ],
          buildIsolatedEnv(sepCache, isolatedHomeDir),
          false,
        );
      } finally {
        await wrongMirrorServer.close();
      }
      assert.ok(
        wrongMirrorServer.requests.includes("/godottsx-runtime-windows-x86_64.tar.gz"),
        `错平台镜像应实际收到下载请求，实际请求：${JSON.stringify(wrongMirrorServer.requests)}`,
      );
      assert.notEqual(wrongForceRun.exitCode, 0, "错平台归档强制重装必须非零退出");
      assert.match(
        `${wrongForceRun.stderr || ""}\n${wrongForceRun.stdout || ""}`,
        /与请求平台 windows 不符|未找到有效的 windows/,
        `错平台强制重装报错必须指明归档与请求平台不符，实际：${wrongForceRun.stderr}`,
      );
      assert.equal(
        fs.existsSync(path.join(wrongForceProj, webWasmRel)),
        false,
        "错平台归档拒绝前不得将无关 Web 文件写入项目",
      );
      assert.equal(
        sha256File(path.join(wrongForceProj, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")),
        relBeforeSha,
        "错平台失败后不得破坏旧宿主 release DLL",
      );
      assert.equal(
        sha256File(path.join(wrongForceProj, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll")),
        dbgBeforeSha,
        "错平台失败后不得破坏旧宿主 debug DLL",
      );
      assert.equal(
        sha256File(path.join(wrongForceProj, "libs/godottsx/sdk", genSdkRel)),
        sdkBeforeSha,
        "错平台失败后不得修改已有 SDK",
      );
      assert.equal(
        fs.readFileSync(path.join(wrongForceProj, "addons/godottsx_runtime/native-runtime-selection.json"), "utf8"),
        selBeforeRaw,
        "错平台失败后不得修改已有选择文件",
      );
      const afterWrongDoctor = parseJsonStdout(
        runUnpackedCli(wrongForceProj, ["doctor", "--project", wrongForceProj], cliEnv, true),
        "r3 wrong-force after doctor",
      );
      assert.equal(afterWrongDoctor.ready, true);
      assert.equal(afterWrongDoctor.bindingProfile, "compact");
      r3Checks.wrongPlatformForceRefreshWithExistingHost = {
        tested: true,
        mirrorServedArchive: true,
        exitCode: wrongForceRun.exitCode,
        webWritten: false,
        previousHostIntact: true,
        previousSelectionAndSdkIntact: true,
        stderrExcerpt: (wrongForceRun.stderr || "").trim().slice(0, 260),
      };

      // 7d. 缓存入口消费错平台归档负控（独立空项目）：不得先写入无关 Web 模块或 .gdextension
      const wrongCacheProj = path.join(tmpRoot, "15 R3 缓存错包空项目负控");
      createBlankGodotProject(wrongCacheProj, "R3WrongPlatformCache");
      extractZipToDir(addonZipPath, wrongCacheProj);
      extractTarGzToDir(toolchainTarPath, wrongCacheProj);

      const badCacheRoot = path.join(tmpRoot, "15b R3 预置错平台缓存");
      const badCacheVerDir = path.join(badCacheRoot, options.version.replace(/[^a-zA-Z0-9._-]/g, "_") || "latest");
      fs.mkdirSync(badCacheVerDir, { recursive: true });
      const badCachedWin = path.join(badCacheVerDir, "godottsx-runtime-windows-x86_64.tar.gz");
      fs.copyFileSync(webArchivePath, badCachedWin);
      fs.writeFileSync(
        `${badCachedWin}.sha256`,
        `${sha256File(badCachedWin)}  godottsx-runtime-windows-x86_64.tar.gz\n`,
        "utf8",
      );
      const wrongCacheRun = runUnpackedCli(
        wrongCacheProj,
        [
          "install-runtime",
          "--platforms",
          "windows",
          "--profile",
          "compact",
          "--with-starter",
          "--version",
          options.version,
          "--base-url",
          deadLoopback,
          "--cache-dir",
          badCacheRoot,
          "--project",
          wrongCacheProj,
        ],
        buildIsolatedEnv(badCacheRoot, isolatedHomeDir),
        false,
      );
      assert.notEqual(wrongCacheRun.exitCode, 0, "缓存错平台归档必须非零退出");
      assert.match(
        `${wrongCacheRun.stderr || ""}\n${wrongCacheRun.stdout || ""}`,
        /与请求平台 windows 不符|未找到有效的 windows/,
        `缓存错平台归档报错必须指明平台不符，实际：${wrongCacheRun.stderr}`,
      );
      assert.equal(
        fs.existsSync(path.join(wrongCacheProj, webWasmRel)),
        false,
        "缓存错包失败前不得写入无关 Web 模块",
      );
      assert.equal(
        fs.existsSync(path.join(wrongCacheProj, "addons/godottsx_runtime/godottsx_runtime.gdextension")),
        false,
        "缓存错包失败后不得提前创建 .gdextension",
      );
      assert.equal(
        fs.existsSync(path.join(wrongCacheProj, "addons/godottsx_runtime/native-runtime-selection.json")),
        false,
        "缓存错包失败后不得写入选择文件",
      );
      r3Checks.wrongPlatformCachedArchiveBlankProject = {
        tested: true,
        exitCode: wrongCacheRun.exitCode,
        webWritten: false,
        extensionCreated: false,
        selectionCreated: false,
        stderrExcerpt: (wrongCacheRun.stderr || "").trim().slice(0, 260),
      };

      // 7e. 真实打包插件面板在 Godot 4.6.2 headless 下按队列执行 Windows + Web (compact) 一键首装并核验导入日志
      if (godotBin) {
        const panelQueueProj = path.join(tmpRoot, "16 R3 面板队列一键首装 compact");
        createBlankGodotProject(panelQueueProj, "R3PanelQueueCompact");
        extractZipToDir(addonZipPath, panelQueueProj);
        extractTarGzToDir(toolchainTarPath, panelQueueProj);

        const queueGd = path.join(panelQueueProj, "_r3_panel_queue_compact.gd");
        fs.writeFileSync(
          queueGd,
          [
            "extends SceneTree",
            "var steps: Array = []",
            "func _run_cli(arguments: Array) -> Dictionary:",
            '  var base := ProjectSettings.globalize_path("res://")',
            '  var cli := base.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs")',
            '  var cmd := PackedStringArray([cli] + arguments + ["--project", base])',
            "  var output: Array = []",
            '  var code := OS.execute("node", cmd, output, true)',
            '  var text := "\\n".join(output).strip_edges()',
            "  var decoder := JSON.new()",
            "  var decoded := decoder.parse(text) == OK and decoder.data is Dictionary",
            '  var parsed: Dictionary = decoder.data if decoded else {"ok": code == 0}',
            '  steps.append({"args": arguments, "rc": code, "ok": parsed.get("ok", false)})',
            "  return parsed",
            "func _init() -> void:",
            '  var installer: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
            "  var panel: Control = installer.new()",
            '  panel.call("set_cli_runner", Callable(self, "_run_cli"))',
            '  panel.get("_profile_option").selected = 1',
            '  panel.get("_starter_check").button_pressed = true',
            `  panel.get("_version_input").text = "${options.version}"`,
            `  panel.get("_mirror_or_repo_input").text = "${deadLoopback}"`,
            '  panel.call("_on_select_host_only_pressed")',
            '  panel.get("_module_checkboxes")["web"].button_pressed = true',
            '  var selected: Array = panel.call("get_selected_missing_platform_ids")',
            '  if selected != ["windows", "web"]:',
            "    panel.free()",
            "    quit(2)",
            "    return",
            '  panel.call("install_platforms", selected, true, false)',
            '  print("R3_PANEL_QUEUE=" + JSON.stringify(steps))',
            "  panel.free()",
            "  quit(0)",
            "",
          ].join("\n"),
          "utf8",
        );

        const queueRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelQueueProj, "--script", "res://_r3_panel_queue_compact.gd"],
          { cwd: panelQueueProj, env: cliEnv, encoding: "utf8", timeout: 120000 },
        );
        assert.equal(queueRun.status, 0, `R3 面板队列脚本失败:\n${queueRun.stdout}\n${queueRun.stderr}`);
        assert.ok(!/SCRIPT ERROR|ERROR:/i.test(queueRun.stderr || ""), `R3 面板队列出现 Godot 错误:\n${queueRun.stderr}`);
        const queueLine = (queueRun.stdout || "").split(/\r?\n/).find((l) => l.startsWith("R3_PANEL_QUEUE="));
        assert.ok(queueLine, `缺少 R3_PANEL_QUEUE 输出:\n${queueRun.stdout}`);
        const queueSteps = JSON.parse(queueLine.slice("R3_PANEL_QUEUE=".length));
        assert.equal(queueSteps.length, 2);
        assert.ok(queueSteps.every((s) => s.rc === 0 && s.ok === true));

        const queueInspected = inspectInstalledProjectProfile(panelQueueProj, "compact");
        const queueImportRun = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", panelQueueProj, "--import", "--quit"],
          { cwd: panelQueueProj, env: cliEnv, encoding: "utf8", timeout: 90000 },
        );
        assert.equal(
          queueImportRun.status,
          0,
          `R3 面板队列一键首装后导入失败:\n${queueImportRun.stdout}\n${queueImportRun.stderr}`,
        );
        const queueImportLogs = `${queueImportRun.stdout || ""}\n${queueImportRun.stderr || ""}`;
        assert.ok(
          !/GDExtension dynamic library not found/i.test(queueImportLogs),
          `R3 面板队列导入日志不得报 GDExtension 缺库:\n${queueImportLogs}`,
        );
        r3Checks.panelQueueTwoStepCompactGodotHeadless = {
          tested: true,
          stepCount: queueSteps.length,
          importClean: true,
          ...queueInspected,
        };
      } else {
        r3Checks.panelQueueTwoStepCompactGodotHeadless = {
          tested: false,
          reason: "godot-binary-unavailable",
        };
      }
    } else {
      r3Checks.skipped = {
        tested: false,
        reason: `requires-windows-host-and-web-fixture (host=${hostPlatform}, hasWeb=${Boolean(webArchivePath)})`,
      };
    }

    report.r3ConsistencyChecks = r3Checks;

    // 8. R1b-1 Web 静态模板归档消费与受管预设专项验收（跨平台，接入 --archive-dir / --runtime-mirror-dir 验收门禁）
    const r1b1Checks = { tested: false };
    if (webArchivePath) {
      const webEntries = listTarGzEntries(webArchivePath);
      const hasStaticWebTemplate = webEntries.some(
        (e) => path.posix.basename(e).toLowerCase() === "web_nothreads_release.zip",
      );
      if (hasStaticWebTemplate) {
        const webConsumerArgs = [
          path.join(repoRoot, "tests", "standalone-web-template-regression.cjs"),
          "--archive-dir",
          path.dirname(addonZipPath),
          "--version",
          options.version,
        ];
        if (options.runtimeMirrorDir) {
          webConsumerArgs.push("--runtime-mirror-dir", options.runtimeMirrorDir);
        }
        if (options.skipGodot) {
          webConsumerArgs.push("--skip-godot");
        }
        const webSubRes = childProcess.spawnSync(process.execPath, webConsumerArgs, {
          cwd: repoRoot,
          encoding: "utf8",
          // Web 模板子套件会顺序执行大量归档/面板场景，并在 Windows 上串行启动 Godot。
          // 5 分钟不足以覆盖完整实机矩阵，避免把宿主耗时误报成归档失败。
          timeout: 900000,
          maxBuffer: 32 * 1024 * 1024,
        });
        if (webSubRes.error) throw webSubRes.error;
        assert.equal(
          webSubRes.status,
          0,
          `独立 Web 静态模板归档验收子套件失败 (exit=${webSubRes.status}):\nSTDOUT:\n${webSubRes.stdout}\nSTDERR:\n${webSubRes.stderr}`,
        );
        // 额外在当前回归内直接核验真实消费的 Web 归档（含静态模板）在首装与追加下均指向静态模板
        const checkProj = path.join(tmpRoot, "17 R1B1 归档消费复核");
        createBlankGodotProject(checkProj, "R1B1ArchiveConsumer");
        extractZipToDir(addonZipPath, checkProj);
        extractTarGzToDir(toolchainTarPath, checkProj);
        const consumerRes = parseJsonStdout(
          runUnpackedCli(
            checkProj,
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
              cliCacheDir,
              "--project",
              checkProj,
            ],
            cliEnv,
            true,
          ),
          "r1b1 archive consumer install",
        );
        assert.equal(consumerRes.doctor.ready, true);
        assert.equal(consumerRes.doctor.installedRuntimes.web.staticTemplateInstalled, true);
        const tplValid = validateProjectWebStaticTemplateZip(path.join(checkProj, STATIC_WEB_TEMPLATE_REL_PATH));
        const presetInfo = resolveWebExportPresetFromText(fs.readFileSync(path.join(checkProj, "export_presets.cfg"), "utf8"));
        assert.equal(presetInfo.expectStaticSingleWasm, true);
        assert.equal(presetInfo.customTemplateRelease, STATIC_WEB_TEMPLATE_RES_PATH);
        assert.equal(presetInfo.threadSupport, false);
        r1b1Checks.tested = true;
        r1b1Checks.hasStaticWebTemplate = true;
        r1b1Checks.templateSha256 = tplValid.templateSha256;
        r1b1Checks.subSuitePassed = true;
      } else {
        r1b1Checks.tested = true;
        r1b1Checks.hasStaticWebTemplate = false;
        r1b1Checks.legacyWebArchiveCompat = true;
      }
    }
    report.r1b1WebDistributionChecks = r1b1Checks;

    // 9. R1b-2 独立发行脱仓 Web H5 / 微信 / 抖音打包归档验收（无 Godot 环境至少跑归档内容、依赖隔离与裁剪检查；有 Godot 且有 Web 静态模板时强跑实机）
    const r1b2WebExportArgs = [
      path.join(repoRoot, "tests", "standalone-web-export-regression.cjs"),
      "--archive-dir",
      path.dirname(addonZipPath),
      "--version",
      options.version,
    ];
    if (options.runtimeMirrorDir) {
      r1b2WebExportArgs.push("--runtime-mirror-dir", options.runtimeMirrorDir);
    }
    if (options.skipGodot) {
      r1b2WebExportArgs.push("--skip-godot");
    } else if (godotBin && r1b1Checks.hasStaticWebTemplate) {
      r1b2WebExportArgs.push("--godot", godotBin, "--require-godot");
    }
    const r1b2SubRes = childProcess.spawnSync(process.execPath, r1b2WebExportArgs, {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 900000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (r1b2SubRes.error) throw r1b2SubRes.error;
    assert.equal(
      r1b2SubRes.status,
      0,
      `独立脱仓 Web/小游戏打包回归子套件失败 (exit=${r1b2SubRes.status}):\nSTDOUT:\n${r1b2SubRes.stdout}\nSTDERR:\n${r1b2SubRes.stderr}`,
    );
    report.r1b2StandaloneWebExportChecks = {
      tested: true,
      subSuitePassed: true,
      realGodotRequired: Boolean(!options.skipGodot && godotBin && r1b1Checks.hasStaticWebTemplate),
    };

    // 10. R2a 独立发行小游戏热更新与离线符号化归档验收（纯 Node，无 Godot 环境也必须完整执行）
    const r2aHotUpdateArgs = [
      path.join(repoRoot, "tests", "standalone-hotupdate-regression.cjs"),
      "--archive-dir",
      path.dirname(addonZipPath),
      "--version",
      options.version,
    ];
    if (options.runtimeMirrorDir) {
      r2aHotUpdateArgs.push("--runtime-mirror-dir", options.runtimeMirrorDir);
    }
    const r2aSubRes = childProcess.spawnSync(process.execPath, r2aHotUpdateArgs, {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 900000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (r2aSubRes.error) throw r2aSubRes.error;
    assert.equal(
      r2aSubRes.status,
      0,
      `独立脱仓小游戏热更新回归子套件失败 (exit=${r2aSubRes.status}):\nSTDOUT:\n${r2aSubRes.stdout}\nSTDERR:\n${r2aSubRes.stderr}`,
    );
    report.r2aStandaloneHotUpdateChecks = {
      tested: true,
      subSuitePassed: true,
      pureNodeWithoutGodot: true,
    };

    // 11. R2b-2 独立发行脱仓 Windows 保护导出与补丁归档验收（区分真实四变体镜像与仅含开发库的旧夹具，尊重 --skip-godot）
    const hasFourVariantWinArchive =
      hostPlatform === "windows" &&
      Boolean(mirrorInfo && mirrorInfo.archivePath) &&
      isFourVariantWindowsArchive(mirrorInfo.archivePath);
    const winTemplatePath = options.skipGodot ? "" : findWindowsReleaseTemplate(options.windowsTemplate);
    const requireRealWindowsExport = Boolean(
      !options.skipGodot && hostPlatform === "windows" && godotBin && hasFourVariantWinArchive,
    );
    const r2b2WinExportArgs = [
      path.join(repoRoot, "tests", "standalone-windows-export-regression.cjs"),
      "--archive-dir",
      path.dirname(addonZipPath),
      "--version",
      options.version,
    ];
    if (options.runtimeMirrorDir) {
      r2b2WinExportArgs.push("--runtime-mirror-dir", options.runtimeMirrorDir);
    } else if (hasFourVariantWinArchive && mirrorInfo && mirrorInfo.mirrorDir) {
      r2b2WinExportArgs.push("--runtime-mirror-dir", mirrorInfo.mirrorDir);
    }
    if (options.skipGodot || !requireRealWindowsExport) {
      r2b2WinExportArgs.push("--skip-godot");
    } else {
      r2b2WinExportArgs.push("--godot", godotBin, "--require-godot");
      if (winTemplatePath) {
        r2b2WinExportArgs.push("--template", winTemplatePath);
      }
    }
    const r2b2SubRes = childProcess.spawnSync(process.execPath, r2b2WinExportArgs, {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 900000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (r2b2SubRes.error) throw r2b2SubRes.error;
    assert.equal(
      r2b2SubRes.status,
      0,
      `独立脱仓 Windows 保护导出与补丁回归子套件失败 (exit=${r2b2SubRes.status}):\nSTDOUT:\n${r2b2SubRes.stdout}\nSTDERR:\n${r2b2SubRes.stderr}`,
    );
    report.r2b2StandaloneWindowsExportChecks = {
      tested: true,
      subSuitePassed: true,
      hasFourVariantWindowsArchive: hasFourVariantWinArchive,
      realWindowsExportRequired: requireRealWindowsExport,
    };

    report.ok = true;
    const sanitizedReport = sanitizeDeep(report, replacements);
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, JSON.stringify(sanitizedReport, null, 2) + "\n", "utf8");
    }
    console.log(
      `Standalone addon & toolchain regression passed (${hostPlatform}, profiles=compact+speed, godotHeadless=${report.godotHeadless.ran}).`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
