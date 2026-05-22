const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..", "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const webBuildDir = path.join(demoRoot, "build", "web");
const outputDir = path.join(demoRoot, "build", "wechatgame");
const puertsMinigameCompatSource = path.join(root, "wechat-host", "puerts-minigame-compat.js");
const adapterSource = path.join(root, "wechat-host", "wechat-godot-adapter.js");

const requiredWebFiles = ["index.js", "index.wasm", "index.pck"];
const defaultMiniGameAppId = "touristappid";
const miniGameProjectName = "jsbradge-bridge-demo";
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
    displayName: "Puerts 2_Basketball Godot migration",
    resourceSourceDir: "sample-game/puerts-basketball",
    godotMainScene: "res://scenes/basketball/basketball_demo.tscn",
    acceptanceRole: "puerts-final-acceptance-candidate",
  },
};

function main() {
  assertInside(webBuildDir, demoRoot);
  assertInside(outputDir, path.join(demoRoot, "build"));
  assertFile(adapterSource, "Missing WeChat Godot adapter source.");
  assertWebExport();

  const miniGameAppId = resolveMiniGameAppId();
  const remoteAssetBaseUrl = resolveRemoteAssetBaseUrl();
  const runtimeLogEndpoint = resolveRuntimeLogEndpoint();
  const runtimeLogSession = resolveRuntimeLogSession();
  const renderStrategy = resolveRenderStrategy();
  const webExportMetadata = readGodotWebExportMetadata();
  const miniGameProfile = resolveMiniGameProfile(webExportMetadata);
  const godotMainScene = resolveGodotMainScene(miniGameProfile, webExportMetadata);
  assertWebExportMatchesProfile(miniGameProfile, godotMainScene, webExportMetadata);
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outputDir, "godot"), { recursive: true });
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  const puertsResourceDir = path.join(outputDir, "puerts_minigame_js_resources");
  fs.mkdirSync(puertsResourceDir, { recursive: true });

  const assets = createGodotWebAssets(remoteAssetBaseUrl);
  fs.copyFileSync(puertsMinigameCompatSource, path.join(outputDir, "adapter", "puerts-minigame-compat.js"));
  fs.copyFileSync(adapterSource, path.join(outputDir, "adapter", "wechat-godot-adapter.js"));
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: resolveMiniGameResourceSourceDir(miniGameProfile),
    outputDir: puertsResourceDir,
    logger: message => console.log(message),
  });
  const runtimeProfile = createRuntimeProfile(miniGameProfile, godotMainScene, minigameResources, webExportMetadata);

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
      renderStrategy,
      runtimeProfile,
    ),
  );
  writeJson(path.join(outputDir, "game.json"), createGameJson());
  writeJson(path.join(outputDir, "project.config.json"), createProjectConfig(miniGameAppId, assets));
  writeJson(
    path.join(outputDir, "jsbradge.package.json"),
    createPackageManifest(
      assets,
      miniGameAppId,
      remoteAssetBaseUrl,
      runtimeLogEndpoint,
      runtimeLogSession,
      renderStrategy,
      runtimeProfile,
    ),
  );
  writeText(
    path.join(outputDir, "README.md"),
    createGeneratedReadme(
      miniGameAppId,
      remoteAssetBaseUrl,
      runtimeLogEndpoint,
      runtimeLogSession,
      renderStrategy,
      runtimeProfile,
    ),
  );

  console.log(`WeChat mini-game package generated: ${outputDir}`);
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
  const requested = (env.JSBRADGE_WECHAT_PROFILE || (webExportMetadata && webExportMetadata.profile) || "default").trim().toLowerCase();
  const normalized = requested === "puerts-basketball" ? "basketball" : requested;
  const profile = miniGameProfiles[normalized];
  if (!profile) {
    throw new Error(`Invalid JSBRADGE_WECHAT_PROFILE: ${requested}. Expected one of: ${Object.keys(miniGameProfiles).join(", ")}`);
  }
  return profile;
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
    godotMainScene,
    resourceSourceDir: normalizeManifestPath(minigameResources.sourceDir),
    resourceMode: minigameResources.mode,
    resources: minigameResources.resources.slice().sort(),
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

function createGodotWebAssets(remoteAssetBaseUrl) {
  const assets = [];
  for (const filePath of walkFiles(webBuildDir)) {
    const relative = path.relative(webBuildDir, filePath);
    const normalized = relative.replace(/\\/g, "/");
    if (path.basename(normalized).toLowerCase() === "index.html") {
      continue;
    }
    const target = path.join(outputDir, "godot", relative);
    const asset = {
      source: normalized,
      target: `godot/${normalized}`,
      size: fs.statSync(filePath).size,
      packaging: shouldUseRemoteAsset(normalized, remoteAssetBaseUrl) ? "remote" : "local",
    };
    if (asset.packaging === "remote") {
      asset.remoteUrl = joinRemoteUrl(remoteAssetBaseUrl, asset.target);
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
        fs.writeFileSync(compressedTarget, compressedBytes);
        assets.push({
          source: `${normalized}.br`,
          target: `godot/${normalized}.br`,
          size: compressedBytes.length,
          packaging: "local",
          generatedFrom: `godot/${normalized}`,
          contentEncoding: "br",
        });
      } else {
        fs.copyFileSync(filePath, target);
      }
    }
    assets.push(asset);
  }
  return assets.sort((a, b) => a.target.localeCompare(b.target));
}

