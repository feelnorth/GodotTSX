template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>
bool refresh_v8_typed_node_tokens_after_native_call(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8TypedReceiverTokenSnapshot *argument_tokens,
    int argument_count,
    V8TypedObjectRecord *known_receiver = nullptr,
    bool receiver_lease_held = false
    , V8FusedPostCallContext *fused_context = nullptr,
    bool receiver_turn_pinned = false,
    V8TypedCallbackAddressProof *address_proof = nullptr
    ) {
  if (argument_count < 0 || argument_count > GODOTTSX_TYPED_MAX_ARGS ||
      (argument_count != 0 && argument_tokens == nullptr)) {
    return false;
  }
  // A successful native call may retire its receiver. Only independent
  // scalar/void results use this contract; session and argument duties remain.
  bool require_receiver_completion = true;
  if constexpr (OwnedValueCompletion) {
    require_receiver_completion = false;
    for (int index = 0; index < argument_count; ++index) {
      if (argument_tokens[index].arena == receiver_token.arena &&
          argument_tokens[index].candidate == receiver_token.candidate) {
        // Preserve the original receiver-first role/de-duplication for aliases.
        require_receiver_completion = true;
        break;
      }
    }
    if (!require_receiver_completion &&
        (receiver_token.arena == nullptr ||
         !receiver_token.arena->registered_method_callback_epoch_valid(
             receiver_token.runtime_epoch))) return false;
    if (!require_receiver_completion && argument_count == 0) return true;
  }
  // A zero-Object call has no second record to de-duplicate. Keep the same
  // lower-level token/generation/Node-state checks, but avoid the MAX_ARGS
  // visited carrier and closure used by the general multi-object path.
  if (argument_count == 0) {
    // Ordinary method completion must retain receiver ABA/generation proof,
    // but it is not an ownership transition. JS-owned Node binding state is
    // reconciled at GC/free/safepoint boundaries, not after every call.
    ValidatedV8TypedReceiver still_live;
    if (receiver_token.arena == nullptr) return false;
    receiver_token.arena->note_node_token_validation_after_callback();
    return receiver_token.arena != nullptr &&
        (receiver_turn_pinned
            ? receiver_token.arena->receiver_turn_pin_valid(
                receiver_token, receiver_token.candidate)
            : receiver_lease_held
            ? receiver_token.arena->invocation_lease_valid(
                receiver_token.candidate,
                receiver_token.runtime_epoch,
                receiver_token.generation)
            :
        receiver_token.arena->resolve_record_pointer_after_callback_validation(
            receiver_token.candidate,
            receiver_token.runtime_epoch,
            receiver_token.generation,
            still_live, address_proof, 0));
  }
  V8TypedObjectArena *visited_arenas[GODOTTSX_TYPED_MAX_ARGS + 1];
  V8TypedObjectRecord *visited_records[GODOTTSX_TYPED_MAX_ARGS + 1];
  int visited_count = 0;
  const auto refresh_once = [&visited_arenas, &visited_records, &visited_count, known_receiver, receiver_lease_held
      , fused_context, receiver_turn_pinned, address_proof
      ](
      const V8TypedReceiverTokenSnapshot &token, bool receiver, uint32_t proof_index) -> bool {
    if (token.arena == nullptr || token.candidate == nullptr) return false;
    for (int index = 0; index < visited_count; index += 1) {
      if (visited_arenas[index] == token.arena &&
          visited_records[index] == token.candidate) {
        return true;
      }
    }
    if (receiver) {
      // Receiver ownership state is not re-queried on ordinary completion;
      // only the callback-local record/generation proof remains here.
      ValidatedV8TypedReceiver still_live;
      token.arena->note_node_token_validation_after_callback();
      if ((receiver_turn_pinned
          ? !token.arena->receiver_turn_pin_valid(token, token.candidate)
          : receiver_lease_held
          ? !token.arena->invocation_lease_valid(
              token.candidate, token.runtime_epoch, token.generation)
          : !token.arena->resolve_record_pointer_after_callback_validation(
              token.candidate,
              token.runtime_epoch,
              token.generation,
              still_live, address_proof, proof_index))) return false;
    }
    else if (
        token.arena->js_turn_journal_active() &&
        token.arena->mark_js_owned_node_state_dirty_after_validated_call(
            token,
            token.candidate, address_proof, proof_index)) {
      // The wrapper is pinned for this turn; authoritative state is flushed
      // at the existing owner-thread safepoint.
    } else if (
        fused_context != nullptr &&
        refresh_v8_fused_post_call_target(token, fused_context)) {
      // The fused Host already supplied the authoritative state observation.
    } else if (address_proof != nullptr && address_proof->has(proof_index)) {
      if (!token.arena->refresh_js_owned_node_state_after_validated_call(token, token.candidate)) return false;
    } else if (!token.arena->refresh_js_owned_node_state(token)) return false;
    visited_arenas[visited_count] = token.arena;
    visited_records[visited_count] = token.candidate;
    visited_count += 1;
    return true;
  };
  if (require_receiver_completion && !refresh_once(receiver_token, true, 0)) return false;
  for (int index = 0; index < argument_count; index += 1) {
    if (!refresh_once(argument_tokens[index], false, uint32_t(index + 1))) return false;
  }
  return true;
}