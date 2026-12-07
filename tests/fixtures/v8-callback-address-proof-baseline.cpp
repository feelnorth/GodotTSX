// Frozen production oracle from release 53b0001f, source SHA256
// 8533aa2f8916417795af12d84b3d8410c7dbfbae641bdcd4cc15e7c0bd9f5d68.
// Test-only extraction; never linked into Runtime. Controlled context only.
bool V8TypedObjectArena::pin_record_for_js_turn(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedResolveRole role) {
  (void)role;
  if (!js_turn_journal_active() || known_record == nullptr ||
      token.arena != this || token.candidate != known_record ||
      token.runtime_epoch == 0 || token.generation == 0 ||
      !owns_record_address(known_record)) {
    return false;
  }
  V8TypedObjectRecord *record = known_record;
  if (record->opaque.arena != this ||
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  if (record->receiver_turn_pin_queued) {
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_reuse_count += 1;
#endif
    return record->receiver_turn_pin_runtime_id == token.runtime_epoch &&
        record->receiver_turn_pin_generation == token.generation;
  }
  // Churn-heavy code can destroy an argument after its last call in the same
  // turn.  Do not let those already-invalid records consume the bounded pin
  // budget until turn end: native_destroyed/finalized records cannot be
  // dereferenced again, and removing their pin only re-enters the existing
  // recycle gate.  Live records remain bounded by the same hard maximum.
  if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX &&
      receiver_turn_pin_cleanup_needed) {
    receiver_turn_pin_cleanup_needed = false;
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_cleanup_scan_count += 1;
#endif
    V8TypedObjectRecord *cursor = receiver_turn_pin_head;
    while (cursor != nullptr &&
        receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
      receiver_turn_pin_cleanup_visited_count += 1;
#endif
      V8TypedObjectRecord *next = cursor->receiver_turn_pin_next;
      const bool invalid =
          cursor->opaque.arena != this ||
          cursor->opaque.runtime_id != arena_runtime_id ||
          cursor->opaque.generation == 0 || !cursor->active ||
          cursor->finalization_complete ||
          cursor->native_destroyed.load(std::memory_order_acquire);
      if (invalid && cursor->receiver_turn_pin_queued) {
        if (cursor->receiver_turn_pin_previous != nullptr) {
          cursor->receiver_turn_pin_previous->receiver_turn_pin_next =
              cursor->receiver_turn_pin_next;
        } else {
          receiver_turn_pin_head = cursor->receiver_turn_pin_next;
        }
        if (cursor->receiver_turn_pin_next != nullptr) {
          cursor->receiver_turn_pin_next->receiver_turn_pin_previous =
              cursor->receiver_turn_pin_previous;
        }
        if (receiver_turn_pin_count > 0) receiver_turn_pin_count -= 1;
        cursor->receiver_turn_pin_previous = nullptr;
        cursor->receiver_turn_pin_next = nullptr;
        cursor->receiver_turn_pin_runtime_id = 0;
        cursor->receiver_turn_pin_generation = 0;
        cursor->receiver_turn_pin_queued = false;
        // We stop once a slot is available; other invalid pins may remain.
        // Keep a cleanup opportunity until a full scan proves otherwise.
        receiver_turn_pin_cleanup_needed = true;
#if GODOTTSX_ENABLE_TEST_PROBES
        receiver_turn_pin_release_count += 1;
#endif
        try_recycle_record_on_owner_thread(cursor);
      }
      cursor = next;
    }
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  else if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
    receiver_turn_pin_cleanup_skipped_count += 1;
  }
#endif
  if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_fallback_count += 1;
#endif
    return false;
  }
  record->receiver_turn_pin_runtime_id = token.runtime_epoch;
  record->receiver_turn_pin_generation = token.generation;
  record->receiver_turn_pin_previous = nullptr;
  record->receiver_turn_pin_next = receiver_turn_pin_head;
  if (receiver_turn_pin_head != nullptr) {
    receiver_turn_pin_head->receiver_turn_pin_previous = record;
  }
  receiver_turn_pin_head = record;
  record->receiver_turn_pin_queued = true;
  receiver_turn_pin_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_turn_pin_acquire_count += 1;
  receiver_turn_pin_peak_count = std::max<uint64_t>(
      receiver_turn_pin_peak_count, receiver_turn_pin_count);
#endif
  return true;
}

