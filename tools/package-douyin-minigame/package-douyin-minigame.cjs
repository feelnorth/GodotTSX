#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");
const {
  assertCompiledBundleResourcesComplete,
  buildMiniGameJsResources,
} = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
const { parseGodotTSXScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");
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
const {
  installJsonModuleWrappers,
} = require("../package-wechat-minigame/wechat-json-module-wrappers.cjs");

const root = path.resolve(__dirname, "..", "..");
const miniGameProjectConfig = loadMiniGameProjectConfig({ frameworkRoot: root, platform: "douyin" });
const godotProjectRoot = miniGameProjectConfig.projectRoot;
const buildRoot = path.join(godotProjectRoot, "build");
const webBuildDir = miniGameProjectConfig.webBuildDir;
const webExportMetadataPath = path.join(webBuildDir, "godottsx.web-export.json");
const webBuildLabel = miniGameProjectConfig.webBuildLabel;
const outputDir = miniGameProjectConfig.outputDir;
const douyinHostDir = path.join(root, "douyin-host");
const douyinSdkDir = path.join(douyinHostDir, "godot-sdk");
const minigameCompatSource = path.join(root, "wechat-host", "godottsx-minigame-compat.js");
const sharedSdkDir = path.join(root, "mini-game-host", "shared-sdk");
const resourceSourceDir = miniGameProjectConfig.resourceSourceDir;
const douyinAppId = miniGameProjectConfig.appId;
const douyinGodotPackFileName = "index.bin";
const sourceWebRuntimePath = path.join(godotProjectRoot, "addons", "godottsx_runtime", "bin", "web", "release", "godottsx_runtime.wasm");
const exportedWebRuntimePath = path.join(webBuildDir, "godottsx_runtime.wasm");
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

main();

function detectStaticSingleWasmMode(webExportMetadata) {
  if (webExportMetadata && webExportMetadata.wasmMode === "static-single-wasm") {
    return true;
  }
  return (
    !fs.existsSync(path.join(webBuildDir, "index.side.wasm")) &&
    !fs.existsSync(exportedWebRuntimePath)
  );
}

function assertStaticWasmTypedAbiExports(wasmPath) {
  const wasmModule = new WebAssembly.Module(fs.readFileSync(wasmPath));
  const exportMap = new Map(
    WebAssembly.Module.exports(wasmModule).map(entry => [entry.name, entry.kind]),
  );
  const missing = REQUIRED_STATIC_TYPED_ABI_EXPORTS.filter(
    name => exportMap.get(name) !== "function",
  );
  if (missing.length > 0) {
    throw new Error(`静态单 .wasm 主模块缺少 Typed ABI v2 导出：${missing.join(", ")}`);
  }
}

function main() {
  const webExportMetadata = readWebExportMetadata();
  const isStaticSingleWasm = detectStaticSingleWasmMode(webExportMetadata);
  const runtimeLogEndpoint = resolveRuntimeLogEndpoint();
  const runtimeLogSession = resolveRuntimeLogSession();
  if (Boolean(runtimeLogEndpoint) !== Boolean(runtimeLogSession)) {
    throw new Error("抖音 JSVM runtime evidence endpoint 与 session 必须同时配置或同时为空。");
  }
  if (isStaticSingleWasm) {
    assertFile(path.join(webBuildDir, "index.wasm"));
    assertStaticWasmTypedAbiExports(path.join(webBuildDir, "index.wasm"));
  } else {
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
  }
  assertFile(path.join(webBuildDir, "index.js"));
  assertFile(path.join(webBuildDir, "index.wasm"));
  assertFile(path.join(webBuildDir, "index.pck"));
  assertDirectory(douyinSdkDir);
  assertDirectory(sharedSdkDir);
  assertFile(path.join(douyinHostDir, "douyin-godot-adapter.js"));
  assertFile(minigameCompatSource);
  assertCompiledBundleResourcesComplete(resourceSourceDir, { root });

  ensureGodotIgnoresGeneratedBuilds();
  try {
    fs.rmSync(outputDir, { recursive: true, force: true });
  } catch (error) {
    if (!error || !["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code)) {
      throw error;
    }
    console.warn(`抖音包目录被占用，将在原目录内覆盖更新：${outputDir}`);
    for (const rel of ["game.js", "game.json", "project.config.json", "godottsx.package.json", "godot/index.bin"]) {
      fs.rmSync(path.join(outputDir, rel), { force: true });
    }
  }
  copyDir(douyinSdkDir, path.join(outputDir, "godot-sdk"));
  copyDir(sharedSdkDir, path.join(outputDir, "mini-game-host", "shared-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  fs.copyFileSync(
    path.join(douyinHostDir, "douyin-godot-adapter.js"),
    path.join(outputDir, "adapter", "douyin-godot-adapter.js"),
  );
  fs.copyFileSync(minigameCompatSource, path.join(outputDir, "adapter", "godottsx-minigame-compat.js"));
  for (const extraAdapterFile of ["minigame-pck-disk-cache.js", "minigame-bundle-disk-bridge.js"]) {
    const extraSrc = path.join(root, "mini-game-host", "platforms", extraAdapterFile);
    if (fs.existsSync(extraSrc)) {
      fs.copyFileSync(extraSrc, path.join(outputDir, "adapter", extraAdapterFile));
    }
  }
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
  fs.renameSync(rawPckSourcePath, path.join(outputDir, "godot", douyinGodotPackFileName));
  const compressedAssetsInfo = compressDouyinGodotAssets(outputDir, rawPckBytes, isStaticSingleWasm);
  writeText(path.join(outputDir, "godot", "game.js"), '"use strict";\nmodule.exports = { name: "godot" };\n');
  writeText(path.join(outputDir, "godot-pack", "game.js"), '"use strict";\nmodule.exports = { name: "godot-pack" };\n');
  patchGeneratedGodotRuntime();
  const godottsxResourceDir = path.join(outputDir, "godottsx_minigame_js_resources");
  const minigameResources = buildMiniGameJsResources({
    root,
    projectDir: godotProjectRoot,
    sourceDir: resourceSourceDir,
    outputDir: godottsxResourceDir,
    bindingProfile: process.env.GODOTTSX_BINDING_PROFILE || undefined,
    commercial: true,
    slimMiniGameGeneratedSdk: true,
  });
  writeText(path.join(godottsxResourceDir, "game.js"), '"use strict";\nmodule.exports = { name: "godottsx-resources" };\n');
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
    resourceSourceDir,
    godottsxResourceDir,
    rawScriptSlotResources,
    miniGameProjectConfig.commercialRequiredScripts,
  );
  const subpackages = [
    { name: "godot", root: "godot/" },
    { name: "godot-pack", root: "godot-pack/" },
    { name: "godottsx-resources", root: "godottsx_minigame_js_resources/" },
  ];
  writeJson(path.join(outputDir, "game.json"), {
    deviceOrientation: miniGameProjectConfig.orientation,
    subpackages,
  });
  // 抖音开发者工具开启 es6:true 时会由 byted-tma-pack 调用旧版 Babylon 6（Babel 6）全量解析所有 JS，
  // 遇到 ES2019 catch{} / ES2020 ?. ?? BigInt（含 Emscripten 4.x 生成的 godot/index.js）会直接报编译语法错误；
  // 现代抖音小游戏运行环境（Helium/Krypton/V8/JSC）已原生支持 ES2020，故对齐商业引擎默认关闭 IDE 二次转译与压缩。
  const projectConfig = {
    appid: douyinAppId,
    projectname: miniGameProjectConfig.projectName,
    setting: runtimeLogEndpoint
      ? { es6: false, minified: false, postcss: false, urlCheck: false }
      : { es6: false, minified: false, postcss: false },
    packOptions: createDouyinPackOptions(isStaticSingleWasm),
  };
  writeJson(path.join(outputDir, "project.config.json"), projectConfig);
  writeText(
    path.join(outputDir, "game.js"),
    createDouyinGameJsSource(
      collectGodotFileSizes(isStaticSingleWasm),
      webExportMetadata,
      runtimeLogEndpoint,
      runtimeLogSession,
      isStaticSingleWasm,
      compressedAssetsInfo,
    ),
  );
  const packageFiles = collectRelativeFiles(outputDir);
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(
    path.join(outputDir, "godottsx.package.json"),
    createManifest(
      minigameResources,
      scriptSlotResources,
      webExportMetadata,
      packageFiles,
      runtimeLogEndpoint,
      runtimeLogSession,
      isStaticSingleWasm,
    ),
  );
  const sizeReport = summarizeDouyinUploadSizes(outputDir, projectConfig.packOptions.ignore, subpackages);
  console.log(`抖音小游戏包已生成：${outputDir}（上传主包 ${(sizeReport.mainPackageBytes / 1024).toFixed(1)} KB，godot 分包 ${(sizeReport.subpackages.godot / 1024 / 1024).toFixed(2)} MB，godot-pack 分包 ${(sizeReport.subpackages["godot-pack"] / 1024 / 1024).toFixed(2)} MB，合计上传 ${(sizeReport.totalUploadBytes / 1024 / 1024).toFixed(2)} MB）`);
}

function compressDouyinGodotAssets(packageDir, rawPckBytes, isStaticSingleWasm) {
  const packOutRel = "godot-pack/index.pck.deflate.bin.txt";
  const packOutPath = path.join(packageDir, packOutRel);
  fs.mkdirSync(path.dirname(packOutPath), { recursive: true });
  const deflatedPack = zlib.deflateRawSync(rawPckBytes, { level: 9 });
  const verifiedPack = zlib.inflateRawSync(deflatedPack);
  if (verifiedPack.length !== rawPckBytes.length || Buffer.compare(verifiedPack, rawPckBytes) !== 0) {
    throw new Error("抖音 Godot PCK deflate 压缩产物往返校验失败。");
  }
  fs.writeFileSync(packOutPath, deflatedPack);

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

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function createDouyinPackOptions(isStaticSingleWasm) {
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
    { type: "file", value: `godot/${douyinGodotPackFileName}` },
    { type: "file", value: "godot/index.wasm" },
  ];
  const include = [
    { type: "file", value: "godot/index.wasm.br" },
    { type: "file", value: "godot-pack/index.pck.deflate.bin.txt" },
  ];
  if (!isStaticSingleWasm) {
    ignore.push({ type: "file", value: "godot/index.side.wasm" });
    ignore.push({ type: "file", value: "godot/godottsx_runtime.wasm" });
    include.push({ type: "file", value: "godot/index.side.wasm.br" });
    include.push({ type: "file", value: "godot/godottsx_runtime.wasm.br" });
  }
  return { ignore, include };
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

function summarizeDouyinUploadSizes(packageDir, ignoreRules, subpackages) {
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

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(buildRoot, { recursive: true });
  fs.writeFileSync(path.join(buildRoot, ".gdignore"), "\n", "utf8");
}

function createDouyinGameJsSource(
  fileSizes,
  webExportMetadata,
  runtimeLogEndpoint,
  runtimeLogSession,
  isStaticSingleWasm = false,
  compressedAssetsInfo = { wasmMap: {}, packMap: {} },
) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n      ");
  const compressedWasmJson = JSON.stringify(compressedAssetsInfo.wasmMap || {}, null, 2);
  const compressedPackJson = JSON.stringify(compressedAssetsInfo.packMap || {}, null, 2);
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
  return `(function bootGodotTSXDouyinGodotMiniGame() {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : this;
  const platformGlobal =
    typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
      ? GameGlobal
      : null;
  const gameGlobal =
    platformGlobal ||
    (root.GameGlobal && typeof root.GameGlobal === "object" ? root.GameGlobal : {});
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
    platform: "douyin",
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
    recordRuntimeLog("info", "douyin-godot-boot-started", {
      mainScene: root.__godottsxMiniGameProfile.godotMainScene
    });

    require("./adapter/godottsx-minigame-compat.js");
    recordRuntimeLog("info", "godottsx-minigame-compat-required", {});

    require("./godot-sdk/index.js");
    recordRuntimeLog("info", "godot-sdk-required", {});

    root.__godottsxCompressedGodotWasmAssets = ${compressedWasmJson};
    root.__godottsxCompressedGodotPackAssets = ${compressedPackJson};
    if (gameGlobal && typeof gameGlobal === "object") {
      gameGlobal.__godottsxCompressedGodotWasmAssets = root.__godottsxCompressedGodotWasmAssets;
      gameGlobal.__godottsxCompressedGodotPackAssets = root.__godottsxCompressedGodotPackAssets;
    }

    require("./adapter/douyin-godot-adapter.js");
    exposeRuntimeDiagnostics(runtimeLogs);
    recordRuntimeLog("info", "adapter-required", root.__godottsxDouyinAdapterSnapshot || {});

    function loadSingleDouyinSubpackage(subpackageName) {
      return new Promise(function loadSubpackagePromise(resolve, reject) {
        root.tt.loadSubpackage({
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
            reject(new Error("抖音小游戏加载分包失败（" + subpackageName + "）：" + detail));
          }
        });
      });
    }

    function loadDouyinSubpackagesIfNeeded() {
      if (!root.tt || typeof root.tt.loadSubpackage !== "function") {
        return Promise.resolve();
      }
      const subpackageNames = ["godot", "godot-pack", "godottsx-resources"];
      recordRuntimeLog("info", "godot-subpackage-load-started", { names: subpackageNames });
      return Promise.all(subpackageNames.map(loadSingleDouyinSubpackage));
    }

    const canvasFactory =
      typeof root.__godottsxCreateCanvas === "function"
        ? root.__godottsxCreateCanvas
        : gameGlobal && typeof gameGlobal.__godottsxCreateCanvas === "function"
          ? gameGlobal.__godottsxCreateCanvas
          : typeof tt !== "undefined" && tt && typeof tt.createCanvas === "function"
            ? createDouyinPlatformCanvas
          : null;
    const canvas = canvasFactory ? canvasFactory("godot-canvas") : null;
    root.__godottsxGodotCanvas = canvas;
    if (gameGlobal && typeof gameGlobal === "object") {
      gameGlobal.__godottsxGodotCanvas = canvas;
    }
    if (!canvas) {
      recordRuntimeLog("warn", "godot-canvas-unavailable", {
        rootCanvasFactory: typeof root.__godottsxCreateCanvas,
        gameGlobalCanvasFactory: gameGlobal ? typeof gameGlobal.__godottsxCreateCanvas : "missing",
        ttType: typeof tt,
        ttCreateCanvas: typeof tt !== "undefined" && tt ? typeof tt.createCanvas : "missing"
      });
    }
    let startupDiagnosticsRecorded = false;
    function recordStartupDiagnosticsOnce(reason) {
      if (startupDiagnosticsRecorded) {
        return;
      }
      startupDiagnosticsRecorded = true;
      recordRuntimeLog("info", "godot-started", { reason: reason || "engine-start" });
      recordRuntimeLog("info", "godottsx-startup-summary", {
        event: "godottsx-startup-summary",
        schemaVersion: 1,
        status: "ok",
        platform: { id: "douyin", kind: "minigame" },
        runtimeBackend: { id: "douyin-minigame", kind: "minigame-host", engine: "douyin-jsvm" },
        godot: {
          project: ${JSON.stringify(miniGameProjectConfig.projectName)},
          mainScene: root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.godotMainScene || ""
        },
        typescript: { scriptSlots: true, businessOwner: "typescript" },
        render: { strategy: "godot-webgl-direct", canvas: describeCanvas(canvas) },
        package: {
          profile: root.__godottsxMiniGameProfile && root.__godottsxMiniGameProfile.name || "default",
          resources: "expanded"
        },
        diagnostics: { errorCount: countRuntimeLogsByLevel("error"), warningCount: countRuntimeLogsByLevel("warn") }
      });
    }
    root.__godottsxGodotStartPromise = loadDouyinSubpackagesIfNeeded().then(function bootGodotAfterSubpackages() {
      require("./godot/index.js");
      recordRuntimeLog("info", "godot-runtime-required", { engineType: typeof root.Engine });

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
          if (root.__godottsxDebugRuntimeLogs) {
            console.log("[Godot]", message);
          }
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

  function createDouyinPlatformCanvas(id) {
    const canvas = tt.createCanvas();
    if (!canvas) {
      return null;
    }
    canvas.id = id || canvas.id || "godot-canvas";
    canvas.style = canvas.style || {};
    if (typeof canvas.getBoundingClientRect !== "function") {
      canvas.getBoundingClientRect = function getBoundingClientRect() {
        const dpr = Number(root.devicePixelRatio) || 1;
        const w = Number(canvas.clientWidth) || Number(root.innerWidth) || (Number(canvas.width) > 0 ? Number(canvas.width) / dpr : 960);
        const h = Number(canvas.clientHeight) || Number(root.innerHeight) || (Number(canvas.height) > 0 ? Number(canvas.height) / dpr : 600);
        return { x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h };
      };
    }
    canvas.focus = canvas.focus || function focus() {};
    canvas.blur = canvas.blur || function blur() {};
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
    const douyinWindow =
      typeof window !== "undefined" && window && typeof window === "object"
        ? window
        : root.window && typeof root.window === "object"
          ? root.window
          : null;
    if (douyinWindow && douyinWindow !== root) {
      douyinWindow["__godottsxReceiveGodotEvent"] = receiveGodotEvent;
      douyinWindow["__godottsxReceiveGodotEventUtf8"] = receiveGodotEventUtf8;
    }
    if (gameGlobal && gameGlobal !== root && gameGlobal !== douyinWindow) {
      gameGlobal["__godottsxReceiveGodotEvent"] = receiveGodotEvent;
      gameGlobal["__godottsxReceiveGodotEventUtf8"] = receiveGodotEventUtf8;
    }
  }

  function validateTypedAbiV2Contract() {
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
        error: normalizeLogDetail(error)
      };
      recordRuntimeLog("error", "typed-abi-v2-contract-failed", root.__godottsxTypedAbiV2Contract);
      throw error;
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
    const mainModule = gameGlobal.__godottsxGodotModule;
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
    exposeRuntimeDiagnostics(runtimeLogs);
    const entry = {
      level: String(level || "info"),
      source: String(source || "unknown"),
      detail: normalizeLogDetail(detail),
      session: String(root.__godottsxRuntimeLogSession || ""),
      timestamp: Date.now()
    };
    runtimeLogs.push(entry);
    if (runtimeLogs.length > 200) {
      runtimeLogs.shift();
    }
    const text = "[GodotTSX][" + entry.level + "][" + entry.source + "] " + JSON.stringify(entry.detail);
    if (entry.level === "error") {
      console.error(text);
    } else if (entry.level === "warn") {
      console.warn(text);
    } else if (shouldPrintRuntimeLog(entry)) {
      console.log(text);
    }
    persistRuntimeLogSnapshot();
    if (isCommercialEvidenceRuntimeLog(entry) || entry.level === "error" || entry.source === "douyin-godot-boot-started") {
      forwardCommercialRuntimeLog(entry);
    }
    return entry;
  }

  function forwardCommercialRuntimeLog(entry) {
    const endpoint = String(root.__godottsxRuntimeLogEndpoint || "");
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
    const session = String(root.__godottsxRuntimeLogSession || "");
    const userDataPath = root.tt && root.tt.env && root.tt.env.USER_DATA_PATH;
    if (!session || !userDataPath || !root.tt || typeof root.tt.getFileSystemManager !== "function") {
      return;
    }
    try {
      const fsManager = root.tt.getFileSystemManager();
      const safeSession = session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
      const filePath = String(userDataPath).replace(/\\/+$/, "") + "/godottsx-runtime-log-" + safeSession + ".json";
      const logs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs.slice(-200) : [];
      const evidence = Array.isArray(root.__godottsxRuntimeEvidence) ? root.__godottsxRuntimeEvidence.slice(-8) : [];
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
        target.__godottsxRuntimeLogs = logs;
        target.__godottsxGetRuntimeLogs = function getRuntimeLogs(source) {
          if (!source) {
            return logs.slice();
          }
          return logs.filter(function filterRuntimeLog(entry) {
            return entry && entry.source === String(source);
          });
        };
        target.__godottsxLatestRuntimeLog = function latestRuntimeLog(source) {
          const filtered = target.__godottsxGetRuntimeLogs(source);
          return filtered.length > 0 ? filtered[filtered.length - 1] : null;
        };
      } catch (error) {
        // Some platform host objects are not extensible.
      }
    }
  }

  function shouldPrintRuntimeLog(entry) {
    if (root.__godottsxDebugRuntimeLogs) {
      return true;
    }
    return isCommercialEvidenceRuntimeLog(entry);
  }

  function isCommercialEvidenceRuntimeLog(entry) {
    return Boolean(entry && (
      entry.source === "godottsx-startup-summary" ||
      entry.source === "godot-started" ||
      entry.source === "typed-abi-v2-contract-started" ||
      entry.source === "typed-abi-v2-contract-passed" ||
      entry.source === "typed-abi-v2-contract-failed"
    ));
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

function collectGodotFileSizes(isStaticSingleWasm = false) {
  const sizes = {
    "godot/index.wasm": fs.statSync(path.join(webBuildDir, "index.wasm")).size,
    "godot/index.pck": fs.statSync(path.join(webBuildDir, "index.pck")).size,
  };
  if (!isStaticSingleWasm && fs.existsSync(path.join(webBuildDir, "index.side.wasm"))) {
    sizes["godot/index.side.wasm"] = fs.statSync(path.join(webBuildDir, "index.side.wasm")).size;
  }
  return sizes;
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
  isStaticSingleWasm = false,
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
  const dispatcherArtifact = createDispatcherArtifactManifest(assets, isStaticSingleWasm);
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
    wasmPackagingMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
    renderStrategy: {
      mode: "godot-webgl-direct",
    },
    dispatcher: {
      backend: "web-wasm-typed-abi",
      contract: "godottsx-typed-abi-v2",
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
    wasmPackagingMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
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
      webWasmTypedAbiDispatcherIncluded: isStaticSingleWasm
        ? assets.some(asset => asset.target === "godot/index.wasm")
        : assets.some(asset => asset.target === "godot/godottsx_runtime.wasm"),
    },
    assets,
    commercialBoundary: {
      noGameBusinessLogic: true,
      noCanvasBusinessRedraw: true,
      noFallbackAsCommercialResult: true,
    },
  };
}

function createDispatcherArtifactManifest(assets, isStaticSingleWasm = false) {
  const target = isStaticSingleWasm ? "godot/index.wasm" : "godot/godottsx_runtime.wasm";
  const asset = requireManifestAsset(assets, target);
  const compressedTarget = `${target}.br`;
  const compressedAsset = requireManifestAsset(assets, compressedTarget);
  return {
    target,
    sha256: asset.sha256,
    size: asset.size,
    compressedTarget: compressedAsset.target,
    compressedSha256: compressedAsset.sha256,
    compressedSize: compressedAsset.size,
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
    webExportMetadataSource: `${webBuildLabel}/godottsx.web-export.json`,
    webExportMetadataTarget: "godot/godottsx.web-export.json",
    webExportMetadataSha256: sha256File(path.join(outputDir, "godot", "godottsx.web-export.json")),
    mainPackTarget: mainPackAsset.target,
    mainPackSha256: mainPackAsset.sha256,
    mainPackBytes: mainPackAsset.size,
    mainPackPackaging: mainPackAsset.packaging,
    tsBundleDigest: options.tsBundle.digest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "godottsx-typed-abi-v2",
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

function augmentScriptSlotResourcesFromBundleManifest(
  projectRoot,
  sourceDir,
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
  const bundleManifestPath = path.join(sourceDir, "godottsx.bundle.json");
  if (!fs.existsSync(bundleManifestPath) || !fs.statSync(bundleManifestPath).isFile()) {
    return scriptSlotResources;
  }
  assertCompiledBundleResourcesComplete(sourceDir, { root });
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
  const entryPath = path.resolve(sourceDir, bundleManifest.entry);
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

function createAssetManifest(packageFiles) {
  const auditedTargets = new Set([
    "godot/index.js",
    "godot/index.wasm",
    "godot/index.wasm.br",
    "godot/index.side.wasm",
    "godot/index.side.wasm.br",
    `godot/${douyinGodotPackFileName}`,
    "godot-pack/index.pck.deflate.bin.txt",
    "godot/godottsx_runtime.wasm",
    "godot/godottsx_runtime.wasm.br",
    "godot/godottsx.web-export.json",
  ]);
  return packageFiles
    .filter(relativePath => auditedTargets.has(relativePath))
    .map(relativePath => {
      const filePath = path.join(outputDir, relativePath);
      return {
        source: path.basename(relativePath),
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
  if (/\.wasm(?:\.br)?$/i.test(relativePath)) return "application/wasm";
  if (/\.js$/i.test(relativePath)) return "application/javascript";
  return "application/octet-stream";
}

function createTsBundleManifest(packageRoot) {
  return createTsBundleDescriptor({
    packageRoot,
    source: miniGameProjectConfig.resourceSourceLabel,
    manifest: "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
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
        "请使用当前 godottsx.minigame.json 重新导出，禁止混用其他项目的 Web 产物。",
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
