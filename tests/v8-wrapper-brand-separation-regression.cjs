#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const typedBindings = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const nativeVariant = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp"),
  "utf8",
);

const typedWriter = functionBody(typedBindings, "bool write_v8_typed_object_token(");
const typedSnapshot = functionBody(
  typedBindings,
  "bool snapshot_v8_typed_object_receiver(",
);
const nativeVariantPredicate = functionBody(
  nativeVariant,
  "bool is_v8_native_variant_wrapper(",
);
const lifetimeReader = functionBody(
  nativeVariant,
  "V8NativeVariantLifetimeToken *get_v8_native_variant_lifetime_token(",
);
const nativeVariantDispose = functionBody(
  nativeVariant,
  "bool dispose_v8_native_variant_wrapper(",
);
const nativeVariantRequire = functionBody(
  nativeVariant,
  "JsBradgeNativeVariantRecord *require_v8_native_variant(",
);

assert.match(typedBindings, /JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT\s*=\s*2/u);
assert.match(typedWriter, /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*record\s*\)/u);
assert.match(typedWriter, /SetInternalField\s*\([\s\S]*?v8::Integer::NewFromUnsigned/u);
assert.doesNotMatch(typedWriter, /SetAlignedPointerInInternalField\s*\(\s*1\s*,/u);
assert.match(typedSnapshot, /GetInternalField\s*\(\s*1\s*\)/u);
assert.match(typedSnapshot, /IsUint32\s*\(\)/u);
assert.match(typedSnapshot, /As<v8::Uint32>\s*\(\)->Value\s*\(\)/u);

assert.match(nativeVariantPredicate, /InternalFieldCount\s*\(\)\s*==\s*2/u);
assert.match(
  nativeVariantPredicate,
  /GetInternalField\s*\(\s*1\s*\)\.As<v8::Value>\s*\(\)->IsExternal\s*\(\)/u,
);
assert.doesNotMatch(
  nativeVariantPredicate,
  /return\s+!object\.IsEmpty\(\)\s*&&\s*object->InternalFieldCount\(\)\s*==\s*2\s*;/u,
);
assert.match(lifetimeReader, /IsExternal\s*\(\)/u);
assert.ok(
  lifetimeReader.indexOf("IsExternal") <
    lifetimeReader.indexOf("As<v8::External>()->Value"),
  "Native Variant lifetime token must prove its External brand before reading the payload.",
);
assert.match(lifetimeReader, /v8_native_variant_disposed_lifetime_tag/u);
assert.match(nativeVariantDispose, /v8::External::New\s*\([\s\S]*?v8_native_variant_disposed_lifetime_tag/u);
assert.match(nativeVariantRequire, /is_v8_native_variant_wrapper\s*\(/u);

console.log("V8 typed Object / Native Variant wrapper brand separation regression passed.");

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `Missing function: ${signature}`);
  const open = source.indexOf("{", start + signature.length);
  assert.notEqual(open, -1, `Missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Unterminated function: ${signature}`);
}
