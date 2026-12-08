"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotPackedColorArray = exports.GodotPackedVector4Array = exports.GodotPackedVector3Array = exports.GodotPackedVector2Array = exports.GodotPackedStringArray = exports.GodotPackedFloat64Array = exports.GodotPackedFloat32Array = exports.GodotPackedInt64Array = exports.GodotPackedInt32Array = exports.GodotPackedByteArray = exports.PackedColorArray = exports.PackedVector4Array = exports.PackedVector3Array = exports.PackedVector2Array = exports.PackedStringArray = exports.PackedFloat64Array = exports.PackedFloat32Array = exports.PackedInt64Array = exports.PackedInt32Array = exports.PackedByteArray = exports.GodotDictionary = exports.GodotArray = void 0;
exports.inout = inout;
exports.isCallOutcome = isCallOutcome;
const NATIVE_CONTAINER_FACTORIES_PROPERTY = "__godottsxNativeContainerFactoriesV2";
const NATIVE_CONTAINER_INITIALIZERS_PROPERTY = "__godottsxNativeContainerInitializersV2";
const INITIALIZATION_CHUNK_SIZE = 1024;
const INITIALIZER_REGISTRY_BRAND = Symbol.for("godottsx.native-container-initializers.v2.brand");
const INITIALIZER_REGISTRY_SCHEMA = Symbol.for("godottsx.native-container-initializers.v2.schema");
const NATIVE_CONTAINER_TYPE_NAMES = Object.freeze([
    "Array", "Dictionary", "PackedByteArray", "PackedInt32Array", "PackedInt64Array",
    "PackedFloat32Array", "PackedFloat64Array", "PackedStringArray", "PackedVector2Array",
    "PackedVector3Array", "PackedVector4Array", "PackedColorArray",
]);
const sequenceHelperPrototype = {
    *[Symbol.iterator]() {
        for (let index = 0; index < this.length; index += 1)
            yield this.get(index);
    },
};
const dictionaryHelperPrototype = {
    [Symbol.iterator]() {
        return this.entries();
    },
};
const TrustedUint8Array = Uint8Array;
const TrustedInt32Array = Int32Array;
const TrustedBigInt64Array = BigInt64Array;
const TrustedFloat32Array = Float32Array;
const TrustedFloat64Array = Float64Array;
const factoryRegistry = readFactoryRegistry();
const arrayBinding = bindNativeConstructor("Array", sequenceHelperPrototype, "push");
const dictionaryBinding = bindNativeConstructor("Dictionary", dictionaryHelperPrototype, "set");
const packedByteBinding = bindNativeConstructor("PackedByteArray", sequenceHelperPrototype, "push");
const packedInt32Binding = bindNativeConstructor("PackedInt32Array", sequenceHelperPrototype, "push");
const packedInt64Binding = bindNativeConstructor("PackedInt64Array", sequenceHelperPrototype, "push");
const packedFloat32Binding = bindNativeConstructor("PackedFloat32Array", sequenceHelperPrototype, "push");
const packedFloat64Binding = bindNativeConstructor("PackedFloat64Array", sequenceHelperPrototype, "push");
const packedStringBinding = bindNativeConstructor("PackedStringArray", sequenceHelperPrototype, "push");
const packedVector2Binding = bindNativeConstructor("PackedVector2Array", sequenceHelperPrototype, "push");
const packedVector3Binding = bindNativeConstructor("PackedVector3Array", sequenceHelperPrototype, "push");
const packedVector4Binding = bindNativeConstructor("PackedVector4Array", sequenceHelperPrototype, "push");
const packedColorBinding = bindNativeConstructor("PackedColorArray", sequenceHelperPrototype, "push");
installInitializerRegistry({
    Array: initializeArray(arrayBinding.nativePush),
    Dictionary: initializeDictionary(dictionaryBinding.nativeSet),
    PackedByteArray: packedInitializer("PackedByteArray", validateByte, packedByteBinding.nativePush, packedByteBinding.nativeCopyFrom, TrustedUint8Array),
    PackedInt32Array: packedInitializer("PackedInt32Array", validateInt32, packedInt32Binding.nativePush, packedInt32Binding.nativeCopyFrom, TrustedInt32Array),
    PackedInt64Array: packedInitializer("PackedInt64Array", validateInt64, packedInt64Binding.nativePush, packedInt64Binding.nativeCopyFrom, TrustedBigInt64Array),
    PackedFloat32Array: packedInitializer("PackedFloat32Array", validateFloat, packedFloat32Binding.nativePush, packedFloat32Binding.nativeCopyFrom, TrustedFloat32Array),
    PackedFloat64Array: packedInitializer("PackedFloat64Array", validateFloat, packedFloat64Binding.nativePush, packedFloat64Binding.nativeCopyFrom, TrustedFloat64Array),
    PackedStringArray: packedInitializer("PackedStringArray", validateString, packedStringBinding.nativePush),
    PackedVector2Array: packedInitializer("PackedVector2Array", vectorValidator("Vector2", ["x", "y"]), packedVector2Binding.nativePush, packedVector2Binding.nativeCopyFrom, TrustedFloat32Array),
    PackedVector3Array: packedInitializer("PackedVector3Array", vectorValidator("Vector3", ["x", "y", "z"]), packedVector3Binding.nativePush, packedVector3Binding.nativeCopyFrom, TrustedFloat32Array),
    PackedVector4Array: packedInitializer("PackedVector4Array", vectorValidator("Vector4", ["x", "y", "z", "w"]), packedVector4Binding.nativePush, packedVector4Binding.nativeCopyFrom, TrustedFloat32Array),
    PackedColorArray: packedInitializer("PackedColorArray", vectorValidator("Color", ["r", "g", "b", "a"]), packedColorBinding.nativePush, packedColorBinding.nativeCopyFrom, TrustedFloat32Array),
});
exports.GodotArray = arrayBinding.factory;
exports.GodotDictionary = dictionaryBinding.factory;
exports.PackedByteArray = packedByteBinding.factory;
exports.GodotPackedByteArray = exports.PackedByteArray;
exports.PackedInt32Array = packedInt32Binding.factory;
exports.GodotPackedInt32Array = exports.PackedInt32Array;
exports.PackedInt64Array = packedInt64Binding.factory;
exports.GodotPackedInt64Array = exports.PackedInt64Array;
exports.PackedFloat32Array = packedFloat32Binding.factory;
exports.GodotPackedFloat32Array = exports.PackedFloat32Array;
exports.PackedFloat64Array = packedFloat64Binding.factory;
exports.GodotPackedFloat64Array = exports.PackedFloat64Array;
exports.PackedStringArray = packedStringBinding.factory;
exports.GodotPackedStringArray = exports.PackedStringArray;
exports.PackedVector2Array = packedVector2Binding.factory;
exports.GodotPackedVector2Array = exports.PackedVector2Array;
exports.PackedVector3Array = packedVector3Binding.factory;
exports.GodotPackedVector3Array = exports.PackedVector3Array;
exports.PackedVector4Array = packedVector4Binding.factory;
exports.GodotPackedVector4Array = exports.PackedVector4Array;
exports.PackedColorArray = packedColorBinding.factory;
exports.GodotPackedColorArray = exports.PackedColorArray;
function inout(value) {
    return Object.freeze({ mode: "inout", value });
}
function isCallOutcome(value) {
    return typeof value === "object" && value !== null &&
        value.__godottsxType === "CallOutcome";
}
function installInitializerRegistry(initializers) {
    const runtimeGlobal = globalThis;
    const descriptor = Object.getOwnPropertyDescriptor(runtimeGlobal, NATIVE_CONTAINER_INITIALIZERS_PROPERTY);
    if (descriptor) {
        const installed = descriptor.value;
        const validDescriptor = descriptor.enumerable === false && descriptor.writable === false && descriptor.configurable === false;
        const validRegistry = validDescriptor && installed && typeof installed === "object" && Object.isFrozen(installed) &&
            installed[INITIALIZER_REGISTRY_BRAND] === factoryRegistry && installed[INITIALIZER_REGISTRY_SCHEMA] === 2 &&
            Object.getOwnPropertyNames(installed).length === NATIVE_CONTAINER_TYPE_NAMES.length &&
            NATIVE_CONTAINER_TYPE_NAMES.every((name) => {
                const entry = Object.getOwnPropertyDescriptor(installed, name);
                return entry?.enumerable === false && entry.writable === false && entry.configurable === false && typeof entry.value === "function";
            });
        if (!validRegistry) {
            throw new Error("JSB_NATIVE_CONTAINER_INITIALIZER_REGISTRY_INVALID: 当前 context 的 initializer registry 品牌或 schema 无效。");
        }
        return installed;
    }
    const registry = Object.create(null);
    for (const name of NATIVE_CONTAINER_TYPE_NAMES) {
        Object.defineProperty(registry, name, {
            value: initializers[name],
            configurable: false,
            writable: false,
            enumerable: false,
        });
    }
    Object.defineProperty(registry, INITIALIZER_REGISTRY_BRAND, { value: factoryRegistry });
    Object.defineProperty(registry, INITIALIZER_REGISTRY_SCHEMA, { value: 2 });
    Object.freeze(registry);
    Object.defineProperty(runtimeGlobal, NATIVE_CONTAINER_INITIALIZERS_PROPERTY, {
        value: registry,
        configurable: false,
        writable: false,
        enumerable: false,
    });
    return registry;
}
function readFactoryRegistry() {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, NATIVE_CONTAINER_FACTORIES_PROPERTY);
    if (!isImmutableOwnDataPropertyDescriptor(descriptor) || typeof descriptor.value !== "object" || descriptor.value === null) {
        return null;
    }
    const registry = descriptor.value;
    const valid = NATIVE_CONTAINER_TYPE_NAMES.every((name) => {
        const entry = Object.getOwnPropertyDescriptor(registry, name);
        return isImmutableOwnDataPropertyDescriptor(entry) && typeof entry.value === "function";
    });
    return valid ? registry : null;
}
function bindNativeConstructor(typeName, helperPrototype, methodName) {
    const factoryDescriptor = factoryRegistry === null
        ? undefined
        : Object.getOwnPropertyDescriptor(factoryRegistry, typeName);
    const factory = isImmutableOwnDataPropertyDescriptor(factoryDescriptor) ? factoryDescriptor.value : undefined;
    if (typeof factory === "function") {
        const prototypeDescriptor = Object.getOwnPropertyDescriptor(factory, "prototype");
        const prototype = isImmutableOwnDataPropertyDescriptor(prototypeDescriptor) ? prototypeDescriptor.value : undefined;
        if (typeof prototype !== "object" || prototype === null) {
            throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: ${typeName} 的原生 prototype descriptor 无效。`);
        }
        const methodDescriptor = Object.getOwnPropertyDescriptor(prototype, methodName);
        const method = isImmutableOwnDataPropertyDescriptor(methodDescriptor) ? methodDescriptor.value : undefined;
        if (typeof method !== "function") {
            throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: ${typeName} 缺少可信的原生 ${methodName} 方法。`);
        }
        const copyFromDescriptor = Object.getOwnPropertyDescriptor(prototype, "copyFrom");
        const nativeCopyFrom = isImmutableOwnDataPropertyDescriptor(copyFromDescriptor) && typeof copyFromDescriptor.value === "function"
            ? copyFromDescriptor.value
            : undefined;
        Object.setPrototypeOf(prototype, helperPrototype);
        return methodName === "push"
            ? { factory, nativePush: method, nativeCopyFrom }
            : { factory, nativeSet: method };
    }
    function NativeContainerBackendUnavailable() {
        throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: 当前运行时未安装 Godot 原生容器 backend，无法构造 ${typeName}。`);
    }
    Object.defineProperty(NativeContainerBackendUnavailable, "name", { value: typeName });
    Object.setPrototypeOf(NativeContainerBackendUnavailable.prototype, helperPrototype);
    return { factory: NativeContainerBackendUnavailable };
}
function initializeArray(nativePush) {
    return (wrapper, values) => initializeSequence(nativePush, wrapper, materializeIterable(values, "GodotArray"));
}
function initializeDictionary(nativeSet) {
    return (wrapper, entries) => {
        requireNativeMethod(nativeSet, "Dictionary.set");
        for (const [key, value] of materializeDictionaryEntries(entries))
            nativeSet(wrapper, key, value);
    };
}
function packedInitializer(label, validate, nativePush, nativeCopyFrom, fastTypedArrayCtor) {
    return (wrapper, values) => {
        if (nativeCopyFrom !== undefined && fastTypedArrayCtor !== undefined && values instanceof fastTypedArrayCtor) {
            nativeCopyFrom(wrapper, values);
            return;
        }
        initializeSequence(nativePush, wrapper, materializePackedValues(values, label, validate));
    };
}
function initializeSequence(nativePush, wrapper, values) {
    requireNativeMethod(nativePush, "container.push");
    for (let offset = 0; offset < values.length; offset += INITIALIZATION_CHUNK_SIZE) {
        nativePush(wrapper, ...values.slice(offset, offset + INITIALIZATION_CHUNK_SIZE));
    }
}
function requireNativeMethod(method, label) {
    if (typeof method !== "function") {
        throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: 原生初始化方法 ${label} 不可用。`);
    }
}
function materializeIterable(values, label) {
    if (values === undefined)
        return [];
    const iterator = values[Symbol.iterator];
    if (typeof iterator !== "function") {
        throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 初始值必须是 iterable。`);
    }
    return Array.from(values);
}
function materializeDictionaryEntries(entries) {
    const values = materializeIterable(entries, "GodotDictionary");
    return values.map((entry, index) => {
        if (entry === null || entry === undefined || typeof entry[Symbol.iterator] !== "function") {
            throw new TypeError(`JSB_TYPE_MISMATCH: GodotDictionary 第 ${index} 项必须是 [key, value] entry。`);
        }
        const pair = Array.from(entry);
        if (pair.length !== 2) {
            throw new TypeError(`JSB_TYPE_MISMATCH: GodotDictionary 第 ${index} 项必须恰好包含 key 和 value。`);
        }
        return [pair[0], pair[1]];
    });
}
function materializePackedValues(values, label, validate) {
    if (values === undefined)
        return [];
    let materialized;
    if (typeof values[Symbol.iterator] === "function") {
        materialized = Array.from(values);
    }
    else {
        const arrayLike = values;
        const length = Number(arrayLike.length);
        if (!Number.isSafeInteger(length) || length < 0) {
            throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 初始值必须是 iterable 或有效 ArrayLike。`);
        }
        materialized = Array.from({ length }, (_, index) => arrayLike[index]);
    }
    for (let index = 0; index < materialized.length; index += 1)
        validate(materialized[index], index);
    return materialized;
}
function validateByte(value, index) {
    validateInteger(value, index, "PackedByteArray", 0, 255);
}
function validateInt32(value, index) {
    validateInteger(value, index, "PackedInt32Array", -2147483648, 2147483647);
}
function validateInteger(value, index, label, minimum, maximum) {
    if (typeof value !== "number") {
        throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 第 ${index} 项必须是 number。`);
    }
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < minimum || value > maximum) {
        throw new RangeError(`JSB_OUT_OF_RANGE: ${label} 第 ${index} 项超出精确范围。`);
    }
}
function validateInt64(value, index) {
    if (typeof value !== "bigint") {
        throw new TypeError(`JSB_TYPE_MISMATCH: PackedInt64Array 第 ${index} 项必须是 bigint。`);
    }
    if (value < -9223372036854775808n || value > 9223372036854775807n) {
        throw new RangeError(`JSB_OUT_OF_RANGE: PackedInt64Array 第 ${index} 项超出 int64 范围。`);
    }
}
function validateFloat(value, index) {
    if (typeof value !== "number") {
        throw new TypeError(`JSB_TYPE_MISMATCH: Packed float array 第 ${index} 项必须是 number。`);
    }
}
function validateString(value, index) {
    if (typeof value !== "string") {
        throw new TypeError(`JSB_TYPE_MISMATCH: PackedStringArray 第 ${index} 项必须是 string。`);
    }
}
function vectorValidator(godotType, components) {
    return (value, index) => {
        if (typeof value !== "object" || value === null ||
            value.__godotType !== godotType ||
            components.some((component) => !Number.isFinite(value[component]))) {
            throw new TypeError(`JSB_TYPE_MISMATCH: Packed${godotType}Array 第 ${index} 项必须是有限 ${godotType}。`);
        }
    };
}
function isImmutableOwnDataPropertyDescriptor(descriptor) {
    return descriptor !== undefined && "value" in descriptor &&
        descriptor.writable === false && descriptor.configurable === false && descriptor.enumerable === false;
}
