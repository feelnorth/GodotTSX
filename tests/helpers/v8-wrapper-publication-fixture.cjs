"use strict";
// 编译真实旧/新生产函数；V8 Global、Ref 序列和压力是受控替身。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runFixture(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8"),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
 const header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),current=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),old=read("tests/fixtures/v8-wrapper-publication-baseline.cpp");
 assert.equal(sha(old),"2e5bb0715c1672bc7d40b595456506cf5fa59a00831f27ebdb85d1763b92d2bf");
 function take(s,n){const m=s.match(new RegExp("^bool V8TypedObjectArena::"+n+"\\([^]*?^\\}","mu"));assert.ok(m,n);return m[0];}
 const proof=header.match(/^class V8TypedCallbackAddressProof \{[^]*?^\};/mu)[0];
 function version(source,ns,isNew){
  const common=["owns_record_address","owns_record","bind_wrapper","keep_wrapper_strong"].map(n=>take(source,n));
  const speed=[take(source,"retain_new_js_owned_node_for_js_turn")];if(isNew)speed.push(take(source,"prove_callback_record_address"));
  const declarations=f=>f.slice(0,f.indexOf("{")).replace("V8TypedObjectArena::","").trim()+";";
  return `namespace ${ns} {\n`+String.raw`
namespace v8 { struct Isolate {}; struct Object {}; template<class T> struct Local { T *pointer=nullptr; bool IsEmpty()const{return pointer==nullptr;} }; }
class V8TypedObjectArena;
enum class V8TypedObjectOwnership { ENGINE_OWNED_OBJECT, JS_OWNED_OBJECT, REF_COUNTED_OBJECT, NAMESPACE_OBJECT };
struct Global {
 bool empty=true,weak=false; int resets=0,clears=0;
 bool IsEmpty()const{return empty;} bool IsWeak()const{return weak;}
 void Reset(v8::Isolate*,v8::Local<v8::Object> value){empty=value.IsEmpty();weak=false;++resets;}
 void ClearWeak(){weak=false;++clears;}
};
struct V8TypedObjectRecord {
 struct { V8TypedObjectArena *arena=nullptr; uint32_t runtime_id=3,generation=7; } opaque;
 Global js_object; bool active=true,awaiting_gc_release=true,finalization_complete=false;
 bool js_created=true,node_compatible=true,node_attached=false,ref_external_reference=false;
 std::atomic<bool> native_destroyed{false};std::atomic<uint64_t> ref_transition_published{0};uint64_t ref_transition_consumed_count=0;
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;
 bool node_state_journal_queued=false,node_state_journal_pinned=false;
 V8TypedObjectRecord *node_state_journal_previous=nullptr,*node_state_journal_next=nullptr;
 uint32_t node_state_journal_runtime_id=0,node_state_journal_generation=0;
};
#if GODOTTSX_NATIVE_CALL_SPEED
${proof}
#endif
class V8TypedObjectArena {
public:
 struct RecordAddressRange { uintptr_t start=0,end=0;size_t slot_count=0; };
 std::vector<RecordAddressRange> record_address_ranges;
 bool owner=true,disposed=false,turn=true,retire_reclaims=false;v8::Isolate storage,*isolate=&storage;
 static constexpr size_t GODOTTSX_NODE_STATE_JOURNAL_MAX=64;
 V8TypedObjectRecord *node_state_journal_head=nullptr;size_t node_state_journal_count=0;
 uint64_t wrapper_bind_count=0,node_state_journal_fallback_count=0,node_state_journal_enqueue_count=0,node_state_journal_newborn_enqueue_count=0;
 mutable uint64_t callback_address_first_lookup_count=0,callback_address_reuse_count=0;
 int pressure_calls=0;
 bool is_owner_thread()const{return owner;}
 bool js_turn_journal_active()const{return owner&&!disposed&&turn;}
 static uint64_t ref_transition_count(uint64_t v){return v>>1;}
 void retire_attached_node_journal_entries_on_pressure(){++pressure_calls;if(retire_reclaims)node_state_journal_count=0;}
 ${common.map(declarations).join("\n")}
#if GODOTTSX_NATIVE_CALL_SPEED
 ${speed.map(declarations).join("\n")}
#endif
};
${common.join("\n")}
#if GODOTTSX_NATIVE_CALL_SPEED
${speed.join("\n")}
#endif
struct Result {
 bool member=false,bound=false,strong=false,retained=false,weak=false,empty=true,awaiting=false,queued=false,pinned=false;
 int resets=0,clears=0,pressure=0;uint32_t journal_epoch=0,journal_generation=0;size_t journal_count=0;
 uint64_t binds=0,enqueues=0,fallbacks=0,first=0,reuses=0;
 bool same(const Result &v)const{return std::tie(member,bound,strong,retained,weak,empty,awaiting,queued,pinned,resets,clears,pressure,journal_epoch,journal_generation,journal_count,binds,enqueues,fallbacks)==std::tie(v.member,v.bound,v.strong,v.retained,v.weak,v.empty,v.awaiting,v.queued,v.pinned,v.resets,v.clears,v.pressure,v.journal_epoch,v.journal_generation,v.journal_count,v.binds,v.enqueues,v.fallbacks);}
};
Result exercise(int kind,bool qualified){
 V8TypedObjectArena arena,foreign;std::array<V8TypedObjectRecord,2> records;auto *record=&records[0];record->opaque.arena=&arena;
 const auto start=reinterpret_cast<uintptr_t>(records.data());arena.record_address_ranges={{start,start+sizeof(records),2}};
 v8::Object object;v8::Local<v8::Object> wrapper{&object};
 if(kind==1)record=nullptr;
 if(kind==2)record=reinterpret_cast<V8TypedObjectRecord*>(start+1);
 if(kind==3)record=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(0x300));
 if(kind==4)wrapper.pointer=nullptr;
 if(kind==5)records[0].js_object.empty=false;
 if(kind==6)arena.owner=false;
 if(kind==7)arena.disposed=true;
 if(kind==8)records[0].active=false;
 if(kind==9)records[0].native_destroyed=true;
 if(kind==10)records[0].finalization_complete=true;
 if(kind==11)arena.turn=false;
 if(kind==12)records[0].js_created=false;
 if(kind==13)records[0].node_compatible=false;
 if(kind==14)records[0].opaque.runtime_id=0;
 if(kind==15)records[0].opaque.generation=0;
 if(kind==16)records[0].opaque.arena=&foreign;
 if(kind==17){records[0].node_state_journal_queued=true;records[0].node_state_journal_pinned=true;}
 if(kind==18)records[0].node_state_journal_queued=true;
 if(kind==19)arena.node_state_journal_count=64;
 if(kind==20){arena.node_state_journal_count=64;arena.retire_reclaims=true;}
 if(kind==21)records[0].node_attached=true;
 if(kind==22)records[0].ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
 if(kind>=23&&kind<=25){records[0].ownership=V8TypedObjectOwnership::REF_COUNTED_OBJECT;if(kind==24)records[0].ref_external_reference=true;if(kind==25)records[0].ref_transition_published=2;}
 if(kind==26)records[0].ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;
#if GODOTTSX_NATIVE_CALL_SPEED
 V8TypedCallbackAddressProof proof;
#endif
 Result out;out.member=arena.owns_record(record${isNew?"\n#if GODOTTSX_NATIVE_CALL_SPEED\n,qualified?&proof:nullptr\n#endif\n":""});
 if(out.member){
  if(kind==27){for(int i=0;i<600;i++)arena.record_address_ranges.reserve(arena.record_address_ranges.capacity()+1);}
  if(kind==28)records[0].opaque.generation++;
  if(kind==29)records[0].native_destroyed=true;
  out.bound=arena.bind_wrapper(record,wrapper${isNew?"\n#if GODOTTSX_NATIVE_CALL_SPEED\n,qualified?&proof:nullptr\n#endif\n":""});
  if(out.bound){
   if(kind==30)records[0].active=false;
   if(kind==31)records[0].native_destroyed=true;
   if(kind==32)records[0].finalization_complete=true;
   if(kind==33){records[0].ownership=V8TypedObjectOwnership::REF_COUNTED_OBJECT;records[0].ref_transition_published=2;}
   if(kind==34)records[0].opaque.generation++;
   if(kind==35)arena.disposed=true;
   if(kind==36)arena.owner=false;
   if(kind==37)records[0].js_object.weak=true;
   if(kind==38)records[0].js_object.empty=true;
   out.strong=arena.keep_wrapper_strong(record${isNew?"\n#if GODOTTSX_NATIVE_CALL_SPEED\n,qualified?&proof:nullptr\n#endif\n":""});
   if(!out.strong){
#if GODOTTSX_NATIVE_CALL_SPEED
    out.retained=arena.retain_new_js_owned_node_for_js_turn(record${isNew?",qualified?&proof:nullptr":""});
#endif
    // Controlled wrapper weak-state continuation; actual V8 SetWeak is tested by the real DLL suite.
    if(!out.retained)records[0].js_object.weak=true;
   }
  }
 }
 const auto &r=records[0];out.weak=r.js_object.weak;out.empty=r.js_object.empty;out.awaiting=r.awaiting_gc_release;out.resets=r.js_object.resets;out.clears=r.js_object.clears;
 out.queued=r.node_state_journal_queued;out.pinned=r.node_state_journal_pinned;out.journal_epoch=r.node_state_journal_runtime_id;out.journal_generation=r.node_state_journal_generation;out.journal_count=arena.node_state_journal_count;out.pressure=arena.pressure_calls;
 out.binds=arena.wrapper_bind_count;out.enqueues=arena.node_state_journal_enqueue_count;out.fallbacks=arena.node_state_journal_fallback_count;out.first=arena.callback_address_first_lookup_count;out.reuses=arena.callback_address_reuse_count;
 return out;
}
}
`; }
 const code="#include <algorithm>\n#include <array>\n#include <atomic>\n#include <cassert>\n#include <cstdint>\n#include <cstdio>\n#include <tuple>\n#include <vector>\n"+version(old,"old_flow",false)+version(current,"new_flow",true)+String.raw`
int main(){int checks=0;for(int kind=0;kind<39;kind++){for(bool qualified:{false,true}){const auto a=old_flow::exercise(kind,qualified);const auto b=new_flow::exercise(kind,qualified);
 assert(std::tie(a.member,a.bound,a.strong,a.retained,a.weak,a.empty,a.awaiting,a.queued,a.pinned,a.resets,a.clears,a.pressure,a.journal_epoch,a.journal_generation,a.journal_count,a.binds,a.enqueues,a.fallbacks)==std::tie(b.member,b.bound,b.strong,b.retained,b.weak,b.empty,b.awaiting,b.queued,b.pinned,b.resets,b.clears,b.pressure,b.journal_epoch,b.journal_generation,b.journal_count,b.binds,b.enqueues,b.fallbacks));++checks;
#if GODOTTSX_NATIVE_CALL_SPEED
 if(kind==0&&qualified){assert(b.first==1&&b.reuses==3);++checks;}
 if(kind==0&&!qualified){assert(b.first==0&&b.reuses==0);++checks;}
#else
 assert(b.first==0&&b.reuses==0);
#endif
}}std::printf("wrapper publication: %d controlled comparisons/checks; no timing\n",checks);}
`;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-wrapper-publication-")),settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/u,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const file=path.join(work,"contract.cpp");fs.writeFileSync(file,code,{flag:"wx"});const results=[];
 for(const speed of [0,1]){const exe=path.join(work,"contract-"+speed+".exe"),args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED="+speed,"/DGODOTTSX_ENABLE_TEST_PROBES=1",file,"/Fo:"+path.join(work,"contract-"+speed+".obj"),"/Fe:"+exe];
  const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});fs.writeFileSync(path.join(work,"compile-"+speed+".json"),JSON.stringify(build,null,2));assert.equal(build.status,0,build.stdout+build.stderr);
  const run=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:10000});fs.writeFileSync(path.join(work,"run-"+speed+".json"),JSON.stringify(run,null,2));assert.equal(run.status,0,run.stdout+run.stderr);results.push({speed,status:run.status,stdout:run.stdout});
 }
 const report={work,sourceSha256:sha(current),baselineSha256:sha(old),programSha256:sha(code),casesPerProfile:39,comparisonsPerProfile:78,results,runtimeLaunched:false,timingCollected:false,limitations:"Actual production range/bind/root/newborn functions; controlled Global/pressure/Ref count/context. Manual invalidation/generation is not live ABA/GC/thread proof. Actual V8 token, Host, rollback and Weak behavior require DLL tests."};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report));return report;
};
if(require.main===module)module.exports();
