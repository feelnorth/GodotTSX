// 18.48前真实lease类和原子控制流；本轮不修改这些生产函数。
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
  if (previous == 1 && is_owner_thread()) try_recycle_record_on_owner_thread(record);
}

class V8InvocationLease final {
 public:
  V8InvocationLease(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *record,
      uint32_t epoch,
      uint32_t generation)
      : arena_(arena), record_(record) {
    held_ = arena_ != nullptr && arena_->acquire_invocation_lease(
        record_, epoch, generation);
  }
  V8InvocationLease(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *record,
      uint32_t epoch,
      uint32_t generation,
      bool callback_validation_complete)
      : arena_(arena), record_(record) {
    held_ = arena_ != nullptr && callback_validation_complete
        ? arena_->acquire_invocation_lease_after_callback_validation(
              record_, epoch, generation)
        : arena_ != nullptr && arena_->acquire_invocation_lease(
              record_, epoch, generation);
  }
  V8InvocationLease(const V8InvocationLease &) = delete;
  V8InvocationLease &operator=(const V8InvocationLease &) = delete;
  ~V8InvocationLease() {
    if (held_) arena_->release_invocation_lease(record_);
  }
  bool held() const { return held_; }
  bool valid(uint32_t epoch, uint32_t generation) const {
    return held_ && arena_->invocation_lease_valid(record_, epoch, generation);
  }

 private:
  V8TypedObjectArena *arena_ = nullptr;
  V8TypedObjectRecord *record_ = nullptr;
  bool held_ = false;
};
