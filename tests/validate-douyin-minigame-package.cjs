#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const { readWasmMemoryImports } = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");
const { assertArtifactsIdentical } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { assertWasmMiniGameFeatureCompat } = require("../tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs");
const { createRequire } = require("node:module");
const { loadMiniGameProjectConfig } = require("../tools/minigame-project-config/minigame-project-config.cjs");
const { createTsBundleDescriptor } = require("../tools/minigame-ts-bundle/minigame-ts-bundle.cjs");

const root = path.resolve(__dirname, "..");
const miniGameProjectRoot = path.join(root, "godot-js-bridge-demo");
const rawMiniGameProjectConfig = JSON.parse(fs.readFileSync(path.join(miniGameProjectRoot, "godottsx.minigame.json"), "utf8"));
const miniGameProjectConfig = loadMiniGameProjectConfig({
  frameworkRoot: root,
  platform: "douyin",
  env: { GODOTTSX_GODOT_PROJECT_PATH: miniGameProjectRoot },
});
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
const sourceWebRuntimePath = path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web", "release", "godottsx_runtime.wasm");
const godotBuildIgnorePath = path.join(root, "godot-js-bridge-demo", "build", ".gdignore");

const isStaticSingleWasmPackage =
  !fs.existsSync(path.join(packageDir, "godot", "index.side.wasm")) &&
  !fs.existsSync(path.join(packageDir, "godot", "godottsx_runtime.wasm"));

if (isStaticSingleWasmPackage) {
  assertTypedAbiV2Exports(path.join(packageDir, "godot", "index.wasm"));
} else {
  assertArtifactsIdentical({
    root,
    sourcePath: sourceWebRuntimePath,
    artifactPath: path.join(packageDir, "godot", "godottsx_runtime.wasm"),
    artifactLabel: "douyin-package-side-module",
  });
  assertTypedAbiV2Exports(path.join(packageDir, "godot", "godottsx_runtime.wasm"));
}
assertWasmMiniGameFeatureCompat(path.join(packageDir, "godot", "index.wasm"), "抖音 godot/index.wasm");
assertWasmMiniGameFeatureCompat(
  zlib.brotliDecompressSync(fs.readFileSync(path.join(packageDir, "godot", "index.wasm.br"))),
  "抖音解压后的 godot/index.wasm.br",
);
const webTemplateBuilderSource = fs.readFileSync(
  path.join(root, "tools", "godot-web-minigame-template", "build-web-minigame-engine-template.cjs"),
  "utf8",
);
assert.equal(
  /"--all-features"|'--all-features'/.test(webTemplateBuilderSource),
  false,
  "Web 导出模板优化脚本禁止传入 --all-features，避免注入 WasmGC 0x64 触发真机 stringref 报错。",
);

assert.ok(fs.existsSync(godotBuildIgnorePath), "Godot project build output must be hidden from editor resource scanning.");

for (const fileName of [
  "game.js",
  "game.json",
  "project.config.json",
  "godottsx.package.json",
  "adapter/godottsx-minigame-compat.js",
  "adapter/douyin-godot-adapter.js",
  "mini-game-host/shared-sdk/response.js",
  "mini-game-host/shared-sdk/minigame-binary-io.js",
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
  "godot/game.js",
  "godot/index.js",
  "godot/index.wasm",
  "godot/index.wasm.br",
  ...(isStaticSingleWasmPackage
    ? []
    : ["godot/index.side.wasm", "godot/index.side.wasm.br", "godot/godottsx_runtime.wasm", "godot/godottsx_runtime.wasm.br"]),
  "godot/index.bin",
  "godot-pack/game.js",
  "godot-pack/index.pck.deflate.bin.txt",
  "godottsx_minigame_js_resources/game.js",
  "godottsx_minigame_js_resources/entry.js",
  "godottsx_minigame_js_resources/entry.mjs.js",
  "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
  "godottsx_minigame_js_resources/ProbeController.js",
  "godottsx_minigame_js_resources/godottsx/godot.js",
  "godottsx_minigame_js_resources/node_modules/godottsx/godot.js",
  "godottsx_minigame_js_resources/godot-script-slots.json",
  "godottsx_minigame_js_resources/godot-script-slots/native-js/runtime-probe/godottsx.bundle.json",
]) {
  assert.ok(fs.existsSync(path.join(packageDir, fileName)), `${fileName} should exist in Douyin package.`);
}

