"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../..");
const runName=process.argv[2]; assert.match(runName||"",/^arena-crash-[0-9]+-[a-z-]+$/);
const out=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-01",runName);
fs.mkdirSync(out,{recursive:false});
const where=cp.spawnSync("C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe",["-latest","-products","*","-requires","Microsoft.VisualStudio.Component.VC.Tools.x86.x64","-property","installationPath"],{encoding:"utf8",windowsHide:true});
assert.equal(where.status,0);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(where.stdout.trim(),"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});
assert.equal(setup.status,0);
const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/)){const n=line.indexOf("=");if(n>0)env[line.slice(0,n)]=line.slice(n+1);}
// Keep the normal Windows heap when launching under a debugger. The extra OS
// debug heap is unrelated to this Runtime's validation and changes startup cost.
env._NO_DEBUG_HEAP="1";
const exe=path.join(out,"crash-debugger.exe");
const built=cp.spawnSync("cl.exe",["/nologo","/EHsc","/std:c++17","/O2",path.join(__dirname,"crash-debugger.cpp"),"/Fo"+path.join(out,"debugger.obj"),"/Fe"+exe,"/link","dbghelp.lib"],{cwd:root,env,encoding:"utf8",windowsHide:true,timeout:60000});
fs.writeFileSync(path.join(out,"build.log"),(built.stdout||"")+(built.stderr||""));assert.equal(built.status,0,built.stdout+built.stderr);
const host=require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind,"official-gdextension");
const project=path.join(root,".generated-checks/engine-object-host-arena-runs/168656-1793365171239/project");
const run=cp.spawnSync(exe,[host.commonHost.realPath,project,path.join(out,"crash.dmp")],{cwd:root,env,encoding:"utf8",windowsHide:true,timeout:135000,maxBuffer:4*1024*1024});
fs.writeFileSync(path.join(out,"debug.log"),(run.stdout||"")+(run.stderr||""));
fs.writeFileSync(path.join(out,"execution.json"),JSON.stringify({status:run.status,error:run.error?.message||null,project,host:host.commonHostProvenance,normalWindowsHeap:true,debuggerTimeoutMs:120000,runtimeChanged:false,engineBuilt:false,formalBenchmark:false},null,2)+"\n");
console.log(run.stdout,run.stderr);assert.ifError(run.error);assert.equal(run.status,0);
