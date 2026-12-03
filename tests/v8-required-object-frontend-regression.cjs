"use strict";
// 按既有谓词分区的共享前端：原生产oracle锁住整个算法，而非只检查成功API。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>{const s=fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");return p.endsWith("v8_typed_bindings.cpp")?require("./helpers/v8-required-object-projection-source.cjs").restoreBindings(s):s;};
const oracle=read("tests/fixtures/v8-required-object-frontend-baseline.cpp");
assert.equal(crypto.createHash("sha256").update(oracle).digest("hex"),"3463f756a1cb6db7b2fb24e349082144fbd930a2a317abd91197c59c2c296fb4");
function body(s,name){
 const re=new RegExp("^(?:_NO_INLINE_ )?(?:void|V8DirectRequiredObjectDispatchResult) "+name+"\\(","gm");
 for(const m of s.matchAll(re)){const start=m.index,open=s.indexOf("{",start),semi=s.indexOf(";",start);if(semi>=0&&semi<open)continue;
  let depth=0;for(let i=open;i<s.length;i++){if(s[i]==="{")depth++;else if(s[i]==="}"&&--depth===0)return s.slice(start,i+1);}}
 assert.fail("missing definition "+name);
}
function once(s,from,to){assert.equal(s.split(from).length,2,from);return s.replace(from,to);}
function expectedRequired(){
 let s=body(oracle,"try_v8_direct_required_object_method").replaceAll("args.Length()","argument_count");
 s=once(s,"  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;","  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;\n  const int argument_count = args.Length();");
 s=once(s,"  v8::Isolate *isolate = args.GetIsolate();","#if JSBRADGE_NATIVE_CALL_SPEED\n  if constexpr (NativeSingleObject) {\n    if (raw_encoder == nullptr || argument_count != 1) {\n      return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\n    }\n  }\n#endif\n  v8::Isolate *isolate = args.GetIsolate();");
 s=once(s,"  V8TypedReceiverTokenSnapshot\n      direct_argument_tokens[JSBRADGE_TYPED_MAX_ARGS];","#if JSBRADGE_NATIVE_CALL_SPEED\n  constexpr int direct_token_capacity =\n      NativeSingleObject ? 1 : JSBRADGE_TYPED_MAX_ARGS;\n  V8TypedReceiverTokenSnapshot direct_argument_tokens[direct_token_capacity];\n#else\n  V8TypedReceiverTokenSnapshot\n      direct_argument_tokens[JSBRADGE_TYPED_MAX_ARGS];\n#endif");
 s=once(s,"  const bool use_native_transport = raw_encoder != nullptr && argument_count == 1;\n  std::optional<JsBradgeValidatedObjectCall> direct_validated_storage;\n  if (!use_native_transport) direct_validated_storage.emplace();\n  JsBradgeValidatedObjectCall *direct_validated = direct_validated_storage\n      ? &*direct_validated_storage : nullptr;","  constexpr bool use_native_transport = NativeSingleObject;\n  std::conditional_t<NativeSingleObject, std::nullptr_t,\n      JsBradgeValidatedObjectCall> direct_validated_storage{};\n  JsBradgeValidatedObjectCall *direct_validated = nullptr;\n  if constexpr (!NativeSingleObject) {\n    direct_validated = &direct_validated_storage;\n  }");
 return s;
}
function expectedEntry(){const entry=once(body(oracle,"dispatch_v8_direct_typed_method_entry"),
 "    const V8DirectRequiredObjectDispatchResult direct_result =\n        try_v8_direct_required_object_method(\n            args, receiver_token, dispatch_snapshot, raw_encoder);",
 "    const V8DirectRequiredObjectDispatchResult direct_result =\n        raw_encoder != nullptr && args.Length() == 1\n        ? try_v8_direct_required_object_method<true>(\n              args, receiver_token, dispatch_snapshot, raw_encoder)\n        : try_v8_direct_required_object_method<false>(\n              args, receiver_token, dispatch_snapshot, raw_encoder);");
 return once(entry,"  v8::HandleScope handle_scope(isolate);","  V8FunctionCallbackHandleScope handle_scope(args);");}
