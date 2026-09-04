#include "engine_object_host.h"

#include "../jsbradge_runtime/core/jsbradge_engine_object_host_abi.h"

#include "core/extension/gdextension.h"
#include "core/object/class_db.h"
#include "core/object/object.h"
#include "core/object/ref_counted.h"
#include "core/os/memory.h"
#include "core/os/mutex.h"
#include "core/os/thread.h"
#include "core/templates/hash_map.h"
#include "core/version.h"
#include "scene/main/node.h"

#include <atomic>

namespace {

constexpr uint64_t OBJECT_HOST_SESSION_MAGIC = UINT64_C(0x4A53424F484F5354);

enum class ObjectHostSessionState : uint32_t {
  OPEN = 1,
  CLOSING = 2,
  CLOSED = 3,
};

struct EngineObjectHostSession {
  uint64_t magic = OBJECT_HOST_SESSION_MAGIC;
  Thread::ID owner_thread = Thread::get_caller_id();
  void *runtime = nullptr;
  JsBradgeObjectHostCallbacksV1 callbacks = {};
  std::atomic<ObjectHostSessionState> state{ObjectHostSessionState::OPEN};
  std::atomic<uint64_t> live_bindings{0};
  std::atomic<uint64_t> callbacks_in_flight{0};
};

struct EngineObjectClassHandle {
  StringName class_name;
};

struct PendingAttach {
  EngineObjectHostSession *session = nullptr;
  Object *object = nullptr;
  JsBradgeObjectRecordV1 candidate = nullptr;
};

struct PendingDetach {
  EngineObjectHostSession *session = nullptr;
  Object *object = nullptr;
  JsBradgeObjectRecordV1 binding = nullptr;
  bool callback_observed = false;
};

struct PendingRefCountedRelease {
  EngineObjectHostSession *session = nullptr;
  Object *object = nullptr;
  JsBradgeObjectRecordV1 binding = nullptr;
  bool callback_observed = false;
};

thread_local PendingAttach pending_attach;
thread_local PendingDetach pending_detach;
thread_local PendingRefCountedRelease pending_refcounted_release;
Mutex class_handle_mutex;
HashMap<StringName, EngineObjectClassHandle *> class_handles;

bool write_binding_state(
    Object *object,
    JsBradgeObjectBindingStateV1 *state) {
  if (object == nullptr || state == nullptr ||
      state->struct_size < sizeof(JsBradgeObjectBindingStateV1)) {
    return false;
  }
  const uint32_t struct_size = state->struct_size;
  *state = {};
  state->struct_size = struct_size;
  state->object_id = uint64_t(object->get_instance_id());
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr) {
    state->flags |= JSBRADGE_OBJECT_BINDING_REFCOUNTED;
    state->reference_count = ref_counted->get_reference_count();
  }
  Node *node = Object::cast_to<Node>(object);
  if (node != nullptr) {
    state->flags |= JSBRADGE_OBJECT_BINDING_NODE;
    if (node->get_parent() != nullptr || node->is_inside_tree()) {
      state->flags |= JSBRADGE_OBJECT_BINDING_NODE_ATTACHED;
    }
  }
  return true;
}

EngineObjectHostSession *validated_session(JsBradgeObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session =
      static_cast<EngineObjectHostSession *>(opaque);
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC) {
    return nullptr;
  }
  return session;
}

bool is_owner_thread(const EngineObjectHostSession *session) {
  return session != nullptr &&
      session->owner_thread == Thread::get_caller_id();
}

bool accepts_existing_binding(const EngineObjectHostSession *session) {
  if (session == nullptr) return false;
  const ObjectHostSessionState state =
      session->state.load(std::memory_order_acquire);
  return state == ObjectHostSessionState::OPEN ||
      state == ObjectHostSessionState::CLOSING;
}

