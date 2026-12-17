#include "godottsx_typed_abi_v2.h"
#include "web_compact_bindings.h"

#include "godottsx_typed_binding_registry.h"
#include "godottsx_typed_call_frame.h"
#include "godottsx_typed_class_id.h"
#include "godottsx_typed_handles.h"
#include "godottsx_typed_value_codec.h"
#include "godottsx_variant_cell_store.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <unordered_map>
#include <vector>

#if defined(__EMSCRIPTEN__)
#include <emscripten/heap.h>
#endif

namespace godot {
namespace {

constexpr uint32_t GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES = 256u * 1024u * 1024u;
constexpr size_t GODOTTSX_TYPED_ABI_V2_MAX_PENDING_RESPONSES = 8u;

struct TypedAbiRuntimeSession {
  std::mutex mutex;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t runtime_id = 0;
  uint32_t next_continuation_id = 1;
  uint64_t pending_response_bytes = 0;
  std::unordered_map<uint32_t, std::vector<uint8_t>> pending_responses;
};

std::mutex session_map_mutex;
std::unordered_map<uint32_t, std::shared_ptr<TypedAbiRuntimeSession>> sessions;
uint32_t s_fast_single_runtime_id = 0;
GodotTSXTypedBindingRegistry *s_fast_single_registry = nullptr;

template <typename T>
bool read_wire(const uint8_t *base, uint32_t size, uint32_t offset, T &out_value) {
  if (offset > size || sizeof(T) > size - offset) {
    return false;
  }
  std::memcpy(&out_value, base + offset, sizeof(T));
  return true;
}

template <typename T>
bool write_wire(uint8_t *base, uint32_t size, uint32_t offset, const T &value) {
  if (offset > size || sizeof(T) > size - offset) {
    return false;
  }
  std::memcpy(base + offset, &value, sizeof(T));
  return true;
}

bool checked_span(uint32_t offset, uint32_t count, uint32_t stride, uint32_t size) {
  if (count > GODOTTSX_TYPED_ABI_V2_MAX_BATCH) {
    return false;
  }
  const uint64_t bytes = uint64_t(count) * uint64_t(stride);
  return offset <= size && bytes <= uint64_t(size - offset);
}

int32_t validate_linear_memory(const void *pointer, uint32_t size, uint32_t alignment) {
  if (pointer == nullptr || alignment == 0) {
    return JSB_TYPED_ABI_INVALID_ARGUMENT;
  }
  const uintptr_t address = reinterpret_cast<uintptr_t>(pointer);
  if ((address & uintptr_t(alignment - 1u)) != 0) {
    return JSB_TYPED_ABI_ALIGNMENT;
  }
  if (size > UINTPTR_MAX - address) {
    return JSB_TYPED_ABI_BOUNDS;
  }
#if defined(__EMSCRIPTEN__)
  return address + size <= emscripten_get_heap_size() ? JSB_TYPED_ABI_OK : JSB_TYPED_ABI_BOUNDS;
#else
  return JSB_TYPED_ABI_OK;
#endif
}

std::shared_ptr<TypedAbiRuntimeSession> resolve_session(uint32_t runtime_id) {
  std::lock_guard<std::mutex> lock(session_map_mutex);
  const auto found = sessions.find(runtime_id);
  return found == sessions.end() ? nullptr : found->second;
}

template <typename Fn>
inline int32_t with_registry(uint32_t runtime_id, Fn &&callback) {
  if (runtime_id != 0 && runtime_id == s_fast_single_runtime_id && s_fast_single_registry != nullptr) {
    return callback(*s_fast_single_registry);
  }
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) {
    return JSB_TYPED_ABI_RUNTIME_NOT_FOUND;
  }
  GodotTSXTypedBindingRegistry *registry = nullptr;
  {
    std::lock_guard<std::mutex> lock(session->mutex);
    if (session->registry == nullptr || session->runtime_id != runtime_id) {
      return JSB_TYPED_ABI_RUNTIME_STALE;
    }
    registry = session->registry;
  }
  // Godot Web invokes the ABI on the runtime owner thread. Do not keep the
  // session lock across a Godot call because disposal can be re-entrant.
  return callback(*registry);
}

int32_t stage_pending_response(
    uint32_t runtime_id,
    std::vector<uint8_t> &&encoded,
    uint8_t *response,
    uint32_t response_size) {
  if (encoded.size() <= response_size) {
    std::memcpy(response, encoded.data(), encoded.size());
    return JSB_TYPED_ABI_OK;
  }
  if (response_size < sizeof(GodotTSXTypedAbiV2Response) ||
      encoded.size() > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES) {
    return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  }
  const uint32_t required_bytes = static_cast<uint32_t>(encoded.size());
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) {
    return JSB_TYPED_ABI_RUNTIME_NOT_FOUND;
  }

  uint32_t continuation_id = 0;
  {
    std::lock_guard<std::mutex> lock(session->mutex);
    if (session->registry == nullptr || session->runtime_id != runtime_id) {
      return JSB_TYPED_ABI_RUNTIME_STALE;
    }
    if (session->pending_responses.size() >= GODOTTSX_TYPED_ABI_V2_MAX_PENDING_RESPONSES ||
        session->pending_response_bytes + encoded.size() > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES) {
      return JSB_TYPED_ABI_COUNT_LIMIT;
    }
    do {
      continuation_id = session->next_continuation_id++;
      if (session->next_continuation_id == 0) {
        session->next_continuation_id = 1;
      }
    } while (continuation_id == 0 || session->pending_responses.find(continuation_id) != session->pending_responses.end());
    session->pending_response_bytes += encoded.size();
    session->pending_responses.emplace(continuation_id, std::move(encoded));
  }

  GodotTSXTypedAbiV2Response resize_header;
  std::memset(&resize_header, 0, sizeof(resize_header));
  resize_header.magic = GODOTTSX_TYPED_ABI_V2_MAGIC;
  resize_header.version = GODOTTSX_TYPED_ABI_V2_VERSION;
  resize_header.status = JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  resize_header.data.resize.required_bytes = required_bytes;
  resize_header.data.resize.continuation_id = continuation_id;
  resize_header.data.resize.bytes_written = sizeof(GodotTSXTypedAbiV2Response);
  std::memset(response, 0, response_size);
  write_wire(response, response_size, 0, resize_header);
  return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
}

struct ContainerResponseReservation {
  std::shared_ptr<TypedAbiRuntimeSession> session;
  uint32_t continuation_id = 0;
  uint32_t required_bytes = 0;
  bool pending = false;
  bool active = false;
};

int32_t reserve_container_response(
    uint32_t runtime_id,
    uint32_t required_bytes,
    uint32_t response_size,
    ContainerResponseReservation &out_reservation) {
  if (required_bytes <= response_size) {
    out_reservation.required_bytes = required_bytes;
    out_reservation.active = true;
    return JSB_TYPED_ABI_OK;
  }
  if (response_size < sizeof(GodotTSXTypedAbiV2Response) ||
      required_bytes > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES) {
    return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  }
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) return JSB_TYPED_ABI_RUNTIME_NOT_FOUND;

  std::lock_guard<std::mutex> lock(session->mutex);
  if (session->registry == nullptr || session->runtime_id != runtime_id) {
    return JSB_TYPED_ABI_RUNTIME_STALE;
  }
  if (session->pending_responses.size() >= GODOTTSX_TYPED_ABI_V2_MAX_PENDING_RESPONSES ||
      session->pending_response_bytes + required_bytes > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES) {
    return JSB_TYPED_ABI_COUNT_LIMIT;
  }
  uint32_t continuation_id = 0;
  do {
    continuation_id = session->next_continuation_id++;
    if (session->next_continuation_id == 0) session->next_continuation_id = 1;
  } while (continuation_id == 0 || session->pending_responses.find(continuation_id) != session->pending_responses.end());
  session->pending_responses.emplace(continuation_id, std::vector<uint8_t>());
  session->pending_response_bytes += required_bytes;
  out_reservation.session = session;
  out_reservation.continuation_id = continuation_id;
  out_reservation.required_bytes = required_bytes;
  out_reservation.pending = true;
  out_reservation.active = true;
  return JSB_TYPED_ABI_OK;
}

void cancel_container_response(ContainerResponseReservation &reservation) {
  if (!reservation.active) return;
  if (reservation.pending && reservation.session) {
    std::lock_guard<std::mutex> lock(reservation.session->mutex);
    reservation.session->pending_responses.erase(reservation.continuation_id);
    reservation.session->pending_response_bytes -= reservation.required_bytes;
  }
  reservation.active = false;
}

int32_t publish_container_response(
    ContainerResponseReservation &reservation,
    std::vector<uint8_t> &&encoded,
    uint8_t *response,
    uint32_t response_size) {
  if (!reservation.active || encoded.size() != reservation.required_bytes) {
    return JSB_TYPED_ABI_CONTAINER_FAILED;
  }
  if (!reservation.pending) {
    std::memcpy(response, encoded.data(), encoded.size());
    reservation.active = false;
    return JSB_TYPED_ABI_OK;
  }
  {
    std::lock_guard<std::mutex> lock(reservation.session->mutex);
    const auto found = reservation.session->pending_responses.find(reservation.continuation_id);
    if (found == reservation.session->pending_responses.end()) return JSB_TYPED_ABI_RUNTIME_STALE;
    found->second = std::move(encoded);
  }
  GodotTSXTypedAbiV2Response resize_header;
  std::memset(&resize_header, 0, sizeof(resize_header));
  resize_header.magic = GODOTTSX_TYPED_ABI_V2_MAGIC;
  resize_header.version = GODOTTSX_TYPED_ABI_V2_VERSION;
  resize_header.status = JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  resize_header.data.resize.required_bytes = reservation.required_bytes;
  resize_header.data.resize.continuation_id = reservation.continuation_id;
  resize_header.data.resize.bytes_written = sizeof(GodotTSXTypedAbiV2Response);
  std::memset(response, 0, response_size);
  const bool written = write_wire(response, response_size, 0, resize_header);
  reservation.active = false;
  return written ? JSB_TYPED_ABI_RESPONSE_TOO_SMALL : JSB_TYPED_ABI_CONTAINER_FAILED;
}

GodotTSXTypedAbiV2Status cell_error_to_status(GodotTSXVariantCellError error) {
  switch (error) {
    case JSB_VARIANT_CELL_OK:
      return JSB_TYPED_ABI_OK;
    case JSB_VARIANT_CELL_WRONG_RUNTIME:
    case JSB_VARIANT_CELL_STALE_HANDLE:
    case JSB_VARIANT_CELL_STORE_DISPOSED:
      return JSB_TYPED_ABI_RUNTIME_STALE;
    case JSB_VARIANT_CELL_WRONG_KIND:
    case JSB_VARIANT_CELL_TYPE_MISMATCH:
      return JSB_TYPED_ABI_TYPE_MISMATCH;
    case JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS:
      return JSB_TYPED_ABI_BOUNDS;
    default:
      return JSB_TYPED_ABI_CONTAINER_FAILED;
  }
}

GodotTSXTypedAbiV2Status typed_error_to_status(GodotTSXTypedError error) {
  switch (error) {
    case GodotTSXTypedError::OK:
      return JSB_TYPED_ABI_OK;
    case GodotTSXTypedError::JSB_TYPE_MISMATCH:
      return JSB_TYPED_ABI_TYPE_MISMATCH;
    case GodotTSXTypedError::JSB_OBJECT_DISPOSED:
      return JSB_TYPED_ABI_OBJECT_DISPOSED;
    default:
      return JSB_TYPED_ABI_METHOD_FAILED;
  }
}

GodotTSXTypedCallResult make_bool_result(bool value) {
  GodotTSXTypedCallResult result;
  result.value.kind = GodotTSXTypedReturnKind::BOOL;
  result.value.typed = GodotTSXTypedValueCodec::encode_bool(value);
  return result;
}

bool checked_response_size_add(uint64_t &total, uint64_t bytes) {
  if (bytes > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES ||
      total > GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES - bytes) {
    return false;
  }
  total += bytes;
  return true;
}

bool typed_value_payload_size(const GodotTSXTypedValue &typed, uint64_t &out_bytes) {
  out_bytes = 0;
  switch (typed.kind) {
    case GodotTSXTypedValueKind::STRING:
      out_bytes = static_cast<uint64_t>(std::max<int64_t>(0, typed.string_value.utf8().length()));
      return out_bytes <= GODOTTSX_TYPED_ABI_V2_MAX_RESPONSE_BYTES;
    case GodotTSXTypedValueKind::AABB:
    case GodotTSXTypedValueKind::TRANSFORM2D:
      out_bytes = 6u * sizeof(double);
      return true;
    case GodotTSXTypedValueKind::BASIS:
      out_bytes = 9u * sizeof(double);
      return true;
    case GodotTSXTypedValueKind::TRANSFORM3D:
      out_bytes = 12u * sizeof(double);
      return true;
    case GodotTSXTypedValueKind::PROJECTION:
      out_bytes = 16u * sizeof(double);
      return true;
    case GodotTSXTypedValueKind::PACKED_BYTE_ARRAY:
    case GodotTSXTypedValueKind::PACKED_INT32_ARRAY:
    case GodotTSXTypedValueKind::PACKED_INT64_ARRAY:
    case GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY:
    case GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY:
    case GodotTSXTypedValueKind::PACKED_STRING_ARRAY:
    case GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY:
    case GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY:
    case GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY:
    case GodotTSXTypedValueKind::PACKED_COLOR_ARRAY:
      return true;
    default:
      return true;
  }
}

