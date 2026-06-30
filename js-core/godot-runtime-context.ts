import type { NativeTypedBindingBridge } from "./godot-typed-api.js";

let activeBridge: NativeTypedBindingBridge | undefined;

export function setGodotRuntimeBridge(bridge: NativeTypedBindingBridge): void {
  activeBridge = bridge;
}

export function getGodotRuntimeBridge(): NativeTypedBindingBridge {
  if (!activeBridge) {
    throw new Error("jsbradge_runtime_bridge_not_initialized");
  }
  return activeBridge;
}

export function clearGodotRuntimeBridge(): void {
  activeBridge = undefined;
}
