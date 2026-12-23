const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {
  inspectPatchedGodotRuntime,
  isGodotDlinkRuntimeJs,
  listGodotWebMiniGamePatchRegistry,
  patchGodotRuntimeJs,
  patchGodotRuntimeAllocHotPaths,
  patchGodotMiniGameShaderSource,
  validateGodotWebMiniGameTemplate,
} = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");

const runtimeSource = [
  "function __godottsxInstantiateWasm(){}",
  "function __godottsxGodotAudioWorkletDisabled(){}",
  "function __godottsxGodotImeInitSkipped(){}",
  "function __godottsxGodotRenderDiag(){}",
  "function __godottsxGodotHasWebGL(){}",
  "function __godottsxCollectWebGLCapabilities(){}",
  "function __godottsxPatchGodotMiniGameShaderSource(){}",
  "function __godottsxReportShaderCompileStatus(){}",
  "function __godottsxReportProgramLinkStatus(){}",
  "function __godottsxPrepareGodotWebGLContextAttributes(){}",
  "function __godottsxAbortGodotFetchResponse(){}",
  "function __godottsxDisplayAlertSkipped(){}",
  "function __godottsxGodotPwaDisabled(){}",
  "function __godottsxSanitizeGodotWebGLContextAttributes(){}",
  "function __godottsxCreateGodotWebGLContext(){}",
  "function __godottsxIsWebGLArrayLikeResult(){}",
  "function __godottsxResolveGodotCanvasTarget(){}",
  "function __godottsxInstallGodotEngineCompat(){}",
  "function __godottsxPreloadGodotMainPack(){}",
  "Chrome/120.0.0.0",
  "godot-webgl-direct-screen-canvas",
].join("\n");

const inspection = inspectPatchedGodotRuntime(runtimeSource);
const registry = listGodotWebMiniGamePatchRegistry();
assert.ok(registry.length >= 20, "Godot Web mini-game patch registry must cover every runtime patch.");
assert.ok(registry.every(entry => entry.id && entry.fn && entry.category), "Every runtime patch must have id/fn/category.");
assert.ok(
  registry.some(entry => entry.fn === "patchGodotWasmEhTags" && entry.category === "side-module-abi-candidate"),
);
assert.equal(registry.some(entry => entry.fn === "patchGodotDlinkImportResolution"), false);
assert.ok(
  registry.some(entry => entry.fn === "patchGodotInstantiateWasm" && entry.category === "platform-required"),
);
assert.ok(
  registry.some(entry => entry.fn === "patchGodotWasmTableSetTypeErrorDetection" && entry.category === "platform-required"),
);
assert.ok(
  registry.some(entry => entry.fn === "patchGodotDylibLoadDiagnostics" && entry.category === "diagnostic-only"),
);
assert.equal(registry.some(entry => entry.category === "forbidden-temporary"), false);
assert.strictEqual(inspection.hasWasmInstantiationPatch, true);
assert.strictEqual(inspection.hasAudioWorkletDisablePatch, true);
assert.strictEqual(inspection.hasImeDomPatch, true);
assert.strictEqual(inspection.hasRenderDiagnosticsPatch, true);
assert.strictEqual(inspection.hasWebGLProbePatch, true);
assert.strictEqual(inspection.hasWebGLCapabilitiesPatch, true);
assert.strictEqual(inspection.hasShaderSourceProfilePatch, true);
assert.strictEqual(inspection.hasShaderCompileDiagnosticsPatch, true);
assert.strictEqual(inspection.hasProgramLinkDiagnosticsPatch, true);
assert.strictEqual(inspection.hasDirectScreenCanvasPatch, true);
assert.strictEqual(inspection.hasFetchAbortPatch, true);
assert.strictEqual(inspection.hasDisplayAlertPatch, true);
assert.strictEqual(inspection.hasPwaDisablePatch, true);
assert.strictEqual(inspection.hasWebGLContextCreationPatch, true);
assert.strictEqual(inspection.hasCanvasTargetResolverPatch, true);
assert.strictEqual(inspection.hasEngineCompatPatch, true);
assert.strictEqual(inspection.hasMainPackPreloadPatch, true);
assert.strictEqual(inspection.hasWechatUserAgentPatch, true);
assert.match(runtimeSource, /__godottsxGodotRenderDiag/);
const diagnosticPatchSource = fs.readFileSync(
  path.join(process.cwd(), "tools/godot-web-minigame-template/godot-web-minigame-template.cjs"),
  "utf8",
);
assert.match(diagnosticPatchSource, /__godottsxCollectWebGLCapabilities/);
assert.match(diagnosticPatchSource, /copyProperty\(source, bridge, "Tag"\)/);
assert.match(diagnosticPatchSource, /copyProperty\(source, bridge, "Exception"\)/);
assert.match(diagnosticPatchSource, /bindWebAssemblyInstantiate\(source, bridge\)/);
assert.doesNotMatch(diagnosticPatchSource, /bindMethod\(source, bridge, "instantiate"\)/);
assert.match(diagnosticPatchSource, /safeRead\(root, "__godottsxInstantiateWasm"\)/);
assert.match(diagnosticPatchSource, /instantiateWasm\(godottsxResponse, imports, null, godottsxWasmUrl\)/);
assert.match(diagnosticPatchSource, /__godottsxInstallGodotWasmEhTags/);
assert.match(diagnosticPatchSource, /__godottsxInstallGodotDlinkAbiAliases/);
assert.doesNotMatch(diagnosticPatchSource, /__godottsxResolveGodotDlinkImport/);
assert.doesNotMatch(diagnosticPatchSource, /__godottsxIsGodotDlinkTlsInitSymbol/);
assert.doesNotMatch(diagnosticPatchSource, /godot-dlink-tls-init-noop-installed/);
assert.match(diagnosticPatchSource, /__godottsxAliasGodotLoadedDylib/);
assert.match(diagnosticPatchSource, /__godottsxResolveGodotDylibName/);
assert.match(diagnosticPatchSource, /godot-dylib-name-resolved/);
assert.match(diagnosticPatchSource, /__godottsxGodotDylibPendingLoads/);
assert.match(diagnosticPatchSource, /__godottsxRememberGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /__godottsxGetGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /__godottsxForgetGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /godot-dylib-load-coalesced/);
assert.match(diagnosticPatchSource, /godot-dlink-undefined-symbol-failed/);
assert.match(diagnosticPatchSource, /__godottsxEmitGodotDlinkUndefinedSymbolFailure/);
assert.match(diagnosticPatchSource, /__godottsxIsGodotWasmTableSetTypeError/);
assert.match(diagnosticPatchSource, /name === "TypeError"/);
assert.match(diagnosticPatchSource, /__godottsxConvertJsFunctionToWasm/);
assert.match(
  diagnosticPatchSource,
  /message\.indexOf\("only support file type \.wasm or \.wasm\.br"\) >= 0/,
  "WeChat WXWebAssembly.Module bytes fallback must be driven by the platform error message.",
);
assert.doesNotMatch(
  diagnosticPatchSource,
  /name === "Error" \|\| name === "TypeError" \|\| !name/,
  "WeChat DevTools can surface WXWebAssembly.Module failures with host-specific error names; wrapper fallback must not reject them by name.",
);
assert.match(diagnosticPatchSource, /__godottsxResolveGodotWasmFunctionWrapperPath/);
assert.match(diagnosticPatchSource, /__godottsxGodotWasmFunctionWrappers/);
assert.match(diagnosticPatchSource, /godot\/godottsx-wasm-function-wrappers\/jsfunc-/);
assert.doesNotMatch(diagnosticPatchSource, /fsManager\.writeFileSync\(filePath, buffer\)/);
assert.doesNotMatch(diagnosticPatchSource, /unknown.*noop/i);
assert.doesNotMatch(diagnosticPatchSource, /return function\s*\(\)\s*\{\s*\}/);
assert.match(
  diagnosticPatchSource,
  /dso&&dso\.exports===\\"loading\\"\)/,
  "Godot duplicate dlopen must detect a pending side-module load before Emscripten asserts.",
);
assert.doesNotMatch(
  diagnosticPatchSource,
  /dso&&dso\.exports===\\"loading\\"&&flags\.loadAsync/,
  "Godot duplicate dlopen can be sync; pending-load coalescing must not be limited to async callers.",
);
assert.match(diagnosticPatchSource, /var godottsxLoadDylibsPromise=loadDylibs\(\)/);
assert.match(
  diagnosticPatchSource,
  /return godottsxLoadDylibsPromise\.then\(\(\)=>wasmExports\)/,
  "Godot runtime creation must wait for Emscripten side modules before game/native extension startup.",
);
assert.match(
  diagnosticPatchSource,
  /libName=__godottsxResolveGodotDylibName\(libName,dynamicLibraries,LDSO\)/,
  "Godot dlopen() must resolve bare GDExtension wasm names before Emscripten tries external sync loading.",
);
assert.match(diagnosticPatchSource, /__godottsxInitGodotModule\(module, moduleArg, config, startOptions\)/);
assert.match(diagnosticPatchSource, /module\.initConfig\(runtimeConfig\)/);
assert.match(diagnosticPatchSource, /module\.initFS\(persistentPaths\)/);
assert.match(diagnosticPatchSource, /resolveGodotCanvas\(config, startOptions\)/);
assert.match(diagnosticPatchSource, /gameGlobal\.__godottsxGodotCanvas/);
assert.match(diagnosticPatchSource, /new WebAssembly\.Tag\(\{ parameters: \["i32"\], results: \[\] \}\)/);
assert.match(diagnosticPatchSource, /wasmImports\.__wasm_longjmp = mainExports\.emscripten_longjmp/);
assert.match(diagnosticPatchSource, /MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_VERTEX_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_TEXTURE_IMAGE_UNITS/);
assert.match(diagnosticPatchSource, /__godottsxReportProgramLinkStatus/);
assert.match(diagnosticPatchSource, /__godottsxReportShaderCompileStatus/);
assert.match(diagnosticPatchSource, /godot-webgl-shader-compile-failed/);
assert.match(diagnosticPatchSource, /godot-webgl-program-link-failed/);
assert.match(diagnosticPatchSource, /__godottsxExtractShaderSourceSnippets/);
assert.match(diagnosticPatchSource, /__godottsxPatchGodotMiniGameShaderSource/);
assert.match(diagnosticPatchSource, /typeof ctx\.destination\.channelCount==="number"/);
assert.match(diagnosticPatchSource, /GodotAudio\.ctx&&GodotAudio\.ctx\.sampleRate/);
assert.match(
  diagnosticPatchSource,
  /executable \+ "\.side\.wasm"/,
  "EngineCompat must load Godot's official dlink side module before GodotTSX GDExtension side modules.",
);

