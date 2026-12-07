// 93.76实测3e生产函数的原样冻结oracle；仅供非计时差分。
bool V8TypedObjectArena::owns_record(const V8TypedObjectRecord *record) const {
  return owns_record_address(record);
}

bool V8TypedObjectArena::owns_record_address(const V8TypedObjectRecord *record) const {
  if (record == nullptr) return false;
  const uintptr_t candidate_address = reinterpret_cast<uintptr_t>(record);
  const auto upper = std::upper_bound(
      record_address_ranges.begin(),
      record_address_ranges.end(),
      candidate_address,
      [](uintptr_t address, const RecordAddressRange &range) {
        return address < range.start;
      });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (candidate_address < range.start || candidate_address >= range.end) return false;
  const uintptr_t delta = candidate_address - range.start;
  return delta % sizeof(V8TypedObjectRecord) == 0 &&
      delta / sizeof(V8TypedObjectRecord) < range.slot_count;
}

bool V8TypedObjectArena::bind_wrapper(
    V8TypedObjectRecord *record,
    v8::Local<v8::Object> wrapper) {
  if (!is_owner_thread() || !owns_record(record) || !record->active ||
      !record->js_object.IsEmpty() || wrapper.IsEmpty()) {
    return false;
  }
  record->js_object.Reset(isolate, wrapper);
  record->awaiting_gc_release = false;
  wrapper_bind_count += 1;
  return true;
}

bool V8TypedObjectArena::keep_wrapper_strong(
    const V8TypedObjectRecord *record) const {
  if (record == nullptr || !owns_record(record) || !record->active) {
    return false;
  }
  if (record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
    return true;
  }
  if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      record->node_compatible && record->node_attached) {
    return true;
  }
  return record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
      (record->ref_external_reference ||
       ref_transition_count(record->ref_transition_published.load(
           std::memory_order_acquire)) != record->ref_transition_consumed_count);
}

bool V8TypedObjectArena::retain_new_js_owned_node_for_js_turn(
    V8TypedObjectRecord *record) {
  if (!js_turn_journal_active() || record == nullptr ||
      !owns_record_address(record) || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->js_created || !record->node_compatible ||
      record->node_attached || record->opaque.runtime_id == 0 ||
      record->opaque.generation == 0 || record->opaque.arena != this) {
    return false;
  }
  // A repeated materialization of the same record must preserve the existing
  // journal admission; never replace it with a weak Global while the turn is
  // still active.
  if (record->node_state_journal_queued) {
    return record->node_state_journal_pinned;
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
    retire_attached_node_journal_entries_on_pressure();
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
    node_state_journal_fallback_count += 1;
#endif
    return false;
  }
  if (record->js_object.IsEmpty()) return false;
  if (record->js_object.IsWeak()) {
    record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
  }
  record->node_state_journal_runtime_id = record->opaque.runtime_id;
  record->node_state_journal_generation = record->opaque.generation;
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = node_state_journal_head;
  if (node_state_journal_head != nullptr) {
    node_state_journal_head->node_state_journal_previous = record;
  }
  node_state_journal_head = record;
  record->node_state_journal_queued = true;
  record->node_state_journal_pinned = true;
  node_state_journal_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_enqueue_count += 1;
  node_state_journal_newborn_enqueue_count += 1;
#endif
  return true;
}
