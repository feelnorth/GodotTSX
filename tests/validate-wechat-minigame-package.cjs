const assert = require("assert");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { validateGodotWebMiniGameTemplate } = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");
const { readWasmMemoryImports } = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");
const { resolveRenderStrategy } = require("../tools/wechat-render-strategies/wechat-render-strategies.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const godotBuildIgnorePath = path.join(root, "godot-js-bridge-demo", "build", ".gdignore");
const godotSdkSourceDir = path.join(root, "wechat-host", "godot-sdk");
const sharedSdkSourceDir = path.join(root, "mini-game-host", "shared-sdk");
const defaultMiniGameAppId = "touristappid";
const expectedProjectName = "jsbradge-commercial-game";
const expectedGodotSdkCapabilities = {
  filesystem: true,
  storage: true,
  touch: true,
  canvas: true,
  webgl: true,
  audio: true,
  network: true,
};
const requiredGodotSdkFiles = [
  "godot-sdk/index.js",
  "godot-sdk/sdk.js",
  "godot-sdk/common.js",
  "godot-sdk/response.js",
  "godot-sdk/util.js",
  "godot-sdk/utils.js",
  "godot-sdk/capabilities.js",
  "godot-sdk/diagnostics.js",
  "godot-sdk/logger.js",
  "godot-sdk/lifecycle.js",
  "godot-sdk/update.js",
  "godot-sdk/fs.js",
  "godot-sdk/res-type.js",
  "godot-sdk/file-info.js",
  "godot-sdk/resource.js",
  "godot-sdk/cache.js",
  "godot-sdk/storage.js",
  "godot-sdk/network.js",
  "godot-sdk/canvas.js",
  "godot-sdk/canvas-context.js",
  "godot-sdk/wx-api-methods.js",
  "godot-sdk/wx-api.js",
  "godot-sdk/touch/index.js",
  "godot-sdk/keyboard.js",
  "godot-sdk/open-data.js",
  "godot-sdk/audio/index.js",
  "godot-sdk/font/index.js",
  "godot-sdk/texture.js",
  "godot-sdk/auth.js",
  "godot-sdk/user.js",
  "godot-sdk/share.js",
  "godot-sdk/media/video.js",
  "godot-sdk/media/recorder.js",
  "godot-sdk/media/game-recorder.js",
  "godot-sdk/media/video-decoder.js",
  "godot-sdk/media/camera.js",
  "godot-sdk/ad.js",
  "godot-sdk/cloud.js",
  "godot-sdk/game-club.js",
  "godot-sdk/chat.js",
  "godot-sdk/bluetooth/index.js",
  "godot-sdk/TCPSocket/index.js",
  "godot-sdk/UDPSocket/index.js",
  "godot-sdk/gyroscope/index.js",
];
const requiredSharedSdkFiles = [
  "mini-game-host/shared-sdk/response.js",
  "mini-game-host/shared-sdk/util.js",
  "mini-game-host/shared-sdk/utils.js",
  "mini-game-host/shared-sdk/canvas-context.js",
  "mini-game-host/shared-sdk/platform-contract.js",
  "mini-game-host/shared-sdk/runtime-backend.js",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/package.json",
];

async function main() {
  assertDirectory(packageDir);
  assert.ok(fs.existsSync(godotBuildIgnorePath), "Godot project build output must be hidden from editor resource scanning.");
  const expectedAppId = expectedMiniGameAppId();
  const expectedRemoteBaseUrl = expectedRemoteAssetBaseUrl();
  const expectedRuntimeLogEndpoint = expectedRuntimeLogEndpointValue();
  let expectedRenderStrategy = expectedRenderStrategyValue();
  const remoteMode = Boolean(expectedRemoteBaseUrl);
  const remoteWasmEnabled = expectedRemoteWasmEnabled();

  const requiredFiles = [
    "game.js",
    "game.json",
    "project.config.json",
    "project.private.config.json",
    "jsbradge.package.json",
    "README.md",
    "adapter/puerts-minigame-compat.js",
    "adapter/wechat-godot-adapter.js",
    ...requiredGodotSdkFiles,
    ...requiredSharedSdkFiles,
    "godot/index.js",
    "godot/jsbradge.web-export.json",
    "puerts_minigame_js_resources/entry.js",
    "puerts_minigame_js_resources/entry.mjs.js",
    "puerts_minigame_js_resources/jsbradge.minigame-resources.json",
    "puerts_minigame_js_resources/godot-script-slots.json",
    "puerts_minigame_js_resources/godot-script-slots/scripts/ts/JSNativeScriptDemo.ts",
    "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json",
    "puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts",
    "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json",
    "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/entry.js",
  ];
  if (!remoteMode) {
    requiredFiles.push("godot/index.wasm", "godot/index.wasm.br", "godot/index.side.wasm", "godot/index.side.wasm.br", "godot/index.pck.bin.txt");
  } else if (!remoteWasmEnabled) {
    requiredFiles.push("godot/index.wasm", "godot/index.wasm.br", "godot/index.side.wasm", "godot/index.side.wasm.br");
  }
  for (const file of requiredFiles) {
    assertFile(file);
  }
  const godotRuntimeSource = fs.readFileSync(path.join(packageDir, "godot", "index.js"), "utf8");
  const requiredWasmFunctionWrapperSignatures = collectGodotRuntimeWasmFunctionSignatures(godotRuntimeSource);
  assert.ok(
    requiredWasmFunctionWrapperSignatures.has("ip"),
    "Godot runtime signature audit must include the ip syscall wrapper that WeChat WXWebAssembly needs.",
  );
  assert.ok(
    requiredWasmFunctionWrapperSignatures.has("ppp"),
    "Godot runtime signature audit must include the ppp wrapper.",
  );
  for (const signature of requiredWasmFunctionWrapperSignatures) {
    assertFile(wasmFunctionWrapperTarget(signature));
  }
  assertGodotSdkPackageMatchesSource();
  assertSharedSdkPackageMatchesSource();
  assertDirectory(path.join(packageDir, "puerts_minigame_js_resources"));
  if (remoteMode) {
    assertMissing("godot/index.pck");
    if (remoteWasmEnabled) {
      assertMissing("godot/index.wasm");
    }
  } else {
    assertMissing("godot/index.pck");
  }
  for (const file of walkFiles(packageDir)) {
    const relative = path.relative(packageDir, file).replace(/\\/g, "/");
    assert.notStrictEqual(path.basename(relative).toLowerCase(), "index.html", `Browser HTML leaked into package: ${relative}`);
  }

  const gameJson = readJson("game.json");
  assert.strictEqual(gameJson.deviceOrientation, "landscape");
  assert.strictEqual(gameJson.iOSHighPerformance, true);
  assert.strictEqual(gameJson["iOSHighPerformance+"], false);
  assert.strictEqual(gameJson.showStatusBar, false);

  const projectConfig = readJson("project.config.json");
  assert.strictEqual(projectConfig.compileType, "game");
  assert.strictEqual(projectConfig.appid, expectedAppId);
  assert.strictEqual(projectConfig.projectname, expectedProjectName);
  assert.strictEqual(projectConfig.simulatorType, "wechat");
  assert.deepStrictEqual(projectConfig.simulatorPluginLibVersion, {});
  assert.ok(
    !Object.prototype.hasOwnProperty.call(projectConfig, "miniprogramRoot"),
    "Mini game project.config.json should not emit an empty miniprogramRoot.",
  );
  assert.strictEqual(projectConfig.setting.postcss, true);
  assert.strictEqual(projectConfig.setting.minified, true);
  assert.strictEqual(projectConfig.setting.minifyWXSS, true);
  assert.strictEqual(projectConfig.setting.newFeature, true);
  assert.strictEqual(projectConfig.setting.preloadBackgroundData, false);
  assert.strictEqual(projectConfig.setting.useMultiFrameRuntime, true);
  assert.strictEqual(projectConfig.setting.useApiHook, false);
  assert.strictEqual(projectConfig.setting.useApiHostProcess, false);
  assert.strictEqual(projectConfig.setting.ignoreUploadUnusedFiles, false);
  assert.strictEqual(projectConfig.setting.ignoreDevUnusedFiles, false);
  assert.ok(
    projectConfig.setting.babelSetting.ignore.includes("godot/index.js"),
    "Godot runtime should be ignored by WeChat Babel compiler like Puerts ignores its WebGL framework.",
  );
  assert.strictEqual(projectConfig.setting.useIsolateContext, true);
  assert.strictEqual(projectConfig.setting.useCompilerModule, true);

  const projectPrivateConfig = readJson("project.private.config.json");
  assert.strictEqual(projectPrivateConfig.compileType, projectConfig.compileType);
  assert.strictEqual(projectPrivateConfig.appid, projectConfig.appid);
  assert.strictEqual(projectPrivateConfig.projectname, projectConfig.projectname);
  if (remoteMode) {
    const expectedIgnoredAssets = [{ type: "file", value: "godot/index.pck" }];
    if (remoteWasmEnabled) {
      expectedIgnoredAssets.push({ type: "file", value: "godot/index.wasm" });
      expectedIgnoredAssets.push({ type: "file", value: "godot/index.side.wasm" });
    }
    assert.deepStrictEqual(projectConfig.packOptions.ignore, expectedIgnoredAssets);
  }
  assert.ok(
    Array.isArray(projectConfig.packOptions.include),
    "project.config.json must include an explicit packOptions.include list for dynamic Godot runtime assets.",
  );
  const includedAssetValues = projectConfig.packOptions.include.map(asset => asset.value).sort();
  if (remoteMode) {
    assert.equal(includedAssetValues.includes("godot/index.pck"), false);
    if (remoteWasmEnabled) {
      assert.equal(includedAssetValues.includes("godot/index.wasm"), false);
      assert.equal(includedAssetValues.includes("godot/index.side.wasm"), false);
    }
  } else {
    assert.ok(
      includedAssetValues.includes("godot/index.pck.bin.txt"),
      "Local package must include the WeChat-whitelisted Godot pck payload explicitly.",
    );
    assert.ok(includedAssetValues.includes("godot/index.wasm"), "Local package must include godot/index.wasm explicitly.");
    assert.ok(includedAssetValues.includes("godot/index.side.wasm"), "Local package must include godot/index.side.wasm explicitly.");
  }
  if (!remoteMode || !remoteWasmEnabled) {
    assert.ok(includedAssetValues.includes("godot/index.wasm.br"), "Local package must include godot/index.wasm.br explicitly.");
    assert.ok(includedAssetValues.includes("godot/index.side.wasm.br"), "Local package must include godot/index.side.wasm.br explicitly.");
  }
  for (const signature of requiredWasmFunctionWrapperSignatures) {
    const target = wasmFunctionWrapperTarget(signature);
    assert.ok(
      includedAssetValues.includes(target),
      `WeChat package must include prebuilt wasm function wrapper module: ${target}`,
    );
  }

  const manifest = readJson("jsbradge.package.json");
  assert.strictEqual(manifest.releaseProfile, process.env.WECHAT_MINIGAME_RELEASE_PROFILE || "development");
  assert.ok(manifest.generatedAt);
  assert.strictEqual(manifest.renderStrategy, expectedRenderStrategy.mode);
  assert.equal(manifest.runtimeBackend.backend.kind, "minigame-host");
  assert.equal(manifest.runtimeBackend.backend.engine, "wechat-jsvm");
  assert.equal(manifest.runtimeBackend.kind, "minigame-host");
  assert.equal(manifest.runtimeBackend.engine, "wechat-jsvm");
  assert.equal(manifest.runtimeBackend.embeddedJsEngineIncluded, false);
  assert.equal(manifest.scriptBusinessOwner, "typescript");
  const expectedProfile = expectedMiniGameProfile(manifest);
  const expectedTsBundle = createExpectedTsBundleManifest(expectedProfile);
  assert.equal(manifest.tsBundle.source, expectedTsBundle.source);
  assert.equal(manifest.tsBundle.manifest, expectedTsBundle.manifest);
  assert.match(manifest.tsBundle.digest, /^[a-f0-9]{64}$/);
  assert.equal(manifest.tsBundle.manifestDigest, fileSha256(path.join(packageDir, manifest.tsBundle.manifest)));
  assert.deepStrictEqual(manifest.tsBundle.modules.map(module => module.path), expectedTsBundle.modules.map(module => module.path));
  assert.ok(manifest.tsBundle.modules.every(module => /^[a-f0-9]{64}$/.test(module.digest)));
  assert.deepStrictEqual(
    manifest.tsBundle,
    expectedTsBundle,
    "WeChat package manifest must identify the packaged TS resources and every packaged module digest.",
  );
  assert.strictEqual(manifest.godotWebRuntime.expectedGodotVersion, "4.6.2");
  assert.ok(
    manifest.godotWebRuntime.patchRegistry.some(entry => entry.category === "side-module-abi-candidate"),
    "WeChat package manifest must include side-module ABI candidate patch evidence.",
  );
  assert.ok(
    manifest.godotWebRuntime.patchRegistry.some(
      entry => entry.fn === "patchGodotConvertJsFunctionToWasmPathFallback" && entry.category === "platform-required",
    ),
    "WeChat package manifest must include the WXWebAssembly file-path wrapper patch.",
  );
  assert.strictEqual(
    manifest.godotWebRuntime.patchRegistry.some(entry => entry.fn === "patchGodotDlinkImportResolution"),
    false,
    "WeChat package manifest must not restore the TLS weak import no-op patch.",
  );
  assert.ok(
    manifest.godotWebRuntime.sideModuleAbi.modules.some(module => module.path === "godot/index.side.wasm"),
    "WeChat package manifest must include Godot side module ABI evidence.",
  );
  assert.ok(
    manifest.godotWebRuntime.sideModuleAbi.modules.every(module => module.hasDylinkFirst === true),
    "WeChat package manifest side modules must keep dylink.0 as the first section.",
  );
  assert.deepStrictEqual(
    manifest.godotWebRuntime.wasmFunctionWrappers.signatures,
    Array.from(requiredWasmFunctionWrapperSignatures),
    "WeChat package manifest must list every generated wasm function wrapper signature.",
  );
  assert.strictEqual(
    manifest.godotWebRuntime.wasmFunctionWrappers.count,
    requiredWasmFunctionWrapperSignatures.size,
    "WeChat package manifest wrapper count must match the Godot runtime signature audit.",
  );
  for (const signature of requiredWasmFunctionWrapperSignatures) {
    const target = wasmFunctionWrapperTarget(signature);
    assert.ok(
      manifest.assets.some(
        asset =>
          asset.target === target &&
          asset.packaging === "local" &&
          asset.signature === signature &&
          asset.generatedFrom === "emscripten-convertJsFunctionToWasm",
      ),
      `WeChat manifest must track the prebuilt wasm function wrapper: ${signature}`,
    );
  }
  assert.strictEqual(manifest.commercialManifest.schemaVersion, 1);
  assert.strictEqual(manifest.commercialManifest.platform, "wechat");
  assert.strictEqual(manifest.commercialManifest.runtimeBackend.kind, "minigame-host");
  assert.strictEqual(manifest.commercialManifest.runtimeBackend.engine, "wechat-jsvm");
  assert.strictEqual(manifest.commercialManifest.runtimeBackend.embeddedJsEngineIncluded, false);
  assert.strictEqual(manifest.commercialManifest.typescript.businessOwner, "typescript");
  assert.strictEqual(manifest.commercialManifest.typescript.tsBundleDigest, manifest.tsBundle.digest);
  assert.strictEqual(manifest.commercialManifest.typescript.scriptSlotsIncluded, true);
  assert.strictEqual(manifest.commercialManifest.godot.mainScene, expectedProfile.godotMainScene);
  assert.strictEqual(manifest.commercialManifest.godot.mainPack, remoteMode ? "godot/index.pck" : "godot/index.pck.bin.txt");
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.backend, "web-wasm-typed-abi");
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.contract, "jsbradge-typed-abi-v1");
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.gdscriptSemanticFallbackAllowed, false);
  assert.deepStrictEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
    target: "godot/jsbradge_runtime.wasm",
    sha256: fileSha256(path.join(packageDir, "godot", "jsbradge_runtime.wasm")),
    size: fs.statSync(path.join(packageDir, "godot", "jsbradge_runtime.wasm")).size,
    compressedTarget: "godot/jsbradge_runtime.wasm.br",
    compressedSha256: fileSha256(path.join(packageDir, "godot", "jsbradge_runtime.wasm.br")),
    compressedSize: fs.statSync(path.join(packageDir, "godot", "jsbradge_runtime.wasm.br")).size,
  });
  const commercialMainPackAsset = manifest.assets.find(asset => asset.target === manifest.commercialManifest.godot.mainPack);
  assert.ok(commercialMainPackAsset, "WeChat package manifest must include the commercial main pack asset evidence.");
  assert.deepStrictEqual(manifest.commercialManifest.godot.dispatcher.sourceAudit, {
    schemaVersion: 1,
    generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
    sourceCommit: currentHead(),
    artifactTarget: "godot/jsbradge_runtime.wasm",
    artifactSha256: fileSha256(path.join(packageDir, "godot", "jsbradge_runtime.wasm")),
    artifactBytes: fs.statSync(path.join(packageDir, "godot", "jsbradge_runtime.wasm")).size,
    webExportMetadataSource: "godot-js-bridge-demo/build/web/jsbradge.web-export.json",
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: fileSha256(path.join(packageDir, "godot", "jsbradge.web-export.json")),
    mainPackTarget: commercialMainPackAsset.target,
    mainPackSha256: commercialMainPackAsset.sha256,
    mainPackBytes: commercialMainPackAsset.size,
    mainPackPackaging: commercialMainPackAsset.packaging,
    tsBundleDigest: manifest.tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    requiredSmoke: {
      op: "typed.method.call",
      target: "BasketballController",
      dispatcherBackend: "web-wasm-typed-abi",
      result: "typed-abi-smoke-passed",
    },
  });
  assert.strictEqual(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
  assert.strictEqual(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
  assert.strictEqual(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
  assert.strictEqual(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
  assert.strictEqual(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
  assert.strictEqual(manifest.commercialManifest.currentPlatformCommercialBaselineClosed, true);
  assert.strictEqual(manifest.commercialManifest.finalCommercialClosed, true);
  assert.deepStrictEqual(manifest.commercialManifest.finalBlockers, FINAL_COMMERCIAL_BLOCKERS);
  assert.deepStrictEqual(manifest.assetSummary, {
    total: manifest.assets.length,
    remote: manifest.assets.filter(asset => asset.packaging === "remote").length,
    local: manifest.assets.filter(asset => asset.packaging === "local").length,
  });
  assert.strictEqual(manifest.wechat.appid, expectedAppId);
  assert.match(manifest.wechat.appidSource, /default-placeholder|WECHAT_MINIGAME_APPID/);
  assert.strictEqual(manifest.wechat.remoteAssetBaseUrl, expectedRemoteBaseUrl || null);
  assert.strictEqual(manifest.wechat.runtimeLogEndpoint, expectedRuntimeLogEndpoint || null);
  assert.strictEqual(manifest.wechat.runtimeLogSession, expectedRuntimeLogSession() || null);
  assert.strictEqual(manifest.wechat.remoteWasmEnabled, remoteWasmEnabled);
  const sourceGodotSdkMetadata = readSourceGodotSdkMetadata();
  assert.strictEqual(manifest.godotSdk.version, sourceGodotSdkMetadata.VERSION);
  assert.strictEqual(manifest.godotSdk.entry, "godot-sdk/index.js");
  assert.deepStrictEqual(manifest.godotSdk.modules, sourceGodotSdkMetadata.MODULES);
  assert.deepStrictEqual(manifest.godotSdk.stageB, sourceGodotSdkMetadata.STAGE_B);
  assert.strictEqual(manifest.godotSdk.stageB.coreApi, true);
  assert.ok(manifest.godotSdk.stageB.groups.includes("keyboard"));
  assert.ok(manifest.godotSdk.stageB.groups.includes("openData"));
  assert.deepStrictEqual(manifest.godotSdk.stageC, sourceGodotSdkMetadata.STAGE_C);
  assert.strictEqual(manifest.godotSdk.stageC.mediaResource, true);
  assert.ok(manifest.godotSdk.stageC.groups.includes("fileInfo"));
  assert.ok(manifest.godotSdk.stageC.groups.includes("videoDecoder"));
  assert.deepStrictEqual(manifest.godotSdk.stageD, sourceGodotSdkMetadata.STAGE_D);
  assert.strictEqual(manifest.godotSdk.stageD.platformExtensions, true);
  assert.ok(manifest.godotSdk.stageD.groups.includes("bluetooth"));
  assert.ok(manifest.godotSdk.stageD.groups.includes("socket"));
  assert.strictEqual(manifest.godotSdk.stageE.commercialAcceptance, true);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiMethods, 303);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiMethodTableCovered, true);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiSemanticCoverage.total, 303);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiSemanticCoverage.commercialClosed, true);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiSemanticCoverage.methodTableOnlyCount, 0);
  assert.strictEqual(manifest.godotSdk.stageE.matrixCommercialClosed, true);
  assert.strictEqual(manifest.godotSdk.stageE.matrixClosed, true);
  assert.deepStrictEqual(manifest.godotSdk.capabilities, expectedGodotSdkCapabilities);
  assert.strictEqual(manifest.godot.executable, "godot/index");
  assert.strictEqual(manifest.godot.mainPack, remoteMode ? "godot/index.pck" : "godot/index.pck.bin.txt");
  expectedRenderStrategy = expectedRenderStrategyForProfile(expectedRenderStrategy, manifest.profile);
  assert.strictEqual(manifest.profile.name, expectedProfile.name);
  assert.strictEqual(manifest.profile.scriptBusinessOwner, "typescript");
  assert.ok(
    manifest.profile.scriptSlotResources.packageResources.some(resource =>
      resource.resource === "scripts/ts/CommercialAuthoringDemo.ts" &&
      resource.businessOwner === "typescript"
    ),
  );
  assert.strictEqual(manifest.godot.mainScene, expectedProfile.godotMainScene);
  assert.strictEqual(manifest.profile.godotMainScene, expectedProfile.godotMainScene);
  assert.strictEqual(manifest.profile.resourceSourceDir, expectedProfile.resourceSourceDir);
  assert.ok(Array.isArray(manifest.profile.resources), "manifest profile should list generated mini-game resources.");
  if (manifest.profile.webExport) {
    assert.strictEqual(manifest.profile.webExport.profile, expectedProfile.name);
    assert.strictEqual(manifest.profile.webExport.mainScene, expectedProfile.godotMainScene);
  }
  assert.strictEqual(manifest.godot.renderStrategy.mode, expectedRenderStrategy.mode);
  assert.deepStrictEqual(manifest.godot.renderStrategy.engineArgs, expectedRenderStrategy.engineArgs);
  assert.strictEqual(manifest.godot.renderStrategy.screenCanvasVisualFallback, expectedRenderStrategy.screenCanvasVisualFallback);
  assert.strictEqual(manifest.godot.renderStrategy.godotRendererExpected, expectedRenderStrategy.godotRendererExpected);
  assert.deepStrictEqual(manifest.godot.renderStrategy.expectedRuntimeLogs, expectedRenderStrategy.expectedRuntimeLogs);
  assert.match(manifest.boundary, /DevTools preview/);
  assert.ok(manifest.assets.some(asset => asset.target === "godot/index.wasm"));
  assert.ok(manifest.assets.some(asset => asset.target === "godot/index.side.wasm"));
  const dispatcherWasmAsset = manifest.assets.find(asset => asset.target === "godot/jsbradge_runtime.wasm");
  assert.ok(dispatcherWasmAsset, "微信包 manifest 必须包含 C++ dispatcher side module：godot/jsbradge_runtime.wasm。");
  assert.strictEqual(dispatcherWasmAsset.sha256, manifest.commercialManifest.godot.dispatcher.artifact.sha256);
  assert.strictEqual(dispatcherWasmAsset.size, manifest.commercialManifest.godot.dispatcher.artifact.size);
  assert.strictEqual(dispatcherWasmAsset.packaging, "local");
  assertNoSharedImportedMemory(
    path.join(packageDir, "godot/jsbradge_runtime.wasm"),
    "WeChat Web/WASM C++ dispatcher side module must match Godot no-threads main module.",
  );
  assert.ok(manifest.assets.every(asset => asset.sha256 && /^[a-f0-9]{64}$/.test(asset.sha256)));
  assert.ok(manifest.assets.every(asset => Number.isFinite(asset.size) && asset.size >= 0));
  assert.ok(manifest.assets.every(asset => asset.contentType && asset.cacheKey));
  if (!remoteWasmEnabled) {
    const compressedWasmAsset = manifest.assets.find(asset => asset.target === "godot/index.wasm.br");
    assert.ok(compressedWasmAsset, "manifest should include generated local brotli wasm.");
    assert.strictEqual(compressedWasmAsset.packaging, "local");
    assert.strictEqual(compressedWasmAsset.generatedFrom, "godot/index.wasm");
    assert.strictEqual(compressedWasmAsset.contentEncoding, "br");
    const compressedDispatcherWasmAsset = manifest.assets.find(asset => asset.target === "godot/jsbradge_runtime.wasm.br");
    assert.ok(compressedDispatcherWasmAsset, "微信包 manifest 必须包含 C++ dispatcher side module 的 Brotli 压缩产物。");
    assert.strictEqual(compressedDispatcherWasmAsset.sha256, manifest.commercialManifest.godot.dispatcher.artifact.compressedSha256);
    assert.strictEqual(compressedDispatcherWasmAsset.size, manifest.commercialManifest.godot.dispatcher.artifact.compressedSize);
    assert.strictEqual(compressedDispatcherWasmAsset.generatedFrom, "godot/jsbradge_runtime.wasm");
    assert.strictEqual(compressedDispatcherWasmAsset.contentEncoding, "br");
  }
  assert.ok(manifest.assets.some(asset => asset.source === "index.pck"));
  if (remoteMode) {
    assert.ok(manifest.assets.some(asset => asset.target === "godot/index.pck"));
  } else {
    assert.ok(manifest.assets.some(asset => asset.target === "godot/index.pck.bin.txt"));
    assert.ok(
      !manifest.assets.some(asset => asset.target === "godot/index.pck"),
      "Local WeChat package must not keep the non-whitelisted .pck suffix.",
    );
  }
  assert.ok(!manifest.assets.some(asset => asset.target.endsWith("index.html")));
  if (remoteMode) {
    const remoteAssets = manifest.assets.filter(asset => asset.packaging === "remote");
    const expectedRemoteTargets = ["godot/index.pck"];
    if (remoteWasmEnabled) {
      expectedRemoteTargets.push("godot/index.wasm");
      expectedRemoteTargets.push("godot/index.side.wasm");
    }
    assert.deepStrictEqual(
      remoteAssets.map(asset => asset.target).sort(),
      expectedRemoteTargets.sort(),
    );
    for (const asset of remoteAssets) {
      assert.match(asset.remoteUrl, new RegExp(`^${escapeRegExp(expectedRemoteBaseUrl)}/godot/index(?:\\.side)?\\.(?:pck|wasm)\\?v=[a-f0-9]{12}$`));
    }
    if (!remoteWasmEnabled) {
      const wasmAsset = manifest.assets.find(asset => asset.target === "godot/index.wasm");
      assert.strictEqual(wasmAsset.packaging, "local");
      const sideWasmAsset = manifest.assets.find(asset => asset.target === "godot/index.side.wasm");
      assert.strictEqual(sideWasmAsset.packaging, "local");
    }
  } else {
    assert.ok(manifest.assets.every(asset => asset.packaging === "local"));
  }

  assertNonEmpty("godot/index.js");
  if (!remoteMode || !remoteWasmEnabled) {
    assertNonEmpty("godot/index.wasm");
    assertNonEmpty("godot/index.wasm.br");
    assertNonEmpty("godot/index.side.wasm");
    assertNonEmpty("godot/index.side.wasm.br");
  }
  if (!remoteMode) {
    assertNonEmpty("godot/index.pck.bin.txt");
  }

  nodeCheck(path.join(packageDir, "game.js"));
  nodeCheck(path.join(packageDir, "adapter", "puerts-minigame-compat.js"));
  nodeCheck(path.join(packageDir, "adapter", "wechat-godot-adapter.js"));
  for (const file of collectRelativeFiles(path.join(packageDir, "godot-sdk")).filter(filePath => path.extname(filePath).toLowerCase() === ".js")) {
    nodeCheck(path.join(packageDir, "godot-sdk", file));
  }
  for (const file of collectRelativeFiles(path.join(packageDir, "mini-game-host", "shared-sdk")).filter(filePath => path.extname(filePath).toLowerCase() === ".js")) {
    nodeCheck(path.join(packageDir, "mini-game-host", "shared-sdk", file));
  }
  nodeCheck(path.join(packageDir, "puerts_minigame_js_resources", "entry.mjs.js"));
  nodeCheck(path.join(root, "wechat-host", "puerts-minigame-compat.js"));
  nodeCheck(path.join(root, "wechat-host", "wechat-godot-adapter.js"));
  nodeCheck(path.join(root, "tools", "package-wechat-minigame", "package-wechat-minigame.cjs"));
  nodeCheck(path.join(root, "tools", "godot-web-minigame-template", "godot-web-minigame-template.cjs"));
  nodeCheck(path.join(root, "tools", "godot-web-minigame-template", "validate-template.cjs"));
  const packageToolSource = fs.readFileSync(path.join(root, "tools", "package-wechat-minigame", "package-wechat-minigame.cjs"), "utf8");
  assert.doesNotMatch(
    packageToolSource,
    /removeGeneratedFunctionSource/,
    "profile-specific game.js generation should not rely on a hand-written JS function pruner.",
  );
  assert.match(
    packageToolSource,
    /const requiredSmoke = \{[\s\S]*op: "typed\.method\.call"[\s\S]*target: "BasketballController"[\s\S]*dispatcherBackend: "web-wasm-typed-abi"[\s\S]*result: "typed-abi-smoke-passed"[\s\S]*\};/,
    "basketball commercial smoke must prove typed ABI dispatch before logging success.",
  );
  assert.doesNotMatch(
    packageToolSource,
    /papi\.object\.call|papi\.node\.get|const beforeScore = initialState\.score|const afterScore = scoredState && scoredState\.score/,
    "basketball commercial smoke must not use host-side PAPI state reads.",
  );

  const gameJs = read("game.js");
  assert.match(gameJs, /require\("\.\/adapter\/puerts-minigame-compat\.js"\)/);
  assert.match(gameJs, /require\("\.\/godot-sdk\/index\.js"\)/);
  assert.match(gameJs, /require\("\.\/adapter\/wechat-godot-adapter\.js"\)/);
  assert.match(gameJs, /require\("\.\/godot\/index\.js"\)/);
  assert.ok(
    gameJs.indexOf('require("./godot-sdk/index.js")') < gameJs.indexOf('require("./adapter/wechat-godot-adapter.js")'),
    "Godot SDK must be initialized before the WeChat Godot adapter.",
  );
  assert.match(gameJs, /executable:\s*"godot\/index"/);
  if (remoteMode) {
    assert.match(gameJs, /mainPack:\s*"godot\/index\.pck"/);
  } else {
    assert.match(gameJs, /mainPack:\s*"godot\/index\.pck\.bin\.txt"/);
    assert.doesNotMatch(gameJs, /mainPack:\s*"godot\/index\.pck"/);
  }
  assert.match(
    gameJs,
    /gdextensionLibs:\s*\[\s*"godot\/jsbradge_runtime\.wasm"\s*\]/,
    "微信包必须显式把 C++ dispatcher side module 路径传给 Godot Engine。",
  );
  assert.match(gameJs, /args:\s*Array\.isArray\(root\.__jsbradgeRenderStrategy\.engineArgs\)/);
  assert.match(gameJs, /startGame\(\)/);
  assert.doesNotMatch(gameJs, /document\.createElement/);
  assert.match(gameJs, /__jsbradgeRuntimeLogEndpoint/);
  assert.match(gameJs, /__jsbradgeRuntimeLogSession/);
  assert.match(gameJs, /__jsbradgeRenderStrategy/);
  assert.match(gameJs, /__jsbradgeMiniGameProfile/);
  assert.match(gameJs, /render-strategy-selected/);
  assert.match(gameJs, /profile-selected/);
  assert.match(gameJs, new RegExp(escapeRegExp(expectedProfile.name)));
  assert.match(gameJs, new RegExp(escapeRegExp(expectedProfile.godotMainScene)));
  assert.match(gameJs, new RegExp(escapeRegExp(expectedRenderStrategy.mode)));
  assert.doesNotMatch(gameJs, /engineArgs":\s*\[\s*"--headless"\s*\]/);
  assert.match(gameJs, /__jsbradgeEmbeddedGodotAssets/);
  assert.match(gameJs, /__jsbradgeCompressedGodotWasmAssets/);
  assert.match(gameJs, /jsbradge-runtime-log-/);
  assert.match(gameJs, /__jsbradgeRuntimeLogs/);
  assert.match(gameJs, /__jsbradgeRecordRuntimeLog/);
  assert.match(gameJs, /jsbradge-startup-summary/);
  assert.match(
    gameJs,
    /debugProbeRoots:\s*describeDebugProbeRoots\(\)/,
    "WeChat startup summary must include debugProbeRoots so DevTools screenshots prove whether adapter diagnostics are installed in the mini-game runtime.",
  );
  assert.match(
    gameJs,
    /function describeDebugProbeRoots\(\)/,
    "WeChat package must define startup debug probe root diagnostics.",
  );
  assert.match(gameJs, /schemaVersion:\s*1|schemaVersion":\s*1/);
  assert.match(gameJs, /wechat-jsvm/);
  assert.match(gameJs, /minigame-host/);
  assert.match(gameJs, /typescript/);
  assert.match(gameJs, /godot-webgl-direct/);
  assert.doesNotMatch(
    gameJs,
    /for \((?:const|let|var) [^)]* of /,
    "WeChat game.js must not emit for...of because WeChat DevTools may inject @babel/runtime helpers that are not available in the commercial game package.",
  );
  assert.match(gameJs, /__jsbradgeTypedAbiSmoke/);
  assert.match(gameJs, /function shouldRunTypedAbiSmoke\(\)/);
  assert.doesNotMatch(
    gameJs,
    /__jsbradgeRuntimeLogEndpoint\s*\|\|\s*root\.__jsbradgeRuntimeLogSession/,
    "WeChat persistent runtime log session must not enable typed ABI smoke because manual diagnostics must not mutate basketball gameplay state.",
  );
  assert.match(gameJs, /root\.__jsbradgeTypedAbiSmokeEnabled\s*=/);
  assert.match(gameJs, /__jsbradgeRuntimeLogEndpoint\s*\|\|\s*root\.__jsbradgeTypedAbiSmokeEnabled/);
  assert.match(gameJs, /root\.__jsbradgeInputTraceEnabled\s*=/);
  assert.match(gameJs, /function shouldTraceTypedInput\(/);
  assert.match(gameJs, /wechat-typed-input-call/);
  assert.match(gameJs, /typed-abi-smoke-skipped/);
  assert.match(gameJs, /normalizeGodotEvent/);
  assert.match(gameJs, /godot-event-ignored/);
  assert.match(gameJs, /function installGodotEventReceiverRoots\(\)/);
  assert.match(gameJs, /root\.__jsbradgeReceiveGodotEvent\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /wechatWindow\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /gameGlobal\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /__jsbradgeLoadPuertsMiniGameModule/);
  assert.match(gameJs, /__jsbradgeGodotWasmFunctionWrappers/);
  assert.match(gameJs, /"ppp": "godot\/jsbradge-wasm-function-wrappers\/jsfunc-ppp\.wasm"/);
  assert.match(gameJs, /entry\.mjs/);
  assert.match(gameJs, /puerts-minigame-entry-loaded/);
  assert.match(gameJs, /runTypedAbiRuntimeSmoke/);
  assert.match(gameJs, /__jsbradgeGodotTypedDispatcher/);
  assert.match(gameJs, /dispatchTypedAbiThroughGodotJson/);
  assert.match(gameJs, /root\.__jsbradgeDispatchJson/);
  assert.match(gameJs, /type:\s*"api_call"/);
  assert.match(gameJs, /payload:\s*\{\s*op:\s*String\(payload\.op \|\| ""\)/);
  assert.match(gameJs, /typed-abi-dispatcher-ready/);
  assert.match(gameJs, /godot-start-typed-abi-smoke-skipped/);
  assert.match(gameJs, /typed-abi-smoke-passed/);
  assert.match(gameJs, /elapsedMs:\s*smokeCompletedAt - smokeStartedAt/);
  assert.match(gameJs, /const requiredSmoke = \{/);
  assert.match(gameJs, /op:\s*"typed\.method\.call"/);
  assert.match(gameJs, /target:\s*"BasketballController"/);
  assert.match(gameJs, /assertTypedAbiSmokeDispatcherBackend/);
  assert.match(gameJs, /dispatcherBackend:\s*"web-wasm-typed-abi"/);
  assert.match(gameJs, /Typed ABI smoke dispatcher backend mismatch/);
  const behaviourBridgeIndex = gameJs.indexOf("function createGodotJsBehaviourBridge()");
  assert.notStrictEqual(behaviourBridgeIndex, -1, "WeChat package must include the TS BehaviourHost bridge.");
  const behaviourContextIndex = gameJs.indexOf("function createGodotJsBehaviourContext", behaviourBridgeIndex);
  assert.notStrictEqual(behaviourContextIndex, -1, "WeChat package must include the TS BehaviourHost context after the bridge.");
  const behaviourBridgeSource = gameJs.slice(behaviourBridgeIndex, behaviourContextIndex);
  assert.doesNotMatch(
    behaviourBridgeSource,
    /callTypedAbiSmoke/,
    "WeChat TS BehaviourHost production calls must not use the typed ABI smoke helper; smoke backend assertions must stay limited to explicit smoke tests.",
  );
  assert.match(
    behaviourBridgeSource,
    /callGodotTypedAbiFromBehaviour[\s\S]*?callGodotTypedAbi\(/,
    "WeChat TS BehaviourHost production calls must dispatch through the production typed ABI helper.",
  );
  assert.match(gameJs, /classifyGodotRendererBlocker/);
  assert.match(gameJs, /godot-render-blocked/);
  assert.match(gameJs, /webgl_fragment_uniform_vectors_exceeded/);
  assert.doesNotMatch(gameJs, /papi\.node\.get/);
  assert.doesNotMatch(gameJs, /papi\.object\.call/);
  assert.match(gameJs, /ignoreRuntimeLogRequestFailure/);
  assert.match(gameJs, /persistentPaths:\s*\[\]/);
  assert.match(gameJs, /game-entry/);
  assert.match(gameJs, /wechat-godot-boot-started/);
  assert.match(gameJs, /wechat-typed-abi-smoke-started/);
  assert.match(gameJs, /puerts-minigame-compat-required/);
  assert.match(gameJs, /adapter-required/);
  assert.match(gameJs, /installGodotJsBehaviourRuntime/);
  assert.ok(
    gameJs.indexOf('recordRuntimeLog("info", "adapter-required"') < gameJs.indexOf("installGodotJsBehaviourRuntime();"),
    "WeChat TS behaviour runtime must be installed after wechat-godot-adapter so real touch input follows the same adapter-first path as Douyin.",
  );
  assert.doesNotMatch(
    gameJs,
    /context\.input|input:\s*\{\s*mouseDown|mouseDown|mouseUp|touchCount/,
    "WeChat commercial BehaviourHost context must not expose legacy host-owned input state.",
  );
  assert.doesNotMatch(gameJs, /godot-js-behaviour-input-event/);
  assert.doesNotMatch(gameJs, /__jsbradgeGodotJsBehaviourInputCounts/);
  assert.doesNotMatch(gameJs, /dispatchGodotJsBehaviourTouchEvent/);
  assert.doesNotMatch(gameJs, /wechat\.touch_start/);
  assert.doesNotMatch(gameJs, /basketball-touch-input-observed/);
  assert.doesNotMatch(gameJs, /basketball-shot-state-changed/);
  assert.doesNotMatch(gameJs, /basketball-ts-shot/);
  assert.match(gameJs, /godot-js-behaviour-host-installed/);
  assert.match(gameJs, /Basketball behaviour host is missing for score smoke\./);
  assert.match(gameJs, /basketball-ts-prescore/);
  assert.match(gameJs, /basketball-ts-score/);
  assert.match(gameJs, /basketball-score-chain-observed/);
  assert.match(gameJs, /typed-abi-basketball-smoke-passed/);
  assert.match(
    gameJs,
    /if \(!shouldRunTypedAbiSmoke\(\)\)[\s\S]*manual-commercial-runtime[\s\S]*typed-abi-smoke-skipped[\s\S]*Promise\.resolve/,
    "manual WeChat commercial runtime must not auto-run typed ABI smoke or mutate the basketball game state.",
  );
  const smokeGuardIndex = gameJs.indexOf("if (!shouldRunTypedAbiSmoke())");
  const godotStartedIndex = gameJs.indexOf('recordRuntimeLog("info", "godot-started"');
  const startupSummaryIndex = gameJs.indexOf('recordRuntimeLog("info", "jsbradge-startup-summary"');
  assert.ok(smokeGuardIndex >= 0, "WeChat package must keep typed ABI smoke behind an explicit runtime-log endpoint/session guard.");
  assert.ok(godotStartedIndex >= 0, "WeChat package must record godot-started in normal commercial startup.");
  assert.ok(startupSummaryIndex >= 0, "WeChat package must record jsbradge-startup-summary in normal commercial startup.");
  assert.ok(
    godotStartedIndex < smokeGuardIndex,
    "WeChat commercial startup must record godot-started before deciding whether to skip typed ABI smoke.",
  );
  assert.ok(
    startupSummaryIndex < smokeGuardIndex,
    "WeChat commercial startup must record jsbradge-startup-summary before deciding whether to skip typed ABI smoke.",
  );
  assertBasketballTsFirstRuntime(gameJs, manifest);
  if (expectedProfile.name === "basketball") {
    const expectedPckTarget = remoteMode ? "godot/index.pck" : "godot/index.pck.bin.txt";
    const pckAsset = manifest.assets.find(asset => asset.target === expectedPckTarget);
    assert.ok(pckAsset, `Basketball package manifest must include ${expectedPckTarget}.`);
    assert.strictEqual(
      pckAsset.packaging,
      remoteMode ? "remote" : "local",
      "Basketball WeChat runtime must load the Godot pck through the active package asset mode.",
    );
    if (remoteMode) {
      assert.ok(pckAsset.remoteUrl, "Basketball remote godot/index.pck must include remoteUrl.");
      assert.ok(
        !fs.existsSync(path.join(packageDir, "godot", "index.pck")),
        "Remote godot/index.pck must not be copied into the mini-game package.",
      );
      assert.ok(gameJs.includes(pckAsset.remoteUrl), "game.js must include the remote godot/index.pck URL.");
    } else {
      assert.ok(
        fs.existsSync(path.join(packageDir, "godot", "index.pck.bin.txt")),
        "Local basketball package must include the WeChat-whitelisted pck payload.",
      );
      assert.strictEqual(pckAsset.remoteUrl, undefined);
      assert.ok(gameJs.includes("godot/index.pck.bin.txt"), "game.js must reference the local pck package path.");
    }
    assertWechatCompatibleBasketballTextureImport();
    assert.strictEqual(
      manifest.profile.acceptanceRole,
      "wechat-commercial-basketball",
      "basketball profile must be the commercial WeChat acceptance profile.",
    );
    assert.deepStrictEqual(manifest.profile.commercialPolicy, {
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      puertsTsOwnsBusinessLogic: true,
      canvasFallbackAllowed: false,
      directVisualOverlayAllowed: false,
    });
    assert.strictEqual(
      manifest.godot.renderStrategy.mode,
      "godot-webgl-direct",
      "basketball commercial WeChat package must use Godot WebGL direct rendering, not headless validation.",
    );
    assert.deepStrictEqual(
      manifest.godot.renderStrategy.engineArgs,
      [],
      "basketball commercial WeChat package must not pass --headless because it would render a black screen.",
    );
    assert.strictEqual(manifest.godot.renderStrategy.godotRendererExpected, true);
    assert.strictEqual(manifest.godot.renderStrategy.screenCanvasVisualFallback, false);
    assert.ok(
      !manifest.godot.renderStrategy.expectedRuntimeLogs.some(source => /^wechat-canvas-visual-/.test(source)),
      "basketball commercial render strategy must not expect WeChat canvas visual fallback logs.",
    );
    assert.doesNotMatch(gameJs, /__jsbradgeVisualBridgeDemo/);
    assert.doesNotMatch(gameJs, /basketball-canvas-validation-ready/);
    assert.doesNotMatch(gameJs, /startBasketballCanvasValidationDemo/);
    assert.doesNotMatch(gameJs, /papi-visual-demo-ready/);
    assert.doesNotMatch(gameJs, /papi-visual-demo-tick/);
    assert.doesNotMatch(gameJs, /wechat-canvas-visual-ready/);
    assert.doesNotMatch(gameJs, /wechat-canvas-visual-disabled/);
    assert.doesNotMatch(gameJs, /startWechatCanvasVisualRenderer/);
    assert.doesNotMatch(gameJs, /drawWechatCanvasVisual2d/);
    assert.doesNotMatch(gameJs, /drawWechatCanvasVisualWebGL/);
  }
  if (remoteMode) {
    assert.match(gameJs, /__jsbradgeRemoteGodotAssets/);
    assert.match(gameJs, /godot\/index\.wasm/);
    assert.match(gameJs, /godot\/index\.pck/);
    const remoteAssetMap = extractRemoteAssetMap(gameJs);
    for (const asset of manifest.assets.filter(item => item.packaging === "remote")) {
      assert.strictEqual(remoteAssetMap[asset.target], asset.remoteUrl, `game.js remote asset map mismatch: ${asset.target}`);
      assert.match(remoteAssetMap[asset.target], /\?v=[a-f0-9]{12}$/, `Remote Godot asset URL must be cache-busted: ${asset.target}`);
    }
    const embeddedAssetMap = extractEmbeddedAssetMap(gameJs);
    const embeddedRemoteAssets = manifest.assets.filter(item => item.packaging === "remote" && item.embeddedInGameJs);
    for (const asset of embeddedRemoteAssets) {
      assert.ok(embeddedAssetMap[asset.target], `game.js embedded asset map is missing: ${asset.target}`);
    }
  }
  if (!remoteWasmEnabled) {
    const compressedWasmMap = extractCompressedWasmMap(gameJs);
    assert.strictEqual(
      compressedWasmMap["godot/index.wasm"],
      "godot/index.wasm.br",
      "game.js should prefer the generated package-local .wasm.br for WXWebAssembly.",
    );
    assert.strictEqual(
      compressedWasmMap["godot/index.side.wasm"],
      "godot/index.side.wasm.br",
      "game.js should prefer the generated package-local side-module .wasm.br for WXWebAssembly.",
    );
    assert.strictEqual(
      compressedWasmMap["godot/jsbradge_runtime.wasm"],
      "godot/jsbradge_runtime.wasm.br",
      "game.js should prefer the generated package-local C++ dispatcher .wasm.br for WXWebAssembly.",
    );
  }

  const adapterJs = read("adapter/wechat-godot-adapter.js");
  const compatJs = read("adapter/puerts-minigame-compat.js");
  assert.match(compatJs, /__tgjsSetPromiseRejectCallback/);
  assert.match(compatJs, /wxRequire/);
  assert.match(compatJs, /puerts_minigame_js_resources/);
  const entryJs = read("puerts_minigame_js_resources/entry.mjs.js");
  const resourcesManifest = readJson("puerts_minigame_js_resources/jsbradge.minigame-resources.json");
  const scriptSlotManifest = readJson("puerts_minigame_js_resources/godot-script-slots.json");
  const staleWebScenePattern = /basketball_demo_web|basketball_ball_web/;
  assert.doesNotMatch(JSON.stringify(scriptSlotManifest), staleWebScenePattern);
  assert.doesNotMatch(gameJs, staleWebScenePattern);
  assert.doesNotMatch(JSON.stringify(manifest), staleWebScenePattern);
  assert.strictEqual(resourcesManifest.commercial, true);
  assert.strictEqual(resourcesManifest.defaultResourceGenerated, false);
  assert.strictEqual(resourcesManifest.mode, "tsc");
  assert.ok(resourcesManifest.resources.includes("entry.js"));
  assert.ok(resourcesManifest.resources.includes("entry.mjs.js"));
  assert.ok(
    String(resourcesManifest.sourceDir || "").replace(/\\/g, "/").endsWith(expectedProfile.resourceSourceDir),
    `mini-game resource source should end with ${expectedProfile.resourceSourceDir}`,
  );
  assert.strictEqual(scriptSlotManifest.embeddedJsEngineIncluded, false);
  assert.ok(scriptSlotManifest.scripts.some(script => script.className === "JSNativeScriptDemo"));
  assert.ok(scriptSlotManifest.scripts.some(script => script.className === "CommercialAuthoringDemo"));
  assert.ok(scriptSlotManifest.resources.some(resource => resource.resource === "scripts/ts/JSNativeScriptDemo.ts"));
  assert.ok(scriptSlotManifest.resources.some(resource => resource.resource === "../sample-game/puerts-basketball/jsbradge.bundle.json"));
  assert.ok(scriptSlotManifest.resources.some(resource => resource.resource === "scripts/ts/CommercialAuthoringDemo.ts"));
  assert.ok(scriptSlotManifest.resources.some(resource => resource.resource === "../sample-game/commercial-ts-authoring/jsbradge.bundle.json"));
  assert.ok(scriptSlotManifest.resources.some(resource => resource.resource === "../sample-game/commercial-ts-authoring/entry.js"));
  assert.ok(
    scriptSlotManifest.packageResources.some(resource =>
      resource.resource === "scripts/ts/CommercialAuthoringDemo.ts" &&
      resource.businessOwner === "typescript"
    ),
  );
  const commercialScript = read("puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts");
  assert.match(commercialScript, /@jsbradge class CommercialAuthoringDemo/);
  assert.match(commercialScript, /@jsbradge manifest res:\/\/\.\.\/sample-game\/commercial-ts-authoring\/jsbradge\.bundle\.json/);
  assert.match(commercialScript, /@jsbradge owner typescript/);
  const commercialBundle = readJson("puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json");
  const commercialEntry = read("puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/entry.js");
  assert.strictEqual(commercialBundle.owner, "typescript");
  assert.match(commercialEntry, /CommercialAuthoringDemo/);
  assert.match(commercialEntry, /event:\s*"input"/);
  assert.ok(
    commercialBundle.scripts.some(script =>
      script.className === "CommercialAuthoringDemo" &&
      script.source === "res://scripts/ts/CommercialAuthoringDemo.ts"
    ),
  );
  const hasBehaviourHostEntry = /createGodotJsBehaviourHost/.test(entryJs);
  assert.ok(hasBehaviourHostEntry, "entry.mjs.js should expose the Puerts-style behaviour host.");
  assert.match(entryJs, /JSGameManager/);
  assert.match(entryJs, /JSBallBehaviour/);
  assert.ok(resourcesManifest.resources.includes("JSGameManager.js"));
  assert.ok(resourcesManifest.resources.includes("JSBallBehaviour.js"));
  assert.ok(resourcesManifest.resources.includes("Base/godot.js"));
  assert.ok(resourcesManifest.resources.includes("Base/base.js"));
  assert.doesNotMatch(compatJs, /Reporter|thirdErrorReport|errorReport/);
  assert.match(adapterJs, /HTMLCanvasElement/);
  assert.match(adapterJs, /fetchMiniGameFile/);
  assert.match(adapterJs, /fetch-local/);
  assert.match(adapterJs, /fetch-wasm-path-only/);
  assert.match(adapterJs, /readEmbeddedAsset/);
  assert.match(adapterJs, /decodeBase64ToArrayBuffer/);
  assert.match(adapterJs, /resolveRemoteAssetUrl/);
  assert.match(adapterJs, /createDataUrlFromBlob/);
  assert.match(adapterJs, /MiniReadableStream/);
  assert.match(adapterJs, /MiniResponse\.prototype\.abort/);
  assert.match(adapterJs, /jsbradge-runtime-log-/);
  assert.match(adapterJs, /MiniHeaders\.prototype\.forEach/);
  assert.match(adapterJs, /__jsbradgeCreateCanvas/);
  assert.match(adapterJs, /__jsbradgeInstantiateWasm/);
  assert.match(adapterJs, /__jsbradgeResolveWasmBufferUrl/);
  assert.match(adapterJs, /__jsbradgeWechatInputLifecycle/);
  assert.match(adapterJs, /onTouchStart/);
  assert.match(adapterJs, /onTouchCancel/);
  assert.match(adapterJs, /onWindowResize/);
  assert.match(adapterJs, /wechat-input-lifecycle-installed/);
  assert.match(adapterJs, /wechat-adapter-started/);
  assert.match(adapterJs, /installWebAssemblyBridge/);
  assert.match(adapterJs, /WXWebAssembly/);
  assert.match(adapterJs, /__jsbradgePathBasedInstantiate/);
  assert.match(adapterJs, /webassembly-instantiate-package-path/);
  assert.match(adapterJs, /ignoreRuntimeLogRequestFailure/);
  assert.doesNotMatch(adapterJs, /abort-suppressed/);
  assert.doesNotMatch(adapterJs, /installWechatRequestAbortGuard/);
  assert.doesNotMatch(adapterJs, /guardKnownHostAbortPromise/);
  assert.doesNotMatch(adapterJs, /__tgjsSetPromiseRejectCallback/);
  assert.doesNotMatch(adapterJs, /showModal/);

  const godotRuntimeJs = read("godot/index.js");
  assert.match(godotRuntimeJs, /__jsbradgeInitGodotModule\(module, moduleArg, config, startOptions\)/);
  assert.match(godotRuntimeJs, /module\.initConfig\(runtimeConfig\)/);
  assert.match(godotRuntimeJs, /module\.initFS\(persistentPaths\)/);
  assert.match(godotRuntimeJs, /resolveGodotCanvas\(config, startOptions\)/);
  const templateReport = validateGodotWebMiniGameTemplate({
    runtimeJsPath: path.join(packageDir, "godot", "index.js"),
  });
  assert.strictEqual(templateReport.status, "passed");
  assert.strictEqual(templateReport.godotVersion, "4.6.2");
  assert.match(godotRuntimeJs, /__jsbradgeGodotWebAssembly/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotNavigator/);
  assert.match(godotRuntimeJs, /__jsbradgeSetGodotDocumentTitle/);
  assert.match(godotRuntimeJs, /godot-document-title-skipped/);
  assert.doesNotMatch(godotRuntimeJs, /document\.title\s*=\s*title/);
  assert.match(godotRuntimeJs, /__jsbradgeAbortGodotFetchResponse/);
  assert.match(godotRuntimeJs, /__jsbradgeCanUseEmscriptenInstantiateStreaming/);
  assert.strictEqual(templateReport.preloader.streamErrorPatchRequired, false);
  assert.strictEqual(templateReport.preloader.streamErrorPatch, true);
  assert.match(godotRuntimeJs, /__jsbradgeReportGodotPreloaderStreamError\(error\)/);
  assert.doesNotMatch(
    godotRuntimeJs,
    /onloadprogress\(reader, controller\)\.then\(function \(\) \{\s*controller\.close\(\);\s*\}\);/m,
  );
  assert.match(godotRuntimeJs, /godot-window-icon-skipped/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotAudioWorkletDisabled/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotAudioPositionWorkletDisabled/);
  assert.match(godotRuntimeJs, /godot-audioworklet-disabled/);
  assert.match(godotRuntimeJs, /godot-audio-position-worklet-disabled/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotHasWebGL/);
  assert.match(godotRuntimeJs, /godot-webgl-probe-forced/);
  assert.match(godotRuntimeJs, /__jsbradgePrepareGodotWebGLContextAttributes/);
  assert.match(godotRuntimeJs, /godot-webgl-direct-screen-canvas/);
  assert.doesNotMatch(godotRuntimeJs, /GodotAudio\.ctx&&GodotAudio\.ctx\.audioWorklet\?1:0/);
  assert.doesNotMatch(godotRuntimeJs, /audioPositionWorkletPromise=ctx\.audioWorklet\.addModule/);
  assert.doesNotMatch(godotRuntimeJs, /document\.createElement\("canvas"\)\.getContext\(p_version===2\?"webgl2":"webgl"\)/);
  assert.doesNotMatch(godotRuntimeJs, /response\.abort\(\)\}\)\.catch/);
  assert.match(godotRuntimeJs, /__jsbradgeInstantiateWasm/);
  assert.match(godotRuntimeJs, /__jsbradgePathBasedInstantiate/);
  assert.match(godotRuntimeJs, /bindWebAssemblyInstantiate\(source, bridge\)/);
  assert.match(godotRuntimeJs, /__jsbradgeResolveWasmBufferUrl/);
  assert.doesNotMatch(godotRuntimeJs, /bindMethod\(source, bridge, "instantiate"\)/);
  assert.match(godotRuntimeJs, /__jsbradgeIsGodotWasmTableSetTypeError\(err\)/);
  assert.match(godotRuntimeJs, /__jsbradgeConvertJsFunctionToWasm\(func,sig,bytes\)/);
  assert.match(godotRuntimeJs, /__jsbradgeResolveGodotWasmFunctionWrapperPath\(sig,bytes\)/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotWasmFunctionWrappers/);
  assert.match(godotRuntimeJs, /godot\/jsbradge-wasm-function-wrappers\/jsfunc-/);
  assert.doesNotMatch(godotRuntimeJs, /wx\.env\.USER_DATA_PATH/);
  assert.doesNotMatch(godotRuntimeJs, /fsManager\.writeFileSync\(filePath, buffer\)/);
  assert.doesNotMatch(
    godotRuntimeJs,
    /var module=new WebAssembly\.Module\(bytes\);var instance=new WebAssembly\.Instance\(module,\{e:\{f:func\}\}\)/,
    "WeChat package must not use Emscripten's bytes-only wasm function wrapper path.",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /if\(!\(err instanceof TypeError\)\)\{throw err\}/,
    "微信包不能只依赖 err instanceof TypeError；WXWebAssembly 抛出的 TypeError 可能来自不同 realm。",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /__jsbradgeResolveGodotDlinkImport\(prop,wasmImports\)/,
    "微信包禁止恢复 TLS weak import JS no-op patch；该 patch 会污染 wasmImports 并触发 WebAssembly.Table.set()。",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /__jsbradgeIsGodotDlinkTlsInitSymbol/,
    "微信包禁止恢复 TLS weak import JS no-op patch；_ZTH* weak import 应保持 Emscripten 原语义。",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /godot-dlink-tls-init-noop-installed/,
    "微信包禁止恢复 TLS weak import JS no-op patch；不能用无业务语义 noop 掩盖 dlink ABI 问题。",
  );
  assert.match(godotRuntimeJs, /__jsbradgeResolveGodotDylibName\(libName,dynamicLibraries,LDSO\)/);
  assert.match(godotRuntimeJs, /godot-dylib-name-resolved/);
  assert.match(godotRuntimeJs, /__jsbradgeGodotDylibPendingLoads/);
  assert.match(godotRuntimeJs, /__jsbradgeRememberGodotDylibPendingLoad/);
  assert.match(godotRuntimeJs, /__jsbradgeGetGodotDylibPendingLoad/);
  assert.match(godotRuntimeJs, /__jsbradgeForgetGodotDylibPendingLoad/);
  assert.match(godotRuntimeJs, /godot-dylib-load-coalesced/);
  assert.match(
    godotRuntimeJs,
    /dso&&dso\.exports==="loading"\)/,
    "微信包 Godot runtime 必须先识别 pending GDExtension side module，不能直接触发 Emscripten abort。",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /dso&&dso\.exports==="loading"&&flags\.loadAsync/,
    "微信包 Godot runtime 必须覆盖同步 dlopen，不能只覆盖异步 loadAsync。",
  );
  assert.match(godotRuntimeJs, /var jsbradgeLoadDylibsPromise=loadDylibs\(\)/);
  assert.match(
    godotRuntimeJs,
    /return jsbradgeLoadDylibsPromise\.then\(\(\)=>wasmExports\)/,
    "微信包 Godot runtime 必须等待 side module 加载完成后再完成启动。",
  );
  assert.match(
    godotRuntimeJs,
    /__jsbradgeEmitGodotRunDependencyEvent/,
    "微信包 Godot runtime 必须把 run dependency 等待诊断降级为 JsBradge 运行时诊断，避免正常 side module 等待显示为 DevTools error。",
  );
  assert.doesNotMatch(
    godotRuntimeJs,
    /err\("still waiting on run dependencies:"\)/,
    "微信包 Godot runtime 不能把正常 run dependency 等待诊断输出为 console.error。",
  );
  assert.match(godotRuntimeJs, /Chrome\/120\.0\.0\.0/);

  const readme = read("README.md");
  assert.match(readme, new RegExp(escapeRegExp(expectedAppId)));
  assert.match(readme, new RegExp(escapeRegExp(expectedProjectName)));
  if (expectedAppId !== defaultMiniGameAppId) {
    assert.doesNotMatch(readme, /touristappid|占位 appid/);
  }
  if (expectedProfile.name === "basketball") {
    assert.doesNotMatch(readme, /微信屏幕 canvas 绘制/);
    assert.match(readme, /godot-webgl-direct/);
    assert.match(readme, /Godot WebGL owns the screen canvas directly/);
  }
  assert.match(readme, /真机运行、上传审核、WebGL、音频、输入和文件系统兼容仍需要后续验证/);

  await validatePuertsCompatSandbox();
  await validateAdapterSandbox();

  console.log("微信小游戏包验证通过。");
}

function expectedMiniGameAppId() {
  const value = (process.env.WECHAT_MINIGAME_APPID || "").trim();
  if (!value) {
    return defaultMiniGameAppId;
  }
  assert.match(value, /^wx[a-zA-Z0-9]{16}$/);
  return value;
}

function expectedRemoteAssetBaseUrl() {
  const value = (process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || "").trim();
  if (!value) {
    return "";
  }
  const url = new URL(value);
  assert.ok(url.protocol === "https:" || url.protocol === "http:");
  return value.replace(/\/+$/, "");
}

function expectedRuntimeLogEndpointValue() {
  const value = (process.env.WECHAT_MINIGAME_RUNTIME_LOG_ENDPOINT || "").trim();
  if (!value) {
    return "";
  }
  const url = new URL(value);
  assert.ok(url.protocol === "https:" || url.protocol === "http:");
  return value;
}

function expectedRuntimeLogSession() {
  return (process.env.WECHAT_MINIGAME_RUNTIME_LOG_SESSION || "").trim().replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
}

function expectedRenderStrategyValue() {
  return resolveRenderStrategy(process.env);
}

function expectedRenderStrategyForProfile(renderStrategy, profile) {
  if (!profile || profile.name !== "basketball" || !profile.commercialPolicy || profile.commercialPolicy.canvasFallbackAllowed !== false) {
    return renderStrategy;
  }
  return {
    ...renderStrategy,
    screenCanvasVisualFallback: false,
    expectedRuntimeLogs: Array.isArray(renderStrategy.expectedRuntimeLogs)
      ? renderStrategy.expectedRuntimeLogs.filter(source => !/^wechat-canvas-visual-/.test(String(source || "")))
      : [],
  };
}

function expectedMiniGameProfile(manifest) {
  const profiles = {
    basketball: {
      name: "basketball",
      resourceSourceDir: "sample-game/puerts-basketball",
      godotMainScene: "res://scenes/basketball/basketball_demo.tscn",
    },
  };
  const requested = (process.env.JSBRADGE_WECHAT_PROFILE || (manifest.profile && manifest.profile.name) || "basketball")
    .trim()
    .toLowerCase();
  const normalized = requested === "puerts-basketball" ? "basketball" : requested;
  assert.ok(profiles[normalized], `Invalid JSBRADGE_WECHAT_PROFILE: ${requested}`);
  return profiles[normalized];
}

function expectedRemoteWasmEnabled() {
  return (process.env.WECHAT_MINIGAME_REMOTE_WASM || "").trim() === "1";
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function read(relativePath) {
  return fs.readFileSync(path.join(packageDir, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function collectRelativeFiles(dir) {
  return walkFiles(dir)
    .map(filePath => path.relative(dir, filePath).replace(/\\/g, "/"))
    .sort();
}

function assertGodotSdkPackageMatchesSource() {
  const packagedSdkDir = path.join(packageDir, "godot-sdk");
  const packagedFiles = collectRelativeFiles(packagedSdkDir);
  const sourceFiles = collectRelativeFiles(godotSdkSourceDir);
  assert.deepStrictEqual(
    packagedFiles,
    sourceFiles,
    "Packaged godot-sdk files must exactly match source godot-sdk files.",
  );
  for (const relativePath of sourceFiles) {
    assert.strictEqual(
      fileSha256(path.join(packagedSdkDir, relativePath)),
      fileSha256(path.join(godotSdkSourceDir, relativePath)),
      `Packaged godot-sdk file content mismatch: ${relativePath}`,
    );
  }
}

function assertSharedSdkPackageMatchesSource() {
  const packagedSharedSdkDir = path.join(packageDir, "mini-game-host", "shared-sdk");
  const packagedFiles = collectRelativeFiles(packagedSharedSdkDir);
  const sourceFiles = collectRelativeFiles(sharedSdkSourceDir);
  assert.deepStrictEqual(
    packagedFiles,
    sourceFiles,
    "Packaged shared SDK files must exactly match source shared SDK files.",
  );
  for (const relativePath of sourceFiles) {
    assert.strictEqual(
      fileSha256(path.join(packagedSharedSdkDir, relativePath)),
      fileSha256(path.join(sharedSdkSourceDir, relativePath)),
      `Packaged shared SDK file content mismatch: ${relativePath}`,
    );
  }
}

function fileSha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertNoSharedImportedMemory(filePath, message) {
  const imports = readWasmMemoryImports(fs.readFileSync(filePath), filePath);
  const shared = imports.filter(item => item.shared);
  assert.deepStrictEqual(
    shared,
    [],
    `${message} Shared imported memories: ${shared.map(item => `${item.module}.${item.name}`).join(", ")}`,
  );
}

function currentHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function createExpectedTsBundleManifest(profile) {
  const resourcesManifestPath = "puerts_minigame_js_resources/jsbradge.minigame-resources.json";
  const resourcesManifest = readJson(resourcesManifestPath);
  const source = profile.resourceSourceDir || normalizeResourceSourceDir(resourcesManifest.sourceDir);
  const manifest = profile.name === "basketball"
    ? "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json"
    : resourcesManifestPath;
  const modulePaths = profile.name === "basketball"
    ? JSON.parse(fs.readFileSync(path.join(packageDir, manifest), "utf8")).modules
    : resourcesManifest.resources;
  const modules = modulePaths.map(modulePath => ({
    path: modulePath,
    digest: fileSha256(path.join(packageDir, "puerts_minigame_js_resources", modulePath)),
  }));
  const canonical = {
    source,
    manifest,
    manifestDigest: fileSha256(path.join(packageDir, manifest)),
    modules,
  };
  return {
    ...canonical,
    digest: crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex"),
  };
}

function normalizeResourceSourceDir(sourceDir) {
  const relative = path.relative(root, String(sourceDir || "")).replace(/\\/g, "/");
  return relative && !relative.startsWith("..") ? relative : String(sourceDir || "");
}

function readSourceGodotSdkMetadata() {
  const sdkPath = path.join(godotSdkSourceDir, "sdk.js");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require() {
      return {};
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(sdkPath, "utf8"), sandbox, { filename: sdkPath });
  assert.strictEqual(typeof sandbox.module.exports.VERSION, "string", "Source godot-sdk sdk.js must export VERSION.");
  assert.ok(Array.isArray(sandbox.module.exports.MODULES), "Source godot-sdk sdk.js must export MODULES.");
  assert.ok(sandbox.module.exports.STAGE_B, "Source godot-sdk sdk.js must export STAGE_B.");
  assert.strictEqual(sandbox.module.exports.STAGE_B.coreApi, true, "Source godot-sdk STAGE_B.coreApi must be true.");
  assert.ok(sandbox.module.exports.STAGE_C, "Source godot-sdk sdk.js must export STAGE_C.");
  assert.strictEqual(
    sandbox.module.exports.STAGE_C.mediaResource,
    true,
    "Source godot-sdk STAGE_C.mediaResource must be true.",
  );
  assert.ok(sandbox.module.exports.STAGE_D, "Source godot-sdk sdk.js must export STAGE_D.");
  assert.strictEqual(
    sandbox.module.exports.STAGE_D.platformExtensions,
    true,
    "Source godot-sdk STAGE_D.platformExtensions must be true.",
  );
  assert.ok(sandbox.module.exports.STAGE_E, "Source godot-sdk sdk.js must export STAGE_E.");
  assert.strictEqual(
    sandbox.module.exports.STAGE_E.commercialAcceptance,
    true,
    "Source godot-sdk STAGE_E.commercialAcceptance must stay true for the current final commercial validation scope.",
  );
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
      wxApiSemanticCoverage: sandbox.module.exports.STAGE_E.wxApiSemanticCoverage,
      matrixCommercialClosed: sandbox.module.exports.STAGE_E.matrixCommercialClosed === true,
      matrixClosed: sandbox.module.exports.STAGE_E.matrixClosed === true,
    },
  };
}

function assertBasketballTsFirstRuntime(gameJs, manifest) {
  const profileName = manifest && manifest.profile && manifest.profile.name;
  if (profileName !== "basketball") {
    return;
  }
  const policy = manifest.profile.commercialPolicy || {};
  assert.strictEqual(
    policy.puertsTsOwnsBusinessLogic,
    true,
    "Basketball commercial profile must declare TS-owned business logic.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']shoot_ball["']/,
    "Basketball WeChat runtime smoke must not call Godot shoot_ball directly; use TS touch/update behaviour instead.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']record_prescore["']/,
    "Basketball WeChat runtime smoke must not call record_prescore directly; use JSBallBehaviour trigger events instead.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']record_score["']/,
    "Basketball WeChat runtime smoke must not call record_score directly; use JSBallBehaviour trigger events instead.",
  );
}

function assertWechatCompatibleBasketballTextureImport() {
  const importPath = path.join(root, "godot-js-bridge-demo", "assets", "basketball", "models", "12_unity_runtime.png.import");
  const source = fs.readFileSync(importPath, "utf8");
  assert.match(source, /"vram_texture": false/, "Basketball court texture must use a Web/WeChat-safe non-VRAM import.");
  assert.match(source, /^compress\/mode=0$/m, "Basketball court texture must avoid platform VRAM compression for WeChat WebGL.");
  assert.doesNotMatch(source, /s3tc|bptc/i, "Basketball court texture must not depend on S3TC/BPTC in WeChat.");
}

function assertDirectory(dir) {
  assert.ok(fs.existsSync(dir) && fs.statSync(dir).isDirectory(), `Missing directory: ${dir}`);
}

function assertFile(relativePath) {
  const filePath = path.join(packageDir, relativePath);
  assert.ok(fs.existsSync(filePath), `Missing file: ${relativePath}`);
  return filePath;
}

function assertMissing(relativePath) {
  const filePath = path.join(packageDir, relativePath);
  assert.ok(!fs.existsSync(filePath), `Remote asset should not be copied into package: ${relativePath}`);
}

function assertNonEmpty(relativePath) {
  const filePath = assertFile(relativePath);
  assert.ok(fs.statSync(filePath).size > 0, `File is empty: ${relativePath}`);
}

function extractRemoteAssetMap(gameJs) {
  const match = gameJs.match(/root\.__jsbradgeRemoteGodotAssets\s*=\s*({[\s\S]*?});\n/);
  assert.ok(match, "game.js is missing __jsbradgeRemoteGodotAssets assignment.");
  return JSON.parse(match[1]);
}

function extractEmbeddedAssetMap(gameJs) {
  const match = gameJs.match(/root\.__jsbradgeEmbeddedGodotAssets\s*=\s*({[\s\S]*?});\n/);
  assert.ok(match, "game.js is missing __jsbradgeEmbeddedGodotAssets assignment.");
  return JSON.parse(match[1]);
}

function extractCompressedWasmMap(gameJs) {
  const match = gameJs.match(/root\.__jsbradgeCompressedGodotWasmAssets\s*=\s*({[\s\S]*?});\n/);
  assert.ok(match, "game.js is missing __jsbradgeCompressedGodotWasmAssets assignment.");
  return JSON.parse(match[1]);
}

function walkFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function nodeCheck(filePath) {
  if (isInsideDirectory(filePath, packageDir)) {
    assertNoMiniGameNodeProtocolImports(path.relative(packageDir, filePath).replace(/\\/g, "/"), fs.readFileSync(filePath, "utf8"));
  }
  const result = childProcess.spawnSync(process.execPath, ["--check", filePath], {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  assert.strictEqual(result.status, 0, `node --check failed: ${filePath}`);
}

function assertNoMiniGameNodeProtocolImports(relativePath, source) {
  const forbiddenPatterns = [
    /\brequire\s*\(\s*["']node:[^"']+["']\s*\)/,
    /\bfrom\s+["']node:[^"']+["']/,
    /\bimport\s*\(\s*["']node:[^"']+["']\s*\)/,
  ];
  for (const pattern of forbiddenPatterns) {
    assert.doesNotMatch(
      source,
      pattern,
      `${relativePath} must not include Node.js node: protocol imports in the WeChat mini-game package.`,
    );
  }
}

function isInsideDirectory(filePath, directory) {
  const relative = path.relative(directory, filePath);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

async function validatePuertsCompatSandbox() {
  const compatPath = path.join(packageDir, "adapter", "puerts-minigame-compat.js");
  const source = fs.readFileSync(compatPath, "utf8");
  const requiredModules = [];
  const runtimeLogs = [];
  let unhandledRejectionHandler = null;
  const sandbox = {
    console: {
      debug() {},
      error() {},
      info() {},
      log() {},
      warn() {},
    },
    require(modulePath) {
      requiredModules.push(modulePath);
      return { modulePath };
    },
    wx: {
      onUnhandledRejection(handler) {
        unhandledRejectionHandler = handler;
      },
    },
    __jsbradgeRecordRuntimeLog(level, sourceName, detail) {
      runtimeLogs.push({ level, source: sourceName, detail });
    },
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(source, sandbox, { filename: compatPath });

  assert.ok(sandbox.global && typeof sandbox.global === "object");
  assert.strictEqual(typeof sandbox.wxRequire, "function");
  assert.strictEqual(typeof sandbox.__tgjsSetPromiseRejectCallback, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeLoadPuertsMiniGameModule, "function");
  assert.strictEqual(sandbox.__jsbradgePuertsMiniGameCompat.version, "0.1.0");
  assert.strictEqual(sandbox.__jsbradgePuertsMiniGameCompat.resourceRoot, "puerts_minigame_js_resources");
  assert.strictEqual(sandbox.__jsbradgePuertsMiniGameCompat.hasWxRequire, true);
  assert.strictEqual(sandbox.__jsbradgePuertsMiniGameCompat.hasPromiseRejectCallback, true);

  function promiseRejectCallback() {}
  sandbox.__tgjsSetPromiseRejectCallback(promiseRejectCallback);
  assert.strictEqual(unhandledRejectionHandler, promiseRejectCallback);

  assert.deepStrictEqual(
    sandbox.__jsbradgeLoadPuertsMiniGameModule("game/main"),
    { modulePath: "puerts_minigame_js_resources/game/main.js" },
  );
  assert.deepStrictEqual(
    sandbox.__jsbradgeLoadPuertsMiniGameModule("game/boot.js"),
    { modulePath: "puerts_minigame_js_resources/game/boot.js" },
  );
  assert.deepStrictEqual(requiredModules, [
    "puerts_minigame_js_resources/game/main.js",
    "puerts_minigame_js_resources/game/boot.js",
  ]);
  assert.ok(runtimeLogs.some(entry => entry.source === "puerts-minigame-compat-installed"));
}

async function validateAdapterSandbox() {
  const adapterPath = path.join(packageDir, "adapter", "wechat-godot-adapter.js");
  const source = fs.readFileSync(adapterPath, "utf8");
  const bytes = Uint8Array.from([1, 2, 3, 4]).buffer;
  const wasmBytes = createMinimalDylinkWasmBytes().buffer;
  const compressedWasmBytes = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 0]).buffer;
  const runtimeLogRequests = [];
  const wasmInstantiateSources = [];
  const writtenFiles = {};
  let nativeFetchCalled = 0;
  let nativeResponseAbortCalled = 0;
  let nativeReadableStreamConstructed = 0;
  let nativeHeadersConstructed = 0;
  let nativeConsoleErrorCalled = 0;
  let remoteDownloadFileCalled = 0;
  let wxReadFileCalled = 0;
  let wxErrorHandler = null;
  const wxCallbacks = {};
  const minigameInputCommands = [];
  const pathOnlyWebAssembly = {
    instantiate(wasmSource) {
      wasmInstantiateSources.push(wasmSource);
      if (typeof wasmSource !== "string" || !/\.wasm(?:\.br)?(?:[?#]|$)/i.test(wasmSource)) {
        return Promise.reject(new Error("WXWebAssembly.instantiate: only support file type .wasm or .wasm.br"));
      }
      if (String(wasmSource).includes("fail.wasm")) {
        return Promise.reject(new Error("CompileError: WebAssembly.instantiate(): expected table index 0, found 0"));
      }
      return Promise.resolve({ instance: { ok: true }, module: new Uint8Array([1, 2, 3, 4]) });
    },
    compile() {
      return Promise.resolve({});
    },
    validate() {
      return true;
    },
  };
  const sandboxConsole = {
    debug() {},
    error() {
      nativeConsoleErrorCalled += 1;
    },
    info() {},
    log() {},
    warn() {},
  };
  let unhandledRejectionHandler = null;
  const readonlyNavigator = {};
  Object.defineProperty(readonlyNavigator, "userAgent", {
    get() {
      return "MiniGameReadonlyNavigator/1.0";
    },
    configurable: false,
    enumerable: true,
  });
  const readonlyLocation = {
    href: "wechatgame://readonly-game.js",
    origin: "wechatgame://",
    protocol: "wechatgame:",
    host: "",
    pathname: "/readonly-game.js",
  };
  const readonlyScreen = {
    width: 320,
    height: 568,
    availWidth: 320,
    availHeight: 568,
  };
  const sandbox = {
    console: sandboxConsole,
    setTimeout,
    clearTimeout,
    Math,
    Date,
    Promise,
    ArrayBuffer,
    Uint8Array,
    WeakMap,
    Symbol,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    Headers: function NativeHeaders() {
      nativeHeadersConstructed += 1;
    },
    ReadableStream: function NativeReadableStream() {
      nativeReadableStreamConstructed += 1;
    },
    Response: function NativeResponse() {},
    fetch(url) {
      nativeFetchCalled += 1;
      if (String(url).includes("cdn.example.com")) {
        return Promise.resolve({
          status: 200,
          url: String(url),
          headers: { "content-type": "application/octet-stream" },
          arrayBuffer() {
            return Promise.resolve(bytes);
          },
        });
      }
      return Promise.reject(new Error("Native fetch must be replaced by JsBradge adapter fetch."));
    },
    WebAssembly: pathOnlyWebAssembly,
    __jsbradgeDispatchJson(json) {
      const command = JSON.parse(json);
      minigameInputCommands.push(command);
      return JSON.stringify({ ok: true, command: command.type });
    },
    WXWebAssembly: pathOnlyWebAssembly,
    wx: {
      env: {
        USER_DATA_PATH: "wxfile://usr",
      },
      getSystemInfoSync() {
        return {
          pixelRatio: 2,
          screenWidth: 750,
          screenHeight: 1334,
          windowWidth: 375,
          windowHeight: 667,
          language: "zh_CN",
          platform: "devtools",
        };
      },
      createCanvas() {
        const canvas = {
          getContext(type) {
            return type === "webgl2" ? { type } : null;
          },
        };
        Object.defineProperty(canvas, "clientWidth", {
          get() {
            return 320;
          },
          configurable: false,
          enumerable: true,
        });
        Object.defineProperty(canvas, "clientHeight", {
          get() {
            return 568;
          },
          configurable: false,
          enumerable: true,
        });
        return canvas;
      },
      getFileSystemManager() {
        return {
          readFile(options) {
            wxReadFileCalled += 1;
            const filePath = String(options.filePath || "");
            options.success({
              data: /\.wasm\.br(?:[?#]|$)/i.test(filePath)
                ? compressedWasmBytes
                : /\.wasm(?:[?#]|$)/i.test(filePath)
                  ? wasmBytes
                  : bytes,
            });
          },
          mkdirSync() {},
          writeFileSync(filePath, data) {
            writtenFiles[filePath] = data;
          },
        };
      },
      request(options) {
        if (String(options.url).includes("abort-request")) {
          options.fail({ errMsg: "request:fail abort", message: "MiniProgramError The user aborted a request." });
          return {};
        }
        if (String(options.url).includes("/runtime-log")) {
          runtimeLogRequests.push(options.data);
        }
        options.success({ statusCode: 200, data: bytes });
      },
      downloadFile(options) {
        remoteDownloadFileCalled += 1;
        options.success({ statusCode: 200, tempFilePath: "wxfile://tmp/jsbradge-remote-asset.bin" });
        return {};
      },
      onUnhandledRejection(handler) {
        unhandledRejectionHandler = handler;
      },
      onError(handler) {
        wxErrorHandler = handler;
      },
      onTouchStart(handler) {
        wxCallbacks.touchstart = handler;
      },
      onTouchMove(handler) {
        wxCallbacks.touchmove = handler;
      },
      onTouchEnd(handler) {
        wxCallbacks.touchend = handler;
      },
      onTouchCancel(handler) {
        wxCallbacks.touchcancel = handler;
      },
      onShow(handler) {
        wxCallbacks.show = handler;
      },
      onHide(handler) {
        wxCallbacks.hide = handler;
      },
      onWindowResize(handler) {
        wxCallbacks.resize = handler;
      },
    },
  };
  Object.defineProperty(sandbox, "navigator", {
    get() {
      return readonlyNavigator;
    },
    configurable: false,
    enumerable: true,
  });
  Object.defineProperty(sandbox, "location", {
    get() {
      return readonlyLocation;
    },
    configurable: false,
    enumerable: true,
  });
  Object.defineProperty(sandbox, "screen", {
    get() {
      return readonlyScreen;
    },
    configurable: false,
    enumerable: true,
  });
  Object.defineProperty(sandbox, "devicePixelRatio", {
    get() {
      return 3;
    },
    configurable: false,
    enumerable: true,
  });
  sandbox.globalThis = sandbox;
  Object.defineProperty(sandbox.Response.prototype, "body", {
    get() {
      return {
        getReader() {
          throw new Error("Native Response body must be replaced by JsBradge MiniResponse.");
        },
      };
    },
  });
  sandbox.Response.prototype.abort = function abortNativeResponse() {
    nativeResponseAbortCalled += 1;
    throw Object.assign(new Error("The user aborted a request."), { name: "AbortError" });
  };
  sandbox.__jsbradgeRuntimeLogEndpoint = "http://127.0.0.1:39876/runtime-log";
  sandbox.__jsbradgeRuntimeLogSession = "sandbox-session";
  sandbox.__jsbradgeRemoteGodotAssets = {
    "godot/remote.wasm": "https://cdn.example.com/godot/remote.wasm",
  };
  sandbox.__jsbradgeEmbeddedGodotAssets = {
    "godot/embedded.pck": "AQIDBA==",
  };
  sandbox.__jsbradgeCompressedGodotWasmAssets = {
    "godot/index.wasm": "godot/index.wasm.br",
    "godot/index.side.wasm": "godot/index.side.wasm.br",
    "godot/jsbradge_runtime.wasm": "godot/jsbradge_runtime.wasm.br",
    "godot/remote.wasm": "godot/remote.wasm.br",
    "godot/fail.wasm": "godot/fail.wasm.br",
  };
  sandbox.__jsbradgeWasmInstantiateMode = "path";

  vm.runInNewContext(source, sandbox, { filename: adapterPath });

  assert.strictEqual(sandbox.window, sandbox.self);
  assert.strictEqual(sandbox.navigator.userAgent, "MiniGameReadonlyNavigator/1.0");
  assert.strictEqual(sandbox.devicePixelRatio, 3);
  assert.strictEqual(sandbox.innerWidth, 375);
  assert.strictEqual(sandbox.innerHeight, 667);
  assert.strictEqual(sandbox.screen.width, 750);
  assert.strictEqual(typeof sandbox.WebAssembly.instantiate, "function");
  assert.strictEqual(typeof sandbox.WebAssembly.RuntimeError, "function");
  assert.strictEqual(typeof sandbox.WebAssembly.instantiateStreaming, "undefined");
  assert.strictEqual(typeof sandbox.alert, "function");
  assert.strictEqual(typeof sandbox.Blob, "function");
  assert.strictEqual(typeof sandbox.URL.createObjectURL, "function");
  assert.strictEqual(typeof sandbox.document.head.appendChild, "function");
  assert.strictEqual(typeof sandbox.fetch, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeEmitRuntimeLog, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeRecordHostActivity, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeInstantiateWasm, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeResolveWasmBufferUrl, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeWechatInputLifecycle, "object");
  assert.strictEqual("ontouchstart" in sandbox, true);
  assert.strictEqual("ontouchend" in sandbox, true);
  assert.strictEqual("ontouchstart" in sandbox.document.documentElement, true);
  assert.strictEqual("ontouchend" in sandbox.document.documentElement, true);
  assert.strictEqual(typeof sandbox.TouchEvent, "function");
  assert.ok(sandbox.navigator.maxTouchPoints >= 1);
  assert.ok(sandbox.__jsbradgeWechatInputLifecycle.installed.some(entry => entry.api === "onTouchStart"));
  assert.ok(sandbox.__jsbradgeWechatInputLifecycle.installed.some(entry => entry.api === "onTouchCancel"));
  assert.ok(sandbox.__jsbradgeWechatInputLifecycle.installed.some(entry => entry.api === "onWindowResize"));
  assert.ok(runtimeLogRequests.some(entry => entry && entry.source === "adapter-installed"));
  assert.ok(runtimeLogRequests.some(entry => entry && entry.source === "wechat-adapter-started"));
  assert.ok(runtimeLogRequests.some(entry => entry && entry.source === "wechat-input-lifecycle-installed"));
  assert.ok(
    writtenFiles["wxfile://usr/jsbradge-runtime-log-sandbox-session.json"],
    "adapter should persist runtime logs into wx USER_DATA_PATH for DevTools diagnostics.",
  );
  assert.ok(
    JSON.parse(writtenFiles["wxfile://usr/jsbradge-runtime-log-sandbox-session.json"]).logs.some(
      entry => entry && entry.source === "adapter-installed" && entry.session === "sandbox-session",
    ),
  );
  assert.ok(Array.isArray(sandbox.__jsbradgeRuntimeLogs));
  assert.ok(sandbox.__jsbradgeRuntimeLogs.some(entry => entry && entry.source === "adapter-installed"));
  assert.doesNotThrow(() => {
    sandbox.console.warn("adapter warning", { nested: { ok: true } });
  });
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.level === "warn" &&
        entry.source === "console.warn" &&
        Array.isArray(entry.detail) &&
        entry.detail[0] === "adapter warning",
    ),
  );
  assert.strictEqual(typeof unhandledRejectionHandler, "function");
  assert.strictEqual(typeof wxErrorHandler, "function");
  unhandledRejectionHandler({ reason: { name: "AbortError", message: "The user aborted a request." } });
  unhandledRejectionHandler({ reason: new TypeError("boom") });
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry => entry && entry.level === "error" && entry.source === "wx.onUnhandledRejection",
    ),
  );
  sandbox.console.error({
    name: "AbortError",
    message: "MiniProgramError The user aborted a request.",
    stack: "AbortError: MiniProgramError\nThe user aborted a request.",
  });
  assert.strictEqual(nativeConsoleErrorCalled, 1);
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry => entry && entry.level === "error" && entry.source === "console.error",
    ),
  );
  sandbox.console.error(new TypeError("real console error"));
  assert.strictEqual(nativeConsoleErrorCalled, 2);
  wxErrorHandler("AbortError: MiniProgramError The user aborted a request.");
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(entry => entry && entry.level === "error" && entry.source === "wx.onError"),
  );
  assert.strictEqual(typeof sandbox.Response, "function");
  assert.ok("body" in sandbox.Response.prototype);
  assert.strictEqual(typeof sandbox.ReadableStream, "function");
  assert.strictEqual(typeof sandbox.__jsbradgeCreateCanvas, "function");

  const progressResponse = new sandbox.Response(
    new sandbox.ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([9, 8, 7]));
        controller.close();
      },
    }),
    { headers: new sandbox.Headers({ "content-type": "application/octet-stream" }) },
  );
  assert.strictEqual(nativeHeadersConstructed, 0);
  assert.strictEqual(nativeReadableStreamConstructed, 0);
  assert.strictEqual(progressResponse.__jsbradgeMiniResponse, true);
  assert.deepStrictEqual(Array.from(new Uint8Array(await progressResponse.arrayBuffer())), [9, 8, 7]);
  const imageObjectUrl = sandbox.URL.createObjectURL(
    new sandbox.Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
  );
  assert.strictEqual(imageObjectUrl, "data:image/png;base64,iVBORw==");
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry => entry && entry.source === "create-object-url-fallback" && entry.detail && entry.detail.strategy === "data-url",
    ),
  );

  const canvas = sandbox.document.createElement("canvas");
  assert.ok(canvas instanceof sandbox.HTMLCanvasElement);
  assert.strictEqual(canvas.width, 375);
  assert.strictEqual(canvas.height, 667);
  assert.strictEqual(canvas.getContext("webgl2").__jsbradgeProbeWebGLContext, true);
  assert.strictEqual(canvas.getContext("2d"), null);
  const runtimeCanvas = sandbox.document.querySelector("canvas");
  assert.ok(runtimeCanvas instanceof sandbox.HTMLCanvasElement);
  assert.notStrictEqual(runtimeCanvas, canvas);
  assert.strictEqual(runtimeCanvas.getContext("webgl2").type, "webgl2");
  const probeCanvas = sandbox.document.createElement("canvas");
  assert.notStrictEqual(probeCanvas, runtimeCanvas);
  assert.strictEqual(probeCanvas.getContext("webgl2").type, "webgl2");
  assert.strictEqual(sandbox.document.querySelector("#godot-canvas"), runtimeCanvas);
  const queriedCanvases = sandbox.document.querySelectorAll("canvas");
  assert.strictEqual(queriedCanvases.length, 1);
  assert.strictEqual(queriedCanvases[0], runtimeCanvas);
  const dispatchedEvents = [];
  runtimeCanvas.addEventListener("touchstart", event => dispatchedEvents.push({ target: "canvas", type: event.type, x: event.changedTouches[0].x }));
  sandbox.addEventListener("touchstart", event => dispatchedEvents.push({ target: "window", type: event.type, x: event.changedTouches[0].x }));
  sandbox.document.addEventListener("resize", event => dispatchedEvents.push({ target: "document", type: event.type, width: event.windowWidth }));
  sandbox.addEventListener("hide", event => dispatchedEvents.push({ target: "window", type: event.type, hidden: event.hidden }));
  wxCallbacks.touchstart({
    touches: [{ identifier: 7, x: 12, y: 34 }],
    changedTouches: [{ identifier: 7, x: 12, y: 34 }],
  });
  wxCallbacks.resize({ windowWidth: 480, windowHeight: 800 });
  wxCallbacks.hide({ scene: 1001 });
  wxCallbacks.show({ scene: 1001 });
  assert.deepStrictEqual(minigameInputCommands, []);
  assert.ok(dispatchedEvents.some(event => event.target === "canvas" && event.type === "touchstart" && event.x === 12));
  assert.ok(dispatchedEvents.some(event => event.target === "window" && event.type === "touchstart" && event.x === 12));
  assert.ok(dispatchedEvents.some(event => event.target === "document" && event.type === "resize" && event.width === 480));
  assert.ok(dispatchedEvents.some(event => event.target === "window" && event.type === "hide" && event.hidden === true));
  assert.strictEqual(sandbox.innerWidth, 480);
  assert.strictEqual(sandbox.innerHeight, 800);
  assert.strictEqual(runtimeCanvas.width, 480);
  assert.strictEqual(runtimeCanvas.height, 800);
  assert.strictEqual(sandbox.document.hidden, false);
  assert.strictEqual(sandbox.document.visibilityState, "visible");
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry => entry && entry.source === "wechat-input-lifecycle-event" && entry.detail && entry.detail.type === "touchstart",
    ),
  );

  const response = await sandbox.fetch("godot/index.wasm");
  assert.strictEqual(nativeFetchCalled, 0);
  assert.strictEqual(nativeHeadersConstructed, 0);
  assert.strictEqual(nativeReadableStreamConstructed, 0);
  assert.strictEqual(wxReadFileCalled, 0);
  assert.strictEqual(response.ok, true);
  assert.strictEqual(response.__jsbradgeMiniResponse, true);
  assert.strictEqual(response.abort(), undefined);
  assert.strictEqual(nativeResponseAbortCalled, 0);
  const buffer = await response.arrayBuffer();
  assert.deepStrictEqual(
    Array.from(new Uint8Array(buffer).slice(0, 4)),
    [0, 97, 115, 109],
    "package-local wasm fetch must expose raw bytes for Godot/Emscripten dylink metadata parsing.",
  );
  assertDylinkSectionFirst(buffer, "package-local wasm fetch must expose dylink.0 as the first section.");
  await sandbox.WebAssembly.instantiate(buffer, {});
  assert.strictEqual(wasmInstantiateSources.at(-1), "godot/index.wasm.br");
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-started" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/index.wasm" &&
        entry.detail.pathSource === "godot/index.wasm.br",
    ),
    "path-based WXWebAssembly instantiation should log the source wasm before compiling.",
  );
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-passed" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/index.wasm" &&
        entry.detail.pathSource === "godot/index.wasm.br",
    ),
    "path-based WXWebAssembly instantiation should log the source wasm after compiling.",
  );
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(entry => entry && entry.source === "fetch-wasm-path-only"),
    "package-local wasm should still use path-based WXWebAssembly instantiation.",
  );

  const sideModuleResponse = await sandbox.fetch("godot/index.side.wasm");
  const sideModuleBuffer = await sideModuleResponse.arrayBuffer();
  assert.deepStrictEqual(
    Array.from(new Uint8Array(sideModuleBuffer).slice(0, 4)),
    [0, 97, 115, 109],
    "package-local side wasm fetch must expose raw bytes for loadDylibs().",
  );
  assertDylinkSectionFirst(sideModuleBuffer, "package-local side wasm fetch must expose dylink.0 first.");
  await sandbox.WebAssembly.instantiate(sideModuleBuffer, {});
  assert.strictEqual(wasmInstantiateSources.at(-1), "godot/index.side.wasm.br");
  const sideModuleCompressedResponse = await sandbox.fetch("godot/index.side.wasm.br");
  const sideModuleCompressedBuffer = await sideModuleCompressedResponse.arrayBuffer();
  assertDylinkSectionFirst(
    sideModuleCompressedBuffer,
    "package-local .wasm.br fetch must expose the uncompressed wasm metadata bytes to Godot/Emscripten dylink parsing.",
  );
  await sandbox.WebAssembly.instantiate(new Uint8Array(sideModuleCompressedBuffer), {});
  assert.strictEqual(
    wasmInstantiateSources.at(-1),
    "godot/index.side.wasm.br",
    "package-local .wasm.br fetch must still instantiate through the compressed package path.",
  );
  await sandbox.WebAssembly.instantiate(new Uint8Array(sideModuleBuffer), {});
  assert.strictEqual(
    wasmInstantiateSources.at(-1),
    "godot/index.side.wasm.br",
    "Godot dlink side modules are instantiated as Uint8Array views and must keep their package wasm path.",
  );

  const dispatcherModuleResponse = await sandbox.fetch("godot/jsbradge_runtime.wasm");
  const dispatcherModuleBuffer = await dispatcherModuleResponse.arrayBuffer();
  assert.deepStrictEqual(
    Array.from(new Uint8Array(dispatcherModuleBuffer).slice(0, 4)),
    [0, 97, 115, 109],
    "package-local C++ dispatcher wasm fetch must expose raw bytes for Godot/Emscripten dylink metadata parsing.",
  );
  assertDylinkSectionFirst(dispatcherModuleBuffer, "package-local dispatcher wasm fetch must expose dylink.0 first.");
  await sandbox.WebAssembly.instantiate(new Uint8Array(dispatcherModuleBuffer), {});
  assert.strictEqual(
    wasmInstantiateSources.at(-1),
    "godot/jsbradge_runtime.wasm.br",
    "Godot C++ dispatcher side module must keep its package wasm path when instantiated as a Uint8Array view.",
  );

  const failingResponse = await sandbox.fetch("godot/fail.wasm");
  const failingBuffer = await failingResponse.arrayBuffer();
  await assert.rejects(
    () => sandbox.WebAssembly.instantiate(failingBuffer, {}),
    /expected table index 0/,
    "WXWebAssembly compile failures should propagate to Godot.",
  );
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-failed" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/fail.wasm" &&
        entry.detail.pathSource === "godot/fail.wasm.br" &&
        entry.detail.error &&
        /expected table index 0/.test(String(entry.detail.error.message || "")),
    ),
    "WXWebAssembly compile failures should log wasmUrl, pathSource, and error details.",
  );

  const localResponse = await sandbox.fetch("godot/local.data");
  assert.strictEqual(localResponse.ok, true);
  assert.deepStrictEqual(Array.from(new Uint8Array(await localResponse.arrayBuffer())), [1, 2, 3, 4]);
  assert.strictEqual(wxReadFileCalled, 6);

  const embeddedResponse = await sandbox.fetch("godot/embedded.pck");
  assert.strictEqual(nativeFetchCalled, 0);
  assert.strictEqual(remoteDownloadFileCalled, 0);
  assert.strictEqual(embeddedResponse.ok, true);
  assert.deepStrictEqual(Array.from(new Uint8Array(await embeddedResponse.arrayBuffer())), [1, 2, 3, 4]);
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(entry => entry && entry.source === "fetch-embedded"),
  );

  const remoteResponse = await sandbox.fetch("godot/remote.wasm");
  assert.strictEqual(nativeFetchCalled, 0);
  assert.strictEqual(remoteDownloadFileCalled, 1);
  assert.strictEqual(remoteResponse.ok, true);
  assert.strictEqual(remoteResponse.url, "https://cdn.example.com/godot/remote.wasm");
  const remoteBuffer = await remoteResponse.arrayBuffer();
  assert.strictEqual(remoteBuffer.byteLength, 4);
  await sandbox.WebAssembly.instantiate(remoteBuffer, {});
  assert.strictEqual(wasmInstantiateSources.at(-1), "godot/remote.wasm.br");
  assert.strictEqual(writtenFiles["wxfile://usr/jsbradge-wasm/remote.wasm"], undefined);

  await sandbox.__jsbradgeInstantiateWasm(
    { url: "https://cdn.example.com/godot/remote.wasm", arrayBuffer: () => Promise.reject(new Error("must not read remote wasm")) },
    {},
    function onSuccess(instance, module) {
      assert.deepStrictEqual(instance, { ok: true });
      assert.deepStrictEqual(
        Array.from(new Uint8Array(module).slice(0, 4)),
        [0, 97, 115, 109],
        "path-based WXWebAssembly instantiate should pass raw wasm bytes to Godot metadata parsing, not the opaque WX module.",
      );
    },
    "godot/index.wasm",
  );
  assert.strictEqual(wasmInstantiateSources.at(-1), "godot/index.wasm.br");

  const tracked = await sandbox.fetch("godot/index.wasm");
  const cloneBuffer = await tracked.clone().arrayBuffer();
  assert.deepStrictEqual(Array.from(new Uint8Array(cloneBuffer).slice(0, 4)), [0, 97, 115, 109]);
}

