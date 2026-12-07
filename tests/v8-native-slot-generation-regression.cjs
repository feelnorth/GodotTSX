#!/usr/bin/env node
"use strict";

// 只验证生成产物与编译条件，不构建、不加载 Godot、不计时。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { evaluateRuntimeProfileCondition } = require("./helpers/runtime-profile-conditions.cjs");

const root = path.resolve(__dirname, "..");
const relativeGenerated = "native/godottsx_runtime/generated";
const generatedRoot = path.join(root, relativeGenerated);
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");
const manifest = JSON.parse(read(`${relativeGenerated}/godot-native-method-routes.manifest.json`));
const registry = JSON.parse(read(".generated/godot-full-api-registry/godot-full-api-registry.json"));
const analyzer = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const contract = JSON.parse(read("tools/godot-full-api-registry/full-api-generation-contract.json"));
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const header = read(`${relativeGenerated}/godot_native_method_plans.h`);
const plans = read(`${relativeGenerated}/godot_native_method_plans.cpp`);
const bindingIds = read(`${relativeGenerated}/godot_typed_binding_ids.h`);
const classes = new Map(registry.classes.map(cls => [cls.name, cls]));
const singletons = new Set(registry.singletons.map(value => typeof value === "string" ? value : value.name));
const typed = new Set(analyzer.typedFastPathMembers.filter(value => value.kind === "method").map(value => value.member));
const disposal = contract.semanticOverrides.methodDisposalModes;
const rawMethods = new Map(registry.classes.flatMap(cls => cls.methods.map(method => [`${cls.name}.${method.name}`, { cls, method }])));
const idsBySymbol = new Map([...bindingIds.matchAll(/\b(JSB_CLASS_[A-Z0-9_]+) = (\d+),/g)].map(match => [match[1], Number(match[2])]));
const classIds = new Map(registry.classes.map(cls => [cls.name, idsBySymbol.get(`JSB_CLASS_${cls.name.toUpperCase()}`)]));
const signatures = new Map(manifest.signatures.map(signature => [signature.signatureId, signature]));
const defaults = new Map(manifest.defaults.map(value => [value.defaultId, value]));
const kinds = new Map([
  ["void", "void"], ["bool", "bool"], ["int", "int"], ["float", "float"],
  ["String", "string"], ["StringName", "string_name"], ["NodePath", "node_path"],
  ["RID", "rid"], ["Callable", "callable"], ["Variant", "variant"],
  ["Array", "array"], ["Dictionary", "dictionary"],
  ...["Vector2", "Vector2i", "Vector3", "Vector3i", "Vector4", "Vector4i", "Quaternion", "Plane", "Basis", "Transform2D", "Transform3D", "Rect2", "Rect2i", "AABB", "Color", "Projection"].map(type => [type, type.toLowerCase()]),
  ...["Byte", "Int32", "Int64", "Float32", "Float64", "String", "Vector2", "Vector3", "Vector4", "Color"].map(type => [`Packed${type}Array`, `packed_${type.toLowerCase()}_array`]),
]);
const routeCounts = {};
const seenMethods = new Set();
const specIndices = new Map();
const signatureUses = new Map();
const defaultUses = new Map();
const nativeBySymbol = new Map();
const allBySymbol = new Map();
const methodsById = new Map();
let typedClosed = 0;
let ordinaryClosed = 0;
let refReturns = 0;
let borrowedReturns = 0;

assert.equal(manifest.failClosed, true);
assert.equal(manifest.selection, "compile-time-per-api");
assert.equal(manifest.runtimeValueFallback, false);
assert.equal(manifest.measuredPerformance, false);
assert.equal(manifest.frozenPlatformBuilds, false);
assert.equal(manifest.routes.length, rawMethods.size, "覆盖表必须与原始 Registry 方法集等大");

