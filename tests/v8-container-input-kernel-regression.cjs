"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r\n/g,"\n");
const files={slot:read("native/godottsx_runtime/core/godottsx_native_input_slot.h"),cache:read("native/godottsx_runtime/core/godottsx_immutable_text_cache.h"),strings:read("native/godottsx_runtime/backends/v8/v8_string_conversion.cpp"),arena:read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),bindings:read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),containers:read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp")};
const body=(s,name)=>{const start=s.indexOf(name+"(");assert.ok(start>=0,name);const open=s.indexOf("{",start);let d=1,end=open+1;for(;d;end++){if(s[end]==="{")d++;if(s[end]==="}")d--;}return s.slice(open+1,end-1);};
function verify(f){
 assert.match(f.slot,/#if GODOTTSX_NATIVE_CALL_SPEED\s*std::optional<Value> storage;\s*#else\s*Value storage;/);
 assert.match(f.slot,/storage.emplace\(std::forward<Args>\(args\)\.\.\.\)/);assert.match(f.slot,/storage = Value\(std::forward<Args>\(args\)\.\.\.\)/);
 assert.doesNotMatch(f.slot,/reinterpret_cast|memset|thread_local|static Value|new \[/);
 assert.equal((f.slot.match(/assert\(storage.has_value\(\)\)/g)||[]).length,2);assert.match(f.slot,/if \(!storage.has_value\(\)\) storage.emplace\(\)/);
 assert.match(f.cache,/const Text text;/);assert.match(f.cache,/entries.size\(\) >= Capacity/);assert.match(f.cache,/oldest->key.Reset\(\)/);assert.match(f.cache,/for \(auto &entry : entries\) entry.key.Reset\(\)/);
 const primitive=body(f.strings,"String read_v8_primitive_string");
 assert.match(primitive,/const int length = value->Length\(\);/);assert.match(primitive,/length <= GODOTTSX_STRING_INPUT_CAPACITY/);assert.match(primitive,/arena->find_string_input\(value, hash\)/);
 assert.match(primitive,/NewFromTwoByte\(isolate, snapshot.data\(\)/);assert.match(primitive,/arena->store_string_input\(independent_key, hash, converted\)/);
 assert.ok(primitive.indexOf("read_short_v8_primitive_string(")<primitive.indexOf("arena->store_string_input("));
 assert.doesNotMatch(primitive,/store_string_input\(value|Reset\(isolate, value\)/);
 const find=body(f.arena,"V8TypedObjectArena::find_string_input");assert.match(find,/!is_owner_thread\(\) \|\| disposed/);assert.match(find,/cached->StrictEquals\(value\)/);
 const store=body(f.arena,"V8TypedObjectArena::store_string_input");assert.match(store,/!is_owner_thread\(\) \|\| disposed/);assert.match(store,/independent_key->Length\(\) > 256/);
 assert.match(body(f.arena,"V8TypedObjectArena::reset_runtime_caches"),/#if GODOTTSX_NATIVE_CALL_SPEED\s*string_input_cache.clear\(\)/);
 const scalar=body(f.bindings,"convert_v8_scalar_to_variant_sink");assert.match(scalar,/value->IsInt32\(\)/);assert.match(scalar,/value->IsUint32\(\)/);assert.match(scalar,/std::abs\(number\) > double\(GODOTTSX_MAX_SAFE_INTEGER\)/);assert.match(scalar,/v8_bigint_to_int64/);assert.match(scalar,/out_value.construct\(decoded\)/);
 assert.match(body(f.bindings,"bool v8_value_to_godot_variant_input"),/v8_value_to_variant_slow_path\([\s\S]*out_value.prepare_fallback\(\)/);
 assert.match(body(f.containers,"bool convert_variant_argument"),/v8_value_to_godot_variant_input\(/);
 for(const name of ["get_callback","set_callback","push_callback","has_callback","erase_callback","clear_callback"]){const b=body(f.containers,"void "+name);assert.match(b,/&admitted_type/);assert.match(b,/container_type_in_input_segment\(record, admitted_type\)/);assert.doesNotMatch(b,/record->value.get_type\(\)/);}
 const get=body(f.containers,"void get_callback");assert.match(get,/args.Length\(\) <= 1\) default_value.ensure_default\(\)/);assert.match(get,/dictionary->get\(key.value\(\), default_value.value\(\)\)/);
}
verify(files);
const mutations=[
 ["slot","std::optional<Value> storage;","Value storage;"],["slot","storage.emplace(std::forward<Args>(args)...)","storage.emplace(Value(std::forward<Args>(args)...))"],
 ["slot","assert(storage.has_value())","assert(true)"],["cache","const Text text;","Text text;"],["cache","entries.size() >= Capacity","false"],["cache","oldest->key.Reset()","/* no reset */"],
 ["strings","length <= GODOTTSX_STRING_INPUT_CAPACITY","true"],["strings","arena->store_string_input(independent_key, hash, converted)","arena->store_string_input(value, hash, converted)"],
 ["arena","cached->StrictEquals(value)","cached == value"],["arena","!is_owner_thread() || disposed || isolate == nullptr || value.IsEmpty()","value.IsEmpty()"],
 ["arena","string_input_cache.clear();","/* no cache teardown */"],["bindings","value->IsUint32()","false"],["bindings","std::abs(number) > double(GODOTTSX_MAX_SAFE_INTEGER)","false"],
 ["containers","default_value.ensure_default()","default_value.construct()"],
];
for(const [key,from,to]of mutations){const start=key==="bindings"?files[key].indexOf("V8ScalarConversionStatus convert_v8_scalar_to_variant_sink("):0;const changed=files[key].slice(0,start)+files[key].slice(start).replace(from,to);assert.notEqual(changed,files[key],from);assert.throws(()=>verify({...files,[key]:changed}),from);}
if(process.argv.includes("--compile"))require("./helpers/v8-container-input-kernel-fixture.cjs")();
console.log("Container shared input kernel source gate passed; 14 mutations rejected; non-timing.");
