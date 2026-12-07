#include "register_types.h"

#include "godottsx_benchmark_evidence.h"

#include <godot_cpp/godot.hpp>

using namespace godot;

void initialize_godottsx_benchmark_evidence_module(
    ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }
  ClassDB::register_class<GodotTSXBenchmarkEvidence>();
}

void uninitialize_godottsx_benchmark_evidence_module(
    ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) {
    return;
  }
}

extern "C" {

GDExtensionBool GDE_EXPORT godottsx_benchmark_evidence_library_init(
    GDExtensionInterfaceGetProcAddress get_proc_address,
    GDExtensionClassLibraryPtr library,
    GDExtensionInitialization *initialization) {
  GDExtensionBinding::InitObject init_object(
      get_proc_address,
      library,
      initialization);
  init_object.register_initializer(
      initialize_godottsx_benchmark_evidence_module);
  init_object.register_terminator(
      uninitialize_godottsx_benchmark_evidence_module);
  init_object.set_minimum_library_initialization_level(
      MODULE_INITIALIZATION_LEVEL_SCENE);
  return init_object.init();
}

}
