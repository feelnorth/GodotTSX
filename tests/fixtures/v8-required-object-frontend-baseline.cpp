// 93.103实际生产前端冻结oracle；只供受控差分，不进入Runtime。
V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8DirectMethodPlanView &dispatch_snapshot,
    V8RawRequiredObjectInvoker raw_encoder = nullptr) {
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
#if GODOTTSX_NATIVE_CALL_SPEED
  const bool use_native_transport = raw_encoder != nullptr && args.Length() == 1;
  std::optional<GodotTSXValidatedObjectCall> direct_validated_storage;
  if (!use_native_transport) direct_validated_storage.emplace();
  GodotTSXValidatedObjectCall *direct_validated = direct_validated_storage
      ? &*direct_validated_storage : nullptr;
  ValidatedV8TypedReceiver raw_argument;
#else
  GodotTSXValidatedObjectCall direct_validated_storage;
  GodotTSXValidatedObjectCall *direct_validated = &direct_validated_storage;
#endif
  bool receiver_turn_pinned = false;
#if GODOTTSX_NATIVE_CALL_SPEED
  static_assert(GODOTTSX_TYPED_MAX_ARGS <= 32);
  static_assert(GODOTTSX_TYPED_MAX_ARGS + 1 <= 32);
  V8TypedCallbackAddressProof address_proof;
  // Only records completed local attempts; never a liveness or pin proof.
  uint32_t argument_pin_attempt_mask = 0;
  bool single_object_admitted = false;
  if (args.Length() == 1) {
    single_object_admitted = use_native_transport
        ? resolve_v8_single_required_object_raw_inputs(receiver_token,
              direct_argument_tokens[0], direct_receiver, raw_argument,
              receiver_turn_pinned, argument_pin_attempt_mask, address_proof)
        : resolve_v8_single_required_object_call(receiver_token,
              direct_argument_tokens[0], direct_receiver, *direct_validated,
              receiver_turn_pinned, argument_pin_attempt_mask, address_proof);
    if (!single_object_admitted) {
      throw_typed_error(
          isolate, "JSB_OBJECT_DISPOSED",
          "Typed Godot receiver or Object argument was disposed before direct native dispatch.");
      return V8DirectRequiredObjectDispatchResult::TERMINAL;
    }
  } else {
  // Multiple Object arguments retain the exact partial-pin/fallback flow.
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
    direct_validated->registry = direct_receiver.registry;
    direct_validated->receiver = make_validated_v8_object(direct_receiver);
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
      direct_validated->arguments[index] = make_validated_v8_object(argument);
    }
  }
  }
  // Partial pin admission takes the full resolver below. Its original tail
  // attempts must remain: a local partial mask cannot cross that fallback.
  if (!receiver_turn_pinned) argument_pin_attempt_mask = 0;
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!single_object_admitted) {
#endif
  if (!receiver_turn_pinned && !resolve_v8_direct_object_tokens(
          receiver_token,
          direct_argument_tokens,
          args.Length(),
          direct_receiver,
          *direct_validated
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
#if GODOTTSX_NATIVE_CALL_SPEED
  }
#endif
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
  bool native_dispatched;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (use_native_transport) {
    native_dispatched = raw_encoder(*method_data.native_plan,
        direct_receiver.registry, direct_receiver, raw_argument);
  } else
#endif
  {
    native_dispatched = method_data.direct_required_object_thunk(*direct_validated);
  }
  if (!native_dispatched) {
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

#if GODOTTSX_NATIVE_CALL_SPEED
_NO_INLINE_ void dispatch_v8_direct_typed_method_entry(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8RawRequiredObjectInvoker raw_encoder)
#else
void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args)
#endif
{
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "method call");
    return;
  }
  V8DirectMethodPlanView dispatch_snapshot;
  if (!snapshot_v8_registered_direct_method_dispatch(args, dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return;
  }
  GodotTSXTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr || args.Length() > GODOTTSX_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    return;
  }

  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (method_data.native_plan != nullptr &&
      method_data.direct_required_object_thunk != nullptr) {
    const V8DirectRequiredObjectDispatchResult direct_result =
        try_v8_direct_required_object_method(
            args, receiver_token, dispatch_snapshot, raw_encoder);
    if (direct_result != V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE) {
      return;
    }
  }
#endif
  if (method_data.native_plan != nullptr) {
    dispatch_v8_native_method_plan(args, receiver_token, dispatch_snapshot);
    return;
  }
  dispatch_v8_legacy_method_plan(args, receiver_token, dispatch_snapshot, registry);
}

