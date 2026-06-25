#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");
const {
  normalizeImportedMemoryToUnshared,
  readWasmMemoryImports,
} = require("../tools/web-wasm-side-module-abi/normalize-side-module-memory.cjs");
const {
  auditSideModuleAbi,
} = require("../tools/web-wasm-side-module-abi/audit-side-module-abi.cjs");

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

const syntheticSideModule = createSyntheticSideModuleWasm();
const abiReport = auditSideModuleAbi(syntheticSideModule, "godot/index.side.wasm");
assert.equal(abiReport.path, "godot/index.side.wasm");
assert.equal(abiReport.hasDylinkFirst, true);
assert.deepEqual(abiReport.imports["GOT.func"], ["_ZTHN4Node28testE", "__wasm_longjmp"]);
assert.deepEqual(abiReport.imports.env, ["memory"]);
assert.deepEqual(abiReport.exports, ["emscripten_longjmp"]);
assert.deepEqual(abiReport.typedAbiMemory, {
  wasmMemoryImport: true,
  typedAbiExports: [],
  supportsWasmMemoryTypedAbi: false,
});
assert.equal(abiReport.requiresSyntheticTlsInit, true);
assert.equal(abiReport.requiresLongjmpAlias, true);

console.log("Web/WASM side-module ABI regression passed.");

function createSyntheticSideModuleWasm() {
  return Buffer.concat([
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    wasmSection(0, Buffer.concat([
      wasmString("dylink.0"),
      Buffer.from([0x01, 0x04, 0x00, 0x00, 0x00, 0x00]),
    ])),
    wasmSection(1, Buffer.concat([
      u32(1),
      Buffer.from([0x60, 0x00, 0x00]),
    ])),
    wasmSection(2, Buffer.concat([
      u32(3),
      wasmString("GOT.func"), wasmString("_ZTHN4Node28testE"), Buffer.from([0x00]), u32(0),
      wasmString("GOT.func"), wasmString("__wasm_longjmp"), Buffer.from([0x00]), u32(0),
      wasmString("env"), wasmString("memory"), Buffer.from([0x02, 0x00]), u32(1),
    ])),
    wasmSection(3, Buffer.concat([u32(1), u32(0)])),
    wasmSection(7, Buffer.concat([
      u32(1),
      wasmString("emscripten_longjmp"), Buffer.from([0x00]), u32(0),
    ])),
  ]);
}

function wasmSection(id, payload) {
  return Buffer.concat([Buffer.from([id]), u32(payload.length), payload]);
}

function wasmString(value) {
  const bytes = Buffer.from(value, "utf8");
  return Buffer.concat([u32(bytes.length), bytes]);
}

function u32(value) {
  const out = [];
  let current = value >>> 0;
  do {
    let byte = current & 0x7f;
    current >>>= 7;
    if (current !== 0) {
      byte |= 0x80;
    }
    out.push(byte);
  } while (current !== 0);
  return Buffer.from(out);
}