function patchGodotRuntimeJs(source) {
  let runtimeSource = patchGodotInstantiateWasm(source);
  runtimeSource = patchGodotDocumentTitleWrite(runtimeSource);
  runtimeSource = patchGodotWindowIconSet(runtimeSource);
  runtimeSource = patchGodotAudioWorklet(runtimeSource);
  runtimeSource = patchGodotImeDom(runtimeSource);
  runtimeSource = patchGodotWebGLProbe(runtimeSource);
  runtimeSource = patchGodotRenderDiagnostics(runtimeSource);
  runtimeSource = patchGodotWebGLDirectScreenCanvas(runtimeSource);
  runtimeSource = patchGodotFetchAbort(runtimeSource);
  runtimeSource = patchGodotEmscriptenStreamingProbe(runtimeSource);
  runtimeSource = patchGodotPreloaderStreamErrors(runtimeSource);
  const patches = [];
  if (!runtimeSource.includes("__jsbradgeGodotWebAssembly")) {
    patches.push(createGodotWebAssemblyPatch());
  }
  if (!runtimeSource.includes("__jsbradgeGodotNavigator")) {
    patches.push(createGodotNavigatorPatch());
  }
  if (patches.length === 0) {
    return runtimeSource;
  }
  return `${patches.join("\n")}\n${runtimeSource}`;
}

function patchGodotEmscriptenStreamingProbe(source) {
  if (source.includes("__jsbradgeCanUseEmscriptenInstantiateStreaming")) {
    return source;
  }
  const pattern =
    /async function instantiateAsync\(binary,binaryFile,imports\)\{if\(!binary\)\{try\{var response=fetch\(binaryFile,\{credentials:"same-origin"\}\);var instantiationResult=await WebAssembly\.instantiateStreaming\(response,imports\);return instantiationResult\}catch\(reason\)\{err\(`wasm streaming compile failed: \$\{reason\}`\);err\("falling back to ArrayBuffer instantiation"\)\}\}return instantiateArrayBuffer\(binaryFile,imports\)\}/;
  const replacement =
    "async function instantiateAsync(binary,binaryFile,imports){if(!binary&&__jsbradgeCanUseEmscriptenInstantiateStreaming()){try{var response=fetch(binaryFile,{credentials:\"same-origin\"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err(\"falling back to ArrayBuffer instantiation\")}}return instantiateArrayBuffer(binaryFile,imports)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot Emscripten instantiateStreaming probe in index.js.");
  }
  return `${createGodotEmscriptenStreamingProbePatch()}\n${patched}`;
}

function createGodotEmscriptenStreamingProbePatch() {
  return `function __jsbradgeCanUseEmscriptenInstantiateStreaming() {
  try {
    return typeof WebAssembly !== "undefined" && typeof WebAssembly.instantiateStreaming === "function";
  } catch (error) {
    return false;
  }
}`;
}

function patchGodotPreloaderStreamErrors(source) {
  if (source.includes("__jsbradgeReportGodotPreloaderStreamError")) {
    return source;
  }
  const pattern =
    /onloadprogress\(reader, controller\)\.then\(function \(\) \{\s*controller\.close\(\);\s*\}\);/m;
  const replacement = `onloadprogress(reader, controller).then(function () {
\t\t\t\t\tcontroller.close();
\t\t\t\t}).catch(function (error) {
\t\t\t\t\t__jsbradgeReportGodotPreloaderStreamError(error);
\t\t\t\t\ttry {
\t\t\t\t\t\tcontroller.error(error);
\t\t\t\t\t} catch (controllerError) {
\t\t\t\t\t\t// The stream may already be closed by the time the host reports an abort.
\t\t\t\t\t}
\t\t\t\t});`;
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot preloader stream error handling in index.js.");
  }
  return `${createGodotPreloaderStreamErrorPatch()}\n${patched}`;
}

function createGodotPreloaderStreamErrorPatch() {
  return `function __jsbradgeReportGodotPreloaderStreamError(error) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-preloader-stream-error", {
        name: error && error.name ? String(error.name) : "",
        message: error && error.message ? String(error.message) : String(error || "")
      });
    }
  } catch (logError) {
    // Preloader diagnostics must stay best-effort.
  }
}`;
}

function patchGodotWindowIconSet(source) {
  if (source.includes("godot-window-icon-skipped")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_window_icon_set\(p_ptr,p_len\)\{let link=document\.getElementById\("-gd-engine-icon"\);const old_icon=GodotDisplay\.window_icon;if\(p_ptr\)\{if\(link===null\)\{link=document\.createElement\("link"\);link\.rel="icon";link\.id="-gd-engine-icon";document\.head\.appendChild\(link\)\}const png=new Blob\(\[GodotRuntime\.heapSlice\(HEAPU8,p_ptr,p_len\)\],\{type:"image\/png"\}\);GodotDisplay\.window_icon=URL\.createObjectURL\(png\);link\.href=GodotDisplay\.window_icon\}else\{if\(link\)\{link\.remove\(\)\}GodotDisplay\.window_icon=null\}if\(old_icon\)\{URL\.revokeObjectURL\(old_icon\)\}\}/;
  const replacement =
    'function _godot_js_display_window_icon_set(p_ptr,p_len){try{if(typeof globalThis!=="undefined"&&typeof globalThis.__jsbradgeEmitRuntimeLog==="function"){globalThis.__jsbradgeEmitRuntimeLog("info","godot-window-icon-skipped",{reason:"wechat-minigame",bytes:p_len||0})}}catch(error){}}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot window icon setter in index.js.");
  }
  return patched;
}

