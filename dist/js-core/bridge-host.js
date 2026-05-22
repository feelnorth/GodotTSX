import { createBridgeBatch, validateBridgeCommand } from "./bridge-protocol.js";
export class GodotBridgeHost {
    constructor(transport, options = {}) {
        this.queue = [];
        this.events = [];
        this.transport = transport;
        this.timeoutMs = options.timeoutMs ?? 0;
        this.onEvent = options.onEvent;
    }
    enqueue(command) {
        const errors = validateBridgeCommand(command);
        if (errors.length > 0) {
            throw new Error(errors.join("; "));
        }
        this.queue.push(command);
    }
    pendingCount() {
        return this.queue.length;
    }
    async send(command) {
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
    async sendBatch(commands) {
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
        return Array.isArray(result.value) ? result.value : [];
    }
    takePending() {
        return this.queue.slice();
    }
    async flush() {
        const commands = this.queue.splice(0, this.queue.length);
        const results = [];
        for (const command of commands) {
            results.push(await this.send(command));
        }
        return results;
    }
    receiveEvent(event) {
        this.events.push(event);
        this.onEvent?.(event);
    }
    takeEvents() {
        return this.events.splice(0, this.events.length);
    }
    withTimeout(command, result) {
        const timers = globalThis;
        if (typeof timers.setTimeout !== "function") {
            return result;
        }
        let timeoutHandle;
        const timeout = new Promise(resolve => {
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
