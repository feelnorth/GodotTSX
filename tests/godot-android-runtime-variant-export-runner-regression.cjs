#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runner = fs.readFileSync(path.join(root, "tests", "run-godot-android-embedded-export.cjs"), "utf8");

assert.match(runner, /JSBRADGE_GODOT_PROJECT_PATH/);
assert.match(runner, /JSBRADGE_EXPECTED_NATIVE_RUNTIME_BACKEND/);
assert.match(runner, /expectedRuntimeBackend/);
assert.match(runner, /runtimeBackend: expectedRuntimeBackend/);
assert.match(runner, /Android startup diagnostics backend: \$\{startupDiagnostics\.runtimeBackend\}/);

console.log("Godot Android runtime variant export runner regression passed.");
