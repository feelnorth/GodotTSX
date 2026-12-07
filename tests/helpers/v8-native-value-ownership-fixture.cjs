"use strict";
// 编译原／新真实模板；资源及外部世界为受控替身，不计时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
module.exports=function run(pair,output){
 const root=path.resolve(__dirname,"../.."),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
 const out=output||fs.mkdtempSync(path.join(root,".generated-checks/v8-native-value-ownership-"));fs.mkdirSync(out,{recursive:true});
 const fixture=fs.readFileSync(path.join(root,"tests/fixtures/v8-native-value-ownership.cpp"),"utf8");
 const variants=pair.before.value.match(/using Storage = std::variant<([^]*?)>;/u)[1].split(",").map(s=>s.trim());
 const known=new Set(["std::monostate","bool","int64_t","double","String","StringName","NodePath","RID","Callable","Variant","void *"]);
 const unused=variants.filter(s=>!known.has(s));for(const n of unused)assert.match(n,/^\w+$/u);
 const phases=[{name:"before",...pair.before},{name:"after",...pair.after},
  {name:"restore_copy",...pair.after,prepare:pair.after.prepare.replace("storage.emplace(std::move(*prepared));","storage.emplace(*prepared);")},
  {name:"rebuild_callable",...pair.after,codec:pair.before.codec},
  {name:"borrow",...pair.after,prepare:pair.after.prepare.replace("    storage.emplace(std::move(*prepared));","    native_arguments[Index] = prepared; return true;")}];
 const runCase=String.raw`
template<uint32_t Kind> proof::Result run_case(proof::Case scenario){
 using namespace proof;using T=typename GodotTSXNativeCodecType<Kind>::Type;
 State state;Result r;
 {
  V8NativeActualStorage<T> actual;
  {
   V8NativeSuppliedFrame frame;auto &argument=frame.arguments[0];argument.compatibility.emplace();auto &value=*argument.compatibility;
   if constexpr(Kind==GODOTTSX_ENGINE_TYPED_VALUE_BOOL)value.set_source<bool>(GodotTSXTypedValueKind::BOOL,true);
   else if constexpr(Kind==GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME){String input(&state);value.set_source<String>(GodotTSXTypedValueKind::STRING,input);}
   else if(scenario==from_variant||scenario==wrong_alternative){Variant input(&state,scenario==wrong_alternative?Variant::RID:Variant::CALLABLE);value.set_source<Variant>(GodotTSXTypedValueKind::VARIANT,input);}
   else if(scenario!=empty_value&&scenario!=default_value&&scenario!=direct_value){Callable input(&state);value.set_source<Callable>(GodotTSXTypedValueKind::VARIANT,input);}
   else value.set_source<Callable>(GodotTSXTypedValueKind::VARIANT,Callable());
   if(scenario==prepared||scenario==wrong_prepared){value.prepared=true;value.prepared_kind=scenario==prepared?Kind:GODOTTSX_ENGINE_TYPED_VALUE_INT;}
   if(scenario==wrong_source)value.kind=GodotTSXTypedValueKind::BOOL;
   if constexpr(Kind==GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE)if(scenario==direct_value){argument.direct=true;actual.emplace(Callable(&state));}
   GodotTSXNativeMethodSpec spec;if(scenario==default_value){spec.required_argument_count=0;spec.defaults[0].initialize_storage=empty_callable;}
   GodotTSXNativeValidatedCall validated;GodotTSXTypedError error=GodotTSXTypedError::OK;const void *arguments[4]={};
   state.copies=state.moves=0;
   r.ok=prepare_v8_signature_argument<0,Kind>(spec,validated,scenario==default_value?0:1,&frame,actual,arguments,error);
   if(r.ok){auto *p=static_cast<const T*>(arguments[0]);if constexpr(Kind==GODOTTSX_ENGINE_TYPED_VALUE_BOOL)r.payload=*p?1:0;else r.payload=p->state?p->state->id:0;}
   if(r.ok&&scenario==later_failure){frame.arguments[1].compatibility.emplace().template set_source<bool>(GodotTSXTypedValueKind::BOOL,false);V8NativeActualStorage<Callable> bad;bool ok=prepare_v8_signature_argument<1,GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(spec,validated,2,&frame,bad,arguments,error);assert(!ok);}
   if(r.ok&&scenario==nested){auto inner=run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw);assert(inner.ok&&inner.refs==0&&state.refs>0);}
   r.error=int(error);r.prepared=value.prepared;r.prepared_kind=value.prepared_kind;r.copies=state.copies;
  }
  state.stage=1;r.alive_after_frame=state.refs>0;
 }
 r.final_stage=state.final_stage;r.final_count=state.final_count;r.refs=state.refs;return r;
}
`;
 const inserted=phases.map(p=>`namespace ${p.name}{using namespace proof;\n${p.storage};\n${p.value};\n${p.codec}\nstruct Argument{std::optional<GodotTSXNativeValue> compatibility;bool direct=false;};struct V8NativeSuppliedFrame{std::array<Argument,4> arguments;};\n${p.prepare}\n${runCase}\n}`).join("\n");
 const source=fixture.replace("// UNUSED_STORAGE_TYPES",unused.map(n=>"struct "+n+" {};").join("\n")).replace("// PRODUCTION_PHASES",inserted);
 fs.writeFileSync(path.join(out,"routing.cpp"),source,{flag:"wx"});
 const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env};for(const l of setup.stdout.split(/\r?\n/u)){const at=l.indexOf("=");if(at>0)env[l.slice(0,at)]=l.slice(at+1);}
 const exe=path.join(out,"routing.exe"),args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",path.join(out,"routing.cpp"),"/Fo:"+path.join(out,"routing.obj"),"/Fe:"+exe];
 const build=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:out,encoding:"utf8",windowsHide:true,timeout:90000,maxBuffer:4*1048576});fs.writeFileSync(path.join(out,"compile.json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2)+"\n",{flag:"wx"});assert.equal(build.status,0,build.stdout+build.stderr);
 const run=cp.spawnSync(exe,[],{cwd:out,env,encoding:"utf8",windowsHide:true,timeout:15000});fs.writeFileSync(path.join(out,"execution.json"),JSON.stringify({status:run.status,signal:run.signal,error:run.error?.message||null,stdout:run.stdout,stderr:run.stderr},null,2)+"\n",{flag:"wx"});assert.equal(run.status,0,run.stdout+run.stderr);const result=JSON.parse(run.stdout);assert.equal(result.failed,0);assert.equal(result.negativeAlgorithms,3);
 const report={passed:true,...result,productionBodies:Object.fromEntries(["before","after"].map(k=>[k,Object.fromEntries(Object.entries(pair[k]).map(([n,s])=>[n,sha(s)]))])),timingCollected:false,productLaunched:false,formalBenchmark:false,realV8HostGcProved:false,limitations:["资源和外部环境为替身；不证明实际GC／ABA或净性能。","比较完整原生产两模板、NativeValue及ActualStorage控制流；未运行真实getter／Host。"]};
 fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify({passed:true,path:out,checks:result.checks,reportSha256:sha(fs.readFileSync(path.join(out,"report.json")))}));return report;
};
