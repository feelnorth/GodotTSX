#include "godottsx_public_gdextension.h"

#if GODOTTSX_PUBLIC_GDEXTENSION
#include <godot_cpp/classes/class_db_singleton.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <algorithm>
#include <array>
#include <atomic>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#if defined(_WIN32)
#include <intrin.h>
struct _RTL_SRWLOCK;
extern "C" __declspec(dllimport) void __stdcall AcquireSRWLockExclusive(_RTL_SRWLOCK *SRWLock);
extern "C" __declspec(dllimport) void __stdcall ReleaseSRWLockExclusive(_RTL_SRWLOCK *SRWLock);
extern "C" __declspec(dllimport) void __stdcall FlushProcessWriteBuffers(void);
extern "C" __declspec(dllimport) int __stdcall SwitchToThread(void);
#elif defined(__ANDROID__) && defined(__LP64__)
#include <unistd.h>
#endif

namespace godot {
namespace pub_obj_detail {}
using namespace pub_obj_detail;
namespace pub_obj_detail {
#if defined(_WIN32) && defined(_M_X64)
inline uint32_t current_os_thread_id() noexcept {
  return __readgsdword(0x48);
}
#elif defined(__ANDROID__) && defined(__LP64__)
inline uint32_t current_os_thread_id() noexcept {
  return static_cast<uint32_t>(gettid());
}
#endif

class PublicFastMutex {
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64) && GODOTTSX_HAS_FAST_OS_THREAD_ID
  // Asymmetric main-thread biased lock backed by FlushProcessWriteBuffers().
  // Eliminates AcquireSRWLockExclusive/ReleaseSRWLockExclusive (ntdll + atomic
  // RMW) on main-thread binding_free/binding_reference/lookup while preserving
  // strict mutual exclusion with any off-thread GDExtension caller.
  void *srw_ptr_ = nullptr;
  std::atomic<uint8_t> mt_active_{0};
  std::atomic<uint8_t> off_thread_requested_{0};
  uint8_t mt_took_srw_ = 0;

  static _FORCE_INLINE_ bool fast_is_main_thread() noexcept {
    const uint32_t mt = ::godot::g_godottsx_public_mt_tree_fast.main_os_thread_id;
    return mt != 0 && current_os_thread_id() == mt;
  }

  _NO_INLINE_ void lock_slow(bool on_mt) noexcept {
    if (on_mt) {
      mt_active_.store(0, std::memory_order_release);
      AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
      mt_took_srw_ = 1;
      return;
    }
    AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
    off_thread_requested_.store(1, std::memory_order_release);
    FlushProcessWriteBuffers();
    uint32_t spins = 0;
    while (mt_active_.load(std::memory_order_acquire) != 0) {
      if (++spins < 64u) {
        _mm_pause();
      } else {
        SwitchToThread();
      }
    }
  }

  _NO_INLINE_ void unlock_slow(bool on_mt) noexcept {
    if (on_mt) {
      mt_took_srw_ = 0;
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
      return;
    }
    off_thread_requested_.store(0, std::memory_order_release);
    ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
  }

public:
  constexpr PublicFastMutex() noexcept = default;
  PublicFastMutex(const PublicFastMutex &) = delete;
  PublicFastMutex &operator=(const PublicFastMutex &) = delete;

  _FORCE_INLINE_ void lock_for_thread(bool on_mt) noexcept {
    if (on_mt) {
      mt_active_.store(1, std::memory_order_relaxed);
      _ReadWriteBarrier();
      if (off_thread_requested_.load(std::memory_order_acquire) == 0) {
        return;
      }
      lock_slow(true);
      return;
    }
    lock_slow(false);
  }

  _FORCE_INLINE_ void unlock_for_thread(bool on_mt) noexcept {
    if (on_mt) {
      if (mt_took_srw_ == 0) {
        mt_active_.store(0, std::memory_order_release);
        return;
      }
      unlock_slow(true);
      return;
    }
    unlock_slow(false);
  }

  _FORCE_INLINE_ void lock() noexcept {
    lock_for_thread(fast_is_main_thread());
  }

  _FORCE_INLINE_ void unlock() noexcept {
    unlock_for_thread(fast_is_main_thread());
  }
#elif defined(_WIN32)
  void *srw_ptr_ = nullptr;

public:
  constexpr PublicFastMutex() noexcept = default;
  PublicFastMutex(const PublicFastMutex &) = delete;
  PublicFastMutex &operator=(const PublicFastMutex &) = delete;

  void lock() noexcept {
    AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
  }

  void unlock() noexcept {
    ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
  }
#else
  std::mutex mutex_;

public:
  constexpr PublicFastMutex() noexcept = default;
  PublicFastMutex(const PublicFastMutex &) = delete;
  PublicFastMutex &operator=(const PublicFastMutex &) = delete;

  void lock() noexcept {
    mutex_.lock();
  }

  void unlock() noexcept {
    mutex_.unlock();
  }
#endif
};

GDExtensionInterfaceGetProcAddress original_proc = nullptr;
GDExtensionClassLibraryPtr binding_library = nullptr;
using GodotTSXClassdbConstructObject =
    GDExtensionObjectPtr (*)(GDExtensionConstStringNamePtr);
GodotTSXClassdbConstructObject original_classdb_construct_object = nullptr;
GDExtensionInterfaceObjectGetInstanceBinding original_get_binding = nullptr;
GDExtensionInterfaceObjectSetInstanceBinding original_set_binding = nullptr;
GDExtensionInterfaceObjectFreeInstanceBinding original_free_binding = nullptr;
} // namespace pub_obj_detail
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
GodotTSXPublicMtTreeFastState g_godottsx_public_mt_tree_fast{};
#endif
namespace pub_obj_detail {

std::thread::id library_init_thread;
std::thread::id main_thread;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
uint32_t &main_os_thread_id = g_godottsx_public_mt_tree_fast.main_os_thread_id;
#endif

constexpr uint64_t OBJECT_HOST_SESSION_MAGIC = UINT64_C(0x4A53424F484F5354);

enum class ObjectHostSessionState : uint32_t {
  OPEN = 1,
  CLOSING = 2,
  CLOSED = 3,
};

#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
// Correctness relies on begin_close/finish_close and the owner-side binding
// transitions running on the session's owner thread.  Off-thread callbacks use
// other_count_, so they never race a non-atomic owner_count_ update.  The
// owner-thread paths still read other_count_ with acquire ordering before
// reporting the combined count.
class OwnerBiasedSessionCounter {
  uint32_t owner_tid_ = 0;
  std::atomic<int64_t> owner_count_{0};
  std::atomic<int64_t> other_count_{0};

  _NO_INLINE_ uint64_t fetch_add_off_thread(
      uint64_t delta, std::memory_order order) noexcept {
    const int64_t prev_other =
        other_count_.fetch_add(static_cast<int64_t>(delta), order);
    const int64_t prev_total =
        owner_count_.load(std::memory_order_acquire) + prev_other;
    return prev_total <= 0 ? 0u : static_cast<uint64_t>(prev_total);
  }

  _NO_INLINE_ uint64_t fetch_sub_off_thread(
      uint64_t delta, std::memory_order order) noexcept {
    const int64_t prev_other =
        other_count_.fetch_sub(static_cast<int64_t>(delta), order);
    const int64_t prev_total =
        owner_count_.load(std::memory_order_acquire) + prev_other;
    return prev_total <= 0 ? 0u : static_cast<uint64_t>(prev_total);
  }

public:
  explicit OwnerBiasedSessionCounter(uint32_t owner_tid) noexcept
      : owner_tid_(owner_tid) {}

  uint64_t fetch_add(uint64_t delta, std::memory_order order) noexcept {
    if (current_os_thread_id() == owner_tid_) {
      const int64_t cur_owner = owner_count_.load(std::memory_order_relaxed);
      owner_count_.store(
          cur_owner + static_cast<int64_t>(delta),
          std::memory_order_release);
      const int64_t prev_total =
          cur_owner + other_count_.load(std::memory_order_acquire);
      return prev_total <= 0 ? 0u : static_cast<uint64_t>(prev_total);
    }
    return fetch_add_off_thread(delta, order);
  }

  uint64_t fetch_sub(uint64_t delta, std::memory_order order) noexcept {
    if (current_os_thread_id() == owner_tid_) {
      const int64_t cur_owner = owner_count_.load(std::memory_order_relaxed);
      const int64_t prev_total =
          cur_owner + other_count_.load(std::memory_order_acquire);
      owner_count_.store(
          cur_owner - static_cast<int64_t>(delta),
          std::memory_order_release);
      return prev_total <= 0 ? 0u : static_cast<uint64_t>(prev_total);
    }
    return fetch_sub_off_thread(delta, order);
  }

  void add_void(uint64_t delta, std::memory_order order) noexcept {
    if (current_os_thread_id() == owner_tid_) {
      const int64_t cur_owner = owner_count_.load(std::memory_order_relaxed);
      owner_count_.store(
          cur_owner + static_cast<int64_t>(delta),
          std::memory_order_release);
      return;
    }
    (void)fetch_add_off_thread(delta, order);
  }

  void sub_void(uint64_t delta, std::memory_order order) noexcept {
    if (current_os_thread_id() == owner_tid_) {
      const int64_t cur_owner = owner_count_.load(std::memory_order_relaxed);
      owner_count_.store(
          cur_owner - static_cast<int64_t>(delta),
          std::memory_order_release);
      return;
    }
    (void)fetch_sub_off_thread(delta, order);
  }

  uint64_t load(std::memory_order order) const noexcept {
    const int64_t total =
        owner_count_.load(order) + other_count_.load(order);
    return total <= 0 ? 0u : static_cast<uint64_t>(total);
  }
};
#endif

struct EngineObjectHostSession {
  uint64_t magic = OBJECT_HOST_SESSION_MAGIC;
  std::thread::id owner_thread = std::this_thread::get_id();
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  uint32_t owner_os_thread_id = current_os_thread_id();
#endif
  void *runtime = nullptr;
  GodotTSXObjectHostCallbacksV1 callbacks = {};
  std::atomic<ObjectHostSessionState> state{ObjectHostSessionState::OPEN};
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  OwnerBiasedSessionCounter live_bindings{owner_os_thread_id};
  OwnerBiasedSessionCounter callbacks_in_flight{owner_os_thread_id};
#else
  std::atomic<uint64_t> live_bindings{0};
  std::atomic<uint64_t> callbacks_in_flight{0};
#endif
};

#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_V8_PUBLIC_TARGET
enum class CoreConstructKind : uint8_t {
  INSPECT = 0,
  CORE_NODE = 1,
  CORE_PLAIN_OBJECT = 2,
};
#endif

struct EngineObjectClassHandle {
  StringName class_name;
#if GODOTTSX_NATIVE_CALL_SPEED
  using Constructor = GodotTSXEngineObjectV1 (*)(const StringName &);
  Constructor constructor = nullptr;
#if GODOTTSX_V8_PUBLIC_TARGET
  CoreConstructKind core_kind = CoreConstructKind::INSPECT;
#endif
#endif
};

struct PendingAttach {
  EngineObjectHostSession *session = nullptr;
  void *object = nullptr;
  GodotTSXObjectRecordV1 candidate = nullptr;
  bool published_by_create = false;
};

struct PendingDetach {
  EngineObjectHostSession *session = nullptr;
  void *object = nullptr;
  GodotTSXObjectRecordV1 binding = nullptr;
  bool callback_observed = false;
};

struct PendingRefCountedRelease {
  EngineObjectHostSession *session = nullptr;
  void *object = nullptr;
  GodotTSXObjectRecordV1 binding = nullptr;
  bool callback_observed = false;
};

thread_local PendingAttach pending_attach;
thread_local PendingDetach pending_detach;
thread_local PendingRefCountedRelease pending_refcounted_release;
std::mutex class_handle_mutex;
std::map<std::string, std::unique_ptr<EngineObjectClassHandle>> class_handles;
std::atomic<uint64_t> session_count{0};

EngineObjectHostSession *validated_session(GodotTSXObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session =
      static_cast<EngineObjectHostSession *>(opaque);
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC) {
    return nullptr;
  }
  return session;
}

bool is_owner_thread(const EngineObjectHostSession *session) {
  if (session == nullptr) return false;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  return session->owner_os_thread_id == current_os_thread_id();
#else
  return session->owner_thread == std::this_thread::get_id();
#endif
}

bool is_main_thread() {
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  return main_os_thread_id != 0 && current_os_thread_id() == main_os_thread_id;
#else
  return std::this_thread::get_id() == main_thread;
#endif
}

bool session_is_on_main_thread(const EngineObjectHostSession *session) {
  if (session == nullptr) return false;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  return main_os_thread_id != 0 && session->owner_os_thread_id == main_os_thread_id;
#else
  return session->owner_thread == main_thread;
#endif
}

bool accepts_existing_binding(const EngineObjectHostSession *session) {
  if (session == nullptr) return false;
  const ObjectHostSessionState state =
      session->state.load(std::memory_order_acquire);
  return state == ObjectHostSessionState::OPEN ||
      state == ObjectHostSessionState::CLOSING;
}

void notify_free(
    EngineObjectHostSession *session,
    void *instance,
    void *binding) {
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC) {
    return;
  }
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  session->callbacks_in_flight.add_void(1, std::memory_order_acq_rel);
#else
  session->callbacks_in_flight.fetch_add(1, std::memory_order_acq_rel);
#endif
  const uint64_t previous_live =
      session->live_bindings.fetch_sub(1, std::memory_order_acq_rel);
  if (previous_live == 0) std::terminate();
  const bool explicit_detach =
      pending_detach.session == session &&
      pending_detach.object == instance &&
      pending_detach.binding == binding;
  if (explicit_detach) {
    pending_detach.callback_observed = true;
  } else if (binding != nullptr &&
             session->callbacks.enqueue_native_free != nullptr) {
    session->callbacks.enqueue_native_free(
        session->runtime,
        binding,
        instance);
  }
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
  session->callbacks_in_flight.sub_void(1, std::memory_order_acq_rel);
#else
  session->callbacks_in_flight.fetch_sub(1, std::memory_order_acq_rel);
#endif
}

GDExtensionBool notify_reference(
    EngineObjectHostSession *session,
    void *binding,
    GDExtensionBool referenced) {
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC ||
      binding == nullptr) {
    return 1;
  }
  session->callbacks_in_flight.fetch_add(1, std::memory_order_acq_rel);
  const bool controlled_final_release =
      referenced == 0 &&
      pending_refcounted_release.session == session &&
      pending_refcounted_release.binding == binding;
  if (controlled_final_release) {
    pending_refcounted_release.callback_observed = true;
  } else if (session->callbacks.enqueue_ref_transition != nullptr) {
    session->callbacks.enqueue_ref_transition(
        session->runtime,
        binding,
        referenced != 0 ? 1 : 0);
  }
  session->callbacks_in_flight.fetch_sub(1, std::memory_order_acq_rel);
  if (controlled_final_release) return 1;
  // A zero transition is handed to the Runtime owner-thread state machine.
  // Returning false prevents RefCounted from deleting the object before that
  // queued transition and its stable record have converged.
  return referenced != 0 ? 1 : 0;
}


