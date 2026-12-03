"use strict";
// 完整生产完成算法差分；外部Arena/Host受控，不冒充真实GC并发或性能。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
module.exports=function run({beforeSource,afterSource,out,badAlgorithm=null}={}){
 assert.ok(beforeSource&&afterSource&&out);let after=afterSource;
 const replace=(a,b)=>{assert.equal(after.split(a).length,2,a.slice(0,90));after=after.replace(a,b);};
 if(badAlgorithm==="restore-unary-ledger")replace("  if (argument_count == 1) {","  if (false) {");
 if(badAlgorithm==="lost-alias")replace("argument.candidate == completed_record) return true;","false) return true;");
 if(badAlgorithm==="lost-argument")replace("    return complete_v8_object_token_after_native_call(\n        argument_tokens[0], false, 1, state);","    return true;");
 if(badAlgorithm==="lost-receiver")replace("    if (require_receiver_completion) {","    if (false) {");
 if(badAlgorithm==="wrong-proof")replace("argument_tokens[0], false, 1, state);","argument_tokens[0], false, 0, state);");
 if(badAlgorithm==="lost-session")replace("!receiver_token.arena->registered_method_callback_epoch_valid(\n             receiver_token.runtime_epoch)","false");
 if(badAlgorithm==="multi-dedup")replace("visited_records[index] == token.candidate","false");
 const prelude=String.raw`
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <utility>
#include <vector>
#define _NO_INLINE_ __declspec(noinline)
struct Config{int count,pattern,action,mode,fail;};
struct Call{int op,arena,record;uint32_t epoch,generation,index;bool operator==(const Call&)const=default;};
struct Result{bool ok;int ledger;std::vector<Call>calls;};
static int cases=0;static Config current{};static int currentOwned=0;
void check(bool v,const char*name){if(!v){std::fprintf(stderr,"failed %s case=%d count=%d pattern=%d action=%d mode=%d fail=%d owned=%d\n",name,cases,current.count,current.pattern,current.action,current.mode,current.fail,currentOwned);std::exit(41);}}
`;
 function world(name,body){const array="  V8TypedObjectArena *visited_arenas[JSBRADGE_TYPED_MAX_ARGS + 1];";assert.equal(body.split(array).length,2);body=body.replace(array,"  ++world->ledger;\n"+array);return String.raw`
namespace ${name}{
constexpr int JSBRADGE_TYPED_MAX_ARGS=16;
struct V8TypedObjectArena;
struct V8TypedObjectRecord{int id,owner;uint32_t generation=7;bool active=true,dead=false;};
struct V8TypedReceiverTokenSnapshot{V8TypedObjectArena*arena=nullptr;V8TypedObjectRecord*candidate=nullptr;uint32_t runtime_epoch=3,generation=7;};
struct ValidatedV8TypedReceiver{V8TypedObjectRecord*record=nullptr;};
struct V8TypedCallbackAddressProof{uint32_t mask=0;bool has(uint32_t i)const{return(mask&(1u<<i))!=0;}};
struct V8FusedPostCallContext{};
struct World;
static World*world=nullptr;
struct V8TypedObjectArena{
 int id;bool owner=true,disposed=false;
 bool registered_method_callback_epoch_valid(uint32_t e);
 void note_node_token_validation_after_callback();
 bool receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*);
 bool invocation_lease_valid(V8TypedObjectRecord*r,uint32_t e,uint32_t g);
 bool resolve_record_pointer_after_callback_validation(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&o,V8TypedCallbackAddressProof*,uint32_t i);
 bool js_turn_journal_active()const;
 bool mark_js_owned_node_state_dirty_after_validated_call(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*,V8TypedCallbackAddressProof*,uint32_t i);
 bool refresh_js_owned_node_state_after_validated_call(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*);
 bool refresh_js_owned_node_state(const V8TypedReceiverTokenSnapshot&t);
 bool valid(const V8TypedReceiverTokenSnapshot&t)const{return owner&&!disposed&&t.arena==this&&t.runtime_epoch==3&&t.generation&&t.candidate&&t.candidate->owner==id&&t.candidate->generation==t.generation&&t.candidate->active&&!t.candidate->dead;}
};
struct World{
 Config config;V8TypedObjectArena arenas[2]{{0},{1}};V8TypedObjectRecord records[4]{{0,0},{1,0},{2,0},{3,1}};
 V8TypedReceiverTokenSnapshot receiver;std::array<V8TypedReceiverTokenSnapshot,17>arguments;V8TypedCallbackAddressProof proof;V8FusedPostCallContext fused;
 std::vector<Call>calls;int ledger=0;bool mutated=false;
 explicit World(Config c):config(c){receiver={&arenas[0],&records[0],3,7};for(int i=0;i<17;++i){arguments[i]={&arenas[0],&records[1+i%2],3,7};if(c.pattern==1)arguments[i].candidate=&records[0];if(c.pattern==2){arguments[i].candidate=&records[1];arguments[i].generation=7+(i%2);}if(c.pattern==3){arguments[i].arena=&arenas[i%2];arguments[i].candidate=&records[1];}if(c.pattern==4&&i==0)arguments[i].candidate=nullptr;if(c.pattern==5&&i==1)arguments[i].arena=nullptr;if(c.pattern==6&&i==0)arguments[i].runtime_epoch=4;if(c.pattern==7){arguments[i].candidate=&records[1];if(i)arguments[i].generation=8;}}
 if(c.pattern==8)receiver.arena=nullptr;if(c.pattern==9)receiver.generation=8;if(c.pattern==10)records[0].dead=true;if(c.pattern==11)arenas[0].disposed=true;if(c.pattern==12)receiver.runtime_epoch=4;if(c.pattern==13)arenas[0].owner=false;proof.mask=(c.mode&4)?UINT32_MAX:0;calls.reserve(96);}
 bool observe(int op,const V8TypedReceiverTokenSnapshot&t,uint32_t i){const int step=int(calls.size());calls.push_back({op,t.arena?t.arena->id:-1,t.candidate?t.candidate->id:-1,t.runtime_epoch,t.generation,i});if(!mutated&&config.action){mutated=true;switch(config.action){case 1:arguments[0].candidate=nullptr;break;case 2:arguments[0]=receiver;break;case 3:receiver.generation=8;break;case 4:if(config.count>1)arguments[1]=receiver;break;case 5:arenas[0].disposed=true;break;case 6:if(t.candidate)t.candidate->dead=true;break;case 7:if(t.candidate)++t.candidate->generation;break;case 8:receiver.candidate=&records[2];break;case 9:std::swap(arguments[0],arguments[1]);break;}}
 return step!=config.fail;}
};
bool V8TypedObjectArena::registered_method_callback_epoch_valid(uint32_t e){const bool observed=world->observe(1,{this,nullptr,e,0},0);return observed&&owner&&!disposed&&e==3;}
void V8TypedObjectArena::note_node_token_validation_after_callback(){(void)world->observe(2,{this,nullptr,0,0},0);}
bool V8TypedObjectArena::receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*){return world->observe(3,t,0)&&valid(t);}
bool V8TypedObjectArena::invocation_lease_valid(V8TypedObjectRecord*r,uint32_t e,uint32_t g){const V8TypedReceiverTokenSnapshot t{this,r,e,g};return world->observe(4,t,0)&&valid(t);}
bool V8TypedObjectArena::resolve_record_pointer_after_callback_validation(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&o,V8TypedCallbackAddressProof*,uint32_t i){const V8TypedReceiverTokenSnapshot t{this,r,e,g};o.record=r;return world->observe(5,t,i)&&valid(t);}
bool V8TypedObjectArena::js_turn_journal_active()const{return owner&&!disposed&&(world->config.mode&1);}
bool V8TypedObjectArena::mark_js_owned_node_state_dirty_after_validated_call(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*,V8TypedCallbackAddressProof*,uint32_t i){return world->observe(6,t,i)&&valid(t)&&(world->config.mode&1);}
bool V8TypedObjectArena::refresh_js_owned_node_state_after_validated_call(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*){return world->observe(8,t,0)&&valid(t);}
bool V8TypedObjectArena::refresh_js_owned_node_state(const V8TypedReceiverTokenSnapshot&t){return world->observe(9,t,0)&&valid(t);}
bool refresh_v8_fused_post_call_target(const V8TypedReceiverTokenSnapshot&t,V8FusedPostCallContext*){return world->observe(7,t,0)&&t.arena->valid(t)&&(world->config.mode&2);}
${body}
template<bool V,bool O>Result run(Config c){World value(c);world=&value;bool ok=refresh_v8_typed_node_tokens_after_native_call<V,O>(value.receiver,(c.mode&32)?nullptr:value.arguments.data(),c.count,&value.records[0],bool(c.mode&16),(c.mode&2)?&value.fused:nullptr,bool(c.mode&8),(c.mode&64)?nullptr:&value.proof);return{ok,value.ledger,std::move(value.calls)};}
}
`;}
 const driver=String.raw`
template<bool V,bool O>void one(Config c){current=c;currentOwned=O;++cases;auto a=before_flow::run<V,O>(c),b=after_flow::run<V,O>(c);check(a.ok==b.ok,"return");check(a.calls==b.calls,"ordered external effects/tuple/role/proof");if(c.count<=1)check(b.ledger==0,"unary must not create multi ledger");else check(a.ledger==b.ledger,"multi original ledger");}
int main(){for(int n=-1;n<=17;++n)for(int p=0;p<14;++p)for(int action=0;action<=9;++action)for(int mode:{0,1,2,4,8,16,31,32,64,95})for(int fail:{-1,0,1,3}){Config c{n,p,action,mode,fail};one<false,false>(c);one<false,true>(c);one<true,false>(c);one<true,true>(c);}std::printf("{\"passed\":true,\"cases\":%d,\"wholeProductionCompletionAlgorithms\":2}\n",cases);}
`;
 const program=prelude+world("before_flow",beforeSource)+world("after_flow",after)+driver,work=path.resolve(out);fs.mkdirSync(work,{recursive:true});
 const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;++i)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const i=line.indexOf("=");if(i>0)env[line.slice(0,i)]=line.slice(i+1);}
 const file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const build=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:work,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:8*1048576});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2)+"\n",{flag:"wx"});assert.equal(build.status,0,build.stdout+build.stderr);
 const result=cp.spawnSync(exe,[],{env,cwd:work,windowsHide:true,encoding:"utf8",timeout:15000,maxBuffer:2*1048576});fs.writeFileSync(path.join(work,"execution.json"),JSON.stringify({status:result.status,stdout:result.stdout,stderr:result.stderr},null,2)+"\n",{flag:"wx"});
 let report;if(badAlgorithm){assert.equal(result.status,41,"必须编译成功后由oracle拒绝");report={passed:true,badAlgorithm,expectedExitCode:41,execution:result.stderr};}else{assert.equal(result.status,0,result.stdout+result.stderr);report=JSON.parse(result.stdout);}
 report={...report,beforeSha256:sha(beforeSource),afterSha256:sha(after),programSha256:sha(program),externalWorldControlled:true,runtimeLaunched:false,timingCollected:false,newFormalRuns:0};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(report));return report;
};
