#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const childProcess = require("child_process");

const root = path.resolve(__dirname, "..", "..");

function main() {
  const file = readOption("file");
  if (!file) {
    throw new Error("Usage: canonicalize-side-module-wasm.cjs --file <wasm>");
  }
  const wasmPath = path.resolve(file);
  if (!fs.existsSync(wasmPath)) {
    throw new Error(`wasm file not found: ${wasmPath}`);
  }
  const originalBytes = fs.readFileSync(wasmPath);
  const dylinkSection = extractDylinkSection(originalBytes);
  if (!dylinkSection) {
    throw new Error(`wasm side module is missing a dylink.0 custom section: ${wasmPath}`);
  }

  const wasmDis = resolveTool("wasm-dis");
  const wasmAs = resolveTool("wasm-as");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-wasm-canonical-"));
  const watPath = path.join(tmpDir, "module.wat");
  const outputPath = path.join(tmpDir, "module.wasm");

  try {
    run(wasmDis, [wasmPath, "-o", watPath], root);
    run(
      wasmAs,
      [
        watPath,
        "--enable-threads",
        "--enable-bulk-memory",
        "--enable-bulk-memory-opt",
        "--enable-reference-types",
        "--enable-nontrapping-float-to-int",
        "--enable-sign-ext",
        "--enable-multivalue",
        "--enable-mutable-globals",
        "--enable-simd",
        "-o",
        outputPath,
      ],
      root,
    );
    const canonicalBytes = fs.readFileSync(outputPath);
    fs.writeFileSync(wasmPath, prependDylinkSection(canonicalBytes, dylinkSection.bytes));
    console.log(`Canonicalized Web side-module wasm: ${wasmPath}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function readOption(name) {
  const prefix = `--${name}=`;
  for (let index = 2; index < process.argv.length; index += 1) {
    const arg = process.argv[index];
    if (arg === `--${name}`) {
      return process.argv[index + 1] || "";
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return "";
}

function resolveTool(toolName) {
  const exeName = process.platform === "win32" ? `${toolName}.exe` : toolName;
  const candidates = [
    path.join(root, ".tools", "emsdk", "upstream", "bin", exeName),
    ...String(process.env.PATH || "")
      .split(path.delimiter)
      .filter(Boolean)
      .map(entry => path.join(entry, exeName)),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Unable to locate ${exeName}. Run inside the GodotTSX workspace or activate emsdk first.`);
}

function extractDylinkSection(bytes) {
  assertWasm(bytes);
  let offset = 8;
  while (offset < bytes.length) {
    const sectionStart = offset;
    const id = bytes[offset];
    offset += 1;
    const sizeInfo = readUnsignedLeb128(bytes, offset);
    const payloadOffset = sizeInfo.offset;
    const sectionEnd = payloadOffset + sizeInfo.value;
    if (sectionEnd > bytes.length) {
      throw new Error("Invalid wasm section size while reading dylink section.");
    }
    if (id === 0) {
      const customName = readCustomSectionName(bytes, payloadOffset, sectionEnd);
      if (customName === "dylink.0" || customName === "dylink") {
        return {
          name: customName,
          bytes: bytes.slice(sectionStart, sectionEnd),
        };
      }
    }
    offset = sectionEnd;
  }
  return null;
}

function prependDylinkSection(bytes, dylinkSectionBytes) {
  assertWasm(bytes);
  const body = removeDylinkSections(bytes.slice(8));
  return Buffer.concat([bytes.slice(0, 8), dylinkSectionBytes, body]);
}

function removeDylinkSections(body) {
  const chunks = [];
  let offset = 0;
  while (offset < body.length) {
    const sectionStart = offset;
    const id = body[offset];
    offset += 1;
    const sizeInfo = readUnsignedLeb128(body, offset);
    const payloadOffset = sizeInfo.offset;
    const sectionEnd = payloadOffset + sizeInfo.value;
    if (sectionEnd > body.length) {
      throw new Error("Invalid wasm section size while removing dylink section.");
    }
    const customName = id === 0 ? readCustomSectionName(body, payloadOffset, sectionEnd) : "";
    if (customName !== "dylink.0" && customName !== "dylink") {
      chunks.push(body.slice(sectionStart, sectionEnd));
    }
    offset = sectionEnd;
  }
  return Buffer.concat(chunks);
}

function readCustomSectionName(bytes, payloadOffset, payloadEnd) {
  const nameLengthInfo = readUnsignedLeb128(bytes, payloadOffset);
  const nameOffset = nameLengthInfo.offset;
  const nameEnd = nameOffset + nameLengthInfo.value;
  if (nameEnd > payloadEnd) {
    throw new Error("Invalid wasm custom section name.");
  }
  return bytes.slice(nameOffset, nameEnd).toString("utf8");
}

function assertWasm(bytes) {
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    throw new Error("Invalid wasm magic header.");
  }
}

function readUnsignedLeb128(bytes, startOffset) {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, offset };
    }
    shift += 7;
  }
  throw new Error("Unexpected end of unsigned LEB128.");
}

function run(command, args, cwd) {
  const result = childProcess.spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} failed with exit code ${result.status}`);
  }
}

main();