struct RuntimeAssociation {
  EngineObjectHostSession *session = nullptr;
  GodotTSXObjectRecordV1 record = nullptr;
};

// The binding already exists for SDK/library ownership. In the optional speed
// profile it can hold its first Runtime association without another allocation.
// Additional sessions retain std::vector's registration order and ownership.
class RuntimeAssociations {
#if GODOTTSX_NATIVE_CALL_SPEED
  RuntimeAssociation first;
#endif
  std::vector<RuntimeAssociation> overflow;

public:
  bool empty() const {
#if GODOTTSX_NATIVE_CALL_SPEED
    return first.session == nullptr;
#else
    return overflow.empty();
#endif
  }
  size_t size() const {
#if GODOTTSX_NATIVE_CALL_SPEED
    return empty() ? 0 : 1 + overflow.size();
#else
    return overflow.size();
#endif
  }
  void push_back(const RuntimeAssociation &association) {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (empty()) {
      first = association;
      return;
    }
#endif
    overflow.push_back(association);
  }
  RuntimeAssociation *find(EngineObjectHostSession *session) {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (first.session == session) return &first;
#endif
    for (auto &association : overflow)
      if (association.session == session) return &association;
    return nullptr;
  }
  // Only a find() result from this collection, under the same binding lock,
  // reaches erase(). No association address escapes to a session or arena.
  void erase(RuntimeAssociation *association) {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (association == &first) {
      if (overflow.empty()) first = {};
      else {
        first = overflow.front();
        overflow.erase(overflow.begin());
      }
      return;
    }
#endif
    overflow.erase(overflow.begin() + (association - overflow.data()));
  }
  template <typename Visitor>
  void for_each(const Visitor &visit) const {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (first.session != nullptr) visit(first);
#endif
    for (const auto &association : overflow) visit(association);
  }
  void clear() {
#if GODOTTSX_NATIVE_CALL_SPEED
    first = {};
#endif
    if (overflow.capacity() != 0) {
      std::vector<RuntimeAssociation>().swap(overflow);
    }
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  size_t overflow_capacity() const { return overflow.capacity(); }
#endif
};

// This is the one library binding owned by the extension. It is not a JS
// identity index; identity remains in each existing arena pointer map.
struct PublicBinding {
  void *object = nullptr;
  PublicFastMutex mutex;
  void *cpp_wrapper = nullptr;
  GDExtensionInstanceBindingCallbacks cpp_callbacks{};
  RuntimeAssociations records;
  std::atomic<uint64_t> cached_object_id{0};
  std::atomic<uint8_t> cached_static_kind{0}; // 0: unknown, 1: Object, 2: RefCounted, 3: Node
  bool listed_for_shutdown = false;
  PublicBinding *previous = nullptr;
  PublicBinding *next = nullptr;
};
constexpr size_t PUBLIC_BINDING_POOL_PAGE_SIZE = 512;
constexpr size_t MAIN_THREAD_BINDING_BATCH_SIZE = 64;
using PublicBindingPoolPage = std::array<PublicBinding, PUBLIC_BINDING_POOL_PAGE_SIZE>;
PublicFastMutex binding_pool_mutex;
std::vector<std::unique_ptr<PublicBindingPoolPage>> binding_pool_pages;
PublicBinding *binding_free_head = nullptr;
PublicBinding *main_thread_binding_free_head = nullptr;

_FORCE_INLINE_ PublicBinding *allocate_public_binding(void *object) {
  PublicBinding *binding = nullptr;
  if (is_main_thread()) {
    if (main_thread_binding_free_head == nullptr) {
      std::lock_guard<PublicFastMutex> lock(binding_pool_mutex);
      if (binding_free_head == nullptr) {
        auto page = std::make_unique<PublicBindingPoolPage>();
        for (size_t index = PUBLIC_BINDING_POOL_PAGE_SIZE; index > 0; --index) {
          PublicBinding &slot = (*page)[index - 1];
          slot.next = binding_free_head;
          binding_free_head = &slot;
        }
        binding_pool_pages.push_back(std::move(page));
      }
      for (size_t moved = 0;
           moved < MAIN_THREAD_BINDING_BATCH_SIZE && binding_free_head != nullptr;
           ++moved) {
        PublicBinding *slot = binding_free_head;
        binding_free_head = slot->next;
        slot->next = main_thread_binding_free_head;
        main_thread_binding_free_head = slot;
      }
    }
    binding = main_thread_binding_free_head;
    main_thread_binding_free_head = binding->next;
  } else {
    std::lock_guard<PublicFastMutex> lock(binding_pool_mutex);
    if (binding_free_head == nullptr) {
      auto page = std::make_unique<PublicBindingPoolPage>();
      for (size_t index = PUBLIC_BINDING_POOL_PAGE_SIZE; index > 0; --index) {
        PublicBinding &slot = (*page)[index - 1];
        slot.next = binding_free_head;
        binding_free_head = &slot;
      }
      binding_pool_pages.push_back(std::move(page));
    }
    binding = binding_free_head;
    binding_free_head = binding->next;
  }
  binding->object = object;
  binding->cpp_wrapper = nullptr;
  binding->cpp_callbacks = {};
  binding->cached_object_id.store(0, std::memory_order_relaxed);
  binding->cached_static_kind.store(0, std::memory_order_relaxed);
  binding->listed_for_shutdown = false;
  binding->previous = nullptr;
  binding->next = nullptr;
  return binding;
}

_FORCE_INLINE_ void recycle_public_binding(PublicBinding *binding, bool on_mt) {
  binding->object = nullptr;
  binding->cpp_callbacks = {};
  binding->cached_object_id.store(0, std::memory_order_relaxed);
  binding->cached_static_kind.store(0, std::memory_order_relaxed);
  binding->listed_for_shutdown = false;
  binding->previous = nullptr;
  if (on_mt) {
    binding->next = main_thread_binding_free_head;
    main_thread_binding_free_head = binding;
    return;
  }
  std::lock_guard<PublicFastMutex> lock(binding_pool_mutex);
  binding->next = binding_free_head;
  binding_free_head = binding;
}

_FORCE_INLINE_ void recycle_public_binding(PublicBinding *binding) {
  recycle_public_binding(binding, is_main_thread());
}

PublicFastMutex binding_list_mutex;
PublicBinding *binding_list = nullptr;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
std::atomic<uint64_t> &g_binding_unbind_epoch = g_godottsx_public_mt_tree_fast.binding_unbind_epoch;
#else
std::atomic<uint64_t> g_binding_unbind_epoch{1};
#endif

struct MainThreadBindingCacheSlot {
  EngineObjectHostSession *session = nullptr;
  void *object = nullptr;
  GodotTSXObjectRecordV1 record = nullptr;
  uint64_t epoch = 0;
  uint64_t object_id = 0;
  uint8_t static_kind = 0;
};
constexpr size_t MAIN_THREAD_BINDING_CACHE_SETS = 128;
constexpr size_t MAIN_THREAD_BINDING_CACHE_WAYS = 2;
MainThreadBindingCacheSlot g_main_thread_binding_cache[MAIN_THREAD_BINDING_CACHE_SETS][MAIN_THREAD_BINDING_CACHE_WAYS] = {};
uint8_t g_main_thread_binding_cache_hand[MAIN_THREAD_BINDING_CACHE_SETS] = {};

inline size_t main_thread_binding_cache_index(const EngineObjectHostSession *session, const void *object) noexcept {
  const uintptr_t h = (reinterpret_cast<uintptr_t>(object) >> 4) ^
      (reinterpret_cast<uintptr_t>(session) >> 5);
  return static_cast<size_t>((h ^ (h >> 8) ^ (h >> 16)) & (MAIN_THREAD_BINDING_CACHE_SETS - 1));
}

inline const MainThreadBindingCacheSlot *lookup_main_thread_binding_cache(
    size_t set_idx,
    const EngineObjectHostSession *session,
    const void *object,
    uint64_t observed_epoch) noexcept {
  const MainThreadBindingCacheSlot &w0 = g_main_thread_binding_cache[set_idx][0];
  if (w0.epoch == observed_epoch && w0.session == session && w0.object == object) {
    return &w0;
  }
  const MainThreadBindingCacheSlot &w1 = g_main_thread_binding_cache[set_idx][1];
  if (w1.epoch == observed_epoch && w1.session == session && w1.object == object) {
    return &w1;
  }
  return nullptr;
}

_FORCE_INLINE_ void store_main_thread_binding_cache(
    size_t set_idx,
    const MainThreadBindingCacheSlot &val) noexcept {
  MainThreadBindingCacheSlot &w0 = g_main_thread_binding_cache[set_idx][0];
  if (w0.session == val.session && w0.object == val.object) {
    w0 = val;
    g_main_thread_binding_cache_hand[set_idx] = 1;
    return;
  }
  MainThreadBindingCacheSlot &w1 = g_main_thread_binding_cache[set_idx][1];
  if (w1.session == val.session && w1.object == val.object) {
    w1 = val;
    g_main_thread_binding_cache_hand[set_idx] = 0;
    return;
  }
  if (w0.object == nullptr || w0.epoch != val.epoch) {
    w0 = val;
    g_main_thread_binding_cache_hand[set_idx] = 1;
    return;
  }
  if (w1.object == nullptr || w1.epoch != val.epoch) {
    w1 = val;
    g_main_thread_binding_cache_hand[set_idx] = 0;
    return;
  }
  const size_t way = g_main_thread_binding_cache_hand[set_idx] & 1u;
  g_main_thread_binding_cache[set_idx][way] = val;
  g_main_thread_binding_cache_hand[set_idx] = static_cast<uint8_t>(way ^ 1u);
}

struct MainThreadSdkWrapperCacheSlot {
  GDExtensionObjectPtr object = nullptr;
  void *cpp_wrapper = nullptr;
  uint64_t epoch = 0;
};
constexpr size_t MAIN_THREAD_SDK_WRAPPER_CACHE_SETS = 128;
constexpr size_t MAIN_THREAD_SDK_WRAPPER_CACHE_WAYS = 2;
MainThreadSdkWrapperCacheSlot g_main_thread_sdk_wrapper_cache[MAIN_THREAD_SDK_WRAPPER_CACHE_SETS][MAIN_THREAD_SDK_WRAPPER_CACHE_WAYS] = {};
uint8_t g_main_thread_sdk_wrapper_cache_hand[MAIN_THREAD_SDK_WRAPPER_CACHE_SETS] = {};

inline size_t main_thread_sdk_wrapper_cache_index(GDExtensionObjectPtr object) noexcept {
  const uintptr_t h = reinterpret_cast<uintptr_t>(object) >> 4;
  return static_cast<size_t>((h ^ (h >> 8) ^ (h >> 16)) & (MAIN_THREAD_SDK_WRAPPER_CACHE_SETS - 1));
}

inline void *lookup_main_thread_sdk_wrapper_cache(
    size_t set_idx,
    GDExtensionObjectPtr object,
    uint64_t observed_epoch) noexcept {
  const MainThreadSdkWrapperCacheSlot &w0 = g_main_thread_sdk_wrapper_cache[set_idx][0];
  if (w0.epoch == observed_epoch && w0.object == object && w0.cpp_wrapper != nullptr) {
    return w0.cpp_wrapper;
  }
  const MainThreadSdkWrapperCacheSlot &w1 = g_main_thread_sdk_wrapper_cache[set_idx][1];
  if (w1.epoch == observed_epoch && w1.object == object && w1.cpp_wrapper != nullptr) {
    return w1.cpp_wrapper;
  }
  return nullptr;
}

inline void store_main_thread_sdk_wrapper_cache(
    size_t set_idx,
    GDExtensionObjectPtr object,
    void *wrapper,
    uint64_t epoch) noexcept {
  MainThreadSdkWrapperCacheSlot &w0 = g_main_thread_sdk_wrapper_cache[set_idx][0];
  if (w0.object == object) {
    w0 = { object, wrapper, epoch };
    g_main_thread_sdk_wrapper_cache_hand[set_idx] = 1;
    return;
  }
  MainThreadSdkWrapperCacheSlot &w1 = g_main_thread_sdk_wrapper_cache[set_idx][1];
  if (w1.object == object) {
    w1 = { object, wrapper, epoch };
    g_main_thread_sdk_wrapper_cache_hand[set_idx] = 0;
    return;
  }
  if (w0.object == nullptr || w0.epoch != epoch) {
    w0 = { object, wrapper, epoch };
    g_main_thread_sdk_wrapper_cache_hand[set_idx] = 1;
    return;
  }
  if (w1.object == nullptr || w1.epoch != epoch) {
    w1 = { object, wrapper, epoch };
    g_main_thread_sdk_wrapper_cache_hand[set_idx] = 0;
    return;
  }
  const size_t way = g_main_thread_sdk_wrapper_cache_hand[set_idx] & 1u;
  g_main_thread_sdk_wrapper_cache[set_idx][way] = { object, wrapper, epoch };
  g_main_thread_sdk_wrapper_cache_hand[set_idx] = static_cast<uint8_t>(way ^ 1u);
}

_FORCE_INLINE_ void evict_main_thread_binding_cache(
    const EngineObjectHostSession *session, const void *object) noexcept {
  const size_t set_idx = main_thread_binding_cache_index(session, object);
  MainThreadBindingCacheSlot &w0 = g_main_thread_binding_cache[set_idx][0];
  if (w0.session == session && w0.object == object) {
    w0 = {};
  }
  MainThreadBindingCacheSlot &w1 = g_main_thread_binding_cache[set_idx][1];
  if (w1.session == session && w1.object == object) {
    w1 = {};
  }
}

inline void evict_main_thread_sdk_wrapper_cache(GDExtensionObjectPtr object) noexcept {
  const size_t set_idx = main_thread_sdk_wrapper_cache_index(object);
  MainThreadSdkWrapperCacheSlot &w0 = g_main_thread_sdk_wrapper_cache[set_idx][0];
  if (w0.object == object) {
    w0 = {};
  }
  MainThreadSdkWrapperCacheSlot &w1 = g_main_thread_sdk_wrapper_cache[set_idx][1];
  if (w1.object == object) {
    w1 = {};
  }
}

struct MainThreadWatchedTreeObserver {
  void *tree_owner = nullptr;
  void *observer = nullptr;
  bool (*connect_cb)(void *) = nullptr;
  bool connected = false;
};
constexpr size_t MAX_MT_WATCHED_TREE_OBSERVERS = 8;
MainThreadWatchedTreeObserver g_mt_watched_tree_observers[MAX_MT_WATCHED_TREE_OBSERVERS] = {};
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
void *&g_mt_watched_scene_tree = g_godottsx_public_mt_tree_fast.watched_scene_tree;
bool &g_mt_watched_scene_tree_all_connected = g_godottsx_public_mt_tree_fast.watched_scene_tree_all_connected;
uint64_t &g_mt_scene_tree_remove_epoch = g_godottsx_public_mt_tree_fast.scene_tree_remove_epoch;
#else
void *g_mt_watched_scene_tree = nullptr;
bool g_mt_watched_scene_tree_all_connected = false;
uint64_t g_mt_scene_tree_remove_epoch = 1;
#endif

inline void recompute_mt_watched_scene_tree() noexcept {
  void *shared_tree = nullptr;
  bool any = false;
  bool all_connected = true;
  for (size_t i = 0; i < MAX_MT_WATCHED_TREE_OBSERVERS; ++i) {
    void *t = g_mt_watched_tree_observers[i].tree_owner;
    if (t == nullptr) continue;
    if (!any) {
      shared_tree = t;
      any = true;
      all_connected = g_mt_watched_tree_observers[i].connected;
    } else if (shared_tree != t) {
      shared_tree = nullptr;
      all_connected = false;
      break;
    } else if (!g_mt_watched_tree_observers[i].connected) {
      all_connected = false;
    }
  }
  g_mt_watched_scene_tree = any ? shared_tree : nullptr;
  g_mt_watched_scene_tree_all_connected = (g_mt_watched_scene_tree != nullptr) && all_connected;
  ++g_mt_scene_tree_remove_epoch;
  if (g_mt_scene_tree_remove_epoch == 0) g_mt_scene_tree_remove_epoch = 1;
}

inline bool ensure_mt_watched_scene_tree_connected() noexcept {
  void *target = g_mt_watched_scene_tree;
  if (target == nullptr) return false;
  if (g_mt_watched_scene_tree_all_connected) return true;
  bool all_ok = true;
  for (size_t i = 0; i < MAX_MT_WATCHED_TREE_OBSERVERS; ++i) {
    auto &obs = g_mt_watched_tree_observers[i];
    if (obs.tree_owner != target) continue;
    if (!obs.connected) {
      if (obs.connect_cb == nullptr || obs.connect_cb(obs.observer)) {
        obs.connected = true;
      } else {
        all_ok = false;
      }
    }
  }
  recompute_mt_watched_scene_tree();
  return all_ok && g_mt_watched_scene_tree == target && g_mt_watched_scene_tree_all_connected;
}

struct MainThreadTransientRefScope {
  bool active = false;
  PublicBinding *buffered_binding = nullptr;
  EngineObjectHostSession *buffered_session = nullptr;
  GodotTSXObjectRecordV1 buffered_record = nullptr;
  void *dropping_object = nullptr;
};
MainThreadTransientRefScope g_mt_transient_ref_scope{};

inline void flush_main_thread_transient_ref() noexcept {
  g_mt_transient_ref_scope.dropping_object = nullptr;
  if (g_mt_transient_ref_scope.buffered_binding != nullptr) {
    EngineObjectHostSession *session = g_mt_transient_ref_scope.buffered_session;
    GodotTSXObjectRecordV1 record = g_mt_transient_ref_scope.buffered_record;
    g_mt_transient_ref_scope.buffered_binding = nullptr;
    g_mt_transient_ref_scope.buffered_session = nullptr;
    g_mt_transient_ref_scope.buffered_record = nullptr;
    (void)notify_reference(session, record, 1);
  }
}
#if GODOTTSX_ENABLE_TEST_PROBES
std::atomic<uint64_t> shutdown_list_links{0};
std::atomic<uint64_t> shutdown_list_unlinks{0};
std::atomic<uint64_t> create_attach_publications{0};
#endif

// A live session owns its associations through close/detach. Only bindings
// without any Runtime owner need the library's shutdown list. Existing binding
// transitions hold binding->mutex; creation is still private to the engine's
// instance-binding lock.
void link_unowned_binding(PublicBinding *binding) {
  if (binding->listed_for_shutdown || !binding->records.empty()) std::terminate();
  std::lock_guard<PublicFastMutex> lock(binding_list_mutex);
  binding->next = binding_list;
  if (binding_list != nullptr) binding_list->previous = binding;
  binding_list = binding;
  binding->listed_for_shutdown = true;
#if GODOTTSX_ENABLE_TEST_PROBES
  shutdown_list_links.fetch_add(1, std::memory_order_relaxed);
#endif
}

void unlink_unowned_binding(PublicBinding *binding) {
  if (!binding->listed_for_shutdown) return;
  std::lock_guard<PublicFastMutex> lock(binding_list_mutex);
  if (binding->previous != nullptr) binding->previous->next = binding->next;
  else binding_list = binding->next;
  if (binding->next != nullptr) binding->next->previous = binding->previous;
  binding->previous = nullptr;
  binding->next = nullptr;
  binding->listed_for_shutdown = false;
#if GODOTTSX_ENABLE_TEST_PROBES
  shutdown_list_unlinks.fetch_add(1, std::memory_order_relaxed);
#endif
}

void *binding_create(void *, void *object) {
  auto *binding = allocate_public_binding(object);
  if (pending_attach.session != nullptr && pending_attach.object == object &&
      pending_attach.candidate != nullptr) {
    // The engine has not published this binding yet. Complete the original
    // attach transaction here, instead of publishing an empty shell and then
    // reacquiring a second lock to discover and fill it.
    binding->records.push_back({pending_attach.session, pending_attach.candidate});
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
    pending_attach.session->live_bindings.add_void(1, std::memory_order_acq_rel);
#else
    pending_attach.session->live_bindings.fetch_add(1, std::memory_order_acq_rel);
#endif
    pending_attach.published_by_create = true;
#if GODOTTSX_ENABLE_TEST_PROBES
    create_attach_publications.fetch_add(1, std::memory_order_relaxed);
#endif
  } else {
    link_unowned_binding(binding);
  }
  return binding;
}

void binding_free(void *, void *object, void *opaque) {
  auto *binding = static_cast<PublicBinding *>(opaque);
  if (binding == nullptr) return;
  const bool on_mt = is_main_thread();
  if (on_mt && g_mt_transient_ref_scope.buffered_binding != nullptr) {
    flush_main_thread_transient_ref();
  }
  void *cpp_wrapper = nullptr;
  GDExtensionInstanceBindingCallbacks cpp_callbacks{};
  {
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64) && GODOTTSX_HAS_FAST_OS_THREAD_ID
    struct ScopedBindingThreadLock {
      PublicFastMutex &m;
      bool mt;
      _FORCE_INLINE_ ScopedBindingThreadLock(PublicFastMutex &p_m, bool p_mt) noexcept
          : m(p_m), mt(p_mt) { m.lock_for_thread(mt); }
      _FORCE_INLINE_ ~ScopedBindingThreadLock() noexcept { m.unlock_for_thread(mt); }
    } lock(binding->mutex, on_mt);
#else
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
#endif
    if (on_mt) {
      if (binding->cpp_wrapper != nullptr) {
        evict_main_thread_sdk_wrapper_cache(object);
      }
      ++g_mt_scene_tree_remove_epoch;
      if (g_mt_scene_tree_remove_epoch == 0) g_mt_scene_tree_remove_epoch = 1;
    } else {
      g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
    }
    // Original arena callbacks synchronously revoke identity, before any C++
    // wrapper is freed and before this callback returns to native destruction.
    binding->records.for_each([&](const RuntimeAssociation &association) {
      if (on_mt) {
        evict_main_thread_binding_cache(association.session, object);
      }
      notify_free(association.session, object, association.record);
    });
    binding->records.clear();
    cpp_wrapper = binding->cpp_wrapper;
    cpp_callbacks = binding->cpp_callbacks;
    binding->cpp_wrapper = nullptr;
    if (binding->listed_for_shutdown) unlink_unowned_binding(binding);
  }
  if (cpp_wrapper != nullptr && cpp_callbacks.free_callback != nullptr)
    cpp_callbacks.free_callback(binding_library, object, cpp_wrapper);
  recycle_public_binding(binding, on_mt);
}

