#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
const { patchGodotRuntimeJs } = require("../godot-web-minigame-template/godot-web-minigame-template.cjs");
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

const root = path.resolve(__dirname, "..", "..");
const miniGameProjectConfig = loadMiniGameProjectConfig({ frameworkRoot: root, platform: "douyin" });
const godotProjectRoot = miniGameProjectConfig.projectRoot;
const buildRoot = path.join(godotProjectRoot, "build");
const webBuildDir = miniGameProjectConfig.webBuildDir;
const webExportMetadataPath = path.join(webBuildDir, "jsbradge.web-export.json");
const webBuildLabel = miniGameProjectConfig.webBuildLabel;
const outputDir = miniGameProjectConfig.outputDir;
const douyinHostDir = path.join(root, "douyin-host");
const douyinSdkDir = path.join(douyinHostDir, "godot-sdk");
const minigameCompatSource = path.join(root, "wechat-host", "jsbradge-minigame-compat.js");
const sharedSdkDir = path.join(root, "mini-game-host", "shared-sdk");
const resourceSourceDir = miniGameProjectConfig.resourceSourceDir;
const douyinAppId = miniGameProjectConfig.appId;
const douyinGodotPackFileName = "index.bin";
const sourceWebRuntimePath = path.join(godotProjectRoot, "addons", "jsbradge_runtime", "bin", "web", "release", "jsbradge_runtime.wasm");
const exportedWebRuntimePath = path.join(webBuildDir, "jsbradge_runtime.wasm");

main();

function main() {
  const webExportMetadata = readWebExportMetadata();
  const runtimeLogEndpoint = resolveRuntimeLogEndpoint();
  const runtimeLogSession = resolveRuntimeLogSession();
  if (Boolean(runtimeLogEndpoint) !== Boolean(runtimeLogSession)) {
    throw new Error("抖音 JSVM runtime evidence endpoint 与 session 必须同时配置或同时为空。");
  }
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: sourceWebRuntimePath,
    artifactLabel: "douyin-web-release-wasm",
    requireProvenance: true,
  });
  assertArtifactsIdentical({
    root,
    sourcePath: sourceWebRuntimePath,
    artifactPath: exportedWebRuntimePath,
    artifactLabel: "douyin-web-export-side-module",
  });
  assertFile(path.join(webBuildDir, "index.js"));
  assertFile(path.join(webBuildDir, "index.wasm"));
  assertFile(path.join(webBuildDir, "index.pck"));
  assertDirectory(douyinSdkDir);
  assertDirectory(sharedSdkDir);
  assertFile(path.join(douyinHostDir, "douyin-godot-adapter.js"));
  assertFile(minigameCompatSource);

  ensureGodotIgnoresGeneratedBuilds();
  fs.rmSync(outputDir, { recursive: true, force: true });
  copyDir(douyinSdkDir, path.join(outputDir, "godot-sdk"));
  copyDir(sharedSdkDir, path.join(outputDir, "mini-game-host", "shared-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  fs.copyFileSync(
    path.join(douyinHostDir, "douyin-godot-adapter.js"),
    path.join(outputDir, "adapter", "douyin-godot-adapter.js"),
  );
  fs.copyFileSync(minigameCompatSource, path.join(outputDir, "adapter", "jsbradge-minigame-compat.js"));
  writeText(
    path.join(outputDir, "game.js"),
    createDouyinGameJsSource(collectGodotFileSizes(), webExportMetadata, runtimeLogEndpoint, runtimeLogSession),
  );
  writeJson(path.join(outputDir, "game.json"), { deviceOrientation: miniGameProjectConfig.orientation });
  writeJson(path.join(outputDir, "project.config.json"), {
    appid: douyinAppId,
    projectname: miniGameProjectConfig.projectName,
    setting: { es6: true },
  });
  copyDir(webBuildDir, path.join(outputDir, "godot"), filePath => path.basename(filePath).toLowerCase() !== "index.html");
  fs.renameSync(path.join(outputDir, "godot", "index.pck"), path.join(outputDir, "godot", douyinGodotPackFileName));
  patchGeneratedGodotRuntime();
  const jsbradgeResourceDir = path.join(outputDir, "jsbradge_minigame_js_resources");
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: resourceSourceDir,
    outputDir: jsbradgeResourceDir,
    commercial: true,
  });
  const scriptSlotResources = installGodotScriptSlotResources({
    projectPath: godotProjectRoot,
    outputDir: jsbradgeResourceDir,
    scenePaths: miniGameProjectConfig.scriptSlotScenes,
    commercial: true,
    commercialRequiredScripts: miniGameProjectConfig.commercialRequiredScripts,
  });
  const packageFiles = collectRelativeFiles(outputDir);
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(
    path.join(outputDir, "jsbradge.package.json"),
    createManifest(
      minigameResources,
      scriptSlotResources,
      webExportMetadata,
      packageFiles,
      runtimeLogEndpoint,
      runtimeLogSession,
    ),
  );
  console.log(`抖音小游戏包已生成：${outputDir}`);
}

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(buildRoot, { recursive: true });
  fs.writeFileSync(path.join(buildRoot, ".gdignore"), "\n", "utf8");
}

