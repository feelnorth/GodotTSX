// 18.41之前的真实生产oracle；2026-10-14，f318源码集合。
// 仅供受控非计时差分，不是第二Runtime实现。
// 原bindings SHA d6364ed037774c812e2f6b83ab2be1228dfa98ea547b40ab881635629d133eb0
// 原arena SHA ad6b204b7e70dcd8ba16bbed855216fd32b717063a85083b4abf90d5e4cb9842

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
    V8TypedResolveRole role
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index
#endif
    ) const {
  out = ValidatedV8TypedReceiver();
  if (candidate == nullptr) return false;
  // Token clearing protects recycling, not the native-free notification window.
  // Release must establish membership before dereferencing an untrusted token.
  if (!record_context_valid(captured_epoch, captured_generation)) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) {
    if (!prove_callback_record_address(candidate, address_proof, proof_index)) return false;
  } else {
#endif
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
#if GODOTTSX_NATIVE_CALL_SPEED
  }
#endif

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
    ValidatedV8TypedReceiver &out_second
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) const {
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
#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
    if (address_proof != nullptr) callback_address_first_lookup_count += 1;
#endif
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
  const RecordAddressRange *first_range;
#if GODOTTSX_NATIVE_CALL_SPEED
  RecordAddressRange saved_range;
  if (address_proof != nullptr && address_proof->has(0)) {
    saved_range = {address_proof->receiver_page_start,
        address_proof->receiver_page_end, address_proof->receiver_page_slots};
    first_range = &saved_range;
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_address_reuse_count += 1;
#endif
  } else
#endif
  first_range = find_range(first_address);
  if (first_range == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) {
    address_proof->receiver_page_start = first_range->start;
    address_proof->receiver_page_end = first_range->end;
    address_proof->receiver_page_slots = first_range->slot_count;
    address_proof->mask |= uint32_t(1);
  }
  if (address_proof == nullptr || !address_proof->has(1)) {
#endif
  const RecordAddressRange *second_range =
      address_belongs_to_range(second_address, *first_range)
      ? first_range
      : find_range(second_address);
  if (second_range == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) address_proof->mask |= uint32_t(1) << 1;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  else callback_address_reuse_count += 1;
#endif
#endif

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
    ValidatedV8TypedReceiver &out,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) const {
  out = ValidatedV8TypedReceiver();
  // owner/session 由本次 callback admission 证明；这里不信任 receiver 地址或 generation。
  if (candidate == nullptr || generation_exhausted ||
      captured_epoch != arena_runtime_id || captured_generation == 0 ||
      captured_generation > kV8TypedReceiverTokenMaxValue ||
      !(address_proof != nullptr
          ? prove_callback_record_address(candidate, address_proof, proof_index)
          : owns_record_address(candidate))) return false;
  return resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, V8TypedResolveRole::RECEIVER,
      RecordValidationStage::TOKEN_VALIDATED);
}

