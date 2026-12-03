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
const routes = JSON.parse(fs.readFileSync(path.join(root,
  "native/jsbradge_runtime/generated/godot-native-method-routes.manifest.json"), "utf8"));
const migrated = new Set(routes.routes.filter(item => item.route === "native-slots")
  .map(item => `jsb_typed_call_${item.className}_${item.methodName}`));
assert.equal(migrated.size, routes.nativeMethodCount);
// 迁移的函数仅在非 V8 历史分支；由新生成门证明它们从 Windows 生产中排除。
require("./v8-native-slot-generation-regression.cjs");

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

const allSourceHostFunctions = functions.filter((item) =>
  item.body.includes("jsbradge_engine_typed_host()"),
);
const migratedHostFunctions = allSourceHostFunctions.filter(item => migrated.has(item.name));
assert.equal(functions.filter(item => migrated.has(item.name)).length, migrated.size,
  "每条 migrated API 必须有且仅有一份已退出 Windows 的历史 typed 胶水");
// 少量旧标量 thunk 经专用 helper 调 Host，函数自身没有 host marker；不能漏算或重复算。
assert.ok(migratedHostFunctions.length <= migrated.size);
const hostFunctions = allSourceHostFunctions.filter(item => !migrated.has(item.name));
assert.ok(hostFunctions.length > 0, "属性/静态/事务等保留 Host 路线不可丢失");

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
  `Windows V8 wrapperless 门禁通过：${migrated.size} 个共享 native-slot API；${hostFunctions.length} 个保留 Host thunk，Object 参数 raw 解码 ${hostFunctions.filter((item) => objectArgumentDecoder.test(item.body)).length} 个。`,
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
