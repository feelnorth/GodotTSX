"use strict";

const assert = require("node:assert/strict");

const NATIVE_CONTAINER_FACTORY_REGISTRY_PROPERTY = "__godottsxNativeContainerFactoriesV2";

const NATIVE_CONTAINER_CONSTRUCTOR_NAMES = Object.freeze([
  "GodotArray",
  "GodotDictionary",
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

function normalizeNativeContainerConstructors(value) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), "nativeContainerConstructors must be an object");
  assert.equal(
    value.registryProperty,
    NATIVE_CONTAINER_FACTORY_REGISTRY_PROPERTY,
    `nativeContainerConstructors.registryProperty must be ${NATIVE_CONTAINER_FACTORY_REGISTRY_PROPERTY}`,
  );
  const identities = value.constructors;
  assert.ok(identities && typeof identities === "object" && !Array.isArray(identities), "nativeContainerConstructors.constructors must be an object");
  const actualNames = Object.keys(identities);
  assert.equal(actualNames.length, NATIVE_CONTAINER_CONSTRUCTOR_NAMES.length, "nativeContainerConstructors.constructors must contain exactly 12 names");
  for (const name of actualNames) {
    assert.ok(NATIVE_CONTAINER_CONSTRUCTOR_NAMES.includes(name), `nativeContainerConstructors.constructors has unexpected name: ${name}`);
  }
  const identityByName = {};
  for (const name of NATIVE_CONTAINER_CONSTRUCTOR_NAMES) {
    assert.equal(Object.hasOwn(identities, name), true, `nativeContainerConstructors.constructors missing: ${name}`);
    assert.equal(identities[name], true, `nativeContainerConstructors.constructors.${name} must be true`);
    identityByName[name] = true;
  }
  assert.equal(value.allRawFactoryIdentity, true, "nativeContainerConstructors.allRawFactoryIdentity must agree with all 12 identities");
  return {
    names: [...NATIVE_CONTAINER_CONSTRUCTOR_NAMES],
    identityByName,
    allRawFactoryIdentity: true,
  };
}

module.exports = {
  NATIVE_CONTAINER_FACTORY_REGISTRY_PROPERTY,
  NATIVE_CONTAINER_CONSTRUCTOR_NAMES,
  normalizeNativeContainerConstructors,
};
