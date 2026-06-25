import { createBridgeEvent } from "../dist/js-core/bridge-protocol.js";
import { createMiniGamePlatform } from "../dist/js-core/platform.js";
import { createJsBradgeRuntime } from "../dist/js-core/runtime.js";
import { WeChatGodotWasmBridgeTransport } from "./godot-wasm-transport.js";
import typedAbiAdapter from "./godot-typed-abi-adapter.js";

const { createWechatTypedAbiBridge } = typedAbiAdapter;

export function createCommercialMiniGameRuntime(options = {}) {
  const wx = options.wx ?? null;
  const transport = options.transport ?? new WeChatGodotWasmBridgeTransport({
    wx,
    module: options.module,
    dispatcher: options.bridge,
  });
  const platform = options.platform ?? createMiniGamePlatform(wx);
  const runtimeRegistry = options.runtimeRegistry ?? {};
  const typedBridge = options.typedBridge ?? createWechatTypedAbiBridge({
    wx,
    module: options.module,
    dispatcher: options.typedDispatcher ?? options.bridge,
    registry: runtimeRegistry,
  });
  const runtime = createJsBradgeRuntime({
    platform,
    typedBridge,
    wx,
  });
  const eventHost = createMiniGameEventHost();
  const runtimeWithEvents = Object.assign(runtime, { host: eventHost, runtimeRegistry });

  const disposers = [
    typeof transport.installGlobalEventReceiver === "function"
      ? transport.installGlobalEventReceiver(globalThis)
      : () => {},
    typeof transport.addEventListener === "function"
      ? transport.addEventListener(event => eventHost.receiveEvent(event))
      : () => {},
    platform.onShow(payload => eventHost.receiveEvent(createBridgeEvent("wechat.show", payload))),
    platform.onHide(payload => eventHost.receiveEvent(createBridgeEvent("wechat.hide", payload))),
  ];

  return {
    runtime: runtimeWithEvents,
    transport,
    platform,
    runtimeRegistry,
    dispose() {
      for (const dispose of disposers) {
        dispose();
      }
    },
  };
}

function createMiniGameEventHost() {
  const events = [];
  return {
    receiveEvent(event) {
      events.push(event);
      return event;
    },
    takeEvents() {
      return events.splice(0, events.length);
    },
  };
}