bool V8TypedObjectArena::mark_js_owned_node_state_dirty_after_validated_call(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record) {
  if (!js_turn_journal_active() || known_record == nullptr ||
      token.arena != this || token.candidate != known_record ||
      token.runtime_epoch == 0 || token.generation == 0 ||
      !owns_record_address(known_record)) {
    return false;
  }
  V8TypedObjectRecord *record = known_record;
  if (record->opaque.arena != this ||
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(
          std::memory_order_acquire) ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible || record->host_object_key <= 1) {
    return false;
  }
  if (record->node_state_journal_queued) {
    return record->node_state_journal_runtime_id == token.runtime_epoch &&
        record->node_state_journal_generation == token.generation;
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
  if (!record->js_object.IsEmpty() && record->js_object.IsWeak()) {
    record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
    record->node_state_journal_pinned = true;
  }
  record->node_state_journal_runtime_id = token.runtime_epoch;
  record->node_state_journal_generation = token.generation;
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = node_state_journal_head;
  if (node_state_journal_head != nullptr) {
    node_state_journal_head->node_state_journal_previous = record;
  }
  node_state_journal_head = record;
  record->node_state_journal_queued = true;
  node_state_journal_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_enqueue_count += 1;
#endif
  return true;
}


bool V8TypedObjectArena::record_context_valid(
    uint32_t captured_epoch, uint32_t captured_generation) const {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) record_context_validation_count += 1;
#endif
  return owner && !disposed && registry != nullptr &&
      !runtime_epoch_exhausted && !generation_exhausted &&
      captured_epoch != 0 && captured_epoch == arena_runtime_id &&
      captured_generation != 0 && captured_epoch <= kV8TypedReceiverTokenMaxValue &&
      captured_generation <= kV8TypedReceiverTokenMaxValue;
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

bool V8TypedObjectArena::resolve_record_pointer_fields(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role,
    RecordValidationStage stage) const {
  out = ValidatedV8TypedReceiver();
#if GODOTTSX_ENABLE_TEST_PROBES
  switch (role) {
    case V8TypedResolveRole::RECEIVER:
      receiver_resolve_count += 1;
      break;
    case V8TypedResolveRole::OBJECT_ARGUMENT:
      object_argument_resolve_count += 1;
      break;
    case V8TypedResolveRole::SECONDARY_RECEIVER_VALIDATE:
      secondary_receiver_validate_count += 1;
      break;
  }
#else
  (void)role;
#endif
  if (candidate == nullptr) return false;
  // A live arena record can already refer to a destroyed native Object. These
  // checks are production semantics, not probes; conversions may also re-enter
  // JS and recycle a record after the wrapper's generation was captured.
  if (stage == RecordValidationStage::CALLBACK_VALIDATED) {
    if (generation_exhausted ||
        captured_epoch != arena_runtime_id || captured_generation == 0) {
      return false;
    }
  } else if (stage == RecordValidationStage::FULL) {
    if (!record_context_valid(captured_epoch, captured_generation)) return false;
  } else if (stage != RecordValidationStage::TOKEN_VALIDATED) {
    return false;
  }

  V8TypedObjectRecord *record = candidate;
  if (!record->active || record->opaque.arena != this ||
      record->opaque.registry != registry ||
      record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  // 形状校验不是生命周期校验：它区分 namespace record 与引擎对象 record，
  // 防止 JS 把 namespace 对象当 receiver 交给 ptrcall。两次载入两次测试，release 保留。
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (namespace_record) {
    if (record->opaque.class_id != 0 || record->opaque.native_ptr != nullptr ||
        record->opaque.engine_object_ptr != nullptr) {
      return false;
    }
  } else if (record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr) {
    return false;
  }
  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
  return true;
}

bool V8TypedObjectArena::resolve_record_pointer(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role) const {
  out = ValidatedV8TypedReceiver();
  if (candidate == nullptr) return false;
  // Token clearing protects recycling, not the native-free notification window.
  // Release must establish membership before dereferencing an untrusted token.
  if (!record_context_valid(captured_epoch, captured_generation)) {
    return false;
  }
  const uintptr_t candidate_address = reinterpret_cast<uintptr_t>(candidate);
  const auto upper = std::upper_bound(
      record_address_ranges.begin(),
      record_address_ranges.end(),
      candidate_address,
      [](uintptr_t address, const RecordAddressRange &range) {
        return address < range.start;
      });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (candidate_address < range.start || candidate_address >= range.end) {
    return false;
  }
  const uintptr_t delta = candidate_address - range.start;
  if (delta % sizeof(V8TypedObjectRecord) != 0) return false;
  const size_t slot_index = size_t(delta / sizeof(V8TypedObjectRecord));
  if (slot_index >= range.slot_count) return false;

  return resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, role,
      RecordValidationStage::TOKEN_VALIDATED);
}

bool V8TypedObjectArena::resolve_record_pointer_pair(
    V8TypedObjectRecord *first_candidate,
    uint32_t first_captured_epoch,
    uint32_t first_captured_generation,
    V8TypedResolveRole first_role,
    ValidatedV8TypedReceiver &out_first,
    V8TypedObjectRecord *second_candidate,
    uint32_t second_captured_epoch,
    uint32_t second_captured_generation,
    V8TypedResolveRole second_role,
    ValidatedV8TypedReceiver &out_second) const {
  out_first = ValidatedV8TypedReceiver();
  out_second = ValidatedV8TypedReceiver();
  if (!record_context_valid(first_captured_epoch, first_captured_generation) ||
      first_candidate == nullptr || second_candidate == nullptr ||
      second_captured_epoch != first_captured_epoch ||
      second_captured_generation == 0 ||
      second_captured_generation > kV8TypedReceiverTokenMaxValue) {
    return false;
  }

  const auto address_belongs_to_range = [](
      uintptr_t address,
      const RecordAddressRange &range) {
    if (address < range.start || address >= range.end) return false;
    const uintptr_t delta = address - range.start;
    return delta % sizeof(V8TypedObjectRecord) == 0 &&
        delta / sizeof(V8TypedObjectRecord) < range.slot_count;
  };
  const auto find_range = [&](uintptr_t address) -> const RecordAddressRange * {
    const auto upper = std::upper_bound(
        record_address_ranges.begin(),
        record_address_ranges.end(),
        address,
        [](uintptr_t candidate_address, const RecordAddressRange &range) {
          return candidate_address < range.start;
        });
    if (upper == record_address_ranges.begin()) return nullptr;
    const RecordAddressRange &range = *(upper - 1);
    return address_belongs_to_range(address, range) ? &range : nullptr;
  };

  const uintptr_t first_address =
      reinterpret_cast<uintptr_t>(first_candidate);
  const uintptr_t second_address =
      reinterpret_cast<uintptr_t>(second_candidate);
  const RecordAddressRange *first_range = find_range(first_address);
  if (first_range == nullptr) return false;
  const RecordAddressRange *second_range =
      address_belongs_to_range(second_address, *first_range)
      ? first_range
      : find_range(second_address);
  if (second_range == nullptr) return false;

  ValidatedV8TypedReceiver first;
  ValidatedV8TypedReceiver second;
  if (!resolve_record_pointer_fields(
          first_candidate,
          first_captured_epoch,
          first_captured_generation,
          first,
          first_role,
          RecordValidationStage::TOKEN_VALIDATED) ||
      !resolve_record_pointer_fields(
          second_candidate,
          second_captured_epoch,
          second_captured_generation,
          second,
          second_role,
          RecordValidationStage::TOKEN_VALIDATED)) {
    return false;
  }
  out_first = first;
  out_second = second;
  return true;
}

bool V8TypedObjectArena::resolve_record_pointer_after_callback_validation(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out) const {
  out = ValidatedV8TypedReceiver();
  // owner/session 由本次 callback admission 证明；这里不信任 receiver 地址或 generation。
  if (candidate == nullptr || generation_exhausted ||
      captured_epoch != arena_runtime_id || captured_generation == 0 ||
      captured_generation > kV8TypedReceiverTokenMaxValue ||
      !owns_record_address(candidate)) return false;
  return resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, V8TypedResolveRole::RECEIVER,
      RecordValidationStage::TOKEN_VALIDATED);
}

