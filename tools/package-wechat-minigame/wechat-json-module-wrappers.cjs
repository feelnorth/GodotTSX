"use strict";

const fs = require("node:fs");
const path = require("node:path");

const PACKED_ARRAY_TAG_PATTERN = /^packed-[a-z0-9]+-array$/;

function installJsonModuleWrappers(rootDir, options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const wrappers = [];
  visit(resolvedRoot);
  installCompactRuntimeWrappers(resolvedRoot, wrappers, options);
  return wrappers.sort();

  function visit(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const filePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        visit(filePath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".json")) {
        continue;
      }
      if (options.omitManifestJsonJsWrappers === true && entry.name.endsWith(".manifest.json")) {
        continue;
      }
      const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
      writeJsonJsWrapper(`${filePath}.js`, value);
      wrappers.push(path.relative(resolvedRoot, `${filePath}.js`).replace(/\\/g, "/"));
    }
  }
}

function installCompactRuntimeWrappers(resolvedRoot, wrappers, options = {}) {
  const typedModelPath = path.join(resolvedRoot, "generated", "godot-typed-object-model.manifest.json");
  if (fs.existsSync(typedModelPath)) {
    const rawModel = JSON.parse(fs.readFileSync(typedModelPath, "utf8"));
    const compactModel = createCompactTypedObjectModel(rawModel, options);
    const runtimeWrapperPath = path.join(resolvedRoot, "generated", "godot-typed-object-model.runtime.json.js");
    writeJsonJsWrapper(runtimeWrapperPath, compactModel);
    wrappers.push(path.relative(resolvedRoot, runtimeWrapperPath).replace(/\\/g, "/"));
  }

  const fullApiPath = path.join(resolvedRoot, "generated", "godot-full-api-abi.manifest.json");
  if (fs.existsSync(fullApiPath)) {
    const rawFullApi = JSON.parse(fs.readFileSync(fullApiPath, "utf8"));
    const compactFullApi = {
      schemaVersion: rawFullApi.schemaVersion || 1,
      runtimeCompact: true,
    };
    const runtimeWrapperPath = path.join(resolvedRoot, "generated", "godot-full-api-abi.runtime.json.js");
    writeJsonJsWrapper(runtimeWrapperPath, compactFullApi);
    wrappers.push(path.relative(resolvedRoot, runtimeWrapperPath).replace(/\\/g, "/"));
  }
}

function createCompactTypedObjectModel(rawModel, options = {}) {
  const compactClasses = {};
  const allowedSet = Array.isArray(options.allowedClasses) && options.allowedClasses.length > 0
    ? new Set(options.allowedClasses)
    : null;
  const sourceClasses = rawModel && rawModel.classes && typeof rawModel.classes === "object"
    ? rawModel.classes
    : {};
  for (const [className, entry] of Object.entries(sourceClasses)) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    if (allowedSet && !allowedSet.has(className)) {
      continue;
    }
    const methods = compactCallableMembers(entry.methods, "methodId");
    const properties = compactPropertyMembers(entry.properties);
    const signals = compactCallableMembers(entry.signals, "signalId");
    const constructible = entry.constructible === true;
    if (!constructible && !methods && !properties && !signals) {
      continue;
    }
    const compactEntry = {
      classId: Number(entry.classId) >>> 0,
    };
    if (constructible) {
      compactEntry.constructible = true;
    }
    if (methods) {
      compactEntry.methods = methods;
    }
    if (properties) {
      compactEntry.properties = properties;
    }
    if (signals) {
      compactEntry.signals = signals;
    }
    compactClasses[className] = compactEntry;
  }
  const parentClassIds = {};
  for (const [, entry] of Object.entries(sourceClasses)) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const childId = Number(entry.classId) >>> 0;
    const parentName = typeof entry.inherits === "string" ? entry.inherits : "";
    const parentEntry = parentName ? sourceClasses[parentName] : null;
    const parentId = parentEntry ? Number(parentEntry.classId) >>> 0 : 0;
    if (childId > 0 && parentId > 0 && parentId !== childId) {
      parentClassIds[childId] = parentId;
    }
  }
  return {
    schemaVersion: rawModel && rawModel.schemaVersion ? rawModel.schemaVersion : 1,
    runtimeCompact: true,
    classes: compactClasses,
    parentClassIds,
  };
}

function compactCallableMembers(collection, idField) {
  if (!collection || typeof collection !== "object") {
    return null;
  }
  const result = {};
  let count = 0;
  for (const [memberName, member] of Object.entries(collection)) {
    if (!member || !Array.isArray(member.arguments) || member.arguments.length === 0) {
      continue;
    }
    const tags = member.arguments.map(arg => {
      const tag = String((arg && (arg.tag || arg.typeTag)) || "");
      return PACKED_ARRAY_TAG_PATTERN.test(tag) ? tag : "";
    });
    if (!tags.some(Boolean)) {
      continue;
    }
    result[memberName] = {
      [idField]: Number(member[idField]) >>> 0,
      arguments: tags.map(tag => (tag ? { tag } : {})),
    };
    count += 1;
  }
  return count > 0 ? result : null;
}

function compactPropertyMembers(collection) {
  if (!collection || typeof collection !== "object") {
    return null;
  }
  const result = {};
  let count = 0;
  for (const [propName, prop] of Object.entries(collection)) {
    const tag = String((prop && (prop.tag || prop.typeTag)) || "");
    if (!PACKED_ARRAY_TAG_PATTERN.test(tag)) {
      continue;
    }
    result[propName] = {
      propertyId: Number(prop.propertyId) >>> 0,
      tag,
    };
    count += 1;
  }
  return count > 0 ? result : null;
}

function writeJsonJsWrapper(wrapperPath, value) {
  const serialized = JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  fs.writeFileSync(wrapperPath, `"use strict";\nmodule.exports = ${serialized};\n`, "utf8");
}

module.exports = {
  createCompactTypedObjectModel,
  installJsonModuleWrappers,
};
