#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const valueCodecHeader = read("native/godottsx_runtime/core/godottsx_typed_value_codec.h");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const generatedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const generatedSource = readRepositoryGeneratedTypedBindings(root);
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(
  packageJson.scripts?.["test:v8-single-validated-receiver"] || "",
  /node tests\/v8-direct-flat-value-property-regression\.cjs/u,
);

const kind = valueCodecHeader.match(/enum class GodotTSXTypedFlatValueKind\s*:\s*uint8_t\s*\{[\s\S]*?\n\};/u);
assert.ok(kind, "flat value kind enum missing");
for (const name of [
  "VECTOR2", "VECTOR2I", "VECTOR3", "VECTOR3I", "VECTOR4", "VECTOR4I",
  "QUATERNION", "PLANE", "BASIS", "TRANSFORM2D", "TRANSFORM3D",
  "RECT2", "RECT2I", "AABB", "COLOR", "PROJECTION",
]) {
  assert.match(kind[0], new RegExp(`\\b${name}\\b`, "u"), `flat value kind missing: ${name}`);
}
assert.match(valueCodecHeader, /struct GodotTSXTypedFlatValue\s*\{[\s\S]*?double\s+real_components\s*\[\s*16\s*\][\s\S]*?int64_t\s+integer_components\s*\[\s*4\s*\]/u);
assert.match(registryHeader, /GodotTSXTypedFlatPropertyGetter/u);
assert.match(registryHeader, /GodotTSXTypedFlatPropertySetter/u);

const generatedPropertyInfo = generatedHeader.match(/struct GodotTSXGeneratedTypedPropertyInfo\s*\{[\s\S]*?\n\};/u);
assert.ok(generatedPropertyInfo, "generated property metadata missing");
for (const field of [
  /GodotTSXTypedFlatValueKind\s+flat_value_kind/u,
  /GodotTSXTypedFlatPropertyGetter\s+flat_getter/u,
  /GodotTSXTypedFlatPropertySetter\s+flat_setter/u,
]) {
  assert.match(generatedPropertyInfo[0], field);
}

for (const symbol of [
  "jsb_typed_flat_set_Node3D_position",
  "jsb_typed_flat_set_Node3D_rotation",
  "jsb_typed_flat_set_Node2D_position",
]) {
  assert.match(generatedHeader, new RegExp(`\\b${symbol}\\b`, "u"), `${symbol} declaration missing`);
  assert.match(generatedSource, new RegExp(`\\b${symbol}\\b`, "u"), `${symbol} definition missing`);
}
assert.match(generator, /function directFlatValuePropertyKind\s*\(/u);
assert.doesNotMatch(
  functionBody(generator, "function directFlatValuePropertyKind"),
  /propertyId|property\.name\s*===|Node3D|position/u,
  "flat value selection must be type-driven, not property-specific",
);

const directPropertyData = arenaHeader.match(/struct V8DirectTypedPropertyData\s*\{[\s\S]*?\n\};/u);
assert.ok(directPropertyData, "V8 direct property data missing");
for (const field of [
  /GodotTSXTypedFlatValueKind\s+flat_value_kind/u,
  /GodotTSXTypedFlatPropertyGetter\s+flat_getter/u,
  /GodotTSXTypedFlatPropertySetter\s+flat_setter/u,
]) {
  assert.match(directPropertyData[0], field);
}

const converter = functionBody(bindings, "v8_value_to_typed_flat_value");
for (const marker of [
  "read_v8_vector2_object", "read_v8_vector3_object", "read_v8_vector4_object",
  "read_v8_basis_object", "read_v8_transform3d_object", "read_v8_projection_object",
]) {
  assert.match(converter, new RegExp(`\\b${marker}\\b`, "u"));
}
const setter = functionBody(bindings, "direct_v8_typed_property_set_to_native");
assert.match(setter, /property_data\.flat_setter/u);
assert.match(setter, /note_generated_property_dispatch/u);
assert.doesNotMatch(setter, /JSB_PROPERTY_|property_id\s*==|"position"/u);
for (const callback of [
  functionBody(bindings, "void v8_direct_typed_property_set"),
  functionBody(bindings, "void v8_direct_typed_property_set_function"),
]) {
  assert.match(callback, /v8_value_to_typed_flat_value/u);
  assert.match(
    callback,
    /v8_value_to_typed_flat_value[\s\S]*snapshot_v8_direct_property_dispatch[\s\S]*decode_v8_typed_object_receiver/u,
    "flat value conversion may reenter JS and must precede callback/receiver revalidation",
  );
  assert.doesNotMatch(callback, /property_id\s*==|"position"/u);
}

console.log("V8 direct flat value property regression passed.");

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
