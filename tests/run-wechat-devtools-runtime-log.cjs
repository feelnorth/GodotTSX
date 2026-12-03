const assert = require("assert");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");
const Connection = require("miniprogram-automator/out/Connection").default;
const MiniProgram = require("miniprogram-automator/out/MiniProgram").default;

const { resolveWechatDevToolsCli } = require("../tools/wechat-devtools/resolve-wechat-devtools.cjs");
const { buildRendererRuntimeReport } = require("../tools/wechat-runtime-report/wechat-runtime-report.cjs");
const {
  collectRuntimeEvidenceEntries: collectNormalizedRuntimeEvidenceEntries,
} = require("../tools/runtime-evidence-channel/runtime-evidence-collector.cjs");
const {
  acquireWechatPackageLease,
  inspectWechatCollectionPackage,
  releaseWechatPackageLease,
} = require("../tools/package-wechat-minigame/wechat-package-lease.cjs");

const root = path.resolve(__dirname, "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const webBuildDir = path.join(demoRoot, "build", "web");
const packageDir = path.join(demoRoot, "build", "wechatgame");
const outputDir = path.join(root, ".generated-checks");
const outputPath = path.join(outputDir, "wechat-devtools-runtime-log.json");
const collectionEvidenceDir = path.join(outputDir, "minigame-runtime-evidence");
const collectionPackageManifestPath = path.join(collectionEvidenceDir, "wechat-package-manifest.json");

async function main() {
  const miniGameCfg = JSON.parse(fs.readFileSync(path.join(demoRoot, "jsbradge.minigame.json"), "utf8"));
  const appid = (process.env.WECHAT_MINIGAME_APPID || miniGameCfg?.platforms?.wechat?.appId || "").trim() || resolveRequiredEnv("WECHAT_MINIGAME_APPID");
  const logs = [];
  const seenLogs = new Set();
  const runStartedAtMs = Date.now();
  const runtimeLogTransport = resolveRuntimeLogTransport();
  const runtimeLogSession = runtimeLogTransport === "memory" ? "" : createRuntimeLogSession();
  const packageLeaseToken = crypto.randomBytes(16).toString("hex");
  let packageLeaseAcquired = false;
  const server = await createRuntimeSupportServer(logs, seenLogs, runtimeLogSession);
  const httpRuntimeLogEnabled = runtimeLogTransport === "http-and-persistent";
  const externalRemoteAssetBaseUrl = (process.env.WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS || "") === "1";
  const requestedRemoteAssetBaseUrl = (process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || "").trim();
  const remoteAssetBaseUrl = externalRemoteAssetBaseUrl
    ? resolveRequiredEnv("WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL")
    : ((process.env.WECHAT_RUNTIME_LOCAL_SUBPACKAGES || "1").trim() !== "0" && !requestedRemoteAssetBaseUrl ? "" : server.assetBaseUrl);
  const env = {
    ...process.env,
    JSBRADGE_GODOT_PROJECT_PATH: demoRoot,
    WECHAT_MINIGAME_APPID: appid,
    WECHAT_MINIGAME_PACKAGE_LEASE_TOKEN: packageLeaseToken,
  };
  if (remoteAssetBaseUrl) {
    env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL = remoteAssetBaseUrl;
  } else {
    delete env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL;
    delete env.WECHAT_MINIGAME_REMOTE_WASM;
  }
  if (runtimeLogSession) {
    env.WECHAT_MINIGAME_RUNTIME_LOG_SESSION = runtimeLogSession;
  } else {
    delete env.WECHAT_MINIGAME_RUNTIME_LOG_SESSION;
  }
  if (httpRuntimeLogEnabled) {
    env.WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT = server.runtimeLogEndpoint;
  } else {
    delete env.WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT;
  }

  let cliPath = "";
  let miniProgram = null;
  let primaryError = null;
  let devtoolsRestartCount = 0;
  const result = {
    status: "running",
    cliPath,
    packageDir,
    appid,
    requestedRemoteAssetBaseUrl: requestedRemoteAssetBaseUrl || null,
    remoteAssetBaseUrl,
    runtimeLogEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : null,
    runtimeLogTransport,
    runtimeLogSession: runtimeLogSession || null,
    runStartedAtMs,
    runStartedAt: new Date(runStartedAtMs).toISOString(),
    received: 0,
    fatalCount: 0,
    abortRejectionCount: 0,
    logs,
    boundary:
      "DevTools simulator runtime log smoke. It catches adapter/JS runtime errors reported through in-memory logs, miniprogram-automator console/exception events, wx.request log forwarding, wx.onError, and wx.onUnhandledRejection. It does not prove device runtime, upload approval, production CDN reachability, WebGL/audio/input parity, or performance compatibility.",
  };

  try {
    const packageLease = acquireWechatPackageLease({
      packageDir,
      token: packageLeaseToken,
      session: runtimeLogSession || `memory-${runStartedAtMs}`,
      ownerPid: process.pid,
    });
    packageLeaseAcquired = true;
    result.packageLease = {
      leasePath: packageLease.leasePath,
      ownerPid: packageLease.ownerPid,
      session: packageLease.session,
      acquiredAt: packageLease.createdAt,
      tokenSha256: sha256Buffer(Buffer.from(packageLeaseToken, "utf8")),
    };
    const resolved = resolveWechatDevToolsCli();
    cliPath = resolved.cliPath;
    result.cliPath = cliPath;
    const preserveOpenProject = shouldPreserveOpenDevToolsProject();
    if (preserveOpenProject) {
      result.devtoolsProcessReset = { skipped: true, reason: "preserve-open-project" };
    } else {
      stopDevToolsProcesses(cliPath);
    }
    await delay(Number(process.env.WECHAT_DEVTOOLS_PRE_PACKAGE_WAIT_MS || 2000));

    runNodeScript("tools/package-wechat-minigame/package-wechat-minigame.cjs", env);
    runNodeScript("tests/validate-wechat-minigame-package.cjs", env);
    result.collectionPackageManifest = archiveCollectionPackageManifest();
    result.collectionPackageIdentity = inspectWechatCollectionPackage({
      packageDir,
      expectedManifestSha256: result.collectionPackageManifest.sha256,
      expectedSession: runtimeLogSession,
      expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
      stage: "packaged",
    });
    result.packageSnapshot = readPackageSnapshot();
    writeResult(result);
    if (externalRemoteAssetBaseUrl && (env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "").trim()) {
      runNodeScript("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", env);
      result.remoteAssetPublish = readRemoteAssetPublishSnapshot(env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR);
      writeResult(result);
    }
    await assertRemoteAssetsReachCurrentPackage(env, result);

    if (!preserveOpenProject) {
      stopDevToolsProcesses(cliPath);
    }
    result.prunedDevToolsProjectCache = preserveOpenProject
      ? [{ action: "skipped", reason: "preserve-open-project" }]
      : (process.env.WECHAT_DEVTOOLS_PRUNE_PROJECT_CACHE || "0").trim() === "1"
        ? pruneDevToolsProjectCache(cliPath, packageDir)
        : [{ action: "skipped", reason: "disabled-by-default" }];
    result.trustedDevToolsProjectCache = preserveOpenProject
      ? [{ action: "skipped", reason: "preserve-open-project" }]
      : ensureDevToolsProjectCacheTrusted(cliPath, packageDir, appid);
    ensureDevToolsAutomationSettings(cliPath);
    result.devtoolsBeforeReset = collectDevToolsLocalSnapshot(cliPath, appid);
    result.resetPortFiles = preserveOpenProject
      ? [{ action: "skipped", reason: "preserve-open-project" }]
      : resetDevToolsPortFiles(cliPath);
    result.devtoolsAfterReset = collectDevToolsLocalSnapshot(cliPath, appid);
    await delay(Number(process.env.WECHAT_DEVTOOLS_RESTART_WAIT_MS || 1000));
    result.devtoolsProjectWarmup = preserveOpenProject
      ? { skipped: true, reason: "preserve-open-project" }
      : await openDevToolsProjectBeforeAutomation(cliPath, appid, runStartedAtMs);
    result.preAutomationPackageIdentity = inspectWechatCollectionPackage({
      packageDir,
      expectedManifestSha256: result.collectionPackageManifest.sha256,
      expectedSession: runtimeLogSession,
      expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
      stage: "pre-automation",
    });
    writeResult(result);
    const launched = await launchMiniProgramWithRetries(cliPath, {
      attempts: Number(process.env.WECHAT_AUTOMATOR_LAUNCH_ATTEMPTS || 2),
      autoPort: Number(process.env.WECHAT_AUTOMATOR_PORT || 9420),
      timeoutMs: Number(process.env.WECHAT_AUTOMATOR_LAUNCH_TIMEOUT_MS || 120000),
      retryDelayMs: Number(process.env.WECHAT_AUTOMATOR_RETRY_DELAY_MS || 3000),
      onAttempt: attempt => {
        result.launchAttempts = Array.isArray(result.launchAttempts) ? result.launchAttempts.concat(attempt) : [attempt];
        writeResult(result);
      },
    });
    miniProgram = launched.miniProgram;
    result.automationCommand = launched.command;
    result.automationOutput = launched.output;
    result.devtoolsCliServicePort = launched.devtoolsCliServicePort;
    registerAutomatorLogListeners(miniProgram, logs, seenLogs);
    await withTimeout(
      miniProgram.checkVersion(),
      Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
      "Timed out calling WeChat automator Tool.getInfo/checkVersion.",
    );
    result.connectedPackageIdentity = inspectWechatCollectionPackage({
      packageDir,
      expectedManifestSha256: result.collectionPackageManifest.sha256,
      expectedSession: runtimeLogSession,
      expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
      stage: "automator-connected",
    });
    triggerDevToolsProjectCompile(result, "post-connect");
    result.automatorAppReady = await waitForAutomatorAppReady(miniProgram, {
      appid,
      logs,
      seenLogs,
      expectedSession: runtimeLogSession,
      expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
      timeoutMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_TIMEOUT_MS || 120000),
      rpcTimeoutMs: Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 4000),
      pollIntervalMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_POLL_MS || 2000),
      onAttempt: attempt => {
        result.automatorAppReadyAttempts = Array.isArray(result.automatorAppReadyAttempts)
          ? result.automatorAppReadyAttempts.concat(attempt)
          : [attempt];
        writeResult(result);
      },
    });
    await enableAutomatorLogs(miniProgram, logs, seenLogs);
    result.devtoolsDiagnostics = [await collectDevToolsDiagnostics(cliPath, appid, "post-checkVersion")];
    writeResult(result);

    await delay(Number(process.env.WECHAT_COMPILE_TRIGGER_SETTLE_MS || 3000));
    await collectRuntimeSnapshot(miniProgram, logs, seenLogs, runtimeLogSession);
    collectPersistentRuntimeLogs(appid, runtimeLogSession, logs, seenLogs);
    await waitForRuntimeLog(
      async () => {
        await collectRuntimeSnapshot(miniProgram, logs, seenLogs, runtimeLogSession);
        collectPersistentRuntimeLogs(appid, runtimeLogSession, logs, seenLogs);
        return logs;
      },
      isValidTypedAbiV2ContractLog,
      Number(process.env.WECHAT_RUNTIME_LOG_WAIT_MS || 180000),
      {
        onZeroLogStall: async info => {
          const diagnostics = await collectDevToolsDiagnostics(
            cliPath,
            appid,
            `zero-log-stall-${Math.round(info.elapsedMs / 1000)}s`,
          );
          result.devtoolsDiagnostics = Array.isArray(result.devtoolsDiagnostics)
            ? result.devtoolsDiagnostics.concat(diagnostics)
            : [diagnostics];
          result.devtoolsLogSnippets = collectLatestDevToolsLogSnippets(runStartedAtMs);
          result.devtoolsLogSignals = collectLatestDevToolsLogSignals(runStartedAtMs);
          writeResult(result);
          const projectWindowIssue = findDevToolsProjectWindowRouteIssue(diagnostics);
          if (projectWindowIssue) {
            result.devtoolsProjectWindowRouteIssues = Array.isArray(result.devtoolsProjectWindowRouteIssues)
              ? result.devtoolsProjectWindowRouteIssues.concat({
                  label: diagnostics.label,
                  message: projectWindowIssue,
                  timestamp: new Date().toISOString(),
                })
              : [
                  {
                    label: diagnostics.label,
                    message: projectWindowIssue,
                    timestamp: new Date().toISOString(),
                  },
                ];
            writeResult(result);
          }
          if (projectWindowIssue && (process.env.WECHAT_DEVTOOLS_FAIL_FAST_ON_PROJECT_WINDOW || "0") !== "0") {
            throw new Error(`WeChat DevTools project window route failed: ${projectWindowIssue}. See ${outputPath}`);
          }
          if (shouldRestartDevToolsAutomation(result.devtoolsLogSignals, info.elapsedMs, devtoolsRestartCount, projectWindowIssue)) {
            devtoolsRestartCount += 1;
            const restartRecord = {
              attempt: devtoolsRestartCount,
              reason: projectWindowIssue ? "project-window-route-failed" : "client-window-start-missing",
              routeIssue: projectWindowIssue || "",
              elapsedMs: info.elapsedMs,
              startedAt: new Date().toISOString(),
            };
            result.devtoolsAutomationRestarts = Array.isArray(result.devtoolsAutomationRestarts)
              ? result.devtoolsAutomationRestarts.concat(restartRecord)
              : [restartRecord];
            writeResult(result);

            if (miniProgram) {
              await closeMiniProgram(miniProgram, cliPath);
              miniProgram = null;
            } else {
              stopDevToolsProcesses(cliPath);
            }
            restartRecord.resetPortFiles = resetDevToolsPortFiles(cliPath);
            await delay(Number(process.env.WECHAT_DEVTOOLS_RESTART_KILL_WAIT_MS || 3000));

            restartRecord.autoPort = resolveRestartAutomatorPort(devtoolsRestartCount);
            const relaunched = await launchMiniProgram(cliPath, { autoPort: restartRecord.autoPort });
            miniProgram = relaunched.miniProgram;
            result.automationCommand = relaunched.command;
            result.automationOutput = relaunched.output;
            result.devtoolsCliServicePort = relaunched.devtoolsCliServicePort;
            restartRecord.command = relaunched.command;
            restartRecord.output = relaunched.output;
            restartRecord.devtoolsCliServicePort = relaunched.devtoolsCliServicePort;
            registerAutomatorLogListeners(miniProgram, logs, seenLogs);
            await withTimeout(
              miniProgram.checkVersion(),
              Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
              "Timed out calling WeChat automator Tool.getInfo/checkVersion after DevTools restart.",
            );
            triggerDevToolsProjectCompile(result, `post-restart-${devtoolsRestartCount}`);
            restartRecord.automatorAppReady = await waitForAutomatorAppReady(miniProgram, {
              appid,
              logs,
              seenLogs,
              expectedSession: runtimeLogSession,
              expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
              timeoutMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_TIMEOUT_MS || 120000),
              rpcTimeoutMs: Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 4000),
              pollIntervalMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_POLL_MS || 2000),
            });
            await enableAutomatorLogs(miniProgram, logs, seenLogs);
            const restartDiagnostics = await collectDevToolsDiagnostics(
              cliPath,
              appid,
              `post-restart-${devtoolsRestartCount}`,
            );
            result.devtoolsDiagnostics = Array.isArray(result.devtoolsDiagnostics)
              ? result.devtoolsDiagnostics.concat(restartDiagnostics)
              : [restartDiagnostics];
            restartRecord.completedAt = new Date().toISOString();
            writeResult(result);
            await delay(Number(process.env.WECHAT_COMPILE_TRIGGER_SETTLE_MS || 3000));
            return;
          }
          triggerDevToolsProjectCompile(result, `zero-log-stall-${Math.round(info.elapsedMs / 1000)}s`);
          await delay(Number(process.env.WECHAT_COMPILE_TRIGGER_SETTLE_MS || 3000));
        },
      },
    );
    const postSmokeStableWaitMs = Number(
      process.env.WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS || process.env.WECHAT_RUNTIME_LOG_EXTRA_WAIT_MS || 20000,
    );
    result.postSmokeStableWaitMs = postSmokeStableWaitMs;
    writeResult(result);
    await delay(postSmokeStableWaitMs);
    await collectRuntimeSnapshot(miniProgram, logs, seenLogs, runtimeLogSession);
    collectPersistentRuntimeLogs(appid, runtimeLogSession, logs, seenLogs);

    const fatalLogs = logs.filter(isFatalRuntimeLog);
    const abortRejectionLogs = logs.filter(isAbortRuntimeRejectionLog);
    const typedAbiV2ContractLogs = logs.filter(isValidTypedAbiV2ContractLog);
    const profileSelectedLogs = logs.filter(entry => entry && entry.source === "profile-selected");
    const basketballCanvasValidationReadyLogs = logs.filter(entry => entry && entry.source === "basketball-canvas-validation-ready");
    const basketballTouchInputLogs = logs.filter(entry => entry && entry.source === "basketball-touch-input-observed");
    const basketballShotStateChangedLogs = logs.filter(entry => entry && entry.source === "basketball-shot-state-changed");
    const basketballTsShotLogs = logs.filter(entry => entry && entry.source === "basketball-ts-shot");
    const basketballTsPrescoreLogs = logs.filter(entry => entry && entry.source === "basketball-ts-prescore");
    const basketballTsScoreLogs = logs.filter(entry => entry && entry.source === "basketball-ts-score");
    const renderStrategyLogs = logs.filter(entry => entry && entry.source === "render-strategy-selected");
    const inputLifecycleLogs = logs.filter(entry => entry && entry.source === "wechat-input-lifecycle-installed");
    const godotRenderDiagnosticLogs = logs.filter(entry => entry && entry.source === "godot-render-diagnostic");
    const godotRenderBlockedLogs = logs.filter(entry => entry && entry.source === "godot-render-blocked");
    const godotWebglDirectScreenCanvasLogs = logs.filter(entry => entry && entry.source === "godot-webgl-direct-screen-canvas");
    const wechatCanvasVisualReadyLogs = logs.filter(entry => entry && entry.source === "wechat-canvas-visual-ready");
    const wechatCanvasVisualDisabledLogs = logs.filter(entry => entry && entry.source === "wechat-canvas-visual-disabled");
    const pixelProbeLogs = logs.filter(entry => entry && entry.source === "webgl-frame-pixel-probe");
    const pixelProbePassed = pixelProbeLogs.some(entry => {
      const detail = entry && entry.detail ? entry.detail : {};
      const warmSunlit = typeof detail.warmSunlitRatio === "number" ? detail.warmSunlitRatio : Number(detail.warmSunlitRatio || 0);
      const pitchBlack = typeof detail.pitchBlackRatio === "number" ? detail.pitchBlackRatio : Number(detail.pitchBlackRatio ?? 1);
      return warmSunlit >= 0.05 && pitchBlack < 0.25;
    });
    const basketballPixelGateFailed = isBasketballProfile() && !pixelProbePassed;
    const devtoolsLogSnippets = collectLatestDevToolsLogSnippets(runStartedAtMs);
    const devtoolsLogSignals = collectLatestDevToolsLogSignals(runStartedAtMs);
    const devtoolsAbortErrorLogs = extractDevToolsAbortErrorLogs(devtoolsLogSignals);
    const consoleScreenshot = shouldCaptureDevToolsConsoleScreenshot()
      ? runDevToolsConsoleScreenshotCheck("runtime")
      : { status: "skipped", reason: "disabled-by-env" };
    const consoleScreenshotFailed = consoleScreenshot.status === "failed";
    result.status =
      fatalLogs.length > 0 ||
      godotRenderBlockedLogs.length > 0 ||
      basketballPixelGateFailed ||
      abortRejectionLogs.length > 0 ||
      devtoolsAbortErrorLogs.length > 0 ||
      consoleScreenshotFailed
        ? "failed"
        : "passed";
    result.received = logs.length;
    result.fatalCount = fatalLogs.length;
    result.abortRejectionCount = abortRejectionLogs.length;
    result.devtoolsAbortErrorCount = devtoolsAbortErrorLogs.length;
    result.fatalLogs = fatalLogs;
    result.abortRejectionLogs = abortRejectionLogs;
    result.typedAbiV2ContractPassedCount = typedAbiV2ContractLogs.length;
    result.typedAbiV2Contract = typedAbiV2ContractLogs.at(-1)?.detail || null;
    result.profileSelectedCount = profileSelectedLogs.length;
    result.basketballCanvasValidationReadyCount = basketballCanvasValidationReadyLogs.length;
    result.basketballTouchInputObservedCount = basketballTouchInputLogs.length;
    result.basketballShotStateChangedCount = basketballShotStateChangedLogs.length;
    result.basketballTsShotCount = basketballTsShotLogs.length;
    result.basketballTsPrescoreCount = basketballTsPrescoreLogs.length;
    result.basketballTsScoreCount = basketballTsScoreLogs.length;
    result.renderStrategySelectedCount = renderStrategyLogs.length;
    result.inputLifecycleInstalledCount = inputLifecycleLogs.length;
    result.godotRenderDiagnosticCount = godotRenderDiagnosticLogs.length;
    result.godotRenderBlockedCount = godotRenderBlockedLogs.length;
    result.godotRenderBlockedLogs = godotRenderBlockedLogs.slice(-20);
    result.webglFramePixelProbes = pixelProbeLogs.slice(-8);
    result.performanceMetrics = computePerformanceMetrics(logs);
    result.godotWebglDirectScreenCanvasCount = godotWebglDirectScreenCanvasLogs.length;
    result.wechatCanvasVisualReadyCount = wechatCanvasVisualReadyLogs.length;
    result.wechatCanvasVisualDisabledCount = wechatCanvasVisualDisabledLogs.length;
    result.devtoolsAbortErrorLogs = devtoolsAbortErrorLogs;
    result.runtimeState = await readRuntimeState(miniProgram);
    result.persistentRuntimeLogFiles = findPersistentRuntimeLogFiles(appid, runtimeLogSession);
    result.finalCollectionPackageIdentity = inspectWechatCollectionPackage({
      packageDir,
      expectedManifestSha256: result.collectionPackageManifest.sha256,
      expectedSession: runtimeLogSession,
      expectedEndpoint: httpRuntimeLogEnabled ? server.runtimeLogEndpoint : "",
      stage: "final-evidence",
    });
    result.packageSnapshot = readPackageSnapshot();
    result.devtoolsLogSnippets = devtoolsLogSnippets;
    result.devtoolsLogSignals = devtoolsLogSignals;
    result.consoleScreenshot = consoleScreenshot;
    result.rendererRuntimeReport = buildRendererRuntimeReport({
      logs,
      packageSnapshot: result.packageSnapshot,
      consoleScreenshot: result.consoleScreenshot,
    });
    if (isGodotWebglDirectStrategy() && result.wechatCanvasVisualReadyCount > 0) {
      throw new Error(`godot-webgl-direct must not pass through marker fallback logs. See ${outputPath}`);
    }
    writeResult(result);

    if (fatalLogs.length > 0) {
      throw new Error(`WeChat simulator runtime reported ${fatalLogs.length} fatal log(s). See ${outputPath}`);
    }
    if (godotRenderBlockedLogs.length > 0) {
      throw new Error(`WeChat simulator runtime reported ${godotRenderBlockedLogs.length} godot-render-blocked log(s). See ${outputPath}`);
    }
    if (basketballPixelGateFailed) {
      throw new Error(`WeChat simulator 3D basketball pixel probe failed (expected warmSunlitRatio >= 0.05 and pitchBlackRatio < 0.25, probes=${pixelProbeLogs.length}). See ${outputPath}`);
    }
    if (abortRejectionLogs.length > 0) {
      throw new Error(`WeChat simulator runtime reported ${abortRejectionLogs.length} abort rejection log(s). See ${outputPath}`);
    }
    if (devtoolsAbortErrorLogs.length > 0) {
      throw new Error(`WeChat DevTools local logs reported ${devtoolsAbortErrorLogs.length} abort error log(s). See ${outputPath}`);
    }
    if (consoleScreenshotFailed) {
      throw new Error(`WeChat DevTools Console screenshot reported red error output. See ${outputPath}`);
    }
    if (renderStrategyLogs.length === 0) {
      throw new Error(`WeChat simulator did not report render-strategy-selected. See ${outputPath}`);
    }
    if (profileSelectedLogs.length === 0) {
      throw new Error(`WeChat simulator did not report profile-selected. See ${outputPath}`);
    }
    if (inputLifecycleLogs.length === 0) {
      throw new Error(`WeChat simulator did not report wechat-input-lifecycle-installed. See ${outputPath}`);
    }
    if (isGodotWebglDirectStrategy() && godotRenderDiagnosticLogs.length === 0) {
      throw new Error(`WeChat simulator did not report Godot renderer diagnostics for godot-webgl-direct. See ${outputPath}`);
    }
    if (isGodotWebglDirectStrategy() && godotWebglDirectScreenCanvasLogs.length === 0) {
      throw new Error(`WeChat simulator did not report godot-webgl-direct-screen-canvas for godot-webgl-direct. See ${outputPath}`);
    }
    if (typedAbiV2ContractLogs.length === 0) {
      throw new Error(`WeChat simulator did not report a valid typed-abi-v2-contract-passed handshake. See ${outputPath}`);
    }
    const observedSession =
      result.runtimeState?.runtimeLogSession || (logs.length > 0 && runtimeLogSession ? runtimeLogSession : "");
    if (observedSession !== runtimeLogSession) {
      throw new Error(`WeChat simulator runtime session does not match the collection package. See ${outputPath}`);
    }
    if (isBasketballProfile() && basketballCanvasValidationReadyLogs.length > 0) {
      throw new Error(`Basketball commercial profile must not start canvas validation. See ${outputPath}`);
    }

    await closeMiniProgram(miniProgram, cliPath);
    miniProgram = null;
    console.log(`WeChat DevTools runtime log smoke passed: ${logs.length} log(s), no fatal runtime error.`);
  } catch (error) {
    primaryError = error;
    result.status = "failed";
    result.error = {
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : "",
    };
    result.received = logs.length;
    result.fatalLogs = logs.filter(isFatalRuntimeLog);
    result.fatalCount = result.fatalLogs.length;
    result.abortRejectionLogs = logs.filter(isAbortRuntimeRejectionLog);
    result.abortRejectionCount = result.abortRejectionLogs.length;
    if (miniProgram) {
      result.runtimeState = await readRuntimeState(miniProgram);
    }
    if (cliPath) {
      try {
        const diagnostics = await collectDevToolsDiagnostics(cliPath, appid, "catch");
        result.devtoolsDiagnostics = Array.isArray(result.devtoolsDiagnostics)
          ? result.devtoolsDiagnostics.concat(diagnostics)
          : [diagnostics];
      } catch (diagnosticsError) {
        result.devtoolsDiagnosticsError = diagnosticsError && diagnosticsError.message ? diagnosticsError.message : String(diagnosticsError);
      }
    }
    collectPersistentRuntimeLogs(appid, runtimeLogSession, logs, seenLogs);
    result.persistentRuntimeLogFiles = findPersistentRuntimeLogFiles(appid, runtimeLogSession);
    result.packageSnapshot = readPackageSnapshot();
    result.devtoolsLogSnippets = collectLatestDevToolsLogSnippets(runStartedAtMs);
    result.devtoolsLogSignals = collectLatestDevToolsLogSignals(runStartedAtMs);
    result.devtoolsAbortErrorLogs = extractDevToolsAbortErrorLogs(result.devtoolsLogSignals);
    result.devtoolsAbortErrorCount = result.devtoolsAbortErrorLogs.length;
    if (shouldCaptureDevToolsConsoleScreenshot() && !result.consoleScreenshot) {
      try {
        result.consoleScreenshot = runDevToolsConsoleScreenshotCheck("runtime-catch");
      } catch (screenshotError) {
        result.consoleScreenshot = {
          status: "failed",
          error: screenshotError && screenshotError.message ? screenshotError.message : String(screenshotError),
        };
      }
    }
    result.rendererRuntimeReport = buildRendererRuntimeReport({
      logs,
      packageSnapshot: result.packageSnapshot,
      consoleScreenshot: result.consoleScreenshot,
    });
    writeResult(result);
    throw error;
  } finally {
    if (miniProgram) {
      await closeMiniProgram(miniProgram, cliPath);
    }
    await server.close();
    const restoreError = await restoreStandaloneWechatPackage(
      result,
      appid,
      requestedRemoteAssetBaseUrl,
      cliPath,
      packageLeaseToken,
    );
    if (packageLeaseAcquired) {
      try {
        result.packageLease.released = releaseWechatPackageLease({
          packageDir,
          token: packageLeaseToken,
        });
        result.packageLease.releasedAt = new Date().toISOString();
      } catch (error) {
        result.packageLease.releaseError = error && error.message ? error.message : String(error);
      }
      writeResult(result);
    }
    if (restoreError && !primaryError) {
      throw restoreError;
    }
    if (!restoreError && !primaryError && shouldVerifyStandaloneWechatPackage()) {
      result.standalonePackageSmoke = await runStandaloneWechatPackageSmoke(cliPath, appid);
      writeResult(result);
      if (result.standalonePackageSmoke.status !== "passed") {
        throw new Error(`Restored standalone WeChat package smoke failed. See ${outputPath}`);
      }
    }
  }
}

