"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// The compiler removes its private work directory before it returns. Retain exactly the
// same synchronous reads it uses on its final link attempt, including the unmodified PE.
function captureCompilerEvidence(compile, options) {
  const previousFlags = process.env._CL_;
  const originalRead = fs.readFileSync;
  const parent = path.resolve(options.workParentDir);
  const listingDir = fs.mkdtempSync(path.join(parent, "msvc-listing-"));
  const listingFile = path.join(listingDir, "basketball.cod");
  let linkedPe, mapText, linkedDirectory;
  try {
    process.env._CL_ = [previousFlags, '/FAc /Fa"' + listingFile + '"'].filter(Boolean).join(" ");
    fs.readFileSync = function (file, ...args) {
      const data = originalRead.call(this, file, ...args);
      if (typeof file === "string" && path.dirname(path.dirname(file)) === parent &&
          path.basename(path.dirname(file)).startsWith("aot-cpp-")) {
        const directory = path.dirname(file);
        if (path.basename(file) === "godottsx_aot.dll") {
          // The production compiler reads the PE before its optional MAP on each attempt.
          linkedPe = Buffer.from(data);
          linkedDirectory = directory;
          mapText = undefined;
        } else if (path.basename(file) === "aot_unit.map" && directory === linkedDirectory) {
          mapText = data;
        }
      }
      return data;
    };
    const audit = compile(options);
    assert.ok(Buffer.isBuffer(linkedPe) && typeof mapText === "string" && mapText.length,
      "MSVC linker evidence is missing");
    return { audit, linkedPe, mapText, listing: originalRead(listingFile, "utf8") };
  } finally {
    fs.readFileSync = originalRead;
    if (previousFlags === undefined) delete process.env._CL_;
    else process.env._CL_ = previousFlags;
    fs.rmSync(listingDir, { recursive: true, force: true });
  }
}

function parseListing(listing) {
  const functions = new Map();
  let name, instructions, pending;
  for (const line of listing.split(/\r?\n/)) {
    const definition = /^(\S+)\s+(PROC|ENDP)\b/.exec(line);
    if (definition) {
      if (definition[2] === "PROC") {
        if (name) functions.set(name, null);
        name = definition[1];
        if (functions.has(name)) functions.set(name, null);
        else {
          instructions = [];
          functions.set(name, instructions);
        }
        instructions = functions.get(name);
      } else {
        if (name && name !== definition[1]) functions.set(name, null);
        name = undefined;
        instructions = undefined;
      }
      pending = undefined;
      continue;
    }
    if (!instructions) continue;
    const start = /^\s*([\da-f]{5,})\t([\da-f]{2}(?: [\da-f]{2})*)(?:\s+([^;\s]+).*)?$/i.exec(line);
    const more = pending && /^\t([\da-f]{2}(?: [\da-f]{2})*)(?:\s+([^;\s]+).*)?$/i.exec(line);
    if (start) {
      pending = { offset: parseInt(start[1], 16), bytes: [], mnemonic: "" };
      instructions.push(pending);
    } else if (!more) {
      pending = undefined;
      continue;
    }
    const bytes = start ? start[2] : more[1];
    pending.bytes.push(...bytes.split(" ").map(value => parseInt(value, 16)));
    const mnemonic = start ? start[3] : more[2];
    if (mnemonic) {
      pending.mnemonic = mnemonic.toLowerCase();
      pending = undefined;
    }
  }
  if (name) functions.set(name, null);
  return functions;
}