void *instance_binding_create_callback(void *token, void *instance) {
  EngineObjectHostSession *session =
      static_cast<EngineObjectHostSession *>(token);
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC ||
      pending_attach.session != session ||
      pending_attach.object != static_cast<Object *>(instance) ||
      pending_attach.candidate == nullptr) {
    return nullptr;
  }
  return pending_attach.candidate;
}

void instance_binding_free_callback(
    void *token,
    void *instance,
    void *binding) {
  EngineObjectHostSession *session =
      static_cast<EngineObjectHostSession *>(token);
  if (session == nullptr || session->magic != OBJECT_HOST_SESSION_MAGIC) {
    return;
  }
  session->callbacks_in_flight.fetch_add(1, std::memory_order_acq_rel);
  const uint64_t previous_live =
      session->live_bindings.fetch_sub(1, std::memory_order_acq_rel);
  DEV_ASSERT(previous_live > 0);
  const bool explicit_detach =
      pending_detach.session == session &&
      pending_detach.object == static_cast<Object *>(instance) &&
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
  session->callbacks_in_flight.fetch_sub(1, std::memory_order_acq_rel);
}

GDExtensionBool instance_binding_reference_callback(
    void *token,
    void *binding,
    GDExtensionBool referenced) {
  EngineObjectHostSession *session =
      static_cast<EngineObjectHostSession *>(token);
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

const GDExtensionInstanceBindingCallbacks instance_binding_callbacks = {
    instance_binding_create_callback,
    instance_binding_free_callback,
    instance_binding_reference_callback,
};

JsBradgeObjectHostSessionV1 open_session(
    void *runtime,
    const JsBradgeObjectHostCallbacksV1 *callbacks) {
  if (runtime == nullptr || callbacks == nullptr ||
      callbacks->struct_size < sizeof(JsBradgeObjectHostCallbacksV1) ||
      callbacks->abi_version != JSBRADGE_ENGINE_OBJECT_HOST_ABI_VERSION ||
      callbacks->enqueue_native_free == nullptr ||
      callbacks->enqueue_ref_transition == nullptr) {
    return nullptr;
  }
  EngineObjectHostSession *session = memnew(EngineObjectHostSession);
  session->runtime = runtime;
  session->callbacks = *callbacks;
  return session;
}

uint32_t begin_close(JsBradgeObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr) return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  ObjectHostSessionState expected = ObjectHostSessionState::OPEN;
  if (!session->state.compare_exchange_strong(
          expected,
          ObjectHostSessionState::CLOSING,
          std::memory_order_acq_rel,
          std::memory_order_acquire)) {
    return expected == ObjectHostSessionState::CLOSING
        ? JSBRADGE_OBJECT_HOST_OK
        : JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t finish_close(JsBradgeObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr) return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::CLOSING) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_CLOSING;
  }
  if (session->live_bindings.load(std::memory_order_acquire) != 0) {
    return JSBRADGE_OBJECT_HOST_ERROR_LIVE_BINDINGS;
  }
  if (session->callbacks_in_flight.load(std::memory_order_acquire) != 0) {
    return JSBRADGE_OBJECT_HOST_ERROR_CALLBACKS_IN_FLIGHT;
  }
  session->state.store(ObjectHostSessionState::CLOSED, std::memory_order_release);
  session->callbacks = {};
  session->runtime = nullptr;
  session->magic = 0;
  memdelete(session);
  return JSBRADGE_OBJECT_HOST_OK;
}

JsBradgeEngineClassV1 resolve_class(const char *class_name) {
  if (!Thread::is_main_thread() || class_name == nullptr ||
      class_name[0] == '\0') {
    return nullptr;
  }
  const StringName name(class_name);
  if (!ClassDB::class_exists(name)) return nullptr;
  if (!ClassDB::can_instantiate(name)) return nullptr;
  MutexLock lock(class_handle_mutex);
  EngineObjectClassHandle **existing = class_handles.getptr(name);
  if (existing != nullptr) return *existing;
  EngineObjectClassHandle *created = memnew(EngineObjectClassHandle);
  created->class_name = name;
  class_handles.insert(name, created);
  return created;
}