function resolveRequiredEnv(name) {
  const value = (process.env[name] || "").trim();
  if (!value) {
    throw new Error(`${name} is required for simulator runtime log smoke.`);
  }
  return value;
}

function resolveRuntimeLogTransport() {
  const raw = (process.env.WECHAT_RUNTIME_LOG_TRANSPORT || "").trim().toLowerCase();
  if (raw === "memory") {
    return "memory";
  }
  if ((process.env.WECHAT_RUNTIME_DISABLE_HTTP_LOG_ENDPOINT || "").trim() === "1") {
    return "persistent-only";
  }
  if (raw === "persistent") {
    return "persistent-only";
  }
  return "http-and-persistent";
}

function createRuntimeLogSession() {
  const suffix = crypto.randomBytes(4).toString("hex");
  return `runtime-${Date.now()}-${suffix}`;
}

function isValidTypedAbiV2ContractLog(entry) {
  if (!entry || entry.source !== "typed-abi-v2-contract-passed") {
    return false;
  }
  const detail = entry.detail && typeof entry.detail === "object" ? entry.detail : {};
  return (
    Number(detail.abiVersion) === 2 &&
    Number(detail.capabilities) === 0xff &&
    Number.isInteger(Number(detail.runtimeId)) &&
    Number(detail.runtimeId) > 0 &&
    detail.dispatcherBackend === "web-wasm-typed-abi" &&
    detail.continuationProbe === "passed" &&
    Number(detail.continuationProbePayloadBytes) > 64 * 1024 &&
    Number(detail.continuationProbeSideEffectCount) === 1
  );
}

function createRuntimeSupportServer(logs, seenLogs, expectedSession) {
  const server = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/runtime-log") {
      receiveRuntimeLogRequest(request, response, logs, seenLogs, expectedSession);
      return;
    }

    if ((request.method === "GET" || request.method === "HEAD") && request.url.startsWith("/assets/")) {
      serveAssetRequest(request, response);
      return;
    }

    response.writeHead(404);
    response.end("not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const baseUrl = `http://127.0.0.1:${address.port}`;
      resolve({
        port: address.port,
        runtimeLogEndpoint: `${baseUrl}/runtime-log`,
        assetBaseUrl: `${baseUrl}/assets`,
        close() {
          if (typeof server.closeAllConnections === "function") {
            server.closeAllConnections();
          }
          return new Promise(closeResolve => server.close(closeResolve));
        },
      });
    });
  });
}

function receiveRuntimeLogRequest(request, response, logs, seenLogs, expectedSession) {
  let body = "";
  request.setEncoding("utf8");
  request.on("data", chunk => {
    body += chunk;
    if (body.length > 2 * 1024 * 1024 + 64 * 1024) {
      request.destroy();
    }
  });
  request.on("end", () => {
    try {
      const entry = JSON.parse(body || "{}");
      if (expectedSession && String(entry.session || "") !== expectedSession) {
        response.writeHead(403);
        response.end("runtime-log-session-mismatch");
        return;
      }
      if (entry && entry.runtimeEvidence) {
        pushRuntimeEvidence(logs, seenLogs, entry.runtimeEvidence, "http-runtime-evidence");
      } else {
        pushLog(logs, seenLogs, entry, "http-runtime-log");
      }
    } catch {
      pushLog(logs, seenLogs, { level: "error", source: "runtime-log-parser", detail: body }, "http-runtime-log");
    }
    response.writeHead(204);
    response.end();
  });
}

