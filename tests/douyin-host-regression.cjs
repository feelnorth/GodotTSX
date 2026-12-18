#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..");
const hostDir = path.join(root, "douyin-host");
const sharedBinaryIo = require("../mini-game-host/shared-sdk/minigame-binary-io.js");

function requireWithSharedBinaryIo(request) {
  if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
    return sharedBinaryIo;
  }
  throw new Error("Unexpected require: " + request);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
for (const fileName of ["douyin-godot-adapter.js", "game.js"]) {
  const filePath = path.join(hostDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const ttMock = loadModule(path.join(hostDir, "tt-mock.js"));
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  require(request) {
    if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") return sharedBinaryIo;
    if (request === "./godot-sdk/index.js") return {};
    if (request === "./adapter/douyin-godot-adapter.js") return {};
    if (request === "./godot-typed-abi-adapter.js") {
      return {
        createDouyinTypedAbiBridge(options = {}) {
          return { registry: options.registry, platform: "douyin" };
        },
      };
    }
    throw new Error("Unexpected require: " + request);
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  module: { exports: {} },
};
sandbox.globalThis = sandbox;

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), sandbox);
assert.equal(typeof sandbox.window, "object");
assert.equal(typeof sandbox.document, "object");
assert.equal(typeof sandbox.requestAnimationFrame, "function");
assert.equal(typeof sandbox.fetch, "function");
assert.equal(typeof sandbox.AudioContext, "function");
assert.equal(typeof sandbox.webkitAudioContext, "function");
const audioCtx = new sandbox.AudioContext({ sampleRate: 48000 });
assert.equal(audioCtx.destination.channelCount, 2);
assert.equal(audioCtx.createGain().connect(audioCtx.destination), audioCtx.destination);
assert.equal(typeof sandbox.Response, "function");
assert.equal(typeof sandbox.ReadableStream, "function");
assert.equal(typeof sandbox.__godottsxDouyinAdapterSnapshot, "object");
assert.equal(sandbox.__godottsxDouyinAdapterSnapshot.platform, "douyin");
assert.equal(sandbox.__godottsxDouyinAdapterSnapshot.hasFetch, true);
assert.equal(sandbox.__godottsxDouyinAdapterSnapshot.hasAudioContext, true);
assert.equal(typeof sandbox.GameGlobal.__godottsxCreateCanvas, "function");
assert.deepEqual(sandbox.GameGlobal.__godottsxDouyinAdapterSnapshot, sandbox.__godottsxDouyinAdapterSnapshot);
assert.equal(sandbox.document.querySelector("#"), null);
assert.deepEqual(Array.from(sandbox.document.querySelectorAll("#")), []);
assert.equal(sandbox.document.getElementById(""), null);
const canvas = sandbox.__godottsxCreateCanvas("godot-canvas");
assert.equal(sandbox.document.querySelector("#godot-canvas"), canvas);
assert.deepEqual(Array.from(sandbox.document.querySelectorAll("#godot-canvas")), [canvas]);
assert.equal(sandbox.document.getElementById("godot-canvas"), canvas);
const dispatchedEvents = [];
canvas.addEventListener("touchstart", event => dispatchedEvents.push({ target: "canvas", type: event.type, x: event.changedTouches[0].x }));
sandbox.addEventListener("touchstart", event => dispatchedEvents.push({ target: "window", type: event.type, x: event.changedTouches[0].x }));
sandbox.tt.__callbacks.touchstart({
  touches: [{ identifier: 7, x: 12, y: 34 }],
  changedTouches: [{ identifier: 7, x: 12, y: 34 }],
});
assert.ok(dispatchedEvents.some(event => event.target === "canvas" && event.type === "touchstart" && event.x === 12));
assert.ok(dispatchedEvents.some(event => event.target === "window" && event.type === "touchstart" && event.x === 12));
const fsManager = sandbox.tt.getFileSystemManager();
const packageBytes = new Uint8Array([1, 2, 3, 4]);
fsManager.writeFileSync("godot/index.bin", packageBytes.buffer);
const response = await sandbox.fetch("godot/index.pck");
assert.equal(response.__godottsxMiniResponse, true);
assert.equal(response.status, 200);
assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), Array.from(packageBytes));

