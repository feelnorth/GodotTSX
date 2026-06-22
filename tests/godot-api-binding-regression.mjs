import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  Basis,
  CallableVariant,
  Color,
  GodotApiClient,
  GodotApiError,
  Plane,
  Projection,
  Quaternion,
  RID,
  Rect2i,
  SignalVariant,
  Transform2D,
  Transform3D,
  Vector2,
  Vector2i,
  Vector3,
  Vector3i,
  Vector4,
  Vector4i,
  createGodotApiClient,
  toGodotVariant,
} from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import { createGodotPapiRuntime } from "../dist/js-core/godot-papi-runtime.js";
import {
  CompressedTexture2DApi,
  Node3DApi,
  RigidBody3DApi,
} from "../dist/js-core/generated/godot.generated.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function createMockGodotPapiTransport() {
  const objects = new Map();
  const signals = new Map();
  const calls = [];

  function ensureObject(handle, className = "Object") {
    if (!objects.has(handle)) {
      objects.set(handle, { handle, className, properties: {}, children: [] });
    }
    return objects.get(handle);
  }

  function ref(handle, className) {
    ensureObject(handle, className).className = className;
    return { __godotType: "ObjectRef", handle, className };
  }

  return {
    calls,
    signals,
    objects,
    send(command) {
      assert.equal(command.type, "api_call");
      const request = command.payload;
      calls.push(request);
      const { op, params } = request;

      switch (op) {
        case "papi.node.get":
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint ?? "Node") };
        case "papi.class.create":
          return { ok: true, commandId: command.id, value: ref(params.handle, params.className) };
        case "papi.object.set":
          ensureObject(params.target).properties[params.property] = params.value;
          return { ok: true, commandId: command.id };
        case "papi.object.get":
          return {
            ok: true,
            commandId: command.id,
            value: ensureObject(params.target).properties[params.property] ?? null,
          };
        case "papi.object.call": {
          const object = ensureObject(params.target);
          object.lastCall = { method: params.method, args: params.args };
          if (params.method === "missing_commercial_method") {
            return {
              ok: false,
              commandId: command.id,
              error: "method_not_found",
              errorCode: "method_not_found",
              details: {
                op,
                target: params.target,
                method: params.method,
                className: object.className,
                stack: [{ function: "_api_object_call" }],
              },
            };
          }
          if (params.method === "add_child") {
            object.children.push(params.args[0].handle);
            return { ok: true, commandId: command.id, value: null };
          }
          if (params.method === "instantiate") {
            return { ok: true, commandId: command.id, value: ref(`inst_${params.target}`, "Node") };
          }
          return { ok: true, commandId: command.id, value: "called" };
        }
        case "papi.object.is_valid":
          return { ok: true, commandId: command.id, value: objects.has(params.target) };
        case "papi.object.release":
          objects.delete(params.target);
          return { ok: true, commandId: command.id };
        case "papi.resource.load":
          ensureObject(params.handle, params.typeHint).properties.resource_path = params.path;
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint) };
        case "papi.scene.instantiate":
          return { ok: true, commandId: command.id, value: ref(params.handle, "Node") };
        case "papi.singleton.get":
          ensureObject(params.handle, params.typeHint).properties.name = params.name;
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint) };
        case "papi.signal.connect":
          signals.set(params.callbackId, { target: params.target, signalName: params.signalName });
          return {
            ok: true,
            commandId: command.id,
            value: { callbackId: params.callbackId, signalName: params.signalName },
          };
        case "papi.signal.disconnect":
          signals.delete(params.callbackId);
          return { ok: true, commandId: command.id };
        default:
          return { ok: false, commandId: command.id, error: `Unsupported op: ${op}` };
      }
    },
  };
}

const transport = createMockGodotPapiTransport();
const host = new GodotBridgeHost(transport);
const client = new GodotApiClient(host);
const runtime = createGodotPapiRuntime(client);

runtime.defineClass({
  className: "Object",
  methods: [{ name: "instantiate", godotName: "instantiate" }],
});
runtime.defineClass({
  className: "Node",
  superClassName: "Object",
  kind: "node",
  properties: [{ name: "name", type: "String" }],
  methods: [{ name: "addChild", godotName: "add_child" }],
  signals: [{ name: "treeExited", godotName: "tree_exited" }],
});
runtime.defineClass({
  className: "ColorRect",
  superClassName: "Node",
  kind: "node",
  properties: [
    { name: "position", type: "Vector2" },
    { name: "color", type: "Color" },
    { name: "variantPayload", godotName: "variant_payload", type: "Dictionary" },
  ],
  signals: [{ name: "guiInput", godotName: "gui_input" }],
});
runtime.defineClass({ className: "Texture2D", superClassName: "Object", kind: "resource" });
runtime.defineClass({ className: "PackedScene", superClassName: "Object", kind: "resource" });
runtime.defineClass({ className: "Input", superClassName: "Object" });

