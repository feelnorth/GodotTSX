import sharedTypedAbi from "../mini-game-host/shared-sdk/godot-typed-abi.js";

const { createTypedAbiBridge } = sharedTypedAbi;

export function createWechatTypedAbiBridge(options = {}) {
  const wx = options.wx || globalThis.wx || null;
  return createTypedAbiBridge({
    capacity: options.capacity,
    dispatcher: options.dispatcher || options.bridge || (wx && wx.__jsbradgeGodotTypedDispatcher),
    module: options.module || globalThis.__jsbradgeGodotWasmModule,
    pool: options.pool,
    platform: "wechat",
  });
}

export default {
  createWechatTypedAbiBridge,
};
