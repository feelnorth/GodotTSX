#pragma once

#include "godottsx_build_config.h"
#include "../godot/godottsx_script_metadata.h"

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <vector>

namespace godot {

void godottsx_secure_zero_memory(void *ptr, size_t len) noexcept;

// 编译期多态非线性 T-函数加密 ASCII 字符串，按调用点行号与种子独立派生常数，消除固定 LCG 特征码
template <size_t N, uint32_t Seed>
struct GodotTSXObfuscatedAscii {
  static constexpr uint32_t ct_mix32(uint32_t x) noexcept {
    x ^= x >> 16;
    x = static_cast<uint32_t>(uint64_t(x) * 0x7feb352du);
    x ^= x >> 15;
    x = static_cast<uint32_t>(uint64_t(x) * 0x846ca68bu);
    x ^= x >> 16;
    return x;
  }

  static constexpr uint32_t kInit =
      ct_mix32(Seed ^ static_cast<uint32_t>(uint64_t(N) * 0x517cc1b7u));
  static constexpr uint32_t kWeyl = ct_mix32(kInit ^ 0x6c8e9cf5u) | 1u;
  static constexpr uint32_t kOddMul = ct_mix32(kInit ^ 0xa3b19535u) | 5u;
  static constexpr uint32_t kIdxMul = (ct_mix32(kInit ^ 0x2f9be6c3u) & 0xffu) | 3u;
  static constexpr uint32_t kShiftA = 6u + (ct_mix32(kInit ^ 0x1b873593u) % 11u);
  static constexpr uint32_t kShiftB = 9u + (ct_mix32(kInit ^ 0x4d595df4u) % 11u);

  std::array<uint8_t, N> enc{};

  static constexpr uint8_t next_nonlinear_mask(uint32_t &s, size_t idx) noexcept {
    s = static_cast<uint32_t>(uint64_t(s) + kWeyl + uint64_t(idx) * kIdxMul);
    uint32_t z = s ^ (s >> kShiftA);
    z = static_cast<uint32_t>(uint64_t(z) * (z | 1u));
    s = static_cast<uint32_t>(uint64_t(z) * kOddMul) ^ (s >> kShiftB);
    return static_cast<uint8_t>(((s >> 17u) ^ (s >> 9u) ^ s) & 0xffu);
  }

  constexpr GodotTSXObfuscatedAscii(const char (&plain)[N]) noexcept {
    uint32_t s = kInit;
    for (size_t i = 0; i < N; ++i) {
      const uint8_t mask = next_nonlinear_mask(s, i);
      enc[i] = static_cast<uint8_t>(static_cast<uint8_t>(plain[i]) ^ mask);
    }
  }

  void decode_to(char (&out)[N]) const noexcept {
    volatile uint32_t vs = kInit;
    uint32_t s = vs;
    const volatile uint8_t *vp = enc.data();
    for (size_t i = 0; i < N; ++i) {
      const uint8_t mask = next_nonlinear_mask(s, i);
      out[i] = static_cast<char>(vp[i] ^ mask);
    }
    out[N - 1] = '\0';
  }
};

template <size_t N>
class GodotTSXScopedSecretAscii {
 public:
  template <uint32_t Seed>
  explicit GodotTSXScopedSecretAscii(const GodotTSXObfuscatedAscii<N, Seed> &obf) noexcept {
    obf.decode_to(buf_);
  }

  ~GodotTSXScopedSecretAscii() {
    godottsx_secure_zero_memory(buf_, sizeof(buf_));
  }

  GodotTSXScopedSecretAscii(const GodotTSXScopedSecretAscii &) = delete;
  GodotTSXScopedSecretAscii &operator=(const GodotTSXScopedSecretAscii &) = delete;

  const char *c_str() const noexcept { return buf_; }
  size_t length() const noexcept { return N > 0 ? N - 1 : 0; }

