"use strict";
// 18.42只改传输层：全部生成映射、私有来源、失败/计数顺序及旧完成合同。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,".."),read=p=>{const s=fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");return p.endsWith("v8_typed_bindings.cpp")?require("./helpers/v8-required-object-projection-source.cjs").restoreBindings(s):s;};
const fixtureBytes=fs.readFileSync(path.join(root,"tests/fixtures/v8-required-object-native-transport-baseline.json"));
assert.equal(crypto.createHash("sha256").update(fixtureBytes).digest("hex"),"25c60172ee469b810ef65c1eab60f3f7e6092a0d76d84c624a879ab793e6fe14");
const baseline=JSON.parse(fixtureBytes),expectedRaw=new Set(baseline.methods.map(m=>m.classId+":"+m.methodId));
const paths={b:"native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",g:"tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",e:"native/jsbradge_runtime/generated/godot_v8_native_method_entries.inc"};
function body(s,name){
 const re=new RegExp("^(?:_NO_INLINE_ )?(?:void|bool|v8::FunctionCallback|V8DirectRequiredObjectDispatchResult) "+name+"\\(","gm");
 for(const match of s.matchAll(re)){const start=match.index,open=s.indexOf("{",start),semi=s.indexOf(";",start);if(open<0||(semi>=0&&semi<open))continue;let depth=0;for(let i=open;i<s.length;i++){if(s[i]==="{")depth++;else if(s[i]==="}"&&--depth===0)return s.slice(start,i+1);}}
 assert.fail("找不到实际定义："+name);
}
function verify({b,g,e}){
 b=require("./helpers/v8-journal-strategy-source.cjs").restore(b);
 const required=body(b,"try_v8_direct_required_object_method"),entry=body(b,"dispatch_v8_direct_typed_method_entry"),callback=body(b,"v8_required_object_native_method_call");
 assert.match(required,/constexpr bool use_native_transport = NativeSingleObject;/u);
 assert.match(required,/std::conditional_t<NativeSingleObject, std::nullptr_t,\s+JsBradgeValidatedObjectCall> direct_validated_storage\{\};/u);
 assert.match(required,/JsBradgeValidatedObjectCall \*direct_validated = nullptr;\s+if constexpr \(!NativeSingleObject\) \{\s+direct_validated = &direct_validated_storage;/u);
 assert.match(required,/#else\s+JsBradgeValidatedObjectCall direct_validated_storage;\s+JsBradgeValidatedObjectCall \*direct_validated = &direct_validated_storage;\s+#endif/u);
 assert.match(required,/single_object_admitted = use_native_transport\s+\? resolve_v8_single_required_object_raw_inputs\(receiver_token,[^]*?: resolve_v8_single_required_object_call\(receiver_token,/u);
 assert.match(required,/if \(!single_object_admitted\) \{\s+throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u);
 assert.match(required,/if \(use_native_transport\) \{\s+native_dispatched = raw_encoder\(\*method_data.native_plan,\s+direct_receiver.registry, direct_receiver, raw_argument\);\s+\} else\s+#endif\s+\{\s+native_dispatched = method_data.direct_required_object_thunk\(\*direct_validated\);\s+\}/u);
 assert.match(required,/if \(!native_dispatched\) \{\s+return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\s+\}\s+if \(!refresh_v8_typed_node_tokens_after_native_call\(/u);
 assert.ok(required.indexOf("refresh_v8_typed_node_tokens_after_native_call(")<required.indexOf("note_generated_method_dispatch()"));
 const inputs=body(b,"resolve_v8_single_required_object_inputs"),raw=body(b,"resolve_v8_single_required_object_raw_inputs");
 assert.match(inputs,/publish\(out_receiver, argument\);\s+receiver_turn_pinned = pins.first;/u);
 assert.match(raw,/out_argument = argument;/u);assert.doesNotMatch(raw,/candidate->|\.store\(|GetInternalField|generation\s*=/u);
 assert.match(entry,/snapshot_v8_typed_object_receiver\(isolate, receiver, receiver_token\)/u);
 assert.match(entry,/snapshot_v8_registered_direct_method_dispatch\(args, dispatch_snapshot\)/u);
 assert.match(entry,/method_data.native_plan != nullptr &&\s+method_data.direct_required_object_thunk != nullptr/u);
 assert.match(entry,/raw_encoder != nullptr && args.Length\(\) == 1\s+\? try_v8_direct_required_object_method<true>\(\s+args, receiver_token, dispatch_snapshot, raw_encoder\)\s+: try_v8_direct_required_object_method<false>\(\s+args, receiver_token, dispatch_snapshot, raw_encoder\)/u);
 assert.match(entry,/dispatch_v8_native_method_plan\(args, receiver_token, dispatch_snapshot\)/u);
 assert.match(b,/_NO_INLINE_ void dispatch_v8_direct_typed_method_entry\(/u);
 assert.match(callback,/static_assert\(ReturnKind == JSBRADGE_ENGINE_TYPED_VALUE_VOID &&\s+ReturnOwnership == JsBradgeNativeReturnOwnership::VALUE\)/u);
 assert.match(callback,/dispatch_v8_direct_typed_method_entry\(\s+args, &invoke_v8_required_object_native_signature<Kinds\.\.\.>\)/u);
 const prepare=body(b,"prepare_v8_required_object_native_argument"),invoke=body(b,"invoke_v8_required_object_native_signature_impl");
 assert.match(prepare,/if constexpr \(Index == 0\) \{\s+static_assert\(Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT\);\s+storage.emplace\(argument.engine_object_ptr\);/u);
 assert.match(prepare,/storage.initialize_default\(spec.defaults\[Index - 1\].initialize_storage\)/u);
 assert.match(prepare,/native_arguments\[Index\] = storage.get\(\)/u);
 assert.match(invoke,/if \(registry == nullptr \|\| receiver.engine_object_ptr == nullptr\) return false;\s+if \(!registry->is_typed_class_compatible\(\s+argument.class_id, plan.spec->signature->arguments\[0\].class_id\)\) return false;\s+if \(argument.engine_object_ptr == nullptr\) return false;/u);
 assert.match(invoke,/std::tuple<V8NativeActualStorage<typename JsBradgeNativeCodecType<Kinds>::Type>\.\.\.> storage;/u);
 assert.match(invoke,/return jsbradge_call_engine_typed_raw_ptrcall\(\s+plan.engine_method, receiver.engine_object_ptr, native_arguments.data\(\), nullptr\)/u);
 assert.doesNotMatch(invoke,/note_\w+\(|jsbradge_invoke_prepared_native_method\(|\.record\b|record->|thread_local|JsBradgeValidatedObjectCall|resolve_engine_typed_method|JSB_CLASS_|method_id\s*==/u);
 const selector=body(b,"v8_callback_for_generated_method");
 assert.match(selector,/spec->required_argument_count == 1 && signature->argument_count != 0/u);
 assert.match(selector,/signature->arguments\[0\].kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT/u);
 assert.match(selector,/kind != JSBRADGE_ENGINE_TYPED_VALUE_BOOL &&[^]*?kind != JSBRADGE_ENGINE_TYPED_VALUE_RECT2I/u);
 assert.match(g,/const requiredObjectNativeTransfer = supportsGeneratedDirectRequiredObjectMethod\(\s+cls, method, singletonNames, exposedClassNames,\s+\) && routeEntry.requiredArgumentCount === 1 &&\s+signature.arguments.slice\(1\).every\(argument =>\s+\["bool", "int", "float", "vector2i", "rect2i"\].includes\(argument.kind\)\)/u);
 const rows=[...e.matchAll(/^  \{\(uint64_t\((\d+)u\) << 32\) \| (\d+)u, &(v8_signature_native_method_call|v8_required_object_native_method_call)<([^>]+)>, &V8NativeMethodSignature<([^>]+)>::matches\},$/gm)];
 const manifest=JSON.parse(read("native/jsbradge_runtime/generated/godot-native-method-routes.manifest.json"));
 assert.equal(rows.length,manifest.nativeMethodCount);const map=new Map();for(const r of rows){assert.equal(r[4],r[5]);const k=r[1]+":"+r[2];assert.equal(map.has(k),false);map.set(k,{callback:r[3],tuple:r[4]});}
 const rawRows=rows.filter(r=>r[3]==="v8_required_object_native_method_call");assert.equal(rawRows.length,57);assert.deepEqual(new Set(rawRows.map(r=>r[1]+":"+r[2])),expectedRaw);
 for(const m of baseline.methods){const r=map.get(m.classId+":"+m.methodId);assert.equal(r.callback,"v8_required_object_native_method_call");assert.equal(r.tuple,m.callbackTuple);}
 assert.equal(new Set(rows.map(r=>r[3]+"<"+r[4]+">")).size,manifest.v8Callbacks.codeShapeCount);
 assert.deepEqual(manifest.v8Callbacks.sharedRequiredObjectTransfer,{methodCount:57,codeShapeCount:7});
}
const original=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,read(p)]));verify(original);
const mutations=[
 ["b","raw_encoder != nullptr && args.Length() == 1","true"],
 ["b","if constexpr (!NativeSingleObject)","if constexpr (true)"],
 ["b","out_argument = argument;","// missing captured argument view"],
 ["b","publish(out_receiver, argument);","// missing output before first pin"],
 ["b","plan.spec->signature->arguments[0].class_id","receiver.class_id"],
 ["b","storage.emplace(argument.engine_object_ptr);","storage.emplace(nullptr);"],
 ["b","spec.defaults[Index - 1].initialize_storage","spec.defaults[Index].initialize_storage"],
 ["b","if (!native_dispatched) {","if (false) {"],
 ["b","spec->required_argument_count == 1 && signature->argument_count != 0","spec->required_argument_count >= 1 && signature->argument_count != 0"],
 ["b","signature->arguments[0].kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT","true"],
 ["g","&& routeEntry.requiredArgumentCount === 1 &&","&& routeEntry.requiredArgumentCount >= 1 &&"],
 ["g",'["bool", "int", "float", "vector2i", "rect2i"].includes(argument.kind)','["bool", "int", "float", "vector2i", "string"].includes(argument.kind)'],
 ["e","&v8_required_object_native_method_call<","&v8_signature_native_method_call<"],
];
for(const[k,from,to]of mutations){const changed=original[k].replace(from,to);assert.notEqual(changed,original[k],from);assert.throws(()=>verify({...original,[k]:changed}),from);}
for(const[name,from,to]of [
 ["prepare_v8_required_object_native_argument","native_arguments[Index] = storage.get();","native_arguments[0] = storage.get();"],
 ["invoke_v8_required_object_native_signature_impl","return jsbradge_call_engine_typed_raw_ptrcall(","return jsbradge_call_engine_typed_raw_ptrcall_unfused("],
 ["invoke_v8_required_object_native_signature_impl","return jsbradge_call_engine_typed_raw_ptrcall(","registry->note_generated_method_dispatch();\n  return jsbradge_call_engine_typed_raw_ptrcall("],
 ["invoke_v8_required_object_native_signature_impl","if (registry == nullptr || receiver.engine_object_ptr == nullptr)","if (registry == nullptr || receiver.record == nullptr)"],
]){const fn=body(original.b,name),changed=fn.replace(from,to);assert.notEqual(changed,fn);assert.throws(()=>verify({...original,b:original.b.replace(fn,changed)}),from);}
if(process.argv.includes("--compile"))require("./helpers/v8-required-object-native-transport-fixture.cjs")();
console.log("required-Object共享原生传输：全57条/7签名接线及17项破坏变异通过；非计时，不代表DLL或性能验收。");
module.exports={verify,body};
require("./v8-required-object-frontend-regression.cjs");
