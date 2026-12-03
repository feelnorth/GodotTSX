#pragma once

#if JSBRADGE_NATIVE_CALL_SPEED
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/variant_internal.hpp>
#include <utility>

namespace godot {

template <Variant::Type Kind> class JsBradgeNativeContainerReturnFrame;

// Only immutable, empty values owned by the existing registry. These are not
// object identity caches, JS roots, writable return buffers or Engine mirrors.
class JsBradgeNativeContainerReturnSeeds final {
  template <Variant::Type Kind>
  friend class JsBradgeNativeContainerReturnFrame;
  const Variant empty_array = Variant(Array());
  const Variant empty_dictionary = Variant(Dictionary());

 public:
  JsBradgeNativeContainerReturnSeeds() = default;
  JsBradgeNativeContainerReturnSeeds(const JsBradgeNativeContainerReturnSeeds &) = delete;
  JsBradgeNativeContainerReturnSeeds &operator=(const JsBradgeNativeContainerReturnSeeds &) = delete;
};

// Every invocation owns its initialized Variant and internal container object.
// Host ptrcall assigns that local object, never the seed's shared empty data.
template <Variant::Type Kind>
class JsBradgeNativeContainerReturnFrame final {
  static_assert(Kind == Variant::ARRAY || Kind == Variant::DICTIONARY,
      "Seeded return frames support only fixed Array/Dictionary physical output.");
  Variant value;

 public:
  explicit JsBradgeNativeContainerReturnFrame(
      const JsBradgeNativeContainerReturnSeeds &seeds)
      : value(Kind == Variant::ARRAY ? seeds.empty_array : seeds.empty_dictionary) {}
  JsBradgeNativeContainerReturnFrame(const JsBradgeNativeContainerReturnFrame &) = delete;
  JsBradgeNativeContainerReturnFrame &operator=(const JsBradgeNativeContainerReturnFrame &) = delete;

  void *native_ptr() {
    // Copying a private, immutable seed preserves its exact Variant type.
    // Never apply these helpers to a dynamic/user-controlled Variant.
    if constexpr (Kind == Variant::ARRAY) {
      return VariantInternal::get_array(&value);
    } else {
      return VariantInternal::get_dictionary(&value);
    }
  }
  Variant take_value() { return std::move(value); }
};

} // namespace godot
#endif
