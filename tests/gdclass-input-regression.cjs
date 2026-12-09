"use strict";

// 从 Godot 输入队列走到脚本实例，校验键盘和鼠标事件的原生方法、字段和派发次数。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { resolveGodotEditorExecutable } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const { runBundleOnce, runExportWindows, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { migrateProjectHooks } = require("../tools/godottsx-script-metadata/lifecycle-migration.cjs");
const { GODOT_TYPED_METHOD_IDS } = require("../dist/js-core/generated/godot.typed.ids.js");
const { getGodotFastVectorRegistry } = require("../tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const root = path.resolve(__dirname, "..");
const addon = "addons/godottsx_runtime";

function verifyStringNameRoutes() {
  const bridge = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_fast_vector_bridge.cpp"), "utf8");
  for (const [op, kind] of Object.entries({ csn1_v: "void", csn1_b: "bool", csn1_i: "int", csn1_f: "float" })) {
    assert.ok(bridge.includes(`bind_fn("${op}", v8_slow_call_sn1_${kind}, 4, nullptr)`), op);
  }
  const registry = getGodotFastVectorRegistry(root);
  const api = require("../godot-js-bridge-demo/extension_api.json");
  const queries = [];
  for (const cls of api.classes) {
    for (const method of cls.methods || []) {
      const jsName = method.name.replace(/_([a-z0-9])/g, (_, letter) => letter.toUpperCase());
      for (const count of [2, 4]) {
        if (registry.resolveStringNameMethod(cls.name, jsName, count)) queries.push(cls.name + "." + method.name);
      }
    }
  }
  assert.deepEqual(queries.sort(), ["AnimationPlayer.get_blend_time", "Input.get_axis", "Input.get_vector"]);
}

async function verify(profile, modes) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-input-"));
  const project = path.join(folder, "project");
  function write(name, content) {
    const target = path.join(project, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  try {
    write(addon + "/godottsx_runtime.gdextension", fs.readFileSync(path.join(root, "godot-js-bridge-demo", addon, "godottsx_runtime.gdextension")));
    write(".godot/extension_list.cfg", "res://" + addon + "/godottsx_runtime.gdextension\n");
    write("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
    write("scripts/InputProbe.ts", `import { AnimatedSprite2D, GodotBehaviour, Node, Sprite2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({name:"InputProbe", base:"Node"})
export class InputProbe extends GodotBehaviour<Node> {
  checkAnimationSignal(): number {
    const callbacks = (globalThis as any).__jsb_vf?.fastCallbacks;
    if (callbacks) console.log("ANIM_FAST=" + [callbacks.csn1_v, callbacks.csn1_b, callbacks.csn1_i,
      callbacks.csn1_f, callbacks.csn2_f, callbacks.csn4_v2].join("/"));
    const sprite: AnimatedSprite2D = this.getNativeNode<Node>().getNode("Animated") as AnimatedSprite2D;
    let changes = 0;
    const disconnect = this.listenSignal(sprite, "animation_changed", () => { changes += 1; });
    for (let i = 0; i < 20000; i++) {
      sprite.play("b");
      sprite.play("a");
    }
    disconnect();
    return changes;
  }
  checkRectSignal(): number {
    try {
      const sprite = new Sprite2D();
      this.getNativeNode<Node>().addChild(sprite);
      const disconnect = this.listenSignal(sprite, "item_rect_changed", () => {
        console.log("RECT_CHANGED=" + sprite.offset.x);
      });
      sprite.offset = new Vector2(3, 0);
      disconnect();
      return sprite.offset.x;
    } catch (error) {
      console.log("RECT_ERROR=" + error);
      throw error;
    }
  }
  _input(event: any): void {
    if (typeof event !== "object") { console.log("INPUT_EVENT=" + typeof event); return; }
    const kind = event.getClass();
    if (kind === "InputEventKey") console.log("INPUT_EVENT=key/" + event.getKeycode() + "/" + event.isPressed());
    if (kind === "InputEventMouseButton") console.log("INPUT_EVENT=mouse/" + event.getButtonIndex() + "/" + event.isPressed());
  }
}`);
    const components = {
      StartOnly: '_ready(): void { console.log("PHASE=start"); }',
      UpdateOnly: 'seen = false;\n  _process(dt: number): void { if (!this.seen) { this.seen = true; console.log("PHASE=tick:" + (dt > 0)); } }',
      PhysicsOnly: 'seen = false;\n  _physics_process(dt: number): void { if (!this.seen) { this.seen = true; console.log("PHASE=physics:" + (dt > 0)); } }',
      ExitOnly: '_exit_tree(): void { console.log("PHASE=exit"); }',
      DestroyOnly: '_notification(what: number): void { if (what === NOTIFICATION_PREDELETE) console.log("PHASE=destroy"); if (what === 9123) console.log("PHASE=customNotification"); }',
      Both: ['_ready(): void { console.log("PHASE=primary"); }', '_exit_tree(): void { console.log("PHASE=primaryExit"); }'].join("\n  "),
      PropertyProbe: '@gdexport("float")\n  speed = 1;\n  OnPropertyChanged(name: string, value: number): void { console.log("PROPERTY=" + name + "/" + value + "/" + this.speed); }',
      Manual: ["start", "update", "physicsUpdate", "input", "dispose", "FixedUpdate", "OnTriggerEnter"]
        .map(name => `${name}(): string { console.log("MANUAL=${name}"); return "${name}"; }`).join("\n  ") + `
  syncLog(): void {}
  dynamicCall(): void {
    const parent = this.getNativeNode<Node>().getParent();
    try {
      console.log("DYNAMIC=" + parent.call("add_one", 41) + "/" + parent.call("get_child_count"));
      console.log("BY_ID=" + (parent as any).__godottsxCallById(${GODOT_TYPED_METHOD_IDS["Node.get_child_count"]}, false));
      const viewport = parent.call("get_viewport") as any;
      viewport.call("absent_c7_method");
    } catch (error) { console.log("DYNAMIC_ERROR=" + error); }
  }`,
    };
    for (const [name, members] of Object.entries(components)) {
      write("scripts/" + name + ".ts", `import { GodotBehaviour, Node, gdclass, gdexport, NOTIFICATION_PREDELETE } from "godottsx/godot";
@gdclass({name:"${name}",base:"Node"})
export class ${name} extends GodotBehaviour<Node> {
  ${members}
}
`);
    }
    write("scripts/base.ts", `import { GodotBehaviour, Node } from "godottsx/godot";
export abstract class FrameBase extends GodotBehaviour<Node> {
  used = false;
  protected _process(dt: number): void { if (!this.used) { this.used = true; console.log("PHASE=inherited:" + (dt > 0)); } }
}`);
    write("scripts/Inherited.ts", `import { gdclass } from "godottsx/godot";
import { FrameBase } from "./base";
@gdclass({name:"Inherited",base:"Node"})
export class Inherited extends FrameBase {}
`);
    write("scripts/Arrow.ts", `import { GodotBehaviour, Node, gdclass } from "godottsx/godot";
@gdclass({name:"Arrow",base:"Node"})
export class Arrow extends GodotBehaviour<Node> {
  used = false;
  _process = (dt: number) => { if (!this.used) { this.used = true; console.log("PHASE=arrow:" + (dt > 0)); } };
}`);
    const migrationFixture = `import { GodotBehaviour, Node, gdclass } from "godottsx/godot";
@gdclass({name:"Migrated",base:"Node"})
export class Migrated extends GodotBehaviour<Node> {
  a = false;
  p = false;
  Awake() { console.log("MIGRATED=awake"); }
  Start() { console.log("MIGRATED=start"); }
  Update(dt: number) { if (!this.a) { this.a = true; console.log("MIGRATED=process/" + typeof dt); } }
  PhysicsUpdate(dt: number) { if (!this.p) { this.p = true; console.log("MIGRATED=physics/" + typeof dt); } }
  OnInput(event: any) { if (event.getClass() === "InputEventKey") console.log("MIGRATED=input/" + event.getKeycode()); }
  OnExitTree() { console.log("MIGRATED=exit"); }
  OnDestroy() { console.log("MIGRATED=destroy"); }
}`;
    const file = { relPath: "scripts/Migrated.ts", sourceText: migrationFixture };
    const upgraded = migrateProjectHooks([file], project);
    assert.deepEqual(upgraded.manual, []);
    write(file.relPath, upgraded.changes[0].sourceText);
    write("driver.gd", `extends Node
var frames := 0
var detached
func add_one(value):
	return value + 1
func _process(_dt):
	frames += 1
	if frames == 2:
		$DestroyOnly.set_process(true)
	if frames == 3:
		$UpdateOnly.notification(NOTIFICATION_PROCESS)
	if frames == 5:
		var sprite := AnimatedSprite2D.new()
		sprite.name = "Animated"
		var animations := SpriteFrames.new()
		for name in ["a", "b"]:
			animations.add_animation(name)
			animations.add_frame(name, GradientTexture1D.new())
		sprite.sprite_frames = animations
		$InputProbe.add_child(sprite)
		print("ANIM_CHANGES=", $InputProbe.call("checkAnimationSignal"))
		print("RECT_OFFSET=", $InputProbe.call("checkRectSignal"))
		var key := InputEventKey.new()
		key.keycode = KEY_A
		key.pressed = true
		Input.parse_input_event(key)
		var mouse := InputEventMouseButton.new()
		mouse.button_index = MOUSE_BUTTON_RIGHT
		mouse.pressed = true
		Input.parse_input_event(mouse)
		Input.flush_buffered_events()
	if frames == 7:
		$PropertyProbe.set("speed", 5.0)
		for method in ["start", "update", "physicsUpdate", "input", "dispose", "FixedUpdate", "OnTriggerEnter"]:
			print("CALLED=", $Manual.call(method))
		print("MANUAL_PROCESS=", $Manual.is_processing(), "/", $Manual.is_physics_processing())
		if $Manual.get_script().has_method("get_frame_notification_dispatches"):
			print("FRAME_JS=", $UpdateOnly.get_script().get_frame_notification_dispatches(), "/", $DestroyOnly.get_script().get_frame_notification_dispatches())
		print("DETACH_BEGIN")
		detached = $DestroyOnly
		detached.notification(9123)
		remove_child(detached)
		var exit_node = $ExitOnly
		remove_child(exit_node)
		exit_node.free()
		var both = $Both
		remove_child(both)
		both.free()
		var migrated = $Migrated
		remove_child(migrated)
		migrated.free()
		$Manual.call("syncLog")
		print("DETACH_END")
	if frames == 9:
		print("FREE_BEGIN")
		detached.free()
		$Manual.call("syncLog")
		print("FREE_END")
	if frames == 10:
		$Manual.call("dynamicCall")
`);
    const names = ["InputProbe", "Inherited", "Arrow", "Migrated", ...Object.keys(components)];
    write("main.tscn", `[gd_scene load_steps=${names.length + 2} format=3]
[ext_resource type="Script" path="res://driver.gd" id="1"]
${names.map((name, i) => `[ext_resource type="Script" path="res://scripts/${name}.ts" id="${i + 2}"]`).join("\n")}
[node name="Driver" type="Node"]
script = ExtResource("1")
${names.map((name, i) => `[node name="${name}" type="Node" parent="."]\nscript = ExtResource("${i + 2}")`).join("\n")}
`);
    syncBinariesAndEditor(project, profile);
    await runBundleOnce(project, { profile, sourcemap: true, silent: true, scalarizeVectors: true });
    const moduleSource = fs.readFileSync(path.join(project, "bundle/scripts/InputProbe.js"), "utf8");
    assert.match(moduleSource, /\.csn1_v\(/, "动画回归须经过实际的 StringName 标量化");
    for (const mode of modes) {
      let exe = resolveGodotEditorExecutable();
      let cwd = project;
      if (mode === "probes") {
        const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, testProbes: true });
        for (const config of ["debug", "release"]) {
          fs.copyFileSync(path.resolve(root, artifact.artifactPath), path.join(project, addon, "bin/windows", config, "godottsx_runtime.dll"));
        }
      } else if (mode !== "dev") {
        cwd = path.join(folder, mode);
        await runExportWindows(project, { profile, name: "InputProbe", out: cwd, silent: true, "gdclass-aot": mode === "cpp20" });
        if (mode === "cpp20") {
          const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx/aot-audit-report.json")));
          assert.ok(audit.summary.promotedGdClassCount >= 4, JSON.stringify(audit.fallbackScripts));
          const fallback = audit.fallbackScripts.find(s => s.className === "PropertyProbe");
          assert.match(JSON.stringify(fallback), /EVENT_CALLBACK_REQUIRES_V8/);
          assert.match(JSON.stringify(audit.fallbackScripts.find(s => s.className === "DestroyOnly")), /NOTIFICATION_REQUIRES_V8/);
        }
        exe = path.join(cwd, "InputProbe.exe");
      }
      const run = spawnSync(exe, ["--headless", "--fixed-fps", "60", "--quit-after", "24"], {
        cwd, windowsHide: true, timeout: 60000, encoding: "utf8",
      });
      const log = run.stdout + "\n" + run.stderr;
      assert.equal(run.status, 0, log);
      const animations = [...log.matchAll(/^ANIM_CHANGES=([^\r\n]+)$/gm)].map(match => Number(match[1]));
      assert.deepEqual(animations, [40000], log);
      const events = [...log.matchAll(/INPUT_EVENT=([^\r\n]*)/g)].map(m => m[1]);
      assert.deepEqual(events, ["key/65/true", "mouse/2/true"], profile + " " + mode + "\n" + log);
      assert.match(log, /RECT_OFFSET=3(?:\.0)?(?:\r?\n|$)/, log);
      assert.deepEqual([...log.matchAll(/RECT_CHANGED=([^\r\n]*)/g)].map(m => m[1]), ["3"], log);
      const migrated = [...log.matchAll(/MIGRATED=([^\r\n]*)/g)].map(m => m[1]);
      assert.deepEqual(migrated.slice(0, 2), ["awake", "start"], log);
      assert.deepEqual(migrated.slice(-2), ["exit", "destroy"], log);
      assert.deepEqual(migrated.slice(2, -2).sort(), ["input/65", "physics/number", "process/number"], log);
      assert.doesNotMatch(log, /UNEXPECTED=|SCRIPT ERROR|Can't use get_node\(\) with absolute paths/, log);
      const phases = [...log.matchAll(/PHASE=([^\r\n]*)/g)].map(m => m[1]);
      for (const tag of ["customNotification", "start", "tick:true", "physics:true", "inherited:true", "arrow:true", "exit", "destroy", "primary", "primaryExit"]) {
        assert.equal(phases.filter(s => s === tag).length, 1, log);
      }
      assert.match(log, /DETACH_BEGIN[\s\S]*PHASE=exit[\s\S]*DETACH_END[\s\S]*FREE_BEGIN[\s\S]*PHASE=destroy[\s\S]*FREE_END/, log);
      assert.deepEqual([...log.matchAll(/PROPERTY=([^\r\n]*)/g)].map(m => m[1]), ["speed/5/5"], log);
      const manual = ["start", "update", "physicsUpdate", "input", "dispose", "FixedUpdate", "OnTriggerEnter"];
      assert.deepEqual([...log.matchAll(/MANUAL=([^\r\n]*)/g)].map(m => m[1]), manual, log);
      assert.deepEqual([...log.matchAll(/CALLED=([^\r\n]*)/g)].map(m => m[1]), manual, log);
      assert.match(log, /MANUAL_PROCESS=false\/false/, log);
      assert.match(log, new RegExp("DYNAMIC=42/" + (names.length - 4) + "(?:\\r?\\n|$)"), log);
      assert.match(log, new RegExp("BY_ID=" + (names.length - 4) + "(?:\\r?\\n|$)"), log);
      assert.ok(log.includes("Invalid call. Nonexistent function 'absent_c7_method (via call)' in base 'Window'."), log);
      if (mode === "probes") {
        assert.match(log, /FRAME_JS=0\/[1-9]\d*/, log);
        if (profile === "speed") assert.match(log, /ANIM_FAST=false\/false\/false\/false\/true\/true/, log);
        console.log(profile, log.match(/FRAME_JS=\d+\/\d+/)[0]);
      }
      console.log("[PASS]", profile, mode, events.join(" "), "animation_changed=" + animations[0]);
    }
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

(async () => {
  verifyStringNameRoutes();
  const profiles = process.argv[2] ? [process.argv[2]] : ["speed", "compact"];
  const modes = process.argv[3] ? [process.argv[3]] : ["dev", "shipping", "cpp20", "probes"];
  for (const profile of profiles) await verify(profile, modes);
})().catch(error => { console.error(error); process.exitCode = 1; });
