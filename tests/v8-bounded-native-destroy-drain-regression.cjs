const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const arena = fs.readFileSync(
  path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp'),
  'utf8',
);
const arenaHeader = fs.readFileSync(
  path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h'),
  'utf8',
);
const bindings = fs.readFileSync(
  path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp'),
  'utf8',
);

assert.match(arenaHeader, /drain_native_destroy_queue_if_threshold_reached\(\)/u);
assert.match(arena, /pending_native_destroy_count\.load\(\s*std::memory_order_acquire\s*\)[\s\S]*?pending < kRecordsPerPage/u);
assert.match(arena, /native_destroy_deferred_drain_count\s*\+=\s*1/u);
assert.match(bindings, /drain_native_destroy_queue_if_threshold_reached\(\)/u);
assert.doesNotMatch(
  bindings,
  /dispose_validated_receiver\([\s\S]{0,1600}drain_native_destroy_queue_at_safepoint\(\)/u,
);

const nativeFree = arena.slice(
  arena.indexOf('void V8TypedObjectArena::accept_engine_object_host_native_free('),
  arena.indexOf('void V8TypedObjectArena::enqueue_native_destroy('),
);
assert.match(nativeFree, /native_destroyed\.compare_exchange_strong/u);
assert.match(nativeFree, /erase_engine_identity_record\(/u);
assert.match(nativeFree, /enqueue_native_destroy\(record\)/u);

console.log('V8 bounded native-destroy drain regression contract passed.');
