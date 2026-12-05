#pragma once

#include "jsbradge_build_config.h"
#include "../godot/jsbradge_script_metadata.h"

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#include <array>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace godot {

void jsbradge_secure_zero_memory(void *ptr, size_t len) noexcept;

// 编译期异或加密 ASCII 字符串，防止在 DLL .rdata 段留下明文交叉引用路标
template <size_t N, uint32_t Seed>
struct JsBradgeObfuscatedAscii {
  std::array<uint8_t, N> enc{};

  constexpr JsBradgeObfuscatedAscii(const char (&plain)[N]) noexcept {
    uint32_t s = Seed ^ static_cast<uint32_t>(N * 0x9e3779b9u);
    for (size_t i = 0; i < N; ++i) {
      s = s * 1664525u + 1013904223u;
      const uint8_t mask = static_cast<uint8_t>(((s >> 16) ^ (s >> 8)) & 0xffu);
      enc[i] = static_cast<uint8_t>(static_cast<uint8_t>(plain[i]) ^ mask);
    }
  }

  void decode_to(char (&out)[N]) const noexcept {
    uint32_t s = Seed ^ static_cast<uint32_t>(N * 0x9e3779b9u);
    const volatile uint8_t *vp = enc.data();
    for (size_t i = 0; i < N; ++i) {
      s = s * 1664525u + 1013904223u;
      const uint8_t mask = static_cast<uint8_t>(((s >> 16) ^ (s >> 8)) & 0xffu);
      out[i] = static_cast<char>(vp[i] ^ mask);
    }
    out[N - 1] = '\0';
  }
};

template <size_t N>
class JsBradgeScopedSecretAscii {
 public:
  template <uint32_t Seed>
  explicit JsBradgeScopedSecretAscii(const JsBradgeObfuscatedAscii<N, Seed> &obf) noexcept {
    obf.decode_to(buf_);
  }

  ~JsBradgeScopedSecretAscii() {
    jsbradge_secure_zero_memory(buf_, sizeof(buf_));
  }

  JsBradgeScopedSecretAscii(const JsBradgeScopedSecretAscii &) = delete;
  JsBradgeScopedSecretAscii &operator=(const JsBradgeScopedSecretAscii &) = delete;

  const char *c_str() const noexcept { return buf_; }
  size_t length() const noexcept { return N > 0 ? N - 1 : 0; }

 private:
  char buf_[N]{};
};

#define JSB_SCOPED_OBF_STR(var_name, literal, seed_u32)                                     \
  static constexpr ::godot::JsBradgeObfuscatedAscii<sizeof(literal), (seed_u32)>            \
      var_name##_obf_data_(literal);                                                        \
  ::godot::JsBradgeScopedSecretAscii<sizeof(literal)> var_name(var_name##_obf_data_)

// 原生机器码 AOT 无头纯内存模块二进制调用约定（零落盘 DLL / 零 PE 导入导出表）
// tag: 0=undefined, 1=number(f64), 2=bool, 3=utf8_string,
//      4=Float32Array, 5=Float64Array, 6=Int32Array, 7=Uint32Array, 8=Uint8Array
struct JsBradgeAotValue {
  uint8_t tag = 0;
  uint8_t flags = 0;
  uint16_t reserved16 = 0;
  uint32_t str_len = 0;
  double num = 0.0;
  const char *str_ptr = nullptr;
};

struct JsBradgeAotHostApi {
  uint32_t session_slot_mask = 0;
  uint32_t rt_zero = 0;
  uint64_t const_unmask_key = 0;
  double (*math1[15])(double) = {};
  double (*math2[5])(double, double) = {};
  void *(*fn_alloc)(size_t) = nullptr;
  void (*fn_free)(void *) = nullptr;
  const char *(*fn_stage_return_str)(const char *, uint32_t) = nullptr;
  const char *(*fn_f64_to_str)(double, uint32_t *) = nullptr;
};

using JsBradgeAotDispatchFn = int32_t (*)(
    uint32_t slot_id,
    int32_t argc,
    const JsBradgeAotValue *argv,
    JsBradgeAotValue *out_result,
    const JsBradgeAotHostApi *host);

// 使用独占堆所有权的 std::vector<uint8_t>（禁止 Godot CoW PackedByteArray 造成引用计数残留）
struct JsBradgeProtectedModuleEntry {
  String module_id;
  uint32_t wrapped_utf16_length = 0;
  std::vector<uint8_t> bytecode;

  void wipe_in_place() noexcept {
    if (!bytecode.empty()) {
      jsbradge_secure_zero_memory(bytecode.data(), bytecode.size());
      bytecode.clear();
      bytecode.shrink_to_fit();
    }
  }

  ~JsBradgeProtectedModuleEntry() {
    wipe_in_place();
  }

  JsBradgeProtectedModuleEntry() = default;
  JsBradgeProtectedModuleEntry(JsBradgeProtectedModuleEntry &&) noexcept = default;
  JsBradgeProtectedModuleEntry &operator=(JsBradgeProtectedModuleEntry &&) noexcept = default;
  JsBradgeProtectedModuleEntry(const JsBradgeProtectedModuleEntry &) = delete;
  JsBradgeProtectedModuleEntry &operator=(const JsBradgeProtectedModuleEntry &) = delete;
};

struct JsBradgeDecodedProtectedBundle {
  bool ok = false;
  String error_code;
  String error_message;
  String archive_path;
  uint32_t format_version = 0;
  uint32_t flags = 0;
  uint32_t v8_version_tag = 0;
  Dictionary parsed_manifest;
  std::vector<JsBradgeProtectedModuleEntry> modules;

  void wipe_modules() noexcept {
    for (auto &m : modules) {
      m.wipe_in_place();
    }
    modules.clear();
  }
};

String jsbradge_default_protected_bundle_path();

bool jsbradge_is_protected_script_stub(const String &content) noexcept;

String jsbradge_resolve_protected_bundle_path(const String &manifest_path);

void jsbradge_register_prologue_watch(const void *fn_ptr) noexcept;

bool jsbradge_load_protected_bundle(
    const String &archive_path,
    uint32_t expected_v8_version_tag,
    JsBradgeDecodedProtectedBundle &out_bundle);

bool jsbradge_try_resolve_protected_script_metadata(
    const String &script_path,
    JsBradgeScriptMetadata &out_metadata);

JsBradgeAotDispatchFn jsbradge_get_active_aot_dispatcher() noexcept;

const JsBradgeAotHostApi *jsbradge_get_active_aot_host_api() noexcept;

bool jsbradge_try_acquire_aot_invocation(
    JsBradgeAotDispatchFn &out_dispatch,
    const JsBradgeAotHostApi *&out_host) noexcept;

void jsbradge_release_aot_invocation() noexcept;

void jsbradge_unload_aot_module() noexcept;

// 运行期低频周期性反调试与 .text 代码段滚动分片完整性巡检；若已触发熔断返回 true
bool jsbradge_periodic_shipping_security_tick() noexcept;

bool jsbradge_is_shipping_security_tripped() noexcept;

void jsbradge_clear_protected_bundle_cache();

} // namespace godot
