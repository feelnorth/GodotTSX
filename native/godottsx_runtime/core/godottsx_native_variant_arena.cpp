#include "godottsx_native_variant_arena.h"

#include <godot_cpp/godot.hpp>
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

#if defined(_WIN32) && defined(_M_X64)
#include <intrin.h>
#endif

#include <array>
#include <atomic>
#include <chrono>
#include <cstring>
#include <exception>
#include <new>
#include <type_traits>
#include <unordered_set>
#include <utility>

namespace godot {

namespace {

std::atomic<uint32_t> next_native_variant_runtime_id{1};
std::atomic<uint64_t> next_native_variant_release_id{1};

uint32_t allocate_runtime_id() {
  uint32_t runtime_id = 0;
  while (runtime_id == 0) {
    runtime_id = next_native_variant_runtime_id.fetch_add(1);
  }
  return runtime_id;
}

uint32_t advance_generation(uint32_t generation) {
  generation += 1;
  return generation == 0 ? 1 : generation;
}

uint64_t allocate_release_id() {
  uint64_t release_id = 0;
  while (release_id == 0) {
    release_id = next_native_variant_release_id.fetch_add(1);
  }
  return release_id;
}

bool variant_requires_owner_thread_release(Variant::Type type) {
  switch (type) {
    case Variant::CALLABLE:
    case Variant::ARRAY:
    case Variant::DICTIONARY:
      return true;
    default:
      return false;
  }
}

#if GODOTTSX_NATIVE_CALL_SPEED
struct EmptyPackedPrototypes {
  PackedByteArray byte_array;
  PackedInt32Array int32_array;
  PackedInt64Array int64_array;
  PackedFloat32Array float32_array;
  PackedFloat64Array float64_array;
  PackedStringArray string_array;
  PackedVector2Array vector2_array;
  PackedVector3Array vector3_array;
  PackedVector4Array vector4_array;
  PackedColorArray color_array;
  std::array<GDExtensionConstTypePtr, Variant::VARIANT_MAX> packed_ptrs{};
  std::array<GDExtensionVariantFromTypeConstructorFunc, Variant::VARIANT_MAX>
      from_type_ctors{};

