#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const arenaHeader = read("native/godottsx_runtime/core/godottsx_native_variant_arena.h");
const arenaSource = read("native/godottsx_runtime/core/godottsx_native_variant_arena.cpp");
const wrapperSource = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const headless = read("godot-js-bridge-demo/tests/headless_native_variant_arena_validation.gd");

assert.match(arenaHeader, /mutable\s+std::mutex\s+state_mutex/);
assert.match(arenaHeader, /std::condition_variable\s+state_condition/);
assert.match(arenaHeader, /bool\s+gc_recycle_in_progress\s*=\s*false/);
assert.match(arenaHeader, /uint64_t\s+release_id\s*=\s*0/);
assert.match(arenaHeader, /std::atomic\s*<\s*bool\s*>\s+release_callback_pending\s*\{\s*false\s*\}/);
assert.match(
  arenaHeader,
  /void\s+release_from_gc_thread\s*\(\s*GodotTSXNativeVariantRecord\s*\*record\s*,\s*uint64_t\s+captured_release_id\s*\)\s*noexcept/,
);
assert.match(arenaHeader, /std::atomic\s*<\s*GodotTSXNativeVariantRecord\s*\*>\s+next_pending_gc_release/);
assert.match(arenaHeader, /std::atomic\s*<\s*GodotTSXNativeVariantRecord\s*\*>\s+pending_gc_release_head/);
assert.doesNotMatch(arenaHeader, /pending_gc_release_tail/);
assert.match(arenaHeader, /std::atomic\s*<\s*uint64_t\s*>\s+pending_gc_release_count/);
assert.match(arenaHeader, /uint64_t\s+gc_direct_recycle_count\s*=\s*0/);
assert.match(arenaHeader, /std::atomic\s*<\s*uint64_t\s*>\s+outstanding_backing_store_count/);
assert.match(arenaHeader, /std::atomic\s*<\s*uint64_t\s*>\s+record_release_count/);
assert.match(
  arenaHeader,
  /GodotTSXNativeVariantError\s+cancel_unpublished_record\s*\(\s*GodotTSXNativeVariantRecord\s*\*record\s*\)/,
);
const productionReleaseSources = `${arenaHeader}\n${arenaSource}\n${wrapperSource}`;
for (const removedTokenPath of [
  /GodotTSXNativeVariantGcRelease/,
  /GcReleaseToken/,
  /gc_release_token/i,
  /acquire_gc_release/,
  /allocate_gc_release_token_page/,
]) {
  assert.doesNotMatch(productionReleaseSources, removedTokenPath);
}

const policy = functionBody(arenaSource, "variant_requires_owner_thread_release");
for (const type of ["Variant::CALLABLE", "Variant::ARRAY", "Variant::DICTIONARY"]) {
  assert.match(policy, new RegExp(type.replace("::", "\\s*::\\s*")));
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
  assert.doesNotMatch(policy, new RegExp(`Variant\\s*::\\s*${type}`));
}

const guardedRelease = methodBody(arenaSource, "GodotTSXNativeVariantArena::release_from_gc_thread");
assert.match(guardedRelease, /owns_record_locked\s*\(\s*record\s*\)/);
assert.ok(
  guardedRelease.indexOf("owns_record_locked(record)") <
    guardedRelease.indexOf("release_from_v8_backing_store(record"),
  "record ownership must be proven before the stable record is dereferenced",
);
const claim = methodBody(arenaSource, "GodotTSXNativeVariantArena::claim_backing_store_release");
assert.match(claim, /gc_release_request_count\.fetch_add/);
assert.match(claim, /captured_release_id\s*!=\s*record->release_id/);
assert.match(claim, /release_callback_pending\.compare_exchange_strong/);
assert.match(claim, /record_release_count\.fetch_add/);
assert.doesNotMatch(claim, /state_mutex|owns_record_locked|page_ranges/);

