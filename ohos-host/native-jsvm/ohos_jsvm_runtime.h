#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#if defined(__OHOS__)
#include <ark_runtime/jsvm.h>
#include <ark_runtime/jsvm_types.h>
#elif defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
#include "ark_runtime/jsvm_host_stub.h"
#endif

// 默认开启华为应用市场（AppGallery）合规严格模式：
// 1. 不依赖 ohos.permission.RUN_DYN_CODE（完全兼容系统 JSVM jitless 模式）；
// 2. 编译期物理裁剪外部未审核脚本热更新入口；
// 3. 85%~95% 强类型 @gdclass 与数学/物理逻辑由 TS2CPP 编译为签名 .hap 内的原生 ARM64 机器码。
#ifndef GODOTTSX_OHOS_APPGALLERY_STRICT
#define GODOTTSX_OHOS_APPGALLERY_STRICT 1
#endif

// OpenHarmony musl libc 默认 pthread 栈较小，工作线程强制 >= 2 MiB 栈空间保护
#ifndef GODOTTSX_OHOS_WORKER_MIN_STACK_BYTES
#define GODOTTSX_OHOS_WORKER_MIN_STACK_BYTES (2u * 1024u * 1024u)
#endif

namespace godot {

struct GodotTSXAotValue {
  uint32_t tag = 0;
  uint32_t flags = 0;
  union {
    double f64;
    int64_t i64;
    const void *ptr;
  } payload{};
};

using GodotTSXStaticAotDispatchFn = int32_t (*)(
    uint32_t slot_id,
    int32_t argc,
    const void *argv,
    void *out_res,
    const void *host);

struct OhosJsvmEvalResult {
  bool ok = false;
  bool cache_rejected = false;
  std::string value_utf8;
  std::string error_code;
  std::string error_message;
  std::vector<uint8_t> generated_code_cache;
};

class OhosJsvmRuntime final {
public:
  OhosJsvmRuntime() = default;
  ~OhosJsvmRuntime();

  OhosJsvmRuntime(const OhosJsvmRuntime &) = delete;
  OhosJsvmRuntime &operator=(const OhosJsvmRuntime &) = delete;

  bool initialize();
  void dispose() noexcept;
  bool is_initialized() const noexcept { return initialized_; }

  // 支持本机鸿蒙 ROM 自适应 CodeCache：首次运行在内存态产出与当前手机 ROM libjsvm.so
  // 版本精确匹配的字节码缓存并落入应用私有加密沙箱，后续冷启动直接零解析加载。
  OhosJsvmEvalResult evaluate_with_rom_code_cache(
      const std::string &source_utf8,
      const std::string &origin_name,
      const uint8_t *cached_data = nullptr,
      size_t cached_length = 0,
      bool produce_code_cache = true);

  bool apply_external_hotpatch(
      const uint8_t *signed_payload,
      size_t payload_length,
      std::string *out_rejection_reason) noexcept;

  static bool spawn_musl_safe_worker_thread(std::function<void()> task);

private:
#if defined(__OHOS__) || defined(GODOTTSX_OHOS_JSVM_HOST_SYNTAX_CHECK)
  bool install_core_bridge_globals();
  std::string read_js_value_utf8(JSVM_Value value) const;
  std::string consume_last_exception_utf8() const;

  static JSVM_Value js_console_log_callback(JSVM_Env env, JSVM_CallbackInfo info);
  static JSVM_Value js_static_aot_dispatch_callback(JSVM_Env env, JSVM_CallbackInfo info);

  JSVM_VM vm_ = nullptr;
  JSVM_VMScope vm_scope_ = nullptr;
  JSVM_Env env_ = nullptr;
  JSVM_EnvScope env_scope_ = nullptr;
  JSVM_CallbackStruct console_log_cb_{};
  JSVM_CallbackStruct static_aot_cb_{};
#endif
  bool initialized_ = false;
};

} // namespace godot

extern "C" void godottsx_register_static_aot_module_c(
    void *dispatch_fn,
    uint32_t slot_mask,
    uint64_t const_key) noexcept;