  EmptyPackedPrototypes() {
    auto reg = [&](Variant::Type type, GDExtensionConstTypePtr ptr) {
      packed_ptrs[size_t(type)] = ptr;
      from_type_ctors[size_t(type)] =
          gdextension_interface::get_variant_from_type_constructor(
              static_cast<GDExtensionVariantType>(type));
    };
    reg(Variant::PACKED_BYTE_ARRAY, byte_array._native_ptr());
    reg(Variant::PACKED_INT32_ARRAY, int32_array._native_ptr());
    reg(Variant::PACKED_INT64_ARRAY, int64_array._native_ptr());
    reg(Variant::PACKED_FLOAT32_ARRAY, float32_array._native_ptr());
    reg(Variant::PACKED_FLOAT64_ARRAY, float64_array._native_ptr());
    reg(Variant::PACKED_STRING_ARRAY, string_array._native_ptr());
    reg(Variant::PACKED_VECTOR2_ARRAY, vector2_array._native_ptr());
    reg(Variant::PACKED_VECTOR3_ARRAY, vector3_array._native_ptr());
    reg(Variant::PACKED_VECTOR4_ARRAY, vector4_array._native_ptr());
    reg(Variant::PACKED_COLOR_ARRAY, color_array._native_ptr());
  }
};

std::mutex g_empty_packed_proto_mutex;
std::unordered_set<const GodotTSXNativeVariantArena *> g_empty_packed_proto_owners;
std::atomic<const EmptyPackedPrototypes *> g_empty_packed_prototypes{nullptr};

void retain_empty_packed_prototypes(const GodotTSXNativeVariantArena *owner) {
  if (owner == nullptr ||
      gdextension_interface::get_variant_from_type_constructor == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_empty_packed_proto_mutex);
  g_empty_packed_proto_owners.insert(owner);
  if (g_empty_packed_prototypes.load(std::memory_order_relaxed) == nullptr) {
    g_empty_packed_prototypes.store(
        new (std::nothrow) EmptyPackedPrototypes(),
        std::memory_order_release);
  }
}

void release_empty_packed_prototypes(const GodotTSXNativeVariantArena *owner) {
  if (owner == nullptr) return;
  const EmptyPackedPrototypes *to_delete = nullptr;
  {
    std::lock_guard<std::mutex> lock(g_empty_packed_proto_mutex);
    g_empty_packed_proto_owners.erase(owner);
    if (g_empty_packed_proto_owners.empty()) {
      to_delete = g_empty_packed_prototypes.exchange(
          nullptr, std::memory_order_acq_rel);
    }
  }
  delete to_delete;
}
#endif

} // namespace

GodotTSXNativeVariantArena::RecordPage::RecordPage() {
#if defined(__cpp_exceptions)
  try {
    records = std::allocator<GodotTSXNativeVariantRecord>{}.allocate(
        GodotTSXNativeVariantArena::kRecordsPerPage);
  } catch (const std::bad_alloc &) {
    records = nullptr;
  }
#else
  records = static_cast<GodotTSXNativeVariantRecord *>(::operator new(
      sizeof(GodotTSXNativeVariantRecord) * GodotTSXNativeVariantArena::kRecordsPerPage,
      std::nothrow));
#endif
}

GodotTSXNativeVariantArena::RecordPage::~RecordPage() {
  if (records == nullptr) return;
  for (size_t index = 0; index < constructed_count; index += 1) {
    records[index].~GodotTSXNativeVariantRecord();
  }
#if defined(__cpp_exceptions)
  std::allocator<GodotTSXNativeVariantRecord>{}.deallocate(
      records,
      GodotTSXNativeVariantArena::kRecordsPerPage);
#else
  ::operator delete(records);
#endif
}

GodotTSXNativeVariantArena::GodotTSXNativeVariantArena(GodotTSXTypedBindingRegistry *p_registry)
    : registry(p_registry),
      arena_runtime_id(allocate_runtime_id()),
      owner_thread(std::this_thread::get_id()) {
#if defined(_WIN32) && defined(_M_X64)
  if constexpr (sizeof(std::thread::id) == sizeof(uint32_t)) {
    uint32_t raw_id = 0;
    std::memcpy(&raw_id, &owner_thread, sizeof(uint32_t));
    if (raw_id != 0 && raw_id == __readgsdword(0x48)) {
      owner_thread_os_id = raw_id;
    }
  }
#endif
}

GodotTSXNativeVariantArena::~GodotTSXNativeVariantArena() {
  if (!is_owner_thread()) {
    std::terminate();
  }
  if (teardown() != JSB_NATIVE_VARIANT_OK) {
    std::terminate();
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  release_empty_packed_prototypes(this);
#endif
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::start_session() {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;
#if GODOTTSX_NATIVE_CALL_SPEED
  retain_empty_packed_prototypes(this);
#endif

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (teardown_in_progress) return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    if (outstanding_backing_store_count.load(std::memory_order_acquire) != 0 ||
        pending_gc_release_count.load(std::memory_order_acquire) != 0 ||
        pending_gc_release_head.load(std::memory_order_acquire) != nullptr ||
        gc_recycle_in_progress_count != 0) {
      return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    }
    if (!disposed) return JSB_NATIVE_VARIANT_OK;
#if defined(__cpp_exceptions)
    try {
#endif
      free_list.clear();
      free_list.reserve(pages.size() * kRecordsPerPage);
      if (!pages.empty()) {
        RecordPage *page = pages.back().get();
        for (size_t index = kRecordsPerPage;
             index > page->constructed_count;
             index -= 1) {
          free_list.push_back({ &page->records[index - 1], false });
        }
      }
      for (const RecordPagePtr &page : pages) {
        for (size_t index = 0; index < page->constructed_count; index += 1) {
          GodotTSXNativeVariantRecord &record = page->records[index];
          if (record.release_callback_pending.load(std::memory_order_acquire) ||
              record.queued_for_owner_thread_release.load(std::memory_order_acquire) ||
              record.gc_recycle_in_progress) {
            free_list.clear();
            return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
          }
          record.next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
          free_list.push_back({ &record, true });
        }
      }
#if defined(__cpp_exceptions)
    } catch (...) {
      free_list.clear();
      return JSB_NATIVE_VARIANT_ALLOCATION_FAILED;
    }
#endif
    pending_gc_release_head.store(nullptr, std::memory_order_release);
    pending_gc_release_count.store(0, std::memory_order_release);
    arena_runtime_id = allocate_runtime_id();
    active_record_count = 0;
    record_allocation_count = 0;
    record_reuse_count = 0;
    explicit_dispose_count = 0;
    gc_release_request_count.store(0, std::memory_order_relaxed);
    record_release_count.store(0, std::memory_order_relaxed);
    gc_direct_recycle_count = 0;
    gc_enqueue_count.store(0, std::memory_order_relaxed);
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
    _InterlockedExchange64(reinterpret_cast<volatile long long *>(&gc_drain_count), 0);
#else
    gc_drain_count = 0;
#endif
    drained_record_count = 0;
    rejected_gc_enqueue_count.store(0, std::memory_order_relaxed);
    explicit_recycled_record_count = 0;
    teardown_in_progress = false;
    disposed = false;
  }
#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  {
    std::lock_guard<std::mutex> lock(debug_probe_mutex);
    debug_direct_recycle_probe_enabled = false;
    debug_direct_recycle_claimed = false;
    debug_teardown_waiting = false;
    debug_direct_recycle_continue = false;
    debug_owner_release_publish_probe_enabled = false;
    debug_owner_release_publish_pause_reached = false;
    debug_owner_release_publish_continue = false;
  }
#endif
  return JSB_NATIVE_VARIANT_OK;
}

GodotTSXNativeVariantRecord *GodotTSXNativeVariantArena::allocate(Variant value) {
  if (!is_owner_thread()) return nullptr;

  Variant prepared_value = std::move(value);
  for (;;) {
    {
      std::lock_guard<StateMutex> lock(state_mutex);
      if (disposed) return nullptr;
      if (!free_list.empty()) {
        const FreeRecordSlot slot = free_list.back();
        free_list.pop_back();
        GodotTSXNativeVariantRecord *record = slot.record;
        if (!slot.constructed) {
          RecordPage *page = pages.empty() ? nullptr : pages.back().get();
          if (page == nullptr ||
              record != page->records + page->constructed_count) {
            free_list.push_back(slot);
            return nullptr;
          }
          new (record) GodotTSXNativeVariantRecord();
          page->constructed_count += 1;
        }
        if (record->generation == 1) {
          record_allocation_count += 1;
        } else {
          record_reuse_count += 1;
        }
        record->arena = this;
        record->registry = registry;
        record->lifetime_token = nullptr;
        record->runtime_id = arena_runtime_id;
#if GODOTTSX_NATIVE_CALL_SPEED
        uint64_t local_release_id = next_owner_release_id++;
        if (local_release_id == 0) local_release_id = next_owner_release_id++;
        record->release_id = local_release_id;
#else
        record->release_id = allocate_release_id();
#endif
        std::swap(record->value, prepared_value);
        record->active = true;
        record->requires_owner_thread_release =
            variant_requires_owner_thread_release(record->value.get_type());
        record->queued_for_owner_thread_release.store(
            false,
            std::memory_order_relaxed);
        record->gc_recycle_in_progress = false;
        record->release_callback_pending.store(true, std::memory_order_release);
        record->next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
        record->payload_released_on_owner_thread.store(
            false,
            std::memory_order_relaxed);
        record->awaiting_gc_release.store(false, std::memory_order_relaxed);
        active_record_count += 1;
        outstanding_backing_store_count.fetch_add(1, std::memory_order_release);
        return record;
      }
    }
    if (!allocate_page()) return nullptr;
  }
}

#if GODOTTSX_NATIVE_CALL_SPEED
GodotTSXNativeVariantRecord *GodotTSXNativeVariantArena::allocate_empty_builtin(
    Variant::Type type) {
  if (!is_owner_thread()) return nullptr;
  if (type <= Variant::NIL || type >= Variant::VARIANT_MAX) return nullptr;

  for (;;) {
    {
      std::lock_guard<StateMutex> lock(state_mutex);
      if (disposed) return nullptr;
      if (!free_list.empty()) {
        const FreeRecordSlot slot = free_list.back();
        free_list.pop_back();
        GodotTSXNativeVariantRecord *record = slot.record;
        if (!slot.constructed) {
          RecordPage *page = pages.empty() ? nullptr : pages.back().get();
          if (page == nullptr ||
              record != page->records + page->constructed_count) {
            free_list.push_back(slot);
            return nullptr;
          }
          new (record) GodotTSXNativeVariantRecord();
          page->constructed_count += 1;
        }
        if (*reinterpret_cast<const uint32_t *>(record->value._native_ptr()) !=
            static_cast<uint32_t>(Variant::NIL)) {
          record->value = Variant();
        }
        const EmptyPackedPrototypes *protos =
            g_empty_packed_prototypes.load(std::memory_order_acquire);
        const size_t type_idx = static_cast<size_t>(type);
        if (protos != nullptr && protos->packed_ptrs[type_idx] != nullptr &&
            protos->from_type_ctors[type_idx] != nullptr) {
          protos->from_type_ctors[type_idx](
              record->value._native_ptr(),
              const_cast<GDExtensionTypePtr>(protos->packed_ptrs[type_idx]));
        } else {
          GDExtensionCallError call_error{};
          gdextension_interface::variant_construct(
              static_cast<GDExtensionVariantType>(type),
              record->value._native_ptr(),
              nullptr,
              0,
              &call_error);
          if (call_error.error != GDEXTENSION_CALL_OK) {
            gdextension_interface::variant_new_nil(record->value._native_ptr());
            free_list.push_back({ record, true });
            return nullptr;
          }
        }
        if (record->generation == 1) {
          record_allocation_count += 1;
        } else {
          record_reuse_count += 1;
        }
        record->arena = this;
        record->registry = registry;
        record->lifetime_token = nullptr;
        record->runtime_id = arena_runtime_id;
        uint64_t local_release_id = next_owner_release_id++;
        if (local_release_id == 0) local_release_id = next_owner_release_id++;
        record->release_id = local_release_id;
        record->active = true;
        record->requires_owner_thread_release =
            variant_requires_owner_thread_release(type);
        record->queued_for_owner_thread_release.store(
            false,
            std::memory_order_relaxed);
        record->gc_recycle_in_progress = false;
        record->release_callback_pending.store(true, std::memory_order_release);
        record->next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
        record->payload_released_on_owner_thread.store(
            false,
            std::memory_order_relaxed);
        record->awaiting_gc_release.store(false, std::memory_order_relaxed);
        active_record_count += 1;
        outstanding_backing_store_count.fetch_add(1, std::memory_order_release);
        return record;
      }
    }
    if (!allocate_page()) return nullptr;
  }
}
#endif

GodotTSXNativeVariantError GodotTSXNativeVariantArena::dispose(
    GodotTSXNativeVariantRecord *record) {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;
  Variant released_value;
  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (disposed) return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    const GodotTSXNativeVariantError validation = validate_record_locked(record, true);
    if (validation != JSB_NATIVE_VARIANT_OK) return validation;
    if (!record->active) return JSB_NATIVE_VARIANT_STALE_RECORD;

    std::swap(record->value, released_value);
    record->active = false;
    record->payload_released_on_owner_thread.store(
        true,
        std::memory_order_release);
    record->awaiting_gc_release.store(true, std::memory_order_release);
    explicit_dispose_count += 1;
    active_record_count -= 1;
  }
  released_value = Variant();
  return JSB_NATIVE_VARIANT_OK;
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::dispose_and_recycle(
    GodotTSXNativeVariantRecord *record,
    uint64_t captured_release_id) {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;

  Variant released_value;
  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (disposed) return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    const GodotTSXNativeVariantError validation =
        validate_record_locked(record, true);
    if (validation != JSB_NATIVE_VARIANT_OK) return validation;
    if (!record->active || captured_release_id == 0 ||
        captured_release_id != record->release_id ||
        record->queued_for_owner_thread_release.load(std::memory_order_acquire) ||
        record->gc_recycle_in_progress ||
        record->awaiting_gc_release.load(std::memory_order_acquire)) {
      return JSB_NATIVE_VARIANT_STALE_RECORD;
    }
    bool expected_pending = true;
    if (!record->release_callback_pending.compare_exchange_strong(
            expected_pending,
            false,
            std::memory_order_acq_rel,
            std::memory_order_acquire)) {
      return JSB_NATIVE_VARIANT_STALE_RECORD;
    }

    std::swap(record->value, released_value);
    record->active = false;
    record->payload_released_on_owner_thread.store(
        true,
        std::memory_order_release);
    record->awaiting_gc_release.store(false, std::memory_order_release);
    record->next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
    active_record_count -= 1;
    explicit_dispose_count += 1;
    record_release_count.fetch_add(1, std::memory_order_relaxed);
    outstanding_backing_store_count.fetch_sub(1, std::memory_order_acq_rel);
    // The sole pending release claim has been taken on the owner thread and
    // record->value is already swapped to NIL; recycle under the same lock
    // and destroy the detached Variant payload after unlocking (same pattern
    // as drain_gc_queue_at_safepoint).
    record->lifetime_token = nullptr;
    record->generation = advance_generation(record->generation);
    free_list.push_back({ record, true });
    explicit_recycled_record_count += 1;
  }
  return JSB_NATIVE_VARIANT_OK;
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::cancel_unpublished_record(
    GodotTSXNativeVariantRecord *record) {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;

  Variant released_value;
  uint32_t generation = 0;
  uint64_t release_id = 0;
  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (disposed) return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    const GodotTSXNativeVariantError validation =
        validate_record_locked(record, false);
    if (validation != JSB_NATIVE_VARIANT_OK) return validation;
    if (record->queued_for_owner_thread_release.load(std::memory_order_acquire) ||
        record->gc_recycle_in_progress ||
        record->awaiting_gc_release.load(std::memory_order_acquire) ||
        !record->release_callback_pending.load(std::memory_order_acquire)) {
      return JSB_NATIVE_VARIANT_STALE_RECORD;
    }
    generation = record->generation;
    release_id = record->release_id;
    std::swap(record->value, released_value);
    record->active = false;
    record->release_callback_pending.store(false, std::memory_order_release);
    record->next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
    active_record_count -= 1;
    outstanding_backing_store_count.fetch_sub(1, std::memory_order_acq_rel);
  }

