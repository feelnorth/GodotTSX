#include "godottsx_variant_cell_store.h"

#include "godottsx_packed_array_signature.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>

#include <atomic>
#include <cstring>
#include <exception>
#include <limits>

namespace godot {

namespace {

std::atomic<uint32_t> next_variant_cell_runtime_id{1};

uint32_t allocate_runtime_id() {
  uint32_t runtime_id = 0;
  while (runtime_id == 0) {
    runtime_id = next_variant_cell_runtime_id.fetch_add(1);
  }
  return runtime_id;
}

uint32_t advance_generation(uint32_t generation) {
  generation += 1;
  return generation == 0 ? 1 : generation;
}

bool strict_index(const Variant &value, int64_t &out_index) {
  if (value.get_type() != Variant::INT) return false;
  out_index = int64_t(value);
  return true;
}

template <typename PackedArray>
struct PackedArrayTraits;

template <>
struct PackedArrayTraits<PackedByteArray> {
  using Element = int64_t;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::INT) return false;
    const int64_t converted = int64_t(value);
    if (converted < 0 || converted > std::numeric_limits<uint8_t>::max()) return false;
    out_value = converted;
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedInt32Array> {
  using Element = int64_t;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::INT) return false;
    const int64_t converted = int64_t(value);
    if (converted < std::numeric_limits<int32_t>::min() ||
        converted > std::numeric_limits<int32_t>::max()) {
      return false;
    }
    out_value = converted;
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedInt64Array> {
  using Element = int64_t;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::INT) return false;
    out_value = int64_t(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedFloat32Array> {
  using Element = double;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::FLOAT) return false;
    out_value = double(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedFloat64Array> {
  using Element = double;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::FLOAT) return false;
    out_value = double(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedStringArray> {
  using Element = String;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::STRING) return false;
    out_value = String(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedVector2Array> {
  using Element = Vector2;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::VECTOR2) return false;
    out_value = Vector2(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedVector3Array> {
  using Element = Vector3;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::VECTOR3) return false;
    out_value = Vector3(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedVector4Array> {
  using Element = Vector4;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::VECTOR4) return false;
    out_value = Vector4(value);
    return true;
  }
};

template <>
struct PackedArrayTraits<PackedColorArray> {
  using Element = Color;
  static bool convert(const Variant &value, Element &out_value) {
    if (value.get_type() != Variant::COLOR) return false;
    out_value = Color(value);
    return true;
  }
};

template <typename PackedArray>
int64_t packed_array_size(const Variant &storage) {
  return PackedArray(storage).size();
}

template <typename PackedArray>
GodotTSXVariantCellError packed_array_get(
    const Variant &storage,
    int64_t index,
    Variant &out_value) {
  const PackedArray array(storage);
  if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
  out_value = array.get(index);
  return JSB_VARIANT_CELL_OK;
}

template <typename PackedArray>
GodotTSXVariantCellError packed_array_set(
    Variant &storage,
    int64_t index,
    const Variant &value) {
  PackedArray array(storage);
  if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
  typename PackedArrayTraits<PackedArray>::Element converted;
  if (!PackedArrayTraits<PackedArray>::convert(value, converted)) {
    return JSB_VARIANT_CELL_TYPE_MISMATCH;
  }
  array.set(index, converted);
  storage = array;
  return JSB_VARIANT_CELL_OK;
}

template <typename PackedArray>
GodotTSXVariantCellError packed_array_push_back(
    Variant &storage,
    const Variant &value,
    int64_t *out_size) {
  typename PackedArrayTraits<PackedArray>::Element converted;
  if (!PackedArrayTraits<PackedArray>::convert(value, converted)) {
    return JSB_VARIANT_CELL_TYPE_MISMATCH;
  }
  PackedArray array(storage);
  array.push_back(converted);
  storage = array;
  if (out_size != nullptr) *out_size = array.size();
  return JSB_VARIANT_CELL_OK;
}

template <typename PackedArray>
void packed_array_clear(Variant &storage) {
  PackedArray array(storage);
  array.clear();
  storage = array;
}

template <typename PackedArray>
Variant packed_array_duplicate(const Variant &storage) {
  return PackedArray(storage);
}

} // namespace

bool GodotTSXVariantCellHandle::is_valid() const {
  return runtime_id != 0 && generation != 0 && kind != JSB_VARIANT_CELL_KIND_INVALID;
}

GodotTSXVariantCellMutationTransaction::~GodotTSXVariantCellMutationTransaction() {
  if (active && store != nullptr) {
    store->rollback_mutation_transaction(*this);
  }
}

bool GodotTSXVariantCellMutationTransaction::is_active() const {
  return active;
}

GodotTSXVariantCellError GodotTSXVariantCellReleaseQueue::enqueue(
    const GodotTSXVariantCellHandle &handle) {
  std::lock_guard<std::mutex> lock(mutex);
  if (!accepting) return JSB_VARIANT_CELL_STORE_DISPOSED;
  pending_releases.push_back(handle);
  pending_count.store(pending_releases.size(), std::memory_order_release);
  return JSB_VARIANT_CELL_OK;
}

std::vector<GodotTSXVariantCellHandle> GodotTSXVariantCellReleaseQueue::drain() {
  std::vector<GodotTSXVariantCellHandle> releases;
  std::lock_guard<std::mutex> lock(mutex);
  releases.swap(pending_releases);
  pending_count.store(0, std::memory_order_release);
  return releases;
}

std::vector<GodotTSXVariantCellHandle> GodotTSXVariantCellReleaseQueue::close_and_drain() {
  std::vector<GodotTSXVariantCellHandle> releases;
  std::lock_guard<std::mutex> lock(mutex);
  accepting = false;
  releases.swap(pending_releases);
  pending_count.store(0, std::memory_order_release);
  return releases;
}

uint64_t GodotTSXVariantCellReleaseQueue::size() const {
  std::lock_guard<std::mutex> lock(mutex);
  return pending_releases.size();
}

Dictionary GodotTSXVariantCellStoreSnapshot::to_dictionary() const {
  Dictionary result;
  result["runtimeId"] = int64_t(runtime_id);
  result["activeCount"] = int64_t(active_count);
  result["allocatedSlots"] = int64_t(allocated_slots);
  result["reusableSlots"] = int64_t(reusable_slots);
  result["pendingReleaseCount"] = int64_t(pending_release_count);
  result["createCount"] = int64_t(create_count);
  result["directOperationCount"] = int64_t(direct_operation_count);
  result["readCount"] = int64_t(read_count);
  result["writeCount"] = int64_t(write_count);
  result["releaseQueueDrainCount"] = int64_t(release_queue_drain_count);
  result["releaseQueueDrainedHandleCount"] = int64_t(release_queue_drained_handle_count);
  result["safepointFlushCount"] = int64_t(safepoint_flush_count);
  result["disposed"] = disposed;
  return result;
}

GodotTSXVariantCellStore::GodotTSXVariantCellStore()
    : store_runtime_id(allocate_runtime_id()),
      owner_thread(std::this_thread::get_id()),
#if defined(_WIN32)
      owner_win32_tid(GetCurrentThreadId()),
#endif
      release_queue(std::make_shared<GodotTSXVariantCellReleaseQueue>()) {}

GodotTSXVariantCellStore::~GodotTSXVariantCellStore() {
  if (!is_owner_thread()) std::terminate();
  teardown();
}

GodotTSXVariantCellError GodotTSXVariantCellStore::start_session() {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  if (!disposed) return JSB_VARIANT_CELL_OK;
  cells.clear();
  reusable_slots.clear();
  active_count = 0;
  create_count = 0;
  direct_operation_count = 0;
  read_count = 0;
  write_count = 0;
  release_queue_drain_count = 0;
  release_queue_drained_handle_count = 0;
  safepoint_flush_count = 0;
  store_runtime_id = allocate_runtime_id();
  release_queue = std::make_shared<GodotTSXVariantCellReleaseQueue>();
  disposed = false;
  mutation_transaction_active = false;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::create(
    const Variant &value,
    GodotTSXVariantCellHandle &out_handle,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError transaction_error = validate_transaction(transaction);
  if (transaction_error != JSB_VARIANT_CELL_OK) return transaction_error;
  return create_on_owner_thread(value, out_handle, transaction);
}

GodotTSXVariantCellError GodotTSXVariantCellStore::create_on_owner_thread(
    const Variant &value,
    GodotTSXVariantCellHandle &out_handle,
    GodotTSXVariantCellMutationTransaction *transaction) {

  uint32_t slot = 0;
  if (!reusable_slots.empty()) {
    slot = reusable_slots.back();
    const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, slot);
    if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
    reusable_slots.pop_back();
  } else {
    slot = uint32_t(cells.size());
    cells.emplace_back();
  }
  Cell &cell = cells[slot];
  cell.value = value;
  cell.kind = kind_for_variant(value);
  cell.active = true;
  active_count += 1;
  out_handle.runtime_id = store_runtime_id;
  out_handle.slot = slot;
  out_handle.generation = cell.generation;
  out_handle.kind = cell.kind;
  create_count += 1;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::read(const GodotTSXVariantCellHandle &handle, Variant &out_value) const {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  const Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  out_value = cell->value;
  read_count += 1;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::write(
    const GodotTSXVariantCellHandle &handle,
    const Variant &value,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const uint32_t new_kind = kind_for_variant(value);
  if (new_kind != cell->kind) return JSB_VARIANT_CELL_WRONG_KIND;
  const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, handle.slot);
  if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
  cell->value = value;
  write_count += 1;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::size(
    const GodotTSXVariantCellHandle &handle,
    int64_t &out_size,
    Variant::Type expected_packed_type) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;

  switch (cell->value.get_type()) {
    case Variant::ARRAY:
      out_size = Array(cell->value).size();
      return JSB_VARIANT_CELL_OK;
    case Variant::DICTIONARY:
      out_size = Dictionary(cell->value).size();
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_BYTE_ARRAY:
      out_size = packed_array_size<PackedByteArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_INT32_ARRAY:
      out_size = packed_array_size<PackedInt32Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_INT64_ARRAY:
      out_size = packed_array_size<PackedInt64Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_FLOAT32_ARRAY:
      out_size = packed_array_size<PackedFloat32Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_FLOAT64_ARRAY:
      out_size = packed_array_size<PackedFloat64Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_STRING_ARRAY:
      out_size = packed_array_size<PackedStringArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR2_ARRAY:
      out_size = packed_array_size<PackedVector2Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR3_ARRAY:
      out_size = packed_array_size<PackedVector3Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR4_ARRAY:
      out_size = packed_array_size<PackedVector4Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_COLOR_ARRAY:
      out_size = packed_array_size<PackedColorArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::get_indexed(
    const GodotTSXVariantCellHandle &handle,
    const Variant &index,
    Variant &out_value,
    Variant::Type expected_packed_type,
    bool *out_found,
    Variant *out_container_identity) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;
  if (out_found != nullptr) *out_found = true;
  if (out_container_identity != nullptr) *out_container_identity = Variant();

  if (cell->value.get_type() == Variant::DICTIONARY) {
    const Dictionary dictionary(cell->value);
    const bool found = dictionary.has(index);
    if (out_found != nullptr) *out_found = found;
    out_value = found ? dictionary.get(index, Variant()) : Variant();
    if (found && out_container_identity != nullptr &&
        (out_value.get_type() == Variant::ARRAY || out_value.get_type() == Variant::DICTIONARY)) {
      *out_container_identity = cell->value;
    }
    return JSB_VARIANT_CELL_OK;
  }

  int64_t numeric_index = 0;
  if (!strict_index(index, numeric_index)) return JSB_VARIANT_CELL_TYPE_MISMATCH;
  switch (cell->value.get_type()) {
    case Variant::ARRAY: {
      const Array array(cell->value);
      if (numeric_index < 0 || numeric_index >= array.size()) {
        return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      }
      out_value = array.get(numeric_index);
      if (out_container_identity != nullptr &&
          (out_value.get_type() == Variant::ARRAY || out_value.get_type() == Variant::DICTIONARY)) {
        *out_container_identity = cell->value;
      }
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_BYTE_ARRAY:
      return packed_array_get<PackedByteArray>(cell->value, numeric_index, out_value);
    case Variant::PACKED_INT32_ARRAY:
      return packed_array_get<PackedInt32Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_INT64_ARRAY:
      return packed_array_get<PackedInt64Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_FLOAT32_ARRAY:
      return packed_array_get<PackedFloat32Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_FLOAT64_ARRAY:
      return packed_array_get<PackedFloat64Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_STRING_ARRAY:
      return packed_array_get<PackedStringArray>(cell->value, numeric_index, out_value);
    case Variant::PACKED_VECTOR2_ARRAY:
      return packed_array_get<PackedVector2Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_VECTOR3_ARRAY:
      return packed_array_get<PackedVector3Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_VECTOR4_ARRAY:
      return packed_array_get<PackedVector4Array>(cell->value, numeric_index, out_value);
    case Variant::PACKED_COLOR_ARRAY:
      return packed_array_get<PackedColorArray>(cell->value, numeric_index, out_value);
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::get_packed_number(
    const GodotTSXVariantCellHandle &handle,
    int64_t index,
    Variant::Type expected_packed_type,
    int64_t &out_integer,
    double &out_float) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;

  switch (expected_packed_type) {
    case Variant::PACKED_BYTE_ARRAY: {
      const PackedByteArray array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      out_integer = array[index];
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT32_ARRAY: {
      const PackedInt32Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      out_integer = array[index];
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT64_ARRAY: {
      const PackedInt64Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      out_integer = array[index];
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      const PackedFloat32Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      out_float = array[index];
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      const PackedFloat64Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      out_float = array[index];
      return JSB_VARIANT_CELL_OK;
    }
    default:
      return JSB_VARIANT_CELL_TYPE_MISMATCH;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::set_indexed(
    const GodotTSXVariantCellHandle &handle,
    const Variant &index,
    const Variant &value,
    Variant::Type expected_packed_type,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, handle.slot);
  if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
  direct_operation_count += 1;

  if (cell->value.get_type() == Variant::DICTIONARY) {
    Dictionary dictionary(cell->value);
    return dictionary.set(index, value)
        ? JSB_VARIANT_CELL_OK
        : JSB_VARIANT_CELL_OPERATION_FAILED;
  }

  int64_t numeric_index = 0;
  if (!strict_index(index, numeric_index)) return JSB_VARIANT_CELL_TYPE_MISMATCH;
  switch (cell->value.get_type()) {
    case Variant::ARRAY: {
      Array array(cell->value);
      if (numeric_index < 0 || numeric_index >= array.size()) {
        return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      }
      array.set(numeric_index, value);
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_BYTE_ARRAY:
      return packed_array_set<PackedByteArray>(cell->value, numeric_index, value);
    case Variant::PACKED_INT32_ARRAY:
      return packed_array_set<PackedInt32Array>(cell->value, numeric_index, value);
    case Variant::PACKED_INT64_ARRAY:
      return packed_array_set<PackedInt64Array>(cell->value, numeric_index, value);
    case Variant::PACKED_FLOAT32_ARRAY:
      return packed_array_set<PackedFloat32Array>(cell->value, numeric_index, value);
    case Variant::PACKED_FLOAT64_ARRAY:
      return packed_array_set<PackedFloat64Array>(cell->value, numeric_index, value);
    case Variant::PACKED_STRING_ARRAY:
      return packed_array_set<PackedStringArray>(cell->value, numeric_index, value);
    case Variant::PACKED_VECTOR2_ARRAY:
      return packed_array_set<PackedVector2Array>(cell->value, numeric_index, value);
    case Variant::PACKED_VECTOR3_ARRAY:
      return packed_array_set<PackedVector3Array>(cell->value, numeric_index, value);
    case Variant::PACKED_VECTOR4_ARRAY:
      return packed_array_set<PackedVector4Array>(cell->value, numeric_index, value);
    case Variant::PACKED_COLOR_ARRAY:
      return packed_array_set<PackedColorArray>(cell->value, numeric_index, value);
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::set_packed_number(
    const GodotTSXVariantCellHandle &handle,
    int64_t index,
    Variant::Type expected_packed_type,
    int64_t integer,
    double number) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;

  switch (expected_packed_type) {
    case Variant::PACKED_BYTE_ARRAY: {
      if (integer < 0 || integer > std::numeric_limits<uint8_t>::max()) return JSB_VARIANT_CELL_TYPE_MISMATCH;
      PackedByteArray array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      array.set(index, uint8_t(integer));
      cell->value = array;
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT32_ARRAY: {
      if (integer < std::numeric_limits<int32_t>::min() || integer > std::numeric_limits<int32_t>::max()) return JSB_VARIANT_CELL_TYPE_MISMATCH;
      PackedInt32Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      array.set(index, int32_t(integer));
      cell->value = array;
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT64_ARRAY: {
      PackedInt64Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      array.set(index, integer);
      cell->value = array;
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      PackedFloat32Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      array.set(index, float(number));
      cell->value = array;
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      PackedFloat64Array array(cell->value);
      if (index < 0 || index >= array.size()) return JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
      array.set(index, number);
      cell->value = array;
      return JSB_VARIANT_CELL_OK;
    }
    default:
      return JSB_VARIANT_CELL_TYPE_MISMATCH;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::push_back(
    const GodotTSXVariantCellHandle &handle,
    const Variant &value,
    Variant::Type expected_packed_type,
    GodotTSXVariantCellMutationTransaction *transaction,
    int64_t *out_size) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, handle.slot);
  if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
  direct_operation_count += 1;

  switch (cell->value.get_type()) {
    case Variant::ARRAY: {
      Array array(cell->value);
      array.push_back(value);
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_BYTE_ARRAY:
      return packed_array_push_back<PackedByteArray>(cell->value, value, out_size);
    case Variant::PACKED_INT32_ARRAY:
      return packed_array_push_back<PackedInt32Array>(cell->value, value, out_size);
    case Variant::PACKED_INT64_ARRAY:
      return packed_array_push_back<PackedInt64Array>(cell->value, value, out_size);
    case Variant::PACKED_FLOAT32_ARRAY:
      return packed_array_push_back<PackedFloat32Array>(cell->value, value, out_size);
    case Variant::PACKED_FLOAT64_ARRAY:
      return packed_array_push_back<PackedFloat64Array>(cell->value, value, out_size);
    case Variant::PACKED_STRING_ARRAY:
      return packed_array_push_back<PackedStringArray>(cell->value, value, out_size);
    case Variant::PACKED_VECTOR2_ARRAY:
      return packed_array_push_back<PackedVector2Array>(cell->value, value, out_size);
    case Variant::PACKED_VECTOR3_ARRAY:
      return packed_array_push_back<PackedVector3Array>(cell->value, value, out_size);
    case Variant::PACKED_VECTOR4_ARRAY:
      return packed_array_push_back<PackedVector4Array>(cell->value, value, out_size);
    case Variant::PACKED_COLOR_ARRAY:
      return packed_array_push_back<PackedColorArray>(cell->value, value, out_size);
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::push_packed_number(
    const GodotTSXVariantCellHandle &handle,
    Variant::Type expected_packed_type,
    int64_t integer,
    double number,
    int64_t *out_size) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;

  switch (expected_packed_type) {
    case Variant::PACKED_BYTE_ARRAY: {
      if (integer < 0 || integer > std::numeric_limits<uint8_t>::max()) return JSB_VARIANT_CELL_TYPE_MISMATCH;
      PackedByteArray array(cell->value);
      array.push_back(uint8_t(integer));
      cell->value = array;
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT32_ARRAY: {
      if (integer < std::numeric_limits<int32_t>::min() || integer > std::numeric_limits<int32_t>::max()) return JSB_VARIANT_CELL_TYPE_MISMATCH;
      PackedInt32Array array(cell->value);
      array.push_back(int32_t(integer));
      cell->value = array;
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_INT64_ARRAY: {
      PackedInt64Array array(cell->value);
      array.push_back(integer);
      cell->value = array;
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      PackedFloat32Array array(cell->value);
      array.push_back(float(number));
      cell->value = array;
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      PackedFloat64Array array(cell->value);
      array.push_back(number);
      cell->value = array;
      if (out_size != nullptr) *out_size = array.size();
      return JSB_VARIANT_CELL_OK;
    }
    default:
      return JSB_VARIANT_CELL_TYPE_MISMATCH;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::clear(
    const GodotTSXVariantCellHandle &handle,
    Variant::Type expected_packed_type,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, handle.slot);
  if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
  direct_operation_count += 1;

  switch (cell->value.get_type()) {
    case Variant::ARRAY: {
      Array array(cell->value);
      array.clear();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::DICTIONARY: {
      Dictionary dictionary(cell->value);
      dictionary.clear();
      return JSB_VARIANT_CELL_OK;
    }
    case Variant::PACKED_BYTE_ARRAY:
      packed_array_clear<PackedByteArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_INT32_ARRAY:
      packed_array_clear<PackedInt32Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_INT64_ARRAY:
      packed_array_clear<PackedInt64Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_FLOAT32_ARRAY:
      packed_array_clear<PackedFloat32Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_FLOAT64_ARRAY:
      packed_array_clear<PackedFloat64Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_STRING_ARRAY:
      packed_array_clear<PackedStringArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR2_ARRAY:
      packed_array_clear<PackedVector2Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR3_ARRAY:
      packed_array_clear<PackedVector3Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_VECTOR4_ARRAY:
      packed_array_clear<PackedVector4Array>(cell->value);
      return JSB_VARIANT_CELL_OK;
    case Variant::PACKED_COLOR_ARRAY:
      packed_array_clear<PackedColorArray>(cell->value);
      return JSB_VARIANT_CELL_OK;
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

GodotTSXVariantCellError GodotTSXVariantCellStore::has_key(
    const GodotTSXVariantCellHandle &handle,
    const Variant &key,
    bool &out_has_key) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  direct_operation_count += 1;
  if (cell->value.get_type() != Variant::DICTIONARY) return JSB_VARIANT_CELL_WRONG_KIND;
  out_has_key = Dictionary(cell->value).has(key);
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::erase_key(
    const GodotTSXVariantCellHandle &handle,
    const Variant &key,
    bool &out_erased) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  direct_operation_count += 1;
  if (cell->value.get_type() != Variant::DICTIONARY) return JSB_VARIANT_CELL_WRONG_KIND;
  Dictionary dictionary(cell->value);
  out_erased = dictionary.erase(key);
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::dictionary_entries(
    const GodotTSXVariantCellHandle &handle,
    Dictionary &out_dictionary) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  if (cell->value.get_type() != Variant::DICTIONARY) return JSB_VARIANT_CELL_WRONG_KIND;
  direct_operation_count += 1;
  out_dictionary = Dictionary(cell->value);
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::duplicate(
    const GodotTSXVariantCellHandle &handle,
    bool deep,
    GodotTSXVariantCellHandle &out_handle,
    Variant::Type expected_packed_type,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  direct_operation_count += 1;

  Variant duplicated;
  switch (cell->value.get_type()) {
    case Variant::ARRAY:
      duplicated = Array(cell->value).duplicate(deep);
      break;
    case Variant::DICTIONARY:
      duplicated = Dictionary(cell->value).duplicate(deep);
      break;
    case Variant::PACKED_BYTE_ARRAY:
      duplicated = packed_array_duplicate<PackedByteArray>(cell->value);
      break;
    case Variant::PACKED_INT32_ARRAY:
      duplicated = packed_array_duplicate<PackedInt32Array>(cell->value);
      break;
    case Variant::PACKED_INT64_ARRAY:
      duplicated = packed_array_duplicate<PackedInt64Array>(cell->value);
      break;
    case Variant::PACKED_FLOAT32_ARRAY:
      duplicated = packed_array_duplicate<PackedFloat32Array>(cell->value);
      break;
    case Variant::PACKED_FLOAT64_ARRAY:
      duplicated = packed_array_duplicate<PackedFloat64Array>(cell->value);
      break;
    case Variant::PACKED_STRING_ARRAY:
      duplicated = packed_array_duplicate<PackedStringArray>(cell->value);
      break;
    case Variant::PACKED_VECTOR2_ARRAY:
      duplicated = packed_array_duplicate<PackedVector2Array>(cell->value);
      break;
    case Variant::PACKED_VECTOR3_ARRAY:
      duplicated = packed_array_duplicate<PackedVector3Array>(cell->value);
      break;
    case Variant::PACKED_VECTOR4_ARRAY:
      duplicated = packed_array_duplicate<PackedVector4Array>(cell->value);
      break;
    case Variant::PACKED_COLOR_ARRAY:
      duplicated = packed_array_duplicate<PackedColorArray>(cell->value);
      break;
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
  return create_on_owner_thread(duplicated, out_handle, transaction);
}

GodotTSXVariantCellError GodotTSXVariantCellStore::release(
    const GodotTSXVariantCellHandle &handle,
    Variant::Type expected_packed_type,
    GodotTSXVariantCellMutationTransaction *transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  Cell *cell = nullptr;
  const GodotTSXVariantCellError validation_error = validate_handle(handle, cell);
  if (validation_error != JSB_VARIANT_CELL_OK) return validation_error;
  const GodotTSXVariantCellError type_error = validate_expected_packed_type(*cell, expected_packed_type);
  if (type_error != JSB_VARIANT_CELL_OK) return type_error;
  const GodotTSXVariantCellError capture_error = capture_transaction_cell(transaction, handle.slot);
  if (capture_error != JSB_VARIANT_CELL_OK) return capture_error;
  const GodotTSXVariantCellError release_error = release_on_owner_thread(handle);
  if (release_error != JSB_VARIANT_CELL_OK) return release_error;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::validate_packed_array_type(
    const GodotTSXVariantCellHandle &handle,
    Variant::Type expected_packed_type) const {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  const Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  return validate_expected_packed_type(*cell, expected_packed_type);
}

GodotTSXVariantCellError GodotTSXVariantCellStore::begin_mutation_transaction(
    GodotTSXVariantCellMutationTransaction &transaction) {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  if (mutation_transaction_active || transaction.active) return JSB_VARIANT_CELL_OPERATION_FAILED;
  transaction.store = this;
  transaction.cell_snapshots.clear();
  transaction.reusable_slots = reusable_slots;
  transaction.initial_cells_size = cells.size();
  transaction.active_count = active_count;
  transaction.direct_operation_count = direct_operation_count;
  transaction.active = true;
  mutation_transaction_active = true;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::commit_mutation_transaction(
    GodotTSXVariantCellMutationTransaction &transaction) {
  const GodotTSXVariantCellError error = validate_transaction(&transaction);
  if (error != JSB_VARIANT_CELL_OK) return error;
  transaction.active = false;
  transaction.store = nullptr;
  transaction.cell_snapshots.clear();
  transaction.reusable_slots.clear();
  mutation_transaction_active = false;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::rollback_mutation_transaction(
    GodotTSXVariantCellMutationTransaction &transaction) {
  const GodotTSXVariantCellError error = validate_transaction(&transaction);
  if (error != JSB_VARIANT_CELL_OK) return error;
  if (cells.size() > transaction.initial_cells_size) {
    cells.resize(static_cast<size_t>(transaction.initial_cells_size));
  }
  for (const GodotTSXVariantCellMutationTransaction::CellSnapshot &snapshot : transaction.cell_snapshots) {
    if (snapshot.slot >= cells.size()) continue;
    Cell &cell = cells[snapshot.slot];
    cell.value = snapshot.value;
    cell.generation = snapshot.generation;
    cell.kind = snapshot.kind;
    cell.active = snapshot.active;
  }
  reusable_slots = transaction.reusable_slots;
  active_count = transaction.active_count;
  direct_operation_count = transaction.direct_operation_count;
  transaction.active = false;
  transaction.store = nullptr;
  transaction.cell_snapshots.clear();
  transaction.reusable_slots.clear();
  mutation_transaction_active = false;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::validate_transaction(
    const GodotTSXVariantCellMutationTransaction *transaction) const {
  if (transaction == nullptr) return JSB_VARIANT_CELL_OK;
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  return transaction->active && transaction->store == this && mutation_transaction_active
      ? JSB_VARIANT_CELL_OK
      : JSB_VARIANT_CELL_OPERATION_FAILED;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::capture_transaction_cell(
    GodotTSXVariantCellMutationTransaction *transaction,
    uint32_t slot) {
  const GodotTSXVariantCellError error = validate_transaction(transaction);
  if (error != JSB_VARIANT_CELL_OK || transaction == nullptr) return error;
  if (slot >= cells.size()) return JSB_VARIANT_CELL_STALE_HANDLE;
  for (const GodotTSXVariantCellMutationTransaction::CellSnapshot &snapshot : transaction->cell_snapshots) {
    if (snapshot.slot == slot) return JSB_VARIANT_CELL_OK;
  }
  const Cell &cell = cells[slot];
  GodotTSXVariantCellMutationTransaction::CellSnapshot snapshot;
  snapshot.slot = slot;
  snapshot.value = cell.value;
  snapshot.generation = cell.generation;
  snapshot.kind = cell.kind;
  snapshot.active = cell.active;
  transaction->cell_snapshots.push_back(snapshot);
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::validate_expected_packed_type(
    const Cell &cell,
    Variant::Type expected_packed_type) const {
  if (expected_packed_type == Variant::NIL) return JSB_VARIANT_CELL_OK;
  if (cell.kind != JSB_VARIANT_CELL_KIND_PACKED_ARRAY) return JSB_VARIANT_CELL_WRONG_KIND;
  return cell.value.get_type() == expected_packed_type
      ? JSB_VARIANT_CELL_OK
      : JSB_VARIANT_CELL_TYPE_MISMATCH;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::enqueue_release(const GodotTSXVariantCellHandle &handle) {
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  const std::shared_ptr<GodotTSXVariantCellReleaseQueue> queue = release_queue;
  return queue == nullptr ? JSB_VARIANT_CELL_STORE_DISPOSED : queue->enqueue(handle);
}

GodotTSXVariantCellError GodotTSXVariantCellStore::flush_release_queue() {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::drain_release_queue_on_owner_thread(
    bool close_queue) {
  if (!close_queue && (release_queue == nullptr || release_queue->empty_fast())) {
    release_queue_drain_count += 1;
    return JSB_VARIANT_CELL_OK;
  }
  const std::shared_ptr<GodotTSXVariantCellReleaseQueue> queue = release_queue;
  const std::vector<GodotTSXVariantCellHandle> releases =
      queue == nullptr
          ? std::vector<GodotTSXVariantCellHandle>()
          : (close_queue ? queue->close_and_drain() : queue->drain());
  release_queue_drain_count += 1;
  release_queue_drained_handle_count += releases.size();
  GodotTSXVariantCellError first_error = JSB_VARIANT_CELL_OK;
  for (const GodotTSXVariantCellHandle &handle : releases) {
    const GodotTSXVariantCellError error = release_on_owner_thread(handle);
    if (error != JSB_VARIANT_CELL_OK &&
        error != JSB_VARIANT_CELL_STALE_HANDLE &&
        first_error == JSB_VARIANT_CELL_OK) {
      first_error = error;
    }
  }
  return first_error;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::teardown() {
  if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
  if (disposed) return JSB_VARIANT_CELL_OK;
  const GodotTSXVariantCellError first_error = drain_release_queue_on_owner_thread(true);
  for (Cell &cell : cells) {
    if (!cell.active) continue;
    cell.value = Variant();
    cell.active = false;
    cell.kind = JSB_VARIANT_CELL_KIND_INVALID;
    cell.generation = advance_generation(cell.generation);
  }
  active_count = 0;
  reusable_slots.clear();
  disposed = true;
  return first_error;
}

GodotTSXVariantCellStoreSnapshot GodotTSXVariantCellStore::snapshot() const {
  GodotTSXVariantCellStoreSnapshot result;
  result.runtime_id = store_runtime_id;
  result.active_count = active_count;
  result.allocated_slots = cells.size();
  result.reusable_slots = reusable_slots.size();
  const std::shared_ptr<GodotTSXVariantCellReleaseQueue> queue = release_queue;
  result.pending_release_count = queue == nullptr ? 0 : queue->size();
  result.create_count = create_count;
  result.direct_operation_count = direct_operation_count;
  result.read_count = read_count;
  result.write_count = write_count;
  result.release_queue_drain_count = release_queue_drain_count;
  result.release_queue_drained_handle_count = release_queue_drained_handle_count;
  result.safepoint_flush_count = safepoint_flush_count;
  result.disposed = disposed;
  return result;
}

std::shared_ptr<GodotTSXVariantCellReleaseQueue> GodotTSXVariantCellStore::release_queue_token() const {
  return release_queue;
}

uint32_t GodotTSXVariantCellStore::runtime_id() const {
  return store_runtime_id;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::validate_handle(
    const GodotTSXVariantCellHandle &handle,
    const Cell *&out_cell) const {
  if (handle.runtime_id != store_runtime_id) return JSB_VARIANT_CELL_WRONG_RUNTIME;
  if (handle.slot >= cells.size()) return JSB_VARIANT_CELL_STALE_HANDLE;
  const Cell &cell = cells[handle.slot];
  if (!cell.active || cell.generation != handle.generation) return JSB_VARIANT_CELL_STALE_HANDLE;
  if (cell.kind != handle.kind) return JSB_VARIANT_CELL_WRONG_KIND;
  out_cell = &cell;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::validate_handle(
    const GodotTSXVariantCellHandle &handle,
    Cell *&out_cell) {
  const Cell *cell = nullptr;
  const GodotTSXVariantCellError error = static_cast<const GodotTSXVariantCellStore *>(this)->validate_handle(handle, cell);
  out_cell = const_cast<Cell *>(cell);
  return error;
}

GodotTSXVariantCellError GodotTSXVariantCellStore::release_on_owner_thread(const GodotTSXVariantCellHandle &handle) {
  Cell *cell = nullptr;
  const GodotTSXVariantCellError error = validate_handle(handle, cell);
  if (error != JSB_VARIANT_CELL_OK) return error;
  cell->value = Variant();
  cell->active = false;
  cell->kind = JSB_VARIANT_CELL_KIND_INVALID;
  cell->generation = advance_generation(cell->generation);
  reusable_slots.push_back(handle.slot);
  active_count -= 1;
  return JSB_VARIANT_CELL_OK;
}

uint32_t GodotTSXVariantCellStore::kind_for_variant(const Variant &value) {
  if (value.get_type() == Variant::ARRAY) return JSB_VARIANT_CELL_KIND_ARRAY;
  if (value.get_type() == Variant::DICTIONARY) return JSB_VARIANT_CELL_KIND_DICTIONARY;
  if (godottsx_is_packed_array_variant_type(value.get_type())) return JSB_VARIANT_CELL_KIND_PACKED_ARRAY;
  return JSB_VARIANT_CELL_KIND_VARIANT;
}

} // namespace godot
