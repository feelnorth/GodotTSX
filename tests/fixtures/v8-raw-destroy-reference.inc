// Reference transactions for the compiled 512-case differential test.
V8ImmediateDisposalResult V8TypedObjectArena::dispose_validated_receiver(
    V8TypedObjectRecord *record,
    uint32_t captured_runtime_id,
    uint32_t captured_generation) {
  if (!is_owner_thread() || disposed || !owns_record(record) || !record->active ||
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

  const bool released =
      explicitly_destroy_validated_raw_engine_record_on_owner_thread(
          record,
          true);
  if (!released) {
    return V8ImmediateDisposalResult::COMMIT_FAILED;
  }
  explicit_dispose_count += 1;
  return V8ImmediateDisposalResult::COMMITTED;
}

bool V8TypedObjectArena::explicitly_destroy_validated_raw_engine_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool recycle) {
  return destroy_validated_raw_engine_record_on_owner_thread(
      record,
      recycle,
      true);
}

bool V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread(
    V8TypedObjectRecord *record,
    bool recycle,
    bool explicit_destroy) {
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
  tombstone_host_binding_before_release(record);

  record->direct_native_release_confirmed.store(false, std::memory_order_relaxed);
  bool identity_revoked = false;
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
      wrapper->SetAlignedPointerInInternalField(0, record);
    }
    // 取消析构不回滚 Godot 摘树副作用，roots 必须跟随真实 Node 状态。
    (void)query_and_apply_js_owned_node_state(record);
    GodotTSXTypedCallResult primary_error;
    primary_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    primary_error.message = destroy_result == GODOTTSX_OBJECT_HOST_OK
        ? String("Engine Object destruction was cancelled during PREDELETE.")
        : String("Engine Object Host destroy rejected intent: ") + String::num_int64(destroy_result);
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
      detach_engine_object_host_binding(record, &identity_revoked);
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

  clear_published_receiver_token(record);
  record->js_object.Reset();
  record->opaque.engine_object_ptr = nullptr;
  record->node_compatible = false;
  record->has_signal_connections = false;
  record->direct_ref_retained = false;
  record->finalization_complete = true;
  record->disposal_in_progress = false;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Raw explicit destruction does not pass through finalize_record_release;
  // release its own dead journal entry before attempting recycle.
  cancel_js_owned_node_state_journal(record);
#endif
  try_recycle_record_on_owner_thread(record, identity_revoked);
  return true;
}

void V8TypedObjectArena::tombstone_host_binding_before_release(
    V8TypedObjectRecord *record) {
  if (record == nullptr) return;
  clear_published_receiver_token(record);
  unlink_js_owned_node_record(record);
  const bool was_active = record->active;
  record->native_destroyed.store(true);
  record->active = false;
  record->awaiting_gc_release = false;
  record->opaque.object_id = ObjectID();
  record->opaque.native_ptr = nullptr;
  if (was_active && active_record_count > 0) active_record_count -= 1;
}

void V8TypedObjectArena::clear_published_receiver_token(
    V8TypedObjectRecord *record) {
  if (record == nullptr || isolate == nullptr || record->js_object.IsEmpty()) {
    return;
  }
  v8::HandleScope handle_scope(isolate);
  const v8::Local<v8::Object> wrapper = record->js_object.Get(isolate);
  if (wrapper.IsEmpty() ||
      wrapper->InternalFieldCount() < GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return;
  }
  wrapper->SetAlignedPointerInInternalField(0, nullptr);
  receiver_token_clear_count += 1;
}
