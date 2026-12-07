"use strict";
// 冷准入与热动态校验的接线合同。源码变异不是运行时／并发证明。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>require("./helpers/v8-native-call-transport-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p));
function body(source,mark){const start=source.indexOf(mark);assert.ok(start>=0,mark);const open=source.indexOf("{",start);let depth=0,quote="",comment="";
 for(let i=open;i<source.length;++i){const c=source[i],n=source[i+1];if(comment==="line"){if(c==="\n")comment="";continue;}if(comment==="block"){if(c==="*"&&n==="/"){comment="";++i;}continue;}if(quote){if(c==="\\")++i;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){comment="line";++i;continue;}if(c==="/"&&n==="*"){comment="block";++i;continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==="{")++depth;else if(c==="}"&&--depth===0)return source.slice(open,i+1);}assert.fail(mark+" body");}
function order(s,parts){let at=-1;for(const part of parts){at=s.indexOf(part,at+1);assert.ok(at>=0,part);}}
function verify(b,a,k,r){
 const cold=body(a,"bool v8_native_method_metadata_matches(");
 for(const guard of ["declaring_class_id == 0","method_id == 0","spec.declaring_class_id != declaring_class_id","spec.method_id != method_id",
  "spec.signature == nullptr","spec.engine_descriptor == nullptr","required_argument_count < 0","argument_count < 0",
  "is_vararg","disposal_mode != GodotTSXTypedDisposalMode::NONE","container_transaction",
  "signature.argument_count > GODOTTSX_TYPED_MAX_ARGS","spec.required_argument_count > signature.argument_count",
  "uint32_t(required_argument_count) != spec.required_argument_count","uint32_t(argument_count) != signature.argument_count",
  "spec.default_count != signature.argument_count - spec.required_argument_count","signature.arguments == nullptr",
  "descriptor.struct_size < sizeof(GodotTSXEngineTypedMethodDescriptorV1)","descriptor.is_static != 0",
  "descriptor.argument_count != signature.argument_count","descriptor.return_kind != signature.return_type.kind","descriptor.argument_kinds == nullptr",
  "signature.arguments[index].kind != descriptor.argument_kinds[index]","spec.defaults == nullptr",
  "value.argument_index != spec.required_argument_count + index","value.initialize == nullptr","value.initialize_storage == nullptr"])
   assert.ok(cold.includes(guard),"missing cold guard: "+guard);
 assert.doesNotMatch(cold,/\.initialize\(|\.initialize_storage\(|\bnew\b|godottsx_resolve_/);
 const get=body(a,"V8DirectTypedMethodData *V8TypedObjectArena::get_direct_method_data(");
 order(get,["#if GODOTTSX_NATIVE_CALL_SPEED","!v8_native_method_metadata_matches(","#endif","for (const std::unique_ptr<V8DirectTypedMethodData>","resolve_native_method_plan(","data->native_plan->spec != native_spec","direct_method_data.push_back"]);
 const publish=body(a,"bool V8TypedObjectArena::add_direct_method_candidate(");
 order(publish,["#if GODOTTSX_NATIVE_CALL_SPEED","method->native_plan != nullptr","generated_godot_typed_class_compatibility(","!= 1","#endif","dispatch->method = method"]);
 const full=body(b,"void v8_signature_native_method_call_impl(");
 order(full,["snapshot_v8_signature_arguments", "frame->reentered", "snapshot_v8_native_method_entry(args, revalidated_entry)",
  "resolve_record_pointer_after_callback_validation(","V8TypedResolveRole::OBJECT_ARGUMENT","dispatch_snapshot.class_id != receiver.class_id",
  "!v8_direct_method_accepts_argument_count","if ((flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 ||","(native_variant && !callable_slot)","prepare_v8_signature_arguments",
  "godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true>("]);
 assert.doesNotMatch(full,/godottsx_validate_native_method_call\(|is_typed_class_compatible\(/);
 const defaults=body(b,"bool prepare_v8_signature_argument(");
 order(defaults,["Index >= size_t(supplied_count)","Index - spec.required_argument_count","storage.initialize_default(spec.defaults[default_index].initialize_storage)","!frame->arguments[Index].direct","godottsx_prepare_native_argument<Kind>"]);
 assert.doesNotMatch(defaults,/spec\.defaults == nullptr|default_index >= spec\.default_count|argument_index != Index|initialize_storage == nullptr/);
 order(body(k,"bool godottsx_invoke_native_method_plan("),["godottsx_validate_native_method_call(","godottsx_invoke_prepared_native_method("]);
 const generic=body(k,"bool godottsx_validate_native_method_call(");
 for(const guard of ["plan.engine_method == nullptr","validated.registry == nullptr","!validated.receiver.resolved","GodotTSXTypedMethodCallKind::INSTANCE",
  "is_typed_class_compatible","argument_capacity < signature.argument_count","!has_argument_storage"])assert.ok(generic.includes(guard),guard);
 order(body(r,"const GodotTSXBoundNativeMethodPlan *GodotTSXTypedBindingRegistry::resolve_native_method_plan("),["executor->matches(*spec.signature)","godottsx_resolve_engine_typed_method_descriptor(","plan->engine_method == nullptr ? nullptr : plan"]);
}
function run(){
 const b=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),a=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),k=read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp"),r=read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
 verify(b,a,k,r);
 const cases=[
  ["a","bool v8_native_method_metadata_matches(","uint32_t(argument_count) != signature.argument_count","false"],
  ["a","bool v8_native_method_metadata_matches(","spec.default_count != signature.argument_count - spec.required_argument_count","false"],
  ["a","bool v8_native_method_metadata_matches(","value.argument_index != spec.required_argument_count + index","false"],
  ["a","bool v8_native_method_metadata_matches(","value.initialize_storage == nullptr","false"],
  ["a","bool v8_native_method_metadata_matches(","signature.arguments[index].kind != descriptor.argument_kinds[index]","false"],
  ["a","bool v8_native_method_metadata_matches(","descriptor.is_static != 0","false"],
  ["a","V8DirectTypedMethodData *V8TypedObjectArena::get_direct_method_data(","!v8_native_method_metadata_matches(","v8_native_method_metadata_matches("],
  ["a","bool V8TypedObjectArena::add_direct_method_candidate(","!= 1","== 0"],
  ["b","void v8_signature_native_method_call_impl(","dispatch_snapshot.class_id != receiver.class_id","false"],
  ["b","void v8_signature_native_method_call_impl(","!v8_direct_method_accepts_argument_count","!disabled_argument_count"],
  ["b","void v8_signature_native_method_call_impl(","frame->reentered","false"],
  ["k","bool godottsx_invoke_native_method_plan(","godottsx_validate_native_method_call(","disabled_validate("],
  ["r","const GodotTSXBoundNativeMethodPlan *GodotTSXTypedBindingRegistry::resolve_native_method_plan(","executor->matches(*spec.signature)","executor->matches({})"],
 ];
 const sources={b,a,k,r};
 for(const [file,mark,from,to]of cases){const old=body(sources[file],mark),next=old.replace(from,to);assert.notEqual(old,next);const changed={...sources,[file]:sources[file].replace(old,next)};assert.throws(()=>verify(changed.b,changed.a,changed.k,changed.r));}
 console.log(`V8 固定 native 计划准入接线通过，${cases.length}/${cases.length} 源码破坏变异拒绝（非计时）。`);
}
module.exports={body,verify,run};
if(require.main===module)run();