JsBradgeEngineObjectV1 construct(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineClassV1 class_handle) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr || class_handle == nullptr ||
      !is_owner_thread(session) ||
      session->state.load(std::memory_order_acquire) !=
          ObjectHostSessionState::OPEN) {
    return nullptr;
  }
  const EngineObjectClassHandle *resolved =
      static_cast<const EngineObjectClassHandle *>(class_handle);
  Object *object = ClassDB::instantiate(resolved->class_name);
  return object;
}

uint32_t attach(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 candidate,
    JsBradgeObjectRecordV1 *actual,
    JsBradgeObjectBindingStateV1 *binding_state) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || candidate == nullptr ||
      actual == nullptr || binding_state == nullptr ||
      binding_state->struct_size < sizeof(JsBradgeObjectBindingStateV1)) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *actual = nullptr;
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::OPEN) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (pending_attach.session != nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  }
  pending_attach = { session, object, candidate };
  void *binding = object->get_instance_binding(
      session,
      &instance_binding_callbacks);
  pending_attach = {};
  if (binding == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  const bool created = binding == candidate;
  if (created) {
    session->live_bindings.fetch_add(1, std::memory_order_acq_rel);
  }
  if (!write_binding_state(object, binding_state)) {
    if (created) {
      PendingDetach rollback_detach{session, object, binding, false};
      pending_detach = rollback_detach;
      object->free_instance_binding(session);
      const bool rollback_observed = pending_detach.callback_observed;
      pending_detach = {};
      if (!rollback_observed) {
        return JSBRADGE_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING;
      }
    }
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *actual = binding;
  if (created) {
    return JSBRADGE_OBJECT_HOST_ATTACH_CREATED;
  }
  return JSBRADGE_OBJECT_HOST_ATTACH_EXISTING;
}

JsBradgeObjectRecordV1 lookup(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr ||
      !is_owner_thread(session) || !accepts_existing_binding(session)) {
    return nullptr;
  }
  return object->get_instance_binding(session, nullptr);
}

uint32_t detach(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (object->get_instance_binding(session, nullptr) != expected) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  if (pending_detach.session != nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  }
  pending_detach = {session, object, expected, false};
  object->free_instance_binding(session);
  const bool callback_observed = pending_detach.callback_observed;
  pending_detach = {};
  return callback_observed
      ? JSBRADGE_OBJECT_HOST_OK
      : JSBRADGE_OBJECT_HOST_ERROR_DETACH_CALLBACK_MISSING;
}

