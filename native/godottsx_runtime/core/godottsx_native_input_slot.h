#pragma once

#include "godottsx_build_config.h"
#include <cassert>
#include <optional>
#include <utility>

namespace godot {

// Callback-local, legal C++ values only. No opaque storage, shared frame or
// lifetime changes. Compact keeps the original initialized-value assignment.
template <typename Value> class GodotTSXNativeInputSlot final {
#if GODOTTSX_NATIVE_CALL_SPEED
  std::optional<Value> storage;
#else
  Value storage;
#endif
 public:
  GodotTSXNativeInputSlot() = default;
  GodotTSXNativeInputSlot(const GodotTSXNativeInputSlot &) = delete;
  GodotTSXNativeInputSlot &operator=(const GodotTSXNativeInputSlot &) = delete;

  template <typename... Args> void construct(Args &&...args) {
#if GODOTTSX_NATIVE_CALL_SPEED
    assert(!storage.has_value());
    storage.emplace(std::forward<Args>(args)...);
#else
    storage = Value(std::forward<Args>(args)...);
#endif
  }
  Value &prepare_fallback() {
#if GODOTTSX_NATIVE_CALL_SPEED
    assert(!storage.has_value());
    storage.emplace();
    return *storage;
#else
    return storage;
#endif
  }
  void ensure_default() {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (!storage.has_value()) storage.emplace();
#endif
  }
  Value &value() {
#if GODOTTSX_NATIVE_CALL_SPEED
    assert(storage.has_value());
    return *storage;
#else
    return storage;
#endif
  }
  const Value &value() const {
#if GODOTTSX_NATIVE_CALL_SPEED
    assert(storage.has_value());
    return *storage;
#else
    return storage;
#endif
  }
};

} // namespace godot
