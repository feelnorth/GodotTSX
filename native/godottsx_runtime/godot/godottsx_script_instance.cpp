#include "godottsx_script_instance.h"

#include "../core/godottsx_bundle_crypto.h"
#include "../core/godottsx_native_class_registry.h"
#include "godottsx_public_gdextension.h"
#include "godottsx_runtime.h"
#include "godottsx_script_language.h"
#include "godottsx_typed_class_id.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/thread.hpp>
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/classes/window.hpp>
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/classes/wrapped.hpp>
#include <godot_cpp/core/property_info.hpp>
#include <godot_cpp/templates/list.hpp>
#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/utility_functions.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <charconv>
#include <cstring>
#include <new>
#include <vector>

namespace godot {

static Variant serialize_exported_property_for_js(
    GodotTSXRuntime *runtime,
    const String &base_handle,
    const String &prop_name,
    const Variant &value) {
  switch (value.get_type()) {
    case Variant::NIL:
    case Variant::BOOL:
    case Variant::INT:
    case Variant::FLOAT:
    case Variant::STRING:
    case Variant::ARRAY:
    case Variant::DICTIONARY:
      return value;
    case Variant::STRING_NAME:
    case Variant::NODE_PATH:
      return String(value);
    case Variant::VECTOR2: {
      const Vector2 v = value;
      Dictionary d;
      d["__godotExportType"] = "Vector2";
      d["x"] = v.x;
      d["y"] = v.y;
      return d;
    }
    case Variant::VECTOR2I: {
      const Vector2i v = value;
      Dictionary d;
      d["__godotExportType"] = "Vector2i";
      d["x"] = v.x;
      d["y"] = v.y;
      return d;
    }
    case Variant::VECTOR3: {
      const Vector3 v = value;
      Dictionary d;
      d["__godotExportType"] = "Vector3";
      d["x"] = v.x;
      d["y"] = v.y;
      d["z"] = v.z;
      return d;
    }
    case Variant::VECTOR3I: {
      const Vector3i v = value;
      Dictionary d;
      d["__godotExportType"] = "Vector3i";
      d["x"] = v.x;
      d["y"] = v.y;
      d["z"] = v.z;
      return d;
    }
    case Variant::VECTOR4: {
      const Vector4 v = value;
      Dictionary d;
      d["__godotExportType"] = "Vector4";
      d["x"] = v.x;
      d["y"] = v.y;
      d["z"] = v.z;
      d["w"] = v.w;
      return d;
    }
    case Variant::COLOR: {
      const Color c = value;
      Dictionary d;
      d["__godotExportType"] = "Color";
      d["r"] = c.r;
      d["g"] = c.g;
      d["b"] = c.b;
      d["a"] = c.a;
      return d;
    }
    case Variant::RECT2: {
      const Rect2 r = value;
      Dictionary d;
      d["__godotExportType"] = "Rect2";
      d["x"] = r.position.x;
      d["y"] = r.position.y;
      d["width"] = r.size.x;
      d["height"] = r.size.y;
      return d;
    }
    case Variant::RECT2I: {
      const Rect2i r = value;
      Dictionary d;
      d["__godotExportType"] = "Rect2i";
      d["x"] = r.position.x;
      d["y"] = r.position.y;
      d["width"] = r.size.x;
      d["height"] = r.size.y;
      return d;
    }
    case Variant::OBJECT: {
      Object *obj = value;
      if (obj == nullptr || runtime == nullptr) {
        return Variant();
      }
      const String prop_handle = base_handle + String("__prop_") + prop_name;
      Dictionary reg = runtime->register_external_object(prop_handle, obj, obj->get_class());
      if (bool(Variant(reg.get("ok", false))) && reg.has("value")) {
        Dictionary d;
        d["__godotExportType"] = "Object";
        d["objectRef"] = reg["value"];
        return d;
      }
      return Variant();
    }
    default:
      return String(value);
  }
}

namespace script_inst_detail {}
using namespace script_inst_detail;
namespace script_inst_detail {

inline bool sn_raw_eq(const StringName &a, const StringName &b) noexcept {
  return *reinterpret_cast<const uintptr_t *>(a._native_ptr()) ==
      *reinterpret_cast<const uintptr_t *>(b._native_ptr());
}

const GodotTSXScriptMetadata &empty_script_metadata() {
  static const GodotTSXScriptMetadata empty;
  return empty;
}

bool query_cached_is_editor_hint() {
  static const int8_t cached = []() -> int8_t {
    Engine *engine = Engine::get_singleton();
    if (engine == nullptr) return -1;
    return engine->is_editor_hint() ? 1 : 0;
  }();
  if (cached >= 0) {
    return cached != 0;
  }
  Engine *engine = Engine::get_singleton();
  return engine != nullptr && engine->is_editor_hint();
}

#if !GODOTTSX_SHIPPING
const char *NATIVE_RUNTIME_SELECTION_PATH = "res://addons/godottsx_runtime/native-runtime-selection.json";
#endif
const char *NATIVE_RUNTIME_SELECTION_FORWARD_KEYS[] = {
    "commercialSelectable",
    "dependencyStatus",
    "targetEvidenceRequired",
    "targetEvidenceClosed",
    "targetEvidenceGate",
    "targetEvidenceStatus",
    "typedHostMode",
    "runtimeBackend",
};

GDExtensionBool set_func(GodotTSXScriptInstance *instance, const StringName *name, const Variant *value) {
  return instance != nullptr && name != nullptr && value != nullptr && instance->set_exported_property(*name, *value);
}

GDExtensionBool get_func(GodotTSXScriptInstance *instance, const StringName *name, Variant *value) {
  return instance != nullptr && name != nullptr && value != nullptr && instance->get_exported_property(*name, value);
}

const GDExtensionPropertyInfo *get_property_list_func(GodotTSXScriptInstance *instance, uint32_t *count) {
  if (instance != nullptr) return instance->script->borrow_export_list(count);
  if (count != nullptr) *count = 0;
  return nullptr;
}

void free_property_list_func(GodotTSXScriptInstance *instance, const GDExtensionPropertyInfo *list, uint32_t) {
  if (instance != nullptr) instance->script->release_export_list(list);
}

GDExtensionBool property_can_revert_func(GodotTSXScriptInstance *instance, const StringName *name) {
  return instance != nullptr && name != nullptr && instance->script->has_exported_property(*name);
}

GDExtensionBool property_get_revert_func(GodotTSXScriptInstance *instance, const StringName *name, Variant *ret) {
  if (!instance || !name || !ret) return false;
  const auto *entry = instance->script->find_export(*name);
  if (!entry) return false;
  *ret = entry->default_value;
  return true;
}

void *get_owner_func(GodotTSXScriptInstance *instance) {
  return instance != nullptr && instance->owner != nullptr ? instance->owner->_owner : nullptr;
}

void get_property_state_func(GodotTSXScriptInstance *, GDExtensionScriptInstancePropertyStateAdd, void *) {}

const GDExtensionMethodInfo *get_method_list_func(GodotTSXScriptInstance *, uint32_t *count) {
  if (count != nullptr) {
    *count = 0;
  }
  return nullptr;
}

void free_method_list_func(GodotTSXScriptInstance *, const GDExtensionMethodInfo *, uint32_t) {}

GDExtensionVariantType get_property_type_func(GodotTSXScriptInstance *instance, const StringName *name, GDExtensionBool *valid) {
  const auto *entry = instance != nullptr && name != nullptr ? instance->script->find_export(*name) : nullptr;
  if (valid != nullptr) *valid = entry != nullptr;
  return entry != nullptr ? static_cast<GDExtensionVariantType>(entry->variant_type) : GDEXTENSION_VARIANT_TYPE_NIL;
}

GDExtensionBool validate_property_func(GodotTSXScriptInstance *, GDExtensionPropertyInfo *) {
  return false;
}

bool has_lifecycle_event(const GodotTSXScriptInstance *instance, const String &event_name) {
  if (instance == nullptr) {
    return false;
  }
  if (event_name == "input") {
    return instance->metadata.has_input_hook;
  }
  for (int64_t index = 0; index < instance->metadata.lifecycle.size(); index += 1) {
    if (instance->metadata.lifecycle[index] == event_name) {
      return true;
    }
  }
  return false;
}

bool is_commercial_script(const GodotTSXScriptInstance *instance) {
  return instance != nullptr && instance->metadata.is_commercial;
}

bool should_dispatch_runtime(const GodotTSXScriptInstance *instance) {
  return instance != nullptr && !instance->is_editor;
}

void record_script_instance_registration_failure(
    GodotTSXRuntime *runtime,
    const GodotTSXScriptInstance *instance,
    const String &phase,
    const Dictionary &failure,
    const Dictionary &cleanup = Dictionary()) {
  if (runtime == nullptr || instance == nullptr) {
    return;
  }
  Dictionary diagnostic = failure.duplicate(true);
  diagnostic["code"] = "runtime.script_instance.registration_failed";
  diagnostic["severity"] = "error";
  diagnostic["phase"] = phase;
  diagnostic["className"] = instance->metadata.class_name;
  diagnostic[jsb_key_source_path()] = instance->script.is_valid()
      ? instance->script->get_source_path()
      : String();
  diagnostic[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;
  diagnostic["handle"] = instance->ensure_handle();
  if (!cleanup.is_empty()) {
    diagnostic["cleanup"] = cleanup.duplicate(true);
  }
  runtime->record_runtime_diagnostic(diagnostic);
}

Dictionary load_json_dictionary(const String &path) {
  Ref<FileAccess> file = FileAccess::open(path, FileAccess::READ);
  if (!file.is_valid()) {
    return Dictionary();
  }
  Variant parsed = JSON::parse_string(file->get_as_text());
  if (parsed.get_type() != Variant::DICTIONARY) {
    return Dictionary();
  }
  return Dictionary(parsed);
}

void copy_native_runtime_selection_field(const Dictionary &source, Dictionary &target, const String &key) {
  if (source.has(key)) {
    target[key] = source[key];
  }
}

Dictionary load_native_runtime_selection_options() {
#if GODOTTSX_SHIPPING
  return Dictionary();
#else
  Dictionary selection = load_json_dictionary(NATIVE_RUNTIME_SELECTION_PATH);
  Dictionary options;
  if (selection.has("engine")) {
    options["requestedEngine"] = String(selection.get("engine", ""));
  }
  if (selection.has("platform")) {
    options["runtimePlatform"] = String(selection.get("platform", ""));
  }
  for (const char *key : NATIVE_RUNTIME_SELECTION_FORWARD_KEYS) {
    copy_native_runtime_selection_field(selection, options, String(key));
  }
  return options;
#endif
}

Dictionary make_manifest_dictionary(const GodotTSXScriptInstance *instance) {
  Dictionary manifest;
  if (instance == nullptr) {
    return manifest;
  }
  manifest["name"] = instance->metadata.class_name;
  manifest["entry"] = "entry.js";
  manifest[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;
  manifest["runtimeContract"] = JSB_OBF_GD_STR("godottsx-jsenv-v1", 0x59a2b301u);
  manifest["businessLogicOwner"] = instance->metadata.owner;
  return manifest;
}

int32_t find_custom_method_arg_count(const GodotTSXScriptInstance *instance, const StringName &name) {
  if (instance == nullptr || instance->metadata.custom_methods.is_empty()) {
    return -1;
  }
  const String target_name(name);
  if (target_name.is_empty() || target_name[0] == '_') {
    return -1;
  }
  for (int64_t i = 0; i < instance->metadata.custom_methods.size(); i += 1) {
    if (instance->metadata.custom_methods[i].name == target_name) {
      return instance->metadata.custom_methods[i].arg_count;
    }
  }
  return -1;
}

GDExtensionBool has_method_func(GodotTSXScriptInstance *instance, const StringName *name) {
  if (name == nullptr) {
    return false;
  }
  if (const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton()) {
    if (sn_raw_eq(*name, lang->sn_input)) {
      return instance != nullptr && instance->metadata.has_input_hook;
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
    if (sn_raw_eq(*name, lang->sn_process)) {
      return instance != nullptr && instance->metadata.has_process_hook;
    }
    if (sn_raw_eq(*name, lang->sn_physics_process)) {
      return instance != nullptr && instance->metadata.has_physics_process_hook;
    }
    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_exit_tree)) {
      return true;
    }
#else
    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_process) ||
        sn_raw_eq(*name, lang->sn_physics_process) || sn_raw_eq(*name, lang->sn_exit_tree)) {
      return true;
    }
#endif
  } else {
    if (*name == StringName("_input")) {
      return has_lifecycle_event(instance, "input");
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
    if (*name == StringName("_process")) {
      return instance != nullptr && instance->metadata.has_process_hook;
    }
    if (*name == StringName("_physics_process")) {
      return instance != nullptr && instance->metadata.has_physics_process_hook;
    }
    if (*name == StringName("_ready") || *name == StringName("_exit_tree")) {
      return true;
    }
#else
    if (*name == StringName("_ready") || *name == StringName("_process") ||
        *name == StringName("_physics_process") || *name == StringName("_exit_tree")) {
      return true;
    }
#endif
  }
  return find_custom_method_arg_count(instance, *name) >= 0;
}

GDExtensionInt get_method_argument_count_func(GodotTSXScriptInstance *instance, const StringName *name,
    GDExtensionBool *valid) {
  const bool known = has_method_func(instance, name);
  if (valid != nullptr) {
    *valid = known;
  }
  if (!known) {
    return 0;
  }
  if (name != nullptr) {
    if (const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton()) {
      if (sn_raw_eq(*name, lang->sn_process) || sn_raw_eq(*name, lang->sn_physics_process) || sn_raw_eq(*name, lang->sn_input)) {
        return 1;
      }
    } else if (*name == StringName("_process") || *name == StringName("_physics_process") || *name == StringName("_input")) {
      return 1;
    }
    const int32_t custom_argc = find_custom_method_arg_count(instance, *name);
    if (custom_argc >= 0) {
      return custom_argc;
    }
  }
  return 0;
}

Dictionary make_payload(GodotTSXScriptInstance *instance, GodotTSXRuntime *runtime = nullptr) {
  Dictionary payload;
  if (instance == nullptr) {
    return payload;
  }

  const String &handle = instance->ensure_handle();
  payload["className"] = instance->metadata.class_name;
  payload[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;
  payload["owner"] = instance->metadata.owner;
  payload["handle"] = handle;
  payload[jsb_key_source_path()] = instance->script.is_valid() ? instance->script->get_source_path() : "";
  payload["sourceMemberLines"] = instance->script.is_valid() ? instance->script->get_source_member_lines() : Dictionary();
  if (instance->cold->exported_properties) {
    Dictionary snapshot;
    {
      std::lock_guard<std::mutex> lock(instance->cold->exported_properties->mutex);
      snapshot = instance->cold->exported_properties->values.duplicate();
    }
    Dictionary serialized;
    const Array keys = snapshot.keys();
    for (int64_t i = 0; i < keys.size(); i += 1) {
      const String key = String(keys[i]);
      serialized[key] = serialize_exported_property_for_js(
          runtime, handle, key, snapshot[keys[i]]);
    }
    payload["exportedProperties"] = serialized;
  }
  if (Node *node = Object::cast_to<Node>(instance->owner)) {
    if (node->is_inside_tree()) {
      payload["nodePath"] = String(node->get_path());
    }
  }
  return payload;
}

#if defined(_MSC_VER)
#pragma code_seg(".text$zz")
#endif
_NO_INLINE_ void clear_non_nil_variant_cold(Variant *ret) {
  *ret = Variant();
}

_NO_INLINE_ void call_func_slow_cold(GodotTSXScriptInstance *instance, const StringName *name, const Variant **args, GDExtensionInt argument_count, Variant *ret,
    GDExtensionCallError *error) {
  const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton();
  if (lang != nullptr) {
    if (sn_raw_eq(*name, lang->sn_process)) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      const bool ok = instance->metadata.has_process_hook;
      if (ok && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const uint32_t vt = *reinterpret_cast<const uint32_t *>(args[0]->_native_ptr());
        double delta = 0.0;
        bool has_delta = false;
        if (vt == Variant::FLOAT) {
          delta = *reinterpret_cast<const double *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8);
          has_delta = true;
        } else if (vt == Variant::INT) {
          delta = static_cast<double>(*reinterpret_cast<const int64_t *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8));
          has_delta = true;
        }
        if (has_delta) {
          if ((!instance->is_editor || instance->metadata.is_tool) && instance->runtime_record_registered && instance->owner_node != nullptr) {
            if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {
              instance->dispatched_process_in_call = true;
              if (instance->cached_fast_record == nullptr ||
                  !runtime->call_typed_delta_lifecycle_cached_fast(instance->cached_fast_record, 2, delta)) {
                runtime->call_typed_delta_lifecycle_fast(
                    instance->optional_handle_or_empty(),
                    instance->cached_fast_record,
                    2,
                    delta,
                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
                    instance->cold->ascii_handle_len);
              }
            } else {
              instance->cold->last_call_delta = delta;
              instance->cold->has_last_call_delta = true;
            }
          } else {
            instance->cold->last_call_delta = delta;
            instance->cold->has_last_call_delta = true;
          }
        }
      }
#else
      const bool ok = true;
      if (ok && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const uint32_t vt = *reinterpret_cast<const uint32_t *>(args[0]->_native_ptr());
        if (vt == Variant::FLOAT) {
          instance->cold->last_call_delta = *reinterpret_cast<const double *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8);
          instance->cold->has_last_call_delta = true;
        }
      }
#endif
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
        *ret = Variant();
      }
      if (error != nullptr) {
        error->error = ok ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      }
      return;
    }
    if (sn_raw_eq(*name, lang->sn_physics_process)) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      const bool ok = instance->metadata.has_physics_process_hook;
      if (ok && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const uint32_t vt = *reinterpret_cast<const uint32_t *>(args[0]->_native_ptr());
        double delta = 0.0;
        bool has_delta = false;
        if (vt == Variant::FLOAT) {
          delta = *reinterpret_cast<const double *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8);
          has_delta = true;
        } else if (vt == Variant::INT) {
          delta = static_cast<double>(*reinterpret_cast<const int64_t *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8));
          has_delta = true;
        }
        if (has_delta) {
          if ((!instance->is_editor || instance->metadata.is_tool) && instance->runtime_record_registered && instance->owner_node != nullptr) {
            if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {
              instance->dispatched_physics_process_in_call = true;
              if (instance->cached_fast_record == nullptr ||
                  !runtime->call_typed_delta_lifecycle_cached_fast(instance->cached_fast_record, 3, delta)) {
                runtime->call_typed_delta_lifecycle_fast(
                    instance->optional_handle_or_empty(),
                    instance->cached_fast_record,
                    3,
                    delta,
                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
                    instance->cold->ascii_handle_len);
              }
            } else {
              instance->cold->last_call_delta = delta;
              instance->cold->has_last_call_delta = true;
            }
          } else {
            instance->cold->last_call_delta = delta;
            instance->cold->has_last_call_delta = true;
          }
        }
      }
