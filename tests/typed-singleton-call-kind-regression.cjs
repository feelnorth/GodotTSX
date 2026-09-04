#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const header = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registry = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const v8Bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");

assert.match(header, /enum class\s+JsBradgeTypedMethodCallKind[\s\S]*?INSTANCE[\s\S]*?SINGLETON[\s\S]*?STATIC/);
assert.match(header, /call_singleton_typed_method_v2\s*\(/);
assert.match(header, /call_singleton_typed_method_v2_validated\s*\(/);

const instanceValidation = functionBody(
  registry,
  "JsBradgeTypedBindingRegistry::validate_receiver(",
);
assert.match(instanceValidation, /JsBradgeTypedMethodCallKind::INSTANCE/);
assert.match(instanceValidation, /jsbradge_validated_engine_object/);

const singletonValidation = functionBody(
  registry,
  "JsBradgeTypedBindingRegistry::validate_singleton_receiver(",
);
assert.match(singletonValidation, /JsBradgeTypedMethodCallKind::SINGLETON/);
assert.match(singletonValidation, /is_typed_class_compatible/);
assert.match(singletonValidation, /native_ptr\s*==\s*nullptr/);
assert.match(singletonValidation, /native_ptr_slot\s*==\s*nullptr/);
assert.match(singletonValidation, /jsbradge_validated_engine_object[^;]*==\s*nullptr/su);

const dispatch = functionBody(
  registry,
  "JsBradgeTypedBindingRegistry::call_typed_method_v2_validated_internal(",
);
assert.match(dispatch, /validated\.method_call_kind\s*!=\s*call_kind/);
assert.match(dispatch, /switch\s*\(call_kind\)/);
assert.match(
  dispatch,
  /call_kind\s*==\s*JsBradgeTypedMethodCallKind::INSTANCE[\s\S]*?try_call_methodbind_ptrcall_method/u,
);
assert.match(dispatch, /validate_singleton_receiver\s*\(/);

const singletonCallback = functionBody(
  v8Bindings,
  "void v8_call_singleton_typed_method(",
);
assert.match(
  singletonCallback,
  /method_call_kind\s*=\s*JsBradgeTypedMethodCallKind::SINGLETON/,
);
assert.match(singletonCallback, /call_singleton_typed_method_v2_validated\s*\(/);
assert.doesNotMatch(singletonCallback, /call_typed_method_v2_validated\s*\(/);

const staticCallback = functionBody(
  v8Bindings,
  "void v8_call_static_typed_method(",
);
assert.match(
  staticCallback,
  /method_call_kind\s*=\s*JsBradgeTypedMethodCallKind::STATIC/,
);

console.log("Typed singleton call-kind regression passed.");

function functionBody(source, signature) {
  let start = source.indexOf(signature);
  while (start !== -1) {
    const brace = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    if (brace !== -1 && (semicolon === -1 || brace < semicolon)) {
      let depth = 0;
      for (let index = brace; index < source.length; index += 1) {
        if (source[index] === "{") depth += 1;
        if (source[index] === "}") {
          depth -= 1;
          if (depth === 0) return source.slice(start, index + 1);
        }
      }
    }
    start = source.indexOf(signature, start + signature.length);
  }
  assert.fail(`Missing or unterminated function: ${signature}`);
}