// Report only displacement/immediate fields of recognized x64 encodings. Prefixes,
// opcode, ModR/M and SIB never qualify. Incomplete and unrecognized forms fail closed.
function operandFields(bytes, mnemonic) {
  let cursor = 0;
  const fields = [];
  const field = (length, relocatable = false) => {
    if (length) fields.push({ start: cursor, end: cursor + length, relocatable });
    cursor += length;
  };
  const prefix = [0x66, 0xf2, 0xf3].includes(bytes[cursor]) ? bytes[cursor++] : 0;
  let rex = 0;
  if ((bytes[cursor] & 0xf0) === 0x40) rex = bytes[cursor++];
  const opcode = bytes[cursor++];
  const word = prefix === 0x66 && !(rex & 8) ? 2 : 4;
  const alu = ["add", "or", "adc", "sbb", "and", "sub", "xor", "cmp"];
  if ((prefix === 0xf2 || prefix === 0xf3) && opcode !== 0x0f) return [];
  if (opcode >= 0xb0 && opcode <= 0xbf && mnemonic === "mov") {
    field(opcode < 0xb8 ? 1 : (rex & 8) ? 8 : word);
  } else if (opcode <= 0x3d && [4, 5].includes(opcode & 7) && mnemonic === alu[opcode >> 3]) {
    field((opcode & 1) ? word : 1);
  } else if ((opcode === 0xe8 && mnemonic === "call") || (opcode === 0xe9 && mnemonic === "jmp") ||
      (opcode === 0x0f && bytes[cursor] >= 0x80 && bytes[cursor] <= 0x8f && /^j[a-z]+$/.test(mnemonic))) {
    if (opcode === 0x0f) cursor++;
    field(4, true);
  } else {
    const extension = opcode === 0x0f ? bytes[cursor++] : undefined;
    const modrm = bytes[cursor++];
    if (modrm === undefined) return [];
    const group = (modrm >> 3) & 7;
    let expected, immediate = 0;
    if (extension !== undefined) {
      if (extension === 0x10 || extension === 0x11) {
        expected = ({0: "movups", 0x66: "movupd", 0xf2: "movsd", 0xf3: "movss"})[prefix];
      } else if (!prefix && [0xb6, 0xb7].includes(extension)) expected = "movzx";
      else if (!prefix && [0xbe, 0xbf].includes(extension)) expected = "movsx";
      else if (!prefix && extension === 0xaf) expected = "imul";
    } else if (opcode >= 0x88 && opcode <= 0x8b) expected = "mov";
    else if (opcode === 0x8d) expected = "lea";
    else if (opcode <= 0x3b && (opcode & 7) <= 3) expected = alu[opcode >> 3];
    else if ([0x80, 0x81, 0x83].includes(opcode)) {
      expected = alu[group];
      immediate = opcode === 0x81 ? word : 1;
    } else if ((opcode === 0xc6 || opcode === 0xc7) && group === 0) {
      expected = "mov";
      immediate = opcode === 0xc7 ? word : 1;
    } else if (opcode === 0x69 || opcode === 0x6b) {
      expected = "imul";
      immediate = opcode === 0x69 ? word : 1;
    } else if (opcode === 0x84 || opcode === 0x85 || ((opcode === 0xf6 || opcode === 0xf7) && group === 0)) {
      expected = "test";
      if (opcode === 0xf7) immediate = word;
      if (opcode === 0xf6) immediate = 1;
    }
    if (!expected || expected !== mnemonic) return [];
    const mod = modrm >>> 6, rm = modrm & 7;
    let base = rm;
    if (mod !== 3 && rm === 4) {
      if (bytes[cursor] === undefined) return [];
      base = bytes[cursor++] & 7;
    }
    if (mod === 0 && base === 5) field(4, rm === 5);
    if (mod === 1) field(1);
    if (mod === 2) field(4);
    field(immediate);
  }
  return cursor === bytes.length ? fields : [];
}

function linkPositions(mapText, section, imageBase) {
  const positions = [];
  for (const line of mapText.split(/\r?\n/)) {
    const match = /^\s*[\da-f]{4}:([\da-f]{8})\s+(\S+)\s+([\da-f]{16})\s+f\s+(.*)$/i.exec(line);
    if (!match) continue;
    const start = parseInt(match[1], 16);
    if (BigInt("0x" + match[3]) !== imageBase + BigInt(section.va) + BigInt(start)) continue;
    positions.push({ start, name: match[2], unit: match[4].trim() });
  }
  return positions.sort((a, b) => a.start - b.start);
}

function verifyTextOperands(pe, section, imageBase, evidence) {
  assert.ok(section.raw >= 0 && section.rs > 0 && section.raw + section.rs <= pe.length);
  const text = pe.subarray(section.raw, section.raw + section.rs);
  const runs = Array.from(text.toString("latin1").matchAll(/\xcc{2,}/g),
    match => ({ start: match.index, end: match.index + match[0].length }));
  if (!runs.length) return [];
  const positions = linkPositions(evidence.mapText, section, imageBase);
  const functions = parseListing(evidence.listing);
  const confirmed = [];
  for (const run of runs) {
    const fail = () => assert.fail("Unproven 0xCC run at .text+0x" + run.start.toString(16) +
      " (file offset " + (section.raw + run.start) + ", " + (run.end - run.start) + " bytes)");
    const owner = positions.findLast(fn => fn.start <= run.start);
    if (!owner || owner.unit !== "aot_unit.obj" || positions.filter(fn => fn.start === owner.start || fn.name === owner.name).length !== 1) fail();
    const limit = Math.min(section.rs, section.vs, positions.find(fn => fn.start > owner.start)?.start ?? section.rs);
    const rows = functions.get(owner.name);
    if (!rows || rows[0]?.offset !== 0 || run.end > limit) fail();
    const intersect = rows.filter(row => owner.start + row.offset < run.end && owner.start + row.offset + row.bytes.length > run.start);
    if (intersect.length !== 1) fail();
    const row = intersect[0], start = owner.start + row.offset, end = start + row.bytes.length;
    if (start > run.start || end < run.end || end > limit) fail();
    const fields = operandFields(row.bytes, row.mnemonic);
    const actual = text.subarray(start, end);
    if (!actual.equals(evidence.linkedPe.subarray(section.raw + start, section.raw + end))) fail();
    for (let i = 0; i < actual.length; ++i) {
      const field = fields.find(part => i >= part.start && i < part.end);
      if (actual[i] !== row.bytes[i] && !field?.relocatable) fail();
      if (start + i >= run.start && start + i < run.end && !field) fail();
    }
    confirmed.push({ fileOffset: section.raw + run.start, bytes: run.end - run.start, symbol: owner.name, mnemonic: row.mnemonic });
  }
  return confirmed;
}

module.exports = { captureCompilerEvidence, verifyTextOperands };
