import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "ui-scene-resource-local");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({ root, sourceDir: "sample-game/ui-scene-resource", outputDir });
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const entrySource = fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/entry.ts"), "utf8");
const managerSource = fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/JSUiSceneManager.ts"), "utf8");
assert.match(entrySource, /GodotBehaviourRegistry|registerBehaviour/);
assert.match(managerSource, /extends\s+GodotBehaviour/);
assert.doesNotMatch(managerSource, /\bbridge\s*\.\s*call\s*\(\s*["']papi\.object\.(?:set|get|call)["']/);

const entry = require(path.join(outputDir, "entry.js"));
const { GodotJsBehaviourHost } = require(path.join(outputDir, "Base", "godot.js"));
const baseSource = fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/Base/godot.ts"), "utf8");
assert.match(baseSource, /Awake\?\(\): void \| Promise<void>/);
assert.match(baseSource, /OnDestroy\?\(\): void \| Promise<void>/);
assert.match(baseSource, /OnTriggerEnter/);
assert.match(baseSource, /godot\.behaviour\.destroy/);
assert.match(baseSource, /godot\.behaviour\.trigger_enter/);
assert.match(baseSource, /destroyBehaviour/);
const calls = [];
const events = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "papi.node.get") {
      return { __godotType: "ObjectRef", handle: params.handle || params.path, className: "Button" };
    }
    if (op === "papi.node.get_tree") {
      return { __godotType: "ObjectRef", handle: "scene_tree", className: "SceneTree" };
    }
    if (op === "papi.resource.load") {
      return { __godotType: "ObjectRef", handle: params.handle || params.path, className: "PackedScene" };
    }
    if (op === "papi.scene.instantiate") {
      assert.equal(params.path, "res://ui/status_panel.tscn");
      return { __godotType: "ObjectRef", handle: params.handle || "loaded_scene", className: "Node" };
    }
    if (op === "papi.signal.connect") {
      return { callbackId: params.callbackId, signalName: params.signalName };
    }
    return null;
  },
};

const host = entry.createGodotJsBehaviourHost(bridge, {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});

const lifecycle = [];
const lifecycleHost = new GodotJsBehaviourHost({
  LifecycleProbe: () => ({
    async Awake() {
      lifecycle.push("Awake");
    },
    async Start() {
      lifecycle.push("Start");
    },
    async OnDestroy() {
      lifecycle.push("OnDestroy");
    },
  }),
}, bridge);
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.trigger_enter",
    payload: { handle: "missing_probe" },
  }),
  { status: "missing_instance", handle: "missing_probe" },
);
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "missing_probe" },
  }),
  { status: "missing_instance", handle: "missing_probe" },
);
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.start",
    payload: {
      className: "LifecycleProbe",
      handle: "probe",
      object: { __godotType: "ObjectRef", handle: "probe", className: "Node" },
    },
  }),
  { status: "started", handle: "probe" },
);
assert.deepEqual(lifecycle, ["Awake", "Start"]);
assert.ok(lifecycleHost.getInstance("probe"));
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.trigger_enter",
    payload: {
      handle: "probe",
      other: { __godotType: "ObjectRef", handle: "other", className: "Area3D" },
    },
  }),
  { status: "missing_instance", handle: "probe" },
);
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "probe" },
  }),
  { status: "destroyed", handle: "probe" },
);
assert.deepEqual(lifecycle, ["Awake", "Start", "OnDestroy"]);
assert.equal(lifecycleHost.getInstance("probe"), undefined);

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSUiSceneManager",
    handle: "ui_manager",
    object: { __godotType: "ObjectRef", handle: "ui_manager", className: "Node" },
  },
});

assert.ok(events.some(event => event.type === "ui-scene-resource-started"));
assert.ok(calls.some(call => call.op === "papi.node.get"));
assert.ok(calls.some(call => call.op === "papi.signal.connect"));
assert.ok(calls.some(call => call.op === "papi.resource.load"));
assert.ok(calls.some(call => call.op === "papi.scene.instantiate"));
const instantiateCall = calls.find(call => call.op === "papi.scene.instantiate");
assert.equal(instantiateCall.params.path, "res://ui/status_panel.tscn");
assert.notEqual(instantiateCall.params.path, "status_panel_scene");
assert.ok(calls.some(call => call.op === "papi.node.get_tree"));
assert.doesNotMatch(
  fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/JSUiSceneManager.ts"), "utf8"),
  /basketball|shoot_ball|record_score/i,
);

console.log("UI scene resource local regression passed.");
