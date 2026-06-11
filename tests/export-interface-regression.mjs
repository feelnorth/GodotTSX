import assert from "node:assert/strict";

import * as sdk from "../dist/js-core/index.js";

const EXPECTED_RUNTIME_EXPORTS = [
  "Area3DApi",
  "AnimationPlayerApi",
  "AudioStreamPlayerApi",
  "Basis",
  "ButtonApi",
  "ButtonRef",
  "Camera3DApi",
  "CharacterBody3DApi",
  "CallableVariant",
  "Color",
  "ColorRectApi",
  "ColorRectRef",
  "CompressedTexture2DApi",
  "CommercialDiagnostics",
  "ControlApi",
  "EngineApi",
  "GODOT_GENERATED_CLASS_REGISTRY",
  "GODOT_GENERATED_PAPI_CLASS_DEFINITIONS",
  "GODOT_GENERATED_SINGLETONS",
  "GeneratedGodotApi",
  "GeneratedGodotClassRegistry",
  "GeneratedGodotInheritanceRegistry",
  "GodotApiClient",
  "GodotApiError",
  "GodotBehaviour",
  "GodotBehaviourRegistry",
  "GodotBridgeHost",
  "GodotCommercialApi",
  "GodotJsBehaviourHost",
  "GodotObjectRef",
  "GodotPapiClassRegistry",
  "GodotPapiError",
  "GodotPapiObjectMapper",
  "GodotPapiObjectProxy",
  "GodotPapiRuntime",
  "GodotPapiScope",
  "GodotPapiSignal",
  "GodotPapiSignalConnection",
  "GodotPapiValueRef",
  "InputApi",
  "JsBradgeRuntime",
  "LabelApi",
  "LabelRef",
  "MaterialApi",
  "MemoryMiniGamePlatform",
  "MeshInstance3DApi",
  "Node3DApi",
  "NodeApi",
  "NodeRef",
  "ObjectApi",
  "ObjectRef",
  "PackedSceneApi",
  "PackedSceneRef",
  "PhysicsBody3DApi",
  "Plane",
  "ProjectSettingsApi",
  "Projection",
  "RID",
  "Quaternion",
  "RayCast3DApi",
  "Rect2",
  "Rect2i",
  "ResourceApi",
  "ResourceLoaderApi",
  "ResourceRef",
  "RigidBody3DApi",
  "SceneTreeRef",
  "SignalRef",
  "SignalVariant",
  "SignalConnection",
  "SingletonRef",
  "StandardMaterial3DApi",
  "Texture2DApi",
  "TimeApi",
  "TimerApi",
  "Transform2D",
  "Transform3D",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "WeChatMiniGamePlatform",
  "assertNativeRuntimeEngineImplemented",
  "behaviourToGodotVariant",
  "bridgeFail",
  "bridgeOk",
  "createBridgeBatch",
  "createBridgeCommand",
  "createBridgeEvent",
  "createCommercialDiagnostics",
  "createDefaultGodotBehaviourContext",
  "createEditorTsHostMessage",
  "createGodotApiClient",
  "createGodotBehaviourContext",
  "createGodotCommercialApi",
  "createGodotPapiRuntime",
  "createJsBradgeRuntime",
  "createJsBundleManifest",
  "createMiniGamePlatform",
  "createRuntimeSnapshot",
  "color",
  "getNativeRuntimeBackendCapabilities",
  "isEditorTsHostMessage",
  "isGodotObjectHandle",
  "registerGeneratedGodotClasses",
  "toGodotPapiVariant",
  "toGodotVariant",
  "validateBridgeCommand",
  "validateEditorTsHostMessage",
  "validateJsBundleManifest",
  "validateRuntimeBackendDescriptor",
  "vector2",
  "vector3",
  "wrapGeneratedObjectRef",
  "wrapGeneratedPapiObject",
  "wrapGodotObject",
].sort();

