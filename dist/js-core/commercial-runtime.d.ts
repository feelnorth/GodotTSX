import { GodotBridgeHost } from "./bridge-host.js";
export interface CommercialRuntimeState {
    readonly commandLog: readonly string[];
}
export declare class CommercialRuntime {
    private readonly host;
    private commandLog;
    constructor(host: GodotBridgeHost);
    snapshot(): CommercialRuntimeState;
    callRootMethod(method: string, args?: readonly unknown[]): void;
}
export declare function createCommercialRuntime(host: GodotBridgeHost): CommercialRuntime;
