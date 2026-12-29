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
#if GODOTTSX_NATIVE_CALL_SPEED
struct _RTL_SRWLOCK;
struct _RTL_CONDITION_VARIABLE;
extern "C" __declspec(dllimport) void __stdcall AcquireSRWLockExclusive(_RTL_SRWLOCK *SRWLock);
extern "C" __declspec(dllimport) void __stdcall ReleaseSRWLockExclusive(_RTL_SRWLOCK *SRWLock);
extern "C" __declspec(dllimport) int __stdcall SleepConditionVariableSRW(
    _RTL_CONDITION_VARIABLE *ConditionVariable,
    _RTL_SRWLOCK *SRWLock,
    unsigned long dwMilliseconds,
    unsigned long Flags);
extern "C" __declspec(dllimport) void __stdcall WakeAllConditionVariable(
    _RTL_CONDITION_VARIABLE *ConditionVariable);
extern "C" __declspec(dllimport) void __stdcall FlushProcessWriteBuffers(void);
extern "C" __declspec(dllimport) int __stdcall SwitchToThread(void);
#endif
#endif

namespace godot {

#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
class NativeVariantArenaFastMutex {
  void *srw_ptr_ = nullptr;
  uint32_t owner_tid_ = 0;
  std::atomic<uint8_t> owner_active_{0};
  std::atomic<uint8_t> off_thread_requested_{0};
  uint8_t owner_took_srw_ = 0;

  _NO_INLINE_ void lock_slow(uint32_t tid) noexcept {
    if (tid == owner_tid_) {
      owner_active_.store(0, std::memory_order_release);
      AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
      owner_took_srw_ = 1;
      return;
    }
    AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
    off_thread_requested_.store(1, std::memory_order_release);
    FlushProcessWriteBuffers();
    uint32_t spins = 0;
    while (owner_active_.load(std::memory_order_acquire) != 0) {
      if (++spins < 64u) {
        _mm_pause();
      } else {
        SwitchToThread();
      }
    }
  }

  _NO_INLINE_ void unlock_slow(uint32_t tid) noexcept {
    if (tid == owner_tid_) {
      owner_took_srw_ = 0;
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
    } else {
      off_thread_requested_.store(0, std::memory_order_release);
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
    }
  }

public:
  NativeVariantArenaFastMutex() noexcept : owner_tid_(__readgsdword(0x48)) {}
  NativeVariantArenaFastMutex(const NativeVariantArenaFastMutex &) = delete;
  NativeVariantArenaFastMutex &operator=(const NativeVariantArenaFastMutex &) = delete;

  _FORCE_INLINE_ void lock() noexcept {
    const uint32_t tid = __readgsdword(0x48);
    if (tid == owner_tid_) {
      owner_active_.store(1, std::memory_order_relaxed);
      std::atomic_signal_fence(std::memory_order_seq_cst);
      if (off_thread_requested_.load(std::memory_order_acquire) == 0) {
        return;
      }
    }
    lock_slow(tid);
  }

  _FORCE_INLINE_ void unlock() noexcept {
    const uint32_t tid = __readgsdword(0x48);
    if (tid == owner_tid_ && owner_took_srw_ == 0) {
      owner_active_.store(0, std::memory_order_release);
      return;
    }
    unlock_slow(tid);
  }

  void prepare_for_condvar_wait() noexcept {
    if (owner_took_srw_ == 0) {
      owner_active_.store(0, std::memory_order_release);
      AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
      owner_took_srw_ = 1;
    }
  }

  void *raw_srw_ptr() noexcept { return &srw_ptr_; }
};

class NativeVariantArenaCondVar {
  void *cv_ptr_ = nullptr;

public:
  constexpr NativeVariantArenaCondVar() noexcept = default;
  NativeVariantArenaCondVar(const NativeVariantArenaCondVar &) = delete;
  NativeVariantArenaCondVar &operator=(const NativeVariantArenaCondVar &) = delete;

