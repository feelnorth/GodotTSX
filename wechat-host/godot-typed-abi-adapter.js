import sharedTypedAbi from "../mini-game-host/shared-sdk/godot-typed-abi.js";

const { createTypedAbiBridge } = sharedTypedAbi;

export function createWechatTypedAbiBridge(options = {}) {
  const wx = options.wx || globalThis.wx || null;
  const bridge = createTypedAbiBridge({
    capacity: options.capacity,
    dispatcher: options.dispatcher || options.bridge || (wx && wx.__jsbradgeGodotTypedDispatcher),
    module: options.module || globalThis.__jsbradgeGodotWasmModule,
    pool: options.pool,
    registry: options.registry,
    wasmMemory: options.wasmMemory || options.module?.wasmMemory || options.module?.HEAPU8?.buffer || null,
    typedAbiOffset: options.typedAbiOffset || 0,
    platform: "wechat",
  });
  registerWechatCommercialSceneObjects(bridge.registry);
  return bridge;
}

export function registerWechatCommercialSceneObjects(registry) {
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
  createWechatTypedAbiBridge,
  registerWechatCommercialSceneObjects,
};