  released_value = Variant();

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (disposed || !owns_record_locked(record) ||
        record->registry != registry ||
        record->runtime_id != arena_runtime_id ||
        record->generation != generation ||
        record->release_id != release_id ||
        record->release_callback_pending.load(std::memory_order_acquire) ||
        record->active) {
      return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
    }
    record->lifetime_token = nullptr;
    record->generation = advance_generation(record->generation);
    free_list.push_back({ record, true });
  }
  return JSB_NATIVE_VARIANT_OK;
}

void GodotTSXNativeVariantArena::release_from_gc_thread(
    GodotTSXNativeVariantRecord *record,
    uint64_t captured_release_id) noexcept {
  if (record == nullptr) return;

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (!owns_record_locked(record)) {
      gc_release_request_count.fetch_add(1, std::memory_order_relaxed);
      rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
      return;
    }
  }
  release_from_v8_backing_store(record, captured_release_id);
}

void GodotTSXNativeVariantArena::release_from_v8_backing_store(
    GodotTSXNativeVariantRecord *record,
    uint64_t captured_release_id) noexcept {
  if (!claim_backing_store_release(record, captured_release_id)) return;
  // Array/Dictionary/Callable records always enter the lock-free owner-thread
  // queue. Even an explicitly disposed record must not take the direct recycle
  // path here: a single V8 GC can finalize millions of wrappers, and locking
  // the arena once per wrapper turns that GC pause into a multi-second stall.
  // The owner thread drains these records in bounded batches after GC.
  if (record->requires_owner_thread_release) {
    enqueue_claimed_owner_thread_release(record);
    return;
  }
  release_claimed_direct_from_gc_thread(record, captured_release_id);
}