bool V8TypedObjectArena::resolve_pinned_record_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) {
  out = ValidatedV8TypedReceiver();
  // The address-range proof is deliberately retained before any record
  // dereference.  A wrapper can outlive a record, and pin reuse is only
  // admissible for a record that was already fully admitted in this turn.
  if (!is_owner_thread() || disposed || generation_exhausted ||
      token.arena != this || known_record == nullptr ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0 ||
      token.generation > kV8TypedReceiverTokenMaxValue ||
      !(address_proof != nullptr && token.candidate == known_record
          ? prove_callback_record_address(known_record, address_proof, proof_index)
          : owns_record_address(known_record)) ||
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

bool V8TypedObjectArena::pin_record_for_js_turn(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedResolveRole role,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) {
  (void)role;
  if (!js_turn_journal_active() || known_record == nullptr ||
      token.arena != this || token.candidate != known_record ||
      token.runtime_epoch == 0 || token.generation == 0 ||
      !(address_proof != nullptr
          ? prove_callback_record_address(known_record, address_proof, proof_index)
          : owns_record_address(known_record))) {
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

bool V8TypedObjectArena::prove_callback_record_address(
    const V8TypedObjectRecord *candidate,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) const {
  if (address_proof == nullptr || proof_index >= 32 || candidate == nullptr) return false;
  if (address_proof->has(proof_index)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_address_reuse_count += 1;
#endif
    return true;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  callback_address_first_lookup_count += 1;
#endif
  const uintptr_t address = reinterpret_cast<uintptr_t>(candidate);
  const auto upper = std::upper_bound(record_address_ranges.begin(),
      record_address_ranges.end(), address,
      [](uintptr_t value, const RecordAddressRange &range) { return value < range.start; });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (address < range.start || address >= range.end) return false;
  const uintptr_t delta = address - range.start;
  if (delta % sizeof(V8TypedObjectRecord) != 0 ||
      delta / sizeof(V8TypedObjectRecord) >= range.slot_count) return false;
  if (proof_index == 0) {
    // Copy values, never a pointer into the vector that page growth can move.
    address_proof->receiver_page_start = range.start;
    address_proof->receiver_page_end = range.end;
    address_proof->receiver_page_slots = range.slot_count;
  }
  address_proof->mask |= uint32_t(1) << proof_index;
  return true;
}

V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8DirectMethodPlanView &dispatch_snapshot) {
  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;
  if (method_data.direct_required_object_thunk == nullptr ||
      method_data.required_argument_count <= 0 ||
      args.Length() != method_data.required_argument_count) {
    return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;
  }

  v8::Isolate *isolate = args.GetIsolate();
  V8TypedReceiverTokenSnapshot
      direct_argument_tokens[GODOTTSX_TYPED_MAX_ARGS];
  for (int index = 0; index < args.Length(); index += 1) {
    if (!args[index]->IsObject() ||
        !snapshot_v8_typed_object_receiver(
            isolate,
            args[index].As<v8::Object>(),
            direct_argument_tokens[index])) {
      return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;
    }
  }

  ValidatedV8TypedReceiver direct_receiver;
  GodotTSXValidatedObjectCall direct_validated;
  bool receiver_turn_pinned = false;
#if GODOTTSX_NATIVE_CALL_SPEED
  static_assert(GODOTTSX_TYPED_MAX_ARGS <= 32);
  static_assert(GODOTTSX_TYPED_MAX_ARGS + 1 <= 32);
  V8TypedCallbackAddressProof address_proof;
  // Only records completed local attempts; never a liveness or pin proof.
  uint32_t argument_pin_attempt_mask = 0;
  // The ordinary generated callback is the hot path in the commercial speed
  // profile (V8 Fast API admission is intentionally quarantined).  Reuse the
  // bounded, owner-thread turn admission for both the receiver and Object
  // arguments.  A pin is only a repeat-admission proof: class compatibility,
  // the native call, and the existing post-call lifetime/state path remain.
  receiver_turn_pinned = receiver_token.arena != nullptr &&
      receiver_token.arena->resolve_pinned_receiver_after_callback_validation(
          receiver_token,
          receiver_token.candidate,
          direct_receiver, &address_proof);
  if (receiver_turn_pinned) {
    direct_validated.registry = direct_receiver.registry;
    direct_validated.receiver = make_validated_v8_object(direct_receiver);
    for (int index = 0; index < args.Length(); index += 1) {
      if (direct_argument_tokens[index].arena != receiver_token.arena) {
        receiver_turn_pinned = false;
        break;
      }
      ValidatedV8TypedReceiver argument;
      bool argument_turn_pinned =
          receiver_token.arena->resolve_pinned_record_after_callback_validation(
              direct_argument_tokens[index],
              direct_argument_tokens[index].candidate,
              argument,
              V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t(index + 1));
      if (!argument_turn_pinned &&
          (!receiver_token.arena->resolve_record_pointer(
              direct_argument_tokens[index].candidate,
              direct_argument_tokens[index].runtime_epoch,
              direct_argument_tokens[index].generation,
              argument,
              V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t(index + 1)) ||
           argument.registry != direct_receiver.registry)) {
        receiver_turn_pinned = false;
        break;
      }
      // Capacity exhaustion is a deliberate old-path fallback, not a
      // dispatch failure.  A successful full admission is still eligible for
      // reuse by the next call in this turn.
      if (!argument_turn_pinned) {
        receiver_token.arena->pin_record_for_js_turn(
            direct_argument_tokens[index],
            argument.record,
            V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t(index + 1));
        argument_pin_attempt_mask |= uint32_t(1) << index;
      }
      direct_validated.arguments[index] = make_validated_v8_object(argument);
    }
  }
  // Partial pin admission takes the full resolver below. Its original tail
  // attempts must remain: a local partial mask cannot cross that fallback.
  if (!receiver_turn_pinned) argument_pin_attempt_mask = 0;
#endif
  if (!receiver_turn_pinned && !resolve_v8_direct_object_tokens(
          receiver_token,
          direct_argument_tokens,
          args.Length(),
          direct_receiver,
          direct_validated
#if GODOTTSX_NATIVE_CALL_SPEED
          , &address_proof
#endif
          )) {
    throw_typed_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Typed Godot receiver or Object argument was disposed before direct native dispatch.");
    return V8DirectRequiredObjectDispatchResult::TERMINAL;
  }
  if (dispatch_snapshot.class_id != direct_receiver.class_id) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Typed Godot direct Object method metadata is stale.");
    return V8DirectRequiredObjectDispatchResult::TERMINAL;
  }

#if GODOTTSX_NATIVE_CALL_SPEED
  // A single JS turn commonly dispatches thousands of add/remove-style
  // Object methods.  Pin every record admitted by the pair resolver so later
  // calls can reuse the same generation/ABA proof.  The bounded pin is only a
  // fast admission cache; capacity failure falls back to the old resolver.
  if (!receiver_turn_pinned) {
    receiver_turn_pinned = receiver_token.arena->pin_record_for_js_turn(
        receiver_token,
        direct_receiver.record,
        V8TypedResolveRole::RECEIVER, &address_proof, 0);
  }
  for (int index = 0; index < args.Length(); index += 1) {
    if (direct_argument_tokens[index].arena == receiver_token.arena &&
        (argument_pin_attempt_mask & (uint32_t(1) << index)) == 0) {
      receiver_token.arena->pin_record_for_js_turn(
          direct_argument_tokens[index],
          direct_argument_tokens[index].candidate,
          V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t(index + 1));
    }
  }
  ScopedV8FusedPostCallContext fused_scope(
      receiver_token.arena,
      direct_argument_tokens,
      args.Length());
#endif
  if (!method_data.direct_required_object_thunk(direct_validated)) {
    return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;
  }
  if (!refresh_v8_typed_node_tokens_after_native_call(
          receiver_token,
          direct_argument_tokens,
          args.Length()
#if GODOTTSX_NATIVE_CALL_SPEED
          , nullptr, false, fused_scope.context(), receiver_turn_pinned, &address_proof
#endif
          )) {
    throw_typed_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Typed Godot Node binding state did not converge after direct native dispatch.");
    return V8DirectRequiredObjectDispatchResult::TERMINAL;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  direct_receiver.registry->note_v8_direct_required_object_dispatch();
#endif
  direct_receiver.registry->note_generated_method_dispatch();
  direct_receiver.registry->note_v8_method_plan_dispatch();
  args.GetReturnValue().Set(v8::Undefined(isolate));
  return V8DirectRequiredObjectDispatchResult::DISPATCHED;
}

_NO_INLINE_ void v8_signature_native_method_call_impl(const v8::FunctionCallbackInfo<v8::Value> &args) {
  static_assert(FrameMayBeSupplied || sizeof...(ArgumentKinds) == 0);
  auto *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  auto context = isolate->GetCurrentContext();
  V8NativePrimitiveFastCallResult primitive_result =
      try_v8_native_direct_primitive_method_call<ReturnKind, ReturnOwnership, ArgumentKinds...>(args);
  if (primitive_result != V8NativePrimitiveFastCallResult::NOT_ELIGIBLE) return;
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, args.This(), receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "method call");
    return;
  }
  V8NativeMethodEntryView method_entry;
  if (!snapshot_v8_native_method_entry(args, method_entry)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return;
  }
  const V8DirectMethodPlanView &dispatch_snapshot = method_entry.dispatch;
  auto *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr || args.Length() > GODOTTSX_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    return;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  registry->note_v8_native_full_callback();
#endif
  const auto &native_plan = *dispatch_snapshot.method->native_plan;
  // Copy immutable spec pointer before user code, then revalidate the plan after it.
  const auto *spec = native_plan.spec;
  // A generated signature callback can be entered repeatedly from one active
  // JS turn (the canonical scene path does this for getParent/connect).  The
  // turn pin is an already-published receiver admission proof: it keeps the
  // record alive and generation-stable until the outer turn returns.  Reuse it
  // here when available, while retaining the ordinary lease path for calls
  // made outside a JS turn.  This is a generic receiver optimization; it does
  // not weaken argument snapshots or the post-call generation check.
  bool receiver_turn_pinned = false;
  ValidatedV8TypedReceiver receiver;
  V8TypedCallbackAddressProof address_proof;
  if (receiver_token.arena != nullptr) {
    receiver_turn_pinned =
        receiver_token.arena->resolve_pinned_receiver_after_callback_validation(
            receiver_token,
            receiver_token.candidate,
            receiver, &address_proof);
  }
  std::tuple<V8NativeActualStorage<typename GodotTSXNativeCodecType<ArgumentKinds>::Type>...> storage;
  using SuppliedFrameStorage = std::conditional_t<FrameMayBeSupplied, V8NativeSuppliedFrame, uint8_t>;
  std::optional<SuppliedFrameStorage> frame_storage;
  V8NativeSuppliedFrame *frame = nullptr;
  if constexpr (FrameMayBeSupplied) {
    if (args.Length() != 0) {
      frame = &frame_storage.emplace();
      if (!frame->initialize(args) || !snapshot_v8_signature_arguments<ArgumentKinds...>(args, registry,
              *frame, storage, std::index_sequence_for<typename GodotTSXNativeCodecType<ArgumentKinds>::Type...>{})) return;
    }
  }
  if (frame && frame->reentered) {
    V8NativeMethodEntryView revalidated_entry;
    if (!snapshot_v8_native_method_entry(args, revalidated_entry) ||
        revalidated_entry.dispatch.plan != dispatch_snapshot.plan ||
        revalidated_entry.dispatch.method != dispatch_snapshot.method ||
        revalidated_entry.dispatch.class_id != dispatch_snapshot.class_id ||
        revalidated_entry.arena != method_entry.arena ||
        revalidated_entry.runtime_epoch != method_entry.runtime_epoch) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data became stale during conversion.");
      return;
    }
    method_entry = revalidated_entry;
    // The same captured token remains, but conversion is an explicit phase
    // boundary. Re-establish address qualification; never promote a pin bit
    // into a liveness proof across user code.
    address_proof = V8TypedCallbackAddressProof();
  }
  // Argument conversion above may re-enter JS.  Re-validate a reused pin after
  // that window; a pin that was invalidated falls back to the full
  // callback-validated record admission and invocation lease.
  if (receiver_turn_pinned &&
      !receiver_token.arena->receiver_turn_pin_valid(
          receiver_token, receiver.record)) {
    receiver_turn_pinned = false;
  }
  if (receiver_token.arena != method_entry.arena ||
      receiver_token.runtime_epoch != method_entry.runtime_epoch ||
      (!receiver_turn_pinned &&
       !method_entry.arena->resolve_record_pointer_after_callback_validation(
           receiver_token.candidate,
           receiver_token.runtime_epoch,
           receiver_token.generation,
           receiver, &address_proof, 0))) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during conversion.");
    return;
  }
  std::optional<V8InvocationLease> invocation_lease;
  if (!receiver_turn_pinned) {
    invocation_lease.emplace(
        receiver_token.arena,
        receiver.record,
        receiver_token.runtime_epoch,
        receiver_token.generation,
        true);
    if (!invocation_lease->held()) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
      return;
    }
  }
  GodotTSXNativeValidatedCall validated;
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  if (frame) {
    validated.arguments = frame->validated_objects.span();
    for (int index = 0; index < args.Length(); ++index) {
      auto &snapshot = frame->arguments[index];
      if (!snapshot.has_object_token) continue;
      ValidatedV8TypedReceiver argument;
      if (!decode_v8_typed_object_receiver(snapshot.object_token, argument, V8TypedResolveRole::OBJECT_ARGUMENT,
              snapshot.object_token.arena == receiver_token.arena ? &address_proof : nullptr,
              uint32_t(frame->refresh_count + 1)) ||
          argument.registry != receiver.registry) {
        throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Object argument was disposed during conversion.");
        return;
      }
      frame->validated_objects[index] = make_validated_v8_object(argument);
      frame->refresh_tokens[frame->refresh_count++] = snapshot.object_token;
    }
  }
  if (dispatch_snapshot.class_id != receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is stale.");
    return;
  }
  if (!v8_direct_method_accepts_argument_count(*dispatch_snapshot.method, args.Length())) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method argument count is not bound.");
    return;
  }
  constexpr std::array<uint32_t, sizeof...(ArgumentKinds)> signature_kinds = {
      ArgumentKinds...};
  if (frame) for (int index = 0; index < args.Length(); ++index) {
    const uint32_t flags = frame->arguments[index].descriptor.flags;
    const bool native_variant =
        (flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0;
    const bool callable_slot =
        size_t(index) < signature_kinds.size() &&
        signature_kinds[size_t(index)] == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE;
    if ((flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 ||
        (native_variant && !callable_slot)) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native container descriptors do not match this generated method signature.");
      return;
    }
  }
  GodotTSXTypedError error = GodotTSXTypedError::OK;
  std::array<const void *, sizeof...(ArgumentKinds)> native_arguments;
  // Cold metadata admission + generated signature matching prove fixed arity,
  // storage shape and the bound handle. Dynamic receiver/class/argc checks above
  // remain mandatory; numeric and compact entries keep the generic validator.
  if (!prepare_v8_signature_arguments<ArgumentKinds...>(*spec, validated, args.Length(),
          frame ? &*frame : nullptr, storage, native_arguments.data(), error,
          std::index_sequence_for<typename GodotTSXNativeCodecType<ArgumentKinds>::Type...>{})) {
    const String code = GodotTSXTypedHandleStore::error_message(error);
    throw_typed_error(isolate, code, code);
    return;
  }
  // Establish the turn pin on the first generic-signature call as well.  The
  // admission attempt above can only reuse a pin published by an earlier
  // callback; without this acquisition, every generic call would correctly
  // fall back to a lease and the optimization would never become active for a
  // receiver whose first call is a signature callback.
  if (!receiver_turn_pinned) {
    receiver_turn_pinned = receiver_token.arena->pin_receiver_for_js_turn(
        receiver_token,
        receiver.record, &address_proof);
  }
  if (!receiver_turn_pinned && !invocation_lease.has_value()) {
    invocation_lease.emplace(
        receiver_token.arena,
        receiver.record,
        receiver_token.runtime_epoch,
        receiver_token.generation);
    if (!invocation_lease->held()) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
      return;
    }
  }
  ScopedV8FusedPostCallContext fused_scope(
      receiver_token.arena,
      frame ? frame->refresh_tokens.data() : nullptr,
      frame ? frame->refresh_count : 0);
  V8NativeActualReturn<ReturnKind, ReturnOwnership> result;
  if (!godottsx_invoke_prepared_native_method(native_plan, validated, native_arguments.data(),
          result.pointer(), uint32_t(sizeof...(ArgumentKinds)), false, error)) {
    const String code = GodotTSXTypedHandleStore::error_message(error);
    throw_typed_error(isolate, code, code);
    return;
  }
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(receiver_token,
          frame ? frame->refresh_tokens.data() : nullptr, frame ? frame->refresh_count : 0,
          receiver.record,
          true,
          fused_scope.context(),
          receiver_turn_pinned, &address_proof)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Node binding state did not converge after native dispatch.");
    return;
  }
  if constexpr (ReturnKind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    args.GetReturnValue().Set(materialize_v8_engine_object(isolate, context, registry,
        spec->signature->return_type.class_id, result.engine_object()));
  } else {
    args.GetReturnValue().Set(native_actual_value_to_v8(isolate, context, registry, result.value));
  }
}

