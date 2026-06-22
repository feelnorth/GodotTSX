import assert from "node:assert/strict";

import {
  GodotApiClient,
  Vector2,
} from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import {
  GodotPapiError,
  GodotPapiObjectProxy,
  GodotPapiRuntime,
  createGodotPapiRuntime,
  isGodotObjectHandle,
  toGodotPapiVariant,
} from "../dist/js-core/godot-papi-runtime.js";

function createTransport() {
  const calls = [];
  const objects = new Map();
  const signals = new Map();

  function ensure(handle, className = "Object") {
    if (!objects.has(handle)) {
      objects.set(handle, { handle, className, props: {}, children: [] });
    }
    return objects.get(handle);
  }

  function ref(handle, className) {
    ensure(handle, className).className = className;
    return { __godotType: "ObjectRef", handle, className };
  }

  return {
    calls,
    objects,
    signals,
    send(command) {
      assert.equal(command.type, "api_call");
      const { op, params } = command.payload;
      calls.push({ op, params });
      switch (op) {
        case "papi.class.create":
          return { ok: true, commandId: command.id, value: ref(params.handle, params.className) };
        case "papi.object.set":
          ensure(params.target).props[params.property] = params.value;
          return { ok: true, commandId: command.id };
        case "papi.object.get":
          return { ok: true, commandId: command.id, value: ensure(params.target).props[params.property] ?? null };
        case "papi.object.call": {
          const object = ensure(params.target);
          object.lastCall = { method: params.method, args: params.args };
          if (params.method === "get_class") {
            return { ok: true, commandId: command.id, value: object.className };
          }
          if (params.method === "duplicate_ref") {
            return { ok: true, commandId: command.id, value: ref(`${params.target}_copy`, object.className) };
          }
          return { ok: true, commandId: command.id, value: params.args?.[0] ?? null };
        }
        case "papi.object.is_valid":
          return { ok: true, commandId: command.id, value: objects.has(params.target) };
        case "papi.object.release":
          objects.delete(params.target);
          return { ok: true, commandId: command.id };
        case "papi.node.get":
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint ?? "Node") };
        case "papi.resource.load":
          ensure(params.handle, params.typeHint).props.resource_path = params.path;
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint) };
        case "papi.scene.instantiate":
          return { ok: true, commandId: command.id, value: ref(params.handle, "Node") };
        case "papi.scene.change_to_file":
        case "papi.scene.reload_current":
          return { ok: true, commandId: command.id };
        case "papi.singleton.get":
          return { ok: true, commandId: command.id, value: ref(params.handle, params.typeHint) };
        case "papi.signal.connect":
          signals.set(params.callbackId, { target: params.target, signalName: params.signalName });
          return { ok: true, commandId: command.id, value: { callbackId: params.callbackId, signalName: params.signalName } };
        case "papi.signal.disconnect":
          signals.delete(params.callbackId);
          return { ok: true, commandId: command.id };
        default:
          return { ok: false, commandId: command.id, error: `Unsupported op: ${op}`, errorCode: "unsupported_op" };
      }
    },
  };
}

const transport = createTransport();
const host = new GodotBridgeHost(transport);
const client = new GodotApiClient(host);
const runtime = createGodotPapiRuntime(client);

assert.equal(runtime instanceof GodotPapiRuntime, true);

const scope = runtime.openScope();
const valueIndex = scope.add({ ok: true });
assert.deepEqual(scope.get(valueIndex), { ok: true });
runtime.closeScope(scope);
assert.throws(() => scope.get(valueIndex), GodotPapiError);

const valueRef = runtime.createValueRef({ answer: 42 });
assert.equal(runtime.getValueRef(valueRef.id).answer, 42);
runtime.releaseValueRef(valueRef.id);
assert.throws(() => runtime.getValueRef(valueRef.id), /ValueRef does not exist/);

runtime.defineClass({
  className: "Object",
  methods: [{ name: "getClass", godotName: "get_class", returnType: "String" }],
});
runtime.defineClass({
  className: "Node",
  superClassName: "Object",
  kind: "node",
  properties: [{ name: "name", type: "String" }],
  methods: [{ name: "duplicateRef", godotName: "duplicate_ref", returnType: "Object" }],
  signals: [{ name: "treeExited", godotName: "tree_exited" }],
});
const labelClass = runtime.defineClass({
  className: "Label",
  superClassName: "Node",
  kind: "node",
  properties: [{ name: "text", type: "String" }],
  methods: [{ name: "echo", godotName: "echo", returnType: "Variant", argumentTypes: ["Variant"] }],
  signals: [{ name: "pressed", godotName: "pressed" }],
});

const label = await labelClass.newInstance();
assert.equal(label instanceof GodotPapiObjectProxy, true);
await label.setProperty("text", "hello");
assert.equal(await label.getProperty("text"), "hello");
assert.equal(await label.callMethod("getClass"), "Label");
assert.deepEqual(await label.callMethod("echo", [Vector2(1, 2)]), Vector2(1, 2));

const copied = await label.callMethod("duplicateRef");
assert.equal(copied instanceof GodotPapiObjectProxy, true);
assert.equal(copied.className, "Label");
assert.equal(runtime.wrapObject(copied.toVariant()), copied);

let signalSeen = false;
const connection = await label.signal("pressed").connect(event => {
  signalSeen = event.signalName === "pressed";
});
assert.equal(transport.signals.get(connection.callbackId).signalName, "pressed");
assert.equal(client.handleSignalEvent({ callbackId: connection.callbackId, signalName: "pressed", args: [] }), true);
assert.equal(signalSeen, true);
await connection.disconnect();
assert.equal(transport.signals.has(connection.callbackId), false);

assert.equal(await label.isValid(), true);
await label.release();
assert.equal(await label.isValid(), false);

await assert.rejects(
  () => runtime.capture(() => labelClass.newInstance("unexpected")),
  /Constructor arguments are not supported/,
);
assert.match(runtime.snapshot().lastException, /Constructor arguments/);

assert.equal(isGodotObjectHandle({ __godotType: "ObjectRef", handle: "h", className: "Node" }), true);
assert.deepEqual(toGodotPapiVariant(label.toVariant()), label.toVariant());
assert.deepEqual(runtime.snapshot().registeredClasses, ["Label", "Node", "Object"]);
assert.ok(transport.calls.some(call => call.op === "papi.class.create"));
assert.ok(transport.calls.some(call => call.op === "papi.object.set"));
assert.ok(transport.calls.some(call => call.op === "papi.object.call"));

console.log("Godot PAPI runtime regression passed.");