bool GodotTSXNativeVariantArena::claim_backing_store_release(
    GodotTSXNativeVariantRecord *record,
    uint64_t captured_release_id) noexcept {
  gc_release_request_count.fetch_add(1, std::memory_order_relaxed);
  if (record == nullptr || captured_release_id == 0 ||
      record->arena != this || record->registry != registry ||
      record->runtime_id != arena_runtime_id || record->generation == 0 ||
      captured_release_id != record->release_id) {
    rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
    return false;
  }
  bool expected_pending = true;
  if (!record->release_callback_pending.compare_exchange_strong(
          expected_pending,
          false,
          std::memory_order_acq_rel,
          std::memory_order_acquire)) {
    rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
    return false;
  }
  record_release_count.fetch_add(1, std::memory_order_relaxed);
  return true;
}

void GodotTSXNativeVariantArena::enqueue_claimed_owner_thread_release(
    GodotTSXNativeVariantRecord *record) noexcept {
  record->awaiting_gc_release.store(true, std::memory_order_release);
  record->queued_for_owner_thread_release.store(true, std::memory_order_release);
  pending_gc_release_count.fetch_add(1, std::memory_order_relaxed);
#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  debug_pause_owner_release_before_publish();
#endif
  GodotTSXNativeVariantRecord *head =
      pending_gc_release_head.load(std::memory_order_relaxed);
  do {
    record->next_pending_gc_release.store(head, std::memory_order_relaxed);
  } while (!pending_gc_release_head.compare_exchange_weak(
      head,
      record,
      std::memory_order_release,
      std::memory_order_relaxed));
  gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
  outstanding_backing_store_count.fetch_sub(1, std::memory_order_acq_rel);
}

