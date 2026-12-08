"use strict";

// 使用演示场景的触发器形状、位置和脚本，以相同的固定物理步长连续出手三次。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { runBundleOnce, runExportWindows, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { resolveGodotEditorExecutable } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");

async function verify(comparison) {
  let shots;
  const demo = path.resolve(__dirname, "../godot-js-bridge-demo");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-shot-"));
  const project = path.join(folder, "project");
  const write = (name, value) => {
    const target = path.join(project, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
  };
  try {
    for (const name of ["addons/godottsx_runtime/godottsx_runtime.gdextension", "scripts/ts/test_script.ts", "scripts/ts/basketball_ballistics.ts"]) {
      let contents = fs.readFileSync(path.join(demo, name));
      if (comparison && name.endsWith("/test_script.ts")) {
        if (comparison === "old") {
          contents = execFileSync("git", ["show", "70b5b889:godot-js-bridge-demo/" + name], { cwd: demo, encoding: "utf8" })
            .replace("  Start()", "  _ready()").replace("  Update(", "  _process(")
            .replace("this.scoredThisFlight = true;", 'console.log("SHOT_X=" + this.shotCount + "/" + dxSc); this.scoredThisFlight = true;');
        } else {
          contents = contents.toString("utf8").replace("const baseAward =", 'console.log("SHOT_X=" + this.shotCount + "/" + Math.abs(area.toLocal(body.globalPosition).x)); const baseAward =');
        }
      }
      write(name, contents);
    }
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://shots.tscn"\n');
    const scene = fs.readFileSync(path.join(demo, "scenes/basketball/basketball_demo.tscn"), "utf8").replace(/\r\n/g, "\n");
    const blocks = scene.split(/\n(?=\[)/);
    const shapes = blocks.filter(s => /^\[sub_resource.*BoxShape3D_(?:prescore|scored)"/.test(s));
    const nodes = blocks.filter(s => /^\[node[^\n]*(?:BallSpawnPoint|PrescoreTrigger|ScoredTrigger)/.test(s));
    assert.equal(shapes.length, 2);
    assert.equal(nodes.length, 5);
    write("shots.tscn", ['[gd_scene load_steps=5 format=3]',
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://scripts/ts/test_script.ts" id="2"]', ...shapes,
      '[node name="Driver" type="Node"]\nscript = ExtResource("1")',
      '[node name="Court" type="Node3D" parent="."]\nscript = ExtResource("2")',
      ...nodes.map(s => s.replace(/parent="([^"]+)"/, (_, p) => 'parent="Court' + (p === "." ? "" : "/" + p) + '"')),
    ].join("\n"));
    write("driver.gd", `extends Node
func _ready():
    $Court.connect("scoreChanged", on_score)
func on_score(points, streak, shots, _signature, _player):
    print("SCORE=", points, "/", streak, "/", shots)
    if shots == 4:
        get_tree().quit()
`);
    syncBinariesAndEditor(project, "compact");
    await runBundleOnce(project, { profile: "compact", sourcemap: true, silent: true });
    const release = path.join(folder, "shipping");
    for (const mode of comparison ? ["dev"] : ["dev", "shipping"]) {
      let exe = resolveGodotEditorExecutable();
      if (mode === "shipping") {
        await runExportWindows(project, { profile: "compact", name: "Shots", out: release, silent: true });
        exe = path.join(release, "Shots.exe");
      }
      for (const fps of comparison ? [60] : [30, 120]) {
        const run = spawnSync(exe, ["--headless", "--fixed-fps", String(fps), "--quit-after", String(fps * 24)],
          { cwd: mode === "dev" ? project : release, encoding: "utf8", timeout: 120000, windowsHide: true });
        const log = run.stdout + "\n" + run.stderr;
        assert.equal(run.status, 0, log);
        assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/, log);
        const scores = [...log.matchAll(/^SCORE=(\d+\/\d+\/\d+)/gm)].map(m => m[1]);
        const expected = comparison === "old" ? ["0/0/1", "4/1/1", "4/1/2", "11/2/2", "11/2/3", "24/3/3", "24/3/4"]
          : ["0/0/1", "5/1/1", "5/1/2", "12/2/2", "12/2/3", "26/3/3", "26/3/4"];
        assert.deepEqual(scores, expected, log);
        if (comparison) {
          const records = [...log.matchAll(/SHOT_X=(\d+)\/([\d.]+)/g)];
          assert.deepEqual(records.map(m => Number(m[1])), [1, 2, 3], log);
          shots = records.map((m, i) => {
            const [total, streak, attempt] = scores[2 * i + 1].split("/").map(Number);
            return { attempt, streak, x: Number(m[2]), points: total - Number(scores[2 * i].split("/")[0]) };
          });
          console.log(comparison, shots);
        }
        console.log("[PASS]", mode, fps, "fps", scores.join(", "));
      }
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  return shots;
}
(async () => {
  if (process.argv.includes("--compare-baseline")) {
    const before = await verify("old");
    const after = await verify("new");
    for (let i = 0; i < before.length; ++i) {
      assert.equal(after[i].attempt, before[i].attempt);
      assert.equal(after[i].streak, before[i].streak);
      const previousSwish = before[i].x < 0.18;
      const currentSwish = after[i].x < 0.18;
      assert.equal(previousSwish, i === 1);
      assert.equal(currentSwish, true);
      assert.equal(after[i].points - before[i].points, Number(currentSwish) - Number(previousSwish));
    }
  } else await verify();
})().catch(error => { console.error(error); process.exitCode = 1; });
