#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wrapperSource = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const wrapperHeader = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.h");
const methodsSource = read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp");
const typedSource = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const typedHeader = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.h");
const publicContainersSource = read("js-core/godot-native-containers.ts");

assert.match(wrapperSource, /SetInternalFieldCount\s*\(\s*2\s*\)/);
assert.match(wrapperSource, /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*record\s*\)/);
assert.match(wrapperSource, /SetInternalField\s*\(\s*1\s*,\s*state->active_lifetime_marker\.Get/);
assert.doesNotMatch(wrapperSource, /SetInternalField\s*\(\s*1\s*,\s*v8::External::New\s*\(\s*isolate\s*,\s*lifetime/);
assert.match(wrapperSource, /v8::Global\s*<\s*v8::Object\s*>\s+wrapper/);
assert.match(wrapperSource, /v8::WeakCallbackType::kParameter/);
assert.doesNotMatch(wrapperSource, /v8_native_variant_backend_type_tag/);
assert.doesNotMatch(wrapperSource, /SetInternalField\s*\(\s*2\s*,/);

const wrapperCreation = functionBody(wrapperSource, "make_v8_native_variant_wrapper");
assert.doesNotMatch(wrapperCreation, /NewBackingStore\s*\(/);
assert.doesNotMatch(wrapperCreation, /SetPrivate\s*\(/);
assert.doesNotMatch(wrapperCreation, /v8::Integer::NewFromUnsigned/);

const unwrap = functionBody(wrapperSource, "require_v8_native_variant");
assert.match(unwrap, /GodotTSXNativeVariantRecord\s*\*\s*record/);
assert.match(unwrap, /native_variants\s*\(\s*\)\.owns_record\s*\(\s*record\s*\)/);
assert.doesNotMatch(unwrap, /lease|memory_order|generation/);

assert.match(wrapperHeader, /require_v8_native_variant_callback\s*\(/);
assert.match(wrapperHeader, /require_trusted_v8_native_variant_callback\s*\(/);
const callbackUnwrap = [
  functionBody(wrapperSource, "require_v8_native_variant_callback"),
  functionBody(wrapperSource, "require_trusted_v8_native_variant_callback"),
].join("\n");
assert.match(
  functionBody(wrapperSource, "require_v8_native_variant_callback"),
  /is_v8_native_variant_wrapper\s*\(/,
  "untrusted callback entry must perform the public wrapper brand check",
);
for (const guard of [
  /record->registry\s*!=\s*registry/,
  /record->runtime_id\s*!=/,
  /!record->active/,
  /record->value\.get_type\s*\(\s*\)\s*!=\s*expected_type/,
]) {
  assert.match(callbackUnwrap, guard);
}
assert.doesNotMatch(
  callbackUnwrap,
  /lease|memory_order|generation|owns_record|state_mutex/,
);
const typedReceiver = functionBody(methodsSource, "require_typed_receiver");
assert.match(typedReceiver, /require_v8_native_variant_callback\s*\(/);
assert.match(typedSource, /require_trusted_v8_native_variant_callback\s*\(/);

for (const callback of ["get_callback", "set_callback", "push_callback"]) {
  const body = functionBody(methodsSource, callback);
  assert.doesNotMatch(body, /v8::HandleScope/);
}

const push = functionBody(methodsSource, "push_callback");
assert.match(push, /args\.Length\s*\(\s*\)\s*==\s*1/);
assert.ok(
  push.indexOf("args.Length() == 1") < push.indexOf("std::vector<PackedInput>"),
  "单值 PackedArray.push 必须在临时 vector 分配前进入直接路径",
);

assert.match(wrapperSource, /__godottsxNativeContainerFactoriesV2/);
const factoryCallback = functionBody(wrapperSource, "v8_native_container_factory_callback");
assert.match(factoryCallback, /V8NativeContainerFactoryBinding/);
assert.doesNotMatch(factoryCallback, /Utf8Value|native_container_type_from_name/);
assert.match(publicContainersSource, /NATIVE_CONTAINER_FACTORIES_PROPERTY\s*=\s*"__godottsxNativeContainerFactoriesV2"/);
assert.match(publicContainersSource, /const factoryRegistry = readFactoryRegistry\(\)/);
assert.match(
  publicContainersSource,
  /function readFactoryRegistry\([\s\S]*?Object\.getOwnPropertyDescriptor\(globalThis, NATIVE_CONTAINER_FACTORIES_PROPERTY\)[\s\S]*?isImmutableOwnDataPropertyDescriptor[\s\S]*?NATIVE_CONTAINER_TYPE_NAMES\.every/,
);
assert.match(
  publicContainersSource,
  /function bindNativeConstructor\([\s\S]*?Object\.getOwnPropertyDescriptor\(factoryRegistry, typeName\)[\s\S]*?Object\.getOwnPropertyDescriptor\(factory, "prototype"\)[\s\S]*?Object\.setPrototypeOf\(prototype, helperPrototype\)/,
);
assert.match(publicContainersSource, /installInitializerRegistry\s*\(\s*\{/);
assert.match(publicContainersSource, /Array:\s*initializeArray\(arrayBinding\.nativePush\)/);
assert.match(publicContainersSource, /Dictionary:\s*initializeDictionary\(dictionaryBinding\.nativeSet\)/);
assert.match(publicContainersSource, /export const GodotArray = arrayBinding\.factory as GodotArrayConstructor/);
assert.match(publicContainersSource, /export const GodotDictionary = dictionaryBinding\.factory as GodotDictionaryConstructor/);
assert.match(factoryCallback, /args\.Length\s*\(\s*\)\s*==\s*0/);
assert.match(factoryCallback, /initializer->Call\s*\(/);
assert.doesNotMatch(publicContainersSource, /nativeContainerFactoryCache|createBackendWrapper|class GodotArray|class GodotDictionary|class GodotPackedArrayBase/);
assert.match(wrapperSource, /v8::FunctionTemplate::New\s*\([\s\S]*?v8_native_container_factory_callback/);
assert.match(wrapperSource, /InstanceTemplate\s*\(\s*\)\s*->\s*SetInternalFieldCount\s*\(\s*2\s*\)/);
assert.match(wrapperSource, /container_instance_templates[\s\S]*?NewInstance\s*\(/);
assert.match(publicContainersSource, /Object\.setPrototypeOf\s*\(/);
assert.doesNotMatch(publicContainersSource, /Reflect\.construct\s*\(/);
assert.match(wrapperCreation, /container_instance_templates/);
assert.match(wrapperCreation, /object->SetPrototype/);
assert.match(wrapperCreation, /initialize_v8_native_variant_wrapper\s*\(/);
assert.doesNotMatch(
  wrapperCreation,
  /container_factories\[type_index\]\s*\.Get\s*\([\s\S]*?->\s*NewInstance\s*\(/,
);
assert.doesNotMatch(wrapperCreation, /require_v8_native_variant\s*\(/);

for (const callback of [
  "length_callback",
  "get_callback",
  "set_callback",
  "push_callback",
  "clear_callback",
  "has_callback",
  "erase_callback",
  "entries_callback",
]) {
  const body = functionBody(methodsSource, callback);
  assert.doesNotMatch(body, /\b(?:Array|Dictionary)\s*\(\s*record->value\s*\)/);
  assert.doesNotMatch(body, /\b(?:Array|Dictionary)\s+\w+\s*=\s*record->value/);
}
assert.match(methodsSource, /VariantInternal::get_array\s*\(\s*&record->value\s*\)/);
assert.match(methodsSource, /VariantInternal::get_dictionary\s*\(\s*&record->value\s*\)/);

assert.match(typedHeader, /enum class V8ScalarConversionStatus/);
assert.match(typedHeader, /try_v8_scalar_value_to_godot_variant\s*\(/);
assert.match(typedHeader, /try_godot_scalar_variant_to_v8_value\s*\(/);

const scalarEntry = functionBody(typedSource, "try_v8_scalar_value_to_godot_variant");
assert.match(scalarEntry, /return\s+convert_v8_scalar_to_variant_sink\s*\(/);
const scalarInput = functionBody(typedSource, "convert_v8_scalar_to_variant_sink");
for (const predicate of ["IsUndefined", "IsNull", "IsBoolean", "IsBigInt", "IsNumber", "IsString"]) {
  assert.match(scalarInput, new RegExp(`\\b${predicate}\\s*\\(`));
}
const publicInput = functionBody(typedSource, "v8_value_to_godot_variant");
assert.match(publicInput, /try_v8_scalar_value_to_godot_variant\s*\(/);
assert.ok(
  publicInput.indexOf("try_v8_scalar_value_to_godot_variant") <
    publicInput.indexOf("v8_value_to_variant_slow_path"),
  "Top-level scalar input must bypass recursive Variant conversion context setup.",
);

const scalarOutput = functionBody(typedSource, "try_godot_scalar_variant_to_v8_value");
for (const type of ["NIL", "BOOL", "INT", "FLOAT", "STRING", "STRING_NAME", "NODE_PATH"]) {
  assert.match(scalarOutput, new RegExp(`Variant::${type}`));
}
const publicOutput = functionBody(methodsSource, "public_variant_value");
assert.match(publicOutput, /try_godot_scalar_variant_to_v8_value\s*\(/);
assert.ok(
  publicOutput.indexOf("try_godot_scalar_variant_to_v8_value") <
    publicOutput.indexOf("is_container_type"),
  "Container scalar output must return before generic Variant materialization.",
);

const flatValueFactory = functionBody(typedSource, "make_v8_flat_value_object");
assert.match(flatValueFactory, /v8::Object::New\s*\(/);
assert.match(flatValueFactory, /native_value_prototype\s*\(/);
assert.match(flatValueFactory, /names\.data\s*\(\s*\)/);
assert.match(flatValueFactory, /values\.data\s*\(\s*\)/);
for (const factory of [
  "make_v8_vector2_object",
  "make_v8_vector3_object",
  "make_v8_vector4_object",
  "make_v8_color_object",
]) {
  const body = functionBody(typedSource, factory);
  assert.match(body, /make_v8_flat_value_object/);
  assert.doesNotMatch(body, /->Set\s*\(/);
}

for (const callback of [
  "array_length_callback",
  "array_get_callback",
  "array_set_callback",
  "array_push_callback",
  "array_clear_callback",
  "array_erase_callback",
]) {
  const body = functionBody(methodsSource, callback);
  assert.match(body, /Variant::ARRAY/);
  assert.doesNotMatch(body, /Variant::DICTIONARY|is_packed_type|packed_/);
}
for (const callback of ["array_get_callback", "get_callback"]) {
  const body = functionBody(methodsSource, callback);
  assert.match(
    body,
    /\(\s*\*array\s*\)\s*\[\s*index\s*\]/,
    `${callback} must read Array elements through the direct const reference accessor.`,
  );
  assert.doesNotMatch(
    body,
    /array->get\s*\(/,
    `${callback} must not copy Array elements through the builtin get method.`,
  );
}
const installer = functionBody(methodsSource, "install_v8_native_variant_container_methods");
for (const callback of [
  "packed_length_callback",
  "packed_get_callback",
  "packed_set_callback",
  "packed_push_callback",
  "packed_clear_callback",
]) {
  const body = functionBody(methodsSource, callback);
  assert.match(
    body,
    ["packed_set_callback", "packed_push_callback", "packed_clear_callback"].includes(callback)
      ? /require_mutating_receiver\s*\(/
      : /require_typed_receiver\s*\(/,
  );
  assert.match(body, /ExpectedType/);
  assert.doesNotMatch(body, /Variant::ARRAY|Variant::DICTIONARY/);
}
assert.match(
  functionBody(methodsSource, "packed_length_callback"),
  /packed_size_typed<ExpectedType>\s*\(/,
);
assert.match(
  functionBody(methodsSource, "packed_get_callback"),
  /packed_get_typed<ExpectedType>\s*\(/,
);
const packedSetCallback = functionBody(methodsSource, "packed_set_callback");
const receiverConversion = functionBody(methodsSource, "convert_packed_input_typed_for_receiver");
assert.match(receiverConversion, /return\s+convert_packed_input_typed<ExpectedType>\s*\([^;]*?\)\s*&&\s*validate_container_receiver_after_input\s*\(/);
assert.match(packedSetCallback, /convert_packed_input_typed_for_receiver<ExpectedType>\s*\(/);
assert.match(packedSetCallback, /packed_set_typed<ExpectedType>\s*\(/);
const packedPushCallback = functionBody(methodsSource, "packed_push_callback");
assert.match(packedPushCallback, /convert_packed_input_typed_for_receiver<ExpectedType>\s*\(/);
assert.match(packedPushCallback, /packed_push_one_typed<ExpectedType>\s*\(/);
assert.match(packedPushCallback, /packed_push_all_typed<ExpectedType>\s*\(/);
assert.match(
  functionBody(methodsSource, "packed_clear_callback"),
  /packed_clear_typed<ExpectedType>\s*\(/,
);
const packedInstaller = functionBody(methodsSource, "install_packed_methods_for_type");
for (const callback of [
  "packed_length_callback",
  "packed_get_callback",
  "packed_set_callback",
  "packed_push_callback",
  "packed_clear_callback",
]) {
  assert.match(packedInstaller, new RegExp(`\\b${callback}<ExpectedType>`));
}
for (const type of [
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
]) {
  assert.match(installer, new RegExp(`install_packed_methods_for_type<Variant::${type}>`));
}
for (const callback of [
  "array_length_callback",
  "array_get_callback",
  "array_set_callback",
  "array_push_callback",
  "array_clear_callback",
  "array_erase_callback",
]) {
  assert.match(installer, new RegExp(`\\b${callback}\\b`));
}

console.log("V8 native Variant 热路径架构回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let open = -1;
  for (const match of source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"))) {
    const argumentsOpen = source.indexOf("(", match.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] || "")) next += 1;
    if (source[next] === "{") {
      open = next;
      break;
    }
  }
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`unclosed function: ${signature}`);
}

function matchingDelimiter(source, open, openCharacter, closeCharacter) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === openCharacter) depth += 1;
    if (source[index] === closeCharacter) depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}
