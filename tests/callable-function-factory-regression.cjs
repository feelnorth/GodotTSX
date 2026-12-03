const fs = require("node:fs");
const path = require("node:path");
const process = require("node:process");

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

const typedApi = read("js-core/godot-typed-api.ts");
const generator = read("tools/generate-godot-full-api/generate-godot-full-api.cjs");
const generated = read("js-core/generated/godot.full.generated.ts");
const generatedTypes = read("js-core/generated/godot.full.generated.d.ts");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const arenaHeader = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const callableFactoryStart = bindings.indexOf(
  "void v8_create_callable_from_function(\n    const v8::FunctionCallbackInfo<v8::Value> &args)",
);
const callableFactorySource = bindings.slice(
  callableFactoryStart,
  bindings.indexOf(
    "v8::MaybeLocal<v8::ObjectTemplate> create_v8_typed_namespace_template(",
    callableFactoryStart,
  ),
);

expect(
  typedApi.includes("createCallableFromFunction?"),
  "NativeTypedBindingBridge must expose an optional createCallableFromFunction route.",
);
expect(
  typedApi.includes("createCallableFromFunction?(fn"),
  "GlobalTypedGodotNamespace must expose the optional callable factory callback.",
);
expect(
  generator.includes("Callable.create(Function)"),
  "full API generator must preserve the explicit Callable.create(Function) overload.",
);
expect(
  generated.includes("createCallableFromFunction") && generated.includes("typeof variant === \"function\""),
  "generated Callable.create facade must route a single Function to the optional factory.",
);
expect(
  generatedTypes.includes("function create(fn: GodotCallableFunction)") &&
    generatedTypes.includes("function create(variant: GodotVariant, method: string)"),
  "generated Callable declarations must retain both Function and stock overloads.",
);
expect(
  bindings.includes("v8_create_callable_from_function") &&
    bindings.includes("Variant(callable)"),
  "V8 bridge must materialize the created Callable as an existing native Variant wrapper.",
);
expect(
  bindings.includes("decode_v8_callback_data") &&
    bindings.includes("V8CallbackTokenKind::CALLABLE_FACTORY") &&
    bindings.includes("V8CallbackSlotRole::CALLABLE_FACTORY"),
  "V8 callable factory must reject stale callback data before touching the registry.",
);
expect(
  callableFactorySource.includes("snapshot_v8_typed_object_receiver") &&
    callableFactorySource.includes("ValidatedV8TypedReceiver validated_namespace") &&
    callableFactorySource.includes("decode_v8_typed_object_receiver") &&
    callableFactorySource.includes("validated_namespace.registry") &&
    callableFactorySource.includes('"callable factory"'),
  "V8 callable factory must fully decode its namespace receiver before creating a Callable.",
);
expect(
  bindings.includes("createCallableFromFunction") &&
    bindings.includes("V8CallbackTokenKind::CALLABLE_FACTORY"),
  "typed namespace must install a stable callable-factory callback.",
);
expect(
  bindings.includes("callableFactoryReturnsNativeCallable") &&
    bindings.includes("callableFactoryCallableCopiesPreserved") &&
    bindings.includes("callableFactoryWrapperDisposesSafely"),
  "the non-timing probe must exercise wrapper materialization, copy, and disposal.",
);
expect(
  bindings.includes("callableFactoryBoundary") &&
    bindings.includes("generationCaseIsGuardMutation") &&
    bindings.includes("old-callback-new-namespace") &&
    bindings.includes("new-callback-old-namespace"),
  "the callable factory probe must exercise stale callback, receiver generation, and rebind rejection boundaries.",
);
expect(
  arenaHeader.includes("CALLABLE_FACTORY") && arenaHeader.includes("CALLABLE_FACTORY ="),
  "callback identity must have a dedicated callable-factory kind/role.",
);
expect(
  !bindings.includes("call_raw_ptrcall") || bindings.includes("v8_create_callable_from_function"),
  "callable factory must stay on the V8 bridge and not add a Host ABI route.",
);

if (failures.length > 0) {
  console.error("callable-function-factory-regression: FAIL");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("callable-function-factory-regression: PASS");
}
