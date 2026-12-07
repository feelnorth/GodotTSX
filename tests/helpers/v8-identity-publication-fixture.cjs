"use strict";
// 编译真实旧/新map及发布函数；V8、Host、地址归属与线程世界为受控替身。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function({take,preprocess,baseline,arena,header}){
 const root=path.resolve(__dirname,"../.."),work=fs.mkdtempSync(path.join(root,".generated-checks/v8-identity-publication-"));
 const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true});
 assert.equal(setup.status,0,setup.stdout+setup.stderr);const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const mapClass=take(header,"class EngineIdentityMap {")+";";
 const start=arena.indexOf("size_t V8TypedObjectArena::EngineIdentityMap::hash_key(");
 const swap=take(arena,"void V8TypedObjectArena::EngineIdentityMap::swap(");
 const methods=arena.slice(start,arena.indexOf(swap)+swap.length);
 const publish=take(arena,"bool V8TypedObjectArena::publish_engine_identity_record(");
 function world(name,klass,methods,pub){return `
namespace ${name} {
static unsigned long long hash_calls=0;
class V8TypedObjectArena;
struct V8TypedObjectRecord {
 struct {V8TypedObjectArena *arena=nullptr; void *registry=nullptr; uint32_t runtime_id=3,generation=7; void *engine_object_ptr=nullptr; uint64_t object_id=0;} opaque;
 uintptr_t host_object_key=0; bool active=true,finalization_complete=false,disposal_in_progress=false;
 std::atomic<bool> native_destroyed{false},engine_object_host_binding_active{true}; int id=0;
};
class V8TypedObjectArena {
public:
 struct EngineIdentityEntry {V8TypedObjectRecord *record=nullptr;uint32_t runtime_id=0,generation=0;};
 ${klass.replace("private:","public:")}
 bool owner=true,disposed=false,session_started=true; uint32_t arena_runtime_id=3;
 void *registry=reinterpret_cast<void *>(uintptr_t(1));
 bool fail_next_identity_map_publication=false; uint64_t last_identity_map_publication_failure_object_id=0;
 uint64_t identity_map_publication_failure_count=0,identity_map_publish_count=0,identity_map_replaced_tombstone_count=0,identity_map_peak_count=0;
 std::mutex engine_identity_mutex; EngineIdentityMap engine_identity_records;
 std::array<V8TypedObjectRecord,256> records;
 V8TypedObjectArena(){for(size_t i=0;i<records.size();i++){auto &r=records[i];r.id=int(i);r.opaque.arena=this;r.opaque.registry=registry;r.opaque.object_id=i+1;r.host_object_key=(i+1)*256;r.opaque.engine_object_ptr=reinterpret_cast<void *>(r.host_object_key);}}
 bool is_owner_thread()const{return owner;}
 bool owns_record_address(const V8TypedObjectRecord *r)const{for(const auto &record:records)if(&record==r)return true;return false;}
 bool publish_engine_identity_record(V8TypedObjectRecord *record);
};
${methods.replace("  uint64_t mixed =", "  ++hash_calls;\n  uint64_t mixed =")}
${pub}
}
`;}
 const common=String.raw`
#include "native/godottsx_runtime/core/godottsx_typed_binding_registry.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <new>
#include <utility>
#include <vector>
static bool allocation_failure=false;
void *operator new(size_t n){if(allocation_failure)throw std::bad_alloc();void *p=std::malloc(n?n:1);if(!p)throw std::bad_alloc();return p;}
void operator delete(void *p)noexcept{std::free(p);}
void operator delete(void *p,size_t)noexcept{std::free(p);}
`;
 const tests=String.raw`
static int checks=0;static void check(bool ok,const char *what){++checks;if(!ok){std::fprintf(stderr,"FAILED %s\n",what);std::exit(1);}}
template<class A,class B>static void same(A &a,B &b){
 auto &x=a.engine_identity_records;auto &y=b.engine_identity_records;
 check(x.size()==y.size()&&x.bucket_count()==y.bucket_count()&&x.tombstone_count()==y.tombstone_count()&&x.storage_bytes()==y.storage_bytes(),"storage/count equivalence");
 check(a.identity_map_publication_failure_count==b.identity_map_publication_failure_count&&a.identity_map_publish_count==b.identity_map_publish_count&&a.identity_map_replaced_tombstone_count==b.identity_map_replaced_tombstone_count&&a.identity_map_peak_count==b.identity_map_peak_count&&a.last_identity_map_publication_failure_object_id==b.last_identity_map_publication_failure_object_id,"original counters");
 for(uintptr_t key=256;key<=64*256;key+=256){typename A::EngineIdentityEntry left;typename B::EngineIdentityEntry right;const bool p=x.lookup(key,left),q=y.lookup(key,right);check(p==q,"lookup presence");if(p)check(left.record->id==right.record->id&&left.runtime_id==right.runtime_id&&left.generation==right.generation,"full tuple equality");}
}
int main(){
 using Old=old_code::V8TypedObjectArena;using New=current_code::V8TypedObjectArena;
 Old a;New b;
 auto pub=[&](int index){bool x=a.publish_engine_identity_record(&a.records[index]);bool y=b.publish_engine_identity_record(&b.records[index]);check(x==y,"publication result");same(a,b);return x;};
 check(pub(0),"first publication");check(pub(0),"same tuple no-op");
 for(auto *r:{&a.records[1]}){r->host_object_key=256;r->opaque.engine_object_ptr=reinterpret_cast<void *>(uintptr_t(256));}
 b.records[1].host_object_key=256;b.records[1].opaque.engine_object_ptr=reinterpret_cast<void *>(uintptr_t(256));
 check(!pub(1),"live collision rejected");
 a.records[0].native_destroyed=true;b.records[0].native_destroyed=true;check(pub(1),"destroyed old tuple replaced");
 a.fail_next_identity_map_publication=b.fail_next_identity_map_publication=true;check(!pub(2),"failure injection retained");
 // Ordinary missing key: count actual production hash-key invocations, not time.
 old_code::hash_calls=current_code::hash_calls=0;check(a.publish_engine_identity_record(&a.records[2])&&b.publish_engine_identity_record(&b.records[2]),"normal insert");
 const auto old_hash=old_code::hash_calls,new_hash=current_code::hash_calls;
#if GODOTTSX_NATIVE_CALL_SPEED
 check(old_hash==3&&new_hash==1,"three publication probes become one without rehash");
#else
 check(old_hash==3&&new_hash==3,"compact preserves original probes");
#endif
 same(a,b);
 // A same-key old-generation erase cannot remove the replacement.
 check(!a.engine_identity_records.erase_if_matches(256,&a.records[0],3,7)&&!b.engine_identity_records.erase_if_matches(256,&b.records[0],3,7),"stale erase rejects replacement");
 uint32_t random=0x5917aa01;for(int i=0;i<12000;i++){
  random^=random<<13;random^=random>>17;random^=random<<5;const int n=int(random%128),key=int((random>>8)%64)+1;auto &l=a.records[n];auto &r=b.records[n];
  l.host_object_key=r.host_object_key=uintptr_t(key*256);l.opaque.engine_object_ptr=r.opaque.engine_object_ptr=reinterpret_cast<void *>(l.host_object_key);
  l.opaque.generation=r.opaque.generation=7+(random>>20)%5;l.native_destroyed=r.native_destroyed=(random&64)!=0;
  l.engine_object_host_binding_active=r.engine_object_host_binding_active=(random&128)==0;
  a.owner=b.owner=(random&1024)==0;a.disposed=b.disposed=(random&2048)!=0;a.session_started=b.session_started=(random&4096)==0;
  if((random&3)==0){const bool x=a.engine_identity_records.erase_if_matches(l.host_object_key,&l,l.opaque.runtime_id,l.opaque.generation),y=b.engine_identity_records.erase_if_matches(r.host_object_key,&r,r.opaque.runtime_id,r.opaque.generation);check(x==y,"conditional erase");same(a,b);}else pub(n);
 }
 // Force real vector allocation failure at the original growth threshold.
 Old c;New d;for(int i=0;i<6;i++){check(c.publish_engine_identity_record(&c.records[i])&&d.publish_engine_identity_record(&d.records[i]),"fill threshold");}
 allocation_failure=true;const bool x=c.publish_engine_identity_record(&c.records[6]);const bool y=d.publish_engine_identity_record(&d.records[6]);allocation_failure=false;
 check(!x&&!y,"OOM keeps old table");same(c,d);check(c.publish_engine_identity_record(&c.records[6])&&d.publish_engine_identity_record(&d.records[6]),"growth after OOM");same(c,d);
 for(int i=0;i<7;i++){check(c.engine_identity_records.erase_if_matches((i+1)*256,&c.records[i],3,7)==d.engine_identity_records.erase_if_matches((i+1)*256,&d.records[i],3,7),"tombstone build");}same(c,d);
 for(int i=8;i<128;i++){check(c.publish_engine_identity_record(&c.records[i])==d.publish_engine_identity_record(&d.records[i]),"grow/rebuild churn");same(c,d);}
 using namespace godot;
 static_assert(std::is_same_v<GodotTSXTypedDirectRawArgsVoidMethodThunk,bool(*)(const GodotTSXValidatedScalarCall&,const void**)>);
#if GODOTTSX_NATIVE_CALL_SPEED
 static_assert(sizeof(GodotTSXValidatedScalarCall)<sizeof(GodotTSXValidatedObjectCall));
#else
 static_assert(std::is_same_v<GodotTSXValidatedScalarCall,GodotTSXValidatedObjectCall>);
#endif
 std::printf("checks=%d profile=%d normalPublicationHashes=%llu/%llu receiverCarrierBytes=%zu/%zu; no timing\n",checks,GODOTTSX_NATIVE_CALL_SPEED,old_hash,new_hash,sizeof(GodotTSXValidatedScalarCall),sizeof(GodotTSXValidatedObjectCall));
}
`;
 const results=[];
 for(const profile of [0,1])for(const mutation of profile===1?["none","omit-reprobe","skip-predicate"]:["none"]){
  let currentMethods=methods;
  if(mutation==="omit-reprobe")currentMethods=currentMethods.replace("    target = probe_for_publication(key);","    target = {};");
  if(mutation==="skip-predicate")currentMethods=currentMethods.replace("!replacement_allowed(slot.value, context)","false");
  if(mutation!=="none")assert.notEqual(currentMethods,methods);
  const source=common+world("old_code",baseline.mapClass,baseline.mapMethods,baseline.publish)+world("current_code",mapClass,currentMethods,publish)+tests;
  const stem=`profile-${profile}-${mutation}`,unit=path.join(work,stem+".cpp"),exe=path.join(work,stem+".exe");fs.writeFileSync(unit,source,{flag:"wx"});
  const compiled=cp.spawnSync(settings.compilerExecutable,["/nologo","/std:c++20","/Zc:__cplusplus","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_WITH_V8=1",`/DGODOTTSX_NATIVE_CALL_SPEED=${profile}`,"/DGODOTTSX_ENABLE_TEST_PROBES=1","/I"+root,"/I"+path.join(root,".tools/godot-cpp/include"),"/I"+path.join(root,".tools/godot-cpp/gen/include"),"/I"+path.join(root,".tools/godot-cpp/gdextension"),unit,"/Fe:"+exe,"/Fo:"+path.join(work,stem+".obj"),path.join(root,".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib")],{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:120000});
  fs.writeFileSync(path.join(work,stem+"-compile.log"),compiled.stdout+compiled.stderr);assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
  const run=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:20000});assert.equal(run.status,mutation==="none"?0:1,run.stdout+run.stderr);
  results.push({profile,mutation,status:run.status,stdout:run.stdout,stderr:run.stderr,sourceSha256:crypto.createHash("sha256").update(source).digest("hex")});
 }
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify({scope:"真实生产map/发布差分及实际carrier类型；外部世界受控，不证明真实GC/并发",timingCollected:false,results},null,2)+"\n");
 console.log(JSON.stringify({work,results}));
};
