import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "basketball-local-ts-first");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({
  root,
  sourceDir: "sample-game/puerts-basketball",
  outputDir,
});
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const entry = require(path.join(outputDir, "entry.js"));
const { GodotJsBehaviourHost } = require(path.join(outputDir, "Base", "godot.js"));
const baseSource = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/Base/godot.ts"), "utf8");
assert.match(baseSource, /Awake\?\(\): void \| Promise<void>/);
assert.match(baseSource, /OnDestroy\?\(\): void \| Promise<void>/);
assert.match(baseSource, /godot\.behaviour\.destroy/);
assert.match(baseSource, /destroyBehaviour/);
assert.doesNotMatch(baseSource, /TYPED_METHOD_BASKETBALL|papi\.object\./);

const METHOD = {
  applyCentralImpulse: 3001,
  getNode: 3002,
  addChild: 3003,
  instantiate: 3006,
  load: 3007,
};
const PROPERTY = {
  position: 4001,
  mass: 4002,
  freeze: 4003,
  linearVelocity: 4004,
  name: 4005,
};
const INPUT = {
  mouseDown: 6001,
  mouseUp: 6002,
  mouseHeld: 6003,
  touchCount: 6004,
};

function objectRef(handle, className, typedClassId = 1001) {
  return {
    __godotType: "ObjectRef",
    handle,
    className,
    typedClassId,
  };
}

const calls = [];
const events = [];
const scheduled = [];
const inputFrames = [];
let now = 1000;
let nextBallId = 1;
const positions = {
  "../BallSpawnPoint": { __godotType: "Vector3", x: 2.95, y: 1.87, z: 0 },
  "../ScoredTrigger": { __godotType: "Vector3", x: 5.69, y: 2.707, z: 0 },
};

const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "typed.input.call") {
      const frame = inputFrames[0] ?? {};
      if (params.methodId === INPUT.mouseDown) return frame.down === true;
      if (params.methodId === INPUT.mouseUp) return frame.up === true;
      if (params.methodId === INPUT.mouseHeld) return frame.held === true;
      if (params.methodId === INPUT.touchCount) return frame.contacts ?? 0;
    }
    if (op === "typed.object.call") {
      if (params.target === "ResourceLoader" && params.methodId === METHOD.load) {
        assert.deepEqual(params.args, ["res://scenes/basketball/basketball_ball.tscn", "PackedScene", 1]);
        return objectRef("basketball_ball_scene", "PackedScene", 1005);
      }
      if (params.target === "basketball_ball_scene" && params.methodId === METHOD.instantiate) {
        return objectRef(`basketball_ball_${nextBallId++}`, "RigidBody3D", 1003);
      }
      if (params.methodId === METHOD.getNode) {
        return objectRef(String(params.args[0]), "Node3D", 1002);
      }
      if (params.methodId === METHOD.addChild || params.methodId === METHOD.applyCentralImpulse) {
        return null;
      }
    }
    if (op === "typed.object.get" && params.propertyId === PROPERTY.position) {
      return positions[String(params.target)] ?? { __godotType: "Vector3", x: 0, y: 0, z: 0 };
    }
    if (op === "typed.object.set") {
      return null;
    }
    return null;
  },
};

const context = {
  bridge,
  now: () => now,
  setTimeout(callback, ms) {
    scheduled.push({ callback, ms });
    return scheduled.length;
  },
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
};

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
}, bridge, context);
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
      object: objectRef("probe", "Node"),
    },
  }),
  { status: "started", handle: "probe" },
);
assert.deepEqual(lifecycle, ["Awake", "Start"]);
assert.deepEqual(lifecycleHost.snapshot, { instanceCount: 1, handles: ["probe"] });
assert.deepEqual(
  await lifecycleHost.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "probe" },
  }),
  { status: "destroyed", handle: "probe" },
);
assert.deepEqual(lifecycle, ["Awake", "Start", "OnDestroy"]);
assert.deepEqual(lifecycleHost.snapshot, { instanceCount: 0, handles: [] });

const host = entry.createGodotJsBehaviourHost(bridge, context);
await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "basketball_manager",
    object: objectRef("basketball_manager", "Node3D", 1002),
  },
});

assert.deepEqual(events.map(event => event.type), ["basketball-ts-ball-spawned"]);
assert.equal(events[0].detail.ball.handle, "basketball_ball_1");
assert.deepEqual(
  host.snapshot.handles,
  ["basketball_manager"],
  "JSGameManager must not manually start dynamic ball behaviour; Godot TS script slots own that lifecycle.",
);
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "ResourceLoader" && call.params.methodId === METHOD.load));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "basketball_ball_scene" && call.params.methodId === METHOD.instantiate));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "basketball_manager" && call.params.methodId === METHOD.addChild));