function patchGodotAudioWorklet(source) {
  if (source.includes("__jsbradgeGodotAudioPositionWorkletDisabled")) {
    return source;
  }
  const workletProbePatched = source.replace(
    /function _godot_audio_has_worklet\(\)\{return GodotAudio\.ctx&&GodotAudio\.ctx\.audioWorklet\?1:0\}/,
    "function _godot_audio_has_worklet(){return __jsbradgeGodotAudioWorkletDisabled()}",
  );
  const workletCreatePatched = workletProbePatched.replace(
    /function _godot_audio_worklet_create\(channels\)\{try\{GodotAudioWorklet\.create\(channels\)\}catch\(e\)\{GodotRuntime\.error\("Error starting AudioDriverWorklet",e\);return 1\}return 0\}/,
    'function _godot_audio_worklet_create(channels){__jsbradgeGodotAudioWorkletDisabled();return 1}',
  );
  const patched = workletCreatePatched.replace(
    /GodotAudio\.audioPositionWorkletPromise=ctx\.audioWorklet\.addModule\(path\);/,
    "GodotAudio.audioPositionWorkletPromise=__jsbradgeGodotAudioPositionWorkletDisabled(path);",
  );
  if (workletProbePatched === source || workletCreatePatched === workletProbePatched || patched === workletCreatePatched) {
    throw new Error("Unable to patch Godot AudioWorklet usage in index.js.");
  }
  return `${createGodotAudioWorkletPatch()}\n${patched}`;
}

function patchGodotWebGLProbe(source) {
  if (source.includes("__jsbradgeGodotHasWebGL")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_has_webgl\(p_version\)\{if\(p_version!==1&&p_version!==2\)\{return false\}try\{return!!document\.createElement\("canvas"\)\.getContext\(p_version===2\?"webgl2":"webgl"\)\}catch\(e\)\{\}return false\}/;
  const replacement = "function _godot_js_display_has_webgl(p_version){return __jsbradgeGodotHasWebGL(p_version)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL availability probe in index.js.");
  }
  return `${createGodotWebGLProbePatch()}\n${patched}`;
}

function createGodotWebGLProbePatch() {
  return `function __jsbradgeGodotHasWebGL(version) {
  const contextType = version === 2 ? "webgl2" : version === 1 ? "webgl" : "";
  let supported = false;
  let errorMessage = "";
  let canvasId = "";
  if (contextType) {
    try {
      const root = typeof globalThis !== "undefined" ? globalThis : {};
      const canvas =
        root.wx && typeof root.wx.createCanvas === "function"
          ? root.wx.createCanvas()
          : root.canvas ||
            (typeof root.__jsbradgeCreateCanvas === "function" ? root.__jsbradgeCreateCanvas("godot-canvas") : null);
      canvasId = canvas && canvas.id ? String(canvas.id) : "";
      supported = Boolean(canvas && typeof canvas.getContext === "function" && canvas.getContext(contextType));
    } catch (error) {
      errorMessage = error && error.message ? String(error.message) : String(error || "");
      supported = false;
    }
  }
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeWebGLProbeLogCount = (globalThis.__jsbradgeWebGLProbeLogCount || 0) + 1;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-webgl-probe-forced", {
        version,
        contextType,
        supported,
        canvasId,
        error: errorMessage,
        count: globalThis.__jsbradgeWebGLProbeLogCount
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return supported;
}`;
}

function patchGodotWebGLDirectScreenCanvas(source) {
  if (source.includes("__jsbradgePrepareGodotWebGLContextAttributes")) {
    return source;
  }
  const originalPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/;
  const originalReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgePrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
  const diagnosticPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}__jsbradgeGodotRenderDiag\("webgl\.create_context\.request",\{target:target,majorVersion:contextAttributes\.majorVersion,alpha:contextAttributes\.alpha,depth:contextAttributes\.depth,stencil:contextAttributes\.stencil,antialias:contextAttributes\.antialias,preserveDrawingBuffer:contextAttributes\.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes\.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes\.renderViaOffscreenBackBuffer\}\);var canvas=findCanvasEventTarget\(target\);/;
  const diagnosticReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgeGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});__jsbradgePrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
  let patched = source.replace(diagnosticPattern, diagnosticReplacement);
  if (patched === source) {
    patched = source.replace(originalPattern, originalReplacement);
  }
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL screen-canvas context attributes in index.js.");
  }
  return `${createGodotWebGLDirectScreenCanvasPatch()}\n${patched}`;
}

function createGodotWebGLDirectScreenCanvasPatch() {
  return `function __jsbradgePrepareGodotWebGLContextAttributes(contextAttributes) {
  try {
    if (!contextAttributes || typeof wx === "undefined") {
      return contextAttributes;
    }
    const requestedExplicitSwap = !!contextAttributes.explicitSwapControl;
    const requestedOffscreenBackBuffer = !!contextAttributes.renderViaOffscreenBackBuffer;
    if (!requestedExplicitSwap && !requestedOffscreenBackBuffer) {
      return contextAttributes;
    }
    contextAttributes.explicitSwapControl = false;
    contextAttributes.renderViaOffscreenBackBuffer = false;
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-webgl-direct-screen-canvas", {
        reason: "wechat-minigame-screen-canvas",
        requestedExplicitSwap,
        requestedOffscreenBackBuffer,
        explicitSwapControl: !!contextAttributes.explicitSwapControl,
        renderViaOffscreenBackBuffer: !!contextAttributes.renderViaOffscreenBackBuffer,
        preserveDrawingBuffer: !!contextAttributes.preserveDrawingBuffer
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return contextAttributes;
}`;
}

