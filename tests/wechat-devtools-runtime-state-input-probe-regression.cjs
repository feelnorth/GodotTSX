#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeLogScript = fs.readFileSync(path.join(root, "tests", "run-wechat-devtools-runtime-log.cjs"), "utf8");

assert.match(
  runtimeLogScript,
  /function findJsBradgeInputProbeState\(root\)/,
  "WeChat DevTools runtime state must resolve the adapter input probe across mini-game globals.",
);
assert.match(
  runtimeLogScript,
  /const inputProbeState = findJsBradgeInputProbeState\(root\);/,
  "WeChat DevTools runtime state must use the shared input probe resolver.",
);
assert.match(
  runtimeLogScript,
  /addCandidate\(readValue\(root, "wx"\)\);/,
  "WeChat DevTools runtime state must check the host wx object for the adapter input probe.",
);
assert.match(
  runtimeLogScript,
  /addCandidate\(readValue\(root, "console"\)\);/,
  "WeChat DevTools runtime state must check the host console object for the adapter input probe.",
);
assert.match(
  runtimeLogScript,
  /inputProbe:\s*typeof inputProbeState === "function"\s*\?\s*inputProbeState\(\)\s*:\s*null/,
  "WeChat DevTools runtime state must expose adapter input probe details for real click diagnostics.",
);
assert.match(
  runtimeLogScript,
  /await assertRemoteAssetsReachCurrentPackage\(env,\s*result\);/,
  "WeChat DevTools runtime gate must verify remote asset downloads before launching DevTools.",
);
assert.match(
  runtimeLogScript,
  /function assertRemoteAssetsReachCurrentPackage\(/,
  "WeChat DevTools runtime gate must reject stale remote Godot resources with package-manifest hash evidence.",
);
assert.match(
  runtimeLogScript,
  /remote-asset-stale/,
  "WeChat DevTools runtime gate must write a clear stale remote asset diagnostic instead of silently opening old resources.",
);

console.log("WeChat DevTools runtime state input probe regression passed.");
