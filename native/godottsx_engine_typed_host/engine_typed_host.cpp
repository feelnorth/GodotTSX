#include "engine_typed_host.h"

#include "../godottsx_runtime/core/godottsx_engine_typed_host_abi.h"

#include "core/extension/gdextension.h"
#include "core/object/class_db.h"
#include "core/object/method_bind.h"
#include "core/object/object.h"
#include "core/variant/variant.h"

namespace {

bool method_matches_signature(
    const MethodBind *method,
    GodotTSXEngineTypedSignatureV1 signature) {
  if (method == nullptr || method->is_static() || method->is_vararg()) {
    return false;
  }
  switch (signature) {
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID:
      return method->get_argument_count() == 1 && !method->has_return() &&
          method->get_argument_type(0) == Variant::BOOL;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_VOID:
      return method->get_argument_count() == 1 && !method->has_return() &&
          method->get_argument_type(0) == Variant::INT;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_VOID:
      return method->get_argument_count() == 1 && !method->has_return() &&
          method->get_argument_type(0) == Variant::FLOAT;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN:
      return method->get_argument_count() == 0 &&
          method->get_argument_type(-1) == Variant::BOOL;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN:
      return method->get_argument_count() == 0 &&
          method->get_argument_type(-1) == Variant::INT;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN:
      return method->get_argument_count() == 0 &&
          method->get_argument_type(-1) == Variant::FLOAT;
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_DISCARD:
      return method->get_argument_count() == 1 &&
          method->get_argument_type(0) == Variant::BOOL &&
          (!method->has_return() || method->get_argument_type(-1) == Variant::BOOL ||
              method->get_argument_type(-1) == Variant::INT);
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_DISCARD:
      return method->get_argument_count() == 1 &&
          method->get_argument_type(0) == Variant::INT &&
          (!method->has_return() || method->get_argument_type(-1) == Variant::BOOL ||
              method->get_argument_type(-1) == Variant::INT);
    case GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_DISCARD:
      return method->get_argument_count() == 1 &&
          method->get_argument_type(0) == Variant::FLOAT &&
          (!method->has_return() || method->get_argument_type(-1) == Variant::BOOL ||
              method->get_argument_type(-1) == Variant::INT);
    default:
      return false;
  }
}

bool type_constraint_is_empty(const char *constraint) {
  return constraint == nullptr || constraint[0] == '\0';
}

bool typed_value_kind_matches_property(
    uint32_t kind,
    const PropertyInfo &info,
    bool has_value,
    const char *type_constraint) {
  switch (kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_VOID:
      return !has_value && type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:
      return has_value && info.type == Variant::BOOL &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_INT:
      return has_value && info.type == Variant::INT &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:
      return has_value && info.type == Variant::FLOAT &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:
      return has_value && info.type == Variant::OBJECT &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING:
      return has_value && info.type == Variant::STRING &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME:
      return has_value && info.type == Variant::STRING_NAME &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH:
      return has_value && info.type == Variant::NODE_PATH &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_RID:
      return has_value && info.type == Variant::RID &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE:
      return has_value && info.type == Variant::CALLABLE &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2:
      return has_value && info.type == Variant::VECTOR2 &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I:
      return has_value && info.type == Variant::VECTOR2I &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3:
      return has_value && info.type == Variant::VECTOR3 &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I:
      return has_value && info.type == Variant::VECTOR3I &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4:
      return has_value && info.type == Variant::VECTOR4 &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I:
      return has_value && info.type == Variant::VECTOR4I &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION:
      return has_value && info.type == Variant::QUATERNION &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PLANE:
      return has_value && info.type == Variant::PLANE &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_BASIS:
      return has_value && info.type == Variant::BASIS &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D:
      return has_value && info.type == Variant::TRANSFORM2D &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D:
      return has_value && info.type == Variant::TRANSFORM3D &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2:
      return has_value && info.type == Variant::RECT2 &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2I:
      return has_value && info.type == Variant::RECT2I &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_AABB:
      return has_value && info.type == Variant::AABB &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_COLOR:
      return has_value && info.type == Variant::COLOR &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION:
      return has_value && info.type == Variant::PROJECTION &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_VARIANT:
      return has_value && info.type == Variant::NIL &&
          (info.usage & PROPERTY_USAGE_NIL_IS_VARIANT) != 0 &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_ARRAY:
      return has_value && info.type == Variant::ARRAY &&
          info.hint != PROPERTY_HINT_ARRAY_TYPE &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY:
      return has_value && info.type == Variant::DICTIONARY &&
          info.hint != PROPERTY_HINT_DICTIONARY_TYPE &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY:
      return has_value && info.type == Variant::ARRAY &&
          info.hint == PROPERTY_HINT_ARRAY_TYPE &&
          !type_constraint_is_empty(type_constraint) &&
          info.hint_string == String(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY:
      return has_value && info.type == Variant::DICTIONARY &&
          info.hint == PROPERTY_HINT_DICTIONARY_TYPE &&
          !type_constraint_is_empty(type_constraint) &&
          info.hint_string == String(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY:
      return has_value && info.type == Variant::PACKED_BYTE_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY:
      return has_value && info.type == Variant::PACKED_INT32_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY:
      return has_value && info.type == Variant::PACKED_INT64_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY:
      return has_value && info.type == Variant::PACKED_FLOAT32_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY:
      return has_value && info.type == Variant::PACKED_FLOAT64_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY:
      return has_value && info.type == Variant::PACKED_STRING_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY:
      return has_value && info.type == Variant::PACKED_VECTOR2_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY:
      return has_value && info.type == Variant::PACKED_VECTOR3_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY:
      return has_value && info.type == Variant::PACKED_VECTOR4_ARRAY &&
          type_constraint_is_empty(type_constraint);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY:
      return has_value && info.type == Variant::PACKED_COLOR_ARRAY &&
          type_constraint_is_empty(type_constraint);
    default:
      return false;
  }
}

bool typed_object_class_matches(
    uint32_t kind,
    const char *expected_class_name,
    const StringName &actual_class_name) {
  if (kind != GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    return expected_class_name == nullptr || expected_class_name[0] == '\0';
  }
  return expected_class_name != nullptr && expected_class_name[0] != '\0' &&
      actual_class_name == StringName(expected_class_name);
}

bool method_matches_descriptor(
    const MethodBind *method,
    const GodotTSXEngineTypedMethodDescriptorV1 *descriptor) {
  if (method == nullptr || descriptor == nullptr ||
      method->is_vararg() ||
      descriptor->struct_size < sizeof(GodotTSXEngineTypedMethodDescriptorV1) ||
      method->is_static() != (descriptor->is_static != 0) ||
      method->get_argument_count() != descriptor->argument_count ||
      (descriptor->argument_count > 0 && descriptor->argument_kinds == nullptr) ||
      !typed_value_kind_matches_property(
          descriptor->return_kind,
          method->get_return_info(),
          method->has_return(),
          descriptor->return_type_constraint) ||
      !typed_object_class_matches(
          descriptor->return_kind,
          descriptor->return_class_name,
          method->get_return_info().class_name)) {
    return false;
  }
  for (uint32_t index = 0; index < descriptor->argument_count; index += 1) {
    const PropertyInfo argument_info = method->get_argument_info(index);
    if (!typed_value_kind_matches_property(
            descriptor->argument_kinds[index],
            argument_info,
            true,
            descriptor->argument_type_constraints == nullptr
                ? nullptr
                : descriptor->argument_type_constraints[index]) ||
        !typed_object_class_matches(
            descriptor->argument_kinds[index],
            descriptor->argument_class_names == nullptr
                ? nullptr
                : descriptor->argument_class_names[index],
            method->get_argument_info(index).class_name)) {
      return false;
    }
  }
  return true;
}

uint8_t call_bool_return(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object) {
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  uint8_t result = 0;
  method->ptrcall(static_cast<Object *>(object), nullptr, &result);
  return result;
}

int64_t call_int_return(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object) {
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  int64_t result = 0;
  method->ptrcall(static_cast<Object *>(object), nullptr, &result);
  return result;
}

double call_float_return(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object) {
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  double result = 0.0;
  method->ptrcall(static_cast<Object *>(object), nullptr, &result);
  return result;
}

template <typename T>
uint8_t call_scalar_arg_discard(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    T value) {
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  const void *arguments[] = {&value};
  uint64_t ignored_return = 0;
  method->ptrcall(static_cast<Object *>(object), arguments, &ignored_return);
  return 1;
}

uint8_t call_bool_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    uint8_t value) {
  return call_scalar_arg_discard(method, object, value != 0 ? uint8_t(1) : uint8_t(0));
}

uint8_t call_int_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    int64_t value) {
  return call_scalar_arg_discard(method, object, value);
}

uint8_t call_float_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    double value) {
  return call_scalar_arg_discard(method, object, value);
}

