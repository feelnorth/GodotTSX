#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const defaultRegistryPath = path.join(
  root,
  ".generated/godot-full-api-registry/godot-full-api-registry.json",
);
const defaultOutputPath = path.join(
  root,
  ".generated/godot-typed-bindings/engine-typed-host-signature-analysis.json",
);

const BASIC_VALUE_TYPES = new Set([
  "String",
  "StringName",
  "NodePath",
  "RID",
  "Callable",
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

const PACKED_ARRAY_TYPES = new Set([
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

const VARIANT_CONTAINER_TYPES = new Set([
  "Variant",
  "Array",
  "Dictionary",
]);

function complexContainerKind(type) {
  const normalized = String(type || "void");
  if (VARIANT_CONTAINER_TYPES.has(normalized)) return normalized;
  if (PACKED_ARRAY_TYPES.has(normalized)) return normalized;
  if (/^typedarray::/i.test(normalized)) return normalized;
  if (/^typeddictionary::/i.test(normalized)) return normalized;
  return null;
}

function complexContainerFamilyKind(kind) {
  if (/^typedarray::/i.test(kind)) return "typed-array";
  if (/^typeddictionary::/i.test(kind)) return "typed-dictionary";
  if (PACKED_ARRAY_TYPES.has(kind)) return "packed-array";
  if (kind === "Variant") return "variant";
  if (kind === "Array") return "array";
  if (kind === "Dictionary") return "dictionary";
  return kind;
}

function complexContainerObjectOrValueKind(type, classNames) {
  const normalized = String(type || "void");
  const existing = basicValueObjectOrScalarKind(normalized, classNames);
  if (existing !== null) return existing;
  return complexContainerKind(normalized);
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取${label}“${filePath}”：${message}`);
  }
}

function scalarKind(type) {
  const normalized = String(type || "void");
  if (normalized === "bool") return "bool";
  if (
    normalized === "int" ||
    normalized.startsWith("enum::") ||
    normalized.startsWith("bitfield::")
  ) {
    return "int";
  }
  if (normalized === "float") return "float";
  if (normalized === "void") return "void";
  return null;
}

function objectOrScalarKind(type, classNames) {
  const scalar = scalarKind(type);
  if (scalar !== null) return scalar;
  return classNames.has(String(type || "")) ? "object" : null;
}

function basicValueObjectOrScalarKind(type, classNames) {
  const normalized = String(type || "");
  const existing = objectOrScalarKind(normalized, classNames);
  if (existing !== null) return existing;
  return BASIC_VALUE_TYPES.has(normalized) ? normalized : null;
}

function increment(map, key, sample) {
  let family = map.get(key);
  if (!family) {
    family = { signature: key, count: 0, samples: [] };
    map.set(key, family);
  }
  family.count += 1;
  if (family.samples.length < 8) family.samples.push(sample);
}

function sortedFamilies(map) {
  return [...map.values()].sort(
    (left, right) =>
      right.count - left.count || left.signature.localeCompare(right.signature),
  );
}

function main() {
  const registryPath = process.argv[2]
    ? path.resolve(root, process.argv[2])
    : defaultRegistryPath;
  const outputPath = process.argv[3]
    ? path.resolve(root, process.argv[3])
    : defaultOutputPath;
  const registry = readJson(registryPath, "Godot 全量 API 注册表");

  if (
    registry.schemaVersion !== 1 ||
    registry.failClosed !== true ||
    !registry.apiSource ||
    registry.apiSource.kind !== "real-godot-extension-api" ||
    !Array.isArray(registry.classes)
  ) {
    throw new Error("Godot 全量 API 注册表不满足 fail-closed 输入契约。");
  }

  const scalarFamilies = new Map();
  const multiScalarFamilies = new Map();
  const objectAndSingletonFamilies = new Map();
  const basicValueFamilies = new Map();
  const complexContainerFamilies = new Map();
  const arityCounts = new Map();
  const objectAndSingletonArityCounts = new Map();
  const basicValueArityCounts = new Map();
  const basicValueOccurrences = new Map();
  const complexContainerArityCounts = new Map();
  const complexContainerOccurrences = new Map();
  const complexContainerExclusions = new Map();
  const classNames = new Set(registry.classes.map((cls) => cls.name));
  const singletonNames = new Set(
    (registry.singletons || [])
      .map((singleton) =>
        typeof singleton === "string"
          ? singleton
          : singleton && (singleton.type || singleton.name),
      )
      .filter(Boolean),
  );
  let instanceNonVarargMethods = 0;
  let scalarMethods = 0;
  let multiScalarMethods = 0;
  let objectAndSingletonMethods = 0;
  let objectArgumentMethods = 0;
  let objectReturnMethods = 0;
  let singletonMethods = 0;
  let singletonObjectMethods = 0;
  let basicValueMethods = 0;
  let basicValueArgumentMethods = 0;
  let basicValueReturnMethods = 0;
  let basicValueSingletonMethods = 0;
  let complexContainerCandidateMethods = 0;
  let complexContainerMethods = 0;
  let complexContainerArgumentMethods = 0;
  let complexContainerReturnMethods = 0;
  let complexContainerSingletonMethods = 0;
  let complexContainerVariantMethods = 0;
  let complexContainerArrayMethods = 0;
  let complexContainerDictionaryMethods = 0;
  let complexContainerTypedArrayMethods = 0;
  let complexContainerTypedDictionaryMethods = 0;
  let complexContainerPackedArrayMethods = 0;

  for (const cls of registry.classes) {
    for (const method of cls.methods || []) {
      const methodArguments = method.arguments || [];
      const methodTypes = [
        ...methodArguments.map((argument) => String(argument.type || "Variant")),
        String(method.returnType || "void"),
      ];
      const containerKinds = methodTypes
        .map(complexContainerKind)
        .filter((kind) => kind !== null);
      if (containerKinds.length > 0) {
        complexContainerCandidateMethods += 1;
        let exclusionReason = null;
        if (method.isStatic) exclusionReason = "static-method";
        else if (method.isVararg) exclusionReason = "vararg-method";
        else if (method.isVirtual) exclusionReason = "virtual-method";
        else if (String(method.name || "").startsWith("_")) {
          exclusionReason = "extension-callback-method";
        } else if (!Number.isInteger(method.hash) || method.hash <= 0) {
          exclusionReason = "invalid-method-hash";
        } else if (methodArguments.length > 14) {
          exclusionReason = "argument-count-exceeds-14";
        }

        const complexArgumentKinds = methodArguments.map((argument) =>
          complexContainerObjectOrValueKind(argument.type, classNames),
        );
        const complexReturnKind = complexContainerObjectOrValueKind(
          method.returnType,
          classNames,
        );
        if (
          exclusionReason === null &&
          (complexReturnKind === null ||
            complexArgumentKinds.some((kind) => kind === null))
        ) {
          exclusionReason = "unsupported-companion-type";
        }

        if (exclusionReason !== null) {
          increment(
            complexContainerExclusions,
            exclusionReason,
            `${cls.name}.${method.name}`,
          );
        } else {
          const singleton = singletonNames.has(cls.name);
          const argumentContainerKinds = complexArgumentKinds.filter(
            (kind) => complexContainerKind(kind) !== null,
          );
          const returnContainerKind = complexContainerKind(complexReturnKind);
          complexContainerMethods += 1;
          if (argumentContainerKinds.length > 0) {
            complexContainerArgumentMethods += 1;
          }
          if (returnContainerKind !== null) complexContainerReturnMethods += 1;
          if (singleton) complexContainerSingletonMethods += 1;
          if (containerKinds.includes("Variant")) {
            complexContainerVariantMethods += 1;
          }
          if (containerKinds.includes("Array")) complexContainerArrayMethods += 1;
          if (containerKinds.includes("Dictionary")) {
            complexContainerDictionaryMethods += 1;
          }
          if (containerKinds.some((kind) => /^typedarray::/i.test(kind))) {
            complexContainerTypedArrayMethods += 1;
          }
          if (containerKinds.some((kind) => /^typeddictionary::/i.test(kind))) {
            complexContainerTypedDictionaryMethods += 1;
          }
          if (containerKinds.some((kind) => PACKED_ARRAY_TYPES.has(kind))) {
            complexContainerPackedArrayMethods += 1;
          }
          for (const kind of containerKinds) {
            complexContainerOccurrences.set(
              kind,
              (complexContainerOccurrences.get(kind) || 0) + 1,
            );
          }
          const signature = `${complexArgumentKinds
            .map((kind) =>
              complexContainerKind(kind) === null
                ? kind
                : complexContainerFamilyKind(kind),
            )
            .join(",")} -> ${
            returnContainerKind === null
              ? complexReturnKind
              : complexContainerFamilyKind(returnContainerKind)
          }${singleton ? " [singleton]" : ""}`;
          increment(
            complexContainerFamilies,
            signature,
            `${cls.name}.${method.name}`,
          );
          complexContainerArityCounts.set(
            methodArguments.length,
            (complexContainerArityCounts.get(methodArguments.length) || 0) + 1,
          );
        }
      }

      if (method.isStatic || method.isVararg) continue;
      instanceNonVarargMethods += 1;

      const typedArgumentKinds = (method.arguments || []).map((argument) =>
        objectOrScalarKind(argument.type, classNames),
      );
      const typedReturnKind = objectOrScalarKind(method.returnType, classNames);
      const hasObjectArgument = typedArgumentKinds.includes("object");
      const hasObjectReturn = typedReturnKind === "object";
      const singleton = singletonNames.has(cls.name);
      if (
        Number.isInteger(method.hash) &&
        method.hash > 0 &&
        typedArgumentKinds.length <= 14 &&
        typedReturnKind !== null &&
        typedArgumentKinds.every((kind) => kind !== null) &&
        (hasObjectArgument || hasObjectReturn || singleton)
      ) {
        objectAndSingletonMethods += 1;
        if (hasObjectArgument) objectArgumentMethods += 1;
        if (hasObjectReturn) objectReturnMethods += 1;
        if (singleton) singletonMethods += 1;
        if (singleton && (hasObjectArgument || hasObjectReturn)) {
          singletonObjectMethods += 1;
        }
        const typedSignature = `${typedArgumentKinds.join(",")} -> ${typedReturnKind}${
          singleton ? " [singleton]" : ""
        }`;
        increment(
          objectAndSingletonFamilies,
          typedSignature,
          `${cls.name}.${method.name}`,
        );
        objectAndSingletonArityCounts.set(
          typedArgumentKinds.length,
          (objectAndSingletonArityCounts.get(typedArgumentKinds.length) || 0) + 1,
        );
      }

      const basicArgumentKinds = (method.arguments || []).map((argument) =>
        basicValueObjectOrScalarKind(argument.type, classNames),
      );
      const basicReturnKind = basicValueObjectOrScalarKind(
        method.returnType,
        classNames,
      );
      const hasBasicArgument = basicArgumentKinds.some((kind) =>
        BASIC_VALUE_TYPES.has(kind),
      );
      const hasBasicReturn = BASIC_VALUE_TYPES.has(basicReturnKind);
      if (
        Number.isInteger(method.hash) &&
        method.hash > 0 &&
        basicArgumentKinds.length <= 14 &&
        basicReturnKind !== null &&
        basicArgumentKinds.every((kind) => kind !== null) &&
        (hasBasicArgument || hasBasicReturn)
      ) {
        basicValueMethods += 1;
        if (hasBasicArgument) basicValueArgumentMethods += 1;
        if (hasBasicReturn) basicValueReturnMethods += 1;
        if (singleton) basicValueSingletonMethods += 1;
        for (const kind of [...basicArgumentKinds, basicReturnKind]) {
          if (!BASIC_VALUE_TYPES.has(kind)) continue;
          basicValueOccurrences.set(
            kind,
            (basicValueOccurrences.get(kind) || 0) + 1,
          );
        }
        const basicSignature = `${basicArgumentKinds
          .map((kind) => (BASIC_VALUE_TYPES.has(kind) ? "value" : kind))
          .join(",")} -> ${
          BASIC_VALUE_TYPES.has(basicReturnKind) ? "value" : basicReturnKind
        }${singleton ? " [singleton]" : ""}`;
        increment(
          basicValueFamilies,
          basicSignature,
          `${cls.name}.${method.name}`,
        );
        basicValueArityCounts.set(
          basicArgumentKinds.length,
          (basicValueArityCounts.get(basicArgumentKinds.length) || 0) + 1,
        );
      }

      const argumentKinds = (method.arguments || []).map((argument) =>
        scalarKind(argument.type),
      );
      const returnKind = scalarKind(method.returnType);
      if (argumentKinds.some((kind) => kind === null) || returnKind === null) {
        continue;
      }

      const signature = `${argumentKinds.join(",")} -> ${returnKind}`;
      const sample = `${cls.name}.${method.name}`;
      scalarMethods += 1;
      increment(scalarFamilies, signature, sample);
      arityCounts.set(
        argumentKinds.length,
        (arityCounts.get(argumentKinds.length) || 0) + 1,
      );
      if (argumentKinds.length >= 2) {
        multiScalarMethods += 1;
        increment(multiScalarFamilies, signature, sample);
      }
    }
  }

  const sortedScalarFamilies = sortedFamilies(scalarFamilies);
  const sortedMultiScalarFamilies = sortedFamilies(multiScalarFamilies);
  const sortedObjectAndSingletonFamilies = sortedFamilies(
    objectAndSingletonFamilies,
  );
  const sortedBasicValueFamilies = sortedFamilies(basicValueFamilies);
  const sortedComplexContainerFamilies = sortedFamilies(
    complexContainerFamilies,
  );
  if (sortedMultiScalarFamilies.length === 0) {
    throw new Error("全量 API 注册表没有可分析的多参数标量签名族。");
  }
  if (sortedObjectAndSingletonFamilies.length === 0) {
    throw new Error("全量 API 注册表没有可分析的 Object/singleton 签名族。");
  }
  if (sortedBasicValueFamilies.length === 0) {
    throw new Error("全量 API 注册表没有可分析的基础值类型签名族。");
  }
  if (sortedComplexContainerFamilies.length === 0) {
    throw new Error("全量 API 注册表没有可分析的复杂容器签名族。");
  }

  const report = {
    schemaVersion: 1,
    generatedFromFullApiRegistry: true,
    failClosed: true,
    registryPath: path.relative(root, registryPath).replace(/\\/g, "/"),
    apiSource: registry.apiSource,
    scalarTypePolicy: {
      bool: ["bool"],
      int: ["int", "enum::*", "bitfield::*"],
      float: ["float"],
      returnKinds: ["void", "bool", "int", "float"],
    },
    totals: {
      instanceNonVarargMethods,
      scalarMethods,
      multiScalarMethods,
      scalarSignatureFamilies: sortedScalarFamilies.length,
      multiScalarSignatureFamilies: sortedMultiScalarFamilies.length,
      objectAndSingletonMethods,
      objectArgumentMethods,
      objectReturnMethods,
      singletonMethods,
      singletonObjectMethods,
      objectAndSingletonSignatureFamilies:
        sortedObjectAndSingletonFamilies.length,
      basicValueMethods,
      basicValueArgumentMethods,
      basicValueReturnMethods,
      basicValueSingletonMethods,
      basicValueSignatureFamilies: sortedBasicValueFamilies.length,
      complexContainerCandidateMethods,
      complexContainerMethods,
      complexContainerArgumentMethods,
      complexContainerReturnMethods,
      complexContainerSingletonMethods,
      complexContainerVariantMethods,
      complexContainerArrayMethods,
      complexContainerDictionaryMethods,
      complexContainerTypedArrayMethods,
      complexContainerTypedDictionaryMethods,
      complexContainerPackedArrayMethods,
      complexContainerSignatureFamilies: sortedComplexContainerFamilies.length,
    },
    methodsByArity: [...arityCounts]
      .sort((left, right) => left[0] - right[0])
      .map(([argumentCount, count]) => ({ argumentCount, count })),
    scalarFamilies: sortedScalarFamilies,
    multiScalarFamilies: sortedMultiScalarFamilies,
    objectAndSingletonPolicy: {
      argumentKinds: ["bool", "int", "float", "object"],
      returnKinds: ["void", "bool", "int", "float", "object"],
      maximumArgumentCount: 14,
      requireMethodHash: true,
      includeSingletons: true,
      rejectStaticAndVararg: true,
      objectClassMetadataRequired: true,
    },
    objectAndSingletonMethodsByArity: [...objectAndSingletonArityCounts]
      .sort((left, right) => left[0] - right[0])
      .map(([argumentCount, count]) => ({ argumentCount, count })),
    objectAndSingletonFamilies: sortedObjectAndSingletonFamilies,
    basicValuePolicy: {
      types: [...BASIC_VALUE_TYPES],
      maximumArgumentCount: 14,
      requireMethodHash: true,
      rejectStaticAndVararg: true,
      requireAtLeastOneBasicValue: true,
    },
    basicValueMethodsByArity: [...basicValueArityCounts]
      .sort((left, right) => left[0] - right[0])
      .map(([argumentCount, count]) => ({ argumentCount, count })),
    basicValueOccurrences: [...basicValueOccurrences]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .map(([type, count]) => ({ type, count })),
    basicValueFamilies: sortedBasicValueFamilies,
    complexContainerPolicy: {
      variantContainers: [...VARIANT_CONTAINER_TYPES],
      packedArrays: [...PACKED_ARRAY_TYPES],
      includeTypedArrayDescriptors: true,
      includeTypedDictionaryDescriptors: true,
      maximumArgumentCount: 14,
      requireMethodHash: true,
      rejectStatic: true,
      rejectVararg: true,
      rejectVirtual: true,
      rejectExtensionCallbacks: true,
      requireAllCompanionTypesClosed: true,
    },
    complexContainerMethodsByArity: [...complexContainerArityCounts]
      .sort((left, right) => left[0] - right[0])
      .map(([argumentCount, count]) => ({ argumentCount, count })),
    complexContainerOccurrences: [...complexContainerOccurrences]
      .sort(
        (left, right) =>
          right[1] - left[1] || left[0].localeCompare(right[0]),
      )
      .map(([type, count]) => ({ type, count })),
    complexContainerExclusions: sortedFamilies(complexContainerExclusions),
    complexContainerFamilies: sortedComplexContainerFamilies,
    recommendedFirstFamily: {
      signature: sortedMultiScalarFamilies[0].signature,
      count: sortedMultiScalarFamilies[0].count,
      selectionRule: "highest-coverage",
    },
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(
    `Engine Typed Host 全量签名分析完成：${path.relative(root, outputPath)}`,
  );
  console.log(
    `多参数标量方法 ${multiScalarMethods} 个，首个签名族 ${report.recommendedFirstFamily.signature}（${report.recommendedFirstFamily.count} 个）。`,
  );
}

main();
