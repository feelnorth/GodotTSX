#pragma once

#include "godottsx_build_config.h"
#include "godottsx_engine_object_host_abi.h"
#include "godottsx_engine_typed_host_abi.h"
#include <godot_cpp/godot.hpp>
#include <atomic>

#if GODOTTSX_V8_PUBLIC_TARGET
#define GODOTTSX_PUBLIC_GDEXTENSION 1
#else
#define GODOTTSX_PUBLIC_GDEXTENSION 0
#endif

namespace godot {

// An internal compatibility contract, implemented entirely using public ABI.
// No godottsx_* interface is looked up in the engine in this configuration.
const GodotTSXEngineTypedHostV1 *godottsx_public_typed_api();
const GodotTSXObjectHostV1 *godottsx_public_object_api();
#if GODOTTSX_PUBLIC_GDEXTENSION
namespace godottsx_public_typed {
const void *extract_ptrcall_binding(
    GodotTSXEngineMethodHandleV1 method_handle);
// The ABI table and the built-in raw client use the same provider operations.
uint8_t call_raw_ptrcall(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value);
uint8_t call_raw_ptrcall_with_binding_state(
    GodotTSXEngineMethodHandleV1 method_handle,
    GodotTSXEngineObjectPtrV1 object,
    const void **arguments,
    void *return_value,
    const GodotTSXEngineTypedPostCallTargetV1 *targets,
    uint32_t target_count);
} // namespace godottsx_public_typed
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
// Internal consumer of the arena's exact live, non-Ref Node binding proof.
// True means object_destroy was called, even if PREDELETE cancelled it.
bool godottsx_public_destroy_admitted_node(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineObjectV1 object);
// The caller must either enroll the newborn Node in its existing journal or
// finish the ancestry snapshot before publishing the receiver.
uint32_t godottsx_public_construct_attached_for_journal(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineClassV1 engine_class,
    GodotTSXObjectRecordV1 candidate, GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *state, bool &ancestry_deferred);
// Strong non-Ref constructors keep their wrapper root independently of Node
// ancestry. The provider still performs the complete construct/association
// transaction, but publishes the known initial detached state without the
// two ancestry ptrcalls used by the weak policy.
uint32_t godottsx_public_construct_attached_fresh_non_ref_node(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineClassV1 engine_class,
    GodotTSXObjectRecordV1 candidate, GodotTSXEngineObjectV1 *out_object,
    GodotTSXObjectBindingStateV1 *state);
// Direct generated constructors call this before the fresh non-Ref Node is
// exposed to V8. It publishes the known detached state without querying Node.
bool godottsx_public_attach_fresh_non_ref_node(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate, GodotTSXObjectBindingStateV1 *state);
// Attach a borrowed non-Ref Engine object whose concrete class is already
// resolved. Avoids redundant object_cast_to and Node ancestry ptrcalls when
// creating a new association, while preserving duplicate-attach semantics.
uint32_t godottsx_public_attach_borrowed_non_ref_object(
    GodotTSXObjectHostSessionV1 session, GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 candidate, GodotTSXObjectRecordV1 *actual,
    GodotTSXObjectBindingStateV1 *state, bool known_node);
// Query an Object's exposed ClassDB StringName via standard public GDExtension
// object_get_class_name without allocating a temporary UTF-32 String.
bool godottsx_public_object_get_class_name(
    GodotTSXEngineObjectV1 object,
    GDExtensionUninitializedStringNamePtr r_class_name);
// Read the Node attachment state through cached public GDExtension MethodBind
// ptrcalls. This does not materialize a godot-cpp Object wrapper.
bool godottsx_public_query_node_attached(
    GodotTSXEngineObjectV1 object, bool *out_attached);
// Query Node attachment for an already admitted owner-thread JS-owned Node
// association, hitting the main-thread binding cache without materializing a
// full GodotTSXObjectBindingStateV1 struct.
uint32_t godottsx_public_query_admitted_node_attached(
    GodotTSXObjectHostSessionV1 session,
    GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 expected,
    bool *out_attached);
bool godottsx_public_begin_main_thread_node_safepoint(
    GodotTSXObjectHostSessionV1 session,
    uint64_t &out_epoch);
uint32_t godottsx_public_query_admitted_node_attached_fast_mt(
    GodotTSXObjectHostSessionV1 session,
    uint64_t observed_epoch,
    GodotTSXEngineObjectV1 object,
    GodotTSXObjectRecordV1 expected,
    bool *out_attached);
struct GodotTSXMainThreadNodeVerifyEntryV1 {
  GodotTSXEngineObjectV1 object;
  GodotTSXObjectRecordV1 expected_record;
  uint8_t expected_attached;
  uint8_t preverified;
};
uint32_t godottsx_public_verify_admitted_nodes_unchanged_batch_mt(
    GodotTSXObjectHostSessionV1 session,
    uint64_t observed_epoch,
    const GodotTSXMainThreadNodeVerifyEntryV1 *entries,
    uint32_t count,
    bool *out_mismatch_known = nullptr,
    bool *out_mismatch_attached = nullptr,
    void **out_watched_scene_tree = nullptr,
    uint64_t *out_watched_remove_epoch = nullptr);
void godottsx_public_register_watched_scene_tree_mt(
    void *tree_owner, void *observer, bool (*connect_cb)(void *) = nullptr);
void godottsx_public_unregister_watched_scene_tree_mt(
    void *tree_owner, void *observer);
void godottsx_public_note_watched_scene_tree_node_removed_mt(
    void *tree_owner);
bool godottsx_public_check_scene_tree_in_tree_unchanged_mt(
    GodotTSXObjectHostSessionV1 session,
    uint64_t expected_unbind_epoch,
    void *expected_tree_owner,
    uint64_t expected_remove_epoch);
// Coalesce an immediate main-thread 1 -> 2 -> 1 RefCounted return bounce when
// a returned RefCounted object already has a live Runtime association and its
// temporary Ref<T> drops before re-entering V8.
bool godottsx_public_begin_transient_ref_return();
void godottsx_public_end_transient_ref_return();
void godottsx_public_begin_transient_ref_adopt_drop(GodotTSXEngineObjectV1 object);
void godottsx_public_end_transient_ref_adopt_drop();
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_HAS_FAST_OS_THREAD_ID
struct GodotTSXPublicMtTreeFastState {
  uint32_t main_os_thread_id = 0;
  bool watched_scene_tree_all_connected = false;
  void *watched_scene_tree = nullptr;
  uint64_t scene_tree_remove_epoch = 1;
  std::atomic<uint64_t> binding_unbind_epoch{1};
};
extern GodotTSXPublicMtTreeFastState g_godottsx_public_mt_tree_fast;
#endif
GDExtensionInterfaceGetProcAddress godottsx_public_initialize_binding_api(
    GDExtensionInterfaceGetProcAddress original,
    GDExtensionClassLibraryPtr library);
#if GODOTTSX_PUBLIC_GDEXTENSION
void godottsx_public_bind_scene_main_thread();
bool godottsx_public_is_node_ancestor_of(
    GodotTSXEngineObjectV1 candidate_ancestor,
    GodotTSXEngineObjectV1 descendant);
#endif
bool godottsx_public_shutdown_bindings();
void godottsx_public_shutdown_methods();
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_ENABLE_TEST_PROBES
class Dictionary;
Dictionary godottsx_public_binding_ownership_probe();
#endif

} // namespace godot
