#pragma once

#include "godottsx_engine_object_host_abi.h"

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define GODOTTSX_ENGINE_TYPED_HOST_ABI_VERSION 1u
#define GODOTTSX_ENGINE_TYPED_HOST_INTERFACE_NAME "godottsx_get_engine_typed_host_v1"

enum GodotTSXEngineTypedSignatureV1 {
  GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID = 1,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_VOID = 2,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_VOID = 3,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN = 4,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN = 5,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN = 6,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_DISCARD = 7,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_DISCARD = 8,
  GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_DISCARD = 9,
};

enum GodotTSXEngineTypedCapabilityV1 {
  GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_VOID = UINT64_C(1) << 0,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_VOID = UINT64_C(1) << 1,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_VOID = UINT64_C(1) << 2,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_RETURN = UINT64_C(1) << 3,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_RETURN = UINT64_C(1) << 4,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_RETURN = UINT64_C(1) << 5,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_DISCARD = UINT64_C(1) << 6,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_DISCARD = UINT64_C(1) << 7,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_DISCARD = UINT64_C(1) << 8,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE = UINT64_C(1) << 9,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL = UINT64_C(1) << 10,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA = UINT64_C(1) << 11,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS = UINT64_C(1) << 12,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS = UINT64_C(1) << 13,
  GODOTTSX_ENGINE_TYPED_CAPABILITY_STATIC_METHOD = UINT64_C(1) << 14,
  // Optional speed-only entry.  It is deliberately appended to the ABI
  // table so the existing typed ptrcall contract remains byte-for-byte
  // stable for compact/fallback consumers.
  GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE = UINT64_C(1) << 15,
  // Optional fixed-prefix bridge for vararg methods. No extra arguments are
  // supplied by this entry; it must never be used as a vararg ptrcall.
  GODOTTSX_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME = UINT64_C(1) << 16,
};

enum GodotTSXEngineTypedVarargSignatureV1 {
  GODOTTSX_ENGINE_TYPED_VARARG_STRING_NAME_VOID = 1,
  GODOTTSX_ENGINE_TYPED_VARARG_STRING_NAME_INT = 2,
};

enum GodotTSXEngineTypedValueKindV1 {
  GODOTTSX_ENGINE_TYPED_VALUE_VOID = 0,
  GODOTTSX_ENGINE_TYPED_VALUE_BOOL = 1,
  GODOTTSX_ENGINE_TYPED_VALUE_INT = 2,
  GODOTTSX_ENGINE_TYPED_VALUE_FLOAT = 3,
  GODOTTSX_ENGINE_TYPED_VALUE_OBJECT = 4,
  GODOTTSX_ENGINE_TYPED_VALUE_STRING = 5,
  GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME = 6,
  GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH = 7,
  GODOTTSX_ENGINE_TYPED_VALUE_RID = 8,
  GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE = 9,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2 = 10,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I = 11,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3 = 12,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I = 13,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4 = 14,
  GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I = 15,
  GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION = 16,
  GODOTTSX_ENGINE_TYPED_VALUE_PLANE = 17,
  GODOTTSX_ENGINE_TYPED_VALUE_BASIS = 18,
  GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D = 19,
  GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D = 20,
  GODOTTSX_ENGINE_TYPED_VALUE_RECT2 = 21,
  GODOTTSX_ENGINE_TYPED_VALUE_RECT2I = 22,
  GODOTTSX_ENGINE_TYPED_VALUE_AABB = 23,
  GODOTTSX_ENGINE_TYPED_VALUE_COLOR = 24,
  GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION = 25,
  GODOTTSX_ENGINE_TYPED_VALUE_VARIANT = 26,
  GODOTTSX_ENGINE_TYPED_VALUE_ARRAY = 27,
  GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY = 28,
  GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY = 29,
  GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY = 30,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY = 31,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY = 32,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY = 33,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY = 34,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY = 35,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY = 36,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY = 37,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY = 38,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY = 39,
  GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY = 40,
};

typedef struct GodotTSXEngineTypedMethodDescriptorV1 {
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
} GodotTSXEngineTypedMethodDescriptorV1;

typedef void *GodotTSXEngineObjectPtrV1;
typedef const void *GodotTSXEngineMethodHandleV1;