function createDouyinGameJsSource(fileSizes, webExportMetadata, runtimeLogEndpoint, runtimeLogSession) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n      ");
  const profileName = JSON.stringify(webExportMetadata.profile);
  const mainScene = JSON.stringify(webExportMetadata.mainScene);
  const sourceCommit = JSON.stringify(resolveCurrentGitCommit());
  const project = JSON.stringify({
    id: miniGameProjectConfig.projectId,
    configSha256: miniGameProjectConfig.projectConfigSha256,
    mainScene: webExportMetadata.mainScene,
  });
  const commercialProbe = JSON.stringify(miniGameProjectConfig.commercialProbe);
  const runtimeLogEndpointJson = JSON.stringify(runtimeLogEndpoint);
  const runtimeLogSessionJson = JSON.stringify(runtimeLogSession);
  const runtimeEvidenceChannelSource = createRuntimeEvidenceChannelSource();
  return `(function bootJsBradgeDouyinGodotMiniGame() {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : this;
  const platformGlobal =
    typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
      ? GameGlobal
      : null;
  const gameGlobal =
    platformGlobal ||
    (root.GameGlobal && typeof root.GameGlobal === "object" ? root.GameGlobal : {});
  root.__jsbradgeRuntimeLogEndpoint = ${runtimeLogEndpointJson};
  root.__jsbradgeRuntimeLogSession = ${runtimeLogSessionJson};
  root.__jsbradgeDebugRuntimeLogs = root.__jsbradgeDebugRuntimeLogs === true;
  const runtimeLogs = Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs : [];
  root.__jsbradgeRuntimeLogs = runtimeLogs;
  root.__jsbradgeRecordRuntimeLog = recordRuntimeLog;
  root.__jsbradgeEmitRuntimeLog = recordRuntimeLog;
  root.GameGlobal = gameGlobal;
  exposeRuntimeDiagnostics(runtimeLogs);
  root.__jsbradgeMiniGameProfile = {
    name: ${profileName},
    platform: "douyin",
    godotMainScene: ${mainScene},
    sourceCommit: ${sourceCommit},
    project: ${project},
    commercialProbe: ${commercialProbe}
  };
${runtimeEvidenceChannelSource}
  installGodotEventReceiverRoots();
  function receiveGodotEvent(event) {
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
    return normalized;
  }
  root.__jsbradgeTypedAbiV2Contract = { status: "pending" };

  try {
    recordRuntimeLog("info", "douyin-godot-boot-started", {
      mainScene: root.__jsbradgeMiniGameProfile.godotMainScene
    });

    require("./adapter/jsbradge-minigame-compat.js");
    recordRuntimeLog("info", "jsbradge-minigame-compat-required", {});

    require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", {});

    require("./adapter/douyin-godot-adapter.js");
    exposeRuntimeDiagnostics(runtimeLogs);
    recordRuntimeLog("info", "adapter-required", root.__jsbradgeDouyinAdapterSnapshot || {});

    require("./godot/index.js");
    recordRuntimeLog("info", "godot-runtime-required", { engineType: typeof root.Engine });

    const Engine = root.Engine;
    if (typeof Engine !== "function") {
      throw new Error("godot/index.js 未暴露 Godot Engine 构造函数。");
    }

    const canvasFactory =
      typeof root.__jsbradgeCreateCanvas === "function"
        ? root.__jsbradgeCreateCanvas
        : gameGlobal && typeof gameGlobal.__jsbradgeCreateCanvas === "function"
          ? gameGlobal.__jsbradgeCreateCanvas
          : typeof tt !== "undefined" && tt && typeof tt.createCanvas === "function"
            ? createDouyinPlatformCanvas
          : null;
    const canvas = canvasFactory ? canvasFactory("godot-canvas") : null;
    root.__jsbradgeGodotCanvas = canvas;
    if (gameGlobal && typeof gameGlobal === "object") {
      gameGlobal.__jsbradgeGodotCanvas = canvas;
    }
    if (!canvas) {
      recordRuntimeLog("warn", "godot-canvas-unavailable", {
        rootCanvasFactory: typeof root.__jsbradgeCreateCanvas,
        gameGlobalCanvasFactory: gameGlobal ? typeof gameGlobal.__jsbradgeCreateCanvas : "missing",
        ttType: typeof tt,
        ttCreateCanvas: typeof tt !== "undefined" && tt ? typeof tt.createCanvas : "missing"
      });
    }
    const engine = new Engine({
      canvas,
      executable: "godot/index",
      mainPack: "godot/index.pck",
      gdextensionLibs: ["godot/jsbradge_runtime.wasm"],
      args: [],
      canvasResizePolicy: 2,
      focusCanvas: true,
      serviceWorker: "",
      persistentPaths: [],
      fileSizes: ${fileSizesJson},
      onPrint: function onPrint(message) {
        recordRuntimeLog("info", "godot-print", { message: String(message || "") });
        if (root.__jsbradgeDebugRuntimeLogs) {
          console.log("[Godot]", message);
        }
      },
      onPrintError: function onPrintError(message) {
        recordRuntimeLog("error", "godot-print-error", { message: String(message || "") });
        console.error("[Godot 日志]", message);
      }
    });

    root.__jsbradgeGodotEngine = engine;
    recordRuntimeLog("info", "engine-created", { hasCanvas: Boolean(canvas) });
    let startupDiagnosticsRecorded = false;
    function recordStartupDiagnosticsOnce(reason) {
      if (startupDiagnosticsRecorded) {
        return;
      }
      startupDiagnosticsRecorded = true;
      recordRuntimeLog("info", "godot-started", { reason: reason || "engine-start" });
      recordRuntimeLog("info", "jsbradge-startup-summary", {
        event: "jsbradge-startup-summary",
        schemaVersion: 1,
        status: "ok",
        platform: { id: "douyin", kind: "minigame" },
        runtimeBackend: { id: "douyin-minigame", kind: "minigame-host", engine: "douyin-jsvm" },
        godot: {
          project: ${JSON.stringify(miniGameProjectConfig.projectName)},
          mainScene: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.godotMainScene || ""
        },
        typescript: { scriptSlots: true, businessOwner: "typescript" },
        render: { strategy: "godot-webgl-direct", canvas: describeCanvas(canvas) },
        package: {
          profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name || "default",
          resources: "expanded"
        },
        diagnostics: { errorCount: countRuntimeLogsByLevel("error"), warningCount: countRuntimeLogsByLevel("warn") }
      });
    }
    root.__jsbradgeGodotStartPromise = engine.startGame().then(function onStarted() {
      recordStartupDiagnosticsOnce("engine-start-promise");
      recordRuntimeLog("info", "typed-abi-v2-contract-started", { reason: "engine-start-promise" });
      root.__jsbradgeGodotTypedAbiV2ContractPromise = validateTypedAbiV2Contract();
      return root.__jsbradgeGodotTypedAbiV2ContractPromise;
    }).catch(function onStartError(error) {
      recordRuntimeLog("error", "godot-start-failed", error);
      console.error("[JsBradge] Godot 启动失败", error);
      throw error;
    });
  } catch (error) {
    recordRuntimeLog("error", "game-boot-error", error);
    throw error;
  }

  function createDouyinPlatformCanvas(id) {
    const canvas = tt.createCanvas();
    if (!canvas) {
      return null;
    }
    canvas.id = id || canvas.id || "godot-canvas";
    canvas.style = canvas.style || {};
    return canvas;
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

  function installGodotEventReceiverRoots() {
    root.__jsbradgeReceiveGodotEvent = receiveGodotEvent;
    const douyinWindow =
      typeof window !== "undefined" && window && typeof window === "object"
        ? window
        : root.window && typeof root.window === "object"
          ? root.window
          : null;
    if (douyinWindow && douyinWindow !== root) {
      douyinWindow["__jsbradgeReceiveGodotEvent"] = receiveGodotEvent;
    }
    if (gameGlobal && gameGlobal !== root && gameGlobal !== douyinWindow) {
      gameGlobal["__jsbradgeReceiveGodotEvent"] = receiveGodotEvent;
    }
  }

  function validateTypedAbiV2Contract() {
    const validationStartedAt = Date.now();
    root.__jsbradgeTypedAbiV2Contract = {
      status: "running",
      profile: String(root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name || "default"),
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
          !continuationProbeArray.handle ||
          typeof bridge.containerBatchWrite !== "function"
        ) {
          throw new Error("JSB_TYPED_ABI_CONTINUATION_PROBE：原生 Array 包装器不可用。");
        }
        const continuationProbeResults = bridge.containerBatchWrite([
          {
            handle: continuationProbeArray.handle,
            packedWireKind: continuationProbeArray.wireKind,
            operation: 7,
            value: "continuation-side-effect"
          },
          {
            handle: continuationProbeArray.handle,
            packedWireKind: continuationProbeArray.wireKind,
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
      root.__jsbradgeTypedAbiV2Contract = {
        status: "passed",
        profile: String(root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name || "default"),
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
      recordRuntimeLog("info", "typed-abi-v2-contract-passed", root.__jsbradgeTypedAbiV2Contract);
      return root.__jsbradgeTypedAbiV2Contract;
    }).catch(function onTypedAbiV2ContractError(error) {
      root.__jsbradgeTypedAbiV2Contract = {
        status: "failed",
        profile: String(root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name || "default"),
        startedAt: validationStartedAt,
        completedAt: Date.now(),
        error: normalizeLogDetail(error)
      };
      recordRuntimeLog("error", "typed-abi-v2-contract-failed", root.__jsbradgeTypedAbiV2Contract);
      throw error;
    });
  }

  function waitForGodotTypedAbiDispatcher() {
    const timeoutMs = Number(root.__jsbradgeTypedAbiV2ContractTimeoutMs || 15000);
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

  function resolveGodotTypedAbiBridge() {
    const mainModule = gameGlobal.__jsbradgeGodotModule;
    const dynamicExports = mainModule && mainModule.__jsbradgeDynamicLibraryExports;
    const sideExports = dynamicExports && (
      dynamicExports["godot/jsbradge_runtime.wasm"] || dynamicExports["jsbradge_runtime.wasm"]
    );
    if (!mainModule || !sideExports ||
        typeof sideExports.jsbradge_typed_abi_version !== "function" ||
        typeof sideExports.jsbradge_typed_abi_capabilities !== "function" ||
        typeof sideExports.jsbradge_typed_abi_runtime_id !== "function") {
      return null;
    }
    const runtimeId = Number(sideExports.jsbradge_typed_abi_runtime_id()) >>> 0;
    if (runtimeId === 0) {
      return null;
    }
    if (root.__jsbradgeTypedAbiV2Bridge && root.__jsbradgeTypedAbiV2Bridge.runtimeId === runtimeId) {
      return root.__jsbradgeTypedAbiV2Bridge;
    }
    const module = Object.assign(Object.create(null), sideExports);
    module.runtimeId = runtimeId;
    module.wasmMemory = mainModule.wasmMemory || mainModule.HEAPU8 && mainModule.HEAPU8.buffer;
    module.HEAPU8 = mainModule.HEAPU8;
    module._malloc = sideExports.jsbradge_typed_abi_alloc;
    module._free = sideExports.jsbradge_typed_abi_free;
    root.__jsbradgeGodotWasmModule = module;
    root.__jsbradgeGodotTypedDispatcher = module;
    const sdk = require("./mini-game-host/shared-sdk/godot-typed-abi.js");
    root.__jsbradgeTypedAbiV2Bridge = sdk.createTypedAbiBridge({ module: module });
    return root.__jsbradgeTypedAbiV2Bridge;
  }

  function describeGodotTypedAbiBridgeState() {
    const mainModule = gameGlobal.__jsbradgeGodotModule;
    const dynamicExports = mainModule && mainModule.__jsbradgeDynamicLibraryExports;
    const dynamicLibraryExportKeys = dynamicExports && typeof dynamicExports === "object"
      ? Object.keys(dynamicExports)
      : [];
    const sideExports = dynamicExports && (
      dynamicExports["godot/jsbradge_runtime.wasm"] || dynamicExports["jsbradge_runtime.wasm"]
    );
    const sideModuleExportKeys = sideExports && typeof sideExports === "object"
      ? Object.keys(sideExports).filter(function keepJsBradgeExport(name) {
          return String(name).indexOf("jsbradge_") === 0;
        }).sort()
      : [];
    let runtimeId = null;
    let runtimeIdError = "";
    if (sideExports && typeof sideExports.jsbradge_typed_abi_runtime_id === "function") {
      try {
        runtimeId = Number(sideExports.jsbradge_typed_abi_runtime_id()) >>> 0;
      } catch (error) {
        runtimeIdError = error && error.message ? String(error.message) : String(error || "");
      }
    }
    return {
      moduleAvailable: Boolean(mainModule),
      dynamicLibraryExportKeys,
      sideModuleAvailable: Boolean(sideExports),
      sideModuleExportKeys,
      abiVersionExportType: typeof (sideExports && sideExports.jsbradge_typed_abi_version),
      capabilitiesExportType: typeof (sideExports && sideExports.jsbradge_typed_abi_capabilities),
      runtimeIdExportType: typeof (sideExports && sideExports.jsbradge_typed_abi_runtime_id),
      runtimeId,
      runtimeIdError
    };
  }

  function recordRuntimeLog(level, source, detail) {
    exposeRuntimeDiagnostics(runtimeLogs);
    const entry = {
      level: String(level || "info"),
      source: String(source || "unknown"),
      detail: normalizeLogDetail(detail),
      session: String(root.__jsbradgeRuntimeLogSession || ""),
      timestamp: Date.now()
    };
    runtimeLogs.push(entry);
    if (runtimeLogs.length > 200) {
      runtimeLogs.shift();
    }
    const text = "[JsBradge][" + entry.level + "][" + entry.source + "] " + JSON.stringify(entry.detail);
    if (entry.level === "error") {
      console.error(text);
    } else if (entry.level === "warn") {
      console.warn(text);
    } else if (shouldPrintRuntimeLog(entry)) {
      console.log(text);
    }
    persistRuntimeLogSnapshot();
    if (isCommercialEvidenceRuntimeLog(entry)) {
      forwardCommercialRuntimeLog(entry);
    }
    return entry;
  }

  function forwardCommercialRuntimeLog(entry) {
    const endpoint = String(root.__jsbradgeRuntimeLogEndpoint || "");
    if (!endpoint || !root.tt || typeof root.tt.request !== "function") {
      return;
    }
    try {
      root.tt.request({
        url: endpoint,
        method: "POST",
        header: { "content-type": "application/json" },
        data: entry,
        fail: function ignoreRuntimeLogRequestFailure() {},
        complete: function completeRuntimeLogRequest() {}
      });
    } catch (error) {
      // JSVM runtime diagnostics are best-effort and must not break startup.
    }
  }

  function persistRuntimeLogSnapshot() {
    const session = String(root.__jsbradgeRuntimeLogSession || "");
    const userDataPath = root.tt && root.tt.env && root.tt.env.USER_DATA_PATH;
    if (!session || !userDataPath || !root.tt || typeof root.tt.getFileSystemManager !== "function") {
      return;
    }
    try {
      const fsManager = root.tt.getFileSystemManager();
      const safeSession = session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
      const filePath = String(userDataPath).replace(/\\/+$/, "") + "/jsbradge-runtime-log-" + safeSession + ".json";
      const logs = Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs.slice(-200) : [];
      const evidence = Array.isArray(root.__jsbradgeRuntimeEvidence) ? root.__jsbradgeRuntimeEvidence.slice(-8) : [];
      fsManager.writeFileSync(filePath, JSON.stringify({ session: session, logs: logs, evidence: evidence }), "utf8");
    } catch (error) {
      // HTTP channel remains authoritative when persistent DevTools storage is unavailable.
    }
  }

  function exposeRuntimeDiagnostics(logs) {
    const targets = [root];
    if (root.GameGlobal && typeof root.GameGlobal === "object") {
      targets.push(root.GameGlobal);
    }
    if (root.tt && typeof root.tt === "object") {
      targets.push(root.tt);
    }
    for (const target of targets) {
      try {
        target.__jsbradgeRuntimeLogs = logs;
        target.__jsbradgeGetRuntimeLogs = function getRuntimeLogs(source) {
          if (!source) {
            return logs.slice();
          }
          return logs.filter(function filterRuntimeLog(entry) {
            return entry && entry.source === String(source);
          });
        };
        target.__jsbradgeLatestRuntimeLog = function latestRuntimeLog(source) {
          const filtered = target.__jsbradgeGetRuntimeLogs(source);
          return filtered.length > 0 ? filtered[filtered.length - 1] : null;
        };
      } catch (error) {
        // Some platform host objects are not extensible.
      }
    }
  }

  function shouldPrintRuntimeLog(entry) {
    if (root.__jsbradgeDebugRuntimeLogs) {
      return true;
    }
    return isCommercialEvidenceRuntimeLog(entry);
  }

  function isCommercialEvidenceRuntimeLog(entry) {
    return Boolean(entry && (
      entry.source === "jsbradge-startup-summary" ||
      entry.source === "godot-started" ||
      entry.source === "typed-abi-v2-contract-started" ||
      entry.source === "typed-abi-v2-contract-passed" ||
      entry.source === "typed-abi-v2-contract-failed"
    ));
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

  function readSystemInfo() {
    try {
      if (root.tt && typeof root.tt.getSystemInfoSync === "function") {
        const info = root.tt.getSystemInfoSync() || {};
        return {
          platform: String(info.platform || ""),
          screenWidth: Number(info.screenWidth || 0),
          screenHeight: Number(info.screenHeight || 0),
          windowWidth: Number(info.windowWidth || 0),
          windowHeight: Number(info.windowHeight || 0),
          pixelRatio: Number(info.pixelRatio || 0)
        };
      }
    } catch (error) {
      return { error: error && error.message ? String(error.message) : String(error || "") };
    }
    return {};
  }

  function normalizeLogDetail(detail) {
    if (!detail) {
      return {};
    }
    if (detail instanceof Error) {
      return {
        name: detail.name || "",
        message: detail.message || "",
        stack: detail.stack || ""
      };
    }
    if (typeof detail === "object") {
      try {
        return JSON.parse(JSON.stringify(detail));
      } catch (error) {
        return { value: String(detail) };
      }
    }
    return { value: String(detail) };
  }
})();\n`;
}

