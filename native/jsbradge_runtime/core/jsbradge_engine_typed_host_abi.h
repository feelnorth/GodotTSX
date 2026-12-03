#pragma once

#include "jsbradge_engine_object_host_abi.h"

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define JSBRADGE_ENGINE_TYPED_HOST_ABI_VERSION 1u
#define JSBRADGE_ENGINE_TYPED_HOST_INTERFACE_NAME "jsbradge_get_engine_typed_host_v1"

enum JsBradgeEngineTypedSignatureV1 {
  JSBRADGE_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID = 1,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_INT_ARG_VOID = 2,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_VOID = 3,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_BOOL_RETURN = 4,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_INT_RETURN = 5,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN = 6,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_BOOL_ARG_DISCARD = 7,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_INT_ARG_DISCARD = 8,
  JSBRADGE_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_DISCARD = 9,
};

enum JsBradgeEngineTypedCapabilityV1 {
  JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_ARG_VOID = UINT64_C(1) << 0,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_ARG_VOID = UINT64_C(1) << 1,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_VOID = UINT64_C(1) << 2,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_RETURN = UINT64_C(1) << 3,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_RETURN = UINT64_C(1) << 4,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_RETURN = UINT64_C(1) << 5,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_ARG_DISCARD = UINT64_C(1) << 6,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_ARG_DISCARD = UINT64_C(1) << 7,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_DISCARD = UINT64_C(1) << 8,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE = UINT64_C(1) << 9,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL = UINT64_C(1) << 10,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA = UINT64_C(1) << 11,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS = UINT64_C(1) << 12,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS = UINT64_C(1) << 13,
  JSBRADGE_ENGINE_TYPED_CAPABILITY_STATIC_METHOD = UINT64_C(1) << 14,
  // Optional speed-only entry.  It is deliberately appended to the ABI
  // table so the existing typed ptrcall contract remains byte-for-byte
  // stable for compact/fallback consumers.
  JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE = UINT64_C(1) << 15,
  // Optional fixed-prefix bridge for vararg methods. No extra arguments are
  // supplied by this entry; it must never be used as a vararg ptrcall.
  JSBRADGE_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME = UINT64_C(1) << 16,
};

enum JsBradgeEngineTypedVarargSignatureV1 {
  JSBRADGE_ENGINE_TYPED_VARARG_STRING_NAME_VOID = 1,
  JSBRADGE_ENGINE_TYPED_VARARG_STRING_NAME_INT = 2,
};

enum JsBradgeEngineTypedValueKindV1 {
  JSBRADGE_ENGINE_TYPED_VALUE_VOID = 0,
  JSBRADGE_ENGINE_TYPED_VALUE_BOOL = 1,
  JSBRADGE_ENGINE_TYPED_VALUE_INT = 2,
  JSBRADGE_ENGINE_TYPED_VALUE_FLOAT = 3,
  JSBRADGE_ENGINE_TYPED_VALUE_OBJECT = 4,
  JSBRADGE_ENGINE_TYPED_VALUE_STRING = 5,
  JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME = 6,
  JSBRADGE_ENGINE_TYPED_VALUE_NODE_PATH = 7,
  JSBRADGE_ENGINE_TYPED_VALUE_RID = 8,
  JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE = 9,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2 = 10,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2I = 11,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3 = 12,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3I = 13,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4 = 14,
  JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4I = 15,
  JSBRADGE_ENGINE_TYPED_VALUE_QUATERNION = 16,
  JSBRADGE_ENGINE_TYPED_VALUE_PLANE = 17,
  JSBRADGE_ENGINE_TYPED_VALUE_BASIS = 18,
  JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM2D = 19,
  JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM3D = 20,
  JSBRADGE_ENGINE_TYPED_VALUE_RECT2 = 21,
  JSBRADGE_ENGINE_TYPED_VALUE_RECT2I = 22,
  JSBRADGE_ENGINE_TYPED_VALUE_AABB = 23,
  JSBRADGE_ENGINE_TYPED_VALUE_COLOR = 24,
  JSBRADGE_ENGINE_TYPED_VALUE_PROJECTION = 25,
  JSBRADGE_ENGINE_TYPED_VALUE_VARIANT = 26,
  JSBRADGE_ENGINE_TYPED_VALUE_ARRAY = 27,
  JSBRADGE_ENGINE_TYPED_VALUE_DICTIONARY = 28,
  JSBRADGE_ENGINE_TYPED_VALUE_TYPED_ARRAY = 29,
  JSBRADGE_ENGINE_TYPED_VALUE_TYPED_DICTIONARY = 30,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY = 31,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY = 32,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY = 33,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY = 34,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY = 35,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY = 36,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY = 37,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY = 38,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY = 39,
  JSBRADGE_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY = 40,
};

typedef struct JsBradgeEngineTypedMethodDescriptorV1 {
  uint32_t struct_size;
  uint32_t return_kind;
  uint32_t argument_count;
  const uint32_t *argument_kinds;
  const char *return_class_name;
  const char *const *argument_class_names;
  const char *return_type_constraint;
  const char *const *argument_type_constraints;
  uint8_t is_static;
  uint8_t reserved[7];
} JsBradgeEngineTypedMethodDescriptorV1;

