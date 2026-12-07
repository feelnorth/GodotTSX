// 18.48前真实primitive共享入口；2e1fc7b8与3408同一原生产函数。
template <uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>
V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  constexpr bool all_direct_primitive_arguments =
      ((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL ||
        ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_INT ||
        ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) && ...);
  if constexpr (!all_direct_primitive_arguments) {
    return V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;
  }
  if (args.Length() == 0) return V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;

  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, args.This(), receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "primitive method call");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  V8NativeMethodEntryView method_entry;
  if (!snapshot_v8_native_method_entry(args, method_entry)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  const V8DirectMethodPlanView &dispatch_snapshot = method_entry.dispatch;
  auto *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr || args.Length() > GODOTTSX_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  if (!v8_direct_method_accepts_argument_count(*dispatch_snapshot.method, args.Length())) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method argument count is not bound.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }

  const auto &native_plan = *dispatch_snapshot.method->native_plan;
  const auto *spec = native_plan.spec;
  if (spec == nullptr || spec->signature == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot native method signature is missing.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  std::tuple<V8NativeActualStorage<typename GodotTSXNativeCodecType<ArgumentKinds>::Type>...> storage;
  if (!snapshot_v8_direct_primitive_arguments<ArgumentKinds...>(
          args, isolate, context, storage,
          std::index_sequence_for<typename GodotTSXNativeCodecType<ArgumentKinds>::Type...>{})) {
    return isolate->HasPendingException()
        ? V8NativePrimitiveFastCallResult::FAILED
        : V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  registry->note_v8_native_full_callback();
#endif

  ValidatedV8TypedReceiver receiver;
  if (receiver_token.arena != method_entry.arena ||
      receiver_token.runtime_epoch != method_entry.runtime_epoch ||
      !method_entry.arena->resolve_record_pointer_after_callback_validation(
          receiver_token.candidate,
          receiver_token.runtime_epoch,
          receiver_token.generation,
          receiver)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during conversion.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  if (dispatch_snapshot.class_id != receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is stale.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  V8InvocationLease invocation_lease(
      receiver_token.arena,
      receiver.record,
      receiver_token.runtime_epoch,
      receiver_token.generation,
      true);
  if (!invocation_lease.held()) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }

  GodotTSXNativeValidatedCall validated;
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  std::array<const void *, sizeof...(ArgumentKinds)> native_arguments{};
  if (!prepare_v8_direct_primitive_signature_arguments<ArgumentKinds...>(
          *spec,
          args.Length(),
          storage,
          native_arguments.data(),
          std::index_sequence_for<typename GodotTSXNativeCodecType<ArgumentKinds>::Type...>{})) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot native method defaults are not bound.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  V8NativeActualReturn<ReturnKind, ReturnOwnership> result;
  GodotTSXTypedError error = GodotTSXTypedError::OK;
  if (!godottsx_invoke_prepared_native_method(
          native_plan,
          validated,
          native_arguments.data(),
          result.pointer(),
          uint32_t(sizeof...(ArgumentKinds)),
          false,
          error)) {
    const String code = GodotTSXTypedHandleStore::error_message(error);
    throw_typed_error(isolate, code, code);
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(
          receiver_token,
          nullptr,
          0,
          receiver.record,
          true,
          nullptr)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Node binding state did not converge after native dispatch.");
    return V8NativePrimitiveFastCallResult::FAILED;
  }
  if constexpr (ReturnKind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    args.GetReturnValue().Set(materialize_v8_engine_object(
        isolate, context, registry, spec->signature->return_type.class_id,
        result.engine_object()));
  } else {
    args.GetReturnValue().Set(native_actual_value_to_v8(
        isolate, context, registry, result.value));
  }
  return V8NativePrimitiveFastCallResult::COMPLETED;
}