function collectGodotFileSizes() {
  return {
    "godot/index.wasm": fs.statSync(path.join(webBuildDir, "index.wasm")).size,
    "godot/index.side.wasm": fs.statSync(path.join(webBuildDir, "index.side.wasm")).size,
    "godot/index.pck": fs.statSync(path.join(webBuildDir, "index.pck")).size,
  };
}

function patchGeneratedGodotRuntime() {
  const runtimeJsPath = path.join(outputDir, "godot", "index.js");
  writeText(runtimeJsPath, patchGodotRuntimeJs(fs.readFileSync(runtimeJsPath, "utf8")));
}

function createManifest(
  minigameResources,
  scriptSlotResources,
  webExportMetadata,
  packageFiles,
  runtimeLogEndpoint,
  runtimeLogSession,
) {
  const sdkModule = readSdkMetadata();
  const assets = createAssetManifest(packageFiles);
  const profile = {
    name: webExportMetadata.profile,
    projectId: miniGameProjectConfig.projectId,
    projectConfigSha256: miniGameProjectConfig.projectConfigSha256,
    projectName: miniGameProjectConfig.projectName,
    godotMainScene: webExportMetadata.mainScene,
    resourceSourceDir: miniGameProjectConfig.resourceSourceLabel,
    resourceMode: minigameResources.mode,
    resources: minigameResources.resources.slice().sort(),
    scriptBusinessOwner: resolveScriptBusinessOwner(scriptSlotResources.manifest.packageResources),
    scriptSlotResources: {
      embeddedJsEngineIncluded: scriptSlotResources.manifest.embeddedJsEngineIncluded,
      scripts: scriptSlotResources.manifest.scripts,
      resources: scriptSlotResources.resources,
      packageResources: scriptSlotResources.manifest.packageResources,
    },
  };
  const runtimeBackend = createMiniGameRuntimeBackendManifest({
    platform: "douyin",
    bundleName: profile.resourceSourceDir || miniGameProjectConfig.projectName,
  });
  const tsBundle = createTsBundleManifest(outputDir);
  const dispatcherArtifact = createDispatcherArtifactManifest(assets);
  const dispatcherSourceAudit = createDispatcherSourceAuditManifest({
    generatedBy: "tools/package-douyin-minigame/package-douyin-minigame.cjs",
    assets,
    dispatcherArtifact,
    mainPackTarget: `godot/${douyinGodotPackFileName}`,
    tsBundle,
  });
  const godot = {
    executable: "godot/index",
    mainPack: "godot/index.pck",
    packagedMainPack: `godot/${douyinGodotPackFileName}`,
    mainScene: webExportMetadata.mainScene,
    renderStrategy: {
      mode: "godot-webgl-direct",
    },
    dispatcher: {
      backend: "web-wasm-typed-abi",
      contract: "jsbradge-typed-abi-v2",
      owner: "godot-web-wasm",
      artifact: dispatcherArtifact,
      sourceAudit: dispatcherSourceAudit,
    },
  };
  const commercialManifest = createCommercialManifest({
    platform: "douyin",
    project: {
      id: miniGameProjectConfig.projectId,
      configSha256: miniGameProjectConfig.projectConfigSha256,
      mainScene: godot.mainScene,
    },
    commercialProbe: miniGameProjectConfig.commercialProbe,
    webExportMetadataSha256: dispatcherSourceAudit.webExportMetadataSha256,
    tsBundleSha256: tsBundle.digest,
    runtimeBackend,
    scriptBusinessOwner: profile.scriptBusinessOwner,
    scriptSlotsIncluded: hasValidatedScriptSlots(profile),
    tsBundle,
    godot,
    renderStrategy: godot.renderStrategy,
  });
  validateCommercialManifest(commercialManifest);
  return {
    platform: "douyin",
    project: commercialManifest.project,
    commercialProbe: commercialManifest.commercialProbe,
    webExportMetadataSha256: commercialManifest.webExportMetadataSha256,
    tsBundleSha256: commercialManifest.tsBundleSha256,
    generatedAt: new Date().toISOString(),
    entry: "game.js",
    runtimeBackend,
    runtimeEvidence: {
      channel: RUNTIME_EVIDENCE_CHANNEL,
      schemaVersion: RUNTIME_EVIDENCE_SCHEMA_VERSION,
      session: runtimeLogSession || null,
      endpointConfigured: Boolean(runtimeLogEndpoint),
    },
    scriptBusinessOwner: profile.scriptBusinessOwner,
    tsBundle,
    commercialManifest,
    douyin: { apiNamespace: "tt" },
    godotSdk: {
      version: sdkModule.VERSION,
      modules: Array.from(sdkModule.MODULES),
      stageDouyinA: createPackageSdkFacts(sdkModule.STAGE_DOUYIN_A),
      stageDouyinB: createPackageSdkFacts(sdkModule.STAGE_DOUYIN_B),
      stageDouyinC: createPackageSdkFacts(sdkModule.STAGE_DOUYIN_C),
      stageDouyinD: createPackageSdkFacts(sdkModule.STAGE_DOUYIN_D),
      stageDouyinE: createPackageSdkFacts(sdkModule.STAGE_DOUYIN_E),
    },
    godot,
    profile,
    assetSummary: {
      total: assets.length,
      webWasmTypedAbiDispatcherIncluded: assets.some(asset => asset.target === "godot/jsbradge_runtime.wasm"),
    },
    assets,
    commercialBoundary: {
      noGameBusinessLogic: true,
      noCanvasBusinessRedraw: true,
      noFallbackAsCommercialResult: true,
    },
  };
}

