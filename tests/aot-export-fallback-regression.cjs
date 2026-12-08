"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { syncBinariesAndEditor, runExportWindows, runExportAndroid } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const repoRoot = path.resolve(__dirname, "..");

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-aot-fallback-"));
  const project = path.join(temp, "project");
  const write = (name, text) => {
    const target = path.join(project, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  try {
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://scenes/main.tscn"\n');
    write("scripts/External.ts", 'import { gdclass, GodotBehaviour } from "godottsx/godot";\n@gdclass({name:"External",base:"Node",manifest:"res://legacy/game.json"})\nexport class External extends GodotBehaviour {}');
    write("scenes/main.tscn", '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://scripts/External.ts" id="1"]\n[node name="Root" type="Node"]\nscript = ExtResource("1")\n');
    for (const command of ["export-windows", "export-android", "protect-bundle"]) {
      const run = spawnSync(process.execPath, [path.join(repoRoot, "tools/godottsx-cli/godottsx-cli.cjs"), command,
        "--project", project, "--godot", path.join(temp, "unavailable.exe")], { encoding: "utf8", timeout: 30000, windowsHide: true });
      if (run.error) throw run.error;
      assert.notEqual(run.status, 0, command);
      for (const part of ["res://scenes/main.tscn", "res://scripts/External.ts", "external_bundle_manifest", "Godot", "@gdclass"]) {
        assert.ok(run.stderr.includes(part), command + "\n" + run.stderr);
      }
      assert.ok(!fs.existsSync(path.join(project, ".godottsx")), command);
    }
    write("scenes/main.tscn", '[gd_scene load_steps=3 format=3]\n[ext_resource type="Script" path="res://scripts/Probe.ts" id="1"]\n[ext_resource type="Script" path="res://scenes/check.gd" id="2"]\n[node name="Root" type="Node"]\nscript = ExtResource("2")\n[node name="Subject" type="Node" parent="."]\nscript = ExtResource("1")\n');
    write("scenes/check.gd", 'extends Node\nfunc _ready():\n\t$Subject.call("calculate")\n');
    write("addons/godottsx_runtime/godottsx_runtime.gdextension", fs.readFileSync(
      path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension")));
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");
    write("scripts/arrays.aot.ts", "export function sum(xs: number[]): number { let n = 0; for (let i=0;i<xs.length;i++) n += xs[i]; return n; }");
    write("scripts/text.aot.ts", "export function code(s: string): number { return s.length + s.charCodeAt(1); }");
    // 当前生成器能处理这个 AST，但本机 C++ 不接受其生成的数组到布尔转换。
    write("scripts/list.aot.ts", "export function localList(x: number): number { const xs: number[] = [x]; return xs ? x : 0; }");
    write("scripts/ok.aot.ts", 'export function twice(x: number): number { return x * 2; }\nexport function render(x: number): string { return "" + x; }');
    write("scripts/Probe.ts", `import { GodotBehaviour, gdclass } from "godottsx/godot";
import { sum } from "./arrays.aot";
import { code } from "./text.aot";
import { localList } from "./list.aot";
import { twice, render } from "./ok.aot";
@gdclass({ name: "Probe", base: "Node"})
export class Probe extends GodotBehaviour {
  calculate(): number {
    try {
      const value = sum([2,3]) + localList(3) + twice(4) + code("中😀");
      console.log("AOT_DECIMALS=" + [0.1, 0.1 + 0.2, -0, 1e-7, 1e-6, 1e20, 1e21,
        Infinity, -Infinity, NaN, Number.MIN_VALUE, Number.MAX_VALUE].map(x => render(x)).join("|"));
      console.log("FALLBACK_RESULT=" + value);
      return value;
    } catch (e) { console.log("FALLBACK_ERROR=" + String(e)); return -1; }
  }
}`);
    syncBinariesAndEditor(project, "speed");
    const out = path.join(temp, "out");
    const android = process.argv.includes("--android");
    const exportProject = android ? runExportAndroid : runExportWindows;
    const result = await exportProject(project, { profile: "speed", out, name: "Probe", silent: true });
    assert.equal(result.ok, true);
    const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx/aot-audit-report.json")));
    assert.ok(audit.promotedScripts.some(s => s.file === "scripts/ok.aot.ts"));
    const nativeFailure = audit.fallbackScripts.find(s => s.file === "scripts/list.aot.ts");
    assert.match(nativeFailure?.diagnostics[0].reason ?? "", /编译(?:链接)?失败/);
    for (const [file, reason] of [["arrays", /ABI/], ["text", /UTF-16/]]) {
      const item = audit.fallbackScripts.find(s => s.file === `scripts/${file}.aot.ts`);
      assert.match(item?.diagnostics.map(d => d.reason).join(" "), reason);
    }
    if (android) {
      assert.ok(fs.statSync(result.apkPath).size > 0);
      assert.deepEqual(result.archs, ["arm64"]);
      console.log("[PASS] Android arm64 APK 导出完成，审计记录了三个模块的回退与其余模块的晋升");
      return;
    }
    const run = spawnSync(path.join(out, "Probe.exe"), ["--headless", "--quit-after", "5"],
      { cwd: out, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.match(/AOT_DECIMALS=([^\r\n]+)/)?.[1],
      [0.1, 0.1 + 0.2, -0, 1e-7, 1e-6, 1e20, 1e21, Infinity, -Infinity, NaN,
        Number.MIN_VALUE, Number.MAX_VALUE].map(String).join("|"));
    assert.ok(run.stdout.includes("FALLBACK_RESULT=" + (16 + "中😀".length + "中😀".charCodeAt(1))), run.stdout + "\n" + run.stderr);
    console.log("[PASS] 单个 AOT 模块回退后其余模块仍晋升，导出的场景运行结果正确");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
