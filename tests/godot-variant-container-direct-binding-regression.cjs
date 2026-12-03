#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const report = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const typedAbi = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fullAbi = readJson("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedTs = read("js-core/generated/godot.typed.generated.ts");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registrySource = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");

const required = [
  {
    className: "Object",
    methodName: "set_meta",
    cppMethod: "set_meta",
    returnTag: "void",
    argumentTags: ["string", "variant"],
    argumentTypes: ["Variant"],
  },
  {
    className: "Object",
    methodName: "get_meta",
    cppMethod: "get_meta",
    returnTag: "variant",
    argumentTags: ["string", "variant"],
    argumentTypes: ["Variant"],
    returnType: "Variant",
  },
  {
    className: "LineEdit",
    methodName: "set_structured_text_bidi_override_options",
    cppMethod: "set_structured_text_bidi_override_options",
    returnTag: "void",
    argumentTags: ["array"],
    argumentTypes: ["Array"],
  },
  {
    className: "LineEdit",
    methodName: "get_structured_text_bidi_override_options",
    cppMethod: "get_structured_text_bidi_override_options",
    returnTag: "array",
    argumentTags: [],
    argumentTypes: [],
    returnType: "Array",
  },
  {
    className: "GraphEdit",
    methodName: "set_type_names",
    cppMethod: "set_type_names",
    returnTag: "void",
    argumentTags: ["dictionary"],
    argumentTypes: ["Dictionary"],
  },
  {
    className: "GraphEdit",
    methodName: "get_type_names",
    cppMethod: "get_type_names",
    returnTag: "dictionary",
    argumentTags: [],
    argumentTypes: [],
    returnType: "Dictionary",
  },
  {
    className: "RenderingServer",
    methodName: "mesh_add_surface_from_arrays",
    cppMethod: "mesh_add_surface_from_arrays",
    returnTag: "void",
    argumentTags: ["rid", "int", "array", "array", "dictionary", "int"],
    argumentTypes: ["Array", "Dictionary"],
  },
  {
    className: "Tween",
    methodName: "interpolate_value",
    cppMethod: "interpolate_value",
    returnTag: "variant",
    argumentTags: ["variant", "variant", "float", "float", "int", "int"],
    argumentTypes: ["Variant"],
    returnType: "Variant",
  },
  {
    className: "ClassDB",
    methodName: "class_set_property",
    cppMethod: "class_set_property",
    returnTag: "int",
    argumentTags: ["class:Object", "string", "variant"],
    argumentTypes: ["Variant"],
  },
];

function memberKey(item) {
  return `${item.className}.${item.methodName}`;
}

function generatedFunctionBlock(functionName) {
  const marker = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedTyped.indexOf(marker);
  assert.notEqual(start, -1, `missing generated function ${functionName}`);
  const next = generatedTyped.indexOf("\nJsBradgeTypedCallResult ", start + marker.length);
  return generatedTyped.slice(start, next === -1 ? generatedTyped.length : next);
}

function functionNameFor(item) {
  return `jsb_typed_call_${item.className}_${item.methodName}`;
}

const containerCandidates = report.variantContainerSlotCandidates || [];
assert.equal(containerCandidates.length, 428, "Godot 4.6.2 registry must expose 428 generated-direct-safe Variant container methods.");

const containerCandidateMembers = new Set(containerCandidates.map((entry) => entry.member));
const typedMembers = new Map((report.typedFastPathMembers || []).map((entry) => [entry.member, entry]));
const nativeDirectMembers = new Map((report.nativeDirectCallMembers || []).map((entry) => [entry.member, entry]));
const genericMembers = new Map((report.genericVariantMembers || []).map((entry) => [entry.member, entry]));
const containerDirectMembers = (report.nativeDirectCallMembers || []).filter(
  (entry) => entry.reason === "native-direct-variant-container-slot-method-call",
);
const containerGenericMembers = Array.from(containerCandidateMembers).filter((member) => genericMembers.has(member));
const engineComplexContainerTypedMembers = (report.typedFastPathMembers || []).filter(
  (entry) => entry.reason === "engine-typed-host-complex-container-signature-is-static",
);
const engineComplexContainerDirectMembers = (report.nativeDirectCallMembers || []).filter(
  (entry) => entry.reason === "engine-typed-host-complex-container-method-call",
);

