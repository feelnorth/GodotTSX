"use strict";

// P1/P5：同一个官方无头引擎与同一个工程，比较组件派发和 Object.get 的实际耗时。
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { runBundleOnce, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { resolveGodotEditorExecutable } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");

async function main() {
  const root = path.resolve(__dirname, "..");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-frame-benchmark-"));
  const write = (rel, src) => {
    const file = path.join(folder, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, src);
  };
  try {
    const ext = "addons/godottsx_runtime/godottsx_runtime.gdextension";
    write(ext, fs.readFileSync(path.join(root, "godot-js-bridge-demo", ext)));
    write(".godot/extension_list.cfg", "res://" + ext + "\n");
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
    for (const active of [true, false]) {
      const name = active ? "Moving" : "Still";
      write("scripts/" + name + ".ts", `import { GodotBehaviour, Node, gdclass, gdexport } from "godottsx/godot";
@gdclass({name:"${name}",base:"Node"})
export class ${name} extends GodotBehaviour<Node> {
  @gdexport("number")
  value: number = 1;
  ${active ? "_process(dt: number): void { this.value += dt; }" : ""}
}`);
    }
    write("driver.gd", `extends Node
var durations := PackedInt64Array()
var frames := 0
var previous := 0
func _process(_dt):
	var now := Time.get_ticks_usec()
	if frames > 20:
		durations.append(now - previous)
	previous = now
	frames += 1
	if durations.size() == 90:
		durations.sort()
		var sample = get_child(0)
		var sums := []
		var get_times := []
		for trial in range(5):
			var checksum := 0.0
			var start := Time.get_ticks_usec()
			for i in range(100000):
				checksum += float(sample.get("value"))
			get_times.append(Time.get_ticks_usec() - start)
			sums.append(checksum)
		var enabled := 0
		for child in get_children():
			enabled += int(child.is_processing())
		print("RESULT=", JSON.stringify({"process": enabled, "frames": durations.size(), "p50us": durations[44], "p95us": durations[85], "get100kUs": get_times, "checksums": sums}))
		get_tree().quit()
`);
    const rows = ['[gd_scene load_steps=4 format=3]',
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://scripts/Moving.ts" id="2"]',
      '[ext_resource type="Script" path="res://scripts/Still.ts" id="3"]',
      '[node name="Driver" type="Node"]', 'script = ExtResource("1")'];
    for (let i = 0; i < 1000; i++) {
      rows.push(`[node name="Child${i}" type="Node" parent="."]`, `script = ExtResource("${i < 100 ? 2 : 3}")`);
    }
    write("main.tscn", rows.join("\n") + "\n");
    for (const profile of process.argv.length > 2 ? process.argv.slice(2) : ["compact", "speed"]) {
      syncBinariesAndEditor(folder, profile);
      await runBundleOnce(folder, { profile, sourcemap: true, silent: true });
      const run = spawnSync(resolveGodotEditorExecutable(), ["--headless", "--fixed-fps", "60", "--quit-after", "125"], {
        cwd: folder, encoding: "utf8", timeout: 600000, windowsHide: true,
      });
      const log = run.stdout + "\n" + run.stderr;
      assert.equal(run.status, 0, log);
      const result = JSON.parse(log.match(/RESULT=(\{[^\r\n]+\})/)?.[1] || "null");
      assert.equal(result?.frames, 90, log);
      console.log(profile, JSON.stringify(result));
    }
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
