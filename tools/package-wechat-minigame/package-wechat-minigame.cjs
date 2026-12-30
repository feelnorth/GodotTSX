const fs = require("fs");
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");
const {
  EXPECTED_GODOT_VERSION,
  listGodotWebMiniGamePatchRegistry,
  patchGodotRuntimeJs,
} = require("../godot-web-minigame-template/godot-web-minigame-template.cjs");
const { auditSideModuleAbi } = require("../web-wasm-side-module-abi/audit-side-module-abi.cjs");
const {
  assertCompiledBundleResourcesComplete,
  buildMiniGameJsResources,
} = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
const { parseGodotTSXScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");
const {
  createGodotRendererBlockerClassifierSource,
  resolveRenderStrategy,
} = require("../wechat-render-strategies/wechat-render-strategies.cjs");
const {
  createMiniGameRuntimeBackendManifest,
  assertNoEmbeddedJsEngineArtifacts,
} = require("../../mini-game-host/shared-sdk/runtime-backend.js");
const {
  createCommercialManifest,
  validateCommercialManifest,
} = require("../../mini-game-host/shared-sdk/commercial-manifest.js");
const {
  assertArtifactsIdentical,
  assertNativeRuntimeArtifactFresh,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { loadMiniGameProjectConfig } = require("../minigame-project-config/minigame-project-config.cjs");
const { createTsBundleDescriptor } = require("../minigame-ts-bundle/minigame-ts-bundle.cjs");
const {
  RUNTIME_EVIDENCE_CHANNEL,
  RUNTIME_EVIDENCE_SCHEMA_VERSION,
  createRuntimeEvidenceChannelSource,
} = require("../runtime-evidence-channel/runtime-evidence-channel.cjs");
const {
  installJsonModuleWrappers,
} = require("./wechat-json-module-wrappers.cjs");
const {
  extractWasmDylinkMetadataBytes,
  inflateRawBytes,
} = require("./inflate-raw.cjs");
const {
  assertWechatPackageLeaseAccess,
} = require("./wechat-package-lease.cjs");

const root = path.resolve(__dirname, "..", "..");
const miniGameProjectConfig = loadMiniGameProjectConfig({ frameworkRoot: root, platform: "wechat" });
const godotProjectRoot = miniGameProjectConfig.projectRoot;
const buildRoot = path.join(godotProjectRoot, "build");
const webBuildDir = miniGameProjectConfig.webBuildDir;
const outputDir = miniGameProjectConfig.outputDir;
const minigameCompatSource = path.join(root, "wechat-host", "godottsx-minigame-compat.js");
const adapterSource = path.join(root, "wechat-host", "wechat-godot-adapter.js");
const godotSdkSource = path.join(root, "wechat-host", "godot-sdk");
const sharedSdkSource = path.join(root, "mini-game-host", "shared-sdk");
const sourceWebRuntimePath = path.join(godotProjectRoot, "addons", "godottsx_runtime", "bin", "web", "release", "godottsx_runtime.wasm");
const exportedWebRuntimePath = path.join(webBuildDir, "godottsx_runtime.wasm");

const requiredWebFiles = ["index.js", "index.wasm", "index.pck"];
const REQUIRED_STATIC_TYPED_ABI_EXPORTS = Object.freeze([
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_runtime_id",
  "godottsx_typed_abi_alloc",
  "godottsx_typed_abi_free",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]);
const placeholderMiniGameAppId = "touristappid";
const defaultMiniGameAppId = miniGameProjectConfig.appId || placeholderMiniGameAppId;
const miniGameProjectName = miniGameProjectConfig.projectName;
const webBuildLabel = miniGameProjectConfig.webBuildLabel;
const remoteAssetExtensions = new Set([".pck"]);
const defaultInlineRemoteAssetMaxBytes = 64 * 1024;
const webExportMetadataFile = "godottsx.web-export.json";
const baselineGodotWasmFunctionWrapperSignatures = Object.freeze(["ppp"]);
const miniGameProfile = Object.freeze({
  name: miniGameProjectConfig.profileName,
  projectId: miniGameProjectConfig.projectId,
  projectConfigSha256: miniGameProjectConfig.projectConfigSha256,
  projectName: miniGameProjectConfig.projectName,
  displayName: miniGameProjectConfig.displayName,
  resourceSourceDir: miniGameProjectConfig.resourceSourceLabel,
  godotMainScene: miniGameProjectConfig.mainScene,
  acceptanceRole: "commercial-project",
  commercialPolicy: miniGameProjectConfig.commercialPolicy,
});

function main() {
  assertWechatPackageLeaseAccess({
    packageDir: outputDir,
    token: process.env.WECHAT_MINIGAME_PACKAGE_LEASE_TOKEN,
  });
  assertInside(webBuildDir, godotProjectRoot);
  assertInside(outputDir, path.join(godotProjectRoot, "build"));
  assertFile(adapterSource, "缺少微信 Godot 适配器源码。");
  assertDirectory(godotSdkSource, "缺少 Godot 微信 SDK 源码目录。");
  assertDirectory(sharedSdkSource, "缺少小游戏共享 SDK 源码目录。");
  assertWebExport();
  const webExportMetadata = readGodotWebExportMetadata();
  const isStaticSingleWasm = detectStaticSingleWasmMode(webExportMetadata);
  const resolvedMiniGameProfile = resolveMiniGameProfile(webExportMetadata);
  assertCommercialMiniGameProfile(resolvedMiniGameProfile);
  const godotMainScene = resolveGodotMainScene(resolvedMiniGameProfile, webExportMetadata);
  assertWebExportMatchesProfile(resolvedMiniGameProfile, godotMainScene, webExportMetadata);
  assertWebNativeRuntimeReady(isStaticSingleWasm);
  assertCompiledBundleResourcesComplete(miniGameProjectConfig.resourceSourceDir, { root });

  const miniGameAppId = resolveMiniGameAppId();
  const remoteAssetBaseUrl = resolveRemoteAssetBaseUrl();
  const runtimeLogEndpoint = resolveRuntimeLogEndpoint();
  const runtimeLogSession = resolveRuntimeLogSession();
  if (Boolean(runtimeLogEndpoint) !== Boolean(runtimeLogSession)) {
    throw new Error("微信 JSVM runtime evidence endpoint 与 session 必须同时配置或同时为空。");
  }
  const renderStrategy = resolveRenderStrategy();
  prepareOutputDir();
  fs.mkdirSync(path.join(outputDir, "godot"), { recursive: true });
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  const godottsxResourceDir = path.join(outputDir, "godottsx_minigame_js_resources");
  fs.mkdirSync(godottsxResourceDir, { recursive: true });

  const assets = createGodotWebAssets(remoteAssetBaseUrl, isStaticSingleWasm);
  writeCompactMiniGameJs(minigameCompatSource, path.join(outputDir, "adapter", "godottsx-minigame-compat.js"));
  writeCompactMiniGameJs(adapterSource, path.join(outputDir, "adapter", "wechat-godot-adapter.js"));
  for (const extraAdapterFile of ["minigame-pck-disk-cache.js", "minigame-bundle-disk-bridge.js"]) {
    const extraSrc = path.join(root, "mini-game-host", "platforms", extraAdapterFile);
    if (fs.existsSync(extraSrc)) {
      writeCompactMiniGameJs(extraSrc, path.join(outputDir, "adapter", extraAdapterFile));
    }
  }
  replaceDirectory(godotSdkSource, path.join(outputDir, "godot-sdk"));
  replaceDirectory(sharedSdkSource, path.join(outputDir, "mini-game-host", "shared-sdk"));
  const minigameResources = buildMiniGameJsResources({
    root,
    projectDir: godotProjectRoot,
    sourceDir: miniGameProjectConfig.resourceSourceDir,
    outputDir: godottsxResourceDir,
    bindingProfile: process.env.GODOTTSX_BINDING_PROFILE || undefined,
    commercial: true,
    slimMiniGameGeneratedSdk: true,
    logger: message => console.log(message),
  });
  installJsonModuleWrappers(path.join(outputDir, "mini-game-host", "shared-sdk"), {
    allowedClasses: minigameResources.referencedClasses,
    omitManifestJsonJsWrappers: true,
  });
  const rawScriptSlotResources = installGodotScriptSlotResources({
    projectPath: godotProjectRoot,
    outputDir: godottsxResourceDir,
    scenePaths: miniGameProjectConfig.scriptSlotScenes,
    commercial: true,
    commercialRequiredScripts: miniGameProjectConfig.commercialRequiredScripts,
    omitJavaScriptCopies: true,
  });
  const scriptSlotResources = augmentScriptSlotResourcesFromBundleManifest(
    godotProjectRoot,
    miniGameProjectConfig.resourceSourceDir,
    godottsxResourceDir,
    rawScriptSlotResources,
    miniGameProjectConfig.commercialRequiredScripts,
  );
  minigameResources.scriptSlotResources = {
    embeddedJsEngineIncluded: scriptSlotResources.manifest.embeddedJsEngineIncluded,
    scripts: scriptSlotResources.manifest.scripts,
    resources: scriptSlotResources.resources,
    packageResources: scriptSlotResources.manifest.packageResources,
  };
  const runtimeProfile = createRuntimeProfile(resolvedMiniGameProfile, godotMainScene, minigameResources, webExportMetadata);
  const runtimeRenderStrategy = createRuntimeRenderStrategy(renderStrategy, runtimeProfile);
  const godotMainPack = resolveGodotMainPack(assets);

  const fileSizes = createFileSizeMap(assets);
  const remoteAssetMap = createRemoteAssetMap(assets);
  const embeddedAssetMap = createEmbeddedAssetMap(assets);
  const compressedWasmMap = createCompressedWasmMap(assets);
  const wasmMetadataMap = createWasmMetadataMap(assets);
  const compressedPackMap = createCompressedPackMap(assets);
  const hasLocalPackSubpackage = Object.keys(compressedPackMap).length > 0;
  const wasmFunctionWrapperMap = createWasmFunctionWrapperMap(assets);
  writeText(
    path.join(outputDir, "godot", "game.js"),
    createGodotSubpackageEntryJs(),
  );
  if (hasLocalPackSubpackage) {
    writeText(
      path.join(outputDir, "godot-pack", "game.js"),
      createGodotPackSubpackageEntryJs(),
    );
  }
  writeText(
    path.join(godottsxResourceDir, "game.js"),
    createJsResourcesSubpackageEntryJs(),
  );
  writeText(
    path.join(outputDir, "game.js"),
    createGameJs(
      fileSizes,
      remoteAssetMap,
      embeddedAssetMap,
      compressedWasmMap,
      wasmMetadataMap,
      compressedPackMap,
      wasmFunctionWrapperMap,
      runtimeLogEndpoint,
      runtimeLogSession,
      runtimeRenderStrategy,
      runtimeProfile,
      godotMainPack,
      isStaticSingleWasm,
    ),
  );
  writeJson(path.join(outputDir, "game.json"), createGameJson(hasLocalPackSubpackage));
  const projectConfig = createProjectConfig(miniGameAppId, assets, isStaticSingleWasm);
  writeJson(path.join(outputDir, "project.config.json"), projectConfig);
  writeJson(path.join(outputDir, "project.private.config.json"), createProjectPrivateConfig(projectConfig));
  const packageFiles = walkFiles(outputDir).map(filePath => path.relative(outputDir, filePath).replace(/\\/g, "/"));
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(
    path.join(outputDir, "godottsx.package.json"),
    createPackageManifest(
      assets,
      miniGameAppId,
      remoteAssetBaseUrl,
      runtimeLogEndpoint,
      runtimeLogSession,
      runtimeRenderStrategy,
      runtimeProfile,
      resolvedMiniGameProfile,
      godotMainPack,
      isStaticSingleWasm,
    ),
  );
  writeText(
    path.join(outputDir, "README.md"),
    createGeneratedReadme(
      miniGameAppId,
      remoteAssetBaseUrl,
      runtimeLogEndpoint,
      runtimeLogSession,
      runtimeRenderStrategy,
      runtimeProfile,
    ),
  );

  console.log(`微信小游戏包已生成：${outputDir}`);
}

function prepareOutputDir() {
  ensureGodotIgnoresGeneratedBuilds();
  try {
    fs.rmSync(outputDir, { recursive: true, force: true });
    return;
  } catch (error) {
    if (!error || !["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code)) {
      throw error;
    }
    console.warn(`微信包目录被占用，将在原目录内更新生成文件：${outputDir}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  for (const relativePath of [
    "game.js",
    "game.json",
    "godottsx.package.json",
    "project.config.json",
    "project.private.config.json",
    "README.md",
  ]) {
    fs.rmSync(path.join(outputDir, relativePath), { force: true });
  }
}

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(buildRoot, { recursive: true });
  fs.writeFileSync(path.join(buildRoot, ".gdignore"), "\n", "utf8");
}

function assertWebExport() {
  assertFile(minigameCompatSource, "缺少 GodotTSX 小游戏兼容层源码。");
  for (const filename of requiredWebFiles) {
    const filePath = path.join(webBuildDir, filename);
    assertFile(filePath, `缺少 Godot Web 导出文件：${filePath}。请先运行 npm run test:godot-web-export。`);
    const size = fs.statSync(filePath).size;
    if (size <= 0) {
      throw new Error(`Godot Web 导出文件为空：${filePath}`);
    }
  }
}

function readGodotWebExportMetadata() {
  const metadataPath = path.join(webBuildDir, webExportMetadataFile);
  if (!fs.existsSync(metadataPath)) {
    throw new Error(`缺少 Godot Web 导出元数据：${metadataPath}。请使用当前项目配置重新导出。`);
  }
  try {
    return JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  } catch (error) {
    throw new Error(`Godot Web 导出元数据无效：${metadataPath}：${error.message}`);
  }
}

function resolveMiniGameProfile(webExportMetadata, env = process.env) {
  const requested = String(env.GODOTTSX_WECHAT_PROFILE || env.GODOTTSX_MINIGAME_PROFILE || miniGameProfile.name).trim();
  if (requested && requested !== miniGameProfile.name) {
    throw new Error(
      `小游戏 profile 不匹配：配置为 ${miniGameProfile.name}，请求为 ${requested}。` +
        "请更新 godottsx.minigame.json，或使用匹配的 GODOTTSX_MINIGAME_PROFILE。",
    );
  }
  return miniGameProfile;
}

function assertCommercialMiniGameProfile(profile) {
  if (!profile || !profile.name || !profile.resourceSourceDir || !profile.godotMainScene) {
    throw new Error("微信商业小游戏包 profile 配置不完整。");
  }
  if (!profile.commercialPolicy || profile.commercialPolicy.canvasFallbackAllowed !== false || profile.commercialPolicy.directVisualOverlayAllowed !== false) {
    throw new Error(`微信商业小游戏包 profile 缺少禁止回退策略：${profile.name}`);
  }
}

function resolveGodotMainScene(profile, webExportMetadata, env = process.env) {
  const explicit = (env.GODOTTSX_GODOT_MAIN_SCENE || "").trim();
  return explicit || profile.godotMainScene;
}

function assertWebExportMatchesProfile(profile, godotMainScene, webExportMetadata) {
  const metadataProjectId = String(webExportMetadata.projectId || "").trim();
  const metadataConfigSha256 = String(webExportMetadata.projectConfigSha256 || "").trim();
  const metadataMainScene = String(webExportMetadata.mainScene || "").trim();
  const metadataProfile = String(webExportMetadata.profile || "").trim();
  if (metadataProjectId !== miniGameProjectConfig.projectId) {
    throw new Error(
      `Godot Web 导出项目 ID 不匹配：导出为 ${metadataProjectId || "未提供"}，配置为 ${miniGameProjectConfig.projectId}。` +
        "请使用当前 godottsx.minigame.json 重新导出，禁止混用其他项目的 Web 产物。",
    );
  }
  if (metadataConfigSha256 !== miniGameProjectConfig.projectConfigSha256) {
    throw new Error(
      `Godot Web 导出项目配置 SHA-256 不匹配：导出为 ${metadataConfigSha256 || "未提供"}，当前为 ${miniGameProjectConfig.projectConfigSha256}。` +
        "请重新导出 Godot Web 包。",
    );
  }
  if (metadataMainScene !== godotMainScene) {
    throw new Error(
        `Godot Web 导出主场景不匹配：导出为 ${metadataMainScene || "未提供"}，打包为 ${godotMainScene}。` +
          "请使用匹配的 GODOTTSX_WECHAT_PROFILE/GODOTTSX_GODOT_MAIN_SCENE 重新运行 npm run test:godot-web-export。",
    );
  }
  if (metadataProfile !== profile.name) {
    throw new Error(
        `Godot Web 导出 profile 不匹配：导出为 ${metadataProfile || "未提供"}，打包为 ${profile.name}。` +
          "请使用同一 profile 重新运行 npm run test:godot-web-export 和 npm run package:wechat-minigame。",
    );
  }
}

function createRuntimeProfile(profile, godotMainScene, minigameResources, webExportMetadata) {
  return {
    name: profile.name,
    projectId: profile.projectId,
    projectConfigSha256: profile.projectConfigSha256,
    projectName: profile.projectName,
    displayName: profile.displayName,
    acceptanceRole: profile.acceptanceRole,
    commercialPolicy: profile.commercialPolicy ? { ...profile.commercialPolicy } : null,
    sourceCommit: resolveCurrentGitCommit(),
    project: {
      id: miniGameProjectConfig.projectId,
      configSha256: miniGameProjectConfig.projectConfigSha256,
      mainScene: godotMainScene,
    },
    commercialProbe: miniGameProjectConfig.commercialProbe,
    godotMainScene,
    resourceSourceDir: normalizeManifestPath(minigameResources.sourceDir),
    resourceMode: minigameResources.mode,
    resources: minigameResources.resources.slice().sort(),
    scriptBusinessOwner: resolveScriptBusinessOwner(minigameResources.scriptSlotResources),
    scriptSlotResources: minigameResources.scriptSlotResources || {
      embeddedJsEngineIncluded: false,
      scripts: [],
      resources: [],
      packageResources: [],
    },
    webExport: webExportMetadata
      ? {
          profile: webExportMetadata.profile || null,
          mainScene: webExportMetadata.mainScene || null,
          projectId: webExportMetadata.projectId || null,
          projectConfigSha256: webExportMetadata.projectConfigSha256 || null,
          exportedAt: webExportMetadata.exportedAt || null,
          godot: webExportMetadata.godot || null,
        }
      : null,
  };
}

function resolveScriptBusinessOwner(scriptSlotResources) {
  const packageResources = scriptSlotResources && Array.isArray(scriptSlotResources.packageResources)
    ? scriptSlotResources.packageResources
    : [];
  return packageResources.some(resource => resource.businessOwner === "typescript") ? "typescript" : "";
}

function normalizeManifestPath(filePath) {
  if (!filePath) {
    return "";
  }
  const relative = path.relative(root, filePath);
  if (!relative.startsWith("..") && !path.isAbsolute(relative)) {
    return relative.replace(/\\/g, "/");
  }
  return String(filePath).replace(/\\/g, "/");
}

function compressWasmBrotliCached(rawWasmBytes) {
  const rawSha256 = sha256Buffer(rawWasmBytes);
  const cacheDir = path.join(os.tmpdir(), "godottsx-wasm-brotli-q11-cache");
  const cacheFile = path.join(cacheDir, `${rawSha256}.br`);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = fs.readFileSync(cacheFile);
      const decompressed = zlib.brotliDecompressSync(cached);
      if (decompressed.length === rawWasmBytes.length && Buffer.compare(decompressed, rawWasmBytes) === 0) {
        return cached;
      }
    } catch (_cacheError) {
      // 缓存损坏时回退重新压缩。
    }
  }
  const compressed = zlib.brotliCompressSync(rawWasmBytes);
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmpFile = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, compressed);
    fs.renameSync(tmpFile, cacheFile);
  } catch (_writeError) {
    // 临时目录只读或并发竞争不影响打包输出。
  }
  return compressed;
}

function createWechatPackagedGodotTarget(normalized, packaging) {
  if (packaging === "local" && normalized === "index.pck") {
    return "godot/index.pck.bin.txt";
  }
  return `godot/${normalized}`;
}

function createGodotWebAssets(remoteAssetBaseUrl, isStaticSingleWasm = false) {
  const assets = [];
  const wasmFunctionWrapperSignatures = new Set(baselineGodotWasmFunctionWrapperSignatures);
  for (const filePath of walkFiles(webBuildDir)) {
    const relative = path.relative(webBuildDir, filePath);
    const normalized = relative.replace(/\\/g, "/");
    const baseLower = path.basename(normalized).toLowerCase();
    if (
      baseLower === "index.html" ||
      baseLower === "index.audio.worklet.js" ||
      baseLower === "index.audio.position.worklet.js" ||
      baseLower === "index.png" ||
      baseLower === "index.icon.png" ||
      baseLower === "index.apple-touch-icon.png"
    ) {
      continue;
    }
    if (isStaticSingleWasm && (normalized === "index.side.wasm" || normalized === "godottsx_runtime.wasm")) {
      continue;
    }
    const packaging = shouldUseRemoteAsset(normalized, remoteAssetBaseUrl) ? "remote" : "local";
    const asset = {
      source: normalized,
      target: createWechatPackagedGodotTarget(normalized, packaging),
      size: fs.statSync(filePath).size,
      packaging,
    };
    const target = path.join(outputDir, asset.target);
    if (asset.packaging === "remote") {
      asset.remoteUrl = joinRemoteUrl(remoteAssetBaseUrl, asset.target, filePath);
      if (shouldEmbedRemoteAsset(filePath)) {
        asset.embeddedInGameJs = true;
        asset.inlineData = fs.readFileSync(filePath).toString("base64");
      }
    } else {
      assertInside(target, path.join(outputDir, "godot"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (normalized === "index.js") {
        const patchedRuntimeSource = patchGodotRuntimeJs(fs.readFileSync(filePath, "utf8"));
        const loweredRuntimeSource = lowerGodotRuntimeForWechatMinifier(patchedRuntimeSource);
        writeText(target, loweredRuntimeSource);
        if (!isStaticSingleWasm) {
          for (const signature of collectGodotRuntimeWasmFunctionSignatures(loweredRuntimeSource)) {
            wasmFunctionWrapperSignatures.add(signature);
          }
        }
      } else if (normalized === "index.pck") {
        const rawPckBytes = fs.readFileSync(filePath);
        fs.writeFileSync(target, rawPckBytes);
        const deflateTargetRel = "godot-pack/index.pck.deflate.bin.txt";
        const deflateTargetPath = path.join(outputDir, deflateTargetRel);
        assertInside(deflateTargetPath, path.join(outputDir, "godot-pack"));
        fs.mkdirSync(path.dirname(deflateTargetPath), { recursive: true });
        const deflatedBytes = zlib.deflateRawSync(rawPckBytes, { level: 9 });
        const verifiedInflated = inflateRawBytes(deflatedBytes, rawPckBytes.length);
        if (
          verifiedInflated.byteLength !== rawPckBytes.length ||
          Buffer.compare(
            Buffer.from(verifiedInflated.buffer, verifiedInflated.byteOffset, verifiedInflated.byteLength),
            rawPckBytes,
          ) !== 0
        ) {
          throw new Error("微信 Godot PCK deflate 压缩产物往返校验失败。");
        }
        fs.writeFileSync(deflateTargetPath, deflatedBytes);
        const deflateSha256 = sha256Buffer(deflatedBytes);
        assets.push({
          source: "index.pck.deflate.bin.txt",
          target: deflateTargetRel,
          size: deflatedBytes.length,
          rawSize: rawPckBytes.length,
          sha256: deflateSha256,
          contentType: "application/octet-stream",
          cacheKey: createAssetCacheKey(deflateTargetRel, deflateSha256),
          packaging: "local",
          generatedFrom: asset.target,
          contentEncoding: "deflate-raw",
        });
      } else if (/\.wasm$/i.test(normalized) && shouldCompressLocalWasm(normalized, remoteAssetBaseUrl)) {
        const rawWasmBytes = fs.readFileSync(filePath);
        fs.writeFileSync(target, rawWasmBytes);
        const compressedTarget = `${target}.br`;
        const compressedBytes = compressWasmBrotliCached(rawWasmBytes);
        const compressedSha256 = sha256Buffer(compressedBytes);
        fs.writeFileSync(compressedTarget, compressedBytes);
        assets.push({
          source: `${normalized}.br`,
          target: `godot/${normalized}.br`,
          size: compressedBytes.length,
          sha256: compressedSha256,
          contentType: contentTypeForPath(`${normalized}.br`),
          cacheKey: createAssetCacheKey(`godot/${normalized}.br`, compressedSha256),
          packaging: "local",
          generatedFrom: `godot/${normalized}`,
          contentEncoding: "br",
        });
        if (!isStaticSingleWasm) {
          const dylinkTargetRel = `godot/${normalized}.dylink.bin.txt`;
          const dylinkBytes = extractWasmDylinkMetadataBytes(rawWasmBytes);
          const dylinkSha256 = sha256Buffer(dylinkBytes);
          fs.writeFileSync(path.join(outputDir, dylinkTargetRel), dylinkBytes);
          assets.push({
            source: `${normalized}.dylink.bin.txt`,
            target: dylinkTargetRel,
            size: dylinkBytes.length,
            sha256: dylinkSha256,
            contentType: "application/octet-stream",
            cacheKey: createAssetCacheKey(dylinkTargetRel, dylinkSha256),
            packaging: "local",
            generatedFrom: `godot/${normalized}`,
            metadataFor: `godot/${normalized}`,
          });
        }
      } else {
        fs.copyFileSync(filePath, target);
      }
    }
    asset.sha256 = sha256File(filePath);
    asset.contentType = contentTypeForPath(normalized);
    asset.cacheKey = createAssetCacheKey(asset.target, asset.sha256);
    assets.push(asset);
  }
  if (!isStaticSingleWasm) {
    assets.push(...createGodotWasmFunctionWrapperAssets(wasmFunctionWrapperSignatures));
  }
  return assets.sort((a, b) => a.target.localeCompare(b.target));
}

function createGodotWasmFunctionWrapperAssets(signatures) {
  const assets = [];
  for (const signature of Array.from(signatures).sort()) {
    const bytes = createWasmFunctionWrapperBytes(signature);
    const target = `godot/godottsx-wasm-function-wrappers/jsfunc-${sanitizeWasmFunctionSignature(signature)}.wasm`;
    const targetPath = path.join(outputDir, target);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, bytes);
    const digest = sha256Buffer(bytes);
    assets.push({
      source: `generated:wasm-function-wrapper:${signature}`,
      target,
      size: bytes.length,
      packaging: "local",
      sha256: digest,
      contentType: "application/wasm",
      cacheKey: createAssetCacheKey(target, digest),
      generatedFrom: "emscripten-convertJsFunctionToWasm",
      signature,
    });
  }
  return assets;
}

function createWasmFunctionWrapperMap(assets) {
  const wrappers = {};
  for (const asset of assets) {
    if (asset.generatedFrom === "emscripten-convertJsFunctionToWasm" && asset.signature) {
      wrappers[asset.signature] = asset.target;
    }
  }
  return wrappers;
}

function collectGodotRuntimeWasmFunctionSignatures(source) {
  const signatures = new Set();
  for (const pattern of [
    /\.sig\s*=\s*"([vifdjpe]+)"/g,
    /\.sig\s*=\s*'([vifdjpe]+)'/g,
    /addFunction\([^)\n]+,\s*"([vifdjpe]+)"\)/g,
    /addFunction\([^)\n]+,\s*'([vifdjpe]+)'\)/g,
  ]) {
    let match;
    while ((match = pattern.exec(source))) {
      if (isValidWasmFunctionSignature(match[1])) {
        signatures.add(match[1]);
      }
    }
  }
  return new Set(Array.from(signatures).sort());
}

function isValidWasmFunctionSignature(signature) {
  const value = String(signature || "");
  return /^[vifdjpe][ifdjpe]*$/.test(value);
}

function createWasmFunctionWrapperBytes(signature) {
  const sig = String(signature || "");
  if (!sig) {
    throw new Error("缺少 WASM 函数包装签名。");
  }
  return Uint8Array.from([
    0, 97, 115, 109,
    1, 0, 0, 0,
    1,
    ...uleb128EncodeWithLen([
      1,
      96,
      ...generateWasmTypePack(sig.slice(1)),
      ...generateWasmTypePack(sig[0] === "v" ? "" : sig[0]),
    ]),
    2, 7,
    1,
    1, 101,
    1, 102,
    0, 0,
    7, 5,
    1,
    1, 102,
    0, 0,
  ]);
}

function uleb128EncodeWithLen(values) {
  const length = values.length;
  if (length >= 16384) {
    throw new Error(`WASM 函数包装类型段过大：${length}`);
  }
  return [length % 128 | 128, length >> 7, ...values];
}

function generateWasmTypePack(types) {
  return uleb128EncodeWithLen(Array.from(String(types || ""), type => {
    const code = wasmTypeCode(type);
    if (!code) {
      throw new Error(`WASM 函数包装签名包含无效字符：${type}`);
    }
    return code;
  }));
}

function wasmTypeCode(type) {
  return {
    i: 127,
    p: 127,
    j: 126,
    f: 125,
    d: 124,
    e: 111,
  }[type];
}

function sanitizeWasmFunctionSignature(signature) {
  const value = String(signature || "unknown").replace(/[^A-Za-z0-9_.$-]/g, "_");
  return value || "unknown";
}

function resolveGodotMainPack(assets) {
  const mainPackAsset = assets.find(asset => asset.source === "index.pck");
  return mainPackAsset ? mainPackAsset.target : "godot/index.pck";
}

function createFileSizeMap(assets) {
  const fileSizes = {};
  for (const asset of assets) {
    if (asset.target.endsWith(".wasm") || asset.source === "index.pck") {
      fileSizes[asset.target] = asset.size;
    }
  }
  return fileSizes;
}

function createRemoteAssetMap(assets) {
  const remoteAssets = {};
  for (const asset of assets) {
    if (asset.packaging === "remote") {
      remoteAssets[asset.target] = asset.remoteUrl;
    }
  }
  return remoteAssets;
}

function createEmbeddedAssetMap(assets) {
  const embeddedAssets = {};
  for (const asset of assets) {
    if (asset.embeddedInGameJs && asset.inlineData) {
      embeddedAssets[asset.target] = asset.inlineData;
    }
  }
  return embeddedAssets;
}

function createCompressedWasmMap(assets) {
  const compressedWasm = {};
  for (const asset of assets) {
    if (asset.packaging === "local" && asset.target.endsWith(".wasm.br") && asset.generatedFrom) {
      compressedWasm[asset.generatedFrom] = asset.target;
    }
  }
  return compressedWasm;
}

function createWasmMetadataMap(assets) {
  const metadataMap = {};
  for (const asset of assets) {
    if (asset.packaging === "local" && asset.metadataFor && asset.target.endsWith(".dylink.bin.txt")) {
      metadataMap[asset.metadataFor] = asset.target;
    }
  }
  return metadataMap;
}

function createCompressedPackMap(assets) {
  const packMap = {};
  for (const asset of assets) {
    if (asset.packaging === "local" && asset.contentEncoding === "deflate-raw" && asset.generatedFrom) {
      packMap[asset.generatedFrom] = {
        target: asset.target,
        rawSize: asset.rawSize,
      };
    }
  }
  return packMap;
}

function createGodotSubpackageEntryJs() {
  return `"use strict";\n// 微信小游戏 godot 分包入口模块。\nmodule.exports = true;\n`;
}

function createGodotPackSubpackageEntryJs() {
  return `"use strict";\n// 微信小游戏 godot-pack 资源分包入口模块。\nmodule.exports = true;\n`;
}

function createJsResourcesSubpackageEntryJs() {
  return `"use strict";\n// 微信小游戏 GodotTSX 业务资源分包入口模块。\nmodule.exports = true;\n`;
}

function lowerGodotRuntimeForWechatMinifier(sourceText) {
  const ts = require(path.join(root, "node_modules", "typescript"));
  const transpiled = ts.transpileModule(sourceText, {
    compilerOptions: {
      allowJs: true,
      target: ts.ScriptTarget.ES2019,
      module: ts.ModuleKind.None,
      removeComments: true,
    },
    fileName: "index.js",
  }).outputText;
  return transpiled
    .split(/\r?\n/)
    .map(line => line.replace(/^[ \t]+/, ""))
    .filter(Boolean)
    .join("\n") + "\n";
}

function createGameJsRuntimeProfile(runtimeProfile) {
  if (!runtimeProfile || !runtimeProfile.commercialPolicy) {
    return runtimeProfile;
  }
  const profile = {
    ...runtimeProfile,
    commercialPolicy: {
      ...runtimeProfile.commercialPolicy,
    },
  };
  delete profile.commercialPolicy.directVisualOverlayAllowed;
  return profile;
}

function createGameJs(
  fileSizes,
  remoteAssetMap,
  embeddedAssetMap,
  compressedWasmMap,
  wasmMetadataMap,
  compressedPackMap,
  wasmFunctionWrapperMap,
  runtimeLogEndpoint,
  runtimeLogSession,
  renderStrategy,
  runtimeProfile,
  godotMainPack,
  isStaticSingleWasm = false,
) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n    ");
  const remoteAssetMapJson = JSON.stringify(remoteAssetMap, null, 2).replace(/\n/g, "\n    ");
  const embeddedAssetMapJson = JSON.stringify(embeddedAssetMap, null, 2).replace(/\n/g, "\n    ");
  const compressedWasmMapJson = JSON.stringify(compressedWasmMap, null, 2).replace(/\n/g, "\n    ");
  const wasmMetadataMapJson = JSON.stringify(wasmMetadataMap, null, 2).replace(/\n/g, "\n    ");
  const compressedPackMapJson = JSON.stringify(compressedPackMap, null, 2).replace(/\n/g, "\n    ");
  const wasmFunctionWrapperMapJson = JSON.stringify(wasmFunctionWrapperMap, null, 2).replace(/\n/g, "\n    ");
  const runtimeLogEndpointJson = JSON.stringify(runtimeLogEndpoint);
  const runtimeLogSessionJson = JSON.stringify(runtimeLogSession);
  const wasmInstantiateModeJson = JSON.stringify((process.env.WECHAT_MINIGAME_WASM_INSTANTIATE_MODE || "path").trim().toLowerCase());
  const runtimeProfileJson = JSON.stringify(createGameJsRuntimeProfile(runtimeProfile), null, 2).replace(/\n/g, "\n    ");
  const renderStrategyJson = JSON.stringify(renderStrategy, null, 2).replace(/\n/g, "\n    ");
  const godotMainPackJson = JSON.stringify(godotMainPack);
  const godotProjectNameJson = JSON.stringify(runtimeProfile.projectName);
  const profileRuntimeSource = createProfileRuntimeSource(runtimeProfile);
  const runtimeEvidenceChannelSource = createRuntimeEvidenceChannelSource();
  const source = `(function bootGodotTSXGodotMiniGame() {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : this;
  root.__godottsxRemoteGodotAssets = ${remoteAssetMapJson};
  root.__godottsxEmbeddedGodotAssets = ${embeddedAssetMapJson};
  root.__godottsxCompressedGodotWasmAssets = ${compressedWasmMapJson};
  root.__godottsxWasmMetadataAssets = ${wasmMetadataMapJson};
  root.__godottsxCompressedGodotPackAssets = ${compressedPackMapJson};
  root.__godottsxGodotWasmFunctionWrappers = ${wasmFunctionWrapperMapJson};
  root.__godottsxRuntimeLogEndpoint = ${runtimeLogEndpointJson};
  root.__godottsxRuntimeLogSession = ${runtimeLogSessionJson};
  root.__godottsxWasmInstantiateMode = ${wasmInstantiateModeJson};
  root.__godottsxRenderStrategy = ${renderStrategyJson};
  root.__godottsxMiniGameProfile = ${runtimeProfileJson};
  root.__godottsxRuntimeLogs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs : [];
  const IMMEDIATE_PERSIST_RUNTIME_LOG_SOURCES = {
    "game-entry": true,
    "godot-subpackage-load-passed": true,
    "webassembly-instantiate-started": true,
    "webassembly-instantiate-passed": true,
    "webassembly-instantiate-failed": true,
    "godot-started": true,
    "godottsx-startup-summary": true,
    "typed-abi-v2-contract-passed": true,
    "typed-abi-v2-contract-failed": true,
    "webgl-frame-pixel-probe": true
  };
  let runtimeLogPersistTimer = null;
  root.__godottsxRecordRuntimeLog = recordRuntimeLog;
  root.__godottsxEmitRuntimeLog = recordRuntimeLog;
${runtimeEvidenceChannelSource}
  installGodotEventReceiverRoots();
  const seenHighFrequencyGodotEvents = Object.create(null);
  function receiveGodotEvent(event) {
    if (
      typeof event === "string" &&
      typeof root.__godottsxCanSkipPhysicsUpdate === "function" &&
      root.__godottsxCanSkipPhysicsUpdate() &&
      event.indexOf('"type":"godot.behaviour.physics_update"') >= 0
    ) {
      const diagnosticsActive = Boolean(root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession);
      if (!diagnosticsActive || seenHighFrequencyGodotEvents["godot.behaviour.physics_update"]) {
        return null;
      }
    }
    if (
      typeof event === "string" &&
      typeof root.__godottsxTryFastUpdateTick === "function"
    ) {
      const diagnosticsActive = Boolean(root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession);
      if (
        (!diagnosticsActive || seenHighFrequencyGodotEvents["godot.behaviour.update"]) &&
        root.__godottsxTryFastUpdateTick(event)
      ) {
        return null;
      }
    }
    const normalized = normalizeGodotEvent(event);
    if (!normalized) {
      recordRuntimeLog("warn", "godot-event-ignored", {
        reason: "invalid-event",
        rawType: typeof event,
        isArray: Array.isArray(event)
      });
      return null;
    }
    const innerEventType = String(
      (normalized.payload && normalized.payload.eventType) || normalized.type || ""
    );
    const isHighFrequencyTick =
      innerEventType === "godot.behaviour.physics_update" ||
      innerEventType === "godot.behaviour.update";
    if (!isHighFrequencyTick) {
      recordRuntimeLog("info", "godot-event", normalized);
    } else if (
      (root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession) &&
      !seenHighFrequencyGodotEvents[innerEventType]
    ) {
      seenHighFrequencyGodotEvents[innerEventType] = true;
      recordRuntimeLog("info", "godot-event", normalized);
    }
    if (typeof root.__godottsxForwardMiniGameGodotEvent === "function") {
      root.__godottsxForwardMiniGameGodotEvent(normalized, resolveGodotTypedAbiBridge);
    } else {
      releaseDroppedGodotEventRefHandles(normalized);
    }
    return normalized;
  }
  function collectDroppedGodotEventRefHandles(value, depth, seenKeys, outHandles) {
    if (depth > 12 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        collectDroppedGodotEventRefHandles(value[i], depth + 1, seenKeys, outHandles);
      }
      return;
    }
    if (
      value.refCounted === true &&
      (value.__godottsxBackendTypedObjectRef === true || value.__godotType === "ObjectRef")
    ) {
      let h = value.typedObjectHandle;
      if (typeof value.typedObjectHandleLo === "number" && typeof value.typedObjectHandleHi === "number") {
        const lo = value.typedObjectHandleLo >>> 0;
        const hi = value.typedObjectHandleHi >>> 0;
        h = hi <= 0x1fffff ? (hi * 4294967296 + lo) : (typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo));
      }
      if ((typeof h === "number" || typeof h === "bigint") && Number(h) > 0) {
        const key = String(h);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          outHandles.push(h);
        }
      }
      return;
    }
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      collectDroppedGodotEventRefHandles(value[keys[i]], depth + 1, seenKeys, outHandles);
    }
  }
  function releaseDroppedGodotEventRefHandles(ev) {
    if (!ev || typeof ev !== "object" || !ev.payload || typeof ev.payload !== "object") return;
    const handles = [];
    collectDroppedGodotEventRefHandles(ev.payload, 0, new Set(), handles);
    if (handles.length === 0) return;
    let bridge = null;
    try {
      bridge = resolveGodotTypedAbiBridge();
    } catch {
      bridge = null;
    }
    if (bridge && typeof bridge.freeObject === "function") {
      for (let i = 0; i < handles.length; i += 1) {
        try {
          bridge.freeObject(handles[i]);
        } catch {}
      }
    }
  }
  root.__godottsxTypedAbiV2Contract = { status: "pending" };

  try {
    recordRuntimeLog("info", "game-entry", {
      remoteAssetCount: Object.keys(root.__godottsxRemoteGodotAssets || {}).length,
      renderStrategy: root.__godottsxRenderStrategy && root.__godottsxRenderStrategy.mode,
      profile: root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name,
      mainScene: root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.godotMainScene
    });
    recordRuntimeLog("info", "wechat-godot-boot-started", {});
    recordRuntimeLog("info", "render-strategy-selected", root.__godottsxRenderStrategy);
    recordRuntimeLog("info", "profile-selected", root.__godottsxMiniGameProfile);

    require("./adapter/godottsx-minigame-compat.js");
    recordRuntimeLog("info", "godottsx-minigame-compat-required", {});

    require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", {});

    require("./adapter/wechat-godot-adapter.js");
    recordRuntimeLog("info", "adapter-required", {});

    const canvas =
      typeof root.__godottsxCreateCanvas === "function"
        ? root.__godottsxCreateCanvas("godot-canvas")
        : null;

    function loadSingleSubpackage(subpackageName) {
      return new Promise(function loadSubpackagePromise(resolve, reject) {
        root.wx.loadSubpackage({
          name: subpackageName,
          success: function onSubpackageSuccess(res) {
            recordRuntimeLog("info", "godot-subpackage-load-passed", {
              name: subpackageName,
              errMsg: res && res.errMsg ? String(res.errMsg) : "ok"
            });
            resolve();
          },
          fail: function onSubpackageFail(err) {
            const detail = err && err.errMsg ? String(err.errMsg) : String(err || "未知分包错误");
            recordRuntimeLog("error", "godot-subpackage-load-failed", { name: subpackageName, detail: detail });
            reject(new Error("微信小游戏加载分包失败（" + subpackageName + "）：" + detail));
          }
        });
      });
    }

    function loadGodotSubpackageIfNeeded() {
      if (!root.wx || typeof root.wx.loadSubpackage !== "function") {
        return Promise.resolve();
      }
      const subpackageNames = ["godot", "godottsx-resources"];
      if (Object.keys(root.__godottsxCompressedGodotPackAssets || {}).length > 0) {
        subpackageNames.splice(1, 0, "godot-pack");
      }
      recordRuntimeLog("info", "godot-subpackage-load-started", {
        names: subpackageNames
      });
      return Promise.all(subpackageNames.map(loadSingleSubpackage));
    }

    function yieldToHostEventLoop(delayMs) {
      return new Promise(function waitHostTick(resolve) {
        if (typeof root.setTimeout === "function") {
          root.setTimeout(resolve, delayMs > 0 ? delayMs : 0);
          return;
        }
        resolve();
      });
    }

    root.__godottsxGodotStartPromise = loadGodotSubpackageIfNeeded()
      .then(function yieldAfterSubpackages() {
        return yieldToHostEventLoop(16);
      })
      .then(function bootGodotAfterSubpackage() {
      require("./godot/index.js");
      recordRuntimeLog("info", "godot-runtime-required", { engineType: typeof root.Engine });

      const Engine = root.Engine;
      if (typeof Engine !== "function") {
        throw new Error("godot/index.js 未暴露 Godot Engine 构造函数。");
      }

      const engine = new Engine({
        canvas,
        executable: "godot/index",
        mainPack: ${godotMainPackJson},
        staticSingleWasm: ${JSON.stringify(isStaticSingleWasm)},
        hasSideWasm: ${JSON.stringify(!isStaticSingleWasm)},
        dynamicLibraries: ${isStaticSingleWasm ? "[]" : '["godot/index.side.wasm", "godot/godottsx_runtime.wasm"]'},
        gdextensionLibs: ${isStaticSingleWasm ? "[]" : '["godot/godottsx_runtime.wasm"]'},
        args: Array.isArray(root.__godottsxRenderStrategy.engineArgs) ? root.__godottsxRenderStrategy.engineArgs : [],
        canvasResizePolicy: 2,
        focusCanvas: true,
        serviceWorker: "",
        persistentPaths: [],
        fileSizes: ${fileSizesJson},
        onPrint: function onPrint(message) {
          recordRuntimeLog("info", "godot-print", { message: String(message || "") });
          console.log("[Godot]", message);
        },
        onPrintError: function onPrintError(message) {
          const text = String(message || "");
          recordRuntimeLog("error", "godot-print-error", { message: text });
          const renderBlocker = classifyGodotRendererBlocker(text);
          if (renderBlocker) {
            recordRuntimeLog("error", "godot-render-blocked", renderBlocker);
          }
          console.error("[Godot 日志]", message);
        }
      });

      root.__godottsxGodotEngine = engine;
      recordRuntimeLog("info", "engine-created", { hasCanvas: Boolean(canvas) });
      let startupDiagnosticsRecorded = false;
      function recordStartupDiagnosticsOnce(reason) {
        if (startupDiagnosticsRecorded) {
          return;
        }
        startupDiagnosticsRecorded = true;
        const summary = createStartupSummary(canvas);
        recordRuntimeLog("info", "godot-started", { reason: reason || "engine-start" });
        recordRuntimeLog("info", "godottsx-startup-summary", summary);
        try {
          console.info("[GodotTSX]", "godottsx-startup-summary", summary);
        } catch (error) {
          // Console output is diagnostic-only; runtime log storage remains authoritative.
        }
      }
      return yieldToHostEventLoop(16).then(function startEngineAfterYield() {
        return engine.startGame();
      }).then(function onStarted() {
        recordStartupDiagnosticsOnce("engine-start-promise");
        recordRuntimeLog("info", "typed-abi-v2-contract-started", { reason: "engine-start-promise" });
        root.__godottsxGodotTypedAbiV2ContractPromise = validateTypedAbiV2Contract();
        return root.__godottsxGodotTypedAbiV2ContractPromise;
      });
    }).catch(function onStartError(error) {
      recordRuntimeLog("error", "godot-start-failed", error);
      console.error("[GodotTSX] Godot 启动失败", error);
      throw error;
    });
  } catch (error) {
    recordRuntimeLog("error", "game-boot-error", error);
    throw error;
  }

  function normalizeGodotEvent(event) {
    if (typeof event === "string") {
      try {
        return normalizeGodotEvent(JSON.parse(event));
      } catch (error) {
        return null;
      }
    }
    if (Array.isArray(event)) {
      return event.length > 0 ? normalizeGodotEvent(event[0]) : null;
    }
    if (!event || typeof event !== "object" || typeof event.type !== "string") {
      return null;
    }
    return event;
  }

  const eventUtf8Decoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8") : null;
  function decodeGodotEventUtf8View(heapU8, ptr, len) {
    const start = ptr >>> 0;
    const size = len | 0;
    if (!heapU8 || size <= 0) return "";
    const end = start + size;
    if (eventUtf8Decoder) return eventUtf8Decoder.decode(heapU8.subarray(start, end));
    let out = "";
    let i = start;
    while (i < end) {
      const b0 = heapU8[i++];
      if (b0 < 0x80) out += String.fromCharCode(b0);
      else if ((b0 & 0xe0) === 0xc0 && i < end) out += String.fromCharCode(((b0 & 0x1f) << 6) | (heapU8[i++] & 0x3f));
      else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
        const b1 = heapU8[i++], b2 = heapU8[i++];
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
        const c1 = heapU8[i++], c2 = heapU8[i++], c3 = heapU8[i++];
        const cp = (((b0 & 0x07) << 18) | ((c1 & 0x3f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f)) - 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  }
  function receiveGodotEventUtf8(heapU8, ptr, len) {
    if (typeof root.__godottsxReceiveGodotEvent !== "function") return 0;
    const raw = decodeGodotEventUtf8View(heapU8, ptr, len);
    if (raw) root.__godottsxReceiveGodotEvent(raw);
    return 1;
  }

  function installGodotEventReceiverRoots() {
    receiveGodotEvent.__godottsxDefaultEventReceiver = true;
    root.__godottsxReceiveGodotEvent = receiveGodotEvent;
    root.__godottsxReceiveGodotEventUtf8 = receiveGodotEventUtf8;
    const wechatWindow =
      typeof window !== "undefined" && window && typeof window === "object"
        ? window
        : root.window && typeof root.window === "object"
          ? root.window
          : null;
    if (wechatWindow && wechatWindow !== root) {
      wechatWindow["__godottsxReceiveGodotEvent"] = receiveGodotEvent;
      wechatWindow["__godottsxReceiveGodotEventUtf8"] = receiveGodotEventUtf8;
    }
    const gameGlobal =
      typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
        ? GameGlobal
        : root.GameGlobal && typeof root.GameGlobal === "object"
          ? root.GameGlobal
          : null;
    if (gameGlobal && gameGlobal !== root && gameGlobal !== wechatWindow) {
      gameGlobal["__godottsxReceiveGodotEvent"] = receiveGodotEvent;
      gameGlobal["__godottsxReceiveGodotEventUtf8"] = receiveGodotEventUtf8;
    }
  }

${profileRuntimeSource}
${createGodotRendererBlockerClassifierSource()}

  function waitForGodotTypedAbiDispatcher() {
    const timeoutMs = Number(root.__godottsxTypedAbiV2ContractTimeoutMs || 15000);
    const startedAt = Date.now();
    return new Promise(function waitForDispatcher(resolve, reject) {
      function pollDispatcher() {
        if (resolveGodotTypedAbiBridge() !== null) {
          resolve();
          return;
        }
        if (Date.now() - startedAt > timeoutMs) {
          const state = describeGodotTypedAbiBridgeState();
          recordRuntimeLog("error", "typed-abi-v2-dispatcher-unavailable", state);
          reject(new Error("等待 Godot typed ABI 调度器超时：" + JSON.stringify(state)));
          return;
        }
        setTimeout(pollDispatcher, 100);
      }
      pollDispatcher();
    });
  }

  function resolveGodotMainModule() {
    const platformGlobal =
      typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
        ? GameGlobal
        : root.GameGlobal && typeof root.GameGlobal === "object"
          ? root.GameGlobal
          : null;
    const candidates = [root, platformGlobal, root.wx];
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      if (candidate && typeof candidate === "object" && candidate.__godottsxGodotModule) {
        return candidate.__godottsxGodotModule;
      }
    }
    return null;
  }

  function resolveGodotTypedAbiBridge() {
    const mainModule = resolveGodotMainModule();
    const dynamicExports = mainModule && mainModule.__godottsxDynamicLibraryExports;
    const staticExports = mainModule && (mainModule.__godottsxStaticWasmExports || mainModule.wasmExports);
    const sideExports = (dynamicExports && (
      dynamicExports["godot/godottsx_runtime.wasm"] || dynamicExports["godottsx_runtime.wasm"]
    )) || staticExports;
    if (!mainModule || !sideExports ||
        typeof sideExports.godottsx_typed_abi_version !== "function" ||
        typeof sideExports.godottsx_typed_abi_capabilities !== "function" ||
        typeof sideExports.godottsx_typed_abi_runtime_id !== "function") {
      return null;
    }
    const runtimeId = Number(sideExports.godottsx_typed_abi_runtime_id()) >>> 0;
    if (runtimeId === 0) {
      return null;
    }
    if (root.__godottsxTypedAbiV2Bridge && root.__godottsxTypedAbiV2Bridge.runtimeId === runtimeId) {
      return root.__godottsxTypedAbiV2Bridge;
    }
    const module = Object.assign(Object.create(null), sideExports);
    module.runtimeId = runtimeId;
    module.mainModule = mainModule;
    module.wasmMemory = mainModule.wasmMemory || mainModule.HEAPU8 && mainModule.HEAPU8.buffer;
    module.HEAPU8 = mainModule.HEAPU8;
    module._malloc = sideExports.godottsx_typed_abi_alloc;
    module._free = sideExports.godottsx_typed_abi_free;
    root.__godottsxGodotWasmModule = module;
    root.__godottsxGodotTypedDispatcher = module;
    const sdk = require("./mini-game-host/shared-sdk/godot-typed-abi.js");
    root.__godottsxTypedAbiV2Bridge = sdk.createTypedAbiBridge({ module: module });
    return root.__godottsxTypedAbiV2Bridge;
  }

  function describeGodotTypedAbiBridgeState() {
    const mainModule = resolveGodotMainModule();
    const dynamicExports = mainModule && mainModule.__godottsxDynamicLibraryExports;
    const dynamicLibraryExportKeys = dynamicExports && typeof dynamicExports === "object"
      ? Object.keys(dynamicExports)
      : [];
    const staticExports = mainModule && (mainModule.__godottsxStaticWasmExports || mainModule.wasmExports);
    const sideExports = (dynamicExports && (
      dynamicExports["godot/godottsx_runtime.wasm"] || dynamicExports["godottsx_runtime.wasm"]
    )) || staticExports;
    const sideModuleExportKeys = sideExports && typeof sideExports === "object"
      ? Object.keys(sideExports).filter(function keepGodotTSXExport(name) {
          return String(name).indexOf("godottsx_") === 0;
        }).sort()
      : [];
    let runtimeId = null;
    let runtimeIdError = "";
    if (sideExports && typeof sideExports.godottsx_typed_abi_runtime_id === "function") {
      try {
        runtimeId = Number(sideExports.godottsx_typed_abi_runtime_id()) >>> 0;
      } catch (error) {
        runtimeIdError = error && error.message ? String(error.message) : String(error || "");
      }
    }
    return {
      moduleAvailable: Boolean(mainModule),
      dynamicLibraryExportKeys,
      staticWasmExportsAvailable: Boolean(staticExports),
      sideModuleAvailable: Boolean(sideExports),
      sideModuleExportKeys,
      abiVersionExportType: typeof (sideExports && sideExports.godottsx_typed_abi_version),
      capabilitiesExportType: typeof (sideExports && sideExports.godottsx_typed_abi_capabilities),
      runtimeIdExportType: typeof (sideExports && sideExports.godottsx_typed_abi_runtime_id),
      runtimeId,
      runtimeIdError
    };
  }

  function recordRuntimeLog(level, source, detail) {
    const entry = {
      level,
      source,
      detail: normalizeRuntimeLogValue(detail),
      session: String(root.__godottsxRuntimeLogSession || ""),
      timestamp: Date.now()
    };
    try {
      const logs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs : [];
      logs.push(entry);
      if (logs.length > 200) {
        logs.splice(0, logs.length - 200);
      }
      root.__godottsxRuntimeLogs = logs;
    } catch (error) {
      // Runtime diagnostics must not break startup.
    }

    persistRuntimeLogSnapshot(entry);

    const endpoint = String(root.__godottsxRuntimeLogEndpoint || "");
    if (!endpoint || !root.wx || typeof root.wx.request !== "function") {
      return;
    }
    try {
      if (typeof root.__godottsxRecordHostActivity === "function") {
        root.__godottsxRecordHostActivity("game-runtime-log.request", { endpoint, source });
      }
      root.wx.request({
        url: endpoint,
        method: "POST",
        header: {
          "content-type": "application/json"
        },
        data: entry,
        fail: function ignoreRuntimeLogRequestFailure() {},
        complete: function completeRuntimeLogRequest() {}
      });
    } catch (error) {
      // Keep logging best-effort in host runtimes.
    }
  }

  function createStartupSummary(canvas) {
    const profile = root.__godottsxMiniGameProfile || {};
    const renderStrategy = root.__godottsxRenderStrategy || {};
    return {
      event: "godottsx-startup-summary",
      schemaVersion: 1,
      status: "ok",
      platform: { id: "wechat", kind: "minigame" },
      runtimeBackend: { id: "wechat-minigame", kind: "minigame-host", engine: "wechat-jsvm" },
      godot: { project: ${godotProjectNameJson}, mainScene: profile.godotMainScene || "" },
      typescript: { scriptSlots: true, businessOwner: "typescript" },
      render: { strategy: renderStrategy.mode || "unknown", canvas: describeCanvas(canvas) },
      package: { profile: profile.name || "default", resources: "expanded" },
      debugProbeRoots: describeDebugProbeRoots(),
      diagnostics: { errorCount: countRuntimeLogsByLevel("error"), warningCount: countRuntimeLogsByLevel("warn") }
    };
  }

  function describeDebugProbeRoots() {
    const roots = [
      ["root", root],
      ["globalThis", safeRead(root, "globalThis")],
      ["window", safeRead(root, "window")],
      ["self", safeRead(root, "self")],
      ["GameGlobal", safeRead(root, "GameGlobal")],
      ["wx", safeRead(root, "wx")],
      ["console", safeRead(root, "console")]
    ];
    const result = {};
    roots.forEach(function describeProbeRoot(entry) {
      const name = entry[0];
      const value = entry[1];
      result[name] = {
        present: Boolean(value),
        inputProbe: Boolean(value && typeof value.__godottsxInputProbeState === "function"),
        adapter: Boolean(value && value.__godottsxWechatGodotAdapter),
        canvas: Boolean(value && value.canvas)
      };
    });
    return result;
  }

  function safeRead(target, name) {
    try {
      return target && target[name];
    } catch (error) {
      return undefined;
    }
  }

  function countRuntimeLogsByLevel(level) {
    return root.__godottsxRuntimeLogs.filter(function byLevel(entry) {
      return entry && entry.level === level;
    }).length;
  }

  function describeCanvas(canvas) {
    if (!canvas) {
      return { present: false };
    }
    return {
      present: true,
      id: String(canvas.id || ""),
      width: Number(canvas.width || 0),
      height: Number(canvas.height || 0),
      clientWidth: Number(canvas.clientWidth || 0),
      clientHeight: Number(canvas.clientHeight || 0),
      styleWidth: canvas.style && canvas.style.width ? String(canvas.style.width) : "",
      styleHeight: canvas.style && canvas.style.height ? String(canvas.style.height) : "",
      hasGetContext: typeof canvas.getContext === "function"
    };
  }

  function persistRuntimeLogSnapshot(entry) {
    const session = String(root.__godottsxRuntimeLogSession || "");
    if (!session || !root.wx || !root.wx.env || !root.wx.env.USER_DATA_PATH || typeof root.wx.getFileSystemManager !== "function") {
      return;
    }
    try {
      const fsManager = root.wx.getFileSystemManager();
      if (!fsManager) {
        return;
      }
      const safeSession = session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
      const filePath = String(root.wx.env.USER_DATA_PATH).replace(/\\/+$/, "") + "/godottsx-runtime-log-" + safeSession + ".json";
      const hasAsyncWrite = typeof fsManager.writeFile === "function";
      const source = String(entry && entry.source || "");
      const immediate =
        !hasAsyncWrite ||
        !entry ||
        entry.level === "error" ||
        Boolean(IMMEDIATE_PERSIST_RUNTIME_LOG_SOURCES[source]);
      if (immediate) {
        if (runtimeLogPersistTimer && typeof root.clearTimeout === "function") {
          root.clearTimeout(runtimeLogPersistTimer);
          runtimeLogPersistTimer = null;
        }
        if (typeof fsManager.writeFileSync === "function") {
          const logs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs.slice(-200) : [];
          const evidence = Array.isArray(root.__godottsxRuntimeEvidence) ? root.__godottsxRuntimeEvidence.slice(-8) : [];
          fsManager.writeFileSync(filePath, JSON.stringify({ session, logs, evidence }), "utf8");
        }
        return;
      }
      if (runtimeLogPersistTimer || typeof root.setTimeout !== "function") {
        return;
      }
      runtimeLogPersistTimer = root.setTimeout(function flushGameRuntimeLogSnapshotAsync() {
        runtimeLogPersistTimer = null;
        try {
          const logs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs.slice(-200) : [];
          const evidence = Array.isArray(root.__godottsxRuntimeEvidence) ? root.__godottsxRuntimeEvidence.slice(-8) : [];
          fsManager.writeFile({
            filePath,
            data: JSON.stringify({ session, logs, evidence }),
            encoding: "utf8",
            fail: function ignoreWriteFailure() {}
          });
        } catch (writeError) {
          // Async persistence is best-effort.
        }
      }, 250);
    } catch (error) {
      // Persistent diagnostics are best-effort and must never affect game startup.
    }
  }

  function normalizeRuntimeLogValue(value, depth, seen) {
    if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    const nextDepth = Number(depth) || 0;
    if (value instanceof Error || isErrorLike(value)) {
      return {
        name: value.name,
        message: value.message,
        stack: value.stack
      };
    }
    if (nextDepth >= 4) {
      return String(value);
    }
    const visited = seen || new WeakSet();
    if (Array.isArray(value)) {
      return value.slice(0, 20).map(function mapRuntimeLogValue(item) {
        return normalizeRuntimeLogValue(item, nextDepth + 1, visited);
      });
    }
    if (typeof value === "object") {
      if (visited.has(value)) {
        return "[Circular]";
      }
      visited.add(value);
      const result = {};
      const keys = Object.keys(value).slice(0, 20);
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        try {
          result[key] = normalizeRuntimeLogValue(value[key], nextDepth + 1, visited);
        } catch (error) {
          result[key] = "[Unreadable]";
        }
      }
      return result;
    }
    return String(value);
  }

  function isErrorLike(value) {
    return Boolean(
      value &&
        typeof value === "object" &&
        typeof value.message === "string" &&
        (typeof value.stack === "string" || typeof value.name === "string")
    );
  }
})();
`;
  return source;
}

function createRuntimeRenderStrategy(renderStrategy, runtimeProfile) {
  const runtimeRenderStrategy = { ...(renderStrategy || {}) };
  if (!runtimeProfile || !runtimeProfile.name || !runtimeProfile.godotMainScene) {
    throw new Error("微信商业小游戏包运行时 profile 配置不完整。");
  }
  if (runtimeRenderStrategy.mode !== "godot-webgl-direct") {
    throw new Error(
      `微信商业小游戏包不允许该渲染策略：${runtimeRenderStrategy.mode || "unknown"}。` +
        "请使用 WECHAT_MINIGAME_RENDER_STRATEGY=godot-webgl-direct。",
    );
  }
  runtimeRenderStrategy.engineArgs = [];
  runtimeRenderStrategy.godotRendererExpected = true;
  runtimeRenderStrategy.screenCanvasVisualFallback = false;
  runtimeRenderStrategy.expectedRuntimeLogs = Array.isArray(runtimeRenderStrategy.expectedRuntimeLogs)
    ? runtimeRenderStrategy.expectedRuntimeLogs.filter(source => !/^wechat-canvas-visual-/.test(String(source || "")))
    : [];
  runtimeRenderStrategy.commercialReadiness = "current-platform-commercial-mainline";
  runtimeRenderStrategy.purpose = "Commercial renderer target: Godot WebGL owns the screen canvas directly.";
  return runtimeRenderStrategy;
}

function createProfileRuntimeSource(runtimeProfile) {
  if (!runtimeProfile || !runtimeProfile.name) {
    throw new Error("微信商业小游戏运行时源码需要已配置的项目 profile。");
  }
  return `  function validateTypedAbiV2Contract() {
    const validationStartedAt = Date.now();
    root.__godottsxTypedAbiV2Contract = {
      status: "running",
      profile: String(root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name || "default"),
      startedAt: validationStartedAt
    };
    return waitForGodotTypedAbiDispatcher().then(function verifyTypedAbiV2Contract() {
      const bridge = resolveGodotTypedAbiBridge();
      if (!bridge || bridge.abiVersion !== 2 || !Number.isFinite(Number(bridge.capabilities)) || Number(bridge.runtimeId) <= 0) {
        throw new Error("JSB_TYPED_ABI_CAPABILITY_MISSING：typed ABI v2 运行时契约无效。");
      }
      const continuationProbePayloadBytes = 80 * 1024;
      const continuationProbePayload = "x".repeat(continuationProbePayloadBytes);
      let continuationProbeArray = null;
      try {
        continuationProbeArray = bridge.createPackedArray([continuationProbePayload], 42);
        if (
          !continuationProbeArray ||
          continuationProbeArray.length !== 1 ||
          typeof bridge.containerBatchWrite !== "function"
        ) {
          throw new Error("JSB_TYPED_ABI_CONTINUATION_PROBE：原生 Array 包装器不可用。");
        }
        const continuationProbeResults = bridge.containerBatchWrite([
          {
            container: continuationProbeArray,
            packedWireKind: 42,
            operation: 7,
            value: "continuation-side-effect"
          },
          {
            container: continuationProbeArray,
            packedWireKind: 42,
            operation: 2,
            key: 0
          }
        ]);
        if (
          !Array.isArray(continuationProbeResults) ||
          continuationProbeResults[0] !== 2 ||
          continuationProbeResults[1] !== continuationProbePayload ||
          continuationProbeArray.length !== 2
        ) {
          throw new Error("JSB_TYPED_ABI_CONTINUATION_PROBE：大响应或单次执行不变量校验失败。");
        }
      } finally {
        if (continuationProbeArray && typeof continuationProbeArray.dispose === "function") {
          continuationProbeArray.dispose();
        }
      }
      const continuationProbeDetail = {
        status: "passed",
        payloadBytes: continuationProbePayloadBytes,
        continuationProbeSideEffectCount: 1,
        dispatcherBackend: "web-wasm-typed-abi"
      };
      recordRuntimeLog("info", "typed-abi-v2-continuation-probe-passed", continuationProbeDetail);

      const validationCompletedAt = Date.now();
      root.__godottsxTypedAbiV2Contract = {
        status: "passed",
        profile: String(root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name || "default"),
        startedAt: validationStartedAt,
        completedAt: validationCompletedAt,
        elapsedMs: validationCompletedAt - validationStartedAt,
        dispatcherBackend: "web-wasm-typed-abi",
        abiVersion: bridge.abiVersion,
        capabilities: bridge.capabilities,
        runtimeId: bridge.runtimeId,
        continuationProbe: "passed",
        continuationProbePayloadBytes: continuationProbePayloadBytes,
        continuationProbeSideEffectCount: 1
      };
      recordRuntimeLog("info", "typed-abi-v2-contract-passed", root.__godottsxTypedAbiV2Contract);
      return root.__godottsxTypedAbiV2Contract;
    }).catch(function onTypedAbiV2ContractError(error) {
      root.__godottsxTypedAbiV2Contract = {
        status: "failed",
        profile: String(root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name || "default"),
        startedAt: validationStartedAt,
        completedAt: Date.now(),
        error: normalizeRuntimeLogValue(error)
      };
      recordRuntimeLog("error", "typed-abi-v2-contract-failed", root.__godottsxTypedAbiV2Contract);
      throw error;
    });
  }

`;
}

function createGameJson(hasLocalPackSubpackage = false) {
  const subpackages = [
    {
      name: "godot",
      root: "godot/",
    },
  ];
  if (hasLocalPackSubpackage) {
    subpackages.push({
      name: "godot-pack",
      root: "godot-pack/",
    });
  }
  subpackages.push({
    name: "godottsx-resources",
    root: "godottsx_minigame_js_resources/",
  });
  return {
    deviceOrientation: miniGameProjectConfig.orientation,
    iOSHighPerformance: true,
    "iOSHighPerformance+": false,
    showStatusBar: false,
    subpackages,
    parallelPreloadSubpackages: subpackages.map(entry => ({ name: entry.name })),
  };
}

function createProjectConfig(miniGameAppId, assets, isStaticSingleWasm = false) {
  const remoteAssets = assets.filter(asset => asset.packaging === "remote");
  const config = {
    description: "Generated by GodotTSX from Godot Web export output.",
    appid: miniGameAppId,
    projectname: miniGameProjectName,
    compileType: "game",
    libVersion: resolveMiniGameLibVersion(),
    simulatorType: "wechat",
    simulatorPluginLibVersion: {},
    setting: {
      urlCheck: false,
      es6: true,
      enhance: true,
      postcss: true,
      minified: true,
      newFeature: true,
      coverView: true,
      nodeModules: false,
      autoAudits: false,
      showShadowRootInWxmlPanel: true,
      scopeDataCheck: false,
      uglifyFileName: false,
      checkInvalidKey: true,
      checkSiteMap: true,
      uploadWithSourceMap: true,
      compileHotReLoad: false,
      lazyloadPlaceholderEnable: false,
      preloadBackgroundData: false,
      useMultiFrameRuntime: true,
      useApiHook: false,
      useApiHostProcess: false,
      babelSetting: {
        ignore: ["godot/index.js"],
        disablePlugins: [],
        outputPath: "",
      },
      useIsolateContext: true,
      useCompilerModule: true,
      userConfirmedUseCompilerModuleSwitch: false,
      userConfirmedUseIsolateContext: true,
      userConfirmedBundleSwitch: false,
      packNpmManually: false,
      packNpmRelationList: [],
      minifyWXSS: true,
      disableUseStrict: false,
      showES6CompileOption: false,
      useCompilerPlugins: false,
      ignoreUploadUnusedFiles: false,
      ignoreDevUnusedFiles: false,
      condition: false,
    },
    condition: {},
    packOptions: {
      ignore: createLocalPackIgnoreRules(assets),
      include: createLocalGodotRuntimeIncludes(assets, isStaticSingleWasm),
    },
    editorSetting: {
      tabIndent: "insertSpaces",
      tabSize: 2,
    },
  };
  if (remoteAssets.length > 0) {
    const existingIgnoreValues = new Set(config.packOptions.ignore.map(rule => rule.value));
    for (const asset of remoteAssets) {
      if (!existingIgnoreValues.has(asset.target)) {
        config.packOptions.ignore.push({
          type: "file",
          value: asset.target,
        });
        existingIgnoreValues.add(asset.target);
      }
    }
    const remoteTargets = new Set(remoteAssets.map(asset => asset.target));
    config.packOptions.include = config.packOptions.include.filter(asset => !remoteTargets.has(asset.value));
  }
  return config;
}

function createLocalPackIgnoreRules(assets) {
  const rules = [
    { type: "file", value: "godottsx.package.json" },
    { type: "file", value: "README.md" },
    { type: "file", value: "godot/godottsx.web-export.json" },
    { type: "file", value: "mini-game-host/shared-sdk/package.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json" },
    { type: "folder", value: "godottsx_minigame_js_resources/godot-script-slots" },
    { type: "file", value: "godottsx_minigame_js_resources/godot-script-slots.json" },
    { type: "file", value: "godottsx_minigame_js_resources/godottsx.minigame-resources.json" },
    { type: "file", value: "godottsx_minigame_js_resources/package.json" },
  ];
  for (const asset of assets) {
    if (asset.packaging !== "local") {
      continue;
    }
    if (asset.target === "godot/index.pck.bin.txt") {
      rules.push({ type: "file", value: asset.target });
    } else if (/^godot\/[^/]+\.wasm$/i.test(asset.target)) {
      rules.push({ type: "file", value: asset.target });
    }
  }
  return rules;
}

function createLocalGodotRuntimeIncludes(assets, isStaticSingleWasm = false) {
  const requiredTargets = isStaticSingleWasm
    ? new Set([
        "godot-pack/index.pck.deflate.bin.txt",
        "godot/index.wasm.br",
      ])
    : new Set([
        "godot-pack/index.pck.deflate.bin.txt",
        "godot/index.wasm.br",
        "godot/index.wasm.dylink.bin.txt",
        "godot/index.side.wasm.br",
        "godot/index.side.wasm.dylink.bin.txt",
        "godot/godottsx_runtime.wasm.br",
        "godot/godottsx_runtime.wasm.dylink.bin.txt",
      ]);
  return assets
    .filter(asset =>
      asset.packaging === "local" &&
      (requiredTargets.has(asset.target) || asset.target.startsWith("godot/godottsx-wasm-function-wrappers/"))
    )
    .map(asset => ({ type: "file", value: asset.target }));
}

function createProjectPrivateConfig(projectConfig) {
  return {
    description: "Generated by GodotTSX to keep WeChat DevTools automation aligned with project.config.json.",
    appid: projectConfig.appid,
    projectname: projectConfig.projectname,
    compileType: projectConfig.compileType,
  };
}

function resolveMiniGameLibVersion() {
  return (process.env.WECHAT_MINIGAME_LIB_VERSION || "3.4.10").trim();
}

function createPackageManifest(
  assets,
  miniGameAppId,
  remoteAssetBaseUrl,
  runtimeLogEndpoint,
  runtimeLogSession,
  renderStrategy,
  runtimeProfile,
  profile,
  godotMainPack,
  isStaticSingleWasm = false,
) {
  const remoteWasmEnabled = isRemoteWasmEnabled();
  const releaseProfile = resolveReleaseProfile();
  const scriptBusinessOwner = runtimeProfile.scriptBusinessOwner;
  const dispatcherArtifact = createDispatcherArtifactManifest(assets, isStaticSingleWasm);
  const runtimeBackend = createMiniGameRuntimeBackendManifest({
    platform: "wechat",
    bundleName: profile.resourceSourceDir || miniGameProjectConfig.projectName,
  });
  const tsBundle = createTsBundleManifest(outputDir, profile);
  const dispatcherSourceAudit = createDispatcherSourceAuditManifest({
    generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
    assets,
    dispatcherArtifact,
    mainPackTarget: godotMainPack,
    tsBundle,
  });
  const godot = {
    executable: "godot/index",
    mainPack: godotMainPack,
    mainScene: runtimeProfile.godotMainScene,
    wasmPackagingMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
    renderStrategy,
    dispatcher: {
      backend: "web-wasm-typed-abi",
      contract: "godottsx-typed-abi-v2",
      owner: "godot-web-wasm",
      artifact: dispatcherArtifact,
      sourceAudit: dispatcherSourceAudit,
    },
  };
  const commercialManifest = createCommercialManifest({
    platform: "wechat",
    project: {
      id: miniGameProjectConfig.projectId,
      configSha256: miniGameProjectConfig.projectConfigSha256,
      mainScene: godot.mainScene,
    },
    commercialProbe: miniGameProjectConfig.commercialProbe,
    webExportMetadataSha256: dispatcherSourceAudit.webExportMetadataSha256,
    tsBundleSha256: tsBundle.digest,
    runtimeBackend,
    scriptBusinessOwner,
    scriptSlotsIncluded: hasValidatedScriptSlots(runtimeProfile),
    tsBundle,
    godot,
    renderStrategy,
  });
  validateCommercialManifest(commercialManifest);
  const godotWebRuntime = createGodotWebRuntimeManifest(assets);
  return {
    generatedBy: "GodotTSX package-wechat-minigame",
    generatedAt: new Date().toISOString(),
    releaseProfile,
    wasmPackagingMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
    project: commercialManifest.project,
    commercialProbe: commercialManifest.commercialProbe,
    webExportMetadataSha256: commercialManifest.webExportMetadataSha256,
    tsBundleSha256: commercialManifest.tsBundleSha256,
    renderStrategy: renderStrategy.mode,
    source: webBuildLabel,
    boundary:
      "Package generation, static validation, and DevTools preview are separate from upload approval, device runtime, WebGL, audio, input, file-system compatibility, and performance validation.",
    entry: "game.js",
    runtimeBackend,
    runtimeEvidence: {
      channel: RUNTIME_EVIDENCE_CHANNEL,
      schemaVersion: RUNTIME_EVIDENCE_SCHEMA_VERSION,
      session: runtimeLogSession || null,
      endpointConfigured: Boolean(runtimeLogEndpoint),
    },
    scriptBusinessOwner,
    tsBundle,
    commercialManifest,
    godotWebRuntime,
    wechat: {
      appid: miniGameAppId,
      appidSource: process.env.WECHAT_MINIGAME_APPID ? "WECHAT_MINIGAME_APPID" :
        miniGameProjectConfig.appId ? "godottsx.minigame.json" : "default-placeholder",
      remoteAssetBaseUrl: remoteAssetBaseUrl || null,
      runtimeLogEndpoint: runtimeLogEndpoint || null,
      runtimeLogSession: runtimeLogSession || null,
      remoteWasmEnabled,
    },
    godotSdk: createGodotSdkManifest(),
    godot,
    profile: runtimeProfile,
    assetSummary: {
      total: assets.length,
      remote: assets.filter(asset => asset.packaging === "remote").length,
      local: assets.filter(asset => asset.packaging === "local").length,
    },
    assets: assets.map(createManifestAsset),
  };
}

function hasValidatedScriptSlots(runtimeProfile) {
  const slots = runtimeProfile && runtimeProfile.scriptSlotResources;
  return Boolean(
    runtimeProfile && runtimeProfile.scriptBusinessOwner === "typescript" &&
      slots && slots.embeddedJsEngineIncluded === false &&
      Array.isArray(slots.scripts) && slots.scripts.length > 0 &&
      Array.isArray(slots.packageResources) && slots.packageResources.some(resource => resource.businessOwner === "typescript"),
  );
}

function createGodotWebRuntimeManifest(assets) {
  const sideModuleTargets = ["godot/index.side.wasm", "godot/godottsx_runtime.wasm"];
  const modules = [];
  for (const target of sideModuleTargets) {
    const asset = assets.find(item => item.target === target);
    if (!asset) {
      continue;
    }
    const sourcePath = asset.packaging === "remote"
      ? path.join(webBuildDir, asset.source)
      : path.join(outputDir, target);
    if (!fs.existsSync(sourcePath)) {
      continue;
    }
    modules.push(auditSideModuleAbi(fs.readFileSync(sourcePath), target));
  }
  const wasmFunctionWrappers = assets
    .filter(asset => asset.generatedFrom === "emscripten-convertJsFunctionToWasm" && asset.signature)
    .sort((left, right) => left.signature.localeCompare(right.signature))
    .map(asset => ({
      signature: asset.signature,
      target: asset.target,
      sha256: asset.sha256,
      size: asset.size,
    }));
  return {
    expectedGodotVersion: EXPECTED_GODOT_VERSION,
    patchRegistry: listGodotWebMiniGamePatchRegistry(),
    wasmFunctionWrappers: {
      schemaVersion: 1,
      generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
      count: wasmFunctionWrappers.length,
      signatures: wasmFunctionWrappers.map(asset => asset.signature),
      assets: wasmFunctionWrappers,
    },
    sideModuleAbi: {
      schemaVersion: 1,
      generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
      modules,
    },
  };
}

function createDispatcherArtifactManifest(assets, isStaticSingleWasm = false) {
  const target = isStaticSingleWasm ? "godot/index.wasm" : "godot/godottsx_runtime.wasm";
  const compressedTarget = `${target}.br`;
  const wasmAsset = requireManifestAsset(assets, target);
  const compressedAsset = assets.find(asset => asset.target === compressedTarget) || null;
  return {
    target: wasmAsset.target,
    sha256: wasmAsset.sha256,
    size: wasmAsset.size,
    compressedTarget: compressedAsset ? compressedAsset.target : null,
    compressedSha256: compressedAsset ? compressedAsset.sha256 : null,
    compressedSize: compressedAsset ? compressedAsset.size : null,
  };
}

function createDispatcherSourceAuditManifest(options) {
  const mainPackAsset = requireManifestAsset(options.assets, options.mainPackTarget);
  return {
    schemaVersion: 1,
    generatedBy: options.generatedBy,
    sourceCommit: resolveCurrentGitCommit(),
    artifactTarget: options.dispatcherArtifact.target,
    artifactSha256: options.dispatcherArtifact.sha256,
    artifactBytes: options.dispatcherArtifact.size,
    webExportMetadataSource: `${webBuildLabel}/${webExportMetadataFile}`,
    webExportMetadataTarget: `godot/${webExportMetadataFile}`,
    webExportMetadataSha256: sha256File(path.join(outputDir, "godot", webExportMetadataFile)),
    mainPackTarget: mainPackAsset.target,
    mainPackSha256: mainPackAsset.sha256,
    mainPackBytes: mainPackAsset.size,
    mainPackPackaging: mainPackAsset.packaging,
    tsBundleDigest: options.tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "godottsx-typed-abi-v2",
  };
}

function augmentScriptSlotResourcesFromBundleManifest(
  projectRoot,
  resourceSourceDir,
  godottsxResourceDir,
  scriptSlotResources,
  commercialRequiredScripts,
) {
  if (
    !scriptSlotResources ||
    !scriptSlotResources.manifest ||
    (Array.isArray(scriptSlotResources.manifest.scripts) && scriptSlotResources.manifest.scripts.length > 0) ||
    (Array.isArray(commercialRequiredScripts) && commercialRequiredScripts.length > 0)
  ) {
    return scriptSlotResources;
  }
  const bundleManifestPath = path.join(resourceSourceDir, "godottsx.bundle.json");
  if (!fs.existsSync(bundleManifestPath) || !fs.statSync(bundleManifestPath).isFile()) {
    return scriptSlotResources;
  }
  assertCompiledBundleResourcesComplete(resourceSourceDir, { root });
  let bundleManifest;
  try {
    bundleManifest = JSON.parse(fs.readFileSync(bundleManifestPath, "utf8"));
  } catch {
    return scriptSlotResources;
  }
  if (
    !bundleManifest ||
    bundleManifest.businessLogicOwner !== "typescript" ||
    !Array.isArray(bundleManifest.scripts) ||
    bundleManifest.scripts.length === 0 ||
    typeof bundleManifest.entry !== "string" ||
    !bundleManifest.entry.trim()
  ) {
    return scriptSlotResources;
  }
  const entryPath = path.resolve(resourceSourceDir, bundleManifest.entry);
  if (!fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile() || fs.statSync(entryPath).size <= 0) {
    return scriptSlotResources;
  }

  const verifiedScripts = [];
  const verifiedResources = [];
  const verifiedPackageResources = [];
  const seenResources = new Set();

  for (const scriptEntry of bundleManifest.scripts) {
    const resSource = String(scriptEntry && scriptEntry.source || "").trim();
    if (!resSource.startsWith("res://") || !resSource.endsWith(".ts")) {
      return scriptSlotResources;
    }
    const relFromProject = resSource.slice("res://".length).replace(/\\/g, "/");
    const absScriptPath = path.resolve(projectRoot, relFromProject);
    const relCheck = path.relative(projectRoot, absScriptPath);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(absScriptPath) || !fs.statSync(absScriptPath).isFile()) {
      return scriptSlotResources;
    }
    const metadata = parseGodotTSXScriptMetadata(fs.readFileSync(absScriptPath, "utf8"), { commercial: false });
    if (!metadata || metadata.owner !== "typescript" || !metadata.className) {
      return scriptSlotResources;
    }
    const bundleRel = path.relative(projectRoot, bundleManifestPath).replace(/\\/g, "/");
    verifiedScripts.push({
      resourcePath: resSource,
      projectRelativePath: relFromProject,
      className: metadata.className,
      bundleManifestPath: bundleRel.startsWith("..") ? "" : `res://${bundleRel}`,
      runtimePath: metadata.runtimePath || "",
      autoProcess: metadata.autoProcess !== false,
      businessOwner: "typescript",
    });
    if (!seenResources.has(relFromProject)) {
      seenResources.add(relFromProject);
      const digest = sha256File(absScriptPath);
      const size = fs.statSync(absScriptPath).size;
      const packagePath = `godot-script-slots/${relFromProject}`;
      verifiedResources.push({ resource: relFromProject, packagePath, sha256: digest, size });
      verifiedPackageResources.push({
        resource: relFromProject,
        packagePath,
        businessOwner: "typescript",
        className: metadata.className,
        sha256: digest,
        size,
      });
    }
  }

  if (verifiedScripts.length === 0) {
    return scriptSlotResources;
  }

  const bundleRel = path.relative(projectRoot, bundleManifestPath).replace(/\\/g, "/");
  if (!bundleRel.startsWith("..") && !seenResources.has(bundleRel)) {
    const digest = sha256File(bundleManifestPath);
    const size = fs.statSync(bundleManifestPath).size;
    const packagePath = `godot-script-slots/${bundleRel}`;
    verifiedResources.push({ resource: bundleRel, packagePath, sha256: digest, size });
    verifiedPackageResources.push({
      resource: bundleRel,
      packagePath,
      businessOwner: "typescript",
      className: verifiedScripts[0].className,
      sha256: digest,
      size,
    });
  }

  verifiedScripts.sort((left, right) => left.resourcePath.localeCompare(right.resourcePath));
  verifiedResources.sort((left, right) => left.resource.localeCompare(right.resource));
  verifiedPackageResources.sort((left, right) => left.resource.localeCompare(right.resource));

  const updatedManifest = {
    ...scriptSlotResources.manifest,
    evidenceSource: "bundle-manifest",
    scripts: verifiedScripts,
    resources: verifiedResources,
    packageResources: verifiedPackageResources,
  };
  fs.writeFileSync(
    path.join(godottsxResourceDir, "godot-script-slots.json"),
    `${JSON.stringify(updatedManifest, null, 2)}\n`,
    "utf8",
  );
  return {
    ...scriptSlotResources,
    resources: verifiedResources,
    packageResources: verifiedPackageResources,
    manifest: updatedManifest,
  };
}

function resolveCurrentGitCommit() {
  const explicitCommit = String(process.env.GODOTTSX_SOURCE_COMMIT || "").trim();
  if (/^[0-9a-f]{40}$/i.test(explicitCommit)) {
    return explicitCommit.toLowerCase();
  }
  try {
    const gitHead = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (/^[0-9a-f]{40}$/i.test(gitHead)) {
      return gitHead.toLowerCase();
    }
  } catch {
    // 独立发行工具链不含 .git 目录时，回退读取打包期固化的 toolchain-manifest.json 源提交指纹。
  }
  const toolchainManifestPath = path.join(root, "prebuilt", "toolchain-manifest.json");
  if (fs.existsSync(toolchainManifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(toolchainManifestPath, "utf8"));
    const manifestCommit = String(manifest && manifest.gitCommit || "").trim();
    if (/^[0-9a-f]{40}$/i.test(manifestCommit)) {
      return manifestCommit.toLowerCase();
    }
  }
  throw new Error("无法解析 40 位源提交指纹（请配置 GODOTTSX_SOURCE_COMMIT，或在包含 .git 或 prebuilt/toolchain-manifest.json 的工具链中执行）。");
}

function requireManifestAsset(assets, target) {
  const asset = assets.find(item => item.target === target);
  if (!asset) {
    throw new Error(`商业包缺少必需 Godot 资源：${target}`);
  }
  if (!/^[a-f0-9]{64}$/.test(asset.sha256 || "") || !Number.isFinite(asset.size) || asset.size <= 0) {
    throw new Error(`商业包 Godot 资源证据无效：${target}`);
  }
  return asset;
}

function createTsBundleManifest(packageRoot, profile) {
  const resourceManifest = readMiniGameResourceManifest(packageRoot);
  const source = profile.resourceSourceDir || normalizeResourceSourceDir(resourceManifest.sourceDir);
  return createTsBundleDescriptor({
    packageRoot,
    source,
    manifest: "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
  });
}

function readMiniGameResourceManifest(packageRoot) {
  const manifestPath = path.join(packageRoot, "godottsx_minigame_js_resources", "godottsx.minigame-resources.json");
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function normalizeResourceSourceDir(sourceDir) {
  const relative = path.relative(root, String(sourceDir || "")).replace(/\\/g, "/");
  return relative && !relative.startsWith("..") ? relative : String(sourceDir || "");
}

function createManifestAsset(asset) {
  const manifestAsset = { ...asset };
  delete manifestAsset.inlineData;
  return manifestAsset;
}

function createGodotSdkManifest() {
  const sdkModule = readGodotSdkMetadata();
  const wxApiSemanticCoverage = sdkModule.STAGE_E && sdkModule.STAGE_E.wxApiSemanticCoverage
    ? sdkModule.STAGE_E.wxApiSemanticCoverage
    : readWxApiSemanticCoverage();
  return {
    version: sdkModule.VERSION,
    entry: "godot-sdk/index.js",
    modules: sdkModule.MODULES.slice(),
    stageB: sdkModule.STAGE_B
      ? {
          coreApi: sdkModule.STAGE_B.coreApi === true,
          groups: Array.isArray(sdkModule.STAGE_B.groups) ? sdkModule.STAGE_B.groups.slice() : [],
        }
      : null,
    stageC: sdkModule.STAGE_C
      ? {
          mediaResource: sdkModule.STAGE_C.mediaResource === true,
          groups: Array.isArray(sdkModule.STAGE_C.groups) ? sdkModule.STAGE_C.groups.slice() : [],
        }
      : null,
    stageD: sdkModule.STAGE_D
      ? {
          platformExtensions: sdkModule.STAGE_D.platformExtensions === true,
          groups: Array.isArray(sdkModule.STAGE_D.groups) ? sdkModule.STAGE_D.groups.slice() : [],
        }
      : null,
    stageE: sdkModule.STAGE_E
        ? {
          wxApiMethods: sdkModule.STAGE_E.wxApiMethods,
          wxApiMethodTableCovered: sdkModule.STAGE_E.wxApiMethodTableCovered === true,
          wxApiSemanticCoverage,
        }
      : null,
    capabilities: {
      filesystem: true,
      storage: true,
      touch: true,
      canvas: true,
      webgl: true,
      audio: true,
      network: true,
    },
  };
}

function readWxApiSemanticCoverage() {
  const methodsPath = path.join(godotSdkSource, "wx-api-methods.js");
  const source = fs.readFileSync(methodsPath, "utf8");
  const methods = Array.from(source.matchAll(/"([^"]+)"/g)).map(match => match[1]).filter(method => /^WX_?/.test(method));
  const byMethod = {};
  const counts = {
    semantic: 0,
    godotReplacement: 0,
    explicitUnavailable: 0,
    methodTableOnly: 0,
  };
  for (const method of methods) {
    const status = classifyWxApiSemanticStatus(method);
    counts[status] += 1;
    byMethod[method] = {
      status,
      wxApiName: toWxApiName(method),
    };
  }
  return {
    total: methods.length,
    semanticCount: counts.semantic,
    godotReplacementCount: counts.godotReplacement,
    explicitUnavailableCount: counts.explicitUnavailable,
    methodTableOnlyCount: counts.methodTableOnly,
    byMethod,
  };
}

function classifyWxApiSemanticStatus(method) {
  const godotReplacement = new Set([
    "WX_CreateImageData",
    "WX_CreatePath2D",
    "WX_GetTextLineHeight",
    "WX_LoadFont",
    "WX_RevokeBufferURL",
  ]);
  const explicitUnavailable = new Set([
    "WX_RequestMidasFriendPayment",
    "WX_RequestMidasPayment",
    "WX_RequestMidasPaymentGameItem",
  ]);
  const semanticPrefixes = [
    /^WX_(Show|Hide|Update)Keyboard$/,
    /^WX_(On|Off)Keyboard/,
    /^WX_(On|Off)(Show|Hide|Error|UnhandledRejection|MemoryWarning|WindowResize)$/,
    /^WX_(Get|Set|Remove)Storage/,
    /^WX_(Get|Set)ClipboardData$/,
    /^WX_(Get|Set)ScreenBrightness$/,
    /^WX_GetBatteryInfo/,
    /^WX_(VibrateShort|VibrateLong|SetKeepScreenOn|TriggerGC|UpdateWeChatApp)$/,
    /^WX_(ChooseImage|ChooseMedia|ChooseMessageFile|PreviewImage|PreviewMedia|CompressImage|SaveImageToPhotosAlbum|ScanCode)$/,
    /^WX_(NavigateToMiniProgram|OpenAppAuthorizeSetting|OpenBusinessView|OpenCard|OpenChannels|OpenCustomerService|OpenPage|OpenPrivacyContract)/,
    /^WX_(RequirePrivacyAuthorize|RequestSubscribeMessage|RequestSubscribeSystemMessage|RequestSubscribeLiveActivity|ReserveChannelsLive)$/,
    /^WX_(AddCard|AuthPrivateMessage|CheckGameLiveEnabled|CheckIsAddedToMyMiniProgram|ExitMiniProgram|ExitPointerLock|FaceDetect|InitFaceDetect|GetAccountInfoSync|GetAppAuthorizeSetting)$/,
    /^WX_Get(AvailableAudioSources|BackgroundFetchData|BackgroundFetchToken|ChannelsLiveInfo|ChannelsLiveNoticeInfo|ExptInfoSync|ExtConfig|ExtConfigSync|FuzzyLocation|GameLiveState|GroupEnterInfo|InferenceEnvInfo|LocalIPAddress|MenuButtonBoundingClientRect|NetworkType|PrivacySetting|RealtimeLogManager|ScreenRecordingState|ShareInfo|SystemInfoAsync|SystemSetting|UserCurrentGameliveInfo|UserGameLiveDetails|UserRecentGameLiveInfo|WeRunData)$/,
    /^WX_(IsPointerLocked|IsVKSupport|ReportEvent|ReportMonitor|ReportPerformance|ReportScene|ReportUserBehaviorBranchAnalytics|RequestPointerLock|RestartMiniProgram|SaveFileToDisk)$/,
    /^WX_Set(BackgroundFetchToken|Cursor|DeviceOrientation|EnableDebug|HandoffQuery|InnerAudioOption|MenuStyle|MessageToFriendQuery|PreferredFramesPerSecond|StatusBarStyle|VisualEffectOnCapture)$/,
    /^WX_(ShowShareImageMenu|StartGameLive|StopFaceDetect|FeedbackButtonSetProperty)$/,
    /^WXFeedbackButtonSetProperty$/,
    /^WX_On(BackgroundFetchData|Message)$/,
    /^WX_On(AddToFavorites|CopyUrl|Handoff|GameLiveStateChange)_Resolve$/,
    /^WX_(On|Off)(AddToFavorites|BluetoothAdapterStateChange|BluetoothDeviceFound|CopyUrl|DeviceOrientationChange|GameLiveStateChange|Handoff|InteractiveStorageModified|KeyDown|KeyUp|MouseDown|MouseMove|MouseUp|VoIPChatInterrupted|VoIPChatMembersChanged|VoIPChatSpeakersChanged|VoIPChatStateChanged|Wheel)$/,
    /^WX_(Request|Download|Upload)File$/,
    /^WX_(Request|Download|Upload)Task/,
    /^WX_(Get|Realtime)?LogManager/,
    /^WX_(UpdateManager|GetUpdateManager)/,
    /^WX_(Authorize|Login|CheckSession|GetSetting|OpenSetting|GetUserInfo)/,
    /^WX_(ShareAppMessage|ShowShareMenu|HideShareMenu|UpdateShareMenu|OnShare|OffShare)/,
    /^WX_(Create|Show|Hide|Destroy)?FeedbackButton/,
    /^WX_(Open|Close|Start|Stop|Get|Set|Read|Write|Notify|Make|Is).*Bluetooth/,
    /^WX_.*BLE/,
    /^WX_(CreateVideoDecoder|VideoDecoder)/,
    /^WX_(OperateGameRecorderVideo|GetGameClubData|CreateGameClubButton)/,
    /^WX_(Join|Exit|Update).*VoIPChat/,
    /^WX_(Start|Stop|On|Off)(Accelerometer|Compass|DeviceMotion|Gyroscope)/,
    /^WX_(On|Off)AudioInterruption/,
    /^WX_(On|Off)Network(Status|Weak)/,
    /^WX_(On|Off)UserCaptureScreen/,
    /^WX_(On|Off)ScreenRecordingStateChanged/,
    /^WX_(Start|Stop|Get|On|Off)Beacon/,
    /^WX_(ShowToast|HideToast|ShowLoading|HideLoading|ShowModal|ShowActionSheet)$/,
    /^WX_(GetSystemInfo|GetSystemInfoSync|GetDeviceInfo|GetWindowInfo|GetAppBaseInfo|GetLaunchOptionsSync|GetEnterOptionsSync)$/,
    /^WX_(OpenDataContext|GetOpenDataContext|SetUserCloudStorage|RemoveUserCloudStorage|GetUserCloudStorage|GetUserInteractiveStorage)/,
    /^WX_(CreateTCPSocket|CreateUDPSocket)/,
  ];
  if (godotReplacement.has(method)) return "godotReplacement";
  if (explicitUnavailable.has(method)) return "explicitUnavailable";
  if (semanticPrefixes.some(pattern => pattern.test(method))) return "semantic";
  return "methodTableOnly";
}

function toWxApiName(methodName) {
  const stripped = String(methodName || "").replace(/^WX_?/, "");
  if (!stripped) return "";
  const compact = stripped.replace(/_([A-Za-z0-9])/g, (_, character) => character.toUpperCase());
  return compact.charAt(0).toLowerCase() + compact.slice(1);
}

function readGodotSdkMetadata() {
  const sdkPath = path.join(godotSdkSource, "sdk.js");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require() {
      return {};
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(sdkPath, "utf8"), sandbox, { filename: sdkPath });
  if (typeof sandbox.module.exports.VERSION !== "string") {
    throw new Error(`Godot SDK 元数据缺少 VERSION：${sdkPath}`);
  }
  if (!Array.isArray(sandbox.module.exports.MODULES)) {
    throw new Error(`Godot SDK 元数据缺少 MODULES：${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_B || sandbox.module.exports.STAGE_B.coreApi !== true) {
    throw new Error(`Godot SDK 元数据缺少 STAGE_B：${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_C || sandbox.module.exports.STAGE_C.mediaResource !== true) {
    throw new Error(`Godot SDK 元数据缺少 STAGE_C：${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_D || sandbox.module.exports.STAGE_D.platformExtensions !== true) {
    throw new Error(`Godot SDK 元数据缺少 STAGE_D：${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_E || sandbox.module.exports.STAGE_E.wxApiMethodTableCovered !== true) {
    throw new Error(`Godot SDK 元数据缺少 STAGE_E：${sdkPath}`);
  }
  return {
    VERSION: sandbox.module.exports.VERSION,
    MODULES: Array.from(sandbox.module.exports.MODULES),
    STAGE_B: {
      coreApi: sandbox.module.exports.STAGE_B.coreApi === true,
      groups: Array.isArray(sandbox.module.exports.STAGE_B.groups) ? Array.from(sandbox.module.exports.STAGE_B.groups) : [],
    },
    STAGE_C: {
      mediaResource: sandbox.module.exports.STAGE_C.mediaResource === true,
      groups: Array.isArray(sandbox.module.exports.STAGE_C.groups) ? Array.from(sandbox.module.exports.STAGE_C.groups) : [],
    },
    STAGE_D: {
      platformExtensions: sandbox.module.exports.STAGE_D.platformExtensions === true,
      groups: Array.isArray(sandbox.module.exports.STAGE_D.groups) ? Array.from(sandbox.module.exports.STAGE_D.groups) : [],
    },
    STAGE_E: {
      commercialAcceptance: sandbox.module.exports.STAGE_E.commercialAcceptance === true,
      wxApiMethods: sandbox.module.exports.STAGE_E.wxApiMethods,
      wxApiMethodTableCovered: sandbox.module.exports.STAGE_E.wxApiMethodTableCovered === true,
      wxApiSemanticCoverage: sandbox.module.exports.STAGE_E.wxApiSemanticCoverage || null,
    },
  };
}

function createGeneratedReadme(miniGameAppId, remoteAssetBaseUrl, runtimeLogEndpoint, runtimeLogSession, renderStrategy, runtimeProfile) {
  const appidLine =
    miniGameAppId === placeholderMiniGameAppId
      ? "当前包使用占位 appid `touristappid`，只能做结构验证；执行微信开发者工具 `preview` 前需要设置 `WECHAT_MINIGAME_APPID=<小游戏 AppID>` 后重新生成。"
      : `当前包使用环境变量 \`WECHAT_MINIGAME_APPID\` 写入的小游戏 AppID：\`${miniGameAppId}\`。`;
  const assetModeLine = remoteAssetBaseUrl
    ? `当前包使用远程 Godot 资源模式：\`.pck\` 不进入微信代码包，运行时通过 \`${remoteAssetBaseUrl}\` 下发；\`.wasm\` 默认保留在代码包内，因为微信 \`WXWebAssembly.instantiate\` 只接受包内 \`.wasm/.wasm.br\` 路径。`
    : "当前包使用本地 Godot 资源模式：`.wasm` 和 `.pck` 会进入工程目录，适合结构回归；真实微信 `preview` 通常会因为 Godot WASM 超过 4MB 代码包限制而需要远程资源模式。";
  const runtimeLogLine = runtimeLogEndpoint
    ? `当前包启用了测试期运行时日志回传：\`${runtimeLogEndpoint}\`。${runtimeLogSession ? `本次自动化日志会同时写入微信模拟器用户目录，session 为 \`${runtimeLogSession}\`。` : ""}`
    : "当前包未启用测试期运行时日志回传；设置 `WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT` 后会把模拟器内错误回传给本机自动化脚本。";
  const renderStrategyLine = `当前渲染策略是 \`${renderStrategy && renderStrategy.mode ? renderStrategy.mode : "unknown"}\`：${
    renderStrategy && renderStrategy.purpose ? renderStrategy.purpose : "商业 Godot WebGL direct 渲染"
  }`;
  const profileLine = `当前 profile 是 \`${runtimeProfile.name}\`：${runtimeProfile.displayName}；Godot 主场景 \`${runtimeProfile.godotMainScene}\`，业务资源目录 \`${runtimeProfile.resourceSourceDir}\`。`;
  const projectConfigLine =
    miniGameAppId === placeholderMiniGameAppId
      ? "`project.config.json`：微信开发者工具项目配置，当前使用占位 appid `touristappid`。"
      : `\`project.config.json\`：微信开发者工具项目配置，AppID 为 \`${miniGameAppId}\`，项目名为 \`${miniGameProjectName}\`。`;

  return `# GodotTSX 微信小游戏包

这个目录由 \`npm run package:wechat-minigame\` 从 \`${webBuildLabel}\` 生成。

## 包结构

- \`game.js\`：微信小游戏入口，加载 adapter 和 Godot Web runtime。
- \`game.json\`：小游戏基础配置。
- ${projectConfigLine}
- \`adapter/godottsx-minigame-compat.js\`：提供 GodotTSX 小游戏公开宿主边界，包含 \`wxRequire\`、\`__tgjsSetPromiseRejectCallback\` 和 \`godottsx_minigame_js_resources\` 模块加载入口。
- \`adapter/wechat-godot-adapter.js\`：最小 \`window/document/fetch/canvas/requestAnimationFrame\` 兼容层。
- \`godottsx_minigame_js_resources/\`：GodotTSX 小游戏业务 JS 资源输出目录。
- \`godot/\`：Godot Web 导出的 JS/WASM/PCK 资源，不包含浏览器 \`index.html\`。

## AppID

${appidLine}

项目名：\`${miniGameProjectName}\`。

## Godot 资源模式

${assetModeLine}

## 运行时日志

${runtimeLogLine}

## 渲染策略

${renderStrategyLine}

## 运行 Profile

${profileLine}

## 验收边界

当前包可以通过静态结构、JSON、JS 语法和资源复制验证。通过微信开发者工具 preview 后，只能说明 DevTools 已接受并编译该小游戏包；真机运行、上传审核、WebGL、音频、输入和文件系统兼容仍需要后续验证。
`;
}

function resolveMiniGameAppId(env = process.env) {
  const value = (env.WECHAT_MINIGAME_APPID || "").trim();
  if (!value) {
    return defaultMiniGameAppId;
  }
  if (!/^wx[a-zA-Z0-9]{16}$/.test(value)) {
    throw new Error(`WECHAT_MINIGAME_APPID 格式无效：${value}`);
  }
  return value;
}

function resolveRemoteAssetBaseUrl(env = process.env) {
  const value = (env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || "").trim();
  if (!value) {
    return "";
  }
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL 协议无效：${value}`);
  }
  return value.replace(/\/+$/, "");
}

function resolveRuntimeLogEndpoint(env = process.env) {
  const value = (env.WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT || "").trim();
  if (!value) {
    return "";
  }
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT 协议无效：${value}`);
  }
  return value;
}

function resolveRuntimeLogSession(env = process.env) {
  const value = (env.WECHAT_MINIGAME_RUNTIME_LOG_SESSION || "").trim();
  if (!value) {
    return "";
  }
  return value.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
}

function detectStaticSingleWasmMode(webExportMetadata) {
  if (webExportMetadata && webExportMetadata.wasmMode === "static-single-wasm") {
    return true;
  }
  return (
    !fs.existsSync(path.join(webBuildDir, "index.side.wasm")) &&
    !fs.existsSync(exportedWebRuntimePath)
  );
}

function assertWebNativeRuntimeReady(isStaticSingleWasm = false) {
  if (isStaticSingleWasm) {
    const mainWasmPath = path.join(webBuildDir, "index.wasm");
    assertFile(mainWasmPath, `缺少静态单 .wasm Godot 主模块：${mainWasmPath}`);
    const wasmModule = new WebAssembly.Module(fs.readFileSync(mainWasmPath));
    const exportMap = new Map(
      WebAssembly.Module.exports(wasmModule).map(entry => [entry.name, entry.kind]),
    );
    const missing = REQUIRED_STATIC_TYPED_ABI_EXPORTS.filter(
      name => exportMap.get(name) !== "function",
    );
    if (missing.length > 0) {
      throw new Error(
        `静态单 .wasm 主模块缺少 Typed ABI v2 导出：${missing.join(", ")}`,
      );
    }
    return;
  }
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: sourceWebRuntimePath,
    artifactLabel: "wechat-web-release-wasm",
    requireProvenance: true,
  });
  assertArtifactsIdentical({
    root,
    sourcePath: sourceWebRuntimePath,
    artifactPath: exportedWebRuntimePath,
    artifactLabel: "wechat-web-export-side-module",
  });
}

function resolveMiniGameResourceSourceDir(profile, env = process.env) {
  const value = (env.GODOTTSX_MINIGAME_RESOURCE_SOURCE_DIR || "").trim();
  if (value) {
    return value;
  }
  if (!profile || !profile.resourceSourceDir) {
    throw new Error("缺少商业小游戏业务资源目录。");
  }
  return profile.resourceSourceDir;
}

function shouldUseRemoteAsset(relativePath, remoteAssetBaseUrl) {
  if (!remoteAssetBaseUrl) {
    return false;
  }
  const extension = path.extname(relativePath).toLowerCase();
  if (remoteAssetExtensions.has(extension)) {
    return true;
  }
  return isRemoteWasmEnabled() && /\.wasm(?:\.br)?$/i.test(relativePath);
}

function shouldCompressLocalWasm(relativePath, remoteAssetBaseUrl) {
  if (!/\.wasm$/i.test(relativePath)) {
    return false;
  }
  return !shouldUseRemoteAsset(relativePath, remoteAssetBaseUrl);
}

function shouldEmbedRemoteAsset(filePath, env = process.env) {
  const maxBytes = resolveInlineRemoteAssetMaxBytes(env);
  if (maxBytes <= 0) {
    return false;
  }
  const size = fs.statSync(filePath).size;
  return size > 0 && size <= maxBytes;
}

function resolveInlineRemoteAssetMaxBytes(env = process.env) {
  const value = (env.WECHAT_MINIGAME_INLINE_REMOTE_ASSET_MAX_BYTES || "").trim();
  if (!value) {
    return defaultInlineRemoteAssetMaxBytes;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`WECHAT_MINIGAME_INLINE_REMOTE_ASSET_MAX_BYTES 无效：${value}`);
  }
  return Math.floor(parsed);
}

function isRemoteWasmEnabled(env = process.env) {
  return (env.WECHAT_MINIGAME_REMOTE_WASM || "").trim() === "1";
}

function joinRemoteUrl(baseUrl, assetTarget, sourcePath = "") {
  const cleanBase = String(baseUrl || "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  const cleanTarget = assetTarget.replace(/\\/g, "/").replace(/^\/+/, "");
  const version = sourcePath ? createAssetVersion(sourcePath) : "";
  return `${cleanBase}/${cleanTarget}${version ? `?v=${version}` : ""}`;
}

function createAssetVersion(filePath) {
  const hash = crypto.createHash("sha1");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex").slice(0, 12);
}

function resolveReleaseProfile(env = process.env) {
  return (env.WECHAT_MINIGAME_RELEASE_PROFILE || "development").trim() || "development";
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function sha256Buffer(buffer) {
  const hash = crypto.createHash("sha256");
  hash.update(buffer);
  return hash.digest("hex");
}

function createAssetCacheKey(assetTarget, sha256) {
  return `${path.basename(assetTarget)}:${String(sha256).slice(0, 16)}`;
}

function contentTypeForPath(filePath) {
  const normalized = String(filePath || "").toLowerCase();
  if (normalized.endsWith(".wasm") || normalized.endsWith(".wasm.br")) return "application/wasm";
  if (normalized.endsWith(".pck")) return "application/octet-stream";
  if (normalized.endsWith(".js")) return "application/javascript";
  if (normalized.endsWith(".json")) return "application/json";
  if (normalized.endsWith(".png")) return "image/png";
  if (normalized.endsWith(".jpg") || normalized.endsWith(".jpeg")) return "image/jpeg";
  if (normalized.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

function walkFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function replaceDirectory(sourceDir, targetDir) {
  assertDirectory(sourceDir, `缺少目录：${sourceDir}`);
  assertInside(targetDir, outputDir);
  fs.rmSync(targetDir, { recursive: true, force: true });
  copyDirectory(sourceDir, targetDir);
}

function copyDirectory(sourceDir, targetDir) {
  assertDirectory(sourceDir, `缺少目录：${sourceDir}`);
  assertInside(targetDir, outputDir);
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);
    assertInside(targetPath, targetDir);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}

function writeCompactMiniGameJs(sourcePath, targetPath) {
  const raw = fs.readFileSync(sourcePath, "utf8");
  const tsModulePath = path.join(root, "node_modules", "typescript");
  if (!fs.existsSync(tsModulePath)) {
    writeText(targetPath, raw);
    return;
  }
  const ts = require(tsModulePath);
  const transpiled = ts.transpileModule(raw, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
      allowJs: true,
      removeComments: true,
      sourceMap: false,
      inlineSourceMap: false,
    },
    fileName: sourcePath,
  });
  const compacted = transpiled.outputText
    .split(/\r?\n/)
    .map(line => line.replace(/^[ \t]+/, ""))
    .filter(Boolean)
    .join("\n") + "\n";
  writeText(targetPath, compacted);
}

function writeJson(filePath, data) {
  writeText(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeText(filePath, text) {
  assertInside(filePath, outputDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, "utf8");
}

function assertFile(filePath, message) {
  if (!fs.existsSync(filePath)) {
    throw new Error(message || `缺少文件：${filePath}`);
  }
}

function assertDirectory(dirPath, message) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(message || `缺少目录：${dirPath}`);
  }
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`拒绝访问期望目录外路径：${resolvedChild}`);
  }
}

main();
