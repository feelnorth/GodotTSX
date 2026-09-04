#include "jsbradge_script_instance.h"

#include "jsbradge_runtime.h"
#include "jsbradge_script_language.h"

#include <godot_cpp/classes/engine.hpp>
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

namespace godot {

namespace {

const char *NATIVE_RUNTIME_SELECTION_PATH = "res://addons/jsbradge_runtime/native-runtime-selection.json";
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

Variant::Type variant_type_for_jsbradge_export(const String &type) {
  if (type == "number" || type == "float") {
    return Variant::FLOAT;
  }
  if (type == "int") {
    return Variant::INT;
  }
  if (type == "boolean" || type == "bool") {
    return Variant::BOOL;
  }
  if (type == "string") {
    return Variant::STRING;
  }
  return Variant::NIL;
}

GDExtensionBool set_func(JsBradgeScriptInstance *instance, const StringName *name, const Variant *value) {
  if (instance == nullptr || name == nullptr || value == nullptr) {
    return false;
  }
  return instance->set_exported_property(String(*name), *value);
}

GDExtensionBool get_func(JsBradgeScriptInstance *instance, const StringName *name, Variant *value) {
  if (instance == nullptr || name == nullptr || value == nullptr) {
    return false;
  }
  return instance->get_exported_property(String(*name), value);
}

const GDExtensionPropertyInfo *get_property_list_func(JsBradgeScriptInstance *instance, uint32_t *count) {
  List<PropertyInfo> *properties = memnew(List<PropertyInfo>);
  if (instance != nullptr) {
    for (int64_t index = 0; index < instance->metadata.exports.size(); index += 1) {
      const JsBradgeScriptExportMetadata &export_metadata = instance->metadata.exports[index];
      properties->push_back(PropertyInfo(
          variant_type_for_jsbradge_export(export_metadata.type),
          StringName(export_metadata.name),
          export_metadata.property_hint,
          export_metadata.hint_string,
          export_metadata.usage));
    }
  }
  return internal::create_c_property_list(properties, count);
}

void free_property_list_func(JsBradgeScriptInstance *, const GDExtensionPropertyInfo *property_list, uint32_t) {
  if (property_list != nullptr) {
    internal::free_c_property_list(const_cast<GDExtensionPropertyInfo *>(property_list));
  }
}

GDExtensionBool property_can_revert_func(JsBradgeScriptInstance *, const StringName *) {
  return false;
}

GDExtensionBool property_get_revert_func(JsBradgeScriptInstance *, const StringName *, Variant *) {
  return false;
}

void *get_owner_func(JsBradgeScriptInstance *instance) {
  return instance != nullptr && instance->owner != nullptr ? instance->owner->_owner : nullptr;
}

void get_property_state_func(JsBradgeScriptInstance *, GDExtensionScriptInstancePropertyStateAdd, void *) {}

const GDExtensionMethodInfo *get_method_list_func(JsBradgeScriptInstance *, uint32_t *count) {
  if (count != nullptr) {
    *count = 0;
  }
  return nullptr;
}

void free_method_list_func(JsBradgeScriptInstance *, const GDExtensionMethodInfo *, uint32_t) {}

GDExtensionVariantType get_property_type_func(JsBradgeScriptInstance *, const StringName *, GDExtensionBool *valid) {
  if (valid != nullptr) {
    *valid = false;
  }
  return GDEXTENSION_VARIANT_TYPE_NIL;
}

GDExtensionBool validate_property_func(JsBradgeScriptInstance *, GDExtensionPropertyInfo *) {
  return false;
}

bool has_lifecycle_event(const JsBradgeScriptInstance *instance, const String &event_name) {
  if (instance == nullptr) {
    return false;
  }
  for (int64_t index = 0; index < instance->metadata.lifecycle.size(); index += 1) {
    if (instance->metadata.lifecycle[index] == event_name) {
      return true;
    }
  }
  return false;
}

bool is_commercial_script(const JsBradgeScriptInstance *instance) {
  return instance != nullptr && instance->metadata.owner == "typescript" &&
      !instance->metadata.bundle_manifest_path.is_empty();
}

bool should_dispatch_runtime(const JsBradgeScriptInstance *instance) {
  if (instance == nullptr) {
    return false;
  }
  Engine *engine = Engine::get_singleton();
  if (engine != nullptr && engine->is_editor_hint()) {
    return false;
  }
  return true;
}

void record_script_instance_registration_failure(
    JsBradgeRuntime *runtime,
    const JsBradgeScriptInstance *instance,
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
  diagnostic["sourcePath"] = instance->script.is_valid()
      ? instance->script->get_source_path()
      : String();
  diagnostic["manifestPath"] = instance->metadata.bundle_manifest_path;
  diagnostic["handle"] = instance->handle;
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
}

Dictionary make_manifest_dictionary(const JsBradgeScriptInstance *instance) {
  Dictionary manifest;
  if (instance == nullptr) {
    return manifest;
  }
  manifest["name"] = instance->metadata.class_name;
  manifest["entry"] = "entry.js";
  manifest["manifestPath"] = instance->metadata.bundle_manifest_path;
  manifest["runtimeContract"] = "jsbradge-jsenv-v1";
  manifest["businessLogicOwner"] = instance->metadata.owner;
  return manifest;
}

GDExtensionBool has_method_func(JsBradgeScriptInstance *instance, const StringName *name) {
  if (name == nullptr) {
    return false;
  }
  if (*name == StringName("_input")) {
    return has_lifecycle_event(instance, "input");
  }
  return *name == StringName("_ready") || *name == StringName("_process") ||
      *name == StringName("_physics_process") || *name == StringName("_exit_tree");
}

GDExtensionInt get_method_argument_count_func(JsBradgeScriptInstance *instance, const StringName *name,
    GDExtensionBool *valid) {
  const bool known = has_method_func(instance, name);
  if (valid != nullptr) {
    *valid = known;
  }
  if (!known) {
    return 0;
  }
  if (name != nullptr &&
      (*name == StringName("_process") || *name == StringName("_physics_process") || *name == StringName("_input"))) {
    return 1;
  }
  return 0;
}

Dictionary make_payload(JsBradgeScriptInstance *instance) {
  Dictionary payload;
  if (instance == nullptr) {
    return payload;
  }

  payload["className"] = instance->metadata.class_name;
  payload["manifestPath"] = instance->metadata.bundle_manifest_path;
  payload["owner"] = instance->metadata.owner;
  payload["handle"] = instance->handle;
  payload["sourcePath"] = instance->script.is_valid() ? instance->script->get_source_path() : "";
  payload["sourceMemberLines"] = instance->script.is_valid() ? instance->script->get_source_member_lines() : Dictionary();
  if (Node *node = Object::cast_to<Node>(instance->owner)) {
    if (node->is_inside_tree()) {
      payload["nodePath"] = String(node->get_path());
    }
  }
  return payload;
}

void call_func(JsBradgeScriptInstance *instance, const StringName *name, const Variant **args, GDExtensionInt argument_count, Variant *ret,
    GDExtensionCallError *error) {
  if (instance == nullptr || name == nullptr) {
    if (ret != nullptr) {
      *ret = Variant();
    }
    if (error != nullptr) {
      error->error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
    }
    return;
  }

  if (should_dispatch_runtime(instance) && *name == StringName("_input") && has_lifecycle_event(instance, "input")) {
    instance->dispatch_typed_lifecycle(JsBradgeLifecycleMethodId::INPUT, args, static_cast<int>(argument_count));
    if (ret != nullptr) {
      *ret = Variant();
    }
    if (error != nullptr) {
      error->error = GDEXTENSION_CALL_OK;
    }
    return;
  }

  if (ret != nullptr) {
    *ret = Variant();
  }
  if (error != nullptr) {
    error->error = has_method_func(instance, name) ? GDEXTENSION_CALL_OK : GDEXTENSION_CALL_ERROR_INVALID_METHOD;
  }
}

void notification_func(JsBradgeScriptInstance *instance, int32_t what, GDExtensionBool) {
  if (instance == nullptr) {
    return;
  }
  if (!should_dispatch_runtime(instance)) {
    return;
  }

  if (what == Node::NOTIFICATION_ENTER_TREE &&
      instance->runtime_record_registered &&
      !instance->active_in_tree) {
    if (JsBradgeRuntime *runtime = Object::cast_to<JsBradgeRuntime>(
            instance->resolve_cached_runtime_node())) {
      runtime->register_script_instance();
      instance->active_in_tree = true;
    }
  }

  if (what == Node::NOTIFICATION_READY) {
    JsBradgeRuntime *runtime = Object::cast_to<JsBradgeRuntime>(
        instance->resolve_runtime_node());
    if (runtime == nullptr) {
      return;
    }

    if (!instance->runtime_record_registered) {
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
      const bool should_load_bundle =
          !runtime->is_bundle_manifest_loaded(
              instance->metadata.bundle_manifest_path);
      if (should_load_bundle) {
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
      Dictionary payload = make_payload(instance);
      Dictionary object_ref_result = runtime->register_external_object(instance->handle, instance->owner, instance->metadata.class_name);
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

      Dictionary register_result = runtime->register_ts_instance(payload);
      if (!bool(Variant(register_result.get("ok", false)))) {
        Dictionary cleanup = runtime->unregister_ts_instance(instance->handle);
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
        Dictionary diagnostic;
        diagnostic["className"] = instance->metadata.class_name;
        diagnostic["sourcePath"] = instance->script.is_valid() ? instance->script->get_source_path() : "";
        diagnostic["manifestPath"] = instance->metadata.bundle_manifest_path;
        diagnostic["owner"] = instance->metadata.owner;
        runtime->record_commercial_script_diagnostic(diagnostic);
      }
    }

    if (!instance->active_in_tree) {
      runtime->register_script_instance();
      instance->active_in_tree = true;
    }
    instance->dispatch_typed_lifecycle(JsBradgeLifecycleMethodId::READY, nullptr, 0);
  }
  if (what == Node::NOTIFICATION_PROCESS) {
    Node *node = Object::cast_to<Node>(instance->owner);
    Variant delta = node != nullptr ? Variant(node->get_process_delta_time()) : Variant(0.0);
    const Variant *typed_args[1] = { &delta };
    instance->dispatch_typed_lifecycle(JsBradgeLifecycleMethodId::PROCESS, typed_args, 1);
  }
  if (what == Node::NOTIFICATION_PHYSICS_PROCESS) {
    Node *node = Object::cast_to<Node>(instance->owner);
    Variant delta = node != nullptr ? Variant(node->get_physics_process_delta_time()) : Variant(0.0);
    const Variant *typed_args[1] = { &delta };
    instance->dispatch_typed_lifecycle(JsBradgeLifecycleMethodId::PHYSICS_PROCESS, typed_args, 1);
  }
  if (what == Node::NOTIFICATION_EXIT_TREE) {
    instance->dispatch_typed_lifecycle(JsBradgeLifecycleMethodId::EXIT_TREE, nullptr, 0);
    if (instance->active_in_tree) {
      if (JsBradgeRuntime *runtime = Object::cast_to<JsBradgeRuntime>(
              instance->resolve_cached_runtime_node())) {
        runtime->unregister_script_instance();
      }
      instance->active_in_tree = false;
    }
  }
}

void to_string_func(JsBradgeScriptInstance *, GDExtensionBool *valid, String *out) {
  if (valid != nullptr) {
    *valid = true;
  }
  if (out != nullptr) {
    *out = "JsBradgeScriptInstance";
  }
}

void refcount_incremented_func(JsBradgeScriptInstance *) {}

GDExtensionBool refcount_decremented_func(JsBradgeScriptInstance *) {
  return true;
}

void *get_script_func(JsBradgeScriptInstance *instance) {
  return instance != nullptr && instance->script.is_valid() ? instance->script.ptr()->_owner : nullptr;
}

GDExtensionBool is_placeholder_func(JsBradgeScriptInstance *) {
  return false;
}

void *get_language_func(JsBradgeScriptInstance *) {
  JsBradgeScriptLanguage *language = JsBradgeScriptLanguage::get_singleton();
  return language != nullptr ? language->_owner : nullptr;
}

void free_func(JsBradgeScriptInstance *instance) {
  memdelete(instance);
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
  (GDExtensionScriptInstanceRefCountIncremented)refcount_incremented_func,
  (GDExtensionScriptInstanceRefCountDecremented)refcount_decremented_func,
  (GDExtensionScriptInstanceGetScript)get_script_func,
  (GDExtensionScriptInstanceIsPlaceholder)is_placeholder_func,
  (GDExtensionScriptInstanceSet)set_func,
  (GDExtensionScriptInstanceGet)get_func,
  (GDExtensionScriptInstanceGetLanguage)get_language_func,
  (GDExtensionScriptInstanceFree)free_func,
};

} // namespace

JsBradgeScriptInstance::JsBradgeScriptInstance(Object *owner, Ref<JsBradgeScript> script) :
    owner(owner), script(script), metadata(script.is_valid() ? script->get_metadata() : JsBradgeScriptMetadata()) {
  const String node_name = owner != nullptr ? String(owner->get("name")) : "node";
  const uint64_t owner_id = owner != nullptr ? owner->get_instance_id() : 0;
  handle = (metadata.class_name.is_empty() ? node_name : metadata.class_name) + String("_") + String::num_uint64(owner_id);
  if (Node *node = Object::cast_to<Node>(owner)) {
    Engine *engine = Engine::get_singleton();
    if (engine == nullptr || !engine->is_editor_hint()) {
      node->set_process(metadata.auto_process);
      node->set_physics_process(metadata.auto_process);
    }
  }
  for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
    const JsBradgeScriptExportMetadata &export_metadata = metadata.exports[index];
    exported_properties[export_metadata.name] = export_metadata.default_value;
  }
}

JsBradgeScriptInstance::~JsBradgeScriptInstance() {
  JsBradgeRuntime *runtime = Object::cast_to<JsBradgeRuntime>(
      resolve_cached_runtime_node());
  if (active_in_tree) {
    if (runtime != nullptr) {
      runtime->unregister_script_instance();
    }
    active_in_tree = false;
  }
  if (runtime_record_registered) {
    if (runtime != nullptr) {
      runtime->unregister_ts_instance(handle);
    }
    runtime_record_registered = false;
  }
}

GDExtensionScriptInstanceInfo3 *JsBradgeScriptInstance::get_script_instance_info() {
  return &script_instance_info;
}

void *JsBradgeScriptInstance::create(Object *owner, JsBradgeScript *script) {
  Ref<JsBradgeScript> script_ref(script);
  JsBradgeScriptInstance *instance = memnew(JsBradgeScriptInstance(owner, script_ref));
  GDExtensionScriptInstancePtr script_instance =
      gdextension_interface::script_instance_create3(get_script_instance_info(), instance);
  if (owner != nullptr) {
    gdextension_interface::object_set_script_instance(owner->_owner, script_instance);
  }
  return script_instance;
}

Node *JsBradgeScriptInstance::resolve_runtime_node() const {
  if (Node *runtime = resolve_cached_runtime_node()) {
    return runtime;
  }

  Node *owner_node = Object::cast_to<Node>(owner);
  if (owner_node == nullptr) {
    return nullptr;
  }

  const String paths[] = { metadata.runtime_path, "JsBradgeRuntime", "../JsBradgeRuntime", "/root/Main/JsBradgeRuntime" };
  for (const String &path : paths) {
    if (path.is_empty()) {
      continue;
    }
    Node *runtime = owner_node->get_node_or_null(NodePath(path));
    if (runtime != nullptr) {
      runtime_object_id = runtime->get_instance_id();
      return runtime;
    }
  }

  for (Node *current = owner_node; current != nullptr; current = current->get_parent()) {
    if (current->get_name() == StringName("JsBradgeRuntime")) {
      runtime_object_id = current->get_instance_id();
      return current;
    }
    Node *runtime = current->get_node_or_null(NodePath("JsBradgeRuntime"));
    if (runtime != nullptr) {
      runtime_object_id = runtime->get_instance_id();
      return runtime;
    }
  }

  if (!runtime_missing_reported) {
    UtilityFunctions::push_error("js_script_language_runtime_missing");
    runtime_missing_reported = true;
  }
  return nullptr;
}

Node *JsBradgeScriptInstance::resolve_cached_runtime_node() const {
  if (!runtime_object_id.is_valid()) {
    return nullptr;
  }
  Object *runtime = ObjectDB::get_instance(
      static_cast<uint64_t>(runtime_object_id));
  if (runtime == nullptr) {
    runtime_object_id = ObjectID();
    return nullptr;
  }
  return Object::cast_to<Node>(runtime);
}

void JsBradgeScriptInstance::dispatch_typed_lifecycle(JsBradgeLifecycleMethodId method_id, const Variant **args, int arg_count) {
  if (!runtime_record_registered) {
    return;
  }
  JsBradgeRuntime *runtime = Object::cast_to<JsBradgeRuntime>(
      resolve_cached_runtime_node());
  if (runtime == nullptr) {
    return;
  }
  runtime->call_typed_lifecycle(handle, static_cast<uint32_t>(method_id), args, arg_count);
}

bool JsBradgeScriptInstance::set_exported_property(const String &name, const Variant &value) {
  for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
    if (metadata.exports[index].name == name) {
      exported_properties[name] = value;
      return true;
    }
  }
  return false;
}

bool JsBradgeScriptInstance::get_exported_property(const String &name, Variant *value) const {
  if (value == nullptr) {
    return false;
  }
  for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
    if (metadata.exports[index].name == name) {
      *value = exported_properties.has(name) ? exported_properties[name] : metadata.exports[index].default_value;
      return true;
    }
  }
  return false;
}

} // namespace godot