const manager = host.getInstance("basketball_manager");
assert.ok(manager, "Basketball manager instance must be registered.");
manager.currentBall = null;
manager.currentScoringBall = null;
const recoveryStart = events.length;
inputFrames[0] = { down: true, up: false, contacts: 1 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
inputFrames[0] = { down: false, up: true, contacts: 0 };
now = 1250;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
for (let index = 0; index < 20; index += 1) {
  await new Promise(resolve => setImmediate(resolve));
}
assert.deepEqual(
  events.slice(recoveryStart).map(event => event.type),
  ["basketball-ts-shot-skipped", "basketball-ts-ball-spawned"],
  "A valid input with no ready ball and no airborne scoring ball must recover by spawning a controllable ball.",
);
assert.equal(events.at(-1).detail.ball.handle, "basketball_ball_2");
assert.equal(
  calls.some(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse),
  false,
  "Ready-ball recovery must not apply force to a missing or airborne ball.",
);

now = 1000;
inputFrames[0] = { down: true, up: false, contacts: 1 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
now = 1750;
inputFrames[0] = { down: false, up: true, contacts: 0 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });

const shot = events.find(event => event.type === "basketball-ts-shot");
assert.ok(shot, "local TS-first harness must emit basketball-ts-shot.");
assert.deepEqual(shot.detail.velocity, { __godotType: "Vector3", x: 2.5, y: 7.5, z: 0 });
assert.equal(scheduled[0].ms, 500);
assert.equal(
  events.some(event => /^(wechat|douyin)\.touch_/.test(event.type)),
  false,
  "Platform touch paths must not be recorded as basketball TS business events.",
);
assert.ok(calls.some(call => call.op === "typed.object.set" && call.params.propertyId === PROPERTY.freeze && call.params.value === false));
assert.ok(calls.some(call => call.op === "typed.object.set" && call.params.propertyId === PROPERTY.linearVelocity));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse));

const impulseCountAfterFirstShot = calls.filter(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse).length;
const skippedShotStart = events.length;
inputFrames[0] = { down: true, up: false, contacts: 0 };
now = 1800;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
inputFrames[0] = { down: false, up: true, contacts: 0 };
now = 1820;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
assert.deepEqual(events.slice(skippedShotStart).map(event => event.type), ["basketball-ts-shot-skipped"]);
assert.equal(
  calls.filter(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse).length,
  impulseCountAfterFirstShot,
  "A second click before respawn must not control the airborne shot ball.",
);

scheduled[0].callback();
for (let index = 0; index < 20; index += 1) {
  await new Promise(resolve => setImmediate(resolve));
}
assert.ok(events.some(event => event.type === "basketball-ts-ball-spawned" && event.detail.ball.handle === "basketball_ball_3"));
assert.equal(
  host.snapshot.handles.includes("basketball_ball_3"),
  false,
  "Newly spawned balls must wait for Godot ScriptInstance lifecycle instead of being manually started by JSGameManager.",
);

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "basketball_ball_3",
    object: objectRef("basketball_ball_3", "RigidBody3D", 1003),
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_3",
    other: objectRef("prescore_trigger", "Area3D", 1002),
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_3",
    other: objectRef("scored_trigger", "Area3D", 1002),
  },
});

assert.ok(events.some(event => event.type === "basketball-ts-prescore"), "local TS-first harness must emit basketball-ts-prescore.");
assert.ok(events.some(event => event.type === "basketball-ts-score"), "local TS-first harness must emit basketball-ts-score.");
assert.equal(
  calls.some(
    call =>
      call.op === "typed.object.call" &&
      [5001, 5002, 5003, 5004].includes(call.params.methodId),
  ),
  false,
  "Basketball sample must not use game-specific typed method ids.",
);

for (const methodId of [INPUT.mouseDown, INPUT.mouseUp, INPUT.touchCount]) {
  assert.ok(
    calls.some(call => call.op === "typed.input.call" && call.params.methodId === methodId),
    `Expected basketball TS to call Input method ${methodId} through typed ABI.`,
  );
}
for (const methodId of [INPUT.mouseDown, INPUT.mouseUp]) {
  const inputMouseCalls = calls.filter(call => call.op === "typed.input.call" && call.params.methodId === methodId);
  assert.ok(inputMouseCalls.length > 0, `Expected basketball TS to call Input method ${methodId}.`);
  for (const call of inputMouseCalls) {
    assert.deepEqual(call.params.args, [1], `Input method ${methodId} must use Godot MOUSE_BUTTON_LEFT.`);
  }
}

const managerSource = fs.readFileSync(path.join(outputDir, "JSGameManager.js"), "utf8");
assert.match(managerSource, /ResourceLoader/);
assert.match(managerSource, /PackedScene/);
assert.match(managerSource, /applyCentralImpulse/);
assert.doesNotMatch(managerSource, /get_shot_velocity|spawn_ball/);
assert.doesNotMatch(managerSource, /basketball_ball_web|usesHostManagedBallBehaviour|startBallBehaviour|behaviourHost|runtimeKind/);

console.log("Basketball local TS-first regression passed.");
