"use strict";
// 仅逆向本轮已审查差分，供继承门继续检验原完整正文；不吞掉其它变异。
const assert=require("node:assert/strict");
const enumeration=String.raw`// Only the closed required-Object callback path may reuse its environment
// admission. This never qualifies an Object address, generation or liveness.
enum class V8TypedPairContext : uint8_t {
  FULL = 0,
  CALLBACK_VALIDATED = 1,
};

`;
const guard=String.raw`  // Private callback Data admitted owner/session immediately before this
  // no-JS interval. Only that environment gate may be reused; every Object
  // address, tuple, shape and native-free check below remains mandatory.
  if (
#if GODOTTSX_NATIVE_CALL_SPEED
      (callback_context == V8TypedPairContext::CALLBACK_VALIDATED
          ? generation_exhausted || first_captured_epoch != arena_runtime_id ||
              first_captured_generation == 0 ||
              first_captured_generation > kV8TypedReceiverTokenMaxValue
          : !record_context_valid(first_captured_epoch, first_captured_generation)) ||
#else
      !record_context_valid(first_captured_epoch, first_captured_generation) ||
#endif`;
const call=String.raw`          argument, &address_proof, &pins,
          V8TypedPairContext::CALLBACK_VALIDATED)) return false;`;
function once(s,from,to){const crlf=from.replace(/\n/g,"\r\n");if(s.includes(crlf)){from=crlf;to=to.replace(/\n/g,"\r\n");}assert.equal(s.split(from).length,2,"exact reviewed pair-context edit");return s.replace(from,to);}
function restoreArena(s){s=require("./v8-required-object-projection-source.cjs").restoreArena(s);if(!s.includes("V8TypedPairContext"))return s;
 s=once(s,"    V8TypedCallPinDisposition *pin_disposition,\n    V8TypedPairContext callback_context","    V8TypedCallPinDisposition *pin_disposition");
 return once(s,guard,"  if (!record_context_valid(first_captured_epoch, first_captured_generation) ||");}
function restoreBindings(s){s=require("./v8-required-object-projection-source.cjs").restoreBindings(s);return s.includes("V8TypedPairContext")?once(s,call,"          argument, &address_proof, &pins)) return false;"):s;}
function restoreHeader(s){s=require("./v8-required-object-projection-source.cjs").restoreHeader(s);if(!s.includes("V8TypedPairContext"))return s;
 s=once(s,enumeration,"");return once(s,"      V8TypedCallPinDisposition *pin_disposition = nullptr,\n      V8TypedPairContext callback_context = V8TypedPairContext::FULL","      V8TypedCallPinDisposition *pin_disposition = nullptr");}
module.exports={enumeration,guard,call,restoreArena,restoreBindings,restoreHeader};
