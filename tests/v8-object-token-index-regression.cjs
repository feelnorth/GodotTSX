"use strict";
const assert = require("node:assert/strict");
const { load, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const names = ["v8_typed_object_arena.h", "v8_typed_object_arena.cpp", "v8_typed_bindings.cpp"];
const current = () => load(...names);
function verify(files = current()) {
  const [h,a,b] = names.map(n => files[n]);
  const capture = definition(h,"bool V8TypedObjectArena::capture_record_locator(");
  ordered(capture, ["!is_owner_thread()", "arena_runtime_id, generation", "if (!owns_record_address(record)) return false;",
    "(encoded & alignment_mask) != 2", "uint32_t(encoded >> 32) != arena_runtime_id", "ordinal == 0",
    "page_index >= pages.size()", "pages[page_index].page_storage()", "page->owner != this",
    "page->ordinal != page_index", "Token::AddressOwned{}"]);
  assert.doesNotMatch(capture,/opaque\.generation/);
  const proof = definition(h, "bool V8TypedObjectArena::prove_wrapper_token_address(");
  ordered(proof, ["proof_index >= 32", "token.arena != this", "token.candidate == nullptr", "proof->mask |= uint32_t(1) << proof_index"]);
  assert.doesNotMatch(proof, /native_destroyed|page->/);
  const fields = definition(a,"bool V8TypedObjectArena::resolve_record_pointer_fields_to(");
  for (const guard of ["record->opaque.generation != captured_generation", "record->native_destroyed.load(std::memory_order_acquire)"]) {
    assert.ok(fields.includes(guard), guard);
  }
  const encode = definition(a, "bool V8TypedObjectArena::encode_record_locator(");
  ordered(encode, ["range.page->owner != this","range.page->ordinal >= pages.size()", "if (index > maximum)"]);
  assert.match(definition(a,"bool V8TypedObjectArena::publish_engine_identity_record("), /lock\(engine_identity_mutex\)/);
  const inputs = definition(b,"bool resolve_v8_single_required_object_inputs(");
  ordered(inputs, ["prove_wrapper_token_address(receiver_token, &address_proof, 0)", "prove_wrapper_token_address(argument_token, &address_proof, 1)",
    "admit_record_pointer_pair(", "resolve_record_pointer_pair(", "receiver_turn_pinned = false;"]);
  assert.equal(b.split("arena->capture_record_locator(locator, serial, out)").length,2);
  assert.ok(b.includes("wrapper->SetAlignedPointerInInternalField(0, original_record);"));
}
const guards = [
  [0,"!is_owner_thread()"],[0,"uint32_t(encoded >> 32) != arena_runtime_id"],[0,"page_index >= pages.size()"],
  [0,"page->owner != this"],[0,"(encoded & alignment_mask) != 2"],[0,"proof_index >= 32"],
  [1,"record->native_destroyed.load(std::memory_order_acquire)"],[1,"record->opaque.generation != captured_generation"],
  [1,"lock(engine_identity_mutex)"],[1,"if (index > maximum)"],[0,"proof->mask |= uint32_t(1) << proof_index"],
  [2,"prove_wrapper_token_address(argument_token, &address_proof, 1)"],[2,"arena->capture_record_locator(locator, serial, out)"],
  [2,"receiver_turn_pinned = false;"],[2,"wrapper->SetAlignedPointerInInternalField(0, original_record);"],
];
function negativeControls() {
  const files=current();
  for(const [index,guard] of guards){
    const name=names[index], changed=files[name].replaceAll(guard, "/* missing token guard */");
    assert.notEqual(changed,files[name],guard);
    assert.throws(()=>verify({...files,[name]:changed}),assert.AssertionError,guard);
  }
  return guards.length;
}
module.exports={verify,negativeControls};
if(require.main===module){
  verify(); console.log("Indexed object token address and liveness checks passed;", negativeControls(), "negative controls.");
}
