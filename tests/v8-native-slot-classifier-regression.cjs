#!/usr/bin/env node
"use strict";

// 静态源码与生成清单门：不加载 Godot、不计时，不把源码覆盖当成动态验收。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8").replace(/\r/g, "").replace(/^\uFEFF/u, "");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const builtinTagHeader = read("native/godottsx_runtime/core/godottsx_builtin_tag.h");
const valueHeader = read("native/godottsx_runtime/core/godottsx_native_value.h");
const kernel = read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp");
const codec = read("native/godottsx_runtime/core/godottsx_native_method_codec.h");
const generated = read("native/godottsx_runtime/generated/godot_native_method_plans.cpp");
const manifest = JSON.parse(read("native/godottsx_runtime/generated/godot-native-method-routes.manifest.json"));
const checks = [];

function check(name, run) {
  run();
  checks.push(name);
}

// 忽略注释与字符串中的花括号，避免测试只截到一个 if 分支而漏掉后续实现。
function block(source, marker) {
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `缺少源码锚点：${marker}`);
  const open = source.indexOf("{", start + marker.length);
  assert.notEqual(open, -1, `缺少函数体：${marker}`);
  let depth = 0;
  let quote = null;
  let comment = null;
  for (let index = open; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];
    if (comment === "line") {
      if (current === "\n") comment = null;
      continue;
    }
    if (comment === "block") {
      if (current === "*" && next === "/") { comment = null; index += 1; }
      continue;
    }
    if (quote) {
      if (current === "\\") index += 1;
      else if (current === quote) quote = null;
      continue;
    }
    if (current === "/" && next === "/") { comment = "line"; index += 1; continue; }
    if (current === "/" && next === "*") { comment = "block"; index += 1; continue; }
    if (current === '"' || current === "'") { quote = current; continue; }
    if (current === "{") depth += 1;
    if (current === "}" && --depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`函数体未闭合：${marker}`);
}

function ordered(source, fragments, label) {
  let previous = -1;
  for (const fragment of fragments) {
    const current = source.indexOf(fragment, previous + 1);
    assert.notEqual(current, -1, `${label}：缺少或顺序不符 ${fragment}`);
    previous = current;
  }
}

function macroRows(source, name, columns) {
  const pattern = new RegExp(`\\b${name}\\(\\s*([^()\\r\\n]+)\\)`, "g");
  return [...source.matchAll(pattern)].map(match => match[1].split(",").map(value => value.trim()))
    .filter(row => row.length === columns && /^[A-Z0-9_]+$/u.test(row[0]));
}

function caseBody(source, kind) {
  const start = source.indexOf(`case GODOTTSX_ENGINE_TYPED_VALUE_${kind.toUpperCase()}:`);
  assert.notEqual(start, -1, `缺少 TypeOps 分支：${kind}`);
  const tail = source.slice(start);
  const next = tail.slice(5).search(/\bcase\s+GODOTTSX_ENGINE_TYPED_VALUE_|\bdefault\s*:/u);
  return next < 0 ? tail : tail.slice(0, next + 5);
}

const builtin = block(bindings, "bool v8_builtin_object_to_typed_value(");
const typedArray = block(bindings, "bool v8_typed_array_snapshot_to_typed_value(");
const classify = block(bindings, "typename Encoder::Value v8_value_to_encoded_value(");
const checked = block(bindings, "bool v8_value_to_encoded_value_checked(");
const envelope = block(bindings, "bool read_v8_typed_argument_envelope(");
const nativeSnapshot = block(bindings, "bool snapshot_v8_native_call_argument(");

