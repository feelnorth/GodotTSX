"use strict";
// Close this migration's evidence and deduplicate only its completed fixtures.
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-02"),previous=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-01");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const read=file=>JSON.parse(fs.readFileSync(file,"utf8").replace(/^\uFEFF/,""));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+"\n",{flag:"wx"});
const relative=file=>path.relative(root,file).replace(/\\/g,"/");
function inside(parent,file){const rel=path.relative(parent,path.resolve(file));assert.ok(rel&&!rel.startsWith("..")&&!path.isAbsolute(rel),file);return path.resolve(file);}
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{assert.ok(!e.isSymbolicLink());const p=path.join(dir,e.name);return e.isDirectory()?files(p):[p];});}
const runtimeHashes={release:"b94768dd058567001fb62759573d7d4f4fbdf22d425d375d292fe6f38089520e","test-probes":"67fc161e68fa88d4a222410c280d6be7119362d8b6f092879fbd0e6a71a28bf6"};
const templateSha256="3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1";
const mode=process.argv[2];assert.ok(["audit","storage","seal"].includes(mode));
if(mode==="audit"){
 const api=require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
 const products=path.join(base,"products");assert.ok(!fs.existsSync(products));fs.mkdirSync(products);
 const runtime=[];
 for(const [name,hash] of Object.entries(runtimeHashes)){
  const a=api.windowsV8RuntimeArtifactDefinition(root,{bindingProfile:"speed",testProbes:name==="test-probes"});
  const f=api.assertNativeRuntimeArtifactFresh({root,artifactPath:a.artifactPath,artifactLabel:a.artifactLabel,expectedBuild:a.build,requireProvenance:true,buildInputPaths:api.windowsV8RuntimeBuildInputPaths(root)});
  assert.equal(f.fresh,true);assert.equal(sha(a.artifactPath),hash);assert.equal(fs.statSync(a.artifactPath).nlink,1);
  const target=path.join(products,name);fs.mkdirSync(target);fs.copyFileSync(a.artifactPath,path.join(target,"godottsx_runtime.dll"));fs.copyFileSync(a.artifactPath+".provenance.json",path.join(target,"godottsx_runtime.dll.provenance.json"));
  runtime.push({name,path:relative(a.artifactPath),sha256:hash,bytes:fs.statSync(a.artifactPath).size,inputFingerprint:f.provenance.inputFingerprint});
 }
 const qa=[],closedDirectories=new Set();const raw=path.join(base,"correctness-raw");fs.mkdirSync(raw);
 for(const batch of ["correctness-public-v2","correctness-template-v3"]){
  for(let i=1;i<=13;i++){const prefix=path.join(previous,batch,String(i).padStart(2,"0")),r=read(prefix+".json");assert.equal(r.passed,true);assert.equal(r.exitCode,0);assert.equal(sha(prefix+".log"),r.logSha256);qa.push({batch,id:i,result:relative(prefix+".json"),sha256:sha(prefix+".json")});}
 }
 for(let i=1;i<=13;i++){
  const log=fs.readFileSync(path.join(previous,"correctness-template-v3",String(i).padStart(2,"0")+".log"),"utf8");
  let file;
  if(i<=6)file=path.resolve(root,log.match(/^证据：([^\r\n]+)/m)[1]);
  else if(i===7)file=path.join(root,".generated-checks/engine-object-host-arena/speed/latest.json");
  else file=log.match(/^(?:typed-return evidence|container-receiver-evidence|invocation-lease-native-free-evidence): ([^\r\n]+)/m)[1];
  const r=read(file);assert.equal(r.hostSha256||r.engineExecutable?.sha256,templateSha256);
  const runtimeSha=r.runtimeSha256||r.dllSha256||r.loadedDll?.sha256;assert.ok(Object.values(runtimeHashes).includes(runtimeSha));
  const target=path.join(raw,String(i).padStart(2,"0")+".json");fs.copyFileSync(file,target);
  if(r.runRoot){const dir=inside(path.join(root,".generated-checks"),path.resolve(root,r.runRoot));if(fs.existsSync(dir))closedDirectories.add(dir);}
  else if(i>7)closedDirectories.add(inside(path.join(root,".generated-checks"),path.dirname(file)));
 }
 const full=[];
 for(const [name,hash] of Object.entries(runtimeHashes)){
  const dir=path.join(base,name+"-full-nontiming-v2"),e=read(path.join(dir,"execution.json")),r=read(path.join(dir,"report.json"));
  assert.equal(e.status,0);assert.equal(e.signal,null);assert.equal(e.limitReason,null);assert.equal(e.dllSha256,hash);assert.equal(e.hostSha256,templateSha256);
  assert.equal(r.ok,true);assert.equal(r.captures.length,642);assert.equal(r.result.rounds.length,40);for(const round of r.result.rounds)assert.equal(round.results.length,25);
  assert.ok(fs.readFileSync(path.join(base,"full-"+name+"-controller.log"),"utf8").includes("PASS full 25-scenario non-timing routes "+name));
  for(const key of ["activeRecordCount","pendingNativeDestroyCount","pendingGcReleaseCount","engineObjectHostLiveBindingCount","nodeStateJournalCount"])assert.equal(r.teardown.arena[key],0);
  const audit=read(path.join(dir,"source-audit.json"));
  full.push({name,executionSha256:sha(path.join(dir,"execution.json")),reportSha256:sha(path.join(dir,"report.json")),sourceAuditSha256:sha(path.join(dir,"source-audit.json")),rounds:40,scenarios:25,captures:642,peakObservedWorkingSetBytes:e.peakObservedWorkingSetBytes,teardownZero:true});
 }
 assert.equal(read(path.join(previous,"export-acceptance.json")).passed,true);assert.equal(read(path.join(base,"package-validation.json")).passed,true);
 const nativePaths=[...new Set([...read(path.join(previous,"before-source.json")).map(row=>row.path),"native/godottsx_runtime/core/godottsx_public_gdextension.h","native/godottsx_runtime/core/godottsx_public_object_api.cpp","native/godottsx_runtime/core/godottsx_public_typed_api.cpp"])];
 const sourceManifest=nativePaths.map(p=>({path:p,sha256:sha(path.join(root,p))}));
 write(path.join(base,"migration-sources.json"),sourceManifest);
 const zipped=cp.spawnSync(path.join(root,".tools/py-scons/Scripts/python.exe"),["-c","import zipfile,json,sys,os,hashlib; rows=json.load(open(sys.argv[1],encoding='utf8')); z=zipfile.ZipFile(sys.argv[2],'x',zipfile.ZIP_DEFLATED); [z.write(os.path.join(sys.argv[3],r['path']),r['path']) for r in rows]; z.close(); z=zipfile.ZipFile(sys.argv[2]); assert all(hashlib.sha256(z.read(r['path'])).hexdigest()==r['sha256'] for r in rows)",path.join(base,"migration-sources.json"),path.join(base,"migration-sources.zip"),root],{windowsHide:true,encoding:"utf8",timeout:30000});assert.equal(zipped.status,0,zipped.stderr);
 write(path.join(base,"acceptance-validation.json"),{passed:true,runtime,qa,full,closedDirectories:[...closedDirectories].map(relative),sourceArchiveSha256:sha(path.join(base,"migration-sources.zip")),engineBuilt:false,formalBenchmark:false,performanceInherited:false,longSessionInherited:false});
 console.log(JSON.stringify({passed:true,runtime,correctnessCommands:qa.length,full}));
}else if(mode==="storage"){
 const audit=read(path.join(base,"acceptance-validation.json"));assert.equal(audit.passed,true);
 const roots=[previous,base,...audit.closedDirectories.map(dir=>inside(path.join(root,".generated-checks"),path.join(root,dir)))];
 function measure(){const identities=new Map();let count=0,logicalBytes=0;for(const dir of roots)for(const file of files(dir)){const s=fs.statSync(file,{bigint:true});identities.set(`${s.dev}:${s.ino}`,Number(s.size));count++;logicalBytes+=Number(s.size);}return {files:count,logicalBytes,uniqueMappedContentBytes:[...identities.values()].reduce((a,b)=>a+b,0)};}
 const before=measure(),rows=[],blobs=path.join(base,"immutable-binary-blobs");fs.mkdirSync(blobs);
 for(const dir of roots)for(const file of files(dir)){
  if(!/\.(dll|exe)$/i.test(file))continue;
  // User-facing editable products and the final delivery package keep their own copies.
  if(file.includes(path.sep+"acceptance-project"+path.sep)||file.includes(path.sep+"acceptance-export"+path.sep)||file.includes(path.sep+"GodotTSX-b947-GDExtension-Windows-x64"+path.sep)||file.startsWith(blobs+path.sep))continue;
  const stat=fs.statSync(file);if(stat.nlink>1)continue;
  inside(dir,file);const hash=sha(file),master=path.join(blobs,hash+path.extname(file).toLowerCase());
  if(!fs.existsSync(master))fs.copyFileSync(file,master,fs.constants.COPYFILE_EXCL);
  assert.equal(sha(master),hash);const temporary=file+".dedup-"+crypto.randomUUID();
  fs.renameSync(file,temporary);
  try{fs.linkSync(master,file);assert.equal(sha(file),hash);fs.unlinkSync(temporary);}catch(error){if(fs.existsSync(file))fs.unlinkSync(file);fs.renameSync(temporary,file);throw error;}
  rows.push({path:relative(file),master:relative(master),sha256:hash,bytes:stat.size});
 }
 for(const r of audit.runtime){assert.equal(sha(path.join(root,r.path)),r.sha256);assert.equal(fs.statSync(path.join(root,r.path)).nlink,1);}
 write(path.join(base,"storage-final.json"),{passed:true,scope:roots.map(relative),before,after:measure(),rows,evidenceDeleted:false,activeBuildOutputsHardLinked:false,exactPhysicalReleaseBytes:null});
 console.log(JSON.stringify({passed:true,before,after:measure(),deduplicatedFiles:rows.length}));
}else{
 const validation=read(path.join(base,"acceptance-validation.json")),archive=read(path.join(base,"package-seal.json"));assert.equal(validation.passed,true);assert.equal(archive.passed,true);assert.equal(sha(archive.archive),archive.sha256);assert.equal(read(path.join(base,"storage-final.json")).passed,true);
 const git=cp.spawnSync("git",["rev-parse","HEAD","main"],{cwd:root,encoding:"utf8",windowsHide:true});assert.equal(git.status,0);assert.deepEqual(git.stdout.trim().split(/\r?\n/),["1d2f048ff467ba9083f463497573c0c7469a3657","c17d284652206d48a49c8a8095776f5898c6d383"]);
 const bound=["acceptance-validation.json","package-validation.json","package-seal.json","migration-sources.zip","storage-final.json","验收结果.md"].map(name=>path.join(base,name));
 bound.push(path.join(root,"docs/project/windows-v8-runtime-status.md"),path.join(root,"docs/project/godottsx-public-gdextension-implementation-2026-10-30.md"),path.join(root,"docs/project/godottsx-final-architecture-and-handoff-2026-09-04.md"),path.join(root,"docs/SKILL.md"));
 write(path.join(base,"final-seal.json"),{passed:true,sealedAt:new Date().toISOString(),scope:"Windows x64 speed / public GDExtension functional migration",releaseSha256:runtimeHashes.release,probeSha256:runtimeHashes["test-probes"],officialReleaseTemplateSha256:templateSha256,package:archive,runtimeFunctionalValidationPassed:true,currentDllPerformanceVerified:false,currentDllLongSessionVerified:false,engineBuilt:false,mainUnchanged:true,frozenPlatformsTouched:false,files:bound.map(file=>({path:relative(file),sha256:sha(file)}))});
 console.log(JSON.stringify({passed:true,finalSeal:relative(path.join(base,"final-seal.json"))}));
}
