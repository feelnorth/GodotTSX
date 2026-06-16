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
  "npm run build:commercial-release-package && npm run validate:commercial-release-package && node tests/commercial-release-package-regression.cjs",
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
assert.ok(manifest.artifacts.godotPlugin);
assert.ok(manifest.artifacts.nativeRuntime);
assert.ok(manifest.artifacts.minigameAdapters.includes("tools/package-wechat-minigame"));
assert.ok(manifest.artifacts.minigameAdapters.includes("tools/package-douyin-minigame"));
assert.ok(manifest.artifacts.samples.includes("godot-js-bridge-demo"));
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

console.log("商业发布包 manifest 回归门禁通过。");

function collectManifestPaths(manifest) {
  return [
    manifest.artifacts.godotPlugin,
    manifest.artifacts.nativeRuntime,
    ...manifest.artifacts.minigameAdapters,
    ...manifest.artifacts.samples,
    ...Object.values(manifest.docs),
  ];
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}