const compressedPackRaw = Buffer.from("DouyinCompressedGodotPackRoundtripPayload!".repeat(40), "utf8");
const compressedPackDeflated = zlib.deflateRawSync(compressedPackRaw, { level: 9 });
fsManager.writeFileSync(
  "godot-pack/index.pck.deflate.bin.txt",
  compressedPackDeflated.buffer.slice(
    compressedPackDeflated.byteOffset,
    compressedPackDeflated.byteOffset + compressedPackDeflated.byteLength,
  ),
);
sandbox.__godottsxCompressedGodotPackAssets = {
  "godot/index.pck": {
    target: "godot-pack/index.pck.deflate.bin.txt",
    encoding: "deflate-raw",
    rawSize: compressedPackRaw.length,
  },
};
const origSlice = ArrayBuffer.prototype.slice;
let largeSliceCount = 0;
ArrayBuffer.prototype.slice = function patchedSlice(begin, end) {
  if (this.byteLength >= 1024) {
    largeSliceCount += 1;
  }
  return origSlice.call(this, begin, end);
};
let compressedResponse;
try {
  compressedResponse = await sandbox.fetch("godot/index.pck");
  assert.equal(compressedResponse.status, 200);
  const inflatedAb = await compressedResponse.arrayBuffer();
  assert.equal(compressedResponse._body.chunks.length, 0, "Consumed MiniResponse must clear internal chunk reference.");
  assert.equal(
    Buffer.from(inflatedAb).toString("utf8"),
    compressedPackRaw.toString("utf8"),
  );
  assert.equal(largeSliceCount, 0, "Douyin compressed PCK fetch + inflate + arrayBuffer must avoid large ArrayBuffer.slice copies.");

  const rawDirectBuf = new Uint8Array(4096).fill(0x2a).buffer;
  const directResp = new sandbox.Response(rawDirectBuf);
  const consumedDirectBuf = await directResp.arrayBuffer();
  assert.equal(consumedDirectBuf, rawDirectBuf, "Douyin MiniResponse.arrayBuffer() must return exact ArrayBuffer without slice.");
  assert.equal(directResp._body.chunks.length, 0);

  const cloneableBuf = new Uint8Array(4096).fill(0x4b).buffer;
  const cloneBase = new sandbox.Response(cloneableBuf);
  const cloneCopy = cloneBase.clone();
  assert.equal(await cloneCopy.arrayBuffer(), cloneableBuf);
  assert.equal(await cloneBase.arrayBuffer(), cloneableBuf);
  assert.equal(largeSliceCount, 0);
} finally {
  ArrayBuffer.prototype.slice = origSlice;
}
delete sandbox.__godottsxCompressedGodotPackAssets;

const wasmInstantiateCalls = [];
const ttWasmSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  WebAssembly: undefined,
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  TTWebAssembly: {
    instantiate(pathSource, imports) {
      wasmInstantiateCalls.push({ pathSource, imports });
      return Promise.resolve({ instance: { ok: true }, module: {} });
    },
  },
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
ttWasmSandbox.globalThis = ttWasmSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), ttWasmSandbox);
assert.equal(typeof ttWasmSandbox.__godottsxInstantiateWasm, "function");
assert.equal(ttWasmSandbox.__godottsxDouyinAdapterSnapshot.hasInstantiateWasm, true);
await ttWasmSandbox.__godottsxInstantiateWasm(null, { env: {} }, () => {}, "godot/index.wasm");
assert.equal(wasmInstantiateCalls.length, 1);
assert.equal(wasmInstantiateCalls[0].pathSource, "godot/index.wasm.br");

