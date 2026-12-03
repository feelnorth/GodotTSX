// 93.102/089b生产helper原样快照；只作非计时旧行为oracle。
bool snapshot_v8_direct_method_dispatch_impl(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8DirectMethodPlanView &out,
    bool trusted_data) {
  out.reset();
  if (isolate == nullptr || data.IsEmpty() || !data->IsObject()) return false;
  v8::Local<v8::Object> callback_data = data.As<v8::Object>();
  if (callback_data->InternalFieldCount() < JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT) return false;
  auto *slot = static_cast<V8StableCallbackSlot *>(
      callback_data->GetAlignedPointerFromInternalField(0));
  uint32_t captured_epoch = 0;
  if (!decode_v8_typed_receiver_uint32(
          callback_data->GetAlignedPointerFromInternalField(1), captured_epoch)) return false;
  auto *arena = V8TypedObjectArena::from_isolate(isolate);
  auto *dispatch = arena == nullptr ? nullptr : static_cast<V8DirectTypedMethodDispatchData *>(
      trusted_data
          ? arena->resolve_trusted_callback_slot(
                slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD, captured_epoch)
          : arena->resolve_callback_slot(
                slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD, captured_epoch));
  if (dispatch == nullptr || dispatch->method == nullptr ||
      (dispatch->method->thunk == nullptr && dispatch->method->native_plan == nullptr)) {
    return false;
  }
  out.class_id = dispatch->class_id;
  out.plan = dispatch;
  out.method = dispatch->method;
  return true;
}
