#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const header = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const generated = read("native/jsbradge_runtime/generated/godot_v8_fast_bindings.cpp");
const runner = read("tests/run-v8-fast-api-dispatch-diagnostic.cjs");

assert.match(header, /static constexpr size_t kStringNameCacheCapacity = 512;/u);
assert.match(header, /v8::Global<v8::String> key;/u);
assert.match(
  header,
  /std::unordered_multimap<int, StringNameCacheIterator> string_name_cache_index;/u,
);

const lookup = functionBody(
  arena,
  "bool V8TypedObjectArena::string_name_from_v8_with_identity_hash(",
);
const equalRange = lookup.indexOf("string_name_cache_index.equal_range(identity_hash)");
const handleEquality = lookup.indexOf("cached == value");
const hitReturn = lookup.indexOf("return true;", handleEquality);
const utf8Conversion = lookup.indexOf("v8::String::Utf8Value utf8");
assert.ok(equalRange >= 0 && handleEquality > equalRange && hitReturn > handleEquality);
assert.ok(
  utf8Conversion > hitReturn,
  "命中必须在 UTF-8/StringName 转换前返回。",
);
assert.match(lookup, /string_name_cache_lru\.splice/u);
assert.match(lookup, /string_name_cache_lru\.size\(\) >= kStringNameCacheCapacity/u);
assert.match(lookup, /oldest->key\.Reset\(\)/u);
assert.match(lookup, /string_name_cache_eviction_count \+= 1/u);

const publicLookup = functionBody(
  arena,
  "bool V8TypedObjectArena::string_name_from_v8(",
);
assert.match(publicLookup, /value->GetIdentityHash\(\)/u);
assert.match(publicLookup, /string_name_from_v8_with_identity_hash/u);

const clear = functionBody(arena, "void V8TypedObjectArena::clear_string_name_cache(");
assert.match(clear, /entry\.key\.Reset\(\)/u);
assert.match(clear, /string_name_cache_index\.clear\(\)/u);
assert.match(clear, /string_name_cache_lru\.clear\(\)/u);
const reset = functionBody(arena, "void V8TypedObjectArena::reset_runtime_caches(");
assert.match(reset, /clear_string_name_cache\(\)/u);

const prepare = functionBody(
  bindings,
  "bool prepare_v8_generated_fixed_vararg_string_name_method(",
);
assert.match(prepare, /receiver_token\.arena->string_name_from_v8/u);
assert.doesNotMatch(prepare, /Utf8Value|String::utf8/u);
assert.match(bindings, /v8_value_to_string_name\(isolate, method_value, method_name\)/u);
assert.match(bindings, /v8_value_to_string_name\(isolate, signal_name_value, signal_name\)/u);
assert.doesNotMatch(
  bindings,
  /KnownGeneratedSignalId|cached_signal_name_|class_has_known_generated_signal|cached_v8_signal_/u,
  "不得恢复信号名或 benchmark 名字白名单。",
);

for (const member of [
  "Object_emit_signal",
  "Node_rpc",
  "TreeItem_call_recursive",
]) {
  assert.match(
    generated,
    new RegExp(`jsb_v8_specialized_fixed_vararg_string_name_(?:int|void)_${member}`, "u"),
  );
}

const probe = functionBody(bindings, "Dictionary run_v8_typed_object_arena_probe(");
for (const evidence of [
  "stringNameCacheSameHandleHit",
  "stringNameCacheHashCollisionSafe",
  "stringNameCacheLruBounded",
  "stringNameCacheClearZeroResidual",
]) {
  assert.match(probe, new RegExp(evidence, "u"));
}
assert.match(probe, /string_name_from_v8_for_test\([\s\S]*?73/u);
assert.match(probe, /for \(int index = 0; index < 512; index \+= 1\)/u);
assert.match(probe, /stringNameCacheLiveGlobalCount[\s\S]*?== 512/u);

for (const counter of [
  "string_name_cache_hit_count",
  "string_name_cache_miss_count",
  "string_name_cache_eviction_count",
  "string_name_cache_hash_collision_count",
]) {
  assert.match(header, new RegExp(counter, "u"));
  assert.match(arena, new RegExp(counter, "u"));
}
assert.match(header, /#if JSBRADGE_ENABLE_TEST_PROBES[\s\S]*?string_name_cache_hit_count/u);
assert.match(runner, /string-name/u);
assert.match(runner, /stringNameCacheHitCount/u);
assert.match(runner, /stringNameCacheEntryCount/u);

console.log("V8 per-arena StringName bounded-cache regression passed.");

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
  assert.fail(`函数未闭合：${signature}`);
}
