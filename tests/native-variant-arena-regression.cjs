#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const failures = [];

const arenaHeaderPath = "native/jsbradge_runtime/core/jsbradge_native_variant_arena.h";
const arenaSourcePath = "native/jsbradge_runtime/core/jsbradge_native_variant_arena.cpp";
const registryHeaderPath = "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h";
const registrySourcePath = "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp";
const runtimeHeaderPath = "native/jsbradge_runtime/core/jsbradge_runtime.h";
const runtimeSourcePath = "native/jsbradge_runtime/core/jsbradge_runtime.cpp";
const v8HeaderPath = "native/jsbradge_runtime/backends/v8/v8_runtime.h";
const v8SourcePath = "native/jsbradge_runtime/backends/v8/v8_runtime.cpp";
const runtimeSourcesPath = "native/jsbradge_runtime/build/scons/runtime_sources.py";
const headlessPath = "godot-js-bridge-demo/tests/headless_native_variant_arena_validation.gd";
const runnerPath = "tests/run-godot-native-variant-arena-validation.cjs";

let arenaHeader = "";
let arenaSource = "";
check("native Variant arena files exist", () => {
  arenaHeader = read(arenaHeaderPath);
  arenaSource = read(arenaSourcePath);
});

check("record and arena public contract is complete", () => {
  for (const declaration of [
    /struct\s+JsBradgeNativeVariantRecord/,
    /JsBradgeNativeVariantArena\s*\*\s*arena/,
    /JsBradgeTypedBindingRegistry\s*\*\s*registry/,
    /uint32_t\s+runtime_id/,
    /uint32_t\s+generation/,
    /uint64_t\s+release_id/,
    /Variant\s+value/,
    /bool\s+active/,
    /std::atomic\s*<\s*bool\s*>\s+queued_for_owner_thread_release/,
    /std::atomic\s*<\s*bool\s*>\s+release_callback_pending/,
    /class\s+JsBradgeNativeVariantArena/,
    /JsBradgeNativeVariantRecord\s*\*\s*allocate\s*\(\s*const Variant\s*&value\s*\)/,
    /JsBradgeNativeVariantError\s+dispose\s*\(\s*JsBradgeNativeVariantRecord\s*\*record\s*\)/,
    /void\s+release_from_gc_thread\s*\(\s*JsBradgeNativeVariantRecord\s*\*record\s*,\s*uint64_t\s+captured_release_id\s*\)\s*noexcept/,
    /void\s+release_from_v8_backing_store\s*\(\s*JsBradgeNativeVariantRecord\s*\*record\s*,\s*uint64_t\s+captured_release_id\s*\)\s*noexcept/,
    /JsBradgeNativeVariantError\s+drain_gc_queue_at_safepoint\s*\(\s*\)/,
    /Dictionary\s+snapshot\s*\(\s*\)\s*const/,
    /JsBradgeNativeVariantError\s+teardown\s*\(\s*\)/,
    /uint32_t\s+owner_thread_runtime_id\s*\(\s*\)\s*const/,
  ]) {
    assert.match(arenaHeader, declaration);
  }
  for (const error of ["OK", "WRONG_RUNTIME", "STALE_RECORD", "WRONG_THREAD", "ARENA_DISPOSED", "ALLOCATION_FAILED", "BACKING_STORE_PENDING"]) {
    assert.match(arenaHeader, new RegExp(`JSB_NATIVE_VARIANT_${error}`));
  }
});

