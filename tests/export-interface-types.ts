import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_METHOD_IDS,
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  GodotObjectRef,
  GodotTypedApi,
  MemoryTypedBindingBridge,
  Node,
  Node3D,
  Object as GodotObject,
  PackedScene,
  Resource,
  ResourceLoader,
  RigidBody3D,
  TypedGodotObject,
  Vector3,
  behaviourToGodotVariant,
  clearGodotRuntimeBridge,
  createDefaultGodotBehaviourContext,
  createGodotBehaviourContext,
  createMemoryTypedBindingBridge,
  getGodotRuntimeBridge,
  setGodotRuntimeBridge,
  vector3,
  wrapGodotObject,
  type GlobalTypedGodotNamespace,
  type GodotBehaviourClass,
  type GodotBehaviourContext,
  type GodotBehaviourContextOptions,
  type GodotBehaviourEvent,
  type GodotJsBehaviourFactory,
  type GodotJsBehaviourFactoryMap,
  type GodotJsBehaviourInstance,
  type GodotTypedValue,
  type GodotVariant,
  type NativeTypedBindingBridge,
  type NativeTypedGodotObject,
  type TypedGodotObjectConstructor,
} from "../dist/js-core/index.js";

function expectType<TValue>(_value: TValue): void {}

const bridge: MemoryTypedBindingBridge = createMemoryTypedBindingBridge();
const nativeBridge: NativeTypedBindingBridge = bridge;
const api = new GodotTypedApi(nativeBridge);
const nativeObject: NativeTypedGodotObject = bridge.constructObject(GODOT_TYPED_CLASS_IDS.RigidBody3D, "RigidBody3D");
const ball = api.wrapObject(RigidBody3D, nativeObject);
const nativeBall = api.wrapObject(RigidBody3D, nativeObject);
const constructedNode = new Node3D();
const constructedBall = new RigidBody3D();
const vector = new Vector3(1, 2, 3);
const typedValue: GodotTypedValue = vector;
const typedResult: GodotVariant = ball.applyCentralImpulse(vector);
const ctor: TypedGodotObjectConstructor<RigidBody3D> = RigidBody3D;
const namespace: GlobalTypedGodotNamespace = {
  constructObject: (classId, className) => bridge.constructObject(classId, className),
};

expectType<NativeTypedBindingBridge>(nativeBridge);
expectType<NativeTypedGodotObject>(nativeObject);
expectType<GodotTypedValue>(typedValue);
expectType<GodotVariant>(typedResult);
expectType<TypedGodotObjectConstructor<RigidBody3D>>(ctor);
expectType<GlobalTypedGodotNamespace>(namespace);
expectType<TypedGodotObject>(ball);
expectType<RigidBody3D>(nativeBall);
expectType<Node3D>(constructedNode);
expectType<RigidBody3D>(constructedBall);
expectType<NativeTypedBindingBridge>(getGodotRuntimeBridge());
expectType<void>(setGodotRuntimeBridge(nativeBridge));
expectType<void>(clearGodotRuntimeBridge());
expectType<readonly number[]>(vector.toArray());
expectType<number>(GODOT_TYPED_CLASS_IDS.RigidBody3D);
expectType<number>(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"]);

const baseObject = api.wrapObject(GodotObject, bridge.constructObject(GODOT_TYPED_CLASS_IDS.Object, "Object"));
const node = api.wrapObject(Node, bridge.constructObject(GODOT_TYPED_CLASS_IDS.Node, "Node"));
const node3d = api.wrapObject(Node3D, bridge.constructObject(GODOT_TYPED_CLASS_IDS.Node3D, "Node3D"));
const resource = api.wrapObject(Resource, bridge.constructObject(GODOT_TYPED_CLASS_IDS.Resource, "Resource"));
const packedScene = api.wrapObject(PackedScene, bridge.constructObject(GODOT_TYPED_CLASS_IDS.PackedScene, "PackedScene"));

expectType<GodotObject>(baseObject);
expectType<Node>(node);
expectType<Node3D>(node3d);
expectType<Resource>(resource);
expectType<PackedScene>(packedScene);
expectType<number | bigint>(baseObject.getInstanceId());
expectType<Node>(node.getNode("Ball"));
expectType<Resource>(ResourceLoader.load("res://actor.tscn"));

const behaviourContextOptions: GodotBehaviourContextOptions = {
  typedBridge: bridge,
  now: () => 1000,
  setTimeout: callback => callback(),
  recordEvent: (type, detail) => {
    expectType<string>(type);
    expectType<unknown>(detail);
  },
};
const behaviourContext = createGodotBehaviourContext(behaviourContextOptions);
const defaultBehaviourContext = createDefaultGodotBehaviourContext();
class TypedPanelBehaviour extends GodotBehaviour<GodotObjectRef> {
  override _ready(): void {
    expectType<GodotObjectRef>(this.node);
    expectType<GodotBehaviourContext>(this.context);
  }
}
const behaviourClass: GodotBehaviourClass = TypedPanelBehaviour;
const behaviourFactory: GodotJsBehaviourFactory = (mb, context) => new TypedPanelBehaviour(mb, context);
const behaviourFactoryMap: GodotJsBehaviourFactoryMap = { TypedPanelBehaviour: behaviourFactory };
const behaviourRegistry = new GodotBehaviourRegistry().register("TypedPanelBehaviour", TypedPanelBehaviour);
const behaviourNativeObject: NativeTypedGodotObject = { call: () => undefined };
const objectRef = new GodotObjectRef(behaviourNativeObject);
const behaviourInstance: GodotJsBehaviourInstance = new TypedPanelBehaviour(objectRef, behaviourContext);
const behaviourEvent: GodotBehaviourEvent = {
  type: "godot.behaviour.start",
  payload: {
    className: "TypedPanelBehaviour",
    handle: "node",
    object: objectRef.toVariant(),
  },
};
const behaviourHost = new GodotJsBehaviourHost(behaviourFactoryMap, behaviourContext);

expectType<GodotBehaviourContext>(behaviourContext);
expectType<GodotBehaviourContext>(defaultBehaviourContext);
expectType<GodotBehaviourClass>(behaviourClass);
expectType<GodotJsBehaviourFactory>(behaviourFactory);
expectType<GodotJsBehaviourFactoryMap>(behaviourFactoryMap);
expectType<GodotBehaviourRegistry>(behaviourRegistry);
expectType<GodotJsBehaviourInstance>(behaviourInstance);
expectType<GodotBehaviourEvent>(behaviourEvent);
expectType<GodotJsBehaviourHost>(behaviourHost);
expectType<GodotObjectRef>(wrapGodotObject(behaviourNativeObject));
expectType<{ readonly __godotType: "Vector3"; readonly x: number; readonly y: number; readonly z: number }>(vector3(1, 2, 3));
expectType<unknown>(behaviourToGodotVariant({ velocity: vector3(1, 2, 3), node: objectRef }));
