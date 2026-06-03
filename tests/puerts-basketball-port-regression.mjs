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

assert.match(
  fs.readFileSync(path.join(root, "sample-game/puerts-basketball/entry.ts"), "utf8"),
  /GodotBehaviourRegistry|registerBehaviour/,
);

const rawObjectPapiCallPattern = /\bbridge\s*\.\s*call\s*\(\s*["']papi\.object\.(?:set|get|call)["']/;
for (const source of [
  'bridge.call("papi.object.set"',
  "bridge.call ('papi.object.get'",
  'bridge.call(\n  "papi.object.call"',
]) {
  assert.match(source, rawObjectPapiCallPattern);
}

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

const gameManagerSource = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSGameManager.ts"), "utf8");
assert.doesNotMatch(
  gameManagerSource,
  rawObjectPapiCallPattern,
  "Basketball TS gameplay should use facade/ObjectRef helpers instead of raw object PAPI calls.",
);
const ballBehaviourSource = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSBallBehaviour.ts"), "utf8");
assert.doesNotMatch(
  ballBehaviourSource,
  rawObjectPapiCallPattern,
  "Basketball ball behaviour should use facade/ObjectRef helpers instead of raw object PAPI calls.",
);

const entry = require(path.join(outputDir, "entry.js"));
const { JSGameManager: JSGameManagerClass } = require(path.join(outputDir, "JSGameManager.js"));
assert.equal(typeof entry.JSGameManager, "function");
assert.equal(typeof entry.JSBallBehaviour, "function");
assert.equal(typeof entry.createGodotJsBehaviourHost, "function");

const calls = [];
const scheduled = [];
const businessEvents = [];
const inputFrames = [];
const allowedObjectCallMethods = new Set([
  "spawn_ball",
  "get_shot_velocity",
  "record_prescore",
  "record_score",
  "get_mouse_button_down",
  "get_mouse_button_up",
  "get_mouse_button",
  "get_touch_count",
]);
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "papi.object.call") {
      assert.ok(allowedObjectCallMethods.has(params.method), `Unexpected papi.object.call method: ${params.method}`);
      if (params.target === "Input") {
        const frame = inputFrames[0] ?? {};
        if (params.method === "get_mouse_button_down") {
          return frame.down === true;
        }
        if (params.method === "get_mouse_button_up") {
          return frame.up === true;
        }
        if (params.method === "get_mouse_button") {
          return frame.held === true;
        }
        if (params.method === "get_touch_count") {
          return frame.contacts ?? 0;
        }
      }
      if (params.method === "spawn_ball") {
        return { __godotType: "ObjectRef", handle: `ball_${calls.length}`, className: "RigidBody3D" };
      }
      if (params.method === "get_shot_velocity") {
        return { __godotType: "Vector3", x: 0, y: 7.5, z: -2.5 };
      }
    }
    return null;
  },
};
const managerRef = {
  bridge,
  handle: "basketball_manager",
  className: "BasketballGameManager",
  call(method, args) {
    return bridge.call("papi.object.call", {
      target: this.handle,
      method,
      args,
    });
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
let currentNow = 1000;

JSGameManagerClass.instance = undefined;
const raceCalls = [];
let resolveDelayedSpawn;
const delayedBridge = {
  call(op, params) {
    raceCalls.push({ op, params });
    if (op === "papi.object.call") {
      if (params.method === "spawn_ball") {
        return new Promise(resolve => {
          resolveDelayedSpawn = resolve;
        });
      }
      if (params.method === "record_prescore") {
        return null;
      }
    }
    return null;
  },
};
const delayedContext = {
  bridge: delayedBridge,
  now: () => currentNow,
  setTimeout(callback, ms) {
    scheduled.push({ callback, ms });
    return scheduled.length;
  },
};
const raceHost = entry.createGodotJsBehaviourHost(delayedBridge, delayedContext);
const raceManagerStart = raceHost.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "race_manager",
    object: { __godotType: "ObjectRef", handle: "race_manager", className: "BasketballGameManager" },
  },
});
await raceHost.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "race_ball",
    object: { __godotType: "ObjectRef", handle: "race_ball", className: "RigidBody3D" },
  },
});
let raceTriggerError = null;
let raceTriggerResult = null;
try {
  raceTriggerResult = await raceHost.dispatchEvent({
    type: "godot.behaviour.trigger_enter",
    payload: {
      handle: "race_ball",
      other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" },
    },
  });
} catch (error) {
  raceTriggerError = error;
}
assert.equal(typeof resolveDelayedSpawn, "function");
resolveDelayedSpawn({ __godotType: "ObjectRef", handle: "race_spawned_ball", className: "RigidBody3D" });
assert.deepEqual(await raceManagerStart, { status: "started", handle: "race_manager" });
assert.equal(raceTriggerError, null);
assert.deepEqual(raceTriggerResult, { status: "triggered", handle: "race_ball" });
assert.ok(
  raceCalls.some(
    call =>
      call.op === "papi.object.call" &&
      call.params.target === "race_manager" &&
      call.params.method === "record_prescore",
  ),
);

