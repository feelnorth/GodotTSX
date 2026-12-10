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
  // Count tombstones as occupied for probing purposes.  Rebuild in place when
  // tombstones dominate; grow only when live entries actually need capacity.
  const size_t used = live_count + tombstones;
  const size_t capacity = slots.size();
  const bool crowded = used >= capacity - capacity / 4;
  if (!crowded) return true;
  if (tombstones > live_count) return rehash(capacity);
  if (capacity > static_cast<size_t>(-1) / 2) return false;
  return rehash(capacity * 2);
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
  size_t first_tombstone = kNpos;
  for (size_t probe = 0; probe < slots.size(); probe += 1) {
    const Slot &slot = slots[index];
    if (slot.state == SLOT_OCCUPIED && slot.key == key) return {index, true};
    if (slot.state == SLOT_EMPTY) {
      return {first_tombstone == kNpos ? index : first_tombstone, false};
    }
    if (slot.state == SLOT_TOMBSTONE && first_tombstone == kNpos) {
      first_tombstone = index;
    }
    index = (index + 1) & mask;
  }
  return {first_tombstone, false};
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
  if (capacity == 0 || live_count + tombstones >= capacity - capacity / 4) {
    if (!ensure_insert_capacity()) return PutResult::FAILED;
    // The old slot/index is invalid after either growth or same-size rebuild.
    target = probe_for_publication(key);
  }
  if (target.index == kNpos || target.found) return PutResult::FAILED;
  Slot &destination = slots[target.index];
  const bool reused_tombstone = destination.state == SLOT_TOMBSTONE;
  destination.key = key;
  destination.value = value;
  destination.state = SLOT_OCCUPIED;
  live_count += 1;
  if (reused_tombstone) tombstones -= 1;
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
  slots[index].key = 0;
  slots[index].value = EngineIdentityEntry{};
  slots[index].state = SLOT_TOMBSTONE;
  live_count -= 1;
  tombstones += 1;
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