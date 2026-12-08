"use strict";

// 稳态采样只统计真正需要逐节点校验的次数，原探针继续按逻辑节点计数。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runBundleOnce, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { resolveGodotEditorExecutable } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "..");

async function main() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "gdtsx-owned-nodes-"));
  const write = (rel, data) => {
    const file = path.join(project, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  try {
    const ext = "addons/godottsx_runtime/godottsx_runtime.gdextension";
    write(ext, fs.readFileSync(path.join(root, "godot-js-bridge-demo", ext)));
    write(".godot/extension_list.cfg", "res://" + ext + "\n");
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
    write("scripts/Creator.ts", `import { Node, Node3D, Control, Vector2, GodotBehaviour, gdclass } from "godottsx/godot";
@gdclass({name:"Creator",base:"Node"})
export class Creator extends GodotBehaviour<Node> {
  nodes: Node3D[] = [];
  _ready(): void {
    const parent = this.getNativeNode<Node>();
    for (let i = 0; i < 1000; i++) {
      const child = new Node3D();
      parent.addChild(child);
      this.nodes.push(child);
    }
  }
  measureVectors(): void {
    const control = new Control();
    const bridge = (globalThis as any).__jsb_vf;
    control.position = new Vector2(1, 0);
    const lookups = bridge.vectorPlanLookups();
    const handles = bridge.localHandleCount();
    for (let i = 0; i < 1000000; ++i) {
      control.position = new Vector2(i & 1, 0);
    }
    const handleDelta = bridge.localHandleCount() - handles;
    const lookupDelta = bridge.vectorPlanLookups() - lookups;
    console.log("VECTOR_WRITES=" + control.position.x + "/" + lookupDelta + "/" + handleDelta);
    control.free();
  }
}`);
    write("scripts/Mover.ts", `import { Node3D, GodotBehaviour, gdclass } from "godottsx/godot";
@gdclass({name:"Mover",base:"Node3D"})
export class Mover extends GodotBehaviour<Node3D> {
  frames = 0;
  _process(delta: number): void { this.frames++; }
}`);
    write("main.tscn", '[gd_scene load_steps=3 format=3]\n[ext_resource type="Script" path="res://driver.gd" id="1"]\n[ext_resource type="Script" path="res://scripts/Creator.ts" id="2"]\n[node name="Driver" type="Node"]\nscript = ExtResource("1")\n[node name="Creator" type="Node" parent="."]\nscript = ExtResource("2")\n');
    write("driver.gd", `extends Node
var runtime
var frame := 0
var samples := []
func _ready():
	for i in range(Engine.get_script_language_count()):
		var lang = Engine.get_script_language(i)
		if lang.has_method("get_default_runtime"):
			runtime = lang.call("get_default_runtime")
			break
	for i in range(100):
		$Creator.get_child(i).set_script(preload("res://scripts/Mover.ts"))
func _process(_dt):
	frame += 1
	if frame >= 12:
		var stats: Dictionary = runtime.get_runtime_health().quickjs.typedObjectArena
		samples.append([stats.jsOwnedNodeCount, stats.nodeStateQueryCount, stats.nodeStateUncachedQueryCount])
	if frame == 18:
		var processing := 0
		for node in $Creator.get_children():
			if node.is_processing(): processing += 1
		print("OWNED=", $Creator.get_child_count(), "/", processing, "/", JSON.stringify(samples))
		$Creator.call("measureVectors")
		get_tree().quit()
`);
    syncBinariesAndEditor(project, "speed");
    await runBundleOnce(project, { profile: "speed", release: true, silent: true });
    const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: true });
    for (const config of ["debug", "release"]) {
      fs.copyFileSync(artifact.artifactPath, path.join(project, "addons/godottsx_runtime/bin/windows", config, "godottsx_runtime.dll"));
    }
    const run = spawnSync(resolveGodotEditorExecutable(), ["--headless", "--fixed-fps", "60", "--quit-after", "25"], { cwd: project, windowsHide: true, timeout: 180000, encoding: "utf8" });
    const log = run.stdout + "\n" + run.stderr;
    assert.equal(run.status, 0, log);
    const match = log.match(/OWNED=1000\/100\/(\[.*\])/);
    assert.ok(match, log);
    const samples = JSON.parse(match[1]);
    assert.equal(samples.length, 7);
    for (const [n, , physical] of samples) {
      assert.ok(n >= 1000, match[0]);
      assert.equal(physical, samples[0][2], match[0]);
    }
    assert.ok(samples.at(-1)[1] > samples[0][1], match[0]);
    assert.match(log, /VECTOR_WRITES=1\/0\/0/, log);
    console.log("[PASS]", match[0], "VECTOR_WRITES=1/0/0");
  } finally { fs.rmSync(project, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
