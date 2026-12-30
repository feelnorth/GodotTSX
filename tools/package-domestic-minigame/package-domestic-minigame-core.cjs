"use strict";

const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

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
  getMiniGamePlatformSpec,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");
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
} = require("../package-wechat-minigame/wechat-json-module-wrappers.cjs");
const {
  resolveQuickGameSigningFiles,
  createDefaultLogoPngBuffer,
  buildSignedQuickGameRpk,
} = require("./rpk-builder.cjs");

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

function packageDomesticMiniGame(options = {}) {
  const root = path.resolve(options.root || path.resolve(__dirname, "..", ".."));
  const platform = String(options.platform || "").trim().toLowerCase();
  const spec = getMiniGamePlatformSpec(platform);
  if (!spec || platform === "wechat" || platform === "douyin") {
    throw new Error(`不支持的新增国内小游戏打包平台：${platform || "未提供"}。`);
  }

  const miniGameProjectConfig = loadMiniGameProjectConfig({ frameworkRoot: root, platform });
  const godotProjectRoot = miniGameProjectConfig.projectRoot;
  const buildRoot = path.join(godotProjectRoot, "build");
  const webBuildDir = miniGameProjectConfig.webBuildDir;
  const webExportMetadataPath = path.join(webBuildDir, "godottsx.web-export.json");
  const outputDir = miniGameProjectConfig.outputDir;
  const sourceWebRuntimePath = path.join(
    godotProjectRoot,
    "addons",
    "godottsx_runtime",
    "bin",
    "web",
    "release",
    "godottsx_runtime.wasm",
  );
  const exportedWebRuntimePath = path.join(webBuildDir, "godottsx_runtime.wasm");
  const universalAdapterSource = path.join(root, "mini-game-host", "platforms", "universal-godot-adapter.js");
  const pckDiskCacheSource = path.join(root, "mini-game-host", "platforms", "minigame-pck-disk-cache.js");
  const bundleDiskBridgeSource = path.join(root, "mini-game-host", "platforms", "minigame-bundle-disk-bridge.js");
  const bootSplashSource = path.join(root, "mini-game-host", "platforms", "minigame-boot-splash.js");
  const universalHotUpdateSource = path.join(root, "mini-game-host", "platforms", "universal-hotupdate-runtime.js");
  const universalSdkDir = path.join(root, "mini-game-host", "platforms", "universal-godot-sdk");
  const minigameCompatSource = path.join(root, "wechat-host", "godottsx-minigame-compat.js");
  const sharedSdkDir = path.join(root, "mini-game-host", "shared-sdk");
  const godotPackBinName = "index.bin";
  const isRemotePack = Boolean(miniGameProjectConfig.remoteAssetBaseUrl);

  const upperPlatform = platform.toUpperCase();
  const runtimeLogEndpoint = String(
    process.env[`${upperPlatform}_RUNTIME_LOG_ENDPOINT`] ||
      process.env.GODOTTSX_MINIGAME_RUNTIME_LOG_ENDPOINT ||
      "",
  ).trim();
  const runtimeLogSession = String(
    process.env[`${upperPlatform}_RUNTIME_LOG_SESSION`] ||
      process.env.GODOTTSX_MINIGAME_RUNTIME_LOG_SESSION ||
      "",
  ).trim();
  if (Boolean(runtimeLogEndpoint) !== Boolean(runtimeLogSession)) {
    throw new Error(`${spec.displayName} JSVM runtime evidence endpoint 与 session 必须同时配置或同时为空。`);
  }

  assertFile(webExportMetadataPath, `缺少 Godot Web 导出元数据文件：${webExportMetadataPath}。`);
  const webExportMetadata = readJsonFile(webExportMetadataPath);
  assertWebExportMatchesProject(webExportMetadata, miniGameProjectConfig, spec.displayName);

  const isStaticSingleWasm = detectStaticSingleWasmMode(webExportMetadata, webBuildDir, exportedWebRuntimePath);
  if (isStaticSingleWasm) {
    assertFile(path.join(webBuildDir, "index.wasm"), "缺少 Godot Web 导出主模块 index.wasm。");
    assertStaticWasmTypedAbiExports(path.join(webBuildDir, "index.wasm"));
  } else {
    assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: sourceWebRuntimePath,
      artifactLabel: `${platform}-web-release-wasm`,
      requireProvenance: true,
    });
    assertArtifactsIdentical({
      root,
      sourcePath: sourceWebRuntimePath,
      artifactPath: exportedWebRuntimePath,
      artifactLabel: `${platform}-web-export-side-module`,
    });
  }

  assertFile(path.join(webBuildDir, "index.js"), "缺少 Godot Web 导出脚本 index.js。");
  assertFile(path.join(webBuildDir, "index.wasm"), "缺少 Godot Web 导出模块 index.wasm。");
  assertFile(path.join(webBuildDir, "index.pck"), "缺少 Godot Web 导出资源包 index.pck。");
  assertFile(universalAdapterSource, "缺少通用小游戏 Godot 适配器源码。");
  assertFile(pckDiskCacheSource, "缺少通用小游戏远程 PCK 磁盘缓存模块源码。");
  assertFile(bundleDiskBridgeSource, "缺少通用小游戏 2A 零 MEMFS 分包磁盘直读桥源码。");
  assertFile(bootSplashSource, "缺少通用小游戏首屏零上下文污染启动进度条源码。");
  assertFile(universalHotUpdateSource, "缺少通用小游戏 13 平台双核热更新运行时源码。");
  assertDirectory(universalSdkDir, "缺少通用小游戏 Godot SDK 目录。");
  assertDirectory(sharedSdkDir, "缺少小游戏共享 SDK 目录。");
  assertFile(minigameCompatSource, "缺少小游戏运行时兼容层源码。");

  ensureGodotIgnoresGeneratedBuilds(buildRoot);
  resetOutputDirSafe(outputDir, spec.displayName);

  copyDir(universalSdkDir, path.join(outputDir, "godot-sdk"));
  copyDir(sharedSdkDir, path.join(outputDir, "mini-game-host", "shared-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  const adapterTargetRel = `adapter/${platform}-godot-adapter.js`;
  fs.copyFileSync(universalAdapterSource, path.join(outputDir, adapterTargetRel));
  fs.copyFileSync(pckDiskCacheSource, path.join(outputDir, "adapter", "minigame-pck-disk-cache.js"));
  fs.copyFileSync(bundleDiskBridgeSource, path.join(outputDir, "adapter", "minigame-bundle-disk-bridge.js"));
  fs.copyFileSync(bootSplashSource, path.join(outputDir, "adapter", "minigame-boot-splash.js"));
  fs.copyFileSync(universalHotUpdateSource, path.join(outputDir, "adapter", "universal-hotupdate-runtime.js"));
  fs.copyFileSync(minigameCompatSource, path.join(outputDir, "adapter", "godottsx-minigame-compat.js"));

  copyDir(webBuildDir, path.join(outputDir, "godot"), filePath => {
    const baseLower = path.basename(filePath).toLowerCase();
    if (
      baseLower === "index.html" ||
      baseLower === "index.icon.png" ||
      baseLower === "index.png" ||
      baseLower === "index.apple-touch-icon.png" ||
      baseLower === "index.audio.worklet.js" ||
      baseLower === "index.audio.position.worklet.js"
    ) {
      return false;
    }
    if (isStaticSingleWasm && (baseLower === "index.side.wasm" || baseLower === "godottsx_runtime.wasm")) {
      return false;
    }
    return true;
  });

  const rawPckSourcePath = path.join(outputDir, "godot", "index.pck");
  const rawPckBytes = fs.readFileSync(rawPckSourcePath);
  const rawPckSha256 = sha256Buffer(rawPckBytes);
  let compressedAssetsInfo;
  if (isRemotePack) {
    fs.rmSync(rawPckSourcePath, { force: true });
    compressedAssetsInfo = prepareRemotePckAndCompressWasm({
      outputDir,
      rawPckBytes,
      rawPckSha256,
      isStaticSingleWasm,
      displayName: spec.displayName,
      platformId: spec.id,
      projectId: miniGameProjectConfig.projectId,
      remoteAssetBaseUrl: miniGameProjectConfig.remoteAssetBaseUrl,
    });
  } else {
    fs.renameSync(rawPckSourcePath, path.join(outputDir, "godot", godotPackBinName));
    compressedAssetsInfo = {
      ...compressGodotAssets(outputDir, rawPckBytes, isStaticSingleWasm, spec.displayName),
      remotePackMap: {},
      remoteCdnDir: null,
    };
  }

  writeSubpackageEntries(outputDir, "godot", "godot", spec.family === "quickgame-rpk");
  if (!isRemotePack) {
    writeSubpackageEntries(outputDir, "godot-pack", "godot-pack", spec.family === "quickgame-rpk");
  }

  const runtimeJsPath = path.join(outputDir, "godot", "index.js");
  writeText(runtimeJsPath, patchGodotRuntimeJs(fs.readFileSync(runtimeJsPath, "utf8")));

  const godottsxResourceDir = path.join(outputDir, "godottsx_minigame_js_resources");
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: miniGameProjectConfig.resourceSourceDir,
    outputDir: godottsxResourceDir,
    commercial: true,
    slimMiniGameGeneratedSdk: true,
  });
  writeSubpackageEntries(outputDir, "godottsx_minigame_js_resources", "godottsx-resources", spec.family === "quickgame-rpk");

  installJsonModuleWrappers(path.join(outputDir, "mini-game-host", "shared-sdk"), {
    allowedClasses: minigameResources.referencedClasses,
    omitManifestJsonJsWrappers: true,
  });

  const scriptSlotResources = installGodotScriptSlotResources({
    projectPath: godotProjectRoot,
    outputDir: godottsxResourceDir,
    scenePaths: miniGameProjectConfig.scriptSlotScenes,
    commercial: true,
    commercialRequiredScripts: miniGameProjectConfig.commercialRequiredScripts,
    omitJavaScriptCopies: true,
  });

  const subpackages = [
    { name: "godot", root: "godot/" },
    ...(!isRemotePack ? [{ name: "godot-pack", root: "godot-pack/" }] : []),
    { name: "godottsx-resources", root: "godottsx_minigame_js_resources/" },
  ];

  if (spec.enforceLowercaseSubpackageRoots) {
    for (const sp of subpackages) {
      if (sp.root !== sp.root.toLowerCase() || sp.name !== sp.name.toLowerCase()) {
        throw new Error(`美团小游戏分包路径与名称必须全小写：${sp.name} -> ${sp.root}。`);
      }
    }
  }

  const packOptions = createPackOptions(
    godotPackBinName,
    isStaticSingleWasm,
    spec.family === "quickgame-rpk",
    isRemotePack,
  );
  writePlatformConfigurationFiles({
    spec,
    miniGameProjectConfig,
    outputDir,
    subpackages,
    packOptions,
    runtimeLogEndpoint,
  });

  const fileSizes = collectGodotFileSizes(webBuildDir, isStaticSingleWasm);
  writeText(
    path.join(outputDir, "game.js"),
    createPlatformGameJsSource({
      root,
      spec,
      miniGameProjectConfig,
      adapterTargetRel,
      subpackages,
      fileSizes,
      webExportMetadata,
      runtimeLogEndpoint,
      runtimeLogSession,
      isStaticSingleWasm,
      compressedAssetsInfo,
    }),
  );

  if (spec.family === "quickgame-rpk") {
    writeText(path.join(outputDir, "main.js"), '"use strict";\nmodule.exports = require("./game.js");\n');
    if (spec.emitVivoMinigameConfig) {
      writeText(
        path.join(outputDir, "src", "game.js"),
        '"use strict";\nmodule.exports = require("../game.js");\n',
      );
      writeText(
        path.join(outputDir, "minigame.config.js"),
        [
          '"use strict";',
          "module.exports = {",
          '  entry: "game.js",',
          '  externs: []',
          "};",
          "",
        ].join("\n"),
      );
    }
    ensureQuickGameLogoIcon(godotProjectRoot, outputDir);
  }

  let rpkSummary = null;
  if (spec.family === "quickgame-rpk") {
    const signing = resolveQuickGameSigningFiles({
      projectRoot: godotProjectRoot,
      outputDir,
      commonName: `${miniGameProjectConfig.packageName} (${spec.displayName})`,
      signingMode: miniGameProjectConfig.signingMode || "debug",
      releaseCertPath: miniGameProjectConfig.releaseCertPath || "",
      releaseKeyPath: miniGameProjectConfig.releaseKeyPath || "",
    });
    const rpkCandidateFiles = collectRelativeFiles(outputDir).filter(
      rel =>
        !rel.startsWith("sign/") &&
        !rel.startsWith("dist/") &&
        !isIgnoredByPackOptions(rel, packOptions.ignore),
    );
    const outRpkRelPath =
      signing.signingMode === "release"
        ? `dist/${miniGameProjectConfig.packageName}.release.rpk`
        : `dist/${miniGameProjectConfig.packageName}.debug.rpk`;
    rpkSummary = {
      ...buildSignedQuickGameRpk({
        outputDir,
        packageName: miniGameProjectConfig.packageName,
        privateKeyPem: signing.privateKeyPem,
        certificatePem: signing.certificatePem,
        includedRelativeFiles: rpkCandidateFiles,
        outRpkRelPath,
      }),
      signingMode: signing.signingMode,
      certificateFingerprintSha256: signing.fingerprintSha256,
    };
  }

  const packageFiles = collectRelativeFiles(outputDir);
  assertNoEmbeddedJsEngineArtifacts(packageFiles);

  const manifest = createPackageManifest({
    root,
    spec,
    miniGameProjectConfig,
    outputDir,
    godotPackBinName,
    isRemotePack,
    rawPckSha256,
    rawPckBytesLength: rawPckBytes.length,
    compressedAssetsInfo,
    minigameResources,
    scriptSlotResources,
    webExportMetadata,
    packageFiles,
    runtimeLogEndpoint,
    runtimeLogSession,
    isStaticSingleWasm,
    rpkSummary,
  });
  writeJson(path.join(outputDir, "godottsx.package.json"), manifest);

  const sizeReport = summarizeUploadSizes(outputDir, packOptions.ignore, subpackages);
  if (sizeReport.mainPackageBytes >= spec.maxMainPackageBytes) {
    throw new Error(
      `${spec.displayName} 上传主包超出平台上限（实际 ${(sizeReport.mainPackageBytes / 1024).toFixed(1)} KB，上限 ${(spec.maxMainPackageBytes / 1024 / 1024).toFixed(1)} MB）。`,
    );
  }

  const rpkNote = rpkSummary
    ? `，已签名 RPK ${(rpkSummary.rpkBytes / 1024 / 1024).toFixed(2)} MB -> ${rpkSummary.rpkRelPath}`
    : "";
  const packNote = isRemotePack
    ? `远程 CDN PCK -> ${compressedAssetsInfo.remoteCdnDir}`
    : `godot-pack 分包 ${((sizeReport.subpackages["godot-pack"] || 0) / 1024 / 1024).toFixed(2)} MB`;
  console.log(
    `${spec.displayName}包已生成：${outputDir}（上传主包 ${(sizeReport.mainPackageBytes / 1024).toFixed(1)} KB，godot 分包 ${(sizeReport.subpackages.godot / 1024 / 1024).toFixed(2)} MB，${packNote}${rpkNote}）`,
  );

  return {
    ok: true,
    platform: spec.id,
    displayName: spec.displayName,
    family: spec.family,
    outputDir,
    remoteCdnDir: compressedAssetsInfo.remoteCdnDir || null,
    mainPackPackaging: isRemotePack ? "remote" : "local",
    mainPackageBytes: sizeReport.mainPackageBytes,
    totalUploadBytes: sizeReport.totalUploadBytes,
    rpk: rpkSummary,
  };
}

