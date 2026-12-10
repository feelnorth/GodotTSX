"use strict";
// 两份真实生产 resolver 的受控差分，不启动 V8/Host，不采集耗时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runAddressProofFixture(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const current="native/godottsx_runtime/backends/v8/",header=read(current+"v8_typed_object_arena.h");
 function take(s,name){const m=s.match(new RegExp("^(?:bool|void \\*) V8TypedObjectArena::"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];}
 const names=["record_context_valid","owns_record_address","resolve_record_pointer_fields","resolve_record_pointer","resolve_record_pointer_pair","resolve_record_pointer_after_callback_validation","resolve_pinned_record_after_callback_validation","receiver_turn_pin_valid"];
 const versions=[read("tests/fixtures/v8-callback-address-proof-baseline.cpp"),read(current+"v8_typed_object_arena.cpp")];
 const token=header.match(/^struct V8TypedReceiverTokenSnapshot \{[^]*?^\};/mu)[0],receiver=header.match(/^struct ValidatedV8TypedReceiver \{[^]*?^\};/mu)[0],role=header.match(/^enum class V8TypedResolveRole[^]*?^\};/mu)[0];
 const proof=header.match(/^class V8TypedCallbackAddressProof \{[^]*?^\};/mu)?.[0]||"class V8TypedCallbackAddressProof {};";
 const pairContext=header.match(/^enum class V8TypedPairContext[^]*?^\};/mu)[0];
 const disposition=header.match(/^struct V8TypedCallPinDisposition \{[^]*?^\};/mu)?.[0]||"struct V8TypedCallPinDisposition {};";
 function code(s,ns){const hasProof=s.includes("V8TypedObjectArena::prove_callback_record_address(");const split = s.includes("V8TypedObjectArena::resolve_record_pointer_pair_impl(");
  const functions=names.filter(n=>!split || !["resolve_record_pointer_fields","resolve_record_pointer_pair"].includes(n)).map(n=>take(s,n));if(hasProof)functions.push(take(s,"prove_callback_record_address"));
  if(s.includes("V8TypedObjectArena::turn_pin_matches_admitted_record("))functions.push(take(s,"turn_pin_matches_admitted_record"));
  const declarations=functions.map(f=>f.slice(0,f.indexOf("{")).replace("V8TypedObjectArena::","").trim().replace(/V8TypedCallPinDisposition \*pin_disposition\b/u,"V8TypedCallPinDisposition *pin_disposition = nullptr").replace(/bool \*out_turn_pinned\b/u,"bool *out_turn_pinned = nullptr")+";").join("\n");
  const extraDefinitions = [], extraDeclarations = [];
  if (split) {
    const fields = "resolve_record_pointer_fields_to", pair = "resolve_record_pointer_pair_impl";
    for (const name of [fields, pair, "resolve_record_pointer_pair"]) {
      const signature = header.match(new RegExp("^  bool " + name + "\\([^]*?\\) const;", "mu"));
      assert.ok(signature, name);
      extraDeclarations.push((name === pair ? "template <bool ProjectOutput>\n" : "") + signature[0]);
    }
    const inlineFields = header.match(/^  bool resolve_record_pointer_fields\([^]*?^  \}/mu);
    assert.ok(inlineFields);
    extraDeclarations.push(inlineFields[0]);
    extraDefinitions.push("#if GODOTTSX_NATIVE_CALL_SPEED\n" + take(s, fields));
    extraDefinitions.push("#if GODOTTSX_NATIVE_CALL_SPEED\ntemplate <bool ProjectOutput>\n" + take(s, pair));
    const wrapper = s.indexOf("bool V8TypedObjectArena::resolve_record_pointer_pair(", s.indexOf(take(s, pair)) + take(s, pair).length);
    assert.ok(wrapper >= 0);
    extraDefinitions.push(take(s.slice(wrapper), "resolve_record_pointer_pair"));
  }
  return `namespace ${ns} {\n`+String.raw`
class Object; class GodotTSXTypedBindingRegistry; class V8TypedObjectArena; struct V8TypedObjectRecord;
using GodotTSXEngineObjectV1=void *;
constexpr uint32_t kV8TypedReceiverTokenMaxValue=UINT32_MAX;
${token}
${receiver}
${role}
enum class V8TypedObjectOwnership { NAMESPACE_OBJECT, ENGINE_OWNED_OBJECT };
struct V8TypedObjectRecord { struct { V8TypedObjectArena *arena=nullptr; GodotTSXTypedBindingRegistry *registry=nullptr; uint32_t runtime_id=3,generation=7,class_id=10; V8TypedObjectRecord *owner_record=nullptr; Object *native_ptr=nullptr; void *engine_object_ptr=nullptr; } opaque;
 bool active=true,finalization_complete=false,receiver_turn_pin_queued=false; std::atomic<bool> native_destroyed{false}; uint32_t receiver_turn_pin_runtime_id=3,receiver_turn_pin_generation=7;
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
};
${hasProof?proof:"class V8TypedCallbackAddressProof {};"}
${disposition}
${pairContext}
class V8TypedObjectArena {
public:
 bool owner=true,disposed=false,runtime_epoch_exhausted=false,generation_exhausted=false; uint32_t arena_runtime_id=3;
 uint32_t js_turn_depth=1;
 GodotTSXTypedBindingRegistry *registry=reinterpret_cast<GodotTSXTypedBindingRegistry *>(uintptr_t(0x1000));
 enum class RecordValidationStage { FULL,CALLBACK_VALIDATED,TOKEN_VALIDATED };
 struct RecordPageStorage {};
 static constexpr size_t kRecordsPerPage=2;
 struct RecordAddressRange { uintptr_t start=0,end=0; size_t slot_count=0; const RecordPageStorage *page=nullptr; };
 std::vector<RecordAddressRange> record_address_ranges;
 bool is_owner_thread() const { return owner; }
 bool js_turn_journal_active() const { return owner&&!disposed; }
 ${extraDeclarations.join("\n")}
 ${declarations}
};
${extraDefinitions.join("\n")}
${functions.join("\n")}
struct Result { bool pin=false,full=false,pair=false,post=false; uint32_t class_id=0,argument_class=0; bool output_empty=false; };
Result exercise(int kind) {
 V8TypedObjectArena arena,foreign;
 std::array<V8TypedObjectRecord,4> records;
 for(auto &r:records){r.opaque.arena=&arena;r.opaque.registry=arena.registry;r.opaque.owner_record=&r;r.opaque.engine_object_ptr=&r;}
 const auto begin=reinterpret_cast<uintptr_t>(records.data()),mid=reinterpret_cast<uintptr_t>(&records[2]);
 arena.record_address_ranges={{begin,mid,2},{mid,begin+sizeof(records),2}};
 auto *r=&records[0],*a=&records[(kind==2)?2:1];
 V8TypedReceiverTokenSnapshot token{&arena,r,3,7}; uint32_t ag=7;
 if(kind==1)r->receiver_turn_pin_queued=true;
 if(kind==3)r=nullptr;
 if(kind==4)r=reinterpret_cast<V8TypedObjectRecord*>(begin+1);
 if(kind==5)r=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(0x300));
 token.candidate=r;
 if(kind==6)token.generation++;
 if(kind==7)token.runtime_epoch++;
 if(kind==8)records[0].native_destroyed=true;
 if(kind==9)records[0].active=false;
 if(kind==10)records[0].opaque.registry=foreign.registry=nullptr;
 if(kind==11)records[0].opaque.owner_record=nullptr;
 if(kind==12)records[0].opaque.class_id=0;
 if(kind==13)records[0].opaque.engine_object_ptr=nullptr;
 if(kind==14)arena.owner=false;
 if(kind==15)arena.disposed=true;
 if(kind==16)arena.generation_exhausted=true;
 if(kind==17)ag++;
 if(kind==18)a->native_destroyed=true;
 if(kind==19)a=reinterpret_cast<V8TypedObjectRecord*>(mid+1);
 if(kind==20){records[0].ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;records[0].opaque.class_id=0;records[0].opaque.engine_object_ptr=nullptr;}
 if(kind==21)records[0].opaque.arena=&foreign;
 if(kind==22)token.generation=0;
 if(kind==23)arena.runtime_epoch_exhausted=true;
 V8TypedCallbackAddressProof address_proof; ValidatedV8TypedReceiver out,argument;
 Result result;
 result.pin=arena.resolve_pinned_record_after_callback_validation(token,r,out,V8TypedResolveRole::RECEIVER${hasProof?", &address_proof, 0":""});
 result.full=arena.resolve_record_pointer(r,token.runtime_epoch,token.generation,out,V8TypedResolveRole::RECEIVER${hasProof?", &address_proof, 0":""});
 result.pair=arena.resolve_record_pointer_pair(r,token.runtime_epoch,token.generation,V8TypedResolveRole::RECEIVER,out,a,3,ag,V8TypedResolveRole::OBJECT_ARGUMENT,argument${hasProof?", &address_proof":""});
 result.output_empty=out.record==nullptr&&argument.record==nullptr;
 result.class_id=out.class_id;result.argument_class=argument.class_id;
 // Simulated native->JS invalidation after address admission: same allocated
 // page, but the old generation must NOT be accepted after recycling.
 if(kind==0)records[0].opaque.generation++;
 if(kind==1)records[0].native_destroyed=true;
 // Index vector relocation is allowed; an address proof never stores its iterator.
 for(int i=0;i<600;i++)arena.record_address_ranges.reserve(arena.record_address_ranges.capacity()+1);
 result.post=arena.resolve_record_pointer_after_callback_validation(r,token.runtime_epoch,token.generation,out${hasProof?", &address_proof, 0":""});
 return result;
}
}
`; }
 const program=`#include <algorithm>\n#include <array>\n#include <atomic>\n#include <cassert>\n#include <cstdint>\n#include <cstdio>\n#include <vector>\n`+code(versions[0],"old_flow")+code(versions[1],"new_flow")+String.raw`
int main(){for(int kind=0;kind<24;kind++){auto a=old_flow::exercise(kind);auto b=new_flow::exercise(kind);
 assert(a.pin==b.pin&&a.full==b.full&&a.pair==b.pair&&a.post==b.post&&a.output_empty==b.output_empty&&a.class_id==b.class_id&&a.argument_class==b.argument_class);
}std::printf("callback address proof: 24 old-production differential cases; no timing, controlled arena\n");}
`;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-callback-address-proof-"));
 const {compileFlags} = require("./windows-v8-fixture-sdk.cjs").windowsV8FixtureSdk(root);
 const {compiler, env} = require("./msvc-fixture-environment.cjs").resolveMsvcCompiler();
 const file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
 const args=["/nologo",...compileFlags,"/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED=1","/DGODOTTSX_ENABLE_TEST_PROBES=0",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const build=cp.spawnSync(compiler,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({status:build.status,stdout:build.stdout,stderr:build.stderr},null,2));assert.equal(build.status,0,build.stdout+build.stderr);
 const run=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:10000});fs.writeFileSync(path.join(work,"run.json"),JSON.stringify(run,null,2));assert.equal(run.status,0,run.stdout+run.stderr);
 const report={work,sourceSha256:sha(versions[1]),baselineSha256:sha(versions[0]),programSha256:sha(program),cases:24,runtimeLaunched:false,timingCollected:false,run:{status:run.status,stdout:run.stdout},limitations:"Actual production address/context/full/pair/pin-admission/final-check bodies; controlled records and context. No live V8/GC/Host/native free/thread. Pin publication and cleanup are NOT modeled."};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report));return report;
};
if(require.main===module)module.exports();