for (const omittedCopy of [
  "godottsx_minigame_js_resources/godot-script-slots/scripts/ts/ProbeController.ts",
  "godottsx_minigame_js_resources/godot-script-slots/scripts/ts/ProbeBody.ts",
  "godottsx_minigame_js_resources/godot-script-slots/native-js/runtime-probe/ProbeController.js",
  "godottsx_minigame_js_resources/godot-script-slots/native-js/runtime-probe/ProbeBody.js",
  "godottsx_minigame_js_resources/godot-script-slots/native-js/runtime-probe/godottsx/godot.js",
]) {
  assert.equal(
    fs.existsSync(path.join(packageDir, omittedCopy)),
    false,
    `Douyin package must omit script-slot source copy: ${omittedCopy}`,
  );
}

const gameJson = JSON.parse(fs.readFileSync(path.join(packageDir, "game.json"), "utf8"));
assert.equal(gameJson.deviceOrientation, rawMiniGameProjectConfig.platforms.douyin.orientation);
assert.deepEqual(gameJson.subpackages, [
  { name: "godot", root: "godot/" },
  { name: "godot-pack", root: "godot-pack/" },
  { name: "godottsx-resources", root: "godottsx_minigame_js_resources/" },
]);

const projectConfig = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
assert.equal(projectConfig.appid, rawMiniGameProjectConfig.platforms.douyin.appId);
assert.equal(projectConfig.projectname, miniGameProjectConfig.projectName);
assert.equal(projectConfig.setting.es6, false, "Douyin project.config.json must disable legacy Babylon 6 ES6->ES5 transpilation.");
assert.equal(projectConfig.setting.minified, false, "Douyin project.config.json must disable legacy IDE JS minifier.");
assert.equal(projectConfig.setting.postcss, false);
assert.ok(projectConfig.packOptions && Array.isArray(projectConfig.packOptions.ignore), "Douyin project.config.json must configure packOptions.ignore.");
assert.ok(projectConfig.packOptions.ignore.some(item => item.value === "godot/index.wasm"), "Douyin upload must ignore raw godot/index.wasm.");
assert.ok(projectConfig.packOptions.ignore.some(item => item.value === "godot/index.bin"), "Douyin upload must ignore raw godot/index.bin.");
assert.ok(Array.isArray(projectConfig.packOptions.include) && projectConfig.packOptions.include.some(item => item.value === "godot/index.wasm.br"));
assert.ok(projectConfig.packOptions.include.some(item => item.value === "godot-pack/index.pck.deflate.bin.txt"));

for (const redundantManifestWrapper of [
  "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json.js",
  "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json.js",
  "mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json.js",
]) {
  assert.equal(
    fs.existsSync(path.join(packageDir, redundantManifestWrapper)),
    false,
    `Douyin main package must omit redundant manifest wrapper: ${redundantManifestWrapper}`,
  );
}
{
  const ignoreRules = projectConfig.packOptions.ignore || [];
  const subRoots = gameJson.subpackages.map(sp => sp.root);
  let mainPkgUploadBytes = 0;
  function walkUpload(dir, prefix = "") {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walkUpload(full, rel);
      } else if (entry.isFile()) {
        const ignored = ignoreRules.some(rule => rule.type === "folder" ? (rel === rule.value || rel.startsWith(`${rule.value}/`)) : rel === rule.value);
        if (!ignored && !subRoots.some(rootPrefix => rel.startsWith(rootPrefix))) {
          mainPkgUploadBytes += fs.statSync(full).size;
        }
      }
    }
  }
  walkUpload(packageDir);
  assert.ok(
    mainPkgUploadBytes > 0 && mainPkgUploadBytes < 4 * 1024 * 1024,
    `Douyin uploaded main package must stay below 4MB (actual: ${Math.round(mainPkgUploadBytes / 1024)}KB).`,
  );
}

