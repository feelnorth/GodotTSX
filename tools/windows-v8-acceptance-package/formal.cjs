"use strict";
// 本次人类授权；精确复用原单次main、资源门、采样CLI与预算。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),assert=require("node:assert/strict"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),dir=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"),git=(...args)=>cp.execFileSync("git",args,{cwd:root,encoding:"utf8",windowsHide:true,maxBuffer:32*1048576}).trim();
assert.equal(process.cwd(),root);
const expected={releaseSha256:"c88a600606e208cdfd1516a94fd991151c632632309bacfc65ffa0fd50e0cc49",probesSha256:"cbe43e0ab5dea6ebbc3bbe117328229898efea3b2fe5d60c02cc54d57e4ff1a2",hostSha256:"b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9",sourceFingerprint:"3e16cc2d6950db798c2cc435890e35bb4a37ead1e65c4876a7ca3489c88daacb",sourceSha256:"0e5846479d6043dfaf3f5a7b6e027bbcd5b22846e1732eee8dd1780f859f1e81",v8Version:"13.6.233.17",maximumFormalRuns:1,retriesAllowed:false,supplementsAllowed:false};
if(!fs.existsSync(path.join(dir,"authorization.json"))){
  const prompt="c88a 已完成原14项正确性、两库原25场景×40轮完整非计时及独立工程包实跑。由于 DLL 修复了异常诊断，不能继承0390的性能成绩。是否授权 c88a 一次原合同 Windows V8 speed 正式测试：同Host／V8、五对进程、原25场景、原预算，不重试、不补样，完成后给出与GodotJS的全部25项结果？";
  const record={...expected,authorized:true,trustedUserQuestion:prompt,trustedUserAnswer:"授权这一次正式测试",authorizedAt:new Date().toISOString(),userFacingDate:"2026-10-30",questionItemId:'["request_user_input_async","call_f0b25dbe5a724add93c5b8b4c9ff1c96",0]'};
  const script=String.raw`$ErrorActionPreference='Stop'; $rows=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|godot.*|cl|link|python.*)\.exe$' -and $_.CommandLine -like '*JsBradge*' -and $_.CommandLine -match '(build-windows-v8|run-.*(validation|diagnostic)|run-common-host-mechanisms|[\\/]cl\.exe|[\\/]link\.exe|[\\/]scons)' } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;name=$_.Name;created=$_.CreationDate.ToUniversalTime().ToString('o')} }); ConvertTo-Json -InputObject $rows -Compress`;
  const processCheck=cp.spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});
  assert.equal(processCheck.status,0,processCheck.stderr);const active=JSON.parse(processCheck.stdout.trim()||"[]");assert.ok(Array.isArray(active));
  const maintenance={passed:active.length===0,activeMaintenance:active,checkedAt:new Date().toISOString(),scope:"命令行明确标记本仓库的编译、产品验证与benchmark进程；不声称其它应用空闲",processSnapshotSha256:crypto.createHash("sha256").update(processCheck.stdout).digest("hex"),runtimeExecuted:false,compilerExecuted:false};
  fs.writeFileSync(path.join(dir,"formal-maintenance-drain.json"),JSON.stringify(maintenance,null,2)+"\n",{flag:"wx"});assert.equal(maintenance.passed,true);
  fs.writeFileSync(path.join(dir,"authorization.json"),JSON.stringify(record,null,2)+"\n",{flag:"wx"});
}
module.exports.qualify=()=>require("./formal-qualification.cjs")({root,dir,expected,sha,git});
const originalPath="artifacts/windows-v8-closed-value-inputs/20261028-02/formal-once.cjs",originalSha256="ad160dd2f82eb63d01d64bf931914c5b88d554d32169a150a00a4775f714c7ae";
assert.equal(sha(path.join(root,originalPath)),originalSha256);const original=fs.readFileSync(path.join(root,originalPath),"utf8");let code=original;
const begin=code.indexOf("function qualify() {"),end=code.indexOf("async function main() {",begin);assert.ok(begin>0&&end>begin);
const changes=[{from:code.slice(begin,end),to:'function qualify() { return module.parent.exports.qualify(); }\n'},
  {from:code.match(/const expectedPermission = [^\r\n]+/)[0],to:"const expectedPermission = "+JSON.stringify(expected)+";"},
  {from:"sourceGates: 30, originalCorrectnessGroups: 14, independentCallbackCases: 1137, independentCallbackChecks: 18532, badAlgorithmsRejected: 7",to:"nativeSourcesVerified: 109, originalCorrectnessGroups: 14, exceptionChecksPerDll: 8, exceptionChecksTotal: 16"}];
for(const change of changes){assert.equal(code.split(change.from).length,2);code=code.replace(change.from,change.to);}let inverse=code;
for(const change of [...changes].reverse())inverse=inverse.replace(change.to,change.from);assert.equal(inverse,original);
const derivative={originalPath,originalSha256,changes,derivativeSha256:crypto.createHash("sha256").update(code).digest("hex"),originalLaunchResourceAndBudgetLogicUnchanged:true,originalMeasurementMainMetadataOnlyChange:true};
const receipt=path.join(dir,"formal-controller-source.json");if(fs.existsSync(receipt))assert.deepEqual(JSON.parse(fs.readFileSync(receipt,"utf8")),derivative);else fs.writeFileSync(receipt,JSON.stringify(derivative,null,2)+"\n",{flag:"wx"});
const instance=new Module(path.join(dir,"formal-once.cjs"),module);instance.filename=path.join(dir,"formal-once.cjs");instance.paths=Module._nodeModulePaths(dir);instance._compile(code,instance.filename);
