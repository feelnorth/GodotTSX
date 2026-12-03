"use strict";
// 新侧实际生产encoder/完整前端；原全部ABI与21760断言保留。
function runNative(){
// 原57方法/7签名夹具的原断言全部保留，只将新侧接到实际待审encoder。
const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),dir=fs.mkdtempSync(path.join(root,".generated-checks/v8-required-object-projection-transport-")),file=path.resolve("tests/helpers/v8-required-object-native-transport-fixture.cjs"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");let s=fs.readFileSync(file,"utf8");
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,b);}
const actual=path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
once('const production=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),codec=',`const production=fs.readFileSync(${JSON.stringify(actual)},"utf8").replace(/\\r/g,""),codec=`);
once('&invoke_v8_required_object_native_signature<${m.callbackTuple', '&projection_transport<${m.callbackTuple');
once('struct V8TypedObjectRecord;','struct V8TypedObjectRecord {struct {void*engine_object_ptr=nullptr;uint32_t class_id=0;}opaque;};\nV8TypedObjectRecord*active_receiver=nullptr,*active_argument=nullptr;');
once('${model}','${model}\n'+String.raw`
template<uint32_t...Kinds>bool projection_transport(const JsBradgeBoundNativeMethodPlan&plan,JsBradgeTypedBindingRegistry*registry,const ValidatedV8TypedReceiver&receiver,const ValidatedV8TypedReceiver&argument){
 V8TypedObjectRecord r,a;r.opaque={receiver.engine_object_ptr,receiver.class_id};a.opaque={argument.engine_object_ptr,argument.class_id};
 struct Restore{V8TypedObjectRecord*r,*a;~Restore(){active_receiver=r;active_argument=a;}}restore{active_receiver,active_argument};
 active_receiver=&r;active_argument=&a;
 return invoke_v8_required_object_native_signature<Kinds...>(plan,registry,&r,&a);
}`);
once('Event e{size_t(m-methods.data()),reinterpret_cast<uintptr_t>(receiver),{}};',String.raw`// Model retirement/reuse while the Engine holds the actual argv. No record
 // loads are permitted after native entry; nested locals remain independent.
 if(active_receiver)active_receiver->opaque={nullptr,0};
 if(active_argument)active_argument->opaque={nullptr,0};
 Event e{size_t(m-methods.data()),reinterpret_cast<uintptr_t>(receiver),{}};`);
fs.writeFileSync(path.join(dir,"native-generator.json"),JSON.stringify({generator:file,originalSha256:sha(fs.readFileSync(file)),derivedSha256:sha(s),proposedSha256:sha(fs.readFileSync(actual)),oldAssertionsRemoved:0,productLaunched:false,formalBenchmark:false},null,2)+"\n",{flag:"wx"});
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);m.exports();
}

function runFrontend(){
// 完整try/outer新侧读取待审生产源码；保留原21760全前端断言。
const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),dir=fs.mkdtempSync(path.join(root,".generated-checks/v8-required-object-projection-transport-")),file=path.resolve("tests/helpers/v8-required-object-frontend-fixture.cjs"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");let s=fs.readFileSync(file,"utf8");
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,b);}
const actual=path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
once('production=journalStrategy?actual:restored,fragments=[];',`production=fs.readFileSync(${JSON.stringify(actual)},"utf8").replace(/\\r/g,""),fragments=[];`);
once('struct V8TypedObjectRecord {int id=0;};','struct V8TypedObjectRecord {int id=0;struct {JsBradgeTypedBindingRegistry*registry=nullptr;uint32_t class_id=10;void*engine_object_ptr=nullptr;}opaque;};');
// 地址协议由独立真实V8夹具证明。这里仍编译当前完整前端，import无
// 见证时返回false，让原canonical模型及21760项可观察事件断言继续执行。
once(' bool js_turn_journal_active() const;', ' bool js_turn_journal_active() const;\n bool prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot&,V8TypedCallbackAddressProof*,uint32_t)const{return false;}');
once('using V8RawRequiredObjectInvoker=bool(*)(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&);','using V8RawRequiredObjectInvoker=bool(*)(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,${ns==="new_speed"?"V8TypedObjectRecord*,V8TypedObjectRecord*":"const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&"});');
once('records[i].id=i;values[i].id=i+1;','records[i].id=i;records[i].opaque.registry=&arena.registry;records[i].opaque.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x8000+i*16));values[i].id=i+1;');
once('template<class...Tail>bool resolve_v8_direct_object_tokens(',String.raw`bool resolve_v8_single_required_object_raw_inputs(const V8TypedReceiverTokenSnapshot&r,const V8TypedReceiverTokenSnapshot&a,bool&rp,uint32_t&mask,V8TypedCallbackAddressProof&proof){ValidatedV8TypedReceiver out,argument;return resolve_v8_single_required_object_raw_inputs(r,a,out,argument,rp,mask,proof);}
template<class...Tail>bool resolve_v8_direct_object_tokens(`);
once('bool rawEncoder(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&)','bool rawEncoder(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,${ns==="new_speed"?"V8TypedObjectRecord*,V8TypedObjectRecord*":"const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&"})');
fs.writeFileSync(path.join(dir,"frontend-generator.json"),JSON.stringify({generator:file,originalSha256:sha(fs.readFileSync(file)),derivedSha256:sha(s),proposedSha256:sha(fs.readFileSync(actual)),oldAssertionsRemoved:0,canonicalWorldControlled:true,productLaunched:false,formalBenchmark:false},null,2)+"\n",{flag:"wx"});
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);m.exports({journalStrategy:true});
}

module.exports=function(){runNative();runFrontend();};
if(require.main===module)module.exports();
