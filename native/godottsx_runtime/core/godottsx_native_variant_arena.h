#pragma once

#include "godottsx_build_config.h"

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <condition_variable>
#include <memory>
#include <map>
#include <mutex>
#include <thread>
#include <vector>

#if defined(_WIN32) && defined(_M_X64)
#include <intrin.h>
#endif

namespace godot {

class GodotTSXTypedBindingRegistry;
class GodotTSXNativeVariantArena;

enum GodotTSXNativeVariantError : uint32_t {
  JSB_NATIVE_VARIANT_OK = 0,
  JSB_NATIVE_VARIANT_WRONG_RUNTIME = 1,
  JSB_NATIVE_VARIANT_STALE_RECORD = 2,
  JSB_NATIVE_VARIANT_WRONG_THREAD = 3,
  JSB_NATIVE_VARIANT_ARENA_DISPOSED = 4,
  JSB_NATIVE_VARIANT_ALLOCATION_FAILED = 5,
  JSB_NATIVE_VARIANT_BACKING_STORE_PENDING = 6,
};

struct GodotTSXNativeVariantRecord {
  GodotTSXNativeVariantArena *arena = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  // Owner-thread-only back pointer used by the V8 wrapper's shared lifetime
  // marker.  It is not an identity index and is cleared before a record is
  // recycled or a weak watcher is released.
  void *lifetime_token = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 1;
  uint64_t release_id = 0;
  Variant value;
  bool active = false;
  bool requires_owner_thread_release = false;
  std::atomic<bool> queued_for_owner_thread_release{false};
  bool gc_recycle_in_progress = false;
  std::atomic<bool> release_callback_pending{false};
  std::atomic<GodotTSXNativeVariantRecord *> next_pending_gc_release{nullptr};
  std::atomic<bool> payload_released_on_owner_thread{false};

  // A record remains reserved until the JS wrapper's BackingStore deleter has
  // reached the owner-thread safepoint. Explicit disposal only releases value
  // contents; it never makes a still-referenced record reusable.
  std::atomic<bool> awaiting_gc_release{false};
};

class GodotTSXNativeVariantArena {
public:
  explicit GodotTSXNativeVariantArena(GodotTSXTypedBindingRegistry *registry);
  ~GodotTSXNativeVariantArena();

  GodotTSXNativeVariantArena(const GodotTSXNativeVariantArena &) = delete;
  GodotTSXNativeVariantArena &operator=(const GodotTSXNativeVariantArena &) = delete;

  GodotTSXNativeVariantError start_session();
  GodotTSXNativeVariantRecord *allocate(Variant value);
  GodotTSXNativeVariantError dispose(GodotTSXNativeVariantRecord *record);
  GodotTSXNativeVariantError dispose_and_recycle(
      GodotTSXNativeVariantRecord *record,
      uint64_t captured_release_id);
  GodotTSXNativeVariantError cancel_unpublished_record(
      GodotTSXNativeVariantRecord *record);
  void release_from_gc_thread(
      GodotTSXNativeVariantRecord *record,
      uint64_t captured_release_id) noexcept;
  void release_from_v8_backing_store(
      GodotTSXNativeVariantRecord *record,
      uint64_t captured_release_id) noexcept;
  GodotTSXNativeVariantError drain_gc_queue_at_safepoint();
  Dictionary snapshot() const;
  GodotTSXNativeVariantError teardown();
  bool owns_record(const GodotTSXNativeVariantRecord *record) const;
  uint32_t runtime_id() const;
  inline uint32_t owner_thread_runtime_id() const noexcept {
    if (!is_owner_thread()) return 0;
    return disposed ? 0 : arena_runtime_id;
  }
  inline bool is_owner_thread() const noexcept {
#if defined(_WIN32) && defined(_M_X64)
    if (owner_thread_os_id != 0) {
      return __readgsdword(0x48) == owner_thread_os_id;
    }
#endif
    return std::this_thread::get_id() == owner_thread;
  }

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  void debug_enable_direct_recycle_teardown_probe();
  bool debug_wait_for_direct_recycle_claim();
  bool debug_resume_direct_recycle_when_teardown_waits();
  bool debug_direct_recycle_teardown_probe_succeeded();
  void debug_cancel_direct_recycle_teardown_probe();
  void debug_enable_owner_release_publish_probe();
  bool debug_wait_for_owner_release_publish_pause();
  bool debug_resume_owner_release_publish();
  bool debug_owner_release_publish_probe_succeeded();
  void debug_cancel_owner_release_publish_probe();
#endif

private:
  static constexpr size_t kRecordsPerPage = 4096;

