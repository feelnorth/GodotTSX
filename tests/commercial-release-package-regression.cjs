#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const manifestPath = ".generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json";

assert.equal(
  packageJson.scripts["build:commercial-release-package"],
  "node tools/commercial-release-package/build-release-package.cjs",
);
assert.equal(
  packageJson.scripts["validate:commercial-release-package"],
  "node tools/commercial-release-package/validate-release-package.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-release-package"],
  "npm run build && npm run build:commercial-release-package && npm run validate:commercial-release-package && node tests/commercial-release-package-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-release-package/,
  "商业总门禁必须覆盖发布包 manifest。",
);

const result = childProcess.spawnSync(process.execPath, [
  path.join(root, "tools", "commercial-release-package", "build-release-package.cjs"),
], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);

const validateResult = childProcess.spawnSync(process.execPath, [
  path.join(root, "tools", "commercial-release-package", "validate-release-package.cjs"),
], {
  cwd: root,
  encoding: "utf8",
});
if (validateResult.stdout) process.stdout.write(validateResult.stdout);
if (validateResult.stderr) process.stderr.write(validateResult.stderr);
if (validateResult.error) throw validateResult.error;
assert.equal(validateResult.status, 0, validateResult.stderr || validateResult.stdout);

const manifest = readJson(manifestPath);
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.packageName, "JsBradge");
assert.equal(manifest.releaseType, "commercial-sdk");
assert.equal(manifest.artifacts.jsSdk.entry, "dist/js-core/index.js");
assert.equal(manifest.artifacts.jsSdk.types, "dist/js-core/index.d.ts");
assert.ok(
  manifest.artifacts.jsSdk.sourceEntrypoints.includes("js-core/godot-typed-api.ts"),
  "商业 JS SDK 必须显式发布 typed API 源入口。",
);
assert.ok(manifest.artifacts.godotPlugin);
assert.ok(manifest.artifacts.nativeRuntime);
assert.ok(manifest.artifacts.minigameAdapters.includes("tools/package-wechat-minigame"));
assert.ok(manifest.artifacts.minigameAdapters.includes("tools/package-douyin-minigame"));
assert.ok(manifest.artifacts.minigameAdapterEntrypoints.includes("tools/package-wechat-minigame/package-wechat-minigame.cjs"));
assert.ok(manifest.artifacts.minigameAdapterEntrypoints.includes("tools/package-douyin-minigame/package-douyin-minigame.cjs"));
assert.equal(
  Array.isArray(manifest.artifacts.samples) && manifest.artifacts.samples.includes("godot-js-bridge-demo"),
  false,
  "商业发布 manifest 不能用整个 godot-js-bridge-demo 目录作为样例边界，避免把旧 PAPI/GDScript 对照资源误发布。",
);
assert.ok(Array.isArray(manifest.artifacts.sampleProjects));
assert.ok(manifest.artifacts.sampleProjects.some(project => project.name === "godot-js-bridge-demo"));
const demoSample = manifest.artifacts.sampleProjects.find(project => project.name === "godot-js-bridge-demo");
assert.ok(demoSample.includes.includes("godot-js-bridge-demo/project.godot"));
assert.ok(demoSample.includes.includes("godot-js-bridge-demo/scenes/basketball"));
assert.ok(demoSample.excludes.includes("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"));
assert.ok(demoSample.excludes.includes("godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd"));
assert.ok(demoSample.excludes.includes("godot-js-bridge-demo/native-js/puerts-basketball/Base/godot.js"));
assert.ok(manifest.legacyExcluded.papi.includes("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp"));
assert.ok(manifest.legacyExcluded.papi.includes("js-core/godot-papi-runtime.ts"));
assert.ok(manifest.legacyExcluded.papi.includes("js-core/godot-api.ts"));
assert.equal(manifest.docs.runtimeBackends, "docs/product/runtime-backends.md");
assert.equal(manifest.docs.releaseChecklist, "docs/product/release-checklist.md");
assert.equal(manifest.docs.godotEditorWorkflow, "docs/product/godot-editor-workflow.md");
assert.equal(manifest.docs.debugging, "docs/product/debugging.md");

for (const relativePath of collectManifestPaths(manifest)) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `发布包路径必须存在：${relativePath}`);
}

for (const docPath of Object.values(manifest.docs)) {
  const text = readText(docPath);
  assert.match(text, /JsBradge/);
  assert.doesNotMatch(text, /MVP|placeholder|stub/i);
}

for (const relativePath of collectCommercialSourcePaths(manifest)) {
  const text = readText(relativePath);
  assert.doesNotMatch(text, /papi\.object\.(call|get|set)/, `${relativePath} 不能包含 PAPI object 热路径。`);
  assert.doesNotMatch(text, /jsbradge-papi-dispatch-v1/, `${relativePath} 不能包含旧 PAPI dispatcher contract。`);
  assert.doesNotMatch(text, /NativeGodotPapiDispatcher/, `${relativePath} 不能包含旧 native PAPI dispatcher。`);
}

console.log("商业发布包 manifest 回归门禁通过。");

function collectManifestPaths(manifest) {
  return [
    manifest.artifacts.godotPlugin,
    manifest.artifacts.nativeRuntime,
    manifest.artifacts.jsSdk.entry,
    manifest.artifacts.jsSdk.types,
    ...manifest.artifacts.jsSdk.sourceEntrypoints,
    ...manifest.artifacts.minigameAdapters,
    ...manifest.artifacts.minigameAdapterEntrypoints,
    ...manifest.artifacts.sampleProjects.flatMap(project => project.includes),
    ...Object.values(manifest.docs),
  ];
}

function collectCommercialSourcePaths(manifest) {
  return [
    ...manifest.artifacts.jsSdk.sourceEntrypoints,
    ...manifest.artifacts.minigameAdapterEntrypoints,
  ];
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