#else
      const bool ok = true;
      if (ok && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const uint32_t vt = *reinterpret_cast<const uint32_t *>(args[0]->_native_ptr());
        if (vt == Variant::FLOAT) {
          instance->cold->last_call_delta = *reinterpret_cast<const double *>(
              static_cast<const uint8_t *>(args[0]->_native_ptr()) + 8);
          instance->cold->has_last_call_delta = true;
        }
      }
#endif
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
        *ret = Variant();
      }
      if (error != nullptr) {
        error->error = ok ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      }
      return;
    }
    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_exit_tree)) {
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
        *ret = Variant();
      }
      if (error != nullptr) {
        error->error = GDEXTENSION_CALL_OK;
      }
      return;
    }
  }

  const bool is_input = lang != nullptr ? sn_raw_eq(*name, lang->sn_input) : (*name == StringName("_input"));
  if (should_dispatch_runtime(instance) && is_input && has_lifecycle_event(instance, "input")) {
    instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::INPUT, args, static_cast<int>(argument_count));
    if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
      *ret = Variant();
    }
    if (error != nullptr) {
      error->error = GDEXTENSION_CALL_OK;
    }
    return;
  }

  if ((!instance->is_editor || instance->metadata.is_tool) &&
      instance->runtime_record_registered &&
      find_custom_method_arg_count(instance, *name) >= 0) {
    if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {
      const String &handle = instance->ensure_handle();
      const String method_str(*name);
      Array js_args;
      for (GDExtensionInt i = 0; i < argument_count; ++i) {
        const Variant arg_val = (args != nullptr && args[i] != nullptr) ? *args[i] : Variant();
        js_args.push_back(serialize_exported_property_for_js(
            runtime,
            handle,
            method_str + String("_arg") + String::num_int64(i),
            arg_val));
      }
      Dictionary payload;
      payload["handle"] = handle;
      payload["method"] = method_str;
      payload["args"] = js_args;
      Dictionary event;
      event["type"] = "godot.behaviour.call_method";
      event["payload"] = payload;
      const Dictionary receipt = runtime->dispatch_behaviour_event(event);
      const Dictionary js_result = receipt.get("jsResult", Dictionary());
      const bool called = receipt.get("ok", false) && js_result.get("status", "") == Variant("called");
      if (ret != nullptr) {
        *ret = called ? js_result.get("value", Variant()) : Variant();
      }
      if (error != nullptr) {
        error->error = called || bool(js_result.get("paused", false)) ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      }
      return;
    }
  }

  if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
    *ret = Variant();
  }
  if (error != nullptr) {
    error->error = has_method_func(instance, name) ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
  }
}

