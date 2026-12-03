#pragma once

#include "../../core/jsbradge_native_method_specialization.h"
#include <godot_cpp/godot.hpp>
#include <new>
#include <tuple>

#if JSBRADGE_NATIVE_CALL_SPEED
namespace godot {

// Actual signature storage, with lazy lifetime for StringName/NodePath/defaults.
template <typename T> class V8NativeActualStorage {
  alignas(T) std::byte storage[sizeof(T)];
  bool constructed = false;
public:
  V8NativeActualStorage() = default;
  V8NativeActualStorage(const V8NativeActualStorage &) = delete;
  ~V8NativeActualStorage() { reset(); }
  void reset() {
    if (!constructed) return;
    constructed = false;
    get()->~T();
  }
  T *get() { return std::launder(reinterpret_cast<T *>(storage)); }
  template <typename... Args> void emplace(Args &&...args) {
    ::new (static_cast<void *>(storage)) T(std::forward<Args>(args)...);
    constructed = true;
  }
  void initialize_default(void (*initialize)(void *)) {
    initialize(static_cast<void *>(storage));
    constructed = true;
  }
};

template <uint32_t ReturnKind, JsBradgeNativeReturnOwnership Ownership, uint32_t... ArgumentKinds>
using V8NativeMethodSignature = JsBradgeNativeSpecializedSignature<ReturnKind, Ownership, ArgumentKinds...>;

template <uint32_t Kind, JsBradgeNativeReturnOwnership Ownership>
struct V8NativeActualReturn {
  using Type = typename JsBradgeNativeCodecType<Kind>::Type;
  Type value{};
  V8NativeActualReturn() = default;
  V8NativeActualReturn(const V8NativeActualReturn &) = delete;
  ~V8NativeActualReturn() {
    if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT &&
        Ownership == JsBradgeNativeReturnOwnership::PTRCALL_REF_TRANSFER) {
      gdextension_interface::ref_set_object(&value, nullptr);
    }
  }
  void *pointer() {
    if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_VOID) return nullptr;
    else return &value;
  }
  void *engine_object() const {
    static_assert(Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT);
    if constexpr (Ownership == JsBradgeNativeReturnOwnership::PTRCALL_REF_TRANSFER)
      return gdextension_interface::ref_get_object(&value);
    else return value;
  }
};

} // namespace godot
#endif
