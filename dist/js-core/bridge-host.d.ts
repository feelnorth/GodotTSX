import type { BridgeCommand, BridgeEvent, BridgeResult } from "./bridge-protocol.js";
export interface BridgeTransport {
    send(command: BridgeCommand): BridgeResult | Promise<BridgeResult>;
}
export interface GodotBridgeHostOptions {
    readonly timeoutMs?: number;
    readonly onEvent?: (event: BridgeEvent) => void;
}
export declare class GodotBridgeHost {
    private readonly queue;
    private readonly events;
    private readonly transport;
    private readonly timeoutMs;
    private readonly onEvent?;
    constructor(transport: BridgeTransport, options?: GodotBridgeHostOptions);
    enqueue(command: BridgeCommand): void;
    pendingCount(): number;
    send(command: BridgeCommand): Promise<BridgeResult>;
    sendBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]>;
    takePending(): readonly BridgeCommand[];
    flush(): Promise<readonly BridgeResult[]>;
    receiveEvent(event: BridgeEvent): void;
    takeEvents(): readonly BridgeEvent[];
    private withTimeout;
}
