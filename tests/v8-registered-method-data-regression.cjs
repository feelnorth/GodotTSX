"use strict";
// 注册method私有Data来源及格式冷准入复用；不把源码门当作真实V8/GC。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {profile,take}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");
const source=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const oracle=read("tests/fixtures/v8-registered-method-data-baseline.cpp");
const name="snapshot_v8_direct_method_dispatch_impl",normalize=s=>s.replace(/\/\/[^\n]*/g,"").replace(/\s+/g,"");
function body(s,mark){
 let start=-1,begin;
 do {start=s.indexOf(mark,start+1);assert.ok(start>=0,mark);begin=s.indexOf("{",start);}
 while(s.indexOf(";",start)>=0&&s.indexOf(";",start)<begin);
 let depth=0,quote="",comment="";
 for(let i=begin;i<s.length;i++){
  const c=s[i],n=s[i+1];
  if(comment==="line"){if(c==="\n")comment="";continue;}
  if(comment==="block"){if(c==="*"&&n==="/"){comment="";i++;}continue;}
  if(quote){if(c==="\\")i++;else if(c===quote)quote="";continue;}
  if(c==="/"&&n==="/"){comment="line";i++;continue;}if(c==="/"&&n==="*"){comment="block";i++;continue;}
  if(c==='"'||c==="'"){quote=c;continue;}
  if(c==="{")depth++;else if(c==="}"&&--depth===0)return s.slice(begin,i+1);
 }assert.fail(mark+" body");
}
function ordered(s,parts){let at=-1;for(const part of parts){at=s.indexOf(part,at+1);assert.ok(at>=0,part);}}
function verify(s){
 const speedSource=profile(s,true).source,compactSource=profile(s,false).source;
 const speed=take(speedSource,name),compact=take(compactSource,name),old=take(oracle,name);
 assert.equal(normalize(compact),normalize(old),"compact preserves original helper");
 assert.match(speed,/trusted_data\s*\?\s*decode_v8_registered_direct_method_data\(/u);
 assert.match(speed,/: decode_v8_indexed_callback_data\(/u);
 assert.match(speed,/isolate == nullptr \|\| data.IsEmpty\(\) \|\| \(!trusted_data && !data->IsObject\(\)\)/u);
 assert.match(speed,/if \(!trusted_data && callback_data->InternalFieldCount\(\) < GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT\) return false;/u);
 const tail="  auto *slot =";
 assert.equal(speed.slice(speed.indexOf(tail)),old.slice(old.indexOf(tail)),"all dynamic slot/epoch/role/payload/method checks unchanged");
 const registeredDirect=body(speedSource,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(");
 assert.match(registeredDirect,/decode_v8_typed_receiver_uint32\(\s*callback_data->GetAlignedPointerFromInternalField\(1\), captured_epoch\)/u);
 const trustedOverload=body(s,"bool snapshot_v8_trusted_direct_method_dispatch(\n    v8::Isolate *isolate,");
 assert.match(trustedOverload,/return snapshot_v8_direct_method_dispatch_impl\(isolate, data, out, true\);/u);
 const trustedArena=body(s,"bool snapshot_v8_trusted_direct_method_dispatch(\n    V8TypedObjectArena *arena,");
 assert.match(trustedArena,/decode_v8_registered_direct_method_data\(arena, data\)/u);
 assert.match(body(s,"bool snapshot_v8_direct_method_dispatch("),/return snapshot_v8_direct_method_dispatch_impl\(isolate, data, out, false\);/u);
 const callers=["bool snapshot_v8_registered_direct_method_dispatch(","inline bool snapshot_v8_direct_scalar_call_admission(","void v8_direct_typed_zero_arg_borrowed_object_method_call(","void v8_direct_typed_single_scalar_arg_void_method_call(","void v8_required_object_native_method_call("];
 assert.equal((s.match(/\bsnapshot_v8_trusted_direct_method_dispatch\b/gu)||[]).length,8,"two definitions and all six private callers, no alias");
 for(const marker of callers)assert.match(body(speedSource,marker),/snapshot_v8_trusted_direct_method_dispatch\(\s*(?:arena|isolate|args.GetIsolate\(\)),\s*args.Data\(\),/u,marker);
 const make=body(s,"v8::MaybeLocal<v8::Value> make_v8_callback_data(");
 ordered(make,["NewInstance(context)","InternalFieldCount() < GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT","SetAlignedPointerInInternalField(0, slot)","SetAlignedPointerInInternalField(1, encoded_epoch)","return data;"]);
 assert.match(make,/if \(!data_template->NewInstance\(context\).ToLocal\(&data\) \|\|[^]*?InternalFieldCount\(\)[^]*?return fail\("data_object"\);/u);
 for(const [implementation,factory] of [[compactSource,"make_v8_callback_data("],[speedSource,"make_v8_registered_binding_callback_data("]]){
  const live=body(implementation,"void install_callback_method(");
  ordered(live,[factory,".ToLocal(&data)","ok = false;","return;","configure_v8_scalar_query(isolate, data,", "if (ok) install_method(name, callback, data)"]);
  const publish=body(implementation,"void install_method(");
  ordered(publish,["Function::New(context, callback, data).ToLocal(&function)","prototype->Set("]);
  const templated=body(implementation,"void install_callback(");
  ordered(templated,[factory,".ToLocal(&callback_data)","ok = false;","return;","configure_v8_scalar_query(isolate, callback_data,"]);
  assert.match(templated,/FunctionTemplate::New\(\s*isolate,\s*callback,\s*callback_data,/u);
 }
 ordered(body(s,"void *decode_v8_callback_data("),["!value->IsObject()","InternalFieldCount()","resolve_callback_slot("]);
}
verify(source);
const changes=[
 ["if (ok) install_method(name, callback, data)", "if (ok) install_method(name, callback)"],
 ["(!trusted_data && !data->IsObject())","!data->IsObject()"],
 ["(!trusted_data && !data->IsObject())","false"],
 ["if (!trusted_data && callback_data->InternalFieldCount()","if (callback_data->InternalFieldCount()"],
 ["if (!trusted_data && callback_data->InternalFieldCount() < GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT) return false;",""],
 ["return snapshot_v8_direct_method_dispatch_impl(isolate, data, out, false);","return snapshot_v8_direct_method_dispatch_impl(isolate, data, out, true);"],
 ["decode_v8_typed_receiver_uint32(\n          callback_data->GetAlignedPointerFromInternalField(1), captured_epoch)","disabled_epoch(callback_data->GetAlignedPointerFromInternalField(1), captured_epoch)"],
 ["args.GetIsolate(), args.Data(), out","args.GetIsolate(), args.This(), out"],
 ["data->InternalFieldCount() < GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT","false"],
 ["void *decode_v8_callback_data(","void *disabled_public_decoder("]
];
for(const [from,to]of changes){const mutated=source.replace(from,to);assert.notEqual(mutated,source,from);assert.throws(()=>verify(mutated),{code:"ERR_ASSERTION"},from);}
console.log("注册method Data格式冷准入源码门通过，"+changes.length+"项破坏变异拒绝；compact/公开解码保留（非计时）。");
