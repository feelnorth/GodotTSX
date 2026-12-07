"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.activeGodotRuntimeBridge = void 0;
exports.registerGodotRuntimeBridgeSync = registerGodotRuntimeBridgeSync;
exports.setGodotRuntimeBridge = setGodotRuntimeBridge;
exports.getGodotRuntimeBridge = getGodotRuntimeBridge;
exports.clearGodotRuntimeBridge = clearGodotRuntimeBridge;
let bridgeSyncListener;
function registerGodotRuntimeBridgeSync(listener) {
    bridgeSyncListener = listener;
    listener(exports.activeGodotRuntimeBridge);
}
function setGodotRuntimeBridge(bridge) {
    exports.activeGodotRuntimeBridge = bridge;
    if (bridgeSyncListener !== undefined) {
        bridgeSyncListener(bridge);
    }
}
function getGodotRuntimeBridge() {
    if (!exports.activeGodotRuntimeBridge) {
        throw new Error("godottsx_runtime_bridge_not_initialized");
    }
    return exports.activeGodotRuntimeBridge;
}
function clearGodotRuntimeBridge() {
    exports.activeGodotRuntimeBridge = undefined;
    if (bridgeSyncListener !== undefined) {
        bridgeSyncListener(undefined);
    }
}
