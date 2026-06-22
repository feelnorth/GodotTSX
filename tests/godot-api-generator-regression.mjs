import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ButtonApi,
  CharacterBody3DApi,
  GODOT_GENERATED_CLASS_REGISTRY,
  GODOT_GENERATED_PAPI_CLASS_DEFINITIONS,
  GODOT_GENERATED_SINGLETONS,
  GeneratedGodotApi,
  GeneratedGodotClassRegistry,
  GeneratedGodotInheritanceRegistry,
  LabelApi,
  registerGeneratedGodotClasses,
  wrapGeneratedPapiObject,
} from "../dist/js-core/generated/godot.generated.js";
import { Vector2, createGodotApiClient } from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import { createGodotPapiRuntime } from "../dist/js-core/godot-papi-runtime.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const generatedPath = path.join(root, "js-core/generated/godot.generated.ts");
const generated = fs.readFileSync(generatedPath, "utf8");
const coverage = JSON.parse(fs.readFileSync(path.join(root, "js-core/generated/godot.generated.coverage.json"), "utf8"));
const generatorSource = fs.readFileSync(path.join(root, "tools/generate-godot-api/generate-godot-api.cjs"), "utf8");

const generatedChecksDir = fs.mkdtempSync(path.join(root, ".generated-checks-"));
try {
  const fixturePath = path.join(root, "api-fixtures/godot-extension-api.sample.json");
  const generatedCheckPath = path.join(generatedChecksDir, "godot.generated.ts");
  const exposurePath = path.join(generatedChecksDir, "exposure.json");
  fs.writeFileSync(
    exposurePath,
    `${JSON.stringify(
      {
        classes: ["Object", "Node", "Button", "Node3D", "RigidBody3D"],
        includeInherits: false,
        includeSignals: true,
        includeEnums: true,
        includeProperties: true,
        includeMethods: true,
        excludeClasses: ["Button"],
        includeSingletons: [],
      },
      null,
      2,
    )}\n`,
  );
  execFileSync(
    process.execPath,
    [
      path.join(root, "tools/generate-godot-api/generate-godot-api.cjs"),
      fixturePath,
      generatedCheckPath,
      exposurePath,
    ],
    { cwd: root, stdio: "pipe" },
  );

  const generatedCheck = fs.readFileSync(generatedCheckPath, "utf8");
  assert.doesNotMatch(generatedCheck, /export class ButtonApi\b/);
  assert.match(generatedCheck, /export class Node3DApi\b/);
  assert.match(
    generatedCheck,
    /export const GeneratedGodotInheritanceRegistry =\n\{\} as const;/,
  );
} finally {
  fs.rmSync(generatedChecksDir, { recursive: true, force: true });
}

for (const token of [
  "export class NodeApi",
  "export class ControlApi",
  "export class ColorRectApi",
  "export class LabelApi",
  "export class ButtonApi",
  "export class ResourceLoaderApi",
  "export class Node3DApi",
  "setPosition(value: GodotVector3)",
  "callLookAt(target: GodotVector3)",
  "export class RigidBody3DApi",
  "export class CharacterBody3DApi",
  "setVelocity(value: GodotVector3)",
  "getVelocity(): Promise<GodotVector3>",
  "callMoveAndSlide(): Promise<boolean>",
  "export class RayCast3DApi",
  "setTargetPosition(value: GodotVector3)",
  "callIsColliding(): Promise<boolean>",
  "callGetCollider(): Promise<Node3DApi>",
  "export class AnimationPlayerApi",
  "callPlay(name?: string)",
  "callIsPlaying(): Promise<boolean>",
  "export class AudioStreamPlayerApi",
  "setStream(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle)",
  "callPlay(from_position?: number)",
  "export class TimerApi",
  "callStart(time_sec?: number)",
  "onTimeout(callback: GodotSignalCallback)",
  "export class CompressedTexture2DApi",
  "export const GeneratedGodotClassRegistry",
  "getInput()",
  "setSize(value: GodotVector2)",
  "createColorRect()",
  "createCharacterBody3D()",
  "createRayCast3D()",
  "createAnimationPlayer()",
  "createAudioStreamPlayer()",
  "createTimer()",
  "getResourceLoader()",
  "callGrabFocus()",
  "onPressed(callback: GodotSignalCallback)",
  "GODOT_GENERATED_CLASS_REGISTRY",
  "GODOT_GENERATED_PAPI_CLASS_DEFINITIONS",
  "registerGeneratedGodotClasses",
  "GeneratedGodotApi",
  "wrapGeneratedPapiObject",
]) {
  assert.ok(generated.includes(token), `Missing generated token: ${token}`);
}

