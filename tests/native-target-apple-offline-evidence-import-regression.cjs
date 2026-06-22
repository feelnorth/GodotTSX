#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const importer = path.join(root, "tools", "native-target-platform-evidence", "import-apple-target-evidence.cjs");
const packageJson = require(path.join(root, "package.json"));

assert.equal(
  packageJson.scripts["import:native-target-apple-evidence"],
  "node tools/native-target-platform-evidence/import-apple-target-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-target-apple-offline-evidence-import"],
  "node tests/native-target-apple-offline-evidence-import-regression.cjs",
);
assert.ok(fs.existsSync(importer), "native target Apple offline evidence importer must exist");

const tmp = path.join(root, ".generated-checks", "native-target-apple-offline-import-fixture");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const startupLog = path.join(tmp, "startup.log");
fs.writeFileSync(startupLog, [
  "[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-typed-binding",
  "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed",
  "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok",
  "",
].join("\n"), "utf8");

const missingPlatform = childProcess.spawnSync(process.execPath, [importer], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingPlatform.status, 0);
assert.match(`${missingPlatform.stdout}${missingPlatform.stderr}`, /--platform/);

const badPlatform = childProcess.spawnSync(process.execPath, [
  importer,
  "--platform", "android",
  "--artifact", path.join(tmp, "missing.ipa"),
  "--startup-log", startupLog,
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badPlatform.status, 0);
assert.match(`${badPlatform.stdout}${badPlatform.stderr}`, /ios|macos/i);

const wrongRuntimeLog = childProcess.spawnSync(process.execPath, [
  importer,
  "--platform", "ios",
  "--artifact", path.join(tmp, "missing.ipa"),
  "--startup-log", startupLog,
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(wrongRuntimeLog.status, 0);
assert.match(`${wrongRuntimeLog.stdout}${wrongRuntimeLog.stderr}`, /runtimeBackend=quickjs-ng/);

console.log("native target Apple offline evidence import regression passed.");
