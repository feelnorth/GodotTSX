#pragma once

#include "../../core/godottsx_build_config.h"
#include "../../core/godottsx_engine_object_host_client.h"
#include "../../core/godottsx_typed_binding_registry.h"
#include "../../core/godottsx_immutable_text_cache.h"
#include "../../generated/godot_typed_bindings.h"
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
#include "../../core/godottsx_public_gdextension.h"
#endif

#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/string_name.hpp>

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <list>
#include <memory>
#include <mutex>
#include <new>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>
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

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#include <v8-version.h>
#endif

namespace godot {

struct V8NativeVariantWrapperState;
class V8TypedObjectArena;

#if defined(GODOTTSX_WITH_V8)

#if GODOTTSX_NATIVE_CALL_SPEED
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
inline std::atomic<int> g_fast_v8_api_object_layout_state{0};
// Direct embedder-slot write/clear (slot 0 aligned pointer, slot 1 Smi generation)
// is STRICTLY locked at compile time to V8 13.6, where disassembly of
// wee8.lib (V8 13.6.233.17, wee8:api.obj) proved:
//   - v8::Object::SetAlignedPointerInInternalField (RVA 0x6350):
//       test sil,1; lea eax,[rax+rdi*8]; cdqe; mov qword ptr [rbx+rax-1],rsi;
//       jmp epilogue; ret -> ZERO CppHeap check and ZERO write barrier.
//   - v8::Object::SetInternalField (RVA 0x6080):
//       mov qword ptr [r14+rax],rdi; test dil,1; je epilogue
//       -> ZERO write barrier for Smi (LSB == 0).
//   - CppHeap unified-heap write barrier (MarkingSlowFromCppHeapWrappable, RVA 0x59190)
//     exists ONLY in v8::Object::Wrap (RVA 0x6430, writing [rdx+17h]), which this
//     runtime never invokes on typed wrapper objects (and create_params.cpp_heap == nullptr,
//     embedder_wrapper_type_index == -1, embedder_wrapper_object_index == -1).
// Note: V8 13.6 automatically attaches an internal default CppHeap to every Isolate
// (isolate->GetCppHeap() != nullptr), so gating on GetCppHeap() == nullptr would
// disable direct writes unconditionally. Any future V8 upgrade beyond 13.6 MUST
// automatically fall back to SetAlignedPointerInInternalField/SetInternalField
// until re-verified by disassembly.
#if defined(V8_MAJOR_VERSION) && defined(V8_MINOR_VERSION) && \
    V8_MAJOR_VERSION == 13 && V8_MINOR_VERSION == 6
#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 1
#else
#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 0
#endif
// 0 = uncalibrated, 1 = verified on V8 13.6, -1 = disabled / unsupported V8 version.
inline std::atomic<int> g_fast_v8_direct_embedder_write_state{0};
#if !GODOTTSX_SHIPPING
inline std::atomic<bool> g_fast_v8_direct_embedder_write_observed{false};
inline std::atomic<bool> g_fast_v8_direct_embedder_clear_observed{false};
#endif

_FORCE_INLINE_ bool v8_api_object_has_two_embedder_slots_fast(
    v8::internal::Address obj) noexcept {
  if (V8_UNLIKELY(g_fast_v8_api_object_layout_state.load(std::memory_order_relaxed) != 1)) {
    return false;
  }
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  if (V8_UNLIKELY(!I::HasHeapObjectTag(obj))) return false;
  const A map = I::LoadMap(obj);
  if (V8_UNLIKELY(map == v8::internal::kNullAddress)) return false;
  const int instance_type = I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
  if (V8_UNLIKELY(instance_type < I::kFirstJSApiObjectType ||
                  instance_type > I::kLastJSApiObjectType)) {
    return false;
  }
  constexpr uint8_t kMinTwoEmbedderWords = static_cast<uint8_t>(
      (I::kJSAPIObjectWithEmbedderSlotsHeaderSize + 2 * I::kEmbedderDataSlotSize) /
      v8::internal::kApiTaggedSize);
  const uint8_t instance_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize);
  const uint8_t inobj_start_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize + 1);
  return instance_words >= kMinTwoEmbedderWords &&
      inobj_start_words >= kMinTwoEmbedderWords;
}

_FORCE_INLINE_ bool v8_try_write_typed_object_token_fast_verified_slots(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    void *locator,
    uint32_t generation) noexcept {
#if !GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED
  (void)isolate; (void)object; (void)locator; (void)generation;
  return false;
#else
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  if (V8_UNLIKELY(g_fast_v8_direct_embedder_write_state.load(std::memory_order_relaxed) != 1 ||
                  isolate == nullptr || object.IsEmpty() ||
                  (reinterpret_cast<uintptr_t>(locator) & uintptr_t(1)) != 0 ||
                  generation == 0 ||
                  !I::IsValidSmi(static_cast<intptr_t>(generation)))) {
    return false;
  }
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  constexpr int kSlot0Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize;
  constexpr int kSlot1Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize;
  const A old0 = I::ReadRawField<A>(obj, kSlot0Off);
  const A old1 = I::ReadRawField<A>(obj, kSlot1Off);
  const A undef_root = I::GetRoot(isolate, I::kUndefinedValueRootIndex);
  if (V8_UNLIKELY((I::HasHeapObjectTag(old0) && old0 != undef_root) ||
                  (I::HasHeapObjectTag(old1) && old1 != undef_root))) {
    return false;
  }
  *reinterpret_cast<A *>(obj - v8::internal::kHeapObjectTag + kSlot0Off) =
      reinterpret_cast<A>(locator);
  *reinterpret_cast<A *>(obj - v8::internal::kHeapObjectTag + kSlot1Off) =
      I::IntToSmi(static_cast<int>(generation));
#if !GODOTTSX_SHIPPING
  if (V8_UNLIKELY(!g_fast_v8_direct_embedder_write_observed.load(std::memory_order_relaxed))) {
    g_fast_v8_direct_embedder_write_observed.store(true, std::memory_order_relaxed);
  }
#endif
  return true;
#endif
}

_FORCE_INLINE_ bool v8_try_write_typed_object_token_fast(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    void *locator,
    uint32_t generation) noexcept {
#if !GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED
  (void)isolate; (void)object; (void)locator; (void)generation;
  return false;
#else
  using A = v8::internal::Address;
  if (V8_UNLIKELY(object.IsEmpty())) return false;
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  if (V8_UNLIKELY(!v8_api_object_has_two_embedder_slots_fast(obj))) {
    return false;
  }
  return v8_try_write_typed_object_token_fast_verified_slots(
      isolate, object, locator, generation);
#endif
}

_FORCE_INLINE_ bool v8_try_clear_typed_object_slot0_fast(
    v8::Isolate *isolate,
    v8::internal::Address obj) noexcept {
#if !GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED
  (void)isolate; (void)obj;
  return false;
#else
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  if (V8_UNLIKELY(g_fast_v8_direct_embedder_write_state.load(std::memory_order_relaxed) != 1 ||
                  isolate == nullptr ||
                  !v8_api_object_has_two_embedder_slots_fast(obj))) {
    return false;
  }
  constexpr int kSlot0Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize;
  const A old0 = I::ReadRawField<A>(obj, kSlot0Off);
  if (V8_UNLIKELY(I::HasHeapObjectTag(old0) &&
                  old0 != I::GetRoot(isolate, I::kUndefinedValueRootIndex))) {
    return false;
  }
  *reinterpret_cast<A *>(obj - v8::internal::kHeapObjectTag + kSlot0Off) = 0;
#if !GODOTTSX_SHIPPING
  if (V8_UNLIKELY(!g_fast_v8_direct_embedder_clear_observed.load(std::memory_order_relaxed))) {
    g_fast_v8_direct_embedder_clear_observed.store(true, std::memory_order_relaxed);
  }
#endif
  return true;
#endif
}
#endif

struct V8PersistentCallableFastCache {
  static constexpr int32_t kSmallIntMin = -16;
  static constexpr int32_t kSmallIntMax = 63;
  static constexpr size_t kSmallIntCount = size_t(kSmallIntMax - kSmallIntMin + 1);
  v8::Isolate *isolate = nullptr;
  const uint32_t *active_runtime_entry_depth = nullptr;
  v8::Local<v8::Context> local_context;
  v8::Local<v8::Value> global_value;
  v8::Local<v8::Value> undefined_value;
  v8::Local<v8::Value> null_value;
  v8::Local<v8::Value> true_value;
  v8::Local<v8::Value> false_value;
  v8::Local<v8::Value> small_ints[kSmallIntCount];
};
inline std::atomic<const V8PersistentCallableFastCache *> g_v8_persistent_callable_fast_cache{nullptr};
#endif

class V8ArenaFastMutex {
#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__)) && GODOTTSX_NATIVE_CALL_SPEED
  // Asymmetric owner-thread biased lock backed by FlushProcessWriteBuffers().
  // Keeps sizeof(V8ArenaFastMutex) == sizeof(void *) == 8 so V8TypedObjectArena
  // layout (3400 bytes) is unchanged while removing atomic RMWs and ntdll calls
  // from all owner-thread engine_identity_mutex lock/unlock operations.
  struct BiasedState {
    void *srw_ptr = nullptr;
    uint32_t owner_tid = 0;
    std::atomic<uint8_t> owner_active{0};
    std::atomic<uint8_t> off_thread_requested{0};
    uint8_t owner_took_srw = 0;
  };
  BiasedState *state_ = nullptr;

  static void *&fallback_srw() noexcept {
    static void *srw = nullptr;
    return srw;
  }

  _NO_INLINE_ static void lock_slow(BiasedState *s, uint32_t tid) noexcept {
    if (s == nullptr) {
      AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&fallback_srw()));
      return;
    }
    if (tid == s->owner_tid) {
      // Off-thread requested exclusive ownership; yield owner_active and wait
      // on the SRWLOCK until the off-thread releases it.
      s->owner_active.store(0, std::memory_order_release);
      AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&s->srw_ptr));
      s->owner_took_srw = 1;
      return;
    }
    AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&s->srw_ptr));
    s->off_thread_requested.store(1, std::memory_order_release);
    FlushProcessWriteBuffers();
    uint32_t spins = 0;
    while (s->owner_active.load(std::memory_order_acquire) != 0) {
      if (++spins < 64u) {
        _mm_pause();
      } else {
        SwitchToThread();
      }
    }
  }

  _NO_INLINE_ static void unlock_slow(BiasedState *s, uint32_t tid) noexcept {
    if (s == nullptr) {
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&fallback_srw()));
      return;
    }
    if (tid == s->owner_tid) {
      s->owner_took_srw = 0;
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&s->srw_ptr));
    } else {
      s->off_thread_requested.store(0, std::memory_order_release);
      ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&s->srw_ptr));
    }
  }

 public:
  V8ArenaFastMutex() noexcept {
    BiasedState *s = new (std::nothrow) BiasedState();
    if (s != nullptr) {
      s->owner_tid = __readgsdword(0x48);
    }
    state_ = s;
  }
  ~V8ArenaFastMutex() noexcept {
    delete state_;
    state_ = nullptr;
  }
  V8ArenaFastMutex(const V8ArenaFastMutex &) = delete;
  V8ArenaFastMutex &operator=(const V8ArenaFastMutex &) = delete;

  _FORCE_INLINE_ void lock() noexcept {
    BiasedState *const s = state_;
    const uint32_t tid = __readgsdword(0x48);
    if (V8_LIKELY(s != nullptr && tid == s->owner_tid)) {
      s->owner_active.store(1, std::memory_order_relaxed);
      std::atomic_signal_fence(std::memory_order_seq_cst);
      if (V8_LIKELY(s->off_thread_requested.load(std::memory_order_acquire) == 0)) {
        return;
      }
    }
    lock_slow(s, tid);
  }

  _FORCE_INLINE_ void unlock() noexcept {
    BiasedState *const s = state_;
    const uint32_t tid = __readgsdword(0x48);
    if (V8_LIKELY(s != nullptr && tid == s->owner_tid && s->owner_took_srw == 0)) {
      s->owner_active.store(0, std::memory_order_release);
      return;
    }
    unlock_slow(s, tid);
  }
#elif defined(_WIN32)
  void *srw_ptr_ = nullptr;

 public:
  constexpr V8ArenaFastMutex() noexcept = default;
  V8ArenaFastMutex(const V8ArenaFastMutex &) = delete;
  V8ArenaFastMutex &operator=(const V8ArenaFastMutex &) = delete;

  void lock() noexcept {
    AcquireSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
  }

  void unlock() noexcept {
    ReleaseSRWLockExclusive(reinterpret_cast<_RTL_SRWLOCK *>(&srw_ptr_));
  }
#else
  std::mutex mutex_;

 public:
  constexpr V8ArenaFastMutex() noexcept = default;
  V8ArenaFastMutex(const V8ArenaFastMutex &) = delete;
  V8ArenaFastMutex &operator=(const V8ArenaFastMutex &) = delete;

  void lock() noexcept {
    mutex_.lock();
  }

  void unlock() noexcept {
    mutex_.unlock();
  }
#endif
};

enum class V8TypedObjectOwnership : uint8_t {
  ENGINE_OWNED_OBJECT = 0,
  JS_OWNED_OBJECT = 1,
  REF_COUNTED_OBJECT = 2,
  NAMESPACE_OBJECT = 3,
};

enum class V8TypedObjectAllocationFailure : uint8_t {
  NONE = 0,
  CALLER_RETAINS_OWNERSHIP = 1,
  NATIVE_DESTROYED = 2,
};

enum class V8TypedObjectAllocationSource : uint8_t {
  UNVERIFIED_OBJECT = 0,
  GENERATED_FRESH_CONSTRUCTOR = 1,
  ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION = 2,
};

enum class V8ImmediateDisposalResult : uint8_t {
  COMMITTED = 0,
  OBJECT_DISPOSED,
  REF_COUNTED,
  COMMIT_FAILED,
  GENERATION_EXHAUSTED,
};

enum class V8CallbackTokenKind : uint32_t {
  CONSTRUCTOR = 1,
  DIRECT_METHOD_DISPATCH = 2,
  DIRECT_PROPERTY_DISPATCH = 3,
  DIRECT_SIGNAL = 4,
  NAMESPACE_CONSTRUCTOR = 5,
  SINGLETON_METHOD = 6,
  UTILITY_FUNCTION = 7,
  BUILTIN_METHOD = 8,
  STATIC_METHOD = 9,
  STATIC_BUILTIN_METHOD = 10,
  CALLABLE_FACTORY = 11,
};

enum class V8CallbackSlotRole : uint8_t {
  NONE = 0,
  CONSTRUCTOR = 1,
  METHOD = 2,
  PROPERTY_NATIVE_GETTER = 3,
  PROPERTY_NATIVE_SETTER = 4,
  PROPERTY_GETTER_ALIAS = 5,
  PROPERTY_SETTER_ALIAS = 6,
  SIGNAL = 7,
  NAMESPACE_CONSTRUCTOR = 8,
  SINGLETON_METHOD = 9,
  UTILITY = 10,
  BUILTIN_METHOD = 11,
  SIGNAL_QUERY = 12,
  STATIC_METHOD = 13,
  STATIC_BUILTIN_METHOD = 14,
  CALLABLE_FACTORY = 15,
};

struct V8CallbackIdentity {
  V8CallbackTokenKind kind = V8CallbackTokenKind::CONSTRUCTOR;
  V8CallbackSlotRole role = V8CallbackSlotRole::NONE;
  uint32_t scope_id = 0;
  uint32_t member_id = 0;
  std::string member_name;

  bool operator==(const V8CallbackIdentity &other) const;
};

uint64_t hash_v8_callback_identity(const V8CallbackIdentity &identity);

struct V8StableCallbackSlot {
  V8StableCallbackSlot(
      V8TypedObjectArena *owner,
      v8::Isolate *isolate,
      const V8CallbackIdentity &identity,
      uint64_t logical_hash,
      uint32_t active_epoch,
      void *payload
#if GODOTTSX_NATIVE_CALL_SPEED
      , uint32_t slot_index
#endif
      );

