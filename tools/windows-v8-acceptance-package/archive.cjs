"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const base=path.resolve(__dirname,"../../artifacts/windows-v8-acceptance-package/20261030-01");
const name="GodotTSX-c88a-Windows-x64",kit=path.join(base,name),zip=path.join(base,name+".zip"),extracted=path.join(base,"解压验收");
const reportPath=path.join(base,"archive-result.json"),sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const seal=JSON.parse(fs.readFileSync(path.join(base,"candidate-seal.json"),"utf8"));assert.equal(seal.passed,true);
assert.equal(sha(path.join(kit,"kit-manifest.json")),seal.kitManifestSha256);
assert.ok(!fs.existsSync(zip)&&!fs.existsSync(extracted)&&!fs.existsSync(reportPath),"不得覆盖原归档或验证");
const report={passed:false,runtimeSha256:seal.runtimeSha256,hostSha256:seal.hostSha256,formalBenchmark:false,longSession:false,steps:[]};
const save=()=>fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");save();
function run(name,exe,args,timeout=120000,extraEnv={}){
  const result=cp.spawnSync(exe,args,{cwd:base,env:{...process.env,NODE_PATH:"",...extraEnv},encoding:"utf8",windowsHide:true,timeout,maxBuffer:16*1024*1024});
  const output=(result.stdout||"")+(result.stderr||"");fs.writeFileSync(path.join(base,"archive-"+name+".log"),output);
  report.steps.push({name,status:result.status,signal:result.signal,error:result.error?String(result.error):null});save();
  assert.ifError(result.error);assert.equal(result.status,0,name+"失败");return output;
}
try{
  run("verify-original",process.execPath,[path.join(kit,"cli.cjs"),"verify"]);
  const pack="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:GODOTTSX_ARCHIVE_INPUT,$env:GODOTTSX_ARCHIVE_ZIP,[IO.Compression.CompressionLevel]::Optimal,$true); [IO.Compression.ZipFile]::ExtractToDirectory($env:GODOTTSX_ARCHIVE_ZIP,$env:GODOTTSX_ARCHIVE_EXTRACT)";
  run("zip-extract","powershell",["-NoProfile","-NonInteractive","-Command",pack],180000,
    {GODOTTSX_ARCHIVE_INPUT:kit,GODOTTSX_ARCHIVE_ZIP:zip,GODOTTSX_ARCHIVE_EXTRACT:extracted});
  const installed=path.join(extracted,name),manifestFile=path.join(installed,"kit-manifest.json");
  assert.equal(sha(manifestFile),seal.kitManifestSha256);
  const manifest=JSON.parse(fs.readFileSync(manifestFile,"utf8"));
  for(const item of manifest.files)assert.equal(sha(path.join(installed,item.path)),item.sha256,item.path);
  run("verify-extracted",process.execPath,[path.join(installed,"cli.cjs"),"verify"]);
  const project=path.join(base,"解压后新建 空格工程");assert.ok(!fs.existsSync(project));
  run("create",process.execPath,[path.join(installed,"cli.cjs"),"create",project]);
  const output=run("run",process.execPath,[path.join(installed,"cli.cjs"),"run",project,"--headless","--","--smoke"]);
  const marker=output.split(/\r?\n/).find(line=>line.startsWith("godottsx_smoke:"));assert.ok(marker,"真实业务必须执行");
  const actual=JSON.parse(marker.slice("godottsx_smoke:".length));
  assert.equal(actual.scriptCount,1);assert.equal(actual.label,"Hello TypeScript 0390");assert.deepEqual(actual.diagnostics,[]);
  assert.doesNotMatch(output,/\b(?:ERROR|SCRIPT ERROR):/);
  report.passed=true;report.zipSha256=sha(zip);report.zipBytes=fs.statSync(zip).size;report.extractedFilesVerified=manifest.files.length;
  report.kitManifestSha256=seal.kitManifestSha256;report.actual=actual;report.nodePathEmpty=true;save();
  console.log(JSON.stringify(report));
}catch(error){report.error=String(error.stack||error);save();throw error;}