check("fixed pages provide stable record addresses and owner free-list reuse", () => {
  assert.match(arenaHeader, /kRecordsPerPage\s*=\s*4096/);
  assert.match(arenaHeader, /struct\s+RecordPage/);
  assert.match(arenaHeader, /JsBradgeNativeVariantRecord\s*\*\s*records/);
  assert.match(arenaHeader, /size_t\s+constructed_count/);
  assert.match(arenaHeader, /struct\s+FreeRecordSlot/);
  assert.match(arenaHeader, /std::vector\s*<\s*FreeRecordSlot\s*>\s+free_list/);
  assert.match(arenaSource, /std::allocator\s*<\s*JsBradgeNativeVariantRecord\s*>/);
  assert.match(arenaSource, /new\s*\(\s*record\s*\)\s*JsBradgeNativeVariantRecord/);
  assert.doesNotMatch(
    arenaSource,
    /new\s*\([^)]*\)\s*JsBradgeNativeVariantRecord\s*\[\s*kRecordsPerPage\s*\]/,
    "arena pages must not eagerly construct every Variant record",
  );
  assert.match(arenaSource, /pages\.push_back/);
  assert.match(arenaSource, /free_list\.pop_back/);
  assert.match(arenaSource, /free_list\.push_back/);
  assert.match(arenaSource, /advance_generation\s*\(/);
  assert.match(arenaSource, /allocate_release_id\s*\(/);
  assert.match(arenaHeader, /std::map\s*<\s*uintptr_t\s*,\s*RecordPage\s*\*>\s+page_ranges/);
  const ownershipBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::owns_record_locked");
  assert.match(ownershipBody, /page_ranges\.upper_bound\s*\(\s*candidate\s*\)/);
  assert.match(ownershipBody, /RecordPage\s*\*\s*page/);
  assert.match(ownershipBody, /slot_index/);
  assert.match(ownershipBody, /slot_index\s*<\s*page->constructed_count/);
  assert.doesNotMatch(ownershipBody, /for\s*\([^)]*pages/, "record ownership lookup must not scan every arena page");
  const startBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::start_session");
  assert.doesNotMatch(startBody, /swap\s*\(\s*pages\s*\)|page_ranges\.clear/);
  assert.match(startBody, /outstanding_backing_store_count\.load\s*\([^)]*\)\s*!=\s*0/);
  assert.match(startBody, /gc_recycle_in_progress_count\s*!=\s*0/);
});

check("pointer ownership is proven before an untrusted record is dereferenced", () => {
  const body = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::validate_record_locked");
  const ownershipCheck = body.indexOf("owns_record_locked");
  const dereference = body.indexOf("record->");
  assert.notEqual(ownershipCheck, -1);
  assert.notEqual(dereference, -1);
  assert.ok(ownershipCheck < dereference, "record ownership must be checked before record fields are read");
  assert.match(arenaSource, /reinterpret_cast\s*<\s*uintptr_t\s*>/);
  assert.match(arenaSource, /candidate\s*-\s*begin/);
});

