#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadStructuredDictionarySchema } = require("../godot-structured-dictionary-schema/load-structured-dictionary-schema.cjs");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const generationContractPath = path.join(
  root,
  "tools/godot-full-api-registry/full-api-generation-contract.json",
);
const outputDir = path.join(root, ".generated/godot-typed-fast-path");
const outputPath = path.join(outputDir, "godot-typed-fast-path-report.json");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const generationContract = JSON.parse(fs.readFileSync(generationContractPath, "utf8"));
if (
  generationContract.schemaVersion !== 1 ||
  generationContract.contractKind !== "full-api-generation" ||
  generationContract.failClosed !== true
) {
  throw new Error("Full API generation contract must be schemaVersion=1, contractKind=full-api-generation, failClosed=true.");
}
const structuredDictionarySchema = loadStructuredDictionarySchema(root);

function semanticOverrideSet(name) {
  const values = generationContract.semanticOverrides?.variantUtilityFamilies?.[name];
  if (!Array.isArray(values)) {
    throw new Error(`Full API generation contract is missing semanticOverrides.variantUtilityFamilies.${name}.`);
  }
  return new Set(values);
}

const typedTypes = new Set([
  "void",
  "Nil",
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Color",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Projection",
  "RID",
  "Object",
  "Node",
  "Resource",
]);
const godotVariantTypeByCode = new Map([
  [1, "bool"],
  [2, "int"],
  [3, "float"],
  [4, "String"],
  [5, "Vector2"],
  [6, "Vector2i"],
  [7, "Rect2"],
  [8, "Rect2i"],
  [9, "Vector3"],
  [10, "Vector3i"],
  [11, "Transform2D"],
  [12, "Vector4"],
  [13, "Vector4i"],
  [14, "Plane"],
  [15, "Quaternion"],
  [16, "AABB"],
  [17, "Basis"],
  [18, "Transform3D"],
  [19, "Projection"],
  [20, "Color"],
  [21, "StringName"],
  [22, "NodePath"],
  [23, "RID"],
  [24, "Object"],
  [25, "Callable"],
  [26, "Signal"],
  [27, "Dictionary"],
  [28, "Array"],
  [29, "PackedByteArray"],
  [30, "PackedInt32Array"],
  [31, "PackedInt64Array"],
  [32, "PackedFloat32Array"],
  [33, "PackedFloat64Array"],
  [34, "PackedStringArray"],
  [35, "PackedVector2Array"],
  [36, "PackedVector3Array"],
  [37, "PackedColorArray"],
  [38, "PackedVector4Array"],
]);
const packedArrayTypes = new Set([
  "PackedByteArray",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
]);
const godotClasses = new Set(registry.classes.map((cls) => cls.name));
const nativeDirectValueTypes = new Set([
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Color",
  "Projection",
  "RID",
  ...packedArrayTypes,
]);
const nativeUtilityValueTypes = new Set(["void", "Nil", "bool", "int", "float", "String", "StringName", "NodePath"]);
const methodBindPtrcallMaxArgs = 14;
const methodBindPtrcallValueTypes = new Set([
  "Variant",
  "Array",
  "Dictionary",
  "Callable",
  "PackedByteArray",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "RID",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Color",
  "Projection",
]);
const classByName = new Map(registry.classes.map((cls) => [cls.name, cls]));
const variantMathUtilitySemantics = semanticOverrideSet("math");
const variantQueryUtilitySemantics = semanticOverrideSet("query");
const packedOrRidUtilitySemantics = semanticOverrideSet("packedOrRid");
const objectUtilitySemantics = semanticOverrideSet("objectLifecycle");
const varargUtilitySemantics = semanticOverrideSet("vararg");
const objectSemanticVariantReturnMethods = new Set(
  generationContract.semanticOverrides?.objectReturningVariantMethods || [],
);