assert.equal(containerDirectMembers.length, 428, "All generated-direct-safe Variant container methods must use generated native direct binding.");
assert.deepEqual(containerGenericMembers, [], "ABI-safe Variant container methods must not remain on generic Variant path.");
assert.equal(
  engineComplexContainerTypedMembers.length,
  290,
  "Godot 4.6.2 must expose 290 additional complex-container methods through Engine Typed Host.",
);
assert.equal(
  engineComplexContainerDirectMembers.length,
  engineComplexContainerTypedMembers.length,
  "Every additional Engine Typed Host complex-container method must have a native direct call entry.",
);
assert.equal(report.typedFastPathMembers.length, 18630, "Typed fast path count must include the 428 legacy and 290 Engine Typed Host container methods.");
assert.equal(report.genericVariantMembers.length, 1478, "Generic Variant count must remove the 15 newly closed complex-container methods.");
assert.equal(report.nativeDirectCallMembers.length, 14428, "Native direct count must include all legacy and Engine Typed Host container methods.");

for (const item of required) {
  const member = memberKey(item);
  assert.ok(containerCandidateMembers.has(member), `${member} must be part of the ABI-safe container signature family.`);
  assert.equal(
    typedMembers.get(member)?.reason,
    "variant-container-slot-signature-is-static",
    `${member} must be proven as a Variant container slot typed fast path.`,
  );
  assert.equal(
    nativeDirectMembers.get(member)?.reason,
    "native-direct-variant-container-slot-method-call",
    `${member} must be emitted as a native direct Variant container method call.`,
  );
  assert.ok(!genericMembers.has(member), `${member} must not remain on generic Variant ABI path.`);

  const manifestMethod = typedAbi.classes?.[item.className]?.methods?.[item.methodName];
  assert.equal(manifestMethod?.path, "typed-fast-path", `${member} must be typed-fast-path in typed ABI manifest.`);
  assert.equal(manifestMethod?.returnTag, item.returnTag, `${member} must expose return tag ${item.returnTag}.`);
  assert.deepEqual(
    (manifestMethod?.arguments || []).map((arg) => arg.tag),
    item.argumentTags,
    `${member} must expose stable Variant container argument tags.`,
  );

  const fullAbiMethod = fullAbi.classes?.[item.className]?.methods?.[item.methodName];
  assert.equal(fullAbiMethod?.path, "typed-abi", `${member} must be typed-abi in mini-game full API manifest.`);

  const block = generatedFunctionBlock(functionNameFor(item));
  assert.match(block, new RegExp(`target->${item.cppMethod}\\(`), `${member} must call the typed C++ method directly.`);
  assert.doesNotMatch(block, /target->callv\(StringName/, `${member} must not use target->callv generic dispatch.`);

  if (item.argumentTypes.includes("Variant")) {
    assert.match(block, /\bVariant\s+[A-Za-z0-9_]+(?:\s*=\s*[^;]+)?;/, `${member} must declare a real Variant local.`);
    assert.match(
      block,
      /decode_variant_argument\(validated, call_frame, \d+, Variant::VARIANT_MAX, [A-Za-z0-9_]+\)/,
      `${member} must decode Variant through the validated call-frame codec.`,
    );
  }
  if (item.argumentTypes.includes("Array")) {
    assert.match(block, /\bArray\s+[A-Za-z0-9_]+(?:\s*=\s*[^;]+)?;/, `${member} must declare a real Array local.`);
    assert.match(block, /decode_variant_argument\(validated, call_frame, \d+, Variant::ARRAY, [A-Za-z0-9_]+\)/, `${member} must validate Variant::ARRAY.`);
    assert.match(block, /=\s*Array\([A-Za-z0-9_]+_variant\);/, `${member} must materialize a Godot Array.`);
  }
  if (item.argumentTypes.includes("Dictionary")) {
    assert.match(block, /\bDictionary\s+[A-Za-z0-9_]+(?:\s*=\s*[^;]+)?;/, `${member} must declare a real Dictionary local.`);
    assert.match(block, /decode_variant_argument\(validated, call_frame, \d+, Variant::DICTIONARY, [A-Za-z0-9_]+\)/, `${member} must validate Variant::DICTIONARY.`);
    assert.match(block, /=\s*Dictionary\([A-Za-z0-9_]+_variant\);/, `${member} must materialize a Godot Dictionary.`);
  }
  if (item.returnType) {
    assert.match(block, new RegExp(`\\b${item.returnType}\\s+ret\\b`), `${member} must preserve its real complex return type.`);
    assert.match(block, /typed_return\.kind\s*=\s*JsBradgeTypedReturnKind::VARIANT_SLOW_PATH/, `${member} must return through a complex Variant slot.`);
    assert.match(block, /typed_return\.variant_slow_path\s*=\s*Variant\(ret\)/, `${member} must wrap the complex return with Variant(ret).`);
  }
}

assert.match(generatedTs, /setMeta\(name: string, value: GodotVariant\): void/);
assert.match(generatedTs, /getMeta\(name: string, default_\?: GodotVariant\): GodotVariant/);
assert.match(
  generatedTs,
  /setStructuredTextBidiOverrideOptions2\(args: GodotArrayRef<GodotVariant> \| GodotArray<GodotVariant>\): void/,
);
assert.match(
  generatedTs,
  /setStructuredTextBidiOverrideOptions2\([^\n]*InOut<GodotArrayRef<GodotVariant>>\): CallOutcome<void, readonly \[GodotArrayRef<GodotVariant>\]>/,
);
assert.match(generatedTs, /getStructuredTextBidiOverrideOptions2\(\): GodotArrayRef<GodotVariant>/);
assert.match(
  generatedTs,
  /setTypeNames2\(typeNames: GodotDictionaryRef<number, string> \| GodotDictionary<number, string>\): void/,
);
assert.match(
  generatedTs,
  /setTypeNames2\([^\n]*InOut<GodotDictionaryRef<number, string>>\): CallOutcome<void, readonly \[GodotDictionaryRef<number, string>\]>/,
);
assert.match(generatedTs, /getTypeNames2\(\): GodotDictionaryRef<number, string>/);

assert.match(registryHeader, /uint64_t generated_method_dispatch_count\s*=\s*0;/);
assert.match(registrySource, /generated_method_dispatch_count\s*\+=\s*1;/);
assert.match(registrySource, /report\["generatedMethodDispatchCount"\]\s*=\s*int64_t\(generated_method_dispatch_count\)/);

const classSetPropertyBlock = generatedFunctionBlock("jsb_typed_call_ClassDB_class_set_property");
assert.match(
  classSetPropertyBlock,
  /decode_variant_argument\(validated, call_frame, 2, Variant::VARIANT_MAX, arg2_value\)/,
  "Variant arguments must resolve native wrappers and top-level typed Godot objects through the validated call frame.",
);
assert.match(
  generatedTyped,
  /static bool decode_variant_value\(const JsBradgeValidatedObjectCall &validated, int argument_index, const JsBradgeTypedValue &value, Variant &out_value\)[\s\S]*?validated\.arguments\[argument_index\]\.native_ptr/,
  "Generated bindings must resolve typed Godot object arguments through the validated call.",
);
assert.match(
  generatedTyped,
  /static bool decode_variant_argument\(const JsBradgeValidatedObjectCall &validated, const JsBradgeTypedCallFrame &call_frame, int argument_index, Variant::Type expected_type, Variant &out_value\)[\s\S]*?call_frame\.native_variant_view\(argument_index\)[\s\S]*?decode_variant_value\(validated, argument_index, args\[argument_index\], out_value\)/,
  "Generated bindings must share one call-frame decoder for live wrappers, snapshots, object handles, and type validation.",
);

console.log("Godot Variant container direct binding regression passed.");