  V8TypedObjectArena *owner;
  v8::Isolate *isolate;
  const V8CallbackIdentity identity;
  const uint64_t logical_hash;
  uint32_t active_epoch = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Index in the existing append-only vector, not an Object identity/cache.
  const uint32_t slot_index;
#endif
  void *payload = nullptr;
  bool tombstone = true;
};

#if GODOTTSX_NATIVE_CALL_SPEED
#define GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH 1
inline std::atomic<uint64_t> g_v8_safepoint_work_epoch{1u};
inline void v8_note_safepoint_work_mutation() noexcept {
  g_v8_safepoint_work_epoch.fetch_add(1u, std::memory_order_acq_rel);
}
inline std::atomic<uint64_t> g_v8_record_liveness_epoch{1u};
inline void v8_note_record_liveness_mutation() noexcept {
  g_v8_record_liveness_epoch.fetch_add(1u, std::memory_order_seq_cst);
}
#else
inline void v8_note_safepoint_work_mutation() noexcept {}
inline void v8_note_record_liveness_mutation() noexcept {}
#endif

struct V8TypedObjectRecord;

#if GODOTTSX_NATIVE_CALL_SPEED
struct V8TypedReceiverTokenSnapshot final {
  V8TypedObjectArena *const arena = nullptr;
  V8TypedObjectRecord *const candidate = nullptr;
  const uint32_t runtime_epoch = 0;
  const uint32_t generation = 0;
  V8TypedReceiverTokenSnapshot() = default;
  V8TypedReceiverTokenSnapshot(V8TypedObjectArena *owner,
      V8TypedObjectRecord *record, uint32_t epoch, uint32_t serial);
  V8TypedReceiverTokenSnapshot(const V8TypedReceiverTokenSnapshot &) = default;
  V8TypedReceiverTokenSnapshot &operator=(V8TypedReceiverTokenSnapshot value) noexcept {
    // Replace the complete value; never change one field under an old proof.
    // No base/no_unique_address subobjects, nor retained field references.
    std::destroy_at(this);
    return *std::construct_at(this, value);
  }
 private:
  friend class V8TypedObjectArena;
  struct AddressOwned {};
  V8TypedReceiverTokenSnapshot(V8TypedObjectArena *owner,
      V8TypedObjectRecord *record, uint32_t epoch, uint32_t serial, AddressOwned)
      : arena(owner), candidate(record), runtime_epoch(epoch), generation(serial) {}
};
#else
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *candidate = nullptr;
  uint32_t runtime_epoch = 0;
  uint32_t generation = 0;
};
#endif

#if GODOTTSX_NATIVE_CALL_SPEED
// Only the closed required-Object callback path may reuse its environment
// admission. This never qualifies an Object address, generation or liveness.
enum class V8TypedPairContext : uint8_t {
  FULL = 0,
  CALLBACK_VALIDATED = 1,
};

// Callback-local address qualification, NOT liveness/pin/identity. Index 0 is
// the unchanged receiver snapshot; indices 1..16 are unchanged Object tokens
// in that same arena. Only the arena may publish bits after membership proof.
// Never retain this object across callbacks or reuse it for different tokens.
class V8TypedCallbackAddressProof {
 public:
  bool has(uint32_t index) const {
    return index < 32 && (mask & (uint32_t(1) << index)) != 0;
  }
 private:
  friend class V8TypedObjectArena;
  uintptr_t receiver_page_start = 0;
  uintptr_t receiver_page_end = 0;
  const void *receiver_page = nullptr;
  uint32_t mask = 0;
};

// Callback-local retention disposition from the successful canonical pair
// admission. These bits never establish address, type or post-call liveness.
struct V8TypedCallPinDisposition {
  bool first = false;
  bool second = false;
};
#endif

enum class V8TypedResolveRole : uint8_t {
  RECEIVER = 0,
  OBJECT_ARGUMENT = 1,
  SECONDARY_RECEIVER_VALIDATE = 2,
};

inline constexpr int GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT = 2;
inline constexpr uintptr_t kV8TypedReceiverTokenAlignment = alignof(void *);
inline constexpr unsigned kV8TypedReceiverTokenAlignmentShift =
    kV8TypedReceiverTokenAlignment == 8 ? 3 :
    kV8TypedReceiverTokenAlignment == 4 ? 2 :
    kV8TypedReceiverTokenAlignment == 2 ? 1 : 0;
inline constexpr uint32_t kV8TypedReceiverTokenMaxValue =
    UINTPTR_MAX >> kV8TypedReceiverTokenAlignmentShift >= UINT32_MAX
    ? UINT32_MAX
    : uint32_t(UINTPTR_MAX >> kV8TypedReceiverTokenAlignmentShift);

bool encode_v8_typed_receiver_uint32(uint32_t value, void *&out_payload);
bool decode_v8_typed_receiver_uint32(void *payload, uint32_t &out_value);

struct V8TypedGodotObjectOpaque {
  // Hot Fast API / lifecycle fields packed into first 48 bytes (with V8TypedObjectRecord header => bytes 0..63).
  V8TypedObjectArena *arena = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXEngineObjectV1 engine_object_ptr = nullptr;
  V8TypedObjectRecord *owner_record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 1;
  uint32_t class_id = 0;
  bool owns_handle = false;
  bool owns_native_object = false;
  // Cold fields (offset 64+ in V8TypedObjectRecord).
  Object *native_ptr = nullptr;
  ObjectID object_id;
  uint64_t object_handle = 0;
};

struct V8TypedObjectRecord {
  // All hot lifecycle & Fast API liveness fields packed into bytes 0..63 (natural stride, no alignas(64) L2 aliasing).
  v8::Global<v8::Object> js_object;
  std::atomic<bool> native_destroyed{false};
  bool active = false;
  bool finalization_complete = false;
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  bool awaiting_gc_release = false;
  bool disposal_in_progress = false;
  bool recycle_requested = false;
  std::atomic<uint8_t> hot_slot_bound{0};
  V8TypedGodotObjectOpaque opaque;
  // Cold GC / journal / pin / ref-transition fields.
  uint16_t active_object_call_pin_count = 0;
  std::atomic<V8TypedObjectRecord *> pending_gc_next{nullptr};
  std::atomic<V8TypedObjectRecord *> pending_native_destroy_next{nullptr};
  std::atomic<bool> queued_for_gc_release{false};
  std::atomic<bool> queued_for_native_destroy{false};
  // Set by the native-free callback only after the external identity tuple
  // has been erased. The owner-thread drain may use this as a proof that a
  // second identity-map pass is unnecessary. It is reset before a record can
  // be published for reuse.
  std::atomic<bool> native_free_identity_revoked{false};
#if GODOTTSX_NATIVE_CALL_SPEED
  uint32_t arena_slot_ordinal = 0;
  std::atomic<uint32_t> invocation_lease_count{0};
  // Keep turn-pin fields packed within a single cache line (instead of straddling CL2/CL3).
  V8TypedObjectRecord *receiver_turn_pin_previous = nullptr;
  V8TypedObjectRecord *receiver_turn_pin_next = nullptr;
  uint32_t receiver_turn_pin_runtime_id = 0;
  uint32_t receiver_turn_pin_generation = 0;
  bool receiver_turn_pin_queued = false;
  // Current-turn reuse marker for generic signatures. A first-use transient
  // receiver uses an invocation lease. A receiver seen again in the same JS
  // turn may enter the bounded pin cache for reuse.
  uint64_t receiver_turn_seen_serial = 0;
  V8TypedObjectRecord *node_state_journal_previous = nullptr;
  V8TypedObjectRecord *node_state_journal_next = nullptr;
  uint32_t node_state_journal_runtime_id = 0;
  uint32_t node_state_journal_generation = 0;
  uint64_t node_state_journal_last_flush_serial = 0;
  bool node_state_journal_queued = false;
  bool node_state_journal_pinned = false;
  uint64_t mt_verified_unbind_token = 0;
#endif
  std::atomic<bool> engine_object_host_binding_active{false};
  uint64_t engine_object_host_binding_flags = 0;
  uint32_t engine_object_host_reference_count = 0;
  std::atomic<V8TypedObjectRecord *> pending_ref_transition_next{nullptr};
  std::atomic<bool> queued_for_ref_transition{false};
  std::atomic<uint64_t> ref_transition_published{0};
  uint64_t ref_transition_consumed_count = 0;
  bool ref_external_reference = false;
  V8TypedObjectRecord *js_owned_node_previous = nullptr;
  V8TypedObjectRecord *js_owned_node_next = nullptr;
  bool js_owned_node_listed = false;
  bool node_attached = false;
  std::atomic<uint32_t> host_binding_runtime_id{0};
  std::atomic<uint32_t> host_binding_generation{0};
  std::atomic<bool> direct_native_release_confirmed{false};
  uintptr_t host_object_key = 0;
  bool js_created = false;
  bool node_compatible = false;
  bool has_signal_connections = false;
  bool direct_ref_retained = false;
  bool lazy_handle_bound = false;
};

#if GODOTTSX_NATIVE_CALL_SPEED
inline void v8_note_record_liveness_mutation_for(const V8TypedObjectRecord *record) noexcept {
  // Dekker partner of verify_hot_slot_owner_liveness_cold():
  // After the caller's seq_cst store/CAS to native_destroyed, this seq_cst load
  // of hot_slot_bound participates in the single total order with the owner's
  // hot_slot_bound.exchange(1, seq_cst) -> native_destroyed.load(seq_cst) so
  // concurrent binding and native destruction can never both miss each other.
  if (V8_UNLIKELY(record != nullptr && record->hot_slot_bound.load(std::memory_order_seq_cst) != 0)) {
    g_v8_record_liveness_epoch.fetch_add(1u, std::memory_order_seq_cst);
  }
}
#else
inline void v8_note_record_liveness_mutation_for(const V8TypedObjectRecord *) noexcept {}
#endif

struct ValidatedV8TypedReceiver {
  V8TypedObjectRecord *record = nullptr;
  Object *native_ptr = nullptr;
  GodotTSXEngineObjectV1 engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
};

struct V8ValidatedDisposalTicket {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *record = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  Object *object = nullptr;
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  bool detached_node_verified = false;
};

struct V8OwnedTypedRid {
  RID rid;
  V8TypedObjectArena *arena = nullptr;
  v8::Global<v8::Object> js_object;
  bool active = false;
};

struct V8TypedConstructorData {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  V8TypedObjectArena *arena = nullptr;
  uint32_t class_id = 0;
  std::string class_name;
  GodotTSXEngineClassV1 engine_class = nullptr;
  GodotTSXGeneratedDirectConstructor direct_constructor = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  bool is_refcounted = false;
  bool is_node = false;
  v8::Global<v8::Value> callback_token;
  v8::Global<v8::FunctionTemplate> function_template;
#endif
  v8::Global<v8::Object> prototype;
  bool prototype_configured = false;
  uint64_t callback_key = 0;
};

struct V8DirectTypedMethodData {
  uint32_t declaring_class_id = 0;
  uint32_t method_id = 0;
  GodotTSXTypedMethodThunk thunk = nullptr;
  const GodotTSXBoundNativeMethodPlan *native_plan = nullptr;
  GodotTSXTypedDirectObjectMethodThunk direct_required_object_thunk = nullptr;
  GodotTSXTypedDirectObjectMethodThunk direct_destructive_thunk = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedZeroArgScalarMethod direct_zero_arg_scalar;
  GodotTSXTypedSingleScalarArgVoidMethod direct_single_scalar_arg_void;
  // Registration-time semantic proof for Node parent mutation methods whose
  // receiver state is invariant and whose first required Object argument is
  // the only Node whose attached state can change.
  bool node_argument_post_call_state_projection = false;
#endif
  GodotTSXTypedDisposalMode disposal_mode = GodotTSXTypedDisposalMode::NONE;
  uint64_t packed_array_signature = 0;
  int required_argument_count = 0;
  int argument_count = 0;
  bool is_vararg = false;
  bool container_transaction = false;
};

struct V8DirectTypedMethodDispatchData {
  uint32_t class_id = 0;
  std::string js_name;
  const V8DirectTypedMethodData *method = nullptr;
  uint64_t callback_key = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Callback publication validity, not Object liveness or an identity cache.
  bool method_callback_active = false;
#endif
};

struct V8DirectTypedPropertyData {
  uint32_t class_id = 0;
  uint32_t declaring_class_id = 0;
  uint32_t property_id = 0;
  GodotTSXTypedPropertyThunk getter_thunk = nullptr;
  GodotTSXTypedPropertyThunk setter_thunk = nullptr;
  GodotTSXPackedArrayKind packed_array_kind = GodotTSXPackedArrayKind::NONE;
  GodotTSXTypedScalarKind scalar_kind = GodotTSXTypedScalarKind::NONE;
  GodotTSXTypedScalarPropertyGetter scalar_getter = nullptr;
  GodotTSXTypedScalarPropertySetter scalar_setter = nullptr;
  GodotTSXTypedFlatValueKind flat_value_kind = GodotTSXTypedFlatValueKind::NONE;
  GodotTSXTypedFlatPropertyGetter flat_getter = nullptr;
  GodotTSXTypedFlatPropertySetter flat_setter = nullptr;
  GodotTSXTypedNativeVariantPropertyGetter native_variant_getter = nullptr;
  GodotTSXTypedNativeVariantPropertySetter native_variant_setter = nullptr;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  GDExtensionMethodBindPtr fast_string_getter_mb = nullptr;
  GDExtensionMethodBindPtr fast_string_setter_mb = nullptr;
  const void *fast_scalar_getter_ptrcall = nullptr;
  const void *fast_scalar_setter_ptrcall = nullptr;
  uint8_t fast_string_plan_state = 0;
  bool fast_string_is_string_name = false;
#endif
};

struct V8DirectTypedPropertyDispatchData {
  uint32_t class_id = 0;
  std::string js_name;
  std::vector<V8DirectTypedPropertyData *> properties;
  uint64_t callback_key = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  uint8_t property_callback_active_mask = 0;
#endif
};

struct V8DirectTypedSignalData {
  uint32_t signal_id = 0;
  uint64_t callback_key = 0;
};

class V8DirectSignalCallableOwner;

struct V8DirectSignalReleaseNotice {
  std::shared_ptr<V8DirectSignalCallableOwner> owner;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  uint64_t owner_generation = 0;
};

class V8DirectSignalReleaseQueue {
public:
  bool enqueue(const V8DirectSignalReleaseNotice &notice) noexcept;
  void take_all(std::vector<V8DirectSignalReleaseNotice> &out_notices);
  void close() noexcept;
  size_t pending_count() const noexcept;
  bool has_approx_pending() const noexcept {
    return approx_pending.load(std::memory_order_acquire) != 0;
  }

private:
  mutable std::mutex mutex;
  std::vector<V8DirectSignalReleaseNotice> pending;
  std::atomic<size_t> approx_pending{0};
  bool accepting = true;
};

class V8DirectSignalCallableOwner
    : public std::enable_shared_from_this<V8DirectSignalCallableOwner> {
public:
  V8DirectSignalCallableOwner(
      const std::shared_ptr<V8DirectSignalReleaseQueue> &release_queue,
      uint32_t runtime_id,
      uint32_t generation,
      ObjectID object_id,
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t identity_token);

  bool retain_owner() noexcept;
  void release_owner() noexcept;
  void notify_if_unowned() noexcept;
  bool matches_released_generation(uint64_t expected_generation) const noexcept;

  uint32_t runtime_id() const noexcept;
  uint32_t record_generation() const noexcept;
  ObjectID object_id() const noexcept;
  uint32_t class_id() const noexcept;
  uint32_t signal_id() const noexcept;
  uint64_t identity_token() const noexcept;

private:
  bool make_release_notice_locked(V8DirectSignalReleaseNotice &out_notice);

  std::weak_ptr<V8DirectSignalReleaseQueue> release_queue;
  const uint32_t signal_runtime_id = 0;
  const uint32_t signal_record_generation = 0;
  const ObjectID signal_object_id;
  const uint32_t signal_class_id = 0;
  const uint32_t signal_member_id = 0;
  const uint64_t signal_identity_token = 0;
  mutable std::mutex mutex;
  uint64_t owner_count = 0;
  uint64_t owner_generation = 0;
};

