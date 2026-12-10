"use strict";
// 完整固定调用搬运层减法；不以旧oracle代替新生产源，不采集性能。
const assert=require("node:assert/strict"),{load}=require("./helpers/current-v8-files.cjs"),{definition:take}=require("./helpers/current-cpp-definition.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(sources=load("v8_typed_bindings.cpp","godottsx_native_method_kernel.h","godottsx_native_method_kernel.cpp","godottsx_native_method_codec.h")){
 const n=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.replace(/\r/g,"")]));
 const fixed=take(n["v8_typed_bindings.cpp"],"void v8_signature_native_method_call_impl("),primitive=take(n["v8_typed_bindings.cpp"],"V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call(");
 for(const body of[fixed,primitive]){assert.doesNotMatch(body,/GodotTSXNativeValidatedCall|make_validated_v8_object\(receiver\)|validated\.receiver/);assert.match(body,/receiver\.engine_object_ptr/);assert.match(body,/godottsx_invoke_prepared_native_method/);}
 const view=take(n["godottsx_native_method_kernel.h"],"struct GodotTSXNativeArgumentObjects {");assert.doesNotMatch(view,/receiver|method_call_kind/);assert.match(view,/std::span<const GodotTSXValidatedObject> arguments/);
 const raw=take(n["godottsx_native_method_kernel.cpp"],"bool godottsx_invoke_prepared_native_method(");assert.doesNotMatch(raw,/godottsx_validated_engine_object|validated/);assert.match(raw,/plan\.engine_method, engine_object,/);assert.match(raw,/registry->note_generated_method_dispatch\(\)/);assert.match(raw,/error = GodotTSXTypedError::JSB_TYPE_MISMATCH/);
 const codec=take(n["godottsx_native_method_codec.h"],"void *godottsx_prepare_native_argument(");assert.match(codec,/object\.resolved/);assert.match(codec,/is_typed_class_compatible\(object\.class_id, class_id\)/);assert.doesNotMatch(codec,/validated\.receiver|method_call_kind/);
 assert.ok(raw.includes("registry->note_v8_native_host_ptrcall();"));
 assert.ok(n["godottsx_native_method_kernel.cpp"].includes("plan, validated.registry, godottsx_validated_engine_object(validated.receiver),"));
 for(const term of ["!object.resolved", "!validated.registry->is_typed_class_compatible(object.class_id, class_id)", "size_t(argument_index) >= validated.arguments.size()"]) assert.ok(codec.includes(term),term);
 for(const term of ["GodotTSXNativeArgumentObjects validated;", "receiver.engine_object_ptr, native_arguments.data(),", "revalidated_entry.dispatch.method != dispatch_snapshot.method", "revalidated_entry.dispatch.class_id != dispatch_snapshot.class_id"]) assert.ok(fixed.includes(term),term);
 return true;
}
function negativeControls(){const initial=load("v8_typed_bindings.cpp","godottsx_native_method_kernel.h","godottsx_native_method_kernel.cpp","godottsx_native_method_codec.h"),cases=[
 ["godottsx_native_method_kernel.h","struct GodotTSXNativeArgumentObjects {","struct GodotTSXNativeArgumentObjects { int receiver;"],
 ["godottsx_native_method_kernel.h","std::span<const GodotTSXValidatedObject> arguments;","std::span<GodotTSXValidatedObject> arguments;"],
 ["godottsx_native_method_kernel.cpp","plan.engine_method, engine_object,","plan.engine_method, nullptr,"],
 ["godottsx_native_method_kernel.cpp","registry->note_generated_method_dispatch();",";"],
 ["godottsx_native_method_kernel.cpp","registry->note_v8_native_host_ptrcall();",";"],
 ["godottsx_native_method_kernel.cpp","plan, validated.registry, godottsx_validated_engine_object(validated.receiver),","plan, validated.registry, nullptr,"],
 ["godottsx_native_method_codec.h","!object.resolved","false"],
 ["godottsx_native_method_codec.h","!validated.registry->is_typed_class_compatible(object.class_id, class_id)","false"],
 ["godottsx_native_method_codec.h","size_t(argument_index) >= validated.arguments.size()","false"],
 ["v8_typed_bindings.cpp","GodotTSXNativeArgumentObjects validated;","GodotTSXNativeValidatedCall validated;"],
 ["v8_typed_bindings.cpp","receiver.engine_object_ptr, native_arguments.data(),","nullptr, native_arguments.data(),"],
 ["v8_typed_bindings.cpp","revalidated_entry.dispatch.method != dispatch_snapshot.method","false"],
 ["v8_typed_bindings.cpp","revalidated_entry.dispatch.class_id != dispatch_snapshot.class_id","false"],
 ];for(const[name,from,to]of cases){assert.ok(initial[name].includes(from),from);assert.throws(()=>verify({...initial,[name]:initial[name].replaceAll(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();console.log(JSON.stringify({passed:true,sources:4,negativeControls:negativeControls(),formalBenchmark:false}));}
