#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { readWasmMemoryImports } = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
const godotBuildIgnorePath = path.join(root, "godot-js-bridge-demo", "build", ".gdignore");

assert.ok(fs.existsSync(godotBuildIgnorePath), "Godot project build output must be hidden from editor resource scanning.");

for (const fileName of [
  "game.js",
  "game.json",
  "project.config.json",
  "jsbradge.package.json",
  "adapter/puerts-minigame-compat.js",
  "adapter/douyin-godot-adapter.js",
  "mini-game-host/shared-sdk/response.js",
  "mini-game-host/shared-sdk/util.js",
  "mini-game-host/shared-sdk/utils.js",
  "mini-game-host/shared-sdk/canvas-context.js",
  "mini-game-host/shared-sdk/platform-contract.js",
  "mini-game-host/shared-sdk/runtime-backend.js",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/package.json",
  "godot-sdk/index.js",
  "godot-sdk/sdk.js",
  "godot-sdk/system.js",
  "godot-sdk/logger.js",
  "godot-sdk/update.js",
  "godot-sdk/fs.js",
  "godot-sdk/resource.js",
  "godot-sdk/cache.js",
  "godot-sdk/ad.js",
  "godot-sdk/bluetooth/index.js",
  "godot-sdk/TCPSocket/index.js",
  "godot-sdk/UDPSocket/index.js",
  "godot/index.js",
  "godot/index.wasm",
  "godot/index.side.wasm",
  "godot/jsbradge_runtime.wasm",
  "godot/index.bin",
  "puerts_minigame_js_resources/entry.js",
  "puerts_minigame_js_resources/entry.mjs.js",
  "puerts_minigame_js_resources/jsbradge.minigame-resources.json",
  "puerts_minigame_js_resources/JSGameManager.js",
  "puerts_minigame_js_resources/Base/godot.js",
  "puerts_minigame_js_resources/godot-script-slots.json",
  "puerts_minigame_js_resources/godot-script-slots/scripts/ts/JSNativeScriptDemo.ts",
  "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json",
  "puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts",
  "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/entry.js",
]) {
  assert.ok(fs.existsSync(path.join(packageDir, fileName)), `${fileName} should exist in Douyin package.`);
}

const gameJson = JSON.parse(fs.readFileSync(path.join(packageDir, "game.json"), "utf8"));
assert.equal(gameJson.deviceOrientation, "landscape");

const projectConfig = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
assert.equal(projectConfig.appid, "ttd955afe847317fb202");
assert.equal(projectConfig.projectname, "jsbradge-commercial-game");
assert.equal(projectConfig.setting.es6, true);