assert.match(generatorSource, /commercial-api\.exposure\.json|exposure/);
assert.match(generatorSource, /includeInherits/);
assert.match(generatorSource, /excludeClasses/);
assert.match(generatorSource, /includeSingletons/);
assert.match(generatorSource, /GeneratedGodotInheritanceRegistry/);
assert.match(generated, /GeneratedGodotClassRegistry/);
assert.match(generated, /GeneratedGodotInheritanceRegistry/);
assert.match(generated, /Node/);
assert.match(generated, /Button/);
assert.match(generated, /pressed/);
assert.doesNotMatch(generated, /Basketball|JSGameManager|JSBallBehaviour/);

assert.equal(GODOT_GENERATED_CLASS_REGISTRY.Label, LabelApi);
assert.equal(GODOT_GENERATED_CLASS_REGISTRY.Button, ButtonApi);
assert.equal(GeneratedGodotClassRegistry.Button.className, "Button");
assert.ok(GeneratedGodotClassRegistry.Button.properties.includes("text"));
assert.ok(GeneratedGodotClassRegistry.Button.signals.includes("pressed"));
assert.equal(GODOT_GENERATED_CLASS_REGISTRY.CharacterBody3D, CharacterBody3DApi);
assert.equal(GODOT_GENERATED_SINGLETONS.Engine, "Engine");
assert.equal(GODOT_GENERATED_SINGLETONS.ProjectSettings, "ProjectSettings");
assert.equal(GODOT_GENERATED_SINGLETONS.Input, "Input");
assert.equal(GODOT_GENERATED_SINGLETONS.Time, "Time");
assert.equal(GeneratedGodotClassRegistry.Node3D.kind, "node");
assert.equal(GeneratedGodotClassRegistry.RigidBody3D.inherits, "PhysicsBody3D");
assert.equal(GeneratedGodotClassRegistry.CharacterBody3D.inherits, "PhysicsBody3D");
assert.ok(GeneratedGodotClassRegistry.CharacterBody3D.properties.includes("velocity"));
assert.ok(GeneratedGodotClassRegistry.RayCast3D.properties.includes("target_position"));
assert.ok(GeneratedGodotClassRegistry.AnimationPlayer.methods.includes("play"));
assert.ok(GeneratedGodotClassRegistry.AudioStreamPlayer.properties.includes("stream"));
assert.ok(GeneratedGodotClassRegistry.Timer.signals.includes("timeout"));
assert.equal(GeneratedGodotClassRegistry.CompressedTexture2D.kind, "resource");
assert.ok(GeneratedGodotClassRegistry.Button.signals.includes("pressed"));
assert.ok(GeneratedGodotInheritanceRegistry.RigidBody3D.includes("Node"));
assert.ok(GeneratedGodotInheritanceRegistry.CharacterBody3D.includes("Node"));
assert.ok(GODOT_GENERATED_PAPI_CLASS_DEFINITIONS.some(definition => definition.className === "Button"));
assert.equal(typeof GeneratedGodotApi, "function");
assert.equal(typeof registerGeneratedGodotClasses, "function");
assert.equal(typeof wrapGeneratedPapiObject, "function");
assert.equal(coverage.generatedBy, "generate-godot-api");
assert.equal(typeof coverage.exposedClassCount, "number");
assert.equal(typeof coverage.sourceClassCount, "number");
assert.equal(typeof coverage.nodeClassCount, "number");
assert.equal(typeof coverage.resourceClassCount, "number");
assert.equal(typeof coverage.signalCount, "number");
assert.equal(typeof coverage.methodCount, "number");
assert.equal(typeof coverage.propertyCount, "number");
assert.ok(coverage.exposedClassCount > 0);
assert.ok(coverage.sourceClassCount >= coverage.exposedClassCount);
assert.ok(coverage.methodCount > 0);

const transport = {
  calls: [],
  send(command) {
    assert.equal(command.type, "api_call");
    const { op, params } = command.payload;
    this.calls.push({ op, params });
    if (op === "papi.class.create") {
      return {
        ok: true,
        commandId: command.id,
        value: { __godotType: "ObjectRef", handle: params.handle, className: params.className },
      };
    }
    if (op === "papi.object.set" || op === "papi.signal.connect") {
      return { ok: true, commandId: command.id, value: null };
    }
    return { ok: true, commandId: command.id, value: null };
  },
};

const papi = createGodotPapiRuntime(createGodotApiClient(new GodotBridgeHost(transport)));
const api = new GeneratedGodotApi(papi);
const button = await api.createButton();
assert.equal(button instanceof ButtonApi, true);
await button.setSize(Vector2(48, 32));
const connection = await button.onPressed(() => {});
assert.ok(connection.callbackId.startsWith("callback_"));

assert.deepEqual(
  transport.calls.map(call => call.op),
  ["papi.class.create", "papi.object.set", "papi.signal.connect"],
);
assert.equal(transport.calls[1].params.property, "size");
assert.deepEqual(transport.calls[1].params.value, Vector2(48, 32));
assert.equal(transport.calls[2].params.signalName, "pressed");

console.log("Godot API generator regression passed.");