assert.deepEqual(Object.keys(sdk).sort(), EXPECTED_RUNTIME_EXPORTS);
assert.equal("DemoRuntime" in sdk, false);
assert.equal("createDemoRuntime" in sdk, false);
assert.equal("NodeDevBackend" in sdk, false);
assert.equal("createNodeDevBackend" in sdk, false);

function createPapiTransport() {
  const calls = [];
  const objects = new Map();
  let generatedHandle = 1;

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
    send(command) {
      if (command.type === "api_batch") {
        return sdk.bridgeOk(command.id, command.payload.commands.map(item => this.send(item)));
      }
      assert.equal(command.type, "api_call");
      const { op, params } = command.payload;
      calls.push({ op, params });
      switch (op) {
        case "papi.node.get":
          return sdk.bridgeOk(command.id, ref(params.handle, params.typeHint ?? "Node"));
        case "papi.class.create":
          return sdk.bridgeOk(command.id, ref(params.handle, params.className));
        case "papi.object.set":
          ensure(params.target).props[params.property] = params.value;
          return sdk.bridgeOk(command.id);
        case "papi.object.get":
          return sdk.bridgeOk(command.id, ensure(params.target).props[params.property] ?? ref(`prop_${generatedHandle++}`, "Texture2D"));
        case "papi.object.call": {
          const object = ensure(params.target);
          object.lastCall = { method: params.method, args: params.args };
          if (params.method === "add_child") {
            object.children.push(params.args[0].handle);
            return sdk.bridgeOk(command.id);
          }
          if (params.method === "get_class") return sdk.bridgeOk(command.id, object.className);
          if (params.method === "to_string") return sdk.bridgeOk(command.id, `${object.className}:${object.handle}`);
          if (params.method === "get_node") return sdk.bridgeOk(command.id, ref(`node_${generatedHandle++}`, "Node"));
          if (params.method === "instantiate") return sdk.bridgeOk(command.id, ref(`instance_${generatedHandle++}`, "Node"));
          if (params.method === "get_width" || params.method === "get_height") return sdk.bridgeOk(command.id, 64);
          if (params.method === "get_frames_per_second") return sdk.bridgeOk(command.id, 60);
          if (params.method === "get_setting") return sdk.bridgeOk(command.id, "setting-value");
          if (params.method === "load") return sdk.bridgeOk(command.id, ref(`resource_${generatedHandle++}`, "Resource"));
          if (params.method === "exists") return sdk.bridgeOk(command.id, true);
          if (params.method === "is_action_pressed") return sdk.bridgeOk(command.id, false);
          if (params.method === "get_vector") return sdk.bridgeOk(command.id, sdk.Vector2(0, 0));
          if (params.method === "get_ticks_msec") return sdk.bridgeOk(command.id, 99);
          return sdk.bridgeOk(command.id, null);
        }
        case "papi.object.release":
          objects.delete(params.target);
          return sdk.bridgeOk(command.id);
        case "papi.object.is_valid":
          return sdk.bridgeOk(command.id, objects.has(params.target));
        case "papi.resource.load":
          ensure(params.handle, params.typeHint).props.resource_path = params.path;
          return sdk.bridgeOk(command.id, ref(params.handle, params.typeHint));
        case "papi.scene.instantiate":
          return sdk.bridgeOk(command.id, ref(params.handle, "Node"));
        case "papi.scene.change_to_file":
        case "papi.scene.reload_current":
          return sdk.bridgeOk(command.id);
        case "papi.singleton.get":
          return sdk.bridgeOk(command.id, ref(params.handle, params.typeHint));
        case "papi.signal.connect":
          return sdk.bridgeOk(command.id, { callbackId: params.callbackId, signalName: params.signalName });
        case "papi.signal.disconnect":
          return sdk.bridgeOk(command.id);
        default:
          return sdk.bridgeFail(command.id, `Unsupported op: ${op}`, "unsupported_op");
      }
    },
  };
}

