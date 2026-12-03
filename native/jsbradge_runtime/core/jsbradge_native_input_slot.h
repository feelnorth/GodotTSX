#pragma once

#include "jsbradge_build_config.h"
#include <cassert>
#include <optional>
#include <utility>

namespace godot {

// Callback-local, legal C++ values only. No opaque storage, shared frame or
// lifetime changes. Compact keeps the original initialized-value assignment.
template <typename Value> class JsBradgeNativeInputSlot final {
#if JSBRADGE_NATIVE_CALL_SPEED
  std::optional<Value> storage;
#else
  Value storage;
#endif
 public:
  JsBradgeNativeInputSlot() = default;
  JsBradgeNativeInputSlot(const JsBradgeNativeInputSlot &) = delete;
  JsBradgeNativeInputSlot &operator=(const JsBradgeNativeInputSlot &) = delete;

  template <typename... Args> void construct(Args &&...args) {
#if JSBRADGE_NATIVE_CALL_SPEED
    assert(!storage.has_value());
    storage.emplace(std::forward<Args>(args)...);
#else
    storage = Value(std::forward<Args>(args)...);
#endif
  }
  Value &prepare_fallback() {
#if JSBRADGE_NATIVE_CALL_SPEED
    assert(!storage.has_value());
    storage.emplace();
    return *storage;
#else
    return storage;
#endif
  }
  void ensure_default() {
#if JSBRADGE_NATIVE_CALL_SPEED
    if (!storage.has_value()) storage.emplace();
#endif
  }
  Value &value() {
#if JSBRADGE_NATIVE_CALL_SPEED
    assert(storage.has_value());
    return *storage;
#else
    return storage;
#endif
  }
  const Value &value() const {
#if JSBRADGE_NATIVE_CALL_SPEED
    assert(storage.has_value());
    return *storage;
#else
    return storage;
#endif
  }
};

} // namespace godot
