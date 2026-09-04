#include "register_types.h"

#include "engine_typed_host.h"
#include "engine_object_host.h"

void initialize_jsbradge_engine_typed_host_module(ModuleInitializationLevel p_level) {
  if (p_level == MODULE_INITIALIZATION_LEVEL_CORE) {
    jsbradge_register_engine_typed_host_interface();
    jsbradge_register_engine_object_host_interface();
  }
}

void uninitialize_jsbradge_engine_typed_host_module(ModuleInitializationLevel p_level) {
  if (p_level == MODULE_INITIALIZATION_LEVEL_CORE) {
    jsbradge_shutdown_engine_object_host();
  }
}