struct V8DirectSignalConnectionLookupKey {
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  std::string callback_id;
  bool function_callback = false;

  bool operator==(const V8DirectSignalConnectionLookupKey &other) const;
};

struct V8DirectSignalConnectionLookupKeyHash {
  size_t operator()(const V8DirectSignalConnectionLookupKey &key) const noexcept;
};

struct V8DirectSignalConnectionCacheEntry {
  V8DirectSignalConnectionLookupKey lookup_key;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint32_t native_signal_id = 0;
  uint64_t identity_token = 0;
  std::shared_ptr<V8DirectSignalCallableOwner> callable_owner;
  v8::Global<v8::Function> callback_function;
};

struct V8DirectSignalLifecycleRequest {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  std::string callback_id;
  v8::Local<v8::Function> callback_function;
  std::shared_ptr<V8DirectSignalCallableOwner> callable_owner;
};

enum class V8DirectSignalLifecycleOperation : uint8_t {
  QUERY_CONNECTED = 0,
  CONNECT = 1,
  DISCONNECT = 2,
};

typedef GodotTSXTypedCallResult (*V8DirectSignalLifecycleHook)(
    void *user_data,
    V8DirectSignalLifecycleOperation operation,
    const V8DirectSignalLifecycleRequest &request);

enum class V8CachedName : uint8_t {
  X,
  Y,
  Z,
  W,
  R,
  G,
  B,
  A,
  GODOT_TYPE,
  TYPE_VECTOR2,
  TYPE_VECTOR2I,
  TYPE_VECTOR3,
  TYPE_VECTOR3I,
  TYPE_VECTOR4,
  TYPE_VECTOR4I,
  TYPE_QUATERNION,
  TYPE_COLOR,
  MODE,
  COUNT,
};

enum class V8NativeValuePrototype : uint8_t {
  VECTOR2,
  VECTOR2I,
  VECTOR3,
  VECTOR3I,
  VECTOR4,
  VECTOR4I,
  COLOR,
  RECT2,
  RECT2I,
  AABB,
  QUATERNION,
  PLANE,
  BASIS,
  TRANSFORM2D,
  TRANSFORM3D,
  PROJECTION,
  COUNT,
};

class V8TypedObjectArena {
#if GODOTTSX_ENABLE_TEST_PROBES
  friend struct V8RefNoticeProbe;
#endif
public:
  V8TypedObjectArena(v8::Isolate *isolate, GodotTSXTypedBindingRegistry *registry);
  ~V8TypedObjectArena();

  V8TypedObjectArena(const V8TypedObjectArena &) = delete;
  V8TypedObjectArena &operator=(const V8TypedObjectArena &) = delete;

  bool start_session(
      GodotTSXTypedBindingRegistry *registry,
      V8NativeVariantWrapperState *native_variant_wrapper_state);
  V8TypedObjectRecord *allocate(
      uint32_t class_id,
      uint64_t object_handle,
      bool owns_handle,
      Object *native_ptr,
      bool js_owned,
      bool identity_already_checked = false,
      V8TypedObjectRecord **out_existing_identity = nullptr,
      V8TypedObjectAllocationFailure *out_failure = nullptr,
      V8TypedObjectAllocationSource allocation_source =
          V8TypedObjectAllocationSource::UNVERIFIED_OBJECT);
  V8TypedObjectRecord *find_identity_record(Object *object);
#if GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_V8_PUBLIC_TARGET
  V8TypedObjectRecord *allocate_borrowed_non_ref_engine_object(
      uint32_t class_id, GodotTSXEngineObjectV1 engine_object,
      V8TypedCallbackAddressProof *out_address_proof = nullptr,
      bool prevalidated_non_ref = false,
      bool prevalidated_known_node = false);
  // Internal canonical/no-JS handoff. This only declines an optimization;
  // arbitrary tokens must keep the original full pin_record_for_js_turn.
  _FORCE_INLINE_ bool decline_turn_pin_after_canonical_admission(
      V8TypedObjectRecord *record) {
    if (js_turn_depth == 0 ||
        receiver_turn_pin_count < GODOTTSX_RECEIVER_TURN_PIN_MAX ||
        receiver_turn_pin_cleanup_needed || record->receiver_turn_pin_queued ||
        record->native_destroyed.load(std::memory_order_acquire)) {
      return false;
    }
    // A full unchanged live list cannot admit this previously validated record.
    // Select the original non-pin path, without repeating pin admission. This
    // grants no retention or liveness proof and does not release an existing pin.
  #if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_cleanup_skipped_count += 1;
    receiver_turn_pin_fallback_count += 1;
    receiver_turn_pin_capacity_bypass_count += 1;
  #endif
    return true;
  }
#endif
#endif
  V8TypedObjectRecord *find_engine_identity_record(
      GodotTSXEngineObjectV1 object);
#if GODOTTSX_ENABLE_TEST_PROBES
  void note_identity_mru_hit_for_probe() const noexcept {
    identity_map_lookup_count += 1;
#if GODOTTSX_NATIVE_CALL_SPEED
    identity_map_known_address_count += 1;
#else
    identity_map_address_lookup_count += 1;
#endif
    identity_map_hit_count += 1;
  }
#endif
  v8::MaybeLocal<v8::Object> find_identity(Object *object);
  bool bind_wrapper(V8TypedObjectRecord *record, v8::Local<v8::Object> wrapper
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
      );
#if GODOTTSX_NATIVE_CALL_SPEED
  bool bind_borrowed_non_ref_wrapper_after_allocation(
      V8TypedObjectRecord *record, v8::Local<v8::Object> wrapper);
  _FORCE_INLINE_ bool owns_record_with_proof_fast(
      const V8TypedObjectRecord *record,
      V8TypedCallbackAddressProof *address_proof) const {
    if (V8_LIKELY(address_proof != nullptr && address_proof->has(0) &&
                  record != nullptr)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      callback_address_reuse_count += 1;
#endif
      return true;
    }
    return owns_record(record, address_proof);
  }
  _FORCE_INLINE_ bool encode_admitted_record_locator_fast(
      const V8TypedObjectRecord *record, void *&out,
      const V8TypedCallbackAddressProof *address_proof = nullptr) const {
    if (V8_LIKELY(address_proof != nullptr && address_proof->has(0) &&
                  record != nullptr && is_owner_thread())) {
      constexpr uintptr_t fast_maximum =
          UINT32_MAX >> kV8TypedReceiverTokenAlignmentShift;
      const uintptr_t fast_index = record->arena_slot_ordinal;
      if (V8_LIKELY(fast_index > 0 && fast_index <= fast_maximum)) {
        out = reinterpret_cast<void *>((uintptr_t(arena_runtime_id) << 32) |
            (fast_index << kV8TypedReceiverTokenAlignmentShift) | uintptr_t(2));
        return true;
      }
    }
    return encode_record_locator(record, out, address_proof);
  }
  _FORCE_INLINE_ bool bind_admitted_wrapper_fast(
      V8TypedObjectRecord *record,
      v8::Local<v8::Object> wrapper,
      V8TypedCallbackAddressProof *address_proof) {
    if (V8_UNLIKELY(!is_owner_thread() ||
                    !owns_record_with_proof_fast(record, address_proof) ||
                    !record->active || !record->js_object.IsEmpty() ||
                    wrapper.IsEmpty())) {
      return false;
    }
    record->js_object.Reset(isolate, wrapper);
    record->awaiting_gc_release = false;
    wrapper_bind_count += 1;
    return true;
  }
  _FORCE_INLINE_ bool keep_wrapper_strong_after_bind(
      const V8TypedObjectRecord *record) const noexcept {
    if (V8_UNLIKELY(record == nullptr || !record->active)) {
      return false;
    }
    if (strong_non_ref_wrapper_policy &&
        record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        !record->direct_ref_retained) {
      return true;
    }
    if (record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
      return true;
    }
    if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        record->node_compatible && record->node_attached) {
      return true;
    }
    return record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
        (record->ref_external_reference ||
         (record->ref_transition_published.load(
              std::memory_order_acquire) >> 1) != record->ref_transition_consumed_count);
  }
#endif
  bool keep_wrapper_strong(const V8TypedObjectRecord *record
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
      ) const;
#if GODOTTSX_NATIVE_CALL_SPEED
  bool strong_non_ref_wrapper_policy_enabled() const noexcept {
    return strong_non_ref_wrapper_policy;
  }
  // Pre-call selector only. It grants no liveness, pin, identity, or native
  // state proof. Pair admission and the post-call strong check remain the
  // safety boundary.
  bool can_skip_strong_non_ref_post_call_state_query(
      const V8TypedReceiverTokenSnapshot &token) const noexcept {
    if (!strong_non_ref_wrapper_policy || !is_owner_thread() || disposed ||
        token.arena != this ||
        token.candidate == nullptr || token.runtime_epoch != arena_runtime_id ||
        token.generation == 0 || !owns_record(token.candidate)) {
      return false;
    }
    const V8TypedObjectRecord *record = token.candidate;
    return record->opaque.arena == this && record->opaque.registry == registry &&
        record->opaque.runtime_id == token.runtime_epoch &&
        record->opaque.generation == token.generation && record->active &&
        !record->finalization_complete &&
        !record->native_destroyed.load(std::memory_order_acquire) &&
        record->engine_object_host_binding_active.load(
            std::memory_order_acquire) &&
        record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        !record->direct_ref_retained && record->node_compatible &&
        record->host_object_key > 1;
  }
#endif
  bool resolve_record_pointer(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr,
      uint32_t proof_index = 0
#endif
      ) const;
#if GODOTTSX_NATIVE_CALL_SPEED
  bool acquire_invocation_lease(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation);
  // The caller must have completed resolve_record_pointer_after_callback_validation
  // in the same owner-thread callback without re-entering JS.  Keep the lease
  // increment and post-CAS ABA/native-destroy validation; omit only checks already
  // established by that admission boundary.
  bool acquire_invocation_lease_after_callback_validation(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation);
  bool invocation_lease_valid(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) const;
  void release_invocation_lease(V8TypedObjectRecord *record) noexcept;
  // Probe-only accounting for the callback-local receiver liveness proof.
#if GODOTTSX_ENABLE_TEST_PROBES
  void note_node_token_validation_after_callback();
#else
  // release 在调用方直接消除空诊断，不改变实际 liveness 校验。
  void note_node_token_validation_after_callback() {}
