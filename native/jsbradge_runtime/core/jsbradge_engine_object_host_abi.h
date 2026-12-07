#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define JSBRADGE_ENGINE_OBJECT_HOST_ABI_VERSION 1u
#if defined(JSBRADGE_SHIPPING) && JSBRADGE_SHIPPING
#define JSBRADGE_ENGINE_OBJECT_HOST_INTERFACE_NAME "gd_native_object_host_v1"
#define JSBRADGE_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT "gdn-oh-v1-20260903"
#else
#define JSBRADGE_ENGINE_OBJECT_HOST_INTERFACE_NAME "jsbradge_get_engine_object_host_v1"
#define JSBRADGE_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT "jsbradge-engine-object-host-v1-explicit-non-ref-destroy-20260903"
#endif
#define JSBRADGE_ENGINE_OBJECT_HOST_GODOT_MAJOR 4u
#define JSBRADGE_ENGINE_OBJECT_HOST_GODOT_MINOR 6u

typedef void *JsBradgeObjectHostSessionV1;
typedef void *JsBradgeObjectRecordV1;
typedef void *JsBradgeEngineObjectV1;
typedef const void *JsBradgeEngineClassV1;

enum JsBradgeObjectHostCapabilityV1 {
  JSBRADGE_OBJECT_HOST_CAPABILITY_SESSION = UINT64_C(1) << 0,
  JSBRADGE_OBJECT_HOST_CAPABILITY_ATTACH_LOOKUP_DETACH = UINT64_C(1) << 1,
  JSBRADGE_OBJECT_HOST_CAPABILITY_NATIVE_FREE_CALLBACK = UINT64_C(1) << 2,
  JSBRADGE_OBJECT_HOST_CAPABILITY_REF_TRANSITION_CALLBACK = UINT64_C(1) << 3,
  JSBRADGE_OBJECT_HOST_CAPABILITY_CLASS_CONSTRUCT = UINT64_C(1) << 4,
  JSBRADGE_OBJECT_HOST_CAPABILITY_JS_OWNED_DESTROY = UINT64_C(1) << 5,
  JSBRADGE_OBJECT_HOST_CAPABILITY_CALLBACK_BARRIER = UINT64_C(1) << 6,
  JSBRADGE_OBJECT_HOST_CAPABILITY_OWNER_THREAD = UINT64_C(1) << 7,
  JSBRADGE_OBJECT_HOST_CAPABILITY_BINDING_STATE = UINT64_C(1) << 8,
  JSBRADGE_OBJECT_HOST_CAPABILITY_DETACH_SUPPRESSION = UINT64_C(1) << 9,
  JSBRADGE_OBJECT_HOST_CAPABILITY_REFCOUNTED_RELEASE = UINT64_C(1) << 10,
  JSBRADGE_OBJECT_HOST_CAPABILITY_BINDING_STATE_QUERY = UINT64_C(1) << 11,
  JSBRADGE_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT = UINT64_C(1) << 12,
  JSBRADGE_OBJECT_HOST_CAPABILITY_RETAINED_REFCOUNTED_RELEASE = UINT64_C(1) << 13,
  JSBRADGE_OBJECT_HOST_CAPABILITY_CONSTRUCT_ATTACHED = UINT64_C(1) << 14,
  JSBRADGE_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY = UINT64_C(1) << 15,
};

enum JsBradgeObjectHostResultV1 {
  JSBRADGE_OBJECT_HOST_OK = 0,
  JSBRADGE_OBJECT_HOST_ATTACH_CREATED = 1,
  JSBRADGE_OBJECT_HOST_ATTACH_EXISTING = 2,
  JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT = 100,
  JSBRADGE_OBJECT_HOST_ERROR_ABI_MISMATCH = 101,
  JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD = 102,
  JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN = 103,
  JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_CLOSING = 104,
  JSBRADGE_OBJECT_HOST_ERROR_LIVE_BINDINGS = 105,
  JSBRADGE_OBJECT_HOST_ERROR_CALLBACKS_IN_FLIGHT = 106,
  JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH = 107,
  JSBRADGE_OBJECT_HOST_ERROR_ATTACH_REENTRANT = 108,
  JSBRADGE_OBJECT_HOST_ERROR_CLASS_NOT_FOUND = 109,
  JSBRADGE_OBJECT_HOST_ERROR_CONSTRUCT_FAILED = 110,
  JSBRADGE_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED = 111,
  JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED = 112,
  JSBRADGE_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING = 113,
  JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES = 114,
  JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_CALLBACK_MISSING = 115,
  JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED = 116,
  JSBRADGE_OBJECT_HOST_ERROR_CONSTRUCTION_ABORT_REJECTED = 117,
};