const command = sdk.createBridgeCommand("api_call", { op: "papi.object.call", params: {} });
assert.equal(command.type, "api_call");
assert.deepEqual(sdk.validateBridgeCommand(command), []);
assert.equal(sdk.createBridgeEvent("sample", { ok: true }, 1).timestamp, 1);
assert.equal(sdk.bridgeOk("cmd").ok, true);
assert.equal(sdk.bridgeFail("cmd", "failed", "code").errorCode, "code");
assert.equal(sdk.createBridgeBatch([command]).type, "api_batch");

assert.deepEqual(sdk.Vector2(1, 2), { __godotType: "Vector2", x: 1, y: 2 });
assert.deepEqual(sdk.Vector2i(1, 2), { __godotType: "Vector2i", x: 1, y: 2 });
assert.deepEqual(sdk.Vector3(1, 2, 3), { __godotType: "Vector3", x: 1, y: 2, z: 3 });
assert.deepEqual(sdk.Vector3i(1, 2, 3), { __godotType: "Vector3i", x: 1, y: 2, z: 3 });
assert.deepEqual(sdk.Vector4(1, 2, 3, 4), { __godotType: "Vector4", x: 1, y: 2, z: 3, w: 4 });
assert.deepEqual(sdk.Vector4i(1, 2, 3, 4), { __godotType: "Vector4i", x: 1, y: 2, z: 3, w: 4 });
assert.deepEqual(sdk.Rect2(1, 2, 3, 4), { __godotType: "Rect2", position: sdk.Vector2(1, 2), size: sdk.Vector2(3, 4) });
assert.deepEqual(sdk.Rect2i(1, 2, 3, 4), { __godotType: "Rect2i", position: sdk.Vector2i(1, 2), size: sdk.Vector2i(3, 4) });
assert.deepEqual(sdk.Color(1, 0.5, 0.25), { __godotType: "Color", r: 1, g: 0.5, b: 0.25, a: 1 });
assert.deepEqual(sdk.Quaternion(0, 0, 0, 1), { __godotType: "Quaternion", x: 0, y: 0, z: 0, w: 1 });
assert.deepEqual(sdk.Plane(sdk.Vector3(0, 1, 0), 2), { __godotType: "Plane", normal: sdk.Vector3(0, 1, 0), d: 2 });
assert.deepEqual(sdk.Basis(sdk.Vector3(1, 0, 0), sdk.Vector3(0, 1, 0), sdk.Vector3(0, 0, 1)), {
  __godotType: "Basis",
  x: sdk.Vector3(1, 0, 0),
  y: sdk.Vector3(0, 1, 0),
  z: sdk.Vector3(0, 0, 1),
});
assert.deepEqual(sdk.Transform2D(sdk.Vector2(1, 0), sdk.Vector2(0, 1), sdk.Vector2(4, 8)), {
  __godotType: "Transform2D",
  x: sdk.Vector2(1, 0),
  y: sdk.Vector2(0, 1),
  origin: sdk.Vector2(4, 8),
});
assert.deepEqual(
  sdk.Transform3D(sdk.Basis(sdk.Vector3(1, 0, 0), sdk.Vector3(0, 1, 0), sdk.Vector3(0, 0, 1)), sdk.Vector3(1, 2, 3)),
  {
    __godotType: "Transform3D",
    basis: sdk.Basis(sdk.Vector3(1, 0, 0), sdk.Vector3(0, 1, 0), sdk.Vector3(0, 0, 1)),
    origin: sdk.Vector3(1, 2, 3),
  },
);
assert.deepEqual(sdk.Projection(sdk.Vector4(1, 0, 0, 0), sdk.Vector4(0, 1, 0, 0), sdk.Vector4(0, 0, 1, 0), sdk.Vector4(0, 0, 0, 1)), {
  __godotType: "Projection",
  x: sdk.Vector4(1, 0, 0, 0),
  y: sdk.Vector4(0, 1, 0, 0),
  z: sdk.Vector4(0, 0, 1, 0),
  w: sdk.Vector4(0, 0, 0, 1),
});
assert.deepEqual(sdk.RID(), { __godotType: "RID", id: 0, valid: false });
const sampleObjectRef = { __godotType: "ObjectRef", handle: "sample", className: "Node" };
assert.deepEqual(sdk.CallableVariant(sampleObjectRef, "get_class"), {
  __godotType: "Callable",
  target: sampleObjectRef,
  method: "get_class",
});
assert.deepEqual(sdk.SignalVariant(sampleObjectRef, "tree_exited"), {
  __godotType: "Signal",
  target: sampleObjectRef,
  signalName: "tree_exited",
});
assert.deepEqual(sdk.behaviourToGodotVariant({ velocity: sdk.vector3(1, 2, 3) }), {
  velocity: { __godotType: "Vector3", x: 1, y: 2, z: 3 },
});

