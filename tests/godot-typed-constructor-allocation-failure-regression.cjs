#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  readGeneratedTypedBindingsFromDirectory,
} = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "godot-typed-constructor-allocation-failure");
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
const exposurePath = path.join(outputDir, "constructor-only.exposure.json");
fs.writeFileSync(
  exposurePath,
  `${JSON.stringify({
    schemaVersion: 1,
    failClosed: true,
    classIds: { Object: 1000, Node: 1001 },
    methodIds: {},
    propertyIds: {},
    signalIds: {},
    variantSlowPathMembers: [],
    nonConstructibleClasses: [],
    classes: {
      Object: { methods: [], properties: [] },
      Node: { methods: [], properties: [], signals: [] },
    },
    singletons: [],
  }, null, 2)}\n`,
  "utf8",
);

const generated = spawnSync(
  process.execPath,
  [
    "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
    "api-fixtures/godot-extension-api.sample.json",
    outputDir,
    exposurePath,
  ],
  { cwd: root, encoding: "utf8" },
);
assert.equal(generated.status, 0, `${generated.stdout}\n${generated.stderr}`);

const bindings = readGeneratedTypedBindingsFromDirectory(outputDir);
const constructor = functionBody(bindings, "GodotTSXTypedCallResult jsb_typed_construct_Node");
assert.match(constructor, /const uint64_t handle = store\.bind_object\(object,[^;]+true\);/);
assert.match(constructor, /if \(handle == 0\) \{/);
assert.match(constructor, /memdelete\(object\);/);
assert.match(constructor, /make_typed_error\(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED\)/);
assert.ok(
  constructor.indexOf("memdelete(object)") < constructor.indexOf("JSB_HANDLE_ALLOCATION_FAILED"),
  "the native object must be destroyed before the constructor reports handle allocation failure",
);

console.log("Godot typed constructor allocation failure regression passed.");

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start + signature.length);
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`unclosed function body: ${signature}`);
}
