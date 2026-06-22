import assert from "node:assert/strict";
import {
  GodotApiError,
  NodeRef,
  ResourceRef,
  Color as color,
  Vector2 as vector2,
  Vector3 as vector3,
  createGodotApiClient,
  createGodotCommercialApi,
} from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";

const calls = [];
const signalEvents = [];
const transport = {
  send(command) {
    calls.push(command);
    if (command.type === "api_batch") {
      return {
        ok: true,
        commandId: command.id,
        value: command.payload.commands.map(item => ({
          ok: true,
          commandId: item.id,
          value: null,
        })),
      };
    }

    const { op, params } = command.payload;
    if (op === "papi.node.get") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.path, className: "Node3D" } };
    }
    if (op === "papi.node.get_tree") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "scene_tree", className: "SceneTree" } };
    }
    if (op === "papi.node.get_child") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "child", className: "Node" } };
    }
    if (op === "papi.node.get_parent") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "parent", className: "Node" } };
    }
    if (op === "papi.resource.load") {
      const className = params.typeHint === "PackedScene" ? "PackedScene" : "CompressedTexture2D";
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.path, className } };
    }
    if (op === "papi.scene.instantiate") {
      const className = params.handle === "custom_game_instance" ? "MeshInstance3D" : "RigidBody3D";
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "instance", className } };
    }
    if (op === "papi.scene.change_to_file" || op === "papi.scene.reload_current") {
      return { ok: true, commandId: command.id, value: null };
    }
    if (op === "papi.singleton.get") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.name, className: params.name } };
    }
    if (op === "papi.signal.connect" || op === "papi.signal.disconnect") {
      return { ok: true, commandId: command.id, value: { callbackId: params.callbackId, signalName: params.signalName } };
    }
    if (op === "papi.object.is_valid") {
      return { ok: true, commandId: command.id, value: true };
    }
    if (op === "papi.object.get") {
      if (params.property === "current_scene") {
        return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: "current_scene", className: "Node" } };
      }
      return { ok: true, commandId: command.id, value: "value" };
    }
    if (op === "papi.object.set" || op === "papi.object.call" || op === "papi.object.release") {
      return { ok: true, commandId: command.id, value: null };
    }
    return { ok: false, commandId: command.id, errorCode: "unknown_api_operation", error: op, details: { op } };
  },
};

const host = new GodotBridgeHost(transport, {
  onEvent(event) {
    signalEvents.push(event);
  },
});
const godot = createGodotCommercialApi(createGodotApiClient(host));

const root = await godot.node.get("/root/Main");
assert.equal(root.handle, "/root/Main");
assert.ok(root instanceof NodeRef);
await root.set("position", vector2(1, 2));
await root.call("set_name", ["Main"]);
assert.equal(await root.get("name"), "value");
const child = await root.getChild(0, "child");
const parent = await child.getParent("parent");
assert.equal(parent.handle, "parent");
await root.addChild(child);
await root.removeChild(child);
const treeFromNode = await root.getTree("node_tree");
assert.equal(treeFromNode.handle, "node_tree");
await child.queueFree();
assert.equal(await child.isValid(), true);
await child.release();

const resource = await godot.resource.load("res://icon.svg", "icon_resource");
assert.equal(resource.handle, "icon_resource");
assert.ok(resource instanceof ResourceRef);
const packed = await godot.resource.loadPackedScene("res://scenes/game.tscn");
const instance = await packed.instantiate("game_instance");
assert.equal(instance.handle, "game_instance");
assert.ok(instance instanceof NodeRef);
await instance.queueFree();
await instance.getParent("game_instance_parent");
const packedWithCustomHandle = await godot.resource.loadPackedScene("res://scenes/game.tscn", "game_scene_handle");
const customInstance = await packedWithCustomHandle.instantiate("custom_game_instance");
assert.ok(customInstance instanceof NodeRef);
await customInstance.queueFree();
await customInstance.getParent("custom_game_instance_parent");
assert.equal(
  calls.find(call => call.payload?.op === "papi.scene.instantiate" && call.payload.params.handle === "custom_game_instance")
    ?.payload.params.path,
  "res://scenes/game.tscn",
);