async function restoreStandaloneWechatPackage(result, appid, requestedRemoteAssetBaseUrl, cliPath, packageLeaseToken = "") {
  if (process.env.WECHAT_RUNTIME_KEEP_TEST_PACKAGE === "1" || process.env.WECHAT_RUNTIME_RESTORE_STANDALONE_PACKAGE === "0") {
    result.postRunPackage = {
      restored: false,
      reason: "disabled-by-env",
    };
    writeResult(result);
    return null;
  }

  const restoreEnv = createStandaloneWechatPackageEnv(appid, requestedRemoteAssetBaseUrl, packageLeaseToken);
  try {
    if (cliPath) {
      stopDevToolsProcesses(cliPath);
      await delay(Number(process.env.WECHAT_POST_RUN_RESTORE_WAIT_MS || 3000));
    }
    await runNodeScriptWithRetry("tools/package-wechat-minigame/package-wechat-minigame.cjs", restoreEnv, {
      attempts: Number(process.env.WECHAT_POST_RUN_RESTORE_ATTEMPTS || 3),
      retryDelayMs: Number(process.env.WECHAT_POST_RUN_RESTORE_RETRY_MS || 3000),
      beforeRetry: () => {
        if (cliPath) {
          stopDevToolsProcesses(cliPath);
        }
      },
    });
    runNodeScript("tests/validate-wechat-minigame-package.cjs", restoreEnv);
    result.postRunPackage = {
      restored: true,
      runtimeLogEndpoint: null,
      remoteAssetBaseUrl: restoreEnv.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || null,
    };
    result.postRunPackageSnapshot = readPackageSnapshot();
    writeResult(result);
    return null;
  } catch (error) {
    result.postRunPackage = {
      restored: false,
      error: error && error.message ? error.message : String(error),
    };
    writeResult(result);
    return error;
  }
}

function createStandaloneWechatPackageEnv(appid, requestedRemoteAssetBaseUrl, packageLeaseToken = "") {
  const env = {
    ...process.env,
    JSBRADGE_GODOT_PROJECT_PATH: demoRoot,
    WECHAT_MINIGAME_APPID: appid,
  };
  delete env.WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT;
  delete env.WECHAT_MINIGAME_RUNTIME_LOG_SESSION;
  if (packageLeaseToken) {
    env.WECHAT_MINIGAME_PACKAGE_LEASE_TOKEN = packageLeaseToken;
  } else {
    delete env.WECHAT_MINIGAME_PACKAGE_LEASE_TOKEN;
  }

  const remoteAssetBaseUrl = String(requestedRemoteAssetBaseUrl || "").trim();
  if (remoteAssetBaseUrl) {
    env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL = remoteAssetBaseUrl;
  } else {
    delete env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL;
    delete env.WECHAT_MINIGAME_REMOTE_WASM;
  }
  return env;
}

function shouldVerifyStandaloneWechatPackage() {
  return (process.env.WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE || "0").trim() === "1";
}

function shouldCaptureDevToolsConsoleScreenshot() {
  return (process.env.WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT || "0").trim() === "1";
}

function isGodotWebglDirectStrategy() {
  return (process.env.WECHAT_MINIGAME_RENDER_STRATEGY || "").trim().toLowerCase() === "godot-webgl-direct";
}

function isBasketballProfile() {
  const requested = (process.env.JSBRADGE_WECHAT_PROFILE || "").trim().toLowerCase();
  if (requested) {
    return requested === "basketball";
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
    return manifest && manifest.profile && manifest.profile.name === "basketball";
  } catch (error) {
    return false;
  }
}

function resolveDevToolsConsoleScreenshotVisualMode() {
  const requested = (process.env.WECHAT_DEVTOOLS_VISUAL_MODE || "").trim();
  if (requested) {
    return process.env.WECHAT_DEVTOOLS_VISUAL_MODE;
  }
  return isGodotWebglDirectStrategy() ? "godot-direct" : "markers";
}

function createDevToolsConsoleScreenshotEnv({ screenshotPath, reportPath }) {
  return {
    ...process.env,
    WECHAT_DEVTOOLS_SCREENSHOT_PATH: screenshotPath,
    WECHAT_DEVTOOLS_SCREENSHOT_REPORT: reportPath,
    WECHAT_DEVTOOLS_VISUAL_MODE: resolveDevToolsConsoleScreenshotVisualMode(),
    WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: isGodotWebglDirectStrategy()
      ? "0"
      : process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS || "1",
  };
}

function runDevToolsConsoleScreenshotCheck(label) {
  const safeLabel = String(label || "runtime").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 40);
  const screenshotPath = path.join(outputDir, `wechat-devtools-console-${safeLabel}.png`);
  const reportPath = path.join(outputDir, `wechat-devtools-console-${safeLabel}.json`);
  removeStaleFile(screenshotPath);
  removeStaleFile(reportPath);
  const result = childProcess.spawnSync(process.execPath, ["tests/check-wechat-devtools-console-screenshot.cjs"], {
    cwd: root,
    env: createDevToolsConsoleScreenshotEnv({ screenshotPath, reportPath }),
    encoding: "utf8",
    stdio: "pipe",
    timeout: Number(process.env.WECHAT_RUNTIME_CONSOLE_SCREENSHOT_TIMEOUT_MS || 45000),
    windowsHide: true,
  });
  const report = fs.existsSync(reportPath)
    ? JSON.parse(fs.readFileSync(reportPath, "utf8"))
    : {
        status: "failed",
        phase: "missing-report",
        screenshotPath,
        error: result.error ? result.error.message : "Screenshot checker did not create a report.",
        generatedAt: new Date().toISOString(),
      };
  return {
    status: result.status === 0 ? "passed" : "failed",
    screenshotPath,
    reportPath,
    exitStatus: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? result.error.message : "",
    report,
  };
}

function removeStaleFile(filePath) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // Stale screenshots/reports must never be reused for a fresh DevTools run.
  }
}

async function runStandaloneWechatPackageSmoke(cliPath, appid) {
  const smokeStartedAtMs = Date.now();
  const smokeLogs = [];
  const smokeSeenLogs = new Set();
  let miniProgram = null;
  const smoke = {
    status: "running",
    startedAtMs: smokeStartedAtMs,
    startedAt: new Date(smokeStartedAtMs).toISOString(),
    runtimeLogEndpoint: null,
    packageSnapshot: readPackageSnapshot(),
    logs: smokeLogs,
  };

  try {
    stopDevToolsProcesses(cliPath);
    await delay(Number(process.env.WECHAT_STANDALONE_PRE_LAUNCH_WAIT_MS || 2000));
    smoke.resetPortFiles = resetDevToolsPortFiles(cliPath);
    ensureDevToolsAutomationSettings(cliPath);
    smoke.trustedDevToolsProjectCache = ensureDevToolsProjectCacheTrusted(cliPath, packageDir, appid);
    smoke.devtoolsProjectWarmup = await openDevToolsProjectBeforeAutomation(cliPath, appid, smokeStartedAtMs);
    const launched = await launchMiniProgramWithRetries(cliPath, {
      attempts: Number(process.env.WECHAT_STANDALONE_AUTOMATOR_LAUNCH_ATTEMPTS || 2),
      autoPort: Number(process.env.WECHAT_STANDALONE_AUTOMATOR_PORT || 9620),
      timeoutMs: Number(process.env.WECHAT_STANDALONE_AUTOMATOR_LAUNCH_TIMEOUT_MS || 60000),
      retryDelayMs: Number(process.env.WECHAT_STANDALONE_AUTOMATOR_RETRY_DELAY_MS || 3000),
      onAttempt: attempt => {
        smoke.launchAttempts = Array.isArray(smoke.launchAttempts) ? smoke.launchAttempts.concat(attempt) : [attempt];
      },
    });
    miniProgram = launched.miniProgram;
    smoke.automationCommand = launched.command;
    smoke.automationOutput = launched.output;
    smoke.devtoolsCliServicePort = launched.devtoolsCliServicePort;
    registerAutomatorLogListeners(miniProgram, smokeLogs, smokeSeenLogs);
    await withTimeout(
      miniProgram.checkVersion(),
      Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
      "Timed out calling WeChat automator Tool.getInfo/checkVersion for standalone package.",
    );
    triggerDevToolsProjectCompile(smoke, "standalone-post-connect");
    smoke.automatorAppReady = await waitForAutomatorAppReady(miniProgram, {
      expectedSession: "",
      expectedEndpoint: "",
      timeoutMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_TIMEOUT_MS || 120000),
      rpcTimeoutMs: Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
      pollIntervalMs: Number(process.env.WECHAT_AUTOMATOR_APP_READY_POLL_MS || 2000),
    });
    await enableAutomatorLogs(miniProgram, smokeLogs, smokeSeenLogs);
    await delay(Number(process.env.WECHAT_COMPILE_TRIGGER_SETTLE_MS || 3000));
    try {
      await waitForRuntimeLog(
        async () => {
          await collectRuntimeSnapshot(miniProgram, smokeLogs, smokeSeenLogs);
          return smokeLogs;
        },
        isValidTypedAbiV2ContractLog,
        Number(process.env.WECHAT_STANDALONE_RUNTIME_LOG_WAIT_MS || 180000),
        {
          onZeroLogStall: async info => {
            smoke.devtoolsDiagnostics = Array.isArray(smoke.devtoolsDiagnostics)
              ? smoke.devtoolsDiagnostics.concat(await collectDevToolsDiagnostics(cliPath, appid, `standalone-zero-log-stall-${Math.round(info.elapsedMs / 1000)}s`))
              : [await collectDevToolsDiagnostics(cliPath, appid, `standalone-zero-log-stall-${Math.round(info.elapsedMs / 1000)}s`)];
            triggerDevToolsProjectCompile(smoke, `standalone-zero-log-stall-${Math.round(info.elapsedMs / 1000)}s`);
            await delay(Number(process.env.WECHAT_COMPILE_TRIGGER_SETTLE_MS || 3000));
          },
        },
      );
      smoke.runtimeLogMatched = true;
    } catch (error) {
      smoke.runtimeLogMatched = false;
      smoke.runtimeLogUnavailable = {
        message: error && error.message ? error.message : String(error),
      };
    }
    await delay(Number(process.env.WECHAT_STANDALONE_RUNTIME_LOG_EXTRA_WAIT_MS || 20000));
    smoke.runtimeState = await collectRuntimeSnapshot(miniProgram, smokeLogs, smokeSeenLogs);
    smoke.devtoolsLogSnippets = collectLatestDevToolsLogSnippets(smokeStartedAtMs);
    smoke.devtoolsLogSignals = collectLatestDevToolsLogSignals(smokeStartedAtMs);
    smoke.fatalLogs = smokeLogs.filter(isFatalRuntimeLog);
    smoke.abortRejectionLogs = smokeLogs.filter(isAbortRuntimeRejectionLog);
    smoke.devtoolsAbortErrorLogs = extractDevToolsAbortErrorLogs(smoke.devtoolsLogSignals);
    smoke.received = smokeLogs.length;
    smoke.fatalCount = smoke.fatalLogs.length;
    smoke.abortRejectionCount = smoke.abortRejectionLogs.length;
    smoke.devtoolsAbortErrorCount = smoke.devtoolsAbortErrorLogs.length;
    smoke.status =
      smoke.fatalCount > 0 ||
      smoke.abortRejectionCount > 0 ||
      smoke.devtoolsAbortErrorCount > 0 ||
      (!smoke.runtimeLogMatched && !hasDevToolsCompileSuccess(smoke.devtoolsLogSignals))
        ? "failed"
        : "passed";
    return smoke;
  } catch (error) {
    smoke.status = "failed";
    smoke.error = {
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : "",
    };
    smoke.runtimeState = miniProgram ? await readRuntimeState(miniProgram) : null;
    smoke.devtoolsLogSnippets = collectLatestDevToolsLogSnippets(smokeStartedAtMs);
    smoke.devtoolsLogSignals = collectLatestDevToolsLogSignals(smokeStartedAtMs);
    smoke.fatalLogs = smokeLogs.filter(isFatalRuntimeLog);
    smoke.abortRejectionLogs = smokeLogs.filter(isAbortRuntimeRejectionLog);
    smoke.devtoolsAbortErrorLogs = extractDevToolsAbortErrorLogs(smoke.devtoolsLogSignals);
    smoke.received = smokeLogs.length;
    smoke.fatalCount = smoke.fatalLogs.length;
    smoke.abortRejectionCount = smoke.abortRejectionLogs.length;
    smoke.devtoolsAbortErrorCount = smoke.devtoolsAbortErrorLogs.length;
    return smoke;
  } finally {
    if (miniProgram) {
      await closeMiniProgram(miniProgram, cliPath);
    } else {
      stopDevToolsProcesses(cliPath);
    }
  }
}

async function launchMiniProgramWithRetries(cliPath, options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 1);
  const baseAutoPort = Number(options.autoPort || process.env.WECHAT_AUTOMATOR_PORT || 9420);
  const retryDelayMs = Math.max(0, Number(options.retryDelayMs) || 0);
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const autoPort = baseAutoPort + attempt - 1;
    const attemptInfo = {
      attempt,
      autoPort,
      startedAt: new Date().toISOString(),
    };
    try {
      const launched = await launchMiniProgram(cliPath, {
        autoPort,
        timeoutMs: options.timeoutMs,
      });
      attemptInfo.status = "passed";
      if (typeof options.onAttempt === "function") {
        options.onAttempt(attemptInfo);
      }
      return launched;
    } catch (error) {
      lastError = error;
      attemptInfo.status = "failed";
      attemptInfo.error = error && error.message ? error.message : String(error);
      if (typeof options.onAttempt === "function") {
        options.onAttempt(attemptInfo);
      }
      stopDevToolsProcesses(cliPath);
      if (attempt < attempts) {
        await delay(retryDelayMs);
      }
    }
  }
  throw lastError;
}

async function runNodeScriptWithRetry(relativePath, env, options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 1);
  const retryDelayMs = Math.max(0, Number(options.retryDelayMs) || 0);
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      runNodeScript(relativePath, env);
      return;
    } catch (error) {
      lastError = error;
      if (attempt >= attempts) {
        break;
      }
      if (typeof options.beforeRetry === "function") {
        options.beforeRetry(attempt, error);
      }
      await delay(retryDelayMs);
    }
  }
  throw lastError;
}

