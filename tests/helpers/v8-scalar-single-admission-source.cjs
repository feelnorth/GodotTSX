"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../..");
const old=fs.readFileSync(path.join(root,"tests/fixtures/v8-scalar-admission-baseline.cpp"),"utf8").replace(/\r/g,"");
function take(s,name){const m=s.match(new RegExp("^(?:inline )?(?:bool |void )"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];}
function expected(name){let s=take(old,name);
 if(name==="dispatch_v8_generated_zero_arg_scalar_callback_common"){
  const begin=s.indexOf("  bool receiver_turn_pinned = arena->resolve_pinned_receiver_after_callback_validation("),end=s.indexOf('    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED"',begin);assert.ok(begin>=0&&end>begin);
  s=s.slice(0,begin)+String.raw`  bool receiver_turn_pinned = false;
  // The immutable generated callback has no callback-Data owner admission.
  // Admit once, then consume only the pin-specific state from that admission.
  if (!arena->is_owner_thread() ||
      arena->binding_registry() == nullptr ||
      !arena->resolve_record_pointer_after_callback_validation(
           receiver_token.candidate,
           receiver_token.runtime_epoch,
           receiver_token.generation,
           generated_receiver, &address_proof, 0, &receiver_turn_pinned)) {
`+s.slice(end);
  s=s.replace("  if (generated_receiver.registry == nullptr ||",String.raw`  // Unlike registered Data, from_isolate is not a non-disposed turn proof.
  // Keep the old no-pin/lease fallback when the owner has begun closing.
  receiver_turn_pinned = receiver_turn_pinned && arena->js_turn_journal_active();
  if (generated_receiver.registry == nullptr ||`)
   .replace("          receiver_turn_pinned)) {","          receiver_turn_pinned, &address_proof)) {");
 }else if(name==="snapshot_v8_direct_scalar_call_admission"){
  const begin=s.indexOf("  if (out.receiver_token.arena == nullptr ||"),end=s.indexOf("  if (out.dispatch_snapshot.class_id != out.receiver.class_id)",begin);assert.ok(begin>=0&&end>begin);
  s=s.slice(0,begin)+String.raw`  // Private callback Data already proved owner/session. A pin is a retention
  // disposition of canonical admission, not a second speculative validator.
  if (out.receiver_token.arena == nullptr ||
      !out.receiver_token.arena->resolve_record_pointer_after_callback_validation(
            out.receiver_token.candidate,
            out.receiver_token.runtime_epoch,
            out.receiver_token.generation,
            out.receiver, &out.address_proof, 0, &out.receiver_turn_pinned)) {
    out.error = V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED;
    return false;
  }
`+s.slice(end);
 }else if(name==="v8_direct_typed_zero_arg_scalar_method_call"){
  s=s.replace("        receiver_token, receiver.record);","        receiver_token, receiver.record, &admission.address_proof);")
     .replace("          receiver_turn_pinned)) {","          receiver_turn_pinned, &admission.address_proof)) {");
 }else assert.fail(name);return s;
}
const names=["dispatch_v8_generated_zero_arg_scalar_callback_common","snapshot_v8_direct_scalar_call_admission","v8_direct_typed_zero_arg_scalar_method_call"];
function verify(source){const s=source.replace(/\r/g,"");for(const n of names)assert.equal(take(s,n),expected(n),n+" only reviewed single-admission/address-proof edits; original errors/pin/lease/native/post suffix retained");
 const struct=s.match(/^struct V8DirectScalarCallAdmission \{[^]*?^\};/mu);assert.ok(struct);assert.match(struct[0],/ValidatedV8TypedReceiver receiver;\n  V8TypedCallbackAddressProof address_proof;/u);
 for(const n of names.slice(0,2)){assert.doesNotMatch(take(s,n),/resolve_pinned_receiver_after_callback_validation\(/u);assert.equal((take(s,n).match(/resolve_record_pointer_after_callback_validation\(/gu)||[]).length,1);}
}
// Historical HandleScope gate keeps its original body hash and every other
// obligation. Only the two already-verified proof arguments are normalized.
function historicalScopeBody(name,body){if(name!=="v8_direct_typed_zero_arg_scalar_method_call")return body;
 assert.equal(body,take(expected(name),name).slice(expected(name).indexOf("{")));
 return body.replace("        receiver_token, receiver.record, &admission.address_proof);","        receiver_token, receiver.record);")
  .replace("          receiver_turn_pinned, &admission.address_proof)) {","          receiver_turn_pinned)) {");
}
module.exports={take,old,expected,verify,historicalScopeBody,names};
