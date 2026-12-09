#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\r/g, "");
const header = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const build = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
const descriptor = read(
  "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",
);
const runner = read("tests/run-engine-object-host-arena-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

// These private caches had no producers or consumers. Their default native
// StringName still added construction/reset/destruction work to every record.
function rejectUnusedNodeNameCache(candidateHeader, candidateArena) {
  assert.doesNotMatch(candidateHeader, /\bcached_node_name(?:_valid)?\b/u);
  assert.doesNotMatch(candidateArena, /\bcached_node_name(?:_valid)?\b/u);
}
rejectUnusedNodeNameCache(header, arena);
for (const [candidateHeader, candidateArena] of [
  [header + "\nStringName cached_node_name;", arena],
  [header + "\nbool cached_node_name_valid = false;", arena],
  [header + "\nv8::Global<v8::String> cached_node_name;", arena],
  [header, arena + "\nrecord->opaque.cached_node_name = StringName();"],
  [header, arena + "\nrecord->cached_node_name.Reset();"],
]) {
  assert.throws(() => rejectUnusedNodeNameCache(candidateHeader, candidateArena));
}

assert.match(header, /const GodotTSXObjectHostV1 \*engine_object_host = nullptr/);
assert.match(header, /GodotTSXObjectHostSessionV1 engine_object_host_session = nullptr/);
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
assert.match(open, /godottsx_engine_object_host\(\)/);
assert.match(open, /engine_object_host->open_session\(this, &callbacks\)/);
assert.match(open, /engine_object_host_enqueue_native_free/);
assert.match(open, /engine_object_host_enqueue_ref_transition/);

const attach = functionBody(arena, "V8TypedObjectArena::attach_engine_object_host_binding");
assert.match(attach, /engine_object_host->attach\s*\(/);
assert.match(attach, /GODOTTSX_OBJECT_HOST_ATTACH_CREATED/);
assert.match(attach, /actual != record/);
assert.match(attach, /engine_object_host_binding_active\.store\s*\(/);

const detach = functionBody(arena, "V8TypedObjectArena::detach_engine_object_host_binding");
assert.match(detach, /engine_object_host->detach\s*\(/);
assert.match(detach, /record->host_object_key/);
assert.match(detach, /GODOTTSX_OBJECT_HOST_OK/);
// Successful detach owns identity revocation; recycling must not repeat it.
assert.ok((detach.match(/return true;/g) || []).length >= 2);
assert.equal((detach.match(/erase_engine_identity_record\s*\(/g) || []).length, 2);
assert.ok((detach.match(/identity_revoked/g) || []).length >= 3);
assert.match(header, /detach_engine_object_host_binding\([\s\S]*bool \*identity_revoked/u);
const recycle = functionBody(arena, "V8TypedObjectArena::recycle_record_on_owner_thread");
assert.match(recycle, /bool identity_revoked/);
assert.match(recycle, /detach_engine_object_host_binding\(record, &identity_revoked\)/);
assert.match(detach, /if \(result != GODOTTSX_OBJECT_HOST_OK\) return false;/);
const recycleIdentity = functionBody(arena, "V8TypedObjectArena::recycle_record_on_owner_thread");
assert.match(recycleIdentity, /if \(!detach_engine_object_host_binding\(record, &identity_revoked\)\) return;[\s\S]*?host_binding_runtime_id\.store\(0[\s\S]*?advance_generation[\s\S]*?free_list\.push_back\(record\)/);
assert.doesNotMatch(recycleIdentity, /erase_engine_identity_record\s*\(/,
  "recycle must rely on successful detach identity revocation, not lock/find the same entry again");

const lookup = functionBody(arena, "V8TypedObjectArena::lookup_engine_identity_record");
assert.match(header, /class EngineIdentityMap[\s\S]*?std::vector<Slot>\s+slots/u);
assert.doesNotMatch(header, /using EngineIdentityMap = std::unordered_map/);
assert.match(header, /mutable V8ArenaFastMutex engine_identity_mutex/);
assert.match(lookup, /std::lock_guard<V8ArenaFastMutex> lock\(engine_identity_mutex\)/);
assert.match(lookup, /engine_identity_records\.lookup\s*\(/);
assert.doesNotMatch(arena, /engine_object_host->lookup\s*\(/,
  "identity 命中不得重新进入 Host instance-binding 查询；当前冷路径也无该调用点。");
assert.match(lookup, /record->opaque\.generation != identity\.generation/);
assert.match(lookup, /record->native_destroyed\.load\s*\(/);
assert.match(lookup, /record->disposal_in_progress/);

const rawIdentity = functionBody(
  arena,
  "V8TypedObjectArena::find_engine_identity_record",
);
assert.match(rawIdentity, /lookup_engine_identity_record\s*\(/);
assert.match(lookup, /record->opaque\.engine_object_ptr\s*!=\s*object/);
assert.match(lookup, /record->host_object_key\s*!=\s*reinterpret_cast<uintptr_t>\(object\)/);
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
  "v8::Local<v8::Value> materialize_v8_engine_object(",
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

const allocateEntry = functionBody(arena, "V8TypedObjectArena::allocate(");
assert.match(allocateEntry, /allocation_context_valid\(\)/);
assert.match(allocateEntry, /allocate_in_valid_context\(/);
const allocate = functionBody(arena, "V8TypedObjectArena::allocate_in_valid_context");
assert.match(allocate, /find_native_identity_record\s*\(/);
assert.match(allocate, /attach_engine_object_host_binding\s*\(/);
assert.match(allocate, /rollback_failed_allocation_on_owner_thread\s*\(/);
assert.match(allocate, /publish_engine_identity_record\s*\(/);
const construct = functionBody(arena, "V8TypedObjectArena::construct_typed_object");
assert.ok(construct.indexOf("construct_attached(") <
  construct.indexOf("publish_engine_identity_record(record"));
assert.match(construct, /rollback_failed_allocation_on_owner_thread\s*\(/);
const publish = functionBody(arena, "V8TypedObjectArena::publish_engine_identity_record");
assert.match(publish, /fail_next_identity_map_publication/);
assert.match(publish, /old_record->native_destroyed\.load/);
assert.match(publish, /EngineIdentityMap::PutResult::FAILED/);
assert.doesNotMatch(publish, /engine_object_host->|ObjectDB::|js_object\./);
const exactErase = functionBody(arena, "V8TypedObjectArena::erase_engine_identity_record");
assert.match(exactErase, /engine_identity_records\.erase_if_matches\s*\(/);
assert.doesNotMatch(exactErase, /engine_object_host->|ObjectDB::|js_object\./);
const intentTombstone = functionBody(arena, "V8TypedObjectArena::tombstone_host_binding_before_release");
assert.doesNotMatch(intentTombstone, /erase_engine_identity_record/,
  "可取消销毁只撤销可命中性，保留 map 节点，恢复不得依赖一次新分配。");

const nativeFree = functionBody(
  arena,
  "V8TypedObjectArena::accept_engine_object_host_native_free",
);
assert.match(nativeFree, /host_binding_runtime_id\.load\s*\(/);
assert.match(nativeFree, /host_binding_generation\.load\s*\(/);
assert.match(nativeFree, /enqueue_native_destroy\s*\(/);
assert.ok(nativeFree.indexOf("erase_engine_identity_record(") <
  nativeFree.indexOf("direct_native_release_confirmed.store("));
assert.ok(nativeFree.indexOf("erase_engine_identity_record(") <
  nativeFree.indexOf("enqueue_native_destroy("));

const refTransition = functionBody(
  arena,
  "V8TypedObjectArena::accept_engine_object_host_ref_transition",
);
assert.match(refTransition, /host_binding_runtime_id\.load\s*\(/);
assert.match(refTransition, /host_binding_generation\.load\s*\(/);
assert.match(refTransition, /publish_ref_transition\s*\(/);
assert.match(refTransition, /enqueue_ref_transition\s*\(/);

const gcPrologue = functionBody(arena, "V8TypedObjectArena::ref_gc_prologue");
assert.match(gcPrologue, /kGCTypeProcessWeakCallbacks/);
assert.match(gcPrologue, /pending_ref_transition_head\.load\(std::memory_order_acquire\)/);
assert.match(gcPrologue, /js_object\.ClearWeak\(\)/);
assert.doesNotMatch(gcPrologue,
  /engine_object_host->|ObjectDB::|\.exchange\(|enqueue_|drain_|SetWeak\(|New\(|HandleScope|\.Get\(/,
  "GC prologue 只观察已有队列并提升根，不能调用 Host、摘链、分配或降级。");
const weakObject = functionBody(bindings, "void v8_typed_object_weak_callback(");
assert.ok(weakObject.indexOf("js_object.Reset()") < weakObject.indexOf("enqueue_gc_release("));
assert.doesNotMatch(weakObject, /ClearWeak|keep_wrapper_strong|SetWeak/,
  "first-pass 必须 Reset 触发句柄，不得反向复活。");
assert.match(functionBody(arena, "V8TypedObjectArena::~V8TypedObjectArena"),
  /RemoveGCPrologueCallback\(ref_gc_prologue, this\)/);
const detachIsolate = functionBody(arena, "V8TypedObjectArena::detach_for_isolate_dispose");
assert.ok(detachIsolate.indexOf("RemoveGCPrologueCallback(ref_gc_prologue, this)") <
  detachIsolate.indexOf("isolate = nullptr"));
const refDrain = functionBody(arena, "V8TypedObjectArena::drain_ref_transition_queue_at_safepoint");
assert.match(refDrain, /valid && !retiring && delta != 0/);
assert.match(refDrain, /valid && !deferred/);
assert.match(refDrain, /valid && \(deferred \|\|/);
const finalRelease = functionBody(arena, "V8TypedObjectArena::finalize_record_release_on_owner_thread");
assert.match(finalRelease, /release_retained_refcounted_through_host\(/);
assert.doesNotMatch(finalRelease, /engine_object_host->release_refcounted\(|record->ref_external_reference/,
  "归还自己的 Ref 不能由旧布尔账本推断原生对象必然销毁。");
assert.match(finalRelease, /record->awaiting_gc_release = true/);

const close = functionBody(arena, "V8TypedObjectArena::finish_engine_object_host_close");
for (const invariant of [
  "pending_native_destroy_count",
  "pending_gc_release_count",
  "pending_ref_transition_count",
  "rejected_ref_transition_count",
  "live_binding_count",
  "callback_in_flight_count",
  "engine_identity_map_empty",
]) {
  assert.match(close, new RegExp(invariant, "u"));
}
assert.match(close, /engine_object_host->finish_close\s*\(/);

const teardown = functionBody(arena, "V8TypedObjectArena::teardown");
const completedGuard = teardown.indexOf("if (teardown_completed)");
const speedJournalFlush = teardown.indexOf(
  "flush_js_owned_node_state_journal_at_safepoint()",
);
assert.ok(
  completedGuard >= 0 && speedJournalFlush > completedGuard,
  "completed arena teardown must be idempotent before the speed journal flush rejects a disposed arena",
);
const beginClose = teardown.indexOf("begin_engine_object_host_close()");
const drain = teardown.indexOf("drain_gc_queue_at_safepoint()");
const finishClose = teardown.indexOf("finish_engine_object_host_close()");
assert.ok(beginClose >= 0 && drain > beginClose && finishClose > drain);
const retiredDrain = teardown.indexOf("drain_ref_transition_queue_at_safepoint(true)");
assert.ok(retiredDrain > teardown.indexOf("!lifetime_release_succeeded") &&
  retiredDrain > teardown.indexOf("engine_object_host->callback_in_flight_count(") &&
  finishClose > retiredDrain);
assert.match(teardown, /Object Host callback barrier is closed here/);
assert.doesNotMatch(arena, /engine_identity_records\.clear\s*\(/);
assert.match(teardown, /engine_identity_records\.swap\(retired_empty_map\)/);

const snapshot = functionBody(arena, "V8TypedObjectArena::snapshot");
assert.match(snapshot, /result\["lifetimeBackend"\] = GODOTTSX_LIFETIME_BACKEND_NAME/);
const config = read("native/godottsx_runtime/core/godottsx_build_config.h");
assert.match(config, /#define GODOTTSX_LIFETIME_BACKEND_NAME "public-gdextension-v1"/);
assert.match(config, /#define GODOTTSX_LIFETIME_BACKEND_NAME "engine-object-host-v1"/);
assert.match(snapshot, /engineObjectHostSessionOpen/);
assert.match(snapshot, /engineObjectHostLiveBindingCount/);
assert.match(snapshot, /engineObjectHostCallbacksInFlight/);

const probe = functionBody(bindings, "run_v8_typed_object_arena_probe");
for (const evidence of [
  "targetIdentitySame",
  "crossSessionIdentityIsolated",
  "stringNameCacheSameHandleHit",
  "stringNameCacheHashCollisionSafe",
  "stringNameCacheLruBounded",
  "stringNameCacheClearZeroResidual",
  "nativeFreeQueuedForBoth",
  "externalNativeFreeConverged",
  "refcountedFinalReleaseConfirmed",
  "refGcBeforeLateReference",
  "refLateReferenceReleasedOnce",
  "refLateReferenceColdIdentity",
  "refLateReferenceFinalRelease",
  "refRetirementCasesPassed",
  "nodeAttachedGcPreservedIdentity",
  "nodeDetachedGcDestroyed",
  "nodeParentNativeDestroyConverged",
  "objectHostBackendActive",
]) {
  assert.match(probe, new RegExp(evidence, "u"));
  assert.match(runner, new RegExp(evidence, "u"));
}

assert.match(descriptor, /lifetimeBackend: "public-gdextension-v1"/);
assert.match(runner, /windowsV8RuntimeArtifactDefinition\(root, \{ testProbes: true, bindingProfile \}\)/);
assert.match(runner, /artifactLabel: releaseArtifact\.artifactLabel/);
assert.match(runner, /expectedBuild: testProbeArtifact\.build/);
assert.match(runner, /expectedBuild: releaseArtifact\.build/);
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { testProbes: true }).artifactPath,
  path.join(root, ".generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll"));
assert.equal(windowsV8RuntimeArtifactDefinition(root).artifactLabel, "windows-release-v8");
assert.match(runner, /formalRuntimePathSwitched: true/);
assert.equal(
  packageJson.scripts["test:engine-object-host-arena"],
  "node tests/run-engine-object-host-arena-validation.cjs",
);
// I3 继续防御回收后复用；native-free 通知到 safepoint 之间还必须由 release 存活检查拒绝。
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

// release 与 test-probes 必须执行相同安全检查，只有诊断计数可以被条件编译。
const releaseArena = stripTestProbeBlocks(arena);
const releaseBindings = stripTestProbeBlocks(bindings);
const releaseResolveFields = functionBody(
  releaseArena,
  "V8TypedObjectArena::resolve_record_pointer_fields",
);
assert.match(releaseResolveFields, /if \(candidate == nullptr\) return false;/u);
assert.match(releaseResolveFields, /NAMESPACE_OBJECT/u);
const releaseResolveContext = functionBody(releaseArena, "V8TypedObjectArena::record_context_valid");
const releaseResolveChain = releaseResolveContext + releaseResolveFields;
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
    releaseResolveChain.includes(perCallCheck),
    true,
    `release 必须保留 ${perCallCheck}，不得把失效窗口的拒绝延迟到 safepoint。`,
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
    true,
    `release 必须用 ${perCallCheck} 证明 arena 地址归属后才能解引用 token。`,
  );
}
const releaseSnapshot = functionBody(
  releaseBindings,
  "snapshot_v8_typed_object_receiver(\n    V8TypedObjectArena *arena",
);
assert.match(releaseSnapshot, /GetAlignedPointerFromInternalField\(0\)/u);
assert.doesNotMatch(releaseSnapshot, /out\.candidate->/u,
  "snapshot 不能在地址验证前解引用 record，也不能用复用后的 generation 替代 wrapper token。");
assert.match(releaseSnapshot, /GetInternalField\(1\)/u);
assert.match(releaseSnapshot, /generation->IsUint32\(\)/u);
assert.match(releaseResolveFields, /native_destroyed\.load\(std::memory_order_acquire\)/u);
assert.match(nativeFree, /native_destroyed\.compare_exchange_strong/u);

console.log("V8 formal Engine Object Host arena regression passed.");

function stripTestProbeBlocks(text) {
  const kept = [];
  const stack = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^#if\s+GODOTTSX_ENABLE_TEST_PROBES\b/u.test(trimmed)) {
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
  // 预处理分支可能共用右花括号，顶层函数的闭合行可直接界定函数体。
  const end = text.indexOf("\n}", open);
  assert.notEqual(end, -1, "Unterminated function: " + signature);
  return text.slice(start, end + 2);
}
