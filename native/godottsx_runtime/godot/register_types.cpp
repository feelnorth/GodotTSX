#include "register_types.h"

#include "../core/godottsx_bundle_crypto.h"
#include "godottsx_runtime.h"
#include "godottsx_script.h"
#include "godottsx_script_language.h"
#include "godottsx_script_resource_loader.h"
#include "godottsx_script_resource_saver.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/resource_saver.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>
#include "godottsx_public_gdextension.h"
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/typed_array.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdio>
#include <cstdlib>
#if defined(_WIN32) && defined(_MSC_VER)
#include <intrin.h>
#pragma intrinsic(_ReturnAddress)
#endif

using namespace godot;

static Ref<GodotTSXScriptResourceLoader> godottsx_script_resource_loader;
static Ref<GodotTSXScriptResourceSaver> godottsx_script_resource_saver;

namespace {
#if GODOTTSX_PUBLIC_GDEXTENSION
void (*sdk_deinitialize)(void *, GDExtensionInitializationLevel) = nullptr;
void public_deinitialize(void *userdata, GDExtensionInitializationLevel level) {
  sdk_deinitialize(userdata, level);
  if (level == GDEXTENSION_INITIALIZATION_SCENE) {
    if (!godottsx_public_shutdown_bindings()) {
      ERR_PRINT("JSB_PUBLIC_BINDINGS_NOT_CLOSED: active Runtime at extension shutdown");
      return;
    }
    godottsx_public_shutdown_methods();
  }
}
#endif
void godottsx_register_trace(const char *message) {
#if GODOTTSX_SHIPPING
  (void)message;
#else
  const char *enabled = std::getenv("GODOTTSX_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[godottsx-register-trace] %s\n", message);
  std::fflush(stderr);
#endif
}

void godottsx_register_trace_level(const char *message, ModuleInitializationLevel level) {
#if GODOTTSX_SHIPPING
  (void)message;
  (void)level;
#else
  const char *enabled = std::getenv("GODOTTSX_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[godottsx-register-trace] %s level=%d scene=%d\n", message, int(level), int(MODULE_INITIALIZATION_LEVEL_SCENE));
  std::fflush(stderr);
#endif
}

Dictionary get_script_language_debug_snapshot_bridge() {
  Dictionary snapshot;
  GodotTSXScriptLanguage *language = GodotTSXScriptLanguage::get_singleton();
  if (language == nullptr) {
    return snapshot;
  }

  snapshot["error"] = language->_debug_get_error();
  snapshot["stackLevelCount"] = int64_t(language->_debug_get_stack_level_count());
  snapshot["selectedFrameIndex"] = int64_t(0);
  TypedArray<Dictionary> stack_info = language->_debug_get_current_stack_info();
  snapshot["currentStackInfo"] = stack_info;
  if (!stack_info.is_empty() && Variant(stack_info[0]).get_type() == Variant::DICTIONARY) {
    Dictionary selected_frame = stack_info[0];
    snapshot["selectedFrameIndex"] = selected_frame.get("selectedFrameIndex", int64_t(0));
    snapshot["callStack"] = selected_frame.get("callStack", Array());
    snapshot["scopeTree"] = selected_frame.get("scopeTree", Array());
  } else {
    snapshot["callStack"] = Array();
    snapshot["scopeTree"] = Array();
  }
  return snapshot;
}

void update_script_language_debug_snapshot_bridge(const Dictionary &snapshot) {
  GodotTSXScriptLanguage *language = GodotTSXScriptLanguage::get_singleton();
  if (language != nullptr) {
    language->update_debug_snapshot(snapshot);
  }
}

void clear_script_language_debug_snapshot_bridge() {
  GodotTSXScriptLanguage *language = GodotTSXScriptLanguage::get_singleton();
  if (language != nullptr) {
    language->clear_debug_snapshot();
  }
}
} // namespace

void initialize_godottsx_runtime_module(ModuleInitializationLevel level) {
  godottsx_register_trace_level("initialize_module:enter", level);
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    godottsx_register_trace_level("initialize_module:skip-level", level);
    return;
  }
#if GODOTTSX_PUBLIC_GDEXTENSION
  godottsx_public_bind_scene_main_thread();
