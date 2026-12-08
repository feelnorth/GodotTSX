"use strict";

// 同一 Windows speed 导出、同一进程、独立的 TS 调用点，交替测量并校验和。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { syncBinariesAndEditor, runExportWindows } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const root = path.resolve(__dirname, "..");

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-call-bench-"));
  try {
    const project = path.join(temp, "project");
    function write(file, source) {
      const target = path.join(project, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, source);
    }
    write("addons/godottsx_runtime/godottsx_runtime.gdextension", fs.readFileSync(
      path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension")));
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://scenes/main.tscn"\n');
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");
    write("scenes/main.tscn", `[gd_scene load_steps=3 format=3]
[ext_resource type="Script" path="res://scripts/Bench.ts" id="1"]
[ext_resource type="Script" path="res://scenes/start.gd" id="2"]
[node name="Main" type="Node"]
script = ExtResource("2")
[node name="Bench" type="Node" parent="."]
script = ExtResource("1")
`);
    write("scenes/start.gd", 'extends Node\nfunc _ready():\n\t$Bench.call("measure")\n');
    const damage = name => `export function ${name}(atk: number, armor: number, crit: number): number {
      const value = atk * (100 / (100 + Math.max(0, armor))) * crit;
      return value < 1 ? 1 : value;
    }`;
    write("scripts/damage.ts", damage("computeHitDamage"));
    write("scripts/native.aot.ts", damage("nativeDamage"));
    const energy = name => `export function ${name}(bytes: Float64Array): number {
      let sum = 0;
      for (let i = 0; i < bytes.length; i++) sum += bytes[i] * bytes[i];
      return sum;
    }`;
    write("scripts/energy.ts", energy("nativeEnergy"));
    write("scripts/control.ts", "export const jsControl = true;\n" + energy("jsEnergy"));
    const measure = name => `
      function time_${name}(n: number): number[] {
        let sum = 0;
        const start = Date.now();
        for (let i = 0; i < n; ++i) sum += ${name}(i & 255, i & 127, 2);
        return [Date.now() - start, sum];
      }`;
    write("scripts/Bench.ts", `import { GodotBehaviour, gdclass } from "godottsx/godot";
      import { computeHitDamage } from "./damage";
      import { nativeDamage } from "./native.aot";
      import { jsEnergy } from "./control";
      import { nativeEnergy } from "./energy";
      ${measure("computeHitDamage")}
      ${measure("nativeDamage")}
      @gdclass({ name: "Bench", base: "Node" })
      export class Bench extends GodotBehaviour {
        measure(): void {
          time_computeHitDamage(100000); time_nativeDamage(100000);
          const js = [], aot = [];
          for (let i = 0; i < 5; i++) {
            if (i % 2) { aot.push(time_nativeDamage(1000000)); js.push(time_computeHitDamage(1000000)); }
            else { js.push(time_computeHitDamage(1000000)); aot.push(time_nativeDamage(1000000)); }
          }
          const input = new Float64Array(32768);
          for (let i = 0; i < input.length; ++i) input[i] = i / input.length;
          const energyTimes = (fn: (xs: Float64Array) => number) => {
            let sum = 0;
            const start = Date.now();
            for (let i = 0; i < 1024; ++i) sum += fn(input);
            return [Date.now() - start, sum];
          };
          energyTimes(jsEnergy); energyTimes(nativeEnergy);
          const jsLoop = [], aotLoop = [];
          for (let i = 0; i < 5; ++i) {
            if (i % 2) { aotLoop.push(energyTimes(nativeEnergy)); jsLoop.push(energyTimes(jsEnergy)); }
            else { jsLoop.push(energyTimes(jsEnergy)); aotLoop.push(energyTimes(nativeEnergy)); }
          }
          console.log("P2_RESULT=" + JSON.stringify({ js, aot, jsLoop, aotLoop }));
        }
      }`);
    syncBinariesAndEditor(project, "speed");
    const out = path.join(temp, "out");
    await runExportWindows(project, { profile: "speed", out, name: "Bench", silent: true });
    const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx/aot-audit-report.json")));
    assert.deepEqual(audit.promotedScripts.map(row => row.file), ["scripts/energy.ts", "scripts/native.aot.ts"]);
    const run = spawnSync(path.join(out, "Bench.exe"), ["--headless", "--quit-after", "2"],
      { cwd: out, windowsHide: true, timeout: 90000, encoding: "utf8" });
    const log = run.stdout + "\n" + run.stderr;
    assert.equal(run.status, 0, log);
    const match = log.match(/P2_RESULT=(\{[^\r\n]+\})/);
    assert.ok(match, log);
    const { js, aot, jsLoop, aotLoop } = JSON.parse(match[1]);
    assert.deepEqual(js.map(row => row[1]), aot.map(row => row[1]));
    assert.deepEqual(jsLoop.map(row => row[1]), aotLoop.map(row => row[1]));
    console.log("P2 1,024 × 32,768 个数值平方和(ms)", { v8: jsLoop.map(r => r[0]), aot: aotLoop.map(r => r[0]) });
    console.log("P2 1,000,000 次调用耗时(ms)", { v8: js.map(r => r[0]), aot: aot.map(r => r[0]), checksum: js[0][1] });
    const medianMs = rows => rows.map(row => row[0]).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    assert.ok(medianMs(aotLoop) <= medianMs(jsLoop), "该工作量下自动晋升循环的中位耗时应不超过 V8");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
