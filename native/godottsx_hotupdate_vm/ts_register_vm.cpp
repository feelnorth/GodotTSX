#include "ts_register_vm.h"
#include "p3_diag_counters.h"

#include <cmath>
#include <cstring>

#if defined(GODOTTSX_P3_DIAG_COUNTERS) && GODOTTSX_P3_DIAG_COUNTERS
namespace godottsx::p3diag {
P3DiagState g_p3_diag_state{};
} // namespace godottsx::p3diag
#endif

namespace godottsx::hotupdate {

namespace {

inline uint32_t read_u32_le(const uint8_t *p) noexcept {
  return static_cast<uint32_t>(p[0]) |
      (static_cast<uint32_t>(p[1]) << 8) |
      (static_cast<uint32_t>(p[2]) << 16) |
      (static_cast<uint32_t>(p[3]) << 24);
}

inline uint64_t read_u64_le(const uint8_t *p) noexcept {
  return static_cast<uint64_t>(read_u32_le(p)) |
      (static_cast<uint64_t>(read_u32_le(p + 4)) << 32);
}

// ECMAScript ToInt32 (`x | 0`) exact conversion
inline int32_t js_to_int32(double x) noexcept {
  if (!std::isfinite(x) || x == 0.0) {
    return 0;
  }
  if (x >= -2147483648.0 && x <= 2147483647.0) {
    return static_cast<int32_t>(x);
  }
  const double two32 = 4294967296.0;
  double int_part = std::trunc(x);
  double mod = std::fmod(int_part, two32);
  if (mod < 0.0) {
    mod += two32;
  }
  const uint32_t u = static_cast<uint32_t>(mod);
  return static_cast<int32_t>(u);
}

inline double js_math_round(double x) noexcept {
  if (!std::isfinite(x) || x == 0.0) {
    return x;
  }
  if (x >= -0.5 && x < 0.0) {
    return -0.0;
  }
  return std::floor(x + 0.5);
}

struct alignas(16) Vec4f {
#if defined(__wasm_simd128__)
  v128_t v;
#else
  float lane[4];
#endif
};

inline Vec4f vec3_make(float x, float y, float z) noexcept {
  Vec4f out;
#if defined(__wasm_simd128__)
  out.v = wasm_f32x4_make(x, y, z, 0.0f);
#else
  out.lane[0] = x;
  out.lane[1] = y;
  out.lane[2] = z;
  out.lane[3] = 0.0f;
#endif
  return out;
}

inline void vec3_unpack(const Vec4f &in, double &ox, double &oy, double &oz) noexcept {
#if defined(__wasm_simd128__)
  ox = static_cast<double>(wasm_f32x4_extract_lane(in.v, 0));
  oy = static_cast<double>(wasm_f32x4_extract_lane(in.v, 1));
  oz = static_cast<double>(wasm_f32x4_extract_lane(in.v, 2));
#else
  ox = static_cast<double>(in.lane[0]);
  oy = static_cast<double>(in.lane[1]);
  oz = static_cast<double>(in.lane[2]);
#endif
}

inline Vec4f vec3_add(const Vec4f &a, const Vec4f &b) noexcept {
  Vec4f out;
#if defined(__wasm_simd128__)
  out.v = wasm_f32x4_add(a.v, b.v);
#else
  for (int i = 0; i < 4; ++i) out.lane[i] = a.lane[i] + b.lane[i];
#endif
  return out;
}

inline Vec4f vec3_sub(const Vec4f &a, const Vec4f &b) noexcept {
  Vec4f out;
#if defined(__wasm_simd128__)
  out.v = wasm_f32x4_sub(a.v, b.v);
#else
  for (int i = 0; i < 4; ++i) out.lane[i] = a.lane[i] - b.lane[i];
#endif
  return out;
}

inline Vec4f vec3_scale(const Vec4f &a, float s) noexcept {
  Vec4f out;
#if defined(__wasm_simd128__)
  out.v = wasm_f32x4_mul(a.v, wasm_f32x4_splat(s));
#else
  for (int i = 0; i < 4; ++i) out.lane[i] = a.lane[i] * s;
#endif
  return out;
}

inline Vec4f vec3_mad(const Vec4f &a, const Vec4f &b, float s) noexcept {
  Vec4f out;
#if defined(__wasm_simd128__)
  out.v = wasm_f32x4_add(a.v, wasm_f32x4_mul(b.v, wasm_f32x4_splat(s)));
#else
  for (int i = 0; i < 4; ++i) out.lane[i] = a.lane[i] + b.lane[i] * s;
#endif
  return out;
}

inline float vec3_dot(const Vec4f &a, const Vec4f &b) noexcept {
#if defined(__wasm_simd128__)
  const v128_t prod = wasm_f32x4_mul(a.v, b.v);
  return wasm_f32x4_extract_lane(prod, 0) +
      wasm_f32x4_extract_lane(prod, 1) +
      wasm_f32x4_extract_lane(prod, 2);
#else
  return a.lane[0] * b.lane[0] + a.lane[1] * b.lane[1] + a.lane[2] * b.lane[2];
#endif
}

inline void simd_step_2d_stride4(uint8_t *raw, uint32_t byte_len, int32_t count, float dt) noexcept {
  if (raw == nullptr || count <= 0) return;
  const uint64_t required = static_cast<uint64_t>(count) * 16ull;
  if (required > byte_len) return;
  auto *ptr = reinterpret_cast<float *>(raw);
#if defined(__wasm_simd128__)
  const v128_t v_dt = wasm_f32x4_make(dt, dt, 0.0f, 0.0f);
  for (int32_t i = 0; i < count; ++i) {
    float *p = ptr + (i * 4);
    const v128_t cur = wasm_v128_load(p);
    // shuffle [vx, vy, 0, 0] into lanes 0, 1
    const v128_t vel = wasm_i32x4_shuffle(cur, cur, 2, 3, 2, 3);
    const v128_t next = wasm_f32x4_add(cur, wasm_f32x4_mul(vel, v_dt));
    wasm_v128_store(p, next);
  }
#else
  for (int32_t i = 0; i < count; ++i) {
    float *p = ptr + (i * 4);
    p[0] += p[2] * dt;
    p[1] += p[3] * dt;
  }
#endif
}

inline void simd_step_3d_stride6(uint8_t *raw, uint32_t byte_len, int32_t count, float dt, float grav) noexcept {
  if (raw == nullptr || count <= 0) return;
  const uint64_t required = static_cast<uint64_t>(count) * 24ull;
  if (required > byte_len) return;
  auto *ptr = reinterpret_cast<float *>(raw);
  const float gy = grav * dt;
#if defined(__wasm_simd128__)
  const v128_t v_dt = wasm_f32x4_splat(dt);
  for (int32_t i = 0; i < count; ++i) {
    float *p = ptr + (i * 6);
    p[4] -= gy;
    if (i + 1 < count) {
      const v128_t pos = wasm_v128_load(p);
      const v128_t vel = wasm_f32x4_make(p[3], p[4], p[5], 0.0f);
      const v128_t npos = wasm_f32x4_add(pos, wasm_f32x4_mul(vel, v_dt));
      p[0] = wasm_f32x4_extract_lane(npos, 0);
      p[1] = wasm_f32x4_extract_lane(npos, 1);
      p[2] = wasm_f32x4_extract_lane(npos, 2);
    } else {
      p[0] += p[3] * dt;
      p[1] += p[4] * dt;
      p[2] += p[5] * dt;
    }
  }
#else
  for (int32_t i = 0; i < count; ++i) {
    float *p = ptr + (i * 6);
    p[4] -= gy;
    p[0] += p[3] * dt;
    p[1] += p[4] * dt;
    p[2] += p[5] * dt;
  }
#endif
}

} // namespace

// Binary wire format for TvModuleProgram ("JBTV" v1):
// [0..3] magic "JBTV" (0x5654424a)
// [4..7] version = 1
// [8..11] atom_count
//   for each atom: [len:u32][utf8_bytes]
// [..] func_count
//   for each func:
//     [func_id:u32][param_count:u8][ret_kind:u8][reserved:u16]
//     [param_kinds:16 bytes][param_regs:16 bytes]
//     [const_f64_count:u32] -> [f64 * count]
//     [const_str_count:u32] -> for each: [len:u32][bytes]
//     [inst_count:u32] -> [u64 * inst_count]
bool TvModuleProgram::deserialize(const uint8_t *bytes, size_t len) {
  clear();
  if (bytes == nullptr || len < 16) {
    return false;
  }
  size_t cur = 0;
  auto need = [&](size_t n) noexcept -> bool { return cur + n <= len; };
  auto ru32 = [&](uint32_t &out) noexcept -> bool {
    if (!need(4)) return false;
    out = read_u32_le(bytes + cur);
    cur += 4;
    return true;
  };

  uint32_t magic = 0;
  uint32_t version = 0;
  uint32_t atom_count = 0;
  if (!ru32(magic) || !ru32(version) || !ru32(atom_count)) {
    return false;
  }
  if (magic != 0x5654424au || (version != 1u && version != 2u) || atom_count > 65536u) {
    return false;
  }

  atom_names.reserve(atom_count);
  for (uint32_t i = 0; i < atom_count; ++i) {
    uint32_t slen = 0;
    if (!ru32(slen) || slen > 4096u || !need(slen)) {
      clear();
      return false;
    }
    std::vector<uint8_t> s(slen + 1u, 0u);
    if (slen > 0) {
      std::memcpy(s.data(), bytes + cur, slen);
      cur += slen;
    }
    atom_names.push_back(std::move(s));
  }

  uint32_t func_count = 0;
  if (!ru32(func_count) || func_count > 16384u) {
    clear();
    return false;
  }

  functions.resize(func_count);
  for (uint32_t f = 0; f < func_count; ++f) {
    if (!need(8 + 32)) {
      clear();
      return false;
    }
    TvFunction fn;
    fn.func_id = read_u32_le(bytes + cur);
    fn.param_count = bytes[cur + 4];
    fn.return_kind = static_cast<TvReturnKind>(bytes[cur + 5]);
    cur += 8;
    if (fn.param_count > 16u) {
      clear();
      return false;
    }
    std::memcpy(fn.param_kinds, bytes + cur, 16);
    cur += 16;
    std::memcpy(fn.param_regs, bytes + cur, 16);
    cur += 16;

    uint32_t cf64_count = 0;
    if (!ru32(cf64_count) || cf64_count > 65536u || !need(size_t(cf64_count) * 8u)) {
      clear();
      return false;
    }
    fn.const_f64.resize(cf64_count);
    for (uint32_t k = 0; k < cf64_count; ++k) {
      const uint64_t bits = read_u64_le(bytes + cur);
      cur += 8;
      double dv = 0.0;
      std::memcpy(&dv, &bits, sizeof(double));
      fn.const_f64[k] = dv;
    }

    uint32_t cstr_count = 0;
    if (!ru32(cstr_count) || cstr_count > 16384u) {
      clear();
      return false;
    }
    fn.const_strings.reserve(cstr_count);
    for (uint32_t s = 0; s < cstr_count; ++s) {
      uint32_t slen = 0;
      if (!ru32(slen) || slen > (1024u * 1024u) || !need(slen)) {
        clear();
        return false;
      }
      std::vector<uint8_t> str_bytes(slen);
      if (slen > 0) {
        std::memcpy(str_bytes.data(), bytes + cur, slen);
        cur += slen;
      }
      fn.const_strings.push_back(std::move(str_bytes));
    }

    uint32_t inst_count = 0;
    if (!ru32(inst_count) || inst_count == 0u || inst_count > (1024u * 1024u) ||
        !need(size_t(inst_count) * 8u)) {
      clear();
      return false;
    }
    fn.code.resize(inst_count);
    for (uint32_t ip = 0; ip < inst_count; ++ip) {
      const uint64_t inst = read_u64_le(bytes + cur);
      cur += 8;
      if (version == 1u && static_cast<uint8_t>(inst & 0xffu) >= static_cast<uint8_t>(TV_OP_GD_CALL_1_VEC2_EX)) {
        clear();
        return false;
      }
      fn.code[ip] = inst;
    }

    if (fn.func_id < functions.size()) {
      functions[fn.func_id] = std::move(fn);
    } else {
      functions.push_back(std::move(fn));
    }
  }
  // Optional trailing Godot member descriptor table ("JGDM" = 0x4d44474a) for full 32-bit (class_id, member_id)
  if (need(8)) {
    const uint32_t ext_magic = read_u32_le(bytes + cur);
    if (ext_magic == 0x4d44474au) {
      cur += 4;
      uint32_t member_count = 0;
      if (!ru32(member_count) || member_count > 65536u || !need(size_t(member_count) * 8u)) {
        clear();
        return false;
      }
      godot_members.resize(member_count);
      for (uint32_t m = 0; m < member_count; ++m) {
        godot_members[m].class_id = read_u32_le(bytes + cur);
        godot_members[m].member_id = read_u32_le(bytes + cur + 4);
        cur += 8;
      }
    }
  }
  return true;
}

bool TvModuleProgram::execute(
    uint32_t func_id,
    const double *arg_f64,
    const int32_t *arg_i32,
    const TvBufferView *arg_bufs,
    uint32_t argc,
    TvHostBridge *host,
    TvCallResult &out_result,
    uint32_t depth) const noexcept {
  if (func_id >= functions.size() || depth > 64u) {
    return false;
  }
  if (depth == 0u) {
    JB_P3_DIAG_INC(tvm_exec_top_calls);
  } else {
    JB_P3_DIAG_INC(tvm_exec_nested_calls);
  }
  JB_P3_DIAG_INC_FUNC(func_exec_counts, func_id);
  JB_P3_DIAG_SCOPE(LAYER_TVM_EXEC);
  const TvFunction &fn = functions[func_id];
  const uint64_t *__restrict code = fn.code.data();
  const uint32_t code_len = static_cast<uint32_t>(fn.code.size());
  if (code_len == 0u) {
    return false;
  }
  const double *__restrict kf64 = fn.const_f64.data();
  const uint32_t kf64_len = static_cast<uint32_t>(fn.const_f64.size());
  const TvGodotMemberRef *__restrict gdm = godot_members.data();
  const uint32_t gdm_len = static_cast<uint32_t>(godot_members.size());

  double rf64[128];
  int32_t ri32[128];
  Vec4f rv128[64];
  TvBufferView rbuf[16];

  const uint32_t bind_count = argc < fn.param_count ? argc : fn.param_count;
  for (uint32_t p = 0; p < fn.param_count; ++p) {
    const uint8_t reg = fn.param_regs[p] & 127u;
    const uint8_t kind = fn.param_kinds[p];
    if (p < bind_count) {
      if (kind == TV_PARAM_F64) {
        rf64[reg] = arg_f64 != nullptr ? arg_f64[p] : 0.0;
      } else if (kind == TV_PARAM_I32 || kind == TV_PARAM_BOOL || kind == TV_PARAM_OBJ_ID) {
        ri32[reg] = arg_i32 != nullptr ? arg_i32[p] : 0;
      } else if ((kind == TV_PARAM_BUF_VIEW || kind == TV_PARAM_OBJ_ARRAY) && reg < 16u) {
        rbuf[reg] = arg_bufs != nullptr ? arg_bufs[p] : TvBufferView{};
      }
    } else {
      if (kind == TV_PARAM_F64) rf64[reg] = 0.0;
      else if (kind == TV_PARAM_I32 || kind == TV_PARAM_BOOL || kind == TV_PARAM_OBJ_ID) ri32[reg] = 0;
      else if (reg < 16u) rbuf[reg] = TvBufferView{};
    }
  }
  if (depth == 0u) {
    last_trap = TvTrapInfo{};
  }

  uint32_t pc = 0;
  for (;;) {
    const uint64_t inst = code[pc++];
    const uint8_t op = static_cast<uint8_t>(inst & 0xffu);
    const uint8_t r0 = static_cast<uint8_t>((inst >> 8) & 0xffu);
    const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0xffu);
    const uint8_t r2 = static_cast<uint8_t>((inst >> 24) & 0xffu);
    const int32_t imm = static_cast<int32_t>(static_cast<uint32_t>(inst >> 32));

    switch (op) {
      case TV_OP_NOP:
        break;
      case TV_OP_MOV_F64:
        rf64[r0] = rf64[r1];
        break;
      case TV_OP_MOV_I32:
        ri32[r0] = ri32[r1];
        break;
      case TV_OP_CONST_F64:
        rf64[r0] = (static_cast<uint32_t>(imm) < kf64_len) ? kf64[static_cast<uint32_t>(imm)] : 0.0;
        break;
      case TV_OP_CONST_I32:
        ri32[r0] = imm;
        break;
      case TV_OP_F64_TO_I32:
        ri32[r0] = js_to_int32(rf64[r1]);
        break;
      case TV_OP_I32_TO_F64:
        rf64[r0] = static_cast<double>(ri32[r1]);
        break;
      case TV_OP_U32_TO_F64:
        rf64[r0] = static_cast<double>(static_cast<uint32_t>(ri32[r1]));
        break;

      // ---- Scalar f64 ----
      case TV_OP_F64_ADD:
        rf64[r0] = rf64[r1] + rf64[r2];
        break;
      case TV_OP_F64_SUB:
        rf64[r0] = rf64[r1] - rf64[r2];
        break;
      case TV_OP_F64_MUL:
        rf64[r0] = rf64[r1] * rf64[r2];
        break;
      case TV_OP_F64_DIV:
        rf64[r0] = rf64[r1] / rf64[r2];
        break;
      case TV_OP_F64_MOD:
        rf64[r0] = std::fmod(rf64[r1], rf64[r2]);
        break;
      case TV_OP_F64_NEG:
        rf64[r0] = -rf64[r1];
        break;
      case TV_OP_F64_ABS:
        rf64[r0] = std::fabs(rf64[r1]);
        break;
      case TV_OP_F64_SQRT:
        rf64[r0] = std::sqrt(rf64[r1]);
        break;
      case TV_OP_F64_FLOOR:
        rf64[r0] = std::floor(rf64[r1]);
        break;
      case TV_OP_F64_CEIL:
        rf64[r0] = std::ceil(rf64[r1]);
        break;
      case TV_OP_F64_ROUND:
        rf64[r0] = js_math_round(rf64[r1]);
        break;
      case TV_OP_F64_TRUNC:
        rf64[r0] = std::trunc(rf64[r1]);
        break;
      case TV_OP_F64_MIN:
        rf64[r0] = (std::isnan(rf64[r1]) || std::isnan(rf64[r2]))
            ? NAN
            : (rf64[r1] < rf64[r2] ? rf64[r1] : rf64[r2]);
        break;
      case TV_OP_F64_MAX:
        rf64[r0] = (std::isnan(rf64[r1]) || std::isnan(rf64[r2]))
            ? NAN
            : (rf64[r1] > rf64[r2] ? rf64[r1] : rf64[r2]);
        break;
      case TV_OP_F64_SIN:
        rf64[r0] = std::sin(rf64[r1]);
        break;
      case TV_OP_F64_COS:
        rf64[r0] = std::cos(rf64[r1]);
        break;
      case TV_OP_F64_ATAN2:
        rf64[r0] = std::atan2(rf64[r1], rf64[r2]);
        break;
      case TV_OP_F64_POW:
        rf64[r0] = std::pow(rf64[r1], rf64[r2]);
        break;
      case TV_OP_F64_FMA:
        rf64[r0] = rf64[r1] + rf64[r2] * rf64[static_cast<uint8_t>(imm & 0xff)];
        break;
      case TV_OP_F64_FMS:
        rf64[r0] = rf64[r1] - rf64[r2] * rf64[static_cast<uint8_t>(imm & 0xff)];
        break;
      case TV_OP_F64_CLAMP: {
        const double x = rf64[r1];
        const double lo = rf64[r2];
        const double hi = rf64[static_cast<uint8_t>(imm & 0xff)];
        const double t = x < hi ? x : hi;
        rf64[r0] = t > lo ? t : lo;
        break;
      }

      // ---- Scalar i32 ----
      case TV_OP_I32_ADD:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) + static_cast<uint32_t>(ri32[r2]));
        break;
      case TV_OP_I32_SUB:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) - static_cast<uint32_t>(ri32[r2]));
        break;
      case TV_OP_I32_IMUL:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) * static_cast<uint32_t>(ri32[r2]));
        break;
      case TV_OP_I32_DIV:
        ri32[r0] = (ri32[r2] == 0 || (ri32[r1] == (-2147483647 - 1) && ri32[r2] == -1))
            ? ri32[r1]
            : (ri32[r1] / ri32[r2]);
        break;
      case TV_OP_I32_REM:
        ri32[r0] = (ri32[r2] == 0 || (ri32[r1] == (-2147483647 - 1) && ri32[r2] == -1))
            ? 0
            : (ri32[r1] % ri32[r2]);
        break;
      case TV_OP_I32_NEG:
        ri32[r0] = static_cast<int32_t>(0u - static_cast<uint32_t>(ri32[r1]));
        break;
      case TV_OP_I32_AND:
        ri32[r0] = ri32[r1] & ri32[r2];
        break;
      case TV_OP_I32_OR:
        ri32[r0] = ri32[r1] | ri32[r2];
        break;
      case TV_OP_I32_XOR:
        ri32[r0] = ri32[r1] ^ ri32[r2];
        break;
      case TV_OP_I32_SHL:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) << (static_cast<uint32_t>(ri32[r2]) & 31u));
        break;
      case TV_OP_I32_SHR:
        ri32[r0] = ri32[r1] >> (static_cast<uint32_t>(ri32[r2]) & 31u);
        break;
      case TV_OP_I32_USHR:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) >> (static_cast<uint32_t>(ri32[r2]) & 31u));
        break;
      case TV_OP_I32_NOT:
        ri32[r0] = ri32[r1] == 0 ? 1 : 0;
        break;
      case TV_OP_I32_BNOT:
        ri32[r0] = ~ri32[r1];
        break;
      case TV_OP_I32_ROTL: {
        const uint32_t s = static_cast<uint32_t>(imm) & 31u;
        const uint32_t v = static_cast<uint32_t>(ri32[r1]);
        ri32[r0] = static_cast<int32_t>(s == 0u ? v : ((v << s) | (v >> (32u - s))));
        break;
      }
      case TV_OP_I32_ADD_IMM:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) + static_cast<uint32_t>(imm));
        break;
      case TV_OP_I32_IMUL_IMM:
        ri32[r0] = static_cast<int32_t>(static_cast<uint32_t>(ri32[r1]) * static_cast<uint32_t>(imm));
        break;
      case TV_OP_I32_IMUL_ROTL: {
        const uint32_t prod = static_cast<uint32_t>(ri32[r1]) * static_cast<uint32_t>(imm);
        const uint32_t s = static_cast<uint32_t>(r2) & 31u;
        ri32[r0] = static_cast<int32_t>(s == 0u ? prod : ((prod << s) | (prod >> (32u - s))));
        break;
      }

      // ---- Comparisons ----
      case TV_OP_CMP_F64_LT: ri32[r0] = rf64[r1] < rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_F64_LE: ri32[r0] = rf64[r1] <= rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_F64_GT: ri32[r0] = rf64[r1] > rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_F64_GE: ri32[r0] = rf64[r1] >= rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_F64_EQ: ri32[r0] = rf64[r1] == rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_F64_NE: ri32[r0] = rf64[r1] != rf64[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_LT: ri32[r0] = ri32[r1] < ri32[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_LE: ri32[r0] = ri32[r1] <= ri32[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_GT: ri32[r0] = ri32[r1] > ri32[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_GE: ri32[r0] = ri32[r1] >= ri32[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_EQ: ri32[r0] = ri32[r1] == ri32[r2] ? 1 : 0; break;
      case TV_OP_CMP_I32_NE: ri32[r0] = ri32[r1] != ri32[r2] ? 1 : 0; break;

      // ---- Branches & Fused Loops ----
      case TV_OP_JMP:
        pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_JMP_TRUE:
        if (ri32[r0] != 0) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_JMP_FALSE:
        if (ri32[r0] == 0) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_F64_LT:
        if (rf64[r0] < rf64[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_F64_LE:
        if (rf64[r0] <= rf64[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_F64_GT:
        if (rf64[r0] > rf64[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_F64_GE:
        if (rf64[r0] >= rf64[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_LT:
        if (ri32[r0] < ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_LE:
        if (ri32[r0] <= ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_GT:
        if (ri32[r0] > ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_GE:
        if (ri32[r0] >= ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_EQ:
        if (ri32[r0] == ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_BR_I32_NE:
        if (ri32[r0] != ri32[r1]) pc = static_cast<uint32_t>(imm);
        break;
      case TV_OP_FOR_INC_LT_I32: {
        const int32_t step = r2 == 0u ? 1 : static_cast<int32_t>(r2);
        const int32_t next = static_cast<int32_t>(static_cast<uint32_t>(ri32[r0]) + static_cast<uint32_t>(step));
        ri32[r0] = next;
        if (next < ri32[r1]) {
          pc = static_cast<uint32_t>(imm);
        }
        break;
      }

      // ---- TypedArray & String Pool Views ----
      case TV_OP_BUF_LEN_ELEMS:
        ri32[r0] = (r1 < 16u) ? static_cast<int32_t>(rbuf[r1].byte_length >> (r2 & 7u)) : 0;
        break;
      case TV_OP_F32_LOAD: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r2]);
        if (bv.data != nullptr && uint64_t(idx) * 4ull + 4ull <= bv.byte_length) {
          float fv = 0.0f;
          std::memcpy(&fv, bv.data + idx * 4u, 4);
          rf64[r0] = static_cast<double>(fv);
        } else {
          rf64[r0] = 0.0;
        }
        break;
      }
      case TV_OP_F32_STORE: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r1]);
        if (bv.data != nullptr && uint64_t(idx) * 4ull + 4ull <= bv.byte_length) {
          const float fv = static_cast<float>(rf64[r2]);
          std::memcpy(bv.data + idx * 4u, &fv, 4);
        }
        break;
      }
      case TV_OP_F64_LOAD: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r2]);
        if (bv.data != nullptr && uint64_t(idx) * 8ull + 8ull <= bv.byte_length) {
          double dv = 0.0;
          std::memcpy(&dv, bv.data + idx * 8u, 8);
          rf64[r0] = dv;
        } else {
          rf64[r0] = 0.0;
        }
        break;
      }
      case TV_OP_F64_STORE: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r1]);
        if (bv.data != nullptr && uint64_t(idx) * 8ull + 8ull <= bv.byte_length) {
          const double dv = rf64[r2];
          std::memcpy(bv.data + idx * 8u, &dv, 8);
        }
        break;
      }
      case TV_OP_I32_LOAD: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r2]);
        if (bv.data != nullptr && uint64_t(idx) * 4ull + 4ull <= bv.byte_length) {
          int32_t iv = 0;
          std::memcpy(&iv, bv.data + idx * 4u, 4);
          ri32[r0] = iv;
        } else {
          ri32[r0] = 0;
        }
        break;
      }
      case TV_OP_I32_STORE: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r1]);
        if (bv.data != nullptr && uint64_t(idx) * 4ull + 4ull <= bv.byte_length) {
          const int32_t iv = ri32[r2];
          std::memcpy(bv.data + idx * 4u, &iv, 4);
        }
        break;
      }
      case TV_OP_U8_LOAD: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r2]);
        ri32[r0] = (bv.data != nullptr && idx < bv.byte_length) ? static_cast<int32_t>(bv.data[idx]) : 0;
        break;
      }
      case TV_OP_U8_STORE: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        const uint32_t idx = static_cast<uint32_t>(ri32[r1]);
        if (bv.data != nullptr && idx < bv.byte_length) {
          bv.data[idx] = static_cast<uint8_t>(ri32[r2] & 0xff);
        }
        break;
      }
      case TV_OP_CONST_STR_LEN: {
        const uint32_t sid = static_cast<uint32_t>(imm);
        ri32[r0] = (sid < fn.const_strings.size())
            ? static_cast<int32_t>(fn.const_strings[sid].size())
            : 0;
        break;
      }
      case TV_OP_CONST_STR_CHAR: {
        const uint32_t sid = static_cast<uint32_t>(imm);
        const uint32_t idx = static_cast<uint32_t>(ri32[r1]);
        ri32[r0] = (sid < fn.const_strings.size() && idx < fn.const_strings[sid].size())
            ? static_cast<int32_t>(fn.const_strings[sid][idx])
            : 0;
        break;
      }
      case TV_OP_BYTE_LOAD_F32: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 4u <= bv.byte_length) {
          float fv = 0.0f;
          std::memcpy(&fv, bv.data + bOff, 4u);
          rf64[r0] = static_cast<double>(fv);
        } else {
          rf64[r0] = 0.0;
        }
        break;
      }
      case TV_OP_BYTE_STORE_F32: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 4u <= bv.byte_length) {
          const float fv = static_cast<float>(rf64[r0]);
          std::memcpy(bv.data + bOff, &fv, 4u);
        }
        break;
      }
      case TV_OP_BYTE_LOAD_F64: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 8u <= bv.byte_length) {
          double dv = 0.0;
          std::memcpy(&dv, bv.data + bOff, 8u);
          rf64[r0] = dv;
        } else {
          rf64[r0] = 0.0;
        }
        break;
      }
      case TV_OP_BYTE_STORE_F64: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 8u <= bv.byte_length) {
          const double dv = rf64[r0];
          std::memcpy(bv.data + bOff, &dv, 8u);
        }
        break;
      }
      case TV_OP_BYTE_LOAD_I32: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 4u <= bv.byte_length) {
          int32_t iv = 0;
          std::memcpy(&iv, bv.data + bOff, 4u);
          ri32[r0] = iv;
        } else {
          ri32[r0] = 0;
        }
        break;
      }
      case TV_OP_BYTE_STORE_I32: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff + 4u <= bv.byte_length) {
          const int32_t iv = ri32[r0];
          std::memcpy(bv.data + bOff, &iv, 4u);
        }
        break;
      }
      case TV_OP_BYTE_LOAD_U8: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        ri32[r0] = bOff < bv.byte_length ? static_cast<int32_t>(bv.data[bOff]) : 0;
        break;
      }
      case TV_OP_BYTE_STORE_U8: {
        const TvBufferView &bv = rbuf[r1 & 15u];
        const uint32_t bOff = static_cast<uint32_t>(ri32[r2]) + static_cast<uint32_t>(imm);
        if (bOff < bv.byte_length) {
          bv.data[bOff] = static_cast<uint8_t>(ri32[r0] & 0xff);
        }
        break;
      }
      case TV_OP_BUF_LEN_STRIDE: {
        const uint32_t stride = static_cast<uint32_t>(imm);
        ri32[r0] = stride > 0u ? static_cast<int32_t>(rbuf[r1 & 15u].byte_length / stride) : 0;
        break;
      }

      // ---- 128-bit WASM SIMD Vector3 & Batch Superinstructions ----
      case TV_OP_VEC3_SET:
        rv128[r0 & 63u] = vec3_make(
            static_cast<float>(rf64[r1]),
            static_cast<float>(rf64[r2]),
            static_cast<float>(rf64[static_cast<uint8_t>(imm & 0xff)]));
        break;
      case TV_OP_VEC3_UNPACK:
        vec3_unpack(rv128[static_cast<uint8_t>(imm & 63)], rf64[r0], rf64[r1], rf64[r2]);
        break;
      case TV_OP_VEC3_ADD:
        rv128[r0 & 63u] = vec3_add(rv128[r1 & 63u], rv128[r2 & 63u]);
        break;
      case TV_OP_VEC3_SUB:
        rv128[r0 & 63u] = vec3_sub(rv128[r1 & 63u], rv128[r2 & 63u]);
        break;
      case TV_OP_VEC3_SCALE:
        rv128[r0 & 63u] = vec3_scale(rv128[r1 & 63u], static_cast<float>(rf64[r2]));
        break;
      case TV_OP_VEC3_MAD:
        rv128[r0 & 63u] = vec3_mad(
            rv128[r1 & 63u],
            rv128[r2 & 63u],
            static_cast<float>(rf64[static_cast<uint8_t>(imm & 0xff)]));
        break;
      case TV_OP_VEC3_DOT:
        rf64[r0] = static_cast<double>(vec3_dot(rv128[r1 & 63u], rv128[r2 & 63u]));
        break;
      case TV_OP_VEC3_LEN_SQ:
        rf64[r0] = static_cast<double>(vec3_dot(rv128[r1 & 63u], rv128[r1 & 63u]));
        break;
      case TV_OP_VEC3_LEN:
        rf64[r0] = std::sqrt(static_cast<double>(vec3_dot(rv128[r1 & 63u], rv128[r1 & 63u])));
        break;
      case TV_OP_VEC3_DIST_SQ: {
        const Vec4f d = vec3_sub(rv128[r1 & 63u], rv128[r2 & 63u]);
        rf64[r0] = static_cast<double>(vec3_dot(d, d));
        break;
      }
      case TV_OP_VEC3_NORMALIZE: {
        const Vec4f &v = rv128[r1 & 63u];
        const float lsq = vec3_dot(v, v);
        rv128[r0 & 63u] = (lsq > 1e-12f) ? vec3_scale(v, 1.0f / std::sqrt(lsq)) : vec3_make(0.0f, 0.0f, 0.0f);
        break;
      }
      case TV_OP_SIMD_STEP_2D_STRIDE4: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        simd_step_2d_stride4(bv.data, bv.byte_length, ri32[r1], static_cast<float>(rf64[r2]));
        break;
      }
      case TV_OP_SIMD_STEP_3D_STRIDE6: {
        const TvBufferView &bv = rbuf[r0 & 15u];
        simd_step_3d_stride6(
            bv.data,
            bv.byte_length,
            ri32[r1],
            static_cast<float>(rf64[r2]),
            static_cast<float>(rf64[static_cast<uint8_t>(imm & 0xff)]));
        break;
      }

      // ---- Intra-VM Call & Host/Godot Fast Bridge ----
      case TV_OP_CALL_TVM: {
        const uint32_t callee_id = static_cast<uint32_t>(imm);
        const uint32_t call_argc = static_cast<uint32_t>(r2 & 15u);
        double sub_f64[16];
        int32_t sub_i32[16];
        TvBufferView sub_bufs[16];
        for (uint32_t a = 0; a < call_argc; ++a) {
          const uint8_t sreg = static_cast<uint8_t>(r1 + a);
          sub_f64[a] = rf64[sreg];
          sub_i32[a] = ri32[sreg];
          if (sreg < 16u) sub_bufs[a] = rbuf[sreg];
        }
        TvCallResult sub_res;
        if (!execute(callee_id, sub_f64, sub_i32, sub_bufs, call_argc, host, sub_res, depth + 1u)) {
          return false;
        }
        if (sub_res.kind == TV_RET_KIND_F64) {
          rf64[r0] = sub_res.f64_val;
        } else if (sub_res.kind == TV_RET_KIND_I32 || sub_res.kind == TV_RET_KIND_BOOL) {
          ri32[r0] = sub_res.i32_val;
        } else if (sub_res.kind == TV_RET_KIND_U32) {
          ri32[r0] = static_cast<int32_t>(sub_res.u32_val);
          rf64[r0] = static_cast<double>(sub_res.u32_val);
        }
        break;
      }
      case TV_OP_THIS_GET_F64:
        if (host != nullptr && static_cast<uint32_t>(imm) < host->fast_this_count) {
          rf64[r0] = host->fast_this_fields[static_cast<uint32_t>(imm)];
        } else {
          rf64[r0] = (host != nullptr && host->get_this_f64 != nullptr)
              ? host->get_this_f64(host->opaque_ctx, host->opaque_this, static_cast<uint32_t>(imm))
              : 0.0;
        }
        break;
      case TV_OP_THIS_SET_F64:
        if (host != nullptr && static_cast<uint32_t>(imm) < host->fast_this_count) {
          host->fast_this_fields[static_cast<uint32_t>(imm)] = rf64[r0];
        } else if (host != nullptr && host->set_this_f64 != nullptr) {
          host->set_this_f64(host->opaque_ctx, host->opaque_this, static_cast<uint32_t>(imm), rf64[r0]);
        }
        break;
      case TV_OP_THIS_GET_I32:
        ri32[r0] = (host != nullptr && host->get_this_i32 != nullptr)
            ? host->get_this_i32(host->opaque_ctx, host->opaque_this, static_cast<uint32_t>(imm))
            : 0;
        break;
      case TV_OP_THIS_SET_I32:
        if (host != nullptr && host->set_this_i32 != nullptr) {
          host->set_this_i32(host->opaque_ctx, host->opaque_this, static_cast<uint32_t>(imm), ri32[r0]);
        }
        break;
      case TV_OP_GD_SET_POS3D:
        if (host != nullptr) {
          const int32_t h = ri32[r0];
          const float fx = static_cast<float>(rf64[r1]);
          const float fy = static_cast<float>(rf64[r2]);
          const float fz = static_cast<float>(rf64[static_cast<uint8_t>(imm & 0xff)]);
          if (host->gd_set_pos3d != nullptr) {
            host->gd_set_pos3d(host->opaque_ctx, h, fx, fy, fz);
          } else if (host->gd_pos3d_table != nullptr && static_cast<uint32_t>(h) < host->gd_pos3d_cap) {
            float *p = host->gd_pos3d_table + static_cast<uint32_t>(h) * 3u;
            p[0] = fx;
            p[1] = fy;
            p[2] = fz;
          }
        }
        break;
      case TV_OP_THIS_FMA_F64:
        if (host != nullptr && static_cast<uint32_t>(imm) < host->fast_this_count) {
          const double nv = host->fast_this_fields[static_cast<uint32_t>(imm)] + rf64[r1] * rf64[r2];
          host->fast_this_fields[static_cast<uint32_t>(imm)] = nv;
          rf64[r0] = nv;
        }
        break;
      case TV_OP_THIS_FMS_F64:
        if (host != nullptr && static_cast<uint32_t>(imm) < host->fast_this_count) {
          const double nv = host->fast_this_fields[static_cast<uint32_t>(imm)] - rf64[r1] * rf64[r2];
          host->fast_this_fields[static_cast<uint32_t>(imm)] = nv;
          rf64[r0] = nv;
        }
        break;
      case TV_OP_GD_GET_POS3D:
        if (host != nullptr && host->gd_get_pos3d != nullptr) {
          float xyz[3] = {0.0f, 0.0f, 0.0f};
          host->gd_get_pos3d(host->opaque_ctx, ri32[static_cast<uint8_t>(imm & 0xff)], xyz);
          rf64[r0] = static_cast<double>(xyz[0]);
          rf64[r1] = static_cast<double>(xyz[1]);
          rf64[r2] = static_cast<double>(xyz[2]);
        } else {
          rf64[r0] = rf64[r1] = rf64[r2] = 0.0;
        }
        break;
      case TV_OP_GD_SET_ROT3D:
        if (host != nullptr && host->gd_set_rot3d != nullptr) {
          const int32_t h = ri32[r0];
          const float fx = static_cast<float>(rf64[r1]);
          const float fy = static_cast<float>(rf64[r2]);
          const float fz = static_cast<float>(rf64[static_cast<uint8_t>(imm & 0xff)]);
          host->gd_set_rot3d(host->opaque_ctx, h, fx, fy, fz);
        }
        break;
      case TV_OP_GD_GET_ROT3D:
        if (host != nullptr && host->gd_get_rot3d != nullptr) {
          float xyz[3] = {0.0f, 0.0f, 0.0f};
          host->gd_get_rot3d(host->opaque_ctx, ri32[static_cast<uint8_t>(imm & 0xff)], xyz);
          rf64[r0] = static_cast<double>(xyz[0]);
          rf64[r1] = static_cast<double>(xyz[1]);
          rf64[r2] = static_cast<double>(xyz[2]);
        } else {
          rf64[r0] = rf64[r1] = rf64[r2] = 0.0;
        }
        break;
      case TV_OP_GD_CALL_VOID_F64:
        if (host != nullptr && host->gd_call_void_f64 != nullptr) {
          host->gd_call_void_f64(host->opaque_ctx, ri32[r0], imm, rf64[r1]);
        }
        break;
      case TV_OP_OBJ_GET_F64: {
        const int32_t oid = ri32[r1];
        const uint32_t slot = static_cast<uint32_t>(imm);
        if (host != nullptr && oid >= 0 && static_cast<uint32_t>(oid) < host->fast_obj_table_cap &&
            host->fast_obj_fields_table != nullptr &&
            host->fast_obj_fields_table[oid] != nullptr &&
            slot < host->fast_obj_counts_table[oid]) {
          rf64[r0] = host->fast_obj_fields_table[oid][slot];
        } else if (host != nullptr && host->get_obj_f64 != nullptr) {
          rf64[r0] = host->get_obj_f64(host->opaque_ctx, oid, slot);
        } else {
          rf64[r0] = 0.0;
        }
        break;
      }
      case TV_OP_OBJ_SET_F64: {
        const int32_t oid = ri32[r1];
        const uint32_t slot = static_cast<uint32_t>(imm);
        if (host != nullptr && oid >= 0 && static_cast<uint32_t>(oid) < host->fast_obj_table_cap &&
            host->fast_obj_fields_table != nullptr &&
            host->fast_obj_fields_table[oid] != nullptr &&
            slot < host->fast_obj_counts_table[oid]) {
          host->fast_obj_fields_table[oid][slot] = rf64[r0];
        } else if (host != nullptr && host->set_obj_f64 != nullptr) {
          host->set_obj_f64(host->opaque_ctx, oid, slot, rf64[r0]);
        }
        break;
      }
      case TV_OP_OBJ_FMA_F64: {
        const int32_t oid = ri32[r0];
        const uint32_t slot = static_cast<uint32_t>(imm);
        if (host != nullptr && oid >= 0 && static_cast<uint32_t>(oid) < host->fast_obj_table_cap &&
            host->fast_obj_fields_table != nullptr &&
            host->fast_obj_fields_table[oid] != nullptr &&
            slot < host->fast_obj_counts_table[oid]) {
          host->fast_obj_fields_table[oid][slot] += rf64[r1] * rf64[r2];
        } else if (host != nullptr && host->get_obj_f64 != nullptr && host->set_obj_f64 != nullptr) {
          const double cur = host->get_obj_f64(host->opaque_ctx, oid, slot);
          host->set_obj_f64(host->opaque_ctx, oid, slot, cur + rf64[r1] * rf64[r2]);
        }
        break;
      }
      case TV_OP_OBJ_FMS_F64: {
        const int32_t oid = ri32[r0];
        const uint32_t slot = static_cast<uint32_t>(imm);
        if (host != nullptr && oid >= 0 && static_cast<uint32_t>(oid) < host->fast_obj_table_cap &&
            host->fast_obj_fields_table != nullptr &&
            host->fast_obj_fields_table[oid] != nullptr &&
            slot < host->fast_obj_counts_table[oid]) {
          host->fast_obj_fields_table[oid][slot] -= rf64[r1] * rf64[r2];
        } else if (host != nullptr && host->get_obj_f64 != nullptr && host->set_obj_f64 != nullptr) {
          const double cur = host->get_obj_f64(host->opaque_ctx, oid, slot);
          host->set_obj_f64(host->opaque_ctx, oid, slot, cur - rf64[r1] * rf64[r2]);
        }
        break;
      }
      case TV_OP_GD_PTRCALL_VOID_0:
        if (host != nullptr && host->gd_ptrcall_void_0 != nullptr) {
          const uint32_t packed = static_cast<uint32_t>(imm);
          host->gd_ptrcall_void_0(host->opaque_ctx, ri32[r0], packed & 0xffffu, packed >> 16);
        }
        break;
      case TV_OP_GD_PTRCALL_F64_1:
        if (host != nullptr && host->gd_ptrcall_f64_1 != nullptr) {
          const uint32_t packed = static_cast<uint32_t>(imm);
          rf64[r0] = host->gd_ptrcall_f64_1(host->opaque_ctx, ri32[r1], packed & 0xffffu, packed >> 16, rf64[r2]);
        } else {
          rf64[r0] = 0.0;
        }
        break;
      case TV_OP_GD_PTRCALL_VEC3:
        if (host != nullptr && host->gd_ptrcall_vec3 != nullptr) {
          const uint32_t packed = static_cast<uint32_t>(imm);
          host->gd_ptrcall_vec3(
              host->opaque_ctx,
              ri32[r0],
              packed & 0xffffu,
              packed >> 16,
              rf64[r1],
              rf64[r2],
              rf64[(r2 + 1u) & 127u]);
        }
        break;
      case TV_OP_GD_PROP_SET_F64:
        if (host != nullptr && host->gd_prop_set_f64 != nullptr) {
          const uint32_t packed = static_cast<uint32_t>(imm);
          host->gd_prop_set_f64(host->opaque_ctx, ri32[r0], packed & 0xffffu, packed >> 16, rf64[r1]);
        }
        break;
      case TV_OP_GD_PROP_GET_F64:
        if (host != nullptr && host->gd_prop_get_f64 != nullptr) {
          const uint32_t packed = static_cast<uint32_t>(imm);
          rf64[r0] = host->gd_prop_get_f64(host->opaque_ctx, ri32[r1], packed & 0xffffu, packed >> 16);
        } else {
          rf64[r0] = 0.0;
        }
        break;

      // ---- Generic (class_id, member_id) Godot property & common-signature method opcodes ----
      case TV_OP_GD_PROP_GET_VEC3: {
        const uint32_t uimm = static_cast<uint32_t>(imm);
        const uint8_t recv_reg = static_cast<uint8_t>(uimm & 0x7fu);
        const uint32_t midx = uimm >> 8u;
        double xyz[3] = {0.0, 0.0, 0.0};
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_get_vec3 == nullptr ||
            !host->gd_generic_prop_get_vec3(
                host->opaque_ctx, ri32[recv_reg], gdm[midx].class_id, gdm[midx].member_id, xyz)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_get_vec3);
        rf64[r0] = xyz[0];
        rf64[r1] = xyz[1];
        rf64[r2] = xyz[2];
        break;
      }
      case TV_OP_GD_PROP_SET_VEC3: {
        const uint32_t uimm = static_cast<uint32_t>(imm);
        const uint8_t recv_reg = static_cast<uint8_t>(uimm & 0x7fu);
        const uint32_t midx = uimm >> 8u;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_set_vec3 == nullptr ||
            !host->gd_generic_prop_set_vec3(
                host->opaque_ctx, ri32[recv_reg], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r0], rf64[r1], rf64[r2])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_set_vec3);
        break;
      }
      case TV_OP_GD_PROP_GET_VEC2: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        double xy[2] = {0.0, 0.0};
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_get_vec2 == nullptr ||
            !host->gd_generic_prop_get_vec2(
                host->opaque_ctx, ri32[r2], gdm[midx].class_id, gdm[midx].member_id, xy)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_get_vec2);
        rf64[r0] = xy[0];
        rf64[r1] = xy[1];
        break;
      }
      case TV_OP_GD_PROP_SET_VEC2: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_set_vec2 == nullptr ||
            !host->gd_generic_prop_set_vec2(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r1], rf64[r2])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_set_vec2);
        break;
      }
      case TV_OP_GD_PROP_GET_F64_EX: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        double v = 0.0;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_get_f64 == nullptr ||
            !host->gd_generic_prop_get_f64(
                host->opaque_ctx, ri32[r1], gdm[midx].class_id, gdm[midx].member_id, &v)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_get_f64);
        rf64[r0] = v;
        break;
      }
      case TV_OP_GD_PROP_SET_F64_EX: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_set_f64 == nullptr ||
            !host->gd_generic_prop_set_f64(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r1], r2 != 0u)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_set_f64);
        break;
      }
      case TV_OP_GD_PROP_GET_BOOL: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        int32_t bv = 0;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_get_bool == nullptr ||
            !host->gd_generic_prop_get_bool(
                host->opaque_ctx, ri32[r1], gdm[midx].class_id, gdm[midx].member_id, &bv)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_get_bool);
        ri32[r0] = bv != 0 ? 1 : 0;
        break;
      }
      case TV_OP_GD_PROP_SET_BOOL: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (midx >= gdm_len || host == nullptr || host->gd_generic_prop_set_bool == nullptr ||
            !host->gd_generic_prop_set_bool(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id, ri32[r1] != 0)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_set_bool);
        break;
      }
      case TV_OP_GD_PROP_GET_COLOR: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        double rgba[4] = {0.0, 0.0, 0.0, 1.0};
        if (midx >= gdm_len || r0 > 124u || host == nullptr || host->gd_generic_prop_get_color == nullptr ||
            !host->gd_generic_prop_get_color(
                host->opaque_ctx, ri32[r1], gdm[midx].class_id, gdm[midx].member_id, rgba)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_get_color);
        rf64[r0] = rgba[0];
        rf64[r0 + 1u] = rgba[1];
        rf64[r0 + 2u] = rgba[2];
        rf64[r0 + 3u] = rgba[3];
        break;
      }
      case TV_OP_GD_PROP_SET_COLOR: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (midx >= gdm_len || r1 > 124u || host == nullptr || host->gd_generic_prop_set_color == nullptr ||
            !host->gd_generic_prop_set_color(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r1], rf64[r1 + 1u], rf64[r1 + 2u], rf64[r1 + 3u])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_prop_set_color);
        break;
      }
      case TV_OP_GD_CALL_0_EX: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        double out_f = 0.0;
        int32_t out_i = 0;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_call_0 == nullptr ||
            !host->gd_generic_call_0(
                host->opaque_ctx, ri32[r1], gdm[midx].class_id, gdm[midx].member_id, &out_f, &out_i)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_call_0);
        if (r2 == 1u) rf64[r0] = out_f;
        else if (r2 == 2u) ri32[r0] = out_i;
        break;
      }
      case TV_OP_GD_CALL_1_F64_EX: {
        const uint32_t uimm = static_cast<uint32_t>(imm);
        const uint32_t midx = uimm & 0xffffffu;
        const uint8_t flags = static_cast<uint8_t>(uimm >> 24u);
        const bool arg_is_int = (flags & 1u) != 0u;
        const bool arg_is_bool = (flags & 2u) != 0u;
        const bool ret_to_i32 = (flags & 4u) != 0u;
        const bool ret_to_f64 = (flags & 8u) != 0u;
        const double arg_val = (arg_is_int || arg_is_bool) ? static_cast<double>(ri32[r2]) : rf64[r2];
        double out_f = 0.0;
        int32_t out_i = 0;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_call_1_num == nullptr ||
            !host->gd_generic_call_1_num(
                host->opaque_ctx, ri32[r1], gdm[midx].class_id, gdm[midx].member_id,
                arg_val, arg_is_bool, arg_is_int, &out_f, &out_i)) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_call_1_num);
        if (ret_to_f64) rf64[r0] = out_f;
        else if (ret_to_i32) ri32[r0] = out_i;
        break;
      }
      case TV_OP_GD_CALL_1_VEC3_EX: {
        const uint32_t uimm = static_cast<uint32_t>(imm);
        const uint8_t recv_reg = static_cast<uint8_t>(uimm & 0x7fu);
        const uint32_t midx = uimm >> 8u;
        if (midx >= gdm_len || host == nullptr || host->gd_generic_call_1_vec3 == nullptr ||
            !host->gd_generic_call_1_vec3(
                host->opaque_ctx, ri32[recv_reg], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r0], rf64[r1], rf64[r2])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_call_1_vec3);
        break;
      }
      case TV_OP_GD_CALL_1_OBJ_EX: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (midx >= gdm_len || host == nullptr || host->gd_generic_call_1_obj == nullptr ||
            !host->gd_generic_call_1_obj(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id, ri32[r1])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, midx >= gdm_len ? -101 : -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_call_1_obj);
        break;
      }
      case TV_OP_GD_SELF_HANDLE:
        ri32[r0] = host != nullptr ? host->self_node_handle : -1;
        break;
      case TV_OP_GD_CALL_1_VEC2_EX: {
        const uint32_t midx = static_cast<uint32_t>(imm);
        if (r0 >= 128u || r1 >= 128u || r2 >= 128u || midx >= gdm_len) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, -101};
          return false;
        }
        if (host == nullptr || host->gd_generic_call_1_vec2 == nullptr ||
            !host->gd_generic_call_1_vec2(
                host->opaque_ctx, ri32[r0], gdm[midx].class_id, gdm[midx].member_id,
                rf64[r1], rf64[r2])) {
          JB_P3_DIAG_INC(tvm_gd_call_failures);
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap = {true, func_id, pc - 1u, op, -100};
          return false;
        }
        JB_P3_DIAG_INC(tvm_gd_call_1_vec2);
        break;
      }
      case TV_OP_TRAP:
        if (r0 == 0u || ri32[r1] == 0) {
          JB_P3_DIAG_INC(tvm_exec_traps);
          last_trap.trapped = true;
          last_trap.func_id = func_id;
          last_trap.pc = pc - 1u;
          last_trap.opcode = op;
          last_trap.trap_code = imm;
          return false;
        }
        break;

      // ---- Returns ----
      case TV_OP_RET_VOID:
        out_result.kind = TV_RET_KIND_VOID;
        return true;
      case TV_OP_RET_F64:
        out_result.kind = TV_RET_KIND_F64;
        out_result.f64_val = rf64[r0];
        return true;
      case TV_OP_RET_I32:
        out_result.kind = TV_RET_KIND_I32;
        out_result.i32_val = ri32[r0];
        out_result.f64_val = static_cast<double>(ri32[r0]);
        return true;
      case TV_OP_RET_U32:
        out_result.kind = TV_RET_KIND_U32;
        out_result.u32_val = static_cast<uint32_t>(ri32[r0]);
        out_result.f64_val = static_cast<double>(out_result.u32_val);
        return true;
      case TV_OP_RET_BOOL:
        out_result.kind = TV_RET_KIND_BOOL;
        out_result.i32_val = ri32[r0] != 0 ? 1 : 0;
        return true;

      default:
        JB_P3_DIAG_INC(tvm_exec_traps);
        last_trap.trapped = true;
        last_trap.func_id = func_id;
        last_trap.pc = pc - 1u;
        last_trap.opcode = op;
        last_trap.trap_code = -1;
        return false;
    }
  }

  out_result.kind = TV_RET_KIND_VOID;
  return true;
}

} // namespace godottsx::hotupdate
