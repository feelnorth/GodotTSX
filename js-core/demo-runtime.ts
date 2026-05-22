import { GodotBridgeHost } from "./bridge-host.js";
import { createBridgeCommand } from "./bridge-protocol.js";

export interface DemoRuntimeState {
  readonly commandLog: readonly string[];
}

export class DemoRuntime {
  private commandLog: string[] = [];

  constructor(private readonly host: GodotBridgeHost) {}

  snapshot(): DemoRuntimeState {
    return {
      commandLog: this.commandLog.slice(),
    };
  }

  boot(): void {
    this.enqueuePapiCall("boot");
  }

  enterMap(): void {
    this.enqueuePapiCall("enter_map");
  }

  movePlayer(dx: number, dy: number): void {
    this.enqueuePapiCall("move_entity", [dx, dy]);
  }

  private enqueuePapiCall(method: string, args: readonly unknown[] = []): void {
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

export function createDemoRuntime(host: GodotBridgeHost): DemoRuntime {
  return new DemoRuntime(host);
}
