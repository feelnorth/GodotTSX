#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const arenaHeader = read("native/godottsx_runtime/core/godottsx_native_variant_arena.h");
const arenaSource = read("native/godottsx_runtime/core/godottsx_native_variant_arena.cpp");
const wrapperHeader = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.h");
const wrapperSource = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const productionSources = `${arenaHeader}\n${arenaSource}\n${wrapperHeader}\n${wrapperSource}`;

assert.doesNotMatch(
  productionSources,
  /GodotTSXNativeVariantLease|allocate_lease|lease_free_list|lease_pages|GodotTSXNativeVariantGcRelease|GcReleaseToken|acquire_gc_release/,
  "V8 Variant wrapper must not allocate a second native lease or GC token beside its record.",
);
assert.doesNotMatch(
  productionSources,
  /V8OwnedVariantCell|VariantCellHandle|variant_cells\s*\(|release_queue/,
  "Direct records must not fall back to VariantCell lifetime storage.",
);

const initializer = functionBody(wrapperSource, "initialize_v8_native_variant_wrapper");
assert.match(
  initializer,
  /watch_v8_native_variant_wrapper\s*\(/,
  "A weak V8 watcher must own wrapper lifetime independently of record storage.",
);
assert.match(
  initializer,
  /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*record\s*\)/,
  "Internal field 0 must directly hold the native record.",
);

const callbackUnwrap = [
  functionBody(wrapperSource, "require_v8_native_variant_callback"),
  functionBody(wrapperSource, "require_trusted_v8_native_variant_callback"),
].join("\n");
for (const guard of [
  /InternalFieldCount\s*\(\s*\)\s*!=\s*2/,
  /record\s*==\s*nullptr/,
  /record->registry\s*!=\s*registry/,
  /record->runtime_id\s*!=/,
  /!record->active/,
  /record->value\.get_type\s*\(\s*\)\s*!=\s*expected_type/,
]) {
  assert.match(callbackUnwrap, guard);
}
assert.doesNotMatch(wrapperSource, /v8_native_variant_backend_type_tag/);
assert.match(
  functionBody(wrapperSource, "require_v8_native_variant"),
  /native_variants\s*\(\s*\)\.owns_record\s*\(\s*record\s*\)/,
);
assert.doesNotMatch(
  callbackUnwrap,
  /atomic|memory_order|lease|generation|owns_record|state_mutex/,
  "Trusted template callbacks must not pay lifetime synchronization costs per API call.",
);

const dispose = functionBody(arenaSource, "GodotTSXNativeVariantArena::dispose");
assert.match(dispose, /std::swap\s*\(\s*record->value\s*,\s*released_value\s*\)/);
assert.match(dispose, /released_value\s*=\s*Variant\s*\(\s*\)/);
assert.doesNotMatch(dispose, /record->value\s*=\s*Variant\s*\(\s*\)/);
assert.match(dispose, /record->awaiting_gc_release\.store\s*\(\s*true/);
assert.doesNotMatch(
  dispose,
  /recycle_record_on_owner_thread|free_list\.push_back/,
  "Explicit dispose must not recycle a record while its JS wrapper is still alive.",
);
const immediateDispose = functionBody(
  arenaSource,
  "GodotTSXNativeVariantArena::dispose_and_recycle",
);
assert.match(immediateDispose, /captured_release_id\s*!=\s*record->release_id/);
assert.match(immediateDispose, /release_callback_pending\.compare_exchange_strong/);
assert.match(immediateDispose, /record->generation\s*=\s*advance_generation/);
assert.match(immediateDispose, /free_list\.push_back/);

const guardedRelease = functionBody(
  arenaSource,
  "GodotTSXNativeVariantArena::release_from_gc_thread",
);
assert.match(
  arenaHeader,
  /void\s+release_from_gc_thread\s*\(\s*GodotTSXNativeVariantRecord\s*\*record\s*,\s*uint64_t\s+captured_release_id\s*\)\s*noexcept/,
);
assert.match(arenaHeader, /std::atomic\s*<\s*GodotTSXNativeVariantRecord\s*\*>\s+next_pending_gc_release/);
assert.match(arenaHeader, /std::atomic\s*<\s*GodotTSXNativeVariantRecord\s*\*>\s+pending_gc_release_head/);
assert.doesNotMatch(arenaHeader, /pending_gc_release_tail/);
assert.match(arenaHeader, /std::atomic\s*<\s*uint64_t\s*>\s+pending_gc_release_count/);
assert.doesNotMatch(
  `${arenaHeader}\n${arenaSource}`,
  /pending_gc_releases|std::vector\s*<\s*GodotTSXNativeVariantRecord\s*\s*\*>/,
  "Owner-thread releases must use the record-intrusive MPSC queue.",
);
assert.match(guardedRelease, /owns_record_locked\s*\(\s*record\s*\)/);
assert.match(guardedRelease, /release_from_v8_backing_store\s*\(\s*record\s*,\s*captured_release_id\s*\)/);

const claim = functionBody(arenaSource, "GodotTSXNativeVariantArena::claim_backing_store_release");
assert.match(claim, /captured_release_id\s*!=\s*record->release_id/);
assert.match(claim, /release_callback_pending\.compare_exchange_strong/);

const enqueue = functionBody(
  arenaSource,
  "GodotTSXNativeVariantArena::enqueue_claimed_owner_thread_release",
);
assert.match(enqueue, /record->queued_for_owner_thread_release\.store\s*\(\s*true/);
assert.match(enqueue, /record->next_pending_gc_release\.store\s*\(\s*head/);
assert.match(enqueue, /pending_gc_release_head\.compare_exchange_weak/);
assert.match(enqueue, /pending_gc_release_count\.fetch_add/);
assert.match(enqueue, /outstanding_backing_store_count\.fetch_sub/);
assert.doesNotMatch(
  enqueue,
  /push_back|reserve|resize|new\b|allocate\s*\(/,
  "GC owner-thread enqueue must not allocate.",
);

const drain = functionBody(
  arenaSource,
  "GodotTSXNativeVariantArena::drain_gc_queue_at_safepoint",
);
assert.match(drain, /pending_gc_release_head\.exchange\s*\(\s*nullptr/);
assert.match(drain, /record->next_pending_gc_release\.exchange\s*\(/);
assert.match(drain, /pending_gc_release_count\.fetch_sub\s*\(/);
assert.match(drain, /std::swap\s*\(\s*record->value\s*,\s*released_values\s*\[/);
assert.match(drain, /released_values\s*\[\s*index\s*\]\s*=\s*Variant\s*\(\s*\)/);
assert.match(drain, /free_list\.push_back\s*\(\s*\{\s*record\s*,\s*true\s*\}\s*\)/);
assert.doesNotMatch(drain, /std::vector|reserve|resize|new\b|allocate\s*\(/);

console.log("V8 native Variant direct-record architecture regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const match of source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"))) {
    const argumentsOpen = source.indexOf("(", match.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] || "")) next += 1;
    if (source.startsWith("noexcept", next)) {
      next += "noexcept".length;
      while (/\s/.test(source[next] || "")) next += 1;
    }
    if (source[next] !== "{") continue;
    const close = matchingDelimiter(source, next, "{", "}");
    assert.notEqual(close, -1, `unclosed function: ${signature}`);
    return source.slice(next, close + 1);
  }
  assert.fail(`missing function body: ${signature}`);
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