#endif

  godottsx_register_trace("initialize_module:register-classes-before");
  ClassDB::register_class<GodotTSXRuntime>();
  ClassDB::register_class<GodotTSXScript>();
  ClassDB::register_class<GodotTSXScriptLanguage>();
  ClassDB::register_class<GodotTSXScriptResourceLoader>();
  ClassDB::register_class<GodotTSXScriptResourceSaver>();
  godottsx_register_trace("initialize_module:register-classes-after");

  godottsx_register_trace("initialize_module:script-language-before");
  GodotTSXScriptLanguage::get_or_create_singleton();
  GodotTSXRuntime::set_script_language_debug_bridge(
      get_script_language_debug_snapshot_bridge,
      update_script_language_debug_snapshot_bridge,
      clear_script_language_debug_snapshot_bridge);
  godottsx_register_trace("initialize_module:resource-loader-before");
  godottsx_script_resource_loader.instantiate();
  ResourceLoader::get_singleton()->add_resource_format_loader(godottsx_script_resource_loader);
  godottsx_register_trace("initialize_module:resource-saver-before");
  godottsx_script_resource_saver.instantiate();
  ResourceSaver::get_singleton()->add_resource_format_saver(godottsx_script_resource_saver);
  godottsx_register_trace("initialize_module:done");
}

void uninitialize_godottsx_runtime_module(ModuleInitializationLevel level) {
  godottsx_register_trace_level("uninitialize_module:enter", level);
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    godottsx_register_trace_level("uninitialize_module:skip-level", level);
    return;
  }

  if (godottsx_script_resource_loader.is_valid()) {
    godottsx_register_trace("uninitialize_module:resource-loader-remove-before");
    ResourceLoader::get_singleton()->remove_resource_format_loader(godottsx_script_resource_loader);
    godottsx_script_resource_loader.unref();
  }
  if (godottsx_script_resource_saver.is_valid()) {
    godottsx_register_trace("uninitialize_module:resource-saver-remove-before");
    ResourceSaver::get_singleton()->remove_resource_format_saver(godottsx_script_resource_saver);
    godottsx_script_resource_saver.unref();
  }
  godottsx_register_trace("uninitialize_module:script-language-delete-before");
  GodotTSXRuntime::set_script_language_debug_bridge(nullptr, nullptr, nullptr);
  GodotTSXScriptLanguage::delete_singleton();
  godottsx_clear_protected_bundle_cache();
  godottsx_register_trace("uninitialize_module:v8-platform-dispose-before");
  shutdown_v8_runtime_platform();
  godottsx_register_trace("uninitialize_module:done");
}

extern "C" {
GDExtensionBool GDE_EXPORT godottsx_runtime_library_init(
    GDExtensionInterfaceGetProcAddress get_proc_address,
    const GDExtensionClassLibraryPtr library,
    GDExtensionInitialization *initialization) {
#if defined(_WIN32) && defined(_MSC_VER) && GODOTTSX_SHIPPING
  godottsx_register_prologue_watch(reinterpret_cast<const void *>(&godottsx_runtime_library_init));
  godottsx_register_prologue_watch(reinterpret_cast<const void *>(&godottsx_load_protected_bundle));
  godottsx_verify_entry_caller_trust(
      _ReturnAddress(),
      reinterpret_cast<const void *>(get_proc_address));
#endif
  godottsx_register_trace("library_init:begin");
#if GODOTTSX_PUBLIC_GDEXTENSION
  get_proc_address = godottsx_public_initialize_binding_api(get_proc_address, library);
  if (get_proc_address == nullptr) return false;
#endif
  GDExtensionBinding::InitObject init_obj(get_proc_address, library, initialization);
  init_obj.register_initializer(initialize_godottsx_runtime_module);
  init_obj.register_terminator(uninitialize_godottsx_runtime_module);
  init_obj.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
  const GDExtensionBool result = init_obj.init();
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (result) {
    sdk_deinitialize = initialization->deinitialize;
    initialization->deinitialize = public_deinitialize;
  }
#endif
  godottsx_register_trace("library_init:end");
  return result;
}
}