enum JsBradgeObjectOwnershipModeV1 {
  JSBRADGE_OBJECT_OWNERSHIP_ENGINE = 1,
  JSBRADGE_OBJECT_OWNERSHIP_JS = 2,
  JSBRADGE_OBJECT_OWNERSHIP_REFCOUNTED = 3,
  JSBRADGE_OBJECT_OWNERSHIP_EXPLICIT = 4,
};

enum JsBradgeObjectBindingFlagV1 {
  JSBRADGE_OBJECT_BINDING_REFCOUNTED = UINT64_C(1) << 0,
  JSBRADGE_OBJECT_BINDING_NODE = UINT64_C(1) << 1,
  JSBRADGE_OBJECT_BINDING_NODE_ATTACHED = UINT64_C(1) << 2,
};

typedef struct JsBradgeObjectBindingStateV1 {
  uint32_t struct_size;
  uint32_t reserved;
  uint64_t flags;
  uint32_t reference_count;
  uint32_t reserved2;
  uint64_t object_id;
} JsBradgeObjectBindingStateV1;

typedef void (*JsBradgeObjectHostEnqueueNativeFreeV1)(
    void *runtime,
    JsBradgeObjectRecordV1 record,
    JsBradgeEngineObjectV1 object);
typedef void (*JsBradgeObjectHostEnqueueRefTransitionV1)(
    void *runtime,
    JsBradgeObjectRecordV1 record,
    uint8_t referenced);

typedef struct JsBradgeObjectHostCallbacksV1 {
  uint32_t struct_size;
  uint32_t abi_version;
  JsBradgeObjectHostEnqueueNativeFreeV1 enqueue_native_free;
  JsBradgeObjectHostEnqueueRefTransitionV1 enqueue_ref_transition;
} JsBradgeObjectHostCallbacksV1;

typedef struct JsBradgeObjectHostV1 {
  uint32_t struct_size;
  uint32_t abi_version;
  uint64_t capabilities;
  const char *build_fingerprint;
  uint32_t godot_version_major;
  uint32_t godot_version_minor;
  uint32_t godot_version_patch;
  uint32_t reserved;
  JsBradgeObjectHostSessionV1 (*open_session)(
      void *runtime,
      const JsBradgeObjectHostCallbacksV1 *callbacks);
  uint32_t (*begin_close)(JsBradgeObjectHostSessionV1 session);
  uint32_t (*finish_close)(JsBradgeObjectHostSessionV1 session);
  JsBradgeEngineClassV1 (*resolve_class)(const char *class_name);
  JsBradgeEngineObjectV1 (*construct)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineClassV1 class_handle);
  uint32_t (*abort_constructed)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected_or_null);
  uint32_t (*attach)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 candidate,
      JsBradgeObjectRecordV1 *actual,
      JsBradgeObjectBindingStateV1 *state);
  JsBradgeObjectRecordV1 (*lookup)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object);
  uint32_t (*detach)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected);
  uint32_t (*destroy)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected,
      uint32_t ownership_mode);
  uint32_t (*release_refcounted)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected);
  uint32_t (*release_retained_refcounted)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected_or_null,
      uint8_t *out_native_destroyed);
  uint32_t (*query_binding_state)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineObjectV1 object,
      JsBradgeObjectRecordV1 expected,
      JsBradgeObjectBindingStateV1 *state);
  uint64_t (*live_binding_count)(JsBradgeObjectHostSessionV1 session);
  uint64_t (*callback_in_flight_count)(JsBradgeObjectHostSessionV1 session);
  uint32_t (*construct_attached)(
      JsBradgeObjectHostSessionV1 session,
      JsBradgeEngineClassV1 class_handle,
      JsBradgeObjectRecordV1 candidate,
      JsBradgeEngineObjectV1 *object,
      JsBradgeObjectBindingStateV1 *state);
} JsBradgeObjectHostV1;

typedef const JsBradgeObjectHostV1 *(*JsBradgeGetEngineObjectHostV1)(void);

#ifdef __cplusplus
}
#endif
