#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const doc = read("docs/project/native-godot-papi-conformance.md");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const validationScript = read("godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd");
const packageJson = JSON.parse(read("package.json"));

for (const dispatcher of ["native-cpp", "gd-reference"]) {
  assert.match(doc, literalPattern(dispatcher));
  assert.match(runtimeSource, literalPattern(dispatcher));
}

for (const operation of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.node.get_tree",
  "papi.class.create",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.object.is_valid",
  "papi.object.release",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.scene.change_to_file",
  "papi.scene.reload_current",
  "papi.singleton.get",
  "papi.signal.connect",
  "papi.signal.disconnect",
]) {
  assert.match(doc, literalPattern(operation), `conformance doc missing ${operation}`);
}

assert.match(doc, /商业主路径/);
assert.match(doc, /不能作为原生平台默认 dispatcher/);
assert.match(validationScript, /dispatcherBackend/);
assert.match(validationScript, /native-cpp/);
assert.doesNotMatch(runtimeSource, /dispatcher_backend\s*=\s*"gd-reference"/);
assert.equal(
  packageJson.scripts["test:native-godot-papi-conformance"],
  "node tests/native-godot-papi-conformance-regression.cjs",
);

console.log("Native Godot PAPI conformance regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function literalPattern(value) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}
