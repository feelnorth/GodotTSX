#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const preflight = path.join(root, "tools", "commercial-final-acceptance-report", "preflight-final-evidence-package.cjs");

assert.equal(
  packageJson.scripts["preflight:commercial-final-evidence-package"],
  "node tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
);
assert.ok(fs.existsSync(preflight), "final evidence preflight tool must exist.");

const result = childProcess.spawnSync(process.execPath, [preflight], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: "",
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: "",
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: "",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: "",
  },
});

assert.notEqual(result.status, 0, "preflight must fail when required evidence inputs are not configured.");
const output = `${result.stdout}\n${result.stderr}`;
assert.match(output, /最终商业证据预检未通过/);
assert.match(output, /JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(output, /JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR/);
assert.match(output, /JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(output, /JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR/);
assert.match(output, /JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR/);
assert.match(output, /current-baseline-manual-recheck=closed/);
assert.match(output, /npm run collect:native-v8-target-evidence/);
assert.match(output, /npm run collect:native-v8-windows-target-evidence/);
assert.match(output, /npm run collect:native-v8-android-device-evidence/);
assert.match(output, /npm run collect:native-target-platform-evidence/);
assert.match(output, /npm run collect:native-target-ios-evidence/);
assert.match(output, /npm run collect:native-target-macos-evidence/);
assert.match(output, /npm run collect:native-jsc-target-evidence/);
assert.match(output, /npm run collect:native-jsc-ios-target-evidence/);
assert.match(output, /npm run collect:native-jsc-macos-target-evidence/);
assert.match(output, /runtimeBackend=javascriptcore/);
assert.match(output, /Windows x64/);
assert.match(output, /Android arm64-v8a/);
assert.match(output, /targetArchitecture=x64/);
assert.match(output, /targetArchitecture=arm64-v8a/);
assert.match(output, /targetArchitecture=arm64/);
assert.match(output, /targetArchitecture=universal/);
assert.match(output, /npm run validate:commercial-final-evidence-package/);
assert.doesNotMatch(output, /最终商业证据预检已通过/);

console.log("Commercial final evidence preflight regression passed.");
