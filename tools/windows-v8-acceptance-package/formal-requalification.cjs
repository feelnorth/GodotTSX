"use strict";
// 新人类单次授权；旧正式失败和一次锁保留，测量main／CLI／预算不改。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),assert=require("node:assert/strict"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),qualificationDir=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const dir=path.join(root,"artifacts/windows-v8-c88a-formal-requalification/20261030-01");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"),read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const git=(...args)=>cp.execFileSync("git",args,{cwd:root,encoding:"utf8",windowsHide:true,maxBuffer:32*1048576}).trim();
const rel=file=>path.relative(root,file).replaceAll("\\","/"),save=(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value,null,2)+"\n",{flag:"wx"});
assert.equal(process.cwd(),root);assert.ok(!fs.existsSync(dir),"不覆盖或重试本次独立目录");fs.mkdirSync(dir,{recursive:true});
const expected={releaseSha256:"c88a600606e208cdfd1516a94fd991151c632632309bacfc65ffa0fd50e0cc49",probesSha256:"cbe43e0ab5dea6ebbc3bbe117328229898efea3b2fe5d60c02cc54d57e4ff1a2",hostSha256:"b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9",sourceFingerprint:"3e16cc2d6950db798c2cc435890e35bb4a37ead1e65c4876a7ca3489c88daacb",sourceSha256:"0e5846479d6043dfaf3f5a7b6e027bbcd5b22846e1732eee8dd1780f859f1e81",v8Version:"13.6.233.17",maximumFormalRuns:1,retriesAllowed:false,supplementsAllowed:false};
save("authorization.json",{...expected,authorized:true,authorizedAt:new Date().toISOString(),userFacingDate:"2026-10-30",questionItemId:'["request_user_input_async","call_06d1132e0e65494d82908e41b2640c75",0]',
  trustedUserQuestion:"修正后的启动链诊断已通过，c88a及原测量工具未改；原正式超时的具体原因仍未确定。是否授权同一c88a一次新的原合同Windows V8 speed正式测量：同Host／V8、五对进程、原25场景、原预算，前次失败保留，新批次独立、不混样、不重试、不补样，完成后给出全部25项与GodotJS的对比结果？",
  trustedUserAnswer:"授权这一次新的正式测试",previousFailedRun:"windows-v8-canonical-mechanisms-20261030T073234Z-274588",previousResultsReused:false});
const script=String.raw`$ErrorActionPreference='Stop'; $rows=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|godot.*|cl|link|python.*)\.exe$' -and $_.CommandLine -like '*GodotTSX*' -and $_.CommandLine -match '(build-windows-v8|run-.*(validation|diagnostic)|run-common-host-mechanisms|[\\/]cl\.exe|[\\/]link\.exe|[\\/]scons)' } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;name=$_.Name;created=$_.CreationDate.ToUniversalTime().ToString('o')} }); ConvertTo-Json -InputObject $rows -Compress`;
const check=cp.spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});assert.equal(check.status,0,check.stderr);
const active=JSON.parse(check.stdout.trim()||"[]");assert.ok(Array.isArray(active));save("formal-maintenance-drain.json",{passed:active.length===0,activeMaintenance:active,checkedAt:new Date().toISOString(),scope:"本仓库明确命名的构建／验证／benchmark进程",runtimeExecuted:false});assert.equal(active.length,0);