_NO_INLINE_ void call_func_native_aot_cold(
    GodotTSXScriptInstance *instance,
    const GodotTSXScriptLanguage *lang,
    const StringName *name,
    const Variant **args,
    GDExtensionInt argument_count,
    Variant *ret,
    GDExtensionCallError *error) {
  if (godottsx_is_shipping_security_tripped()) {
    if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
    if (error != nullptr) error->error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
    return;
  }
  if (lang != nullptr) {
    if (sn_raw_eq(*name, lang->sn_process)) {
      const bool ok = (instance->native_aot_vtable->on_process != nullptr);
      if (ok && instance->native_aot_ready_dispatched && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const double delta = static_cast<double>(*args[0]);
        instance->dispatched_process_in_call = true;
        instance->native_aot_vtable->on_process(instance->native_aot_state, delta);
      }
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
      if (error != nullptr) error->error = ok ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }
    if (sn_raw_eq(*name, lang->sn_physics_process)) {
      const bool ok = (instance->native_aot_vtable->on_physics_process != nullptr);
      if (ok && instance->native_aot_ready_dispatched && argument_count == 1 && args != nullptr && args[0] != nullptr) {
        const double delta = static_cast<double>(*args[0]);
        instance->dispatched_physics_process_in_call = true;
        instance->native_aot_vtable->on_physics_process(instance->native_aot_state, delta);
      }
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
      if (error != nullptr) error->error = ok ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }
    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_exit_tree)) {
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
      if (error != nullptr) error->error = GDEXTENSION_CALL_OK;
      return;
    }
    if (sn_raw_eq(*name, lang->sn_input) && instance->native_aot_vtable->on_input != nullptr) {
      if (instance->native_aot_ready_dispatched) {
        instance->native_aot_vtable->on_input(
            instance->native_aot_state,
            (argument_count > 0 && args != nullptr) ? args[0] : nullptr);
      }
      if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
      if (error != nullptr) error->error = GDEXTENSION_CALL_OK;
      return;
    }
  }
  if (instance->native_aot_vtable->call_method != nullptr) {
    const uint64_t mhash = godottsx_fnv1a64_string_name(*name);
    if (instance->native_aot_vtable->call_method(
            instance->native_aot_state,
            mhash,
            args,
            static_cast<int>(argument_count),
            ret)) {
      if (error != nullptr) error->error = GDEXTENSION_CALL_OK;
      return;
    }
  }
  if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) clear_non_nil_variant_cold(ret);
  if (error != nullptr) {
    error->error = has_method_func(instance, name) ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
  }
}

_NO_INLINE_ void notification_func_native_aot_cold(
    GodotTSXScriptInstance *instance,
    int32_t what) {
  if (godottsx_is_shipping_security_tripped()) {
    return;
  }
  switch (what) {
    case Node::NOTIFICATION_READY:
      if (!instance->native_aot_ready_dispatched) {
        instance->native_aot_ready_dispatched = true;
        if (instance->native_aot_vtable->on_ready != nullptr) {
          instance->native_aot_vtable->on_ready(instance->native_aot_state);
        }
      }
      return;
    case Node::NOTIFICATION_PROCESS:
      if (instance->dispatched_process_in_call) {
        instance->dispatched_process_in_call = false;
        return;
      }
      if (instance->native_aot_ready_dispatched && instance->native_aot_vtable->on_process != nullptr) {
        const double delta = instance->owner_node != nullptr ? instance->owner_node->get_process_delta_time() : 0.016;
        instance->native_aot_vtable->on_process(instance->native_aot_state, delta);
      }
      return;
    case Node::NOTIFICATION_PHYSICS_PROCESS:
      if (instance->dispatched_physics_process_in_call) {
        instance->dispatched_physics_process_in_call = false;
        return;
      }
      if (instance->native_aot_ready_dispatched && instance->native_aot_vtable->on_physics_process != nullptr) {
        const double delta = instance->owner_node != nullptr ? instance->owner_node->get_physics_process_delta_time() : 0.02;
        instance->native_aot_vtable->on_physics_process(instance->native_aot_state, delta);
      }
      return;
    case Node::NOTIFICATION_EXIT_TREE:
      if (instance->native_aot_ready_dispatched && instance->native_aot_vtable->on_exit_tree != nullptr) {
        instance->native_aot_vtable->on_exit_tree(instance->native_aot_state);
      }
      return;
    default:
      return;
  }
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif

void call_func(GodotTSXScriptInstance *instance, const StringName *name, const Variant **args, GDExtensionInt argument_count, Variant *ret,
    GDExtensionCallError *error) {
  if (instance == nullptr || name == nullptr) [[unlikely]] {
    if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) {
      clear_non_nil_variant_cold(ret);
    }
    if (error != nullptr) {
      error->error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
    }
    return;
  }

  const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (instance->native_aot_vtable == nullptr &&
      argument_count == 1 && args != nullptr && args[0] != nullptr && lang != nullptr) [[likely]] {
    const bool is_proc = sn_raw_eq(*name, lang->sn_process);
    const bool is_phys = !is_proc && sn_raw_eq(*name, lang->sn_physics_process);
    if (is_proc || is_phys) [[likely]] {
      const bool ok = is_proc ? instance->metadata.has_process_hook : instance->metadata.has_physics_process_hook;
      if (ok && (!instance->is_editor || instance->metadata.is_tool) &&
          instance->runtime_record_registered && instance->owner_node != nullptr &&
          static_cast<uint64_t>(instance->runtime_object_id) != 0 &&
          instance->cached_runtime_ptr != nullptr && instance->cached_fast_record != nullptr) [[likely]] {
        const uint8_t *arg_ptr = static_cast<const uint8_t *>(args[0]->_native_ptr());
        if (*reinterpret_cast<const uint32_t *>(arg_ptr) == Variant::FLOAT) [[likely]] {
          const double delta = *reinterpret_cast<const double *>(arg_ptr + 8);
          bool &disp_flag = is_proc ? instance->dispatched_process_in_call : instance->dispatched_physics_process_in_call;
          if (GodotTSXRuntime::try_dispatch_script_instance_delta_fused_fast(
                  instance->cached_runtime_ptr,
                  instance->cached_fast_record,
                  is_proc ? 2u : 3u,
                  delta,
                  disp_flag)) [[likely]] {
            if (ret != nullptr && *reinterpret_cast<const uint32_t *>(ret->_native_ptr()) != 0) [[unlikely]] {
              clear_non_nil_variant_cold(ret);
            }
            if (error != nullptr) error->error = GDEXTENSION_CALL_OK;
            return;
          }
        }
      }
    }
  }
#endif

  if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr) [[unlikely]] {
    call_func_native_aot_cold(instance, lang, name, args, argument_count, ret, error);
    return;
  }

  call_func_slow_cold(instance, name, args, argument_count, ret, error);
}

