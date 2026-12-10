"use strict";
const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const bindings = read("v8_typed_bindings.cpp");
const entry = definition(bindings, "v8::Local<v8::Value> materialize_v8_engine_object(");
const speed = entry.split("#else")[0];
ordered(speed, ["arena->binding_registry() != registry", "find_engine_identity_record(engine_object)",
  "return materialize_v8_typed_record(", "return materialize_v8_engine_object_identity_miss("]);
assert.doesNotMatch(speed, /String|resolve_v8_engine_non_ref_return_class|get_object_instance_binding|NewInstance|allocate_|dispose/);
assert.match(bindings, /#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_V8_PUBLIC_TARGET[^\n]*\n(?:\/\/[^\n]*\n)*_NO_INLINE_\s*#endif\s*v8::Local<v8::Value> materialize_v8_engine_object\(/);
const miss = definition(bindings, "_NO_INLINE_ v8::Local<v8::Value> materialize_v8_engine_object_identity_miss(");
ordered(miss, ["resolve_v8_engine_non_ref_return_class(", "return materialize_v8_borrowed_non_ref_engine_object(",
  "internal::get_object_instance_binding(", "return materialize_v8_typed_object("]);
assert.match(entry.split("#else")[1], /internal::get_object_instance_binding\(/);
console.log("Object identity hit and miss paths verified.");
