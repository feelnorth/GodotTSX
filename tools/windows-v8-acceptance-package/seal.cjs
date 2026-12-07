"use strict";
// 封存已经完成的实测，不运行或继承正式性能／长期资格。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {files}=require("./kit/cli.cjs");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const kit=path.join(base,"GodotTSX-c88a-Windows-x64"),destination=path.join(kit,"qualification/current");
const read=name=>JSON.parse(fs.readFileSync(path.join(base,name),"utf8"));
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n");
const release="c88a600606e208cdfd1516a94fd991151c632632309bacfc65ffa0fd50e0cc49";
const probes="cbe43e0ab5dea6ebbc3bbe117328229898efea3b2fe5d60c02cc54d57e4ff1a2";
const host="b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9";
const qaPath="qa-1793340958582-76624/qa-result.json",qa=read(qaPath);
assert.equal(qa.passed,true);assert.equal(qa.results.length,14);assert.ok(qa.results.every(row=>row.status===0&&!row.error));
assert.equal(qa.hostSha256,host);assert.deepEqual(qa.inputs.map(row=>row.sha256),[release,probes]);
for(const item of qa.inputs){assert.equal(sha(path.join(root,item.path)),item.sha256);assert.equal(sha(path.join(root,item.path+".provenance.json")),item.provenanceSha256);}
const errorPaths=["native-errors-release-1793337988189-282476/result.json","native-errors-test-probes-1793339065885-253792/result.json"];
for(const [index,name] of errorPaths.entries()){
  const data=read(name);assert.equal(data.passed,true);assert.equal(data.dllSha256,[release,probes][index]);
  assert.equal(data.hostSha256,host);assert.equal(data.data.rows.length,8);assert.equal(data.process.status,0);
}
const workflowPath="workflow-1793339709907-277628/result.json",workflow=read(workflowPath);
assert.equal(workflow.passed,true);assert.equal(workflow.checks.length,13);assert.ok(workflow.checks.every(row=>row.passed));
const exportPath="distribution-c88a-final/validation.json",distribution=read(exportPath);
assert.equal(distribution.passed,true);assert.equal(distribution.distribution.runtimeSha256,release);assert.equal(distribution.distribution.hostSha256,host);
assert.equal(distribution.nodeAndRepositoryRemovedFromPath,true);assert.equal(distribution.cwdOutsideDistribution,true);
assert.equal(sha(path.join(base,"distribution-c88a-final/Game.pck")),distribution.distribution.pckSha256);
const comparison=read("full-source-and-counts.json");assert.equal(comparison.passed,true);assert.equal(comparison.probeWindows,160);
assert.equal(comparison.rawMetricsPerWindow,16);assert.ok(comparison.rows.every(row=>row.captures===642&&row.allOriginalBusinessResultsEqual&&row.cleanupPassed));
assert.deepEqual(comparison.rows.map(row=>row.dllSha256),[release,probes]);
for(const runtime of ["release","test-probes"]){
  const execution=read(runtime+"-full-nontiming-v2/execution.json");
  assert.equal(execution.status,0);assert.equal(execution.limitReason,null);assert.equal(execution.formalBenchmark,false);assert.equal(execution.timingCollected,false);
  assert.equal(execution.hostSha256,host);
}
const manifestPath=path.join(kit,"kit-manifest.json"),manifest=JSON.parse(fs.readFileSync(manifestPath,"utf8"));
assert.equal(manifest.runtimeSha256,release);assert.equal(manifest.hostSha256,host);
assert.equal(sha(path.join(kit,"bin/godottsx_runtime.dll")),release);assert.equal(sha(path.join(kit,"bin/GodotHost.exe")),host);
assert.ok(!fs.existsSync(destination),"不得覆盖既有封存");fs.mkdirSync(destination,{recursive:true});
const evidence=[];
function copy(name,target=name){
  const source=path.join(base,name),output=path.join(destination,target);
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.copyFileSync(source,output);
  const digest=sha(source);assert.equal(sha(output),digest);
  evidence.push({original:name,copy:"current/"+target,sha256:digest,bytes:fs.statSync(output).size});
}
for(const name of [qaPath,...errorPaths,workflowPath,exportPath,"full-source-and-counts.json","full-comparison-controller.json","设计与验收范围.md","异常诊断缺口与修复设计.md"])copy(name);
for(const directory of ["qa-1793339059699-279364","qa-1793340958582-76624"]){
  for(const file of files(path.join(base,directory)))copy(path.relative(base,file));
}
for(const runtime of ["release","test-probes"]){
  for(const name of ["execution.json","source-audit.json","report.json","captures.json","execution.log","preparation.json","scheduling-applied.json"])copy(runtime+"-full-nontiming-v2/"+name);
  for(const name of ["full-"+runtime+"-original-source.json","audit-"+runtime+"-original-source.json","prefix-"+runtime+".json"])copy(name);
}
const current={schema:"godottsx-windows-kit-qualification-v1",release:"c88a",runtimeSha256:release,testProbesSha256:probes,hostSha256:host,
  sourceFingerprint:manifest.sourceFingerprint,originalCorrectnessChecks:{passed:true,count:14,firstSevenReusedFromSameInputs:true,firstArenaTimeoutRetained:true},
  exceptionChecks:{passed:true,perDll:8,total:16,maximumStackFrames:16,userStackHooksInvoked:false},
  fullNonTiming:{passed:true,scenarios:25,roundsPerDll:40,capturesPerDll:642,originalBusinessAndBudgetsUnchanged:true,probeWindows:160,metricsCompared:2560,pinComparisons:960},
  projectWorkflow:{passed:true,checks:13,finalExportAfterToolRefreshPassed:true,standaloneRequiresNode:false},
  existingWindowsContractPassed:false,packageWorkflowVerified:true,currentDllPerformanceVerified:false,currentDllLongSessionVerified:false,
  finalCommercialClaimAllowed:false,crossPlatformSynchronizationAllowed:false,newFormalRuns:0,newLongSessionRuns:0,
  baselineQualification:"baseline-0390仅属于0390二进制，不是c88a成绩",evidence};
write(path.join(kit,"qualification/current.json"),current);
manifest.existingWindowsContractPassed=false;manifest.packageWorkflowVerified=true;
manifest.currentDllPerformanceVerified=false;manifest.currentDllLongSessionVerified=false;
manifest.qualificationStatus="correctness-and-project-workflow-passed-awaiting-performance-and-long-session";
manifest.files=files(kit).filter(file=>file!==manifestPath).map(file=>({path:path.relative(kit,file).replace(/\\/g,"/"),bytes:fs.statSync(file).size,sha256:sha(file)})).sort((a,b)=>a.path.localeCompare(b.path));
write(manifestPath,manifest);
const report={passed:true,release:current.release,runtimeSha256:release,hostSha256:host,kitManifestSha256:sha(manifestPath),files:manifest.files.length,
  logicalBytes:manifest.files.reduce((sum,item)=>sum+item.bytes,fs.statSync(manifestPath).size),qualification:current};
write(path.join(base,"candidate-seal.json"),report);
console.log(JSON.stringify({...report,qualification:undefined}));
