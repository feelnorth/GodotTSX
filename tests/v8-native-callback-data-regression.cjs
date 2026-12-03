"use strict";
// 私有callback Data一次初始化；旧生产oracle，不读取时钟／性能证据。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {profile,take,prefix}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const c=read("native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.cpp"),w=read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp"),old=read("tests/fixtures/v8-native-callback-data-baseline.cpp");
assert.equal(sha(old),"f41fb431e23d073e3c5acade0df8a2052a42a5aad5bfc9f96d4711e184fed503");
const callbacks=["array_get_callback","get_callback","entries_callback","duplicate_callback","snapshot_callback"],wrapperCallbacks=["v8_native_container_factory_callback","v8_native_variant_dispose_callback"],normalize=s=>s.replace(/\s+/gu,"");
function verify(container,wrapper){
 const speed=profile(container,true).source,compact=profile(container,false).source,ws=profile(wrapper,true).source,wc=profile(wrapper,false).source;
 for(const n of ["callback_state","callback_registry","is_packed_type","is_container_type","require_receiver","require_typed_receiver"])assert.equal(normalize(take(compact,n)),normalize(take(old,n)),n+" compact original helper");
 assert.equal(take(speed,"callback_state"),take(old,"callback_state"),"first External check retained");
 const registry=take(speed,"callback_registry");
 assert.equal((registry.match(/callback_state\(data\)/gu)||[]).length,1);
 assert.match(registry,/if \(out_state != nullptr\) \*out_state = state;/u);
 assert.match(registry,/get_v8_native_variant_wrapper_registry\(state\)/u);
 assert.match(registry,/if \(registry == nullptr\) \{\s*throw_container_error\(\s*isolate,\s*"JSB_RUNTIME_MISMATCH"/u);
 for(const n of ["require_receiver","require_typed_receiver"]){
  const f=take(speed,n);assert.match(f,/callback_registry\(isolate, data\s*, out_state\s*\)/u);
  assert.match(f,/if \(registry == nullptr\) return nullptr;\s*if \(out_registry != nullptr\) \*out_registry = registry;\s*(?:JsBradgeNativeVariantRecord \*record = |return )require_v8_native_variant_callback\(/u);
  const begin="  if (registry == nullptr) return nullptr;";assert.equal(f.slice(f.indexOf(begin)),take(old,n).slice(take(old,n).indexOf(begin)),n+" all public checks unchanged");
 }
 for(const n of callbacks){
  const initial=prefix(speed,n);assert.equal((initial.match(/args\.Data\(\)/gu)||[]).length,1,n+" private Data once");
  assert.doesNotMatch(initial,/callback_state\(/u);assert.match(initial,/V8NativeVariantWrapperState \*state = nullptr;/u);assert.match(initial,/&registry, (?:(?:&admitted_type|nullptr), )?&state\)/u);
  assert.equal(normalize(prefix(compact,n)),normalize(prefix(old,n,true)),n+" compact original prefix");
 }
 for(const n of wrapperCallbacks){
  const initial=prefix(ws,n);assert.equal((initial.match(/args\.Data\(\)/gu)||[]).length,1,n+" Data once");
  assert.match(initial,/v8::Local<v8::Value> data = args.Data\(\);/u);assert.match(initial,/= data->IsExternal\(\)\s*\? static_cast<[^]*?data.As<v8::External>\(\)->Value\(\)\)\s*: nullptr;/u);
  assert.equal(normalize(prefix(wc,n)),normalize(prefix(old,n,true)),n+" compact original prefix");
 }
 // 初始化以后不许把局部state当作receiver存活证明；原输入核对完整保留。
 assert.match(take(container,"validate_container_receiver_after_input"),/require_v8_native_variant_callback\([^]*?if \(current != record\)/u);
}
verify(c,w);
const mutations=[
 ["c","data->IsExternal()","true"],
 ["c","if (out_state != nullptr) *out_state = state;","// lost state"],
 ["c","get_v8_native_variant_wrapper_registry(state)","get_v8_native_variant_wrapper_registry(nullptr)"],
 ["c","if (registry == nullptr) return nullptr;","if (registry == nullptr) {}"],
 ["c",", out_state\n#endif",", nullptr\n#endif"],
 ...callbacks.map(n=>["c",prefix(c,n),prefix(c,n).replace("&state)","nullptr)")]),
 ["w","v8::Local<v8::Value> data = args.Data();","v8::Local<v8::Value> data = args.Data(); (void)args.Data();"],
 ["w","binding = data->IsExternal()","binding = true"],
 ["w","state = data->IsExternal()","state = true"],
 ["c","if (current != record)","if (false)"],
];
for(const [file,from,to] of mutations){let source=file==="c"?c:w,changed=source.replace(from,to);assert.notEqual(changed,source,from);assert.throws(()=>verify(file==="c"?changed:c,file==="w"?changed:w),from);}
console.log("Native callback Data source contract: "+mutations.length+" mutations rejected; compact oracle unchanged; non-timing.");
if(process.argv.includes("--compile"))require("./helpers/v8-native-callback-data-fixture.cjs")();