const enqueue = methodBody(arenaSource, "GodotTSXNativeVariantArena::enqueue_claimed_owner_thread_release");
assert.match(enqueue, /pending_gc_release_count\.fetch_add/);
assert.match(enqueue, /pending_gc_release_head\.compare_exchange_weak/);
assert.match(enqueue, /outstanding_backing_store_count\.fetch_sub/);
assert.ok(enqueue.indexOf("pending_gc_release_count.fetch_add") < enqueue.indexOf("pending_gc_release_head.compare_exchange_weak"));
assert.ok(enqueue.indexOf("pending_gc_release_head.compare_exchange_weak") < enqueue.indexOf("outstanding_backing_store_count.fetch_sub"));
assert.doesNotMatch(enqueue, /state_mutex|owns_record_locked|push_back|reserve|resize|new\b|allocate\s*\(/);

const backingStoreRelease = methodBody(
  arenaSource,
  "GodotTSXNativeVariantArena::release_from_v8_backing_store",
);
assert.match(backingStoreRelease, /if\s*\(\s*record->requires_owner_thread_release\s*\)/);
assert.doesNotMatch(
  backingStoreRelease,
  /requires_owner_thread_release\s*&&\s*!record->payload_released_on_owner_thread/,
);
assert.ok(
  backingStoreRelease.indexOf("if (record->requires_owner_thread_release)") <
    backingStoreRelease.indexOf("release_claimed_direct_from_gc_thread"),
  "all reference-bearing Variants must enqueue before the direct recycle path",
);

const directRelease = methodBody(
  arenaSource,
  "GodotTSXNativeVariantArena::release_claimed_direct_from_gc_thread",
);
assert.match(directRelease, /release_runtime_id\s*=\s*record->runtime_id/);
assert.match(directRelease, /release_runtime_id\s*!=\s*arena_runtime_id/);
assert.match(directRelease, /record->gc_recycle_in_progress\s*=\s*true/);
assert.match(directRelease, /outstanding_backing_store_count\.fetch_sub/);
assert.match(directRelease, /std::swap\s*\(\s*record->value\s*,\s*released_value\s*\)/);
assert.match(directRelease, /released_value\s*=\s*Variant\s*\(\s*\)/);
assert.match(directRelease, /record->generation\s*=\s*advance_generation/);
assert.match(directRelease, /free_list\.push_back\s*\(\s*\{\s*record\s*,\s*true\s*\}\s*\)/);
assert.match(directRelease, /gc_direct_recycle_count\s*\+=\s*1/);
assert.doesNotMatch(directRelease, /std::terminate/);
assert.ok(
  directRelease.indexOf("released_value = Variant()") <
    directRelease.indexOf("gc_direct_recycle_count += 1"),
  "direct recycle must be counted only after detached payload destruction",
);
assert.ok(
  directRelease.indexOf("free_list.push_back({ record, true })") <
    directRelease.indexOf("gc_direct_recycle_count += 1"),
  "live arena direct recycle must publish the free slot before counting completion",
);
const completionCountIndex = directRelease.indexOf("gc_recycle_in_progress_count -= 1");
const completionNotifyIndex = directRelease.indexOf("state_condition.notify_all()");
assert.notEqual(completionCountIndex, -1);
assert.notEqual(completionNotifyIndex, -1);
const completionLockScope = lockScopes(directRelease).find(
  (scope) => completionCountIndex > scope.start && completionCountIndex < scope.end,
);
assert.notEqual(completionLockScope, undefined, "direct completion count must change under state_mutex");
assert.ok(
  completionNotifyIndex > completionCountIndex && completionNotifyIndex < completionLockScope.end,
  "the zero-count notification must happen inside the final state_mutex completion block",
);
assert.equal(
  directRelease.slice(completionLockScope.end + 1, -1).trim(),
  "",
  "release_from_gc_thread must not access arena state after unlocking its completion block",
);
assertVariantReleaseOutsideLocks(directRelease);

const allocate = methodBody(arenaSource, "GodotTSXNativeVariantArena::allocate");
assert.match(allocate, /record->release_id\s*=\s*allocate_release_id\s*\(\s*\)/);
assert.match(allocate, /record->release_callback_pending\.store\s*\(\s*true/);
assert.match(allocate, /outstanding_backing_store_count\.fetch_add/);

const allocatePage = methodBody(arenaSource, "GodotTSXNativeVariantArena::allocate_page");
assert.match(
  allocatePage,
  /const\s+size_t\s+required_free_record_capacity\s*=\s*\(\s*pages\.size\s*\(\s*\)\s*\+\s*1\s*\)\s*\*\s*kRecordsPerPage/,
);
assert.match(allocatePage, /free_list\.reserve\s*\(\s*required_free_record_capacity\s*\)/);
assert.doesNotMatch(allocatePage, /free_list\.size\s*\(\s*\)\s*\+\s*kRecordsPerPage/);
assert.ok(
  allocatePage.indexOf("free_list.reserve(required_free_record_capacity)") <
    allocatePage.indexOf("page_ranges.emplace"),
  "the total slot capacity must be reserved before page publication",
);
assert.match(arenaSource, /result\s*\[\s*["']freeRecordCapacity["']\s*\]/);

const cancel = methodBody(arenaSource, "GodotTSXNativeVariantArena::cancel_unpublished_record");
assert.match(cancel, /record->release_callback_pending\.store\s*\(\s*false/);
assert.match(cancel, /outstanding_backing_store_count\.fetch_sub/);
assert.doesNotMatch(cancel, /push_back\s*\([^)]*pending_gc_releases/);
assert.doesNotMatch(cancel, /reserve|resize|new\b|allocate\s*\(/);

const startSession = methodBody(arenaSource, "GodotTSXNativeVariantArena::start_session");
assert.match(startSession, /outstanding_backing_store_count\.load\s*\([^)]*\)\s*!=\s*0/);
assert.match(startSession, /gc_recycle_in_progress_count\s*!=\s*0/);
assert.doesNotMatch(startSession, /swap\s*\(\s*pages\s*\)|page_ranges\.clear/);
assert.match(startSession, /for\s*\([^)]*pages/);
assert.match(startSession, /free_list\.push_back\s*\(\s*\{\s*&?record/);
assert.ok(
  startSession.indexOf("outstanding_backing_store_count.load") <
    startSession.indexOf("if (!disposed) return JSB_NATIVE_VARIANT_OK"),
  "start_session must enforce the outstanding/in-progress barrier before its idempotent return",
);
assert.match(startSession, /pending_gc_release_head\.store\s*\(\s*nullptr/);
assert.match(startSession, /pending_gc_release_count\.store\s*\(\s*0/);

const drain = methodBody(arenaSource, "GodotTSXNativeVariantArena::drain_gc_queue_at_safepoint");
assert.match(drain, /pending_gc_release_head\.exchange\s*\(\s*nullptr/);
assert.match(drain, /record->next_pending_gc_release\.exchange\s*\(/);
assert.match(drain, /pending_gc_release_count\.fetch_sub\s*\(/);
assert.doesNotMatch(drain, /pending_gc_release_count\.store\s*\(\s*0/);
assert.match(drain, /kReleaseBatchSize\s*=\s*64/);
assert.match(drain, /released_values\s*\[\s*index\s*\]\s*=\s*Variant\s*\(\s*\)/);
assert.doesNotMatch(drain, /std::vector|reserve|push_back\s*\(\s*record\s*\)/);

const initializeWrapper = bodyAt(
  wrapperSource,
  wrapperSource.lastIndexOf("bool initialize_v8_native_variant_wrapper"),
);
assert.match(initializeWrapper, /arena->cancel_unpublished_record\s*\(\s*record\s*\)/);
assert.match(initializeWrapper, /watch_v8_native_variant_wrapper\s*\(/);
assert.match(initializeWrapper, /SetInternalField\s*\(\s*1\s*,\s*state->active_lifetime_marker\.Get/);
assert.doesNotMatch(initializeWrapper, /NewBackingStore|ArrayBuffer/);

const weakCallback = functionBody(wrapperSource, "v8_native_variant_weak_callback");
assert.match(weakCallback, /release_id/);
assert.match(weakCallback, /record->arena->release_from_gc_thread\s*\(\s*record\s*,\s*release_id\s*\)/);
assert.match(weakCallback, /token->wrapper\.Reset\s*\(\s*\)/);
assert.doesNotMatch(weakCallback, /state_mutex|drain_gc_queue_at_safepoint/);
assert.match(wrapperSource, /v8::WeakCallbackType::kParameter/);
assert.doesNotMatch(wrapperSource, /NewBackingStore|v8_native_variant_backing_store_deleter/);
assert.doesNotMatch(productionReleaseSources, /pending_gc_releases/);

assert.match(arenaSource, /result\s*\[\s*["']gcDirectRecycleCount["']\s*\]/);
assert.match(arenaSource, /result\s*\[\s*["']outstandingBackingStoreCount["']\s*\]/);
assert.match(arenaSource, /result\s*\[\s*["']recordReleaseCount["']\s*\]/);
for (const marker of [
  "packedGcDirectRecycle",
  "arrayGcDeferredToOwner",
  "disposedReferenceRecordDeferredToOwner",
  "directRecycleTeardownInterleaving",
  "mpscPublishWindowInterleaving",
  "sameSlotLateReleaseIdRejected",
  "crossSessionLateReleaseIdRejected",
  "backingStorePendingTeardownRejected",
  "backingStorePendingStatePreserved",
  "backingStoreCallbackThenTeardownSucceeded",
  "backingStoreBarrierRestartSucceeded",
]) {
  assert.match(runtimeSource, new RegExp(marker));
  assert.match(headless, new RegExp(marker));
}
assert.match(wrapperSource, /activePackedGcDirectRecycle/);
assert.match(
  read("godot-js-bridge-demo/tests/headless_v8_native_variant_lifetime_validation.gd"),
  /activePackedGcDirectRecycle/,
);
assert.match(arenaHeader, /bool\s+debug_wait_for_direct_recycle_claim\s*\(\s*\)/);
assert.match(arenaHeader, /bool\s+debug_resume_direct_recycle_when_teardown_waits\s*\(\s*\)/);
assert.match(arenaHeader, /bool\s+debug_direct_recycle_teardown_probe_succeeded\s*\(\s*\)/);
assert.match(arenaHeader, /bool\s+debug_direct_recycle_probe_failed\s*=\s*false/);
assert.match(arenaHeader, /bool\s+debug_direct_recycle_resumed\s*=\s*false/);
assert.match(arenaHeader, /bool\s+debug_wait_for_owner_release_publish_pause\s*\(\s*\)/);
assert.match(arenaHeader, /bool\s+debug_resume_owner_release_publish\s*\(\s*\)/);
assert.match(arenaHeader, /bool\s+debug_owner_release_publish_probe_succeeded\s*\(\s*\)/);

const ownerReleaseEnqueue = methodBody(
  arenaSource,
  "void GodotTSXNativeVariantArena::enqueue_claimed_owner_thread_release",
);
assert.ok(
  ownerReleaseEnqueue.indexOf("pending_gc_release_count.fetch_add") <
    ownerReleaseEnqueue.indexOf("debug_pause_owner_release_before_publish") &&
    ownerReleaseEnqueue.indexOf("debug_pause_owner_release_before_publish") <
      ownerReleaseEnqueue.indexOf("pending_gc_release_head.compare_exchange_weak") &&
    ownerReleaseEnqueue.indexOf("pending_gc_release_head.compare_exchange_weak") <
      ownerReleaseEnqueue.indexOf("outstanding_backing_store_count.fetch_sub"),
  "MPSC publication probe must pause after pending +1 and before head CAS while outstanding remains held",
);

const pauseBeforePublish = methodBody(
  arenaSource,
  "void GodotTSXNativeVariantArena::debug_pause_owner_release_before_publish",
);
assert.match(pauseBeforePublish, /debug_owner_release_publish_pause_reached\s*=\s*true/);
assert.match(pauseBeforePublish, /debug_probe_condition\.wait_for\s*\(/);
assert.match(pauseBeforePublish, /debug_owner_release_publish_probe_failed\s*=\s*true/);

const waitForClaim = methodBody(
  arenaSource,
  "bool GodotTSXNativeVariantArena::debug_wait_for_direct_recycle_claim",
);
assert.match(waitForClaim, /debug_direct_recycle_probe_failed\s*=\s*true/);

const resumeWhenTeardownWaits = methodBody(
  arenaSource,
  "bool GodotTSXNativeVariantArena::debug_resume_direct_recycle_when_teardown_waits",
);
assert.match(resumeWhenTeardownWaits, /debug_direct_recycle_probe_failed\s*=\s*true/);
assert.match(resumeWhenTeardownWaits, /debug_direct_recycle_resumed\s*=\s*true/);

const pauseAfterClaim = methodBody(
  arenaSource,
  "void GodotTSXNativeVariantArena::debug_pause_direct_recycle_after_claim",
);
assert.match(
  pauseAfterClaim,
  /const\s+bool\s+\w+\s*=\s*debug_probe_condition\.wait_for\s*\(/,
);
assert.match(pauseAfterClaim, /debug_direct_recycle_probe_failed\s*=\s*true/);

const probeSucceeded = methodBody(
  arenaSource,
  "bool GodotTSXNativeVariantArena::debug_direct_recycle_teardown_probe_succeeded",
);
assert.match(probeSucceeded, /debug_direct_recycle_claimed/);
assert.match(probeSucceeded, /debug_teardown_waiting/);
assert.match(probeSucceeded, /debug_direct_recycle_resumed/);
assert.match(probeSucceeded, /!debug_direct_recycle_probe_failed/);
const arenaSelfTest = methodBody(runtimeSource, "Dictionary GodotTSXRuntime::run_native_variant_arena_self_test");
assert.match(arenaSelfTest, /interleaving_record\s*!=\s*nullptr\s*&&[\s\S]*interleaving_release_id\s*!=\s*0/);
assert.match(
  arenaSelfTest,
  /interleaving_gc_thread\.join\s*\(\s*\)\s*;[\s\S]*debug_direct_recycle_teardown_probe_succeeded\s*\(\s*\)[\s\S]*start_session\s*\(\s*\)/,
);
assert.match(
  arenaSelfTest,
  /debug_wait_for_owner_release_publish_pause\s*\(\s*\)[\s\S]*drain_gc_queue_at_safepoint\s*\(\s*\)[\s\S]*publish_window_arena\.teardown\s*\(\s*\)[\s\S]*debug_resume_owner_release_publish\s*\(\s*\)[\s\S]*publish_window_gc_thread\.join\s*\(\s*\)/,
);
assert.match(
  arenaSelfTest,
  /blocked_teardown_error\s*==\s*JSB_NATIVE_VARIANT_BACKING_STORE_PENDING/,
);

console.log("V8 native Variant thread-safe recycle regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  return bodyAt(source, start);
}

function methodBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing method: ${signature}`);
  return bodyAt(source, start);
}

function bodyAt(source, start) {
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail("unclosed body");
}

function assertVariantReleaseOutsideLocks(body) {
  const releaseIndex = body.indexOf("released_value = Variant()");
  assert.notEqual(releaseIndex, -1);
  for (const scope of lockScopes(body)) {
    assert.ok(releaseIndex < scope.start || releaseIndex > scope.end, "Variant payload must be destroyed outside state_mutex");
  }
}

function lockScopes(body) {
  const scopes = [];
  const pattern = /std::lock_guard\s*<\s*std::mutex\s*>[^;]*state_mutex[^;]*;/g;
  for (const match of body.matchAll(pattern)) {
    const stack = [];
    for (let index = 0; index < match.index; index += 1) {
      if (body[index] === "{") stack.push(index);
      if (body[index] === "}") stack.pop();
    }
    const start = stack.at(-1);
    assert.notEqual(start, undefined);
    let depth = 0;
    for (let index = start; index < body.length; index += 1) {
      if (body[index] === "{") depth += 1;
      if (body[index] === "}") depth -= 1;
      if (depth === 0) {
        scopes.push({ start, end: index });
        break;
      }
    }
  }
  return scopes;
}
