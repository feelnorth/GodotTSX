#!/usr/bin/env node
"use strict";

const MAX_DEPTH = 128;
const MAX_NODES = 250000;

function parseStrictJson(source, label = "JSON input") {
  if (typeof source !== "string") {
    throw new TypeError(`${label} must be a string`);
  }
  let index = 0;
  let nodeCount = 0;

  const fail = message => {
    throw new SyntaxError(`${label} ${message} at offset ${index}`);
  };
  const skipWhitespace = () => {
    while (index < source.length && /[\u0009\u000a\u000d\u0020]/u.test(source[index])) index += 1;
  };
  const countNode = depth => {
    if (depth > MAX_DEPTH) fail(`exceeds maximum depth ${MAX_DEPTH}`);
    nodeCount += 1;
    if (nodeCount > MAX_NODES) fail(`exceeds maximum node count ${MAX_NODES}`);
  };
  const parseStringToken = () => {
    if (source[index] !== '"') fail("expected a string");
    const start = index;
    index += 1;
    while (index < source.length) {
      const code = source.charCodeAt(index);
      if (code === 0x22) {
        index += 1;
        return JSON.parse(source.slice(start, index));
      }
      if (code < 0x20) fail("contains an unescaped control character");
      if (code !== 0x5c) {
        index += 1;
        continue;
      }
      index += 1;
      if (index >= source.length) fail("contains an unterminated escape");
      const escape = source[index];
      if (escape === "u") {
        const hex = source.slice(index + 1, index + 5);
        if (!/^[0-9a-fA-F]{4}$/u.test(hex)) fail("contains an invalid unicode escape");
        index += 5;
      } else if ('"\\/bfnrt'.includes(escape)) {
        index += 1;
      } else {
        fail("contains an invalid escape");
      }
    }
    fail("contains an unterminated string");
  };
  const parseNumber = () => {
    const match = source.slice(index).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u);
    if (!match) fail("contains an invalid number");
    index += match[0].length;
  };
  const parseLiteral = literal => {
    if (!source.startsWith(literal, index)) fail(`expected ${literal}`);
    index += literal.length;
  };
  const parseValue = depth => {
    skipWhitespace();
    countNode(depth);
    const token = source[index];
    if (token === "{") {
      index += 1;
      skipWhitespace();
      const keys = new Set();
      if (source[index] === "}") {
        index += 1;
        return;
      }
      for (;;) {
        skipWhitespace();
        const key = parseStringToken();
        if (keys.has(key)) {
          throw new SyntaxError(`${label} contains duplicate JSON object key ${JSON.stringify(key)} at offset ${index}`);
        }
        keys.add(key);
        skipWhitespace();
        if (source[index] !== ":") fail("expected ':' after an object key");
        index += 1;
        parseValue(depth + 1);
        skipWhitespace();
        if (source[index] === "}") {
          index += 1;
          return;
        }
        if (source[index] !== ",") fail("expected ',' or '}' in an object");
        index += 1;
      }
    }
    if (token === "[") {
      index += 1;
      skipWhitespace();
      if (source[index] === "]") {
        index += 1;
        return;
      }
      for (;;) {
        parseValue(depth + 1);
        skipWhitespace();
        if (source[index] === "]") {
          index += 1;
          return;
        }
        if (source[index] !== ",") fail("expected ',' or ']' in an array");
        index += 1;
      }
    }
    if (token === '"') {
      parseStringToken();
      return;
    }
    if (token === "t") return parseLiteral("true");
    if (token === "f") return parseLiteral("false");
    if (token === "n") return parseLiteral("null");
    parseNumber();
  };

  parseValue(0);
  skipWhitespace();
  if (index !== source.length) fail("contains trailing content");
  return JSON.parse(source);
}

module.exports = { parseStrictJson };
