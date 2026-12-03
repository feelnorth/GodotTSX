"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-01"),project=path.join(base,"acceptance-project"),out=path.join(base,"acceptance-export");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const host=require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind,"official-gdextension");
const demo=JSON.parse(fs.readFileSync(path.join(base,"demo.json"),"utf8"));assert.equal(demo.status,0);assert.ok(demo.report);assert.deepEqual(demo.report.diagnostics,[]);
const template=JSON.parse(fs.readFileSync(path.join(base,"official-export-template.json"),"utf8"));assert.equal(template.passed,true);assert.equal(sha(template.installedPath),template.officialEntrySha256);
assert.equal(sha(path.join(project,"addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll")),demo.dllSha256);
assert.ok(!fs.existsSync(out));fs.mkdirSync(out);
function run(executable,args,name){
 const result=cp.spawnSync(executable,args,{cwd:project,windowsHide:true,encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
 const output=(result.stdout||"")+(result.stderr||"");const log=path.join(base,name+".log");fs.writeFileSync(log,output,{flag:"wx"});
 const record={status:result.status,error:result.error?.message||null,executable,executableSha256:sha(executable),args,logSha256:sha(log),engineBuilt:false,formalBenchmark:false};
 fs.writeFileSync(path.join(base,name+".json"),JSON.stringify(record,null,2)+"\n",{flag:"wx"});
 assert.ifError(result.error);assert.equal(result.status,0,output.slice(-6000));assert.doesNotMatch(output,/(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
 return {record,output};
}
const game=path.join(out,"Game.exe");
const exported=run(host.commonHost.realPath,["--headless","--path",project,"--export-release","Windows Desktop",game],"demo-official-export");
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const dlls=files(out).filter(file=>path.basename(file)==="jsbradge_runtime.dll");assert.equal(dlls.length,1);assert.equal(sha(dlls[0]),demo.dllSha256);assert.ok(fs.existsSync(path.join(out,"Game.pck")));
const played=run(game,["--headless","--","--smoke"],"demo-exported-run");
const marker=played.output.match(/^jsbradge_smoke:([^\r\n]+)/m)?.[1];assert.ok(marker,played.output.slice(-5000));const report=JSON.parse(marker);
assert.equal(report.label,"TypeScript on official Godot / GDExtension");assert.equal(report.scriptCount,1);assert.deepEqual(report.diagnostics,[]);
const result={passed:true,templateSha256:template.officialEntrySha256,editorSha256:host.commonHost.sha256,exeSha256:sha(game),pckSha256:sha(path.join(out,"Game.pck")),dllSha256:sha(dlls[0]),report,engineBuilt:false,nodeRequiredAtRuntime:false,formalBenchmark:false};
fs.writeFileSync(path.join(base,"export-acceptance.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(result));
