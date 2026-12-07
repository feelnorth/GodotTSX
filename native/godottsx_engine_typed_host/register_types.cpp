#include "register_types.h"

#include "engine_typed_host.h"
#include "engine_object_host.h"

void initialize_godottsx_engine_typed_host_module(ModuleInitializationLevel p_level) {
  if (p_level == MODULE_INITIALIZATION_LEVEL_CORE) {
    godottsx_register_engine_typed_host_interface();
    godottsx_register_engine_object_host_interface();
  }
}

void uninitialize_godottsx_engine_typed_host_module(ModuleInitializationLevel p_level) {
  if (p_level == MODULE_INITIALIZATION_LEVEL_CORE) {
    godottsx_shutdown_engine_object_host();
  }
}