Node *resolve_runtime_node_impl(const GodotTSXScriptInstance *instance, bool known_inside_tree);

template <bool run_ready>
void register_for_notification(GodotTSXScriptInstance *instance) {
  GodotTSXRuntime *runtime = instance->cached_runtime_ptr;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (!instance->is_editor && runtime == nullptr && instance->owner_node != nullptr) {
    uint64_t single_rt_id = 0;
    GodotTSXRuntime *single_rt = GodotTSXRuntime::try_resolve_single_canonical_runtime(&single_rt_id);
    if (single_rt != nullptr &&
        (instance->metadata.runtime_path.is_empty() ||
         (instance->script.is_valid() && instance->script->is_confirmed_canonical_runtime(single_rt_id)))) {
      instance->runtime_object_id = single_rt_id;
      instance->cached_runtime_ptr = single_rt;
      runtime = single_rt;
    }
  }
#endif
  if (runtime == nullptr) {
    Node *runtime_node = resolve_runtime_node_impl(instance, run_ready);
    runtime = instance->cached_runtime_ptr != nullptr
        ? instance->cached_runtime_ptr
        : Object::cast_to<GodotTSXRuntime>(runtime_node);
    if (runtime == nullptr) {
      return;
    }
    instance->cached_runtime_ptr = runtime;
  }

#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
  if ((!instance->metadata.has_process_hook || !instance->metadata.has_physics_process_hook) &&
      runtime->uses_session_frame_timers()) {
    if (Node *node = instance->owner_node) {
      // Godot enables declared virtual methods before notifying the ScriptInstance.
      if (!instance->metadata.has_process_hook && node->is_processing()) {
        node->set_process(false);
      }
      if (!instance->metadata.has_physics_process_hook && node->is_physics_processing()) {
        node->set_physics_process(false);
      }
    }
  }
#endif
  if (!instance->runtime_record_registered) {
    const bool should_load_bundle =
        !runtime->is_bundle_manifest_loaded(
            instance->metadata.bundle_manifest_path);
    if (should_load_bundle) {
      Dictionary manifest = make_manifest_dictionary(instance);
      Dictionary runtime_options = load_native_runtime_selection_options();
      runtime_options["bundleName"] = instance->metadata.class_name;
      if (runtime_options.has("requestedEngine")) {
        manifest["requestedEngine"] = runtime_options["requestedEngine"];
      }
      if (runtime_options.has("runtimePlatform")) {
        manifest["runtimePlatform"] = runtime_options["runtimePlatform"];
      }
      for (const char *key : NATIVE_RUNTIME_SELECTION_FORWARD_KEYS) {
        copy_native_runtime_selection_field(runtime_options, manifest, String(key));
      }
      runtime->initialize_runtime(runtime_options);
      Dictionary load_result = runtime->load_bundle_manifest(manifest);
      if (!bool(Variant(load_result.get("ok", false)))) {
        record_script_instance_registration_failure(
            runtime,
            instance,
            "bundle-load",
            load_result);
        return;
      }
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (run_ready && !instance->cold->exported_properties && (!instance->is_editor || !instance->metadata.is_tool)) {
      static const String empty_str;
      const String &source_path = instance->script.is_valid()
          ? instance->script->get_source_path_ref() : empty_str;
      const Dictionary *source_lines_ptr = nullptr;
      if (instance->script.is_valid()) {
        const Dictionary &sml = instance->script->get_source_member_lines_ref();
        if (!sml.is_empty()) {
          source_lines_ptr = &sml;
        }
      }
      struct FastReadyCtx {
        GodotTSXRuntime *runtime;
        GodotTSXScriptInstance *instance;
      } ready_ctx{ runtime, instance };
      GodotTSXRuntime::NativeFastRegisterStartCallbacks cbs;
      cbs.ctx = &ready_ctx;
      cbs.on_registered = [](void *raw_ctx, void *fast_rec_ptr) {
        auto *ctx = static_cast<FastReadyCtx *>(raw_ctx);
        if (ctx->instance->cached_fast_record != nullptr) {
          GodotTSXRuntime::release_fast_record_ref(ctx->instance->cached_fast_record);
          ctx->instance->cached_fast_record = nullptr;
        }
        if (fast_rec_ptr != nullptr) {
          GodotTSXRuntime::retain_fast_record_ref(fast_rec_ptr);
          ctx->instance->cached_fast_record = fast_rec_ptr;
        }
        ctx->instance->runtime_record_registered = true;
        if (is_commercial_script(ctx->instance)) {
          if (ctx->instance->script.is_valid()) {
            ctx->runtime->record_commercial_script_diagnostic(
                ctx->instance->script->get_commercial_diagnostic_ref());
          } else {
            Dictionary diagnostic;
            diagnostic["className"] = ctx->instance->metadata.class_name;
            diagnostic[jsb_key_source_path()] = "";
            diagnostic[jsb_key_manifest_path()] = ctx->instance->metadata.bundle_manifest_path;
            diagnostic["owner"] = ctx->instance->metadata.owner;
            ctx->runtime->record_commercial_script_diagnostic(diagnostic);
          }
        }
        if (!ctx->instance->active_in_tree) {
          ctx->runtime->register_script_instance();
          ctx->instance->active_in_tree = true;
        }
      };
      std::unique_ptr<Dictionary> fast_failure;
      const auto fast_status = runtime->register_and_start_native_ts_instance_fast(
          instance->owner,
          instance->cold->owner_instance_id,
          instance->owner_node != nullptr,
          instance->optional_handle_or_empty(),
          instance->metadata.class_name,
          instance->metadata.bundle_manifest_path,
          source_path,
          instance->metadata.owner,
          source_lines_ptr,
          /*plain_source_lines=*/true,
          cbs,
          fast_failure,
          instance->cold->owner_typed_class_id,
          instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
          instance->cold->ascii_handle_len,
          instance->cold->cached_owner_record);
      if (fast_status == GodotTSXRuntime::NativeFastRegisterStartStatus::OK) {
        return;
      }
      if (fast_status == GodotTSXRuntime::NativeFastRegisterStartStatus::OBJECT_REGISTER_FAILED) {
        record_script_instance_registration_failure(
            runtime, instance, "object-register",
            fast_failure != nullptr ? *fast_failure : Dictionary());
        return;
      }
      if (fast_status == GodotTSXRuntime::NativeFastRegisterStartStatus::INSTANCE_REGISTER_FAILED) {
        Dictionary cleanup = runtime->unregister_ts_instance(instance->ensure_handle());
        record_script_instance_registration_failure(
            runtime, instance, "instance-register",
            fast_failure != nullptr ? *fast_failure : Dictionary(), cleanup);
        return;
      }
    }
#endif
    const String &materialized_handle = instance->ensure_handle();
    Dictionary payload = make_payload(instance, runtime);
    Dictionary object_ref_result = runtime->register_external_object(materialized_handle, instance->owner, instance->metadata.class_name);
    if (!bool(Variant(object_ref_result.get("ok", false))) ||
        Variant(object_ref_result.get("value", Dictionary())).get_type() !=
            Variant::DICTIONARY) {
      record_script_instance_registration_failure(
          runtime,
          instance,
          "object-register",
          object_ref_result);
      return;
    }
    payload["object"] = object_ref_result["value"];

    Dictionary register_result;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    const bool registered_ok = runtime->register_native_ts_instance(payload, register_result);
#else
    register_result = runtime->register_ts_instance(payload);
    const bool registered_ok = bool(Variant(register_result.get("ok", false)));
#endif
    if (!registered_ok) {
      Dictionary cleanup = runtime->unregister_ts_instance(materialized_handle);
      record_script_instance_registration_failure(
          runtime,
          instance,
          "instance-register",
          register_result,
          cleanup);
      return;
    }
    instance->runtime_record_registered = true;
    if (is_commercial_script(instance)) {
      if (instance->script.is_valid()) {
        runtime->record_commercial_script_diagnostic(
            instance->script->get_commercial_diagnostic_ref());
      } else {
        Dictionary diagnostic;
        diagnostic["className"] = instance->metadata.class_name;
        diagnostic[jsb_key_source_path()] = "";
        diagnostic[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;
        diagnostic["owner"] = instance->metadata.owner;
        runtime->record_commercial_script_diagnostic(diagnostic);
      }
    }
  }

  if (!run_ready) return;
  if (!instance->active_in_tree) {
    runtime->register_script_instance();
    instance->active_in_tree = true;
  }
  instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::READY, nullptr, 0);
}

void notification_func(GodotTSXScriptInstance *instance, int32_t what, GDExtensionBool) {
  static_assert(Node::NOTIFICATION_ENTER_TREE == 10);
  static_assert(Node::NOTIFICATION_EXIT_TREE == 11);
  static_assert(Node::NOTIFICATION_READY == 13);
  static_assert(Node::NOTIFICATION_PHYSICS_PROCESS == 16);
  static_assert(Node::NOTIFICATION_PROCESS == 17);
  if (what == Node::NOTIFICATION_PROCESS) {
    if (instance != nullptr && instance->dispatched_process_in_call) {
      instance->dispatched_process_in_call = false;
      return;
    }
  } else if (what == Node::NOTIFICATION_PHYSICS_PROCESS) {
    if (instance != nullptr && instance->dispatched_physics_process_in_call) {
      instance->dispatched_physics_process_in_call = false;
      return;
    }
  }
  if (static_cast<uint32_t>(what - Node::NOTIFICATION_ENTER_TREE) >
          static_cast<uint32_t>(Node::NOTIFICATION_PROCESS - Node::NOTIFICATION_ENTER_TREE) ||
      instance == nullptr || (instance->is_editor && !instance->metadata.is_tool)) {
    return;
  }

  if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr) [[unlikely]] {
    notification_func_native_aot_cold(instance, what);
    return;
  }

  switch (what) {
    case Node::NOTIFICATION_PROCESS: {
      if (instance->dispatched_process_in_call) {
        instance->dispatched_process_in_call = false;
        return;
      }
      if (!instance->runtime_record_registered) {
        instance->cold->has_last_call_delta = false;
        return;
      }
      GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast();
      if (runtime == nullptr) {
        instance->cold->has_last_call_delta = false;
        return;
      }
      double delta = 0.0;
      if (instance->cold->has_last_call_delta) {
        delta = instance->cold->last_call_delta;
        instance->cold->has_last_call_delta = false;
      } else if (instance->owner_node != nullptr) {
        delta = instance->owner_node->get_process_delta_time();
      }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      if (instance->cached_fast_record == nullptr ||
          !runtime->call_typed_delta_lifecycle_cached_fast(instance->cached_fast_record, 2, delta)) {
        runtime->call_typed_delta_lifecycle_fast(
            instance->optional_handle_or_empty(),
            instance->cached_fast_record,
            2,
            delta,
            instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
            instance->cold->ascii_handle_len);
      }
#else
      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 2, delta);
#endif
      return;
    }

    case Node::NOTIFICATION_PHYSICS_PROCESS: {
      if (instance->dispatched_physics_process_in_call) {
        instance->dispatched_physics_process_in_call = false;
        return;
      }
      if (!instance->runtime_record_registered) {
        instance->cold->has_last_call_delta = false;
        return;
      }
      GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast();
      if (runtime == nullptr) {
        instance->cold->has_last_call_delta = false;
        return;
      }
      double delta = 0.0;
      if (instance->cold->has_last_call_delta) {
        delta = instance->cold->last_call_delta;
        instance->cold->has_last_call_delta = false;
      } else if (instance->owner_node != nullptr) {
        delta = instance->owner_node->get_physics_process_delta_time();
      }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      if (instance->cached_fast_record == nullptr ||
          !runtime->call_typed_delta_lifecycle_cached_fast(instance->cached_fast_record, 3, delta)) {
        runtime->call_typed_delta_lifecycle_fast(
            instance->optional_handle_or_empty(),
            instance->cached_fast_record,
            3,
            delta,
            instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
            instance->cold->ascii_handle_len);
      }
#else
      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 3, delta);
#endif
      return;
    }

    case Node::NOTIFICATION_ENTER_TREE: {
      if (instance->runtime_record_registered && !instance->active_in_tree) {
        if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {
          runtime->register_script_instance();
          instance->active_in_tree = true;
#if GODOTTSX_RUNTIME_VARIANT_V8
          // 重新挂接同一个脚本实例时恢复定时器调度，不重放 READY。
          instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::ENTER_TREE, nullptr, 0);
#endif
        }
      }
      return;
    }

    case Node::NOTIFICATION_READY:
      register_for_notification<true>(instance);
      return;

    case Node::NOTIFICATION_EXIT_TREE: {
      GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast();
      if (instance->runtime_record_registered) {
        if (runtime != nullptr) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
          if (instance->cached_fast_record == nullptr ||
              !runtime->call_typed_exit_tree_cached_fast(instance->cached_fast_record))
#endif
          {
            runtime->call_typed_lifecycle(
                instance->optional_handle_or_empty(),
                static_cast<uint32_t>(GodotTSXLifecycleMethodId::EXIT_TREE),
                nullptr,
                0,
                instance->cached_fast_record,
                instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,
                instance->cold->ascii_handle_len);
          }
        } else {
          instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::EXIT_TREE, nullptr, 0);
          runtime = instance->resolve_cached_runtime_fast();
        }
      }
      if (instance->active_in_tree) {
        if (runtime != nullptr) {
          runtime->unregister_script_instance();
        }
        instance->registered_process_on_runtime = false;
        instance->active_in_tree = false;
      }
      return;
    }

    default:
      return;
  }
}

