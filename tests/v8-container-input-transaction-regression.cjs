"use strict";
// 转换后重新核对原 receiver；只锁接线与破坏变异，不代替实际 DLL 用例。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),source=fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp"),"utf8").replace(/\r\n/g,"\n");
function body(s,name){const match=new RegExp("\\b(?:bool|void) "+name+"\\(").exec(s);assert.ok(match,name);const open=s.indexOf("{",match.index);let d=1,end=open+1;for(;d&&end<s.length;end++){if(s[end]==="{")d++;else if(s[end]==="}")d--;}assert.equal(d,0);return s.slice(open+1,end-1);}
function verify(s){
 const guard=body(s,"validate_container_receiver_after_input");
 assert.match(guard,/if \(!input->IsObject\(\)\) return true;/);
 assert.match(guard,/argument_offset == 0\s*\? args.This\(\) : args\[0\]\.As<v8::Object>\(\)/);
 assert.match(guard,/current = require_v8_native_variant_callback\([\s\S]*registry, receiver, V8_NATIVE_VARIANT_ANY_TYPE\)/);
 assert.match(guard,/if \(current == nullptr\) return false;/);assert.match(guard,/if \(current != record\)/);assert.match(guard,/JSB_OBJECT_DISPOSED/);
 assert.doesNotMatch(guard,/owns_record|state_mutex|SetInternalField|generation|release_id|new |->value/);
 for(const [name,raw]of [["convert_variant_argument_for_receiver","convert_variant_argument"],["convert_packed_input_for_receiver","convert_packed_input"],["convert_packed_input_typed_for_receiver","convert_packed_input_typed<ExpectedType>"]]){const b=body(s,name);assert.ok(b.indexOf("return "+raw+"(")>=0);assert.match(b,/&&\s*validate_container_receiver_after_input\(/);assert.match(b,/args, registry, record, argument_offset, value\)/);}
 const counts={array_set_callback:1,array_push_callback:2,array_erase_callback:1,packed_set_callback:1,packed_push_callback:2,get_callback:2,set_callback:4,push_callback:4,has_callback:1,erase_callback:1};let calls=0;
 for(const [name,count]of Object.entries(counts)){const b=body(s,name),matches=[...b.matchAll(/convert_(?:variant_argument|packed_input(?:_typed)?)_for_receiver(?:<ExpectedType>)?\(/g)];assert.equal(matches.length,count,name);calls+=matches.length;assert.doesNotMatch(b,/\bconvert_(?:variant_argument|packed_input(?:_typed)?)(?:<ExpectedType>)?\(/,name+" bypasses transaction");const offset=["get_callback","push_callback","has_callback"].includes(name)?"0":"argument_offset";for(const m of matches){const rest=b.slice(m.index);assert.match(rest,new RegExp("args,\\s*record,\\s*"+offset+"\\)"),name+" selects wrong receiver");}}
 assert.equal(calls,19);
 for(const name of ["array_set_callback","packed_set_callback","set_callback"]){const b=body(s,name);assert.ok(b.indexOf("!read_index(")<b.indexOf("_for_receiver"),name+" changed pre-index error order");assert.match(b,/args\[argument_offset \+ 1\]->IsObject\(\) &&\s*!read_index\(/);}
 const get=body(s,"get_callback");assert.ok(get.indexOf("V8NativeVariantInput default_value;")<get.indexOf("const Dictionary *dictionary ="));assert.ok(get.indexOf("default_value,")<get.indexOf("const Dictionary *dictionary ="));
 const push=body(s,"array_push_callback");assert.ok(push.indexOf("_for_receiver")<push.indexOf("Array *array ="));
}
verify(source);
const mutations=[
 ["if (!input->IsObject()) return true;","return true;"],
 ["? args.This() : args[0].As<v8::Object>()","? args.This() : args.This()"],
 ["current = require_v8_native_variant_callback(","current = record; /* require_v8_native_variant_callback( */ ("],
 ["if (current == nullptr) return false;","if (current == nullptr) {}"],
 ["if (current != record)","if (false)"],
 ["&&\n      validate_container_receiver_after_input(","||\n      validate_container_receiver_after_input("],
 ["args, registry, record, argument_offset, value)","args, registry, record, 0, value)"],
 ["!convert_variant_argument_for_receiver(\n          isolate,","!convert_variant_argument(\n          isolate,"],
 ["args[argument_offset + 1]->IsObject() &&\n      !read_index(","false &&\n      !read_index("],
 ["    V8NativeVariantInput default_value;","    const Dictionary *dictionary = nullptr;\n    V8NativeVariantInput default_value;"],
];
for(const [from,to]of mutations){const changed=source.replace(from,to);assert.notEqual(changed,source,from);assert.throws(()=>verify(changed));}
console.log("Container input transaction source gate passed; 19 conversions; "+mutations.length+" mutations rejected; no runtime/timing.");
