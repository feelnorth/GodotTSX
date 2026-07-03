import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "puerts-basketball-resources-test");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({
  root,
  sourceDir: "sample-game/puerts-basketball",
  outputDir,
});
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

for (const resource of [
  "entry.js",
  "entry.mjs.js",
  "JSGameManager.js",
  "JSBallBehaviour.js",
  "Base/base.js",
  "Base/godot.js",
  "jsbradge.minigame-resources.json",
]) {
  assert.ok(fs.existsSync(path.join(outputDir, resource)), `Missing Basketball resource: ${resource}`);
}

for (const file of [
  "sample-game/puerts-basketball/JSGameManager.ts",
  "sample-game/puerts-basketball/JSBallBehaviour.ts",
  "sample-game/puerts-basketball/Base/godot.ts",
]) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(source, /papi\.object\./, `${file} must not use legacy PAPI object dispatch.`);
  assert.doesNotMatch(source, /spawn_ball|get_shot_velocity|record_prescore|record_score/, `${file} must not call basketball C++ helper methods.`);
  assert.doesNotMatch(source, /TYPED_METHOD_BASKETBALL/, `${file} must not define basketball-specific typed method ids.`);
}

const entry = require(path.join(outputDir, "entry.js"));
assert.equal(typeof entry.JSGameManager, "function");
assert.equal(typeof entry.JSBallBehaviour, "function");
assert.equal(typeof entry.createGodotJsBehaviourHost, "function");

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
const scheduled = [];
const businessEvents = [];
const inputFrames = [];
let currentNow = 1000;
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
        return objectRef(`ball_${nextBallId++}`, "RigidBody3D", 1003);
      }
      if (params.methodId === METHOD.getNode) {
        return objectRef(String(params.args[0]), "Node3D", 1002);
      }
      if (params.methodId === METHOD.addChild) {
        return null;
      }
      if (params.methodId === METHOD.applyCentralImpulse) {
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
  now: () => currentNow,
  setTimeout(callback, ms) {
    scheduled.push({ callback, ms });
    return scheduled.length;
  },
  recordEvent(type, detail) {
    businessEvents.push({ type, detail });
  },
};

const host = entry.createGodotJsBehaviourHost(bridge, context);
assert.equal(host.snapshot.instanceCount, 0);
const startResult = await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "basketball_manager",
    object: objectRef("basketball_manager", "Node3D", 1002),
  },
});
assert.deepEqual(startResult, { status: "started", handle: "basketball_manager" });
assert.equal(host.snapshot.instanceCount, 1);
assert.deepEqual(
  businessEvents.map(event => event.type),
  ["basketball-ts-ball-spawned"],
);
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "ResourceLoader" && call.params.methodId === METHOD.load));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "basketball_ball_scene" && call.params.methodId === METHOD.instantiate));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.target === "basketball_manager" && call.params.methodId === METHOD.addChild));

const manualShotEventIndex = businessEvents.length;
inputFrames[0] = { down: true, up: false, contacts: 0 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
inputFrames[0] = { down: false, up: true, contacts: 0 };
currentNow = 1750;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });

for (const methodId of [INPUT.mouseDown, INPUT.mouseUp, INPUT.touchCount]) {
  assert.ok(
    calls.some(call => call.op === "typed.input.call" && call.params.methodId === methodId),
    `TS gameplay must read input through typed input method ${methodId}.`,
  );
}
assert.ok(calls.some(call => call.op === "typed.object.set" && call.params.propertyId === PROPERTY.freeze && call.params.value === false));
assert.ok(calls.some(call => call.op === "typed.object.set" && call.params.propertyId === PROPERTY.linearVelocity));
assert.ok(calls.some(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse));
assert.equal(scheduled[0].ms, 500);
assert.deepEqual(
  businessEvents.slice(manualShotEventIndex).map(event => event.type),
  ["basketball-ts-shot", "basketball-ts-respawn-scheduled"],
);
const shotEvent = businessEvents[manualShotEventIndex];
assert.equal(shotEvent.detail?.power, 0.75);
assert.deepEqual(shotEvent.detail?.velocity, { __godotType: "Vector3", x: 2.5, y: 7.5, z: 0 });

const impulseCountAfterFirstShot = calls.filter(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse).length;
const skippedShotEventIndex = businessEvents.length;
inputFrames[0] = { down: true, up: false, contacts: 0 };
currentNow = 1800;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
inputFrames[0] = { down: false, up: true, contacts: 0 };
currentNow = 1820;
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
assert.deepEqual(
  businessEvents.slice(skippedShotEventIndex).map(event => event.type),
  ["basketball-ts-shot-skipped"],
);
assert.equal(
  calls.filter(call => call.op === "typed.object.call" && call.params.methodId === METHOD.applyCentralImpulse).length,
  impulseCountAfterFirstShot,
  "A second click before respawn must not control the airborne shot ball.",
);

scheduled[0].callback();
for (let index = 0; index < 20; index += 1) {
  await new Promise(resolve => setImmediate(resolve));
}
assert.deepEqual(
  businessEvents.slice(manualShotEventIndex).map(event => event.type),
  [
    "basketball-ts-shot",
    "basketball-ts-respawn-scheduled",
    "basketball-ts-shot-skipped",
    "basketball-ts-ball-spawned",
  ],
);

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "ball_behaviour",
    object: objectRef("ball_behaviour", "RigidBody3D", 1003),
  },
});
const triggerEventStart = businessEvents.length;
assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.trigger_enter",
    payload: {
      handle: "ball_behaviour",
      other: objectRef("prescore_trigger", "Area3D", 1002),
    },
  }),
  { status: "triggered", handle: "ball_behaviour" },
);
assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.trigger_enter",
    payload: {
      handle: "ball_behaviour",
      other: objectRef("scored_trigger", "Area3D", 1002),
    },
  }),
  { status: "triggered", handle: "ball_behaviour" },
);
assert.deepEqual(
  businessEvents.slice(triggerEventStart).map(event => event.type),
  ["basketball-ts-prescore-recorded", "basketball-ts-prescore", "basketball-ts-score-recorded", "basketball-ts-score"],
);
assert.equal(
  calls.some(
    call =>
      call.op === "typed.object.call" &&
      [5001, 5002, 5003, 5004].includes(call.params.methodId),
  ),
  false,
  "Basketball sample must not use game-specific typed method ids.",
);

const managerSource = fs.readFileSync(path.join(outputDir, "JSGameManager.js"), "utf8");
assert.match(managerSource, /ResourceLoader/);
assert.match(managerSource, /PackedScene/);
assert.match(managerSource, /applyCentralImpulse/);
assert.doesNotMatch(managerSource, /get_shot_velocity|spawn_ball/);
const godotFacadeSource = fs.readFileSync(path.join(outputDir, "Base", "godot.js"), "utf8");
assert.match(godotFacadeSource, /typed\.object\.call/);
assert.doesNotMatch(godotFacadeSource, /papi\.object\./);

console.log("Puerts Basketball Godot TS port regression passed.");
