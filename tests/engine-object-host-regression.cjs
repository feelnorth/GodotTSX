#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const abi = read("native/godottsx_runtime/core/godottsx_engine_object_host_abi.h");
const clientHeader = read("native/godottsx_runtime/core/godottsx_engine_object_host_client.h");
const client = read("native/godottsx_runtime/core/godottsx_engine_object_host_client.cpp");
const runtimeHeader = read("native/godottsx_runtime/core/godottsx_runtime.h");
const runtime = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const hostHeader = read("native/godottsx_engine_typed_host/engine_object_host.h");
const host = read("native/godottsx_engine_typed_host/engine_object_host.cpp");
const hostSources = read("native/godottsx_engine_typed_host/SCsub");
const hostRegistration = read("native/godottsx_engine_typed_host/register_types.cpp");
const runtimeSources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
const editorBuilder = read("tools/engine-typed-host-build/build-windows-editor.cjs");
const templateBuilder = read("tools/engine-typed-host-build/build-windows-template-release.cjs");
const runtimeBuilder = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
const freshness = read("tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const v8Bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const runtimeFixture = read("godot-js-bridge-demo/tests/headless_engine_object_host_validation.gd");
const runtimeRunner = read("tests/run-engine-object-host-runtime-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(abi, /GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION\s+1u/u);
assert.match(abi, /GODOTTSX_ENGINE_OBJECT_HOST_INTERFACE_NAME\s+"godottsx_get_engine_object_host_v1"/u);
assert.match(abi, /GODOTTSX_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT/u);
assert.match(abi, /GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MAJOR\s+4u/u);
assert.match(abi, /GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MINOR\s+6u/u);
for (const capability of [
  "SESSION",
  "ATTACH_LOOKUP_DETACH",
  "NATIVE_FREE_CALLBACK",
  "REF_TRANSITION_CALLBACK",
  "CLASS_CONSTRUCT",
  "JS_OWNED_DESTROY",
  "CALLBACK_BARRIER",
  "OWNER_THREAD",
  "BINDING_STATE",
  "DETACH_SUPPRESSION",
  "REFCOUNTED_RELEASE",
  "BINDING_STATE_QUERY",
  "CONSTRUCTION_ABORT",
  "RETAINED_REFCOUNTED_RELEASE",
  "EXPLICIT_NON_REF_DESTROY",
]) {
  assert.match(abi, new RegExp(`GODOTTSX_OBJECT_HOST_CAPABILITY_${capability}`, "u"));
}
assert.match(abi, /typedef struct GodotTSXObjectBindingStateV1/u);
assert.match(abi, /GODOTTSX_OBJECT_BINDING_REFCOUNTED/u);
assert.match(abi, /GODOTTSX_OBJECT_BINDING_NODE/u);
assert.match(abi, /GODOTTSX_OBJECT_BINDING_NODE_ATTACHED/u);
assert.match(abi, /GODOTTSX_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING/u);
for (const operation of [
  "open_session",
  "begin_close",
  "finish_close",
  "resolve_class",
  "construct",
  "abort_constructed",
  "attach",
  "lookup",
  "detach",
  "destroy",
  "release_refcounted",
  "release_retained_refcounted",
  "query_binding_state",
  "live_binding_count",
  "callback_in_flight_count",
]) {
  assert.match(abi, new RegExp(`\\(\\*${operation}\\)`, "u"));
}

assert.match(hostSources, /engine_object_host\.cpp/u);
assert.match(hostRegistration, /godottsx_register_engine_object_host_interface\(\)/u);
assert.match(hostRegistration, /godottsx_shutdown_engine_object_host\(\)/u);
assert.match(hostRegistration, /MODULE_INITIALIZATION_LEVEL_CORE/u);
assert.match(hostHeader, /godottsx_register_engine_object_host_interface/u);
assert.match(host, /GDExtension::register_interface_function/u);
assert.match(host, /object->get_instance_binding/u);
assert.match(host, /object->free_instance_binding\(session\)/u);
assert.match(host, /thread_local PendingAttach pending_attach/u);
assert.match(host, /HashMap<StringName, EngineObjectClassHandle \*> class_handles/u);
assert.doesNotMatch(host, /ObjectDB|HashMap<[^>]*(?:Object \*|GodotTSXObjectRecord)/u);
assert.doesNotMatch(host, /v8::|#include\s+[<"]v8/u);

const attach = functionBody(host, "uint32_t attach(");
assertInOrder(attach, [
  "pending_attach = { session, object, candidate }",
  "object->get_instance_binding(",
  "pending_attach = {}",
  "*actual = binding",
]);
assert.match(attach, /const bool created = binding == candidate[\s\S]*if \(created\)[\s\S]*live_bindings\.fetch_add/u);
assert.match(attach, /write_binding_state\(object, binding_state\)/u);
assert.match(attach, /PendingDetach rollback_detach/u);
assert.match(attach, /GODOTTSX_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING/u);
assert.match(attach, /GODOTTSX_OBJECT_HOST_ATTACH_EXISTING/u);
assert.doesNotMatch(attach, /memnew|memdelete|ClassDB|HashMap/u);

const createCallback = functionBody(host, "void *instance_binding_create_callback(");
assert.match(createCallback, /pending_attach\.candidate/u);
assert.doesNotMatch(createCallback, /memnew|memdelete|ClassDB|HashMap|MutexLock/u);

const freeCallback = functionBody(host, "void instance_binding_free_callback(");
assertInOrder(freeCallback, [
  "callbacks_in_flight.fetch_add",
  "live_bindings.fetch_sub",
  "callbacks.enqueue_native_free(",
  "callbacks_in_flight.fetch_sub",
]);
assert.doesNotMatch(freeCallback, /memnew|memdelete|ClassDB|HashMap|MutexLock|v8::/u);
assert.match(freeCallback, /const bool explicit_detach =[\s\S]*pending_detach\.callback_observed = true[\s\S]*else if \(binding != nullptr/u);

const detach = functionBody(host, "uint32_t detach(");
assertInOrder(detach, [
  "pending_detach = {session, object, expected, false}",
  "object->free_instance_binding(session)",
  "pending_detach.callback_observed",
  "pending_detach = {}",
]);
assert.match(detach, /GODOTTSX_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING/u);

const referenceCallback = functionBody(host, "GDExtensionBool instance_binding_reference_callback(");
assertInOrder(referenceCallback, [
  "callbacks_in_flight.fetch_add",
  "callbacks.enqueue_ref_transition(",
  "callbacks_in_flight.fetch_sub",
]);
assert.match(referenceCallback, /return referenced != 0 \? 1 : 0/u);
assert.match(referenceCallback, /pending_refcounted_release\.callback_observed = true/u);
assert.doesNotMatch(referenceCallback, /memnew|memdelete|ClassDB|HashMap|MutexLock|v8::/u);

const finishClose = functionBody(host, "uint32_t finish_close(");
assertInOrder(finishClose, [
  "ObjectHostSessionState::CLOSING",
  "live_bindings.load",
  "callbacks_in_flight.load",
  "session->callbacks = {}",
  "memdelete(session)",
]);
assert.match(finishClose, /GODOTTSX_OBJECT_HOST_ERROR_LIVE_BINDINGS/u);
assert.match(finishClose, /GODOTTSX_OBJECT_HOST_ERROR_CALLBACKS_IN_FLIGHT/u);

const destroy = functionBody(host, "uint32_t destroy(");
assertInOrder(destroy, [
  "object->get_instance_binding(session, nullptr) != expected",
  "GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT",
  "GODOTTSX_OBJECT_OWNERSHIP_ENGINE",
  "Object::cast_to<RefCounted>(object)",
  "!explicit_destroy",
  "memdelete(object)",
]);
assert.match(destroy, /!explicit_destroy\s*&&\s*node\s*!=\s*nullptr/);

const releaseRefCounted = functionBody(host, "uint32_t release_refcounted(");
assertInOrder(releaseRefCounted, [
  "object->get_instance_binding(session, nullptr) != expected",
  "ref_counted->get_reference_count() != 1",
  "pending_refcounted_release = {session, object, expected, false}",
  "ref_counted->unreference()",
  "pending_refcounted_release.callback_observed",
  "memdelete(ref_counted)",
]);

const releaseRetainedRefCounted = functionBody(host, "uint32_t release_retained_refcounted(");
assertInOrder(releaseRetainedRefCounted, [
  "ref_counted->get_reference_count() == 0",
  "object->get_instance_binding(session, nullptr)",
  "detach(",
  "ref_counted->unreference()",
  "memdelete(ref_counted)",
  "*out_native_destroyed = 1",
]);
assert.match(releaseRetainedRefCounted, /expected_or_null\s*==\s*nullptr/u);
assert.doesNotMatch(releaseRetainedRefCounted, /ObjectDB|HashMap|v8::/u);

const queryBindingState = functionBody(host, "uint32_t query_binding_state(");
assertInOrder(queryBindingState, [
  "is_owner_thread(session)",
  "accepts_existing_binding(session)",
  "object->get_instance_binding(session, nullptr) != expected",
  "write_binding_state(object, binding_state)",
]);
assert.doesNotMatch(queryBindingState, /memnew|memdelete|HashMap|v8::/u);

assert.match(client, /gdextension_interface::get_proc_address/u);
assert.match(client, /GODOTTSX_ENGINE_OBJECT_HOST_INTERFACE_NAME/u);
assert.match(client, /host->struct_size\s*<\s*sizeof\(GodotTSXObjectHostV1\)/u);
assert.match(client, /host->abi_version\s*!=\s*GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION/u);
assert.match(client, /required_capabilities/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_DETACH_SUPPRESSION/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_REFCOUNTED_RELEASE/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE_QUERY/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_RETAINED_REFCOUNTED_RELEASE/u);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY/u);
assert.match(client, /GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT/u);
assert.match(client, /host->abort_constructed == nullptr/u);
assert.match(client, /host->release_retained_refcounted == nullptr/u);
assert.match(client, /host->query_binding_state == nullptr/u);
assert.match(client, /GodotTSXObjectBindingStateV1 external_binding_state/u);
assert.match(client, /external_state\.native_free_count\.load\(std::memory_order_acquire\) == 0/u);
assert.match(client, /GODOTTSX_OBJECT_BINDING_REFCOUNTED/u);
assert.match(client, /GODOTTSX_OBJECT_BINDING_NODE_ATTACHED/u);
assert.match(client, /std::call_once/u);
assert.doesNotMatch(client, /engine_object_host\.h|Object::get_instance_binding|ObjectDB|ClassDB/u);
assert.match(clientHeader, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*godottsx_run_engine_object_host_probe/u);
assert.match(client, /controlled_refcounted\.instantiate\(\)/u);
assert.match(client, /runtime_ref_retained = ref_object->reference\(\)/u);
assert.match(client, /controlled_refcounted\.unref\(\)/u);
assert.match(client, /host->release_refcounted\(/u);
assert.match(runtimeSources, /core\/godottsx_engine_object_host_client\.cpp/u);

const runtimeProbeBinding = macroBlockContaining(runtime, "run_engine_object_host_probe");
assert.match(runtimeProbeBinding, /^#if GODOTTSX_ENABLE_TEST_PROBES/u);
const runtimeProbeDeclaration = macroBlockContaining(runtimeHeader, "run_engine_object_host_probe");
assert.match(runtimeProbeDeclaration, /^#if GODOTTSX_ENABLE_TEST_PROBES/u);
assert.doesNotMatch(runtime, /godottsx_engine_object_host\(\)/u);
assert.doesNotMatch(runtime, /godottsx_engine_object_host_client_snapshot\(\)/u);

for (const buildSource of [editorBuilder, templateBuilder]) {
  assert.match(buildSource, /engine_object_host\.cpp/u);
  assert.match(buildSource, /engine_object_host\.h/u);
  assert.match(buildSource, /godottsx_engine_object_host_abi\.h/u);
}
assert.match(runtimeBuilder, /godottsx_engine_object_host_abi\.h/u);
assert.match(freshness, /engineObjectHostAbiSha256/u);
const arenaProbe = functionBody(v8Bindings, "Dictionary run_v8_typed_object_arena_probe(");
assert.match(arenaProbe, /make_v8_ascii_string\(target_v8, "duplicate"\)/u);
assert.match(arenaProbe, /V8TypedObjectOwnership::ENGINE_OWNED_OBJECT/u);
assert.match(arenaProbe, /generatedReturnExplicitFreeCommitted/u);
assert.match(arenaProbe, /directNativeReleaseConfirmationMissCount/u);
assert.equal(
  packageJson.scripts["test:engine-object-host"],
  "node tests/engine-object-host-regression.cjs",
);
assert.equal(
  packageJson.scripts["test:engine-object-host-runtime"],
  "node tests/run-engine-object-host-runtime-validation.cjs",
);
assert.match(runtimeFixture, /runtime\.run_engine_object_host_probe\(external, external_ref\)/u);
assert.match(runtimeFixture, /engine_object_host_validation_passed/u);
assert.match(runtimeRunner, /resolveCustomGodotExecutable/u);
assert.match(runtimeRunner, /windows-editor\.provenance\.json/u);
assert.match(runtimeRunner, /formalRuntimePathSwitched:\s*false/u);
assert.doesNotMatch(runtimeRunner, /GODOTTSX_STOCK_GODOT_BIN|Godot_v4\.6\.2-stable_win64/u);

console.log("Engine Object Host v1 隔离架构回归通过。");

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `缺少函数：${signature}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `函数缺少函数体：${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`函数体未闭合：${signature}`);
}

function assertInOrder(source, fragments) {
  let previous = -1;
  for (const fragment of fragments) {
    const index = source.indexOf(fragment);
    assert.ok(index > previous, `顺序约束缺失或错误：${fragment}`);
    previous = index;
  }
}

function macroBlockContaining(source, marker) {
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `缺少测试探针标记：${marker}`);
  const start = source.lastIndexOf("#if GODOTTSX_ENABLE_TEST_PROBES", markerIndex);
  assert.notEqual(start, -1, `${marker} 必须位于 GODOTTSX_ENABLE_TEST_PROBES 宏内`);
  const end = source.indexOf("#endif", markerIndex);
  assert.notEqual(end, -1, `${marker} 的测试探针宏未闭合`);
  return source.slice(start, end + "#endif".length);
}