GodotTSXEngineMethodHandleV1 resolve_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    uint32_t signature) {
  if (class_name == nullptr || method_name == nullptr) return nullptr;
  MethodBind *method = ClassDB::get_method(
      StringName(class_name),
      StringName(method_name));
  if (method == nullptr || method->get_hash() != method_hash ||
      !method_matches_signature(
          method,
          GodotTSXEngineTypedSignatureV1(signature))) {
    return nullptr;
  }
  return method;
}

GodotTSXEngineMethodHandleV1 resolve_method_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 *descriptor) {
  if (class_name == nullptr || method_name == nullptr) return nullptr;
  MethodBind *method = ClassDB::get_method(
      StringName(class_name),
      StringName(method_name));
  if (method == nullptr || method->get_hash() != method_hash ||
      !method_matches_descriptor(method, descriptor)) {
    return nullptr;
  }
  return method;
}

uint8_t call_raw_ptrcall(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value) {
  if (method_handle == nullptr) return 0;
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  if ((method->is_static() && object != nullptr) ||
      (!method->is_static() && object == nullptr)) {
    return 0;
  }
  method->ptrcall(static_cast<Object *>(object), arguments, return_value);
  return 1;
}

GodotTSXEngineMethodHandleV1 resolve_vararg_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    uint32_t signature) {
  if (class_name == nullptr || method_name == nullptr) return nullptr;
  MethodBind *method = ClassDB::get_method(
      StringName(class_name), StringName(method_name));
  if (method == nullptr || method->get_hash() != method_hash ||
      !method->is_vararg() || method->is_static() ||
      method->get_argument_count() != 1 ||
      method->get_argument_type(0) != Variant::STRING_NAME) {
    return nullptr;
  }
  const bool matches =
      (signature == GODOTTSX_ENGINE_TYPED_VARARG_STRING_NAME_VOID &&
          !method->has_return()) ||
      (signature == GODOTTSX_ENGINE_TYPED_VARARG_STRING_NAME_INT &&
          method->has_return() && method->get_argument_type(-1) == Variant::INT);
  return matches ? method : nullptr;
}

