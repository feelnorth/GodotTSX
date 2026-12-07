"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const kit = path.resolve(process.argv[2] || path.join(root, "artifacts/windows-v8-acceptance-package/20261030-01/GodotTSX-0390-Windows-x64"));
const evidence = path.join(root, "artifacts/windows-v8-acceptance-package/20261030-01", `workflow-${Date.now()}-${process.pid}`);
const project = path.join(evidence, "独立 空格工程", "Game");
const output = path.join(evidence, "可分发 空格目录");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, data) => { fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file, JSON.stringify(data,null,2)+"\n"); };
fs.mkdirSync(evidence, { recursive: true });
const env = { ...process.env, NODE_PATH: "", APPDATA: path.join(evidence,"user-home"), XDG_CONFIG_HOME: path.join(evidence,"user-home/config") };
fs.mkdirSync(env.APPDATA,{recursive:true});
const result = { schema: "godottsx-windows-kit-workflow-v1", passed: false, kit, project, output, checks: [],
  nativeRuntimeChanged: false, formalBenchmarkRuns: 0, profiles: 0, longRuns: 0 };
let live;
function check(name, detail) { result.checks.push({name,passed:true,detail}); write(path.join(evidence,"progress.json"), result); }
function run(name, executable, args, expected=0) {
  const child = cp.spawnSync(executable,args,{cwd:evidence,env,encoding:"utf8",windowsHide:true,timeout:120000,maxBuffer:16*1024*1024});
  const output = (child.stdout||"")+(child.stderr||"");
  fs.writeFileSync(path.join(evidence,`${name}.log`), output);
  write(path.join(evidence,`${name}.process.json`),{executable,args,status:child.status,signal:child.signal,error:child.error?String(child.error):null});
  assert.ifError(child.error); assert.equal(child.status,expected,`${name}失败：见${evidence}`);
  return output;
}
const cli = (name,args,expected) => run(name,process.execPath,[path.join(kit,"cli.cjs"),...args],expected);
function marked(text, marker) {
  const line = text.split(/\r?\n/).find(line=>line.startsWith(marker));
  assert.ok(line,`缺少${marker}`); return JSON.parse(line.slice(marker.length));
}
function sessionSource() { return `extends SceneTree
var scene: Node
var previous := ""
func _init() -> void:
  call_deferred("_run")
func _state() -> Dictionary:
  var player: Node = scene.get_node("Player")
  var runtime: Node = scene.get_node("GodotTSXRuntime")
  return {"id": player.get_instance_id(), "children": player.get_child_count(), "label": String(player.get_child(0).text) if player.get_child_count() else "", "scriptCount": runtime.get_runtime_snapshot().get("scriptRecords", {}).size()}
func _run() -> void:
  scene = load("res://main.tscn").instantiate()
  root.add_child(scene)
  for index in range(6): await process_frame
  print("workflow_ready:" + JSON.stringify(_state()))
  while true:
    await process_frame
    if not FileAccess.file_exists("res://.godottsx/control.json"): continue
    var text := FileAccess.get_file_as_string("res://.godottsx/control.json")
    if text == previous: continue
    previous = text
    var command: Dictionary = JSON.parse_string(text)
    if command.type == "state":
      var state := _state()
      state["nonce"] = command.nonce
      print("workflow_state:" + JSON.stringify(state))
    elif command.type == "diagnostic":
      var runtime: Node = scene.get_node("GodotTSXRuntime")
      var records: Dictionary = runtime.get_runtime_snapshot().get("scriptRecords", {})
      var handle: String = String(records.keys()[0])
      var dispatched: Dictionary = runtime.dispatch_behaviour_event({"type": "godot.behaviour.debug_probe", "payload": {"handle": handle, "className": "Player", "sourcePath": "res://src/Player.ts"}})
      print("workflow_diagnostic:" + JSON.stringify({"result": dispatched, "diagnostics": runtime.get_recent_diagnostics()}))
    elif command.type == "stop":
      scene.free()
      await process_frame
      print("workflow_stopped")
      quit(0)
      return
`; }
async function main() {
  const manifest = json(path.join(kit,"kit-manifest.json"));
  result.runtimeSha256 = manifest.runtimeSha256; result.hostSha256 = manifest.hostSha256;
  result.kitManifestBefore = hash(path.join(kit,"kit-manifest.json"));
  cli("01-verify",["verify"]); check("独立包全部文件SHA",manifest.files.length);
  cli("02-create",["create",project]); check("新路径创建",project);
  const sourceFile = path.join(project,"src/Player.ts");
  const originalSource = fs.readFileSync(sourceFile,"utf8");
  const probeSource = originalSource.replace("  dispose()", '  throwDiagnosticsProbe(): never {\n    throw new Error("windows-kit-real-diagnostic");\n  }\n\n  dispose()');
  const throwLine = probeSource.split("\n").findIndex(line=>line.includes('throw new Error("windows-kit-real-diagnostic")'))+1;
  fs.writeFileSync(sourceFile,probeSource);
  cli("03-build",["build",project]); check("包内编译器及SDK构建",{typescript:manifest.typescriptVersion});
  const markerFile = path.join(project,".godottsx/built.json");
  const entryFile = path.join(project,"bundle/Player.js");
  const previousMarker = hash(markerFile), previousEntry = hash(entryFile);
  fs.appendFileSync(sourceFile,'\nconst invalidType: number = "must fail";\n');
  const typeFailure = cli("04-type-rejection",["build",project],1);
  assert.match(typeFailure,/TS2322/); assert.equal(hash(markerFile),previousMarker); assert.equal(hash(entryFile),previousEntry);
  fs.writeFileSync(sourceFile,probeSource); check("真实类型错误阻止发布且保留旧bundle",true);
  const createFailure = cli("05-no-overwrite",["create",project],1);
  assert.match(createFailure,/拒绝覆盖/); assert.equal(fs.readFileSync(sourceFile,"utf8"),probeSource); check("已存在工程拒绝覆盖",true);
  const smoke = marked(cli("06-run",["run",project,"--headless","--","--smoke"]),"godottsx_smoke:");
  assert.equal(smoke.label,"Hello TypeScript 0390"); assert.equal(smoke.scriptCount,1); assert.deepEqual(smoke.diagnostics,[]);
  check("TS脚本槽真实生命周期和原生Label",smoke);
  fs.mkdirSync(path.join(project,"tests")); fs.writeFileSync(path.join(project,"tests/session.gd"),sessionSource());
  let outputText="", pending="", exited=false, exitCode=null;
  const records=[];
  live=cp.spawn(path.join(kit,"bin/GodotHost.exe"),["--headless","--path",project,"--script","res://tests/session.gd"],{cwd:project,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  const onData=data=>{ const text=data.toString(); outputText+=text; pending+=text; let index; while((index=pending.indexOf("\n"))>=0){ records.push(pending.slice(0,index).replace(/\r$/,"")); pending=pending.slice(index+1); } fs.writeFileSync(path.join(evidence,"07-session.log"),outputText); };
  live.stdout.on("data",onData); live.stderr.on("data",onData); live.on("error",error=>{outputText+=String(error);exited=true;});
  live.on("exit",code=>{exited=true;exitCode=code;});
  const wait=async(marker,predicate=()=>true,from=0)=>{
    const end=Date.now()+45000;
    while(Date.now()<end){
      for(const line of records.slice(from)) if(line.startsWith(marker)){const value=JSON.parse(line.slice(marker.length));if(predicate(value))return value;}
      if(exited)throw new Error(`会话提前退出${exitCode}：${outputText.slice(-3000)}`);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw new Error(`等待${marker}超时：${outputText.slice(-3000)}`);
  };
  const control=type=>{const nonce=crypto.randomUUID();write(path.join(project,".godottsx/control.json"),{type,nonce});return nonce;};
  const initial=await wait("workflow_ready:"); assert.equal(initial.children,1); assert.equal(initial.scriptCount,1);
  control("diagnostic"); const diagnostic=await wait("workflow_diagnostic:");
  assert.equal(diagnostic.result.ok,false);
  const allFrames=[];
  const visit=value=>{if(value&&typeof value==="object"){if(value.sourceMapResolved===true)allFrames.push(value);for(const child of Object.values(value))visit(child);}};
  visit(diagnostic);
  const mapped=allFrames.find(frame=>frame.sourcePath==="res://src/Player.ts"&&frame.line===throwLine);
  write(path.join(evidence,"diagnostic.json"),{expectedThrowLine:throwLine,actual:diagnostic});
  result.nativeDiagnosticGatePassed=!!mapped;
  if(mapped)check("真实Runtime异常定位",{sourcePath:mapped.sourcePath,line:mapped.line,generatedLine:mapped.generatedLine});
  else { result.failedChecks=[{name:"真实Runtime异常定位",expectedThrowLine:throwLine,actualStackMissing:true}]; write(path.join(evidence,"progress.json"),result); }
  let offset=records.length;
  const changed=probeSource.replace("Hello TypeScript 0390","Reloaded TypeScript 0390");
  fs.writeFileSync(sourceFile,changed); cli("08-hot-build",["build",project]);
  const reload=await wait("godottsx_reload:",value=>value.ok===true,offset);
  assert.equal(reload.restoredInstanceCount,1);
  await new Promise(resolve=>setTimeout(resolve,400));
  let nonce=control("state"); const updated=await wait("workflow_state:",value=>value.nonce===nonce);
  assert.equal(updated.id,initial.id); assert.equal(updated.children,1); assert.equal(updated.label,"Reloaded TypeScript 0390");
  check("同一进程事务reload及原生identity保持",{pid:live.pid,reload,state:updated});
  offset=records.length;
  fs.appendFileSync(path.join(project,"bundle/entry.js"),"\n(function (\n");
  write(markerFile,{buildId:crypto.randomUUID(),intentionalBrokenCandidate:true});
  const rollback=await wait("godottsx_reload:",value=>value.ok===false,offset);
  assert.equal(rollback.rolledBack,true); assert.equal(rollback.runtimeReady,true);
  nonce=control("state"); const afterBad=await wait("workflow_state:",value=>value.nonce===nonce);
  assert.equal(afterBad.id,initial.id); assert.equal(afterBad.label,updated.label); assert.equal(afterBad.scriptCount,1);
  check("坏候选实际回滚并继续工作",{rollback,state:afterBad});
  offset=records.length; cli("09-restore-bundle",["build",project]);
  await wait("godottsx_reload:",value=>value.ok===true,offset); control("stop");
  const stopEnd=Date.now()+15000;while(!exited&&Date.now()<stopEnd)await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(exited,true); assert.equal(exitCode,0); live=null; check("会话正常结束",exitCode);
  // 分发恢复纯用户模板，只保留已验的文字修改，不含故意抛错的方法。
  fs.writeFileSync(sourceFile,originalSource.replace("Hello TypeScript 0390","Reloaded TypeScript 0390"));
  fs.mkdirSync(path.join(project,"assets"),{recursive:true});
  fs.mkdirSync(path.join(project,"scenes"),{recursive:true});
  fs.mkdirSync(path.join(project,"validation"),{recursive:true});
  write(path.join(project,"assets/message.json"),{text:"resources-survived-export"});
  fs.writeFileSync(path.join(project,"scenes/extra.tscn"),'[gd_scene format=3]\n[node name="ExtraResource" type="Node3D"]\n');
  fs.writeFileSync(path.join(project,"validation/resources.gd"),`extends SceneTree
func _init() -> void:
  var packed: PackedScene = load("res://scenes/extra.tscn")
  var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/message.json"))
  if packed == null or data.get("text", "") != "resources-survived-export":
    quit(1)
    return
  var node: Node = packed.instantiate()
  if node.name != "ExtraResource":
    quit(1)
    return
  node.free()
  print("godottsx_export_resources_passed")
  quit(0)
`);
  cli("10-export",["export",project,"--out",output]);
  const distribution=json(path.join(output,"distribution.json"));
  assert.equal(distribution.runtimeSha256,manifest.runtimeSha256); assert.equal(distribution.hostSha256,manifest.hostSha256);
  const exported=marked(run("11-distribution",path.join(output,"Game.exe"),["--headless","--","--smoke"]),"godottsx_smoke:");
  assert.equal(exported.label,"Reloaded TypeScript 0390"); assert.equal(exported.scriptCount,1); assert.deepEqual(exported.diagnostics,[]);
  check("独立分发exe及PCK真实运行",{distribution,smoke:exported});
  const resources=run("11b-distribution-resources",path.join(output,"Game.exe"),["--headless","--script","res://validation/resources.gd"]);
  assert.match(resources,/godottsx_export_resources_passed/);assert.doesNotMatch(resources,/\b(?:ERROR|SCRIPT ERROR):/);
  check("用户额外场景与数据资源随PCK真实加载",true);
  assert.equal(hash(path.join(kit,"kit-manifest.json")),result.kitManifestBefore);
  cli("12-verify-after",["verify"]); check("验收包及原二进制前后一致",true);
  result.otherWorkflowChecksPassed=true;
  result.passed=result.nativeDiagnosticGatePassed; write(path.join(evidence,"result.json"),result);
  console.log(JSON.stringify({passed:result.passed,evidence,checks:result.checks.length,failedChecks:result.failedChecks||[]}));
  if(!result.passed)process.exitCode=1;
}
main().catch(error=>{if(live)live.kill();result.error=String(error.stack||error);write(path.join(evidence,"result.json"),result);console.error(error.stack||error);process.exitCode=1;});