function writeSubpackageEntries(outputDir, subDirRel, subpackageName, includeQuickGameMainJs) {
  const dir = path.join(outputDir, subDirRel);
  fs.mkdirSync(dir, { recursive: true });
  const body = `"use strict";\nmodule.exports = { name: ${JSON.stringify(subpackageName)} };\n`;
  writeText(path.join(dir, "game.js"), body);
  if (includeQuickGameMainJs) {
    writeText(path.join(dir, "main.js"), body);
  }
}

function ensureQuickGameLogoIcon(projectRoot, outputDir) {
  const logoDst = path.join(outputDir, "common", "logo.png");
  fs.mkdirSync(path.dirname(logoDst), { recursive: true });
  for (const cand of ["icon.png", "logo.png", "common/logo.png"]) {
    const src = path.join(projectRoot, cand);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, logoDst);
      return;
    }
  }
  fs.writeFileSync(logoDst, createDefaultLogoPngBuffer());
}

function writePlatformConfigurationFiles({
  spec,
  miniGameProjectConfig,
  outputDir,
  subpackages,
  packOptions,
  runtimeLogEndpoint,
}) {
  if (spec.family === "quickgame-rpk") {
    const qgSubpackages = subpackages.map(sp =>
      spec.subpackageField === "resource"
        ? { name: sp.name, resource: sp.root.replace(/\/+$/, "") }
        : { name: sp.name, root: sp.root },
    );
    const manifestJson = {
      package: miniGameProjectConfig.packageName,
      appId: miniGameProjectConfig.appId,
      name: miniGameProjectConfig.displayName || miniGameProjectConfig.projectName,
      versionName: miniGameProjectConfig.versionName,
      versionCode: miniGameProjectConfig.versionCode,
      minPlatformVersion: miniGameProjectConfig.minPlatformVersion,
      icon: "/common/logo.png",
      orientation: miniGameProjectConfig.orientation,
      deviceOrientation: miniGameProjectConfig.orientation,
      type: "game",
      config: {
        logLevel: runtimeLogEndpoint ? "debug" : "log",
      },
      display: {
        orientation: miniGameProjectConfig.orientation,
        fullScreen: true,
      },
      subpackages: qgSubpackages,
      packOptions,
    };
    writeJson(path.join(outputDir, "manifest.json"), manifestJson);
    return;
  }

  const gameJson = {
    ...(spec.highPerformanceFlags
      ? {
          appId: miniGameProjectConfig.appId,
          version: miniGameProjectConfig.versionName,
          iOSHighPerformance: true,
          "iOSHighPerformance+": true,
          androidHighPerformance: true,
          "androidHighPerformance+": true,
        }
      : {}),
    deviceOrientation: miniGameProjectConfig.orientation,
    subpackages,
  };
  writeJson(path.join(outputDir, "game.json"), gameJson);

  if (spec.projectConfigFile === "mini.project.json") {
    const miniProjectJson = {
      format: 2,
      appid: miniGameProjectConfig.appId,
      projectname: miniGameProjectConfig.projectName,
      miniprogramRoot: ".",
      ...(spec.id === "taobao"
        ? {
            projectType: "minigame",
            minigame: true,
          }
        : {
            projectType: "minigame",
          }),
      compileOptions: {
        es6: true,
        minified: true,
        component2: true,
      },
      uploadExclude: packOptions.ignore.map(item => item.value),
      packOptions,
    };
    writeJson(path.join(outputDir, "mini.project.json"), miniProjectJson);
    return;
  }

  const projectConfig = {
    appid: miniGameProjectConfig.appId,
    ...(spec.id === "qq" ? { qqappid: miniGameProjectConfig.appId } : {}),
    ...(spec.id === "kuaishou" ? { ksappid: miniGameProjectConfig.appId } : {}),
    ...(spec.id === "bilibili" ? { biliappid: miniGameProjectConfig.appId } : {}),
    projectname: miniGameProjectConfig.projectName,
    compileType: "game",
    setting: runtimeLogEndpoint ? { es6: true, urlCheck: false } : { es6: true },
    packOptions,
  };
  writeJson(path.join(outputDir, "project.config.json"), projectConfig);

  if (spec.id === "meituan") {
    writeJson(path.join(outputDir, "mt.config.json"), {
      platform: "meituan",
      appid: miniGameProjectConfig.appId,
      projectname: miniGameProjectConfig.projectName,
      strictLowercasePaths: true,
      deviceOrientation: miniGameProjectConfig.orientation,
    });
  }
}

