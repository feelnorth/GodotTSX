"use strict";
// 新合同另编译实际回调／完成正文；原18.73夹具与旧oracle不改。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),{take}=require("./v8-indexed-callback-source.cjs"),{profile}=require("./v8-native-callback-data-source.cjs"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
module.exports=function run(options={}){
 let {beforeSource,afterSource,bindingBefore,bindingAfter,headerSource,mode="speed",badAlgorithm=null,out}=options;
 if(!bindingAfter){const b=require("./v8-owned-value-completion-source.cjs");bindingAfter=fs.readFileSync(path.join(root,b.baseline.rows[0].path),"utf8").replace(/\r/g,"");bindingBefore=b.restore(bindingAfter,"v8_typed_bindings.cpp");headerSource=fs.readFileSync(path.join(root,b.baseline.rows[1].path),"utf8").replace(/\r/g,"");}
 beforeSource??=take(bindingBefore,"_NO_INLINE_ void v8_signature_native_method_call_impl(");afterSource??=take(bindingAfter,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
 const file=path.join(__dirname,"v8-zero-argument-completion-fixture.cjs");let source=fs.readFileSync(file,"utf8");assert.equal(sha(source),"c1f4aedd9eb3116a94b7fbd50176f25bdafb904e073f53c580f37c0c90c8ab2d", "原完整夹具正文冻结，不能悄改旧oracle");
 const changes=[];function replace(a,b){assert.equal(source.split(a).length,2,a.slice(0,120));source=source.replace(a,b);changes.push({beforeSha256:sha(a),afterSha256:sha(b)});}
 const checkLine=source.match(/^void check\(bool v\)[^\n]+/mu)[0];replace(checkLine,"static int diagnosticReturn=0,diagnosticOwnership=0,diagnosticAlias=0;static bool diagnosticRefresh=true;\n"+checkLine.replace("void check(bool v)","void check_impl(bool v,int line)").replace("std::exit(41);",'std::fprintf(stderr,"R=%d O=%d alias=%d receiverRefresh=%d\\n",diagnosticReturn,diagnosticOwnership,diagnosticAlias,diagnosticRefresh);std::exit(41);').replace("checks,caseAction,casePinned,caseFull", "line,caseAction,casePinned,caseFull")+"\n#define check(v) check_impl(bool(v),__LINE__)");
 const policy=take(bindingAfter,"constexpr bool v8_owned_native_value_completion(");
 // 片段同时含SPEED和!SPEED，必须完整选择；不能把!SPEED留给下面
 // speed caller shim的宏环境，否则compact刷新分支会被编译器跳过。
 const select=require("./runtime-profile-conditions.cjs").selectRuntimeProfileSource;
 const projection=s=>select(take(s,"bool refresh_v8_typed_node_tokens_after_native_call("),{v8:true,speed:mode==="speed",direct:false,probes:true});
 const oldHelper="template <bool ValidatedReceiver = false>\n"+projection(bindingBefore);
 let newHelper="template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>\n"+projection(bindingAfter);
 if(badAlgorithm==="lost-session")newHelper=newHelper.replace("!receiver_token.arena->registered_method_callback_epoch_valid(\n             receiver_token.runtime_epoch)","false");
 if(badAlgorithm==="lost-alias")newHelper=newHelper.replace("argument_tokens[index].candidate == receiver_token.candidate","false");
 if(badAlgorithm==="lost-argument")newHelper=newHelper.replace("if (!refresh_once(argument_tokens[index], false, uint32_t(index + 1))) return false;","(void)index;");
 if(badAlgorithm==="ignore-compact-error"){const start=newHelper.indexOf("  if (!require_receiver_completion && !refresh_once(receiver_token, true, 0)) {"),end=newHelper.indexOf("  for (int index = 0; index < argument_count;",start);assert.ok(start>0&&end>start);newHelper=newHelper.slice(0,start)+"  if (!require_receiver_completion) (void)refresh_once(receiver_token, true, 0);\n"+newHelper.slice(end);}
 const context=take(headerSource,"bool registered_method_callback_epoch_valid(");
 const arena=profile(fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8"),true).source;
 const contextBody=take(arena,"bool V8TypedObjectArena::callback_context_valid(");
 const compactShim=`\ntemplate<bool B=false,bool O=false>bool refresh_v8_typed_node_tokens_after_native_call(const V8TypedReceiverTokenSnapshot&t,const V8TypedReceiverTokenSnapshot*a,int n,V8TypedObjectRecord*r,bool lease,V8FusedPostCallContext*,bool,V8TypedCallbackAddressProof*){return refresh_v8_typed_node_tokens_after_native_call<B,O>(t,a,n,r,lease);}\n`;
 const stub=source.match(/^template<bool B>bool refresh_v8_typed_node_tokens_after_native_call[^\n]+/mu)[0];
 replace(stub,"${policy}\n${ns===\"before_flow\"?oldHelper:newHelper}\n${mode===\"compact\"?(ns===\"before_flow\"?compactShim.replace(\"<B,O>(t,\",\"<B>(t,\"):compactShim):\"\"}");
 replace(" const declarations=selectedBodies.map",` const policy=${JSON.stringify(policy)},oldHelper=${JSON.stringify(oldHelper)},newHelper=${JSON.stringify(newHelper)},mode=${JSON.stringify(mode)},compactShim=${JSON.stringify(compactShim)};\n const declarations=selectedBodies.map`);
 replace("GODOTTSX_ENGINE_TYPED_VALUE_OBJECT=4,GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE=9;","GODOTTSX_ENGINE_TYPED_VALUE_OBJECT=4,GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE=9,GODOTTSX_ENGINE_TYPED_VALUE_BOOL=1,GODOTTSX_ENGINE_TYPED_VALUE_INT=2,GODOTTSX_ENGINE_TYPED_VALUE_FLOAT=3;");
 replace("bool threw=false;};","bool threw=false;int argumentRefreshes=0;};");
 replace("bool pinned=false,full=true,metadata=true", "int objectArguments=0;bool argumentOk=true,receiverRefreshOk=true,entryDead=false;bool pinned=false,full=true,metadata=true");
 replace("struct World;static World*w=nullptr;", "static bool argumentOk=true,receiverRefreshOk=true;static int argumentRefreshes=0;struct World;static World*w=nullptr;");
 replace("bool js_turn_journal_active()const{return owner&&!disposed;}",`bool js_turn_journal_active()const{return owner&&!disposed;}\n mutable int callback_context_validation_count=0;\n bool callback_context_valid(uint32_t)const;\n ${context}\n bool resolve_record_pointer(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&out,V8TypedResolveRole role)const{return resolve_record_pointer(r,e,g,out,role,nullptr,0);}\n bool mark_js_owned_node_state_dirty_after_validated_call(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*,V8TypedCallbackAddressProof*,uint32_t){++argumentRefreshes;return argumentOk;}\n bool refresh_js_owned_node_state_after_validated_call(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*){return argumentOk;}\n bool refresh_js_owned_node_state(const V8TypedReceiverTokenSnapshot&t){if(t.candidate!=currentReceiver)++argumentRefreshes;return t.candidate==currentReceiver?receiverRefreshOk&&!t.candidate->native_destroyed.load():argumentOk;}\n V8TypedObjectRecord*currentReceiver=nullptr;`);
 replace("bool*pinned)const{","bool*pinned=nullptr)const{");
 replace("   *pinned=r->receiver_turn_pin_queued", "   if(pinned)*pinned=r->receiver_turn_pin_queued");
 replace("reinterpret_cast<uintptr_t>(r)==record_address_ranges[0].start","std::any_of(record_address_ranges.begin(),record_address_ranges.end(),[&](auto range){return reinterpret_cast<uintptr_t>(r)==range.start;})");
 replace("struct ScopedV8FusedPostCallContext{void*context(){return nullptr;}};","struct V8FusedPostCallContext{};bool refresh_v8_fused_post_call_target(const V8TypedReceiverTokenSnapshot&,V8FusedPostCallContext*){return false;}\nstruct ScopedV8FusedPostCallContext{V8FusedPostCallContext*context(){return nullptr;}};");
 replace("V8TypedObjectRecord record;GodotTSXTypedBindingRegistry", "V8TypedObjectRecord record,argument;GodotTSXTypedBindingRegistry");
 replace("record.receiver_turn_pin_queued=c.pinned;", "record.receiver_turn_pin_queued=c.pinned;arena.currentReceiver=&record;argument.opaque={&arena,&registry,3,8,10,nullptr,reinterpret_cast<void*>(100),&argument};if(c.entryDead){record.active=false;record.native_destroyed=true;}");
 replace("record_address_ranges.push_back({reinterpret_cast<uintptr_t>(&record),reinterpret_cast<uintptr_t>(&record)+sizeof(record),1});", "record_address_ranges.push_back({reinterpret_cast<uintptr_t>(&record),reinterpret_cast<uintptr_t>(&record)+sizeof(record),1});arena.record_address_ranges.push_back({reinterpret_cast<uintptr_t>(&argument),reinterpret_cast<uintptr_t>(&argument)+sizeof(argument),1});");
 replace("${selectedBodies.join(\"\\n\")}","${selectedBodies.join(\"\\n\")}\n"+contextBody);
 const snapshot=source.match(/^template<uint32_t\.\.\.K,class S,class I>bool snapshot_v8_signature_arguments[^\n]+/mu)[0];
 replace(snapshot,"template<uint32_t...K,class S,class I>bool snapshot_v8_signature_arguments(const v8::FunctionCallbackInfo<v8::Value>&,GodotTSXTypedBindingRegistry*,V8NativeSuppliedFrame&frame,S&,I){++w->result.conversions;if(w->cfg.objectArguments){auto*r=w->cfg.objectArguments==2?&w->record:&w->argument;frame.arguments[0].has_object_token=true;frame.arguments[0].object_token={&w->arena,r,3,r->opaque.generation};}return w->cfg.conversion;}");
 replace("bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot&,ValidatedV8TypedReceiver&,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t){return false;}","bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot&t,ValidatedV8TypedReceiver&out,V8TypedResolveRole role,V8TypedCallbackAddressProof*p,uint32_t i){return t.arena->resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,role,p,i);}");
 replace("check(targets.count==0);return body(nullptr);","return body(nullptr);");
 replace("w=&state;injectBeforeRetentionDeath", "w=&state;caseAction=c.action;casePinned=c.pinned;caseFull=c.full;diagnosticReturn=R;diagnosticOwnership=int(O);diagnosticAlias=c.objectArguments;diagnosticRefresh=c.receiverRefreshOk;argumentOk=c.argumentOk;receiverRefreshOk=c.receiverRefreshOk;argumentRefreshes=0;injectBeforeRetentionDeath");
 replace("state.result.leaseEnd=int(state.record.invocation_lease_count.load());return state.result;", "state.result.leaseEnd=int(state.record.invocation_lease_count.load());state.result.argumentRefreshes=argumentRefreshes;return state.result;");
 const begin=source.indexOf(" const same=String.raw`"),end=source.indexOf(" const program=",begin);assert.ok(begin>0&&end>begin);
 const oracle=String.raw`
template<class A,class B>void same(const A&a,const B&b){if(a.error!=b.error)std::fprintf(stderr,"error before=%s after=%s\n",a.error.c_str(),b.error.c_str());
check(a.error==b.error);
check(a.hosts==b.hosts);
check(a.materializations==b.materializations);
check(a.returned==b.returned);
check(a.threw==b.threw);
check(a.leaseEnd==0&&b.leaseEnd==0);
check(a.pinAttempts==b.pinAttempts);
check(a.leasePeak==b.leasePeak);
check(a.argumentRefreshes==b.argumentRefreshes);}
template<uint32_t R,int O>void exercise(){constexpr bool pure=O==0&&R<=3;
for(int action=0;action<=14;++action)for(bool pinned:{false,true})for(bool full:{false,true})for(bool declared:{false,true}){
 Config c;c.action=action;c.pinned=pinned;c.full=full;caseAction=action;casePinned=pinned;caseFull=full;
 auto a=declared?before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),true>(c):before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O)>(c);
 auto b=declared?after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),true>(c):after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O)>(c);
 if constexpr(!pure)same(a,b);else {check(a.hosts==b.hosts);check(a.pinAttempts==b.pinAttempts);check(a.leasePeak==b.leasePeak);check(a.leaseEnd==0&&b.leaseEnd==0);if(action==3||action==4||action==9||action==12){check(b.materializations==0);check(b.error.find("JSB_OBJECT_DISPOSED")!=std::string::npos);}else if(action==10){check(b.threw);check(b.materializations==0);}else{check(b.error.empty());check(b.materializations==(action==14?2:1));}}
}
for(int k=0;k<7;++k){Config c;if(k==0)c.entryDead=true;if(k==1)c.metadata=false;if(k==2)c.prepare=false;if(k==3)c.host=false;if(k==4){c.argc=1;c.conversion=false;}if(k==5){c.argc=1;c.acceptArgc=false;}if(k==6)c.beforeRetentionDeath=true;auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O)>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O)>(c);same(a,b);check(b.materializations==0);if(k!=3)check(b.hosts==0);}
for(int action:{0,1,2,3,4,5,9,10,12})for(int alias:{1,2})for(bool ok:{false,true})for(bool pinned:{false,true}){
 Config c;c.argc=1;c.objectArguments=alias;c.argumentOk=ok;c.action=action;c.pinned=pinned;auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),true>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),true>(c);
 if(!pure||alias==2||action==0||action==10)same(a,b);
 if(pure&&alias==1&&(action==3||action==4||action==9||action==12)){check(b.materializations==0);check(b.error.find("JSB_OBJECT_DISPOSED")!=std::string::npos);}
 if(pure&&alias==1&&action!=3&&action!=4&&action!=9&&action!=10&&action!=12){check(b.materializations==(ok?1:0));if(!ok)check(b.error.find("JSB_OBJECT_DISPOSED")!=std::string::npos);}
 if(pure&&alias==1&&action!=3&&action!=4&&action!=9&&action!=10&&action!=12)check(b.argumentRefreshes>0);
}
${mode==="compact"?`if constexpr(pure){Config c;c.argc=1;c.receiverRefreshOk=false;auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),true>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),true>(c);same(a,b);check(b.hosts==1);check(b.materializations==0);}`:""}
}
int main(){${[0,1,2,3,4,9,10].flatMap(r=>[0,1,2].map(o=>`exercise<${r},${o}>();`)).join("\n")}
std::printf("{\"passed\":true,\"checks\":%d,\"fullProductionCallbacks\":2,\"returnShapes\":21}\n",checks);}
`;
 source=source.slice(0,begin)+" const same="+JSON.stringify(oracle)+";\n"+source.slice(end);
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(source,file);
 const result=m.exports({beforeSource,afterSource,out,badAlgorithm});return {...result,mode,productionCompletionBodies:true,compactUsesControlledCallerShim:mode==="compact",transformations:changes};
};
