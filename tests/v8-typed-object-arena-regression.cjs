#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const header = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const build = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
const descriptor = read(
  "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",
);
const runner = read("tests/run-engine-object-host-arena-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(header, /const JsBradgeObjectHostV1 \*engine_object_host = nullptr/);
assert.match(header, /JsBradgeObjectHostSessionV1 engine_object_host_session = nullptr/);
for (const member of [
  "host_binding_runtime_id",
  "host_binding_generation",
  "host_object_key",
  "engine_object_host_binding_active",
  "pending_native_destroy_next",
  "pending_ref_transition_next",
]) {
  assert.match(header, new RegExp("\\b" + member + "\\b", "u"));
}

const open = functionBody(arena, "V8TypedObjectArena::open_engine_object_host_session");
assert.match(open, /jsbradge_engine_object_host\(\)/);
assert.match(open, /engine_object_host->open_session\(this, &callbacks\)/);
assert.match(open, /engine_object_host_enqueue_native_free/);
assert.match(open, /engine_object_host_enqueue_ref_transition/);

const attach = functionBody(arena, "V8TypedObjectArena::attach_engine_object_host_binding");
assert.match(attach, /engine_object_host->attach\s*\(/);
assert.match(attach, /JSBRADGE_OBJECT_HOST_ATTACH_CREATED/);
assert.match(attach, /actual != record/);
assert.match(attach, /engine_object_host_binding_active\.store\s*\(/);

const detach = functionBody(arena, "V8TypedObjectArena::detach_engine_object_host_binding");
assert.match(detach, /engine_object_host->detach\s*\(/);
assert.match(detach, /record->host_object_key/);
assert.match(detach, /JSBRADGE_OBJECT_HOST_OK/);

const lookup = functionBody(arena, "V8TypedObjectArena::lookup_engine_identity_record");
assert.match(lookup, /engine_object_host->lookup\s*\(/);

const rawIdentity = functionBody(
  arena,
  "V8TypedObjectArena::find_engine_identity_record",
);
assert.match(rawIdentity, /lookup_engine_identity_record\s*\(/);
assert.match(rawIdentity, /record->opaque\.engine_object_ptr\s*!=\s*object/);
assert.match(rawIdentity, /record->host_object_key\s*!=\s*reinterpret_cast<uintptr_t>\(object\)/);
assert.doesNotMatch(
  rawIdentity,
  /validate\s*\(|internal::get_object_instance_binding|ensure_native_wrapper|ObjectDB::get_instance/,
  "raw Engine identity lookup 不得为了确认存活而创建 godot-cpp wrapper。",
);

const ensureWrapper = functionBody(
  arena,
  "V8TypedObjectArena::ensure_native_wrapper",
);
assert.match(ensureWrapper, /internal::get_object_instance_binding\s*\(/);
assert.match(ensureWrapper, /record->opaque\.native_ptr\s*=\s*wrapper/);
assert.match(ensureWrapper, /record->opaque\.engine_object_ptr/);
assert.doesNotMatch(rawIdentity, /ensure_native_wrapper\s*\(/);

const recordMaterialization = functionBody(
  bindings,
  "materialize_v8_typed_record",
);
assert.match(recordMaterialization, /record->js_object\.IsEmpty\(\)/);
assert.match(recordMaterialization, /record->opaque\.class_id/);
assert.match(recordMaterialization, /watch_v8_typed_object\s*\(/);

const rawMaterialization = functionBody(
  bindings,
  "materialize_v8_engine_object",
);
const rawLookup = rawMaterialization.indexOf("find_engine_identity_record(");
const wrapperCreation = rawMaterialization.indexOf(
  "internal::get_object_instance_binding(",
);
assert.ok(rawLookup >= 0 && wrapperCreation > rawLookup);
assert.match(rawMaterialization, /materialize_v8_typed_record\s*\(/);
assert.match(rawMaterialization, /arena->binding_registry\(\) != registry/);
assert.match(
  rawMaterialization,
  /materialize_v8_typed_object\([\s\S]*?object,[\s\S]*?false,[\s\S]*?true\s*\)/,
);

const objectMaterialization = functionBody(
  bindings,
  "materialize_v8_typed_object",
);
const identityLookup = objectMaterialization.indexOf("find_identity_record(object)");
const receiverCreation = objectMaterialization.indexOf("NewInstance(context)");
assert.ok(identityLookup >= 0 && receiverCreation > identityLookup);
assert.match(objectMaterialization, /host_identity_checked = true/);
assert.match(objectMaterialization, /arena->allocate\([\s\S]*?host_identity_checked/);

const allocate = functionBody(arena, "V8TypedObjectArena::allocate");
assert.match(allocate, /find_native_identity_record\s*\(/);
assert.match(allocate, /attach_engine_object_host_binding\s*\(/);
assert.match(allocate, /rollback_failed_allocation_on_owner_thread\s*\(/);

const nativeFree = functionBody(
  arena,
  "V8TypedObjectArena::accept_engine_object_host_native_free",
);
assert.match(nativeFree, /host_binding_runtime_id\.load\s*\(/);
assert.match(nativeFree, /host_binding_generation\.load\s*\(/);
assert.match(nativeFree, /enqueue_native_destroy\s*\(/);

const refTransition = functionBody(
  arena,
  "V8TypedObjectArena::accept_engine_object_host_ref_transition",
);
assert.match(refTransition, /host_binding_runtime_id\.load\s*\(/);
assert.match(refTransition, /host_binding_generation\.load\s*\(/);
assert.match(refTransition, /publish_ref_transition\s*\(/);
assert.match(refTransition, /enqueue_ref_transition\s*\(/);

const close = functionBody(arena, "V8TypedObjectArena::finish_engine_object_host_close");
for (const invariant of [
  "pending_native_destroy_count",
  "pending_gc_release_count",
  "pending_ref_transition_count",
  "rejected_ref_transition_count",
  "live_binding_count",
  "callback_in_flight_count",
]) {
  assert.match(close, new RegExp(invariant, "u"));
}
assert.match(close, /engine_object_host->finish_close\s*\(/);

const teardown = functionBody(arena, "V8TypedObjectArena::teardown");
const beginClose = teardown.indexOf("begin_engine_object_host_close()");
const drain = teardown.indexOf("drain_gc_queue_at_safepoint()");
const finishClose = teardown.indexOf("finish_engine_object_host_close()");
assert.ok(beginClose >= 0 && drain > beginClose && finishClose > drain);
assert.match(teardown, /Object Host callback barrier is closed here/);

const snapshot = functionBody(arena, "V8TypedObjectArena::snapshot");
assert.match(snapshot, /result\["lifetimeBackend"\] = "engine-object-host-v1"/);
assert.match(snapshot, /engineObjectHostSessionOpen/);
assert.match(snapshot, /engineObjectHostLiveBindingCount/);
assert.match(snapshot, /engineObjectHostCallbacksInFlight/);

const probe = functionBody(bindings, "run_v8_typed_object_arena_probe");
for (const evidence of [
  "targetIdentitySame",
  "crossSessionIdentityIsolated",
  "nativeFreeQueuedForBoth",
  "externalNativeFreeConverged",
  "refcountedFinalReleaseConfirmed",
  "nodeAttachedGcPreservedIdentity",
  "nodeDetachedGcDestroyed",
  "nodeParentNativeDestroyConverged",
  "objectHostBackendActive",
]) {
  assert.match(probe, new RegExp(evidence, "u"));
  assert.match(runner, new RegExp(evidence, "u"));
}

assert.match(descriptor, /lifetimeBackend: "engine-object-host-v1"/);
assert.match(runner, /release-v8-test-probes/);
assert.match(runner, /artifactLabel: "windows-release-v8"/);
assert.match(runner, /formalRuntimePathSwitched: true/);
assert.equal(
  packageJson.scripts["test:engine-object-host-arena"],
  "node tests/run-engine-object-host-arena-validation.cjs",
);
// I3（对象生命周期架构文档第十五节）：每一条使已发布 record 失效的路径都必须先把
// wrapper 的 internal field 0 置空，release 的 receiver 解析才能只用一次 null 测试。
assert.match(header, /void clear_published_receiver_token\(V8TypedObjectRecord \*record\);/u);
const clearToken = functionBody(arena, "V8TypedObjectArena::clear_published_receiver_token");
assert.match(clearToken, /js_object\.IsEmpty\(\)/u);
assert.match(clearToken, /v8::HandleScope handle_scope\(isolate\)/u);
assert.match(clearToken, /SetAlignedPointerInInternalField\(0, nullptr\)/u);
for (const invalidationPath of [
  "V8TypedObjectArena::teardown",
  "V8TypedObjectArena::rollback_failed_allocation_on_owner_thread",
  "V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread",
  "V8TypedObjectArena::retire_validated_deferred_record_on_owner_thread",
  "V8TypedObjectArena::finalize_record_release_on_owner_thread",
  "V8TypedObjectArena::tombstone_host_binding_before_release",
  "V8TypedObjectArena::recycle_record_on_owner_thread",
]) {
  assert.match(
    functionBody(arena, invalidationPath),
    /clear_published_receiver_token\(/u,
    `${invalidationPath} 必须在使 record 失效前置空 receiver token（I3）。`,
  );
}

// release 构建的 receiver 解析只保留"读 field 0 + 非空测试 + namespace/引擎对象形状测试"。
const releaseArena = stripTestProbeBlocks(arena);
const releaseBindings = stripTestProbeBlocks(bindings);
const releaseResolveFields = functionBody(
  releaseArena,
  "V8TypedObjectArena::resolve_record_pointer_fields",
);
assert.match(releaseResolveFields, /if \(candidate == nullptr\) return false;/u);
assert.match(releaseResolveFields, /NAMESPACE_OBJECT/u);
for (const perCallCheck of [
  "is_owner_thread()",
  "runtime_epoch_exhausted",
  "generation_exhausted",
  "captured_epoch != arena_runtime_id",
  "record->opaque.generation != captured_generation",
  "native_destroyed.load",
  "record->opaque.owner_record != record",
]) {
  assert.equal(
    releaseResolveFields.includes(perCallCheck),
    false,
    `release 的 receiver 解析不得按调用复核 ${perCallCheck}；它只允许留在 test-probes 守卫中。`,
  );
}
const releaseResolvePointer = functionBody(
  releaseArena,
  "V8TypedObjectArena::resolve_record_pointer",
);
assert.match(releaseResolvePointer, /if \(candidate == nullptr\) return false;/u);
for (const perCallCheck of ["std::upper_bound", "sizeof(V8TypedObjectRecord)"]) {
  assert.equal(
    releaseResolvePointer.includes(perCallCheck),
    false,
    `release 不得在每次调用上做 ${perCallCheck} 的 arena 地址区间校验。`,
  );
}
const releaseSnapshot = functionBody(
  releaseBindings,
  "snapshot_v8_typed_object_receiver(\n    V8TypedObjectArena *arena",
);
assert.match(releaseSnapshot, /GetAlignedPointerFromInternalField\(0\)/u);
assert.match(releaseSnapshot, /out\.candidate->opaque\.generation/u);
assert.equal(
  releaseSnapshot.includes("GetInternalField(1)"),
  false,
  "release 不得在每次调用上读取 tagged 的 generation field 1。",
);
// test-probes 构建必须继续持有守卫，否则 I3 失效将无人发现。
assert.match(arena, /#if JSBRADGE_ENABLE_TEST_PROBES[\s\S]*?native_destroyed\.load\(std::memory_order_acquire\)/u);
assert.match(bindings, /#if JSBRADGE_ENABLE_TEST_PROBES[\s\S]*?GetInternalField\(1\)/u);

console.log("V8 formal Engine Object Host arena regression passed.");

function stripTestProbeBlocks(text) {
  const kept = [];
  const stack = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^#if\s+JSBRADGE_ENABLE_TEST_PROBES\b/u.test(trimmed)) {
      stack.push({ probe: true, inElse: false });
      continue;
    }
    if (/^#if/u.test(trimmed)) {
      stack.push({ probe: false, inElse: false });
      kept.push(line);
      continue;
    }
    if (/^#else\b/u.test(trimmed) && stack.length > 0) {
      const frame = stack[stack.length - 1];
      frame.inElse = true;
      if (!frame.probe) kept.push(line);
      continue;
    }
    if (/^#endif\b/u.test(trimmed) && stack.length > 0) {
      const frame = stack.pop();
      if (!frame.probe) kept.push(line);
      continue;
    }
    if (stack.every(frame => (frame.probe ? frame.inElse : true))) kept.push(line);
  }
  return kept.join("\n");
}

function functionBody(text, signature) {
  let start = text.indexOf(signature);
  let open = -1;
  while (start !== -1) {
    open = text.indexOf("{", start + signature.length);
    const semicolon = text.indexOf(";", start + signature.length);
    if (open !== -1 && (semicolon === -1 || open < semicolon)) break;
    start = text.indexOf(signature, start + signature.length);
  }
  assert.notEqual(start, -1, "Missing function: " + signature);
  assert.notEqual(open, -1, "Missing function body: " + signature);
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    if (text[index] === "}") depth -= 1;
    if (depth === 0) return text.slice(start, index + 1);
  }
  throw new Error("Unterminated function: " + signature);
}
