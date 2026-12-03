const assert = require("assert");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");
const { validateGodotWebMiniGameTemplate } = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");
const { assertWasmMiniGameFeatureCompat } = require("../tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs");
const { readWasmMemoryImports } = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");
const { resolveRenderStrategy } = require("../tools/wechat-render-strategies/wechat-render-strategies.cjs");
const { assertArtifactsIdentical } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { createRequire } = require("module");
const { loadMiniGameProjectConfig } = require("../tools/minigame-project-config/minigame-project-config.cjs");
const { createTsBundleDescriptor } = require("../tools/minigame-ts-bundle/minigame-ts-bundle.cjs");

const root = path.resolve(__dirname, "..");
const sampleProjectRoot = path.join(root, "godot-js-bridge-demo");
const packageDir = path.join(sampleProjectRoot, "build", "wechatgame");
const sourceWebRuntimePath = path.join(sampleProjectRoot, "addons", "jsbradge_runtime", "bin", "web", "release", "jsbradge_runtime.wasm");
const godotBuildIgnorePath = path.join(sampleProjectRoot, "build", ".gdignore");
const godotSdkSourceDir = path.join(root, "wechat-host", "godot-sdk");
const sharedSdkSourceDir = path.join(root, "mini-game-host", "shared-sdk");
const rawMiniGameProjectConfig = JSON.parse(fs.readFileSync(path.join(sampleProjectRoot, "jsbradge.minigame.json"), "utf8"));
const miniGameProjectConfig = loadMiniGameProjectConfig({
  frameworkRoot: root,
  platform: "wechat",
  env: { JSBRADGE_GODOT_PROJECT_PATH: sampleProjectRoot },
});
const defaultMiniGameAppId = rawMiniGameProjectConfig.platforms.wechat.appId || "touristappid";
const expectedProjectName = miniGameProjectConfig.projectName;
const expectedWebBuildSource = miniGameProjectConfig.webBuildLabel;
const expectedGodotSdkCapabilities = {
  filesystem: true,
  storage: true,
  touch: true,
  canvas: true,
  webgl: true,
  audio: true,
  network: true,
};

const isStaticSingleWasmPackage =
  !fs.existsSync(path.join(packageDir, "godot", "index.side.wasm")) &&
  !fs.existsSync(path.join(packageDir, "godot", "jsbradge_runtime.wasm"));