// 只在脚本声明了通知方法时选择这张回调表，普通实例仍直接走 notification_func。
void script_notification_func(GodotTSXScriptInstance *instance, int32_t what, GDExtensionBool reversed) {
  if (instance == nullptr || (instance->is_editor && !instance->metadata.is_tool)) return;
  if (!instance->runtime_record_registered && !instance->registering_for_notification) {
    instance->registering_for_notification = true;
    register_for_notification<false>(instance);
    instance->registering_for_notification = false;
  }
  notification_func(instance, what, reversed);
  if (instance->runtime_record_registered) {
    const Variant notification(what);
    const Variant *args[] = { &notification };
    instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::NOTIFICATION, args, 1);
  }
}

void to_string_func(GodotTSXScriptInstance *, GDExtensionBool *valid, String *out) {
  if (valid != nullptr) {
    *valid = true;
  }
  if (out != nullptr) {
    *out = "GodotTSXScriptInstance";
  }
}

GDExtensionBool refcount_decremented_func(GodotTSXScriptInstance *) {
  return true;
}

void *get_script_func(GodotTSXScriptInstance *instance) {
  return instance != nullptr && instance->script.is_valid() ? instance->script.ptr()->_owner : nullptr;
}

GDExtensionBool false_property_fallback_func(GodotTSXScriptInstance *, const StringName *, void *) {
  return false;
}

void *get_language_func(GodotTSXScriptInstance *) {
  GodotTSXScriptLanguage *language = GodotTSXScriptLanguage::get_singleton();
  return language != nullptr ? language->_owner : nullptr;
}

struct ScriptInstanceSlabPool {
  static constexpr size_t kSlotsPerSlab = 256;
  struct Slot {
    alignas(GodotTSXScriptInstance) unsigned char storage[sizeof(GodotTSXScriptInstance)];
  };
  std::mutex mtx;
  std::vector<std::unique_ptr<Slot[]>> slabs;
  std::vector<void *> free_slots;

  void *allocate() {
    std::lock_guard<std::mutex> lock(mtx);
    if (free_slots.empty()) {
      auto slab = std::make_unique<Slot[]>(kSlotsPerSlab);
      Slot *raw = slab.get();
      slabs.push_back(std::move(slab));
      free_slots.reserve(free_slots.size() + kSlotsPerSlab);
      for (size_t i = kSlotsPerSlab; i > 0; --i) {
        free_slots.push_back(&raw[i - 1]);
      }
    }
    void *ptr = free_slots.back();
    free_slots.pop_back();
    return ptr;
  }

  void release(void *ptr) noexcept {
    if (ptr == nullptr) return;
    std::lock_guard<std::mutex> lock(mtx);
    free_slots.push_back(ptr);
  }
};

ScriptInstanceSlabPool &script_instance_slab_pool() {
  static ScriptInstanceSlabPool pool;
  return pool;
}

void free_func(GodotTSXScriptInstance *instance) {
  if (instance == nullptr) return;
  instance->~GodotTSXScriptInstance();
  script_instance_slab_pool().release(instance);
}