const manager = entry.JSGameManager(managerRef, context);
const managerStartEventIndex = businessEvents.length;
await manager.Start();
assert.deepEqual(
  businessEvents.slice(managerStartEventIndex).map(event => event.type),
  ["basketball-ts-ball-spawned"],
);
assert.equal(businessEvents.at(-1).detail?.ball?.handle, "ball_1");
const manualShotEventIndex = businessEvents.length;
inputFrames[0] = { down: true, up: false, contacts: 0 };
await manager.Update();
inputFrames[0] = { down: false, up: true, contacts: 0 };
currentNow = 1750;
await manager.Update();

assert.ok(calls.some(call => call.op === "papi.object.call" && call.params.method === "spawn_ball"));
for (const method of ["get_mouse_button_down", "get_mouse_button_up", "get_touch_count"]) {
  assert.ok(
    calls.some(call => call.op === "papi.object.call" && call.params.target === "Input" && call.params.method === method),
    `TS gameplay must read Input.${method} through object PAPI.`,
  );
}
for (const method of ["get_mouse_button_down", "get_mouse_button_up"]) {
  const inputMouseCalls = calls.filter(
    call => call.op === "papi.object.call" && call.params.target === "Input" && call.params.method === method,
  );
  assert.ok(inputMouseCalls.length > 0, `Expected basketball TS to call Input.${method}.`);
  for (const call of inputMouseCalls) {
    assert.deepEqual(call.params.args, [1], `Input.${method} must use Godot MOUSE_BUTTON_LEFT.`);
  }
}
assert.ok(calls.some(call => call.op === "papi.object.set" && call.params.property === "freeze" && call.params.value === false));
assert.ok(
  calls.some(
    call =>
      call.op === "papi.object.call" &&
      call.params.target === "basketball_manager" &&
      call.params.method === "get_shot_velocity" &&
      call.params.args[0] === 0.75,
  ),
  "TS gameplay must ask Godot scene data for shot velocity instead of hardcoding a world-axis direction.",
);
const velocitySet = calls.find(call => call.op === "papi.object.set" && call.params.property === "linear_velocity");
assert.deepEqual(velocitySet.params.value, { __godotType: "Vector3", x: 0, y: 7.5, z: -2.5 });
assert.equal(scheduled[0].ms, 500);
assert.deepEqual(
  businessEvents.slice(manualShotEventIndex).map(event => event.type),
  ["basketball-ts-shot", "basketball-ts-respawn-scheduled"],
);
const shotEvent = businessEvents[manualShotEventIndex];
assert.equal(shotEvent.detail?.power, 0.75);
assert.deepEqual(shotEvent.detail?.velocity, { __godotType: "Vector3", x: 0, y: 7.5, z: -2.5 });
assert.equal(shotEvent.detail?.ball?.handle, "ball_1");
assert.equal(shotEvent.detail?.diagnostics, undefined);
assert.equal(businessEvents[manualShotEventIndex + 1].detail?.delayMs, 500);
assert.equal(
  businessEvents.some(event => /^(wechat|douyin)\.touch_/.test(event.type)),
  false,
  "Platform touch paths must not be recorded as basketball TS business events.",
);
const velocitySetCountAfterFirstShot = calls.filter(call => call.op === "papi.object.set" && call.params.property === "linear_velocity").length;
const skippedShotEventIndex = businessEvents.length;
inputFrames[0] = { down: true, up: false, contacts: 0 };
currentNow = 1800;
await manager.Update();
inputFrames[0] = { down: false, up: true, contacts: 0 };
currentNow = 1820;
await manager.Update();
assert.deepEqual(
  businessEvents.slice(skippedShotEventIndex).map(event => event.type),
  ["basketball-ts-shot-skipped"],
);
assert.equal(businessEvents[skippedShotEventIndex].detail?.reason, "no-ready-ball");
assert.equal(
  calls.filter(call => call.op === "papi.object.set" && call.params.property === "linear_velocity").length,
  velocitySetCountAfterFirstShot,
  "A second click before respawn must not re-apply velocity to the airborne shot ball.",
);
scheduled[0].callback();
for (let index = 0; index < 5; index += 1) {
  await Promise.resolve();
}
assert.ok(calls.filter(call => call.op === "papi.object.call" && call.params.method === "spawn_ball").length >= 2);
assert.deepEqual(
  businessEvents.slice(manualShotEventIndex).map(event => event.type),
  [
    "basketball-ts-shot",
    "basketball-ts-respawn-scheduled",
    "basketball-ts-shot-skipped",
    "basketball-ts-ball-spawned",
  ],
);
assert.match(businessEvents[manualShotEventIndex + 3].detail?.ball?.handle, /^ball_\d+$/);
assert.notEqual(businessEvents[manualShotEventIndex + 3].detail?.ball?.handle, "ball_1");

