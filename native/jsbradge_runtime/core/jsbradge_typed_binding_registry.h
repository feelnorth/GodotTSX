#pragma once

#include "jsbradge_typed_handles.h"
#include "jsbradge_typed_value_codec.h"

#include <gdextension_interface.h>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 14;

typedef JsBradgeTypedCallResult (*JsBradgeTypedMethodThunk)(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

typedef JsBradgeTypedCallResult (*JsBradgeTypedSignalThunk)(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    uint32_t signal_id,
    const JsBradgeTypedValue *args,
    int arg_count);

typedef JsBradgeTypedCallResult (*JsBradgeTypedConstructorThunk)(JsBradgeTypedHandleStore &store);

typedef JsBradgeTypedCallResult (*JsBradgeTypedUtilityThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeTypedValue *args,
    int arg_count);

struct JsBradgeMethodBindPtrcallHotspot {
  const char *class_name = nullptr;
  const char *member_name = nullptr;
  const char *kind = nullptr;
  uint32_t class_id = 0;
  uint32_t member_id = 0;
  uint32_t argument_count = 0;
  const char *return_kind = nullptr;
  const char *signature_key = nullptr;
  uint32_t return_class_id = 0;
  uint32_t argument_class_ids[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS] = {};
  bool methodbind_resolved = false;
  GDExtensionMethodBindPtr method_bind = nullptr;
  const char *method_bind_name = nullptr;
  uint32_t method_bind_hash = 0;
  const char *getter_name = nullptr;
  uint32_t getter_hash = 0;
  GDExtensionMethodBindPtr getter_method_bind = nullptr;
  const char *setter_name = nullptr;
  uint32_t setter_hash = 0;
  GDExtensionMethodBindPtr setter_method_bind = nullptr;
  const char *resolution_error = nullptr;
  uint64_t dispatch_count = 0;
  bool has_property_index = false;
  int64_t property_index = 0;
  bool variant_call = false;
};

class JsBradgeTypedBindingRegistry {
public:
  void register_constructor(uint32_t class_id, JsBradgeTypedConstructorThunk thunk);
  void register_typed_method(uint32_t class_id, uint32_t method_id, JsBradgeTypedMethodThunk thunk);
  void register_typed_property_getter(uint32_t class_id, uint32_t property_id, JsBradgeTypedMethodThunk thunk);
  void register_typed_property_setter(uint32_t class_id, uint32_t property_id, JsBradgeTypedMethodThunk thunk);
  void register_typed_signal(uint32_t class_id, uint32_t signal_id, JsBradgeTypedSignalThunk thunk);
  void register_utility_function(uint32_t function_id, JsBradgeTypedUtilityThunk thunk);
  void register_methodbind_ptrcall_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot);
  Dictionary get_methodbind_ptrcall_report() const;
  void mark_ptrcall_candidate(const char *member);
  void set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data);
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned = false);
  bool release_object(uint64_t object_handle);
  Object *resolve_object_ptr(uint64_t object_handle, uint32_t expected_class_id = 0);
  JsBradgeTypedCallResult call_constructor(uint32_t class_id);
  JsBradgeTypedCallResult call_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_property_get(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle);
  JsBradgeTypedCallResult call_typed_property_set(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_connect(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_utility_function(
      uint32_t function_id,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_builtin_method(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedValue &base,
      const JsBradgeTypedValue *args,
      int arg_count);

private:
  JsBradgeTypedHandleStore handle_store;
  HashMap<uint64_t, JsBradgeTypedMethodThunk> methods;
  HashMap<uint64_t, JsBradgeTypedMethodThunk> property_getters;
  HashMap<uint64_t, JsBradgeTypedMethodThunk> property_setters;
  HashMap<uint64_t, JsBradgeTypedSignalThunk> signals;
  HashMap<uint32_t, JsBradgeTypedConstructorThunk> constructors;
  HashMap<uint32_t, JsBradgeTypedUtilityThunk> utility_functions;
  HashMap<String, JsBradgeMethodBindPtrcallHotspot> methodbind_ptrcall_hotspots;
  HashMap<uint32_t, String> methodbind_method_hotspots_by_member_id;
  HashMap<uint32_t, String> methodbind_property_hotspots_by_member_id;
  HashMap<String, bool> ptrcall_candidates;
  uint64_t method_ptrcall_dispatch_count = 0;
  uint64_t property_ptrcall_dispatch_count = 0;
  uint64_t method_bind_call_dispatch_count = 0;
  uint64_t ptrcall_dispatch_miss_count = 0;
  bool resolve_methodbind_ptrcall_hotspot(JsBradgeMethodBindPtrcallHotspot &hotspot) const;
  bool try_call_methodbind_ptrcall_method(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count,
      JsBradgeTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_get(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle,
      JsBradgeTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_set(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count,
      JsBradgeTypedCallResult &out_result);
  uint64_t key(uint32_t class_id, uint32_t method_id) const;
  JsBradgeTypedCallResult make_not_bound_error() const;
};

} // namespace godot