#endif
  // 仅供本次 V8 callback 上下文已验证的连续区间；receiver 仍须证明地址归属。
  bool resolve_record_pointer_after_callback_validation(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedCallbackAddressProof *address_proof = nullptr,
      uint32_t proof_index = 0,
      bool *out_turn_pinned = nullptr) const;
  _FORCE_INLINE_ bool resolve_record_pointer_after_callback_validation(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedCallbackAddressProof *address_proof,
      uint32_t proof_index,
      bool *out_turn_pinned) const;
  // Single-pass Fast API receiver locator decode + canonical liveness/identity
  // validation (same owner-thread, epoch, page-ownership, generation, active,
  // native-destroyed, and non-namespace checks without redundant struct copies).
  _FORCE_INLINE_ bool resolve_fast_api_receiver_direct(
      void *fast_locator,
      uint32_t generation,
      GodotTSXEngineObjectV1 &out_engine_ptr,
      GodotTSXTypedBindingRegistry *&out_registry,
      uint32_t &out_class_id) const noexcept;
  _FORCE_INLINE_ bool resolve_fast_api_receiver_direct_with_record(
      void *fast_locator,
      uint32_t generation,
      V8TypedObjectRecord *&out_record,
      GodotTSXEngineObjectV1 &out_engine_ptr,
      GodotTSXTypedBindingRegistry *&out_registry,
      uint32_t &out_class_id,
      uint32_t &out_epoch) const noexcept;
  _FORCE_INLINE_ bool fast_api_arena_admitted_for_direct_pair(
      uint32_t &out_epoch,
      GodotTSXTypedBindingRegistry *&out_registry) const noexcept {
    if (V8_UNLIKELY(!is_owner_thread() || disposed || generation_exhausted ||
                    registry == nullptr)) {
      return false;
    }
    out_epoch = arena_runtime_id;
    out_registry = registry;
    return true;
  }
  _FORCE_INLINE_ bool resolve_fast_api_object_on_admitted_arena(
      void *fast_locator,
      uint32_t generation,
      uint32_t current_epoch,
      GodotTSXTypedBindingRegistry *expected_registry,
      V8TypedObjectRecord *&out_record,
      GodotTSXEngineObjectV1 &out_engine_ptr,
      uint32_t &out_class_id) const noexcept;
  _FORCE_INLINE_ bool pin_admitted_fast_api_receiver_for_js_turn(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) noexcept;
  _FORCE_INLINE_ bool receiver_turn_pin_valid_fast(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) const noexcept;
  _FORCE_INLINE_ bool receiver_turn_pin_valid_on_owner_thread_fast(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) const noexcept;
  _FORCE_INLINE_ bool receiver_turn_record_seen_before_on_owner_thread_fast(
      V8TypedObjectRecord *record) noexcept;
  _FORCE_INLINE_ bool post_call_session_valid_on_owner_thread_fast(
      uint32_t captured_epoch) const noexcept {
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_context_validation_count += 1;
#endif
    return !disposed && registry != nullptr && !runtime_epoch_exhausted &&
        captured_epoch != 0 && captured_epoch == arena_runtime_id;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  void note_fast_api_direct_receiver_resolved_for_test(bool count_address_proof) const noexcept {
    if (count_address_proof) {
      callback_index_address_proof_count += 1;
      callback_address_reuse_count += 1;
    }
    receiver_resolve_count += 1;
  }
  void note_fast_api_turn_pin_admission_reuse_for_test() noexcept {
    receiver_turn_pin_admission_reuse_count += 1;
  }
#endif
#endif
  bool resolve_record_pointer_pair(
      V8TypedObjectRecord *first_candidate,
      uint32_t first_captured_epoch,
      uint32_t first_captured_generation,
      V8TypedResolveRole first_role,
      ValidatedV8TypedReceiver &out_first,
      V8TypedObjectRecord *second_candidate,
      uint32_t second_captured_epoch,
      uint32_t second_captured_generation,
      V8TypedResolveRole second_role,
      ValidatedV8TypedReceiver &out_second
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr,
      V8TypedCallPinDisposition *pin_disposition = nullptr,
      V8TypedPairContext callback_context = V8TypedPairContext::FULL
#endif
      ) const;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Same canonical admission, without constructing compatibility views.
  // Only the closed raw required-Object encoder consumes admitted records.
  bool admit_record_pointer_pair(
      V8TypedObjectRecord *first_candidate,
      uint32_t first_captured_epoch,
      uint32_t first_captured_generation,
      V8TypedResolveRole first_role,
      V8TypedObjectRecord *second_candidate,
      uint32_t second_captured_epoch,
      uint32_t second_captured_generation,
      V8TypedResolveRole second_role,
      V8TypedCallbackAddressProof *address_proof,
      V8TypedCallPinDisposition *pin_disposition,
      V8TypedPairContext callback_context = V8TypedPairContext::FULL) const;
#endif
  bool resolve_trusted_record_pointer(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
  bool resolve_trusted_record_pointer_after_callback_validation(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
#if GODOTTSX_NATIVE_CALL_SPEED
  _FORCE_INLINE_ bool resolve_trusted_record_pointer_after_callback_validation(
      const V8TypedReceiverTokenSnapshot &token,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
#endif
  V8StableCallbackSlot *activate_callback_slot(
      const V8CallbackIdentity &identity,
      void *payload);
  void tombstone_callback_slot(V8StableCallbackSlot *slot);
  void *resolve_callback_slot(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  void *resolve_trusted_callback_slot(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  // Metadata admission only; never establishes an Object address/liveness proof.
  _FORCE_INLINE_ bool registered_method_callback_epoch_valid(uint32_t captured_epoch) const {
#if GODOTTSX_NATIVE_CALL_SPEED
    const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
    if (owner) callback_context_validation_count += 1;
#endif
    return owner && !disposed && registry != nullptr && !runtime_epoch_exhausted &&
        captured_epoch != 0 && captured_epoch <= kV8TypedReceiverTokenMaxValue &&
        captured_epoch == arena_runtime_id;
#else
    return callback_context_valid(captured_epoch) && captured_epoch == arena_runtime_id;
#endif
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  bool encode_callback_slot_data(V8StableCallbackSlot *candidate, uint64_t &out) const;
  void *resolve_indexed_callback_slot(
      uint64_t token,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t *out_captured_epoch = nullptr) const;
#endif
  v8::Local<v8::ObjectTemplate> callback_data_template();
  GodotTSXTypedError validate(
      V8TypedObjectRecord *record,
      GodotTSXTypedBindingRegistry *expected_registry,
      Object *&out_object);
  bool ensure_handle(V8TypedObjectRecord *record);
  GodotTSXTypedError prepare_disposal_ticket(
      V8TypedObjectRecord *record,
      GodotTSXTypedBindingRegistry *expected_registry,
      V8ValidatedDisposalTicket &ticket);
  GodotTSXTypedError prepare_disposal_ticket(
      V8TypedObjectRecord *record,
      GodotTSXTypedBindingRegistry *expected_registry,
      uint32_t captured_runtime_id,
      uint32_t captured_generation,
      V8ValidatedDisposalTicket &ticket);
  bool commit_validated_disposal(const V8ValidatedDisposalTicket &ticket);
  V8ImmediateDisposalResult dispose_validated_receiver(
      V8TypedObjectRecord *record,
      uint32_t captured_runtime_id,
#if GODOTTSX_NATIVE_CALL_SPEED
      uint32_t captured_generation, V8TypedCallbackAddressProof *address_proof = nullptr,
      const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr);
#else
      uint32_t captured_generation);
#endif
  bool commit_validated_deferred_disposal(
      const V8ValidatedDisposalTicket &ticket,
      const std::function<GodotTSXTypedCallResult()> &destructive_action);
  bool dispose(V8TypedObjectRecord *record);
  void enqueue_gc_release(V8TypedObjectRecord *record);
  bool drain_native_destroy_queue_at_safepoint();
#if GODOTTSX_NATIVE_CALL_SPEED
  // Explicit free() may synchronously enqueue native-destroy notices for a
  // parent and its children. Keep identity revocation synchronous, but only
  // drain the owner-thread recycle queue once one record page is pending;
  // the normal JS safepoint still drains smaller batches.
  bool drain_native_destroy_queue_if_threshold_reached();
#endif
  bool drain_signal_release_queue_at_safepoint();
  bool drain_gc_queue_at_safepoint();
  bool refresh_js_owned_node_state(
      const V8TypedReceiverTokenSnapshot &token);
#if GODOTTSX_NATIVE_CALL_SPEED
  void begin_js_turn();
  void end_js_turn();
  bool js_turn_journal_active() const;
  _FORCE_INLINE_ void begin_js_turn_fast() noexcept {
    if (!is_owner_thread() || disposed || js_turn_depth == UINT32_MAX) return;
    if (js_turn_depth == 0) {
      node_state_journal_pressure_retry_allowed = true;
      if (js_turn_serial == UINT64_MAX) js_turn_serial = 1;
      else js_turn_serial += 1;
    }
    js_turn_depth += 1;
  }
  _FORCE_INLINE_ void begin_js_turn_on_owner_thread_fast() noexcept {
    if (V8_UNLIKELY(disposed || js_turn_depth == UINT32_MAX)) return;
    if (V8_LIKELY(js_turn_depth == 0)) {
      if (V8_UNLIKELY(!node_state_journal_pressure_retry_allowed)) {
        node_state_journal_pressure_retry_allowed = true;
      }
      if (V8_UNLIKELY(js_turn_serial == UINT64_MAX)) js_turn_serial = 1;
      else js_turn_serial += 1;
    }
    js_turn_depth += 1;
  }
  _NO_INLINE_ void release_receiver_turn_pins_fast_on_owner_thread();
  _FORCE_INLINE_ void end_js_turn_fast() {
    if (V8_UNLIKELY(!is_owner_thread() || js_turn_depth == 0)) return;
    js_turn_depth -= 1;
    if (V8_UNLIKELY(js_turn_depth == 0 && receiver_turn_pin_head != nullptr)) {
      release_receiver_turn_pins_fast_on_owner_thread();
    }
  }
  _FORCE_INLINE_ void end_js_turn_on_owner_thread_fast() {
    if (V8_UNLIKELY(js_turn_depth == 0)) return;
    js_turn_depth -= 1;
    if (V8_UNLIKELY(js_turn_depth == 0 && receiver_turn_pin_head != nullptr)) {
      release_receiver_turn_pins_fast_on_owner_thread();
    }
  }
  _FORCE_INLINE_ bool js_turn_journal_active_fast() const noexcept {
    return !disposed && js_turn_depth != 0 && is_owner_thread();
  }
  _FORCE_INLINE_ bool js_turn_journal_active_on_owner_thread_fast() const noexcept {
    return !disposed && js_turn_depth != 0;
  }
  // A turn admission pin is generic: the historical receiver-named wrappers
  // below remain as compatibility entry points, while object arguments may
  // reuse the same bounded owner-thread proof.
  bool pin_record_for_js_turn(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER,
      V8TypedCallbackAddressProof *address_proof = nullptr,
      uint32_t proof_index = 0);
  bool resolve_pinned_record_after_callback_validation(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER,
      V8TypedCallbackAddressProof *address_proof = nullptr,
      uint32_t proof_index = 0);
  bool pin_receiver_for_js_turn(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      V8TypedCallbackAddressProof *address_proof = nullptr);
  // The caller must have captured the token in the current entered callback.
  // Reuse only a pin that was established by a prior full admission in this
  // JS turn; any failed proof falls back to the full resolver in the caller.
  bool resolve_pinned_receiver_after_callback_validation(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      ValidatedV8TypedReceiver &out,
      V8TypedCallbackAddressProof *address_proof = nullptr);
  bool receiver_turn_pin_valid(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record) const;
  bool receiver_turn_record_seen_before(V8TypedObjectRecord *record);
  void release_receiver_turn_pin_on_owner_thread(
      V8TypedObjectRecord *record);
  void release_receiver_turn_pins_at_outermost_turn();
  bool mark_js_owned_node_state_dirty_after_validated_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      V8TypedCallbackAddressProof *address_proof = nullptr,
      uint32_t proof_index = 0);
  // A freshly JS-created Node is already strongly reachable for the current
  // entered turn.  Queue it in the existing bounded journal before wrapper
  // publication so construction does not perform a weak->strong round trip
  // when the first operation attaches it.  The safepoint still queries Host
  // state and decides the eventual weak/strong projection.
  bool retain_new_js_owned_node_for_js_turn(V8TypedObjectRecord *record,
      V8TypedCallbackAddressProof *address_proof = nullptr);
  bool flush_js_owned_node_state_journal_at_safepoint();
  void cancel_js_owned_node_state_journal(V8TypedObjectRecord *record);
  bool restore_js_owned_node_wrapper_root_on_owner_thread(
      V8TypedObjectRecord *record);
  // The caller must have resolved known_record in the current entered callback.
  // This reuses allocation ownership, never object liveness or generation.
  bool refresh_js_owned_node_state_after_validated_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record);
  bool project_js_owned_node_state_from_native_after_validated_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      V8TypedCallbackAddressProof *address_proof,
      uint32_t proof_index,
      const V8TypedReceiverTokenSnapshot *receiver_token = nullptr);
  // Strong non-Ref mode still validates the callback-local token after native
  // reentry, but has no weak/strong root projection to perform.
  bool accept_strong_non_ref_object_after_native_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      V8TypedCallbackAddressProof *address_proof,
      uint32_t proof_index) const;
  // Applies a synchronous Object Host observation returned by the optional
  // fused typed-host ptrcall.  The token/generation/native-destroyed checks
  // remain identical to the ordinary post-call path.
  bool apply_js_owned_node_state_after_fused_query(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      const GodotTSXObjectBindingStateV1 &state);
#if GODOTTSX_ENABLE_TEST_PROBES
  Dictionary trusted_call_boundary_self_test(V8TypedObjectRecord *record);
#endif
#endif
  bool refresh_js_owned_node_states_at_safepoint();
  _FORCE_INLINE_ bool has_pending_safepoint_work() const noexcept {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (!strong_non_ref_wrapper_policy &&
        (node_state_journal_head != nullptr || js_owned_node_head != nullptr || js_owned_node_count != 0)) {
      return true;
    }
#else
    if (js_owned_node_head != nullptr || js_owned_node_count != 0) return true;
#endif
    return pending_gc_head.load(std::memory_order_acquire) != nullptr ||
        pending_native_destroy_head.load(std::memory_order_acquire) != nullptr ||
        pending_ref_transition_head.load(std::memory_order_acquire) != nullptr ||
        rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
        !owned_rids.empty() ||
        (signal_release_queue != nullptr && signal_release_queue->has_approx_pending());
  }
  _FORCE_INLINE_ bool has_pending_fast_turn_safepoint_work() const noexcept {
    if (disposed) return true;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (!strong_non_ref_wrapper_policy &&
        (node_state_journal_head != nullptr || js_owned_node_head != nullptr || js_owned_node_count != 0)) {
      return true;
    }
#else
    if (js_owned_node_head != nullptr || js_owned_node_count != 0) return true;
#endif
    return pending_gc_head.load(std::memory_order_acquire) != nullptr ||
        pending_native_destroy_head.load(std::memory_order_acquire) != nullptr ||
        pending_ref_transition_head.load(std::memory_order_acquire) != nullptr ||
        rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
        !owned_rids.empty() ||
        (signal_release_queue != nullptr && signal_release_queue->has_approx_pending());
  }
  _FORCE_INLINE_ bool is_disposed_fast() const noexcept { return disposed; }
  _FORCE_INLINE_ bool has_clean_pre_call_safepoint_on_owner_thread_fast() const noexcept {
    if (V8_UNLIKELY(disposed)) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (V8_UNLIKELY(!strong_non_ref_wrapper_policy &&
        (node_state_journal_head != nullptr || js_owned_node_head != nullptr || js_owned_node_count != 0))) {
      return false;
    }
    return pending_gc_head.load(std::memory_order_acquire) == nullptr &&
        rejected_ref_transition_count.load(std::memory_order_acquire) == 0 &&
        pending_ref_transition_head.load(std::memory_order_acquire) == nullptr &&
        pending_native_destroy_head.load(std::memory_order_acquire) == nullptr &&
        owned_rids.empty() &&
        (signal_release_queue == nullptr || !signal_release_queue->has_approx_pending());
#else
    return false;
#endif
  }
  _FORCE_INLINE_ bool has_pending_fast_exit_gc_work() const noexcept {
    if (disposed) return true;
    return pending_gc_head.load(std::memory_order_acquire) != nullptr ||
        pending_native_destroy_head.load(std::memory_order_acquire) != nullptr ||
        pending_ref_transition_head.load(std::memory_order_acquire) != nullptr ||
        rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
        !owned_rids.empty() ||
        (signal_release_queue != nullptr && signal_release_queue->has_approx_pending());
  }
  _FORCE_INLINE_ bool refresh_js_owned_node_states_at_safepoint_fast() {
    if (!is_owner_thread() || disposed) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (strong_non_ref_wrapper_policy ||
        (node_state_journal_head == nullptr && js_owned_node_head == nullptr && js_owned_node_count == 0)) {
      return true;
    }
#if GODOTTSX_HAS_FAST_OS_THREAD_ID && GODOTTSX_PUBLIC_GDEXTENSION
    if (node_state_journal_head == nullptr &&
        verified_in_tree_scene_tree != nullptr &&
        verified_in_tree_node_count != 0 &&
        js_owned_node_count == verified_in_tree_node_count &&
        js_owned_node_head != nullptr &&
        engine_object_host_session != nullptr &&
        owner_os_thread_id != 0 &&
        owner_os_thread_id == g_godottsx_public_mt_tree_fast.main_os_thread_id &&
        g_godottsx_public_mt_tree_fast.watched_scene_tree == verified_in_tree_scene_tree &&
        g_godottsx_public_mt_tree_fast.watched_scene_tree_all_connected &&
        g_godottsx_public_mt_tree_fast.scene_tree_remove_epoch == verified_in_tree_remove_epoch &&
        (js_owned_node_list_mutation_serial + node_state_transition_count) ==
            verified_in_tree_mutation_serial &&
        native_destroy_enqueue_count.load(std::memory_order_acquire) ==
            verified_in_tree_destroy_serial &&
        (direct_native_release_count + engine_external_destroy_count) ==
            verified_in_tree_release_serial &&
        g_godottsx_public_mt_tree_fast.binding_unbind_epoch.load(std::memory_order_acquire) ==
            verified_in_tree_unbind_epoch) {
      ++node_state_journal_flush_serial;
#if GODOTTSX_ENABLE_TEST_PROBES
      node_cold_validation_count += verified_in_tree_node_count;
      node_state_cached_query_count += verified_in_tree_node_count;
#endif
      node_state_query_count += verified_in_tree_node_count;
      return true;
    }
#endif
#else
    if (js_owned_node_head == nullptr && js_owned_node_count == 0) return true;
#endif
    return refresh_js_owned_node_states_at_safepoint();
  }
  _FORCE_INLINE_ bool drain_gc_queue_at_safepoint_fast() {
    if (!is_owner_thread() || disposed) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (pending_gc_head.load(std::memory_order_acquire) == nullptr &&
        pending_native_destroy_head.load(std::memory_order_acquire) == nullptr &&
        pending_ref_transition_head.load(std::memory_order_acquire) == nullptr &&
        rejected_ref_transition_count.load(std::memory_order_acquire) == 0 &&
        owned_rids.empty() &&
        (signal_release_queue == nullptr || !signal_release_queue->has_approx_pending())) {
      return true;
    }
#endif
    return drain_gc_queue_at_safepoint();
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  _FORCE_INLINE_ bool drain_gc_queue_at_safepoint_deferred_native_destroy() {
    if (!is_owner_thread() || disposed) return false;
    if (pending_gc_head.load(std::memory_order_acquire) == nullptr &&
        rejected_ref_transition_count.load(std::memory_order_acquire) == 0 &&
        owned_rids.empty() &&
        (signal_release_queue == nullptr || !signal_release_queue->has_approx_pending())) {
      if (pending_ref_transition_head.load(std::memory_order_acquire) != nullptr &&
          !drain_ref_transition_queue_at_safepoint()) {
        return false;
      }
      if (pending_native_destroy_head.load(std::memory_order_acquire) == nullptr) {
        return true;
      }
      return drain_native_destroy_queue_if_threshold_reached();
    }
    return drain_gc_queue_at_safepoint();
  }
#endif
  bool get_or_assign_function_identity(
      v8::Local<v8::Function> function,
      uint64_t &out_identity_token);
  void set_signal_lifecycle_hook(
      V8DirectSignalLifecycleHook hook,
      void *user_data);
  const GodotTSXTypedCallResult &last_signal_lifecycle_failure() const;
  bool disconnect_signal_connections_for_record(V8TypedObjectRecord *record);
  bool disconnect_all_signal_connections();
  bool teardown();
  bool detach_for_isolate_dispose();
  Dictionary snapshot() const;
  _FORCE_INLINE_ GodotTSXTypedBindingRegistry *binding_registry() const noexcept {
    return is_owner_thread() && !disposed ? registry : nullptr;
  }
  bool is_generation_exhausted() const noexcept { return generation_exhausted; }
  void begin_external_v8_entry_fast() noexcept { ++active_external_v8_entry_depth; }
  void end_external_v8_entry_fast() noexcept { --active_external_v8_entry_depth; }
  bool has_active_external_v8_entry_fast() const noexcept { return active_external_v8_entry_depth != 0u; }
  static bool has_any_active_object_calls_fast() noexcept;
  bool is_record_busy_in_active_object_call(
      const V8TypedObjectRecord *record) const noexcept;
  bool is_validated_receiver_busy_in_active_object_call(
      V8TypedObjectRecord *record,
      uint32_t captured_runtime_id,
      uint32_t captured_generation
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
      ) const noexcept;
  void complete_deferred_recycle_after_active_object_call(
      V8TypedObjectRecord *record) noexcept;
#if GODOTTSX_ENABLE_TEST_PROBES
  static uint32_t active_object_call_scope_count_for_test() noexcept;
  void note_teardown_failure_stage(const char *stage);
  const String &teardown_failure_stage_for_test() const {
    return teardown_failure_stage;
  }
  void note_public_native_node_state_projection_try(
      uint32_t method_id, bool eligible);
  void note_builtin_method_call();
  void note_fast_api_method_result(bool dispatched);
  void note_fast_api_property_get_result(bool dispatched);
  void note_fast_api_property_set_result(bool dispatched);
  void fail_next_callback_slot_allocation_for_test();
  void fail_next_callback_membership_insert_for_test();
  void fail_next_callback_data_template_for_test();
  void fail_next_callback_data_object_for_test();
  void fail_next_identity_map_publication_for_test();
  void set_ref_release_hook_for_test(
      bool (*hook)(void *, V8TypedObjectRecord *), void *data);
  uint64_t last_identity_map_publication_failure_object_id_for_test() const {
    return last_identity_map_publication_failure_object_id;
  }
  void fail_callback_data_at_for_test(uint64_t callback_ordinal);
  bool consume_callback_data_object_failure_for_test();
#endif
  // Optional qualification belongs only to the unchanged record/arena in the
  // current wrapper publication or callback. It never proves native liveness.
#if GODOTTSX_NATIVE_CALL_SPEED
  bool encode_record_locator(const V8TypedObjectRecord *record, void *&out,
      const V8TypedCallbackAddressProof *address_proof = nullptr) const;
  bool capture_record_locator(void *payload, uint32_t generation,
      V8TypedReceiverTokenSnapshot &out) const;
  bool prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot &token,
      V8TypedCallbackAddressProof *proof, uint32_t proof_index = 0) const;
#endif
  bool owns_record(const V8TypedObjectRecord *record
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
      ) const;
#if defined(_WIN32) && defined(_M_X64)
  static _FORCE_INLINE_ uint32_t current_os_thread_id() noexcept {
    return __readgsdword(0x48);
  }
#elif defined(__ANDROID__) && defined(__LP64__)
  static _FORCE_INLINE_ uint32_t current_os_thread_id() noexcept {
    return static_cast<uint32_t>(gettid());
  }
#endif
  _FORCE_INLINE_ bool is_owner_thread() const noexcept {
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
    return owner_thread_is_godot_main_thread &&
        owner_os_thread_id != 0 &&
        current_os_thread_id() == owner_os_thread_id;
#else
    return owner_thread_is_godot_main_thread &&
        std::this_thread::get_id() == owner_thread;
#endif
  }
  _FORCE_INLINE_ uint32_t runtime_id() const noexcept {
    return arena_runtime_id;
  }
  const GodotTSXObjectHostV1 *engine_object_host_for_fused_call() const {
    return engine_object_host;
  }
  GodotTSXObjectHostSessionV1 engine_object_host_session_for_fused_call() const {
    return engine_object_host_session;
  }

  V8NativeVariantWrapperState *native_variant_state() const;
  v8::Local<v8::ObjectTemplate> find_object_template(uint32_t class_id) const;
  void cache_object_template(uint32_t class_id, v8::Local<v8::ObjectTemplate> object_template);
#if GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Object> find_object_boilerplate(uint32_t class_id) const;
  void cache_object_boilerplate(uint32_t class_id, v8::Local<v8::Object> boilerplate);
  bool object_boilerplate_clone_disabled() const noexcept { return boilerplate_clone_disabled; }
  void disable_object_boilerplate_clone() noexcept { boilerplate_clone_disabled = true; }
  uint8_t lookup_declared_non_ref_return_status(uint32_t class_id) const noexcept;
  void cache_declared_non_ref_return_status(uint32_t class_id, bool eligible);
  bool lookup_cached_borrowed_class_id(
      uintptr_t string_name_key,
      uint32_t &out_class_id,
      bool &out_known_node) const noexcept;
  void cache_borrowed_class_id(
      uintptr_t string_name_key,
      uint32_t class_id,
      bool known_node) noexcept;
#endif
  v8::Local<v8::ObjectTemplate> find_rid_template() const;
  void cache_rid_template(v8::Local<v8::ObjectTemplate> object_template);
  V8OwnedTypedRid *own_rid(const RID &rid);
  void release_rid(V8OwnedTypedRid *record);
  v8::Local<v8::Function> typed_array_values() const;
  void cache_typed_array_values(v8::Local<v8::Function> values);
  v8::Local<v8::Object> standard_object_prototype() const;
  void cache_standard_object_prototype(v8::Local<v8::Object> prototype);
  v8::Local<v8::Object> native_value_prototype(V8NativeValuePrototype type) const;
  void cache_native_value_prototype(
      V8NativeValuePrototype type,
      v8::Local<v8::Object> prototype);
  v8::Local<v8::String> cached_name(V8CachedName name, const char *text);
  bool string_name_from_v8(
      v8::Local<v8::String> value,
      StringName &out_value);
#if GODOTTSX_NATIVE_CALL_SPEED
  // Only for the fixed-prefix dispatch closure: its synchronous consumer
  // copies the name before any reentry and never reads this pointer again.
  // No insertion on a miss. Never use across getters or arbitrary ptrcalls.
  const StringName *borrow_cached_string_name_for_immediate_copy(
      v8::Local<v8::String> value);
  _FORCE_INLINE_ const StringName *borrow_cached_string_name_mru_fast(
      v8::Local<v8::String> value) const noexcept {
#if GODOTTSX_ENABLE_TEST_PROBES
    (void)value;
    return nullptr;
#else
    if (V8_UNLIKELY(!is_owner_thread() || disposed || isolate == nullptr ||
                    value.IsEmpty() || string_name_cache_lru.empty())) {
      return nullptr;
    }
    const StringNameCacheEntry &mru = string_name_cache_lru.back();
    return mru.key == value ? &mru.value : nullptr;
#endif
  }
  const String *find_string_input(v8::Local<v8::String> value, int hash);
  const String *find_string_input_pointer_fast(v8::Local<v8::String> value) noexcept;
  void store_string_input(
      v8::Local<v8::String> independent_key, int hash, const String &decoded);
#if GODOTTSX_ENABLE_TEST_PROBES
  void clear_string_input_cache_for_test();
#endif
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  Dictionary validation_phase_self_test(V8TypedObjectRecord *record);
  bool string_name_from_v8_for_test(
      v8::Local<v8::String> value,
      int identity_hash,
      StringName &out_value);
  void clear_string_name_cache_for_test();
#endif

  V8TypedConstructorData *own_constructor_data(
      uint32_t class_id,
      const char *class_name,
      GodotTSXGeneratedDirectConstructor direct_constructor = nullptr);
  V8TypedConstructorData *find_constructor_data(uint32_t class_id) const;
  V8TypedObjectRecord *construct_typed_object(V8TypedConstructorData *data
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
      , bool direct_receiver = false
#if GODOTTSX_PUBLIC_GDEXTENSION
      , V8TypedCallbackAddressProof *publication_address_proof = nullptr
#endif
#endif
      );
  Object *ensure_native_wrapper(V8TypedObjectRecord *record);
  bool abort_constructed_object(
      Object *object,
      V8TypedObjectRecord *expected_or_null = nullptr);
  bool abort_constructed_object(
      GodotTSXEngineObjectV1 object,
      V8TypedObjectRecord *expected_or_null = nullptr);
  V8DirectTypedMethodData *get_direct_method_data(
      uint32_t declaring_class_id,
      uint32_t method_id,
      GodotTSXTypedDirectObjectMethodThunk direct_required_object_thunk,
      GodotTSXTypedDirectObjectMethodThunk direct_destructive_thunk,
      GodotTSXTypedDisposalMode disposal_mode,
      int required_argument_count,
      int argument_count,
      bool is_vararg,
      const GodotTSXNativeMethodSpec *native_spec = nullptr,
      bool container_transaction = false);
  V8DirectTypedMethodDispatchData *get_direct_method_dispatch_data(
      uint32_t class_id,
      const char *js_name);
  bool add_direct_method_candidate(
      V8DirectTypedMethodDispatchData *dispatch,
      V8DirectTypedMethodData *method);
  V8DirectTypedPropertyData *get_direct_property_data(
      uint32_t class_id,
      uint32_t property_id,
      GodotTSXTypedScalarKind scalar_kind,
      GodotTSXTypedScalarPropertyGetter scalar_getter,
      GodotTSXTypedScalarPropertySetter scalar_setter,
      GodotTSXTypedFlatValueKind flat_value_kind,
      GodotTSXTypedFlatPropertyGetter flat_getter,
      GodotTSXTypedFlatPropertySetter flat_setter,
      GodotTSXTypedNativeVariantPropertyGetter native_variant_getter,
      GodotTSXTypedNativeVariantPropertySetter native_variant_setter);
  V8DirectTypedPropertyDispatchData *get_direct_property_dispatch_data(
      uint32_t class_id,
      const char *js_name);
  void add_direct_property_candidate(
      V8DirectTypedPropertyDispatchData *dispatch,
      V8DirectTypedPropertyData *property);
  V8DirectTypedSignalData *get_direct_signal_data(uint32_t signal_id);
  bool signal_connection_cache_hit(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0) const;
  bool find_signal_connection_identity(
      const V8TypedReceiverTokenSnapshot &receiver_token,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token,
      std::shared_ptr<V8DirectSignalCallableOwner> &out_callable_owner) const;
  std::shared_ptr<V8DirectSignalCallableOwner> create_signal_callable_owner(
      const V8TypedReceiverTokenSnapshot &receiver_token,
      uint32_t signal_id,
      uint64_t identity_token) const;
  void forget_signal_connection(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0);
  void remember_signal_connection(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0,
      const std::shared_ptr<V8DirectSignalCallableOwner> &callable_owner = nullptr,
      uint32_t native_signal_id = 0);
  void clear_signal_connection_cache_for_record(V8TypedObjectRecord *record);
  void clear_signal_connection_cache_for_record_cold(V8TypedObjectRecord *record);
  void clear_signal_connection_cache();

  _FORCE_INLINE_ bool fast_api_context_valid() const noexcept {
    return is_owner_thread() && !disposed && session_started &&
        registry != nullptr && !runtime_epoch_exhausted && !generation_exhausted;
  }

  _FORCE_INLINE_ static V8TypedObjectArena *from_isolate(v8::Isolate *isolate) noexcept {
    return isolate == nullptr ? nullptr : static_cast<V8TypedObjectArena *>(isolate->GetData(0));
  }

private:
#if GODOTTSX_NATIVE_CALL_SPEED
  bool prove_callback_record_address(
      const V8TypedObjectRecord *candidate,
      V8TypedCallbackAddressProof *address_proof,
      uint32_t proof_index) const;
  // Only immediately after canonical fields admission, with no reentry,
  // Host, pin publication or recycle boundary in between. Not a validator.
  bool turn_pin_matches_admitted_record(
      const V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) const;
#endif
  // 仅当前无重入片段的证明，不保存到 record、TLS 或 JS。
  enum class RecordValidationStage : uint8_t {
    FULL,
    CALLBACK_VALIDATED,
    TOKEN_VALIDATED,
  };
  bool record_context_valid(uint32_t captured_epoch, uint32_t captured_generation) const;
  bool callback_context_valid(uint32_t captured_epoch) const;
  bool allocation_context_valid() const;
#if GODOTTSX_NATIVE_CALL_SPEED
  template <bool ProjectOutput>
  bool resolve_record_pointer_pair_impl(
      V8TypedObjectRecord *first_candidate,
      uint32_t first_captured_epoch,
      uint32_t first_captured_generation,
      V8TypedResolveRole first_role,
      ValidatedV8TypedReceiver *out_first,
      V8TypedObjectRecord *second_candidate,
      uint32_t second_captured_epoch,
      uint32_t second_captured_generation,
      V8TypedResolveRole second_role,
      ValidatedV8TypedReceiver *out_second,
      V8TypedCallbackAddressProof *address_proof,
      V8TypedCallPinDisposition *pin_disposition,
      V8TypedPairContext callback_context) const;
  bool resolve_record_pointer_fields_to(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver *out_destination,
      V8TypedResolveRole role,
      RecordValidationStage stage) const;
  bool resolve_record_pointer_fields(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role,
      RecordValidationStage stage = RecordValidationStage::FULL) const {
    return resolve_record_pointer_fields_to(
        candidate, captured_epoch, captured_generation, &out, role, stage);
  }
#else
  bool resolve_record_pointer_fields(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role,
      RecordValidationStage stage = RecordValidationStage::FULL) const;
#endif
  void *resolve_callback_slot_fields(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  static constexpr size_t kRecordsPerPage = 256;
  _FORCE_INLINE_ V8TypedObjectRecord *pop_and_init_record_base(
      uint32_t class_id, uint64_t object_handle, Object *object,
      bool owns_handle, bool js_owned,
      bool engine_attached_constructor_reservation);
  V8TypedObjectRecord *allocate_in_valid_context(
      uint32_t class_id, uint64_t object_handle, bool owns_handle,
      Object *native_ptr, bool js_owned, bool identity_already_checked,
      V8TypedObjectRecord **out_existing_identity,
      V8TypedObjectAllocationFailure *out_failure,
      V8TypedObjectAllocationSource allocation_source);
#if GODOTTSX_NATIVE_CALL_SPEED
  struct RecordPageStorage {
    const V8TypedObjectArena *const owner;
    const size_t ordinal;
    V8TypedObjectRecord records[kRecordsPerPage];
    RecordPageStorage(const V8TypedObjectArena *p_owner, size_t p_ordinal)
        : owner(p_owner), ordinal(p_ordinal) {}
  };
  class RecordPage {
   public:
    RecordPage() = default;
    explicit RecordPage(RecordPageStorage *value) : storage(value) {}
    RecordPage(RecordPage &&) noexcept = default;
    RecordPage &operator=(RecordPage &&) noexcept = default;
    bool operator==(std::nullptr_t) const { return storage == nullptr; }
    V8TypedObjectRecord *get() const { return storage ? storage->records : nullptr; }
    V8TypedObjectRecord &operator[](size_t index) const { return storage->records[index]; }
    const RecordPageStorage *page_storage() const { return storage.get(); }
   private:
    std::unique_ptr<RecordPageStorage> storage;
  };
#else
  using RecordPage = std::unique_ptr<V8TypedObjectRecord[]>;
#endif

  struct RecordAddressRange {
    uintptr_t start = 0;
    uintptr_t end = 0;
    size_t slot_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
    const RecordPageStorage *page = nullptr;
#endif
  };

  bool make_signal_connection_lookup_key(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token,
      V8DirectSignalConnectionLookupKey &out_key) const;
  bool has_signal_connections_for_record(
      const V8TypedObjectRecord *record) const;
  void resume_deferred_gc_release_after_signal_connections_drained(
      V8TypedObjectRecord *record);
  void erase_signal_connection_entry(
      V8DirectSignalConnectionCacheEntry *entry);
  bool is_terminal_signal_connection_entry(
      const V8DirectSignalConnectionCacheEntry *entry) const;
  struct SignalDisconnectTransaction {
    std::vector<V8DirectSignalConnectionCacheEntry *> connected_before;
  };
  GodotTSXTypedCallResult call_signal_lifecycle_operation(
      V8DirectSignalConnectionCacheEntry *entry,
      V8DirectSignalLifecycleOperation operation,
      bool *out_connected = nullptr);
  bool begin_signal_disconnect_transaction(
      const std::vector<V8DirectSignalConnectionCacheEntry *> &entries,
      SignalDisconnectTransaction &transaction);
  bool begin_signal_disconnect_transaction_for_record(
      V8TypedObjectRecord *record,
      SignalDisconnectTransaction &transaction);
  bool begin_signal_disconnect_transaction_for_record_cold(
      V8TypedObjectRecord *record,
      SignalDisconnectTransaction &transaction);
  bool rollback_signal_disconnect_transaction(
      const SignalDisconnectTransaction &transaction,
      const GodotTSXTypedCallResult &primary_error);
  bool restore_signal_connection(
      V8DirectSignalConnectionCacheEntry *entry,
      GodotTSXTypedCallResult &out_error);
  void set_signal_lifecycle_failure(
      const GodotTSXTypedCallResult &primary_error,
      const std::vector<GodotTSXTypedCallResult> &rollback_errors);
  void clear_signal_lifecycle_failure();

  struct ObjectTemplateCacheEntry {
    uint32_t class_id = 0;
    v8::Global<v8::ObjectTemplate> object_template;
  };

  struct EngineIdentityEntry {
    V8TypedObjectRecord *record = nullptr;
    uint32_t runtime_id = 0;
    uint32_t generation = 0;
  };
  // The identity contract is still an external pointer map with weak Runtime
  // records.  Only the storage is different: open-addressed slots are reused
  // after erase, so object churn does not allocate one STL node per publish.
  // All callers keep engine_identity_mutex, and lookup copies the entry before
  // releasing that lock; no slot reference escapes the critical section.
  class EngineIdentityMap {
  public:
    using value_type = std::pair<uintptr_t, EngineIdentityEntry>;

    enum class PutResult : uint8_t {
      FAILED = 0,
      INSERTED = 1,
      UPDATED = 2,
#if GODOTTSX_NATIVE_CALL_SPEED
      UNCHANGED = 3,
#endif
    };

    bool lookup(uintptr_t key, EngineIdentityEntry &out) const noexcept;
    PutResult insert_or_assign(
        uintptr_t key, const EngineIdentityEntry &value) noexcept;
    bool replace_existing(
        uintptr_t key, const EngineIdentityEntry &value) noexcept;
#if GODOTTSX_NATIVE_CALL_SPEED
    using ReplacementAllowed = bool (*)(
        const EngineIdentityEntry &, void *) noexcept;
    PutResult publish_if(
        uintptr_t key, const EngineIdentityEntry &value,
        ReplacementAllowed replacement_allowed, void *context) noexcept;
#endif
    bool erase_if_matches(
        uintptr_t key,
        V8TypedObjectRecord *record,
        uint32_t runtime_id,
        uint32_t generation) noexcept;
    bool empty() const noexcept { return live_count == 0; }
    size_t size() const noexcept { return live_count; }
    size_t bucket_count() const noexcept { return slots.size(); }
    size_t tombstone_count() const noexcept { return tombstones; }
    size_t storage_bytes() const noexcept;
    void swap(EngineIdentityMap &other) noexcept;

  private:
    enum : uint8_t {
      SLOT_EMPTY = 0,
      SLOT_OCCUPIED = 1,
      SLOT_TOMBSTONE = 2,
    };
    struct Slot {
      uintptr_t key = 0;
      EngineIdentityEntry value;
      uint8_t state = SLOT_EMPTY;
    };

    static constexpr size_t kNpos = static_cast<size_t>(-1);
    static size_t hash_key(uintptr_t key) noexcept;
    static size_t normalized_capacity(size_t requested) noexcept;
    static bool place_in_slots(
        std::vector<Slot> &target,
        uintptr_t key,
        const EngineIdentityEntry &value) noexcept;
    size_t find_index(uintptr_t key) const noexcept;
#if GODOTTSX_NATIVE_CALL_SPEED
    struct PublicationProbe {
      size_t index = kNpos;
      bool found = false;
    };
    PublicationProbe probe_for_publication(uintptr_t key) const noexcept;
#endif
    bool rehash(size_t requested_capacity) noexcept;
    bool ensure_insert_capacity() noexcept;

    std::vector<Slot> slots;
    size_t live_count = 0;
    size_t tombstones = 0;
  };

  bool allocate_page();
  // Records published to free_list have this complete non-V8 state reset.
  // Keeping the invariant at the cold recycle boundary lets allocation only
  // write values that depend on the new object/constructor.
  void reset_record_for_free_list(
      V8TypedObjectRecord *record,
      uint32_t generation);
  bool owns_record_address(const V8TypedObjectRecord *record) const;
  bool open_engine_object_host_session();
  bool begin_engine_object_host_close();
  bool finish_engine_object_host_close();
  V8TypedObjectRecord *find_native_identity_record(Object *object) const;
  V8TypedObjectRecord *lookup_engine_identity_record(
      GodotTSXEngineObjectV1 object) const;
  bool publish_engine_identity_record(V8TypedObjectRecord *record
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *address_proof = nullptr
#endif
      );
  bool erase_engine_identity_record(
      V8TypedObjectRecord *record,
      uintptr_t object_key,
      uint32_t runtime_id,
      uint32_t generation,
      bool native_free) noexcept;
  void erase_engine_identity_record(V8TypedObjectRecord *record) noexcept;
  bool engine_identity_map_empty() const;
  V8StableCallbackSlot *activate_callback_slot_with_hash(
      const V8CallbackIdentity &identity,
      uint64_t logical_hash,
      void *payload);
  bool attach_engine_object_host_binding(
      V8TypedObjectRecord *record,
      GDExtensionObjectPtr owner,
      bool fresh_non_ref_node = false) noexcept;
  bool detach_engine_object_host_binding(
      V8TypedObjectRecord *record,
      bool *identity_revoked = nullptr) noexcept;
  bool release_retained_refcounted_through_host(
      GodotTSXEngineObjectV1 object,
      V8TypedObjectRecord *expected_or_null,
      bool &out_native_destroyed,
      bool *identity_revoked = nullptr) noexcept;
  bool release_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool recycle);
  bool explicitly_destroy_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
#if GODOTTSX_NATIVE_CALL_SPEED
      bool recycle, const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr);
#else
      bool recycle);
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  // Private, callback-local admission only; never survives a user/Host call.
  enum class RawDestroyAdmission : uint8_t { FULL, EXPLICIT_RECEIVER };
