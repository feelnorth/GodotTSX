import {
  GodotBridgeHost,
  createBridgeEvent,
  createDemoRuntime,
  createJsBradgeRuntime,
  createMiniGamePlatform,
} from "../dist/js-core/index.js";
import { WeChatGodotWasmBridgeTransport } from "./godot-wasm-transport.js";

export function createMiniGameDemo(options = {}) {
  const wx = options.wx;
  const bridge = options.bridge;
  const sentJson = [];

  const host = new GodotBridgeHost({
    send(command) {
      const json = JSON.stringify(command);
      sentJson.push(json);
      if (bridge && typeof bridge.dispatchJson === "function") {
        return bridge.dispatchJson(json);
      }
      if (wx && typeof wx.setStorageSync === "function") {
        wx.setStorageSync("lastBridgeCommand", json);
      }
      return { ok: true, commandId: command.id };
    },
  });

  const runtime = createDemoRuntime(host);

  if (wx && typeof wx.onShow === "function") {
    wx.onShow(() => {
      host.enqueue({
        id: "lifecycle_show",
        type: "api_call",
        payload: { op: "papi.object.call", params: { target: "root", method: "wechat_show", args: [] } },
      });
    });
  }

  if (wx && typeof wx.onHide === "function") {
    wx.onHide(() => {
      host.enqueue({
        id: "lifecycle_hide",
        type: "api_call",
        payload: { op: "papi.object.call", params: { target: "root", method: "wechat_hide", args: [] } },
      });
    });
  }

  async function runDemo() {
    runtime.boot();
    runtime.enterMap();
    runtime.movePlayer(16, -8);
    return host.flush();
  }

  return {
    host,
    runtime,
    runDemo,
    sentJson,
  };
}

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
    platform.onTouchStart(touches => runtime.host.receiveEvent(createBridgeEvent("wechat.touch_start", { touches }))),
    platform.onTouchMove(touches => runtime.host.receiveEvent(createBridgeEvent("wechat.touch_move", { touches }))),
    platform.onTouchEnd(touches => runtime.host.receiveEvent(createBridgeEvent("wechat.touch_end", { touches }))),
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
