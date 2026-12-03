#pragma once

#include "jsbradge_build_config.h"
#include "jsbradge_engine_object_host_abi.h"
#include "jsbradge_engine_typed_host_abi.h"
#include <godot_cpp/godot.hpp>
#include <atomic>

#if JSBRADGE_V8_PUBLIC_TARGET
#define JSBRADGE_PUBLIC_GDEXTENSION 1
#else
#define JSBRADGE_PUBLIC_GDEXTENSION 0
#endif

namespace godot {

// An internal compatibility contract, implemented entirely using public ABI.
// No jsbradge_* interface is looked up in the engine in this configuration.
const JsBradgeEngineTypedHostV1 *jsbradge_public_typed_api();
const JsBradgeObjectHostV1 *jsbradge_public_object_api();
#if JSBRADGE_PUBLIC_GDEXTENSION
namespace jsbradge_public_typed {
// The ABI table and the built-in raw client use the same provider operations.
uint8_t call_raw_ptrcall(
    JsBradgeEngineMethodHandleV1 method_handle,
    JsBradgeEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value);
uint8_t call_raw_ptrcall_with_binding_state(
    JsBradgeEngineMethodHandleV1 method_handle,
    JsBradgeEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value,
    const JsBradgeEngineTypedPostCallTargetV1 *targets,
    uint32_t target_count);
} // namespace jsbradge_public_typed
#endif
#if JSBRADGE_PUBLIC_GDEXTENSION && JSBRADGE_NATIVE_CALL_SPEED
// Internal consumer of the arena's exact live, non-Ref Node binding proof.
// True means object_destroy was called, even if PREDELETE cancelled it.
bool jsbradge_public_destroy_admitted_node(
    JsBradgeObjectHostSessionV1 session, JsBradgeEngineObjectV1 object);
// The caller must either enroll the newborn Node in its existing journal or
// finish the ancestry snapshot before publishing the receiver.
uint32_t jsbradge_public_construct_attached_for_journal(
    JsBradgeObjectHostSessionV1 session, JsBradgeEngineClassV1 engine_class,
    JsBradgeObjectRecordV1 candidate, JsBradgeEngineObjectV1 *out_object,
    JsBradgeObjectBindingStateV1 *state, bool &ancestry_deferred);
// Strong non-Ref constructors keep their wrapper root independently of Node
// ancestry. The provider still performs the complete construct/association
// transaction, but publishes the known initial detached state without the
// two ancestry ptrcalls used by the weak policy.
uint32_t jsbradge_public_construct_attached_fresh_non_ref_node(
    JsBradgeObjectHostSessionV1 session, JsBradgeEngineClassV1 engine_class,
    JsBradgeObjectRecordV1 candidate, JsBradgeEngineObjectV1 *out_object,
    JsBradgeObjectBindingStateV1 *state);
// Direct generated constructors call this before the fresh non-Ref Node is
// exposed to V8. It publishes the known detached state without querying Node.
bool jsbradge_public_attach_fresh_non_ref_node(
    JsBradgeObjectHostSessionV1 session, JsBradgeEngineObjectV1 object,
    JsBradgeObjectRecordV1 candidate, JsBradgeObjectBindingStateV1 *state);
// Attach a borrowed non-Ref Engine object whose concrete class is already
// resolved. Avoids redundant object_cast_to and Node ancestry ptrcalls when
// creating a new association, while preserving duplicate-attach semantics.
uint32_t jsbradge_public_attach_borrowed_non_ref_object(
    JsBradgeObjectHostSessionV1 session, JsBradgeEngineObjectV1 object,
    JsBradgeObjectRecordV1 candidate, JsBradgeObjectRecordV1 *actual,
    JsBradgeObjectBindingStateV1 *state, bool known_node);
// Query an Object's exposed ClassDB StringName via standard public GDExtension
// object_get_class_name without allocating a temporary UTF-32 String.
bool jsbradge_public_object_get_class_name(
    JsBradgeEngineObjectV1 object,
    GDExtensionUninitializedStringNamePtr r_class_name);
// Read the Node attachment state through cached public GDExtension MethodBind
// ptrcalls. This does not materialize a godot-cpp Object wrapper.
bool jsbradge_public_query_node_attached(
    JsBradgeEngineObjectV1 object, bool *out_attached);
// Query Node attachment for an already admitted owner-thread JS-owned Node
// association, hitting the main-thread binding cache without materializing a
// full JsBradgeObjectBindingStateV1 struct.
uint32_t jsbradge_public_query_admitted_node_attached(
    JsBradgeObjectHostSessionV1 session,
    JsBradgeEngineObjectV1 object,
    JsBradgeObjectRecordV1 expected,
    bool *out_attached);
bool jsbradge_public_begin_main_thread_node_safepoint(
    JsBradgeObjectHostSessionV1 session,
    uint64_t &out_epoch);
uint32_t jsbradge_public_query_admitted_node_attached_fast_mt(
    JsBradgeObjectHostSessionV1 session,
    uint64_t observed_epoch,
    JsBradgeEngineObjectV1 object,
    JsBradgeObjectRecordV1 expected,
    bool *out_attached);
struct JsBradgeMainThreadNodeVerifyEntryV1 {
  JsBradgeEngineObjectV1 object;
  JsBradgeObjectRecordV1 expected_record;
  uint8_t expected_attached;
  uint8_t preverified;
};
uint32_t jsbradge_public_verify_admitted_nodes_unchanged_batch_mt(
    JsBradgeObjectHostSessionV1 session,
    uint64_t observed_epoch,
    const JsBradgeMainThreadNodeVerifyEntryV1 *entries,
    uint32_t count,
    bool *out_mismatch_known = nullptr,
    bool *out_mismatch_attached = nullptr,
    void **out_watched_scene_tree = nullptr,
    uint64_t *out_watched_remove_epoch = nullptr);
void jsbradge_public_register_watched_scene_tree_mt(
    void *tree_owner, void *observer, bool (*connect_cb)(void *) = nullptr);
void jsbradge_public_unregister_watched_scene_tree_mt(
    void *tree_owner, void *observer);
void jsbradge_public_note_watched_scene_tree_node_removed_mt(
    void *tree_owner);
bool jsbradge_public_check_scene_tree_in_tree_unchanged_mt(
    JsBradgeObjectHostSessionV1 session,
    uint64_t expected_unbind_epoch,
    void *expected_tree_owner,
    uint64_t expected_remove_epoch);
// Coalesce an immediate main-thread 1 -> 2 -> 1 RefCounted return bounce when
// a returned RefCounted object already has a live Runtime association and its
// temporary Ref<T> drops before re-entering V8.
bool jsbradge_public_begin_transient_ref_return();
void jsbradge_public_end_transient_ref_return();
void jsbradge_public_begin_transient_ref_adopt_drop(JsBradgeEngineObjectV1 object);
void jsbradge_public_end_transient_ref_adopt_drop();
#endif
#if JSBRADGE_PUBLIC_GDEXTENSION && JSBRADGE_HAS_FAST_OS_THREAD_ID
struct JsBradgePublicMtTreeFastState {
  uint32_t main_os_thread_id = 0;
  bool watched_scene_tree_all_connected = false;
  void *watched_scene_tree = nullptr;
  uint64_t scene_tree_remove_epoch = 1;
  std::atomic<uint64_t> binding_unbind_epoch{1};
};
extern JsBradgePublicMtTreeFastState g_jsbradge_public_mt_tree_fast;
#endif
GDExtensionInterfaceGetProcAddress jsbradge_public_initialize_binding_api(
    GDExtensionInterfaceGetProcAddress original,
    GDExtensionClassLibraryPtr library);
#if JSBRADGE_PUBLIC_GDEXTENSION
void jsbradge_public_bind_scene_main_thread();
#endif
bool jsbradge_public_shutdown_bindings();
void jsbradge_public_shutdown_methods();
#if JSBRADGE_PUBLIC_GDEXTENSION && JSBRADGE_ENABLE_TEST_PROBES
class Dictionary;
Dictionary jsbradge_public_binding_ownership_probe();
#endif

} // namespace godot