const behaviourBridge = { call: () => null };
const behaviourContext = sdk.createGodotBehaviourContext(behaviourBridge, {
  recordEvent() {},
});
class ExportedPanelBehaviour extends sdk.GodotBehaviour {}
const behaviourRegistry = new sdk.GodotBehaviourRegistry().register("ExportedPanelBehaviour", ExportedPanelBehaviour);
assert.equal(behaviourRegistry.factories.ExportedPanelBehaviour instanceof Function, true);
assert.equal(new ExportedPanelBehaviour(new sdk.GodotObjectRef(behaviourBridge, "panel", "Control"), behaviourContext) instanceof sdk.GodotBehaviour, true);

const transport = createPapiTransport();
const host = new sdk.GodotBridgeHost(transport);
const client = sdk.createGodotApiClient(host);
const papi = sdk.createGodotPapiRuntime(client);
const generated = new sdk.GeneratedGodotApi(papi);

assert.equal(client instanceof sdk.GodotApiClient, true);
assert.equal(papi instanceof sdk.GodotPapiRuntime, true);
assert.equal(new sdk.GodotPapiScope() instanceof sdk.GodotPapiScope, true);
assert.equal(new sdk.GodotPapiValueRef(1, "value") instanceof sdk.GodotPapiValueRef, true);
assert.deepEqual(sdk.toGodotVariant(new sdk.ObjectRef(client, "raw_object", "Object")), {
  __godotType: "ObjectRef",
  handle: "raw_object",
  className: "Object",
});
assert.equal(new sdk.GodotPapiObjectMapper(papi) instanceof sdk.GodotPapiObjectMapper, true);
assert.equal(new sdk.GodotPapiClassRegistry(papi) instanceof sdk.GodotPapiClassRegistry, true);
assert.equal(new sdk.GodotPapiError("bad") instanceof sdk.GodotPapiError, true);
assert.ok(sdk.GODOT_GENERATED_PAPI_CLASS_DEFINITIONS.some(definition => definition.className === "Label"));

const root = await generated.getNode("/root/Main");
const label = await generated.createLabel();
const button = await generated.createButton();
await root.callAddChild(label);
await root.callAddChild(button);
await label.setText("hello");
assert.equal(await label.text, "hello");
await button.setText("go");
await button.setDisabled(false);
await button.setSize(sdk.Vector2(32, 32));
const connection = await button.onPressed(() => {});
assert.equal(connection instanceof sdk.SignalConnection, true);
await connection.disconnect();
assert.equal(await button.isValid(), true);

