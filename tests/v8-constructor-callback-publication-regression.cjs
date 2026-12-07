"use strict";
// 不计时：独立锁住生成构造器的单publisher域、旧epoch拒绝和原构造后缀。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-constructor-callback-publication-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),b=s.baseline,read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");
function verify(source=s.load()){
 const text=source.replace(/\r/g,"");assert.equal(s.sha(text),b.newNormalizedSha256,"完整TU只允许四处生成构造器差分");assert.equal(s.sha(s.restore(source,"v8_typed_bindings.cpp",true)),b.rawOldSha256,"9a74完整原字节严格逆向");assert.equal(s.sha(profile(text,false).source),b.compactSha256,"compact整个TU投影保持");
 for(const f of b.protectedFiles)assert.equal(s.sha(require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(f.path)),f.sha256,"原metadata／Host／record／生成输入保持："+f.path);
 const old=s.restore(text,"v8_typed_bindings.cpp"),ctor="void v8_construct_typed_godot_object(",factory="void register_v8_generated_class_constructor(";
 const decoder=s.take(text,"V8TypedConstructorData *decode_v8_generated_constructor_callback_data("),make=s.take(text,"v8::MaybeLocal<v8::Value> make_v8_generated_constructor_callback_data(");
 assert.ok(decoder.indexOf("registered_method_callback_epoch_valid(captured_epoch)")<decoder.indexOf("GetAlignedPointerFromInternalField(0)"),"metadata地址读取先拒绝旧epoch／owner／关闭");
 assert.match(decoder,/value->IsBigInt\(\)[^]*decode_v8_registered_callback_data\([^]*V8CallbackTokenKind::CONSTRUCTOR, V8CallbackSlotRole::CONSTRUCTOR/u);
 assert.doesNotMatch(decoder,/activate_callback|find_constructor_data|callback_slots/u);
 for(const needle of["!arena->is_owner_thread()","registered_method_callback_epoch_valid(arena->runtime_id())","payload->arena != arena","payload->registry != arena->binding_registry()","payload->class_id == 0","consume_callback_data_object_failure_for_test()","SetAlignedPointerInInternalField(1, encoded_epoch)"])assert.ok(make.includes(needle),needle);
 const active=s.take(profile(text,true).source,ctor),legacy=s.take(profile(text,false).source,ctor);
 assert.equal(legacy,s.take(old,ctor));assert.match(active,/decode_v8_generated_constructor_callback_data\(args\)/u);
 assert.equal(active.slice(active.indexOf("  if (data == nullptr)")),legacy.slice(legacy.indexOf("  if (data == nullptr)")),"原new／prototype／Host构造后缀逐字保持");
 const registration=s.take(profile(text,true).source,factory);
 assert.ok(registration.indexOf("std::find(published.begin(), published.end(), info.class_id)")<registration.indexOf("own_v8_constructor_data("));assert.match(registration,/published.push_back\(info.class_id\);[^]*catch \(const std::bad_alloc &\)/u);
 for(const marker of["v8::MaybeLocal<v8::Value> make_v8_callback_data(","void *decode_v8_registered_callback_data(","void *decode_v8_callback_data(","bool ensure_v8_typed_constructor_prototype(","bool v8_construct_typed_godot_object_for_class(","bool register_typed_godot_bindings("])assert.equal(s.take(text,marker),s.take(old,marker),"原通用slot／失败／Host合同逐字保持："+marker);
 const registrationRoot=s.take(text,"bool register_typed_godot_bindings(");assert.equal((registrationRoot.match(/visit_generated_godot_typed_classes\(register_v8_generated_class_constructor, &class_registration\)/gu)||[]).length,1);assert.ok(registrationRoot.indexOf("typed_object_arena->start_session(")<registrationRoot.indexOf("V8GeneratedClassRegistrationContext class_registration"));
 const visitor=read("native/godottsx_runtime/generated/godot_typed_bindings.cpp"),ids=[];
 for(let i=0;i<20;i++){const n=String(i).padStart(3,"0"),name="visit_generated_godot_typed_classes_shard_"+n;assert.equal((visitor.match(new RegExp(name+"\\(visitor, user_data\\);","gu"))||[]).length,1,"每shard单次visitor");const shard=read("native/godottsx_runtime/generated/godot_typed_bindings_shard_"+n+".cpp");for(const m of shard.matchAll(/visitor\(GodotTSXGeneratedTypedClassInfo\{"[^"]+", (JSB_CLASS_[A-Z0-9_]+), (true|false),/gu))ids.push(m[1]);}
 assert.equal(ids.length,944);assert.equal(new Set(ids).size,944,"生成class身份无别名重发");
 const arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
 const session=s.take(arena,"bool V8TypedObjectArena::start_session(");assert.ok(session.indexOf("allocate_runtime_epoch(")<session.indexOf("teardown()"));assert.match(session,/arena_runtime_id = next_runtime_id/u);
 const teardown=s.take(arena,"bool V8TypedObjectArena::teardown(");assert.ok(teardown.indexOf("disposed = true")<teardown.indexOf("reset_runtime_caches()"));assert.match(header,/registered_method_callback_epoch_valid\(uint32_t captured_epoch\) const \{\s*return callback_context_valid\(captured_epoch\) && captured_epoch == arena_runtime_id;/u);
 return true;
}
function negativeControls(){const source=s.load().replace(/\r/g,""),cases=[
 ["!arena->registered_method_callback_epoch_valid(captured_epoch)) return nullptr;","false) return nullptr;"],
 ["payload->registry != arena->binding_registry()","false"],
 ["payload->arena != arena","false"],
 ["payload->class_id == 0","false"],
 ["!arena->is_owner_thread() ||\n      !arena->registered_method_callback_epoch_valid(arena->runtime_id())","false ||\n      !arena->registered_method_callback_epoch_valid(arena->runtime_id())"],
 ["std::find(published.begin(), published.end(), info.class_id) != published.end()","false"],
 ["published.push_back(info.class_id);","(void)info.class_id;"],
 ["SetAlignedPointerInInternalField(1, encoded_epoch)","SetAlignedPointerInInternalField(1, payload)"],
 ["value->IsBigInt()) {\n    return static_cast<V8TypedConstructorData *>","value->IsObject()) {\n    return static_cast<V8TypedConstructorData *>"],
 ["V8CallbackTokenKind::CONSTRUCTOR, V8CallbackSlotRole::CONSTRUCTOR));","V8CallbackTokenKind::METHOD, V8CallbackSlotRole::CONSTRUCTOR));"],
 ["consume_callback_data_object_failure_for_test()) return fail(\"data_object\")","consume_callback_data_object_failure_for_test()) return v8::Undefined(isolate)"],
 ["V8TypedConstructorData *data = decode_v8_generated_constructor_callback_data(args);","V8TypedConstructorData *data = nullptr;"],
 ];for(const[a,z]of cases){const modified=source.replace(a,z);assert.notEqual(modified,source,a);assert.throws(()=>verify(modified),{name:"AssertionError"},a);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();console.log(JSON.stringify({passed:true,negativeControls:negativeControls(),compactUnchanged:true,protectedProductionFiles:b.protectedFiles.length,generatedClasses:944,runtimeLaunched:false,timingCollected:false}));if(process.argv.includes("--compile"))require("./helpers/v8-constructor-callback-publication-fixture.cjs")();}