for (const entry of manifest.routes) {
  const key = `${entry.className}.${entry.methodName}`;
  assert.ok(!seenMethods.has(key), `重复路线：${key}`);
  seenMethods.add(key);
  const raw = rawMethods.get(key);
  assert.ok(raw, `路线不属于原始 Registry：${key}`);
  assert.equal(entry.classId, classIds.get(entry.className), `类 ID 与冻结分配表不一致：${key}`);
  const method = raw.method;
  const arguments_ = method.arguments || [];
  const types = arguments_.map(argument => argument.type);
  const observable = types.flatMap((type, index) => isObservable(type) ? [index] : []);
  const isStatic = Boolean(method.isStatic);
  const singleton = singletons.has(entry.className);
  const vararg = Boolean(method.isVararg);
  const virtual = Boolean(method.isVirtual);
  const disposed = Object.hasOwn(disposal, key);
  const closed = !vararg && !virtual && !method.name.startsWith("_") &&
    arguments_.length <= 14 && Number.isInteger(method.hash) && method.hash > 0 && !disposed &&
    [...types, method.returnType].every(type => describeKind(type) !== null);
  const expected = disposed ? "disposal" : isStatic ? "static-existing" : singleton ? "singleton-existing"
    : vararg ? "vararg-dynamic" : virtual ? "virtual-existing" : !typed.has(key) ? "variant-call"
    : !closed ? "non-closed-existing" : observable.length > 0 ? "container-transaction" : "native-slots";
  assert.equal(entry.route, expected, `编译期路线不正确：${key}`);
  assert.equal(entry.closedSignature, closed, `签名闭合集不正确：${key}`);
  assert.deepEqual(entry.argumentTypes, types);
  assert.deepEqual(entry.observableArguments, observable);
  assert.equal(entry.returnType, method.returnType);
  assert.equal(entry.methodHash, method.hash ?? null);
  assert.equal(entry.typedPath, typed.has(key) ? "typed-fast-path" : "variant-slow-path");
  routeCounts[expected] = (routeCounts[expected] || 0) + 1;
  if (typed.has(key) && closed) {
    typedClosed += 1;
    if (!isStatic && !singleton) ordinaryClosed += 1;
  }
  const symbol = `jsb_typed_call_${entry.className}_${entry.methodName}`;
  allBySymbol.set(symbol, entry);
  assert.ok(!methodsById.has(entry.methodId), `方法数字 ID 重复：${key}`);
  methodsById.set(entry.methodId, entry);
  if (expected !== "native-slots") {
    assert.equal(entry.nativeSpecIndex, null);
    assert.equal(entry.signatureId, null);
    assert.deepEqual(entry.defaults, []);
    continue;
  }
  assert.ok(Number.isInteger(entry.nativeSpecIndex));
  assert.ok(!specIndices.has(entry.nativeSpecIndex));
  specIndices.set(entry.nativeSpecIndex, entry);
  nativeBySymbol.set(symbol, entry);
  const signature = signatures.get(entry.signatureId);
  assert.ok(signature, `缺少共享签名：${key}`);
  assert.deepEqual(signature.arguments.map(argument => argument.kind), types.map(describeKind));
  assert.equal(signature.returnType.kind, describeKind(method.returnType));
  for (let index = 0; index < types.length; index += 1) validateObjectConstraint(signature.arguments[index], types[index], key);
  validateObjectConstraint(signature.returnType, method.returnType, key);
  const ownership = classes.has(method.returnType)
    ? isRefCounted(method.returnType) ? "PTRCALL_REF_TRANSFER" : "BORROWED_OBJECT" : "VALUE";
  assert.equal(signature.returnOwnership, ownership, `返回所有权必须来自声明：${key}`);
  if (ownership === "PTRCALL_REF_TRANSFER") refReturns += 1;
  if (ownership === "BORROWED_OBJECT") borrowedReturns += 1;
  signatureUses.set(signature.signatureId, (signatureUses.get(signature.signatureId) || 0) + 1);
  const rawDefaults = arguments_.flatMap((argument, index) => argument.defaultValue === null || argument.defaultValue === undefined ? [] : [{ index, argument }]);
  assert.equal(entry.requiredArgumentCount, arguments_.length - rawDefaults.length);
  assert.equal(entry.defaults.length, rawDefaults.length, `默认值缺漏：${key}`);
  for (let index = 0; index < rawDefaults.length; index += 1) {
    const { index: argumentIndex, argument } = rawDefaults[index];
    const reference = entry.defaults[index];
    const value = defaults.get(reference.defaultId);
    assert.equal(reference.argumentIndex, argumentIndex);
    assert.ok(value);
    assert.equal(value.type, argument.type);
    assert.equal(value.raw, String(argument.defaultValue));
    assert.equal(value.kind, describeKind(argument.type));
    defaultUses.set(value.defaultId, (defaultUses.get(value.defaultId) || 0) + 1);
  }
}
assert.deepEqual(seenMethods, new Set(rawMethods.keys()), "不能用同数量的不同方法伪造全覆盖");
assert.deepEqual(routeCounts, manifest.routeCounts);
assert.equal(specIndices.size, manifest.nativeMethodCount);
assert.deepEqual([...specIndices.keys()].sort((left, right) => left - right), Array.from({ length: specIndices.size }, (_, index) => index));
assert.equal(typedClosed, 14432);
assert.equal(ordinaryClosed, 12314);
assert.equal(routeCounts["native-slots"], 11890);
assert.equal(routeCounts["container-transaction"], 424);
assert.equal(refReturns, 410);
assert.equal(borrowedReturns, 132);