function structuredDictionaryContextType(context) {
  if (!context) return undefined;
  if (context.kind === "property") {
    return structuredDictionarySchema.memberTypes.get(`property:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-return") {
    return structuredDictionarySchema.memberTypes.get(`method:return:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-arg") {
    return structuredDictionarySchema.argumentTypes.get(
      `method:arg:${context.className}.${context.memberName}.${context.argName}`,
    );
  }
  if (context.kind === "signal-arg") {
    return structuredDictionarySchema.memberTypes.get(
      `signal:arg:${context.className}.${context.memberName}.${context.argName}`,
    );
  }
  return undefined;
}

function normalizeTypedArrayElementType(type) {
  const normalized = String(type || "Variant").trim();
  const separator = normalized.indexOf(":");
  if (separator < 0) return normalized || "Variant";
  const className = normalized.slice(separator + 1).trim();
  if (className) return className;
  const codeText = normalized.slice(0, separator).split("/")[0];
  const code = Number.parseInt(codeText, 10);
  return godotVariantTypeByCode.get(code) || "Variant";
}

function typedArrayElementType(type) {
  const normalized = String(type || "");
  if (!/^typedarray::/i.test(normalized)) return null;
  return normalizeTypedArrayElementType(normalized.slice("typedarray::".length));
}

function isTypedArrayContainerType(type, context) {
  void context;
  const elementType = typedArrayElementType(type);
  if (elementType === null) return false;
  if (
    elementType === "Array" || elementType === "Variant" ||
    elementType === "Dictionary"
  ) {
    return true;
  }
  return isTypedType(elementType);
}

function typeFromEntry(entry) {
  return typeof entry === "object" && entry !== null ? entry.type : entry;
}

function contextFromEntry(entry) {
  return typeof entry === "object" && entry !== null ? entry.context : undefined;
}

function isTypedEntry(entry) {
  return isTypedType(typeFromEntry(entry), contextFromEntry(entry));
}

function genericTypeReason(entry) {
  const type = typeFromEntry(entry);
  const elementType = typedArrayElementType(type);
  if (elementType !== null) return `typedarray-element:${elementType}`;
  return type || "unknown";
}

function methodSignatureEntries(cls, method) {
  return [
    {
      type: method.returnType,
      context: { kind: "method-return", className: cls.name, memberName: method.name },
    },
    ...(method.arguments || []).map((arg) => ({
      type: arg.type,
      context: { kind: "method-arg", className: cls.name, memberName: method.name, argName: arg.name },
    })),
  ];
}

function propertyTypeEntry(cls, property) {
  return {
    type: property.type,
    context: { kind: "property", className: cls.name, memberName: property.name },
  };
}

function signalArgumentEntries(cls, signal) {
  return (signal.arguments || []).map((arg) => ({
    type: arg.type,
    context: { kind: "signal-arg", className: cls.name, memberName: signal.name, argName: arg.name },
  }));
}

function hasTypedArrayContainerEntry(entries) {
  return entries.some((entry) => typedArrayElementType(typeFromEntry(entry)) !== null);
}

function isTypedArrayAbiMethod(cls, method) {
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || method.isVirtual || method.is_virtual) {
    return false;
  }
  const entries = methodSignatureEntries(cls, method);
  return hasTypedArrayContainerEntry(entries) && entries.every(isTypedEntry);
}

function isEngineTypedHostComplexContainerType(type) {
  const normalized = String(type || "void");
  return normalized === "Variant" || normalized === "Array" ||
    normalized === "Dictionary" || packedArrayTypes.has(normalized) ||
    /^typedarray::/i.test(normalized) ||
    /^typeddictionary::/i.test(normalized);
}

function isEngineTypedHostClosedType(type) {
  const normalized = String(type || "void");
  return normalized === "void" || normalized === "Callable" ||
    isEngineTypedHostComplexContainerType(normalized) ||
    typedTypes.has(normalized) || isIntegerLikeGodotFlagType(normalized) ||
    godotClasses.has(normalized);
}

function isEngineTypedHostComplexContainerMethod(method) {
  if (
    method.name.startsWith("_") || method.isStatic || method.is_static ||
    method.isVararg || method.is_vararg || method.isVirtual ||
    method.is_virtual || !Number.isInteger(method.hash) || method.hash <= 0 ||
    (method.arguments || []).length > methodBindPtrcallMaxArgs
  ) {
    return false;
  }
  const types = memberSignatureTypes(method);
  return types.some(isEngineTypedHostComplexContainerType) &&
    types.every(isEngineTypedHostClosedType);
}