// Case 1: Both WebAssembly and TTWebAssembly exist simultaneously (Douyin DevTools helium runtime).
const heliumNativeWasm = {
  Memory: function MockMemory() {},
  instantiate() {
    throw new Error("Standard WebAssembly.instantiate must not run when TTWebAssembly path mode is active.");
  },
};
const heliumTtCalls = [];
const heliumReadFileCalls = [];
const heliumTtMock = ttMock.createTtMock();
const heliumOrigGetFs = heliumTtMock.getFileSystemManager.bind(heliumTtMock);
heliumTtMock.getFileSystemManager = function () {
  const mgr = heliumOrigGetFs();
  const origReadFile = mgr.readFile.bind(mgr);
  mgr.readFile = function (opts) {
    heliumReadFileCalls.push(opts && opts.filePath);
    return origReadFile(opts);
  };
  return mgr;
};
const heliumSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  WebAssembly: heliumNativeWasm,
  TTWebAssembly: {
    instantiate(pathSource, imports) {
      heliumTtCalls.push({ pathSource, imports });
      return Promise.resolve({ instance: { ok: true }, module: {} });
    },
  },
  tt: heliumTtMock,
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
heliumSandbox.globalThis = heliumSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), heliumSandbox);
assert.equal(heliumSandbox.__godottsxDouyinAdapterSnapshot.hasWebAssembly, true);
assert.equal(heliumSandbox.__godottsxDouyinAdapterSnapshot.hasTTWebAssembly, true);
assert.equal(heliumSandbox.__godottsxDouyinAdapterSnapshot.wasmInstantiateMode, "path");
assert.equal(heliumSandbox.GameGlobal.__godottsxInstantiateWasm, heliumSandbox.__godottsxInstantiateWasm);
assert.equal(heliumSandbox.WebAssembly, heliumNativeWasm);
assert.equal(heliumSandbox.WebAssembly.Memory, heliumNativeWasm.Memory);
const heliumFetchRes = await heliumSandbox.fetch("godot/index.wasm");
assert.equal(heliumFetchRes.status, 200);
assert.equal(heliumReadFileCalls.length, 0, "Path-only wasm fetch must not invoke fsManager.readFile.");
let arrayBufferCalled = false;
await heliumSandbox.__godottsxInstantiateWasm(
  {
    url: "godot/index.wasm",
    arrayBuffer() {
      arrayBufferCalled = true;
      return Promise.reject(new Error("arrayBuffer must not be called in TTWebAssembly path mode."));
    },
  },
  { env: { tag: 1 } },
  () => {},
  "godot/index.wasm",
);
assert.equal(arrayBufferCalled, false);
assert.equal(heliumTtCalls.length, 1);
assert.equal(heliumTtCalls[0].pathSource, "godot/index.wasm.br");

// Case 2a: Relative './' path candidate succeeds when bare package path rejects.
const dotSlashRetryCalls = [];
const dotSlashLogs = [];
const dotSlashRetrySandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  __godottsxEmitRuntimeLog(level, source, detail) {
    dotSlashLogs.push({ level, source, detail });
  },
  WebAssembly: { instantiate() { throw new Error("Must use TTWebAssembly."); } },
  TTWebAssembly: {
    instantiate(pathSource, imports) {
      void imports;
      dotSlashRetryCalls.push(pathSource);
      if (pathSource === "godot/index.wasm.br") {
        return Promise.reject(new Error("readFile:fail no such file or directory"));
      }
      if (pathSource === "./godot/index.wasm.br") {
        return Promise.resolve({ instance: { ok: true }, module: {} });
      }
      return Promise.reject(new Error("Unexpected candidate: " + pathSource));
    },
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
dotSlashRetrySandbox.globalThis = dotSlashRetrySandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), dotSlashRetrySandbox);
await dotSlashRetrySandbox.__godottsxInstantiateWasm(null, { env: {} }, null, "godot/index.wasm");
assert.deepEqual(dotSlashRetryCalls, ["godot/index.wasm.br", "./godot/index.wasm.br"]);
const dotSlashPassedLog = dotSlashLogs.find(entry => entry.source === "webassembly-instantiate-passed");
assert.ok(dotSlashPassedLog);
assert.equal(dotSlashPassedLog.detail.pathSource, "./godot/index.wasm.br");

