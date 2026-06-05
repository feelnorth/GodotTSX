import { createBridgeCommand } from "./bridge-protocol.js";
export class CommercialRuntime {
    constructor(host) {
        this.host = host;
        this.commandLog = [];
    }
    snapshot() {
        return {
            commandLog: this.commandLog.slice(),
        };
    }
    callRootMethod(method, args = []) {
        if (!method) {
            throw new Error("method is required");
        }
        this.commandLog.push(method);
        this.host.enqueue(createBridgeCommand("api_call", {
            op: "papi.object.call",
            params: {
                target: "root",
                method,
                args,
            },
        }));
    }
}
export function createCommercialRuntime(host) {
    return new CommercialRuntime(host);
}