function createPackOptions(godotPackBinName, isStaticSingleWasm, isQuickGameRpk, isRemotePack = false) {
  const ignore = [
    { type: "file", value: "godottsx.package.json" },
    { type: "file", value: "godot/godottsx.web-export.json" },
    { type: "file", value: "mini-game-host/shared-sdk/package.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json" },
    { type: "file", value: "mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json" },
    { type: "folder", value: "godottsx_minigame_js_resources/godot-script-slots" },
    { type: "file", value: "godottsx_minigame_js_resources/godot-script-slots.json" },
    { type: "file", value: "godottsx_minigame_js_resources/godottsx.minigame-resources.json" },
    { type: "file", value: "godottsx_minigame_js_resources/package.json" },
    ...(!isRemotePack ? [{ type: "file", value: `godot/${godotPackBinName}` }] : []),
    ...(isQuickGameRpk
      ? [
          { type: "folder", value: "sign" },
          { type: "folder", value: "dist" },
          { type: "file", value: "godot/index.wasm.br" },
          ...(isStaticSingleWasm
            ? []
            : [
                { type: "file", value: "godot/index.side.wasm.br" },
                { type: "file", value: "godot/godottsx_runtime.wasm.br" },
              ]),
        ]
      : [
          { type: "file", value: "godot/index.wasm" },
          ...(isStaticSingleWasm
            ? []
            : [
                { type: "file", value: "godot/index.side.wasm" },
                { type: "file", value: "godot/godottsx_runtime.wasm" },
              ]),
        ]),
  ];
  const include = isQuickGameRpk
    ? [
        { type: "file", value: "godot/index.wasm" },
        ...(!isRemotePack ? [{ type: "file", value: "godot-pack/index.pck.deflate.bin.txt" }] : []),
        ...(isStaticSingleWasm
          ? []
          : [
              { type: "file", value: "godot/index.side.wasm" },
              { type: "file", value: "godot/godottsx_runtime.wasm" },
            ]),
      ]
    : [
        { type: "file", value: "godot/index.wasm.br" },
        ...(!isRemotePack ? [{ type: "file", value: "godot-pack/index.pck.deflate.bin.txt" }] : []),
        ...(isStaticSingleWasm
          ? []
          : [
              { type: "file", value: "godot/index.side.wasm.br" },
              { type: "file", value: "godot/godottsx_runtime.wasm.br" },
            ]),
      ];
  return { ignore, include };
}