// Case 2b: Leading-slash path candidate retry when bare and './' package paths reject.
const retryCalls = [];
const retrySandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  WebAssembly: { instantiate() { throw new Error("Must use TTWebAssembly."); } },
  TTWebAssembly: {
    instantiate(pathSource, imports) {
      void imports;
      retryCalls.push(pathSource);
      if (pathSource === "godot/index.wasm.br" || pathSource === "./godot/index.wasm.br") {
        return Promise.reject(new Error("readFile:fail no such file or directory"));
      }
      if (pathSource === "/godot/index.wasm.br") {
        return Promise.resolve({ instance: { ok: true }, module: {} });
      }
      return Promise.reject(new Error("Unexpected candidate: " + pathSource));
    },
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
retrySandbox.globalThis = retrySandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), retrySandbox);
await retrySandbox.__godottsxInstantiateWasm(null, { env: {} }, null, "godot/index.wasm");
assert.deepEqual(retryCalls, ["godot/index.wasm.br", "./godot/index.wasm.br", "/godot/index.wasm.br"]);

// Case 2c: When all candidates reject, preserve primary candidate error, include diagnostics, and omit '/godot/index.wasm'.
const allFailCalls = [];
const allFailLogs = [];
const allFailTt = ttMock.createTtMock();
allFailTt.getSystemInfoSync = () => ({ platform: "android", SDKVersion: "3.14.1.0", version: "31.0.0", appName: "Douyin" });
const allFailBaseGetFs = allFailTt.getFileSystemManager.bind(allFailTt);
allFailTt.getFileSystemManager = () => {
  const mgr = allFailBaseGetFs();
  mgr.readdirSync = dirPath => {
    if (dirPath === "godot" || dirPath === "./godot") return ["index.js", "index.wasm.br"];
    return ["game.js", "godot"];
  };
  mgr.accessSync = targetPath => {
    if (targetPath === "./godot/index.wasm.br") return;
    throw new Error("accessSync:fail no such file " + targetPath);
  };
  return mgr;
};
const allFailSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  __godottsxEmitRuntimeLog(level, source, detail) {
    allFailLogs.push({ level, source, detail });
  },
  WebAssembly: { instantiate() { throw new Error("Must use TTWebAssembly."); } },
  TTWebAssembly: {
    instantiate(pathSource) {
      allFailCalls.push(pathSource);
      if (pathSource === "godot/index.wasm.br") {
        return Promise.reject(new Error("primary-br-reason"));
      }
      return Promise.reject(new Error("candidate-failed: " + pathSource));
    },
  },
  tt: allFailTt,
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
allFailSandbox.globalThis = allFailSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), allFailSandbox);
let allFailThrown = null;
try {
  await allFailSandbox.__godottsxInstantiateWasm(null, { env: {} }, null, "godot/index.wasm");
} catch (err) {
  allFailThrown = err;
}
assert.ok(allFailThrown && allFailThrown.name === "Error" && typeof allFailThrown.message === "string");
assert.deepEqual(allFailCalls, [
  "godot/index.wasm.br",
  "./godot/index.wasm.br",
  "/godot/index.wasm.br",
  "godot/index.wasm",
  "./godot/index.wasm",
]);
assert.equal(allFailCalls.includes("/godot/index.wasm"), false);
assert.match(allFailThrown.message, /godot\/index\.wasm\.br.*primary-br-reason/);
assert.equal(allFailThrown.attempts.length, 5);
const allFailedLog = allFailLogs.find(entry => entry.source === "douyin-wasm-instantiate-all-failed");
assert.ok(allFailedLog);
assert.equal(allFailedLog.level, "error");
assert.equal(allFailedLog.detail.attempts.length, 5);
assert.equal(allFailedLog.detail.diagnostics.sdkVersion, "3.14.1.0");
assert.deepEqual(allFailedLog.detail.diagnostics.fsProbe.dirs.godot, ["index.js", "index.wasm.br"]);
assert.equal(allFailedLog.detail.diagnostics.fsProbe.access["./godot/index.wasm.br"], "ok");

