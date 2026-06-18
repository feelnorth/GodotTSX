import {
  createBridgeEvent,
  createJsBradgeRuntime,
  createMiniGamePlatform,
} from "../dist/js-core/index.js";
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
  const typedBridge = options.typedBridge ?? createWechatTypedAbiBridge({
    wx,
    module: options.module,
    dispatcher: options.typedDispatcher ?? options.bridge,
  });
  const runtime = createJsBradgeRuntime({
    transport,
    platform,
    typedBridge,
    wx,
    hostOptions: options.hostOptions,
  });

  const disposers = [
    typeof transport.installGlobalEventReceiver === "function"
      ? transport.installGlobalEventReceiver(globalThis)
      : () => {},
    typeof transport.addEventListener === "function"
      ? transport.addEventListener(event => runtime.host.receiveEvent(event))
      : () => {},
    platform.onShow(payload => runtime.host.receiveEvent(createBridgeEvent("wechat.show", payload))),
    platform.onHide(payload => runtime.host.receiveEvent(createBridgeEvent("wechat.hide", payload))),
  ];

  return {
    runtime,
    transport,
    platform,
    dispose() {
      for (const dispose of disposers) {
        dispose();
      }
    },
  };
}