function isTypedType(type, context) {
  if (!type) return true;
  if (typedTypes.has(type)) return true;
  if (packedArrayTypes.has(type)) return true;
  if (isIntegerLikeGodotFlagType(type)) return true;
  if (godotClasses.has(type)) return true;
  if (/^typedarray::/i.test(type)) return isTypedArrayContainerType(type, context);
  if (/^(Array|Dictionary|Variant|Callable|Signal|Packed)/.test(type)) return false;
  return false;
}

function memberSignatureTypes(method) {
  return [method.returnType, ...method.arguments.map((arg) => arg.type)];
}

function methodSignatureKey(method) {
  const returnType = method.returnType || "void";
  const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
  return `method:${returnType}(${argumentTypes.join(",")})`;
}

function genericReason(prefix, types) {
  const missing = types
    .filter((entry) => !isTypedEntry(entry))
    .map(genericTypeReason);
  return `${prefix}:${missing.join(",") || "unknown"}`;
}

function isUnsafeNativeDirectType(type) {
  if (packedArrayTypes.has(type)) {
    return false;
  }
  return (
    /^enum::/.test(type) ||
    /^bitfield::/.test(type) ||
    /^typedarray::/i.test(type) ||
    /^(Array|Dictionary|Variant|Callable|Signal|Packed)/.test(type)
  );
}

function isEnumType(type) {
  return /^enum::/.test(String(type || ""));
}

function isBitfieldType(type) {
  return /^bitfield::/.test(String(type || ""));
}

function isIntegerLikeGodotFlagType(type) {
  return isEnumType(type) || isBitfieldType(type);
}

function isCallableVariantSlotType(type) {
  return String(type || "") === "Callable";
}

function hasCallableVariantSlotSignature(method) {
  return memberSignatureTypes(method).some(isCallableVariantSlotType);
}

const variantContainerSlotTypes = new Set(["Variant", "Array", "Dictionary"]);

function isVariantContainerSlotType(type) {
  return variantContainerSlotTypes.has(String(type || ""));
}

function hasVariantContainerSlotSignature(method) {
  return memberSignatureTypes(method).some(isVariantContainerSlotType);
}

function isNativeDirectArgumentType(type) {
  if (isVariantContainerSlotType(type)) {
    return true;
  }
  if (isCallableVariantSlotType(type)) {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    (nativeDirectValueTypes.has(type) || godotClasses.has(type)) &&
    !isUnsafeNativeDirectType(type)
  );
}

function isNativeDirectReturnType(type) {
  if (isVariantContainerSlotType(type)) {
    return true;
  }
  if (isCallableVariantSlotType(type)) {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    type === "void" ||
    ((nativeDirectValueTypes.has(type) || godotClasses.has(type)) && !isUnsafeNativeDirectType(type))
  );
}

function isNativeDirectPropertyType(type) {
  if (isEngineTypedHostComplexContainerType(type) || type === "Callable") {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    (nativeDirectValueTypes.has(type) || godotClasses.has(type)) &&
    !isUnsafeNativeDirectType(type)
  );
}

function propertyGetterName(property) {
  return property.getter || property.getter_name || `get_${property.name}`;
}

function propertySetterName(property) {
  return property.setter || property.setter_name || `set_${property.name}`;
}

function hasPropertyGetter(property) {
  const getter = property?.getter || property?.getter_name;
  return typeof getter === "string" && getter.length > 0;
}

function hasPropertySetter(property) {
  const setter = property?.setter || property?.setter_name;
  return typeof setter === "string" && setter.length > 0;
}

function isReadonlyProperty(property) {
  return hasPropertyGetter(property) && !hasPropertySetter(property);
}

function isSafeAccessorMethod(method) {
  return (
    method &&
    !method.name.startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual
  );
}

function findClassMethodInHierarchy(cls, methodName) {
  let current = cls;
  const seen = new Set();
  while (current && !seen.has(current.name)) {
    seen.add(current.name);
    const method = (current.methods || []).find((candidate) => candidate.name === methodName);
    if (method) {
      return method;
    }
    current = classByName.get(current.inherits) || null;
  }
  return null;
}

