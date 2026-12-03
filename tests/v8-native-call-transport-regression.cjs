"use strict";
// 完整固定调用搬运层减法；不以旧oracle代替新生产源，不采集性能。
const assert=require("node:assert/strict"),s=require("./helpers/v8-native-call-transport-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(sources=s.load()){
 for(const row of s.baseline.rows){const raw=sources[row.name],text=raw.replace(/\r/g,"");assert.equal(s.sha(text),row.newNormalizedSha256,"完整生产源／未改安全正文："+row.name);assert.equal(s.sha(s.restore(raw,row.name,true)),row.oldFullSha256,"d4df精确逆向："+row.name);assert.equal(s.sha(profile(text,false).source),row.compactFullSha256,"compact整个投影："+row.name);}
 const n=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.replace(/\r/g,"")]));
 const fixed=s.take(n["v8_typed_bindings.cpp"],"void v8_signature_native_method_call_impl("),primitive=s.take(n["v8_typed_bindings.cpp"],"V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call(");
 for(const body of[fixed,primitive]){assert.doesNotMatch(body,/JsBradgeNativeValidatedCall|make_validated_v8_object\(receiver\)|validated\.receiver/);assert.match(body,/receiver\.engine_object_ptr/);assert.match(body,/jsbradge_invoke_prepared_native_method/);}
 const view=s.take(n["jsbradge_native_method_kernel.h"],"struct JsBradgeNativeArgumentObjects {");assert.doesNotMatch(view,/receiver|method_call_kind/);assert.match(view,/std::span<const JsBradgeValidatedObject> arguments/);
 const raw=s.take(n["jsbradge_native_method_kernel.cpp"],"bool jsbradge_invoke_prepared_native_method(");assert.doesNotMatch(raw,/jsbradge_validated_engine_object|validated/);assert.match(raw,/plan\.engine_method, engine_object,/);assert.match(raw,/registry->note_generated_method_dispatch\(\)/);assert.match(raw,/error = JsBradgeTypedError::JSB_TYPE_MISMATCH/);
 const codec=s.take(n["jsbradge_native_method_codec.h"],"void *jsbradge_prepare_native_argument(");assert.match(codec,/object\.resolved/);assert.match(codec,/is_typed_class_compatible\(object\.class_id, class_id\)/);assert.doesNotMatch(codec,/validated\.receiver|method_call_kind/);
 return true;
}
function negativeControls(){const initial=s.load(),cases=[
 ["jsbradge_native_method_kernel.h","struct JsBradgeNativeArgumentObjects {","struct JsBradgeNativeArgumentObjects { int receiver;"],
 ["jsbradge_native_method_kernel.h","std::span<const JsBradgeValidatedObject> arguments;","std::span<JsBradgeValidatedObject> arguments;"],
 ["jsbradge_native_method_kernel.cpp","plan.engine_method, engine_object,","plan.engine_method, nullptr,"],
 ["jsbradge_native_method_kernel.cpp","registry->note_generated_method_dispatch();",";"],
 ["jsbradge_native_method_kernel.cpp","registry->note_v8_native_host_ptrcall();",";"],
 ["jsbradge_native_method_kernel.cpp","plan, validated.registry, jsbradge_validated_engine_object(validated.receiver),","plan, validated.registry, nullptr,"],
 ["jsbradge_native_method_codec.h","!object.resolved","false"],
 ["jsbradge_native_method_codec.h","!validated.registry->is_typed_class_compatible(object.class_id, class_id)","false"],
 ["jsbradge_native_method_codec.h","size_t(argument_index) >= validated.arguments.size()","false"],
 ["v8_typed_bindings.cpp","JsBradgeNativeArgumentObjects validated;","JsBradgeNativeValidatedCall validated;"],
 ["v8_typed_bindings.cpp","receiver.engine_object_ptr, native_arguments.data(),","nullptr, native_arguments.data(),"],
 ["v8_typed_bindings.cpp","revalidated_plan.method != dispatch_snapshot.method","false"],
 ["v8_typed_bindings.cpp","revalidated_plan.class_id != dispatch_snapshot.class_id","false"],
 ];for(const[name,from,to]of cases){assert.ok(initial[name].includes(from),from);assert.throws(()=>verify({...initial,[name]:initial[name].replace(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();console.log(JSON.stringify({passed:true,sources:4,negativeControls:negativeControls(),compactUnchanged:true,formalBenchmark:false}));if(process.argv.includes("--compile"))require("./helpers/v8-native-call-transport-fixture.cjs")();}