const webRuntimePath = path.join(process.cwd(), "godot-js-bridge-demo/build/web/index.js");
if (fs.existsSync(webRuntimePath)) {
  const rawWebRuntime = fs.readFileSync(webRuntimePath, "utf8");
  const isDlinkWebRuntime = isGodotDlinkRuntimeJs(rawWebRuntime);
  const patchedWebRuntime = patchGodotRuntimeJs(rawWebRuntime);
  assert.match(patchedWebRuntime, /;__godottsxCollectWebGLCapabilities\(/);
  assert.match(patchedWebRuntime, /__godottsxReportShaderCompileStatus\(GLctx,godottsxShader,godottsxShaderId\)/);
  assert.match(patchedWebRuntime, /__godottsxReportProgramLinkStatus\(GLctx,program,godottsxProgramId\)/);
  assert.match(patchedWebRuntime, /source=__godottsxPatchGodotMiniGameShaderSource\(source\)/);
  assert.match(patchedWebRuntime, /__godottsxRememberShaderSource\(GL\.shaders\[shader\],shader,source\)/);
  assert.match(patchedWebRuntime, /MAX_FRAGMENT_UNIFORM_VECTORS/);
  assert.match(patchedWebRuntime, /__godottsxDisplayAlertSkipped\(GodotRuntime\.parseString\(p_text\)\)/);
  assert.doesNotMatch(patchedWebRuntime, /window\.alert\(GodotRuntime\.parseString\(p_text\)\)/);
  assert.match(patchedWebRuntime, /function _godot_js_pwa_cb\(p_update_cb\)\{__godottsxGodotPwaDisabled\("callback"\)\}/);
  assert.match(patchedWebRuntime, /function _godot_js_pwa_update\(\)\{__godottsxGodotPwaDisabled\("update"\);return 1\}/);
  assert.match(patchedWebRuntime, /__godottsxSanitizeGodotWebGLContextAttributes\(contextAttributes\)/);
  assert.match(patchedWebRuntime, /__godottsxCreateGodotWebGLContext\(GL,canvas,contextAttributes\)/);
  assert.match(patchedWebRuntime, /__godottsxResolveGodotCanvasTarget\(target,maybeCStringToJsString,specialHTMLTargets\)/);
  assert.match(patchedWebRuntime, /__godottsxInstallGodotEngineCompat/);
  assert.match(patchedWebRuntime, /__godottsxPreloadGodotMainPack/);
  assert.match(
    patchedWebRuntime,
    /__godottsxInstantiateWasm\(r, imports, onSuccess, loadPath \+ '\.wasm'\)/,
    "Godot main wasm must instantiate through the mini-game path-aware host hook.",
  );
  assert.equal(
    (patchedWebRuntime.match(/function __godottsxCanUseEmscriptenInstantiateStreaming\(/g) || []).length,
    1,
    "Patched Godot runtime must define the Emscripten streaming probe exactly once, not only reference it.",
  );
  assert.match(
    patchedWebRuntime,
    /__godottsxCanUseEmscriptenInstantiateStreaming\(\)/,
    "Patched Godot instantiateAsync must call the guarded streaming probe.",
  );
  assert.doesNotMatch(
    patchedWebRuntime,
    /'instantiateWasm': function \(imports, onSuccess\) \{\s*function done\(result\) \{\s*onSuccess\(result\['instance'\], result\['module'\]\);\s*\}\s*if \(typeof \(WebAssembly\.instantiateStreaming\) !== 'undefined'\)/m,
    "Godot main wasm must not enter Emscripten streaming/ArrayBuffer before the mini-game host hook.",
  );
  assert.match(patchedWebRuntime, /copyProperty\(source, bridge, "Tag"\)/);
  assert.match(patchedWebRuntime, /copyProperty\(source, bridge, "Exception"\)/);
  assert.match(patchedWebRuntime, /bindWebAssemblyInstantiate\(source, bridge\)/);
  assert.doesNotMatch(patchedWebRuntime, /bindMethod\(source, bridge, "instantiate"\)/);
  assert.match(patchedWebRuntime, /safeRead\(root, "__godottsxInstantiateWasm"\)/);
  assert.match(patchedWebRuntime, /instantiateWasm\(godottsxResponse, imports, null, godottsxWasmUrl\)/);
  if (isDlinkWebRuntime) {
    assert.doesNotMatch(patchedWebRuntime, /__godottsxInstallGodotWasmEhTags\(wasmImports\);LDSO\.init\(\);loadDylibs\(\);updateMemoryViews\(\)/);
    assert.match(patchedWebRuntime, /__godottsxInstallGodotDlinkAbiAliases\(wasmImports,origExports\);updateGOT\(origExports\)/);
    assert.doesNotMatch(patchedWebRuntime, /__godottsxResolveGodotDlinkImport\(prop,wasmImports\)/);
    assert.doesNotMatch(patchedWebRuntime, /__godottsxIsGodotDlinkTlsInitSymbol/);
    assert.doesNotMatch(patchedWebRuntime, /godot-dlink-tls-init-noop-installed/);
    assert.match(patchedWebRuntime, /__godottsxResolveGodotDylibName\(libName,dynamicLibraries,LDSO\)/);
    assert.match(patchedWebRuntime, /godot-dylib-name-resolved/);
    assert.match(patchedWebRuntime, /__godottsxGodotDylibPendingLoads/);
    assert.match(patchedWebRuntime, /__godottsxRememberGodotDylibPendingLoad/);
    assert.match(patchedWebRuntime, /__godottsxGetGodotDylibPendingLoad/);
    assert.match(patchedWebRuntime, /__godottsxForgetGodotDylibPendingLoad/);
    assert.match(patchedWebRuntime, /godot-dylib-load-coalesced/);
    assert.match(
      patchedWebRuntime,
      /dso&&dso\.exports==="loading"\)/,
      "Patched runtime must detect the first pending GDExtension side-module load before aborting.",
    );
    assert.doesNotMatch(
      patchedWebRuntime,
      /dso&&dso\.exports==="loading"&&flags\.loadAsync/,
      "Patched runtime must also cover Godot's synchronous dlopen path.",
    );
    assert.match(patchedWebRuntime, /var godottsxLoadDylibsPromise=loadDylibs\(\)/);
    assert.match(
      patchedWebRuntime,
      /return godottsxLoadDylibsPromise\.then\(\(\)=>wasmExports\)/,
      "Patched runtime must await side-module loading before resolving Godot startup.",
    );
    assert.match(patchedWebRuntime, /new WebAssembly\.Tag\(\{ parameters: \["i32"\], results: \[\] \}\)/);
    assert.match(patchedWebRuntime, /wasmImports\.__wasm_longjmp = mainExports\.emscripten_longjmp/);
    assert.match(patchedWebRuntime, /godot-dlink-abi-alias-installed/);
    assert.match(patchedWebRuntime, /__godottsxAliasGodotLoadedDylib\(LDSO,lib\)/);
    assert.match(patchedWebRuntime, /godot-dylib-name-alias-installed/);
    assert.match(patchedWebRuntime, /godot-dylib-load-started/);
    assert.match(patchedWebRuntime, /godot-dylib-load-passed/);
    assert.match(patchedWebRuntime, /godot-dylib-load-failed/);
    assert.match(patchedWebRuntime, /godot-dlink-undefined-symbol-failed/);
    assert.match(patchedWebRuntime, /__godottsxIsGodotWasmTableSetTypeError\(err\)/);
    assert.match(patchedWebRuntime, /__godottsxConvertJsFunctionToWasm\(func,sig,bytes\)/);
    assert.match(patchedWebRuntime, /__godottsxResolveGodotWasmFunctionWrapperPath\(sig,bytes\)/);
    assert.match(patchedWebRuntime, /__godottsxGodotWasmFunctionWrappers/);
    assert.doesNotMatch(patchedWebRuntime, /if\(!\(err instanceof TypeError\)\)\{throw err\}/);
    assert.doesNotMatch(patchedWebRuntime, /var module=new WebAssembly\.Module\(bytes\);var instance=new WebAssembly\.Instance\(module,\{e:\{f:func\}\}\)/);
    assert.match(
      patchedWebRuntime,
      /__godottsxEmitGodotDlinkUndefinedSymbolFailure\(symName,value&&value\.sig,dynamicLibraries&&dynamicLibraries\.length\?dynamicLibraries\.join\(","\):"",godottsxError\)/,
    );
    assert.match(patchedWebRuntime, /finally\{removeRunDependency\("loadDylibs"\)\}/);
  } else {
    assert.match(
      patchedWebRuntime,
      /Module\.__godottsxStaticWasmExports=wasmExports/,
      "Static single-WASM runtime must publish Module.__godottsxStaticWasmExports in receiveInstance.",
    );
  }
  assert.match(patchedWebRuntime, /__godottsxInitGodotModule\(module, moduleArg, config, startOptions\)/);
  assert.match(patchedWebRuntime, /module\.initConfig\(runtimeConfig\)/);
  assert.match(patchedWebRuntime, /module\.initFS\(persistentPaths\)/);
  assert.match(patchedWebRuntime, /resolveGodotCanvas\(config, startOptions\)/);
  assert.match(patchedWebRuntime, /gameGlobal\.__godottsxGodotCanvas/);
  assert.match(patchedWebRuntime, /executable \+ "\.side\.wasm"/);
  assert.match(patchedWebRuntime, /root\.Engine = GodotEngineCompat/);
  const patchedWebInspection = inspectPatchedGodotRuntime(patchedWebRuntime);
  assert.strictEqual(patchedWebInspection.preloaderStreamErrorPatchRequired, false);
  assert.strictEqual(patchedWebInspection.hasPreloaderStreamErrorPatch, true);
  assert.match(patchedWebRuntime, /__godottsxReportGodotPreloaderStreamError\(error\)/);
  assert.doesNotMatch(
    patchedWebRuntime,
    /onloadprogress\(reader, controller\)\.then\(function \(\) \{\s*controller\.close\(\);\s*\}\);/m,
  );
  assert.match(patchedWebRuntime, /typeof ctx\.destination\.channelCount==="number"/);
  assert.match(patchedWebRuntime, /GodotAudio\.ctx&&GodotAudio\.ctx\.sampleRate/);
  assert.match(patchedWebRuntime, /typeof AudioWorkletNode!=="undefined"&&typeof wx==="undefined"&&typeof tt==="undefined"/);
  assert.match(patchedWebRuntime, /GodotAudio\.ctx\.currentTime-this\._sourceStartTime/);
}

const sceneShaderSource = [
  "#version 300 es",
  "#define MAX_LIGHT_DATA_STRUCTS 64",
  "#define MAX_FORWARD_LIGHTS 8",
  "#define MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS 4",
  "#define MAX_GLOBAL_SHADER_UNIFORMS 256",
  "uniform OmniLightData { LightData omni_lights[MAX_LIGHT_DATA_STRUCTS]; };",
  "uniform uint omni_light_indices[MAX_FORWARD_LIGHTS];",
  "uniform DirectionalLights { DirectionalLightData directional_lights[MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS]; };",
  "void main(){}",
].join("\n");
const patchedSceneShaderSource = patchGodotMiniGameShaderSource(sceneShaderSource);
assert.match(patchedSceneShaderSource, /#define MAX_LIGHT_DATA_STRUCTS 1/);
assert.match(patchedSceneShaderSource, /#define MAX_FORWARD_LIGHTS 1/);
assert.match(patchedSceneShaderSource, /#define MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS 4/);
assert.match(patchedSceneShaderSource, /#define MAX_GLOBAL_SHADER_UNIFORMS 8/);

const canvasShaderSource = [
  "#version 300 es",
  "#define MAX_LIGHTS 256",
  "#define MAX_GLOBAL_SHADER_UNIFORMS 256",
  "uniform CanvasData { mat4 canvas_transform; };",
  "uniform LightData { Light light_array[MAX_LIGHTS]; };",
  "uniform sampler2D atlas_texture;",
  "void main(){}",
].join("\n");
const patchedCanvasShaderSource = patchGodotMiniGameShaderSource(canvasShaderSource);
assert.match(patchedCanvasShaderSource, /#define MAX_LIGHTS 1/);
assert.match(patchedCanvasShaderSource, /#define MAX_GLOBAL_SHADER_UNIFORMS 8/);
assert.strictEqual(patchGodotMiniGameShaderSource("void main(){}"), "void main(){}");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-template-"));
const runtimePath = path.join(tmpDir, "index.js");
fs.writeFileSync(runtimePath, runtimeSource, "utf8");
const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: runtimePath,
  expectedGodotVersion: "4.6.2",
});
assert.strictEqual(report.status, "passed");
assert.strictEqual(report.godotVersion, "4.6.2");
assert.strictEqual(report.disabledFeatures.audioWorklet, true);
assert.strictEqual(report.disabledFeatures.imeDom, true);
assert.strictEqual(report.disabledFeatures.displayAlert, true);
assert.strictEqual(report.disabledFeatures.pwa, true);
assert.strictEqual(report.renderer.webglProbePatch, true);
assert.strictEqual(report.renderer.webglContextCreationPatch, true);
assert.strictEqual(report.renderer.canvasTargetResolverPatch, true);
assert.strictEqual(report.renderer.webglCapabilitiesPatch, true);
assert.strictEqual(report.renderer.shaderSourceProfilePatch, true);
assert.strictEqual(report.renderer.shaderCompileDiagnosticsPatch, true);
assert.strictEqual(report.renderer.programLinkDiagnosticsPatch, true);
assert.strictEqual(report.renderer.directScreenCanvasPatch, true);
assert.strictEqual(report.runtimeApi.engineCompatPatch, true);
assert.strictEqual(report.runtimeApi.mainPackPreloadPatch, true);
assert.strictEqual(report.preloader.streamErrorPatchRequired, false);
assert.strictEqual(report.preloader.streamErrorPatch, false);

const legacyPreloaderWithoutHookRuntimePath = path.join(tmpDir, "legacy-preloader-without-hook.js");
fs.writeFileSync(
  legacyPreloaderWithoutHookRuntimePath,
  [
    runtimeSource,
    "function onloadprogress(reader, controller) {}",
    "onloadprogress(reader, controller).then(function () {",
    "  controller.close();",
    "});",
  ].join("\n"),
  "utf8",
);
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: legacyPreloaderWithoutHookRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /preloaderStreamErrorPatch/,
);

assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: path.join(tmpDir, "missing.js"),
    expectedGodotVersion: "4.6.2",
  }),
  /Missing Godot runtime JS/,
);

const runtimeWithoutFetchAbort = runtimeSource
  .replace("function __godottsxAbortGodotFetchResponse(){}\n", "")
  .concat("\nfunction __godottsxPathBasedInstantiate(){}");
const missingFetchAbortRuntimePath = path.join(tmpDir, "missing-fetch-abort.js");
fs.writeFileSync(missingFetchAbortRuntimePath, runtimeWithoutFetchAbort, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingFetchAbortRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /fetchAbortPatch/,
);

const runtimeWithoutWebGLProbe = runtimeSource.replace("function __godottsxGodotHasWebGL(){}\n", "");
const missingWebGLProbeRuntimePath = path.join(tmpDir, "missing-webgl-probe.js");
fs.writeFileSync(missingWebGLProbeRuntimePath, runtimeWithoutWebGLProbe, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingWebGLProbeRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /webglProbePatch/,
);

const runtimeWithoutWebGLCapabilities = runtimeSource.replace("function __godottsxCollectWebGLCapabilities(){}\n", "");
const missingWebGLCapabilitiesRuntimePath = path.join(tmpDir, "missing-webgl-capabilities.js");
fs.writeFileSync(missingWebGLCapabilitiesRuntimePath, runtimeWithoutWebGLCapabilities, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingWebGLCapabilitiesRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /webglCapabilitiesPatch/,
);

const runtimeWithoutShaderSourceProfile = runtimeSource.replace("function __godottsxPatchGodotMiniGameShaderSource(){}\n", "");
const missingShaderSourceProfileRuntimePath = path.join(tmpDir, "missing-shader-source-profile.js");
fs.writeFileSync(missingShaderSourceProfileRuntimePath, runtimeWithoutShaderSourceProfile, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingShaderSourceProfileRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /shaderSourceProfilePatch/,
);

const runtimeWithoutProgramLinkDiagnostics = runtimeSource.replace("function __godottsxReportProgramLinkStatus(){}\n", "");
const missingProgramLinkDiagnosticsRuntimePath = path.join(tmpDir, "missing-program-link-diagnostics.js");
fs.writeFileSync(missingProgramLinkDiagnosticsRuntimePath, runtimeWithoutProgramLinkDiagnostics, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingProgramLinkDiagnosticsRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /programLinkDiagnosticsPatch/,
);

const sharedBinaryIo = require("../mini-game-host/shared-sdk/minigame-binary-io.js");
const adapterSource = fs.readFileSync(
  path.join(process.cwd(), "wechat-host/wechat-godot-adapter.js"),
  "utf8",
);
const audioSandbox = {
  require(request) {
    if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
      return sharedBinaryIo;
    }
    throw new Error(`Unexpected require in audio sandbox: ${request}`);
  },
  AudioContext: undefined,
  webkitAudioContext: undefined,
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Int32Array,
  Uint8Array,
  Float32Array,
  ArrayBuffer,
  DataView,
  Map,
  Set,
  WeakMap,
  Promise,
  Math,
  Date,
  Object,
  JSON,
  Error,
  TypeError,
  wx: {
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2, platform: "android" }),
    onTouchStart: () => {},
    onTouchMove: () => {},
    onTouchEnd: () => {},
    onTouchCancel: () => {},
    onShow: () => {},
    onHide: () => {},
    createCanvas: () => ({ width: 390, height: 844, getContext: () => null, addEventListener: () => {}, removeEventListener: () => {} }),
  },
};
audioSandbox.globalThis = audioSandbox;
audioSandbox.window = audioSandbox;
audioSandbox.self = audioSandbox;
vm.runInNewContext(adapterSource, audioSandbox, { filename: "wechat-godot-adapter.js" });
const miniAudioCtx = new audioSandbox.AudioContext();
assert.strictEqual(miniAudioCtx.destination.channelCount, 2);
assert.strictEqual(miniAudioCtx.sampleRate, 44100);
assert.strictEqual(
  miniAudioCtx.createGain().connect(miniAudioCtx.createGain()).connect(miniAudioCtx.destination),
  miniAudioCtx.destination,
);
assert.strictEqual(miniAudioCtx.createBuffer(2, 16, 44100).getChannelData(0).length, 16);
assert.strictEqual(typeof miniAudioCtx.createBufferSource().start, "function");

