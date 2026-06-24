#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const guardedAdapters = [
  "wechat-host/wechat-godot-adapter.js",
  "douyin-host/douyin-godot-adapter.js",
];

const forbiddenBusinessBypassPatterns = [
  /\bGodotJsBehaviourHost\b/,
  /\bdispatchGodotJsBehaviourEvent\b/,
  /\bcreateGodotJsBehaviourHost\b/,
  /\bcontext\.input\b/,
  /\bwechat\.touch_(?:start|move|end|cancel)\b/,
  /\bdouyin\.touch_(?:start|move|end|cancel)\b/,
  /\bBasketballController\b/,
  /\bdrawBasketball\b/,
  /\bshootBall\b/,
  /\bfireBall\b/,
  /\bshoot_ball\b/,
];

for (const relativePath of guardedAdapters) {
  const source = read(relativePath);
  assertNoForbiddenBusinessBypass(relativePath, source);
}

const wechatAdapter = read("wechat-host/wechat-godot-adapter.js");
assert.match(wechatAdapter, /registerWxEvent\("onTouchStart", "touchstart", createTouchEvent\)/);
assert.match(wechatAdapter, /registerWxEvent\("onTouchMove", "touchmove", createTouchEvent\)/);
assert.match(wechatAdapter, /registerWxEvent\("onTouchEnd", "touchend", createTouchEvent\)/);
assert.match(wechatAdapter, /registerWxEvent\("onTouchCancel", "touchcancel", createTouchEvent\)/);
assert.match(wechatAdapter, /function dispatchWechatHostEvent\(event\)/);
assert.match(wechatAdapter, /function dispatchWechatHostEventToTarget\(target, event, targetName\)/);
assert.match(wechatAdapter, /__jsbradgeDispatchEventWrapper/);
assert.match(wechatAdapter, /dispatchEvent\.call\(target, event\)/);
assert.match(wechatAdapter, /dispatch\(target, event\)/);
assert.match(wechatAdapter, /dispatchWechatHostEventToTarget\(canvas, event, "canvas"\)/);
assert.match(wechatAdapter, /dispatchWechatHostEventToTarget\(document, event, "document"\)/);
assert.match(wechatAdapter, /dispatchWechatHostEventToTarget\(root, event, "window"\)/);

const douyinAdapter = read("douyin-host/douyin-godot-adapter.js");
assert.match(douyinAdapter, /bindTouchLifecycle\('onTouchStart', 'touchstart'\)/);
assert.match(douyinAdapter, /bindTouchLifecycle\('onTouchMove', 'touchmove'\)/);
assert.match(douyinAdapter, /bindTouchLifecycle\('onTouchEnd', 'touchend'\)/);
assert.match(douyinAdapter, /bindTouchLifecycle\('onTouchCancel', 'touchcancel'\)/);
assert.match(douyinAdapter, /canvas\.dispatchEvent\(normalized\)/);
assert.match(douyinAdapter, /dispatchEvent\(normalized\)/);

const commercialAcceptance = read("tests/cross-platform-commercial-acceptance.cjs");
assert.match(
  commercialAcceptance,
  /test:adapter-puerts-parity-audit/,
  "跨平台商业验收必须显式执行 Puerts parity source guard，避免只依赖文档审计。",
);

console.log("Adapter Puerts parity source guard passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertNoForbiddenBusinessBypass(relativePath, source) {
  for (const pattern of forbiddenBusinessBypassPatterns) {
    assert.doesNotMatch(
      source,
      pattern,
      `${relativePath} must not contain host-side TS business/input bypass pattern ${pattern}.`,
    );
  }
}
