#include "ohos_jsvm_runtime.h"

#include <atomic>
#include <cstring>
#include <memory>
#include <mutex>
#include <thread>
#include <utility>

#if defined(__OHOS__)
#include <hilog/log.h>
#include <pthread.h>
#elif !defined(_WIN32)
#include <pthread.h>
#endif

namespace {

std::atomic<godot::GodotTSXStaticAotDispatchFn> g_static_aot_dispatch{nullptr};
std::atomic<uint32_t> g_static_aot_slot_mask{0u};
std::atomic<uint64_t> g_static_aot_const_key{0ull};

#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
std::once_flag g_ohos_jsvm_init_once;
JSVM_Status g_ohos_jsvm_init_status = JSVM_OK;
#endif

void log_ohos_runtime_info(const char *msg) noexcept {
#if defined(__OHOS__)
  OH_LOG_Print(LOG_APP, LOG_INFO, 0xD003B00, "GodotTSX_JSVM", "%{public}s", msg ? msg : "");
#else
  (void)msg;
#endif
}

} // namespace

extern "C" void godottsx_register_static_aot_module_c(
    void *dispatch_fn,
    uint32_t slot_mask,
    uint64_t const_key) noexcept {
  g_static_aot_dispatch.store(
      reinterpret_cast<godot::GodotTSXStaticAotDispatchFn>(dispatch_fn),
      std::memory_order_release);
  g_static_aot_slot_mask.store(slot_mask, std::memory_order_release);
  g_static_aot_const_key.store(const_key, std::memory_order_release);
}