function serveAssetRequest(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const relative = pathname.replace(/^\/assets\/godot\//, "");
  if (relative === pathname || relative.includes("..")) {
    response.writeHead(400);
    response.end("bad asset path");
    return;
  }

  const filePath = path.join(webBuildDir, relative);
  if (!isInside(filePath, webBuildDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    response.writeHead(404);
    response.end("asset not found");
    return;
  }

  const size = fs.statSync(filePath).size;
  response.writeHead(200, {
    "content-type": path.extname(filePath).toLowerCase() === ".wasm" ? "application/wasm" : "application/octet-stream",
    "content-length": size,
    "access-control-allow-origin": "*",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  fs.createReadStream(filePath).pipe(response);
}

async function openDevToolsProjectBeforeAutomation(cliPath, appid, runStartedAtMs) {
  if ((process.env.WECHAT_DEVTOOLS_OPEN_BEFORE_AUTO || "1").trim() === "0") {
    return {
      skipped: true,
      reason: "disabled-by-env",
    };
  }

  const extraArgs = parseExtraDevToolsArgs(process.env.WECHAT_DEVTOOLS_OPEN_EXTRA_ARGS || "");
  const disableGpu = resolveDevToolsDisableGpu();
  const args = [
    "open",
    "--project",
    packageDir,
    "--lang",
    "zh",
    ...resolveOptionalDevToolsOpenPortArgs(),
    ...(disableGpu ? ["--disable-gpu"] : []),
    ...extraArgs,
  ];
  const open = runCli(cliPath, args, {
    timeoutMs: Number(process.env.WECHAT_DEVTOOLS_OPEN_TIMEOUT_MS || 180000),
  });
  const ready = await waitForDevToolsProjectWindowReady(cliPath, appid, runStartedAtMs, {
    timeoutMs: Number(process.env.WECHAT_DEVTOOLS_OPEN_READY_TIMEOUT_MS || 90000),
    intervalMs: Number(process.env.WECHAT_DEVTOOLS_OPEN_READY_POLL_MS || 1500),
  });
  return {
    command: open.command,
    output: trimOutput(open.output, 20),
    ready,
  };
}

async function waitForDevToolsProjectWindowReady(cliPath, appid, runStartedAtMs, options = {}) {
  const timeoutMs = Number(options.timeoutMs || 90000);
  const intervalMs = Number(options.intervalMs || 1500);
  const startedAt = Date.now();
  const samples = [];

  while (Date.now() - startedAt <= timeoutMs) {
    const snapshot = collectDevToolsLocalSnapshot(cliPath, appid);
    const currentProjectPortFiles = snapshot.portFiles.filter(file => file.isCurrentAppid && file.port);
    const signals = collectLatestDevToolsLogSignals(runStartedAtMs);
    const readyByLog =
      signals.totals.clientWindowStart > 0 || signals.totals.cliStartDevWindow > 0 || signals.totals.compileSuccess > 0;
    const sample = {
      elapsedMs: Date.now() - startedAt,
      currentProjectPortFiles,
      signalTotals: signals.totals,
      likelyFailure: signals.likelyFailure,
    };
    samples.push(sample);
    if (currentProjectPortFiles.length > 0 || readyByLog) {
      return {
        status: "ready",
        reason: currentProjectPortFiles.length > 0 ? "project-port-file" : "devtools-client-log",
        elapsedMs: Date.now() - startedAt,
        currentProjectPortFiles,
        signals,
        samples: samples.slice(-8),
      };
    }
    await delay(intervalMs);
  }

  const snapshot = collectDevToolsLocalSnapshot(cliPath, appid);
  return {
    status: "timeout",
    elapsedMs: Date.now() - startedAt,
    currentProjectPortFiles: snapshot.portFiles.filter(file => file.isCurrentAppid && file.port),
    signals: collectLatestDevToolsLogSignals(runStartedAtMs),
    samples: samples.slice(-8),
  };
}

function resolveOptionalDevToolsPortArgs() {
  const value = (process.env.WECHAT_DEVTOOLS_IDE_PORT || process.env.WECHAT_DEVTOOLS_PORT || "").trim();
  if (!value) {
    return [];
  }
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? ["--port", String(port)] : [];
}

function resolveOptionalDevToolsOpenPortArgs() {
  const value = (process.env.WECHAT_DEVTOOLS_OPEN_PORT || "").trim();
  if (!value) {
    return [];
  }
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? ["--port", String(port)] : [];
}

function resolveRestartAutomatorPort(restartCount) {
  const basePort = Number(process.env.WECHAT_AUTOMATOR_PORT || 9420);
  const candidate = basePort + Math.max(1, Number(restartCount) || 1);
  return Number.isInteger(candidate) && candidate > 0 && candidate < 65536 ? candidate : basePort;
}

async function launchMiniProgram(cliPath, options = {}) {
  const autoPort = Number(options.autoPort || process.env.WECHAT_AUTOMATOR_PORT || 9420);
  const timeoutMs = Number(options.timeoutMs || process.env.WECHAT_AUTOMATOR_LAUNCH_TIMEOUT_MS || 120000);
  const extraArgs = parseExtraDevToolsArgs(process.env.WECHAT_DEVTOOLS_EXTRA_ARGS || "");
  const disableGpu = resolveDevToolsDisableGpu();
  const cliEnv = createDevToolsCliEnv();
  const command = createCommand(cliPath, [
    "auto",
    "--project",
    packageDir,
    "--auto-port",
    String(autoPort),
    "--trust-project",
    "--lang",
    "zh",
    ...resolveOptionalDevToolsPortArgs(),
    ...(disableGpu ? ["--disable-gpu"] : []),
    ...extraArgs,
  ]);
  const output = [];
  let processError = null;

  const child = childProcess.spawn(command.file, command.args, {
    cwd: root,
    env: cliEnv.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: false,
  });
  child.stdout.on("data", chunk => output.push(String(chunk)));
  child.stderr.on("data", chunk => output.push(String(chunk)));
  child.on("error", error => {
    processError = error;
  });

  const startedAt = Date.now();
  while (Date.now() - startedAt <= timeoutMs) {
    if (processError) {
      throw processError;
    }
    try {
      const connection = await Connection.create(`ws://127.0.0.1:${autoPort}`);
      return {
        miniProgram: new MiniProgram(connection),
        command: formatCommand(command),
        output,
        devtoolsCliServicePort: cliEnv.servicePort,
      };
    } catch {
      await delay(1000);
    }
  }

  throw new Error(
    [
      `Failed connecting to WeChat automator ws://127.0.0.1:${autoPort}.`,
      `Command: ${formatCommand(command)}`,
      "CLI output:",
      output.join(""),
    ].join("\n"),
  );
}

function createDevToolsCliEnv() {
  const env = { ...process.env };
  const forceServicePort = (process.env.WECHAT_DEVTOOLS_FORCE_SERVICE_PORT || "1").trim() !== "0";
  if (!forceServicePort) {
    return {
      env,
      servicePort: {
        forced: false,
        reason: "disabled-by-env",
      },
    };
  }

  const preloadPath = writeDevToolsCliServicePortPreload();
  env.NODE_OPTIONS = appendNodeRequireOption(env.NODE_OPTIONS || "", preloadPath);
  return {
    env,
    servicePort: {
      forced: true,
      preloadPath,
      nodeOptions: env.NODE_OPTIONS,
    },
  };
}

function shouldPreserveOpenDevToolsProject() {
  return (process.env.WECHAT_DEVTOOLS_PRESERVE_OPEN_PROJECT || "0").trim() === "1";
}

function writeDevToolsCliServicePortPreload() {
  fs.mkdirSync(outputDir, { recursive: true });
  const preloadPath = path.join(outputDir, "wechat-devtools-force-service-port.cjs");
  fs.writeFileSync(
    preloadPath,
    [
      "global.enableCLI = true;",
      "try {",
      "  process.env.WECHAT_DEVTOOLS_FORCE_SERVICE_PORT_ACTIVE = '1';",
      "} catch {}",
      "",
    ].join("\n"),
    "utf8",
  );
  return preloadPath;
}

function appendNodeRequireOption(existingOptions, preloadPath) {
  const existing = String(existingOptions || "").trim();
  if (existing.includes(preloadPath)) {
    return existing;
  }
  return [existing, `--require=${preloadPath}`].filter(Boolean).join(" ");
}

function parseExtraDevToolsArgs(value) {
  if (!value.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.map(item => String(item)).filter(Boolean);
    }
  } catch {
    // Fall back to whitespace splitting below for simple one-flag use cases.
  }
  return value.split(/\s+/).map(item => item.trim()).filter(Boolean);
}

function registerAutomatorLogListeners(miniProgram, logs, seenLogs) {
  miniProgram.addListener("console", entry => {
    pushLog(
      logs,
      seenLogs,
      {
        level: inferAutomatorLogLevel(entry),
        source: "automator.console",
        detail: normalizeDetail(entry),
        timestamp: Date.now(),
      },
      "automator-console",
    );
  });
  miniProgram.addListener("exception", entry => {
    pushLog(
      logs,
      seenLogs,
      {
        level: "error",
        source: "automator.exception",
        detail: normalizeDetail(entry),
        timestamp: Date.now(),
      },
      "automator-exception",
    );
  });
}

async function enableAutomatorLogs(miniProgram, logs, seenLogs) {
  await withTimeout(
    miniProgram.send("App.enableLog").catch(error => {
      pushLog(
        logs,
        seenLogs,
        {
          level: "warn",
          source: "automator.enable-log-skipped",
          detail: normalizeDetail(error),
          timestamp: Date.now(),
        },
        "automator-control",
      );
      return null;
    }),
    Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
    "Timed out enabling WeChat automator console logs.",
  ).catch(error => {
    pushLog(
      logs,
      seenLogs,
      {
        level: "warn",
        source: "automator.enable-log-timeout",
        detail: normalizeDetail(error),
        timestamp: Date.now(),
      },
      "automator-control",
    );
  });
}

async function waitForAutomatorAppReady(miniProgram, options = {}) {
  const expectedSession = String(options.expectedSession || "");
  const expectedEndpoint = String(options.expectedEndpoint || "");
  const timeoutMs = Math.max(1, Number(options.timeoutMs || 120000));
  const rpcTimeoutMs = Math.max(1, Number(options.rpcTimeoutMs || 15000));
  const pollIntervalMs = Math.max(0, Number(options.pollIntervalMs == null ? 2000 : options.pollIntervalMs));
  const maxAttempts = Math.max(1, Number(options.maxAttempts || Number.MAX_SAFE_INTEGER));
  const wait = typeof options.delay === "function" ? options.delay : delay;
  const startedAt = Date.now();
  const attempts = [];
  let lastState = null;
  let lastError = "";

  while (attempts.length < maxAttempts && Date.now() - startedAt <= timeoutMs) {
    const attempt = {
      attempt: attempts.length + 1,
      elapsedMs: Date.now() - startedAt,
      status: "not-ready",
    };
    try {
      const state = await withTimeout(
        miniProgram.evaluate(function readJsBradgeAutomatorBoundaryState() {
          const root = typeof globalThis !== "undefined" ? globalThis : this;
          return {
            runtimeLogSession: String(root.__jsbradgeRuntimeLogSession || ""),
            runtimeLogEndpoint: String(root.__jsbradgeRuntimeLogEndpoint || ""),
            runtimeLogsInitialized: Array.isArray(root.__jsbradgeRuntimeLogs),
            runtimeEvidenceChannelInstalled: Array.isArray(root.__jsbradgeRuntimeEvidence),
            hasWechatHost: Boolean(root.wx),
            hasGameProfile: Boolean(root.__jsbradgeMiniGameProfile),
          };
        }),
        rpcTimeoutMs,
        "微信 automator App.callFunction 在等待 JSVM 就绪时超时。",
      );
      lastState = state && typeof state === "object" ? state : null;
      attempt.state = lastState;
      const sessionMatches = String(lastState && lastState.runtimeLogSession || "") === expectedSession;
      const endpointMatches = String(lastState && lastState.runtimeLogEndpoint || "") === expectedEndpoint;
      if (
        lastState &&
        lastState.runtimeLogsInitialized === true &&
        lastState.runtimeEvidenceChannelInstalled === true &&
        sessionMatches &&
        endpointMatches
      ) {
        attempt.status = "ready";
        attempts.push(attempt);
        if (typeof options.onAttempt === "function") options.onAttempt(attempt);
        return {
          status: "ready",
          attemptCount: attempts.length,
          elapsedMs: Date.now() - startedAt,
          state: lastState,
          attempts,
        };
      }
    } catch (error) {
      lastError = error && error.message ? error.message : String(error);
      attempt.error = lastError;
      if (options.appid && expectedSession && Array.isArray(options.logs) && options.seenLogs) {
        collectPersistentRuntimeLogs(options.appid, expectedSession, options.logs, options.seenLogs);
      }
      if (Array.isArray(options.logs) && options.logs.length > 0 && expectedSession) {
        miniProgram.__jsbradgeEvaluateUnsupported = true;
        attempt.status = "ready-via-session-log-channel";
        attempts.push(attempt);
        if (typeof options.onAttempt === "function") options.onAttempt(attempt);
        return {
          status: "ready",
          transport: "session-log-channel",
          attemptCount: attempts.length,
          elapsedMs: Date.now() - startedAt,
          state: {
            runtimeLogSession: expectedSession,
            runtimeLogEndpoint: expectedEndpoint,
            runtimeLogsInitialized: true,
            runtimeEvidenceChannelInstalled: true,
            observedLogCount: options.logs.length,
          },
          attempts,
        };
      }
    }
    attempts.push(attempt);
    if (typeof options.onAttempt === "function") options.onAttempt(attempt);
    if (attempts.length < maxAttempts && Date.now() - startedAt <= timeoutMs) {
      await wait(pollIntervalMs);
    }
  }

  throw new Error(
    `微信 automator App 域未在有界窗口内进入当前采集 session：` +
      `expectedSession=${expectedSession || "<empty>"} actualSession=${String(lastState && lastState.runtimeLogSession || "<unavailable>")}，` +
      `expectedEndpoint=${expectedEndpoint || "<empty>"} actualEndpoint=${String(lastState && lastState.runtimeLogEndpoint || "<unavailable>")}，` +
      `attempts=${attempts.length} lastError=${lastError || "none"}。`,
  );
}

async function collectRuntimeSnapshot(miniProgram, logs, seenLogs, expectedSession = "") {
  const state = await readRuntimeState(miniProgram);
  if (expectedSession && state?.runtimeLogSession !== expectedSession) {
    return state;
  }
  const runtimeLogs = Array.isArray(state.logs) ? state.logs : [];
  for (const entry of runtimeLogs) {
    pushLog(logs, seenLogs, entry, "runtime-buffer");
  }
  collectRuntimeEvidenceEntries(state.evidence, logs, seenLogs, "runtime-evidence-buffer");
  return state;
}

function collectPersistentRuntimeLogs(appid, session, logs, seenLogs) {
  const files = findPersistentRuntimeLogFiles(appid, session);
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file.filePath, "utf8"));
      if (!parsed || parsed.session !== session) {
        continue;
      }
      const persistedLogs = Array.isArray(parsed.logs) ? parsed.logs : [];
      for (const entry of persistedLogs) {
        pushLog(logs, seenLogs, entry, "persistent-runtime-log");
      }
      collectRuntimeEvidenceEntries(parsed.evidence, logs, seenLogs, "persistent-runtime-evidence");
    } catch (error) {
      pushLog(
        logs,
        seenLogs,
        {
          level: "warn",
          source: "persistent-runtime-log-read-failed",
          detail: {
            filePath: file.filePath,
            error: error && error.message ? error.message : String(error),
          },
          timestamp: Date.now(),
        },
        "persistent-runtime-log",
      );
    }
  }
}