#endif
  bool destroy_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool recycle,
      bool explicit_destroy
#if GODOTTSX_NATIVE_CALL_SPEED
      , RawDestroyAdmission admission = RawDestroyAdmission::FULL,
      const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr
#endif
      );
  void enqueue_native_destroy(V8TypedObjectRecord *record) noexcept;
  static void engine_object_host_enqueue_native_free(
      void *runtime,
      GodotTSXObjectRecordV1 record,
      GodotTSXEngineObjectV1 object) noexcept;
  static void engine_object_host_enqueue_ref_transition(
      void *runtime,
      GodotTSXObjectRecordV1 record,
      uint8_t referenced) noexcept;
  void accept_engine_object_host_native_free(
      V8TypedObjectRecord *record,
      GodotTSXEngineObjectV1 object) noexcept;
  void accept_engine_object_host_ref_transition(
      V8TypedObjectRecord *record,
      bool referenced) noexcept;
  void enqueue_ref_transition(V8TypedObjectRecord *record) noexcept;
  static void ref_gc_prologue(
      v8::Isolate *isolate, v8::GCType type,
      v8::GCCallbackFlags flags, void *data);
  bool drain_ref_transition_queue_at_safepoint(bool retired_only = false);
  bool set_refcounted_wrapper_external_reference_on_owner_thread(
      V8TypedObjectRecord *record,
      bool referenced);
  bool query_and_apply_js_owned_node_state(
      V8TypedObjectRecord *record);
  bool query_and_apply_js_owned_node_state_in_valid_context(
      V8TypedObjectRecord *record);
  bool refresh_js_owned_node_state_after_address_validation(
      const V8TypedReceiverTokenSnapshot &token);
  bool set_js_owned_node_attached_on_owner_thread(
      V8TypedObjectRecord *record,
      bool attached);
  void link_js_owned_node_record(V8TypedObjectRecord *record);
  void unlink_js_owned_node_record(V8TypedObjectRecord *record);
  bool rollback_failed_allocation_on_owner_thread(V8TypedObjectRecord *record);
  // Fast owner-thread retirement for an externally destroyed record whose
  // callback already revoked identity and whose record owns no remaining
  // Host, V8, signal, handle or reference obligation. Returns false when the
  // general release state machine is still required.
  bool retire_externally_destroyed_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool address_already_owned = false,
      bool caller_has_handle_scope = false);
  void invalidate_external_object_on_owner_thread(
      V8TypedObjectRecord *record,
      bool address_already_owned = false,
      bool caller_has_handle_scope = false);
  bool release_record_on_owner_thread(V8TypedObjectRecord *record, bool recycle);
  bool release_validated_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool detached_node_verified = false);
  bool release_validated_direct_native_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle);
  bool retire_validated_deferred_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool signal_connections_prepared = false);
  bool finalize_record_release_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool record_membership_validated = false,
      bool detached_node_verified = false);
