#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

if (require.main === module) {
  main().catch(error => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.file || args.file === true) {
    throw new Error("Usage: normalize-side-module-memory.cjs --file <wasm> [--write]");
  }
  const wasmPath = path.resolve(String(args.file));
  const original = fs.readFileSync(wasmPath);
  const result = normalizeImportedMemoryToUnshared(original);
  const summary = {
    file: wasmPath,
    changed: result.changed,
    imports: result.imports.map(item => ({
      module: item.module,
      name: item.name,
      minimum: item.minimum,
      maximum: item.maximum,
      sharedBefore: item.sharedBefore,
      sharedAfter: item.sharedAfter,
    })),
  };
  if (result.changed) {
    await WebAssembly.compile(result.bytes);
    if (args.write) {
      fs.writeFileSync(wasmPath, result.bytes);
      summary.written = true;
    } else {
      summary.written = false;
    }
  }
  console.log(JSON.stringify(summary, null, 2));
}

function normalizeImportedMemoryToUnshared(input) {
  const bytes = Buffer.from(input);
  assertWasmHeader(bytes);
  let offset = 8;
  const imports = [];
  let changed = false;

  while (offset < bytes.length) {
    const sectionId = bytes[offset++];
    const sectionSize = readU32();
    const sectionEnd = offset + sectionSize;
    if (sectionId === 2) {
      const importCount = readU32();
      for (let index = 0; index < importCount; index += 1) {
        const moduleName = readString();
        const name = readString();
        const kind = bytes[offset++];
        if (kind === 0) {
          readU32();
        } else if (kind === 1) {
          offset += 1;
          readU32();
          readU32();
        } else if (kind === 2) {
          const flagOffset = offset;
          const flags = bytes[offset++];
          const minimum = readU32();
          const maximum = (flags & 1) !== 0 ? readU32() : null;
          const sharedBefore = (flags & 2) !== 0;
          if (sharedBefore) {
            bytes[flagOffset] = flags & ~2;
            changed = true;
          }
          imports.push({
            module: moduleName,
            name,
            minimum,
            maximum,
            sharedBefore,
            sharedAfter: false,
          });
        } else if (kind === 3) {
          offset += 2;
        } else {
          throw new Error(`Unsupported Wasm import kind ${kind}.`);
        }
      }
    }
    offset = sectionEnd;
  }

  return { bytes, changed, imports };

  function readU32() {
    let result = 0;
    let shift = 0;
    while (true) {
      const byte = bytes[offset++];
      result |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {
        return result >>> 0;
      }
      shift += 7;
    }
  }

  function readString() {
    const length = readU32();
    const value = bytes.slice(offset, offset + length).toString("utf8");
    offset += length;
    return value;
  }
}

function readWasmMemoryImports(input, sourceName = "WebAssembly binary") {
  const bytes = Buffer.from(input);
  assertWasmHeader(bytes, sourceName);
  let offset = 8;
  const memories = [];

  while (offset < bytes.length) {
    const sectionId = bytes[offset++];
    const sectionSize = readU32();
    const sectionEnd = offset + sectionSize;
    if (sectionId === 2) {
      const importCount = readU32();
      for (let index = 0; index < importCount; index += 1) {
        const moduleName = readString();
        const name = readString();
        const kind = bytes[offset++];
        if (kind === 0) {
          readU32();
        } else if (kind === 1) {
          offset += 1;
          readU32();
          readU32();
        } else if (kind === 2) {
          const flags = bytes[offset++];
          const minimum = readU32();
          const maximum = (flags & 1) !== 0 ? readU32() : null;
          memories.push({
            module: moduleName,
            name,
            minimum,
            maximum,
            shared: (flags & 2) !== 0,
          });
        } else if (kind === 3) {
          offset += 2;
        } else {
          throw new Error(`Unsupported Wasm import kind ${kind} in ${sourceName}.`);
        }
      }
    }
    offset = sectionEnd;
  }
  return memories;

  function readU32() {
    let result = 0;
    let shift = 0;
    while (true) {
      const byte = bytes[offset++];
      result |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {
        return result >>> 0;
      }
      shift += 7;
    }
  }

  function readString() {
    const length = readU32();
    const value = bytes.slice(offset, offset + length).toString("utf8");
    offset += length;
    return value;
  }
}

function assertWasmHeader(bytes) {
  if (bytes.length < 8 || bytes.readUInt32LE(0) !== 0x6d736100 || bytes.readUInt32LE(4) !== 1) {
    throw new Error("Expected a WebAssembly binary module.");
  }
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      throw new Error(`Unsupported positional argument: ${token}`);
    }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
      continue;
    }
    parsed[key] = next;
    index += 1;
  }
  return parsed;
}

module.exports = {
  normalizeImportedMemoryToUnshared,
  readWasmMemoryImports,
};
