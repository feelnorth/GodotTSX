#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "backends", "v8", "v8_typed_bindings.cpp"),
  "utf8",
);

const invokeStart = source.indexOf("static bool invoke_function(");
const invokeEnd = source.indexOf("\n  static bool compare_function_identity(", invokeStart);
assert.ok(invokeStart >= 0 && invokeEnd > invokeStart, "V8 callable invoke helper must exist");
const invoke = source.slice(invokeStart, invokeEnd);

assert.match(
  invoke,
  /if\s*\(argument_count\s*==\s*0\)[\s\S]*?Call\(/u,
  "zero-argument callable invocation must have a direct no-argv path",
);
assert.doesNotMatch(
  invoke.slice(0, invoke.indexOf("if (argument_count == 0)")),
  /std::array<v8::Local<v8::Value>\s*,\s*JSBRADGE_TYPED_MAX_ARGS>/u,
  "zero-argument path must not construct the fixed argument array first",
);

console.log("V8 callable zero-argument regression passed.");
