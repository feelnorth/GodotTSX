"use strict";

const PACKED_CONSTRUCTOR_NAMES = Object.freeze([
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

const CONSTRUCTOR_NAMES = Object.freeze([
  "GodotArray",
  "GodotDictionary",
  ...PACKED_CONSTRUCTOR_NAMES,
]);

function runNativeContainerConstructorScenario(sdk, options = {}) {
  const stressCount = Number(options.stressCount || 0);
  const requireOwnNativeMethods = options.requireOwnNativeMethods === true;
  const constructors = {};

  constructors.GodotArray = exerciseArray(
    sdk,
    new Set([1, 2]),
    requireOwnNativeMethods,
  );
  constructors.GodotDictionary = exerciseDictionary(
    sdk,
    new Map([["a", 1], ["b", 2]]),
    requireOwnNativeMethods,
  );

  const packedCases = [
    ["PackedByteArray", new Set([1, 2]), 9, 255],
    ["PackedInt32Array", new Int32Array([-2, 3]), -8, 2147483647],
    ["PackedInt64Array", new BigInt64Array([1n, -2n]), 9n, 9223372036854775807n],
    ["PackedFloat32Array", new Float32Array([1.5, -2.25]), 3.5, -4.75],
    ["PackedFloat64Array", new Float64Array([1.5, -2.25]), 3.5, -4.75],
    ["PackedStringArray", ["alpha", "beta"], "gamma", "delta"],
    ["PackedVector2Array", [new sdk.Vector2(1, 2), new sdk.Vector2(3, 4)], new sdk.Vector2(5, 6), new sdk.Vector2(7, 8)],
    ["PackedVector3Array", [new sdk.Vector3(1, 2, 3), new sdk.Vector3(4, 5, 6)], new sdk.Vector3(7, 8, 9), new sdk.Vector3(10, 11, 12)],
    ["PackedVector4Array", [new sdk.Vector4(1, 2, 3, 4), new sdk.Vector4(5, 6, 7, 8)], new sdk.Vector4(9, 10, 11, 12), new sdk.Vector4(13, 14, 15, 16)],
    ["PackedColorArray", [new sdk.Color(0.125, 0.25, 0.5, 0.75), new sdk.Color(0.875, 0.625, 0.375, 0.125)], new sdk.Color(0.25, 0.5, 0.75, 1), new sdk.Color(1, 0.75, 0.5, 0.25)],
  ];
  for (const [name, initial, replacement, appended] of packedCases) {
    constructors[name] = exercisePacked(
      sdk[name],
      initial,
      replacement,
      appended,
      requireOwnNativeMethods,
    );
  }

  const errors = {
    backendIndependentByteRange: captureCode(() => new sdk.PackedByteArray([1, -1])),
    backendIndependentInt64Type: captureCode(() => new sdk.PackedInt64Array([1])),
    dictionaryEntryShape: captureCode(() => new sdk.GodotDictionary([["valid", 1], ["broken"]])),
    arrayUnsupportedValue: captureCode(() => new sdk.GodotArray([Symbol("unsupported")])),
  };

  class DerivedArray extends sdk.GodotArray {
    push() { throw new Error("user-derived-push-must-not-run"); }
  }
  class DerivedDictionary extends sdk.GodotDictionary {
    set() { throw new Error("user-derived-set-must-not-run"); }
  }
  const derivedArray = new DerivedArray([21, 22]);
  const derivedDictionary = new DerivedDictionary([["native", 23]]);
  const overrideSafeInitialization = {
    array: normalizeValue(derivedArray.snapshot()),
    dictionary: normalizeValue(derivedDictionary.snapshot()),
    arrayInstanceOfDerived: derivedArray instanceof DerivedArray,
    arrayInstanceOfPublic: derivedArray instanceof sdk.GodotArray,
    dictionaryInstanceOfDerived: derivedDictionary instanceof DerivedDictionary,
    dictionaryInstanceOfPublic: derivedDictionary instanceof sdk.GodotDictionary,
  };
  derivedArray.dispose();
  derivedDictionary.dispose();

  for (let index = 0; index < stressCount; index += 1) {
    const Constructor = sdk[CONSTRUCTOR_NAMES[index % CONSTRUCTOR_NAMES.length]];
    const value = new Constructor();
    value.dispose();
  }

  return {
    constructors,
    compatibilityAliases: Object.fromEntries(PACKED_CONSTRUCTOR_NAMES.map((name) => [
      `Godot${name}`,
      sdk[`Godot${name}`] === sdk[name],
    ])),
    errors,
    overrideSafeInitialization,
    stressCount,
  };
}

function exerciseArray(sdk, initial, requireOwnNativeMethods) {
  const Constructor = sdk.GodotArray;
  const value = new Constructor(initial);
  assertWrapperContract(value, Constructor, requireOwnNativeMethods, ["get", "set", "push", "erase", "clear"]);
  value.set(0, 7);
  const pushedLength = value.push(3);
  const erasedTwoResult = value.erase(2);
  const erasedTwo = erasedTwoResult === undefined && !Array.from(value).includes(2);
  const beforeMissingErase = normalizeValue(value.snapshot());
  const erasedMissingResult = value.erase(99);
  const erasedMissing = erasedMissingResult === undefined &&
    JSON.stringify(normalizeValue(value.snapshot())) === JSON.stringify(beforeMissingErase);
  const iterated = Array.from(value, normalizeValue);
  const snapshot = normalizeValue(value.snapshot());
  const duplicate = value.duplicate();
  assert(duplicate instanceof Constructor, "GodotArray duplicate must preserve instanceof.");
  const duplicateSnapshot = normalizeValue(duplicate.snapshot());
  value.clear();
  const clearedLength = value.length;
  const privacy = inspectHandlePrivacy(value);
  value.dispose();
  const disposedCode = captureCode(() => value.get(0));
  const repeatDisposeCode = captureCode(() => value.dispose());
  duplicate.dispose();
  return {
    instanceOf: true,
    prototype: true,
    pushedLength,
    erasedTwo,
    erasedMissing,
    iterated,
    snapshot,
    duplicateSnapshot,
    clearedLength,
    privacy,
    disposedCode,
    repeatDisposeCode,
  };
}

function exerciseDictionary(sdk, entries, requireOwnNativeMethods) {
  const Constructor = sdk.GodotDictionary;
  const value = new Constructor(entries);
  assertWrapperContract(value, Constructor, requireOwnNativeMethods, ["get", "set", "has", "erase", "clear", "entries"]);
  value.set("c", 3);
  const hadA = value.has("a");
  const erasedB = value.erase("b");
  const snapshot = normalizeValue(value.snapshot());
  const iterated = normalizeValue(Array.from(value.entries()));
  const duplicate = value.duplicate();
  assert(duplicate instanceof Constructor, "GodotDictionary duplicate must preserve instanceof.");
  const duplicateSnapshot = normalizeValue(duplicate.snapshot());
  value.clear();
  const clearedLength = Array.from(value.entries()).length;
  const privacy = inspectHandlePrivacy(value);
  value.dispose();
  const disposedCode = captureCode(() => value.has("a"));
  const repeatDisposeCode = captureCode(() => value.dispose());
  duplicate.dispose();
  return {
    instanceOf: true,
    prototype: true,
    hadA,
    erasedB,
    snapshot,
    iterated,
    duplicateSnapshot,
    clearedLength,
    privacy,
    disposedCode,
    repeatDisposeCode,
  };
}

function exercisePacked(Constructor, initial, replacement, appended, requireOwnNativeMethods) {
  const value = new Constructor(initial);
  assertWrapperContract(value, Constructor, requireOwnNativeMethods, ["get", "set", "push", "clear"]);
  value.set(0, replacement);
  const pushedLength = value.push(appended);
  const iterated = Array.from(value, normalizeValue);
  const snapshot = normalizeValue(value.snapshot());
  const duplicate = value.duplicate();
  assert(duplicate instanceof Constructor, `${Constructor.name} duplicate must preserve instanceof.`);
  const duplicateSnapshot = normalizeValue(duplicate.snapshot());
  value.clear();
  const clearedLength = value.length;
  const privacy = inspectHandlePrivacy(value);
  value.dispose();
  const disposedCode = captureCode(() => value.get(0));
  const repeatDisposeCode = captureCode(() => value.dispose());
  duplicate.dispose();
  return {
    instanceOf: true,
    prototype: true,
    pushedLength,
    iterated,
    snapshot,
    duplicateSnapshot,
    clearedLength,
    privacy,
    disposedCode,
    repeatDisposeCode,
  };
}

function assertWrapperContract(value, Constructor, requireOwnNativeMethods, methods) {
  assert(value instanceof Constructor, `${Constructor.name} must satisfy instanceof.`);
  assert(Constructor.prototype.isPrototypeOf(value), `${Constructor.name} prototype must be in the wrapper chain.`);
  if (requireOwnNativeMethods) {
    for (const method of methods) {
      assert(Object.prototype.hasOwnProperty.call(value, method), `${Constructor.name}.${method} must remain an own native template method.`);
    }
    if ("length" in value) {
      assert(Object.prototype.hasOwnProperty.call(value, "length"), `${Constructor.name}.length must remain an own native template accessor.`);
    }
  }
}

function inspectHandlePrivacy(value) {
  const enumerable = [];
  for (const key in value) enumerable.push(key);
  return {
    propertyUndefined: value.handle === undefined,
    objectKeysHidden: !Object.keys(value).includes("handle"),
    ownNamesHidden: !Object.getOwnPropertyNames(value).includes("handle"),
    forInHidden: !enumerable.includes("handle"),
    jsonHidden: !String(JSON.stringify(value)).includes("handle"),
  };
}

function normalizeValue(value) {
  if (typeof value === "bigint") return `${value}n`;
  if (ArrayBuffer.isView(value)) return Array.from(value, normalizeValue);
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "r")) {
      return { r: value.r, g: value.g, b: value.b, a: value.a };
    }
    if (Object.prototype.hasOwnProperty.call(value, "w")) {
      return { x: value.x, y: value.y, z: value.z, w: value.w };
    }
    if (Object.prototype.hasOwnProperty.call(value, "z")) {
      return { x: value.x, y: value.y, z: value.z };
    }
    if (Object.prototype.hasOwnProperty.call(value, "x")) {
      return { x: value.x, y: value.y };
    }
  }
  return value;
}

function captureCode(operation) {
  try {
    operation();
    return "NO_ERROR";
  } catch (error) {
    const detail = String(error && error.message ? error.message : error);
    const matches = detail.match(/JSB_[A-Z0-9_]+/g);
    return matches ? matches[matches.length - 1] : detail;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

module.exports = {
  CONSTRUCTOR_NAMES,
  PACKED_CONSTRUCTOR_NAMES,
  runNativeContainerConstructorScenario,
};
