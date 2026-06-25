#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

if (require.main === module) {
  try {
    const report = auditSideModuleAbiFiles(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error && error.stack ? error.stack : String(error)}\n`);
    process.exit(1);
  }
}

function auditSideModuleAbiFiles(argv) {
  const files = argv.filter(arg => arg && !arg.startsWith("--"));
  if (files.length === 0) {
    throw new Error("Usage: audit-side-module-abi.cjs <side-module.wasm> [another.wasm]");
  }
  return {
    schemaVersion: 1,
    generatedBy: "tools/web-wasm-side-module-abi/audit-side-module-abi.cjs",
    modules: files.map(file => auditSideModuleAbi(fs.readFileSync(path.resolve(file)), file)),
  };
}

function auditSideModuleAbi(input, sourcePath = "side-module.wasm") {
  const bytes = Buffer.from(input);
  assertWasmHeader(bytes, sourcePath);
  const sections = readSections(bytes);
  const imports = readImports(sections.find(section => section.id === 2), bytes);
  const exports = readExports(sections.find(section => section.id === 7), bytes);
  const importGroups = groupImports(imports);
  const gotFunc = importGroups["GOT.func"] || [];
  const gotMem = importGroups["GOT.mem"] || [];
  const typedAbiExports = exports.filter(name => /jsbradge_typed|typed_abi/i.test(name));
  return {
    path: normalizeManifestPath(sourcePath),
    hasDylinkFirst: isDylinkFirstSection(sections[0], bytes),
    imports: {
      "GOT.func": gotFunc,
      "GOT.mem": gotMem,
      env: importGroups.env || [],
      wasi_snapshot_preview1: importGroups.wasi_snapshot_preview1 || [],
    },
    importCount: imports.length,
    exports,
    typedAbiMemory: {
      wasmMemoryImport: imports.some(item => item.kind === "memory"),
      typedAbiExports,
      supportsWasmMemoryTypedAbi: typedAbiExports.length > 0,
    },
    requiresSyntheticTlsInit: gotFunc.some(name => /^_ZTH/.test(name)),
    requiresLongjmpAlias: gotFunc.includes("__wasm_longjmp") || gotFunc.includes("emscripten_longjmp"),
  };
}

function readSections(bytes) {
  const sections = [];
  let offset = 8;
  while (offset < bytes.length) {
    const sectionStart = offset;
    const id = bytes[offset++];
    const sizeInfo = readU32(bytes, offset);
    offset = sizeInfo.offset;
    const payloadOffset = offset;
    const payloadEnd = payloadOffset + sizeInfo.value;
    if (payloadEnd > bytes.length) {
      throw new Error("Invalid wasm section size.");
    }
    sections.push({ id, sectionStart, payloadOffset, payloadEnd });
    offset = payloadEnd;
  }
  return sections;
}

function readImports(section, bytes) {
  if (!section) {
    return [];
  }
  let offset = section.payloadOffset;
  const countInfo = readU32(bytes, offset);
  offset = countInfo.offset;
  const imports = [];
  for (let index = 0; index < countInfo.value; index += 1) {
    const moduleInfo = readString(bytes, offset);
    offset = moduleInfo.offset;
    const nameInfo = readString(bytes, offset);
    offset = nameInfo.offset;
    const kind = bytes[offset++];
    if (kind === 0) {
      const typeIndex = readU32(bytes, offset);
      offset = typeIndex.offset;
      imports.push({ module: moduleInfo.value, name: nameInfo.value, kind: "function" });
    } else if (kind === 1) {
      offset = skipTableType(bytes, offset);
      imports.push({ module: moduleInfo.value, name: nameInfo.value, kind: "table" });
    } else if (kind === 2) {
      offset = skipLimits(bytes, offset);
      imports.push({ module: moduleInfo.value, name: nameInfo.value, kind: "memory" });
    } else if (kind === 3) {
      offset += 2;
      imports.push({ module: moduleInfo.value, name: nameInfo.value, kind: "global" });
    } else if (kind === 4) {
      const attribute = readU32(bytes, offset);
      const typeIndex = readU32(bytes, attribute.offset);
      offset = typeIndex.offset;
      imports.push({ module: moduleInfo.value, name: nameInfo.value, kind: "tag" });
    } else {
      throw new Error(`Unsupported wasm import kind ${kind}.`);
    }
  }
  return imports;
}

function readExports(section, bytes) {
  if (!section) {
    return [];
  }
  let offset = section.payloadOffset;
  const countInfo = readU32(bytes, offset);
  offset = countInfo.offset;
  const exports = [];
  for (let index = 0; index < countInfo.value; index += 1) {
    const nameInfo = readString(bytes, offset);
    offset = nameInfo.offset;
    offset += 1;
    const exportIndex = readU32(bytes, offset);
    offset = exportIndex.offset;
    exports.push(nameInfo.value);
  }
  return exports.sort();
}

function groupImports(imports) {
  const grouped = {};
  for (const item of imports) {
    if (!grouped[item.module]) {
      grouped[item.module] = [];
    }
    grouped[item.module].push(item.name);
  }
  for (const names of Object.values(grouped)) {
    names.sort();
  }
  return grouped;
}

function isDylinkFirstSection(section, bytes) {
  if (!section || section.id !== 0) {
    return false;
  }
  const nameInfo = readString(bytes, section.payloadOffset);
  return nameInfo.value === "dylink.0" || nameInfo.value === "dylink";
}

function skipTableType(bytes, offset) {
  offset += 1;
  return skipLimits(bytes, offset);
}

function skipLimits(bytes, offset) {
  const flagsInfo = readU32(bytes, offset);
  offset = flagsInfo.offset;
  const minInfo = readU32(bytes, offset);
  offset = minInfo.offset;
  if ((flagsInfo.value & 1) !== 0) {
    const maxInfo = readU32(bytes, offset);
    offset = maxInfo.offset;
  }
  return offset;
}

function readString(bytes, offset) {
  const lengthInfo = readU32(bytes, offset);
  const start = lengthInfo.offset;
  const end = start + lengthInfo.value;
  if (end > bytes.length) {
    throw new Error("Invalid wasm string length.");
  }
  return { value: bytes.slice(start, end).toString("utf8"), offset: end };
}

function readU32(bytes, offset) {
  let result = 0;
  let shift = 0;
  while (offset < bytes.length) {
    const byte = bytes[offset++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, offset };
    }
    shift += 7;
  }
  throw new Error("Unexpected end of unsigned LEB128.");
}

function assertWasmHeader(bytes, sourcePath) {
  if (bytes.length < 8 || bytes.readUInt32LE(0) !== 0x6d736100 || bytes.readUInt32LE(4) !== 1) {
    throw new Error(`Expected a WebAssembly binary module: ${sourcePath}`);
  }
}

function normalizeManifestPath(filePath) {
  return String(filePath || "").replace(/\\/g, "/");
}

module.exports = {
  auditSideModuleAbi,
  auditSideModuleAbiFiles,
};
