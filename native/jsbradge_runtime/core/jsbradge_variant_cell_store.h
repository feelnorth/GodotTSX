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

class JsBradgeVariantCellStore;

enum JsBradgeVariantCellKind : uint32_t {
  JSB_VARIANT_CELL_KIND_INVALID = 0,
  JSB_VARIANT_CELL_KIND_VARIANT = 1,
  JSB_VARIANT_CELL_KIND_ARRAY = 2,
  JSB_VARIANT_CELL_KIND_DICTIONARY = 3,
  JSB_VARIANT_CELL_KIND_PACKED_ARRAY = 4,
};

enum JsBradgeVariantCellError : uint32_t {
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

struct JsBradgeVariantCellHandle {
  uint32_t runtime_id = 0;
  uint32_t slot = 0;
  uint32_t generation = 0;
  uint32_t kind = JSB_VARIANT_CELL_KIND_INVALID;

  bool is_valid() const;
};

class JsBradgeVariantCellReleaseQueue {
public:
  JsBradgeVariantCellError enqueue(const JsBradgeVariantCellHandle &handle);
  std::vector<JsBradgeVariantCellHandle> drain();
  std::vector<JsBradgeVariantCellHandle> close_and_drain();
  uint64_t size() const;
  bool empty_fast() const { return pending_count.load(std::memory_order_acquire) == 0; }

private:
  std::atomic<uint64_t> pending_count{0};
  bool accepting = true;
  mutable std::mutex mutex;
  std::vector<JsBradgeVariantCellHandle> pending_releases;
};

struct JsBradgeVariantCellStoreSnapshot {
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

class JsBradgeVariantCellMutationTransaction {
public:
  JsBradgeVariantCellMutationTransaction() = default;
  ~JsBradgeVariantCellMutationTransaction();
  JsBradgeVariantCellMutationTransaction(const JsBradgeVariantCellMutationTransaction &) = delete;
  JsBradgeVariantCellMutationTransaction &operator=(const JsBradgeVariantCellMutationTransaction &) = delete;
  bool is_active() const;

private:
  friend class JsBradgeVariantCellStore;

  struct CellSnapshot {
    uint32_t slot = 0;
    Variant value;
    uint32_t generation = 1;
    uint32_t kind = JSB_VARIANT_CELL_KIND_INVALID;
    bool active = false;
  };

  JsBradgeVariantCellStore *store = nullptr;
  std::vector<CellSnapshot> cell_snapshots;
  std::vector<uint32_t> reusable_slots;
  uint64_t initial_cells_size = 0;
  uint64_t active_count = 0;
  uint64_t direct_operation_count = 0;
  bool active = false;
};

class JsBradgeVariantCellStore {
public:
  JsBradgeVariantCellStore();
  ~JsBradgeVariantCellStore();