function isIntegerAbiCompatibleType(a, b) {
  if (a === b) return true;
  return (a === "int" && isIntegerLikeGodotFlagType(b)) || (isIntegerLikeGodotFlagType(a) && b === "int");
}

function isStringLikeAbiType(type) {
  return type === "String" || type === "StringName" || type === "NodePath";
}

function classInheritsFrom(className, ancestorName) {
  let current = classByName.get(className)?.inherits || null;
  const seen = new Set([className]);
  while (current && !seen.has(current)) {
    if (current === ancestorName) {
      return true;
    }
    seen.add(current);
    current = classByName.get(current)?.inherits || null;
  }
  return false;
}

function isObjectClassType(type) {
  return godotClasses.has(String(type || ""));
}

function isClassInheritanceCompatible(actual, declared) {
  return (
    actual === declared ||
    classInheritsFrom(actual, declared) ||
    classInheritsFrom(declared, actual)
  );
}

function isAccessorAbiCompatibleType(actual, expected) {
  if (isIntegerAbiCompatibleType(actual, expected)) {
    return true;
  }
  return isStringLikeAbiType(actual) && isStringLikeAbiType(expected);
}

function isReadonlyAccessorAbiCompatibleType(actual, expected) {
  return (
    actual === expected ||
    isAccessorAbiCompatibleType(actual, expected) ||
    (isObjectClassType(actual) && isObjectClassType(expected) && isClassInheritanceCompatible(actual, expected))
  );
}

function hasNativeDirectPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const getterOk =
    isSafeAccessorMethod(getter) &&
    (getter.arguments || []).length === 0 &&
    isIntegerAbiCompatibleType(getter.returnType, property.type);
  const setterOk =
    isSafeAccessorMethod(setter) &&
    (setter.arguments || []).length === 1 &&
    isIntegerAbiCompatibleType((setter.arguments || [])[0].type, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil");
  return getterOk && setterOk;
}

function isIgnorablePropertySetterReturnType(type) {
  return type === "enum::Error" || type === "bool";
}

function hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type) || Number.isInteger(property.index)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  return (
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
    (getter.arguments || []).length === 0 &&
    setterArgs.length === 1 &&
    isIntegerAbiCompatibleType(getter.returnType, property.type) &&
    isIntegerAbiCompatibleType(setterArgs[0].type, property.type) &&
    isIgnorablePropertySetterReturnType(setter.returnType)
  );
}

function hasNativeDirectCompatiblePropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter) || setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getter.returnType;
  const setterValueType = setterArgs[0].type;
  if (getterReturnType === property.type && setterValueType === property.type) {
    return false;
  }
  return (
    (getter.arguments || []).length === 0 &&
    getterReturnType === setterValueType &&
    isStringLikeAbiType(getterReturnType) &&
    isStringLikeAbiType(setterValueType) &&
    isStringLikeAbiType(property.type) &&
    isAccessorAbiCompatibleType(getterReturnType, property.type) &&
    isAccessorAbiCompatibleType(setterValueType, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  );
}

function hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property) {
  if (Number.isInteger(property.index) || !isObjectClassType(property.type)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter) || setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getter.returnType;
  const setterValueType = setterArgs[0].type;
  return (
    (getter.arguments || []).length === 0 &&
    getterReturnType === setterValueType &&
    isObjectClassType(getterReturnType) &&
    isObjectClassType(setterValueType) &&
    isClassInheritanceCompatible(getterReturnType, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  );
}

function hasNativeDirectReadonlyPropertyAccessorProof(cls, property) {
  if (Number.isInteger(property.index) || !isReadonlyProperty(property)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const getterReturnType = getter?.returnType;
  return (
    isSafeAccessorMethod(getter) &&
    (getter.arguments || []).length === 0 &&
    isNativeDirectPropertyType(getterReturnType) &&
    isReadonlyAccessorAbiCompatibleType(getterReturnType, property.type)
  );
}

function isIndexedAccessorIndexType(type) {
  return type === "int" || isIntegerLikeGodotFlagType(type);
}

function hasNativeDirectIndexedPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type) || !Number.isInteger(property.index)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const getterArgs = getter?.arguments || [];
  const setterArgs = setter?.arguments || [];
  const getterOk =
    isSafeAccessorMethod(getter) &&
    getterArgs.length === 1 &&
    isIndexedAccessorIndexType(getterArgs[0].type) &&
    isIntegerAbiCompatibleType(getter.returnType, property.type);
  const setterOk =
    isSafeAccessorMethod(setter) &&
    setterArgs.length === 2 &&
    isIndexedAccessorIndexType(setterArgs[0].type) &&
    isIntegerAbiCompatibleType(setterArgs[1].type, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil");
  return getterOk && setterOk;
}

function hasNativeDirectCompletePropertyAccessorProof(cls, property) {
  const indexed = Number.isInteger(property.index);
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = hasPropertySetter(property)
    ? findClassMethodInHierarchy(cls, propertySetterName(property))
    : null;
  const getterArgs = getter?.arguments || [];
  const setterArgs = setter?.arguments || [];
  const getterReturnType = getter?.returnType || "void";
  const setterValueType = setterArgs[indexed ? 1 : 0]?.type || "void";
  const getterOk =
    isSafeAccessorMethod(getter) &&
    getterArgs.length === (indexed ? 1 : 0) &&
    (!indexed || isIndexedAccessorIndexType(getterArgs[0].type)) &&
    isEngineTypedHostClosedType(getterReturnType) &&
    getterReturnType !== "void" &&
    getterReturnType !== "Nil";
  if (!getterOk) {
    return false;
  }
  if (!hasPropertySetter(property)) {
    return true;
  }
  return (
    isSafeAccessorMethod(setter) &&
    setterArgs.length === (indexed ? 2 : 1) &&
    (!indexed || isIndexedAccessorIndexType(setterArgs[0].type)) &&
    setterValueType === getterReturnType &&
    isEngineTypedHostClosedType(setterValueType) &&
    (setter.returnType === "void" ||
      setter.returnType === "Nil" ||
      isIgnorablePropertySetterReturnType(setter.returnType))
  );
}

function dynamicSerializedPropertyReason(cls, property) {
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  if (!isSafeAccessorMethod(getter)) {
    return "missing-public-property-getter";
  }
  if (hasPropertySetter(property)) {
    const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
    if (!isSafeAccessorMethod(setter)) {
      return "missing-public-property-setter";
    }
  }
  return null;
}

function isNativeUtilityType(type) {
  const normalized = String(type || "void");
  return nativeUtilityValueTypes.has(normalized) && !isUnsafeNativeDirectType(normalized);
}

function utilitySignatureTypes(fn) {
  return [fn.returnType, ...fn.arguments.map((arg) => arg.type)];
}

function utilityRejectionReason(fn) {
  if (fn.isVararg || fn.is_vararg) return "requires-generic-variant-types-or-vararg:vararg";
  return genericReason("requires-generic-variant-types-or-vararg", utilitySignatureTypes(fn));
}

function isNativeVariantMathUtility(fn) {
  return (
    variantMathUtilitySemantics.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    fn.returnType === "Variant" &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => arg.type === "Variant")
  );
}

function isNativeVariantQueryUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int", "String"]);
  const safeReturnTypes = new Set(["Variant", "int", "String"]);
  return (
    variantQueryUtilitySemantics.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativePackedOrRidUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int", "PackedByteArray"]);
  const safeReturnTypes = new Set(["Variant", "PackedByteArray", "PackedInt64Array", "RID"]);
  return (
    packedOrRidUtilitySemantics.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativeObjectUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int"]);
  const safeReturnTypes = new Set(["Variant", "Object", "bool"]);
  return (
    objectUtilitySemantics.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativeVarargUtility(fn) {
  const safeReturnTypes = new Set(["Variant", "String", "void", "Nil"]);
  return (
    varargUtilitySemantics.has(fn.name) &&
    (fn.isVararg || fn.is_vararg) &&
    safeReturnTypes.has(fn.returnType || "void") &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => arg.type === "Variant")
  );
}

function isVariantContainerSlotDirectMethod(method, member) {
  if (!hasVariantContainerSlotSignature(method)) {
    return false;
  }
  if (objectSemanticVariantReturnMethods.has(member)) {
    return false;
  }
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || method.isVirtual || method.is_virtual) {
    return false;
  }
  return method.arguments.every((arg) => isNativeDirectArgumentType(arg.type)) && isNativeDirectReturnType(method.returnType);
}

function isNativeDirectMethod(method, member) {
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || method.isVirtual || method.is_virtual) {
    return false;
  }
  if (hasVariantContainerSlotSignature(method)) {
    return isVariantContainerSlotDirectMethod(method, member);
  }
  return method.arguments.every((arg) => isNativeDirectArgumentType(arg.type)) && isNativeDirectReturnType(method.returnType);
}

