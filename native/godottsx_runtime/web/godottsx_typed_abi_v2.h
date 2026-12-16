#pragma once

#include <cstddef>
#include <cstdint>

namespace godot {

class GodotTSXTypedBindingRegistry;

static constexpr uint32_t GODOTTSX_TYPED_ABI_V2_VERSION = 2;
static constexpr uint32_t GODOTTSX_TYPED_ABI_V2_MAGIC = 0x3242534aU;
static constexpr uint32_t GODOTTSX_TYPED_ABI_V2_MAX_BATCH = 1024;

enum GodotTSXTypedAbiV2Capability : uint32_t {
  JSB_TYPED_ABI_CAP_DISPATCH_V2 = 1u << 0,
  JSB_TYPED_ABI_CAP_CONTAINER_BATCH_READ = 1u << 1,
  JSB_TYPED_ABI_CAP_CONTAINER_BATCH_WRITE = 1u << 2,
  JSB_TYPED_ABI_CAP_CONTAINER_RELEASE = 1u << 3,
  JSB_TYPED_ABI_CAP_MUTATION_RECORDS = 1u << 4,
  JSB_TYPED_ABI_CAP_RUNTIME_SESSIONS = 1u << 5,
  JSB_TYPED_ABI_CAP_LINEAR_MEMORY = 1u << 6,
  JSB_TYPED_ABI_CAP_RESUMABLE_RESPONSE = 1u << 7,
  JSB_TYPED_ABI_CAP_ALL = (1u << 8) - 1u,
};

enum GodotTSXTypedAbiV2Status : int32_t {
  JSB_TYPED_ABI_OK = 0,
  JSB_TYPED_ABI_INVALID_ARGUMENT = -1,
  JSB_TYPED_ABI_BOUNDS = -2,
  JSB_TYPED_ABI_ALIGNMENT = -3,
  JSB_TYPED_ABI_VERSION_MISMATCH = -4,
  JSB_TYPED_ABI_RUNTIME_NOT_FOUND = -5,
  JSB_TYPED_ABI_RUNTIME_STALE = -6,
  JSB_TYPED_ABI_COUNT_LIMIT = -7,
  JSB_TYPED_ABI_TYPE_MISMATCH = -8,
  JSB_TYPED_ABI_METHOD_FAILED = -9,
  JSB_TYPED_ABI_RESPONSE_TOO_SMALL = -10,
  JSB_TYPED_ABI_CONTAINER_FAILED = -11,
  JSB_TYPED_ABI_MUTATION_FAILED = -12,
  JSB_TYPED_ABI_OBJECT_DISPOSED = -13,
};

enum GodotTSXTypedAbiV2ValueKind : uint32_t {
  JSB_TYPED_ABI_VALUE_NIL = 0,
  JSB_TYPED_ABI_VALUE_BOOL = 1,
  JSB_TYPED_ABI_VALUE_INT = 2,
  JSB_TYPED_ABI_VALUE_FLOAT = 3,
  JSB_TYPED_ABI_VALUE_STRING = 4,
  JSB_TYPED_ABI_VALUE_VECTOR2 = 19,
  JSB_TYPED_ABI_VALUE_VECTOR3 = 20,
  JSB_TYPED_ABI_VALUE_COLOR = 21,
  JSB_TYPED_ABI_VALUE_VECTOR4 = 22,
  JSB_TYPED_ABI_VALUE_QUATERNION = 23,
  JSB_TYPED_ABI_VALUE_BASIS = 24,
  JSB_TYPED_ABI_VALUE_TRANSFORM3D = 25,
  JSB_TYPED_ABI_VALUE_RECT2 = 26,
  JSB_TYPED_ABI_VALUE_VECTOR2I = 27,
  JSB_TYPED_ABI_VALUE_VECTOR3I = 28,
  JSB_TYPED_ABI_VALUE_VECTOR4I = 29,
  JSB_TYPED_ABI_VALUE_OBJECT_HANDLE = 30,
  JSB_TYPED_ABI_VALUE_RECT2I = 31,
  JSB_TYPED_ABI_VALUE_AABB = 32,
  JSB_TYPED_ABI_VALUE_PLANE = 33,
  JSB_TYPED_ABI_VALUE_TRANSFORM2D = 34,
  JSB_TYPED_ABI_VALUE_PROJECTION = 35,
  JSB_TYPED_ABI_VALUE_RID = 36,
  JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY = 37,
  JSB_TYPED_ABI_VALUE_PACKED_INT32_ARRAY = 38,
  JSB_TYPED_ABI_VALUE_PACKED_INT64_ARRAY = 39,
  JSB_TYPED_ABI_VALUE_PACKED_FLOAT32_ARRAY = 40,
  JSB_TYPED_ABI_VALUE_PACKED_FLOAT64_ARRAY = 41,
  JSB_TYPED_ABI_VALUE_PACKED_STRING_ARRAY = 42,
  JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY = 43,
  JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY = 44,
  JSB_TYPED_ABI_VALUE_PACKED_COLOR_ARRAY = 45,
  JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY = 46,
  JSB_TYPED_ABI_VALUE_VARIANT_HANDLE = 64,
};

enum GodotTSXTypedAbiV2DispatchOperation : uint32_t {
  JSB_TYPED_DISPATCH_METHOD = 1,
  JSB_TYPED_DISPATCH_CONSTRUCTOR = 2,
  JSB_TYPED_DISPATCH_PROPERTY_GET = 3,
  JSB_TYPED_DISPATCH_PROPERTY_SET = 4,
  JSB_TYPED_DISPATCH_SIGNAL_CONNECT = 5,
  JSB_TYPED_DISPATCH_UTILITY = 6,
  JSB_TYPED_DISPATCH_BUILTIN = 7,
  JSB_TYPED_DISPATCH_OBJECT_RELEASE = 8,
  JSB_TYPED_DISPATCH_SINGLETON_METHOD = 9,
  JSB_TYPED_DISPATCH_STATIC_METHOD = 10,
};

enum GodotTSXTypedAbiV2ContainerOperation : uint32_t {
  JSB_TYPED_CONTAINER_SIZE = 1,
  JSB_TYPED_CONTAINER_GET_INDEX = 2,
  JSB_TYPED_CONTAINER_GET_KEY = 3,
  JSB_TYPED_CONTAINER_ITERATE = 4,
  JSB_TYPED_CONTAINER_SET_INDEX = 5,
  JSB_TYPED_CONTAINER_SET_KEY = 6,
  JSB_TYPED_CONTAINER_PUSH = 7,
  JSB_TYPED_CONTAINER_ERASE = 8,
  JSB_TYPED_CONTAINER_DUPLICATE = 9,
  JSB_TYPED_CONTAINER_HAS_KEY = 10,
  JSB_TYPED_CONTAINER_CREATE_PACKED = 11,
  JSB_TYPED_CONTAINER_RELEASE = 12,
  JSB_TYPED_CONTAINER_CREATE_CONTAINER = 13,
  JSB_TYPED_CONTAINER_CLEAR = 14,
};

#pragma pack(push, 1)
struct GodotTSXTypedAbiV2ValueDescriptor {
  uint32_t kind;
  uint32_t flags;
  uint32_t payload_offset;
  uint32_t payload_size;
  union {
    struct {
      uint32_t runtime_id;
      uint32_t slot;
      uint32_t generation;
      uint32_t kind;
    } handle;
    struct {
      uint32_t low;
      uint32_t high;
      uint32_t reserved[2];
    } integer;
  } data;
  double scalar[4];
};

struct GodotTSXTypedAbiV2DispatchRequest {
  uint32_t magic;
  uint32_t version;
  uint32_t runtime_id;
  uint32_t operation;
  uint32_t class_id;
  uint32_t method_id;
  uint64_t object_handle;
  uint32_t argument_count;
  uint32_t arguments_offset;
  uint32_t reserved[6];
};

struct GodotTSXTypedAbiV2Response {
  uint32_t magic;
  uint32_t version;
  int32_t status;
  uint32_t error_code;
  union {
    struct {
      uint32_t value_offset;
      uint32_t mutation_count;
      uint32_t mutations_offset;
      uint32_t bytes_written;
    } success;
    struct {
      uint32_t required_bytes;
      uint32_t continuation_id;
      uint32_t reserved;
      uint32_t bytes_written;
    } resize;
  } data;
};

struct GodotTSXTypedAbiV2MutationRecord {
  uint32_t argument_index;
  uint32_t reserved;
  GodotTSXTypedAbiV2ValueDescriptor value;
};

struct GodotTSXTypedAbiV2ContainerBatchRequest {
  uint32_t magic;
  uint32_t version;
  uint32_t runtime_id;
  uint32_t operation_count;
  uint32_t operations_offset;
  uint32_t reserved[3];
};

struct GodotTSXTypedAbiV2ContainerOperationRecord {
  uint32_t operation;
  uint32_t result_index;
  uint32_t container_runtime_id;
  uint32_t container_slot;
  uint32_t container_generation;
  uint32_t container_kind;
  GodotTSXTypedAbiV2ValueDescriptor key;
  GodotTSXTypedAbiV2ValueDescriptor value;
};
#pragma pack(pop)

static_assert(sizeof(GodotTSXTypedAbiV2ValueDescriptor) == 64, "Typed ABI v2 value descriptor layout changed.");
static_assert(sizeof(GodotTSXTypedAbiV2DispatchRequest) == 64, "Typed ABI v2 dispatch request layout changed.");
static_assert(sizeof(GodotTSXTypedAbiV2Response) == 32, "Typed ABI v2 response layout changed.");
static_assert(sizeof(GodotTSXTypedAbiV2MutationRecord) == 72, "Typed ABI v2 mutation layout changed.");

uint32_t godottsx_web_typed_abi_register_runtime(GodotTSXTypedBindingRegistry *registry);
void godottsx_web_typed_abi_unregister_runtime(uint32_t runtime_id, GodotTSXTypedBindingRegistry *registry);
GodotTSXTypedBindingRegistry *godottsx_web_typed_abi_resolve_registry(uint32_t runtime_id);

} // namespace godot

extern "C" {

uint32_t godottsx_typed_abi_version();
uint32_t godottsx_typed_abi_capabilities();
uint32_t godottsx_typed_abi_runtime_id();
uintptr_t godottsx_typed_abi_alloc(uint32_t size);
void godottsx_typed_abi_free(uintptr_t pointer);
int32_t godottsx_typed_abi_dispatch_v2(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size);
int32_t godottsx_typed_abi_resume_v2(
    uint32_t runtime_id,
    uint32_t continuation_id,
    uint8_t *response,
    uint32_t response_size);
int32_t godottsx_typed_abi_discard_v2(uint32_t runtime_id, uint32_t continuation_id);
int32_t godottsx_typed_container_batch_read(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size);
int32_t godottsx_typed_container_batch_write(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size);
}
