#if defined(OWNERSHIP_COPY_CODEC)
template <uint32_t Kind, typename ValidatedObjects>
void *godottsx_prepare_native_argument(
    uint32_t class_id,
    int argument_index,
#if GODOTTSX_NATIVE_CALL_SPEED
    const ValidatedObjects &validated,
#else
    const GodotTSXNativeValidatedCall &validated,
#endif
    GodotTSXNativeValue &value) {
  using Codec = GodotTSXNativeCodecType<Kind>;
  using T = typename Codec::Type;
  static_assert(Codec::input, "Transaction-only kinds cannot enter native-slot preparation.");
  if (value.prepared) {
    return value.prepared_kind == Kind ? value.get_if<T>() : nullptr;
  }
  if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) {
    if (value.kind == GodotTSXTypedValueKind::INT && value.get_if<int64_t>() != nullptr) {
      value.set_native<double>(Kind, double(*value.get_if<int64_t>()));
    } else if (value.kind != GodotTSXTypedValueKind::FLOAT || value.get_if<double>() == nullptr) {
      return nullptr;
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME ||
                       Kind == GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH) {
    if (value.kind != GodotTSXTypedValueKind::STRING || value.get_if<String>() == nullptr) return nullptr;
    value.set_native<T>(Kind, T(*value.get_if<String>()));
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_RID) {
    if (!(value.kind == GodotTSXTypedValueKind::RID && value.get_if<RID>() != nullptr)) {
      if (value.kind != GodotTSXTypedValueKind::VARIANT || value.get_if<Variant>() == nullptr ||
          value.get_if<Variant>()->get_type() != Variant::RID) return nullptr;
      value.set_native<RID>(Kind, RID(*value.get_if<Variant>()));
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE) {
    if (value.kind != GodotTSXTypedValueKind::VARIANT) return nullptr;
    if (const Variant *variant = value.get_if<Variant>()) {
      if (variant->get_type() != Variant::CALLABLE) return nullptr;
      value.set_native<Callable>(Kind, Callable(*variant));
    } else if (value.get_if<Callable>() != nullptr) {
      // V8 native Variant wrappers can provide the already-typed Callable
      // payload directly. This avoids a transient Variant copy while keeping
      // the same source-kind and final ptrcall storage contract.
      value.set_native<Callable>(Kind, *value.get_if<Callable>());
    } else {
      return nullptr;
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    if (value.kind != GodotTSXTypedValueKind::OBJECT || validated.registry == nullptr ||
        argument_index < 0 || size_t(argument_index) >= validated.arguments.size()) return nullptr;
    const GodotTSXValidatedObject &object = validated.arguments[argument_index];
    if (!object.resolved || !validated.registry->is_typed_class_compatible(object.class_id, class_id)) return nullptr;
    void *engine_object = godottsx_validated_engine_object(object);
    if (engine_object == nullptr) return nullptr;
    value.set_native<void *>(Kind, engine_object);
  } else {
    if (value.kind != Codec::source_kind || value.get_if<T>() == nullptr) return nullptr;
  }
  value.prepared_kind = Kind;
  value.prepared = true;
  return value.get_if<T>();
}
#else
template <size_t Index, uint32_t Kind, typename Storage, typename ArrayFrame>
bool prepare_v8_signature_argument(const GodotTSXNativeMethodSpec &spec,
    const GodotTSXNativeArgumentObjects &validated, int supplied_count,
    ArrayFrame *frame, Storage &storage, const void **native_arguments,
    GodotTSXTypedError &error) {
  using T = typename GodotTSXNativeCodecType<Kind>::Type;
  if (Index >= size_t(supplied_count)) {
    // Fixed callback admission proved the complete immutable trailing-default
    // table; runtime argc was checked after conversion and object revalidation.
    const size_t default_index = Index - spec.required_argument_count;
    storage.initialize_default(spec.defaults[default_index].initialize_storage);
  } else if (!frame->arguments[Index].direct) {
    auto &argument = frame->arguments[Index];
    T *prepared = static_cast<T *>(godottsx_prepare_native_argument<Kind>(
        spec.signature->arguments[Index].class_id, int(Index), validated, *argument.compatibility));
    if (prepared == nullptr) { error = GodotTSXTypedError::JSB_TYPE_MISMATCH; return false; }
    storage.emplace(*prepared);
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE &&
                       requires { frame->arguments[Index].pending_callable; }) {
    frame->arguments[Index].pending_callable = nullptr;
  }
  native_arguments[Index] = storage.get();
  return true;
}
#endif
