// 18.48前真实生产片段；2e1fc7b8源码，不是手写行为模型。
bool V8TypedObjectArena::pin_receiver_for_js_turn(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedCallbackAddressProof *address_proof) {
  return pin_record_for_js_turn(
      token, known_record, V8TypedResolveRole::RECEIVER, address_proof, 0);
}
bool dispatch_v8_generated_zero_arg_scalar_callback_common(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    Thunk direct_thunk,
    Result &out_value) {
  v8::Isolate *isolate = args.GetIsolate();
  if (isolate == nullptr || direct_thunk == nullptr || declaring_class_id == 0 ||
      method_id == 0 || args.Length() > 0) {
    return false;
  }
  // The generated callback symbol, declaring class, method id, and direct
  // thunk are one immutable build-time tuple.  Re-reading callback Data here
  // would add a callback-slot validation to every scalar call; receiver token
  // validation plus the invocation lease below still proves liveness/ABA.
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  V8TypedReceiverTokenSnapshot receiver_token;
  if (arena == nullptr ||
      !snapshot_v8_typed_object_receiver(isolate, args.This(), receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "generated zero-arg scalar method call");
    return false;
  }
  ValidatedV8TypedReceiver generated_receiver;
  V8TypedCallbackAddressProof address_proof;
  bool receiver_turn_pinned = arena->resolve_pinned_receiver_after_callback_validation(
      receiver_token,
      receiver_token.candidate,
      generated_receiver, &address_proof);
  if (!receiver_turn_pinned &&
      (!arena->is_owner_thread() ||
       arena->binding_registry() == nullptr ||
       !arena->resolve_record_pointer_after_callback_validation(
           receiver_token.candidate,
           receiver_token.runtime_epoch,
           receiver_token.generation,
           generated_receiver, &address_proof, 0))) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed before generated scalar dispatch.");
    return false;
  }
  if (generated_receiver.registry == nullptr ||
      !generated_receiver.registry->is_typed_class_compatible(
          generated_receiver.class_id, declaring_class_id)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method is not bound to this receiver.");
    return false;
  }

  if (!receiver_turn_pinned) {
    receiver_turn_pinned = arena->pin_receiver_for_js_turn(
        receiver_token, generated_receiver.record, &address_proof);
  }
  std::optional<V8InvocationLease> invocation_lease;
  if (!receiver_turn_pinned) {
    invocation_lease.emplace(
        arena,
        generated_receiver.record,
        receiver_token.runtime_epoch,
        receiver_token.generation);
    if (!invocation_lease->held()) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
      return false;
    }
  }

  JsBradgeValidatedScalarCall generated_validated;
  generated_validated.registry = generated_receiver.registry;
  generated_validated.receiver = make_validated_v8_object(generated_receiver);
  if (!direct_thunk(generated_validated, out_value)) {
    const bool still_valid = receiver_turn_pinned
        ? arena->receiver_turn_pin_valid(receiver_token, generated_receiver.record)
        : invocation_lease->valid(
            receiver_token.runtime_epoch,
            receiver_token.generation);
    throw_typed_error(
        isolate,
        still_valid ? "JSB_METHOD_NOT_BOUND" : "JSB_OBJECT_DISPOSED",
        still_valid
            ? "Typed Godot scalar method dispatch failed."
            : "Typed Godot receiver was disposed during scalar dispatch.");
    return false;
  }

#if JSBRADGE_ENABLE_TEST_PROBES
  generated_receiver.registry->note_v8_direct_zero_arg_scalar_dispatch();
#endif
  generated_receiver.registry->note_generated_method_dispatch();
  generated_receiver.registry->note_v8_method_plan_dispatch();
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(
          receiver_token,
          nullptr,
          0,
          generated_receiver.record,
          true,
          nullptr,
          receiver_turn_pinned)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver became invalid after generated scalar dispatch.");
    return false;
  }
  return true;
}

