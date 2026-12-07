#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { patchGodotRuntimeJs } = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");

const root = path.resolve(__dirname, "..");
const webRoot = path.join(root, "godot-js-bridge-demo", "build", "web");
const sideModulePath = path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web", "release", "godottsx_runtime.wasm");
const chromePath = resolveChrome();
const strToVarUtilityId = resolveRegisteredUtilityId("str_to_var");
const isStaticSingleWasm = !fs.existsSync(path.join(webRoot, "index.side.wasm"));

const requiredFiles = isStaticSingleWasm
  ? ["index.js", "index.wasm", "index.pck"].map(name => path.join(webRoot, name))
  : ["index.js", "index.wasm", "index.side.wasm", "index.pck"].map(name => path.join(webRoot, name)).concat(sideModulePath);
for (const filePath of requiredFiles) {
  assert.ok(fs.existsSync(filePath), `真实 WASM session 缺少编译产物：${filePath}`);
}

main().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});

async function main() {
  const runtimeSource = patchGodotRuntimeJs(fs.readFileSync(path.join(webRoot, "index.js"), "utf8"));
  const sdkSource = createBrowserSdkSource();
  const html = createTestHtml(strToVarUtilityId);
  const requests = [];
  const server = http.createServer((request, response) => {
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    requests.push(pathname);
    if (pathname === "/") return send(response, 200, "text/html; charset=utf-8", html);
    if (pathname === "/index.js") return send(response, 200, "text/javascript; charset=utf-8", runtimeSource);
    if (pathname === "/sdk.js") return send(response, 200, "text/javascript; charset=utf-8", sdkSource);
    if (pathname === "/godottsx_runtime.wasm") return sendFile(response, sideModulePath);
    const target = path.resolve(webRoot, pathname.replace(/^\/+/, ""));
    if (target.startsWith(`${webRoot}${path.sep}`) && fs.existsSync(target) && fs.statSync(target).isFile()) return sendFile(response, target);
    return send(response, 404, "text/plain; charset=utf-8", "not found");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-task6-wasm-session-"));
  try {
    const result = await runChromeSession([
      "--headless=new",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
      "--ignore-gpu-blocklist",
      "--run-all-compositor-stages-before-draw",
      `--user-data-dir=${profileDir}`,
      "--remote-debugging-port=0",
      `http://127.0.0.1:${server.address().port}/`,
    ], profileDir);
    assert.equal(result.status, "passed", `${result.text}\n请求：${requests.join(", ")}\n${trim(result.stderr)}`);
    const report = JSON.parse(result.text);
    assert.equal(report.runtimeId > 0, true);
    assert.equal(report.packedKinds, 10);
    assert.equal(report.continuationPayloadBytes, 80 * 1024);
    assert.equal(report.failedBatchZeroSideEffect, true);
    assert.equal(report.queueFullZeroSideEffect, true);
    assert.equal(report.arrayDictionaryAtomic, true);
    assert.equal(report.encoderHandleRollback, true);
    assert.equal(report.nestedArrayAlias, true);
    assert.equal(report.nestedDictionaryAlias, true);
    assert.equal(report.dualHandleAlias, true);
    assert.equal(report.cyclicArrayAlias, true);
    assert.equal(report.cyclicDictionaryAlias, true);
    console.log("真实 Web/WASM Typed ABI v2 session 集成回归通过。");
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const resolvedTemp = path.resolve(profileDir);
    assert.equal(resolvedTemp.startsWith(path.resolve(os.tmpdir())), true, "Chrome 临时目录必须位于系统 temp。");
    fs.rmSync(resolvedTemp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function createBrowserSdkSource() {
  const sdk = fs.readFileSync(path.join(root, "mini-game-host", "shared-sdk", "godot-typed-abi.js"), "utf8");
  const manifests = {
    "./generated/godot-typed-object-model.manifest.json": JSON.parse(fs.readFileSync(path.join(root, "mini-game-host", "shared-sdk", "generated", "godot-typed-object-model.manifest.json"), "utf8")),
    "./generated/godot-full-api-abi.manifest.json": JSON.parse(fs.readFileSync(path.join(root, "mini-game-host", "shared-sdk", "generated", "godot-full-api-abi.manifest.json"), "utf8")),
  };
  return `(function installTask6Sdk(root) {
    "use strict";
    var module = { exports: {} };
    var exports = module.exports;
    var manifests = ${JSON.stringify(manifests)};
    function require(id) {
      if (!Object.prototype.hasOwnProperty.call(manifests, id)) throw new Error("Unsupported browser require: " + id);
      return manifests[id];
    }
    (function executeSdk(module, exports, require) {
${sdk}
    })(module, exports, require);
    root.__task6TypedAbiSdk = module.exports;
  })(globalThis);`;
}

function createTestHtml(strToVarUtilityId) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Task 6 WASM session</title></head>
<body><canvas id="canvas" width="640" height="360"></canvas><pre id="result" data-status="running">running</pre>
<script>(function () { window.GameGlobal = window; var output = document.getElementById("result"); function fail(event) { output.dataset.status = "failed"; output.textContent = String(event.reason && event.reason.stack || event.error && event.error.stack || event.message || event); } window.addEventListener("error", fail); window.addEventListener("unhandledrejection", fail); })();</script>
<script src="/index.js"></script><script src="/sdk.js"></script><script>
(function runTask6WasmSession() {
  "use strict";
  var STR_TO_VAR_UTILITY_ID = ${JSON.stringify(strToVarUtilityId)};
  var output = document.getElementById("result");
  var config = {
    args: [], canvas: document.getElementById("canvas"), canvasResizePolicy: 0,
    executable: "index", mainPack: "index.pck",
    staticSingleWasm: ${JSON.stringify(isStaticSingleWasm)},
    hasSideWasm: ${JSON.stringify(!isStaticSingleWasm)},
    dynamicLibraries: ${isStaticSingleWasm ? "[]" : '["index.side.wasm", "godottsx_runtime.wasm"]'},
    fileSizes: { "index.pck": 27028320, "index.wasm": 1508661 },
    gdextensionLibs: ${isStaticSingleWasm ? "[]" : '["godottsx_runtime.wasm"]'}, focusCanvas: false,
    onPrint: function (message) { (globalThis.__task6GodotLogs || (globalThis.__task6GodotLogs = [])).push("OUT " + message); },
    onPrintError: function (message) { (globalThis.__task6GodotLogs || (globalThis.__task6GodotLogs = [])).push("ERR " + message); }
  };
  var engine = new window.Engine(config);
  engine.startGame({ canvas: config.canvas })
    .then(waitForBridge).then(runAssertions).then(function (report) {
      output.dataset.status = "passed";
      output.textContent = JSON.stringify(report);
    }).catch(function (error) {
      output.dataset.status = "failed";
      output.textContent = String(error && error.stack || error);
    });

  function waitForBridge() {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      (function poll() {
        try {
          var mainModule = engine.module || globalThis.__godottsxGodotModule;
          var registry = mainModule && mainModule.__godottsxDynamicLibraryExports;
          var staticExports = mainModule && (mainModule.__godottsxStaticWasmExports || mainModule.wasmExports);
          var side = (registry && (registry["godottsx_runtime.wasm"] || registry["godot/godottsx_runtime.wasm"])) || staticExports;
          var runtimeId = side && typeof side.godottsx_typed_abi_runtime_id === "function" ? Number(side.godottsx_typed_abi_runtime_id()) >>> 0 : 0;
          if (mainModule && side && runtimeId > 0) {
            var module = Object.assign(Object.create(null), side);
            module.runtimeId = runtimeId;
            module.mainModule = mainModule;
            var heap = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
            module.wasmMemory = [mainModule.wasmMemory, mainModule.memory, mainModule.asm && mainModule.asm.memory, side.memory, heap && heap.buffer]
              .find(function (candidate) { return candidate instanceof WebAssembly.Memory || candidate instanceof ArrayBuffer; });
            Object.defineProperty(module, "HEAPU8", {
              configurable: true,
              enumerable: true,
              get: function () {
                var liveHeap = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
                return liveHeap ? new Uint8Array(liveHeap.buffer) : undefined;
              }
            });
            module._malloc = side.godottsx_typed_abi_alloc;
            module._free = side.godottsx_typed_abi_free;
            if (!module.wasmMemory) {
              reject(new Error("Godot main module 未暴露共享线性内存：" + JSON.stringify(Object.keys(mainModule).filter(function (key) { return /heap|memory|wasm/i.test(key); }))));
              return;
            }
            resolve({ mainModule: mainModule, side: side, module: module, runtimeId: runtimeId });
            return;
          }
        } catch (error) {}
        if (Date.now() - started > 45000) {
          var main = engine.module || globalThis.__godottsxGodotModule;
          var exportsByLibrary = main && main.__godottsxDynamicLibraryExports;
          return reject(new Error("真实 Godot Web session 未暴露已注册的 Typed ABI v2 runtime：" + JSON.stringify({
            hasMainModule: Boolean(main),
            dynamicLibraries: exportsByLibrary ? Object.keys(exportsByLibrary) : [],
            memoryKeys: main ? Object.keys(main).filter(function (key) { return /heap|memory|wasm/i.test(key); }) : [],
            godotLogs: (globalThis.__task6GodotLogs || []).slice(-40)
          })));
        }
        setTimeout(poll, 50);
      })();
    });
  }

  function runAssertions(native) {
    var sdk = globalThis.__task6TypedAbiSdk;
    var bridge = sdk.createTypedAbiBridge({ module: native.module, typedObjectModel: { classes: {} } });
    var cases = [
      [37, new Uint8Array([1]), 255],
      [38, new Int32Array([-2]), 2147483647],
      [39, new BigInt64Array([9007199254740993n]), -9007199254740993n],
      [40, new Float32Array([1.25]), 2.5],
      [41, new Float64Array([1.5]), 3.25],
      [42, ["初始"], "替换"],
      [43, [{ x: 1, y: 2 }], { x: 3, y: 4 }],
      [44, [{ x: 1, y: 2, z: 3 }], { x: 4, y: 5, z: 6 }],
      [45, [{ r: 0.25, g: 0.5, b: 0.75, a: 1 }], { r: 1, g: 0.75, b: 0.5, a: 0.25 }],
      [46, [{ x: 1, y: 2, z: 3, w: 4 }], { x: 5, y: 6, z: 7, w: 8 }]
    ];
    cases.forEach(function (item) {
      var kind = item[0];
      var packed = bridge.createPackedArray(item[1], kind);
      assertValue(packed.length === 1, "Packed kind " + kind + " create/size 失败。");
      var initial = packed.get(0);
      packed.set(0, item[2]);
      equalValue(packed.get(0), item[2], "Packed kind " + kind + " set/get 失败。");
      packed.push(initial);
      assertValue(packed.length === 2, "Packed kind " + kind + " push 失败。");
      var duplicate = packed.duplicate();
      assertValue(duplicate.length === 2, "Packed kind " + kind + " duplicate 失败。");
      packed.clear();
      assertValue(packed.length === 0, "Packed kind " + kind + " clear 失败。");
      packed.dispose();
      duplicate.dispose();
    });

    var bounds = bridge.createPackedArray(new Int32Array([7]), 38);
    assertValue(bounds.handle === undefined && !Object.getOwnPropertyNames(bounds).includes("handle"), "Packed wrapper 泄漏 handle。");
    expectFailure(function () { bounds.get(99); }, "越界必须 fail-closed。");
    expectFailure(function () {
      bridge.containerRead({ runtimeId: native.runtimeId, slot: 0xffffffff, generation: 1, kind: 4 }, sdk.CONTAINER_OPERATION.SIZE, undefined, 38);
    }, "错误 handle 必须 fail-closed。");
    bounds.dispose();
    expectFailure(function () { bridge.containerRead(bounds, sdk.CONTAINER_OPERATION.SIZE, undefined, 38); }, "错误 generation 必须 fail-closed。");

    var int64 = bridge.createPackedArray(new BigInt64Array([9007199254740993n]), 39);
    expectFailure(function () { bridge.containerWrite(int64, sdk.CONTAINER_OPERATION.SET_INDEX, 0, 5, 38); }, "错误 wire kind 必须在 mutation 前拒绝。");
    assertValue(int64.get(0) === 9007199254740993n, "错误 wire kind 改写了 Int64 cell。");
    int64.dispose();

    var payload = "x".repeat(80 * 1024);
    var continuation = bridge.createPackedArray([payload], 42);
    var continuationResults = bridge.containerBatchWrite([
      { container: continuation, packedWireKind: 42, operation: sdk.CONTAINER_OPERATION.PUSH, value: "side-effect" },
      { container: continuation, packedWireKind: 42, operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 }
    ]);
    assertValue(continuationResults[0] === 2 && continuationResults[1] === payload && continuation.length === 2,
      "80 KiB continuation 未保持单次副作用。");

    var atomic = bridge.createPackedArray(new Int32Array([7]), 38);
    var releaseVictim = bridge.createPackedArray(new Int32Array([11]), 38);
    var reusable = atomic.duplicate();
    reusable.dispose();
    expectFailure(function () {
      bridge.containerBatchWrite([
        { operation: sdk.CONTAINER_OPERATION.CREATE_PACKED, packedWireKind: 38, value: new Int32Array([1]) },
        { container: atomic, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.DUPLICATE },
        { container: atomic, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.SET_INDEX, key: 0, value: 8 },
        { container: atomic, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.PUSH, value: 9 },
        { container: atomic, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.CLEAR },
        { container: releaseVictim, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.RELEASE },
        { container: atomic, packedWireKind: 38, operation: sdk.CONTAINER_OPERATION.SET_INDEX, key: 99, value: 1 }
      ]);
    }, "失败批次必须整体回滚。");
    assertValue(atomic.length === 1 && atomic.get(0) === 7, "失败批次留下 set/push/clear 副作用。");
    assertValue(releaseVictim.length === 1, "失败批次留下 release 副作用。");
    var afterRollback = bridge.createPackedArray(new Int32Array([2]), 38);
    assertValue(afterRollback.length === 1 && afterRollback.get(0) === 2 && afterRollback.handle === undefined,
      "失败批次后的新 wrapper 状态或私有性错误。");

    var pending = [];
    var queueContainerRaw = rawStrToVar(native, STR_TO_VAR_UTILITY_ID, JSON.stringify([payload]));
    var queueContainer = wrapRawContainer(bridge, sdk, queueContainerRaw);
    for (var index = 0; index < 8; index += 1) {
      var staged = rawContainerBatch(native, sdk, queueContainerRaw, [{ operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 }], false);
      assertValue(staged.status === -10 && staged.continuationId > 0, "未能预填 continuation 响应队列。");
      pending.push(staged.continuationId);
    }
    var queueFull = rawContainerBatch(native, sdk, queueContainerRaw, [
      { operation: sdk.CONTAINER_OPERATION.SET_INDEX, key: 0, value: "changed" },
      { operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 }
    ], true);
    assertValue(queueFull.status !== 0 && queueFull.status !== -10, "响应队列满时批次必须失败。");
    pending.forEach(function (continuationId) {
      assertValue(Number(native.side.godottsx_typed_abi_discard_v2(native.runtimeId, continuationId)) === 0, "清理 continuation 失败。");
    });
    assertValue(queueContainer.get(0) === payload, "响应队列满后留下 mutation 副作用。");

    var array = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[1, 2, 3]"));
    var invalidArray = array.duplicate();
    invalidArray.dispose();
    expectFailure(function () {
      bridge.containerBatchWrite([
        { container: array, operation: sdk.CONTAINER_OPERATION.SET_INDEX, key: 0, value: 9 },
        { container: array, operation: sdk.CONTAINER_OPERATION.PUSH, value: 4 },
        { container: array, operation: sdk.CONTAINER_OPERATION.ERASE, value: 2 },
        { container: invalidArray, operation: sdk.CONTAINER_OPERATION.SIZE }
      ]);
    }, "普通 Array 后续越界时整个 mutation batch 必须失败。");
    var arrayAtomic =
      bridge.containerRead(array, sdk.CONTAINER_OPERATION.SIZE) === 3 &&
      bridge.containerRead(array, sdk.CONTAINER_OPERATION.GET_INDEX, 0) === 1 &&
      bridge.containerRead(array, sdk.CONTAINER_OPERATION.GET_INDEX, 1) === 2 &&
      bridge.containerRead(array, sdk.CONTAINER_OPERATION.GET_INDEX, 2) === 3;

    var dictionary = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, '{"a": 1, "b": 2}'));
    var invalidDictionary = dictionary.duplicate();
    invalidDictionary.dispose();
    expectFailure(function () {
      bridge.containerBatchWrite([
        { container: dictionary, operation: sdk.CONTAINER_OPERATION.SET_KEY, key: "a", value: 9 },
        { container: dictionary, operation: sdk.CONTAINER_OPERATION.ERASE, key: "b" },
        { container: invalidDictionary, operation: sdk.CONTAINER_OPERATION.SIZE }
      ]);
    }, "普通 Dictionary 后续错误 handle 时整个 mutation batch 必须失败。");
    var dictionaryAtomic =
      bridge.containerRead(dictionary, sdk.CONTAINER_OPERATION.SIZE) === 2 &&
      bridge.containerRead(dictionary, sdk.CONTAINER_OPERATION.GET_KEY, "a") === 1 &&
      bridge.containerRead(dictionary, sdk.CONTAINER_OPERATION.GET_KEY, "b") === 2;

    array.dispose();
    dictionary.dispose();
    var largeArrayRaw = rawStrToVar(native, STR_TO_VAR_UTILITY_ID, JSON.stringify([payload]));
    var largeArray = wrapRawContainer(bridge, sdk, largeArrayRaw);
    var reusableArrayRaw = rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[99]");
    var reusableArray = wrapRawContainer(bridge, sdk, reusableArrayRaw);
    var encoderReusableHandle = Object.assign({}, reusableArrayRaw.internalHandle);
    reusableArray.dispose();
    var encoderPending = [];
    for (var encoderIndex = 0; encoderIndex < 8; encoderIndex += 1) {
      var encoderStaged = rawContainerBatch(native, sdk, largeArrayRaw, [
        { operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 }
      ], false);
      assertValue(encoderStaged.status === -10 && encoderStaged.continuationId > 0, "encoder 回滚测试未填满 continuation 队列。");
      encoderPending.push(encoderStaged.continuationId);
    }
    var encoderQueueFull = rawContainerBatch(native, sdk, largeArrayRaw, [
      { operation: sdk.CONTAINER_OPERATION.DUPLICATE },
      { operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 }
    ], false);
    assertValue(encoderQueueFull.status !== 0 && encoderQueueFull.status !== -10, "返回容器 handle 后的响应预留必须因队列满失败。");
    encoderPending.forEach(function (continuationId) {
      assertValue(Number(native.side.godottsx_typed_abi_discard_v2(native.runtimeId, continuationId)) === 0, "清理 encoder continuation 失败。");
    });
    var leakedEncoderHandle = {
      runtimeId: native.runtimeId,
      slot: encoderReusableHandle.slot,
      generation: encoderReusableHandle.generation === 0xffffffff ? 1 : encoderReusableHandle.generation + 1,
      kind: 2
    };
    var leakedEncoderHandleRejected = false;
    try {
      bridge.containerRead({}, sdk.CONTAINER_OPERATION.SIZE);
    } catch (error) {
      leakedEncoderHandleRejected = true;
    }
    var afterEncoderRollbackRaw = rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[100]");
    var afterEncoderRollback = wrapRawContainer(bridge, sdk, afterEncoderRollbackRaw);
    var encoderHandleRollback =
      leakedEncoderHandleRejected &&
      afterEncoderRollbackRaw.internalHandle.slot === encoderReusableHandle.slot;
    assertValue(
      bridge.containerRead(largeArray, sdk.CONTAINER_OPERATION.SIZE) === 1 &&
      bridge.containerRead(largeArray, sdk.CONTAINER_OPERATION.GET_INDEX, 0) === payload,
      "encoder 响应预留失败改变了源 Array。"
    );

    var nestedArrayParent = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[[1]]"));
    var nestedArrayChild = bridge.containerRead(nestedArrayParent, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    nestedArrayChild.set(0, 9);
    var nestedArrayObserved = bridge.containerRead(nestedArrayParent, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    var nestedArrayAlias = nestedArrayObserved.get(0) === 9;

    var nestedDictionaryParent = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, '{"child": {"value": 1}}'));
    var nestedDictionaryChild = bridge.containerRead(
      nestedDictionaryParent,
      sdk.CONTAINER_OPERATION.GET_KEY,
      "child"
    );
    nestedDictionaryChild.set("value", 9);
    var nestedDictionaryObserved = bridge.containerRead(
      nestedDictionaryParent,
      sdk.CONTAINER_OPERATION.GET_KEY,
      "child"
    );
    var nestedDictionaryAlias = nestedDictionaryObserved.get("value") === 9;

    var dualHandleParent = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[[1]]"));
    var dualHandleLeft = bridge.containerRead(dualHandleParent, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    var dualHandleRight = bridge.containerRead(dualHandleParent, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    bridge.containerBatchWrite([
      { container: dualHandleLeft, operation: sdk.CONTAINER_OPERATION.SET_INDEX, key: 0, value: 9 },
      { container: dualHandleRight, operation: sdk.CONTAINER_OPERATION.PUSH, value: 2 }
    ]);
    var dualHandleObserved = bridge.containerRead(dualHandleParent, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    var dualHandleAlias =
      dualHandleLeft.length === 2 && dualHandleLeft.get(0) === 9 && dualHandleLeft.get(1) === 2 &&
      dualHandleRight.length === 2 && dualHandleRight.get(0) === 9 && dualHandleRight.get(1) === 2 &&
      dualHandleObserved.length === 2 && dualHandleObserved.get(0) === 9 && dualHandleObserved.get(1) === 2;

    var cyclicArray = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, "[null]"));
    bridge.containerWrite(
      cyclicArray,
      sdk.CONTAINER_OPERATION.SET_INDEX,
      0,
      cyclicArray
    );
    var cyclicArraySelf = bridge.containerRead(cyclicArray, sdk.CONTAINER_OPERATION.GET_INDEX, 0);
    cyclicArraySelf.push(7);
    var cyclicArrayAlias =
      bridge.containerRead(cyclicArray, sdk.CONTAINER_OPERATION.SIZE) === 2 &&
      bridge.containerRead(cyclicArray, sdk.CONTAINER_OPERATION.GET_INDEX, 1) === 7;

    var cyclicDictionary = wrapRawContainer(bridge, sdk, rawStrToVar(native, STR_TO_VAR_UTILITY_ID, '{"self": null}'));
    bridge.containerWrite(
      cyclicDictionary,
      sdk.CONTAINER_OPERATION.SET_KEY,
      "self",
      cyclicDictionary
    );
    var cyclicDictionarySelf = bridge.containerRead(
      cyclicDictionary,
      sdk.CONTAINER_OPERATION.GET_KEY,
      "self"
    );
    cyclicDictionarySelf.set("value", 7);
    var cyclicDictionaryAlias =
      bridge.containerRead(cyclicDictionary, sdk.CONTAINER_OPERATION.GET_KEY, "value") === 7;

    bridge.containerWrite(cyclicArray, sdk.CONTAINER_OPERATION.SET_INDEX, 0, null);
    bridge.containerWrite(cyclicDictionary, sdk.CONTAINER_OPERATION.SET_KEY, "self", null);
    nestedArrayChild.dispose(); nestedArrayObserved.dispose();
    nestedDictionaryChild.dispose(); nestedDictionaryObserved.dispose();
    dualHandleLeft.dispose(); dualHandleRight.dispose(); dualHandleObserved.dispose();
    cyclicArraySelf.dispose(); cyclicDictionarySelf.dispose();
    nestedArrayParent.dispose();
    nestedDictionaryParent.dispose();
    dualHandleParent.dispose();
    cyclicArray.dispose();
    cyclicDictionary.dispose();

    largeArray.dispose();
    afterEncoderRollback.dispose();
    queueContainer.dispose();
    continuation.dispose(); atomic.dispose(); releaseVictim.dispose(); afterRollback.dispose();
    assertValue(
      arrayAtomic && dictionaryAtomic && encoderHandleRollback &&
        nestedArrayAlias && nestedDictionaryAlias && dualHandleAlias &&
        cyclicArrayAlias && cyclicDictionaryAlias,
      "普通容器/encoder 回滚状态：" + JSON.stringify({
        arrayAtomic: arrayAtomic,
        dictionaryAtomic: dictionaryAtomic,
        encoderHandleRollback: encoderHandleRollback,
        leakedEncoderHandleRejected: leakedEncoderHandleRejected,
        nestedArrayAlias: nestedArrayAlias,
        nestedDictionaryAlias: nestedDictionaryAlias,
        dualHandleAlias: dualHandleAlias,
        cyclicArrayAlias: cyclicArrayAlias,
        cyclicDictionaryAlias: cyclicDictionaryAlias
      })
    );
    return { runtimeId: native.runtimeId, packedKinds: cases.length, continuationPayloadBytes: payload.length,
      failedBatchZeroSideEffect: true, queueFullZeroSideEffect: true,
      arrayDictionaryAtomic: true, encoderHandleRollback: true,
      nestedArrayAlias: true, nestedDictionaryAlias: true, dualHandleAlias: true,
      cyclicArrayAlias: true, cyclicDictionaryAlias: true };
  }

  function currentWasmBuffer(native) {
    if (native.module.wasmMemory instanceof WebAssembly.Memory) return native.module.wasmMemory.buffer;
    var liveHeap = (native.mainModule && (native.mainModule.HEAPU8 || native.mainModule.HEAP8 || native.mainModule.HEAP32)) || native.module.HEAPU8;
    if (liveHeap && liveHeap.buffer instanceof ArrayBuffer && liveHeap.buffer.byteLength > 0) return liveHeap.buffer;
    return native.module.wasmMemory;
  }

  function rawStrToVar(native, utilityId, source) {
    var bytes = new TextEncoder().encode(source);
    var requestSize = 128 + bytes.length;
    var requestPointer = Number(native.module._malloc(requestSize)) >>> 0;
    var responsePointer = Number(native.module._malloc(96)) >>> 0;
    assertValue(requestPointer && responsePointer, "str_to_var descriptor 缓冲分配失败。");
    try {
      var memory = currentWasmBuffer(native);
      var view = new DataView(memory);
      new Uint8Array(memory, requestPointer, requestSize).fill(0);
      new Uint8Array(memory, responsePointer, 96).fill(0);
      view.setUint32(requestPointer, 0x3242534a, true);
      view.setUint32(requestPointer + 4, 2, true);
      view.setUint32(requestPointer + 8, native.runtimeId, true);
      view.setUint32(requestPointer + 12, 6, true);
      view.setUint32(requestPointer + 20, utilityId, true);
      view.setUint32(requestPointer + 32, 1, true);
      view.setUint32(requestPointer + 36, 64, true);
      view.setUint32(requestPointer + 64, 4, true);
      view.setUint32(requestPointer + 68, 9, true);
      view.setUint32(requestPointer + 72, 128, true);
      view.setUint32(requestPointer + 76, bytes.length, true);
      new Uint8Array(memory, requestPointer + 128, bytes.length).set(bytes);
      var status = Number(native.side.godottsx_typed_abi_dispatch_v2(
        native.runtimeId, requestPointer, requestSize, responsePointer, 96
      ));
      assertValue(status === 0, "str_to_var descriptor 调用失败，status=" + status);
      view = new DataView(currentWasmBuffer(native));
      assertValue(view.getUint32(responsePointer, true) === 0x3242534a, "str_to_var 响应 magic 错误。");
      var valueOffset = view.getUint32(responsePointer + 16, true);
      var base = responsePointer + valueOffset;
      assertValue(view.getUint32(base, true) === 64, "str_to_var 未返回 Variant handle。");
      return {
        internalHandle: {
          runtimeId: view.getUint32(base + 16, true),
          slot: view.getUint32(base + 20, true),
          generation: view.getUint32(base + 24, true),
          kind: view.getUint32(base + 28, true)
        },
        internalWireKind: 0
      };
    } finally {
      native.module._free(responsePointer);
      native.module._free(requestPointer);
    }
  }

  function wrapRawContainer(bridge, sdk, raw) {
    assertValue(raw && raw.internalHandle, "低层容器 descriptor 缺少内部 handle。");
    if (raw.internalHandle.kind === 2) return new sdk.GodotArrayRef(bridge, raw.internalHandle);
    if (raw.internalHandle.kind === 3) return new sdk.GodotDictionaryRef(bridge, raw.internalHandle);
    throw new Error("低层容器 descriptor kind 不受支持。");
  }

  function rawContainerBatch(native, sdk, packed, operations, write) {
    var encoder = new TextEncoder();
    var payloads = operations.map(function (operation) { return typeof operation.value === "string" ? encoder.encode(operation.value) : null; });
    var requestSize = 32 + operations.length * 152 + payloads.reduce(function (sum, payload) { return sum + (payload ? payload.length : 0); }, 0);
    var requestPointer = Number(native.module._malloc(requestSize)) >>> 0;
    var responsePointer = Number(native.module._malloc(32)) >>> 0;
    assertValue(requestPointer && responsePointer, "低层 descriptor 缓冲分配失败。");
    try {
      var memory = currentWasmBuffer(native);
      var view = new DataView(memory);
      new Uint8Array(memory, requestPointer, requestSize).fill(0);
      new Uint8Array(memory, responsePointer, 32).fill(0);
      view.setUint32(requestPointer, 0x3242534a, true);
      view.setUint32(requestPointer + 4, 2, true);
      view.setUint32(requestPointer + 8, native.runtimeId, true);
      view.setUint32(requestPointer + 12, operations.length, true);
      view.setUint32(requestPointer + 16, 32, true);
      var payloadOffset = 32 + operations.length * 152;
      operations.forEach(function (operation, index) {
        var base = requestPointer + 32 + index * 152;
        view.setUint32(base, operation.operation, true);
        view.setUint32(base + 4, packed.internalWireKind, true);
        view.setUint32(base + 8, packed.internalHandle.runtimeId, true);
        view.setUint32(base + 12, packed.internalHandle.slot, true);
        view.setUint32(base + 16, packed.internalHandle.generation, true);
        view.setUint32(base + 20, packed.internalHandle.kind, true);
        if (Number.isInteger(operation.key)) {
          view.setUint32(base + 24, sdk.VALUE_KIND.INT, true);
          view.setUint32(base + 40, operation.key >>> 0, true);
        }
        if (payloads[index]) {
          view.setUint32(base + 88, sdk.VALUE_KIND.STRING, true);
          view.setUint32(base + 96, payloadOffset, true);
          view.setUint32(base + 100, payloads[index].length, true);
          new Uint8Array(memory, requestPointer + payloadOffset, payloads[index].length).set(payloads[index]);
          payloadOffset += payloads[index].length;
        }
      });
      var fn = write ? native.side.godottsx_typed_container_batch_write : native.side.godottsx_typed_container_batch_read;
      var status = Number(fn(native.runtimeId, requestPointer, requestSize, responsePointer, 32));
      view = new DataView(currentWasmBuffer(native));
      return { status: status, requiredBytes: view.getUint32(responsePointer + 16, true), continuationId: view.getUint32(responsePointer + 20, true) };
    } finally {
      native.module._free(responsePointer); native.module._free(requestPointer);
    }
  }

  function expectFailure(callback, message) { var failed = false; try { callback(); } catch (error) { failed = true; } assertValue(failed, message); }
  function equalValue(actual, expected, message) {
    if (typeof expected === "bigint") return assertValue(actual === expected, message);
    if (expected && typeof expected === "object") return assertValue(JSON.stringify(actual) === JSON.stringify(expected), message);
    assertValue(Object.is(actual, expected), message);
  }
  function assertValue(condition, message) { if (!condition) throw new Error(message); }
})();
</script></body></html>`;
}

function sendFile(response, filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const mime = extension === ".wasm" ? "application/wasm" : extension === ".js" ? "text/javascript; charset=utf-8" : "application/octet-stream";
  response.writeHead(200, { "Content-Type": mime, "Content-Length": fs.statSync(filePath).size });
  fs.createReadStream(filePath).pipe(response);
}

function send(response, status, contentType, body) {
  const bytes = Buffer.from(body);
  response.writeHead(status, { "Content-Type": contentType, "Content-Length": bytes.length });
  response.end(bytes);
}

async function runChromeSession(args, profileDir) {
  const child = childProcess.spawn(chromePath, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  const stderr = [];
  child.stderr.on("data", chunk => stderr.push(chunk));
  const deadline = Date.now() + 90000;
  try {
    const activePortPath = path.join(profileDir, "DevToolsActivePort");
    while (!fs.existsSync(activePortPath)) {
      assert.ok(Date.now() < deadline, "Chrome DevTools 调试端口启动超时。");
      await delay(50);
    }
    const [port] = fs.readFileSync(activePortPath, "utf8").trim().split(/\r?\n/);
    let target = null;
    while (!target) {
      assert.ok(Date.now() < deadline, "Chrome 页面 target 启动超时。");
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json());
      target = targets.find(candidate => candidate.type === "page");
      if (!target) await delay(50);
    }
    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    try {
      await cdp.send("Runtime.enable");
      let status = "running";
      while (status === "running" || !status) {
        assert.ok(Date.now() < deadline, "真实 Web/WASM session 超过 90 秒未结束。");
        const evaluated = await cdp.send("Runtime.evaluate", {
          expression: "document.getElementById('result') && document.getElementById('result').dataset.status",
          returnByValue: true,
        });
        status = evaluated.result && evaluated.result.value;
        if (status === "running" || !status) await delay(100);
      }
      const textResult = await cdp.send("Runtime.evaluate", {
        expression: "document.getElementById('result').textContent",
        returnByValue: true,
      });
      return { status, text: String(textResult.result && textResult.result.value || ""), stderr: Buffer.concat(stderr).toString("utf8") };
    } finally {
      cdp.close();
    }
  } finally {
    if (child.exitCode === null) {
      childProcess.spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    }
    child.stderr.destroy();
    await Promise.race([new Promise(resolve => child.once("close", resolve)), delay(3000)]);
    killScopedChromeProcesses(profileDir);
  }
}

function killScopedChromeProcesses(profileDir) {
  const env = {
    ...process.env,
    GODOTTSX_TASK6_CHROME_PROFILE_NAME: path.basename(path.resolve(profileDir)),
  };
  const script = [
    "$profileName = $env:GODOTTSX_TASK6_CHROME_PROFILE_NAME",
    "$targets = Get-CimInstance Win32_Process | Where-Object {",
    "  $_.Name -eq 'chrome.exe' -and $_.CommandLine -and $_.CommandLine.Contains($profileName)",
    "}",
    "foreach ($target in $targets) { Stop-Process -Id $target.ProcessId -Force -ErrorAction SilentlyContinue }",
  ].join("\n");
  const result = childProcess.spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { env, windowsHide: true, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `清理 Task 6 Chrome 子进程失败：${trim(result.stderr)}`);
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 1;
    socket.addEventListener("error", reject, { once: true });
    socket.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (!message.id || !pending.has(message.id)) return;
      const handlers = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) handlers.reject(new Error(message.error.message));
      else handlers.resolve(message.result || {});
    });
    socket.addEventListener("open", () => resolve({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((resolveCommand, rejectCommand) => {
          pending.set(id, { resolve: resolveCommand, reject: rejectCommand });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      close() { socket.close(); },
    }), { once: true });
  });
}

function resolveChrome() {
  const candidates = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"].filter(Boolean);
  const resolved = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(resolved, "真实 WASM session 需要本机 Chrome。");
  return resolved;
}

function resolveRegisteredUtilityId(name) {
  const source = fs.readFileSync(
    path.join(root, "native", "godottsx_runtime", "generated", "godot_ptrcall_bindings.cpp"),
    "utf8",
  );
  const functionName = `jsb_utility_call_${name}`;
  const match = source.match(new RegExp(`register_utility_function\\((\\d+),\\s*${functionName}\\b`));
  assert.ok(match, `真实 WASM session 缺少 utility 注册：${name}`);
  return Number(match[1]);
}

function trim(value) {
  return String(value || "").split(/\r?\n/).filter(Boolean).slice(-30).join("\n");
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
