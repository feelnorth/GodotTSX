#pragma once

#include <godot_cpp/core/object.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstddef>
#include <cstdint>

namespace godot {

struct GodotTSXNativeAotClassVTable {
  void *(*create_instance)(Object *owner) noexcept = nullptr;
  void (*destroy_instance)(void *state) noexcept = nullptr;
  void (*on_ready)(void *state) noexcept = nullptr;
  void (*on_process)(void *state, double delta) noexcept = nullptr;
  void (*on_physics_process)(void *state, double delta) noexcept = nullptr;
  void (*on_input)(void *state, const Variant *event_arg) noexcept = nullptr;
  void (*on_exit_tree)(void *state) noexcept = nullptr;
  bool (*set_property)(void *state, uint64_t name_hash64, const Variant &val) noexcept = nullptr;
  bool (*get_property)(const void *state, uint64_t name_hash64, Variant *out_val) noexcept = nullptr;
  bool (*call_method)(
      void *state,
      uint64_t name_hash64,
      const Variant **args,
      int arg_count,
      Variant *out_ret) noexcept = nullptr;
};

uint64_t godottsx_fnv1a64_bytes(const uint8_t *data, size_t len) noexcept;
uint64_t godottsx_fnv1a64_string(const String &str) noexcept;
uint64_t godottsx_fnv1a64_string_name(const StringName &sn) noexcept;

void godottsx_register_native_aot_gdclass(
    uint64_t class_hash64,
    const GodotTSXNativeAotClassVTable *vtable) noexcept;

const GodotTSXNativeAotClassVTable *godottsx_resolve_active_native_aot_gdclass(
    uint64_t class_hash64) noexcept;

bool godottsx_has_any_registered_native_aot_gdclass() noexcept;

// Activates VM hot-override for specific classes only after Ed25519 public-key verification
bool godottsx_apply_signed_hotpatch_class_overrides(
    const uint8_t *payload,
    size_t payload_len,
    const uint8_t sig64[64]) noexcept;

void godottsx_clear_hotpatch_class_overrides() noexcept;

} // namespace godot
