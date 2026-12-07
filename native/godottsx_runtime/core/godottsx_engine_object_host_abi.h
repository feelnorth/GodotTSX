#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION 1u
#if defined(GODOTTSX_SHIPPING) && GODOTTSX_SHIPPING
#define GODOTTSX_ENGINE_OBJECT_HOST_INTERFACE_NAME "gd_native_object_host_v1"
#define GODOTTSX_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT "gdn-oh-v1-20260903"
#else
#define GODOTTSX_ENGINE_OBJECT_HOST_INTERFACE_NAME "godottsx_get_engine_object_host_v1"
#define GODOTTSX_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT "godottsx-engine-object-host-v1-explicit-non-ref-destroy-20260903"
#endif
#define GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MAJOR 4u
#define GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MINOR 6u

typedef void *GodotTSXObjectHostSessionV1;
typedef void *GodotTSXObjectRecordV1;
typedef void *GodotTSXEngineObjectV1;
typedef const void *GodotTSXEngineClassV1;

enum GodotTSXObjectHostCapabilityV1 {
  GODOTTSX_OBJECT_HOST_CAPABILITY_SESSION = UINT64_C(1) << 0,
  GODOTTSX_OBJECT_HOST_CAPABILITY_ATTACH_LOOKUP_DETACH = UINT64_C(1) << 1,
  GODOTTSX_OBJECT_HOST_CAPABILITY_NATIVE_FREE_CALLBACK = UINT64_C(1) << 2,
  GODOTTSX_OBJECT_HOST_CAPABILITY_REF_TRANSITION_CALLBACK = UINT64_C(1) << 3,
  GODOTTSX_OBJECT_HOST_CAPABILITY_CLASS_CONSTRUCT = UINT64_C(1) << 4,
  GODOTTSX_OBJECT_HOST_CAPABILITY_JS_OWNED_DESTROY = UINT64_C(1) << 5,
  GODOTTSX_OBJECT_HOST_CAPABILITY_CALLBACK_BARRIER = UINT64_C(1) << 6,
  GODOTTSX_OBJECT_HOST_CAPABILITY_OWNER_THREAD = UINT64_C(1) << 7,
  GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE = UINT64_C(1) << 8,
  GODOTTSX_OBJECT_HOST_CAPABILITY_DETACH_SUPPRESSION = UINT64_C(1) << 9,
  GODOTTSX_OBJECT_HOST_CAPABILITY_REFCOUNTED_RELEASE = UINT64_C(1) << 10,
  GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE_QUERY = UINT64_C(1) << 11,
  GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT = UINT64_C(1) << 12,
  GODOTTSX_OBJECT_HOST_CAPABILITY_RETAINED_REFCOUNTED_RELEASE = UINT64_C(1) << 13,
  GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCT_ATTACHED = UINT64_C(1) << 14,
  GODOTTSX_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY = UINT64_C(1) << 15,
};

enum GodotTSXObjectHostResultV1 {
  GODOTTSX_OBJECT_HOST_OK = 0,
  GODOTTSX_OBJECT_HOST_ATTACH_CREATED = 1,
  GODOTTSX_OBJECT_HOST_ATTACH_EXISTING = 2,
  GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT = 100,
  GODOTTSX_OBJECT_HOST_ERROR_ABI_MISMATCH = 101,
  GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD = 102,
  GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN = 103,
  GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_CLOSING = 104,
  GODOTTSX_OBJECT_HOST_ERROR_LIVE_BINDINGS = 105,
  GODOTTSX_OBJECT_HOST_ERROR_CALLBACKS_IN_FLIGHT = 106,
  GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH = 107,
  GODOTTSX_OBJECT_HOST_ERROR_ATTACH_REENTRANT = 108,
  GODOTTSX_OBJECT_HOST_ERROR_CLASS_NOT_FOUND = 109,
  GODOTTSX_OBJECT_HOST_ERROR_CONSTRUCT_FAILED = 110,
  GODOTTSX_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED = 111,
  GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED = 112,
  GODOTTSX_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING = 113,
  GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES = 114,
  GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_CALLBACK_MISSING = 115,
  GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED = 116,
  GODOTTSX_OBJECT_HOST_ERROR_CONSTRUCTION_ABORT_REJECTED = 117,
};

