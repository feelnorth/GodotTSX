import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ButtonApi,
  ColorRectApi,
  GodotBridgeHost,
  GODOT_GENERATED_CLASS_REGISTRY,
  GODOT_GENERATED_PAPI_CLASS_DEFINITIONS,
  GODOT_GENERATED_SINGLETONS,
  GeneratedGodotApi,
  LabelApi,
  Vector2,
  createGodotApiClient,
  createGodotPapiRuntime,
  registerGeneratedGodotClasses,
  wrapGeneratedPapiObject,
} from "../dist/js-core/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const generatedPath = path.join(root, "js-core/generated/godot.generated.ts");
const generated = fs.readFileSync(generatedPath, "utf8");

for (const token of [
  "export class NodeApi",
  "export class ControlApi",
  "export class LabelApi",
  "export class ButtonApi",
  "export class Sprite2DApi",
  "export class Texture2DApi",
  "export class ResourceLoaderApi",
  "getResourceLoader()",
  "callLoad(path: string, type_hint?: string)",
  "setSize(value: GodotVector2)",
  "callGrabFocus()",
  "onGuiInput(callback: GodotSignalCallback)",
  "GODOT_GENERATED_CLASS_REGISTRY",
  "GODOT_GENERATED_PAPI_CLASS_DEFINITIONS",
  "registerGeneratedGodotClasses",
  "GeneratedGodotApi",
  "wrapGeneratedPapiObject",
]) {
  assert.ok(generated.includes(token), `Missing generated token: ${token}`);
}

assert.equal(GODOT_GENERATED_CLASS_REGISTRY.Label, LabelApi);
assert.equal(GODOT_GENERATED_CLASS_REGISTRY.Button, ButtonApi);
assert.equal(GODOT_GENERATED_CLASS_REGISTRY.ColorRect, ColorRectApi);
assert.equal(GODOT_GENERATED_SINGLETONS.ResourceLoader, "ResourceLoader");
assert.equal(GODOT_GENERATED_SINGLETONS.Input, "Input");
assert.equal(GODOT_GENERATED_SINGLETONS.Time, "Time");
assert.ok(GODOT_GENERATED_PAPI_CLASS_DEFINITIONS.some(definition => definition.className === "ColorRect"));
assert.equal(typeof GeneratedGodotApi, "function");
assert.equal(typeof registerGeneratedGodotClasses, "function");
assert.equal(typeof wrapGeneratedPapiObject, "function");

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
const colorRect = await api.createColorRect();
assert.equal(colorRect instanceof ColorRectApi, true);
await colorRect.setSize(Vector2(48, 32));
const connection = await colorRect.onGuiInput(() => {});
assert.ok(connection.callbackId.startsWith("callback_"));

assert.deepEqual(
  transport.calls.map(call => call.op),
  ["papi.class.create", "papi.object.set", "papi.signal.connect"],
);
assert.equal(transport.calls[1].params.property, "size");
assert.deepEqual(transport.calls[1].params.value, Vector2(48, 32));
assert.equal(transport.calls[2].params.signalName, "gui_input");

console.log("Godot API generator regression passed.");
