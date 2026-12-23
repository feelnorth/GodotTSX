#!/usr/bin/env node
"use strict";

// 独立发行工具链（godottsx-addon.zip + godottsx-toolchain.tar.gz）脱仓 Web H5、微信与抖音小游戏打包回归测试：
// 1) 校验工具链归档显式清单、纯净度、预处理体积及 40 位源提交指纹（无 Godot 环境也可独立执行）；
// 2) 校验解压目录 libs/godottsx 的模块解析完全隔离（仅依赖解压目录与 Node 内置模块，不回退仓库/全局依赖）；
// 3) 校验独立预编译 SDK 按需裁剪（compact / speed 真实差异、自定义业务标记、ES2019/ES5 防遮蔽全局内建类、缺失可选 AOT 时准确报错）；
// 4) 保留源码模式打包校验（输入输出目录重叠保护、外工程元数据防混用、自定义业务标记）；
// 5) 在提供 Godot 4.6.2 与静态 Web 模板归档时（支持 --godot / --require-godot 显式强跑），实机执行完整脱仓导出与三包打包、
//    逐字节解压比对、输入指纹不变性、以及缺工具/缺适配器/缺 Web 资源/混用元数据/输入输出重叠五类必败负控。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");

const { packageGodotAddon } = require("../tools/package-godot-addon/package-godot-addon.cjs");
const {
  PREPROCESSED_SHARED_SDK_MANIFESTS,
  STANDALONE_SDK_INDEX_REL_PATH,
  getRequiredStandaloneWebExportPaths,
  verifyStandaloneWebExportLayout,
} = require("../tools/package-godot-addon/standalone-web-tools.cjs");
const {
  PLATFORM_ARCHIVES,
  detectHostDesktopPlatform,
} = require("../tools/native-runtime-build-toolchain/download-runtime-binaries.cjs");
const {
  HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY,
  HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY,
  verifyToolchainHotUpdateWasmPolicy,
} = require("../tools/native-runtime-build-toolchain/package-web-runtime.cjs");
const { validateCommercialManifest } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { packageWebH5 } = require("../tools/package-web-h5/package-web-h5.cjs");

const repoRoot = path.resolve(__dirname, "..");
const CUSTOM_MARKER = "GODOTTSX_STANDALONE_DELIVERY_MARKER_R1B2_9472";
const SOURCE_MODE_MARKER = "GODOTTSX_SOURCE_MODE_DELIVERY_MARKER_R1B2_3185";
const SHADOWED_BUILTINS_PATTERN =
  /(^|[;{\r\n])\s*(?:class|function|var|let|const)\s+(Object|Array|Function|Symbol|Reflect|Proxy|Error|TypeError|ReferenceError|RangeError|SyntaxError|JSON|RegExp|WeakRef|Crypto|CryptoKey|Performance|Promise|Map|Set|Math|Date|String|Number|Boolean)\b/;

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    runtimeMirrorDir: "",
    godotBin: "",
    requireGodot: false,
    skipGodot: false,
    reportJson: "",
    version: "v0.2.0-rc.standalone-web-export",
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
    } else if (arg === "--godot" && argv[i + 1]) {
      options.godotBin = path.resolve(argv[++i]);
    } else if (arg.startsWith("--godot=")) {
      options.godotBin = path.resolve(arg.slice("--godot=".length));
    } else if (arg === "--require-godot") {
      options.requireGodot = true;
    } else if (arg === "--skip-godot") {
      options.skipGodot = true;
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

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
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
}