const rawConnections = [];
let gainSeq = 0;
let rawStarted = 0;
const rawWxDest = { id: "raw-dest" };
const makeRawGain = id => ({
  id,
  gain: { value: 1 },
  connect(target) {
    rawConnections.push([id, target && target.id]);
    return undefined;
  },
  disconnect() {},
});
const rawChannelData = new Float32Array(8);
const rawWxCtx = {
  sampleRate: 48000,
  state: "suspended",
  currentTime: 1.25,
  destination: rawWxDest,
  createGain: () => makeRawGain(`gain-${++gainSeq}`),
  createBuffer: (ch, len, rate) => ({
    numberOfChannels: ch,
    length: len,
    sampleRate: rate,
    getChannelData: () => rawChannelData,
  }),
  createBufferSource: () => ({
    id: "raw-src",
    buffer: null,
    playbackRate: { value: 1 },
    connect(target) {
      rawConnections.push(["raw-src", target && target.id]);
      return undefined;
    },
    start() {
      rawStarted += 1;
    },
    stop() {},
  }),
};
const realAudioSandbox = {
  require(request) {
    if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
      return sharedBinaryIo;
    }
    throw new Error(`Unexpected require in realAudioSandbox: ${request}`);
  },
  AudioContext: undefined,
  webkitAudioContext: undefined,
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Int32Array,
  Uint8Array,
  Float32Array,
  ArrayBuffer,
  DataView,
  Map,
  Set,
  WeakMap,
  Promise,
  Math,
  Date,
  Object,
  JSON,
  Error,
  TypeError,
  Proxy,
  wx: {
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2, platform: "android" }),
    onTouchStart: () => {},
    onTouchMove: () => {},
    onTouchEnd: () => {},
    onTouchCancel: () => {},
    onShow: () => {},
    onHide: () => {},
    createCanvas: () => ({ width: 390, height: 844, getContext: () => null, addEventListener: () => {}, removeEventListener: () => {} }),
    createWebAudioContext: () => rawWxCtx,
  },
};
realAudioSandbox.globalThis = realAudioSandbox;
realAudioSandbox.window = realAudioSandbox;
realAudioSandbox.self = realAudioSandbox;
vm.runInNewContext(adapterSource, realAudioSandbox, { filename: "wechat-godot-adapter.js" });
const wxAudioCtx = new realAudioSandbox.AudioContext();
assert.strictEqual(wxAudioCtx.sampleRate, 48000);
assert.strictEqual(wxAudioCtx.destination.channelCount, 2);
const gainA = wxAudioCtx.createGain();
const gainB = wxAudioCtx.createGain();
assert.strictEqual(gainA.connect(gainB).connect(wxAudioCtx.destination), wxAudioCtx.destination);
assert.deepStrictEqual(rawConnections, [["gain-1", "gain-2"], ["gain-2", "raw-dest"]]);
const wxBuf = wxAudioCtx.createBuffer(2, 8, 48000);
wxBuf.copyToChannel(new Float32Array([0.5, -0.25]), 0, 1);
assert.strictEqual(rawChannelData[1], 0.5);
assert.strictEqual(rawChannelData[2], -0.25);
const wxSrc = wxAudioCtx.createBufferSource();
wxSrc.buffer = wxBuf;
wxSrc.start(0, 0);
assert.strictEqual(rawStarted, 1);

