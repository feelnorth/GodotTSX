"use strict";
// 源码责任与破坏反例；--compile另运行真实生产函数的受控非计时差分。
const fs = require("node:fs"),path = require("node:path"),assert = require("node:assert/strict");
const source = require("./helpers/v8-name-immediate-copy-source.cjs");
function run() {
  const root = path.resolve(__dirname,".."), read = p => fs.readFileSync(path.join(root,p),"utf8");
  const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
  const arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
  const header = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
  source.validateBindings(bindings); source.validateArena(arena,header);
  assert.equal((bindings.match(/->borrow_cached_string_name_for_immediate_copy\(/gu)||[]).length,1,"只允许已审计的固定前缀prepare消费者");
  const host = source.take(read("native/jsbradge_engine_typed_host/engine_typed_host.cpp"),"call_fixed_vararg_string_name");
  assert.ok(host.indexOf("const Variant value(") < host.indexOf("method->call("));
  assert.doesNotMatch(host.slice(host.indexOf("method->call(")),/static_cast<const StringName|\bargument\b/u,"Host重入后不读名称源");
  let negatives = 0;
  const borrow = source.take(arena,"V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy");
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
    assert.throws(()=>source.validateArena(arena.replace(borrow,borrow.replace(needle,replacement)),header)); ++negatives;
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
    const body = Object.keys(source.functions).map(name=>source.take(bindings,name)).find(body=>body.includes(from));
    assert.ok(body,from); assert.throws(()=>source.validateBindings(bindings.replace(body,body.replace(from,to)))); ++negatives;
  }
  console.log(`固定名称同步消耗：原三文件字节／三函数compact投影、限定消费者／Host最后读取及${negatives}项破坏反例通过；非计时。`);
}
module.exports = {run};
if (require.main === module) { run(); if (process.argv.includes("--compile")) require("./helpers/v8-name-immediate-copy-fixture.cjs")(); }
