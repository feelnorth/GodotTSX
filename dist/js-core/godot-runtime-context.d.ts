import type { NativeTypedBindingBridge } from "./godot-typed-api.js";
export declare let activeGodotRuntimeBridge: NativeTypedBindingBridge | undefined;
export declare function registerGodotRuntimeBridgeSync(listener: (bridge: NativeTypedBindingBridge | undefined) => void): void;
export declare function setGodotRuntimeBridge(bridge: NativeTypedBindingBridge): void;
export declare function getGodotRuntimeBridge(): NativeTypedBindingBridge;
export declare function clearGodotRuntimeBridge(): void;
