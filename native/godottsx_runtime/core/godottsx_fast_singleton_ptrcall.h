#pragma once

#include "godottsx_build_config.h"

#include <gdextension_interface.h>
#include <cstdint>

namespace godot {

class GodotTSXTypedBindingRegistry;

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
enum class GodotTSXFastSingletonSig : uint8_t {
  UNSUPPORTED = 0,
  VOID_0 = 1,
  BOOL_0 = 2,
  INT_0 = 3,
  FLOAT_0 = 4,
  STRING_0 = 5,
  VOID_BOOL1 = 6,
  VOID_INT1 = 7,
  VOID_FLOAT1 = 8,
  BOOL_INT1 = 9,
  INT_INT1 = 10,
  FLOAT_INT1 = 11,
  BOOL_STRING1 = 12,
  BOOL_STRINGNAME1 = 13,
  BOOL_INT2 = 14,
  INT_INT2 = 15,
  FLOAT_STRINGNAME2 = 16,
  REF_OBJ_STR1 = 17,
};

struct GodotTSXFastSingletonPlan {
  const GodotTSXTypedBindingRegistry *registry = nullptr;
  uint64_t epoch = 0;
  uint32_t class_id = 0;
  uint32_t method_id = 0;
  uint32_t return_class_id = 0;
  GodotTSXFastSingletonSig sig = GodotTSXFastSingletonSig::UNSUPPORTED;
  uint8_t min_arg_count = 0;
  uint8_t max_arg_count = 0;
  GDExtensionObjectPtr singleton_owner = nullptr;
  GDExtensionMethodBindPtr method_bind = nullptr;
};

bool godottsx_resolve_fast_singleton_ptrcall_plan(
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXFastSingletonPlan &out_plan);

struct GodotTSXFastStringPropertyPlan {
  const GodotTSXTypedBindingRegistry *registry = nullptr;
  uint64_t epoch = 0;
  uint32_t class_id = 0;
  uint32_t property_id = 0;
  uint32_t declaring_class_id = 0;
  bool valid = false;
  bool is_string_name = false;
  GDExtensionMethodBindPtr getter_method_bind = nullptr;
  GDExtensionMethodBindPtr setter_method_bind = nullptr;
};

bool godottsx_resolve_fast_string_property_plan(
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t property_id,
    uint32_t expected_declaring_class_id,
    GodotTSXFastStringPropertyPlan &out_plan);
#endif

} // namespace godot
