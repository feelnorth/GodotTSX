#include "register_types.h"

#include "../core/jsbradge_bundle_crypto.h"
#include "jsbradge_runtime.h"
#include "jsbradge_script.h"
#include "jsbradge_script_language.h"
#include "jsbradge_script_resource_loader.h"
#include "jsbradge_script_resource_saver.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/resource_saver.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>
#include "jsbradge_public_gdextension.h"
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

static Ref<JsBradgeScriptResourceLoader> jsbradge_script_resource_loader;
static Ref<JsBradgeScriptResourceSaver> jsbradge_script_resource_saver;

namespace {
#if JSBRADGE_PUBLIC_GDEXTENSION
void (*sdk_deinitialize)(void *, GDExtensionInitializationLevel) = nullptr;
void public_deinitialize(void *userdata, GDExtensionInitializationLevel level) {
  sdk_deinitialize(userdata, level);
  if (level == GDEXTENSION_INITIALIZATION_SCENE) {
    if (!jsbradge_public_shutdown_bindings()) {
      ERR_PRINT("JSB_PUBLIC_BINDINGS_NOT_CLOSED: active Runtime at extension shutdown");
      return;
    }
    jsbradge_public_shutdown_methods();
  }
}
#endif
void jsbradge_register_trace(const char *message) {
#if JSBRADGE_SHIPPING
  (void)message;
#else
  const char *enabled = std::getenv("JSBRADGE_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[jsbradge-register-trace] %s\n", message);
  std::fflush(stderr);
#endif
}

void jsbradge_register_trace_level(const char *message, ModuleInitializationLevel level) {
#if JSBRADGE_SHIPPING
  (void)message;
  (void)level;
#else
  const char *enabled = std::getenv("JSBRADGE_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[jsbradge-register-trace] %s level=%d scene=%d\n", message, int(level), int(MODULE_INITIALIZATION_LEVEL_SCENE));
  std::fflush(stderr);
#endif
}

Dictionary get_script_language_debug_snapshot_bridge() {
  Dictionary snapshot;
  JsBradgeScriptLanguage *language = JsBradgeScriptLanguage::get_singleton();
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
  JsBradgeScriptLanguage *language = JsBradgeScriptLanguage::get_singleton();
  if (language != nullptr) {
    language->update_debug_snapshot(snapshot);
  }
}

void clear_script_language_debug_snapshot_bridge() {
  JsBradgeScriptLanguage *language = JsBradgeScriptLanguage::get_singleton();
  if (language != nullptr) {
    language->clear_debug_snapshot();
  }
}
} // namespace

void initialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  jsbradge_register_trace_level("initialize_module:enter", level);
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    jsbradge_register_trace_level("initialize_module:skip-level", level);
    return;
  }
#if JSBRADGE_PUBLIC_GDEXTENSION
  jsbradge_public_bind_scene_main_thread();
#endif

  jsbradge_register_trace("initialize_module:register-classes-before");
  ClassDB::register_class<JsBradgeRuntime>();
  ClassDB::register_class<JsBradgeScript>();
  ClassDB::register_class<JsBradgeScriptLanguage>();
  ClassDB::register_class<JsBradgeScriptResourceLoader>();
  ClassDB::register_class<JsBradgeScriptResourceSaver>();
  jsbradge_register_trace("initialize_module:register-classes-after");

  jsbradge_register_trace("initialize_module:script-language-before");
  JsBradgeScriptLanguage::get_or_create_singleton();
  JsBradgeRuntime::set_script_language_debug_bridge(
      get_script_language_debug_snapshot_bridge,
      update_script_language_debug_snapshot_bridge,
      clear_script_language_debug_snapshot_bridge);
  jsbradge_register_trace("initialize_module:resource-loader-before");
  jsbradge_script_resource_loader.instantiate();
  ResourceLoader::get_singleton()->add_resource_format_loader(jsbradge_script_resource_loader);
  jsbradge_register_trace("initialize_module:resource-saver-before");
  jsbradge_script_resource_saver.instantiate();
  ResourceSaver::get_singleton()->add_resource_format_saver(jsbradge_script_resource_saver);
  jsbradge_register_trace("initialize_module:done");
}

void uninitialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  jsbradge_register_trace_level("uninitialize_module:enter", level);
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    jsbradge_register_trace_level("uninitialize_module:skip-level", level);
    return;
  }

  if (jsbradge_script_resource_loader.is_valid()) {
    jsbradge_register_trace("uninitialize_module:resource-loader-remove-before");
    ResourceLoader::get_singleton()->remove_resource_format_loader(jsbradge_script_resource_loader);
    jsbradge_script_resource_loader.unref();
  }
  if (jsbradge_script_resource_saver.is_valid()) {
    jsbradge_register_trace("uninitialize_module:resource-saver-remove-before");
    ResourceSaver::get_singleton()->remove_resource_format_saver(jsbradge_script_resource_saver);
    jsbradge_script_resource_saver.unref();
  }
  jsbradge_register_trace("uninitialize_module:script-language-delete-before");
  JsBradgeRuntime::set_script_language_debug_bridge(nullptr, nullptr, nullptr);
  JsBradgeScriptLanguage::delete_singleton();
  jsbradge_clear_protected_bundle_cache();
  jsbradge_register_trace("uninitialize_module:v8-platform-dispose-before");
  shutdown_v8_runtime_platform();
  jsbradge_register_trace("uninitialize_module:done");
}

extern "C" {
GDExtensionBool GDE_EXPORT jsbradge_runtime_library_init(
    GDExtensionInterfaceGetProcAddress get_proc_address,
    const GDExtensionClassLibraryPtr library,
    GDExtensionInitialization *initialization) {
#if defined(_WIN32) && defined(_MSC_VER) && JSBRADGE_SHIPPING
  jsbradge_register_prologue_watch(reinterpret_cast<const void *>(&jsbradge_runtime_library_init));
  jsbradge_register_prologue_watch(reinterpret_cast<const void *>(&jsbradge_load_protected_bundle));
  jsbradge_verify_entry_caller_trust(
      _ReturnAddress(),
      reinterpret_cast<const void *>(get_proc_address));
#endif
  jsbradge_register_trace("library_init:begin");
#if JSBRADGE_PUBLIC_GDEXTENSION
  get_proc_address = jsbradge_public_initialize_binding_api(get_proc_address, library);
  if (get_proc_address == nullptr) return false;
#endif
  GDExtensionBinding::InitObject init_obj(get_proc_address, library, initialization);
  init_obj.register_initializer(initialize_jsbradge_runtime_module);
  init_obj.register_terminator(uninitialize_jsbradge_runtime_module);
  init_obj.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
  const GDExtensionBool result = init_obj.init();
#if JSBRADGE_PUBLIC_GDEXTENSION
  if (result) {
    sdk_deinitialize = initialization->deinitialize;
    initialization->deinitialize = public_deinitialize;
  }
#endif
  jsbradge_register_trace("library_init:end");
  return result;
}
}
