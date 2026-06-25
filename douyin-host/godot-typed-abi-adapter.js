import sharedTypedAbi from "../mini-game-host/shared-sdk/godot-typed-abi.js";

const { createTypedAbiBridge } = sharedTypedAbi;

export function createDouyinTypedAbiBridge(options = {}) {
  const tt = options.tt || globalThis.tt || null;
  return createTypedAbiBridge({
    capacity: options.capacity,
    dispatcher: options.dispatcher || options.bridge || (tt && tt.__jsbradgeGodotTypedDispatcher),
    module: options.module || globalThis.__jsbradgeGodotWasmModule,
    pool: options.pool,
    wasmMemory: options.wasmMemory || options.module?.wasmMemory || options.module?.HEAPU8?.buffer || null,
    typedAbiOffset: options.typedAbiOffset || 0,
    platform: "douyin",
  });
}

export default {
  createDouyinTypedAbiBridge,
};
