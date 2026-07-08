#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const fastPathReport = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const script = read("godot-js-bridge-demo/tests/headless_utility_vararg_validation.gd");
const runner = read("tests/run-godot-utility-vararg-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

function generatedFunctionBody(functionName) {
  const marker = `static JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedCpp.indexOf(marker);
  assert.notEqual(start, -1, `${functionName} must be generated`);
  const next = generatedCpp.indexOf("\nstatic JsBradgeTypedCallResult ", start + marker.length);
  return generatedCpp.slice(start, next === -1 ? generatedCpp.length : next);
}

const varargUtilities = [
  "max",
  "min",
  "str",
  "print",
  "print_rich",
  "printerr",
  "printt",
  "prints",
  "printraw",
  "print_verbose",
  "push_error",
  "push_warning",
];

for (const utilityName of varargUtilities) {
  assert.ok(
    fastPathReport.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-vararg"),
    `${utilityName} must be reported as a native vararg fast path`,
  );
  assert.ok(
    fastPathReport.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-vararg"),
    `${utilityName} must be emitted as a native vararg utility candidate`,
  );
  assert.ok(
    !fastPathReport.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain in utilityGenericVariantFunctions`,
  );
  assert.match(generatedCpp, new RegExp(`jsb_utility_call_${utilityName}`));
  assert.match(generatedCpp, new RegExp(`registry\\.register_utility_function\\(\\d+, jsb_utility_call_${utilityName}\\)`));
  const thunkBody = generatedFunctionBody(`jsb_utility_call_${utilityName}`);
  assert.doesNotMatch(
    thunkBody,
    /arg_count !=/,
    `${utilityName} must not keep fixed-arity utility thunk validation because it is a Godot vararg utility.`,
  );
}

assert.match(generatedCpp, /decode_vararg_variants_with_objects/);
assert.match(generatedCpp, /call_utility_max_vararg/);
assert.match(generatedCpp, /call_utility_str_vararg/);
assert.match(script, /utility_vararg_validation_passed/);
assert.match(script, /UTILITY_MAX/);
assert.match(script, /UTILITY_MIN/);
assert.match(script, /UTILITY_STR/);
assert.match(runner, /headless_utility_vararg_validation\.gd/);
assert.ok(packageJson.scripts?.["test:godot-utility-vararg"]);
assert.match(packageJson.scripts["test:godot-utility-vararg"], /run-godot-utility-vararg-validation/);
assert.match(packageJson.scripts["test:full-commercial-framework-v2"], /test:godot-utility-vararg/);

console.log("Godot utility vararg runtime regression passed.");