GDExtensionScriptInstanceInfo3 script_instance_info = {
  (GDExtensionScriptInstanceSet)set_func,
  (GDExtensionScriptInstanceGet)get_func,
  (GDExtensionScriptInstanceGetPropertyList)get_property_list_func,
  (GDExtensionScriptInstanceFreePropertyList2)free_property_list_func,
  nullptr,
  (GDExtensionScriptInstancePropertyCanRevert)property_can_revert_func,
  (GDExtensionScriptInstancePropertyGetRevert)property_get_revert_func,
  (GDExtensionScriptInstanceGetOwner)get_owner_func,
  (GDExtensionScriptInstanceGetPropertyState)get_property_state_func,
  (GDExtensionScriptInstanceGetMethodList)get_method_list_func,
  (GDExtensionScriptInstanceFreeMethodList2)free_method_list_func,
  (GDExtensionScriptInstanceGetPropertyType)get_property_type_func,
  (GDExtensionScriptInstanceValidateProperty)validate_property_func,
  (GDExtensionScriptInstanceHasMethod)has_method_func,
  (GDExtensionScriptInstanceGetMethodArgumentCount)get_method_argument_count_func,
  (GDExtensionScriptInstanceCall)call_func,
  (GDExtensionScriptInstanceNotification2)notification_func,
  (GDExtensionScriptInstanceToString)to_string_func,
  nullptr,
  (GDExtensionScriptInstanceRefCountDecremented)refcount_decremented_func,
  (GDExtensionScriptInstanceGetScript)get_script_func,
  nullptr,
  (GDExtensionScriptInstanceSet)set_func,
  (GDExtensionScriptInstanceGet)get_func,
  (GDExtensionScriptInstanceGetLanguage)get_language_func,
  (GDExtensionScriptInstanceFree)free_func,
};

GDExtensionScriptInstanceInfo3 script_instance_info_no_exports = {
  nullptr,
  nullptr,
  nullptr,
  nullptr,
  nullptr,
  nullptr,
  nullptr,
  (GDExtensionScriptInstanceGetOwner)get_owner_func,
  (GDExtensionScriptInstanceGetPropertyState)get_property_state_func,
  nullptr,
  nullptr,
  (GDExtensionScriptInstanceGetPropertyType)get_property_type_func,
  nullptr,
  (GDExtensionScriptInstanceHasMethod)has_method_func,
  (GDExtensionScriptInstanceGetMethodArgumentCount)get_method_argument_count_func,
  (GDExtensionScriptInstanceCall)call_func,
  (GDExtensionScriptInstanceNotification2)notification_func,
  (GDExtensionScriptInstanceToString)to_string_func,
  nullptr,
  (GDExtensionScriptInstanceRefCountDecremented)refcount_decremented_func,
  (GDExtensionScriptInstanceGetScript)get_script_func,
  nullptr,
  (GDExtensionScriptInstanceSet)false_property_fallback_func,
  (GDExtensionScriptInstanceGet)false_property_fallback_func,
  (GDExtensionScriptInstanceGetLanguage)get_language_func,
  (GDExtensionScriptInstanceFree)free_func,
};

} // namespace script_inst_detail

GodotTSXScriptInstance::GodotTSXScriptInstance(Object *owner, Ref<GodotTSXScript> &&p_script) :
    owner_node(nullptr),
    metadata(p_script.is_valid() ? p_script->get_metadata_ref() : empty_script_metadata()),
    owner(owner),
    script(std::move(p_script)),
    cold(std::make_unique<ColdData>()) {
  is_editor = query_cached_is_editor_hint();
  cold->owner_instance_id = (owner != nullptr && owner->_owner != nullptr)
      ? gdextension_interface::object_get_instance_id(owner->_owner)
      : (owner != nullptr ? owner->get_instance_id() : 0);
  int8_t cached_is_node = -1;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (!is_editor && owner != nullptr && owner->_owner != nullptr) {
    alignas(StringName) unsigned char raw_class_name[sizeof(StringName)];
    if (godottsx_public_object_get_class_name(owner->_owner, raw_class_name)) {
      StringName &owner_cls_sn = *reinterpret_cast<StringName *>(raw_class_name);
      const uint64_t sn_key =
          static_cast<uint64_t>(*reinterpret_cast<const uintptr_t *>(owner_cls_sn._native_ptr()));
      owner_cls_sn.~StringName();
      if (script.is_valid()) {
        cold->owner_typed_class_id = script->get_cached_owner_typed_class_id(sn_key, &cached_is_node);
      }
      if (cold->owner_typed_class_id == 0) {
        cold->owner_typed_class_id = godottsx_typed_class_id_for_object(owner);
        Node *casted_node = Object::cast_to<Node>(owner);
        owner_node = casted_node;
        if (casted_node == nullptr) {
          cached_is_node = 0;
        } else if (static_cast<Object *>(casted_node) == owner) {
          cached_is_node = 1;
        }
        if (cold->owner_typed_class_id != 0 && script.is_valid()) {
          script->cache_owner_typed_class_id(sn_key, cold->owner_typed_class_id, cached_is_node);
        }
      } else if (cached_is_node == 1) {
        owner_node = static_cast<Node *>(owner);
      } else if (cached_is_node == 0) {
        owner_node = nullptr;
      } else {
        owner_node = Object::cast_to<Node>(owner);
      }
    } else {
      cold->owner_typed_class_id = godottsx_typed_class_id_for_object(owner);
      owner_node = Object::cast_to<Node>(owner);
    }
  } else {
    owner_node = Object::cast_to<Node>(owner);
  }
#else
  (void)cached_is_node;
  owner_node = Object::cast_to<Node>(owner);
#endif
  bool fast_handle_built = false;
  if (script.is_valid()) {
    const std::string &prefix = script->get_ascii_handle_prefix();
    if (!prefix.empty() && prefix.size() <= 97) {
      char handle_buf[128];
      std::memcpy(handle_buf, prefix.data(), prefix.size());
      const auto id_conv = std::to_chars(
          handle_buf + prefix.size(), handle_buf + sizeof(handle_buf) - 1, cold->owner_instance_id);
      const int64_t total_len = static_cast<int64_t>(id_conv.ptr - handle_buf);
      handle_buf[total_len] = '\0';
      if (total_len > 0 && total_len < static_cast<int64_t>(sizeof(cold->ascii_handle))) {
        std::memcpy(cold->ascii_handle, handle_buf, static_cast<size_t>(total_len) + 1u);
        cold->ascii_handle_len = static_cast<uint8_t>(total_len);
      } else {
        cold->lazy_handle.emplace();
        gdextension_interface::string_new_with_latin1_chars_and_len(
            cold->lazy_handle->_native_ptr(), handle_buf, total_len);
      }
      fast_handle_built = true;
    }
  }
  if (!fast_handle_built) {
    char id_buf[24];
    id_buf[0] = '_';
    const auto id_conv = std::to_chars(id_buf + 1, id_buf + sizeof(id_buf) - 1, cold->owner_instance_id);
    const int64_t suffix_len = static_cast<int64_t>(id_conv.ptr - id_buf);
    id_buf[suffix_len] = '\0';
    const String suffix = String::utf8(id_buf, suffix_len);
    if (!metadata.class_name.is_empty()) {
      cold->lazy_handle.emplace(metadata.class_name + suffix);
    } else {
      const String node_name = owner != nullptr ? String(owner->get("name")) : "node";
      cold->lazy_handle.emplace(node_name + suffix);
    }
  }
  if ((!is_editor || metadata.is_tool) && !metadata.class_name.is_empty()) {
    const uint64_t cls_hash = godottsx_fnv1a64_string(metadata.class_name);
    const GodotTSXNativeAotClassVTable *vt = godottsx_resolve_active_native_aot_gdclass(cls_hash);
    if (vt != nullptr && vt->create_instance != nullptr) {
      native_aot_vtable = vt;
      native_aot_state = vt->create_instance(owner);
    }
  }
  if (Node *node = owner_node) {
    if (!is_editor || metadata.is_tool) {
      if (native_aot_vtable != nullptr && native_aot_state != nullptr) {
        node->set_process(native_aot_vtable->on_process != nullptr);
        node->set_physics_process(native_aot_vtable->on_physics_process != nullptr);
      } else {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
        if (metadata.has_process_hook) {
          node->set_process(true);
        }
        if (metadata.has_physics_process_hook) {
          node->set_physics_process(true);
        }
#else
        node->set_process(metadata.auto_process);
        node->set_physics_process(metadata.auto_process);
#endif
      }
    }
  }
  if (!metadata.exports.is_empty()) {
    cold->exported_properties = std::make_shared<ExportValues>();
    for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
      const GodotTSXScriptExportMetadata &export_metadata = metadata.exports[index];
      cold->exported_properties->values[StringName(export_metadata.name)] = export_metadata.default_value;
      if (native_aot_vtable != nullptr &&
          native_aot_state != nullptr &&
          native_aot_vtable->set_property != nullptr &&
          export_metadata.default_value.get_type() != Variant::NIL) {
        native_aot_vtable->set_property(
            native_aot_state,
            godottsx_fnv1a64_string(export_metadata.name),
            export_metadata.default_value);
      }
    }
  }
}