const tree = await godot.sceneTree.get();
await tree.root();
await tree.currentScene();
await tree.changeToFile("res://scenes/game.tscn");
await tree.reloadCurrent();

await (await godot.singleton.get("AudioServer")).call("get_bus_count", []);
await (await godot.singleton.engine()).call("get_version_info", []);
await (await godot.singleton.projectSettings()).get("application/config/name");
await (await godot.singleton.input()).call("is_action_pressed", ["ui_accept"]);
await (await godot.singleton.time()).call("get_ticks_msec", []);

const pressed = root.signal("pressed");
await pressed.connect("callback_pressed");
await pressed.disconnect("callback_pressed");

await godot.batch([
  godot.command.objectSet(root.handle, "modulate", color(1, 0, 0, 1)),
  godot.command.objectCall(root.handle, "look_at", [vector3(0, 1, 0)]),
]);
await godot.callBatch([
  godot.command.objectCall(root.handle, "set_visible", [true]),
]);
const batchResults = await godot.callBatch([
  godot.command.objectCall(root.handle, "show", []),
  godot.command.objectCall(root.handle, "missing_method", []),
]);
assert.equal(batchResults.length, 2);
assert.equal(batchResults[0].ok, true);
assert.equal(batchResults[1].ok, true);

assert.ok(calls.some(call => call.payload?.op === "papi.node.get"));
assert.ok(calls.some(call => call.payload?.op === "papi.node.get_child"));
assert.ok(calls.some(call => call.payload?.op === "papi.resource.load"));
assert.ok(calls.some(call => call.payload?.op === "papi.scene.instantiate"));
assert.ok(calls.some(call => call.payload?.op === "papi.singleton.get" && call.payload.params.name === "ProjectSettings"));
assert.ok(calls.some(call => call.payload?.op === "papi.signal.connect"));
assert.ok(calls.some(call => call.type === "api_batch"));

const failingHost = new GodotBridgeHost({
  send(command) {
    return {
      ok: false,
      commandId: command.id,
      errorCode: "method_not_found",
      error: "missing",
      details: { op: command.payload.op, target: "node" },
    };
  },
});
const failingApi = createGodotCommercialApi(createGodotApiClient(failingHost));
await assert.rejects(
  () => failingApi.node.get("/root/Missing"),
  error =>
    error instanceof GodotApiError &&
    error.errorCode === "method_not_found" &&
    error.op === "papi.node.get" &&
    error.details.target === "node",
);

const batchCommand = godot.command.objectCall("node", "show", []);
const createBatchApi = response =>
  createGodotCommercialApi(
    createGodotApiClient(
      new GodotBridgeHost({
        send(command) {
          return typeof response === "function" ? response(command) : response;
        },
      }),
    ),
  );

await assert.rejects(
  () => createBatchApi({ ok: true, commandId: "batch", value: { ok: true } }).callBatch([batchCommand]),
  error => error instanceof GodotApiError && error.op === "api_batch" && error.errorCode === "malformed_batch_result",
);

await assert.rejects(
  () =>
    createBatchApi(command => ({
      ok: true,
      commandId: command.id,
      value: [{ ok: true, commandId: batchCommand.id, value: null }, { ok: true, commandId: "extra", value: null }],
    })).callBatch([batchCommand]),
  error => error instanceof GodotApiError && error.op === "api_batch" && error.errorCode === "batch_result_count_mismatch",
);

await assert.rejects(
  () => createBatchApi({ ok: false, commandId: "batch", errorCode: "batch_failed", error: "failed" }).callBatch([batchCommand]),
  error => error instanceof GodotApiError && error.op === "api_batch" && error.errorCode === "batch_failed",
);

console.log("Godot commercial API regression passed.");
