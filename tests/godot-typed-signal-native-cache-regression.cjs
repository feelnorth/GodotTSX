#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const runtime = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const header = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");

const cacheKey = functionBody(runtime, "String typed_signal_callable_cache_key");
assert.doesNotMatch(cacheKey, /target->get_instance_id\s*\(\s*\)/u);
assert.match(bindings, /generated_godot_typed_signal_callback_identity\(signal_id\)/u);

const cacheEntry = header.match(
  /struct V8DirectSignalConnectionCacheEntry\s*\{[\s\S]*?\n\};/u,
);
assert.ok(cacheEntry, "V8DirectSignalConnectionCacheEntry missing");
for (const field of [
  /V8DirectSignalConnectionLookupKey\s+lookup_key/u,
  /V8TypedObjectRecord\s*\*\s*record/u,
  /uint64_t\s+identity_token/u,
  /v8::Global<v8::Function>\s+callback_function/u,
  /std::shared_ptr<V8DirectSignalCallableOwner>\s+callable_owner/u,
]) {
  assert.match(cacheEntry[0], field);
}
assert.doesNotMatch(cacheEntry[0], /Callable\s+native_callable|V8TypedObjectArena\s*\*\s*arena/u);

assert.match(
  header,
  /std::unordered_map<\s*V8DirectSignalConnectionLookupKey,[\s\S]*signal_connection_cache/u,
);
assert.match(
  header,
  /std::unordered_map<\s*V8TypedObjectRecord\s*\*,[\s\S]*signal_connection_cache_by_record/u,
);
assert.match(
  header,
  /std::unordered_map<\s*V8DirectSignalCallableOwner\s*\*,[\s\S]*signal_connection_cache_by_owner/u,
);

const remember = functionBody(arena, "V8TypedObjectArena::remember_signal_connection(");
assert.match(remember, /callback_function\.Reset\(isolate,\s*callback_value\.As<v8::Function>\(\)\)/u);
assert.doesNotMatch(remember, /callback_function\.SetWeak\s*\(/u);
assert.match(remember, /signal_connection_cache\.emplace/u);
assert.match(remember, /signal_connection_cache_by_record\[record\]\.insert/u);
assert.match(remember, /signal_connection_cache_by_owner\[callable_owner\.get\(\)\]/u);

const releaseQueue = functionBody(arena, "V8DirectSignalReleaseQueue::enqueue(");
assert.match(releaseQueue, /std::lock_guard<std::mutex>/u);
assert.match(releaseQueue, /pending\.push_back/u);
const drainReleases = functionBody(
  arena,
  "V8TypedObjectArena::drain_signal_release_queue_at_safepoint(",
);
assert.match(drainReleases, /is_owner_thread\s*\(\s*\)/u);
assert.match(drainReleases, /signal_connection_cache_by_owner\.find/u);
assert.match(drainReleases, /matches_released_generation/u);
assert.match(drainReleases, /erase_signal_connection_entry/u);

const queryNative = functionBody(arena, "V8TypedObjectArena::call_signal_lifecycle_operation(");
assert.match(queryNative, /V8DirectSignalLifecycleOperation::QUERY_CONNECTED/u);
const disconnectRecord = functionBody(
  arena,
  "V8TypedObjectArena::disconnect_signal_connections_for_record(",
);
assert.match(disconnectRecord, /begin_signal_disconnect_transaction_for_record/u);
const transaction = functionBody(
  arena,
  "V8TypedObjectArena::begin_signal_disconnect_transaction_for_record(",
);
assert.match(transaction, /signal_connection_cache_by_record\.find/u);
assert.match(transaction, /is_terminal_signal_connection_entry/u);
assert.match(transaction, /begin_signal_disconnect_transaction/u);

const terminal = functionBody(
  arena,
  "V8TypedObjectArena::is_terminal_signal_connection_entry(",
);
assert.match(terminal, /native_destroyed\.load\s*\(/u);
assert.match(terminal, /opaque\.native_ptr\s*==\s*nullptr/u);
assert.doesNotMatch(terminal, /!record->active/u);

const disconnectAll = functionBody(arena, "V8TypedObjectArena::disconnect_all_signal_connections(");
assert.match(disconnectAll, /is_terminal_signal_connection_entry/u);
assert.match(disconnectAll, /erase_signal_connection_entry/u);
assert.match(disconnectAll, /begin_signal_disconnect_transaction/u);

const teardown = functionBody(bindings, "bool dispose_v8_typed_godot_bindings(");
const disconnectNative = teardown.indexOf("disconnect_v8_direct_signal_connections");
const disposeCallables = teardown.indexOf("dispose_v8_function_callables");
const teardownArena = teardown.indexOf("teardown_v8_typed_object_arena");
assert.ok(
  disconnectNative >= 0 && disposeCallables > disconnectNative && teardownArena > disposeCallables,
  "signal disconnect must precede callable disposal and arena teardown",
);

console.log("Godot typed signal native cache formal regression passed.");

function functionBody(source, signature) {
  let start = source.indexOf(signature);
  while (start !== -1) {
    const open = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    if (open !== -1 && (semicolon === -1 || open < semicolon)) {
      let depth = 0;
      for (let index = open; index < source.length; index += 1) {
        if (source[index] === "{") depth += 1;
        if (source[index] === "}") depth -= 1;
        if (depth === 0) return source.slice(start, index + 1);
      }
      assert.fail(`unterminated function ${signature}`);
    }
    start = source.indexOf(signature, start + signature.length);
  }
  assert.fail(`missing function ${signature}`);
}