typedef void *JsBradgeEngineObjectPtrV1;
typedef const void *JsBradgeEngineMethodHandleV1;

typedef JsBradgeEngineMethodHandleV1 (*JsBradgeEngineResolveMethodV1)(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    uint32_t signature);
typedef JsBradgeEngineMethodHandleV1 (*JsBradgeEngineResolveMethodDescriptorV1)(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const JsBradgeEngineTypedMethodDescriptorV1 *descriptor);
typedef uint8_t (*JsBradgeEngineCallBoolArgVoidV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    uint8_t value);
typedef uint8_t (*JsBradgeEngineCallIntArgVoidV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    int64_t value);
typedef uint8_t (*JsBradgeEngineCallFloatArgVoidV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    double value);
typedef uint8_t (*JsBradgeEngineCallBoolReturnV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object);
typedef int64_t (*JsBradgeEngineCallIntReturnV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object);
typedef double (*JsBradgeEngineCallFloatReturnV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object);
typedef uint8_t (*JsBradgeEngineCallBoolArgDiscardV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    uint8_t value);
typedef uint8_t (*JsBradgeEngineCallIntArgDiscardV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    int64_t value);
typedef uint8_t (*JsBradgeEngineCallFloatArgDiscardV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    double value);
typedef uint8_t (*JsBradgeEngineCallRawPtrcallV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value);

enum JsBradgeEngineTypedPostCallTargetStatusV1 {
  JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_NOT_QUERIED = 0,
  JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_STATE = 1,
  JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_NATIVE_DESTROYED = 2,
  JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_QUERY_ERROR = 3,
};

typedef uint8_t (*JsBradgeEngineTypedPostCallTargetAliveV1)(
    void *context,
    JsBradgeObjectRecordV1 expected_binding);

typedef struct JsBradgeEngineTypedPostCallTargetV1 {
  uint32_t struct_size;
  uint32_t reserved;
  const JsBradgeObjectHostV1 *object_host;
  JsBradgeObjectHostSessionV1 object_host_session;
  JsBradgeEngineObjectPtrV1 object;
  JsBradgeObjectRecordV1 expected_binding;
  JsBradgeObjectBindingStateV1 *out_state;
  uint8_t *out_status;
  void *alive_context;
  JsBradgeEngineTypedPostCallTargetAliveV1 is_alive;
} JsBradgeEngineTypedPostCallTargetV1;

typedef uint8_t (*JsBradgeEngineCallRawPtrcallWithBindingStateV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value,
    const JsBradgeEngineTypedPostCallTargetV1 *targets,
    uint32_t target_count);

// argument is an owned native StringName borrowed for this synchronous call.
// int_return is null for the VOID signature. A nonzero return means the method
// was invoked, even when its business result or CallError reports an error.
// Zero is only permitted before invocation, so callers cannot execute twice.
typedef uint8_t (*JsBradgeEngineCallFixedVarargStringNameV1)(
    JsBradgeEngineMethodHandleV1 method,
    JsBradgeEngineObjectPtrV1 object,
    const void *argument,
    int64_t *int_return);

typedef struct JsBradgeEngineTypedHostV1 {
  uint32_t abi_version;
  uint32_t struct_size;
  uint64_t capabilities;
  JsBradgeEngineResolveMethodV1 resolve_method;
  JsBradgeEngineCallBoolArgVoidV1 call_bool_arg_void;
  JsBradgeEngineCallIntArgVoidV1 call_int_arg_void;
  JsBradgeEngineCallFloatArgVoidV1 call_float_arg_void;
  JsBradgeEngineCallBoolReturnV1 call_bool_return;
  JsBradgeEngineCallIntReturnV1 call_int_return;
  JsBradgeEngineCallFloatReturnV1 call_float_return;
  JsBradgeEngineCallBoolArgDiscardV1 call_bool_arg_discard;
  JsBradgeEngineCallIntArgDiscardV1 call_int_arg_discard;
  JsBradgeEngineCallFloatArgDiscardV1 call_float_arg_discard;
  JsBradgeEngineResolveMethodDescriptorV1 resolve_method_descriptor;
  JsBradgeEngineCallRawPtrcallV1 call_raw_ptrcall;
  JsBradgeEngineCallRawPtrcallWithBindingStateV1 call_raw_ptrcall_with_binding_state;
  // Keep all pre-existing offsets stable. Check capability and struct_size
  // before reading either appended pointer from an older Host table.
  JsBradgeEngineResolveMethodV1 resolve_vararg_method;
  JsBradgeEngineCallFixedVarargStringNameV1 call_fixed_vararg_string_name;
} JsBradgeEngineTypedHostV1;

typedef const JsBradgeEngineTypedHostV1 *(*JsBradgeGetEngineTypedHostV1)(void);

#ifdef __cplusplus
}
#endif
