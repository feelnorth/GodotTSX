#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json"), "utf8")
);
const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");

assert.equal(report.generatedFromFullApiRegistry, true);
assert.equal(report.apiAvailabilitySource, "Full API Registry");
assert.equal(report.fastPathSource, "full-api.profile.json");
assert.ok(report.generatedClasses >= 700, `expected full registry class coverage, got ${report.generatedClasses}`);
assert.ok(report.typedFastPathMembers > 100, `expected typed fast path members, got ${report.typedFastPathMembers}`);
assert.ok(report.variantSlowPathMembers > 0, "expected variant slow path members");
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);
assert.match(generated, /register_generated_godot_typed_bindings/);
assert.doesNotMatch(generated, /papi\.object|Basketball|commercial-typed-api\.exposure/);

console.log("Godot typed bindings full registry regression passed.");
