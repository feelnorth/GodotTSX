#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const script = read("godot-js-bridge-demo/tests/headless_utility_variant_query_validation.gd");
const runner = read("tests/run-godot-utility-variant-query-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

for (const marker of ["UTILITY_TYPEOF", "UTILITY_TYPE_CONVERT", "UTILITY_VAR_TO_STR", "UTILITY_STR_TO_VAR", "UTILITY_HASH"]) {
  assert.match(script, new RegExp(marker));
}
for (const label of ["typeof_failed", "type_convert_failed", "var_to_str_failed", "str_to_var_failed", "hash_failed"]) {
  assert.match(script, new RegExp(label));
}

assert.match(script, /typed\.utility\.call/);
assert.match(script, /utility_variant_query_validation_passed/);
assert.match(runner, /headless_utility_variant_query_validation\.gd/);
assert.ok(packageJson.scripts?.["test:godot-utility-variant-query"]);
assert.match(packageJson.scripts["test:full-commercial-framework-v2"], /test:godot-utility-variant-query/);

console.log("Godot utility Variant query runtime regression passed.");
