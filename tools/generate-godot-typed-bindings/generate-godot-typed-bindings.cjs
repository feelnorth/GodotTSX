#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function usage() {
  console.error(
    "Usage: node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs <api.json> <out-dir> <exposure.json>"
  );
}

function readJsonFile(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${label} JSON file '${filePath}': ${reason}`);
  }
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertFiniteNumber(value, description) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${description} must be a finite number.`);
  }
}

function pascal(value) {
  return String(value)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function camel(value) {
  const pascalValue = pascal(value);
  return pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1);
}

function cppSymbol(value) {
  return String(value)
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
}

function normalizeType(value) {
  if (!value) {
    return "void";
  }
  if (typeof value === "string") {
    return value;
  }
  return value.type || value.name || "void";
}

function tsType(value, exposedClassNames = new Set()) {
  const type = normalizeType(value);
  if (type === "void") return "void";
  if (type === "bool") return "boolean";
  if (type === "int" || type === "float") return "number";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (type === "Vector3") return "Vector3";
  if (exposedClassNames.has(type)) return type;
  return "GodotVariant";
}

function typeTag(value, exposedClassNames = new Set()) {
  const type = normalizeType(value);
  if (type === "void") return "void";
  if (type === "bool") return "bool";
  if (type === "int") return "int";
  if (type === "float") return "float";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (type === "Vector3") return "vector3";
  if (exposedClassNames.has(type)) return `class:${type}`;
  return "variant";
}

function getReturnType(method) {
  return normalizeType(method.return_value || method.return_type || method.returnValue);
}

function getArguments(method) {
  return Array.isArray(method.arguments) ? method.arguments : [];
}

function assertExposure(exposure) {
  if (exposure.schemaVersion !== 1) {
    throw new Error("Exposure schemaVersion must be 1.");
  }
  if (exposure.failClosed !== true) {
    throw new Error("Exposure failClosed must be true.");
  }
  if (!isObject(exposure.classIds)) {
    throw new Error("Exposure classIds must be an object.");
  }
  if (!isObject(exposure.methodIds)) {
    throw new Error("Exposure methodIds must be an object.");
  }
  if (!isObject(exposure.propertyIds)) {
    throw new Error("Exposure propertyIds must be an object.");
  }
  if (!isObject(exposure.classes)) {
    throw new Error("Exposure classes must be an object.");
  }
  if (exposure.singletons !== undefined && !Array.isArray(exposure.singletons)) {
    throw new Error("Exposure singletons must be an array when provided.");
  }

  for (const [className, classExposure] of Object.entries(exposure.classes)) {
    assertFiniteNumber(exposure.classIds[className], `Exposure classIds.${className}`);
    const exposedMethods = Array.isArray(classExposure.methods) ? classExposure.methods : [];
    const exposedProperties = Array.isArray(classExposure.properties) ? classExposure.properties : [];
    for (const methodName of exposedMethods) {
      assertFiniteNumber(
        exposure.methodIds[`${className}.${methodName}`],
        `Exposure methodIds.${className}.${methodName}`
      );
    }
    for (const propertyName of exposedProperties) {
      assertFiniteNumber(
        exposure.propertyIds[`${className}.${propertyName}`],
        `Exposure propertyIds.${className}.${propertyName}`
      );
    }
  }
}

function buildExposedClasses(api, exposure) {
  const apiClasses = new Map();
  for (const cls of api.classes || []) {
    apiClasses.set(cls.name, cls);
  }

  return Object.entries(exposure.classes).map(([className, classExposure]) => {
    const apiClass = apiClasses.get(className);
    if (!apiClass) {
      throw new Error(`Exposed class '${className}' was not found in API dump.`);
    }

    const methodsByName = new Map();
    for (const method of apiClass.methods || []) {
      const overloads = methodsByName.get(method.name) || [];
      overloads.push(method);
      methodsByName.set(method.name, overloads);
    }
    const propertiesByName = new Map((apiClass.properties || []).map((property) => [property.name, property]));
    const exposedMethods = classExposure.methods || [];
    const exposedProperties = classExposure.properties || [];

    return {
      name: className,
      inherits: apiClass.inherits,
      classId: exposure.classIds[className],
      methods: exposedMethods.map((methodName) => {
        const overloads = methodsByName.get(methodName) || [];
        const methodKey = `${className}.${methodName}`;
        if (overloads.length === 0) {
          throw new Error(`Exposed method '${methodKey}' was not found in API dump.`);
        }
        if (overloads.length > 1) {
          throw new Error(`Exposed overloaded method '${methodKey}' is ambiguous in API dump.`);
        }
        const method = overloads[0];
        const methodId = exposure.methodIds[methodKey];
        if (methodId === undefined) {
          throw new Error(`Missing method id for '${methodKey}'.`);
        }
        return { ...method, methodId };
      }),
      properties: exposedProperties.map((propertyName) => {
        const property = propertiesByName.get(propertyName);
        if (!property) {
          throw new Error(`Exposed property '${className}.${propertyName}' was not found in API dump.`);
        }
        const propertyId = exposure.propertyIds[`${className}.${propertyName}`];
        if (propertyId === undefined) {
          throw new Error(`Missing property id for '${className}.${propertyName}'.`);
        }
        return { ...property, propertyId };
      }),
    };
  });
}

