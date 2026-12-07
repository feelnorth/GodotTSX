"use strict";
// Fixed non-timing public API correctness fixture. No benchmark/ETW entry.
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),argv=process.argv.slice(2);
assert.ok(argv.every(a=>a==="--test-probes"||/^--binding-profile=(compact|speed)$/.test(a)));
assert.equal(new Set(argv.map(a=>a.split("=")[0])).size,argv.length);
const bindingProfile=argv.find(a=>a.startsWith("--binding-profile="))?.split("=")[1]||"compact",testProbes=argv.includes("--test-probes");
const defs=require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"),a=defs.windowsV8RuntimeArtifactDefinition(root,{bindingProfile,testProbes});
const fresh=defs.assertNativeRuntimeArtifactFresh({root,artifactPath:a.artifactPath,artifactLabel:a.artifactLabel,requireProvenance:true,expectedBuild:a.build,buildInputPaths:defs.windowsV8RuntimeBuildInputPaths(root)});assert.equal(fresh.fresh,true);
const hash=p=>crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"),dllHash=hash(a.artifactPath);
const admission=process.env.GODOTTSX_OFFICIAL_GODOT_BIN
  ? require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost()
  : require("../tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs").inspectCanonicalAdmission({bindingProfile});
if (!process.env.GODOTTSX_OFFICIAL_GODOT_BIN) {
  assert.equal(admission.artifactsValid,true);assert.equal(admission.preSamplingVersionQualified,true);
  assert.equal(admission.commonHostProvenance.v8Dependency.kind,"shared-godottsx-v8");
}
const host=admission.commonHost.realPath;assert.equal(hash(host),admission.commonHostProvenance.artifactSha256);
const out=path.join(root,".generated-checks/v8-container-receiver-once",Date.now()+"-"+bindingProfile+"-"+(testProbes?"probes":"release")),project=path.join(out,"project");fs.mkdirSync(project,{recursive:true});
const write=(p,data)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data,{flag:"wx"});};
const modules=["godottsx/generated/godot.typed.generated.js","godottsx/generated/godot.typed.ids.js","godottsx/generated/godot.full.generated.js","godottsx/generated/godot.full.ids.js","godottsx/godot-typed-api.js","godottsx/godot-typed-internal.js","godottsx/godot-runtime-context.js","godottsx/godot-native-containers.js","godottsx/godot-variant-types.js"];
const sdkSourceManifest=require("./helpers/v8-current-sdk.cjs")(root,path.join(project,"bundle"),modules,bindingProfile);
write(path.join(project,"bundle/entry.js"),fs.readFileSync(path.join(__dirname,"fixtures/v8-container-receiver.cjs")));
write(path.join(project,"bundle/godottsx.bundle.json"),JSON.stringify({name:"container-receiver-correctness",entry:"entry.js",healthCheckFunction:"__containerReceiverHealth",modules:["entry.js",...modules],runtimeContract:"godottsx-jsenv-v1",supportedBackends:["v8"]}));
write(path.join(project,"addons/runtime/runtime.dll"),fs.readFileSync(a.artifactPath));
write(path.join(project,"addons/runtime/runtime.gdextension"),'[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.debug.x86_64="res://addons/runtime/runtime.dll"\nwindows.release.x86_64="res://addons/runtime/runtime.dll"\n');
write(path.join(project,".godot/extension_list.cfg"),'res://addons/runtime/runtime.gdextension\n');
write(path.join(project,".godot/global_script_class_cache.cfg"),'list=[]\n');
write(path.join(project,"project.godot"),'config_version=5\n[application]\nconfig/name="GodotTSX Benchmark Core"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
write(path.join(project,"tests/ref_gc.gd"),`extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime = ClassDB.instantiate("GodotTSXRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/godottsx.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  if not loaded.get("ok",false):
    print("container_receiver_error:"+JSON.stringify(loaded)); quit(1); return
  var result = runtime.call_ts_instance("receiver.check",{})
  var native_checks = ${testProbes?'runtime.run_v8_native_variant_container_self_test(100000)':'{"ok":true,"notRequested":true}'}
  runtime.dispose_runtime()
  print("container_receiver_result:"+JSON.stringify({"result":result,"nativeChecks":native_checks,"health":runtime.get_runtime_health()}))
  runtime.free()
  quit(0 if result.get("ok",false) and native_checks.get("ok",false) else 1)
`);
const {buildStartupEnvironment,prepareStartupEnvironment}=require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const env=buildStartupEnvironment("godottsx",path.join(out,"identity"),process.env,{GODOTTSX_ENGINE_TYPED_HOST_MODE:"engine-typed-host-required"});prepareStartupEnvironment(env,"godottsx");
const launch=require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({executable:host,args:["--headless","--path",project,"--script","res://tests/ref_gc.gd","--quit-after","600"],cwd:root});
const command=["-NoProfile","-NonInteractive","-File",path.join(__dirname,"helpers/run-bounded-godot-diagnostic.ps1"),"-GodotExecutable",launch.executable,"-ProjectDirectory",project,"-OutputDirectory",out,...(launch.packed?["-PackedValidation"]:[])];
const r=cp.spawnSync("powershell.exe",command,{env,cwd:root,encoding:"utf8",windowsHide:true,timeout:80000,maxBuffer:4*1024*1024});
write(path.join(out,"controller.log"),(r.stdout||"")+(r.stderr||""));
const stdout=fs.existsSync(path.join(out,"stdout.log"))?fs.readFileSync(path.join(out,"stdout.log"),"utf8"):"",stderr=fs.existsSync(path.join(out,"stderr.log"))?fs.readFileSync(path.join(out,"stderr.log"),"utf8"):"";
const result=stdout.match(/container_receiver_result:([^\r\n]+)/)?.[1],report=result?JSON.parse(result):null;
const knownHostDiagnostics=["ERROR: Failed to read the root certificate store.","   at: OS_Windows::get_system_ca_certificates (platform\\windows\\os_windows.cpp:2570)"];
const stderrLines=stderr.split(/\r?\n/).map(line=>line.trimEnd()).filter(Boolean);
const knownHostDiagnosticOnly=stderrLines.length===knownHostDiagnostics.length&&knownHostDiagnostics.every((line,index)=>stderrLines[index]===line);
const evidence={bindingProfile,testProbes,dllSha256:dllHash,hostSha256:hash(host),hostInputFingerprint:admission.commonHostProvenance.inputFingerprint,runtimeProvenance:fresh.provenance,sdkSourceManifest,controllerExitCode:r.status,report,stderr,knownHostDiagnosticOnly,formalBenchmark:false,timingCollected:false,controllerError:r.error?.message??null};write(path.join(out,"evidence.json"),JSON.stringify(evidence,null,2)+"\n");
console.log("container-receiver-evidence: "+path.join(out,"evidence.json"));assert.equal(r.status,0,r.stderr);assert.ok(knownHostDiagnosticOnly||stderrLines.length===0,`unexpected stderr: ${stderr}`);assert.doesNotMatch(stdout,/SCRIPT ERROR:|^ERROR:/m);assert.ok(report,stdout);assert.equal(report.result.ok,true,report.result.error);assert.equal(report.nativeChecks.ok,true);if(testProbes)assert.equal(report.nativeChecks.mutatorRegistryChecks,true);
assert.equal(hash(a.artifactPath),dllHash);assert.equal(hash(path.join(project,"addons/runtime/runtime.dll")),dllHash);
console.log(JSON.stringify({passed:true,bindingProfile,testProbes,checks:report.result.checks.length,nativeChecks:report.nativeChecks.ok,out}));
