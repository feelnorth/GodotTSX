"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const source=require("./helpers/v8-raw-destroy-once-source.cjs"),root=path.resolve(__dirname,"..");
const read=p=>require("./helpers/v8-object-token-index-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p)).replace(/\r/g,"");
function run(){
 const binding=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
 source.verify(binding,arena,header);
 const mutations=[
  ["arena",source.outer,""],
  ["arena","if (record->finalization_complete ||\n      record->host_object_key", "if (false ||\n      record->host_object_key"],
  ["arena","      , RawDestroyAdmission::EXPLICIT_RECEIVER","      , RawDestroyAdmission::FULL"],
  ["arena","if (admission != RawDestroyAdmission::EXPLICIT_RECEIVER)","if (false)"],
  ["arena",source.preflightClose,source.preflightClose.replace("record->native_destroyed.load(std::memory_order_acquire)","false")],
  ["arena",source.rawClear,"  clear_published_receiver_token(record);"],
  ["binding",source.freeClear,"  tombstone_v8_typed_object_token(isolate, receiver);"],
  ["arena","  tombstone_host_binding_before_release(record);","  /* removed Host-before invalidation */"],
  ["arena","      wrapper->SetAlignedPointerInInternalField(0, record);","      /* removed cancellation restore */"],
  ["arena","    (void)rollback_signal_disconnect_transaction(","    (void)removed_rollback("],
  ["arena","  record->js_object.Reset();\n  record->opaque.engine_object_ptr = nullptr;","  record->opaque.engine_object_ptr = nullptr;"],
  ["arena","  record->native_destroyed.store(true);","  record->native_destroyed.store(false);"],
  ["binding","(void)arena->drain_native_destroy_queue_at_safepoint();","(void)arena->drain_gc_queue_at_safepoint();"],
  ["header","admission = RawDestroyAdmission::FULL","admission = RawDestroyAdmission::EXPLICIT_RECEIVER"],
  ["header","  enum class RawDestroyAdmission", "public:\n  enum class RawDestroyAdmission"],
  ["header","  enum class RawDestroyAdmission : uint8_t { FULL, EXPLICIT_RECEIVER };", "  enum class RawDestroyAdmission : uint8_t { FULL, EXPLICIT_RECEIVER };\n  RawDestroyAdmission saved_admission;"],
  ["arena","  if (record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT) {\n    return V8ImmediateDisposalResult::REF_COUNTED;","  if (false) {\n    return V8ImmediateDisposalResult::REF_COUNTED;"],
 ];
 for(const[key,from,to]of mutations){const originals={binding,arena,header},changed={...originals,[key]:originals[key].replace(from,to)};assert.notEqual(changed[key],originals[key],from);assert.throws(()=>source.verify(changed.binding,changed.arena,changed.header),from);}
 console.log(`显式销毁一次准入／失效门通过：7个完整生产函数还原原哈希、compact完整算法、17项破坏变异拒绝；非计时。`);
 return {binding,arena,header};
}
module.exports={...source,run};
if(require.main===module){run();if(process.argv.includes("--compile"))require("./helpers/v8-raw-destroy-once-fixture.cjs")();}
