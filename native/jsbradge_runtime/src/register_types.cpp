#include "register_types.h"

#include "jsbradge_runtime.h"
#include "jsbradge_script.h"
#include "jsbradge_script_language.h"
#include "jsbradge_script_resource_loader.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>

using namespace godot;

static Ref<JsBradgeScriptResourceLoader> jsbradge_script_resource_loader;

void initialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }

  ClassDB::register_class<JsBradgeRuntime>();
  ClassDB::register_class<JsBradgeScript>();
  ClassDB::register_class<JsBradgeScriptLanguage>();
  ClassDB::register_class<JsBradgeScriptResourceLoader>();

  JsBradgeScriptLanguage::get_or_create_singleton();
  jsbradge_script_resource_loader.instantiate();
  ResourceLoader::get_singleton()->add_resource_format_loader(jsbradge_script_resource_loader);
}

void uninitialize_jsbradge_runtime_module(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }

  if (jsbradge_script_resource_loader.is_valid()) {
    ResourceLoader::get_singleton()->remove_resource_format_loader(jsbradge_script_resource_loader);
    jsbradge_script_resource_loader.unref();
  }
  JsBradgeScriptLanguage::delete_singleton();
}

extern "C" {
GDExtensionBool GDE_EXPORT jsbradge_runtime_library_init(
    GDExtensionInterfaceGetProcAddress get_proc_address,
    const GDExtensionClassLibraryPtr library,
    GDExtensionInitialization *initialization) {
  GDExtensionBinding::InitObject init_obj(get_proc_address, library, initialization);
  init_obj.register_initializer(initialize_jsbradge_runtime_module);
  init_obj.register_terminator(uninitialize_jsbradge_runtime_module);
  init_obj.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
  return init_obj.init();
}
}
