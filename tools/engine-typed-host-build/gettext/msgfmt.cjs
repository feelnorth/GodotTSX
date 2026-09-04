#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const { inputPath, outputPath } = parseArguments(process.argv.slice(2));
const catalog = parsePo(fs.readFileSync(inputPath, "utf8"));
const binary = encodeMo(catalog);
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, binary);

function parseArguments(argumentsList) {
  let input = null;
  let output = null;
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === "--no-hash") continue;
    if (argument === "-o" || argument === "--output-file") {
      output = argumentsList[++index] || null;
      continue;
    }
    if (argument.startsWith("--output-file=")) {
      output = argument.slice("--output-file=".length);
      continue;
    }
    if (argument.startsWith("-")) {
      throw new Error(`不支持的 msgfmt 参数：${argument}`);
    }
    if (input !== null) throw new Error("msgfmt 只能编译一个 PO 输入文件。");
    input = argument;
  }
  if (!input || !output) {
    throw new Error("用法：msgfmt <input.po> --no-hash -o <output.mo>");
  }
  return {
    inputPath: path.resolve(input),
    outputPath: path.resolve(output),
  };
}

function parsePo(source) {
  const entries = new Map();
  let entry = createEntry();
  let activeField = null;

  const commit = () => {
    if (entry.msgid === null) {
      entry = createEntry();
      activeField = null;
      return;
    }
    if (!entry.fuzzy) {
      const original = [
        entry.context === null ? "" : `${entry.context}\u0004`,
        entry.msgid,
        entry.msgidPlural === null ? "" : `\u0000${entry.msgidPlural}`,
      ].join("");
      const translation = translationValue(entry);
      if (translation.length > 0 || original.length === 0) {
        if (entries.has(original)) {
          throw new Error(`PO 文件包含重复 msgid：${JSON.stringify(original)}`);
        }
        entries.set(original, translation);
      }
    }
    entry = createEntry();
    activeField = null;
  };

  for (const rawLine of String(source).replace(/^\uFEFF/u, "").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.length === 0) {
      commit();
      continue;
    }
    if (line.startsWith("#~")) continue;
    if (line.startsWith("#,")) {
      if (line.slice(2).split(",").map(value => value.trim()).includes("fuzzy")) {
        entry.fuzzy = true;
      }
      continue;
    }
    if (line.startsWith("#")) continue;

    let match = /^msgctxt\s+(".*")$/u.exec(line);
    if (match) {
      entry.context = decodePoString(match[1]);
      activeField = { kind: "context" };
      continue;
    }
    match = /^msgid_plural\s+(".*")$/u.exec(line);
    if (match) {
      entry.msgidPlural = decodePoString(match[1]);
      activeField = { kind: "msgidPlural" };
      continue;
    }
    match = /^msgid\s+(".*")$/u.exec(line);
    if (match) {
      if (entry.msgid !== null) commit();
      entry.msgid = decodePoString(match[1]);
      activeField = { kind: "msgid" };
      continue;
    }
    match = /^msgstr(?:\[(\d+)\])?\s+(".*")$/u.exec(line);
    if (match) {
      const index = match[1] === undefined ? 0 : Number.parseInt(match[1], 10);
      entry.translations.set(index, decodePoString(match[2]));
      activeField = { kind: "translation", index };
      continue;
    }
    match = /^(".*")$/u.exec(line);
    if (match && activeField !== null) {
      appendField(entry, activeField, decodePoString(match[1]));
      continue;
    }
    throw new Error(`无法解析 PO 行：${rawLine}`);
  }
  commit();
  return entries;
}

function createEntry() {
  return {
    fuzzy: false,
    context: null,
    msgid: null,
    msgidPlural: null,
    translations: new Map(),
  };
}

function appendField(entry, activeField, value) {
  if (activeField.kind === "context") entry.context += value;
  else if (activeField.kind === "msgid") entry.msgid += value;
  else if (activeField.kind === "msgidPlural") entry.msgidPlural += value;
  else if (activeField.kind === "translation") {
    entry.translations.set(
      activeField.index,
      (entry.translations.get(activeField.index) || "") + value,
    );
  }
}

function translationValue(entry) {
  if (entry.translations.size === 0) return "";
  const maximumIndex = Math.max(...entry.translations.keys());
  return Array.from(
    { length: maximumIndex + 1 },
    (_, index) => entry.translations.get(index) || "",
  ).join("\u0000");
}

function decodePoString(literal) {
  if (!literal.startsWith('"') || !literal.endsWith('"')) {
    throw new Error(`无效 PO 字符串：${literal}`);
  }
  const body = literal.slice(1, -1);
  let result = "";
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character !== "\\") {
      result += character;
      continue;
    }
    index += 1;
    if (index >= body.length) throw new Error(`PO 字符串以反斜杠结束：${literal}`);
    const escaped = body[index];
    const simple = new Map([
      ["a", "\u0007"], ["b", "\b"], ["f", "\f"], ["n", "\n"],
      ["r", "\r"], ["t", "\t"], ["v", "\u000b"], ["\\", "\\"], ['"', '"'],
    ]);
    if (simple.has(escaped)) {
      result += simple.get(escaped);
      continue;
    }
    if (escaped === "x") {
      const match = /^[0-9a-fA-F]+/u.exec(body.slice(index + 1));
      if (!match) throw new Error(`PO 十六进制转义无效：${literal}`);
      result += String.fromCodePoint(Number.parseInt(match[0], 16));
      index += match[0].length;
      continue;
    }
    if (/[0-7]/u.test(escaped)) {
      const match = /^[0-7]{1,3}/u.exec(body.slice(index));
      result += String.fromCodePoint(Number.parseInt(match[0], 8));
      index += match[0].length - 1;
      continue;
    }
    result += escaped;
  }
  return result;
}

function encodeMo(catalog) {
  const entries = [...catalog.entries()]
    .map(([original, translation]) => ({
      original: Buffer.from(original, "utf8"),
      translation: Buffer.from(translation, "utf8"),
    }))
    .sort((left, right) => Buffer.compare(left.original, right.original));
  const count = entries.length;
  const headerBytes = 28;
  const tableBytes = count * 8;
  const originalDataOffset = headerBytes + tableBytes * 2;
  const originalBytes = entries.reduce((total, item) => total + item.original.length + 1, 0);
  const translationDataOffset = originalDataOffset + originalBytes;
  const translationBytes = entries.reduce((total, item) => total + item.translation.length + 1, 0);
  const output = Buffer.alloc(translationDataOffset + translationBytes);

  output.writeUInt32LE(0x950412de, 0);
  output.writeUInt32LE(0, 4);
  output.writeUInt32LE(count, 8);
  output.writeUInt32LE(headerBytes, 12);
  output.writeUInt32LE(headerBytes + tableBytes, 16);
  output.writeUInt32LE(0, 20);
  output.writeUInt32LE(0, 24);

  let originalOffset = originalDataOffset;
  let translationOffset = translationDataOffset;
  for (let index = 0; index < entries.length; index += 1) {
    const item = entries[index];
    output.writeUInt32LE(item.original.length, headerBytes + index * 8);
    output.writeUInt32LE(originalOffset, headerBytes + index * 8 + 4);
    output.writeUInt32LE(item.translation.length, headerBytes + tableBytes + index * 8);
    output.writeUInt32LE(translationOffset, headerBytes + tableBytes + index * 8 + 4);
    item.original.copy(output, originalOffset);
    item.translation.copy(output, translationOffset);
    originalOffset += item.original.length + 1;
    translationOffset += item.translation.length + 1;
  }
  return output;
}

