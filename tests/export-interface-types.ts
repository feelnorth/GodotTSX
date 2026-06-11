import {
  createGodotApiClient,
  createGodotBehaviourContext,
  createCommercialDiagnostics,
  createGodotCommercialApi,
  createMiniGamePlatform,
  GeneratedGodotInheritanceRegistry,
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotBridgeHost,
  GodotObjectRef,
  MemoryMiniGamePlatform,
  Node3DApi,
  Vector3,
  wrapGeneratedObjectRef,
  type BridgeBatchPayload,
  type BridgeCommand,
  type BridgeCommandPayload,
  type BridgeCommandType,
  type BridgeEvent,
  type BridgeResult,
  type BridgeTransport,
  type AnimationPlayerApi,
  type AudioStreamPlayerApi,
  type ButtonApi,
  type Camera3DApi,
  type CharacterBody3DApi,
  type CompressedTexture2DApi,
  type GodotApiOperation,
  type GodotApiClientOptions,
  type GodotApiRequest,
  type GodotBasis,
  type GodotCallable,
  type GodotColor,
  type GodotObjectHandle,
  type GodotPlane,
  type GodotProjection,
  type GodotQuaternion,
  type GodotRID,
  type GodotRect2,
  type GodotRect2i,
  type GodotSignal,
  type GodotSignalCallback,
  type GodotSignalEvent,
  type GodotTransform2D,
  type GodotTransform3D,
  type GodotVariant,
  type GodotVariantInput,
  type GodotVector2,
  type GodotVector2i,
  type GodotVector3,
  type GodotVector3i,
  type GodotVector4,
  type GodotVector4i,
  type GodotBridgeHostOptions,
  type GodotBehaviourContext,
  type GodotBehaviourContextOptions,
  type GodotBridge,
  type JsBradgeRuntimeOptions,
  type CommercialDiagnosticsReport,
  type DiagnosticLevel,
  type RuntimeLogEntry,
  type PapiTraceEntry,
  type DiagnosticErrorEntry,
  type MiniGameAudio,
  type MiniGamePlatform,
  type MiniGameSystemInfo,
  type MiniGameTouchPoint,
  type NodeRef,
  type PackedSceneRef,
  type RayCast3DApi,
  type RigidBody3DApi,
  type SingletonRef,
  type TimerApi,
} from "../dist/js-core/index.js";
import {
  createNodeDevBackend,
  type NodeDevBackendOptions,
} from "../dist/js-core/editor-dev.js";

function expectType<TValue>(_value: TValue): void {}

const commandType: BridgeCommandType = "api_call";
const payload: BridgeCommandPayload = { op: "papi.object.call", params: {} };
const command: BridgeCommand = { id: "cmd", type: commandType, payload: {} };
const batch: BridgeBatchPayload = { commands: [command] };
const result: BridgeResult = { ok: true, commandId: "cmd" };
const event: BridgeEvent = { type: "event", payload: {}, timestamp: 1 };
const transport: BridgeTransport = { send: () => result };
const hostOptions: GodotBridgeHostOptions = { timeoutMs: 100, onEvent: item => expectType<BridgeEvent>(item) };
const nodeDevBackendOptions = null as unknown as NodeDevBackendOptions;
const nodeDevBackend = createNodeDevBackend(nodeDevBackendOptions);

expectType<BridgeCommandPayload>(payload);
expectType<BridgeBatchPayload>(batch);
expectType<BridgeEvent>(event);
expectType<BridgeTransport>(transport);
expectType<GodotBridgeHostOptions>(hostOptions);
expectType<"node-dev">(nodeDevBackend.descriptor.kind);

