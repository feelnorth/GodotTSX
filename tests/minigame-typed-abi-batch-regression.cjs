#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const abi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
const performanceWriter = fs.readFileSync(
  path.join(root, "tools/minigame-typed-abi-performance/report-writer.cjs"),
  "utf8",
);

assert.match(abi, /beginTypedBatch/);
assert.match(abi, /commitTypedBatch/);
assert.match(abi, /wasmMemory/);
assert.match(abi, /typedAbiOffset/);
assert.doesNotMatch(abi, /papi\.object/);
assert.match(performanceWriter, /batch/);

const {
  TypedAbiBufferPool,
  beginTypedBatch,
  commitTypedBatch,
  encodeTypedMethodCall,
} = require("../mini-game-host/shared-sdk/godot-typed-abi.js");

const wasmMemory = new WebAssembly.Memory({ initial: 1 });
const pool = new TypedAbiBufferPool(256, wasmMemory, 128);
assert.equal(pool.wasmMemory, wasmMemory);
assert.equal(pool.typedAbiOffset, 128);
assert.equal(pool.header.buffer, wasmMemory.buffer);
assert.equal(pool.numbers.buffer, wasmMemory.buffer);

beginTypedBatch(pool);
encodeTypedMethodCall(pool, 1003, 3001, 42, [{ x: 1, y: 2, z: 3 }], { append: true });
encodeTypedMethodCall(pool, 1003, 3001, 42, [true], { append: true });
assert.equal(pool.batchCount, 2);

let dispatched = null;
const result = commitTypedBatch(pool, payload => {
  dispatched = payload;
  return { ok: true, value: "batch-ok" };
});

assert.equal(result.value, "batch-ok");
assert.equal(dispatched.batchCount, 2);
assert.equal(dispatched.header.buffer, wasmMemory.buffer);
assert.equal(dispatched.numbers.buffer, wasmMemory.buffer);

console.log("Mini-game typed ABI batch regression passed.");
