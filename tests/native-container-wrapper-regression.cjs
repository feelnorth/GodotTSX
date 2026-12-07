#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const types = read("js-core/godot-native-containers.ts");
const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const v8Methods = read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp");
const v8Wrapper = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const fixture = read("godot-js-bridge-demo/tests/native-container-wrapper-fixture/entry.js");
const headless = read("godot-js-bridge-demo/tests/headless_native_container_wrapper_validation.gd");
const runner = read("tests/run-godot-native-container-wrapper-validation.cjs");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");

for (const api of [
  "GodotArray",
  "GodotDictionary",
  "GodotArrayRef",
  "GodotDictionaryRef",
  "inout",
  "CallOutcome",
  "dispose",
  "snapshot",
]) {
  assert.match(types, new RegExp(`\\b${api}\\b`));
}
assert.doesNotMatch(types, /\bVariantHandle\b|readonly\s+handle\b/);
assert.match(types, /export class GodotArray[\s\S]*?duplicate\(_deep = false\): GodotArray<T>/);
assert.match(types, /export class GodotDictionary[\s\S]*?duplicate\(_deep = false\): GodotDictionary<K, V>/);
assert.match(types, /export type GodotArrayRef<T = GodotVariant> = GodotArray<T>/);
assert.match(types, /export type GodotDictionaryRef<K = GodotVariant, V = GodotVariant> = GodotDictionary<K, V>/);

assert.match(v8, /require_v8_native_variant\s*\(/);
assert.match(v8, /make_v8_native_variant_wrapper\s*\(/);
assert.match(v8Methods, /record->value/);
assert.match(v8Methods, /UtilityFunctions::is_same\s*\(/);
for (const method of ["get", "set", "push", "has", "erase", "entries", "duplicate", "snapshot", "dispose"]) {
  assert.match(v8Methods, new RegExp(`["']${method}["']`), `V8 missing direct ${method} wrapper operation.`);
}
assert.doesNotMatch(
  `${v8}\n${v8Methods}\n${v8Wrapper}`,
  /V8OwnedVariantCell|V8VariantCellTemplateCache|variant_cells\s*\(|release_queue|variant_cell/,
);
assert.match(v8Wrapper, /dispose_v8_native_variant_wrapper_state/);
assert.match(v8Methods, /JSB_CYCLIC_VARIANT_SNAPSHOT/);
assert.match(v8Methods, /JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED/);
const v8Duplicate = functionBody(v8Methods, "duplicate_callback");
assert.match(v8Duplicate, /record->value/);
assert.match(v8Duplicate, /make_v8_native_variant_wrapper\s*\(/);

assert.match(quickjs, /quickjs_variant_cell_to_variant/);
assert.match(quickjs, /make_quickjs_variant_cell_object/);
assert.match(quickjs, /variant_cells\(\)\.create/);
assert.match(quickjs, /variant_cells\(\)\.read/);
assert.match(quickjs, /variant_cells\(\)\.write/);
assert.match(quickjs, /release_queue->enqueue/);
assert.match(quickjs, /release_queue_token\(\)/);
assert.doesNotMatch(quickjs, /variant_cell_identity_cache/);
assert.match(quickjs, /QuickJsVariantMaterializationScope/);
assert.match(quickjs, /quickjs_variant_container_identity/);
assert.match(quickjs, /make_quickjs_call_outcome[\s\S]*?materialization_scope/);
assert.match(quickjs, /JSB_VARIANT_CELL_SNAPSHOT_CYCLE/);
assert.match(quickjs, /invalidate_variant_cell_wrappers/);
for (const method of ["get", "set", "push", "has", "erase", "entries", "duplicate", "snapshot", "dispose"]) {
  assert.match(quickjs, new RegExp(`variant_cell_${method}`), `QuickJS missing ${method} cell wrapper operation.`);
}

for (const evidence of [
  "independent_array_object_identity",
  "independent_dictionary_object_identity",
  "independent_materialization_mutation_visible",
  "self_array_identity",
  "self_dictionary_identity",
  "roundtrip_self_identity",
  "execute_outcome_identity",
  "shared_single_cell_identity",
  "NativeContainerScaleProbe",
  "retained_callable",
  "dynamic_object_return_class_id",
  "__godottsxRetainedDynamicBodyProbe",
]) {
  assert.match(fixture, new RegExp(evidence));
}
assert.match(headless, /\[1, 100, 1000, 10000\]/);
assert.match(headless, /allocatedSlots/);
assert.match(headless, /releaseQueueDrainedHandleCount/);
assert.match(headless, /run_runtime_gc\(\)/);
assert.match(headless, /DynamicRigidBodyProbe/);
assert.match(headless, /retained_callable_invocation_count/);
assert.match(headless, /retained_callable_invalid_before_runtime_teardown/);
assert.match(headless, /retained_callable_valid_after_runtime_teardown/);
assert.match(runner, /for \(const engine of \["quickjs-ng", "v8"\]\)/);

for (const [source, prefix] of [[v8, "v8"], [quickjs, "quickjs"]]) {
  assert.match(source, /FunctionCallableState/);
  assert.match(source, new RegExp(`invalidate_${prefix}_function_callables`));
  assert.match(source, /bool is_valid\(\) const override/);
}
assert.match(
  quickjs,
  /bool read_quickjs_number\([\s\S]*?JS_IsNumber\(value\)[\s\S]*?JS_ToFloat64/,
);
assert.match(quickjs, /std::vector<std::shared_ptr<QuickJsFunctionCallableState>> states/);
assert.match(quickjs, /states\.push_back\(state\)/);
assert.match(quickjs, /if \(matches_registry\) state->invalidate\(\)/);
assert.match(registryHeader, /void clear_object_handles\(\)/);
assert.match(
  runtimeSource,
  /backend->dispose\(\);[\s\S]*?variant_cells\(\)\.teardown\(\);[\s\S]*?teardown_native_variants\(\);[\s\S]*?clear_object_handles\(\);/,
);

console.log("V8 direct-record and QuickJS cell native container wrapper regression passed.");

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `Missing file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function functionBody(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const candidates = source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"));
  let open = -1;
  for (const candidate of candidates) {
    const argumentsOpen = source.indexOf("(", candidate.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] ?? "")) next += 1;
    if (source[next] === "{") {
      open = next;
      break;
    }
  }
  assert.notEqual(open, -1, `Missing function: ${name}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`Unterminated function: ${name}`);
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