assert.ok(
  registry.some(entry => entry.fn === "patchGodotRuntimeAllocHotPaths" && entry.category === "godot-template-candidate"),
);
const allocHotPathStub = [
  'function checkWasiClock(c){return c>=0&&c<=3}',
  'function bigintToI53Checked(v){return Number(v)}',
  'var nowIsMonotonic=1;function _emscripten_get_now(){return 1234.567}function _emscripten_date_now(){return 1000}',
  'var HEAPU8=new Uint8Array(4096);var HEAPU32=new Uint32Array(HEAPU8.buffer);var HEAP64=new BigInt64Array(HEAPU8.buffer);',
  'function _clock_time_get(clk_id,ignored_precision,ptime){ignored_precision=bigintToI53Checked(ignored_precision);if(!checkWasiClock(clk_id)){return 28}var now;if(clk_id===0){now=_emscripten_date_now()}else if(nowIsMonotonic){now=_emscripten_get_now()}else{return 52}var nsec=Math.round(now*1e3*1e3);HEAP64[ptime>>3]=BigInt(nsec);return 0}',
  'var IDHandler={_last_id:0,_references:{},get:function(p_id){return IDHandler._references[p_id]},add:function(p_data){const id=++IDHandler._last_id;IDHandler._references[id]=p_data;return id},remove:function(p_id){delete IDHandler._references[p_id]}};',
  'var GodotRuntime={error:function(){},parseString:function(p){globalThis.__parsedStrings.push(p);var s="";for(var i=p;HEAPU8[i];i++)s+=String.fromCharCode(HEAPU8[i]);return s},get_func:function(f){return globalThis.__fnTable[f]},getHeapValue:function(p){return HEAPU32[p>>>2]},setHeapValue:function(p,v,t){HEAPU32[p>>>2]=v|0}};',
  'var GodotJSWrapper={proxies:new Map(),cb_ret:null,MyProxy:function(val){const id=IDHandler.add(this);GodotJSWrapper.proxies.set(val,id);let refs=1;this.ref=function(){refs++};this.unref=function(){refs--;if(refs===0){IDHandler.remove(id);GodotJSWrapper.proxies.delete(val)}};this.get_val=function(){return val};this.get_id=function(){return id}},get_proxied:function(val){const id=GodotJSWrapper.proxies.get(val);if(id===undefined){const proxy=new GodotJSWrapper.MyProxy(val);return proxy.get_id()}IDHandler.get(id).ref();return id},get_proxied_value:function(id){const proxy=IDHandler.get(id);if(proxy===undefined){return undefined}return proxy.get_val()},variant2js:function(type,val){return type===4?GodotRuntime.parseString(GodotRuntime.getHeapValue(val,"*")):null},js2variant:function(p_val,p_exchange){if(p_val===undefined||p_val===null)return 0;const id=GodotJSWrapper.get_proxied(p_val);GodotRuntime.setHeapValue(p_exchange,id,"i64");return 24},isBuffer:function(obj){return obj instanceof ArrayBuffer||ArrayBuffer.isView(obj)}};',
  'function _godot_js_wrapper_interface_get(p_name){const name=GodotRuntime.parseString(p_name);if(typeof window[name]!=="undefined"){return GodotJSWrapper.get_proxied(window[name])}return 0}',
  'function _godot_js_wrapper_object_call(p_id,p_method,p_args,p_argc,p_convert_callback,p_exchange,p_lock,p_free_lock_callback){const obj=GodotJSWrapper.get_proxied_value(p_id);if(obj===undefined){return-1}const method=GodotRuntime.parseString(p_method);const convert=GodotRuntime.get_func(p_convert_callback);const freeLock=GodotRuntime.get_func(p_free_lock_callback);const args=new Array(p_argc);for(let i=0;i<p_argc;i++){const type=convert(p_args,i,p_exchange,p_lock);const lock=GodotRuntime.getHeapValue(p_lock,"*");args[i]=GodotJSWrapper.variant2js(type,p_exchange);if(lock){freeLock(p_lock,type)}}try{const res=obj[method](...args);return GodotJSWrapper.js2variant(res,p_exchange)}catch(e){GodotRuntime.error(e);return-1}}',
  'function _godot_js_wrapper_object_get(p_id,p_exchange,p_prop){const obj=GodotJSWrapper.get_proxied_value(p_id);if(obj===undefined){return 0}if(p_prop){const prop=GodotRuntime.parseString(p_prop);try{return GodotJSWrapper.js2variant(obj[prop],p_exchange)}catch(e){return 0}}return 0}',
  'function writeCstr(ptr,str){for(var i=0;i<str.length;i++)HEAPU8[ptr+i]=str.charCodeAt(i);HEAPU8[ptr+str.length]=0}',
].join("\n");
const patchedHotSource = patchGodotRuntimeAllocHotPaths(allocHotPathStub);
assert.match(patchedHotSource, /__godottsxRuntimeAllocHotPathsPatched/);
assert.doesNotMatch(patchedHotSource, /BigInt\(nsec\)/);
assert.ok(patchedHotSource.includes("_references:new Map()"));
assert.ok(patchedHotSource.includes("GodotJSWrapper.MyProxy.prototype="));
const hotSandbox = {
  Uint8Array,
  Uint32Array,
  BigInt64Array,
  Map,
  Set,
  WeakMap,
  Math,
  Array,
  ArrayBuffer,
  String,
  Boolean,
  Number,
  Proxy,
  Promise,
  console,
  __parsedStrings: [],
  __receivedEvents: [],
  __fastUpdates: 0,
  __freedLocks: 0,
  __canSkipPhysics: true,
  __godottsxCanSkipPhysicsUpdate: () => hotSandbox.__canSkipPhysics,
  __godottsxFastUpdateMeta: {
    handleBytes: Uint8Array.from('"handle":"h-1"', c => c.charCodeAt(0)),
    dispatch: () => {
      hotSandbox.__fastUpdates += 1;
      return true;
    },
  },
  __godottsxReceiveGodotEvent: ev => {
    hotSandbox.__receivedEvents.push(ev);
  },
  __fnTable: {
    1: (pArgs, idx, pExchange, pLock) => {
      hotSandbox.HEAPU32[pLock >>> 2] = 77;
      return 4;
    },
    2: () => {
      hotSandbox.__freedLocks += 1;
    },
  },
};
hotSandbox.window = hotSandbox;
hotSandbox.globalThis = hotSandbox;
hotSandbox.self = hotSandbox;
vm.runInNewContext(
  patchedHotSource,
  hotSandbox,
  { filename: "alloc-hot-path-stub.js" },
);
assert.strictEqual(hotSandbox._clock_time_get(1, 0, 16), 0);
const expectedNs = Math.round(1234.567 * 1e6);
assert.strictEqual(hotSandbox.HEAPU32[4], expectedNs >>> 0);
assert.strictEqual(hotSandbox.HEAPU32[5], Math.floor(expectedNs / 4294967296) >>> 0);
assert.ok(hotSandbox.IDHandler._references instanceof Map);
hotSandbox.writeCstr(64, "window");
const winId = hotSandbox._godot_js_wrapper_interface_get(64);
assert.ok(winId > 0);
assert.strictEqual(hotSandbox.__parsedStrings.length, 0, "window lookup must skip UTF8 string decoding");
assert.strictEqual(hotSandbox.IDHandler.get(winId)._refs, 2, "window proxy must stay pinned across ref/unref");
hotSandbox.IDHandler.get(winId).unref();
assert.strictEqual(hotSandbox.IDHandler.get(winId)._refs, 1);