const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
assert.equal(manifest.platform, "douyin");
assert.equal(manifest.douyin.apiNamespace, "tt");
assert.equal(manifest.runtimeBackend.backend.kind, "minigame-host");
assert.equal(manifest.runtimeBackend.backend.engine, "douyin-jsvm");
assert.equal(manifest.runtimeBackend.kind, "minigame-host");
assert.equal(manifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(manifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(manifest.scriptBusinessOwner, "typescript");
assert.equal(manifest.tsBundle.source, "sample-game/puerts-basketball");
assert.equal(
  manifest.tsBundle.manifest,
  "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json",
);
assert.match(manifest.tsBundle.digest, /^[a-f0-9]{64}$/);
assert.equal(manifest.tsBundle.manifestDigest, sha256File(path.join(packageDir, manifest.tsBundle.manifest)));
assert.deepEqual(
  manifest.tsBundle.modules.map(module => module.path),
  ["entry.js", "JSGameManager.js", "JSBallBehaviour.js", "Base/godot.js", "Base/base.js"],
);
assert.ok(manifest.tsBundle.modules.every(module => /^[a-f0-9]{64}$/.test(module.digest)));
assert.deepEqual(
  manifest.tsBundle,
  createExpectedTsBundleManifest(),
  "Douyin package manifest must identify the packaged basketball TS bundle and every packaged module digest.",
);
assert.equal(manifest.commercialManifest.schemaVersion, 1);
assert.equal(manifest.commercialManifest.platform, "douyin");
assert.equal(manifest.commercialManifest.runtimeBackend.kind, "minigame-host");
assert.equal(manifest.commercialManifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(manifest.commercialManifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(manifest.commercialManifest.typescript.businessOwner, "typescript");
assert.equal(manifest.commercialManifest.typescript.tsBundleDigest, manifest.tsBundle.digest);
assert.equal(manifest.commercialManifest.typescript.scriptSlotsIncluded, true);
assert.equal(manifest.commercialManifest.godot.mainScene, "res://scenes/basketball/basketball_demo.tscn");
assert.equal(manifest.commercialManifest.godot.mainPack, "godot/index.pck");
assert.equal(manifest.commercialManifest.godot.dispatcher.backend, "web-wasm-typed-abi");
assert.equal(manifest.commercialManifest.godot.dispatcher.contract, "jsbradge-typed-abi-v1");
assert.equal(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
assert.equal(manifest.commercialManifest.godot.dispatcher.gdscriptSemanticFallbackAllowed, false);
assert.deepEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
  target: "godot/jsbradge_runtime.wasm",
  sha256: sha256File(path.join(packageDir, "godot", "jsbradge_runtime.wasm")),
  size: fs.statSync(path.join(packageDir, "godot", "jsbradge_runtime.wasm")).size,
  compressedTarget: null,
  compressedSha256: null,
  compressedSize: null,
});
assert.ok(manifest.assetSummary, "Douyin package manifest must include assetSummary for audited Web/WASM assets.");
assert.ok(Array.isArray(manifest.assets), "Douyin package manifest must include assets for audited Web/WASM assets.");
assert.equal(manifest.assetSummary.total, manifest.assets.length);
assert.equal(manifest.assetSummary.webWasmTypedAbiDispatcherIncluded, true);
for (const target of ["godot/index.wasm", "godot/index.side.wasm", "godot/index.bin", "godot/jsbradge_runtime.wasm"]) {
  const asset = manifest.assets.find(item => item.target === target);
  assert.ok(asset, `Douyin package manifest assets must include ${target}.`);
  assert.equal(asset.sha256, sha256File(path.join(packageDir, target)));
  assert.equal(asset.size, fs.statSync(path.join(packageDir, target)).size);
  assert.equal(asset.packaging, "local");
}
assertNoSharedImportedMemory(
  path.join(packageDir, "godot/jsbradge_runtime.wasm"),
  "Douyin Web/WASM C++ dispatcher side module must match Godot no-threads main module.",
);
const dispatcherAsset = manifest.assets.find(item => item.target === "godot/jsbradge_runtime.wasm");
assert.deepEqual(
  manifest.commercialManifest.godot.dispatcher.artifact,
  {
    target: dispatcherAsset.target,
    sha256: dispatcherAsset.sha256,
    size: dispatcherAsset.size,
    compressedTarget: null,
    compressedSha256: null,
    compressedSize: null,
  },
  "Douyin dispatcher artifact must point to the same audited asset record as assets[].",
);
assert.equal(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
assert.equal(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
assert.equal(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
assert.equal(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
assert.equal(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
assert.equal(manifest.commercialManifest.currentPlatformCommercialBaselineClosed, true);
assert.equal(manifest.commercialManifest.finalCommercialClosed, true);
assert.deepEqual(manifest.commercialManifest.finalBlockers, FINAL_COMMERCIAL_BLOCKERS);
assert.equal(manifest.profile.scriptBusinessOwner, "typescript");
assert.match(manifest.profile.resourceSourceDir, /sample-game\/puerts-basketball$/);
assert.equal(manifest.profile.scriptSlotResources.embeddedJsEngineIncluded, false);
assert.ok(manifest.profile.scriptSlotResources.resources.some(resource => resource.resource === "scripts/ts/JSNativeScriptDemo.ts"));
assert.ok(
  manifest.profile.scriptSlotResources.resources.some(
    resource => resource.resource === "../sample-game/puerts-basketball/jsbradge.bundle.json",
  ),
);
assert.ok(
  manifest.profile.scriptSlotResources.resources.some(resource => resource.resource === "scripts/ts/CommercialAuthoringDemo.ts"),
);
assert.ok(
  manifest.profile.scriptSlotResources.resources.some(
    resource => resource.resource === "../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  ),
);
assert.ok(
  manifest.profile.scriptSlotResources.resources.some(
    resource => resource.resource === "../sample-game/commercial-ts-authoring/entry.js",
  ),
);
assert.ok(
  manifest.profile.scriptSlotResources.packageResources.some(resource =>
    resource.resource === "scripts/ts/CommercialAuthoringDemo.ts" &&
    resource.businessOwner === "typescript"
  ),
);
const staleWebScenePattern = /basketball_demo_web|basketball_ball_web/;
const scriptSlotManifest = JSON.parse(fs.readFileSync(
  path.join(packageDir, "puerts_minigame_js_resources/godot-script-slots.json"),
  "utf8",
));
const packagedGameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
assert.doesNotMatch(JSON.stringify(scriptSlotManifest), staleWebScenePattern);
assert.doesNotMatch(packagedGameJs, staleWebScenePattern);
assert.doesNotMatch(JSON.stringify(manifest), staleWebScenePattern);
const commercialScript = fs.readFileSync(
  path.join(packageDir, "puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts"),
  "utf8",
);
assert.match(commercialScript, /@jsbradge class CommercialAuthoringDemo/);
assert.match(commercialScript, /@jsbradge manifest res:\/\/\.\.\/sample-game\/commercial-ts-authoring\/jsbradge\.bundle\.json/);
assert.match(commercialScript, /@jsbradge owner typescript/);
const commercialBundle = JSON.parse(fs.readFileSync(
  path.join(packageDir, "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json"),
  "utf8",
));
const commercialEntry = fs.readFileSync(
  path.join(packageDir, "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/entry.js"),
  "utf8",
);
assert.equal(commercialBundle.owner, "typescript");
assert.match(commercialEntry, /CommercialAuthoringDemo/);
assert.match(commercialEntry, /event:\s*"input"/);
assert.ok(
  commercialBundle.scripts.some(script =>
    script.className === "CommercialAuthoringDemo" &&
    script.source === "res://scripts/ts/CommercialAuthoringDemo.ts"
  ),
);
assert.equal(manifest.godotSdk.stageDouyinA.commercialBaseline, true);
assert.equal(manifest.godotSdk.stageDouyinB.coreApi, true);
assert.equal(manifest.godotSdk.stageDouyinC.mediaResource, true);
assert.equal(manifest.godotSdk.stageDouyinD.platformExtensions, true);
assert.equal(manifest.godotSdk.stageDouyinE.currentPlatformCommercialBaselineClosed, true);
assert.equal(manifest.godotSdk.stageDouyinE.finalCommercialClosed, true);
assert.equal(manifest.godotSdk.stageDouyinE.matrixClosed, true);
assert.equal(manifest.commercialBoundary.noGameBusinessLogic, true);
assert.equal(manifest.commercialBoundary.noCanvasBusinessRedraw, true);
assert.equal(manifest.commercialBoundary.noFallbackAsCommercialResult, true);
assert.equal(manifest.profile.name, "basketball");
assert.equal(manifest.profile.godotMainScene, "res://scenes/basketball/basketball_demo.tscn");
assert.equal(manifest.godot.mainPack, "godot/index.pck");
assert.equal(manifest.godot.packagedMainPack, "godot/index.bin");
assert.equal(manifest.godot.mainScene, "res://scenes/basketball/basketball_demo.tscn");
assert.equal(manifest.godot.renderStrategy.mode, "godot-webgl-direct");

for (const relative of collectJs(packageDir)) {
  const filePath = path.join(packageDir, relative);
  const source = fs.readFileSync(filePath, "utf8");
  assertNoMiniGameNodeProtocolImports(relative, source);
  assert.doesNotThrow(() => new vm.Script(source, { filename: filePath }), `${relative} should parse.`);
}

const gameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
assert.match(gameJs, /__jsbradgeRuntimeLogs/);
assert.match(gameJs, /__jsbradgeRecordRuntimeLog/);
assert.match(gameJs, /exposeRuntimeDiagnostics/);
assert.match(gameJs, /root\.GameGlobal/);
assert.match(gameJs, /typeof GameGlobal !== "undefined"/);
assert.match(gameJs, /gameGlobal\.__jsbradgeCreateCanvas/);
assert.match(gameJs, /gameGlobal\.__jsbradgeGodotCanvas = canvas/);
assert.match(gameJs, /typeof tt !== "undefined" && tt && typeof tt\.createCanvas === "function"/);
assert.match(gameJs, /function createDouyinPlatformCanvas\(id\)/);
assert.match(gameJs, /__jsbradgeGetRuntimeLogs/);
assert.match(gameJs, /__jsbradgeLatestRuntimeLog/);
assert.match(gameJs, /__jsbradgeReceiveGodotEvent/);
assert.match(gameJs, /douyin-godot-boot-started/);
assert.match(gameJs, /name: "basketball"/);
assert.match(gameJs, /godotMainScene: "res:\/\/scenes\/basketball\/basketball_demo\.tscn"/);
assert.match(gameJs, /require\("\.\/godot-sdk\/index\.js"\)/);
assert.match(gameJs, /require\("\.\/adapter\/puerts-minigame-compat\.js"\)/);
assert.match(gameJs, /require\("\.\/adapter\/douyin-godot-adapter\.js"\)/);
assert.match(gameJs, /require\("\.\/godot\/index\.js"\)/);
assert.match(gameJs, /root\.Engine/);
assert.match(gameJs, /new Engine/);
assert.match(
  gameJs,
  /gdextensionLibs:\s*\[\s*"godot\/jsbradge_runtime\.wasm"\s*\]/,
  "Douyin package must pass the audited GDExtension side module path to Godot Engine.",
);
assert.match(gameJs, /engine\.startGame\(\)/);
assert.match(gameJs, /engine-created/);
assert.match(gameJs, /godot-started/);
assert.match(gameJs, /jsbradge-startup-summary/);
assert.match(gameJs, /function shouldRunTypedAbiSmoke\(\)/);
assert.match(gameJs, /function isDouyinDevtoolsRuntime\(\)/);
assert.match(gameJs, /root\.__jsbradgeForceTypedAbiSmoke === true/);
assert.match(gameJs, /tt\.getSystemInfoSync\(\)/);
assert.match(gameJs, /platform === "devtools"/);
assert.match(gameJs, /__jsbradgeRuntimeLogEndpoint\s*\|\|\s*root\.__jsbradgeRuntimeLogSession/);
assert.match(gameJs, /function startTypedAbiSmokeOnce\(reason\)/);
assert.match(gameJs, /root\.__jsbradgeTypedAbiSmoke\s*=\s*\{\s*status:\s*"skipped",\s*reason:\s*"manual-commercial-runtime"\s*\}/);
assert.match(gameJs, /typed-abi-smoke-skipped/);
assert.match(gameJs, /function waitForGodotTypedAbiDispatcher\(\)/);
assert.match(gameJs, /function runTypedAbiRuntimeSmoke\(\)/);
assert.match(gameJs, /douyin-typed-abi-smoke-started/);
assert.match(gameJs, /typed-abi-smoke-passed/);
assert.match(gameJs, /elapsedMs:\s*smokeCompletedAt - smokeStartedAt/);
assert.match(gameJs, /const requiredSmoke = \{/);
assert.match(gameJs, /op:\s*"typed\.method\.call"/);
assert.match(gameJs, /target:\s*"BasketballController"/);
assert.match(gameJs, /callTypedAbiSmoke\(/);
assert.match(
  gameJs,
  /call:\s*function callGodotTypedAbiFromBehaviour\(op,\s*params\)\s*\{[\s\S]*?return callGodotTypedAbi\(/,
  "Douyin BehaviourHost ordinary TS calls must use the generic Godot typed ABI helper, not the smoke-only helper.",
);
assert.doesNotMatch(
  gameJs,
  /call:\s*function callGodotTypedAbiFromBehaviour\(op,\s*params\)\s*\{[\s\S]*?return callTypedAbiSmoke\(/,
  "Douyin BehaviourHost typed.input.call must not be forced through smoke dispatcher backend assertions.",
);
assert.match(gameJs, /function callGodotTypedAbi\(payload\)/);
assert.match(gameJs, /function dispatchGodotTypedAbiResult\(payload,\s*failurePrefix\)/);
assert.match(gameJs, /dispatchTypedAbiThroughGodotJson/);
assert.match(gameJs, /root\.__jsbradgeDispatchJson/);
assert.match(gameJs, /type:\s*"api_call"/);
assert.match(gameJs, /payload:\s*\{\s*op:\s*String\(payload\.op \|\| ""\)/);
assert.doesNotMatch(gameJs, /callPapiSmoke\("papi\.node\.get"/);
assert.doesNotMatch(gameJs, /callPapiSmoke\("papi\.object\.call"/);
assert.match(gameJs, /schemaVersion:\s*1|schemaVersion":\s*1/);
assert.match(gameJs, /douyin-jsvm/);
assert.match(gameJs, /minigame-host/);
assert.match(gameJs, /typescript/);
assert.match(gameJs, /godot-webgl-direct/);
assert.match(gameJs, /assertTypedAbiSmokeDispatcherBackend/);
assert.match(gameJs, /dispatcherBackend:\s*"web-wasm-typed-abi"/);
assert.match(gameJs, /Typed ABI smoke dispatcher backend mismatch/);
assert.match(gameJs, /shouldPrintRuntimeLog/);
assert.match(gameJs, /function isCommercialEvidenceRuntimeLog\(entry\)/);
assert.match(
  gameJs,
  /isCommercialEvidenceRuntimeLog\(entry\)[\s\S]*entry\.source === "douyin-typed-abi-smoke-started"[\s\S]*entry\.source === "typed-abi-smoke-passed"[\s\S]*entry\.source === "typed-abi-smoke-failed"/,
  "Douyin final evidence logs must be printed without relying on CDP debug injection.",
);
assert.doesNotMatch(
  gameJs,
  /function isCommercialEvidenceRuntimeLog\(entry\)[\s\S]*entry\.source === "godot-render-diagnostic"/,
  "Douyin normal commercial Console must not print per-frame Godot render diagnostics by default.",
);
assert.match(gameJs, /__jsbradgeDebugRuntimeLogs/);
assert.doesNotMatch(gameJs, /scheduleRuntimeDiagnostics\(canvas\)/);
assert.doesNotMatch(gameJs, /douyin-runtime-snapshot/);
assert.match(gameJs, /installGodotJsBehaviourRuntime/);
assert.match(gameJs, /createGodotJsBehaviourHost/);
assert.match(gameJs, /function installGodotEventReceiverRoots\(\)/);
assert.match(gameJs, /root\.__jsbradgeReceiveGodotEvent\s*=\s*receiveGodotEvent/);
assert.match(gameJs, /douyinWindow\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
assert.match(gameJs, /gameGlobal\["__jsbradgeReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
assert.doesNotMatch(gameJs, /installGodotJsBehaviourInputHooks/);
assert.doesNotMatch(gameJs, /tt\.onTouchStart[\s\S]*dispatchGodotJsBehaviourEvent/);
assert.doesNotMatch(gameJs, /wechat\.touch_start/);
assert.doesNotMatch(
  gameJs,
  /context\.input|input:\s*\{\s*mouseDown|mouseDown|mouseUp|touchCount/,
  "Douyin commercial BehaviourHost context must not expose legacy host-owned input state.",
);
assert.doesNotMatch(gameJs, /shoot_ball|record_prescore|drawBasketball|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);

const godotRuntimeJs = fs.readFileSync(path.join(packageDir, "godot/index.js"), "utf8");
assert.match(godotRuntimeJs, /__jsbradgeInstallGodotEngineCompat/);
assert.match(godotRuntimeJs, /__jsbradgeInitGodotModule\(module, moduleArg, config, startOptions\)/);
assert.match(godotRuntimeJs, /module\.initConfig\(runtimeConfig\)/);
assert.match(godotRuntimeJs, /module\.initFS\(persistentPaths\)/);
assert.match(godotRuntimeJs, /resolveGodotCanvas\(config, startOptions\)/);
assert.match(godotRuntimeJs, /__jsbradgePreloadGodotMainPack/);
assert.match(godotRuntimeJs, /__jsbradgeInstantiateWasm/);
assert.match(godotRuntimeJs, /__jsbradgeGodotHasWebGL/);
assert.match(godotRuntimeJs, /__jsbradgeGodotRenderDiag/);
assert.match(godotRuntimeJs, /__jsbradgeCreateGodotWebGLContext/);
assert.match(godotRuntimeJs, /__jsbradgeSanitizeGodotWebGLContextAttributes/);
assert.match(godotRuntimeJs, /__jsbradgeResolveGodotCanvasTarget/);
assert.match(godotRuntimeJs, /__jsbradgeDisplayAlertSkipped/);
assert.match(godotRuntimeJs, /__jsbradgeGodotPwaDisabled/);
assert.doesNotMatch(godotRuntimeJs, /window\.alert\(GodotRuntime\.parseString\(p_text\)\)/);
assert.doesNotMatch(godotRuntimeJs, /navigator\.serviceWorker\.getRegistration\(\)/);

const adapterJs = fs.readFileSync(path.join(packageDir, "adapter/douyin-godot-adapter.js"), "utf8");
assert.match(adapterJs, /typeof GameGlobal !== 'undefined'/);
assert.match(adapterJs, /gameGlobal\.__jsbradgeCreateCanvas = root\.__jsbradgeCreateCanvas/);
assert.match(adapterJs, /gameGlobal\.__jsbradgeDouyinAdapterSnapshot = root\.__jsbradgeDouyinAdapterSnapshot/);
assert.match(adapterJs, /root\.fetch/);
assert.match(adapterJs, /installTouchLifecycle/);
assert.match(adapterJs, /douyin-input-lifecycle-event/);
assert.match(adapterJs, /fetchMiniGameFile/);
assert.match(adapterJs, /__jsbradgeNativeFetch/);
assert.match(adapterJs, /root\.fetch = fetchMiniGameFile/);
assert.match(adapterJs, /MiniResponse/);
assert.match(adapterJs, /douyin-fetch-local-success/);
assert.match(adapterJs, /douyin-fetch-local-failed/);
assert.match(adapterJs, /\.bin/);

const compatJs = fs.readFileSync(path.join(packageDir, "adapter/puerts-minigame-compat.js"), "utf8");
validatePuertsCompatSandbox(compatJs);

const entryJs = fs.readFileSync(path.join(packageDir, "puerts_minigame_js_resources/entry.mjs.js"), "utf8");
const resourcesManifest = JSON.parse(fs.readFileSync(path.join(packageDir, "puerts_minigame_js_resources/jsbradge.minigame-resources.json"), "utf8"));
assert.equal(resourcesManifest.commercial, true);
assert.equal(resourcesManifest.defaultResourceGenerated, false);
assert.equal(resourcesManifest.mode, "tsc");
assert.ok(resourcesManifest.resources.includes("entry.js"));
assert.ok(resourcesManifest.resources.includes("entry.mjs.js"));
assert.match(entryJs, /createGodotJsBehaviourHost/);
assert.match(entryJs, /JSGameManager/);

console.log("抖音小游戏包验证通过。");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertNoSharedImportedMemory(filePath, message) {
  const imports = readWasmMemoryImports(fs.readFileSync(filePath), filePath);
  const shared = imports.filter(item => item.shared);
  assert.deepEqual(
    shared,
    [],
    `${message} Shared imported memories: ${shared.map(item => `${item.module}.${item.name}`).join(", ")}`,
  );
}

function createExpectedTsBundleManifest() {
  const source = "sample-game/puerts-basketball";
  const manifest = "puerts_minigame_js_resources/godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json";
  const modules = JSON.parse(fs.readFileSync(path.join(packageDir, manifest), "utf8")).modules.map(modulePath => ({
    path: modulePath,
    digest: sha256File(path.join(packageDir, "puerts_minigame_js_resources", modulePath)),
  }));
  const canonical = {
    source,
    manifest,
    manifestDigest: sha256File(path.join(packageDir, manifest)),
    modules,
  };
  return {
    ...canonical,
    digest: crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex"),
  };
}

function collectJs(dir, prefix = "") {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const relative = prefix ? path.join(prefix, entry.name).replace(/\\/g, "/") : entry.name;
    if (entry.isDirectory()) {
      result.push(...collectJs(full, relative));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(relative);
    }
  }
  return result;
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
      `${relativePath} must not include Node.js node: protocol imports in the Douyin mini-game package.`,
    );
  }
}

function validatePuertsCompatSandbox(source) {
  const requiredModules = [];
  const runtimeLogs = [];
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
      if (!modulePath.startsWith("./")) {
        throw new Error(`Douyin host requires relative module paths: ${modulePath}`);
      }
      return { modulePath };
    },
    __jsbradgeRecordRuntimeLog(level, sourceName, detail) {
      runtimeLogs.push({ level, source: sourceName, detail });
    },
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(source, sandbox, { filename: "adapter/puerts-minigame-compat.js" });

  assert.equal(typeof sandbox.__jsbradgeLoadPuertsMiniGameModule, "function");
  assert.deepEqual(
    sandbox.__jsbradgeLoadPuertsMiniGameModule("entry.mjs"),
    { modulePath: "./puerts_minigame_js_resources/entry.mjs.js" },
  );
  assert.deepEqual(requiredModules, [
    "puerts_minigame_js_resources/entry.mjs.js",
    "./puerts_minigame_js_resources/entry.mjs.js",
  ]);
  assert.ok(runtimeLogs.some(entry => entry.source === "puerts-minigame-compat-installed"));
}