function findPersistentRuntimeLogFiles(appid, session) {
  const localAppData = process.env.LOCALAPPDATA || "";
  if (!localAppData || !session) {
    return [];
  }
  const filename = `jsbradge-runtime-log-${session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80)}.json`;
  const roots = [
    path.join(localAppData, "微信开发者工具", "User Data"),
    path.join(localAppData, "微信web开发者工具", "User Data"),
  ];
  const result = [];
  for (const rootDir of roots) {
    const simulatorRoot = path.join(rootDir);
    collectPersistentRuntimeLogFiles(simulatorRoot, appid, filename, result, 0);
  }
  return result
    .map(filePath => {
      try {
        return {
          filePath,
          mtimeMs: fs.statSync(filePath).mtimeMs,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function collectPersistentRuntimeLogFiles(dir, appid, filename, result, depth) {
  if (!dir || depth > 8 || !fs.existsSync(dir)) {
    return;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        depth < 3 ||
        /WeappSimulator|WeappFileSystem|usr|^[a-zA-Z0-9_-]+$/.test(entry.name) ||
        entry.name === appid
      ) {
        collectPersistentRuntimeLogFiles(fullPath, appid, filename, result, depth + 1);
      }
      continue;
    }
    if (entry.name === filename && fullPath.includes(appid)) {
      result.push(fullPath);
    }
  }
}

async function readRuntimeState(miniProgram) {
  if (!miniProgram) {
    return null;
  }
  if (miniProgram.__jsbradgeEvaluateUnsupported === true) {
    return {
      evaluateSkipped: "automator-app-callfunction-unavailable-in-minigame",
    };
  }
  try {
    return await withTimeout(
      miniProgram.evaluate(function readJsBradgeRuntimeState() {
        const root = typeof globalThis !== "undefined" ? globalThis : this;
        const inputProbeState = findJsBradgeInputProbeState(root);
        return {
          runtimeLogSession: String(root.__jsbradgeRuntimeLogSession || ""),
          logs: Array.isArray(root.__jsbradgeRuntimeLogs) ? root.__jsbradgeRuntimeLogs.slice(-200) : [],
          evidence: Array.isArray(root.__jsbradgeRuntimeEvidence) ? root.__jsbradgeRuntimeEvidence.slice(-8) : [],
          hasAdapter: Boolean(root.__jsbradgeWechatGodotAdapter),
          hasCreateCanvas: typeof root.__jsbradgeCreateCanvas === "function",
          hasEngine: typeof root.Engine === "function",
          hasGodotEngine: Boolean(root.__jsbradgeGodotEngine),
          hasStartPromise: Boolean(root.__jsbradgeGodotStartPromise),
          hasTypedAbiV2Module: Boolean(
            root.__jsbradgeGodotWasmModule &&
              typeof root.__jsbradgeGodotWasmModule.jsbradge_typed_abi_version === "function",
          ),
          inputProbe: typeof inputProbeState === "function" ? inputProbeState() : null,
          typedAbiV2Contract: root.__jsbradgeTypedAbiV2Contract || null,
          visualBridgeDemo: root.__jsbradgeVisualBridgeDemo || null,
        };

        function findJsBradgeInputProbeState(root) {
          const candidates = [];
          addCandidate(root);
          addCandidate(readValue(root, "globalThis"));
          addCandidate(readValue(root, "window"));
          addCandidate(readValue(root, "self"));
          addCandidate(readValue(root, "GameGlobal"));
          addCandidate(readValue(root, "wx"));
          addCandidate(readValue(root, "console"));
          if (typeof globalThis !== "undefined") {
            addCandidate(globalThis);
          }
          if (typeof window !== "undefined") {
            addCandidate(window);
          }
          if (typeof self !== "undefined") {
            addCandidate(self);
          }
          if (typeof GameGlobal !== "undefined") {
            addCandidate(GameGlobal);
          }
          if (typeof wx !== "undefined") {
            addCandidate(wx);
          }
          if (typeof console !== "undefined") {
            addCandidate(console);
          }
          for (const candidate of candidates) {
            const probe = readValue(candidate, "__jsbradgeInputProbeState");
            if (typeof probe === "function") {
              return probe;
            }
            const adapter = readValue(candidate, "__jsbradgeWechatGodotAdapter");
            const adapterProbe = readValue(adapter, "getInputProbeState");
            if (typeof adapterProbe === "function") {
              return adapterProbe;
            }
          }
          return null;

          function addCandidate(value) {
            if (!value || (typeof value !== "object" && typeof value !== "function")) {
              return;
            }
            if (candidates.indexOf(value) < 0) {
              candidates.push(value);
            }
          }

          function readValue(target, name) {
            try {
              return target && target[name];
            } catch (error) {
              return undefined;
            }
          }
        }
      }),
      Number(process.env.WECHAT_AUTOMATOR_RPC_TIMEOUT_MS || 15000),
      "Timed out evaluating JsBradge runtime state through WeChat automator.",
    );
  } catch (error) {
    return {
      evaluateError: error && error.message ? error.message : String(error),
    };
  }
}

function collectDevToolsLocalSnapshot(cliPath, appid) {
  return {
    timestamp: new Date().toISOString(),
    userDataRoots: resolveDevToolsUserDataRoots(cliPath),
    defaultUserDataDirs: resolveDevToolsDefaultUserDataDirs(cliPath),
    expectedProjectPortFiles: resolveDevToolsExpectedProjectPortFiles(),
    portFiles: collectDevToolsPortFileSnapshot(cliPath, appid),
    settings: collectDevToolsSettingsSnapshots(cliPath),
    projectConfig: readProjectConfigSummary(),
    projectCache: collectDevToolsProjectCacheSnapshot(cliPath, packageDir, appid),
    processes: collectDevToolsProcessSnapshot(cliPath),
  };
}

async function collectDevToolsDiagnostics(cliPath, appid, label) {
  const snapshot = collectDevToolsLocalSnapshot(cliPath, appid);
  const idePorts = uniqueNumbers(
    snapshot.portFiles
      .filter(file => file.filename === ".ide" && file.port)
      .map(file => file.port),
  );
  const projectPorts = uniqueNumbers(
    snapshot.portFiles
      .filter(file => file.port && file.filename !== ".ide" && file.filename !== ".ide-status" && file.filename !== ".cli")
      .map(file => file.port),
  );
  const diagnostics = {
    label,
    ...snapshot,
    idePorts,
    projectPorts,
    ideProbes: [],
    projectPortProbes: [],
  };

  for (const port of idePorts) {
    diagnostics.ideProbes.push(await probeDevToolsIdeServer(port));
  }
  for (const port of projectPorts.slice(0, 12)) {
    diagnostics.projectPortProbes.push(await probeRawDevToolsPort(port));
  }
  return diagnostics;
}

function collectDevToolsPortFileSnapshot(cliPath, appid) {
  const files = [];
  for (const defaultUserDataDir of resolveDevToolsDefaultUserDataDirs(cliPath)) {
    if (!fs.existsSync(defaultUserDataDir)) {
      files.push({
        defaultUserDataDir,
        exists: false,
      });
      continue;
    }
    for (const entry of fs.readdirSync(defaultUserDataDir, { withFileTypes: true })) {
      if (!entry.isFile() || (!entry.name.startsWith(".ide") && entry.name !== ".cli")) {
        continue;
      }
      const filePath = path.join(defaultUserDataDir, entry.name);
      let value = "";
      let stat = null;
      try {
        value = fs.readFileSync(filePath, "utf8").trim();
        stat = fs.statSync(filePath);
      } catch {
        // Keep collecting other files.
      }
      files.push({
        defaultUserDataDir,
        filename: entry.name,
        filePath,
        value,
        port: readPortNumber(value),
        isCurrentAppid: Boolean(appid && entry.name.startsWith(`.ide-${appid}-`)),
        isJsBradge: /jsbradge/i.test(entry.name),
        mtimeMs: stat ? stat.mtimeMs : null,
      });
    }
  }
  return files.sort((a, b) => String(a.filePath || "").localeCompare(String(b.filePath || "")));
}

function resolveDevToolsExpectedProjectPortFiles() {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
    const appid = String(config.appid || "").trim();
    const projectname = String(config.projectname || "").trim();
    return appid && projectname ? [`.ide-${appid}-${projectname}`] : [];
  } catch (error) {
    return [{
      error: error && error.message ? error.message : String(error),
    }];
  }
}

function readProjectConfigSummary() {
  const configPath = path.join(packageDir, "project.config.json");
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return {
      configPath,
      appid: config.appid || null,
      projectname: config.projectname || null,
      compileType: config.compileType || null,
      miniprogramRoot: Object.prototype.hasOwnProperty.call(config, "miniprogramRoot") ? config.miniprogramRoot : null,
      libVersion: config.libVersion || null,
      setting: config.setting
        ? {
            postcss: config.setting.postcss,
            minified: config.setting.minified,
            minifyWXSS: config.setting.minifyWXSS,
            useMultiFrameRuntime: config.setting.useMultiFrameRuntime,
            useApiHook: config.setting.useApiHook,
            useApiHostProcess: config.setting.useApiHostProcess,
            useIsolateContext: config.setting.useIsolateContext,
            userConfirmedUseIsolateContext: config.setting.userConfirmedUseIsolateContext,
            ignoreDevUnusedFiles: config.setting.ignoreDevUnusedFiles,
          }
        : null,
      packOptions: config.packOptions || null,
    };
  } catch (error) {
    return {
      configPath,
      error: error && error.message ? error.message : String(error),
    };
  }
}

function collectDevToolsProjectCacheSnapshot(cliPath, projectPath, appid) {
  const normalizedProjectPath = normalizeCacheProjectPath(projectPath);
  const matches = [];
  const visited = new Set();
  for (const userDataRoot of resolveDevToolsUserDataRoots(cliPath)) {
    const localDataDir = path.join(userDataRoot, "WeappLocalData");
    if (!fs.existsSync(localDataDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(localDataDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^localstorage_.*\.json$/i.test(entry.name)) {
        continue;
      }
      const filePath = path.join(localDataDir, entry.name);
      if (visited.has(filePath)) {
        continue;
      }
      visited.add(filePath);
      let parsed = null;
      try {
        parsed = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
      } catch {
        continue;
      }
      const fileMatches = [];
      collectDevToolsProjectCacheMatches(parsed, {
        fileMatches,
        appid,
        normalizedProjectPath,
        pathStack: [],
      });
      if (fileMatches.length > 0) {
        matches.push({
          userDataRoot,
          filePath,
          matchCount: fileMatches.length,
          matches: fileMatches.slice(0, 20),
        });
      }
    }
  }
  return {
    projectPath,
    normalizedProjectPath,
    matchFileCount: matches.length,
    matches,
  };
}

function collectDevToolsProjectCacheMatches(value, context) {
  if (!value || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectDevToolsProjectCacheMatches(item, {
        ...context,
        pathStack: context.pathStack.concat(`[${index}]`),
      });
    });
    return;
  }

  if (isInterestingDevToolsProjectCacheRecord(value, context.normalizedProjectPath, context.appid)) {
    context.fileMatches.push(summarizeDevToolsProjectCacheRecord(value, context.pathStack.join(".")));
  }

  for (const key of Object.keys(value)) {
    const child = value[key];
    if (!child || typeof child !== "object") {
      continue;
    }
    if (normalizeCacheProjectPath(key) === context.normalizedProjectPath) {
      context.fileMatches.push(summarizeDevToolsProjectCacheRecord(child, context.pathStack.concat(key).join("."), key));
    }
    collectDevToolsProjectCacheMatches(child, {
      ...context,
      pathStack: context.pathStack.concat(key),
    });
  }
}

function isInterestingDevToolsProjectCacheRecord(value, normalizedProjectPath, appid) {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (isDevToolsProjectCacheRecord(value, normalizedProjectPath)) {
    return true;
  }
  const text = JSON.stringify(pickDevToolsProjectCacheFields(value)).toLowerCase();
  return Boolean(
    (appid && text.includes(String(appid).toLowerCase())) ||
      text.includes(normalizedProjectPath) ||
      text.includes("jsbradge"),
  );
}

function summarizeDevToolsProjectCacheRecord(value, jsonPath, keyPath = "") {
  const runtimeAttr = value && value.runtimeAttr && typeof value.runtimeAttr === "object" ? value.runtimeAttr : null;
  const attr = value && value.attr && typeof value.attr === "object" ? value.attr : null;
  const setting = value && value.setting && typeof value.setting === "object" ? value.setting : null;
  return {
    jsonPath,
    keyPath,
    fields: pickDevToolsProjectCacheFields(value),
    setting: setting
      ? {
          libVersion: value.libVersion || null,
          useMultiFrameRuntime: setting.useMultiFrameRuntime,
          useApiHook: setting.useApiHook,
          useApiHostProcess: setting.useApiHostProcess,
          useIsolateContext: setting.useIsolateContext,
          ignoreDevUnusedFiles: setting.ignoreDevUnusedFiles,
        }
      : null,
    runtimeAttr: runtimeAttr
      ? {
          appid: runtimeAttr.appid || null,
          gameApp: runtimeAttr.gameApp,
          appName: runtimeAttr.appName || null,
          minPublicLibVersion: runtimeAttr.minPublicLibVersion || null,
        }
      : null,
    attr: attr
      ? {
          appid: attr.appid || null,
          gameApp: attr.gameApp,
          appName: attr.appName || null,
          minPublicLibVersion: attr.minPublicLibVersion || null,
        }
      : null,
  };
}

function pickDevToolsProjectCacheFields(value) {
  if (!value || typeof value !== "object") {
    return {};
  }
  return {
    projectid: value.projectid || value.projectId || null,
    projectpath: value.projectpath || value.projectPath || value.project || null,
    appid: value.appid || value.appId || null,
    projectname: value.projectname || value.projectName || null,
    compileType: value.compileType || null,
    isTrusted: value.isTrusted,
    trust: value.trust,
    plainTextEditProject: value.plainTextEditProject,
    isMiniCode: value.isMiniCode,
    isGame: value.isGame,
    isGameTourist: value.isGameTourist,
  };
}

function collectDevToolsSettingsSnapshots(cliPath) {
  const snapshots = [];
  for (const userDataRoot of resolveDevToolsUserDataRoots(cliPath)) {
    const settingsPath = findDevToolsSettingsPath(userDataRoot);
    if (!settingsPath) {
      snapshots.push({
        userDataRoot,
        settingsPath: "",
        found: false,
      });
      continue;
    }
    try {
      const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8").replace(/^\uFEFF/, ""));
      snapshots.push({
        userDataRoot,
        settingsPath,
        found: true,
        security: settings.security || null,
        general: settings.general
          ? {
              enableGPU: settings.general.enableGPU,
              loadEditorWhenLaunch: settings.general.loadEditorWhenLaunch,
              loadDevtoolsWhenLaunch: settings.general.loadDevtoolsWhenLaunch,
              whenProjectOpenAutoCompile: settings.general.whenProjectOpenAutoCompile,
            }
          : null,
      });
    } catch (error) {
      snapshots.push({
        userDataRoot,
        settingsPath,
        found: true,
        error: error && error.message ? error.message : String(error),
      });
    }
  }
  return snapshots;
}

function collectDevToolsProcessSnapshot(cliPath) {
  const devtoolsRoot = cliPath ? path.dirname(cliPath) : "";
  const command = [
    `$devtoolsRoot = ${quotePowerShellString(devtoolsRoot)}`,
    "$items = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {",
    "  try {",
    "    $_.Name -eq 'wechatdevtools.exe' -or",
    "      $_.Name -eq 'wxfilewatcher_x64.exe' -or",
    "      ($_.Name -eq 'WeChatAppEx.exe' -and $_.ExecutablePath -and $_.ExecutablePath -like '*RadiumWMPF*') -or",
    "      ($devtoolsRoot -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($devtoolsRoot, [System.StringComparison]::OrdinalIgnoreCase))",
    "  } catch {",
    "    $false",
    "  }",
    "} | Select-Object @{Name='ProcessName';Expression={$_.Name}}, @{Name='Id';Expression={$_.ProcessId}}, @{Name='Path';Expression={$_.ExecutablePath}}, CommandLine",
    "if ($items) { $items | ConvertTo-Json -Compress }",
  ].join("\n");
  const result = childProcess.spawnSync("powershell.exe", ["-NoProfile", "-Command", command], {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 30000,
    windowsHide: true,
  });
  if (result.error) {
    return {
      error: result.error.message,
    };
  }
  const output = String(result.stdout || "").trim();
  if (!output) {
    return {
      processes: [],
      stderr: String(result.stderr || "").trim(),
    };
  }
  try {
    const parsed = JSON.parse(output);
    return {
      processes: Array.isArray(parsed) ? parsed : [parsed],
      stderr: String(result.stderr || "").trim(),
    };
  } catch (error) {
    return {
      parseError: error && error.message ? error.message : String(error),
      stdout: output,
      stderr: String(result.stderr || "").trim(),
    };
  }
}

async function probeDevToolsIdeServer(port) {
  const routes = [
    { name: "status", method: "GET", path: "/status" },
    { name: "runtime-info", method: "GET", path: "/session/1/wechatdevtools/getruntimeinfo" },
    {
      name: "project-current",
      method: "POST",
      path: "/session/1/wechatdevtools/getstorestate",
      body: { path: ["project", "current"] },
    },
    {
      name: "project-current-path",
      method: "POST",
      path: "/session/1/wechatdevtools/getstorestate",
      body: { path: ["project", "current", "projectpath"] },
    },
    { name: "compile", method: "POST", path: "/session/1/wechatdevtools/compile", body: {} },
    { name: "appservice-data", method: "GET", path: "/session/1/wechatdevtools/appservice/data" },
    { name: "appservice-pagestack", method: "GET", path: "/session/1/wechatdevtools/appservice/pagestack" },
  ];
  const probe = {
    port,
    routes: [],
  };
  for (const route of routes) {
    const result = await requestDevToolsHttp(port, route);
    probe.routes.push(result);
    if (/open project failed|project window failed to notify cli port/i.test(JSON.stringify(result.body || result.error || result))) {
      break;
    }
  }
  return probe;
}

async function probeRawDevToolsPort(port) {
  return {
    port,
    status: await requestDevToolsHttp(port, { name: "status", method: "GET", path: "/status" }),
  };
}