Variant call_result_variant(const GodotTSXTypedCallResult &result) {
  return result.value.kind == GodotTSXTypedReturnKind::VARIANT_SLOW_PATH
      ? result.value.variant_slow_path
      : GodotTSXTypedValueCodec::to_variant(result.value.typed);
}

bool variant_payload_size(const Variant &value, uint64_t &out_bytes) {
  GodotTSXTypedValue typed;
  if (!GodotTSXTypedValueCodec::from_variant(value, typed)) {
    out_bytes = 0;
    return true;
  }
  return typed_value_payload_size(typed, out_bytes);
}

bool payload_span(
    const GodotTSXTypedAbiV2ValueDescriptor &wire,
    uint32_t request_size,
    uint32_t element_size,
    uint32_t &out_count) {
  if (element_size == 0 || wire.payload_offset > request_size || wire.payload_size > request_size - wire.payload_offset ||
      wire.payload_size % element_size != 0) {
    return false;
  }
  out_count = wire.payload_size / element_size;
  return out_count <= 1024u * 1024u;
}

bool read_f64_payload(
    const GodotTSXTypedAbiV2ValueDescriptor &wire,
    const uint8_t *request,
    uint32_t request_size,
    uint32_t expected_count,
    std::vector<double> &out_values) {
  uint32_t count = 0;
  if (!payload_span(wire, request_size, sizeof(double), count) || count != expected_count) {
    return false;
  }
  out_values.resize(count);
  if (count > 0) {
    std::memcpy(out_values.data(), request + wire.payload_offset, wire.payload_size);
  }
  return true;
}

template <typename T>
bool read_packed_payload(
    const GodotTSXTypedAbiV2ValueDescriptor &wire,
    const uint8_t *request,
    uint32_t request_size,
    std::vector<T> &out_values) {
  uint32_t count = 0;
  if (!payload_span(wire, request_size, sizeof(T), count)) {
    return false;
  }
  out_values.resize(count);
  if (count > 0) {
    std::memcpy(out_values.data(), request + wire.payload_offset, wire.payload_size);
  }
  return true;
}