const delivery=read(path.join(qualificationDir,"delivery.json")),latest=read(path.join(qualificationDir,"startup-diagnostic-v2-final-seal.json"));assert.equal(latest.passed,true);assert.equal(latest.newFormalRuns,0);
const firstFormal=read(path.join(qualificationDir,"formal-execution.json"));assert.equal(firstFormal.status,1);assert.equal(firstFormal.boundaryUnchanged,true);
const documentChanges=read(path.join(qualificationDir,"formal-final-seal.json")).postMeasuredBoundaryDocumentDeltas;
const knownLive=new Map(documentChanges.map(row=>[row.path,row.currentSha256]));for(const row of latest.documents)knownLive.set(row.path,row.currentSha256);
const allowed=new Set(["docs/project/windows-v8-runtime-status.md","docs/SKILL.md",rel(path.join(qualificationDir,"验收结果.md")),rel(path.join(qualificationDir,"交付进度.md"))]);
const bindings=[];
for(const item of [...delivery.records.map(row=>({...row,path:rel(path.join(qualificationDir,row.path))})),...delivery.documents]){
  const live=sha(path.join(root,item.path));if(live===item.sha256)continue;
  assert.ok(allowed.has(item.path));assert.equal(live,knownLive.get(item.path),item.path);
  const frozen=rel(path.join(qualificationDir,"pre-formal-documents",item.path));assert.equal(sha(path.join(root,frozen)),item.sha256);
  bindings.push({path:item.path,qualifiedSha256:item.sha256,liveSha256:live,frozenPath:frozen});
}
assert.equal(bindings.length,4);save("formal-document-bindings.json",{scope:"仅四份已记录的后续状态文档，Native不投影",bindings,allOtherInputsCheckedDirectly:true});
const qualifierPath="tools/windows-v8-acceptance-package/formal-qualification.cjs",qualifier=fs.readFileSync(path.join(root,qualifierPath),"utf8");
assert.equal(sha(path.join(root,qualifierPath)),firstFormal.before.files.find(row=>row.path===qualifierPath).sha256);
const checkedLine=qualifier.split(/\r?\n/).find(line=>line.includes("function checked(row)")),localLine=qualifier.split(/\r?\n/).find(line=>line.includes("function local(name)"));
const qualificationChanges=[
  {from:checkedLine,to:'  function checked(row){assert.ok(!path.isAbsolute(row.path)&&!row.path.split(/[\\\\/]/).includes(".."));const file=path.join(root,row.path);const binding='+JSON.stringify(bindings)+'.find(item=>item.path===row.path);if(binding){assert.equal(row.sha256,binding.qualifiedSha256);assert.equal(sha(path.join(root,binding.frozenPath)),binding.qualifiedSha256);assert.equal(sha(file),binding.liveSha256);protectedPaths.add(binding.frozenPath);}else assert.equal(sha(file),row.sha256,row.path);protectedPaths.add(row.path);return file;}'},
  {from:localLine,to:'  function local(name){const file=path.join(name==="formal-maintenance-drain.json"?'+JSON.stringify(dir)+':dir,name);protectedPaths.add(rel(file));return read(file);}'}
];
let adapted=qualifier;for(const change of qualificationChanges){assert.equal(adapted.split(change.from).length,2);adapted=adapted.replace(change.from,change.to);}let reversed=adapted;
for(const change of [...qualificationChanges].reverse())reversed=reversed.replace(change.to,change.from);assert.equal(reversed,qualifier);
save("formal-qualification-source.json",{source:qualifierPath,originalSha256:sha(path.join(root,qualifierPath)),changes:qualificationChanges,allNativeAndMeasurementChecksUnchanged:true});
const qm=new Module(path.join(dir,"qualified-inputs-reader.cjs"),module);qm.filename=path.join(dir,"qualified-inputs-reader.cjs");qm.paths=Module._nodeModulePaths(dir);qm._compile(adapted,qm.filename);
module.exports.qualify=()=>{
  const q=qm.exports({root,dir:qualificationDir,expected,sha,git});
  for(const row of latest.records){const file=path.join(qualificationDir,row.path);assert.equal(sha(file),row.sha256);q.protectedPaths.add(rel(file));}
  for(const row of latest.documents){assert.equal(sha(path.join(root,row.path)),row.currentSha256);q.protectedPaths.add(row.path);}
  for(const name of ["authorization.json","formal-document-bindings.json","formal-qualification-source.json","formal-controller-source.json","formal-maintenance-drain.json"])q.protectedPaths.add(rel(path.join(dir,name)));
  q.protectedPaths.add(rel(path.join(qualificationDir,"startup-diagnostic-v2-final-seal.json")));q.protectedPaths.add("tools/windows-v8-acceptance-package/formal-requalification.cjs");
  return q;
};
const originalPath="artifacts/windows-v8-closed-value-inputs/20261028-02/formal-once.cjs",originalSha256="ad160dd2f82eb63d01d64bf931914c5b88d554d32169a150a00a4775f714c7ae";
assert.equal(sha(path.join(root,originalPath)),originalSha256);const original=fs.readFileSync(path.join(root,originalPath),"utf8");let code=original;
const begin=code.indexOf("function qualify() {"),end=code.indexOf("async function main() {",begin);assert.ok(begin>0&&end>begin);
const changes=[{from:code.slice(begin,end),to:'function qualify() { return module.parent.exports.qualify(); }\n'},
  {from:code.match(/const expectedPermission = [^\r\n]+/)[0],to:"const expectedPermission = "+JSON.stringify(expected)+";"},
  {from:"sourceGates: 30, originalCorrectnessGroups: 14, independentCallbackCases: 1137, independentCallbackChecks: 18532, badAlgorithmsRejected: 7",to:"nativeSourcesVerified: 109, originalCorrectnessGroups: 14, exceptionChecksPerDll: 8, exceptionChecksTotal: 16"}];
for(const change of changes){assert.equal(code.split(change.from).length,2);code=code.replace(change.from,change.to);}reversed=code;
for(const change of [...changes].reverse())reversed=reversed.replace(change.to,change.from);assert.equal(reversed,original);
save("formal-controller-source.json",{originalPath,originalSha256,changes,derivativeSha256:crypto.createHash("sha256").update(code).digest("hex"),originalLaunchResourceAndBudgetLogicUnchanged:true});
const instance=new Module(path.join(dir,"formal-once.cjs"),module);instance.filename=path.join(dir,"formal-once.cjs");instance.paths=Module._nodeModulePaths(dir);instance._compile(code,instance.filename);
