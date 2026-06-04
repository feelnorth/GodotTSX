#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sharedDir = path.join(root, "mini-game-host", "shared-sdk");
const requiredSharedFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "platform-contract.js",
  "task.js",
  "resource.js",
  "capability-matrix.js",
];

for (const fileName of requiredSharedFiles) {
  const filePath = path.join(sharedDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist in shared SDK.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const response = loadUmd(path.join(sharedDir, "response.js"));
const util = loadUmd(path.join(sharedDir, "util.js"));
const utils = loadUmd(path.join(sharedDir, "utils.js"));
const canvasContext = loadUmd(path.join(sharedDir, "canvas-context.js"));
const contract = loadUmd(path.join(sharedDir, "platform-contract.js"));
const task = loadUmd(path.join(sharedDir, "task.js"));
const resource = loadUmd(path.join(sharedDir, "resource.js"));
const capabilityMatrix = loadUmd(path.join(sharedDir, "capability-matrix.js"));
const wechatResponse = loadUmd(path.join(root, "wechat-host", "godot-sdk", "response.js"));
const wechatUtil = loadUmd(path.join(root, "wechat-host", "godot-sdk", "util.js"));
const wechatUtils = loadUmd(path.join(root, "wechat-host", "godot-sdk", "utils.js"));
const wechatCanvasContext = loadUmd(path.join(root, "wechat-host", "godot-sdk", "canvas-context.js"));

assert.deepEqual(JSON.parse(JSON.stringify(response.ok({ ready: true }))), { ok: true, value: { ready: true } });
assert.equal(response.unavailable("tt.request").code, "PLATFORM_API_UNAVAILABLE");
assert.equal(util.normalizePath("user://a/../b.txt"), "user://b.txt");

const events = utils.createEventRegistry();
let count = 0;
const off = events.on("show", () => { count += 1; }).value;
events.emit("show", {});
off();
events.emit("show", {});
assert.equal(count, 1);

assert.equal(canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(canvasContext.assertNoBusinessRedraw({ usage: "engine-host" }).ok, true);
assert.equal(wechatResponse.ok("x").ok, response.ok("x").ok);
assert.equal(wechatResponse.unavailable("wx.request").code, response.unavailable("wx.request").code);
assert.equal(wechatUtil.normalizePath("a//b/../c.txt"), util.normalizePath("a//b/../c.txt"));
assert.equal(wechatUtil.trimSlashes("/a/b/"), "a/b");
assert.equal(wechatUtil.toNumber("42", 0), 42);
assert.equal(wechatUtil.isPlainObject({ ready: true }), true);
assert.equal(wechatUtils.hasWxApi({ showToast() {} }, "showToast"), true);
assert.equal(wechatCanvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");

const rawTask = {
  abortCount: 0,
  abort() { this.abortCount += 1; },
  onProgressUpdate(handler) { this.progressHandler = handler; },
  offProgressUpdate(handler) { if (this.progressHandler === handler) this.progressHandler = null; },
};
const wrappedTask = task.createMiniGameTask({ type: "download", nativeTask: rawTask }).value;
assert.match(wrappedTask.id, /^download-/);
assert.equal(wrappedTask.onProgressUpdate(() => {}).ok, true);
assert.equal(wrappedTask.abort().ok, true);
assert.equal(rawTask.abortCount, 1);
assert.equal(wrappedTask.getState().value.aborted, true);

assert.equal(resource.classifyResourcePath("res://scenes/main.tscn").value.kind, "package");
assert.equal(resource.classifyResourcePath("user://save.json").value.kind, "user");
assert.equal(resource.classifyResourcePath("https://example.test/a.png").value.kind, "remote");
assert.match(resource.createCacheKey("res://a.png").value, /^asset:/);
assert.deepEqual(JSON.parse(JSON.stringify(resource.describeFile({ path: "ttfile://usr/a.bin", size: 12, digest: "abc" }).value)), {
  path: "ttfile://usr/a.bin",
  size: 12,
  digest: "abc",
});

const matrixRow = capabilityMatrix.createCapabilityRow({
  platform: "douyin",
  stage: "B",
  group: "networkTask",
  status: "真实实现",
  command: "test:douyin-core-api-stage-b",
}).value;
assert.equal(matrixRow.group, "networkTask");
assert.equal(capabilityMatrix.assertMatrixClosed([matrixRow]).ok, true);
assert.ok(capabilityMatrix.STATUSES.includes("真实实现"));
assert.ok(capabilityMatrix.STATUSES.includes("Godot 替代"));
assert.ok(capabilityMatrix.STATUSES.includes("平台不支持明确失败"));
assert.ok(capabilityMatrix.STATUSES.includes("方法表覆盖"));
assert.ok(capabilityMatrix.STATUSES.includes("待实现"));
assert.equal(capabilityMatrix.assertMatrixClosed([{ status: "待实现", group: "x" }]).code, "CAPABILITY_MATRIX_OPEN");
assert.equal(capabilityMatrix.assertCommercialClosed([matrixRow]).ok, true);
assert.equal(
  capabilityMatrix.assertCommercialClosed([{ status: "方法表覆盖", group: "wx-api" }]).code,
  "CAPABILITY_MATRIX_NOT_COMMERCIAL",
);
assert.equal(
  capabilityMatrix.assertCommercialClosed([{ status: "待实现", group: "ad" }]).code,
  "CAPABILITY_MATRIX_OPEN",
);

assert.deepEqual(JSON.parse(JSON.stringify(contract.PLATFORMS)), ["wechat", "douyin"]);
assert.ok(contract.CAPABILITY_GROUPS.includes("lifecycle"));
assert.ok(contract.CAPABILITY_GROUPS.includes("canvas"));
assert.ok(contract.CAPABILITY_GROUPS.includes("networkTask"));
assert.ok(contract.CAPABILITY_GROUPS.includes("openCapabilities"));
assert.ok(contract.CAPABILITY_GROUPS.includes("commercialRelease"));
assert.equal(contract.createPlatformSnapshot({ platformId: "douyin", apiNamespace: "tt" }).value.platformId, "douyin");
assert.equal(contract.validatePlatformSnapshot({ platformId: "douyin", apiNamespace: "tt", capabilities: { lifecycle: true } }).ok, true);
assert.equal(contract.validatePlatformSnapshot({ platformId: "wechat", apiNamespace: "tt" }).code, "PLATFORM_NAMESPACE_MISMATCH");
assert.equal(contract.validateStageSnapshot({
  platformId: "douyin",
  stages: { STAGE_DOUYIN_B: true, STAGE_DOUYIN_C: true, STAGE_DOUYIN_D: true, STAGE_DOUYIN_E: false },
}).ok, true);
assert.equal(contract.validateStageSnapshot({
  platformId: "douyin",
  stages: { STAGE_DOUYIN_B: true, STAGE_DOUYIN_C: true, STAGE_DOUYIN_D: true },
}).code, "STAGE_SNAPSHOT_INCOMPLETE");

for (const fileName of requiredSharedFiles) {
  const source = fs.readFileSync(path.join(sharedDir, fileName), "utf8");
  assert.equal(/\bwx\./.test(source), false, `${fileName} should not call wx directly.`);
  assert.equal(/\btt\./.test(source), false, `${fileName} should not call tt directly.`);
}

console.log("Mini-game platform contract regression passed.");

function loadUmd(filePath) {
  const cache = new Map();
  const context = vm.createContext({ console, globalThis: null });
  context.globalThis = context;
  return loadUmdInContext(filePath, cache, context);
}

function loadUmdInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  if (cache.has(resolvedPath)) {
    return cache.get(resolvedPath).exports;
  }
  const module = { exports: {} };
  cache.set(resolvedPath, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => {
    if (request.startsWith("node:")) {
      return require(request);
    }
    return loadUmdInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  };
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}
