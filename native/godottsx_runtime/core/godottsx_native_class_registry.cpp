#include "godottsx_native_class_registry.h"
#include "godottsx_bundle_crypto.h"

#include <godot_cpp/variant/char_string.hpp>

#include <cstring>
#include <mutex>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace godot {

namespace {

struct NativeClassRegistryStorage {
  std::mutex mtx;
  std::unordered_map<uint64_t, const GodotTSXNativeAotClassVTable *> base_classes;
  std::unordered_map<uint64_t, const GodotTSXNativeAotClassVTable *> native_patch_classes;
  std::unordered_set<uint64_t> vm_overridden_classes;
};

NativeClassRegistryStorage &registry_storage() {
  static NativeClassRegistryStorage s_storage;
  return s_storage;
}

} // namespace

uint64_t godottsx_fnv1a64_bytes(const uint8_t *data, size_t len) noexcept {
  uint64_t hash = 0xcbf29ce484222325ull;
  if (data != nullptr) {
    for (size_t i = 0; i < len; ++i) {
      hash ^= static_cast<uint64_t>(data[i]);
      hash *= 0x100000001b3ull;
    }
  }
  return hash;
}

uint64_t godottsx_fnv1a64_string(const String &str) noexcept {
  const CharString utf8 = str.utf8();
  return godottsx_fnv1a64_bytes(
      reinterpret_cast<const uint8_t *>(utf8.get_data()),
      static_cast<size_t>(utf8.length()));
}

uint64_t godottsx_fnv1a64_string_name(const StringName &sn) noexcept {
  return godottsx_fnv1a64_string(String(sn));
}

void godottsx_register_native_aot_gdclass(
    uint64_t class_hash64,
    const GodotTSXNativeAotClassVTable *vtable) noexcept {
  if (class_hash64 == 0ull || vtable == nullptr) {
    return;
  }
  auto &st = registry_storage();
  std::lock_guard<std::mutex> lock(st.mtx);
  st.base_classes[class_hash64] = vtable;
}

const GodotTSXNativeAotClassVTable *godottsx_resolve_active_native_aot_gdclass(
    uint64_t class_hash64) noexcept {
  if (class_hash64 == 0ull || godottsx_is_shipping_security_tripped()) {
    return nullptr;
  }
  auto &st = registry_storage();
  std::lock_guard<std::mutex> lock(st.mtx);
  if (st.vm_overridden_classes.find(class_hash64) != st.vm_overridden_classes.end()) {
    return nullptr;
  }
  const auto patch_it = st.native_patch_classes.find(class_hash64);
  if (patch_it != st.native_patch_classes.end()) {
    return patch_it->second;
  }
  const auto base_it = st.base_classes.find(class_hash64);
  return base_it != st.base_classes.end() ? base_it->second : nullptr;
}

bool godottsx_has_any_registered_native_aot_gdclass() noexcept {
  auto &st = registry_storage();
  std::lock_guard<std::mutex> lock(st.mtx);
  return !st.base_classes.empty() || !st.native_patch_classes.empty();
}

bool godottsx_apply_signed_hotpatch_class_overrides(
    const uint8_t *payload,
    size_t payload_len,
    const uint8_t sig64[64]) noexcept {
  if (payload == nullptr || sig64 == nullptr || payload_len < 4u || (payload_len - 4u) % 8u != 0u) {
    return false;
  }
  if (!godottsx_verify_hotpatch_ed25519_signature(payload, payload_len, sig64)) {
    return false;
  }
  uint32_t count = 0u;
  std::memcpy(&count, payload, sizeof(uint32_t));
  if (static_cast<size_t>(count) * 8u + 4u != payload_len) {
    return false;
  }
  std::vector<uint64_t> hashes(count, 0ull);
  for (uint32_t i = 0u; i < count; ++i) {
    std::memcpy(&hashes[i], payload + 4u + static_cast<size_t>(i) * 8u, sizeof(uint64_t));
  }
  auto &st = registry_storage();
  std::lock_guard<std::mutex> lock(st.mtx);
  for (uint64_t h : hashes) {
    if (h != 0ull) {
      st.vm_overridden_classes.insert(h);
    }
  }
  return true;
}

void godottsx_clear_hotpatch_class_overrides() noexcept {
  auto &st = registry_storage();
  std::lock_guard<std::mutex> lock(st.mtx);
  st.vm_overridden_classes.clear();
  st.native_patch_classes.clear();
}

} // namespace godot