check("guarded release, trusted V8 transport, and owner-thread destruction are separated", () => {
  assert.match(arenaHeader, /std::thread::id\s+owner_thread/);
  assert.match(arenaHeader, /std::mutex\s+state_mutex/);
  assert.match(arenaHeader, /std::condition_variable\s+state_condition/);
  assert.doesNotMatch(arenaHeader, /gc_queue_mutex|pending_gc_release_tail/);
  assert.match(arenaHeader, /std::atomic\s*<\s*JsBradgeNativeVariantRecord\s*\*>\s+next_pending_gc_release/);
  assert.match(arenaHeader, /std::atomic\s*<\s*JsBradgeNativeVariantRecord\s*\*>\s+pending_gc_release_head/);
  assert.match(arenaHeader, /std::atomic\s*<\s*uint64_t\s*>\s+pending_gc_release_count/);
  assert.doesNotMatch(`${arenaHeader}\n${arenaSource}`, /pending_gc_releases|std::vector\s*<\s*JsBradgeNativeVariantRecord\s*\s*\*>/);
  assert.match(arenaSource, /std::this_thread::get_id\(\)\s*==\s*owner_thread/);

  const disposeBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::dispose");
  assert.match(disposeBody, /std::swap\s*\(\s*record->value\s*,\s*released_value\s*\)/);
  assert.match(disposeBody, /record->active\s*=\s*false/);
  assert.match(disposeBody, /record->awaiting_gc_release\.store\s*\(\s*true/);
  assert.doesNotMatch(disposeBody, /record->release_callback_pending\.store\s*\(\s*false/);
  assert.doesNotMatch(disposeBody, /record->generation\s*=\s*advance_generation/);
  assert.doesNotMatch(disposeBody, /free_list\.push_back/);
  assert.doesNotMatch(disposeBody, /explicit_recycled_record_count\s*\+=\s*1/);
  assertVariantReleaseOutsideLocks(disposeBody, "dispose");

  const guardedRelease = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::release_from_gc_thread");
  assert.match(guardedRelease, /owns_record_locked\s*\(\s*record\s*\)/);
  assert.ok(guardedRelease.indexOf("owns_record_locked(record)") < guardedRelease.indexOf("release_from_v8_backing_store"));

  const claim = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::claim_backing_store_release");
  assert.match(claim, /release_callback_pending\.compare_exchange_strong/);
  assert.match(claim, /captured_release_id\s*!=\s*record->release_id/);
  assert.doesNotMatch(claim, /state_mutex|owns_record_locked|page_ranges/);

  const enqueue = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::enqueue_claimed_owner_thread_release");
  assert.match(enqueue, /pending_gc_release_count\.fetch_add/);
  assert.match(enqueue, /pending_gc_release_head\.compare_exchange_weak/);
  assert.match(enqueue, /outstanding_backing_store_count\.fetch_sub/);
  assert.ok(enqueue.indexOf("pending_gc_release_count.fetch_add") < enqueue.indexOf("pending_gc_release_head.compare_exchange_weak"));
  assert.ok(enqueue.indexOf("pending_gc_release_head.compare_exchange_weak") < enqueue.indexOf("outstanding_backing_store_count.fetch_sub"));
  assert.doesNotMatch(enqueue, /state_mutex|owns_record_locked|reserve|resize|new\b|allocate\s*\(|push_back/);

  const drainBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::drain_gc_queue_at_safepoint");
  assert.match(drainBody, /pending_gc_release_head\.exchange\s*\(\s*nullptr/);
  assert.match(drainBody, /record->next_pending_gc_release\.exchange\s*\(/);
  assert.match(drainBody, /pending_gc_release_count\.fetch_sub\s*\(/);
  assert.doesNotMatch(drainBody, /pending_gc_release_count\.store\s*\(\s*0/);
  assert.doesNotMatch(drainBody, /std::vector|reserve|push_back\s*\(\s*record\s*\)/);
  assert.match(drainBody, /kReleaseBatchSize\s*=\s*64/);
  assert.match(drainBody, /std::array\s*<\s*Variant\s*,\s*kReleaseBatchSize\s*>/);
  assert.match(drainBody, /std::swap\s*\(\s*record->value\s*,\s*released_values\s*\[/);
  assert.match(drainBody, /free_list\.push_back\s*\(\s*\{\s*record\s*,\s*true\s*\}\s*\)/);
  assertVariantReleaseOutsideLocks(drainBody, "drain");

  const teardownBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::teardown");
  assert.match(teardownBody, /std::swap\s*\(\s*record\.value\s*,\s*released_value\s*\)/);
  assertVariantReleaseOutsideLocks(teardownBody, "teardown");
  const outstandingBarrier = teardownBody.indexOf("outstanding_backing_store_count.load");
  const disposedMutation = teardownBody.indexOf("disposed = true");
  assert.notEqual(outstandingBarrier, -1);
  assert.notEqual(disposedMutation, -1);
  assert.ok(outstandingBarrier < disposedMutation, "teardown must reject pending BackingStores before mutating arena state");
  assert.match(teardownBody, /return\s+JSB_NATIVE_VARIANT_BACKING_STORE_PENDING/);
  assert.match(teardownBody, /gc_recycle_in_progress_count\s*==\s*0/);
  assert.doesNotMatch(teardownBody, /records\.reserve|std::vector\s*</);
  assert.doesNotMatch(
    arenaSource,
    /record(?:->|\.)value\s*=\s*Variant\s*\(\s*\)/,
    "reference-bearing record values must be detached under state_mutex and destroyed after unlock",
  );
});

check("owner state uses one mutex while trusted MPSC transport stays lock-free", () => {
  assert.match(arenaHeader, /bool\s+teardown_in_progress/);
  for (const signature of [
    "JsBradgeNativeVariantArena::start_session",
    "JsBradgeNativeVariantArena::allocate",
    "JsBradgeNativeVariantArena::dispose",
    "JsBradgeNativeVariantArena::release_from_gc_thread",
    "JsBradgeNativeVariantArena::release_claimed_direct_from_gc_thread",
    "JsBradgeNativeVariantArena::drain_gc_queue_at_safepoint",
    "JsBradgeNativeVariantArena::snapshot",
    "JsBradgeNativeVariantArena::teardown",
    "JsBradgeNativeVariantArena::runtime_id",
  ]) {
    assert.match(findMethodBody(arenaSource, signature), /state_mutex/, `${signature} must lock state_mutex`);
  }
  assert.match(
    findMethodBody(arenaSource, "JsBradgeNativeVariantArena::allocate_page"),
    /state_mutex|lock_guard/,
    "record pages must be published under the mutex used by GC ownership checks",
  );
  assert.doesNotMatch(arenaSource, /gc_queue_mutex/);
  assert.doesNotMatch(
    findMethodBody(arenaSource, "JsBradgeNativeVariantArena::enqueue_claimed_owner_thread_release"),
    /state_mutex/,
  );
  const startBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::start_session");
  assert.match(startBody, /teardown_in_progress[\s\S]*JSB_NATIVE_VARIANT_ARENA_DISPOSED/);
  const teardownBody = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::teardown");
  assert.ok(
    teardownBody.indexOf("teardown_in_progress = true") <
      teardownBody.indexOf("released_value = Variant()"),
    "teardown must close restart before destroying detached values",
  );
  assert.ok(
    teardownBody.lastIndexOf("teardown_in_progress = false") >
      teardownBody.lastIndexOf("released_value = Variant()"),
    "teardown may reopen restart only after every detached value is destroyed",
  );
});

check("page allocation publishes only after every potentially throwing allocation succeeds", () => {
  const body = findMethodBody(arenaSource, "JsBradgeNativeVariantArena::allocate_page");
  const pagesReserve = body.indexOf("pages.reserve");
  const freeListReserve = body.indexOf("free_list.reserve");
  const requiredFreeCapacity = body.indexOf("required_free_record_capacity");
  const rangeEmplace = body.indexOf("page_ranges.emplace");
  const pagePublish = body.indexOf("pages.push_back");
  const freeListPublish = body.indexOf("free_list.push_back");
  for (const [label, index] of Object.entries({ pagesReserve, freeListReserve, requiredFreeCapacity, rangeEmplace, pagePublish, freeListPublish })) {
    assert.notEqual(index, -1, `allocate_page is missing ${label}`);
  }
  assert.ok(pagesReserve < rangeEmplace && freeListReserve < rangeEmplace);
  assert.ok(rangeEmplace < pagePublish && pagePublish < freeListPublish);
  assert.match(
    body,
    /const\s+size_t\s+required_free_record_capacity\s*=\s*\(\s*pages\.size\s*\(\s*\)\s*\+\s*1\s*\)\s*\*\s*kRecordsPerPage/,
  );
  assert.match(body, /free_list\.reserve\s*\(\s*required_free_record_capacity\s*\)/);
  assert.doesNotMatch(body, /free_list\.reserve\s*\(\s*free_list\.size\s*\(\s*\)\s*\+\s*kRecordsPerPage\s*\)/);
  assert.match(body, /try\s*\{/);
  assert.match(body, /catch\s*\(\s*\.\.\.\s*\)/);
  assert.doesNotMatch(body, /page_ranges\s*\[/, "map operator[] may allocate after page publication");
  assert.match(body, /static_assert\s*\(\s*std::is_nothrow_move_constructible_v\s*<\s*RecordPagePtr\s*>\s*\)/);
  assert.match(body, /static_assert\s*\(\s*std::is_nothrow_copy_constructible_v\s*<\s*FreeRecordSlot\s*>\s*\)/);
});

check("arena is independent from VariantCellStore", () => {
  assert.doesNotMatch(`${arenaHeader}\n${arenaSource}`, /VariantCell|variant_cell|variant_cells\s*\(/);
  assert.doesNotMatch(
    `${arenaHeader}\n${arenaSource}`,
    /JsBradgeNativeVariantGcRelease|GcReleaseToken|gc_release_token|acquire_gc_release/i,
  );
});

check("registry owns one arena and exposes lifecycle APIs", () => {
  const registryHeader = read(registryHeaderPath);
  const registrySource = read(registrySourcePath);
  assert.match(registryHeader, /JsBradgeNativeVariantArena\s*&\s*native_variants\s*\(\s*\)/);
  assert.match(registryHeader, /JsBradgeNativeVariantError\s+native_variant_safepoint\s*\(\s*\)/);
  assert.match(registryHeader, /JsBradgeNativeVariantError\s+teardown_native_variants\s*\(\s*\)/);
  assert.match(registryHeader, /JsBradgeNativeVariantArena\s+native_variant_arena/);
  assert.match(registrySource, /native_variant_arena\s*\(\s*this\s*\)/);
  assert.match(registrySource, /native_variant_arena\.drain_gc_queue_at_safepoint\s*\(\s*\)/);
  assert.match(registrySource, /native_variant_arena\.teardown\s*\(\s*\)/);
});

check("runtime frame, V8 checkpoint, and teardown are real safepoints", () => {
  const runtimeHeader = read(runtimeHeaderPath);
  const runtimeSource = read(runtimeSourcePath);
  const v8Header = read(v8HeaderPath);
  const v8Source = read(v8SourcePath);

  assert.match(runtimeHeader, /void\s+_process\s*\(\s*double\s+delta\s*\)\s*override/);
  assert.match(findMethodBody(runtimeSource, "void JsBradgeRuntime::_process"), /native_variant_safepoint\s*\(/);
  assert.match(findMethodBody(runtimeSource, "void JsBradgeRuntime::run_runtime_gc"), /native_variant_safepoint\s*\(/);

  assert.match(v8Header, /JsBradgeTypedBindingRegistry\s*\*\s*typed_binding_registry/);
  const jobsBody = findMethodBody(v8Source, "V8Runtime::drain_pending_jobs");
  const checkpoint = jobsBody.indexOf("PerformMicrotaskCheckpoint");
  const arenaDrain = jobsBody.lastIndexOf("native_variant_safepoint");
  assert.notEqual(checkpoint, -1);
  assert.notEqual(arenaDrain, -1);
  assert.ok(checkpoint < arenaDrain, "arena drain must follow the V8 microtask checkpoint");

  const unbindBody = findMethodBody(v8Source, "V8Runtime::dispose_typed_godot_bindings");
  assert.match(unbindBody, /typed_binding_registry\s*==\s*registry/);
  assert.match(unbindBody, /typed_binding_registry\s*=\s*nullptr/);
  assert.match(findMethodBody(v8Source, "V8Runtime::run_gc"), /typed_binding_registry\s*!=\s*nullptr/);

  const disposeBody = findMethodBody(runtimeSource, "void JsBradgeRuntime::dispose_runtime");
  assert.match(disposeBody, /teardown_backend_session\s*\(/);
  const teardownBody = findMethodBody(
    runtimeSource,
    "void JsBradgeRuntime::teardown_backend_session",
  );
  const healthBody = findMethodBody(
    runtimeSource,
    "Dictionary JsBradgeRuntime::get_runtime_health",
  );
  const backendDispose = teardownBody.indexOf("backend->dispose()");
  const arenaTeardown = teardownBody.indexOf("teardown_native_variants");
  assert.notEqual(backendDispose, -1);
  assert.notEqual(arenaTeardown, -1);
  assert.ok(backendDispose < arenaTeardown, "V8 context/isolate must be destroyed before arena teardown");
  assert.match(teardownBody, /const\s+JsBradgeNativeVariantError\s+native_safepoint_error/);
  assert.match(teardownBody, /const\s+JsBradgeNativeVariantError\s+native_teardown_error/);
  assert.match(teardownBody, /teardown\s*\[\s*["']nativeVariantSafepointError["']\s*\]/);
  assert.match(teardownBody, /teardown\s*\[\s*["']nativeVariantTeardownError["']\s*\]/);
  assert.match(teardownBody, /teardown\s*\[\s*["']ok["']\s*\]/);
  assert.match(teardownBody, /initialized\s*=\s*false/);
  assert.match(healthBody, /health\s*\[\s*["']backendSelectionError["']\s*\]/);
  assert.match(teardownBody, /const\s+bool\s+native_variant_was_disposed/);
  assert.match(
    teardownBody,
    /native_variant_was_disposed\s*\?\s*JSB_NATIVE_VARIANT_OK\s*:\s*typed_binding_registry\.native_variant_safepoint\s*\(\s*\)/,
  );
});

check("arena source is compiled by every native runtime variant", () => {
  assert.match(read(runtimeSourcesPath), /["']core\/jsbradge_native_variant_arena\.cpp["']/);
});

check("debug-only Godot validation and Windows V8 runner exist", () => {
  const runtimeHeader = read(runtimeHeaderPath);
  const runtimeSource = read(runtimeSourcePath);
  const headless = read(headlessPath);
  const runner = read(runnerPath);
  assert.match(runtimeHeader, /#if JSBRADGE_ENABLE_NATIVE_VARIANT_TESTS[\s\S]*run_native_variant_arena_self_test/);
  assert.match(runtimeSource, /#if JSBRADGE_ENABLE_NATIVE_VARIANT_TESTS[\s\S]*JsBradgeRuntime::run_native_variant_arena_self_test/);
  for (const evidence of [
    "stableRecordAddresses",
    "freeListReused",
    "generationAdvanced",
    "foreignRecordRejected",
    "unconstructedSlotRejected",
    "wrongThreadRejected",
    "disposeReservedUntilGc",
    "noReuseBeforeGc",
    "disposedRecordRecycledAfterGc",
    "duplicateEnqueueIgnored",
    "ownerThreadDestroyedReferences",
    "v8MicrotaskCheckpointDrained",
    "concurrentStressPassed",
    "liveArenaInitiallyClean",
    "liveArenaRestoredFresh",
    "registryUnbindDisposePassed",
    "registryRebindPassed",
    "rebindErrorEmpty",
    "rebindV8BackendInitialized",
    "rebindArenaRuntimeAdvanced",
    "teardownIdempotent",
    "directRecycleTeardownInterleaving",
    "mpscPublishWindowInterleaving",
    "sameSlotLateReleaseIdRejected",
    "crossSessionLateReleaseIdRejected",
    "backingStorePendingTeardownRejected",
    "backingStorePendingStatePreserved",
    "backingStoreCallbackThenTeardownSucceeded",
    "backingStoreBarrierRestartSucceeded",
    "multiPageActiveBoundaryReached",
    "multiPageFreeRecordCapacityReserved",
    "multiPageRecycleCapacityInvariant",
    "activeRecordCount",
    "pendingGcReleaseCount",
    "outstandingBackingStoreCount",
  ]) {
    assert.match(headless, new RegExp(evidence));
  }
  assert.match(runner, /release-v8-test-probes/);
  assert.match(runner, /artifactLabel:\s*"windows-release-v8"/);
  assert.match(runner, /releasePurityScriptSource/);
  assert.match(runner, /run_native_variant_arena_self_test/);
  assert.match(runner, /probeMethodVisible/);
  assert.match(runner, /binaryForbiddenMarkersAbsent/);
  assert.match(runner, /releaseBuildTestProbes/);
  assert.match(runner, /assertNativeRuntimeArtifactFresh/);
  assert.match(runner, /requireProvenance:\s*true/);
  assert.match(runner, /headless_native_variant_arena_validation\.gd/);
  assert.match(runner, /createHash\s*\(\s*["']sha256["']\s*\)/);
  assert.match(runner, /native_variant_arena_validation_passed:v8/);
  assert.match(runner, /\.generated-checks/);
  assert.match(runner, /project\.godot/);
  assert.match(runner, /extension_list\.cfg/);
  assert.match(runner, /jsbradge_runtime\.gdextension/);
  assert.match(runner, /generatedProject/);
  for (const evidence of ["sourceSha256", "generatedSha256", "canonicalSha256Before", "canonicalSha256After"]) {
    assert.match(runner, new RegExp(evidence));
  }
  assert.doesNotMatch(runner, /backupDll|quickjs-backup|copyWithRetry\(sourceDll,\s*loadedDll\)/);
  assert.match(runner, /canonicalSha256After[\s\S]*canonicalSha256Before/);
  assert.match(runner, /process\.pid/);
  assert.match(runtimeSource, /JsBradgeTypedBindingRegistry\s+semantic_registry/);
  assert.match(runtimeSource, /JsBradgeTypedBindingRegistry\s+stress_registry/);
  const selfTestBody = findMethodBody(runtimeSource, "Dictionary JsBradgeRuntime::run_native_variant_arena_self_test");
  assert.match(selfTestBody, /liveArenaInitiallyClean/);
  assert.match(selfTestBody, /liveArenaRestoredFresh/);
  assert.match(selfTestBody, /teardown_native_variants\s*\(\s*\)/);
  assert.match(selfTestBody, /start_native_variant_session\s*\(\s*\)/);
  assert.match(selfTestBody, /unconstructedSlotRejected/);
  assert.match(selfTestBody, /directRecycleTeardownInterleaving/);
  assert.match(selfTestBody, /mpscPublishWindowInterleaving/);
  assert.match(selfTestBody, /debug_wait_for_owner_release_publish_pause/);
  assert.match(selfTestBody, /JSB_NATIVE_VARIANT_BACKING_STORE_PENDING/);
  assert.match(selfTestBody, /sameSlotLateReleaseIdRejected/);
  assert.match(selfTestBody, /crossSessionLateReleaseIdRejected/);
  assert.match(selfTestBody, /backingStorePendingTeardownRejected/);
  assert.match(selfTestBody, /JSB_NATIVE_VARIANT_BACKING_STORE_PENDING/);
  assert.match(selfTestBody, /multi_page_active_target\s*=\s*4097/);
  assert.match(selfTestBody, /freeRecordCapacity/);
  assert.match(selfTestBody, /multiPageBeforeRecycle/);
  assert.match(selfTestBody, /multiPageAfterRecycle/);
  assert.match(arenaSource, /result\s*\[\s*["']freeRecordCapacity["']\s*\]/);
});

assert.equal(
  failures.length,
  0,
  `Native Variant arena regression is RED:\n- ${failures.join("\n- ")}`,
);

console.log("Native Variant arena ownership and lifecycle regression passed.");

function check(label, assertion) {
  try {
    assertion();
  } catch (error) {
    failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `missing file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function findMethodBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing method implementation: ${signature}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `missing method body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`unclosed method body: ${signature}`);
}

function assertVariantReleaseOutsideLocks(body, label) {
  const releasePattern = /released_value(?:s\s*\[\s*index\s*\])?\s*=\s*Variant\s*\(\s*\)/g;
  const releases = [...body.matchAll(releasePattern)];
  assert.ok(releases.length > 0, `${label} must explicitly destroy detached Variant values before returning`);
  const lockScopes = findLockScopes(body);
  for (const release of releases) {
    assert.ok(
      lockScopes.every((scope) => release.index < scope.start || release.index > scope.end),
      `${label} destroys a detached Variant while state_mutex is locked`,
    );
  }
}

function findLockScopes(body) {
  const scopes = [];
  const lockPattern = /std::lock_guard\s*<\s*std::mutex\s*>[^;]*state_mutex[^;]*;/g;
  for (const match of body.matchAll(lockPattern)) {
    const stack = [];
    for (let index = 0; index < match.index; index += 1) {
      if (body[index] === "{") stack.push(index);
      if (body[index] === "}") stack.pop();
    }
    assert.ok(stack.length > 0, "state_mutex lock must be inside a lexical scope");
    const start = stack.at(-1);
    let depth = 0;
    let end = -1;
    for (let index = start; index < body.length; index += 1) {
      if (body[index] === "{") depth += 1;
      if (body[index] === "}") depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
    assert.notEqual(end, -1, "state_mutex lock scope must close");
    scopes.push({ start, end });
  }
  assert.ok(scopes.length > 0, "expected at least one state_mutex lock scope");
  return scopes;
}
