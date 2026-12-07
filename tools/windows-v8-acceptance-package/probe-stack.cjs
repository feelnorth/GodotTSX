"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../..");
const output=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01",`stack-api-probe-${Date.now()}`);fs.mkdirSync(output);
const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write=(name,data)=>fs.writeFileSync(path.join(output,name),typeof data==="string"?data:JSON.stringify(data,null,2)+"\n");
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/,""));
let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);
const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const index=line.indexOf("=");if(index>0)env[line.slice(0,index)]=line.slice(index+1);}
const sdk=path.join(root,".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
const source=path.join(root,"tests/fixtures/v8-exception-original-stack.cpp"),exe=path.join(output,"stack.exe"),lib=path.join(sdk,"Lib/Win64/wee8.lib");
assert.equal(hash(lib),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/Zc:__cplusplus","/utf-8","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/I"+path.join(sdk,"Inc"),source,"/Fo:"+path.join(output,"stack.obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];
const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:output,env,windowsHide:true,encoding:"utf8",timeout:90000});write("compile.json",{args,status:build.status,error:build.error?.message,stdout:build.stdout,stderr:build.stderr});assert.equal(build.status,0,build.stdout+build.stderr);
const run=cp.spawnSync(exe,[],{cwd:output,env,windowsHide:true,encoding:"utf8",timeout:30000});write("run.json",{status:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
write("identity.json",{sourceSha256:hash(source),exeSha256:hash(exe),libSha256:hash(lib),nativeRuntimeLaunched:false,benchmark:false});
console.log(run.stdout);assert.equal(run.status,0,run.stderr);console.log(output);
