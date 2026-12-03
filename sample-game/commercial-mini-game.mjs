import {
  GODOT_TYPED_METHOD_IDS,
  GODOT_TYPED_PROPERTY_IDS,
  GODOT_TYPED_SIGNAL_IDS,
  GodotTypedApi,
  Node,
  Node3D,
  RigidBody3D,
  Vector3,
  createMemoryTypedBindingBridge,
} from "../dist/js-core/index.js";

export function runCommercialMiniGameSample(options = {}) {
  const bridge = options.bridge || createMemoryTypedBindingBridge();
  const api = new GodotTypedApi(bridge);
  const root = api.wrapObject(Node, options.rootHandle || 100);
  const player = new RigidBody3D();
  const marker = new Node3D();
  const spawnPosition = new Vector3(0, 1.2, 3);
  const shootImpulse = new Vector3(0, 7.5, -12);

  root.addChild(player);
  root.addChild(marker);
  player.position = spawnPosition;
  player.applyCentralImpulse(shootImpulse);
  player.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Node.ready"], "commercial_sample_ready");

  return {
    api,
    bridge,
    root,
    player,
    marker,
    vectors: {
      spawnPosition,
      shootImpulse,
    },
    ids: {
      addChild: GODOT_TYPED_METHOD_IDS["Node.add_child"],
      applyCentralImpulse: GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"],
      position: GODOT_TYPED_PROPERTY_IDS["Node3D.position"],
      ready: GODOT_TYPED_SIGNAL_IDS["Node.ready"],
    },
    typeChecks: {
      root: root instanceof Node,
      player: player instanceof RigidBody3D,
      marker: marker instanceof Node3D,
    },
  };
}