function createPlatformGameJsSource({
  spec,
  miniGameProjectConfig,
  adapterTargetRel,
  subpackages,
  fileSizes,
  webExportMetadata,
  runtimeLogEndpoint,
  runtimeLogSession,
  isStaticSingleWasm,
  compressedAssetsInfo,
}) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n      ");
  const compressedWasmJson = JSON.stringify(compressedAssetsInfo.wasmMap || {}, null, 2);
  const compressedPackJson = JSON.stringify(compressedAssetsInfo.packMap || {}, null, 2);
  const remotePackJson = JSON.stringify(compressedAssetsInfo.remotePackMap || {}, null, 2);
  const subpackageNamesJson = JSON.stringify((subpackages || []).map(sp => sp.name));
  const specJson = JSON.stringify({
    id: spec.id,
    displayName: spec.displayName,
    family: spec.family,
    apiNamespace: spec.apiNamespace,
    fallbackNamespaces: spec.fallbackNamespaces,
    engineId: spec.engineId,
    wasmGlobals: spec.wasmGlobals,
    preferPathWasmInstantiate: spec.preferPathWasmInstantiate,
    objectStorageArgs: spec.objectStorageArgs,
  });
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

  return `(function bootGodotTSXDomesticMiniGame() {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : this;
  const platformGlobal =
    typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
      ? GameGlobal
      : typeof $global !== "undefined" && $global && typeof $global === "object"
        ? $global
        : null;
  const gameGlobal =
    platformGlobal ||
    (root.GameGlobal && typeof root.GameGlobal === "object" ? root.GameGlobal : {});
  const platformSpec = ${specJson};
  root.__godottsxActivePlatformId = platformSpec.id;
  root.__godottsxActivePlatformSpec = platformSpec;
  gameGlobal.__godottsxActivePlatformId = platformSpec.id;
  gameGlobal.__godottsxActivePlatformSpec = platformSpec;

  root.__godottsxRuntimeLogEndpoint = ${runtimeLogEndpointJson};
  root.__godottsxRuntimeLogSession = ${runtimeLogSessionJson};
  root.__godottsxDebugRuntimeLogs = root.__godottsxDebugRuntimeLogs === true;
  const runtimeLogs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs : [];
  root.__godottsxRuntimeLogs = runtimeLogs;
  root.__godottsxRecordRuntimeLog = recordRuntimeLog;
  root.__godottsxEmitRuntimeLog = recordRuntimeLog;
  root.GameGlobal = gameGlobal;
  exposeRuntimeDiagnostics(runtimeLogs);

  root.__godottsxMiniGameProfile = {
    name: ${profileName},
    platform: platformSpec.id,
    godotMainScene: ${mainScene},
    sourceCommit: ${sourceCommit},
    project: ${project},
    commercialProbe: ${commercialProbe}
  };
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
    recordRuntimeLog("info", platformSpec.id + "-godot-boot-started", {
      mainScene: root.__godottsxMiniGameProfile.godotMainScene
    });

    require("./adapter/godottsx-minigame-compat.js");
    recordRuntimeLog("info", "godottsx-minigame-compat-required", {});

    const sdk = require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", { platformId: sdk && sdk.platformId });

    root.__godottsxCompressedGodotWasmAssets = ${compressedWasmJson};
    root.__godottsxCompressedGodotPackAssets = ${compressedPackJson};
    root.__godottsxRemoteGodotPackAssets = ${remotePackJson};
    if (gameGlobal && typeof gameGlobal === "object") {
      gameGlobal.__godottsxCompressedGodotWasmAssets = root.__godottsxCompressedGodotWasmAssets;
      gameGlobal.__godottsxCompressedGodotPackAssets = root.__godottsxCompressedGodotPackAssets;
      gameGlobal.__godottsxRemoteGodotPackAssets = root.__godottsxRemoteGodotPackAssets;
    }

    require("./${adapterTargetRel}");
    exposeRuntimeDiagnostics(runtimeLogs);
    recordRuntimeLog("info", "adapter-required", root.__godottsxAdapterSnapshot || {});

    const canvasFactory =
      typeof root.__godottsxCreateCanvas === "function"
        ? root.__godottsxCreateCanvas
        : gameGlobal && typeof gameGlobal.__godottsxCreateCanvas === "function"
          ? gameGlobal.__godottsxCreateCanvas
          : null;
    const canvas = canvasFactory ? canvasFactory("godot-canvas") : null;
    root.__godottsxGodotCanvas = canvas;
    if (gameGlobal && typeof gameGlobal === "object") {
      gameGlobal.__godottsxGodotCanvas = canvas;
    }

    const bootSplashMod = require("./adapter/minigame-boot-splash.js");
    const resolvedHostApi =
      root[platformSpec.apiNamespace] ||
      (gameGlobal && gameGlobal[platformSpec.apiNamespace]) ||
      (Array.isArray(platformSpec.fallbackNamespaces)
        ? platformSpec.fallbackNamespaces.reduce(function (acc, ns) {
            return acc || root[ns] || (gameGlobal && gameGlobal[ns]) || null;
          }, null)
        : null);
    const bootSplash =
      bootSplashMod && typeof bootSplashMod.createMiniGameBootSplash === "function"
        ? bootSplashMod.createMiniGameBootSplash({
            root: root,
            hostApi: resolvedHostApi,
            canvas: canvas
          })
        : null;
    if (bootSplash) {
      root.__godottsxBootSplash = bootSplash;
      if (gameGlobal && typeof gameGlobal === "object") {
        gameGlobal.__godottsxBootSplash = bootSplash;
      }
      bootSplash.updatePhase("boot", 1, { platform: platformSpec.id });
    }

    function loadPlatformSubpackagesIfNeeded() {
      const subpackageNames = ${subpackageNamesJson};
      if (!sdk || !sdk.subpackages || typeof sdk.subpackages.load !== "function" || subpackageNames.length === 0) {
        if (bootSplash) bootSplash.updatePhase("subpackages", 1, { skipped: true });
        return Promise.resolve();
      }
      if (bootSplash) bootSplash.updatePhase("subpackages", 0, { total: subpackageNames.length });
      recordRuntimeLog("info", "godot-subpackage-load-started", { names: subpackageNames });
      let loadedCount = 0;
      return Promise.all(
        subpackageNames.map(function (name) {
          return sdk.subpackages.load(name).then(function (res) {
            loadedCount += 1;
            if (bootSplash) {
              bootSplash.updatePhase("subpackages", loadedCount / subpackageNames.length, { name: name });
            }
            recordRuntimeLog("info", "godot-subpackage-load-passed", { name: name, skipped: Boolean(res && res.value && res.value.skipped) });
          });
        })
      );
    }

    let startupDiagnosticsRecorded = false;
    function recordStartupDiagnosticsOnce(reason) {
      if (startupDiagnosticsRecorded) return;
      startupDiagnosticsRecorded = true;
      recordRuntimeLog("info", "godot-started", { reason: reason || "engine-start" });
      recordRuntimeLog("info", "godottsx-startup-summary", {
        event: "godottsx-startup-summary",
        schemaVersion: 1,
        status: "ok",
        platform: { id: platformSpec.id, kind: platformSpec.family || "minigame" },
        runtimeBackend: {
          id: platformSpec.id + "-minigame",
          kind: "minigame-host",
          engine: platformSpec.engineId
        },
        godot: {
          project: ${JSON.stringify(miniGameProjectConfig.projectName)},
          mainScene: (root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.godotMainScene) || ""
        },
        typescript: { scriptSlots: true, businessOwner: "typescript" },
        render: { strategy: "godot-webgl-direct", canvas: describeCanvas(canvas) }
      });
    }

    root.__godottsxGodotStartPromise = loadPlatformSubpackagesIfNeeded().then(function bootGodotAfterSubpackages() {
      require("./godot/index.js");
      const Engine = root.Engine;
      if (typeof Engine !== "function") {
        throw new Error("godot/index.js 未暴露 Godot Engine 构造函数。");
      }

      const engine = new Engine({
        canvas,
        executable: "godot/index",
        mainPack: "godot/index.pck",
        staticSingleWasm: ${JSON.stringify(isStaticSingleWasm)},
        hasSideWasm: ${JSON.stringify(!isStaticSingleWasm)},
        dynamicLibraries: ${isStaticSingleWasm ? "[]" : '["godot/index.side.wasm", "godot/godottsx_runtime.wasm"]'},
        gdextensionLibs: ${isStaticSingleWasm ? "[]" : '["godot/godottsx_runtime.wasm"]'},
        args: [],
        canvasResizePolicy: 2,
        focusCanvas: true,
        serviceWorker: "",
        persistentPaths: [],
        fileSizes: ${fileSizesJson},
        onPrint: function onPrint(message) {
          recordRuntimeLog("info", "godot-print", { message: String(message || "") });
        },
        onPrintError: function onPrintError(message) {
          recordRuntimeLog("error", "godot-print-error", { message: String(message || "") });
          console.error("[Godot 日志]", message);
        }
      });

      root.__godottsxGodotEngine = engine;
      recordRuntimeLog("info", "engine-created", { hasCanvas: Boolean(canvas) });
      return engine.startGame().then(function onStarted() {
        recordStartupDiagnosticsOnce("engine-start-promise");
        recordRuntimeLog("info", "typed-abi-v2-contract-started", { reason: "engine-start-promise" });
        root.__godottsxGodotTypedAbiV2ContractPromise = validateTypedAbiV2Contract().then(function onContractPassed(contract) {
          if (root.__godottsxBootSplash && typeof root.__godottsxBootSplash.complete === "function") {
            root.__godottsxBootSplash.complete({ runtimeId: contract && contract.runtimeId });
          }
          return contract;
        });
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
      } catch (_err) {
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
    if (root.window && root.window !== root) {
      root.window.__godottsxReceiveGodotEvent = receiveGodotEvent;
      root.window.__godottsxReceiveGodotEventUtf8 = receiveGodotEventUtf8;
    }
    if (gameGlobal && gameGlobal !== root) {
      gameGlobal.__godottsxReceiveGodotEvent = receiveGodotEvent;
      gameGlobal.__godottsxReceiveGodotEventUtf8 = receiveGodotEventUtf8;
    }
  }

  function validateTypedAbiV2Contract() {
    const validationStartedAt = Date.now();
    root.__godottsxTypedAbiV2Contract = {
      status: "running",
      profile: String((root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name) || "default"),
      startedAt: validationStartedAt
    };
    return waitForGodotTypedAbiDispatcher().then(function verifyTypedAbiV2Contract() {
      const bridge = resolveGodotTypedAbiBridge();
      if (!bridge || bridge.abiVersion !== 2 || !Number.isFinite(Number(bridge.capabilities)) || Number(bridge.runtimeId) <= 0) {
        throw new Error("JSB_TYPED_ABI_CAPABILITY_MISSING：typed ABI v2 运行时契约无效。");
      }
      root.__godottsxTypedAbiV2Contract = {
        status: "passed",
        profile: String((root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name) || "default"),
        startedAt: validationStartedAt,
        completedAt: Date.now(),
        dispatcherBackend: "web-wasm-typed-abi",
        abiVersion: bridge.abiVersion,
        capabilities: bridge.capabilities,
        runtimeId: bridge.runtimeId
      };
      recordRuntimeLog("info", "typed-abi-v2-contract-passed", root.__godottsxTypedAbiV2Contract);
      return root.__godottsxTypedAbiV2Contract;
    });
  }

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
          reject(new Error("等待 Godot typed ABI 调度器超时。"));
          return;
        }
        setTimeout(pollDispatcher, 50);
      }
      pollDispatcher();
    });
  }

  function resolveGodotTypedAbiBridge() {
    const mainModule = gameGlobal.__godottsxGodotModule;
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
    const mod = Object.assign(Object.create(null), sideExports);
    mod.runtimeId = runtimeId;
    mod.mainModule = mainModule;
    mod.wasmMemory = mainModule.wasmMemory || (mainModule.HEAPU8 && mainModule.HEAPU8.buffer);
    mod.HEAPU8 = mainModule.HEAPU8;
    mod._malloc = sideExports.godottsx_typed_abi_alloc;
    mod._free = sideExports.godottsx_typed_abi_free;
    root.__godottsxGodotWasmModule = mod;
    root.__godottsxGodotTypedDispatcher = mod;
    const abiSdk = require("./mini-game-host/shared-sdk/godot-typed-abi.js");
    root.__godottsxTypedAbiV2Bridge = abiSdk.createTypedAbiBridge({ module: mod });
    return root.__godottsxTypedAbiV2Bridge;
  }

  function recordRuntimeLog(level, source, detail) {
    const entry = {
      level: String(level || "info"),
      source: String(source || "unknown"),
      detail: normalizeLogDetail(detail),
      session: String(root.__godottsxRuntimeLogSession || ""),
      timestamp: Date.now()
    };
    runtimeLogs.push(entry);
    if (runtimeLogs.length > 200) runtimeLogs.shift();
    return entry;
  }

  function exposeRuntimeDiagnostics(logs) {
    root.__godottsxRuntimeLogs = logs;
    root.__godottsxGetRuntimeLogs = function (source) {
      return !source ? logs.slice() : logs.filter(function (e) { return e && e.source === String(source); });
    };
  }

  function describeCanvas(canvas) {
    if (!canvas) return { present: false };
    return {
      present: true,
      id: String(canvas.id || ""),
      width: Number(canvas.width || 0),
      height: Number(canvas.height || 0)
    };
  }

  function normalizeLogDetail(detail) {
    if (!detail) return {};
    if (detail instanceof Error) {
      return { name: detail.name || "", message: detail.message || "" };
    }
    if (typeof detail === "object") {
      try { return JSON.parse(JSON.stringify(detail)); } catch (_e) { return { value: String(detail) }; }
    }
    return { value: String(detail) };
  }
})();\n`;
}

