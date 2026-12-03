"use strict";

const fs = require("node:fs");
const path = require("node:path");

function loadStructuredDictionarySchema(root) {
  const schemaPath = path.join(root, "tools/godot-structured-dictionary-schema/structured-dictionary-schema.json");
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  validateSchema(schema, schemaPath);
  return {
    typeImports: [...schema.typeImports],
    memberTypes: new Map(Object.entries(schema.memberTypes)),
    argumentTypes: new Map(Object.entries(schema.argumentTypes)),
  };
}

function validateSchema(schema, schemaPath) {
  if (schema.schemaVersion !== 1) {
    throw new Error(`${schemaPath}: unsupported schemaVersion ${schema.schemaVersion}`);
  }
  if (!Array.isArray(schema.typeImports)) {
    throw new Error(`${schemaPath}: typeImports must be an array`);
  }
  if (!schema.memberTypes || typeof schema.memberTypes !== "object" || Array.isArray(schema.memberTypes)) {
    throw new Error(`${schemaPath}: memberTypes must be an object`);
  }
  if (!schema.argumentTypes || typeof schema.argumentTypes !== "object" || Array.isArray(schema.argumentTypes)) {
    throw new Error(`${schemaPath}: argumentTypes must be an object`);
  }
  assertNoDuplicate(schema.typeImports, "typeImports", schemaPath);
  for (const [key, value] of [...Object.entries(schema.memberTypes), ...Object.entries(schema.argumentTypes)]) {
    if (!key || typeof value !== "string" || !value) {
      throw new Error(`${schemaPath}: invalid schema entry ${JSON.stringify([key, value])}`);
    }
  }
}

function assertNoDuplicate(values, label, schemaPath) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`${schemaPath}: duplicate ${label} value ${value}`);
    }
    seen.add(value);
  }
}

module.exports = { loadStructuredDictionarySchema };