  JsBradgeVariantCellError start_session();
  JsBradgeVariantCellError create(
      const Variant &value,
      JsBradgeVariantCellHandle &out_handle,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError read(const JsBradgeVariantCellHandle &handle, Variant &out_value) const;
  JsBradgeVariantCellError write(
      const JsBradgeVariantCellHandle &handle,
      const Variant &value,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError size(
      const JsBradgeVariantCellHandle &handle,
      int64_t &out_size,
      Variant::Type expected_packed_type = Variant::NIL);
  JsBradgeVariantCellError get_indexed(
      const JsBradgeVariantCellHandle &handle,
      const Variant &index,
      Variant &out_value,
      Variant::Type expected_packed_type = Variant::NIL,
      bool *out_found = nullptr,
      Variant *out_container_identity = nullptr);
  JsBradgeVariantCellError get_packed_number(
      const JsBradgeVariantCellHandle &handle,
      int64_t index,
      Variant::Type expected_packed_type,
      int64_t &out_integer,
      double &out_float);
  JsBradgeVariantCellError set_indexed(
      const JsBradgeVariantCellHandle &handle,
      const Variant &index,
      const Variant &value,
      Variant::Type expected_packed_type = Variant::NIL,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError set_packed_number(
      const JsBradgeVariantCellHandle &handle,
      int64_t index,
      Variant::Type expected_packed_type,
      int64_t integer,
      double number);
  JsBradgeVariantCellError push_back(
      const JsBradgeVariantCellHandle &handle,
      const Variant &value,
      Variant::Type expected_packed_type = Variant::NIL,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr,
      int64_t *out_size = nullptr);
  JsBradgeVariantCellError push_packed_number(
      const JsBradgeVariantCellHandle &handle,
      Variant::Type expected_packed_type,
      int64_t integer,
      double number,
      int64_t *out_size = nullptr);
  JsBradgeVariantCellError clear(
      const JsBradgeVariantCellHandle &handle,
      Variant::Type expected_packed_type = Variant::NIL,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError has_key(
      const JsBradgeVariantCellHandle &handle,
      const Variant &key,
      bool &out_has_key);
  JsBradgeVariantCellError erase_key(
      const JsBradgeVariantCellHandle &handle,
      const Variant &key,
      bool &out_erased);
  JsBradgeVariantCellError dictionary_entries(
      const JsBradgeVariantCellHandle &handle,
      Dictionary &out_dictionary);
  JsBradgeVariantCellError duplicate(
      const JsBradgeVariantCellHandle &handle,
      bool deep,
      JsBradgeVariantCellHandle &out_handle,
      Variant::Type expected_packed_type = Variant::NIL,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError release(
      const JsBradgeVariantCellHandle &handle,
      Variant::Type expected_packed_type = Variant::NIL,
      JsBradgeVariantCellMutationTransaction *transaction = nullptr);
  JsBradgeVariantCellError validate_packed_array_type(
      const JsBradgeVariantCellHandle &handle,
      Variant::Type expected_packed_type) const;
  JsBradgeVariantCellError begin_mutation_transaction(JsBradgeVariantCellMutationTransaction &transaction);
  JsBradgeVariantCellError commit_mutation_transaction(JsBradgeVariantCellMutationTransaction &transaction);
  JsBradgeVariantCellError rollback_mutation_transaction(JsBradgeVariantCellMutationTransaction &transaction);
  JsBradgeVariantCellError enqueue_release(const JsBradgeVariantCellHandle &handle);
  JsBradgeVariantCellError flush_release_queue();
  JsBradgeVariantCellError flush_release_queue_at_safepoint() {
    if (!is_owner_thread()) return JSB_VARIANT_CELL_WRONG_THREAD;
    if (disposed) return JSB_VARIANT_CELL_STORE_DISPOSED;
    safepoint_flush_count += 1;
    if (release_queue == nullptr || release_queue->empty_fast()) {
      release_queue_drain_count += 1;
      return JSB_VARIANT_CELL_OK;
    }
    return drain_release_queue_on_owner_thread(false);
  }
  JsBradgeVariantCellError teardown();
  JsBradgeVariantCellStoreSnapshot snapshot() const;
  std::shared_ptr<JsBradgeVariantCellReleaseQueue> release_queue_token() const;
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

  JsBradgeVariantCellError validate_handle(const JsBradgeVariantCellHandle &handle, const Cell *&out_cell) const;
  JsBradgeVariantCellError validate_handle(const JsBradgeVariantCellHandle &handle, Cell *&out_cell);
  JsBradgeVariantCellError create_on_owner_thread(
      const Variant &value,
      JsBradgeVariantCellHandle &out_handle,
      JsBradgeVariantCellMutationTransaction *transaction);
  JsBradgeVariantCellError validate_transaction(
      const JsBradgeVariantCellMutationTransaction *transaction) const;
  JsBradgeVariantCellError capture_transaction_cell(
      JsBradgeVariantCellMutationTransaction *transaction,
      uint32_t slot);
  JsBradgeVariantCellError validate_expected_packed_type(
      const Cell &cell,
      Variant::Type expected_packed_type) const;
  JsBradgeVariantCellError drain_release_queue_on_owner_thread(bool close_queue);
  JsBradgeVariantCellError release_on_owner_thread(const JsBradgeVariantCellHandle &handle);
  static uint32_t kind_for_variant(const Variant &value);

  uint32_t store_runtime_id = 0;
  std::thread::id owner_thread;
#if defined(_WIN32)
  uint32_t owner_win32_tid = 0;
#endif
  std::vector<Cell> cells;
  std::vector<uint32_t> reusable_slots;
  std::shared_ptr<JsBradgeVariantCellReleaseQueue> release_queue;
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