function nativeDirectRejectionReason(method) {
  if (method.name.startsWith("_")) return "requires-generic-variant-types:virtual-or-underscore-method";
  if (method.isVararg || method.is_vararg) return "requires-generic-variant-types:vararg";
  if (method.isVirtual || method.is_virtual) return "requires-generic-variant-types:virtual-method";
  return genericReason("requires-native-direct-safety-proof", memberSignatureTypes(method));
}

function isMethodBindPtrcallReturnType(type) {
  const normalized = String(type || "void");
  return (
    normalized === "void" ||
    normalized === "Nil" ||
    methodBindPtrcallValueTypes.has(normalized) ||
    isMethodBindPtrcallObjectType(normalized)
  );
}

function isMethodBindPtrcallArgumentType(type) {
  const normalized = String(type || "");
  return (
    methodBindPtrcallValueTypes.has(normalized) ||
    isMethodBindPtrcallObjectType(normalized) ||
    isMethodBindPtrcallEnumType(normalized)
  );
}

function isMethodBindPtrcallObjectType(type) {
  return godotClasses.has(String(type || ""));
}

function isMethodBindPtrcallEnumType(type) {
  return /^enum::/.test(String(type || ""));
}

function isMethodBindSignatureFamilyCandidate(method, member) {
  const args = method.arguments || [];
  return (
    !objectSemanticVariantReturnMethods.has(member) &&
    !method.name.startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual &&
    args.length <= methodBindPtrcallMaxArgs &&
    isMethodBindPtrcallReturnType(method.returnType) &&
    args.every((arg) => isMethodBindPtrcallArgumentType(arg.type))
  );
}

const typedFastPathMembers = [];
const genericVariantMembers = [];
const nativeDirectCallMembers = [];
const nativeDirectPropertyMembers = [];
const dynamicSerializedPropertyMembers = [];
const unclassifiedPropertyMembers = [];
const variantContainerSlotCandidates = [];
const methodBindSignatureFamilyCandidates = [];
const methodBindVariantCallCandidates = [];
const utilityFastPathFunctions = [];
const utilityGenericVariantFunctions = [];
const utilityPtrcallCandidates = [];
const unsupportedMembers = [];

