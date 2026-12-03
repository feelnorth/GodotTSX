#pragma once

#include "jsbradge_engine_typed_host_abi.h"

#include <cstdint>

namespace godot {

struct JsBradgeEngineTypedHostClientSnapshot {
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
struct JsBradgeEngineTypedPostCallContextV1 {
  const JsBradgeEngineTypedPostCallTargetV1 *targets = nullptr;
  uint32_t target_count = 0;
  bool enabled = false;
  bool consumed = false;
  bool fused_completed = false;
  JsBradgeEngineTypedPostCallContextV1 *previous = nullptr;
};

void jsbradge_enable_engine_typed_host_client();
const JsBradgeEngineTypedHostV1 *jsbradge_engine_typed_host();

JsBradgeEngineMethodHandleV1 jsbradge_resolve_engine_typed_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    JsBradgeEngineTypedSignatureV1 signature);
JsBradgeEngineMethodHandleV1 jsbradge_resolve_engine_typed_method_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const JsBradgeEngineTypedMethodDescriptorV1 &descriptor);

bool jsbradge_call_engine_typed_bool_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    bool value);
bool jsbradge_call_engine_typed_int_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    int64_t value);
bool jsbradge_call_engine_typed_float_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    double value);
bool jsbradge_call_engine_typed_bool_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object);
int64_t jsbradge_call_engine_typed_int_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object);
double jsbradge_call_engine_typed_float_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object);
bool jsbradge_call_engine_typed_bool_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    bool value);
bool jsbradge_call_engine_typed_int_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    int64_t value);
bool jsbradge_call_engine_typed_float_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    double value);
bool jsbradge_call_engine_typed_raw_ptrcall(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value);
// Scalar thunks have no object targets and do not establish a fused post-call
// context.  This entry keeps the same Host ABI call but deliberately does not
// inspect the caller's TLS fused context (which may belong to an outer
// re-entrant call).
bool jsbradge_call_engine_typed_raw_ptrcall_unfused(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value);

bool jsbradge_engine_typed_host_supports_fused_post_call();
bool jsbradge_engine_typed_host_supports_fixed_vararg_string_name();
JsBradgeEngineMethodHandleV1 jsbradge_resolve_engine_typed_vararg_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    JsBradgeEngineTypedVarargSignatureV1 signature);
bool jsbradge_call_engine_typed_fixed_vararg_string_name(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    const void *argument,
    int64_t *int_return);
void jsbradge_push_engine_typed_post_call_context(
    JsBradgeEngineTypedPostCallContextV1 *context);
void jsbradge_pop_engine_typed_post_call_context(
    JsBradgeEngineTypedPostCallContextV1 *context);

JsBradgeEngineTypedHostClientSnapshot jsbradge_engine_typed_host_client_snapshot();

} // namespace godot