function findDevToolsProjectWindowRouteIssue(diagnostics) {
  if (!diagnostics || !Array.isArray(diagnostics.ideProbes)) {
    return "";
  }
  const messages = [];
  for (const probe of diagnostics.ideProbes) {
    for (const route of probe.routes || []) {
      const text = JSON.stringify(route.body || route.error || route);
      if (/open project failed|project window failed to notify cli port|POST:\/session\/\d+\/wechatdevtools/i.test(text)) {
        messages.push(`port ${probe.port} ${route.name}: ${extractDiagnosticMessage(route)}`);
      }
    }
  }
  return messages[0] || "";
}

function extractDiagnosticMessage(route) {
  const body = route && route.body;
  if (body && body.value && body.value.message) {
    return body.value.message;
  }
  if (body && body.message) {
    return body.message;
  }
  if (route && route.error) {
    return route.error;
  }
  return JSON.stringify(body || route).slice(0, 500);
}

function requestDevToolsHttp(port, route) {
  const timeoutMs = Number(process.env.WECHAT_DEVTOOLS_HTTP_PROBE_TIMEOUT_MS || 13000);
  const startedAt = Date.now();
  const requestBody = route.body === undefined ? null : JSON.stringify(route.body);
  return new Promise(resolve => {
    const request = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: route.path,
        method: route.method,
        headers: requestBody
          ? {
              "content-type": "application/json",
              "content-length": Buffer.byteLength(requestBody),
            }
          : {},
      },
      response => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", chunk => {
          body += chunk;
          if (body.length > 1024 * 1024) {
            request.destroy(new Error("DevTools HTTP probe response exceeded 1MB."));
          }
        });
        response.on("end", () => {
          resolve({
            name: route.name,
            method: route.method,
            path: route.path,
            statusCode: response.statusCode,
            durationMs: Date.now() - startedAt,
            body: parseHttpProbeBody(body),
          });
        });
      },
    );
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`DevTools HTTP probe timed out after ${timeoutMs}ms.`));
    });
    request.on("error", error => {
      resolve({
        name: route.name,
        method: route.method,
        path: route.path,
        durationMs: Date.now() - startedAt,
        error: error && error.message ? error.message : String(error),
      });
    });
    if (requestBody) {
      request.write(requestBody);
    }
    request.end();
  });
}

function parseHttpProbeBody(body) {
  const text = String(body || "");
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, 2000);
  }
}

function readPortNumber(value) {
  const number = Number(String(value || "").trim());
  return Number.isInteger(number) && number > 0 && number < 65536 ? number : null;
}

function uniqueNumbers(values) {
  return Array.from(new Set(values.filter(value => Number.isInteger(value)))).sort((a, b) => a - b);
}

async function waitForRuntimeLog(readLogs, predicate, timeoutMs, options = {}) {
  const startedAt = Date.now();
  const stallIntervalMs = Number(process.env.WECHAT_ZERO_LOG_RETRIGGER_INTERVAL_MS || 30000);
  let nextNoRuntimeSignalTriggerAt = Date.now() + stallIntervalMs;
  while (Date.now() - startedAt <= timeoutMs) {
    const logs = await readLogs();
    if (logs.some(predicate)) {
      return;
    }
    const fatalLogs = logs.filter(isFatalRuntimeLog);
    if (
      fatalLogs.some(entry =>
        ["game-boot-error", "godot-start-failed", "typed-abi-v2-contract-failed", "automator.exception"].includes(
          entry.source,
        ),
      )
    ) {
      throw new Error(`Fatal simulator runtime error before expected smoke log. See ${outputPath}`);
    }
    if (
      !hasRuntimeSignalLog(logs) &&
      typeof options.onZeroLogStall === "function" &&
      Date.now() >= nextNoRuntimeSignalTriggerAt
    ) {
      await options.onZeroLogStall({
        elapsedMs: Date.now() - startedAt,
      });
      nextNoRuntimeSignalTriggerAt = Date.now() + stallIntervalMs;
    }
    await delay(500);
  }
  const logs = await readLogs();
  throw new Error(`Timed out waiting for simulator runtime log. Received ${logs.length} log(s). See ${outputPath}`);
}

function shouldRestartDevToolsAutomation(logSignals, elapsedMs, restartCount, projectWindowIssue) {
  const maxRestarts = Math.max(0, Number(process.env.WECHAT_DEVTOOLS_RUNTIME_RESTARTS || 1));
  if (restartCount >= maxRestarts) {
    return false;
  }
  if (projectWindowIssue) {
    const routeRestartAfterMs = Math.max(0, Number(process.env.WECHAT_DEVTOOLS_RESTART_ON_PROJECT_WINDOW_MS || 30000));
    return elapsedMs >= routeRestartAfterMs;
  }
  const restartAfterMs = Math.max(0, Number(process.env.WECHAT_DEVTOOLS_RESTART_ON_CLIENT_MISSING_MS || 150000));
  if (elapsedMs < restartAfterMs) {
    return false;
  }
  const totals = (logSignals && logSignals.totals) || {};
  return (
    Number(totals.clientWindowStart || 0) === 0 &&
    Number(totals.cliStartDevWindow || 0) === 0 &&
    Number(totals.compileSuccess || 0) === 0
  );
}

function hasRuntimeSignalLog(logs) {
  return logs.some(entry => {
    if (!entry) {
      return false;
    }
    if (entry.transport === "runtime-buffer" || entry.transport === "http-runtime-log") {
      return true;
    }
    if (entry.transport === "automator-console" || entry.transport === "automator-exception") {
      return true;
    }
    return /game-entry|adapter-|godot-|engine-|typed-abi-|wx\.onError|wx\.onUnhandledRejection/i.test(String(entry.source || ""));
  });
}

function pushLog(logs, seenLogs, entry, transport) {
  const normalized = {
    level: entry && entry.level ? String(entry.level) : "info",
    source: entry && entry.source ? String(entry.source) : transport,
    detail: normalizeDetail(entry && Object.prototype.hasOwnProperty.call(entry, "detail") ? entry.detail : entry),
    timestamp: Number(entry && entry.timestamp) || Date.now(),
    transport,
  };
  const key = `${normalized.source}|${normalized.timestamp}|${JSON.stringify(normalized.detail)}`;
  if (seenLogs.has(key)) {
    return;
  }
  seenLogs.add(key);
  logs.push(normalized);
}

function collectRuntimeEvidenceEntries(entries, logs, seenLogs, transport) {
  const result = collectNormalizedRuntimeEvidenceEntries(entries, logs, seenLogs, transport);
  for (const rejected of result.rejected) {
    pushLog(logs, seenLogs, {
      level: "warn",
      source: "runtime-evidence-rejected",
      detail: {
        error: rejected.error,
        channel: rejected.entry && rejected.entry.channel,
        schemaVersion: rejected.entry && rejected.entry.schemaVersion,
        kind: rejected.entry && rejected.entry.kind,
      },
      timestamp: Date.now(),
    }, transport || "runtime-evidence");
  }
  return result;
}

function pushRuntimeEvidence(logs, seenLogs, entry, transport) {
  return collectRuntimeEvidenceEntries([entry], logs, seenLogs, transport).accepted === 1;
}

function inferAutomatorLogLevel(entry) {
  const text = JSON.stringify(entry || {});
  if (/error|exception|TypeError|ReferenceError|SyntaxError|Cannot set property|failed/i.test(text)) {
    return "error";
  }
  if (/warn|warning/i.test(text)) {
    return "warn";
  }
  return "info";
}

function isAbortRuntimeRejectionLog(entry) {
  if (!entry) {
    return false;
  }
  const text = JSON.stringify(entry);
  return /wx\.onUnhandledRejection\.abort|AbortError|MiniProgramError|aborted a request/i.test(text);
}

function isFatalRuntimeLog(entry) {
  if (!entry) {
    return false;
  }
  const text = JSON.stringify(entry);
  if (entry.level === "error") {
    return /TypeError|ReferenceError|RangeError|SyntaxError|Unhandled|Cannot set property|game-boot-error|godot-start-failed|typed-abi-v2-contract-failed|Godot start failed|wx\.onError|automator\.exception/i.test(
      text,
    );
  }
  return /game-boot-error|godot-start-failed|typed-abi-v2-contract-failed|automator\.exception/i.test(text);
}

async function closeMiniProgram(miniProgram, cliPath) {
  if (process.env.WECHAT_DEVTOOLS_KEEP_APP_OPEN === "1") {
    return;
  }
  try {
    await withTimeout(
      miniProgram.send("App.exit"),
      Number(process.env.WECHAT_AUTOMATOR_CLOSE_TIMEOUT_MS || 15000),
      "Timed out closing WeChat automator session.",
    );
  } catch {
    // Keep the original failure as the actionable signal.
  }
  disconnectMiniProgram(miniProgram);
  if (process.env.WECHAT_DEVTOOLS_KEEP_OPEN === "1") {
    return;
  }
  try {
    runCli(cliPath, ["quit", "--lang", "zh"], { timeoutMs: 120000 });
  } catch {
    // Fall through to deterministic process cleanup below.
  }
  stopDevToolsProcesses(cliPath);
}

function triggerDevToolsProjectCompile(result, reason) {
  const entries = [];
  for (const relativePath of ["project.config.json", "game.js"]) {
    const filePath = path.join(packageDir, relativePath);
    if (!fs.existsSync(filePath)) {
      entries.push({ reason, relativePath, status: "missing" });
      continue;
    }
    const before = fs.statSync(filePath);
    try {
      const nonce = `${Date.now()}-${reason}`;
      if (relativePath === "project.config.json") {
        writeProjectConfigCompileNonce(filePath, nonce);
      } else {
        writeGameJsCompileNonce(filePath, nonce);
      }
      const after = fs.statSync(filePath);
      entries.push({
        reason,
        relativePath,
        status: "content-updated",
        nonce,
        beforeMtimeMs: before.mtimeMs,
        afterMtimeMs: after.mtimeMs,
      });
    } catch (error) {
      entries.push({
        reason,
        relativePath,
        status: "failed",
        error: error && error.message ? error.message : String(error),
      });
    }
  }
  result.compileTriggers = Array.isArray(result.compileTriggers) ? result.compileTriggers.concat(entries) : entries;
  return entries;
}

function writeProjectConfigCompileNonce(filePath, nonce) {
  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  config.condition = config.condition && typeof config.condition === "object" ? config.condition : {};
  config.condition.__jsbradgeRuntimeSmokeCompileNonce = nonce;
  fs.writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function writeGameJsCompileNonce(filePath, nonce) {
  const marker = `\n/* jsbradge-runtime-smoke-compile-nonce:${nonce} */\n`;
  const source = fs.readFileSync(filePath, "utf8").replace(
    /\n\/\* jsbradge-runtime-smoke-compile-nonce:[\s\S]*?\*\/\s*$/m,
    "",
  );
  fs.writeFileSync(filePath, `${source.trimEnd()}${marker}`, "utf8");
}

function disconnectMiniProgram(miniProgram) {
  const connection = miniProgram && miniProgram.connection;
  if (!connection) {
    return;
  }
  try {
    if (connection.callbacks && typeof connection.callbacks.clear === "function") {
      connection.callbacks.clear();
    }
  } catch {
    // Best-effort cleanup for miniprogram-automator internals.
  }
  try {
    if (connection.transport && connection.onClose) {
      connection.transport.removeListener("close", connection.onClose);
    }
  } catch {
    // The transport shape is not part of the public automator API.
  }
  try {
    connection.dispose();
  } catch {
    // Closing DevTools through the CLI below is the authoritative shutdown.
  }
}

function stopDevToolsProcesses(cliPath) {
  const devtoolsRoot = cliPath ? path.dirname(cliPath) : "";
  const devtoolsRootLiteral = quotePowerShellString(devtoolsRoot);
  childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      [
        `$devtoolsRoot = ${devtoolsRootLiteral}`,
        "Get-Process -ErrorAction SilentlyContinue | Where-Object {",
        "  try {",
        "    $_.ProcessName -eq 'wechatdevtools' -or",
        "      $_.ProcessName -eq 'wxfilewatcher_x64' -or",
        "      ($_.ProcessName -eq 'WeChatAppEx' -and $_.Path -and $_.Path -like '*RadiumWMPF*') -or",
        "      ($devtoolsRoot -and $_.Path -and $_.Path.StartsWith($devtoolsRoot, [System.StringComparison]::OrdinalIgnoreCase))",
        "  } catch {",
        "    $false",
        "  }",
        "} | Stop-Process -Force",
      ].join("\n"),
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: "ignore",
      timeout: 30000,
      windowsHide: true,
    },
  );
}

function resetDevToolsPortFiles(cliPath) {
  const removed = [];
  for (const defaultUserDataDir of resolveDevToolsDefaultUserDataDirs(cliPath)) {
    fs.mkdirSync(defaultUserDataDir, { recursive: true });
    for (const filename of [".ide", ".cli"]) {
      removePortFile(defaultUserDataDir, filename, removed);
    }
    for (const filename of resolveDevToolsProjectPortFilenames(defaultUserDataDir)) {
      removePortFile(defaultUserDataDir, filename, removed);
    }
    fs.writeFileSync(path.join(defaultUserDataDir, ".ide-status"), "On", "utf8");
  }
  return removed;
}

function resolveDevToolsProjectPortFilenames(defaultUserDataDir) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
    const appid = String(config.appid || "").trim();
    const projectname = String(config.projectname || "").trim();
    if (!appid || !projectname) {
      return [];
    }
    const exact = `.ide-${appid}-${projectname}`;
    const names = new Set([exact]);
    for (const entry of fs.readdirSync(defaultUserDataDir, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        entry.name.startsWith(".ide-") &&
        (entry.name.startsWith(`.ide-${appid}-`) || /jsbradge/i.test(entry.name) || entry.name.endsWith(projectname))
      ) {
        names.add(entry.name);
      }
    }
    return Array.from(names);
  } catch {
    return [];
  }
}

function removePortFile(defaultUserDataDir, filename, removed) {
  const filePath = path.join(defaultUserDataDir, filename);
  const existed = fs.existsSync(filePath);
  fs.rmSync(filePath, { force: true });
  removed.push({
    defaultUserDataDir,
    filename,
    existed,
    existsAfter: fs.existsSync(filePath),
  });
}

function ensureDevToolsAutomationSettings(cliPath) {
  for (const userDataRoot of resolveDevToolsUserDataRoots(cliPath)) {
    const settingsPath = findDevToolsSettingsPath(userDataRoot);
    if (!settingsPath) {
      continue;
    }

    const originalBytes = fs.readFileSync(settingsPath);
    const originalText = originalBytes.toString("utf8").replace(/^\uFEFF/, "");
    let settings = null;
    try {
      settings = JSON.parse(originalText);
    } catch {
      continue;
    }

    const hasBom = originalBytes.length >= 3 && originalBytes[0] === 0xef && originalBytes[1] === 0xbb && originalBytes[2] === 0xbf;
    settings.general = settings.general && typeof settings.general === "object" ? settings.general : {};
    settings.security = settings.security && typeof settings.security === "object" ? settings.security : {};
    settings.general.enableGPU = resolveDevToolsEnableGpu();
    settings.security.enableServicePort = true;
    settings.security.trustWhenAuto = true;
    settings.security.port = Number(settings.security.port) || Number(process.env.WECHAT_DEVTOOLS_SERVICE_PORT || 44982);

    const nextText = JSON.stringify(settings);
    if (!hasBom && nextText === originalText) {
      continue;
    }

    backupDevToolsSettings(settingsPath, originalBytes);
    fs.writeFileSync(settingsPath, nextText, "utf8");
  }
}

function findDevToolsSettingsPath(userDataRoot) {
  const localDataDir = path.join(userDataRoot, "WeappLocalData");
  if (!fs.existsSync(localDataDir)) {
    return "";
  }
  const candidates = fs
    .readdirSync(localDataDir)
    .filter(name => /^localstorage_.*\.json$/i.test(name))
    .map(name => path.join(localDataDir, name));
  for (const candidate of candidates) {
    try {
      const text = fs.readFileSync(candidate, "utf8").replace(/^\uFEFF/, "");
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && parsed.general && parsed.security) {
        return candidate;
      }
    } catch {
      // Keep scanning; DevTools stores unrelated JSON files in the same directory.
    }
  }
  return "";
}