const resource = await generated.loadResource("res://icon.svg");
assert.equal(resource instanceof sdk.ResourceApi, true);
const packed = await generated.loadPackedScene("res://scene.tscn");
assert.equal((await packed.callInstantiate()) instanceof sdk.NodeApi, true);
assert.equal(await (await generated.getEngine()).callGetFramesPerSecond(), 60);
assert.equal(await (await generated.getProjectSettings()).callGetSetting("application/config/name"), "setting-value");
assert.equal(await (await generated.getInput()).callIsActionPressed("ui_accept"), false);
assert.equal(await (await generated.getTime()).callGetTicksMsec(), 99);
assert.equal(sdk.GeneratedGodotClassRegistry.Button.className, "Button");
assert.ok(sdk.GeneratedGodotClassRegistry.Button.signals.includes("pressed"));
assert.equal(sdk.GeneratedGodotClassRegistry.RigidBody3D.inherits, "PhysicsBody3D");
assert.equal(sdk.GeneratedGodotClassRegistry.CharacterBody3D.inherits, "PhysicsBody3D");
assert.ok(sdk.GeneratedGodotClassRegistry.CharacterBody3D.properties.includes("velocity"));
assert.ok(sdk.GeneratedGodotClassRegistry.RayCast3D.properties.includes("target_position"));
assert.ok(sdk.GeneratedGodotClassRegistry.AnimationPlayer.methods.includes("play"));
assert.ok(sdk.GeneratedGodotClassRegistry.AudioStreamPlayer.properties.includes("stream"));
assert.ok(sdk.GeneratedGodotClassRegistry.Timer.signals.includes("timeout"));
assert.ok(sdk.GeneratedGodotInheritanceRegistry.RigidBody3D.includes("Node"));
assert.ok(sdk.GeneratedGodotInheritanceRegistry.CharacterBody3D.includes("Node"));

assert.equal(sdk.wrapGeneratedPapiObject(papi, label.toVariant()) instanceof sdk.LabelApi, true);
assert.equal(sdk.wrapGeneratedObjectRef(client, label.toVariant()) instanceof sdk.LabelApi, true);
assert.equal(sdk.isGodotObjectHandle(label.toVariant()), true);
assert.deepEqual(sdk.toGodotPapiVariant(label.toVariant()), label.toVariant());
assert.deepEqual(sdk.toGodotVariant(label.toVariant()), label.toVariant());

const runtime = sdk.createJsBradgeRuntime({ transport, platform: new sdk.MemoryMiniGamePlatform() });
assert.equal(runtime instanceof sdk.JsBradgeRuntime, true);
assert.equal(runtime.papi instanceof sdk.GodotPapiRuntime, true);
assert.equal(runtime.apiClient instanceof sdk.GodotApiClient, true);
await runtime.preloadResource("res://icon.svg", "Texture2D");
await runtime.instantiateScene("res://scene.tscn");
await runtime.changeScene("res://main.tscn");
runtime.onShow(() => {});
runtime.onHide(() => {});

const memoryPlatform = new sdk.MemoryMiniGamePlatform();
let showSeen = false;
const disposeShow = memoryPlatform.onShow(() => {
  showSeen = true;
});
memoryPlatform.emit("show");
disposeShow();
assert.equal(showSeen, true);
memoryPlatform.setStorage("key", 1);
assert.equal(memoryPlatform.getStorage("key"), 1);
memoryPlatform.removeStorage("key");
memoryPlatform.createAudio("res://click.mp3").play();
assert.equal(sdk.createMiniGamePlatform() instanceof sdk.MemoryMiniGamePlatform, true);

const wxHandlers = {};
const wx = {
  env: { USER_DATA_PATH: "wxfile://data" },
  getSystemInfoSync: () => ({ platform: "wechat" }),
  setStorageSync: (key, value) => {
    wxHandlers[key] = value;
  },
  getStorageSync: key => wxHandlers[key],
  removeStorageSync: key => {
    delete wxHandlers[key];
  },
  onShow: handler => {
    wxHandlers.show = handler;
  },
  offShow: () => {
    delete wxHandlers.show;
  },
  onHide: handler => {
    wxHandlers.hide = handler;
  },
  offHide: () => {
    delete wxHandlers.hide;
  },
  onTouchStart: handler => {
    wxHandlers.touchStart = handler;
  },
  offTouchStart: () => {
    delete wxHandlers.touchStart;
  },
  createInnerAudioContext: () => ({ src: "", play() {}, pause() {}, stop() {}, destroy() {} }),
};
const wechatPlatform = new sdk.WeChatMiniGamePlatform(wx);
assert.equal(wechatPlatform.resolveAssetPath("user://a.bin"), "wxfile://data/a.bin");
assert.equal(wechatPlatform.capability("audio"), true);