GDExtensionBool binding_reference(void *, void *opaque, GDExtensionBool referenced) {
  auto *binding = static_cast<PublicBinding *>(opaque);
  if (binding == nullptr) return 1;
  const bool on_mt = is_main_thread();
  const bool is_adopt_drop = on_mt &&
      g_mt_transient_ref_scope.active &&
      g_mt_transient_ref_scope.dropping_object != nullptr &&
      g_mt_transient_ref_scope.dropping_object == binding->object &&
      g_mt_transient_ref_scope.buffered_binding == binding &&
      referenced != 0;
  if (on_mt && g_mt_transient_ref_scope.buffered_binding != nullptr &&
      !is_adopt_drop &&
      (referenced != 0 || g_mt_transient_ref_scope.buffered_binding != binding)) {
    flush_main_thread_transient_ref();
  }
  std::lock_guard<PublicFastMutex> lock(binding->mutex);
  if (on_mt && g_mt_transient_ref_scope.active) {
    if ((referenced == 0 || is_adopt_drop) &&
        g_mt_transient_ref_scope.buffered_binding == binding) {
      EngineObjectHostSession *only_session = nullptr;
      GodotTSXObjectRecordV1 only_record = nullptr;
      if (pending_refcounted_release.session == nullptr && binding->records.size() == 1) {
        binding->records.for_each([&](const RuntimeAssociation &association) {
          only_session = association.session;
          only_record = association.record;
        });
      }
      if (only_session != nullptr &&
          only_session == g_mt_transient_ref_scope.buffered_session &&
          only_record == g_mt_transient_ref_scope.buffered_record) {
        g_mt_transient_ref_scope.buffered_binding = nullptr;
        g_mt_transient_ref_scope.buffered_session = nullptr;
        g_mt_transient_ref_scope.buffered_record = nullptr;
        g_mt_transient_ref_scope.dropping_object = nullptr;
        bool allow = referenced != 0;
        if (binding->cpp_wrapper != nullptr && binding->cpp_callbacks.reference_callback != nullptr) {
          const bool current = binding->cpp_callbacks.reference_callback(
              binding_library, binding->cpp_wrapper, referenced) != 0;
          allow = allow && current;
        }
        return allow ? 1 : 0;
      }
      flush_main_thread_transient_ref();
    } else if (referenced != 0 &&
               g_mt_transient_ref_scope.buffered_binding == nullptr &&
               pending_refcounted_release.session == nullptr &&
               binding->records.size() == 1) {
      EngineObjectHostSession *only_session = nullptr;
      GodotTSXObjectRecordV1 only_record = nullptr;
      binding->records.for_each([&](const RuntimeAssociation &association) {
        only_session = association.session;
        only_record = association.record;
      });
      if (only_session != nullptr &&
          only_session->magic == OBJECT_HOST_SESSION_MAGIC &&
          only_record != nullptr &&
          session_is_on_main_thread(only_session)) {
        g_mt_transient_ref_scope.buffered_binding = binding;
        g_mt_transient_ref_scope.buffered_session = only_session;
        g_mt_transient_ref_scope.buffered_record = only_record;
        bool allow = true;
        if (binding->cpp_wrapper != nullptr && binding->cpp_callbacks.reference_callback != nullptr) {
          const bool current = binding->cpp_callbacks.reference_callback(
              binding_library, binding->cpp_wrapper, referenced) != 0;
          allow = allow && current;
        }
        return allow ? 1 : 0;
      }
    }
  }
  bool allow = true;
  binding->records.for_each([&](const RuntimeAssociation &association) {
    const bool current = notify_reference(association.session, association.record, referenced) != 0;
    allow = allow && current; // Deliberately do not short-circuit callbacks.
  });
  if (binding->cpp_wrapper != nullptr && binding->cpp_callbacks.reference_callback != nullptr) {
    const bool current = binding->cpp_callbacks.reference_callback(
        binding_library, binding->cpp_wrapper, referenced) != 0;
    allow = allow && current;
  }
  return allow ? 1 : 0;
}

const GDExtensionInstanceBindingCallbacks binding_callbacks{
    binding_create, binding_free, binding_reference};

PublicBinding *get_binding(void *object, bool create) {
  return static_cast<PublicBinding *>(original_get_binding(
      object, binding_library, create ? &binding_callbacks : nullptr));
}

GodotTSXObjectRecordV1 lookup_record(EngineObjectHostSession *session, void *object) {
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  const uint32_t tid = current_os_thread_id();
  const bool use_mt_cache = main_os_thread_id != 0 && tid == main_os_thread_id &&
      session != nullptr && session->owner_os_thread_id == main_os_thread_id;
#else
  const bool use_mt_cache = is_main_thread() && session_is_on_main_thread(session);
#endif
  uint64_t observed_epoch = 0;
  size_t cache_idx = 0;
  if (use_mt_cache) {
    observed_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    cache_idx = main_thread_binding_cache_index(session, object);
    if (const MainThreadBindingCacheSlot *slot =
            lookup_main_thread_binding_cache(cache_idx, session, object, observed_epoch)) {
      if (slot->record != nullptr) {
        return slot->record;
      }
    }
  }
  auto *binding = get_binding(object, false);
  if (binding == nullptr) return nullptr;
  GodotTSXObjectRecordV1 found = nullptr;
  uint8_t cached_kind = 0;
  uint64_t cached_id = 0;
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    const auto *association = binding->records.find(session);
    if (association != nullptr) {
      found = association->record;
      cached_kind = binding->cached_static_kind.load(std::memory_order_acquire);
      if (cached_kind != 0) {
        cached_id = binding->cached_object_id.load(std::memory_order_relaxed);
      }
    }
  }
  if (found != nullptr && use_mt_cache &&
      g_binding_unbind_epoch.load(std::memory_order_acquire) == observed_epoch) {
    store_main_thread_binding_cache(
        cache_idx, { session, object, found, observed_epoch, cached_id, cached_kind });
  }
  return found;
}

// These three functions adapt only this DLL's SDK-facing binding view. All
// engine calls still use the actual library token and the public ABI.
void *sdk_get_binding(GDExtensionObjectPtr object, void *token,
    const GDExtensionInstanceBindingCallbacks *callbacks) {
  if (token != binding_library) return original_get_binding(object, token, callbacks);
  if (object == nullptr) return nullptr;
  const bool on_mt = is_main_thread();
  uint64_t observed_epoch = 0;
  size_t cache_idx = 0;
  if (on_mt) {
    observed_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    cache_idx = main_thread_sdk_wrapper_cache_index(object);
    if (void *cached_wrapper =
            lookup_main_thread_sdk_wrapper_cache(cache_idx, object, observed_epoch)) {
      return cached_wrapper;
    }
  }
  auto *binding = get_binding(object, callbacks != nullptr);
  if (binding == nullptr) return nullptr;
  void *wrapper = nullptr;
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    if (binding->cpp_wrapper == nullptr && callbacks != nullptr && callbacks->create_callback != nullptr) {
      binding->cpp_wrapper = callbacks->create_callback(token, object);
      if (binding->cpp_wrapper != nullptr) binding->cpp_callbacks = *callbacks;
    }
    wrapper = binding->cpp_wrapper;
  }
  if (on_mt && wrapper != nullptr) {
    const uint64_t post_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    store_main_thread_sdk_wrapper_cache(cache_idx, object, wrapper, post_epoch);
  }
  return wrapper;
}