inline bool snapshot_v8_direct_scalar_call_admission(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8DirectScalarCallAdmission &out) {
  out = V8DirectScalarCallAdmission();
  auto *isolate = args.GetIsolate();
  if (!snapshot_v8_typed_object_receiver(isolate, args.This(), out.receiver_token)) {
    out.error = V8DirectScalarCallAdmissionError::INVALID_RECEIVER;
    return false;
  }
  if (!snapshot_v8_trusted_direct_method_dispatch(
          isolate, args.Data(), out.dispatch_snapshot)) {
    out.error = V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND;
    return false;
  }
  if (out.dispatch_snapshot.method == nullptr) {
    out.error = V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND;
    return false;
  }
  const JsBradgeTypedZeroArgScalarMethod &scalar =
      out.dispatch_snapshot.method->direct_zero_arg_scalar;
  if (scalar.kind == JsBradgeTypedZeroArgScalarKind::NONE) {
    out.error = V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE;
    return false;
  }
  if (out.receiver_token.arena == nullptr ||
      !out.receiver_token.arena->resolve_pinned_receiver_after_callback_validation(
          out.receiver_token,
          out.receiver_token.candidate,
          out.receiver)) {
    if (out.receiver_token.arena == nullptr ||
        !out.receiver_token.arena->resolve_record_pointer_after_callback_validation(
            out.receiver_token.candidate,
            out.receiver_token.runtime_epoch,
            out.receiver_token.generation,
            out.receiver)) {
      out.error = V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED;
      return false;
    }
  } else {
    out.receiver_turn_pinned = true;
  }
  if (out.dispatch_snapshot.class_id != out.receiver.class_id) {
    out.error = V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE;
    return false;
  }
  out.scalar = &scalar;
  out.error = V8DirectScalarCallAdmissionError::NONE;
  return true;
}

void v8_direct_typed_zero_arg_scalar_method_call(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *isolate = args.GetIsolate();
  V8FunctionCallbackHandleScope handle_scope(args);
  if (args.Length() != 0) {
    // Optional arguments (when present) must retain the generic conversion and
    // default-argument contract.  The generated scalar thunk is only the
    // zero-supplied-argument shape.
    v8_direct_typed_method_call(args);
    return;
  }

  V8DirectScalarCallAdmission admission;
  if (!snapshot_v8_direct_scalar_call_admission(args, admission)) {
    switch (admission.error) {
      case V8DirectScalarCallAdmissionError::INVALID_RECEIVER:
        throw_invalid_v8_typed_receiver(isolate, args.This(), "zero-arg scalar method call");
        break;
      case V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED:
        throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed before scalar dispatch.");
        break;
      case V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE:
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method metadata is stale.");
        break;
      case V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND:
      default:
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method data is missing.");
        break;
    }
    return;
  }
  const V8TypedReceiverTokenSnapshot &receiver_token = admission.receiver_token;
  const V8DirectMethodPlanView &dispatch_snapshot = admission.dispatch_snapshot;
  ValidatedV8TypedReceiver &receiver = admission.receiver;
  const JsBradgeTypedZeroArgScalarMethod &scalar = *admission.scalar;

  bool receiver_turn_pinned = admission.receiver_turn_pinned;
  if (!receiver_turn_pinned) {
    receiver_turn_pinned = receiver_token.arena->pin_receiver_for_js_turn(
        receiver_token, receiver.record);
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

  JsBradgeValidatedScalarCall validated;
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  bool dispatched = false;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  switch (scalar.kind) {
    case JsBradgeTypedZeroArgScalarKind::BOOL:
      dispatched = scalar.bool_thunk != nullptr && scalar.bool_thunk(validated, bool_value);
      break;
    case JsBradgeTypedZeroArgScalarKind::INT:
      dispatched = scalar.int_thunk != nullptr && scalar.int_thunk(validated, int_value);
      break;
    case JsBradgeTypedZeroArgScalarKind::FLOAT:
      dispatched = scalar.float_thunk != nullptr && scalar.float_thunk(validated, float_value);
      break;
    default:
      break;
  }
  if (!dispatched) {
    const bool still_valid = receiver_turn_pinned
        ? receiver_token.arena->receiver_turn_pin_valid(
            receiver_token, receiver.record)
        : invocation_lease->valid(
            receiver_token.runtime_epoch,
            receiver_token.generation);
    if (!still_valid) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during scalar dispatch.");
    } else {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method dispatch failed.");
    }
    return;
  }

#if JSBRADGE_ENABLE_TEST_PROBES
  receiver.registry->note_v8_direct_zero_arg_scalar_dispatch();
#endif
  receiver.registry->note_generated_method_dispatch();
  receiver.registry->note_v8_method_plan_dispatch();
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(
          receiver_token,
          nullptr,
          0,
          receiver.record,
          true,
          nullptr,
          receiver_turn_pinned)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver became invalid after scalar dispatch.");
    return;
  }
  switch (scalar.kind) {
    case JsBradgeTypedZeroArgScalarKind::BOOL:
      args.GetReturnValue().Set(v8::Boolean::New(isolate, bool_value));
      break;
    case JsBradgeTypedZeroArgScalarKind::INT:
      args.GetReturnValue().Set(make_v8_int64_value(isolate, int_value));
      break;
    case JsBradgeTypedZeroArgScalarKind::FLOAT:
      args.GetReturnValue().Set(v8::Number::New(isolate, float_value));
      break;
    default:
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method return kind is invalid.");
      break;
  }
}