function createMinimalDylinkWasmBytes() {
  return Uint8Array.from([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    0x00,
    0x0f,
    0x08,
    0x64,
    0x79,
    0x6c,
    0x69,
    0x6e,
    0x6b,
    0x2e,
    0x30,
    0x01,
    0x04,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
}

function assertDylinkSectionFirst(buffer, message) {
  const bytes = new Uint8Array(buffer);
  assert.deepStrictEqual(Array.from(bytes.slice(0, 8)), [0, 97, 115, 109, 1, 0, 0, 0], message);
  assert.strictEqual(bytes[8], 0, message);
  assert.strictEqual(bytes[10], 8, message);
  assert.strictEqual(Buffer.from(bytes.slice(11, 19)).toString("utf8"), "dylink.0", message);
}

function collectGodotRuntimeWasmFunctionSignatures(source) {
  const signatures = new Set();
  for (const pattern of [
    /\.sig\s*=\s*"([vifdjp]+)"/g,
    /\.sig\s*=\s*'([vifdjp]+)'/g,
    /addFunction\([^)\n]+,\s*"([vifdjp]+)"\)/g,
    /addFunction\([^)\n]+,\s*'([vifdjp]+)'\)/g,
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
  return /^[vifdjp][ifdjp]*$/.test(value);
}

function wasmFunctionWrapperTarget(signature) {
  return `godot/jsbradge-wasm-function-wrappers/jsfunc-${sanitizeWasmFunctionSignature(signature)}.wasm`;
}

function sanitizeWasmFunctionSignature(signature) {
  const value = String(signature || "unknown").replace(/[^A-Za-z0-9_.$-]/g, "_");
  return value || "unknown";
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
