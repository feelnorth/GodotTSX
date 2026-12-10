"use strict";
// 源码责任与破坏反例；--compile另运行真实生产函数的受控非计时差分。
const fs = require("node:fs"),path = require("node:path"),assert = require("node:assert/strict");
const { definition: take } = require("./helpers/current-cpp-definition.cjs");
const functions = [
  "bool prepare_v8_generated_fixed_vararg_string_name_method(",
  "void dispatch_v8_generated_fixed_vararg_string_name_void_method(",
  "void dispatch_v8_generated_fixed_vararg_string_name_int_method("
];
const borrowDefinition = "const StringName *V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy(";
function validateArena(arena, header) {
  assert.ok(header.includes("const StringName *borrow_cached_string_name_for_immediate_copy("));
  const borrow = take(arena, borrowDefinition);
  for (const part of ["!is_owner_thread() || disposed", "value->Length() > kStringNameCacheMaximumKeyLength",
    "cached->StrictEquals(value)", "return &entry->value;", "string_name_cache_borrow_hit_count += 1;",
    "string_name_cache_hash_collision_count += collisions;", "mru.key == value"]) assert.ok(borrow.includes(part), part);
  assert.doesNotMatch(borrow, /string_name_cache_miss_count|insert_or_assign|emplace/);
}
function validateBindings(bindings) {
  const prepare = take(bindings, functions[0]);
  for (const part of ["std::optional<StringName> &out_value,", "if (name == nullptr)", "StringName &owned = out_value.emplace();",
    "out_argument = name;", "!decode_v8_typed_object_receiver(receiver_token, out_receiver)"]) assert.ok(prepare.includes(part), part);
  for (const [i, marker] of functions.slice(1).entries()) {
    const entry = take(bindings, marker);
    assert.ok(entry.includes("!prepare_v8_generated_fixed_vararg_string_name_method("));
    assert.ok(entry.includes(i ? "!direct_thunk(validated, arguments, &result)" : "!direct_thunk(validated, arguments)"));
    assert.ok(entry.includes("v8_direct_typed_method_call(args);"));
  }
  assert.equal((bindings.match(/->borrow_cached_string_name_for_immediate_copy\(/g) || []).length, 2);
  assert.match(bindings, /property_fast\.arena->borrow_cached_string_name_for_immediate_copy\(v8_str\)\) \{\s*sn = \*borrowed;/);
}
function run() {
  const root = path.resolve(__dirname,".."), read = p => fs.readFileSync(path.join(root,p),"utf8");
  const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
  const header = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  validateBindings(bindings); validateArena(arena,header);
  const host = take(read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp"),"uint8_t call_fixed_vararg_string_name(");
  assert.ok(host.indexOf("const Variant value(") < host.indexOf("method->call("));
  assert.doesNotMatch(host.slice(host.indexOf("method->call(")),/static_cast<const StringName|\bargument\b/u,"Host重入后不读名称源");
  let negatives = 0;
  const borrow = take(arena,borrowDefinition);
  for (const [from,to] of [
    ["value->Length() > kStringNameCacheMaximumKeyLength","false"],
    ["!is_owner_thread() || disposed","false"],
    ["cached->StrictEquals(value)","true"],
    ["return &entry->value;","return nullptr;"],
    ["string_name_cache_borrow_hit_count += 1;",""],
    ["string_name_cache_hash_collision_count += collisions;",""],
    ["  return nullptr;\n}","  string_name_cache_miss_count += 1; return nullptr;\n}"],
  ]) {
    const needle = borrow.includes(from) ? from : from.replace(/\n/g,"\r\n");
    assert.ok(borrow.includes(needle),from);
    const replacement = needle === from ? to : to.replace(/\n/g,"\r\n");
    assert.throws(()=>validateArena(arena.replace(borrow,borrow.replace(needle,replacement)),header)); ++negatives;
  }
  for (const [from,to] of [
    ["std::optional<StringName> &out_value,","StringName &out_value,"],
    ["if (name == nullptr)","if (false)"],
    ["StringName &owned = out_value.emplace();","StringName owned;"],
    ["out_argument = name;","out_argument = nullptr;"],
    ["!decode_v8_typed_object_receiver(receiver_token, out_receiver)","false"],
    ["!direct_thunk(validated, arguments, &result)","false"],
    ["v8_direct_typed_method_call(args);","return;"],
  ]) {
    const body = functions.map(name=>take(bindings,name)).find(body=>body.includes(from));
    assert.ok(body,from); assert.throws(()=>validateBindings(bindings.replace(body,body.replace(from,to)))); ++negatives;
  }
  console.log(`名称缓存的两个同步消费者、Host 最后读取与 ${negatives} 个反例通过。`);
}
module.exports = {run};
if (require.main === module) { run(); if (process.argv.includes("--compile")) require("./helpers/v8-name-immediate-copy-fixture.cjs")(); }
