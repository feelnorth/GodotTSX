const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const adapterPath = path.join(root, "wechat-host", "wechat-godot-adapter.js");
const sharedBinaryIo = require("../mini-game-host/shared-sdk/minigame-binary-io.js");
const adapterSource = fs.readFileSync(adapterPath, "utf8");
const wasmBytes = createMinimalDylinkWasmBytes().buffer;
const compressedWasmBytes = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 0]).buffer;
const genericBytes = Uint8Array.from([1, 2, 3, 4]).buffer;
const instantiateSources = [];
const writtenFiles = {};

const pathOnlyWebAssembly = {
  instantiate(wasmSource) {
    instantiateSources.push(wasmSource);
    if (String(wasmSource).includes("fail.wasm")) {
      return Promise.reject(new Error("CompileError: WebAssembly.instantiate(): expected table index 0, found 0"));
    }
    if (typeof wasmSource !== "string" || !/\.wasm(?:\.br)?$/i.test(wasmSource)) {
      return Promise.reject(new Error("WXWebAssembly.instantiate: only support file type .wasm or .wasm.br"));
    }
    return Promise.resolve({ instance: { ok: true }, module: new Uint8Array([1, 2, 3, 4]) });
  },
  compile() {
    return Promise.resolve({});
  },
  validate() {
    return true;
  },
};

const wxCallbacks = {};
const sandbox = {
  require(request) {
    if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
      return sharedBinaryIo;
    }
    throw new Error(`Unexpected require in wasm diagnostics sandbox: ${request}`);
  },
  console: {
    debug() {},
    error() {},
    info() {},
    log() {},
    warn() {},
  },
  setTimeout,
  clearTimeout,
  Math,
  Date,
  Promise,
  ArrayBuffer,
  Uint8Array,
  WeakMap,
  WeakSet,
  Symbol,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  TypeError,
  WebAssembly: pathOnlyWebAssembly,
  WXWebAssembly: pathOnlyWebAssembly,
  Headers: function NativeHeaders() {},
  ReadableStream: function NativeReadableStream() {},
  Response: function NativeResponse() {},
  fetch() {
    return Promise.reject(new Error("native fetch should be replaced"));
  },
  wx: {
    env: {
      USER_DATA_PATH: "wxfile://usr",
    },
    getSystemInfoSync() {
      return {
        pixelRatio: 2,
        screenWidth: 750,
        screenHeight: 1334,
        windowWidth: 375,
        windowHeight: 667,
        language: "zh_CN",
        platform: "devtools",
      };
    },
    createCanvas() {
      return {
        getContext(type) {
          return type === "webgl2" ? { type } : null;
        },
      };
    },
    getFileSystemManager() {
      return {
        readFile(options) {
          const filePath = String(options.filePath || "");
          options.success({
            data: /\.wasm\.br$/i.test(filePath)
              ? compressedWasmBytes
              : /\.wasm$/i.test(filePath)
                ? wasmBytes
                : genericBytes,
          });
        },
        mkdirSync() {},
        writeFileSync(filePath, data) {
          writtenFiles[filePath] = data;
        },
      };
    },
    request(options) {
      if (String(options.url).includes("/runtime-log")) {
        options.success({ statusCode: 200, data: genericBytes });
        return {};
      }
      options.success({ statusCode: 200, data: genericBytes });
      return {};
    },
    onUnhandledRejection(handler) {
      wxCallbacks.unhandledRejection = handler;
    },
    onError(handler) {
      wxCallbacks.error = handler;
    },
    onTouchStart(handler) {
      wxCallbacks.touchstart = handler;
    },
    onTouchMove(handler) {
      wxCallbacks.touchmove = handler;
    },
    onTouchEnd(handler) {
      wxCallbacks.touchend = handler;
    },
    onTouchCancel(handler) {
      wxCallbacks.touchcancel = handler;
    },
    onShow(handler) {
      wxCallbacks.show = handler;
    },
    onHide(handler) {
      wxCallbacks.hide = handler;
    },
    onWindowResize(handler) {
      wxCallbacks.resize = handler;
    },
  },
  __jsbradgeCompressedGodotWasmAssets: {
    "godot/index.wasm": "godot/index.wasm.br",
    "godot/fail.wasm": "godot/fail.wasm.br",
  },
  __jsbradgeWasmInstantiateMode: "path",
  __jsbradgeRuntimeLogSession: "diagnostics",
};

sandbox.globalThis = sandbox;

vm.runInNewContext(adapterSource, sandbox, { filename: adapterPath });

async function main() {
  const response = await sandbox.fetch("godot/index.wasm");
  const buffer = await response.arrayBuffer();
  assertDylinkSectionFirst(buffer, "package-local .wasm fetch should expose uncompressed dylink metadata bytes.");

  await sandbox.WebAssembly.instantiate(buffer, {});
  assert.strictEqual(instantiateSources.at(-1), "godot/index.wasm.br");
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-started" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/index.wasm" &&
        entry.detail.pathSource === "godot/index.wasm.br",
    ),
    "WXWebAssembly path instantiation should log wasmUrl and pathSource before compiling.",
  );
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-passed" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/index.wasm" &&
        entry.detail.pathSource === "godot/index.wasm.br",
    ),
    "WXWebAssembly path instantiation should log wasmUrl and pathSource after compiling.",
  );

  const compressedResponse = await sandbox.fetch("godot/index.wasm.br");
  const compressedBuffer = await compressedResponse.arrayBuffer();
  assertDylinkSectionFirst(
    compressedBuffer,
    "package-local .wasm.br fetch should expose uncompressed dylink metadata bytes before WXWebAssembly path instantiation.",
  );
  await sandbox.WebAssembly.instantiate(new Uint8Array(compressedBuffer), {});
  assert.strictEqual(instantiateSources.at(-1), "godot/index.wasm.br");

  const failingResponse = await sandbox.fetch("godot/fail.wasm");
  const failingBuffer = await failingResponse.arrayBuffer();
  await assert.rejects(() => sandbox.WebAssembly.instantiate(failingBuffer, {}), /expected table index 0/);
  assert.ok(
    sandbox.__jsbradgeRuntimeLogs.some(
      entry =>
        entry &&
        entry.source === "webassembly-instantiate-failed" &&
        entry.detail &&
        entry.detail.wasmUrl === "godot/fail.wasm" &&
        entry.detail.pathSource === "godot/fail.wasm.br" &&
        entry.detail.error &&
        /expected table index 0/.test(String(entry.detail.error.message || "")),
    ),
    "WXWebAssembly compile failures should log wasmUrl, pathSource, and error details.",
  );

  assert.ok(
    writtenFiles["wxfile://usr/jsbradge-runtime-log-diagnostics.json"],
    "instantiation diagnostics should be persisted for DevTools inspection.",
  );
}

function createMinimalDylinkWasmBytes() {
  return Uint8Array.from([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    0x00,
    0x0f,
    0x08,
    0x64,
    0x79,
    0x6c,
    0x69,
    0x6e,
    0x6b,
    0x2e,
    0x30,
    0x01,
    0x04,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
}

function assertDylinkSectionFirst(buffer, message) {
  const bytes = new Uint8Array(buffer);
  assert.deepStrictEqual(Array.from(bytes.slice(0, 8)), [0, 97, 115, 109, 1, 0, 0, 0], message);
  assert.strictEqual(bytes[8], 0, message);
  assert.strictEqual(bytes[10], 8, message);
  assert.strictEqual(Buffer.from(bytes.slice(11, 19)).toString("utf8"), "dylink.0", message);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