// 以下也是同一原始生产输入的冻结片段。
bool resolve_v8_direct_object_tokens(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8TypedReceiverTokenSnapshot *argument_tokens,
    int argument_count,
    ValidatedV8TypedReceiver &out_receiver,
    GodotTSXValidatedObjectCall &out_validated
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
    ) {
#if !GODOTTSX_NATIVE_CALL_SPEED
  out_validated = GodotTSXValidatedObjectCall();
#else
  // Both private callers provide a fresh, default-initialized local carrier.
  // Pin attempts only write receiver/registry and slots below argument_count.
  // Success replaces all of those fields; failure is discarded by the caller.
  // Keep the first initialization (including unused slots and INSTANCE kind),
  // without constructing and copying a second complete carrier on fallback.
#endif
  if (argument_count <= 0 || argument_count > GODOTTSX_TYPED_MAX_ARGS ||
      argument_tokens == nullptr) {
    return false;
  }
  if (argument_count == 1) {
    if (receiver_token.arena == nullptr ||
        argument_tokens[0].arena != receiver_token.arena) {
      return false;
    }
    ValidatedV8TypedReceiver argument;
    if (!receiver_token.arena->resolve_record_pointer_pair(
            receiver_token.candidate,
            receiver_token.runtime_epoch,
            receiver_token.generation,
            V8TypedResolveRole::RECEIVER,
            out_receiver,
            argument_tokens[0].candidate,
            argument_tokens[0].runtime_epoch,
            argument_tokens[0].generation,
            V8TypedResolveRole::OBJECT_ARGUMENT,
            argument
#if GODOTTSX_NATIVE_CALL_SPEED
            , address_proof
#endif
            )) {
      return false;
    }
    out_validated.registry = out_receiver.registry;
    out_validated.receiver = make_validated_v8_object(out_receiver);
    out_validated.arguments[0] = make_validated_v8_object(argument);
    return true;
  }
  if (
#if GODOTTSX_NATIVE_CALL_SPEED
      address_proof != nullptr
      ? receiver_token.arena == nullptr || !receiver_token.arena->resolve_record_pointer(
          receiver_token.candidate, receiver_token.runtime_epoch, receiver_token.generation,
          out_receiver, V8TypedResolveRole::RECEIVER, address_proof, 0)
      :
#endif
      !decode_v8_typed_object_receiver(receiver_token, out_receiver)) {
    return false;
  }
  out_validated.registry = out_receiver.registry;
  out_validated.receiver = make_validated_v8_object(out_receiver);
  for (int index = 0; index < argument_count; index += 1) {
    ValidatedV8TypedReceiver argument;
    if ((
#if GODOTTSX_NATIVE_CALL_SPEED
        address_proof != nullptr && argument_tokens[index].arena == receiver_token.arena
        ? !receiver_token.arena->resolve_record_pointer(
            argument_tokens[index].candidate, argument_tokens[index].runtime_epoch,
            argument_tokens[index].generation, argument, V8TypedResolveRole::OBJECT_ARGUMENT,
            address_proof, uint32_t(index + 1))
        :
#endif
        !decode_v8_typed_object_receiver(
            argument_tokens[index],
            argument,
            V8TypedResolveRole::OBJECT_ARGUMENT)) ||
        argument.registry != out_receiver.registry) {
      return false;
    }
    out_validated.arguments[index] = make_validated_v8_object(argument);
  }
  return true;
}

