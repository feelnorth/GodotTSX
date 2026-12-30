#!/usr/bin/env node
"use strict";

// GodotTSX 海外 WebGL2 轻游戏渠道打包器。
// 纯框架层零业务耦合：
// - Brotli (.wasm.br / .pck.br) + Gzip (.wasm.gz / .pck.gz) 双流式压缩与浏览器原生流式解压
// - 移动端首屏触摸音频自动解锁 + 切后台静音/前台恢复
// - 自适应 DPR 画布（maxDpr 封顶防 Retina 降频）+ Safe-Area 安全区 + 方向提示
// - 100% 严格 CSP（零内联 <script> / 零 eval() / 零 new Function()）
// - 支持 standard / itch / poki / discord / telegram 五大出海容器与一键 ZIP 发布包

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  assertCompiledBundleResourcesComplete,
  buildMiniGameJsResources,
} = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
const { patchGodotRuntimeJs } = require("../godot-web-minigame-template/godot-web-minigame-template.cjs");
const { loadMiniGameProjectConfig } = require("../minigame-project-config/minigame-project-config.cjs");
const { installJsonModuleWrappers } = require("../package-wechat-minigame/wechat-json-module-wrappers.cjs");
const { createZipArchiveBuffer } = require("../package-domestic-minigame/rpk-builder.cjs");
const {
  createCloudflareHeadersText,
  createNginxBrotliSnippet,
  createVercelConfigJson,
  normalizeWebH5Options,
} = require("./web-h5-channels.cjs");