function createPackageManifest({
  spec,
  miniGameProjectConfig,
  outputDir,
  godotPackBinName,
  isRemotePack,
  rawPckSha256,
  rawPckBytesLength,
  compressedAssetsInfo,
  minigameResources,
  scriptSlotResources,
  webExportMetadata,
  packageFiles,
  runtimeLogEndpoint,
  runtimeLogSession,
  isStaticSingleWasm,
  rpkSummary,
}) {
  const assets = createAssetManifest(outputDir, packageFiles);
  const scriptBusinessOwner = resolveScriptBusinessOwner(scriptSlotResources.manifest.packageResources);
  const profile = {
    name: webExportMetadata.profile,
    projectId: miniGameProjectConfig.projectId,
    projectConfigSha256: miniGameProjectConfig.projectConfigSha256,
    projectName: miniGameProjectConfig.projectName,
    godotMainScene: webExportMetadata.mainScene,
    resourceSourceDir: miniGameProjectConfig.resourceSourceLabel,
    resourceMode: minigameResources.mode,
    resources: minigameResources.resources.slice().sort(),
    scriptBusinessOwner,
    scriptSlotResources: {
      embeddedJsEngineIncluded: scriptSlotResources.manifest.embeddedJsEngineIncluded,
      scripts: scriptSlotResources.manifest.scripts,
      resources: scriptSlotResources.resources,
      packageResources: scriptSlotResources.manifest.packageResources,
    },
  };
  const runtimeBackend = createMiniGameRuntimeBackendManifest({
    platform: spec.id,
    bundleName: profile.resourceSourceDir || miniGameProjectConfig.projectName,
  });
  const tsBundle = createTsBundleDescriptor({
    packageRoot: outputDir,
    source: miniGameProjectConfig.resourceSourceLabel,
    manifest: "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
  });
  const dispatcherTarget = isStaticSingleWasm ? "godot/index.wasm" : "godot/godottsx_runtime.wasm";
  const dispatcherAsset = assets.find(item => item.target === dispatcherTarget);
  const compressedDispatcherAsset = assets.find(item => item.target === `${dispatcherTarget}.br`);
  if (!dispatcherAsset) {
    throw new Error(`${spec.displayName} 缺少 Godot Wasm 调度器产物：${dispatcherTarget}。`);
  }
  const dispatcherArtifact = {
    target: dispatcherAsset.target,
    sha256: dispatcherAsset.sha256,
    size: dispatcherAsset.size,
    compressedTarget: compressedDispatcherAsset ? compressedDispatcherAsset.target : null,
    compressedSha256: compressedDispatcherAsset ? compressedDispatcherAsset.sha256 : null,
    compressedSize: compressedDispatcherAsset ? compressedDispatcherAsset.size : null,
  };
  const mainPackTarget = isRemotePack ? "godot/index.pck" : `godot/${godotPackBinName}`;
  const mainPackAsset = isRemotePack ? null : assets.find(item => item.target === mainPackTarget);
  const webMetaAsset = assets.find(item => item.target === "godot/godottsx.web-export.json");
  const dispatcherSourceAudit = {
    schemaVersion: 1,
    generatedBy: `tools/package-${spec.id}-minigame/package-${spec.id}-minigame.cjs`,
    sourceCommit: resolveCurrentGitCommit(),
    artifactTarget: dispatcherArtifact.target,
    artifactSha256: dispatcherArtifact.sha256,
    artifactBytes: dispatcherArtifact.size,
    webExportMetadataSource: `${miniGameProjectConfig.webBuildLabel}/godottsx.web-export.json`,
    webExportMetadataTarget: "godot/godottsx.web-export.json",
    webExportMetadataSha256: webMetaAsset ? webMetaAsset.sha256 : "",
    mainPackTarget,
    mainPackSha256: isRemotePack ? rawPckSha256 : mainPackAsset ? mainPackAsset.sha256 : "",
    mainPackBytes: isRemotePack ? rawPckBytesLength : mainPackAsset ? mainPackAsset.size : 0,
    mainPackPackaging: isRemotePack ? "remote" : "local",
    tsBundleDigest: tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "godottsx-typed-abi-v2",
  };
  const remotePackInfo =
    isRemotePack && compressedAssetsInfo && compressedAssetsInfo.remotePackMap
      ? compressedAssetsInfo.remotePackMap["godot/index.pck"] || null
      : null;
  const godot = {
    executable: "godot/index",
    mainPack: "godot/index.pck",
    packagedMainPack: isRemotePack ? (remotePackInfo ? remotePackInfo.url : "godot/index.pck") : mainPackTarget,
    mainPackPackaging: isRemotePack ? "remote" : "local",
    ...(remotePackInfo ? { remoteMainPack: remotePackInfo } : {}),
    mainScene: webExportMetadata.mainScene,
    wasmPackagingMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
    renderStrategy: { mode: "godot-webgl-direct" },
    dispatcher: {
      backend: "web-wasm-typed-abi",
      contract: "godottsx-typed-abi-v2",
      owner: "godot-web-wasm",
      artifact: dispatcherArtifact,
      sourceAudit: dispatcherSourceAudit,
    },
  };
  const commercialManifest = createCommercialManifest({
    platform: spec.id,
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
    scriptSlotsIncluded: Boolean(
      profile.scriptSlotResources &&
        Array.isArray(profile.scriptSlotResources.scripts) &&
        profile.scriptSlotResources.scripts.length > 0,
    ),
    tsBundle,
    godot,
    renderStrategy: godot.renderStrategy,
  });
  validateCommercialManifest(commercialManifest);

  return {
    platform: spec.id,
    family: spec.family,
    platformTargetId: spec.platformTargetId,
    wasmPackagingMode: godot.wasmPackagingMode,
    project: commercialManifest.project,
    commercialProbe: commercialManifest.commercialProbe,
    webExportMetadataSha256: commercialManifest.webExportMetadataSha256,
    tsBundleSha256: commercialManifest.tsBundleSha256,
    generatedAt: new Date().toISOString(),
    entry: spec.family === "quickgame-rpk" ? "main.js" : "game.js",
    runtimeBackend,
    runtimeEvidence: {
      channel: RUNTIME_EVIDENCE_CHANNEL,
      schemaVersion: RUNTIME_EVIDENCE_SCHEMA_VERSION,
      session: runtimeLogSession || null,
      endpointConfigured: Boolean(runtimeLogEndpoint),
    },
    scriptBusinessOwner: profile.scriptBusinessOwner,
    profile,
    godot,
    tsBundle,
    commercialManifest,
    [spec.id]: {
      apiNamespace: spec.apiNamespace,
      projectConfigFile: spec.projectConfigFile,
      ...(rpkSummary ? { rpk: rpkSummary } : {}),
    },
    assetSummary: {
      total: assets.length,
      webWasmTypedAbiDispatcherIncluded: true,
    },
    assets,
  };
}

