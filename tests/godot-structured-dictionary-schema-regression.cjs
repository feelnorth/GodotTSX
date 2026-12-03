#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const schemaPath = path.join(root, "tools/godot-structured-dictionary-schema/structured-dictionary-schema.json");
assert.ok(fs.existsSync(schemaPath), "structured dictionary schema config must exist");

const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
assert.equal(schema.schemaVersion, 1);
assert.ok(Array.isArray(schema.typeImports));
assert.ok(schema.typeImports.includes("GodotHttpHeadersDictionary"));
assert.ok(schema.typeImports.includes("GodotAudioTagsDictionary"));
assert.equal(schema.memberTypes["method:return:HTTPClient.get_response_headers_as_dictionary"], "GodotHttpHeadersDictionary");
assert.equal(schema.memberTypes["property:AudioStreamOggVorbis.tags"], "GodotAudioTagsDictionary");
assert.equal(schema.memberTypes["property:AudioStreamWAV.tags"], "GodotAudioTagsDictionary");
assert.equal(schema.argumentTypes["method:arg:AudioStreamOggVorbis.set_tags.tags"], "GodotAudioTagsDictionary");
assert.equal(schema.argumentTypes["method:arg:AudioStreamWAV.set_tags.tags"], "GodotAudioTagsDictionary");

assertNoDuplicateKeys(schema.typeImports, "typeImports");
assertNoDuplicateKeys(Object.keys(schema.memberTypes), "memberTypes");
assertNoDuplicateKeys(Object.keys(schema.argumentTypes), "argumentTypes");

const variantTypes = fs.readFileSync(path.join(root, "js-core/godot-variant-types.ts"), "utf8");
for (const typeName of schema.typeImports) {
  if (/^GodotDictionary<|^GodotArray</.test(typeName)) continue;
  assert.match(
    variantTypes,
    new RegExp(`export type ${escapeRegExp(typeName)}\\b`),
    `${typeName} must be exported from godot-variant-types.ts`,
  );
}

for (const generatorPath of [
  "tools/generate-godot-full-api/generate-godot-full-api.cjs",
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
]) {
  const source = fs.readFileSync(path.join(root, generatorPath), "utf8");
  assert.match(source, /loadStructuredDictionarySchema/, `${generatorPath} must load shared schema`);
  assert.doesNotMatch(source, /const STRUCTURED_DICTIONARY_MEMBER_TYPES = new Map\(\[/, `${generatorPath} must not keep a local member schema map`);
  assert.doesNotMatch(source, /const STRUCTURED_DICTIONARY_ARGUMENT_TYPES = new Map\(\[/, `${generatorPath} must not keep a local argument schema map`);
}

console.log("Godot structured dictionary schema regression passed.");

function assertNoDuplicateKeys(values, label) {
  const seen = new Set();
  for (const value of values) {
    assert.ok(!seen.has(value), `${label} contains duplicate key: ${value}`);
    seen.add(value);
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
