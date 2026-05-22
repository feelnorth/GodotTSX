import type { BridgeCommand, BridgeEvent, BridgeResult } from "./bridge-protocol.js";
import { createBridgeBatch, validateBridgeCommand } from "./bridge-protocol.js";

export interface BridgeTransport {
  send(command: BridgeCommand): BridgeResult | Promise<BridgeResult>;
}

export interface GodotBridgeHostOptions {
  readonly timeoutMs?: number;
  readonly onEvent?: (event: BridgeEvent) => void;
}

export class GodotBridgeHost {
  private readonly queue: BridgeCommand[] = [];
  private readonly events: BridgeEvent[] = [];
  private readonly transport: BridgeTransport;
  private readonly timeoutMs: number;
  private readonly onEvent?: (event: BridgeEvent) => void;

  constructor(transport: BridgeTransport, options: GodotBridgeHostOptions = {}) {
    this.transport = transport;
    this.timeoutMs = options.timeoutMs ?? 0;
    this.onEvent = options.onEvent;
  }

  enqueue(command: BridgeCommand): void {
    const errors = validateBridgeCommand(command);
    if (errors.length > 0) {
      throw new Error(errors.join("; "));
    }
    this.queue.push(command);
  }

  pendingCount(): number {
    return this.queue.length;
  }

  async send(command: BridgeCommand): Promise<BridgeResult> {
    const errors = validateBridgeCommand(command);
    if (errors.length > 0) {
      throw new Error(errors.join("; "));
    }
    const result = Promise.resolve(this.transport.send(command));
    if (this.timeoutMs <= 0) {
      return result;
    }
    return this.withTimeout(command, result);
  }

  async sendBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]> {
    for (const command of commands) {
      const errors = validateBridgeCommand(command);
      if (errors.length > 0) {
        throw new Error(errors.join("; "));
      }
    }
    const batch = createBridgeBatch(commands);
    const result = await this.send(batch);
    if (!result.ok) {
      throw new Error(result.error ?? "Bridge batch failed");
    }
    return Array.isArray(result.value) ? (result.value as BridgeResult[]) : [];
  }

  takePending(): readonly BridgeCommand[] {
    return this.queue.slice();
  }

  async flush(): Promise<readonly BridgeResult[]> {
    const commands = this.queue.splice(0, this.queue.length);
    const results: BridgeResult[] = [];
    for (const command of commands) {
      results.push(await this.send(command));
    }
    return results;
  }

  receiveEvent(event: BridgeEvent): void {
    this.events.push(event);
    this.onEvent?.(event);
  }

  takeEvents(): readonly BridgeEvent[] {
    return this.events.splice(0, this.events.length);
  }

  private withTimeout(command: BridgeCommand, result: Promise<BridgeResult>): Promise<BridgeResult> {
    const timers = globalThis as typeof globalThis & {
      setTimeout?: (handler: () => void, timeout: number) => unknown;
      clearTimeout?: (handle: unknown) => void;
    };
    if (typeof timers.setTimeout !== "function") {
      return result;
    }

    let timeoutHandle: unknown;
    const timeout = new Promise<BridgeResult>(resolve => {
      timeoutHandle = timers.setTimeout?.(() => {
        resolve({
          ok: false,
          commandId: command.id,
          errorCode: "bridge_timeout",
          error: `Bridge command timed out: ${command.type}`,
        });
      }, this.timeoutMs);
    });

    return Promise.race([result, timeout]).finally(() => {
      if (timeoutHandle !== undefined && typeof timers.clearTimeout === "function") {
        timers.clearTimeout(timeoutHandle);
      }
    });
  }
}
