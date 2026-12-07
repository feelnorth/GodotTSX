"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const root = path.resolve(__dirname, "..");
assert.equal(process.platform, "win32");
const builder = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const settings = JSON.parse(fs.readFileSync(path.join(builder.moduleDir, "godottsx-v8-build-settings.json"), "utf8"));
const runDir = fs.mkdtempSync(path.join(root, ".generated-checks/v8-shared-dependency-compile-"));
const source = path.join(__dirname, "fixtures/windows-v8-shared-dependency/typed-array-order.cpp");
assert.ok(Array.isArray(settings.consumerArguments), "SCons must export the complete tokenized V8 consumer arguments");
assert.ok(path.isAbsolute(settings.compilerExecutable));
assert.ok(settings.compilerInclude.length > 0);
function compile(name, consumerArguments) {
  const object = path.join(runDir, name + ".obj");
  const args = ["/c", ...consumerArguments, source, "/Fo" + object];
  const result = cp.spawnSync(settings.compilerExecutable, args, {
    cwd: path.join(root, ".tools/godot-4.6.2-src"),
    env: { ...process.env, INCLUDE: settings.compilerInclude }, encoding: "utf8", windowsHide: true,
  });
  fs.writeFileSync(path.join(runDir, name + ".log"), String(result.stdout || "") + String(result.stderr || ""));
  return { status: result.status, error: result.error ? String(result.error) : null, objectExists: fs.existsSync(object), log: String(result.stdout || "") + String(result.stderr || "") };
}
// Removing the private preinclude must reproduce the actual C2990 boundary bug.
// Use the consumer flags emitted by SCons, not flags computed by this test.
const flags = settings.consumerArguments;
const negative = compile("without-forward-declarations", flags.filter(flag => !flag.startsWith("/FI")));
const positive = compile("actual-module-flags", flags);
fs.writeFileSync(path.join(runDir, "result.json"), JSON.stringify({ settings, negative, positive, timingCollected: false }, null, 2) + "\n");
assert.notEqual(negative.status, 0, "Control must reproduce the header ordering failure");
assert.match(negative.log, /C2990/);
assert.equal(positive.status, 0, "Actual module compiler flags must compile Godot-first TypedArray declarations; evidence: " + runDir);
assert.equal(positive.objectExists, true);
console.log(JSON.stringify({ ok: true, negativeControlRejected: true, actualModuleFlagsCompiled: true, timingCollected: false, runDir }));
