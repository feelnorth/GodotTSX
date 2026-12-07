"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),assert=require("node:assert/strict");
const {files}=require("./kit/cli.cjs");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01"),baseline=path.join(base,"GodotTSX-0390-Windows-x64");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const read=file=>JSON.parse(fs.readFileSync(file,"utf8")),write=(file,data)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n");};
const dll=path.join(root,".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll"),provenance=read(dll+".provenance.json"),old=read(path.join(baseline,"kit-manifest.json"));
assert.equal(sha(dll),provenance.artifactSha256);assert.notEqual(provenance.artifactSha256,old.runtimeSha256);
const release=provenance.artifactSha256.slice(0,4),output=path.join(base,`GodotTSX-${release}-Windows-x64`);assert.ok(!fs.existsSync(output));fs.mkdirSync(output);
for(const file of files(baseline)){
  const relative=path.relative(baseline,file).replace(/\\/g,"/");
  if(relative==="kit-manifest.json"||relative==="bin/godottsx_runtime.dll"||relative==="provenance/runtime.json"||relative==="开始使用.md"||relative.startsWith("qualification/"))continue;
  const target=path.join(output,relative);fs.mkdirSync(path.dirname(target),{recursive:true});
  if(/^(?:sdk|compiler|notices)\//.test(relative)||relative==="bin/GodotHost.exe")fs.linkSync(file,target);else fs.copyFileSync(file,target);
}
fs.copyFileSync(dll,path.join(output,"bin/godottsx_runtime.dll"));fs.copyFileSync(dll+".provenance.json",path.join(output,"provenance/runtime.json"));
fs.cpSync(path.join(__dirname,"kit"),output,{recursive:true});
fs.cpSync(path.join(baseline,"qualification"),path.join(output,"qualification/baseline-0390"),{recursive:true});
const snapshot=read(path.join(base,"source-snapshot.json"));write(path.join(base,`source-snapshot-${release}.json`),snapshot);
const manifest={...old,release,runtimeSha256:provenance.artifactSha256,sourceFingerprint:provenance.sourceFingerprint,
  existingWindowsContractPassed:false,windowsCanonicalContractAccepted:false,packageWorkflowVerified:false,
  baselineRuntimeSha256:old.runtimeSha256,newFormalBenchmarkCompleted:false,newLongSessionCompleted:false};
write(path.join(output,"kit-manifest.json"),manifest);
const refreshed=cp.spawnSync(process.execPath,[path.join(__dirname,"refresh.cjs"),output],{cwd:root,encoding:"utf8",windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});
if(refreshed.stdout)process.stdout.write(refreshed.stdout);assert.equal(refreshed.status,0,refreshed.stderr);
const readme=path.join(output,"开始使用.md");
let text=fs.readFileSync(readme,"utf8");text=text.replace(/^# GodotTSX 0390 Windows x64 验收包/,`# GodotTSX ${release} Windows x64 验收候选`);
text=text.replace("当前是可运行的工程预览包。0390已有核心性能与原长期资格；本轮端到端验收尚未通过：默认异常没有输出栈和TS行号，新的Native修复仍在验证，未装入本包。",
  `当前Runtime为${provenance.artifactSha256}，Host仍为b6c6。已补齐异常栈及跨模块导航；本包的工作流和原正确性仍以qualification/current.json为准。0390的原性能／长期结果只在baseline-0390目录供参考，不能作为本候选的成绩；新正式和长期资格尚未执行。`);
text=text.replace("构建保留编译器真实source map及显式行映射；0390默认异常缺少原始栈，因此目前不能靠这些map获得运行错误行号，不能将它算作已通过。",
  "构建保留编译器真实source map及显式行映射，Error诊断输出原始结构化栈及对应TS位置，最多16帧。抛出非Error值时可能只有V8边界位置，locationOnly标记不代表完整用户调用栈。");
text=text.replace("Runtime固定0390",`Runtime固定${release}`).replace("原25项24项点估计更快", "baseline-0390的原25项24项点估计更快");
fs.writeFileSync(readme,text);
const final=read(path.join(output,"kit-manifest.json"));final.files=files(output).filter(file=>file!==path.join(output,"kit-manifest.json")).map(file=>({path:path.relative(output,file).replace(/\\/g,"/"),bytes:fs.statSync(file).size,sha256:sha(file)}));write(path.join(output,"kit-manifest.json"),final);
write(path.join(base,`candidate-${release}.json`),{output,runtimeSha256:provenance.artifactSha256,sourceFingerprint:provenance.sourceFingerprint,hostSha256:old.hostSha256,baselineUntouched:true,awaitingQualification:true});
console.log(output);
