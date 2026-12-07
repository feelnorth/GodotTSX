#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const handlesHeader = read("native/godottsx_runtime/core/godottsx_typed_handles.h");
const handlesSource = read("native/godottsx_runtime/core/godottsx_typed_handles.cpp");
const registrySource = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const runtimeHeader = read("native/godottsx_runtime/core/godottsx_runtime.h");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const v8Bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const packageJson = JSON.parse(read("package.json"));

for (const api of [
  "active_handle_count",
  "total_lease_count",
  "allocation_exhausted",
  "set_next_handle_identity_for_test",
]) {
  assert.match(handlesHeader, new RegExp(`\\b${api}\\b`), `${api} must be part of the typed-handle lifetime contract`);
}
assert.match(handlesHeader, /handle_allocation_exhausted/);
assert.match(handlesSource, /can_encode_handle\s*\(/);
assert.match(handlesSource, /slot_id\s*==\s*0|slot_id\s*>\s*UINT32_MAX/);
assert.match(handlesSource, /generation\s*==\s*0|generation\s*>\s*INT32_MAX/);

const bindBody = functionBody(handlesSource, "GodotTSXTypedHandleStore::bind_object_internal");
assert.ok(
  bindBody.indexOf("can_encode_handle") < bindBody.indexOf("retain_ref_counted_object"),
  "handle exhaustion must fail before retaining the native RefCounted object",
);
assert.match(bindBody, /handle_allocation_exhausted\s*=\s*true/);
assert.doesNotMatch(bindBody, /next_generation\s*\+=\s*1/);

const encodeBody = functionBody(handlesSource, "GodotTSXTypedHandleStore::encode_handle");
assert.match(encodeBody, /can_encode_handle/);
assert.match(encodeBody, /return\s+0/);
for (const signature of [
  "GodotTSXTypedHandleStore::attach_lifetime_guard",
  "GodotTSXTypedHandleStore::resolve_cached_object_for_lifetime_guard",
  "GodotTSXTypedHandleStore::resolve",
  "GodotTSXTypedHandleStore::release",
  "GodotTSXTypedHandleStore::release_validated",
  "GodotTSXTypedHandleStore::dispose",
]) {
  assert.match(
    functionBody(handlesSource, signature),
    /expected_generation\s*==\s*0[\s\S]*return\s+false|expected_generation\s*==\s*0[\s\S]*return\s+nullptr/,
    `${signature} must reject generation zero instead of treating it as a wildcard`,
  );
}
assert.match(
  functionBody(handlesSource, "GodotTSXTypedHandleStore::attach_lifetime_guard"),
  /handle->lease_count\s*>\s*1[\s\S]*return\s+true/,
  "shared metadata handles must not retain an arena-record lifetime guard",
);

assert.match(runtimeHeader, /HashSet<uint64_t>\s+backend_payload_handles/);
assert.match(runtimeHeader, /release_backend_payload_handles\s*\(/);
const attachMetadata = functionBody(runtimeSource, "GodotTSXRuntime::attach_typed_object_metadata");
assert.match(attachMetadata, /typed_binding_registry\.bind_object\s*\(/);
assert.match(attachMetadata, /backend_payload_handles\.insert\s*\(/);
assert.doesNotMatch(attachMetadata, /ObjectID|\.getptr\s*\(|resolve_object_ptr_for_lifetime_guard/);
assert.match(attachMetadata, /typed_handle_allocation_exhausted/);
const disposeRuntime = functionBody(runtimeSource, "GodotTSXRuntime::dispose_runtime_internal");
assert.ok(
  disposeRuntime.indexOf("release_backend_payload_handles") < disposeRuntime.indexOf("payload_store.clear"),
  "transient backend payload handles must be released before the cold-path payload store is cleared",
);
const unregisterInstance = functionBody(runtimeSource, "GodotTSXRuntime::unregister_ts_instance");
assert.match(unregisterInstance, /release_backend_payload_object_ref\s*\(/);

const exhaustionProbe = functionBody(runtimeSource, "GodotTSXRuntime::run_typed_handle_store_exhaustion_probe");
assert.match(exhaustionProbe, /uint32_t\(INT32_MAX\)\s*\+\s*1U/);
assert.match(exhaustionProbe, /generationOverflowRejectedBeforeRetain/);
assert.match(exhaustionProbe, /jsb_typed_construct_Node\s*\(/);
assert.match(exhaustionProbe, /constructorHandleExhaustionRollsBack/);

for (const field of ["activeHandleCount", "totalHandleLeaseCount", "handleAllocationExhausted"]) {
  assert.match(registrySource, new RegExp(field));
}
const payloadMaterializer = functionBody(v8Bindings, "bool materialize_v8_backend_payload_value");
assert.match(payloadMaterializer, /retain_object\s*\(\s*handle\s*\)/, "each wrapper must retain its own lease");

const gate = packageJson.scripts?.["test:v8-single-validated-receiver"] || "";
assert.match(gate, /typed-handle-lease-and-exhaustion-regression\.cjs/);
assert.match(gate, /run-godot-v8-backend-payload-singleton-validation\.cjs/);

console.log("Typed handle lease and exhaustion regression passed.");

function functionBody(source, signature) {
  let start = source.indexOf(signature);
  let open = -1;
  while (start !== -1) {
    open = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    if (open !== -1 && (semicolon === -1 || open < semicolon)) break;
    start = source.indexOf(signature, start + signature.length);
    open = -1;
  }
  assert.notEqual(start, -1, `missing function: ${signature}`);
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`unclosed function body: ${signature}`);
}
