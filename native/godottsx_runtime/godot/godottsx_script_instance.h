#pragma once

#include "godottsx_script.h"
#include "godottsx_script_metadata.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>
#include <memory>
#include <optional>

namespace godot {

class GodotTSXRuntime;
struct GodotTSXNativeAotClassVTable;

enum class GodotTSXLifecycleMethodId : uint32_t {
  READY = 1,
  PROCESS = 2,
  PHYSICS_PROCESS = 3,
  INPUT = 4,
  EXIT_TREE = 5,
  ENTER_TREE = 6,
  NOTIFICATION = 7,
};

class GodotTSXScriptInstance {
public:
  GodotTSXScriptInstance(Object *owner, Ref<GodotTSXScript> &&script);
  ~GodotTSXScriptInstance();

  static GDExtensionScriptInstanceInfo3 *get_script_instance_info();
  static void *create(Object *owner, GodotTSXScript *script);

  void dispatch_typed_lifecycle(GodotTSXLifecycleMethodId method_id, const Variant **args, int arg_count);
  Node *resolve_runtime_node() const;
  Node *resolve_cached_runtime_node() const;
  GodotTSXRuntime *resolve_cached_runtime_fast() const;
  bool set_exported_property(const StringName &name, const Variant &value);
  bool get_exported_property(const StringName &name, Variant *value) const;
  const String &ensure_handle() const;
  const String &optional_handle_or_empty() const;

  // Hot _process / _physics_process / notification_func fields packed into 80 bytes (contiguous slab).
  const GodotTSXNativeAotClassVTable *native_aot_vtable = nullptr;
  mutable GodotTSXRuntime *cached_runtime_ptr = nullptr;
  void *cached_fast_record = nullptr;
  Node *owner_node = nullptr;
  const GodotTSXScriptMetadata &metadata;
  mutable ObjectID runtime_object_id;
  bool is_editor = false;
  bool runtime_record_registered = false;
  bool dispatched_process_in_call = false;
  bool dispatched_physics_process_in_call = false;
  bool native_aot_ready_dispatched = false;
  bool active_in_tree = false;
  bool registered_process_on_runtime = false;
  bool registering_for_notification = false;
  Object *owner = nullptr;
  Ref<GodotTSXScript> script;
  struct ExportValues {
    std::mutex mutex;
    Dictionary values;
  };
  struct ColdData {
    void *cached_owner_record = nullptr;
    void *native_aot_state = nullptr;
    uint64_t owner_instance_id = 0;
    uint32_t owner_typed_class_id = 0;
    double last_call_delta = 0.0;
    bool has_last_call_delta = false;
    mutable bool runtime_missing_reported = false;
    mutable std::optional<String> lazy_handle;
    mutable std::shared_ptr<ExportValues> exported_properties;
    uint8_t ascii_handle_len = 0;
    char ascii_handle[120] = {};
  };
  std::unique_ptr<ColdData> cold;
};

} // namespace godot
