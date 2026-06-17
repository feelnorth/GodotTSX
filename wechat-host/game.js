import {
  createBridgeEvent,
  createJsBradgeRuntime,
  createMiniGamePlatform,
} from "../dist/js-core/index.js";
import { WeChatGodotWasmBridgeTransport } from "./godot-wasm-transport.js";

export function createCommercialMiniGameRuntime(options = {}) {
  const wx = options.wx ?? null;
  const transport = options.transport ?? new WeChatGodotWasmBridgeTransport({
    wx,
    module: options.module,
    dispatcher: options.bridge,
  });
  const platform = options.platform ?? createMiniGamePlatform(wx);
  const runtime = createJsBradgeRuntime({
    transport,
    platform,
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