if (isStaticSingleWasmPackage) {
  assertTypedAbiV2Exports(path.join(packageDir, "godot", "index.wasm"));
} else {
  assertArtifactsIdentical({
    root,
    sourcePath: sourceWebRuntimePath,
    artifactPath: path.join(packageDir, "godot", "jsbradge_runtime.wasm"),
    artifactLabel: "wechat-package-side-module",
  });
  assertTypedAbiV2Exports(path.join(packageDir, "godot", "jsbradge_runtime.wasm"));
}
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
  "mini-game-host/shared-sdk/minigame-binary-io.js",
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
    "adapter/jsbradge-minigame-compat.js",
    "adapter/wechat-godot-adapter.js",
    ...requiredGodotSdkFiles,
    ...requiredSharedSdkFiles,
    "godot/index.js",
    "godot/jsbradge.web-export.json",
    "jsbradge_minigame_js_resources/entry.js",
    "jsbradge_minigame_js_resources/entry.mjs.js",
    "jsbradge_minigame_js_resources/jsbradge.minigame-resources.json",
    "jsbradge_minigame_js_resources/godot-script-slots.json",
    "jsbradge_minigame_js_resources/godot-script-slots/scripts/ts/BasketballGameManager.ts",
    "jsbradge_minigame_js_resources/godot-script-slots/scripts/ts/BasketballBall.ts",
    "jsbradge_minigame_js_resources/godot-script-slots/native-js/basketball/jsbradge.bundle.json",
  ];
  requiredFiles.push("godot/game.js", "jsbradge_minigame_js_resources/game.js");
  if (!remoteMode) {
    requiredFiles.push(
      "godot/index.wasm",
      "godot/index.wasm.br",
      ...(isStaticSingleWasmPackage
        ? []
        : [
            "godot/index.wasm.dylink.bin.txt",
            "godot/index.side.wasm",
            "godot/index.side.wasm.br",
            "godot/index.side.wasm.dylink.bin.txt",
            "godot/jsbradge_runtime.wasm.br",
            "godot/jsbradge_runtime.wasm.dylink.bin.txt",
          ]),
      "godot/index.pck.bin.txt",
      "godot-pack/game.js",
      "godot-pack/index.pck.deflate.bin.txt",
    );
  } else if (!remoteWasmEnabled) {
    requiredFiles.push(
      "godot/index.wasm",
      "godot/index.wasm.br",
      ...(isStaticSingleWasmPackage
        ? []
        : [
            "godot/index.wasm.dylink.bin.txt",
            "godot/index.side.wasm",
            "godot/index.side.wasm.br",
            "godot/index.side.wasm.dylink.bin.txt",
          ]),
    );
  }
  for (const file of requiredFiles) {
    assertFile(file);
  }
  if (isStaticSingleWasmPackage) {
    assertMissing("godot/index.side.wasm");
    assertMissing("godot/jsbradge_runtime.wasm");
    assertMissing("godot/index.wasm.dylink.bin.txt");
    assertMissing("godot/jsbradge-wasm-function-wrappers");
  }
  const godotRuntimeSource = fs.readFileSync(path.join(packageDir, "godot", "index.js"), "utf8");
  const requiredWasmFunctionWrapperSignatures = isStaticSingleWasmPackage
    ? new Set()
    : collectGodotRuntimeWasmFunctionSignatures(godotRuntimeSource);
  if (!isStaticSingleWasmPackage) {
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
  }
  assertGodotSdkPackageMatchesSource();
  assertSharedSdkPackageMatchesSource();
  assertDirectory(path.join(packageDir, "jsbradge_minigame_js_resources"));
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
  const expectedSubpackages = remoteMode
    ? [
        { name: "godot", root: "godot/" },
        { name: "jsbradge-resources", root: "jsbradge_minigame_js_resources/" },
      ]
    : [
        { name: "godot", root: "godot/" },
        { name: "godot-pack", root: "godot-pack/" },
        { name: "jsbradge-resources", root: "jsbradge_minigame_js_resources/" },
      ];
  assert.deepStrictEqual(gameJson.subpackages, expectedSubpackages);
  assert.deepStrictEqual(
    gameJson.parallelPreloadSubpackages,
    expectedSubpackages.map(entry => ({ name: entry.name })),
  );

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
      if (!isStaticSingleWasmPackage) {
        expectedIgnoredAssets.push({ type: "file", value: "godot/index.side.wasm" });
      }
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
      if (!isStaticSingleWasmPackage) {
        assert.equal(includedAssetValues.includes("godot/index.side.wasm"), false);
      }
    }
  } else {
    assert.ok(
      includedAssetValues.includes("godot-pack/index.pck.deflate.bin.txt"),
      "Local package must include the compressed WeChat-whitelisted Godot pck payload explicitly.",
    );
    assert.equal(
      includedAssetValues.includes("godot/index.wasm"),
      false,
      "Local package must exclude raw godot/index.wasm from upload to respect WeChat package size limits.",
    );
    if (!isStaticSingleWasmPackage) {
      assert.equal(
        includedAssetValues.includes("godot/index.side.wasm"),
        false,
        "Local package must exclude raw godot/index.side.wasm from upload to respect WeChat package size limits.",
      );
      assert.equal(
        includedAssetValues.includes("godot/jsbradge_runtime.wasm"),
        false,
        "Local package must exclude raw godot/jsbradge_runtime.wasm from upload to respect WeChat package size limits.",
      );
    }
    assertCommercialWechatUploadSizeBudgets(projectConfig);
  }
  if (!remoteMode || !remoteWasmEnabled) {
    assert.ok(includedAssetValues.includes("godot/index.wasm.br"), "Local package must include godot/index.wasm.br explicitly.");
    if (!isStaticSingleWasmPackage) {
      assert.ok(includedAssetValues.includes("godot/index.wasm.dylink.bin.txt"), "Local package must include godot/index.wasm.dylink.bin.txt explicitly.");
      assert.ok(includedAssetValues.includes("godot/index.side.wasm.br"), "Local package must include godot/index.side.wasm.br explicitly.");
      assert.ok(includedAssetValues.includes("godot/index.side.wasm.dylink.bin.txt"), "Local package must include godot/index.side.wasm.dylink.bin.txt explicitly.");
      assert.ok(includedAssetValues.includes("godot/jsbradge_runtime.wasm.br"), "Local package must include godot/jsbradge_runtime.wasm.br explicitly.");
      assert.ok(includedAssetValues.includes("godot/jsbradge_runtime.wasm.dylink.bin.txt"), "Local package must include godot/jsbradge_runtime.wasm.dylink.bin.txt explicitly.");
    }
  }
  for (const signature of requiredWasmFunctionWrapperSignatures) {
    const target = wasmFunctionWrapperTarget(signature);
    assert.ok(
      includedAssetValues.includes(target),
      `WeChat package must include prebuilt wasm function wrapper module: ${target}`,
    );
  }

  const manifest = readJson("jsbradge.package.json");
  assert.strictEqual(manifest.source, expectedWebBuildSource, "WeChat package source must come from the sample project configuration.");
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
  if (isStaticSingleWasmPackage) {
    assert.strictEqual(manifest.wasmPackagingMode, "static-single-wasm");
    assert.strictEqual(manifest.godotWebRuntime.sideModuleAbi.modules.length, 0);
    assert.strictEqual(manifest.godotWebRuntime.wasmFunctionWrappers.count, 0);
    assert.ok(
      manifest.godotWebRuntime.patchRegistry.some(
        entry => entry.fn === "patchGodotStaticWasmExportRegistry" && entry.category === "platform-required",
      ),
      "WeChat static single-WASM package manifest must include patchGodotStaticWasmExportRegistry.",
    );
  } else {
    assert.ok(
      manifest.godotWebRuntime.sideModuleAbi.modules.some(module => module.path === "godot/index.side.wasm"),
      "WeChat package manifest must include Godot side module ABI evidence.",
    );
    assert.ok(
      manifest.godotWebRuntime.sideModuleAbi.modules.every(module => module.hasDylinkFirst === true),
      "WeChat package manifest side modules must keep dylink.0 as the first section.",
    );
  }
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
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.contract, "jsbradge-typed-abi-v2");
  assert.strictEqual(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
  const expectedDispatcherWasmTarget = isStaticSingleWasmPackage ? "godot/index.wasm" : "godot/jsbradge_runtime.wasm";
  const expectedDispatcherWasmFile = path.join(packageDir, expectedDispatcherWasmTarget);
  const expectedDispatcherBrTarget = `${expectedDispatcherWasmTarget}.br`;
  const expectedDispatcherBrFile = path.join(packageDir, expectedDispatcherBrTarget);
  assert.deepStrictEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
    target: expectedDispatcherWasmTarget,
    sha256: fileSha256(expectedDispatcherWasmFile),
    size: fs.statSync(expectedDispatcherWasmFile).size,
    compressedTarget: expectedDispatcherBrTarget,
    compressedSha256: fileSha256(expectedDispatcherBrFile),
    compressedSize: fs.statSync(expectedDispatcherBrFile).size,
  });
  const commercialMainPackAsset = manifest.assets.find(asset => asset.target === manifest.commercialManifest.godot.mainPack);
  assert.ok(commercialMainPackAsset, "WeChat package manifest must include the commercial main pack asset evidence.");
  assert.deepStrictEqual(manifest.commercialManifest.godot.dispatcher.sourceAudit, {
    schemaVersion: 1,
    generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
    sourceCommit: currentHead(),
    artifactTarget: expectedDispatcherWasmTarget,
    artifactSha256: fileSha256(expectedDispatcherWasmFile),
    artifactBytes: fs.statSync(expectedDispatcherWasmFile).size,
    webExportMetadataSource: `${manifest.source}/jsbradge.web-export.json`,
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: fileSha256(path.join(packageDir, "godot", "jsbradge.web-export.json")),
    mainPackTarget: commercialMainPackAsset.target,
    mainPackSha256: commercialMainPackAsset.sha256,
    mainPackBytes: commercialMainPackAsset.size,
    mainPackPackaging: commercialMainPackAsset.packaging,
    tsBundleDigest: manifest.tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "jsbradge-typed-abi-v2",
  });
  assert.strictEqual(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
  assert.strictEqual(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
  assert.strictEqual(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
  assert.strictEqual(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
  assert.strictEqual(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
  assert.strictEqual("currentPlatformCommercialBaselineClosed" in manifest.commercialManifest, false);
  assert.strictEqual("finalCommercialClosed" in manifest.commercialManifest, false);
  assert.strictEqual("finalBlockers" in manifest.commercialManifest, false);
  assert.deepStrictEqual(manifest.assetSummary, {
    total: manifest.assets.length,
    remote: manifest.assets.filter(asset => asset.packaging === "remote").length,
    local: manifest.assets.filter(asset => asset.packaging === "local").length,
  });
  assert.strictEqual(manifest.wechat.appid, expectedAppId);
  assert.match(manifest.wechat.appidSource, /default-placeholder|jsbradge\.minigame\.json|WECHAT_MINIGAME_APPID/);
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
  assert.strictEqual("commercialAcceptance" in manifest.godotSdk.stageE, false);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiMethods, 303);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiMethodTableCovered, true);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiSemanticCoverage.total, 303);
  assert.strictEqual("commercialClosed" in manifest.godotSdk.stageE.wxApiSemanticCoverage, false);
  assert.strictEqual(manifest.godotSdk.stageE.wxApiSemanticCoverage.methodTableOnlyCount, 0);
  assert.strictEqual("matrixCommercialClosed" in manifest.godotSdk.stageE, false);
  assert.strictEqual("matrixClosed" in manifest.godotSdk.stageE, false);
  assert.deepStrictEqual(manifest.godotSdk.capabilities, expectedGodotSdkCapabilities);
  assert.strictEqual(manifest.godot.executable, "godot/index");
  assert.strictEqual(manifest.godot.mainPack, remoteMode ? "godot/index.pck" : "godot/index.pck.bin.txt");
  expectedRenderStrategy = expectedRenderStrategyForProfile(expectedRenderStrategy, manifest.profile);
  assert.strictEqual(manifest.profile.name, expectedProfile.name);
  assert.strictEqual(manifest.profile.scriptBusinessOwner, "typescript");
  for (const requiredScript of ["scripts/ts/BasketballGameManager.ts", "scripts/ts/BasketballBall.ts"]) {
    assert.ok(
      manifest.profile.scriptSlotResources.packageResources.some(resource =>
        resource.resource === requiredScript && resource.businessOwner === "typescript"
      ),
      `Configured TypeScript script slot is missing: ${requiredScript}`,
    );
  }
  assert.ok(
    manifest.profile.scriptSlotResources.packageResources.every(resource => !/CommercialAuthoringDemo|EditorCommercialRuntimeDemo|JSNativeScriptDemo/.test(resource.resource)),
    "Unrelated demo script slots must not enter a commercial mini-game package.",
  );
  assert.strictEqual(manifest.godot.mainScene, expectedProfile.godotMainScene);
  assert.strictEqual(manifest.profile.godotMainScene, expectedProfile.godotMainScene);
  assert.strictEqual(manifest.profile.projectId, miniGameProjectConfig.projectId);
  assert.strictEqual(
    manifest.profile.projectConfigSha256,
    fileSha256(path.join(sampleProjectRoot, "jsbradge.minigame.json")),
  );
  assert.strictEqual(manifest.profile.resourceSourceDir, expectedProfile.resourceSourceDir);
  assert.ok(Array.isArray(manifest.profile.resources), "manifest profile should list generated mini-game resources.");
  if (manifest.profile.webExport) {
    assert.strictEqual(manifest.profile.webExport.profile, expectedProfile.name);
    assert.strictEqual(manifest.profile.webExport.mainScene, expectedProfile.godotMainScene);
    assert.strictEqual(manifest.profile.webExport.projectId, miniGameProjectConfig.projectId);
    assert.strictEqual(manifest.profile.webExport.projectConfigSha256, manifest.profile.projectConfigSha256);
  }
  assert.strictEqual(manifest.godot.renderStrategy.mode, expectedRenderStrategy.mode);
  assert.deepStrictEqual(manifest.godot.renderStrategy.engineArgs, expectedRenderStrategy.engineArgs);
  assert.strictEqual(manifest.godot.renderStrategy.screenCanvasVisualFallback, expectedRenderStrategy.screenCanvasVisualFallback);
  assert.strictEqual(manifest.godot.renderStrategy.godotRendererExpected, expectedRenderStrategy.godotRendererExpected);
  assert.deepStrictEqual(manifest.godot.renderStrategy.expectedRuntimeLogs, expectedRenderStrategy.expectedRuntimeLogs);
  assert.match(manifest.boundary, /DevTools preview/);
  assert.ok(manifest.assets.some(asset => asset.target === "godot/index.wasm"));
  if (!isStaticSingleWasmPackage) {
    assert.ok(manifest.assets.some(asset => asset.target === "godot/index.side.wasm"));
    assertNoSharedImportedMemory(
      path.join(packageDir, "godot/jsbradge_runtime.wasm"),
      "WeChat Web/WASM C++ dispatcher side module must match Godot no-threads main module.",
    );
  }
  const dispatcherWasmAsset = manifest.assets.find(asset => asset.target === expectedDispatcherWasmTarget);
  assert.ok(dispatcherWasmAsset, `微信包 manifest 必须包含 Typed ABI wasm：${expectedDispatcherWasmTarget}。`);
  assert.strictEqual(dispatcherWasmAsset.sha256, manifest.commercialManifest.godot.dispatcher.artifact.sha256);
  assert.strictEqual(dispatcherWasmAsset.size, manifest.commercialManifest.godot.dispatcher.artifact.size);
  assert.strictEqual(dispatcherWasmAsset.packaging, "local");
  assert.ok(manifest.assets.every(asset => asset.sha256 && /^[a-f0-9]{64}$/.test(asset.sha256)));
  assert.ok(manifest.assets.every(asset => Number.isFinite(asset.size) && asset.size >= 0));
  assert.ok(manifest.assets.every(asset => asset.contentType && asset.cacheKey));
  if (!remoteWasmEnabled) {
    const compressedWasmAsset = manifest.assets.find(asset => asset.target === "godot/index.wasm.br");
    assert.ok(compressedWasmAsset, "manifest should include generated local brotli wasm.");
    assert.strictEqual(compressedWasmAsset.packaging, "local");
    assert.strictEqual(compressedWasmAsset.generatedFrom, "godot/index.wasm");
    assert.strictEqual(compressedWasmAsset.contentEncoding, "br");
    const compressedDispatcherWasmAsset = manifest.assets.find(asset => asset.target === expectedDispatcherBrTarget);
    assert.ok(compressedDispatcherWasmAsset, `微信包 manifest 必须包含 Brotli 压缩产物：${expectedDispatcherBrTarget}。`);
    assert.strictEqual(compressedDispatcherWasmAsset.sha256, manifest.commercialManifest.godot.dispatcher.artifact.compressedSha256);
    assert.strictEqual(compressedDispatcherWasmAsset.size, manifest.commercialManifest.godot.dispatcher.artifact.compressedSize);
    assert.strictEqual(compressedDispatcherWasmAsset.generatedFrom, expectedDispatcherWasmTarget);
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
      if (!isStaticSingleWasmPackage) {
        expectedRemoteTargets.push("godot/index.side.wasm");
      }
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
      if (!isStaticSingleWasmPackage) {
        const sideWasmAsset = manifest.assets.find(asset => asset.target === "godot/index.side.wasm");
        assert.strictEqual(sideWasmAsset.packaging, "local");
      }
    }
  } else {
    assert.ok(manifest.assets.every(asset => asset.packaging === "local"));
  }

  assertNonEmpty("godot/index.js");
  if (!remoteMode || !remoteWasmEnabled) {
    assertNonEmpty("godot/index.wasm");
    assertNonEmpty("godot/index.wasm.br");
    assertWasmMiniGameFeatureCompat(path.join(packageDir, "godot", "index.wasm"), "微信 godot/index.wasm");
    assertWasmMiniGameFeatureCompat(
      zlib.brotliDecompressSync(fs.readFileSync(path.join(packageDir, "godot", "index.wasm.br"))),
      "微信解压后的 godot/index.wasm.br",
    );
    if (!isStaticSingleWasmPackage) {
      assertNonEmpty("godot/index.side.wasm");
      assertNonEmpty("godot/index.side.wasm.br");
    }
  }
  if (!remoteMode) {
    assertNonEmpty("godot/index.pck.bin.txt");
  }

  nodeCheck(path.join(packageDir, "game.js"));
  nodeCheck(path.join(packageDir, "adapter", "jsbradge-minigame-compat.js"));
  nodeCheck(path.join(packageDir, "adapter", "wechat-godot-adapter.js"));
  for (const file of collectRelativeFiles(path.join(packageDir, "godot-sdk")).filter(filePath => path.extname(filePath).toLowerCase() === ".js")) {
    nodeCheck(path.join(packageDir, "godot-sdk", file));
  }
  for (const file of collectRelativeFiles(path.join(packageDir, "mini-game-host", "shared-sdk")).filter(filePath => path.extname(filePath).toLowerCase() === ".js")) {
    nodeCheck(path.join(packageDir, "mini-game-host", "shared-sdk", file));
  }
  nodeCheck(path.join(packageDir, "jsbradge_minigame_js_resources", "entry.mjs.js"));
  nodeCheck(path.join(root, "wechat-host", "jsbradge-minigame-compat.js"));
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
  assert.doesNotMatch(
    packageToolSource,
    /requiredSmoke/,
    "微信商业打包器不得合成 ABI 验收成功。",
  );
  assert.doesNotMatch(
    packageToolSource,
    /const beforeScore = initialState\.score|const afterScore = scoredState && scoredState\.score/,
    "basketball commercial smoke must not synthesize host-side score state.",
  );

  const gameJs = read("game.js");
  assert.match(gameJs, /require\("\.\/adapter\/jsbradge-minigame-compat\.js"\)/);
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
  if (isStaticSingleWasmPackage) {
    assert.match(
      gameJs,
      /staticSingleWasm:\s*true/,
      "静态单 .wasm 微信包必须显式声明 staticSingleWasm: true。",
    );
    assert.match(
      gameJs,
      /gdextensionLibs:\s*\[\]/,
      "静态单 .wasm 微信包不应请求动态 gdextensionLibs。",
    );
  } else {
    assert.match(
      gameJs,
      /gdextensionLibs:\s*\[\s*"godot\/jsbradge_runtime\.wasm"\s*\]/,
      "微信包必须显式把 C++ dispatcher side module 路径传给 Godot Engine。",
    );
  }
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
  assert.match(gameJs, /__jsbradgeTypedAbiV2Contract/);
  assert.match(gameJs, /function validateTypedAbiV2Contract\(\)/);
  assert.doesNotMatch(gameJs, /shouldRunTypedAbiSmoke|__jsbradgeTypedAbiSmokeEnabled|manual-commercial-runtime/);
  assert.doesNotMatch(gameJs, /__jsbradgeInputTraceEnabled|function shouldTraceTypedInput\(|wechat-typed-input-call/);
  assert.doesNotMatch(gameJs, /typed-abi-smoke/);
  assert.match(gameJs, /normalizeGodotEvent/);
  assert.match(gameJs, /godot-event-ignored/);
  assert.match(gameJs, /function installGodotEventReceiverRoots\(\)/);
  assert.match(gameJs, /root\.__jsbradgeReceiveGodotEvent\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /wechatWindow\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /gameGlobal\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
  assert.match(gameJs, /require\("\.\/adapter\/jsbradge-minigame-compat\.js"\)/);
  assert.match(gameJs, /__jsbradgeGodotWasmFunctionWrappers/);
  if (!isStaticSingleWasmPackage) {
    assert.match(gameJs, /"ppp": "godot\/jsbradge-wasm-function-wrappers\/jsfunc-ppp\.wasm"/);
  }
  assert.match(gameJs, /jsbradge-minigame-compat-required/);
  assert.doesNotMatch(gameJs, /puerts-minigame-entry-loaded/);
  assert.match(gameJs, /validateTypedAbiV2Contract/);
  assert.match(gameJs, /__jsbradgeGodotWasmModule/);
  assert.match(gameJs, /__jsbradgeGodotModule/);
  assert.match(gameJs, /__jsbradgeDynamicLibraryExports/);
  assert.match(gameJs, /resolveGodotTypedAbiBridge/);
  assert.match(gameJs, /sdk\.createTypedAbiBridge\(\{ module: module \}\)/);
  assert.match(gameJs, /sideExports\.jsbradge_typed_abi_version/);
  assert.match(gameJs, /sideExports\.jsbradge_typed_abi_capabilities/);
  assert.match(gameJs, /sideExports\.jsbradge_typed_abi_runtime_id/);
  assert.doesNotMatch(gameJs, /root\.__jsbradgeGodotWasmModule\s*=\s*bridge/);
  assert.match(gameJs, /bridge\.containerBatchWrite/);
  assert.doesNotMatch(gameJs, /requiredSmoke/);
  assert.match(gameJs, /typed-abi-v2-contract-started/);
  assert.match(gameJs, /typed-abi-v2-contract-failed/);
  assert.match(gameJs, /typed-abi-v2-contract-passed/);
  assert.match(gameJs, /typed-abi-v2-continuation-probe-passed/);
  assert.match(gameJs, /continuationProbe:\s*"passed"/);
  assert.match(gameJs, /continuationProbeSideEffectCount:\s*1/);
  assert.match(gameJs, /elapsedMs:\s*validationCompletedAt - validationStartedAt/);
  assert.match(gameJs, /dispatcherBackend:\s*"web-wasm-typed-abi"/);
  assert.match(gameJs, /abiVersion:\s*bridge\.abiVersion/);
  assert.match(gameJs, /capabilities:\s*bridge\.capabilities/);
  assert.match(gameJs, /runtimeId:\s*bridge\.runtimeId/);
  assert.match(gameJs, /classifyGodotRendererBlocker/);
  assert.match(gameJs, /godot-render-blocked/);
  assert.match(gameJs, /webgl_fragment_uniform_vectors_exceeded/);
  assert.match(gameJs, /ignoreRuntimeLogRequestFailure/);
  assert.match(gameJs, /persistentPaths:\s*\[\]/);
  assert.match(gameJs, /game-entry/);
  assert.match(gameJs, /wechat-godot-boot-started/);
  assert.match(gameJs, /typed-abi-v2-contract-started/);
  assert.match(gameJs, /jsbradge-minigame-compat-required/);
  assert.match(gameJs, /adapter-required/);
  assert.doesNotMatch(gameJs, /installGodotJsBehaviourRuntime/);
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
  assert.doesNotMatch(gameJs, /godot-js-behaviour-host-installed/);
  assert.doesNotMatch(gameJs, /Basketball behaviour host is missing for score smoke\./);
  assert.doesNotMatch(gameJs, /basketball-score-chain-observed/);
  assert.doesNotMatch(gameJs, /typed-abi-basketball-smoke-passed/);
  assert.doesNotMatch(gameJs, /typed-abi-smoke-skipped|godot-start-typed-abi-smoke-skipped/);
  const contractStartedIndex = gameJs.indexOf('recordRuntimeLog("info", "typed-abi-v2-contract-started"');
  const godotStartedIndex = gameJs.indexOf('recordRuntimeLog("info", "godot-started"');
  const startupSummaryIndex = gameJs.indexOf('recordRuntimeLog("info", "jsbradge-startup-summary"');
  assert.ok(contractStartedIndex >= 0, "WeChat package must validate Typed ABI v2 during commercial startup.");
  assert.ok(godotStartedIndex >= 0, "WeChat package must record godot-started in normal commercial startup.");
  assert.ok(startupSummaryIndex >= 0, "WeChat package must record jsbradge-startup-summary in normal commercial startup.");
  assert.ok(
    godotStartedIndex < contractStartedIndex,
    "WeChat commercial startup must record godot-started before validating Typed ABI v2.",
  );
  assert.ok(
    startupSummaryIndex < contractStartedIndex,
    "WeChat commercial startup must record jsbradge-startup-summary before validating Typed ABI v2.",
  );
  assertCommercialTsRuntime(gameJs, manifest);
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
      "commercial-project",
      "Configured project must use the generic commercial acceptance role.",
    );
    assert.deepStrictEqual(manifest.profile.commercialPolicy, {
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      typescriptOwnsBusinessLogic: true,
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
    if (!isStaticSingleWasmPackage) {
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
  }

  const adapterJs = read("adapter/wechat-godot-adapter.js");
  const compatJs = read("adapter/jsbradge-minigame-compat.js");
  assert.match(compatJs, /__tgjsSetPromiseRejectCallback/);
  assert.match(compatJs, /wxRequire/);
  assert.match(compatJs, /jsbradge_minigame_js_resources/);
  const entryJs = read("jsbradge_minigame_js_resources/entry.mjs.js");
  const resourcesManifest = readJson("jsbradge_minigame_js_resources/jsbradge.minigame-resources.json");
  const scriptSlotManifest = readJson("jsbradge_minigame_js_resources/godot-script-slots.json");
  assertNoShadowedJsBuiltinsInMiniGameResources(packageDir);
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
  assert.deepStrictEqual(scriptSlotManifest.scenePaths, miniGameProjectConfig.scriptSlotScenes.slice().sort());
  assert.ok(scriptSlotManifest.scripts.some(script => script.className === "JSGameManager"));
  assert.ok(scriptSlotManifest.scripts.some(script => script.className === "JSBallBehaviour"));
  for (const resource of [
    "scripts/ts/BasketballGameManager.ts",
    "scripts/ts/BasketballBall.ts",
    "native-js/basketball/jsbradge.bundle.json",
    "native-js/basketball/JSGameManager.js",
    "native-js/basketball/JSBallBehaviour.js",
  ]) {
    assert.ok(scriptSlotManifest.resources.some(item => item.resource === resource), `Configured script-slot resource is missing: ${resource}`);
  }
  assert.doesNotMatch(JSON.stringify(scriptSlotManifest), /CommercialAuthoringDemo|EditorCommercialRuntimeDemo|JSNativeScriptDemo/);
  const hasBehaviourHostEntry = /createGodotJsBehaviourHost/.test(entryJs);
  assert.ok(hasBehaviourHostEntry, "entry.mjs.js should expose the JsBradge behaviour host.");
  assert.match(entryJs, /JSGameManager/);
  assert.match(entryJs, /JSBallBehaviour/);
  assert.ok(resourcesManifest.resources.includes("JSGameManager.js"));
  assert.ok(resourcesManifest.resources.includes("JSBallBehaviour.js"));
  assert.ok(resourcesManifest.resources.includes("jsbradge/godot.js"));
  assert.ok(resourcesManifest.resources.includes("node_modules/jsbradge/godot.js"));
  assert.doesNotMatch(compatJs, /Reporter|thirdErrorReport|errorReport/);
  assert.match(adapterJs, /HTMLCanvasElement/);
  assert.match(adapterJs, /fetchMiniGameFile/);
  assert.match(adapterJs, /fetch-local/);
  assert.match(adapterJs, /fetch-wasm-path-only/);
  assert.match(adapterJs, /readEmbeddedAsset/);
  assert.match(adapterJs, /decodeBase64ToArrayBuffer/);
  assert.match(adapterJs, /resolveRemoteAssetUrl/);
  assert.match(adapterJs, /createDataUrlFromBlob/);
  const sharedBinaryIoJs = read("mini-game-host/shared-sdk/minigame-binary-io.js");
  assert.match(adapterJs, /\.\.\/mini-game-host\/shared-sdk\/minigame-binary-io\.js/);
  assert.doesNotMatch(adapterJs, /function createDeflateDecoder\s*\(/);
  assert.doesNotMatch(adapterJs, /function inflateRawBytes\s*\(/);
  assert.doesNotMatch(adapterJs, /function MiniResponse\s*\(/);
  assert.match(sharedBinaryIoJs, /MiniReadableStream/);
  assert.match(sharedBinaryIoJs, /MiniResponse\.prototype\.abort/);
  assert.match(sharedBinaryIoJs, /MiniHeaders\.prototype\.forEach/);
  assert.match(adapterJs, /jsbradge-runtime-log-/);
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
  assert.equal(
    (godotRuntimeJs.match(/function __jsbradgeCanUseEmscriptenInstantiateStreaming\(/g) || []).length,
    1,
    "WeChat Godot runtime must define the Emscripten streaming probe exactly once.",
  );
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
  if (!isStaticSingleWasmPackage) {
    assert.match(godotRuntimeJs, /__jsbradgeIsGodotWasmTableSetTypeError\(err\)/);
    assert.match(godotRuntimeJs, /__jsbradgeConvertJsFunctionToWasm\(func,\s*sig,\s*bytes\)/);
    assert.match(godotRuntimeJs, /__jsbradgeResolveGodotWasmFunctionWrapperPath\(sig,\s*bytes\)/);
    assert.match(godotRuntimeJs, /__jsbradgeGodotWasmFunctionWrappers/);
    assert.match(godotRuntimeJs, /godot\/jsbradge-wasm-function-wrappers\/jsfunc-/);
  } else {
    assert.match(
      godotRuntimeJs,
      /__jsbradgeStaticWasmExports/,
      "Static single-WASM runtime must expose Module.__jsbradgeStaticWasmExports.",
    );
  }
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
  if (!isStaticSingleWasmPackage) {
    assert.match(godotRuntimeJs, /__jsbradgeResolveGodotDylibName\(libName,\s*dynamicLibraries,\s*LDSO\)/);
    assert.match(godotRuntimeJs, /godot-dylib-name-resolved/);
    assert.match(godotRuntimeJs, /__jsbradgeGodotDylibPendingLoads/);
    assert.match(godotRuntimeJs, /__jsbradgeRememberGodotDylibPendingLoad/);
    assert.match(godotRuntimeJs, /__jsbradgeGetGodotDylibPendingLoad/);
    assert.match(godotRuntimeJs, /__jsbradgeForgetGodotDylibPendingLoad/);
    assert.match(godotRuntimeJs, /godot-dylib-load-coalesced/);
  }
  assert.doesNotMatch(
    godotRuntimeJs,
    /\?\.[A-Za-z_$[]/,
    "微信包 godot/index.js 不得保留 ES2020 可选链语法，否则微信上传/预览压缩器会报 SyntaxError。",
  );
  if (!isStaticSingleWasmPackage) {
    assert.match(
      godotRuntimeJs,
      /dso\s*&&\s*dso\.exports\s*===\s*"loading"\)/,
      "微信包 Godot runtime 必须先识别 pending GDExtension side module，不能直接触发 Emscripten abort。",
    );
    assert.doesNotMatch(
      godotRuntimeJs,
      /dso\s*&&\s*dso\.exports\s*===\s*"loading"\s*&&\s*flags\.loadAsync/,
      "微信包 Godot runtime 必须覆盖同步 dlopen，不能只覆盖异步 loadAsync。",
    );
    assert.match(godotRuntimeJs, /var jsbradgeLoadDylibsPromise\s*=\s*loadDylibs\(\)/);
    assert.match(
      godotRuntimeJs,
      /return jsbradgeLoadDylibsPromise\.then\(\(\)\s*=>\s*wasmExports\)/,
      "微信包 Godot runtime 必须等待 side module 加载完成后再完成启动。",
    );
  }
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
  if (!profile || !profile.commercialPolicy || profile.commercialPolicy.canvasFallbackAllowed !== false) {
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
  const profile = manifest.profile || {};
  assert.equal(profile.name, miniGameProjectConfig.profileName);
  return {
    name: miniGameProjectConfig.profileName,
    resourceSourceDir: expectedResourceSourceLabel(),
    godotMainScene: miniGameProjectConfig.mainScene,
  };
}

function expectedResourceSourceLabel() {
  return path.relative(
    root,
    path.resolve(root, "godot-js-bridge-demo", miniGameProjectConfig.resourceSourceDir),
  ).replace(/\\/g, "/");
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

function assertCommercialWechatUploadSizeBudgets(projectConfig) {
  const ignoreRules = Array.isArray(projectConfig.packOptions && projectConfig.packOptions.ignore)
    ? projectConfig.packOptions.ignore
    : [];
  const ignoredFiles = new Set(
    ignoreRules.filter(rule => rule && rule.type === "file" && rule.value).map(rule => String(rule.value).replace(/^\/+/, "")),
  );
  const ignoredFolders = ignoreRules
    .filter(rule => rule && rule.type === "folder" && rule.value)
    .map(rule => String(rule.value).replace(/^\/+/, "").replace(/\/+$/, "") + "/");
  let mainBytes = 0;
  let godotSubpackageBytes = 0;
  let godotPackSubpackageBytes = 0;
  let jsResourcesSubpackageBytes = 0;
  for (const fullPath of walkFiles(packageDir)) {
    const rel = path.relative(packageDir, fullPath).replace(/\\/g, "/");
    if (rel === "project.config.json" || rel === "project.private.config.json") {
      continue;
    }
    if (ignoredFiles.has(rel) || ignoredFolders.some(prefix => rel.startsWith(prefix))) {
      assert.ok(
        !/\.(?:js|mjs|cjs)$/i.test(rel),
        `WeChat package must not leave ignored JS files on disk (${rel}); WeChat DevTools useCompilerModule emits module-fetch errors for ignored .js files.`,
      );
      continue;
    }
    const size = fs.statSync(fullPath).size;
    if (rel.startsWith("godot/")) {
      godotSubpackageBytes += size;
    } else if (rel.startsWith("godot-pack/")) {
      godotPackSubpackageBytes += size;
    } else if (rel.startsWith("jsbradge_minigame_js_resources/")) {
      jsResourcesSubpackageBytes += size;
    } else {
      mainBytes += size;
    }
  }
  const totalBytes = mainBytes + godotSubpackageBytes + godotPackSubpackageBytes + jsResourcesSubpackageBytes;
  assert.ok(
    mainBytes < 4 * 1024 * 1024,
    `WeChat main package source size exceeded 4MB limit: ${Math.round(mainBytes / 1024)}KB`,
  );
  assert.ok(
    godotSubpackageBytes < 20 * 1024 * 1024,
    `WeChat godot subpackage source size exceeded 20MB limit: ${Math.round(godotSubpackageBytes / 1024)}KB`,
  );
  assert.ok(
    godotPackSubpackageBytes < 20 * 1024 * 1024,
    `WeChat godot-pack subpackage source size exceeded 20MB limit: ${Math.round(godotPackSubpackageBytes / 1024)}KB`,
  );
  assert.ok(
    jsResourcesSubpackageBytes < 20 * 1024 * 1024,
    `WeChat jsbradge-resources subpackage source size exceeded 20MB limit: ${Math.round(jsResourcesSubpackageBytes / 1024)}KB`,
  );
  assert.ok(
    totalBytes < 30 * 1024 * 1024,
    `WeChat total upload source size exceeded 30MB subpackage limit: ${Math.round(totalBytes / 1024)}KB (main=${Math.round(mainBytes / 1024)}KB, godot=${Math.round(godotSubpackageBytes / 1024)}KB, godotPack=${Math.round(godotPackSubpackageBytes / 1024)}KB, jsResources=${Math.round(jsResourcesSubpackageBytes / 1024)}KB)`,
  );
}

function assertSharedSdkPackageMatchesSource() {
  const packagedSharedSdkDir = path.join(packageDir, "mini-game-host", "shared-sdk");
  const packagedFiles = collectRelativeFiles(packagedSharedSdkDir);
  const sourceFiles = collectRelativeFiles(sharedSdkSourceDir);
  const generatedJsonWrappers = sourceFiles
    .filter(relativePath => relativePath.endsWith(".json") && !relativePath.endsWith(".manifest.json"))
    .map(relativePath => `${relativePath}.js`);
  const generatedRuntimeWrappers = [
    "generated/godot-full-api-abi.runtime.json.js",
    "generated/godot-typed-object-model.runtime.json.js",
  ];
  assert.deepStrictEqual(
    packagedFiles,
    [...sourceFiles, ...generatedJsonWrappers, ...generatedRuntimeWrappers].sort(),
    "Packaged shared SDK files must match source files plus generated JSON and compact runtime wrappers.",
  );
  for (const relativePath of sourceFiles) {
    assert.strictEqual(
      fileSha256(path.join(packagedSharedSdkDir, relativePath)),
      fileSha256(path.join(sharedSdkSourceDir, relativePath)),
      `Packaged shared SDK file content mismatch: ${relativePath}`,
    );
  }
  for (const relativePath of generatedJsonWrappers) {
    const sourceJsonPath = path.join(sharedSdkSourceDir, relativePath.slice(0, -3));
    const wrapperPath = path.join(packagedSharedSdkDir, relativePath);
    const wrapperModule = { exports: {} };
    vm.runInNewContext(fs.readFileSync(wrapperPath, "utf8"), {
      module: wrapperModule,
      exports: wrapperModule.exports,
    }, { filename: wrapperPath });
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(wrapperModule.exports)),
      JSON.parse(fs.readFileSync(sourceJsonPath, "utf8")),
      `Packaged shared SDK JSON wrapper content mismatch: ${relativePath}`,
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

function assertTypedAbiV2Exports(filePath) {
  const module = new WebAssembly.Module(fs.readFileSync(filePath));
  const exports = new Set(WebAssembly.Module.exports(module).map(entry => entry.name));
  for (const name of [
    "jsbradge_typed_abi_version",
    "jsbradge_typed_abi_capabilities",
    "jsbradge_typed_abi_runtime_id",
    "jsbradge_typed_abi_dispatch_v2",
    "jsbradge_typed_abi_resume_v2",
    "jsbradge_typed_abi_discard_v2",
    "jsbradge_typed_container_batch_read",
    "jsbradge_typed_container_batch_write",
    "jsbradge_typed_abi_alloc",
    "jsbradge_typed_abi_free",
  ]) {
    assert.ok(exports.has(name), `微信包内 Web Runtime 缺少 Typed ABI v2 导出：${name}`);
  }
}

function currentHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function createExpectedTsBundleManifest(profile) {
  const resourcesManifest = readJson("jsbradge_minigame_js_resources/jsbradge.minigame-resources.json");
  return createTsBundleDescriptor({
    packageRoot: packageDir,
    source: profile.resourceSourceDir || normalizeResourceSourceDir(resourcesManifest.sourceDir),
    manifest: "jsbradge_minigame_js_resources/jsbradge.minigame-resources.json",
  });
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

function assertCommercialTsRuntime(gameJs, manifest) {
  const policy = manifest.profile.commercialPolicy || {};
  assert.strictEqual(
    policy.typescriptOwnsBusinessLogic,
    true,
    "Commercial profile must declare TypeScript-owned business logic.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']shoot_ball["']/,
    "Commercial WeChat runtime smoke must not contain project business method calls.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']record_prescore["']/,
    "Commercial WeChat runtime smoke must not contain project score calls.",
  );
  assert.doesNotMatch(
    gameJs,
    /(?:^|[,{]\s*)["']?method["']?\s*:\s*["']record_score["']/,
    "Commercial WeChat runtime smoke must not contain project score calls.",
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
  const compatPath = path.join(packageDir, "adapter", "jsbradge-minigame-compat.js");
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
  assert.strictEqual(sandbox.__jsbradgeMiniGameCompat.version, "0.1.0");
  assert.strictEqual(sandbox.__jsbradgeMiniGameCompat.resourceRoot, "jsbradge_minigame_js_resources");
  assert.strictEqual(sandbox.__jsbradgeMiniGameCompat.hasWxRequire, true);
  assert.strictEqual(sandbox.__jsbradgeMiniGameCompat.hasPromiseRejectCallback, true);

  function promiseRejectCallback() {}
  sandbox.__tgjsSetPromiseRejectCallback(promiseRejectCallback);
  assert.strictEqual(unhandledRejectionHandler, promiseRejectCallback);

  assert.deepStrictEqual(
    sandbox.__jsbradgeLoadPuertsMiniGameModule("game/main"),
    { modulePath: "jsbradge_minigame_js_resources/game/main.js" },
  );
  assert.deepStrictEqual(
    sandbox.__jsbradgeLoadPuertsMiniGameModule("game/boot.js"),
    { modulePath: "jsbradge_minigame_js_resources/game/boot.js" },
  );
  assert.deepStrictEqual(requiredModules, [
    "jsbradge_minigame_js_resources/game/main.js",
    "jsbradge_minigame_js_resources/game/boot.js",
  ]);
  assert.ok(runtimeLogs.some(entry => entry.source === "jsbradge-minigame-compat-installed"));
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
    require(request) {
      if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
        return require(path.join(packageDir, "mini-game-host", "shared-sdk", "minigame-binary-io.js"));
      }
      throw new Error(`Unexpected require in WeChat adapter sandbox: ${request}`);
    },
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

  // Zero-copy & reference-cleanup verification on MiniResponse + deflate fetch.
  const origSlice = ArrayBuffer.prototype.slice;
  let largeSliceCount = 0;
  ArrayBuffer.prototype.slice = function patchedSlice(begin, end) {
    if (this.byteLength >= 1024) {
      largeSliceCount += 1;
    }
    return origSlice.call(this, begin, end);
  };
  try {
    const rawDirect = new Uint8Array(4096).fill(0x5a).buffer;
    const directResp = new sandbox.Response(rawDirect);
    const consumedDirect = await directResp.arrayBuffer();
    assert.strictEqual(consumedDirect, rawDirect, "MiniResponse.arrayBuffer() must return exact ArrayBuffer without slice.");
    assert.strictEqual(directResp._body.chunks.length, 0, "MiniResponse.arrayBuffer() must release chunk reference.");
    assert.strictEqual(largeSliceCount, 0, "Zero large ArrayBuffer.slice calls expected on uncloned MiniResponse.");

    const cloneableRaw = new Uint8Array(4096).fill(0x3c).buffer;
    const baseResp = new sandbox.Response(cloneableRaw);
    const clonedResp = baseResp.clone();
    assert.strictEqual(await clonedResp.arrayBuffer(), cloneableRaw);
    assert.strictEqual(await baseResp.arrayBuffer(), cloneableRaw);
    assert.strictEqual(largeSliceCount, 0);
  } finally {
    ArrayBuffer.prototype.slice = origSlice;
  }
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

function assertNoShadowedJsBuiltinsInMiniGameResources(targetPackageDir) {
  const resourcesDir = path.join(targetPackageDir, "jsbradge_minigame_js_resources");
  const shadowedBuiltinsPattern =
    /(^|[;{\r\n])\s*(?:class|function|var|let|const)\s+(Object|Array|Function|Symbol|Reflect|Proxy|Error|TypeError|ReferenceError|RangeError|SyntaxError|JSON|RegExp|WeakRef|Crypto|CryptoKey|Performance|Promise|Map|Set|Math|Date|String|Number|Boolean)\b/;
  for (const filePath of walkFiles(resourcesDir)) {
    if (!filePath.endsWith(".js")) continue;
    const relativeToResources = path.relative(resourcesDir, filePath).replace(/\\/g, "/");
    if (relativeToResources.startsWith("godot-script-slots/")) continue;
    const content = fs.readFileSync(filePath, "utf8");
    const match = shadowedBuiltinsPattern.exec(content);
    assert.strictEqual(
      match,
      null,
      `Mini-game JS resource must not declare shadowed JS built-in "${match ? match[2] : ""}" in ${path.relative(targetPackageDir, filePath)}`,
    );
  }
  const generatedPath = path.join(resourcesDir, "jsbradge", "generated", "godot.typed.generated.js");
  const generatedSource = fs.readFileSync(generatedPath, "utf8");
  assert.match(generatedSource, /\bclass __GodotObject\b/, "Generated typed SDK should rename local Object class to __GodotObject.");
  assert.match(generatedSource, /\bexports\.Object\s*=\s*__GodotObject\b/, "Generated typed SDK must still export Object.");

  const verifyLoadedExports = (codeText, label) => {
    const mod = { exports: {} };
    const req = createRequire(generatedPath);
    const wrapped = `(function(exports, require, module, __filename, __dirname) {\n${codeText}\n})`;
    const fn = vm.runInNewContext(wrapped, {
      Object,
      Array,
      Function,
      Symbol,
      Reflect,
      Proxy,
      Error,
      TypeError,
      ReferenceError,
      RangeError,
      SyntaxError,
      JSON,
      WeakRef,
      Promise,
      Map,
      Set,
      Math,
      Date,
      String,
      Number,
      Boolean,
      Int32Array,
      Uint8Array,
      globalThis,
      console,
    }, { filename: generatedPath });
    fn(mod.exports, req, mod, generatedPath, path.dirname(generatedPath));
    assert.strictEqual(typeof mod.exports.Object, "function", `${label}: exported Object must be a constructor.`);
    assert.notStrictEqual(mod.exports.Object, Object, `${label}: exported Object must be the Godot class, not JS Object.`);
    assert.strictEqual(mod.exports.Object.name, "Object", `${label}: exported Object.name must remain "Object".`);
    assert.strictEqual(mod.exports.Object.typedClassId, 1000, `${label}: exported Object.typedClassId must remain 1000.`);
    assert.strictEqual(typeof mod.exports.Input, "function", `${label}: exported Input must be a constructor.`);
    assert.strictEqual(
      Object.getPrototypeOf(mod.exports.Input.prototype),
      mod.exports.Object.prototype,
      `${label}: Input must inherit from Godot Object.`,
    );
  };

  verifyLoadedExports(generatedSource, "ES2019");
  const ts = require(path.join(root, "node_modules", "typescript"));
  const es5Output = ts.transpileModule(generatedSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES5,
      module: ts.ModuleKind.CommonJS,
      allowJs: true,
      sourceMap: false,
      esModuleInterop: false,
    },
    fileName: generatedPath,
    reportDiagnostics: true,
  });
  const es5Error = (es5Output.diagnostics || []).find(d => d.category === ts.DiagnosticCategory.Error);
  assert.strictEqual(es5Error, undefined, `ES5 transpile of godot.typed.generated.js failed: ${es5Error ? es5Error.messageText : ""}`);
  assert.strictEqual(
    shadowedBuiltinsPattern.exec(es5Output.outputText),
    null,
    "ES5-transpiled godot.typed.generated.js must not hoist var Object or shadow any JS built-in.",
  );
  verifyLoadedExports(es5Output.outputText, "ES5-hoisted");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
