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

const root = path.resolve(__dirname, "..", "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const buildRoot = path.join(demoRoot, "build");
const webBuildDir = path.join(demoRoot, "build", "web");
const webExportMetadataPath = path.join(webBuildDir, "jsbradge.web-export.json");
const outputDir = path.join(demoRoot, "build", "douyingame");
const douyinHostDir = path.join(root, "douyin-host");
const douyinSdkDir = path.join(douyinHostDir, "godot-sdk");
const puertsMinigameCompatSource = path.join(root, "wechat-host", "puerts-minigame-compat.js");
const sharedSdkDir = path.join(root, "mini-game-host", "shared-sdk");
const resourceSourceDir = path.join(root, "sample-game", "puerts-basketball");
const douyinAppId = "ttd955afe847317fb202";
const douyinGodotPackFileName = "index.bin";

main();

function main() {
  assertFile(path.join(webBuildDir, "index.js"));
  assertFile(path.join(webBuildDir, "index.wasm"));
  assertFile(path.join(webBuildDir, "index.pck"));
  assertDirectory(douyinSdkDir);
  assertDirectory(sharedSdkDir);
  assertFile(path.join(douyinHostDir, "douyin-godot-adapter.js"));
  assertFile(puertsMinigameCompatSource);

  ensureGodotIgnoresGeneratedBuilds();
  fs.rmSync(outputDir, { recursive: true, force: true });
  copyDir(douyinSdkDir, path.join(outputDir, "godot-sdk"));
  copyDir(sharedSdkDir, path.join(outputDir, "mini-game-host", "shared-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  fs.copyFileSync(
    path.join(douyinHostDir, "douyin-godot-adapter.js"),
    path.join(outputDir, "adapter", "douyin-godot-adapter.js"),
  );
  fs.copyFileSync(puertsMinigameCompatSource, path.join(outputDir, "adapter", "puerts-minigame-compat.js"));
  const webExportMetadata = readWebExportMetadata();
  writeText(
    path.join(outputDir, "game.js"),
    createDouyinGameJsSource(collectGodotFileSizes(), webExportMetadata),
  );
  writeJson(path.join(outputDir, "game.json"), { deviceOrientation: "landscape" });
  writeJson(path.join(outputDir, "project.config.json"), {
    appid: douyinAppId,
    projectname: "jsbradge-commercial-game",
    setting: { es6: true },
  });
  copyDir(webBuildDir, path.join(outputDir, "godot"), filePath => path.basename(filePath).toLowerCase() !== "index.html");
  fs.renameSync(path.join(outputDir, "godot", "index.pck"), path.join(outputDir, "godot", douyinGodotPackFileName));
  patchGeneratedGodotRuntime();
  const puertsResourceDir = path.join(outputDir, "puerts_minigame_js_resources");
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: resourceSourceDir,
    outputDir: puertsResourceDir,
    commercial: true,
  });
  sanitizeCommercialMiniGameResources(puertsResourceDir);
  const scriptSlotResources = installGodotScriptSlotResources({
    projectPath: demoRoot,
    outputDir: puertsResourceDir,
    commercial: true,
    commercialRequiredScripts: ["scripts/ts/CommercialAuthoringDemo.ts"],
  });
  const packageFiles = collectRelativeFiles(outputDir);
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(path.join(outputDir, "jsbradge.package.json"), createManifest(minigameResources, scriptSlotResources, webExportMetadata, packageFiles));
  console.log(`抖音小游戏包已生成：${outputDir}`);
}

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(buildRoot, { recursive: true });
  fs.writeFileSync(path.join(buildRoot, ".gdignore"), "\n", "utf8");
}