namespace godot {

OhosJsvmRuntime::~OhosJsvmRuntime() {
  dispose();
}

bool OhosJsvmRuntime::initialize() {
  if (initialized_) {
    return true;
  }
#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
  std::call_once(g_ohos_jsvm_init_once, []() {
    // 不传任何强制申请可执行内存的 JIT flag，100% 兼容鸿蒙手机端无 RUN_DYN_CODE 权限的 jitless 安全沙箱
    JSVM_InitOptions init_opts{};
    init_opts.argc = nullptr;
    init_opts.argv = nullptr;
    init_opts.removeFlags = false;
    init_opts.ignoreUnrecognizedFlags = true;
    g_ohos_jsvm_init_status = OH_JSVM_Init(&init_opts);
  });
  if (g_ohos_jsvm_init_status != JSVM_OK) {
    return false;
  }

  JSVM_CreateVMOptions vm_opts{};
  vm_opts.maxOldGenerationSize = 256u * 1024u * 1024u;
  vm_opts.maxYoungGenerationSize = 16u * 1024u * 1024u;
  if (OH_JSVM_CreateVm(&vm_opts, &vm_) != JSVM_OK || vm_ == nullptr) {
    vm_ = nullptr;
    return false;
  }
  if (OH_JSVM_OpenVMScope(vm_, &vm_scope_) != JSVM_OK) {
    OH_JSVM_DestroyVm(vm_);
    vm_ = nullptr;
    return false;
  }
  if (OH_JSVM_CreateEnv(vm_, 0, nullptr, &env_) != JSVM_OK || env_ == nullptr) {
    OH_JSVM_CloseVMScope(vm_, vm_scope_);
    vm_scope_ = nullptr;
    OH_JSVM_DestroyVm(vm_);
    vm_ = nullptr;
    return false;
  }
  if (OH_JSVM_OpenEnvScope(env_, &env_scope_) != JSVM_OK) {
    OH_JSVM_DestroyEnv(env_);
    env_ = nullptr;
    OH_JSVM_CloseVMScope(vm_, vm_scope_);
    vm_scope_ = nullptr;
    OH_JSVM_DestroyVm(vm_);
    vm_ = nullptr;
    return false;
  }

  if (!install_core_bridge_globals()) {
    dispose();
    return false;
  }
  initialized_ = true;
  log_ohos_runtime_info("GodotTSX HarmonyOS NEXT JSVM-API (jitless + TS2CPP ARM64) initialized.");
  return true;
#else
  return false;
#endif
}

void OhosJsvmRuntime::dispose() noexcept {
#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
  if (env_ != nullptr && env_scope_ != nullptr) {
    (void)OH_JSVM_CloseEnvScope(env_, env_scope_);
    env_scope_ = nullptr;
  }
  if (env_ != nullptr) {
    (void)OH_JSVM_DestroyEnv(env_);
    env_ = nullptr;
  }
  if (vm_ != nullptr && vm_scope_ != nullptr) {
    (void)OH_JSVM_CloseVMScope(vm_, vm_scope_);
    vm_scope_ = nullptr;
  }
  if (vm_ != nullptr) {
    (void)OH_JSVM_DestroyVm(vm_);
    vm_ = nullptr;
  }
#endif
  initialized_ = false;
}

OhosJsvmEvalResult OhosJsvmRuntime::evaluate_with_rom_code_cache(
    const std::string &source_utf8,
    const std::string &origin_name,
    const uint8_t *cached_data,
    size_t cached_length,
    bool produce_code_cache) {
  OhosJsvmEvalResult out;
  (void)origin_name;
#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
  if (!initialized_ || env_ == nullptr || vm_ == nullptr) {
    out.error_code = "ohos_jsvm_not_initialized";
    out.error_message = "HarmonyOS NEXT JSVM runtime is not initialized.";
    return out;
  }

  JSVM_HandleScope handle_scope = nullptr;
  if (OH_JSVM_OpenHandleScope(env_, &handle_scope) != JSVM_OK) {
    out.error_code = "ohos_jsvm_handle_scope_failed";
    out.error_message = "Failed to open JSVM handle scope.";
    return out;
  }

  JSVM_Value js_source = nullptr;
  if (OH_JSVM_CreateStringUtf8(env_, source_utf8.data(), source_utf8.size(), &js_source) != JSVM_OK) {
    (void)OH_JSVM_CloseHandleScope(env_, handle_scope);
    out.error_code = "ohos_jsvm_string_alloc_failed";
    out.error_message = "Failed to allocate UTF-8 script source in JSVM.";
    return out;
  }

  bool cache_rejected = false;
  JSVM_Script compiled_script = nullptr;
  const bool has_input_cache = cached_data != nullptr && cached_length > 0u;
  const JSVM_Status compile_status = OH_JSVM_CompileScript(
      env_,
      js_source,
      has_input_cache ? cached_data : nullptr,
      has_input_cache ? cached_length : 0u,
      produce_code_cache,
      &cache_rejected,
      &compiled_script);
  out.cache_rejected = cache_rejected;
  if (compile_status != JSVM_OK || compiled_script == nullptr) {
    out.error_code = "ohos_jsvm_compile_failed";
    out.error_message = consume_last_exception_utf8();
    (void)OH_JSVM_CloseHandleScope(env_, handle_scope);
    return out;
  }

  if (produce_code_cache && (!has_input_cache || cache_rejected)) {
    const uint8_t *new_cache_ptr = nullptr;
    size_t new_cache_len = 0u;
    if (OH_JSVM_CreateCodeCache(env_, compiled_script, &new_cache_ptr, &new_cache_len) == JSVM_OK &&
        new_cache_ptr != nullptr && new_cache_len > 0u) {
      out.generated_code_cache.assign(new_cache_ptr, new_cache_ptr + new_cache_len);
    }
  }

  JSVM_Value run_result = nullptr;
  if (OH_JSVM_RunScript(env_, compiled_script, &run_result) != JSVM_OK) {
    out.error_code = "ohos_jsvm_execution_failed";
    out.error_message = consume_last_exception_utf8();
    (void)OH_JSVM_CloseHandleScope(env_, handle_scope);
    return out;
  }

  (void)OH_JSVM_PerformMicrotaskCheckpoint(vm_);
  out.ok = true;
  out.value_utf8 = read_js_value_utf8(run_result);
  (void)OH_JSVM_CloseHandleScope(env_, handle_scope);
  return out;
#else
  (void)source_utf8;
  (void)cached_data;
  (void)cached_length;
  (void)produce_code_cache;
  out.error_code = "ohos_jsvm_unsupported_host";
  out.error_message = "HarmonyOS NEXT JSVM-API is only available on OpenHarmony targets.";
  return out;
#endif
}

bool OhosJsvmRuntime::apply_external_hotpatch(
    const uint8_t *signed_payload,
    size_t payload_length,
    std::string *out_rejection_reason) noexcept {
#if GODOTTSX_OHOS_APPGALLERY_STRICT
  (void)signed_payload;
  (void)payload_length;
  if (out_rejection_reason != nullptr) {
    *out_rejection_reason = "ohos_appgallery_strict_hotpatch_disabled";
  }
  return false;
#else
  if (signed_payload == nullptr || payload_length < 68u) {
    if (out_rejection_reason != nullptr) {
      *out_rejection_reason = "ohos_hotpatch_invalid_payload";
    }
    return false;
  }
  return initialized_;
#endif
}

bool OhosJsvmRuntime::spawn_musl_safe_worker_thread(std::function<void()> task) {
  if (!task) {
    return false;
  }
#if defined(__OHOS__) || (!defined(_WIN32) && defined(PTHREAD_CREATE_JOINABLE))
  auto heap_task = std::make_unique<std::function<void()>>(std::move(task));
  pthread_attr_t attr;
  if (pthread_attr_init(&attr) != 0) {
    return false;
  }
  (void)pthread_attr_setstacksize(&attr, GODOTTSX_OHOS_WORKER_MIN_STACK_BYTES);
  (void)pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
  pthread_t tid{};
  const int rc = pthread_create(
      &tid,
      &attr,
      [](void *arg) -> void * {
        std::unique_ptr<std::function<void()>> fn(static_cast<std::function<void()> *>(arg));
        (*fn)();
        return nullptr;
      },
      heap_task.get());
  (void)pthread_attr_destroy(&attr);
  if (rc == 0) {
    (void)heap_task.release();
    return true;
  }
  return false;
#else
  std::thread(std::move(task)).detach();
  return true;
#endif
}

#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)

bool OhosJsvmRuntime::install_core_bridge_globals() {
  JSVM_HandleScope scope = nullptr;
  if (OH_JSVM_OpenHandleScope(env_, &scope) != JSVM_OK) {
    return false;
  }
  JSVM_Value global = nullptr;
  if (OH_JSVM_GetGlobal(env_, &global) != JSVM_OK || global == nullptr) {
    (void)OH_JSVM_CloseHandleScope(env_, scope);
    return false;
  }

  // 1. 挂载 __godottsxTypedGodot 命名空间占位与平台标识
  JSVM_Value typed_ns = nullptr;
  if (OH_JSVM_CreateObject(env_, &typed_ns) == JSVM_OK && typed_ns != nullptr) {
    (void)OH_JSVM_SetNamedProperty(env_, global, "__godottsxTypedGodot", typed_ns);
  }

  // 2. 注入 console.log -> HiLog 桥接
  console_log_cb_.callback = &OhosJsvmRuntime::js_console_log_callback;
  console_log_cb_.data = this;
  JSVM_Value console_obj = nullptr;
  JSVM_Value log_fn = nullptr;
  if (OH_JSVM_CreateObject(env_, &console_obj) == JSVM_OK &&
      OH_JSVM_CreateFunction(env_, "log", JSVM_AUTO_LENGTH, &console_log_cb_, &log_fn) == JSVM_OK) {
    (void)OH_JSVM_SetNamedProperty(env_, console_obj, "log", log_fn);
    (void)OH_JSVM_SetNamedProperty(env_, console_obj, "info", log_fn);
    (void)OH_JSVM_SetNamedProperty(env_, console_obj, "warn", log_fn);
    (void)OH_JSVM_SetNamedProperty(env_, console_obj, "error", log_fn);
    (void)OH_JSVM_SetNamedProperty(env_, global, "console", console_obj);
  }

  // 3. 注入 __jsb_a -> TS2CPP 静态编译 ARM64 C++20 机器码零开销分发入口
  static_aot_cb_.callback = &OhosJsvmRuntime::js_static_aot_dispatch_callback;
  static_aot_cb_.data = this;
  JSVM_Value aot_fn = nullptr;
  if (OH_JSVM_CreateFunction(env_, "__jsb_a", JSVM_AUTO_LENGTH, &static_aot_cb_, &aot_fn) == JSVM_OK &&
      aot_fn != nullptr) {
    (void)OH_JSVM_SetNamedProperty(env_, global, "__jsb_a", aot_fn);
  }

  (void)OH_JSVM_CloseHandleScope(env_, scope);
  return true;
}

std::string OhosJsvmRuntime::read_js_value_utf8(JSVM_Value value) const {
  if (env_ == nullptr || value == nullptr) {
    return {};
  }
  JSVM_Value coerced = nullptr;
  if (OH_JSVM_CoerceToString(env_, value, &coerced) != JSVM_OK || coerced == nullptr) {
    return {};
  }
  size_t byte_len = 0u;
  if (OH_JSVM_GetValueStringUtf8(env_, coerced, nullptr, 0u, &byte_len) != JSVM_OK) {
    return {};
  }
  std::string buf(byte_len + 1u, '\0');
  size_t copied = 0u;
  if (OH_JSVM_GetValueStringUtf8(env_, coerced, buf.data(), buf.size(), &copied) != JSVM_OK) {
    return {};
  }
  buf.resize(copied);
  return buf;
}

std::string OhosJsvmRuntime::consume_last_exception_utf8() const {
  if (env_ == nullptr) {
    return "unknown_jsvm_exception";
  }
  JSVM_Value exc = nullptr;
  if (OH_JSVM_GetAndClearLastException(env_, &exc) != JSVM_OK || exc == nullptr) {
    return "unknown_jsvm_exception";
  }
  const std::string text = read_js_value_utf8(exc);
  return text.empty() ? "unknown_jsvm_exception" : text;
}

JSVM_Value OhosJsvmRuntime::js_console_log_callback(JSVM_Env env, JSVM_CallbackInfo info) {
  size_t argc = 4u;
  JSVM_Value argv[4]{};
  void *data = nullptr;
  if (OH_JSVM_GetCbInfo(env, info, &argc, argv, nullptr, &data) == JSVM_OK && data != nullptr) {
    const auto *self = static_cast<const OhosJsvmRuntime *>(data);
    std::string combined;
    const size_t limit = argc < 4u ? argc : 4u;
    for (size_t i = 0u; i < limit; ++i) {
      if (i > 0u) combined.push_back(' ');
      combined += self->read_js_value_utf8(argv[i]);
    }
    log_ohos_runtime_info(combined.c_str());
  }
  JSVM_Value undef = nullptr;
  (void)OH_JSVM_GetUndefined(env, &undef);
  return undef;
}

JSVM_Value OhosJsvmRuntime::js_static_aot_dispatch_callback(JSVM_Env env, JSVM_CallbackInfo info) {
  JSVM_Value undef = nullptr;
  (void)OH_JSVM_GetUndefined(env, &undef);
  const auto dispatch = g_static_aot_dispatch.load(std::memory_order_acquire);
  if (dispatch == nullptr) {
    return undef;
  }

  size_t argc = 9u;
  JSVM_Value argv[9]{};
  if (OH_JSVM_GetCbInfo(env, info, &argc, argv, nullptr, nullptr) != JSVM_OK || argc == 0u) {
    return undef;
  }

  double slot_f64 = 0.0;
  if (OH_JSVM_GetValueDouble(env, argv[0], &slot_f64) != JSVM_OK) {
    return undef;
  }
  const uint32_t raw_slot = static_cast<uint32_t>(slot_f64);
  const uint32_t masked_slot = raw_slot ^ g_static_aot_slot_mask.load(std::memory_order_acquire);

  GodotTSXAotValue aot_args[8]{};
  const size_t call_argc = (argc - 1u) < 8u ? (argc - 1u) : 8u;
  for (size_t i = 0u; i < call_argc; ++i) {
    double val = 0.0;
    (void)OH_JSVM_GetValueDouble(env, argv[i + 1u], &val);
    aot_args[i].tag = 1u;
    aot_args[i].payload.f64 = val;
  }

  GodotTSXAotValue aot_ret{};
  if (dispatch(masked_slot, static_cast<int32_t>(call_argc), aot_args, &aot_ret, nullptr) == 0 &&
      aot_ret.tag == 1u) {
    JSVM_Value js_ret = nullptr;
    if (OH_JSVM_CreateDouble(env, aot_ret.payload.f64, &js_ret) == JSVM_OK && js_ret != nullptr) {
      return js_ret;
    }
  }
  return undef;
}

#endif

} // namespace godot