#if GODOTTSX_NATIVE_CALL_SPEED
  void tombstone_host_binding_before_release(V8TypedObjectRecord *record,
      const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr,
      bool callback_receiver_admitted = false);
#else
  void tombstone_host_binding_before_release(V8TypedObjectRecord *record);
#endif
  // Clear old wrapper tokens before Reset/recycling (I3). This does not replace
  // production liveness/generation checks during the native-free queue window.
#if GODOTTSX_NATIVE_CALL_SPEED
  void clear_published_receiver_token(V8TypedObjectRecord *record,
      const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr,
      bool caller_has_handle_scope = false,
      bool callback_receiver_admitted = false);
#else
  void clear_published_receiver_token(V8TypedObjectRecord *record);
#endif
  void try_recycle_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool identity_revoked = false,
      bool already_detached_and_cleared = false);
  void recycle_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool identity_revoked = false,
      bool already_detached_and_cleared = false);
  static bool validate_lifetime_guard(
      const GodotTSXTypedObjectLifetimeGuard &guard) noexcept;
  GodotTSXTypedObjectLifetimeGuard make_lifetime_guard(
      V8TypedObjectRecord *record) const noexcept;
  void reset_runtime_caches();
  void clear_string_name_cache();
  bool string_name_from_v8_with_identity_hash(
      v8::Local<v8::String> value,
      int identity_hash,
      StringName &out_value);
  void tombstone_callback_slots();
  static constexpr size_t kStringNameCacheCapacity = 512;
  static constexpr int kStringNameCacheMaximumKeyLength = 256;
  struct StringNameCacheEntry {
    int identity_hash = 0;
    v8::Global<v8::String> key;
    StringName value;
  };
  using StringNameCacheList = std::list<StringNameCacheEntry>;
  using StringNameCacheIterator = StringNameCacheList::iterator;
  v8::Isolate *isolate = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  V8NativeVariantWrapperState *native_variant_wrapper_state = nullptr;
  uint32_t arena_runtime_id = 0;
  std::thread::id owner_thread;
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
  uint32_t owner_os_thread_id = 0;
#endif
  bool owner_thread_is_godot_main_thread = false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Optional Windows PC compatibility policy. The default remains weak
  // detached-wrapper collection with Node state projection.
  bool strong_non_ref_wrapper_policy = false;
#endif
  std::vector<RecordPage> pages;
  std::vector<RecordAddressRange> record_address_ranges;
  std::vector<V8TypedObjectRecord *> free_list;
  const GodotTSXObjectHostV1 *engine_object_host = nullptr;
  GodotTSXObjectHostSessionV1 engine_object_host_session = nullptr;
  // 唯一外部 identity 索引；map 不持有新的 Global，也不 pin native 对象。
  // 锁内只访问索引/POD，禁止调用 Host、Godot、V8 或用户代码。
  mutable V8ArenaFastMutex engine_identity_mutex;
  EngineIdentityMap engine_identity_records;
  uint64_t identity_map_peak_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  mutable uint64_t identity_map_lookup_count = 0;
  mutable uint64_t identity_map_hit_count = 0;
  mutable uint64_t identity_map_miss_count = 0;
  mutable uint64_t identity_map_rejected_entry_count = 0;
  uint64_t identity_map_publish_count = 0;
  uint64_t identity_map_erase_count = 0;
  uint64_t identity_map_erase_attempt_count = 0;
  uint64_t identity_map_native_free_erase_count = 0;
  uint64_t identity_map_native_free_callback_count = 0;
  uint64_t identity_map_direct_proof_count = 0;
  uint64_t identity_map_detach_inactive_attempt_count = 0;
  uint64_t identity_map_raw_fallback_attempt_count = 0;
  uint64_t identity_map_replaced_tombstone_count = 0;
  uint64_t identity_map_publication_failure_count = 0;
#endif
  std::atomic<uint64_t> rejected_ref_transition_count{0};
  std::atomic<V8TypedObjectRecord *> pending_ref_transition_head{nullptr};
  std::atomic<uint64_t> pending_ref_transition_count{0};
  std::atomic<uint64_t> ref_transition_enqueue_count{0};
  uint64_t ref_transition_drain_count = 0;
  V8TypedObjectRecord *js_owned_node_head = nullptr;
  uint64_t js_owned_node_count = 0;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  uint64_t js_owned_node_list_mutation_serial = 0;
  void *verified_in_tree_scene_tree = nullptr;
  uint64_t verified_in_tree_unbind_epoch = 0;
  uint64_t verified_in_tree_remove_epoch = 0;
  uint64_t verified_in_tree_node_count = 0;
  uint64_t verified_in_tree_mutation_serial = 0;
  uint64_t verified_in_tree_destroy_serial = 0;
  uint64_t verified_in_tree_release_serial = 0;
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8 && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  uint64_t js_owned_node_list_link_count = 0;
  uint64_t js_owned_node_list_unlink_count = 0;
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  static constexpr size_t GODOTTSX_NODE_STATE_JOURNAL_MAX = 64;
  bool enqueue_node_state_for_admitted_record(
      V8TypedObjectRecord *record, uint32_t runtime_id, uint32_t generation);
  void retire_attached_node_journal_entries_on_pressure();
  V8TypedObjectRecord *node_state_journal_head = nullptr;
  size_t node_state_journal_count = 0;
  uint64_t node_state_journal_flush_serial = 0;
  // Scheduling only: failed/sparse scans must not become MAX queries per call.
  // Never use this bit as an ownership, root, liveness or generation proof.
  bool node_state_journal_pressure_retry_allowed = true;
  static constexpr size_t GODOTTSX_RECEIVER_TURN_PIN_MAX = 64;
  V8TypedObjectRecord *receiver_turn_pin_head = nullptr;
  size_t receiver_turn_pin_count = 0;
  // Work scheduling only, never a liveness/identity proof. Owner thread sets
  // this after finalizing a pinned record; an unchanged full live list must
  // fall back without rescanning every call.
  bool receiver_turn_pin_cleanup_needed = false;
  uint32_t js_turn_depth = 0;
  uint64_t js_turn_serial = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t receiver_turn_pin_acquire_count = 0;
  uint64_t receiver_turn_pin_reuse_count = 0;
  uint64_t receiver_turn_pin_fallback_count = 0;
  uint64_t receiver_turn_pin_release_count = 0;
  uint64_t receiver_turn_pin_peak_count = 0;
  uint64_t receiver_turn_pin_admission_reuse_count = 0;
  uint64_t receiver_turn_pin_cleanup_scan_count = 0;
  uint64_t receiver_turn_pin_cleanup_visited_count = 0;
  uint64_t receiver_turn_pin_cleanup_skipped_count = 0;
