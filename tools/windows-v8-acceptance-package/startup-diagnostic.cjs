"use strict";
// 默认只准备。实际执行须新的、仅限一个Host的非计时诊断授权；没有正式入口。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {files}=require("./kit/cli.cjs");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const proposal=path.join(base,"startup-diagnostic-proposal-v2"),fixture=path.join(proposal,"project");
const failed=path.join(root,".generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261030T073234Z-274588/slot-1/godotjs/project/benchmark");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const textHash=text=>crypto.createHash("sha256").update(text).digest("hex");
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n",{flag:"wx"});
const mode=process.argv[2]||"--prepare";assert.ok(["--prepare","--execute-once"].includes(mode));
if(mode==="--prepare"){
  assert.ok(!fs.existsSync(proposal));fs.mkdirSync(fixture,{recursive:true});
  const original=fs.readFileSync(path.join(failed,"benchmark_runner.ts"),"utf8");
  assert.equal(textHash(original),"a79320b33207484175c8b06f409d8e3289fd3f3efb4a2391f6809e0139aa4207");
  const begin=original.indexOf("function captureWindowsProcessScheduling(applyPolicy) {"),end=original.indexOf("\nfunction avg(",begin);assert.ok(begin>0&&end>begin);
  const capture=original.slice(begin,end),imports=original.match(/const \{[\s\S]+?\} = require\("godot"\);/)[0];
  const script='"use strict";\n'+imports+'\nclass StartupProbe extends Node {\n  capture_pre() { return JSON.stringify(captureWindowsProcessScheduling(true)); }\n  capture_post() { return JSON.stringify(captureWindowsProcessScheduling(false)); }\n}\n'+capture+'\nexports.default = StartupProbe;\n';
  assert.ok(!script.includes("Time.get_ticks_usec")&&!script.includes("createSample(")&&!script.includes("SCENARIOS"));
  // 直接复用原正式runner的release布局，不手工重建缓存JS与源文件的映射。
  const producer="tools/windows-v8-benchmark-core/godotjs-runner.cjs";
  const {createGodotJsBenchmarkProject}=require("../windows-v8-benchmark-core/godotjs-runner.cjs");
  const layout=createGodotJsBenchmarkProject({projectDir:fixture,buildType:"template-release-headless"});
  assert.equal(layout.layoutMode,"template-release-javascript-export-layout");
  assert.ok(layout.runnerScript.endsWith("benchmark_runner.ts"));assert.ok(layout.compiledRunnerScript.endsWith("benchmark_runner.js"));
  fs.writeFileSync(layout.runnerScript,script);fs.writeFileSync(layout.compiledRunnerScript,script);
  assert.equal(sha(layout.runnerScript),sha(layout.compiledRunnerScript));
  assert.equal(sha(layout.evidenceExtension.libraryPath),"4e8a63ed223541af6a8707792c832c7f4199ea35bd010ac96ca72d291d307e66");
  const config=path.join(fixture,"project.godot");fs.writeFileSync(config,fs.readFileSync(config,"utf8").replace('run/main_scene="res://main.tscn"',""));
  const driver=`extends SceneTree
var stages: Array[String] = []
func _init() -> void:
  call_deferred("_run")
func _mark(stage: String) -> void:
  stages.append(stage)
  var out := FileAccess.open(OS.get_environment("GODOTTSX_STAGE_LOG"), FileAccess.WRITE)
  if out == null:
    push_error("stage checkpoint open failed")
    quit(2)
    return
  out.store_string(JSON.stringify(stages))
  out.flush()
  out.close()
  print("startup_stage:" + stage)
func _run() -> void:
  _mark("driver_ready")
  _mark("godotjs_load_begin")
  var script = load("${layout.resourcePath}")
  if script == null:
    quit(3)
    return
  var probe = script.new()
  if probe == null:
    quit(4)
    return
  root.add_child(probe)
  _mark("godotjs_load_end")
  _mark("pre_capture_begin")
  var pre = JSON.parse_string(String(probe.call("capture_pre")))
  if not pre is Dictionary:
    quit(5)
    return
  _mark("pre_capture_end")
  _mark("post_capture_begin")
  var post = JSON.parse_string(String(probe.call("capture_post")))
  if not post is Dictionary:
    quit(6)
    return
  _mark("post_capture_end")
  var sample := {"schema": "godotjs-startup-no-business-v2", "processId": OS.get_process_id(), "processScheduling": {"pre": pre, "post": post}, "timingCollected": false, "businessRounds": 0}
  var evidence = ClassDB.instantiate("GodotTSXBenchmarkEvidence")
  _mark("raw_publish_begin")
  if not evidence.publish_raw_sample(JSON.stringify(sample)):
    quit(7)
    return
  _mark("raw_publish_acknowledged")
  _mark("shutdown_begin")
  quit(0)
`;
  fs.writeFileSync(path.join(fixture,"driver.gd"),driver);
  const host=path.join(root,".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
  assert.equal(sha(host),"b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9");
  const plan={schema:"godotjs-startup-no-business-v2",preparedOnly:true,executionAuthorized:false,maximumHostProcesses:1,timeoutMilliseconds:120000,
    policy:{processorAffinityMask:"0xfff",priorityClass:"High"},minimumPhysicalAndCommitBytes:2147483648,formalBenchmark:false,timingCollected:false,businessRounds:0,retriesAllowed:false,
    host:path.relative(root,host),hostSha256:sha(host),originalCaptureFunctionSha256:textHash(capture),captureFunctionVerbatim:true,
    sourceLayout:{producer,producerSha256:sha(path.join(root,producer)),resourcePath:layout.resourcePath,source:path.relative(fixture,layout.runnerScript),compiled:path.relative(fixture,layout.compiledRunnerScript),scriptsIdentical:true},
    fixtureFiles:files(fixture).map(file=>({path:path.relative(fixture,file),sha256:sha(file)})),
    interpretation:"失败时只定位最后持久化阶段；通过只说明启动／快照／发布链当前可用，不证明原超时唯一原因，也不自动授权正式重跑。"};
  write(path.join(proposal,"plan.json"),plan);console.log(JSON.stringify({preparedOnly:true,hostLaunched:false,fixtureFiles:plan.fixtureFiles.length,originalCaptureFunctionSha256:plan.originalCaptureFunctionSha256}));
}else{
  const permit=JSON.parse(fs.readFileSync(path.join(base,"startup-diagnostic-v2-authorization.json"),"utf8"));
  assert.equal(permit.authorized,true);assert.equal(permit.scope,"godotjs-startup-no-business-v2");assert.equal(permit.maximumHostProcesses,1);assert.equal(permit.retriesAllowed,false);assert.ok(permit.trustedUserAnswer?.trim());
  const plan=JSON.parse(fs.readFileSync(path.join(proposal,"plan.json"),"utf8"));assert.equal(sha(path.join(root,plan.host)),plan.hostSha256);
  for(const item of plan.fixtureFiles)assert.equal(sha(path.join(fixture,item.path)),item.sha256);
  assert.equal(sha(path.join(root,plan.sourceLayout.producer)),plan.sourceLayout.producerSha256);
  assert.equal(sha(path.join(fixture,plan.sourceLayout.source)),sha(path.join(fixture,plan.sourceLayout.compiled)));
  const output=path.join(base,"startup-diagnostic-once-v2");assert.ok(!fs.existsSync(output));fs.mkdirSync(output);write(path.join(output,"attempt.json"),{authorized:true,maximumHostProcesses:1,retriesAllowed:false,authorizationSha256:sha(path.join(base,"startup-diagnostic-v2-authorization.json")),planSha256:sha(path.join(proposal,"plan.json"))});
  const project=path.join(output,"project");fs.cpSync(fixture,project,{recursive:true});
  const raw=path.join(output,"raw.json"),stageLog=path.join(output,"stages.json");
  const {buildStartupEnvironment,prepareStartupEnvironment}=require("../windows-v8-benchmark-core/startup-environment.cjs");
  const env=buildStartupEnvironment("godotjs",raw,process.env,{GODOTTSX_STAGE_LOG:stageLog});prepareStartupEnvironment(env,"godotjs");
  const {runWindowsScheduledProcessSync,captureWindowsProcessScheduling}=require("../windows-v8-benchmark-core/windows-process-scheduling.cjs");
  const system=captureWindowsProcessScheduling(process.pid,null,{includeResources:true,includeAncestry:false}).resourceEvidence.system;
  const resourcePassed=BigInt(system.availablePhysicalBytes)>=BigInt(plan.minimumPhysicalAndCommitBytes)&&BigInt(system.commitLimitBytes)-BigInt(system.committedBytes)>=BigInt(plan.minimumPhysicalAndCommitBytes);
  write(path.join(output,"resource-admission.json"),{passed:resourcePassed,system,minimumPhysicalAndCommitBytes:plan.minimumPhysicalAndCommitBytes});assert.equal(resourcePassed,true,"原资源门未过，不启动或重试");
  let result,exception=null;
  try{result=runWindowsScheduledProcessSync({command:path.join(root,plan.host),args:["--headless","--path",project,"--script","res://driver.gd"],cwd:root,env,encoding:"utf8",timeoutMs:plan.timeoutMilliseconds,windowsHide:true,rawSamplePath:raw,policy:plan.policy});}catch(error){exception=String(error.stack||error);}
  fs.writeFileSync(path.join(output,"stdout.log"),result?.stdout||"");fs.writeFileSync(path.join(output,"stderr.log"),result?.stderr||"");
  const sample=fs.existsSync(raw)?JSON.parse(fs.readFileSync(raw,"utf8")):null;
  const stages=fs.existsSync(stageLog)?JSON.parse(fs.readFileSync(stageLog,"utf8")):[];
  const record={passed:!exception&&!result?.error&&result?.status===0&&result?.jobEvidenceComplete===true&&sample?.timingCollected===false&&sample?.businessRounds===0,
    status:result?.status??null,error:exception||String(result?.error?.stack||result?.error||""),stages,lastCompletedStage:stages.at(-1)||null,
    sample,scheduling:result?.scheduling??null,jobEvidence:result?.jobEvidence??null,hostSha256:plan.hostSha256,maximumHostProcesses:1,formalBenchmark:false,businessRounds:0,timingCollected:false,retries:0};
  write(path.join(output,"result.json"),record);console.log(JSON.stringify({...record,sample:undefined,scheduling:undefined,jobEvidence:undefined}));assert.equal(record.passed,true);
}
