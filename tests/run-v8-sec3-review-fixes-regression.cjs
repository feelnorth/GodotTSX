#!/usr/bin/env node
"use strict";

/**
 * Section 1.3 & 1.4 (2026-12-16) Review Fixes end-to-end regression test:
 *   - 1.3(1): CDP DevTools `Runtime.evaluate` (`dispatch_cdp_protocol_message`) marks V8Runtime
 *             as in-use: session mutations (`dispose_runtime`, `reload_bundle`, `load_bundle_manifest`)
 *             and Node `free()` during CDP evaluation reject with `runtime_session_busy` without crashing.
 *   - 1.3(2): Cross-runtime signal callable fallback (`V8JsFunctionCallable::call` `!used_current_context`,
 *             when runtime B's JS triggers a signal connected to persistent-entered runtime A) marks
 *             runtime A as in-use: session mutations and `free()` on A reject with `runtime_session_busy`.
 *   - 1.4(1): When runtime A is idle (`persistent_isolate_entered` below active runtime B on main thread),
 *             freeing runtime A from runtime B's JS (both via JS `rtA.free()` and via GDScript `rt_a.free()`)
 *             defers destruction instead of cancelling & leaking A, destroying A cleanly once B's turn exits.
 *   - 1.4(2): In non-shipping builds where `globalThis.__godottsxNativeBehaviourHost` remains configurable,
 *             redefining or deleting `__godottsxNativeBehaviourHost` invalidates the kernel fast-path guard
 *             so lifecycle dispatch matches C++ slow path instead of using stale `boundHost`.
 *   - 1.4(3): Builtins (`Map.prototype`, `Function.prototype.call`, `Array.prototype`, `Promise.prototype`,
 *             `JSON`) are verified and locked before any bundle module executes (blocking pre-`js-core`
 *             tampering), and `bindHostMeta` verifies all identities BEFORE freezing `GodotJsBehaviourHost.prototype`.
 */

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");

const sdkModules = [
  "godottsx/async-module-loader.js",
  "godottsx/behaviour-runtime.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/generated/godot.full.public.js",
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-variant-types.js",
  "godottsx/hot-update.js",
  "godottsx/index.js",
  "godottsx/struct-view.js",
  "godottsx/worker-runtime.js",
];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
    srv.on("error", reject);
  });
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try {
          resolve({ statusCode: res.statusCode, json: JSON.parse(body) });
        } catch (err) {
          reject(new Error(`Invalid JSON from ${url}: ${err.message}\n${body}`));
        }
      });
    }).on("error", reject);
  });
}

class MinimalCdpWsClient {
  constructor() {
    this.socket = null;
    this.recvBuf = Buffer.alloc(0);
    this.nextId = 1;
    this.pendingResponses = new Map();
  }

  connect(wsUrl) {
    return new Promise((resolve, reject) => {
      const parsed = new URL(wsUrl);
      const key = crypto.randomBytes(16).toString("base64");
      const sock = net.createConnection({ host: parsed.hostname, port: Number(parsed.port) }, () => {
        sock.write(
          `GET ${parsed.pathname || "/"} HTTP/1.1\r\n` +
          `Host: ${parsed.host}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`,
        );
      });
      this.socket = sock;
      let upgraded = false;
      sock.on("data", (chunk) => {
        this.recvBuf = Buffer.concat([this.recvBuf, chunk]);
        if (!upgraded) {
          const endIdx = this.recvBuf.indexOf("\r\n\r\n");
          if (endIdx < 0) return;
          const headers = this.recvBuf.slice(0, endIdx).toString("utf8");
          if (!headers.includes("101")) {
            reject(new Error(`WebSocket upgrade failed:\n${headers}`));
            return;
          }
          this.recvBuf = this.recvBuf.slice(endIdx + 4);
          upgraded = true;
          resolve();
        }
        this._drainFrames();
      });
      sock.on("error", reject);
      sock.on("close", () => {
        for (const [, p] of this.pendingResponses) {
          p.reject(new Error("CDP WebSocket closed before response (target process exited or crashed during command)"));
        }
        this.pendingResponses.clear();
      });
    });
  }

  _drainFrames() {
    while (this.recvBuf.length >= 2) {
      const b0 = this.recvBuf[0];
      const b1 = this.recvBuf[1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.recvBuf.length < 4) return;
        len = this.recvBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.recvBuf.length < 10) return;
        len = Number(this.recvBuf.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.recvBuf.length < offset + len) return;
      const payload = this.recvBuf.slice(offset, offset + len);
      this.recvBuf = this.recvBuf.slice(offset + len);
      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString("utf8"));
        if (typeof msg.id === "number" && this.pendingResponses.has(msg.id)) {
          const p = this.pendingResponses.get(msg.id);
          this.pendingResponses.delete(msg.id);
          if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
          else p.resolve(msg.result || {});
        }
      }
    }
  }

  sendCommand(method, params = {}) {
    const id = this.nextId++;
    const json = JSON.stringify({ id, method, params });
    const data = Buffer.from(json, "utf8");
    const mask = crypto.randomBytes(4);
    let header;
    if (data.length <= 125) {
      header = Buffer.from([0x81, 0x80 | data.length]);
    } else if (data.length <= 65535) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(data.length, 2);
    } else {
      throw new Error("Frame too large");
    }
    const masked = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
    return new Promise((resolve, reject) => {
      this.pendingResponses.set(id, { resolve, reject });
    });
  }

  close() {
    if (this.socket) {
      try { this.socket.write(Buffer.from([0x88, 0x80, 0, 0, 0, 0])); } catch {}
      try { this.socket.end(); } catch {}
      try { this.socket.destroy(); } catch {}
      this.socket = null;
    }
  }
}

