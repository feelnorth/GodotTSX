"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {files,inside}=require("./kit/cli.cjs");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const kit=path.join(base,"JsBradge-0390-Windows-x64");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function measure(directories=[base]){
  const identities=new Map();let count=0,bytes=0;
  for(const directory of directories)for(const file of files(directory)){const stat=fs.statSync(file,{bigint:true});count++;bytes+=Number(stat.size);identities.set(`${stat.dev}:${stat.ino}`,Number(stat.size));}
  return {files:count,logicalBytes:bytes,uniqueMappedContentBytes:[...identities.values()].reduce((sum,n)=>sum+n,0)};
}
// 只纳入本轮已经结束的原正确性工程，不扫描或按日期清理.generated-checks。
const closedQa=path.join(base,"qa-1793340958582-76624/qa-result.json");
const external=[];
if(fs.existsSync(closedQa)&&JSON.parse(fs.readFileSync(closedQa,"utf8")).passed){
  for(const name of [
    "engine-object-host-arena-runs/282444-1793340262261",
    "v8-typed-return-carrier/1793341559422-release-249196",
    "v8-typed-return-carrier/1793341606163-test-probes-276932",
    "v8-container-receiver-once/1793341647168-speed-release",
    "v8-container-receiver-once/1793341723539-speed-probes",
    "v8-invocation-lease-native-free/1793341694677-boundary-release",
    "v8-invocation-lease-native-free/1793341775942-boundary-probes"
  ]){
    const directory=path.resolve(root,".generated-checks",name);inside(path.join(root,".generated-checks"),directory);
    if(fs.existsSync(directory)&&fs.existsSync(path.join(directory,"evidence.json")))external.push(directory);
  }
}
const measuredDirectories=[base,...external],before=measure(measuredDirectories),rows=[];
if(process.argv.includes("--dedup")){
  // 包内这些输入封存后不再原地写入；活跃构建输出从不作为hardlink目标。
  const masters=new Map();
  for(const name of ["bin","sdk","compiler"])for(const file of files(path.join(kit,name))){const stat=fs.statSync(file);masters.set(`${stat.size}:${sha(file)}`,file);}
  for(const entry of fs.readdirSync(base,{withFileTypes:true}))if(entry.isDirectory()&&/^JsBradge-(?!0390)[a-f0-9]{4}-Windows-x64$/.test(entry.name)){
    for(const file of files(path.join(base,entry.name,"bin"))){const stat=fs.statSync(file);masters.set(`${stat.size}:${sha(file)}`,file);}
  }
  for(const name of ["candidate-products","attempt-01f5"])if(fs.existsSync(path.join(base,name)))for(const file of files(path.join(base,name))){if(file.endsWith(".dll")){const stat=fs.statSync(file);masters.set(`${stat.size}:${sha(file)}`,file);}}
  const finishedDirectories=[...external];
  const archiveClosed=fs.existsSync(path.join(base,"archive-result.json"))&&JSON.parse(fs.readFileSync(path.join(base,"archive-result.json"),"utf8")).passed;
  for(const entry of fs.readdirSync(base,{withFileTypes:true})){
    if(!entry.isDirectory())continue;
    const directory=path.join(base,entry.name);
    const finished=entry.name==="assembly-incomplete-01"||/^(?:workflow-|native-errors-)/.test(entry.name)&&fs.existsSync(path.join(directory,"result.json"))||
      /^(?:distribution-check-01|distribution-c88a-final)$/.test(entry.name)&&fs.existsSync(path.join(directory,"validation.json"))||
      /^(?:release|test-probes)-full-nontiming-v2$/.test(entry.name)&&fs.existsSync(path.join(directory,"execution.json"))&&JSON.parse(fs.readFileSync(path.join(directory,"execution.json"),"utf8")).status===0||
      archiveClosed&&["解压验收","解压后新建 空格工程"].includes(entry.name);
    if(finished)finishedDirectories.push(directory);
  }
  for(const directory of finishedDirectories){
    for(const file of files(directory)){
      const stat=fs.statSync(file,{bigint:true});
      if(stat.nlink>1n||stat.size<1024n)continue;
      const key=`${stat.size}:${sha(file)}`,master=masters.get(key);if(!master)continue;
      inside(directory,path.resolve(file));inside(base,path.resolve(master));
      if(path.resolve(file).startsWith(path.resolve(root,".generated-checks/native-runtime-speed")+path.sep))throw new Error("不得改活跃构建输出");
      const temporary=file+`.dedup-${crypto.randomUUID()}`;
      try{
        fs.renameSync(file,temporary);
        try{fs.linkSync(master,file);}catch(error){fs.renameSync(temporary,file);throw error;}
        if(sha(file)!==key.slice(key.indexOf(":")+1))throw new Error("去重SHA不符");
        fs.unlinkSync(temporary);rows.push({path:path.relative(base,file),master:path.relative(base,master),bytes:Number(stat.size)});
      }catch(error){rows.push({path:path.relative(base,file),error:String(error.message||error)});}
    }
  }
}
const report={scope:"本工作包及七个已结束的本轮QA工程；不含活跃Native构建输出，不声称OS空闲空间变化",externalDirectories:external.map(file=>path.relative(root,file)),before,after:measure(measuredDirectories),
  duplicateContentRemoved:rows.filter(row=>!row.error).reduce((sum,row)=>sum+row.bytes,0),rows,
  evidenceDeleted:false,activeBuildOutputsHardLinked:false,physicalFreeSpaceDeltaClaimed:false};
const output=path.join(base,`storage-${process.argv.includes("--dedup")?"dedup":"measure"}-${Date.now()}.json`);
fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({path:output,...report,rows:rows.length}));