uint32_t abort_constructed(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected_or_null) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::OPEN) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr && ref_counted->get_reference_count() > 1) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES;
  }

  void *binding = object->get_instance_binding(session, nullptr);
  if (binding != nullptr) {
    if (expected_or_null == nullptr || binding != expected_or_null) {
      return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    const uint32_t detach_result = detach(
        opaque,
        opaque_object,
        expected_or_null);
    if (detach_result != JSBRADGE_OBJECT_HOST_OK) return detach_result;
  } else if (expected_or_null != nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }

  if (ref_counted != nullptr) {
    const uint32_t reference_count = ref_counted->get_reference_count();
    if (reference_count == 1 && !ref_counted->unreference()) {
      return JSBRADGE_OBJECT_HOST_ERROR_CONSTRUCTION_ABORT_REJECTED;
    }
    memdelete(ref_counted);
    return JSBRADGE_OBJECT_HOST_OK;
  }

  memdelete(object);
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t construct_attached(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineClassV1 class_handle,
    JsBradgeObjectRecordV1 candidate,
    JsBradgeEngineObjectV1 *out_object,
    JsBradgeObjectBindingStateV1 *binding_state) {
  EngineObjectHostSession *session = validated_session(opaque);
  if (session == nullptr || class_handle == nullptr || candidate == nullptr ||
      out_object == nullptr || binding_state == nullptr ||
      binding_state->struct_size < sizeof(JsBradgeObjectBindingStateV1)) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *out_object = nullptr;
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (session->state.load(std::memory_order_acquire) !=
      ObjectHostSessionState::OPEN) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }

  Object *object = static_cast<Object *>(construct(opaque, class_handle));
  if (object == nullptr) return JSBRADGE_OBJECT_HOST_ERROR_CONSTRUCT_FAILED;

  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr && !ref_counted->init_ref()) {
    memdelete(ref_counted);
    return JSBRADGE_OBJECT_HOST_ERROR_CONSTRUCT_FAILED;
  }

  JsBradgeObjectRecordV1 actual = nullptr;
  const uint32_t attach_result = attach(
      opaque,
      object,
      candidate,
      &actual,
      binding_state);
  if (attach_result != JSBRADGE_OBJECT_HOST_ATTACH_CREATED ||
      actual != candidate) {
    const JsBradgeObjectRecordV1 rollback_expected =
        actual != nullptr ? actual : nullptr;
    const uint32_t rollback_result = abort_constructed(
        opaque,
        object,
        rollback_expected);
    return rollback_result == JSBRADGE_OBJECT_HOST_OK
        ? (attach_result == JSBRADGE_OBJECT_HOST_ATTACH_EXISTING
              ? JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH
              : attach_result)
        : rollback_result;
  }

  *out_object = object;
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t destroy(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected,
    uint32_t ownership_mode) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (object->get_instance_binding(session, nullptr) != expected) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  const bool explicit_destroy =
      ownership_mode == JSBRADGE_OBJECT_OWNERSHIP_EXPLICIT;
  if (ownership_mode == JSBRADGE_OBJECT_OWNERSHIP_ENGINE) {
    return JSBRADGE_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED;
  }
  if (Object::cast_to<RefCounted>(object) != nullptr ||
      ownership_mode == JSBRADGE_OBJECT_OWNERSHIP_REFCOUNTED) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (ownership_mode != JSBRADGE_OBJECT_OWNERSHIP_JS && !explicit_destroy) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  Node *node = Object::cast_to<Node>(object);
  if (!explicit_destroy && node != nullptr &&
      (node->get_parent() != nullptr || node->is_inside_tree())) {
    return JSBRADGE_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED;
  }
  memdelete(object);
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t release_refcounted(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || expected == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (object->get_instance_binding(session, nullptr) != expected) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (ref_counted->get_reference_count() != 1) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES;
  }
  if (pending_refcounted_release.session != nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_ATTACH_REENTRANT;
  }
  pending_refcounted_release = {session, object, expected, false};
  const bool should_delete = ref_counted->unreference();
  const bool callback_observed =
      pending_refcounted_release.callback_observed;
  pending_refcounted_release = {};
  if (!callback_observed) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_CALLBACK_MISSING;
  }
  if (!should_delete) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED;
  }
  memdelete(ref_counted);
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t release_retained_refcounted(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected_or_null,
    uint8_t *out_native_destroyed) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || out_native_destroyed == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  *out_native_destroyed = 0;
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted == nullptr) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_UNSUPPORTED;
  }
  if (ref_counted->get_reference_count() == 0) {
    return JSBRADGE_OBJECT_HOST_ERROR_REFCOUNTED_RELEASE_REJECTED;
  }

  void *binding = object->get_instance_binding(session, nullptr);
  if (expected_or_null == nullptr) {
    if (binding != nullptr) {
      return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
  } else {
    if (binding != expected_or_null) {
      return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
    }
    const uint32_t detach_result = detach(
        opaque,
        opaque_object,
        expected_or_null);
    if (detach_result != JSBRADGE_OBJECT_HOST_OK) return detach_result;
  }

  if (ref_counted->unreference()) {
    memdelete(ref_counted);
    *out_native_destroyed = 1;
  }
  return JSBRADGE_OBJECT_HOST_OK;
}