  template <typename Predicate>
  void wait(std::unique_lock<NativeVariantArenaFastMutex> &lock, Predicate pred) noexcept {
    if (pred()) return;
    NativeVariantArenaFastMutex *mtx = lock.mutex();
    mtx->prepare_for_condvar_wait();
    while (!pred()) {
      SleepConditionVariableSRW(
          reinterpret_cast<_RTL_CONDITION_VARIABLE *>(&cv_ptr_),
          reinterpret_cast<_RTL_SRWLOCK *>(mtx->raw_srw_ptr()),
          0xFFFFFFFFu,
          0u);
    }
  }

  void notify_all() noexcept {
    WakeAllConditionVariable(reinterpret_cast<_RTL_CONDITION_VARIABLE *>(&cv_ptr_));
  }
};

class NativeVariantOwnerBiasedCounter {
  uint32_t owner_tid_ = 0;
  std::atomic<int64_t> owner_count_{0};
  std::atomic<int64_t> other_count_{0};

  _NO_INLINE_ void fetch_add_off_thread(uint64_t delta, std::memory_order order) noexcept {
    other_count_.fetch_add(static_cast<int64_t>(delta), order);
  }

  _NO_INLINE_ void fetch_sub_off_thread(uint64_t delta, std::memory_order order) noexcept {
    other_count_.fetch_sub(static_cast<int64_t>(delta), order);
  }

public:
  NativeVariantOwnerBiasedCounter() noexcept : owner_tid_(__readgsdword(0x48)) {}

  _FORCE_INLINE_ void fetch_add(uint64_t delta, std::memory_order order) noexcept {
    if (__readgsdword(0x48) == owner_tid_) {
      const int64_t cur = owner_count_.load(std::memory_order_relaxed);
      owner_count_.store(cur + static_cast<int64_t>(delta), std::memory_order_release);
      return;
    }
    fetch_add_off_thread(delta, order);
  }

  _FORCE_INLINE_ void fetch_sub(uint64_t delta, std::memory_order order) noexcept {
    if (__readgsdword(0x48) == owner_tid_) {
      const int64_t cur = owner_count_.load(std::memory_order_relaxed);
      owner_count_.store(cur - static_cast<int64_t>(delta), std::memory_order_release);
      return;
    }
    fetch_sub_off_thread(delta, order);
  }

  uint64_t load(std::memory_order order) const noexcept {
    const int64_t total = owner_count_.load(order) + other_count_.load(order);
    return total <= 0 ? 0u : static_cast<uint64_t>(total);
  }

  void store(uint64_t value, std::memory_order order) noexcept {
    owner_count_.store(static_cast<int64_t>(value), order);
    other_count_.store(0, order);
  }
};
#endif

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
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeVariantRecord *allocate_empty_builtin(Variant::Type type);
#endif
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
  mutable const RecordPage *recent_owned_page = nullptr;
  std::vector<FreeRecordSlot> free_list;
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  using StateMutex = NativeVariantArenaFastMutex;
  mutable NativeVariantArenaFastMutex state_mutex;
  NativeVariantArenaCondVar state_condition;
#else
  using StateMutex = std::mutex;
  mutable std::mutex state_mutex;
  std::condition_variable state_condition;
#endif
  std::atomic<GodotTSXNativeVariantRecord *> pending_gc_release_head{nullptr};
  std::atomic<uint64_t> pending_gc_release_count{0};
  uint64_t gc_recycle_in_progress_count = 0;
  uint64_t active_record_count = 0;
  uint64_t record_allocation_count = 0;
  uint64_t record_reuse_count = 0;
  uint64_t explicit_dispose_count = 0;
  std::atomic<uint64_t> gc_release_request_count{0};
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  NativeVariantOwnerBiasedCounter record_release_count;
  NativeVariantOwnerBiasedCounter outstanding_backing_store_count;
#else
  std::atomic<uint64_t> record_release_count{0};
  std::atomic<uint64_t> outstanding_backing_store_count{0};
#endif
  uint64_t gc_direct_recycle_count = 0;
  std::atomic<uint64_t> gc_enqueue_count{0};
  uint64_t gc_drain_count = 0;
  uint64_t drained_record_count = 0;
  std::atomic<uint64_t> rejected_gc_enqueue_count{0};
  uint64_t explicit_recycled_record_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  uint64_t next_owner_release_id = 1;
#endif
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