hotSandbox.writeCstr(128, "__godottsxReceiveGodotEvent");
assert.strictEqual(hotSandbox._godot_js_wrapper_object_get(winId, 512, 128), 24);
assert.strictEqual(hotSandbox.__parsedStrings.length, 0, "__godottsxReceiveGodotEvent get must skip UTF8 string decoding");
const recvProxyId = hotSandbox.HEAPU32[512 >>> 2];
assert.ok(recvProxyId > 0);
assert.strictEqual(hotSandbox.IDHandler.get(recvProxyId)._refs, 2, "__godottsxReceiveGodotEvent proxy must stay pinned across ref/unref");
hotSandbox.writeCstr(256, '{"type":"godot.behaviour.physics_update","payload":{"handle":"h-1"}}');
hotSandbox.HEAPU32[512 >>> 2] = 256;
assert.strictEqual(hotSandbox._godot_js_wrapper_object_call(winId, 128, 0, 1, 1, 512, 520, 2), 0);
assert.strictEqual(hotSandbox.__parsedStrings.length, 0);
assert.strictEqual(hotSandbox.__receivedEvents.length, 0);
assert.strictEqual(hotSandbox.__freedLocks, 1);

hotSandbox.writeCstr(256, '{"type":"godot.behaviour.update","payload":{"handle":"h-1"}}');
assert.strictEqual(hotSandbox._godot_js_wrapper_object_call(winId, 128, 0, 1, 1, 512, 520, 2), 0);
assert.strictEqual(hotSandbox.__parsedStrings.length, 0);
assert.strictEqual(hotSandbox.__fastUpdates, 1);
assert.strictEqual(hotSandbox.__freedLocks, 2);

