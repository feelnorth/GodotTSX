#!/usr/bin/env node
"use strict";

// 从 extension_api.json 与 Typed Object Model 清单生成 Web 专用紧凑静态元数据表与 114 个内置工具函数绑定。
// 输出严格限制在 native/godottsx_runtime/web/web_compact_bindings_data.inc，不触碰 Windows/Android V8 provenance 输入。

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const extensionApiPath = path.join(root, ".tools", "godot-cpp", "gdextension", "extension_api.json");
const objectModelManifestPath = path.join(
  root,
  "mini-game-host",
  "shared-sdk",
  "generated",
  "godot-typed-object-model.manifest.json",
);
const generationContractPath = path.join(
  root,
  "tools",
  "godot-full-api-registry",
  "full-api-generation-contract.json",
);
const outFilePath = path.join(
  root,
  "native",
  "godottsx_runtime",
  "web",
  "web_compact_bindings_data.inc",
);

const TYPE_TAGS = Object.freeze({
  VOID: 0,
  VARIANT: 1,
  BOOL: 2,
  INT: 3,
  FLOAT: 4,
  STRING: 5,
  STRING_NAME: 6,
  NODE_PATH: 7,
  VECTOR2: 8,
  VECTOR2I: 9,
  RECT2: 10,
  RECT2I: 11,
  VECTOR3: 12,
  VECTOR3I: 13,
  TRANSFORM2D: 14,
  VECTOR4: 15,
  VECTOR4I: 16,
  PLANE: 17,
  QUATERNION: 18,
  AABB: 19,
  BASIS: 20,
  TRANSFORM3D: 21,
  PROJECTION: 22,
  COLOR: 23,
  RID: 24,
  CALLABLE: 25,
  SIGNAL: 26,
  DICTIONARY: 27,
  ARRAY: 28,
  PACKED_BYTE_ARRAY: 29,
  PACKED_INT32_ARRAY: 30,
  PACKED_INT64_ARRAY: 31,
  PACKED_FLOAT32_ARRAY: 32,
  PACKED_FLOAT64_ARRAY: 33,
  PACKED_STRING_ARRAY: 34,
  PACKED_VECTOR2_ARRAY: 35,
  PACKED_VECTOR3_ARRAY: 36,
  PACKED_VECTOR4_ARRAY: 37,
  PACKED_COLOR_ARRAY: 38,
  OBJECT: 39,
});

const PACKED_ARRAY_SIGNATURE_KINDS = new Map([
  ["PackedByteArray", 1n],
  ["PackedInt32Array", 2n],
  ["PackedInt64Array", 3n],
  ["PackedFloat32Array", 4n],
  ["PackedFloat64Array", 5n],
  ["PackedStringArray", 6n],
  ["PackedVector2Array", 7n],
  ["PackedVector3Array", 8n],
  ["PackedVector4Array", 9n],
  ["PackedColorArray", 10n],
]);