for (const cls of registry.classes) {
  for (const method of cls.methods) {
    const member = `${cls.name}.${method.name}`;
    const entries = methodSignatureEntries(cls, method);
    const objectSemanticVariantReturn = objectSemanticVariantReturnMethods.has(member);
    const variantContainerSlotCandidate = isVariantContainerSlotDirectMethod(method, member);
    if (variantContainerSlotCandidate) {
      const abiSafe = true;
      const returnMaterializable = true;
      const aliasPreserving = false;
      const transportSupported = false;
      variantContainerSlotCandidates.push({
        member,
        kind: "method",
        reason: "generated-direct-variant-container-slot-candidate",
        signatureKey: methodSignatureKey(method),
        returnType: method.returnType || "void",
        argumentTypes: (method.arguments || []).map((arg) => arg.type || "Variant"),
        argumentCount: (method.arguments || []).length,
        abiSafe,
        returnMaterializable,
        aliasPreserving,
        transportSupported,
        commercialSemanticSafe: abiSafe && returnMaterializable && aliasPreserving && transportSupported,
        semanticBoundary: "native-snapshot-only; typed-abi-v2-container-handles-pending",
      });
    }
    const directSafe = isNativeDirectMethod(method, member);
    if (objectSemanticVariantReturn) {
      typedFastPathMembers.push({ member, kind: "method", reason: "object-semantic-variant-return" });
      nativeDirectCallMembers.push({ member, kind: "method", reason: "object-semantic-variant-return" });
    } else if (directSafe) {
      const variantContainerSlotSignature = hasVariantContainerSlotSignature(method);
      const callableVariantSlotSignature = hasCallableVariantSlotSignature(method);
      typedFastPathMembers.push({
        member,
        kind: "method",
        reason: variantContainerSlotSignature
          ? "variant-container-slot-signature-is-static"
          : callableVariantSlotSignature
          ? "callable-variant-slot-signature-is-static"
          : "all-argument-and-return-types-are-static",
      });
      nativeDirectCallMembers.push({
        member,
        kind: "method",
        reason: variantContainerSlotSignature
          ? "native-direct-variant-container-slot-method-call"
          : callableVariantSlotSignature
          ? "native-direct-callable-variant-slot-method-call"
          : "native-direct-method-call",
      });
    } else if (isEngineTypedHostComplexContainerMethod(method)) {
      typedFastPathMembers.push({
        member,
        kind: "method",
        reason: "engine-typed-host-complex-container-signature-is-static",
      });
      nativeDirectCallMembers.push({
        member,
        kind: "method",
        reason: "engine-typed-host-complex-container-method-call",
      });
    } else if (isTypedArrayAbiMethod(cls, method)) {
      typedFastPathMembers.push({ member, kind: "method", reason: "typedarray-container-signature-is-static" });
    } else {
      const reason = entries.every(isTypedEntry)
        ? nativeDirectRejectionReason(method)
        : genericReason("requires-generic-variant-types", entries);
      genericVariantMembers.push({ member, kind: "method", reason });
    }
    const signatureKey = methodSignatureKey(method);
    if (isMethodBindSignatureFamilyCandidate(method, member)) {
      const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
      methodBindSignatureFamilyCandidates.push({
        member,
        kind: "method",
        reason: "methodbind-signature-family",
        signatureKey,
        returnType: method.returnType || "void",
        argumentTypes,
        argumentCount: argumentTypes.length,
      });
    }
    if (
      (method.isVararg || method.is_vararg) &&
      !method.name.startsWith("_") &&
      !method.isVirtual &&
      !method.is_virtual
    ) {
      methodBindVariantCallCandidates.push({
        member,
        kind: "method",
        reason: "methodbind-variant-call-vararg",
        signatureKey: `${signatureKey.replace(/\)$/, "")},...)`,
        variantCall: true,
      });
    }
  }

  for (const property of cls.properties) {
    const member = `${cls.name}.${property.name}`;
    const entry = propertyTypeEntry(cls, property);
    const accessorProof = hasNativeDirectPropertyAccessorProof(cls, property);
    const indexedAccessorProof = hasNativeDirectIndexedPropertyAccessorProof(cls, property);
    const compatibleAccessorProof = hasNativeDirectCompatiblePropertyAccessorProof(cls, property);
    const objectCovariantAccessorProof = hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property);
    const readonlyAccessorProof = hasNativeDirectReadonlyPropertyAccessorProof(cls, property);
    const setterReturnIgnoredAccessorProof = hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property);
    const completeAccessorProof = hasNativeDirectCompletePropertyAccessorProof(cls, property);
    if (
      accessorProof ||
      indexedAccessorProof ||
      compatibleAccessorProof ||
      objectCovariantAccessorProof ||
      readonlyAccessorProof ||
      setterReturnIgnoredAccessorProof ||
      completeAccessorProof
    ) {
      typedFastPathMembers.push({ member, kind: "property", reason: "property-type-is-static" });
      nativeDirectPropertyMembers.push({
        member,
        kind: "property",
        reason: indexedAccessorProof
          ? "native-direct-indexed-property-accessor-proof"
          : objectCovariantAccessorProof
            ? "native-direct-object-covariant-property-accessor-proof"
            : compatibleAccessorProof
              ? "native-direct-compatible-property-accessor-proof"
              : accessorProof
                ? "native-direct-property-accessor-proof"
                : readonlyAccessorProof
                  ? "native-direct-readonly-property-accessor-proof"
                  : setterReturnIgnoredAccessorProof
                    ? "native-direct-setter-return-ignored-property-accessor-proof"
                    : completeAccessorProof
                      ? "native-direct-complete-property-accessor-proof"
                      : "native-direct-property-accessor",
      });
    } else {
      const dynamicReason = dynamicSerializedPropertyReason(cls, property);
      const reason = isTypedEntry(entry)
        ? "requires-native-direct-safety-proof:property-accessor"
        : genericReason("requires-generic-variant-type", [entry]);
      genericVariantMembers.push({ member, kind: "property", reason });
      if (dynamicReason) {
        dynamicSerializedPropertyMembers.push({ member, kind: "property", reason: dynamicReason });
      } else {
        unclassifiedPropertyMembers.push({ member, kind: "property", reason });
      }
    }
  }

  for (const signal of cls.signals) {
    const member = `${cls.name}.${signal.name}`;
    const argumentEntries = signalArgumentEntries(cls, signal);
    if (argumentEntries.every(isTypedEntry)) {
      typedFastPathMembers.push({ member, kind: "signal", reason: "signal-argument-types-are-static" });
    } else {
      genericVariantMembers.push({ member, kind: "signal", reason: genericReason("signal-requires-generic-variant-arguments", argumentEntries) });
    }
  }
}

