"use strict";
// 只刷新未发布验收包中的工具及其源码快照，不替换Native产物或既定资格。
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), cp = require("node:child_process");
const { files } = require("./kit/cli.cjs");
const root = path.resolve(__dirname,"../..");
const evidence = path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const kit = path.resolve(process.argv[2] || path.join(evidence,"GodotTSX-0390-Windows-x64"));
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write = (file,data) => fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n");
const rel = file => path.relative(root,file).replace(/\\/g,"/");
const manifestFile = path.join(kit,"kit-manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestFile,"utf8"));
const revision = path.join(evidence,`kit-before-refresh-${Date.now()}`);
fs.mkdirSync(revision);
fs.copyFileSync(manifestFile,path.join(revision,"kit-manifest.json"));
fs.copyFileSync(path.join(kit,"sources.zip"),path.join(revision,"sources.zip"));
for(const file of files(path.join(__dirname,"kit"))){
  if(manifest.release!=="0390"&&path.basename(file)==="开始使用.md")continue;
  const target = path.join(kit,path.relative(path.join(__dirname,"kit"),file));
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(file,target);
}
const snapshotFile = path.join(evidence,manifest.release==="0390"?"source-snapshot.json":`source-snapshot-${manifest.release}.json`);
const snapshot = JSON.parse(fs.readFileSync(snapshotFile,"utf8"));
const sources = new Map(snapshot.sources.map(item=>[item.path,item]));
const updates=[];
const nativeProvenance=JSON.parse(fs.readFileSync(path.join(kit,"provenance/runtime.json"),"utf8"));
for(const item of nativeProvenance.sources){
  const absolute=path.join(root,item.path);
  if(hash(absolute)!==item.sha256)throw new Error("Native源码与本包provenance不符："+item.path);
  if(sources.get(item.path)?.sha256!==item.sha256){
    sources.set(item.path,{...item,bytes:fs.statSync(absolute).size});updates.push({source:absolute,name:item.path});
  }
}
for(const file of files(__dirname)){
  const name=rel(file);sources.set(name,{path:name,sha256:hash(file),bytes:fs.statSync(file).size});
  updates.push({source:file,name});
}
for(const name of ["tests/v8-exception-location-regression.cjs","tests/run-v8-exception-location-validation.cjs","tests/windows-v8-acceptance-package-regression.cjs","tests/fixtures/v8-exception-original-stack.cpp"]){
  const file=path.join(root,name);sources.set(name,{path:name,sha256:hash(file),bytes:fs.statSync(file).size});updates.push({source:file,name});
}
const sourceManifest = {head:"1d2f048ff467ba9083f463497573c0c7469a3657",dirtySourceSnapshot:true,
  runtimeSourceFingerprint:manifest.sourceFingerprint,nativeBuildDependenciesIncluded:false,sources:[...sources.values()]};
const sourceManifestFile=path.join(revision,"new-source-manifest.json");write(sourceManifestFile,sourceManifest);
updates.push({source:sourceManifestFile,name:"source-manifest.json"});
const updateFile=path.join(revision,"updates.json");write(updateFile,updates);
const script="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression; Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::Open($env:GODOTTSX_KIT_ZIP,[IO.Compression.ZipArchiveMode]::Update); try { $items=Get-Content -LiteralPath $env:GODOTTSX_KIT_UPDATES -Encoding UTF8 -Raw | ConvertFrom-Json; foreach($item in $items){ $old=$zip.GetEntry($item.name); if($null -ne $old){$old.Delete()}; [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$item.source,$item.name,[IO.Compression.CompressionLevel]::Optimal) | Out-Null }} finally {$zip.Dispose()}";
const updated=cp.spawnSync("powershell",["-NoProfile","-NonInteractive","-Command",script],{encoding:"utf8",windowsHide:true,timeout:180000,
  env:{...process.env,GODOTTSX_KIT_ZIP:path.join(kit,"sources.zip"),GODOTTSX_KIT_UPDATES:updateFile}});
if(updated.error||updated.status)throw new Error(updated.stderr||String(updated.error));
snapshot.sources=[...sources.values()];snapshot.archiveSha256=hash(path.join(kit,"sources.zip"));write(snapshotFile,snapshot);
manifest.sourceFiles=sources.size;manifest.sourcesArchiveSha256=snapshot.archiveSha256;
manifest.files=files(kit).filter(file=>file!==manifestFile).map(file=>({path:path.relative(kit,file).replace(/\\/g,"/"),bytes:fs.statSync(file).size,sha256:hash(file)})).sort((a,b)=>a.path.localeCompare(b.path));
write(manifestFile,manifest);
write(path.join(revision,"refresh.json"),{passed:true,previousManifestSha256:hash(path.join(revision,"kit-manifest.json")),currentManifestSha256:hash(manifestFile),runtimeSha256:manifest.runtimeSha256,hostSha256:manifest.hostSha256,nativeChanged:false});
console.log("独立包工具与匹配源码快照已刷新，Native身份不变。");
