"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),evidence=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const distribution=path.resolve(process.argv[2]||path.join(evidence,"distribution-check-01"));
const manifest=JSON.parse(fs.readFileSync(path.join(distribution,"distribution.json"),"utf8"));
const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
assert.equal(hash(path.join(distribution,"Game.exe")),manifest.hostSha256);
assert.equal(hash(path.join(distribution,manifest.runtimePath)),manifest.runtimeSha256);
assert.equal(hash(path.join(distribution,"Game.pck")),manifest.pckSha256);
const env={...process.env,PATH:path.join(process.env.SystemRoot,"System32"),NODE_PATH:"",APPDATA:path.join(evidence,"distribution-user-home")};
fs.mkdirSync(env.APPDATA,{recursive:true});
const run=cp.spawnSync(path.join(distribution,"Game.exe"),["--headless","--","--smoke"],{cwd:env.APPDATA,env,windowsHide:true,encoding:"utf8",timeout:120000,maxBuffer:8*1024*1024});
const text=(run.stdout||"")+(run.stderr||"");
fs.writeFileSync(path.join(distribution,"validation.log"),text);
const record=text.split(/\r?\n/).find(line=>line.startsWith("godottsx_smoke:"));
const actual=record?JSON.parse(record.slice("godottsx_smoke:".length)):null;
const report={passed:!run.error&&run.status===0&&actual?.label==="Reloaded TypeScript 0390"&&actual.scriptCount===1&&actual.diagnostics.length===0&&!/\b(?:ERROR|SCRIPT ERROR):/.test(text),
  process:{status:run.status,signal:run.signal,error:run.error?String(run.error):null},distribution:manifest,actual,
  cwdOutsideDistribution:true,nodeAndRepositoryRemovedFromPath:true,benchmark:false};
fs.writeFileSync(path.join(distribution,"validation.json"),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report,null,2));assert.equal(report.passed,true);
