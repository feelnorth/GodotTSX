"use strict";
const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const binding = read("v8_typed_bindings.cpp"), arena = read("v8_typed_object_arena.cpp");
const entry = definition(binding, "v8::Local<v8::Value> materialize_v8_engine_object(");
ordered(entry, ["find_engine_identity_record(", "return materialize_v8_engine_object_identity_miss("]);
const miss = definition(binding,"v8::Local<v8::Value> materialize_v8_engine_object_identity_miss(");
ordered(miss, ["resolve_v8_engine_non_ref_return_class(", "dynamic_non_ref_class_id, dynamic_known_node",
  "return materialize_v8_borrowed_non_ref_engine_object(", "internal::get_object_instance_binding("]);
const allocate = definition(arena,"V8TypedObjectRecord *V8TypedObjectArena::allocate_borrowed_non_ref_engine_object(");
assert.doesNotMatch(allocate,/ensure_native_wrapper|get_object_instance_binding|object->|ref_counted->|SetWeak|link_js_owned_node_record/);
for (const field of ["record->opaque.engine_object_ptr = engine_object;", "record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT"]) {
  ordered(allocate, ["!allocation_context_valid()", field, "godottsx_public_attach_borrowed_non_ref_object("]);
}
ordered(allocate, ["godottsx_public_attach_borrowed_non_ref_object(",
  "actual != record", "rollback_failed_allocation_on_owner_thread(record)", "gdextension_interface::object_get_instance_id(engine_object)",
  "attach_engine_object_host_binding(", "rollback_failed_allocation_on_owner_thread(record)", "record->active = true", "publish_engine_identity_record("]);
const publish = definition(binding,"v8::Local<v8::Value> materialize_v8_borrowed_non_ref_engine_object(");
ordered(publish, ["instantiate_v8_typed_object_wrapper(", ".ToLocal(&typed_object)", "allocate_borrowed_non_ref_engine_object(",
  "write_v8_typed_object_token_with_arena(", "bind_borrowed_non_ref_wrapper_after_allocation(", "clear_v8_typed_object_token(", "arena->dispose(record)"]);
assert.doesNotMatch(publish,/SetPrototype|SetWeak|->Set\(|InternalField\(/);
assert.match(read("godottsx_typed_binding_registry.h"), /return class_id != 0 && typed_class_names.has\(class_id\);/);
console.log("Borrowed non-Ref result publication and rollback verified.");
