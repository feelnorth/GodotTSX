import { GodotBridgeHost } from "./bridge-host.js";
export interface DemoRuntimeState {
    readonly commandLog: readonly string[];
}
export declare class DemoRuntime {
    private readonly host;
    private commandLog;
    constructor(host: GodotBridgeHost);
    snapshot(): DemoRuntimeState;
    boot(): void;
    enterMap(): void;
    movePlayer(dx: number, dy: number): void;
    private enqueuePapiCall;
}
export declare function createDemoRuntime(host: GodotBridgeHost): DemoRuntime;