  struct RecordPage {
    GodotTSXNativeVariantRecord *records = nullptr;
    size_t constructed_count = 0;

    RecordPage();
    ~RecordPage();

    RecordPage(const RecordPage &) = delete;
    RecordPage &operator=(const RecordPage &) = delete;
  };

  struct FreeRecordSlot {
    GodotTSXNativeVariantRecord *record = nullptr;
    bool constructed = false;
  };

  using RecordPagePtr = std::unique_ptr<RecordPage>;

  bool allocate_page();
  bool owns_record_locked(const GodotTSXNativeVariantRecord *record) const;
  GodotTSXNativeVariantError validate_record_locked(
      const GodotTSXNativeVariantRecord *record,
      bool allow_inactive) const;
  bool claim_backing_store_release(
      GodotTSXNativeVariantRecord *record,
      uint64_t captured_release_id) noexcept;
  void enqueue_claimed_owner_thread_release(
      GodotTSXNativeVariantRecord *record) noexcept;
  void release_claimed_direct_from_gc_thread(
      GodotTSXNativeVariantRecord *record,
      uint64_t captured_release_id) noexcept;

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  void debug_pause_direct_recycle_after_claim();
  void debug_mark_teardown_waiting_for_direct_recycle();
  void debug_pause_owner_release_before_publish();
#endif

  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t arena_runtime_id = 0;
  std::thread::id owner_thread;
  std::vector<RecordPagePtr> pages;
  std::map<uintptr_t, RecordPage *> page_ranges;
  std::vector<FreeRecordSlot> free_list;
  mutable std::mutex state_mutex;
  std::condition_variable state_condition;
  std::atomic<GodotTSXNativeVariantRecord *> pending_gc_release_head{nullptr};
  std::atomic<uint64_t> pending_gc_release_count{0};
  uint64_t gc_recycle_in_progress_count = 0;
  uint64_t active_record_count = 0;
  uint64_t record_allocation_count = 0;
  uint64_t record_reuse_count = 0;
  uint64_t explicit_dispose_count = 0;
  std::atomic<uint64_t> gc_release_request_count{0};
  std::atomic<uint64_t> record_release_count{0};
  std::atomic<uint64_t> outstanding_backing_store_count{0};
  uint64_t gc_direct_recycle_count = 0;
  std::atomic<uint64_t> gc_enqueue_count{0};
  uint64_t gc_drain_count = 0;
  uint64_t drained_record_count = 0;
  std::atomic<uint64_t> rejected_gc_enqueue_count{0};
  uint64_t explicit_recycled_record_count = 0;
  bool teardown_in_progress = false;
  bool disposed = false;
  uint32_t owner_thread_os_id = 0;

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  std::mutex debug_probe_mutex;
  std::condition_variable debug_probe_condition;
  bool debug_direct_recycle_probe_enabled = false;
  bool debug_direct_recycle_claimed = false;
  bool debug_teardown_waiting = false;
  bool debug_direct_recycle_continue = false;
  bool debug_direct_recycle_resumed = false;
  bool debug_direct_recycle_probe_failed = false;
  bool debug_owner_release_publish_probe_enabled = false;
  bool debug_owner_release_publish_pause_reached = false;
  bool debug_owner_release_publish_continue = false;
  bool debug_owner_release_publish_resumed = false;
  bool debug_owner_release_publish_probe_failed = false;
#endif
};

} // namespace godot