function createAssetManifest(outputDir, packageFiles) {
  const audited = packageFiles.filter(
    rel =>
      /^godot\/.+\.(?:wasm|wasm\.br|bin|json)$/i.test(rel) ||
      /^godot-pack\/.+\.txt$/i.test(rel) ||
      /^dist\/.+\.rpk$/i.test(rel),
  );
  return audited.map(rel => {
    const abs = path.join(outputDir, rel);
    return {
      target: rel,
      sha256: sha256File(abs),
      size: fs.statSync(abs).size,
      packaging: "local",
    };
  });
}

function resolveScriptBusinessOwner(packageResources) {
  if (Array.isArray(packageResources) && packageResources.length > 0) {
    return "typescript";
  }
  return "none";
}

function assertWebExportMatchesProject(webExportMetadata, miniGameProjectConfig, displayName) {
  if (!webExportMetadata || typeof webExportMetadata !== "object") {
    throw new Error(`${displayName} Web 导出元数据格式无效。`);
  }
  if (webExportMetadata.projectId !== miniGameProjectConfig.projectId) {
    throw new Error(
      `${displayName} Web 导出项目 ID 不匹配：期望 ${miniGameProjectConfig.projectId}，实际 ${webExportMetadata.projectId || "缺失"}。`,
    );
  }
  if (webExportMetadata.projectConfigSha256 !== miniGameProjectConfig.projectConfigSha256) {
    throw new Error(
      `${displayName} 项目配置 SHA-256 不匹配：Web 导出基于旧配置生成，请重新导出 Web 构建。`,
    );
  }
  if (!miniGameProjectConfig.profileName || miniGameProjectConfig.profileName === "default") {
    throw new Error(`${displayName} 小游戏 profile 不匹配：商业打包禁止使用 default profile。`);
  }
  if (webExportMetadata.profile !== miniGameProjectConfig.profileName) {
    throw new Error(
      `${displayName} Web 导出 profile 不匹配：期望 ${miniGameProjectConfig.profileName}，实际 ${webExportMetadata.profile || "缺失"}。`,
    );
  }
  if (webExportMetadata.mainScene !== miniGameProjectConfig.mainScene) {
    throw new Error(
      `${displayName} Web 导出主场景不匹配：期望 ${miniGameProjectConfig.mainScene}，实际 ${webExportMetadata.mainScene || "缺失"}。`,
    );
  }
}