function patchGodotRenderDiagnostics(source) {
  if (source.includes("__jsbradgeGodotRenderDiag")) {
    return source;
  }
  let patched = source.replace(
    /var _emscripten_set_main_loop=\(func,fps,simulateInfiniteLoop\)=>\{var iterFunc=getWasmTableEntry\(func\);setMainLoop\(iterFunc,fps,simulateInfiniteLoop\)\};/,
    'var _emscripten_set_main_loop=(func,fps,simulateInfiniteLoop)=>{__jsbradgeGodotRenderDiag("main-loop.set",{fps:fps,simulateInfiniteLoop:!!simulateInfiniteLoop});var iterFunc=getWasmTableEntry(func);setMainLoop(iterFunc,fps,simulateInfiniteLoop)};',
  );
  patched = patched.replace(
    /var _emscripten_webgl_do_commit_frame=\(\)=>\{/,
    'var _emscripten_webgl_do_commit_frame=()=>{__jsbradgeGodotRenderDiag("webgl.commit_frame",{hasCurrent:!!(GL&&GL.currentContext),hasDefaultFbo:!!(GL&&GL.currentContext&&GL.currentContext.defaultFbo),explicitSwapControl:!!(GL&&GL.currentContext&&GL.currentContext.attributes&&GL.currentContext.attributes.explicitSwapControl)});',
  );
  patched = patched.replace(
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/,
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgeGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});var canvas=findCanvasEventTarget(target);',
  );
  patched = patched.replace(
    /var contextHandle=GL\.createContext\(canvas,contextAttributes\);return contextHandle\};/,
    'var contextHandle=GL.createContext(canvas,contextAttributes);__jsbradgeGodotRenderDiag("webgl.create_context.result",{handle:contextHandle,canvasId:canvas&&canvas.id?String(canvas.id):"",width:canvas&&canvas.width||0,height:canvas&&canvas.height||0,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});return contextHandle};',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL render diagnostics in index.js.");
  }
  return `${createGodotRenderDiagnosticPatch()}\n${patched}`;
}

function createGodotRenderDiagnosticPatch() {
  return `function __jsbradgeGodotRenderDiag(source, detail) {
  try {
    if (typeof globalThis === "undefined" || typeof globalThis.__jsbradgeEmitRuntimeLog !== "function") {
      return;
    }
    globalThis.__jsbradgeGodotRenderDiagCounts = globalThis.__jsbradgeGodotRenderDiagCounts || {};
    const counts = globalThis.__jsbradgeGodotRenderDiagCounts;
    const key = String(source || "unknown");
    counts[key] = (counts[key] || 0) + 1;
    const count = counts[key];
    if (count !== 1 && count % 60 !== 0) {
      return;
    }
    globalThis.__jsbradgeEmitRuntimeLog("info", "godot-render-diagnostic", {
      source: key,
      count,
      detail: detail || {}
    });
  } catch (error) {
    // Render diagnostics must not affect Godot runtime behavior.
  }
}`;
}

function createGodotAudioWorkletPatch() {
  return `function __jsbradgeGodotAudioWorkletDisabled() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeAudioWorkletDisabledLogged) {
      globalThis.__jsbradgeAudioWorkletDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-audioworklet-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return 0;
}
function __jsbradgeGodotAudioPositionWorkletDisabled(path) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeAudioPositionWorkletDisabledLogged) {
      globalThis.__jsbradgeAudioPositionWorkletDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-audio-position-worklet-disabled", {
        reason: "wechat-minigame",
        path: String(path || "")
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return Promise.resolve();
}`;
}

function patchGodotImeDom(source) {
  if (source.includes("__jsbradgeGodotImeInitSkipped")) {
    return source;
  }
  const pattern =
    /const ime=document\.createElement\("div"\);ime\.className="ime";ime\.style\.background="none";ime\.style\.opacity=0;ime\.style\.position="fixed";ime\.style\.textAlign="left";ime\.style\.fontSize="1px";ime\.style\.left="0px";ime\.style\.top="0px";ime\.style\.width="100%";ime\.style\.height="40px";ime\.style\.pointerEvents="none";ime\.style\.display="none";ime\.contentEditable="true";GodotEventListeners\.add\(ime,"compositionstart",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionupdate",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionend",ime_event_cb,false\);GodotEventListeners\.add\(ime,"keydown",key_event_cb\.bind\(null,1\),false\);GodotEventListeners\.add\(ime,"keyup",key_event_cb\.bind\(null,0\),false\);ime\.onblur=function\(\)\{this\.style\.display="none";GodotConfig\.canvas\.focus\(\);GodotIME\.active=false\};GodotConfig\.canvas\.parentElement\.appendChild\(ime\);GodotIME\.ime=ime/;
  const replacement = "__jsbradgeGodotImeInitSkipped();GodotIME.ime=null";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot DOM IME initialization in index.js.");
  }
  return `${createGodotImeDomPatch()}\n${patched}`;
}