 private:
  char buf_[N]{};
};

#define JSB_SCOPED_OBF_STR(var_name, literal, seed_u32)                                       \
  static constexpr ::godot::GodotTSXObfuscatedAscii<                                          \
      sizeof(literal),                                                                        \
      static_cast<uint32_t>((seed_u32) ^ (static_cast<uint32_t>(__LINE__) * 0x9e3779b1u))>    \
      var_name##_obf_data_(literal);                                                          \
  ::godot::GodotTSXScopedSecretAscii<sizeof(literal)> var_name(var_name##_obf_data_)

template <size_t N, uint32_t Seed>
inline String godottsx_decode_obf_godot_string(const GodotTSXObfuscatedAscii<N, Seed> &obf) {
  GodotTSXScopedSecretAscii<N> sec(obf);
  return String::utf8(sec.c_str());
}

#define JSB_OBF_GD_STR(literal, seed_u32)                                                     \
  ([]() -> ::godot::String {                                                                  \
    static constexpr ::godot::GodotTSXObfuscatedAscii<                                        \
        sizeof(literal),                                                                      \
        static_cast<uint32_t>((seed_u32) ^ (static_cast<uint32_t>(__LINE__) * 0x9e3779b1u))>  \
        _obf(literal);                                                                        \
    return ::godot::godottsx_decode_obf_godot_string(_obf);                                   \
  }())

inline String jsb_key_source_path() { return JSB_OBF_GD_STR("sourcePath", 0x31a2b30bu); }
inline String jsb_key_manifest_path() { return JSB_OBF_GD_STR("manifestPath", 0x31a2b30du); }
inline String jsb_key_backend_error() { return JSB_OBF_GD_STR("backendError", 0x31a2b30cu); }
inline String jsb_key_backend_error_code() { return JSB_OBF_GD_STR("backendErrorCode", 0x58a2b306u); }

// 原生机器码 AOT 无头纯内存模块二进制调用约定（零落盘 DLL / 零 PE 导入导出表）
// tag: 0=undefined, 1=number(f64), 2=bool, 3=utf8_string,
//      4=Float32Array, 5=Float64Array, 6=Int32Array, 7=Uint32Array, 8=Uint8Array
struct GodotTSXAotValue {
  uint8_t tag = 0;
  uint8_t flags = 0;
  uint16_t reserved16 = 0;
  uint32_t str_len = 0;
  double num = 0.0;
  const char *str_ptr = nullptr;
};

struct GodotTSXAotHostApi {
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

using GodotTSXAotDispatchFn = int32_t (*)(
    uint32_t slot_id,
    int32_t argc,
    const GodotTSXAotValue *argv,
    GodotTSXAotValue *out_result,
    const GodotTSXAotHostApi *host);

// 驻留内存期间始终经进程瞬态掩码异或保护的多态微虚拟机字节码镜像
struct GodotTSXMaskedVmImage {
  uint8_t masked_image[768]{};
  uint8_t masked_bind_key[32]{};
  bool valid = false;

  void wipe() noexcept {
    godottsx_secure_zero_memory(masked_image, sizeof(masked_image));
    godottsx_secure_zero_memory(masked_bind_key, sizeof(masked_bind_key));
    valid = false;
  }

  ~GodotTSXMaskedVmImage() {
    wipe();
  }
};

// 使用独占堆所有权的 std::vector<uint8_t>（禁止 Godot CoW PackedByteArray 造成引用计数残留）
// v4 起仅保存单模块独立 ChaCha20-Poly1305 密文与掩码化随机指令集微虚拟机镜像，直到底层 V8 编译前一刻才按需瞬时解密
struct GodotTSXProtectedModuleEntry {
  String module_id;
  uint32_t wrapped_utf16_length = 0;
  bool is_encrypted_v3 = false;
  bool require_sourceless_bytecode = false;
  bool forbid_bytecode = false;
  uint32_t module_index = 0;
  uint8_t masked_mod_key[32]{};
  uint8_t mod_salt[16]{};
  uint8_t mod_nonce[12]{};
  uint8_t mod_tag[16]{};
  std::shared_ptr<GodotTSXMaskedVmImage> uvm_ctx;
  std::vector<uint8_t> bytecode;

  void wipe_in_place() noexcept {
    godottsx_secure_zero_memory(masked_mod_key, sizeof(masked_mod_key));
    godottsx_secure_zero_memory(mod_salt, sizeof(mod_salt));
    godottsx_secure_zero_memory(mod_nonce, sizeof(mod_nonce));
    godottsx_secure_zero_memory(mod_tag, sizeof(mod_tag));
    uvm_ctx.reset();
    is_encrypted_v3 = false;
    require_sourceless_bytecode = false;
    forbid_bytecode = false;
    if (!bytecode.empty()) {
      godottsx_secure_zero_memory(bytecode.data(), bytecode.size());
      bytecode.clear();
      bytecode.shrink_to_fit();
    }
  }

  ~GodotTSXProtectedModuleEntry() {
    wipe_in_place();
  }

  GodotTSXProtectedModuleEntry() = default;
  GodotTSXProtectedModuleEntry(GodotTSXProtectedModuleEntry &&) noexcept = default;
  GodotTSXProtectedModuleEntry &operator=(GodotTSXProtectedModuleEntry &&) noexcept = default;
  GodotTSXProtectedModuleEntry(const GodotTSXProtectedModuleEntry &) = delete;
  GodotTSXProtectedModuleEntry &operator=(const GodotTSXProtectedModuleEntry &) = delete;
};

struct GodotTSXDecodedProtectedBundle {
  bool ok = false;
  String error_code;
  String error_message;
  String archive_path;
  uint32_t format_version = 0;
  uint32_t flags = 0;
  uint32_t v8_version_tag = 0;
  Dictionary parsed_manifest;
  std::vector<GodotTSXProtectedModuleEntry> modules;

  void wipe_modules() noexcept {
    for (auto &m : modules) {
      m.wipe_in_place();
    }
    modules.clear();
  }
};

void godottsx_verify_entry_caller_trust(
    const void *caller_ret_addr,
    const void *get_proc_addr) noexcept;

bool godottsx_decrypt_protected_module_entry(
    GodotTSXProtectedModuleEntry &entry,
    std::vector<uint8_t> &out_plain_cached_data) noexcept;

String godottsx_default_protected_bundle_path();

bool godottsx_is_protected_script_stub(const String &content) noexcept;

String godottsx_resolve_protected_bundle_path(const String &manifest_path);

void godottsx_register_prologue_watch(const void *fn_ptr) noexcept;

bool godottsx_load_protected_bundle(
    const String &archive_path,
    uint32_t expected_v8_version_tag,
    GodotTSXDecodedProtectedBundle &out_bundle);

bool godottsx_try_resolve_protected_script_metadata(
    const String &script_path,
    GodotTSXScriptMetadata &out_metadata);

GodotTSXAotDispatchFn godottsx_get_active_aot_dispatcher() noexcept;

const GodotTSXAotHostApi *godottsx_get_active_aot_host_api() noexcept;

bool godottsx_try_acquire_aot_invocation(
    GodotTSXAotDispatchFn &out_dispatch,
    const GodotTSXAotHostApi *&out_host) noexcept;

void godottsx_release_aot_invocation() noexcept;

void godottsx_register_static_aot_module(
    GodotTSXAotDispatchFn dispatch_fn,
    uint32_t session_slot_mask,
    uint64_t const_unmask_key) noexcept;

void godottsx_unload_aot_module() noexcept;

// 运行期低频周期性反调试与 .text 代码段滚动分片完整性巡检；若已触发熔断返回 true
bool godottsx_periodic_shipping_security_tick() noexcept;

bool godottsx_is_shipping_security_tripped() noexcept;

bool godottsx_verify_hotpatch_ed25519_signature(
    const uint8_t *payload,
    size_t payload_len,
    const uint8_t sig64[64]) noexcept;

void godottsx_clear_protected_bundle_cache();

} // namespace godot
