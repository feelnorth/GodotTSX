#include "jsbradge_engine_typed_host_client.h"
#include "jsbradge_build_config.h"

#include <godot_cpp/godot.hpp>

#include <atomic>
#include <mutex>

namespace godot {
namespace {

std::atomic<uint64_t> g_resolve_success_count{0};
std::atomic<uint64_t> g_resolve_reject_count{0};
std::atomic<uint64_t> g_call_success_count{0};
std::atomic<uint64_t> g_call_reject_count{0};
std::atomic<bool> g_probe_enabled{false};

struct LoadedEngineTypedHost {
  const JsBradgeEngineTypedHostV1 *host = nullptr;
  bool available = false;
  bool abi_valid = false;
  uint64_t capabilities = 0;
};

LoadedEngineTypedHost load_engine_typed_host() {
  LoadedEngineTypedHost result;
  if (gdextension_interface::get_proc_address == nullptr) return result;
  const auto getter = reinterpret_cast<JsBradgeGetEngineTypedHostV1>(
      gdextension_interface::get_proc_address(
          JSBRADGE_ENGINE_TYPED_HOST_INTERFACE_NAME));
  if (getter == nullptr) return result;
  const JsBradgeEngineTypedHostV1 *host = getter();
  if (host == nullptr) return result;
  result.available = true;
  if (host->struct_size >=
      offsetof(JsBradgeEngineTypedHostV1, capabilities) + sizeof(host->capabilities)) {
    result.capabilities = host->capabilities;
  }
  const uint64_t required_capabilities =
      JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_ARG_VOID |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_ARG_VOID |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_VOID |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_RETURN |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_RETURN |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_RETURN |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_BOOL_ARG_DISCARD |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_INT_ARG_DISCARD |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_FLOAT_ARG_DISCARD |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS |
      JSBRADGE_ENGINE_TYPED_CAPABILITY_STATIC_METHOD;
  if (host->abi_version != JSBRADGE_ENGINE_TYPED_HOST_ABI_VERSION ||
      host->struct_size < sizeof(JsBradgeEngineTypedHostV1) ||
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
  return result;
}

const LoadedEngineTypedHost &loaded_engine_typed_host() {
  static LoadedEngineTypedHost result;
  static std::once_flag once;
  static const LoadedEngineTypedHost disabled;
  if (!g_probe_enabled.load(std::memory_order_acquire)) return disabled;
  std::call_once(once, []() { result = load_engine_typed_host(); });
  return result;
}

} // namespace

void jsbradge_enable_engine_typed_host_client() {
  g_probe_enabled.store(true, std::memory_order_release);
}

const JsBradgeEngineTypedHostV1 *jsbradge_engine_typed_host() {
  return loaded_engine_typed_host().host;
}

JsBradgeEngineMethodHandleV1 jsbradge_resolve_engine_typed_method(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    JsBradgeEngineTypedSignatureV1 signature) {
  const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  if (host == nullptr || class_name == nullptr || method_name == nullptr) {
    g_resolve_reject_count.fetch_add(1, std::memory_order_relaxed);
    return nullptr;
  }
  JsBradgeEngineMethodHandleV1 method = host->resolve_method(
      class_name,
      method_name,
      method_hash,
      uint32_t(signature));
  (method != nullptr ? g_resolve_success_count : g_resolve_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return method;
}

JsBradgeEngineMethodHandleV1 jsbradge_resolve_engine_typed_method_descriptor(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash,
    const JsBradgeEngineTypedMethodDescriptorV1 &descriptor) {
  const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  if (host == nullptr || class_name == nullptr || method_name == nullptr) {
    g_resolve_reject_count.fetch_add(1, std::memory_order_relaxed);
    return nullptr;
  }
  JsBradgeEngineMethodHandleV1 method = host->resolve_method_descriptor(
      class_name,
      method_name,
      method_hash,
      &descriptor);
  (method != nullptr ? g_resolve_success_count : g_resolve_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return method;
}

bool jsbradge_call_engine_typed_bool_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    bool value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_bool_arg_void(method, object, value ? 1 : 0) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_int_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    int64_t value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_int_arg_void(method, object, value) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_float_arg_void(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    double value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_float_arg_void(method, object, value) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_bool_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    g_call_reject_count.fetch_add(1, std::memory_order_relaxed);
    return false;
  }
  g_call_success_count.fetch_add(1, std::memory_order_relaxed);
  return host->call_bool_return(method, object) != 0;
}

int64_t jsbradge_call_engine_typed_int_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    g_call_reject_count.fetch_add(1, std::memory_order_relaxed);
    return 0;
  }
  g_call_success_count.fetch_add(1, std::memory_order_relaxed);
  return host->call_int_return(method, object);
}

double jsbradge_call_engine_typed_float_return(
    JsBradgeEngineMethodHandleV1 method,
    void *object) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  if (host == nullptr || method == nullptr || object == nullptr) {
    g_call_reject_count.fetch_add(1, std::memory_order_relaxed);
    return 0.0;
  }
  g_call_success_count.fetch_add(1, std::memory_order_relaxed);
  return host->call_float_return(method, object);
}

bool jsbradge_call_engine_typed_bool_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    bool value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_bool_arg_discard(method, object, value ? 1 : 0) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_int_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    int64_t value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_int_arg_discard(method, object, value) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_float_arg_discard(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    double value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr && object != nullptr &&
      host->call_float_arg_discard(method, object, value) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

bool jsbradge_call_engine_typed_raw_ptrcall(
    JsBradgeEngineMethodHandleV1 method,
    void *object,
    const void **arguments,
    void *return_value) {
  static const JsBradgeEngineTypedHostV1 *host = jsbradge_engine_typed_host();
  const bool ok = host != nullptr && method != nullptr &&
      host->call_raw_ptrcall(method, object, arguments, return_value) != 0;
  (ok ? g_call_success_count : g_call_reject_count)
      .fetch_add(1, std::memory_order_relaxed);
  return ok;
}

JsBradgeEngineTypedHostClientSnapshot jsbradge_engine_typed_host_client_snapshot() {
  JsBradgeEngineTypedHostClientSnapshot snapshot;
  const LoadedEngineTypedHost &loaded = loaded_engine_typed_host();
  snapshot.probe_enabled = g_probe_enabled.load(std::memory_order_acquire);
  snapshot.available = loaded.available;
  snapshot.abi_valid = loaded.abi_valid;
  snapshot.capabilities = loaded.capabilities;
  snapshot.resolve_success_count = g_resolve_success_count.load(std::memory_order_relaxed);
  snapshot.resolve_reject_count = g_resolve_reject_count.load(std::memory_order_relaxed);
  snapshot.call_success_count = g_call_success_count.load(std::memory_order_relaxed);
  snapshot.call_reject_count = g_call_reject_count.load(std::memory_order_relaxed);
  return snapshot;
}

} // namespace godot
