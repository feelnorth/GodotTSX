"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const ts=require("typescript"),{explicitMappings}=require("../tools/windows-v8-acceptance-package/kit/cli.cjs");
const root=path.resolve(__dirname,".."),base=path.join(root,".generated-checks/v8-exception-location");
const profile = process.argv.find(arg => arg.startsWith("--binding-profile="))?.split("=")[1] || "speed";
const runtime=process.argv.includes("--test-probes")?"test-probes":"release";
const { windowsV8RuntimeArtifactDefinition, assertNativeRuntimeArtifactProvenance, windowsV8RuntimeBuildInputPaths } =
  require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, testProbes: runtime === "test-probes" });
const dll = def.artifactPath;
const { commonHost } = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
const host = commonHost.realPath;
const output=path.join(base,`native-errors-${profile}-${runtime}-${Date.now()}-${process.pid}`),project=path.join(output,"project");
const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write=(file,data)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,typeof data==="string"?data:JSON.stringify(data,null,2)+"\n");};
const provenance=JSON.parse(fs.readFileSync(dll+".provenance.json","utf8"));assert.equal(hash(dll),provenance.artifactSha256);
assertNativeRuntimeArtifactProvenance({ root, ...def, expectedBuild: def.build, buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
assert.equal(hash(host), commonHost.sha256);
fs.mkdirSync(output,{recursive:true});
fs.cpSync(path.join(root,"tools/windows-v8-acceptance-package/kit/starter"),project,{recursive:true});
fs.appendFileSync(path.join(project, "project.godot"), "\n[godottsx]\ndebugger/auto_start_cdp=false\n");
const sdkInput = path.join(output, "sdk-input");
write(path.join(sdkInput, "entry.js"), '"use strict";\n');
require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs").buildMiniGameJsResources({
  root, sourceDir: sdkInput, outputDir: path.join(project, "bundle"), bindingProfile: profile, commercial: true,
});
write(path.join(project,".godot/extension_list.cfg"),"res://addons/godottsx_runtime/runtime.gdextension\n");
write(path.join(project,".godot/global_script_class_cache.cfg"),"list=[]\n");
const target=path.join(project,"addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(dll,target);
const source=`import { gdclass, Label } from "godottsx/godot";
import { other, deep } from "./Fault";
const state = globalThis as any;
@gdclass({ name: "Player", base: "Node3D", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", lifecycle: ["start", "update", "dispose"] })
export class Player {
  owner: any;
  start(context: any) {
    if (context.readCounters) return { stackGetterCalls: state.stackGetterCalls, prepareCalls: state.prepareCalls };
    this.owner = context.object;
    const label = new Label(); label.text = "Native diagnostics"; this.owner.addChild(label);
  }
  update() {}
  dispose() {}
  throwDiagnosticsProbe(context: any) {
    state.stackGetterCalls = 0; state.prepareCalls = 0;
    (Error as any).stackTraceLimit = 10; (Error as any).prepareStackTrace = undefined;
    switch (context.kind) {
      case "ordinary": throw new Error("ORDINARY_DIAGNOSTIC");
      case "other": other(); break;
      case "getter": {
        const error = new Error("GETTER_DIAGNOSTIC");
        Object.defineProperty(error, "stack", { get() { state.stackGetterCalls++; throw new Error("GETTER_MUST_NOT_RUN"); } });
        throw error;
      }
      case "prepare": {
        (Error as any).prepareStackTrace = () => { state.prepareCalls++; throw new Error("PREPARE_MUST_NOT_RUN"); };
        throw new Error("PREPARE_DIAGNOSTIC");
      }
      case "primitive": throw "PRIMITIVE_DIAGNOSTIC";
      case "receiver": this.owner.getChildCount.call({}); break;
      case "zero": (Error as any).stackTraceLimit = 0; throw new Error("ZERO_LIMIT_DIAGNOSTIC");
      case "deep": deep(64); break;
    }
  }
}
`;
const fault=`export function other(): never {
  throw new Error("OTHER_MODULE_DIAGNOSTIC");
}
export function deep(count: number): never {
  if (count > 0) return deep(count - 1);
  throw new Error("DEEP_DIAGNOSTIC");
}
`;
const sources={Player:source,Fault:fault,bootstrap:fs.readFileSync(path.join(project,"src/bootstrap.ts"),"utf8"),entry:fs.readFileSync(path.join(project,"src/entry.ts"),"utf8")};
for(const[name,text]of Object.entries(sources)){
  write(path.join(project,`src/${name}.ts`),text);
  const built=ts.transpileModule(text,{fileName:`${name}.ts`,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,experimentalDecorators:true,sourceMap:true,inlineSources:true}});
  write(path.join(project,`bundle/${name}.js`),built.outputText);
  write(path.join(project,`bundle/${name}.js.map`),explicitMappings(JSON.parse(built.sourceMapText),`${name}.js`,`src/${name}.ts`,0));
}
const {files}=require("../tools/windows-v8-acceptance-package/kit/cli.cjs");
write(path.join(project,"bundle/godottsx.bundle.json"),{name:"native-exception-diagnostics",entry:"entry.js",moduleFormat:"commonjs",modules:files(path.join(project,"bundle")).filter(file=>file.endsWith(".js")).map(file=>path.relative(path.join(project,"bundle"),file).replace(/\\/g,"/")),sourceMaps:Object.keys(sources).map(name=>`${name}.js.map`),scripts:[{className:"Player",source:"res://src/Player.ts"}],runtimeContract:"godottsx-jsenv-v1",supportedBackends:["v8"]});
write(path.join(project,"run.gd"),`extends SceneTree
func _init() -> void: call_deferred("_run")
func _run() -> void:
  var scene: Node = load("res://main.tscn").instantiate()
  root.add_child(scene)
  for index in range(5): await process_frame
  var runtime: Node = scene.get_node("GodotTSXRuntime")
  var records: Dictionary = runtime.get_runtime_snapshot().get("scriptRecords", {})
  if records.size() != 1:
    printerr("diagnostic_instance_missing")
    quit(1)
    return
  var handle: String = String(records.keys()[0])
  var rows: Array = []
  for kind in ["ordinary", "other", "getter", "prepare", "primitive", "receiver", "zero", "deep"]:
    var payload := {"handle": handle, "className": "Player", "sourcePath": "res://src/Player.ts", "kind": kind}
    var dispatched: Dictionary = runtime.dispatch_behaviour_event({"type": "godot.behaviour.debug_probe", "payload": payload})
    var diagnostics: Array = runtime.get_recent_diagnostics()
    payload["readCounters"] = true
    var counters: Dictionary = runtime.dispatch_behaviour_event({"type": "godot.behaviour.start", "payload": payload})
    rows.append({"kind": kind, "result": dispatched, "diagnostic": diagnostics.back() if diagnostics.size() else {}, "counters": counters})
  print("native_exception_locations:" + JSON.stringify({"rows": rows, "health": runtime.get_runtime_health()}))
  scene.free()
  await process_frame
  quit(0)
`);
const run=cp.spawnSync(host,["--headless","--path",project,"--script","res://run.gd"],{cwd:project,encoding:"utf8",windowsHide:true,timeout:90000,maxBuffer:16*1024*1024,
 env:{...process.env,GODOTTSX_INSPECTOR_PORT:"",GODOTTSX_EXPECTED_RUNTIME_ENGINE:"v8",APPDATA:path.join(output,"user-home")}});