void sdk_set_binding(GDExtensionObjectPtr object, void *token, void *wrapper,
    const GDExtensionInstanceBindingCallbacks *callbacks) {
  if (token != binding_library) {
    original_set_binding(object, token, wrapper, callbacks);
    return;
  }
  if (callbacks == nullptr) return;
  auto *binding = get_binding(object, false);
  if (binding == nullptr) {
    binding = static_cast<PublicBinding *>(binding_create(token, object));
    binding->cpp_wrapper = wrapper;
    binding->cpp_callbacks = *callbacks;
    // Preserve the engine's initial slot semantics for extension instances.
    original_set_binding(object, token, binding, &binding_callbacks);
    if (wrapper != nullptr && is_main_thread()) {
      const uint64_t epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
      store_main_thread_sdk_wrapper_cache(
          main_thread_sdk_wrapper_cache_index(object), object, wrapper, epoch);
    }
    return;
  }
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    if (binding->cpp_wrapper != nullptr && binding->cpp_wrapper != wrapper) std::terminate();
    binding->cpp_wrapper = wrapper;
    binding->cpp_callbacks = *callbacks;
  }
  if (wrapper != nullptr && is_main_thread()) {
    const uint64_t epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    store_main_thread_sdk_wrapper_cache(
        main_thread_sdk_wrapper_cache_index(object), object, wrapper, epoch);
  }
}

void sdk_free_binding(GDExtensionObjectPtr object, void *token) {
  if (token != binding_library) {
    original_free_binding(object, token);
    return;
  }
  auto *binding = get_binding(object, false);
  if (binding == nullptr) return;
  void *wrapper = nullptr;
  GDExtensionInstanceBindingCallbacks callbacks{};
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    if (is_main_thread()) {
      evict_main_thread_sdk_wrapper_cache(object);
    } else {
      g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
    }
    wrapper = binding->cpp_wrapper;
    callbacks = binding->cpp_callbacks;
    binding->cpp_wrapper = nullptr;
    binding->cpp_callbacks = {};
  }
  // SDK detach is not native destruction, and must not invalidate other users.
  if (wrapper != nullptr && callbacks.free_callback != nullptr)
    callbacks.free_callback(token, object, wrapper);
}

GDExtensionInterfaceFunctionPtr public_proc(const char *name) {
  if (std::strcmp(name, "object_get_instance_binding") == 0)
    return reinterpret_cast<GDExtensionInterfaceFunctionPtr>(&sdk_get_binding);
  if (std::strcmp(name, "object_set_instance_binding") == 0)
    return reinterpret_cast<GDExtensionInterfaceFunctionPtr>(&sdk_set_binding);
  if (std::strcmp(name, "object_free_instance_binding") == 0)
    return reinterpret_cast<GDExtensionInterfaceFunctionPtr>(&sdk_free_binding);
  return original_proc(name);
}

void *class_tag(const char *name) {
  const StringName cls(name);
  return gdextension_interface::classdb_get_class_tag(cls._native_ptr());
}
std::atomic<void *> g_refcounted_class_tag{nullptr};
std::atomic<void *> g_node_class_tag{nullptr};
bool is_refcounted(void *object) {
  void *tag = g_refcounted_class_tag.load(std::memory_order_relaxed);
  if (tag == nullptr) {
    tag = class_tag("RefCounted");
    g_refcounted_class_tag.store(tag, std::memory_order_release);
  }
  return gdextension_interface::object_cast_to(object, tag) != nullptr;
}
bool is_node(void *object) {
  void *tag = g_node_class_tag.load(std::memory_order_relaxed);
  if (tag == nullptr) {
    tag = class_tag("Node");
    g_node_class_tag.store(tag, std::memory_order_release);
  }
  return gdextension_interface::object_cast_to(object, tag) != nullptr;
}
GDExtensionMethodBindPtr public_method(const char *cls, const char *name, uint32_t hash) {
  const StringName class_name(cls), method_name(name);
  return gdextension_interface::classdb_get_method_bind(
      class_name._native_ptr(), method_name._native_ptr(), hash);
}
std::atomic<GDExtensionMethodBindPtr> g_refcounted_get_count_mb{nullptr};
std::atomic<GDExtensionMethodBindPtr> g_refcounted_ref_mb{nullptr};
#if GODOTTSX_NATIVE_CALL_SPEED
std::atomic<GDExtensionMethodBindPtr> g_refcounted_init_ref_mb{nullptr};
#endif
std::atomic<GDExtensionMethodBindPtr> g_refcounted_unref_mb{nullptr};
std::atomic<GDExtensionMethodBindPtr> g_node_inside_tree_mb{nullptr};
std::atomic<GDExtensionMethodBindPtr> g_node_get_parent_mb{nullptr};
std::atomic<GDExtensionMethodBindPtr> g_node_get_tree_mb{nullptr};
uint32_t reference_count(void *object) {
  auto method = g_refcounted_get_count_mb.load(std::memory_order_relaxed);
  if (method == nullptr) {
    method = public_method("RefCounted", "get_reference_count", 3905245786u);
    g_refcounted_get_count_mb.store(method, std::memory_order_release);
  }
  int64_t result = 0;
  gdextension_interface::object_method_bind_ptrcall(method, object, nullptr, &result);
  return uint32_t(result);
}
bool reference_object(void *object) {
  auto method = g_refcounted_ref_mb.load(std::memory_order_relaxed);
  if (method == nullptr) {
    method = public_method("RefCounted", "reference", 2240911060u);
    g_refcounted_ref_mb.store(method, std::memory_order_release);
  }
  uint8_t result = 0;
  gdextension_interface::object_method_bind_ptrcall(method, object, nullptr, &result);
  return result != 0;
}
#if GODOTTSX_NATIVE_CALL_SPEED
_NO_INLINE_ bool init_refcounted_object(void *object) {
  auto method = g_refcounted_init_ref_mb.load(std::memory_order_relaxed);
  if (method == nullptr) {
    method = public_method("RefCounted", "init_ref", 2240911060u);
    g_refcounted_init_ref_mb.store(method, std::memory_order_release);
  }
  uint8_t result = 0;
  gdextension_interface::object_method_bind_ptrcall(method, object, nullptr, &result);
  return result != 0;
}
#endif
bool unreference_object(void *object) {
  auto method = g_refcounted_unref_mb.load(std::memory_order_relaxed);
  if (method == nullptr) {
    method = public_method("RefCounted", "unreference", 2240911060u);
    g_refcounted_unref_mb.store(method, std::memory_order_release);
  }
  uint8_t result = 0;
  gdextension_interface::object_method_bind_ptrcall(method, object, nullptr, &result);
  return result != 0;
}
GDExtensionMethodBindPtr node_inside_tree_method() {
  auto tree_method = g_node_inside_tree_mb.load(std::memory_order_relaxed);
  if (tree_method == nullptr) {
    tree_method = public_method("Node", "is_inside_tree", 36873697u);
    g_node_inside_tree_mb.store(tree_method, std::memory_order_release);
  }
  return tree_method;
}
bool node_attached(void *object) {
  uint8_t inside = 0;
  gdextension_interface::object_method_bind_ptrcall(node_inside_tree_method(), object, nullptr, &inside);
  if (inside != 0) return true;
  auto parent_method = g_node_get_parent_mb.load(std::memory_order_relaxed);
  if (parent_method == nullptr) {
    parent_method = public_method("Node", "get_parent", 3160264692u);
    g_node_get_parent_mb.store(parent_method, std::memory_order_release);
  }
  void *parent = nullptr;
  gdextension_interface::object_method_bind_ptrcall(parent_method, object, nullptr, &parent);
  return parent != nullptr;
}
bool write_binding_state(void *object, GodotTSXObjectBindingStateV1 *state,
    [[maybe_unused]] bool *deferred_node_ancestry = nullptr) {
  if (object == nullptr || state == nullptr || state->struct_size < sizeof(*state)) return false;
  const uint32_t size = state->struct_size;
  *state = {};
  state->struct_size = size;
  state->object_id = gdextension_interface::object_get_instance_id(object);
  if (is_refcounted(object)) {
    state->flags |= GODOTTSX_OBJECT_BINDING_REFCOUNTED;
    state->reference_count = reference_count(object);
  }
  if (is_node(object)) {
    state->flags |= GODOTTSX_OBJECT_BINDING_NODE;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (deferred_node_ancestry != nullptr &&
        (state->flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) == 0) {
      *deferred_node_ancestry = true;
      return true;
    }
#endif
    if (node_attached(object)) state->flags |= GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
  }
  return true;
}
uint32_t detach(GodotTSXObjectHostSessionV1, GodotTSXEngineObjectV1, GodotTSXObjectRecordV1);

GodotTSXObjectHostSessionV1 open_session(
    void *runtime,
    const GodotTSXObjectHostCallbacksV1 *callbacks) {
  if (runtime == nullptr || callbacks == nullptr ||
      callbacks->struct_size < sizeof(GodotTSXObjectHostCallbacksV1) ||
      callbacks->abi_version != GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION ||
      callbacks->enqueue_native_free == nullptr ||
      callbacks->enqueue_ref_transition == nullptr) {
    return nullptr;
  }
  EngineObjectHostSession *session = new EngineObjectHostSession;
  session_count.fetch_add(1, std::memory_order_acq_rel);
  session->runtime = runtime;
  session->callbacks = *callbacks;
  return session;
}

uint32_t begin_close(GodotTSXObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr) return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (is_main_thread() && g_mt_transient_ref_scope.buffered_binding != nullptr) {
    flush_main_thread_transient_ref();
  }
  g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
  ObjectHostSessionState expected = ObjectHostSessionState::OPEN;
  if (!session->state.compare_exchange_strong(
          expected,
          ObjectHostSessionState::CLOSING,
          std::memory_order_acq_rel,
          std::memory_order_acquire)) {
    return expected == ObjectHostSessionState::CLOSING
        ? GODOTTSX_OBJECT_HOST_OK
        : GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t finish_close(GodotTSXObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr) return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::CLOSING) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_CLOSING;
  }
  if (session->live_bindings.load(std::memory_order_acquire) != 0) {
    return GODOTTSX_OBJECT_HOST_ERROR_LIVE_BINDINGS;
  }
  if (session->callbacks_in_flight.load(std::memory_order_acquire) != 0) {
    return GODOTTSX_OBJECT_HOST_ERROR_CALLBACKS_IN_FLIGHT;
  }
  g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
  session->state.store(ObjectHostSessionState::CLOSED, std::memory_order_release);
  session->callbacks = {};
  session->runtime = nullptr;
  session->magic = 0;
  delete session;
  session_count.fetch_sub(1, std::memory_order_acq_rel);
  return GODOTTSX_OBJECT_HOST_OK;
}

GodotTSXEngineObjectV1 construct_via_variant(const StringName &class_name) {
  // The public ClassDB method executes full engine postinitialization. Extract
  // the raw Object without making a godot-cpp wrapper or duplicating init_ref.
  Variant result = ClassDBSingleton::get_singleton()->instantiate(class_name);
  if (result.get_type() != Variant::OBJECT) return nullptr;
  void *object = nullptr;
  gdextension_interface::get_variant_to_type_constructor(GDEXTENSION_VARIANT_TYPE_OBJECT)(
      &object, result._native_ptr());
  if (object != nullptr && is_refcounted(object) && !reference_object(object))
    return nullptr;
  // A Ref Variant owns one reference. reference_object transfers another to the
  // caller; destruction of result balances the temporary before binding publish.
  return object;
}

#if GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_V8_PUBLIC_TARGET
GodotTSXEngineObjectV1 construct_native_core_non_ref(const StringName &class_name) {
  return original_classdb_construct_object(class_name._native_ptr());
}
#endif

GodotTSXEngineObjectV1 construct_native(const StringName &class_name) {
  // Match GodotJS's direct ClassDB construction and normalize the initial Ref.
  void *object = original_classdb_construct_object(class_name._native_ptr());
  if (object != nullptr && is_refcounted(object) &&
      !init_refcounted_object(object)) {
    gdextension_interface::object_destroy(object);
    return nullptr;
  }
  return object;
}

GodotTSXEngineObjectV1 construct_with_editor_hint(const StringName &class_name) {
  Engine *engine = Engine::get_singleton();
  if (engine != nullptr && engine->is_editor_hint()) {
    return construct_via_variant(class_name);
  }
  return construct_native(class_name);
}

EngineObjectClassHandle::Constructor bind_public_constructor() {
  if (original_classdb_construct_object == nullptr) return construct_via_variant;
  const auto &version = gdextension_interface::godot_version;
  if (version.major != 4 || version.minor != 6 || version.patch != 2)
    return construct_with_editor_hint;

  const StringName os_name("OS");
  void *os = gdextension_interface::global_get_singleton(os_name._native_ptr());
  const auto has_feature = public_method("OS", "has_feature", 3927539163u);
  if (os == nullptr || has_feature == nullptr) return construct_with_editor_hint;
  const auto query_feature = [&](const char *name, uint8_t fallback) {
    const String feature(name);
    const void *arguments[] = {feature._native_ptr()};
    gdextension_interface::object_method_bind_ptrcall(has_feature, os, arguments, &fallback);
    return fallback != 0;
  };
  // Godot 4.6.2 reports editor unconditionally in tools builds. A custom
  // template tag cannot override it. Non-tools builds have a constant false
  // editor hint, so the direct recipe keeps the same construction semantics.
  return query_feature("template", 0) && !query_feature("editor", 1)
      ? construct_native : construct_with_editor_hint;
}
#endif