void GodotTSXNativeVariantArena::release_claimed_direct_from_gc_thread(
    GodotTSXNativeVariantRecord *record,
    uint64_t captured_release_id) noexcept {

  uint32_t release_runtime_id = 0;
  uint32_t release_generation = 0;
  Variant released_value;
  bool was_explicitly_disposed = false;
  {
    std::lock_guard<StateMutex> lock(state_mutex);
    release_runtime_id = record->runtime_id;
    release_generation = record->generation;
    if (record->arena != this || disposed || teardown_in_progress ||
        release_runtime_id != arena_runtime_id ||
        record->registry != registry || release_generation == 0 ||
        (record->requires_owner_thread_release &&
         !record->payload_released_on_owner_thread.load(
             std::memory_order_acquire)) ||
        record->queued_for_owner_thread_release.load(std::memory_order_acquire) ||
        record->gc_recycle_in_progress ||
        (!record->active &&
         !record->awaiting_gc_release.load(std::memory_order_acquire))) {
      outstanding_backing_store_count.fetch_sub(1, std::memory_order_acq_rel);
      rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
      return;
    }

    was_explicitly_disposed = !record->active;
    record->gc_recycle_in_progress = true;
    gc_recycle_in_progress_count += 1;
    outstanding_backing_store_count.fetch_sub(1, std::memory_order_acq_rel);
    std::swap(record->value, released_value);
    record->payload_released_on_owner_thread.store(
        true,
        std::memory_order_release);
    if (record->active) {
      record->active = false;
      active_record_count -= 1;
    }
    record->awaiting_gc_release.store(false, std::memory_order_release);
  }

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  debug_pause_direct_recycle_after_claim();
#endif

  released_value = Variant();

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    const bool release_still_owned =
        owns_record_locked(record) &&
        record->release_id == captured_release_id &&
        !record->release_callback_pending.load(std::memory_order_acquire) &&
        record->registry == registry &&
        record->runtime_id == release_runtime_id &&
        record->generation == release_generation &&
        record->gc_recycle_in_progress;
    if (release_still_owned) {
      record->lifetime_token = nullptr;
      record->generation = advance_generation(record->generation);
      record->queued_for_owner_thread_release.store(
          false,
          std::memory_order_release);
      record->gc_recycle_in_progress = false;
      record->next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
      if (!disposed) {
        free_list.push_back({ record, true });
      }
      gc_direct_recycle_count += 1;
      if (was_explicitly_disposed) explicit_recycled_record_count += 1;
    } else {
      rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
    }
    gc_recycle_in_progress_count -= 1;
    state_condition.notify_all();
  }
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::drain_gc_queue_at_safepoint() {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;

#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  if (!disposed && pending_gc_release_head.load(std::memory_order_acquire) == nullptr) {
    _InterlockedIncrement64(reinterpret_cast<volatile long long *>(&gc_drain_count));
    return JSB_NATIVE_VARIANT_OK;
  }
#endif

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    if (disposed) return JSB_NATIVE_VARIANT_ARENA_DISPOSED;
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
    _InterlockedIncrement64(reinterpret_cast<volatile long long *>(&gc_drain_count));
#else
    gc_drain_count += 1;
#endif
  }

  GodotTSXNativeVariantRecord *releases =
      pending_gc_release_head.exchange(nullptr, std::memory_order_acquire);
  GodotTSXNativeVariantError first_error = JSB_NATIVE_VARIANT_OK;
  uint64_t drained_queue_node_count = 0;
  static constexpr size_t kReleaseBatchSize = 64;
  while (releases != nullptr) {
    std::array<Variant, kReleaseBatchSize> released_values;
    size_t released_value_count = 0;
    size_t batch_node_count = 0;
    {
      std::lock_guard<StateMutex> lock(state_mutex);
      while (releases != nullptr && batch_node_count < kReleaseBatchSize) {
        GodotTSXNativeVariantRecord *record = releases;
        releases = record->next_pending_gc_release.exchange(
            nullptr,
            std::memory_order_acq_rel);
        record->queued_for_owner_thread_release.store(
            false,
            std::memory_order_release);
        batch_node_count += 1;
        drained_queue_node_count += 1;

        const bool valid_release =
            record->arena == this && record->registry == registry &&
            record->runtime_id == arena_runtime_id &&
            record->requires_owner_thread_release &&
            !record->release_callback_pending.load(std::memory_order_acquire) &&
            !record->gc_recycle_in_progress &&
            (record->active ||
             record->awaiting_gc_release.load(std::memory_order_acquire));
        if (!valid_release) {
          rejected_gc_enqueue_count.fetch_add(1, std::memory_order_relaxed);
          if (first_error == JSB_NATIVE_VARIANT_OK) {
            first_error = JSB_NATIVE_VARIANT_STALE_RECORD;
          }
          continue;
        }

        const bool was_explicitly_disposed = !record->active;
        std::swap(record->value, released_values[released_value_count]);
        released_value_count += 1;
        if (record->active) {
          record->active = false;
          active_record_count -= 1;
        }
        record->awaiting_gc_release.store(false, std::memory_order_release);
        record->payload_released_on_owner_thread.store(
            true,
            std::memory_order_release);
        record->lifetime_token = nullptr;
        record->generation = advance_generation(record->generation);
        free_list.push_back({ record, true });
        drained_record_count += 1;
        if (was_explicitly_disposed) explicit_recycled_record_count += 1;
      }
    }
    for (size_t index = 0; index < released_value_count; index += 1) {
      released_values[index] = Variant();
    }
  }
  if (drained_queue_node_count != 0) {
    pending_gc_release_count.fetch_sub(
        drained_queue_node_count,
        std::memory_order_acq_rel);
  }
  return first_error;
}

