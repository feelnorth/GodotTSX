#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const report = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const typedAbi = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fullAbi = readJson("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedTs = read("js-core/generated/godot.typed.generated.ts");

const required = [
  {
    className: "MultiplayerSpawner",
    methodName: "set_spawn_function",
    cppMethod: "set_spawn_function",
    returnTag: "void",
    argumentTags: ["callable"],
  },
  {
    className: "MultiplayerSpawner",
    methodName: "get_spawn_function",
    cppMethod: "get_spawn_function",
    returnTag: "callable",
    argumentTags: [],
  },
  {
    className: "SceneMultiplayer",
    methodName: "set_auth_callback",
    cppMethod: "set_auth_callback",
    returnTag: "void",
    argumentTags: ["callable"],
  },
  {
    className: "SceneMultiplayer",
    methodName: "get_auth_callback",
    cppMethod: "get_auth_callback",
    returnTag: "callable",
    argumentTags: [],
  },
  {
    className: "JSONRPC",
    methodName: "set_method",
    cppMethod: "set_method",
    returnTag: "void",
    argumentTags: ["string", "callable"],
  },
  {
    className: "TextEdit",
    methodName: "set_tooltip_request_func",
    cppMethod: "set_tooltip_request_func",
    returnTag: "void",
    argumentTags: ["callable"],
  },
  {
    className: "RenderingServer",
    methodName: "request_frame_drawn_callback",
    cppMethod: "request_frame_drawn_callback",
    returnTag: "void",
    argumentTags: ["callable"],
  },
];

function memberKey(item) {
  return `${item.className}.${item.methodName}`;
}

function generatedFunctionBlock(functionName) {
  const marker = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedTyped.indexOf(marker);
  assert.notEqual(start, -1, `missing generated function ${functionName}`);
  const next = generatedTyped.indexOf("\nJsBradgeTypedCallResult ", start + marker.length);
  return generatedTyped.slice(start, next === -1 ? generatedTyped.length : next);
}

function functionNameFor(item) {
  return `jsb_typed_call_${item.className}_${item.methodName}`;
}

const typedMembers = new Map((report.typedFastPathMembers || []).map((entry) => [entry.member, entry]));
const nativeDirectMembers = new Map((report.nativeDirectCallMembers || []).map((entry) => [entry.member, entry]));
const genericMembers = new Map((report.genericVariantMembers || []).map((entry) => [entry.member, entry]));

for (const item of required) {
  const member = memberKey(item);
  const typedEntry = typedMembers.get(member);
  const nativeDirectEntry = nativeDirectMembers.get(member);

  assert.equal(
    typedEntry?.reason,
    "callable-variant-slot-signature-is-static",
    `${member} must be proven as a Callable variant-slot typed fast path.`,
  );
  assert.equal(
    nativeDirectEntry?.reason,
    "native-direct-callable-variant-slot-method-call",
    `${member} must be emitted as a native direct Callable method call.`,
  );
  assert.ok(!genericMembers.has(member), `${member} must not remain on generic Variant ABI path.`);

  const manifestMethod = typedAbi.classes?.[item.className]?.methods?.[item.methodName];
  assert.equal(manifestMethod?.path, "typed-fast-path", `${member} must be typed-fast-path in typed ABI manifest.`);
  assert.equal(manifestMethod?.returnTag, item.returnTag, `${member} must expose return tag ${item.returnTag}.`);
  assert.deepEqual(
    (manifestMethod?.arguments || []).map((arg) => arg.tag),
    item.argumentTags,
    `${member} must expose expected Callable argument tags.`,
  );

  const fullAbiMethod = fullAbi.classes?.[item.className]?.methods?.[item.methodName];
  assert.equal(fullAbiMethod?.path, "typed-abi", `${member} must be typed-abi in mini-game full API manifest.`);

  const block = generatedFunctionBlock(functionNameFor(item));
  assert.match(block, new RegExp(`target->${item.cppMethod}\\(`), `${member} must call the typed C++ method directly.`);
  assert.doesNotMatch(block, /target->callv\(StringName/, `${member} must not use target->callv generic dispatch.`);
  if (item.argumentTags.includes("callable")) {
    assert.match(block, /\bCallable\s+[A-Za-z0-9_]+;/, `${member} must declare a real Callable local.`);
    assert.match(block, /JsBradgeTypedValueCodec::to_variant\(args\[\d+\]\)/, `${member} must decode Callable from typed value to Variant.`);
    assert.match(block, /get_type\(\)\s*!=\s*Variant::CALLABLE/, `${member} must validate Variant::CALLABLE.`);
    assert.match(block, /=\s*Callable\([A-Za-z0-9_]+_variant\);/, `${member} must materialize a Godot Callable.`);
  }
  if (item.returnTag === "callable") {
    assert.match(block, /\bCallable\s+ret\b/, `${member} must store Callable return as a real Callable.`);
    assert.match(block, /typed_return\.kind\s*=\s*JsBradgeTypedReturnKind::VARIANT_SLOW_PATH/, `${member} must return Callable through complex Variant slot.`);
    assert.match(block, /typed_return\.variant_slow_path\s*=\s*Variant\(ret\)/, `${member} must wrap Callable return with Variant(ret).`);
  }
}

assert.match(
  generatedTs,
  /setSpawnFunction2\(spawnFunction: CallableVariant \| GodotCallableFunction\): void/,
  "Generated TS must expose Callable arguments as CallableVariant | GodotCallableFunction.",
);
assert.match(
  generatedTs,
  /getSpawnFunction2\(\): CallableVariant \| GodotCallableFunction/,
  "Generated TS must expose Callable returns as CallableVariant | GodotCallableFunction.",
);

console.log("Godot Callable variant-slot direct binding regression passed.");
