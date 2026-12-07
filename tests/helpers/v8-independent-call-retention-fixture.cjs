"use strict";
// 实际8c7e/新callback及完成/lease正文；旧oracle文件冻结，独立新oracle。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),Module=require("node:module"),root=path.resolve(__dirname,"../.."),{take}=require("./v8-indexed-callback-source.cjs"),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
module.exports=function run(options={}){
 let{bindingBefore,bindingAfter,headerSource,out,badAlgorithm=null}=options;if(!bindingAfter){const s=require("./v8-independent-call-retention-source.cjs");bindingAfter=s.load();bindingBefore=s.restore(bindingAfter,"v8_typed_bindings.cpp");headerSource=fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),"utf8");}
 bindingBefore=bindingBefore.replace(/\r/g,"");bindingAfter=bindingAfter.replace(/\r/g,"");headerSource=headerSource.replace(/\r/g,"");
 let beforeSource=take(bindingBefore,"_NO_INLINE_ void v8_signature_native_method_call_impl("),afterSource=take(bindingAfter,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
 if(badAlgorithm==="restore-lease")afterSource=beforeSource;
 if(badAlgorithm==="lost-alias")afterSource=afterSource.replace("argument.object_token.candidate == receiver_token.candidate) return true;","argument.object_token.candidate == receiver_token.candidate) return false;");
 if(badAlgorithm==="lost-entry-veto"){const a=afterSource.indexOf("  } else if (!receiver_turn_pinned &&\n      (!receiver.record->active"),z=afterSource.indexOf("  }\n  } else if (!receiver_turn_pinned",a);assert.ok(a>0&&z>a);afterSource=afterSource.slice(0,a)+"  }"+afterSource.slice(z+3);}
 if(badAlgorithm==="lost-overflow")afterSource=afterSource.replace("receiver.record->invocation_lease_count.load(std::memory_order_relaxed) == UINT32_MAX","false");
 if(badAlgorithm==="lost-borrowed-retention")afterSource=afterSource.replace("!v8_owned_native_value_completion(ReturnKind, ReturnOwnership)) return true;","false) return true;");
 const file=path.join(__dirname,"v8-owned-value-completion-fixture.cjs"),bytes=fs.readFileSync(file);assert.equal(sha(bytes),"356833f05c696b84e7d33e15e08c7de26a96484fc3ea149463cc31712de4141d");let source=bytes.toString("utf8");
 function replace(a,b){assert.equal(source.split(a).length,2,a.slice(0,130));source=source.replace(a,b);}
 replace('const oldHelper="template <bool ValidatedReceiver = false>\\n"+projection(bindingBefore);','const oldHelper="template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>\\n"+projection(bindingBefore);');
 const extra=` replace("entryDead=false;bool pinned", "entryDead=false,saturateLease=false;bool pinned");\n replace("record.receiver_turn_pin_queued=c.pinned;arena.currentReceiver", "record.receiver_turn_pin_queued=c.pinned;if(c.saturateLease)record.invocation_lease_count=UINT32_MAX;arena.currentReceiver");\n`;
 replace(' const begin=source.indexOf(" const same=String.raw`"),',extra+' const begin=source.indexOf(" const same=String.raw`"),');
 const a=source.indexOf(" const oracle=String.raw`"),z=source.indexOf("\n source=source.slice",a);assert.ok(a>0&&z>a);
 const oracle=String.raw`
template<class A,class B>void same_business(const A&a,const B&b){if(a.error!=b.error)std::fprintf(stderr,"before=%s after=%s\n",a.error.c_str(),b.error.c_str());check(a.error==b.error);check(a.hosts==b.hosts);check(a.materializations==b.materializations);check(a.returned==b.returned);check(a.conversions==b.conversions);check(a.threw==b.threw);check(a.pinAttempts==b.pinAttempts);check(a.argumentRefreshes==b.argumentRefreshes);check(a.leaseEnd==0&&b.leaseEnd==0);}
template<uint32_t R,int O,bool D>void one(Config c){auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),D>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),D>(c);same_business(a,b);constexpr bool pure=O==0&&R<=3;if(pure&&c.objectArguments!=2){check(b.leasePeak==0);if(a.hosts&&!c.pinned&&(D||c.argc))check(a.leasePeak==1);}else check(a.leasePeak==b.leasePeak);}
template<uint32_t R,int O>void exercise(){for(int action=0;action<=14;++action)for(bool pinned:{false,true})for(bool full:{false,true})for(int argc:{0,1}){Config c;c.action=action;c.pinned=pinned;c.full=full;c.argc=argc;one<R,O,false>(c);one<R,O,true>(c);}
for(int action=0;action<=14;++action)for(int alias:{1,2})for(bool ok:{false,true})for(bool pinned:{false,true})for(bool full:{false,true}){Config c;c.action=action;c.objectArguments=alias;c.argumentOk=ok;c.pinned=pinned;c.full=full;c.argc=1;one<R,O,true>(c);}
for(int k=0;k<8;++k){Config c;c.argc=1;if(k==0)c.entryDead=true;if(k==1)c.metadata=false;if(k==2)c.prepare=false;if(k==3)c.host=false;if(k==4)c.conversion=false;if(k==5)c.acceptArgc=false;if(k==6)c.beforeRetentionDeath=true;if(k==7)c.argumentOk=false;one<R,O,true>(c);}
{Config c;c.argc=1;c.saturateLease=true;auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),true>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),true>(c);check(a.hosts==0&&b.hosts==0);check(a.materializations==0&&b.materializations==0);check(a.error==b.error);check(a.leaseEnd==-1&&b.leaseEnd==-1);}}
int main(){${[0,1,2,3,4,9,10].flatMap(r=>[0,1,2].map(o=>`exercise<${r},${o}>();`)).join("\n")}
std::printf("{\"passed\":true,\"checks\":%d,\"fullProductionCallbacks\":2,\"returnShapes\":21}\n",checks);}
`;
 source=source.slice(0,a)+" const oracle="+JSON.stringify(oracle)+";\n"+source.slice(z);
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(source,file);
 return m.exports({beforeSource,afterSource,bindingBefore,bindingAfter,headerSource,mode:"speed",out,badAlgorithm});
};