#if GODOTTSX_V8_PUBLIC_TARGET
  uint64_t receiver_turn_pin_capacity_bypass_count = 0;
#endif
  uint64_t node_state_journal_enqueue_count = 0;
  uint64_t node_state_journal_newborn_enqueue_count = 0;
  uint64_t node_state_journal_flush_count = 0;
  uint64_t node_state_journal_cancel_count = 0;
  uint64_t node_state_journal_fallback_count = 0;
  uint64_t node_state_journal_pressure_scan_count = 0;
  uint64_t node_state_journal_pressure_visited_count = 0;
  uint64_t node_state_journal_pressure_retired_count = 0;
#endif
#endif
  uint64_t node_state_query_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t node_state_cached_query_count = 0;
#endif
  uint64_t node_state_transition_count = 0;
  uint64_t node_state_query_failure_count = 0;
  uint64_t direct_native_release_count = 0;
  uint64_t direct_native_release_confirmation_miss_count = 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  uint64_t public_admitted_node_destroy_count = 0;
  uint64_t public_deferred_node_ancestry_count = 0;
  uint64_t public_fresh_non_ref_node_attach_count = 0;
  uint64_t public_native_node_state_projection_registration_count = 0;
  uint64_t public_native_node_state_projection_registration_reject_count = 0;
  uint64_t public_native_node_state_projection_try_count = 0;
  uint64_t public_native_node_state_projection_try_eligible_count = 0;
  uint64_t public_native_node_state_projection_token_reject_count = 0;
  uint64_t public_native_node_state_projection_proof_reject_count = 0;
  uint64_t public_native_node_state_projection_record_reject_count = 0;
  uint64_t public_native_node_state_projection_arena_reject_count = 0;
  uint64_t public_native_node_state_projection_generation_reject_count = 0;
  uint64_t public_native_node_state_projection_liveness_reject_count = 0;
  uint64_t public_native_node_state_projection_host_reject_count = 0;
  uint64_t public_native_node_state_projection_ownership_reject_count = 0;
  uint64_t public_native_node_state_projection_creation_reject_count = 0;
  uint64_t public_native_node_state_projection_node_reject_count = 0;
  uint64_t public_native_node_state_projection_native_ptr_reject_count = 0;
  uint64_t public_native_node_state_projection_cast_reject_count = 0;
  uint64_t public_native_node_state_projection_setter_reject_count = 0;
  uint64_t public_native_node_state_projection_attempt_count = 0;
  uint64_t public_native_node_state_projection_count = 0;
#endif
  std::atomic<V8TypedObjectRecord *> pending_gc_head{nullptr};
  std::atomic<uint64_t> pending_gc_release_count{0};
  std::atomic<V8TypedObjectRecord *> pending_native_destroy_head{nullptr};
  std::atomic<uint64_t> pending_native_destroy_count{0};
  std::atomic<uint64_t> native_destroy_enqueue_count{0};
  std::vector<std::unique_ptr<ObjectTemplateCacheEntry>> object_templates;
#if GODOTTSX_NATIVE_CALL_SPEED
  static constexpr size_t kFastObjectTemplateCacheLimit = 4096;
  static constexpr size_t kBorrowedClassIdCacheSlots = 64;
  struct BorrowedClassIdCacheEntry {
    uintptr_t string_name_key = 0;
    uint32_t class_id = 0;
    bool known_node = false;
  };
  std::vector<v8::Global<v8::ObjectTemplate>> fast_object_templates;
  std::vector<v8::Global<v8::Object>> fast_object_boilerplates;
  bool boilerplate_clone_disabled = false;
  std::vector<V8TypedConstructorData *> fast_constructor_data;
  std::vector<uint8_t> fast_declared_non_ref_return_status;
  BorrowedClassIdCacheEntry borrowed_class_id_cache[kBorrowedClassIdCacheSlots] = {};
#endif
  v8::Global<v8::ObjectTemplate> rid_template;
  std::vector<std::unique_ptr<V8OwnedTypedRid>> owned_rids;
  v8::Global<v8::Function> typed_array_values_function;
  v8::Global<v8::Object> standard_object_prototype_object;
  v8::Global<v8::Object> native_value_prototypes[size_t(V8NativeValuePrototype::COUNT)];
  v8::Global<v8::String> cached_names[size_t(V8CachedName::COUNT)];
  StringNameCacheList string_name_cache_lru;
  std::unordered_multimap<int, StringNameCacheIterator> string_name_cache_index;
#if GODOTTSX_NATIVE_CALL_SPEED
  using StringInputCache = GodotTSXImmutableTextCache<
      v8::Global<v8::String>, String, 512>;
  StringInputCache string_input_cache;
#endif
  std::vector<std::unique_ptr<V8TypedConstructorData>> constructor_data;
  std::vector<std::unique_ptr<V8DirectTypedMethodData>> direct_method_data;
  std::vector<std::unique_ptr<V8DirectTypedMethodDispatchData>> direct_method_dispatch_data;
  std::vector<std::unique_ptr<V8DirectTypedPropertyData>> direct_property_data;
  std::vector<std::unique_ptr<V8DirectTypedPropertyDispatchData>> direct_property_dispatch_data;
  std::vector<std::unique_ptr<V8DirectTypedSignalData>> direct_signal_data;
  std::vector<std::unique_ptr<V8StableCallbackSlot>> callback_slots;
  std::unordered_set<V8StableCallbackSlot *> callback_slot_membership;
  v8::Global<v8::ObjectTemplate> stable_callback_data_template;
  v8::Global<v8::Context> runtime_context;
  v8::Global<v8::Private> function_identity_private;
  V8DirectSignalLifecycleHook signal_lifecycle_hook = nullptr;
  void *signal_lifecycle_user_data = nullptr;
  GodotTSXTypedCallResult signal_lifecycle_failure;
  std::shared_ptr<V8DirectSignalReleaseQueue> signal_release_queue =
      std::make_shared<V8DirectSignalReleaseQueue>();
  std::unordered_map<
      V8DirectSignalConnectionLookupKey,
      std::unique_ptr<V8DirectSignalConnectionCacheEntry>,
      V8DirectSignalConnectionLookupKeyHash> signal_connection_cache;
  std::unordered_map<
      V8DirectSignalCallableOwner *,
      V8DirectSignalConnectionCacheEntry *> signal_connection_cache_by_owner;
  std::unordered_map<
      V8TypedObjectRecord *,
      std::unordered_set<V8DirectSignalConnectionCacheEntry *>>
      signal_connection_cache_by_record;
  uint64_t active_record_count = 0;
  uint64_t record_allocation_count = 0;
  uint64_t record_reuse_count = 0;
  uint64_t explicit_dispose_count = 0;
  uint64_t gc_release_count = 0;
  uint64_t native_destroy_count = 0;
  uint64_t ref_release_count = 0;
  uint64_t direct_native_record_count = 0;
  uint64_t direct_ref_retain_count = 0;
  uint64_t direct_ref_release_count = 0;
  uint64_t lazy_handle_bind_count = 0;
  uint64_t lazy_handle_release_count = 0;
  uint64_t engine_external_destroy_count = 0;
  uint64_t native_destroy_drain_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  uint64_t native_destroy_deferred_drain_count = 0;
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t external_destroy_fast_path_count = 0;
  uint64_t external_destroy_fast_path_reject_counts[9] = {};
#endif
  uint64_t wrapper_bind_count = 0;
  uint64_t receiver_token_clear_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  String teardown_failure_stage;
  mutable uint64_t receiver_resolve_count = 0;
  mutable uint64_t record_context_validation_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  mutable uint64_t callback_address_first_lookup_count = 0;
  mutable uint64_t callback_index_address_proof_count = 0;
  mutable uint64_t callback_address_reuse_count = 0;
#endif
  mutable uint64_t callback_context_validation_count = 0;
  mutable uint64_t allocation_context_validation_count = 0;
  uint64_t node_token_validation_count = 0;
  uint64_t node_token_address_lookup_count = 0;
  uint64_t node_post_call_known_address_count = 0;
  mutable uint64_t identity_map_address_lookup_count = 0;
  mutable uint64_t identity_map_known_address_count = 0;
  uint64_t node_cold_validation_count = 0;
  mutable uint64_t object_argument_resolve_count = 0;
  mutable uint64_t secondary_receiver_validate_count = 0;
  uint64_t builtin_method_call_count = 0;
  uint64_t fast_api_method_call_count = 0;
  uint64_t fast_api_method_reject_count = 0;
  uint64_t fast_api_property_get_count = 0;
  uint64_t fast_api_property_get_reject_count = 0;
  uint64_t fast_api_property_set_count = 0;
  uint64_t fast_api_property_set_reject_count = 0;
  uint64_t string_name_cache_hit_count = 0;
  uint64_t string_name_cache_miss_count = 0;
  uint64_t string_name_cache_eviction_count = 0;
  uint64_t string_name_cache_hash_collision_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  uint64_t string_name_cache_borrow_hit_count = 0;
#endif
#endif
  uint64_t signal_connection_cache_peak_count = 0;
  uint64_t signal_connection_cache_insert_count = 0;
  uint64_t signal_connection_cache_erase_count = 0;
  uint64_t callback_slot_reuse_count = 0;
  uint64_t callback_slot_hash_collision_count = 0;
  bool runtime_epoch_exhausted = false;
  bool generation_exhausted = false;
#if GODOTTSX_ENABLE_TEST_PROBES
  bool fail_next_callback_slot_allocation = false;
  bool fail_next_callback_membership_insert = false;
  bool fail_next_callback_data_template = false;
  bool fail_next_callback_data_object = false;
  bool fail_next_identity_map_publication = false;
  bool (*ref_release_hook_for_test)(void *, V8TypedObjectRecord *) = nullptr;
  void *ref_release_hook_data_for_test = nullptr;
  uint64_t last_identity_map_publication_failure_object_id = 0;
  uint64_t fail_callback_data_ordinal = 0;
  uint64_t callback_data_attempt_count = 0;
#endif
  bool disposed = false;
  bool session_started = false;
  bool teardown_completed = false;
  bool detached_for_isolate_dispose = false;
  uint16_t active_external_v8_entry_depth = 0;
};

#if defined(_MSC_VER) && defined(_M_X64) && defined(NDEBUG) && \
    GODOTTSX_WITH_V8 && GODOTTSX_RUNTIME_VARIANT_V8 && \
    GODOTTSX_NATIVE_CALL_SPEED && !GODOTTSX_ENABLE_TEST_PROBES && \
    !GODOTTSX_SHIPPING && !GODOTTSX_DIRECT_GDEXTENSION_CALL && \
    !GODOTTSX_NATIVE_VARIANT_VALUE_FAST
static_assert(
    sizeof(V8TypedObjectArena) == 3400,
    "V8TypedObjectArena speed-release x64 size contract (3400 bytes) changed; review cache-line layout.");
#endif

#if GODOTTSX_NATIVE_CALL_SPEED
inline V8TypedReceiverTokenSnapshot::V8TypedReceiverTokenSnapshot(
    V8TypedObjectArena *owner, V8TypedObjectRecord *record,
    uint32_t epoch, uint32_t serial)
    : arena(owner),
      candidate(owner != nullptr && owner->is_owner_thread() && owner->owns_record(record)
          ? record : nullptr),
      runtime_epoch(epoch), generation(serial) {}

inline bool V8TypedObjectArena::capture_record_locator(
    void *payload, uint32_t generation, V8TypedReceiverTokenSnapshot &out) const {
  using Token = V8TypedReceiverTokenSnapshot;
  // Reject foreign threads before reading the session's mutable epoch too.
  if (!is_owner_thread()) {
    out = Token();
    return false;
  }
  out = Token(const_cast<V8TypedObjectArena *>(this), nullptr,
      arena_runtime_id, generation, Token::AddressOwned{});
  // Owner admission precedes page-vector access. Address is not liveness.
  const uintptr_t encoded = reinterpret_cast<uintptr_t>(payload);
  const uintptr_t alignment_mask = kV8TypedReceiverTokenAlignment - 1;
  if (encoded == 0) return false;
  if ((encoded & alignment_mask) == 0) {
    auto *record = static_cast<V8TypedObjectRecord *>(payload);
    if (!owns_record_address(record)) return false;
    out = Token(const_cast<V8TypedObjectArena *>(this), record,
        arena_runtime_id, generation, Token::AddressOwned{});
    return true;
  }
  if ((encoded & alignment_mask) != 2 ||
      uint32_t(encoded >> 32) != arena_runtime_id) return false;
  const uintptr_t ordinal = uint32_t(encoded) >> kV8TypedReceiverTokenAlignmentShift;
  if (ordinal == 0) return false;
  const uintptr_t index = ordinal - 1;
  const size_t page_index = index / kRecordsPerPage;
  if (page_index >= pages.size()) return false;
  const RecordPageStorage *page = pages[page_index].page_storage();
  if (page == nullptr || page->owner != this || page->ordinal != page_index) return false;
  out = Token(const_cast<V8TypedObjectArena *>(this),
      const_cast<V8TypedObjectRecord *>(&page->records[index % kRecordsPerPage]),
      arena_runtime_id, generation, Token::AddressOwned{});
  return true;
}