// Case 2d: Non-retryable WebAssembly.LinkError must stop immediately without fallback masking.
const linkErrCalls = [];
const originalLinkErr = new WebAssembly.LinkError("bad import");
const linkErrSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  WebAssembly,
  TTWebAssembly: {
    instantiate(pathSource) {
      linkErrCalls.push(pathSource);
      return Promise.reject(originalLinkErr);
    },
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
linkErrSandbox.globalThis = linkErrSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), linkErrSandbox);
let caughtLinkErr = null;
try {
  await linkErrSandbox.__godottsxInstantiateWasm(null, { env: {} }, null, "godot/index.wasm");
} catch (err) {
  caughtLinkErr = err;
}
assert.equal(caughtLinkErr, originalLinkErr);
assert.deepEqual(linkErrCalls, ["godot/index.wasm.br"]);

// Case 3: Explicit arraybuffer override forces WebAssembly.instantiate(buffer, imports) even with TTWebAssembly present.
const abCalls = [];
const abSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  __godottsxWasmInstantiateMode: "arraybuffer",
  WebAssembly: {
    instantiate(buf, imports) {
      abCalls.push({ isBuffer: buf instanceof ArrayBuffer, byteLength: buf.byteLength, imports });
      return Promise.resolve({ instance: { ok: true }, module: {} });
    },
  },
  TTWebAssembly: {
    instantiate() {
      throw new Error("TTWebAssembly path mode must not run under arraybuffer override.");
    },
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  __godottsxCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
  },
};
abSandbox.globalThis = abSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), abSandbox);
assert.equal(abSandbox.__godottsxDouyinAdapterSnapshot.wasmInstantiateMode, "arraybuffer");
await abSandbox.__godottsxInstantiateWasm(
  {
    url: "godot/index.wasm",
    arrayBuffer() {
      return Promise.resolve(new Uint8Array([0, 97, 115, 109]).buffer);
    },
  },
  { env: {} },
  () => {},
  "godot/index.wasm",
);
assert.equal(abCalls.length, 1);
assert.equal(abCalls[0].isBuffer, true);
assert.equal(abCalls[0].byteLength, 4);

const nativeFetchCalls = [];
const devtoolsSandbox = {
  console,
  require: requireWithSharedBinaryIo,
  setTimeout,
  clearTimeout,
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  fetch(url) {
    nativeFetchCalls.push(String(url));
    return Promise.resolve({
      ok: false,
      status: 404,
      url: String(url),
      arrayBuffer: () => Promise.resolve(new Uint8Array([9, 9, 9]).buffer),
    });
  },
};
devtoolsSandbox.globalThis = devtoolsSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), devtoolsSandbox);
const devtoolsFsManager = devtoolsSandbox.tt.getFileSystemManager();
const sideModuleBytes = new Uint8Array([5, 6, 7, 8]);
devtoolsFsManager.writeFileSync("godot/index.side.wasm", sideModuleBytes.buffer);
const sideModuleResponse = await devtoolsSandbox.fetch("godot/index.side.wasm");
assert.equal(sideModuleResponse.__godottsxMiniResponse, true);
assert.equal(sideModuleResponse.status, 200);
assert.deepEqual(Array.from(new Uint8Array(await sideModuleResponse.arrayBuffer())), Array.from(sideModuleBytes));
assert.deepEqual(nativeFetchCalls, []);

