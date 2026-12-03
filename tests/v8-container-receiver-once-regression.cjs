"use strict";
require("./v8-container-input-transaction-regression.cjs");
require("./v8-container-input-kernel-regression.cjs");
require("./v8-native-callback-data-regression.cjs");
const fs=require("node:fs"),assert=require("node:assert/strict"),path=require("node:path");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const rawSource=read("native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.cpp").replace(/\r\n/g,"\n");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
const speedProfile=profile(rawSource,true),compactProfile=profile(rawSource,false);
assert.equal(speedProfile.speedElseRegions,16); // 原11处加五个只读callback初始化分路。
assert.equal(speedProfile.speedRegions,22); // 另六处仅speed的可选out-state接线。
const source=speedProfile.source;
const compact=compactProfile.source;
assert.doesNotMatch(compact,/require_mutating_receiver/);
const selection=source.slice(source.indexOf("v8::Local<v8::Object> resolve_explicit_native_receiver("),source.indexOf("bool read_index("));
function verify(s){assert.match(s,/shape_validated = is_v8_native_variant_wrapper\(args.This\(\)\)/);assert.match(s,/if \(shape_validated\) return args.This\(\)/);assert.match(s,/argument_offset = 1;\s*shape_validated = true;/);assert.match(s,/record = shape_validated\s*\? require_trusted_v8_native_variant_callback/);assert.match(s,/: require_v8_native_variant_callback/);assert.match(s,/if \(registry == nullptr\) return nullptr/);assert.ok(s.indexOf("if (registry == nullptr) return nullptr")<s.indexOf("record = shape_validated"));assert.match(s,/expected_type == V8_NATIVE_VARIANT_ANY_TYPE/);assert.match(s,/const Variant::Type type = record->value.get_type\(\);\s*if \(!is_container_type\(type\)\)/);assert.doesNotMatch(s,/convert_variant|->Call\(|->Get\(/);}
verify(selection);
for(const name of ["array_set_callback","array_push_callback","packed_set_callback","packed_push_callback","set_callback"]){const start=source.indexOf("void "+name+"("),end=source.indexOf("if (record == nullptr) return;",start);assert.ok(start>=0&&end>start);const entry=source.slice(start,end);assert.match(entry,/require_mutating_receiver\(/);assert.doesNotMatch(entry,/resolve_explicit_native_receiver\(/);}
const wrapper=read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp"),trusted=wrapper.slice(wrapper.indexOf("JsBradgeNativeVariantRecord *require_trusted_v8_native_variant_callback("),wrapper.indexOf("#ifdef DEBUG_ENABLED",wrapper.indexOf("JsBradgeNativeVariantRecord *require_trusted_v8_native_variant_callback(")));
for(const p of [/record == nullptr/,/record->registry != registry/,/record->runtime_id !=/,/!record->active/,/record->value.get_type\(\) != expected_type/])assert.match(trusted,p);
let mutations=0;for(const [a,b]of [["shape_validated = is_v8_native_variant_wrapper(args.This())","shape_validated = true"],["if (shape_validated) return args.This()","if (false) return args.This()"],["argument_offset = 1;","argument_offset = 0;"],["record = shape_validated","record = true"],[": require_v8_native_variant_callback",": require_trusted_v8_native_variant_callback"],["if (registry == nullptr) return nullptr","if (registry == nullptr) {}"],["!is_container_type(type)","false"]]){const changed=selection.replace(a,b);assert.notEqual(changed,selection);assert.throws(()=>verify(changed));mutations++;}
assert.match(source,/report\["ok"\] = mutator_registry_checks &&/);
console.log("Container receiver one-shape contract passed; "+mutations+" mutations rejected; no runtime/timing.");