GodotTSXValidatedObject make_validated_v8_object(
    const ValidatedV8TypedReceiver &receiver) {
  GodotTSXValidatedObject validated;
  validated.native_ptr = receiver.native_ptr;
  validated.class_id = receiver.class_id;
  validated.resolved = true;
  validated.engine_object_ptr = receiver.engine_object_ptr;
  validated.native_ptr_slot = receiver.native_ptr_slot;
  return validated;
}

bool V8TypedObjectArena::resolve_pinned_receiver_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    ValidatedV8TypedReceiver &out,
    V8TypedCallbackAddressProof *address_proof) {
  return resolve_pinned_record_after_callback_validation(
      token, known_record, out, V8TypedResolveRole::RECEIVER, address_proof, 0);
}

struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *candidate = nullptr;
  uint32_t runtime_epoch = 0;
  uint32_t generation = 0;
};

struct ValidatedV8TypedReceiver {
  V8TypedObjectRecord *record = nullptr;
  Object *native_ptr = nullptr;
  GodotTSXEngineObjectV1 engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
};

struct V8TypedObjectRecord {
  V8TypedGodotObjectOpaque opaque;
  v8::Global<v8::Object> js_object;
  v8::Global<v8::String> cached_node_name;
  std::atomic<V8TypedObjectRecord *> pending_gc_next{nullptr};
  std::atomic<V8TypedObjectRecord *> pending_native_destroy_next{nullptr};
  std::atomic<bool> queued_for_gc_release{false};
  std::atomic<bool> queued_for_native_destroy{false};
  std::atomic<bool> native_destroyed{false};
#if GODOTTSX_NATIVE_CALL_SPEED
  std::atomic<uint32_t> invocation_lease_count{0};
  V8TypedObjectRecord *node_state_journal_previous = nullptr;
  V8TypedObjectRecord *node_state_journal_next = nullptr;
  uint32_t node_state_journal_runtime_id = 0;
  uint32_t node_state_journal_generation = 0;
  uint64_t node_state_journal_last_flush_serial = 0;
  bool node_state_journal_queued = false;
  bool node_state_journal_pinned = false;
  V8TypedObjectRecord *receiver_turn_pin_previous = nullptr;
  V8TypedObjectRecord *receiver_turn_pin_next = nullptr;
  uint32_t receiver_turn_pin_runtime_id = 0;
  uint32_t receiver_turn_pin_generation = 0;
  bool receiver_turn_pin_queued = false;
#endif
  std::atomic<bool> engine_object_host_binding_active{false};
  uint64_t engine_object_host_binding_flags = 0;
  uint32_t engine_object_host_reference_count = 0;
  std::atomic<V8TypedObjectRecord *> pending_ref_transition_next{nullptr};
  std::atomic<bool> queued_for_ref_transition{false};
  std::atomic<uint64_t> ref_transition_published{0};
  uint64_t ref_transition_consumed_count = 0;
  bool ref_external_reference = false;
  V8TypedObjectRecord *js_owned_node_previous = nullptr;
  V8TypedObjectRecord *js_owned_node_next = nullptr;
  bool js_owned_node_listed = false;
  bool node_attached = false;
  std::atomic<uint32_t> host_binding_runtime_id{0};
  std::atomic<uint32_t> host_binding_generation{0};
  std::atomic<bool> direct_native_release_confirmed{false};
  uintptr_t host_object_key = 0;
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  bool js_created = false;
  bool node_compatible = false;
  bool has_signal_connections = false;
  bool direct_ref_retained = false;
  bool lazy_handle_bound = false;
  bool active = false;
  bool awaiting_gc_release = false;
  bool disposal_in_progress = false;
  bool finalization_complete = false;
  bool recycle_requested = false;
};