const calls = [];
const platformWithSdk = sdk.createMiniGamePlatform({
  __jsbradgeGodotSDK: {
    storage: {
      setJson(key, value) {
        calls.push(["setJson", key, value]);
        return { ok: true, value: undefined };
      },
      getJson(key) {
        calls.push(["getJson", key]);
        return { ok: true, value: { fromSdk: true } };
      },
      remove(key) {
        calls.push(["remove", key]);
        return { ok: true, value: undefined };
      },
    },
    audio: {
      createAudio(src) {
        calls.push(["createAudio", src]);
        return { ok: true, value: { src, play() {}, pause() {}, stop() {}, destroy() {} } };
      },
    },
  },
  getSystemInfoSync: () => ({ platform: "wechat" }),
});
platformWithSdk.setStorage("profile", { level: 5 });
assert.deepEqual(platformWithSdk.getStorage("profile"), { fromSdk: true });
const sdkAudio = platformWithSdk.createAudio("user://sfx.mp3");
const expectedSdkAudioSrc = platformWithSdk.resolveAssetPath("user://sfx.mp3");
assert.equal(sdkAudio.src, expectedSdkAudioSrc);
assert.equal(typeof sdkAudio.play, "function");
assert.equal(typeof sdkAudio.pause, "function");
assert.equal(typeof sdkAudio.stop, "function");
assert.equal(typeof sdkAudio.destroy, "function");
assert.deepEqual(calls, [
  ["setJson", "profile", { level: 5 }],
  ["getJson", "profile"],
  ["createAudio", expectedSdkAudioSrc],
]);

const sdkAudioPathCalls = [];
const platformWithSdkAudioAndUserDataPath = sdk.createMiniGamePlatform({
  __jsbradgeGodotSDK: {
    audio: {
      createAudio(src) {
        sdkAudioPathCalls.push(["createAudio", src]);
        return { ok: true, value: { src, play() {}, pause() {}, stop() {}, destroy() {} } };
      },
    },
  },
  env: { USER_DATA_PATH: "wxfile://usr" },
  getSystemInfoSync: () => ({ platform: "wechat" }),
});
const sdkAudioWithResolvedUserPath = platformWithSdkAudioAndUserDataPath.createAudio("user://sfx.mp3");
assert.equal(sdkAudioWithResolvedUserPath.src, "wxfile://usr/sfx.mp3");
assert.deepEqual(sdkAudioPathCalls, [["createAudio", "wxfile://usr/sfx.mp3"]]);

const platformWithInvalidSdkAudio = sdk.createMiniGamePlatform({
  __jsbradgeGodotSDK: {
    audio: {
      createAudio(src) {
        return { ok: true, value: { src } };
      },
    },
  },
  getSystemInfoSync: () => ({ platform: "wechat" }),
});
const fallbackAudio = platformWithInvalidSdkAudio.createAudio("user://bad-sfx.mp3");
assert.equal(fallbackAudio.src, "user://bad-sfx.mp3");
assert.equal(typeof fallbackAudio.play, "function");
assert.equal(typeof fallbackAudio.pause, "function");
assert.equal(typeof fallbackAudio.stop, "function");
assert.equal(typeof fallbackAudio.destroy, "function");

