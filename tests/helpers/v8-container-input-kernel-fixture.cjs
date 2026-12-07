"use strict";
// 真实生产模板 + 受控 Value/Key：只证明构造、局部隔离、驱逐/COW控制流。
// 不是 Engine/V8/GC，也不读时钟；实际 DLL 回归另执行。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function(){
const root=path.resolve(__dirname,"../.."),work=fs.mkdtempSync(path.join(root,".generated-checks/v8-container-input-kernel-"));
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/,""));
let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true});assert.equal(setup.status,0);
const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
const program=String.raw`
#include "native/godottsx_runtime/core/godottsx_native_input_slot.h"
#include "native/godottsx_runtime/core/godottsx_immutable_text_cache.h"
#include <cassert>
#include <cstdio>
#include <memory>
#include <string>
#include <stdexcept>
#include <vector>
struct Counts {int nil=0,typed=0,destroy=0,live=0;};
static Counts count;
struct Value {
 int n=0;
 Value(){++count.nil;++count.live;}
 explicit Value(int value):n(value){if(value==-999)throw std::runtime_error("input");++count.typed;++count.live;}
 Value(const Value&)=delete;
 Value&operator=(Value&&other){std::swap(n,other.n);return *this;}
 ~Value(){++count.destroy;--count.live;}
};
struct Key {
 static inline int live=0;
 std::string bytes;bool owned=true;
 explicit Key(std::string text):bytes(std::move(text)){++live;}
 Key(Key&&other):bytes(std::move(other.bytes)),owned(other.owned){other.owned=false;}
 Key(const Key&)=delete;
 void Reset(){if(owned){owned=false;--live;}}
 ~Key(){Reset();}
};
using Slot=godot::GodotTSXNativeInputSlot<Value>;
using Text=std::shared_ptr<const std::string>;
using Cache=godot::GodotTSXImmutableTextCache<Key,Text,4>;
int main(){int checks=0;
 count={};{Slot input;input.construct(17);assert(input.value().n==17);++checks;}
 assert(count.live==0);assert(count.typed==1);assert(count.nil==(GODOTTSX_NATIVE_CALL_SPEED?0:1));assert(count.destroy==(GODOTTSX_NATIVE_CALL_SPEED?1:2));++checks;
 count={};{Slot input;input.construct();assert(input.value().n==0);++checks;}assert(count.live==0);assert(count.nil==(GODOTTSX_NATIVE_CALL_SPEED?1:2));++checks;
 count={};{Slot outer;outer.construct(3);{Slot inner;inner.construct(8);assert(inner.value().n==8);}assert(outer.value().n==3);++checks;}assert(count.live==0);++checks;
 count={};try{Slot first;first.construct(2);Slot fail;fail.construct(-999);assert(false);}catch(const std::runtime_error&){++checks;}assert(count.live==0);++checks;
 count={};{Slot complex;assert(complex.prepare_fallback().n==0);complex.value().n=7;assert(complex.value().n==7);++checks;}assert(count.nil==1&&count.destroy==1&&count.live==0);++checks;
 count={};{Slot default_input;default_input.ensure_default();default_input.ensure_default();assert(default_input.value().n==0);assert(count.nil==1&&count.destroy==0);++checks;}assert(count.nil==1&&count.destroy==1&&count.live==0);++checks;
 Cache cache;auto find=[&](int hash,const std::string&key){return cache.find(hash,[&](const Key&stored){return stored.bytes==key;});};
 auto store=[&](int hash,const std::string&key){cache.insert(hash,Key(key),std::make_shared<const std::string>(key));};
 assert(!find(7,"a"));store(7,"a");store(7,"b");assert(**find(7,"a")=="a");assert(**find(7,"b")=="b");assert(!find(7,"c"));++checks;
 // Different hash is a legal miss, never a proof of equal or unequal text.
 assert(!find(8,"a"));++checks;
 Text retained=*find(7,"a");store(8,"c");store(9,"d");assert(cache.size()==4&&Key::live==4);assert(find(7,"a"));store(10,"e");assert(cache.size()==4&&!find(7,"b"));assert(*retained=="a");++checks;
 for(int i=0;i<1000;i++)store(i,"key"+std::to_string(i));assert(cache.size()==4&&Key::live==4);assert(*retained=="a");++checks;
 cache.clear();assert(cache.size()==0&&Key::live==0);assert(*retained=="a");++checks;
 assert(cache.hits>0&&cache.misses>0&&cache.collisions>0&&cache.evictions>0);++checks;
 std::printf("input-kernel: %d checks, speed=%d, slot=%zu cache-entry=%zu; no timing\n",checks,GODOTTSX_NATIVE_CALL_SPEED,sizeof(Slot),Cache::entry_bytes);
}
`;
const source=path.join(work,"contract.cpp");fs.writeFileSync(source,program,{flag:"wx"});const runs=[];
for(const speed of [0,1]){
 const exe=path.join(work,"contract-"+speed+".exe"),args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED="+speed,"/DGODOTTSX_ENABLE_TEST_PROBES=1","/I"+root,source,"/Fo:"+path.join(work,"contract-"+speed+".obj"),"/Fe:"+exe];
 const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000});fs.writeFileSync(path.join(work,"compile-"+speed+".json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2));assert.equal(build.status,0,build.stdout+build.stderr);
 const run=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:10000});fs.writeFileSync(path.join(work,"run-"+speed+".json"),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr},null,2));assert.equal(run.status,0,run.stdout+run.stderr);runs.push({speed,status:run.status,stdout:run.stdout});process.stdout.write(run.stdout);
}
const sha=p=>crypto.createHash("sha256").update(fs.readFileSync(path.join(root,p))).digest("hex");
fs.writeFileSync(path.join(work,"report.json"),JSON.stringify({work,formalBenchmark:false,timingCollected:false,runtimeLaunched:false,runs,sourceSha256:{slot:sha("native/godottsx_runtime/core/godottsx_native_input_slot.h"),cache:sha("native/godottsx_runtime/core/godottsx_immutable_text_cache.h")},limitation:"生产模板，受控 Value/Key。不是 Engine/V8/GC；不报告独占时间。"},null,2)+"\n");console.log("Input-kernel fixture retained: "+work);
};