hotSandbox.writeCstr(256, '{"type":"godot.behaviour.start","payload":{"handle":"h-1"}}');
assert.strictEqual(hotSandbox._godot_js_wrapper_object_call(winId, 128, 0, 1, 1, 512, 520, 2), 0);
assert.strictEqual(hotSandbox.__receivedEvents.length, 1);
assert.strictEqual(hotSandbox.__freedLocks, 3);

const {
  REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  REQUIRED_FAST_TYPED_ABI_EXPORTS,
  REQUIRED_TYPED_ABI_EXPORTS,
  STATIC_TEMPLATE_ZIP_BY_PROFILE,
  WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS,
  WEB_MINIGAME_PROFILE_FLAGS,
  WEB_MINIGAME_STATIC_SCONS_FLAGS,
  assertWasmColocatedReleaseContract,
  assertWasmMiniGameFeatureCompat,
  ensureWebEmscriptenClockPatch,
  mergeSconsFlags,
  resolveBuildProfile,
  validateStaticTemplateZip,
} = require("../tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs");
assert.strictEqual(resolveBuildProfile(["--profile=2d-ultra"]), "2d-ultra");
assert.match(STATIC_TEMPLATE_ZIP_BY_PROFILE["2d-ultra"], /web_nothreads_release_2d_ultra\.zip$/);
const merged2dUltraFlags = mergeSconsFlags(
  WEB_MINIGAME_STATIC_SCONS_FLAGS,
  WEB_MINIGAME_PROFILE_FLAGS["2d-ultra"],
);
for (const expectedFlag of [
  "disable_3d=yes",
  "disable_physics_2d=yes",
  "module_text_server_fb_enabled=no",
  "module_basis_universal_enabled=no",
  "deprecated=no",
  "brotli=no",
]) {
  assert.ok(merged2dUltraFlags.includes(expectedFlag), `2d-ultra SCons 参数缺少 ${expectedFlag}`);
}
assert.strictEqual(
  merged2dUltraFlags.includes("module_text_server_fb_enabled=yes"),
  false,
  "2d-ultra 合并后的 SCons 参数不得保留冲突的 module_text_server_fb_enabled=yes。",
);
assert.ok(Array.isArray(WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS) && WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS.includes("--mvp-features"));
assert.strictEqual(WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS.includes("--all-features"), false);
const builderScriptSource = fs.readFileSync(
  path.join(process.cwd(), "tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs"),
  "utf8",
);
assert.strictEqual(
  builderScriptSource.includes('"--all-features"'),
  false,
  "Web 导出模板构建器禁止向 wasm-opt 传入 --all-features。",
);
// 合法 MVP Wasm 模块：Type[0] = () -> i32
const validMinimalWasm = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7f,
]);
assert.strictEqual(assertWasmMiniGameFeatureCompat(validMinimalWasm, "valid-minimal").typeCount, 1);
// 含 0x64 (ref $typeidx / 旧 V8 stringref) 的 Wasm 模块必须被拒绝
const gcRefWasm = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x06, 0x01, 0x60, 0x01, 0x64, 0x00, 0x00,
]);
assert.throws(
  () => assertWasmMiniGameFeatureCompat(gcRefWasm, "gc-ref-wasm"),
  /stringref|0x64/,
);
const fakeGodotSrcDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-clock-patch-"));
try {
  const osUnixDir = path.join(fakeGodotSrcDir, "drivers", "unix");
  fs.mkdirSync(osUnixDir, { recursive: true });
  const osUnixFixture = path.join(osUnixDir, "os_unix.cpp");
  fs.writeFileSync(osUnixFixture, [
    "/// Clock Setup function (used by get_ticks_usec)",
    "static uint64_t _clock_start = 0;",
    "#if defined(__APPLE__)",
    "static double _clock_scale = 0;",
    "static void _setup_clock() {",
    "\t_clock_scale = 1.0;",
    "\t_clock_start = mach_absolute_time() * _clock_scale;",
    "}",
    "#else",
    "#if defined(CLOCK_MONOTONIC_RAW) && !defined(WEB_ENABLED)",
    "#define GODOT_CLOCK CLOCK_MONOTONIC_RAW",
    "#endif",
    "#endif",
    "uint64_t OS_Unix::get_ticks_usec() const {",
    "#if defined(__APPLE__)",
    "\tuint64_t longtime = mach_absolute_time() * _clock_scale;",
    "#else",
    "\t// Unchecked return. Static analyzers might complain.",
    "\tstruct timespec tv_now = { 0, 0 };",
    "#endif",
    "\treturn longtime - _clock_start;",
    "}",
    "",
  ].join("\n"), "utf8");
  assert.strictEqual(ensureWebEmscriptenClockPatch(fakeGodotSrcDir), true);
  const patchedOsUnix = fs.readFileSync(osUnixFixture, "utf8");
  assert.match(patchedOsUnix, /GODOTTSX_WEB_EMSCRIPTEN_CLOCK_PATCH/);
  assert.match(patchedOsUnix, /#include <emscripten\/emscripten\.h>/);
  assert.match(patchedOsUnix, /_web_clock_start_ms = emscripten_get_now\(\)/);
  assert.match(patchedOsUnix, /uint64_t longtime = _clock_start \+ \(elapsed_ms > 0\.0 \?/);
  assert.strictEqual(ensureWebEmscriptenClockPatch(fakeGodotSrcDir), false, "clock patch must be idempotent");
} finally {
  fs.rmSync(fakeGodotSrcDir, { recursive: true, force: true });
}

// 默认 full 静态 Web 模板同址 24 项 jb_hu_* + 32 项 Typed/Fast 契约正负控（基于真实 WebAssembly.Module.exports）
{
  const clientSource = fs.readFileSync(
    path.join(process.cwd(), "mini-game-host/shared-sdk/hotupdate-wasm-client.js"),
    "utf8",
  );
  const colocatedBlock = clientSource.split("const COLOCATED_EXPORT_NAMES = [")[1].split("];")[0];
  const clientColocatedNames = [...colocatedBlock.matchAll(/"(jb_hu_\w+)"/g)].map(m => m[1]).sort();
  assert.strictEqual(clientColocatedNames.length, 24, "客户端同址契约应包含 24 个 jb_hu_* 函数。");
  assert.deepStrictEqual(
    [...REQUIRED_COLOCATED_HOTUPDATE_EXPORTS].sort(),
    clientColocatedNames,
    "构建器 REQUIRED_COLOCATED_HOTUPDATE_EXPORTS 必须与 hotupdate-wasm-client.js 逐项一致。",
  );

  function encodeUleb(value) {
    const out = [];
    let v = value >>> 0;
    do {
      let b = v & 0x7f;
      v >>>= 7;
      if (v !== 0) b |= 0x80;
      out.push(b);
    } while (v !== 0);
    return Buffer.from(out);
  }
  function encodeSection(id, payload) {
    return Buffer.concat([Buffer.from([id]), encodeUleb(payload.length), payload]);
  }
  function encodeName(str) {
    const bytes = Buffer.from(str, "utf8");
    return Buffer.concat([encodeUleb(bytes.length), bytes]);
  }
  function buildSyntheticExportWasm(fnExportNames, globalExportNames = []) {
    const typePayload = Buffer.concat([encodeUleb(1), Buffer.from([0x60, 0x00, 0x00])]);
    const funcPayload = Buffer.concat([encodeUleb(1), encodeUleb(0)]);
    const globalEntries = globalExportNames.map(() => Buffer.from([0x7f, 0x00, 0x41, 0x00, 0x0b]));
    const globalPayload = globalEntries.length > 0
      ? Buffer.concat([encodeUleb(globalEntries.length), ...globalEntries])
      : null;
    const exportEntries = [
      ...fnExportNames.map(name => Buffer.concat([encodeName(name), Buffer.from([0x00]), encodeUleb(0)])),
      ...globalExportNames.map((name, idx) => Buffer.concat([encodeName(name), Buffer.from([0x03]), encodeUleb(idx)])),
    ];
    const exportPayload = Buffer.concat([encodeUleb(exportEntries.length), ...exportEntries]);
    const body = Buffer.from([0x02, 0x00, 0x0b]);
    const codePayload = Buffer.concat([encodeUleb(1), body]);
    const parts = [
      Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
      encodeSection(1, typePayload),
      encodeSection(3, funcPayload),
    ];
    if (globalPayload) parts.push(encodeSection(6, globalPayload));
    parts.push(encodeSection(7, exportPayload));
    parts.push(encodeSection(10, codePayload));
    return Buffer.concat(parts);
  }

  const allTyped = [...REQUIRED_TYPED_ABI_EXPORTS, ...REQUIRED_FAST_TYPED_ABI_EXPORTS];
  const allColocated = [...REQUIRED_COLOCATED_HOTUPDATE_EXPORTS];

  // 正控：32 Typed/Fast + 24 jb_hu_* 全为 function 且无诊断导出
  const validFullWasm = buildSyntheticExportWasm([...allTyped, ...allColocated]);
  const validFullRes = assertWasmColocatedReleaseContract(validFullWasm, {
    requireColocated: true,
    forbidDiagnostics: true,
    label: "synthetic-valid-full",
  });
  assert.strictEqual(validFullRes.typedAbiExportsCount, 32);
  assert.strictEqual(validFullRes.colocatedExportsCount, 24);
  assert.deepStrictEqual(validFullRes.diagnosticsFound, []);

  // 负控 1：缺 1 个 jb_hu_* 同址函数必须拒绝
  const missingOneColocatedWasm = buildSyntheticExportWasm([...allTyped, ...allColocated.slice(0, -1)]);
  assert.throws(
    () => assertWasmColocatedReleaseContract(missingOneColocatedWasm, {
      requireColocated: true,
      forbidDiagnostics: true,
      label: "synthetic-missing-colocated",
    }),
    new RegExp(allColocated[allColocated.length - 1]),
  );

  // 负控 2：同名导出为非函数（global）必须拒绝，不可被仅查字符串或计数蒙混过关
  const nonFunctionColocatedWasm = buildSyntheticExportWasm(
    [...allTyped, ...allColocated.slice(1)],
    [allColocated[0]],
  );
  assert.throws(
    () => assertWasmColocatedReleaseContract(nonFunctionColocatedWasm, {
      requireColocated: true,
      forbidDiagnostics: true,
      label: "synthetic-nonfunction-colocated",
    }),
    /非函数同名导出.*jb_hu_init\(global\)/,
  );

  // 负控 3：正式发布包包含诊断导出（p3_diag / record_api_signal）必须拒绝
  const diagBuildWasm = buildSyntheticExportWasm([...allTyped, ...allColocated, "jb_hu_p3_diag_json"]);
  assert.throws(
    () => assertWasmColocatedReleaseContract(diagBuildWasm, {
      requireColocated: true,
      forbidDiagnostics: true,
      label: "synthetic-diag-release",
    }),
    /jb_hu_p3_diag_json/,
  );
  const diagSignalWasm = buildSyntheticExportWasm([...allTyped, ...allColocated, "jb_hu_record_api_signal"]);
  assert.throws(
    () => assertWasmColocatedReleaseContract(diagSignalWasm, {
      requireColocated: true,
      forbidDiagnostics: true,
      label: "synthetic-diag-signal",
    }),
    /jb_hu_record_api_signal/,
  );

  // 边界验证：不把正式同址或禁诊断要求无条件施加给专用诊断构建与 Lite 裁剪模板
  const allowedDiagRes = assertWasmColocatedReleaseContract(diagBuildWasm, {
    requireColocated: true,
    forbidDiagnostics: false,
    label: "synthetic-dedicated-diag",
  });
  assert.deepStrictEqual(allowedDiagRes.diagnosticsFound, ["jb_hu_p3_diag_json(function)"]);

  const liteOnlyWasm = buildSyntheticExportWasm([...allTyped]);
  const allowedLiteRes = assertWasmColocatedReleaseContract(liteOnlyWasm, {
    requireColocated: false,
    forbidDiagnostics: true,
    label: "synthetic-lite",
  });
  assert.strictEqual(allowedLiteRes.typedAbiExportsCount, 32);
  assert.strictEqual(allowedLiteRes.colocatedExportsCount, 0);

  // 实物门禁：直接检验当前仓库默认 full 静态 Web 模板 ZIP，防止退回缺同址导出的旧模板
  const defaultFullTemplateZip = STATIC_TEMPLATE_ZIP_BY_PROFILE.full;
  if (fs.existsSync(defaultFullTemplateZip)) {
    const zipReport = validateStaticTemplateZip(defaultFullTemplateZip, {
      profile: "full",
      requireColocated: true,
      forbidDiagnostics: true,
      label: "默认 full 静态 Web 模板 ZIP",
    });
    assert.strictEqual(zipReport.singleWasm, true);
    assert.strictEqual(zipReport.typedAbiExportsCount, 32);
    assert.strictEqual(zipReport.colocatedExportsCount, 24);
    assert.deepStrictEqual(zipReport.diagnosticsFound, []);
  }
}

console.log("Godot Web mini-game template regression passed.");
