const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  inspectPatchedGodotRuntime,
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
assert.match(diagnosticPatchSource, /__jsbradgeInstallGodotWasmEhTags/);
assert.match(diagnosticPatchSource, /__jsbradgeInstallGodotDlinkAbiAliases/);
assert.match(diagnosticPatchSource, /__jsbradgeAliasGodotLoadedDylib/);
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
  assert.match(patchedWebRuntime, /copyProperty\(source, bridge, "Tag"\)/);
  assert.match(patchedWebRuntime, /copyProperty\(source, bridge, "Exception"\)/);
  assert.match(patchedWebRuntime, /__jsbradgeInstallGodotWasmEhTags\(wasmImports\);LDSO\.init\(\);loadDylibs\(\)/);
  assert.match(patchedWebRuntime, /__jsbradgeInstallGodotDlinkAbiAliases\(wasmImports,origExports\);updateGOT\(origExports\)/);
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
