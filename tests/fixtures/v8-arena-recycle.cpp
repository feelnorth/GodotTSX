#include <atomic>
#include <cstdint>
#include <iostream>
#include <vector>

#define GODOTTSX_NATIVE_CALL_SPEED 1
#ifndef V8_UNLIKELY
#define V8_UNLIKELY(x) (x)
#endif
static inline void v8_note_record_liveness_mutation() noexcept {}

struct V8TypedObjectRecord {
  struct { uint32_t generation; } opaque;
  bool finalization_complete = true;
  bool receiver_turn_pin_queued = false;
  uint16_t active_object_call_pin_count = 0;
  std::atomic<uint8_t> hot_slot_bound{0};
  std::atomic<uint32_t> invocation_lease_count{0};
  std::atomic<bool> queued_for_gc_release{false}, queued_for_native_destroy{false}, queued_for_ref_transition{false};
  std::atomic<uint32_t> host_binding_runtime_id{7}, host_binding_generation{0};
  std::atomic<bool> direct_native_release_confirmed{true};
  uintptr_t host_object_key = 42;
};

struct V8TypedObjectArena {
  bool disposed = false;
  bool generation_exhausted = false;
  int detach_calls = 0;
  std::vector<V8TypedObjectRecord *> free_list;

  void clear_published_receiver_token(V8TypedObjectRecord *) {}
  void unlink_js_owned_node_record(V8TypedObjectRecord *) {}
  bool detach_engine_object_host_binding(V8TypedObjectRecord *, bool *) {
    ++detach_calls;
    return true;
  }
  void reset_record_for_free_list(V8TypedObjectRecord *record, uint32_t generation) {
    record->opaque.generation = generation;
    record->host_binding_runtime_id = 0;
    record->host_binding_generation = 0;
    record->direct_native_release_confirmed = false;
    record->host_object_key = 0;
  }
  void recycle_record_on_owner_thread(V8TypedObjectRecord *, bool, bool);
};

#include "recycle-under-test.inc"

int main() {
  bool passed = true;
  for (bool already_detached : {false, true}) {
    for (uint32_t initial : {uint32_t(11), kV8TypedReceiverTokenMaxValue}) {
      V8TypedObjectArena arena;
      V8TypedObjectRecord record;
      record.opaque.generation = initial;
      record.host_binding_generation = initial;
      arena.recycle_record_on_owner_thread(&record, already_detached, already_detached);
      const bool exhausted = initial == kV8TypedReceiverTokenMaxValue;
      const bool reusable = arena.free_list.size() == 1 && arena.free_list.front() == &record;
      const bool ok = arena.detach_calls == (already_detached ? 0 : 1) &&
          record.host_binding_runtime_id == 0 && record.host_binding_generation == 0 &&
          !record.direct_native_release_confirmed && record.host_object_key == 0 &&
          record.opaque.generation == (exhausted ? 0 : initial + 1) &&
          arena.generation_exhausted == exhausted && (exhausted ? arena.free_list.empty() : reusable);
      std::cout << "already_detached=" << already_detached << " initial=" << initial
                << " host_id=" << record.host_binding_runtime_id << " host_generation=" << record.host_binding_generation
                << " key=" << record.host_object_key << " confirmed=" << record.direct_native_release_confirmed
                << " generation=" << record.opaque.generation << " exhausted=" << arena.generation_exhausted
                << " free=" << arena.free_list.size() << (ok ? " PASS" : " FAIL") << '\n';
      passed &= ok;
    }
  }
  return passed ? 0 : 1;
}
