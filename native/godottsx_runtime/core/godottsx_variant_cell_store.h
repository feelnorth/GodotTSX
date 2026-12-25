#pragma once

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>
#if defined(_WIN32)
#if defined(_M_X64)
#include <intrin.h>
#endif
extern "C" __declspec(dllimport) unsigned long __stdcall GetCurrentThreadId(void);
#endif

namespace godot {

class GodotTSXVariantCellStore;

enum GodotTSXVariantCellKind : uint32_t {
  JSB_VARIANT_CELL_KIND_INVALID = 0,
  JSB_VARIANT_CELL_KIND_VARIANT = 1,
  JSB_VARIANT_CELL_KIND_ARRAY = 2,
  JSB_VARIANT_CELL_KIND_DICTIONARY = 3,
  JSB_VARIANT_CELL_KIND_PACKED_ARRAY = 4,
};

enum GodotTSXVariantCellError : uint32_t {
  JSB_VARIANT_CELL_OK = 0,
  JSB_VARIANT_CELL_WRONG_RUNTIME,
  JSB_VARIANT_CELL_STALE_HANDLE,
  JSB_VARIANT_CELL_WRONG_KIND,
  JSB_VARIANT_CELL_WRONG_THREAD,
  JSB_VARIANT_CELL_STORE_DISPOSED,
  JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS,
  JSB_VARIANT_CELL_TYPE_MISMATCH,
  JSB_VARIANT_CELL_OPERATION_FAILED,
};

struct GodotTSXVariantCellHandle {
  uint32_t runtime_id = 0;
  uint32_t slot = 0;
  uint32_t generation = 0;
  uint32_t kind = JSB_VARIANT_CELL_KIND_INVALID;

  bool is_valid() const;
};

class GodotTSXVariantCellReleaseQueue {
public:
  GodotTSXVariantCellError enqueue(const GodotTSXVariantCellHandle &handle);
  std::vector<GodotTSXVariantCellHandle> drain();
  std::vector<GodotTSXVariantCellHandle> close_and_drain();
  uint64_t size() const;
  bool empty_fast() const { return pending_count.load(std::memory_order_acquire) == 0; }

private:
  std::atomic<uint64_t> pending_count{0};
  bool accepting = true;
  mutable std::mutex mutex;
  std::vector<GodotTSXVariantCellHandle> pending_releases;
};

struct GodotTSXVariantCellStoreSnapshot {
  uint32_t runtime_id = 0;
  uint64_t active_count = 0;
  uint64_t allocated_slots = 0;
  uint64_t reusable_slots = 0;
  uint64_t pending_release_count = 0;
  uint64_t create_count = 0;
  uint64_t direct_operation_count = 0;
  uint64_t read_count = 0;
  uint64_t write_count = 0;
  uint64_t release_queue_drain_count = 0;
  uint64_t release_queue_drained_handle_count = 0;
  uint64_t safepoint_flush_count = 0;
  bool disposed = false;

  Dictionary to_dictionary() const;
};

class GodotTSXVariantCellMutationTransaction {
public:
  GodotTSXVariantCellMutationTransaction() = default;
  ~GodotTSXVariantCellMutationTransaction();
  GodotTSXVariantCellMutationTransaction(const GodotTSXVariantCellMutationTransaction &) = delete;
  GodotTSXVariantCellMutationTransaction &operator=(const GodotTSXVariantCellMutationTransaction &) = delete;
  bool is_active() const;

private:
  friend class GodotTSXVariantCellStore;

  struct CellSnapshot {
    uint32_t slot = 0;
    Variant value;
    uint32_t generation = 1;
    uint32_t kind = JSB_VARIANT_CELL_KIND_INVALID;
    bool active = false;
  };

  GodotTSXVariantCellStore *store = nullptr;
  std::vector<CellSnapshot> cell_snapshots;
  std::vector<uint32_t> reusable_slots;
  uint64_t initial_cells_size = 0;
  uint64_t active_count = 0;
  uint64_t direct_operation_count = 0;
  bool active = false;
};

class GodotTSXVariantCellStore {
public:
  GodotTSXVariantCellStore();
  ~GodotTSXVariantCellStore();