const norm=s=>s.replace(/\/\/[^\n]*/g,"").replace(/\s+/g,"");
function verify(s){
 s=require("./helpers/v8-journal-strategy-source.cjs").restore(s);
 assert.match(s,/#if JSBRADGE_NATIVE_CALL_SPEED\ntemplate <bool NativeSingleObject = false>\n#endif\nV8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method\(/u);
 assert.equal(norm(body(s,"try_v8_direct_required_object_method")),norm(expectedRequired()),"only workspace/count representation changes; the complete original algorithm remains");
 assert.equal(norm(body(s,"dispatch_v8_direct_typed_method_entry")),norm(expectedEntry()),"original receiver/Data/registry/error/fallback order with exact Boolean partition");
 const compact=body(profile(s,false).source,"try_v8_direct_required_object_method");
 const original=body(profile(oracle,false).source,"try_v8_direct_required_object_method");
 const recovered=compact.replace(/\s*\/\/ The callback argument count[^\n]*\n/u,"\n").replace("  const int argument_count = args.Length();\n","").replace(/\bargument_count\b/g,"args.Length()");
 assert.equal(norm(recovered),norm(original),"compact only caches immutable argc; no new shape, decoder, storage or failure path");
 assert.equal((s.match(/try_v8_direct_required_object_method<true>\(/g)||[]).length,1,"closed single-Object specialization caller");
 assert.equal((s.match(/try_v8_direct_required_object_method<false>\(/g)||[]).length,1,"explicit false partition");
 assert.equal((s.match(/\btry_v8_direct_required_object_method\(/g)||[]).length,2,"definition and unchanged legacy caller only");
 const tail="  bool receiver_turn_pinned = false;",required=body(s,"try_v8_direct_required_object_method"),old=body(oracle,"try_v8_direct_required_object_method");
 assert.equal(required.slice(required.indexOf(tail)),old.slice(old.indexOf(tail)).replaceAll("args.Length()","argument_count"),"full admission/pin/class/raw/fallback/post/counter/return suffix");
}
const source=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");verify(source);
assert.throws(()=>verify(oracle),{code:"ERR_ASSERTION"},"frozen old production fails the new workspace gate");
const mutations=[
 ["NativeSingleObject ? 1 : JSBRADGE_TYPED_MAX_ARGS","NativeSingleObject ? 2 : JSBRADGE_TYPED_MAX_ARGS"],
 ["NativeSingleObject ? 1 : JSBRADGE_TYPED_MAX_ARGS","1"],
 ["raw_encoder == nullptr || argument_count != 1","argument_count != 1"],
 ["raw_encoder == nullptr || argument_count != 1","raw_encoder == nullptr"],
 ["const int argument_count = args.Length();","const int argument_count = 1;"],
 ["constexpr bool use_native_transport = NativeSingleObject;","constexpr bool use_native_transport = true;"],
 ["std::conditional_t<NativeSingleObject, std::nullptr_t,","std::conditional_t<false, std::nullptr_t,"],
 ["if constexpr (!NativeSingleObject)","if constexpr (true)"],
 ["raw_encoder != nullptr && args.Length() == 1","raw_encoder != nullptr"],
 ["try_v8_direct_required_object_method<true>(","try_v8_direct_required_object_method<false>("],
 ["try_v8_direct_required_object_method<false>(","try_v8_direct_required_object_method<true>("],
 ["if (!single_object_admitted) {\n      throw_typed_error(","if (false) {\n      throw_typed_error("],
 ["if (!receiver_turn_pinned) argument_pin_attempt_mask = 0;","argument_pin_attempt_mask = 0;"],
 ["if (!native_dispatched) {","if (false) {"],
 ["return V8DirectRequiredObjectDispatchResult::TERMINAL;","return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;"],
];
for(const[from,to]of mutations){const candidate=source.replace(from,to);assert.notEqual(candidate,source,from);assert.throws(()=>verify(candidate),{code:"ERR_ASSERTION"},from);}
console.log("共享required-Object前端工作区：整算法oracle/两profile及15项破坏变异通过；非计时。");
module.exports={verify,body,oracle,profile,read};
if(process.argv.includes("--compile"))require("./helpers/v8-required-object-frontend-fixture.cjs")();
