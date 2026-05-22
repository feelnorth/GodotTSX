import { createBridgeCommand } from "./bridge-protocol.js";
export class DemoRuntime {
    constructor(host) {
        this.host = host;
        this.commandLog = [];
    }
    snapshot() {
        return {
            commandLog: this.commandLog.slice(),
        };
    }
    boot() {
        this.enqueuePapiCall("boot");
    }
    enterMap() {
        this.enqueuePapiCall("enter_map");
    }
    movePlayer(dx, dy) {
        this.enqueuePapiCall("move_entity", [dx, dy]);
    }
    enqueuePapiCall(method, args = []) {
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
export function createDemoRuntime(host) {
    return new DemoRuntime(host);
}