const fallbackSandbox = { console, require: requireWithSharedBinaryIo, setTimeout, clearTimeout, GameGlobal: {} };
fallbackSandbox.globalThis = fallbackSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), fallbackSandbox);
assert.equal(typeof fallbackSandbox.document.createElement("canvas").getContext, "function");
assert.equal(typeof fallbackSandbox.fetch, "function");

// Krypton real-device regression: native canvas.dispatchEvent/addEventListener must never recurse back into tt.onTouch*.
for (const freezeCanvasDispatch of [false, true]) {
  const nativeCanvasAdds = [];
  let nativeCanvasDispatchCalls = 0;
  const kryptonTt = ttMock.createTtMock();
  const baseCreateCanvas = kryptonTt.createCanvas.bind(kryptonTt);
  kryptonTt.createCanvas = function createKryptonCanvas() {
    const c = baseCreateCanvas();
    c.addEventListener = function nativeKryptonAdd(type, fn) {
      nativeCanvasAdds.push(type);
      void fn;
    };
    c.removeEventListener = function nativeKryptonRemove() {};
    const kryptonNativeDispatch = function nativeKryptonDispatch(ev) {
      nativeCanvasDispatchCalls += 1;
      const cbName = ev && ev.type ? ev.type : "touchstart";
      if (kryptonTt.__callbacks && typeof kryptonTt.__callbacks[cbName] === "function") {
        kryptonTt.__callbacks[cbName]({ touches: ev.touches || [], changedTouches: ev.changedTouches || [] });
      }
      return true;
    };
    if (freezeCanvasDispatch) {
      Object.defineProperty(c, "dispatchEvent", {
        value: kryptonNativeDispatch,
        writable: false,
        configurable: false,
        enumerable: true,
      });
    } else {
      c.dispatchEvent = kryptonNativeDispatch;
    }
    return c;
  };
  const kryptonSandbox = {
    console,
    require: requireWithSharedBinaryIo,
    setTimeout,
    clearTimeout,
    tt: kryptonTt,
    GameGlobal: {},
  };
  kryptonSandbox.globalThis = kryptonSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), kryptonSandbox);

  assert.equal("ontouchstart" in kryptonSandbox, true);
  assert.equal(typeof kryptonSandbox.TouchEvent, "function");
  assert.equal(kryptonSandbox.navigator.maxTouchPoints >= 1, true);

  const kCanvas = kryptonSandbox.__godottsxCreateCanvas("godot-canvas");
  const receivedCanvasTouches = [];
  let nestedTriggered = false;
  kCanvas.addEventListener("touchstart", function onKryptonTouchStart(ev) {
    receivedCanvasTouches.push({ type: ev.type, x: ev.changedTouches[0].x });
    if (!nestedTriggered && ev.type === "touchstart") {
      nestedTriggered = true;
      // Even if user/host code re-enters tt.__callbacks synchronously, depth guard must block infinite recursion.
      kryptonTt.__callbacks.touchstart({ touches: [{ identifier: 99, x: 99, y: 99 }], changedTouches: [{ identifier: 99, x: 99, y: 99 }] });
    }
  });
  kCanvas.addEventListener("touchmove", ev => receivedCanvasTouches.push({ type: ev.type, x: ev.changedTouches[0].x }));
  kCanvas.addEventListener("touchend", ev => receivedCanvasTouches.push({ type: ev.type, x: ev.changedTouches[0].x }));
  kCanvas.addEventListener("touchcancel", ev => receivedCanvasTouches.push({ type: ev.type, x: ev.changedTouches[0].x }));
  kCanvas.addEventListener("webglcontextlost", () => {});

  assert.deepEqual(nativeCanvasAdds, ["webglcontextlost"], "Touch listeners must not double-register on Krypton native addEventListener.");
  kryptonTt.__callbacks.touchstart({ touches: [{ identifier: 1, x: 10, y: 20 }], changedTouches: [{ identifier: 1, x: 10, y: 20 }] });
  kryptonTt.__callbacks.touchmove({ touches: [{ identifier: 1, x: 15, y: 25 }], changedTouches: [{ identifier: 1, x: 15, y: 25 }] });
  kryptonTt.__callbacks.touchend({ touches: [], changedTouches: [{ identifier: 1, x: 15, y: 25 }] });
  kryptonTt.__callbacks.touchcancel({ touches: [], changedTouches: [{ identifier: 2, x: 30, y: 40 }] });

  assert.equal(nativeCanvasDispatchCalls, 0, "Krypton native canvas.dispatchEvent must never be invoked by touch lifecycle.");
  assert.deepEqual(receivedCanvasTouches, [
    { type: "touchstart", x: 10 },
    { type: "touchmove", x: 15 },
    { type: "touchend", x: 15 },
    { type: "touchcancel", x: 30 },
  ]);
}

