#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arenaSource = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const registrySource = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.match(
  packageJson.scripts?.["test:v8-single-validated-receiver"] || "",
  /node tests\/v8-direct-property-cached-dispatch-regression\.cjs/u,
);

const propertyData = arenaHeader.match(/struct V8DirectTypedPropertyData \{[\s\S]*?\n\};/u);
assert.ok(propertyData, "V8DirectTypedPropertyData missing");
for (const field of [
  /uint32_t\s+class_id\s*=\s*0/u,
  /uint32_t\s+declaring_class_id\s*=\s*0/u,
  /uint32_t\s+property_id\s*=\s*0/u,
  /GodotTSXTypedPropertyThunk\s+getter_thunk\s*=\s*nullptr/u,
  /GodotTSXTypedPropertyThunk\s+setter_thunk\s*=\s*nullptr/u,
  /GodotTSXPackedArrayKind\s+packed_array_kind\s*=\s*GodotTSXPackedArrayKind::NONE/u,
  /GodotTSXTypedScalarKind\s+scalar_kind\s*=\s*GodotTSXTypedScalarKind::NONE/u,
  /GodotTSXTypedScalarPropertyGetter\s+scalar_getter\s*=\s*nullptr/u,
  /GodotTSXTypedScalarPropertySetter\s+scalar_setter\s*=\s*nullptr/u,
  /GodotTSXTypedFlatValueKind\s+flat_value_kind\s*=\s*GodotTSXTypedFlatValueKind::NONE/u,
  /GodotTSXTypedFlatPropertyGetter\s+flat_getter\s*=\s*nullptr/u,
  /GodotTSXTypedFlatPropertySetter\s+flat_setter\s*=\s*nullptr/u,
  /GodotTSXTypedNativeVariantPropertyGetter\s+native_variant_getter\s*=\s*nullptr/u,
  /GodotTSXTypedNativeVariantPropertySetter\s+native_variant_setter\s*=\s*nullptr/u,
]) {
  assert.match(propertyData[0], field);
}

assert.match(registryHeader, /resolve_typed_property_binding\s*\(/u);
assert.match(registryHeader, /call_cached_typed_property_get_validated\s*\(/u);
assert.match(registryHeader, /call_cached_typed_property_set_validated\s*\(/u);

const resolver = functionBody(registrySource, "GodotTSXTypedBindingRegistry::resolve_typed_property_binding");
assert.match(resolver, /property_getters\.getptr/u);
assert.match(resolver, /property_setters\.getptr/u);
assert.match(resolver, /property_packed_array_kinds\.getptr/u);
assert.match(resolver, /is_typed_class_compatible/u);

for (const name of [
  "GodotTSXTypedBindingRegistry::call_cached_typed_property_get_validated",
  "GodotTSXTypedBindingRegistry::call_cached_typed_property_set_validated",
]) {
  const body = functionBody(registrySource, name);
  assert.match(body, /thunk\s*\(\s*handle_store/u);
  assert.doesNotMatch(
    body,
    /property_(?:getters|setters|packed_array_kinds)\.getptr|methodbind_ptrcall_bindings|try_call_methodbind_ptrcall_property/u,
    `${name} must not repeat registry or MethodBind binding lookup`,
  );
}

assert.match(
  arenaHeader,
  /get_direct_property_data\(\s*uint32_t\s+class_id,\s*uint32_t\s+property_id,\s*GodotTSXTypedScalarKind\s+scalar_kind,\s*GodotTSXTypedScalarPropertyGetter\s+scalar_getter,\s*GodotTSXTypedScalarPropertySetter\s+scalar_setter,\s*GodotTSXTypedFlatValueKind\s+flat_value_kind,\s*GodotTSXTypedFlatPropertyGetter\s+flat_getter,\s*GodotTSXTypedFlatPropertySetter\s+flat_setter,\s*GodotTSXTypedNativeVariantPropertyGetter\s+native_variant_getter,\s*GodotTSXTypedNativeVariantPropertySetter\s+native_variant_setter\s*\)/u,
);
const arenaResolver = functionBody(arenaSource, "V8TypedObjectArena::get_direct_property_data");
assert.match(arenaResolver, /registry->resolve_typed_property_binding\s*\(/u);

assert.match(
  bindings,
  /get_v8_direct_property_data\(\s*context->class_id,\s*info\.property_id,\s*info\.scalar_kind,\s*info\.scalar_getter,\s*info\.scalar_setter,\s*info\.flat_value_kind,\s*info\.flat_getter,\s*info\.flat_setter,\s*info\.native_variant_getter,\s*info\.native_variant_setter\s*\)/u,
);
assert.equal(
  Array.from(bindings.matchAll(/info\.native_variant_getter,\s*info\.native_variant_setter/gu)).length,
  2,
  "prototype and ObjectTemplate property installers must preserve generated native Variant accessors",
);
assert.doesNotMatch(
  bindings,
  /get_v8_direct_property_data\(\s*context->class_id,\s*info\.property_id\s*\)/u,
  "every property installation path must preserve generated scalar metadata",
);
const nativeGet = functionBody(bindings, "direct_v8_typed_property_get_to_native");
const nativeSet = functionBody(bindings, "direct_v8_typed_property_set_to_native");
assert.match(nativeGet, /const V8DirectTypedPropertyData\s*&/u);
assert.match(nativeGet, /call_cached_typed_property_get_validated/u);
assert.match(nativeSet, /const V8DirectTypedPropertyData\s*&/u);
assert.match(nativeSet, /call_cached_typed_property_set_validated/u);
assert.doesNotMatch(`${nativeGet}\n${nativeSet}`, /call_typed_property_(?:get|set)_validated/u);

for (const signature of [
  "void v8_direct_typed_property_set",
  "void v8_direct_typed_property_set_function",
]) {
  const body = functionBody(bindings, signature);
  assert.match(body, /\.packed_array_kind/u);
  assert.doesNotMatch(body, /typed_property_packed_array_kind\s*\(/u);
}

assert.match(registryHeader, /uint64_t\s+generated_property_dispatch_count\s*=\s*0/u);
assert.match(registrySource, /report\["generatedPropertyDispatchCount"\]/u);

console.log("V8 direct property cached dispatch regression passed.");

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const match of source.matchAll(new RegExp(`${escaped}\\s*\\(`, "gu"))) {
    const openArguments = source.indexOf("(", match.index);
    const closeArguments = matchingDelimiter(source, openArguments, "(", ")");
    const openBody = source.indexOf("{", closeArguments + 1);
    const semicolon = source.indexOf(";", closeArguments + 1);
    if (openBody === -1 || (semicolon !== -1 && semicolon < openBody)) continue;
    const closeBody = matchingDelimiter(source, openBody, "{", "}");
    assert.notEqual(closeBody, -1, `${signature} body is not closed`);
    return source.slice(match.index, closeBody + 1);
  }
  throw new Error(`${signature} definition missing`);
}

function matchingDelimiter(source, open, left, right) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === left) depth += 1;
    if (source[index] === right) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
