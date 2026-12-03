"use strict";
// c88a封存资格只读接线；不执行业务，不改原采样与统计。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
module.exports=({root,dir,expected,sha,git})=>{
  const read=file=>JSON.parse(fs.readFileSync(file,"utf8")),rel=file=>path.relative(root,file).replaceAll("\\","/");
  const protectedPaths=new Set(git("ls-files","-c","-o","--exclude-standard").split(/\r?\n/).filter(file=>file&&fs.existsSync(file)&&fs.statSync(file).isFile()));
  function checked(row){assert.ok(!path.isAbsolute(row.path)&&!row.path.split(/[\\/]/).includes(".."));const file=path.join(root,row.path);assert.equal(sha(file),row.sha256,row.path);protectedPaths.add(row.path);return file;}
  function local(name){const file=path.join(dir,name);protectedPaths.add(rel(file));return read(file);}
  const delivery=local("delivery.json"),seal=local("candidate-seal.json"),archive=local("archive-result.json"),maintenance=local("formal-maintenance-drain.json");
  assert.equal(delivery.passed,true);assert.equal(seal.passed,true);assert.equal(archive.passed,true);assert.equal(maintenance.passed,true);assert.deepEqual(maintenance.activeMaintenance,[]);
  assert.equal(delivery.currentDllPerformanceVerified,false);assert.equal(delivery.currentDllLongSessionVerified,false);assert.equal(delivery.newFormalRuns,0);
  for(const item of [...delivery.records,...delivery.documents])checked({path:delivery.records.includes(item)?rel(path.join(dir,item.path)):item.path,sha256:item.sha256});
  assert.equal(git("branch","--show-current"),delivery.branch);assert.equal(git("rev-parse","HEAD"),delivery.head);assert.equal(git("rev-parse","main"),delivery.main);
  const kit=path.join(dir,"JsBradge-c88a-Windows-x64"),manifest=read(checked({path:rel(path.join(kit,"kit-manifest.json")),sha256:delivery.kitManifestSha256}));
  assert.equal(manifest.runtimeSha256,expected.releaseSha256);assert.equal(manifest.sourceFingerprint,expected.sourceFingerprint);assert.equal(manifest.packageWorkflowVerified,true);
  for(const item of manifest.files)checked({path:rel(path.join(kit,item.path)),sha256:item.sha256});
  checked({path:rel(path.join(dir,delivery.zip.path)),sha256:delivery.zip.sha256});
  const q=read(path.join(kit,"qualification/current.json"));assert.equal(q.originalCorrectnessChecks.passed,true);assert.equal(q.originalCorrectnessChecks.count,14);
  assert.equal(q.exceptionChecks.total,16);assert.equal(q.fullNonTiming.passed,true);assert.equal(q.fullNonTiming.metricsCompared,2560);assert.equal(q.fullNonTiming.pinComparisons,960);
  const qa=local("qa-1793340958582-76624/qa-result.json");assert.equal(qa.passed,true);assert.equal(qa.results.length,14);assert.ok(qa.results.every(row=>row.status===0&&!row.error));
  const comparison=local("full-source-and-counts.json");assert.equal(comparison.passed,true);assert.equal(comparison.probeWindows,160);assert.equal(comparison.rawMetricsPerWindow,16);
  const products=delivery.products.map((p,index)=>({...p,mode:index?"test-probes":"release",runtime:index?"test-probes":"release",dll:p.path}));
  for(const [index,p]of products.entries()){
    assert.equal(p.sha256,index?expected.probesSha256:expected.releaseSha256);assert.equal(p.sourceFingerprint,expected.sourceFingerprint);
    checked({path:p.path,sha256:p.sha256});const provenance=read(checked({path:p.path+".provenance.json",sha256:p.provenanceSha256}));
    assert.equal(fs.statSync(path.join(root,p.path)).nlink,1);assert.equal(provenance.artifactSha256,p.sha256);assert.equal(provenance.sourceCount,109);assert.equal(provenance.buildInputCount,1273);
    assert.deepEqual(provenance.build,{platform:"windows",arch:"x86_64",target:"template_release",runtimeVariant:"v8",lifetimeBackend:"engine-object-host-v1",testProbes:index===1,bindingProfile:"speed",directEngineCalls:false,valueFast:false});
    for(const item of [...provenance.sources,...provenance.buildInputs])checked(item);
    const folder=p.mode+"-full-nontiming-v2/",execution=local(folder+"execution.json"),report=local(folder+"report.json"),audit=local(folder+"source-audit.json"),policy=local(folder+"scheduling-applied.json");
    assert.equal(execution.status,0);assert.equal(execution.signal,null);assert.equal(execution.limitReason,null);assert.equal(execution.dllSha256,p.sha256);assert.equal(execution.hostSha256,expected.hostSha256);
    assert.equal(execution.timingCollected,false);assert.equal(execution.originalEntryUnchanged,true);assert.equal(execution.sourceDllUnchanged,true);assert.ok(execution.peakObservedWorkingSetBytes<=1073741824);
    assert.equal(report.ok,true);assert.equal(report.captures.length,642);assert.equal(report.result.rounds.length,40);assert.ok(report.result.rounds.every(row=>row.results.length===25));
    assert.equal(audit.originalScenarioBodiesAndCleanupVerbatim.length,43);assert.equal(audit.sdkCopiesSha256Verified,17);assert.equal(audit.scenarioClockCallsRemaining,0);
    checked({path:rel(path.join(dir,folder+"execution.log")),sha256:execution.outputSha256});assert.equal(policy.applied.priorityClass,"High");assert.equal(policy.applied.processorAffinityMask,"0xfff");
  }
  checked({path:"native/jsbradge_runtime/backends/v8/v8_runtime.cpp",sha256:expected.sourceSha256});
  checked({path:".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe",sha256:expected.hostSha256});
  checked({path:".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib",sha256:"ec6f1b21cc840ce8a61750d680913adb1ea9151ac97e2d819cfb40f35c67ecdb"});
  checked({path:"native/jsbradge_benchmark_evidence/bin/windows/release/jsbradge_benchmark_evidence.dll",sha256:"4e8a63ed223541af6a8707792c832c7f4199ea35bd010ac96ca72d291d307e66"});
  const previous=read(checked({path:"artifacts/windows-v8-object-return-boundary/20261029-01/formal-before.json",sha256:"d7181c774d553e7dac8c8a4ee8cb903599597945ef0e4ee6bd11f8072e7f2a9e"}));
  const measurementTools=previous.files.filter(row=>row.path.startsWith("tools/windows-v8-benchmark-core/")||row.path.startsWith("tools/windows-v8-canonical-commercial/")||row.path==="tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  assert.equal(measurementTools.length,28);for(const item of measurementTools)checked(item);
  const contract=read(path.join(root,"tools/windows-v8-canonical-commercial/workload-contract.json"));
  assert.deepEqual({pairs:contract.sampling.processPairs,warmup:contract.sampling.warmupRounds,samples:contract.sampling.sampleRounds},{pairs:5,warmup:20,samples:20});
  for(const name of ["authorization.json","formal-controller-source.json","formal-maintenance-drain.json"])protectedPaths.add(rel(path.join(dir,name)));
  for(const name of ["tools/windows-v8-acceptance-package/formal.cjs","tools/windows-v8-acceptance-package/formal-qualification.cjs",".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json"])protectedPaths.add(name);
  return {final:delivery,products,protectedPaths,measurementTools};
};