function detectStaticSingleWasmMode(webExportMetadata, webBuildDir, exportedWebRuntimePath) {
  if (webExportMetadata && webExportMetadata.wasmMode === "static-single-wasm") {
    return true;
  }
  return !fs.existsSync(path.join(webBuildDir, "index.side.wasm")) && !fs.existsSync(exportedWebRuntimePath);
}

function assertStaticWasmTypedAbiExports(wasmPath) {
  const wasmModule = new WebAssembly.Module(fs.readFileSync(wasmPath));
  const exportMap = new Map(WebAssembly.Module.exports(wasmModule).map(entry => [entry.name, entry.kind]));
  const missing = REQUIRED_STATIC_TYPED_ABI_EXPORTS.filter(name => exportMap.get(name) !== "function");
  if (missing.length > 0) {
    throw new Error(`静态单 .wasm 主模块缺少 Typed ABI v2 导出：${missing.join(", ")}`);
  }
}

function compressWasmAssets(packageDir, isStaticSingleWasm) {
  const wasmMap = {};
  const wasmFiles = isStaticSingleWasm
    ? ["godot/index.wasm"]
    : ["godot/index.wasm", "godot/index.side.wasm", "godot/godottsx_runtime.wasm"];
  for (const rel of wasmFiles) {
    const absPath = path.join(packageDir, rel);
    if (!fs.existsSync(absPath)) continue;
    const rawWasm = fs.readFileSync(absPath);
    const brBytes = compressWasmBrotliCached(rawWasm);
    fs.writeFileSync(`${absPath}.br`, brBytes);
    wasmMap[rel] = `${rel}.br`;
  }
  return wasmMap;
}

function compressGodotAssets(packageDir, rawPckBytes, isStaticSingleWasm, displayName) {
  const packOutRel = "godot-pack/index.pck.deflate.bin.txt";
  const packOutPath = path.join(packageDir, packOutRel);
  fs.mkdirSync(path.dirname(packOutPath), { recursive: true });
  const deflatedPack = compressDeflateRawCached(rawPckBytes, displayName);
  fs.writeFileSync(packOutPath, deflatedPack);

  const wasmMap = compressWasmAssets(packageDir, isStaticSingleWasm);

  return {
    wasmMap,
    packMap: {
      "godot/index.pck": {
        target: packOutRel,
        encoding: "deflate-raw",
        rawSize: rawPckBytes.length,
      },
    },
  };
}

