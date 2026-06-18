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

function cppMethodSymbol(className, methodName) {
  return `jsb_typed_call_${className}_${methodName}`;
}

function godotHeaderName(className) {
  return String(className)
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase();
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

function buildInheritanceIndex(api) {
  const inheritsByClassName = new Map();
  for (const cls of api.classes || []) {
    inheritsByClassName.set(cls.name, cls.inherits || null);
  }
  return inheritsByClassName;
}

function isClassOrDescendant(className, ancestorName, inheritsByClassName) {
  let current = className;
  const visited = new Set();
  while (current && !visited.has(current)) {
    if (current === ancestorName) {
      return true;
    }
    visited.add(current);
    current = inheritsByClassName.get(current) || null;
  }
  return false;
}

function getMethodRegistrationClassNames(declaringClass, classes, inheritsByClassName) {
  return classes
    .filter((candidate) => isClassOrDescendant(candidate.name, declaringClass.name, inheritsByClassName))
    .map((candidate) => candidate.name);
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

function emitTsIds(classes, exposure) {
  const lines = [
    "export const GODOT_TYPED_CLASS_IDS = {",
    ...classes.map((cls) => `  ${cls.name}: ${cls.classId},`),
    "} as const;",
    "",
    `export const GODOT_TYPED_METHOD_IDS = ${JSON.stringify(exposure.methodIds, null, 2)} as const;`,
    "",
    `export const GODOT_TYPED_PROPERTY_IDS = ${JSON.stringify(exposure.propertyIds, null, 2)} as const;`,
    "",
  ];
  return lines.join("\n");
}

function emitCppIds(classes, exposure) {
  const lines = [
    "#pragma once",
    "",
    "enum JsbTypedClassId {",
    ...classes.map((cls) => `  JSB_CLASS_${cppSymbol(cls.name)} = ${cls.classId},`),
    "};",
    "",
    "enum JsbTypedMethodId {",
    ...Object.entries(exposure.methodIds).map(([name, id]) => `  JSB_METHOD_${cppSymbol(name)} = ${id},`),
    "};",
    "",
    "enum JsbTypedPropertyId {",
    ...Object.entries(exposure.propertyIds).map(([name, id]) => `  JSB_PROPERTY_${cppSymbol(name)} = ${id},`),
    "};",
    "",
  ];
  return lines.join("\n");
}

function emitThunkSignature(cls, method) {
  return [
    `JsBradgeTypedCallResult ${cppMethodSymbol(cls.name, method.name)}(`,
    "    JsBradgeTypedHandleStore &store,",
    "    uint64_t object_handle,",
    "    const Variant **args,",
    "    int arg_count)",
  ].join("\n");
}

function emitCppHeader(classes) {
  const lines = [
    "#pragma once",
    "",
    '#include "godot_typed_binding_ids.h"',
    '#include "../core/jsbradge_typed_binding_registry.h"',
    "",
    "namespace godot {",
    "",
    "void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry);",
    "",
  ];

  for (const cls of classes) {
    for (const method of cls.methods) {
      lines.push(`${emitThunkSignature(cls, method)};`);
      lines.push("");
    }
  }

  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

function isSupportedArgumentType(type, exposedClassNames) {
  return (
    type === "bool" ||
    type === "int" ||
    type === "float" ||
    type === "String" ||
    type === "StringName" ||
    type === "NodePath" ||
    type === "Vector3" ||
    exposedClassNames.has(type)
  );
}

function isSupportedReturnType(type, exposedClassNames) {
  return (
    type === "void" ||
    type === "bool" ||
    type === "int" ||
    type === "float" ||
    type === "String" ||
    type === "StringName" ||
    type === "NodePath" ||
    type === "Vector3" ||
    exposedClassNames.has(type)
  );
}

function cppArgType(type) {
  switch (type) {
    case "bool":
      return "bool";
    case "int":
      return "int64_t";
    case "float":
      return "double";
    case "String":
      return "String";
    case "StringName":
      return "StringName";
    case "NodePath":
      return "NodePath";
    case "Vector3":
      return "Vector3";
    default:
      return `${type} *`;
  }
}

function cppReturnType(type) {
  switch (type) {
    case "void":
      return "void";
    case "bool":
      return "bool";
    case "int":
      return "int64_t";
    case "float":
      return "double";
    case "String":
      return "String";
    case "StringName":
      return "StringName";
    case "NodePath":
      return "NodePath";
    case "Vector3":
      return "Vector3";
    default:
      return `${type} *`;
  }
}

function cppVariableDeclaration(cppType, name) {
  if (cppType.endsWith(" *")) {
    return `${cppType}${name};`;
  }
  return `${cppType} ${name};`;
}

function emitDecodeArgument(arg, index, exposedClassNames) {
  const type = normalizeType(arg.type);
  const name = arg.name ? camel(arg.name) : `arg${index}`;
  const cppType = cppArgType(type);
  const lines = [`  ${cppVariableDeclaration(cppType, name)}`];

  switch (type) {
    case "bool":
      lines.push(`  if (!decode_bool(*args[${index}], ${name})) {`);
      break;
    case "int":
      lines.push(`  if (!decode_int(*args[${index}], ${name})) {`);
      break;
    case "float":
      lines.push(`  if (!decode_float(*args[${index}], ${name})) {`);
      break;
    case "String":
      lines.push(`  if (!decode_string(*args[${index}], ${name})) {`);
      break;
    case "StringName":
      lines.push(`  if (!decode_string_name(*args[${index}], ${name})) {`);
      break;
    case "NodePath":
      lines.push(`  if (!decode_node_path(*args[${index}], ${name})) {`);
      break;
    case "Vector3":
      lines.push(`  if (!decode_vector3(*args[${index}], ${name})) {`);
      break;
    default:
      if (!exposedClassNames.has(type)) {
        throw new Error(`Unsupported argument type '${type}'.`);
      }
      lines.push(`  if (!decode_object_pointer<${type}>(*args[${index}], ${name})) {`);
      break;
  }

  lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
  lines.push("  }");
  return { name, lines };
}

function emitReturnStorage(returnType) {
  if (returnType === "void") {
    return { retPtr: "nullptr", lines: [] };
  }

  const cppType = cppReturnType(returnType);
  return {
    retPtr: "&ret",
    lines: [`  ${cppVariableDeclaration(cppType, "ret{}")}`],
  };
}

function emitReturnResult(returnType) {
  if (returnType === "void") {
    return ["  return JsBradgeTypedCallResult();"];
  }

  return [
    "  JsBradgeTypedCallResult result;",
    "  result.value = Variant(ret);",
    "  return result;",
  ];
}

function collectCppIncludes(classes, exposedClassNames) {
  const includes = new Set([
    "#include <godot_cpp/core/class_db.hpp>",
    "#include <godot_cpp/core/method_bind.hpp>",
    "#include <godot_cpp/variant/node_path.hpp>",
    "#include <godot_cpp/variant/string.hpp>",
    "#include <godot_cpp/variant/string_name.hpp>",
    "#include <godot_cpp/variant/vector3.hpp>",
  ]);

  for (const cls of classes) {
    includes.add(`#include <godot_cpp/classes/${godotHeaderName(cls.name)}.hpp>`);
    for (const method of cls.methods) {
      const returnType = getReturnType(method);
      if (exposedClassNames.has(returnType)) {
        includes.add(`#include <godot_cpp/classes/${godotHeaderName(returnType)}.hpp>`);
      }
      for (const arg of getArguments(method)) {
        const argType = normalizeType(arg.type);
        if (exposedClassNames.has(argType)) {
          includes.add(`#include <godot_cpp/classes/${godotHeaderName(argType)}.hpp>`);
        }
      }
    }
  }

  return Array.from(includes).sort();
}

function emitCpp(classes, exposedClassNames, inheritsByClassName) {
  const lines = [
    '#include "godot_typed_bindings.h"',
    "",
    '#include "../core/jsbradge_typed_value_codec.h"',
    "",
    ...collectCppIncludes(classes, exposedClassNames),
    "",
    "namespace godot {",
    "",
    "static JsBradgeTypedCallResult make_typed_error(JsBradgeTypedError error) {",
    "  JsBradgeTypedCallResult result;",
    "  result.error = error;",
    "  result.message = JsBradgeTypedHandleStore::error_message(error);",
    "  return result;",
    "}",
    "",
    "static bool decode_bool(const Variant &value, bool &out_value) {",
    "  if (value.get_type() != Variant::BOOL) {",
    "    return false;",
    "  }",
    "  out_value = bool(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_int(const Variant &value, int64_t &out_value) {",
    "  if (value.get_type() != Variant::INT) {",
    "    return false;",
    "  }",
    "  out_value = int64_t(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_float(const Variant &value, double &out_value) {",
    "  if (value.get_type() != Variant::FLOAT && value.get_type() != Variant::INT) {",
    "    return false;",
    "  }",
    "  out_value = double(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_string(const Variant &value, String &out_value) {",
    "  if (value.get_type() != Variant::STRING && value.get_type() != Variant::STRING_NAME && value.get_type() != Variant::NODE_PATH) {",
    "    return false;",
    "  }",
    "  out_value = String(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_string_name(const Variant &value, StringName &out_value) {",
    "  if (value.get_type() != Variant::STRING_NAME && value.get_type() != Variant::STRING) {",
    "    return false;",
    "  }",
    "  out_value = StringName(String(value));",
    "  return true;",
    "}",
    "",
    "static bool decode_node_path(const Variant &value, NodePath &out_value) {",
    "  if (value.get_type() == Variant::NODE_PATH) {",
    "    out_value = NodePath(value);",
    "    return true;",
    "  }",
    "  if (value.get_type() == Variant::STRING || value.get_type() == Variant::STRING_NAME) {",
    "    out_value = NodePath(String(value));",
    "    return true;",
    "  }",
    "  return false;",
    "}",
    "",
    "static bool decode_vector3(const Variant &value, Vector3 &out_value) {",
    "  JsBradgeTypedValue typed_value;",
    "  if (!JsBradgeTypedValueCodec::from_variant(value, typed_value)) {",
    "    return false;",
    "  }",
    "  return JsBradgeTypedValueCodec::decode_vector3(typed_value, out_value);",
    "}",
    "",
    "template <typename T>",
    "static bool decode_object_pointer(const Variant &value, T *&out_value) {",
    "  if (value.get_type() != Variant::OBJECT) {",
    "    return false;",
    "  }",
    "  Object *object = value;",
    "  out_value = Object::cast_to<T>(object);",
    "  return out_value != nullptr;",
    "}",
    "",
  ];

  for (const cls of classes) {
    for (const method of cls.methods) {
      const args = getArguments(method);
      const returnType = getReturnType(method);
      const supportsPtrcall =
        args.every((arg) => isSupportedArgumentType(normalizeType(arg.type), exposedClassNames)) &&
        isSupportedReturnType(returnType, exposedClassNames);

      lines.push(`${emitThunkSignature(cls, method)} {`);
      lines.push(`  // Typed ABI method id: ${method.methodId}`);
      if (!supportsPtrcall) {
        lines.push("  (void)store;");
        lines.push("  (void)object_handle;");
        lines.push("  (void)args;");
        lines.push("  (void)arg_count;");
        lines.push("  return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);");
        lines.push("}");
        lines.push("");
        continue;
      }

      lines.push(`  if (arg_count != ${args.length}${args.length > 0 ? " || args == nullptr" : ""}) {`);
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      for (let index = 0; index < args.length; index += 1) {
        lines.push(`  if (args[${index}] == nullptr) {`);
        lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
      }

      lines.push("  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);");
      lines.push("  if (handle == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
      lines.push("  }");
      lines.push(`  ${cls.name} *target = Object::cast_to<${cls.name}>(handle->native_ptr);`);
      lines.push("  if (target == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");

      const decodedArgs = [];
      for (let index = 0; index < args.length; index += 1) {
        const decoded = emitDecodeArgument(args[index], index, exposedClassNames);
        decodedArgs.push(decoded.name);
        lines.push(...decoded.lines);
      }

      lines.push(`  MethodBind *method = ClassDB::get_method(${JSON.stringify(cls.name)}, ${JSON.stringify(method.name)});`);
      lines.push("  if (method == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);");
      lines.push("  }");

      const returnStorage = emitReturnStorage(returnType);
      lines.push(...returnStorage.lines);
      if (decodedArgs.length > 0) {
        lines.push(`  const void *ptr_args[${decodedArgs.length}] = { ${decodedArgs.map((name) => `&${name}`).join(", ")} };`);
        lines.push(`  method->ptrcall(target, ptr_args, ${returnStorage.retPtr});`);
      } else {
        lines.push(`  method->ptrcall(target, nullptr, ${returnStorage.retPtr});`);
      }
      lines.push(...emitReturnResult(returnType));
      lines.push("}");
      lines.push("");
    }
  }

  lines.push("void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {");
  for (const cls of classes) {
    for (const method of cls.methods) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        lines.push(
          `  registry.register_typed_method(JSB_CLASS_${cppSymbol(registrationClassName)}, ${method.methodId}, ${cppMethodSymbol(cls.name, method.name)});`
        );
      }
    }
  }
  lines.push("}");
  lines.push("");
  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

function emitTsFacade(classes, exposedClassNames) {
  const lines = [
    "import { TypedGodotObject, type NativeTypedBindingBridge, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector3 } from \"../godot-typed-api.js\";",
    "import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS } from \"./godot.typed.ids.js\";",
    "",
    "void GODOT_TYPED_CLASS_IDS;",
    "void GODOT_TYPED_METHOD_IDS;",
    "",
  ];

  for (const cls of classes) {
    const parent = exposedClassNames.has(cls.inherits) ? ` extends ${cls.inherits}` : "";
    const baseConstructor = parent ? "super(bridge, objectHandle, classId);" : "super(bridge, classId, objectHandle);";
    lines.push(`export class ${cls.name}${parent || " extends TypedGodotObject"} {`);
    lines.push(`  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.${cls.name};`);
    lines.push(
      "  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS." +
        cls.name +
        ") {"
    );
    lines.push(`    ${baseConstructor}`);
    lines.push("  }");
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
      const callArgs = getArguments(method).map((arg, index) => (arg.name ? camel(arg.name) : `arg${index}`));
      const callExpression = `this.callTypedMethod(GODOT_TYPED_METHOD_IDS[${JSON.stringify(
        `${cls.name}.${method.name}`
      )}], [${callArgs.join(", ")}])`;
      const returnType = getReturnType(method);
      if (returnType === "void") {
        lines.push(`    ${callExpression};`);
      } else if (exposedClassNames.has(returnType)) {
        lines.push(`    return this.wrapTypedObject(${returnType}, ${callExpression});`);
      } else {
        lines.push(`    return ${callExpression} as ${tsType(returnType, exposedClassNames)};`);
      }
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
  const inheritsByClassName = buildInheritanceIndex(api);

  const outputRoot = path.resolve(outDir);
  const isRepoRoot = isJsBradgeRepoRoot(outputRoot);
  const tsOutDir = isRepoRoot ? path.join(outputRoot, "js-core", "generated") : outputRoot;
  const nativeOutDir = isRepoRoot ? path.join(outputRoot, "native", "jsbradge_runtime", "generated") : outputRoot;
  const minigameOutDir = isRepoRoot ? path.join(outputRoot, "mini-game-host", "shared-sdk", "generated") : outputRoot;
  const reportOutDir = isRepoRoot ? path.join(outputRoot, ".generated", "godot-typed-bindings") : outputRoot;
  for (const dir of [tsOutDir, nativeOutDir, minigameOutDir, reportOutDir]) fs.mkdirSync(dir, { recursive: true });

  const outputs = {
    [path.join(tsOutDir, "godot.typed.ids.ts")]: emitTsIds(classes, exposure),
    [path.join(tsOutDir, "godot.typed.generated.ts")]: emitTsFacade(classes, exposedClassNames),
    [path.join(nativeOutDir, "godot_typed_binding_ids.h")]: emitCppIds(classes, exposure),
    [path.join(nativeOutDir, "godot_typed_bindings.h")]: emitCppHeader(classes),
    [path.join(nativeOutDir, "godot_typed_bindings.cpp")]: emitCpp(classes, exposedClassNames, inheritsByClassName),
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
