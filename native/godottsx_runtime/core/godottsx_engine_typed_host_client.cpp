#include "godottsx_engine_typed_host_client.h"
#include "godottsx_public_gdextension.h"
#include "godottsx_build_config.h"

#include <godot_cpp/godot.hpp>

#include <atomic>
#include <mutex>

namespace godot {
namespace {

std::atomic<uint64_t> g_resolve_success_count{0};
std::atomic<uint64_t> g_resolve_reject_count{0};
#if GODOTTSX_ENABLE_TEST_PROBES
std::atomic<uint64_t> g_call_success_count{0};
#endif
std::atomic<uint64_t> g_call_reject_count{0};
std::atomic<bool> g_probe_enabled{false};
thread_local GodotTSXEngineTypedPostCallContextV1 *g_post_call_context = nullptr;

inline void note_engine_typed_host_call_result(bool ok) {
#if GODOTTSX_ENABLE_TEST_PROBES
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
#else
  if (!ok) g_call_reject_count.fetch_add(1, std::memory_order_relaxed);
#endif
}

struct LoadedEngineTypedHost {
  const GodotTSXEngineTypedHostV1 *host = nullptr;
  bool available = false;
  bool abi_valid = false;
  bool fused_post_call_available = false;
  bool fixed_vararg_string_name_available = false;
  uint64_t capabilities = 0;
};

LoadedEngineTypedHost load_engine_typed_host() {
  LoadedEngineTypedHost result;
#if GODOTTSX_PUBLIC_GDEXTENSION
  const GodotTSXEngineTypedHostV1 *host = godottsx_public_typed_api();
#else
  if (gdextension_interface::get_proc_address == nullptr) return result;
  const auto getter = reinterpret_cast<GodotTSXGetEngineTypedHostV1>(
      gdextension_interface::get_proc_address(
          GODOTTSX_ENGINE_TYPED_HOST_INTERFACE_NAME));
  if (getter == nullptr) return result;
  const GodotTSXEngineTypedHostV1 *host = getter();
#endif
  if (host == nullptr) return result;
  result.available = true;
  if (host->struct_size >=
      offsetof(GodotTSXEngineTypedHostV1, capabilities) + sizeof(host->capabilities)) {
    result.capabilities = host->capabilities;
  }
  const uint64_t required_capabilities =
      GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_VOID |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_VOID |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_VOID |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_RETURN |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_RETURN |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_RETURN |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_BOOL_ARG_DISCARD |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_INT_ARG_DISCARD |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_DISCARD |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS |
      GODOTTSX_ENGINE_TYPED_CAPABILITY_STATIC_METHOD;
  if (host->abi_version != GODOTTSX_ENGINE_TYPED_HOST_ABI_VERSION ||
      host->struct_size < offsetof(GodotTSXEngineTypedHostV1, resolve_vararg_method) ||
      (host->capabilities & required_capabilities) != required_capabilities ||
      host->resolve_method == nullptr ||
      host->call_bool_arg_void == nullptr ||
      host->call_int_arg_void == nullptr ||
      host->call_float_arg_void == nullptr ||
      host->call_bool_return == nullptr ||
      host->call_int_return == nullptr ||
      host->call_float_return == nullptr ||
      host->call_bool_arg_discard == nullptr ||
      host->call_int_arg_discard == nullptr ||
      host->call_float_arg_discard == nullptr ||
      host->resolve_method_descriptor == nullptr ||
      host->call_raw_ptrcall == nullptr) {
    return result;
  }
  result.host = host;
  result.abi_valid = true;
  result.fused_post_call_available =
      (host->capabilities &
          GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE) != 0 &&
      host->struct_size >=
          offsetof(GodotTSXEngineTypedHostV1, call_raw_ptrcall_with_binding_state) +
              sizeof(host->call_raw_ptrcall_with_binding_state) &&
      host->call_raw_ptrcall_with_binding_state != nullptr;
  result.fixed_vararg_string_name_available =
      (host->capabilities &
          GODOTTSX_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME) != 0 &&
      host->struct_size >=
          offsetof(GodotTSXEngineTypedHostV1, call_fixed_vararg_string_name) +
              sizeof(host->call_fixed_vararg_string_name) &&
      host->resolve_vararg_method != nullptr &&
      host->call_fixed_vararg_string_name != nullptr;
  return result;
}

std::atomic<const LoadedEngineTypedHost *> g_loaded_engine_typed_host_fast{nullptr};

const LoadedEngineTypedHost &loaded_engine_typed_host() {
  if (const LoadedEngineTypedHost *cached =
          g_loaded_engine_typed_host_fast.load(std::memory_order_acquire)) {
    return *cached;
  }
  static LoadedEngineTypedHost result;
  static std::once_flag once;
  static const LoadedEngineTypedHost disabled;
  if (!g_probe_enabled.load(std::memory_order_acquire)) return disabled;
  std::call_once(once, []() { result = load_engine_typed_host(); });
  g_loaded_engine_typed_host_fast.store(&result, std::memory_order_release);
  return result;
}

} // namespace

void godottsx_enable_engine_typed_host_client() {
  g_probe_enabled.store(true, std::memory_order_release);
}

const GodotTSXEngineTypedHostV1 *godottsx_engine_typed_host() {
  return loaded_engine_typed_host().host;
}

GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedSignatureV1 signature) {
  const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  if (host == nullptr || class_name == nullptr || method_name == nullptr) {
    g_resolve_reject_count.fetch_add(1, std::memory_order_relaxed);
    return nullptr;
  }
  GodotTSXEngineMethodHandleV1 method = host->resolve_method(
      class_name,
      method_name,
      method_hash,
      uint32_t(signature));
  (method != nullptr ? g_resolve_success_count : g_resolve_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return method;
}

GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 &descriptor) {
  const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  if (host == nullptr || class_name == nullptr || method_name == nullptr) {
    g_resolve_reject_count.fetch_add(1, std::memory_order_relaxed);
    return nullptr;
  }
  GodotTSXEngineMethodHandleV1 method = host->resolve_method_descriptor(
      class_name,
      method_name,
      method_hash,
      &descriptor);
  (method != nullptr ? g_resolve_success_count : g_resolve_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return method;
}

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
const void *godottsx_pre_resolve_v8_fast_ptrcall_target(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedSignatureV1 signature) {
#if GODOTTSX_PUBLIC_GDEXTENSION && !GODOTTSX_DIRECT_GDEXTENSION_CALL
  const GodotTSXEngineMethodHandleV1 handle = godottsx_resolve_engine_typed_method(
      class_name,
      method_name,
      method_hash,
      signature);
  return godottsx_public_typed::extract_ptrcall_binding(handle);
#else
  (void)class_name;
  (void)method_name;
  (void)method_hash;
  (void)signature;
  return nullptr;
#endif
}

const void *godottsx_pre_resolve_v8_fast_ptrcall_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const GodotTSXEngineTypedMethodDescriptorV1 &descriptor) {
#if GODOTTSX_PUBLIC_GDEXTENSION && !GODOTTSX_DIRECT_GDEXTENSION_CALL
  const GodotTSXEngineMethodHandleV1 handle =
      godottsx_resolve_engine_typed_method_descriptor(
          class_name,
          method_name,
          method_hash,
          descriptor);
  return godottsx_public_typed::extract_ptrcall_binding(handle);
#else
  (void)class_name;
  (void)method_name;
  (void)method_hash;
  (void)descriptor;
  return nullptr;
#endif
}

