#!/usr/bin/env node
"use strict";
// 静态接线与破坏变异；动态字符串内容/类型/路径由原生与 JS 差分执行。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8").replace(/\r\n/g,"\n");
const files={strings:read("native/godottsx_runtime/backends/v8/v8_string_conversion.cpp"),bindings:read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),containers:read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp"),registry:read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h")};
function validate(s){
 assert.match(s.strings,/String read_v8_primitive_string\(/);
 const start=s.strings.indexOf("#if GODOTTSX_NATIVE_CALL_SPEED");
 const fnStart=s.strings.indexOf("bool read_short_v8_primitive_string(",start);
 assert.ok(start>=0&&fnStart>start);
 const end=s.strings.indexOf("\n}\n",fnStart)+3;
 const fast=s.strings.slice(start,end);
 assert.match(fast,/length > GODOTTSX_STRING_INPUT_CAPACITY/);
 assert.match(fast,/length == 0/);
 assert.match(fast,/WriteV2\(/);
 assert.match(fast,/std::array<uint16_t, GODOTTSX_STRING_INPUT_CAPACITY \+ 1> units;/);
 assert.doesNotMatch(fast,/std::array<char16_t/);
 assert.match(fast,/units\[0\] == 0xFEFFU \|\| units\[0\] == 0xFFFEU/);
 assert.match(fast,/code == 0/);
 assert.match(fast,/index \+ 1 >= length/);
 assert.match(fast,/trail < 0xDC00U \|\| trail > 0xDFFFU/);
 assert.match(fast,/code >= 0xDC00U && code <= 0xDFFFU/);
 assert.doesNotMatch(fast,/reinterpret_cast|thread_local|malloc|std::vector|Utf8Value|\.fill\(/);
 assert.match(fast,/int scalar_count = 0;/);
 assert.match(fast,/\+\+scalar_count;/);
 assert.match(fast,/converted\.resize\(int64_t\(scalar_count\) \+ 1\) != OK/);
 assert.match(fast,/char32_t \*destination = converted\.ptrw\(\);/);
 assert.match(fast,/destination == nullptr/);
 assert.match(fast,/0x10000U \+ \(\(code - 0xD800U\) << 10U\) \+ \(trail - 0xDC00U\)/);
 assert.match(fast,/destination\[written\] = U'\\0';/);
 assert.match(fast,/out = converted;/);
 assert.ok(fast.indexOf("destination[written] =") < fast.indexOf("out = converted;"));
 assert.doesNotMatch(fast,/String::utf16|String::utf32/);
 assert.match(s.strings,/String read_v8_primitive_string\([\s\S]*?#if GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?#endif[\s\S]*?v8::String::Utf8Value text\(isolate, value\)/);
 assert.match(s.bindings,/String v8_value_to_godot\([^]*?if \(value->IsString\(\)\) return read_v8_primitive_string\(isolate, value.As<v8::String>\(\)\);\s*v8::String::Utf8Value text\(isolate, value\)/);
 assert.equal((s.containers.match(/out_value.string = read_v8_primitive_string\(isolate, value.As<v8::String>\(\)\);/g)||[]).length,2);
 assert.match(s.registry,/#if GODOTTSX_ENABLE_TEST_PROBES\s*void note_v8_string_input/);
 assert.match(s.bindings,/report\["stringInputSelfTest"\] = string_input_self_test/);
}
validate(files);
const changes=[
 ["strings","length > GODOTTSX_STRING_INPUT_CAPACITY","false"],
 ["strings","units[0] == 0xFEFFU || units[0] == 0xFFFEU","false"],
 ["strings","code == 0","false"],
 ["strings","index + 1 >= length","false"],
 ["strings","trail < 0xDC00U || trail > 0xDFFFU","false"],
 ["strings","code >= 0xDC00U && code <= 0xDFFFU","false"],
 ["containers","out_value.string = read_v8_primitive_string(isolate, value.As<v8::String>());","out_value.string = String();"],
 ["strings","int64_t(scalar_count) + 1","int64_t(scalar_count)"],
 ["strings","destination[written] = U'\\0';","/* missing terminator */"],
 ["strings","(code - 0xD800U) << 10U","(code - 0xD800U) << 9U"],
];
for(const [field,from,to]of changes){const changed=files[field].replace(from,to);assert.notEqual(changed,files[field]);assert.throws(()=>validate({...files,[field]:changed}));}
console.log("V8 String 输入可选路径静态回归通过；10/10 源码破坏变异拒绝，不计时、不代替实际内存/Unicode差分。");
