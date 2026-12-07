"use strict";
// 编译真实完整旧/新函数、实际String编码与固定V8；不采集API计时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function(checked){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/gu,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex"),{take}=require("../v8-module-source-data-regression.cjs");
 const runtime=checked.sources["backends/v8/v8_runtime.cpp"],encoding=read("native/godottsx_runtime/backends/v8/v8_string_conversion.cpp");
 const scopeStart=runtime.indexOf("class ScopedV8JsTurn final {"),scopeEnd=runtime.indexOf("\n#endif",scopeStart);
 const encodingStart=encoding.indexOf("constexpr size_t GODOTTSX_STACK_UTF16_CAPACITY"),encodingEnd=encoding.indexOf("} // namespace",encodingStart);
 const oldFunctions=["V8Runtime::evaluate","V8Runtime::evaluate_checked","V8Runtime::set_global_json"].map(n=>take(checked.restored["backends/v8/v8_runtime.cpp"],n)).join("\n");
 const methods=oldFunctions+"\n"+checked.body;
 let program=read("tests/fixtures/v8-module-source-data.cpp").replace("/*PRODUCTION_SCOPE*/",runtime.slice(scopeStart,scopeEnd)).replace("/*PRODUCTION_ENCODING*/",encoding.slice(encodingStart,encodingEnd)+"\n"+take(encoding,"make_v8_string")).replace("/*PRODUCTION_STRING*/",take(runtime,"v8_string_to_godot")).replace("/*PRODUCTION_METHODS*/",methods);
 const out=fs.mkdtempSync(path.join(root,".generated-checks/v8-module-source-data-")),write=(p,v)=>fs.writeFileSync(path.join(out,p),JSON.stringify(v,null,2)+"\n",{flag:"wx"});
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/u,"")),sdk=path.join(root,".third_party_cache/puerts-backend-v8/v8_13.6.233.17"),lib=path.join(sdk,"Lib/Win64/wee8.lib");
 assert.equal(sha(fs.readFileSync(lib)),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
 let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;++n)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const variants=[{name:"speed",speed:1,body:program,expected:0},{name:"compact",speed:0,body:program,expected:0}];
 for(const[label,from,to]of[
  ["inherited-setter","sources->CreateDataProperty(","sources->Set("],
  ["key-order","keys.sort();","/* wrong: unsorted */"],
  ["proto",'if (key == "__proto__") continue;',"/* wrong: own proto */"],
  ["global-lexical","globalThis[name] = sources;","this[name] = sources;"]
  ,["byte-alias","texts.find(data)","texts.end()"]
  ,["byte-span","previous->second.first == length","true"]
 ]){assert.ok(checked.body.includes(from));variants.push({name:"wrong-"+label,speed:1,body:program.replace(checked.body,checked.body.replace(from,to)),expected:41});}
 const rows=[];
 for(const variant of variants){
  const cpp=path.join(out,variant.name+".cpp"),exe=path.join(out,variant.name+".exe");fs.writeFileSync(cpp,variant.body,{flag:"wx"});
  const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/Zc:__cplusplus","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/DGODOTTSX_WITH_V8=1","/DGODOTTSX_NATIVE_CALL_SPEED="+variant.speed,"/I"+path.join(sdk,"Inc"),cpp,"/Fo:"+path.join(out,variant.name+".obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];
  const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});write(variant.name+"-compile.json",{args,status:build.status,error:build.error?.message||null,stdout:build.stdout,stderr:build.stderr});assert.equal(build.status,0,build.stdout+build.stderr);
  for(const jitless of variant.expected===0?[false,true]:[false]){
   const args=jitless?["--jitless"]:[],r=cp.spawnSync(exe,args,{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write(variant.name+(jitless?"-jitless":"-default")+".json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.error,undefined);assert.equal(r.status,variant.expected,variant.name+r.stdout+r.stderr);
   if(variant.expected===0){const data=JSON.parse(r.stdout);assert.equal(data.comparisons,22);assert.equal(data.byteComparisons,variant.speed?25:0);assert.equal(data.boundaryChecks,variant.speed?2:0);assert.ok(data.v8.startsWith("13.6.233.17"));assert.equal(data.jitless,jitless);rows.push({variant:variant.name,...data});}else{assert.match(r.stderr,/controlled assertion:/u);rows.push({variant:variant.name,rejected:true,status:r.status});}
  }
 }
 const report={passed:true,comparisons:rows.reduce((n,r)=>n+(r.comparisons||0),0),byteComparisons:rows.reduce((n,r)=>n+(r.byteComparisons||0),0),boundaryChecks:rows.reduce((n,r)=>n+(r.boundaryChecks||0),0),negativeAlgorithms:6,rows,fullProductionMethodSha256:sha(methods),programSha256:sha(program),timingCollected:false,formalBenchmark:false,limitations:["固定真实V8及完整生产evaluate/evaluate_checked/set_global_json/set_module_sources和String编码；Godot容器、JSON转义与safepoint世界为明确替身。","字节大小上界和分配失败使用受控输入，不声称实际分配2GiB或任意真实OOM可恢复。","受控差分不是实际Godot ABI、GC并发、完整SDK内存或净性能；这些须用两新DLL另验。","数据脚本删除引起的调试源码列号/控制函数帧变化不作为相同文本栈证明。"]};write("report.json",report);console.log(JSON.stringify({passed:true,path:path.relative(root,out).replaceAll("\\","/"),comparisons:report.comparisons,byteComparisons:report.byteComparisons,boundaryChecks:report.boundaryChecks,negativeAlgorithms:6}));return report;
};
