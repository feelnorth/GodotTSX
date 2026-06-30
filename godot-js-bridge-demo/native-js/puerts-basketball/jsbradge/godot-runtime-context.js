"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.setGodotRuntimeBridge = setGodotRuntimeBridge;
exports.getGodotRuntimeBridge = getGodotRuntimeBridge;
exports.clearGodotRuntimeBridge = clearGodotRuntimeBridge;
let activeBridge;
function setGodotRuntimeBridge(bridge) {
    activeBridge = bridge;
}
function getGodotRuntimeBridge() {
    if (!activeBridge) {
        throw new Error("jsbradge_runtime_bridge_not_initialized");
    }
    return activeBridge;
}
function clearGodotRuntimeBridge() {
    activeBridge = undefined;
}