function createGodotImeDomPatch() {
  return `function __jsbradgeGodotImeInitSkipped() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeImeDisabledLogged) {
      globalThis.__jsbradgeImeDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-ime-dom-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotFetchAbort(source) {
  if (source.includes("__jsbradgeAbortGodotFetchResponse")) {
    return source;
  }
  const pattern = /obj\.request\.then\(function\(response\)\{response\.abort\(\)\}\)\.catch\(function\(e\)\{\}\)/g;
  const replacement =
    "obj.request.then(function(response){__jsbradgeAbortGodotFetchResponse(response)}).catch(function(e){})";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot fetch abort release path in index.js.");
  }
  return `${createGodotFetchAbortPatch()}\n${patched}`;
}

function createGodotFetchAbortPatch() {
  return `function __jsbradgeAbortGodotFetchResponse(response) {
  try {
    if (!response || response.__jsbradgeMiniResponse !== true || typeof response.abort !== "function") {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
          hasResponse: Boolean(response),
          isMiniResponse: Boolean(response && response.__jsbradgeMiniResponse === true),
          hasAbort: Boolean(response && typeof response.abort === "function")
        });
      }
      return;
    }
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-mini-response", {
        url: response && response.url ? String(response.url) : ""
      });
    }
    response.abort();
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
          name: error && error.name ? String(error.name) : "",
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Startup diagnostics must stay best-effort.
    }
  }
}`;
}

function patchGodotDocumentTitleWrite(source) {
  if (source.includes("__jsbradgeSetGodotDocumentTitle")) {
    return source;
  }
  const patched = source.replace(
    /document\.title\s*=\s*GodotRuntime\.parseString\(p_data\)/g,
    "__jsbradgeSetGodotDocumentTitle(GodotRuntime.parseString(p_data))",
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot document.title write in index.js.");
  }
  return `${createGodotDocumentTitlePatch()}\n${patched}`;
}

function createGodotDocumentTitlePatch() {
  return `function __jsbradgeSetGodotDocumentTitle(title) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-document-title-skipped", { title: String(title || "") });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotInstantiateWasm(source) {
  if (source.includes("__jsbradgeInstantiateWasm")) {
    return source;
  }
  const pattern =
    /if \(typeof \(WebAssembly\.instantiateStreaming\) !== 'undefined'\) \{\s*WebAssembly\.instantiateStreaming\(Promise\.resolve\(r\), imports\)\.then\(done\);\s*\} else \{\s*r\.arrayBuffer\(\)\.then\(function \(buffer\) \{\s*WebAssembly\.instantiate\(buffer, imports\)\.then\(done\);\s*\}\);\s*\}/m;
  const replacement = `var jsbradgeRoot = typeof globalThis !== 'undefined' ? globalThis : null;
\t\t\t\tif (jsbradgeRoot && typeof jsbradgeRoot.__jsbradgeInstantiateWasm === 'function') {
\t\t\t\t\tjsbradgeRoot.__jsbradgeInstantiateWasm(r, imports, onSuccess, loadPath + '.wasm');
\t\t\t\t} else if (typeof (WebAssembly.instantiateStreaming) !== 'undefined') {
\t\t\t\t\tWebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done);
\t\t\t\t} else {
\t\t\t\t\tr.arrayBuffer().then(function (buffer) {
\t\t\t\t\t\tWebAssembly.instantiate(buffer, imports).then(done);
\t\t\t\t\t});
\t\t\t\t}`;
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebAssembly instantiation hook in index.js.");
  }
  return patched;
}

