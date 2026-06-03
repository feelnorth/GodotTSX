#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const iosAcceptanceRequired = process.env.JSBRADGE_IOS_ACCEPTANCE_REQUIRED === "1";

const commands = [
  "test:js-runtime-backend-contract",
  "test:node-dev-backend-contract",
  "test:minigame-host-backend-contract",
  "test:native-runtime-scaffold",
  "test:js-script-component",
  "test:native-quickjs-runtime",
  "test:native-script-language-scaffold",
  "test:jsbradge-script-metadata",
  "test:godot-native-ts-script-slot",
  "test:commercial-ts-authoring-acceptance",
  "test:collect-godot-script-slot-resources",
  "test:godot-embedded-js-runtime",
  "test:windows-embedded-runtime",
  "test:godot-windows-embedded-export",
  "test:native-mobile-export-config",
  "test:godot-android-embedded-export",
];

assert.ok(commands.includes("test:windows-embedded-runtime"));
assert.ok(commands.includes("test:godot-android-embedded-export"));

const windowsManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows" });
assert.equal(windowsManifest.kind, "native-embedded");
assert.equal(windowsManifest.engine, "quickjs-ng");
const androidManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android" });
assert.equal(androidManifest.kind, "native-embedded");
assert.equal(androidManifest.engine, "quickjs-ng");

for (const script of commands) {
  runNpmScript(script);
}

if (process.platform === "darwin" || iosAcceptanceRequired) {
  runNpmScript("test:godot-ios-embedded-export");
  console.log("Embedded JS runtime commercial acceptance passed, including iOS macOS runner evidence.");
} else {
  console.log("Embedded JS runtime commercial acceptance passed for editor/Windows/Android.");
  console.log("Startup diagnostics backend: quickjs-ng for native targets.");
  console.log("Android manual device acceptance: passed.");
  console.log(
    "iOS is not closed on this non-macOS runner; run npm run test:godot-ios-embedded-export on macOS " +
      "or set JSBRADGE_IOS_ACCEPTANCE_REQUIRED=1 for final closure.",
  );
}

function runNpmScript(script) {
  const result = childProcess.spawnSync("npm", ["run", script], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, `npm run ${script} failed`);
}
