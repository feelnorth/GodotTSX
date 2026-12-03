#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wrapperPath = path.join(
  root,
  "native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp",
);
const arenaHeaderPath = path.join(
  root,
  "native/jsbradge_runtime/core/jsbradge_native_variant_arena.h",
);
const arenaSourcePath = path.join(
  root,
  "native/jsbradge_runtime/core/jsbradge_native_variant_arena.cpp",
);
const wrapper = fs.readFileSync(wrapperPath, "utf8");
const arenaHeader = fs.readFileSync(arenaHeaderPath, "utf8");
const arenaSource = fs.readFileSync(arenaSourcePath, "utf8");

assert.match(wrapper, /struct\s+V8NativeVariantLifetimeToken/);
assert.match(wrapper, /v8::Global\s*<\s*v8::Object\s*>\s+wrapper/);
assert.match(wrapper, /\.SetWeak\s*\([^;]*v8_native_variant_weak_callback[^;]*v8::WeakCallbackType::kParameter/s);
assert.match(wrapper, /void\s+v8_native_variant_weak_callback\s*\(/);
assert.match(wrapper, /#if\s+JSBRADGE_NATIVE_VARIANT_VALUE_FAST/);
assert.match(wrapper, /#else[\s\S]*watch_v8_native_variant_wrapper\s*\(/);

const initialize = lastFunctionBody(wrapper, "bool initialize_v8_native_variant_wrapper");
assert.match(initialize, /watch_v8_native_variant_wrapper\s*\(/);
assert.match(initialize, /SetInternalField\s*\(\s*1\s*,\s*state->active_lifetime_marker\.Get/);

const disposeCallback = functionBody(wrapper, "void v8_native_variant_dispose_callback");
assert.match(disposeCallback, /dispose_v8_native_variant_wrapper\s*\(/);
const disposeHelper = functionBody(wrapper, "bool dispose_v8_native_variant_wrapper");
assert.match(disposeHelper, /dispose_and_recycle\s*\(/);
assert.match(disposeHelper, /token->release_id/);
assert.match(disposeHelper, /unwatch_v8_native_variant_wrapper\s*\(/);
assert.match(disposeHelper, /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*nullptr\s*\)/);
assert.match(disposeHelper, /SetInternalField\s*\(\s*1\s*,\s*state->disposed_lifetime_marker\.Get/);
// Check the two compile-time paths independently, rather than comparing a
// compatibility-path recycle with the optional path's earlier tombstone.
const compatibilityDispose = disposeHelper.slice(disposeHelper.lastIndexOf("#endif"));
const recycleIndex = compatibilityDispose.indexOf("dispose_and_recycle");
assert.ok(
  recycleIndex !== -1 &&
    recycleIndex < compatibilityDispose.indexOf("SetAlignedPointerInInternalField"),
  "the active record must be released before the wrapper tombstone writes",
);
const fastDispose = disposeHelper.slice(
  disposeHelper.indexOf("#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST"),
  disposeHelper.lastIndexOf("#endif"),
);
assert.ok(fastDispose.indexOf("native_variants().dispose(record)") <
  fastDispose.indexOf("SetAlignedPointerInInternalField"));
assert.ok(fastDispose.indexOf("SetAlignedPointerInInternalField") <
  fastDispose.indexOf("backing->Detach("),
  "the optional wrapper must be tombstoned before its BackingStore can recycle a record");
assert.match(fastDispose, /Detach\(v8::Local<v8::Value>\(\)\)\.FromMaybe\(false\)/);

assert.match(arenaHeader, /JsBradgeNativeVariantError\s+dispose_and_recycle\s*\(/);
const immediateDispose = functionBody(
  arenaSource,
  "JsBradgeNativeVariantArena::dispose_and_recycle",
);
assert.match(immediateDispose, /captured_release_id\s*!=\s*record->release_id/);
assert.match(immediateDispose, /release_callback_pending\.compare_exchange_strong/);
assert.match(immediateDispose, /outstanding_backing_store_count\.fetch_sub/);
assert.match(immediateDispose, /record->generation\s*=\s*advance_generation/);
assert.match(immediateDispose, /free_list\.push_back/);
assert.match(immediateDispose, /explicit_recycled_record_count\s*\+=\s*1/);
assert.doesNotMatch(immediateDispose, /pending_gc_release_head|enqueue_claimed_owner_thread_release/);

const stateDispose = functionBody(wrapper, "void dispose_v8_native_variant_wrapper_state");
assert.match(stateDispose, /release_all_v8_native_variant_watchers\s*\(/);
const releaseAll = functionBody(wrapper, "void release_all_v8_native_variant_watchers");
assert.match(releaseAll, /drain_gc_queue_at_safepoint\s*\(/);

console.log("V8 native Variant weak lifetime regression passed.");

function functionBody(source, signature) {
  return functionBodyAt(source, signature, source.indexOf(signature));
}

function lastFunctionBody(source, signature) {
  return functionBodyAt(source, signature, source.lastIndexOf(signature));
}

function functionBodyAt(source, signature, start) {
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const brace = source.indexOf("{", start);
  assert.notEqual(brace, -1, `missing body: ${signature}`);
  let depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(brace, index + 1);
    }
  }
  throw new Error(`unterminated function: ${signature}`);
}
