#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  normalizeBuiltinClass,
  normalizeClass,
  normalizeConstant,
  normalizeEnum,
  normalizeUtilityFunction,
} = require("./normalize-extension-api.cjs");
const { writeCoverageReport } = require("./write-coverage-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultApiPath = path.join(root, ".tools/godot-cpp/gdextension/extension_api.json");
const fallbackApiPath = path.join(root, "godot-js-bridge-demo/extension_api.json");
const outputDir = path.join(root, ".generated/godot-full-api-registry");
const outputPath = path.join(outputDir, "godot-full-api-registry.json");
const coveragePath = path.join(outputDir, "godot-full-api-coverage.json");

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${label} '${filePath}': ${message}`);
  }
}

function resolveApiPath() {
  if (process.argv[2]) {
    return path.resolve(root, process.argv[2]);
  }
  if (fs.existsSync(defaultApiPath)) {
    return defaultApiPath;
  }
  return fallbackApiPath;
}

const apiPath = resolveApiPath();
const api = readJson(apiPath, "Godot extension API");
const classes = (api.classes || [])
  .map(normalizeClass)
  .filter((cls) => cls.name && cls.apiType !== "editor");
const singletons = api.singletons || [];
const globalEnums = (api.global_enums || api.globalEnums || []).map(normalizeEnum).filter((item) => item.name);
const globalConstants = (api.global_constants || api.globalConstants || [])
  .map(normalizeConstant)
  .filter((item) => item.name);
const utilityFunctions = (api.utility_functions || api.utilityFunctions || [])
  .map(normalizeUtilityFunction)
  .filter((item) => item.name);
const builtinClasses = (api.builtin_classes || api.builtinClasses || [])
  .map(normalizeBuiltinClass)
  .filter((item) => item.name);

const registry = {
  schemaVersion: 1,
  failClosed: true,
  apiSource: {
    kind: "real-godot-extension-api",
    path: path.relative(root, apiPath).replace(/\\/g, "/"),
    classCount: classes.length,
    globalEnumCount: globalEnums.length,
    globalConstantCount: globalConstants.length,
    utilityFunctionCount: utilityFunctions.length,
    builtinClassCount: builtinClasses.length,
  },
  classes,
  singletons,
  globalEnums,
  globalConstants,
  utilityFunctions,
  builtinClasses,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
writeCoverageReport(registry, coveragePath);
console.log(`Godot full API registry generated: ${path.relative(root, outputPath)}`);