function prepareRemotePckAndCompressWasm({
  outputDir,
  rawPckBytes,
  rawPckSha256,
  isStaticSingleWasm,
  displayName,
  platformId,
  projectId,
  remoteAssetBaseUrl,
}) {
  const remoteCdnDir = `${outputDir}-remote-cdn`;
  resetOutputDirSafe(remoteCdnDir, `${displayName} 远程 CDN 资源`);
  const deflatedPack = compressDeflateRawCached(rawPckBytes, displayName);
  const compressedSha256 = sha256Buffer(deflatedPack);
  const remoteFileName = `index.pck.${compressedSha256.slice(0, 12)}.deflate.bin`;
  fs.writeFileSync(path.join(remoteCdnDir, remoteFileName), deflatedPack);

  const cleanBaseUrl = String(remoteAssetBaseUrl || "").replace(/\/+$/, "");
  const remoteDescriptor = {
    url: `${cleanBaseUrl}/${remoteFileName}`,
    fileName: remoteFileName,
    sha256: rawPckSha256,
    compressedSha256,
    rawSize: rawPckBytes.length,
    compressedSize: deflatedPack.length,
    encoding: "deflate-raw",
  };
  writeJson(path.join(remoteCdnDir, "remote-assets.manifest.json"), {
    schemaVersion: 1,
    platform: platformId,
    projectId,
    remoteAssetBaseUrl: cleanBaseUrl,
    generatedAt: new Date().toISOString(),
    assets: {
      "godot/index.pck": remoteDescriptor,
    },
  });

  const wasmMap = compressWasmAssets(outputDir, isStaticSingleWasm);
  return {
    wasmMap,
    packMap: {},
    remotePackMap: {
      "godot/index.pck": remoteDescriptor,
    },
    remoteCdnDir,
  };
}

function compressDeflateRawCached(rawPckBytes, displayName) {
  const rawSha256 = sha256Buffer(rawPckBytes);
  const cacheDir = path.join(os.tmpdir(), "godottsx-pck-deflate-q9-cache");
  const cacheFile = path.join(cacheDir, `${rawSha256}.deflate`);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = fs.readFileSync(cacheFile);
      const inflated = zlib.inflateRawSync(cached);
      if (inflated.length === rawPckBytes.length && Buffer.compare(inflated, rawPckBytes) === 0) {
        return cached;
      }
    } catch (_err) {
      // 缓存损坏时重新压缩
    }
  }
  const deflated = zlib.deflateRawSync(rawPckBytes, { level: 9 });
  const verified = zlib.inflateRawSync(deflated);
  if (verified.length !== rawPckBytes.length || Buffer.compare(verified, rawPckBytes) !== 0) {
    throw new Error(`${displayName} Godot PCK deflate 压缩产物往返校验失败。`);
  }
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmp = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, deflated);
    fs.renameSync(tmp, cacheFile);
  } catch (_e) {
    // 忽略临时缓存竞争
  }
  return deflated;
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
    } catch (_err) {
      // 缓存损坏时重新压缩
    }
  }
  const compressed = zlib.brotliCompressSync(rawWasmBytes);
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmpFile = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, compressed);
    fs.renameSync(tmpFile, cacheFile);
  } catch (_err) {
    // 忽略临时缓存竞争
  }
  return compressed;
}

function collectGodotFileSizes(webBuildDir, isStaticSingleWasm) {
  const sizes = {
    "godot/index.wasm": fs.statSync(path.join(webBuildDir, "index.wasm")).size,
    "godot/index.pck": fs.statSync(path.join(webBuildDir, "index.pck")).size,
  };
  if (!isStaticSingleWasm && fs.existsSync(path.join(webBuildDir, "index.side.wasm"))) {
    sizes["godot/index.side.wasm"] = fs.statSync(path.join(webBuildDir, "index.side.wasm")).size;
  }
  return sizes;
}

function isIgnoredByPackOptions(relativePath, ignoreRules) {
  const normalized = relativePath.replace(/\\/g, "/");
  for (const rule of ignoreRules || []) {
    if (!rule || !rule.value) continue;
    const target = String(rule.value).replace(/\\/g, "/").replace(/\/+$/, "");
    if (rule.type === "folder") {
      if (normalized === target || normalized.startsWith(`${target}/`)) return true;
    } else if (normalized === target) {
      return true;
    }
  }
  return false;
}

function summarizeUploadSizes(packageDir, ignoreRules, subpackages) {
  const files = collectRelativeFiles(packageDir).filter(rel => !isIgnoredByPackOptions(rel, ignoreRules));
  let mainPackageBytes = 0;
  const subBytes = {};
  for (const sp of subpackages) {
    subBytes[sp.name] = 0;
  }
  for (const rel of files) {
    const size = fs.statSync(path.join(packageDir, rel)).size;
    const matchedSub = subpackages.find(sp => rel.startsWith(sp.root));
    if (matchedSub) {
      subBytes[matchedSub.name] += size;
    } else {
      mainPackageBytes += size;
    }
  }
  const totalUploadBytes = mainPackageBytes + Object.values(subBytes).reduce((a, b) => a + b, 0);
  return { mainPackageBytes, subpackages: subBytes, totalUploadBytes };
}

function ensureGodotIgnoresGeneratedBuilds(buildRoot) {
  fs.mkdirSync(buildRoot, { recursive: true });
  fs.writeFileSync(path.join(buildRoot, ".gdignore"), "\n", "utf8");
}

function resetOutputDirSafe(outputDir, displayName) {
  try {
    fs.rmSync(outputDir, { recursive: true, force: true });
  } catch (error) {
    if (!error || !["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code)) {
      throw error;
    }
    console.warn(`${displayName}包目录被占用，将在原目录内覆盖更新：${outputDir}`);
  }
  fs.mkdirSync(outputDir, { recursive: true });
}

function copyDir(src, dst, filterFn = null) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (filterFn && !filterFn(srcPath)) {
      continue;
    }
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath, filterFn);
    } else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(dstPath), { recursive: true });
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function collectRelativeFiles(baseDir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectRelativeFiles(abs, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out.sort();
}

function resolveCurrentGitCommit() {
  return execFileSync("git", ["--no-optional-locks", "rev-parse", "HEAD"], {
    cwd: path.resolve(__dirname, "..", ".."),
    encoding: "utf8",
  }).trim();
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`无法解析 JSON 文件 ${filePath}：${error.message}`);
  }
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, "utf8");
}

function assertFile(filePath, message) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(message || `缺少必需文件：${filePath}。`);
  }
}

function assertDirectory(dirPath, message) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(message || `缺少必需目录：${dirPath}。`);
  }
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

module.exports = {
  packageDomesticMiniGame,
};
