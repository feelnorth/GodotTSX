"use strict";
// 编译实际生产适配类型和固定SDK；不启动Godot、不计时、不构建冻结平台。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runScopeFixture(){
  const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
  const {scopeDefinition,verify}=require("../v8-callback-handle-scope-regression.cjs"),production=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");verify(production);
  const adapter=scopeDefinition(production),fixture=read("tests/fixtures/v8-callback-handle-scope.cpp");
  assert.equal(fixture.split("// V8_SCOPE_PRODUCTION_ADAPTER").length,2);
  const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-callback-handle-scope-"));
  const {library: lib, includeDir, compileFlags, linkFlags} = require("./windows-v8-fixture-sdk.cjs").windowsV8FixtureSdk(root);
  const {compiler, env} = require("./msvc-fixture-environment.cjs").resolveMsvcCompiler();
  assert.equal(sha(fs.readFileSync(lib)), "6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
  const files = ["v8-version.h", "v8-local-handle.h", "v8-function-callback.h", "v8config.h"].map(name => path.join(includeDir, name));
  const inputs = [...files, lib].map(file => ({path: path.relative(root, file).split(path.sep).join("/"), sha256: sha(fs.readFileSync(file))}));
  const write=(p,v)=>fs.writeFileSync(path.join(work,p),typeof v==="string"?v:JSON.stringify(v,null,2)+"\n",{flag:"wx"});
  const results=[];
  for(const configuration of[{name:"compact",speed:0,nonWindows:false},{name:"windows-speed",speed:1,nonWindows:false},{name:"nonwindows-selection-only",speed:1,nonWindows:true}]){
    const name=configuration.name,source=path.join(work,name+".cpp"),exe=path.join(work,name+".exe");
    const expectedEmpty=configuration.speed===1&&!configuration.nonWindows;
    const definition=(configuration.nonWindows?"#undef _WIN32\n":"")+'#include "native/godottsx_runtime/core/godottsx_build_config.h"\n'+adapter+"\n"+
      "static_assert(std::is_constructible_v<V8FunctionCallbackHandleScope,const v8::FunctionCallbackInfo<v8::Value>&>);\n"+
      "static_assert(!std::is_constructible_v<V8FunctionCallbackHandleScope,v8::Isolate*>);\n"+
      "static_assert(!std::is_constructible_v<V8FunctionCallbackHandleScope,const v8::PropertyCallbackInfo<v8::Value>&>);\n"+
      "static_assert(std::is_empty_v<V8FunctionCallbackHandleScope> == "+(expectedEmpty?"true":"false")+");\n"+
      (expectedEmpty?"":"static_assert(sizeof(V8FunctionCallbackHandleScope)==sizeof(v8::HandleScope));\n");
    const program=fixture.replace("// V8_SCOPE_PRODUCTION_ADAPTER",definition);write(name+".cpp",program);
    const args=["/nologo","/MT","/O2","/utf-8",...compileFlags,"/I"+root,"/DGODOTTSX_RUNTIME_VARIANT_V8=1","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/DGODOTTSX_NATIVE_CALL_SPEED="+configuration.speed,source,"/Fo:"+path.join(work,name+".obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO","/PDB:"+path.join(work,name+".pdb"),...linkFlags];
    const build=cp.spawnSync(compiler,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});
    write(name+"-compile.json",{command:[compiler,...args],status:build.status,signal:build.signal,error:build.error?.message||null,stdout:build.stdout,stderr:build.stderr});assert.equal(build.status,0,build.stdout+build.stderr);
    for(const mode of["default","jitless"]){const argv=mode==="jitless"?["--jitless"]:[],run=cp.spawnSync(exe,argv,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});
      const receipt={command:[exe,...argv],status:run.status,signal:run.signal,error:run.error?.message||null,stdout:run.stdout,stderr:run.stderr};write(name+"-"+mode+".json",receipt);assert.equal(run.error,undefined);assert.equal(run.status,0,run.stdout+run.stderr);assert.equal(run.stderr,"");
      const rows=run.stdout.trim().split(/\r?\n/u).map(line=>JSON.parse(line)),summary=rows.find(r=>r.summary);assert.ok(rows[0].v8.startsWith("13.6.233.17"));assert.equal(rows[0].jitless,mode==="jitless");assert.ok(summary);assert.equal(summary.checks,25);assert.equal(summary.failures,0);
      results.push({configuration:name,mode,checks:summary.checks,v8:rows[0].v8,handleCounts:rows.filter(r=>r.scope),receiptSha256:sha(fs.readFileSync(path.join(work,name+"-"+mode+".json"))),programSha256:sha(program),exeSha256:sha(fs.readFileSync(exe))});
    }
  }
  for(const input of inputs)assert.equal(sha(fs.readFileSync(path.join(root,input.path))),input.sha256);
  const report={passed:true,inputs,results,checks:150,productionAdapterCompiled:true,productionAdapterSha256:sha(adapter),productionSourceSha256:sha(production),fixtureSha256:sha(fixture),productLaunched:false,frozenPlatformsBuilt:false,newFormalRuns:0,newCaptures:0,timingCollected:false,performanceBenefitProved:false,
    limits:["固定Windows SDK限定语义；不是产品任意GC并发或净性能证明。","nonwindows仅预处理选择负控制，不是Android/WASM构建或验收。","普通C++helper必须保留显式作用域；生产冷路径不使用该适配类型。"]};
  write("report.json",report);console.log(JSON.stringify({passed:true,directory:path.relative(root,work).replaceAll("\\","/"),checks:150,reportSha256:sha(fs.readFileSync(path.join(work,"report.json"))),performanceBenefitProved:false}));
};
if(require.main===module)module.exports();