function backupDevToolsSettings(settingsPath, bytes) {
  const backupDir = path.join(outputDir, "wechat-devtools-settings-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const backupPath = path.join(backupDir, `${path.basename(settingsPath)}.${stamp}.bak`);
  fs.writeFileSync(backupPath, bytes);
}

function ensureDevToolsProjectCacheTrusted(cliPath, projectPath, appid) {
  const normalizedProjectPath = normalizeCacheProjectPath(projectPath);
  const projectConfig = readProjectConfigSummary();
  const changes = [];
  for (const userDataRoot of resolveDevToolsUserDataRoots(cliPath)) {
    const localDataDir = path.join(userDataRoot, "WeappLocalData");
    if (!fs.existsSync(localDataDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(localDataDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^localstorage_.*\.json$/i.test(entry.name)) {
        continue;
      }
      const filePath = path.join(localDataDir, entry.name);
      const originalBytes = fs.readFileSync(filePath);
      const originalText = originalBytes.toString("utf8").replace(/^\uFEFF/, "");
      let parsed = null;
      try {
        parsed = JSON.parse(originalText);
      } catch {
        continue;
      }
      const updated = trustDevToolsProjectCacheValue(parsed, normalizedProjectPath, projectPath, appid, projectConfig);
      if (!updated.changed) {
        continue;
      }
      const backupPath = backupDevToolsProjectCache(filePath, originalBytes);
      fs.writeFileSync(filePath, `${JSON.stringify(updated.value)}\n`, "utf8");
      changes.push({
        filePath,
        action: "trusted",
        count: updated.count,
        backupPath,
      });
    }
  }
  return changes.length > 0 ? changes : [{ action: "skipped", reason: "no-current-project-cache-record" }];
}

function trustDevToolsProjectCacheValue(value, normalizedProjectPath, projectPath, appid, projectConfig) {
  if (Array.isArray(value)) {
    let changed = false;
    let count = 0;
    const next = value.map(item => {
      const updated = trustDevToolsProjectCacheValue(item, normalizedProjectPath, projectPath, appid, projectConfig);
      changed = changed || updated.changed;
      count += updated.count;
      return updated.changed ? updated.value : item;
    });
    return { changed, value: next, count };
  }
  if (!value || typeof value !== "object") {
    return { changed: false, value, count: 0 };
  }

  let next = value;
  let changed = false;
  let count = 0;
  if (isDevToolsProjectCacheRecord(value, normalizedProjectPath)) {
    next = normalizeTrustedDevToolsProjectCacheRecord(value, projectPath, appid, projectConfig);
    changed = JSON.stringify(next) !== JSON.stringify(value);
    count += changed ? 1 : 0;
  } else {
    next = { ...value };
  }

  for (const key of Object.keys(next)) {
    const child = next[key];
    if (!child || typeof child !== "object") {
      continue;
    }
    if (normalizeCacheProjectPath(key) === normalizedProjectPath && child && typeof child === "object") {
      const trusted = normalizeTrustedDevToolsProjectCacheRecord(child, projectPath, appid, projectConfig);
      if (JSON.stringify(trusted) !== JSON.stringify(child)) {
        next[key] = trusted;
        changed = true;
        count += 1;
        continue;
      }
    }
    const updated = trustDevToolsProjectCacheValue(child, normalizedProjectPath, projectPath, appid, projectConfig);
    if (updated.changed) {
      next[key] = updated.value;
      changed = true;
      count += updated.count;
    }
  }

  return { changed, value: next, count };
}

function normalizeTrustedDevToolsProjectCacheRecord(record, projectPath, appid, projectConfig) {
  const next = { ...record };
  next.projectid = next.projectid || next.projectId || projectPath;
  next.projectpath = next.projectpath || next.projectPath || projectPath;
  next.projectId = next.projectId || next.projectid;
  next.projectPath = next.projectPath || next.projectpath;
  next.appid = next.appid || next.appId || appid;
  next.appId = next.appId || next.appid;
  next.projectname = next.projectname || next.projectName || projectConfig.projectname || path.basename(projectPath);
  next.projectName = next.projectName || next.projectname;
  next.compileType = "game";
  next.isTrusted = true;
  next.trust = true;
  next.isMiniCode = false;
  next.isGame = true;
  next.isGameTourist = false;
  if (next.attr && typeof next.attr === "object") {
    next.attr = normalizeDevToolsRuntimeAttr(next.attr, appid);
  }
  if (next.runtimeAttr && typeof next.runtimeAttr === "object") {
    next.runtimeAttr = normalizeDevToolsRuntimeAttr(next.runtimeAttr, appid);
  }
  return next;
}

function normalizeDevToolsRuntimeAttr(attr, appid) {
  return {
    ...attr,
    appid: attr.appid || appid,
    gameApp: true,
    isSandbox: attr.isSandbox === undefined ? false : attr.isSandbox,
  };
}

function pruneDevToolsProjectCache(cliPath, projectPath) {
  const normalizedProjectPath = normalizeCacheProjectPath(projectPath);
  const changes = [];
  for (const userDataRoot of resolveDevToolsUserDataRoots(cliPath)) {
    const localDataDir = path.join(userDataRoot, "WeappLocalData");
    if (!fs.existsSync(localDataDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(localDataDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^localstorage_.*\.json$/i.test(entry.name)) {
        continue;
      }
      const filePath = path.join(localDataDir, entry.name);
      const originalBytes = fs.readFileSync(filePath);
      const originalText = originalBytes.toString("utf8").replace(/^\uFEFF/, "");
      let parsed = null;
      try {
        parsed = JSON.parse(originalText);
      } catch {
        continue;
      }
      const pruned = pruneDevToolsProjectCacheValue(parsed, normalizedProjectPath, true);
      if (!pruned.changed) {
        continue;
      }
      const backupPath = backupDevToolsProjectCache(filePath, originalBytes);
      if (pruned.removeSelf) {
        fs.rmSync(filePath, { force: true });
        changes.push({
          filePath,
          action: "deleted",
          backupPath,
        });
      } else {
        fs.writeFileSync(filePath, `${JSON.stringify(pruned.value)}\n`, "utf8");
        changes.push({
          filePath,
          action: "pruned",
          backupPath,
        });
      }
    }
  }
  return changes;
}

function pruneDevToolsProjectCacheValue(value, normalizedProjectPath, isRoot = false) {
  if (Array.isArray(value)) {
    const next = [];
    let changed = false;
    for (const item of value) {
      if (isDevToolsProjectCacheRecord(item, normalizedProjectPath)) {
        changed = true;
        continue;
      }
      const pruned = pruneDevToolsProjectCacheValue(item, normalizedProjectPath, false);
      changed = changed || pruned.changed;
      if (!pruned.removeSelf) {
        next.push(pruned.changed ? pruned.value : item);
      }
    }
    return {
      changed,
      value: next,
      removeSelf: false,
    };
  }

  if (!value || typeof value !== "object") {
    return {
      changed: false,
      value,
      removeSelf: false,
    };
  }

  if (isDevToolsProjectCacheRecord(value, normalizedProjectPath)) {
    return {
      changed: true,
      value: null,
      removeSelf: isRoot,
    };
  }

  const next = { ...value };
  let changed = false;
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (normalizeCacheProjectPath(key) === normalizedProjectPath || isDevToolsProjectCacheRecord(child, normalizedProjectPath)) {
      delete next[key];
      changed = true;
      continue;
    }
    if (child && typeof child === "object") {
      const pruned = pruneDevToolsProjectCacheValue(child, normalizedProjectPath, false);
      if (pruned.changed) {
        changed = true;
        if (pruned.removeSelf) {
          delete next[key];
        } else {
          next[key] = pruned.value;
        }
      }
    }
  }
  return {
    changed,
    value: next,
    removeSelf: false,
  };
}

function isDevToolsProjectCacheRecord(value, normalizedProjectPath) {
  if (!value || typeof value !== "object") {
    return false;
  }
  return ["projectid", "projectId", "projectpath", "projectPath", "project"].some(name => {
    try {
      return normalizeCacheProjectPath(value[name]) === normalizedProjectPath;
    } catch {
      return false;
    }
  });
}

function normalizeCacheProjectPath(value) {
  return String(value || "")
    .replace(/\//g, "\\")
    .replace(/\\+$/g, "")
    .toLowerCase();
}

function backupDevToolsProjectCache(filePath, bytes) {
  const backupDir = path.join(outputDir, "wechat-devtools-project-cache-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const backupPath = path.join(backupDir, `${path.basename(filePath)}.${stamp}.bak`);
  fs.writeFileSync(backupPath, bytes);
  return backupPath;
}

function resolveDevToolsDefaultUserDataDirs(cliPath) {
  const dirs = new Set();
  for (const root of resolveDevToolsUserDataRoots(cliPath)) {
    dirs.add(path.join(root, "Default"));
  }
  return Array.from(dirs).filter(Boolean);
}

function resolveDevToolsUserDataRoots(cliPath) {
  const roots = new Set();
  const userDataRoot = resolveDevToolsUserDataRoot(cliPath);
  if (userDataRoot) {
    roots.add(userDataRoot);
  }
  for (const root of discoverDevToolsUserDataRoots()) {
    roots.add(root);
  }
  return Array.from(roots).filter(Boolean);
}

function resolveDevToolsUserDataRoot(cliPath) {
  if (!cliPath) {
    return "";
  }
  const localAppData = process.env.LOCALAPPDATA || "";
  if (!localAppData) {
    return "";
  }
  const devtoolsRoot = path.dirname(cliPath);
  const productHash = crypto.createHash("md5").update(devtoolsRoot).digest("hex");
  return path.join(localAppData, "微信开发者工具", "User Data", productHash);
}

function discoverDevToolsUserDataRoots() {
  const localAppData = process.env.LOCALAPPDATA || "";
  if (!localAppData) {
    return [];
  }
  const roots = [];
  for (const productName of ["微信开发者工具", "微信web开发者工具"]) {
    const userDataDir = path.join(localAppData, productName, "User Data");
    if (!fs.existsSync(userDataDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(userDataDir, { withFileTypes: true })) {
      if (entry.isDirectory() && /^[a-f0-9]{32}$/i.test(entry.name)) {
        roots.push(path.join(userDataDir, entry.name));
      }
    }
  }
  return roots;
}

function quotePowerShellString(value) {
  return `'${String(value || "").replace(/'/g, "''")}'`;
}

function runNodeScript(relativePath, env) {
  const result = childProcess.spawnSync(process.execPath, [path.join(root, relativePath)], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 300000,
    windowsHide: true,
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Node script failed (${result.status}): ${relativePath}`);
  }
}

async function assertRemoteAssetsReachCurrentPackage(env, result) {
  const manifestPath = path.join(packageDir, "jsbradge.package.json");
  const manifest = readJson(manifestPath);
  const remoteAssets = Array.isArray(manifest.assets)
    ? manifest.assets.filter(asset => asset && asset.packaging === "remote")
    : [];
  if (remoteAssets.length === 0) {
    result.remoteAssetFreshness = {
      status: "skipped",
      reason: "no-remote-assets",
    };
    writeResult(result);
    return;
  }

  const checked = [];
  const failures = [];
  for (const asset of remoteAssets) {
    const remoteUrl = String(asset.remoteUrl || "").trim();
    if (!remoteUrl) {
      failures.push({
        target: asset.target,
        reason: "missing-remote-url",
      });
      continue;
    }
    const download = await downloadRemoteAssetBuffer(remoteUrl);
    const actualSha256 = sha256Buffer(download.body);
    const actualSize = download.body.length;
    const expectedSha256 = String(asset.sha256 || "");
    const expectedSize = Number(asset.size || 0);
    const record = {
      target: asset.target,
      remoteUrl,
      statusCode: download.statusCode,
      expectedSize,
      actualSize,
      expectedSha256,
      actualSha256,
    };
    checked.push(record);
    if (download.statusCode !== 200 || expectedSize !== actualSize || expectedSha256 !== actualSha256) {
      failures.push({
        ...record,
        reason: "remote-asset-stale",
      });
    }
  }

  result.remoteAssetFreshness = {
    status: failures.length > 0 ? "failed" : "passed",
    remoteAssetBaseUrl: env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || null,
    checked,
    failures,
  };
  writeResult(result);
  if (failures.length > 0) {
    const first = failures[0];
    throw new Error(
      `remote-asset-stale: ${first.target || "unknown"} 的远程资源与当前微信包 manifest 不一致。` +
        ` expected=${first.expectedSha256 || "unknown"} actual=${first.actualSha256 || "unknown"}。` +
        `请先发布当前 Godot Web 资源到远程目录，再打开微信开发工具。`,
    );
  }
}

function downloadRemoteAssetBuffer(url) {
  const client = String(url).startsWith("https:") ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.get(url, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        downloadRemoteAssetBuffer(new URL(response.headers.location, url).toString()).then(resolve, reject);
        return;
      }
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () =>
        resolve({
          statusCode: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    request.setTimeout(Number(process.env.WECHAT_REMOTE_ASSET_DOWNLOAD_TIMEOUT_MS || 30000), () => {
      request.destroy(new Error(`下载远程资源超时：${url}`));
    });
    request.on("error", reject);
  });
}

function sha256Buffer(buffer) {
  const hash = crypto.createHash("sha256");
  hash.update(buffer);
  return hash.digest("hex");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function runCli(cliPath, args, options = {}) {
  const command = createCommand(cliPath, args);
  const result = childProcess.spawnSync(command.file, command.args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    timeout: options.timeoutMs || 120000,
    windowsHide: false,
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`WeChat DevTools CLI failed (${result.status}): ${command.file} ${command.args.join(" ")}\n${output}`);
  }
  return {
    status: result.status,
    output,
    command: formatCommand(command),
  };
}

function createCommand(cliPath, args) {
  if (process.platform === "win32" && /\.bat$/i.test(cliPath)) {
    const devtoolsRoot = path.dirname(cliPath);
    const nodePath = path.join(devtoolsRoot, "node.exe");
    const cliJsPath = path.join(devtoolsRoot, "cli.js");
    if (fs.existsSync(nodePath) && fs.existsSync(cliJsPath)) {
      return {
        file: nodePath,
        args: [cliJsPath, ...args],
      };
    }
  }
  return {
    file: cliPath,
    args,
  };
}

function formatCommand(command) {
  return [command.file, ...command.args].map(part => JSON.stringify(part)).join(" ");
}

function trimOutput(output, limit = 20) {
  return String(output || "")
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-limit);
}

function readPackageSnapshot() {
  const snapshot = {};
  try {
    snapshot.manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
    assert.ok(snapshot.manifest.releaseProfile, "Commercial package manifest must include releaseProfile.");
    assert.ok(snapshot.manifest.renderStrategy, "Commercial package manifest must include renderStrategy.");
    assert.doesNotMatch(JSON.stringify(snapshot.manifest), /wechat-canvas-visual-ready|marker-fallback/i);
  } catch (error) {
    snapshot.manifestError = error && error.message ? error.message : String(error);
  }
  try {
    snapshot.gameJsHead = fs
      .readFileSync(path.join(packageDir, "game.js"), "utf8")
      .split(/\r?\n/)
      .slice(0, 80);
  } catch (error) {
    snapshot.gameJsError = error && error.message ? error.message : String(error);
  }
  snapshot.wasmCompatibility = readWasmCompatibilitySnapshot(snapshot.manifest);
  return snapshot;
}

function archiveCollectionPackageManifest() {
  const sourcePath = path.join(packageDir, "jsbradge.package.json");
  const bytes = fs.readFileSync(sourcePath);
  fs.mkdirSync(collectionEvidenceDir, { recursive: true });
  const temporaryPath = `${collectionPackageManifestPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(temporaryPath, bytes);
    fs.renameSync(temporaryPath, collectionPackageManifestPath);
  } finally {
    if (fs.existsSync(temporaryPath)) fs.rmSync(temporaryPath, { force: true });
  }
  return {
    path: path.relative(root, collectionPackageManifestPath).replace(/\\/g, "/"),
    sha256: sha256Buffer(bytes),
  };
}

function readRemoteAssetPublishSnapshot(outputDir) {
  const snapshot = {
    outputDir,
  };
  try {
    const manifestPath = path.join(outputDir, "jsbradge.remote-assets.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    snapshot.manifestPath = manifestPath;
    snapshot.remoteAssetBaseUrl = manifest.remoteAssetBaseUrl || null;
    snapshot.assets = Array.isArray(manifest.assets)
      ? manifest.assets.map(asset => ({
          target: asset.target,
          remoteUrl: asset.remoteUrl,
          size: asset.size,
          sha256: asset.sha256,
        }))
      : [];
  } catch (error) {
    snapshot.error = error && error.message ? error.message : String(error);
  }
  return snapshot;
}

function readWasmCompatibilitySnapshot(manifest) {
  const wasmAsset = manifest && Array.isArray(manifest.assets)
    ? manifest.assets.find(asset => asset.target === "godot/index.wasm")
    : null;
  const candidatePaths = [
    path.join(packageDir, "godot", "index.wasm"),
    path.join(webBuildDir, "index.wasm"),
  ];
  const filePath = candidatePaths.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (!filePath) {
    return {
      status: "missing",
      packaging: wasmAsset ? wasmAsset.packaging : "unknown",
      warning: "Godot wasm file was not available for static feature inspection.",
    };
  }
  try {
    const result = inspectWasmSections(filePath);
    return {
      status: "inspected",
      filePath,
      packaging: wasmAsset ? wasmAsset.packaging : "unknown",
      size: fs.statSync(filePath).size,
      hasExceptionSection: result.sectionIds.includes(13),
      sectionIds: result.sectionIds,
      warning: result.sectionIds.includes(13)
        ? "Wasm exception handling section detected. Current WeChat WXWebAssembly in DevTools rejects this Godot 4.6.2 template."
        : "",
    };
  } catch (error) {
    return {
      status: "failed",
      filePath,
      packaging: wasmAsset ? wasmAsset.packaging : "unknown",
      error: error && error.message ? error.message : String(error),
    };
  }
}

function inspectWasmSections(filePath) {
  const bytes = fs.readFileSync(filePath);
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error(`Invalid wasm magic header: ${filePath}`);
  }
  const sectionIds = [];
  let offset = 8;
  while (offset < bytes.length) {
    const sectionId = bytes[offset];
    offset += 1;
    const sizeInfo = readUnsignedLeb128(bytes, offset);
    offset = sizeInfo.offset;
    sectionIds.push(sectionId);
    offset += sizeInfo.value;
  }
  return { sectionIds };
}

function readUnsignedLeb128(bytes, startOffset) {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, offset };
    }
    shift += 7;
  }
  throw new Error("Unexpected end of wasm section size.");
}

function collectLatestDevToolsLogSnippets(sinceMs = 0) {
  const files = findWechatLogFiles()
    .map(filePath => {
      try {
        return { filePath, mtimeMs: fs.statSync(filePath).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter(file => !sinceMs || file.mtimeMs >= sinceMs - 2000)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, 8);

  return files.map(file => ({
    filePath: file.filePath,
    mtimeMs: file.mtimeMs,
    ignoredBeforeMs: sinceMs || null,
    lines: readInterestingTailLines(file.filePath, sinceMs),
  }));
}

function collectLatestDevToolsLogSignals(sinceMs = 0) {
  const files = findWechatLogFiles()
    .map(filePath => {
      try {
        return { filePath, mtimeMs: fs.statSync(filePath).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter(file => !sinceMs || file.mtimeMs >= sinceMs - 2000)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, Number(process.env.WECHAT_DEVTOOLS_LOG_SIGNAL_FILE_LIMIT || 16));

  const totals = createEmptyDevToolsLogSignalCounts();
  const signalFiles = [];
  for (const file of files) {
    const summary = summarizeDevToolsLogFile(file.filePath, sinceMs);
    mergeDevToolsLogSignalCounts(totals, summary.counts);
    if (Object.values(summary.counts).some(Boolean)) {
      signalFiles.push({
        filePath: file.filePath,
        mtimeMs: file.mtimeMs,
        ignoredBeforeMs: sinceMs || null,
        counts: summary.counts,
        lines: summary.lines,
      });
    }
  }
  return {
    scannedFileCount: files.length,
    ignoredBeforeMs: sinceMs || null,
    totals,
    files: signalFiles,
    likelyFailure:
      totals.emptyProject > 0
        ? "project-current-empty"
        : totals.projectWindowNotifyFailed > 0
          ? "project-window-cli-port-missing"
          : totals.clientWindowStart === 0
            ? "client-window-start-missing"
            : "",
  };
}

function summarizeDevToolsLogFile(filePath, sinceMs = 0) {
  const counts = createEmptyDevToolsLogSignalCounts();
  const lines = [];
  try {
    const content = fs.readFileSync(filePath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      if (!isWechatLogLineInWindow(line, sinceMs)) {
        continue;
      }
      const matched = collectDevToolsLogSignalLine(line, counts);
      if (matched) {
        lines.push(line);
      }
    }
  } catch (error) {
    lines.push(`Unable to read log: ${error && error.message ? error.message : String(error)}`);
  }
  return {
    counts,
    lines: lines.slice(-40),
  };
}

function isWechatLogLineInWindow(line, sinceMs) {
  if (!sinceMs) {
    return true;
  }
  const timestampMs = parseWechatLogLineTimestampMs(line);
  if (timestampMs == null) {
    return true;
  }
  return timestampMs >= sinceMs - 2000;
}

function parseWechatLogLineTimestampMs(line) {
  const match = /^\[(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})\]/.exec(String(line || ""));
  if (match) {
    const [, year, month, day, hour, minute, second, millisecond] = match;
    const timestamp = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      Number(millisecond),
    ).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  const chromeMatch = /^\[\d+:\d+:(\d{2})(\d{2})\/(\d{2})(\d{2})(\d{2})\.(\d{3}):/.exec(String(line || ""));
  if (!chromeMatch) {
    return null;
  }
  const currentYear = new Date().getFullYear();
  const [, month, day, hour, minute, second, millisecond] = chromeMatch;
  const timestamp = new Date(
    currentYear,
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(millisecond),
  ).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function createEmptyDevToolsLogSignalCounts() {
  return {
    serverWindowStart: 0,
    clientWindowStart: 0,
    cliStartDevWindow: 0,
    compilingGameJs: 0,
    compileSuccess: 0,
    emptyProject: 0,
    projectWindowNotifyFailed: 0,
    fileUtilsReady: 0,
    hybirdLogInit: 0,
    appidMissing: 0,
    failedToFetch: 0,
    abortConsoleError: 0,
  };
}

function collectDevToolsLogSignalLine(line, counts) {
  let matched = false;
  for (const [name, pattern] of [
    ["serverWindowStart", /\[server window\] start cli server/i],
    ["clientWindowStart", /\[client window\] start cli server/i],
    ["cliStartDevWindow", /cli start: dev window/i],
    ["compilingGameJs", /Compiling game\.js/i],
    ["compileSuccess", /compile.*(success|suceess)|Compiling game\.js suceess/i],
    ["emptyProject", /empty project/i],
    ["projectWindowNotifyFailed", /project window failed to notify cli port|open project failed/i],
    ["fileUtilsReady", /FileUtils all ready/i],
    ["hybirdLogInit", /hybirdLog init/i],
    ["appidMissing", /appid missing/i],
    ["failedToFetch", /Failed to fetch|getaddrinfo ENOTFOUND/i],
    ["abortConsoleError", /AbortError|MiniProgramError|The user aborted a request|aborted a request/i],
  ]) {
    if (pattern.test(line)) {
      counts[name] += 1;
      matched = true;
    }
  }
  return matched;
}

function extractDevToolsAbortErrorLogs(logSignals) {
  if (!logSignals || !Array.isArray(logSignals.files)) {
    return [];
  }
  const logs = [];
  for (const file of logSignals.files) {
    const lines = Array.isArray(file.lines) ? file.lines : [];
    for (const line of lines) {
      if (/AbortError|MiniProgramError|The user aborted a request|aborted a request/i.test(String(line || ""))) {
        logs.push({
          filePath: file.filePath,
          mtimeMs: file.mtimeMs,
          line,
        });
      }
    }
  }
  return logs;
}

function hasDevToolsCompileSuccess(logSignals) {
  const totals = logSignals && logSignals.totals;
  return Boolean(totals && Number(totals.compileSuccess) > 0);
}

function mergeDevToolsLogSignalCounts(target, source) {
  for (const key of Object.keys(target)) {
    target[key] += Number(source[key]) || 0;
  }
}

function findWechatLogFiles() {
  const localAppData = process.env.LOCALAPPDATA || "";
  const roots = [
    path.join(localAppData, "微信开发者工具", "User Data"),
    path.join(localAppData, "微信web开发者工具", "User Data"),
  ];
  const result = [];
  for (const dir of roots) {
    collectLogFiles(dir, result, 0);
  }
  return result;
}

function collectLogFiles(dir, result, depth) {
  if (!dir || depth > 5 || !fs.existsSync(dir)) {
    return;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (/WeappLog|logs|User Data|^[a-f0-9]{32}$/i.test(entry.name) || depth < 2) {
        collectLogFiles(fullPath, result, depth + 1);
      }
      continue;
    }
    if (/\.(log|txt)$/i.test(entry.name)) {
      result.push(fullPath);
    }
  }
}

function readInterestingTailLines(filePath, sinceMs = 0) {
  try {
    const content = fs.readFileSync(filePath, "utf8");
    const lines = content
      .split(/\r?\n/)
      .filter(line => isWechatLogLineInWindow(line, sinceMs))
      .slice(-120);
    const interesting = lines.filter(line =>
      /JsBradge|AbortError|MiniProgramError|aborted a request|TypeError|ReferenceError|SyntaxError|RangeError|Cannot set property|runtime-log|wechatgame|game\.js|error|exception|compile|start cli server|cli start|enableServicePort|service port|project window|openProject|notify cli port|init open arg/i.test(
        line,
      ),
    );
    return (interesting.length > 0 ? interesting : lines.slice(-30)).slice(-40);
  } catch (error) {
    return [`Unable to read log: ${error && error.message ? error.message : String(error)}`];
  }
}

function normalizeDetail(value, depth = 0, seen = new WeakSet()) {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (depth >= 4) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(item => normalizeDetail(item, depth + 1, seen));
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    const result = {};
    for (const key of Object.keys(value).slice(0, 20)) {
      try {
        result[key] = normalizeDetail(value[key], depth + 1, seen);
      } catch {
        result[key] = "[Unreadable]";
      }
    }
    return result;
  }
  return String(value);
}

function computePerformanceMetrics(logs) {
  const sorted = (Array.isArray(logs) ? logs : [])
    .filter(entry => entry && Number.isFinite(Number(entry.timestamp)))
    .slice()
    .sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  const findTs = (predicate, fromEnd = false) => {
    const match = fromEnd ? sorted.slice().reverse().find(predicate) : sorted.find(predicate);
    return match ? Number(match.timestamp) : null;
  };
  const gameEntryTs = findTs(entry => entry.source === "game-entry");
  const godotStartedTs = findTs(entry => entry.source === "godot-started");
  const mainPreloadTs = findTs(entry => entry.source === "godot-main-pack-preloaded");
  const mainCalledTs = findTs(entry => entry.source === "godot-engine-compat-main-called");
  const sideStartTs = findTs(
    entry => entry.source === "webassembly-instantiate-started" && String(entry.detail?.wasmUrl || "").includes("index.side.wasm"),
  );
  const sidePassTs = findTs(
    entry => entry.source === "webassembly-instantiate-passed" && String(entry.detail?.wasmUrl || "").includes("index.side.wasm"),
    true,
  );
  const fetchPackTs = findTs(
    entry => entry.source === "fetch-local" && String(entry.detail?.url || "").includes("index.pck"),
  );
  const deflatePackTs = findTs(entry => entry.source === "fetch-local-deflate-pack");

  const rafLogs = sorted.filter(entry => entry.source === "request-animation-frame-fired");
  const pixelProbes = sorted.filter(entry => entry.source === "webgl-frame-pixel-probe");
  const lastRafDetail = rafLogs.length > 0 ? rafLogs.at(-1).detail || {} : {};
  const estimateFpsFromSamples = (samples, countGetter) => {
    if (samples.length < 2) {
      return null;
    }
    const first = samples[0];
    const last = samples.at(-1);
    const frameSpan = Number(countGetter(last) || 0) - Number(countGetter(first) || 0);
    const timeSpanMs = Number(last?.timestamp || 0) - Number(first?.timestamp || 0);
    return frameSpan > 0 && timeSpanMs > 0 ? Number(((frameSpan * 1000) / timeSpanMs).toFixed(2)) : null;
  };
  const steadyStateFps =
    Number(lastRafDetail.fps) ||
    estimateFpsFromSamples(pixelProbes, entry => entry?.detail?.frameCount) ||
    estimateFpsFromSamples(rafLogs, entry => entry?.detail?.count);

  return {
    startupMs: gameEntryTs != null && godotStartedTs != null ? godotStartedTs - gameEntryTs : null,
    indexSideWasmMs: sideStartTs != null && sidePassTs != null ? sidePassTs - sideStartTs : null,
    pckInflateMs: fetchPackTs != null && deflatePackTs != null ? deflatePackTs - fetchPackTs : null,
    callMainMs: mainPreloadTs != null && mainCalledTs != null ? mainCalledTs - mainPreloadTs : null,
    steadyStateFps,
    avgFrameMs: Number(lastRafDetail.avgFrameMs) || null,
    maxFrameGapMs: Number(lastRafDetail.maxFrameGapMs) || null,
    rafSampleCount: rafLogs.length,
    pixelProbeFrames: pixelProbes.map(entry => Number(entry.detail?.frameCount || 0)),
    godotEventLogCount: sorted.filter(entry => entry.source === "godot-event").length,
    wasmInstantiateEventCount: sorted.filter(
      entry => entry.source === "webassembly-instantiate-started" || entry.source === "webassembly-instantiate-passed",
    ).length,
    wrapperLoadLogCount: sorted.filter(entry => entry.source === "godot-wasm-function-wrapper-package-path-loaded").length,
    shaderProfileLogCount: sorted.filter(entry => entry.source === "godot-webgl-shader-source-profile-applied").length,
  };
}

function writeResult(result) {
  bindCommercialRuntimeIdentity(result);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}

function bindCommercialRuntimeIdentity(result) {
  const manifest = result && result.packageSnapshot && result.packageSnapshot.manifest;
  const commercialManifest = manifest && manifest.commercialManifest;
  const sourceAudit = commercialManifest && commercialManifest.godot &&
    commercialManifest.godot.dispatcher && commercialManifest.godot.dispatcher.sourceAudit;
  if (!manifest || !commercialManifest || !sourceAudit) return result;
  result.schemaVersion = 1;
  result.kind = "minigame-jsvm-runtime-evidence";
  result.project = manifest.project;
  result.commercialProbe = manifest.commercialProbe;
  result.sourceCommit = sourceAudit.sourceCommit;
  result.platform = commercialManifest.platform;
  result.runtimeBackend = commercialManifest.runtimeBackend && commercialManifest.runtimeBackend.engine;
  result.dispatcherBackend = sourceAudit.dispatcherBackend;
  result.session = result.runtimeLogSession;
  result.packageManifest = result.collectionPackageManifest;
  result.typedAbiRuntimeObservation = result.typedAbiV2Contract || null;
  return result;
}

function withTimeout(promise, timeoutMs, message) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

function isInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  return resolvedChild === resolvedParent || resolvedChild.startsWith(resolvedParent + path.sep);
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function resolveDevToolsDisableGpu(env = process.env) {
  const explicit = (env.WECHAT_DEVTOOLS_DISABLE_GPU || "").trim();
  if (explicit) {
    return explicit !== "0";
  }
  return false;
}

function resolveDevToolsEnableGpu(env = process.env) {
  const explicit = (env.WECHAT_DEVTOOLS_ENABLE_GPU || "").trim();
  if (explicit) {
    return explicit === "1";
  }
  return !resolveDevToolsDisableGpu(env);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  collectRuntimeEvidenceEntries,
  createDevToolsConsoleScreenshotEnv,
  normalizeDetail,
  resolveDevToolsConsoleScreenshotVisualMode,
  resolveDevToolsDisableGpu,
  resolveDevToolsEnableGpu,
  waitForAutomatorAppReady,
};