bool decode_value(
    const GodotTSXTypedAbiV2ValueDescriptor &wire,
    const uint8_t *request,
    uint32_t request_size,
    GodotTSXTypedBindingRegistry &registry,
    GodotTSXTypedArgDescriptorV2 &out_value) {
  out_value.flags = wire.flags;
  out_value.handle.runtime_id = wire.data.handle.runtime_id;
  out_value.handle.slot = wire.data.handle.slot;
  out_value.handle.generation = wire.data.handle.generation;
  out_value.handle.kind = wire.data.handle.kind;

  switch (wire.kind) {
    case JSB_TYPED_ABI_VALUE_NIL:
      out_value.value = GodotTSXTypedValue();
      return true;
    case JSB_TYPED_ABI_VALUE_BOOL:
      out_value.value = GodotTSXTypedValueCodec::encode_bool(wire.scalar[0] != 0.0);
      return true;
    case JSB_TYPED_ABI_VALUE_INT:
      {
        const uint64_t bits = uint64_t(wire.data.integer.low) |
            (uint64_t(wire.data.integer.high) << 32u);
        int64_t integer = 0;
        std::memcpy(&integer, &bits, sizeof(integer));
        out_value.value = GodotTSXTypedValueCodec::encode_int(integer);
      }
      return true;
    case JSB_TYPED_ABI_VALUE_FLOAT:
      out_value.value = GodotTSXTypedValueCodec::encode_float(wire.scalar[0]);
      return true;
    case JSB_TYPED_ABI_VALUE_STRING: {
      if (wire.payload_offset > request_size || wire.payload_size > request_size - wire.payload_offset) {
        return false;
      }
      const String value = String::utf8(
          reinterpret_cast<const char *>(request + wire.payload_offset),
          static_cast<int64_t>(wire.payload_size));
      out_value.value = GodotTSXTypedValueCodec::encode_string(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_VECTOR2:
      out_value.value = GodotTSXTypedValueCodec::encode_vector2(Vector2(wire.scalar[0], wire.scalar[1]));
      return true;
    case JSB_TYPED_ABI_VALUE_VECTOR3:
      out_value.value = GodotTSXTypedValueCodec::encode_vector3(Vector3(wire.scalar[0], wire.scalar[1], wire.scalar[2]));
      return true;
    case JSB_TYPED_ABI_VALUE_VECTOR4:
      out_value.value = GodotTSXTypedValueCodec::encode_vector4(Vector4(wire.scalar[0], wire.scalar[1], wire.scalar[2], wire.scalar[3]));
      return true;
    case JSB_TYPED_ABI_VALUE_QUATERNION:
      out_value.value = GodotTSXTypedValueCodec::encode_quaternion(Quaternion(wire.scalar[0], wire.scalar[1], wire.scalar[2], wire.scalar[3]));
      return true;
    case JSB_TYPED_ABI_VALUE_COLOR:
      out_value.value = GodotTSXTypedValueCodec::encode_color(Color(wire.scalar[0], wire.scalar[1], wire.scalar[2], wire.scalar[3]));
      return true;
    case JSB_TYPED_ABI_VALUE_VECTOR2I:
      out_value.value = GodotTSXTypedValueCodec::encode_vector2i(Vector2i(static_cast<int32_t>(wire.scalar[0]), static_cast<int32_t>(wire.scalar[1])));
      return true;
    case JSB_TYPED_ABI_VALUE_VECTOR3I:
      out_value.value = GodotTSXTypedValueCodec::encode_vector3i(Vector3i(static_cast<int32_t>(wire.scalar[0]), static_cast<int32_t>(wire.scalar[1]), static_cast<int32_t>(wire.scalar[2])));
      return true;
    case JSB_TYPED_ABI_VALUE_VECTOR4I:
      out_value.value = GodotTSXTypedValueCodec::encode_vector4i(Vector4i(static_cast<int32_t>(wire.scalar[0]), static_cast<int32_t>(wire.scalar[1]), static_cast<int32_t>(wire.scalar[2]), static_cast<int32_t>(wire.scalar[3])));
      return true;
    case JSB_TYPED_ABI_VALUE_RECT2:
      out_value.value = GodotTSXTypedValueCodec::encode_rect2(Rect2(wire.scalar[0], wire.scalar[1], wire.scalar[2], wire.scalar[3]));
      return true;
    case JSB_TYPED_ABI_VALUE_RECT2I:
      out_value.value = GodotTSXTypedValueCodec::encode_rect2i(Rect2i(static_cast<int32_t>(wire.scalar[0]), static_cast<int32_t>(wire.scalar[1]), static_cast<int32_t>(wire.scalar[2]), static_cast<int32_t>(wire.scalar[3])));
      return true;
    case JSB_TYPED_ABI_VALUE_PLANE:
      out_value.value = GodotTSXTypedValueCodec::encode_plane(Plane(wire.scalar[0], wire.scalar[1], wire.scalar[2], wire.scalar[3]));
      return true;
    case JSB_TYPED_ABI_VALUE_AABB: {
      std::vector<double> values;
      if (!read_f64_payload(wire, request, request_size, 6, values)) return false;
      out_value.value = GodotTSXTypedValueCodec::encode_aabb(AABB(
          Vector3(values[0], values[1], values[2]),
          Vector3(values[3], values[4], values[5])));
      return true;
    }
    case JSB_TYPED_ABI_VALUE_BASIS: {
      std::vector<double> values;
      if (!read_f64_payload(wire, request, request_size, 9, values)) return false;
      out_value.value = GodotTSXTypedValueCodec::encode_basis(Basis(
          Vector3(values[0], values[1], values[2]),
          Vector3(values[3], values[4], values[5]),
          Vector3(values[6], values[7], values[8])));
      return true;
    }
    case JSB_TYPED_ABI_VALUE_TRANSFORM2D: {
      std::vector<double> values;
      if (!read_f64_payload(wire, request, request_size, 6, values)) return false;
      out_value.value = GodotTSXTypedValueCodec::encode_transform2d(Transform2D(
          Vector2(values[0], values[1]),
          Vector2(values[2], values[3]),
          Vector2(values[4], values[5])));
      return true;
    }
    case JSB_TYPED_ABI_VALUE_TRANSFORM3D: {
      std::vector<double> values;
      if (!read_f64_payload(wire, request, request_size, 12, values)) return false;
      out_value.value = GodotTSXTypedValueCodec::encode_transform3d(Transform3D(
          Basis(
              Vector3(values[0], values[1], values[2]),
              Vector3(values[3], values[4], values[5]),
              Vector3(values[6], values[7], values[8])),
          Vector3(values[9], values[10], values[11])));
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PROJECTION: {
      std::vector<double> values;
      if (!read_f64_payload(wire, request, request_size, 16, values)) return false;
      Projection projection;
      projection.columns[0] = Vector4(values[0], values[1], values[2], values[3]);
      projection.columns[1] = Vector4(values[4], values[5], values[6], values[7]);
      projection.columns[2] = Vector4(values[8], values[9], values[10], values[11]);
      projection.columns[3] = Vector4(values[12], values[13], values[14], values[15]);
      out_value.value = GodotTSXTypedValueCodec::encode_projection(projection);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_RID: {
      Variant value;
      if (!out_value.handle.is_valid() || registry.variant_cells().read(out_value.handle, value) != JSB_VARIANT_CELL_OK || value.get_type() != Variant::RID) {
        return false;
      }
      out_value.value = GodotTSXTypedValueCodec::encode_rid(RID(value));
      out_value.flags |= GODOTTSX_TYPED_ARG_HANDLE;
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY: {
      uint32_t count = 0;
      if (!payload_span(wire, request_size, 1, count)) return false;
      PackedByteArray value;
      value.resize(count);
      if (count > 0) std::memcpy(value.ptrw(), request + wire.payload_offset, count);
      out_value.value = GodotTSXTypedValueCodec::encode_packed_byte_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_INT32_ARRAY: {
      std::vector<int32_t> values;
      if (!read_packed_payload(wire, request, request_size, values)) return false;
      PackedInt32Array value;
      value.resize(values.size());
      for (uint32_t index = 0; index < values.size(); ++index) value.set(index, values[index]);
      out_value.value = GodotTSXTypedValueCodec::encode_packed_int32_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_INT64_ARRAY: {
      std::vector<int64_t> values;
      if (!read_packed_payload(wire, request, request_size, values)) return false;
      PackedInt64Array value;
      value.resize(values.size());
      for (uint32_t index = 0; index < values.size(); ++index) value.set(index, values[index]);
      out_value.value = GodotTSXTypedValueCodec::encode_packed_int64_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_FLOAT32_ARRAY: {
      std::vector<float> values;
      if (!read_packed_payload(wire, request, request_size, values)) return false;
      PackedFloat32Array value;
      value.resize(values.size());
      for (uint32_t index = 0; index < values.size(); ++index) value.set(index, values[index]);
      out_value.value = GodotTSXTypedValueCodec::encode_packed_float32_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_FLOAT64_ARRAY: {
      std::vector<double> values;
      if (!read_packed_payload(wire, request, request_size, values)) return false;
      PackedFloat64Array value;
      value.resize(values.size());
      for (uint32_t index = 0; index < values.size(); ++index) value.set(index, values[index]);
      out_value.value = GodotTSXTypedValueCodec::encode_packed_float64_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_STRING_ARRAY: {
      uint32_t count = 0;
      if (wire.payload_size < sizeof(uint32_t) || !read_wire(request, request_size, wire.payload_offset, count) || count > 1024u * 1024u) return false;
      const uint64_t table_size = sizeof(uint32_t) + uint64_t(count) * 2u * sizeof(uint32_t);
      if (table_size > wire.payload_size) return false;
      PackedStringArray value;
      value.resize(count);
      for (uint32_t index = 0; index < count; ++index) {
        uint32_t string_offset = 0;
        uint32_t string_size = 0;
        const uint32_t entry_offset = wire.payload_offset + sizeof(uint32_t) + index * 2u * sizeof(uint32_t);
        if (!read_wire(request, request_size, entry_offset, string_offset) ||
            !read_wire(request, request_size, entry_offset + sizeof(uint32_t), string_size) ||
            string_offset > wire.payload_size || string_size > wire.payload_size - string_offset) return false;
        value.set(index, String::utf8(reinterpret_cast<const char *>(request + wire.payload_offset + string_offset), string_size));
      }
      out_value.value = GodotTSXTypedValueCodec::encode_packed_string_array(value);
      return true;
    }
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY:
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY:
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY:
    case JSB_TYPED_ABI_VALUE_PACKED_COLOR_ARRAY: {
      const uint32_t width = wire.kind == JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY ? 2u :
          wire.kind == JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY ? 3u : 4u;
      uint32_t scalar_count = 0;
      if (!payload_span(wire, request_size, sizeof(double), scalar_count) || scalar_count % width != 0) return false;
      std::vector<double> values(scalar_count);
      if (scalar_count > 0) std::memcpy(values.data(), request + wire.payload_offset, wire.payload_size);
      const uint32_t count = scalar_count / width;
      if (wire.kind == JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY) {
        PackedVector2Array value;
        value.resize(count);
        for (uint32_t index = 0; index < count; ++index) value.set(index, Vector2(values[index * 2], values[index * 2 + 1]));
        out_value.value = GodotTSXTypedValueCodec::encode_packed_vector2_array(value);
      } else if (wire.kind == JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY) {
        PackedVector3Array value;
        value.resize(count);
        for (uint32_t index = 0; index < count; ++index) value.set(index, Vector3(values[index * 3], values[index * 3 + 1], values[index * 3 + 2]));
        out_value.value = GodotTSXTypedValueCodec::encode_packed_vector3_array(value);
      } else if (wire.kind == JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY) {
        PackedVector4Array value;
        value.resize(count);
        for (uint32_t index = 0; index < count; ++index) value.set(index, Vector4(values[index * 4], values[index * 4 + 1], values[index * 4 + 2], values[index * 4 + 3]));
        out_value.value = GodotTSXTypedValueCodec::encode_packed_vector4_array(value);
      } else {
        PackedColorArray value;
        value.resize(count);
        for (uint32_t index = 0; index < count; ++index) value.set(index, Color(values[index * 4], values[index * 4 + 1], values[index * 4 + 2], values[index * 4 + 3]));
        out_value.value = GodotTSXTypedValueCodec::encode_packed_color_array(value);
      }
      return true;
    }
    case JSB_TYPED_ABI_VALUE_OBJECT_HANDLE:
      out_value.value = GodotTSXTypedValueCodec::encode_object(
          static_cast<uint32_t>(wire.scalar[2]),
          uint64_t(static_cast<uint32_t>(wire.scalar[0])) | (uint64_t(static_cast<uint32_t>(wire.scalar[1])) << 32u));
      return true;
    case JSB_TYPED_ABI_VALUE_VARIANT_HANDLE: {
      Variant value;
      if (registry.variant_cells().read(out_value.handle, value) != JSB_VARIANT_CELL_OK) {
        return false;
      }
      out_value.value = GodotTSXTypedValueCodec::encode_variant(value);
      out_value.flags |= GODOTTSX_TYPED_ARG_HANDLE;
      return true;
    }
    default:
      return false;
  }
}

bool append_payload(
    const void *data,
    uint32_t byte_count,
    uint8_t *response,
    uint32_t response_size,
    uint32_t &payload_cursor,
    GodotTSXTypedAbiV2ValueDescriptor &out_wire) {
  if (payload_cursor > response_size || byte_count > response_size - payload_cursor) {
    return false;
  }
  if (byte_count > 0) {
    std::memcpy(response + payload_cursor, data, byte_count);
  }
  out_wire.payload_offset = payload_cursor;
  out_wire.payload_size = byte_count;
  payload_cursor += byte_count;
  return true;
}

bool append_f64_payload(
    const std::vector<double> &values,
    uint8_t *response,
    uint32_t response_size,
    uint32_t &payload_cursor,
    GodotTSXTypedAbiV2ValueDescriptor &out_wire) {
  if (values.size() > UINT32_MAX / sizeof(double)) return false;
  return append_payload(values.data(), static_cast<uint32_t>(values.size() * sizeof(double)), response, response_size, payload_cursor, out_wire);
}

uint32_t packed_wire_kind(Variant::Type type) {
  switch (type) {
    case Variant::PACKED_BYTE_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY;
    case Variant::PACKED_INT32_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_INT32_ARRAY;
    case Variant::PACKED_INT64_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_INT64_ARRAY;
    case Variant::PACKED_FLOAT32_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_FLOAT32_ARRAY;
    case Variant::PACKED_FLOAT64_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_FLOAT64_ARRAY;
    case Variant::PACKED_STRING_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_STRING_ARRAY;
    case Variant::PACKED_VECTOR2_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY;
    case Variant::PACKED_VECTOR3_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY;
    case Variant::PACKED_COLOR_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_COLOR_ARRAY;
    case Variant::PACKED_VECTOR4_ARRAY: return JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY;
    default: return JSB_TYPED_ABI_VALUE_NIL;
  }
}

bool is_packed_wire_kind(uint32_t kind) {
  return kind >= JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY &&
      kind <= JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY;
}

bool packed_variant_type(uint32_t kind, Variant::Type &out_type) {
  switch (kind) {
    case JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY: out_type = Variant::PACKED_BYTE_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_INT32_ARRAY: out_type = Variant::PACKED_INT32_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_INT64_ARRAY: out_type = Variant::PACKED_INT64_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_FLOAT32_ARRAY: out_type = Variant::PACKED_FLOAT32_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_FLOAT64_ARRAY: out_type = Variant::PACKED_FLOAT64_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_STRING_ARRAY: out_type = Variant::PACKED_STRING_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY: out_type = Variant::PACKED_VECTOR2_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY: out_type = Variant::PACKED_VECTOR3_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_COLOR_ARRAY: out_type = Variant::PACKED_COLOR_ARRAY; return true;
    case JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY: out_type = Variant::PACKED_VECTOR4_ARRAY; return true;
    default: return false;
  }
}

bool make_empty_container_variant(
    uint32_t kind,
    Variant &out_value,
    uint32_t &out_packed_wire_kind) {
  out_packed_wire_kind = JSB_TYPED_ABI_VALUE_NIL;
  if (kind == JSB_VARIANT_CELL_KIND_ARRAY) {
    out_value = Array();
    return true;
  }
  if (kind == JSB_VARIANT_CELL_KIND_DICTIONARY) {
    out_value = Dictionary();
    return true;
  }
  Variant::Type packed_type = Variant::NIL;
  if (!packed_variant_type(kind, packed_type)) return false;
  out_packed_wire_kind = kind;
  switch (packed_type) {
    case Variant::PACKED_BYTE_ARRAY: out_value = PackedByteArray(); return true;
    case Variant::PACKED_INT32_ARRAY: out_value = PackedInt32Array(); return true;
    case Variant::PACKED_INT64_ARRAY: out_value = PackedInt64Array(); return true;
    case Variant::PACKED_FLOAT32_ARRAY: out_value = PackedFloat32Array(); return true;
    case Variant::PACKED_FLOAT64_ARRAY: out_value = PackedFloat64Array(); return true;
    case Variant::PACKED_STRING_ARRAY: out_value = PackedStringArray(); return true;
    case Variant::PACKED_VECTOR2_ARRAY: out_value = PackedVector2Array(); return true;
    case Variant::PACKED_VECTOR3_ARRAY: out_value = PackedVector3Array(); return true;
    case Variant::PACKED_VECTOR4_ARRAY: out_value = PackedVector4Array(); return true;
    case Variant::PACKED_COLOR_ARRAY: out_value = PackedColorArray(); return true;
    default: return false;
  }
}

bool encode_variant_handle_descriptor(
    const GodotTSXVariantCellHandle &handle,
    uint32_t wire_kind,
    GodotTSXTypedAbiV2ValueDescriptor &out_wire) {
  if (!handle.is_valid()) return false;
  std::memset(&out_wire, 0, sizeof(out_wire));
  out_wire.kind = JSB_TYPED_ABI_VALUE_VARIANT_HANDLE;
  out_wire.flags = GODOTTSX_TYPED_ARG_HANDLE;
  out_wire.data.handle.runtime_id = handle.runtime_id;
  out_wire.data.handle.slot = handle.slot;
  out_wire.data.handle.generation = handle.generation;
  out_wire.data.handle.kind = handle.kind;
  out_wire.scalar[0] = static_cast<double>(wire_kind);
  return true;
}

bool encode_variant_descriptor(
    const Variant &value,
    GodotTSXTypedBindingRegistry &registry,
    uint8_t *response,
    uint32_t response_size,
    uint32_t &payload_cursor,
    GodotTSXTypedAbiV2ValueDescriptor &out_wire,
    GodotTSXVariantCellMutationTransaction *transaction = nullptr) {
  std::memset(&out_wire, 0, sizeof(out_wire));
  if (value.get_type() == Variant::NIL) {
    out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
    return true;
  }
  if (value.get_type() == Variant::OBJECT) {
    Object *object = value;
    if (object == nullptr) {
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    }
    const uint32_t class_id = godottsx_typed_class_id_for_object(object);
    const uint64_t object_handle = registry.bind_object(object, class_id, false);
    if (object_handle == 0) {
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    }
    out_wire.kind = JSB_TYPED_ABI_VALUE_OBJECT_HANDLE;
    out_wire.scalar[0] = static_cast<double>(uint32_t(object_handle));
    out_wire.scalar[1] = static_cast<double>(uint32_t(object_handle >> 32u));
    out_wire.scalar[2] = static_cast<double>(class_id);
    return true;
  }
  const uint32_t live_packed_wire_kind = packed_wire_kind(value.get_type());
  if (live_packed_wire_kind != JSB_TYPED_ABI_VALUE_NIL) {
    GodotTSXVariantCellHandle handle;
    if (registry.variant_cells().create(value, handle, transaction) != JSB_VARIANT_CELL_OK) return false;
    return encode_variant_handle_descriptor(handle, live_packed_wire_kind, out_wire);
  }
  GodotTSXTypedValue typed;
  if (!GodotTSXTypedValueCodec::from_variant(value, typed)) {
    GodotTSXVariantCellHandle handle;
    if (registry.variant_cells().create(value, handle, transaction) != JSB_VARIANT_CELL_OK) {
      return false;
    }
    out_wire.kind = JSB_TYPED_ABI_VALUE_VARIANT_HANDLE;
    out_wire.flags = GODOTTSX_TYPED_ARG_HANDLE;
    out_wire.data.handle.runtime_id = handle.runtime_id;
    out_wire.data.handle.slot = handle.slot;
    out_wire.data.handle.generation = handle.generation;
    out_wire.data.handle.kind = handle.kind;
    return true;
  }

  switch (typed.kind) {
    case GodotTSXTypedValueKind::NIL:
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    case GodotTSXTypedValueKind::BOOL:
      out_wire.kind = JSB_TYPED_ABI_VALUE_BOOL;
      out_wire.scalar[0] = typed.bool_value ? 1.0 : 0.0;
      return true;
    case GodotTSXTypedValueKind::INT:
      out_wire.kind = JSB_TYPED_ABI_VALUE_INT;
      {
        uint64_t bits = 0;
        std::memcpy(&bits, &typed.int_value, sizeof(bits));
        out_wire.data.integer.low = static_cast<uint32_t>(bits);
        out_wire.data.integer.high = static_cast<uint32_t>(bits >> 32u);
      }
      return true;
    case GodotTSXTypedValueKind::FLOAT:
      out_wire.kind = JSB_TYPED_ABI_VALUE_FLOAT;
      out_wire.scalar[0] = typed.float_value;
      return true;
    case GodotTSXTypedValueKind::STRING: {
      const CharString utf8 = typed.string_value.utf8();
      const uint32_t bytes = static_cast<uint32_t>(std::max<int64_t>(0, utf8.length()));
      if (payload_cursor > response_size || bytes > response_size - payload_cursor) {
        return false;
      }
      if (bytes > 0) {
        std::memcpy(response + payload_cursor, utf8.get_data(), bytes);
      }
      out_wire.kind = JSB_TYPED_ABI_VALUE_STRING;
      out_wire.payload_offset = payload_cursor;
      out_wire.payload_size = bytes;
      payload_cursor += bytes;
      return true;
    }
    case GodotTSXTypedValueKind::VECTOR2:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR2;
      out_wire.scalar[0] = typed.vector2.x;
      out_wire.scalar[1] = typed.vector2.y;
      return true;
    case GodotTSXTypedValueKind::VECTOR3:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR3;
      out_wire.scalar[0] = typed.vector3.x;
      out_wire.scalar[1] = typed.vector3.y;
      out_wire.scalar[2] = typed.vector3.z;
      return true;
    case GodotTSXTypedValueKind::VECTOR4:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR4;
      out_wire.scalar[0] = typed.vector4.x;
      out_wire.scalar[1] = typed.vector4.y;
      out_wire.scalar[2] = typed.vector4.z;
      out_wire.scalar[3] = typed.vector4.w;
      return true;
    case GodotTSXTypedValueKind::COLOR:
      out_wire.kind = JSB_TYPED_ABI_VALUE_COLOR;
      out_wire.scalar[0] = typed.color.r;
      out_wire.scalar[1] = typed.color.g;
      out_wire.scalar[2] = typed.color.b;
      out_wire.scalar[3] = typed.color.a;
      return true;
    case GodotTSXTypedValueKind::QUATERNION:
      out_wire.kind = JSB_TYPED_ABI_VALUE_QUATERNION;
      out_wire.scalar[0] = typed.quaternion.x;
      out_wire.scalar[1] = typed.quaternion.y;
      out_wire.scalar[2] = typed.quaternion.z;
      out_wire.scalar[3] = typed.quaternion.w;
      return true;
    case GodotTSXTypedValueKind::VECTOR2I:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR2I;
      out_wire.scalar[0] = typed.vector2i.x;
      out_wire.scalar[1] = typed.vector2i.y;
      return true;
    case GodotTSXTypedValueKind::VECTOR3I:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR3I;
      out_wire.scalar[0] = typed.vector3i.x;
      out_wire.scalar[1] = typed.vector3i.y;
      out_wire.scalar[2] = typed.vector3i.z;
      return true;
    case GodotTSXTypedValueKind::VECTOR4I:
      out_wire.kind = JSB_TYPED_ABI_VALUE_VECTOR4I;
      out_wire.scalar[0] = typed.vector4i.x;
      out_wire.scalar[1] = typed.vector4i.y;
      out_wire.scalar[2] = typed.vector4i.z;
      out_wire.scalar[3] = typed.vector4i.w;
      return true;
    case GodotTSXTypedValueKind::RECT2:
      out_wire.kind = JSB_TYPED_ABI_VALUE_RECT2;
      out_wire.scalar[0] = typed.rect2.position.x;
      out_wire.scalar[1] = typed.rect2.position.y;
      out_wire.scalar[2] = typed.rect2.size.x;
      out_wire.scalar[3] = typed.rect2.size.y;
      return true;
    case GodotTSXTypedValueKind::RECT2I:
      out_wire.kind = JSB_TYPED_ABI_VALUE_RECT2I;
      out_wire.scalar[0] = typed.rect2i.position.x;
      out_wire.scalar[1] = typed.rect2i.position.y;
      out_wire.scalar[2] = typed.rect2i.size.x;
      out_wire.scalar[3] = typed.rect2i.size.y;
      return true;
    case GodotTSXTypedValueKind::PLANE:
      out_wire.kind = JSB_TYPED_ABI_VALUE_PLANE;
      out_wire.scalar[0] = typed.plane.normal.x;
      out_wire.scalar[1] = typed.plane.normal.y;
      out_wire.scalar[2] = typed.plane.normal.z;
      out_wire.scalar[3] = typed.plane.d;
      return true;
    case GodotTSXTypedValueKind::AABB:
      out_wire.kind = JSB_TYPED_ABI_VALUE_AABB;
      return append_f64_payload({
          typed.aabb.position.x, typed.aabb.position.y, typed.aabb.position.z,
          typed.aabb.size.x, typed.aabb.size.y, typed.aabb.size.z,
      }, response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::BASIS:
      out_wire.kind = JSB_TYPED_ABI_VALUE_BASIS;
      return append_f64_payload({
          typed.basis.x.x, typed.basis.x.y, typed.basis.x.z,
          typed.basis.y.x, typed.basis.y.y, typed.basis.y.z,
          typed.basis.z.x, typed.basis.z.y, typed.basis.z.z,
      }, response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::TRANSFORM2D:
      out_wire.kind = JSB_TYPED_ABI_VALUE_TRANSFORM2D;
      return append_f64_payload({
          typed.transform2d.x.x, typed.transform2d.x.y,
          typed.transform2d.y.x, typed.transform2d.y.y,
          typed.transform2d.origin.x, typed.transform2d.origin.y,
      }, response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::TRANSFORM3D:
      out_wire.kind = JSB_TYPED_ABI_VALUE_TRANSFORM3D;
      return append_f64_payload({
          typed.transform3d.basis.x.x, typed.transform3d.basis.x.y, typed.transform3d.basis.x.z,
          typed.transform3d.basis.y.x, typed.transform3d.basis.y.y, typed.transform3d.basis.y.z,
          typed.transform3d.basis.z.x, typed.transform3d.basis.z.y, typed.transform3d.basis.z.z,
          typed.transform3d.origin.x, typed.transform3d.origin.y, typed.transform3d.origin.z,
      }, response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::PROJECTION:
      out_wire.kind = JSB_TYPED_ABI_VALUE_PROJECTION;
      return append_f64_payload({
          typed.projection.x.x, typed.projection.x.y, typed.projection.x.z, typed.projection.x.w,
          typed.projection.y.x, typed.projection.y.y, typed.projection.y.z, typed.projection.y.w,
          typed.projection.z.x, typed.projection.z.y, typed.projection.z.z, typed.projection.z.w,
          typed.projection.w.x, typed.projection.w.y, typed.projection.w.z, typed.projection.w.w,
      }, response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::RID: {
      GodotTSXVariantCellHandle handle;
      if (registry.variant_cells().create(typed.rid_value, handle, transaction) != JSB_VARIANT_CELL_OK) return false;
      out_wire.kind = JSB_TYPED_ABI_VALUE_RID;
      out_wire.flags = GODOTTSX_TYPED_ARG_HANDLE;
      out_wire.data.handle.runtime_id = handle.runtime_id;
      out_wire.data.handle.slot = handle.slot;
      out_wire.data.handle.generation = handle.generation;
      out_wire.data.handle.kind = handle.kind;
      const uint64_t id = typed.rid_value.get_id();
      out_wire.scalar[0] = static_cast<double>(uint32_t(id));
      out_wire.scalar[1] = static_cast<double>(uint32_t(id >> 32u));
      return true;
    }
    case GodotTSXTypedValueKind::PACKED_BYTE_ARRAY:
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_BYTE_ARRAY;
      return append_payload(typed.packed_byte_array_value.ptr(), typed.packed_byte_array_value.size(), response, response_size, payload_cursor, out_wire);
    case GodotTSXTypedValueKind::PACKED_INT32_ARRAY: {
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_INT32_ARRAY;
      const uint64_t bytes = uint64_t(typed.packed_int32_array_value.size()) * sizeof(int32_t);
      if (bytes > UINT32_MAX) return false;
      return append_payload(typed.packed_int32_array_value.ptr(), bytes, response, response_size, payload_cursor, out_wire);
    }
    case GodotTSXTypedValueKind::PACKED_INT64_ARRAY: {
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_INT64_ARRAY;
      const uint64_t bytes = uint64_t(typed.packed_int64_array_value.size()) * sizeof(int64_t);
      if (bytes > UINT32_MAX) return false;
      return append_payload(typed.packed_int64_array_value.ptr(), bytes, response, response_size, payload_cursor, out_wire);
    }
    case GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY: {
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_FLOAT32_ARRAY;
      const uint64_t bytes = uint64_t(typed.packed_float32_array_value.size()) * sizeof(float);
      if (bytes > UINT32_MAX) return false;
      return append_payload(typed.packed_float32_array_value.ptr(), bytes, response, response_size, payload_cursor, out_wire);
    }
    case GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY: {
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_FLOAT64_ARRAY;
      const uint64_t bytes = uint64_t(typed.packed_float64_array_value.size()) * sizeof(double);
      if (bytes > UINT32_MAX) return false;
      return append_payload(typed.packed_float64_array_value.ptr(), bytes, response, response_size, payload_cursor, out_wire);
    }
    case GodotTSXTypedValueKind::PACKED_STRING_ARRAY: {
      out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_STRING_ARRAY;
      const uint32_t count = typed.packed_string_array_value.size();
      std::vector<CharString> strings(count);
      uint64_t total = sizeof(uint32_t) + uint64_t(count) * 2u * sizeof(uint32_t);
      for (uint32_t index = 0; index < count; ++index) {
        strings[index] = typed.packed_string_array_value[index].utf8();
        total += strings[index].length();
      }
      if (total > UINT32_MAX || payload_cursor > response_size || total > response_size - payload_cursor) return false;
      const uint32_t start = payload_cursor;
      write_wire(response, response_size, payload_cursor, count);
      payload_cursor += sizeof(uint32_t) + count * 2u * sizeof(uint32_t);
      for (uint32_t index = 0; index < count; ++index) {
        const uint32_t relative_offset = payload_cursor - start;
        const uint32_t string_size = strings[index].length();
        const uint32_t entry_offset = start + sizeof(uint32_t) + index * 2u * sizeof(uint32_t);
        write_wire(response, response_size, entry_offset, relative_offset);
        write_wire(response, response_size, entry_offset + sizeof(uint32_t), string_size);
        if (string_size > 0) std::memcpy(response + payload_cursor, strings[index].get_data(), string_size);
        payload_cursor += string_size;
      }
      out_wire.payload_offset = start;
      out_wire.payload_size = payload_cursor - start;
      return true;
    }
    case GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY:
    case GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY:
    case GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY:
    case GodotTSXTypedValueKind::PACKED_COLOR_ARRAY: {
      std::vector<double> values;
      if (typed.kind == GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY) {
        out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_VECTOR2_ARRAY;
        values.reserve(typed.packed_vector2_array_value.size() * 2u);
        for (const Vector2 &entry : typed.packed_vector2_array_value) { values.push_back(entry.x); values.push_back(entry.y); }
      } else if (typed.kind == GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY) {
        out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_VECTOR3_ARRAY;
        values.reserve(typed.packed_vector3_array_value.size() * 3u);
        for (const Vector3 &entry : typed.packed_vector3_array_value) { values.push_back(entry.x); values.push_back(entry.y); values.push_back(entry.z); }
      } else if (typed.kind == GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY) {
        out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_VECTOR4_ARRAY;
        values.reserve(typed.packed_vector4_array_value.size() * 4u);
        for (const Vector4 &entry : typed.packed_vector4_array_value) { values.push_back(entry.x); values.push_back(entry.y); values.push_back(entry.z); values.push_back(entry.w); }
      } else {
        out_wire.kind = JSB_TYPED_ABI_VALUE_PACKED_COLOR_ARRAY;
        values.reserve(typed.packed_color_array_value.size() * 4u);
        for (const Color &entry : typed.packed_color_array_value) { values.push_back(entry.r); values.push_back(entry.g); values.push_back(entry.b); values.push_back(entry.a); }
      }
      return append_f64_payload(values, response, response_size, payload_cursor, out_wire);
    }
    case GodotTSXTypedValueKind::OBJECT:
      out_wire.kind = JSB_TYPED_ABI_VALUE_OBJECT_HANDLE;
      out_wire.scalar[0] = static_cast<double>(uint32_t(typed.object_handle));
      out_wire.scalar[1] = static_cast<double>(uint32_t(typed.object_handle >> 32u));
      out_wire.scalar[2] = static_cast<double>(typed.object_class_id);
      return true;
    default: {
      GodotTSXVariantCellHandle handle;
      if (registry.variant_cells().create(value, handle, transaction) != JSB_VARIANT_CELL_OK) {
        return false;
      }
      out_wire.kind = JSB_TYPED_ABI_VALUE_VARIANT_HANDLE;
      out_wire.flags = GODOTTSX_TYPED_ARG_HANDLE;
      out_wire.data.handle.runtime_id = handle.runtime_id;
      out_wire.data.handle.slot = handle.slot;
      out_wire.data.handle.generation = handle.generation;
      out_wire.data.handle.kind = handle.kind;
      return true;
    }
  }
}

bool encode_return_descriptor(
    const GodotTSXTypedCallResult &result,
    GodotTSXTypedBindingRegistry &registry,
    uint8_t *response,
    uint32_t response_size,
    uint32_t &payload_cursor,
    GodotTSXTypedAbiV2ValueDescriptor &out_wire) {
  std::memset(&out_wire, 0, sizeof(out_wire));
  if (result.value.kind == GodotTSXTypedReturnKind::OBJECT_HANDLE) {
    if (result.value.typed.object_handle == 0) {
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    }
    out_wire.kind = JSB_TYPED_ABI_VALUE_OBJECT_HANDLE;
    out_wire.scalar[0] = static_cast<double>(uint32_t(result.value.typed.object_handle));
    out_wire.scalar[1] = static_cast<double>(uint32_t(result.value.typed.object_handle >> 32u));
    out_wire.scalar[2] = static_cast<double>(result.value.typed.object_class_id);
    return true;
  }
  if (result.value.kind == GodotTSXTypedReturnKind::OBJECT_POINTER) {
    if (result.value.typed.object_ptr == nullptr) {
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    }
    const uint32_t resolved_class_id = result.value.typed.object_class_id != 0
        ? result.value.typed.object_class_id
        : godottsx_typed_class_id_for_object(result.value.typed.object_ptr);
    const uint64_t object_handle = registry.bind_object(
        result.value.typed.object_ptr,
        resolved_class_id,
        false);
    if (object_handle == 0) {
      out_wire.kind = JSB_TYPED_ABI_VALUE_NIL;
      return true;
    }
    out_wire.kind = JSB_TYPED_ABI_VALUE_OBJECT_HANDLE;
    out_wire.scalar[0] = static_cast<double>(uint32_t(object_handle));
    out_wire.scalar[1] = static_cast<double>(uint32_t(object_handle >> 32u));
    out_wire.scalar[2] = static_cast<double>(resolved_class_id);
    return true;
  }
  return encode_variant_descriptor(call_result_variant(result), registry, response, response_size, payload_cursor, out_wire);
}

int32_t initialize_response(uint8_t *response, uint32_t response_size, GodotTSXTypedAbiV2Response &header) {
  constexpr uint32_t kMinHeaderBytes = sizeof(GodotTSXTypedAbiV2Response) + sizeof(GodotTSXTypedAbiV2ValueDescriptor);
  if (response_size < kMinHeaderBytes) {
    return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  }
  std::memset(response, 0, kMinHeaderBytes);
  header.magic = GODOTTSX_TYPED_ABI_V2_MAGIC;
  header.version = GODOTTSX_TYPED_ABI_V2_VERSION;
  header.status = JSB_TYPED_ABI_OK;
  header.data.success.value_offset = sizeof(GodotTSXTypedAbiV2Response);
  header.data.success.bytes_written = header.data.success.value_offset + sizeof(GodotTSXTypedAbiV2ValueDescriptor);
  return JSB_TYPED_ABI_OK;
}

int32_t write_dispatch_success_response(
    uint32_t runtime_id,
    const GodotTSXTypedCallResult &result,
    const GodotTSXTypedCallFrame &frame,
    GodotTSXTypedBindingRegistry &registry,
    uint8_t *response,
    uint32_t response_size) {
  uint64_t required = sizeof(GodotTSXTypedAbiV2Response) +
      sizeof(GodotTSXTypedAbiV2ValueDescriptor) +
      uint64_t(frame.mutation_size()) * sizeof(GodotTSXTypedAbiV2MutationRecord);
  uint64_t payload_bytes = 0;
  if (!variant_payload_size(call_result_variant(result), payload_bytes) ||
      !checked_response_size_add(required, payload_bytes)) {
    return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  }
  for (int index = 0; index < frame.mutation_size(); ++index) {
    const Variant mutation_value = GodotTSXTypedValueCodec::to_variant(frame.mutations()[index].value.value);
    if (!variant_payload_size(mutation_value, payload_bytes) ||
        !checked_response_size_add(required, payload_bytes)) {
      return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
    }
  }

  auto encode = [&](uint8_t *target, uint32_t target_size) -> int32_t {
    GodotTSXTypedAbiV2Response response_header;
    const int32_t init_status = initialize_response(target, target_size, response_header);
    if (init_status != JSB_TYPED_ABI_OK) {
      return init_status;
    }
    response_header.data.success.mutation_count = static_cast<uint32_t>(frame.mutation_size());
    response_header.data.success.mutations_offset =
        response_header.data.success.value_offset + sizeof(GodotTSXTypedAbiV2ValueDescriptor);
    uint32_t payload_cursor = response_header.data.success.mutations_offset +
        static_cast<uint32_t>(frame.mutation_size()) * sizeof(GodotTSXTypedAbiV2MutationRecord);

    GodotTSXTypedAbiV2ValueDescriptor return_wire;
    if (!encode_return_descriptor(result, registry, target, target_size, payload_cursor, return_wire) ||
        !write_wire(target, target_size, response_header.data.success.value_offset, return_wire)) {
      return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
    }
    for (int index = 0; index < frame.mutation_size(); ++index) {
      const GodotTSXTypedMutationRecordV2 &mutation = frame.mutations()[index];
      GodotTSXTypedAbiV2MutationRecord wire;
      std::memset(&wire, 0, sizeof(wire));
      wire.argument_index = mutation.argument_index;
      const Variant mutation_value = GodotTSXTypedValueCodec::to_variant(mutation.value.value);
      if (!encode_variant_descriptor(mutation_value, registry, target, target_size, payload_cursor, wire.value) ||
          !write_wire(
              target,
              target_size,
              response_header.data.success.mutations_offset + index * sizeof(wire),
              wire)) {
        return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
      }
    }
    response_header.data.success.bytes_written = payload_cursor;
    return write_wire(target, target_size, 0, response_header)
        ? JSB_TYPED_ABI_OK
        : JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
  };

  if (required <= response_size) {
    return encode(response, response_size);
  }
  std::vector<uint8_t> encoded(static_cast<size_t>(required), 0);
  const int32_t encode_status = encode(encoded.data(), static_cast<uint32_t>(encoded.size()));
  if (encode_status != JSB_TYPED_ABI_OK) {
    return encode_status;
  }
  return stage_pending_response(runtime_id, std::move(encoded), response, response_size);
}

enum : int32_t {
  JSB_FAST_RET_NIL = 0,
  JSB_FAST_RET_BOOL = 1,
  JSB_FAST_RET_INT = 2,
  JSB_FAST_RET_FLOAT = 3,
  JSB_FAST_RET_VECTOR2 = 4,
  JSB_FAST_RET_VECTOR3 = 5,
  JSB_FAST_RET_OBJECT = 6,
  JSB_FAST_RET_FALLBACK_ENCODED = 7,
  JSB_FAST_RET_VECTOR4 = 8,
  JSB_FAST_RET_QUATERNION = 9,
  JSB_FAST_RET_COLOR = 10,
  JSB_FAST_RET_STRING = 11,
};

constexpr int64_t JSB_FAST_MAX_SAFE_INTEGER = 0x1fffffffffffffLL;

inline uint64_t join_u32_handle(uint32_t lo, uint32_t hi) {
  return uint64_t(lo) | (uint64_t(hi) << 32u);
}

int32_t write_fast_object_result(
    uint64_t object_handle,
    uint32_t class_id,
    double *out_f64) {
  if (object_handle == 0) {
    return JSB_FAST_RET_NIL;
  }
  out_f64[0] = static_cast<double>(uint32_t(object_handle));
  out_f64[1] = static_cast<double>(uint32_t(object_handle >> 32u));
  out_f64[2] = static_cast<double>(class_id);
  return JSB_FAST_RET_OBJECT;
}

int32_t encode_fast_return(
    uint32_t runtime_id,
    const GodotTSXTypedCallResult &result,
    const GodotTSXTypedCallFrame &frame,
    GodotTSXTypedBindingRegistry &registry,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  if (result.error != GodotTSXTypedError::OK) {
    return typed_error_to_status(result.error);
  }
  if (result.value.kind == GodotTSXTypedReturnKind::OBJECT_HANDLE) {
    return write_fast_object_result(
        result.value.typed.object_handle,
        result.value.typed.object_class_id,
        out_f64);
  }
  if (result.value.kind == GodotTSXTypedReturnKind::OBJECT_POINTER) {
    if (result.value.typed.object_ptr == nullptr) {
      return JSB_FAST_RET_NIL;
    }
    const uint32_t resolved_class_id = result.value.typed.object_class_id != 0
        ? result.value.typed.object_class_id
        : godottsx_typed_class_id_for_object(result.value.typed.object_ptr);
    const uint64_t object_handle = registry.bind_object(
        result.value.typed.object_ptr,
        resolved_class_id,
        false);
    return write_fast_object_result(object_handle, resolved_class_id, out_f64);
  }
  if (result.value.kind != GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const GodotTSXTypedValue &typed = result.value.typed;
    switch (typed.kind) {
      case GodotTSXTypedValueKind::NIL:
        return JSB_FAST_RET_NIL;
      case GodotTSXTypedValueKind::BOOL:
        out_f64[0] = typed.bool_value ? 1.0 : 0.0;
        return JSB_FAST_RET_BOOL;
      case GodotTSXTypedValueKind::INT:
        if (typed.int_value >= -JSB_FAST_MAX_SAFE_INTEGER && typed.int_value <= JSB_FAST_MAX_SAFE_INTEGER) {
          out_f64[0] = static_cast<double>(typed.int_value);
          return JSB_FAST_RET_INT;
        }
        break;
      case GodotTSXTypedValueKind::FLOAT:
        out_f64[0] = typed.float_value;
        return JSB_FAST_RET_FLOAT;
      case GodotTSXTypedValueKind::VECTOR2:
        out_f64[0] = typed.vector2.x;
        out_f64[1] = typed.vector2.y;
        return JSB_FAST_RET_VECTOR2;
      case GodotTSXTypedValueKind::VECTOR3:
        out_f64[0] = typed.vector3.x;
        out_f64[1] = typed.vector3.y;
        out_f64[2] = typed.vector3.z;
        return JSB_FAST_RET_VECTOR3;
      case GodotTSXTypedValueKind::VECTOR4:
        out_f64[0] = typed.vector4.x;
        out_f64[1] = typed.vector4.y;
        out_f64[2] = typed.vector4.z;
        out_f64[3] = typed.vector4.w;
        return JSB_FAST_RET_VECTOR4;
      case GodotTSXTypedValueKind::QUATERNION:
        out_f64[0] = typed.quaternion.x;
        out_f64[1] = typed.quaternion.y;
        out_f64[2] = typed.quaternion.z;
        out_f64[3] = typed.quaternion.w;
        return JSB_FAST_RET_QUATERNION;
      case GodotTSXTypedValueKind::COLOR:
        out_f64[0] = typed.color.r;
        out_f64[1] = typed.color.g;
        out_f64[2] = typed.color.b;
        out_f64[3] = typed.color.a;
        return JSB_FAST_RET_COLOR;
      case GodotTSXTypedValueKind::OBJECT:
        return write_fast_object_result(typed.object_handle, typed.object_class_id, out_f64);
      default:
        break;
    }
  } else {
    const Variant &v = result.value.variant_slow_path;
    switch (v.get_type()) {
      case Variant::NIL:
        return JSB_FAST_RET_NIL;
      case Variant::BOOL:
        out_f64[0] = bool(v) ? 1.0 : 0.0;
        return JSB_FAST_RET_BOOL;
      case Variant::INT: {
        const int64_t iv = int64_t(v);
        if (iv >= -JSB_FAST_MAX_SAFE_INTEGER && iv <= JSB_FAST_MAX_SAFE_INTEGER) {
          out_f64[0] = static_cast<double>(iv);
          return JSB_FAST_RET_INT;
        }
        break;
      }
      case Variant::FLOAT:
        out_f64[0] = double(v);
        return JSB_FAST_RET_FLOAT;
      case Variant::VECTOR2: {
        const Vector2 vec = v;
        out_f64[0] = vec.x;
        out_f64[1] = vec.y;
        return JSB_FAST_RET_VECTOR2;
      }
      case Variant::VECTOR3: {
        const Vector3 vec = v;
        out_f64[0] = vec.x;
        out_f64[1] = vec.y;
        out_f64[2] = vec.z;
        return JSB_FAST_RET_VECTOR3;
      }
      case Variant::VECTOR4: {
        const Vector4 vec = v;
        out_f64[0] = vec.x;
        out_f64[1] = vec.y;
        out_f64[2] = vec.z;
        out_f64[3] = vec.w;
        return JSB_FAST_RET_VECTOR4;
      }
      case Variant::QUATERNION: {
        const Quaternion q = v;
        out_f64[0] = q.x;
        out_f64[1] = q.y;
        out_f64[2] = q.z;
        out_f64[3] = q.w;
        return JSB_FAST_RET_QUATERNION;
      }
      case Variant::COLOR: {
        const Color c = v;
        out_f64[0] = c.r;
        out_f64[1] = c.g;
        out_f64[2] = c.b;
        out_f64[3] = c.a;
        return JSB_FAST_RET_COLOR;
      }
      case Variant::OBJECT: {
        Object *obj = v;
        if (obj == nullptr) {
          return JSB_FAST_RET_NIL;
        }
        const uint32_t class_id = godottsx_typed_class_id_for_object(obj);
        const uint64_t object_handle = registry.bind_object(obj, class_id, false);
        return write_fast_object_result(object_handle, class_id, out_f64);
      }
      default:
        break;
    }
  }

  const int32_t fallback_mem_status = validate_linear_memory(fallback_res, fallback_res_size, 4);
  if (fallback_mem_status != JSB_TYPED_ABI_OK) {
    return fallback_mem_status;
  }
  const int32_t fallback_status = write_dispatch_success_response(
      runtime_id,
      result,
      frame,
      registry,
      fallback_res,
      fallback_res_size);
  if (fallback_status != JSB_TYPED_ABI_OK) {
    return fallback_status;
  }
  return JSB_FAST_RET_FALLBACK_ENCODED;
}

struct ContainerOperationResult {
  Variant value;
  GodotTSXVariantCellHandle handle;
  uint32_t packed_wire_kind = JSB_TYPED_ABI_VALUE_NIL;
  bool has_handle = false;
};

struct ContainerWorkingState {
  Variant original;
  Variant working;
};

Variant resolve_container_working_value(
    std::vector<ContainerWorkingState> &working_states,
    const Variant &container,
    bool mutates_container) {
  for (const ContainerWorkingState &state : working_states) {
    if (UtilityFunctions::is_same(state.original, container)) {
      return state.working;
    }
  }
  if (!mutates_container) return container;

  ContainerWorkingState state;
  state.original = container;
  if (container.get_type() == Variant::ARRAY) {
    state.working = Array(container).duplicate(false);
  } else if (container.get_type() == Variant::DICTIONARY) {
    state.working = Dictionary(container).duplicate(false);
  } else {
    return container;
  }
  working_states.push_back(state);
  return working_states.back().working;
}

void commit_container_working_states(const std::vector<ContainerWorkingState> &working_states) {
  for (const ContainerWorkingState &state : working_states) {
    if (state.original.get_type() == Variant::ARRAY) {
      Array original(state.original);
      const Array working(state.working);
      original.assign(working);
    } else if (state.original.get_type() == Variant::DICTIONARY) {
      Dictionary original(state.original);
      const Dictionary working(state.working);
      original.assign(working);
    }
  }
}

struct DecodedContainerOperation {
  GodotTSXTypedAbiV2ContainerOperationRecord record;
  GodotTSXVariantCellHandle handle;
  Variant key;
  Variant value;
  Variant::Type expected_packed_type = Variant::NIL;
  bool has_key = false;
  bool has_value = false;
};

int32_t process_container_batch(
    bool write,
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size) {
  const int32_t request_memory_status = validate_linear_memory(request, request_size, 4);
  if (request_memory_status != JSB_TYPED_ABI_OK) return request_memory_status;
  const int32_t response_memory_status = validate_linear_memory(response, response_size, 4);
  if (response_memory_status != JSB_TYPED_ABI_OK) return response_memory_status;
  GodotTSXTypedAbiV2ContainerBatchRequest batch;
  if (!read_wire(request, request_size, 0, batch)) {
    return JSB_TYPED_ABI_BOUNDS;
  }
  if (batch.magic != GODOTTSX_TYPED_ABI_V2_MAGIC || batch.version != GODOTTSX_TYPED_ABI_V2_VERSION) {
    return JSB_TYPED_ABI_VERSION_MISMATCH;
  }
  if (batch.runtime_id != runtime_id) {
    return JSB_TYPED_ABI_RUNTIME_STALE;
  }
  if (!checked_span(batch.operations_offset, batch.operation_count, sizeof(GodotTSXTypedAbiV2ContainerOperationRecord), request_size)) {
    return batch.operation_count > GODOTTSX_TYPED_ABI_V2_MAX_BATCH ? JSB_TYPED_ABI_COUNT_LIMIT : JSB_TYPED_ABI_BOUNDS;
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    std::vector<DecodedContainerOperation> operations;
    operations.reserve(batch.operation_count);
    for (uint32_t index = 0; index < batch.operation_count; ++index) {
      DecodedContainerOperation decoded;
      const uint32_t operation_offset = batch.operations_offset + index * sizeof(decoded.record);
      if (!read_wire(request, request_size, operation_offset, decoded.record)) {
        return JSB_TYPED_ABI_BOUNDS;
      }
      decoded.handle.runtime_id = decoded.record.container_runtime_id;
      decoded.handle.slot = decoded.record.container_slot;
      decoded.handle.generation = decoded.record.container_generation;
      decoded.handle.kind = decoded.record.container_kind;
      GodotTSXTypedArgDescriptorV2 key_descriptor;
      GodotTSXTypedArgDescriptorV2 value_descriptor;
      decoded.has_key = decode_value(decoded.record.key, request, request_size, registry, key_descriptor);
      decoded.has_value = decode_value(decoded.record.value, request, request_size, registry, value_descriptor);
      decoded.key = decoded.has_key ? GodotTSXTypedValueCodec::to_variant(key_descriptor.value) : Variant();
      decoded.value = decoded.has_value ? GodotTSXTypedValueCodec::to_variant(value_descriptor.value) : Variant();

      const bool create_packed = decoded.record.operation == JSB_TYPED_CONTAINER_CREATE_PACKED;
      const bool create_container = decoded.record.operation == JSB_TYPED_CONTAINER_CREATE_CONTAINER;
      const bool packed_handle = decoded.handle.kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY;
      if (create_packed || packed_handle) {
        if (!packed_variant_type(decoded.record.result_index, decoded.expected_packed_type)) {
          return JSB_TYPED_ABI_TYPE_MISMATCH;
        }
      }
      if (create_packed) {
        if (!write || !decoded.has_value || packed_wire_kind(decoded.value.get_type()) != decoded.record.result_index) {
          return JSB_TYPED_ABI_TYPE_MISMATCH;
        }
      } else if (create_container) {
        Variant empty_container;
        uint32_t empty_packed_wire_kind = JSB_TYPED_ABI_VALUE_NIL;
        if (!write || !make_empty_container_variant(
                decoded.record.result_index,
                empty_container,
                empty_packed_wire_kind)) {
          return JSB_TYPED_ABI_TYPE_MISMATCH;
        }
      } else {
        if (!decoded.handle.is_valid()) return JSB_TYPED_ABI_RUNTIME_STALE;
        if (packed_handle) {
          const GodotTSXVariantCellError type_error = registry.variant_cells().validate_packed_array_type(
              decoded.handle,
              decoded.expected_packed_type);
          if (type_error != JSB_VARIANT_CELL_OK) return cell_error_to_status(type_error);
        }
      }
      switch (decoded.record.operation) {
        case JSB_TYPED_CONTAINER_SIZE:
        case JSB_TYPED_CONTAINER_ITERATE:
        case JSB_TYPED_CONTAINER_DUPLICATE:
          break;
        case JSB_TYPED_CONTAINER_GET_INDEX:
        case JSB_TYPED_CONTAINER_GET_KEY:
        case JSB_TYPED_CONTAINER_HAS_KEY:
          if (!decoded.has_key) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        case JSB_TYPED_CONTAINER_SET_INDEX:
        case JSB_TYPED_CONTAINER_SET_KEY:
          if (!write || !decoded.has_key || !decoded.has_value) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        case JSB_TYPED_CONTAINER_PUSH:
          if (!write || !decoded.has_value) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        case JSB_TYPED_CONTAINER_ERASE:
          if (!write) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        case JSB_TYPED_CONTAINER_CREATE_PACKED:
          break;
        case JSB_TYPED_CONTAINER_CREATE_CONTAINER:
          break;
        case JSB_TYPED_CONTAINER_CLEAR:
          if (!write) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        case JSB_TYPED_CONTAINER_RELEASE:
          if (!write) return JSB_TYPED_ABI_TYPE_MISMATCH;
          break;
        default:
          return JSB_TYPED_ABI_INVALID_ARGUMENT;
      }
      operations.push_back(std::move(decoded));
    }

    GodotTSXVariantCellMutationTransaction transaction;
    const GodotTSXVariantCellError begin_error = registry.variant_cells().begin_mutation_transaction(transaction);
    if (begin_error != JSB_VARIANT_CELL_OK) return cell_error_to_status(begin_error);
    auto fail_transaction = [&](int32_t status) -> int32_t {
      registry.variant_cells().rollback_mutation_transaction(transaction);
      return status;
    };

    std::vector<ContainerOperationResult> results;
    results.reserve(batch.operation_count);
    std::vector<ContainerWorkingState> working_states;
    working_states.reserve(batch.operation_count);
    for (const DecodedContainerOperation &operation : operations) {
      const GodotTSXVariantCellHandle &handle = operation.handle;
      const Variant &key = operation.key;
      const Variant &input_value = operation.value;
      Variant result;

      if (operation.record.operation == JSB_TYPED_CONTAINER_CREATE_CONTAINER) {
        Variant empty_container;
        uint32_t created_packed_wire_kind = JSB_TYPED_ABI_VALUE_NIL;
        if (!make_empty_container_variant(
                operation.record.result_index,
                empty_container,
                created_packed_wire_kind)) {
          return fail_transaction(JSB_TYPED_ABI_TYPE_MISMATCH);
        }
        GodotTSXVariantCellHandle created;
        const GodotTSXVariantCellError create_error = registry.variant_cells().create(
            empty_container,
            created,
            &transaction);
        if (create_error != JSB_VARIANT_CELL_OK) return fail_transaction(cell_error_to_status(create_error));
        ContainerOperationResult handle_result;
        handle_result.handle = created;
        handle_result.packed_wire_kind = created_packed_wire_kind;
        handle_result.has_handle = true;
        results.push_back(handle_result);
        continue;
      }

      if (operation.record.operation == JSB_TYPED_CONTAINER_CREATE_PACKED) {
        const uint32_t requested_wire_kind = operation.record.result_index;
        GodotTSXVariantCellHandle created;
        const GodotTSXVariantCellError create_error = registry.variant_cells().create(input_value, created, &transaction);
        if (create_error != JSB_VARIANT_CELL_OK) return fail_transaction(cell_error_to_status(create_error));
        ContainerOperationResult handle_result;
        handle_result.handle = created;
        handle_result.packed_wire_kind = requested_wire_kind;
        handle_result.has_handle = true;
        results.push_back(handle_result);
        continue;
      }

      if (handle.kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY) {
        const uint32_t result_packed_wire_kind = operation.record.result_index;

        GodotTSXVariantCellError direct_error = JSB_VARIANT_CELL_OK;
        switch (operation.record.operation) {
          case JSB_TYPED_CONTAINER_SIZE: {
            int64_t size = 0;
            direct_error = registry.variant_cells().size(handle, size, operation.expected_packed_type);
            result = size;
            break;
          }
          case JSB_TYPED_CONTAINER_GET_INDEX:
            direct_error = registry.variant_cells().get_indexed(handle, key, result, operation.expected_packed_type);
            break;
          case JSB_TYPED_CONTAINER_SET_INDEX:
            direct_error = registry.variant_cells().set_indexed(
                handle,
                key,
                input_value,
                operation.expected_packed_type,
                &transaction);
            result = true;
            break;
          case JSB_TYPED_CONTAINER_PUSH: {
            direct_error = registry.variant_cells().push_back(
                handle,
                input_value,
                operation.expected_packed_type,
                &transaction);
            if (direct_error == JSB_VARIANT_CELL_OK) {
              int64_t size = 0;
              direct_error = registry.variant_cells().size(handle, size, operation.expected_packed_type);
              result = size;
            }
            break;
          }
          case JSB_TYPED_CONTAINER_ERASE:
            direct_error = registry.variant_cells().clear(handle, operation.expected_packed_type, &transaction);
            result = true;
            break;
          case JSB_TYPED_CONTAINER_CLEAR:
            direct_error = registry.variant_cells().clear(handle, operation.expected_packed_type, &transaction);
            result = true;
            break;
          case JSB_TYPED_CONTAINER_DUPLICATE: {
            GodotTSXVariantCellHandle duplicated;
            direct_error = registry.variant_cells().duplicate(
                handle,
                false,
                duplicated,
                operation.expected_packed_type,
                &transaction);
            if (direct_error == JSB_VARIANT_CELL_OK) {
              ContainerOperationResult handle_result;
              handle_result.handle = duplicated;
              handle_result.packed_wire_kind = result_packed_wire_kind;
              handle_result.has_handle = true;
              results.push_back(handle_result);
            }
            break;
          }
          case JSB_TYPED_CONTAINER_RELEASE:
            direct_error = registry.variant_cells().release(
                handle,
                operation.expected_packed_type,
                &transaction);
            result = true;
            break;
          default:
            return fail_transaction(JSB_TYPED_ABI_INVALID_ARGUMENT);
        }
        if (direct_error != JSB_VARIANT_CELL_OK) return fail_transaction(cell_error_to_status(direct_error));
        if (operation.record.operation != JSB_TYPED_CONTAINER_DUPLICATE) {
          ContainerOperationResult value_result;
          value_result.value = result;
          results.push_back(value_result);
        }
        continue;
      }

      if (operation.record.operation == JSB_TYPED_CONTAINER_RELEASE) {
        const GodotTSXVariantCellError release_error = registry.variant_cells().release(
            handle,
            Variant::NIL,
            &transaction);
        if (release_error != JSB_VARIANT_CELL_OK) return fail_transaction(cell_error_to_status(release_error));
        ContainerOperationResult value_result;
        value_result.value = true;
        results.push_back(value_result);
        continue;
      }

      Variant container;
      const GodotTSXVariantCellError read_error = registry.variant_cells().read(handle, container);
      if (read_error != JSB_VARIANT_CELL_OK) {
        return fail_transaction(cell_error_to_status(read_error));
      }
      const bool mutates_container =
          operation.record.operation == JSB_TYPED_CONTAINER_SET_INDEX ||
          operation.record.operation == JSB_TYPED_CONTAINER_SET_KEY ||
          operation.record.operation == JSB_TYPED_CONTAINER_PUSH ||
          operation.record.operation == JSB_TYPED_CONTAINER_ERASE ||
          operation.record.operation == JSB_TYPED_CONTAINER_CLEAR;
      container = resolve_container_working_value(
          working_states,
          container,
          mutates_container);

      if (container.get_type() == Variant::ARRAY) {
        Array array(container);
        const int64_t array_index = static_cast<int64_t>(key);
        switch (operation.record.operation) {
          case JSB_TYPED_CONTAINER_SIZE:
            result = array.size();
            break;
          case JSB_TYPED_CONTAINER_GET_INDEX:
            if (array_index < 0 || array_index >= array.size()) return fail_transaction(JSB_TYPED_ABI_BOUNDS);
            result = array[array_index];
            break;
          case JSB_TYPED_CONTAINER_ITERATE: {
            const int64_t start = operation.has_key ? std::max<int64_t>(0, array_index) : 0;
            result = start < array.size() ? array[start] : Variant();
            break;
          }
          case JSB_TYPED_CONTAINER_DUPLICATE:
            result = array.duplicate(operation.has_key && bool(key));
            break;
          case JSB_TYPED_CONTAINER_SET_INDEX:
            if (array_index < 0 || array_index >= array.size()) return fail_transaction(JSB_TYPED_ABI_BOUNDS);
            array[array_index] = input_value;
            result = true;
            break;
          case JSB_TYPED_CONTAINER_PUSH:
            array.push_back(input_value);
            result = array.size();
            break;
          case JSB_TYPED_CONTAINER_ERASE: {
            const bool erased = array.find(input_value) >= 0;
            if (erased) array.erase(input_value);
            result = erased;
            break;
          }
          case JSB_TYPED_CONTAINER_CLEAR:
            array.clear();
            result = true;
            break;
          default:
            return fail_transaction(JSB_TYPED_ABI_INVALID_ARGUMENT);
        }
      } else if (container.get_type() == Variant::DICTIONARY) {
        Dictionary dictionary(container);
        switch (operation.record.operation) {
          case JSB_TYPED_CONTAINER_SIZE:
            result = dictionary.size();
            break;
          case JSB_TYPED_CONTAINER_GET_KEY:
            result = dictionary.get(key, Variant());
            break;
          case JSB_TYPED_CONTAINER_HAS_KEY:
            result = dictionary.has(key);
            break;
          case JSB_TYPED_CONTAINER_ITERATE: {
            const Array keys = dictionary.keys();
            const int64_t start = operation.has_key ? static_cast<int64_t>(key) : 0;
            if (start >= 0 && start < keys.size()) {
              Array entry;
              entry.push_back(keys[start]);
              entry.push_back(dictionary[keys[start]]);
              result = entry;
            }
            break;
          }
          case JSB_TYPED_CONTAINER_DUPLICATE:
            result = dictionary.duplicate(operation.has_key && bool(key));
            break;
          case JSB_TYPED_CONTAINER_SET_KEY:
            dictionary[key] = input_value;
            result = true;
            break;
          case JSB_TYPED_CONTAINER_ERASE:
            result = dictionary.erase(key);
            break;
          case JSB_TYPED_CONTAINER_CLEAR:
            dictionary.clear();
            result = true;
            break;
          default:
            return fail_transaction(JSB_TYPED_ABI_INVALID_ARGUMENT);
        }
      } else {
        return fail_transaction(JSB_TYPED_ABI_TYPE_MISMATCH);
      }

      ContainerOperationResult value_result;
      value_result.value = result;
      results.push_back(value_result);
    }

    uint64_t required = uint64_t(sizeof(GodotTSXTypedAbiV2Response)) +
        uint64_t(results.size()) * sizeof(GodotTSXTypedAbiV2ValueDescriptor);
    uint64_t payload_bytes = 0;
    for (const ContainerOperationResult &result : results) {
      if (result.has_handle) continue;
      if (!variant_payload_size(result.value, payload_bytes) ||
          !checked_response_size_add(required, payload_bytes)) {
        return fail_transaction(JSB_TYPED_ABI_RESPONSE_TOO_SMALL);
      }
    }

    auto encode = [&](uint8_t *target, uint32_t target_size) -> int32_t {
      GodotTSXTypedAbiV2Response response_header;
      const int32_t init_status = initialize_response(target, target_size, response_header);
      if (init_status != JSB_TYPED_ABI_OK) {
        return init_status;
      }
      response_header.data.success.value_offset = sizeof(GodotTSXTypedAbiV2Response);
      response_header.data.success.mutation_count = static_cast<uint32_t>(results.size());
      response_header.data.success.mutations_offset = response_header.data.success.value_offset;
      uint32_t payload_cursor = response_header.data.success.value_offset +
          static_cast<uint32_t>(results.size()) * sizeof(GodotTSXTypedAbiV2ValueDescriptor);
      for (uint32_t index = 0; index < results.size(); ++index) {
        GodotTSXTypedAbiV2ValueDescriptor result_wire;
        const bool encoded = results[index].has_handle
            ? encode_variant_handle_descriptor(results[index].handle, results[index].packed_wire_kind, result_wire)
            : encode_variant_descriptor(
                results[index].value,
                registry,
                target,
                target_size,
                payload_cursor,
                result_wire,
                &transaction);
        if (!encoded ||
            !write_wire(
                target,
                target_size,
                response_header.data.success.value_offset + index * sizeof(result_wire),
                result_wire)) {
          return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
        }
      }
      response_header.data.success.bytes_written = payload_cursor;
      return write_wire(target, target_size, 0, response_header)
          ? JSB_TYPED_ABI_OK
          : JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
    };

    std::vector<uint8_t> encoded(static_cast<size_t>(required), 0);
    const int32_t encode_status = encode(encoded.data(), static_cast<uint32_t>(encoded.size()));
    if (encode_status != JSB_TYPED_ABI_OK) {
      return fail_transaction(encode_status);
    }
    ContainerResponseReservation reservation;
    const int32_t reserve_status = reserve_container_response(
        runtime_id,
        static_cast<uint32_t>(encoded.size()),
        response_size,
        reservation);
    if (reserve_status != JSB_TYPED_ABI_OK) return fail_transaction(reserve_status);
    const GodotTSXVariantCellError commit_error = registry.variant_cells().commit_mutation_transaction(transaction);
    if (commit_error != JSB_VARIANT_CELL_OK) {
      cancel_container_response(reservation);
      return fail_transaction(cell_error_to_status(commit_error));
    }
    commit_container_working_states(working_states);
    return publish_container_response(reservation, std::move(encoded), response, response_size);
  });
}

} // namespace

uint32_t godottsx_web_typed_abi_register_runtime(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return 0;
  }
  const uint32_t runtime_id = registry->variant_cells().runtime_id();
  if (runtime_id == 0) {
    return 0;
  }
  auto session = std::make_shared<TypedAbiRuntimeSession>();
  session->registry = registry;
  session->runtime_id = runtime_id;
  std::lock_guard<std::mutex> lock(session_map_mutex);
  sessions[runtime_id] = session;
  if (sessions.size() == 1) {
    s_fast_single_runtime_id = runtime_id;
    s_fast_single_registry = registry;
  } else {
    s_fast_single_runtime_id = 0;
    s_fast_single_registry = nullptr;
  }
  return runtime_id;
}

void godottsx_web_typed_abi_unregister_runtime(uint32_t runtime_id, GodotTSXTypedBindingRegistry *registry) {
  std::shared_ptr<TypedAbiRuntimeSession> session;
  {
    std::lock_guard<std::mutex> lock(session_map_mutex);
    const auto found = sessions.find(runtime_id);
    if (found == sessions.end()) {
      return;
    }
    session = found->second;
    sessions.erase(found);
    if (sessions.size() == 1) {
      const auto &only = *sessions.begin();
      s_fast_single_runtime_id = only.first;
      s_fast_single_registry = only.second ? only.second->registry : nullptr;
    } else {
      s_fast_single_runtime_id = 0;
      s_fast_single_registry = nullptr;
      if (sessions.empty()) {
        web_compact_clear_cached_string_names();
      }
    }
  }
  std::lock_guard<std::mutex> lock(session->mutex);
  if (session->registry == registry) {
    session->registry = nullptr;
  }
}

GodotTSXTypedBindingRegistry *godottsx_web_typed_abi_resolve_registry(uint32_t runtime_id) {
#if defined(WEB_ENABLED)
  if (s_fast_single_registry != nullptr &&
      (runtime_id == 0 || runtime_id == s_fast_single_runtime_id)) {
    return s_fast_single_registry;
  }
#endif
  if (runtime_id == 0) {
    std::lock_guard<std::mutex> lock(session_map_mutex);
    if (sessions.size() == 1) {
      runtime_id = sessions.begin()->first;
    }
  }
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) {
    return nullptr;
  }
  std::lock_guard<std::mutex> lock(session->mutex);
  return session->runtime_id == runtime_id ? session->registry : nullptr;
}

} // namespace godot

extern "C" {

uint32_t godottsx_typed_abi_version() {
  return godot::GODOTTSX_TYPED_ABI_V2_VERSION;
}

uint32_t godottsx_typed_abi_capabilities() {
  return godot::JSB_TYPED_ABI_CAP_ALL;
}

uint32_t godottsx_typed_abi_runtime_id() {
  std::lock_guard<std::mutex> lock(godot::session_map_mutex);
  return godot::sessions.size() == 1 ? godot::sessions.begin()->first : 0;
}

uintptr_t godottsx_typed_abi_alloc(uint32_t size) {
  return reinterpret_cast<uintptr_t>(std::malloc(size));
}

void godottsx_typed_abi_free(uintptr_t pointer) {
  std::free(reinterpret_cast<void *>(pointer));
}

int32_t godottsx_typed_abi_dispatch_v2(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size) {
  using namespace godot;
  const int32_t request_memory_status = validate_linear_memory(request, request_size, 4);
  if (request_memory_status != JSB_TYPED_ABI_OK) return request_memory_status;
  const int32_t response_memory_status = validate_linear_memory(response, response_size, 4);
  if (response_memory_status != JSB_TYPED_ABI_OK) return response_memory_status;
  GodotTSXTypedAbiV2DispatchRequest call;
  if (!read_wire(request, request_size, 0, call)) {
    return JSB_TYPED_ABI_BOUNDS;
  }
  if (call.magic != GODOTTSX_TYPED_ABI_V2_MAGIC || call.version != GODOTTSX_TYPED_ABI_V2_VERSION) {
    return JSB_TYPED_ABI_VERSION_MISMATCH;
  }
  if (call.runtime_id != runtime_id) {
    return JSB_TYPED_ABI_RUNTIME_STALE;
  }
  if (call.argument_count > GODOTTSX_TYPED_MAX_ARGS) {
    return JSB_TYPED_ABI_COUNT_LIMIT;
  }
  if (!checked_span(call.arguments_offset, call.argument_count, sizeof(GodotTSXTypedAbiV2ValueDescriptor), request_size)) {
    return JSB_TYPED_ABI_BOUNDS;
  }

  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    for (uint32_t index = 0; index < call.argument_count; ++index) {
      GodotTSXTypedAbiV2ValueDescriptor wire;
      if (!read_wire(request, request_size, call.arguments_offset + index * sizeof(wire), wire)) {
        return JSB_TYPED_ABI_BOUNDS;
      }
      GodotTSXTypedArgDescriptorV2 descriptor;
      if (!decode_value(wire, request, request_size, registry, descriptor) || !frame.push_v2(descriptor)) {
        return JSB_TYPED_ABI_TYPE_MISMATCH;
      }
    }

    GodotTSXTypedCallResult result;
    switch (call.operation) {
      case JSB_TYPED_DISPATCH_METHOD:
        result = web_compact_call_method(registry, call.class_id, call.method_id, call.object_handle, frame, GodotTSXTypedMethodCallKind::INSTANCE);
        break;
      case JSB_TYPED_DISPATCH_CONSTRUCTOR:
        if (frame.size() != 0) return JSB_TYPED_ABI_TYPE_MISMATCH;
        result = web_compact_call_constructor(registry, call.class_id);
        break;
      case JSB_TYPED_DISPATCH_PROPERTY_GET:
        if (frame.size() != 0) return JSB_TYPED_ABI_TYPE_MISMATCH;
        result = web_compact_call_property_get(registry, call.class_id, call.method_id, call.object_handle);
        break;
      case JSB_TYPED_DISPATCH_PROPERTY_SET:
        result = web_compact_call_property_set(registry, call.class_id, call.method_id, call.object_handle, frame.data(), frame.size());
        break;
      case JSB_TYPED_DISPATCH_SIGNAL_CONNECT:
        result = web_compact_call_signal_connect(registry, call.class_id, call.method_id, call.object_handle, frame.data(), frame.size());
        break;
      case JSB_TYPED_DISPATCH_UTILITY:
        result = registry.call_utility_function(call.method_id, frame.data(), frame.size());
        break;
      case JSB_TYPED_DISPATCH_BUILTIN: {
        if (frame.size() < 1) return JSB_TYPED_ABI_TYPE_MISMATCH;
        GodotTSXTypedCallFrame builtin_frame;
        for (int idx = 1; idx < frame.size(); idx += 1) {
          if (!builtin_frame.push_v2(frame.data_v2()[idx])) {
            return JSB_TYPED_ABI_TYPE_MISMATCH;
          }
        }
        if (frame.data()[0].kind == GodotTSXTypedValueKind::NIL) {
          result = registry.call_static_builtin_method_v2(call.class_id, call.method_id, builtin_frame);
        } else {
          result = registry.call_builtin_method_v2(call.class_id, call.method_id, frame.data()[0], builtin_frame);
        }
        for (int m_idx = 0; m_idx < builtin_frame.mutation_size(); m_idx += 1) {
          GodotTSXTypedMutationRecordV2 mutation = builtin_frame.mutations()[m_idx];
          mutation.argument_index += 1u;
          frame.push_mutation(mutation);
        }
        break;
      }
      case JSB_TYPED_DISPATCH_OBJECT_RELEASE:
        if (frame.size() != 0) return JSB_TYPED_ABI_TYPE_MISMATCH;
        result = make_bool_result(registry.dispose_object(call.object_handle));
        break;
      case JSB_TYPED_DISPATCH_SINGLETON_METHOD:
        if (call.object_handle != 0) return JSB_TYPED_ABI_TYPE_MISMATCH;
        result = web_compact_call_method(registry, call.class_id, call.method_id, 0, frame, GodotTSXTypedMethodCallKind::SINGLETON);
        break;
      case JSB_TYPED_DISPATCH_STATIC_METHOD:
        if (call.object_handle != 0) return JSB_TYPED_ABI_TYPE_MISMATCH;
        result = web_compact_call_method(registry, call.class_id, call.method_id, 0, frame, GodotTSXTypedMethodCallKind::STATIC);
        break;
      default:
        return JSB_TYPED_ABI_INVALID_ARGUMENT;
    }
    if (result.error != GodotTSXTypedError::OK) {
      GodotTSXTypedAbiV2Response response_header;
      const int32_t init_status = initialize_response(response, response_size, response_header);
      if (init_status != JSB_TYPED_ABI_OK) {
        return init_status;
      }
      response_header.status = typed_error_to_status(result.error);
      response_header.error_code = static_cast<uint32_t>(result.error);
      write_wire(response, response_size, 0, response_header);
      return response_header.status;
    }
    return write_dispatch_success_response(runtime_id, result, frame, registry, response, response_size);
  });
}

int32_t godottsx_typed_abi_resume_v2(
    uint32_t runtime_id,
    uint32_t continuation_id,
    uint8_t *response,
    uint32_t response_size) {
  using namespace godot;
  const int32_t memory_status = validate_linear_memory(response, response_size, 4);
  if (memory_status != JSB_TYPED_ABI_OK) {
    return memory_status;
  }
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) {
    return JSB_TYPED_ABI_RUNTIME_NOT_FOUND;
  }

  std::vector<uint8_t> encoded;
  {
    std::lock_guard<std::mutex> lock(session->mutex);
    if (session->registry == nullptr || session->runtime_id != runtime_id) {
      return JSB_TYPED_ABI_RUNTIME_STALE;
    }
    const auto found = session->pending_responses.find(continuation_id);
    if (continuation_id == 0 || found == session->pending_responses.end()) {
      return JSB_TYPED_ABI_RUNTIME_STALE;
    }
    if (found->second.size() > response_size) {
      if (response_size >= sizeof(GodotTSXTypedAbiV2Response)) {
        GodotTSXTypedAbiV2Response resize_header;
        std::memset(&resize_header, 0, sizeof(resize_header));
        resize_header.magic = GODOTTSX_TYPED_ABI_V2_MAGIC;
        resize_header.version = GODOTTSX_TYPED_ABI_V2_VERSION;
        resize_header.status = JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
        resize_header.data.resize.required_bytes = static_cast<uint32_t>(found->second.size());
        resize_header.data.resize.continuation_id = continuation_id;
        resize_header.data.resize.bytes_written = sizeof(GodotTSXTypedAbiV2Response);
        std::memset(response, 0, response_size);
        write_wire(response, response_size, 0, resize_header);
      }
      return JSB_TYPED_ABI_RESPONSE_TOO_SMALL;
    }
    session->pending_response_bytes -= found->second.size();
    encoded = std::move(found->second);
    session->pending_responses.erase(found);
  }
  std::memcpy(response, encoded.data(), encoded.size());
  return JSB_TYPED_ABI_OK;
}

int32_t godottsx_typed_abi_discard_v2(uint32_t runtime_id, uint32_t continuation_id) {
  using namespace godot;
  const std::shared_ptr<TypedAbiRuntimeSession> session = resolve_session(runtime_id);
  if (!session) {
    return JSB_TYPED_ABI_RUNTIME_NOT_FOUND;
  }
  std::lock_guard<std::mutex> lock(session->mutex);
  if (session->registry == nullptr || session->runtime_id != runtime_id) {
    return JSB_TYPED_ABI_RUNTIME_STALE;
  }
  const auto found = session->pending_responses.find(continuation_id);
  if (continuation_id == 0 || found == session->pending_responses.end()) {
    return JSB_TYPED_ABI_RUNTIME_STALE;
  }
  session->pending_response_bytes -= found->second.size();
  session->pending_responses.erase(found);
  return JSB_TYPED_ABI_OK;
}

int32_t godottsx_typed_container_batch_read(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size) {
  return godot::process_container_batch(false, runtime_id, request, request_size, response, response_size);
}

int32_t godottsx_typed_container_batch_write(
    uint32_t runtime_id,
    const uint8_t *request,
    uint32_t request_size,
    uint8_t *response,
    uint32_t response_size) {
  return godot::process_container_batch(true, runtime_id, request, request_size, response, response_size);
}

int32_t godottsx_web_fast_call_0(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_obj1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    uint32_t arg_class_id,
    uint32_t arg_lo,
    uint32_t arg_hi,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_object(arg_class_id, join_u32_handle(arg_lo, arg_hi)));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_vec3(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double x,
    double y,
    double z,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_vector3(Vector3(x, y, z)));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_get_prop(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  if (fallback_res != nullptr && fallback_res_size > 0) {
    const int32_t res_status = validate_linear_memory(fallback_res, fallback_res_size, 1);
    if (res_status != JSB_TYPED_ABI_OK) return res_status;
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    Variant slow_variant;
    uint8_t slow_tag = 0;
    uint32_t slow_class_id = 0;
    const int32_t fast_rc = web_compact_fast_get_prop(
        registry,
        class_id,
        prop_id,
        join_u32_handle(handle_lo, handle_hi),
        out_f64,
        fallback_res,
        fallback_res_size,
        &slow_variant,
        &slow_tag,
        &slow_class_id);
    if (fast_rc != kWebFastRetNeedSlowPath && fast_rc != kWebFastRetSlowVariant) {
      return fast_rc;
    }
    GodotTSXTypedCallFrame frame;
    if (fast_rc == kWebFastRetSlowVariant) {
      const GodotTSXTypedCallResult result = web_compact_encode_slow_return(
          slow_variant, slow_tag, slow_class_id, false);
      return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
    }
    const GodotTSXTypedCallResult result = web_compact_call_property_get(
        registry,
        class_id,
        prop_id,
        join_u32_handle(handle_lo, handle_hi));
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_set_bool(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    int32_t value) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_bool(registry, class_id, prop_id, handle, value != 0);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    const GodotTSXTypedValue arg = GodotTSXTypedValueCodec::encode_bool(value != 0);
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_set_number(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double value,
    int32_t is_int) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_number(registry, class_id, prop_id, handle, value, is_int != 0);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    const GodotTSXTypedValue arg = is_int != 0
        ? GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(value))
        : GodotTSXTypedValueCodec::encode_float(value);
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_set_vec3(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double x,
    double y,
    double z) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_vec3(registry, class_id, prop_id, handle, x, y, z);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    const GodotTSXTypedValue arg = GodotTSXTypedValueCodec::encode_vector3(Vector3(x, y, z));
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_singleton_int1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    int32_t arg0,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(arg0)));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        0,
        frame,
        GodotTSXTypedMethodCallKind::SINGLETON);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_free_object(
    uint32_t runtime_id,
    uint32_t handle_lo,
    uint32_t handle_hi) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    return registry.dispose_object(join_u32_handle(handle_lo, handle_hi)) ? 1 : 0;
  });
}

int32_t godottsx_web_fast_call_bool1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    int32_t arg0,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_bool(arg0 != 0));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_num1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double arg0,
    int32_t is_int,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(
        is_int != 0
            ? GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(arg0))
            : GodotTSXTypedValueCodec::encode_float(arg0));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_str1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    const uint8_t *str_ptr,
    uint32_t str_len,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  String text;
  if (str_len > 0) {
    const int32_t str_status = validate_linear_memory(str_ptr, str_len, 1);
    if (str_status != JSB_TYPED_ABI_OK) return str_status;
    text = String::utf8(reinterpret_cast<const char *>(str_ptr), static_cast<int64_t>(str_len));
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_string(text));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_vec2(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double x,
    double y,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_vector2(Vector2(x, y)));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_num2(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double a0,
    int32_t a0_is_int,
    double a1,
    int32_t a1_is_int,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(
        a0_is_int != 0
            ? GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(a0))
            : GodotTSXTypedValueCodec::encode_float(a0));
    frame.push(
        a1_is_int != 0
            ? GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(a1))
            : GodotTSXTypedValueCodec::encode_float(a1));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_str_obj(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    const uint8_t *str_ptr,
    uint32_t str_len,
    uint32_t arg_class_id,
    uint32_t arg_lo,
    uint32_t arg_hi,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  if (str_len > 0) {
    const int32_t str_status = validate_linear_memory(str_ptr, str_len, 1);
    if (str_status != JSB_TYPED_ABI_OK) return str_status;
  }
  if (fallback_res != nullptr && fallback_res_size > 0) {
    const int32_t res_status = validate_linear_memory(fallback_res, fallback_res_size, 1);
    if (res_status != JSB_TYPED_ABI_OK) return res_status;
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    Variant slow_variant;
    uint8_t slow_tag = 0;
    uint32_t slow_class_id = 0;
    bool slow_obj_ret_var = false;
    const int32_t fast_rc = web_compact_fast_call_str_obj(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        reinterpret_cast<const char *>(str_ptr),
        str_len,
        arg_class_id,
        join_u32_handle(arg_lo, arg_hi),
        out_f64,
        fallback_res,
        fallback_res_size,
        &slow_variant,
        &slow_tag,
        &slow_class_id,
        &slow_obj_ret_var);
    if (fast_rc != kWebFastRetSlowVariant) {
      return fast_rc;
    }
    GodotTSXTypedCallFrame frame;
    const GodotTSXTypedCallResult fallback_result = web_compact_encode_slow_return(
        slow_variant, slow_tag, slow_class_id, slow_obj_ret_var);
    return encode_fast_return(runtime_id, fallback_result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_call_vec3_2(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double x0,
    double y0,
    double z0,
    double x1,
    double y1,
    double z1,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_vector3(Vector3(x0, y0, z0)));
    frame.push(GodotTSXTypedValueCodec::encode_vector3(Vector3(x1, y1, z1)));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        join_u32_handle(handle_lo, handle_hi),
        frame,
        GodotTSXTypedMethodCallKind::INSTANCE);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_set_str(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    const uint8_t *str_ptr,
    uint32_t str_len) {
  using namespace godot;
  if (str_len > 0) {
    const int32_t str_status = validate_linear_memory(str_ptr, str_len, 1);
    if (str_status != JSB_TYPED_ABI_OK) return str_status;
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_str(
        registry,
        class_id,
        prop_id,
        handle,
        reinterpret_cast<const char *>(str_ptr),
        str_len);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    String text;
    if (str_len > 0) {
      text = String::utf8(reinterpret_cast<const char *>(str_ptr), static_cast<int64_t>(str_len));
    }
    const GodotTSXTypedValue arg = GodotTSXTypedValueCodec::encode_string(text);
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_set_vec2(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double x,
    double y) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_vec2(registry, class_id, prop_id, handle, x, y);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    const GodotTSXTypedValue arg = GodotTSXTypedValueCodec::encode_vector2(Vector2(x, y));
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_set_vec4(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    double a,
    double b,
    double c,
    double d,
    int32_t kind) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const int32_t fast_rc = web_compact_fast_set_vec4(registry, class_id, prop_id, handle, a, b, c, d, kind);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    GodotTSXTypedValue arg;
    if (kind == 1) {
      arg = GodotTSXTypedValueCodec::encode_quaternion(Quaternion(a, b, c, d));
    } else if (kind == 2) {
      arg = GodotTSXTypedValueCodec::encode_color(Color(a, b, c, d));
    } else {
      arg = GodotTSXTypedValueCodec::encode_vector4(Vector4(a, b, c, d));
    }
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_set_obj(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t prop_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    uint32_t arg_class_id,
    uint32_t arg_lo,
    uint32_t arg_hi) {
  using namespace godot;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    const uint64_t handle = join_u32_handle(handle_lo, handle_hi);
    const uint64_t arg_handle = join_u32_handle(arg_lo, arg_hi);
    const int32_t fast_rc = web_compact_fast_set_obj(registry, class_id, prop_id, handle, arg_class_id, arg_handle);
    if (fast_rc != kWebFastRetNeedSlowPath) return fast_rc;
    const GodotTSXTypedValue arg = GodotTSXTypedValueCodec::encode_object(arg_class_id, arg_handle);
    const GodotTSXTypedCallResult result = web_compact_call_property_set(
        registry,
        class_id,
        prop_id,
        handle,
        &arg,
        1);
    return result.error == GodotTSXTypedError::OK ? JSB_TYPED_ABI_OK : typed_error_to_status(result.error);
  });
}

int32_t godottsx_web_fast_construct(
    uint32_t runtime_id,
    uint32_t class_id,
    double *out_f64) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    const GodotTSXTypedCallResult result = web_compact_call_constructor(registry, class_id);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, nullptr, 0);
  });
}

