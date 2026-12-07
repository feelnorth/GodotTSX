import sharedTypedAbi from "../mini-game-host/shared-sdk/godot-typed-abi.js";

const { createTypedAbiBridge } = sharedTypedAbi;
const fullApiAbiManifestId = "godot-full-api-abi";

export function createWechatTypedAbiBridge(options = {}) {
  const wx = options.wx || globalThis.wx || null;
  const typedObjectModel = options.typedObjectModel || sharedTypedAbi.typedObjectModel;
  const bridge = createTypedAbiBridge({
    capacity: options.capacity,
    dispatcher: options.dispatcher || options.bridge || (wx && wx.__godottsxGodotTypedDispatcher),
    module: options.module || globalThis.__godottsxGodotWasmModule,
    pool: options.pool,
    registry: options.registry,
    fullApiAbiManifest: options.fullApiAbiManifest || sharedTypedAbi.fullApiAbiManifest,
    typedObjectModel,
    wasmMemory: options.wasmMemory || options.module?.wasmMemory || options.module?.HEAPU8?.buffer || null,
    typedAbiOffset: options.typedAbiOffset || 0,
    platform: "wechat",
  });
  bridge.fullApiAbiManifestId = fullApiAbiManifestId;
  return bridge;
}

export function registerWechatCommercialSceneObjects(registry, descriptors = {}) {
  if (!registry || typeof registry !== "object") {
    throw new Error("JSB_TYPED_ABI_REGISTRY_REQUIRED");
  }
  for (const [handle, descriptor] of Object.entries(descriptors || {})) {
    sharedTypedAbi.registerCommercialSceneObject(registry, handle, descriptor);
  }
  return registry;
}

export default {
  createWechatTypedAbiBridge,
  registerWechatCommercialSceneObjects,
};
