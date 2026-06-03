#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");

const badDir = path.join(root, "tmp-commercial-boundary-bad");
fs.rmSync(badDir, { recursive: true, force: true });
fs.mkdirSync(badDir, { recursive: true });
fs.writeFileSync(path.join(badDir, "game.js"), `
  wx.onTouchStart(function (event) {
    dispatchGodotJsBehaviourTouchEvent("wechat.touch_start", event);
  });
  function startPapiVisualDemo() {}
  const fallbackSpec = {};
`, "utf8");

const bad = scanCommercialBoundary({ rootDir: badDir, commercial: true });
assert.equal(bad.ok, false);
assert.ok(bad.violations.some(v => v.code === "DIRECT_PLATFORM_INPUT_TO_TS"));
assert.ok(bad.violations.some(v => v.code === "VISUAL_FALLBACK_PATH"));

const goodDir = path.join(root, "tmp-commercial-boundary-good");
fs.rmSync(goodDir, { recursive: true, force: true });
fs.mkdirSync(goodDir, { recursive: true });
fs.writeFileSync(path.join(goodDir, "game.js"), `
  require("./adapter/wechat-godot-adapter.js");
  require("./godot/index.js");
`, "utf8");

const good = scanCommercialBoundary({ rootDir: goodDir, commercial: true });
assert.equal(good.ok, true);
assert.deepEqual(good.violations, []);

fs.rmSync(badDir, { recursive: true, force: true });
fs.rmSync(goodDir, { recursive: true, force: true });

console.log("Commercial package boundary regression passed.");
