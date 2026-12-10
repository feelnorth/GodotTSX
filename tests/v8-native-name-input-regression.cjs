"use strict";
const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const { definition: take } = require("./helpers/current-cpp-definition.cjs");
const nameBranch=` else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME) {
    if (value->IsString()) {
      // Own the immutable name before any later getter can evict the LRU.
      // Non-primitive envelopes retain the original compatibility path.
      StringName name;
      if (!v8_value_to_string_name(isolate, value, name)) return false;
      storage.emplace(std::move(name));
      argument.direct = true;
    }
  }`;
function validateSnapshot(source) {
  const snapshot = take(source, "bool snapshot_v8_signature_argument(");
  assert.ok(snapshot.includes(nameBranch));
}
function validateCache(arena,header) {
  const body = take(arena, "bool V8TypedObjectArena::string_name_from_v8_with_identity_hash(");
  ordered(profile(body, true).source, ["!is_owner_thread()", "value->Length() <= kStringNameCacheMaximumKeyLength;", "cached->StrictEquals(value)", "if (!cacheable_length)", "v8::String::NewFromTwoByte(isolate, snapshot.data(),", "kStringNameCacheCapacity", "inserted->key.Reset(isolate, cache_key);"]);
  ordered(profile(body, false).source, ["!is_owner_thread()", "cached == value", "string_name_cache_lru.splice(", "kStringNameCacheCapacity", "inserted->key.Reset(isolate, value);"]);
  assert.match(header,/static constexpr int kStringNameCacheMaximumKeyLength = 256;/u);
  assert.match(header,/static constexpr size_t kStringNameCacheCapacity = 512;/u);
}
function run() {
 const bindings=read("v8_typed_bindings.cpp"),arena=read("v8_typed_object_arena.cpp"),header=read("v8_typed_object_arena.h");
 validateSnapshot(bindings); validateCache(arena, header); let mutations=0;
 for(const [before,after]of [[nameBranch,nameBranch.replace("value->IsString()","value->IsObject()")],[nameBranch,nameBranch.replace("argument.direct = true;","argument.direct = false;")],[nameBranch,nameBranch.replace("if (!v8_value_to_string_name(isolate, value, name)) return false;","v8_value_to_string_name(isolate, value, name);")],[nameBranch,nameBranch.replace("storage.emplace(std::move(name));","storage.emplace(name);")]]){assert.throws(()=>validateSnapshot(bindings.replace(before,after)));mutations++;}
 for(const [before,after]of [["cached->StrictEquals(value)","true"],["if (!cacheable_length)","if (false)"],["kStringNameCacheMaximumKeyLength;","65536;"],["inserted->key.Reset(isolate, cache_key);","inserted->key.Reset(isolate, value);"],["v8::String::NewFromTwoByte(isolate, snapshot.data(),","v8::String::NewFromTwoByte(isolate, nullptr,"]]){assert.throws(()=>validateCache(arena.replaceAll(before,after),header));mutations++;}
 assert.throws(()=>validateCache(arena,header.replace("kStringNameCacheMaximumKeyLength = 256","kStringNameCacheMaximumKeyLength = 65536")));mutations++;
 console.log(`StringName共享快照／既有LRU根政策差分通过；当前 compact 与 speed 的持有和缓存准入，${mutations}项破坏变异拒绝；非计时。`);
}
module.exports={take,validateSnapshot,validateCache,run};
if(require.main===module)run();