// 共享的是完整 codec/对象约束/ABI 形状，不能只看参数个数而混同 Ref 所有权。
const signatureKeys = new Set();
for (const signature of signatures.values()) {
  const key = JSON.stringify([signature.arguments, signature.returnType, signature.returnOwnership]);
  assert.ok(!signatureKeys.has(key), "相同完整形状应共用一份计划");
  signatureKeys.add(key);
  assert.equal(signature.methodCount, signatureUses.get(signature.signatureId));
}
assert.equal(signatures.size, manifest.signatureCount);
assert.ok(signatures.size < specIndices.size);
const defaultKeys = new Set();
for (const value of defaults.values()) {
  const key = JSON.stringify([value.type, value.raw]);
  assert.ok(!defaultKeys.has(key), "相同(type, raw default)必须去重");
  defaultKeys.add(key);
  assert.equal(value.useCount, defaultUses.get(value.defaultId));
  assert.ok(plans.includes(`void initialize_native_default_${value.defaultId}(GodotTSXNativeValue &value) {\n  value.set_native(`));
  if (value.kind === "object") assert.equal(value.expression, "static_cast<void *>(nullptr)");
}
assert.equal(defaults.size, manifest.defaultInitializerCount);

// 路线清单必须与真正编进 C++ 的每个字段对应，不能报告正确、实现却绑错索引。
const specRows = [...plans.matchAll(/  \{(\d+)u, (\d+)u, (\d+)u, (\d+)u,\n   "([^"]+)", "([^"]+)", (true|false), &native_signature_(\d+), &native_signature_(\d+)_engine_descriptor,\n   (\d+)u, (nullptr|native_method_(\d+)_defaults)\},/g)];
assert.equal(specRows.length, specIndices.size);
for (let index = 0; index < specRows.length; index += 1) {
  const row = specRows[index];
  const entry = specIndices.get(index);
  assert.deepEqual(row.slice(1, 7), [entry.classId, entry.methodId, entry.methodHash, entry.requiredArgumentCount, entry.className, entry.methodName].map(String));
  assert.equal(Number(row[8]), entry.signatureId);
  assert.equal(Number(row[9]), entry.signatureId);
  assert.equal(Number(row[10]), entry.defaults.length);
  if (entry.defaults.length === 0) assert.equal(row[11], "nullptr");
  else {
    assert.equal(Number(row[12]), index);
    assert.ok(plans.includes(`const GodotTSXNativeDefaultSpec native_method_${index}_defaults[] = {\n${entry.defaults.map(value => `  {${value.argumentIndex}u, initialize_native_default_${value.defaultId}\n#if GODOTTSX_NATIVE_CALL_SPEED\n   , initialize_native_storage_default_${value.defaultId}\n#endif\n  },`).join("\n")}\n};`));
  }
  if (index > 0) {
    const previous = specIndices.get(index - 1);
    assert.ok(previous.classId < entry.classId || previous.classId === entry.classId && previous.methodId < entry.methodId,
      "lookup 数组必须严格按 class/method 数字键排序");
  }
}
for (const signature of signatures.values()) {
  const id = signature.signatureId;
  const executorTypes = [cppKind(signature.returnType.kind), `GodotTSXNativeReturnOwnership::${signature.returnOwnership}`,
    ...signature.arguments.map(argument => cppKind(argument.kind))];
  const executor = `#if GODOTTSX_NATIVE_CALL_SPEED\n  &GodotTSXNativeSpecializedSignature<${executorTypes.join(", ")}>::executor,\n#endif\n`;
  assert.ok(plans.includes(`const GodotTSXNativeSignaturePlan native_signature_${id} = {\n  ${id}u, ${signature.arguments.length}u, ${signature.arguments.length > 0 ? `native_signature_${id}_arguments` : "nullptr"},\n  ${cppType(signature.returnType)}, GodotTSXNativeReturnOwnership::${signature.returnOwnership},\n${executor}};`));
  if (signature.arguments.length > 0) {
    assert.ok(plans.includes(`const GodotTSXNativeTypeSpec native_signature_${id}_arguments[] = {\n${signature.arguments.map(argument => `  ${cppType(argument)},`).join("\n")}\n};`));
  }
  const descriptor = [
    `const GodotTSXEngineTypedMethodDescriptorV1 native_signature_${id}_engine_descriptor = {`,
    "    uint32_t(sizeof(GodotTSXEngineTypedMethodDescriptorV1)),",
    `    ${cppKind(signature.returnType.kind)},`, `    ${signature.arguments.length}u,`,
    `    ${signature.arguments.length > 0 ? `native_signature_${id}_engine_argument_kinds` : "nullptr"},`,
    `    ${signature.returnType.className === null ? "nullptr" : JSON.stringify(signature.returnType.className)},`,
    `    ${signature.arguments.length > 0 ? `native_signature_${id}_engine_argument_class_names` : "nullptr"},`,
    `    ${signature.returnType.typeConstraint === null ? "nullptr" : JSON.stringify(signature.returnType.typeConstraint)},`,
    `    ${signature.arguments.length > 0 ? `native_signature_${id}_engine_argument_type_constraints` : "nullptr"},`,
    "    0, // is_static", "    {}, // reserved", "};",
  ].join("\n");
  assert.ok(plans.includes(descriptor), `Host descriptor 与签名不一致：${id}`);
}
assert.equal((plans.match(/^void initialize_native_default_\d+\(/gm) || []).length, defaults.size);
const plansWithoutDefaultFunctions = plans.replace(/^void initialize_native_default_\d+\(GodotTSXNativeValue &value\) \{\n[^}]*\}\n/gm, "")
  .replace(/^void initialize_native_storage_default_\d+\(void \*storage\) \{\n[^}]*\}\n/gm, "");
assert.equal((plans.match(/^void initialize_native_storage_default_\d+\(/gm) || []).length, defaults.size);
for (const value of defaults.values()) assert.ok(plans.includes(
  `void initialize_native_storage_default_${value.defaultId}(void *storage) {\n  ::new (storage) decltype(${value.expression})(${value.expression});\n}`));
assert.doesNotMatch(plansWithoutDefaultFunctions, /\b(?:StringName|NodePath|RID|Callable|String|Variant|Array|Dictionary)\s*\(/,
  "全局数据初始化不得调用 Godot 值构造器");
assert.doesNotMatch(plans, /jsb_typed_call_|GodotTSXTypedCallResult|decode_\w+\(|godottsx_call_engine_typed_raw_ptrcall\(/,
  "每方法只能生成数据，不能悄悄生出第二套逐 API 调用器");
assert.match(header, /#else\s+#define GODOTTSX_GENERATED_NATIVE_METHOD_SPEC\(index\) nullptr/);
assert.match(generator, /const nativeOnly = argv\.includes\("--native-only"\)/);
assert.match(generator, /nativeOnly \? \[nativeOutDir\]/);
assert.equal((generator.match(/\.\.\.\(nativeOnly \? \{\} : \{/g) || []).length, 2,
  "native-only 必须同时隔离 TS 与小游戏/报告输出");

// 针对每个实际翻译单元模拟这里只有 V8 的预处理条件，检查 guards 不跨分片、
// 11,890 个旧 thunk 在 V8 声明/定义/注册中均不存在，非 V8 历史源仍完整。
const cppFiles = fs.readdirSync(generatedRoot).filter(file => /^godot_typed_bindings(?:_shard_\d+)?\.(?:cpp|h)$/.test(file));
const emptyResult = () => ({ definitions: new Set(), declarations: new Set(), typedRegistrations: new Map(), nativeRegistrations: new Map(), visitors: new Set(), transactions: new Set() });
const productionCompact = emptyResult(), productionSpeed = emptyResult(), history = emptyResult();
const thunkHeader = /^GodotTSXTypedCallResult (jsb_typed_call_\w+)\($/;
for (const file of cppFiles) {
  const source = fs.readFileSync(path.join(generatedRoot, file), "utf8");
  inspectTranslationUnit(source, true, file, productionCompact, { speed: false });
  inspectTranslationUnit(source, true, file, productionSpeed, { speed: true });
  inspectTranslationUnit(source, false, file, history);
}
for (const production of [productionCompact, productionSpeed]) {
for (const [symbol, entry] of allBySymbol) {
  const native = entry.route === "native-slots";
  assert.equal(production.definitions.has(symbol), !native, `V8 thunk 定义路线：${symbol}`);
  assert.equal(production.declarations.has(symbol), !native, `V8 thunk 声明路线：${symbol}`);
  assert.equal(production.typedRegistrations.has(entry.methodId), !native, `V8 数字 API 不得继续绑定旧 thunk：${symbol}`);
  assert.ok(history.definitions.has(symbol), `历史源定义被删除：${symbol}`);
  assert.ok(history.declarations.has(symbol), `历史源声明被删除：${symbol}`);
  assert.ok(history.typedRegistrations.has(entry.methodId), `历史源注册被删除：${symbol}`);
  assert.equal(production.transactions.has(entry.methodId), entry.route === "container-transaction", `事务 API 必须固定路线：${symbol}`);
  if (native) {
    const registrations = production.nativeRegistrations.get(entry.nativeSpecIndex);
    assert.ok(registrations, `缺少 native 注册：${symbol}`);
    assert.deepEqual(registrations, history.typedRegistrations.get(entry.methodId), `继承 receiver 注册必须一致：${symbol}`);
    assert.ok(production.visitors.has(entry.nativeSpecIndex), `普通 API visitor 未发布同一 spec：${symbol}`);
  }
}
assert.equal(production.nativeRegistrations.size, specIndices.size);
assert.equal(production.visitors.size, specIndices.size);
assert.equal(production.transactions.size, routeCounts["container-transaction"]);
assert.equal(history.nativeRegistrations.size, 0);
}
// 保持fail-closed；新增实际profile的truth table与结构破坏反例，不跳过guard。
for (const speed of [false, true]) for (const direct of [false, true]) {
  assert.equal(evaluateRuntimeProfileCondition("#if GODOTTSX_NATIVE_CALL_SPEED", { v8: true, speed, direct }), speed);
  assert.equal(evaluateRuntimeProfileCondition("#if GODOTTSX_DIRECT_GDEXTENSION_CALL", { v8: true, speed, direct }), direct);
  assert.equal(evaluateRuntimeProfileCondition("#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED", { v8: true, speed, direct }), speed);
}
let rejected = 0;
for (const source of ["#if UNKNOWN_PROFILE\n#endif", "#if !defined(GODOTTSX_WITH_V8)\n#if UNKNOWN_PROFILE\n#endif\n#endif", "#else", "#endif", "#if GODOTTSX_NATIVE_CALL_SPEED", "#if GODOTTSX_NATIVE_CALL_SPEED\n#else\n#else\n#endif", "#elif GODOTTSX_NATIVE_CALL_SPEED"]) {
  assert.throws(() => inspectTranslationUnit(source, true, "controlled-guard", emptyResult(), { speed: true })); ++rejected;
}
assert.equal(rejected, 7);
console.log(`native-slot 静态生成回归通过：${seenMethods.size} 方法完整单路线；${specIndices.size} native / ${routeCounts["container-transaction"]} 事务；${signatures.size} 签名、${defaults.size} 默认初始化器；compact/speed分别验证，7/7条件破坏拒绝。未运行 Godot 或性能测试。`);

function isObservable(type) {
  return ["Variant", "Array", "Dictionary"].includes(type) || /^(?:typedarray::|typeddictionary::|Packed\w+Array$)/i.test(type);
}

function describeKind(type) {
  if (classes.has(type)) return "object";
  if (/^(?:enum::|bitfield::)/.test(type)) return "int";
  if (/^typedarray::/i.test(type)) return "typed_array";
  if (/^typeddictionary::/i.test(type)) return "typed_dictionary";
  return kinds.get(type) ?? null;
}

function isRefCounted(type) {
  for (let cursor = type; cursor; cursor = classes.get(cursor)?.inherits) {
    if (cursor === "RefCounted") return true;
  }
  return false;
}

function validateObjectConstraint(spec, type, key) {
  assert.equal(spec.classId, classes.has(type) ? classIds.get(type) : 0, `对象约束类 ID：${key}`);
  assert.equal(spec.className, classes.has(type) ? type : null, `对象约束类名：${key}`);
}

function cppKind(kind) { return `GODOTTSX_ENGINE_TYPED_VALUE_${kind.toUpperCase()}`; }
function cppType(type) { return `{${cppKind(type.kind)}, ${type.classId}u}`; }

function addRegistration(map, id, receiver) {
  if (!map.has(id)) map.set(id, new Set());
  const receivers = map.get(id);
  assert.ok(!receivers.has(receiver), `重复 registry 条目：${id}/${receiver}`);
  receivers.add(receiver);
}

function inspectTranslationUnit(source, v8, file, result, { speed = false, direct = false } = {}) {
  const stack = [];
  let enabled = true;
  let pendingSymbol = null;
  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith("#if")) {
      const condition = evaluateRuntimeProfileCondition(line, { v8, speed, direct });
      stack.push({ previous: enabled, condition, hasElse: false });
      enabled = enabled && condition;
      continue;
    }
    if (line === "#else") {
      assert.ok(stack.length > 0, `分片 #else 缺少起点：${file}`);
      const frame = stack.at(-1);
      assert.equal(frame.hasElse, false);
      frame.hasElse = true;
      enabled = frame.previous && !frame.condition;
      continue;
    }
    if (line === "#endif") {
      assert.ok(stack.length > 0, `分片 #endif 缺少起点：${file}`);
      enabled = stack.pop().previous;
      continue;
    }
    assert.doesNotMatch(line, /^#elif\b/u, `未审计的#elif：${file}`);
    if (!enabled) continue;
    const thunk = thunkHeader.exec(line);
    if (thunk) {
      assert.equal(pendingSymbol, null);
      pendingSymbol = thunk[1];
    } else if (pendingSymbol && /\)\s*[;{]\s*$/.test(line)) {
      const bucket = line.endsWith(";") ? result.declarations : result.definitions;
      assert.ok(!bucket.has(pendingSymbol), `重复 thunk：${pendingSymbol}`);
      bucket.add(pendingSymbol);
      pendingSymbol = null;
    }
    const old = /registry\.register_typed_method\((JSB_CLASS_\w+), (\d+), (jsb_typed_call_\w+),/.exec(line);
    if (old) {
      const id = Number(old[2]);
      assert.equal(allBySymbol.get(old[3])?.methodId, id);
      assert.equal(/, false, true\);$/.test(line), allBySymbol.get(old[3]).route === "container-transaction",
        "数字 ID 路线必须与普通 visitor 同样固定容器事务");
      addRegistration(result.typedRegistrations, id, old[1]);
    }
    const native = /registry\.register_native_method\((JSB_CLASS_\w+), \*GODOTTSX_GENERATED_NATIVE_METHOD_SPEC\((\d+)\)\);/.exec(line);
    if (native) addRegistration(result.nativeRegistrations, Number(native[2]), native[1]);
    const transaction = /visitor\(GodotTSXGeneratedTypedMethodInfo\{"[^"]+", "[^"]+", JSB_CLASS_\w+, (\d+),.*\btrue\}, user_data\);/.exec(line);
    if (transaction) result.transactions.add(Number(transaction[1]));
    const visitor = /visitor\(GodotTSXGeneratedTypedMethodInfo\{.*GODOTTSX_GENERATED_NATIVE_METHOD_SPEC\((\d+)\), false\}, user_data\);/.exec(line);
    if (visitor) {
      const index = Number(visitor[1]);
      assert.ok(!result.visitors.has(index));
      result.visitors.add(index);
    }
  }
  assert.equal(stack.length, 0, `预处理块跨翻译单元：${file}`);
  assert.equal(pendingSymbol, null);
}
