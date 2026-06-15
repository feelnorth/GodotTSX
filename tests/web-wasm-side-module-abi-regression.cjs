#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");
const {
  normalizeImportedMemoryToUnshared,
  readWasmMemoryImports,
} = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");

const sharedImportedMemoryWasm = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x02, 0x10,
  0x01,
  0x03, 0x65, 0x6e, 0x76,
  0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79,
  0x02,
  0x03,
  0x01,
  0x02,
]);

const importsBefore = readWasmMemoryImports(sharedImportedMemoryWasm, "shared-import-fixture.wasm");
assert.deepEqual(importsBefore, [{
  module: "env",
  name: "memory",
  minimum: 1,
  maximum: 2,
  shared: true,
}]);

const normalized = normalizeImportedMemoryToUnshared(sharedImportedMemoryWasm);
assert.equal(normalized.changed, true);
assert.deepEqual(normalized.imports, [{
  module: "env",
  name: "memory",
  minimum: 1,
  maximum: 2,
  sharedBefore: true,
  sharedAfter: false,
}]);

const importsAfter = readWasmMemoryImports(normalized.bytes, "normalized-import-fixture.wasm");
assert.deepEqual(importsAfter, [{
  module: "env",
  name: "memory",
  minimum: 1,
  maximum: 2,
  shared: false,
}]);

const missingFileResult = childProcess.spawnSync(
  process.execPath,
  [path.join(__dirname, "../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs")],
  { encoding: "utf8" },
);
assert.notEqual(missingFileResult.status, 0);
assert.match(
  missingFileResult.stderr,
  /Usage: normalize-side-module-memory\.cjs --file <wasm>/,
);

console.log("Web/WASM side-module ABI regression passed.");