check("四组分类确实由同一个 Encoder 模板执行，旧入口也不复制分类分支", () => {
  for (const signature of [
    "bool v8_builtin_object_to_typed_value(",
    "bool v8_typed_array_snapshot_to_typed_value(",
    "typename Encoder::Value v8_value_to_encoded_value(",
    "bool v8_value_to_encoded_value_checked(",
  ]) {
    const start = bindings.indexOf(signature);
    assert.match(bindings.slice(Math.max(0, start - 50), start), /template\s*<typename Encoder>\s*$/u);
    assert.doesNotMatch(block(bindings, signature), /\bGodotTSXTypedValue\s*(?:\(|[&*]?\s*\w+)|GodotTSXTypedValueCodec::/u);
  }
  assert.match(classify, /v8_builtin_object_to_typed_value<Encoder>\(/u);
  assert.match(classify, /v8_typed_array_snapshot_to_typed_value<Encoder>\(/u);
  assert.match(checked, /out_value\s*=\s*v8_value_to_encoded_value<Encoder>\(isolate, context, registry, value\)/u);
  const legacyValue = block(bindings, "GodotTSXTypedValue v8_value_to_typed_value(");
  const legacyChecked = block(bindings, "bool v8_value_to_typed_value_checked(");
  assert.match(legacyValue, /return v8_value_to_encoded_value<V8LegacyTypedValueEncoder>\(\s*isolate, context, registry, value\)/u);
  assert.match(legacyChecked, /return v8_value_to_encoded_value_checked<V8LegacyTypedValueEncoder>\(\s*isolate, context, registry, value, out_value\)/u);
  assert.doesNotMatch(legacyValue + legacyChecked, /->Get\(|->Is\w+\(|encode_(?:int|float|vector)/u);
  assert.match(nativeSnapshot, /v8_value_to_encoded_value_checked<V8NativeCallValueEncoder>\(/u);
});

check("native Object token 先于 JS 属性读取，handle 物化只在 legacy 编译期分支", () => {
  assert.match(block(bindings, "struct V8LegacyTypedValueEncoder"), /using Value = GodotTSXTypedValue;[\s\S]*materialize_typed_object_handles = true;/u);
  assert.match(bindings, /struct V8NativeCallValueEncoder\s*:\s*GodotTSXNativeValueEncoder/u);
  assert.match(block(bindings, "struct V8NativeCallValueEncoder"), /materialize_typed_object_handles = false;/u);
  const legacyObject = block(classify, "if constexpr (Encoder::materialize_typed_object_handles)");
  assert.match(legacyObject, /ensure_v8_typed_object_handle\(typed_object\)/u);
  assert.match(legacyObject, /Encoder::encode_object\(typed_object->class_id, typed_object->object_handle\)/u);
  assert.equal((classify.match(/ensure_v8_typed_object_handle\(/gu) || []).length, 1);
  assert.doesNotMatch(classify.replace(legacyObject, ""), /ensure_v8_typed_object_handle|Encoder::encode_object/u);
  ordered(nativeSnapshot, [
    "classify_v8_typed_object_argument(", "V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT",
    "has_object_token = true", "set_source<void *>(GodotTSXTypedValueKind::OBJECT, nullptr)",
    "return true", "V8TypedObjectArgumentKind::DISPOSED_TYPED_OBJECT", '"JSB_OBJECT_DISPOSED"',
    "read_v8_typed_argument_envelope(", "v8_value_to_encoded_value_checked<V8NativeCallValueEncoder>(",
  ], "native Object 快照顺序");
  assert.doesNotMatch(nativeSnapshot, /ensure_handle|ensure_v8_typed_object_handle|decode_v8_typed_object_receiver|GodotTSXTypedValueCodec::|\bGodotTSXTypedValue\b/u);
  const live = block(nativeSnapshot, "if (argument_kind == V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT)");
  assert.match(live, /conversion_may_have_reentered = false;/u);
  assert.match(live, /GODOTTSX_TYPED_ARG_INPUT\s*\|\s*GODOTTSX_TYPED_ARG_SNAPSHOT/u);
  assert.doesNotMatch(live, /->Get\(|ensure_|validate_|get_instance|Variant\(/u);
});

check("数值分类与鸭子类型 getter 的观察次序保持固定", () => {
  ordered(classify, ["IsUndefined()", "IsBoolean()", "snapshot_v8_checked_native_number", "IsString()", "IsArrayBufferView()", "IsObject()"], "JS 分类次序");
  const number = block(bindings, "bool snapshot_v8_checked_native_number(");
  ordered(number, ["IsInt32()", "IsBigInt()", "value.As<v8::Number>()->Value()", "std::isfinite(number)", "std::trunc(number) == number", "std::abs(number) > double(GODOTTSX_MAX_SAFE_INTEGER)", "throw_typed_error", "static_cast<int64_t>(number)", "out.floating = number"], "unsafe integer 拒绝不能让位于 float 转换");
  assert.match(number, /v8_bigint_to_int64\(\s*isolate, context\.IsEmpty\(\) \? isolate->GetCurrentContext\(\) : context, value, out.integer\)/u);
  for (const entry of [classify, checked, block(bindings, "bool snapshot_v8_signature_argument(")])
    assert.match(entry, /snapshot_v8_checked_native_number\(/u, "两种入口必须共享数值分类策略");
  assert.match(checked, /return !isolate->HasPendingException\(\);/u);
  const getterNames = [...classify.matchAll(/object->Get\(context, cached_v8_name_([xyzrgba])\(isolate\)\)/gu)].map(match => match[1]);
  assert.deepEqual(getterNames, ["x", "y", "z", "r", "g", "b", "a", "x", "y"]);
  ordered(classify, ['"__godotType"', "classify_v8_builtin_godot_type(godot_type)", "v8_builtin_object_to_typed_value<Encoder>", "isolate->HasPendingException()", "cached_v8_name_x(isolate)", "Encoder::encode_vector3", "Encoder::encode_color", "Encoder::encode_vector2"], "tag/builtin/鸭子类型顺序");
});

check("builtin 与 TypedArray 使用实际 native 种类，保留边界及元素检查", () => {
  const tagged = [
    ["Vector2i", "vector2i", "VECTOR2I"], ["Vector3i", "vector3i", "VECTOR3I"],
    ["Vector4", "vector4", "VECTOR4"], ["Vector4i", "vector4i", "VECTOR4I"],
    ["Quaternion", "quaternion", "QUATERNION"], ["Plane", "plane", "PLANE"],
    ["Basis", "basis", "BASIS"], ["Transform2D", "transform2d", "TRANSFORM2D"],
    ["Transform3D", "transform3d", "TRANSFORM3D"], ["Rect2", "rect2", "RECT2"],
    ["Rect2i", "rect2i", "RECT2I"], ["AABB", "aabb", "AABB"],
    ["Projection", "projection", "PROJECTION"],
    ["PackedByteArray", "packed_byte_array", "PACKED_BYTE_ARRAY"],
    ["PackedInt32Array", "packed_int32_array", "PACKED_INT32_ARRAY"],
    ["PackedInt64Array", "packed_int64_array", "PACKED_INT64_ARRAY"],
    ["PackedFloat32Array", "packed_float32_array", "PACKED_FLOAT32_ARRAY"],
    ["PackedFloat64Array", "packed_float64_array", "PACKED_FLOAT64_ARRAY"],
    ["PackedStringArray", "packed_string_array", "PACKED_STRING_ARRAY"],
    ["PackedVector2Array", "packed_vector2_array", "PACKED_VECTOR2_ARRAY"],
    ["PackedVector3Array", "packed_vector3_array", "PACKED_VECTOR3_ARRAY"],
    ["PackedVector4Array", "packed_vector4_array", "PACKED_VECTOR4_ARRAY"],
    ["PackedColorArray", "packed_color_array", "PACKED_COLOR_ARRAY"],
  ];
  assert.equal((builtin.match(/godot_tag == GodotTSXBuiltinTag::/gu) || []).length, tagged.length);
  for (const [type, suffix, tag] of tagged) {
    assert.ok(builtinTagHeader.includes(`{U"${type}", GodotTSXBuiltinTag::${tag}}`),
      `builtin classifier table lost ${type} -> ${tag}`);
    const body = block(builtin, `if (godot_tag == GodotTSXBuiltinTag::${tag})`);
    ordered(body, [`${type} value;`, `read_v8_${suffix}_object(`, `Encoder::encode_${suffix}(value)`, "return true"], `builtin ${type}`);
  }
  const bounds = block(bindings, "bool validate_v8_typed_array_bounds(");
  assert.match(bounds, /!values->Call\(context, view, 0, nullptr\)\.ToLocal\(&iterator\)[\s\S]*?return false;/u);
  ordered(typedArray, ["!value->IsTypedArray()", "!validate_v8_typed_array_bounds(", "view->Length()",
    "view->ByteLength()", "std::numeric_limits<uint32_t>::max()", "byte_length != length_value * expected_bytes_per_element",
    "PackedByteArray array;"], "读取 TypedArray 前校验分离、越界及长度");
  for (const [view, array, suffix] of [
    ["Uint8Array", "PackedByteArray", "packed_byte_array"], ["Int32Array", "PackedInt32Array", "packed_int32_array"],
    ["BigInt64Array", "PackedInt64Array", "packed_int64_array"], ["Float32Array", "PackedFloat32Array", "packed_float32_array"],
    ["Float64Array", "PackedFloat64Array", "packed_float64_array"],
  ]) {
    assert.ok(typedArray.includes(`!value->Is${view}()`));
    const branch = view === "Float64Array" ? typedArray.slice(typedArray.indexOf("PackedFloat64Array array;"))
      : block(typedArray, `if (value->Is${view}())`);
    ordered(branch, [array + " array;", "array.resize(target_len) != OK",
      "view->CopyContents(array.ptrw(), byte_length) != byte_length", "return false;",
      `Encoder::encode_${suffix}(array)`], view);
  }
});

check("legacy 与 compact 共用 envelope；generic descriptor 携带 snapshot，native direct 仍保留 view", () => {
  const descriptor = block(bindings, "bool v8_value_to_typed_descriptor(");
  assert.match(descriptor, /read_v8_typed_argument_envelope\(\s*isolate, context, registry, value, expected_kind,/u);
  assert.match(nativeSnapshot, /read_v8_typed_argument_envelope\(\s*isolate, context, registry, value, GodotTSXPackedArrayKind::NONE,/u);
  ordered(envelope, ['"mode"', '== "inout"', '"value"', "inout = true", "is_v8_native_variant_wrapper", "require_v8_native_variant(", "if (record == nullptr) return false", "native_variant_record = record", "native_variant_view.input = &record->value", "native_variant_supplied = true"], "envelope getter/所有权/视图次序");
  assert.match(envelope, /native_variant_view\.inout = inout \? &record->value : nullptr;/u);
  assert.match(envelope, /native_variant_view\.type = record->value\.get_type\(\);/u);
  assert.match(envelope, /GODOTTSX_TYPED_ARG_INPUT\s*\|\s*GODOTTSX_TYPED_ARG_NATIVE_VARIANT/u);
  assert.match(envelope, /GODOTTSX_TYPED_ARG_INOUT\s*\|\s*GODOTTSX_TYPED_ARG_NATIVE_VARIANT/u);
  assert.match(envelope, /inout\(\) requires a live native Variant container wrapper\./u);
  assert.doesNotMatch(envelope, /encode_variant|from_variant|to_variant|\.handle\s*=|GODOTTSX_TYPED_ARG_HANDLE|\.value\s*=/u);
  assert.match(descriptor, /out_descriptor\.value\s*=\s*GodotTSXTypedValueCodec::encode_variant\(\s*\*out_descriptor\.native_variant_view\.input\s*\)/u);
  const metadata = block(bindings, "struct V8NativeCallArgumentDescriptor");
  assert.match(metadata, /GodotTSXNativeVariantRecord \*native_variant_record = nullptr;/u);
  assert.match(metadata, /GodotTSXNativeVariantView native_variant_view;/u);
  assert.doesNotMatch(metadata, /GodotTSXTypedValue|GodotTSXTypedArgDescriptorV2|\bVariant\s+[\w*]/u);
  assert.match(nativeSnapshot, /std::is_same_v<CompatibilityStorage, GodotTSXNativeValue>\) \{\s*compatibility = GodotTSXNativeValue\(\);/u);
  assert.match(nativeSnapshot, /return compatibility\.emplace\(\);/u);
  const liveView = block(nativeSnapshot, "if (native_variant_supplied)");
  assert.match(liveView, /compatibility_value\(\)\.template set_source<Variant>\(/u);
  assert.match(liveView, /native_variant_view\.input/u);
  assert.match(liveView, /return true;/u);
  assert.doesNotMatch(liveView, /encode_variant|invoke_|call_typed/u);
});

const storageMatch = valueHeader.match(/using Storage = std::variant<([\s\S]*?)>;/u);
assert.ok(storageMatch, "NativeValue 必须仅构造 std::variant 当前 alternative");
const storageTypes = storageMatch[1].split(",").map(type => type.replace(/\s+/gu, "").trim());
const cppType = {
  void: "std::monostate", bool: "bool", int: "int64_t", float: "double", string: "String",
  string_name: "StringName", node_path: "NodePath", rid: "RID", callable: "Callable", object: "void*",
  vector2: "Vector2", vector2i: "Vector2i", vector3: "Vector3", vector3i: "Vector3i", vector4: "Vector4", vector4i: "Vector4i",
  quaternion: "Quaternion", plane: "Plane", basis: "Basis", transform2d: "Transform2D", transform3d: "Transform3D",
  rect2: "Rect2", rect2i: "Rect2i", aabb: "AABB", color: "Color", projection: "Projection",
  variant: "Variant", array: "Array", dictionary: "Dictionary", typed_array: "Array", typed_dictionary: "Dictionary",
  packed_byte_array: "PackedByteArray", packed_int32_array: "PackedInt32Array", packed_int64_array: "PackedInt64Array",
  packed_float32_array: "PackedFloat32Array", packed_float64_array: "PackedFloat64Array", packed_string_array: "PackedStringArray",
  packed_vector2_array: "PackedVector2Array", packed_vector3_array: "PackedVector3Array", packed_vector4_array: "PackedVector4Array", packed_color_array: "PackedColorArray",
};

check("NativeValue 只构造实际 alternative，Encoder 的源种类和 C++ 类型完整对应", () => {
  assert.equal(storageTypes[0], "std::monostate");
  assert.equal(new Set(storageTypes).size, storageTypes.length);
  assert.deepEqual([...storageTypes].sort(), [...new Set(Object.values(cppType))].sort());
  assert.match(block(valueHeader, "void set_source("), /kind = source_kind;[\s\S]*prepared = false;[\s\S]*storage\.template emplace<T>\(std::move\(value\)\)/u);
  assert.match(block(valueHeader, "void set_native("), /prepared_kind = native_kind;[\s\S]*prepared = true;[\s\S]*storage\.template emplace<T>\(std::move\(value\)\)/u);
  const encoderTypes = new Map([["bool", "bool"], ["int", "int64_t"], ["float", "double"]]);
  for (const match of kernel.matchAll(/^JSB_NATIVE_SOURCE_ENCODER\((\w+),\s*(\w+),\s*([A-Z0-9_]+)\)/gmu)) {
    assert.equal(match[1].toUpperCase(), match[3]);
    assert.equal(match[2], cppType[match[1]]);
    assert.ok(!encoderTypes.has(match[1]), `Encoder 重复实现：${match[1]}`);
    encoderTypes.set(match[1], match[2]);
  }
  for (const suffix of ["bool", "int", "float"]) {
    const body = block(kernel, `GodotTSXNativeValue GodotTSXNativeValueEncoder::encode_${suffix}(`);
    assert.ok(body.includes(`set_source<${cppType[suffix]}>(GodotTSXTypedValueKind::${suffix.toUpperCase()}, value)`));
    assert.doesNotMatch(body, /GodotTSXTypedValueCodec|\bGodotTSXTypedValue\b/u);
  }
  assert.match(kernel, /encoded\.set_source<type>\(GodotTSXTypedValueKind::source_kind, value\)/u);
  const declared = [...valueHeader.matchAll(/static Value encode_(\w+)\(/gu)].map(match => match[1]).sort();
  assert.deepEqual(declared, [...encoderTypes.keys()].sort());
  const nativeClassify = classify.replace(block(classify, "if constexpr (Encoder::materialize_typed_object_handles)"), "");
  for (const match of (builtin + typedArray + nativeClassify).matchAll(/Encoder::encode_(\w+)\(/gu)) {
    assert.ok(encoderTypes.has(match[1]), `共享 JS 分类未实现 native Encoder：${match[1]}`);
  }
  assert.match(block(kernel, "void *native_storage_pointer("), /std::visit[\s\S]*std::is_same_v<T, std::monostate>[\s\S]*return nullptr;[\s\S]*&stored/u);
});

const prepare = block(kernel, "bool prepare_argument(");
const initializeReturn = block(kernel, "bool GodotTSXNativeCallResult::initialize(");
const specialInputs = new Set(["float", "string_name", "node_path", "rid", "callable", "object"]);
const sharedPrepare = block(codec, "void *godottsx_prepare_native_argument(");
const sharedInitialize = block(codec, "bool godottsx_initialize_native_result(");
const codecTypes = [...codec.matchAll(/template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_([A-Z0-9_]+)>\s*\{\s*using Type = ([^;]+);\s*static constexpr bool input = (true|false);(?:\s*static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::([A-Z0-9_]+);)?\s*\};/gu)];
const exactInputs = new Map(codecTypes.filter(row => row[3] === "true" && !specialInputs.has(row[1].toLowerCase())).map(row => [row[1].toLowerCase(), [row[1], row[4], row[2]]]));
const returnSlots = new Map(codecTypes.filter(row => !["VOID", "OBJECT"].includes(row[1])).map(row => [row[1].toLowerCase(), row[2]]));
const inputKinds = new Set();
const returnKinds = new Set();

check("全部 manifest 输入／返回 codec 都有实际 TypeOps 与存储，事务型输入不能误入", () => {
  assert.equal(manifest.contractKind, "windows-v8-native-method-routes");
  assert.equal(manifest.failClosed, true);
  assert.equal(manifest.selection, "compile-time-per-api");
  assert.equal(manifest.runtimeValueFallback, false);
  assert.equal(manifest.measuredPerformance, false);
  assert.equal(manifest.routes.length, manifest.methodCount);
  assert.equal(manifest.signatures.length, manifest.signatureCount);
  assert.equal(manifest.signatures.reduce((sum, signature) => sum + signature.methodCount, 0), manifest.nativeMethodCount);
  assert.match(sharedPrepare, /value\.kind != Codec::source_kind\s*\|\|\s*value\.get_if<T>\(\) == nullptr/u);
  assert.match(sharedInitialize, /result\.value\.set_native<T>\(Kind, T\(\)\)/u);
  assert.equal(codecTypes.length, Object.keys(cppType).length);
  for (const [kind, row] of exactInputs) {
    assert.equal(row[0], row[1], `exact input 源种类不同：${kind}`);
    assert.equal(row[2], cppType[kind], `exact input 存储不符：${kind}`);
  }
  for (const [kind, type] of returnSlots) {
    assert.equal(type, cppType[kind], `返回槽映射不符：${kind}`);
    assert.ok(caseBody(initializeReturn, kind).includes(`godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_${kind.toUpperCase()}>`));
  }
  for (const kind of [...exactInputs.keys(), ...specialInputs]) {
    assert.ok(caseBody(prepare, kind).includes(`godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_${kind.toUpperCase()}>`));
  }
  for (const kind of ["string_name", "node_path"]) {
    const body = block(sharedPrepare, "Kind == GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME");
    assert.match(body, /value\.kind != GodotTSXTypedValueKind::STRING[\s\S]*value\.get_if<String>\(\)/u);
    assert.ok(body.includes("set_native<T>(Kind, T(*value.get_if<String>()))"));
    assert.equal(returnSlots.get(kind), cppType[kind]);
  }
  assert.match(block(sharedPrepare, "Kind == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT"), /GodotTSXTypedValueKind::INT[\s\S]*set_native<double>[\s\S]*GodotTSXTypedValueKind::FLOAT/u);
  for (const kind of ["rid", "callable"]) {
    const body = block(sharedPrepare, `Kind == GODOTTSX_ENGINE_TYPED_VALUE_${kind.toUpperCase()}`);
    assert.ok(body.includes("GodotTSXTypedValueKind::VARIANT"));
    assert.ok(body.includes(`get_type() != Variant::${kind.toUpperCase()}`));
    assert.ok(body.includes(`set_native<${cppType[kind]}>`));
  }
  assert.match(block(sharedPrepare, "Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT"), /GodotTSXTypedValueKind::OBJECT[\s\S]*object\.resolved[\s\S]*is_typed_class_compatible[\s\S]*godottsx_validated_engine_object[\s\S]*set_native<void \*>/u);
  for (const signature of manifest.signatures) {
    for (const argument of signature.arguments) {
      const kind = argument.kind;
      inputKinds.add(kind);
      assert.ok(cppType[kind] && storageTypes.includes(cppType[kind]), `缺少输入存储：${kind}`);
      assert.ok(exactInputs.has(kind) || specialInputs.has(kind), `native 输入缺少 TypeOps 或错误接纳事务型 codec：${kind}`);
    }
    const kind = signature.returnType.kind;
    returnKinds.add(kind);
    assert.ok(cppType[kind] && storageTypes.includes(cppType[kind]), `缺少返回存储：${kind}`);
    if (kind !== "void" && kind !== "object") assert.equal(returnSlots.get(kind), cppType[kind], `返回 ABI 存储错误：${kind}`);
    else caseBody(initializeReturn, kind);
  }
  assert.equal(returnSlots.get("typed_array"), "Array");
  assert.equal(returnSlots.get("typed_dictionary"), "Dictionary");
  assert.ok(inputKinds.size > 10 && returnKinds.size > 20, "不能用空清单或少量签名伪造覆盖");
  for (const route of manifest.routes.filter(route => route.route === "native-slots")) {
    assert.deepEqual(route.observableArguments, []);
    assert.equal(route.vararg, false);
    assert.equal(route.isStatic, false);
    assert.equal(route.singleton, false);
  }
});

check("编译生成的 signature 与 method 数据逐项对应 manifest，覆盖数不靠手写常量", () => {
  const compactSignatures = generated.replace(/#if GODOTTSX_NATIVE_CALL_SPEED\r?\n  &GodotTSXNativeSpecializedSignature<[^\r\n]+>::executor,\r?\n#endif\r?\n/gu, "");
  const signatures = [...compactSignatures.matchAll(/const GodotTSXNativeSignaturePlan native_signature_(\d+) = \{\s*(\d+)u,\s*(\d+)u,\s*(nullptr|native_signature_\d+_arguments),\s*\{GODOTTSX_ENGINE_TYPED_VALUE_([A-Z0-9_]+),\s*(\d+)u\},\s*GodotTSXNativeReturnOwnership::([A-Z_]+),\s*\};/gu)];
  assert.equal(signatures.length, manifest.signatureCount);
  assert.equal(signatures.length, (generated.match(/const GodotTSXNativeSignaturePlan native_signature_\d+ =/gu) || []).length);
  const byId = new Map(manifest.signatures.map(signature => [signature.signatureId, signature]));
  assert.equal(byId.size, manifest.signatureCount);
  for (const match of signatures) {
    const id = Number(match[1]);
    const signature = byId.get(id);
    assert.ok(signature, `未记录的编译 signature ${id}`);
    assert.equal(Number(match[2]), id);
    assert.equal(Number(match[3]), signature.arguments.length);
    assert.equal(match[5].toLowerCase(), signature.returnType.kind);
    assert.equal(Number(match[6]), signature.returnType.classId);
    assert.equal(match[7], signature.returnOwnership);
    if (signature.arguments.length === 0) assert.equal(match[4], "nullptr");
    else {
      assert.equal(match[4], `native_signature_${id}_arguments`);
      const argumentsBody = block(generated, `const GodotTSXNativeTypeSpec native_signature_${id}_arguments[] =`);
      const argumentsFound = [...argumentsBody.matchAll(/\{GODOTTSX_ENGINE_TYPED_VALUE_([A-Z0-9_]+),\s*(\d+)u\}/gu)].map(item => ({ kind: item[1].toLowerCase(), classId: Number(item[2]) }));
      assert.deepEqual(argumentsFound, signature.arguments.map(({ kind, classId }) => ({ kind, classId })));
    }
  }
  const methodsBody = block(generated, "const GodotTSXNativeMethodSpec generated_godot_native_method_specs[] =");
  const methods = [...methodsBody.matchAll(/\{(\d+)u,\s*(\d+)u,\s*(\d+)u,\s*(\d+)u,\s*"([^"]+)",\s*"([^"]+)",\s*(?:true|false),\s*&native_signature_(\d+),\s*&native_signature_(\d+)_engine_descriptor,\s*(\d+)u,\s*(?:nullptr|native_method_\d+_defaults)\}/gu)];
  assert.equal(methods.length, manifest.nativeMethodCount);
  assert.equal(methods.length, (methodsBody.match(/&native_signature_\d+_engine_descriptor/gu) || []).length);
  const counts = new Map();
  const usedIndices = new Set();
  for (const route of manifest.routes.filter(route => route.route === "native-slots")) {
    assert.ok(Number.isInteger(route.nativeSpecIndex) && route.nativeSpecIndex >= 0);
    assert.ok(!usedIndices.has(route.nativeSpecIndex), `native spec 索引重复：${route.nativeSpecIndex}`);
    usedIndices.add(route.nativeSpecIndex);
    const method = methods[route.nativeSpecIndex];
    assert.ok(method, `native spec 索引越界：${route.nativeSpecIndex}`);
    assert.equal(Number(method[1]), route.classId);
    assert.equal(Number(method[2]), route.methodId);
    assert.equal(Number(method[3]), route.methodHash);
    assert.equal(method[5], route.className);
    assert.equal(method[6], route.methodName);
    assert.equal(method[7], method[8]);
    const signatureId = Number(method[7]);
    assert.ok(byId.has(signatureId));
    counts.set(signatureId, (counts.get(signatureId) || 0) + 1);
  }
  assert.equal(usedIndices.size, methods.length);
  for (const signature of manifest.signatures) assert.equal(counts.get(signature.signatureId), signature.methodCount);
});

console.log(JSON.stringify({
  status: "passed",
  evidenceKind: "static-source-and-generated-manifest",
  runtimeValidated: false,
  performanceMeasured: false,
  checks: checks.length,
  nativeMethods: manifest.nativeMethodCount,
  signatures: manifest.signatureCount,
  inputCodecs: [...inputKinds].sort(),
  returnCodecs: [...returnKinds].sort(),
  nativeStorageAlternatives: storageTypes.length,
}, null, 2));
