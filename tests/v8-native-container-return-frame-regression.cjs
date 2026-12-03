"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),cp=require("node:child_process");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const header=read("native/jsbradge_runtime/core/jsbradge_native_container_return_frame.h");
function verify(s){
 for(const re of [/#if JSBRADGE_NATIVE_CALL_SPEED/,/const Variant empty_array = Variant\(Array\(\)\)/,/const Variant empty_dictionary = Variant\(Dictionary\(\)\)/,
  /static_assert\(Kind == Variant::ARRAY \|\| Kind == Variant::DICTIONARY/,/Variant value;/,
  /value\(Kind == Variant::ARRAY \? seeds.empty_array : seeds.empty_dictionary\)/,
  /VariantInternal::get_array\(&value\)/,/VariantInternal::get_dictionary\(&value\)/,/return std::move\(value\)/])assert.match(s,re);
 assert.doesNotMatch(s,/thread_local|unordered_map|v8::Global|memset|reinterpret_cast|memnew_placement/);
}
verify(header);
for(const [a,b] of [["const Variant empty_array","Variant empty_array"],["const Variant empty_dictionary","Variant empty_dictionary"],
 ["Kind == Variant::ARRAY || Kind == Variant::DICTIONARY","true"],["Variant value;","Variant &value;"],
 ["value(Kind == Variant::ARRAY ? seeds.empty_array : seeds.empty_dictionary)","value()"],
 ["VariantInternal::get_array(&value)","VariantInternal::get_array(nullptr)"],["VariantInternal::get_dictionary(&value)","VariantInternal::get_dictionary(nullptr)"],
 ["return std::move(value)","return Variant()"]]){const x=header.replace(a,b);assert.notEqual(x,header);assert.throws(()=>verify(x));}
const binding=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
assert.equal((binding.match(/native_container_return_seeds\(\)/gu)||[]).length,3);
const registry=read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
assert.match(registry,/#if JSBRADGE_NATIVE_CALL_SPEED\s+JsBradgeNativeContainerReturnSeeds native_container_return_seed_values;/u);
let array=0,dictionary=0;
for(const n of fs.readdirSync(path.join(root,"native/jsbradge_runtime/generated")).filter(n=>/^godot_typed_bindings_shard_\d+\.cpp$/u.test(n))){
 const s=read("native/jsbradge_runtime/generated/"+n);array+=(s.match(/JsBradgeNativeContainerReturnFrame<Variant::ARRAY>/gu)||[]).length;dictionary+=(s.match(/JsBradgeNativeContainerReturnFrame<Variant::DICTIONARY>/gu)||[]).length;
}
assert.equal(array,78);assert.equal(dictionary,17);
console.log("Native container return source: 95 whole-family frames, three callers, 8/8 negative mutations; no timing.");
if(!process.argv.includes("--compile"))return;
const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-container-return-frame-"));
const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json").replace(/^\uFEFF/u,""));
let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true});
assert.equal(setup.status,0,setup.stdout+setup.stderr);const env={...process.env};for(const l of setup.stdout.split(/\r?\n/u)){const at=l.indexOf("=");if(at>0)env[l.slice(0,at)]=l.slice(at+1);}
const positive=`#include "native/jsbradge_runtime/core/jsbradge_native_container_return_frame.h"
#include <type_traits>
using namespace godot;
static_assert(sizeof(JsBradgeNativeContainerReturnSeeds)==2*sizeof(Variant));
static_assert(sizeof(JsBradgeNativeContainerReturnFrame<Variant::ARRAY>)==sizeof(Variant));
static_assert(!std::is_copy_constructible_v<JsBradgeNativeContainerReturnSeeds>);
void compile_actual(const JsBradgeNativeContainerReturnSeeds &seeds) {
 JsBradgeNativeContainerReturnFrame<Variant::ARRAY> a(seeds);
 JsBradgeNativeContainerReturnFrame<Variant::DICTIONARY> d(seeds);
 void *pa=a.native_ptr(),*pd=d.native_ptr();
 Variant va=a.take_value(),vd=d.take_value(); (void)pa;(void)pd;
}
`;
for(const [name,source,expected]of [["positive",positive,0],["wrong-type",positive+"\nvoid invalid(const JsBradgeNativeContainerReturnSeeds&s){JsBradgeNativeContainerReturnFrame<Variant::VECTOR3> bad(s);}\n",1]]){
 const file=path.join(work,name+".cpp");fs.writeFileSync(file,source,{flag:"wx"});
 const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/c","/DJSBRADGE_NATIVE_CALL_SPEED=1",
  "/I"+root,"/I"+path.join(root,".tools/godot-cpp/include"),"/I"+path.join(root,".tools/godot-cpp/gen/include"),file,"/Fo:"+path.join(work,name+".obj")];
 const r=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:work,encoding:"utf8",windowsHide:true,timeout:60000});
 fs.writeFileSync(path.join(work,name+".json"),JSON.stringify({args,status:r.status,stdout:r.stdout,stderr:r.stderr},null,2));
 if(expected===0)assert.equal(r.status,0,r.stdout+r.stderr);else {assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/Seeded return frames support only fixed Array\/Dictionary physical output/);}
}
console.log("Actual godot-cpp/ABI header compilation and wrong-type rejection passed; not runtime/GC evidence: "+work);