function listTarGzEntries(tarPath) {
  const res = childProcess.spawnSync("tar", ["-tzf", tarPath], { encoding: "utf8" });
  assert.equal(res.status, 0, `列出 tar.gz 失败：${res.stderr}`);
  return res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\.\//, ""))
    .filter((line) => line && !line.endsWith("/"));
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

function buildIsolatedEnv(rootDir) {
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

function findGodotBin(explicitBin) {
  if (explicitBin) {
    return fs.existsSync(explicitBin) ? explicitBin : "";
  }
  const candidates = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
}

function resolveWebArchivePath(options) {
  const webArchiveName = PLATFORM_ARCHIVES.web;
  const searchDirs = [options.runtimeMirrorDir, options.archiveDir].filter(Boolean);
  for (const dir of searchDirs) {
    const candidate = path.join(dir, webArchiveName);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const entries = listTarGzEntries(candidate);
      if (entries.some((entry) => path.posix.basename(entry).toLowerCase() === "web_nothreads_release.zip")) {
        return { archiveDir: dir, webArchivePath: candidate };
      }
    }
  }
  return { archiveDir: "", webArchivePath: "" };
}

function assertNoShadowedJsBuiltinsAndLoads(resourcesDir, tsRoot) {
  for (const filePath of walkFiles(resourcesDir)) {
    if (!filePath.endsWith(".js")) continue;
    const rel = path.relative(resourcesDir, filePath).replace(/\\/g, "/");
    if (rel.startsWith("godot-script-slots/")) continue;
    const source = fs.readFileSync(filePath, "utf8");
    const match = SHADOWED_BUILTINS_PATTERN.exec(source);
    assert.equal(
      match,
      null,
      `独立小游戏资源不得声明遮蔽 JS 内建类 "${match ? match[2] : ""}"：${rel}`,
    );
    assert.doesNotThrow(() => new vm.Script(source, { filename: filePath }), `独立小游戏资源语法解析失败：${rel}`);
  }

  const generatedPath = path.join(resourcesDir, "godottsx", "generated", "godot.typed.generated.js");
  const generatedSource = fs.readFileSync(generatedPath, "utf8");
  assert.ok(
    Buffer.byteLength(generatedSource, "utf8") < 400 * 1024,
    `独立裁剪后的 godot.typed.generated.js 体积过大：${Buffer.byteLength(generatedSource, "utf8")} B`,
  );
  assert.match(generatedSource, /\bclass __GodotObject\b/);
  assert.match(generatedSource, /\bexports\.Object\s*=\s*__GodotObject\b/);

  const probeScript = [
    'const assert = require("node:assert/strict");',
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const vm = require("node:vm");',
    'const { createRequire } = require("node:module");',
    "const generatedPath = process.argv[1];",
    "const tsRoot = process.argv[2];",
    'const mode = process.argv[3];',
    'let codeText = fs.readFileSync(generatedPath, "utf8");',
    'if (mode === "ES5") {',
    '  const ts = require(path.join(tsRoot, "node_modules", "typescript"));',
    "  const es5Out = ts.transpileModule(codeText, {",
    "    compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.CommonJS, allowJs: true, sourceMap: false, esModuleInterop: false },",
    "    fileName: generatedPath,",
    "    reportDiagnostics: true,",
    "  });",
    "  const es5Err = (es5Out.diagnostics || []).find((d) => d.category === ts.DiagnosticCategory.Error);",
    '  assert.equal(es5Err, undefined, es5Err ? String(es5Err.messageText) : "");',
    "  const pat = /(^|[;{\\r\\n])\\s*(?:class|function|var|let|const)\\s+(Object|Array|Function|Symbol|Reflect|Proxy|Error|TypeError|ReferenceError|RangeError|SyntaxError|JSON|RegExp|WeakRef|Crypto|CryptoKey|Performance|Promise|Map|Set|Math|Date|String|Number|Boolean)\\b/;",
    '  assert.equal(pat.exec(es5Out.outputText), null, "ES5 降级结果不得提升 var Object");',
    "  codeText = es5Out.outputText;",
    "}",
    "const mod = { exports: {} };",
    "const req = createRequire(generatedPath);",
    'const wrapped = "(function(exports, require, module, __filename, __dirname) {\\n" + codeText + "\\n})";',
    "const fn = vm.runInNewContext(wrapped, {",
    "  Object, Array, Function, Symbol, Reflect, Proxy, Error, TypeError, ReferenceError, RangeError, SyntaxError,",
    "  JSON, WeakRef, Promise, Map, Set, Math, Date, String, Number, Boolean, Int32Array, Uint8Array, globalThis, console,",
    "}, { filename: generatedPath });",
    "fn(mod.exports, req, mod, generatedPath, path.dirname(generatedPath));",
    'assert.equal(typeof mod.exports.Object, "function");',
    "assert.notEqual(mod.exports.Object, Object);",
    'assert.equal(mod.exports.Object.name, "Object");',
    "assert.equal(mod.exports.Object.typedClassId, 1000);",
    'assert.equal(typeof mod.exports.Node, "function");',
    'assert.equal(typeof mod.exports.Timer, "function");',
    'if (mode === "ES2019") {',
    '  const rootSdk = req(path.resolve(path.dirname(generatedPath), "..", "godot.js"));',
    '  assert.equal(typeof rootSdk.Object, "function", "godottsx/godot.js 必须正常导出 Godot Object");',
    '  assert.notEqual(rootSdk.Object, Object, "godottsx/godot.js 导出的 Object 不得退化为 JS Object");',
    '  assert.equal(typeof rootSdk.Node, "function", "godottsx/godot.js 必须正常导出 Node");',
    '  assert.equal(typeof rootSdk.Timer, "function", "godottsx/godot.js 必须正常导出 Timer");',
    "}",
  ].join("\n");

  for (const mode of ["ES2019", "ES5"]) {
    const res = childProcess.spawnSync(process.execPath, ["-e", probeScript, generatedPath, tsRoot, mode], {
      cwd: path.dirname(generatedPath),
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(
      res.status,
      0,
      `独立 SDK ${mode} 装载校验失败（${generatedPath}）：\n${res.stdout}\n${res.stderr}`,
    );
  }
}

function verifyStandaloneWebModuleResolution(projectDir, env) {
  const probeScript = [
    'const path = require("node:path");',
    'const root = path.resolve(process.cwd(), "libs/godottsx");',
    "const mods = [",
    '  "tools/minigame-project-config/minigame-project-config.cjs",',
    '  "tools/minigame-project-config/export-profiles-store.cjs",',
    '  "tools/package-web-h5/package-web-h5.cjs",',
    '  "tools/package-web-h5/web-h5-channels.cjs",',
    '  "tools/package-wechat-minigame/wechat-json-module-wrappers.cjs",',
    '  "tools/package-wechat-minigame/inflate-raw.cjs",',
    '  "tools/package-wechat-minigame/wechat-package-lease.cjs",',
    '  "tools/build-minigame-js-resources/build-minigame-js-resources.cjs",',
    '  "tools/build-minigame-js-resources/standalone-sdk.cjs",',
    '  "tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs",',
    '  "tools/godot-web-minigame-template/godot-web-minigame-template.cjs",',
    '  "tools/package-domestic-minigame/rpk-builder.cjs",',
    '  "tools/web-wasm-side-module-abi/audit-side-module-abi.cjs",',
    '  "tools/wechat-render-strategies/wechat-render-strategies.cjs",',
    '  "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",',
    '  "tools/minigame-ts-bundle/minigame-ts-bundle.cjs",',
    '  "tools/runtime-evidence-channel/runtime-evidence-channel.cjs",',
    '  "mini-game-host/shared-sdk/platform-registry.js",',
    '  "mini-game-host/shared-sdk/commercial-manifest.js",',
    '  "mini-game-host/shared-sdk/runtime-backend.js",',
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
  assert.equal(res.status, 0, `独立 Web/小游戏模块解析隔离探针失败：\n${res.stdout}\n${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim());
  const expectedRoot = normPath(path.join(projectDir, "libs", "godottsx"));
  const repoNorm = normPath(repoRoot);
  assert.ok(parsed.count >= 20, `独立工具链加载模块数偏少：${parsed.count}`);
  for (const modPath of parsed.loaded) {
    const normalized = normPath(modPath);
    assert.ok(
      normalized.startsWith(`${expectedRoot}/`),
      `检测到越界模块加载（必须位于 libs/godottsx 内）：${modPath}`,
    );
    assert.ok(!normalized.startsWith(`${repoNorm}/`), `检测到回退源码仓模块：${modPath}`);
  }
  return parsed.loaded;
}

function extractUniqueGodotRuntimeJsFromTemplateZip(templateZipPath) {
  assert.ok(fs.existsSync(templateZipPath), `缺少受版本管理的默认正式 Web 导出模板：${templateZipPath}`);
  const entries = readZipEntries(templateZipPath);
  const matches = entries.filter(
    (entry) => path.posix.basename(String(entry.name || "").replace(/\\/g, "/")) === "godot.js",
  );
  assert.equal(
    matches.length,
    1,
    `Web 导出模板 ZIP 必须包含唯一的 godot.js 条目（实际命中 ${matches.length} 项）：${templateZipPath}`,
  );
  assert.ok(
    Buffer.isBuffer(matches[0].data) && matches[0].data.length > 0,
    `Web 导出模板中的 godot.js 不得为空：${templateZipPath}`,
  );
  return matches[0].data;
}

function verifyPackagedEntryLoadsInChildProcess(kind, destDir, expectedClassName, env) {
  const probeScript =
    kind === "h5"
      ? [
          'const assert = require("node:assert/strict");',
          'const path = require("node:path");',
          "const expectedClass = process.argv[1];",
          'require(path.resolve("assets", "godottsx-game-bundle.js"));',
          'assert.equal(typeof globalThis.__minigameRequire, "function", "H5 包必须通过内置加载器暴露 __minigameRequire");',
          'const entry = globalThis.__minigameRequire("godottsx_minigame_js_resources/entry.js");',
          'assert.ok(entry && typeof entry === "object", "H5 业务入口返回值必须为对象");',
          'assert.ok(entry.factories && typeof entry.factories === "object", "H5 业务入口必须导出 factories");',
          'assert.equal(typeof entry.factories[expectedClass], "function", `H5 业务入口未注册类工厂：${expectedClass}`);',
          'assert.equal(typeof entry[expectedClass], "function", `H5 业务入口未导出注册类：${expectedClass}`);',
          'assert.equal(typeof entry.createGodotJsBehaviourHost, "function", "H5 业务入口缺少 createGodotJsBehaviourHost");',
          "console.log(JSON.stringify({ ok: true, kind: 'h5', factoryKeys: Object.keys(entry.factories).sort() }));",
        ].join("\n")
      : [
          'const assert = require("node:assert/strict");',
          'const path = require("node:path");',
          "const expectedClass = process.argv[1];",
          'const entry = require(path.resolve("godottsx_minigame_js_resources", "entry.js"));',
          'assert.ok(entry && typeof entry === "object", "小游戏业务入口返回值必须为对象");',
          'assert.ok(entry.factories && typeof entry.factories === "object", "小游戏业务入口必须导出 factories");',
          'assert.equal(typeof entry.factories[expectedClass], "function", `小游戏业务入口未注册类工厂：${expectedClass}`);',
          'assert.equal(typeof entry[expectedClass], "function", `小游戏业务入口未导出注册类：${expectedClass}`);',
          'assert.equal(typeof entry.createGodotJsBehaviourHost, "function", "小游戏业务入口缺少 createGodotJsBehaviourHost");',
          "console.log(JSON.stringify({ ok: true, kind: process.argv[2], factoryKeys: Object.keys(entry.factories).sort() }));",
        ].join("\n");

  const res = childProcess.spawnSync(process.execPath, ["-e", probeScript, expectedClassName, kind], {
    cwd: destDir,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  if (res.error) throw res.error;
  assert.equal(
    res.status,
    0,
    `${kind} 隔离进程加载业务入口并校验已注册类 ${expectedClassName} 失败：\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
  );
  const parsed = JSON.parse(res.stdout.trim());
  assert.equal(parsed.ok, true);
  assert.ok(Array.isArray(parsed.factoryKeys) && parsed.factoryKeys.includes(expectedClassName));
  return parsed;
}

function runSourceModeSanityCheck(tmpRoot, env) {
  const proj = path.join(tmpRoot, "00 源码模式 H5 保护检查");
  const customWebRel = "build/自定义 Web 导出";
  const customWebDir = path.join(proj, "build", "自定义 Web 导出");
  const defaultWebDir = path.join(proj, "build", "web");
  const bundleDir = path.join(proj, "bundle");
  const bundleScriptsDir = path.join(bundleDir, "scripts");
  fs.mkdirSync(customWebDir, { recursive: true });
  fs.mkdirSync(bundleScriptsDir, { recursive: true });
  fs.mkdirSync(path.join(proj, "scripts"), { recursive: true });

  const templateZipPath = path.join(repoRoot, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
  const templateGodotJsBytes = extractUniqueGodotRuntimeJsFromTemplateZip(templateZipPath);

  fs.writeFileSync(
    path.join(proj, "project.godot"),
    'config_version=5\n[application]\nconfig/name="SourceModeProbe"\nrun/main_scene="res://main.tscn"\n',
    "utf8",
  );
  fs.writeFileSync(path.join(proj, "main.tscn"), '[gd_scene format=3]\n\n[node name="Main" type="Node"]\n', "utf8");
  fs.writeFileSync(
    path.join(proj, "scripts", "SourceProbe.ts"),
    `import { GodotBehaviour, Node, gdclass } from "godottsx/godot";\n@gdclass("SourceProbe")\nexport class SourceProbe extends GodotBehaviour<Node> { marker = "${SOURCE_MODE_MARKER}"; }\n`,
    "utf8",
  );
  const compiledSourceProbeJs = [
    '"use strict";',
    'const { GodotBehaviour } = require("godottsx/godot");',
    "class SourceProbe extends GodotBehaviour {",
    `  constructor(node, context) { super(node, context); this.marker = "${SOURCE_MODE_MARKER}"; }`,
    "}",
    "module.exports = { SourceProbe };",
    "",
  ].join("\n");
  const compiledEntryJs = [
    '"use strict";',
    'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
    'const mod_0 = require("./scripts/SourceProbe.js");',
    "const registry = new GodotBehaviourRegistry();",
    'registry.register("SourceProbe", mod_0.SourceProbe);',
    "const factories = registry.factories;",
    "function createGodotJsBehaviourHost(context) { return new GodotJsBehaviourHost(factories, context); }",
    "module.exports = { factories, createGodotJsBehaviourHost, SourceProbe: factories.SourceProbe };",
    "",
  ].join("\n");
  const compiledBundleManifest =
    JSON.stringify(
      {
        name: "source-mode-probe",
        entry: "entry.js",
        buildMode: "release-single-bundle",
        modules: ["entry.js", "scripts/SourceProbe.js", "godottsx/godot.js"],
        scripts: [
          {
            className: "SourceProbe",
            baseType: "Node",
            isTool: false,
            source: "res://scripts/SourceProbe.ts",
          },
        ],
        runtimeContract: "godottsx-jsenv-v1",
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      },
      null,
      2,
    ) + "\n";
  const sourceProbeJsPath = path.join(bundleScriptsDir, "SourceProbe.js");
  const entryJsPath = path.join(bundleDir, "entry.js");
  fs.writeFileSync(sourceProbeJsPath, compiledSourceProbeJs, "utf8");
  fs.writeFileSync(entryJsPath, compiledEntryJs, "utf8");
  fs.writeFileSync(path.join(bundleDir, "godottsx.bundle.json"), compiledBundleManifest, "utf8");

  const customWasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const customPck = Buffer.from("GDPC-SOURCE-MODE-CUSTOM-WEB-DIR-PAYLOAD");
  const defaultWasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const defaultPck = Buffer.from("GDPC-SOURCE-MODE-DEFAULT-BUILD-WEB-PAYLOAD");
  fs.writeFileSync(path.join(customWebDir, "index.js"), templateGodotJsBytes);
  fs.writeFileSync(path.join(customWebDir, "index.wasm"), customWasm);
  fs.writeFileSync(path.join(customWebDir, "index.pck"), customPck);

  const mgConfigPath = path.join(proj, "godottsx.minigame.json");
  fs.writeFileSync(
    mgConfigPath,
    JSON.stringify(
      {
        schemaVersion: 1,
        projectId: "source-mode-probe",
        projectName: "source-mode-probe",
        profileName: "default",
        mainScene: "res://main.tscn",
        commercialProbe: {
          probeId: "source-mode-boot",
          event: "ready",
          handler: "SourceProbe.onReady",
          targetType: "SourceProbe",
          expectedResult: "ok",
        },
        resourceSourceDir: "bundle",
        webBuildDir: customWebRel,
        platforms: {
          wechat: { appId: "touristappid", outputDir: "build/wechatgame" },
          douyin: { appId: "tt0000000000000001", outputDir: "build/douyingame" },
        },
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  // 正控 1：仅有工程配置的自定义 webBuildDir（无 build/web），H5 必须选用配置目录且入口可加载
  const outCustomOnly = path.join(proj, "build", "source-h5-custom-only");
  const customOnlyRes = packageWebH5({
    root: repoRoot,
    projectDir: proj,
    channel: "standard",
    compression: "gz",
    zip: true,
    outputDir: outCustomOnly,
    bindingProfile: "compact",
  });
  assert.equal(customOnlyRes.ok, true);
  assert.equal(customOnlyRes.bindingProfile, "compact");
  assert.equal(Buffer.compare(zlib.gunzipSync(fs.readFileSync(path.join(outCustomOnly, "godot", "index.wasm.gz"))), customWasm), 0);
  assert.equal(Buffer.compare(zlib.gunzipSync(fs.readFileSync(path.join(outCustomOnly, "godot", "index.pck.gz"))), customPck), 0);
  verifyPackagedEntryLoadsInChildProcess("h5", outCustomOnly, "SourceProbe", env);

  // 正控 2：同时存在 build/web 与工程配置目录（两份 PCK 不同），无显式 webBuildDir 时必须选配置目录；显式 options.webBuildDir 时优先显式目录
  fs.mkdirSync(defaultWebDir, { recursive: true });
  fs.writeFileSync(path.join(defaultWebDir, "index.js"), templateGodotJsBytes);
  fs.writeFileSync(path.join(defaultWebDir, "index.wasm"), defaultWasm);
  fs.writeFileSync(path.join(defaultWebDir, "index.pck"), defaultPck);

  const outDualConfigured = path.join(proj, "build", "source-h5-dual-configured");
  packageWebH5({
    root: repoRoot,
    projectDir: proj,
    channel: "standard",
    compression: "gz",
    outputDir: outDualConfigured,
    bindingProfile: "compact",
  });
  const dualConfiguredPck = zlib.gunzipSync(fs.readFileSync(path.join(outDualConfigured, "godot", "index.pck.gz")));
  assert.equal(Buffer.compare(dualConfiguredPck, customPck), 0, "双有效 Web 目录时 H5 必须打包配置 webBuildDir 的 PCK");
  assert.notEqual(Buffer.compare(dualConfiguredPck, defaultPck), 0, "双有效 Web 目录时 H5 不得误选默认 build/web 的 PCK");

  const outExplicitOverride = path.join(proj, "build", "source-h5-explicit-override");
  packageWebH5({
    root: repoRoot,
    projectDir: proj,
    webBuildDir: defaultWebDir,
    channel: "standard",
    compression: "gz",
    outputDir: outExplicitOverride,
    bindingProfile: "compact",
  });
  assert.equal(
    Buffer.compare(zlib.gunzipSync(fs.readFileSync(path.join(outExplicitOverride, "godot", "index.pck.gz"))), defaultPck),
    0,
    "显式传入 options.webBuildDir 时必须优先于配置 webBuildDir",
  );

  // 负控 1：配置 webBuildDir 缺文件（即使 build/web 完整）时必须拒绝，不可回退到 build/web，且保留输出哨兵
  const customPckPath = path.join(customWebDir, "index.pck");
  fs.rmSync(customPckPath, { force: true });
  const outMissingConfigured = path.join(proj, "build", "source-h5-missing-configured");
  fs.mkdirSync(outMissingConfigured, { recursive: true });
  const missingSentinel = path.join(outMissingConfigured, "keep-sentinel.txt");
  fs.writeFileSync(missingSentinel, "keep-missing-configured", "utf8");
  assert.throws(
    () =>
      packageWebH5({
        root: repoRoot,
        projectDir: proj,
        channel: "standard",
        compression: "gz",
        outputDir: outMissingConfigured,
      }),
    /缺少 Godot Web 导出资源包 index\.pck/,
    "配置 webBuildDir 缺 index.pck 时必须拒绝，不可回退到 build/web",
  );
  assert.equal(fs.readFileSync(missingSentinel, "utf8"), "keep-missing-configured", "缺文件拒绝前不得清空已有输出");
  assert.equal(fs.existsSync(path.join(outMissingConfigured, "godottsx-h5-manifest.json")), false);
  fs.writeFileSync(customPckPath, customPck);

  // 负控 2：H5 输出目录与配置 webBuildDir 重叠（相同 / 祖先 / 后代），必须 fail-closed 且不得损坏任何文件
  const webSentinel = path.join(customWebDir, "index.pck");
  const webSentinelSha = sha256File(webSentinel);
  const nestedOverlapDir = path.join(customWebDir, "nested-h5-out");
  fs.mkdirSync(nestedOverlapDir, { recursive: true });
  const nestedSentinel = path.join(nestedOverlapDir, "keep-nested.txt");
  fs.writeFileSync(nestedSentinel, "keep-nested", "utf8");
  for (const overlapOut of [customWebRel, "build", `${customWebRel}/nested-h5-out`]) {
    assert.throws(
      () =>
        packageWebH5({
          root: repoRoot,
          projectDir: proj,
          channel: "standard",
          compression: "gz",
          outputDir: overlapOut,
        }),
      /输出目录不得与.*重叠/,
      `源码模式 H5 必须拒绝输出目录 ${overlapOut} 与配置 webBuildDir 重叠`,
    );
  }
  assert.equal(sha256File(webSentinel), webSentinelSha, "源码模式 H5 拒绝重叠目录时不得损坏输入文件");
  assert.equal(fs.readFileSync(nestedSentinel, "utf8"), "keep-nested", "拒绝后代重叠时不得删除既有哨兵");
  fs.rmSync(nestedOverlapDir, { recursive: true, force: true });

  // 负控 3：配置 webBuildDir 混入外工程 godottsx.web-export.json，必须 fail-closed、不覆盖元数据且不损坏已有输出哨兵
  const foreignMetaPath = path.join(customWebDir, "godottsx.web-export.json");
  const outH5 = path.join(proj, "build", "source-h5-out");
  fs.mkdirSync(outH5, { recursive: true });
  const outSentinel = path.join(outH5, "keep-sentinel.txt");
  fs.writeFileSync(outSentinel, "keep-me", "utf8");
  fs.writeFileSync(
    foreignMetaPath,
    JSON.stringify(
      {
        projectId: "another-foreign-project",
        projectConfigSha256: "f".repeat(64),
        profile: "default",
        mainScene: "res://main.tscn",
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  const foreignMetaSha = sha256File(foreignMetaPath);
  assert.throws(
    () =>
      packageWebH5({
        root: repoRoot,
        projectDir: proj,
        channel: "standard",
        compression: "gz",
        outputDir: outH5,
      }),
    /项目 ID 不匹配/,
    "源码模式 H5 必须拒绝配置目录混用外工程导出元数据",
  );
  assert.equal(sha256File(foreignMetaPath), foreignMetaSha, "拒绝异工程元数据时不得覆写已有元数据");
  assert.equal(fs.readFileSync(outSentinel, "utf8"), "keep-me", "元数据校验失败前不得清空输出目录");
  fs.rmSync(foreignMetaPath, { force: true });

  // 负控 4：编译后 bundle 缺少业务模块、零字节业务模块、缺入口时均须清理前拒绝并指出相对路径
  fs.rmSync(sourceProbeJsPath, { force: true });
  assert.throws(
    () =>
      packageWebH5({
        root: repoRoot,
        projectDir: proj,
        channel: "standard",
        compression: "gz",
        outputDir: outH5,
      }),
    /scripts\/SourceProbe\.js[\s\S]*重新构建/,
    "缺失编译后业务模块时 H5 必须指出缺失相对路径并提示重建 bundle",
  );
  assert.equal(fs.readFileSync(outSentinel, "utf8"), "keep-me", "缺失业务模块拒绝前不得清空输出目录");
  assert.equal(fs.existsSync(path.join(outH5, "godottsx-h5-manifest.json")), false);

  fs.writeFileSync(sourceProbeJsPath, "", "utf8");
  assert.throws(
    () =>
      packageWebH5({
        root: repoRoot,
        projectDir: proj,
        channel: "standard",
        compression: "gz",
        outputDir: outH5,
      }),
    /(?:0 字节|为空)[\s\S]*scripts\/SourceProbe\.js[\s\S]*重新构建/,
    "零字节业务模块时 H5 必须拒绝并指出相对路径",
  );
  assert.equal(fs.readFileSync(outSentinel, "utf8"), "keep-me", "零字节业务模块拒绝前不得清空输出目录");
  fs.writeFileSync(sourceProbeJsPath, compiledSourceProbeJs, "utf8");

  fs.rmSync(entryJsPath, { force: true });
  assert.throws(
    () =>
      packageWebH5({
        root: repoRoot,
        projectDir: proj,
        channel: "standard",
        compression: "gz",
        outputDir: outH5,
      }),
    /entry\.js[\s\S]*重新构建/,
    "缺失 bundle 入口 entry.js 时 H5 必须拒绝并指出相对路径",
  );
  assert.equal(fs.readFileSync(outSentinel, "utf8"), "keep-me", "缺失入口拒绝前不得清空输出目录");
  fs.writeFileSync(entryJsPath, compiledEntryJs, "utf8");

  // 正控 3：无 godottsx.minigame.json 的默认源码模式仍使用 build/web 并保留自定义业务标记
  const noConfigProj = path.join(tmpRoot, "00b 无配置源码模式 H5");
  const noConfigWebDir = path.join(noConfigProj, "build", "web");
  const noConfigBundleDir = path.join(noConfigProj, "bundle");
  fs.mkdirSync(noConfigWebDir, { recursive: true });
  fs.mkdirSync(noConfigBundleDir, { recursive: true });
  fs.writeFileSync(path.join(noConfigWebDir, "index.js"), templateGodotJsBytes);
  fs.writeFileSync(path.join(noConfigWebDir, "index.wasm"), defaultWasm);
  fs.writeFileSync(path.join(noConfigWebDir, "index.pck"), defaultPck);
  fs.writeFileSync(
    path.join(noConfigBundleDir, "entry.js"),
    `"use strict";\nconst g = require("godottsx/godot");\nmodule.exports = { marker: "${SOURCE_MODE_MARKER}", hasNode: typeof g.Node === "function" };\n`,
    "utf8",
  );
  const noConfigOut = path.join(noConfigProj, "build", "web-h5");
  const noConfigRes = packageWebH5({
    root: repoRoot,
    projectDir: noConfigProj,
    channel: "standard",
    compression: "gz",
    outputDir: noConfigOut,
    bindingProfile: "compact",
  });
  assert.equal(noConfigRes.ok, true);
  assert.equal(
    Buffer.compare(zlib.gunzipSync(fs.readFileSync(path.join(noConfigOut, "godot", "index.pck.gz"))), defaultPck),
    0,
    "无配置工程必须保持默认 build/web 语义",
  );
  const noConfigBundleJs = fs.readFileSync(path.join(noConfigOut, "assets", "godottsx-game-bundle.js"), "utf8");
  assert.ok(noConfigBundleJs.includes(SOURCE_MODE_MARKER), "无配置源码模式 H5 业务包必须包含自定义标记");

  return {
    ok: true,
    templateGodotJsBytes: templateGodotJsBytes.length,
    jsBundleBytes: customOnlyRes.sizes.jsBundleBytes,
    customWebDirChecksPassed: true,
    bundleIntegrityNegativeControlsPassed: true,
    noConfigFallbackPassed: true,
  };
}

function verifyPackagedMiniGameOutput(target, destDir, sourceWebDir, expectedCommit, expectedMarker) {
  assert.equal(walkFiles(destDir).some((p) => /index\.side\.wasm|godottsx_runtime\.wasm/i.test(path.basename(p))), false);
  const gameJson = JSON.parse(fs.readFileSync(path.join(destDir, "game.json"), "utf8"));
  const projectConfig = JSON.parse(fs.readFileSync(path.join(destDir, "project.config.json"), "utf8"));
  const pkgManifest = JSON.parse(fs.readFileSync(path.join(destDir, "godottsx.package.json"), "utf8"));
  assert.ok(gameJson && typeof gameJson === "object");
  assert.ok(projectConfig && typeof projectConfig === "object");
  assert.ok(pkgManifest.commercialManifest, `${target} 缺少 commercialManifest`);
  validateCommercialManifest(pkgManifest.commercialManifest);
  assert.equal(pkgManifest.wasmPackagingMode, "static-single-wasm");
  assert.equal(pkgManifest.commercialManifest.godot.dispatcher.sourceAudit.sourceCommit, expectedCommit);
  assert.equal(pkgManifest.commercialManifest.typescript.scriptSlotsIncluded, true);
  assert.equal(pkgManifest.commercialManifest.typescript.businessOwner, "typescript");

  const resourcesDir = path.join(destDir, "godottsx_minigame_js_resources");
  const jsFiles = walkFiles(resourcesDir).filter((filePath) => filePath.endsWith(".js"));
  assert.ok(
    jsFiles.some((filePath) => fs.readFileSync(filePath, "utf8").includes(expectedMarker)),
    `${target} 最终包未找到自定义业务标记 ${expectedMarker}`,
  );
  const gameJs = fs.readFileSync(path.join(destDir, "game.js"), "utf8");
  assert.doesNotThrow(() => new vm.Script(gameJs, { filename: path.join(destDir, "game.js") }));
  assert.ok(fs.statSync(path.join(destDir, "godot", "index.js")).size > 0);

  const rawPck = zlib.inflateRawSync(fs.readFileSync(path.join(destDir, "godot-pack", "index.pck.deflate.bin.txt")));
  assert.equal(
    Buffer.compare(rawPck, fs.readFileSync(path.join(sourceWebDir, "index.pck"))),
    0,
    `${target} deflate PCK 解压字节与项目导出不一致`,
  );
  const rawWasm = zlib.brotliDecompressSync(fs.readFileSync(path.join(destDir, "godot", "index.wasm.br")));
  assert.equal(
    Buffer.compare(rawWasm, fs.readFileSync(path.join(sourceWebDir, "index.wasm"))),
    0,
    `${target} Brotli WASM 解压字节与项目导出不一致`,
  );
  return {
    manifestBytes: fs.statSync(path.join(destDir, "godottsx.package.json")).size,
    wasmBrBytes: fs.statSync(path.join(destDir, "godot", "index.wasm.br")).size,
    pckDeflateBytes: fs.statSync(path.join(destDir, "godot-pack", "index.pck.deflate.bin.txt")).size,
    typedSdkBytes: fs.statSync(path.join(resourcesDir, "godottsx", "generated", "godot.typed.generated.js")).size,
  };
}

function verifyPackagedH5Output(destDir, sourceWebDir, expectedMarker, expectedProfile) {
  assert.equal(walkFiles(destDir).some((p) => /index\.side\.wasm|godottsx_runtime\.wasm/i.test(path.basename(p))), false);
  const manifest = JSON.parse(fs.readFileSync(path.join(destDir, "godottsx-h5-manifest.json"), "utf8"));
  assert.equal(manifest.staticSingleWasm, true);
  assert.equal(manifest.zeroEvalBundle, true);
  assert.equal(manifest.strictCspZeroInline, true);
  assert.equal(manifest.channel, "standard");
  assert.equal(manifest.compression, "gz");
  assert.equal(manifest.bindingProfile, expectedProfile);

  const bundleJs = fs.readFileSync(path.join(destDir, "assets", "godottsx-game-bundle.js"), "utf8");
  assert.ok(bundleJs.includes(expectedMarker), `H5 业务包未找到自定义业务标记 ${expectedMarker}`);
  assert.equal(/\bnew Function\s*\(/.test(bundleJs), false, "H5 业务包不得包含 new Function");
  assert.ok(Buffer.byteLength(bundleJs, "utf8") < 2 * 1024 * 1024, "H5 业务包体应保持裁剪状态");

  for (const rel of ["index.html", "godot/index.js", "assets/boot-h5.js", "assets/h5-shell.css", "assets/h5-config.js"]) {
    assert.ok(fs.statSync(path.join(destDir, rel)).size > 0, `H5 包缺少 ${rel}`);
  }
  const wasmGz = fs.readFileSync(path.join(destDir, "godot", "index.wasm.gz"));
  const pckGz = fs.readFileSync(path.join(destDir, "godot", "index.pck.gz"));
  assert.equal(Buffer.compare(zlib.gunzipSync(wasmGz), fs.readFileSync(path.join(sourceWebDir, "index.wasm"))), 0);
  assert.equal(Buffer.compare(zlib.gunzipSync(pckGz), fs.readFileSync(path.join(sourceWebDir, "index.pck"))), 0);

  const zipPath = path.join(destDir, "dist", "godottsx-web-h5-standard.zip");
  const zipEntries = readZipEntries(zipPath);
  const byName = new Map(zipEntries.map((entry) => [entry.name, entry.data]));
  assert.equal(Buffer.compare(byName.get("index.html"), fs.readFileSync(path.join(destDir, "index.html"))), 0);
  assert.equal(Buffer.compare(byName.get("godot/index.wasm.gz"), wasmGz), 0);
  assert.equal(Buffer.compare(byName.get("godot/index.pck.gz"), pckGz), 0);
  return {
    jsBundleBytes: manifest.sizes.jsBundleBytes,
    zipBytes: fs.statSync(zipPath).size,
    wasmGzBytes: wasmGz.length,
    pckGzBytes: pckGz.length,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r1b2 脱仓导出 "));
  const replacements = [
    [tmpRoot, "<STANDALONE_WEB_EXPORT_TEMP>"],
    [repoRoot, "<REPO_ROOT>"],
  ];

  const report = {
    ok: false,
    hostPlatform,
    nodeVersion: process.version,
    archiveChecks: {},
    moduleResolutionIsolation: {},
    standaloneSdkSlimChecks: {},
    sourceModeCheck: {},
    realGodotPackaging: { ran: false },
    negativeControls: {},
  };

  try {
    // 1. 准备或复用发行包，并执行归档内容与纯净度检查（无 Godot 必跑）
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

    const toolchainEntries = listTarGzEntries(toolchainTarPath);
    const entrySet = new Set(toolchainEntries);
    for (const rel of getRequiredStandaloneWebExportPaths()) {
      assert.ok(entrySet.has(`libs/godottsx/${rel}`), `工具链归档缺少独立打包必需文件：${rel}`);
    }
    assert.ok(!toolchainEntries.some((entry) => /(^|\/)(js-core|tests|godot-js-bridge-demo|\.git)(\/|$)/.test(entry)));
    assert.ok(!toolchainEntries.some((entry) => /(godot-typed-abi\.manifest\.json|wx-mock\.js|tt-mock\.js|douyin-host\/game\.js)$/i.test(entry)));
    assert.ok(
      !toolchainEntries.some(
        (entry) =>
          /\.(dll|so|dylib|key|pem)$/i.test(entry) ||
          (/\.wasm$/i.test(entry) && entry !== HOTUPDATE_TOOLCHAIN_WASM_COMPILER_ENTRY) ||
          (/\.wasm\.(?:br|gz)$/i.test(entry) && entry !== HOTUPDATE_TOOLCHAIN_WASM_VM_BR_ENTRY),
      ),
      "工具链归档除受控热更新编译器与压缩 VM 两个精确路径外，不得包含其他原生运行库、WASM 或密钥",
    );
    assert.ok(!toolchainEntries.some((entry) => /web_nothreads_release|export_templates\//i.test(entry)));
    assert.ok(!toolchainEntries.some((entry) => /build-hotupdate-wasm-vm\.cjs$/i.test(entry)));
    const hotUpdatePolicy = verifyToolchainHotUpdateWasmPolicy(toolchainTarPath, {
      requireHotUpdateAssets: true,
      repoRoot,
    });
    assert.equal(hotUpdatePolicy.mode, "hotupdate-verified");

    // 2. 解压独立工具链并校验目录布局、清单脱敏、预处理体积与模块解析隔离（无 Godot 必跑）
    const env = buildIsolatedEnv(path.join(tmpRoot, "隔离环境 env"));
    const isoProj = path.join(tmpRoot, "01 独立依赖隔离项目 iso");
    fs.mkdirSync(isoProj, { recursive: true });
    extractZipToDir(addonZipPath, isoProj);
    extractTarGzToDir(toolchainTarPath, isoProj);

    const toolchainRoot = path.join(isoProj, "libs", "godottsx");
    const layout = verifyStandaloneWebExportLayout(toolchainRoot);
    assert.equal(layout.ok, true, `解压目录缺少独立打包文件：${layout.missing.join(", ")}`);

    const manifestRaw = fs.readFileSync(path.join(toolchainRoot, "prebuilt", "toolchain-manifest.json"), "utf8");
    assert.ok(!/[A-Za-z]:\\/.test(manifestRaw), "toolchain-manifest.json 不得包含开发机盘符路径");
    const toolchainManifest = JSON.parse(manifestRaw);
    assert.match(String(toolchainManifest.gitCommit || ""), /^[0-9a-f]{40}$/, "toolchain-manifest.json 必须包含 40 位源提交指纹");
    assert.ok(toolchainManifest.webExportTools && toolchainManifest.webExportTools.totalFileCount > 100);

    const typedModelSize = fs.statSync(path.join(toolchainRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[0])).size;
    const fullApiSize = fs.statSync(path.join(toolchainRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[1])).size;
    const sdkIndexSize = fs.statSync(path.join(toolchainRoot, STANDALONE_SDK_INDEX_REL_PATH)).size;
    assert.ok(typedModelSize > 1000 && typedModelSize < 512 * 1024, `预处理对象模型清单体积异常：${typedModelSize}`);
    assert.ok(fullApiSize > 0 && fullApiSize < 1024, `预处理全量 ABI 清单体积异常：${fullApiSize}`);
    assert.ok(sdkIndexSize > 1000 && sdkIndexSize < 512 * 1024, `独立 SDK 裁剪索引体积异常：${sdkIndexSize}`);

    report.archiveChecks = {
      toolchainBytes: fs.statSync(toolchainTarPath).size,
      toolchainSha256: sha256File(toolchainTarPath),
      toolchainEntryCount: toolchainEntries.length,
      gitCommit: toolchainManifest.gitCommit,
      preprocessedTypedModelBytes: typedModelSize,
      preprocessedFullApiBytes: fullApiSize,
      standaloneSdkIndexBytes: sdkIndexSize,
    };

    const loadedModules = verifyStandaloneWebModuleResolution(isoProj, env);
    report.moduleResolutionIsolation = {
      loadedCount: loadedModules.length,
      allUnderUnpackedToolchain: true,
    };

    // 3. 独立 SDK 裁剪、compact/speed 真实差异、ES2019/ES5 防遮蔽与可选 AOT 负控（无 Godot 必跑）
    const slimProj = path.join(tmpRoot, "02 独立 SDK 裁剪验证");
    fs.mkdirSync(path.join(slimProj, "scripts"), { recursive: true });
    extractZipToDir(addonZipPath, slimProj);
    extractTarGzToDir(toolchainTarPath, slimProj);
    fs.writeFileSync(
      path.join(slimProj, "project.godot"),
      'config_version=5\n[application]\nconfig/name="SlimProbe"\nrun/main_scene="res://main.tscn"\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(slimProj, "scripts", "CustomMarkerBehaviour.ts"),
      [
        'import { GodotBehaviour, Node, Timer, gdclass, listenSignal } from "godottsx/godot";',
        '@gdclass({ name: "CustomMarkerBehaviour", base: "Node" })',
        "export class CustomMarkerBehaviour extends GodotBehaviour<Node> {",
        `  readonly marker = "${CUSTOM_MARKER}";`,
        "  bind(timer: Timer): void {",
        '    listenSignal(timer, "timeout", () => { console.log(this.marker); });',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    runUnpackedCli(slimProj, ["init", "--profile", "compact", "--project", slimProj], env, true);
    runUnpackedCli(slimProj, ["bundle", "--release", "--project", slimProj], env, true);

    const unpackedBuilder = require(path.join(
      slimProj,
      "libs",
      "godottsx",
      "tools",
      "build-minigame-js-resources",
      "build-minigame-js-resources.cjs",
    ));
    const slimOutByProfile = {};
    for (const profile of ["compact", "speed"]) {
      const outDir = path.join(slimProj, "build", `slim-${profile}`);
      const res = unpackedBuilder.buildMiniGameJsResources({
        root: path.join(slimProj, "libs", "godottsx"),
        projectDir: slimProj,
        sourceDir: path.join(slimProj, "bundle"),
        outputDir: outDir,
        bindingProfile: profile,
        commercial: true,
        slimMiniGameGeneratedSdk: true,
      });
      assert.equal(res.bindingProfile, profile);
      assert.ok(Array.isArray(res.referencedClasses) && res.referencedClasses.includes("Timer"));
      assertNoShadowedJsBuiltinsAndLoads(outDir, path.join(slimProj, "libs", "godottsx"));
      const userJsFiles = walkFiles(outDir).filter((filePath) => {
        const rel = path.relative(outDir, filePath).replace(/\\/g, "/");
        return filePath.endsWith(".js") && !rel.startsWith("godottsx/") && !rel.startsWith("node_modules/");
      });
      assert.ok(
        userJsFiles.some((filePath) => fs.readFileSync(filePath, "utf8").includes(CUSTOM_MARKER)),
        `${profile} 独立裁剪产物缺少自定义业务标记`,
      );
      const typedSdk = fs.readFileSync(path.join(outDir, "godottsx", "generated", "godot.typed.generated.js"), "utf8");
      if (profile === "speed") {
        assert.match(typedSdk, /bindSpeedDirectNativeTypedConstructors/);
      } else {
        assert.doesNotMatch(typedSdk, /bindSpeedDirectNativeTypedConstructors/);
      }
      slimOutByProfile[profile] = {
        typedSdkBytes: Buffer.byteLength(typedSdk, "utf8"),
        referencedClassCount: res.referencedClasses.length,
        hasSpeedDirectCtors: /bindSpeedDirectNativeTypedConstructors/.test(typedSdk),
      };
    }

    // 显式 AOT 源在不含 tools/godottsx-aot 的独立工具链上必须准确报错，严禁伪造 AOT 成功
    const aotSrcDir = path.join(slimProj, "aot-probe-src");
    fs.mkdirSync(aotSrcDir, { recursive: true });
    fs.writeFileSync(path.join(aotSrcDir, "kernel.aot.ts"), "export function sum(n: number): number { return n; }\n", "utf8");
    fs.writeFileSync(path.join(aotSrcDir, "entry.js"), "module.exports = {};\n", "utf8");
    assert.throws(
      () =>
        unpackedBuilder.buildMiniGameJsResources({
          root: path.join(slimProj, "libs", "godottsx"),
          projectDir: slimProj,
          sourceDir: aotSrcDir,
          outputDir: path.join(slimProj, "build", "aot-probe-out"),
          bindingProfile: "compact",
          commercial: true,
          slimMiniGameGeneratedSdk: true,
        }),
      /未包含可选 AOT Wasm 编译器/,
      "独立工具链缺失可选 AOT 模块时必须明确报错",
    );

    report.standaloneSdkSlimChecks = {
      ...slimOutByProfile,
      missingOptionalAotRejected: true,
    };

    // 4. 源码模式保护与打包回归（保留源码模式，不依赖未跟踪示例 build/web）
    report.sourceModeCheck = runSourceModeSanityCheck(tmpRoot, env);

    // 5. 实机 Godot 4.6.2 脱仓导出 + H5/微信/抖音三包真实打包 + 负控（支持 --godot / --require-godot 显式强跑）
    const godotBin = options.skipGodot ? "" : findGodotBin(options.godotBin);
    const { archiveDir: resolvedMirrorDir, webArchivePath } = resolveWebArchivePath(options);
    if (options.requireGodot) {
      assert.ok(godotBin, "已指定 --require-godot，但未找到可用的 Godot 4.6.2 可执行文件。");
      assert.ok(webArchivePath, "已指定 --require-godot，但未在归档或镜像目录找到含静态 Web 模板的 godottsx-runtime-web-wasm.tar.gz。");
    }

    if (godotBin && webArchivePath) {
      const cacheVersionDir = path.join(env.GODOTTSX_CACHE_DIR, options.version);
      fs.mkdirSync(cacheVersionDir, { recursive: true });
      const webArchiveName = PLATFORM_ARCHIVES.web;
      const hostArchiveName = PLATFORM_ARCHIVES[hostPlatform];
      const hostArchiveCandidate = hostArchiveName ? path.join(resolvedMirrorDir, hostArchiveName) : "";
      const hasHostArchive = Boolean(hostArchiveCandidate && fs.existsSync(hostArchiveCandidate));
      const cachedFiles = [webArchiveName];
      fs.copyFileSync(webArchivePath, path.join(cacheVersionDir, webArchiveName));
      if (hasHostArchive) {
        fs.copyFileSync(hostArchiveCandidate, path.join(cacheVersionDir, hostArchiveName));
        cachedFiles.push(hostArchiveName);
      }
      const sumsLines = cachedFiles.map((name) => `${sha256File(path.join(cacheVersionDir, name))}  ${name}`);
      fs.writeFileSync(path.join(cacheVersionDir, "SHA256SUMS.txt"), `${sumsLines.join("\n")}\n`, "utf8");

      const realProj = path.join(tmpRoot, "03 实机脱仓三包交付 Delivery Probe");
      fs.mkdirSync(path.join(realProj, "scripts"), { recursive: true });
      extractZipToDir(addonZipPath, realProj);
      extractTarGzToDir(toolchainTarPath, realProj);
      fs.writeFileSync(
        path.join(realProj, "project.godot"),
        'config_version=5\n[application]\nconfig/name="StandaloneDeliveryProbe"\nrun/main_scene="res://main.tscn"\n',
        "utf8",
      );
      fs.writeFileSync(path.join(realProj, "main.tscn"), '[gd_scene format=3]\n\n[node name="Main" type="Node"]\n', "utf8");
      fs.writeFileSync(
        path.join(realProj, "scripts", "CustomDeliveryMarker.ts"),
        [
          'import { GodotBehaviour, Node, Timer, gdclass, gdexport, listenSignal } from "godottsx/godot";',
          '@gdclass({ name: "CustomDeliveryMarker", base: "Node" })',
          "export class CustomDeliveryMarker extends GodotBehaviour<Node> {",
          '  @gdexport("string")',
          `  deliveryMarker = "${CUSTOM_MARKER}";`,
          "  _ready(): void {",
          "    const timer = new Timer();",
          '    listenSignal(timer, "timeout", () => console.log(this.deliveryMarker));',
          "  }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );

      const installPlatforms = hasHostArchive ? `${hostPlatform},web` : "web";
      const installRun = runUnpackedCli(
        realProj,
        [
          "install-runtime",
          "--project",
          realProj,
          "--from-editor",
          "--platforms",
          installPlatforms,
          "--with-starter",
          "--profile",
          "compact",
          "--version",
          options.version,
          "--base-url",
          "http://127.0.0.1:1",
        ],
        env,
        true,
      );
      const installJson = JSON.parse(installRun.stdout.trim());
      assert.equal(installJson.ok, true);
      if (hasHostArchive) {
        assert.equal(installJson.doctor.ready, true, "安装宿主与 Web 运行库后 doctor.ready 必须为 true");
      }
      assert.equal(installJson.doctor.installedRuntimes.web.staticTemplateInstalled, true);

      runUnpackedCli(realProj, ["bundle", "--project", realProj, "--release"], env, true);
      const bundledUserJsFiles = walkFiles(path.join(realProj, "bundle")).filter((filePath) => {
        const rel = path.relative(path.join(realProj, "bundle"), filePath).replace(/\\/g, "/");
        return filePath.endsWith(".js") && !rel.startsWith("godottsx/") && !rel.startsWith("node_modules/");
      });
      assert.ok(
        bundledUserJsFiles.some((filePath) => fs.readFileSync(filePath, "utf8").includes(CUSTOM_MARKER)),
        "bundle --release 输出未包含自定义业务标记",
      );

      const webBuildDir = path.join(realProj, "build", "web");
      fs.mkdirSync(webBuildDir, { recursive: true });
      for (const stepArgs of [
        ["--headless", "--path", realProj, "--import", "--quit"],
        ["--headless", "--path", realProj, "--export-release", "Web", "build/web/index.html"],
      ]) {
        const gdRes = childProcess.spawnSync(godotBin, stepArgs, {
          cwd: realProj,
          env,
          encoding: "utf8",
          timeout: 180000,
        });
        if (gdRes.error) throw gdRes.error;
        assert.equal(gdRes.status, 0, `Godot 命令失败：${stepArgs.join(" ")}\n${gdRes.stdout}\n${gdRes.stderr}`);
        const errLines = `${gdRes.stdout}\n${gdRes.stderr}`.split(/\r?\n/).filter((line) => line.includes("ERROR:"));
        assert.deepEqual(errLines, [], `Godot 导出出现 ERROR：${errLines.slice(0, 3).join(" | ")}`);
      }

      const stableFiles = [
        path.join(realProj, "export_presets.cfg"),
        path.join(realProj, "project.godot"),
        path.join(realProj, "godottsx.minigame.json"),
        path.join(realProj, "scripts", "CustomDeliveryMarker.ts"),
        path.join(realProj, "bundle", "entry.js"),
        path.join(webBuildDir, "index.js"),
        path.join(webBuildDir, "index.wasm"),
        path.join(webBuildDir, "index.pck"),
        path.join(webBuildDir, "index.html"),
      ];
      const initialHashes = stableFiles.map((filePath) => sha256File(filePath));
      const assertInputsUnchanged = (stageLabel) => {
        for (let idx = 0; idx < stableFiles.length; idx += 1) {
          assert.equal(
            sha256File(stableFiles[idx]),
            initialHashes[idx],
            `${stageLabel} 阶段意外修改了输入文件：${path.relative(realProj, stableFiles[idx])}`,
          );
        }
      };

      const h5Out = path.join(realProj, "build", "out-h5-compact");
      const wechatOut = path.join(realProj, "build", "out-wechat-compact");
      const douyinOut = path.join(realProj, "build", "out-douyin-compact");

      runUnpackedCli(
        realProj,
        ["export-web-h5", "--channel", "standard", "--compression", "gz", "--zip", "--project", realProj, "--out", h5Out],
        env,
        true,
      );
      const h5Stats = verifyPackagedH5Output(h5Out, webBuildDir, CUSTOM_MARKER, "compact");
      const h5EntryLoad = verifyPackagedEntryLoadsInChildProcess("h5", h5Out, "CustomDeliveryMarker", env);
      assertInputsUnchanged("export-web-h5(compact)");

      runUnpackedCli(realProj, ["export-minigame", "--platform", "wechat", "--project", realProj, "--out", wechatOut], env, true);
      const wechatStats = verifyPackagedMiniGameOutput("wechat", wechatOut, webBuildDir, toolchainManifest.gitCommit, CUSTOM_MARKER);
      assertNoShadowedJsBuiltinsAndLoads(path.join(wechatOut, "godottsx_minigame_js_resources"), path.join(realProj, "libs", "godottsx"));
      const wechatEntryLoad = verifyPackagedEntryLoadsInChildProcess("wechat", wechatOut, "CustomDeliveryMarker", env);
      assertInputsUnchanged("export-minigame(wechat,compact)");

      runUnpackedCli(realProj, ["export-minigame", "--platform", "douyin", "--project", realProj, "--out", douyinOut], env, true);
      const douyinStats = verifyPackagedMiniGameOutput("douyin", douyinOut, webBuildDir, toolchainManifest.gitCommit, CUSTOM_MARKER);
      assertNoShadowedJsBuiltinsAndLoads(path.join(douyinOut, "godottsx_minigame_js_resources"), path.join(realProj, "libs", "godottsx"));
      const douyinEntryLoad = verifyPackagedEntryLoadsInChildProcess("douyin", douyinOut, "CustomDeliveryMarker", env);
      assertInputsUnchanged("export-minigame(douyin,compact)");

      // speed 档位传递校验
      const h5SpeedOut = path.join(realProj, "build", "out-h5-speed");
      const wechatSpeedOut = path.join(realProj, "build", "out-wechat-speed");
      runUnpackedCli(
        realProj,
        [
          "export-web-h5",
          "--channel",
          "standard",
          "--compression",
          "gz",
          "--zip",
          "--profile",
          "speed",
          "--project",
          realProj,
          "--out",
          h5SpeedOut,
        ],
        env,
        true,
      );
      verifyPackagedH5Output(h5SpeedOut, webBuildDir, CUSTOM_MARKER, "speed");
      runUnpackedCli(
        realProj,
        ["export-minigame", "--platform", "wechat", "--profile", "speed", "--project", realProj, "--out", wechatSpeedOut],
        env,
        true,
      );
      verifyPackagedMiniGameOutput("wechat", wechatSpeedOut, webBuildDir, toolchainManifest.gitCommit, CUSTOM_MARKER);
      const wechatSpeedResManifest = JSON.parse(
        fs.readFileSync(path.join(wechatSpeedOut, "godottsx_minigame_js_resources", "godottsx.minigame-resources.json"), "utf8"),
      );
      assert.equal(wechatSpeedResManifest.bindingProfile, "speed");
      assert.match(
        fs.readFileSync(path.join(wechatSpeedOut, "godottsx_minigame_js_resources", "godottsx", "generated", "godot.typed.generated.js"), "utf8"),
        /bindSpeedDirectNativeTypedConstructors/,
      );
      assertInputsUnchanged("speed-profile-propagation");

      // 6. 实机脱仓负控（在隔离克隆目录内执行，绝不污染真实项目）
      const runNegativeClone = (label, fn) => {
        const cloneDir = path.join(tmpRoot, `04 负控 ${label}`);
        fs.cpSync(realProj, cloneDir, {
          recursive: true,
          filter: (src) => {
            const rel = path.relative(realProj, src).replace(/\\/g, "/");
            return !/^build\/out-/.test(rel);
          },
        });
        fn(cloneDir);
      };

      // 负控 A：缺必要工具或适配器
      runNegativeClone("缺适配器与工具", (cloneDir) => {
        fs.rmSync(path.join(cloneDir, "libs", "godottsx", "wechat-host", "wechat-godot-adapter.js"), { force: true });
        const wxFail = runUnpackedCli(
          cloneDir,
          ["export-minigame", "--platform", "wechat", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-wx")],
          env,
          false,
        );
        assert.notEqual(wxFail.exitCode, 0, "缺微信适配器时必须失败");
        assert.match(`${wxFail.stdout}\n${wxFail.stderr}`, /缺少微信 Godot 适配器|缺少文件/);

        fs.rmSync(path.join(cloneDir, "libs", "godottsx", "wechat-host", "godottsx-minigame-compat.js"), { force: true });
        const h5Fail = runUnpackedCli(
          cloneDir,
          ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-h5")],
          env,
          false,
        );
        assert.notEqual(h5Fail.exitCode, 0, "缺 H5 兼容桥时必须失败");
        assert.match(`${h5Fail.stdout}\n${h5Fail.stderr}`, /兼容桥|缺少/);
      });

      // 负控 B：缺 Web 导出资源
      runNegativeClone("缺Web资源", (cloneDir) => {
        fs.rmSync(path.join(cloneDir, "build", "web", "index.wasm"), { force: true });
        for (const [label, args] of [
          ["h5", ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-h5")]],
          ["wechat", ["export-minigame", "--platform", "wechat", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-wx")]],
          ["douyin", ["export-minigame", "--platform", "douyin", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-dy")]],
        ]) {
          const outTarget = args[args.length - 1];
          fs.mkdirSync(outTarget, { recursive: true });
          const sentinel = path.join(outTarget, "sentinel.txt");
          fs.writeFileSync(sentinel, label, "utf8");
          const failRes = runUnpackedCli(cloneDir, args, env, false);
          assert.notEqual(failRes.exitCode, 0, `${label} 缺 index.wasm 时必须失败`);
          assert.equal(fs.readFileSync(sentinel, "utf8"), label, `${label} 缺资源报错前不得删除输出哨兵`);
        }
      });

      // 负控 C：混用外工程 godottsx.web-export.json 元数据
      runNegativeClone("混用外工程元数据", (cloneDir) => {
        const metaPath = path.join(cloneDir, "build", "web", "godottsx.web-export.json");
        const foreignText =
          JSON.stringify(
            {
              projectId: "foreign-mixed-project",
              projectConfigSha256: "e".repeat(64),
              profile: "foreign-profile",
              mainScene: "res://foreign_main.tscn",
            },
            null,
            2,
          ) + "\n";
        fs.writeFileSync(metaPath, foreignText, "utf8");
        const foreignSha = sha256File(metaPath);
        for (const [label, args] of [
          ["h5", ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-h5")]],
          ["wechat", ["export-minigame", "--platform", "wechat", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-wx")]],
          ["douyin", ["export-minigame", "--platform", "douyin", "--project", cloneDir, "--out", path.join(cloneDir, "build", "neg-dy")]],
        ]) {
          const outTarget = args[args.length - 1];
          fs.mkdirSync(outTarget, { recursive: true });
          const sentinel = path.join(outTarget, "sentinel.txt");
          fs.writeFileSync(sentinel, label, "utf8");
          const failRes = runUnpackedCli(cloneDir, args, env, false);
          assert.notEqual(failRes.exitCode, 0, `${label} 混用外工程元数据时必须失败`);
          assert.match(`${failRes.stdout}\n${failRes.stderr}`, /项目 ID 不匹配/, `${label} 必须准确报项目 ID 不匹配`);
          assert.equal(sha256File(metaPath), foreignSha, `${label} 不得覆盖已有外工程元数据以规避校验`);
          assert.equal(fs.readFileSync(sentinel, "utf8"), label, `${label} 混用元数据拒绝前不得清空输出目录`);
        }
      });

      // 负控 D：输入输出、工具链与项目根目录重叠
      runNegativeClone("目录重叠保护", (cloneDir) => {
        const sentinels = [
          [path.join(cloneDir, "build", "web", "index.wasm"), sha256File(path.join(cloneDir, "build", "web", "index.wasm"))],
          [path.join(cloneDir, "bundle", "entry.js"), sha256File(path.join(cloneDir, "bundle", "entry.js"))],
          [path.join(cloneDir, "libs", "godottsx", "prebuilt", "toolchain-manifest.json"), sha256File(path.join(cloneDir, "libs", "godottsx", "prebuilt", "toolchain-manifest.json"))],
          [path.join(cloneDir, "project.godot"), sha256File(path.join(cloneDir, "project.godot"))],
        ];
        for (const overlapOut of ["build/web", "bundle", "libs/godottsx", "."]) {
          const h5Overlap = runUnpackedCli(
            cloneDir,
            ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", overlapOut],
            env,
            false,
          );
          assert.notEqual(h5Overlap.exitCode, 0, `H5 输出目录 ${overlapOut} 重叠时必须失败`);
          assert.match(`${h5Overlap.stdout}\n${h5Overlap.stderr}`, /输出目录不得与.*重叠/);
        }
        for (const platform of ["wechat", "douyin"]) {
          const mgOverlap = runUnpackedCli(
            cloneDir,
            ["export-minigame", "--platform", platform, "--project", cloneDir, "--out", "build/web"],
            env,
            false,
          );
          assert.notEqual(mgOverlap.exitCode, 0, `${platform} 输出目录 build/web 重叠时必须失败`);
          assert.match(`${mgOverlap.stdout}\n${mgOverlap.stderr}`, /输出目录不得与.*重叠/);
        }
        for (const [sentinelPath, expectedHash] of sentinels) {
          assert.equal(sha256File(sentinelPath), expectedHash, `目录重叠负控后输入/工具链文件损坏：${path.relative(cloneDir, sentinelPath)}`);
        }
      });

      // 负控 E + 正控：真实 Godot 导出的自定义 webBuildDir 一致性（双目录不同 PCK / 独有自定义目录 / 指定目录缺文件不回退 / 异工程元数据 / 重叠保护）
      runNegativeClone("自定义Web输入一致性", (cloneDir) => {
        const customWebRel = "build/自定义 Web";
        const customWebDir = path.join(cloneDir, "build", "自定义 Web");
        const defaultWebDir = path.join(cloneDir, "build", "web");
        fs.mkdirSync(customWebDir, { recursive: true });
        fs.writeFileSync(
          path.join(cloneDir, "main.tscn"),
          '[gd_scene format=3]\n\n[node name="MainCustomWebDirVariant" type="Node"]\n',
          "utf8",
        );
        const gdExportCustom = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", cloneDir, "--export-release", "Web", `${customWebRel}/index.html`],
          { cwd: cloneDir, env, encoding: "utf8", timeout: 180000 },
        );
        if (gdExportCustom.error) throw gdExportCustom.error;
        assert.equal(gdExportCustom.status, 0, `自定义 webBuildDir 实机导出失败：\n${gdExportCustom.stdout}\n${gdExportCustom.stderr}`);
        const customPckSha = sha256File(path.join(customWebDir, "index.pck"));
        const defaultPckSha = sha256File(path.join(defaultWebDir, "index.pck"));
        assert.notEqual(customPckSha, defaultPckSha, "自定义目录与默认 build/web 的 PCK 必须内容不同才能证明选对输入");

        const mgPath = path.join(cloneDir, "godottsx.minigame.json");
        const mgDoc = JSON.parse(fs.readFileSync(mgPath, "utf8"));
        mgDoc.webBuildDir = customWebRel;
        fs.writeFileSync(mgPath, `${JSON.stringify(mgDoc, null, 2)}\n`, "utf8");

        const dualH5Out = path.join(cloneDir, "build", "custom-dual-h5");
        const dualWxOut = path.join(cloneDir, "build", "custom-dual-wx");
        const dualDyOut = path.join(cloneDir, "build", "custom-dual-dy");
        runUnpackedCli(
          cloneDir,
          ["export-web-h5", "--channel", "standard", "--compression", "gz", "--zip", "--project", cloneDir, "--out", dualH5Out],
          env,
          true,
        );
        verifyPackagedH5Output(dualH5Out, customWebDir, CUSTOM_MARKER, "compact");
        verifyPackagedEntryLoadsInChildProcess("h5", dualH5Out, "CustomDeliveryMarker", env);

        runUnpackedCli(cloneDir, ["export-minigame", "--platform", "wechat", "--project", cloneDir, "--out", dualWxOut], env, true);
        verifyPackagedMiniGameOutput("wechat", dualWxOut, customWebDir, toolchainManifest.gitCommit, CUSTOM_MARKER);
        verifyPackagedEntryLoadsInChildProcess("wechat", dualWxOut, "CustomDeliveryMarker", env);

        runUnpackedCli(cloneDir, ["export-minigame", "--platform", "douyin", "--project", cloneDir, "--out", dualDyOut], env, true);
        verifyPackagedMiniGameOutput("douyin", dualDyOut, customWebDir, toolchainManifest.gitCommit, CUSTOM_MARKER);
        verifyPackagedEntryLoadsInChildProcess("douyin", dualDyOut, "CustomDeliveryMarker", env);

        // 仅存在自定义目录（移除 build/web）时 H5 仍可成功打包并加载业务入口
        const defaultBackupDir = path.join(cloneDir, "_default_web_backup");
        fs.renameSync(defaultWebDir, defaultBackupDir);
        const onlyCustomH5Out = path.join(cloneDir, "build", "custom-only-h5");
        runUnpackedCli(
          cloneDir,
          ["export-web-h5", "--channel", "standard", "--compression", "gz", "--zip", "--project", cloneDir, "--out", onlyCustomH5Out],
          env,
          true,
        );
        verifyPackagedH5Output(onlyCustomH5Out, customWebDir, CUSTOM_MARKER, "compact");
        verifyPackagedEntryLoadsInChildProcess("h5", onlyCustomH5Out, "CustomDeliveryMarker", env);
        fs.renameSync(defaultBackupDir, defaultWebDir);

        // 配置目录缺少 index.pck（即使 build/web 完整）时 H5 必须拒绝，不得回退到 build/web
        const customPckBackup = path.join(cloneDir, "_custom_index.pck.bak");
        fs.renameSync(path.join(customWebDir, "index.pck"), customPckBackup);
        const missingOut = path.join(cloneDir, "build", "custom-missing-h5");
        fs.mkdirSync(missingOut, { recursive: true });
        const missingSentinel = path.join(missingOut, "sentinel.txt");
        fs.writeFileSync(missingSentinel, "keep-custom-missing", "utf8");
        const missingFail = runUnpackedCli(
          cloneDir,
          ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", missingOut],
          env,
          false,
        );
        assert.notEqual(missingFail.exitCode, 0, "自定义 webBuildDir 缺 index.pck 时 H5 必须拒绝，不可回退到 build/web");
        assert.equal(fs.readFileSync(missingSentinel, "utf8"), "keep-custom-missing");
        assert.equal(fs.existsSync(path.join(missingOut, "godottsx-h5-manifest.json")), false);
        fs.renameSync(customPckBackup, path.join(customWebDir, "index.pck"));

        // 配置目录存在异工程元数据时必须拒绝且不得覆盖元数据
        const customMetaPath = path.join(customWebDir, "godottsx.web-export.json");
        fs.writeFileSync(
          customMetaPath,
          `${JSON.stringify({ projectId: "foreign-custom-web-dir", projectConfigSha256: "a".repeat(64), profile: "default", mainScene: "res://main.tscn" }, null, 2)}\n`,
          "utf8",
        );
        const foreignCustomMetaSha = sha256File(customMetaPath);
        const foreignFail = runUnpackedCli(
          cloneDir,
          ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", missingOut],
          env,
          false,
        );
        assert.notEqual(foreignFail.exitCode, 0, "自定义 webBuildDir 存在异工程元数据时 H5 必须拒绝");
        assert.match(`${foreignFail.stdout}\n${foreignFail.stderr}`, /项目 ID 不匹配/);
        assert.equal(sha256File(customMetaPath), foreignCustomMetaSha);
        assert.equal(fs.readFileSync(missingSentinel, "utf8"), "keep-custom-missing");
        fs.rmSync(customMetaPath, { force: true });

        // 与自定义 webBuildDir 相同 / 祖先 / 后代重叠时必须拒绝且不损坏输入
        for (const overlapTarget of [customWebRel, "build", `${customWebRel}/nested`]) {
          const overlapFail = runUnpackedCli(
            cloneDir,
            ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", overlapTarget],
            env,
            false,
          );
          assert.notEqual(overlapFail.exitCode, 0, `H5 输出目录 ${overlapTarget} 与自定义 webBuildDir 重叠时必须拒绝`);
          assert.match(`${overlapFail.stdout}\n${overlapFail.stderr}`, /输出目录不得与.*重叠/);
        }
        assert.equal(sha256File(path.join(customWebDir, "index.pck")), customPckSha);
      });

      // 负控 F：真实 release bundle 缺失编译后业务模块 / 零字节业务模块 / 缺失 entry.js，三端均须清理前拒绝并保留输入与输出哨兵
      runNegativeClone("损坏业务Bundle", (cloneDir) => {
        const compiledModPath = path.join(cloneDir, "bundle", "scripts", "CustomDeliveryMarker.js");
        const compiledEntryPath = path.join(cloneDir, "bundle", "entry.js");
        assert.ok(fs.existsSync(compiledModPath), `实机 release bundle 应生成编译后业务模块：${compiledModPath}`);
        const origModBytes = fs.readFileSync(compiledModPath);
        const origEntryBytes = fs.readFileSync(compiledEntryPath);

        const protectedBefore = [
          path.join(cloneDir, "project.godot"),
          path.join(cloneDir, "godottsx.minigame.json"),
          path.join(cloneDir, "scripts", "CustomDeliveryMarker.ts"),
          path.join(cloneDir, "bundle", "godottsx.bundle.json"),
          path.join(cloneDir, "build", "web", "index.js"),
          path.join(cloneDir, "build", "web", "index.wasm"),
          path.join(cloneDir, "build", "web", "index.pck"),
        ].map((filePath) => [filePath, sha256File(filePath)]);

        const assertBrokenBundleRejected = (caseLabel, expectedPattern) => {
          const targets = [
            [
              "h5",
              ["export-web-h5", "--channel", "standard", "--compression", "gz", "--project", cloneDir, "--out", path.join(cloneDir, "build", `neg-bundle-${caseLabel}-h5`)],
              "godottsx-h5-manifest.json",
            ],
            [
              "wechat",
              ["export-minigame", "--platform", "wechat", "--project", cloneDir, "--out", path.join(cloneDir, "build", `neg-bundle-${caseLabel}-wx`)],
              "godottsx.package.json",
            ],
            [
              "douyin",
              ["export-minigame", "--platform", "douyin", "--project", cloneDir, "--out", path.join(cloneDir, "build", `neg-bundle-${caseLabel}-dy`)],
              "godottsx.package.json",
            ],
          ];
          for (const [label, args, manifestName] of targets) {
            const outTarget = args[args.length - 1];
            fs.mkdirSync(outTarget, { recursive: true });
            const sentinelPath = path.join(outTarget, "sentinel.txt");
            const sentinelToken = `${caseLabel}:${label}`;
            fs.writeFileSync(sentinelPath, sentinelToken, "utf8");
            const failRes = runUnpackedCli(cloneDir, args, env, false);
            assert.notEqual(failRes.exitCode, 0, `${label} 在 ${caseLabel} 场景下必须失败`);
            const diag = `${failRes.stdout}\n${failRes.stderr}`;
            assert.match(diag, expectedPattern, `${label} 在 ${caseLabel} 场景下必须报告明确原因`);
            assert.match(diag, /重新构建|bundle/, `${label} 在 ${caseLabel} 场景下必须提示重建 bundle`);
            assert.equal(fs.readFileSync(sentinelPath, "utf8"), sentinelToken, `${label} 在 ${caseLabel} 拒绝前不得清空输出哨兵`);
            assert.equal(fs.existsSync(path.join(outTarget, manifestName)), false, `${label} 在 ${caseLabel} 失败时不得生成成功清单`);
          }
          for (const [filePath, expectedSha] of protectedBefore) {
            assert.equal(sha256File(filePath), expectedSha, `${caseLabel} 负控不得篡改受保护输入：${path.relative(cloneDir, filePath)}`);
          }
        };

        // F1：删除编译后业务模块
        fs.rmSync(compiledModPath, { force: true });
        assertBrokenBundleRejected("missing-module", /scripts\/CustomDeliveryMarker\.js/);

        // F2：将编译后业务模块截断为 0 字节
        fs.writeFileSync(compiledModPath, Buffer.alloc(0));
        assertBrokenBundleRejected("zero-byte-module", /(?:0 字节|为空)[\s\S]*scripts\/CustomDeliveryMarker\.js/);

        // F3：恢复业务模块但删除入口 entry.js
        fs.writeFileSync(compiledModPath, origModBytes);
        fs.rmSync(compiledEntryPath, { force: true });
        assertBrokenBundleRejected("missing-entry", /entry\.js/);
        fs.writeFileSync(compiledEntryPath, origEntryBytes);
      });

      report.realGodotPackaging = {
        ran: true,
        hostArchiveIncluded: hasHostArchive,
        exportWasmSha256: sha256File(path.join(webBuildDir, "index.wasm")),
        exportPckSha256: sha256File(path.join(webBuildDir, "index.pck")),
        h5: { ...h5Stats, entryLoad: h5EntryLoad },
        wechat: { ...wechatStats, entryLoad: wechatEntryLoad },
        douyin: { ...douyinStats, entryLoad: douyinEntryLoad },
        speedPropagationPassed: true,
        customWebBuildDirConsistencyPassed: true,
      };
      report.negativeControls = {
        missingAdapterAndBridgeRejected: true,
        missingWebExportRejectedWithoutDataLoss: true,
        foreignMetadataRejectedWithoutOverwrite: true,
        overlappingDirectoriesRejectedWithoutDataLoss: true,
        customWebBuildDirNegativeControlsPassed: true,
        corruptedReleaseBundleRejectedAcrossAllThreeTargets: true,
      };
    } else {
      report.realGodotPackaging = {
        ran: false,
        reason: !godotBin ? "godot-binary-unavailable" : "web-static-template-archive-unavailable",
      };
    }

    report.ok = true;
    const sanitized = sanitizeDeep(report, replacements);
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, `${JSON.stringify(sanitized, null, 2)}\n`, "utf8");
    }
    console.log(
      `[PASS] 独立发行脱仓 Web H5 / 微信 / 抖音打包回归通过（host=${hostPlatform}，realGodot=${report.realGodotPackaging.ran}）。`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