uint32_t query_binding_state(
    JsBradgeObjectHostSessionV1 opaque,
    JsBradgeEngineObjectV1 opaque_object,
    JsBradgeObjectRecordV1 expected,
    JsBradgeObjectBindingStateV1 *binding_state) {
  EngineObjectHostSession *session = validated_session(opaque);
  Object *object = static_cast<Object *>(opaque_object);
  if (session == nullptr || object == nullptr || expected == nullptr ||
      binding_state == nullptr ||
      binding_state->struct_size < sizeof(JsBradgeObjectBindingStateV1)) {
    return JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  }
  if (!is_owner_thread(session)) return JSBRADGE_OBJECT_HOST_ERROR_WRONG_THREAD;
  if (!accepts_existing_binding(session)) {
    return JSBRADGE_OBJECT_HOST_ERROR_SESSION_NOT_OPEN;
  }
  if (object->get_instance_binding(session, nullptr) != expected) {
    return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
  }
  return write_binding_state(object, binding_state)
      ? JSBRADGE_OBJECT_HOST_OK
      : JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
}

uint64_t live_binding_count(JsBradgeObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  return session == nullptr
      ? 0
      : session->live_bindings.load(std::memory_order_acquire);
}

uint64_t callback_in_flight_count(JsBradgeObjectHostSessionV1 opaque) {
  EngineObjectHostSession *session = validated_session(opaque);
  return session == nullptr
      ? 0
      : session->callbacks_in_flight.load(std::memory_order_acquire);
}

const JsBradgeObjectHostV1 *get_engine_object_host() {
  static const JsBradgeObjectHostV1 host = {
      uint32_t(sizeof(JsBradgeObjectHostV1)),
      JSBRADGE_ENGINE_OBJECT_HOST_ABI_VERSION,
      JSBRADGE_OBJECT_HOST_CAPABILITY_SESSION |
          JSBRADGE_OBJECT_HOST_CAPABILITY_ATTACH_LOOKUP_DETACH |
          JSBRADGE_OBJECT_HOST_CAPABILITY_NATIVE_FREE_CALLBACK |
          JSBRADGE_OBJECT_HOST_CAPABILITY_REF_TRANSITION_CALLBACK |
          JSBRADGE_OBJECT_HOST_CAPABILITY_CLASS_CONSTRUCT |
          JSBRADGE_OBJECT_HOST_CAPABILITY_JS_OWNED_DESTROY |
          JSBRADGE_OBJECT_HOST_CAPABILITY_CALLBACK_BARRIER |
          JSBRADGE_OBJECT_HOST_CAPABILITY_OWNER_THREAD |
          JSBRADGE_OBJECT_HOST_CAPABILITY_BINDING_STATE |
          JSBRADGE_OBJECT_HOST_CAPABILITY_DETACH_SUPPRESSION |
          JSBRADGE_OBJECT_HOST_CAPABILITY_REFCOUNTED_RELEASE |
          JSBRADGE_OBJECT_HOST_CAPABILITY_BINDING_STATE_QUERY |
          JSBRADGE_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT |
          JSBRADGE_OBJECT_HOST_CAPABILITY_RETAINED_REFCOUNTED_RELEASE |
          JSBRADGE_OBJECT_HOST_CAPABILITY_CONSTRUCT_ATTACHED |
          JSBRADGE_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY,
      JSBRADGE_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT,
      VERSION_MAJOR,
      VERSION_MINOR,
      VERSION_PATCH,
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

} // namespace

void jsbradge_register_engine_object_host_interface() {
  GDExtension::register_interface_function(
      JSBRADGE_ENGINE_OBJECT_HOST_INTERFACE_NAME,
      reinterpret_cast<GDExtensionInterfaceFunctionPtr>(
          &get_engine_object_host));
}

void jsbradge_shutdown_engine_object_host() {
  MutexLock lock(class_handle_mutex);
  for (const KeyValue<StringName, EngineObjectClassHandle *> &entry :
       class_handles) {
    memdelete(entry.value);
  }
  class_handles.clear();
}