const text=(run.stdout||"")+(run.stderr||"");write(path.join(output,"output.log"),text);
const line=text.split(/\r?\n/).find(line=>line.startsWith("native_exception_locations:"));const data=line?JSON.parse(line.slice("native_exception_locations:".length)):null;
const report={passed:false,runtime,dllSha256:provenance.artifactSha256,hostSha256:hash(host),process:{status:run.status,error:run.error?String(run.error):null,signal:run.signal},data,formalBenchmark:false,timingCollected:false};
try{
 assert.ifError(run.error);assert.equal(run.status,0,text.slice(-3000));assert.ok(data);assert.equal(data.rows.length,8);
 const expected={ordinary:["Player",source,"ORDINARY_DIAGNOSTIC"],other:["Fault",fault,"OTHER_MODULE_DIAGNOSTIC"],getter:["Player",source,'new Error("GETTER_DIAGNOSTIC")'],prepare:["Player",source,'new Error("PREPARE_DIAGNOSTIC")'],zero:["Player",source,'new Error("ZERO_LIMIT_DIAGNOSTIC")'],deep:["Fault",fault,'new Error("DEEP_DIAGNOSTIC")']};
 const find=(value,key)=>{if(value&&typeof value==="object"){if(Object.hasOwn(value,key))return value[key];for(const child of Object.values(value)){const found=find(child,key);if(found!==undefined)return found;}}};
 for(const row of data.rows){
   assert.equal(row.result.ok,false,row.kind);assert.equal(find(row.counters,"stackGetterCalls"),0,row.kind);assert.equal(find(row.counters,"prepareCalls"),0,row.kind);
   const frames=row.diagnostic.stackFrames||[];assert.ok(frames.length<=16,row.kind);assert.ok(row.diagnostic.stack,row.kind);
   if(expected[row.kind]){
     const [file,body,marker]=expected[row.kind],expectedLine=body.split("\n").findIndex(line=>line.includes(marker))+1;
     const frame=frames.find(frame=>frame.sourcePath===`res://src/${file}.ts`&&frame.line===expectedLine&&frame.sourceMapResolved===true);
     assert.ok(frame,`${row.kind}未正确映射`);
     assert.equal(row.diagnostic.sourcePath,`res://src/${file}.ts`,`${row.kind}诊断导航文件`);
     assert.equal(row.diagnostic.line,expectedLine,`${row.kind}诊断导航行`);
   }
 }
 assert.equal(data.health.quickjs.v8InspectorDebugHook.enabled,false,"无需启用inspector才可诊断");
 assert.equal(hash(dll),provenance.artifactSha256);report.passed=true;
}catch(error){report.failure=String(error.stack||error);}
write(path.join(output,"result.json"),report);console.log(JSON.stringify({passed:report.passed,output,sha256:report.dllSha256,failure:report.failure}));if(!report.passed)process.exitCode=1;
