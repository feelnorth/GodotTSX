const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");
const { patchGodotRuntimeJs } = require("../godot-web-minigame-template/godot-web-minigame-template.cjs");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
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

const root = path.resolve(__dirname, "..", "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const buildRoot = path.join(demoRoot, "build");
const webBuildDir = path.join(demoRoot, "build", "web");
const outputDir = path.join(demoRoot, "build", "wechatgame");
const puertsMinigameCompatSource = path.join(root, "wechat-host", "puerts-minigame-compat.js");
const adapterSource = path.join(root, "wechat-host", "wechat-godot-adapter.js");
const godotSdkSource = path.join(root, "wechat-host", "godot-sdk");
const sharedSdkSource = path.join(root, "mini-game-host", "shared-sdk");

const requiredWebFiles = ["index.js", "index.wasm", "index.pck"];
const defaultMiniGameAppId = "touristappid";
const miniGameProjectName = "jsbradge-commercial-game";
const remoteAssetExtensions = new Set([".pck"]);
const defaultInlineRemoteAssetMaxBytes = 64 * 1024;
const webExportMetadataFile = "jsbradge.web-export.json";
const miniGameProfiles = {
  default: {
    name: "default",
    displayName: "JsBradge bridge visual demo",
    resourceSourceDir: "sample-game/minigame",
    godotMainScene: "res://scenes/main.tscn",
    acceptanceRole: "bridge-validation",
  },
  basketball: {
    name: "basketball",
    displayName: "Puerts 2_Basketball Godot commercial WeChat",
    resourceSourceDir: "sample-game/puerts-basketball",
    godotMainScene: "res://scenes/basketball/basketball_demo_web.tscn",
    acceptanceRole: "wechat-commercial-basketball",
    commercialPolicy: Object.freeze({
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      puertsTsOwnsBusinessLogic: true,
      canvasFallbackAllowed: false,
      directVisualOverlayAllowed: false,
    }),
  },
};

function main() {
  assertInside(webBuildDir, demoRoot);
  assertInside(outputDir, path.join(demoRoot, "build"));
  assertFile(adapterSource, "Missing WeChat Godot adapter source.");
  assertDirectory(godotSdkSource, "Missing Godot WeChat SDK source.");
  assertDirectory(sharedSdkSource, "Missing shared mini-game SDK source.");
  assertWebExport();

  const miniGameAppId = resolveMiniGameAppId();
  const remoteAssetBaseUrl = resolveRemoteAssetBaseUrl();
  const runtimeLogEndpoint = resolveRuntimeLogEndpoint();
  const runtimeLogSession = resolveRuntimeLogSession();
  const renderStrategy = resolveRenderStrategy();
  const webExportMetadata = readGodotWebExportMetadata();
  const miniGameProfile = resolveMiniGameProfile(webExportMetadata);
  assertCommercialMiniGameProfile(miniGameProfile);
  const godotMainScene = resolveGodotMainScene(miniGameProfile, webExportMetadata);
  assertWebExportMatchesProfile(miniGameProfile, godotMainScene, webExportMetadata);
  prepareOutputDir();
  fs.mkdirSync(path.join(outputDir, "godot"), { recursive: true });
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  const puertsResourceDir = path.join(outputDir, "puerts_minigame_js_resources");
  fs.mkdirSync(puertsResourceDir, { recursive: true });

  const assets = createGodotWebAssets(remoteAssetBaseUrl);
  fs.copyFileSync(puertsMinigameCompatSource, path.join(outputDir, "adapter", "puerts-minigame-compat.js"));
  fs.copyFileSync(adapterSource, path.join(outputDir, "adapter", "wechat-godot-adapter.js"));
  replaceDirectory(godotSdkSource, path.join(outputDir, "godot-sdk"));
  replaceDirectory(sharedSdkSource, path.join(outputDir, "mini-game-host", "shared-sdk"));
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: resolveMiniGameResourceSourceDir(miniGameProfile),
    outputDir: puertsResourceDir,
    commercial: true,
    logger: message => console.log(message),
  });
  sanitizeCommercialMiniGameResources(puertsResourceDir);
  const scriptSlotResources = installGodotScriptSlotResources({
    projectPath: demoRoot,
    outputDir: puertsResourceDir,
    commercial: true,
    commercialRequiredScripts: ["scripts/ts/CommercialAuthoringDemo.ts"],
  });
  minigameResources.scriptSlotResources = {
    embeddedJsEngineIncluded: scriptSlotResources.manifest.embeddedJsEngineIncluded,
    scripts: scriptSlotResources.manifest.scripts,
    resources: scriptSlotResources.resources,
    packageResources: scriptSlotResources.manifest.packageResources,
  };
  const runtimeProfile = createRuntimeProfile(miniGameProfile, godotMainScene, minigameResources, webExportMetadata);
  const runtimeRenderStrategy = createRuntimeRenderStrategy(renderStrategy, runtimeProfile);
  const godotMainPack = resolveGodotMainPack(assets);

  const fileSizes = createFileSizeMap(assets);
  const remoteAssetMap = createRemoteAssetMap(assets);
  const embeddedAssetMap = createEmbeddedAssetMap(assets);
  const compressedWasmMap = createCompressedWasmMap(assets);
  writeText(
    path.join(outputDir, "game.js"),
    createGameJs(
      fileSizes,
      remoteAssetMap,
      embeddedAssetMap,
      compressedWasmMap,
      runtimeLogEndpoint,
      runtimeLogSession,
      runtimeRenderStrategy,
      runtimeProfile,
      godotMainPack,
    ),
  );
  writeJson(path.join(outputDir, "game.json"), createGameJson());
  const projectConfig = createProjectConfig(miniGameAppId, assets);
  writeJson(path.join(outputDir, "project.config.json"), projectConfig);
  writeJson(path.join(outputDir, "project.private.config.json"), createProjectPrivateConfig(projectConfig));
  const packageFiles = walkFiles(outputDir).map(filePath => path.relative(outputDir, filePath).replace(/\\/g, "/"));
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(
    path.join(outputDir, "jsbradge.package.json"),
    createPackageManifest(
      assets,
      miniGameAppId,
      remoteAssetBaseUrl,
      runtimeLogEndpoint,
      runtimeLogSession,
      runtimeRenderStrategy,
      runtimeProfile,
      miniGameProfile,
      godotMainPack,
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

  console.log(`WeChat mini-game package generated: ${outputDir}`);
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
    console.warn(`WeChat package directory is locked; updating generated files in place: ${outputDir}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  for (const relativePath of [
    "game.js",
    "game.json",
    "jsbradge.package.json",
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
  assertFile(puertsMinigameCompatSource, "Missing Puerts minigame compat source.");
  for (const filename of requiredWebFiles) {
    const filePath = path.join(webBuildDir, filename);
    assertFile(filePath, `Missing Godot Web export file: ${filePath}. Run npm run test:godot-web-export first.`);
    const size = fs.statSync(filePath).size;
    if (size <= 0) {
      throw new Error(`Godot Web export file is empty: ${filePath}`);
    }
  }
}

function readGodotWebExportMetadata() {
  const metadataPath = path.join(webBuildDir, webExportMetadataFile);
  if (!fs.existsSync(metadataPath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  } catch (error) {
    throw new Error(`Invalid Godot web export metadata: ${metadataPath}: ${error.message}`);
  }
}

function resolveMiniGameProfile(webExportMetadata, env = process.env) {
  const requested = (env.JSBRADGE_WECHAT_PROFILE || env.JSBRADGE_MINIGAME_PROFILE || "basketball").trim().toLowerCase();
  const normalized = requested === "puerts-basketball" ? "basketball" : requested;
  const profile = miniGameProfiles[normalized];
  if (!profile) {
    throw new Error(`Invalid JSBRADGE_WECHAT_PROFILE: ${requested}. Expected one of: ${Object.keys(miniGameProfiles).join(", ")}`);
  }
  return profile;
}

function assertCommercialMiniGameProfile(profile) {
  if (!profile || profile.name !== "basketball") {
    throw new Error(
      `Commercial WeChat package profile is not allowed: ${profile && profile.name ? profile.name : "unknown"}. ` +
        "Use JSBRADGE_WECHAT_PROFILE=basketball so the package contains the real Godot basketball scene and TS gameplay.",
    );
  }
  if (!profile.commercialPolicy || profile.commercialPolicy.canvasFallbackAllowed !== false || profile.commercialPolicy.directVisualOverlayAllowed !== false) {
    throw new Error(`Commercial WeChat package profile is missing no-fallback policy: ${profile.name}`);
  }
}

function resolveGodotMainScene(profile, webExportMetadata, env = process.env) {
  const explicit = (env.JSBRADGE_GODOT_MAIN_SCENE || "").trim();
  return explicit || (webExportMetadata && webExportMetadata.mainScene) || profile.godotMainScene;
}

function assertWebExportMatchesProfile(profile, godotMainScene, webExportMetadata) {
  if (!webExportMetadata) {
    if (profile.name !== "default" || godotMainScene !== profile.godotMainScene) {
      throw new Error(
        `Missing ${webExportMetadataFile}; rerun the Godot web export with JSBRADGE_WECHAT_PROFILE=${profile.name} before packaging.`,
      );
    }
    return;
  }
  if (webExportMetadata.mainScene && webExportMetadata.mainScene !== godotMainScene) {
    throw new Error(
      `Godot web export main scene mismatch: export=${webExportMetadata.mainScene}, package=${godotMainScene}. ` +
        "Rerun npm run test:godot-web-export with matching JSBRADGE_WECHAT_PROFILE/JSBRADGE_GODOT_MAIN_SCENE.",
    );
  }
  if (webExportMetadata.profile && webExportMetadata.profile !== profile.name) {
    throw new Error(
      `Godot web export profile mismatch: export=${webExportMetadata.profile}, package=${profile.name}. ` +
        "Rerun npm run test:godot-web-export and npm run package:wechat-minigame with the same profile.",
    );
  }
}

function createRuntimeProfile(profile, godotMainScene, minigameResources, webExportMetadata) {
  return {
    name: profile.name,
    displayName: profile.displayName,
    acceptanceRole: profile.acceptanceRole,
    commercialPolicy: profile.commercialPolicy ? { ...profile.commercialPolicy } : null,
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

function createWechatPackagedGodotTarget(normalized, packaging) {
  if (packaging === "local" && normalized === "index.pck") {
    return "godot/index.pck.bin.txt";
  }
  return `godot/${normalized}`;
}

function createGodotWebAssets(remoteAssetBaseUrl) {
  const assets = [];
  for (const filePath of walkFiles(webBuildDir)) {
    const relative = path.relative(webBuildDir, filePath);
    const normalized = relative.replace(/\\/g, "/");
    if (path.basename(normalized).toLowerCase() === "index.html") {
      continue;
    }
    if (normalized === webExportMetadataFile) {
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
        writeText(target, patchGodotRuntimeJs(fs.readFileSync(filePath, "utf8")));
      } else if (/\.wasm$/i.test(normalized) && shouldCompressLocalWasm(normalized, remoteAssetBaseUrl)) {
        fs.copyFileSync(filePath, target);
        const compressedTarget = `${target}.br`;
        const compressedBytes = zlib.brotliCompressSync(fs.readFileSync(filePath));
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
      } else {
        fs.copyFileSync(filePath, target);
      }
    }
    asset.sha256 = sha256File(filePath);
    asset.contentType = contentTypeForPath(normalized);
    asset.cacheKey = createAssetCacheKey(asset.target, asset.sha256);
    assets.push(asset);
  }
  return assets.sort((a, b) => a.target.localeCompare(b.target));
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
  runtimeLogEndpoint,
  runtimeLogSession,
  renderStrategy,
  runtimeProfile,
  godotMainPack,
) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n    ");
  const remoteAssetMapJson = JSON.stringify(remoteAssetMap, null, 2).replace(/\n/g, "\n    ");
  const embeddedAssetMapJson = JSON.stringify(embeddedAssetMap, null, 2).replace(/\n/g, "\n    ");
  const compressedWasmMapJson = JSON.stringify(compressedWasmMap, null, 2).replace(/\n/g, "\n    ");
  const runtimeLogEndpointJson = JSON.stringify(runtimeLogEndpoint);
  const runtimeLogSessionJson = JSON.stringify(runtimeLogSession);
  const wasmInstantiateModeJson = JSON.stringify((process.env.WECHAT_MINIGAME_WASM_INSTANTIATE_MODE || "path").trim().toLowerCase());
  const runtimeProfileJson = JSON.stringify(createGameJsRuntimeProfile(runtimeProfile), null, 2).replace(/\n/g, "\n    ");
  const renderStrategyJson = JSON.stringify(renderStrategy, null, 2).replace(/\n/g, "\n    ");
  const godotMainPackJson = JSON.stringify(godotMainPack);
  const profileRuntimeSource = createProfileRuntimeSource(runtimeProfile);
  const source = `(function bootJsBradgeGodotMiniGame() {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : this;
  root.__jsbradgeRemoteGodotAssets = ${remoteAssetMapJson};
  root.__jsbradgeEmbeddedGodotAssets = ${embeddedAssetMapJson};
  root.__jsbradgeCompressedGodotWasmAssets = ${compressedWasmMapJson};
  root.__jsbradgeRuntimeLogEndpoint = ${runtimeLogEndpointJson};
  root.__jsbradgeRuntimeLogSession = ${runtimeLogSessionJson};
  root.__jsbradgeWasmInstantiateMode = ${wasmInstantiateModeJson};
  root.__jsbradgeRenderStrategy = ${renderStrategyJson};
  root.__jsbradgeMiniGameProfile = ${runtimeProfileJson};
  root.__jsbradgeRuntimeLogs = Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs : [];
  root.__jsbradgeRecordRuntimeLog = recordRuntimeLog;
  root.__jsbradgeEmitRuntimeLog = recordRuntimeLog;
  root.__jsbradgeReceiveGodotEvent = function receiveGodotEvent(event) {
    const normalized = normalizeGodotEvent(event);
    if (!normalized) {
      recordRuntimeLog("warn", "godot-event-ignored", {
        reason: "invalid-event",
        rawType: typeof event,
        isArray: Array.isArray(event)
      });
      return null;
    }
    recordRuntimeLog("info", "godot-event", normalized);
    dispatchGodotJsBehaviourEvent(normalized);
    return normalized;
  };
  root.__jsbradgePapiSmoke = { status: "pending" };

  try {
    recordRuntimeLog("info", "game-entry", {
      remoteAssetCount: Object.keys(root.__jsbradgeRemoteGodotAssets || {}).length,
      renderStrategy: root.__jsbradgeRenderStrategy && root.__jsbradgeRenderStrategy.mode,
      profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name,
      mainScene: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.godotMainScene
    });
    recordRuntimeLog("info", "wechat-godot-boot-started", {});
    recordRuntimeLog("info", "render-strategy-selected", root.__jsbradgeRenderStrategy);
    recordRuntimeLog("info", "profile-selected", root.__jsbradgeMiniGameProfile);

    require("./adapter/puerts-minigame-compat.js");
    recordRuntimeLog("info", "puerts-minigame-compat-required", {});

    require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", {});

    require("./adapter/wechat-godot-adapter.js");
    recordRuntimeLog("info", "adapter-required", {});
    installGodotJsBehaviourRuntime();

    require("./godot/index.js");
    recordRuntimeLog("info", "godot-runtime-required", { engineType: typeof root.Engine });

    const Engine = root.Engine;
    if (typeof Engine !== "function") {
      throw new Error("Godot Engine constructor was not exposed by godot/index.js.");
    }

    const canvas =
      typeof root.__jsbradgeCreateCanvas === "function"
        ? root.__jsbradgeCreateCanvas("godot-canvas")
        : null;

    const engine = new Engine({
      canvas,
      executable: "godot/index",
      mainPack: ${godotMainPackJson},
      args: Array.isArray(root.__jsbradgeRenderStrategy.engineArgs) ? root.__jsbradgeRenderStrategy.engineArgs : [],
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
        console.error("[Godot]", message);
      }
    });

    root.__jsbradgeGodotEngine = engine;
    recordRuntimeLog("info", "engine-created", { hasCanvas: Boolean(canvas) });
    let startupDiagnosticsRecorded = false;
    let papiSmokeStarted = false;
    function shouldRunPapiSmoke() {
      return Boolean(root.__jsbradgeRuntimeLogEndpoint || root.__jsbradgeRuntimeLogSession);
    }
    function recordStartupDiagnosticsOnce(reason) {
      if (startupDiagnosticsRecorded) {
        return;
      }
      startupDiagnosticsRecorded = true;
      const summary = createStartupSummary(canvas);
      recordRuntimeLog("info", "godot-started", { reason: reason || "engine-start" });
      recordRuntimeLog("info", "jsbradge-startup-summary", summary);
      try {
        console.info("[JsBradge]", "jsbradge-startup-summary", summary);
      } catch (error) {
        // Console output is diagnostic-only; runtime log storage remains authoritative.
      }
    }
    function startPapiSmokeOnce(reason) {
      if (papiSmokeStarted) {
        return root.__jsbradgeGodotPapiSmokePromise;
      }
      if (!shouldRunPapiSmoke()) {
        root.__jsbradgePapiSmoke = { status: "skipped", reason: "manual-commercial-runtime" };
        recordRuntimeLog("info", "papi-smoke-skipped", root.__jsbradgePapiSmoke);
        return Promise.resolve(root.__jsbradgePapiSmoke);
      }
      papiSmokeStarted = true;
      recordRuntimeLog("info", "wechat-papi-smoke-started", { reason: reason || "engine-start" });
      root.__jsbradgeGodotPapiSmokePromise = runPapiRuntimeSmoke();
      return root.__jsbradgeGodotPapiSmokePromise;
    }
    root.__jsbradgeGodotStartPromise = engine.startGame().then(function onStarted() {
      recordStartupDiagnosticsOnce("engine-start-promise");
      return startPapiSmokeOnce("engine-start-promise");
    }).catch(function onStartError(error) {
      recordRuntimeLog("error", "godot-start-failed", error);
      console.error("[JsBradge] Godot start failed", error);
      throw error;
    });
    setTimeout(function startSmokeAfterDispatcherReady() {
      waitForGodotPapiDispatcher()
        .then(function onDispatcherReady() {
          return startPapiSmokeOnce("papi-dispatcher-ready");
        })
        .catch(function onDispatcherMissing(error) {
          recordRuntimeLog("warn", "godot-start-dispatcher-fallback-skipped", error);
        });
    }, 1000);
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

  function installGodotJsBehaviourRuntime() {
    try {
      const entryModule = loadPuertsMiniGameEntryModule("behaviour");
      const factory = entryModule && typeof entryModule.createGodotJsBehaviourHost === "function"
        ? entryModule.createGodotJsBehaviourHost
        : null;
      if (!factory) {
        recordRuntimeLog("info", "godot-js-behaviour-host-unavailable", { reason: "missing-factory" });
        return;
      }
      const bridge = createGodotJsBehaviourBridge();
      const context = createGodotJsBehaviourContext(bridge);
      root.__jsbradgeGodotJsBehaviourContext = context;
      root.__jsbradgeGodotJsBehaviourHost = factory(bridge, context);
      recordRuntimeLog("info", "godot-js-behaviour-host-installed", {
        hasDispatchEvent: Boolean(
          root.__jsbradgeGodotJsBehaviourHost &&
          typeof root.__jsbradgeGodotJsBehaviourHost.dispatchEvent === "function"
        )
      });
    } catch (error) {
      recordRuntimeLog("warn", "godot-js-behaviour-host-install-failed", normalizeRuntimeLogValue(error));
    }
  }

  function loadPuertsMiniGameEntryModule(reason) {
    const loader = root.__jsbradgeLoadPuertsMiniGameModule;
    if (typeof loader !== "function") {
      recordRuntimeLog("warn", "puerts-minigame-entry-unavailable", { reason: "missing-loader", caller: reason || "" });
      return null;
    }
    if (root.__jsbradgePuertsMiniGameEntryModule) {
      return root.__jsbradgePuertsMiniGameEntryModule;
    }
    const entryModule = loader("entry.mjs");
    root.__jsbradgePuertsMiniGameEntryModule = entryModule || null;
    recordRuntimeLog("info", "puerts-minigame-entry-loaded", {
      profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name,
      caller: reason || "",
      hasBehaviourHost: Boolean(entryModule && typeof entryModule.createGodotJsBehaviourHost === "function")
    });
    return root.__jsbradgePuertsMiniGameEntryModule;
  }

  function createGodotJsBehaviourBridge() {
    return {
      call: function callGodotPapiFromBehaviour(op, params) {
        return callPapiSmoke(op, params || {});
      }
    };
  }

  function createGodotJsBehaviourContext(bridge) {
    return {
      bridge: bridge,
      now: function now() {
        return Date.now();
      },
      setTimeout: function setHostTimeout(callback, ms) {
        return setTimeout(callback, ms);
      },
      recordEvent: function recordBasketballTsEvent(type, detail) {
        recordRuntimeLog("info", String(type || "basketball-ts-event"), {
          profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name,
          source: "puerts-ts-behaviour",
          detail: normalizeRuntimeLogValue(detail)
        });
      }
    };
  }

  function dispatchGodotJsBehaviourEvent(event) {
    const host = root.__jsbradgeGodotJsBehaviourHost;
    if (!host || typeof host.dispatchEvent !== "function") {
      return;
    }
    Promise.resolve()
      .then(function dispatchBehaviourEvent() {
        return host.dispatchEvent(event);
      })
      .then(function recordBehaviourDispatch(result) {
        if (event && event.type === "godot.behaviour.start") {
          recordRuntimeLog("info", "godot-js-behaviour-started", result || {});
        }
      })
      .catch(function recordBehaviourDispatchFailure(error) {
        recordRuntimeLog("error", "godot-js-behaviour-event-failed", {
          event: normalizeRuntimeLogValue(event),
          error: normalizeRuntimeLogValue(error)
        });
      });
  }

${profileRuntimeSource}
${createGodotRendererBlockerClassifierSource()}

  function waitForGodotPapiDispatcher() {
    const timeoutMs = Number(root.__jsbradgePapiSmokeTimeoutMs || 15000);
    const startedAt = Date.now();
    return new Promise(function waitForDispatcher(resolve, reject) {
      function pollDispatcher() {
        if (typeof root.__jsbradgeDispatchJson === "function") {
          resolve();
          return;
        }
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error("Timed out waiting for Godot __jsbradgeDispatchJson."));
          return;
        }
        setTimeout(pollDispatcher, 100);
      }
      pollDispatcher();
    });
  }

  function callPapiSmoke(op, params) {
    if (typeof root.__jsbradgeDispatchJson !== "function") {
      throw new Error("Godot PAPI dispatcher is not available.");
    }
    const command = {
      id: "wechat_papi_smoke_" + op.replace(/[^a-zA-Z0-9_]+/g, "_") + "_" + Date.now(),
      type: "api_call",
      payload: {
        op,
        params
      }
    };
    const rawResult = root.__jsbradgeDispatchJson(JSON.stringify(command));
    const result = typeof rawResult === "string" ? JSON.parse(rawResult) : rawResult;
    if (!result || result.ok !== true) {
      throw new Error("PAPI smoke op failed: " + op + " " + JSON.stringify(result || null));
    }
    return result.value;
  }

  function assertPapiObjectRef(value, expectedHandle, expectedClassName) {
    if (!value || value.__godotType !== "ObjectRef") {
      throw new Error("Expected Godot ObjectRef, got: " + JSON.stringify(value || null));
    }
    if (value.handle !== expectedHandle) {
      throw new Error("Unexpected Godot ObjectRef handle: " + String(value.handle));
    }
    if (expectedClassName && value.className !== expectedClassName) {
      throw new Error("Unexpected Godot ObjectRef class: " + String(value.className));
    }
  }

  function recordRuntimeLog(level, source, detail) {
    const entry = {
      level,
      source,
      detail: normalizeRuntimeLogValue(detail),
      session: String(root.__jsbradgeRuntimeLogSession || ""),
      timestamp: Date.now()
    };
    try {
      const logs = Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs : [];
      logs.push(entry);
      if (logs.length > 200) {
        logs.splice(0, logs.length - 200);
      }
      root.__jsbradgeRuntimeLogs = logs;
    } catch (error) {
      // Runtime diagnostics must not break startup.
    }

    persistRuntimeLogSnapshot();

    const endpoint = String(root.__jsbradgeRuntimeLogEndpoint || "");
    if (!endpoint || !root.wx || typeof root.wx.request !== "function") {
      return;
    }
    try {
      if (typeof root.__jsbradgeRecordHostActivity === "function") {
        root.__jsbradgeRecordHostActivity("game-runtime-log.request", { endpoint, source });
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
    const profile = root.__jsbradgeMiniGameProfile || {};
    const renderStrategy = root.__jsbradgeRenderStrategy || {};
    return {
      event: "jsbradge-startup-summary",
      schemaVersion: 1,
      status: "ok",
      platform: { id: "wechat", kind: "minigame" },
      runtimeBackend: { id: "wechat-minigame", kind: "minigame-host", engine: "wechat-jsvm" },
      godot: { project: "godot-js-bridge-demo", mainScene: profile.godotMainScene || "" },
      typescript: { scriptSlots: true, businessOwner: "typescript" },
      render: { strategy: renderStrategy.mode || "unknown", canvas: describeCanvas(canvas) },
      package: { profile: profile.name || "default", resources: "expanded" },
      diagnostics: { errorCount: countRuntimeLogsByLevel("error"), warningCount: countRuntimeLogsByLevel("warn") }
    };
  }

  function countRuntimeLogsByLevel(level) {
    return root.__jsbradgeRuntimeLogs.filter(function byLevel(entry) {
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

  function persistRuntimeLogSnapshot() {
    const session = String(root.__jsbradgeRuntimeLogSession || "");
    if (!session || !root.wx || !root.wx.env || !root.wx.env.USER_DATA_PATH || typeof root.wx.getFileSystemManager !== "function") {
      return;
    }
    try {
      const fsManager = root.wx.getFileSystemManager();
      if (!fsManager || typeof fsManager.writeFileSync !== "function") {
        return;
      }
      const safeSession = session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
      const filePath = String(root.wx.env.USER_DATA_PATH).replace(/\\/+$/, "") + "/jsbradge-runtime-log-" + safeSession + ".json";
      const logs = Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs.slice(-200) : [];
      fsManager.writeFileSync(filePath, JSON.stringify({ session, logs }), "utf8");
    } catch (error) {
      // Persistent diagnostics are best-effort and must never affect game startup.
    }
  }

  function normalizeRuntimeLogValue(value, depth, seen) {
    const nextDepth = Number(depth) || 0;
    const visited = seen || new WeakSet();
    if (value instanceof Error || isErrorLike(value)) {
      return {
        name: value.name,
        message: value.message,
        stack: value.stack
      };
    }
    if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    if (nextDepth >= 4) {
      return String(value);
    }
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
      for (const key of Object.keys(value).slice(0, 20)) {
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
  if (
    !runtimeProfile ||
    runtimeProfile.name !== "basketball" ||
    !runtimeProfile.commercialPolicy ||
    runtimeProfile.commercialPolicy.canvasFallbackAllowed !== false
  ) {
    return renderStrategy;
  }
  const runtimeRenderStrategy = { ...(renderStrategy || {}) };
  if (runtimeRenderStrategy.mode === "headless-canvas-validation") {
    runtimeRenderStrategy.mode = "godot-webgl-direct";
    runtimeRenderStrategy.engineArgs = [];
    runtimeRenderStrategy.godotRendererExpected = true;
    runtimeRenderStrategy.expectedRuntimeLogs = [
      "render-strategy-selected",
      "godot-render-diagnostic",
      "godot-webgl-direct-screen-canvas",
    ];
    runtimeRenderStrategy.commercialReadiness = "a-stage-mainline";
    runtimeRenderStrategy.purpose = "Commercial renderer target: Godot WebGL owns the screen canvas directly.";
  }
  runtimeRenderStrategy.screenCanvasVisualFallback = false;
  runtimeRenderStrategy.expectedRuntimeLogs = Array.isArray(runtimeRenderStrategy.expectedRuntimeLogs)
    ? runtimeRenderStrategy.expectedRuntimeLogs.filter(source => !/^wechat-canvas-visual-/.test(String(source || "")))
    : [];
  if (typeof runtimeRenderStrategy.purpose === "string") {
    runtimeRenderStrategy.purpose = runtimeRenderStrategy.purpose.replace(
      / while the WeChat canvas may draw validation markers\./,
      ".",
    );
  }
  return runtimeRenderStrategy;
}

function createProfileRuntimeSource(runtimeProfile) {
  if (runtimeProfile && runtimeProfile.name === "basketball") {
    return createBasketballPapiRuntimeSource();
  }
  return createVisualBridgePapiRuntimeSource();
}

function createBasketballPapiRuntimeSource() {
  return `  function runPapiRuntimeSmoke() {
    return runBasketballPapiRuntimeSmoke();
  }

${createBasketballPapiSmokeSource()}`;
}

function createBasketballPapiSmokeSource() {
  return `  function runBasketballPapiRuntimeSmoke() {
    const handles = {
      manager: "basketball_manager"
    };
    root.__jsbradgePapiSmoke = {
      status: "running",
      profile: "basketball",
      startedAt: Date.now()
    };
    return waitForGodotPapiDispatcher().then(function runBasketballSmokeCalls() {
      const managerRef = callPapiSmoke("papi.node.get", {
        path: "/root/BasketballDemo",
        handle: handles.manager,
        typeHint: "BasketballGameManager"
      });
      assertPapiObjectRef(managerRef, handles.manager);

      const initialState = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "get_game_state",
        args: []
      });
      if (!initialState || initialState.hasBall !== true) {
        throw new Error("Basketball profile smoke expected an initial frozen ball.");
      }

      const renderProfile = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "get_render_profile_snapshot",
        args: []
      });

      const baselineBallHandles = getBasketballBallBehaviourHandles();
      return Promise.resolve().then(function runScoreSmoke() {
        const beforeScore = initialState.score;
        return runBasketballTsScoreSmoke(handles, beforeScore, baselineBallHandles).then(function finishBasketballSmoke(scoredState) {
          recordRuntimeLog("info", "basketball-commercial-smoke-passed", {
            profile: "basketball",
            source: "puerts-ts-first",
            managerHandle: handles.manager,
            initialState: initialState,
            scoredState: scoredState,
            renderProfile: renderProfile
          });
          root.__jsbradgePapiSmoke = {
            status: "passed",
            profile: "basketball",
            completedAt: Date.now(),
            operations: 5,
            managerHandle: handles.manager,
            tsFirst: true
          };
          recordRuntimeLog("info", "papi-basketball-smoke-passed", root.__jsbradgePapiSmoke);
          recordRuntimeLog("info", "papi-smoke-passed", root.__jsbradgePapiSmoke);
        });
      });
    }).catch(function onBasketballPapiSmokeError(error) {
      root.__jsbradgePapiSmoke = {
        status: "failed",
        profile: "basketball",
        completedAt: Date.now(),
        error: normalizeRuntimeLogValue(error)
      };
      recordRuntimeLog("error", "papi-smoke-failed", root.__jsbradgePapiSmoke);
      throw error;
    });
  }

  function runBasketballTsScoreSmoke(handles, beforeScore, baselineBallHandles) {
    const behaviourHost = root.__jsbradgeGodotJsBehaviourHost;
    if (!behaviourHost || typeof behaviourHost.dispatchEvent !== "function") {
      throw new Error("Basketball behaviour host is missing for score smoke.");
    }
    return waitForBasketballBallBehaviourHandle(baselineBallHandles)
      .then(function dispatchPrescoreTrigger() {
        const ballHandle = findBasketballBallBehaviourHandle(baselineBallHandles);
        if (!ballHandle) {
          throw new Error("Basketball score smoke could not find a TS-spawned JSBallBehaviour instance.");
        }
        return behaviourHost.dispatchEvent({
          type: "godot.behaviour.trigger_enter",
          payload: {
            handle: ballHandle,
            other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" }
          }
        }).then(function returnBallHandle() {
          return ballHandle;
        });
      })
      .then(function dispatchScoreTrigger(ballHandle) {
        return behaviourHost.dispatchEvent({
          type: "godot.behaviour.trigger_enter",
          payload: {
            handle: ballHandle,
            other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" }
          }
        }).then(function returnBallHandle() {
          return ballHandle;
        });
      })
      .then(function assertScoreChain(ballHandle) {
        const scoredState = callPapiSmoke("papi.object.call", {
          target: handles.manager,
          method: "get_game_state",
          args: []
        });
        const afterScore = scoredState && scoredState.score;
        if (
          !scoredState ||
          typeof beforeScore !== "number" ||
          !Number.isFinite(beforeScore) ||
          typeof afterScore !== "number" ||
          !Number.isFinite(afterScore) ||
          afterScore <= beforeScore
        ) {
          throw new Error("Basketball TS trigger chain did not increase score.");
        }
        recordRuntimeLog("info", "basketball-score-chain-observed", {
          profile: "basketball",
          source: "puerts-ts-behaviour",
          ballHandle: ballHandle,
          beforeScore: beforeScore,
          afterScore: afterScore
        });
        return scoredState;
      });
  }

  function waitForBasketballBallBehaviourHandle(baselineBallHandles) {
    const startedAt = Date.now();
    const timeoutMs = Number(root.__jsbradgeBasketballBehaviourWaitMs || 3000);
    return new Promise(function pollBallBehaviour(resolve, reject) {
      function poll() {
        const handle = findBasketballBallBehaviourHandle(baselineBallHandles);
        if (handle) {
          resolve(handle);
          return;
        }
        if (Date.now() - startedAt >= timeoutMs) {
          reject(new Error("Basketball score smoke timed out waiting for a TS-spawned JSBallBehaviour instance."));
          return;
        }
        setTimeout(poll, 50);
      }
      poll();
    });
  }

  function findBasketballBallBehaviourHandle(baselineBallHandles) {
    const baseline = Array.isArray(baselineBallHandles) ? baselineBallHandles : [];
    const baselineSet = {};
    for (const handle of baseline) {
      baselineSet[String(handle || "")] = true;
    }
    const handles = getBasketballBallBehaviourHandles();
    const freshHandles = handles.filter(function filterFreshBallHandle(handle) {
      return !baselineSet[handle];
    });
    if (freshHandles.length > 0) {
      return freshHandles[freshHandles.length - 1];
    }
    return "";
  }

  function getBasketballBallBehaviourHandles() {
    const behaviourHost = root.__jsbradgeGodotJsBehaviourHost;
    const snapshot = behaviourHost && behaviourHost.snapshot;
    const handles = snapshot && Array.isArray(snapshot.handles) ? snapshot.handles : [];
    const ballHandles = [];
    for (const handle of handles) {
      const text = String(handle || "");
      const match = /^basketball_ball_(\\d+)$/.exec(text);
      if (match) {
        ballHandles.push(text);
      }
    }
    ballHandles.sort(function compareBallHandle(left, right) {
      const leftId = Number(/^basketball_ball_(\\d+)$/.exec(left)[1]);
      const rightId = Number(/^basketball_ball_(\\d+)$/.exec(right)[1]);
      return leftId - rightId;
    });
    for (const handle of handles) {
      const text = String(handle || "");
      if (text !== "basketball_manager" && text.toLowerCase().indexOf("ball") >= 0 && ballHandles.indexOf(text) < 0) {
        ballHandles.push(text);
      }
    }
    return ballHandles;
  }

  function assertBehaviourUpdateResult(result, label) {
    if (!result || result.status === "missing_instance" || result.status !== "updated") {
      throw new Error("Basketball behaviour " + label + " failed: " + JSON.stringify(normalizeRuntimeLogValue(result)));
    }
  }

`;
}

function createVisualBridgePapiRuntimeSource() {
  return `  function runPapiRuntimeSmoke() {
    const profileName = root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name;
    if (profileName === "basketball") {
      return runBasketballPapiRuntimeSmoke();
    }
    return runVisualBridgePapiRuntimeSmoke();
  }

${createBasketballPapiSmokeSource()}
  function runVisualBridgePapiRuntimeSmoke() {
    const handles = {
      root: "wechat_smoke_root",
      statusLabel: "wechat_visual_status_label",
      logLabel: "wechat_visual_log_label",
      court: "wechat_visual_court_" + Date.now(),
      hoop: "wechat_visual_hoop_" + Date.now(),
      ball: "wechat_visual_ball_" + Date.now(),
      title: "wechat_visual_title_" + Date.now(),
      score: "wechat_visual_score_" + Date.now(),
      power: "wechat_visual_power_" + Date.now()
    };
    const visualSpec = loadPuertsMiniGameVisualSpec();
    const smokeText = visualSpec.title || "Puerts-style Godot WX visual bridge";
    root.__jsbradgePapiSmoke = {
      status: "running",
      startedAt: Date.now()
    };
    return waitForGodotPapiDispatcher().then(function runSmokeCalls() {
      const rootRef = callPapiSmoke("papi.node.get", {
        path: "/root/Main",
        handle: handles.root,
        typeHint: "Node"
      });
      assertPapiObjectRef(rootRef, handles.root, "Control");

      const statusLabelRef = callPapiSmoke("papi.node.get", {
        path: "/root/Main/StatusLabel",
        handle: handles.statusLabel,
        typeHint: "Label"
      });
      assertPapiObjectRef(statusLabelRef, handles.statusLabel, "Label");

      const logLabelRef = callPapiSmoke("papi.node.get", {
        path: "/root/Main/LogLabel",
        handle: handles.logLabel,
        typeHint: "Label"
      });
      assertPapiObjectRef(logLabelRef, handles.logLabel, "Label");

      callPapiSmoke("papi.object.set", {
        target: handles.statusLabel,
        property: "text",
        value: "Bridge ready: JS owns the visible Godot scene"
      });
      callPapiSmoke("papi.object.set", {
        target: handles.logLabel,
        property: "text",
        value: "PAPI created ColorRect/Label nodes and will animate the ball from WeChat JS."
      });

      const titleRef = createPapiVisualNode("Label", handles.title, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.title,
        property: "text",
        value: smokeText
      });
      callPapiSmoke("papi.object.set", {
        target: handles.title,
        property: "position",
        value: vector2(44, 112)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.title,
        property: "size",
        value: vector2(620, 34)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.title,
        property: "modulate",
        value: color(0.94, 0.98, 1.0, 1.0)
      });

      const courtRef = createPapiVisualNode("ColorRect", handles.court, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.court,
        property: "position",
        value: vector2(44, 154)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.court,
        property: "size",
        value: vector2(600, 330)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.court,
        property: "color",
        value: colorFromSpec(visualSpec.courtColor, 0.06, 0.37, 0.32, 1.0)
      });

      const hoopRef = createPapiVisualNode("ColorRect", handles.hoop, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.hoop,
        property: "position",
        value: vector2(532, 214)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.hoop,
        property: "size",
        value: vector2(76, 14)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.hoop,
        property: "color",
        value: colorFromSpec(visualSpec.hoopColor, 0.18, 0.77, 0.71, 1.0)
      });

      const ballRef = createPapiVisualNode("ColorRect", handles.ball, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.ball,
        property: "position",
        value: vector2(92, 368)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.ball,
        property: "size",
        value: vector2(46, 46)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.ball,
        property: "color",
        value: colorFromSpec(visualSpec.ballColor, 1.0, 0.55, 0.08, 1.0)
      });

      const powerRef = createPapiVisualNode("ColorRect", handles.power, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.power,
        property: "position",
        value: vector2(92, 430)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.power,
        property: "size",
        value: vector2(140, 12)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.power,
        property: "color",
        value: colorFromSpec(visualSpec.powerColor, 0.98, 0.86, 0.24, 1.0)
      });

      const scoreRef = createPapiVisualNode("Label", handles.score, handles.root);
      callPapiSmoke("papi.object.set", {
        target: handles.score,
        property: "text",
        value: "Score 0 | JS frame 0"
      });
      callPapiSmoke("papi.object.set", {
        target: handles.score,
        property: "position",
        value: vector2(360, 424)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.score,
        property: "size",
        value: vector2(250, 32)
      });
      callPapiSmoke("papi.object.set", {
        target: handles.score,
        property: "modulate",
        value: color(0.97, 0.94, 0.78, 1.0)
      });

      assertPapiObjectRef(titleRef, handles.title, "Label");
      assertPapiObjectRef(courtRef, handles.court, "ColorRect");
      assertPapiObjectRef(hoopRef, handles.hoop, "ColorRect");
      assertPapiObjectRef(ballRef, handles.ball, "ColorRect");
      assertPapiObjectRef(powerRef, handles.power, "ColorRect");
      assertPapiObjectRef(scoreRef, handles.score, "Label");

      const text = callPapiSmoke("papi.object.get", {
        target: handles.title,
        property: "text"
      });
      if (text !== smokeText) {
        throw new Error("PAPI visual text roundtrip mismatch: " + String(text));
      }
      const className = callPapiSmoke("papi.object.call", {
        target: handles.ball,
        method: "get_class",
        args: []
      });
      if (className !== "ColorRect") {
        throw new Error("PAPI visual get_class mismatch: " + String(className));
      }

      startPapiVisualDemo(handles, visualSpec);

      root.__jsbradgePapiSmoke = {
        status: "passed",
        completedAt: Date.now(),
        operations: 37,
        visualHandles: handles
      };
      recordRuntimeLog("info", "papi-visual-demo-ready", root.__jsbradgeVisualBridgeDemo);
      recordRuntimeLog("info", "papi-smoke-passed", root.__jsbradgePapiSmoke);
    }).catch(function onPapiSmokeError(error) {
      root.__jsbradgePapiSmoke = {
        status: "failed",
        completedAt: Date.now(),
        error: normalizeRuntimeLogValue(error)
      };
      recordRuntimeLog("error", "papi-smoke-failed", root.__jsbradgePapiSmoke);
      throw error;
    });
  }

  function startBasketballCanvasValidationDemo(state) {
    const visualSpec = loadPuertsMiniGameVisualSpec();
    root.__jsbradgeVisualBridgeDemo = {
      status: "running",
      profile: "basketball",
      startedAt: Date.now(),
      frame: 0,
      score: state && Number.isFinite(Number(state.score)) ? Number(state.score) : 0,
      source: "puerts-basketball-godot-profile",
      resourceModule: "JSGameManager/JSBallBehaviour"
    };
    root.__jsbradgeVisualBridgeRenderer = startWechatCanvasVisualRenderer(root.__jsbradgeRenderStrategy);
    drawWechatCanvasVisualDemo(root.__jsbradgeVisualBridgeDemo);
    recordRuntimeLog("info", "basketball-canvas-validation-ready", {
      renderer: root.__jsbradgeVisualBridgeRenderer && root.__jsbradgeVisualBridgeRenderer.mode,
      profile: "basketball",
      visualSpec: visualSpec && visualSpec.name ? visualSpec.name : "fallback"
    });
  }

  function createPapiVisualNode(className, handle, parentHandle) {
    const ref = callPapiSmoke("papi.class.create", {
      className,
      handle,
      args: []
    });
    callPapiSmoke("papi.object.call", {
      target: parentHandle,
      method: "add_child",
      args: [ref]
    });
    callPapiSmoke("papi.object.set", {
      target: handle,
      property: "name",
      value: handle
    });
    return ref;
  }

  function startPapiVisualDemo(handles, visualSpec) {
    if (root.__jsbradgeVisualBridgeTimer) {
      clearInterval(root.__jsbradgeVisualBridgeTimer);
      root.__jsbradgeVisualBridgeTimer = null;
    }
    root.__jsbradgeVisualBridgeDemo = {
      status: "running",
      startedAt: Date.now(),
      frame: 0,
      score: 0,
      handles: handles,
      source: visualSpec && visualSpec.source ? String(visualSpec.source) : "puerts-basketball-style-godot-visual",
      resourceModule: visualSpec && visualSpec.name ? String(visualSpec.name) : "godot-basketball-visual-demo"
    };
    root.__jsbradgeVisualBridgeRenderer = startWechatCanvasVisualRenderer(root.__jsbradgeRenderStrategy);
    drawWechatCanvasVisualDemo(root.__jsbradgeVisualBridgeDemo);
    root.__jsbradgeVisualBridgeTimer = setInterval(function tickVisualBridgeDemo() {
      const visual = root.__jsbradgeVisualBridgeDemo || {};
      try {
        const frame = Number(visual.frame || 0) + 1;
        const phase = frame % 24;
        const arc = Math.sin((phase / 24) * Math.PI);
        const x = 92 + phase * 18;
        const y = 368 - arc * 136;
        const powerWidth = 72 + ((frame * 17) % 154);
        const scored = phase === 23;
        visual.frame = frame;
        visual.score = Number(visual.score || 0) + (scored ? 1 : 0);
        visual.lastUpdateAt = Date.now();
        visual.status = "running";
        drawWechatCanvasVisualDemo(visual);
        callPapiSmoke("papi.object.set", {
          target: handles.ball,
          property: "position",
          value: vector2(x, y)
        });
        callPapiSmoke("papi.object.set", {
          target: handles.power,
          property: "size",
          value: vector2(powerWidth, 12)
        });
        callPapiSmoke("papi.object.set", {
          target: handles.score,
          property: "text",
          value: "Score " + visual.score + " | JS frame " + frame
        });
        if (frame === 1 || frame % 12 === 0) {
          recordRuntimeLog("info", "papi-visual-demo-tick", {
            frame: frame,
            score: visual.score,
            ball: { x: x, y: y }
          });
        }
      } catch (error) {
        clearInterval(root.__jsbradgeVisualBridgeTimer);
        root.__jsbradgeVisualBridgeTimer = null;
        root.__jsbradgeVisualBridgeDemo = {
          status: "failed",
          completedAt: Date.now(),
          error: normalizeRuntimeLogValue(error),
          handles: handles
        };
        recordRuntimeLog("error", "papi-visual-demo-failed", root.__jsbradgeVisualBridgeDemo);
      }
    }, 250);
  }

  function startWechatCanvasVisualRenderer(renderStrategy) {
    const strategy = renderStrategy || {};
    if (strategy.screenCanvasVisualFallback === false) {
      recordRuntimeLog("info", "wechat-canvas-visual-disabled", { mode: strategy.mode || "unknown" });
      return null;
    }
    const canvas = root.canvas || (root.GameGlobal && root.GameGlobal.canvas);
    if (!canvas || typeof canvas.getContext !== "function") {
      recordRuntimeLog("warn", "wechat-canvas-visual-unavailable", { reason: "missing-canvas" });
      return null;
    }
    const width = Math.max(1, Number(canvas.width || canvas.clientWidth || 320));
    const height = Math.max(1, Number(canvas.height || canvas.clientHeight || 568));
    try {
      const context2d = canvas.getContext("2d");
      if (context2d && typeof context2d.fillRect === "function") {
        const renderer2d = {
          mode: "2d",
          width: width,
          height: height,
          draw: function draw2dVisual(visual) {
            drawWechatCanvasVisual2d(context2d, width, height, visual || {});
          }
        };
        recordRuntimeLog("info", "wechat-canvas-visual-ready", { mode: renderer2d.mode, width: width, height: height });
        return renderer2d;
      }
    } catch (error) {
      recordRuntimeLog("warn", "wechat-canvas-visual-2d-failed", normalizeRuntimeLogValue(error));
    }
    try {
      const gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true }) ||
        canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true });
      if (!gl) {
        recordRuntimeLog("warn", "wechat-canvas-visual-unavailable", { reason: "missing-webgl" });
        return null;
      }
      const rendererWebgl = createWechatCanvasWebGLRenderer(gl, width, height);
      recordRuntimeLog("info", "wechat-canvas-visual-ready", { mode: rendererWebgl.mode, width: width, height: height });
      return rendererWebgl;
    } catch (error) {
      recordRuntimeLog("warn", "wechat-canvas-visual-webgl-failed", normalizeRuntimeLogValue(error));
      return null;
    }
  }

  function drawWechatCanvasVisualDemo(visual) {
    const renderer = root.__jsbradgeVisualBridgeRenderer;
    if (!renderer || typeof renderer.draw !== "function") {
      return;
    }
    try {
      renderer.draw(visual || {});
    } catch (error) {
      recordRuntimeLog("warn", "wechat-canvas-visual-draw-failed", normalizeRuntimeLogValue(error));
    }
  }

  function drawWechatCanvasVisual2d(ctx, width, height, visual) {
    const sx = width / 320;
    const sy = height / 568;
    const frame = Number(visual.frame || 0);
    const score = Number(visual.score || 0);
    const phase = frame % 24;
    const arc = Math.sin((phase / 24) * Math.PI);
    const ballX = 44 + phase * 8.5;
    const ballY = 396 - arc * 148;
    const powerWidth = 80 + ((frame * 13) % 132);
    ctx.fillStyle = "#111820";
    ctx.fillRect(0, 0, width, height);
    fillRect2d(ctx, sx, sy, 26, 98, 268, 322, "#0e5f55");
    fillRect2d(ctx, sx, sy, 34, 106, 252, 306, "#123f3d");
    fillRect2d(ctx, sx, sy, 226, 154, 54, 14, "#26c6bc");
    fillRect2d(ctx, sx, sy, 234, 166, 38, 5, "#f0f7ff");
    fillRect2d(ctx, sx, sy, 44, 438, powerWidth, 13, "#f4d13d");
    fillRect2d(ctx, sx, sy, ballX, ballY, 34, 34, "#f28c18");
    fillRect2d(ctx, sx, sy, ballX + 11, ballY + 4, 4, 26, "#8b3f12");
    fillRect2d(ctx, sx, sy, 42, 42, 236, 28, "#eef7ff");
    fillRect2d(ctx, sx, sy, 42, 76, 154, 12, "#57d6c9");
    fillRect2d(ctx, sx, sy, 204, 76, 62 + (score % 4) * 10, 12, "#f4d13d");
  }

  function fillRect2d(ctx, sx, sy, x, y, width, height, colorValue) {
    ctx.fillStyle = colorValue;
    ctx.fillRect(Math.round(x * sx), Math.round(y * sy), Math.max(1, Math.round(width * sx)), Math.max(1, Math.round(height * sy)));
  }

  function createWechatCanvasWebGLRenderer(gl, width, height) {
    const vertexShader = compileWechatVisualShader(gl, gl.VERTEX_SHADER, "attribute vec2 a_position;uniform vec2 u_resolution;void main(){vec2 zeroToOne=a_position/u_resolution;vec2 clip=zeroToOne*2.0-1.0;gl_Position=vec4(clip*vec2(1.0,-1.0),0.0,1.0);}");
    const fragmentShader = compileWechatVisualShader(gl, gl.FRAGMENT_SHADER, "precision mediump float;uniform vec4 u_color;void main(){gl_FragColor=u_color;}");
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error("wechat visual shader link failed: " + gl.getProgramInfoLog(program));
    }
    const positionLocation = gl.getAttribLocation(program, "a_position");
    const resolutionLocation = gl.getUniformLocation(program, "u_resolution");
    const colorLocation = gl.getUniformLocation(program, "u_color");
    const buffer = gl.createBuffer();
    return {
      mode: "webgl",
      width: width,
      height: height,
      draw: function drawWebGLVisual(visual) {
        drawWechatCanvasVisualWebGL(gl, program, buffer, positionLocation, resolutionLocation, colorLocation, width, height, visual || {});
      }
    };
  }

  function compileWechatVisualShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error("wechat visual shader compile failed: " + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function drawWechatCanvasVisualWebGL(gl, program, buffer, positionLocation, resolutionLocation, colorLocation, width, height, visual) {
    const sx = width / 320;
    const sy = height / 568;
    const frame = Number(visual.frame || 0);
    const score = Number(visual.score || 0);
    const phase = frame % 24;
    const arc = Math.sin((phase / 24) * Math.PI);
    const ballX = 44 + phase * 8.5;
    const ballY = 396 - arc * 148;
    const powerWidth = 80 + ((frame * 13) % 132);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0.067, 0.094, 0.125, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(resolutionLocation, width, height);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 26, 98, 268, 322, [0.055, 0.373, 0.333, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 34, 106, 252, 306, [0.071, 0.247, 0.239, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 226, 154, 54, 14, [0.149, 0.776, 0.737, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 234, 166, 38, 5, [0.941, 0.969, 1, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 44, 438, powerWidth, 13, [0.957, 0.82, 0.239, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, ballX, ballY, 34, 34, [0.949, 0.549, 0.094, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, ballX + 11, ballY + 4, 4, 26, [0.545, 0.247, 0.071, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 42, 42, 236, 28, [0.933, 0.969, 1, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 42, 76, 154, 12, [0.341, 0.839, 0.788, 1]);
    drawWebGLRect(gl, buffer, colorLocation, sx, sy, 204, 76, 62 + (score % 4) * 10, 12, [0.957, 0.82, 0.239, 1]);
  }

  function drawWebGLRect(gl, buffer, colorLocation, sx, sy, x, y, width, height, rgba) {
    const x1 = x * sx;
    const y1 = y * sy;
    const x2 = (x + width) * sx;
    const y2 = (y + height) * sy;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x1, y1, x2, y1, x1, y2, x1, y2, x2, y1, x2, y2]), gl.STREAM_DRAW);
    gl.uniform4f(colorLocation, rgba[0], rgba[1], rgba[2], rgba[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function loadPuertsMiniGameVisualSpec() {
    const fallbackSpec = {
      name: "godot-basketball-visual-demo",
      source: "puerts-basketball-style-godot-visual",
      title: "Puerts-style Godot WX visual bridge"
    };
    try {
      const entryModule = loadPuertsMiniGameEntryModule("visual-spec");
      const factory = entryModule && typeof entryModule.createGodotBasketballVisualSpec === "function"
        ? entryModule.createGodotBasketballVisualSpec
        : null;
      if (!factory) {
        recordRuntimeLog(root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name === "basketball" ? "info" : "warn", "puerts-minigame-entry-unavailable", {
          reason: "missing-factory",
          profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name
        });
        return fallbackSpec;
      }
      const spec = factory() || {};
      return Object.assign({}, fallbackSpec, spec);
    } catch (error) {
      recordRuntimeLog("warn", "puerts-minigame-entry-load-failed", normalizeRuntimeLogValue(error));
      return fallbackSpec;
    }
  }

  function vector2(x, y) {
    return {
      __godotType: "Vector2",
      x,
      y
    };
  }

  function color(r, g, b, a) {
    return {
      __godotType: "Color",
      r,
      g,
      b,
      a
    };
  }

  function colorFromSpec(value, fallbackR, fallbackG, fallbackB, fallbackA) {
    if (!value || typeof value !== "object") {
      return color(fallbackR, fallbackG, fallbackB, fallbackA);
    }
    return color(
      numberOrFallback(value.r, fallbackR),
      numberOrFallback(value.g, fallbackG),
      numberOrFallback(value.b, fallbackB),
      numberOrFallback(value.a, fallbackA)
    );
  }

  function numberOrFallback(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
`;
}

function createGameJson() {
  return {
    deviceOrientation: "landscape",
    iOSHighPerformance: true,
    "iOSHighPerformance+": false,
    showStatusBar: false,
  };
}

function createProjectConfig(miniGameAppId, assets) {
  const remoteAssets = assets.filter(asset => asset.packaging === "remote");
  const config = {
    description: "Generated by JsBradge from Godot Web export output.",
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
      ignore: [],
      include: createLocalGodotRuntimeIncludes(assets),
    },
    editorSetting: {
      tabIndent: "insertSpaces",
      tabSize: 2,
    },
  };
  if (remoteAssets.length > 0) {
    config.packOptions.ignore = remoteAssets.map(asset => ({
      type: "file",
      value: asset.target,
    }));
    const remoteTargets = new Set(remoteAssets.map(asset => asset.target));
    config.packOptions.include = config.packOptions.include.filter(asset => !remoteTargets.has(asset.value));
  }
  return config;
}

function createLocalGodotRuntimeIncludes(assets) {
  const requiredTargets = new Set(["godot/index.pck.bin.txt", "godot/index.wasm", "godot/index.wasm.br"]);
  return assets
    .filter(asset => asset.packaging === "local" && requiredTargets.has(asset.target))
    .map(asset => ({ type: "file", value: asset.target }));
}

function createProjectPrivateConfig(projectConfig) {
  return {
    description: "Generated by JsBradge to keep WeChat DevTools automation aligned with project.config.json.",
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
) {
  const remoteWasmEnabled = isRemoteWasmEnabled();
  const releaseProfile = resolveReleaseProfile();
  const scriptBusinessOwner = runtimeProfile.scriptBusinessOwner;
  const runtimeBackend = createMiniGameRuntimeBackendManifest({
    platform: "wechat",
    bundleName: profile.resourceSourceDir || "sample-game/puerts-basketball",
  });
  const tsBundle = createTsBundleManifest(outputDir, profile);
  const godot = {
    executable: "godot/index",
    mainPack: godotMainPack,
    mainScene: runtimeProfile.godotMainScene,
    renderStrategy,
  };
  const commercialManifest = createCommercialManifest({
    platform: "wechat",
    runtimeBackend,
    scriptBusinessOwner,
    tsBundle,
    godot,
    renderStrategy,
  });
  validateCommercialManifest(commercialManifest);
  return {
    generatedBy: "JsBradge package-wechat-minigame",
    generatedAt: new Date().toISOString(),
    releaseProfile,
    renderStrategy: renderStrategy.mode,
    source: "godot-js-bridge-demo/build/web",
    boundary:
      "Package generation, static validation, and DevTools preview are separate from upload approval, device runtime, WebGL, audio, input, file-system compatibility, and performance validation.",
    entry: "game.js",
    runtimeBackend,
    scriptBusinessOwner,
    tsBundle,
    commercialManifest,
    wechat: {
      appid: miniGameAppId,
      appidSource: miniGameAppId === defaultMiniGameAppId ? "default-placeholder" : "WECHAT_MINIGAME_APPID",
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

function createTsBundleManifest(packageRoot, profile) {
  const resourceManifest = readMiniGameResourceManifest(packageRoot);
  const source = profile.resourceSourceDir || normalizeResourceSourceDir(resourceManifest.sourceDir);
  const manifest = profile.name === "basketball"
    ? "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json"
    : "puerts_minigame_js_resources/jsbradge.minigame-resources.json";
  const manifestPath = path.join(packageRoot, manifest);
  const manifestDigest = sha256File(manifestPath);
  const modulePaths = profile.name === "basketball"
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8")).modules
    : resourceManifest.resources;
  const modules = modulePaths.map(modulePath => ({
    path: modulePath,
    digest: sha256File(path.join(packageRoot, "puerts_minigame_js_resources", modulePath)),
  }));
  const canonical = {
    source,
    manifest,
    manifestDigest,
    modules,
  };
  return {
    ...canonical,
    digest: sha256Buffer(Buffer.from(JSON.stringify(canonical), "utf8")),
  };
}

function readMiniGameResourceManifest(packageRoot) {
  const manifestPath = path.join(packageRoot, "puerts_minigame_js_resources", "jsbradge.minigame-resources.json");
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
          commercialAcceptance: sdkModule.STAGE_E.commercialAcceptance === true,
          wxApiMethods: sdkModule.STAGE_E.wxApiMethods,
          wxApiMethodTableCovered: sdkModule.STAGE_E.wxApiMethodTableCovered === true,
          wxApiSemanticCoverage,
          matrixCommercialClosed: sdkModule.STAGE_E.matrixCommercialClosed === true,
          matrixClosed: sdkModule.STAGE_E.matrixClosed === true,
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
    commercialClosed: counts.methodTableOnly === 0,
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
    throw new Error(`Godot SDK metadata VERSION is missing: ${sdkPath}`);
  }
  if (!Array.isArray(sandbox.module.exports.MODULES)) {
    throw new Error(`Godot SDK metadata MODULES is missing: ${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_B || sandbox.module.exports.STAGE_B.coreApi !== true) {
    throw new Error(`Godot SDK metadata STAGE_B is missing: ${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_C || sandbox.module.exports.STAGE_C.mediaResource !== true) {
    throw new Error(`Godot SDK metadata STAGE_C is missing: ${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_D || sandbox.module.exports.STAGE_D.platformExtensions !== true) {
    throw new Error(`Godot SDK metadata STAGE_D is missing: ${sdkPath}`);
  }
  if (!sandbox.module.exports.STAGE_E || sandbox.module.exports.STAGE_E.wxApiMethodTableCovered !== true) {
    throw new Error(`Godot SDK metadata STAGE_E is missing: ${sdkPath}`);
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
      matrixCommercialClosed: sandbox.module.exports.STAGE_E.matrixCommercialClosed === true,
      matrixClosed: sandbox.module.exports.STAGE_E.matrixClosed === true,
    },
  };
}

function sanitizeCommercialMiniGameResources(resourceDir) {
  const baseGodotJs = path.join(resourceDir, "Base", "godot.js");
  if (!fs.existsSync(baseGodotJs)) {
    return;
  }
  const source = fs.readFileSync(baseGodotJs, "utf8");
  const sanitized = source.replace(
    /    applyInputEvent\(event\) \{[\s\S]*?    consumeInputFrame\(\) \{/,
    "    applyInputEvent(_event) {\n        return;\n    }\n    consumeInputFrame() {",
  ).replace(
    /    consumeInputFrame\(\) \{[\s\S]*?    \}\r?\n\}/,
    "    consumeInputFrame() {\n        return;\n    }\n}"
  );
  if (sanitized === source) {
    if (/applyInputEvent|consumeInputFrame|context\.input|wechat\.touch_|douyin\.touch_/.test(source)) {
      throw new Error(`Unable to remove direct behaviour input path from ${baseGodotJs}`);
    }
    return;
  }
  fs.writeFileSync(baseGodotJs, sanitized, "utf8");
}

function createGeneratedReadme(miniGameAppId, remoteAssetBaseUrl, runtimeLogEndpoint, runtimeLogSession, renderStrategy, runtimeProfile) {
  const appidLine =
    miniGameAppId === defaultMiniGameAppId
      ? "当前包使用占位 appid `touristappid`，只能做结构验证；执行微信开发者工具 `preview` 前需要设置 `WECHAT_MINIGAME_APPID=<小游戏 AppID>` 后重新生成。"
      : `当前包使用环境变量 \`WECHAT_MINIGAME_APPID\` 写入的小游戏 AppID：\`${miniGameAppId}\`。`;
  const assetModeLine = remoteAssetBaseUrl
    ? `当前包使用远程 Godot 资源模式：\`.pck\` 不进入微信代码包，运行时通过 \`${remoteAssetBaseUrl}\` 下发；\`.wasm\` 默认保留在代码包内，因为微信 \`WXWebAssembly.instantiate\` 只接受包内 \`.wasm/.wasm.br\` 路径。`
    : "当前包使用本地 Godot 资源模式：`.wasm` 和 `.pck` 会进入工程目录，适合结构回归；真实微信 `preview` 通常会因为 Godot WASM 超过 4MB 代码包限制而需要远程资源模式。";
  const runtimeLogLine = runtimeLogEndpoint
    ? `当前包启用了测试期运行时日志回传：\`${runtimeLogEndpoint}\`。${runtimeLogSession ? `本次自动化日志会同时写入微信模拟器用户目录，session 为 \`${runtimeLogSession}\`。` : ""}`
    : "当前包未启用测试期运行时日志回传；设置 `WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT` 后会把模拟器内错误回传给本机自动化脚本。";
  const renderStrategyLine =
    renderStrategy && renderStrategy.mode === "headless-canvas-validation"
      ? renderStrategy.screenCanvasVisualFallback === false
        ? "当前渲染策略是 `headless-canvas-validation`：Godot 以 `--headless` 验证 `papi.*` 语义。WeChat canvas visual fallback is disabled by the commercial basketball profile."
        : "当前渲染策略是 `headless-canvas-validation`：Godot 以 `--headless` 验证 `papi.*` 语义，微信屏幕 canvas 绘制 Puerts Basketball-style 标记。这是阶段性验证画面，不代表 Puerts Basketball 最终渲染已还原。"
      : `当前渲染策略是 \`${renderStrategy && renderStrategy.mode ? renderStrategy.mode : "unknown"}\`：${renderStrategy && renderStrategy.purpose ? renderStrategy.purpose : "未声明用途"}`;
  const profileLine = `当前 profile 是 \`${runtimeProfile.name}\`：${runtimeProfile.displayName}；Godot 主场景 \`${runtimeProfile.godotMainScene}\`，业务资源目录 \`${runtimeProfile.resourceSourceDir}\`。`;
  const projectConfigLine =
    miniGameAppId === defaultMiniGameAppId
      ? "`project.config.json`：微信开发者工具项目配置，当前使用占位 appid `touristappid`。"
      : `\`project.config.json\`：微信开发者工具项目配置，AppID 为 \`${miniGameAppId}\`，项目名为 \`${miniGameProjectName}\`。`;

  return `# JsBradge 微信小游戏包

这个目录由 \`npm run package:wechat-minigame\` 从 \`godot-js-bridge-demo/build/web\` 生成。

## 包结构

- \`game.js\`：微信小游戏入口，加载 adapter 和 Godot Web runtime。
- \`game.json\`：小游戏基础配置。
- ${projectConfigLine}
- \`adapter/puerts-minigame-compat.js\`：对齐 Puerts 小游戏公开宿主边界，提供 \`wxRequire\`、\`__tgjsSetPromiseRejectCallback\` 和 \`puerts_minigame_js_resources\` 模块加载入口。
- \`adapter/wechat-godot-adapter.js\`：最小 \`window/document/fetch/canvas/requestAnimationFrame\` 兼容层。
- \`puerts_minigame_js_resources/\`：预留给 Puerts-style 业务 JS 资源目录，路径与 Puerts 小游戏构建输出保持一致。
- \`godot/\`：Godot Web 导出的 JS/WASM/PCK 资源，不包含浏览器 \`index.html\`。

## AppID

${appidLine}

## Godot 资源模式

${assetModeLine}

## 运行时日志

${runtimeLogLine}

## 渲染策略

${renderStrategyLine}${runtimeProfile && runtimeProfile.name === "basketball" && renderStrategy && renderStrategy.screenCanvasVisualFallback === false && !/WeChat canvas visual fallback is disabled/.test(renderStrategyLine) ? "\n\nWeChat canvas visual fallback is disabled by the commercial basketball profile." : ""}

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
    throw new Error(`Invalid WECHAT_MINIGAME_APPID format: ${value}`);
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
    throw new Error(`Invalid WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL protocol: ${value}`);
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
    throw new Error(`Invalid WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT protocol: ${value}`);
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

function resolveMiniGameResourceSourceDir(profile, env = process.env) {
  const value = (env.JSBRADGE_MINIGAME_RESOURCE_SOURCE_DIR || "").trim();
  return value || (profile && profile.resourceSourceDir) || "sample-game/minigame";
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
    throw new Error(`Invalid WECHAT_MINIGAME_INLINE_REMOTE_ASSET_MAX_BYTES: ${value}`);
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
  assertDirectory(sourceDir, `Missing directory: ${sourceDir}`);
  assertInside(targetDir, outputDir);
  fs.rmSync(targetDir, { recursive: true, force: true });
  copyDirectory(sourceDir, targetDir);
}

function copyDirectory(sourceDir, targetDir) {
  assertDirectory(sourceDir, `Missing directory: ${sourceDir}`);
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
    throw new Error(message || `Missing file: ${filePath}`);
  }
}

function assertDirectory(dirPath, message) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(message || `Missing directory: ${dirPath}`);
  }
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`Refusing to access path outside expected directory: ${resolvedChild}`);
  }
}

main();