for (const fn of registry.utilityFunctions || []) {
  const isStaticUtility =
    !fn.isVararg &&
    !fn.is_vararg &&
    isNativeUtilityType(fn.returnType) &&
    (fn.arguments || []).every((arg) => isNativeUtilityType(arg.type));
  const isVariantMathUtility = isNativeVariantMathUtility(fn);
  const isVariantQueryUtility = isNativeVariantQueryUtility(fn);
  const isPackedOrRidUtility = isNativePackedOrRidUtility(fn);
  const isObjectUtility = isNativeObjectUtility(fn);
  const isVarargUtility = isNativeVarargUtility(fn);
  if (isStaticUtility || isVariantMathUtility || isVariantQueryUtility || isPackedOrRidUtility || isObjectUtility || isVarargUtility) {
    const reason = isVariantMathUtility
      ? "utility-signature-is-variant-math"
      : isVariantQueryUtility
        ? "utility-signature-is-variant-query"
        : isPackedOrRidUtility
          ? "utility-signature-is-packed-or-rid"
          : isObjectUtility
            ? "utility-signature-is-object-lifecycle"
            : isVarargUtility
              ? "utility-signature-is-vararg"
              : "utility-signature-is-static";
    utilityFastPathFunctions.push({ function: fn.name, kind: "utility", reason });
    if (isStaticUtility || isVariantMathUtility || isVariantQueryUtility || isPackedOrRidUtility || isObjectUtility || isVarargUtility) {
      utilityPtrcallCandidates.push({ function: fn.name, kind: "utility", reason });
    }
  } else {
    utilityGenericVariantFunctions.push({
      function: fn.name,
      kind: "utility",
      reason: utilityRejectionReason(fn),
    });
  }
}

const report = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  totalProperties: registry.classes.reduce(
    (total, cls) => total + (cls.properties || []).length,
    0,
  ),
  totalMembers: typedFastPathMembers.length + genericVariantMembers.length + unsupportedMembers.length,
  typedFastPathMembers,
  genericVariantMembers,
  nativeDirectCallMembers,
  nativeDirectPropertyMembers,
  dynamicSerializedPropertyMembers,
  unclassifiedPropertyMembers,
  variantContainerSlotCandidates,
  methodBindSignatureFamilyMaxArgs: methodBindPtrcallMaxArgs,
  methodBindExtendedArgSignatureFamilyCandidates: methodBindSignatureFamilyCandidates.filter((item) =>
    item.argumentCount >= 4 && item.argumentCount <= methodBindPtrcallMaxArgs).length,
  methodBindSignatureFamilyCandidates,
  methodBindVariantCallCandidates,
  utilityFastPathFunctions,
  utilityGenericVariantFunctions,
  utilityPtrcallCandidates,
  unsupportedMembers,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Typed fast path report generated: ${path.relative(root, outputPath)}`);