enum GodotTSXObjectOwnershipModeV1 {
  GODOTTSX_OBJECT_OWNERSHIP_ENGINE = 1,
  GODOTTSX_OBJECT_OWNERSHIP_JS = 2,
  GODOTTSX_OBJECT_OWNERSHIP_REFCOUNTED = 3,
  GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT = 4,
};

enum GodotTSXObjectBindingFlagV1 {
  GODOTTSX_OBJECT_BINDING_REFCOUNTED = UINT64_C(1) << 0,
  GODOTTSX_OBJECT_BINDING_NODE = UINT64_C(1) << 1,
  GODOTTSX_OBJECT_BINDING_NODE_ATTACHED = UINT64_C(1) << 2,
};

typedef struct GodotTSXObjectBindingStateV1 {
  uint32_t struct_size;
  uint32_t reserved;
  uint64_t flags;
  uint32_t reference_count;
  uint32_t reserved2;
  uint64_t object_id;
} GodotTSXObjectBindingStateV1;

typedef void (*GodotTSXObjectHostEnqueueNativeFreeV1)(
    void *runtime,
    GodotTSXObjectRecordV1 record,
    GodotTSXEngineObjectV1 object);
typedef void (*GodotTSXObjectHostEnqueueRefTransitionV1)(
    void *runtime,
    GodotTSXObjectRecordV1 record,
    uint8_t referenced);

typedef struct GodotTSXObjectHostCallbacksV1 {
  uint32_t struct_size;
  uint32_t abi_version;
  GodotTSXObjectHostEnqueueNativeFreeV1 enqueue_native_free;
  GodotTSXObjectHostEnqueueRefTransitionV1 enqueue_ref_transition;
} GodotTSXObjectHostCallbacksV1;

typedef struct GodotTSXObjectHostV1 {
  uint32_t struct_size;
  uint32_t abi_version;
  uint64_t capabilities;
  const char *build_fingerprint;
  uint32_t godot_version_major;
  uint32_t godot_version_minor;
  uint32_t godot_version_patch;
  uint32_t reserved;
  GodotTSXObjectHostSessionV1 (*open_session)(
      void *runtime,
      const GodotTSXObjectHostCallbacksV1 *callbacks);
  uint32_t (*begin_close)(GodotTSXObjectHostSessionV1 session);
  uint32_t (*finish_close)(GodotTSXObjectHostSessionV1 session);
  GodotTSXEngineClassV1 (*resolve_class)(const char *class_name);
  GodotTSXEngineObjectV1 (*construct)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineClassV1 class_handle);
  uint32_t (*abort_constructed)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected_or_null);
  uint32_t (*attach)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 candidate,
      GodotTSXObjectRecordV1 *actual,
      GodotTSXObjectBindingStateV1 *state);
  GodotTSXObjectRecordV1 (*lookup)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object);
  uint32_t (*detach)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected);
  uint32_t (*destroy)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected,
      uint32_t ownership_mode);
  uint32_t (*release_refcounted)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected);
  uint32_t (*release_retained_refcounted)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected_or_null,
      uint8_t *out_native_destroyed);
  uint32_t (*query_binding_state)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineObjectV1 object,
      GodotTSXObjectRecordV1 expected,
      GodotTSXObjectBindingStateV1 *state);
  uint64_t (*live_binding_count)(GodotTSXObjectHostSessionV1 session);
  uint64_t (*callback_in_flight_count)(GodotTSXObjectHostSessionV1 session);
  uint32_t (*construct_attached)(
      GodotTSXObjectHostSessionV1 session,
      GodotTSXEngineClassV1 class_handle,
      GodotTSXObjectRecordV1 candidate,
      GodotTSXEngineObjectV1 *object,
      GodotTSXObjectBindingStateV1 *state);
} GodotTSXObjectHostV1;

typedef const GodotTSXObjectHostV1 *(*GodotTSXGetEngineObjectHostV1)(void);

#ifdef __cplusplus
}
#endif