inline bool V8TypedObjectArena::prove_wrapper_token_address(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedCallbackAddressProof *proof, uint32_t proof_index) const {
  if (proof == nullptr || proof_index >= 32 || token.arena != this ||
      token.candidate == nullptr) return false;
  // Non-null immutable tokens already own their address in this arena.
  // Generation/native-free/type checks still belong to canonical validation.
  if (proof_index == 0) {
    proof->receiver_page_start = 0;
    proof->receiver_page_end = 0;
    proof->receiver_page = nullptr;
  }
  proof->mask |= uint32_t(1) << proof_index;
#if GODOTTSX_ENABLE_TEST_PROBES
  callback_index_address_proof_count += 1;
#endif
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::resolve_record_pointer_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index,
    bool *out_turn_pinned) const {
  if (V8_UNLIKELY(token.arena != this || token.candidate != candidate ||
      candidate == nullptr || generation_exhausted ||
      captured_epoch != arena_runtime_id || captured_generation == 0 ||
      captured_generation > kV8TypedReceiverTokenMaxValue ||
      address_proof == nullptr || proof_index >= 32)) {
    return resolve_record_pointer_after_callback_validation(
        candidate, captured_epoch, captured_generation, out,
        address_proof, proof_index, out_turn_pinned);
  }
  if (!address_proof->has(proof_index)) {
    address_proof->mask |= (uint32_t(1) << proof_index);
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_index_address_proof_count += 1;
#endif
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  callback_address_reuse_count += 1;
  receiver_resolve_count += 1;
#endif
  V8TypedObjectRecord *record = candidate;
  if (V8_UNLIKELY(!record->active || record->opaque.arena != this ||
      record->opaque.registry != registry ||
      record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire))) {
    out = ValidatedV8TypedReceiver();
    if (out_turn_pinned != nullptr) *out_turn_pinned = false;
    return false;
  }
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (V8_UNLIKELY(namespace_record
          ? (record->opaque.class_id != 0 || record->opaque.native_ptr != nullptr ||
             record->opaque.engine_object_ptr != nullptr)
          : (record->opaque.class_id == 0 ||
             record->opaque.engine_object_ptr == nullptr))) {
    out = ValidatedV8TypedReceiver();
    if (out_turn_pinned != nullptr) *out_turn_pinned = false;
    return false;
  }
  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
  if (out_turn_pinned != nullptr) {
    *out_turn_pinned = js_turn_depth != 0 && !record->finalization_complete &&
        record->receiver_turn_pin_queued &&
        record->receiver_turn_pin_runtime_id == captured_epoch &&
        record->receiver_turn_pin_generation == captured_generation;
  }
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::resolve_trusted_record_pointer_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role) const {
  V8TypedObjectRecord *record = token.candidate;
  if (V8_UNLIKELY(token.arena != this || record == nullptr ||
      generation_exhausted || token.runtime_epoch != arena_runtime_id ||
      token.generation == 0 || role != V8TypedResolveRole::RECEIVER)) {
    return resolve_trusted_record_pointer_after_callback_validation(
        token.candidate, token.runtime_epoch, token.generation, out, role);
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_resolve_count += 1;
#endif
  if (V8_UNLIKELY(!record->active || record->opaque.arena != this ||
      record->opaque.registry != registry ||
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire))) {
    out = ValidatedV8TypedReceiver();
    return false;
  }
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (V8_UNLIKELY(namespace_record
          ? (record->opaque.class_id != 0 || record->opaque.native_ptr != nullptr ||
             record->opaque.engine_object_ptr != nullptr)
          : (record->opaque.class_id == 0 ||
             record->opaque.engine_object_ptr == nullptr))) {
    out = ValidatedV8TypedReceiver();
    return false;
  }
  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::resolve_fast_api_receiver_direct_with_record(
    void *fast_locator,
    uint32_t generation,
    V8TypedObjectRecord *&out_record,
    GodotTSXEngineObjectV1 &out_engine_ptr,
    GodotTSXTypedBindingRegistry *&out_registry,
    uint32_t &out_class_id,
    uint32_t &out_epoch) const noexcept {
  // Reject foreign threads before reading mutable session epoch or page vector.
  if (V8_UNLIKELY(!is_owner_thread() || disposed || generation_exhausted)) {
    return false;
  }
  if (V8_UNLIKELY(generation == 0 || generation > kV8TypedReceiverTokenMaxValue)) {
    return false;
  }
  const uint32_t current_epoch = arena_runtime_id;
  const uintptr_t encoded = reinterpret_cast<uintptr_t>(fast_locator);
  const uintptr_t alignment_mask = kV8TypedReceiverTokenAlignment - 1;
  V8TypedObjectRecord *record = nullptr;
  if (V8_LIKELY((encoded & alignment_mask) == 2)) {
    if (V8_UNLIKELY(uint32_t(encoded >> 32) != current_epoch)) return false;
    const uintptr_t ordinal = uint32_t(encoded) >> kV8TypedReceiverTokenAlignmentShift;
    if (V8_UNLIKELY(ordinal == 0)) return false;
    const uintptr_t index = ordinal - 1;
    const size_t page_index = index / kRecordsPerPage;
    if (V8_UNLIKELY(page_index >= pages.size())) return false;
    const RecordPageStorage *page = pages[page_index].page_storage();
    if (V8_UNLIKELY(page == nullptr || page->owner != this || page->ordinal != page_index)) {
      return false;
    }
    record = const_cast<V8TypedObjectRecord *>(&page->records[index % kRecordsPerPage]);
  } else if ((encoded & alignment_mask) == 0 && encoded != 0) {
    record = static_cast<V8TypedObjectRecord *>(fast_locator);
    if (V8_UNLIKELY(!owns_record_address(record))) return false;
  } else {
    return false;
  }
  if (V8_UNLIKELY(!record->active || record->opaque.arena != this ||
      record->opaque.registry != registry || registry == nullptr ||
      record->opaque.runtime_id != current_epoch ||
      record->opaque.generation != generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT ||
      record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr)) {
    return false;
  }
  out_record = record;
  out_engine_ptr = record->opaque.engine_object_ptr;
  out_registry = record->opaque.registry;
  out_class_id = record->opaque.class_id;
  out_epoch = current_epoch;
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::resolve_fast_api_object_on_admitted_arena(
    void *fast_locator,
    uint32_t generation,
    uint32_t current_epoch,
    GodotTSXTypedBindingRegistry *expected_registry,
    V8TypedObjectRecord *&out_record,
    GodotTSXEngineObjectV1 &out_engine_ptr,
    uint32_t &out_class_id) const noexcept {
  if (V8_UNLIKELY(generation == 0 || generation > kV8TypedReceiverTokenMaxValue)) {
    return false;
  }
  const uintptr_t encoded = reinterpret_cast<uintptr_t>(fast_locator);
  const uintptr_t alignment_mask = kV8TypedReceiverTokenAlignment - 1;
  V8TypedObjectRecord *record = nullptr;
  if (V8_LIKELY((encoded & alignment_mask) == 2)) {
    if (V8_UNLIKELY(uint32_t(encoded >> 32) != current_epoch)) return false;
    const uintptr_t ordinal = uint32_t(encoded) >> kV8TypedReceiverTokenAlignmentShift;
    if (V8_UNLIKELY(ordinal == 0)) return false;
    const uintptr_t index = ordinal - 1;
    const size_t page_index = index / kRecordsPerPage;
    if (V8_UNLIKELY(page_index >= pages.size())) return false;
    const RecordPageStorage *page = pages[page_index].page_storage();
    if (V8_UNLIKELY(page == nullptr || page->owner != this || page->ordinal != page_index)) {
      return false;
    }
    record = const_cast<V8TypedObjectRecord *>(&page->records[index % kRecordsPerPage]);
  } else if ((encoded & alignment_mask) == 0 && encoded != 0) {
    record = static_cast<V8TypedObjectRecord *>(fast_locator);
    if (V8_UNLIKELY(!owns_record_address(record))) return false;
  } else {
    return false;
  }
  if (V8_UNLIKELY(!record->active || record->opaque.arena != this ||
      record->opaque.registry != expected_registry ||
      record->opaque.runtime_id != current_epoch ||
      record->opaque.generation != generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT ||
      record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr)) {
    return false;
  }
  out_record = record;
  out_engine_ptr = record->opaque.engine_object_ptr;
  out_class_id = record->opaque.class_id;
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::resolve_fast_api_receiver_direct(
    void *fast_locator,
    uint32_t generation,
    GodotTSXEngineObjectV1 &out_engine_ptr,
    GodotTSXTypedBindingRegistry *&out_registry,
    uint32_t &out_class_id) const noexcept {
  V8TypedObjectRecord *unused_record = nullptr;
  uint32_t unused_epoch = 0;
  return resolve_fast_api_receiver_direct_with_record(
      fast_locator, generation, unused_record, out_engine_ptr, out_registry, out_class_id, unused_epoch);
}

_FORCE_INLINE_ bool V8TypedObjectArena::pin_admitted_fast_api_receiver_for_js_turn(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) noexcept {
  // Called immediately after resolve_fast_api_receiver_direct_with_record proved
  // owner thread, !disposed, page ownership, active, epoch, generation, and
  // !native_destroyed. Keep finalization_complete, js_turn_depth, and 64-cap checks.
  if (V8_UNLIKELY(js_turn_depth == 0 || record->finalization_complete ||
      captured_epoch == 0 || captured_generation == 0)) {
    return false;
  }
  if (record->receiver_turn_pin_queued) {
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_reuse_count += 1;
#endif
    return record->receiver_turn_pin_runtime_id == captured_epoch &&
        record->receiver_turn_pin_generation == captured_generation;
  }
  if (V8_UNLIKELY(receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX)) {
    return false;
  }
  record->receiver_turn_pin_runtime_id = captured_epoch;
  record->receiver_turn_pin_generation = captured_generation;
  record->receiver_turn_pin_previous = nullptr;
  record->receiver_turn_pin_next = receiver_turn_pin_head;
  if (receiver_turn_pin_head != nullptr) {
    receiver_turn_pin_head->receiver_turn_pin_previous = record;
  }
  receiver_turn_pin_head = record;
  record->receiver_turn_pin_queued = true;
  receiver_turn_pin_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_turn_pin_acquire_count += 1;
  if (receiver_turn_pin_count > receiver_turn_pin_peak_count) {
    receiver_turn_pin_peak_count = receiver_turn_pin_count;
  }
#endif
  return true;
}

_FORCE_INLINE_ bool V8TypedObjectArena::receiver_turn_pin_valid_fast(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) const noexcept {
  return js_turn_journal_active_fast() && record != nullptr &&
      captured_epoch == arena_runtime_id && captured_generation != 0 &&
      record->receiver_turn_pin_queued &&
      record->receiver_turn_pin_runtime_id == captured_epoch &&
      record->receiver_turn_pin_generation == captured_generation &&
      record->opaque.arena == this &&
      record->opaque.runtime_id == captured_epoch &&
      record->opaque.generation == captured_generation &&
      record->active && !record->finalization_complete &&
      !record->native_destroyed.load(std::memory_order_acquire);
}

_FORCE_INLINE_ bool V8TypedObjectArena::receiver_turn_pin_valid_on_owner_thread_fast(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) const noexcept {
  return js_turn_journal_active_on_owner_thread_fast() && record != nullptr &&
      captured_epoch == arena_runtime_id && captured_generation != 0 &&
      record->receiver_turn_pin_queued &&
      record->receiver_turn_pin_runtime_id == captured_epoch &&
      record->receiver_turn_pin_generation == captured_generation &&
      record->opaque.arena == this &&
      record->opaque.runtime_id == captured_epoch &&
      record->opaque.generation == captured_generation &&
      record->active && !record->finalization_complete &&
      !record->native_destroyed.load(std::memory_order_acquire);
}

_FORCE_INLINE_ bool V8TypedObjectArena::receiver_turn_record_seen_before_on_owner_thread_fast(
    V8TypedObjectRecord *record) noexcept {
  if (V8_UNLIKELY(!js_turn_journal_active_on_owner_thread_fast() ||
                  record == nullptr)) {
    return false;
  }
  if (record->receiver_turn_seen_serial == js_turn_serial) return true;
  record->receiver_turn_seen_serial = js_turn_serial;
  return false;
}
#endif
struct V8ActiveObjectCallParticipantEntry {
  const V8TypedObjectArena *arena;
  const V8TypedObjectRecord *record;
};

static constexpr size_t kMaxActiveObjectCallParticipants = 256;

struct V8ActiveObjectCallTlsState {
  uint32_t active_scopes;
  uint32_t participant_count;
  V8ActiveObjectCallParticipantEntry participants[kMaxActiveObjectCallParticipants];
};

extern thread_local V8ActiveObjectCallTlsState g_v8_active_object_call_tls;

_FORCE_INLINE_ bool V8TypedObjectArena::has_any_active_object_calls_fast() noexcept {
  return g_v8_active_object_call_tls.active_scopes != 0u;
}

// Compact inline 2-record active-call pin for hot single-Object method paths.
// Mirrors ScopedV8ActiveObjectCallPin(arena, first, second) semantics exactly
// without zero-initializing the 18-slot inline array or jumping into cold code.
class ScopedV8ActiveObjectCallPairPin final {
 public:
  _FORCE_INLINE_ ScopedV8ActiveObjectCallPairPin(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *first,
      V8TypedObjectRecord *second) noexcept {
    if (V8_UNLIKELY(arena == nullptr)) return;
    V8ActiveObjectCallTlsState &tls = g_v8_active_object_call_tls;
    uint32_t stack_count = tls.participant_count;
    uint8_t pushed = 0;
    if (V8_LIKELY(first != nullptr &&
                  first->active_object_call_pin_count != UINT16_MAX)) {
      first->active_object_call_pin_count += 1;
      first_ = first;
      if (V8_LIKELY(stack_count < kMaxActiveObjectCallParticipants)) {
        tls.participants[stack_count] = {arena, first};
      }
      stack_count += 1;
      pushed += 1;
    }
    if (V8_LIKELY(second != nullptr &&
                  second->active_object_call_pin_count != UINT16_MAX)) {
      second->active_object_call_pin_count += 1;
      second_ = second;
      if (V8_LIKELY(stack_count < kMaxActiveObjectCallParticipants)) {
        tls.participants[stack_count] = {arena, second};
      }
      stack_count += 1;
      pushed += 1;
    }
    if (V8_LIKELY(pushed != 0u)) {
      arena_ = arena;
      pushed_ = pushed;
      tls.participant_count = stack_count;
      tls.active_scopes += 1u;
    }
  }
  ScopedV8ActiveObjectCallPairPin(const ScopedV8ActiveObjectCallPairPin &) = delete;
  ScopedV8ActiveObjectCallPairPin &operator=(
      const ScopedV8ActiveObjectCallPairPin &) = delete;
  _FORCE_INLINE_ ~ScopedV8ActiveObjectCallPairPin() noexcept {
    reset();
  }

  _FORCE_INLINE_ void reset() noexcept {
    if (V8_UNLIKELY(pushed_ == 0u)) return;
    V8ActiveObjectCallTlsState &tls = g_v8_active_object_call_tls;
    const uint32_t pushed = pushed_;
    pushed_ = 0u;
    if (V8_LIKELY(pushed <= tls.participant_count)) {
      tls.participant_count -= pushed;
    } else {
      tls.participant_count = 0u;
    }
    if (V8_LIKELY(tls.active_scopes != 0u)) {
      tls.active_scopes -= 1u;
    }
    V8TypedObjectArena *const arena = arena_;
    V8TypedObjectRecord *const second = second_;
    V8TypedObjectRecord *const first = first_;
    arena_ = nullptr;
    second_ = nullptr;
    first_ = nullptr;
    if (V8_LIKELY(second != nullptr && second->active_object_call_pin_count != 0u)) {
      second->active_object_call_pin_count -= 1;
      if (V8_UNLIKELY(second->active_object_call_pin_count == 0u &&
                      second->finalization_complete &&
                      second->recycle_requested && arena != nullptr)) {
        arena->complete_deferred_recycle_after_active_object_call(second);
      }
    }
    if (V8_LIKELY(first != nullptr && first->active_object_call_pin_count != 0u)) {
      first->active_object_call_pin_count -= 1;
      if (V8_UNLIKELY(first->active_object_call_pin_count == 0u &&
                      first->finalization_complete &&
                      first->recycle_requested && arena != nullptr)) {
        arena->complete_deferred_recycle_after_active_object_call(first);
      }
    }
  }

 private:
  V8TypedObjectArena *arena_ = nullptr;
  V8TypedObjectRecord *first_ = nullptr;
  V8TypedObjectRecord *second_ = nullptr;
  uint8_t pushed_ = 0u;
};

class ScopedV8ActiveObjectCallPin final {
 public:
  ScopedV8ActiveObjectCallPin() = default;
  ScopedV8ActiveObjectCallPin(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *first,
      V8TypedObjectRecord *second) noexcept {
    pin_pair(arena, first, second);
  }
  ScopedV8ActiveObjectCallPin(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *const *records,
      size_t count) noexcept {
    pin_many(arena, records, count);
  }
  ScopedV8ActiveObjectCallPin(const ScopedV8ActiveObjectCallPin &) = delete;
  ScopedV8ActiveObjectCallPin &operator=(const ScopedV8ActiveObjectCallPin &) = delete;
  ~ScopedV8ActiveObjectCallPin() {
    reset();
  }

  void pin_pair(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *first,
      V8TypedObjectRecord *second) noexcept;
  void pin_many(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *const *records,
      size_t count) noexcept;
  void reset() noexcept;

 private:
  static constexpr size_t kInlineCapacity = 18;
  V8TypedObjectArena *arena_ = nullptr;
  V8TypedObjectRecord *pinned_records_[kInlineCapacity] = {};
  uint32_t pinned_count_ = 0;
  uint32_t thread_stack_pushed_ = 0;
};

V8TypedObjectArena *create_v8_typed_object_arena(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry);
bool teardown_v8_typed_object_arena(V8TypedObjectArena *arena);
bool destroy_v8_typed_object_arena(V8TypedObjectArena *arena);

#endif

} // namespace godot
