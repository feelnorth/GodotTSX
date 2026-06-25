import sharedTypedAbi from "../mini-game-host/shared-sdk/godot-typed-abi.js";

const { createTypedAbiBridge } = sharedTypedAbi;

export function createDouyinTypedAbiBridge(options = {}) {
  const tt = options.tt || globalThis.tt || null;
  const bridge = createTypedAbiBridge({
    capacity: options.capacity,
    dispatcher: options.dispatcher || options.bridge || (tt && tt.__jsbradgeGodotTypedDispatcher),
    module: options.module || globalThis.__jsbradgeGodotWasmModule,
    pool: options.pool,
    registry: options.registry,
    wasmMemory: options.wasmMemory || options.module?.wasmMemory || options.module?.HEAPU8?.buffer || null,
    typedAbiOffset: options.typedAbiOffset || 0,
    platform: "douyin",
  });
  registerDouyinCommercialSceneObjects(bridge.registry);
  return bridge;
}

export function registerDouyinCommercialSceneObjects(registry) {
  return sharedTypedAbi.registerCommercialSceneObject(registry, "basketball_manager", {
    className: "JsBradgeBasketballRuntimeService",
    nodePath: "/root/BasketballDemo/BasketballRuntimeService",
    methods: {
      spawn_ball: 5001,
      get_shot_velocity: 5002,
      record_prescore: 5003,
      record_score: 5004,
    },
  });
}

export default {
  createDouyinTypedAbiBridge,
  registerDouyinCommercialSceneObjects,
};