GodotTSXScriptInstance::~GodotTSXScriptInstance() {
  if (native_aot_vtable != nullptr && native_aot_state != nullptr) {
    if (native_aot_vtable->destroy_instance != nullptr) {
      native_aot_vtable->destroy_instance(native_aot_state);
    }
    native_aot_state = nullptr;
    native_aot_vtable = nullptr;
  }
  GodotTSXRuntime *runtime = resolve_cached_runtime_fast();
  if (active_in_tree) {
    if (runtime != nullptr) {
      runtime->unregister_script_instance();
    }
    registered_process_on_runtime = false;
    active_in_tree = false;
  }
  if (runtime_record_registered) {
    if (runtime != nullptr) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      runtime->unregister_native_ts_instance(
          optional_handle_or_empty(),
          cached_fast_record,
          cold->ascii_handle_len != 0 ? cold->ascii_handle : nullptr,
          cold->ascii_handle_len);
#else
      runtime->unregister_ts_instance(ensure_handle());
#endif
    }
    runtime_record_registered = false;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (cached_fast_record != nullptr) {
    GodotTSXRuntime::release_fast_record_ref(cached_fast_record);
    cached_fast_record = nullptr;
  }
#endif
}

GDExtensionScriptInstanceInfo3 *GodotTSXScriptInstance::get_script_instance_info() {
  return &script_instance_info;
}

void *GodotTSXScriptInstance::create(Object *owner, GodotTSXScript *script) {
  Ref<GodotTSXScript> script_ref(script);
  void *slot = script_instance_slab_pool().allocate();
  GodotTSXScriptInstance *instance = new (slot) GodotTSXScriptInstance(owner, std::move(script_ref));
  static const auto with_notifications = [](GDExtensionScriptInstanceInfo3 info) {
    info.notification_func = (GDExtensionScriptInstanceNotification2)script_notification_func;
    return info;
  };
  static const auto notification_info = with_notifications(script_instance_info);
  static const auto notification_info_no_exports = with_notifications(script_instance_info_no_exports);
  const bool receives_notifications = instance->metadata.lifecycle.has("notification");
  const bool mutable_schema = !script->is_protected_stub_script();
  const auto *info = (instance->cold->exported_properties || mutable_schema)
      ? (receives_notifications ? &notification_info : &script_instance_info)
      : (receives_notifications ? &notification_info_no_exports : &script_instance_info_no_exports);
  GDExtensionScriptInstancePtr script_instance = gdextension_interface::script_instance_create3(info, instance);
  if (owner != nullptr) {
    gdextension_interface::object_set_script_instance(owner->_owner, script_instance);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (!instance->is_editor && instance->owner_node != nullptr && instance->cold->owner_typed_class_id != 0) {
      uint64_t single_rt_id = 0;
      GodotTSXRuntime *single_rt = GodotTSXRuntime::try_resolve_single_canonical_runtime(&single_rt_id);
      if (single_rt != nullptr &&
          (*reinterpret_cast<const uintptr_t *>(instance->metadata.runtime_path._native_ptr()) == 0 ||
           instance->metadata.runtime_path.is_empty() ||
           (instance->script.is_valid() && instance->script->is_confirmed_canonical_runtime(single_rt_id))) &&
          single_rt->is_bundle_manifest_loaded(instance->metadata.bundle_manifest_path)) {
        instance->runtime_object_id = single_rt_id;
        instance->cached_runtime_ptr = single_rt;
        instance->cold->cached_owner_record =
            single_rt->try_prebind_borrowed_node_owner_fast(owner, instance->cold->owner_typed_class_id);
      }
    }
#endif
  }
  return script_instance;
}

namespace script_inst_detail {
Node *resolve_runtime_node_impl(const GodotTSXScriptInstance *instance, bool known_inside_tree) {
  if (instance == nullptr) {
    return nullptr;
  }
  if (Node *runtime = instance->resolve_cached_runtime_node()) {
    return runtime;
  }

  Node *node_owner = instance->owner_node != nullptr ? instance->owner_node : Object::cast_to<Node>(instance->owner);
  if (node_owner == nullptr) {
    return nullptr;
  }

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  uint64_t single_rt_id = 0;
  GodotTSXRuntime *single_rt = (known_inside_tree || node_owner->is_inside_tree())
      ? GodotTSXRuntime::try_resolve_single_canonical_runtime(&single_rt_id)
      : nullptr;
  if (single_rt != nullptr &&
      (instance->metadata.runtime_path.is_empty() ||
          (instance->script.is_valid() && instance->script->is_confirmed_canonical_runtime(single_rt_id)))) {
    instance->runtime_object_id = single_rt_id;
    instance->cached_runtime_ptr = single_rt;
    return single_rt;
  }
#endif

  const auto cache_found = [instance
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
                               , single_rt, single_rt_id
#endif
  ](Node *found, bool from_canonical_root = false) -> Node * {
    instance->runtime_object_id = found->get_instance_id();
    GodotTSXRuntime *found_rt = Object::cast_to<GodotTSXRuntime>(found);
    instance->cached_runtime_ptr = found_rt;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (from_canonical_root && found_rt != nullptr) {
      GodotTSXRuntime::note_confirmed_at_canonical_main_path(found_rt);
      uint64_t confirmed_id = 0;
      if (GodotTSXRuntime::try_resolve_single_canonical_runtime(&confirmed_id) == found_rt &&
          instance->script.is_valid()) {
        instance->script->confirm_canonical_runtime(confirmed_id);
      }
    } else if (single_rt != nullptr && found == single_rt && instance->script.is_valid()) {
      instance->script->confirm_canonical_runtime(single_rt_id);
    }
#else
    (void)from_canonical_root;
#endif
    return found;
  };

  const auto find_runtime_node = [&](const NodePath &path) -> Node * {
    if (path.is_absolute() && !node_owner->is_inside_tree()) {
      SceneTree *tree = Object::cast_to<SceneTree>(Engine::get_singleton()->get_main_loop());
      Window *root = tree != nullptr ? tree->get_root() : nullptr;
      return root != nullptr && root->is_inside_tree() ? root->get_node_or_null(path) : nullptr;
    }
    return node_owner->get_node_or_null(path);
  };

  if (instance->script.is_valid() && instance->script->has_cached_runtime_path()) {
    Node *runtime = find_runtime_node(instance->script->get_cached_runtime_node_path());
    if (runtime != nullptr) {
      return cache_found(runtime);
    }
  }

#if GODOTTSX_SHIPPING
  const bool tried_parent_rel = instance->metadata.runtime_path == "../GdNativeCoreNode";
#else
  const bool tried_parent_rel = instance->metadata.runtime_path == "../GodotTSXRuntime";
#endif
  if (!instance->metadata.runtime_path.is_empty()) {
    const GodotTSXScriptLanguage *lang_for_rel = GodotTSXScriptLanguage::get_singleton();
    const NodePath np = (tried_parent_rel && lang_for_rel != nullptr)
        ? lang_for_rel->np_runtime_parent
        : NodePath(instance->metadata.runtime_path);
    Node *runtime = find_runtime_node(np);
    if (runtime != nullptr) {
      if (instance->script.is_valid()) {
        instance->script->cache_runtime_node_path(np);
      }
      return cache_found(runtime);
    }
  }

  const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton();
  if (instance->is_editor && instance->metadata.is_tool) {
#if GODOTTSX_SHIPPING
    const NodePath editor_np = lang != nullptr ? lang->np_editor_runtime_root : NodePath("/root/GdNativeEditorCore");
#else
    const NodePath editor_np = lang != nullptr ? lang->np_editor_runtime_root : NodePath("/root/GodotTSXEditorRuntime");
#endif
    if (Node *editor_rt = find_runtime_node(editor_np)) {
      return cache_found(editor_rt, false);
    }
  }
  if (lang != nullptr) {
    const NodePath *fallback_paths[] = {
        &lang->np_runtime_child,
        tried_parent_rel ? nullptr : &lang->np_runtime_parent,
        &lang->np_runtime_autoload,
        &lang->np_runtime_root };
    for (const NodePath *np : fallback_paths) {
      if (np == nullptr) continue;
      Node *runtime = find_runtime_node(*np);
      if (runtime != nullptr) {
        const bool is_root_np = (np == &lang->np_runtime_root);
        if (is_root_np && instance->script.is_valid()) {
          instance->script->cache_runtime_node_path(*np);
        }
        return cache_found(runtime, is_root_np);
      }
    }
  } else {
#if GODOTTSX_SHIPPING
    const String paths[] = { "GdNativeCoreNode", "../GdNativeCoreNode", "/root/Main/GdNativeCoreNode" };
    for (const String &path : paths) {
      Node *runtime = find_runtime_node(NodePath(path));
      if (runtime != nullptr) {
        return cache_found(runtime, path == "/root/Main/GdNativeCoreNode");
      }
    }
#else
    const String paths[] = { "GodotTSXRuntime", "../GodotTSXRuntime", "/root/Main/GodotTSXRuntime" };
    for (const String &path : paths) {
      Node *runtime = find_runtime_node(NodePath(path));
      if (runtime != nullptr) {
        return cache_found(runtime, path == "/root/Main/GodotTSXRuntime");
      }
    }
#endif
  }

  for (Node *current = node_owner; current != nullptr; current = current->get_parent()) {
    const bool matches_name = lang != nullptr
        ? (current->get_name() == lang->sn_runtime_node_name)
#if GODOTTSX_SHIPPING
        : (current->get_name() == StringName("GdNativeCoreNode"));
#else
        : (current->get_name() == StringName("GodotTSXRuntime"));
#endif
    if (matches_name) {
      return cache_found(current);
    }
    Node *runtime = current->get_node_or_null(
#if GODOTTSX_SHIPPING
        lang != nullptr ? lang->np_runtime_child : NodePath("GdNativeCoreNode"));
#else
        lang != nullptr ? lang->np_runtime_child : NodePath("GodotTSXRuntime"));
#endif
    if (runtime != nullptr) {
      return cache_found(runtime);
    }
  }

