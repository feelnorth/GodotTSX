"use strict";
// 独立读取实际新源；旧scope门的还原视图不能替代这里的新增证明。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{load,root}=require("./helpers/current-v8-files.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs"),{take}=require("./helpers/v8-indexed-callback-source.cjs");
function findNativeWordMatches(identifiers){const pattern=new RegExp("\\b(?:"+identifiers.map(item=>item.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&")).join("|")+")\\b","u"),matched=[];function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory())walk(full);else if(entry.isFile()&&/\.(?:cpp|h|inc)$/u.test(entry.name)&&pattern.test(fs.readFileSync(full,"utf8")))matched.push(path.relative(root,full).replaceAll("\\","/"));}}walk(path.join(root,"native"));return matched.sort();}
const names=["bool","int","float"],binding="v8_typed_bindings.cpp",arena="v8_typed_object_arena.cpp",header="v8_typed_object_arena.h";
function verify(files=load(binding,arena,header)){
 const b=profile(files[binding],true).source,a=profile(files[arena],true).source,h=files[header].replace(/\r/g,"");
 for(const n of names){const f=take(b,"void dispatch_v8_generated_zero_arg_"+n+"_callback_impl(");assert.match(f,/V8FunctionCallbackHandleScope handle_scope\(args\);/);assert.doesNotMatch(f,/v8::HandleScope/);const forward=take(b,"void dispatch_v8_generated_zero_arg_"+n+"_callback(");assert.match(forward,new RegExp("dispatch_v8_generated_zero_arg_"+n+"_callback_impl\\(\\s*args, declaring_class_id, method_id, direct_thunk\\)"));}
 const chain=[
  [b,"void v8_free_direct_typed_godot_object(","receiver_token.generation, &address_proof, &args)"],
  [a,"V8ImmediateDisposalResult V8TypedObjectArena::dispose_validated_receiver(","true, callback_scope)"],
  [a,"bool V8TypedObjectArena::explicitly_destroy_validated_raw_engine_record_on_owner_thread(","RawDestroyAdmission::EXPLICIT_RECEIVER, callback_scope"],
  [a,"bool V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread(","tombstone_host_binding_before_release(\n      record,\n      callback_scope,"],
  [a,"void V8TypedObjectArena::tombstone_host_binding_before_release(","record, callback_scope, false, callback_receiver_admitted)"],
 ];for(const[text,name,edge]of chain)assert.ok(take(text,name).includes(edge),name+"同一调用局部证明贯穿");
 const destroy=take(a,chain[3][1]);assert.ok(destroy.indexOf("tombstone_host_binding_before_release(\n      record,\n      callback_scope,")<destroy.indexOf("engine_object_host->destroy("));assert.equal(destroy.slice(destroy.indexOf("engine_object_host->destroy(")).includes("callback_scope"),false,"Host后不消费作用域参数");
 const clear=take(a,"void V8TypedObjectArena::clear_published_receiver_token(");assert.match(clear,/callback_scope == nullptr \|\| callback_scope->GetIsolate\(\) != isolate/);assert.match(clear,/handle_scope.emplace\(isolate\)/);assert.match(clear,/record->js_object.Get\(isolate\)/);assert.match(clear,/wrapper->SetAlignedPointerInInternalField\(0, nullptr\)/);assert.match(clear,/if \(callback_receiver_admitted && callback_scope != nullptr\) \{\s*callback_scope->This\(\)->SetAlignedPointerInInternalField\(0, nullptr\)/);
 assert.match(clear,/record->js_object == callback_receiver/);
 const {ordered}=require("./helpers/current-v8-files.cjs");
 ordered(destroy, ["RawDestroyAdmission::EXPLICIT_RECEIVER && callback_scope != nullptr", "active_direct_native_release = &direct_context;", "engine_object_host->destroy(", "active_direct_native_release = direct_context.previous;"]);assert.equal((h.match(/\*callback_scope = nullptr/gu)||[]).length,5,"不存入record或arena状态");
 const nativeNames=names.map(n=>"dispatch_v8_generated_zero_arg_"+n+"_callback"),paths=findNativeWordMatches(nativeNames);
 assert.deepEqual(paths,["native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp","native/godottsx_runtime/backends/v8/v8_typed_bindings.h","native/godottsx_runtime/generated/godot_v8_fast_bindings.cpp"]);
 const generated=fs.readFileSync(path.join(root,paths[2]),"utf8").replace(/\r/g,""),callbacks=[...generated.matchAll(/^void (jsb_v8_callback_zero_arg_(bool|int|float)_\w+)\(const v8::FunctionCallbackInfo<v8::Value> &args\) \{\n([\s\S]*?)^\}/gmu)];assert.equal(callbacks.length,3244);
 const references=new Map();for(const m of generated.matchAll(/\bjsb_v8_callback_zero_arg_(?:bool|int|float)_\w+\b/gu))references.set(m[0],(references.get(m[0])||0)+1);
 for(const m of callbacks){assert.match(m[3],new RegExp("^  dispatch_v8_generated_zero_arg_"+m[2]+"_callback\\(\\n      args,\\n      JSB_CLASS_[A-Z0-9_]+,\\n      [0-9]+u,\\n      jsb_typed_direct_zero_arg_"+m[2]+"_call_\\w+\\);\\n$","u"));assert.equal(references.get(m[1]),2,"一个定义及一个生成选择器引用");}
 return{callbacks:callbacks.length,chainEdges:chain.length,sourceFiles:3};
}
function negativeControls(){const f=Object.fromEntries(Object.entries(load(binding,arena,header)).map(([n,t])=>[n,t.replace(/\r/g,"")])),rows=[
 [binding,"receiver_token.generation, &address_proof, &args)","receiver_token.generation, &address_proof, nullptr)"],
 [binding,"V8FunctionCallbackHandleScope handle_scope(args);\n  if (args.Length() > 0)","v8::HandleScope handle_scope(args.GetIsolate());\n  if (args.Length() > 0)"],
 [arena,"callback_scope == nullptr || callback_scope->GetIsolate() != isolate","false"],
 [arena,"callback_scope == nullptr || callback_scope->GetIsolate() != isolate","callback_scope == nullptr"],
 [arena,"true, callback_scope);","true, nullptr);"],
 [arena,"RawDestroyAdmission::EXPLICIT_RECEIVER, callback_scope","RawDestroyAdmission::FULL, callback_scope"],
 [arena,"tombstone_host_binding_before_release(\n      record,\n      callback_scope,","tombstone_host_binding_before_release(record, nullptr)"],
 [arena,"record, callback_scope, false, callback_receiver_admitted)","clear_published_receiver_token(record, nullptr)"],
 [arena,"wrapper->SetAlignedPointerInInternalField(0, nullptr)","wrapper->SetAlignedPointerInInternalField(0, record)"],
 [header,"*callback_scope = nullptr","*callback_scope"],
 ];for(const[n,from,to]of rows){assert.ok(f[n].includes(from),from);assert.throws(()=>verify({...f,[n]:f[n].replaceAll(from,to)}),{name:"AssertionError"});}return rows.length;}
module.exports={verify,negativeControls,take};
if(require.main===module){console.log(JSON.stringify({passed:true,...verify(),negativeControls:negativeControls(),newFormalRuns:0,newCaptures:0}));if(process.argv.includes("--compile"))require("./helpers/v8-callback-scope-completion-fixture.cjs")();}