const rootNode = await runtime.getNode("/root/Main");
const player = await runtime.createObject("ColorRect");
await rootNode.callMethod("addChild", [player.toVariant()]);
await player.setProperty("position", Vector2(64, 96));
await player.setProperty("velocity", Vector3(1, 2, 3));
await player.setProperty("color", Color(0.4, 0.8, 0.6, 1));
await player.setProperty("variantPayload", {
  grid: [Vector2i(4, 8), Vector3i(1, 2, 3), Vector4(1, 2, 3, 4), Vector4i(5, 6, 7, 8)],
  bounds: Rect2i(0, 0, 16, 32),
  rotation: Quaternion(0, 0, 0, 1),
  plane: Plane(Vector3(0, 1, 0), 2),
  basis: Basis(Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1)),
  transform2D: Transform2D(Vector2(1, 0), Vector2(0, 1), Vector2(8, 16)),
  transform3D: Transform3D(Basis(Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1)), Vector3(4, 5, 6)),
  projection: Projection(Vector4(1, 0, 0, 0), Vector4(0, 1, 0, 0), Vector4(0, 0, 1, 0), Vector4(0, 0, 0, 1)),
  rid: RID(),
  callable: CallableVariant(player.toVariant(), "get_class"),
  signal: SignalVariant(player.toVariant(), "tree_exited"),
});
assert.deepEqual(await player.getProperty("position"), Vector2(64, 96));
assert.deepEqual(transport.objects.get(player.handle).properties.variant_payload, {
  grid: [Vector2i(4, 8), Vector3i(1, 2, 3), Vector4(1, 2, 3, 4), Vector4i(5, 6, 7, 8)],
  bounds: Rect2i(0, 0, 16, 32),
  rotation: Quaternion(0, 0, 0, 1),
  plane: Plane(Vector3(0, 1, 0), 2),
  basis: Basis(Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1)),
  transform2D: Transform2D(Vector2(1, 0), Vector2(0, 1), Vector2(8, 16)),
  transform3D: Transform3D(Basis(Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1)), Vector3(4, 5, 6)),
  projection: Projection(Vector4(1, 0, 0, 0), Vector4(0, 1, 0, 0), Vector4(0, 0, 1, 0), Vector4(0, 0, 0, 1)),
  rid: RID(),
  callable: CallableVariant(player.toVariant(), "get_class"),
  signal: SignalVariant(player.toVariant(), "tree_exited"),
});
assert.deepEqual(toGodotVariant({ nested: [Vector2i(1, 2), { rect: Rect2i(3, 4, 5, 6) }] }), {
  nested: [Vector2i(1, 2), { rect: Rect2i(3, 4, 5, 6) }],
});
assert.deepEqual(toGodotVariant({ transform: Transform2D(Vector2(1, 0), Vector2(0, 1), Vector2(2, 3)) }), {
  transform: Transform2D(Vector2(1, 0), Vector2(0, 1), Vector2(2, 3)),
});
assert.equal(await player.isValid(), true);

await assert.rejects(
  () => player.callMethod("missing_commercial_method"),
  error => {
    assert.equal(error instanceof GodotApiError, true);
    assert.equal(error.errorCode, "method_not_found");
    assert.equal(error.details.method, "missing_commercial_method");
    assert.equal(error.details.className, "ColorRect");
    assert.equal(Array.isArray(error.details.stack), true);
    return true;
  },
);

const texture = await runtime.loadResource("res://icon.svg", "Texture2D");
assert.equal(texture.className, "Texture2D");
const scene = await runtime.loadResource("res://enemy.tscn", "PackedScene");
const instance = await scene.callMethod("instantiate");
assert.equal(instance.className, "Node");
const sceneInstance = await runtime.instantiateScene("res://enemy.tscn");
assert.equal(sceneInstance.className, "Node");
const input = await runtime.getSingleton("Input");
assert.equal(input.className, "Input");

const callResult = await player.callMethod("set_visible", [true]);
assert.equal(callResult, "called");

const generatedClient = createGodotApiClient(new GodotBridgeHost(transport));
const node3d = new Node3DApi(generatedClient, "node3d", "Node3D");
await node3d.setPosition(Vector3(1, 2, 3));
await node3d.callLookAt(Vector3(0, 1, 0));
assert.equal(transport.calls.at(-2).params.property, "position");
assert.equal(transport.calls.at(-1).params.method, "look_at");

const body = new RigidBody3DApi(generatedClient, "body", "RigidBody3D");
await body.callLookAt(Vector3(0, 0, 0));
assert.equal(body.className, "RigidBody3D");

const compressedTexture = new CompressedTexture2DApi(generatedClient, "texture", "CompressedTexture2D");
assert.equal(compressedTexture.className, "CompressedTexture2D");

let signalHandled = false;
const connection = await player.signal("guiInput").connect(event => {
  signalHandled = event.signalName === "gui_input";
});
assert.ok(connection.callbackId.startsWith("callback_"));
assert.equal(client.handleSignalEvent({ callbackId: connection.callbackId, signalName: "gui_input", args: [] }), true);
assert.equal(signalHandled, true);
await connection.disconnect();

await player.release();
const transportOps = transport.calls.map(call => call.op);
assert.ok(transportOps.includes("papi.node.get"));
assert.ok(transportOps.includes("papi.class.create"));
assert.ok(transportOps.includes("papi.object.set"));
assert.ok(transportOps.includes("papi.object.get"));
assert.ok(transportOps.includes("papi.object.call"));
assert.ok(transportOps.includes("papi.resource.load"));
assert.ok(transportOps.includes("papi.scene.instantiate"));
assert.ok(transportOps.includes("papi.singleton.get"));
assert.ok(transportOps.includes("papi.signal.connect"));
assert.ok(transportOps.includes("papi.signal.disconnect"));
assert.ok(transportOps.includes("papi.object.release"));
assert.equal(transportOps.every(op => op.startsWith("papi.")), true);

const apiSource = fs.readFileSync(path.join(root, "js-core/godot-papi-runtime.ts"), "utf8");
for (const token of ["GodotPapiRuntime", "GodotPapiObjectProxy", "GodotPapiClassRegistry", "papi.object.call"]) {
  assert.ok(apiSource.includes(token), `Missing PAPI runtime token: ${token}`);
}

console.log("Godot PAPI binding regression passed.");