GodotTSXEngineClassV1 resolve_class(const char *class_name) {
  if (!is_main_thread() || class_name == nullptr ||
      class_name[0] == '\0') return nullptr;
  const StringName name(class_name);
  auto *db = ClassDBSingleton::get_singleton();
  if (!db->class_exists(name) || !db->can_instantiate(name)) return nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  static const auto constructor = bind_public_constructor();
#endif
  std::lock_guard<std::mutex> lock(class_handle_mutex);
  auto existing = class_handles.find(class_name);
  if (existing != class_handles.end()) return existing->second.get();
  auto created = std::make_unique<EngineObjectClassHandle>();
  created->class_name = name;
#if GODOTTSX_NATIVE_CALL_SPEED
  created->constructor = constructor;
#if GODOTTSX_V8_PUBLIC_TARGET
  // Template raw construction calls the native factory of an instantiable
  // ClassDB entry. Core entries survive extension and script reloads, and
  // the Node and plain Object branches are disjoint from RefCounted in
  // Godot's class hierarchy. Record the classification in data rather than
  // distinct identical-body function pointers because MSVC /OPT:ICF folds
  // identical COMDATs to the same address.
  if (constructor == construct_native &&
      db->class_get_api_type(name) == ClassDBSingleton::API_CORE) {
    const StringName node_name("Node");
    if (name == node_name || db->is_parent_class(name, node_name)) {
      created->constructor = construct_native_core_non_ref;
      created->core_kind = CoreConstructKind::CORE_NODE;
    } else {
      const StringName ref_name("RefCounted");
      if (name != ref_name && !db->is_parent_class(name, ref_name)) {
        created->constructor = construct_native_core_non_ref;
        created->core_kind = CoreConstructKind::CORE_PLAIN_OBJECT;
      }
    }
  }
#endif
#endif
  const auto *result = created.get();
  class_handles.emplace(class_name, std::move(created));
  return result;
}

GodotTSXEngineObjectV1 construct(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineClassV1 class_handle) {
  auto *session = validated_session(opaque);
  if (session == nullptr || class_handle == nullptr || !is_owner_thread(session) ||
      session->state.load(std::memory_order_acquire) != ObjectHostSessionState::OPEN)
    return nullptr;
  const auto *resolved = static_cast<const EngineObjectClassHandle *>(class_handle);
#if GODOTTSX_NATIVE_CALL_SPEED
  return resolved->constructor(resolved->class_name);
#else
  return construct_via_variant(resolved->class_name);
#endif
}

enum class InitialBindingState {
  INSPECT,
  FRESH_NON_REF_NODE,
  CORE_NODE_WITH_DEFERRED_ANCESTRY,
  CORE_PLAIN_OBJECT,
  BORROWED_NON_REF_NODE,
  BORROWED_NON_REF_OBJECT,
};

uint32_t attach_with_state(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate, GodotTSXObjectRecordV1 *actual,
    GodotTSXObjectBindingStateV1 *state, bool *deferred_node_ancestry,
    InitialBindingState initial_state) {
  auto *session = validated_session(opaque);
  if (session == nullptr || object == nullptr || candidate == nullptr ||
      actual == nullptr || state == nullptr ||
      state->struct_size < sizeof(GodotTSXObjectBindingStateV1))
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  *actual = nullptr;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) != ObjectHostSessionState::OPEN)
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  if (pending_attach.session != nullptr) return GODOTTSX_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  pending_attach = {session, object, candidate};
  auto *binding = get_binding(object, true);
  bool created = pending_attach.published_by_create;
  pending_attach = {};
  if (binding == nullptr) return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  if (created) {
    *actual = candidate;
  } else {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    const auto *association = binding->records.find(session);
    if (association != nullptr) *actual = association->record;
    if (*actual == nullptr) {
      binding->records.push_back({session, candidate});
      if (binding->listed_for_shutdown) unlink_unowned_binding(binding);
#if GODOTTSX_NATIVE_CALL_SPEED && defined(_WIN32) && defined(_M_X64)
      session->live_bindings.add_void(1, std::memory_order_acq_rel);
#else
      session->live_bindings.fetch_add(1, std::memory_order_acq_rel);
#endif
      *actual = candidate;
      created = true;
    }
  }
  if (initial_state == InitialBindingState::FRESH_NON_REF_NODE && !created) {
    *actual = nullptr;
    return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  bool state_written = false;
  if (initial_state == InitialBindingState::FRESH_NON_REF_NODE ||
      (initial_state == InitialBindingState::CORE_NODE_WITH_DEFERRED_ANCESTRY && created) ||
      (initial_state == InitialBindingState::CORE_PLAIN_OBJECT && created) ||
      (initial_state == InitialBindingState::BORROWED_NON_REF_NODE && created) ||
      (initial_state == InitialBindingState::BORROWED_NON_REF_OBJECT && created)) {
    const uint32_t size = state->struct_size;
    *state = {};
    state->struct_size = size;
    state->object_id = gdextension_interface::object_get_instance_id(object);
    state->flags = (initial_state == InitialBindingState::BORROWED_NON_REF_OBJECT ||
                    initial_state == InitialBindingState::CORE_PLAIN_OBJECT)
        ? 0
        : GODOTTSX_OBJECT_BINDING_NODE;
    state->reference_count = 0;
    if (deferred_node_ancestry != nullptr &&
        initial_state != InitialBindingState::CORE_PLAIN_OBJECT) {
      *deferred_node_ancestry = true;
    }
    state_written = true;
  } else {
    state_written = write_binding_state(object, state, deferred_node_ancestry);
  }
  if (!state_written) {
    if (created) {
      const auto result = detach(opaque, object, candidate);
      if (result != GODOTTSX_OBJECT_HOST_OK) return result;
    }
    *actual = nullptr;
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  uint8_t static_kind = binding->cached_static_kind.load(std::memory_order_relaxed);
  if (static_kind == 0) {
    binding->cached_object_id.store(state->object_id, std::memory_order_relaxed);
    static_kind = (state->flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0
        ? 2u
        : ((state->flags & GODOTTSX_OBJECT_BINDING_NODE) != 0 ? 3u : 1u);
    binding->cached_static_kind.store(static_kind, std::memory_order_release);
  }
  if (created && session_is_on_main_thread(session)) {
    const uint64_t epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    store_main_thread_binding_cache(
        main_thread_binding_cache_index(session, object),
        { session, object, candidate, epoch, state->object_id, static_kind });
  }
  return created ? GODOTTSX_OBJECT_HOST_ATTACH_CREATED : GODOTTSX_OBJECT_HOST_ATTACH_EXISTING;
}

uint32_t attach(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate, GodotTSXObjectRecordV1 *actual,
    GodotTSXObjectBindingStateV1 *state) {
  return attach_with_state(opaque, object, candidate, actual, state,
      nullptr, InitialBindingState::INSPECT);
}

GodotTSXObjectRecordV1 lookup(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr ||
      !is_owner_thread(session) || !accepts_existing_binding(session)) {
    return nullptr;
  }
  return lookup_record(session, object);
}

uint32_t detach(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 expected) {
  auto *session = validated_session(opaque);
  if (session == nullptr || object == nullptr || expected == nullptr)
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  if (pending_detach.session != nullptr) return GODOTTSX_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  if (is_main_thread() && g_mt_transient_ref_scope.buffered_binding != nullptr) {
    flush_main_thread_transient_ref();
  }
  auto *binding = get_binding(object, false);
  if (binding == nullptr) return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  std::lock_guard<PublicFastMutex> lock(binding->mutex);
  if (auto *it = binding->records.find(session)) {
    if (it->record != expected) return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    if (is_main_thread()) {
      evict_main_thread_binding_cache(session, object);
    } else {
      g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
    }
    // Remove the association before publishing live=0. Future reference
    // callbacks cannot reacquire a session after finish_close can destroy it.
    binding->records.erase(it);
    if (binding->records.empty()) link_unowned_binding(binding);
    pending_detach = {session, object, expected, false};
    notify_free(session, object, expected);
    const bool observed = pending_detach.callback_observed;
    pending_detach = {};
    return observed ? GODOTTSX_OBJECT_HOST_OK : GODOTTSX_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING;
  }
  return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
}

uint32_t abort_constructed(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected_or_null) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::OPEN) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  void *ref_counted = is_refcounted(object) ? object : nullptr;
  if (ref_counted != nullptr && reference_count(ref_counted) > 1) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES;
  }

  void *binding = lookup_record(session, object);
  if (binding != nullptr) {
    if (expected_or_null == nullptr || binding != expected_or_null) {
      return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    const uint32_t detach_result = detach(
        opaque,
        opaque_object,
        expected_or_null);
    if (detach_result != GODOTTSX_OBJECT_HOST_OK) return detach_result;
  } else if (expected_or_null != nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }

  if (ref_counted != nullptr) {
    const uint32_t current_reference_count = reference_count(ref_counted);
    if (current_reference_count == 1 && !unreference_object(ref_counted)) {
      return GODOTTSX_OBJECT_HOST_ERROR_CONSTRUCTION_ABORT_REJECTED;
    }
    gdextension_interface::object_destroy(ref_counted);
    return GODOTTSX_OBJECT_HOST_OK;
  }

  gdextension_interface::object_destroy(object);
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t construct_attached_with_state(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineClassV1 class_handle,
    GodotTSXObjectRecordV1 candidate,
    GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *binding_state,
    bool *deferred_node_ancestry,
    InitialBindingState initial_state) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr || class_handle == nullptr || candidate == nullptr ||
      out_object == nullptr || binding_state == nullptr ||
      binding_state->struct_size < sizeof(GodotTSXObjectBindingStateV1)) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *out_object = nullptr;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::OPEN) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  bool *const deferred_on_main_thread =
      deferred_node_ancestry != nullptr && session_is_on_main_thread(session)
      ? deferred_node_ancestry : nullptr;

#if GODOTTSX_NATIVE_CALL_SPEED
  // The same session is already admitted. Native construction can reenter,
  // so attach_with_state still performs its admission after the call.
  const auto *resolved = static_cast<const EngineObjectClassHandle *>(class_handle);
#if GODOTTSX_V8_PUBLIC_TARGET
  // The factory selection certifies type only. The journal must observe the
  // actual tree state, including changes made during postinitialization.
  if (deferred_on_main_thread != nullptr &&
      resolved->core_kind == CoreConstructKind::CORE_NODE) {
    initial_state = InitialBindingState::CORE_NODE_WITH_DEFERRED_ANCESTRY;
  } else if (initial_state == InitialBindingState::INSPECT &&
             resolved->core_kind == CoreConstructKind::CORE_PLAIN_OBJECT) {
    initial_state = InitialBindingState::CORE_PLAIN_OBJECT;
  }
#endif
  void *object = resolved->constructor(resolved->class_name);
#else
  void *object = construct(opaque, class_handle);
#endif
  if (object == nullptr) return GODOTTSX_OBJECT_HOST_ERROR_CONSTRUCT_FAILED;

  // A RefCounted constructor already transferred exactly one retain.

  GodotTSXObjectRecordV1 actual = nullptr;
  const uint32_t attach_result = attach_with_state(
      opaque,
      object,
      candidate,
      &actual,
      binding_state,
      deferred_on_main_thread,
      initial_state);
  if (attach_result != GODOTTSX_OBJECT_HOST_ATTACH_CREATED ||
      actual != candidate) {
    const GodotTSXObjectRecordV1 rollback_expected =
        actual != nullptr ? actual : nullptr;
    const uint32_t rollback_result = abort_constructed(
        opaque,
        object,
        rollback_expected);
    return rollback_result == GODOTTSX_OBJECT_HOST_OK
        ? (attach_result == GODOTTSX_OBJECT_HOST_ATTACH_EXISTING
              ? GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH
              : attach_result)
        : rollback_result;
  }

  *out_object = object;
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t construct_attached(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineClassV1 class_handle,
    GodotTSXObjectRecordV1 candidate, GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *state) {
  return construct_attached_with_state(opaque, class_handle, candidate,
      out_object, state, nullptr, InitialBindingState::INSPECT);
}

