#pragma once

#include "godottsx_engine_typed_host_abi.h"

#include <cstdint>

namespace godot {

struct GodotTSXEngineTypedHostClientSnapshot {
  bool probe_enabled = false;
  bool available = false;
  bool abi_valid = false;
  bool call_success_counter_enabled = false;
  uint64_t capabilities = 0;
  uint64_t resolve_success_count = 0;
  uint64_t resolve_reject_count = 0;
  uint64_t call_success_count = 0;
  uint64_t call_reject_count = 0;
};

// Runtime-local scope carried around one generated raw ptrcall.  The Host
// never retains this address; it is consumed synchronously by the first
// matching raw ptrcall and nested/re-entrant calls fall back to the ordinary
// entry.
struct GodotTSXEngineTypedPostCallContextV1 {
  const GodotTSXEngineTypedPostCallTargetV1 *targets = nullptr;
  uint32_t target_count = 0;
  bool enabled = false;
  bool consumed = false;
  bool fused_completed = false;
  GodotTSXEngineTypedPostCallContextV1 *previous = nullptr;
};

void godottsx_enable_engine_typed_host_client();
const GodotTSXEngineTypedHostV1 *godottsx_engine_typed_host();

GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedSignatureV1 signature);
GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 &descriptor);
const void *godottsx_pre_resolve_v8_fast_ptrcall_target(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedSignatureV1 signature);
const void *godottsx_pre_resolve_v8_fast_ptrcall_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 &descriptor);
void godottsx_note_v8_fast_ptrcall_success();

bool godottsx_call_engine_typed_bool_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    bool value);
bool godottsx_call_engine_typed_int_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    int64_t value);
bool godottsx_call_engine_typed_float_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    double value);
bool godottsx_call_engine_typed_bool_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object);
int64_t godottsx_call_engine_typed_int_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object);
double godottsx_call_engine_typed_float_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object);
bool godottsx_call_engine_typed_bool_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    bool value);
bool godottsx_call_engine_typed_int_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    int64_t value);
bool godottsx_call_engine_typed_float_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    double value);
bool godottsx_call_engine_typed_raw_ptrcall(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value);
// Scalar thunks have no object targets and do not establish a fused post-call
// context.  This entry keeps the same Host ABI call but deliberately does not
// inspect the caller's TLS fused context (which may belong to an outer
// re-entrant call).
bool godottsx_call_engine_typed_raw_ptrcall_unfused(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value);

bool godottsx_engine_typed_host_supports_fused_post_call();
bool godottsx_engine_typed_host_supports_fixed_vararg_string_name();
GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_vararg_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedVarargSignatureV1 signature);
bool godottsx_call_engine_typed_fixed_vararg_string_name(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void *argument,
    int64_t *int_return);
void godottsx_push_engine_typed_post_call_context(
    GodotTSXEngineTypedPostCallContextV1 *context);
void godottsx_pop_engine_typed_post_call_context(
    GodotTSXEngineTypedPostCallContextV1 *context);

GodotTSXEngineTypedHostClientSnapshot godottsx_engine_typed_host_client_snapshot();

} // namespace godot
