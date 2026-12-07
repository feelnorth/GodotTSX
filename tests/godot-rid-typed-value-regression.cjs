#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function extractFunctionBody(source, functionName) {
  const marker = `GodotTSXTypedCallResult ${functionName}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${functionName} must be generated`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${functionName} must have a body`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(open, index + 1);
      }
    }
  }
  assert.fail(`${functionName} body was not closed`);
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const genericRidMembers = report.genericVariantMembers.filter((member) =>
  String(member.reason || "").includes("requires-generic-variant-types:RID"),
);
assert.equal(genericRidMembers.length, 0, "RID must not remain a generic Variant fast-path blocker");

for (const member of [
  "CanvasLayer.get_canvas",
  "World3D.get_space",
  "RayCast3D.add_exception_rid",
  "ShapeCast2D.get_collider_rid",
]) {
  assert.ok(
    report.typedFastPathMembers.some((item) => (item.member || item) === member),
    `${member} must enter typed fast path after RID is typed`,
  );
}

const valueHeader = read("native/godottsx_runtime/core/godottsx_typed_value_codec.h");
const valueSource = read("native/godottsx_runtime/core/godottsx_typed_value_codec.cpp");
const returnHeader = read("native/godottsx_runtime/core/godottsx_typed_return.h");
assert.match(valueHeader, /GodotTSXTypedValueKind[\s\S]*\bRID\b/);
assert.match(valueHeader, /RID\s+rid_value/);
assert.match(valueHeader, /encode_rid\(const RID &value\)/);
assert.match(valueHeader, /decode_rid\(const GodotTSXTypedValue &value, RID &out_value\)/);
assert.match(valueSource, /GodotTSXTypedValueCodec::encode_rid/);
assert.match(valueSource, /GodotTSXTypedValueCodec::decode_rid/);
assert.match(valueSource, /case GodotTSXTypedValueKind::RID:[\s\S]*Variant\(value\.rid_value\)/);
assert.match(valueSource, /case Variant::RID:[\s\S]*encode_rid\(RID\(value\)\)/);
assert.match(returnHeader, /GodotTSXTypedReturnKind[\s\S]*\bRID\b/);

const registry = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
assert.match(registry, /case GodotTSXTypedValueKind::RID:[\s\S]*GodotTSXTypedReturnKind::RID/);
assert.match(registry, /decode_ptrcall_rid_arg[\s\S]*decode_rid\(value, slot\.rid_value\)/);
assert.match(registry, /encode_ptrcall_rid_return[\s\S]*GodotTSXTypedReturnKind::RID/);
assert.doesNotMatch(
  registry,
  /encode_ptrcall_rid_return[\s\S]{0,240}GodotTSXTypedReturnKind::VARIANT_SLOW_PATH/,
  "RID ptrcall return must not use Variant slow path",
);

const generated = readRepositoryGeneratedTypedBindings(root);
const canvasLayerGetCanvas = extractFunctionBody(generated, "jsb_typed_call_CanvasLayer_get_canvas");
assert.match(canvasLayerGetCanvas, /RID ret = target->get_canvas\(\)/);
assert.match(canvasLayerGetCanvas, /GodotTSXTypedReturnKind::RID/);
assert.match(canvasLayerGetCanvas, /GodotTSXTypedValueCodec::encode_rid\(ret\)/);
assert.doesNotMatch(canvasLayerGetCanvas, /make_variant_slow_path_result|callv/);

const rayCastAddExceptionRid = extractFunctionBody(generated, "jsb_typed_call_RayCast3D_add_exception_rid");
assert.match(rayCastAddExceptionRid, /RID\s+\w+;/);
assert.match(rayCastAddExceptionRid, /decode_rid\(args\[0\]/);
assert.match(rayCastAddExceptionRid, /target->add_exception_rid\(/);
assert.doesNotMatch(rayCastAddExceptionRid, /make_variant_argument_array|callv/);

const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const jsc = read("native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
for (const [name, text] of [
  ["QuickJS", quickjs],
  ["V8", v8],
  ["JSC", jsc],
]) {
  assert.match(text, /make_.*rid_object|typed_rid/i, `${name} must expose typed RID objects`);
  assert.match(text, /GodotTSXTypedReturnKind::RID/, `${name} must encode typed RID returns`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_rid/, `${name} must accept typed RID arguments`);
}
assert.match(
  v8,
  /case GodotTSXTypedReturnKind::RID:\s*return make_v8_typed_rid_object\(isolate, context, typed\.rid_value\);/u,
  "V8 typed RID returns must use the branded RID wrapper instead of the generic native Variant wrapper",
);
assert.match(
  v8,
  /make_v8_ascii_string\(isolate, "id"\),\s*v8::BigInt::NewFromUnsigned\(isolate, uint64_t\(rid\.get_id\(\)\)\)/u,
  "V8 RID ids must preserve the public bigint contract without Number precision loss",
);

const variantTypes = read("js-core/godot-variant-types.ts");
assert.match(variantTypes, /class RidVariant[\s\S]*readonly __godotType = "RID"/);
assert.match(variantTypes, /class RidVariant[\s\S]*toGodotVariant\(\)/);

console.log("Godot RID typed value regression passed.");