function emitTsIds(classes) {
  const lines = [
    "export const GODOT_TYPED_CLASS_IDS = {",
    ...classes.map((cls) => `  ${cls.name}: ${cls.classId},`),
    "} as const;",
    "",
  ];
  return lines.join("\n");
}

function emitCppIds(classes) {
  const lines = [
    "#pragma once",
    "",
    "enum JsbTypedClassId {",
    ...classes.map((cls) => `  JSB_CLASS_${cppSymbol(cls.name)} = ${cls.classId},`),
    "};",
    "",
  ];
  return lines.join("\n");
}

function emitCppHeader(classes) {
  const lines = [
    "#pragma once",
    "",
    '#include "godot_typed_binding_ids.h"',
    "",
    "namespace jsb::typed {",
    "",
    "struct JsbTypedCallContext;",
    "",
  ];

  for (const cls of classes) {
    for (const method of cls.methods) {
      lines.push(`void jsb_typed_call_${cls.name}_${method.name}(JsbTypedCallContext *context);`);
    }
  }

  lines.push("", "} // namespace jsb::typed", "");
  return lines.join("\n");
}

function emitCpp(classes) {
  const lines = [
    '#include "godot_typed_bindings.h"',
    "",
    "#include <godot_cpp/core/class_db.hpp>",
    "#include <godot_cpp/core/method_bind.hpp>",
    "",
    "namespace jsb::typed {",
    "",
    "struct JsbTypedCallContext {",
    "  void *instance;",
    "  const void **args;",
    "  void *ret;",
    "};",
    "",
  ];

  for (const cls of classes) {
    for (const method of cls.methods) {
      lines.push(`void jsb_typed_call_${cls.name}_${method.name}(JsbTypedCallContext *context) {`);
      lines.push(`  // Typed ABI method id: ${method.methodId}`);
      lines.push("  if (!context || !context->instance) {");
      lines.push("    return;");
      lines.push("  }");
      lines.push(`  godot::MethodBind *method = godot::ClassDB::get_method(${JSON.stringify(cls.name)}, ${JSON.stringify(method.name)});`);
      lines.push("  if (!method) {");
      lines.push("    return;");
      lines.push("  }");
      lines.push("  method->ptrcall(context->instance, context->args, context->ret);");
      lines.push("}");
      lines.push("");
    }
  }

  lines.push("} // namespace jsb::typed", "");
  return lines.join("\n");
}

function emitTsFacade(classes, exposedClassNames) {
  const lines = [
    "import { GODOT_TYPED_CLASS_IDS } from \"./godot.typed.ids\";",
    "",
    "export type GodotVariant = unknown;",
    "export type Vector3 = { x: number; y: number; z: number };",
    "",
    "void GODOT_TYPED_CLASS_IDS;",
    "",
  ];

  for (const cls of classes) {
    const parent = exposedClassNames.has(cls.inherits) ? ` extends ${cls.inherits}` : "";
    lines.push(`export class ${cls.name}${parent} {`);
    lines.push(`  static readonly typedClassId = GODOT_TYPED_CLASS_IDS.${cls.name};`);
    if (cls.methods.length === 0 && cls.properties.length === 0) {
      lines.push("  // No exposed typed members.");
    }
    for (const property of cls.properties) {
      lines.push(`  declare ${camel(property.name)}: ${tsType(property.type, exposedClassNames)};`);
    }
    for (const method of cls.methods) {
      const args = getArguments(method)
        .map((arg, index) => {
          const name = arg.name ? camel(arg.name) : `arg${index}`;
          return `${name}: ${tsType(arg.type, exposedClassNames)}`;
        })
        .join(", ");
      lines.push(`  ${camel(method.name)}(${args}): ${tsType(getReturnType(method), exposedClassNames)} {`);
      lines.push(`    throw new Error("Typed Godot binding '${cls.name}.${method.name}' is provided by the runtime.");`);
      lines.push("  }");
    }
    lines.push("}");
    lines.push("");
  }

  return lines.join("\n");
}

