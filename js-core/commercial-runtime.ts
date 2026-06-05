import { GodotBridgeHost } from "./bridge-host.js";
import { createBridgeCommand } from "./bridge-protocol.js";

export interface CommercialRuntimeState {
  readonly commandLog: readonly string[];
}

export class CommercialRuntime {
  private commandLog: string[] = [];

  constructor(private readonly host: GodotBridgeHost) {}

  snapshot(): CommercialRuntimeState {
    return {
      commandLog: this.commandLog.slice(),
    };
  }

  callRootMethod(method: string, args: readonly unknown[] = []): void {
    if (!method) {
      throw new Error("method is required");
    }
    this.commandLog.push(method);
    this.host.enqueue(
      createBridgeCommand("api_call", {
        op: "papi.object.call",
        params: {
          target: "root",
          method,
          args,
        },
      }),
    );
  }
}

export function createCommercialRuntime(host: GodotBridgeHost): CommercialRuntime {
  return new CommercialRuntime(host);
}
