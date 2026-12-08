#pragma once

#include "godottsx_script_metadata.h"
#include "../core/godottsx_build_config.h"

#include <godot_cpp/classes/script_extension.hpp>
#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/typed_array.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <string>
#include <mutex>
#include <unordered_map>

#ifndef JSB_GDCLASS
#define JSB_GDCLASS_IMPL(m_class, m_inherits) GDCLASS(m_class, m_inherits)
#define JSB_GDCLASS(m_class, m_inherits) JSB_GDCLASS_IMPL(m_class, m_inherits)
#endif

namespace godot {

class GodotTSXScript : public ScriptExtension {
  JSB_GDCLASS(GodotTSXScript, ScriptExtension)

public:
  ~GodotTSXScript() override;
  bool _editor_can_reload_from_file() override;
  bool _can_instantiate() const override;
  Ref<Script> _get_base_script() const override;
  StringName _get_global_name() const override;
  bool _inherits_script(const Ref<Script> &script) const override;
  StringName _get_instance_base_type() const override;
  void *_instance_create(Object *for_object) const override;
  void *_placeholder_instance_create(Object *for_object) const override;
  bool _instance_has(Object *object) const override;
  bool _has_source_code() const override;
  String _get_source_code() const override;
  void _set_source_code(const String &code) override;
  Error _reload(bool keep_state) override;
  StringName _get_doc_class_name() const override;
  TypedArray<Dictionary> _get_documentation() const override;
  ScriptLanguage *_get_language() const override;
  bool _has_method(const StringName &method) const override;
  bool _has_static_method(const StringName &method) const override;
  Variant _get_script_method_argument_count(const StringName &method) const override;
  Dictionary _get_method_info(const StringName &method) const override;
  bool _is_tool() const override;
  bool _is_valid() const override;
  bool _is_abstract() const override;
  bool _has_script_signal(const StringName &signal) const override;
  TypedArray<Dictionary> _get_script_signal_list() const override;
  bool _has_property_default_value(const StringName &property) const override;
  Variant _get_property_default_value(const StringName &property) const override;
  void _update_exports() override;
  TypedArray<Dictionary> _get_script_method_list() const override;
  TypedArray<Dictionary> _get_script_property_list() const override;
  int32_t _get_member_line(const StringName &member) const override;
  Dictionary _get_constants() const override;
  TypedArray<StringName> _get_members() const override;
  bool _is_placeholder_fallback_enabled() const override;
  Variant _get_rpc_config() const override;

  void set_source_path(const String &path);
#if GODOTTSX_ENABLE_TEST_PROBES
  void record_frame_notification() { ++frame_notification_dispatches; }
  int64_t get_frame_notification_dispatches() const { return frame_notification_dispatches; }
#endif
  String get_source_path() const;
  const String &get_source_path_ref() const { return source_path; }
  void set_source_code(const String &code);
  void set_protected_metadata(const GodotTSXScriptMetadata &meta);
  bool is_protected_stub_script() const noexcept { return protected_stub; }
#if !GODOTTSX_SHIPPING
  Dictionary export_protected_metadata_dictionary() const;
#endif
  GodotTSXScriptMetadata get_metadata() const;
  const GodotTSXScriptMetadata &get_metadata_ref() const { return metadata; }
  const std::string &get_ascii_handle_prefix() const { return ascii_handle_prefix; }
  bool has_exported_property(const StringName &property) const;
  const GodotTSXScriptExportMetadata *find_export(const StringName &name) const;
  bool copy_export_default(const StringName &name, Variant &value) const;
  const GDExtensionPropertyInfo *borrow_export_list(uint32_t *count);
  void release_export_list(const GDExtensionPropertyInfo *list);
  Dictionary get_source_member_lines() const;
  const Dictionary &get_source_member_lines_ref() const { return source_member_lines; }
  const Dictionary &get_commercial_diagnostic_ref() const { return cached_commercial_diagnostic; }
  const NodePath &get_cached_runtime_node_path() const { return cached_runtime_node_path; }
  bool has_cached_runtime_path() const { return has_cached_runtime_node_path; }
  void cache_runtime_node_path(const NodePath &path) const {
    cached_runtime_node_path = path;
    has_cached_runtime_node_path = true;
  }
  bool is_confirmed_canonical_runtime(uint64_t id) const {
    return id != 0 && confirmed_canonical_runtime_id == id;
  }
  void confirm_canonical_runtime(uint64_t id) const {
    confirmed_canonical_runtime_id = id;
  }
  uint32_t get_cached_owner_typed_class_id(uint64_t sn_key, int8_t *out_is_node = nullptr) const noexcept {
    if (sn_key != 0 && cached_owner_sn_key == sn_key) {
      if (out_is_node != nullptr) {
        *out_is_node = cached_owner_is_node;
      }
      return cached_owner_typed_class_id;
    }
    if (out_is_node != nullptr) {
      *out_is_node = -1;
    }
    return 0;
  }
  void cache_owner_typed_class_id(uint64_t sn_key, uint32_t class_id, int8_t is_node = -1) const noexcept {
    if (sn_key != 0 && class_id != 0) {
      cached_owner_sn_key = sn_key;
      cached_owner_typed_class_id = class_id;
      cached_owner_is_node = is_node;
    }
  }

protected:
  static void _bind_methods();

private:
#if GODOTTSX_ENABLE_TEST_PROBES
  int64_t frame_notification_dispatches = 0;
#endif
  String source_path;
  String source_code;
  GodotTSXScriptMetadata metadata;
  HashMap<StringName, int32_t> export_indices;
  mutable std::mutex export_list_mutex;
  GDExtensionPropertyInfo *current_export_list = nullptr;
  std::unordered_map<const GDExtensionPropertyInfo *, uint32_t> list_borrows;
  void replace_metadata(GodotTSXScriptMetadata updated);
  bool protected_stub = false;
  std::string ascii_handle_prefix;
  Dictionary source_member_lines;
  Dictionary cached_commercial_diagnostic;
  mutable NodePath cached_runtime_node_path;
  mutable bool has_cached_runtime_node_path = false;
  mutable uint64_t confirmed_canonical_runtime_id = 0;
  mutable uint64_t cached_owner_sn_key = 0;
  mutable uint32_t cached_owner_typed_class_id = 0;
  mutable int8_t cached_owner_is_node = -1;

  void collect_source_member_lines();
  void refresh_cached_commercial_diagnostic();
};

} // namespace godot