function createDispatcherArtifactManifest(assets) {
  const target = "godot/jsbradge_runtime.wasm";
  const asset = requireManifestAsset(assets, target);
  return {
    target,
    sha256: asset.sha256,
    size: asset.size,
    compressedTarget: null,
    compressedSha256: null,
    compressedSize: null,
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
    webExportMetadataSource: `${webBuildLabel}/jsbradge.web-export.json`,
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: sha256File(path.join(outputDir, "godot", "jsbradge.web-export.json")),
    mainPackTarget: mainPackAsset.target,
    mainPackSha256: mainPackAsset.sha256,
    mainPackBytes: mainPackAsset.size,
    mainPackPackaging: mainPackAsset.packaging,
    tsBundleDigest: options.tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "jsbradge-typed-abi-v2",
  };
}

function requireManifestAsset(assets, target) {
  const asset = assets.find(item => item.target === target);
  if (!asset) {
    throw new Error(`抖音商业小游戏包缺少必需 Godot 资源：${target}`);
  }
  if (!/^[a-f0-9]{64}$/.test(asset.sha256 || "") || !Number.isFinite(asset.size) || asset.size <= 0) {
    throw new Error(`抖音商业小游戏包 Godot 资源证据无效：${target}`);
  }
  return asset;
}

function resolveCurrentGitCommit() {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function createAssetManifest(packageFiles) {
  const auditedTargets = new Set([
    "godot/index.js",
    "godot/index.wasm",
    "godot/index.side.wasm",
    `godot/${douyinGodotPackFileName}`,
    "godot/jsbradge_runtime.wasm",
    "godot/jsbradge.web-export.json",
  ]);
  return packageFiles
    .filter(relativePath => auditedTargets.has(relativePath))
    .map(relativePath => {
      const filePath = path.join(outputDir, relativePath);
      return {
        source: relativePath.replace(/^godot\//, ""),
        target: relativePath,
        size: fs.statSync(filePath).size,
        packaging: "local",
        sha256: sha256File(filePath),
        contentType: contentTypeForAsset(relativePath),
        cacheKey: `${path.basename(relativePath)}:${sha256File(filePath).slice(0, 16)}`,
      };
    })
    .sort((a, b) => a.target.localeCompare(b.target));
}

function contentTypeForAsset(relativePath) {
  if (/\.wasm$/i.test(relativePath)) return "application/wasm";
  if (/\.js$/i.test(relativePath)) return "application/javascript";
  return "application/octet-stream";
}

function createTsBundleManifest(packageRoot) {
  return createTsBundleDescriptor({
    packageRoot,
    source: miniGameProjectConfig.resourceSourceLabel,
    manifest: "jsbradge_minigame_js_resources/jsbradge.minigame-resources.json",
  });
}

function resolveRuntimeLogEndpoint() {
  return String(process.env.DOUYIN_MINIGAME_RUNTIME_LOG_ENDPOINT || "").trim();
}

function resolveRuntimeLogSession() {
  return String(process.env.DOUYIN_MINIGAME_RUNTIME_LOG_SESSION || "").trim();
}

function readWebExportMetadata() {
  assertFile(webExportMetadataPath);
  const metadata = JSON.parse(fs.readFileSync(webExportMetadataPath, "utf8"));
  if (!metadata || typeof metadata !== "object") {
    throw new Error(`Godot Web 导出元数据无效：${webExportMetadataPath}`);
  }
  const profile = String(metadata.profile || "").trim();
  const mainScene = String(metadata.mainScene || "").trim();
  const projectId = String(metadata.projectId || "").trim();
  const projectConfigSha256 = String(metadata.projectConfigSha256 || "").trim();
  if (projectId !== miniGameProjectConfig.projectId) {
    throw new Error(
      `Godot Web 导出项目 ID 不匹配：导出为 ${projectId || "未提供"}，配置为 ${miniGameProjectConfig.projectId}。` +
        "请使用当前 jsbradge.minigame.json 重新导出，禁止混用其他项目的 Web 产物。",
    );
  }
  if (projectConfigSha256 !== miniGameProjectConfig.projectConfigSha256) {
    throw new Error(
      `Godot Web 导出项目配置 SHA-256 不匹配：导出为 ${projectConfigSha256 || "未提供"}，当前为 ${miniGameProjectConfig.projectConfigSha256}。` +
        "请重新导出 Godot Web 包。",
    );
  }
  if (profile !== miniGameProjectConfig.profileName) {
    throw new Error(`Godot Web 导出 profile 不匹配：导出为 ${profile || "未提供"}，配置为 ${miniGameProjectConfig.profileName}。`);
  }
  if (mainScene !== miniGameProjectConfig.mainScene) {
    throw new Error(`Godot Web 导出主场景不匹配：导出为 ${mainScene || "未提供"}，配置为 ${miniGameProjectConfig.mainScene}。`);
  }
  return { ...metadata, projectId, projectConfigSha256, profile, mainScene };
}

function hasValidatedScriptSlots(profile) {
  const slots = profile && profile.scriptSlotResources;
  return Boolean(
    profile && profile.scriptBusinessOwner === "typescript" &&
      slots && slots.embeddedJsEngineIncluded === false &&
      Array.isArray(slots.scripts) && slots.scripts.length > 0 &&
      Array.isArray(slots.packageResources) && slots.packageResources.some(resource => resource.businessOwner === "typescript"),
  );
}

function resolveScriptBusinessOwner(packageResources) {
  return Array.isArray(packageResources) && packageResources.some(resource => resource.businessOwner === "typescript")
    ? "typescript"
    : "";
}

function readSdkMetadata() {
  const sdkPath = path.join(douyinSdkDir, "sdk.js");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require() {
      return {};
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(sdkPath, "utf8"), sandbox, { filename: sdkPath });
  const sdk = sandbox.module.exports;
  return {
    VERSION: sdk.VERSION,
    MODULES: Array.from(sdk.MODULES),
    STAGE_DOUYIN_A: sdk.STAGE_DOUYIN_A,
    STAGE_DOUYIN_B: sdk.STAGE_DOUYIN_B,
    STAGE_DOUYIN_C: sdk.STAGE_DOUYIN_C,
    STAGE_DOUYIN_D: sdk.STAGE_DOUYIN_D,
    STAGE_DOUYIN_E: sdk.STAGE_DOUYIN_E,
  };
}

function createPackageSdkFacts(value) {
  if (Array.isArray(value)) {
    return value.map(createPackageSdkFacts);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !isPackageClosureClaimKey(key))
      .map(([key, child]) => [key, createPackageSdkFacts(child)]),
  );
}

function isPackageClosureClaimKey(key) {
  const normalized = String(key).replace(/[^a-z0-9]/gi, "").toLowerCase();
  return /commercial.*(?:closed|closure|acceptance|baseline)|(?:closed|closure|acceptance|baseline).*commercial/.test(normalized)
    || /matrix.*closed|finalblockers/.test(normalized);
}

function copyDir(source, target, filter) {
  assertDirectory(source);
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to, filter);
    } else if (entry.isFile()) {
      if (filter && !filter(from)) {
        continue;
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

function collectRelativeFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectRelativeFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(path.relative(outputDir, fullPath).replace(/\\/g, "/"));
    }
  }
  return files.sort();
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value, "utf8");
}

function assertFile(filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 0) {
    throw new Error(`缺少文件：${filePath}`);
  }
}

function assertDirectory(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`缺少目录：${dirPath}`);
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256String(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function normalizePath(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