  GodotTSXVariantCellError start_session();
  GodotTSXVariantCellError create(
      const Variant &value,
      GodotTSXVariantCellHandle &out_handle,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError read(const GodotTSXVariantCellHandle &handle, Variant &out_value) const;
  GodotTSXVariantCellError write(
      const GodotTSXVariantCellHandle &handle,
      const Variant &value,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError size(
      const GodotTSXVariantCellHandle &handle,
      int64_t &out_size,
      Variant::Type expected_packed_type = Variant::NIL);
  GodotTSXVariantCellError get_indexed(
      const GodotTSXVariantCellHandle &handle,
      const Variant &index,
      Variant &out_value,
      Variant::Type expected_packed_type = Variant::NIL,
      bool *out_found = nullptr,
      Variant *out_container_identity = nullptr);
  GodotTSXVariantCellError get_packed_number(
      const GodotTSXVariantCellHandle &handle,
      int64_t index,
      Variant::Type expected_packed_type,
      int64_t &out_integer,
      double &out_float);
  GodotTSXVariantCellError set_indexed(
      const GodotTSXVariantCellHandle &handle,
      const Variant &index,
      const Variant &value,
      Variant::Type expected_packed_type = Variant::NIL,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError set_packed_number(
      const GodotTSXVariantCellHandle &handle,
      int64_t index,
      Variant::Type expected_packed_type,
      int64_t integer,
      double number);
  GodotTSXVariantCellError push_back(
      const GodotTSXVariantCellHandle &handle,
      const Variant &value,
      Variant::Type expected_packed_type = Variant::NIL,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr,
      int64_t *out_size = nullptr);
  GodotTSXVariantCellError push_packed_number(
      const GodotTSXVariantCellHandle &handle,
      Variant::Type expected_packed_type,
      int64_t integer,
      double number,
      int64_t *out_size = nullptr);
  GodotTSXVariantCellError clear(
      const GodotTSXVariantCellHandle &handle,
      Variant::Type expected_packed_type = Variant::NIL,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError has_key(
      const GodotTSXVariantCellHandle &handle,
      const Variant &key,
      bool &out_has_key);
  GodotTSXVariantCellError erase_key(
      const GodotTSXVariantCellHandle &handle,
      const Variant &key,
      bool &out_erased);
  GodotTSXVariantCellError dictionary_entries(
      const GodotTSXVariantCellHandle &handle,
      Dictionary &out_dictionary);
  GodotTSXVariantCellError duplicate(
      const GodotTSXVariantCellHandle &handle,
      bool deep,
      GodotTSXVariantCellHandle &out_handle,
      Variant::Type expected_packed_type = Variant::NIL,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError release(
      const GodotTSXVariantCellHandle &handle,
      Variant::Type expected_packed_type = Variant::NIL,
      GodotTSXVariantCellMutationTransaction *transaction = nullptr);
  GodotTSXVariantCellError validate_packed_array_type(
      const GodotTSXVariantCellHandle &handle,
      Variant::Type expected_packed_type) const;
  GodotTSXVariantCellError begin_mutation_transaction(GodotTSXVariantCellMutationTransaction &transaction);
  GodotTSXVariantCellError commit_mutation_transaction(GodotTSXVariantCellMutationTransaction &transaction);
  GodotTSXVariantCellError rollback_mutation_transaction(GodotTSXVariantCellMutationTransaction &transaction);
  GodotTSXVariantCellError enqueue_release(const GodotTSXVariantCellHandle &handle);
  GodotTSXVariantCellError flush_release_queue();
  _FORCE_INLINE_ GodotTSXVariantCellError flush_release_queue_at_safepoint() {
    if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
    if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
    safepoint_flush_count += 1;
    if (release_queue == nullptr || release_queue->empty_fast()) {
      release_queue_drain_count += 1;
      return JSB_VARIANT_CELL_OK;
    }
    return drain_release_queue_on_owner_thread(false);
  }
  GodotTSXVariantCellError teardown();
  GodotTSXVariantCellStoreSnapshot snapshot() const;
  std::shared_ptr<GodotTSXVariantCellReleaseQueue> release_queue_token() const;
  uint32_t runtime_id() const;
  bool is_owner_thread() const noexcept {
#if defined(_WIN32) && defined(_M_X64)
    return static_cast<uint32_t>(__readgsdword(0x48)) == owner_win32_tid;
#elif defined(_WIN32)
    return GetCurrentThreadId() == owner_win32_tid;
#else
    return std::this_thread::get_id() == owner_thread;
#endif
  }

private:
  struct Cell {
    Variant value;
    uint32_t generation = 1;
    uint32_t kind = JSB_VARIANT_CELL_KIND_INVALID;
    bool active = false;
  };

  GodotTSXVariantCellError validate_handle(const GodotTSXVariantCellHandle &handle, const Cell *&out_cell) const;
  GodotTSXVariantCellError validate_handle(const GodotTSXVariantCellHandle &handle, Cell *&out_cell);
  GodotTSXVariantCellError create_on_owner_thread(
      const Variant &value,
      GodotTSXVariantCellHandle &out_handle,
      GodotTSXVariantCellMutationTransaction *transaction);
  GodotTSXVariantCellError validate_transaction(
      const GodotTSXVariantCellMutationTransaction *transaction) const;
  GodotTSXVariantCellError capture_transaction_cell(
      GodotTSXVariantCellMutationTransaction *transaction,
      uint32_t slot);
  GodotTSXVariantCellError validate_expected_packed_type(
      const Cell &cell,
      Variant::Type expected_packed_type) const;
  GodotTSXVariantCellError drain_release_queue_on_owner_thread(bool close_queue);
  GodotTSXVariantCellError release_on_owner_thread(const GodotTSXVariantCellHandle &handle);
  static uint32_t kind_for_variant(const Variant &value);

  uint32_t store_runtime_id = 0;
  std::thread::id owner_thread;
#if defined(_WIN32)
  uint32_t owner_win32_tid = 0;
#endif
  std::vector<Cell> cells;
  std::vector<uint32_t> reusable_slots;
  std::shared_ptr<GodotTSXVariantCellReleaseQueue> release_queue;
  uint64_t active_count = 0;
  uint64_t create_count = 0;
  uint64_t direct_operation_count = 0;
  mutable uint64_t read_count = 0;
  uint64_t write_count = 0;
  uint64_t release_queue_drain_count = 0;
  uint64_t release_queue_drained_handle_count = 0;
  uint64_t safepoint_flush_count = 0;
  bool disposed = false;
  bool mutation_transaction_active = false;
};

} // namespace godot
