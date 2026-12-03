import type { NativeTypedBindingBridge } from "./godot-typed-api.js";

export let activeGodotRuntimeBridge: NativeTypedBindingBridge | undefined;
let bridgeSyncListener: ((bridge: NativeTypedBindingBridge | undefined) => void) | undefined;

export function registerGodotRuntimeBridgeSync(
  listener: (bridge: NativeTypedBindingBridge | undefined) => void,
): void {
  bridgeSyncListener = listener;
  listener(activeGodotRuntimeBridge);
}

export function setGodotRuntimeBridge(bridge: NativeTypedBindingBridge): void {
  activeGodotRuntimeBridge = bridge;
  if (bridgeSyncListener !== undefined) {
    bridgeSyncListener(bridge);
  }
}

export function getGodotRuntimeBridge(): NativeTypedBindingBridge {
  if (!activeGodotRuntimeBridge) {
    throw new Error("jsbradge_runtime_bridge_not_initialized");
  }
  return activeGodotRuntimeBridge;
}

export function clearGodotRuntimeBridge(): void {
  activeGodotRuntimeBridge = undefined;
  if (bridgeSyncListener !== undefined) {
    bridgeSyncListener(undefined);
  }
}