function generateWebCompactBindingsData() {
  const extensionApi = JSON.parse(fs.readFileSync(extensionApiPath, "utf8"));
  const objectModel = JSON.parse(fs.readFileSync(objectModelManifestPath, "utf8"));
  const generationContract = JSON.parse(fs.readFileSync(generationContractPath, "utf8"));
  if (
    generationContract.schemaVersion !== 1 ||
    generationContract.contractKind !== "full-api-generation" ||
    generationContract.failClosed !== true
  ) {
    throw new Error("Invalid full API generation contract.");
  }

  const semanticOverrides = generationContract.semanticOverrides || {};
  const objectReturningVariantMethods = new Set(
    semanticOverrides.objectReturningVariantMethods || [],
  );
  const methodDisposalModes = new Map(
    Object.entries(semanticOverrides.methodDisposalModes || {}),
  );
  const utilitySemantics = semanticOverrides.variantUtilityFamilies || {};
  const objectAwareUtilitySemantics = new Set(utilitySemantics.objectLifecycle || []);
  const nativeVarargUtilitySemantics = new Set(utilitySemantics.vararg || []);
  const utilityVarargMaxArgs = 16;

  const singletonNames = new Set(
    (extensionApi.singletons || []).map(entry => String(entry.type || entry.name || "")),
  );
  for (const entry of extensionApi.singletons || []) {
    if (entry.name) singletonNames.add(String(entry.name));
  }

  const extClassByName = new Map(
    (extensionApi.classes || []).map(cls => [String(cls.name), cls]),
  );
  const modelClasses = objectModel.classes || {};
  const classIdByName = new Map();
  for (const [className, modelCls] of Object.entries(modelClasses)) {
    classIdByName.set(className, Number(modelCls.classId) >>> 0);
  }

  function inheritsFrom(className, ancestorName) {
    let current = className;
    const visited = new Set();
    while (current && !visited.has(current)) {
      if (current === ancestorName) return true;
      visited.add(current);
      const modelCls = modelClasses[current];
      const extCls = extClassByName.get(current);
      current = modelCls?.inherits || extCls?.inherits || "";
    }
    return false;
  }

  function findExtMethodInHierarchy(className, methodName) {
    if (!methodName) return null;
    let current = className;
    const visited = new Set();
    while (current && !visited.has(current)) {
      visited.add(current);
      const extCls = extClassByName.get(current);
      const found = (extCls?.methods || []).find(item => item.name === methodName);
      if (found) return { declaringClassName: current, method: found };
      current = extCls?.inherits || modelClasses[current]?.inherits || "";
    }
    return null;
  }

  function classifyType(rawType, contextLabel) {
    const normalized = String(rawType || "void").trim();
    if (!normalized || normalized === "void" || normalized === "Nil") {
      return { tag: TYPE_TAGS.VOID, classId: 0 };
    }
    if (normalized === "Variant") return { tag: TYPE_TAGS.VARIANT, classId: 0 };
    if (normalized === "bool") return { tag: TYPE_TAGS.BOOL, classId: 0 };
    if (
      normalized === "int" ||
      normalized.startsWith("enum::") ||
      normalized.startsWith("bitfield::")
    ) {
      return { tag: TYPE_TAGS.INT, classId: 0 };
    }
    if (normalized === "float") return { tag: TYPE_TAGS.FLOAT, classId: 0 };
    if (normalized === "String") return { tag: TYPE_TAGS.STRING, classId: 0 };
    if (normalized === "StringName") return { tag: TYPE_TAGS.STRING_NAME, classId: 0 };
    if (normalized === "NodePath") return { tag: TYPE_TAGS.NODE_PATH, classId: 0 };
    if (normalized === "Vector2") return { tag: TYPE_TAGS.VECTOR2, classId: 0 };
    if (normalized === "Vector2i") return { tag: TYPE_TAGS.VECTOR2I, classId: 0 };
    if (normalized === "Rect2") return { tag: TYPE_TAGS.RECT2, classId: 0 };
    if (normalized === "Rect2i") return { tag: TYPE_TAGS.RECT2I, classId: 0 };
    if (normalized === "Vector3") return { tag: TYPE_TAGS.VECTOR3, classId: 0 };
    if (normalized === "Vector3i") return { tag: TYPE_TAGS.VECTOR3I, classId: 0 };
    if (normalized === "Transform2D") return { tag: TYPE_TAGS.TRANSFORM2D, classId: 0 };
    if (normalized === "Vector4") return { tag: TYPE_TAGS.VECTOR4, classId: 0 };
    if (normalized === "Vector4i") return { tag: TYPE_TAGS.VECTOR4I, classId: 0 };
    if (normalized === "Plane") return { tag: TYPE_TAGS.PLANE, classId: 0 };
    if (normalized === "Quaternion") return { tag: TYPE_TAGS.QUATERNION, classId: 0 };
    if (normalized === "AABB") return { tag: TYPE_TAGS.AABB, classId: 0 };
    if (normalized === "Basis") return { tag: TYPE_TAGS.BASIS, classId: 0 };
    if (normalized === "Transform3D") return { tag: TYPE_TAGS.TRANSFORM3D, classId: 0 };
    if (normalized === "Projection") return { tag: TYPE_TAGS.PROJECTION, classId: 0 };
    if (normalized === "Color") return { tag: TYPE_TAGS.COLOR, classId: 0 };
    if (normalized === "RID") return { tag: TYPE_TAGS.RID, classId: 0 };
    if (normalized === "Callable") return { tag: TYPE_TAGS.CALLABLE, classId: 0 };
    if (normalized === "Signal") return { tag: TYPE_TAGS.SIGNAL, classId: 0 };
    if (normalized === "Dictionary" || normalized.startsWith("typeddictionary::")) {
      return { tag: TYPE_TAGS.DICTIONARY, classId: 0 };
    }
    if (normalized === "Array" || normalized.startsWith("typedarray::")) {
      return { tag: TYPE_TAGS.ARRAY, classId: 0 };
    }
    if (normalized === "PackedByteArray") return { tag: TYPE_TAGS.PACKED_BYTE_ARRAY, classId: 0 };
    if (normalized === "PackedInt32Array") return { tag: TYPE_TAGS.PACKED_INT32_ARRAY, classId: 0 };
    if (normalized === "PackedInt64Array") return { tag: TYPE_TAGS.PACKED_INT64_ARRAY, classId: 0 };
    if (normalized === "PackedFloat32Array") return { tag: TYPE_TAGS.PACKED_FLOAT32_ARRAY, classId: 0 };
    if (normalized === "PackedFloat64Array") return { tag: TYPE_TAGS.PACKED_FLOAT64_ARRAY, classId: 0 };
    if (normalized === "PackedStringArray") return { tag: TYPE_TAGS.PACKED_STRING_ARRAY, classId: 0 };
    if (normalized === "PackedVector2Array") return { tag: TYPE_TAGS.PACKED_VECTOR2_ARRAY, classId: 0 };
    if (normalized === "PackedVector3Array") return { tag: TYPE_TAGS.PACKED_VECTOR3_ARRAY, classId: 0 };
    if (normalized === "PackedVector4Array") return { tag: TYPE_TAGS.PACKED_VECTOR4_ARRAY, classId: 0 };
    if (normalized === "PackedColorArray") return { tag: TYPE_TAGS.PACKED_COLOR_ARRAY, classId: 0 };
    if (classIdByName.has(normalized)) {
      return { tag: TYPE_TAGS.OBJECT, classId: classIdByName.get(normalized) };
    }
    throw new Error(`Unsupported Godot type '${normalized}' in ${contextLabel}.`);
  }

  const stringOffsets = new Map();
  const stringBytes = [];
  internString("");

  function internString(value) {
    const text = String(value || "");
    if (stringOffsets.has(text)) return stringOffsets.get(text);
    const offset = stringBytes.length;
    const encoded = Buffer.from(text, "utf8");
    for (let i = 0; i < encoded.length; i += 1) {
      stringBytes.push(encoded[i]);
    }
    stringBytes.push(0);
    stringOffsets.set(text, offset);
    return offset;
  }

  const classEntries = [];
  const methodEntries = [];
  const propertyEntries = [];
  const signalEntries = [];
  const argEntries = [];

  for (const [className, modelCls] of Object.entries(modelClasses)) {
    const extCls = extClassByName.get(className);
    if (!extCls) {
      throw new Error(`Missing class '${className}' in extension_api.json.`);
    }
    const classId = Number(modelCls.classId) >>> 0;
    const parentName = String(modelCls.inherits || extCls.inherits || "");
    const parentClassId = parentName ? (classIdByName.get(parentName) || 0) : 0;
    const isRefCounted = inheritsFrom(className, "RefCounted");
    let classFlags = 0;
    if (modelCls.constructible === true) classFlags |= 1;
    if (singletonNames.has(className)) classFlags |= 2;
    if (isRefCounted) classFlags |= 4;
    const classNameOffset = internString(className);
    classEntries.push({
      classId,
      parentClassId,
      nameOffset: classNameOffset,
      flags: classFlags,
    });

    const extMethodsByName = new Map((extCls.methods || []).map(m => [String(m.name), m]));
    for (const [methodName, modelMethod] of Object.entries(modelCls.methods || {})) {
      const extMethod = extMethodsByName.get(methodName);
      if (!extMethod) {
        throw new Error(`Missing method '${className}.${methodName}' in extension_api.json.`);
      }
      const methodId = Number(modelMethod.methodId) >>> 0;
      const isVariantSlowPath = modelMethod.path === "variant-slow-path";
      const methodHash = Number(extMethod.hash || 0) >>> 0;
      if (!isVariantSlowPath && !methodHash) {
        throw new Error(`Missing hash for '${className}.${methodName}'.`);
      }
      const extArgs = Array.isArray(extMethod.arguments) ? extMethod.arguments : [];
      const modelArgs = Array.isArray(modelMethod.arguments) ? modelMethod.arguments : [];
      if (extArgs.length !== modelArgs.length) {
        throw new Error(`Argument count mismatch for '${className}.${methodName}': ext=${extArgs.length}, model=${modelArgs.length}.`);
      }
      const requiredArgCount = Number(modelMethod.requiredArgumentCount ?? extArgs.length);
      const inoutSet = new Set(modelMethod.containerSemantics?.inoutArgumentIndexes || []);
      const argsOffset = argEntries.length;
      for (let i = 0; i < extArgs.length; i += 1) {
        const rawArgType = String(extArgs[i].type || "Variant");
        const argType = isVariantSlowPath
          ? { tag: TYPE_TAGS.VARIANT, classId: 0 }
          : classifyType(rawArgType, `${className}.${methodName}.arg[${i}]`);
        let argFlags = 0;
        if (i >= requiredArgCount) argFlags |= 1;
        if (inoutSet.has(i)) argFlags |= 2;
        if (argType.tag === TYPE_TAGS.OBJECT && inheritsFrom(rawArgType, "RefCounted")) {
          argFlags |= 4;
        }
        argEntries.push({
          expectedClassId: argType.classId,
          typeTag: argType.tag,
          flags: argFlags,
        });
      }
      const rawReturnType = String(extMethod.return_value?.type || "void");
      const returnType = isVariantSlowPath
        ? { tag: (rawReturnType === "void" || rawReturnType === "Nil") ? TYPE_TAGS.VOID : TYPE_TAGS.VARIANT, classId: 0 }
        : classifyType(
            rawReturnType,
            `${className}.${methodName}.return`,
          );
      const fullKey = `${className}.${methodName}`;
      const disposalMode = methodDisposalModes.get(fullKey) || "";
      if (disposalMode && disposalMode !== "deferred-queue-free") {
        throw new Error(`Unsupported disposal mode '${disposalMode}' for ${fullKey}.`);
      }
      let methodFlags = 0;
      if (modelMethod.isStatic === true || extMethod.is_static === true) methodFlags |= 1;
      if (modelMethod.isVararg === true || extMethod.is_vararg === true) methodFlags |= 2;
      if (modelMethod.path === "variant-slow-path") methodFlags |= 4;
      if (objectReturningVariantMethods.has(fullKey)) methodFlags |= 8;
      if (disposalMode === "deferred-queue-free") methodFlags |= 16;
      if (inoutSet.size > 0) methodFlags |= 32;

      methodEntries.push({
        declaringClassId: classId,
        methodId,
        methodHash,
        classNameOffset,
        methodNameOffset: internString(methodName),
        argsOffset,
        returnClassId: returnType.classId,
        argCount: extArgs.length,
        requiredArgCount,
        returnTypeTag: returnType.tag,
        flags: methodFlags,
      });
    }

    const extPropsByName = new Map((extCls.properties || []).map(p => [String(p.name), p]));
    for (const [propName, modelProp] of Object.entries(modelCls.properties || {})) {
      const extProp = extPropsByName.get(propName);
      if (!extProp) {
        throw new Error(`Missing property '${className}.${propName}' in extension_api.json.`);
      }
      const propertyId = Number(modelProp.propertyId) >>> 0;
      const readonly = modelProp.readonly === true || !extProp.setter;
      const getterResolved = extProp.getter ? findExtMethodInHierarchy(className, extProp.getter) : null;
      const setterResolved = !readonly && extProp.setter ? findExtMethodInHierarchy(className, extProp.setter) : null;
      const hasIndex = Number.isInteger(extProp.index) && extProp.index >= 0;
      const useFallback =
        modelProp.path === "variant-slow-path" ||
        !getterResolved ||
        !getterResolved.method.hash ||
        (!readonly && (!setterResolved || !setterResolved.method.hash));
      const setterArgs = setterResolved?.method?.arguments || [];
      const setterValueArgType = !useFallback && setterArgs.length === (hasIndex ? 2 : 1)
        ? String(setterArgs[hasIndex ? 1 : 0].type || "")
        : "";
      const getterReturnType = !useFallback && getterResolved?.method?.return_value?.type
        ? String(getterResolved.method.return_value.type)
        : "";
      const effectiveTypeName = setterValueArgType || getterReturnType || String(extProp.type || "Variant");
      const valueType = useFallback
        ? { tag: TYPE_TAGS.VARIANT, classId: 0 }
        : classifyType(effectiveTypeName, `${className}.${propName}`);
      let propFlags = 0;
      if (readonly) propFlags |= 1;
      if (useFallback) propFlags |= 2;
      if (hasIndex) propFlags |= 4;
      if (valueType.tag === TYPE_TAGS.OBJECT && inheritsFrom(effectiveTypeName, "RefCounted")) {
        propFlags |= 8;
      }

      propertyEntries.push({
        declaringClassId: classId,
        propertyId,
        propertyNameOffset: internString(propName),
        getterClassNameOffset: getterResolved ? internString(getterResolved.declaringClassName) : 0,
        getterNameOffset: getterResolved ? internString(getterResolved.method.name) : 0,
        getterHash: getterResolved ? (Number(getterResolved.method.hash || 0) >>> 0) : 0,
        setterClassNameOffset: setterResolved ? internString(setterResolved.declaringClassName) : 0,
        setterNameOffset: setterResolved ? internString(setterResolved.method.name) : 0,
        setterHash: setterResolved ? (Number(setterResolved.method.hash || 0) >>> 0) : 0,
        valueClassId: valueType.classId,
        propertyIndex: hasIndex ? Number(extProp.index) : -1,
        valueTypeTag: valueType.tag,
        flags: propFlags,
      });
    }

    for (const [signalName, modelSig] of Object.entries(modelCls.signals || {})) {
      let extSig = null;
      let curSigClass = className;
      const seenSigClasses = new Set();
      while (curSigClass && !seenSigClasses.has(curSigClass)) {
        seenSigClasses.add(curSigClass);
        const curExt = extClassByName.get(curSigClass);
        extSig = (curExt?.signals || []).find(s => s.name === signalName) || null;
        if (extSig) break;
        curSigClass = curExt?.inherits || modelClasses[curSigClass]?.inherits || "";
      }
      if (!extSig) {
        throw new Error(`Missing signal '${className}.${signalName}' in extension_api.json.`);
      }
      signalEntries.push({
        declaringClassId: classId,
        signalId: Number(modelSig.signalId) >>> 0,
        signalNameOffset: internString(signalName),
        argCount: Array.isArray(extSig.arguments) ? extSig.arguments.length : 0,
      });
    }
  }

  classEntries.sort((a, b) => a.classId - b.classId);
  methodEntries.sort((a, b) => (a.declaringClassId - b.declaringClassId) || (a.methodId - b.methodId));
  propertyEntries.sort((a, b) => (a.declaringClassId - b.declaringClassId) || (a.propertyId - b.propertyId));
  signalEntries.sort((a, b) => (a.declaringClassId - b.declaringClassId) || (a.signalId - b.signalId));

  // 生成 114 个内置 Utility 函数快路径（与 godot_ptrcall_bindings.cpp 保持 100% 语义一致）
  const utilityFunctions = (extensionApi.utility_functions || []).map((fn, index) => ({
    id: 720000 + index,
    name: String(fn.name),
    returnType: String(fn.return_type || "void"),
    arguments: (fn.arguments || []).map(arg => ({
      name: String(arg.name || ""),
      type: String(arg.type || "Variant"),
    })),
    isVararg: Boolean(fn.is_vararg),
    hash: Number(fn.hash || 0) >>> 0,
  }));

  function cppIdentifier(value, fallback = "value") {
    let identifier = String(value || fallback).replace(/[^A-Za-z0-9_]/g, "_");
    if (!identifier || !/^[A-Za-z_]/.test(identifier)) identifier = `_${identifier || fallback}`;
    const reserved = new Set(["class", "default", "delete", "operator", "template", "typename", "typeof"]);
    if (reserved.has(identifier)) identifier = `${identifier}_`;
    return identifier;
  }

  function packedArrayArgumentSignature(arguments_) {
    let signature = 0n;
    for (const [index, argument] of (arguments_ || []).entries()) {
      const type = String(argument.type || "Variant");
      signature |= (PACKED_ARRAY_SIGNATURE_KINDS.get(type) || 0n) << BigInt(index * 4);
    }
    return `${signature}ull`;
  }

  function utilityCallName(fn) {
    return fn.name === "typeof" ? "type_of" : fn.name;
  }

  function utilityThunkName(fn) {
    return `web_utility_call_${cppIdentifier(fn.name)}`;
  }

  function utilityVarargHelperName(fn) {
    return `call_web_utility_${cppIdentifier(fn.name)}_vararg`;
  }

  function utilityReturnKind(fn) {
    if (fn.name === "weakref") return "GodotTSXTypedReturnKind::OBJECT_HANDLE";
    const t = fn.returnType;
    if (t === "void" || t === "Nil") return "GodotTSXTypedReturnKind::NIL";
    if (t === "bool") return "GodotTSXTypedReturnKind::BOOL";
    if (t === "int") return "GodotTSXTypedReturnKind::INT";
    if (t === "float") return "GodotTSXTypedReturnKind::FLOAT";
    if (t === "String" || t === "StringName" || t === "NodePath") return "GodotTSXTypedReturnKind::STRING";
    if (t === "Variant" || t === "PackedByteArray" || t === "PackedInt64Array" || t === "RID") {
      return "GodotTSXTypedReturnKind::VARIANT_SLOW_PATH";
    }
    if (t === "Object") return "GodotTSXTypedReturnKind::OBJECT_HANDLE";
    throw new Error(`Unsupported utility return type '${t}' for ${fn.name}.`);
  }

  function utilityCppType(type) {
    if (type === "bool") return "bool";
    if (type === "int") return "int64_t";
    if (type === "float") return "double";
    if (type === "String") return "String";
    if (type === "StringName") return "StringName";
    if (type === "NodePath") return "NodePath";
    if (type === "Variant") return "Variant";
    if (type === "PackedByteArray") return "PackedByteArray";
    if (type === "PackedInt64Array") return "PackedInt64Array";
    if (type === "RID") return "RID";
    if (type === "Object") return "Object *";
    return "";
  }

  function utilityDecodeFn(type, objectAware) {
    if (type === "bool") return "web_decode_bool";
    if (type === "int") return "web_decode_int";
    if (type === "float") return "web_decode_float";
    if (type === "String") return "web_decode_string";
    if (type === "StringName") return "web_decode_string_name";
    if (type === "NodePath") return "web_decode_node_path";
    if (type === "Variant") return objectAware ? "web_decode_variant_with_objects" : "web_decode_variant";
    if (type === "PackedByteArray") return "web_decode_packed_byte_array";
    if (type === "Object") return "web_decode_object";
    return "";
  }

  function utilityDefaultValue(type) {
    if (type === "bool") return "false";
    if (type === "int") return "0";
    if (type === "float") return "0.0";
    if (type === "Variant") return "Variant()";
    if (type === "PackedByteArray") return "PackedByteArray()";
    if (type === "Object") return "nullptr";
    return "";
  }

  function utilityEncodeReturn(fn, expr) {
    const t = fn.returnType;
    if (t === "void" || t === "Nil") return [];
    if (fn.name === "weakref") {
      return [
        "  Object *ret_object = ret;",
        "  result.value.typed = GodotTSXTypedValueCodec::encode_object(godottsx_typed_class_id_for_object(ret_object), ret_object == nullptr ? 0 : store.bind_object(ret_object, godottsx_typed_class_id_for_object(ret_object), false));",
      ];
    }
    if (t === "bool") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_bool(${expr});`];
    if (t === "int") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_int(${expr});`];
    if (t === "float") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_float(${expr});`];
    if (t === "String") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_string(${expr});`];
    if (t === "StringName" || t === "NodePath") {
      return [`  result.value.typed = GodotTSXTypedValueCodec::encode_string(String(${expr}));`];
    }
    if (t === "Variant" || t === "PackedByteArray" || t === "PackedInt64Array" || t === "RID") {
      return [`  result.value.variant_slow_path = ${expr};`];
    }
    if (t === "Object") {
      return [
        `  result.value.typed = GodotTSXTypedValueCodec::encode_object(godottsx_typed_class_id_for_object(${expr}), ${expr} == nullptr ? 0 : store.bind_object(${expr}, godottsx_typed_class_id_for_object(${expr}), false));`,
      ];
    }
    return [];
  }

  function emitUtilitySection() {
    const lines = [];
    for (const fn of utilityFunctions) {
      if (nativeVarargUtilitySemantics.has(fn.name) && fn.isVararg) {
        const isVoid = fn.returnType === "void" || fn.returnType === "Nil";
        const retCpp = utilityCppType(fn.returnType);
        const callName = utilityCallName(fn);
        lines.push(`static ${isVoid ? "void" : retCpp} ${utilityVarargHelperName(fn)}(const Variant *variants, int arg_count) {`);
        lines.push("  switch (arg_count) {");
        for (let count = fn.arguments.length; count <= utilityVarargMaxArgs; count += 1) {
          const callArgs = Array.from({ length: count }, (_, idx) => `variants[${idx}]`).join(", ");
          lines.push(`    case ${count}:`);
          if (isVoid) {
            lines.push(`      UtilityFunctions::${callName}(${callArgs});`);
            lines.push("      return;");
          } else {
            lines.push(`      return UtilityFunctions::${callName}(${callArgs});`);
          }
        }
        lines.push(`    default: return${isVoid ? "" : ` ${retCpp}()`};`);
        lines.push("  }");
        lines.push("}");
      }
    }

    for (const fn of utilityFunctions) {
      const retKind = utilityReturnKind(fn);
      const isVararg = nativeVarargUtilitySemantics.has(fn.name) && fn.isVararg;
      const isVoid = fn.returnType === "void" || fn.returnType === "Nil";
      const objectAware = objectAwareUtilitySemantics.has(fn.name);
      lines.push(`static GodotTSXTypedCallResult ${utilityThunkName(fn)}(GodotTSXTypedHandleStore &store, const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedValue *args, int arg_count) {`);
      lines.push("  GodotTSXTypedCallResult result;");
      if (fn.returnType !== "Object" && fn.name !== "weakref") lines.push("  (void)store;");
      if (isVararg) {
        lines.push(`  if (arg_count < ${fn.arguments.length} || arg_count > ${utilityVarargMaxArgs}) return make_web_utility_type_mismatch();`);
        lines.push(`  Variant variant_args[${utilityVarargMaxArgs}];`);
        lines.push("  if (!web_decode_vararg_variants_with_objects(validated, args, arg_count, variant_args)) return make_web_utility_type_mismatch();");
        if (isVoid) {
          lines.push(`  ${utilityVarargHelperName(fn)}(variant_args, arg_count);`);
        } else {
          lines.push(`  const ${utilityCppType(fn.returnType)} ret = ${utilityVarargHelperName(fn)}(variant_args, arg_count);`);
        }
      } else {
        if (!objectAware) lines.push("  (void)validated;");
        lines.push(`  if (arg_count != ${fn.arguments.length}) return make_web_utility_type_mismatch();`);
        const argNames = [];
        for (let i = 0; i < fn.arguments.length; i += 1) {
          const arg = fn.arguments[i];
          const argName = cppIdentifier(arg.name || `arg${i}`);
          const cppType = utilityCppType(arg.type);
          const decodeFn = utilityDecodeFn(arg.type, objectAware);
          const defVal = utilityDefaultValue(arg.type);
          argNames.push(argName);
          lines.push(defVal ? `  ${cppType} ${argName} = ${defVal};` : `  ${cppType} ${argName};`);
          const decodeCallArgs = (decodeFn === "web_decode_object" || decodeFn === "web_decode_variant_with_objects")
            ? `validated, ${i}, args[${i}], ${argName}`
            : `args[${i}], ${argName}`;
          lines.push(`  if (!${decodeFn}(${decodeCallArgs})) return make_web_utility_type_mismatch();`);
        }
        if (objectAware) {
          const ptrs = [];
          for (let i = 0; i < fn.arguments.length; i += 1) {
            const t = fn.arguments[i].type;
            const n = argNames[i];
            if (["Variant", "String", "StringName", "NodePath", "PackedByteArray", "PackedInt64Array", "RID"].includes(t)) {
              ptrs.push(`&${n}`);
            } else {
              const ct = utilityCppType(t);
              lines.push(`  ${ct} ${n}_encoded;`);
              lines.push(`  PtrToArg<${ct}>::encode(${n}, &${n}_encoded);`);
              ptrs.push(`&${n}_encoded`);
            }
          }
          lines.push(`  static GDExtensionPtrUtilityFunction utility_fn = ::godot::gdextension_interface::variant_get_ptr_utility_function(StringName(${JSON.stringify(utilityCallName(fn))})._native_ptr(), ${fn.hash}u);`);
          lines.push("  if (utility_fn == nullptr) return make_web_utility_type_mismatch();");
          const callSuffix = ptrs.length > 0 ? `, ${ptrs.join(", ")}` : "";
          if (isVoid) {
            lines.push(`  ::godot::internal::_call_utility_no_ret(utility_fn${callSuffix});`);
          } else if (fn.returnType === "Object") {
            lines.push(`  Object *ret = ::godot::internal::_call_utility_ret_obj(utility_fn${callSuffix});`);
          } else {
            const ct = utilityCppType(fn.returnType);
            const abiType = fn.returnType === "bool" ? "int8_t" : ct;
            lines.push(`  const ${ct} ret = ::godot::internal::_call_utility_ret<${abiType}>(utility_fn${callSuffix});`);
          }
        } else {
          const callExpr = `UtilityFunctions::${utilityCallName(fn)}(${argNames.join(", ")})`;
          if (isVoid) {
            lines.push(`  ${callExpr};`);
          } else if (fn.returnType === "Object") {
            lines.push(`  Object *ret = ${callExpr};`);
          } else {
            lines.push(`  const ${utilityCppType(fn.returnType)} ret = ${callExpr};`);
          }
        }
      }
      lines.push(`  result.value.kind = ${retKind};`);
      lines.push(...utilityEncodeReturn(fn, "ret"));
      lines.push("  return result;");
      lines.push("}");
    }

    lines.push("static void register_web_compact_utility_functions(GodotTSXTypedBindingRegistry &registry) {");
    for (const fn of utilityFunctions) {
      lines.push(`  registry.register_utility_function(${fn.id}u, ${utilityThunkName(fn)}, ${packedArrayArgumentSignature(fn.arguments)});`);
    }
    lines.push("}");
    return lines.join("\n");
  }

  function formatByteArray(bytes) {
    const rows = [];
    for (let i = 0; i < bytes.length; i += 32) {
      rows.push(`  ${bytes.slice(i, i + 32).join(",")},`);
    }
    return rows.join("\n");
  }

  const output = [
    "// 自动生成的 Web 紧凑动态绑定静态元数据表（请通过 generate-web-compact-bindings.cjs 更新）。",
    `static constexpr uint32_t kWebCompactClassCount = ${classEntries.length}u;`,
    `static constexpr uint32_t kWebCompactMethodCount = ${methodEntries.length}u;`,
    `static constexpr uint32_t kWebCompactPropertyCount = ${propertyEntries.length}u;`,
    `static constexpr uint32_t kWebCompactSignalCount = ${signalEntries.length}u;`,
    `static constexpr uint32_t kWebCompactArgCount = ${argEntries.length}u;`,
    "",
    `static const uint8_t kWebCompactStringPool[${stringBytes.length}] = {`,
    formatByteArray(stringBytes),
    "};",
    "",
    `static constexpr WebCompactClassInfo kWebCompactClasses[${classEntries.length}] = {`,
    ...classEntries.map(
      c => `  {${c.classId}u, ${c.parentClassId}u, ${c.nameOffset}u, ${c.flags}u},`,
    ),
    "};",
    "",
    `static constexpr WebCompactArgSpec kWebCompactArgs[${Math.max(1, argEntries.length)}] = {`,
    ...(argEntries.length > 0
      ? argEntries.map(a => `  {${a.expectedClassId}u, ${a.typeTag}u, ${a.flags}u},`)
      : ["  {0u, 0u, 0u},"]),
    "};",
    "",
    `static constexpr WebCompactMethodInfo kWebCompactMethods[${methodEntries.length}] = {`,
    ...methodEntries.map(
      m =>
        `  {${m.declaringClassId}u, ${m.methodId}u, ${m.methodHash}u, ${m.classNameOffset}u, ${m.methodNameOffset}u, ${m.argsOffset}u, ${m.returnClassId}u, ${m.argCount}u, ${m.requiredArgCount}u, ${m.returnTypeTag}u, ${m.flags}u},`,
    ),
    "};",
    "",
    `static constexpr WebCompactPropertyInfo kWebCompactProperties[${propertyEntries.length}] = {`,
    ...propertyEntries.map(
      p =>
        `  {${p.declaringClassId}u, ${p.propertyId}u, ${p.propertyNameOffset}u, ${p.getterClassNameOffset}u, ${p.getterNameOffset}u, ${p.getterHash}u, ${p.setterClassNameOffset}u, ${p.setterNameOffset}u, ${p.setterHash}u, ${p.valueClassId}u, ${p.propertyIndex}, ${p.valueTypeTag}u, ${p.flags}u},`,
    ),
    "};",
    "",
    `static constexpr WebCompactSignalInfo kWebCompactSignals[${signalEntries.length}] = {`,
    ...signalEntries.map(
      s => `  {${s.declaringClassId}u, ${s.signalId}u, ${s.signalNameOffset}u, ${s.argCount}u, 0u},`,
    ),
    "};",
    "",
    emitUtilitySection(),
    "",
  ].join("\n");

  fs.mkdirSync(path.dirname(outFilePath), { recursive: true });
  if (!fs.existsSync(outFilePath) || fs.readFileSync(outFilePath, "utf8") !== output) {
    fs.writeFileSync(outFilePath, output, "utf8");
  }

  return {
    outFilePath,
    classes: classEntries.length,
    methods: methodEntries.length,
    properties: propertyEntries.length,
    signals: signalEntries.length,
    args: argEntries.length,
    utilities: utilityFunctions.length,
    stringPoolBytes: stringBytes.length,
    generatedSourceBytes: Buffer.byteLength(output, "utf8"),
  };
}

if (require.main === module) {
  const summary = generateWebCompactBindingsData();
  console.log(
    `Web 紧凑绑定表已生成：classes=${summary.classes}, methods=${summary.methods}, properties=${summary.properties}, signals=${summary.signals}, utilities=${summary.utilities}, stringPool=${(summary.stringPoolBytes / 1024).toFixed(1)}KB`,
  );
}

module.exports = {
  generateWebCompactBindingsData,
};
