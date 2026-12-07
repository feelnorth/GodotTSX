// 93.85已测7d生产源码的原样helper／初始化段；仅作非计时旧行为oracle。
// callback在初始化段后截断；业务体由源码完整差分与实际DLL回归另行保护。

V8NativeVariantWrapperState *callback_state(v8::Local<v8::Value> data) {
  return data->IsExternal()
      ? static_cast<V8NativeVariantWrapperState *>(
            data.As<v8::External>()->Value())
      : nullptr;
}

GodotTSXTypedBindingRegistry *callback_registry(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data) {
  V8NativeVariantWrapperState *state = callback_state(data);
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry(state);
  if (registry == nullptr) {
    throw_container_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant wrapper runtime state is unavailable.");
  }
  return registry;
}

bool is_packed_type(Variant::Type type) {
  switch (type) {
    case Variant::PACKED_BYTE_ARRAY:
    case Variant::PACKED_INT32_ARRAY:
    case Variant::PACKED_INT64_ARRAY:
    case Variant::PACKED_FLOAT32_ARRAY:
    case Variant::PACKED_FLOAT64_ARRAY:
    case Variant::PACKED_STRING_ARRAY:
    case Variant::PACKED_VECTOR2_ARRAY:
    case Variant::PACKED_VECTOR3_ARRAY:
    case Variant::PACKED_VECTOR4_ARRAY:
    case Variant::PACKED_COLOR_ARRAY:
      return true;
    default:
      return false;
  }
}

bool is_container_type(Variant::Type type) {
  return type == Variant::ARRAY || type == Variant::DICTIONARY ||
      is_packed_type(type);
}

GodotTSXNativeVariantRecord *require_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    v8::Local<v8::Object> receiver,
    GodotTSXTypedBindingRegistry **out_registry = nullptr,
    Variant::Type *out_type = nullptr) {
  GodotTSXTypedBindingRegistry *registry = callback_registry(isolate, data);
  if (registry == nullptr) return nullptr;
  if (out_registry != nullptr) *out_registry = registry;
  GodotTSXNativeVariantRecord *record = require_v8_native_variant_callback(
      isolate,
      registry,
      receiver,
      V8_NATIVE_VARIANT_ANY_TYPE);
  if (record == nullptr) return nullptr;
  const Variant::Type type = record->value.get_type();
  if (!is_container_type(type)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Native Variant wrapper is not a supported container.");
    return nullptr;
  }
  if (out_type != nullptr) *out_type = type;
  return record;
}

GodotTSXNativeVariantRecord *require_typed_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    v8::Local<v8::Object> receiver,
    Variant::Type expected_type,
    GodotTSXTypedBindingRegistry **out_registry = nullptr) {
  GodotTSXTypedBindingRegistry *registry = callback_registry(isolate, data);
  if (registry == nullptr) return nullptr;
  if (out_registry != nullptr) *out_registry = registry;
  return require_v8_native_variant_callback(
      isolate,
      registry,
      receiver,
      expected_type);
}

void array_get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), Variant::ARRAY, &registry);
  if (record == nullptr) return;
}

void get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry, &admitted_type);
  if (record == nullptr) return;
}

void entries_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
  if (record == nullptr) return;
}

void duplicate_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
  if (record == nullptr) return;
}

void snapshot_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
  if (record == nullptr) return;
}

void v8_native_container_factory_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  V8NativeContainerFactoryBinding *binding = args.Data()->IsExternal()
      ? static_cast<V8NativeContainerFactoryBinding *>(
            args.Data().As<v8::External>()->Value())
      : nullptr;
}

void v8_native_variant_dispose_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  V8NativeVariantWrapperState *state = args.Data()->IsExternal()
      ? static_cast<V8NativeVariantWrapperState *>(
            args.Data().As<v8::External>()->Value())
      : nullptr;
}