int32_t godottsx_web_fast_singleton_0(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        0,
        frame,
        GodotTSXTypedMethodCallKind::SINGLETON);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

int32_t godottsx_web_fast_singleton_str1(
    uint32_t runtime_id,
    uint32_t class_id,
    uint32_t method_id,
    const uint8_t *str_ptr,
    uint32_t str_len,
    double *out_f64,
    uint8_t *fallback_res,
    uint32_t fallback_res_size) {
  using namespace godot;
  const int32_t out_status = validate_linear_memory(out_f64, 32, 8);
  if (out_status != JSB_TYPED_ABI_OK) return out_status;
  String text;
  if (str_len > 0) {
    const int32_t str_status = validate_linear_memory(str_ptr, str_len, 1);
    if (str_status != JSB_TYPED_ABI_OK) return str_status;
    text = String::utf8(reinterpret_cast<const char *>(str_ptr), static_cast<int64_t>(str_len));
  }
  return with_registry(runtime_id, [&](GodotTSXTypedBindingRegistry &registry) -> int32_t {
    GodotTSXTypedCallFrame frame;
    frame.push(GodotTSXTypedValueCodec::encode_string(text));
    const GodotTSXTypedCallResult result = web_compact_call_method(
        registry,
        class_id,
        method_id,
        0,
        frame,
        GodotTSXTypedMethodCallKind::SINGLETON);
    return encode_fast_return(runtime_id, result, frame, registry, out_f64, fallback_res, fallback_res_size);
  });
}

}