function emitManifest(classes, exposure, exposedClassNames) {
  const manifestClasses = {};
  for (const cls of classes) {
    manifestClasses[cls.name] = {
      classId: cls.classId,
      inherits: cls.inherits || null,
      methods: {},
      properties: {},
    };
    for (const method of cls.methods) {
      manifestClasses[cls.name].methods[method.name] = {
        methodId: method.methodId,
        returnType: tsType(getReturnType(method), exposedClassNames),
        returnTag: typeTag(getReturnType(method), exposedClassNames),
        arguments: getArguments(method).map((arg) => ({
          name: arg.name,
          type: tsType(arg.type, exposedClassNames),
          tag: typeTag(arg.type, exposedClassNames),
        })),
      };
    }
    for (const property of cls.properties) {
      manifestClasses[cls.name].properties[property.name] = {
        propertyId: property.propertyId,
        type: tsType(property.type, exposedClassNames),
        tag: typeTag(property.type, exposedClassNames),
      };
    }
  }

  return JSON.stringify(
    {
      schemaVersion: 1,
      failClosed: true,
      classes: manifestClasses,
      singletons: exposure.singletons || [],
    },
    null,
    2
  ) + "\n";
}

function isJsBradgeRepoRoot(outputRoot) {
  const packagePath = path.join(outputRoot, "package.json");
  if (!fs.existsSync(packagePath)) {
    return false;
  }
  try {
    const packageJson = readJsonFile(packagePath, "output package");
    return (
      packageJson.name === "jsbradge" &&
      fs.existsSync(path.join(outputRoot, "js-core")) &&
      fs.existsSync(path.join(outputRoot, "native", "jsbradge_runtime")) &&
      fs.existsSync(path.join(outputRoot, "mini-game-host", "shared-sdk"))
    );
  } catch {
    return false;
  }
}

function emitReport(classes, exposure) {
  const generatedMethods = classes.reduce((total, cls) => total + cls.methods.length, 0);
  const generatedProperties = classes.reduce((total, cls) => total + cls.properties.length, 0);
  return JSON.stringify(
    {
      schemaVersion: 1,
      failClosed: exposure.failClosed,
      generatedClasses: classes.length,
      generatedMethods,
      generatedProperties,
    },
    null,
    2
  ) + "\n";
}

function main() {
  const [, , apiPath, outDir, exposurePath] = process.argv;
  if (!apiPath || !outDir || !exposurePath) {
    usage();
    process.exit(1);
  }

  const api = readJsonFile(apiPath, "api");
  const exposure = readJsonFile(exposurePath, "exposure");
  assertExposure(exposure);

  const classes = buildExposedClasses(api, exposure);
  const exposedClassNames = new Set(classes.map((cls) => cls.name));

  const outputRoot = path.resolve(outDir);
  const isRepoRoot = isJsBradgeRepoRoot(outputRoot);
  const tsOutDir = isRepoRoot ? path.join(outputRoot, "js-core", "generated") : outputRoot;
  const nativeOutDir = isRepoRoot ? path.join(outputRoot, "native", "jsbradge_runtime", "generated") : outputRoot;
  const minigameOutDir = isRepoRoot ? path.join(outputRoot, "mini-game-host", "shared-sdk", "generated") : outputRoot;
  const reportOutDir = isRepoRoot ? path.join(outputRoot, ".generated", "godot-typed-bindings") : outputRoot;
  for (const dir of [tsOutDir, nativeOutDir, minigameOutDir, reportOutDir]) fs.mkdirSync(dir, { recursive: true });

  const outputs = {
    [path.join(tsOutDir, "godot.typed.ids.ts")]: emitTsIds(classes),
    [path.join(tsOutDir, "godot.typed.generated.ts")]: emitTsFacade(classes, exposedClassNames),
    [path.join(nativeOutDir, "godot_typed_binding_ids.h")]: emitCppIds(classes),
    [path.join(nativeOutDir, "godot_typed_bindings.h")]: emitCppHeader(classes),
    [path.join(nativeOutDir, "godot_typed_bindings.cpp")]: emitCpp(classes),
    [path.join(minigameOutDir, "godot-typed-abi.manifest.json")]: emitManifest(
      classes,
      exposure,
      exposedClassNames
    ),
    [path.join(reportOutDir, "godot-typed-binding-report.json")]: emitReport(classes, exposure),
  };

  for (const [filePath, content] of Object.entries(outputs)) {
    fs.writeFileSync(filePath, content, "utf8");
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