const vector2: GodotVector2 = { __godotType: "Vector2", x: 1, y: 2 };
const vector2i: GodotVector2i = { __godotType: "Vector2i", x: 1, y: 2 };
const vector3: GodotVector3 = { __godotType: "Vector3", x: 1, y: 2, z: 3 };
const vector3i: GodotVector3i = { __godotType: "Vector3i", x: 1, y: 2, z: 3 };
const vector4: GodotVector4 = { __godotType: "Vector4", x: 1, y: 2, z: 3, w: 4 };
const vector4i: GodotVector4i = { __godotType: "Vector4i", x: 1, y: 2, z: 3, w: 4 };
const rect2: GodotRect2 = { __godotType: "Rect2", position: vector2, size: vector2 };
const rect2i: GodotRect2i = { __godotType: "Rect2i", position: vector2i, size: vector2i };
const color: GodotColor = { __godotType: "Color", r: 1, g: 1, b: 1, a: 1 };
const quaternion: GodotQuaternion = { __godotType: "Quaternion", x: 0, y: 0, z: 0, w: 1 };
const plane: GodotPlane = { __godotType: "Plane", normal: vector3, d: 1 };
const basis: GodotBasis = { __godotType: "Basis", x: vector3, y: vector3, z: vector3 };
const transform2D: GodotTransform2D = { __godotType: "Transform2D", x: vector2, y: vector2, origin: vector2 };
const transform3D: GodotTransform3D = { __godotType: "Transform3D", basis, origin: vector3 };
const projection: GodotProjection = { __godotType: "Projection", x: vector4, y: vector4, z: vector4, w: vector4 };
const rid: GodotRID = { __godotType: "RID", id: 0, valid: false };
const objectHandle: GodotObjectHandle = { __godotType: "ObjectRef", handle: "h", className: "Node" };
const callable: GodotCallable = { __godotType: "Callable", target: objectHandle, method: "get_class" };
const signal: GodotSignal = { __godotType: "Signal", target: objectHandle, signalName: "tree_exited" };
const variant: GodotVariant = {
  nested: [
    vector2,
    vector2i,
    vector3,
    vector3i,
    vector4,
    vector4i,
    rect2,
    rect2i,
    color,
    quaternion,
    plane,
    basis,
    transform2D,
    transform3D,
    projection,
    rid,
    callable,
    signal,
    objectHandle,
  ],
};
const variantInput: GodotVariantInput = { ref: objectHandle, optional: undefined };
const operation: GodotApiOperation = "papi.object.call";
const request: GodotApiRequest = { requestId: "api", op: operation, params: { value: variant } };
const signalEvent: GodotSignalEvent = { callbackId: "callback", signalName: "ready", args: [variant] };
const signalCallback: GodotSignalCallback = item => expectType<GodotSignalEvent>(item);

expectType<GodotVariant>(variant);
expectType<GodotVariantInput>(variantInput);
expectType<GodotApiRequest>(request);
expectType<GodotSignalCallback>(signalCallback);
expectType<GodotSignalEvent>(signalEvent);

const behaviourBridge: GodotBridge = { call: <TValue>() => null as unknown as TValue };
const behaviourContextOptions: GodotBehaviourContextOptions = {
  recordEvent: (type, detail) => {
    expectType<string>(type);
    expectType<unknown>(detail);
  },
};
const behaviourContext = createGodotBehaviourContext(behaviourBridge, behaviourContextOptions);
class TypedPanelBehaviour extends GodotBehaviour<GodotObjectRef> {
  override Start(): void {
    expectType<GodotObjectRef>(this.node);
    expectType<GodotBehaviourContext>(this.context);
  }
}
const behaviourRegistry = new GodotBehaviourRegistry().register("TypedPanelBehaviour", TypedPanelBehaviour);
expectType<GodotBehaviourContext>(behaviourContext);
expectType<GodotBehaviourRegistry>(behaviourRegistry);

const systemInfo: MiniGameSystemInfo = { platform: "wechat", screenWidth: 1 };
const touch: MiniGameTouchPoint = { identifier: 1, x: 10, y: 20 };
const audio: MiniGameAudio = {
  src: "res://audio.mp3",
  play() {},
  pause() {},
  stop() {},
  destroy() {},
};
const platform: MiniGamePlatform = new MemoryMiniGamePlatform();
createMiniGamePlatform({ __jsbradgeGodotSDK: {} } as never);
expectType<MiniGameSystemInfo>(systemInfo);
expectType<MiniGameTouchPoint>(touch);
expectType<MiniGameAudio>(audio);
expectType<MiniGamePlatform>(platform);

const runtimeOptions: JsBradgeRuntimeOptions = {
  transport,
  hostOptions,
  platform,
};
expectType<JsBradgeRuntimeOptions>(runtimeOptions);