Dictionary GodotTSXNativeVariantArena::snapshot() const {
  uint32_t snapshot_runtime_id = 0;
  uint64_t snapshot_page_count = 0;
  uint64_t snapshot_free_count = 0;
  uint64_t snapshot_free_capacity = 0;
  uint64_t snapshot_active_count = 0;
  uint64_t snapshot_pending_count = 0;
  uint64_t snapshot_awaiting_count = 0;
  uint64_t snapshot_reserved_count = 0;
  uint64_t snapshot_allocation_count = 0;
  uint64_t snapshot_reuse_count = 0;
  uint64_t snapshot_dispose_count = 0;
  uint64_t snapshot_release_request_count = 0;
  uint64_t snapshot_record_release_count = 0;
  uint64_t snapshot_outstanding_backing_store_count = 0;
  uint64_t snapshot_direct_recycle_count = 0;
  uint64_t snapshot_enqueue_count = 0;
  uint64_t snapshot_drain_count = 0;
  uint64_t snapshot_drained_count = 0;
  uint64_t snapshot_rejected_count = 0;
  uint64_t snapshot_explicit_recycled_count = 0;
  bool snapshot_disposed = false;
  bool snapshot_teardown_in_progress = false;
  {
    std::lock_guard<StateMutex> lock(state_mutex);
    snapshot_runtime_id = arena_runtime_id;
    snapshot_page_count = pages.size();
    snapshot_free_count = free_list.size();
    snapshot_free_capacity = free_list.capacity();
    snapshot_active_count = active_record_count;
    snapshot_pending_count =
        pending_gc_release_count.load(std::memory_order_acquire);
    snapshot_allocation_count = record_allocation_count;
    snapshot_reuse_count = record_reuse_count;
    snapshot_dispose_count = explicit_dispose_count;
    snapshot_release_request_count =
        gc_release_request_count.load(std::memory_order_relaxed);
    snapshot_record_release_count =
        record_release_count.load(std::memory_order_relaxed);
    snapshot_outstanding_backing_store_count =
        outstanding_backing_store_count.load(std::memory_order_acquire);
    snapshot_direct_recycle_count = gc_direct_recycle_count;
    snapshot_enqueue_count = gc_enqueue_count.load(std::memory_order_relaxed);
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
    snapshot_drain_count = uint64_t(_InterlockedExchangeAdd64(
        reinterpret_cast<volatile long long *>(const_cast<uint64_t *>(&gc_drain_count)), 0));
#else
    snapshot_drain_count = gc_drain_count;
#endif
    snapshot_drained_count = drained_record_count;
    snapshot_rejected_count =
        rejected_gc_enqueue_count.load(std::memory_order_relaxed);
    snapshot_explicit_recycled_count = explicit_recycled_record_count;
    snapshot_teardown_in_progress = teardown_in_progress;
    snapshot_disposed = disposed;
    for (const RecordPagePtr &page : pages) {
      for (size_t index = 0; index < page->constructed_count; index += 1) {
        const GodotTSXNativeVariantRecord &record = page->records[index];
        if (record.awaiting_gc_release.load(std::memory_order_acquire)) {
          snapshot_awaiting_count += 1;
        }
        if (record.active ||
            record.awaiting_gc_release.load(std::memory_order_acquire) ||
            record.release_callback_pending.load(std::memory_order_acquire) ||
            record.queued_for_owner_thread_release.load(std::memory_order_acquire) ||
            record.gc_recycle_in_progress) {
          snapshot_reserved_count += 1;
        }
      }
    }
  }

  Dictionary result;
  result["runtimeId"] = int64_t(snapshot_runtime_id);
  result["pageCount"] = int64_t(snapshot_page_count);
  result["allocatedRecordCount"] = int64_t(snapshot_page_count * kRecordsPerPage);
  result["freeRecordCount"] = int64_t(snapshot_free_count);
  result["freeRecordCapacity"] = int64_t(snapshot_free_capacity);
  result["activeRecordCount"] = int64_t(snapshot_active_count);
  result["pendingGcReleaseCount"] = int64_t(snapshot_pending_count);
  result["awaitingGcReleaseCount"] = int64_t(snapshot_awaiting_count);
  result["reservedRecordCount"] = int64_t(snapshot_reserved_count);
  result["recordAllocationCount"] = int64_t(snapshot_allocation_count);
  result["recordReuseCount"] = int64_t(snapshot_reuse_count);
  result["explicitDisposeCount"] = int64_t(snapshot_dispose_count);
  result["gcReleaseRequestCount"] = int64_t(snapshot_release_request_count);
  result["recordReleaseCount"] = int64_t(snapshot_record_release_count);
  result["outstandingBackingStoreCount"] =
      int64_t(snapshot_outstanding_backing_store_count);
  result["gcDirectRecycleCount"] = int64_t(snapshot_direct_recycle_count);
  result["gcEnqueueCount"] = int64_t(snapshot_enqueue_count);
  result["gcDrainCount"] = int64_t(snapshot_drain_count);
  result["drainedRecordCount"] = int64_t(snapshot_drained_count);
  result["rejectedGcEnqueueCount"] = int64_t(snapshot_rejected_count);
  result["explicitRecycledRecordCount"] = int64_t(snapshot_explicit_recycled_count);
  result["ownerThread"] = is_owner_thread();
  result["teardownInProgress"] = snapshot_teardown_in_progress;
  result["disposed"] = snapshot_disposed;
  return result;
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::teardown() {
  if (!is_owner_thread()) return JSB_NATIVE_VARIANT_WRONG_THREAD;

  {
    std::unique_lock<StateMutex> lock(state_mutex);
    if (disposed) return JSB_NATIVE_VARIANT_OK;
    if (outstanding_backing_store_count.load(std::memory_order_acquire) != 0) {
      return JSB_NATIVE_VARIANT_BACKING_STORE_PENDING;
    }
    disposed = true;
    teardown_in_progress = true;
    pending_gc_release_head.store(nullptr, std::memory_order_release);
    pending_gc_release_count.store(0, std::memory_order_release);
    free_list.clear();
#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
    debug_mark_teardown_waiting_for_direct_recycle();
#endif
    state_condition.wait(lock, [&]() {
      return gc_recycle_in_progress_count == 0;
    });
  }

  for (const RecordPagePtr &page : pages) {
    for (size_t index = 0; index < page->constructed_count; index += 1) {
      Variant released_value;
      {
        std::lock_guard<StateMutex> lock(state_mutex);
        GodotTSXNativeVariantRecord &record = page->records[index];
        const bool was_reserved = record.active ||
            record.awaiting_gc_release.load(std::memory_order_acquire) ||
            record.release_callback_pending.load(std::memory_order_acquire) ||
            record.queued_for_owner_thread_release.load(std::memory_order_acquire);
        std::swap(record.value, released_value);
        record.active = false;
        record.awaiting_gc_release.store(false, std::memory_order_release);
        record.payload_released_on_owner_thread.store(
            true,
            std::memory_order_release);
        record.release_callback_pending.store(false, std::memory_order_release);
        record.queued_for_owner_thread_release.store(
            false,
            std::memory_order_release);
        record.gc_recycle_in_progress = false;
        record.next_pending_gc_release.store(nullptr, std::memory_order_relaxed);
        if (was_reserved) {
          record.generation = advance_generation(record.generation);
        }
      }
      released_value = Variant();
    }
  }

  {
    std::lock_guard<StateMutex> lock(state_mutex);
    active_record_count = 0;
    teardown_in_progress = false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  release_empty_packed_prototypes(this);
#endif
  return JSB_NATIVE_VARIANT_OK;
}

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
void GodotTSXNativeVariantArena::debug_enable_direct_recycle_teardown_probe() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  debug_direct_recycle_probe_enabled = true;
  debug_direct_recycle_claimed = false;
  debug_teardown_waiting = false;
  debug_direct_recycle_continue = false;
  debug_direct_recycle_resumed = false;
  debug_direct_recycle_probe_failed = false;
}

bool GodotTSXNativeVariantArena::debug_wait_for_direct_recycle_claim() {
  std::unique_lock<std::mutex> lock(debug_probe_mutex);
  const bool claim_observed = debug_probe_condition.wait_for(
      lock,
      std::chrono::seconds(5),
      [&]() { return debug_direct_recycle_claimed; });
  if (!claim_observed) debug_direct_recycle_probe_failed = true;
  return claim_observed;
}

bool GodotTSXNativeVariantArena::debug_resume_direct_recycle_when_teardown_waits() {
  std::unique_lock<std::mutex> lock(debug_probe_mutex);
  const bool teardown_wait_observed = debug_probe_condition.wait_for(
      lock,
      std::chrono::seconds(5),
      [&]() { return debug_teardown_waiting; });
  if (teardown_wait_observed) {
    debug_direct_recycle_resumed = true;
  } else {
    debug_direct_recycle_probe_failed = true;
  }
  debug_direct_recycle_continue = true;
  debug_probe_condition.notify_all();
  return teardown_wait_observed;
}

bool GodotTSXNativeVariantArena::debug_direct_recycle_teardown_probe_succeeded() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  return debug_direct_recycle_claimed && debug_teardown_waiting &&
      debug_direct_recycle_resumed && !debug_direct_recycle_probe_failed;
}