function createGodotWebAssemblyPatch() {
  return `var WebAssembly = (function __jsbradgeGodotWebAssembly(root) {
  "use strict";
  var nativeWebAssembly = safeRead(root, "WebAssembly");
  var wxWebAssembly = safeRead(root, "WXWebAssembly");
  var hostWebAssembly = nativeWebAssembly || wxWebAssembly;
  if (!hostWebAssembly) {
    safeEmit("warn", "godot-webassembly-unavailable", {
      hasWebAssembly: false,
      hasWXWebAssembly: false
    });
    return hostWebAssembly;
  }
  var bridgedWebAssembly = createBridge(hostWebAssembly);
  safeSet(root, "WebAssembly", bridgedWebAssembly);
  if (!wxWebAssembly) {
    safeSet(root, "WXWebAssembly", bridgedWebAssembly);
  }
  safeEmit("info", "godot-webassembly-bridge-installed", {
    source: nativeWebAssembly ? "WebAssembly" : "WXWebAssembly",
    hasInstantiate: typeof bridgedWebAssembly.instantiate === "function",
    hasInstantiateStreaming: typeof bridgedWebAssembly.instantiateStreaming === "function"
  });
  return bridgedWebAssembly;

  function createBridge(source) {
    var bridge = {};
    copyProperty(source, bridge, "Module");
    copyProperty(source, bridge, "Instance");
    copyProperty(source, bridge, "Memory");
    copyProperty(source, bridge, "Table");
    copyProperty(source, bridge, "Global");
    copyProperty(source, bridge, "CompileError");
    copyProperty(source, bridge, "LinkError");
    copyProperty(source, bridge, "RuntimeError");
    ensureErrorConstructor(bridge, "CompileError");
    ensureErrorConstructor(bridge, "LinkError");
    ensureErrorConstructor(bridge, "RuntimeError");
    bindMethod(source, bridge, "compile");
    bindMethod(source, bridge, "instantiate");
    bindMethod(source, bridge, "validate");
    copyProperty(source, bridge, "__jsbradgePathBasedInstantiate");
    bridge.instantiateStreaming = undefined;
    return bridge;
  }

  function copyProperty(source, target, name) {
    var value = safeRead(source, name);
    if (value !== undefined) {
      safeSet(target, name, value);
    }
  }

  function ensureErrorConstructor(target, name) {
    if (typeof safeRead(target, name) === "function") {
      return;
    }
    safeSet(target, name, createErrorConstructor(name));
  }

  function createErrorConstructor(name) {
    function WebAssemblyBridgeError(message) {
      this.name = "WebAssembly." + name;
      this.message = message == null ? "" : String(message);
      try {
        this.stack = new Error(this.message).stack;
      } catch (error) {
        this.stack = "";
      }
    }
    WebAssemblyBridgeError.prototype = Object.create(Error.prototype);
    WebAssemblyBridgeError.prototype.constructor = WebAssemblyBridgeError;
    return WebAssemblyBridgeError;
  }

  function bindMethod(source, target, name) {
    var method = safeRead(source, name);
    if (typeof method !== "function") {
      return;
    }
    safeSet(target, name, function bridgedWebAssemblyMethod() {
      return method.apply(source, arguments);
    });
  }

  function safeRead(target, name) {
    try {
      return target ? target[name] : undefined;
    } catch (error) {
      return undefined;
    }
  }

  function safeSet(target, name, value) {
    if (!target) {
      return false;
    }
    try {
      target[name] = value;
      if (target[name] === value) {
        return true;
      }
    } catch (error) {
      // Some WeChat globals are accessor-only properties.
    }
    try {
      Object.defineProperty(target, name, {
        value: value,
        configurable: true,
        enumerable: true,
        writable: true
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  function safeEmit(level, source, detail) {
    try {
      if (root && typeof root.__jsbradgeEmitRuntimeLog === "function") {
        root.__jsbradgeEmitRuntimeLog(level, source, detail);
      }
    } catch (error) {
      // Startup diagnostics must stay best-effort.
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);`;
}

function createGodotNavigatorPatch() {
  return `var navigator = (function __jsbradgeGodotNavigator(root) {
  "use strict";
  var fallbackUserAgent = "Mozilla/5.0 (Linux; Android 12; WeChat MiniGame) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile MicroMessenger/8.0.0 MiniGame";
  var currentNavigator = root && root.navigator ? root.navigator : {};
  var currentUserAgent = "";
  try {
    currentUserAgent = String(currentNavigator.userAgent || "");
  } catch (error) {
    currentUserAgent = "";
  }
  if (isGodotCompatibleUserAgent(currentUserAgent)) {
    return currentNavigator;
  }
  try {
    return new Proxy(currentNavigator, {
      get: function getNavigatorProperty(target, name) {
        if (name === "userAgent") {
          return fallbackUserAgent;
        }
        return target[name];
      }
    });
  } catch (error) {
    var patchedNavigator = {};
    for (var key in currentNavigator) {
      try {
        patchedNavigator[key] = currentNavigator[key];
      } catch (copyError) {
        // Keep copying best-effort for host navigator objects.
      }
    }
    patchedNavigator.userAgent = fallbackUserAgent;
    return patchedNavigator;
  }

  function isGodotCompatibleUserAgent(userAgent) {
    if (!userAgent) {
      return true;
    }
    var chromeMatch = userAgent.match(/Chrome\\/(\\d+(?:\\.\\d+)?)/);
    if (chromeMatch && parseFloat(chromeMatch[1]) >= 95) {
      return true;
    }
    var safariVersionMatch = userAgent.includes("Safari/") && userAgent.match(/Version\\/(\\d+\\.?\\d*\\.?\\d*)/);
    if (!safariVersionMatch) {
      return true;
    }
    return packVersion(safariVersionMatch[1]) >= 150200;
  }

  function packVersion(version) {
    var parts = String(version).split("-")[0].split(".").slice(0, 3);
    while (parts.length < 3) {
      parts.push("00");
    }
    return Number(parts.map(function normalizePart(part) {
      return String(part).padStart(2, "0");
    }).join(""));
  }
})(typeof globalThis !== "undefined" ? globalThis : this);`;
}

