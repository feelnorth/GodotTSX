#pragma once

#include "jsbradge_build_config.h"

#include <gdextension_interface.h>
#include <cstdint>

namespace godot {

class JsBradgeTypedBindingRegistry;

#if JSBRADGE_V8_PUBLIC_TARGET && JSBRADGE_NATIVE_CALL_SPEED
enum class JsBradgeFastSingletonSig : uint8_t {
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

struct JsBradgeFastSingletonPlan {
  const JsBradgeTypedBindingRegistry *registry = nullptr;
  uint64_t epoch = 0;
  uint32_t class_id = 0;
  uint32_t method_id = 0;
  uint32_t return_class_id = 0;
  JsBradgeFastSingletonSig sig = JsBradgeFastSingletonSig::UNSUPPORTED;
  uint8_t min_arg_count = 0;
  uint8_t max_arg_count = 0;
  GDExtensionObjectPtr singleton_owner = nullptr;
  GDExtensionMethodBindPtr method_bind = nullptr;
};

bool jsbradge_resolve_fast_singleton_ptrcall_plan(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t method_id,
    JsBradgeFastSingletonPlan &out_plan);

struct JsBradgeFastStringPropertyPlan {
  const JsBradgeTypedBindingRegistry *registry = nullptr;
  uint64_t epoch = 0;
  uint32_t class_id = 0;
  uint32_t property_id = 0;
  uint32_t declaring_class_id = 0;
  bool valid = false;
  bool is_string_name = false;
  GDExtensionMethodBindPtr getter_method_bind = nullptr;
  GDExtensionMethodBindPtr setter_method_bind = nullptr;
};

bool jsbradge_resolve_fast_string_property_plan(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t property_id,
    uint32_t expected_declaring_class_id,
    JsBradgeFastStringPropertyPlan &out_plan);
#endif

} // namespace godot