void GodotTSXNativeVariantArena::debug_cancel_direct_recycle_teardown_probe() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  debug_direct_recycle_probe_enabled = false;
  debug_direct_recycle_continue = true;
  debug_probe_condition.notify_all();
}

void GodotTSXNativeVariantArena::debug_enable_owner_release_publish_probe() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  debug_owner_release_publish_probe_enabled = true;
  debug_owner_release_publish_pause_reached = false;
  debug_owner_release_publish_continue = false;
  debug_owner_release_publish_resumed = false;
  debug_owner_release_publish_probe_failed = false;
}

bool GodotTSXNativeVariantArena::debug_wait_for_owner_release_publish_pause() {
  std::unique_lock<std::mutex> lock(debug_probe_mutex);
  const bool pause_observed = debug_probe_condition.wait_for(
      lock,
      std::chrono::seconds(5),
      [&]() { return debug_owner_release_publish_pause_reached; });
  if (!pause_observed) debug_owner_release_publish_probe_failed = true;
  return pause_observed;
}

bool GodotTSXNativeVariantArena::debug_resume_owner_release_publish() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  if (!debug_owner_release_publish_probe_enabled ||
      !debug_owner_release_publish_pause_reached) {
    debug_owner_release_publish_probe_failed = true;
    return false;
  }
  debug_owner_release_publish_resumed = true;
  debug_owner_release_publish_continue = true;
  debug_probe_condition.notify_all();
  return true;
}

bool GodotTSXNativeVariantArena::debug_owner_release_publish_probe_succeeded() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  return debug_owner_release_publish_pause_reached &&
      debug_owner_release_publish_resumed &&
      !debug_owner_release_publish_probe_failed;
}

void GodotTSXNativeVariantArena::debug_cancel_owner_release_publish_probe() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  debug_owner_release_publish_probe_enabled = false;
  debug_owner_release_publish_continue = true;
  debug_probe_condition.notify_all();
}

void GodotTSXNativeVariantArena::debug_pause_direct_recycle_after_claim() {
  std::unique_lock<std::mutex> lock(debug_probe_mutex);
  if (!debug_direct_recycle_probe_enabled) return;
  debug_direct_recycle_claimed = true;
  debug_probe_condition.notify_all();
  const bool direct_recycle_resumed = debug_probe_condition.wait_for(
      lock,
      std::chrono::seconds(5),
      [&]() { return debug_direct_recycle_continue; });
  if (!direct_recycle_resumed) debug_direct_recycle_probe_failed = true;
}