const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "godottsx.package.json"), "utf8"));
assert.equal(manifest.platform, "douyin");
assert.equal(manifest.douyin.apiNamespace, "tt");
assert.equal(manifest.runtimeBackend.backend.kind, "minigame-host");
assert.equal(manifest.runtimeBackend.backend.engine, "douyin-jsvm");
assert.equal(manifest.runtimeBackend.kind, "minigame-host");
assert.equal(manifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(manifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(manifest.scriptBusinessOwner, "typescript");
assert.equal(manifest.tsBundle.source, expectedResourceSourceLabel());
assert.equal(
  manifest.tsBundle.manifest,
  "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
);
assert.match(manifest.tsBundle.digest, /^[a-f0-9]{64}$/);
assert.equal(manifest.tsBundle.manifestDigest, sha256File(path.join(packageDir, manifest.tsBundle.manifest)));
assert.deepEqual(
  manifest.tsBundle.modules.map(module => module.path),
  JSON.parse(fs.readFileSync(path.join(packageDir, manifest.tsBundle.manifest), "utf8")).resources,
);
assert.ok(manifest.tsBundle.modules.every(module => /^[a-f0-9]{64}$/.test(module.digest)));
assert.deepEqual(
  manifest.tsBundle,
  createExpectedTsBundleManifest(),
  "Douyin package manifest must identify the configured TS resources and every packaged module digest.",
);
assert.equal(manifest.commercialManifest.schemaVersion, 1);
assert.equal(manifest.commercialManifest.platform, "douyin");
assert.equal(manifest.commercialManifest.runtimeBackend.kind, "minigame-host");
assert.equal(manifest.commercialManifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(manifest.commercialManifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(manifest.commercialManifest.typescript.businessOwner, "typescript");
assert.equal(manifest.commercialManifest.typescript.tsBundleDigest, manifest.tsBundle.digest);
assert.equal(manifest.commercialManifest.typescript.scriptSlotsIncluded, true);
assert.equal(manifest.commercialManifest.godot.mainScene, "res://scenes/runtime_probe/runtime_probe.tscn");
assert.equal(manifest.commercialManifest.godot.mainPack, "godot/index.pck");
assert.equal(manifest.commercialManifest.godot.dispatcher.backend, "web-wasm-typed-abi");
assert.equal(manifest.commercialManifest.godot.dispatcher.contract, "godottsx-typed-abi-v2");
assert.equal(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
assert.equal(
  manifest.commercialManifest.godot.dispatcher.sourceAudit.webExportMetadataSource,
  `${miniGameProjectConfig.webBuildLabel}/godottsx.web-export.json`,
  "Douyin package Web export metadata source must come from the sample project configuration.",
);
assert.equal(manifest.commercialManifest.godot.dispatcher.sourceAudit.dispatcherContract, "godottsx-typed-abi-v2");
assert.equal("requiredSmoke" in manifest.commercialManifest.godot.dispatcher.sourceAudit, false);
const expectedDispatcherWasmRel = isStaticSingleWasmPackage ? "godot/index.wasm" : "godot/godottsx_runtime.wasm";
const expectedDispatcherWasmPath = path.join(packageDir, expectedDispatcherWasmRel);
const expectedCompressedWasmRel = `${expectedDispatcherWasmRel}.br`;
const expectedCompressedWasmPath = path.join(packageDir, expectedCompressedWasmRel);
assert.deepEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
  target: expectedDispatcherWasmRel,
  sha256: sha256File(expectedDispatcherWasmPath),
  size: fs.statSync(expectedDispatcherWasmPath).size,
  compressedTarget: expectedCompressedWasmRel,
  compressedSha256: sha256File(expectedCompressedWasmPath),
  compressedSize: fs.statSync(expectedCompressedWasmPath).size,
});
assert.ok(manifest.assetSummary, "Douyin package manifest must include assetSummary for audited Web/WASM assets.");
assert.ok(Array.isArray(manifest.assets), "Douyin package manifest must include assets for audited Web/WASM assets.");
assert.equal(manifest.assetSummary.total, manifest.assets.length);
assert.equal(manifest.assetSummary.webWasmTypedAbiDispatcherIncluded, true);
const expectedAuditedTargets = isStaticSingleWasmPackage
  ? ["godot/index.wasm", "godot/index.wasm.br", "godot/index.bin", "godot-pack/index.pck.deflate.bin.txt"]
  : ["godot/index.wasm", "godot/index.wasm.br", "godot/index.side.wasm", "godot/index.side.wasm.br", "godot/index.bin", "godot-pack/index.pck.deflate.bin.txt", "godot/godottsx_runtime.wasm", "godot/godottsx_runtime.wasm.br"];
for (const target of expectedAuditedTargets) {
  const asset = manifest.assets.find(item => item.target === target);
  assert.ok(asset, `Douyin package manifest assets must include ${target}.`);
  assert.equal(asset.sha256, sha256File(path.join(packageDir, target)));
  assert.equal(asset.size, fs.statSync(path.join(packageDir, target)).size);
  assert.equal(asset.packaging, "local");
}
if (!isStaticSingleWasmPackage) {
  assertNoSharedImportedMemory(
    path.join(packageDir, "godot/godottsx_runtime.wasm"),
    "Douyin Web/WASM C++ dispatcher side module must match Godot no-threads main module.",
  );
}
const dispatcherAsset = manifest.assets.find(item => item.target === expectedDispatcherWasmRel);
const compressedDispatcherAsset = manifest.assets.find(item => item.target === expectedCompressedWasmRel);
assert.deepEqual(
  manifest.commercialManifest.godot.dispatcher.artifact,
  {
    target: dispatcherAsset.target,
    sha256: dispatcherAsset.sha256,
    size: dispatcherAsset.size,
    compressedTarget: compressedDispatcherAsset.target,
    compressedSha256: compressedDispatcherAsset.sha256,
    compressedSize: compressedDispatcherAsset.size,
  },
  "Douyin dispatcher artifact must point to the same audited asset record as assets[].",
);
assert.equal(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
assert.equal(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
assert.equal(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
assert.equal(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
assert.equal(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
assert.equal("currentPlatformCommercialBaselineClosed" in manifest.commercialManifest, false);
assert.equal("finalCommercialClosed" in manifest.commercialManifest, false);
assert.equal("finalBlockers" in manifest.commercialManifest, false);
assert.equal(manifest.profile.scriptBusinessOwner, "typescript");
assert.match(manifest.profile.resourceSourceDir, /sample-game\/runtime-probe$/);
assert.equal(manifest.profile.scriptSlotResources.embeddedJsEngineIncluded, false);
for (const resource of [
  "scripts/ts/ProbeController.ts",
  "scripts/ts/ProbeBody.ts",
  "native-js/runtime-probe/godottsx.bundle.json",
  "native-js/runtime-probe/ProbeController.js",
  "native-js/runtime-probe/ProbeBody.js",
]) {
  assert.ok(
    manifest.profile.scriptSlotResources.resources.some(item => item.resource === resource),
    `Configured script-slot resource is missing: ${resource}`,
  );
}
assert.doesNotMatch(
  JSON.stringify(manifest.profile.scriptSlotResources),
  /CommercialAuthoringDemo|EditorCommercialRuntimeDemo|JSNativeScriptDemo/,
);
const staleWebScenePattern = /runtime_probe_web|probe_body_web/;
const scriptSlotManifest = JSON.parse(fs.readFileSync(
  path.join(packageDir, "godottsx_minigame_js_resources/godot-script-slots.json"),
  "utf8",
));
const packagedGameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
assert.doesNotMatch(JSON.stringify(scriptSlotManifest), staleWebScenePattern);
assert.doesNotMatch(packagedGameJs, staleWebScenePattern);
assert.doesNotMatch(JSON.stringify(manifest), staleWebScenePattern);
assert.deepEqual(scriptSlotManifest.scenePaths, miniGameProjectConfig.scriptSlotScenes.slice().sort());
assert.doesNotMatch(JSON.stringify(scriptSlotManifest), /CommercialAuthoringDemo|EditorCommercialRuntimeDemo|JSNativeScriptDemo/);
assert.equal("commercialBaseline" in manifest.godotSdk.stageDouyinA, false);
assert.equal(manifest.godotSdk.stageDouyinB.coreApi, true);
assert.equal(manifest.godotSdk.stageDouyinC.mediaResource, true);
assert.equal(manifest.godotSdk.stageDouyinD.platformExtensions, true);
assert.equal("currentPlatformCommercialBaselineClosed" in manifest.godotSdk.stageDouyinE, false);
assert.equal("finalCommercialClosed" in manifest.godotSdk.stageDouyinE, false);
assert.equal("matrixClosed" in manifest.godotSdk.stageDouyinE, false);
assert.equal(manifest.commercialBoundary.noGameBusinessLogic, true);
assert.equal(manifest.commercialBoundary.noCanvasBusinessRedraw, true);
assert.equal(manifest.commercialBoundary.noFallbackAsCommercialResult, true);
assert.equal(manifest.profile.name, "runtime-probe");
assert.equal(manifest.profile.godotMainScene, "res://scenes/runtime_probe/runtime_probe.tscn");
assert.equal(manifest.profile.projectId, miniGameProjectConfig.projectId);
assert.equal(
  manifest.profile.projectConfigSha256,
  sha256File(path.join(root, "godot-js-bridge-demo", "godottsx.minigame.json")),
);
assert.equal(manifest.godot.mainPack, "godot/index.pck");
assert.equal(manifest.godot.packagedMainPack, "godot/index.bin");
assert.equal(manifest.godot.mainScene, "res://scenes/runtime_probe/runtime_probe.tscn");
assert.equal(manifest.godot.renderStrategy.mode, "godot-webgl-direct");

for (const relative of collectJs(packageDir)) {
  const filePath = path.join(packageDir, relative);
  const source = fs.readFileSync(filePath, "utf8");
  assertNoMiniGameNodeProtocolImports(relative, source);
  assert.doesNotThrow(() => new vm.Script(source, { filename: filePath }), `${relative} should parse.`);
}

const gameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
assert.match(gameJs, /__godottsxRuntimeLogs/);
assert.match(gameJs, /__godottsxRecordRuntimeLog/);
assert.match(gameJs, /exposeRuntimeDiagnostics/);
assert.match(gameJs, /root\.GameGlobal/);
assert.match(gameJs, /typeof GameGlobal !== "undefined"/);
assert.match(gameJs, /gameGlobal\.__godottsxCreateCanvas/);
assert.match(gameJs, /gameGlobal\.__godottsxGodotCanvas = canvas/);
assert.match(gameJs, /typeof tt !== "undefined" && tt && typeof tt\.createCanvas === "function"/);
assert.match(gameJs, /function createDouyinPlatformCanvas\(id\)/);
assert.match(gameJs, /__godottsxGetRuntimeLogs/);
assert.match(gameJs, /__godottsxLatestRuntimeLog/);
assert.match(gameJs, /__godottsxReceiveGodotEvent/);
assert.match(gameJs, /douyin-godot-boot-started/);
assert.match(gameJs, /name: "runtime-probe"/);
assert.match(gameJs, /godotMainScene: "res:\/\/scenes\/runtime_probe\/runtime_probe\.tscn"/);
assert.match(gameJs, /require\("\.\/godot-sdk\/index\.js"\)/);
assert.match(gameJs, /require\("\.\/adapter\/godottsx-minigame-compat\.js"\)/);
assert.match(gameJs, /require\("\.\/adapter\/douyin-godot-adapter\.js"\)/);
assert.match(gameJs, /require\("\.\/godot\/index\.js"\)/);
assert.match(gameJs, /root\.Engine/);
assert.match(gameJs, /new Engine/);
if (isStaticSingleWasmPackage) {
  assert.match(gameJs, /staticSingleWasm:\s*true/, "Douyin static single-WASM package must set staticSingleWasm: true.");
  assert.match(gameJs, /gdextensionLibs:\s*\[\]/, "Douyin static single-WASM package must not request dynamic gdextensionLibs.");
} else {
  assert.match(
    gameJs,
    /gdextensionLibs:\s*\[\s*"godot\/godottsx_runtime\.wasm"\s*\]/,
    "Douyin package must pass the audited GDExtension side module path to Godot Engine.",
  );
}
assert.match(gameJs, /engine\.startGame\(\)/);
assert.match(gameJs, /engine-created/);
assert.match(gameJs, /godot-started/);
assert.match(gameJs, /godottsx-startup-summary/);
assert.doesNotMatch(gameJs, /shouldRunTypedAbiSmoke|isDouyinDevtoolsRuntime|__godottsxForceTypedAbiSmoke|manual-commercial-runtime/);
assert.match(gameJs, /function waitForGodotTypedAbiDispatcher\(\)/);
assert.match(gameJs, /function validateTypedAbiV2Contract\(\)/);
assert.match(gameJs, /typed-abi-v2-contract-started/);
assert.match(gameJs, /typed-abi-v2-contract-passed/);
assert.match(gameJs, /typed-abi-v2-continuation-probe-passed/);
assert.match(gameJs, /continuationProbe:\s*"passed"/);
assert.match(gameJs, /continuationProbeSideEffectCount:\s*1/);
assert.match(gameJs, /typed-abi-v2-contract-failed/);
assert.doesNotMatch(gameJs, /typed-abi-smoke/);
assert.match(gameJs, /elapsedMs:\s*validationCompletedAt - validationStartedAt/);
assert.match(gameJs, /abiVersion:\s*bridge\.abiVersion/);
assert.match(gameJs, /capabilities:\s*bridge\.capabilities/);
assert.match(gameJs, /runtimeId:\s*bridge\.runtimeId/);
assert.match(gameJs, /function resolveGodotTypedAbiBridge\(\)/);
assert.match(gameJs, /sdk\.createTypedAbiBridge\(\{ module: module \}\)/);
assert.match(gameJs, /__godottsxGodotModule/);
assert.match(gameJs, /__godottsxDynamicLibraryExports/);
assert.match(gameJs, /sideExports\.godottsx_typed_abi_version/);
assert.match(gameJs, /sideExports\.godottsx_typed_abi_capabilities/);
assert.match(gameJs, /sideExports\.godottsx_typed_abi_runtime_id/);
assert.doesNotMatch(gameJs, /root\.__godottsxGodotWasmModule\s*=\s*bridge/);
assert.doesNotMatch(gameJs, /requiredSmoke/);
assert.match(gameJs, /schemaVersion:\s*1|schemaVersion":\s*1/);
assert.match(gameJs, /douyin-jsvm/);
assert.match(gameJs, /minigame-host/);
assert.match(gameJs, /typescript/);
assert.match(gameJs, /godot-webgl-direct/);
assert.match(gameJs, /dispatcherBackend:\s*"web-wasm-typed-abi"/);
assert.match(gameJs, /abiVersion:\s*bridge\.abiVersion/);
assert.match(gameJs, /shouldPrintRuntimeLog/);
assert.match(gameJs, /function isCommercialEvidenceRuntimeLog\(entry\)/);
assert.match(
  gameJs,
  /isCommercialEvidenceRuntimeLog\(entry\)[\s\S]*entry\.source === "typed-abi-v2-contract-started"[\s\S]*entry\.source === "typed-abi-v2-contract-passed"[\s\S]*entry\.source === "typed-abi-v2-contract-failed"/,
  "Douyin final evidence logs must be printed without relying on CDP debug injection.",
);
assert.doesNotMatch(
  gameJs,
  /function isCommercialEvidenceRuntimeLog\(entry\)[\s\S]*entry\.source === "godot-render-diagnostic"/,
  "Douyin normal commercial Console must not print per-frame Godot render diagnostics by default.",
);
assert.match(gameJs, /__godottsxDebugRuntimeLogs/);
assert.doesNotMatch(gameJs, /scheduleRuntimeDiagnostics\(canvas\)/);
assert.doesNotMatch(gameJs, /douyin-runtime-snapshot/);
assert.doesNotMatch(gameJs, /installGodotJsBehaviourRuntime/);
assert.doesNotMatch(gameJs, /createGodotJsBehaviourHost/);
assert.match(gameJs, /function installGodotEventReceiverRoots\(\)/);
assert.match(gameJs, /root\.__godottsxReceiveGodotEvent\s*=\s*receiveGodotEvent/);
assert.match(gameJs, /douyinWindow\["__godottsxReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
assert.match(gameJs, /gameGlobal\["__godottsxReceiveGodotEvent"\]\s*=\s*receiveGodotEvent/);
assert.doesNotMatch(gameJs, /installGodotJsBehaviourInputHooks/);
assert.doesNotMatch(gameJs, /tt\.onTouchStart[\s\S]*dispatchGodotJsBehaviourEvent/);
assert.doesNotMatch(gameJs, /wechat\.touch_start/);
assert.doesNotMatch(
  gameJs,
  /context\.input|input:\s*\{\s*mouseDown|mouseDown|mouseUp|touchCount/,
  "Douyin commercial BehaviourHost context must not expose legacy host-owned input state.",
);
assert.doesNotMatch(gameJs, /shoot_ball|record_prescore|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);

const godotRuntimeJs = fs.readFileSync(path.join(packageDir, "godot/index.js"), "utf8");
assert.match(godotRuntimeJs, /__godottsxInstallGodotEngineCompat/);
assert.equal(
  (godotRuntimeJs.match(/function __godottsxCanUseEmscriptenInstantiateStreaming\(/g) || []).length,
  1,
  "Douyin Godot runtime must define the Emscripten streaming probe exactly once.",
);
assert.match(godotRuntimeJs, /__godottsxInitGodotModule\(module, moduleArg, config, startOptions\)/);
assert.match(godotRuntimeJs, /module\.initConfig\(runtimeConfig\)/);
assert.match(godotRuntimeJs, /module\.initFS\(persistentPaths\)/);
assert.match(godotRuntimeJs, /resolveGodotCanvas\(config, startOptions\)/);
assert.match(godotRuntimeJs, /__godottsxPreloadGodotMainPack/);
assert.match(godotRuntimeJs, /__godottsxInstantiateWasm/);
assert.match(godotRuntimeJs, /__godottsxGodotHasWebGL/);
assert.match(godotRuntimeJs, /__godottsxGodotRenderDiag/);
assert.match(godotRuntimeJs, /__godottsxCreateGodotWebGLContext/);
assert.match(godotRuntimeJs, /__godottsxSanitizeGodotWebGLContextAttributes/);
assert.match(godotRuntimeJs, /__godottsxResolveGodotCanvasTarget/);
assert.match(godotRuntimeJs, /__godottsxDisplayAlertSkipped/);
assert.match(godotRuntimeJs, /__godottsxGodotPwaDisabled/);
assert.doesNotMatch(godotRuntimeJs, /window\.alert\(GodotRuntime\.parseString\(p_text\)\)/);
assert.doesNotMatch(godotRuntimeJs, /navigator\.serviceWorker\.getRegistration\(\)/);

const adapterJs = fs.readFileSync(path.join(packageDir, "adapter/douyin-godot-adapter.js"), "utf8");
assert.match(adapterJs, /typeof GameGlobal !== 'undefined'/);
assert.match(adapterJs, /gameGlobal\.__godottsxCreateCanvas = root\.__godottsxCreateCanvas/);
assert.match(adapterJs, /gameGlobal\.__godottsxDouyinAdapterSnapshot = root\.__godottsxDouyinAdapterSnapshot/);
assert.match(adapterJs, /root\.fetch/);
assert.match(adapterJs, /installTouchLifecycle/);
assert.match(adapterJs, /douyin-input-lifecycle-event/);
assert.match(adapterJs, /fetchMiniGameFile/);
assert.match(adapterJs, /__godottsxNativeFetch/);
assert.match(adapterJs, /root\.fetch = fetchMiniGameFile/);
assert.match(adapterJs, /MiniResponse/);
assert.match(adapterJs, /\.\.\/mini-game-host\/shared-sdk\/minigame-binary-io\.js/);
assert.doesNotMatch(adapterJs, /function createDeflateDecoder\s*\(/);
assert.doesNotMatch(adapterJs, /function inflateRawBytes\s*\(/);
assert.doesNotMatch(adapterJs, /function MiniResponse\s*\(/);
assert.strictEqual(
  sha256File(path.join(packageDir, "mini-game-host/shared-sdk/minigame-binary-io.js")),
  sha256File(path.join(root, "mini-game-host/shared-sdk/minigame-binary-io.js")),
  "Packaged Douyin minigame-binary-io.js must match shared-sdk source.",
);
assert.match(adapterJs, /douyin-fetch-local-success/);
assert.match(adapterJs, /douyin-fetch-local-failed/);
assert.match(adapterJs, /\.bin/);

const compatJs = fs.readFileSync(path.join(packageDir, "adapter/godottsx-minigame-compat.js"), "utf8");
validateMiniGameCompatSandbox(compatJs);

const entryJs = fs.readFileSync(path.join(packageDir, "godottsx_minigame_js_resources/entry.mjs.js"), "utf8");
const resourcesManifest = JSON.parse(fs.readFileSync(path.join(packageDir, "godottsx_minigame_js_resources/godottsx.minigame-resources.json"), "utf8"));
assert.equal(resourcesManifest.commercial, true);
assert.equal(resourcesManifest.defaultResourceGenerated, false);
assert.equal(resourcesManifest.mode, "tsc");
assert.ok(resourcesManifest.resources.includes("entry.js"));
assert.ok(resourcesManifest.resources.includes("entry.mjs.js"));
assert.match(entryJs, /createGodotJsBehaviourHost/);
assert.match(entryJs, /ProbeController/);
assertNoShadowedJsBuiltinsInMiniGameResources(packageDir);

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

function assertTypedAbiV2Exports(filePath) {
  const module = new WebAssembly.Module(fs.readFileSync(filePath));
  const exports = new Set(WebAssembly.Module.exports(module).map(entry => entry.name));
  for (const name of [
    "godottsx_typed_abi_version",
    "godottsx_typed_abi_capabilities",
    "godottsx_typed_abi_runtime_id",
    "godottsx_typed_abi_dispatch_v2",
    "godottsx_typed_abi_resume_v2",
    "godottsx_typed_abi_discard_v2",
    "godottsx_typed_container_batch_read",
    "godottsx_typed_container_batch_write",
    "godottsx_typed_abi_alloc",
    "godottsx_typed_abi_free",
  ]) {
    assert.ok(exports.has(name), `抖音包内 Web Runtime 缺少 Typed ABI v2 导出：${name}`);
  }
}

function createExpectedTsBundleManifest() {
  return createTsBundleDescriptor({
    packageRoot: packageDir,
    source: expectedResourceSourceLabel(),
    manifest: "godottsx_minigame_js_resources/godottsx.minigame-resources.json",
  });
}

function expectedResourceSourceLabel() {
  return path.relative(
    root,
    path.resolve(root, "godot-js-bridge-demo", miniGameProjectConfig.resourceSourceDir),
  ).replace(/\\/g, "/");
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

function validateMiniGameCompatSandbox(source) {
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
    tt: {},
    __godottsxRecordRuntimeLog(level, sourceName, detail) {
      runtimeLogs.push({ level, source: sourceName, detail });
    },
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(source, sandbox, { filename: "adapter/godottsx-minigame-compat.js" });

  assert.equal(typeof sandbox.__godottsxLoadMiniGameModule, "function");
  assert.equal(sandbox.__godottsxLoadPuertsMiniGameModule, undefined);
  assert.deepEqual(
    sandbox.__godottsxLoadMiniGameModule("entry.mjs"),
    { modulePath: "./godottsx_minigame_js_resources/entry.mjs.js" },
  );
  assert.deepEqual(requiredModules, [
    "./godottsx_minigame_js_resources/entry.mjs.js",
  ]);
  assert.ok(runtimeLogs.some(entry => entry.source === "godottsx-minigame-compat-installed"));
}

function assertNoShadowedJsBuiltinsInMiniGameResources(targetPackageDir) {
  const resourcesDir = path.join(targetPackageDir, "godottsx_minigame_js_resources");
  const shadowedBuiltinsPattern =
    /(^|[;{\r\n])\s*(?:class|function|var|let|const)\s+(Object|Array|Function|Symbol|Reflect|Proxy|Error|TypeError|ReferenceError|RangeError|SyntaxError|JSON|RegExp|WeakRef|Crypto|CryptoKey|Performance|Promise|Map|Set|Math|Date|String|Number|Boolean)\b/;
  for (const relative of collectJs(resourcesDir)) {
    if (relative.startsWith("godot-script-slots/")) continue;
    const filePath = path.join(resourcesDir, relative);
    const content = fs.readFileSync(filePath, "utf8");
    const match = shadowedBuiltinsPattern.exec(content);
    assert.equal(
      match,
      null,
      `抖音小游戏 JS 资源不得声明遮蔽 JS 内置对象的符号 "${match ? match[2] : ""}"：${relative}`,
    );
  }
  const generatedPath = path.join(resourcesDir, "godottsx", "generated", "godot.typed.generated.js");
  const generatedSource = fs.readFileSync(generatedPath, "utf8");
  assert.match(generatedSource, /\bclass __GodotObject\b/, "生成 SDK 应将本地 Object 类重命名为 __GodotObject。");
  assert.match(generatedSource, /\bexports\.Object\s*=\s*__GodotObject\b/, "生成 SDK 必须继续导出 Object。");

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
    assert.equal(typeof mod.exports.Object, "function", `${label}: 导出的 Object 必须是构造函数。`);
    assert.notEqual(mod.exports.Object, Object, `${label}: 导出的 Object 必须是 Godot 类而非 JS Object。`);
    assert.equal(mod.exports.Object.name, "Object", `${label}: Object.name 必须保持为 "Object"。`);
    assert.equal(mod.exports.Object.typedClassId, 1000, `${label}: Object.typedClassId 必须保持为 1000。`);
    assert.equal(typeof mod.exports.Input, "function", `${label}: 导出的 Input 必须是构造函数。`);
    assert.equal(
      Object.getPrototypeOf(mod.exports.Input.prototype),
      mod.exports.Object.prototype,
      `${label}: Input 必须继承自 Godot Object。`,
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
  assert.equal(es5Error, undefined, `ES5 转译 godot.typed.generated.js 失败：${es5Error ? es5Error.messageText : ""}`);
  assert.equal(
    shadowedBuiltinsPattern.exec(es5Output.outputText),
    null,
    "ES5 转译后的 godot.typed.generated.js 不得变量提升 var Object 或遮蔽 JS 内置对象。",
  );
  verifyLoadedExports(es5Output.outputText, "ES5-hoisted");
}