const entrySource = fs.readFileSync(path.join(outputDir, "entry.mjs.js"), "utf8");
assert.match(entrySource, /JSGameManager/);
const managerSource = fs.readFileSync(path.join(outputDir, "JSGameManager.js"), "utf8");
assert.match(managerSource, /linear_velocity/);
assert.match(managerSource, /get_shot_velocity/);
assert.match(managerSource, /basketball-ts-shot-skipped/);
assert.match(managerSource, /basketball-ts-stale-respawn-skipped/);
const godotFacadeSource = fs.readFileSync(path.join(outputDir, "Base", "godot.js"), "utf8");
assert.match(godotFacadeSource, /papi\.object\.set/);
assert.match(godotFacadeSource, /class GodotJsBehaviourHost/);

const host = entry.createGodotJsBehaviourHost(bridge, context);
assert.equal(host.snapshot.instanceCount, 0);
const startResult = await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "basketball_manager",
    object: { __godotType: "ObjectRef", handle: "basketball_manager", className: "BasketballGameManager" },
  },
});
assert.deepEqual(startResult, { status: "started", handle: "basketball_manager" });
assert.equal(host.snapshot.instanceCount, 1);

currentNow = 3000;
assert.deepEqual(
  await host.dispatchEvent({ type: "wechat.touch_start", payload: { touches: [{ identifier: 1 }] } }),
  { status: "ignored" },
);
inputFrames[0] = { down: true, up: false, contacts: 1 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
currentNow = 3800;
inputFrames[0] = { down: false, up: true, contacts: 0 };
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "basketball_manager", delta: 0.016 } });
assert.ok(
  calls.some(
    call =>
      call.op === "papi.object.set" &&
      call.params.property === "linear_velocity" &&
      call.params.value?.__godotType === "Vector3" &&
      call.params.value.y > 7,
  ),
);

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "ball_behaviour",
    object: { __godotType: "ObjectRef", handle: "ball_behaviour", className: "RigidBody3D" },
  },
});
const triggerCallStart = calls.length;
const triggerEventStart = businessEvents.length;
const unprescoredScoreResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" },
  },
});
assert.deepEqual(unprescoredScoreResult, { status: "triggered", handle: "ball_behaviour" });
const nonAreaPrescoreResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Node3D" },
  },
});
assert.deepEqual(nonAreaPrescoreResult, { status: "triggered", handle: "ball_behaviour" });
const triggerResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" },
  },
});
assert.deepEqual(triggerResult, { status: "triggered", handle: "ball_behaviour" });
const duplicatePrescoreResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" },
  },
});
assert.deepEqual(duplicatePrescoreResult, { status: "triggered", handle: "ball_behaviour" });
const notScoredTriggerResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "NotScoredTrigger", className: "Area3D" },
  },
});
assert.deepEqual(notScoredTriggerResult, { status: "triggered", handle: "ball_behaviour" });
const scoredTriggerResult = await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour",
    other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" },
  },
});
assert.deepEqual(scoredTriggerResult, { status: "triggered", handle: "ball_behaviour" });
const triggerCalls = calls.slice(triggerCallStart).filter(call => call.op === "papi.object.call");
assert.deepEqual(
  triggerCalls.map(call => call.params.method),
  ["record_prescore", "record_score"],
);
for (const call of triggerCalls) {
  assert.equal(call.params.target, "basketball_manager");
  assert.equal(call.params.args.length, 1);
  assert.ok(["ball_behaviour"].includes(call.params.args[0]?.handle));
}
const triggerEvents = businessEvents.slice(triggerEventStart);
assert.deepEqual(
  triggerEvents.map(event => event.type),
  ["basketball-ts-prescore", "basketball-ts-score"],
);
assert.equal(triggerEvents[0].detail?.ball?.handle, "ball_behaviour");
assert.equal(triggerEvents[0].detail?.trigger?.handle, "prescore_trigger");
assert.equal(triggerEvents[1].detail?.ball?.handle, "ball_behaviour");
assert.equal(triggerEvents[1].detail?.trigger?.handle, "scored_trigger");

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSBallBehaviour",
    handle: "ball_behaviour_path",
    object: { __godotType: "ObjectRef", handle: "ball_behaviour_path", className: "RigidBody3D" },
  },
});
const pathTriggerCallStart = calls.length;
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour_path",
    other: { __godotType: "ObjectRef", handle: "Court/PrescoreTrigger", className: "Area3D" },
  },
});
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "ball_behaviour_path",
    other: { __godotType: "ObjectRef", handle: "Court/ScoredTrigger", className: "Area3D" },
  },
});
const pathTriggerCalls = calls.slice(pathTriggerCallStart).filter(call => call.op === "papi.object.call");
assert.deepEqual(
  pathTriggerCalls.map(call => call.params.method),
  ["record_prescore", "record_score"],
);
for (const call of pathTriggerCalls) {
  assert.equal(call.params.target, "basketball_manager");
  assert.equal(call.params.args.length, 1);
  assert.ok(["ball_behaviour_path"].includes(call.params.args[0]?.handle));
}

const tapHost = entry.createGodotJsBehaviourHost(bridge, context);
await tapHost.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSGameManager",
    handle: "tap_basketball_manager",
    object: { __godotType: "ObjectRef", handle: "tap_basketball_manager", className: "BasketballGameManager" },
  },
});
const tapCallStart = calls.length;
currentNow = 5000;
inputFrames[0] = { down: false, up: false, contacts: 0 };
assert.deepEqual(
  await tapHost.dispatchEvent({ type: "wechat.touch_start", payload: { touches: [{ identifier: 1 }] } }),
  { status: "ignored" },
);
currentNow = 5120;
assert.deepEqual(
  await tapHost.dispatchEvent({ type: "wechat.touch_end", payload: { touches: [] } }),
  { status: "ignored" },
);
await tapHost.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "tap_basketball_manager", delta: 0.016 } });
const tapShotVelocity = calls.slice(tapCallStart).find(
  call =>
    call.op === "papi.object.set" &&
    call.params.property === "linear_velocity" &&
    call.params.value?.__godotType === "Vector3",
);
assert.equal(tapShotVelocity, undefined, "Direct touch events must not drive BehaviourHost-owned input state.");

console.log("Puerts Basketball Godot TS port regression passed.");
