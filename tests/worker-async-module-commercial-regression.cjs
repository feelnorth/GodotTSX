#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const build = spawnSync("npm.cmd", ["run", "build"], {
  cwd: root,
  encoding: "utf8",
  shell: true,
});
assert.equal(
  build.status,
  0,
  `build failed
stdout:
${build.stdout}
stderr:
${build.stderr}`,
);

(async () => {
  const workerRuntime = await import("../dist/js-core/worker-runtime.js");
  const asyncModules = await import("../dist/js-core/async-module-loader.js");
  const index = await import("../dist/js-core/index.js");

  assert.equal(typeof index.createGodotTSXWorkerRuntime, "function");
  assert.equal(typeof index.createAsyncModuleLoader, "function");

  const unsupportedWechat = workerRuntime.createGodotTSXWorkerRuntime({
    platform: "wechat",
    globalScope: {},
  });
  assert.equal(unsupportedWechat.contract, "godottsx-worker-runtime-v1");
  assert.equal(unsupportedWechat.workerSupported, false);
  assert.equal(unsupportedWechat.diagnostics[0].code, "JSB_WORKER_UNSUPPORTED");
  assert.throws(
    () => unsupportedWechat.createWorker({ moduleId: "ai.worker", scriptUrl: "res://workers/ai.js" }),
    /JSB_WORKER_UNSUPPORTED/,
  );

  const rejectedHandle = workerRuntime.validateWorkerPayload({
    op: "simulate",
    payload: { __godotType: "TypedObjectRef", typedObjectHandle: 42, typedClassId: 1002 },
  });
  assert.equal(rejectedHandle.ok, false);
  assert.equal(rejectedHandle.diagnostic.code, "JSB_WORKER_GODOT_HANDLE_FORBIDDEN");

  const workerEvents = [];
  class FakeWorker {
    constructor(url) {
      this.url = url;
      this.messages = [];
      workerEvents.push(["construct", url]);
    }
    postMessage(message) {
      this.messages.push(message);
      workerEvents.push(["post", message]);
    }
    terminate() {
      workerEvents.push(["terminate", this.url]);
    }
  }

  const nativeRuntime = workerRuntime.createGodotTSXWorkerRuntime({
    platform: "windows",
    globalScope: { Worker: FakeWorker },
  });
  assert.equal(nativeRuntime.workerSupported, true);
  const worker = nativeRuntime.createWorker({ moduleId: "ai.worker", scriptUrl: "res://workers/ai.js" });
  worker.post({ type: "tick", payload: { dt: 16 } });
  assert.deepEqual(workerEvents[0], ["construct", "res://workers/ai.js"]);
  assert.deepEqual(workerEvents[1][0], "post");
  assert.equal(workerEvents[1][1].contract, "godottsx-worker-message-v1");
  assert.equal(workerEvents[1][1].moduleId, "ai.worker");
  worker.terminate();

  const manifest = asyncModules.createAsyncModuleManifest({
    schemaVersion: 1,
    contract: "godottsx-async-module-v1",
    modules: [
      {
        id: "combat.rules",
        url: "res://modules/combat-rules.js",
        version: "v1",
        exports: ["createCombatRules"],
      },
    ],
  });
  const loadCalls = [];
  const loader = asyncModules.createAsyncModuleLoader({
    manifest,
    importModule: async (url) => {
      loadCalls.push(url);
      return { url, createCombatRules: () => "ok" };
    },
  });
  const first = await loader.load("combat.rules");
  const second = await loader.load("combat.rules");
  assert.equal(first.module.createCombatRules(), "ok");
  assert.equal(first.module, second.module);
  assert.deepEqual(loadCalls, ["res://modules/combat-rules.js"]);

  const reloaded = await loader.reload("combat.rules", "v2");
  assert.notEqual(reloaded.module, first.module);
  assert.deepEqual(loadCalls, ["res://modules/combat-rules.js", "res://modules/combat-rules.js"]);

  await assert.rejects(() => loader.load("missing.rules"), /JSB_ASYNC_MODULE_NOT_FOUND/);

  const failingLoader = asyncModules.createAsyncModuleLoader({
    manifest,
    importModule: async () => {
      throw new Error("network denied");
    },
  });
  await assert.rejects(() => failingLoader.load("combat.rules"), /JSB_ASYNC_MODULE_LOAD_FAILED/);
  assert.equal(failingLoader.diagnostics[0].code, "JSB_ASYNC_MODULE_LOAD_FAILED");

  console.log("Worker and async module commercial regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
