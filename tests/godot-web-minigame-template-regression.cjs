const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  inspectPatchedGodotRuntime,
  listGodotWebMiniGamePatchRegistry,
  patchGodotRuntimeJs,
  patchGodotMiniGameShaderSource,
  validateGodotWebMiniGameTemplate,
} = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");

const runtimeSource = [
  "function __jsbradgeInstantiateWasm(){}",
  "function __jsbradgeGodotAudioWorkletDisabled(){}",
  "function __jsbradgeGodotImeInitSkipped(){}",
  "function __jsbradgeGodotRenderDiag(){}",
  "function __jsbradgeGodotHasWebGL(){}",
  "function __jsbradgeCollectWebGLCapabilities(){}",
  "function __jsbradgePatchGodotMiniGameShaderSource(){}",
  "function __jsbradgeReportShaderCompileStatus(){}",
  "function __jsbradgeReportProgramLinkStatus(){}",
  "function __jsbradgePrepareGodotWebGLContextAttributes(){}",
  "function __jsbradgeAbortGodotFetchResponse(){}",
  "function __jsbradgeDisplayAlertSkipped(){}",
  "function __jsbradgeGodotPwaDisabled(){}",
  "function __jsbradgeSanitizeGodotWebGLContextAttributes(){}",
  "function __jsbradgeCreateGodotWebGLContext(){}",
  "function __jsbradgeResolveGodotCanvasTarget(){}",
  "function __jsbradgeInstallGodotEngineCompat(){}",
  "function __jsbradgePreloadGodotMainPack(){}",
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
assert.match(runtimeSource, /__jsbradgeGodotRenderDiag/);
const diagnosticPatchSource = fs.readFileSync(
  path.join(process.cwd(), "tools/godot-web-minigame-template/godot-web-minigame-template.cjs"),
  "utf8",
);
assert.match(diagnosticPatchSource, /__jsbradgeCollectWebGLCapabilities/);
assert.match(diagnosticPatchSource, /copyProperty\(source, bridge, "Tag"\)/);
assert.match(diagnosticPatchSource, /copyProperty\(source, bridge, "Exception"\)/);
assert.match(diagnosticPatchSource, /bindWebAssemblyInstantiate\(source, bridge\)/);
assert.doesNotMatch(diagnosticPatchSource, /bindMethod\(source, bridge, "instantiate"\)/);
assert.match(diagnosticPatchSource, /safeRead\(root, "__jsbradgeInstantiateWasm"\)/);
assert.match(diagnosticPatchSource, /instantiateWasm\(jsbradgeResponse, imports, null, jsbradgeWasmUrl\)/);
assert.match(diagnosticPatchSource, /__jsbradgeInstallGodotWasmEhTags/);
assert.match(diagnosticPatchSource, /__jsbradgeInstallGodotDlinkAbiAliases/);
assert.doesNotMatch(diagnosticPatchSource, /__jsbradgeResolveGodotDlinkImport/);
assert.doesNotMatch(diagnosticPatchSource, /__jsbradgeIsGodotDlinkTlsInitSymbol/);
assert.doesNotMatch(diagnosticPatchSource, /godot-dlink-tls-init-noop-installed/);
assert.match(diagnosticPatchSource, /__jsbradgeAliasGodotLoadedDylib/);
assert.match(diagnosticPatchSource, /__jsbradgeResolveGodotDylibName/);
assert.match(diagnosticPatchSource, /godot-dylib-name-resolved/);
assert.match(diagnosticPatchSource, /__jsbradgeGodotDylibPendingLoads/);
assert.match(diagnosticPatchSource, /__jsbradgeRememberGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /__jsbradgeGetGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /__jsbradgeForgetGodotDylibPendingLoad/);
assert.match(diagnosticPatchSource, /godot-dylib-load-coalesced/);
assert.match(diagnosticPatchSource, /godot-dlink-undefined-symbol-failed/);
assert.match(diagnosticPatchSource, /__jsbradgeEmitGodotDlinkUndefinedSymbolFailure/);
assert.match(diagnosticPatchSource, /__jsbradgeIsGodotWasmTableSetTypeError/);
assert.match(diagnosticPatchSource, /name === "TypeError"/);
assert.match(diagnosticPatchSource, /__jsbradgeConvertJsFunctionToWasm/);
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
assert.match(diagnosticPatchSource, /__jsbradgeResolveGodotWasmFunctionWrapperPath/);
assert.match(diagnosticPatchSource, /__jsbradgeGodotWasmFunctionWrappers/);
assert.match(diagnosticPatchSource, /godot\/jsbradge-wasm-function-wrappers\/jsfunc-/);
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
assert.match(diagnosticPatchSource, /var jsbradgeLoadDylibsPromise=loadDylibs\(\)/);
assert.match(
  diagnosticPatchSource,
  /return jsbradgeLoadDylibsPromise\.then\(\(\)=>wasmExports\)/,
  "Godot runtime creation must wait for Emscripten side modules before game/native extension startup.",
);
assert.match(
  diagnosticPatchSource,
  /libName=__jsbradgeResolveGodotDylibName\(libName,dynamicLibraries,LDSO\)/,
  "Godot dlopen() must resolve bare GDExtension wasm names before Emscripten tries external sync loading.",
);
assert.match(diagnosticPatchSource, /__jsbradgeInitGodotModule\(module, moduleArg, config, startOptions\)/);
assert.match(diagnosticPatchSource, /module\.initConfig\(runtimeConfig\)/);
assert.match(diagnosticPatchSource, /module\.initFS\(persistentPaths\)/);
assert.match(diagnosticPatchSource, /resolveGodotCanvas\(config, startOptions\)/);
assert.match(diagnosticPatchSource, /gameGlobal\.__jsbradgeGodotCanvas/);
assert.match(diagnosticPatchSource, /new WebAssembly\.Tag\(\{ parameters: \["i32"\], results: \[\] \}\)/);
assert.match(diagnosticPatchSource, /wasmImports\.__wasm_longjmp = mainExports\.emscripten_longjmp/);
assert.match(diagnosticPatchSource, /MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_VERTEX_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_TEXTURE_IMAGE_UNITS/);
assert.match(diagnosticPatchSource, /__jsbradgeReportProgramLinkStatus/);
assert.match(diagnosticPatchSource, /__jsbradgeReportShaderCompileStatus/);
assert.match(diagnosticPatchSource, /godot-webgl-shader-compile-failed/);
assert.match(diagnosticPatchSource, /godot-webgl-program-link-failed/);
assert.match(diagnosticPatchSource, /__jsbradgeExtractShaderSourceSnippets/);
assert.match(diagnosticPatchSource, /__jsbradgePatchGodotMiniGameShaderSource/);
assert.match(
  diagnosticPatchSource,
  /executable \+ "\.side\.wasm"/,
  "EngineCompat must load Godot's official dlink side module before JsBradge GDExtension side modules.",
);

const webRuntimePath = path.join(process.cwd(), "godot-js-bridge-demo/build/web/index.js");
if (fs.existsSync(webRuntimePath)) {
  const patchedWebRuntime = patchGodotRuntimeJs(fs.readFileSync(webRuntimePath, "utf8"));
  assert.match(patchedWebRuntime, /;__jsbradgeCollectWebGLCapabilities\(/);
  assert.match(patchedWebRuntime, /__jsbradgeReportShaderCompileStatus\(GLctx,jsbradgeShader,jsbradgeShaderId\)/);
  assert.match(patchedWebRuntime, /__jsbradgeReportProgramLinkStatus\(GLctx,program,jsbradgeProgramId\)/);
  assert.match(patchedWebRuntime, /source=__jsbradgePatchGodotMiniGameShaderSource\(source\)/);
  assert.match(patchedWebRuntime, /__jsbradgeRememberShaderSource\(GL\.shaders\[shader\],shader,source\)/);
  assert.match(patchedWebRuntime, /MAX_FRAGMENT_UNIFORM_VECTORS/);
  assert.match(patchedWebRuntime, /__jsbradgeDisplayAlertSkipped\(GodotRuntime\.parseString\(p_text\)\)/);
  assert.doesNotMatch(patchedWebRuntime, /window\.alert\(GodotRuntime\.parseString\(p_text\)\)/);
  assert.match(patchedWebRuntime, /function _godot_js_pwa_cb\(p_update_cb\)\{__jsbradgeGodotPwaDisabled\("callback"\)\}/);
  assert.match(patchedWebRuntime, /function _godot_js_pwa_update\(\)\{__jsbradgeGodotPwaDisabled\("update"\);return 1\}/);
  assert.match(patchedWebRuntime, /__jsbradgeSanitizeGodotWebGLContextAttributes\(contextAttributes\)/);
  assert.match(patchedWebRuntime, /__jsbradgeCreateGodotWebGLContext\(GL,canvas,contextAttributes\)/);
  assert.match(patchedWebRuntime, /__jsbradgeResolveGodotCanvasTarget\(target,maybeCStringToJsString,specialHTMLTargets\)/);
  assert.match(patchedWebRuntime, /__jsbradgeInstallGodotEngineCompat/);
  assert.match(patchedWebRuntime, /__jsbradgePreloadGodotMainPack/);
  assert.match(
    patchedWebRuntime,
    /__jsbradgeInstantiateWasm\(r, imports, onSuccess, loadPath \+ '\.wasm'\)/,
    "Godot main wasm must instantiate through the mini-game path-aware host hook.",
  );
  assert.equal(
    (patchedWebRuntime.match(/function __jsbradgeCanUseEmscriptenInstantiateStreaming\(/g) || []).length,
    1,
    "Patched Godot runtime must define the Emscripten streaming probe exactly once, not only reference it.",
  );
  assert.match(
    patchedWebRuntime,
    /__jsbradgeCanUseEmscriptenInstantiateStreaming\(\)/,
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
  assert.match(patchedWebRuntime, /safeRead\(root, "__jsbradgeInstantiateWasm"\)/);
  assert.match(patchedWebRuntime, /instantiateWasm\(jsbradgeResponse, imports, null, jsbradgeWasmUrl\)/);
  assert.doesNotMatch(patchedWebRuntime, /__jsbradgeInstallGodotWasmEhTags\(wasmImports\);LDSO\.init\(\);loadDylibs\(\);updateMemoryViews\(\)/);
  assert.match(patchedWebRuntime, /__jsbradgeInstallGodotDlinkAbiAliases\(wasmImports,origExports\);updateGOT\(origExports\)/);
  assert.doesNotMatch(patchedWebRuntime, /__jsbradgeResolveGodotDlinkImport\(prop,wasmImports\)/);
  assert.doesNotMatch(patchedWebRuntime, /__jsbradgeIsGodotDlinkTlsInitSymbol/);
  assert.doesNotMatch(patchedWebRuntime, /godot-dlink-tls-init-noop-installed/);
  assert.match(patchedWebRuntime, /__jsbradgeResolveGodotDylibName\(libName,dynamicLibraries,LDSO\)/);
  assert.match(patchedWebRuntime, /godot-dylib-name-resolved/);
  assert.match(patchedWebRuntime, /__jsbradgeGodotDylibPendingLoads/);
  assert.match(patchedWebRuntime, /__jsbradgeRememberGodotDylibPendingLoad/);
  assert.match(patchedWebRuntime, /__jsbradgeGetGodotDylibPendingLoad/);
  assert.match(patchedWebRuntime, /__jsbradgeForgetGodotDylibPendingLoad/);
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
  assert.match(patchedWebRuntime, /var jsbradgeLoadDylibsPromise=loadDylibs\(\)/);
  assert.match(
    patchedWebRuntime,
    /return jsbradgeLoadDylibsPromise\.then\(\(\)=>wasmExports\)/,
    "Patched runtime must await side-module loading before resolving Godot startup.",
  );
  assert.match(patchedWebRuntime, /__jsbradgeInitGodotModule\(module, moduleArg, config, startOptions\)/);
  assert.match(patchedWebRuntime, /module\.initConfig\(runtimeConfig\)/);
  assert.match(patchedWebRuntime, /module\.initFS\(persistentPaths\)/);
  assert.match(patchedWebRuntime, /resolveGodotCanvas\(config, startOptions\)/);
  assert.match(patchedWebRuntime, /gameGlobal\.__jsbradgeGodotCanvas/);
  assert.match(patchedWebRuntime, /new WebAssembly\.Tag\(\{ parameters: \["i32"\], results: \[\] \}\)/);
  assert.match(patchedWebRuntime, /wasmImports\.__wasm_longjmp = mainExports\.emscripten_longjmp/);
  assert.match(patchedWebRuntime, /godot-dlink-abi-alias-installed/);
  assert.match(patchedWebRuntime, /__jsbradgeAliasGodotLoadedDylib\(LDSO,lib\)/);
  assert.match(patchedWebRuntime, /godot-dylib-name-alias-installed/);
  assert.match(patchedWebRuntime, /godot-dylib-load-started/);
  assert.match(patchedWebRuntime, /godot-dylib-load-passed/);
  assert.match(patchedWebRuntime, /godot-dylib-load-failed/);
  assert.match(patchedWebRuntime, /godot-dlink-undefined-symbol-failed/);
  assert.match(patchedWebRuntime, /__jsbradgeIsGodotWasmTableSetTypeError\(err\)/);
  assert.match(patchedWebRuntime, /__jsbradgeConvertJsFunctionToWasm\(func,sig,bytes\)/);
  assert.match(patchedWebRuntime, /__jsbradgeResolveGodotWasmFunctionWrapperPath\(sig,bytes\)/);
  assert.match(patchedWebRuntime, /__jsbradgeGodotWasmFunctionWrappers/);
  assert.doesNotMatch(patchedWebRuntime, /if\(!\(err instanceof TypeError\)\)\{throw err\}/);
  assert.doesNotMatch(patchedWebRuntime, /var module=new WebAssembly\.Module\(bytes\);var instance=new WebAssembly\.Instance\(module,\{e:\{f:func\}\}\)/);
  assert.match(
    patchedWebRuntime,
    /__jsbradgeEmitGodotDlinkUndefinedSymbolFailure\(symName,value&&value\.sig,dynamicLibraries&&dynamicLibraries\.length\?dynamicLibraries\.join\(","\):"",jsbradgeError\)/,
  );
  assert.match(patchedWebRuntime, /finally\{removeRunDependency\("loadDylibs"\)\}/);
  assert.match(patchedWebRuntime, /executable \+ "\.side\.wasm"/);
  assert.match(patchedWebRuntime, /root\.Engine = GodotEngineCompat/);
  const patchedWebInspection = inspectPatchedGodotRuntime(patchedWebRuntime);
  assert.strictEqual(patchedWebInspection.preloaderStreamErrorPatchRequired, false);
  assert.strictEqual(patchedWebInspection.hasPreloaderStreamErrorPatch, true);
  assert.match(patchedWebRuntime, /__jsbradgeReportGodotPreloaderStreamError\(error\)/);
  assert.doesNotMatch(
    patchedWebRuntime,
    /onloadprogress\(reader, controller\)\.then\(function \(\) \{\s*controller\.close\(\);\s*\}\);/m,
  );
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-template-"));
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
  .replace("function __jsbradgeAbortGodotFetchResponse(){}\n", "")
  .concat("\nfunction __jsbradgePathBasedInstantiate(){}");
const missingFetchAbortRuntimePath = path.join(tmpDir, "missing-fetch-abort.js");
fs.writeFileSync(missingFetchAbortRuntimePath, runtimeWithoutFetchAbort, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingFetchAbortRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /fetchAbortPatch/,
);

const runtimeWithoutWebGLProbe = runtimeSource.replace("function __jsbradgeGodotHasWebGL(){}\n", "");
const missingWebGLProbeRuntimePath = path.join(tmpDir, "missing-webgl-probe.js");
fs.writeFileSync(missingWebGLProbeRuntimePath, runtimeWithoutWebGLProbe, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingWebGLProbeRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /webglProbePatch/,
);

const runtimeWithoutWebGLCapabilities = runtimeSource.replace("function __jsbradgeCollectWebGLCapabilities(){}\n", "");
const missingWebGLCapabilitiesRuntimePath = path.join(tmpDir, "missing-webgl-capabilities.js");
fs.writeFileSync(missingWebGLCapabilitiesRuntimePath, runtimeWithoutWebGLCapabilities, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingWebGLCapabilitiesRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /webglCapabilitiesPatch/,
);

const runtimeWithoutShaderSourceProfile = runtimeSource.replace("function __jsbradgePatchGodotMiniGameShaderSource(){}\n", "");
const missingShaderSourceProfileRuntimePath = path.join(tmpDir, "missing-shader-source-profile.js");
fs.writeFileSync(missingShaderSourceProfileRuntimePath, runtimeWithoutShaderSourceProfile, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingShaderSourceProfileRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /shaderSourceProfilePatch/,
);

const runtimeWithoutProgramLinkDiagnostics = runtimeSource.replace("function __jsbradgeReportProgramLinkStatus(){}\n", "");
const missingProgramLinkDiagnosticsRuntimePath = path.join(tmpDir, "missing-program-link-diagnostics.js");
fs.writeFileSync(missingProgramLinkDiagnosticsRuntimePath, runtimeWithoutProgramLinkDiagnostics, "utf8");
assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: missingProgramLinkDiagnosticsRuntimePath,
    expectedGodotVersion: "4.6.2",
  }),
  /programLinkDiagnosticsPatch/,
);

console.log("Godot Web mini-game template regression passed.");
