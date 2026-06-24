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
const calls = [];
const events = [];
const scheduled = [];
const inputFrames = [];
let now = 1000;
let ballIndex = 0;

const TYPED_METHOD = {
  spawnBall: 5001,
  getShotVelocity: 5002,
  recordPrescore: 5003,
  recordScore: 5004,
};
const TYPED_INPUT = {
  getMouseButtonDown: 6001,
  getMouseButtonUp: 6002,
  getMouseButton: 6003,
  getTouchCount: 6004,
};
const TYPED_PROPERTY = {
  freeze: 7001,
  linearVelocity: 7002,
};
const typedMethodNames = new Map([
  [TYPED_METHOD.spawnBall, "spawn_ball"],
  [TYPED_METHOD.getShotVelocity, "get_shot_velocity"],
  [TYPED_METHOD.recordPrescore, "record_prescore"],
  [TYPED_METHOD.recordScore, "record_score"],
  [TYPED_INPUT.getMouseButtonDown, "get_mouse_button_down"],
  [TYPED_INPUT.getMouseButtonUp, "get_mouse_button_up"],
  [TYPED_INPUT.getMouseButton, "get_mouse_button"],
  [TYPED_INPUT.getTouchCount, "get_touch_count"],
]);

const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "typed.input.call") {
      const frame = inputFrames[0] ?? {};
      if (params.methodId === TYPED_INPUT.getMouseButtonDown) {
        return frame.down === true;
      }
      if (params.methodId === TYPED_INPUT.getMouseButtonUp) {
        return frame.up === true;
      }
      if (params.methodId === TYPED_INPUT.getMouseButton) {
        return frame.held === true;
      }
      if (params.methodId === TYPED_INPUT.getTouchCount) {
        return frame.contacts ?? 0;
      }
    }
    if (op === "typed.object.call" && params.methodId === TYPED_METHOD.spawnBall) {
      ballIndex += 1;
      return { __godotType: "ObjectRef", handle: `basketball_ball_${ballIndex}`, className: "RigidBody3D" };
    }
    if (op === "typed.object.call" && params.methodId === TYPED_METHOD.getShotVelocity) {
      return { __godotType: "Vector3", x: 2.5, y: 7.5, z: 0 };
    }
    if (op === "typed.object.call" && params.methodId === TYPED_METHOD.recordPrescore) {
      return null;
    }
    if (op === "typed.object.call" && params.methodId === TYPED_METHOD.recordScore) {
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
      object: { __godotType: "ObjectRef", handle: "probe", className: "Node" },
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
    object: { __godotType: "ObjectRef", handle: "basketball_manager", className: "BasketballGameManager" },
  },
});

assert.deepEqual(events.map(event => event.type), ["basketball-ts-ball-spawned"]);
assert.equal(events[0].detail.ball.handle, "basketball_ball_1");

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

scheduled[0].callback();
for (let index = 0; index < 5; index += 1) {
  await Promise.resolve();
}
assert.ok(events.some(event => event.type === "basketball-ts-ball-spawned" && event.detail.ball.handle === "basketball_ball_2"));

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "basketball_ball_2",
    object: { __godotType: "ObjectRef", handle: "basketball_ball_2", className: "RigidBody3D" },
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_2",
    other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" },
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "basketball_ball_2",
    other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" },
  },
});

assert.ok(events.some(event => event.type === "basketball-ts-prescore"), "local TS-first harness must emit basketball-ts-prescore.");
assert.ok(events.some(event => event.type === "basketball-ts-score"), "local TS-first harness must emit basketball-ts-score.");
assert.deepEqual(
  calls
    .filter(call => call.op === "typed.object.call" || call.op === "typed.input.call")
    .map(call => typedMethodNames.get(call.params.methodId)),
  [
    "spawn_ball",
    "get_touch_count",
    "get_mouse_button_down",
    "get_mouse_button_up",
    "get_touch_count",
    "get_mouse_button_down",
    "get_mouse_button_up",
    "get_shot_velocity",
    "spawn_ball",
    "record_prescore",
    "record_score",
  ],
);
for (const method of ["get_mouse_button_down", "get_mouse_button_up", "get_touch_count"]) {
  assert.ok(
    calls.some(call => call.op === "typed.input.call" && typedMethodNames.get(call.params.methodId) === method),
    `Expected basketball TS to call Input.${method} through typed ABI.`,
  );
}
for (const method of ["get_mouse_button_down", "get_mouse_button_up"]) {
  const inputMouseCalls = calls.filter(
    call => call.op === "typed.input.call" && typedMethodNames.get(call.params.methodId) === method,
  );
  assert.ok(inputMouseCalls.length > 0, `Expected basketball TS to call Input.${method}.`);
  for (const call of inputMouseCalls) {
    assert.deepEqual(call.params.args, [1], `Input.${method} must use Godot MOUSE_BUTTON_LEFT.`);
  }
}
assert.ok(
  calls.some(call => call.op === "typed.object.set" && call.params.propertyId === TYPED_PROPERTY.linearVelocity),
  "TS must drive Godot ball velocity through typed ABI.",
);

console.log("Basketball local TS-first regression passed.");
