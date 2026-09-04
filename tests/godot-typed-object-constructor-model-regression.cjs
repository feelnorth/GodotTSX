#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  readGeneratedTypedBindingsFromDirectory,
} = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const fixtureRoot = path.join(root, ".generated-checks", "godot-typed-object-constructor-model");
const outputRoot = path.join(fixtureRoot, "out");
const apiPath = path.join(fixtureRoot, "api.json");
const exposurePath = path.join(fixtureRoot, "exposure.json");

fs.rmSync(fixtureRoot, { recursive: true, force: true });
fs.mkdirSync(outputRoot, { recursive: true });

writeJson(apiPath, {
  classes: [
    {
      name: "Node",
      inherits: null,
      apiType: "core",
      isAbstract: false,
      isInstantiable: true,
      isRefcounted: false,
      methods: [],
      properties: [],
      signals: [],
      enums: [],
      constants: [],
    },
    {
      name: "AbstractBase",
      inherits: null,
      apiType: "core",
      isAbstract: false,
      isInstantiable: false,
      isRefcounted: false,
      methods: [],
      properties: [],
      signals: [],
      enums: [],
      constants: [],
    },
    {
      name: "Factory",
      inherits: null,
      apiType: "core",
      isAbstract: false,
      isInstantiable: false,
      isRefcounted: false,
      methods: [
        {
          name: "get_abstract",
          returnType: "AbstractBase",
          arguments: [],
          isConst: false,
          isVararg: false,
          isStatic: false,
          isVirtual: false,
        },
      ],
      properties: [],
      signals: [],
      enums: [],
      constants: [],
    },
  ],
});

writeJson(exposurePath, {
  schemaVersion: 1,
  failClosed: true,
  classIds: {
    Node: 1,
    AbstractBase: 2,
    Factory: 3,
  },
  methodIds: {
    "Factory.get_abstract": 10,
  },
  propertyIds: {},
  signalIds: {},
  classes: {
    Node: {
      methods: [],
      properties: [],
      signals: [],
    },
    AbstractBase: {
      methods: [],
      properties: [],
      signals: [],
    },
    Factory: {
      methods: ["get_abstract"],
      properties: [],
      signals: [],
    },
  },
  singletons: ["Factory"],
});

childProcess.execFileSync(
  process.execPath,
  [
    path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
    apiPath,
    outputRoot,
    exposurePath,
  ],
  { cwd: root, stdio: "pipe" }
);

const objectModel = readJson(path.join(outputRoot, "godot-typed-object-model.manifest.json"));
assert.equal(objectModel.classes.Node.constructible, true, "instantiable registry class must stay constructible.");
assert.equal(
  objectModel.classes.AbstractBase.constructible,
  false,
  "registry isInstantiable=false must override legacy exposure constructor defaults."
);

const declaration = readText(path.join(outputRoot, "godot.typed.generated.d.ts"));
assert.match(extractClassBlock(declaration, "Node"), /\n  constructor\(\);/);
assert.match(
  extractClassBlock(declaration, "AbstractBase"),
  /\n  protected constructor\(objectHandle: TypedObjectHandle \| NativeTypedGodotObject, classId\?: number\);/
);
assert.doesNotMatch(extractClassBlock(declaration, "AbstractBase"), /\n  constructor\(\);/);

const facade = readText(path.join(outputRoot, "godot.typed.generated.ts"));
assert.match(extractClassBlock(facade, "Node"), /bridge\.constructObject\(classId, "Node"\)/);
assert.match(extractClassBlock(facade, "AbstractBase"), /protected constructor/);
assert.match(extractClassBlock(facade, "AbstractBase"), /Godot class AbstractBase is not constructible/);
assert.doesNotMatch(extractClassBlock(facade, "AbstractBase"), /bridge\.constructObject\(classId, "AbstractBase"\)/);
assert.match(extractClassBlock(facade, "Factory"), /wrapTypedGodotObject\(AbstractBase,/);
assert.doesNotMatch(extractClassBlock(facade, "Factory"), /new AbstractBase\(/);

const generatedHeader = readText(path.join(outputRoot, "godot_typed_bindings.h"));
const generatedCpp = readGeneratedTypedBindingsFromDirectory(outputRoot);
assert.doesNotMatch(generatedHeader, /jsb_typed_construct_AbstractBase/);
assert.doesNotMatch(generatedCpp, /jsb_typed_construct_AbstractBase/);
assert.doesNotMatch(generatedCpp, /memnew\(AbstractBase\)/);
assert.doesNotMatch(generatedCpp, /register_constructor\(JSB_CLASS_ABSTRACTBASE/);
assert.match(generatedCpp, /register_constructor\(JSB_CLASS_NODE, jsb_typed_construct_Node\)/);

console.log("Godot typed object constructor model regression passed.");

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function readJson(filePath) {
  return JSON.parse(readText(filePath));
}

function readText(filePath) {
  assert.ok(fs.existsSync(filePath), `expected generated file: ${filePath}`);
  return fs.readFileSync(filePath, "utf8");
}

function extractClassBlock(source, className) {
  const pattern = new RegExp(`export (?:declare )?class ${className}[^\\{]*\\{([\\s\\S]*?)\\n\\}`, "m");
  const match = source.match(pattern);
  assert.ok(match, `expected class block for ${className}`);
  return match[0];
}