const DEFAULT_FRAMEWORK_ROOT = path.resolve(__dirname, "..", "..");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assertFile(filePath, msg) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${msg}：${filePath}`);
  }
}

function samePath(left, right) {
  const norm = (value) => (process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value));
  return norm(left) === norm(right);
}

function isAncestorDir(ancestor, descendant) {
  const rel = path.relative(path.resolve(ancestor), path.resolve(descendant));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function assertH5OutputDirectoryIsIsolated(outputDir, context) {
  const resolvedOut = path.resolve(outputDir);
  if (path.dirname(resolvedOut) === resolvedOut) {
    throw new Error(`Web H5 输出目录不得为文件系统根目录：${resolvedOut}。`);
  }
  const frameworkInsideProject = isAncestorDir(context.projectDir, context.frameworkRoot);
  const protectedDirs = [
    { label: "Godot 项目根目录", directory: context.projectDir, allowDescendant: true },
    { label: "工具链根目录", directory: context.frameworkRoot, allowDescendant: !frameworkInsideProject },
    { label: "Godot Web 导出目录", directory: context.webBuildDir, allowDescendant: false },
    { label: "业务资源目录", directory: context.resourceSourceDir, allowDescendant: false },
    { label: "项目脚本目录", directory: path.join(context.projectDir, "scripts"), allowDescendant: false },
    { label: "项目插件目录", directory: path.join(context.projectDir, "addons"), allowDescendant: false },
    { label: "项目工具链目录", directory: path.join(context.projectDir, "libs"), allowDescendant: false },
  ];
  for (const { label, directory, allowDescendant } of protectedDirs) {
    if (!directory) continue;
    let relation = "";
    if (samePath(resolvedOut, directory)) {
      relation = "两者相同";
    } else if (isAncestorDir(resolvedOut, directory)) {
      relation = "输出目录是受保护目录的祖先";
    } else if (!allowDescendant && isAncestorDir(directory, resolvedOut)) {
      relation = "输出目录是受保护目录的后代";
    }
    if (relation) {
      throw new Error(`Web H5 输出目录不得与${label}重叠（${relation}）：输出目录 ${resolvedOut}；受保护目录 ${directory}。`);
    }
  }
}

function assertH5WebExportMetadataMatchesProject(webExportMetadata, loadedConfig) {
  if (!webExportMetadata || !loadedConfig) {
    return;
  }
  const metadataProjectId = String(webExportMetadata.projectId || "").trim();
  const metadataConfigSha256 = String(webExportMetadata.projectConfigSha256 || "").trim();
  const metadataProfile = String(webExportMetadata.profile || "").trim();
  const metadataMainScene = String(webExportMetadata.mainScene || "").trim();
  if (metadataProjectId && metadataProjectId !== loadedConfig.projectId) {
    throw new Error(
      `Godot Web 导出项目 ID 不匹配：导出为 ${metadataProjectId}，配置为 ${loadedConfig.projectId}。` +
        "请使用当前工程配置重新导出，禁止混用其他项目的 Web 产物。",
    );
  }
  if (metadataConfigSha256 && metadataConfigSha256 !== loadedConfig.projectConfigSha256) {
    throw new Error(
      `Godot Web 导出项目配置 SHA-256 不匹配：导出为 ${metadataConfigSha256}，当前为 ${loadedConfig.projectConfigSha256}。` +
        "请重新导出当前项目的 Godot Web 包。",
    );
  }
  if (metadataProfile && metadataProfile !== loadedConfig.profileName) {
    throw new Error(
      `Godot Web 导出 profile 不匹配：导出为 ${metadataProfile}，配置为 ${loadedConfig.profileName}。`,
    );
  }
  if (metadataMainScene && metadataMainScene !== loadedConfig.mainScene) {
    throw new Error(
      `Godot Web 导出主场景不匹配：导出为 ${metadataMainScene}，配置为 ${loadedConfig.mainScene}。`,
    );
  }
}

function walkJsFiles(baseDir, prefix = "") {
  const map = {};
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(map, walkJsFiles(full, rel));
    } else if (entry.isFile() && /\.(?:js|cjs)$/i.test(entry.name)) {
      map[rel] = fs.readFileSync(full, "utf8");
    }
  }
  return map;
}

function walkRelativeFiles(baseDir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkRelativeFiles(full, rel));
    } else if (entry.isFile()) {
      out.push(rel.replace(/\\/g, "/"));
    }
  }
  return out;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// 100% 严格 CSP 合规零 eval / 零 new Function 静态函数包裹 CommonJS 模块表！
// 保证 Discord Activities / Telegram Mini Apps / Poki / Cloudflare 严格 CSP 下零报错运行。
function buildZeroEvalBrowserCjsBundle(moduleSourceMap) {
  const keys = Object.keys(moduleSourceMap).sort();
  const lines = [
    "(function installGodotTsxH5CjsBundle(root) {",
    '  "use strict";',
    "  var factories = Object.create(null);",
    "  var cache = Object.create(null);",
    "",
  ];

  for (const key of keys) {
    const rawCode = String(moduleSourceMap[key] || "").replace(/^\uFEFF/, "");
    // 防御模块内可能存在的 HTML </script> 闭合序列（虽然当前是外部 .js 文件，仍做安全转义）
    const safeCode = rawCode.replace(/<\/script/gi, "<\\/script");
    lines.push(
      `  factories[${JSON.stringify(key)}] = function (module, exports, require, __filename, __dirname) {`,
      safeCode,
      "  };",
      "",
    );
  }

  lines.push(
    "  function normalizePosix(p) {",
    '    var parts = String(p || "").replace(/\\\\/g, "/").split("/");',
    "    var out = [];",
    "    for (var i = 0; i < parts.length; i += 1) {",
    "      var seg = parts[i];",
    '      if (!seg || seg === ".") continue;',
    '      if (seg === "..") { out.pop(); continue; }',
    "      out.push(seg);",
    "    }",
    '    return out.join("/");',
    "  }",
    "",
    "  function resolveModuleKey(fromDir, request) {",
    '    var raw = String(request || "");',
    '    var base = raw.indexOf(".") === 0 ? normalizePosix(fromDir + "/" + raw) : normalizePosix(raw);',
    "    var candidates = [",
    "      base,",
    '      base + ".js",',
    '      base + "/index.js",',
    '      normalizePosix("godottsx_minigame_js_resources/node_modules/" + raw + ".js"),',
    '      normalizePosix("godottsx_minigame_js_resources/node_modules/" + raw + "/index.js")',
    "    ];",
    "    for (var i = 0; i < candidates.length; i += 1) {",
    "      if (Object.prototype.hasOwnProperty.call(factories, candidates[i])) {",
    "        return candidates[i];",
    "      }",
    "    }",
    '    throw new Error("GodotTSX H5 CJS module not found: " + request + " (from " + fromDir + ")");',
    "  }",
    "",
    "  function loadKey(key) {",
    "    if (cache[key]) return cache[key].exports;",
    "    var mod = { id: key, exports: {} };",
    "    cache[key] = mod;",
    '    var slash = key.lastIndexOf("/");',
    '    var dir = slash >= 0 ? key.slice(0, slash) : "";',
    "    var localRequire = function (req) {",
    "      return loadKey(resolveModuleKey(dir, req));",
    "    };",
    '    factories[key](mod, mod.exports, localRequire, "/" + key, "/" + dir);',
    "    return mod.exports;",
    "  }",
    "",
    "  root.__minigameRequire = function (req) {",
    '    return loadKey(resolveModuleKey("", req));',
    "  };",
    '  loadKey("adapter/godottsx-minigame-compat.js");',
    "})(globalThis);",
    "",
  );
  return lines.join("\n");
}

function compressAssetVariants({
  rawBytes,
  outDir,
  relBasePath,
  kind,
  mimeType,
  compression,
  includeUncompressed,
  brotliQuality = 6,
}) {
  const absRaw = path.join(outDir, relBasePath);
  fs.mkdirSync(path.dirname(absRaw), { recursive: true });

  const entry = {
    kind,
    mimeType,
    rawBytes: rawBytes.length,
    rawSha256: sha256Buffer(rawBytes),
    brUrl: null,
    brBytes: 0,
    gzUrl: null,
    gzBytes: 0,
    rawUrl: null,
  };

  if (compression === "br-gz" || compression === "br") {
    const clampedQuality = Math.min(11, Math.max(1, Number(brotliQuality) || 6));
    const brBuf = zlib.brotliCompressSync(rawBytes, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: clampedQuality,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: rawBytes.length,
      },
    });
    const brRel = `${relBasePath}.br`;
    fs.writeFileSync(path.join(outDir, brRel), brBuf);
    entry.brUrl = `./${brRel.replace(/\\/g, "/")}`;
    entry.brBytes = brBuf.length;
  }

  if (compression === "br-gz" || compression === "gz") {
    const gzBuf = zlib.gzipSync(rawBytes, { level: 6 });
    const gzRel = `${relBasePath}.gz`;
    fs.writeFileSync(path.join(outDir, gzRel), gzBuf);
    entry.gzUrl = `./${gzRel.replace(/\\/g, "/")}`;
    entry.gzBytes = gzBuf.length;
  }

  if (includeUncompressed || compression === "none") {
    fs.writeFileSync(absRaw, rawBytes);
    entry.rawUrl = `./${relBasePath.replace(/\\/g, "/")}`;
  }

  return entry;
}

function createStrictCspIndexHtml({ title, channelSpec, hasIcon }) {
  const safeTitle = escapeHtml(title);
  const iconTags = hasIcon
    ? '  <link rel="icon" type="image/png" href="./assets/icon.png">\n  <link rel="apple-touch-icon" href="./assets/icon.png">\n'
    : "";
  const pwaTag = channelSpec.includePwaManifest
    ? '  <link rel="manifest" href="./manifest.webmanifest">\n'
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="theme-color" content="#070b14">
  <title>${safeTitle}</title>
${iconTags}${pwaTag}  <link rel="stylesheet" href="./assets/h5-shell.css">
</head>
<body>
  <div id="gdx-stage">
    <canvas id="godot-canvas" tabindex="0">Your browser does not support WebGL2 canvas.</canvas>
  </div>

  <div id="gdx-boot-overlay" role="status" aria-live="polite">
    <div class="gdx-boot-card">
      <div class="gdx-boot-title">${safeTitle}</div>
      <div id="gdx-boot-phase" class="gdx-boot-phase">Loading WebGL2 runtime...</div>
      <div class="gdx-progress-track">
        <div id="gdx-progress-bar" class="gdx-progress-bar"></div>
      </div>
      <div class="gdx-boot-meta">
        <span id="gdx-boot-codec">WEBGL2</span>
        <span id="gdx-boot-pct">0%</span>
      </div>
      <div id="gdx-error-box"></div>
    </div>
  </div>

  <div id="gdx-orient-banner"></div>

  <script src="./assets/h5-config.js"></script>
  <script src="./assets/godottsx-game-bundle.js"></script>
  <script src="./godot/index.js"></script>
  <script src="./assets/boot-h5.js"></script>
</body>
</html>
`;
}