void godottsx_note_v8_fast_ptrcall_success() {
  note_engine_typed_host_call_result(true);
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

bool godottsx_call_engine_typed_bool_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    bool value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_bool_arg_void(method, object, value ? 1 : 0) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_int_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    int64_t value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_int_arg_void(method, object, value) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_float_arg_void(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    double value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_float_arg_void(method, object, value) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_bool_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    note_engine_typed_host_call_result(false);
    return false;
  }
  const bool result = host->call_bool_return(method, object) != 0;
  note_engine_typed_host_call_result(true);
  return result;
}

int64_t godottsx_call_engine_typed_int_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    note_engine_typed_host_call_result(false);
    return 0;
  }
  const int64_t result = host->call_int_return(method, object);
  note_engine_typed_host_call_result(true);
  return result;
}

double godottsx_call_engine_typed_float_return(
    GodotTSXEngineMethodHandleV1 method,
    void *object) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    note_engine_typed_host_call_result(false);
    return 0.0;
  }
  const double result = host->call_float_return(method, object);
  note_engine_typed_host_call_result(true);
  return result;
}

bool godottsx_call_engine_typed_bool_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    bool value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_bool_arg_discard(method, object, value ? 1 : 0) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_int_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    int64_t value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_int_arg_discard(method, object, value) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_float_arg_discard(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    double value) {
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_float_arg_discard(method, object, value) != 0;
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_raw_ptrcall(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value) {
#if !(GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED)
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
#endif
  bool ok = false;
  if (
#if !(GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED)
      host != nullptr &&
#endif
      method != nullptr &&
      g_post_call_context != nullptr &&
      g_post_call_context->enabled &&
      !g_post_call_context->consumed &&
      g_post_call_context->targets != nullptr &&
      g_post_call_context->target_count > 0
#if !(GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED)
      && host->call_raw_ptrcall_with_binding_state != nullptr
#endif
      ) {
    // Consume before entering the native ptrcall.  A nested/re-entrant raw
    // call therefore cannot accidentally use the outer target list.
    g_post_call_context->consumed = true;
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    // Resolution has already checked the built-in provider and the method.
    ok = godottsx_public_typed::call_raw_ptrcall_with_binding_state(
#else
    ok = host->call_raw_ptrcall_with_binding_state(
#endif
             method,
             object,
             arguments,
             return_value,
             g_post_call_context->targets,
             g_post_call_context->target_count) != 0;
    g_post_call_context->fused_completed = ok;
  } else {
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
    ok = godottsx_public_typed::call_raw_ptrcall(method, object, arguments, return_value) != 0;
#else
    ok = host != nullptr && method != nullptr &&
        host->call_raw_ptrcall(method, object, arguments, return_value) != 0;
#endif
  }
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_call_engine_typed_raw_ptrcall_unfused(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value) {
#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  const bool ok = godottsx_public_typed::call_raw_ptrcall(method, object, arguments, return_value) != 0;
#else
  static const GodotTSXEngineTypedHostV1 *host = godottsx_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr &&
      host->call_raw_ptrcall(method, object, arguments, return_value) != 0;
#endif
  note_engine_typed_host_call_result(ok);
  return ok;
}

bool godottsx_engine_typed_host_supports_fused_post_call() {
  return loaded_engine_typed_host().fused_post_call_available;
}

bool godottsx_engine_typed_host_supports_fixed_vararg_string_name() {
  return loaded_engine_typed_host().fixed_vararg_string_name_available;
}

GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_vararg_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    GodotTSXEngineTypedVarargSignatureV1 signature) {
  const LoadedEngineTypedHost &loaded = loaded_engine_typed_host();
  if (!loaded.fixed_vararg_string_name_available ||
      class_name == nullptr || method_name == nullptr) {
    g_resolve_reject_count.fetch_add(1, std::memory_order_relaxed);
    return nullptr;
  }
  const GodotTSXEngineMethodHandleV1 method = loaded.host->resolve_vararg_method(
      class_name, method_name, method_hash, uint32_t(signature));
  (method != nullptr ? g_resolve_success_count : g_resolve_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return method;
}

bool godottsx_call_engine_typed_fixed_vararg_string_name(
    GodotTSXEngineMethodHandleV1 method,
    void *object,
    const void *argument,
    int64_t *int_return) {
  static const LoadedEngineTypedHost &loaded = loaded_engine_typed_host();
  const bool invoked = loaded.fixed_vararg_string_name_available &&
      method != nullptr && object != nullptr && argument != nullptr &&
      loaded.host->call_fixed_vararg_string_name(
          method, object, argument, int_return) != 0;
  note_engine_typed_host_call_result(invoked);
  return invoked;
}

void godottsx_push_engine_typed_post_call_context(
    GodotTSXEngineTypedPostCallContextV1 *context) {
  if (context == nullptr) return;
  context->previous = g_post_call_context;
  g_post_call_context = context;
}

void godottsx_pop_engine_typed_post_call_context(
    GodotTSXEngineTypedPostCallContextV1 *context) {
  if (context == nullptr || g_post_call_context != context) return;
  g_post_call_context = context->previous;
  context->previous = nullptr;
}

GodotTSXEngineTypedHostClientSnapshot godottsx_engine_typed_host_client_snapshot() {
  GodotTSXEngineTypedHostClientSnapshot snapshot;
  const LoadedEngineTypedHost &loaded = loaded_engine_typed_host();
  snapshot.probe_enabled = g_probe_enabled.load(std::memory_order_acquire);
  snapshot.available = loaded.available;
  snapshot.abi_valid = loaded.abi_valid;
  snapshot.call_success_counter_enabled = GODOTTSX_ENABLE_TEST_PROBES != 0;
  snapshot.capabilities = loaded.capabilities;
  snapshot.resolve_success_count = g_resolve_success_count.load(std::memory_order_relaxed);
  snapshot.resolve_reject_count = g_resolve_reject_count.load(std::memory_order_relaxed);
#if GODOTTSX_ENABLE_TEST_PROBES
  snapshot.call_success_count = g_call_success_count.load(std::memory_order_relaxed);
#endif
  snapshot.call_reject_count = g_call_reject_count.load(std::memory_order_relaxed);
  return snapshot;
}

} // namespace godot
