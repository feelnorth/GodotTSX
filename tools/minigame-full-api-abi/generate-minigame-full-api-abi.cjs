#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const fastPathPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const outDir = path.join(root, "mini-game-host/shared-sdk/generated");
const outPath = path.join(outDir, "godot-full-api-abi.manifest.json");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const fastPath = JSON.parse(fs.readFileSync(fastPathPath, "utf8"));
const typedMembers = new Set((fastPath.typedFastPathMembers || []).map((item) => item.member));
const methodBindBindingMembers = new Set(
  [
    ...(fastPath.methodBindSignatureFamilyCandidates || []),
    ...(fastPath.nativeDirectPropertyMembers || []),
    ...(fastPath.methodBindVariantCallCandidates || []),
  ].map((item) => item.member),
);

const classes = {};
let totalMethods = 0;
let totalProperties = 0;
let totalSignals = 0;
let typedAbiMembers = 0;
let genericVariantAbiMembers = 0;

for (const cls of registry.classes || []) {
  const classEntry = {
    inherits: cls.inherits || null,
    methods: {},
    properties: {},
    signals: {},
  };
  for (const method of cls.methods || []) {
    const key = `${cls.name}.${method.name}`;
    classEntry.methods[method.name] = memberEntry(key, "method", method.returnType, method.arguments);
    totalMethods += 1;
  }
  for (const property of cls.properties || []) {
    const key = `${cls.name}.${property.name}`;
    classEntry.properties[property.name] = memberEntry(key, "property", property.type, []);
    classEntry.properties[property.name].getter = property.getter || null;
    classEntry.properties[property.name].setter = property.setter || null;
    totalProperties += 1;
  }
  for (const signal of cls.signals || []) {
    const key = `${cls.name}.${signal.name}`;
    classEntry.signals[signal.name] = memberEntry(key, "signal", "void", signal.arguments);
    totalSignals += 1;
  }
  classes[cls.name] = classEntry;
}

const manifest = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  sourceRegistry: {
    kind: registry.apiSource?.kind || "unknown",
    path: registry.apiSource?.path || "",
    classCount: Object.keys(classes).length,
    totalMethods,
    totalProperties,
    totalSignals,
  },
  typedAbi: {
    path: "typed-abi",
    buffer: "typed-array-or-wasm-memory",
    batch: true,
    methodBindBindingMembers: Array.from(methodBindBindingMembers).sort(),
    memberCount: typedAbiMembers,
  },
  genericVariantAbi: {
    path: "generic-variant-abi",
    codec: "variant-compatible",
    batch: true,
    memberCount: genericVariantAbiMembers,
  },
  classes,
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Mini-game full API ABI manifest generated: ${path.relative(root, outPath)}`);

function memberEntry(key, kind, valueType, args) {
  const typed = typedMembers.has(key);
  if (typed) {
    typedAbiMembers += 1;
  } else {
    genericVariantAbiMembers += 1;
  }
  return {
    kind,
    path: typed ? "typed-abi" : "generic-variant-abi",
    valueType: valueType || "Variant",
    arguments: (args || []).map((arg) => ({
      name: arg.name,
      type: arg.type || "Variant",
      defaultValue: Object.prototype.hasOwnProperty.call(arg, "defaultValue") ? arg.defaultValue : null,
    })),
  };
}