uint32_t destroy(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected,
    uint32_t ownership_mode) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  auto *binding = get_binding(object, false);
  if (binding == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  uint8_t cached_kind = 0;
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    const auto *association = binding->records.find(session);
    if (association == nullptr || association->record != expected) {
      return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    cached_kind = binding->cached_static_kind.load(std::memory_order_acquire);
  }
  const bool explicit_destroy =
      ownership_mode == GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT;
  if (ownership_mode == GODOTTSX_OBJECT_OWNERSHIP_ENGINE) {
    return GODOTTSX_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED;
  }
  const bool object_is_refcounted = cached_kind != 0 ? (cached_kind == 2u) : is_refcounted(object);
  if (object_is_refcounted ||
      ownership_mode == GODOTTSX_OBJECT_OWNERSHIP_REFCOUNTED) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (ownership_mode != GODOTTSX_OBJECT_OWNERSHIP_JS && !explicit_destroy) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  const bool object_is_node = cached_kind != 0 ? (cached_kind == 3u) : is_node(object);
  if (!explicit_destroy && object_is_node && node_attached(object)) {
    return GODOTTSX_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED;
  }
  gdextension_interface::object_destroy(object);
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t release_refcounted(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (lookup_record(session, object) != expected) {
    return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  void *ref_counted = is_refcounted(object) ? object : nullptr;
  if (ref_counted == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (reference_count(ref_counted) != 1) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES;
  }
  if (pending_refcounted_release.session != nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  }
  if (is_main_thread() && g_mt_transient_ref_scope.buffered_binding != nullptr) {
    flush_main_thread_transient_ref();
  }
  pending_refcounted_release = {session, object, expected, false};
  const bool should_delete = unreference_object(ref_counted);
  const bool callback_observed =
      pending_refcounted_release.callback_observed;
  pending_refcounted_release = {};
  if (!callback_observed) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_CALLBACK_MISSING;
  }
  if (!should_delete) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED;
  }
  gdextension_interface::object_destroy(ref_counted);
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t release_retained_refcounted(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected_or_null,
    uint8_t *out_native_destroyed) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr || out_native_destroyed == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *out_native_destroyed = 0;
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  void *ref_counted = is_refcounted(object) ? object : nullptr;
  if (ref_counted == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (reference_count(ref_counted) == 0) {
    return GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED;
  }

  void *binding = lookup_record(session, object);
  if (expected_or_null == nullptr) {
    if (binding != nullptr) {
      return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
  } else {
    if (binding != expected_or_null) {
      return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    const uint32_t detach_result = detach(
        opaque,
        opaque_object,
        expected_or_null);
    if (detach_result != GODOTTSX_OBJECT_HOST_OK) return detach_result;
  }

  if (is_main_thread() && g_mt_transient_ref_scope.buffered_binding != nullptr) {
    flush_main_thread_transient_ref();
  }
  if (unreference_object(ref_counted)) {
    gdextension_interface::object_destroy(ref_counted);
    *out_native_destroyed = 1;
  }
  return GODOTTSX_OBJECT_HOST_OK;
}

uint32_t query_binding_state(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected,
    GodotTSXObjectBindingStateV1 *binding_state) {
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr || expected == nullptr ||
      binding_state == nullptr ||
      binding_state->struct_size < sizeof(GodotTSXObjectBindingStateV1)) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  const uint32_t cur_tid = current_os_thread_id();
  if (session->owner_os_thread_id != cur_tid) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  const bool use_mt_cache = main_os_thread_id != 0 && cur_tid == main_os_thread_id;
#else
  if (!is_owner_thread(session)) return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  const bool use_mt_cache = is_main_thread() && session_is_on_main_thread(session);
#endif
  uint64_t observed_epoch = 0;
  size_t cache_idx = 0;
  if (use_mt_cache) {
    if (g_mt_transient_ref_scope.buffered_binding != nullptr) {
      flush_main_thread_transient_ref();
    }
    observed_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    cache_idx = main_thread_binding_cache_index(session, object);
    if (const MainThreadBindingCacheSlot *slot =
            lookup_main_thread_binding_cache(cache_idx, session, object, observed_epoch)) {
      if (slot->record == expected && slot->static_kind != 0) {
        const uint32_t size = binding_state->struct_size;
        *binding_state = {};
        binding_state->struct_size = size;
        binding_state->object_id = slot->object_id;
        if (slot->static_kind == 2u) {
          binding_state->flags = GODOTTSX_OBJECT_BINDING_REFCOUNTED;
          binding_state->reference_count = reference_count(object);
        } else if (slot->static_kind == 3u) {
          binding_state->flags = GODOTTSX_OBJECT_BINDING_NODE |
              (node_attached(object) ? GODOTTSX_OBJECT_BINDING_NODE_ATTACHED : 0u);
        }
        return GODOTTSX_OBJECT_HOST_OK;
      }
    }
  }
  auto *binding = get_binding(object, false);
  if (binding == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  uint8_t cached_kind = 0;
  uint64_t cached_id = 0;
  {
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    const auto *association = binding->records.find(session);
    if (association == nullptr || association->record != expected) {
      return GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    cached_kind = binding->cached_static_kind.load(std::memory_order_acquire);
    if (cached_kind != 0) {
      cached_id = binding->cached_object_id.load(std::memory_order_relaxed);
    }
  }
  if (cached_kind != 0) {
    if (use_mt_cache &&
        g_binding_unbind_epoch.load(std::memory_order_acquire) == observed_epoch) {
      store_main_thread_binding_cache(
          cache_idx, { session, object, expected, observed_epoch, cached_id, cached_kind });
    }
    const uint32_t size = binding_state->struct_size;
    *binding_state = {};
    binding_state->struct_size = size;
    binding_state->object_id = cached_id;
    if (cached_kind == 2u) {
      binding_state->flags = GODOTTSX_OBJECT_BINDING_REFCOUNTED;
      binding_state->reference_count = reference_count(object);
    } else if (cached_kind == 3u) {
      binding_state->flags = GODOTTSX_OBJECT_BINDING_NODE |
          (node_attached(object) ? GODOTTSX_OBJECT_BINDING_NODE_ATTACHED : 0u);
    }
    return GODOTTSX_OBJECT_HOST_OK;
  }
  if (!write_binding_state(object, binding_state)) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  binding->cached_object_id.store(binding_state->object_id, std::memory_order_relaxed);
  const uint8_t kind = (binding_state->flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0
      ? 2u
      : ((binding_state->flags & GODOTTSX_OBJECT_BINDING_NODE) != 0 ? 3u : 1u);
  binding->cached_static_kind.store(kind, std::memory_order_release);
  if (use_mt_cache &&
      g_binding_unbind_epoch.load(std::memory_order_acquire) == observed_epoch) {
    store_main_thread_binding_cache(
        cache_idx, { session, object, expected, observed_epoch, binding_state->object_id, kind });
  }
  return GODOTTSX_OBJECT_HOST_OK;
}

uint64_t live_binding_count(GodotTSXObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  return session == nullptr
      ? 0
      : session->live_bindings.load(std::memory_order_acquire);
}

uint64_t callback_in_flight_count(GodotTSXObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  return session == nullptr
      ? 0
      : session->callbacks_in_flight.load(std::memory_order_acquire);
}

const GodotTSXObjectHostV1 *public_object_api_impl() {
  static const GodotTSXObjectHostV1 host = {
      uint32_t(sizeof(GodotTSXObjectHostV1)),
      GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION,
      GODOTTSX_OBJECT_HOST_CAPABILITY_SESSION |
          GODOTTSX_OBJECT_HOST_CAPABILITY_ATTACH_LOOKUP_DETACH |
          GODOTTSX_OBJECT_HOST_CAPABILITY_NATIVE_FREE_CALLBACK |
          GODOTTSX_OBJECT_HOST_CAPABILITY_REF_TRANSITION_CALLBACK |
          GODOTTSX_OBJECT_HOST_CAPABILITY_CLASS_CONSTRUCT |
          GODOTTSX_OBJECT_HOST_CAPABILITY_JS_OWNED_DESTROY |
          GODOTTSX_OBJECT_HOST_CAPABILITY_CALLBACK_BARRIER |
          GODOTTSX_OBJECT_HOST_CAPABILITY_OWNER_THREAD |
          GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE |
          GODOTTSX_OBJECT_HOST_CAPABILITY_DETACH_SUPPRESSION |
          GODOTTSX_OBJECT_HOST_CAPABILITY_REFCOUNTED_RELEASE |
          GODOTTSX_OBJECT_HOST_CAPABILITY_BINDING_STATE_QUERY |
          GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT |
          GODOTTSX_OBJECT_HOST_CAPABILITY_RETAINED_REFCOUNTED_RELEASE |
          GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCT_ATTACHED |
          GODOTTSX_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY,
      GODOTTSX_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT,
      gdextension_interface::godot_version.major,
      gdextension_interface::godot_version.minor,
      gdextension_interface::godot_version.patch,
      0,
      open_session,
      begin_close,
      finish_close,
      resolve_class,
      construct,
      abort_constructed,
      attach,
      lookup,
      detach,
      destroy,
      release_refcounted,
      release_retained_refcounted,
      query_binding_state,
      live_binding_count,
      callback_in_flight_count,
      construct_attached,
  };
  return &host;
}

} // namespace pub_obj_detail

const GodotTSXObjectHostV1 *godottsx_public_object_api() {
  return public_object_api_impl();
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool godottsx_public_destroy_admitted_node(
    GodotTSXObjectHostSessionV1 opaque, GodotTSXEngineObjectV1 object) {
  auto *session = validated_session(opaque);
  if (object == nullptr || !is_owner_thread(session) ||
      !session_is_on_main_thread(session) || !accepts_existing_binding(session)) {
    return false;
  }
  gdextension_interface::object_destroy(object);
  return true;
}

uint32_t godottsx_public_construct_attached_for_journal(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineClassV1 engine_class,
    GodotTSXObjectRecordV1 candidate, GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *state, bool &ancestry_deferred) {
  ancestry_deferred = false;
  return construct_attached_with_state(session, engine_class, candidate,
      out_object, state, &ancestry_deferred, InitialBindingState::INSPECT);
}

uint32_t godottsx_public_construct_attached_fresh_non_ref_node(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineClassV1 engine_class,
    GodotTSXObjectRecordV1 candidate, GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *state) {
  // The caller proves the strong non-Ref Node contract. Keep the same
  // construct, association and rollback transaction, changing only the
  // initial state observation after the new object is returned.
  return construct_attached_with_state(session, engine_class, candidate,
      out_object, state, nullptr, InitialBindingState::FRESH_NON_REF_NODE);
}

bool godottsx_public_attach_fresh_non_ref_node(
    GodotTSXObjectHostSessionV1 session,
    GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate,
    GodotTSXObjectBindingStateV1 *state) {
  if (object == nullptr || candidate == nullptr || state == nullptr) return false;
  GodotTSXObjectRecordV1 actual = nullptr;
  const uint32_t result = attach_with_state(
      session, object, candidate, &actual, state, nullptr, InitialBindingState::FRESH_NON_REF_NODE);
  return result == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && actual == candidate;
}

uint32_t godottsx_public_attach_borrowed_non_ref_object(
    GodotTSXObjectHostSessionV1 session,
    GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate,
    GodotTSXObjectRecordV1 *actual,
    GodotTSXObjectBindingStateV1 *state,
    bool known_node) {
  return attach_with_state(
      session,
      object,
      candidate,
      actual,
      state,
      nullptr,
      known_node
          ? InitialBindingState::BORROWED_NON_REF_NODE
          : InitialBindingState::BORROWED_NON_REF_OBJECT);
}

bool godottsx_public_object_get_class_name(
    GodotTSXEngineObjectV1 object,
    GDExtensionUninitializedStringNamePtr r_class_name) {
  if (object == nullptr || r_class_name == nullptr ||
      binding_library == nullptr ||
      gdextension_interface::object_get_class_name == nullptr) {
    return false;
  }
  return gdextension_interface::object_get_class_name(
      object, binding_library, r_class_name) != 0;
}

bool godottsx_public_query_node_attached(
    GodotTSXEngineObjectV1 object, bool *out_attached) {
  if (object == nullptr || out_attached == nullptr) return false;
  *out_attached = node_attached(object);
  return true;
}

uint32_t godottsx_public_query_admitted_node_attached(
    GodotTSXObjectHostSessionV1 opaque,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected,
    bool *out_attached) {
  if (out_attached == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  EngineObjectHostSession *session = validated_session(opaque);
  void *object = opaque_object;
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  const uint32_t cur_tid = current_os_thread_id();
  if (session->owner_os_thread_id != cur_tid) {
    return GODOTTSX_OBJECT_HOST_ERROR_WRONG_THREAD;
  }
  if (!accepts_existing_binding(session)) {
    return GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (main_os_thread_id != 0 && cur_tid == main_os_thread_id) {
    const uint64_t observed_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
    const size_t cache_idx = main_thread_binding_cache_index(session, object);
    if (const MainThreadBindingCacheSlot *slot =
            lookup_main_thread_binding_cache(cache_idx, session, object, observed_epoch)) {
      if (slot->record == expected && slot->static_kind == 3u) {
        *out_attached = node_attached(object);
        return GODOTTSX_OBJECT_HOST_OK;
      }
    }
  }
#endif
  GodotTSXObjectBindingStateV1 state{uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint32_t result = query_binding_state(opaque, opaque_object, expected, &state);
  if (result != GODOTTSX_OBJECT_HOST_OK ||
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE) == 0) {
    return result != GODOTTSX_OBJECT_HOST_OK
        ? result
        : GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  *out_attached = (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
  return GODOTTSX_OBJECT_HOST_OK;
}

bool godottsx_public_begin_main_thread_node_safepoint(
    GodotTSXObjectHostSessionV1 opaque,
    uint64_t &out_epoch) {
  out_epoch = 0;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr || main_os_thread_id == 0) {
    return false;
  }
  const uint32_t cur_tid = current_os_thread_id();
  if (cur_tid != main_os_thread_id || session->owner_os_thread_id != cur_tid ||
      !accepts_existing_binding(session)) {
    return false;
  }
  out_epoch = g_binding_unbind_epoch.load(std::memory_order_acquire);
  return true;
#else
  (void)opaque;
  return false;
#endif
}

uint32_t godottsx_public_query_admitted_node_attached_fast_mt(
    GodotTSXObjectHostSessionV1 opaque,
    uint64_t observed_epoch,
    GodotTSXEngineObjectV1 opaque_object,
    GodotTSXObjectRecordV1 expected,
    bool *out_attached) {
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  auto *session = static_cast<EngineObjectHostSession *>(opaque);
  void *object = opaque_object;
  if (session != nullptr && object != nullptr && expected != nullptr && out_attached != nullptr) {
    const size_t cache_idx = main_thread_binding_cache_index(session, object);
    if (const MainThreadBindingCacheSlot *slot =
            lookup_main_thread_binding_cache(cache_idx, session, object, observed_epoch)) {
      if (slot->record == expected && slot->static_kind == 3u) {
        if (auto tree_method = g_node_inside_tree_mb.load(std::memory_order_relaxed)) {
          uint8_t inside = 0;
          gdextension_interface::object_method_bind_ptrcall(tree_method, object, nullptr, &inside);
          if (inside != 0) {
            *out_attached = true;
            return GODOTTSX_OBJECT_HOST_OK;
          }
          if (auto parent_method = g_node_get_parent_mb.load(std::memory_order_relaxed)) {
            void *parent = nullptr;
            gdextension_interface::object_method_bind_ptrcall(parent_method, object, nullptr, &parent);
            *out_attached = (parent != nullptr);
            return GODOTTSX_OBJECT_HOST_OK;
          }
        }
        *out_attached = node_attached(object);
        return GODOTTSX_OBJECT_HOST_OK;
      }
    }
  }
#else
  (void)observed_epoch;
#endif
  return godottsx_public_query_admitted_node_attached(opaque, opaque_object, expected, out_attached);
}

uint32_t godottsx_public_verify_admitted_nodes_unchanged_batch_mt(
    GodotTSXObjectHostSessionV1 opaque,
    uint64_t observed_epoch,
    const GodotTSXMainThreadNodeVerifyEntryV1 *entries,
    uint32_t count,
    bool *out_mismatch_known,
    bool *out_mismatch_attached,
    void **out_watched_scene_tree,
    uint64_t *out_watched_remove_epoch) {
  if (out_mismatch_known != nullptr) *out_mismatch_known = false;
  if (out_watched_scene_tree != nullptr) *out_watched_scene_tree = nullptr;
  if (out_watched_remove_epoch != nullptr) *out_watched_remove_epoch = 0;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  auto *session = static_cast<EngineObjectHostSession *>(opaque);
  auto tree_method = node_inside_tree_method();
  if (session == nullptr || entries == nullptr || tree_method == nullptr ||
      g_binding_unbind_epoch.load(std::memory_order_acquire) != observed_epoch) {
    return 0;
  }
  void *candidate_tree =
      (out_watched_scene_tree != nullptr)
          ? g_mt_watched_scene_tree
          : nullptr;
  const bool was_tree_connected = g_mt_watched_scene_tree_all_connected;
  const uint64_t candidate_remove_epoch = g_mt_scene_tree_remove_epoch;
  GDExtensionMethodBindPtr get_tree_method = nullptr;
  if (candidate_tree != nullptr) {
    get_tree_method = g_node_get_tree_mb.load(std::memory_order_relaxed);
    if (get_tree_method == nullptr) {
      get_tree_method = public_method("Node", "get_tree", 2958820483u);
      g_node_get_tree_mb.store(get_tree_method, std::memory_order_release);
    }
    if (get_tree_method == nullptr) {
      candidate_tree = nullptr;
    }
  }
  GDExtensionMethodBindPtr parent_method = nullptr;
  bool parent_method_loaded = false;
  for (uint32_t i = 0; i < count; ++i) {
    void *object = entries[i].object;
    if (entries[i].preverified != 0) {
      if (object == nullptr || entries[i].expected_record == nullptr) {
        return i;
      }
      uint8_t inside = 0;
      gdextension_interface::object_method_bind_ptrcall(tree_method, object, nullptr, &inside);
      if (inside != 0) {
        if (entries[i].expected_attached != 0) {
          if (candidate_tree != nullptr) {
            void *node_tree = nullptr;
            gdextension_interface::object_method_bind_ptrcall(get_tree_method, object, nullptr, &node_tree);
            if (node_tree != candidate_tree) candidate_tree = nullptr;
          }
          continue;
        }
        if (out_mismatch_known != nullptr) *out_mismatch_known = true;
        if (out_mismatch_attached != nullptr) *out_mismatch_attached = true;
        return i;
      }
    } else {
      GodotTSXObjectRecordV1 expected = entries[i].expected_record;
      if (object == nullptr || expected == nullptr) {
        return i;
      }
      const size_t cache_idx = main_thread_binding_cache_index(session, object);
      const MainThreadBindingCacheSlot *slot =
          lookup_main_thread_binding_cache(cache_idx, session, object, observed_epoch);
      if (slot == nullptr || slot->record != expected || slot->static_kind != 3u) {
        return i;
      }
      uint8_t inside = 0;
      gdextension_interface::object_method_bind_ptrcall(tree_method, object, nullptr, &inside);
      if (inside != 0) {
        if (entries[i].expected_attached != 0) {
          if (candidate_tree != nullptr) {
            void *node_tree = nullptr;
            gdextension_interface::object_method_bind_ptrcall(get_tree_method, object, nullptr, &node_tree);
            if (node_tree != candidate_tree) candidate_tree = nullptr;
          }
          continue;
        }
        if (out_mismatch_known != nullptr) *out_mismatch_known = true;
        if (out_mismatch_attached != nullptr) *out_mismatch_attached = true;
        return i;
      }
    }
    candidate_tree = nullptr;
    if (!parent_method_loaded) {
      parent_method = g_node_get_parent_mb.load(std::memory_order_relaxed);
      parent_method_loaded = true;
    }
    if (parent_method == nullptr) {
      return i;
    }
    void *parent = nullptr;
    gdextension_interface::object_method_bind_ptrcall(parent_method, object, nullptr, &parent);
    const bool attached = (parent != nullptr);
    if (attached != (entries[i].expected_attached != 0)) {
      if (out_mismatch_known != nullptr) *out_mismatch_known = true;
      if (out_mismatch_attached != nullptr) *out_mismatch_attached = attached;
      return i;
    }
  }
  if (candidate_tree != nullptr && out_watched_scene_tree != nullptr &&
      g_mt_watched_scene_tree == candidate_tree &&
      g_binding_unbind_epoch.load(std::memory_order_acquire) == observed_epoch) {
    if (!was_tree_connected || !g_mt_watched_scene_tree_all_connected) {
      if (ensure_mt_watched_scene_tree_connected() &&
          g_mt_watched_scene_tree == candidate_tree &&
          g_binding_unbind_epoch.load(std::memory_order_acquire) == observed_epoch) {
        *out_watched_scene_tree = candidate_tree;
        if (out_watched_remove_epoch != nullptr) {
          *out_watched_remove_epoch = g_mt_scene_tree_remove_epoch;
        }
      }
    } else if (g_mt_scene_tree_remove_epoch == candidate_remove_epoch) {
      *out_watched_scene_tree = candidate_tree;
      if (out_watched_remove_epoch != nullptr) {
        *out_watched_remove_epoch = candidate_remove_epoch;
      }
    }
  }
  return count;
#else
  (void)opaque;
  (void)observed_epoch;
  (void)entries;
  (void)count;
  (void)out_mismatch_attached;
  return 0;
#endif
}

void godottsx_public_register_watched_scene_tree_mt(
    void *tree_owner, void *observer, bool (*connect_cb)(void *)) {
  if (!is_main_thread() || tree_owner == nullptr || observer == nullptr) return;
  size_t empty_slot = MAX_MT_WATCHED_TREE_OBSERVERS;
  for (size_t i = 0; i < MAX_MT_WATCHED_TREE_OBSERVERS; ++i) {
    if (g_mt_watched_tree_observers[i].observer == observer) {
      g_mt_watched_tree_observers[i] = {
        tree_owner,
        observer,
        connect_cb,
        connect_cb == nullptr,
      };
      recompute_mt_watched_scene_tree();
      return;
    }
    if (empty_slot == MAX_MT_WATCHED_TREE_OBSERVERS &&
        g_mt_watched_tree_observers[i].observer == nullptr) {
      empty_slot = i;
    }
  }
  if (empty_slot < MAX_MT_WATCHED_TREE_OBSERVERS) {
    g_mt_watched_tree_observers[empty_slot] = {
      tree_owner,
      observer,
      connect_cb,
      connect_cb == nullptr,
    };
  }
  recompute_mt_watched_scene_tree();
}

void godottsx_public_unregister_watched_scene_tree_mt(
    void *tree_owner, void *observer) {
  (void)tree_owner;
  if (!is_main_thread() || observer == nullptr) return;
  bool changed = false;
  for (size_t i = 0; i < MAX_MT_WATCHED_TREE_OBSERVERS; ++i) {
    if (g_mt_watched_tree_observers[i].observer == observer) {
      g_mt_watched_tree_observers[i] = {};
      changed = true;
    }
  }
  if (changed) {
    recompute_mt_watched_scene_tree();
  }
}

void godottsx_public_note_watched_scene_tree_node_removed_mt(
    void *tree_owner) {
  if (!is_main_thread()) return;
  if (tree_owner != nullptr) {
    for (size_t i = 0; i < MAX_MT_WATCHED_TREE_OBSERVERS; ++i) {
      if (g_mt_watched_tree_observers[i].tree_owner == tree_owner &&
          g_mt_watched_tree_observers[i].connect_cb != nullptr) {
        g_mt_watched_tree_observers[i].connected = false;
      }
    }
    if (g_mt_watched_scene_tree == tree_owner) {
      g_mt_watched_scene_tree_all_connected = false;
    }
  }
  ++g_mt_scene_tree_remove_epoch;
  if (g_mt_scene_tree_remove_epoch == 0) g_mt_scene_tree_remove_epoch = 1;
}

bool godottsx_public_check_scene_tree_in_tree_unchanged_mt(
    GodotTSXObjectHostSessionV1 opaque,
    uint64_t expected_unbind_epoch,
    void *expected_tree_owner,
    uint64_t expected_remove_epoch) {
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr || expected_tree_owner == nullptr || main_os_thread_id == 0) {
    return false;
  }
  const uint32_t cur_tid = current_os_thread_id();
  return cur_tid == main_os_thread_id &&
      session->owner_os_thread_id == cur_tid &&
      accepts_existing_binding(session) &&
      g_mt_watched_scene_tree == expected_tree_owner &&
      g_mt_watched_scene_tree_all_connected &&
      g_mt_scene_tree_remove_epoch == expected_remove_epoch &&
      g_binding_unbind_epoch.load(std::memory_order_acquire) == expected_unbind_epoch;
#else
  (void)opaque;
  (void)expected_unbind_epoch;
  (void)expected_tree_owner;
  (void)expected_remove_epoch;
  return false;
#endif
}

bool godottsx_public_begin_transient_ref_return() {
  if (!is_main_thread() || g_mt_transient_ref_scope.active) {
    return false;
  }
  flush_main_thread_transient_ref();
  g_mt_transient_ref_scope.active = true;
  return true;
}

void godottsx_public_end_transient_ref_return() {
  if (!is_main_thread()) {
    return;
  }
  flush_main_thread_transient_ref();
  g_mt_transient_ref_scope.dropping_object = nullptr;
  g_mt_transient_ref_scope.active = false;
}

void godottsx_public_begin_transient_ref_adopt_drop(GodotTSXEngineObjectV1 object) {
  if (is_main_thread() && g_mt_transient_ref_scope.active) {
    g_mt_transient_ref_scope.dropping_object = object;
  }
}

void godottsx_public_end_transient_ref_adopt_drop() {
  if (is_main_thread()) {
    g_mt_transient_ref_scope.dropping_object = nullptr;
  }
}
#endif

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary godottsx_public_binding_ownership_probe() {
  Dictionary report;
  bool ok = true;
  const auto check = [&](const char *name, bool passed) {
    report[name] = passed;
    ok = ok && passed;
  };
  struct Observations {
    std::atomic<uint64_t> frees{0};
    std::atomic<void *> last_record{nullptr};
    std::atomic<uint64_t> *sequence = nullptr;
    std::atomic<uint64_t> notice_order{0};
  } first, second;
  const GodotTSXObjectHostCallbacksV1 callbacks{
      uint32_t(sizeof(GodotTSXObjectHostCallbacksV1)),
      GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION,
      [](void *runtime, GodotTSXObjectRecordV1 record, GodotTSXEngineObjectV1) {
        auto *state = static_cast<Observations *>(runtime);
        state->last_record.store(record, std::memory_order_release);
        state->frees.fetch_add(1, std::memory_order_acq_rel);
        if (state->sequence != nullptr)
          state->notice_order.store(state->sequence->fetch_add(1) + 1);
      },
      [](void *, GodotTSXObjectRecordV1, uint8_t) {}};
  const auto close = [&](GodotTSXObjectHostSessionV1 session) {
    const uint32_t begin = begin_close(session);
    const uint32_t finish = finish_close(session);
    return begin == GODOTTSX_OBJECT_HOST_OK && finish == GODOTTSX_OBJECT_HOST_OK;
  };
  const auto state_matches = [&](void *object, size_t count, bool listed) {
    auto *binding = get_binding(object, false);
    if (binding == nullptr) return false;
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    return binding->records.size() == count && binding->listed_for_shutdown == listed;
  };
#if GODOTTSX_NATIVE_CALL_SPEED
  const auto single_association_is_inline = [&](void *object) {
    auto *binding = get_binding(object, false);
    if (binding == nullptr) return false;
    std::lock_guard<PublicFastMutex> lock(binding->mutex);
    return binding->records.size() == 1 && binding->records.overflow_capacity() == 0;
  };
#endif
  const uint64_t sessions_before = session_count.load(std::memory_order_acquire);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  {
    const auto *node_class = static_cast<const EngineObjectClassHandle *>(resolve_class("Node3D"));
    const auto *obj_class = static_cast<const EngineObjectClassHandle *>(resolve_class("Object"));
    const auto *ref_class = static_cast<const EngineObjectClassHandle *>(resolve_class("RefCounted"));
    const bool raw_template = bind_public_constructor() == construct_native;
    const bool node_recipe = node_class != nullptr &&
        node_class->constructor == construct_native_core_non_ref &&
        node_class->core_kind == CoreConstructKind::CORE_NODE;
    const bool plain_obj_recipe = obj_class != nullptr &&
        obj_class->constructor == construct_native_core_non_ref &&
        obj_class->core_kind == CoreConstructKind::CORE_PLAIN_OBJECT;
    report["coreNodeConstructorSelected"] = node_recipe;
    check("coreNodeRecipeMatchesTemplate", node_class != nullptr && node_recipe == raw_template);
    check("corePlainObjectRecipeMatchesTemplate", obj_class != nullptr && plain_obj_recipe == raw_template);
    check("refConstructorRetainsDynamicAdmission", ref_class != nullptr &&
        ref_class->constructor != construct_native_core_non_ref &&
        ref_class->core_kind == CoreConstructKind::INSPECT);

    Observations journal;
    const auto session = open_session(&journal, &callbacks);
    uint64_t record = 1, duplicate_record = 2;
    void *node = nullptr;
    bool deferred = false, observed_deferred = false;
    GodotTSXObjectBindingStateV1 state{uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
    GodotTSXObjectBindingStateV1 observed{uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
    const auto result = godottsx_public_construct_attached_for_journal(
        session, node_class, &record, &node, &state, deferred);
    check("coreNodeJournalStateMatchesInspection", result == GODOTTSX_OBJECT_HOST_OK &&
        deferred && write_binding_state(node, &observed, &observed_deferred) &&
        observed_deferred && state.object_id == observed.object_id && state.object_id != 0 &&
        state.flags == observed.flags && state.reference_count == observed.reference_count);
    if (node != nullptr) {
      GodotTSXObjectRecordV1 actual = nullptr;
      bool duplicate_deferred = false;
      const auto duplicate = attach_with_state(session, node, &duplicate_record, &actual,
          &state, &duplicate_deferred, InitialBindingState::CORE_NODE_WITH_DEFERRED_ANCESTRY);
      check("coreNodeJournalDuplicateKeepsOriginalAssociation",
          duplicate == GODOTTSX_OBJECT_HOST_ATTACH_EXISTING && actual == &record && duplicate_deferred);
      check("coreNodeJournalNativeFreeNotified", destroy(session, node, &record,
          GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT) == GODOTTSX_OBJECT_HOST_OK && journal.frees.load() == 1 &&
          journal.last_record.load() == &record && live_binding_count(session) == 0);
    }
    // Non-deferred construction (journal overflow path) must still inspect and
    // preserve GODOTTSX_OBJECT_BINDING_NODE instead of misclassifying as plain Object.
    {
      uint64_t overflow_record = 3;
      void *overflow_node = nullptr;
      GodotTSXObjectBindingStateV1 overflow_state{uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
      const auto overflow_res = construct_attached(
          session, node_class, &overflow_record, &overflow_node, &overflow_state);
      check("coreNodeNonDeferredPreservesNodeFlag",
          overflow_res == GODOTTSX_OBJECT_HOST_OK && overflow_node != nullptr &&
          (overflow_state.flags & GODOTTSX_OBJECT_BINDING_NODE) != 0 &&
          (overflow_state.flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) == 0);
      if (overflow_node != nullptr) {
        check("coreNodeNonDeferredDestroyClean", destroy(session, overflow_node, &overflow_record,
            GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT) == GODOTTSX_OBJECT_HOST_OK &&
            live_binding_count(session) == 0);
      }
    }
    check("coreNodeJournalSessionClosed", close(session));
  }
#endif
  auto *a = open_session(&first, &callbacks);
  auto *b = open_session(&second, &callbacks);
  const auto cls = resolve_class("Object");
#if GODOTTSX_NATIVE_CALL_SPEED
  if (cls != nullptr) {
    const auto constructor = static_cast<const EngineObjectClassHandle *>(cls)->constructor;
    const bool is_template_raw = constructor == construct_native
#if GODOTTSX_V8_PUBLIC_TARGET
        || constructor == construct_native_core_non_ref
#endif
        ;
    report["publicConstructorRoute"] = is_template_raw ? "template-raw" :
        constructor == construct_with_editor_hint ? "editor-check" : "variant";
    report["publicClassHandleBytes"] = int64_t(sizeof(EngineObjectClassHandle));
  }
#endif
  uint64_t record_a = 1, record_b = 2, duplicate = 3;
  void *object = nullptr;
  GodotTSXObjectBindingStateV1 state{uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint64_t links_before = shutdown_list_links.load();
  const uint64_t unlinks_before = shutdown_list_unlinks.load();
  const uint64_t publications_before = create_attach_publications.load();
  const uint32_t constructed = construct_attached(a, cls, &record_a, &object, &state);
  check("freshCreated", constructed == GODOTTSX_OBJECT_HOST_OK && object != nullptr);
  if (object == nullptr) { report["ok"] = false; return report; }
  check("freshOwnedOutsideShutdownList", state_matches(object, 1, false));
  check("freshPublishedOnce", create_attach_publications.load() == publications_before + 1 && live_binding_count(a) == 1);
#if GODOTTSX_NATIVE_CALL_SPEED
  check("freshAssociationHasNoExternalArray", single_association_is_inline(object));
#endif
  GodotTSXObjectRecordV1 actual = nullptr;
  const uint32_t duplicate_result = attach(a, object, &duplicate, &actual, &state);
  check("duplicatePreservesRecord", duplicate_result == GODOTTSX_OBJECT_HOST_ATTACH_EXISTING && actual == &record_a && live_binding_count(a) == 1);
  const uint32_t second_result = attach(b, object, &record_b, &actual, &state);
  check("secondSessionOwned", second_result == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && actual == &record_b && state_matches(object, 2, false));
  // SDK view and Runtime records share the same real library binding.
  Object *wrapper = internal::get_object_instance_binding(static_cast<GodotObject *>(object));
  check("sdkViewCoexists", wrapper != nullptr && state_matches(object, 2, false));
  check("firstDetachKeepsSessionOwner", detach(a, object, &record_a) == GODOTTSX_OBJECT_HOST_OK && state_matches(object, 1, false));
  check("firstSessionClosed", close(a));
  check("noShutdownTrackingWhileOwned", shutdown_list_links.load() == links_before && shutdown_list_unlinks.load() == unlinks_before);
  check("lastDetachTransfersBeforeClose", detach(b, object, &record_b) == GODOTTSX_OBJECT_HOST_OK && state_matches(object, 0, true));
  check("secondSessionClosed", close(b));
  check("sdkViewSurvivesSessionClose", sdk_get_binding(object, binding_library, nullptr) == wrapper);
  a = open_session(&first, &callbacks);
  const uint32_t reattached = attach(a, object, &record_a, &actual, &state);
  check("newSessionTakesOwnership", reattached == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && actual == &record_a && state_matches(object, 1, false));
  check("reattachNotAnotherCreation", create_attach_publications.load() == publications_before + 1);
  check("reattachDetaches", detach(a, object, &record_a) == GODOTTSX_OBJECT_HOST_OK && state_matches(object, 0, true));
  check("newSessionClosed", close(a));
  check("detachDoesNotPublishNativeDeath", first.frees.load() == 0 && second.frees.load() == 0);
  gdextension_interface::object_destroy(object);
  check("allOrphanLinksRetired", shutdown_list_links.load() - links_before == 2 && shutdown_list_unlinks.load() - unlinks_before == 2);

  a = open_session(&first, &callbacks);
  b = open_session(&second, &callbacks);
  const uint64_t fresh_links = shutdown_list_links.load();
  const uint64_t fresh_unlinks = shutdown_list_unlinks.load();
  object = nullptr;
  const uint32_t fresh_result = construct_attached(a, cls, &record_a, &object, &state);
  check("workerFixtureCreated", fresh_result == GODOTTSX_OBJECT_HOST_OK && object != nullptr);
  if (object == nullptr) { report["ok"] = false; return report; }
#if GODOTTSX_NATIVE_CALL_SPEED
  check("workerFreshAssociationHasNoExternalArray", single_association_is_inline(object));
#endif
  check("workerSecondSessionAttached", attach(b, object, &record_b, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED);
  // External destruction on a worker retains the original synchronous revoke
  // contract; this probe has no V8 state and joins before closing sessions.
  std::thread worker([object]() { gdextension_interface::object_destroy(object); });
  worker.join();
  check("workerNotifiesBothExactlyOnce", first.frees.load() == 1 && second.frees.load() == 1 && first.last_record.load() == &record_a && second.last_record.load() == &record_b);
  check("workerCountersConverged", live_binding_count(a) == 0 && live_binding_count(b) == 0 && callback_in_flight_count(a) == 0 && callback_in_flight_count(b) == 0);
  check("freshCreateDestroyNeverTracksShutdown", shutdown_list_links.load() == fresh_links && shutdown_list_unlinks.load() == fresh_unlinks);
  check("workerFirstSessionClosed", close(a));
  check("workerSecondSessionClosed", close(b));

  // Exercise promotion and middle/tail erasure in the real binding, including
  // exact-record rejection and reuse after all original sessions have closed.
  Observations third;
  a = open_session(&first, &callbacks);
  b = open_session(&second, &callbacks);
  auto *c = open_session(&third, &callbacks);
  uint64_t record_c = 4;
  object = nullptr;
  check("threeSessionFixtureCreated", construct_attached(a, cls, &record_a, &object, &state) == GODOTTSX_OBJECT_HOST_OK && object != nullptr);
  if (object == nullptr) { report["ok"] = false; return report; }
  check("threeSessionSecondAttached", attach(b, object, &record_b, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED);
  check("threeSessionThirdAttached", attach(c, object, &record_c, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && state_matches(object, 3, false));
  check("overflowDuplicatePreservesRecord", attach(c, object, &duplicate, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_EXISTING && actual == &record_c);
  check("overflowWrongRecordRejected", detach(b, object, &duplicate) == GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH && state_matches(object, 3, false));
  check("middleAssociationRemoved", detach(b, object, &record_b) == GODOTTSX_OBJECT_HOST_OK && lookup_record(static_cast<EngineObjectHostSession *>(c), object) == &record_c && state_matches(object, 2, false));
  check("middleSessionClosed", close(b));
  check("firstAssociationPromotesSurvivor", detach(a, object, &record_a) == GODOTTSX_OBJECT_HOST_OK && lookup_record(static_cast<EngineObjectHostSession *>(c), object) == &record_c && state_matches(object, 1, false));
  check("promotedFromSessionClosed", close(a));
  a = open_session(&first, &callbacks);
  check("appendAfterPromotion", attach(a, object, &record_a, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && state_matches(object, 2, false));
  check("tailAssociationRemoved", detach(a, object, &record_a) == GODOTTSX_OBJECT_HOST_OK && state_matches(object, 1, false));
  check("tailSessionClosed", close(a));
  check("finalPromotedAssociationDetaches", detach(c, object, &record_c) == GODOTTSX_OBJECT_HOST_OK && state_matches(object, 0, true));
  check("promotedSessionClosed", close(c));
  a = open_session(&first, &callbacks);
  check("emptyBindingReattaches", attach(a, object, &record_a, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && actual == &record_a && state_matches(object, 1, false));
  gdextension_interface::object_destroy(object);
  check("reattachedDeathExactlyOnce", first.frees.load() == 2 && second.frees.load() == 1 && third.frees.load() == 0 && live_binding_count(a) == 0);
  check("reattachedSessionClosed", close(a));

  Observations ordered_a, ordered_b, ordered_c;
  std::atomic<uint64_t> sequence{0};
  ordered_a.sequence = ordered_b.sequence = ordered_c.sequence = &sequence;
  a = open_session(&ordered_a, &callbacks);
  b = open_session(&ordered_b, &callbacks);
  c = open_session(&ordered_c, &callbacks);
  object = nullptr;
  check("orderedFixtureCreated", construct_attached(a, cls, &record_a, &object, &state) == GODOTTSX_OBJECT_HOST_OK && object != nullptr);
  if (object == nullptr) { report["ok"] = false; return report; }
  check("orderedAdditionalSessionsAttached", attach(b, object, &record_b, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED && attach(c, object, &record_c, &actual, &state) == GODOTTSX_OBJECT_HOST_ATTACH_CREATED);
  std::thread ordered_worker([object]() { gdextension_interface::object_destroy(object); });
  ordered_worker.join();
  check("workerRegistrationOrderPreserved", ordered_a.notice_order.load() == 1 && ordered_b.notice_order.load() == 2 && ordered_c.notice_order.load() == 3);
  check("workerAllThreeNotifiedOnce", ordered_a.frees.load() == 1 && ordered_b.frees.load() == 1 && ordered_c.frees.load() == 1 && ordered_a.last_record.load() == &record_a && ordered_b.last_record.load() == &record_b && ordered_c.last_record.load() == &record_c);
  check("orderedFirstSessionClosed", close(a));
  check("orderedSecondSessionClosed", close(b));
  check("orderedThirdSessionClosed", close(c));

  a = open_session(&first, &callbacks);
  object = construct(a, cls);
  check("sdkOnlyFixtureCreated", object != nullptr);
  if (object == nullptr) { report["ok"] = false; return report; }
  wrapper = internal::get_object_instance_binding(static_cast<GodotObject *>(object));
  check("sdkOnlyTracked", wrapper != nullptr && state_matches(object, 0, true));
  check("emptySessionClosed", close(a));
  sdk_free_binding(object, binding_library);
  check("sdkDetachKeepsShutdownOwner", sdk_get_binding(object, binding_library, nullptr) == nullptr && state_matches(object, 0, true));
  original_free_binding(object, binding_library);
  check("shutdownPrimitiveRemovesBinding", get_binding(object, false) == nullptr);
  gdextension_interface::object_destroy(object);
  check("sessionsRestored", session_count.load(std::memory_order_acquire) == sessions_before);
  report["publicBindingBytes"] = int64_t(sizeof(PublicBinding));
  report["ok"] = ok;
  return report;
}
#endif

GDExtensionInterfaceGetProcAddress godottsx_public_initialize_binding_api(
    GDExtensionInterfaceGetProcAddress original, GDExtensionClassLibraryPtr library) {
  if (original == nullptr || library == nullptr || original_proc != nullptr) return nullptr;
  original_proc = original;
  binding_library = library;
  library_init_thread = std::this_thread::get_id();
  main_thread = library_init_thread;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  main_os_thread_id = current_os_thread_id();
#endif
  original_classdb_construct_object =
      reinterpret_cast<GodotTSXClassdbConstructObject>(
          original("classdb_construct_object"));
  original_get_binding = reinterpret_cast<GDExtensionInterfaceObjectGetInstanceBinding>(
      original("object_get_instance_binding"));
  original_set_binding = reinterpret_cast<GDExtensionInterfaceObjectSetInstanceBinding>(
      original("object_set_instance_binding"));
  original_free_binding = reinterpret_cast<GDExtensionInterfaceObjectFreeInstanceBinding>(
      original("object_free_instance_binding"));
  if (original_get_binding == nullptr || original_set_binding == nullptr ||
      original_free_binding == nullptr) return nullptr;
  return &public_proc;
}

void godottsx_public_bind_scene_main_thread() {
  if (std::this_thread::get_id() == main_thread) {
    return;
  }
  if (session_count.load(std::memory_order_acquire) != 0) {
    return;
  }
  {
    std::lock_guard<PublicFastMutex> lock(binding_pool_mutex);
    while (main_thread_binding_free_head != nullptr) {
      PublicBinding *slot = main_thread_binding_free_head;
      main_thread_binding_free_head = slot->next;
      slot->next = binding_free_head;
      binding_free_head = slot;
    }
  }
  for (size_t i = 0; i < MAIN_THREAD_BINDING_CACHE_SETS; ++i) {
    g_main_thread_binding_cache[i][0] = {};
    g_main_thread_binding_cache[i][1] = {};
    g_main_thread_binding_cache_hand[i] = 0;
  }
  for (size_t i = 0; i < MAIN_THREAD_SDK_WRAPPER_CACHE_SETS; ++i) {
    g_main_thread_sdk_wrapper_cache[i][0] = {};
    g_main_thread_sdk_wrapper_cache[i][1] = {};
    g_main_thread_sdk_wrapper_cache_hand[i] = 0;
  }
  flush_main_thread_transient_ref();
  g_mt_transient_ref_scope = {};
  main_thread = std::this_thread::get_id();
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  main_os_thread_id = current_os_thread_id();
#endif
  g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
}

bool godottsx_public_shutdown_bindings() {
  const bool on_shutdown_host_thread =
      is_main_thread() || std::this_thread::get_id() == library_init_thread;
  if (!on_shutdown_host_thread ||
      session_count.load(std::memory_order_acquire) != 0) return false;
  g_binding_unbind_epoch.fetch_add(1, std::memory_order_acq_rel);
  // Run after SDK scene deinitialization, while the public ABI is still alive.
  // No active Runtime or producer may remain at this library-close boundary.
  for (;;) {
    PublicBinding *binding = nullptr;
    {
      std::lock_guard<PublicFastMutex> lock(binding_list_mutex);
      binding = binding_list;
    }
    if (binding == nullptr) break;
    {
      std::lock_guard<PublicFastMutex> lock(binding->mutex);
      if (!binding->listed_for_shutdown || !binding->records.empty()) return false;
    }
    original_free_binding(binding->object, binding_library);
  }
  {
    std::lock_guard<PublicFastMutex> lock(binding_pool_mutex);
    main_thread_binding_free_head = nullptr;
    binding_free_head = nullptr;
    binding_pool_pages.clear();
  }
  for (size_t i = 0; i < MAIN_THREAD_BINDING_CACHE_SETS; ++i) {
    g_main_thread_binding_cache[i][0] = {};
    g_main_thread_binding_cache[i][1] = {};
    g_main_thread_binding_cache_hand[i] = 0;
  }
  for (size_t i = 0; i < MAIN_THREAD_SDK_WRAPPER_CACHE_SETS; ++i) {
    g_main_thread_sdk_wrapper_cache[i][0] = {};
    g_main_thread_sdk_wrapper_cache[i][1] = {};
    g_main_thread_sdk_wrapper_cache_hand[i] = 0;
  }
  std::lock_guard<std::mutex> lock(class_handle_mutex);
  class_handles.clear();
  return true;
}

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
_NO_INLINE_ bool godottsx_public_is_node_ancestor_of(
    GodotTSXEngineObjectV1 candidate_ancestor,
    GodotTSXEngineObjectV1 descendant) {
  if (candidate_ancestor == nullptr || descendant == nullptr) {
    return false;
  }
  if (candidate_ancestor == descendant) {
    return true;
  }
  auto parent_method = g_node_get_parent_mb.load(std::memory_order_relaxed);
  if (parent_method == nullptr) {
    parent_method = public_method("Node", "get_parent", 3160264692u);
    g_node_get_parent_mb.store(parent_method, std::memory_order_release);
  }
  if (parent_method == nullptr) {
    return true;
  }
  void *current = descendant;
  for (uint32_t depth = 0; depth < 256 && current != nullptr; ++depth) {
    void *parent = nullptr;
    gdextension_interface::object_method_bind_ptrcall(
        parent_method, current, nullptr, &parent);
    if (parent == candidate_ancestor) {
      return true;
    }
    current = parent;
  }
  return current != nullptr;
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

} // namespace godot
#endif