function createDouyinGameJsSource(fileSizes, webExportMetadata) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n      ");
  const profileName = JSON.stringify(webExportMetadata.profile);
  const mainScene = JSON.stringify(webExportMetadata.mainScene);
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
    godotMainScene: ${mainScene}
  };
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

  try {
    recordRuntimeLog("info", "douyin-godot-boot-started", {
      mainScene: root.__jsbradgeMiniGameProfile.godotMainScene
    });

    require("./adapter/puerts-minigame-compat.js");
    recordRuntimeLog("info", "puerts-minigame-compat-required", {});

    require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", {});

    require("./adapter/douyin-godot-adapter.js");
    exposeRuntimeDiagnostics(runtimeLogs);
    recordRuntimeLog("info", "adapter-required", root.__jsbradgeDouyinAdapterSnapshot || {});
    installGodotJsBehaviourRuntime();

    require("./godot/index.js");
    recordRuntimeLog("info", "godot-runtime-required", { engineType: typeof root.Engine });

    const Engine = root.Engine;
    if (typeof Engine !== "function") {
      throw new Error("Godot Engine constructor was not exposed by godot/index.js.");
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
        console.error("[Godot]", message);
      }
    });

    root.__jsbradgeGodotEngine = engine;
    recordRuntimeLog("info", "engine-created", { hasCanvas: Boolean(canvas) });
    let startupDiagnosticsRecorded = false;
    let papiSmokeStarted = false;
    function shouldRunPapiSmoke() {
      return Boolean(
        root.__jsbradgeRuntimeLogEndpoint ||
        root.__jsbradgeRuntimeLogSession ||
        root.__jsbradgeForcePapiSmoke === true ||
        isDouyinDevtoolsRuntime()
      );
    }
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
          project: "godot-js-bridge-demo",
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
      recordRuntimeLog("info", "douyin-papi-smoke-started", { reason: reason || "engine-start" });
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
          recordRuntimeLog("warn", "godot-start-dispatcher-smoke-skipped", error);
        });
    }, 1000);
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

  function isDouyinDevtoolsRuntime() {
    try {
      if (typeof tt === "undefined" || !tt || typeof tt.getSystemInfoSync !== "function") {
        return false;
      }
      const systemInfo = tt.getSystemInfoSync();
      return Boolean(systemInfo && systemInfo.platform === "devtools");
    } catch (error) {
      return false;
    }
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
      recordRuntimeLog("warn", "godot-js-behaviour-host-install-failed", normalizeLogDetail(error));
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
        return callPapi(op, params || {});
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
          detail: normalizeLogDetail(detail)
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
          event: normalizeLogDetail(event),
          error: normalizeLogDetail(error)
        });
      });
  }

  function runPapiRuntimeSmoke() {
    return runBasketballPapiRuntimeSmoke();
  }

  function runBasketballPapiRuntimeSmoke() {
    const handles = {
      manager: "basketball_manager"
    };
    const smokeStartedAt = Date.now();
    root.__jsbradgePapiSmoke = {
      status: "running",
      profile: "basketball",
      startedAt: smokeStartedAt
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

      const smokeCompletedAt = Date.now();
      root.__jsbradgePapiSmoke = {
        status: "passed",
        profile: "basketball",
        startedAt: smokeStartedAt,
        completedAt: smokeCompletedAt,
        elapsedMs: smokeCompletedAt - smokeStartedAt,
        dispatcherBackend: "web-wasm-cpp",
        requiredSmoke: {
          op: "papi.node.get",
          target: "BasketballController",
          dispatcherBackend: "web-wasm-cpp",
          result: "ok"
        },
        operations: 3,
        managerHandle: handles.manager,
        initialState: initialState,
        renderProfile: renderProfile,
        tsFirst: true
      };
      recordRuntimeLog("info", "papi-basketball-smoke-passed", root.__jsbradgePapiSmoke);
      recordRuntimeLog("info", "papi-smoke-passed", root.__jsbradgePapiSmoke);
      return root.__jsbradgePapiSmoke;
    }).catch(function onBasketballPapiSmokeError(error) {
      root.__jsbradgePapiSmoke = {
        status: "failed",
        profile: "basketball",
        startedAt: smokeStartedAt,
        completedAt: Date.now(),
        error: normalizeLogDetail(error)
      };
      recordRuntimeLog("error", "papi-smoke-failed", root.__jsbradgePapiSmoke);
      throw error;
    });
  }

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

  function callPapi(op, params) {
    return dispatchPapiCommand("douyin_papi_", "PAPI op failed", op, params || {});
  }

  function callPapiSmoke(op, params) {
    return dispatchPapiCommand("douyin_papi_smoke_", "PAPI smoke op failed", op, params || {});
  }

  function dispatchPapiCommand(idPrefix, failurePrefix, op, params) {
    if (typeof root.__jsbradgeDispatchJson !== "function") {
      throw new Error("Godot PAPI dispatcher is not available.");
    }
    const command = {
      id: String(idPrefix || "douyin_papi_") + String(op || "unknown").replace(/[^a-zA-Z0-9_]+/g, "_") + "_" + Date.now(),
      type: "api_call",
      payload: {
        op,
        params
      }
    };
    const rawResult = root.__jsbradgeDispatchJson(JSON.stringify(command));
    const result = typeof rawResult === "string" ? JSON.parse(rawResult) : rawResult;
    if (!result || result.ok !== true) {
      throw new Error(String(failurePrefix || "PAPI op failed") + ": " + op + " " + JSON.stringify(result || null));
    }
    assertPapiDispatcherBackend(result, op);
    return result.value;
  }

  function assertPapiDispatcherBackend(result, op) {
    assertPapiSmokeDispatcherBackend(result, op);
  }

  function assertPapiSmokeDispatcherBackend(result, op) {
    if (!result || result.dispatcherBackend !== "web-wasm-cpp") {
      throw new Error("PAPI dispatcher backend mismatch: " + op + " " + JSON.stringify({
        dispatcherBackend: "web-wasm-cpp",
        actual: result && result.dispatcherBackend
      }));
    }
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
    exposeRuntimeDiagnostics(runtimeLogs);
    const entry = {
      level: String(level || "info"),
      source: String(source || "unknown"),
      detail: normalizeLogDetail(detail),
      time: Date.now()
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
    return entry;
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
      entry.source === "godot-render-diagnostic" ||
      entry.source === "douyin-papi-smoke-started" ||
      entry.source === "papi-smoke-skipped" ||
      entry.source === "papi-basketball-smoke-passed" ||
      entry.source === "papi-smoke-passed" ||
      entry.source === "papi-smoke-failed"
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

function createManifest(minigameResources, scriptSlotResources, webExportMetadata, packageFiles) {
  const sdkModule = readSdkMetadata();
  const assets = createAssetManifest(packageFiles);
  const profile = {
    name: webExportMetadata.profile,
    godotMainScene: webExportMetadata.mainScene,
    resourceSourceDir: normalizePath(resourceSourceDir),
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
    bundleName: profile.resourceSourceDir || "sample-game/puerts-basketball",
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
      backend: "web-wasm-cpp",
      contract: "jsbradge-papi-dispatch-v1",
      owner: "godot-web-wasm",
      gdscriptSemanticFallbackAllowed: false,
      artifact: dispatcherArtifact,
      sourceAudit: dispatcherSourceAudit,
    },
  };
  const commercialManifest = createCommercialManifest({
    platform: "douyin",
    runtimeBackend,
    scriptBusinessOwner: profile.scriptBusinessOwner,
    tsBundle,
    godot,
    renderStrategy: godot.renderStrategy,
  });
  validateCommercialManifest(commercialManifest);
  return {
    platform: "douyin",
    generatedAt: new Date().toISOString(),
    entry: "game.js",
    runtimeBackend,
    scriptBusinessOwner: profile.scriptBusinessOwner,
    tsBundle,
    commercialManifest,
    douyin: { apiNamespace: "tt" },
    godotSdk: {
      version: sdkModule.VERSION,
      modules: Array.from(sdkModule.MODULES),
      stageDouyinA: sdkModule.STAGE_DOUYIN_A,
      stageDouyinB: sdkModule.STAGE_DOUYIN_B,
      stageDouyinC: sdkModule.STAGE_DOUYIN_C,
      stageDouyinD: sdkModule.STAGE_DOUYIN_D,
      stageDouyinE: sdkModule.STAGE_DOUYIN_E,
    },
    godot,
    profile,
    assetSummary: {
      total: assets.length,
      webWasmCppDispatcherIncluded: assets.some(asset => asset.target === "godot/jsbradge_runtime.wasm"),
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
    webExportMetadataSource: "godot-js-bridge-demo/build/web/jsbradge.web-export.json",
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: sha256File(path.join(outputDir, "godot", "jsbradge.web-export.json")),
    mainPackTarget: mainPackAsset.target,
    mainPackSha256: mainPackAsset.sha256,
    mainPackBytes: mainPackAsset.size,
    mainPackPackaging: mainPackAsset.packaging,
    tsBundleDigest: options.tsBundle.digest,
    dispatcherBackend: "web-wasm-cpp",
    requiredSmoke: {
      op: "papi.node.get",
      target: "BasketballController",
      dispatcherBackend: "web-wasm-cpp",
      result: "ok",
    },
  };
}

function requireManifestAsset(assets, target) {
  const asset = assets.find(item => item.target === target);
  if (!asset) {
    throw new Error(`Douyin commercial package is missing required Godot asset: ${target}`);
  }
  if (!/^[a-f0-9]{64}$/.test(asset.sha256 || "") || !Number.isFinite(asset.size) || asset.size <= 0) {
    throw new Error(`Douyin commercial package Godot asset evidence is invalid: ${target}`);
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
  const source = "sample-game/puerts-basketball";
  const manifest = "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json";
  const manifestPath = path.join(packageRoot, manifest);
  const manifestDigest = sha256File(manifestPath);
  const modules = JSON.parse(fs.readFileSync(manifestPath, "utf8")).modules.map(modulePath => ({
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
    digest: sha256String(JSON.stringify(canonical)),
  };
}

function readWebExportMetadata() {
  assertFile(webExportMetadataPath);
  const metadata = JSON.parse(fs.readFileSync(webExportMetadataPath, "utf8"));
  if (!metadata || typeof metadata !== "object") {
    throw new Error(`Invalid Godot Web export metadata: ${webExportMetadataPath}`);
  }
  const profile = String(metadata.profile || "").trim();
  const mainScene = String(metadata.mainScene || "").trim();
  if (!profile) {
    throw new Error(`Missing profile in Godot Web export metadata: ${webExportMetadataPath}`);
  }
  if (!/^res:\/\/[A-Za-z0-9_./-]+\.tscn$/.test(mainScene)) {
    throw new Error(`Invalid mainScene in Godot Web export metadata: ${mainScene}`);
  }
  return { profile, mainScene };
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

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value, "utf8");
}

function assertFile(filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 0) {
    throw new Error(`Missing file: ${filePath}`);
  }
}

function assertDirectory(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Missing directory: ${dirPath}`);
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