bool V8TypedObjectArena::resolve_pinned_record_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role) {
  out = ValidatedV8TypedReceiver();
  // The address-range proof is deliberately retained before any record
  // dereference.  A wrapper can outlive a record, and pin reuse is only
  // admissible for a record that was already fully admitted in this turn.
  if (!is_owner_thread() || disposed || generation_exhausted ||
      token.arena != this || known_record == nullptr ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0 ||
      token.generation > kV8TypedReceiverTokenMaxValue ||
      !owns_record_address(known_record) ||
      !receiver_turn_pin_valid(token, known_record)) {
    return false;
  }

  V8TypedObjectRecord *record = known_record;
  if (record->opaque.registry != registry ||
      record->opaque.owner_record != record) {
    return false;
  }
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (namespace_record) {
    if (record->opaque.class_id != 0 ||
        record->opaque.native_ptr != nullptr ||
        record->opaque.engine_object_ptr != nullptr) {
      return false;
    }
  } else if (record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr) {
    return false;
  }

  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_turn_pin_reuse_count += 1;
  receiver_turn_pin_admission_reuse_count += 1;
#endif
  (void)role;
  return true;
}

bool V8TypedObjectArena::receiver_turn_pin_valid(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record) const {
  return js_turn_journal_active() && known_record != nullptr &&
      token.arena == this && token.candidate == known_record &&
      token.runtime_epoch == arena_runtime_id && token.generation != 0 &&
      known_record->receiver_turn_pin_queued &&
      known_record->receiver_turn_pin_runtime_id == token.runtime_epoch &&
      known_record->receiver_turn_pin_generation == token.generation &&
      known_record->opaque.arena == this &&
      known_record->opaque.runtime_id == token.runtime_epoch &&
      known_record->opaque.generation == token.generation &&
      known_record->active && !known_record->finalization_complete &&
      !known_record->native_destroyed.load(std::memory_order_acquire);
}


