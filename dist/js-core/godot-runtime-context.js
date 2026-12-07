export let activeGodotRuntimeBridge;
let bridgeSyncListener;
export function registerGodotRuntimeBridgeSync(listener) {
    bridgeSyncListener = listener;
    listener(activeGodotRuntimeBridge);
}
export function setGodotRuntimeBridge(bridge) {
    activeGodotRuntimeBridge = bridge;
    if (bridgeSyncListener !== undefined) {
        bridgeSyncListener(bridge);
    }
}
export function getGodotRuntimeBridge() {
    if (!activeGodotRuntimeBridge) {
        throw new Error("godottsx_runtime_bridge_not_initialized");
    }
    return activeGodotRuntimeBridge;
}
export function clearGodotRuntimeBridge() {
    activeGodotRuntimeBridge = undefined;
    if (bridgeSyncListener !== undefined) {
        bridgeSyncListener(undefined);
    }
}
