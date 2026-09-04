#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  readRepositoryGeneratedTypedBindings,
} = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(
  path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8",
);
const generated = readRepositoryGeneratedTypedBindings(root);

// The Engine Typed Host branch must consume the stable raw owner first. Any
// wrapper materialization before that branch turns the generic path back into
// the old wrapper-first architecture and silently erodes the whole API.
const functionPattern = /^[ \t]*(?:JsBradgeTypedCallResult|bool|void|static\s+bool|static\s+JsBradgeTypedCallResult)\s+(jsb_typed_[A-Za-z0-9_]+)\s*\([^;{]*\)\s*\{/gmu;
const functions = [];
let match;
while ((match = functionPattern.exec(generated)) !== null) {
  const open = match.index + match[0].lastIndexOf("{");
  const end = findMatchingBrace(generated, open);
  assert.notEqual(end, -1, `${match[1]} has an unterminated body`);
  functions.push({
    name: match[1],
    body: generated.slice(match.index, end),
  });
}

const hostFunctions = functions.filter((item) =>
  item.body.includes("jsbradge_engine_typed_host()"),
);
assert.ok(hostFunctions.length >= 30000, `Engine Typed Host coverage unexpectedly shrank: ${hostFunctions.length}`);

const wrapperBeforeHost = /(?:require_validated_receiver_native_ptr\s*\(|decode_object_pointer\s*<|decode_validated_object_pointer\s*<|internal::get_object_instance_binding\s*\(|ObjectDB::|dynamic_cast\s*<|_gde_internal_constructor\s*\()/u;
const objectArgumentDecoder = /(?:decode_object_pointer|decode_validated_object_pointer)\s*</u;
const rawObjectDecoder = /(?:decode_validated_engine_object\s*\(|const\s+JsBradgeEngineObjectV1\s+engine_receiver)/u;
const wrapperFirst = [];
const objectArgumentWrapperFirst = [];

for (const item of hostFunctions) {
  const hostBranch = item.body.indexOf("if (engine_host_available) {");
  assert.ok(hostBranch >= 0, `${item.name} has a host marker without a dispatch branch`);
  const prefix = item.body.slice(0, hostBranch);
  if (wrapperBeforeHost.test(prefix)) wrapperFirst.push(item.name);

  // Object arguments are decoded once into raw Engine owners before dispatch;
  // the wrapper decoder is retained only in the non-Host fallback below.
  if (objectArgumentDecoder.test(item.body) &&
      (!rawObjectDecoder.test(prefix) || objectArgumentDecoder.test(prefix))) {
    objectArgumentWrapperFirst.push(item.name);
  }
}

assert.deepEqual(
  wrapperFirst,
  [],
  `generated Host thunks materialize wrappers before raw dispatch: ${wrapperFirst.slice(0, 20).join(", ")}`,
);
assert.deepEqual(
  objectArgumentWrapperFirst,
  [],
  `generated Object arguments fall back to wrapper decoding before raw dispatch: ${objectArgumentWrapperFirst.slice(0, 20).join(", ")}`,
);

// Keep the generator contract coupled to the generated result. This catches a
// future emitter change even when the checked-in generated files were not yet
// regenerated locally.
assert.match(generator, /rawObjectValues/u);
assert.match(generator, /rawObjectArguments/u);
assert.match(generator, /emitEngineTypedArgumentCarriers\s*\(/u);
assert.match(generator, /decode_validated_engine_object/u);

console.log(
  `Windows V8 generated Host wrapperless 门禁通过：${hostFunctions.length} 个 Host thunk，Object 参数 raw 解码 ${hostFunctions.filter((item) => objectArgumentDecoder.test(item.body)).length} 个。`,
);

function findMatchingBrace(source, open) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "/" && next === "/") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (character === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}" && --depth === 0) {
      return index + 1;
    }
  }
  return -1;
}
