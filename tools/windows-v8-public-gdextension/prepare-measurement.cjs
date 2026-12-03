"use strict";

// This entry only captures/reviews inputs. It never launches Godot or a sample.
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-03");
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex"),sha=file=>hash(fs.readFileSync(file));
const read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+"\n",{flag:"wx"});
const paths=[
 "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs",
 "tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs",
 "tools/windows-v8-canonical-commercial/report-writer.cjs",
 "tools/windows-v8-canonical-commercial/workload-contract.json",
 "tools/windows-v8-canonical-commercial/workload-runtime-source.cjs",
 "tools/windows-v8-canonical-commercial/startup-preflight.cjs",
 "tools/windows-v8-canonical-commercial/startup-preflight.gd",
 "tools/windows-v8-benchmark-core/jsbradge-runner.cjs",
 "tools/windows-v8-benchmark-core/godotjs-runner.cjs",
 "tools/windows-v8-benchmark-core/run-windows-benchmark.cjs",
 "tools/windows-v8-benchmark-core/report-writer.cjs",
 "tools/windows-v8-benchmark-core/statistics.cjs",
 "tools/windows-v8-benchmark-core/scenario-contract.cjs",
 "tools/windows-v8-benchmark-core/windows-process-scheduling.cjs",
 "tools/engine-typed-host-build/validate-windows-stage.cjs",
 "tests/windows-v8-canonical-profile-admission-regression.cjs",
];
assert.equal(process.argv[2],"capture");
assert.ok(!fs.existsSync(base));fs.mkdirSync(base,{recursive:true});
const before=path.join(base,"before-tools");
const entries=paths.map(relative=>{
 const source=path.join(root,relative),target=path.join(before,relative);fs.mkdirSync(path.dirname(target),{recursive:true});
 fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);return {path:relative,sha256:sha(source)};
});
const seal=read(path.join(root,"artifacts/windows-v8-public-gdextension/20261030-02/final-seal.json"));
for(const [profile,expected] of [["release-v8-speed",seal.releaseSha256],["release-v8-speed-test-probes",seal.probeSha256]])
 assert.equal(sha(path.join(root,".generated-checks/native-runtime-speed/windows",profile,"jsbradge_runtime.dll")),expected);
write(path.join(base,"before.json"),{files:entries,releaseSha256:seal.releaseSha256,probeSha256:seal.probeSha256,
 priorSealSha256:sha(path.join(root,"artifacts/windows-v8-public-gdextension/20261030-02/final-seal.json")),formalRunsStarted:0,engineProcessesStarted:0});
console.log(JSON.stringify({captured:true,files:entries.length,base}));