void GodotTSXNativeVariantArena::debug_pause_owner_release_before_publish() {
  std::unique_lock<std::mutex> lock(debug_probe_mutex);
  if (!debug_owner_release_publish_probe_enabled) return;
  debug_owner_release_publish_pause_reached = true;
  debug_probe_condition.notify_all();
  const bool publish_resumed = debug_probe_condition.wait_for(
      lock,
      std::chrono::seconds(5),
      [&]() { return debug_owner_release_publish_continue; });
  if (!publish_resumed) debug_owner_release_publish_probe_failed = true;
}

void GodotTSXNativeVariantArena::debug_mark_teardown_waiting_for_direct_recycle() {
  std::lock_guard<std::mutex> lock(debug_probe_mutex);
  if (!debug_direct_recycle_probe_enabled) return;
  debug_teardown_waiting = true;
  debug_probe_condition.notify_all();
}
#endif

uint32_t GodotTSXNativeVariantArena::runtime_id() const {
  std::lock_guard<StateMutex> lock(state_mutex);
  return arena_runtime_id;
}

bool GodotTSXNativeVariantArena::owns_record(
    const GodotTSXNativeVariantRecord *record) const {
  std::lock_guard<StateMutex> lock(state_mutex);
  return owns_record_locked(record);
}

bool GodotTSXNativeVariantArena::allocate_page() {
  static_assert(std::is_nothrow_move_constructible_v<RecordPagePtr>);
  static_assert(std::is_nothrow_copy_constructible_v<FreeRecordSlot>);

  RecordPagePtr page(new (std::nothrow) RecordPage);
  if (page == nullptr || page->records == nullptr) return false;

  GodotTSXNativeVariantRecord *page_records = page->records;
  RecordPage *page_ptr = page.get();
  std::lock_guard<StateMutex> lock(state_mutex);
  if (disposed) return false;
  if (pages.size() >= pages.max_size() ||
      pages.size() >= free_list.max_size() / kRecordsPerPage) {
    return false;
  }
  const uintptr_t page_begin = reinterpret_cast<uintptr_t>(page_records);
  const size_t required_free_record_capacity =
      (pages.size() + 1) * kRecordsPerPage;
#if defined(__cpp_exceptions)
  try {
#endif
    pages.reserve(pages.size() + 1);
    free_list.reserve(required_free_record_capacity);
    const auto inserted = page_ranges.emplace(page_begin, page_ptr);
    if (!inserted.second) return false;
#if defined(__cpp_exceptions)
  } catch (...) {
    return false;
  }
#endif

  pages.push_back(std::move(page));
  recent_owned_page = page_ptr;
  for (size_t index = kRecordsPerPage; index > 0; index -= 1) {
    free_list.push_back({ &page_records[index - 1], false });
  }
  return true;
}

bool GodotTSXNativeVariantArena::owns_record_locked(
    const GodotTSXNativeVariantRecord *record) const {
  if (record == nullptr) return false;
  const uintptr_t candidate = reinterpret_cast<uintptr_t>(record);
  if (pages.size() == 1) {
    const RecordPage *page = pages[0].get();
    if (page == nullptr || page->records == nullptr) return false;
    const uintptr_t begin = reinterpret_cast<uintptr_t>(page->records);
    const uintptr_t end =
        begin + sizeof(GodotTSXNativeVariantRecord) * kRecordsPerPage;
    if (candidate < begin || candidate >= end ||
        (candidate - begin) % sizeof(GodotTSXNativeVariantRecord) != 0) {
      return false;
    }
    const size_t slot_index =
        (candidate - begin) / sizeof(GodotTSXNativeVariantRecord);
    return slot_index < page->constructed_count;
  }
  if (const RecordPage *cached = recent_owned_page;
      cached != nullptr && cached->records != nullptr) {
    const uintptr_t begin = reinterpret_cast<uintptr_t>(cached->records);
    const uintptr_t end =
        begin + sizeof(GodotTSXNativeVariantRecord) * kRecordsPerPage;
    if (candidate >= begin && candidate < end) {
      if ((candidate - begin) % sizeof(GodotTSXNativeVariantRecord) != 0) {
        return false;
      }
      const size_t slot_index =
          (candidate - begin) / sizeof(GodotTSXNativeVariantRecord);
      return slot_index < cached->constructed_count;
    }
  }
  auto range = page_ranges.upper_bound(candidate);
  if (range == page_ranges.begin()) return false;
  --range;
  const uintptr_t begin = range->first;
  RecordPage *page = range->second;
  if (page == nullptr || page->records == nullptr) return false;
  const uintptr_t end =
      begin + sizeof(GodotTSXNativeVariantRecord) * kRecordsPerPage;
  if (candidate < begin || candidate >= end ||
      (candidate - begin) % sizeof(GodotTSXNativeVariantRecord) != 0) {
    return false;
  }
  recent_owned_page = page;
  const size_t slot_index =
      (candidate - begin) / sizeof(GodotTSXNativeVariantRecord);
  return slot_index < page->constructed_count;
}

GodotTSXNativeVariantError GodotTSXNativeVariantArena::validate_record_locked(
    const GodotTSXNativeVariantRecord *record,
    bool allow_inactive) const {
  if (!owns_record_locked(record)) return JSB_NATIVE_VARIANT_WRONG_RUNTIME;
  if (record->registry != registry || record->runtime_id != arena_runtime_id) {
    return JSB_NATIVE_VARIANT_WRONG_RUNTIME;
  }
  if (!allow_inactive && !record->active) return JSB_NATIVE_VARIANT_STALE_RECORD;
  return JSB_NATIVE_VARIANT_OK;
}

} // namespace godot
