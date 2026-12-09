"use strict";

// 从真实的 Godot 属性接口取值，比较 V8、原生晋升以及声明类型的往返转换。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runBundleOnce, runExportWindows, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { resolveGodotEditorExecutable } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "..");

async function verify(profile, mode) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "gdtsx-exports-"));
  const project = path.join(temp, "project");
  const write = (name, data) => {
    const file = path.join(project, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  try {
    const extension = "addons/godottsx_runtime/godottsx_runtime.gdextension";
    write(extension, fs.readFileSync(path.join(root, "godot-js-bridge-demo", extension)));
    write(".godot/extension_list.cfg", "res://" + extension + "\n");
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
    write("main.tscn", '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://driver.gd" id="1"]\n[node name="Main" type="Node"]\nscript = ExtResource("1")\n');
    write("scripts/Counter.ts", `import { GodotBehaviour, Node, gdclass, gdexport, gdsignal } from "godottsx/godot";
@gdclass({ name: "Counter", base: "Node" })
@gdsignal("measured", [])
export class Counter extends GodotBehaviour<Node> {
  @gdexport("int")
  shotValue: number = 1;
  @gdexport("float")
  rate: number = 0.5;
  @gdexport("string")
  caption: string = "";
  emitted: boolean = false;
  setValues(): void { this.shotValue = 9; this.rate = 7.25; this.caption = "changed"; }
  readRate(): number { return this.rate; }
  _process(dt: number): void {
    if (!this.emitted) {
      this.emitted = true;
      this.shotValue = 37;
      this.emitSignal("measured");
    }
  }
}`);
    write("scripts/RichFields.ts", `import { GodotBehaviour, Node, Vector3, gdclass, gdexport } from "godottsx/godot";
@gdclass({name:"RichFields",base:"Node"})
export class RichFields extends GodotBehaviour<Node> {
  @gdexport("Vector3")
  direction = new Vector3(0, 0, 0);
  @gdexport("NodePath")
  targetPath = "";
  @gdexport("PackedScene")
  sourceScene: unknown = null;
  @gdexport("PackedScene")
  selectedScene: unknown = null;
  @gdexport("float")
  amount = 1;
  OnPropertyChanged(name: string, value: unknown): void { console.log("CHANGED=" + name + "/" + this.amount); }
  setValues(): void {
    this.amount = 12;
    this.direction = new Vector3(3, 4, 5);
    this.targetPath = "../Other";
    this.selectedScene = this.sourceScene;
  }
}`);
    write("driver.gd", `extends Node
var counter
var fields
var frame := 0
func read_amount_on_worker(target: Node):
	var thread := Thread.new()
	thread.start(func(): return target.get("amount"))
	return thread.wait_to_finish()
func _ready():
	counter = Node.new()
	counter.set_script(preload("res://scripts/Counter.ts"))
	print("DEFAULT=", counter.get("shotValue"))
	fields = Node.new()
	fields.set_script(preload("res://scripts/RichFields.ts"))
	fields.set("amount", 3.0)
	var source = PackedScene.new()
	fields.set("sourceScene", source)
	add_child(counter)
	add_child(fields)
	counter.connect("measured", func(): print("REENTER=", counter.get("shotValue")))
	counter.call("setValues")
	print("SCALARS=", JSON.stringify([counter.shotValue, counter.get("rate"), counter.caption]))
	var copied = counter.duplicate()
	print("DUPLICATE=", copied.get("shotValue"))
	copied.free()
	var tween = create_tween()
	tween.pause()
	tween.tween_property(counter, "rate", 9.25, 1.0)
	tween.custom_step(0.5)
	print("TWEEN=", counter.get("rate"))
	tween.kill()
	counter.set("rate", 8.5)
	print("TS_READ=", counter.call("readRate"))
	fields.call("setValues")
	print("RICH=", fields.direction == Vector3(3,4,5), "/", fields.targetPath == NodePath("../Other"), "/", fields.selectedScene == source)
	print("PROPERTY_TYPES=", typeof(counter.shotValue) == TYPE_INT and typeof(counter.rate) == TYPE_FLOAT and typeof(counter.caption) == TYPE_STRING and typeof(fields.targetPath) == TYPE_NODE_PATH)
	fields.set("amount", 5.0)
	print("MISSING=", fields.get("missing_field") == null)
	fields.set("process_priority", 17)
	print("ENGINE=", fields.get("process_priority"))
	var rebound := Node.new()
	var rich_script = preload("res://scripts/RichFields.ts")
	rebound.set_script(rich_script)
	add_child(rebound)
	var initial_amount = rebound.get("amount")
	rebound.call("setValues")
	var before_refresh = read_amount_on_worker(rebound)
	var before = rebound.get("amount")
	print("WORKER_CACHE=", initial_amount == 1 and before_refresh == 1, "/", read_amount_on_worker(rebound) == 12)
	remove_child(rebound)
	rebound.set_script(null)
	rebound.set_script(rich_script)
	add_child(rebound)
	print("REREGISTER=", before == 12, "/", rebound.get("amount") == 1)
	rebound.free()
func _process(_dt):
	frame += 1
	if frame == 5:
		${mode === "dev" ? `var script: Script = fields.get_script()
		var changed := script.source_code.replace("amount = 1;", "reloadedAmount = 1;")
		script.source_code = changed
		script.reload(true)
		var names: Array = fields.get_property_list().map(func(p): return p.name)
		print("SCHEMA=", names.has(&"reloadedAmount"), "/", names.has(&"amount"))` : ""}
		get_tree().quit()
`);
    if (mode === "dev") {
      write("scripts/ReloadFields.ts", `import { GodotBehaviour, Node, gdclass, gdexport } from "godottsx/godot";
@gdclass({name:"ReloadFields", base:"Node"})
export class ReloadFields extends GodotBehaviour<Node> {
  amount = 1;
}`);
      write("cache-reload.gd", fs.readFileSync(path.join(__dirname, "fixtures/gdclass-exported-cache-reload.gd")));
      write("cache-reload.tscn", '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://cache-reload.gd" id="1"]\n[node name="Driver" type="Node"]\nscript = ExtResource("1")\n');
    }
    syncBinariesAndEditor(project, profile);
    let cwd = project, exe = resolveGodotEditorExecutable();
    if (mode === "dev") {
      await runBundleOnce(project, { profile, silent: true, sourcemap: true });
    } else {
      cwd = path.join(temp, "shipping");
      await runExportWindows(project, { profile, out: cwd, name: "Exports", silent: true, "gdclass-aot": true });
      const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx/aot-audit-report.json")));
      assert.equal(audit.summary.promotedGdClassCount, 1, JSON.stringify(audit.fallbackScripts));
      assert.match(JSON.stringify(audit.fallbackScripts), /EVENT_CALLBACK_REQUIRES_V8/);
      exe = path.join(cwd, "Exports.exe");
    }
    const run = spawnSync(exe, ["--headless", "--fixed-fps", "60", "--quit-after", "20"], { cwd, encoding: "utf8", timeout: 60000, windowsHide: true });
    const log = run.stdout + "\n" + run.stderr;
    assert.equal(run.status, 0, log);
    for (const marker of ["DEFAULT=1", 'SCALARS=[9,7.25,"changed"]', "DUPLICATE=9", "TWEEN=8.25",
      "TS_READ=8.5", "RICH=true/true/true", "PROPERTY_TYPES=true", "REENTER=37", "MISSING=true", "ENGINE=17",
      "WORKER_CACHE=true/true", "REREGISTER=true/true",
      ...(mode === "dev" ? ["SCHEMA=true/false"] : [])]) {
      assert.ok(log.includes(marker), log);
    }
    assert.deepEqual([...log.matchAll(/CHANGED=([^\r\n]*)/g)].map(x => x[1]), ["amount/5"], log);
    assert.doesNotMatch(log, /SCRIPT ERROR/, log);
    if (mode === "dev") {
      const probes = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, testProbes: true });
      for (const config of ["debug", "release"]) {
        fs.copyFileSync(path.resolve(root, probes.artifactPath), path.join(project, "addons/godottsx_runtime/bin/windows", config, "godottsx_runtime.dll"));
      }
      const run = spawnSync(exe, ["--headless", "--fixed-fps", "60", "--quit-after", "20", "res://cache-reload.tscn"],
        { cwd: project, encoding: "utf8", timeout: 60000, windowsHide: true });
      const output = run.stdout + "\n" + run.stderr;
      assert.equal(run.status, 0, output);
      assert.match(output, /^CACHE_RELOAD=true\/1\/0\/1\/0\r?$/m, output);
      assert.doesNotMatch(output, /SCRIPT ERROR/, output);
      console.log("[PASS] reload cache", profile, "0 -> 1 -> 0");
    }
    console.log("[PASS] exported fields", profile, mode);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
}

(async () => {
  for (const profile of process.argv[2] ? [process.argv[2]] : ["compact", "speed"]) {
    for (const mode of process.argv[3] ? [process.argv[3]] : ["dev", "cpp20"]) await verify(profile, mode);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
