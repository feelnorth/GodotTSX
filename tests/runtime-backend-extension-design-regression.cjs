#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const matrix = runtimeBackend.createNativeRuntimeCapabilityMatrix();
assert.equal(matrix.editor.quickjsNg.implemented, true);
assert.equal(matrix.windows.quickjsNg.implemented, true);
assert.equal(matrix.android.quickjsNg.implemented, true);
assert.equal(matrix.ios.javascriptCore.implemented, false);
assert.equal(matrix.macos.javascriptCore.implemented, false);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "v8" }),
  /native_engine_not_implemented/
);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "javascriptcore" }),
  /native_engine_not_implemented/
);

console.log("Runtime backend extension design regression passed.");
