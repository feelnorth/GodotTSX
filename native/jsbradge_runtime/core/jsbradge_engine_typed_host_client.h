#pragma once

#include "jsbradge_engine_typed_host_abi.h"

#include <cstdint>

namespace godot {

struct JsBradgeEngineTypedHostClientSnapshot {
  bool probe_enabled = false;
  bool available = false;
  bool abi_valid = false;
  uint64_t capabilities = 0;
  uint64_t resolve_success_count = 0;
  uint64_t resolve_reject_count = 0;
  uint64_t call_success_count = 0;
  uint64_t call_reject_count = 0;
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

JsBradgeEngineTypedHostClientSnapshot jsbradge_engine_typed_host_client_snapshot();

} // namespace godot
