#pragma once

#include "godottsx_build_config.h"
#include "godottsx_typed_return.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>
#include <vector>

namespace godot {

class GodotTSXTypedBindingRegistry;

enum class GodotTSXTypedError {
  OK = 0,
  JSB_OBJECT_DISPOSED,
  JSB_TYPE_MISMATCH,
  JSB_METHOD_NOT_BOUND,
  JSB_PROPERTY_NOT_BOUND,
  JSB_MUTATION_ALIAS_CONFLICT,
  JSB_HANDLE_ALLOCATION_FAILED,
};

struct GodotTSXTypedObjectLifetimeGuard {
  void *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  Object *native_ptr = nullptr;
  bool (*validate)(const GodotTSXTypedObjectLifetimeGuard &) noexcept = nullptr;
};

struct GodotTSXTypedObjectHandle {
  uint64_t handle = 0;
  ObjectID object_id;
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  GodotTSXTypedObjectLifetimeGuard lifetime_guard;
  Variant retained_value;
  RefCounted *retained_ref_counted = nullptr;
  bool ref_counted = false;
  bool js_owned = false;
  uint32_t lease_count = 1;
};

#if GODOTTSX_ENABLE_TEST_PROBES
typedef void (*GodotTSXTypedBeforeRefReleaseTestHook)(
    void *user_data,
    const GodotTSXTypedObjectHandle &handle);
#endif

struct GodotTSXTypedCallResult {
  GodotTSXTypedError error = GodotTSXTypedError::OK;
  String message;
  GodotTSXTypedReturnValue value;
};

typedef GodotTSXTypedError (*GodotTSXTypedSignalConnector)(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message);

typedef GodotTSXTypedError (*GodotTSXTypedSignalDisconnector)(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message);

typedef GodotTSXTypedError (*GodotTSXTypedSignalQuery)(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    bool &out_connected,
    String &out_message);

class GodotTSXTypedHandleStore {
public:
  explicit GodotTSXTypedHandleStore(
      const GodotTSXTypedBindingRegistry *binding_registry = nullptr);
  ~GodotTSXTypedHandleStore();

  void set_signal_connector(GodotTSXTypedSignalConnector connector, void *user_data);
  void set_signal_disconnector(GodotTSXTypedSignalDisconnector disconnector, void *user_data);
  void set_signal_query(GodotTSXTypedSignalQuery query, void *user_data);
#if GODOTTSX_ENABLE_TEST_PROBES
  void set_before_ref_release_hook_for_test(
      GodotTSXTypedBeforeRefReleaseTestHook hook,
      void *user_data);
#endif
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned);
  uint64_t bind_object_with_lifetime_guard(
      Object *object,
      uint32_t class_id,
      bool js_owned,
      const GodotTSXTypedObjectLifetimeGuard &lifetime_guard);
  bool attach_lifetime_guard(
      uint64_t handle_id,
      const GodotTSXTypedObjectLifetimeGuard &lifetime_guard);
  Object *resolve_cached_object_for_lifetime_guard(
      uint64_t handle_id,
      uint32_t expected_class_id);
  template <typename T>
  uint64_t bind_ref_counted_object(const Ref<T> &ref, uint32_t class_id, bool js_owned = false) {
    return bind_ref_counted_object_ptr(ref.ptr(), class_id, js_owned);
  }
  GodotTSXTypedObjectHandle *resolve(uint64_t handle_id, uint32_t expected_class_id);
  GodotTSXTypedObjectHandle *resolve_object(uint64_t handle_id, uint32_t expected_class_id);
  bool retain(uint64_t handle_id);
  bool release(uint64_t handle_id);
  bool release_validated(
      uint64_t handle_id,
      Object *validated_native_ptr,
      bool native_destroyed);
  bool dispose(uint64_t handle_id);
  uint64_t active_handle_count() const;
  uint64_t total_lease_count() const;
  bool allocation_exhausted() const;
  size_t fast_slot_table_size() const { return fast_slots.size(); }
  uint64_t fast_active_handle_count() const { return fast_active_count; }
  uint64_t overflow_handle_count() const { return uint64_t(handles.size()); }
#if GODOTTSX_ENABLE_TEST_PROBES
  bool set_next_handle_identity_for_test(
      uint64_t next_slot,
      uint32_t next_handle_generation);
#endif
  GodotTSXTypedCallResult connect_signal(
      Object *target,
      const StringName &signal_name,
      const String &callback_id,
      int64_t argument_count = -1) const;
  GodotTSXTypedCallResult disconnect_signal(
      Object *target,
      const StringName &signal_name,
      const String &callback_id,
      int64_t argument_count = -1) const;
  GodotTSXTypedCallResult is_signal_connected(
      Object *target,
      const StringName &signal_name,
      const String &callback_id,
      int64_t argument_count = -1) const;
  void clear();
  static uint64_t encode_handle(uint64_t slot_id, uint32_t generation);
  static uint64_t handle_slot(uint64_t handle_id);
  static uint32_t handle_generation(uint64_t handle_id);
  static String error_message(GodotTSXTypedError error);

private:
  struct FastSlotEntry {
    bool active = false;
    GodotTSXTypedObjectHandle handle;
  };
  static constexpr uint64_t kFastSlotCapacityLimit = 65536ULL;

  inline GodotTSXTypedObjectHandle *find_handle_entry(uint64_t slot) {
    if (slot < fast_slots.size()) {
      FastSlotEntry &entry = fast_slots[static_cast<size_t>(slot)];
      return entry.active ? &entry.handle : nullptr;
    }
    return handles.getptr(slot);
  }

  uint64_t bind_object_internal(
      Object *object,
      RefCounted *ref_counted,
      uint32_t class_id,
      bool js_owned);
  uint64_t bind_ref_counted_object_ptr(RefCounted *object, uint32_t class_id, bool js_owned);
  void retain_ref_counted_object(
      RefCounted *ref_counted,
      GodotTSXTypedObjectHandle &handle) const;
  bool validate_ref_counted_release(
      const GodotTSXTypedObjectHandle &handle,
      Object *validated_native_ptr,
      bool native_destroyed) const;
  bool release_ref_counted_object(
      const GodotTSXTypedObjectHandle &handle,
      Object *validated_native_ptr,
      bool native_destroyed) const;
  bool erase_handle(
      uint64_t slot,
      uint32_t expected_generation,
      Object *validated_native_ptr,
      bool native_destroyed);
  static bool can_encode_handle(uint64_t slot_id, uint32_t generation);

  const GodotTSXTypedBindingRegistry *binding_registry = nullptr;
  std::vector<FastSlotEntry> fast_slots;
  std::vector<uint32_t> free_fast_slots;
  uint64_t fast_active_count = 0;
  HashMap<uint64_t, GodotTSXTypedObjectHandle> handles;
  uint64_t next_handle_slot = 1;
  uint32_t next_generation = 1;
  bool handle_allocation_exhausted = false;
  GodotTSXTypedSignalConnector signal_connector = nullptr;
  void *signal_connector_user_data = nullptr;
  GodotTSXTypedSignalDisconnector signal_disconnector = nullptr;
  void *signal_disconnector_user_data = nullptr;
  GodotTSXTypedSignalQuery signal_query = nullptr;
  void *signal_query_user_data = nullptr;
#if GODOTTSX_ENABLE_TEST_PROBES
  GodotTSXTypedBeforeRefReleaseTestHook before_ref_release_hook = nullptr;
  void *before_ref_release_hook_user_data = nullptr;
#endif
};

} // namespace godot
