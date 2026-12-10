"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { runExportWindows, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { analyzeAndCompileProjectMonolithicAot } = require("../tools/godottsx-aot/compile-ts-aot.cjs");

const root = path.resolve(__dirname, "..");
const control = process.argv.includes("--control");
const work = path.join(root, ".generated-checks", control ? "gdclass-aot-callback-control" : "gdclass-aot-position-benchmark");
const project = path.join(work, "project");
fs.mkdirSync(project, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(project, name), text);
const source = `import { gdclass, gdexport, GodotBehaviour, Node2D, Vector2 } from "godottsx/godot";
@gdclass({ name: "Mover", base: "Node2D" })
export class Mover extends GodotBehaviour<Node2D> {
  ${control ? '@gdexport("int") ticks: number = 0;' : ""}
  _process(_delta: number): void {
    ${control ? "this.ticks += 1;" : `const node = this.getNativeNode<Node2D>();
    const position = node.position;
    node.position = position;
    node.translate(new Vector2(1, 0));`}
  }
  series(n: number): number {
    let total = 0;
    for (let i = 0; i < n; i++) total += i * 0.25;
    return total;
  }
}`;
write("Mover.ts", source);
write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://bench.tscn"\n[display]\nwindow/vsync/vsync_mode=0\n');
write("bench.tscn", `[gd_scene load_steps=4 format=3]
[ext_resource type="Script" path="res://driver.gd" id="1"]
[ext_resource type="Script" path="res://Mover.ts" id="2"]
[ext_resource type="Script" path="res://finish.gd" id="3"]
[node name="Bench" type="Node"]
process_priority = -1
script = ExtResource("1")
[node name="Movers" type="Node" parent="."]
[node name="Model" type="Node2D" parent="Movers"]
script = ExtResource("2")
[node name="Finish" type="Node" parent="."]
process_priority = 1
script = ExtResource("3")
`);
write("finish.gd", "extends Node\nfunc _process(_delta):\n\tget_parent().finish_frame()\n");
write("driver.gd", `extends Node
var frames := 0
var started := 0
var last_start := 0
var spans := PackedInt64Array()
var intervals := PackedInt64Array()
func _ready():
	for i in range(1, 1000):
		$Movers.add_child($Movers/Model.duplicate())
func _process(_delta):
	last_start = started
	started = Time.get_ticks_usec()
	frames += 1
func finish_frame():
	if frames <= 20:
		return
	spans.append(Time.get_ticks_usec() - started)
	intervals.append(started - last_start)
	if spans.size() < 100:
		return
	var positions_ok := 0
	for node in $Movers.get_children():
		if ${control ? 'node.get("ticks") == frames' : "node.position == Vector2(frames, 0)"}:
			positions_ok += 1
	var loops := PackedInt64Array()
	var sum_value: float = 0
	for i in range(12):
		var begin := Time.get_ticks_usec()
		sum_value = $Movers/Model.call("series", 1000000)
		if i >= 2:
			loops.append(Time.get_ticks_usec() - begin)
	var out := FileAccess.open(OS.get_environment("P3_RESULT"), FileAccess.WRITE)
	out.store_string(JSON.stringify({"positions": positions_ok, "sum": sum_value, "callbacksUs": spans, "intervalsUs": intervals, "loopsUs": loops}))
	out.close()
	get_tree().quit()
`);

async function main() {
  const analysis = analyzeAndCompileProjectMonolithicAot({
    repoRoot: root, projectDir: project, disableGdClassAot: false,
    allTsFiles: [{ relPath: "Mover.ts", resPath: "res://Mover.ts", absPath: path.join(project, "Mover.ts"), sourceText: source }],
  });
  assert.equal(analysis.promotedGdClassCount, 1, JSON.stringify(analysis.auditReport));
  if (process.argv.includes("--prepare-only")) return;
  const profile = "speed";
  const hash = createHash("sha256");
  for (const file of ["Mover.ts", "bench.tscn", "driver.gd", "finish.gd", "project.godot"]) {
    hash.update(file).update("\0").update(fs.readFileSync(path.join(project, file))).update("\0");
  }
  const sceneHash = hash.digest("hex");
  const samples = [];
  if (!process.argv.includes("--measure-only")) {
    syncBinariesAndEditor(project, profile);
    for (const mode of ["V8", "Cpp20"]) {
      await runExportWindows(project, { profile, out: path.join(work, mode), name: "PositionBench", "gdclass-aot": mode === "Cpp20" });
      const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx", "aot-audit-report.json")));
      assert.equal(audit.summary.promotedGdClassCount, Number(mode === "Cpp20"), JSON.stringify(audit));
      fs.writeFileSync(path.join(work, mode, "audit.json"), JSON.stringify(audit, null, 2));
      fs.writeFileSync(path.join(work, mode, "scene.sha256"), sceneHash);
    }
  }
  for (const [i, mode] of ["V8", "Cpp20", "Cpp20", "V8"].entries()) {
    const cwd = path.join(work, mode);
    assert.equal(fs.readFileSync(path.join(cwd, "scene.sha256"), "utf8"), sceneHash, "Re-export the changed benchmark scene");
    const result = path.join(cwd, "sample-" + i + ".json");
    fs.rmSync(result, { force: true });
    const run = spawnSync(path.join(cwd, "PositionBench.exe"), ["--headless", "--fixed-fps", "60"], {
      cwd, env: { ...process.env, P3_RESULT: result }, timeout: 240000, encoding: "utf8", windowsHide: true,
    });
    fs.writeFileSync(result + ".log", (run.stdout || "") + (run.stderr || ""));
    assert.equal(run.status, 0, String(run.error || result + ".log"));
    const sample = JSON.parse(fs.readFileSync(result));
    assert.equal(sample.positions, 1000);
    assert.equal(sample.sum, 124999875000);
    samples.push({ mode, sample });
    for (const [key, n] of [["intervalsUs", 100], ["callbacksUs", 100], ["loopsUs", 10]]) {
      const sorted = sample[key].sort((a, b) => a - b);
      assert.equal(sorted.length, n);
      console.log(mode, i, key, "p50", sorted[Math.ceil(n / 2) - 1], "p95", sorted[Math.ceil(n * 0.95) - 1]);
    }
  }
  const pooled = {};
  for (const mode of ["V8", "Cpp20"]) {
    pooled[mode] = {};
    for (const metric of ["intervalsUs", "callbacksUs", "loopsUs"]) {
      const values = samples.filter(s => s.mode === mode).flatMap(s => s.sample[metric]).sort((a,b) => a-b);
      pooled[mode][metric] = { p50: values[Math.ceil(values.length * 0.5) - 1], p95: values[Math.ceil(values.length * 0.95) - 1] };
    }
  }
  const frameTimePassed = pooled.Cpp20.intervalsUs.p50 <= pooled.V8.intervalsUs.p50;
  fs.writeFileSync(path.join(work,"summary.json"), JSON.stringify({ sceneHash, control, pooled, frameTimePassed }, null, 2));
  assert.ok(frameTimePassed, `P3${control ? " (--control)" : ""}: C++20 median frame interval exceeds V8`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