uint8_t call_fixed_vararg_string_name(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    const void *argument,
    int64_t *int_return) {
  if (method_handle == nullptr || object == nullptr || argument == nullptr) return 0;
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  const Variant value(*static_cast<const StringName *>(argument));
  const Variant *arguments[] = {&value};
  Callable::CallError error;
  const Variant result = method->call(static_cast<Object *>(object), arguments, 1, error);
  if (int_return != nullptr) *int_return = int64_t(result);
  // The old godot-cpp fixed-vararg wrapper ignores CallError. Never return
  // failure after invocation: its caller would otherwise run the fallback.
  // Do not read the receiver after call; a callback may have destroyed it.
  return 1;
}

uint8_t call_raw_ptrcall_with_binding_state(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value,
    const GodotTSXEngineTypedPostCallTargetV1 *targets,
    uint32_t target_count) {
  if (target_count > 0 && targets == nullptr) return 0;
  if (!call_raw_ptrcall(method_handle, object, arguments, return_value)) return 0;
  for (uint32_t index = 0; index < target_count; index += 1) {
    const GodotTSXEngineTypedPostCallTargetV1 &target = targets[index];
    if (target.out_status != nullptr) {
      *target.out_status =
          GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_QUERY_ERROR;
    }
    if (target.struct_size < sizeof(GodotTSXEngineTypedPostCallTargetV1) ||
        target.object_host == nullptr ||
        target.object_host_session == nullptr ||
        target.object == nullptr ||
        target.expected_binding == nullptr ||
        target.out_state == nullptr ||
        target.out_status == nullptr ||
        target.is_alive == nullptr) {
      continue;
    }
    if (!target.is_alive(target.alive_context, target.expected_binding)) {
      *target.out_status =
          GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_NATIVE_DESTROYED;
      continue;
    }
    GodotTSXObjectBindingStateV1 state{
        uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
    const uint32_t query_result = target.object_host->query_binding_state(
        target.object_host_session,
        target.object,
        target.expected_binding,
        &state);
    if (query_result != GODOTTSX_OBJECT_HOST_OK ||
        (state.flags & GODOTTSX_OBJECT_BINDING_NODE) == 0) {
      continue;
    }
    *target.out_state = state;
    *target.out_status = GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_STATE;
  }
  return 1;
}

uint8_t call_bool_arg_void(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    uint8_t value) {
  if (method_handle == nullptr || object == nullptr) return 0;
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  const uint8_t encoded = value != 0 ? 1 : 0;
  const void *arguments[] = {&encoded};
  method->ptrcall(static_cast<Object *>(object), arguments, nullptr);
  return 1;
}

uint8_t call_int_arg_void(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    int64_t value) {
  if (method_handle == nullptr || object == nullptr) return 0;
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  const void *arguments[] = {&value};
  method->ptrcall(static_cast<Object *>(object), arguments, nullptr);
  return 1;
}

uint8_t call_float_arg_void(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    double value) {
  if (method_handle == nullptr || object == nullptr) return 0;
  const MethodBind *method = static_cast<const MethodBind *>(method_handle);
  const void *arguments[] = {&value};
  method->ptrcall(static_cast<Object *>(object), arguments, nullptr);
  return 1;
}

const GodotTSXEngineTypedHostV1 *get_engine_typed_host() {
  static const GodotTSXEngineTypedHostV1 host = {
      GODOTTSX_ENGINE_TYPED_HOST_ABI_VERSION,
      uint32_t(sizeof(GodotTSXEngineTypedHostV1)),
      GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_VOID |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_VOID |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_VOID |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_RETURN |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_RETURN |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_RETURN |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_DISCARD |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_DISCARD |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_DISCARD |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_STATIC_METHOD |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE |
          GODOTTSX_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME,
      resolve_method,
      call_bool_arg_void,
      call_int_arg_void,
      call_float_arg_void,
      call_bool_return,
      call_int_return,
      call_float_return,
      call_bool_arg_discard,
      call_int_arg_discard,
      call_float_arg_discard,
      resolve_method_descriptor,
      call_raw_ptrcall,
      call_raw_ptrcall_with_binding_state,
      resolve_vararg_method,
      call_fixed_vararg_string_name,
  };
  return &host;
}

} // namespace

void godottsx_register_engine_typed_host_interface() {
  GDExtension::register_interface_function(
      GODOTTSX_ENGINE_TYPED_HOST_INTERFACE_NAME,
      reinterpret_cast<GDExtensionInterfaceFunctionPtr>(&get_engine_typed_host));
}