function createFileSizeMap(assets) {
  const fileSizes = {};
  for (const asset of assets) {
    if (asset.target.endsWith(".wasm") || asset.target.endsWith(".pck")) {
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

function createGameJs(
  fileSizes,
  remoteAssetMap,
  embeddedAssetMap,
  compressedWasmMap,
  runtimeLogEndpoint,
  runtimeLogSession,
  renderStrategy,
  runtimeProfile,
) {
  const fileSizesJson = JSON.stringify(fileSizes, null, 2).replace(/\n/g, "\n    ");
  const remoteAssetMapJson = JSON.stringify(remoteAssetMap, null, 2).replace(/\n/g, "\n    ");
  const embeddedAssetMapJson = JSON.stringify(embeddedAssetMap, null, 2).replace(/\n/g, "\n    ");
  const compressedWasmMapJson = JSON.stringify(compressedWasmMap, null, 2).replace(/\n/g, "\n    ");
  const runtimeLogEndpointJson = JSON.stringify(runtimeLogEndpoint);
  const runtimeLogSessionJson = JSON.stringify(runtimeLogSession);
  const wasmInstantiateModeJson = JSON.stringify((process.env.WECHAT_MINIGAME_WASM_INSTANTIATE_MODE || "path").trim().toLowerCase());
  const renderStrategyJson = JSON.stringify(renderStrategy, null, 2).replace(/\n/g, "\n    ");
  const runtimeProfileJson = JSON.stringify(runtimeProfile, null, 2).replace(/\n/g, "\n    ");
  return `(function bootJsBradgeGodotMiniGame() {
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
    recordRuntimeLog("info", "render-strategy-selected", root.__jsbradgeRenderStrategy);
    recordRuntimeLog("info", "profile-selected", root.__jsbradgeMiniGameProfile);

    require("./adapter/puerts-minigame-compat.js");
    recordRuntimeLog("info", "puerts-minigame-compat-required", {});
    installGodotJsBehaviourRuntime();

    require("./adapter/wechat-godot-adapter.js");
    recordRuntimeLog("info", "adapter-required", {});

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
      mainPack: "godot/index.pck",
      args: Array.isArray(root.__jsbradgeRenderStrategy.engineArgs) ? root.__jsbradgeRenderStrategy.engineArgs : ["--headless"],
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
    root.__jsbradgeGodotStartPromise = engine.startGame().then(function onStarted() {
      recordRuntimeLog("info", "godot-started", {});
      return runPapiRuntimeSmoke();
    }).catch(function onStartError(error) {
      recordRuntimeLog("error", "godot-start-failed", error);
      console.error("[JsBradge] Godot start failed", error);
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
      installGodotJsBehaviourInputHooks();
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
      hasVisualSpec: Boolean(entryModule && typeof entryModule.createGodotBasketballVisualSpec === "function"),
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
      input: {
        mouseDown: false,
        mouseUp: false,
        touchCount: 0
      },
      now: function now() {
        return Date.now();
      },
      setTimeout: function setHostTimeout(callback, ms) {
        return setTimeout(callback, ms);
      }
    };
  }

  function installGodotJsBehaviourInputHooks() {
    const wx = root.wx;
    if (!wx) {
      return;
    }
    if (typeof wx.onTouchStart === "function") {
      wx.onTouchStart(function onBehaviourTouchStart(event) {
        dispatchGodotJsBehaviourEvent({ type: "wechat.touch_start", payload: normalizeTouchPayload(event) });
      });
    }
    if (typeof wx.onTouchMove === "function") {
      wx.onTouchMove(function onBehaviourTouchMove(event) {
        dispatchGodotJsBehaviourEvent({ type: "wechat.touch_move", payload: normalizeTouchPayload(event) });
      });
    }
    if (typeof wx.onTouchEnd === "function") {
      wx.onTouchEnd(function onBehaviourTouchEnd(event) {
        dispatchGodotJsBehaviourEvent({ type: "wechat.touch_end", payload: normalizeTouchPayload(event) });
      });
    }
    if (typeof wx.onTouchCancel === "function") {
      wx.onTouchCancel(function onBehaviourTouchCancel(event) {
        dispatchGodotJsBehaviourEvent({ type: "wechat.touch_cancel", payload: normalizeTouchPayload(event) });
      });
    }
  }

  function normalizeTouchPayload(event) {
    const source = event && typeof event === "object" ? event : {};
    return {
      touches: Array.isArray(source.touches) ? source.touches : [],
      changedTouches: Array.isArray(source.changedTouches) ? source.changedTouches : []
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

  function runPapiRuntimeSmoke() {
    const profileName = root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name;
    if (profileName === "basketball") {
      return runBasketballPapiRuntimeSmoke();
    }
    return runVisualBridgePapiRuntimeSmoke();
  }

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

  function runBasketballPapiRuntimeSmoke() {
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

      const spawnedBall = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "spawn_ball",
        args: []
      });
      if (!spawnedBall || spawnedBall.__godotType !== "ObjectRef") {
        throw new Error("Basketball spawn_ball did not return a Godot ObjectRef.");
      }

      callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "shoot_ball",
        args: [0.75]
      });
      const shotState = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "get_game_state",
        args: []
      });
      const velocity = shotState && shotState.ballVelocity;
      if (!shotState || shotState.ballFrozen !== false || !velocity || velocity.__godotType !== "Vector3" || Number(velocity.y || 0) <= 3) {
        throw new Error("Basketball profile smoke did not observe a launched ball.");
      }

      startBasketballCanvasValidationDemo(shotState);
      root.__jsbradgePapiSmoke = {
        status: "passed",
        profile: "basketball",
        completedAt: Date.now(),
        operations: 5,
        managerHandle: handles.manager,
        spawnedBallHandle: spawnedBall.handle || "",
        ballVelocity: velocity
      };
      recordRuntimeLog("info", "papi-basketball-smoke-passed", root.__jsbradgePapiSmoke);
      recordRuntimeLog("info", "papi-smoke-passed", root.__jsbradgePapiSmoke);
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

  function classifyGodotRendererBlocker(message) {
    const text = String(message || "");
    if (!text) {
      return null;
    }
    if (/GL_MAX_FRAGMENT_UNIFORM_VECTORS|active uniforms exceed/i.test(text)) {
      return {
        code: "webgl_fragment_uniform_vectors_exceeded",
        renderer: "godot-webgl-direct",
        message: text,
        likelyCause: "Godot Compatibility CanvasShaderGLES3 exceeds the fragment uniform-vector limit exposed by WeChat WebGL.",
        requiredAction: "Use a custom/cut Godot Web renderer shader path or switch to a custom renderer strategy; do not treat this as a JS bridge failure."
      };
    }
    if (/CanvasShaderGLES3|Program linking failed|shader_gles3|compile_specialization/i.test(text)) {
      return {
        code: "godot_canvas_shader_link_failed",
        renderer: "godot-webgl-direct",
        message: text,
        likelyCause: "Stock Godot Compatibility canvas shader failed to link inside the WeChat WebGL runtime.",
        requiredAction: "Collect the following shader/linker line and validate whether an engine shader trim or custom renderer is required."
      };
    }
    return null;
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
}

function createGameJson() {
  return {
    deviceOrientation: "portrait",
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
      ignoreUploadUnusedFiles: true,
      ignoreDevUnusedFiles: true,
      condition: false,
    },
    condition: {},
    packOptions: {
      ignore: [],
      include: [],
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
  }
  return config;
}

function resolveMiniGameLibVersion() {
  return (process.env.WECHAT_MINIGAME_LIB_VERSION || "3.4.10").trim();
}

function resolveRenderStrategy(env = process.env) {
  const mode = (env.WECHAT_MINIGAME_RENDER_STRATEGY || "headless-canvas-validation").trim().toLowerCase();
  const strategies = {
    "headless-canvas-validation": {
      mode: "headless-canvas-validation",
      engineArgs: ["--headless"],
      screenCanvasVisualFallback: true,
      godotRendererExpected: false,
      purpose:
        "DevTools bridge validation: Godot runs headless for papi.* semantics while WeChat screen canvas draws Puerts Basketball-style markers.",
      commercialReadiness:
        "validation-only",
    },
    "godot-webgl-direct": {
      mode: "godot-webgl-direct",
      engineArgs: [],
      screenCanvasVisualFallback: false,
      godotRendererExpected: true,
      purpose: "Commercial renderer target: Godot WebGL owns the screen canvas directly.",
      commercialReadiness: "experimental",
    },
    "custom-renderer": {
      mode: "custom-renderer",
      engineArgs: ["--headless"],
      screenCanvasVisualFallback: false,
      godotRendererExpected: false,
      purpose: "Future renderer target: business renderer draws from JS while Godot provides engine/object semantics.",
      commercialReadiness: "planned",
    },
  };
  const strategy = strategies[mode];
  if (!strategy) {
    throw new Error(`Invalid WECHAT_MINIGAME_RENDER_STRATEGY: ${mode}. Expected one of: ${Object.keys(strategies).join(", ")}`);
  }
  return strategy;
}

function createPackageManifest(assets, miniGameAppId, remoteAssetBaseUrl, runtimeLogEndpoint, runtimeLogSession, renderStrategy, runtimeProfile) {
  const remoteWasmEnabled = isRemoteWasmEnabled();
  return {
    generatedBy: "JsBradge package-wechat-minigame",
    source: "godot-js-bridge-demo/build/web",
    boundary:
      "Package generation, static validation, and DevTools preview are separate from upload approval, device runtime, WebGL, audio, input, file-system compatibility, and performance validation.",
    entry: "game.js",
    wechat: {
      appid: miniGameAppId,
      appidSource: miniGameAppId === defaultMiniGameAppId ? "default-placeholder" : "WECHAT_MINIGAME_APPID",
      remoteAssetBaseUrl: remoteAssetBaseUrl || null,
      runtimeLogEndpoint: runtimeLogEndpoint || null,
      runtimeLogSession: runtimeLogSession || null,
      remoteWasmEnabled,
    },
    godot: {
      executable: "godot/index",
      mainPack: "godot/index.pck",
      mainScene: runtimeProfile.godotMainScene,
      renderStrategy,
    },
    profile: runtimeProfile,
    assets: assets.map(createManifestAsset),
  };
}

function createManifestAsset(asset) {
  const manifestAsset = { ...asset };
  delete manifestAsset.inlineData;
  return manifestAsset;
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
      ? "当前渲染策略是 `headless-canvas-validation`：Godot 以 `--headless` 验证 `papi.*` 语义，微信屏幕 canvas 绘制 Puerts Basketball-style 标记。这是阶段性验证画面，不代表 Puerts Basketball 最终渲染已还原。"
      : `当前渲染策略是 \`${renderStrategy && renderStrategy.mode ? renderStrategy.mode : "unknown"}\`：${renderStrategy && renderStrategy.purpose ? renderStrategy.purpose : "未声明用途"}`;
  const profileLine = `当前 profile 是 \`${runtimeProfile.name}\`：${runtimeProfile.displayName}；Godot 主场景 \`${runtimeProfile.godotMainScene}\`，业务资源目录 \`${runtimeProfile.resourceSourceDir}\`。`;

  return `# JsBradge 微信小游戏包

这个目录由 \`npm run package:wechat-minigame\` 从 \`godot-js-bridge-demo/build/web\` 生成。

## 包结构

- \`game.js\`：微信小游戏入口，加载 adapter 和 Godot Web runtime。
- \`game.json\`：小游戏基础配置。
- \`project.config.json\`：微信开发者工具项目配置，占位 appid 为 \`touristappid\`。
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

function joinRemoteUrl(baseUrl, assetTarget) {
  return `${baseUrl}/${assetTarget.replace(/\\/g, "/").replace(/^\/+/, "")}`;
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

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`Refusing to access path outside expected directory: ${resolvedChild}`);
  }
}

main();
