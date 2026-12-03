"use strict";
module.exports=function runObjectTokenBoundaryFixture(){
"use strict";
// 继承实际6974夹具全部场景，仅将局部字段篡改等价改成整值构造；旧world逐字保留。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),dir=__dirname;
const originalRaw=fs.readFileSync(path.join(root,"tests/helpers/v8-object-token-index-fixture.cjs"));
const locked=require("./v8-object-token-boundary-source.cjs");assert.equal(locked.sha(originalRaw),locked.baseline.legacyFixtureSha256);
const original=originalRaw.toString("utf8").replace(/\r/g,"");
let body=original.slice(original.indexOf("// 固定真实V8"),original.lastIndexOf("};"));
function swap(a,b){assert.equal(body.split(a).length,2,a.slice(0,100));body=body.replace(a,b);}
swap('const root=path.resolve(__dirname,"../.."),dir=__dirname,source=require("./v8-object-token-index-source.cjs"),take=source.take,page=source.baseline.pageTypes,proposal={before:source.baseline.oracle,after:source.loadNormalized()};',
 'const root=process.cwd(),dir=__dirname,source=require(path.join(root,"tests/helpers/v8-object-token-boundary-source.cjs")),take=source.take,page=source.baseline.pageTypes,proposal={before:source.baseline.oracle,after:source.loadNormalized()};');
swap('#include <memory>','#include <memory>\n#include <optional>\n#include <span>\n#include <type_traits>\n#include "'+path.join(root,'native/jsbradge_runtime/core/jsbradge_call_local_array.h').replace(/\\/g,'/')+'"');
swap('const types=typeMarkers.map(m=>take(s.h,m)+";").join("\\n");','const types=typeMarkers.map(m=>take(s.h,m==="struct V8TypedReceiverTokenSnapshot {"&&s.h.includes("struct V8TypedReceiverTokenSnapshot final {")?"struct V8TypedReceiverTokenSnapshot final {":m)+";").join("\\n");');
swap(' const pair=take(s.a,"bool V8TypedObjectArena::resolve_record_pointer_pair_impl(");',` methods.push(take(s.a,"bool V8TypedObjectArena::owns_record("));
 if(s.h.includes("struct V8TypedReceiverTokenSnapshot final {"))methods.push(take(s.h,"inline V8TypedReceiverTokenSnapshot::V8TypedReceiverTokenSnapshot("));
 const pair=take(s.a,"bool V8TypedObjectArena::resolve_record_pointer_pair_impl(");`);
swap(' const instrument=s=>s.replace(/(  const auto upper = std::upper_bound\\()/g,"  ++directory_searches;\\n$1")', ' const instrument=s=>s.replace(/(^[ \\t]*const auto upper = std::upper_bound\\()/gm,"  ++directory_searches;\\n$1")');
swap(' bool allocate_page();bool owns_record_address(const V8TypedObjectRecord*)const;',' bool allocate_page();bool owns_record_address(const V8TypedObjectRecord*)const;bool owns_record(const V8TypedObjectRecord*,V8TypedCallbackAddressProof* = nullptr)const;');
swap('bool encode_record_locator(const V8TypedObjectRecord*,void*&)const;bool capture_record_locator(void*,V8TypedReceiverTokenSnapshot&)const;', 'bool encode_record_locator(const V8TypedObjectRecord*,void*&${ns==="new_flow"?",const V8TypedCallbackAddressProof* = nullptr":""})const;bool capture_record_locator(void*,${ns==="new_flow"?"uint32_t,":""}V8TypedReceiverTokenSnapshot&)const;');
// 上一替换位于模板表达式的普通字符串内，改为可插值模板字面量。
swap('${newer?"bool encode_record_locator(', '${newer?`bool encode_record_locator(');
swap('uint32_t)const;":""}', 'uint32_t)const;`:""}');
const extras=String.raw`
static std::pair<uint64_t,uint64_t> publication(v8::Isolate*i){
 V8TypedObjectArena a;check(a.allocate_page()&&a.allocate_page());for(size_t n=0;n<512;n++)a.initialize(*a.at(n));
 directory_searches=0;
 for(size_t n=0;n<512;n++){
  V8TypedCallbackAddressProof p;check(a.owns_record(a.at(n),&p));void*first=nullptr,*second=nullptr;
  check(a.encode_record_locator(a.at(n),first@PROOF@));check(a.encode_record_locator(a.at(n),second));check(first==second);
  void*other=nullptr,*oracle=nullptr;
  check(a.encode_record_locator(a.at((n+256)%512),other@PROOF@));check(a.encode_record_locator(a.at((n+256)%512),oracle));check(other==oracle);
 }
 i->SetData(0,nullptr);return {directory_searches,512};
}
`;
// 将独立生产程序送给新token语义适配器；没有改动原继承夹具文件。
swap('const program=common+world("old_flow",versions.before,false)+world("new_flow",versions.after,true)+main;',
 'const program=common+adaptWorld(world("old_flow",versions.before,true),false)+adaptWorld(world("new_flow",versions.after,true),true)+main;');
swap('path.join(root,".generated-checks/v8-object-token-index-")', 'path.join(root,".generated-checks/v8-object-token-boundary-")');
swap('check(old_steps.first==4096&&new_steps.first==1024);','check(old_steps.first==1024&&new_steps.first==1024);\n  new_flow::value_semantics(i);\n  auto op=old_flow::publication(i),np=new_flow::publication(i);check(op.first==2560&&np.first==2048);check(op.second==np.second);');
// 用新的明确负例替代“改只读字段”的坏算法；所有旧场景比较仍在。
const mutantBegin=body.indexOf('for(const [label,marker,from,to]of['),mutantEnd=body.indexOf('\n]){',mutantBegin);
assert.ok(mutantBegin>0&&mutantEnd>mutantBegin);
body=body.slice(0,mutantBegin)+String.raw`for(const [label,marker,from,to]of[
 ["generation","bool snapshot_v8_typed_object_receiver(","(void)arena->capture_record_locator(locator, serial, out);","(void)arena->capture_record_locator(locator, serial, out);if(out.candidate)out=V8TypedReceiverTokenSnapshot(out.arena,out.candidate,out.runtime_epoch,out.candidate->opaque.generation);"],
 ["bounds","bool V8TypedObjectArena::capture_record_locator(","if (page_index >= pages.size()) return false;","if(page_index>=pages.size()){out=Token(const_cast<V8TypedObjectArena*>(this),&pages[0][0],arena_runtime_id,generation,Token::AddressOwned{});return true;}"],
 ["page-owner","bool V8TypedObjectArena::capture_record_locator(","page->owner != this","false"],
 ["page-ordinal","bool V8TypedObjectArena::capture_record_locator(","page->ordinal != page_index","false"],
 ["alignment","bool V8TypedObjectArena::capture_record_locator(","if ((encoded & alignment_mask) != 2 ||","if (false ||"],
 ["epoch","bool V8TypedObjectArena::capture_record_locator(","uint32_t(encoded >> 32) != arena_runtime_id","false"],
 ["raw-proof","bool V8TypedObjectArena::capture_record_locator(","if (!owns_record_address(record)) return false;","if(false)return false;"],
 ["spill-truncate","bool V8TypedObjectArena::encode_record_locator(","constexpr uintptr_t maximum = UINT32_MAX >>","constexpr uintptr_t maximum = UINTPTR_MAX >>"],
 ["public-address","inline V8TypedReceiverTokenSnapshot::V8TypedReceiverTokenSnapshot(","owner->is_owner_thread() && owner->owns_record(record)","owner->is_owner_thread()"],
 ["import-bounds","bool V8TypedObjectArena::prove_wrapper_token_address(","proof_index >= 32","false"]`+body.slice(mutantEnd);
const compileFailures=String.raw`
const compileRejections=[];
for(const [label,statement]of[
 ["arena-field","t.arena=nullptr;"],["candidate-field","t.candidate=nullptr;"],
 ["epoch-field","t.runtime_epoch=0;"],["generation-field","t.generation=0;"],
 ["private-proof","new_flow::V8TypedReceiverTokenSnapshot u(nullptr,nullptr,0,0,new_flow::V8TypedReceiverTokenSnapshot::AddressOwned{});"],
 ["final-type","struct Derived:new_flow::V8TypedReceiverTokenSnapshot{};"]
]){
 const fileBad=path.join(work,"reject-"+label+".cpp");fs.writeFileSync(fileBad,program+"\nvoid rejected(){new_flow::V8TypedReceiverTokenSnapshot t;"+statement+"}\n",{flag:"wx"});
 const ca=args.slice(0,args.indexOf("/Fe:"+exe)).map(a=>a===file?fileBad:a==="/Fo:"+path.join(work,"contract.obj")?"/Fo:"+path.join(work,"reject-"+label+".obj"):a).concat("/c");
 const r=cp.spawnSync(settings.compilerExecutable,ca,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});
 save("compile-reject-"+label+".json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.status,2,label+":"+r.stdout+r.stderr);assert.match(r.stdout,/error C(3892|2248|3246)/);compileRejections.push(label);
}
`;
swap('const report={passed:true,work,',compileFailures+'\nconst report={compileRejections,passed:true,work,');
function adaptWorld(code,newer){
 const extra=extras.replaceAll('@PROOF@',newer?',&p':'');
 let tail=code.slice(0,-3)+extra+'\n}\n';
 if(!newer)return tail;
 const rep=(a,b)=>{assert.equal(tail.split(a).length,2,a);tail=tail.replace(a,b);};
 rep('if(!metadata)return 2;ValidatedV8TypedReceiver out;', 'if(!metadata)return 2;if((reinterpret_cast<uintptr_t>(o->GetAlignedPointerFromInternalField(0))&7)==0)check(t.candidate==nullptr||a.owns_record(t.candidate));ValidatedV8TypedReceiver out;');
 for(const [name,values]of Object.entries({x:{candidate:['nullptr','reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(8))','a.at(301)','a.at(600)'],generation:['0'],runtime_epoch:['0'],arena:['&b']},second:{candidate:['nullptr','reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(8))','a.at(200)','a.at(301)'],generation:['0'],runtime_epoch:['8']}})){
  for(const[field,list]of Object.entries(values))for(const value of list){const terms=['arena','candidate','runtime_epoch','generation'].map(k=>k===field?value:name+'.'+k);rep(name+'.'+field+'='+value+';',name+'=V8TypedReceiverTokenSnapshot('+terms.join(',')+');');}
 }
 rep('auto*owner=x.arena;owner->import(x,p,0);','auto*owner=x.arena;check(x.candidate==nullptr||owner->owns_record(x.candidate));if(owner)owner->import(x,p,0);');
 rep('out.push_back(owner->resolve_record_pointer(', 'out.push_back(owner&&owner->resolve_record_pointer(');
 rep('a.import(t,p,0);a.import(second,p,1);','check(second.candidate==nullptr||a.owns_record(second.candidate));a.import(t,p,0);a.import(second,p,1);');
 rep('t.arena=&b;t.candidate->opaque.arena=&b;t.candidate->opaque.registry=b.registry;', 'auto*raw=t.candidate;raw->opaque.arena=&b;raw->opaque.registry=b.registry;t=V8TypedReceiverTokenSnapshot(&b,raw,t.runtime_epoch,t.generation);');
 // 跨arena原始record仍用于调用；新token不能先置空后再解引用。
 rep('b.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&p,0)', 'b.resolve_record_pointer(raw,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&p,0)');
 const init='V8TypedReceiverTokenSnapshot t;t.arena=&a;t.runtime_epoch=a.runtime_id();t.generation=1;';assert.equal(tail.split(init).length,3);tail=tail.replaceAll(init,'V8TypedReceiverTokenSnapshot t;');
 rep('V8TypedReceiverTokenSnapshot t;t.arena=&a;','V8TypedReceiverTokenSnapshot t;');
 for(const input of ['bad','nullptr','reinterpret_cast<void*>((uintptr_t(a.runtime_id())<<32)|uintptr_t(UINT32_MAX&~7u)|2)','r','payload'])rep('a.capture_record_locator('+input+',t)','a.capture_record_locator('+input+',1,t)');
 rep('(void)a.capture_record_locator(bad,1,t);V8TypedCallbackAddressProof proof;', '(void)a.capture_record_locator(bad,1,t);if(low==0)check(t.candidate==nullptr);V8TypedCallbackAddressProof proof;');
 rep('a.capture_record_locator(p,copy)','a.capture_record_locator(p,1,copy)');
 rep('check(!a.prove_wrapper_token_address(t,&proof,0));','check(a.prove_wrapper_token_address(t,&proof,0));');
 rep('check(a.prove_wrapper_token_address(t,&proof,0)==!spill);','check(a.prove_wrapper_token_address(t,&proof,0));');
 const special=String.raw`
static void value_semantics(v8::Isolate*i){
 static_assert(sizeof(V8TypedReceiverTokenSnapshot)==24);
 static_assert(sizeof(V8TypedCallbackAddressProof)==32);
 static_assert(std::is_trivially_destructible_v<V8TypedReceiverTokenSnapshot>);
 V8TypedObjectArena a,b;check(a.allocate_page()&&b.allocate_page());for(size_t n=0;n<256;n++)a.initialize(*a.at(n));b.initialize(*b.at(0));
 auto o=wrapper(i,a,1);V8TypedReceiverTokenSnapshot t;check(snapshot_v8_typed_object_receiver(&a,o,t));
 t=t;check(t.candidate==a.at(1));t=std::move(t);check(t.candidate==a.at(1));
 V8TypedReceiverTokenSnapshot other(&b,b.at(0),b.runtime_id(),2);t=other;check(t.arena==&b&&t.candidate==b.at(0)&&t.generation==2);t=V8TypedReceiverTokenSnapshot(&a,a.at(2),a.runtime_id(),3);check(t.arena==&a&&t.candidate==a.at(2)&&t.generation==3);check(snapshot_v8_typed_object_receiver(&a,o,t)&&t.candidate==a.at(1)&&t.generation==1);
 std::array<V8TypedReceiverTokenSnapshot,16> values;for(auto&v:values)v=t;std::span<V8TypedReceiverTokenSnapshot> span(values);for(auto&v:span){v=v;check(v.candidate==t.candidate);}
 std::optional<V8TypedReceiverTokenSnapshot> optional;optional=t;optional=t;check(optional->candidate==t.candidate);optional.reset();
 std::vector<V8TypedReceiverTokenSnapshot> vector;for(size_t n=0;n<512;n++)vector.push_back(t);for(auto&v:vector){v=V8TypedReceiverTokenSnapshot();v=t;check(v.candidate==t.candidate);}
 {godot::JsBradgeCallLocalArray<V8TypedReceiverTokenSnapshot,16> local;check(local.initialize(16));for(auto&v:local.span()){v=t;check(v.candidate==t.candidate);}}
 {godot::JsBradgeCallLocalArray<V8TypedReceiverTokenSnapshot,16> local;check(local.initialize(1));local[0]=t;check(local[0].candidate==t.candidate);}
 V8TypedReceiverTokenSnapshot invalid(&a,b.at(0),a.runtime_id(),1);check(invalid.candidate==nullptr);
 invalid=V8TypedReceiverTokenSnapshot(&a,reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(8)),a.runtime_id(),1);check(invalid.candidate==nullptr);
 V8TypedCallbackAddressProof proof;check(!a.prove_wrapper_token_address(t,&proof,32)&&!proof.has(0));check(a.prove_wrapper_token_address(t,&proof,0)&&proof.has(0));
 invalid=V8TypedReceiverTokenSnapshot();check(!a.capture_record_locator(reinterpret_cast<void*>(uintptr_t(8)),1,invalid)&&invalid.candidate==nullptr);
 const auto locator=a.payload(a.at(0));std::swap(a.pages[0],b.pages[0]);check(!a.capture_record_locator(locator,1,invalid));std::swap(a.pages[0],b.pages[0]);check(a.allocate_page());std::swap(a.pages[0],a.pages[1]);check(!a.capture_record_locator(locator,1,invalid));std::swap(a.pages[0],a.pages[1]);
 std::thread wrong([&]{V8TypedReceiverTokenSnapshot x(&a,a.at(0),a.runtime_id(),1);check(x.candidate==nullptr);check(!a.capture_record_locator(locator,1,x));});wrong.join();
 try{throw t;}catch(V8TypedReceiverTokenSnapshot v){check(v.candidate==t.candidate);v=t;check(v.candidate==t.candidate);}
 i->SetData(0,nullptr);
}
`;
 tail=tail.slice(0,-3)+special+'\n}\n';return tail;
}
// 只执行新生成的隔离驱动；require.resolve仍指向原工程依赖。
new Function("require","__dirname","adaptWorld",body)(require,dir,adaptWorld);

};
