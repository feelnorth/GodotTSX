#include "godottsx_engine_object_host_client.h"
#include "godottsx_public_gdextension.h"

#include <godot_cpp/godot.hpp>

#include <atomic>
#include <cstring>
#include <mutex>

namespace godot {
namespace {

struct LoadedEngineObjectHost {
  const GodotTSXObjectHostV1 *host = nullptr;
  bool available = false;
  bool abi_valid = false;
  uint64_t capabilities = 0;
  uint32_t godot_version_major = 0;
  uint32_t godot_version_minor = 0;
  uint32_t godot_version_patch = 0;
};

LoadedEngineObjectHost load_engine_object_host() {
  LoadedEngineObjectHost result;
#if GODOTTSX_PUBLIC_GDEXTENSION
  const GodotTSXObjectHostV1 *host = godottsx_public_object_api();
#else
  if (gdextension_interface::get_proc_address == nullptr) return result;
  const auto getter = reinterpret_cast<GodotTSXGetEngineObjectHostV1>(
      gdextension_interface::get_proc_address(
          GODOTTSX_ENGINE_OBJECT_HOST_INTERFACE_NAME));
  if (getter == nullptr) return result;
  const GodotTSXObjectHostV1 *host = getter();
#endif
  if (host == nullptr) return result;
  result.available = true;
  if (host->struct_size >=
      offsetof(GodotTSXObjectHostV1, capabilities) +
          sizeof(host->capabilities)) {
    result.capabilities = host->capabilities;
  }
  if (host->struct_size >=
      offsetof(GodotTSXObjectHostV1, godot_version_patch) +
          sizeof(host->godot_version_patch)) {
    result.godot_version_major = host->godot_version_major;
    result.godot_version_minor = host->godot_version_minor;
    result.godot_version_patch = host->godot_version_patch;
  }
  const uint64_t required_capabilities =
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
      GODOTTSX_OBJECT_HOST_CAPABILITY_EXPLICIT_NON_REF_DESTROY;
  if (host->struct_size < sizeof(GodotTSXObjectHostV1) ||
      host->abi_version != GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION ||
      (host->capabilities & required_capabilities) != required_capabilities ||
      host->build_fingerprint == nullptr ||
      std::strcmp(
          host->build_fingerprint,
          GODOTTSX_ENGINE_OBJECT_HOST_BUILD_FINGERPRINT) != 0 ||
#if GODOTTSX_PUBLIC_GDEXTENSION
      // Public GDExtension builds rely solely on Godot's forward-compatible
      // public C ABI (4.6+), so newer 4.x minor releases (4.7, 4.8, ...) are
      // valid hosts for a 4.6-targeted runtime binary.
      host->godot_version_major !=
          GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MAJOR ||
      host->godot_version_minor <
          GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MINOR ||
#else
      host->godot_version_major !=
          GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MAJOR ||
      host->godot_version_minor !=
          GODOTTSX_ENGINE_OBJECT_HOST_GODOT_MINOR ||
#endif
      host->open_session == nullptr || host->begin_close == nullptr ||
      host->finish_close == nullptr || host->resolve_class == nullptr ||
      host->construct == nullptr || host->abort_constructed == nullptr ||
      host->attach == nullptr ||
      host->lookup == nullptr || host->detach == nullptr ||
      host->destroy == nullptr || host->release_refcounted == nullptr ||
      host->release_retained_refcounted == nullptr ||
      host->query_binding_state == nullptr ||
      host->live_binding_count == nullptr ||
      host->callback_in_flight_count == nullptr ||
      host->construct_attached == nullptr) {
    return result;
  }
  result.host = host;
  result.abi_valid = true;
  return result;
}

const LoadedEngineObjectHost &loaded_engine_object_host() {
  static LoadedEngineObjectHost loaded;
  static std::once_flag once;
  std::call_once(once, []() { loaded = load_engine_object_host(); });
  return loaded;
}

#if GODOTTSX_ENABLE_TEST_PROBES
struct ObjectHostProbeState {
  std::atomic<uint64_t> native_free_count{0};
  std::atomic<uint64_t> ref_transition_count{0};
  std::atomic<uint64_t> referenced_count{0};
  std::atomic<uint64_t> unreferenced_count{0};
  std::atomic<void *> last_record{nullptr};
  std::atomic<void *> last_object{nullptr};
};

struct ObjectHostProbeRecord {
  uint64_t marker = 0;
};

void probe_enqueue_native_free(
    void *runtime,
    GodotTSXObjectRecordV1 record,
    GodotTSXEngineObjectV1 object) {
  ObjectHostProbeState *state = static_cast<ObjectHostProbeState *>(runtime);
  if (state == nullptr) return;
  state->last_record.store(record, std::memory_order_release);
  state->last_object.store(object, std::memory_order_release);
  state->native_free_count.fetch_add(1, std::memory_order_acq_rel);
}

void probe_enqueue_ref_transition(
    void *runtime,
    GodotTSXObjectRecordV1 record,
    uint8_t referenced) {
  ObjectHostProbeState *state = static_cast<ObjectHostProbeState *>(runtime);
  if (state == nullptr) return;
  state->last_record.store(record, std::memory_order_release);
  state->ref_transition_count.fetch_add(1, std::memory_order_acq_rel);
  (referenced != 0 ? state->referenced_count : state->unreferenced_count)
      .fetch_add(1, std::memory_order_acq_rel);
}

GodotTSXObjectHostCallbacksV1 probe_callbacks() {
  return {
      uint32_t(sizeof(GodotTSXObjectHostCallbacksV1)),
      GODOTTSX_ENGINE_OBJECT_HOST_ABI_VERSION,
      probe_enqueue_native_free,
      probe_enqueue_ref_transition,
  };
}

Dictionary make_probe_error(const String &code) {
  Dictionary report;
  report["ok"] = false;
  report["errorCode"] = code;
  return report;
}
#endif

} // namespace

const GodotTSXObjectHostV1 *godottsx_engine_object_host() {
  return loaded_engine_object_host().host;
}

GodotTSXEngineObjectHostClientSnapshot
godottsx_engine_object_host_client_snapshot() {
  const LoadedEngineObjectHost &loaded = loaded_engine_object_host();
  GodotTSXEngineObjectHostClientSnapshot snapshot;
  snapshot.available = loaded.available;
  snapshot.abi_valid = loaded.abi_valid;
  snapshot.capabilities = loaded.capabilities;
  snapshot.godot_version_major = loaded.godot_version_major;
  snapshot.godot_version_minor = loaded.godot_version_minor;
  snapshot.godot_version_patch = loaded.godot_version_patch;
  return snapshot;
}

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary godottsx_run_engine_object_host_probe(
    Object *external_object,
    const Ref<RefCounted> &external_refcounted) {
  const LoadedEngineObjectHost &loaded = loaded_engine_object_host();
  if (!loaded.available) return make_probe_error("object_host_unavailable");
  if (!loaded.abi_valid) return make_probe_error("object_host_abi_invalid");
  if (external_object == nullptr || external_refcounted.is_null()) {
    return make_probe_error("object_host_fixture_missing");
  }
  const GodotTSXObjectHostV1 *host = loaded.host;
  const GodotTSXObjectHostCallbacksV1 callbacks = probe_callbacks();
  Dictionary report;
  report["hostAvailable"] = true;
  report["abiValid"] = true;
  report["capabilities"] = int64_t(loaded.capabilities);
  report["godotVersionMajor"] = int64_t(loaded.godot_version_major);
  report["godotVersionMinor"] = int64_t(loaded.godot_version_minor);
  report["godotVersionPatch"] = int64_t(loaded.godot_version_patch);

  ObjectHostProbeState external_state;
  ObjectHostProbeRecord external_record{UINT64_C(0x45585445524E414C)};
  GodotTSXObjectHostSessionV1 external_session =
      host->open_session(&external_state, &callbacks);
  if (external_session == nullptr) {
    return make_probe_error("object_host_external_session_open_failed");
  }
  GodotTSXObjectRecordV1 external_actual = nullptr;
  GodotTSXObjectBindingStateV1 external_binding_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  void *external_owner = external_object->_owner;
  const uint32_t external_attach = host->attach(
      external_session,
      external_owner,
      &external_record,
      &external_actual,
      &external_binding_state);
  const bool external_lookup_match =
      host->lookup(external_session, external_owner) == &external_record;
  GodotTSXObjectBindingStateV1 external_query_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint32_t external_query = host->query_binding_state(
      external_session,
      external_owner,
      &external_record,
      &external_query_state);
  GodotTSXObjectBindingStateV1 external_stale_query_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint32_t external_stale_query = host->query_binding_state(
      external_session,
      external_owner,
      reinterpret_cast<GodotTSXObjectRecordV1>(uintptr_t(1)),
      &external_stale_query_state);
  const uint32_t external_begin_close = host->begin_close(external_session);
  const uint32_t external_early_finish = host->finish_close(external_session);
  const uint32_t external_detach = host->detach(
      external_session,
      external_owner,
      &external_record);
  const uint64_t external_live_after_detach =
      host->live_binding_count(external_session);
  const uint64_t external_in_flight_after_detach =
      host->callback_in_flight_count(external_session);
  const uint32_t external_finish = host->finish_close(external_session);

  report["externalAttachResult"] = int64_t(external_attach);
  report["externalLookupMatch"] = external_lookup_match;
  report["externalQueryResult"] = int64_t(external_query);
  report["externalQueryFlagsMatch"] =
      external_query_state.flags == external_binding_state.flags;
  report["externalStaleQueryResult"] = int64_t(external_stale_query);
  report["externalBeginCloseResult"] = int64_t(external_begin_close);
  report["externalEarlyFinishResult"] = int64_t(external_early_finish);
  report["externalDetachResult"] = int64_t(external_detach);
  report["externalLiveAfterDetach"] = int64_t(external_live_after_detach);
  report["externalInFlightAfterDetach"] =
      int64_t(external_in_flight_after_detach);
  report["externalFinishResult"] = int64_t(external_finish);
  report["externalNativeFreeCount"] = int64_t(
      external_state.native_free_count.load(std::memory_order_acquire));
  report["externalCallbackRecordMatch"] =
      external_state.last_record.load(std::memory_order_acquire) ==
      &external_record;
  report["externalBindingFlags"] = int64_t(external_binding_state.flags);
  report["externalReferenceCount"] =
      int64_t(external_binding_state.reference_count);

  ObjectHostProbeState ref_state;
  ObjectHostProbeRecord ref_record{UINT64_C(0x524546434F554E54)};
  Ref<RefCounted> controlled_refcounted;
  controlled_refcounted.instantiate();
  if (controlled_refcounted.is_null()) {
    return make_probe_error("object_host_ref_fixture_create_failed");
  }
  GodotTSXObjectHostSessionV1 ref_session =
      host->open_session(&ref_state, &callbacks);
  if (ref_session == nullptr) {
    return make_probe_error("object_host_ref_session_open_failed");
  }
  GodotTSXObjectRecordV1 ref_actual = nullptr;
  GodotTSXObjectBindingStateV1 ref_binding_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  RefCounted *ref_object = controlled_refcounted.ptr();
  const bool runtime_ref_retained = ref_object->reference();
  const uint32_t ref_attach = host->attach(
      ref_session,
      ref_object->_owner,
      &ref_record,
      &ref_actual,
      &ref_binding_state);
  {
    controlled_refcounted.unref();
    Ref<RefCounted> revived_reference(ref_object);
    revived_reference.unref();
  }
  const uint32_t ref_release = host->release_refcounted(
      ref_session,
      ref_object->_owner,
      &ref_record);
  const uint32_t ref_begin_close = host->begin_close(ref_session);
  const uint32_t ref_finish = host->finish_close(ref_session);
  report["refAttachResult"] = int64_t(ref_attach);
  report["refRuntimeRetained"] = runtime_ref_retained;
  report["refReleaseResult"] = int64_t(ref_release);
  report["refBeginCloseResult"] = int64_t(ref_begin_close);
  report["refFinishResult"] = int64_t(ref_finish);
  report["refTransitionCount"] = int64_t(
      ref_state.ref_transition_count.load(std::memory_order_acquire));
  report["referencedCount"] = int64_t(
      ref_state.referenced_count.load(std::memory_order_acquire));
  report["unreferencedCount"] = int64_t(
      ref_state.unreferenced_count.load(std::memory_order_acquire));
  report["refBindingFlags"] = int64_t(ref_binding_state.flags);
  report["refInitialReferenceCount"] =
      int64_t(ref_binding_state.reference_count);

  ObjectHostProbeState first_state;
  ObjectHostProbeState second_state;
  ObjectHostProbeRecord first_record{UINT64_C(0x4649525354524543)};
  ObjectHostProbeRecord duplicate_candidate{UINT64_C(0x4455504C49434154)};
  ObjectHostProbeRecord second_record{UINT64_C(0x5345434F4E445245)};
  GodotTSXObjectHostSessionV1 first_session =
      host->open_session(&first_state, &callbacks);
  GodotTSXObjectHostSessionV1 second_session =
      host->open_session(&second_state, &callbacks);
  if (first_session == nullptr || second_session == nullptr) {
    return make_probe_error("object_host_dual_session_open_failed");
  }
  GodotTSXEngineClassV1 object_class = host->resolve_class("Object");
  GodotTSXEngineObjectV1 constructed =
      host->construct(first_session, object_class);
  if (object_class == nullptr || constructed == nullptr) {
    return make_probe_error("object_host_construct_failed");
  }
  GodotTSXObjectRecordV1 first_actual = nullptr;
  GodotTSXObjectRecordV1 duplicate_actual = nullptr;
  GodotTSXObjectRecordV1 second_actual = nullptr;
  GodotTSXObjectBindingStateV1 first_binding_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  GodotTSXObjectBindingStateV1 duplicate_binding_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  GodotTSXObjectBindingStateV1 second_binding_state{
      uint32_t(sizeof(GodotTSXObjectBindingStateV1))};
  const uint32_t first_attach = host->attach(
      first_session,
      constructed,
      &first_record,
      &first_actual,
      &first_binding_state);
  const uint32_t duplicate_attach = host->attach(
      first_session,
      constructed,
      &duplicate_candidate,
      &duplicate_actual,
      &duplicate_binding_state);
  const uint32_t second_attach = host->attach(
      second_session,
      constructed,
      &second_record,
      &second_actual,
      &second_binding_state);
  const uint32_t engine_owned_reject = host->destroy(
      first_session,
      constructed,
      &first_record,
      GODOTTSX_OBJECT_OWNERSHIP_ENGINE);
  const uint32_t stale_record_reject = host->destroy(
      first_session,
      constructed,
      &duplicate_candidate,
      GODOTTSX_OBJECT_OWNERSHIP_JS);
  const uint32_t destroy_result = host->destroy(
      first_session,
      constructed,
      &first_record,
      GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT);
  const uint64_t first_live_after_destroy =
      host->live_binding_count(first_session);
  const uint64_t second_live_after_destroy =
      host->live_binding_count(second_session);
  const uint32_t first_begin_close = host->begin_close(first_session);
  const uint32_t second_begin_close = host->begin_close(second_session);
  const uint32_t first_finish = host->finish_close(first_session);
  const uint32_t second_finish = host->finish_close(second_session);

  report["firstAttachResult"] = int64_t(first_attach);
  report["duplicateAttachResult"] = int64_t(duplicate_attach);
  report["duplicateActualMatch"] = duplicate_actual == &first_record;
  report["secondAttachResult"] = int64_t(second_attach);
  report["engineOwnedRejectResult"] = int64_t(engine_owned_reject);
  report["staleRecordRejectResult"] = int64_t(stale_record_reject);
  report["destroyResult"] = int64_t(destroy_result);
  report["explicitDestroyResult"] = int64_t(destroy_result);
  report["firstLiveAfterDestroy"] = int64_t(first_live_after_destroy);
  report["secondLiveAfterDestroy"] = int64_t(second_live_after_destroy);
  report["firstNativeFreeCount"] = int64_t(
      first_state.native_free_count.load(std::memory_order_acquire));
  report["secondNativeFreeCount"] = int64_t(
      second_state.native_free_count.load(std::memory_order_acquire));
  report["firstCallbackRecordMatch"] =
      first_state.last_record.load(std::memory_order_acquire) == &first_record;
  report["secondCallbackRecordMatch"] =
      second_state.last_record.load(std::memory_order_acquire) == &second_record;
  report["firstBeginCloseResult"] = int64_t(first_begin_close);
  report["secondBeginCloseResult"] = int64_t(second_begin_close);
  report["firstFinishResult"] = int64_t(first_finish);
  report["secondFinishResult"] = int64_t(second_finish);

  bool ok =
      external_attach == GODOTTSX_OBJECT_HOST_ATTACH_CREATED &&
      external_actual == &external_record && external_lookup_match &&
      external_query == GODOTTSX_OBJECT_HOST_OK &&
      external_query_state.flags == external_binding_state.flags &&
      external_stale_query == GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH &&
      external_begin_close == GODOTTSX_OBJECT_HOST_OK &&
      external_early_finish == GODOTTSX_OBJECT_HOST_ERROR_LIVE_BINDINGS &&
      external_detach == GODOTTSX_OBJECT_HOST_OK &&
      external_live_after_detach == 0 &&
      external_in_flight_after_detach == 0 &&
      external_finish == GODOTTSX_OBJECT_HOST_OK &&
      external_state.native_free_count.load(std::memory_order_acquire) == 0 &&
      (external_binding_state.flags & GODOTTSX_OBJECT_BINDING_NODE) != 0 &&
      (external_binding_state.flags &
       GODOTTSX_OBJECT_BINDING_NODE_ATTACHED) == 0 &&
      external_binding_state.reference_count == 0 &&
      ref_attach == GODOTTSX_OBJECT_HOST_ATTACH_CREATED &&
      (ref_binding_state.flags & GODOTTSX_OBJECT_BINDING_REFCOUNTED) != 0 &&
      ref_binding_state.reference_count == 2 &&
      runtime_ref_retained &&
      ref_release == GODOTTSX_OBJECT_HOST_OK &&
      ref_begin_close == GODOTTSX_OBJECT_HOST_OK &&
      ref_finish == GODOTTSX_OBJECT_HOST_OK &&
      ref_state.referenced_count.load(std::memory_order_acquire) == 1 &&
      ref_state.unreferenced_count.load(std::memory_order_acquire) == 2 &&
      ref_state.native_free_count.load(std::memory_order_acquire) == 1 &&
      first_attach == GODOTTSX_OBJECT_HOST_ATTACH_CREATED &&
      duplicate_attach == GODOTTSX_OBJECT_HOST_ATTACH_EXISTING &&
      duplicate_actual == &first_record &&
      second_attach == GODOTTSX_OBJECT_HOST_ATTACH_CREATED &&
      engine_owned_reject == GODOTTSX_OBJECT_HOST_ERROR_OWNERSHIP_REJECTED &&
      stale_record_reject == GODOTTSX_OBJECT_HOST_ERROR_BINDING_MISMATCH &&
      destroy_result == GODOTTSX_OBJECT_HOST_OK &&
      first_live_after_destroy == 0 && second_live_after_destroy == 0 &&
      first_state.native_free_count.load(std::memory_order_acquire) == 1 &&
      second_state.native_free_count.load(std::memory_order_acquire) == 1 &&
      first_begin_close == GODOTTSX_OBJECT_HOST_OK &&
      second_begin_close == GODOTTSX_OBJECT_HOST_OK &&
      first_finish == GODOTTSX_OBJECT_HOST_OK &&
      second_finish == GODOTTSX_OBJECT_HOST_OK;
#if GODOTTSX_PUBLIC_GDEXTENSION
  const Dictionary public_ownership = godottsx_public_binding_ownership_probe();
  report["publicBindingOwnership"] = public_ownership;
  ok = ok && bool(public_ownership.get("ok", false));
#endif
  report["ok"] = ok;
  report["errorCode"] = ok ? "" : "object_host_probe_invariant_failed";
  return report;
}
#endif

} // namespace godot
