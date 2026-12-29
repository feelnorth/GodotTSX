#include "v8_typed_object_arena.h"

#include "../../generated/godot_typed_binding_ids.h"

#if defined(GODOTTSX_WITH_V8)

#include "../../core/godottsx_public_gdextension.h"

#if GODOTTSX_NATIVE_CALL_SPEED
#include "../../generated/godot_typed_bindings.h"
#if GODOTTSX_V8_PUBLIC_TARGET
#include <godot_cpp/godot.hpp>
#endif
#endif

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <iterator>
#include <limits>
#include <new>

namespace godot {

namespace {

#if GODOTTSX_NATIVE_CALL_SPEED
// Cold admission for immutable fixed-method metadata, before data reuse or
// publication. The hot callback still validates every dynamic object and argc.
bool v8_native_method_metadata_matches(
    const GodotTSXNativeMethodSpec &spec,
    uint32_t declaring_class_id, uint32_t method_id,
    int required_argument_count, int argument_count, bool is_vararg,
    GodotTSXTypedDisposalMode disposal_mode, bool container_transaction) {
  if (declaring_class_id == 0 || method_id == 0 ||
      spec.declaring_class_id != declaring_class_id || spec.method_id != method_id ||
      spec.signature == nullptr || spec.engine_descriptor == nullptr ||
      required_argument_count < 0 || argument_count < 0 || is_vararg ||
      disposal_mode != GodotTSXTypedDisposalMode::NONE || container_transaction) return false;
  const auto &signature = *spec.signature;
  const auto &descriptor = *spec.engine_descriptor;
  if (signature.argument_count > GODOTTSX_TYPED_MAX_ARGS ||
      spec.required_argument_count > signature.argument_count ||
      uint32_t(required_argument_count) != spec.required_argument_count ||
      uint32_t(argument_count) != signature.argument_count ||
      spec.default_count != signature.argument_count - spec.required_argument_count ||
      (signature.argument_count != 0 && signature.arguments == nullptr) ||
      descriptor.struct_size < sizeof(GodotTSXEngineTypedMethodDescriptorV1) ||
      descriptor.is_static != 0 || descriptor.argument_count != signature.argument_count ||
      descriptor.return_kind != signature.return_type.kind ||
      (signature.argument_count != 0 && descriptor.argument_kinds == nullptr) ||
      (spec.default_count != 0 && spec.defaults == nullptr)) return false;
  for (uint32_t index = 0; index < signature.argument_count; ++index) {
    if (signature.arguments[index].kind != descriptor.argument_kinds[index]) return false;
  }
  for (uint32_t index = 0; index < spec.default_count; ++index) {
    const auto &value = spec.defaults[index];
    if (value.argument_index != spec.required_argument_count + index ||
        value.initialize == nullptr || value.initialize_storage == nullptr) return false;
  }
  return true;
}
#endif

static_assert(
    kV8TypedReceiverTokenAlignment != 0 &&
        (kV8TypedReceiverTokenAlignment &
         (kV8TypedReceiverTokenAlignment - 1)) == 0,
    "aligned receiver payload requires power-of-two pointer alignment");
static_assert(
    (uintptr_t(1) << kV8TypedReceiverTokenAlignmentShift) ==
        kV8TypedReceiverTokenAlignment,
    "receiver payload alignment shift must match pointer alignment");
static_assert(
    sizeof(uintptr_t) * 8 >=
        sizeof(uint32_t) * 8 + kV8TypedReceiverTokenAlignmentShift,
    "uintptr_t must retain every uint32_t bit plus alignment encoding bits");

std::atomic<uint64_t> next_v8_typed_object_runtime_epoch{1};
std::atomic<uint64_t> next_v8_function_identity_token{1};

struct DirectNativeReleaseContext {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *record = nullptr;
  uintptr_t owner_key = 0;
  bool *identity_revoked = nullptr;
  DirectNativeReleaseContext *previous = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  const v8::FunctionCallbackInfo<v8::Value> *callback_scope = nullptr;
#endif
};

thread_local DirectNativeReleaseContext *active_direct_native_release = nullptr;

constexpr uint64_t REF_TRANSITION_STATE_MASK = UINT64_C(1);
constexpr uint64_t REF_TRANSITION_MAX_COUNT = UINT64_MAX >> 1;

uint64_t ref_transition_count(uint64_t published) {
  return published >> 1;
}

bool publish_ref_transition(
    std::atomic<uint64_t> &published,
    bool referenced) noexcept {
  uint64_t current = published.load(std::memory_order_acquire);
  while (ref_transition_count(current) < REF_TRANSITION_MAX_COUNT) {
    const uint64_t next =
        ((ref_transition_count(current) + 1) << 1) |
        (referenced ? REF_TRANSITION_STATE_MASK : 0);
    if (published.compare_exchange_weak(
            current,
            next,
            std::memory_order_release,
            std::memory_order_acquire)) {
      return true;
    }
  }
  return false;
}


uint32_t allocate_runtime_epoch() {
  uint64_t cursor = next_v8_typed_object_runtime_epoch.load(
      std::memory_order_relaxed);
  while (cursor >= 1 && cursor <= kV8TypedReceiverTokenMaxValue) {
    const uint64_t next = cursor + 1;
    if (next_v8_typed_object_runtime_epoch.compare_exchange_weak(
            cursor,
            next,
            std::memory_order_relaxed,
            std::memory_order_relaxed)) {
      return uint32_t(cursor);
    }
  }
  return 0;
}

bool allocate_v8_function_identity_token(uint64_t &out_token) {
  out_token = 0;
  uint64_t cursor = next_v8_function_identity_token.load(
      std::memory_order_relaxed);
  while (cursor != 0) {
    const uint64_t next = cursor == UINT64_MAX ? 0 : cursor + 1;
    if (next_v8_function_identity_token.compare_exchange_weak(
            cursor,
            next,
            std::memory_order_relaxed,
            std::memory_order_relaxed)) {
      out_token = cursor;
      return true;
    }
  }
  return false;
}

bool advance_generation(uint32_t value, uint32_t &out_generation) {
  out_generation = 0;
  if (value == 0 || value >= kV8TypedReceiverTokenMaxValue) return false;
  out_generation = value + 1;
  return true;
}

bool current_thread_is_godot_main_thread() {
  OS *os = OS::get_singleton();
  return os != nullptr &&
      os->get_thread_caller_id() == os->get_main_thread_id();
}

size_t identity_slot_index(uint64_t key, size_t mask) {
  key ^= key >> 33;
  key *= UINT64_C(0xff51afd7ed558ccd);
  key ^= key >> 33;
  key *= UINT64_C(0xc4ceb9fe1a85ec53);
  key ^= key >> 33;
  return size_t(key) & mask;
}

uint64_t callback_name_key(uint32_t scope, const std::string &name) {
  uint64_t key = UINT64_C(1469598103934665603);
  for (unsigned shift = 0; shift < 32; shift += 8) {
    key ^= uint8_t(scope >> shift);
    key *= UINT64_C(1099511628211);
  }
  for (const unsigned char character : name) {
    key ^= character;
    key *= UINT64_C(1099511628211);
  }
  return key == 0 ? UINT64_MAX : key;
}

} // namespace

size_t V8TypedObjectArena::EngineIdentityMap::hash_key(uintptr_t key) noexcept {
  uint64_t mixed = static_cast<uint64_t>(key);
  mixed ^= mixed >> 30;
  mixed *= UINT64_C(0xbf58476d1ce4e5b9);
  mixed ^= mixed >> 27;
  mixed *= UINT64_C(0x94d049bb133111eb);
  mixed ^= mixed >> 31;
  return static_cast<size_t>(mixed);
}

size_t V8TypedObjectArena::EngineIdentityMap::normalized_capacity(
    size_t requested) noexcept {
  constexpr size_t kInitialCapacity = 8;
  if (requested <= kInitialCapacity) return kInitialCapacity;
  size_t capacity = kInitialCapacity;
  const size_t max_capacity = static_cast<size_t>(-1);
  while (capacity < requested) {
    if (capacity > max_capacity / 2) return 0;
    capacity *= 2;
  }
  return capacity;
}

bool V8TypedObjectArena::EngineIdentityMap::place_in_slots(
    std::vector<Slot> &target,
    uintptr_t key,
    const EngineIdentityEntry &value) noexcept {
  if (key == 0 || target.empty()) return false;
  const size_t mask = target.size() - 1;
  size_t index = hash_key(key) & mask;
  for (size_t probe = 0; probe < target.size(); probe += 1) {
    Slot &slot = target[index];
    if (slot.state == SLOT_EMPTY) {
      slot.key = key;
      slot.value = value;
      slot.state = SLOT_OCCUPIED;
      return true;
    }
    index = (index + 1) & mask;
  }
  return false;
}

size_t V8TypedObjectArena::EngineIdentityMap::find_index(
    uintptr_t key) const noexcept {
  if (key == 0 || slots.empty()) return kNpos;
  const size_t mask = slots.size() - 1;
  size_t index = hash_key(key) & mask;
  for (size_t probe = 0; probe < slots.size(); probe += 1) {
    const Slot &slot = slots[index];
    if (slot.state == SLOT_EMPTY) return kNpos;
    if (slot.state == SLOT_OCCUPIED && slot.key == key) return index;
    index = (index + 1) & mask;
  }
  return kNpos;
}

bool V8TypedObjectArena::EngineIdentityMap::rehash(
    size_t requested_capacity) noexcept {
  const size_t capacity = normalized_capacity(requested_capacity);
  if (capacity == 0) return false;
  try {
    std::vector<Slot> replacement;
    replacement.resize(capacity);
    for (const Slot &slot : slots) {
      if (slot.state != SLOT_OCCUPIED) continue;
      if (!place_in_slots(replacement, slot.key, slot.value)) return false;
    }
    slots.swap(replacement);
    tombstones = 0;
    return true;
  } catch (...) {
    return false;
  }
}

bool V8TypedObjectArena::EngineIdentityMap::ensure_insert_capacity() noexcept {
  if (slots.empty()) return rehash(8);
#if GODOTTSX_NATIVE_CALL_SPEED
  // Backward-shift erase leaves no dead occupancy to rebuild or grow for.
  if (live_count < slots.size() - slots.size() / 4) return true;
  if (slots.size() > static_cast<size_t>(-1) / 2) return false;
  return rehash(slots.size() * 2);
#else
  // Count tombstones as occupied for probing purposes.  Rebuild in place when
  // tombstones dominate; grow only when live entries actually need capacity.
  const size_t used = live_count + tombstones;
  const size_t capacity = slots.size();
  const bool crowded = used >= capacity - capacity / 4;
  if (!crowded) return true;
  if (tombstones > live_count) return rehash(capacity);
  if (capacity > static_cast<size_t>(-1) / 2) return false;
  return rehash(capacity * 2);
#endif
}

bool V8TypedObjectArena::EngineIdentityMap::lookup(
    uintptr_t key, EngineIdentityEntry &out) const noexcept {
  const size_t index = find_index(key);
  if (index == kNpos) return false;
  out = slots[index].value;
  return true;
}

V8TypedObjectArena::EngineIdentityMap::PutResult
V8TypedObjectArena::EngineIdentityMap::insert_or_assign(
    uintptr_t key, const EngineIdentityEntry &value) noexcept {
  if (key == 0) return PutResult::FAILED;
  const size_t existing = find_index(key);
  if (existing != kNpos) {
    slots[existing].value = value;
    return PutResult::UPDATED;
  }
  if (!ensure_insert_capacity()) return PutResult::FAILED;

#if GODOTTSX_NATIVE_CALL_SPEED
  if (!place_in_slots(slots, key, value)) return PutResult::FAILED;
  live_count += 1;
  return PutResult::INSERTED;
#else
  const size_t mask = slots.size() - 1;
  size_t index = hash_key(key) & mask;
  size_t first_tombstone = kNpos;
  for (size_t probe = 0; probe < slots.size(); probe += 1) {
    Slot &slot = slots[index];
    if (slot.state == SLOT_EMPTY) {
      const size_t target = first_tombstone == kNpos ? index : first_tombstone;
      Slot &destination = slots[target];
      destination.key = key;
      destination.value = value;
      destination.state = SLOT_OCCUPIED;
      live_count += 1;
      if (first_tombstone != kNpos) tombstones -= 1;
      return PutResult::INSERTED;
    }
    if (slot.state == SLOT_TOMBSTONE && first_tombstone == kNpos) {
      first_tombstone = index;
    }
    index = (index + 1) & mask;
  }

  // The load guard should make this unreachable, but preserve failure
  // semantics if an extreme size or a future policy change fills the table.
  if (first_tombstone != kNpos) {
    Slot &destination = slots[first_tombstone];
    destination.key = key;
    destination.value = value;
    destination.state = SLOT_OCCUPIED;
    live_count += 1;
    tombstones -= 1;
    return PutResult::INSERTED;
  }
  return PutResult::FAILED;
#endif
}

bool V8TypedObjectArena::EngineIdentityMap::replace_existing(
    uintptr_t key, const EngineIdentityEntry &value) noexcept {
  const size_t index = find_index(key);
  if (index == kNpos) return false;
  slots[index].value = value;
  return true;
}

#if GODOTTSX_NATIVE_CALL_SPEED
V8TypedObjectArena::EngineIdentityMap::PublicationProbe
V8TypedObjectArena::EngineIdentityMap::probe_for_publication(
    uintptr_t key) const noexcept {
  if (key == 0 || slots.empty()) return {};
  const size_t mask = slots.size() - 1;
  size_t index = hash_key(key) & mask;
  for (size_t probe = 0; probe < slots.size(); probe += 1) {
    const Slot &slot = slots[index];
    if (slot.state == SLOT_OCCUPIED && slot.key == key) return {index, true};
    if (slot.state == SLOT_EMPTY) {
      return {index, false};
    }
    index = (index + 1) & mask;
  }
  return {};
}

V8TypedObjectArena::EngineIdentityMap::PutResult
V8TypedObjectArena::EngineIdentityMap::publish_if(
    uintptr_t key, const EngineIdentityEntry &value,
    ReplacementAllowed replacement_allowed, void *context) noexcept {
  if (key == 0) return PutResult::FAILED;
  PublicationProbe target = probe_for_publication(key);
  if (target.found) {
    Slot &slot = slots[target.index];
    if (slot.value.record == value.record &&
        slot.value.runtime_id == value.runtime_id &&
        slot.value.generation == value.generation) return PutResult::UNCHANGED;
    // Private synchronous predicate under the caller's identity mutex. It
    // only validates the old tuple; it cannot enter V8/Host or mutate this map.
    if (replacement_allowed == nullptr ||
        !replacement_allowed(slot.value, context)) return PutResult::FAILED;
    slot.value = value;
    return PutResult::UPDATED;
  }

  const size_t capacity = slots.size();
  if (capacity == 0 || live_count >= capacity - capacity / 4) {
    if (!ensure_insert_capacity()) return PutResult::FAILED;
    // The old slot/index is invalid after either growth or same-size rebuild.
    target = probe_for_publication(key);
  }
  if (target.index == kNpos || target.found) return PutResult::FAILED;
  Slot &destination = slots[target.index];
  destination.key = key;
  destination.value = value;
  destination.state = SLOT_OCCUPIED;
  live_count += 1;
  return PutResult::INSERTED;
}
#endif

bool V8TypedObjectArena::EngineIdentityMap::erase_if_matches(
    uintptr_t key,
    V8TypedObjectRecord *record,
    uint32_t runtime_id,
    uint32_t generation) noexcept {
  const size_t index = find_index(key);
  if (index == kNpos) return false;
  const EngineIdentityEntry &entry = slots[index].value;
  if (entry.record != record || entry.runtime_id != runtime_id ||
      entry.generation != generation) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Ordinary linear probing, not Robin Hood: an entry at its home does not
  // end the cluster. Only move an entry whose probe path crosses the hole.
  const size_t mask = slots.size() - 1;
  size_t hole = index;
  for (size_t scan = (hole + 1) & mask;
       scan != index && slots[scan].state != SLOT_EMPTY;
       scan = (scan + 1) & mask) {
    const size_t home = hash_key(slots[scan].key) & mask;
    if (((scan - home) & mask) >= ((scan - hole) & mask)) {
      slots[hole] = slots[scan];
      hole = scan;
    }
  }
  slots[hole] = Slot{};
  live_count -= 1;
#else
  slots[index].key = 0;
  slots[index].value = EngineIdentityEntry{};
  slots[index].state = SLOT_TOMBSTONE;
  live_count -= 1;
  tombstones += 1;
#endif
  return true;
}

size_t V8TypedObjectArena::EngineIdentityMap::storage_bytes() const noexcept {
  const size_t max_size = static_cast<size_t>(-1);
  if (slots.size() > max_size / sizeof(Slot)) return 0;
  return slots.size() * sizeof(Slot);
}

void V8TypedObjectArena::EngineIdentityMap::swap(
    EngineIdentityMap &other) noexcept {
  slots.swap(other.slots);
  std::swap(live_count, other.live_count);
  std::swap(tombstones, other.tombstones);
}

bool V8CallbackIdentity::operator==(const V8CallbackIdentity &other) const {
  return kind == other.kind && role == other.role &&
      scope_id == other.scope_id && member_id == other.member_id &&
      member_name == other.member_name;
}

uint64_t hash_v8_callback_identity(const V8CallbackIdentity &identity) {
  uint64_t key = UINT64_C(1469598103934665603);
  const auto append_u32 = [&](uint32_t value) {
    for (unsigned shift = 0; shift < 32; shift += 8) {
      key ^= uint8_t(value >> shift);
      key *= UINT64_C(1099511628211);
    }
  };
  append_u32(uint32_t(identity.kind));
  append_u32(uint32_t(identity.role));
  append_u32(identity.scope_id);
  append_u32(identity.member_id);
  for (const unsigned char character : identity.member_name) {
    key ^= character;
    key *= UINT64_C(1099511628211);
  }
  return key == 0 ? UINT64_MAX : key;
}

bool V8DirectSignalConnectionLookupKey::operator==(
    const V8DirectSignalConnectionLookupKey &other) const {
  return record == other.record && runtime_id == other.runtime_id &&
      generation == other.generation && object_id == other.object_id &&
      class_id == other.class_id && signal_id == other.signal_id &&
      identity_token == other.identity_token &&
      callback_id == other.callback_id &&
      function_callback == other.function_callback;
}

size_t V8DirectSignalConnectionLookupKeyHash::operator()(
    const V8DirectSignalConnectionLookupKey &key) const noexcept {
  size_t result = std::hash<void *>{}(key.record);
  const auto combine = [&](size_t value) {
    result ^= value + size_t(0x9e3779b9) + (result << 6) + (result >> 2);
  };
  combine(std::hash<uint32_t>{}(key.runtime_id));
  combine(std::hash<uint32_t>{}(key.generation));
  combine(std::hash<uint64_t>{}(uint64_t(key.object_id)));
  combine(std::hash<uint32_t>{}(key.class_id));
  combine(std::hash<uint32_t>{}(key.signal_id));
  combine(std::hash<uint64_t>{}(key.identity_token));
  combine(std::hash<std::string>{}(key.callback_id));
  combine(std::hash<bool>{}(key.function_callback));
  return result;
}

V8StableCallbackSlot::V8StableCallbackSlot(
    V8TypedObjectArena *p_owner,
    v8::Isolate *p_isolate,
    const V8CallbackIdentity &p_identity,
    uint64_t p_logical_hash,
    uint32_t p_active_epoch,
    void *p_payload
#if GODOTTSX_NATIVE_CALL_SPEED
    , uint32_t p_slot_index
#endif
    )
    : owner(p_owner),
      isolate(p_isolate),
      identity(p_identity),
      logical_hash(p_logical_hash),
      active_epoch(p_active_epoch),
#if GODOTTSX_NATIVE_CALL_SPEED
      slot_index(p_slot_index),
#endif
      payload(p_payload),
      tombstone(false) {}

bool encode_v8_typed_receiver_uint32(uint32_t value, void *&out_payload) {
  out_payload = nullptr;
  if (value == 0 || value > kV8TypedReceiverTokenMaxValue) return false;
  const uintptr_t encoded =
      uintptr_t(value) << kV8TypedReceiverTokenAlignmentShift;
  out_payload = reinterpret_cast<void *>(encoded);
  return out_payload != nullptr;
}

bool decode_v8_typed_receiver_uint32(void *payload, uint32_t &out_value) {
  out_value = 0;
  const uintptr_t encoded = reinterpret_cast<uintptr_t>(payload);
  if (encoded == 0 ||
      (encoded & (kV8TypedReceiverTokenAlignment - 1)) != 0) {
    return false;
  }
  const uintptr_t value = encoded >> kV8TypedReceiverTokenAlignmentShift;
  if (value == 0 || value > kV8TypedReceiverTokenMaxValue) return false;
  out_value = uint32_t(value);
  return true;
}

bool V8DirectSignalReleaseQueue::enqueue(
    const V8DirectSignalReleaseNotice &notice) noexcept {
  std::lock_guard<std::mutex> lock(mutex);
  if (!accepting || notice.owner == nullptr) return false;
  try {
    pending.push_back(notice);
    approx_pending.store(pending.size(), std::memory_order_release);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
    v8_note_safepoint_work_mutation();
#endif
  } catch (...) {
    return false;
  }
  return true;
}

void V8DirectSignalReleaseQueue::take_all(
    std::vector<V8DirectSignalReleaseNotice> &out_notices) {
  out_notices.clear();
#if GODOTTSX_NATIVE_CALL_SPEED
  if (approx_pending.load(std::memory_order_acquire) == 0) return;
#endif
  std::lock_guard<std::mutex> lock(mutex);
  out_notices.swap(pending);
  approx_pending.store(0, std::memory_order_release);
}

void V8DirectSignalReleaseQueue::close() noexcept {
  std::lock_guard<std::mutex> lock(mutex);
  accepting = false;
  pending.clear();
  approx_pending.store(0, std::memory_order_release);
}

size_t V8DirectSignalReleaseQueue::pending_count() const noexcept {
  std::lock_guard<std::mutex> lock(mutex);
  return pending.size();
}

V8DirectSignalCallableOwner::V8DirectSignalCallableOwner(
    const std::shared_ptr<V8DirectSignalReleaseQueue> &p_release_queue,
    uint32_t p_runtime_id,
    uint32_t p_generation,
    ObjectID p_object_id,
    uint32_t p_class_id,
    uint32_t p_signal_id,
    uint64_t p_identity_token)
    : release_queue(p_release_queue),
      signal_runtime_id(p_runtime_id),
      signal_record_generation(p_generation),
      signal_object_id(p_object_id),
      signal_class_id(p_class_id),
      signal_member_id(p_signal_id),
      signal_identity_token(p_identity_token) {}

bool V8DirectSignalCallableOwner::retain_owner() noexcept {
  std::lock_guard<std::mutex> lock(mutex);
  if (owner_generation == UINT64_MAX || owner_count == UINT64_MAX) return false;
  owner_generation += 1;
  owner_count += 1;
  return true;
}

void V8DirectSignalCallableOwner::release_owner() noexcept {
  V8DirectSignalReleaseNotice notice;
  std::shared_ptr<V8DirectSignalReleaseQueue> queue;
  {
    std::lock_guard<std::mutex> lock(mutex);
    if (owner_count == 0) return;
    owner_count -= 1;
    if (!make_release_notice_locked(notice)) return;
    queue = release_queue.lock();
  }
  if (queue != nullptr) queue->enqueue(notice);
}

void V8DirectSignalCallableOwner::notify_if_unowned() noexcept {
  V8DirectSignalReleaseNotice notice;
  std::shared_ptr<V8DirectSignalReleaseQueue> queue;
  {
    std::lock_guard<std::mutex> lock(mutex);
    if (!make_release_notice_locked(notice)) return;
    queue = release_queue.lock();
  }
  if (queue != nullptr) queue->enqueue(notice);
}

bool V8DirectSignalCallableOwner::matches_released_generation(
    uint64_t expected_generation) const noexcept {
  std::lock_guard<std::mutex> lock(mutex);
  return owner_count == 0 && owner_generation == expected_generation;
}

uint32_t V8DirectSignalCallableOwner::runtime_id() const noexcept {
  return signal_runtime_id;
}

uint32_t V8DirectSignalCallableOwner::record_generation() const noexcept {
  return signal_record_generation;
}

ObjectID V8DirectSignalCallableOwner::object_id() const noexcept {
  return signal_object_id;
}

uint32_t V8DirectSignalCallableOwner::class_id() const noexcept {
  return signal_class_id;
}

uint32_t V8DirectSignalCallableOwner::signal_id() const noexcept {
  return signal_member_id;
}

uint64_t V8DirectSignalCallableOwner::identity_token() const noexcept {
  return signal_identity_token;
}

bool V8DirectSignalCallableOwner::make_release_notice_locked(
    V8DirectSignalReleaseNotice &out_notice) {
  if (owner_count != 0 || owner_generation == 0) return false;
  out_notice.owner = weak_from_this().lock();
  if (out_notice.owner == nullptr) return false;
  out_notice.runtime_id = signal_runtime_id;
  out_notice.generation = signal_record_generation;
  out_notice.object_id = signal_object_id;
  out_notice.class_id = signal_class_id;
  out_notice.signal_id = signal_member_id;
  out_notice.identity_token = signal_identity_token;
  out_notice.owner_generation = owner_generation;
  return true;
}

V8TypedObjectArena::V8TypedObjectArena(
    v8::Isolate *p_isolate,
    GodotTSXTypedBindingRegistry *p_registry)
    : isolate(p_isolate),
      registry(p_registry),
      arena_runtime_id(allocate_runtime_epoch()),
      owner_thread(std::this_thread::get_id()),
#if GODOTTSX_HAS_FAST_OS_THREAD_ID
      owner_os_thread_id(current_os_thread_id()),
#endif
      owner_thread_is_godot_main_thread(current_thread_is_godot_main_thread()) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  strong_non_ref_wrapper_policy =
      OS::get_singleton() != nullptr &&
      OS::get_singleton()->get_environment(
          "GODOTTSX_V8_STRONG_NON_REF_WRAPPERS") == "1";
#endif
  runtime_epoch_exhausted = arena_runtime_id == 0;
  disposed = runtime_epoch_exhausted;
  teardown_completed = runtime_epoch_exhausted;
  if (isolate != nullptr) {
    isolate->SetData(0, this);
    isolate->AddGCPrologueCallback(
        ref_gc_prologue, this,
        v8::GCType(v8::kGCTypeScavenge | v8::kGCTypeMinorMarkSweep |
                   v8::kGCTypeMarkSweepCompact | v8::kGCTypeIncrementalMarking));
  }
}

#if GODOTTSX_NATIVE_CALL_SPEED
namespace {
void destroy_string_input_fast_ring_for_arena(
    const V8TypedObjectArena *arena) noexcept;
} // namespace
#endif

V8TypedObjectArena::~V8TypedObjectArena() {
  if (isolate != nullptr) {
    teardown();
    isolate->RemoveGCPrologueCallback(ref_gc_prologue, this);
    stable_callback_data_template.Reset();
    if (isolate->GetData(0) == this) isolate->SetData(0, nullptr);
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  destroy_string_input_fast_ring_for_arena(this);
#endif
}

bool V8TypedObjectArena::open_engine_object_host_session() {
  if (engine_object_host_session != nullptr) return false;
  {
    std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
    if (!engine_identity_records.empty()) return false;
    identity_map_peak_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_lookup_count = 0;
    identity_map_hit_count = 0;
    identity_map_miss_count = 0;
    identity_map_rejected_entry_count = 0;
    identity_map_publish_count = 0;
    identity_map_erase_count = 0;
    identity_map_erase_attempt_count = 0;
    identity_map_native_free_erase_count = 0;
    identity_map_native_free_callback_count = 0;
    identity_map_direct_proof_count = 0;
    identity_map_detach_inactive_attempt_count = 0;
    identity_map_raw_fallback_attempt_count = 0;
    identity_map_replaced_tombstone_count = 0;
    identity_map_publication_failure_count = 0;
    fail_next_identity_map_publication = false;
    last_identity_map_publication_failure_object_id = 0;
#endif
  }
  engine_object_host = godottsx_engine_object_host();
  if (engine_object_host == nullptr) return false;
  const GodotTSXObjectHostCallbacksV1 callbacks = {
      uint32_t(sizeof(GodotTSXObjectHostCallbacksV1)),
      GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION,
      &V8TypedObjectArena::engine_object_host_enqueue_native_free,
      &V8TypedObjectArena::engine_object_host_enqueue_ref_transition,
  };
  engine_object_host_session = engine_object_host->open_session(this, &callbacks);
  rejected_ref_transition_count.store(0, std::memory_order_release);
  pending_ref_transition_head.store(nullptr, std::memory_order_release);
  pending_ref_transition_count.store(0, std::memory_order_release);
  ref_transition_enqueue_count.store(0, std::memory_order_release);
  ref_transition_drain_count = 0;
  js_owned_node_head = nullptr;
  js_owned_node_count = 0;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  js_owned_node_list_mutation_serial = 0;
  verified_in_tree_scene_tree = nullptr;
  verified_in_tree_unbind_epoch = 0;
  verified_in_tree_remove_epoch = 0;
  verified_in_tree_node_count = 0;
  verified_in_tree_mutation_serial = 0;
  verified_in_tree_destroy_serial = 0;
  verified_in_tree_release_serial = 0;
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  js_owned_node_list_link_count = 0;
  js_owned_node_list_unlink_count = 0;
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  node_state_journal_head = nullptr;
  node_state_journal_count = 0;
  node_state_journal_flush_serial = 0;
  node_state_journal_pressure_retry_allowed = true;
  js_turn_depth = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_enqueue_count = 0;
  node_state_journal_flush_count = 0;
  node_state_journal_cancel_count = 0;
  node_state_journal_fallback_count = 0;
  node_state_journal_pressure_scan_count = 0;
  node_state_journal_pressure_visited_count = 0;
  node_state_journal_pressure_retired_count = 0;
#endif
#endif
  node_state_query_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_cached_query_count = 0;
#endif
  node_state_transition_count = 0;
  node_state_query_failure_count = 0;
  return engine_object_host_session != nullptr;
}

bool V8TypedObjectArena::begin_engine_object_host_close() {
  return engine_object_host != nullptr &&
      engine_object_host_session != nullptr &&
      engine_object_host->begin_close(engine_object_host_session) ==
          GODOTTSX_OBJECT_HOST_OK;
}

bool V8TypedObjectArena::finish_engine_object_host_close() {
  if (engine_object_host == nullptr || engine_object_host_session == nullptr ||
      !engine_identity_map_empty() ||
      pending_native_destroy_count.load(std::memory_order_acquire) != 0 ||
      pending_gc_release_count.load(std::memory_order_acquire) != 0 ||
      pending_ref_transition_count.load(std::memory_order_acquire) != 0 ||
      rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
      engine_object_host->live_binding_count(engine_object_host_session) != 0 ||
      engine_object_host->callback_in_flight_count(engine_object_host_session) != 0) {
    return false;
  }
  if (engine_object_host->finish_close(engine_object_host_session) !=
      GODOTTSX_OBJECT_HOST_OK) {
    return false;
  }
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  verified_in_tree_scene_tree = nullptr;
#endif
  engine_object_host_session = nullptr;
  engine_object_host = nullptr;
  return true;
}

bool V8TypedObjectArena::start_session(
    GodotTSXTypedBindingRegistry *p_registry,
    V8NativeVariantWrapperState *p_native_variant_wrapper_state) {
  if (!is_owner_thread() || isolate == nullptr || p_registry == nullptr ||
      runtime_epoch_exhausted || generation_exhausted) return false;
  if (disposed && !teardown_completed) return false;
  const v8::Local<v8::Context> current_context = isolate->GetCurrentContext();
  if (current_context.IsEmpty()) return false;
  if (!disposed && !session_started && registry == p_registry) {
    native_variant_wrapper_state = p_native_variant_wrapper_state;
    runtime_context.Reset(isolate, current_context);
    function_identity_private.Reset(isolate, v8::Private::New(isolate));
    const bool lifetime_started = open_engine_object_host_session();
    if (!lifetime_started) {
      return false;
    }
    teardown_completed = false;
    session_started = true;
    return true;
  }
  const uint32_t next_runtime_id = allocate_runtime_epoch();
  if (next_runtime_id == 0) return false;
  if (!disposed && !teardown()) return false;
  registry = p_registry;
  native_variant_wrapper_state = p_native_variant_wrapper_state;
  arena_runtime_id = next_runtime_id;
  runtime_epoch_exhausted = false;
  active_record_count = 0;
  record_allocation_count = 0;
  record_reuse_count = 0;
  explicit_dispose_count = 0;
  gc_release_count = 0;
  native_destroy_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  receiver_turn_pin_cleanup_needed = false;
#endif
  ref_release_count = 0;
  direct_native_record_count = 0;
  direct_ref_retain_count = 0;
  direct_ref_release_count = 0;
  lazy_handle_bind_count = 0;
  lazy_handle_release_count = 0;
  engine_external_destroy_count = 0;
  native_destroy_drain_count = 0;
  wrapper_bind_count = 0;
  receiver_token_clear_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_resolve_count = 0;
  record_context_validation_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  callback_address_first_lookup_count = 0;
  callback_index_address_proof_count = 0;
  callback_address_reuse_count = 0;
#endif
  callback_context_validation_count = 0;
  allocation_context_validation_count = 0;
  node_token_validation_count = 0;
  node_cold_validation_count = 0;
  object_argument_resolve_count = 0;
  secondary_receiver_validate_count = 0;
  builtin_method_call_count = 0;
  fast_api_method_call_count = 0;
  fast_api_method_reject_count = 0;
  fast_api_property_get_count = 0;
  fast_api_property_get_reject_count = 0;
  fast_api_property_set_count = 0;
  fast_api_property_set_reject_count = 0;
  string_name_cache_hit_count = 0;
  string_name_cache_miss_count = 0;
  string_name_cache_eviction_count = 0;
  string_name_cache_hash_collision_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  string_name_cache_borrow_hit_count = 0;
#endif
#endif
  direct_native_release_count = 0;
  direct_native_release_confirmation_miss_count = 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  public_admitted_node_destroy_count = 0;
  public_deferred_node_ancestry_count = 0;
  public_fresh_non_ref_node_attach_count = 0;
  public_native_node_state_projection_registration_count = 0;
  public_native_node_state_projection_registration_reject_count = 0;
  public_native_node_state_projection_try_count = 0;
  public_native_node_state_projection_try_eligible_count = 0;
  public_native_node_state_projection_token_reject_count = 0;
  public_native_node_state_projection_proof_reject_count = 0;
  public_native_node_state_projection_record_reject_count = 0;
  public_native_node_state_projection_arena_reject_count = 0;
  public_native_node_state_projection_generation_reject_count = 0;
  public_native_node_state_projection_liveness_reject_count = 0;
  public_native_node_state_projection_host_reject_count = 0;
  public_native_node_state_projection_ownership_reject_count = 0;
  public_native_node_state_projection_creation_reject_count = 0;
  public_native_node_state_projection_node_reject_count = 0;
  public_native_node_state_projection_native_ptr_reject_count = 0;
  public_native_node_state_projection_cast_reject_count = 0;
  public_native_node_state_projection_setter_reject_count = 0;
  public_native_node_state_projection_attempt_count = 0;
  public_native_node_state_projection_count = 0;
#endif
  signal_connection_cache_peak_count = 0;
  signal_connection_cache_insert_count = 0;
  signal_connection_cache_erase_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  fail_next_callback_slot_allocation = false;
  fail_next_callback_membership_insert = false;
  fail_next_callback_data_template = false;
  fail_next_callback_data_object = false;
  fail_callback_data_ordinal = 0;
  callback_data_attempt_count = 0;
#endif
  pending_gc_head.store(nullptr);
  pending_gc_release_count.store(0);
  pending_native_destroy_head.store(nullptr);
  pending_native_destroy_count.store(0);
  native_destroy_enqueue_count.store(0);
  signal_release_queue = std::make_shared<V8DirectSignalReleaseQueue>();
  runtime_context.Reset(isolate, current_context);
  function_identity_private.Reset(isolate, v8::Private::New(isolate));
  const bool lifetime_started = open_engine_object_host_session();
  if (!lifetime_started) {
    return false;
  }
  disposed = false;
  teardown_completed = false;
  session_started = true;
  if (isolate->GetData(0) != this) isolate->SetData(0, this);
  return true;
}

bool V8TypedObjectArena::get_or_assign_function_identity(
    v8::Local<v8::Function> function,
    uint64_t &out_identity_token) {
  out_identity_token = 0;
  if (!is_owner_thread() || disposed || !session_started || isolate == nullptr ||
      function.IsEmpty() || runtime_context.IsEmpty() ||
      function_identity_private.IsEmpty()) {
    return false;
  }

  const v8::Local<v8::Context> context = runtime_context.Get(isolate);
  const v8::Local<v8::Private> identity_key =
      function_identity_private.Get(isolate);
  v8::Local<v8::Value> existing;
  if (!function->GetPrivate(context, identity_key).ToLocal(&existing)) {
    return false;
  }
  if (!existing->IsUndefined()) {
    if (!existing->IsBigInt()) return false;
    bool lossless = false;
    const uint64_t token = existing.As<v8::BigInt>()->Uint64Value(&lossless);
    if (!lossless || token == 0) return false;
    out_identity_token = token;
    return true;
  }

  uint64_t token = 0;
  if (!allocate_v8_function_identity_token(token)) return false;
  if (!function
           ->SetPrivate(
               context,
               identity_key,
               v8::BigInt::NewFromUnsigned(isolate, token))
           .FromMaybe(false)) {
    return false;
  }
  out_identity_token = token;
  return true;
}

void V8TypedObjectArena::set_signal_lifecycle_hook(
    V8DirectSignalLifecycleHook hook,
    void *user_data) {
  signal_lifecycle_hook = hook;
  signal_lifecycle_user_data = user_data;
}

const GodotTSXTypedCallResult &
V8TypedObjectArena::last_signal_lifecycle_failure() const {
  return signal_lifecycle_failure;
}

void V8TypedObjectArena::clear_signal_lifecycle_failure() {
  signal_lifecycle_failure = GodotTSXTypedCallResult();
}

void V8TypedObjectArena::set_signal_lifecycle_failure(
    const GodotTSXTypedCallResult &primary_error,
    const std::vector<GodotTSXTypedCallResult> &rollback_errors) {
  signal_lifecycle_failure = primary_error;
  if (rollback_errors.empty()) return;
  if (signal_lifecycle_failure.error == GodotTSXTypedError::OK) {
    signal_lifecycle_failure.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  String message = "JSB_SIGNAL_LIFECYCLE_ROLLBACK_FAILED: primary=";
  message += primary_error.message.is_empty()
      ? GodotTSXTypedHandleStore::error_message(primary_error.error)
      : primary_error.message;
  for (size_t index = 0; index < rollback_errors.size(); index += 1) {
    const GodotTSXTypedCallResult &rollback_error = rollback_errors[index];
    message += "; rollback[" + String::num_int64(int64_t(index)) + "]=";
    message += rollback_error.message.is_empty()
        ? GodotTSXTypedHandleStore::error_message(rollback_error.error)
        : rollback_error.message;
  }
  signal_lifecycle_failure.message = message;
}

V8TypedObjectRecord *V8TypedObjectArena::allocate(
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr,
    bool js_owned,
    bool identity_already_checked,
    V8TypedObjectRecord **out_existing_identity,
    V8TypedObjectAllocationFailure *out_failure,
    V8TypedObjectAllocationSource allocation_source) {
  if (out_existing_identity != nullptr) *out_existing_identity = nullptr;
  if (out_failure != nullptr) *out_failure = V8TypedObjectAllocationFailure::NONE;
  if (!allocation_context_valid()) {
    if (out_failure != nullptr) *out_failure = V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP;
    return nullptr;
  }
  return allocate_in_valid_context(class_id, object_handle, owns_handle, native_ptr,
      js_owned, identity_already_checked, out_existing_identity, out_failure, allocation_source);
}

bool V8TypedObjectArena::allocation_context_valid() const {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) allocation_context_validation_count += 1;
#endif
  return owner && !disposed && session_started && registry != nullptr &&
      !runtime_epoch_exhausted && !generation_exhausted;
}

_FORCE_INLINE_ V8TypedObjectRecord *V8TypedObjectArena::pop_and_init_record_base(
    uint32_t class_id, uint64_t object_handle, Object *object,
    bool owns_handle, bool js_owned,
    bool engine_attached_constructor_reservation) {
#if GODOTTSX_NATIVE_CALL_SPEED
  if (V8_UNLIKELY(free_list.empty())) {
    if (pending_native_destroy_head.load(std::memory_order_acquire) != nullptr) {
      (void)drain_native_destroy_queue_at_safepoint();
    }
    if (free_list.empty() && !allocate_page()) {
      return nullptr;
    }
  }
#else
  if (free_list.empty() && !allocate_page()) {
    return nullptr;
  }
#endif
  V8TypedObjectRecord *record = free_list.back();
  free_list.pop_back();
  if (V8_UNLIKELY(record->opaque.generation == 1)) record_allocation_count += 1;
  else record_reuse_count += 1;
  record->opaque.arena = this;
  record->opaque.registry = registry;
  record->opaque.runtime_id = arena_runtime_id;
  record->opaque.class_id = class_id;
  record->opaque.object_handle = object_handle;
  record->opaque.native_ptr = object;
  record->opaque.engine_object_ptr = object == nullptr
      ? nullptr
      : reinterpret_cast<GodotTSXEngineObjectV1>(object->_owner);
  record->opaque.owns_handle = owns_handle && object_handle != 0;
  record->opaque.owns_native_object = js_owned;
  record->ownership = object == nullptr
      ? (engine_attached_constructor_reservation
            ? V8TypedObjectOwnership::JS_OWNED_OBJECT
            : V8TypedObjectOwnership::NAMESPACE_OBJECT)
      : V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  record->js_created = js_owned;
  record->node_compatible = object != nullptr &&
      registry->is_typed_class_compatible(class_id, JSB_CLASS_NODE);
  record->host_binding_runtime_id.store(
      arena_runtime_id,
      std::memory_order_release);
  record->host_binding_generation.store(
      record->opaque.generation,
      std::memory_order_release);
  record->host_object_key = reinterpret_cast<uintptr_t>(
      record->opaque.engine_object_ptr);
  return record;
}

V8TypedObjectRecord *V8TypedObjectArena::allocate_in_valid_context(
    uint32_t class_id, uint64_t object_handle, bool owns_handle,
    Object *native_ptr, bool js_owned, bool identity_already_checked,
    V8TypedObjectRecord **out_existing_identity,
    V8TypedObjectAllocationFailure *out_failure,
    V8TypedObjectAllocationSource allocation_source) {
  auto fail = [&](V8TypedObjectAllocationFailure failure) -> V8TypedObjectRecord * {
    if (out_failure != nullptr) *out_failure = failure;
    return nullptr;
  };
  Object *object = native_ptr;
  const bool generated_fresh_constructor =
      allocation_source ==
      V8TypedObjectAllocationSource::GENERATED_FRESH_CONSTRUCTOR;
  const bool engine_attached_constructor_reservation =
      allocation_source ==
      V8TypedObjectAllocationSource::ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Reservation fast path shares pop_and_init_record_base() with the general
  // path so future V8TypedObjectRecord field additions stay synchronized.
  if (V8_LIKELY(engine_attached_constructor_reservation &&
                object == nullptr && object_handle == 0)) {
    V8TypedObjectRecord *record = pop_and_init_record_base(
        class_id, 0, nullptr, false, js_owned, true);
    if (V8_UNLIKELY(record == nullptr)) {
      return fail(V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
    }
    record->active = true;
    active_record_count += 1;
    record->awaiting_gc_release = false;
    return record;
  }
#endif
  if (object == nullptr && object_handle != 0) {
    object = registry->resolve_object_ptr(object_handle, class_id);
  }
  if (object == nullptr && class_id != 0 &&
      !engine_attached_constructor_reservation) {
    return fail(V8TypedObjectAllocationFailure::NATIVE_DESTROYED);
  }
  if (object != nullptr && !generated_fresh_constructor &&
      !registry->is_typed_object_class_consistent(object, class_id)) {
    return fail(V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
  }
  if (object != nullptr && !identity_already_checked &&
      !generated_fresh_constructor) {
    V8TypedObjectRecord *existing = find_native_identity_record(object);
    if (existing != nullptr && existing->active &&
        !existing->finalization_complete &&
        !existing->native_destroyed.load(std::memory_order_acquire) &&
        existing->opaque.native_ptr == object) {
      if (out_existing_identity != nullptr) *out_existing_identity = existing;
      return fail(V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
    }
  }

  V8TypedObjectRecord *record = pop_and_init_record_base(
      class_id, object_handle, object, owns_handle, js_owned,
      engine_attached_constructor_reservation);
  if (record == nullptr) {
    return fail(V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
  }
  if (object != nullptr) {
    const ObjectID object_id(object->get_instance_id());
    RefCounted *const ref_counted = registry->is_typed_object_compatible(
        object, class_id, JSB_CLASS_REFCOUNTED)
        ? static_cast<RefCounted *>(object)
        : nullptr;
    record->ownership = ref_counted != nullptr
        ? V8TypedObjectOwnership::REF_COUNTED_OBJECT
        : js_owned
        ? V8TypedObjectOwnership::JS_OWNED_OBJECT
        : V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
    record->opaque.object_id = object_id;
    if (record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
        !record->opaque.owns_handle) {
      const bool retained =
          js_owned ? ref_counted->init_ref() : ref_counted->reference();
      if (!retained) {
        const bool native_destroyed_during_rollback =
            rollback_failed_allocation_on_owner_thread(record);
        return fail(native_destroyed_during_rollback
            ? V8TypedObjectAllocationFailure::NATIVE_DESTROYED
            : V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
      }
      record->direct_ref_retained = true;
      direct_ref_retain_count += 1;
    }
    if (record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT) {
      const bool external_reference =
          ref_counted != nullptr && ref_counted->get_reference_count() > 1;
      record->ref_transition_published.store(
          external_reference ? REF_TRANSITION_STATE_MASK : 0,
          std::memory_order_release);
      record->ref_external_reference = external_reference;
    }
    if (!attach_engine_object_host_binding(
            record,
            reinterpret_cast<GDExtensionObjectPtr>(object->_owner),
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
            generated_fresh_constructor &&
                record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
                record->node_compatible &&
                engine_object_host == godottsx_public_object_api()
#else
            false
#endif
            )) {
      const bool native_destroyed_during_rollback =
          rollback_failed_allocation_on_owner_thread(record);
      return fail(native_destroyed_during_rollback
          ? V8TypedObjectAllocationFailure::NATIVE_DESTROYED
          : V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
    }
    record->active = true;
    active_record_count += 1;
    if (record->opaque.owns_handle &&
        !registry->attach_object_lifetime_guard(
            record->opaque.object_handle,
            make_lifetime_guard(record))) {
      record->active = false;
      if (active_record_count > 0) active_record_count -= 1;
      const bool native_destroyed_during_rollback =
          rollback_failed_allocation_on_owner_thread(record);
      return fail(native_destroyed_during_rollback
          ? V8TypedObjectAllocationFailure::NATIVE_DESTROYED
          : V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
    }
    if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        record->node_compatible
#if GODOTTSX_NATIVE_CALL_SPEED
        && !strong_non_ref_wrapper_policy
#endif
        ) {
      link_js_owned_node_record(record);
    }
  } else {
    record->active = true;
    active_record_count += 1;
  }
  record->awaiting_gc_release = false;
  if (native_ptr != nullptr && object_handle == 0 && js_owned) {
    direct_native_record_count += 1;
  }
  if (record->opaque.engine_object_ptr != nullptr &&
      !publish_engine_identity_record(record)) {
    const bool native_destroyed_during_rollback =
        rollback_failed_allocation_on_owner_thread(record);
    return fail(native_destroyed_during_rollback
        ? V8TypedObjectAllocationFailure::NATIVE_DESTROYED
        : V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP);
  }
  return record;
}

#if GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_V8_PUBLIC_TARGET
V8TypedObjectRecord *V8TypedObjectArena::allocate_borrowed_non_ref_engine_object(
    uint32_t class_id,
    GodotTSXEngineObjectV1 engine_object,
    V8TypedCallbackAddressProof *out_address_proof,
    bool prevalidated_non_ref,
    bool prevalidated_known_node) {
  if (!allocation_context_valid() || engine_object == nullptr) {
    return nullptr;
  }
  if (!prevalidated_non_ref) {
    if (!registry->is_typed_class_registered(class_id)) {
      return nullptr;
    }
    const int ref_compat =
        generated_godot_typed_class_compatibility(class_id, JSB_CLASS_REFCOUNTED);
    if (ref_compat == 1 ||
        (ref_compat < 0 &&
         registry->is_typed_class_compatible(class_id, JSB_CLASS_REFCOUNTED))) {
      return nullptr;
    }
  }
  if (free_list.empty() &&
      pending_native_destroy_head.load(std::memory_order_acquire) != nullptr) {
    (void)drain_native_destroy_queue_at_safepoint();
  }
  if (free_list.empty() && !allocate_page()) {
    return nullptr;
  }
  V8TypedObjectRecord *record = free_list.back();
  free_list.pop_back();
  if (record->opaque.generation == 1) record_allocation_count += 1;
  else record_reuse_count += 1;
  record->opaque.arena = this;
  record->opaque.registry = registry;
  record->opaque.runtime_id = arena_runtime_id;
  record->opaque.class_id = class_id;
  record->opaque.engine_object_ptr = engine_object;
  record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  record->host_binding_runtime_id.store(arena_runtime_id, std::memory_order_release);
  record->host_binding_generation.store(
      record->opaque.generation, std::memory_order_release);
  record->host_object_key = reinterpret_cast<uintptr_t>(engine_object);
  if (out_address_proof != nullptr && record->arena_slot_ordinal != 0) {
    const size_t page_index =
        (size_t(record->arena_slot_ordinal) - 1) / kRecordsPerPage;
    if (page_index < pages.size()) {
      const RecordPageStorage *page_storage = pages[page_index].page_storage();
      const uintptr_t page_start =
          reinterpret_cast<uintptr_t>(page_storage->records);
      out_address_proof->receiver_page_start = page_start;
      out_address_proof->receiver_page_end =
          page_start + sizeof(V8TypedObjectRecord) * kRecordsPerPage;
      out_address_proof->receiver_page = page_storage;
      out_address_proof->mask |= 1u;
    }
  }
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (engine_object_host == godottsx_public_object_api() &&
      engine_object_host_session != nullptr) {
    bool known_node = prevalidated_known_node;
    if (!prevalidated_non_ref) {
      const int node_compat =
          generated_godot_typed_class_compatibility(class_id, JSB_CLASS_NODE);
      known_node = node_compat == 1 ||
          (node_compat < 0 &&
           registry->is_typed_class_compatible(class_id, JSB_CLASS_NODE));
    }
    GodotTSXObjectRecordV1 actual = nullptr;
    GodotTSXObjectBindingStateV1 state{
        uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
    const uint32_t attach_result = godottsx_public_attach_borrowed_non_ref_object(
        engine_object_host_session,
        engine_object,
        record,
        &actual,
        &state,
        known_node);
    record->opaque.object_id = ObjectID(state.object_id);
    if (attach_result != GODOTTSX_OBJECT_HOST_ATTACH_CREATED ||
        actual != record ||
        !record->opaque.object_id.is_valid() ||
        (state.flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0) {
      (void)rollback_failed_allocation_on_owner_thread(record);
      return nullptr;
    }
    record->engine_object_host_binding_flags = state.flags;
    record->engine_object_host_reference_count = state.reference_count;
    record->node_compatible =
        (state.flags & GODOTTSX_OBJECT_BINDING_NODE) != 0;
    record->node_attached =
        (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
    record->engine_object_host_binding_active.store(
        true,
        std::memory_order_release);
  } else
#endif
  {
    record->opaque.object_id = ObjectID(
        gdextension_interface::object_get_instance_id(engine_object));
    if (!record->opaque.object_id.is_valid() ||
        !attach_engine_object_host_binding(
            record, reinterpret_cast<GDExtensionObjectPtr>(engine_object)) ||
        (record->engine_object_host_binding_flags &
            GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0) {
      (void)rollback_failed_allocation_on_owner_thread(record);
      return nullptr;
    }
  }
  record->active = true;
  active_record_count += 1;
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (!publish_engine_identity_record(record, out_address_proof)) {
#else
  (void)out_address_proof;
  if (!publish_engine_identity_record(record)) {
#endif
    (void)rollback_failed_allocation_on_owner_thread(record);
    return nullptr;
  }
  return record;
}
#endif
#endif
V8TypedObjectRecord *V8TypedObjectArena::find_engine_identity_record(
    GodotTSXEngineObjectV1 object) {
  return lookup_engine_identity_record(object);
}

V8TypedObjectRecord *V8TypedObjectArena::find_identity_record(Object *object) {
  if (object == nullptr) return nullptr;
  V8TypedObjectRecord *record = find_engine_identity_record(
      reinterpret_cast<GodotTSXEngineObjectV1>(object->_owner));
  if (record == nullptr || record->opaque.engine_object_ptr !=
      reinterpret_cast<GodotTSXEngineObjectV1>(object->_owner)) {
    return nullptr;
  }
  if (record->opaque.native_ptr == nullptr) record->opaque.native_ptr = object;
  return record->opaque.native_ptr == object ? record : nullptr;
}

Object *V8TypedObjectArena::ensure_native_wrapper(V8TypedObjectRecord *record) {
  if (!is_owner_thread() || disposed || record == nullptr ||
      !owns_record_address(record) || !record->active ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != arena_runtime_id ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.engine_object_ptr == nullptr) {
    return nullptr;
  }
  if (record->opaque.native_ptr != nullptr) return record->opaque.native_ptr;
  Object *wrapper = internal::get_object_instance_binding(
      static_cast<GodotObject *>(record->opaque.engine_object_ptr));
  if (wrapper == nullptr ||
      reinterpret_cast<GodotTSXEngineObjectV1>(wrapper->_owner) !=
          record->opaque.engine_object_ptr ||
      (record->opaque.object_id.is_valid() &&
       ObjectID(wrapper->get_instance_id()) != record->opaque.object_id) ||
      !registry->is_typed_object_class_consistent(
          wrapper,
          record->opaque.class_id)) {
    return nullptr;
  }
  record->opaque.native_ptr = wrapper;
  return wrapper;
}

v8::MaybeLocal<v8::Object> V8TypedObjectArena::find_identity(Object *object) {
  V8TypedObjectRecord *record = find_identity_record(object);
  if (record == nullptr || record->js_object.IsEmpty()) return {};
  return record->js_object.Get(isolate);
}

bool V8TypedObjectArena::bind_wrapper(
    V8TypedObjectRecord *record,
    v8::Local<v8::Object> wrapper
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) {
  if (!is_owner_thread() || !owns_record(record
#if GODOTTSX_NATIVE_CALL_SPEED
          , address_proof
#endif
          ) || !record->active ||
      !record->js_object.IsEmpty() || wrapper.IsEmpty()) {
    return false;
  }
  record->js_object.Reset(isolate, wrapper);
  record->awaiting_gc_release = false;
  wrapper_bind_count += 1;
  return true;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::bind_borrowed_non_ref_wrapper_after_allocation(
    V8TypedObjectRecord *record,
    v8::Local<v8::Object> wrapper) {
  if (record == nullptr || !record->active ||
      record->ownership != V8TypedObjectOwnership::ENGINE_OWNED_OBJECT ||
      !record->js_object.IsEmpty() || wrapper.IsEmpty()) {
    return false;
  }
  record->js_object.Reset(isolate, wrapper);
  record->awaiting_gc_release = false;
  wrapper_bind_count += 1;
  return true;
}
#endif

bool V8TypedObjectArena::keep_wrapper_strong(
    const V8TypedObjectRecord *record
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) const {
  if (record == nullptr || !owns_record(record
#if GODOTTSX_NATIVE_CALL_SPEED
          , address_proof
#endif
          ) || !record->active) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (strong_non_ref_wrapper_policy &&
      record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      !record->direct_ref_retained) {
    return true;
  }
#endif
  if (record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
    return true;
  }
  if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      record->node_compatible && record->node_attached) {
    return true;
  }
  return record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
      (record->ref_external_reference ||
       ref_transition_count(record->ref_transition_published.load(
           std::memory_order_acquire)) != record->ref_transition_consumed_count);
}

bool V8TypedObjectArena::resolve_record_pointer(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index
#endif
    ) const {
  out = ValidatedV8TypedReceiver();
  if (candidate == nullptr) return false;
  // Token clearing protects recycling, not the native-free notification window.
  // Release must establish membership before dereferencing an untrusted token.
  if (!record_context_valid(captured_epoch, captured_generation)) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) {
    if (!prove_callback_record_address(candidate, address_proof, proof_index)) return false;
  } else {
#endif
  const uintptr_t candidate_address = reinterpret_cast<uintptr_t>(candidate);
  const auto upper = std::upper_bound(
      record_address_ranges.begin(),
      record_address_ranges.end(),
      candidate_address,
      [](uintptr_t address, const RecordAddressRange &range) {
        return address < range.start;
      });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (candidate_address < range.start || candidate_address >= range.end) {
    return false;
  }
  const uintptr_t delta = candidate_address - range.start;
  if (delta % sizeof(V8TypedObjectRecord) != 0) return false;
  const size_t slot_index = size_t(delta / sizeof(V8TypedObjectRecord));
  if (slot_index >= range.slot_count) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  }
#endif

  return resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, role,
      RecordValidationStage::TOKEN_VALIDATED);
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::acquire_invocation_lease(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) {
  if (!is_owner_thread() || disposed || record == nullptr ||
      record->opaque.arena != this ||
      record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      !record->active || record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire)) return false;
  uint32_t count = record->invocation_lease_count.load(std::memory_order_relaxed);
  do {
    if (count == UINT32_MAX) return false;
  } while (!record->invocation_lease_count.compare_exchange_weak(
      count, count + 1, std::memory_order_acq_rel, std::memory_order_relaxed));
  if (record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      !record->active || record->native_destroyed.load(std::memory_order_acquire)) {
    release_invocation_lease(record);
    return false;
  }
  return true;
}

bool V8TypedObjectArena::acquire_invocation_lease_after_callback_validation(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) {
  // resolve_record_pointer_after_callback_validation has already established
  // owner/session, record-address membership, arena/registry ownership, epoch,
  // generation, active state, finalization state, native liveness, and record
  // shape.  No JS or user callback runs between that proof and this increment.
  if (!is_owner_thread() || disposed || record == nullptr) return false;
  uint32_t count = record->invocation_lease_count.load(std::memory_order_relaxed);
  do {
    if (count == UINT32_MAX) return false;
  } while (!record->invocation_lease_count.compare_exchange_weak(
      count, count + 1, std::memory_order_acq_rel, std::memory_order_relaxed));
  if (record->opaque.arena != this ||
      record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      !record->active || record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    release_invocation_lease(record);
    return false;
  }
  return true;
}

bool V8TypedObjectArena::invocation_lease_valid(
    V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) const {
  return is_owner_thread() && !disposed && record != nullptr &&
      captured_epoch == arena_runtime_id &&
      record->invocation_lease_count.load(std::memory_order_acquire) != 0 &&
      record->opaque.arena == this &&
      record->opaque.runtime_id == captured_epoch &&
      record->opaque.generation == captured_generation &&
      record->active && !record->finalization_complete &&
      !record->native_destroyed.load(std::memory_order_acquire);
}

void V8TypedObjectArena::release_invocation_lease(
    V8TypedObjectRecord *record) noexcept {
  if (record == nullptr) return;
  uint32_t previous = record->invocation_lease_count.load(std::memory_order_acquire);
  while (previous != 0 && !record->invocation_lease_count.compare_exchange_weak(
      previous, previous - 1, std::memory_order_acq_rel, std::memory_order_acquire)) {}
  if (previous == 0) return;
  if (previous == 1 && record->finalization_complete && is_owner_thread()) {
    try_recycle_record_on_owner_thread(record);
  }
}

#if GODOTTSX_ENABLE_TEST_PROBES
void V8TypedObjectArena::note_node_token_validation_after_callback() {
  if (is_owner_thread()) node_token_validation_count += 1;
}
#endif

bool V8TypedObjectArena::resolve_record_pointer_after_callback_validation(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index,
    bool *out_turn_pinned) const {
  out = ValidatedV8TypedReceiver();
  if (out_turn_pinned != nullptr) *out_turn_pinned = false;
  // owner/session 由本次 callback admission 证明；这里不信任 receiver 地址或 generation。
  if (candidate == nullptr || generation_exhausted ||
      captured_epoch != arena_runtime_id || captured_generation == 0 ||
      captured_generation > kV8TypedReceiverTokenMaxValue ||
      !(address_proof != nullptr
          ? prove_callback_record_address(candidate, address_proof, proof_index)
          : owns_record_address(candidate))) return false;
  if (!resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, V8TypedResolveRole::RECEIVER,
      RecordValidationStage::TOKEN_VALIDATED)) return false;
  if (out_turn_pinned != nullptr) {
    *out_turn_pinned = turn_pin_matches_admitted_record(
        candidate, captured_epoch, captured_generation);
  }
  return true;
}

bool V8TypedObjectArena::turn_pin_matches_admitted_record(
    const V8TypedObjectRecord *record,
    uint32_t captured_epoch,
    uint32_t captured_generation) const {
  // All address/context/tuple/active/native-destroyed/shape conditions were
  // just checked by the canonical resolver. Only pin-specific owner state
  // remains; no JS, Host call, pin cleanup or allocation intervenes here.
  return js_turn_depth != 0 && !record->finalization_complete &&
      record->receiver_turn_pin_queued &&
      record->receiver_turn_pin_runtime_id == captured_epoch &&
      record->receiver_turn_pin_generation == captured_generation;
}
#endif

#if GODOTTSX_NATIVE_CALL_SPEED
template <bool ProjectOutput>
bool V8TypedObjectArena::resolve_record_pointer_pair_impl(
#else
bool V8TypedObjectArena::resolve_record_pointer_pair(
#endif
    V8TypedObjectRecord *first_candidate,
    uint32_t first_captured_epoch,
    uint32_t first_captured_generation,
    V8TypedResolveRole first_role,
#if GODOTTSX_NATIVE_CALL_SPEED
    ValidatedV8TypedReceiver *out_first,
#else
    ValidatedV8TypedReceiver &out_first,
#endif
    V8TypedObjectRecord *second_candidate,
    uint32_t second_captured_epoch,
    uint32_t second_captured_generation,
    V8TypedResolveRole second_role,
#if GODOTTSX_NATIVE_CALL_SPEED
    ValidatedV8TypedReceiver *out_second
#else
    ValidatedV8TypedReceiver &out_second
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof,
    V8TypedCallPinDisposition *pin_disposition,
    V8TypedPairContext callback_context
#endif
    ) const {
#if GODOTTSX_NATIVE_CALL_SPEED
  if constexpr (ProjectOutput) {
    *out_first = ValidatedV8TypedReceiver();
    *out_second = ValidatedV8TypedReceiver();
  }
#else
  out_first = ValidatedV8TypedReceiver();
  out_second = ValidatedV8TypedReceiver();
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  if (pin_disposition != nullptr) *pin_disposition = V8TypedCallPinDisposition();
#endif
  // Private callback Data admitted owner/session immediately before this
  // no-JS interval. Only that environment gate may be reused; every Object
  // address, tuple, shape and native-free check below remains mandatory.
  if (
#if GODOTTSX_NATIVE_CALL_SPEED
      (callback_context == V8TypedPairContext::CALLBACK_VALIDATED
          ? generation_exhausted || first_captured_epoch != arena_runtime_id ||
              first_captured_generation == 0 ||
              first_captured_generation > kV8TypedReceiverTokenMaxValue
          : !record_context_valid(first_captured_epoch, first_captured_generation)) ||
#else
      !record_context_valid(first_captured_epoch, first_captured_generation) ||
#endif
      first_candidate == nullptr || second_candidate == nullptr ||
      second_captured_epoch != first_captured_epoch ||
      second_captured_generation == 0 ||
      second_captured_generation > kV8TypedReceiverTokenMaxValue) {
    return false;
  }

  const auto address_belongs_to_range = [](
      uintptr_t address,
      const RecordAddressRange &range) {
    if (address < range.start || address >= range.end) return false;
    const uintptr_t delta = address - range.start;
    return delta % sizeof(V8TypedObjectRecord) == 0 &&
        delta / sizeof(V8TypedObjectRecord) < range.slot_count;
  };
  const auto find_range = [&](uintptr_t address) -> const RecordAddressRange * {
#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
    if (address_proof != nullptr) callback_address_first_lookup_count += 1;
#endif
    const auto upper = std::upper_bound(
        record_address_ranges.begin(),
        record_address_ranges.end(),
        address,
        [](uintptr_t candidate_address, const RecordAddressRange &range) {
          return candidate_address < range.start;
        });
    if (upper == record_address_ranges.begin()) return nullptr;
    const RecordAddressRange &range = *(upper - 1);
    return address_belongs_to_range(address, range) ? &range : nullptr;
  };

  const uintptr_t first_address =
      reinterpret_cast<uintptr_t>(first_candidate);
  const uintptr_t second_address =
      reinterpret_cast<uintptr_t>(second_candidate);
  const RecordAddressRange *first_range;
#if GODOTTSX_NATIVE_CALL_SPEED
  RecordAddressRange saved_range;
  if (address_proof != nullptr && address_proof->has(0)) {
    saved_range = {address_proof->receiver_page_start,
        address_proof->receiver_page_end, kRecordsPerPage,
        static_cast<const RecordPageStorage *>(address_proof->receiver_page)};
    first_range = &saved_range;
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_address_reuse_count += 1;
#endif
  } else
#endif
  first_range = find_range(first_address);
  if (first_range == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) {
    address_proof->receiver_page_start = first_range->start;
    address_proof->receiver_page_end = first_range->end;
    address_proof->receiver_page = first_range->page;
    address_proof->mask |= uint32_t(1);
  }
  if (address_proof == nullptr || !address_proof->has(1)) {
#endif
  const RecordAddressRange *second_range =
      address_belongs_to_range(second_address, *first_range)
      ? first_range
      : find_range(second_address);
  if (second_range == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) address_proof->mask |= uint32_t(1) << 1;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  else callback_address_reuse_count += 1;
#endif
#endif

#if GODOTTSX_NATIVE_CALL_SPEED
  if constexpr (!ProjectOutput) {
    if (!resolve_record_pointer_fields_to(
            first_candidate, first_captured_epoch, first_captured_generation,
            nullptr, first_role, RecordValidationStage::TOKEN_VALIDATED) ||
        !resolve_record_pointer_fields_to(
            second_candidate, second_captured_epoch, second_captured_generation,
            nullptr, second_role, RecordValidationStage::TOKEN_VALIDATED)) {
      return false;
    }
  } else {
#endif
  ValidatedV8TypedReceiver first;
  ValidatedV8TypedReceiver second;
  if (!resolve_record_pointer_fields(
          first_candidate,
          first_captured_epoch,
          first_captured_generation,
          first,
          first_role,
          RecordValidationStage::TOKEN_VALIDATED) ||
      !resolve_record_pointer_fields(
          second_candidate,
          second_captured_epoch,
          second_captured_generation,
          second,
          second_role,
          RecordValidationStage::TOKEN_VALIDATED)) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  *out_first = first;
  *out_second = second;
  }
#else
  out_first = first;
  out_second = second;
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  if (pin_disposition != nullptr) {
    pin_disposition->first = turn_pin_matches_admitted_record(
        first_candidate, first_captured_epoch, first_captured_generation);
    pin_disposition->second = turn_pin_matches_admitted_record(
        second_candidate, second_captured_epoch, second_captured_generation);
  }
#endif
  return true;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::resolve_record_pointer_pair(
    V8TypedObjectRecord *first_candidate,
    uint32_t first_captured_epoch,
    uint32_t first_captured_generation,
    V8TypedResolveRole first_role,
    ValidatedV8TypedReceiver &out_first,
    V8TypedObjectRecord *second_candidate,
    uint32_t second_captured_epoch,
    uint32_t second_captured_generation,
    V8TypedResolveRole second_role,
    ValidatedV8TypedReceiver &out_second,
    V8TypedCallbackAddressProof *address_proof,
    V8TypedCallPinDisposition *pin_disposition,
    V8TypedPairContext callback_context) const {
  return resolve_record_pointer_pair_impl<true>(
      first_candidate, first_captured_epoch, first_captured_generation,
      first_role, &out_first, second_candidate, second_captured_epoch,
      second_captured_generation, second_role, &out_second, address_proof,
      pin_disposition, callback_context);
}

bool V8TypedObjectArena::admit_record_pointer_pair(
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
    V8TypedPairContext callback_context) const {
  return resolve_record_pointer_pair_impl<false>(
      first_candidate, first_captured_epoch, first_captured_generation,
      first_role, nullptr, second_candidate, second_captured_epoch,
      second_captured_generation, second_role, nullptr, address_proof,
      pin_disposition, callback_context);
}
#endif

bool V8TypedObjectArena::resolve_trusted_record_pointer(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role) const {
  return resolve_record_pointer_fields(
      candidate, captured_epoch, captured_generation, out, role);
}

bool V8TypedObjectArena::resolve_trusted_record_pointer_after_callback_validation(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role) const {
  return resolve_record_pointer_fields(
      candidate,
      captured_epoch,
      captured_generation,
      out,
      role,
      RecordValidationStage::CALLBACK_VALIDATED);
}

bool V8TypedObjectArena::record_context_valid(
    uint32_t captured_epoch, uint32_t captured_generation) const {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) record_context_validation_count += 1;
#endif
  return owner && !disposed && registry != nullptr &&
      !runtime_epoch_exhausted && !generation_exhausted &&
      captured_epoch != 0 && captured_epoch == arena_runtime_id &&
      captured_generation != 0 && captured_epoch <= kV8TypedReceiverTokenMaxValue &&
      captured_generation <= kV8TypedReceiverTokenMaxValue;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::resolve_record_pointer_fields_to(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver *out_destination,
    V8TypedResolveRole role,
    RecordValidationStage stage) const {
  if (out_destination != nullptr) *out_destination = ValidatedV8TypedReceiver();
#else
bool V8TypedObjectArena::resolve_record_pointer_fields(
    V8TypedObjectRecord *candidate,
    uint32_t captured_epoch,
    uint32_t captured_generation,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role,
    RecordValidationStage stage) const {
  out = ValidatedV8TypedReceiver();
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  switch (role) {
    case V8TypedResolveRole::RECEIVER:
      receiver_resolve_count += 1;
      break;
    case V8TypedResolveRole::OBJECT_ARGUMENT:
      object_argument_resolve_count += 1;
      break;
    case V8TypedResolveRole::SECONDARY_RECEIVER_VALIDATE:
      secondary_receiver_validate_count += 1;
      break;
  }
#else
  (void)role;
#endif
  if (candidate == nullptr) return false;
  // A live arena record can already refer to a destroyed native Object. These
  // checks are production semantics, not probes; conversions may also re-enter
  // JS and recycle a record after the wrapper's generation was captured.
  if (stage == RecordValidationStage::CALLBACK_VALIDATED) {
    if (generation_exhausted ||
        captured_epoch != arena_runtime_id || captured_generation == 0) {
      return false;
    }
  } else if (stage == RecordValidationStage::FULL) {
    if (!record_context_valid(captured_epoch, captured_generation)) return false;
  } else if (stage != RecordValidationStage::TOKEN_VALIDATED) {
    return false;
  }

  V8TypedObjectRecord *record = candidate;
  if (!record->active || record->opaque.arena != this ||
      record->opaque.registry != registry ||
      record->opaque.runtime_id != captured_epoch ||
      record->opaque.generation != captured_generation ||
      record->opaque.owner_record != record ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  // 形状校验不是生命周期校验：它区分 namespace record 与引擎对象 record，
  // 防止 JS 把 namespace 对象当 receiver 交给 ptrcall。两次载入两次测试，release 保留。
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (namespace_record) {
    if (record->opaque.class_id != 0 || record->opaque.native_ptr != nullptr ||
        record->opaque.engine_object_ptr != nullptr) {
      return false;
    }
  } else if (record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (out_destination == nullptr) return true;
  ValidatedV8TypedReceiver &out = *out_destination;
#endif
  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
  return true;
}

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary V8TypedObjectArena::validation_phase_self_test(V8TypedObjectRecord *record) {
  Dictionary report;
  Array failures;
  int checks = 0;
  const auto check = [&](bool ok, const char *name) {
    ++checks;
    if (!ok) failures.push_back(String(name));
  };
  if (!is_owner_thread() || disposed || record == nullptr || !owns_record_address(record) || !record->active) {
    report["ok"] = false;
    report["failures"] = Array::make("setup");
    return report;
  }
  const uint32_t epoch = arena_runtime_id;
  const uint32_t generation = record->opaque.generation;
  const uint32_t wrong_epoch = epoch == 1 ? 2 : 1;
  const uint32_t wrong_generation = generation == 1 ? 2 : 1;
  V8TypedObjectRecord *interior = reinterpret_cast<V8TypedObjectRecord *>(
      reinterpret_cast<uintptr_t>(record) + 1);
  ValidatedV8TypedReceiver resolved;
  const auto resolve = [&](V8TypedObjectRecord *candidate, uint32_t e, uint32_t g) {
    return resolve_record_pointer(candidate, e, g, resolved, V8TypedResolveRole::RECEIVER);
  };
  check(resolve(record, epoch, generation) && resolved.record == record, "record.valid");
  check(!resolve(nullptr, epoch, generation), "record.null");
  check(!resolve(interior, epoch, generation), "record.interior-address");
  check(!resolve(record, 0, generation), "record.zero-epoch");
  check(!resolve(record, wrong_epoch, generation), "record.wrong-epoch");
  check(!resolve(record, epoch, 0), "record.zero-generation");
  check(!resolve(record, epoch, wrong_generation), "record.wrong-generation");
  check(!resolve(record, epoch, kV8TypedReceiverTokenMaxValue + 1), "record.generation-overflow");
  check(!resolve_trusted_record_pointer(record, 0, generation, resolved), "trusted.zero-epoch");
  check(!resolve_trusted_record_pointer_after_callback_validation(record, wrong_epoch, generation, resolved), "after-callback.wrong-epoch");
  check(!resolve_trusted_record_pointer_after_callback_validation(record, epoch, 0, resolved), "after-callback.zero-generation");
#if GODOTTSX_NATIVE_CALL_SPEED
  // 上面的公共合法入口已经建立 owner/session 前提；此区间不执行 JS。
  const auto admitted_resolve = [&](V8TypedObjectRecord *candidate, uint32_t e, uint32_t g) {
    return resolve_record_pointer_after_callback_validation(candidate, e, g, resolved);
  };
  check(admitted_resolve(record, epoch, generation) && resolved.record == record, "method-boundary.valid");
  check(!admitted_resolve(nullptr, epoch, generation), "method-boundary.null");
  check(!admitted_resolve(interior, epoch, generation), "method-boundary.interior-address");
  check(!admitted_resolve(reinterpret_cast<V8TypedObjectRecord *>(uintptr_t(8)), epoch, generation), "method-boundary.foreign-address");
  check(!admitted_resolve(record, 0, generation), "method-boundary.zero-epoch");
  check(!admitted_resolve(record, wrong_epoch, generation), "method-boundary.wrong-epoch");
  check(!admitted_resolve(record, epoch, 0), "method-boundary.zero-generation");
  check(!admitted_resolve(record, epoch, wrong_generation), "method-boundary.wrong-generation");
  check(!admitted_resolve(record, epoch, kV8TypedReceiverTokenMaxValue + 1), "method-boundary.generation-overflow");
  const bool saved_active = record->active;
  record->active = false;
  check(!admitted_resolve(record, epoch, generation), "method-boundary.inactive");
  record->active = saved_active;
  const bool saved_destroyed = record->native_destroyed.load(std::memory_order_acquire);
  record->native_destroyed.store(true, std::memory_order_release);
  check(!admitted_resolve(record, epoch, generation), "method-boundary.native-destroyed");
  record->native_destroyed.store(saved_destroyed, std::memory_order_release);
  const bool saved_exhausted = generation_exhausted;
  generation_exhausted = true;
  check(!admitted_resolve(record, epoch, generation), "method-boundary.exhausted");
  generation_exhausted = saved_exhausted;
  {
    // 只检验 setter 的状态拒绝；不伪装成真实 Node/GC 或 Host 交错测试。
    struct NodeGuardRestore {
      V8TypedObjectRecord *record;
      V8TypedObjectOwnership ownership;
      bool node_compatible;
      bool active;
      bool finalized;
      bool destroyed;
      ~NodeGuardRestore() {
        record->ownership = ownership;
        record->node_compatible = node_compatible;
        record->active = active;
        record->finalization_complete = finalized;
        record->native_destroyed.store(destroyed, std::memory_order_release);
      }
    } restore{record, record->ownership, record->node_compatible, record->active,
        record->finalization_complete, saved_destroyed};
    record->ownership = V8TypedObjectOwnership::JS_OWNED_OBJECT;
    record->node_compatible = true;
    check(set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.unchanged");
    record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
    check(!set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.wrong-ownership");
    record->ownership = V8TypedObjectOwnership::JS_OWNED_OBJECT;
    record->node_compatible = false;
    check(!set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.not-node");
    record->node_compatible = true;
    record->active = false;
    check(!set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.inactive");
    record->active = true;
    record->finalization_complete = true;
    check(!set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.finalized");
    record->finalization_complete = false;
    record->native_destroyed.store(true, std::memory_order_release);
    check(!set_js_owned_node_attached_on_owner_thread(record, record->node_attached), "node-setter.native-destroyed");
  }
#endif
  ValidatedV8TypedReceiver first, second;
  check(resolve_record_pointer_pair(record, epoch, generation, V8TypedResolveRole::RECEIVER, first,
      record, epoch, generation, V8TypedResolveRole::OBJECT_ARGUMENT, second), "pair.valid");
  check(!resolve_record_pointer_pair(record, epoch, generation, V8TypedResolveRole::RECEIVER, first,
      interior, epoch, generation, V8TypedResolveRole::OBJECT_ARGUMENT, second) &&
      first.record == nullptr && second.record == nullptr, "pair.interior-zero-outputs");
  check(!resolve_record_pointer_pair(record, epoch, generation, V8TypedResolveRole::RECEIVER, first,
      record, wrong_epoch, generation, V8TypedResolveRole::OBJECT_ARGUMENT, second), "pair.wrong-epoch");

  V8StableCallbackSlot *slot = nullptr;
  for (V8StableCallbackSlot *candidate : callback_slot_membership) {
    if (!candidate->tombstone && candidate->payload != nullptr) { slot = candidate; break; }
  }
  check(slot != nullptr, "callback.setup");
  if (slot != nullptr) {
    check(resolve_callback_slot(slot, slot->identity.kind, slot->identity.role, epoch) == slot->payload, "callback.valid");
    check(resolve_callback_slot(slot, slot->identity.kind, slot->identity.role, 0) == nullptr, "callback.zero-epoch");
    check(resolve_callback_slot(slot, slot->identity.kind, slot->identity.role, wrong_epoch) == nullptr, "callback.wrong-epoch");
    check(resolve_callback_slot(slot, slot->identity.kind, static_cast<V8CallbackSlotRole>(255), epoch) == nullptr, "callback.wrong-role");
    check(resolve_callback_slot(reinterpret_cast<V8StableCallbackSlot *>(record),
        slot->identity.kind, slot->identity.role, epoch) == nullptr, "callback.foreign-address");
    check(resolve_trusted_callback_slot(slot, slot->identity.kind, slot->identity.role, 0) == nullptr, "callback.trusted-zero-epoch");
#if GODOTTSX_NATIVE_CALL_SPEED
    uint64_t indexed_data = 0;
    check(encode_callback_slot_data(slot, indexed_data), "callback.indexed-encode");
    uint32_t decoded_epoch = 0;
    check(resolve_indexed_callback_slot(indexed_data, slot->identity.kind,
              slot->identity.role, &decoded_epoch) == slot->payload && decoded_epoch == epoch,
        "callback.indexed-valid");
    check(resolve_indexed_callback_slot(uint32_t(indexed_data), slot->identity.kind,
              slot->identity.role) == nullptr, "callback.indexed-zero-epoch");
    check(resolve_indexed_callback_slot((uint64_t(wrong_epoch) << 32) | uint32_t(indexed_data),
              slot->identity.kind, slot->identity.role) == nullptr, "callback.indexed-wrong-epoch");
    check(resolve_indexed_callback_slot((uint64_t(epoch) << 32) | UINT32_MAX,
              slot->identity.kind, slot->identity.role) == nullptr, "callback.indexed-out-of-range");
    check(resolve_indexed_callback_slot(indexed_data, slot->identity.kind,
              static_cast<V8CallbackSlotRole>(255)) == nullptr, "callback.indexed-wrong-role");
    decoded_epoch = epoch;
    check(resolve_indexed_callback_slot(0, slot->identity.kind, slot->identity.role,
              &decoded_epoch) == nullptr && decoded_epoch == 0, "callback.indexed-failure-output");
#endif
    bool wrong_thread_rejected = false;
    std::thread worker([&]() {
      ValidatedV8TypedReceiver output;
      V8TypedObjectAllocationFailure failure = V8TypedObjectAllocationFailure::NONE;
#if GODOTTSX_NATIVE_CALL_SPEED
      const V8TypedReceiverTokenSnapshot token{this, record, epoch, generation};
      V8TypedReceiverTokenSnapshot captured_token;
      const bool fast_wrong_thread_rejected =
          !capture_record_locator(record, generation, captured_token) &&
          !resolve_record_pointer_after_callback_validation(
              token, token.candidate, token.runtime_epoch, token.generation, output, nullptr, 0, nullptr) &&
          !resolve_trusted_record_pointer_after_callback_validation(token, output);
#else
      V8TypedReceiverTokenSnapshot token;
      token.arena = this;
      token.candidate = record;
      token.runtime_epoch = epoch;
      token.generation = generation;
      const bool fast_wrong_thread_rejected = true;
#endif
      wrong_thread_rejected =
          fast_wrong_thread_rejected &&
          !resolve_record_pointer(record, epoch, generation, output) &&
          resolve_callback_slot(slot, slot->identity.kind, slot->identity.role, epoch) == nullptr &&
          resolve_trusted_callback_slot(slot, slot->identity.kind, slot->identity.role, epoch) == nullptr &&
          !refresh_js_owned_node_state(token) &&
          allocate(0, 0, false, nullptr, false, true, nullptr, &failure,
              V8TypedObjectAllocationSource::ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION) == nullptr &&
          failure == V8TypedObjectAllocationFailure::CALLER_RETAINS_OWNERSHIP;
    });
    worker.join();
    check(wrong_thread_rejected, "wrong-thread.fail-closed");
  }
  report["ok"] = failures.is_empty();
  report["failures"] = failures;
  report["checks"] = checks;
  report["timingCollected"] = false;
  return report;
}

void V8TypedObjectArena::note_builtin_method_call() {
  if (!is_owner_thread() || disposed) return;
  builtin_method_call_count += 1;
}

void V8TypedObjectArena::note_fast_api_method_result(bool dispatched) {
  if (!is_owner_thread() || disposed) return;
  fast_api_method_call_count += 1;
  if (!dispatched) fast_api_method_reject_count += 1;
}

void V8TypedObjectArena::note_fast_api_property_get_result(bool dispatched) {
  if (!is_owner_thread() || disposed) return;
  fast_api_property_get_count += 1;
  if (!dispatched) fast_api_property_get_reject_count += 1;
}

void V8TypedObjectArena::note_fast_api_property_set_result(bool dispatched) {
  if (!is_owner_thread() || disposed) return;
  fast_api_property_set_count += 1;
  if (!dispatched) fast_api_property_set_reject_count += 1;
}

#endif

V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot(
    const V8CallbackIdentity &identity,
    void *payload) {
  return activate_callback_slot_with_hash(
      identity,
      hash_v8_callback_identity(identity),
      payload);
}

V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(
    const V8CallbackIdentity &identity,
    uint64_t logical_hash,
    void *payload) {
  if (!is_owner_thread() || disposed || isolate == nullptr || registry == nullptr ||
      runtime_epoch_exhausted || arena_runtime_id == 0 || logical_hash == 0 ||
      payload == nullptr) {
    return nullptr;
  }
  for (const std::unique_ptr<V8StableCallbackSlot> &owned : callback_slots) {
    V8StableCallbackSlot *slot = owned.get();
    if (slot != nullptr && slot->logical_hash == logical_hash) {
      if (slot->identity == identity) {
        slot->active_epoch = arena_runtime_id;
        slot->payload = payload;
        slot->tombstone = false;
        callback_slot_reuse_count += 1;
        return slot;
      }
      callback_slot_hash_collision_count += 1;
    }
  }

#if GODOTTSX_ENABLE_TEST_PROBES
  if (fail_next_callback_slot_allocation) {
    fail_next_callback_slot_allocation = false;
    return nullptr;
  }
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  // Only failed, not-yet-published insertions can pop the vector. Never wrap
  // an index: old Function Data must not acquire a different slot identity.
  if (callback_slots.size() >= std::numeric_limits<uint32_t>::max()) return nullptr;
#endif
  std::unique_ptr<V8StableCallbackSlot> owned(new (std::nothrow) V8StableCallbackSlot(
      this,
      isolate,
      identity,
      logical_hash,
      arena_runtime_id,
      payload
#if GODOTTSX_NATIVE_CALL_SPEED
      , uint32_t(callback_slots.size())
#endif
      ));
  if (owned == nullptr) return nullptr;
  V8StableCallbackSlot *slot = owned.get();
  bool membership_inserted = false;
  try {
    callback_slots.push_back(std::move(owned));
#if GODOTTSX_ENABLE_TEST_PROBES
    if (fail_next_callback_membership_insert) {
      fail_next_callback_membership_insert = false;
    } else
#endif
    {
      membership_inserted = callback_slot_membership.insert(slot).second;
    }
  } catch (const std::bad_alloc &) {
    membership_inserted = false;
  }
  if (!membership_inserted) {
    if (!callback_slots.empty() && callback_slots.back().get() == slot) {
      callback_slots.pop_back();
    }
    return nullptr;
  }
  return slot;
}

void V8TypedObjectArena::tombstone_callback_slot(V8StableCallbackSlot *slot) {
  if (!is_owner_thread() || slot == nullptr ||
      callback_slot_membership.find(slot) == callback_slot_membership.end()) {
    return;
  }
  slot->payload = nullptr;
  slot->tombstone = true;
}

void *V8TypedObjectArena::resolve_callback_slot(
    V8StableCallbackSlot *candidate,
    V8CallbackTokenKind expected_kind,
    V8CallbackSlotRole expected_role,
    uint32_t captured_epoch) const {
  if (candidate == nullptr || !callback_context_valid(captured_epoch)) {
    return nullptr;
  }
  if (callback_slot_membership.find(candidate) == callback_slot_membership.end()) {
    return nullptr;
  }
  return resolve_callback_slot_fields(
      candidate, expected_kind, expected_role, captured_epoch);
}

void *V8TypedObjectArena::resolve_trusted_callback_slot(
    V8StableCallbackSlot *candidate,
    V8CallbackTokenKind expected_kind,
    V8CallbackSlotRole expected_role,
    uint32_t captured_epoch) const {
  if (candidate == nullptr || !callback_context_valid(captured_epoch)) return nullptr;
  return resolve_callback_slot_fields(
      candidate, expected_kind, expected_role, captured_epoch);
}

bool V8TypedObjectArena::callback_context_valid(uint32_t captured_epoch) const {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) callback_context_validation_count += 1;
#endif
  return owner && !disposed && registry != nullptr && !runtime_epoch_exhausted &&
      captured_epoch != 0 && captured_epoch <= kV8TypedReceiverTokenMaxValue;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::encode_callback_slot_data(
    V8StableCallbackSlot *candidate, uint64_t &out) const {
  out = 0;
  // Cold publication only. Keep arbitrary C++ addresses out of the index read.
  if (!callback_context_valid(arena_runtime_id) || candidate == nullptr ||
      callback_slot_membership.find(candidate) == callback_slot_membership.end()) return false;
  const uint32_t index = candidate->slot_index;
  if (index >= callback_slots.size() || callback_slots[index].get() != candidate ||
      resolve_callback_slot_fields(candidate, candidate->identity.kind,
          candidate->identity.role, arena_runtime_id) == nullptr) return false;
  out = (uint64_t(arena_runtime_id) << 32) | index;
  return true;
}

void *V8TypedObjectArena::resolve_indexed_callback_slot(
    uint64_t token,
    V8CallbackTokenKind expected_kind,
    V8CallbackSlotRole expected_role,
    uint32_t *out_captured_epoch) const {
  if (out_captured_epoch != nullptr) *out_captured_epoch = 0;
  const uint32_t captured_epoch = uint32_t(token >> 32);
  const uint32_t index = uint32_t(token);
  // Owner admission precedes vector access; the bounds precede dereference.
  if (!callback_context_valid(captured_epoch) || index >= callback_slots.size()) return nullptr;
  V8StableCallbackSlot *candidate = callback_slots[index].get();
  if (candidate == nullptr || candidate->slot_index != index) return nullptr;
  void *payload = resolve_callback_slot_fields(
      candidate, expected_kind, expected_role, captured_epoch);
  if (payload != nullptr && out_captured_epoch != nullptr) *out_captured_epoch = captured_epoch;
  return payload;
}
#endif

void *V8TypedObjectArena::resolve_callback_slot_fields(
    V8StableCallbackSlot *candidate,
    V8CallbackTokenKind expected_kind,
    V8CallbackSlotRole expected_role,
    uint32_t captured_epoch) const {
  if (candidate->owner != this || candidate->isolate != isolate ||
      candidate->identity.kind != expected_kind ||
      candidate->identity.role != expected_role ||
      candidate->tombstone ||
      candidate->active_epoch == 0 ||
      captured_epoch != candidate->active_epoch ||
      candidate->active_epoch != arena_runtime_id || candidate->payload == nullptr) {
    return nullptr;
  }
  return candidate->payload;
}

v8::Local<v8::ObjectTemplate> V8TypedObjectArena::callback_data_template() {
#if GODOTTSX_ENABLE_TEST_PROBES
  if (fail_next_callback_data_template) {
    fail_next_callback_data_template = false;
    return v8::Local<v8::ObjectTemplate>();
  }
#endif
  if (stable_callback_data_template.IsEmpty()) {
    v8::Local<v8::ObjectTemplate> object_template =
        v8::ObjectTemplate::New(isolate);
    object_template->SetInternalFieldCount(2);
    stable_callback_data_template.Reset(isolate, object_template);
  }
  return stable_callback_data_template.Get(isolate);
}

GodotTSXTypedError V8TypedObjectArena::validate(
    V8TypedObjectRecord *record,
    GodotTSXTypedBindingRegistry *expected_registry,
    Object *&out_object) {
  out_object = nullptr;
  if (!is_owner_thread() || disposed || !owns_record(record) || !record->active ||
      record->disposal_in_progress ||
      record->opaque.arena != this || record->opaque.runtime_id != arena_runtime_id ||
      record->opaque.registry != expected_registry || expected_registry != registry ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  if (!record->opaque.object_id.is_valid()) {
    return record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT
        ? GodotTSXTypedError::OK
        : GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  Object *object = ensure_native_wrapper(record);
  if (object == nullptr) {
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  out_object = object;
  return GodotTSXTypedError::OK;
}

bool V8TypedObjectArena::ensure_handle(V8TypedObjectRecord *record) {
  if (!is_owner_thread() || record == nullptr || record->opaque.object_handle != 0) {
    return record != nullptr && record->opaque.object_handle != 0;
  }
  Object *object = nullptr;
  if (validate(record, registry, object) != GodotTSXTypedError::OK || object == nullptr) return false;
  record->opaque.object_handle = registry->bind_object_with_lifetime_guard(
      object,
      record->opaque.class_id,
      record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT,
      make_lifetime_guard(record));
  record->opaque.owns_handle = record->opaque.object_handle != 0;
  if (record->opaque.owns_handle) {
    record->lazy_handle_bound = true;
    lazy_handle_bind_count += 1;
  }
  return record->opaque.owns_handle;
}

GodotTSXTypedError V8TypedObjectArena::prepare_disposal_ticket(
    V8TypedObjectRecord *record,
    GodotTSXTypedBindingRegistry *expected_registry,
    V8ValidatedDisposalTicket &ticket) {
  return prepare_disposal_ticket(record, expected_registry, 0, 0, ticket);
}

GodotTSXTypedError V8TypedObjectArena::prepare_disposal_ticket(
    V8TypedObjectRecord *record,
    GodotTSXTypedBindingRegistry *expected_registry,
    uint32_t captured_runtime_id,
    uint32_t captured_generation,
    V8ValidatedDisposalTicket &ticket) {
  ticket = V8ValidatedDisposalTicket();
  if (!is_owner_thread() || disposed || !owns_record(record) || !record->active ||
      record->disposal_in_progress ||
      record->native_destroyed.load(std::memory_order_acquire) || record->opaque.arena != this ||
      record->opaque.runtime_id != arena_runtime_id ||
      (captured_runtime_id != 0 && record->opaque.runtime_id != captured_runtime_id) ||
      (captured_generation != 0 && record->opaque.generation != captured_generation) ||
      record->opaque.registry != expected_registry || expected_registry != registry ||
      !record->opaque.object_id.is_valid()) {
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }

  Object *object = record->opaque.native_ptr;
  if (object == nullptr) {
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }

  ticket.arena = this;
  ticket.record = record;
  ticket.registry = expected_registry;
  ticket.runtime_id = record->opaque.runtime_id;
  ticket.generation = record->opaque.generation;
  ticket.object_id = record->opaque.object_id;
  ticket.object = object;
  ticket.ownership = record->ownership;
  return GodotTSXTypedError::OK;
}

bool V8TypedObjectArena::commit_validated_disposal(
    const V8ValidatedDisposalTicket &ticket) {
  V8TypedObjectRecord *record = ticket.record;
  if (!is_owner_thread() || disposed || ticket.arena != this || record == nullptr ||
      ticket.registry != registry || record->opaque.arena != this ||
      record->opaque.runtime_id != ticket.runtime_id ||
      record->opaque.generation != ticket.generation ||
      record->opaque.registry != ticket.registry || !record->active ||
      record->disposal_in_progress ||
      record->native_destroyed.load() ||
      record->opaque.object_id != ticket.object_id ||
      record->opaque.native_ptr != ticket.object || ticket.object == nullptr ||
      record->ownership != ticket.ownership) {
    return false;
  }
  if (has_any_active_object_calls_fast() &&
      is_record_busy_in_active_object_call(record)) {
    GodotTSXTypedCallResult failure;
    failure.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    failure.message =
        "Typed Godot object cannot be freed synchronously while an active Object method call is executing on it.";
    set_signal_lifecycle_failure(failure, {});
    return false;
  }
  const bool direct_native_release =
      ticket.ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT;
  const bool released = direct_native_release
      ? release_validated_direct_native_record_on_owner_thread(
            record,
            ticket.object,
            true)
      : release_validated_record_on_owner_thread(
            record,
            ticket.object,
            true,
            ticket.detached_node_verified);
  if (!released) {
    return false;
  }
  explicit_dispose_count += 1;
  return true;
}

V8ImmediateDisposalResult V8TypedObjectArena::dispose_validated_receiver(
    V8TypedObjectRecord *record,
    uint32_t captured_runtime_id,
#if GODOTTSX_NATIVE_CALL_SPEED
    uint32_t captured_generation, V8TypedCallbackAddressProof *address_proof,
    const v8::FunctionCallbackInfo<v8::Value> *callback_scope) {
#else
    uint32_t captured_generation) {
#endif
  if (!is_owner_thread() || disposed) return V8ImmediateDisposalResult::OBJECT_DISPOSED;
  if (generation_exhausted) return V8ImmediateDisposalResult::GENERATION_EXHAUSTED;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!owns_record(record, address_proof) || !record->active ||
#else
  if (!owns_record(record) || !record->active ||
#endif
      record->disposal_in_progress ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != arena_runtime_id ||
      record->opaque.runtime_id != captured_runtime_id ||
      record->opaque.generation != captured_generation ||
      !record->opaque.object_id.is_valid() ||
      record->opaque.engine_object_ptr == nullptr) {
    return V8ImmediateDisposalResult::OBJECT_DISPOSED;
  }
  if (record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT) {
    return V8ImmediateDisposalResult::REF_COUNTED;
  }
  if (record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      record->ownership != V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
    return V8ImmediateDisposalResult::OBJECT_DISPOSED;
  }

#if GODOTTSX_NATIVE_CALL_SPEED
  // Complete the raw-destroy admission before its private no-reentry handoff.
  // Keep this after the original ownership errors, especially RefCounted.
  if (record->finalization_complete ||
      record->host_object_key != reinterpret_cast<uintptr_t>(
          record->opaque.engine_object_ptr)) {
    return V8ImmediateDisposalResult::COMMIT_FAILED;
  }
#endif
  const bool released =
      explicitly_destroy_validated_raw_engine_record_on_owner_thread(
          record,
#if GODOTTSX_NATIVE_CALL_SPEED
          true, callback_scope);
#else
          true);
#endif
  if (!released) {
    return V8ImmediateDisposalResult::COMMIT_FAILED;
  }
  explicit_dispose_count += 1;
  return V8ImmediateDisposalResult::COMMITTED;
}

bool V8TypedObjectArena::commit_validated_deferred_disposal(
    const V8ValidatedDisposalTicket &ticket,
    const std::function<GodotTSXTypedCallResult()> &destructive_action) {
  clear_signal_lifecycle_failure();
  V8TypedObjectRecord *record = ticket.record;
  if (!is_owner_thread() || disposed || ticket.arena != this || record == nullptr ||
      ticket.registry != registry || record->opaque.arena != this ||
      record->opaque.runtime_id != ticket.runtime_id ||
      record->opaque.generation != ticket.generation ||
      record->opaque.registry != ticket.registry || !record->active ||
      record->disposal_in_progress ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.object_id != ticket.object_id ||
      record->opaque.native_ptr != ticket.object || ticket.object == nullptr ||
      record->ownership != ticket.ownership ||
      (ticket.ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT &&
       ticket.ownership != V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) ||
      !destructive_action) {
    return false;
  }
  record->disposal_in_progress = true;
  SignalDisconnectTransaction transaction;
  if (!begin_signal_disconnect_transaction_for_record(record, transaction)) {
    record->disposal_in_progress = false;
    return false;
  }
  const GodotTSXTypedCallResult destructive_result = destructive_action();
  if (destructive_result.error != GodotTSXTypedError::OK) {
    rollback_signal_disconnect_transaction(transaction, destructive_result);
    record->disposal_in_progress = false;
    return false;
  }
  if (!retire_validated_deferred_record_on_owner_thread(
          record,
          ticket.object,
          true,
          true)) {
    GodotTSXTypedCallResult failure;
    failure.error = GodotTSXTypedError::JSB_OBJECT_DISPOSED;
    failure.message =
        "Typed Godot object changed after deferred destructive dispatch.";
    set_signal_lifecycle_failure(failure, {});
    record->disposal_in_progress = false;
    return false;
  }
  explicit_dispose_count += 1;
  return true;
}

bool V8TypedObjectArena::dispose(V8TypedObjectRecord *record) {
  V8ValidatedDisposalTicket ticket;
  if (prepare_disposal_ticket(record, registry, ticket) !=
      GodotTSXTypedError::OK) {
    if (!is_owner_thread() || disposed || record == nullptr ||
        !owns_record(record) || !record->active ||
        record->opaque.native_ptr != nullptr ||
        record->opaque.engine_object_ptr == nullptr) {
      return false;
    }
    return release_record_on_owner_thread(record, true);
  }
  return commit_validated_disposal(ticket);
}

void V8TypedObjectArena::enqueue_gc_release(V8TypedObjectRecord *record) {
  if (record == nullptr || record->opaque.arena != this) return;
  v8_note_record_liveness_mutation_for(record);
  bool expected = false;
  if (!record->queued_for_gc_release.compare_exchange_strong(expected, true)) return;
  pending_gc_release_count.fetch_add(1, std::memory_order_relaxed);
  V8TypedObjectRecord *head = pending_gc_head.load(std::memory_order_relaxed);
  do {
    record->pending_gc_next.store(head, std::memory_order_relaxed);
  } while (!pending_gc_head.compare_exchange_weak(
      head,
      record,
      std::memory_order_release,
      std::memory_order_relaxed));
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  v8_note_safepoint_work_mutation();
#endif
}

bool V8TypedObjectArena::attach_engine_object_host_binding(
    V8TypedObjectRecord *record,
    GDExtensionObjectPtr owner,
    bool fresh_non_ref_node) noexcept {
  if (record == nullptr || owner == nullptr || engine_object_host == nullptr ||
      engine_object_host_session == nullptr) {
    return false;
  }
  GodotTSXObjectRecordV1 actual = nullptr;
  GodotTSXObjectBindingStateV1 state = {
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const bool use_fresh_attach = fresh_non_ref_node &&
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
      engine_object_host == godottsx_public_object_api();
#else
      false;
#endif
  uint32_t result = GODOTTSX_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (use_fresh_attach) {
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    if (!godottsx_public_attach_fresh_non_ref_node(
            engine_object_host_session,
            reinterpret_cast<GodotTSXEngineObjectV1>(owner),
            record,
            &state)) {
      return false;
    }
    result = GODOTTSX_OBJECT_HOST_ATTACH_CREATED;
    actual = record;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    public_fresh_non_ref_node_attach_count += 1;
#endif
#endif
  } else {
    result = engine_object_host->attach(
        engine_object_host_session,
        owner,
        record,
        &actual,
        &state);
  }
  if (result != GODOTTSX_OBJECT_HOST_ATTACH_CREATED || actual != record) {
    return false;
  }
  record->engine_object_host_binding_flags = state.flags;
  record->engine_object_host_reference_count = state.reference_count;
  record->node_compatible =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE) != 0;
  record->node_attached =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
  if ((state.flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0) {
    uint64_t published =
        record->ref_transition_published.load(std::memory_order_acquire);
    if (ref_transition_count(published) == 0) {
      const uint64_t initial = state.reference_count > 1
          ? REF_TRANSITION_STATE_MASK
          : 0;
      (void)record->ref_transition_published.compare_exchange_strong(
          published,
          initial,
          std::memory_order_acq_rel,
          std::memory_order_acquire);
    }
    // Attach's native snapshot cannot consume notices published after it was
    // sampled. Leave their sequence pending; wrapper binding roots conservatively.
    record->ref_external_reference = state.reference_count > 1;
  }
  record->engine_object_host_binding_active.store(
      true,
      std::memory_order_release);
  return true;
}

bool V8TypedObjectArena::detach_engine_object_host_binding(
    V8TypedObjectRecord *record,
    bool *identity_revoked) noexcept {
  const bool already_revoked =
      identity_revoked != nullptr && *identity_revoked;
  if (identity_revoked != nullptr && !already_revoked) *identity_revoked = false;
  if (record == nullptr) return false;
  if (!record->engine_object_host_binding_active.load(
          std::memory_order_acquire)) {
    // A prior step in this same owner-thread transaction may already have
    // revoked the tuple (native-free callback or retained-Ref release).
    // Carry that proof through instead of taking the map mutex again.
    if (already_revoked ||
        record->native_destroyed.load(std::memory_order_acquire)) {
      if (identity_revoked != nullptr) *identity_revoked = true;
      return true;
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_detach_inactive_attempt_count += 1;
#endif
    const bool erased = erase_engine_identity_record(
        record,
        record->host_object_key,
        record->host_binding_runtime_id.load(std::memory_order_acquire),
        record->host_binding_generation.load(std::memory_order_acquire),
        false);
    if (identity_revoked != nullptr && erased) *identity_revoked = true;
    return true;
  }
  if (engine_object_host == nullptr || engine_object_host_session == nullptr ||
      record->host_object_key <= 1) {
    return false;
  }
  const uint32_t result = engine_object_host->detach(
      engine_object_host_session,
      reinterpret_cast<GodotTSXEngineObjectV1>(record->host_object_key),
      record);
  if (result != GODOTTSX_OBJECT_HOST_OK) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  record->mt_verified_unbind_token = 0;
#endif
  record->engine_object_host_binding_active.store(
      false,
      std::memory_order_release);
  const bool erased = erase_engine_identity_record(
      record,
      record->host_object_key,
      record->host_binding_runtime_id.load(std::memory_order_acquire),
      record->host_binding_generation.load(std::memory_order_acquire),
      false);
  if (identity_revoked != nullptr && erased) *identity_revoked = true;
  return true;
}

bool V8TypedObjectArena::release_retained_refcounted_through_host(
    GodotTSXEngineObjectV1 object,
    V8TypedObjectRecord *expected_or_null,
    bool &out_native_destroyed,
    bool *identity_revoked) noexcept {
  out_native_destroyed = false;
  if (identity_revoked != nullptr) *identity_revoked = false;
  if (object == nullptr || engine_object_host == nullptr ||
      engine_object_host_session == nullptr) {
    return false;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (expected_or_null != nullptr && ref_release_hook_for_test != nullptr) {
    const auto hook = ref_release_hook_for_test;
    void *hook_data = ref_release_hook_data_for_test;
    ref_release_hook_for_test = nullptr;
    ref_release_hook_data_for_test = nullptr;
    if (!hook(hook_data, expected_or_null)) return false;
  }
#endif
  uint8_t native_destroyed = 0;
  const uint32_t result = engine_object_host->release_retained_refcounted(
      engine_object_host_session,
      object,
      expected_or_null,
      &native_destroyed);
  if (result != GODOTTSX_OBJECT_HOST_OK) return false;
  if (expected_or_null != nullptr) {
#if GODOTTSX_NATIVE_CALL_SPEED
    expected_or_null->mt_verified_unbind_token = 0;
#endif
    expected_or_null->engine_object_host_binding_active.store(
        false,
        std::memory_order_release);
    const bool erased = erase_engine_identity_record(
        expected_or_null,
        expected_or_null->host_object_key,
        expected_or_null->host_binding_runtime_id.load(std::memory_order_acquire),
        expected_or_null->host_binding_generation.load(std::memory_order_acquire),
        false);
    if (identity_revoked != nullptr && erased) *identity_revoked = true;
  }
  out_native_destroyed = native_destroyed != 0;
  return true;
}

void V8TypedObjectArena::link_js_owned_node_record(
    V8TypedObjectRecord *record) {
  if (record == nullptr || record->js_owned_node_listed ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible) {
    return;
  }
  record->js_owned_node_previous = nullptr;
  record->js_owned_node_next = js_owned_node_head;
  if (js_owned_node_head != nullptr) {
    js_owned_node_head->js_owned_node_previous = record;
  }
  js_owned_node_head = record;
  record->js_owned_node_listed = true;
  js_owned_node_count += 1;
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  v8_note_safepoint_work_mutation();
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  js_owned_node_list_mutation_serial += 1;
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  js_owned_node_list_link_count += 1;
#endif
}

void V8TypedObjectArena::unlink_js_owned_node_record(
    V8TypedObjectRecord *record) {
  if (record == nullptr || !record->js_owned_node_listed) return;
  if (record->js_owned_node_previous != nullptr) {
    record->js_owned_node_previous->js_owned_node_next =
        record->js_owned_node_next;
  } else if (js_owned_node_head == record) {
    js_owned_node_head = record->js_owned_node_next;
  }
  if (record->js_owned_node_next != nullptr) {
    record->js_owned_node_next->js_owned_node_previous =
        record->js_owned_node_previous;
  }
  record->js_owned_node_previous = nullptr;
  record->js_owned_node_next = nullptr;
  record->js_owned_node_listed = false;
  if (js_owned_node_count > 0) js_owned_node_count -= 1;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  js_owned_node_list_mutation_serial += 1;
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  js_owned_node_list_unlink_count += 1;
#endif
}

bool V8TypedObjectArena::query_and_apply_js_owned_node_state(
    V8TypedObjectRecord *record) {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) node_cold_validation_count += 1;
#endif
  if (!owner || disposed || record == nullptr ||
      !owns_record_address(record)) {
    return false;
  }
  return query_and_apply_js_owned_node_state_in_valid_context(record);
}

bool V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(
    V8TypedObjectRecord *record) {
  if (!record->active || record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(
          std::memory_order_acquire)) {
    return true;
  }
  if (record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible) {
    return true;
  }
  if (engine_object_host == nullptr || engine_object_host_session == nullptr ||
      record->host_object_key <= 1) {
    node_state_query_failure_count += 1;
    return false;
  }
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  if (engine_object_host == godottsx_public_object_api() &&
      (record->engine_object_host_binding_flags &
       (GODOTTSX_OBJECT_BINDING_NODE | GODOTTSX_OBJECT_BINDING_REFCOUNTED)) ==
          GODOTTSX_OBJECT_BINDING_NODE) {
    bool attached = false;
    const uint32_t fast_result = godottsx_public_query_admitted_node_attached(
        engine_object_host_session,
        reinterpret_cast<GodotTSXEngineObjectV1>(record->host_object_key),
        record,
        &attached);
    node_state_query_count += 1;
    if (fast_result != GODOTTSX_OBJECT_HOST_OK) {
      node_state_query_failure_count += 1;
      return false;
    }
    if (record->node_attached == attached &&
        !record->native_destroyed.load(std::memory_order_acquire)) {
      return true;
    }
    if (attached) {
      record->engine_object_host_binding_flags |= GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
    } else {
      record->engine_object_host_binding_flags &= ~uint32_t(GODOTTSX_OBJECT_BINDING_NODE_ATTACHED);
    }
    return set_js_owned_node_attached_on_owner_thread(record, attached);
  }
#endif
  GodotTSXObjectBindingStateV1 state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint32_t result = engine_object_host->query_binding_state(
      engine_object_host_session,
      reinterpret_cast<GodotTSXEngineObjectV1>(record->host_object_key),
      record,
      &state);
  node_state_query_count += 1;
  if (result != GODOTTSX_OBJECT_HOST_OK ||
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE) == 0) {
    node_state_query_failure_count += 1;
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  // The Host query is the authoritative observation. If the projection is
  // unchanged, retain the last known Node bit and avoid re-running its setter.
  // Recheck native invalidation at the same acquire boundary as the setter.
  const bool attached =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
  if (record->node_attached == attached &&
      !record->native_destroyed.load(std::memory_order_acquire)) {
    return true;
  }
#endif
  record->engine_object_host_binding_flags = state.flags;
  record->engine_object_host_reference_count = state.reference_count;
  return set_js_owned_node_attached_on_owner_thread(
      record,
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0);
}

#if GODOTTSX_NATIVE_CALL_SPEED
void V8TypedObjectArena::begin_js_turn() {
  if (!is_owner_thread() || disposed || js_turn_depth == UINT32_MAX) return;
  if (js_turn_depth == 0) {
    node_state_journal_pressure_retry_allowed = true;
    if (js_turn_serial == UINT64_MAX) js_turn_serial = 1;
    else js_turn_serial += 1;
  }
  js_turn_depth += 1;
}

void V8TypedObjectArena::end_js_turn() {
  if (!is_owner_thread() || js_turn_depth == 0) return;
  js_turn_depth -= 1;
  if (js_turn_depth == 0 && receiver_turn_pin_head != nullptr) {
    release_receiver_turn_pins_at_outermost_turn();
  }
}

bool V8TypedObjectArena::js_turn_journal_active() const {
  return !disposed && js_turn_depth != 0 && is_owner_thread();
}

bool V8TypedObjectArena::receiver_turn_record_seen_before(
    V8TypedObjectRecord *record) {
  if (!js_turn_journal_active() || record == nullptr) return false;
  if (record->receiver_turn_seen_serial == js_turn_serial) return true;
  record->receiver_turn_seen_serial = js_turn_serial;
  return false;
}

bool V8TypedObjectArena::pin_record_for_js_turn(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedResolveRole role,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) {
  (void)role;
  if (!js_turn_journal_active() || known_record == nullptr ||
      token.arena != this || token.candidate != known_record ||
      token.runtime_epoch == 0 || token.generation == 0 ||
      !(address_proof != nullptr
          ? prove_callback_record_address(known_record, address_proof, proof_index)
          : owns_record_address(known_record))) {
    return false;
  }
  V8TypedObjectRecord *record = known_record;
  if (record->opaque.arena != this ||
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  if (record->receiver_turn_pin_queued) {
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_reuse_count += 1;
#endif
    return record->receiver_turn_pin_runtime_id == token.runtime_epoch &&
        record->receiver_turn_pin_generation == token.generation;
  }
  // Churn-heavy code can destroy an argument after its last call in the same
  // turn.  Do not let those already-invalid records consume the bounded pin
  // budget until turn end: native_destroyed/finalized records cannot be
  // dereferenced again, and removing their pin only re-enters the existing
  // recycle gate.  Live records remain bounded by the same hard maximum.
  if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX &&
      receiver_turn_pin_cleanup_needed) {
    receiver_turn_pin_cleanup_needed = false;
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_cleanup_scan_count += 1;
#endif
    V8TypedObjectRecord *cursor = receiver_turn_pin_head;
    while (cursor != nullptr &&
        receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
      receiver_turn_pin_cleanup_visited_count += 1;
#endif
      V8TypedObjectRecord *next = cursor->receiver_turn_pin_next;
      const bool invalid =
          cursor->opaque.arena != this ||
          cursor->opaque.runtime_id != arena_runtime_id ||
          cursor->opaque.generation == 0 || !cursor->active ||
          cursor->finalization_complete ||
          cursor->native_destroyed.load(std::memory_order_acquire);
      if (invalid && cursor->receiver_turn_pin_queued) {
        if (cursor->receiver_turn_pin_previous != nullptr) {
          cursor->receiver_turn_pin_previous->receiver_turn_pin_next =
              cursor->receiver_turn_pin_next;
        } else {
          receiver_turn_pin_head = cursor->receiver_turn_pin_next;
        }
        if (cursor->receiver_turn_pin_next != nullptr) {
          cursor->receiver_turn_pin_next->receiver_turn_pin_previous =
              cursor->receiver_turn_pin_previous;
        }
        if (receiver_turn_pin_count > 0) receiver_turn_pin_count -= 1;
        cursor->receiver_turn_pin_previous = nullptr;
        cursor->receiver_turn_pin_next = nullptr;
        cursor->receiver_turn_pin_runtime_id = 0;
        cursor->receiver_turn_pin_generation = 0;
        cursor->receiver_turn_pin_queued = false;
        // We stop once a slot is available; other invalid pins may remain.
        // Keep a cleanup opportunity until a full scan proves otherwise.
        receiver_turn_pin_cleanup_needed = true;
#if GODOTTSX_ENABLE_TEST_PROBES
        receiver_turn_pin_release_count += 1;
#endif
        try_recycle_record_on_owner_thread(cursor);
      }
      cursor = next;
    }
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  else if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
    receiver_turn_pin_cleanup_skipped_count += 1;
  }
#endif
  if (receiver_turn_pin_count >= GODOTTSX_RECEIVER_TURN_PIN_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_fallback_count += 1;
#endif
    return false;
  }
  record->receiver_turn_pin_runtime_id = token.runtime_epoch;
  record->receiver_turn_pin_generation = token.generation;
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
  receiver_turn_pin_peak_count = std::max<uint64_t>(
      receiver_turn_pin_peak_count, receiver_turn_pin_count);
#endif
  return true;
}

bool V8TypedObjectArena::resolve_pinned_record_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) {
  out = ValidatedV8TypedReceiver();
  // The address-range proof is deliberately retained before any record
  // dereference.  A wrapper can outlive a record, and pin reuse is only
  // admissible for a record that was already fully admitted in this turn.
  if (!is_owner_thread() || disposed || generation_exhausted ||
      token.arena != this || known_record == nullptr ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0 ||
      token.generation > kV8TypedReceiverTokenMaxValue ||
      !(address_proof != nullptr && token.candidate == known_record
          ? prove_callback_record_address(known_record, address_proof, proof_index)
          : owns_record_address(known_record)) ||
      !receiver_turn_pin_valid(token, known_record)) {
    return false;
  }

  V8TypedObjectRecord *record = known_record;
  if (record->opaque.registry != registry ||
      record->opaque.owner_record != record) {
    return false;
  }
  const bool namespace_record =
      record->ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT;
  if (namespace_record) {
    if (record->opaque.class_id != 0 ||
        record->opaque.native_ptr != nullptr ||
        record->opaque.engine_object_ptr != nullptr) {
      return false;
    }
  } else if (record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr) {
    return false;
  }

  out.record = record;
  out.native_ptr = record->opaque.native_ptr;
  out.engine_object_ptr = record->opaque.engine_object_ptr;
  out.native_ptr_slot = &record->opaque.native_ptr;
  out.registry = record->opaque.registry;
  out.class_id = record->opaque.class_id;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_turn_pin_reuse_count += 1;
  receiver_turn_pin_admission_reuse_count += 1;
#endif
  (void)role;
  return true;
}

bool V8TypedObjectArena::pin_receiver_for_js_turn(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedCallbackAddressProof *address_proof) {
  return pin_record_for_js_turn(
      token, known_record, V8TypedResolveRole::RECEIVER, address_proof, 0);
}

bool V8TypedObjectArena::resolve_pinned_receiver_after_callback_validation(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    ValidatedV8TypedReceiver &out,
    V8TypedCallbackAddressProof *address_proof) {
  return resolve_pinned_record_after_callback_validation(
      token, known_record, out, V8TypedResolveRole::RECEIVER, address_proof, 0);
}

bool V8TypedObjectArena::receiver_turn_pin_valid(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record) const {
  return js_turn_journal_active() && known_record != nullptr &&
      token.arena == this && token.candidate == known_record &&
      token.runtime_epoch == arena_runtime_id && token.generation != 0 &&
      known_record->receiver_turn_pin_queued &&
      known_record->receiver_turn_pin_runtime_id == token.runtime_epoch &&
      known_record->receiver_turn_pin_generation == token.generation &&
      known_record->opaque.arena == this &&
      known_record->opaque.runtime_id == token.runtime_epoch &&
      known_record->opaque.generation == token.generation &&
      known_record->active && !known_record->finalization_complete &&
      !known_record->native_destroyed.load(std::memory_order_acquire);
}

void V8TypedObjectArena::release_receiver_turn_pin_on_owner_thread(
    V8TypedObjectRecord *record) {
  if (!is_owner_thread() || record == nullptr ||
      !record->receiver_turn_pin_queued) {
    return;
  }
  V8TypedObjectRecord *const previous = record->receiver_turn_pin_previous;
  V8TypedObjectRecord *const next = record->receiver_turn_pin_next;
  if (previous != nullptr) {
    previous->receiver_turn_pin_next = next;
  } else if (receiver_turn_pin_head == record) {
    receiver_turn_pin_head = next;
  } else {
    return;
  }
  if (next != nullptr) next->receiver_turn_pin_previous = previous;
  if (receiver_turn_pin_count > 0) receiver_turn_pin_count -= 1;
  record->receiver_turn_pin_previous = nullptr;
  record->receiver_turn_pin_next = nullptr;
  record->receiver_turn_pin_runtime_id = 0;
  record->receiver_turn_pin_generation = 0;
  record->receiver_turn_pin_queued = false;
#if GODOTTSX_ENABLE_TEST_PROBES
  receiver_turn_pin_release_count += 1;
#endif
}

_NO_INLINE_ void V8TypedObjectArena::release_receiver_turn_pins_fast_on_owner_thread() {
  V8TypedObjectRecord *record = receiver_turn_pin_head;
  if (V8_LIKELY(record != nullptr && record->receiver_turn_pin_next == nullptr)) {
    receiver_turn_pin_head = nullptr;
    if (receiver_turn_pin_count > 0) receiver_turn_pin_count -= 1;
    record->receiver_turn_pin_previous = nullptr;
    record->receiver_turn_pin_next = nullptr;
    record->receiver_turn_pin_runtime_id = 0;
    record->receiver_turn_pin_generation = 0;
    record->receiver_turn_pin_queued = false;
    receiver_turn_pin_cleanup_needed = false;
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_release_count += 1;
#endif
    if (V8_UNLIKELY(record->finalization_complete && record->recycle_requested)) {
      try_recycle_record_on_owner_thread(record);
    }
    return;
  }
  release_receiver_turn_pins_at_outermost_turn();
}

void V8TypedObjectArena::release_receiver_turn_pins_at_outermost_turn() {
  if (!is_owner_thread()) return;
  while (receiver_turn_pin_head != nullptr) {
    V8TypedObjectRecord *record = receiver_turn_pin_head;
    receiver_turn_pin_head = record->receiver_turn_pin_next;
    if (receiver_turn_pin_head != nullptr) {
      receiver_turn_pin_head->receiver_turn_pin_previous = nullptr;
    }
    if (receiver_turn_pin_count > 0) receiver_turn_pin_count -= 1;
    record->receiver_turn_pin_previous = nullptr;
    record->receiver_turn_pin_next = nullptr;
    record->receiver_turn_pin_runtime_id = 0;
    record->receiver_turn_pin_generation = 0;
    record->receiver_turn_pin_queued = false;
#if GODOTTSX_ENABLE_TEST_PROBES
    receiver_turn_pin_release_count += 1;
#endif
    // A record freed while pinned can already have recycle_requested set, but
    // the existing recycle gate rejects it until the turn pin is released.
    if (V8_UNLIKELY(record->finalization_complete && record->recycle_requested)) {
      try_recycle_record_on_owner_thread(record);
    }
  }
  receiver_turn_pin_cleanup_needed = false;
}

void V8TypedObjectArena::retire_attached_node_journal_entries_on_pressure() {
  if (!js_turn_journal_active() ||
      node_state_journal_count < GODOTTSX_NODE_STATE_JOURNAL_MAX ||
      !node_state_journal_pressure_retry_allowed ||
      engine_object_host == nullptr || engine_object_host_session == nullptr ||
      engine_object_host->query_binding_state == nullptr) return;
  node_state_journal_pressure_retry_allowed = false;
  size_t visited = 0;
  size_t retired = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_pressure_scan_count += 1;
#endif
  V8TypedObjectRecord *record = node_state_journal_head;
  while (record != nullptr && visited < GODOTTSX_NODE_STATE_JOURNAL_MAX) {
    // Only the owner changes this existing intrusive list; Host state queries
    // do not invoke JS, finalize objects or consume owner queues.
    V8TypedObjectRecord *next = record->node_state_journal_next;
    visited += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    node_state_journal_pressure_visited_count += 1;
#endif
    const uint32_t epoch = record->node_state_journal_runtime_id;
    const uint32_t generation = record->node_state_journal_generation;
    const auto eligible = [&]() {
      return owns_record_address(record) && record->node_state_journal_queued &&
          record->opaque.arena == this && epoch == arena_runtime_id &&
          epoch != 0 && generation != 0 &&
          record->opaque.runtime_id == epoch &&
          record->opaque.generation == generation &&
          record->host_binding_runtime_id.load(std::memory_order_acquire) == epoch &&
          record->host_binding_generation.load(std::memory_order_acquire) == generation &&
          record->active && !record->finalization_complete &&
          !record->native_destroyed.load(std::memory_order_acquire) &&
          record->engine_object_host_binding_active.load(std::memory_order_acquire) &&
          record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
          record->node_compatible && record->host_object_key > 1 &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak();
    };
    if (eligible()) {
      GodotTSXObjectBindingStateV1 state{
          uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
      const uint32_t result = engine_object_host->query_binding_state(
          engine_object_host_session,
          reinterpret_cast<GodotTSXEngineObjectV1>(record->host_object_key),
          record,
          &state);
      node_state_query_count += 1;
      if (result != GODOTTSX_OBJECT_HOST_OK ||
          (state.flags & GODOTTSX_OBJECT_BINDING_NODE) == 0) {
        node_state_query_failure_count += 1;
      } else if ((state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0 &&
                 eligible()) {
        // Pressure never projects detached or weakens a Global. An attached
        // strong root replaces only redundant journal occupancy, not an ABA pin.
        record->engine_object_host_binding_flags = state.flags;
        record->engine_object_host_reference_count = state.reference_count;
        if (set_js_owned_node_attached_on_owner_thread(record, true) &&
            record->node_attached && eligible()) {
          cancel_js_owned_node_state_journal(record);
          retired += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
          node_state_journal_pressure_retired_count += 1;
#endif
        }
      }
    }
    record = next;
  }
  // A successful half-batch amortizes MAX queries over at least MAX/2 freed
  // slots. A failed/sparse tail cannot rescan until natural cancellation or
  // the next outermost turn; callers retain the original immediate fallback.
  node_state_journal_pressure_retry_allowed =
      retired >= GODOTTSX_NODE_STATE_JOURNAL_MAX / 2;
}

bool V8TypedObjectArena::mark_js_owned_node_state_dirty_after_validated_call(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) {
  if (!js_turn_journal_active_fast() || known_record == nullptr ||
      token.arena != this || token.candidate != known_record ||
      token.runtime_epoch == 0 || token.generation == 0 ||
      !(address_proof != nullptr
          ? prove_callback_record_address(known_record, address_proof, proof_index)
          : owns_record_address(known_record))) {
    return false;
  }
  V8TypedObjectRecord *record = known_record;
  if (record->opaque.arena != this ||
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(
          std::memory_order_acquire) ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible || record->host_object_key <= 1) {
    return false;
  }
  return enqueue_node_state_for_admitted_record(
      record, token.runtime_epoch, token.generation);
}

bool V8TypedObjectArena::enqueue_node_state_for_admitted_record(
    V8TypedObjectRecord *record, uint32_t runtime_id, uint32_t generation) {
  if (record->node_state_journal_queued) {
    return record->node_state_journal_runtime_id == runtime_id &&
        record->node_state_journal_generation == generation;
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
    retire_attached_node_journal_entries_on_pressure();
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
    node_state_journal_fallback_count += 1;
#endif
    return false;
  }
  if (!record->js_object.IsEmpty() && record->js_object.IsWeak()) {
    record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
    record->node_state_journal_pinned = true;
  }
  record->node_state_journal_runtime_id = runtime_id;
  record->node_state_journal_generation = generation;
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = node_state_journal_head;
  if (node_state_journal_head != nullptr) {
    node_state_journal_head->node_state_journal_previous = record;
  }
  node_state_journal_head = record;
  const bool was_empty = (node_state_journal_count == 0);
  record->node_state_journal_queued = true;
  node_state_journal_count += 1;
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  if (V8_UNLIKELY(was_empty)) v8_note_safepoint_work_mutation();
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_enqueue_count += 1;
#endif
  return true;
}

bool V8TypedObjectArena::retain_new_js_owned_node_for_js_turn(
    V8TypedObjectRecord *record,
    V8TypedCallbackAddressProof *address_proof) {
  if (!js_turn_journal_active() || record == nullptr ||
      !(address_proof != nullptr
          ? prove_callback_record_address(record, address_proof, 0)
          : owns_record_address(record)) || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->js_created || !record->node_compatible ||
      record->node_attached || record->opaque.runtime_id == 0 ||
      record->opaque.generation == 0 || record->opaque.arena != this) {
    return false;
  }
  // A repeated materialization of the same record must preserve the existing
  // journal admission; never replace it with a weak Global while the turn is
  // still active.
  if (record->node_state_journal_queued) {
    return record->node_state_journal_pinned;
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
    retire_attached_node_journal_entries_on_pressure();
  }
  if (node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
#if GODOTTSX_ENABLE_TEST_PROBES
    node_state_journal_fallback_count += 1;
#endif
    return false;
  }
  if (record->js_object.IsEmpty()) return false;
  if (record->js_object.IsWeak()) {
    record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
  }
  record->node_state_journal_runtime_id = record->opaque.runtime_id;
  record->node_state_journal_generation = record->opaque.generation;
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = node_state_journal_head;
  if (node_state_journal_head != nullptr) {
    node_state_journal_head->node_state_journal_previous = record;
  }
  node_state_journal_head = record;
  record->node_state_journal_queued = true;
  record->node_state_journal_pinned = true;
  node_state_journal_count += 1;
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  v8_note_safepoint_work_mutation();
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_enqueue_count += 1;
  node_state_journal_newborn_enqueue_count += 1;
#endif
  return true;
}

void V8TypedObjectArena::cancel_js_owned_node_state_journal(
    V8TypedObjectRecord *record) {
  if (!is_owner_thread() || record == nullptr ||
      !owns_record_address(record) || !record->node_state_journal_queued) {
    return;
  }
  V8TypedObjectRecord *previous = record->node_state_journal_previous;
  V8TypedObjectRecord *next = record->node_state_journal_next;
  if (previous != nullptr) {
    previous->node_state_journal_next = next;
  } else if (node_state_journal_head == record) {
    node_state_journal_head = next;
  }
  if (next != nullptr) next->node_state_journal_previous = previous;
  if (node_state_journal_count > 0) node_state_journal_count -= 1;
  if (node_state_journal_count <= GODOTTSX_NODE_STATE_JOURNAL_MAX / 2) {
    node_state_journal_pressure_retry_allowed = true;
  }
  const bool still_live =
      record->opaque.arena == this && record->active &&
      !record->finalization_complete &&
      !record->native_destroyed.load(std::memory_order_acquire);
  if (record->node_state_journal_pinned && still_live) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION
    // Pressure retirement or a cancelled release can leave a live newborn
    // outside the journal. Enroll it before restoring the ordinary root.
    if (!strong_non_ref_wrapper_policy && !record->js_owned_node_listed) {
      link_js_owned_node_record(record);
    }
#endif
    (void)restore_js_owned_node_wrapper_root_on_owner_thread(record);
  }
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = nullptr;
  record->node_state_journal_runtime_id = 0;
  record->node_state_journal_generation = 0;
  record->node_state_journal_last_flush_serial = 0;
  record->node_state_journal_queued = false;
  record->node_state_journal_pinned = false;
#if GODOTTSX_ENABLE_TEST_PROBES
  node_state_journal_cancel_count += 1;
#endif
}

bool V8TypedObjectArena::flush_js_owned_node_state_journal_at_safepoint() {
  if (!is_owner_thread() || disposed) return false;
  const uint64_t flush_serial = ++node_state_journal_flush_serial;
  while (node_state_journal_head != nullptr) {
    V8TypedObjectRecord *record = node_state_journal_head;
    const uint32_t captured_runtime_id = record->node_state_journal_runtime_id;
    const uint32_t captured_generation = record->node_state_journal_generation;
    const bool was_pinned = record->node_state_journal_pinned;
    V8TypedObjectRecord *next = record->node_state_journal_next;
    const bool tuple_valid =
        owns_record_address(record) && record->opaque.arena == this &&
        record->opaque.runtime_id == captured_runtime_id &&
        record->opaque.generation == captured_generation &&
        record->host_binding_runtime_id.load(std::memory_order_acquire) ==
            captured_runtime_id &&
        record->host_binding_generation.load(std::memory_order_acquire) ==
            captured_generation;
    const bool still_live = record->active && !record->finalization_complete &&
        !record->native_destroyed.load(std::memory_order_acquire);
    const bool may_query = tuple_valid && still_live &&
        record->engine_object_host_binding_active.load(std::memory_order_acquire);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION
    const bool needs_live_list_entry = was_pinned &&
        !strong_non_ref_wrapper_policy && !record->js_owned_node_listed;
    if (needs_live_list_entry && still_live && !may_query) {
      // This is the only registration of this live Node until its first
      // observation. Retain the journal and its pin on a failed handoff.
      return false;
    }
#endif
    if (may_query && !query_and_apply_js_owned_node_state_in_valid_context(record)) {
      // A newborn may never have observed ancestry. Keep the exact entry and
      // its root for the next safepoint or teardown attempt.
      return false;
    }
    node_state_journal_head = next;
    if (node_state_journal_head != nullptr) {
      node_state_journal_head->node_state_journal_previous = nullptr;
    }
    if (node_state_journal_count > 0) node_state_journal_count -= 1;
    record->node_state_journal_previous = nullptr;
    record->node_state_journal_next = nullptr;
    record->node_state_journal_queued = false;
    if (tuple_valid && record->active && !record->finalization_complete &&
        !record->native_destroyed.load(std::memory_order_acquire) &&
        was_pinned) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION
      if (needs_live_list_entry) link_js_owned_node_record(record);
#endif
      (void)restore_js_owned_node_wrapper_root_on_owner_thread(record);
    }
    record->node_state_journal_runtime_id = 0;
    record->node_state_journal_generation = 0;
    record->node_state_journal_last_flush_serial = flush_serial;
    record->node_state_journal_pinned = false;
#if GODOTTSX_ENABLE_TEST_PROBES
    node_state_journal_flush_count += 1;
#endif
    // Re-enter the existing recycle gate after clearing the journal blocker.
    // Live records are rejected by that gate.
    try_recycle_record_on_owner_thread(record);
  }
  return true;
}
#endif

#if GODOTTSX_ENABLE_TEST_PROBES
void V8TypedObjectArena::note_public_native_node_state_projection_try(
    uint32_t method_id, bool eligible) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  if (!is_owner_thread() || disposed ||
      (method_id != 3003u && method_id != 3004u)) return;
  public_native_node_state_projection_try_count += 1;
  if (eligible) public_native_node_state_projection_try_eligible_count += 1;
#else
  (void)method_id;
  (void)eligible;
#endif
}

void V8TypedObjectArena::note_teardown_failure_stage(const char *stage) {
  teardown_failure_stage = stage == nullptr ? String() : String(stage);
}
#endif

bool V8TypedObjectArena::refresh_js_owned_node_state(
    const V8TypedReceiverTokenSnapshot &token) {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) node_token_validation_count += 1;
#endif
  if (!owner || disposed || token.arena != this || token.candidate == nullptr ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0) {
    return false;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  node_token_address_lookup_count += 1;
#endif
  if (!owns_record_address(token.candidate)) return false;
  return refresh_js_owned_node_state_after_address_validation(token);
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::refresh_js_owned_node_state_after_validated_call(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record) {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) node_token_validation_count += 1;
#endif
  if (!owner || disposed || token.arena != this || token.candidate == nullptr ||
      token.candidate != known_record || token.runtime_epoch != arena_runtime_id ||
      token.generation == 0) return false;
  // Pages survive until the entered isolate has been disposed. The original
  // generation is still checked below: native reentry may recycle the record.
#if GODOTTSX_ENABLE_TEST_PROBES
  node_post_call_known_address_count += 1;
#endif
  return refresh_js_owned_node_state_after_address_validation(token);
}

bool V8TypedObjectArena::project_js_owned_node_state_from_native_after_validated_call(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index,
    const V8TypedReceiverTokenSnapshot *receiver_token) {
  if (!is_owner_thread() || disposed || token.arena != this ||
      token.candidate == nullptr || token.candidate != known_record ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    public_native_node_state_projection_token_reject_count += 1;
#endif
    return false;
  }
  const bool address_proved = address_proof != nullptr
      ? prove_callback_record_address(known_record, address_proof, proof_index)
      : owns_record_address(known_record);
  if (!address_proved) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    public_native_node_state_projection_proof_reject_count += 1;
#endif
    return false;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
  public_native_node_state_projection_attempt_count += 1;
#endif
  V8TypedObjectRecord *record = known_record;
  const bool record_arena_reject = record->opaque.arena != this;
  const bool record_generation_reject =
      record->opaque.runtime_id != token.runtime_epoch ||
      record->opaque.generation != token.generation;
  const bool record_liveness_reject =
      !record->active || record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire);
  const bool record_host_reject =
      !record->engine_object_host_binding_active.load(std::memory_order_acquire);
  const bool record_ownership_reject =
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT;
  const bool record_creation_reject = !record->js_created;
  const bool record_node_reject = !record->node_compatible;
  const bool record_native_ptr_reject = record->opaque.engine_object_ptr == nullptr;
  if (record_arena_reject || record_generation_reject || record_liveness_reject ||
      record_host_reject || record_ownership_reject || record_creation_reject ||
      record_node_reject || record_native_ptr_reject) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    public_native_node_state_projection_record_reject_count += 1;
    if (record_arena_reject) public_native_node_state_projection_arena_reject_count += 1;
    if (record_generation_reject) public_native_node_state_projection_generation_reject_count += 1;
    if (record_liveness_reject) public_native_node_state_projection_liveness_reject_count += 1;
    if (record_host_reject) public_native_node_state_projection_host_reject_count += 1;
    if (record_ownership_reject) public_native_node_state_projection_ownership_reject_count += 1;
    if (record_creation_reject) public_native_node_state_projection_creation_reject_count += 1;
    if (record_node_reject) public_native_node_state_projection_node_reject_count += 1;
    if (record_native_ptr_reject) public_native_node_state_projection_native_ptr_reject_count += 1;
#endif
    return false;
  }

#if GODOTTSX_NATIVE_CALL_SPEED
  // Required-Object Node calls execute inside the same owner-thread JS turn as
  // the surrounding script.  Reuse the existing bounded journal before doing
  // an immediate state query: the journal pins the wrapper, coalesces repeated
  // add/remove operations for the same record, and lets the existing safepoint
  // perform the authoritative parent/tree observation.  All token, generation,
  // ownership and native-destroy checks above remain the admission boundary.
  // A receiver whose own Node state is still journaled is different: a nested
  // add/remove can observe a newly attached parent before the outer turn has
  // flushed it.  Keep the old immediate observation for that case; otherwise
  // deferring the argument would make the child state depend on an unobserved
  // receiver state and adds cancellation work on parent-cascade destruction.
  bool receiver_state_known_for_journal = true;
  if (receiver_token != nullptr) {
    receiver_state_known_for_journal =
        receiver_token->arena == this && receiver_token->candidate != nullptr &&
        receiver_token->runtime_epoch == arena_runtime_id &&
        receiver_token->generation != 0 &&
        prove_callback_record_address(
            receiver_token->candidate, address_proof, 0);
    if (receiver_state_known_for_journal) {
      const V8TypedObjectRecord *receiver_record = receiver_token->candidate;
      receiver_state_known_for_journal =
          receiver_record->active && !receiver_record->finalization_complete &&
          !receiver_record->native_destroyed.load(std::memory_order_acquire) &&
          receiver_record->node_compatible &&
          !receiver_record->node_state_journal_queued;
    }
  }
  if (receiver_state_known_for_journal && js_turn_journal_active()) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION
    // The argument is already admitted. Inspecting the receiver above cannot
    // reenter. Recheck the two flags a native death notice can change before
    // reusing the same argument generation in the journal.
    if (!record->native_destroyed.load(std::memory_order_acquire) &&
        record->engine_object_host_binding_active.load(std::memory_order_acquire) &&
        record->host_object_key > 1 &&
        enqueue_node_state_for_admitted_record(
            record, token.runtime_epoch, token.generation)) {
      return true;
    }
#else
    if (mark_js_owned_node_state_dirty_after_validated_call(
            token, known_record, address_proof, proof_index)) {
      return true;
    }
#endif
  }
#endif

  bool attached = false;
  if (!godottsx_public_query_node_attached(
          record->opaque.engine_object_ptr, &attached)) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    public_native_node_state_projection_cast_reject_count += 1;
#endif
    return false;
  }
  // The public helper uses the same Node parent/tree expression as Host's
  // write_binding_state, through cached GDExtension MethodBind ptrcalls.
  if (record->native_destroyed.load(std::memory_order_acquire) ||
      !record->active || record->finalization_complete) {
    return false;
  }
  const bool projected = set_js_owned_node_attached_on_owner_thread(record, attached);
#if GODOTTSX_NATIVE_CALL_SPEED
  // A journal can be full of newborn, not-yet-attached records while a
  // constructor batch is being published.  Once this fallback has observed
  // the current record, reopen the single bounded pressure pass so attached
  // entries can be retired and future calls can re-enter the journal.  The
  // pressure pass itself is owner-thread-only, Host-query-only, and retains
  // the existing generation/native-destroy eligibility checks.
  if (projected && js_turn_journal_active() &&
      node_state_journal_count >= GODOTTSX_NODE_STATE_JOURNAL_MAX) {
    node_state_journal_pressure_retry_allowed = true;
    retire_attached_node_journal_entries_on_pressure();
  }
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
  if (projected) public_native_node_state_projection_count += 1;
  else public_native_node_state_projection_setter_reject_count += 1;
#endif
  return projected;
}

bool V8TypedObjectArena::accept_strong_non_ref_object_after_native_call(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) const {
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!strong_non_ref_wrapper_policy || !is_owner_thread() || disposed ||
      token.arena != this || token.candidate == nullptr ||
      token.candidate != known_record ||
      token.runtime_epoch != arena_runtime_id || token.generation == 0 ||
      !prove_callback_record_address(known_record, address_proof, proof_index)) {
    return false;
  }
  const V8TypedObjectRecord *record = known_record;
  return record->opaque.arena == this &&
      record->opaque.registry == registry &&
      record->opaque.runtime_id == token.runtime_epoch &&
      record->opaque.generation == token.generation &&
      record->active && !record->finalization_complete &&
      !record->native_destroyed.load(std::memory_order_acquire) &&
      record->engine_object_host_binding_active.load(
          std::memory_order_acquire) &&
      record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      !record->direct_ref_retained && record->node_compatible;
#else
  (void)token;
  (void)known_record;
  (void)address_proof;
  (void)proof_index;
  return false;
#endif
}

bool V8TypedObjectArena::apply_js_owned_node_state_after_fused_query(
    const V8TypedReceiverTokenSnapshot &token,
    V8TypedObjectRecord *known_record,
    const GodotTSXObjectBindingStateV1 &state) {
  const bool owner = is_owner_thread();
#if GODOTTSX_ENABLE_TEST_PROBES
  if (owner) node_token_validation_count += 1;
#endif
  if (!owner || disposed || token.arena != this || token.candidate == nullptr ||
      token.candidate != known_record || token.runtime_epoch != arena_runtime_id ||
      token.generation == 0 || !owns_record_address(known_record)) {
    return false;
  }
  if (known_record->opaque.runtime_id != token.runtime_epoch ||
      known_record->opaque.generation != token.generation) {
    return false;
  }
  if (!known_record->active || known_record->finalization_complete ||
      known_record->native_destroyed.load(std::memory_order_acquire) ||
      !known_record->engine_object_host_binding_active.load(
          std::memory_order_acquire)) {
    return true;
  }
  if (known_record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !known_record->node_compatible ||
      state.struct_size < sizeof(GodotTSXObjectBindingStateV1) ||
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE) == 0) {
    return false;
  }
  // The Host has already performed the authoritative query synchronously;
  // retain the same diagnostic accounting as the ordinary query path.
  node_state_query_count += 1;
#if GODOTTSX_NATIVE_CALL_SPEED
  const bool attached =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
  if (known_record->node_attached == attached &&
      !known_record->native_destroyed.load(std::memory_order_acquire)) {
    return true;
  }
#endif
  known_record->engine_object_host_binding_flags = state.flags;
  known_record->engine_object_host_reference_count = state.reference_count;
  return set_js_owned_node_attached_on_owner_thread(known_record, attached);
}
#endif

bool V8TypedObjectArena::refresh_js_owned_node_state_after_address_validation(
    const V8TypedReceiverTokenSnapshot &token) {
  if (token.candidate->opaque.runtime_id != token.runtime_epoch ||
      token.candidate->opaque.generation != token.generation) {
    return false;
  }
  return query_and_apply_js_owned_node_state_in_valid_context(token.candidate);
}

#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
Dictionary V8TypedObjectArena::trusted_call_boundary_self_test(V8TypedObjectRecord *record) {
  Dictionary report;
  Array failures;
  int checks = 0;
  const auto check = [&](bool result, const char *name) {
    ++checks;
    if (!result) failures.push_back(String(name));
  };
  if (!is_owner_thread() || record == nullptr || !owns_record_address(record) || !record->active) {
    report["ok"] = false;
    return report;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  const V8TypedReceiverTokenSnapshot token{this, record, record->opaque.runtime_id,
      record->opaque.generation, V8TypedReceiverTokenSnapshot::AddressOwned{}};
#else
  const V8TypedReceiverTokenSnapshot token{this, record, record->opaque.runtime_id, record->opaque.generation};
#endif
  V8TypedCallbackAddressProof address_proof;
  ValidatedV8TypedReceiver proof_resolved;
  check(!address_proof.has(0) && !address_proof.has(32), "address-proof.fresh-bounded");
  const uint64_t lookups_before = callback_address_first_lookup_count;
  (void)resolve_pinned_record_after_callback_validation(
      token, record, proof_resolved, V8TypedResolveRole::RECEIVER, &address_proof, 0);
  check(address_proof.has(0) && callback_address_first_lookup_count == lookups_before + 1,
      "address-proof.first-membership-retained");
  const uint64_t reuse_before = callback_address_reuse_count;
  check(resolve_record_pointer(record, token.runtime_epoch, token.generation,
          proof_resolved, V8TypedResolveRole::RECEIVER, &address_proof, 0) &&
      callback_address_first_lookup_count == lookups_before + 1 &&
      callback_address_reuse_count == reuse_before + 1,
      "address-proof.full-fallback-reuses-address-only");
  const uint32_t proof_generation = record->opaque.generation;
  record->opaque.generation = proof_generation == 1 ? 2 : 1;
  check(!resolve_record_pointer_after_callback_validation(record, token.runtime_epoch,
      token.generation, proof_resolved, &address_proof, 0), "address-proof.generation-still-dynamic");
  record->opaque.generation = proof_generation;
  const bool proof_destroyed = record->native_destroyed.load(std::memory_order_acquire);
  record->native_destroyed.store(true, std::memory_order_release);
  check(!resolve_record_pointer_after_callback_validation(record, token.runtime_epoch,
      token.generation, proof_resolved, &address_proof, 0), "address-proof.destroyed-still-dynamic");
  record->native_destroyed.store(proof_destroyed, std::memory_order_release);
  bool proof_worker_accepted = true;
  std::thread proof_worker([&]() {
    ValidatedV8TypedReceiver output;
    proof_worker_accepted = resolve_record_pointer(record, token.runtime_epoch,
        token.generation, output, V8TypedResolveRole::RECEIVER, &address_proof, 0);
  });
  proof_worker.join();
  check(!proof_worker_accepted, "address-proof.wrong-thread-rejected-before-reuse");
  V8TypedCallbackAddressProof bad_address_proof;
  check(!resolve_record_pointer(reinterpret_cast<V8TypedObjectRecord *>(uintptr_t(1)),
          token.runtime_epoch, token.generation, proof_resolved,
          V8TypedResolveRole::RECEIVER, &bad_address_proof, 0) && !bad_address_proof.has(0),
      "address-proof.invalid-address-does-not-publish");
  const uint64_t pair_lookups_before = callback_address_first_lookup_count;
  ValidatedV8TypedReceiver pair_argument;
  check(resolve_record_pointer_pair(record, token.runtime_epoch, token.generation,
          V8TypedResolveRole::RECEIVER, proof_resolved, record, token.runtime_epoch,
          token.generation, V8TypedResolveRole::OBJECT_ARGUMENT, pair_argument, &address_proof) &&
      address_proof.has(1) && callback_address_first_lookup_count == pair_lookups_before,
      "address-proof.pair-same-page-retained");
  check(sizeof(V8TypedCallbackAddressProof) <= 32, "address-proof.bounded-local-storage");
  check(refresh_js_owned_node_state_after_validated_call(token, record), "valid-known-record");
  check(!refresh_js_owned_node_state_after_validated_call(token, nullptr), "missing-address-proof");
#if GODOTTSX_NATIVE_CALL_SPEED
  auto invalid = V8TypedReceiverTokenSnapshot(this,
      reinterpret_cast<V8TypedObjectRecord *>(uintptr_t(1)), token.runtime_epoch, token.generation);
  check(!refresh_js_owned_node_state(invalid), "public-invalid-address");
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "mismatched-address-proof");
  invalid = V8TypedReceiverTokenSnapshot(nullptr, record, token.runtime_epoch, token.generation);
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "foreign-arena");
  invalid = V8TypedReceiverTokenSnapshot(this, record, 0, token.generation);
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "old-epoch");
  invalid = V8TypedReceiverTokenSnapshot(this, record, token.runtime_epoch, 0);
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "zero-generation");
#else
  auto invalid = token;
  invalid.candidate = reinterpret_cast<V8TypedObjectRecord *>(uintptr_t(1));
  check(!refresh_js_owned_node_state(invalid), "public-invalid-address");
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "mismatched-address-proof");
  invalid = token;
  invalid.arena = nullptr;
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "foreign-arena");
  invalid = token;
  invalid.runtime_epoch = 0;
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "old-epoch");
  invalid = token;
  invalid.generation = 0;
  check(!refresh_js_owned_node_state_after_validated_call(invalid, record), "zero-generation");
#endif
  const uint32_t old_generation = record->opaque.generation;
  record->opaque.generation = old_generation == 1 ? 2 : 1;
  check(!refresh_js_owned_node_state_after_validated_call(token, record), "reused-generation-rejected");
  record->opaque.generation = old_generation;
  const uint32_t old_epoch = record->opaque.runtime_id;
  record->opaque.runtime_id = 0;
  check(!refresh_js_owned_node_state_after_validated_call(token, record), "record-epoch-rejected");
  record->opaque.runtime_id = old_epoch;
  const bool old_disposed = disposed;
  disposed = true;
  check(!refresh_js_owned_node_state_after_validated_call(token, record), "closed-arena-rejected");
  disposed = old_disposed;
  bool worker_accepted = true;
  std::thread worker([&]() { worker_accepted = refresh_js_owned_node_state_after_validated_call(token, record); });
  worker.join();
  check(!worker_accepted, "wrong-thread-rejected");
  const size_t pages_before = pages.size();
  check(allocate_page() && pages.size() == pages_before + 1, "real-page-growth");
  check(resolve_record_pointer_after_callback_validation(record, token.runtime_epoch,
          token.generation, proof_resolved, &address_proof, 0) && proof_resolved.record == record,
      "address-proof.copy-survives-real-page-growth");
  ValidatedV8TypedReceiver resolved;
  check(resolve_record_pointer(record, token.runtime_epoch, token.generation, resolved) &&
      resolved.record == record && refresh_js_owned_node_state_after_validated_call(token, record), "address-survives-growth");
  report["ok"] = failures.is_empty();
  report["available"] = true;
  report["checks"] = checks;
  report["failures"] = failures;
  report["timingCollected"] = false;
  report["generationCaseIsGuardMutation"] = true;
  report["pageGrowthExecuted"] = pages.size() == pages_before + 1;
  report["addressProofBytes"] = int64_t(sizeof(V8TypedCallbackAddressProof));
  return report;
}
#endif

bool V8TypedObjectArena::refresh_js_owned_node_states_at_safepoint() {
  if (!is_owner_thread() || disposed) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (strong_non_ref_wrapper_policy) return true;
  if (node_state_journal_head == nullptr && js_owned_node_head == nullptr) {
    return js_owned_node_count == 0;
  }
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (node_state_journal_head == nullptr &&
      verified_in_tree_scene_tree != nullptr &&
      verified_in_tree_node_count != 0 &&
      js_owned_node_count == verified_in_tree_node_count &&
      js_owned_node_head != nullptr &&
      (js_owned_node_list_mutation_serial + node_state_transition_count) ==
          verified_in_tree_mutation_serial &&
      native_destroy_enqueue_count.load(std::memory_order_acquire) ==
          verified_in_tree_destroy_serial &&
      (direct_native_release_count + engine_external_destroy_count) ==
          verified_in_tree_release_serial &&
      engine_object_host == godottsx_public_object_api() &&
      godottsx_public_check_scene_tree_in_tree_unchanged_mt(
          engine_object_host_session,
          verified_in_tree_unbind_epoch,
          verified_in_tree_scene_tree,
          verified_in_tree_remove_epoch)) {
    ++node_state_journal_flush_serial;
#if GODOTTSX_ENABLE_TEST_PROBES
    node_cold_validation_count += verified_in_tree_node_count;
    node_state_cached_query_count += verified_in_tree_node_count;
#endif
    node_state_query_count += verified_in_tree_node_count;
    return true;
  }
#endif
  uint64_t flush_serial = 0;
  if (node_state_journal_head == nullptr) {
    flush_serial = ++node_state_journal_flush_serial;
  } else {
    if (!flush_js_owned_node_state_journal_at_safepoint()) return false;
    flush_serial = node_state_journal_flush_serial;
  }
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  uint64_t mt_safepoint_epoch = 0;
  const bool use_fast_mt_query =
      js_owned_node_head != nullptr &&
      engine_object_host == godottsx_public_object_api() &&
      godottsx_public_begin_main_thread_node_safepoint(engine_object_host_session, mt_safepoint_epoch);
#endif
  V8TypedObjectRecord *record = js_owned_node_head;
  const uint64_t max_steps = js_owned_node_count;
  uint64_t steps = 0;
  uint64_t visited = 0;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  if (use_fast_mt_query && max_steps > 0) {
    const uint64_t expected_mt_token = mt_safepoint_epoch + 1;
    const auto initial_mutation = js_owned_node_list_mutation_serial + node_state_transition_count;
    const auto initial_destroy = native_destroy_enqueue_count.load(std::memory_order_acquire);
    const auto initial_release = direct_native_release_count + engine_external_destroy_count;
    void *common_tree = nullptr;
    uint64_t common_remove_epoch = 0;
    bool same_tree = true;
    GodotTSXMainThreadNodeVerifyEntryV1 batch[32];
    V8TypedObjectRecord *batch_recs[32];
    while (record != nullptr && steps < max_steps) {
      uint32_t batch_len = 0;
      V8TypedObjectRecord *cur = record;
      bool all_batchable = true;
      while (cur != nullptr && batch_len < 32) {
        if (steps + batch_len >= max_steps ||
            cur->node_state_journal_last_flush_serial == flush_serial ||
            !cur->active || cur->finalization_complete ||
            cur->native_destroyed.load(std::memory_order_acquire) ||
            !cur->engine_object_host_binding_active.load(std::memory_order_acquire) ||
            cur->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
            !cur->node_compatible ||
            cur->host_object_key <= 1 ||
            (cur->engine_object_host_binding_flags &
             (GODOTTSX_OBJECT_BINDING_NODE | GODOTTSX_OBJECT_BINDING_REFCOUNTED)) !=
                GODOTTSX_OBJECT_BINDING_NODE) {
          all_batchable = false;
          break;
        }
        batch[batch_len] = {
          reinterpret_cast<GodotTSXEngineObjectV1>(cur->host_object_key),
          cur,
          static_cast<uint8_t>(cur->node_attached ? 1u : 0u),
          static_cast<uint8_t>(cur->mt_verified_unbind_token == expected_mt_token ? 1u : 0u),
        };
        batch_recs[batch_len] = cur;
        batch_len += 1;
        cur = cur->js_owned_node_next;
      }
      if (all_batchable && batch_len > 0) {
        bool mismatch_known = false;
        bool mismatch_attached = false;
        void *watched_tree = nullptr;
        uint64_t watched_remove_epoch = 0;
        uint32_t ok_prefix = godottsx_public_verify_admitted_nodes_unchanged_batch_mt(
            engine_object_host_session, mt_safepoint_epoch, batch, batch_len,
            &mismatch_known, &mismatch_attached,
            &watched_tree, &watched_remove_epoch);
        for (uint32_t i = 0; i < ok_prefix; ++i) {
          if (batch_recs[i]->native_destroyed.load(std::memory_order_acquire)) {
            ok_prefix = i;
            mismatch_known = false;
            watched_tree = nullptr;
            break;
          }
          if (batch[i].preverified == 0) {
            batch_recs[i]->mt_verified_unbind_token = expected_mt_token;
          }
        }
        if (ok_prefix > 0) {
#if GODOTTSX_ENABLE_TEST_PROBES
          node_cold_validation_count += ok_prefix;
#endif
          node_state_query_count += ok_prefix;
          visited += ok_prefix;
          steps += ok_prefix;
          if (ok_prefix == batch_len) {
            if (steps == batch_len) {
              common_tree = watched_tree;
              common_remove_epoch = watched_remove_epoch;
            }
            same_tree = same_tree && watched_tree != nullptr && watched_tree == common_tree &&
                watched_remove_epoch == common_remove_epoch;
            record = cur;
            if (record != nullptr) continue;
            if (visited != js_owned_node_count) return false;
            if (same_tree && initial_mutation == js_owned_node_list_mutation_serial + node_state_transition_count &&
                initial_destroy == native_destroy_enqueue_count.load(std::memory_order_acquire) &&
                initial_release == direct_native_release_count + engine_external_destroy_count &&
                godottsx_public_check_scene_tree_in_tree_unchanged_mt(engine_object_host_session,
                    mt_safepoint_epoch, common_tree, common_remove_epoch)) {
              verified_in_tree_scene_tree = common_tree;
              verified_in_tree_unbind_epoch = mt_safepoint_epoch;
              verified_in_tree_remove_epoch = common_remove_epoch;
              verified_in_tree_node_count = visited;
              verified_in_tree_mutation_serial = initial_mutation;
              verified_in_tree_destroy_serial = initial_destroy;
              verified_in_tree_release_serial = initial_release;
            }
            return true;
          }
          record = batch_recs[ok_prefix];
        }
        if (mismatch_known && ok_prefix < batch_len) {
          V8TypedObjectRecord *mrec = batch_recs[ok_prefix];
          if (!mrec->native_destroyed.load(std::memory_order_acquire)) {
#if GODOTTSX_ENABLE_TEST_PROBES
            node_cold_validation_count += 1;
#endif
            node_state_query_count += 1;
            V8TypedObjectRecord *mnext = mrec->js_owned_node_next;
            if (mismatch_attached) {
              mrec->engine_object_host_binding_flags |= GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
            } else {
              mrec->engine_object_host_binding_flags &= ~uint32_t(GODOTTSX_OBJECT_BINDING_NODE_ATTACHED);
            }
            if (!set_js_owned_node_attached_on_owner_thread(mrec, mismatch_attached)) {
              return false;
            }
            steps += 1;
            visited += 1;
            if (visited == js_owned_node_count && mnext == nullptr) {
              return true;
            }
            record = mnext;
          }
        }
      }
      break;
    }
  }
#endif
  while (record != nullptr) {
    V8TypedObjectRecord *next = record->js_owned_node_next;
    if (steps >= max_steps) {
      return false;
    }
    steps += 1;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (record->node_state_journal_last_flush_serial == flush_serial) {
      record->node_state_journal_last_flush_serial = 0;
      visited += 1;
      record = next;
      continue;
    }
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
    node_cold_validation_count += 1;
#endif
    if (visited >= js_owned_node_count) {
      return false;
    }
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    if (use_fast_mt_query) {
      if (!record->active || record->finalization_complete ||
          record->native_destroyed.load(std::memory_order_acquire) ||
          !record->engine_object_host_binding_active.load(std::memory_order_acquire) ||
          record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
          !record->node_compatible) {
        if (record->js_owned_node_listed) {
          unlink_js_owned_node_record(record);
        } else {
          visited += 1;
        }
        record = next;
        continue;
      }
      if (record->host_object_key > 1 &&
          (record->engine_object_host_binding_flags &
           (GODOTTSX_OBJECT_BINDING_NODE | GODOTTSX_OBJECT_BINDING_REFCOUNTED)) ==
              GODOTTSX_OBJECT_BINDING_NODE) {
        bool attached = false;
        const uint32_t fast_res = godottsx_public_query_admitted_node_attached_fast_mt(
            engine_object_host_session,
            mt_safepoint_epoch,
            reinterpret_cast<GodotTSXEngineObjectV1>(record->host_object_key),
            record,
            &attached);
        node_state_query_count += 1;
        if (fast_res != GODOTTSX_OBJECT_HOST_OK) {
          node_state_query_failure_count += 1;
          return false;
        }
        // 单项查询也核验了 record 与对象的绑定。下一轮批量检查可复用同一解绑代次的结果。
        record->mt_verified_unbind_token = mt_safepoint_epoch + 1;
        if (record->node_attached == attached &&
            !record->native_destroyed.load(std::memory_order_acquire)) {
          visited += 1;
          record = next;
          continue;
        }
        if (attached) {
          record->engine_object_host_binding_flags |= GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
        } else {
          record->engine_object_host_binding_flags &= ~uint32_t(GODOTTSX_OBJECT_BINDING_NODE_ATTACHED);
        }
        if (!set_js_owned_node_attached_on_owner_thread(record, attached)) {
          return false;
        }
        visited += 1;
        record = next;
        continue;
      }
    }
#endif
    if (!query_and_apply_js_owned_node_state_in_valid_context(record)) {
      return false;
    }
    visited += 1;
    record = next;
  }
  return visited == js_owned_node_count;
}

void V8TypedObjectArena::engine_object_host_enqueue_native_free(
    void *runtime,
    GodotTSXObjectRecordV1 opaque_record,
    GodotTSXEngineObjectV1 object) noexcept {
  V8TypedObjectArena *arena = static_cast<V8TypedObjectArena *>(runtime);
  V8TypedObjectRecord *record =
      static_cast<V8TypedObjectRecord *>(opaque_record);
  if (arena != nullptr) {
    arena->accept_engine_object_host_native_free(record, object);
  }
}

void V8TypedObjectArena::engine_object_host_enqueue_ref_transition(
    void *runtime,
    GodotTSXObjectRecordV1 opaque_record,
    uint8_t referenced) noexcept {
  V8TypedObjectArena *arena = static_cast<V8TypedObjectArena *>(runtime);
  V8TypedObjectRecord *record =
      static_cast<V8TypedObjectRecord *>(opaque_record);
  if (arena != nullptr) {
    arena->accept_engine_object_host_ref_transition(
        record,
        referenced != 0);
  }
}

void V8TypedObjectArena::accept_engine_object_host_ref_transition(
    V8TypedObjectRecord *record,
    bool referenced) noexcept {
  if (record == nullptr || record->opaque.arena != this ||
      record->opaque.runtime_id != arena_runtime_id ||
      record->opaque.generation == 0 ||
      record->host_binding_runtime_id.load(std::memory_order_acquire) !=
          arena_runtime_id ||
      record->host_binding_generation.load(std::memory_order_acquire) !=
          record->opaque.generation ||
      record->ownership != V8TypedObjectOwnership::REF_COUNTED_OBJECT) {
    rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
    v8_note_safepoint_work_mutation();
#endif
    return;
  }
  if (!publish_ref_transition(
          record->ref_transition_published,
          referenced)) {
    rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
    v8_note_safepoint_work_mutation();
#endif
    return;
  }
  enqueue_ref_transition(record);
  // Keep a live owner-thread wrapper rooted before execution can reenter V8
  // allocation/GC. Do not consume the transition ledger or recycle under the
  // Object binding mutex. Demotion and foreign-thread publications stay queued.
  if (referenced && is_owner_thread() && !disposed && isolate != nullptr &&
      !detached_for_isolate_dispose && record->active &&
      !record->finalization_complete && !record->js_object.IsEmpty()) {
    if (!set_refcounted_wrapper_external_reference_on_owner_thread(record, true)) {
      rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
      v8_note_safepoint_work_mutation();
#endif
    }
  }
}

void V8TypedObjectArena::enqueue_ref_transition(
    V8TypedObjectRecord *record) noexcept {
  if (record == nullptr) return;
  bool expected = false;
  if (!record->queued_for_ref_transition.compare_exchange_strong(
          expected,
          true,
          std::memory_order_acq_rel,
          std::memory_order_acquire)) {
    return;
  }
  pending_ref_transition_count.fetch_add(1, std::memory_order_relaxed);
  V8TypedObjectRecord *head =
      pending_ref_transition_head.load(std::memory_order_relaxed);
  do {
    record->pending_ref_transition_next.store(
        head,
        std::memory_order_relaxed);
  } while (!pending_ref_transition_head.compare_exchange_weak(
      head,
      record,
      std::memory_order_release,
      std::memory_order_relaxed));
  ref_transition_enqueue_count.fetch_add(1, std::memory_order_relaxed);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  v8_note_safepoint_work_mutation();
#endif
}

void V8TypedObjectArena::ref_gc_prologue(
    v8::Isolate *gc_isolate, v8::GCType type,
    v8::GCCallbackFlags flags, void *data) {
  (void)flags;
  V8TypedObjectArena *arena = static_cast<V8TypedObjectArena *>(data);
  if (arena == nullptr || !arena->is_owner_thread() || arena->disposed ||
      arena->isolate != gc_isolate || arena->detached_for_isolate_dispose ||
      (type & v8::kGCTypeProcessWeakCallbacks) != 0) {
    return;
  }
  // Existing queued pins keep this acquired chain alive. Producers only prepend;
  // this owner-only callback neither drains nor allocates/reenters/recycles.
  V8TypedObjectRecord *record =
      arena->pending_ref_transition_head.load(std::memory_order_acquire);
  while (record != nullptr) {
    if (!arena->owns_record_address(record)) return;
    V8TypedObjectRecord *next =
        record->pending_ref_transition_next.load(std::memory_order_acquire);
    if (record->opaque.arena == arena &&
        record->opaque.runtime_id == arena->arena_runtime_id &&
        record->opaque.generation != 0 &&
        record->host_binding_runtime_id.load(std::memory_order_acquire) ==
            arena->arena_runtime_id &&
        record->host_binding_generation.load(std::memory_order_acquire) ==
            record->opaque.generation &&
        record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
        record->active && !record->finalization_complete &&
        !record->native_destroyed.load(std::memory_order_acquire) &&
        ref_transition_count(record->ref_transition_published.load(
            std::memory_order_acquire)) != record->ref_transition_consumed_count &&
        !record->js_object.IsEmpty() && record->js_object.IsWeak()) {
      record->js_object.ClearWeak();
    }
    record = next;
  }
}

bool V8TypedObjectArena::drain_ref_transition_queue_at_safepoint(
    bool retired_only) {
  if (!is_owner_thread() || (disposed && !retired_only)) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (pending_ref_transition_head.load(std::memory_order_acquire) == nullptr) return true;
#endif
  V8TypedObjectRecord *record =
      pending_ref_transition_head.exchange(nullptr, std::memory_order_acquire);
  uint64_t drained_count = 0;
  bool queries_succeeded = true;
  while (record != nullptr) {
    if (!owns_record_address(record)) {
      rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
      v8_note_safepoint_work_mutation();
#endif
      return false;
    }
    V8TypedObjectRecord *next =
        record->pending_ref_transition_next.exchange(
            nullptr,
            std::memory_order_acq_rel);
    drained_count += 1;
    const uint64_t published =
        record->ref_transition_published.load(std::memory_order_acquire);
    const uint64_t produced_count = ref_transition_count(published);
    bool reconciled_state = record->ref_external_reference;
    bool valid = record->opaque.arena == this &&
        record->opaque.runtime_id == arena_runtime_id &&
        record->host_binding_runtime_id.load(std::memory_order_acquire) ==
            arena_runtime_id && record->opaque.generation != 0 &&
        record->opaque.generation ==
            record->host_binding_generation.load(std::memory_order_acquire) &&
        record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
        produced_count >= record->ref_transition_consumed_count;
    const uint64_t delta = valid
        ? produced_count - record->ref_transition_consumed_count
        : 0;
    const bool retiring = valid &&
        (!record->active || record->finalization_complete ||
         record->native_destroyed.load(std::memory_order_acquire));
    bool deferred = retiring &&
        record->engine_object_host_binding_active.load(std::memory_order_acquire);
    if (valid && retired_only && !retiring) valid = false;
    if (valid && !retiring && delta != 0) {
      const uint32_t generation = record->opaque.generation;
      const uint64_t object_id = uint64_t(record->opaque.object_id);
      const uintptr_t object_key = record->host_object_key;
      const auto live_binding_unchanged = [&]() {
        return record->opaque.arena == this &&
            record->opaque.runtime_id == arena_runtime_id &&
            record->opaque.generation == generation &&
            record->host_binding_runtime_id.load(std::memory_order_acquire) ==
                arena_runtime_id &&
            record->host_binding_generation.load(std::memory_order_acquire) ==
                generation && record->active && !record->finalization_complete &&
            record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
            !record->native_destroyed.load(std::memory_order_acquire) &&
            record->engine_object_host_binding_active.load(std::memory_order_acquire) &&
            (record->direct_ref_retained ||
             (record->opaque.owns_handle && record->opaque.object_handle != 0)) &&
            object_key > 1 && record->host_object_key == object_key &&
            reinterpret_cast<uintptr_t>(record->opaque.engine_object_ptr) == object_key &&
            object_id != 0 && uint64_t(record->opaque.object_id) == object_id;
      };
      valid = live_binding_unchanged() &&
          set_refcounted_wrapper_external_reference_on_owner_thread(record, true);
      if (valid) {
        GodotTSXObjectBindingStateV1 state{
            uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
        const uint32_t result = engine_object_host == nullptr ||
                engine_object_host_session == nullptr
            ? GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN
            : engine_object_host->query_binding_state(engine_object_host_session,
                  reinterpret_cast<GodotTSXEngineObjectV1>(object_key), record, &state);
        valid = live_binding_unchanged();
        if (valid && (result != GODOTTSX_OBJECT_HOST_OK ||
            state.object_id != object_id || state.reference_count == 0 ||
            (state.flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) == 0)) {
          // A failed query is retryable, not an invalid notification. Keep both
          // the queued pin and native retain; do not consume or demote its root.
          deferred = true;
          queries_succeeded = false;
        } else if (valid) {
          deferred = record->ref_transition_published.load(
              std::memory_order_acquire) != published;
          if (!deferred) {
            reconciled_state = state.reference_count > 1;
            valid = set_refcounted_wrapper_external_reference_on_owner_thread(
                record, reconciled_state);
            // SetWeak/ClearWeak do not reenter JS/Host. Still retain a newer
            // publication that raced the first sequence check and root update.
            deferred = record->ref_transition_published.load(
                std::memory_order_acquire) != published;
            if (valid && deferred) {
              valid = set_refcounted_wrapper_external_reference_on_owner_thread(record, true);
            }
            if (valid && !deferred) {
              record->engine_object_host_binding_flags = state.flags;
              record->engine_object_host_reference_count = state.reference_count;
            }
          }
        }
      }
    } else if (retiring) {
      // Detached retirement consumes delivery bookkeeping without inferring
      // native liveness or touching a collected V8 handle.
      reconciled_state = false;
    }
    if (valid && !deferred) {
      record->ref_transition_consumed_count = produced_count;
      record->ref_external_reference = reconciled_state;
      ref_transition_drain_count += delta;
    } else if (!valid) {
      rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
      v8_note_safepoint_work_mutation();
#endif
    }
    record->queued_for_ref_transition.store(false, std::memory_order_release);
    const uint64_t after =
        record->ref_transition_published.load(std::memory_order_acquire);
    if (valid && (deferred ||
        ref_transition_count(after) != record->ref_transition_consumed_count)) {
      // Clearing queued before rechecking the sequence pairs with producer CAS:
      // either this owner or the producer keeps the next queue pin, never neither.
      if (!retiring) {
        valid = set_refcounted_wrapper_external_reference_on_owner_thread(record, true);
        if (!valid) {
          rejected_ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
          v8_note_safepoint_work_mutation();
#endif
        }
      }
      enqueue_ref_transition(record);
    }
    try_recycle_record_on_owner_thread(record);
    record = next;
  }
  if (drained_count != 0) {
    pending_ref_transition_count.fetch_sub(
        drained_count,
        std::memory_order_acq_rel);
  }
  return queries_succeeded &&
      rejected_ref_transition_count.load(std::memory_order_acquire) == 0;
}

void V8TypedObjectArena::accept_engine_object_host_native_free(
    V8TypedObjectRecord *record,
    GodotTSXEngineObjectV1 object) noexcept {
  if (record == nullptr || object == nullptr ||
      record->opaque.arena != this ||
      record->host_object_key != reinterpret_cast<uintptr_t>(object)) {
    return;
  }
  const uint32_t binding_runtime_id =
      record->host_binding_runtime_id.load(std::memory_order_acquire);
  const uint32_t binding_generation =
      record->host_binding_generation.load(std::memory_order_acquire);
  if (binding_runtime_id != arena_runtime_id ||
      binding_generation != record->opaque.generation) return;
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_native_free_callback_count += 1;
#endif
  record->engine_object_host_binding_active.store(
      false,
      std::memory_order_release);
  // Seqlock + Dekker store-load handshake with verify_hot_slot_owner_liveness_cold():
  // When explicit free already published native_destroyed=true with seq_cst and
  // ran its Dekker load before calling object_destroy(), skip the redundant
  // failing LOCK CMPXCHG while preserving the post-check load.
  bool first_native_free = false;
  if (V8_LIKELY(record->native_destroyed.load(std::memory_order_acquire))) {
    v8_note_record_liveness_mutation_for(record);
  } else {
    v8_note_record_liveness_mutation_for(record);
    // 必须在返回 Host 前同步失效/删索引，不能把仅入队误当成 identity 已撤销。
    bool expected_destroyed = false;
    first_native_free = record->native_destroyed.compare_exchange_strong(
        expected_destroyed, true, std::memory_order_seq_cst, std::memory_order_seq_cst);
    v8_note_record_liveness_mutation_for(record);
  }
  const bool identity_erased = erase_engine_identity_record(
      record,
      reinterpret_cast<uintptr_t>(object),
      binding_runtime_id,
      binding_generation,
      true);
  record->native_free_identity_revoked.store(
      identity_erased,
      std::memory_order_release);
  for (DirectNativeReleaseContext *direct = active_direct_native_release;
       direct != nullptr;
       direct = direct->previous) {
    if (direct->arena != this || direct->record != record ||
        direct->owner_key != reinterpret_cast<uintptr_t>(object)) {
      continue;
    }
    if (identity_erased && direct->identity_revoked != nullptr) {
      *direct->identity_revoked = true;
#if GODOTTSX_ENABLE_TEST_PROBES
      identity_map_direct_proof_count += 1;
#endif
    }
    record->direct_native_release_confirmed.store(
        true,
        std::memory_order_release);
    return;
  }
  if (!first_native_free) return;
  bool expected = false;
  if (!record->queued_for_native_destroy.compare_exchange_strong(
          expected,
          true,
          std::memory_order_acq_rel,
          std::memory_order_acquire)) {
    return;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  // Native death is permanent here. Release the dead journal slot on the
  // owner before it can trigger pressure scans. Cancellation cannot touch
  // V8 roots while native_destroyed is set. The queue still owns retirement.
  if (is_owner_thread()) {
    if (!strong_non_ref_wrapper_policy) {
      if (record->node_state_journal_queued) {
        cancel_js_owned_node_state_journal(record);
      }
      if (record->js_owned_node_listed) {
        unlink_js_owned_node_record(record);
      }
    }
    // Synchronous cascaded native-free inside an active V8 free() callback
    // already holds an active HandleScope on the owner thread. Clearing the
    // dead wrapper's token and resetting its Global immediately prevents V8
    // Scavenge from scanning or promoting dead strong child wrappers while
    // keeping deferred record-slot retirement bounded in the queue.
    if (active_direct_native_release != nullptr &&
        active_direct_native_release->arena == this &&
        active_direct_native_release->callback_scope != nullptr &&
        !record->js_object.IsEmpty() &&
        record->invocation_lease_count.load(std::memory_order_acquire) == 0 &&
        !record->has_signal_connections &&
        !record->opaque.owns_handle &&
        !record->direct_ref_retained) {
      clear_published_receiver_token(
          record, active_direct_native_release->callback_scope);
      record->js_object.Reset();
    }
  }
#endif
  enqueue_native_destroy(record);
}



void V8TypedObjectArena::enqueue_native_destroy(
    V8TypedObjectRecord *record) noexcept {
  pending_native_destroy_count.fetch_add(1, std::memory_order_relaxed);
  V8TypedObjectRecord *head =
      pending_native_destroy_head.load(std::memory_order_relaxed);
  do {
    record->pending_native_destroy_next.store(head, std::memory_order_relaxed);
  } while (!pending_native_destroy_head.compare_exchange_weak(
      head,
      record,
      std::memory_order_release,
      std::memory_order_relaxed));
  native_destroy_enqueue_count.fetch_add(1, std::memory_order_relaxed);
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  if (V8_UNLIKELY(head == nullptr)) v8_note_safepoint_work_mutation();
#endif
}

bool V8TypedObjectArena::drain_native_destroy_queue_at_safepoint() {
  if (!is_owner_thread() || disposed) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // No empty exchange on successful free() without a native-destroy notice.
  // A later concurrent publication remains pending for the next safe boundary.
  if (pending_native_destroy_head.load(std::memory_order_acquire) == nullptr) return true;
#endif
  V8TypedObjectRecord *record =
      pending_native_destroy_head.exchange(nullptr, std::memory_order_acquire);
  uint64_t drained_count = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  std::optional<v8::HandleScope> drain_handle_scope;
#endif
  while (record != nullptr) {
    V8TypedObjectRecord *next =
        record->pending_native_destroy_next.load(std::memory_order_relaxed);
    record->pending_native_destroy_next.store(nullptr, std::memory_order_relaxed);
    record->queued_for_native_destroy.store(false, std::memory_order_release);
    drained_count += 1;
    bool record_owned = false;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (record->arena_slot_ordinal != 0) {
      const size_t idx = size_t(record->arena_slot_ordinal) - 1;
      const size_t page_index = idx / kRecordsPerPage;
      if (V8_LIKELY(page_index < pages.size())) {
        const RecordPageStorage *page = pages[page_index].page_storage();
        if (V8_LIKELY(page != nullptr && page->owner == this &&
                      &page->records[idx % kRecordsPerPage] == record)) {
          record_owned = true;
        }
      }
    }
    if (V8_UNLIKELY(!record_owned)) {
      record_owned = owns_record_address(record);
    }
#else
    record_owned = owns_record_address(record);
#endif
    if (record_owned &&
        record->opaque.arena == this &&
        record->opaque.runtime_id == arena_runtime_id &&
        record->opaque.generation ==
            record->host_binding_generation.load(std::memory_order_acquire) &&
        record->native_destroyed.load(std::memory_order_acquire)) {
      native_destroy_drain_count += 1;
#if GODOTTSX_NATIVE_CALL_SPEED
      if (!drain_handle_scope.has_value() && isolate != nullptr &&
          !record->js_object.IsEmpty()) {
        drain_handle_scope.emplace(isolate);
      }
      invalidate_external_object_on_owner_thread(
          record, true, drain_handle_scope.has_value());
#else
      invalidate_external_object_on_owner_thread(record);
#endif
    }
    try_recycle_record_on_owner_thread(record);
    record = next;
  }
  if (drained_count != 0) {
    pending_native_destroy_count.fetch_sub(
        drained_count,
        std::memory_order_acq_rel);
  }
  return true;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::drain_native_destroy_queue_if_threshold_reached() {
  if (!is_owner_thread() || disposed) return false;
  const uint64_t pending = pending_native_destroy_count.load(
      std::memory_order_acquire);
  if (pending < kRecordsPerPage) {
#if GODOTTSX_ENABLE_TEST_PROBES
    native_destroy_deferred_drain_count += 1;
#endif
    return true;
  }
  return drain_native_destroy_queue_at_safepoint();
}
#endif

bool V8TypedObjectArena::drain_signal_release_queue_at_safepoint() {
  if (!is_owner_thread() || disposed) return false;
  if (signal_release_queue == nullptr) return true;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!signal_release_queue->has_approx_pending()) return true;
#endif

  std::vector<V8DirectSignalReleaseNotice> notices;
  signal_release_queue->take_all(notices);
  if (notices.empty()) return true;

  for (const V8DirectSignalReleaseNotice &notice : notices) {
    if (notice.owner == nullptr) continue;
    const auto owner_entry =
        signal_connection_cache_by_owner.find(notice.owner.get());
    if (owner_entry == signal_connection_cache_by_owner.end()) continue;
    V8DirectSignalConnectionCacheEntry *entry = owner_entry->second;
    if (entry == nullptr ||
        notice.owner != entry->callable_owner ||
        notice.runtime_id != entry->runtime_id ||
        notice.generation != entry->generation ||
        notice.object_id != entry->object_id ||
        notice.class_id != entry->class_id ||
        notice.signal_id != entry->signal_id ||
        notice.identity_token != entry->identity_token ||
        !notice.owner->matches_released_generation(
            notice.owner_generation)) {
      continue;
    }
    V8TypedObjectRecord *record = entry->record;
    erase_signal_connection_entry(entry);
    resume_deferred_gc_release_after_signal_connections_drained(record);
  }
  return true;
}

bool V8TypedObjectArena::drain_gc_queue_at_safepoint() {
  if (!is_owner_thread() || disposed) return false;
  if (!drain_signal_release_queue_at_safepoint()) return false;
  if (!drain_ref_transition_queue_at_safepoint()) return false;
  if (!drain_native_destroy_queue_at_safepoint()) return false;
  V8TypedObjectRecord *record =
#if GODOTTSX_NATIVE_CALL_SPEED
      pending_gc_head.load(std::memory_order_acquire) == nullptr
          ? nullptr
          : pending_gc_head.exchange(nullptr, std::memory_order_acquire);
#else
      pending_gc_head.exchange(nullptr, std::memory_order_acquire);
#endif
  uint64_t drained_count = 0;
  while (record != nullptr) {
    V8TypedObjectRecord *next = record->pending_gc_next.exchange(nullptr);
    record->queued_for_gc_release.store(false, std::memory_order_release);
    drained_count += 1;
    if (owns_record(record) && (record->active || record->awaiting_gc_release)) {
      if (!record->js_object.IsEmpty()) {
        record->awaiting_gc_release = false;
      } else if (record->ownership ==
                     V8TypedObjectOwnership::ENGINE_OWNED_OBJECT &&
                 has_signal_connections_for_record(record) &&
                 !record->native_destroyed.load(std::memory_order_acquire)) {
        record->awaiting_gc_release = true;
      } else {
        if (release_record_on_owner_thread(record, true)) {
          gc_release_count += 1;
        } else {
          enqueue_gc_release(record);
        }
      }
    }
    try_recycle_record_on_owner_thread(record);
    record = next;
  }
  if (drained_count != 0) {
    pending_gc_release_count.fetch_sub(
        drained_count,
        std::memory_order_acq_rel);
  }
  if (!owned_rids.empty()) {
    owned_rids.erase(
        std::remove_if(
            owned_rids.begin(),
            owned_rids.end(),
            [](const std::unique_ptr<V8OwnedTypedRid> &record) {
              return record == nullptr || !record->active;
            }),
        owned_rids.end());
  }
  // Ref callbacks may have published while finalization waited for Host detach.
  // The queue pin survives until this second pass consumes retired bookkeeping.
  return drain_ref_transition_queue_at_safepoint() &&
      drain_signal_release_queue_at_safepoint();
}

bool V8TypedObjectArena::teardown() {
#if GODOTTSX_ENABLE_TEST_PROBES
  note_teardown_failure_stage("arena.begin");
#endif
  if (!is_owner_thread()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.not-owner-thread");
#endif
    return false;
  }
  if (teardown_completed) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.already-complete");
#endif
    return true;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  js_turn_depth = 0;
  release_receiver_turn_pins_at_outermost_turn();
  if (receiver_turn_pin_count != 0) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.receiver-turn-pins");
#endif
    return false;
  }
  if (!disposed && !flush_js_owned_node_state_journal_at_safepoint()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.journal-flush");
#endif
    return false;
  }
  for (const RecordPage &page : pages) {
    for (size_t index = 0; index < kRecordsPerPage; index += 1) {
      if (page[index].invocation_lease_count.load(std::memory_order_acquire) != 0) {
#if GODOTTSX_ENABLE_TEST_PROBES
        note_teardown_failure_stage("arena.invocation-lease");
#endif
        return false;
      }
    }
  }
#endif
  // Installation may fail before the Object Host session is opened. Such a
  // fresh arena owns no native bindings or callback producers, so teardown is
  // a valid idempotent rollback instead of an attempted close of a null host
  // session.
  if (!session_started) {
    if (engine_object_host != nullptr || engine_object_host_session != nullptr ||
        !engine_identity_map_empty() ||
        active_record_count != 0 ||
        pending_native_destroy_count.load(std::memory_order_acquire) != 0 ||
        pending_gc_release_count.load(std::memory_order_acquire) != 0 ||
        pending_ref_transition_count.load(std::memory_order_acquire) != 0 ||
        rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
        js_owned_node_count != 0 || js_owned_node_head != nullptr) {
#if GODOTTSX_ENABLE_TEST_PROBES
      note_teardown_failure_stage("arena.unstarted-residual");
#endif
      return false;
    }
    disposed = true;
    native_variant_wrapper_state = nullptr;
    reset_runtime_caches();
    tombstone_callback_slots();
    teardown_completed = true;
    return true;
  }
  if (!disposed) {
    if (!disconnect_all_signal_connections()) {
#if GODOTTSX_ENABLE_TEST_PROBES
      note_teardown_failure_stage("arena.disconnect-signals");
#endif
      return false;
    }
    if (!begin_engine_object_host_close()) {
#if GODOTTSX_ENABLE_TEST_PROBES
      note_teardown_failure_stage("arena.begin-host-close");
#endif
      return false;
    }
    if (!drain_gc_queue_at_safepoint()) {
#if GODOTTSX_ENABLE_TEST_PROBES
      note_teardown_failure_stage("arena.drain-queues");
#endif
      return false;
    }
    teardown_completed = false;
    disposed = true;
    v8_note_record_liveness_mutation();
    if (signal_release_queue != nullptr) signal_release_queue->close();
    tombstone_callback_slots();
  }
  bool lifetime_release_succeeded = true;
  for (size_t page_cursor = pages.size(); page_cursor > 0; page_cursor -= 1) {
    const RecordPage &page = pages[page_cursor - 1];
    for (size_t index = 0; index < kRecordsPerPage; index += 1) {
      V8TypedObjectRecord &record = page[index];
      clear_published_receiver_token(&record);
      record.js_object.Reset();
      if (record.active || record.awaiting_gc_release) {
        lifetime_release_succeeded =
            release_record_on_owner_thread(&record, false) &&
            lifetime_release_succeeded;
      } else {
        lifetime_release_succeeded =
            detach_engine_object_host_binding(&record) && lifetime_release_succeeded;
      }
    }
  }
  if (!lifetime_release_succeeded || engine_object_host == nullptr ||
      engine_object_host_session == nullptr ||
      engine_object_host->live_binding_count(engine_object_host_session) != 0 ||
      engine_object_host->callback_in_flight_count(engine_object_host_session) != 0 ||
      !drain_ref_transition_queue_at_safepoint(true)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.record-release-or-ref-drain");
#endif
    return false;
  }
  if (pending_native_destroy_count.load(std::memory_order_acquire) != 0 ||
      pending_gc_release_count.load(std::memory_order_acquire) != 0 ||
      pending_ref_transition_count.load(std::memory_order_acquire) != 0 ||
      rejected_ref_transition_count.load(std::memory_order_acquire) != 0 ||
      js_owned_node_count != 0 || js_owned_node_head != nullptr) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.post-record-queues");
#endif
    return false;
  }
  if (!finish_engine_object_host_close()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    note_teardown_failure_stage("arena.finish-host-close");
#endif
    return false;
  }
  // The Object Host callback barrier is closed here, so no producer can
  // publish an intrusive queue node while teardown clears terminal state.
  // finish_close 已要求 entry=0；这里只归还 bucket 存储，不能用 clear 隐藏漏撤销。
  {
    EngineIdentityMap retired_empty_map;
    {
      std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
      engine_identity_records.swap(retired_empty_map);
    }
  }
  pending_gc_head.store(nullptr);
  pending_gc_release_count.store(0);
  pending_native_destroy_head.store(nullptr);
  pending_native_destroy_count.store(0);
  pending_ref_transition_head.store(nullptr);
  pending_ref_transition_count.store(0);
  js_owned_node_head = nullptr;
  js_owned_node_count = 0;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  js_owned_node_list_mutation_serial = 0;
  verified_in_tree_scene_tree = nullptr;
  verified_in_tree_unbind_epoch = 0;
  verified_in_tree_remove_epoch = 0;
  verified_in_tree_node_count = 0;
  verified_in_tree_mutation_serial = 0;
  verified_in_tree_destroy_serial = 0;
  verified_in_tree_release_serial = 0;
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  node_state_journal_head = nullptr;
  node_state_journal_count = 0;
  node_state_journal_flush_serial = 0;
  js_turn_depth = 0;
#endif
  for (size_t page_cursor = pages.size(); page_cursor > 0; page_cursor -= 1) {
    const RecordPage &page = pages[page_cursor - 1];
    for (size_t index = 0; index < kRecordsPerPage; index += 1) {
      V8TypedObjectRecord &record = page[index];
      record.opaque.arena = nullptr;
      record.opaque.registry = nullptr;
      record.opaque.owner_record = nullptr;
      record.pending_gc_next.store(nullptr);
      record.pending_native_destroy_next.store(nullptr);
      record.queued_for_gc_release.store(false);
      record.queued_for_native_destroy.store(false);
#if GODOTTSX_NATIVE_CALL_SPEED
      record.invocation_lease_count.store(0, std::memory_order_release);
      record.node_state_journal_previous = nullptr;
      record.node_state_journal_next = nullptr;
      record.node_state_journal_runtime_id = 0;
      record.node_state_journal_generation = 0;
      record.node_state_journal_last_flush_serial = 0;
      record.node_state_journal_queued = false;
      record.node_state_journal_pinned = false;
#endif
      record.engine_object_host_binding_active.store(
          false,
          std::memory_order_release);
      record.engine_object_host_binding_flags = 0;
      record.engine_object_host_reference_count = 0;
      record.pending_ref_transition_next.store(nullptr);
      record.queued_for_ref_transition.store(false);
      record.ref_transition_published.store(0);
      record.ref_transition_consumed_count = 0;
      record.ref_external_reference = false;
      record.js_owned_node_previous = nullptr;
      record.js_owned_node_next = nullptr;
      record.js_owned_node_listed = false;
      record.node_attached = false;
      record.finalization_complete = true;
      record.disposal_in_progress = false;
      record.recycle_requested = false;
    }
  }
  active_record_count = 0;
  free_list.clear();
  reset_runtime_caches();
  for (size_t page_cursor = pages.size(); page_cursor > 0; page_cursor -= 1) {
    const RecordPage &page = pages[page_cursor - 1];
    for (size_t index = kRecordsPerPage; index > 0; index -= 1) {
      V8TypedObjectRecord &record = page[index - 1];
      uint32_t next_generation = 0;
      if (!advance_generation(record.opaque.generation, next_generation)) {
        generation_exhausted = true;
      }
      reset_record_for_free_list(&record, next_generation);
      if (next_generation != 0) free_list.push_back(&record);
    }
  }
  native_variant_wrapper_state = nullptr;
  session_started = false;
  teardown_completed = true;
#if GODOTTSX_ENABLE_TEST_PROBES
  note_teardown_failure_stage("arena.success");
#endif
  return true;
}

bool V8TypedObjectArena::detach_for_isolate_dispose() {
  if (!is_owner_thread()) return false;
  if (detached_for_isolate_dispose) {
    return isolate == nullptr && disposed && teardown_completed;
  }
  if (!disposed || !teardown_completed || session_started || isolate == nullptr) {
    return false;
  }
  isolate->RemoveGCPrologueCallback(ref_gc_prologue, this);
  stable_callback_data_template.Reset();
  if (isolate->GetData(0) == this) isolate->SetData(0, nullptr);
  for (const std::unique_ptr<V8StableCallbackSlot> &slot : callback_slots) {
    if (slot != nullptr) slot->isolate = nullptr;
  }
  isolate = nullptr;
  detached_for_isolate_dispose = true;
  return true;
}

Dictionary V8TypedObjectArena::snapshot() const {
  size_t identity_entry_count = 0;
  size_t identity_bucket_count = 0;
  size_t identity_tombstone_count = 0;
  size_t identity_storage_bytes = 0;
  uint64_t identity_peak_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t identity_lookup_count = 0;
  uint64_t identity_hit_count = 0;
  uint64_t identity_miss_count = 0;
  uint64_t identity_rejected_count = 0;
  uint64_t identity_publish_count = 0;
  uint64_t identity_erase_count = 0;
  uint64_t identity_erase_attempt_count = 0;
  uint64_t identity_native_free_erase_count = 0;
  uint64_t identity_native_free_callback_count = 0;
  uint64_t identity_direct_proof_count = 0;
  uint64_t identity_detach_inactive_attempt_count = 0;
  uint64_t identity_raw_fallback_attempt_count = 0;
  uint64_t identity_replaced_count = 0;
  uint64_t identity_publication_failure_count = 0;
#endif
  {
    std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
    identity_entry_count = engine_identity_records.size();
    identity_bucket_count = engine_identity_records.bucket_count();
    identity_tombstone_count = engine_identity_records.tombstone_count();
    identity_storage_bytes = engine_identity_records.storage_bytes();
    identity_peak_count = identity_map_peak_count;
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_lookup_count = identity_map_lookup_count;
    identity_hit_count = identity_map_hit_count;
    identity_miss_count = identity_map_miss_count;
    identity_rejected_count = identity_map_rejected_entry_count;
    identity_publish_count = identity_map_publish_count;
    identity_erase_count = identity_map_erase_count;
    identity_erase_attempt_count = identity_map_erase_attempt_count;
    identity_native_free_erase_count = identity_map_native_free_erase_count;
    identity_native_free_callback_count = identity_map_native_free_callback_count;
    identity_direct_proof_count = identity_map_direct_proof_count;
    identity_detach_inactive_attempt_count = identity_map_detach_inactive_attempt_count;
    identity_raw_fallback_attempt_count = identity_map_raw_fallback_attempt_count;
    identity_replaced_count = identity_map_replaced_tombstone_count;
    identity_publication_failure_count = identity_map_publication_failure_count;
#endif
  }
  Dictionary result;
#if GODOTTSX_SHIPPING
  result["identityLookupBackend"] = "rpm1";
#else
  result["identityLookupBackend"] = "runtime-pointer-map-v1";
#endif
  result["identityMapEntryCount"] = int64_t(identity_entry_count);
  result["identityMapPeakCount"] = int64_t(identity_peak_count);
  result["identityMapBucketCount"] = int64_t(identity_bucket_count);
  result["identityMapEntryPayloadSizeBytes"] =
      int64_t(sizeof(EngineIdentityMap::value_type));
  result["identityMapTombstoneCount"] = int64_t(identity_tombstone_count);
  result["identityMapStorageBytes"] = int64_t(identity_storage_bytes);
  // 只报告可核实的键值载荷；storageBytes 还包含可复用槽的空位。
  result["identityMapPayloadBytes"] =
      int64_t(identity_entry_count * sizeof(EngineIdentityMap::value_type));
#if GODOTTSX_ENABLE_TEST_PROBES
  result["identityMapLookupCount"] = int64_t(identity_lookup_count);
  result["identityMapHitCount"] = int64_t(identity_hit_count);
  result["identityMapMissCount"] = int64_t(identity_miss_count);
  result["identityMapRejectedEntryCount"] = int64_t(identity_rejected_count);
  result["identityMapPublishCount"] = int64_t(identity_publish_count);
  result["identityMapEraseCount"] = int64_t(identity_erase_count);
  result["identityMapEraseAttemptCount"] = int64_t(identity_erase_attempt_count);
  result["identityMapNativeFreeEraseCount"] = int64_t(identity_native_free_erase_count);
  result["identityMapNativeFreeCallbackCount"] = int64_t(identity_native_free_callback_count);
  result["identityMapDirectProofCount"] = int64_t(identity_direct_proof_count);
  result["identityMapDetachInactiveAttemptCount"] = int64_t(identity_detach_inactive_attempt_count);
  result["identityMapRawFallbackAttemptCount"] = int64_t(identity_raw_fallback_attempt_count);
  result["identityMapReplacedTombstoneCount"] = int64_t(identity_replaced_count);
  result["identityMapPublicationFailureCount"] =
      int64_t(identity_publication_failure_count);
  // 本实现完全删除 identity 的 Host.lookup 调用点；不是引擎所有 Host 查询的计数。
  result["identityColdHostLookupCount"] = int64_t(0);
#endif
  result["runtimeId"] = int64_t(arena_runtime_id);
  result["pageCount"] = int64_t(pages.size());
  result["recordCapacity"] = int64_t(pages.size() * kRecordsPerPage);
  result["activeRecordCount"] = int64_t(active_record_count);
  result["pendingGcReleaseCount"] = int64_t(pending_gc_release_count.load());
  result["pendingNativeDestroyCount"] =
      int64_t(pending_native_destroy_count.load());
  result["signalConnectionReleasePendingCount"] = int64_t(
      signal_release_queue == nullptr ? 0 : signal_release_queue->pending_count());
  result["nativeDestroyEnqueueCount"] =
      int64_t(native_destroy_enqueue_count.load());
  result["nativeDestroyDrainCount"] = int64_t(native_destroy_drain_count);
#if GODOTTSX_ENABLE_TEST_PROBES
  result["externalDestroyFastPathCount"] =
      int64_t(external_destroy_fast_path_count);
  result["externalDestroyFastPathRejectBasicCount"] =
      int64_t(external_destroy_fast_path_reject_counts[0]);
  result["externalDestroyFastPathRejectNativeStateCount"] =
      int64_t(external_destroy_fast_path_reject_counts[1]);
  result["externalDestroyFastPathRejectIdentityCount"] =
      int64_t(external_destroy_fast_path_reject_counts[2]);
  result["externalDestroyFastPathRejectHostCount"] =
      int64_t(external_destroy_fast_path_reject_counts[3]);
  result["externalDestroyFastPathRejectSignalCount"] =
      int64_t(external_destroy_fast_path_reject_counts[4]);
  result["externalDestroyFastPathRejectOwnershipCount"] =
      int64_t(external_destroy_fast_path_reject_counts[5]);
  result["externalDestroyFastPathRejectStateCount"] =
      int64_t(external_destroy_fast_path_reject_counts[6]);
  result["externalDestroyFastPathRejectQueueCount"] =
      int64_t(external_destroy_fast_path_reject_counts[7]);
  result["externalDestroyFastPathRejectAdmissionCount"] =
      int64_t(external_destroy_fast_path_reject_counts[8]);
#endif
#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  result["nativeDestroyDeferredDrainCount"] = int64_t(
      native_destroy_deferred_drain_count);
#endif
  result["lifetimeBackend"] = GODOTTSX_LIFETIME_BACKEND_NAME;
#if GODOTTSX_NATIVE_CALL_SPEED
  result["strongNonRefWrapperPolicy"] = strong_non_ref_wrapper_policy;
  result["lifetimePolicy"] = strong_non_ref_wrapper_policy
      ? "godotjs-strong-non-ref"
      : "weak-detached-gc";
#endif
  result["engineObjectHostSessionOpen"] =
      engine_object_host_session != nullptr;
  result["engineObjectHostLiveBindingCount"] = int64_t(
      engine_object_host == nullptr || engine_object_host_session == nullptr
          ? 0
          : engine_object_host->live_binding_count(engine_object_host_session));
  result["engineObjectHostCallbacksInFlight"] = int64_t(
      engine_object_host == nullptr || engine_object_host_session == nullptr
          ? 0
          : engine_object_host->callback_in_flight_count(
                engine_object_host_session));
  result["rejectedRefTransitionCount"] = int64_t(
      rejected_ref_transition_count.load(std::memory_order_acquire));
  result["pendingRefTransitionCount"] = int64_t(
      pending_ref_transition_count.load(std::memory_order_acquire));
  result["refTransitionEnqueueCount"] = int64_t(
      ref_transition_enqueue_count.load(std::memory_order_acquire));
  result["refTransitionDrainCount"] = int64_t(ref_transition_drain_count);
  uint64_t owned_node_count = js_owned_node_count;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  // Preserve the diagnostic count across the bounded journal-to-list handoff.
  if (is_owner_thread() && !strong_non_ref_wrapper_policy) {
    size_t remaining = node_state_journal_count;
    for (const V8TypedObjectRecord *record = node_state_journal_head;
         record != nullptr && remaining > 0;
         record = record->node_state_journal_next, --remaining) {
      if (record->node_state_journal_pinned && !record->js_owned_node_listed &&
          record->active && !record->finalization_complete &&
          !record->native_destroyed.load(std::memory_order_acquire)) {
        owned_node_count += 1;
      }
    }
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  result["jsOwnedNodeListLinkCount"] = int64_t(js_owned_node_list_link_count);
  result["jsOwnedNodeListUnlinkCount"] = int64_t(js_owned_node_list_unlink_count);
#endif
#endif
  result["jsOwnedNodeCount"] = int64_t(owned_node_count);
  result["nodeStateQueryCount"] = int64_t(node_state_query_count);
#if GODOTTSX_ENABLE_TEST_PROBES
  result["nodeStateUncachedQueryCount"] = int64_t(node_state_query_count - node_state_cached_query_count);
#endif
  result["nodeStateTransitionCount"] =
      int64_t(node_state_transition_count);
  result["nodeStateQueryFailureCount"] =
      int64_t(node_state_query_failure_count);
#if GODOTTSX_NATIVE_CALL_SPEED
  result["nodeStateJournalCount"] = int64_t(node_state_journal_count);
  result["nodeStateJournalActiveTurnDepth"] = int64_t(js_turn_depth);
#if GODOTTSX_ENABLE_TEST_PROBES
  result["receiverTurnPinCount"] = int64_t(receiver_turn_pin_count);
  result["receiverTurnPinAcquireCount"] =
      int64_t(receiver_turn_pin_acquire_count);
  result["receiverTurnPinReuseCount"] =
      int64_t(receiver_turn_pin_reuse_count);
  result["receiverTurnPinFallbackCount"] =
      int64_t(receiver_turn_pin_fallback_count);
  result["receiverTurnPinReleaseCount"] =
      int64_t(receiver_turn_pin_release_count);
  result["receiverTurnPinPeakCount"] =
      int64_t(receiver_turn_pin_peak_count);
  result["receiverTurnPinAdmissionReuseCount"] =
      int64_t(receiver_turn_pin_admission_reuse_count);
  result["receiverTurnPinCleanupScanCount"] =
      int64_t(receiver_turn_pin_cleanup_scan_count);
  result["receiverTurnPinCleanupVisitedCount"] =
      int64_t(receiver_turn_pin_cleanup_visited_count);
  result["receiverTurnPinCleanupSkippedCount"] =
      int64_t(receiver_turn_pin_cleanup_skipped_count);
#if GODOTTSX_V8_PUBLIC_TARGET
  result["receiverTurnPinCapacityBypassCount"] =
      int64_t(receiver_turn_pin_capacity_bypass_count);
#endif
  result["nodeStateJournalEnqueueCount"] =
      int64_t(node_state_journal_enqueue_count);
  result["nodeStateJournalNewbornEnqueueCount"] =
      int64_t(node_state_journal_newborn_enqueue_count);
  result["nodeStateJournalFlushCount"] =
      int64_t(node_state_journal_flush_count);
  result["nodeStateJournalCancelCount"] =
      int64_t(node_state_journal_cancel_count);
  result["nodeStateJournalFallbackCount"] =
      int64_t(node_state_journal_fallback_count);
  result["nodeStateJournalPressureScanCount"] =
      int64_t(node_state_journal_pressure_scan_count);
  result["nodeStateJournalPressureVisitedCount"] =
      int64_t(node_state_journal_pressure_visited_count);
  result["nodeStateJournalPressureRetiredCount"] =
      int64_t(node_state_journal_pressure_retired_count);
#endif
#endif
  result["recordAllocationCount"] = int64_t(record_allocation_count);
  result["recordReuseCount"] = int64_t(record_reuse_count);
  result["explicitDisposeCount"] = int64_t(explicit_dispose_count);
  result["gcReleaseCount"] = int64_t(gc_release_count);
  result["nativeDestroyCount"] = int64_t(native_destroy_count);
  result["refReleaseCount"] = int64_t(ref_release_count);
  result["directNativeRecordCount"] = int64_t(direct_native_record_count);
  result["directRefRetainCount"] = int64_t(direct_ref_retain_count);
  result["directRefReleaseCount"] = int64_t(direct_ref_release_count);
  result["lazyHandleBindCount"] = int64_t(lazy_handle_bind_count);
  result["lazyHandleReleaseCount"] = int64_t(lazy_handle_release_count);
  result["engineExternalDestroyCount"] = int64_t(engine_external_destroy_count);
  result["wrapperBindCount"] = int64_t(wrapper_bind_count);
  result["receiverTokenClearCount"] = int64_t(receiver_token_clear_count);
#if GODOTTSX_ENABLE_TEST_PROBES
  result["receiverResolveCount"] = int64_t(receiver_resolve_count);
  result["recordContextValidationCount"] = int64_t(record_context_validation_count);
#if GODOTTSX_NATIVE_CALL_SPEED
  result["callbackAddressFirstLookupCount"] = int64_t(callback_address_first_lookup_count);
  result["callbackIndexedAddressProofCount"] = int64_t(callback_index_address_proof_count);
  result["callbackAddressReuseCount"] = int64_t(callback_address_reuse_count);
#endif
  result["callbackContextValidationCount"] = int64_t(callback_context_validation_count);
  result["allocationContextValidationCount"] = int64_t(allocation_context_validation_count);
  result["nodeTokenValidationCount"] = int64_t(node_token_validation_count);
  result["nodeTokenAddressLookupCount"] = int64_t(node_token_address_lookup_count);
  result["nodePostCallKnownAddressCount"] = int64_t(node_post_call_known_address_count);
  result["identityMapAddressLookupCount"] = int64_t(identity_map_address_lookup_count);
  result["identityMapKnownAddressCount"] = int64_t(identity_map_known_address_count);
  result["nodeColdValidationCount"] = int64_t(node_cold_validation_count);
  result["objectArgumentResolveCount"] = int64_t(object_argument_resolve_count);
  result["secondaryReceiverValidateCount"] =
      int64_t(secondary_receiver_validate_count);
  result["callBuiltinMethodCount"] = int64_t(builtin_method_call_count);
  result["fastApiMethodCallCount"] = int64_t(fast_api_method_call_count);
  result["fastApiMethodRejectCount"] = int64_t(fast_api_method_reject_count);
  result["fastApiPropertyGetCount"] = int64_t(fast_api_property_get_count);
  result["fastApiPropertyGetRejectCount"] = int64_t(fast_api_property_get_reject_count);
  result["fastApiPropertySetCount"] = int64_t(fast_api_property_set_count);
  result["fastApiPropertySetRejectCount"] = int64_t(fast_api_property_set_reject_count);
  result["stringNameCacheHitCount"] = int64_t(string_name_cache_hit_count);
  result["stringNameCacheMissCount"] = int64_t(string_name_cache_miss_count);
  result["stringNameCacheEvictionCount"] =
      int64_t(string_name_cache_eviction_count);
  result["stringNameCacheHashCollisionCount"] =
      int64_t(string_name_cache_hash_collision_count);
#if GODOTTSX_NATIVE_CALL_SPEED
  result["stringNameCacheBorrowHitCount"] =
      int64_t(string_name_cache_borrow_hit_count);
#endif
#endif
  int64_t string_name_cache_live_global_count = 0;
  for (const StringNameCacheEntry &entry : string_name_cache_lru) {
    if (!entry.key.IsEmpty()) string_name_cache_live_global_count += 1;
  }
  result["stringNameCacheEntryCount"] = int64_t(string_name_cache_lru.size());
  result["stringNameCacheLiveGlobalCount"] =
      string_name_cache_live_global_count;
  result["stringNameCacheCapacity"] = int64_t(kStringNameCacheCapacity);
#if GODOTTSX_NATIVE_CALL_SPEED
  result["stringInputCacheEntryCount"] = int64_t(string_input_cache.size());
  result["stringInputCacheCapacity"] = int64_t(StringInputCache::capacity);
  result["stringInputCacheEntryBytes"] = int64_t(StringInputCache::entry_bytes);
#if GODOTTSX_ENABLE_TEST_PROBES
  result["stringInputCacheHitCount"] = int64_t(string_input_cache.hits);
  result["stringInputCacheMissCount"] = int64_t(string_input_cache.misses);
  result["stringInputCacheCollisionCount"] = int64_t(string_input_cache.collisions);
  result["stringInputCacheEvictionCount"] = int64_t(string_input_cache.evictions);
#endif
#endif
  result["directNativeReleaseCount"] = int64_t(direct_native_release_count);
  result["directNativeReleaseConfirmationMissCount"] =
      int64_t(direct_native_release_confirmation_miss_count);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  result["publicAdmittedNodeDestroyCount"] = int64_t(public_admitted_node_destroy_count);
  result["publicDeferredNodeAncestryCount"] = int64_t(public_deferred_node_ancestry_count);
  result["publicFreshNonRefNodeAttachCount"] = int64_t(
      public_fresh_non_ref_node_attach_count);
  result["publicNativeNodeStateProjectionRegistrationCount"] = int64_t(
      public_native_node_state_projection_registration_count);
  result["publicNativeNodeStateProjectionRegistrationRejectCount"] = int64_t(
      public_native_node_state_projection_registration_reject_count);
  result["publicNativeNodeStateProjectionTryCount"] = int64_t(
      public_native_node_state_projection_try_count);
  result["publicNativeNodeStateProjectionTryEligibleCount"] = int64_t(
      public_native_node_state_projection_try_eligible_count);
  result["publicNativeNodeStateProjectionTokenRejectCount"] = int64_t(
      public_native_node_state_projection_token_reject_count);
  result["publicNativeNodeStateProjectionProofRejectCount"] = int64_t(
      public_native_node_state_projection_proof_reject_count);
  result["publicNativeNodeStateProjectionRecordRejectCount"] = int64_t(
      public_native_node_state_projection_record_reject_count);
  result["publicNativeNodeStateProjectionArenaRejectCount"] = int64_t(
      public_native_node_state_projection_arena_reject_count);
  result["publicNativeNodeStateProjectionGenerationRejectCount"] = int64_t(
      public_native_node_state_projection_generation_reject_count);
  result["publicNativeNodeStateProjectionLivenessRejectCount"] = int64_t(
      public_native_node_state_projection_liveness_reject_count);
  result["publicNativeNodeStateProjectionHostRejectCount"] = int64_t(
      public_native_node_state_projection_host_reject_count);
  result["publicNativeNodeStateProjectionOwnershipRejectCount"] = int64_t(
      public_native_node_state_projection_ownership_reject_count);
  result["publicNativeNodeStateProjectionCreationRejectCount"] = int64_t(
      public_native_node_state_projection_creation_reject_count);
  result["publicNativeNodeStateProjectionNodeRejectCount"] = int64_t(
      public_native_node_state_projection_node_reject_count);
  result["publicNativeNodeStateProjectionNativePtrRejectCount"] = int64_t(
      public_native_node_state_projection_native_ptr_reject_count);
  result["publicNativeNodeStateProjectionCastRejectCount"] = int64_t(
      public_native_node_state_projection_cast_reject_count);
  result["publicNativeNodeStateProjectionSetterRejectCount"] = int64_t(
      public_native_node_state_projection_setter_reject_count);
  result["publicNativeNodeStateProjectionAttemptCount"] = int64_t(
      public_native_node_state_projection_attempt_count);
  result["publicNativeNodeStateProjectionCount"] = int64_t(
      public_native_node_state_projection_count);
#endif
  result["constructorDataCount"] = int64_t(constructor_data.size());
  result["directMethodDataCount"] = int64_t(direct_method_data.size());
  result["directMethodDispatchDataCount"] = int64_t(direct_method_dispatch_data.size());
  result["directPropertyDataCount"] = int64_t(direct_property_data.size());
  result["directPropertyDispatchDataCount"] = int64_t(direct_property_dispatch_data.size());
  result["directSignalDataCount"] = int64_t(direct_signal_data.size());
  int64_t callback_slot_active_count = 0;
  int64_t callback_slot_tombstone_count = 0;
  for (const std::unique_ptr<V8StableCallbackSlot> &slot : callback_slots) {
    if (slot != nullptr && !slot->tombstone && slot->payload != nullptr) {
      callback_slot_active_count += 1;
    } else if (slot != nullptr) {
      callback_slot_tombstone_count += 1;
    }
  }
  result["callbackSlotCount"] = int64_t(callback_slots.size());
  result["callbackSlotCapacity"] = int64_t(callback_slots.capacity());
  result["callbackSlotActiveCount"] = callback_slot_active_count;
  result["callbackSlotTombstoneCount"] = callback_slot_tombstone_count;
  result["callbackSlotReuseCount"] = int64_t(callback_slot_reuse_count);
  result["callbackSlotHashCollisionCount"] =
      int64_t(callback_slot_hash_collision_count);
  int64_t live_signal_globals = 0;
  int64_t weak_signal_function_globals = 0;
  int64_t strong_signal_function_globals = 0;
  for (const auto &cached : signal_connection_cache) {
    const std::unique_ptr<V8DirectSignalConnectionCacheEntry> &entry =
        cached.second;
    if (entry == nullptr) continue;
    if (!entry->callback_function.IsEmpty()) {
      live_signal_globals += 1;
      if (entry->callback_function.IsWeak()) {
        weak_signal_function_globals += 1;
      } else {
        strong_signal_function_globals += 1;
      }
    }
  }
  result["signalConnectionCacheEntryCount"] = int64_t(signal_connection_cache.size());
  result["signalConnectionCacheLiveGlobalCount"] = live_signal_globals;
  result["signalConnectionCacheWeakFunctionGlobalCount"] =
      weak_signal_function_globals;
  result["signalConnectionCacheStrongFunctionGlobalCount"] =
      strong_signal_function_globals;
  result["signalConnectionCachePeakCount"] = int64_t(signal_connection_cache_peak_count);
  result["signalConnectionCacheInsertCount"] = int64_t(signal_connection_cache_insert_count);
  result["signalConnectionCacheEraseCount"] = int64_t(signal_connection_cache_erase_count);
  result["ownerThread"] = is_owner_thread();
  result["disposed"] = disposed;
  result["sessionStarted"] = session_started;
  result["teardownCompleted"] = teardown_completed;
#if GODOTTSX_ENABLE_TEST_PROBES
  result["teardownFailureStage"] = teardown_failure_stage;
#endif
  result["runtimeEpochExhausted"] = runtime_epoch_exhausted;
  result["generationExhausted"] = generation_exhausted;
  result["detachedForIsolateDispose"] = detached_for_isolate_dispose;
  return result;
}

#if GODOTTSX_ENABLE_TEST_PROBES
void V8TypedObjectArena::fail_next_callback_slot_allocation_for_test() {
  if (!is_owner_thread() || disposed) return;
  fail_next_callback_slot_allocation = true;
}

void V8TypedObjectArena::fail_next_callback_membership_insert_for_test() {
  if (!is_owner_thread() || disposed) return;
  fail_next_callback_membership_insert = true;
}

void V8TypedObjectArena::fail_next_callback_data_template_for_test() {
  if (!is_owner_thread() || disposed) return;
  fail_next_callback_data_template = true;
}

void V8TypedObjectArena::fail_next_callback_data_object_for_test() {
  if (!is_owner_thread() || disposed) return;
  fail_next_callback_data_object = true;
}

void V8TypedObjectArena::fail_next_identity_map_publication_for_test() {
  if (!is_owner_thread() || disposed) return;
  fail_next_identity_map_publication = true;
}

void V8TypedObjectArena::set_ref_release_hook_for_test(
    bool (*hook)(void *, V8TypedObjectRecord *), void *data) {
  if (!is_owner_thread() || disposed) return;
  ref_release_hook_for_test = hook;
  ref_release_hook_data_for_test = data;
}

void V8TypedObjectArena::fail_callback_data_at_for_test(
    uint64_t callback_ordinal) {
  if (!is_owner_thread() || disposed) return;
  fail_callback_data_ordinal = callback_ordinal;
  callback_data_attempt_count = 0;
}

bool V8TypedObjectArena::consume_callback_data_object_failure_for_test() {
  if (!is_owner_thread() || disposed) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // The speed carrier no longer needs ObjectTemplate allocation. Preserve the
  // original pre-publication rollback fault, without constructing a template.
  if (fail_next_callback_data_template) {
    fail_next_callback_data_template = false;
    return true;
  }
#endif
  callback_data_attempt_count += 1;
  const bool fail_ordinal = fail_callback_data_ordinal != 0 &&
      callback_data_attempt_count == fail_callback_data_ordinal;
  if (fail_ordinal) fail_callback_data_ordinal = 0;
  if (fail_next_callback_data_object) {
    fail_next_callback_data_object = false;
    return true;
  }
  return fail_ordinal;
}

#endif

bool V8TypedObjectArena::owns_record(const V8TypedObjectRecord *record
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) const {
#if GODOTTSX_NATIVE_CALL_SPEED
  if (address_proof != nullptr) {
    return prove_callback_record_address(record, address_proof, 0);
  }
#endif
  return owns_record_address(record);
}

V8NativeVariantWrapperState *V8TypedObjectArena::native_variant_state() const {
  return native_variant_wrapper_state;
}

#if GODOTTSX_NATIVE_CALL_SPEED
namespace {
inline constexpr size_t map_fast_class_cache_slot(uint32_t class_id) noexcept {
  if (class_id < 2048u) {
    return static_cast<size_t>(class_id);
  }
  if (class_id >= 100000u && class_id < 102048u) {
    return static_cast<size_t>(2048u + (class_id - 100000u));
  }
  return 4096u;
}
} // namespace
#endif

v8::Local<v8::ObjectTemplate> V8TypedObjectArena::find_object_template(uint32_t class_id) const {
#if GODOTTSX_NATIVE_CALL_SPEED
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (fast_slot < fast_object_templates.size() &&
      !fast_object_templates[fast_slot].IsEmpty()) {
    return fast_object_templates[fast_slot].Get(isolate);
  }
#endif
  for (const std::unique_ptr<ObjectTemplateCacheEntry> &entry : object_templates) {
    if (entry != nullptr && entry->class_id == class_id && !entry->object_template.IsEmpty()) {
      return entry->object_template.Get(isolate);
    }
  }
  return {};
}

void V8TypedObjectArena::cache_object_template(
    uint32_t class_id,
    v8::Local<v8::ObjectTemplate> object_template) {
  if (object_template.IsEmpty()) return;
#if GODOTTSX_NATIVE_CALL_SPEED
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (fast_slot < kFastObjectTemplateCacheLimit) {
    if (fast_slot >= fast_object_templates.size()) {
      fast_object_templates.resize(
          std::min<size_t>(kFastObjectTemplateCacheLimit,
                           std::max<size_t>(fast_slot + 1, 1024)));
    }
    fast_object_templates[fast_slot].Reset(isolate, object_template);
    return;
  }
#endif
  std::unique_ptr<ObjectTemplateCacheEntry> entry(new ObjectTemplateCacheEntry);
  entry->class_id = class_id;
  entry->object_template.Reset(isolate, object_template);
  object_templates.push_back(std::move(entry));
}

#if GODOTTSX_NATIVE_CALL_SPEED
v8::Local<v8::Object> V8TypedObjectArena::find_object_boilerplate(uint32_t class_id) const {
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (fast_slot < fast_object_boilerplates.size() &&
      !fast_object_boilerplates[fast_slot].IsEmpty()) {
    return fast_object_boilerplates[fast_slot].Get(isolate);
  }
  return {};
}

void V8TypedObjectArena::cache_object_boilerplate(
    uint32_t class_id,
    v8::Local<v8::Object> boilerplate) {
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (boilerplate.IsEmpty() || fast_slot >= kFastObjectTemplateCacheLimit) return;
  if (fast_slot >= fast_object_boilerplates.size()) {
    fast_object_boilerplates.resize(
        std::min<size_t>(kFastObjectTemplateCacheLimit,
                         std::max<size_t>(fast_slot + 1, 1024)));
  }
  fast_object_boilerplates[fast_slot].Reset(isolate, boilerplate);
}

uint8_t V8TypedObjectArena::lookup_declared_non_ref_return_status(
    uint32_t class_id) const noexcept {
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  return fast_slot < fast_declared_non_ref_return_status.size()
      ? fast_declared_non_ref_return_status[fast_slot]
      : 0;
}

void V8TypedObjectArena::cache_declared_non_ref_return_status(
    uint32_t class_id,
    bool eligible) {
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (class_id == 0 || fast_slot >= kFastObjectTemplateCacheLimit) return;
  if (fast_slot >= fast_declared_non_ref_return_status.size()) {
    fast_declared_non_ref_return_status.resize(
        std::min<size_t>(kFastObjectTemplateCacheLimit,
                         std::max<size_t>(fast_slot + 1, 1024)),
        0);
  }
  fast_declared_non_ref_return_status[fast_slot] = eligible ? 1 : 2;
}

bool V8TypedObjectArena::lookup_cached_borrowed_class_id(
    uintptr_t string_name_key,
    uint32_t &out_class_id,
    bool &out_known_node) const noexcept {
  if (string_name_key == 0) return false;
  const size_t slot =
      ((string_name_key >> 4) ^ (string_name_key >> 13)) &
      (kBorrowedClassIdCacheSlots - 1);
  const BorrowedClassIdCacheEntry &entry = borrowed_class_id_cache[slot];
  if (entry.string_name_key != string_name_key || entry.class_id == 0) {
    return false;
  }
  out_class_id = entry.class_id;
  out_known_node = entry.known_node;
  return true;
}

void V8TypedObjectArena::cache_borrowed_class_id(
    uintptr_t string_name_key,
    uint32_t class_id,
    bool known_node) noexcept {
  if (string_name_key == 0 || class_id == 0) return;
  const size_t slot =
      ((string_name_key >> 4) ^ (string_name_key >> 13)) &
      (kBorrowedClassIdCacheSlots - 1);
  borrowed_class_id_cache[slot] = {string_name_key, class_id, known_node};
}
#endif

v8::Local<v8::ObjectTemplate> V8TypedObjectArena::find_rid_template() const {
  return rid_template.IsEmpty() ? v8::Local<v8::ObjectTemplate>() : rid_template.Get(isolate);
}

void V8TypedObjectArena::cache_rid_template(v8::Local<v8::ObjectTemplate> object_template) {
  rid_template.Reset(isolate, object_template);
}

V8OwnedTypedRid *V8TypedObjectArena::own_rid(const RID &rid) {
  std::unique_ptr<V8OwnedTypedRid> record(new V8OwnedTypedRid);
  record->rid = rid;
  record->arena = this;
  record->active = true;
  V8OwnedTypedRid *raw = record.get();
  owned_rids.push_back(std::move(record));
#if defined(GODOTTSX_HAS_V8_SAFEPOINT_WORK_EPOCH)
  v8_note_safepoint_work_mutation();
#endif
  return raw;
}

void V8TypedObjectArena::release_rid(V8OwnedTypedRid *record) {
  if (record == nullptr || record->arena != this) return;
  record->active = false;
}

v8::Local<v8::Function> V8TypedObjectArena::typed_array_values() const {
  return typed_array_values_function.IsEmpty()
      ? v8::Local<v8::Function>()
      : typed_array_values_function.Get(isolate);
}

void V8TypedObjectArena::cache_typed_array_values(v8::Local<v8::Function> values) {
  typed_array_values_function.Reset(isolate, values);
}

v8::Local<v8::Object> V8TypedObjectArena::standard_object_prototype() const {
  return standard_object_prototype_object.IsEmpty()
      ? v8::Local<v8::Object>()
      : standard_object_prototype_object.Get(isolate);
}

void V8TypedObjectArena::cache_standard_object_prototype(
    v8::Local<v8::Object> prototype) {
  if (prototype.IsEmpty()) return;
  standard_object_prototype_object.Reset(isolate, prototype);
}

v8::Local<v8::Object> V8TypedObjectArena::native_value_prototype(
    V8NativeValuePrototype type) const {
  const v8::Global<v8::Object> &slot = native_value_prototypes[size_t(type)];
  return slot.IsEmpty() ? v8::Local<v8::Object>() : slot.Get(isolate);
}

void V8TypedObjectArena::cache_native_value_prototype(
    V8NativeValuePrototype type,
    v8::Local<v8::Object> prototype) {
  if (prototype.IsEmpty()) return;
  native_value_prototypes[size_t(type)].Reset(isolate, prototype);
}

v8::Local<v8::String> V8TypedObjectArena::cached_name(
    V8CachedName name,
    const char *text) {
  v8::Global<v8::String> &slot = cached_names[size_t(name)];
  if (slot.IsEmpty()) {
    slot.Reset(
        isolate,
        v8::String::NewFromUtf8(isolate, text, v8::NewStringType::kInternalized).ToLocalChecked());
  }
  return slot.Get(isolate);
}

bool V8TypedObjectArena::string_name_from_v8(
    v8::Local<v8::String> value,
    StringName &out_value) {
  if (value.IsEmpty()) return false;
  return string_name_from_v8_with_identity_hash(
      value,
      value->GetIdentityHash(),
      out_value);
}

#if GODOTTSX_NATIVE_CALL_SPEED
namespace {
struct V8StringInputFastRing {
  struct Slot {
    const v8::Global<v8::String> *key = nullptr;
    const String *text = nullptr;
  };
  static constexpr size_t kSlots = 16;
  Slot slots[kSlots]{};
  uint32_t next_slot = 0;

  void clear() noexcept {
    for (Slot &s : slots) s = {};
    next_slot = 0;
  }

  void erase_key(const v8::Global<v8::String> *key) noexcept {
    if (key == nullptr) return;
    for (Slot &s : slots) {
      if (s.key == key) s = {};
    }
  }

  void record(const v8::Global<v8::String> *key, const String *text) noexcept {
    if (key == nullptr || text == nullptr) return;
    for (size_t i = 0; i < kSlots; ++i) {
      if (slots[i].key == key) {
        slots[i].text = text;
        if (i != 0) std::swap(slots[0], slots[i]);
        return;
      }
    }
    const size_t idx = next_slot & (kSlots - 1);
    next_slot = (next_slot + 1u) & (kSlots - 1);
    slots[idx] = {key, text};
    if (idx != 0) std::swap(slots[0], slots[idx]);
  }
};

std::mutex g_v8_string_input_fast_ring_mutex;
std::unordered_map<const V8TypedObjectArena *, std::unique_ptr<V8StringInputFastRing>>
    g_v8_string_input_fast_rings;
#if defined(_MSC_VER)
__declspec(thread) static const V8TypedObjectArena *g_tl_last_str_ring_arena = nullptr;
__declspec(thread) static V8StringInputFastRing *g_tl_last_str_ring = nullptr;
#else
thread_local const V8TypedObjectArena *g_tl_last_str_ring_arena = nullptr;
thread_local V8StringInputFastRing *g_tl_last_str_ring = nullptr;
#endif
// The arena address can be reused after teardown.  Keep the runtime epoch with
// the TLS pointer so a cache from a different arena cannot be returned after
// cross-thread destruction and address reuse.
#if defined(_MSC_VER)
__declspec(thread) static uint32_t g_tl_last_str_ring_runtime_id = 0;
#else
thread_local uint32_t g_tl_last_str_ring_runtime_id = 0;
#endif

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
__declspec(noinline)
#elif defined(__GNUC__) || defined(__clang__)
__attribute__((noinline, cold))
#endif
V8StringInputFastRing *get_or_create_string_input_fast_ring_slow(
    const V8TypedObjectArena *arena,
    uint32_t rid) noexcept {
  std::lock_guard<std::mutex> lock(g_v8_string_input_fast_ring_mutex);
  auto &entry = g_v8_string_input_fast_rings[arena];
  if (entry == nullptr) {
    entry = std::make_unique<V8StringInputFastRing>();
  }
  g_tl_last_str_ring_arena = arena;
  g_tl_last_str_ring = entry.get();
  g_tl_last_str_ring_runtime_id = rid;
  return g_tl_last_str_ring;
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

inline V8StringInputFastRing *get_or_create_string_input_fast_ring(
    const V8TypedObjectArena *arena) noexcept {
  if (arena == nullptr) return nullptr;
  const uint32_t rid = arena->runtime_id();
  if (rid != 0 &&
      g_tl_last_str_ring_arena == arena &&
      g_tl_last_str_ring != nullptr &&
      g_tl_last_str_ring_runtime_id == rid) {
    return g_tl_last_str_ring;
  }
  return get_or_create_string_input_fast_ring_slow(arena, rid);
}

void clear_string_input_fast_ring_for_arena(
    const V8TypedObjectArena *arena) noexcept {
  if (arena == nullptr) return;
  const uint32_t rid = arena->runtime_id();
  if (rid != 0 &&
      g_tl_last_str_ring_arena == arena &&
      g_tl_last_str_ring != nullptr &&
      g_tl_last_str_ring_runtime_id == rid) {
    g_tl_last_str_ring->clear();
    return;
  }
  std::lock_guard<std::mutex> lock(g_v8_string_input_fast_ring_mutex);
  auto it = g_v8_string_input_fast_rings.find(arena);
  if (it != g_v8_string_input_fast_rings.end() && it->second != nullptr) {
    it->second->clear();
  }
}

void destroy_string_input_fast_ring_for_arena(
    const V8TypedObjectArena *arena) noexcept {
  if (arena == nullptr) return;
  if (g_tl_last_str_ring_arena == arena) {
    g_tl_last_str_ring_arena = nullptr;
    g_tl_last_str_ring = nullptr;
    g_tl_last_str_ring_runtime_id = 0;
  }
  std::lock_guard<std::mutex> lock(g_v8_string_input_fast_ring_mutex);
  g_v8_string_input_fast_rings.erase(arena);
}
} // namespace

const String *V8TypedObjectArena::find_string_input_pointer_fast(
    v8::Local<v8::String> value) noexcept {
#if GODOTTSX_ENABLE_TEST_PROBES
  (void)value;
  return nullptr;
#else
  if (V8_UNLIKELY(!is_owner_thread() || disposed || isolate == nullptr ||
                  value.IsEmpty())) {
    return nullptr;
  }
  V8StringInputFastRing *const ring = get_or_create_string_input_fast_ring(this);
  if (V8_UNLIKELY(ring == nullptr)) return nullptr;
  if (ring->slots[0].key != nullptr && *ring->slots[0].key == value) {
    return ring->slots[0].text;
  }
  for (size_t i = 1; i < V8StringInputFastRing::kSlots; ++i) {
    if (ring->slots[i].key != nullptr && *ring->slots[i].key == value) {
      std::swap(ring->slots[0], ring->slots[i]);
      return ring->slots[0].text;
    }
  }
  return nullptr;
#endif
}

const String *V8TypedObjectArena::find_string_input(
    v8::Local<v8::String> value, int hash) {
  if (!is_owner_thread() || disposed || isolate == nullptr || value.IsEmpty()) {
    return nullptr;
  }
  const String *const found =
      string_input_cache.find(hash, [&](const v8::Global<v8::String> &key) {
        const auto cached = key.Get(isolate);
        return !cached.IsEmpty() && cached->StrictEquals(value);
      });
  if (found != nullptr) {
    const v8::Global<v8::String> *hit_key = nullptr;
    const String *hit_text = nullptr;
    string_input_cache.peek_newest(hit_key, hit_text);
    if (V8StringInputFastRing *const ring =
            get_or_create_string_input_fast_ring(this)) {
      ring->record(hit_key, hit_text);
    }
  }
  return found;
}

void V8TypedObjectArena::store_string_input(
    v8::Local<v8::String> independent_key, int hash, const String &decoded) {
  if (!is_owner_thread() || disposed || isolate == nullptr ||
      independent_key.IsEmpty() || independent_key->Length() > 256) return;
  V8StringInputFastRing *const ring = get_or_create_string_input_fast_ring(this);
  if (ring != nullptr && string_input_cache.size() >= decltype(string_input_cache)::capacity) {
    ring->erase_key(string_input_cache.peek_oldest_key());
  }
  string_input_cache.insert(
      hash, v8::Global<v8::String>(isolate, independent_key), decoded);
  if (ring != nullptr) {
    const v8::Global<v8::String> *new_key = nullptr;
    const String *new_text = nullptr;
    string_input_cache.peek_newest(new_key, new_text);
    ring->record(new_key, new_text);
  }
}

const StringName *V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy(
    v8::Local<v8::String> value) {
  if (!is_owner_thread() || disposed || isolate == nullptr || value.IsEmpty()) {
    return nullptr;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!string_name_cache_lru.empty()) {
    const StringNameCacheEntry &mru = string_name_cache_lru.back();
    if (mru.key == value) {
#if GODOTTSX_ENABLE_TEST_PROBES
      ++string_name_cache_hit_count;
      ++string_name_cache_borrow_hit_count;
#endif
      return &mru.value;
    }
  }
#endif
  if (value->Length() > kStringNameCacheMaximumKeyLength) return nullptr;
  if (string_name_cache_index.empty()) return nullptr;
  const auto matching = string_name_cache_index.equal_range(value->GetIdentityHash());
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t collisions = 0;
#endif
  for (auto index = matching.first; index != matching.second; ++index) {
    const StringNameCacheIterator entry = index->second;
    const v8::Local<v8::String> cached = entry->key.Get(isolate);
    if (!cached.IsEmpty() && cached->StrictEquals(value)) {
      if (std::next(entry) != string_name_cache_lru.end()) {
        string_name_cache_lru.splice(
            string_name_cache_lru.end(), string_name_cache_lru, entry);
      }
#if GODOTTSX_ENABLE_TEST_PROBES
      string_name_cache_hit_count += 1;
      string_name_cache_borrow_hit_count += 1;
      string_name_cache_hash_collision_count += collisions;
#endif
      return &entry->value;
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    collisions += 1;
#endif
  }
  // The owning fallback performs the original lookup/decode and accounts
  // for misses/collisions once. A failed borrow changes no cache state.
  return nullptr;
}
#endif

bool V8TypedObjectArena::string_name_from_v8_with_identity_hash(
    v8::Local<v8::String> value,
    int identity_hash,
    StringName &out_value) {
  if (!is_owner_thread() || disposed || isolate == nullptr || value.IsEmpty()) {
    return false;
  }

#if GODOTTSX_NATIVE_CALL_SPEED
  const bool cacheable_length = value->Length() <= kStringNameCacheMaximumKeyLength;
  if (cacheable_length) {
#endif
  const auto matching = string_name_cache_index.equal_range(identity_hash);
  for (auto index = matching.first; index != matching.second; ++index) {
    const StringNameCacheIterator entry = index->second;
    const v8::Local<v8::String> cached = entry->key.Get(isolate);
    if (!cached.IsEmpty() &&
#if GODOTTSX_NATIVE_CALL_SPEED
        cached->StrictEquals(value)
#else
        cached == value
#endif
        ) {
      out_value = entry->value;
      string_name_cache_lru.splice(
          string_name_cache_lru.end(), string_name_cache_lru, entry);
#if GODOTTSX_ENABLE_TEST_PROBES
      string_name_cache_hit_count += 1;
#endif
      return true;
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    string_name_cache_hash_collision_count += 1;
#endif
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  }
#endif

#if GODOTTSX_ENABLE_TEST_PROBES
  string_name_cache_miss_count += 1;
#endif
  v8::String::Utf8Value utf8(isolate, value);
  if (*utf8 == nullptr) return false;
  const StringName converted(String::utf8(*utf8, utf8.length()));

#if GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::String> cache_key;
  // Bound retained payload, not just entry count. A copied short key cannot
  // retain a sliced/cons/external parent supplied by the caller.
  if (!cacheable_length) {
    out_value = converted;
    return true;
  }
  std::array<uint16_t, kStringNameCacheMaximumKeyLength + 1> snapshot;
  value->WriteV2(isolate, 0, uint32_t(value->Length()), snapshot.data());
  if (!v8::String::NewFromTwoByte(isolate, snapshot.data(),
          v8::NewStringType::kInternalized, value->Length()).ToLocal(&cache_key)) {
    return false;
  }
#endif

  if (string_name_cache_lru.size() >= kStringNameCacheCapacity) {
    const StringNameCacheIterator oldest = string_name_cache_lru.begin();
    const auto indexed = string_name_cache_index.equal_range(
        oldest->identity_hash);
    for (auto index = indexed.first; index != indexed.second; ++index) {
      if (index->second == oldest) {
        string_name_cache_index.erase(index);
        break;
      }
    }
    oldest->key.Reset();
    string_name_cache_lru.erase(oldest);
#if GODOTTSX_ENABLE_TEST_PROBES
    string_name_cache_eviction_count += 1;
#endif
  }

  string_name_cache_lru.emplace_back();
  const StringNameCacheIterator inserted = std::prev(string_name_cache_lru.end());
  inserted->identity_hash = identity_hash;
#if GODOTTSX_NATIVE_CALL_SPEED
  inserted->key.Reset(isolate, cache_key);
#else
  inserted->key.Reset(isolate, value);
#endif
  inserted->value = converted;
  string_name_cache_index.emplace(identity_hash, inserted);
  out_value = converted;
  return true;
}

#if GODOTTSX_ENABLE_TEST_PROBES
bool V8TypedObjectArena::string_name_from_v8_for_test(
    v8::Local<v8::String> value,
    int identity_hash,
    StringName &out_value) {
  return string_name_from_v8_with_identity_hash(
      value, identity_hash, out_value);
}

void V8TypedObjectArena::clear_string_name_cache_for_test() {
  clear_string_name_cache();
}
#endif

V8TypedConstructorData *V8TypedObjectArena::own_constructor_data(
    uint32_t class_id,
    const char *class_name,
    GodotTSXGeneratedDirectConstructor direct_constructor) {
  if (!is_owner_thread() || disposed || class_id == 0 || class_name == nullptr ||
      engine_object_host == nullptr || engine_object_host_session == nullptr) {
    return nullptr;
  }
  GodotTSXEngineClassV1 engine_class =
      engine_object_host->resolve_class(class_name);
  std::unique_ptr<V8TypedConstructorData> data(new V8TypedConstructorData);
  data->registry = registry;
  data->arena = this;
  data->class_id = class_id;
  data->class_name = class_name;
  data->engine_class = engine_class;
  data->direct_constructor = direct_constructor;
#if GODOTTSX_NATIVE_CALL_SPEED
  data->is_refcounted = registry != nullptr &&
      registry->is_typed_class_compatible(class_id, JSB_CLASS_REFCOUNTED);
  data->is_node = !data->is_refcounted && registry != nullptr &&
      registry->is_typed_class_compatible(class_id, JSB_CLASS_NODE);
#endif
  data->callback_key = class_id;
  V8TypedConstructorData *raw = data.get();
#if GODOTTSX_NATIVE_CALL_SPEED
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (fast_slot < kFastObjectTemplateCacheLimit) {
    if (fast_slot >= fast_constructor_data.size()) {
      fast_constructor_data.resize(
          std::min<size_t>(kFastObjectTemplateCacheLimit,
                           std::max<size_t>(fast_slot + 1, 1024)),
          nullptr);
    }
    fast_constructor_data[fast_slot] = raw;
  }
#endif
  constructor_data.push_back(std::move(data));
  return raw;
}

V8TypedObjectRecord *V8TypedObjectArena::construct_typed_object(
    V8TypedConstructorData *data
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    , bool direct_receiver
#if GODOTTSX_PUBLIC_GDEXTENSION
    , V8TypedCallbackAddressProof *publication_address_proof
#endif
#endif
    ) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  if (publication_address_proof != nullptr) *publication_address_proof = {};
#endif
  if (!allocation_context_valid() || data == nullptr ||
      data->arena != this || data->registry != registry ||
      data->engine_class == nullptr || engine_object_host == nullptr ||
      engine_object_host_session == nullptr) {
    return nullptr;
  }
#if GODOTTSX_DIRECT_GDEXTENSION_CALL
  if (data->direct_constructor != nullptr) {
    // The generated thunk is the same ClassDB::instantiate operation used by
    // the Host's construct_attached implementation.  Keep Host attach,
    // identity publication, RefCounted retention, and rollback in the arena;
    // only remove the redundant construct() ABI hop from this profile.
    if (free_list.empty() &&
        pending_native_destroy_head.load(std::memory_order_acquire) != nullptr) {
      (void)drain_native_destroy_queue_at_safepoint();
    }
    if (free_list.empty() && !allocate_page()) return nullptr;
    Object *object = data->direct_constructor();
    if (object == nullptr) return nullptr;
#if GODOTTSX_ENABLE_TEST_PROBES
    if (registry != nullptr) registry->note_v8_direct_constructor_dispatch();
#endif
    V8TypedObjectAllocationFailure failure =
        V8TypedObjectAllocationFailure::NONE;
    return allocate_in_valid_context(
        data->class_id,
        0,
        false,
        object,
        true,
        true,
        nullptr,
        &failure,
        V8TypedObjectAllocationSource::GENERATED_FRESH_CONSTRUCTOR);
  }
#endif
  V8TypedObjectAllocationFailure failure =
      V8TypedObjectAllocationFailure::NONE;
  V8TypedObjectRecord *record = allocate_in_valid_context(
      data->class_id,
      0,
      false,
      nullptr,
      true,
      true,
      nullptr,
      &failure,
      V8TypedObjectAllocationSource::ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION);
  if (record == nullptr) return nullptr;

  const auto discard_reservation = [&]() {
    const bool was_active = record->active;
    record->active = false;
    record->awaiting_gc_release = false;
    record->disposal_in_progress = false;
    record->finalization_complete = true;
    record->recycle_requested = true;
    if (was_active && active_record_count > 0) active_record_count -= 1;
    try_recycle_record_on_owner_thread(record);
  };

  GodotTSXEngineObjectV1 engine_object = nullptr;
  GodotTSXObjectBindingStateV1 state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  // Publish immutable callback type before Host makes the new binding visible.
  // Its queue/generation fields were initialized by the reservation already.
#if GODOTTSX_NATIVE_CALL_SPEED
  const bool refcounted_constructor = data->is_refcounted;
#else
  const bool refcounted_constructor =
      registry->is_typed_class_compatible(data->class_id, JSB_CLASS_REFCOUNTED);
#endif
  if (refcounted_constructor) {
    record->ownership = V8TypedObjectOwnership::REF_COUNTED_OBJECT;
  }
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  bool ancestry_deferred = false;
  const bool is_public_host = engine_object_host == godottsx_public_object_api();
  const bool fresh_non_ref_node_constructor = direct_receiver &&
      !refcounted_constructor && strong_non_ref_wrapper_policy &&
      data->is_node && is_public_host;
  const bool may_defer_ancestry = direct_receiver && !refcounted_constructor &&
#if GODOTTSX_NATIVE_CALL_SPEED
      !strong_non_ref_wrapper_policy &&
#endif
      node_state_journal_count < GODOTTSX_NODE_STATE_JOURNAL_MAX &&
      js_turn_journal_active_fast() && is_public_host;
  const uint32_t result = fresh_non_ref_node_constructor
      ? godottsx_public_construct_attached_fresh_non_ref_node(
            engine_object_host_session, data->engine_class, record,
            &engine_object, &state)
      : may_defer_ancestry
      ? godottsx_public_construct_attached_for_journal(engine_object_host_session,
            data->engine_class, record, &engine_object, &state, ancestry_deferred)
      : engine_object_host->construct_attached(engine_object_host_session,
            data->engine_class, record, &engine_object, &state);
#if GODOTTSX_ENABLE_TEST_PROBES
  if (fresh_non_ref_node_constructor && result == GODOTTSX_OBJECT_HOST_OK)
    public_fresh_non_ref_node_attach_count += 1;
#endif
#else
  const uint32_t result = engine_object_host->construct_attached(
      engine_object_host_session,
      data->engine_class,
      record,
      &engine_object,
      &state);
#endif
  if (result != GODOTTSX_OBJECT_HOST_OK || engine_object == nullptr) {
    discard_reservation();
    return nullptr;
  }

  record->opaque.engine_object_ptr = engine_object;
  record->host_object_key = reinterpret_cast<uintptr_t>(engine_object);
  record->engine_object_host_binding_active.store(
      true,
      std::memory_order_release);
  if (state.object_id == 0) {
    (void)abort_constructed_object(engine_object, record);
    discard_reservation();
    return nullptr;
  }
  record->opaque.object_id = ObjectID(state.object_id);
  record->engine_object_host_binding_flags = state.flags;
  record->engine_object_host_reference_count = state.reference_count;
  record->node_compatible =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE) != 0;
  record->node_attached =
      (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  const auto populate_publication_proof = [&]() {
    if (publication_address_proof != nullptr &&
        !publication_address_proof->has(0) &&
        record->arena_slot_ordinal != 0) {
      const size_t page_index =
          (size_t(record->arena_slot_ordinal) - 1) / kRecordsPerPage;
      if (page_index < pages.size()) {
        const RecordPageStorage *page_storage = pages[page_index].page_storage();
        const uintptr_t page_start =
            reinterpret_cast<uintptr_t>(page_storage->records);
        publication_address_proof->receiver_page_start = page_start;
        publication_address_proof->receiver_page_end =
            page_start + sizeof(V8TypedObjectRecord) * kRecordsPerPage;
        publication_address_proof->receiver_page = page_storage;
        publication_address_proof->mask |= 1u;
      }
    }
  };
  populate_publication_proof();
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  if (ancestry_deferred) {
    bool enqueued = false;
    if (V8_LIKELY(node_state_journal_count < GODOTTSX_NODE_STATE_JOURNAL_MAX &&
                  js_turn_journal_active_on_owner_thread_fast() &&
                  record->active && !record->finalization_complete &&
                  !record->native_destroyed.load(std::memory_order_acquire) &&
                  record->engine_object_host_binding_active.load(std::memory_order_acquire) &&
                  record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
                  record->node_compatible && record->host_object_key > 1)) {
      enqueued = enqueue_node_state_for_admitted_record(
          record, arena_runtime_id, record->opaque.generation);
    } else {
      // A full journal can query Host while making room. Start a fresh proof
      // at identity publication if this admission can take that path.
#if GODOTTSX_V8_PUBLIC_TARGET
      if (publication_address_proof != nullptr) *publication_address_proof = {};
#endif
      const V8TypedReceiverTokenSnapshot token{this, record, arena_runtime_id,
          record->opaque.generation, V8TypedReceiverTokenSnapshot::AddressOwned{}};
      enqueued = mark_js_owned_node_state_dirty_after_validated_call(
          token, record
#if GODOTTSX_V8_PUBLIC_TARGET
          , nullptr
#endif
          );
    }
    if (enqueued) {
      // No wrapper is visible yet. The existing watch path recognizes this
      // journal pin and leaves the newly bound Global strong.
      record->node_state_journal_pinned = true;
#if GODOTTSX_ENABLE_TEST_PROBES
      node_state_journal_newborn_enqueue_count += 1;
      public_deferred_node_ancestry_count += 1;
#endif
    } else {
      // A native constructor can reenter and fill the journal. Obtain the
      // normal snapshot before publishing this receiver in that case.
#if GODOTTSX_V8_PUBLIC_TARGET
      if (publication_address_proof != nullptr) *publication_address_proof = {};
#endif
      if (record->native_destroyed.load(std::memory_order_acquire) ||
          !record->engine_object_host_binding_active.load(std::memory_order_acquire)) {
        (void)rollback_failed_allocation_on_owner_thread(record);
        return nullptr;
      }
      const uint32_t observed = engine_object_host->query_binding_state(
          engine_object_host_session, engine_object, record, &state);
      node_state_query_count += 1;
      if (observed != GODOTTSX_OBJECT_HOST_OK ||
          state.object_id != uint64_t(record->opaque.object_id) ||
          (state.flags & (GODOTTSX_OBJECT_BINDING_NODE |
              GODOTTSX_OBJECT_BINDING_REFCOUNTED)) != GODOTTSX_OBJECT_BINDING_NODE) {
        node_state_query_failure_count += 1;
        (void)rollback_failed_allocation_on_owner_thread(record);
        return nullptr;
      }
      record->engine_object_host_binding_flags = state.flags;
      record->node_attached =
          (state.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) != 0;
    }
  }
#endif
  // Do not rewrite callback-visible ownership after attach can publish notices.
  record->direct_ref_retained =
      record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT;
  if (record->direct_ref_retained) {
    direct_ref_retain_count += 1;
    const bool external_reference = state.reference_count > 1;
    uint64_t initial = 0;
    (void)record->ref_transition_published.compare_exchange_strong(
        initial, external_reference ? REF_TRANSITION_STATE_MASK : 0,
        std::memory_order_acq_rel, std::memory_order_acquire);
    record->ref_external_reference = external_reference;
  }
  if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      record->node_compatible
#if GODOTTSX_NATIVE_CALL_SPEED
      && !strong_non_ref_wrapper_policy
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
      // A newborn whose ancestry was deferred already has an observation
      // entry and pin. The first successful journal handoff enrolls survivors.
      && !(ancestry_deferred && record->node_state_journal_pinned)
#endif
      ) {
    link_js_owned_node_record(record);
  }
  direct_native_record_count += 1;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  populate_publication_proof();
#endif
  if (!publish_engine_identity_record(record
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
          , publication_address_proof
#endif
          )) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    if (publication_address_proof != nullptr) *publication_address_proof = {};
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    if (ancestry_deferred) cancel_js_owned_node_state_journal(record);
#endif
    (void)rollback_failed_allocation_on_owner_thread(record);
    return nullptr;
  }
  return record;
}

bool V8TypedObjectArena::abort_constructed_object(
    Object *object,
    V8TypedObjectRecord *expected_or_null) {
  return object != nullptr && abort_constructed_object(
      reinterpret_cast<GodotTSXEngineObjectV1>(object->_owner),
      expected_or_null);
}

bool V8TypedObjectArena::abort_constructed_object(
    GodotTSXEngineObjectV1 object,
    V8TypedObjectRecord *expected_or_null) {
  if (!is_owner_thread() || disposed || object == nullptr ||
      engine_object_host == nullptr || engine_object_host_session == nullptr) {
    return false;
  }
  const uint32_t result = engine_object_host->abort_constructed(
      engine_object_host_session,
      object,
      expected_or_null);
  if (result != GODOTTSX_OBJECT_HOST_OK) return false;
  if (expected_or_null != nullptr) {
#if GODOTTSX_NATIVE_CALL_SPEED
    expected_or_null->mt_verified_unbind_token = 0;
#endif
    expected_or_null->engine_object_host_binding_active.store(
        false,
        std::memory_order_release);
    erase_engine_identity_record(expected_or_null);
  }
  return true;
}

V8TypedConstructorData *V8TypedObjectArena::find_constructor_data(uint32_t class_id) const {
#if GODOTTSX_NATIVE_CALL_SPEED
  const size_t fast_slot = map_fast_class_cache_slot(class_id);
  if (fast_slot < fast_constructor_data.size() &&
      fast_constructor_data[fast_slot] != nullptr) {
    return fast_constructor_data[fast_slot];
  }
#endif
  for (const std::unique_ptr<V8TypedConstructorData> &data : constructor_data) {
    if (data != nullptr && data->class_id == class_id) return data.get();
  }
  return nullptr;
}

V8DirectTypedMethodData *V8TypedObjectArena::get_direct_method_data(
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedDirectObjectMethodThunk direct_required_object_thunk,
    GodotTSXTypedDirectObjectMethodThunk direct_destructive_thunk,
    GodotTSXTypedDisposalMode disposal_mode,
    int required_argument_count,
    int argument_count,
    bool is_vararg,
    const GodotTSXNativeMethodSpec *native_spec,
    bool container_transaction) {
#if GODOTTSX_NATIVE_CALL_SPEED
  if (native_spec != nullptr && !v8_native_method_metadata_matches(
          *native_spec, declaring_class_id, method_id, required_argument_count,
          argument_count, is_vararg, disposal_mode, container_transaction)) return nullptr;
#endif
  for (const std::unique_ptr<V8DirectTypedMethodData> &record : direct_method_data) {
    if (record->declaring_class_id == declaring_class_id &&
        record->method_id == method_id &&
        record->direct_required_object_thunk == direct_required_object_thunk &&
        record->direct_destructive_thunk == direct_destructive_thunk &&
        record->disposal_mode == disposal_mode &&
        record->required_argument_count == required_argument_count &&
        record->argument_count == argument_count &&
        record->is_vararg == is_vararg && record->container_transaction == container_transaction &&
        (record->native_plan == nullptr ? native_spec == nullptr : record->native_plan->spec == native_spec)) return record.get();
  }
  std::unique_ptr<V8DirectTypedMethodData> data(new V8DirectTypedMethodData);
  data->declaring_class_id = declaring_class_id;
  data->method_id = method_id;
  data->thunk = registry == nullptr || native_spec != nullptr
      ? nullptr
      : registry->resolve_typed_method_thunk(
          declaring_class_id,
          method_id,
           declaring_class_id,
           disposal_mode);
  if (native_spec != nullptr) {
    data->native_plan = registry == nullptr ? nullptr : registry->resolve_native_method_plan(
        declaring_class_id, method_id, declaring_class_id);
    if (data->native_plan == nullptr || data->native_plan->spec != native_spec) return nullptr;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    const GodotTSXNativeSignaturePlan *const signature = native_spec->signature;
    // add_child/remove_child leave the receiver's own attachment unchanged.
    // The first required Node argument is the only object whose parent/tree
    // state is changed. Keep this as a registration-time fact so the hot
    // callback does not infer semantics from a nullable plan pointer.
    data->node_argument_post_call_state_projection =
        declaring_class_id == JSB_CLASS_NODE &&
        (method_id == 3003u || method_id == 3004u) &&
        required_argument_count == 1 && signature != nullptr &&
        signature->argument_count >= 1 && signature->arguments != nullptr &&
        signature->arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT &&
        signature->arguments[0].class_id == JSB_CLASS_NODE;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_ENABLE_TEST_PROBES
    if (declaring_class_id == JSB_CLASS_NODE &&
        (method_id == 3003u || method_id == 3004u)) {
      if (data->node_argument_post_call_state_projection) {
        public_native_node_state_projection_registration_count += 1;
      } else {
        public_native_node_state_projection_registration_reject_count += 1;
      }
    }
#endif
#endif
  }
  data->direct_required_object_thunk = direct_required_object_thunk;
  data->direct_destructive_thunk = direct_destructive_thunk;
  data->disposal_mode = disposal_mode;
  data->packed_array_signature = registry == nullptr
      ? 0
      : registry->typed_method_packed_array_signature(declaring_class_id, method_id);
  data->required_argument_count = required_argument_count;
  data->argument_count = argument_count;
  data->is_vararg = is_vararg;
  data->container_transaction = container_transaction;
  V8DirectTypedMethodData *raw = data.get();
  direct_method_data.push_back(std::move(data));
  return raw;
}

V8DirectTypedMethodDispatchData *V8TypedObjectArena::get_direct_method_dispatch_data(
    uint32_t class_id,
    const char *js_name) {
  const std::string key = js_name == nullptr ? std::string() : std::string(js_name);
  for (const std::unique_ptr<V8DirectTypedMethodDispatchData> &record : direct_method_dispatch_data) {
    if (record->class_id == class_id && record->js_name == key) return record.get();
  }
  std::unique_ptr<V8DirectTypedMethodDispatchData> data(new V8DirectTypedMethodDispatchData);
  data->class_id = class_id;
  data->js_name = key;
  data->callback_key = callback_name_key(class_id, key);
  V8DirectTypedMethodDispatchData *raw = data.get();
  direct_method_dispatch_data.push_back(std::move(data));
  return raw;
}

bool V8TypedObjectArena::add_direct_method_candidate(
    V8DirectTypedMethodDispatchData *dispatch,
    V8DirectTypedMethodData *method) {
  if (dispatch == nullptr || method == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Only immutable generated classes qualify for the fixed native callback.
  // A mutable parent-map fallback cannot establish a call-lifetime invariant.
  if (method->native_plan != nullptr && generated_godot_typed_class_compatibility(
          dispatch->class_id, method->declaring_class_id) != 1) return false;
#endif
  if (dispatch->method == nullptr) {
    dispatch->method = method;
    return true;
  }
  // 生成器已为公开名字消歧。重复注册只能幂等，不允许暗中覆盖既有计划。
  const V8DirectTypedMethodData *candidate = dispatch->method;
  return candidate->declaring_class_id == method->declaring_class_id &&
      candidate->method_id == method->method_id &&
      candidate->thunk == method->thunk &&
      candidate->native_plan == method->native_plan &&
      candidate->direct_required_object_thunk == method->direct_required_object_thunk &&
      candidate->direct_destructive_thunk == method->direct_destructive_thunk &&
      candidate->disposal_mode == method->disposal_mode &&
      candidate->packed_array_signature == method->packed_array_signature &&
      candidate->required_argument_count == method->required_argument_count &&
      candidate->argument_count == method->argument_count &&
      candidate->is_vararg == method->is_vararg &&
      candidate->container_transaction == method->container_transaction;
}

V8DirectTypedPropertyData *V8TypedObjectArena::get_direct_property_data(
    uint32_t class_id,
    uint32_t property_id,
    GodotTSXTypedScalarKind scalar_kind,
    GodotTSXTypedScalarPropertyGetter scalar_getter,
    GodotTSXTypedScalarPropertySetter scalar_setter,
    GodotTSXTypedFlatValueKind flat_value_kind,
    GodotTSXTypedFlatPropertyGetter flat_getter,
    GodotTSXTypedFlatPropertySetter flat_setter,
    GodotTSXTypedNativeVariantPropertyGetter native_variant_getter,
    GodotTSXTypedNativeVariantPropertySetter native_variant_setter) {
  for (const std::unique_ptr<V8DirectTypedPropertyData> &record : direct_property_data) {
    if (record->class_id == class_id && record->property_id == property_id) {
      return record->scalar_kind == scalar_kind &&
              record->scalar_getter == scalar_getter &&
              record->scalar_setter == scalar_setter &&
              record->flat_value_kind == flat_value_kind &&
              record->flat_getter == flat_getter &&
              record->flat_setter == flat_setter &&
              record->native_variant_getter == native_variant_getter &&
              record->native_variant_setter == native_variant_setter
          ? record.get()
          : nullptr;
    }
  }
  if (registry == nullptr) return nullptr;
  GodotTSXTypedPropertyThunk getter_thunk = nullptr;
  GodotTSXTypedPropertyThunk setter_thunk = nullptr;
  uint32_t declaring_class_id = 0;
  GodotTSXPackedArrayKind packed_array_kind = GodotTSXPackedArrayKind::NONE;
  if (!registry->resolve_typed_property_binding(
          class_id,
          property_id,
          getter_thunk,
          setter_thunk,
          declaring_class_id,
          packed_array_kind)) {
    return nullptr;
  }
  std::unique_ptr<V8DirectTypedPropertyData> data(new V8DirectTypedPropertyData);
  data->class_id = class_id;
  data->declaring_class_id = declaring_class_id;
  data->property_id = property_id;
  data->getter_thunk = getter_thunk;
  data->setter_thunk = setter_thunk;
  data->packed_array_kind = packed_array_kind;
  data->scalar_kind = scalar_kind;
  data->scalar_getter = scalar_getter;
  data->scalar_setter = scalar_setter;
  data->flat_value_kind = flat_value_kind;
  data->flat_getter = flat_getter;
  data->flat_setter = flat_setter;
  data->native_variant_getter = native_variant_getter;
  data->native_variant_setter = native_variant_setter;
  V8DirectTypedPropertyData *raw = data.get();
  direct_property_data.push_back(std::move(data));
  return raw;
}

V8DirectTypedPropertyDispatchData *V8TypedObjectArena::get_direct_property_dispatch_data(
    uint32_t class_id,
    const char *js_name) {
  const std::string key = js_name == nullptr ? std::string() : std::string(js_name);
  for (const std::unique_ptr<V8DirectTypedPropertyDispatchData> &record : direct_property_dispatch_data) {
    if (record->class_id == class_id && record->js_name == key) return record.get();
  }
  std::unique_ptr<V8DirectTypedPropertyDispatchData> data(new V8DirectTypedPropertyDispatchData);
  data->class_id = class_id;
  data->js_name = key;
  data->callback_key = callback_name_key(class_id, key);
  V8DirectTypedPropertyDispatchData *raw = data.get();
  direct_property_dispatch_data.push_back(std::move(data));
  return raw;
}

void V8TypedObjectArena::add_direct_property_candidate(
    V8DirectTypedPropertyDispatchData *dispatch,
    V8DirectTypedPropertyData *property) {
  if (dispatch == nullptr || property == nullptr) return;
  for (const V8DirectTypedPropertyData *candidate : dispatch->properties) {
    if (candidate->class_id == property->class_id &&
        candidate->property_id == property->property_id) return;
  }
  dispatch->properties.push_back(property);
}

V8DirectTypedSignalData *V8TypedObjectArena::get_direct_signal_data(uint32_t signal_id) {
  for (const std::unique_ptr<V8DirectTypedSignalData> &record : direct_signal_data) {
    if (record->signal_id == signal_id) return record.get();
  }
  std::unique_ptr<V8DirectTypedSignalData> data(new V8DirectTypedSignalData);
  data->signal_id = signal_id;
  data->callback_key = signal_id;
  V8DirectTypedSignalData *raw = data.get();
  direct_signal_data.push_back(std::move(data));
  return raw;
}

bool V8TypedObjectArena::make_signal_connection_lookup_key(
    V8TypedObjectRecord *record,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    V8DirectSignalConnectionLookupKey &out_key) const {
  out_key = V8DirectSignalConnectionLookupKey();
  if (record == nullptr || callback_value.IsEmpty() || !owns_record(record)) {
    return false;
  }
  out_key.record = record;
  out_key.runtime_id = record->opaque.runtime_id;
  out_key.generation = record->opaque.generation;
  out_key.object_id = record->opaque.object_id;
  out_key.class_id = record->opaque.class_id;
  out_key.signal_id = signal_id;
  out_key.function_callback = callback_value->IsFunction();
  if (out_key.function_callback) {
    if (identity_token == 0) return false;
    out_key.identity_token = identity_token;
    return true;
  }
  if (!callback_value->IsString()) return false;
  v8::String::Utf8Value callback_id(isolate, callback_value);
  if (*callback_id == nullptr) return false;
  out_key.callback_id.assign(*callback_id, size_t(callback_id.length()));
  return true;
}

bool V8TypedObjectArena::has_signal_connections_for_record(
    const V8TypedObjectRecord *record) const {
  return record != nullptr && record->has_signal_connections;
}

void V8TypedObjectArena::resume_deferred_gc_release_after_signal_connections_drained(
    V8TypedObjectRecord *record) {
  if (!is_owner_thread() || disposed || record == nullptr ||
      !owns_record(record) || !record->active ||
      record->finalization_complete || !record->awaiting_gc_release ||
      !record->js_object.IsEmpty() ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      has_signal_connections_for_record(record)) {
    return;
  }
  if (record->queued_for_gc_release.load(std::memory_order_acquire)) return;
  if (release_record_on_owner_thread(record, true)) {
    gc_release_count += 1;
  } else {
    enqueue_gc_release(record);
  }
}

bool V8TypedObjectArena::signal_connection_cache_hit(
    V8TypedObjectRecord *record,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token) const {
  V8DirectSignalConnectionLookupKey key;
  if (!make_signal_connection_lookup_key(
          record,
          signal_id,
          callback_value,
          identity_token,
          key)) {
    return false;
  }
  return signal_connection_cache.find(key) != signal_connection_cache.end();
}

bool V8TypedObjectArena::find_signal_connection_identity(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    std::shared_ptr<V8DirectSignalCallableOwner> &out_callable_owner) const {
  out_callable_owner.reset();
  V8TypedObjectRecord *record = receiver_token.candidate;
  if (receiver_token.arena != this || record == nullptr ||
      callback_value.IsEmpty() || !callback_value->IsFunction() ||
      identity_token == 0 || !owns_record(record) ||
      record->opaque.runtime_id != receiver_token.runtime_epoch ||
      record->opaque.generation != receiver_token.generation) {
    return false;
  }
  V8DirectSignalConnectionLookupKey key;
  if (!make_signal_connection_lookup_key(
          record,
          signal_id,
          callback_value,
          identity_token,
          key)) {
    return false;
  }
  const auto cached = signal_connection_cache.find(key);
  if (cached == signal_connection_cache.end() || cached->second == nullptr ||
      cached->second->registry != registry ||
      cached->second->callable_owner == nullptr) {
    return false;
  }
  out_callable_owner = cached->second->callable_owner;
  return true;
}

std::shared_ptr<V8DirectSignalCallableOwner>
V8TypedObjectArena::create_signal_callable_owner(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    uint32_t signal_id,
    uint64_t identity_token) const {
  V8TypedObjectRecord *record = receiver_token.candidate;
  if (receiver_token.arena != this || record == nullptr ||
      identity_token == 0 || signal_release_queue == nullptr ||
      !owns_record(record) ||
      record->opaque.runtime_id != receiver_token.runtime_epoch ||
      record->opaque.generation != receiver_token.generation) {
    return nullptr;
  }
  return std::make_shared<V8DirectSignalCallableOwner>(
      signal_release_queue,
      receiver_token.runtime_epoch,
      receiver_token.generation,
      record->opaque.object_id,
      record->opaque.class_id,
      signal_id,
      identity_token);
}

void V8TypedObjectArena::remember_signal_connection(
    V8TypedObjectRecord *record,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    const std::shared_ptr<V8DirectSignalCallableOwner> &callable_owner,
    uint32_t native_signal_id) {
  V8DirectSignalConnectionLookupKey key;
  if (!make_signal_connection_lookup_key(
          record,
          signal_id,
          callback_value,
          identity_token,
          key) ||
      signal_connection_cache.find(key) != signal_connection_cache.end()) {
    return;
  }
  if (callback_value->IsFunction() &&
      (callable_owner == nullptr ||
       callable_owner->runtime_id() != record->opaque.runtime_id ||
       callable_owner->record_generation() != record->opaque.generation ||
       callable_owner->object_id() != record->opaque.object_id ||
       callable_owner->class_id() != record->opaque.class_id ||
       callable_owner->signal_id() != signal_id ||
       callable_owner->identity_token() != identity_token)) {
    return;
  }
  std::unique_ptr<V8DirectSignalConnectionCacheEntry> entry(new V8DirectSignalConnectionCacheEntry);
  entry->lookup_key = key;
  entry->registry = registry;
  entry->record = record;
  entry->runtime_id = record->opaque.runtime_id;
  entry->generation = record->opaque.generation;
  entry->object_id = record->opaque.object_id;
  entry->class_id = record->opaque.class_id;
  entry->signal_id = signal_id;
  entry->native_signal_id = native_signal_id == 0 ? signal_id : native_signal_id;
  entry->identity_token = identity_token;
  entry->callable_owner = callable_owner;
  if (callback_value->IsFunction()) {
    if (identity_token == 0) return;
    entry->callback_function.Reset(isolate, callback_value.As<v8::Function>());
  }
  V8DirectSignalConnectionCacheEntry *raw_entry = entry.get();
  const auto inserted = signal_connection_cache.emplace(key, std::move(entry));
  if (!inserted.second) return;
  signal_connection_cache_by_record[record].insert(raw_entry);
  record->has_signal_connections = true;
  if (callable_owner != nullptr) {
    signal_connection_cache_by_owner[callable_owner.get()] = raw_entry;
  }
  signal_connection_cache_insert_count += 1;
  signal_connection_cache_peak_count = std::max<uint64_t>(
      signal_connection_cache_peak_count,
      uint64_t(signal_connection_cache.size()));
}

void V8TypedObjectArena::forget_signal_connection(
    V8TypedObjectRecord *record,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token) {
  V8DirectSignalConnectionLookupKey key;
  if (!make_signal_connection_lookup_key(
          record,
          signal_id,
          callback_value,
          identity_token,
          key)) {
    return;
  }
  const auto cached = signal_connection_cache.find(key);
  if (cached != signal_connection_cache.end()) {
    erase_signal_connection_entry(cached->second.get());
    resume_deferred_gc_release_after_signal_connections_drained(record);
  }
}

GodotTSXTypedCallResult V8TypedObjectArena::call_signal_lifecycle_operation(
    V8DirectSignalConnectionCacheEntry *entry,
    V8DirectSignalLifecycleOperation operation,
    bool *out_connected) {
  if (out_connected != nullptr) *out_connected = false;
  const auto fail = [](GodotTSXTypedError error,
                       const String &message) -> GodotTSXTypedCallResult {
    GodotTSXTypedCallResult result;
    result.error = error;
    result.message = message;
    return result;
  };
  if (entry == nullptr || entry->record == nullptr) {
    return fail(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        "Typed signal lifecycle cache entry has no live receiver.");
  }
  V8TypedObjectRecord *record = entry->record;
  if (!owns_record(record) || !record->active ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.native_ptr == nullptr) {
    return fail(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        "Typed signal lifecycle receiver was disposed.");
  }
  if (entry->registry != registry ||
      entry->runtime_id != arena_runtime_id ||
      entry->runtime_id != record->opaque.runtime_id ||
      entry->generation != record->opaque.generation ||
      entry->object_id != record->opaque.object_id ||
      entry->class_id != record->opaque.class_id ||
      entry->signal_id == 0 || entry->native_signal_id == 0 ||
      signal_lifecycle_hook == nullptr) {
    return fail(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "Typed signal lifecycle metadata or hook is unavailable.");
  }

  V8DirectSignalLifecycleRequest request;
  request.registry = entry->registry;
  request.record = record;
  request.runtime_id = entry->runtime_id;
  request.generation = entry->generation;
  request.object_id = entry->object_id;
  request.class_id = entry->class_id;
  request.signal_id = entry->native_signal_id;
  request.identity_token = entry->identity_token;
  request.callback_id = entry->lookup_key.callback_id;
  request.callable_owner = entry->callable_owner;
  if (entry->lookup_key.function_callback) {
    if (isolate == nullptr || entry->callback_function.IsEmpty() ||
        entry->identity_token == 0 || entry->callable_owner == nullptr) {
      return fail(
          GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle function callback is unavailable.");
    }
    request.callback_function = entry->callback_function.Get(isolate);
    if (request.callback_function.IsEmpty()) {
      return fail(
          GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle function callback became empty.");
    }
  } else if (request.callback_id.empty()) {
    return fail(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "Typed signal lifecycle callback id is empty.");
  }
  GodotTSXTypedCallResult result = signal_lifecycle_hook(
      signal_lifecycle_user_data,
      operation,
      request);
  if (operation == V8DirectSignalLifecycleOperation::QUERY_CONNECTED &&
      result.error == GodotTSXTypedError::OK) {
    if (result.value.kind != GodotTSXTypedReturnKind::BOOL ||
        result.value.typed.kind != GodotTSXTypedValueKind::BOOL) {
      return fail(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Typed signal lifecycle query returned a non-boolean value.");
    }
    if (out_connected != nullptr) {
      *out_connected = result.value.typed.bool_value;
    }
  }
  return result;
}

bool V8TypedObjectArena::restore_signal_connection(
    V8DirectSignalConnectionCacheEntry *entry,
    GodotTSXTypedCallResult &out_error) {
  bool connected = false;
  const GodotTSXTypedCallResult initial_query = call_signal_lifecycle_operation(
      entry,
      V8DirectSignalLifecycleOperation::QUERY_CONNECTED,
      &connected);
  if (initial_query.error == GodotTSXTypedError::OK && connected) return true;

  const GodotTSXTypedCallResult connect_result = call_signal_lifecycle_operation(
      entry,
      V8DirectSignalLifecycleOperation::CONNECT);
  bool connected_after = false;
  const GodotTSXTypedCallResult verify_result = call_signal_lifecycle_operation(
      entry,
      V8DirectSignalLifecycleOperation::QUERY_CONNECTED,
      &connected_after);
  if (connect_result.error == GodotTSXTypedError::OK &&
      verify_result.error == GodotTSXTypedError::OK && connected_after) {
    return true;
  }

  out_error.error = connect_result.error != GodotTSXTypedError::OK
      ? connect_result.error
      : (verify_result.error != GodotTSXTypedError::OK
            ? verify_result.error
            : GodotTSXTypedError::JSB_TYPE_MISMATCH);
  out_error.message = "Typed signal rollback failed";
  if (initial_query.error != GodotTSXTypedError::OK) {
    out_error.message += "; initial_query=" + (
        initial_query.message.is_empty()
            ? GodotTSXTypedHandleStore::error_message(initial_query.error)
            : initial_query.message);
  }
  if (connect_result.error != GodotTSXTypedError::OK) {
    out_error.message += "; connect=" + (
        connect_result.message.is_empty()
            ? GodotTSXTypedHandleStore::error_message(connect_result.error)
            : connect_result.message);
  }
  out_error.message += "; verify=" + (
      verify_result.message.is_empty()
          ? GodotTSXTypedHandleStore::error_message(verify_result.error)
          : verify_result.message);
  return false;
}

bool V8TypedObjectArena::rollback_signal_disconnect_transaction(
    const SignalDisconnectTransaction &transaction,
    const GodotTSXTypedCallResult &primary_error) {
  if (transaction.connected_before.empty()) {
    set_signal_lifecycle_failure(primary_error, {});
    return true;
  }
  if (!transaction.connected_before.empty() &&
      (isolate == nullptr || runtime_context.IsEmpty())) {
    GodotTSXTypedCallResult rollback_error;
    rollback_error.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    rollback_error.message = "Typed signal rollback context is unavailable.";
    set_signal_lifecycle_failure(primary_error, {rollback_error});
    return false;
  }
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  v8::Context::Scope context_scope(runtime_context.Get(isolate));
  std::vector<GodotTSXTypedCallResult> rollback_errors;
  rollback_errors.reserve(transaction.connected_before.size());
  for (V8DirectSignalConnectionCacheEntry *entry :
       transaction.connected_before) {
    GodotTSXTypedCallResult rollback_error;
    if (!restore_signal_connection(entry, rollback_error)) {
      rollback_errors.push_back(rollback_error);
    }
  }
  set_signal_lifecycle_failure(primary_error, rollback_errors);
  return rollback_errors.empty();
}

bool V8TypedObjectArena::begin_signal_disconnect_transaction(
    const std::vector<V8DirectSignalConnectionCacheEntry *> &entries,
    SignalDisconnectTransaction &transaction) {
  clear_signal_lifecycle_failure();
  transaction.connected_before.clear();
  transaction.connected_before.reserve(entries.size());
  for (V8DirectSignalConnectionCacheEntry *entry : entries) {
    bool connected = false;
    const GodotTSXTypedCallResult query_result = call_signal_lifecycle_operation(
        entry,
        V8DirectSignalLifecycleOperation::QUERY_CONNECTED,
        &connected);
    if (query_result.error != GodotTSXTypedError::OK) {
      set_signal_lifecycle_failure(query_result, {});
      return false;
    }
    if (connected) transaction.connected_before.push_back(entry);
  }

  for (V8DirectSignalConnectionCacheEntry *entry :
       transaction.connected_before) {
    const GodotTSXTypedCallResult disconnect_result =
        call_signal_lifecycle_operation(
            entry,
            V8DirectSignalLifecycleOperation::DISCONNECT);
    bool connected_after = false;
    const GodotTSXTypedCallResult verify_result = call_signal_lifecycle_operation(
        entry,
        V8DirectSignalLifecycleOperation::QUERY_CONNECTED,
        &connected_after);
    if (disconnect_result.error != GodotTSXTypedError::OK ||
        verify_result.error != GodotTSXTypedError::OK || connected_after) {
      GodotTSXTypedCallResult primary_error =
          disconnect_result.error != GodotTSXTypedError::OK
          ? disconnect_result
          : verify_result;
      if (primary_error.error == GodotTSXTypedError::OK) {
        primary_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
        primary_error.message =
            "Typed signal disconnect returned without changing native state.";
      }
      rollback_signal_disconnect_transaction(transaction, primary_error);
      return false;
    }
  }
  return true;
}

bool V8TypedObjectArena::disconnect_signal_connections_for_record(
    V8TypedObjectRecord *record) {
  SignalDisconnectTransaction transaction;
  return begin_signal_disconnect_transaction_for_record(record, transaction);
}

bool V8TypedObjectArena::is_terminal_signal_connection_entry(
    const V8DirectSignalConnectionCacheEntry *entry) const {
  if (entry == nullptr || entry->record == nullptr ||
      !owns_record(entry->record)) {
    return false;
  }
  const V8TypedObjectRecord *record = entry->record;
  return record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.native_ptr == nullptr;
}

bool V8TypedObjectArena::begin_signal_disconnect_transaction_for_record(
    V8TypedObjectRecord *record,
    SignalDisconnectTransaction &transaction) {
  if (V8_LIKELY(record == nullptr || !record->has_signal_connections)) {
    transaction.connected_before.clear();
    return true;
  }
  return begin_signal_disconnect_transaction_for_record_cold(record, transaction);
}

_NO_INLINE_ bool V8TypedObjectArena::begin_signal_disconnect_transaction_for_record_cold(
    V8TypedObjectRecord *record,
    SignalDisconnectTransaction &transaction) {
  const auto record_entries = signal_connection_cache_by_record.find(record);
  if (record_entries == signal_connection_cache_by_record.end()) {
    transaction.connected_before.clear();
    return true;
  }
  if (!record_entries->second.empty() &&
      is_terminal_signal_connection_entry(*record_entries->second.begin())) {
    clear_signal_lifecycle_failure();
    clear_signal_connection_cache_for_record(record);
    transaction.connected_before.clear();
    return true;
  }
  if (isolate == nullptr || runtime_context.IsEmpty()) {
    GodotTSXTypedCallResult failure;
    failure.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    failure.message = "Typed signal lifecycle context is unavailable.";
    set_signal_lifecycle_failure(failure, {});
    return false;
  }
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  const v8::Local<v8::Context> context = runtime_context.Get(isolate);
  v8::Context::Scope context_scope(context);
  const std::vector<V8DirectSignalConnectionCacheEntry *> entries(
      record_entries->second.begin(),
      record_entries->second.end());
  return begin_signal_disconnect_transaction(entries, transaction);
}

bool V8TypedObjectArena::disconnect_all_signal_connections() {
  if (signal_connection_cache.empty()) return true;
  std::vector<V8DirectSignalConnectionCacheEntry *> entries;
  std::vector<V8DirectSignalConnectionCacheEntry *> terminal_entries;
  entries.reserve(signal_connection_cache.size());
  terminal_entries.reserve(signal_connection_cache.size());
  for (const auto &cached : signal_connection_cache) {
    if (cached.second == nullptr) continue;
    V8DirectSignalConnectionCacheEntry *entry = cached.second.get();
    if (is_terminal_signal_connection_entry(entry)) {
      terminal_entries.push_back(entry);
    } else {
      entries.push_back(entry);
    }
  }
  for (V8DirectSignalConnectionCacheEntry *entry : terminal_entries) {
    erase_signal_connection_entry(entry);
  }
  if (entries.empty()) {
    clear_signal_lifecycle_failure();
    return true;
  }
  if (isolate == nullptr || runtime_context.IsEmpty()) return false;

  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  const v8::Local<v8::Context> context = runtime_context.Get(isolate);
  v8::Context::Scope context_scope(context);
  SignalDisconnectTransaction transaction;
  if (!begin_signal_disconnect_transaction(entries, transaction)) return false;
  for (V8DirectSignalConnectionCacheEntry *entry : entries) {
    erase_signal_connection_entry(entry);
  }
  return true;
}

void V8TypedObjectArena::erase_signal_connection_entry(
    V8DirectSignalConnectionCacheEntry *entry) {
  if (entry == nullptr) return;
  const V8DirectSignalConnectionLookupKey key = entry->lookup_key;
  if (entry->callable_owner != nullptr) {
    const auto owner_entry =
        signal_connection_cache_by_owner.find(entry->callable_owner.get());
    if (owner_entry != signal_connection_cache_by_owner.end() &&
        owner_entry->second == entry) {
      signal_connection_cache_by_owner.erase(owner_entry);
    }
  }
  const auto record_entries = signal_connection_cache_by_record.find(entry->record);
  if (record_entries != signal_connection_cache_by_record.end()) {
    record_entries->second.erase(entry);
    if (record_entries->second.empty()) {
      entry->record->has_signal_connections = false;
      signal_connection_cache_by_record.erase(record_entries);
    }
  }
  entry->callback_function.Reset();
  entry->callable_owner.reset();
  signal_connection_cache.erase(key);
  signal_connection_cache_erase_count += 1;
}

void V8TypedObjectArena::clear_signal_connection_cache_for_record(
    V8TypedObjectRecord *record) {
  if (V8_LIKELY(record == nullptr || !record->has_signal_connections)) return;
  clear_signal_connection_cache_for_record_cold(record);
}

_NO_INLINE_ void V8TypedObjectArena::clear_signal_connection_cache_for_record_cold(
    V8TypedObjectRecord *record) {
  const auto record_entries = signal_connection_cache_by_record.find(record);
  if (record_entries == signal_connection_cache_by_record.end()) return;
  const std::vector<V8DirectSignalConnectionCacheEntry *> entries(
      record_entries->second.begin(),
      record_entries->second.end());
  for (V8DirectSignalConnectionCacheEntry *entry : entries) {
    erase_signal_connection_entry(entry);
  }
}

void V8TypedObjectArena::clear_signal_connection_cache() {
  for (auto &record_entries : signal_connection_cache_by_record) {
    if (record_entries.first != nullptr) {
      record_entries.first->has_signal_connections = false;
    }
  }
  for (auto &cached : signal_connection_cache) {
    if (cached.second != nullptr) {
      cached.second->callback_function.Reset();
      cached.second->callable_owner.reset();
      signal_connection_cache_erase_count += 1;
    }
  }
  signal_connection_cache_by_owner.clear();
  signal_connection_cache_by_record.clear();
  signal_connection_cache.clear();
}

void V8TypedObjectArena::reset_record_for_free_list(
    V8TypedObjectRecord *record,
    uint32_t generation) {
  if (record == nullptr) return;
  // This function is called only by the owner thread after all V8 handles have
  // already been Reset() and after Host detach/identity revocation.  It does
  // not touch Global handles or call into V8/Host; it establishes the POD and
  // queue invariant consumed by allocate_in_valid_context().
  record->opaque.arena = nullptr;
  record->opaque.registry = nullptr;
  record->opaque.runtime_id = 0;
  record->opaque.generation = generation;
  record->opaque.class_id = 0;
  record->opaque.object_handle = 0;
  record->opaque.object_id = ObjectID();
  record->opaque.native_ptr = nullptr;
  record->opaque.engine_object_ptr = nullptr;
  record->opaque.owner_record = record;
  record->opaque.owns_handle = false;
  record->opaque.owns_native_object = false;
  record->pending_gc_next.store(nullptr, std::memory_order_relaxed);
  record->pending_native_destroy_next.store(nullptr, std::memory_order_relaxed);
  record->queued_for_gc_release.store(false, std::memory_order_relaxed);
  record->queued_for_native_destroy.store(false, std::memory_order_relaxed);
  record->native_destroyed.store(false, std::memory_order_relaxed);
  record->native_free_identity_revoked.store(false, std::memory_order_relaxed);
#if GODOTTSX_NATIVE_CALL_SPEED
  record->invocation_lease_count.store(0, std::memory_order_relaxed);
  record->node_state_journal_previous = nullptr;
  record->node_state_journal_next = nullptr;
  record->node_state_journal_runtime_id = 0;
  record->node_state_journal_generation = 0;
  record->node_state_journal_last_flush_serial = 0;
  record->node_state_journal_queued = false;
  record->node_state_journal_pinned = false;
  record->receiver_turn_pin_previous = nullptr;
  record->receiver_turn_pin_next = nullptr;
  record->receiver_turn_pin_runtime_id = 0;
  record->receiver_turn_pin_generation = 0;
  record->receiver_turn_pin_queued = false;
  record->receiver_turn_seen_serial = 0;
  record->mt_verified_unbind_token = 0;
#endif
  record->engine_object_host_binding_active.store(
      false,
      std::memory_order_relaxed);
  record->engine_object_host_binding_flags = 0;
  record->engine_object_host_reference_count = 0;
  record->pending_ref_transition_next.store(
      nullptr,
      std::memory_order_relaxed);
  record->queued_for_ref_transition.store(false, std::memory_order_relaxed);
  record->ref_transition_published.store(0, std::memory_order_relaxed);
  record->ref_transition_consumed_count = 0;
  record->ref_external_reference = false;
  record->js_owned_node_previous = nullptr;
  record->js_owned_node_next = nullptr;
  record->js_owned_node_listed = false;
  record->node_attached = false;
  record->host_binding_runtime_id.store(0, std::memory_order_relaxed);
  record->host_binding_generation.store(0, std::memory_order_relaxed);
  record->direct_native_release_confirmed.store(
      false,
      std::memory_order_relaxed);
  record->host_object_key = 0;
  record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  record->js_created = false;
  record->node_compatible = false;
  record->has_signal_connections = false;
  record->direct_ref_retained = false;
  record->lazy_handle_bound = false;
  record->active = false;
  record->awaiting_gc_release = false;
  record->disposal_in_progress = false;
  record->finalization_complete = false;
  record->recycle_requested = false;
  record->hot_slot_bound.store(0u, std::memory_order_relaxed);
  record->active_object_call_pin_count = 0;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::encode_record_locator(
    const V8TypedObjectRecord *record, void *&out,
    const V8TypedCallbackAddressProof *address_proof) const {
  out = nullptr;
  if (!is_owner_thread() || record == nullptr) return false;
  if (address_proof != nullptr && address_proof->has(0)) {
    constexpr uintptr_t fast_maximum = UINT32_MAX >> kV8TypedReceiverTokenAlignmentShift;
    const uintptr_t fast_index = record->arena_slot_ordinal;
    if (fast_index > 0 && fast_index <= fast_maximum) {
      out = reinterpret_cast<void *>((uintptr_t(arena_runtime_id) << 32) |
          (fast_index << kV8TypedReceiverTokenAlignmentShift) | uintptr_t(2));
      return true;
    }
  }
  const uintptr_t address = reinterpret_cast<uintptr_t>(record);
  RecordAddressRange saved_range;
  const RecordAddressRange *qualified_range = nullptr;
  if (address_proof != nullptr && address_proof->has(0) &&
      address_proof->receiver_page != nullptr &&
      address >= address_proof->receiver_page_start &&
      address < address_proof->receiver_page_end) {
    saved_range = {address_proof->receiver_page_start,
        address_proof->receiver_page_end, kRecordsPerPage,
        static_cast<const RecordPageStorage *>(address_proof->receiver_page)};
    qualified_range = &saved_range;
  }
  if (qualified_range == nullptr) {
    const auto upper = std::upper_bound(record_address_ranges.begin(),
        record_address_ranges.end(), address,
        [](uintptr_t value, const RecordAddressRange &range) { return value < range.start; });
    if (upper == record_address_ranges.begin()) return false;
    qualified_range = &*(upper - 1);
  }
  const RecordAddressRange &range = *qualified_range;
  if (address < range.start || address >= range.end || range.page == nullptr ||
      range.page->owner != this || range.page->ordinal >= pages.size() ||
      pages[range.page->ordinal].page_storage() != range.page) return false;
  const uintptr_t delta = address - range.start;
  if (delta % sizeof(V8TypedObjectRecord) != 0 ||
      delta / sizeof(V8TypedObjectRecord) >= range.slot_count) return false;
  static_assert(sizeof(uintptr_t) == 8 && alignof(V8TypedObjectRecord) >= 8);
  constexpr uintptr_t maximum = UINT32_MAX >> kV8TypedReceiverTokenAlignmentShift;
  if (range.page->ordinal > (maximum - 1) / kRecordsPerPage) {
    // Preserve the original allocation domain: exceptionally large arenas
    // retain the raw aligned token and its full address-directory validation.
    out = const_cast<V8TypedObjectRecord *>(record);
    return true;
  }
  const uintptr_t index = range.page->ordinal * kRecordsPerPage +
      delta / sizeof(V8TypedObjectRecord) + 1;
  if (index > maximum) {
    out = const_cast<V8TypedObjectRecord *>(record);
    return true;
  }
  out = reinterpret_cast<void *>((uintptr_t(arena_runtime_id) << 32) |
      (index << kV8TypedReceiverTokenAlignmentShift) | uintptr_t(2));
  return true;
}
#endif
bool V8TypedObjectArena::allocate_page() {
#if GODOTTSX_NATIVE_CALL_SPEED
  RecordPage page(new (std::nothrow) RecordPageStorage(this, pages.size()));
#else
  RecordPage page(new (std::nothrow) V8TypedObjectRecord[kRecordsPerPage]);
#endif
  if (page == nullptr) return false;
  V8TypedObjectRecord *records = page.get();
  const uintptr_t start = reinterpret_cast<uintptr_t>(records);
  constexpr size_t byte_count = sizeof(V8TypedObjectRecord) * kRecordsPerPage;
  if (start == 0 || start > UINTPTR_MAX - byte_count) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  const RecordAddressRange range{start, start + byte_count, kRecordsPerPage, page.page_storage()};
#else
  const RecordAddressRange range{start, start + byte_count, kRecordsPerPage};
#endif
  try {
    pages.reserve(pages.size() + 1);
    record_address_ranges.reserve(record_address_ranges.size() + 1);
    free_list.reserve(free_list.size() + kRecordsPerPage);
  } catch (const std::bad_alloc &) {
    return false;
  }
  pages.push_back(std::move(page));
  const auto insertion = std::lower_bound(
      record_address_ranges.begin(),
      record_address_ranges.end(),
      range.start,
      [](const RecordAddressRange &existing, uintptr_t address) {
        return existing.start < address;
      });
  record_address_ranges.insert(insertion, range);
  const size_t base_ordinal = (pages.size() - 1) * kRecordsPerPage;
  for (size_t index = kRecordsPerPage; index > 0; index -= 1) {
    V8TypedObjectRecord &record = records[index - 1];
    record.opaque.generation = 1;
    record.opaque.owner_record = &record;
#if GODOTTSX_NATIVE_CALL_SPEED
    const size_t full_ordinal = base_ordinal + (index - 1) + 1;
    record.arena_slot_ordinal =
        full_ordinal <= UINT32_MAX ? uint32_t(full_ordinal) : 0;
#endif
    free_list.push_back(&record);
  }
  return true;
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool V8TypedObjectArena::prove_callback_record_address(
    const V8TypedObjectRecord *candidate,
    V8TypedCallbackAddressProof *address_proof,
    uint32_t proof_index) const {
  if (address_proof == nullptr || proof_index >= 32 || candidate == nullptr) return false;
  if (address_proof->has(proof_index)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    callback_address_reuse_count += 1;
#endif
    return true;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  callback_address_first_lookup_count += 1;
#endif
  const uintptr_t address = reinterpret_cast<uintptr_t>(candidate);
  const auto upper = std::upper_bound(record_address_ranges.begin(),
      record_address_ranges.end(), address,
      [](uintptr_t value, const RecordAddressRange &range) { return value < range.start; });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (address < range.start || address >= range.end) return false;
  const uintptr_t delta = address - range.start;
  if (delta % sizeof(V8TypedObjectRecord) != 0 ||
      delta / sizeof(V8TypedObjectRecord) >= range.slot_count) return false;
  if (proof_index == 0) {
    // Copy values, never a pointer into the vector that page growth can move.
    address_proof->receiver_page_start = range.start;
    address_proof->receiver_page_end = range.end;
    address_proof->receiver_page = range.page;
  }
  address_proof->mask |= uint32_t(1) << proof_index;
  return true;
}
#endif

bool V8TypedObjectArena::owns_record_address(const V8TypedObjectRecord *record) const {
  if (record == nullptr) return false;
  const uintptr_t candidate_address = reinterpret_cast<uintptr_t>(record);
  const auto upper = std::upper_bound(
      record_address_ranges.begin(),
      record_address_ranges.end(),
      candidate_address,
      [](uintptr_t address, const RecordAddressRange &range) {
        return address < range.start;
      });
  if (upper == record_address_ranges.begin()) return false;
  const RecordAddressRange &range = *(upper - 1);
  if (candidate_address < range.start || candidate_address >= range.end) return false;
  const uintptr_t delta = candidate_address - range.start;
  return delta % sizeof(V8TypedObjectRecord) == 0 &&
      delta / sizeof(V8TypedObjectRecord) < range.slot_count;
}

V8TypedObjectRecord *V8TypedObjectArena::find_native_identity_record(
    Object *object) const {
  return object == nullptr
      ? nullptr
      : lookup_engine_identity_record(
            reinterpret_cast<GodotTSXEngineObjectV1>(object->_owner));
}

V8TypedObjectRecord *V8TypedObjectArena::lookup_engine_identity_record(
    GodotTSXEngineObjectV1 object) const {
  if (!is_owner_thread() || disposed || object == nullptr ||
      !session_started || registry == nullptr) {
    return nullptr;
  }
  EngineIdentityEntry identity;
  {
    std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_lookup_count += 1;
#endif
    if (!engine_identity_records.lookup(
            reinterpret_cast<uintptr_t>(object), identity)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      identity_map_miss_count += 1;
#endif
      return nullptr;
    }
  }
  // 只有 owner 会回收 record；跨线程通知先同步失效并撤销索引，再排队清理。
  // entry 的快照不是 native pin，仍须验证本次 epoch/generation 和原安全条件。
  V8TypedObjectRecord *record = identity.record;
#if !GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_address_lookup_count += 1;
#endif
  const bool address_valid = record != nullptr && owns_record_address(record);
#else
  // Only publish_engine_identity_record writes entries, after membership is
  // proven; its page storage cannot be freed by a lookup or native-free notice.
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_known_address_count += 1;
#endif
  constexpr bool address_valid = true;
#endif
  if (record == nullptr || !address_valid || !record->active ||
      record->finalization_complete || record->disposal_in_progress ||
      identity.runtime_id != arena_runtime_id || identity.generation == 0 ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != identity.runtime_id ||
      record->opaque.generation != identity.generation ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(std::memory_order_acquire) ||
      record->opaque.engine_object_ptr != object ||
      record->host_object_key != reinterpret_cast<uintptr_t>(object)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_rejected_entry_count += 1;
#endif
    return nullptr;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_hit_count += 1;
#endif
  return record;
}

bool V8TypedObjectArena::publish_engine_identity_record(
    V8TypedObjectRecord *record
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) {
  if (!is_owner_thread() || disposed || !session_started || record == nullptr ||
      !(
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
          address_proof != nullptr
              ? prove_callback_record_address(record, address_proof, 0)
              :
#endif
                owns_record_address(record)) ||
      !record->active ||
      record->finalization_complete || record->disposal_in_progress ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != arena_runtime_id ||
      record->opaque.generation == 0 || record->opaque.engine_object_ptr == nullptr ||
      record->host_object_key != reinterpret_cast<uintptr_t>(
          record->opaque.engine_object_ptr)) {
    return false;
  }
  const EngineIdentityEntry identity{
      record, record->opaque.runtime_id, record->opaque.generation};
  std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
  // 与 native-free 的同步 tombstone/erase 对齐，不能在其回调后重发旧身份。
  if (record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(std::memory_order_acquire)) {
    return false;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (fail_next_identity_map_publication) {
    fail_next_identity_map_publication = false;
    last_identity_map_publication_failure_object_id = uint64_t(record->opaque.object_id);
    identity_map_publication_failure_count += 1;
    return false;
  }
#endif
#if GODOTTSX_NATIVE_CALL_SPEED
  struct PublicationContext {
    const V8TypedObjectArena *arena;
    uintptr_t object_key;
  } publication_context{this, record->host_object_key};
  const EngineIdentityMap::PutResult publication = engine_identity_records.publish_if(
      record->host_object_key, identity,
      [](const EngineIdentityEntry &previous, void *context) noexcept {
        const auto &publication = *static_cast<const PublicationContext *>(context);
        V8TypedObjectRecord *old_record = previous.record;
        return old_record != nullptr &&
            publication.arena->owns_record_address(old_record) &&
            old_record->opaque.runtime_id == previous.runtime_id &&
            old_record->opaque.generation == previous.generation &&
            old_record->host_object_key == publication.object_key &&
            old_record->native_destroyed.load(std::memory_order_acquire);
      }, &publication_context);
  if (publication == EngineIdentityMap::PutResult::FAILED) {
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_publication_failure_count += 1;
#endif
    return false;
  }
  if (publication == EngineIdentityMap::PutResult::UNCHANGED) return true;
#if GODOTTSX_ENABLE_TEST_PROBES
  if (publication == EngineIdentityMap::PutResult::UPDATED) {
    identity_map_publish_count += 1;
    identity_map_replaced_tombstone_count += 1;
    return true;
  }
#else
  if (publication == EngineIdentityMap::PutResult::UPDATED) return true;
#endif
#else
  EngineIdentityEntry previous;
  if (engine_identity_records.lookup(record->host_object_key, previous)) {
    if (previous.record == identity.record &&
        previous.runtime_id == identity.runtime_id &&
        previous.generation == identity.generation) return true;
    // Host 的受控 detach 会抑制 free 通知。若其析构重入中地址复用，
    // 只有已成功 ATTACH_CREATED 的新 record 能替换原本不可命中的旧 tuple。
    V8TypedObjectRecord *old_record = previous.record;
    if (old_record == nullptr || !owns_record_address(old_record) ||
        old_record->opaque.runtime_id != previous.runtime_id ||
        old_record->opaque.generation != previous.generation ||
        old_record->host_object_key != record->host_object_key ||
        !old_record->native_destroyed.load(std::memory_order_acquire)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      identity_map_publication_failure_count += 1;
#endif
      return false;
    }
    if (!engine_identity_records.replace_existing(record->host_object_key, identity)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      identity_map_publication_failure_count += 1;
#endif
      return false;
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_publish_count += 1;
    identity_map_replaced_tombstone_count += 1;
#endif
    return true;
  }
  if (engine_identity_records.insert_or_assign(
          record->host_object_key, identity) ==
      EngineIdentityMap::PutResult::FAILED) {
#if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_publication_failure_count += 1;
#endif
    return false;
  }
#endif
  identity_map_peak_count = std::max(
      identity_map_peak_count, uint64_t(engine_identity_records.size()));
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_publish_count += 1;
#endif
  return true;
}

bool V8TypedObjectArena::erase_engine_identity_record(
    V8TypedObjectRecord *record,
    uintptr_t object_key,
    uint32_t runtime_id,
    uint32_t generation,
    bool native_free) noexcept {
  if (record == nullptr || object_key == 0 || runtime_id == 0 || generation == 0) {
    return false;
  }
  std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_erase_attempt_count += 1;
#endif
  if (!engine_identity_records.erase_if_matches(
          object_key, record, runtime_id, generation)) {
    return false;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  identity_map_erase_count += 1;
  if (native_free) identity_map_native_free_erase_count += 1;
#else
  (void)native_free;
#endif
  return true;
}

void V8TypedObjectArena::erase_engine_identity_record(
    V8TypedObjectRecord *record) noexcept {
  if (record == nullptr) return;
  (void)erase_engine_identity_record(
      record,
      record->host_object_key,
      record->host_binding_runtime_id.load(std::memory_order_acquire),
      record->host_binding_generation.load(std::memory_order_acquire),
      false);
}

bool V8TypedObjectArena::engine_identity_map_empty() const {
  std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);
  return engine_identity_records.empty();
}

bool V8TypedObjectArena::rollback_failed_allocation_on_owner_thread(
    V8TypedObjectRecord *record) {
  if (record == nullptr || !owns_record_address(record)) return false;
  bool native_destroyed_during_rollback =
      record->native_destroyed.load(std::memory_order_acquire);
  const GodotTSXEngineObjectV1 engine_object =
      record->opaque.engine_object_ptr;
  bool identity_revoked = false;
  if (record->js_created && engine_object != nullptr &&
      !native_destroyed_during_rollback) {
    V8TypedObjectRecord *expected =
        record->engine_object_host_binding_active.load(
            std::memory_order_acquire)
        ? record
        : nullptr;
    if (!abort_constructed_object(engine_object, expected)) return false;
    if (record->direct_ref_retained) direct_ref_release_count += 1;
    native_destroy_count += 1;
    native_destroyed_during_rollback = true;
  } else {
    V8TypedObjectRecord *expected =
        record->engine_object_host_binding_active.load(
            std::memory_order_acquire)
        ? record
        : nullptr;
    if (record->direct_ref_retained && engine_object != nullptr) {
      bool released_object_destroyed = false;
      if (!release_retained_refcounted_through_host(
              engine_object,
              expected,
              released_object_destroyed,
              &identity_revoked)) {
        return false;
      }
      direct_ref_release_count += 1;
      if (released_object_destroyed) {
        native_destroy_count += 1;
        native_destroyed_during_rollback = true;
      }
    } else if (!detach_engine_object_host_binding(record, &identity_revoked)) {
      return false;
    }
  }
  const bool was_active = record->active;
  record->active = false;
  if (was_active && active_record_count > 0) active_record_count -= 1;
  if (!identity_revoked) {
    identity_revoked = erase_engine_identity_record(
        record,
        record->host_object_key,
        record->host_binding_runtime_id.load(std::memory_order_acquire),
        record->host_binding_generation.load(std::memory_order_acquire),
        false);
  }
  record->opaque.object_id = ObjectID();
  record->opaque.native_ptr = nullptr;
  record->opaque.engine_object_ptr = nullptr;
  record->direct_ref_retained = false;
  record->native_destroyed.store(true, std::memory_order_seq_cst);
  clear_published_receiver_token(record);
  record->js_object.Reset();
  v8_note_record_liveness_mutation_for(record);
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->opaque.owns_native_object = false;
  record->awaiting_gc_release = false;
  record->disposal_in_progress = false;
  record->finalization_complete = true;
  record->recycle_requested = true;
  try_recycle_record_on_owner_thread(record, identity_revoked);
  return native_destroyed_during_rollback;
}

bool V8TypedObjectArena::retire_externally_destroyed_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool address_already_owned,
    bool caller_has_handle_scope) {
  const auto reject = [&](size_t reason) {
#if GODOTTSX_ENABLE_TEST_PROBES
    if (reason < sizeof(external_destroy_fast_path_reject_counts) /
                    sizeof(external_destroy_fast_path_reject_counts[0])) {
      external_destroy_fast_path_reject_counts[reason] += 1;
    }
#else
    (void)reason;
#endif
    return false;
  };
  if ((!address_already_owned && (!is_owner_thread() || !owns_record_address(record))) ||
      disposed || record == nullptr || !record->active) {
    return reject(0);
  }
  if (!record->native_destroyed.load(std::memory_order_acquire)) {
    return reject(1);
  }
  if (!record->native_free_identity_revoked.load(std::memory_order_acquire)) {
    return reject(2);
  }
  if (record->engine_object_host_binding_active.load(
          std::memory_order_acquire)) {
    return reject(3);
  }
  if (record->has_signal_connections ||
      (!signal_connection_cache_by_record.empty() &&
       signal_connection_cache_by_record.find(record) !=
           signal_connection_cache_by_record.end())) {
    return reject(4);
  }
  if (record->opaque.owns_handle || record->direct_ref_retained) {
    return reject(5);
  }
  if (record->awaiting_gc_release || record->disposal_in_progress) {
    return reject(6);
  }
  if (record->queued_for_gc_release.load(std::memory_order_acquire) ||
      record->queued_for_ref_transition.load(std::memory_order_acquire)) {
    return reject(7);
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  if (record->invocation_lease_count.load(std::memory_order_acquire) != 0) {
    return reject(8);
  }
  // Native death makes every pending journal observation stale. Cancel it on
  // the owner thread without restoring a V8 root, because native_destroyed is
  // already true. This is the same invalidation performed by the general
  // release path, without re-querying Node ancestry.
  cancel_js_owned_node_state_journal(record);
  // A destroyed record can never satisfy receiver_turn_pin_valid(), which
  // requires active && !native_destroyed. Release that performance-only pin
  // before recycling instead of scheduling the full bounded cleanup scan.
  if (record->receiver_turn_pin_queued) {
    release_receiver_turn_pin_on_owner_thread(record);
  }
#endif

  // The native-free callback has already performed the only identity-map
  // operation allowed before the native pointer becomes invalid. This owner
  // pass only invalidates the V8 wrapper and retires POD state. It never calls
  // Host, Godot, V8 user code, or the identity map again.
#if GODOTTSX_NATIVE_CALL_SPEED
  clear_published_receiver_token(record, nullptr, caller_has_handle_scope);
#else
  (void)caller_has_handle_scope;
  clear_published_receiver_token(record);
#endif
  record->js_object.Reset();
  if (V8_UNLIKELY(record != nullptr && record->js_owned_node_listed)) {
    unlink_js_owned_node_record(record);
  }
  if (record->active && active_record_count > 0) active_record_count -= 1;
  record->active = false;
  v8_note_record_liveness_mutation_for(record);
  record->awaiting_gc_release = false;
  record->opaque.object_id = ObjectID();
  record->opaque.native_ptr = nullptr;
  record->opaque.engine_object_ptr = nullptr;
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->opaque.owns_native_object = false;
  record->node_attached = false;
  record->node_compatible = false;
  record->has_signal_connections = false;
  record->direct_ref_retained = false;
  record->finalization_complete = true;
  record->disposal_in_progress = false;
  record->recycle_requested = true;
  engine_external_destroy_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  external_destroy_fast_path_count += 1;
#endif
  try_recycle_record_on_owner_thread(record, true);
  return true;
}

void V8TypedObjectArena::invalidate_external_object_on_owner_thread(
    V8TypedObjectRecord *record,
    bool address_already_owned,
    bool caller_has_handle_scope) {
  if (retire_externally_destroyed_record_on_owner_thread(
          record, address_already_owned, caller_has_handle_scope)) {
    return;
  }
  (void)finalize_record_release_on_owner_thread(
      record, nullptr, true, address_already_owned);
}

bool V8TypedObjectArena::release_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool recycle) {
  if (record == nullptr || !owns_record(record)) return false;
  return finalize_record_release_on_owner_thread(record, nullptr, recycle);
}

bool V8TypedObjectArena::release_validated_record_on_owner_thread(
    V8TypedObjectRecord *record,
    Object *object,
    bool recycle,
    bool detached_node_verified) {
  if (record == nullptr || object == nullptr) return false;
  return finalize_record_release_on_owner_thread(
      record, object, recycle, true, detached_node_verified);
}

bool V8TypedObjectArena::release_validated_direct_native_record_on_owner_thread(
    V8TypedObjectRecord *record,
    Object *object,
    bool recycle) {
  if (record == nullptr || object == nullptr ||
      record->opaque.native_ptr != object) {
    return false;
  }
  return release_validated_raw_engine_record_on_owner_thread(record, recycle);
}

bool V8TypedObjectArena::release_validated_raw_engine_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool recycle) {
  return destroy_validated_raw_engine_record_on_owner_thread(
      record,
      recycle,
      false);
}

bool V8TypedObjectArena::explicitly_destroy_validated_raw_engine_record_on_owner_thread(
    V8TypedObjectRecord *record,
#if GODOTTSX_NATIVE_CALL_SPEED
    bool recycle, const v8::FunctionCallbackInfo<v8::Value> *callback_scope) {
#else
    bool recycle) {
#endif
  return destroy_validated_raw_engine_record_on_owner_thread(
      record,
      recycle,
      true
#if GODOTTSX_NATIVE_CALL_SPEED
      , RawDestroyAdmission::EXPLICIT_RECEIVER, callback_scope
#endif
      );
}

bool V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool recycle,
    bool explicit_destroy
#if GODOTTSX_NATIVE_CALL_SPEED
    , RawDestroyAdmission admission,
    const v8::FunctionCallbackInfo<v8::Value> *callback_scope
#endif
    ) {
#if GODOTTSX_NATIVE_CALL_SPEED
  if (admission != RawDestroyAdmission::EXPLICIT_RECEIVER) {
#endif
  const bool ownership_allows_destroy = record != nullptr &&
      (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT ||
       (explicit_destroy &&
        record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT));
  if (!is_owner_thread() || disposed || record == nullptr ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != arena_runtime_id || !record->active ||
      record->finalization_complete || record->disposal_in_progress ||
      !ownership_allows_destroy ||
      record->opaque.engine_object_ptr == nullptr ||
      record->host_object_key != reinterpret_cast<uintptr_t>(
          record->opaque.engine_object_ptr) ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  } else if (!explicit_destroy ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    // Owner fields were admitted by dispose_validated_receiver, without JS,
    // Host, allocation or cleanup in between. Native death remains dynamic.
    return false;
  }
#endif
  if (!explicit_destroy && record->node_compatible &&
      (!query_and_apply_js_owned_node_state(record) ||
       record->node_attached)) {
    return false;
  }
  if (record->has_signal_connections && record->opaque.native_ptr == nullptr &&
      ensure_native_wrapper(record) == nullptr) {
    return false;
  }
  if (record->opaque.owns_handle && record->opaque.native_ptr == nullptr &&
      ensure_native_wrapper(record) == nullptr) {
    return false;
  }
  SignalDisconnectTransaction signal_transaction;
  if (!begin_signal_disconnect_transaction_for_record(
          record,
          signal_transaction)) return false;

  record->disposal_in_progress = true;
  const bool recycle_requested_before = record->recycle_requested;
  record->recycle_requested = record->recycle_requested || recycle;
  if (record->native_destroyed.load(std::memory_order_acquire)) {
    record->disposal_in_progress = false;
    return false;
  }
  Object *const handle_release_native_ptr = record->opaque.native_ptr;
  const ObjectID object_id_before = record->opaque.object_id;
  const bool awaiting_gc_release_before = record->awaiting_gc_release;
#if GODOTTSX_NATIVE_CALL_SPEED
  tombstone_host_binding_before_release(
      record,
      callback_scope,
      admission == RawDestroyAdmission::EXPLICIT_RECEIVER && callback_scope != nullptr);
#else
  tombstone_host_binding_before_release(record);
#endif

  record->direct_native_release_confirmed.store(false, std::memory_order_relaxed);
  bool identity_revoked = false;
  DirectNativeReleaseContext direct_context{
      this,
      record,
      record->host_object_key,
      &identity_revoked,
      active_direct_native_release,
#if GODOTTSX_NATIVE_CALL_SPEED
      callback_scope,
#endif
  };
  active_direct_native_release = &direct_context;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  std::optional<uint32_t> public_destroy_result;
  if (admission == RawDestroyAdmission::EXPLICIT_RECEIVER &&
       ((record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
         record->js_created) ||
        record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) &&
       !record->has_signal_connections &&
       !record->opaque.owns_handle &&
       (record->engine_object_host_binding_flags &
           GODOTTSX_OBJECT_BINDING_REFCOUNTED) == 0 &&
       engine_object_host == godottsx_public_object_api()) {
    // The actual type and association were established at attach. Native free
    // revokes this exact association synchronously. The local tombstone is
    // already set, so check the live binding bit, not native_destroyed here.
    if (!record->engine_object_host_binding_active.load(std::memory_order_acquire) ||
        record->host_binding_runtime_id.load(std::memory_order_acquire) != arena_runtime_id ||
        record->host_binding_generation.load(std::memory_order_acquire) !=
            record->opaque.generation) {
      public_destroy_result = GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    } else if (godottsx_public_destroy_admitted_node(
                   engine_object_host_session,
                   reinterpret_cast<GodotTSXEngineObjectV1>(direct_context.owner_key))) {
      public_destroy_result = GODOTTSX_OBJECT_HOST_OK;
#if GODOTTSX_ENABLE_TEST_PROBES
      if ((record->engine_object_host_binding_flags & GODOTTSX_OBJECT_BINDING_NODE) != 0) {
        public_admitted_node_destroy_count += 1;
      }
#endif
    }
  }
#endif
  const uint32_t destroy_result =
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
      public_destroy_result.has_value() ? *public_destroy_result :
#endif
      engine_object_host == nullptr ||
      engine_object_host_session == nullptr
      ? GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN
      : engine_object_host->destroy(
            engine_object_host_session,
            reinterpret_cast<GodotTSXEngineObjectV1>(
                direct_context.owner_key),
            record,
            explicit_destroy
                ? GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT
                : GODOTTSX_OBJECT_OWNERSHIP_JS);
  active_direct_native_release = direct_context.previous;
  const bool native_free_confirmed =
      record->direct_native_release_confirmed.load(std::memory_order_acquire);
  // memdelete 允许 PREDELETE/cancel_free 取消。只在未确认销毁的冷分支
  // 按原 ObjectID 查存活对象；不能从旧 raw owner 解引用，也不能靠错误码复活。
  Object *const surviving_object = !native_free_confirmed
      ? ObjectDB::get_instance(object_id_before)
      : nullptr;
  const bool destruction_cancelled = surviving_object != nullptr &&
      reinterpret_cast<uintptr_t>(surviving_object->_owner) == direct_context.owner_key;
  if (destruction_cancelled) {
    record->active = true;
    record->native_destroyed.store(false, std::memory_order_release);
    record->opaque.object_id = object_id_before;
    record->opaque.native_ptr = handle_release_native_ptr;
    record->awaiting_gc_release = awaiting_gc_release_before;
    record->recycle_requested = recycle_requested_before;
    record->disposal_in_progress = false;
    active_record_count += 1;
    if (record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        record->node_compatible) {
      link_js_owned_node_record(record);
    }
    if (!record->js_object.IsEmpty()) {
      v8::HandleScope handle_scope(isolate);
      v8::Local<v8::Object> wrapper = record->js_object.Get(isolate);
#if GODOTTSX_NATIVE_CALL_SPEED
      void *locator = nullptr;
      if (!encode_record_locator(record, locator)) return false;
      wrapper->SetAlignedPointerInInternalField(0, locator);
#else
      wrapper->SetAlignedPointerInInternalField(0, record);
#endif
    }
    // 取消析构不回滚 Godot 摘树副作用，roots 必须跟随真实 Node 状态。
    (void)query_and_apply_js_owned_node_state(record);
    GodotTSXTypedCallResult primary_error;
    primary_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
#if GODOTTSX_SHIPPING
    primary_error.message = destroy_result == GODOTTSX_OBJECT_HOST_OK
        ? String("E_PD1")
        : String("E_PD2:") + String::num_int64(destroy_result);
#else
    primary_error.message = destroy_result == GODOTTSX_OBJECT_HOST_OK
        ? String("Engine Object destruction was cancelled during PREDELETE.")
        : String("Engine Object Host destroy rejected intent: ") + String::num_int64(destroy_result);
#endif
    (void)rollback_signal_disconnect_transaction(
        signal_transaction,
        primary_error);
    return false;
  }
  if (!native_free_confirmed) {
    direct_native_release_confirmation_miss_count += 1;
    // destroy() is authoritative and the Engine object no longer exists. Do
    // not dereference the stale owner through detach() when a host callback
    // invariant is violated; finish_close() will still reject the leaked host
    // accounting and expose the failure.
    record->engine_object_host_binding_active.store(
        false,
        std::memory_order_release);
    #if GODOTTSX_ENABLE_TEST_PROBES
    identity_map_raw_fallback_attempt_count += 1;
    #endif
    identity_revoked = erase_engine_identity_record(
        record,
        record->host_object_key,
        record->host_binding_runtime_id.load(std::memory_order_acquire),
        record->host_binding_generation.load(std::memory_order_acquire),
        false);
  }
  const bool lifetime_released = !native_free_confirmed ||
      (V8_LIKELY(identity_revoked &&
                 !record->engine_object_host_binding_active.load(std::memory_order_acquire))
           ? true
           : detach_engine_object_host_binding(record, &identity_revoked));
  if (!lifetime_released) return false;
  clear_signal_connection_cache_for_record(record);
  if (record->opaque.owns_handle && record->opaque.object_handle != 0 &&
      registry != nullptr) {
    if (record->lazy_handle_bound) lazy_handle_release_count += 1;
    registry->release_validated_object(
        record->opaque.object_handle,
        handle_release_native_ptr,
        true);
  }
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->lazy_handle_bound = false;
  record->opaque.owns_native_object = false;
  direct_native_release_count += 1;
  native_destroy_count += 1;

#if GODOTTSX_NATIVE_CALL_SPEED
  // The Host-before tombstone already revoked this exact wrapper. The only
  // restoring branch (cancel_free) returns false above, never this suffix.
#else
  clear_published_receiver_token(record);
#endif
  record->js_object.Reset();
  record->opaque.engine_object_ptr = nullptr;
  record->node_compatible = false;
  record->has_signal_connections = false;
  record->direct_ref_retained = false;
  record->finalization_complete = true;
  record->disposal_in_progress = false;
  v8_note_record_liveness_mutation_for(record);
#if GODOTTSX_NATIVE_CALL_SPEED
  // Raw explicit destruction does not pass through finalize_record_release;
  // release its own dead journal entry before attempting recycle.
  if (record->node_state_journal_queued) {
    cancel_js_owned_node_state_journal(record);
  }
#endif
  try_recycle_record_on_owner_thread(record, identity_revoked, true);
  return true;
}

bool V8TypedObjectArena::retire_validated_deferred_record_on_owner_thread(
    V8TypedObjectRecord *record,
    Object *object,
    bool recycle,
    bool signal_connections_prepared) {
  if (!is_owner_thread() || record == nullptr || object == nullptr ||
      !owns_record_address(record) || record->opaque.native_ptr != object ||
      (record->ownership != V8TypedObjectOwnership::ENGINE_OWNED_OBJECT &&
       record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT)) {
    return false;
  }
  if (record->finalization_complete) {
    record->recycle_requested = record->recycle_requested || recycle;
    try_recycle_record_on_owner_thread(record);
    return true;
  }

  const bool was_active = record->active;
  if (!signal_connections_prepared &&
      !disconnect_signal_connections_for_record(record)) return false;
  bool identity_revoked = false;
  record->recycle_requested = record->recycle_requested || recycle;
  record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  record->opaque.owns_native_object = false;
  if (!detach_engine_object_host_binding(record, &identity_revoked)) return false;
  if (V8_UNLIKELY(record != nullptr && record->js_owned_node_listed)) {
    unlink_js_owned_node_record(record);
  }
  clear_signal_connection_cache_for_record(record);
  record->active = false;
  record->awaiting_gc_release = false;
  record->disposal_in_progress = false;
  if (was_active && active_record_count > 0) active_record_count -= 1;
  if (record->opaque.owns_handle && record->opaque.object_handle != 0 && registry != nullptr) {
    if (record->lazy_handle_bound) lazy_handle_release_count += 1;
    registry->release_validated_object(
        record->opaque.object_handle,
        object,
        false);
  }
  clear_published_receiver_token(record);
  record->js_object.Reset();
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->opaque.owns_native_object = false;
  record->opaque.native_ptr = nullptr;
  record->opaque.engine_object_ptr = nullptr;
  record->opaque.object_id = ObjectID();
  record->lazy_handle_bound = false;
  record->direct_ref_retained = false;
  record->finalization_complete = true;
  record->disposal_in_progress = false;
  v8_note_record_liveness_mutation_for(record);
  try_recycle_record_on_owner_thread(record, identity_revoked);
  return true;
}

bool V8TypedObjectArena::finalize_record_release_on_owner_thread(
    V8TypedObjectRecord *record,
    Object *validated_object,
    bool recycle,
    bool record_membership_validated,
    bool detached_node_verified) {
  if (!is_owner_thread() || record == nullptr ||
      (!record_membership_validated && !owns_record_address(record))) {
    return false;
  }
  if (record->finalization_complete) {
#if GODOTTSX_NATIVE_CALL_SPEED
    cancel_js_owned_node_state_journal(record);
#endif
    record->recycle_requested = record->recycle_requested || recycle;
    try_recycle_record_on_owner_thread(record);
    return true;
  }
  if (record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
      record->disposal_in_progress) return false;

  const bool was_active = record->active;
  bool native_was_destroyed = record->native_destroyed.load(std::memory_order_acquire);
  Object *handle_release_native_ptr = record->opaque.native_ptr;
  GodotTSXEngineObjectV1 engine_object = record->opaque.engine_object_ptr;
  Object *object = nullptr;
  bool node_is_attached = false;
  bool identity_revoked = false;
  V8TypedObjectOwnership ownership = record->ownership;
  if (ownership == V8TypedObjectOwnership::NAMESPACE_OBJECT) {
    native_was_destroyed = false;
  } else if (!native_was_destroyed) {
    object = record->opaque.native_ptr;
    if (engine_object == nullptr) {
      native_was_destroyed = true;
    } else {
      if (validated_object != nullptr &&
          (object != validated_object ||
           reinterpret_cast<GodotTSXEngineObjectV1>(
               validated_object->_owner) != engine_object)) {
        return false;
      }
      if ((record->has_signal_connections || record->opaque.owns_handle) &&
          object == nullptr) {
        object = ensure_native_wrapper(record);
        if (object == nullptr) return false;
        handle_release_native_ptr = object;
      }
      if (ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
          record->node_compatible) {
        if (!disposed && !query_and_apply_js_owned_node_state(record)) {
          return false;
        }
        node_is_attached = record->node_attached;
        if (node_is_attached && !disposed) {
          return false;
        }
      }
    }
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  // A pending newborn has no authoritative detached state until the query
  // above succeeds. Do not restore a weak root from the initial projection.
  if (record->node_state_journal_queued) {
    cancel_js_owned_node_state_journal(record);
  }
#endif
  if (!native_was_destroyed &&
      !disconnect_signal_connections_for_record(record)) {
    return false;
  }
  record->recycle_requested = record->recycle_requested || recycle;
  const bool release_refcounted_through_host =
      !native_was_destroyed &&
      ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT &&
      engine_object != nullptr && record->direct_ref_retained;
  const bool destroy_js_owned_through_host =
      !native_was_destroyed && record->js_created &&
      ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      engine_object != nullptr && !node_is_attached;
  if (!destroy_js_owned_through_host) {
    if (!release_refcounted_through_host &&
        !detach_engine_object_host_binding(record, &identity_revoked)) return false;
  }
  const bool host_callback_reported_destroy =
      record->native_destroyed.load(std::memory_order_acquire);
  if (!native_was_destroyed && host_callback_reported_destroy) {
    native_was_destroyed = true;
    engine_object = nullptr;
    object = nullptr;
  }
  if (ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
    object = nullptr;
  }
  clear_signal_connection_cache_for_record(record);
  if (native_was_destroyed) {
    if (was_active) engine_external_destroy_count += 1;
    if (V8_UNLIKELY(record != nullptr && record->js_owned_node_listed)) {
    unlink_js_owned_node_record(record);
  }
    record->active = false;
    record->awaiting_gc_release =
        record->queued_for_gc_release.load(std::memory_order_acquire);
    record->direct_ref_retained = false;
    if (was_active && active_record_count > 0) active_record_count -= 1;
  } else {
    if (ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT) {
      // Retiring a Ref is not proof of native destruction. Preserve its owed
      // retain and native pointer on failure, so a later owner pass can retry.
      clear_published_receiver_token(record);
      record->active = false;
      record->awaiting_gc_release = true;
      record->disposal_in_progress = true;
      if (was_active && active_record_count > 0) active_record_count -= 1;
    } else if (ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT) {
      tombstone_host_binding_before_release(record);
    } else {
      record->active = false;
      record->awaiting_gc_release = false;
      if (was_active && active_record_count > 0) active_record_count -= 1;
    }
  }
  if (record->opaque.owns_handle && record->opaque.object_handle != 0 && registry != nullptr) {
    if (record->lazy_handle_bound) lazy_handle_release_count += 1;
    registry->release_validated_object(
        record->opaque.object_handle,
        handle_release_native_ptr,
        native_was_destroyed);
  }
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->lazy_handle_bound = false;
  if (!native_was_destroyed) {
    if (record->direct_ref_retained) {
      if (engine_object == nullptr ||
          ownership != V8TypedObjectOwnership::REF_COUNTED_OBJECT) {
        record->disposal_in_progress = false;
        return false;
      }
      bool released_object_destroyed = false;
      if (!release_retained_refcounted_through_host(
              engine_object,
              record,
              released_object_destroyed,
              &identity_revoked)) {
        record->disposal_in_progress = false;
        return false;
      }
      if (released_object_destroyed) native_destroy_count += 1;
      record->direct_ref_retained = false;
      direct_ref_release_count += 1;
      ref_release_count += 1;
      if (!detach_engine_object_host_binding(record, &identity_revoked)) return false;
    }
    if (record->js_created &&
        ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
        engine_object != nullptr &&
        !node_is_attached) {
      record->direct_native_release_confirmed.store(
          false,
          std::memory_order_relaxed);
      DirectNativeReleaseContext direct_context{
          this,
          record,
          record->host_object_key,
          &identity_revoked,
          active_direct_native_release,
      };
      active_direct_native_release = &direct_context;
      const uint32_t destroy_result = engine_object_host == nullptr ||
          engine_object_host_session == nullptr
          ? GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN
          : engine_object_host->destroy(
                engine_object_host_session,
                reinterpret_cast<GodotTSXEngineObjectV1>(
                    direct_context.owner_key),
                record,
                GODOTTSX_OBJECT_OWNERSHIP_JS);
      active_direct_native_release = direct_context.previous;
      if (destroy_result != GODOTTSX_OBJECT_HOST_OK ||
          !record->direct_native_release_confirmed.load(
              std::memory_order_acquire)) {
        return false;
      }
      if (!detach_engine_object_host_binding(record, &identity_revoked)) return false;
      native_destroy_count += 1;
    }
  }
  if (!identity_revoked) erase_engine_identity_record(record);
  clear_published_receiver_token(record);
  record->js_object.Reset();
  record->opaque.object_handle = 0;
  record->opaque.owns_handle = false;
  record->opaque.native_ptr = nullptr;
  record->opaque.engine_object_ptr = nullptr;
  record->opaque.object_id = ObjectID();
  record->node_compatible = false;
  record->has_signal_connections = false;
  record->awaiting_gc_release = false;
  record->finalization_complete = true;
  record->disposal_in_progress = false;
  v8_note_record_liveness_mutation_for(record);
  try_recycle_record_on_owner_thread(record, identity_revoked);
  return true;
}

void V8TypedObjectArena::tombstone_host_binding_before_release(
#if GODOTTSX_NATIVE_CALL_SPEED
    V8TypedObjectRecord *record,
    const v8::FunctionCallbackInfo<v8::Value> *callback_scope,
    bool callback_receiver_admitted) {
#else
    V8TypedObjectRecord *record) {
#endif
  if (record == nullptr) return;
#if GODOTTSX_NATIVE_CALL_SPEED
  clear_published_receiver_token(
      record, callback_scope, false, callback_receiver_admitted);
#else
  clear_published_receiver_token(record);
#endif
  if (V8_UNLIKELY(record != nullptr && record->js_owned_node_listed)) {
    unlink_js_owned_node_record(record);
  }
  const bool was_active = record->active;
  record->native_destroyed.store(true, std::memory_order_seq_cst);
  record->active = false;
  v8_note_record_liveness_mutation_for(record);
  record->awaiting_gc_release = false;
  record->opaque.object_id = ObjectID();
  record->opaque.native_ptr = nullptr;
  if (was_active && active_record_count > 0) active_record_count -= 1;
}

void V8TypedObjectArena::clear_published_receiver_token(
#if GODOTTSX_NATIVE_CALL_SPEED
    V8TypedObjectRecord *record,
    const v8::FunctionCallbackInfo<v8::Value> *callback_scope,
    bool caller_has_handle_scope,
    bool callback_receiver_admitted) {
#else
    V8TypedObjectRecord *record) {
#endif
  if (record == nullptr || isolate == nullptr || record->js_object.IsEmpty()) {
    return;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_V8_PUBLIC_TARGET
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (callback_receiver_admitted && callback_scope != nullptr) {
    if (V8_LIKELY(v8_try_clear_typed_object_slot0_fast(
            isolate, v8::internal::ValueHelper::ValueAsAddress(*callback_scope->This())))) {
      receiver_token_clear_count += 1;
      return;
    }
  } else {
    const v8::internal::Address raw_wrapper = v8::internal::ValueHelper::ValueAsAddress(
        v8::internal::ValueHelper::HandleAsValue(record->js_object));
    if (V8_LIKELY(v8_try_clear_typed_object_slot0_fast(isolate, raw_wrapper))) {
      receiver_token_clear_count += 1;
      return;
    }
  }
#endif
  // Only the synchronous FunctionCallbackInfo free chain or drain batch
  // supplies this proof. C++/GC/Host entry keeps its own bounded handle scope;
  // never infer one from an entered isolate, current Context or active JS turn.
  std::optional<v8::HandleScope> handle_scope;
  if (callback_receiver_admitted && callback_scope != nullptr) {
    callback_scope->This()->SetAlignedPointerInInternalField(0, nullptr);
    receiver_token_clear_count += 1;
    return;
  }
  if (callback_scope != nullptr && callback_scope->GetIsolate() == isolate) {
    const v8::Local<v8::Object> callback_receiver = callback_scope->This();
    if (!callback_receiver.IsEmpty() && record->js_object == callback_receiver &&
        callback_receiver->InternalFieldCount() >=
            GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
      callback_receiver->SetAlignedPointerInInternalField(0, nullptr);
      receiver_token_clear_count += 1;
      return;
    }
  }
  if (!caller_has_handle_scope &&
      (callback_scope == nullptr || callback_scope->GetIsolate() != isolate)) {
    handle_scope.emplace(isolate);
  }
#else
  v8::HandleScope handle_scope(isolate);
#endif
#else
  v8::HandleScope handle_scope(isolate);
#endif
  const v8::Local<v8::Object> wrapper = record->js_object.Get(isolate);
  if (wrapper.IsEmpty() ||
      wrapper->InternalFieldCount() < GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return;
  }
  wrapper->SetAlignedPointerInInternalField(0, nullptr);
  receiver_token_clear_count += 1;
}

void V8TypedObjectArena::try_recycle_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool identity_revoked,
    bool already_detached_and_cleared) {
#if GODOTTSX_NATIVE_CALL_SPEED
  // Existing owner-thread finalization has already revoked this record's
  // admission. Schedule bounded cleanup only for a pin that can actually
  // become invalid, not for unrelated native objects being destroyed.
  if (is_owner_thread() && record != nullptr && !disposed &&
      record->finalization_complete && record->receiver_turn_pin_queued) {
    receiver_turn_pin_cleanup_needed = true;
  }
#endif
  if (record == nullptr || disposed || !record->finalization_complete ||
      !record->recycle_requested ||
      record->active_object_call_pin_count != 0 ||
#if GODOTTSX_NATIVE_CALL_SPEED
      record->invocation_lease_count.load(std::memory_order_acquire) != 0 ||
      record->node_state_journal_queued ||
      record->node_state_journal_pinned ||
      record->receiver_turn_pin_queued ||
#endif
      record->queued_for_gc_release.load(std::memory_order_acquire) ||
      record->queued_for_native_destroy.load(std::memory_order_acquire)
      || record->queued_for_ref_transition.load(std::memory_order_acquire)
  ) {
    return;
  }
  recycle_record_on_owner_thread(
      record, identity_revoked, already_detached_and_cleared);
}

void V8TypedObjectArena::recycle_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool identity_revoked,
    bool already_detached_and_cleared) {
  if (record == nullptr || disposed || !record->finalization_complete ||
      record->active_object_call_pin_count != 0 ||
#if GODOTTSX_NATIVE_CALL_SPEED
      record->invocation_lease_count.load(std::memory_order_acquire) != 0 ||
      record->receiver_turn_pin_queued ||
#endif
      record->queued_for_gc_release.load(std::memory_order_acquire) ||
      record->queued_for_native_destroy.load(std::memory_order_acquire)
      || record->queued_for_ref_transition.load(std::memory_order_acquire)
  ) {
    return;
  }
  if (!already_detached_and_cleared) {
    // 回收会推进 generation 并让 slot 可被复用，是 I3 的最后一道边界：
    // 正常路径此时 js_object 已空，这里只兜住任何漏置空的分支。
    clear_published_receiver_token(record);
    if (V8_UNLIKELY(record != nullptr && record->js_owned_node_listed)) {
    unlink_js_owned_node_record(record);
  }
    if (!detach_engine_object_host_binding(record, &identity_revoked)) return;
  }
  // generation 耗尽时会直接返回，两条 detach 路径都必须先清除 Host 标识。
  record->host_binding_runtime_id.store(0, std::memory_order_release);
  record->host_binding_generation.store(0, std::memory_order_release);
  record->direct_native_release_confirmed.store(false, std::memory_order_relaxed);
  record->host_object_key = 0;
  // Keep hot_slot_bound observation on the same seq_cst total order used by
  // verify_hot_slot_owner_liveness_cold() and v8_note_record_liveness_mutation_for().
  const bool was_hot_slot_bound =
      record->hot_slot_bound.load(std::memory_order_seq_cst) != 0;
  uint32_t next_generation = 0;
  if (!advance_generation(record->opaque.generation, next_generation)) {
    record->opaque.generation = 0;
    generation_exhausted = true;
    if (V8_UNLIKELY(was_hot_slot_bound)) v8_note_record_liveness_mutation();
    return;
  }
  reset_record_for_free_list(record, next_generation);
  if (V8_UNLIKELY(was_hot_slot_bound)) v8_note_record_liveness_mutation();
  free_list.push_back(record);
}

bool V8TypedObjectArena::validate_lifetime_guard(
    const GodotTSXTypedObjectLifetimeGuard &guard) noexcept {
  V8TypedObjectRecord *record =
      static_cast<V8TypedObjectRecord *>(guard.record);
  if (record == nullptr) return false;
  V8TypedObjectArena *arena = record->opaque.arena;
  return arena != nullptr &&
      arena->is_owner_thread() &&
      !arena->disposed &&
      arena->owns_record_address(record) &&
      record->active &&
      !record->native_destroyed.load(std::memory_order_acquire) &&
      record->opaque.runtime_id == guard.runtime_id &&
      record->opaque.generation == guard.generation &&
      record->opaque.native_ptr == guard.native_ptr &&
      guard.native_ptr != nullptr;
}

GodotTSXTypedObjectLifetimeGuard V8TypedObjectArena::make_lifetime_guard(
    V8TypedObjectRecord *record) const noexcept {
  GodotTSXTypedObjectLifetimeGuard guard;
  if (record == nullptr) return guard;
  guard.record = record;
  guard.runtime_id = record->opaque.runtime_id;
  guard.generation = record->opaque.generation;
  guard.native_ptr = record->opaque.native_ptr;
  guard.validate = &V8TypedObjectArena::validate_lifetime_guard;
  return guard;
}

void V8TypedObjectArena::reset_runtime_caches() {
  clear_signal_connection_cache();
  clear_string_name_cache();
#if GODOTTSX_NATIVE_CALL_SPEED
  string_input_cache.clear();
  clear_string_input_fast_ring_for_arena(this);
  for (v8::Global<v8::ObjectTemplate> &tpl : fast_object_templates) {
    tpl.Reset();
  }
  fast_object_templates.clear();
  for (v8::Global<v8::Object> &bp : fast_object_boilerplates) {
    bp.Reset();
  }
  fast_object_boilerplates.clear();
  boilerplate_clone_disabled = false;
  fast_constructor_data.clear();
  fast_declared_non_ref_return_status.clear();
  for (BorrowedClassIdCacheEntry &entry : borrowed_class_id_cache) {
    entry = {};
  }
#endif
  for (std::unique_ptr<ObjectTemplateCacheEntry> &entry : object_templates) {
    if (entry != nullptr) entry->object_template.Reset();
  }
  object_templates.clear();
  rid_template.Reset();
  for (std::unique_ptr<V8OwnedTypedRid> &record : owned_rids) {
    if (record != nullptr) record->js_object.Reset();
  }
  owned_rids.clear();
  typed_array_values_function.Reset();
  standard_object_prototype_object.Reset();
  for (v8::Global<v8::Object> &prototype : native_value_prototypes) {
    prototype.Reset();
  }
  for (v8::Global<v8::String> &name : cached_names) name.Reset();
  for (std::unique_ptr<V8TypedConstructorData> &data : constructor_data) {
    if (data != nullptr) {
#if GODOTTSX_NATIVE_CALL_SPEED
      data->callback_token.Reset();
      data->function_template.Reset();
#endif
      data->prototype.Reset();
    }
  }
  constructor_data.clear();
  direct_method_data.clear();
  direct_method_dispatch_data.clear();
  direct_property_data.clear();
  direct_property_dispatch_data.clear();
  direct_signal_data.clear();
  function_identity_private.Reset();
  runtime_context.Reset();
  signal_lifecycle_hook = nullptr;
  signal_lifecycle_user_data = nullptr;
  clear_signal_lifecycle_failure();
}

void V8TypedObjectArena::clear_string_name_cache() {
  for (StringNameCacheEntry &entry : string_name_cache_lru) {
    entry.key.Reset();
  }
  string_name_cache_index.clear();
  string_name_cache_lru.clear();
}

#if GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
void V8TypedObjectArena::clear_string_input_cache_for_test() {
  string_input_cache.clear();
  clear_string_input_fast_ring_for_arena(this);
}
#endif

void V8TypedObjectArena::tombstone_callback_slots() {
  for (const std::unique_ptr<V8StableCallbackSlot> &owned : callback_slots) {
    V8StableCallbackSlot *slot = owned.get();
    if (slot == nullptr) continue;
    slot->payload = nullptr;
    slot->tombstone = true;
  }
}

V8TypedObjectArena *create_v8_typed_object_arena(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry) {
  return isolate == nullptr ? nullptr : new V8TypedObjectArena(isolate, registry);
}

bool teardown_v8_typed_object_arena(V8TypedObjectArena *arena) {
  if (arena == nullptr) return true;
  return arena->teardown();
}

bool destroy_v8_typed_object_arena(V8TypedObjectArena *arena) {
  if (arena == nullptr) return true;
  if (!arena->teardown()) return false;
  delete arena;
  return true;
}

thread_local V8ActiveObjectCallTlsState g_v8_active_object_call_tls = {};

#if GODOTTSX_ENABLE_TEST_PROBES
uint32_t V8TypedObjectArena::active_object_call_scope_count_for_test() noexcept {
  return g_v8_active_object_call_tls.active_scopes;
}
#endif

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif

_NO_INLINE_ bool V8TypedObjectArena::is_record_busy_in_active_object_call(
    const V8TypedObjectRecord *record) const noexcept {
  if (record == nullptr) return false;
  if (record->active_object_call_pin_count != 0u) return true;
  const uint32_t active_count = g_v8_active_object_call_tls.participant_count;
  if (active_count == 0u || !record->node_compatible) return false;
  if (active_count > kMaxActiveObjectCallParticipants) return true;
#if GODOTTSX_PUBLIC_GDEXTENSION
  GodotTSXEngineObjectV1 const candidate_engine_ptr =
      record->opaque.engine_object_ptr;
  if (candidate_engine_ptr == nullptr) return false;
  for (uint32_t i = active_count; i > 0; --i) {
    const V8ActiveObjectCallParticipantEntry &entry =
        g_v8_active_object_call_tls.participants[i - 1];
    const V8TypedObjectRecord *const participant = entry.record;
    if (entry.arena != this || participant == nullptr ||
        !participant->active || participant->disposal_in_progress ||
        participant->native_destroyed.load(std::memory_order_acquire) ||
        !participant->node_compatible ||
        participant->opaque.engine_object_ptr == nullptr) {
      continue;
    }
    if (godottsx_public_is_node_ancestor_of(
            candidate_engine_ptr, participant->opaque.engine_object_ptr)) {
      return true;
    }
  }
  return false;
#else
  Node *const candidate_node = Object::cast_to<Node>(record->opaque.native_ptr);
  if (candidate_node == nullptr) return false;
  for (uint32_t i = active_count; i > 0; --i) {
    const V8ActiveObjectCallParticipantEntry &entry =
        g_v8_active_object_call_tls.participants[i - 1];
    const V8TypedObjectRecord *const participant = entry.record;
    if (entry.arena != this || participant == nullptr ||
        !participant->active || participant->disposal_in_progress ||
        participant->native_destroyed.load(std::memory_order_acquire) ||
        !participant->node_compatible ||
        participant->opaque.native_ptr == nullptr) {
      continue;
    }
    Node *cur = Object::cast_to<Node>(participant->opaque.native_ptr);
    for (uint32_t depth = 0; depth < 256 && cur != nullptr; ++depth) {
      if (cur == candidate_node) return true;
      cur = cur->get_parent();
    }
    if (cur != nullptr) {
      return true;
    }
  }
  return false;
#endif
}

_NO_INLINE_ bool V8TypedObjectArena::is_validated_receiver_busy_in_active_object_call(
    V8TypedObjectRecord *record,
    uint32_t captured_runtime_id,
    uint32_t captured_generation
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8TypedCallbackAddressProof *address_proof
#endif
    ) const noexcept {
  if (!has_any_active_object_calls_fast()) return false;
  if (!is_owner_thread() || disposed || generation_exhausted) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (!owns_record(record, address_proof)) return false;
#else
  if (!owns_record(record)) return false;
#endif
  if (!record->active || record->disposal_in_progress ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      record->opaque.arena != this || record->opaque.registry != registry ||
      record->opaque.runtime_id != arena_runtime_id ||
      record->opaque.runtime_id != captured_runtime_id ||
      record->opaque.generation != captured_generation ||
      !record->opaque.object_id.is_valid() ||
      record->opaque.engine_object_ptr == nullptr) {
    return false;
  }
  if (record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      record->ownership != V8TypedObjectOwnership::ENGINE_OWNED_OBJECT) {
    return false;
  }
  return is_record_busy_in_active_object_call(record);
}

_NO_INLINE_ void V8TypedObjectArena::complete_deferred_recycle_after_active_object_call(
    V8TypedObjectRecord *record) noexcept {
  if (record == nullptr || disposed || !is_owner_thread()) return;
  if (record->active_object_call_pin_count == 0u &&
      record->finalization_complete && record->recycle_requested) {
    try_recycle_record_on_owner_thread(record);
  }
}

#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

void ScopedV8ActiveObjectCallPin::pin_pair(
    V8TypedObjectArena *arena,
    V8TypedObjectRecord *first,
    V8TypedObjectRecord *second) noexcept {
  V8TypedObjectRecord *records[2] = {first, second};
  pin_many(arena, records, 2);
}

void ScopedV8ActiveObjectCallPin::pin_many(
    V8TypedObjectArena *arena,
    V8TypedObjectRecord *const *records,
    size_t count) noexcept {
  reset();
  if (arena == nullptr || records == nullptr || count == 0) return;
  arena_ = arena;
  V8ActiveObjectCallTlsState &tls = g_v8_active_object_call_tls;
  const size_t limit = count < kInlineCapacity ? count : kInlineCapacity;
  for (size_t i = 0; i < limit; ++i) {
    V8TypedObjectRecord *rec = records[i];
    if (rec == nullptr || rec->active_object_call_pin_count == UINT16_MAX) {
      continue;
    }
    rec->active_object_call_pin_count += 1;
    pinned_records_[pinned_count_++] = rec;
    if (tls.participant_count < kMaxActiveObjectCallParticipants) {
      tls.participants[tls.participant_count] = {
          arena,
          rec};
    }
    tls.participant_count += 1;
    thread_stack_pushed_ += 1;
  }
  if (pinned_count_ != 0u) {
    tls.active_scopes += 1u;
  } else {
    arena_ = nullptr;
  }
}

void ScopedV8ActiveObjectCallPin::reset() noexcept {
  if (pinned_count_ == 0u) {
    arena_ = nullptr;
    thread_stack_pushed_ = 0u;
    return;
  }
  V8ActiveObjectCallTlsState &tls = g_v8_active_object_call_tls;
  if (thread_stack_pushed_ <= tls.participant_count) {
    tls.participant_count -= thread_stack_pushed_;
  } else {
    tls.participant_count = 0u;
  }
  thread_stack_pushed_ = 0u;
  if (tls.active_scopes != 0u) {
    tls.active_scopes -= 1u;
  }
  V8TypedObjectArena *const arena = arena_;
  const uint32_t count = pinned_count_;
  arena_ = nullptr;
  pinned_count_ = 0u;
  for (uint32_t i = count; i > 0; --i) {
    V8TypedObjectRecord *rec = pinned_records_[i - 1];
    pinned_records_[i - 1] = nullptr;
    if (rec == nullptr || rec->active_object_call_pin_count == 0u) continue;
    rec->active_object_call_pin_count -= 1;
    if (rec->active_object_call_pin_count == 0u &&
        rec->finalization_complete && rec->recycle_requested &&
        arena != nullptr) {
      arena->complete_deferred_recycle_after_active_object_call(rec);
    }
  }
}

} // namespace godot

#endif