  // 语言层默认托管 V8 运行时：
  // 当业务场景树中未放置显式 GodotTSXRuntime 节点时，直接复用 ScriptLanguageExtension 全局常驻实例，
  // 支持任意新场景零节点直接运行与跨场景切换不掉状态。
  if (!instance->is_editor &&
      (instance->metadata.runtime_path.is_empty() ||
#if GODOTTSX_SHIPPING
       instance->metadata.runtime_path == "../GdNativeCoreNode" ||
       instance->metadata.runtime_path == "GdNativeCoreNode" ||
       instance->metadata.runtime_path == "/root/GdNativeCoreNode"
#else
       instance->metadata.runtime_path == "../GodotTSXRuntime" ||
       instance->metadata.runtime_path == "GodotTSXRuntime" ||
       instance->metadata.runtime_path == "/root/GodotTSXRuntime"
#endif
      )) {
    if (GodotTSXScriptLanguage *mut_lang = GodotTSXScriptLanguage::get_singleton()) {
      if (GodotTSXRuntime *lang_rt = mut_lang->get_or_create_default_runtime()) {
        return cache_found(lang_rt, true);
      }
    }
  }

  if (!instance->cold->runtime_missing_reported) {
    UtilityFunctions::push_error("js_script_language_runtime_missing");
    instance->cold->runtime_missing_reported = true;
  }
  return nullptr;
}
} // namespace script_inst_detail

Node *GodotTSXScriptInstance::resolve_runtime_node() const {
  return resolve_runtime_node_impl(this, /*known_inside_tree=*/false);
}

Node *GodotTSXScriptInstance::resolve_cached_runtime_node() const {
  if (GodotTSXRuntime *rt = resolve_cached_runtime_fast()) {
    return rt;
  }
  if (!runtime_object_id.is_valid()) {
    return nullptr;
  }
  Object *runtime = ObjectDB::get_instance(
      static_cast<uint64_t>(runtime_object_id));
  if (runtime == nullptr) {
    runtime_object_id = ObjectID();
    cached_runtime_ptr = nullptr;
    return nullptr;
  }
  cached_runtime_ptr = Object::cast_to<GodotTSXRuntime>(runtime);
  return Object::cast_to<Node>(runtime);
}

GodotTSXRuntime *GodotTSXScriptInstance::resolve_cached_runtime_fast() const {
  const uint64_t raw_id = static_cast<uint64_t>(runtime_object_id);
  if (raw_id == 0 || cached_runtime_ptr == nullptr) {
    return nullptr;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (GodotTSXRuntime::is_live_runtime_ptr(cached_runtime_ptr)) {
    return cached_runtime_ptr;
  }
#endif
  if (::godot::gdextension_interface::object_get_instance_from_id(raw_id) != cached_runtime_ptr->_owner) {
    runtime_object_id = ObjectID();
    cached_runtime_ptr = nullptr;
    return nullptr;
  }
  return cached_runtime_ptr;
}

const String &GodotTSXScriptInstance::optional_handle_or_empty() const {
  if (cold->lazy_handle.has_value()) {
    return *cold->lazy_handle;
  }
  static const String *g_empty_handle = nullptr;
  if (g_empty_handle != nullptr) {
    return *g_empty_handle;
  }
  static const String s_empty;
  g_empty_handle = &s_empty;
  return s_empty;
}

const String &GodotTSXScriptInstance::ensure_handle() const {
  if (!cold->lazy_handle.has_value()) {
    cold->lazy_handle.emplace();
    if (cold->ascii_handle_len != 0) {
      gdextension_interface::string_new_with_latin1_chars_and_len(
          cold->lazy_handle->_native_ptr(), cold->ascii_handle, static_cast<int64_t>(cold->ascii_handle_len));
    }
  }
  return *cold->lazy_handle;
}

void GodotTSXScriptInstance::dispatch_typed_lifecycle(GodotTSXLifecycleMethodId method_id, const Variant **args, int arg_count) {
  if (!runtime_record_registered) {
    return;
  }
  GodotTSXRuntime *runtime = resolve_cached_runtime_fast();
  if (runtime == nullptr) {
    runtime = Object::cast_to<GodotTSXRuntime>(resolve_cached_runtime_node());
    if (runtime == nullptr) {
      return;
    }
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (method_id == GodotTSXLifecycleMethodId::NOTIFICATION && arg_count == 1 && script.is_valid()) {
    const int64_t what = *args[0];
    if (what == Node::NOTIFICATION_PROCESS || what == Node::NOTIFICATION_PHYSICS_PROCESS) script->record_frame_notification();
  }
#endif
  runtime->call_typed_lifecycle(
      optional_handle_or_empty(),
      static_cast<uint32_t>(method_id),
      args,
      arg_count,
      cached_fast_record,
      cold->ascii_handle_len != 0 ? cold->ascii_handle : nullptr,
      cold->ascii_handle_len);
}

bool GodotTSXScriptInstance::set_exported_property(const StringName &name, const Variant &value) {
  const auto *entry = script->find_export(name);
  if (!entry) return false;
  if (!cold->exported_properties) std::atomic_store(&cold->exported_properties, std::make_shared<ExportValues>());
  {
    std::lock_guard<std::mutex> lock(cold->exported_properties->mutex);
    cold->exported_properties->values[name] = value;
  }
  if (native_aot_vtable && native_aot_state && native_aot_vtable->set_property) {
    native_aot_vtable->set_property(native_aot_state, godottsx_fnv1a64_string(entry->name), value);
    return true;
  }
  if (runtime_record_registered) {
    if (GodotTSXRuntime *runtime = resolve_cached_runtime_fast()) {
      const String &handle = ensure_handle();
      Dictionary payload;
      payload["handle"] = handle;
      payload["name"] = entry->name;
      payload["value"] = serialize_exported_property_for_js(runtime, handle, entry->name, value);
      Dictionary event;
      event["type"] = "godot.behaviour.property_changed";
      event["payload"] = payload;
      runtime->dispatch_behaviour_event(event);
    }
  }
  return true;
}

bool GodotTSXScriptInstance::get_exported_property(const StringName &name, Variant *value) const {
  if (!value) return false;
  if (!Thread::is_main_thread()) {
    if (!script->copy_export_default(name, *value)) return false;
    const auto cache = std::atomic_load(&cold->exported_properties);
    if (cache) {
      std::lock_guard<std::mutex> lock(cache->mutex);
      *value = cache->values.get(name, *value);
    }
    return true;
  }
  const auto *entry = script->find_export(name);
  if (!entry) return false;
  if (native_aot_vtable && native_aot_state && native_aot_vtable->get_property &&
      native_aot_vtable->get_property(native_aot_state, godottsx_fnv1a64_string(entry->name), value)) {
    if (entry->variant_type != Variant::NIL && value->get_type() != Variant::NIL &&
        value->get_type() != entry->variant_type) {
      *value = UtilityFunctions::type_convert(*value, entry->variant_type);
    }
    return true;
  }
  auto cache = cold->exported_properties;
  *value = entry->default_value;
  const auto type = entry->variant_type;
  const StringName field = name;
  if (runtime_record_registered) {
    if (GodotTSXRuntime *runtime = resolve_cached_runtime_fast()) {
      if (!cache) {
        // 热重载可增加第一个导出字段。进入 JS 前发布缓存，重入读取共享同一份。
        cache = std::make_shared<ExportValues>();
        std::atomic_store(&cold->exported_properties, cache);
      }
      if (runtime->read_exported_field(ensure_handle(), field, type, *value)) {
        std::lock_guard<std::mutex> lock(cache->mutex);
        cache->values[field] = *value;
        return true;
      }
    }
  }
  if (cache) {
    std::lock_guard<std::mutex> lock(cache->mutex);
    *value = cache->values.get(field, *value);
  }
  return true;
}

} // namespace godot