const sdkOnlyPlatform = sdk.createMiniGamePlatform({
  __jsbradgeGodotSDK: {
    storage: {
      setJson() {
        return { ok: true, value: undefined };
      },
      getJson() {
        return { ok: true, value: undefined };
      },
    },
    audio: {
      createAudio(src) {
        return { ok: true, value: { src, play() {}, pause() {}, stop() {}, destroy() {} } };
      },
    },
  },
  getSystemInfoSync: () => ({ platform: "wechat" }),
});
assert.equal(sdkOnlyPlatform.capability("storage"), true);
assert.equal(sdkOnlyPlatform.capability("audio"), true);

assert.equal(new sdk.GodotApiError("bad", "papi.object.call", "api_1", "bad_call").errorCode, "bad_call");
assert.equal(new sdk.SignalConnection(client, root.ref, "ready", "callback_export") instanceof sdk.SignalConnection, true);
assert.equal(new sdk.ObjectRef(client, "object", "Object") instanceof sdk.ObjectRef, true);
assert.equal(new sdk.NodeRef(client, "node", "Node") instanceof sdk.NodeRef, true);
assert.equal(new sdk.LabelRef(client, "label", "Label") instanceof sdk.LabelRef, true);
assert.equal(new sdk.ButtonRef(client, "button", "Button") instanceof sdk.ButtonRef, true);
assert.equal(new sdk.ColorRectRef(client, "rect", "ColorRect") instanceof sdk.ColorRectRef, true);
assert.equal(new sdk.ResourceRef(client, "resource", "Resource") instanceof sdk.ResourceRef, true);
assert.equal(new sdk.PackedSceneRef(client, "packed", "PackedScene") instanceof sdk.PackedSceneRef, true);
assert.equal(new sdk.SingletonRef(client, "singleton", "Input") instanceof sdk.SingletonRef, true);
assert.equal(new sdk.SceneTreeRef(client, "tree", "SceneTree") instanceof sdk.SceneTreeRef, true);
assert.equal(new sdk.SignalRef(client, "button", "pressed") instanceof sdk.SignalRef, true);
assert.equal(typeof sdk.createGodotCommercialApi, "function");
assert.equal(sdk.createGodotCommercialApi(client).constructor.name, "GodotCommercialApi");
const diagnostics = sdk.createCommercialDiagnostics({ sessionId: "exports_session" });
assert.equal(diagnostics instanceof sdk.CommercialDiagnostics, true);
diagnostics.log("info", "exports", "diagnostics-created");
assert.equal(diagnostics.createReport("exports").sessionId, "exports_session");

const generatedConstructors = {
  ObjectApi: "Object",
  NodeApi: "Node",
  ControlApi: "Control",
  LabelApi: "Label",
  ButtonApi: "Button",
  ResourceApi: "Resource",
  PackedSceneApi: "PackedScene",
  Node3DApi: "Node3D",
  Camera3DApi: "Camera3D",
  MeshInstance3DApi: "MeshInstance3D",
  PhysicsBody3DApi: "PhysicsBody3D",
  RigidBody3DApi: "RigidBody3D",
  CharacterBody3DApi: "CharacterBody3D",
  RayCast3DApi: "RayCast3D",
  Area3DApi: "Area3D",
  AnimationPlayerApi: "AnimationPlayer",
  AudioStreamPlayerApi: "AudioStreamPlayer",
  TimerApi: "Timer",
  Texture2DApi: "Texture2D",
  CompressedTexture2DApi: "CompressedTexture2D",
  MaterialApi: "Material",
  StandardMaterial3DApi: "StandardMaterial3D",
  EngineApi: "Engine",
  ProjectSettingsApi: "ProjectSettings",
  InputApi: "Input",
  TimeApi: "Time",
};
for (const [exportName, className] of Object.entries(generatedConstructors)) {
  assert.equal(new sdk[exportName](client, `${className}_handle`, className) instanceof sdk[exportName], true);
}

assert.equal(transport.calls.every(call => call.op.startsWith("papi.")), true);
console.log("Export interface regression passed.");
