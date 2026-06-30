let activeBridge;
export function setGodotRuntimeBridge(bridge) {
    activeBridge = bridge;
}
export function getGodotRuntimeBridge() {
    if (!activeBridge) {
        throw new Error("jsbradge_runtime_bridge_not_initialized");
    }
    return activeBridge;
}
export function clearGodotRuntimeBridge() {
    activeBridge = undefined;
}