function createBaseProject(projectDir, dllPath, projectGodotExtra = "") {
  const write = (rel, content) => {
    const full = path.join(projectDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  };
  write("project.godot", `config_version=5\n\n[application]\nconfig/name="v8-sec3-review-fixes"\n${projectGodotExtra}\n`);
  write(
    "addons/godottsx_runtime/runtime.gdextension",
    [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.4"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      "",
    ].join("\n"),
  );
  write(
    "addons/godottsx_runtime/native-runtime-selection.json",
    `${JSON.stringify({
      engine: "v8",
      platform: "windows",
      typedHostMode: "public-gdextension",
      bindingProfile: "speed",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    }, null, 2)}\n`,
  );
  write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
  write(".godot/global_script_class_cache.cfg", "list=[]\n");

  const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
  fs.copyFileSync(dllPath, stagedDll);

  const bundleDir = path.join(projectDir, "bundle");
  writeCurrentV8Sdk(root, bundleDir, sdkModules, "speed");
  write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
  write("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
  return write;
}

/**
 * Suite 1: Synchronous headless checks for 1.3(2), 1.4(1), 1.4(2), 1.4(3A), and 1.4(3B).
 */
function runHeadlessSuite(host, dllPath) {
  const runBase = path.join(root, ".generated-checks", "v8-sec3-review-fixes");
  fs.mkdirSync(runBase, { recursive: true });
  const projectDir = fs.mkdtempSync(path.join(runBase, "headless-"));
  try {
    const write = createBaseProject(projectDir, dllPath);

    // Pre-js-core module loaded FIRST in entry.js BEFORE require("godottsx/godot")!
    write(
      "bundle/early_tamper.js",
      `"use strict";
const origMapGet = Map.prototype.get;
const origFnCall = Function.prototype.call;
let mapTamperThrewTypeError = false;
let fnCallTamperThrewTypeError = false;
function tamperedMapGet(k) {
  return origFnCall.call(origMapGet, this, k);
}
function tamperedFnCall(thisArg, ...args) {
  return Reflect.apply(this, thisArg, args);
}
try {
  Map.prototype.get = tamperedMapGet;
} catch (err) {
  mapTamperThrewTypeError = err instanceof TypeError;
}
try {
  Function.prototype.call = tamperedFnCall;
} catch (err) {
  fnCallTamperThrewTypeError = err instanceof TypeError;
}
module.exports = {
  mapProtoAlreadyFrozenBeforeJsCore: Object.isFrozen(Map.prototype),
  mapTamperThrewTypeError,
  fnCallTamperThrewTypeError,
  tamperedMapGetAccepted: Map.prototype.get === tamperedMapGet,
  tamperedFnCallAccepted: Function.prototype.call === tamperedFnCall,
};
`,
    );

    write(
      "bundle/behaviours.js",
      `"use strict";
const { GodotBehaviour, GodotJsBehaviourHost } = require("godottsx/godot");
const sdk = require("godottsx/generated/godot.full.generated.js");
const earlyReport = require("./early_tamper");

const state = {
  aTicks: 0,
  crossSignalFired: 0,
  crossSignalBusyOk: false,
  hostConfigurable: false,
  redefineBlockedByLock: false,
  redefineProxyCalls: 0,
  ticksDuringProxy: 0,
  deleteSucceeded: false,
  ticksBeforeDelete: 0,
  ticksDuringDeletedHost: -1,
  bDirectFreeAError: null,
};

let savedOrigHost = null;

class NodeABehaviour extends GodotBehaviour {
  _ready() {
    const parentNode = this.getNativeNode().getParent();
    const control = parentNode.getNode("ControlRelay");
    const mode = String(this.getNativeNode().getMeta("role") || "mainA");
    if (mode === "crossA") {
      control.connect("cross_from_b", () => {
        state.crossSignalFired += 1;
        control.setMeta("cross_a_fired", state.crossSignalFired);
        // 1.3(2): Inside cross-runtime signal callback (!used_current_context on persistent runtime A),
        // ask GDScript to attempt dispose_runtime / reload_bundle / free on RuntimeA!
        control.emitSignal("attempt_mutate_cross_a");
        state.crossSignalBusyOk = Boolean(control.getMeta("cross_a_busy_ok"));
      });
    } else if (mode === "redefineA") {
      console.log("early_tamper_report:" + JSON.stringify(earlyReport));
      // V8-PERFRAME/R2 §1.2: Pin listenSignal callback 'this' semantics under direct-connect optimization:
      //   1. First registration of a regular function connects directly -> V8 native callable binds this === globalThis.
      //   2. Arrow function preserves lexical this === behaviourInstance.
      //   3. Duplicate registration of the same regular function on the same (target, signal) falls back to wrapper
      //      -> strict-mode wrapper invokes with this === undefined, and independent unsubscribes work cleanly.
      const selfBehaviour = this;
      const fnThisTrace = [];
      const arrowThisTrace = [];
      const regularFn = function (a, b) {
        fnThisTrace.push({
          isGlobal: this === globalThis,
          isUndefined: this === undefined,
          a: Number(a),
          b: Number(b),
        });
      };
      const unsubFirst = this.listenSignal(control, "this_probe", regularFn);
      const unsubArrow = this.listenSignal(control, "this_probe", (a, b) => {
        arrowThisTrace.push({
          isBehaviour: this === selfBehaviour,
          a: Number(a),
          b: Number(b),
        });
      });
      control.emitSignal("this_probe", 11, 22);
      const afterFirstEmit = {
        fnCount: fnThisTrace.length,
        firstIsGlobal: fnThisTrace[0] ? fnThisTrace[0].isGlobal : false,
        firstArgsOk: Boolean(fnThisTrace[0] && fnThisTrace[0].a === 11 && fnThisTrace[0].b === 22),
        arrowCount: arrowThisTrace.length,
        arrowIsBehaviour: arrowThisTrace[0] ? arrowThisTrace[0].isBehaviour : false,
        arrowArgsOk: Boolean(arrowThisTrace[0] && arrowThisTrace[0].a === 11 && arrowThisTrace[0].b === 22),
      };
      const unsubDup = this.listenSignal(control, "this_probe", regularFn);
      fnThisTrace.length = 0;
      control.emitSignal("this_probe", 33, 44);
      const afterDupEmit = {
        fnCount: fnThisTrace.length,
        firstIsGlobal: fnThisTrace[0] ? fnThisTrace[0].isGlobal : false,
        dupIsUndefined: fnThisTrace[1] ? fnThisTrace[1].isUndefined : false,
      };
      unsubDup();
      fnThisTrace.length = 0;
      control.emitSignal("this_probe", 55, 66);
      const afterUnsubDup = {
        fnCount: fnThisTrace.length,
        remainingIsGlobal: fnThisTrace[0] ? fnThisTrace[0].isGlobal : false,
      };
      unsubFirst();
      unsubArrow();
      fnThisTrace.length = 0;
      arrowThisTrace.length = 0;
      control.emitSignal("this_probe", 77, 88);
      console.log("listen_signal_this_report:" + JSON.stringify({
        afterFirstEmit,
        afterDupEmit,
        afterUnsubDup,
        afterUnsubAllFnCount: fnThisTrace.length,
        afterUnsubAllArrowCount: arrowThisTrace.length,
      }));
    }
  }

  _process(_delta) {
    state.aTicks += 1;
    const nativeNode = this.getNativeNode();
    if (nativeNode.hasMeta("install_proxy_host")) {
      nativeNode.removeMeta("install_proxy_host");
      const desc = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeBehaviourHost");
      state.hostConfigurable = Boolean(desc && desc.configurable);
      const origHost = globalThis.__godottsxNativeBehaviourHost;
      savedOrigHost = origHost;
      const proxyHost = {
        dispatchTypedLifecycle(handle, methodId, args) {
          state.redefineProxyCalls += 1;
          return origHost.dispatchTypedLifecycle(handle, methodId, args);
        },
        dispatchNativeTypedLifecycle(handle, methodId, args) {
          state.redefineProxyCalls += 1;
          return origHost.dispatchNativeTypedLifecycle(handle, methodId, args);
        },
        registerTypedInstance(h, c, o) { return origHost.registerTypedInstance(h, c, o); },
        resumeTypedInstance(h, o) { return origHost.resumeTypedInstance(h, o); },
        unregisterTypedInstance(h) { return origHost.unregisterTypedInstance(h); },
        unregisterNativeTypedInstance(h) { return origHost.unregisterNativeTypedInstance(h); },
      };
      if (!state.hostConfigurable) {
        let defineThrew = false;
        let deleteThrew = false;
        try {
          Object.defineProperty(globalThis, "__godottsxNativeBehaviourHost", {
            value: proxyHost,
            configurable: true,
            writable: true,
          });
        } catch (err) {
          defineThrew = err instanceof TypeError;
        }
        try {
          delete globalThis.__godottsxNativeBehaviourHost;
        } catch (err) {
          deleteThrew = err instanceof TypeError;
        }
        state.redefineBlockedByLock = defineThrew && deleteThrew && globalThis.__godottsxNativeBehaviourHost === origHost;
      } else {
        Object.defineProperty(globalThis, "__godottsxNativeBehaviourHost", {
          value: proxyHost,
          configurable: true,
          writable: true,
        });
      }
    } else if (nativeNode.hasMeta("delete_proxy_host")) {
      nativeNode.removeMeta("delete_proxy_host");
      if (state.hostConfigurable) {
        state.ticksBeforeDelete = state.aTicks;
        state.deleteSucceeded = delete globalThis.__godottsxNativeBehaviourHost;
        const timers = globalThis.__godottsxNativeBehaviourContext;
        if (timers && typeof timers.setTimeout === "function") {
          timers.setTimeout(() => {
            // Restore origHost via timer after deleted-host frame check if needed
          }, 10000);
        }
      }
    } else if (nativeNode.hasMeta("report_proxy_host")) {
      nativeNode.removeMeta("report_proxy_host");
      console.log("redefine_host_report:" + JSON.stringify(state));
    } else if (state.redefineProxyCalls > 0) {
      state.ticksDuringProxy += 1;
    }
  }
}

class NodeBTrigger extends GodotBehaviour {
  _ready() {
    const mainNode = this.getNativeNode().getParent();
    const control = mainNode.getNode("ControlRelay");
    const action = String(this.getNativeNode().getMeta("b_action") || "");
    if (action === "emit_cross_signal") {
      control.emitSignal("cross_from_b");
      console.log("cross_signal_report:" + JSON.stringify({
        crossSignalFired: Number(control.getMeta("cross_a_fired") || 0),
        crossSignalBusyOk: Boolean(control.getMeta("cross_a_busy_ok")),
      }));
    } else if (action === "free_idle_persistent_a") {
      // 1.4(1) Part 1: Direct JS free() of ParentOfIdleA1 (parent Node holding idle persistent RuntimeA1) from RuntimeB's JS turn
      let directFreeError = "";
      try {
        const parentOfA1 = mainNode.getNode("ParentOfIdleA1");
        parentOfA1.free();
      } catch (err) {
        directFreeError = String(err && err.message ? err.message : err);
      }
      // 1.4(1) Part 2: GDScript free() of idle persistent RuntimeA2 during RuntimeB's JS turn
      control.emitSignal("gdscript_free_idle_a2");
      console.log("free_idle_a_report:" + JSON.stringify({
        directFreeError,
      }));
    }
  }
}

module.exports = {
  NodeABehaviour,
  NodeBTrigger,
  state,
  GodotJsBehaviourHost,
};
`,
    );

    write(
      "bundle/entry.js",
      `"use strict";
// 1.4(3A): Evaluate early_tamper BEFORE godottsx/godot (behaviour-runtime.js)!
const earlyReport = require("./early_tamper");
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const b = require("./behaviours");

const registry = new GodotBehaviourRegistry()
  .register("NodeABehaviour", b.NodeABehaviour)
  .register("NodeBTrigger", b.NodeBTrigger);

const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  const host = new GodotJsBehaviourHost(factories, context);
  globalThis.__sec1ReviewState = b.state;
  globalThis.__sec1EarlyReport = earlyReport;
  return host;
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  NodeABehaviour: factories.NodeABehaviour,
  NodeBTrigger: factories.NodeBTrigger,
};
`,
    );

    write(
      "bundle/godottsx.bundle.json",
      `${JSON.stringify({
        name: "v8-sec3-review-fixes",
        entry: "entry.js",
        modules: [
          "early_tamper.js",
          "behaviours.js",
          "entry.js",
          ...sdkModules,
          "godottsx/godot.js",
          "node_modules/godottsx/godot.js",
        ],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );

    // Second bundle specifically for 1.4(3B): tampers GodotJsBehaviourHost.prototype BEFORE createGodotJsBehaviourHost()
    const bundleTamperHostDir = path.join(projectDir, "bundle_tamper_host");
    writeCurrentV8Sdk(root, bundleTamperHostDir, sdkModules, "speed");
    write("bundle_tamper_host/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    write("bundle_tamper_host/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    write(
      "bundle_tamper_host/entry.js",
      `"use strict";
const { GodotBehaviour, GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");

// Tamper GodotJsBehaviourHost.prototype AFTER behaviour-runtime.js evaluated, BEFORE new GodotJsBehaviourHost()!
const origDispatchNative = GodotJsBehaviourHost.prototype.dispatchNativeTypedLifecycle;
GodotJsBehaviourHost.prototype.dispatchNativeTypedLifecycle = function tamperedDispatch(h, m, a) {
  return origDispatchNative.call(this, h, m, a);
};

class TamperHostProbe extends GodotBehaviour {
  _ready() {
    console.log("tamper_host_proto_report:" + JSON.stringify({
      hostProtoFrozenAfterFailedLock: Object.isFrozen(GodotJsBehaviourHost.prototype),
    }));
  }
}

const registry = new GodotBehaviourRegistry().register("TamperHostProbe", TamperHostProbe);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}
module.exports = {
  factories,
  createGodotJsBehaviourHost,
  TamperHostProbe: factories.TamperHostProbe,
};
`,
    );
    write(
      "bundle_tamper_host/godottsx.bundle.json",
      `${JSON.stringify({
        name: "v8-sec3-tamper-host-proto",
        entry: "entry.js",
        modules: [
          "entry.js",
          ...sdkModules,
          "godottsx/godot.js",
          "node_modules/godottsx/godot.js",
        ],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );

    write(
      "scripts/ts/NodeABehaviour.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { NodeABehaviour as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "NodeABehaviour", manifest: "res://bundle/godottsx.bundle.json", runtime: "../RuntimeA", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class NodeABehaviour extends Base {",
        "  _ready() { super._ready(); }",
        "  _process(d: number) { super._process(d); }",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "scripts/ts/NodeBTrigger.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { NodeBTrigger as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "NodeBTrigger", manifest: "res://bundle/godottsx.bundle.json", runtime: "../RuntimeB", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class NodeBTrigger extends Base {",
        "  _ready() { super._ready(); }",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "scripts/ts/TamperHostProbe.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        '@gdclass({ name: "TamperHostProbe", manifest: "res://bundle_tamper_host/godottsx.bundle.json", runtime: "../RuntimeTamper", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class TamperHostProbe {}",
        "",
      ].join("\n"),
    );

    write(
      "run_review_fixes.gd",
      `extends SceneTree

var cross_runtime_a: Node = null
var idle_a2: Node = null
var control_relay: Node = null

func _init() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for _i in range(count):
		await process_frame

func _find_console_json(runtime: Node, prefix: String) -> Dictionary:
	var entries: Array = runtime.call("get_recent_console_entries")
	for idx in range(entries.size() - 1, -1, -1):
		var item = entries[idx]
		if typeof(item) == TYPE_DICTIONARY:
			var msg := String(item.get("message", ""))
			if msg.begins_with(prefix):
				return JSON.parse_string(msg.substr(prefix.length()))
	return {}

func _on_attempt_mutate_cross_a() -> void:
	var ok := true
	var a_id := cross_runtime_a.get_instance_id()

	cross_runtime_a.call("dispose_runtime")
	var d1: Array = cross_runtime_a.call("get_recent_diagnostics")
	if d1.is_empty() or String(d1.back().get("code", "")) != "runtime_session_busy":
		ok = false

	var r_reload: Dictionary = cross_runtime_a.call("reload_bundle")
	var d2: Array = cross_runtime_a.call("get_recent_diagnostics")
	if bool(r_reload.get("ok", true)) or String(r_reload.get("errorCode", "")) != "runtime_session_busy":
		ok = false
	if d2.is_empty() or String(d2.back().get("code", "")) != "runtime_session_busy":
		ok = false

	cross_runtime_a.free()
	if not is_instance_id_valid(a_id):
		ok = false
	else:
		var d3: Array = cross_runtime_a.call("get_recent_diagnostics")
		if d3.is_empty() or String(d3.back().get("code", "")) != "runtime_session_busy":
			ok = false
		if cross_runtime_a.get_parent() == null:
			root.get_node("Main").add_child(cross_runtime_a)

	control_relay.set_meta("cross_a_busy_ok", ok)

func _on_gdscript_free_idle_a2() -> void:
	if idle_a2 != null and is_instance_valid(idle_a2):
		idle_a2.free()

func _make_initialized_runtime(name_str: String, manifest_path: String) -> Node:
	var rt: Node = ClassDB.instantiate("GodotTSXRuntime")
	rt.name = name_str
	root.get_node("Main").add_child(rt)
	rt.call("initialize_runtime", {
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": name_str,
	})
	rt.call("prepare_typed_abi_dispatcher", {
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
	})
	rt.call("load_bundle_manifest", {
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"manifestPath": manifest_path,
	})
	return rt

func _run() -> void:
	var main := Node.new()
	main.name = "Main"
	root.add_child(main)

	control_relay = Node.new()
	control_relay.name = "ControlRelay"
	control_relay.add_user_signal("cross_from_b")
	control_relay.add_user_signal("attempt_mutate_cross_a")
	control_relay.add_user_signal("gdscript_free_idle_a2")
	control_relay.add_user_signal("this_probe")
	control_relay.connect("attempt_mutate_cross_a", Callable(self, "_on_attempt_mutate_cross_a"))
	control_relay.connect("gdscript_free_idle_a2", Callable(self, "_on_gdscript_free_idle_a2"))
	main.add_child(control_relay)

	var script_a: Script = ResourceLoader.load("res://scripts/ts/NodeABehaviour.ts")
	var script_b: Script = ResourceLoader.load("res://scripts/ts/NodeBTrigger.ts")
	var script_tamper: Script = ResourceLoader.load("res://scripts/ts/TamperHostProbe.ts")

	# --- Phase 1: 1.4(3A) early tamper & 1.4(2) redefine host ---
	# RuntimeA is created FIRST so it acquires persistent_isolate_entered = true!
	cross_runtime_a = ClassDB.instantiate("GodotTSXRuntime")
	cross_runtime_a.name = "RuntimeA"
	main.add_child(cross_runtime_a)
	await _frames(1)

	var node_redefine_a := Node.new()
	node_redefine_a.name = "NodeRedefineA"
	node_redefine_a.set_meta("role", "redefineA")
	node_redefine_a.set_script(script_a)
	main.add_child(node_redefine_a)
	await _frames(4)

	var early_report := _find_console_json(cross_runtime_a, "early_tamper_report:")
	var listen_signal_this_report := _find_console_json(cross_runtime_a, "listen_signal_this_report:")

	# Trigger 1.4(2) __godottsxNativeBehaviourHost redefinition after hotUpd1 is active
	node_redefine_a.set_meta("install_proxy_host", true)
	await _frames(3)
	node_redefine_a.set_meta("report_proxy_host", true)
	await _frames(2)
	var state_after_proxy := _find_console_json(cross_runtime_a, "redefine_host_report:")
	node_redefine_a.set_meta("delete_proxy_host", true)
	await _frames(3)
	var diag_after_delete: Array = cross_runtime_a.call("get_recent_diagnostics")
	state_after_proxy["diagCountAfterDelete"] = diag_after_delete.size()

	main.remove_child(node_redefine_a)
	node_redefine_a.free()
	main.remove_child(cross_runtime_a)
	cross_runtime_a.call("dispose_runtime")
	cross_runtime_a.free()
	cross_runtime_a = null
	await _frames(2)

	# --- Phase 2: 1.4(1) Freeing idle persistent RuntimeA1 (via JS parentOfA1.free()) and RuntimeA2 (via GDScript free()) from RuntimeB ---
	var parent_of_a1 := Node.new()
	parent_of_a1.name = "ParentOfIdleA1"
	main.add_child(parent_of_a1)
	var idle_a1 := _make_initialized_runtime("IdlePersistentA1", "res://bundle/godottsx.bundle.json")
	idle_a1.get_parent().remove_child(idle_a1)
	parent_of_a1.add_child(idle_a1)
	var idle_a1_id := idle_a1.get_instance_id()
	var runtime_b2: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime_b2.name = "RuntimeB"
	main.add_child(runtime_b2)
	await _frames(1)

	var node_b2 := Node.new()
	node_b2.name = "NodeB2"
	node_b2.set_meta("b_action", "free_idle_persistent_a")
	node_b2.set_script(script_b)
	main.add_child(node_b2)
	var free_idle_a1_report := _find_console_json(runtime_b2, "free_idle_a_report:")
	await _frames(3)
	var idle_a1_freed_after_turn := not is_instance_id_valid(idle_a1_id)
	if is_instance_id_valid(idle_a1_id):
		var surviving_a1 := instance_from_id(idle_a1_id) as Node
		if surviving_a1 != null:
			surviving_a1.call("dispose_runtime")
			surviving_a1.free()

	main.remove_child(node_b2)
	node_b2.free()
	main.remove_child(runtime_b2)
	runtime_b2.call("dispose_runtime")
	runtime_b2.free()
	await _frames(2)

	idle_a2 = _make_initialized_runtime("IdlePersistentA2", "res://bundle/godottsx.bundle.json")
	var idle_a2_id := idle_a2.get_instance_id()
	var dummy_a1 := Node.new()
	dummy_a1.name = "ParentOfIdleA1"
	main.add_child(dummy_a1)
	var runtime_b3: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime_b3.name = "RuntimeB"
	main.add_child(runtime_b3)
	await _frames(1)
	var node_b3 := Node.new()
	node_b3.name = "NodeB3"
	node_b3.set_meta("b_action", "free_idle_persistent_a")
	node_b3.set_script(script_b)
	main.add_child(node_b3)
	await _frames(3)
	var idle_a2_freed_after_turn := not is_instance_id_valid(idle_a2_id)
	if is_instance_id_valid(idle_a2_id):
		var surviving_a2 := instance_from_id(idle_a2_id) as Node
		if surviving_a2 != null:
			surviving_a2.call("dispose_runtime")
			surviving_a2.free()
	idle_a2 = null

	main.remove_child(node_b3)
	node_b3.free()
	main.remove_child(runtime_b3)
	runtime_b3.call("dispose_runtime")
	runtime_b3.free()
	if is_instance_valid(dummy_a1):
		dummy_a1.free()
	await _frames(2)

	# --- Phase 3: 1.4(3B) Tampered GodotJsBehaviourHost.prototype must NOT be frozen when hostMetaLocked fails ---
	var runtime_tamper: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime_tamper.name = "RuntimeTamper"
	main.add_child(runtime_tamper)
	await _frames(1)
	var node_tamper := Node.new()
	node_tamper.name = "NodeTamper"
	node_tamper.set_script(script_tamper)
	main.add_child(node_tamper)
	await _frames(2)
	var tamper_host_report := _find_console_json(runtime_tamper, "tamper_host_proto_report:")
	main.remove_child(node_tamper)
	node_tamper.free()
	main.remove_child(runtime_tamper)
	runtime_tamper.call("dispose_runtime")
	runtime_tamper.free()
	await _frames(2)

	print("SEC1_4_SNAPSHOT:" + JSON.stringify({
		"earlyTamper": early_report,
		"redefineHost": state_after_proxy,
		"freeIdleA": {
			"directFreeError": String(free_idle_a1_report.get("directFreeError", "")),
			"idleA1FreedAfterTurn": idle_a1_freed_after_turn,
			"idleA2FreedAfterTurn": idle_a2_freed_after_turn,
		},
		"tamperHostProto": tamper_host_report,
	}))

	# --- Phase 4: 1.3(2) Cross-runtime signal callable fallback on persistent RuntimeA ---
	cross_runtime_a = ClassDB.instantiate("GodotTSXRuntime")
	cross_runtime_a.name = "RuntimeA"
	main.add_child(cross_runtime_a)
	await _frames(1)

	var node_cross_a := Node.new()
	node_cross_a.name = "NodeCrossA"
	node_cross_a.set_meta("role", "crossA")
	node_cross_a.set_script(script_a)
	main.add_child(node_cross_a)
	await _frames(2)

	var runtime_b1: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime_b1.name = "RuntimeB"
	main.add_child(runtime_b1)
	await _frames(1)
	var node_b1 := Node.new()
	node_b1.name = "NodeB1"
	node_b1.set_meta("b_action", "emit_cross_signal")
	node_b1.set_script(script_b)
	main.add_child(node_b1)
	await _frames(2)
	var cross_report := _find_console_json(runtime_b1, "cross_signal_report:")

	main.remove_child(node_b1)
	node_b1.free()
	main.remove_child(runtime_b1)
	runtime_b1.call("dispose_runtime")
	runtime_b1.free()
	main.remove_child(node_cross_a)
	node_cross_a.free()
	main.remove_child(cross_runtime_a)
	cross_runtime_a.call("dispose_runtime")
	cross_runtime_a.free()
	cross_runtime_a = null
	await _frames(2)

	var final_report := {
		"earlyTamper": early_report,
		"listenSignalThis": listen_signal_this_report,
		"redefineHost": state_after_proxy,
		"crossSignal": cross_report,
		"freeIdleA": {
			"directFreeError": String(free_idle_a1_report.get("directFreeError", "")),
			"idleA1FreedAfterTurn": idle_a1_freed_after_turn,
			"idleA2FreedAfterTurn": idle_a2_freed_after_turn,
		},
		"tamperHostProto": tamper_host_report,
	}
	print("SEC1_REVIEW_HEADLESS_REPORT:" + JSON.stringify(final_report))
	main.free()
	await _frames(2)
	quit(0)
`,
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run_review_fixes.gd", "--quit-after", "600"],
      cwd: root,
    });
    const run = spawnSync(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `Headless review-fixes run crashed or failed (status=${run.status}):\n${output.slice(-3000)}`);
    assert.doesNotMatch(
      output,
      /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/u,
      `Engine leak or fatal error detected:\n${output.slice(-2500)}`,
    );
    const markerLine = output.split(/\r?\n/u).find((l) => l.startsWith("SEC1_REVIEW_HEADLESS_REPORT:"));
    assert.ok(markerLine, `Missing SEC1_REVIEW_HEADLESS_REPORT:\n${output.slice(-2500)}`);
    return JSON.parse(markerLine.slice("SEC1_REVIEW_HEADLESS_REPORT:".length));
  } finally {
    try { fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }
}

/**
 * Suite 2: 1.3(1) Live CDP WebSocket `Runtime.evaluate` session-busy & PREDELETE guard check.
 */
async function runCdpEvaluateSuite(host, dllPath) {
  const runBase = path.join(root, ".generated-checks", "v8-sec3-review-fixes");
  fs.mkdirSync(runBase, { recursive: true });
  const projectDir = fs.mkdtempSync(path.join(runBase, "cdp-"));
  let child = null;
  const ws = new MinimalCdpWsClient();
  try {
    const port = await getFreePort();
    const write = createBaseProject(
      projectDir,
      dllPath,
      `[godottsx]\ndebugger/auto_start_cdp=true\ndebugger/cdp_port=${port}\n`,
    );
    const finishFlag = path.join(projectDir, "finish_cdp.flag").replace(/\\/g, "/");

    write(
      "bundle/behaviours.js",
      `"use strict";
const { GodotBehaviour } = require("godottsx/godot");

class CdpHostProbe extends GodotBehaviour {
  _ready() {
    globalThis.__cdpRelay = this.getNativeNode().getParent().getNode("CdpRelay");
  }
  _process(_delta) {}
}
module.exports = { CdpHostProbe };
`,
    );
    write(
      "bundle/entry.js",
      `"use strict";
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const { CdpHostProbe } = require("./behaviours");
const registry = new GodotBehaviourRegistry().register("CdpHostProbe", CdpHostProbe);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}
module.exports = { factories, createGodotJsBehaviourHost, CdpHostProbe: factories.CdpHostProbe };
`,
    );
    write(
      "bundle/godottsx.bundle.json",
      `${JSON.stringify({
        name: "v8-sec3-cdp-busy",
        entry: "entry.js",
        modules: [
          "behaviours.js",
          "entry.js",
          ...sdkModules,
          "godottsx/godot.js",
          "node_modules/godottsx/godot.js",
        ],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );
    write(
      "scripts/ts/CdpHostProbe.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { CdpHostProbe as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "CdpHostProbe", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class CdpHostProbe extends Base { _ready() { super._ready(); } }",
        "",
      ].join("\n"),
    );

    write(
      "run_cdp_busy.gd",
      `extends SceneTree

var rt: Node = null
var relay: Node = null

func _init() -> void:
	call_deferred("_run")

func _on_cdp_attempt_mutations() -> void:
	var ok := true
	var rt_id := rt.get_instance_id()

	rt.call("dispose_runtime")
	var d1: Array = rt.call("get_recent_diagnostics")
	var dispose_busy := not d1.is_empty() and String(d1.back().get("code", "")) == "runtime_session_busy"
	if not dispose_busy:
		ok = false

	var r_reload: Dictionary = rt.call("reload_bundle")
	var d2: Array = rt.call("get_recent_diagnostics")
	var reload_busy := (not bool(r_reload.get("ok", true))) and String(r_reload.get("errorCode", "")) == "runtime_session_busy" and (not d2.is_empty()) and String(d2.back().get("code", "")) == "runtime_session_busy"
	if not reload_busy:
		ok = false

	rt.free()
	var alive_after_free := is_instance_id_valid(rt_id)
	var free_busy := false
	if alive_after_free:
		var d3: Array = rt.call("get_recent_diagnostics")
		free_busy = not d3.is_empty() and String(d3.back().get("code", "")) == "runtime_session_busy"
		if rt.get_parent() == null:
			root.get_node("Main").add_child(rt)
	if not alive_after_free or not free_busy:
		ok = false

	relay.set_meta("cdp_busy_report", JSON.stringify({
		"ok": ok,
		"disposeBusy": dispose_busy,
		"reloadBusy": reload_busy,
		"aliveAfterFree": alive_after_free,
		"freeBusy": free_busy,
	}))

func _run() -> void:
	var main := Node.new()
	main.name = "Main"
	root.add_child(main)

	relay = Node.new()
	relay.name = "CdpRelay"
	relay.add_user_signal("attempt_mutations")
	relay.connect("attempt_mutations", Callable(self, "_on_cdp_attempt_mutations"))
	main.add_child(relay)

	rt = ClassDB.instantiate("GodotTSXRuntime")
	rt.name = "GodotTSXRuntime"
	main.add_child(rt)
	await process_frame

	var s: Script = ResourceLoader.load("res://scripts/ts/CdpHostProbe.ts")
	var n := Node.new()
	n.name = "ProbeNode"
	n.set_script(s)
	main.add_child(n)
	for _i in range(5):
		await process_frame
	print("CDP_BUSY_READY")

	var ticks := 0
	while not FileAccess.file_exists("${finishFlag}") and ticks < 1200:
		await process_frame
		ticks += 1

	main.remove_child(n)
	n.free()
	if is_instance_valid(rt):
		if rt.get_parent() != null:
			rt.get_parent().remove_child(rt)
		rt.call("dispose_runtime")
		rt.free()
	main.remove_child(relay)
	relay.free()
	root.remove_child(main)
	main.free()
	await process_frame
	quit(0)
`,
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const cleanEnv = {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
    };
    delete cleanEnv.GODOTTSX_EXPECTED_RUNTIME_ENGINE;

    const cmd = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run_cdp_busy.gd"],
      cwd: root,
    });
    let combinedOut = "";
    child = spawn(cmd.executable, cmd.args, {
      cwd: cmd.cwd,
      env: cleanEnv,
      windowsHide: true,
    });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => { combinedOut += d; });
    child.stderr.on("data", (d) => { combinedOut += d; });

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 30000;
      const timer = setInterval(() => {
        if (combinedOut.includes("CDP_BUSY_READY")) {
          clearInterval(timer);
          resolve();
        } else if (child.exitCode !== null) {
          clearInterval(timer);
          reject(new Error(`Godot exited early (${child.exitCode}):\n${combinedOut}`));
        } else if (Date.now() > deadline) {
          clearInterval(timer);
          reject(new Error(`Timed out waiting for CDP_BUSY_READY:\n${combinedOut}`));
        }
      }, 40);
    });

    const listResp = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
    assert.ok(Array.isArray(listResp.json) && listResp.json.length > 0, "Missing CDP target in /json/list");
    const wsUrl = listResp.json[0].webSocketDebuggerUrl;
    await ws.connect(wsUrl);
    await ws.sendCommand("Runtime.enable");

    let evalResp = null;
    let evalTransportError = "";
    try {
      evalResp = await ws.sendCommand("Runtime.evaluate", {
        expression: `(() => {
          const relay = globalThis.__cdpRelay;
          relay.emitSignal("attempt_mutations");
          return String(relay.getMeta("cdp_busy_report") || "{}");
        })()`,
        returnByValue: true,
      });
    } catch (err) {
      evalTransportError = String(err && err.message ? err.message : err);
    }
    ws.close();
    fs.writeFileSync(path.join(projectDir, "finish_cdp.flag"), "1", "utf8");

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for Godot exit:\n${combinedOut}`)), 20000);
      if (child.exitCode !== null) {
        clearTimeout(timer);
        resolve(child.exitCode);
      } else {
        child.on("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      }
    });
    child = null;

    assert.equal(
      exitCode,
      0,
      `CDP Godot process crashed or exited non-zero (exitCode=${exitCode}, transportErr=${evalTransportError}):\n${combinedOut.slice(-2500)}`,
    );
    assert.equal(evalTransportError, "", `CDP Runtime.evaluate transport failed:\n${evalTransportError}\n${combinedOut.slice(-2000)}`);
    assert.doesNotMatch(
      combinedOut,
      /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/u,
      `CDP Godot leak or fatal error:\n${combinedOut.slice(-2500)}`,
    );
    const jsonStr = evalResp?.result?.value;
    assert.equal(typeof jsonStr, "string", `Unexpected CDP Runtime.evaluate result: ${JSON.stringify(evalResp)}`);
    return JSON.parse(jsonStr);
  } finally {
    ws.close();
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
    }
    try { fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }
}

async function main() {
  const releaseArtifact = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: "speed",
    testProbes: false,
  });
  const probesArtifact = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: "speed",
    testProbes: true,
  });
  for (const artifact of [releaseArtifact, probesArtifact]) {
    const fresh = assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: artifact.artifactPath,
      artifactLabel: artifact.artifactLabel,
      requireProvenance: true,
      expectedBuild: artifact.build,
      buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
    });
    assert.equal(fresh.fresh, true);
  }

  const onlyCdp = process.argv.includes("--only-cdp");
  const onlyHeadless = process.argv.includes("--only-headless");
  const host = inspectCurrentValidationHost().commonHost.realPath;
  const releaseHeadless = onlyCdp ? null : runHeadlessSuite(host, releaseArtifact.artifactPath);
  const probesHeadless = onlyCdp ? null : runHeadlessSuite(host, probesArtifact.artifactPath);
  const cdpReport = onlyHeadless ? null : await runCdpEvaluateSuite(host, releaseArtifact.artifactPath);

  const failures = [];
  if (!onlyHeadless && !cdpReport.ok) {
    failures.push({ item: "1.3(1) CDP Runtime.evaluate session busy", actual: cdpReport });
  }
  if (!onlyCdp) {
    for (const [variantLabel, headlessReport, expectConfigurableHost] of [
      ["speed-release", releaseHeadless, false],
      ["speed-test-probes", probesHeadless, true],
    ]) {
      if (headlessReport.crossSignal?.crossSignalFired !== 1 || headlessReport.crossSignal?.crossSignalBusyOk !== true) {
        failures.push({ item: `1.3(2) [${variantLabel}] Cross-runtime signal callable fallback session busy`, actual: headlessReport.crossSignal });
      }
      if (
        headlessReport.freeIdleA?.directFreeError !== "" ||
        headlessReport.freeIdleA?.idleA1FreedAfterTurn !== true ||
        headlessReport.freeIdleA?.idleA2FreedAfterTurn !== true
      ) {
        failures.push({ item: `1.4(1) [${variantLabel}] Deferred free of idle persistent runtime A from runtime B`, actual: headlessReport.freeIdleA });
      }
      if (!expectConfigurableHost) {
        if (
          headlessReport.redefineHost?.hostConfigurable !== false ||
          headlessReport.redefineHost?.redefineBlockedByLock !== true
        ) {
          failures.push({ item: `1.4(2) [${variantLabel}] Release speed __godottsxNativeBehaviourHost permanent lock`, actual: headlessReport.redefineHost });
        }
      } else if (
        headlessReport.redefineHost?.hostConfigurable !== true ||
        !(Number(headlessReport.redefineHost?.redefineProxyCalls || 0) >= 2) ||
        !(Number(headlessReport.redefineHost?.ticksDuringProxy || 0) >= 1) ||
        !(Number(headlessReport.redefineHost?.diagCountAfterDelete || 0) >= 1)
      ) {
        failures.push({ item: `1.4(2) [${variantLabel}] Configurable __godottsxNativeBehaviourHost redefinition/delete fast-vs-slow consistency`, actual: headlessReport.redefineHost });
      }
      if (
        headlessReport.earlyTamper?.mapProtoAlreadyFrozenBeforeJsCore !== true ||
        headlessReport.earlyTamper?.mapTamperThrewTypeError !== true ||
        headlessReport.earlyTamper?.fnCallTamperThrewTypeError !== true
      ) {
        failures.push({ item: `1.4(3A) [${variantLabel}] Pre-js-core Map.prototype & Function.prototype.call lock`, actual: headlessReport.earlyTamper });
      }
      if (headlessReport.tamperHostProto?.hostProtoFrozenAfterFailedLock !== false) {
        failures.push({ item: `1.4(3B) [${variantLabel}] Tampered GodotJsBehaviourHost.prototype must not be frozen before identity check`, actual: headlessReport.tamperHostProto });
      }
      const lst = headlessReport.listenSignalThis || {};
      if (
        lst.afterFirstEmit?.fnCount !== 1 ||
        lst.afterFirstEmit?.firstIsGlobal !== true ||
        lst.afterFirstEmit?.firstArgsOk !== true ||
        lst.afterFirstEmit?.arrowCount !== 1 ||
        lst.afterFirstEmit?.arrowIsBehaviour !== true ||
        lst.afterFirstEmit?.arrowArgsOk !== true ||
        lst.afterDupEmit?.fnCount !== 2 ||
        lst.afterDupEmit?.firstIsGlobal !== true ||
        lst.afterDupEmit?.dupIsUndefined !== true ||
        lst.afterUnsubDup?.fnCount !== 1 ||
        lst.afterUnsubDup?.remainingIsGlobal !== true ||
        lst.afterUnsubAllFnCount !== 0 ||
        lst.afterUnsubAllArrowCount !== 0
      ) {
        failures.push({ item: `R2-1.2 [${variantLabel}] listenSignal callback this semantics (regular fn -> globalThis, arrow -> lexical, duplicate fallback -> undefined)`, actual: lst });
      }
    }
  }

  assert.deepEqual(
    failures,
    [],
    `Section 1.3 & 1.4 review-fix checks failed:\n${JSON.stringify(failures, null, 2)}`,
  );

  console.log("Windows V8 Sec 1.3 & 1.4 审查修复回归全部通过（CDP求值守卫、跨运行时信号守卫、常驻延后销毁、宿主重定义一致性、内置锁定顺序）。");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