const host = new GodotBridgeHost(transport);
const diagnostics = createCommercialDiagnostics({ sessionId: "types_session" });
const apiClientOptions: GodotApiClientOptions = { diagnostics };
const apiClient = createGodotApiClient(host, apiClientOptions);
const commercialApi = createGodotCommercialApi(apiClient);
const diagnosticLevel: DiagnosticLevel = "info";
const runtimeLogEntry: RuntimeLogEntry = {
  level: diagnosticLevel,
  source: "types",
  event: "runtime-started",
  timestamp: 1,
  sessionId: "types_session",
};
const papiTraceEntry: PapiTraceEntry = {
  op: "papi.node.get",
  durationMs: 1,
  ok: true,
  timestamp: 1,
};
const diagnosticErrorEntry: DiagnosticErrorEntry = {
  name: "GodotApiError",
  message: "bad",
  timestamp: 1,
  sessionId: "types_session",
};
const diagnosticsReport: CommercialDiagnosticsReport = diagnostics.createReport("types");
const buttonApiPromise: Promise<ButtonApi> = Promise.resolve(null as unknown as ButtonApi);
const node3dApiPromise: Promise<Node3DApi> = Promise.resolve(null as unknown as Node3DApi);
const camera3dApiPromise: Promise<Camera3DApi> = Promise.resolve(null as unknown as Camera3DApi);
const rigidBody3dApiPromise: Promise<RigidBody3DApi> = Promise.resolve(null as unknown as RigidBody3DApi);
const characterBody3dApiPromise: Promise<CharacterBody3DApi> = Promise.resolve(null as unknown as CharacterBody3DApi);
const rayCast3dApiPromise: Promise<RayCast3DApi> = Promise.resolve(null as unknown as RayCast3DApi);
const animationPlayerApiPromise: Promise<AnimationPlayerApi> = Promise.resolve(null as unknown as AnimationPlayerApi);
const audioStreamPlayerApiPromise: Promise<AudioStreamPlayerApi> = Promise.resolve(null as unknown as AudioStreamPlayerApi);
const timerApiPromise: Promise<TimerApi> = Promise.resolve(null as unknown as TimerApi);
const compressedTexture2dApiPromise: Promise<CompressedTexture2DApi> = Promise.resolve(null as unknown as CompressedTexture2DApi);
const node3dApi = new Node3DApi(apiClient, "node3d", "Node3D");
expectType<GodotBridgeHost>(host);
expectType<CommercialDiagnosticsReport>(diagnosticsReport);
expectType<RuntimeLogEntry>(runtimeLogEntry);
expectType<PapiTraceEntry>(papiTraceEntry);
expectType<DiagnosticErrorEntry>(diagnosticErrorEntry);
expectType<Promise<ButtonApi>>(buttonApiPromise);
expectType<Promise<Node3DApi>>(node3dApiPromise);
expectType<Promise<Camera3DApi>>(camera3dApiPromise);
expectType<Promise<RigidBody3DApi>>(rigidBody3dApiPromise);
expectType<Promise<CharacterBody3DApi>>(characterBody3dApiPromise);
expectType<Promise<RayCast3DApi>>(rayCast3dApiPromise);
expectType<Promise<AnimationPlayerApi>>(animationPlayerApiPromise);
expectType<Promise<AudioStreamPlayerApi>>(audioStreamPlayerApiPromise);
expectType<Promise<TimerApi>>(timerApiPromise);
expectType<Promise<CompressedTexture2DApi>>(compressedTexture2dApiPromise);
expectType<Promise<GodotVector3>>(node3dApi.getPosition());
expectType<Promise<void>>(node3dApi.setPosition(Vector3(1, 2, 3)));
expectType<Promise<void>>(node3dApi.callLookAt(Vector3(0, 0, 0)));
expectType<Node3DApi>(wrapGeneratedObjectRef(apiClient, { __godotType: "ObjectRef", handle: "node3d", className: "Node3D" }));
const characterBody3dApi = null as unknown as CharacterBody3DApi;
const rayCast3dApi = null as unknown as RayCast3DApi;
const animationPlayerApi = null as unknown as AnimationPlayerApi;
const audioStreamPlayerApi = null as unknown as AudioStreamPlayerApi;
const timerApi = null as unknown as TimerApi;
expectType<Promise<GodotVector3>>(characterBody3dApi.getVelocity());
expectType<Promise<void>>(characterBody3dApi.setVelocity(Vector3(1, 2, 3)));
expectType<Promise<boolean>>(characterBody3dApi.callMoveAndSlide());
expectType<Promise<void>>(rayCast3dApi.setTargetPosition(Vector3(0, 0, -10)));
expectType<Promise<boolean>>(rayCast3dApi.callIsColliding());
expectType<Promise<Node3DApi>>(rayCast3dApi.callGetCollider());
expectType<Promise<void>>(animationPlayerApi.callPlay("Run"));
expectType<Promise<void>>(animationPlayerApi.callStop());
expectType<Promise<boolean>>(animationPlayerApi.callIsPlaying());
expectType<Promise<void>>(audioStreamPlayerApi.callPlay());
expectType<Promise<void>>(audioStreamPlayerApi.callStop());
expectType<Promise<void>>(timerApi.callStart());
expectType<Promise<void>>(timerApi.callStop());
expectType<readonly string[]>(GeneratedGodotInheritanceRegistry.RigidBody3D);
expectType<readonly string[]>(GeneratedGodotInheritanceRegistry.CharacterBody3D);
expectType<Promise<NodeRef>>(commercialApi.node.get("/root/Main"));
expectType<Promise<PackedSceneRef>>(commercialApi.resource.loadPackedScene("res://scene.tscn"));
expectType<Promise<SingletonRef>>(commercialApi.singleton.get("Engine"));
expectType<Promise<SingletonRef>>(commercialApi.singleton.engine());