// Case 6: Multi-target DOM keyboard bridge (stub root.addEventListener + real DOM document + dedup + touchstart focus).
{
  const docListeners = Object.create(null);
  const rootStubAdds = [];
  let focusCalls = 0;
  const kbTt = ttMock.createTtMock();
  const baseCreateCanvas = kbTt.createCanvas.bind(kbTt);
  kbTt.createCanvas = function createFocusableCanvas() {
    const c = baseCreateCanvas();
    c.focus = function focus() { focusCalls += 1; };
    return c;
  };
  let onKeyDownCb = null;
  let onKeyUpCb = null;
  kbTt.onKeyDown = function onKeyDown(cb) { onKeyDownCb = cb; };
  kbTt.onKeyUp = function onKeyUp(cb) { onKeyUpCb = cb; };
  const realDomDocument = {
    body: { children: [], appendChild(child) { this.children.push(child); return child; } },
    head: { appendChild(child) { return child; } },
    addEventListener(type, fn) {
      (docListeners[type] || (docListeners[type] = [])).push(fn);
    },
    removeEventListener(type, fn) {
      docListeners[type] = (docListeners[type] || []).filter(item => item !== fn);
    },
  };
  const kbSandbox = {
    console,
    require: requireWithSharedBinaryIo,
    setTimeout,
    clearTimeout,
    tt: kbTt,
    GameGlobal: {},
    document: realDomDocument,
    addEventListener(type) {
      rootStubAdds.push(type);
    },
    removeEventListener() {},
  };
  kbSandbox.globalThis = kbSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), kbSandbox);

  assert.equal(kbSandbox.__godottsxDouyinAdapterSnapshot.hasKeyboardLifecycle, true);
  assert.ok(kbSandbox.__godottsxDouyinAdapterSnapshot.keyboardBridgeTargetCount >= 2, "Must bridge both root and document native targets.");
  assert.ok(rootStubAdds.includes("keydown"), "Root native target must register keydown.");
  assert.ok(Array.isArray(docListeners.keydown) && docListeners.keydown.length >= 1, "Document native target must also register keydown when root has a stub addEventListener.");

  const kbCanvas = kbSandbox.__godottsxCreateCanvas("godot-canvas");
  const canvasKeys = [];
  kbCanvas.addEventListener("keydown", ev => canvasKeys.push({ type: ev.type, code: ev.code, key: ev.key, repeat: ev.repeat }));
  kbCanvas.addEventListener("keyup", ev => canvasKeys.push({ type: ev.type, code: ev.code, key: ev.key }));

  // Touchstart must focus the canvas so simulator webview/iframe captures keyboard focus.
  kbTt.__callbacks.touchstart({ touches: [{ identifier: 1, x: 50, y: 50 }], changedTouches: [{ identifier: 1, x: 50, y: 50 }] });
  assert.equal(focusCalls, 1, "touchstart must invoke canvas.focus().");

  // Native DOM keydown arriving only on document (even if root's addEventListener was a no-op stub) must reach Godot canvas.
  const domKeyDown = { type: "keydown", code: "KeyW", key: "w", target: realDomDocument.body, preventDefault() {} };
  for (const fn of docListeners.keydown) fn(domKeyDown);
  // Re-delivering the exact same DOM event object must be deduplicated cleanly.
  for (const fn of docListeners.keydown) fn(domKeyDown);
  const domKeyUp = { type: "keyup", code: "KeyW", key: "w", target: realDomDocument.body, preventDefault() {} };
  for (const fn of docListeners.keyup) fn(domKeyUp);

  // tt.onKeyDown / tt.onKeyUp must also bridge to canvas, and blur must release held keys.
  assert.equal(typeof onKeyDownCb, "function");
  assert.equal(typeof onKeyUpCb, "function");
  onKeyDownCb({ code: "Space", key: " " });
  for (const fn of docListeners.blur || []) fn();

  assert.deepEqual(canvasKeys, [
    { type: "keydown", code: "KeyW", key: "w", repeat: false },
    { type: "keyup", code: "KeyW", key: "w" },
    { type: "keydown", code: "Space", key: " ", repeat: false },
    { type: "keyup", code: "Space", key: " " },
  ]);

  // Case 6b: Canvas hosted in a different frame (canvas.ownerDocument.defaultView / parent).
  const ownerWinListeners = Object.create(null);
  const ownerWin = {
    addEventListener(type, fn) {
      (ownerWinListeners[type] || (ownerWinListeners[type] = [])).push(fn);
    },
  };
  const ownerDoc = {
    defaultView: ownerWin,
    addEventListener() {},
  };
  const mfTt = ttMock.createTtMock();
  const mfBaseCanvas = mfTt.createCanvas.bind(mfTt);
  mfTt.createCanvas = function createCrossFrameCanvas() {
    const c = mfBaseCanvas();
    c.ownerDocument = ownerDoc;
    return c;
  };
  const mfSandbox = {
    console,
    require: requireWithSharedBinaryIo,
    setTimeout,
    clearTimeout,
    tt: mfTt,
    GameGlobal: {},
  };
  mfSandbox.globalThis = mfSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), mfSandbox);
  const mfCanvas = mfSandbox.__godottsxCreateCanvas("godot-canvas");
  const mfKeys = [];
  mfCanvas.addEventListener("keydown", ev => mfKeys.push({ type: ev.type, code: ev.code }));
  mfCanvas.addEventListener("keyup", ev => mfKeys.push({ type: ev.type, code: ev.code }));
  assert.ok(Array.isArray(ownerWinListeners.keydown) && ownerWinListeners.keydown.length >= 1, "Canvas ownerDocument.defaultView must receive keydown bridge.");
  for (const fn of ownerWinListeners.keydown) fn({ type: "keydown", code: "KeyD", key: "d", target: {} });
  for (const fn of ownerWinListeners.keyup) fn({ type: "keyup", code: "KeyD", key: "d", target: {} });
  assert.deepEqual(mfKeys, [
    { type: "keydown", code: "KeyD" },
    { type: "keyup", code: "KeyD" },
  ]);
}

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "game.js"), "utf8"), sandbox);
assert.equal(sandbox.__godottsxDouyinBooted, true);
assert.deepEqual(Object.keys(sandbox.__godottsxDouyinRuntimeRegistry), []);

const source = fs.readFileSync(path.join(hostDir, "game.js"), "utf8");
assert.doesNotMatch(source, /shoot_ball|record_prescore|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);
const adapterSource = fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8");
assert.doesNotMatch(adapterSource, /minigame_input|__godottsxMiniGameInputDispatch/);
assert.doesNotMatch(adapterSource, /dispatchGodotJsBehaviourTouchEvent|shootBall|spawnBall|probe-ts-action/);

console.log("Douyin host regression passed.");
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  context.module = { exports: {} };
  context.exports = context.module.exports;
  new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
  return context.module.exports;
}