typedef GodotTSXEngineMethodHandleV1 (*GodotTSXEngineResolveMethodV1)(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    uint32_t signature);
typedef GodotTSXEngineMethodHandleV1 (*GodotTSXEngineResolveMethodDescriptorV1)(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 *descriptor);
typedef uint8_t (*GodotTSXEngineCallBoolArgVoidV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    uint8_t value);
typedef uint8_t (*GodotTSXEngineCallIntArgVoidV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    int64_t value);
typedef uint8_t (*GodotTSXEngineCallFloatArgVoidV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    double value);
typedef uint8_t (*GodotTSXEngineCallBoolReturnV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object);
typedef int64_t (*GodotTSXEngineCallIntReturnV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object);
typedef double (*GodotTSXEngineCallFloatReturnV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object);
typedef uint8_t (*GodotTSXEngineCallBoolArgDiscardV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    uint8_t value);
typedef uint8_t (*GodotTSXEngineCallIntArgDiscardV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    int64_t value);
typedef uint8_t (*GodotTSXEngineCallFloatArgDiscardV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    double value);
typedef uint8_t (*GodotTSXEngineCallRawPtrcallV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value);

enum GodotTSXEngineTypedPostCallTargetStatusV1 {
  GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_NOT_QUERIED = 0,
  GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_STATE = 1,
  GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_NATIVE_DESTROYED = 2,
  GODOTTSX_ENGINE_TYPED_POST_CALL_TARGET_QUERY_ERROR = 3,
};

typedef uint8_t (*GodotTSXEngineTypedPostCallTargetAliveV1)(
    void *context,
    GodotTSXObjectRecordV1 expected_binding);

typedef struct GodotTSXEngineTypedPostCallTargetV1 {
  uint32_t struct_size;
  uint32_t reserved;
  const GodotTSXObjectHostV1 *object_host;
  GodotTSXObjectHostSessionV1 object_host_session;
  GodotTSXEngineObjectPtrV1 object;
  GodotTSXObjectRecordV1 expected_binding;
  GodotTSXObjectBindingStateV1 *out_state;
  uint8_t *out_status;
  void *alive_context;
  GodotTSXEngineTypedPostCallTargetAliveV1 is_alive;
} GodotTSXEngineTypedPostCallTargetV1;

typedef uint8_t (*GodotTSXEngineCallRawPtrcallWithBindingStateV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value,
    const GodotTSXEngineTypedPostCallTargetV1 *targets,
    uint32_t target_count);

// argument is an owned native StringName borrowed for this synchronous call.
// int_return is null for the VOID signature. A nonzero return means the method
// was invoked, even when its business result or CallError reports an error.
// Zero is only permitted before invocation, so callers cannot execute twice.
typedef uint8_t (*GodotTSXEngineCallFixedVarargStringNameV1)(
    GodotTSXEngineMethodHandleV1 method,
    GodotTSXEngineObjectPtrV1 object,
    const void *argument,
    int64_t *int_return);

typedef struct GodotTSXEngineTypedHostV1 {
  uint32_t abi_version;
  uint32_t struct_size;
  uint64_t capabilities;
  GodotTSXEngineResolveMethodV1 resolve_method;
  GodotTSXEngineCallBoolArgVoidV1 call_bool_arg_void;
  GodotTSXEngineCallIntArgVoidV1 call_int_arg_void;
  GodotTSXEngineCallFloatArgVoidV1 call_float_arg_void;
  GodotTSXEngineCallBoolReturnV1 call_bool_return;
  GodotTSXEngineCallIntReturnV1 call_int_return;
  GodotTSXEngineCallFloatReturnV1 call_float_return;
  GodotTSXEngineCallBoolArgDiscardV1 call_bool_arg_discard;
  GodotTSXEngineCallIntArgDiscardV1 call_int_arg_discard;
  GodotTSXEngineCallFloatArgDiscardV1 call_float_arg_discard;
  GodotTSXEngineResolveMethodDescriptorV1 resolve_method_descriptor;
  GodotTSXEngineCallRawPtrcallV1 call_raw_ptrcall;
  GodotTSXEngineCallRawPtrcallWithBindingStateV1 call_raw_ptrcall_with_binding_state;
  // Keep all pre-existing offsets stable. Check capability and struct_size
  // before reading either appended pointer from an older Host table.
  GodotTSXEngineResolveMethodV1 resolve_vararg_method;
  GodotTSXEngineCallFixedVarargStringNameV1 call_fixed_vararg_string_name;
} GodotTSXEngineTypedHostV1;

typedef const GodotTSXEngineTypedHostV1 *(*GodotTSXGetEngineTypedHostV1)(void);

#ifdef __cplusplus
}
#endif