function packageWebH5(options = {}) {
  const frameworkRoot = path.resolve(options.root || DEFAULT_FRAMEWORK_ROOT);
  const normalized = normalizeWebH5Options(options);
  const spec = normalized.spec;

  // 优先支持显式 --project / GODOTTSX_GODOT_PROJECT_PATH 任意工程，缺省回退已配置工程
  const defaultLoadedConfig =
    !options.projectDir && !process.env.GODOTTSX_GODOT_PROJECT_PATH
      ? loadMiniGameProjectConfig({ frameworkRoot, platform: "wechat" })
      : null;

  const projectDir = options.projectDir
    ? path.resolve(options.projectDir)
    : process.env.GODOTTSX_GODOT_PROJECT_PATH
      ? path.resolve(process.env.GODOTTSX_GODOT_PROJECT_PATH)
      : defaultLoadedConfig.projectRoot;

  let loadedConfig = null;
  if (defaultLoadedConfig && path.resolve(defaultLoadedConfig.projectRoot) === path.resolve(projectDir)) {
    loadedConfig = defaultLoadedConfig;
  } else {
    const projectMinigameConfigPath = path.join(projectDir, "godottsx.minigame.json");
    if (fs.existsSync(projectMinigameConfigPath)) {
      const configEnv = { ...process.env, GODOTTSX_GODOT_PROJECT_PATH: projectDir };
      delete configEnv.GODOTTSX_MINIGAME_CONFIG;
      delete configEnv.GODOTTSX_MINIGAME_OUTPUT_DIR;
      const candidate = loadMiniGameProjectConfig({
        frameworkRoot,
        platform: "wechat",
        env: configEnv,
      });
      if (path.resolve(candidate.projectRoot) === path.resolve(projectDir)) {
        loadedConfig = candidate;
      }
    }
  }

  const explicitWebBuildDir = typeof options.webBuildDir === "string" ? options.webBuildDir.trim() : "";
  const webBuildDir = explicitWebBuildDir
    ? path.resolve(explicitWebBuildDir)
    : loadedConfig && loadedConfig.webBuildDir
      ? loadedConfig.webBuildDir
      : path.join(projectDir, "build", "web");

  const outputDir = options.outputDir
    ? path.resolve(projectDir, options.outputDir)
    : path.join(projectDir, spec.defaultOutputDir);

  const webExportMetadataPath = path.join(webBuildDir, "godottsx.web-export.json");
  const rawIndexJsPath = path.join(webBuildDir, "index.js");
  const rawIndexWasmPath = path.join(webBuildDir, "index.wasm");
  const rawIndexPckPath = path.join(webBuildDir, "index.pck");
  const sharedSdkDir = path.join(frameworkRoot, "mini-game-host", "shared-sdk");
  const compatSourcePath = path.join(frameworkRoot, "wechat-host", "godottsx-minigame-compat.js");

  const resourceSourceDir =
    (options.sourceDir && path.resolve(projectDir, options.sourceDir)) ||
    (loadedConfig && loadedConfig.resourceSourceDir) ||
    (fs.existsSync(path.join(projectDir, "src", "tsconfig.json"))
      ? path.join(projectDir, "src")
      : fs.existsSync(path.join(projectDir, "scripts", "tsconfig.json"))
        ? path.join(projectDir, "scripts")
        : fs.existsSync(path.join(projectDir, "bundle"))
          ? path.join(projectDir, "bundle")
          : path.join(projectDir, "native-js"));

  assertH5OutputDirectoryIsIsolated(outputDir, {
    projectDir,
    webBuildDir,
    resourceSourceDir,
    frameworkRoot,
  });
  assertFile(rawIndexJsPath, "缺少 Godot Web 导出脚本 index.js（请先执行 Godot Web 导出）");
  assertFile(rawIndexWasmPath, "缺少 Godot Web 导出主模块 index.wasm");
  assertFile(rawIndexPckPath, "缺少 Godot Web 导出资源包 index.pck");
  for (const requiredFile of [rawIndexJsPath, rawIndexWasmPath, rawIndexPckPath]) {
    if (fs.statSync(requiredFile).size <= 0) {
      throw new Error(`Godot Web 导出文件为空：${requiredFile}`);
    }
  }
  assertFile(path.join(sharedSdkDir, "package.json"), "缺少共享 SDK 运行时目录（mini-game-host/shared-sdk）");
  assertFile(compatSourcePath, "缺少 GodotTSX Web/小游戏运行时兼容桥");

  const hasWebExportMetadata = fs.existsSync(webExportMetadataPath);
  let webExportMetadata = { projectId: path.basename(projectDir) };
  if (hasWebExportMetadata) {
    try {
      webExportMetadata = JSON.parse(fs.readFileSync(webExportMetadataPath, "utf8"));
    } catch (error) {
      throw new Error(`Godot Web 导出元数据无效：${webExportMetadataPath}：${error.message}`);
    }
    if (!webExportMetadata || typeof webExportMetadata !== "object" || Array.isArray(webExportMetadata)) {
      throw new Error(`Godot Web 导出元数据格式无效：${webExportMetadataPath}`);
    }
    assertH5WebExportMetadataMatchesProject(webExportMetadata, loadedConfig);
  }
  assertCompiledBundleResourcesComplete(resourceSourceDir, { root: frameworkRoot });

  const title =
    String(options.title || "").trim() ||
    String(webExportMetadata.displayName || webExportMetadata.projectId || path.basename(projectDir));

  // 安全清空输出目录（已通过目录隔离与输入元数据校验）
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outputDir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(outputDir, "godot"), { recursive: true });

  // 1. 补丁 Godot index.js（保留标准浏览器 AudioContext，注入 staticSingleWasm 导出与快速事件桥）
  const rawIndexJs = fs.readFileSync(rawIndexJsPath, "utf8");
  const patchedIndexJs = patchGodotRuntimeJs(rawIndexJs);
  fs.writeFileSync(path.join(outputDir, "godot", "index.js"), patchedIndexJs, "utf8");

  // 2. 检测静态单 Wasm 模式 vs 动态侧模块模式
  const exportedSidePath = path.join(webBuildDir, "index.side.wasm");
  const exportedRuntimePath = path.join(webBuildDir, "godottsx_runtime.wasm");
  const isStaticSingleWasm = !fs.existsSync(exportedSidePath) && !fs.existsSync(exportedRuntimePath);

  // 3. 压缩 index.wasm 与 index.pck（Brotli + Gzip 双流式编码）
  const rawWasmBytes = fs.readFileSync(rawIndexWasmPath);
  const rawPckBytes = fs.readFileSync(rawIndexPckPath);
  const brotliQuality = options.brotliQuality !== undefined ? Number(options.brotliQuality) : 6;

  const compressedAssets = {};
  compressedAssets["godot/index.wasm"] = compressAssetVariants({
    rawBytes: rawWasmBytes,
    outDir: outputDir,
    relBasePath: "godot/index.wasm",
    kind: "wasm",
    mimeType: "application/wasm",
    compression: normalized.compression,
    includeUncompressed: normalized.includeUncompressed,
    brotliQuality,
  });
  compressedAssets["godot/index.pck"] = compressAssetVariants({
    rawBytes: rawPckBytes,
    outDir: outputDir,
    relBasePath: "godot/index.pck",
    kind: "pck",
    mimeType: "application/octet-stream",
    compression: normalized.compression,
    includeUncompressed: normalized.includeUncompressed,
    brotliQuality,
  });

  if (!isStaticSingleWasm) {
    for (const extraName of ["index.side.wasm", "godottsx_runtime.wasm"]) {
      const extraSrc = path.join(webBuildDir, extraName);
      if (fs.existsSync(extraSrc)) {
        compressedAssets[`godot/${extraName}`] = compressAssetVariants({
          rawBytes: fs.readFileSync(extraSrc),
          outDir: outputDir,
          relBasePath: `godot/${extraName}`,
          kind: "wasm",
          mimeType: "application/wasm",
          compression: normalized.compression,
          includeUncompressed: normalized.includeUncompressed,
          brotliQuality,
        });
      }
    }
  }

  // 4. 构建零 eval() 浏览器端 GodotTSX CommonJS 运行时 + 项目 TS 业务包（按引用裁剪 SDK 清单）
  const stagingTempDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "godottsx-web-h5-js-"));
  let tsBuildInfo;
  let jsBundleBytes = 0;
  try {
    const jsResDir = path.join(stagingTempDir, "godottsx_minigame_js_resources");

    tsBuildInfo = buildMiniGameJsResources({
      root: frameworkRoot,
      projectDir,
      sourceDir: resourceSourceDir,
      outputDir: jsResDir,
      bindingProfile: options.bindingProfile || process.env.GODOTTSX_BINDING_PROFILE || undefined,
      commercial: true,
      slimMiniGameGeneratedSdk: true,
    });

    const stagedSharedSdkDir = path.join(stagingTempDir, "mini-game-host", "shared-sdk");
    fs.cpSync(sharedSdkDir, stagedSharedSdkDir, {
      recursive: true,
    });
    installJsonModuleWrappers(stagedSharedSdkDir, {
      allowedClasses: tsBuildInfo.referencedClasses,
      omitManifestJsonJsWrappers: true,
    });

    installGodotScriptSlotResources({
      projectPath: projectDir,
      outputDir: jsResDir,
      scenePaths: loadedConfig ? loadedConfig.scriptSlotScenes : undefined,
      commercial: true,
      commercialRequiredScripts: loadedConfig ? loadedConfig.commercialRequiredScripts : undefined,
      omitJavaScriptCopies: true,
    });

    const browserModules = {};
    for (const [rel, code] of Object.entries(walkJsFiles(stagedSharedSdkDir))) {
      browserModules[`mini-game-host/shared-sdk/${rel}`] = code;
    }
    for (const [rel, code] of Object.entries(walkJsFiles(jsResDir))) {
      browserModules[`godottsx_minigame_js_resources/${rel}`] = code;
    }
    browserModules["adapter/godottsx-minigame-compat.js"] = fs.readFileSync(compatSourcePath, "utf8");

    const zeroEvalBundleJs = buildZeroEvalBrowserCjsBundle(browserModules);
    const bundlePath = path.join(outputDir, "assets", "godottsx-game-bundle.js");
    fs.writeFileSync(bundlePath, zeroEvalBundleJs, "utf8");
    jsBundleBytes = Buffer.byteLength(zeroEvalBundleJs, "utf8");
  } finally {
    fs.rmSync(stagingTempDir, { recursive: true, force: true });
  }

  // 5. 复制外部 CSS / Boot Shell / 可选图标
  const templateDir = path.join(__dirname, "runtime-templates");
  fs.copyFileSync(path.join(templateDir, "h5-shell.css"), path.join(outputDir, "assets", "h5-shell.css"));
  fs.copyFileSync(path.join(templateDir, "boot-h5.js"), path.join(outputDir, "assets", "boot-h5.js"));

  let hasIcon = false;
  for (const iconCand of [
    path.join(webBuildDir, "index.apple-touch-icon.png"),
    path.join(webBuildDir, "index.icon.png"),
    path.join(projectDir, "icon.png"),
  ]) {
    if (fs.existsSync(iconCand)) {
      fs.copyFileSync(iconCand, path.join(outputDir, "assets", "icon.png"));
      hasIcon = true;
      break;
    }
  }

  // 5.5 可选拷贝编译好的资源分包目录（仅当工程已编译 asset-bundles.catalog.json 时自动随包产出，无分包零改动）
  let bundleCatalogUrl = "";
  let stagedBundleSummary = null;
  if (options.includeAssetBundles !== false) {
    const candidateCatalogPath = options.bundleCatalogPath
      ? path.resolve(projectDir, options.bundleCatalogPath)
      : path.join(projectDir, "build", "asset-bundles", "asset-bundles.catalog.json");
    if (fs.existsSync(candidateCatalogPath) && fs.statSync(candidateCatalogPath).isFile()) {
      const catalogDir = path.dirname(candidateCatalogPath);
      const catalogObj = JSON.parse(fs.readFileSync(candidateCatalogPath, "utf8"));
      const bundlesOutDir = path.join(outputDir, "bundles");
      fs.mkdirSync(bundlesOutDir, { recursive: true });
      fs.copyFileSync(candidateCatalogPath, path.join(bundlesOutDir, "asset-bundles.catalog.json"));
      let copiedCount = 0;
      let totalBundleBytes = 0;
      for (const b of Array.isArray(catalogObj.bundles) ? catalogObj.bundles : []) {
        const relList = [b.relPath];
        if (b.compressed && b.compressed.brPath) relList.push(b.compressed.brPath);
        if (b.compressed && b.compressed.gzPath) relList.push(b.compressed.gzPath);
        for (const rel of relList) {
          if (!rel) continue;
          const srcFile = path.join(catalogDir, rel);
          if (fs.existsSync(srcFile) && fs.statSync(srcFile).isFile()) {
            const dstFile = path.join(bundlesOutDir, rel);
            fs.mkdirSync(path.dirname(dstFile), { recursive: true });
            fs.copyFileSync(srcFile, dstFile);
          }
        }
        copiedCount += 1;
        totalBundleBytes += Number(b.bytes || 0);
      }
      bundleCatalogUrl = "./bundles/asset-bundles.catalog.json";
      stagedBundleSummary = {
        catalogUrl: bundleCatalogUrl,
        bundleCount: copiedCount,
        totalRawBytes: totalBundleBytes,
      };
    }
  }

  // 6. 写入外部配置文件 assets/h5-config.js（零内联 <script>，严格 CSP 合规）
  const fileSizes = {};
  for (const [k, meta] of Object.entries(compressedAssets)) {
    fileSizes[`./${k}`] = meta.rawBytes;
    fileSizes[k] = meta.rawBytes;
  }

  const h5Config = {
    schema: "godottsx-overseas-web-h5-v1",
    title,
    channel: normalized.channel,
    compression: normalized.compression,
    scaleMode: normalized.scaleMode,
    orientation: normalized.orientation,
    maxDpr: normalized.maxDpr,
    staticSingleWasm: isStaticSingleWasm,
    enableIdbCache: options.enableIdbCache !== false,
    preventIframeScrollKeys: spec.preventIframeScrollKeys,
    enableTelegramViewportExpand: spec.enableTelegramViewportExpand,
    ...(bundleCatalogUrl ? { bundleCatalogUrl } : {}),
    fileSizes,
    compressedAssets,
  };
  fs.writeFileSync(
    path.join(outputDir, "assets", "h5-config.js"),
    `window.__GODOTTSX_H5_CONFIG__ = ${JSON.stringify(h5Config, null, 2)};\n`,
    "utf8",
  );

  // 7. 写入严格 CSP index.html + 可选 PWA manifest + 服务端 Brotli/Gzip 响应头模板
  fs.writeFileSync(
    path.join(outputDir, "index.html"),
    createStrictCspIndexHtml({ title, channelSpec: spec, hasIcon }),
    "utf8",
  );

  if (spec.includePwaManifest) {
    const pwaManifest = {
      name: title,
      short_name: title.slice(0, 24),
      start_url: "./index.html",
      display: "fullscreen",
      orientation: normalized.orientation === "auto" ? "any" : normalized.orientation,
      background_color: "#070b14",
      theme_color: "#070b14",
      icons: hasIcon ? [{ src: "./assets/icon.png", sizes: "180x180", type: "image/png" }] : [],
    };
    fs.writeFileSync(
      path.join(outputDir, "manifest.webmanifest"),
      JSON.stringify(pwaManifest, null, 2) + "\n",
      "utf8",
    );
  }

  if (spec.includeServerConfigs) {
    fs.writeFileSync(path.join(outputDir, "_headers"), createCloudflareHeadersText(), "utf8");
    fs.writeFileSync(path.join(outputDir, "vercel.json"), createVercelConfigJson(), "utf8");
    fs.writeFileSync(path.join(outputDir, "nginx-brotli.conf"), createNginxBrotliSnippet(), "utf8");
  }

  // 8. 生成构建清单 godottsx-h5-manifest.json
  const wasmMeta = compressedAssets["godot/index.wasm"];
  const pckMeta = compressedAssets["godot/index.pck"];
  const totalRawCoreBytes = wasmMeta.rawBytes + pckMeta.rawBytes;
  const totalBrCoreBytes = (wasmMeta.brBytes || 0) + (pckMeta.brBytes || 0);
  const totalGzCoreBytes = (wasmMeta.gzBytes || 0) + (pckMeta.gzBytes || 0);

  const manifest = {
    schema: "godottsx-overseas-web-h5-manifest-v1",
    generatedAt: new Date().toISOString(),
    title,
    channel: normalized.channel,
    channelDisplayName: spec.displayName,
    compression: normalized.compression,
    scaleMode: normalized.scaleMode,
    orientation: normalized.orientation,
    maxDpr: normalized.maxDpr,
    strictCspZeroInline: true,
    zeroEvalBundle: true,
    staticSingleWasm: isStaticSingleWasm,
    bindingProfile: tsBuildInfo ? tsBuildInfo.bindingProfile : "compact",
    tsModuleCount: tsBuildInfo && Array.isArray(tsBuildInfo.resources) ? tsBuildInfo.resources.length : 0,
    sizes: {
      jsBundleBytes,
      wasmRawBytes: wasmMeta.rawBytes,
      wasmBrBytes: wasmMeta.brBytes,
      wasmGzBytes: wasmMeta.gzBytes,
      pckRawBytes: pckMeta.rawBytes,
      pckBrBytes: pckMeta.brBytes,
      pckGzBytes: pckMeta.gzBytes,
      totalRawCoreBytes,
      totalBrCoreBytes,
      totalGzCoreBytes,
      brotliSavedPercent:
        totalBrCoreBytes > 0 ? Number((((totalRawCoreBytes - totalBrCoreBytes) / totalRawCoreBytes) * 100).toFixed(1)) : 0,
      gzipSavedPercent:
        totalGzCoreBytes > 0 ? Number((((totalRawCoreBytes - totalGzCoreBytes) / totalRawCoreBytes) * 100).toFixed(1)) : 0,
    },
    assets: compressedAssets,
    ...(stagedBundleSummary ? { assetBundles: stagedBundleSummary } : {}),
  };
  fs.writeFileSync(
    path.join(outputDir, "godottsx-h5-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8",
  );

  // 9. 可选打包单文件 ZIP（Itch.io / Poki / Discord / Telegram 直接上传包）
  let zipResult = null;
  if (normalized.buildZip) {
    const allRelFiles = walkRelativeFiles(outputDir).filter((r) => !r.startsWith("dist/"));
    const entries = allRelFiles.sort().map((rel) => ({
      name: rel,
      data: fs.readFileSync(path.join(outputDir, rel)),
    }));
    const zipBuffer = createZipArchiveBuffer(entries);
    const zipRel = `dist/${spec.defaultZipName}`;
    const zipAbs = path.join(outputDir, zipRel);
    fs.mkdirSync(path.dirname(zipAbs), { recursive: true });
    fs.writeFileSync(zipAbs, zipBuffer);
    zipResult = {
      zipPath: zipAbs,
      zipRelPath: zipRel,
      zipBytes: zipBuffer.length,
      zipSha256: sha256Buffer(zipBuffer),
      entryCount: entries.length,
    };
  }

  return {
    ok: true,
    channel: normalized.channel,
    channelDisplayName: spec.displayName,
    projectDir,
    outputDir,
    manifestPath: path.join(outputDir, "godottsx-h5-manifest.json"),
    compression: normalized.compression,
    scaleMode: normalized.scaleMode,
    orientation: normalized.orientation,
    maxDpr: normalized.maxDpr,
    staticSingleWasm: isStaticSingleWasm,
    bindingProfile: tsBuildInfo ? tsBuildInfo.bindingProfile : "compact",
    sizes: manifest.sizes,
    zip: zipResult,
  };
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const readVal = (flag) => {
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
      if (arg === flag && i + 1 < argv.length) {
        i += 1;
        return argv[i];
      }
      return undefined;
    };
    const vProject = readVal("--project");
    if (vProject !== undefined) { opts.projectDir = vProject; continue; }
    const vChannel = readVal("--channel");
    if (vChannel !== undefined) { opts.channel = vChannel; continue; }
    const vOut = readVal("--out-dir") ?? readVal("--out");
    if (vOut !== undefined) { opts.outputDir = vOut; continue; }
    const vComp = readVal("--compression");
    if (vComp !== undefined) { opts.compression = vComp; continue; }
    const vScale = readVal("--scale-mode");
    if (vScale !== undefined) { opts.scaleMode = vScale; continue; }
    const vOrient = readVal("--orientation");
    if (vOrient !== undefined) { opts.orientation = vOrient; continue; }
    const vDpr = readVal("--max-dpr");
    if (vDpr !== undefined) { opts.maxDpr = Number(vDpr); continue; }
    const vTitle = readVal("--title");
    if (vTitle !== undefined) { opts.title = vTitle; continue; }
    const vWebDir = readVal("--web-build-dir");
    if (vWebDir !== undefined) { opts.webBuildDir = vWebDir; continue; }
    const vBrQ = readVal("--brotli-quality");
    if (vBrQ !== undefined) { opts.brotliQuality = Number(vBrQ); continue; }
    const vBundleCatalog = readVal("--bundle-catalog");
    if (vBundleCatalog !== undefined) { opts.bundleCatalogPath = vBundleCatalog; continue; }
    if (arg === "--no-asset-bundles") { opts.includeAssetBundles = false; continue; }
    if (arg === "--zip") { opts.zip = true; continue; }
    if (arg === "--no-zip") { opts.zip = false; continue; }
    if (arg === "--no-idb-cache") { opts.enableIdbCache = false; continue; }
    if (arg === "--include-uncompressed") { opts.includeUncompressed = true; continue; }
  }
  return opts;
}

if (require.main === module) {
  try {
    const result = packageWebH5(parseCliArgs(process.argv.slice(2)));
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(`[package-web-h5] ERROR: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  }
}

module.exports = {
  packageWebH5,
  buildZeroEvalBrowserCjsBundle,
};
