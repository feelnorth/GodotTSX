#include "ts_register_vm.h"

extern "C" {
#include "quickjs.h"
}

#include <array>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace {

using namespace godottsx::hotupdate;

// ============================================================================
// 1. Constant-Time Wipe & Masked SHA-256 / HMAC / HKDF / ChaCha20-Poly1305
//    (100% compatible with GodotTSX v4.2 .jse format version = 2)
// ============================================================================

void secure_zero(void *ptr, size_t len) noexcept {
  if (ptr == nullptr || len == 0) return;
  volatile uint8_t *vp = static_cast<volatile uint8_t *>(ptr);
  for (size_t i = 0; i < len; ++i) {
    vp[i] = 0;
  }
}

inline uint32_t load_le32(const uint8_t *p) noexcept {
  return static_cast<uint32_t>(p[0]) |
      (static_cast<uint32_t>(p[1]) << 8) |
      (static_cast<uint32_t>(p[2]) << 16) |
      (static_cast<uint32_t>(p[3]) << 24);
}

inline void store_le32(uint8_t *p, uint32_t v) noexcept {
  p[0] = static_cast<uint8_t>(v & 0xffu);
  p[1] = static_cast<uint8_t>((v >> 8) & 0xffu);
  p[2] = static_cast<uint8_t>((v >> 16) & 0xffu);
  p[3] = static_cast<uint8_t>((v >> 24) & 0xffu);
}

inline void store_le64(uint8_t *p, uint64_t v) noexcept {
  for (int i = 0; i < 8; ++i) {
    p[i] = static_cast<uint8_t>((v >> (i * 8)) & 0xffu);
  }
}

inline uint32_t load_be32(const uint8_t *p) noexcept {
  return (static_cast<uint32_t>(p[0]) << 24) |
      (static_cast<uint32_t>(p[1]) << 16) |
      (static_cast<uint32_t>(p[2]) << 8) |
      static_cast<uint32_t>(p[3]);
}

inline void store_be32(uint8_t *p, uint32_t v) noexcept {
  p[0] = static_cast<uint8_t>((v >> 24) & 0xffu);
  p[1] = static_cast<uint8_t>((v >> 16) & 0xffu);
  p[2] = static_cast<uint8_t>((v >> 8) & 0xffu);
  p[3] = static_cast<uint8_t>(v & 0xffu);
}

inline uint32_t rotr32(uint32_t x, uint32_t n) noexcept {
  return (x >> n) | (x << (32u - n));
}

inline uint32_t rotl32(uint32_t x, uint32_t n) noexcept {
  return (x << n) | (x >> (32u - n));
}

constexpr uint32_t sha_mask(uint32_t idx) noexcept {
  uint32_t x = (idx + 1u) * 0x9e3779b9u ^ 0x5bd1e995u;
  x ^= x >> 15;
  x *= 0x2c1b3c6du;
  x ^= x >> 12;
  return x;
}

constexpr std::array<uint32_t, 8> make_masked_iv() noexcept {
  constexpr uint32_t raw[8] = {
      0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
      0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u,
  };
  std::array<uint32_t, 8> out{};
  for (uint32_t i = 0; i < 8; ++i) out[i] = raw[i] ^ sha_mask(i + 100u);
  return out;
}

constexpr std::array<uint32_t, 64> make_masked_k() noexcept {
  constexpr uint32_t raw[64] = {
      0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
      0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
      0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
      0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
      0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
      0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
      0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
      0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u,
  };
  std::array<uint32_t, 64> out{};
  for (uint32_t i = 0; i < 64; ++i) out[i] = raw[i] ^ sha_mask(i);
  return out;
}

constexpr auto kShaIvMasked = make_masked_iv();
constexpr auto kShaKMasked = make_masked_k();

struct Sha256 {
  uint32_t state[8];
  uint64_t total_len = 0;
  uint8_t buf[64]{};
  size_t buf_len = 0;

  Sha256() noexcept {
    volatile uint32_t z = 0;
    for (uint32_t i = 0; i < 8; ++i) {
      state[i] = kShaIvMasked[i] ^ sha_mask(i + 100u + z);
    }
  }

  void compress(const uint8_t block[64]) noexcept {
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) w[i] = load_be32(block + i * 4);
    for (int i = 16; i < 64; ++i) {
      const uint32_t s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
      const uint32_t s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = state[0], b = state[1], c = state[2], d = state[3];
    uint32_t e = state[4], f = state[5], g = state[6], h = state[7];
    volatile uint32_t z = 0;
    for (uint32_t i = 0; i < 64; ++i) {
      const uint32_t ki = kShaKMasked[i] ^ sha_mask(i + z);
      const uint32_t S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const uint32_t ch = (e & f) ^ ((~e) & g);
      const uint32_t t1 = h + S1 + ch + ki + w[i];
      const uint32_t S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      const uint32_t t2 = S0 + maj;
      h = g; g = f; f = e; e = d + t1;
      d = c; c = b; b = a; a = t1 + t2;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
  }

  void update(const uint8_t *data, size_t len) noexcept {
    if (len == 0 || data == nullptr) return;
    total_len += len;
    size_t off = 0;
    if (buf_len > 0) {
      const size_t take = (len < (64 - buf_len)) ? len : (64 - buf_len);
      std::memcpy(buf + buf_len, data, take);
      buf_len += take;
      off += take;
      if (buf_len == 64) {
        compress(buf);
        buf_len = 0;
      }
    }
    while (off + 64 <= len) {
      compress(data + off);
      off += 64;
    }
    if (off < len) {
      buf_len = len - off;
      std::memcpy(buf, data + off, buf_len);
    }
  }

  void finish(uint8_t out[32]) noexcept {
    const uint64_t bits = total_len * 8ull;
    uint8_t pad = 0x80u;
    update(&pad, 1);
    uint8_t zero = 0u;
    while (buf_len != 56) update(&zero, 1);
    uint8_t len_be[8];
    store_be32(len_be, static_cast<uint32_t>(bits >> 32));
    store_be32(len_be + 4, static_cast<uint32_t>(bits & 0xffffffffu));
    update(len_be, 8);
    for (int i = 0; i < 8; ++i) store_be32(out + i * 4, state[i]);
    secure_zero(this, sizeof(*this));
  }
};

void sha256_once(const uint8_t *data, size_t len, uint8_t out[32]) noexcept {
  Sha256 ctx;
  ctx.update(data, len);
  ctx.finish(out);
}

void hmac_sha256(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t msg_len, uint8_t out[32]) noexcept {
  uint8_t kblock[64]{};
  if (key_len > 64) {
    sha256_once(key, key_len, kblock);
  } else if (key_len > 0) {
    std::memcpy(kblock, key, key_len);
  }
  uint8_t ipad[64], opad[64];
  for (int i = 0; i < 64; ++i) {
    ipad[i] = kblock[i] ^ 0x36u;
    opad[i] = kblock[i] ^ 0x5cu;
  }
  uint8_t inner[32];
  Sha256 ictx;
  ictx.update(ipad, 64);
  ictx.update(msg, msg_len);
  ictx.finish(inner);

  Sha256 octx;
  octx.update(opad, 64);
  octx.update(inner, 32);
  octx.finish(out);

  secure_zero(kblock, sizeof(kblock));
  secure_zero(ipad, sizeof(ipad));
  secure_zero(opad, sizeof(opad));
  secure_zero(inner, sizeof(inner));
}

void hkdf_sha256_32(const uint8_t ikm[32], const uint8_t salt[16], const char *info, size_t info_len, uint8_t out[32]) noexcept {
  uint8_t prk[32];
  hmac_sha256(salt, 16, ikm, 32, prk);
  uint8_t buf[64];
  if (info_len > 60) info_len = 60;
  std::memcpy(buf, info, info_len);
  buf[info_len] = 0x01u;
  hmac_sha256(prk, 32, buf, info_len + 1, out);
  secure_zero(prk, sizeof(prk));
  secure_zero(buf, sizeof(buf));
}

inline void chacha_qr(uint32_t &a, uint32_t &b, uint32_t &c, uint32_t &d) noexcept {
  a += b; d ^= a; d = rotl32(d, 16);
  c += d; b ^= c; b = rotl32(b, 12);
  a += b; d ^= a; d = rotl32(d, 8);
  c += d; b ^= c; b = rotl32(b, 7);
}

void chacha20_block(const uint8_t key[32], uint32_t counter, const uint8_t nonce[12], uint8_t out[64]) noexcept {
  uint32_t st[16];
  // "expand 32-byte k" constructed without literal string signature
  st[0] = 0x61707865u;
  st[1] = 0x3320646eu;
  st[2] = 0x79622d32u;
  st[3] = 0x6b206574u;
  for (int i = 0; i < 8; ++i) st[4 + i] = load_le32(key + i * 4);
  st[12] = counter;
  st[13] = load_le32(nonce + 0);
  st[14] = load_le32(nonce + 4);
  st[15] = load_le32(nonce + 8);

  uint32_t w[16];
  std::memcpy(w, st, sizeof(st));
  for (int i = 0; i < 10; ++i) {
    chacha_qr(w[0], w[4], w[8], w[12]);
    chacha_qr(w[1], w[5], w[9], w[13]);
    chacha_qr(w[2], w[6], w[10], w[14]);
    chacha_qr(w[3], w[7], w[11], w[15]);
    chacha_qr(w[0], w[5], w[10], w[15]);
    chacha_qr(w[1], w[6], w[11], w[12]);
    chacha_qr(w[2], w[7], w[8], w[13]);
    chacha_qr(w[3], w[4], w[9], w[14]);
  }
  for (int i = 0; i < 16; ++i) store_le32(out + i * 4, w[i] + st[i]);
  secure_zero(st, sizeof(st));
  secure_zero(w, sizeof(w));
}

struct Poly1305 {
  uint32_t r[5]{};
  uint32_t pad[4]{};
  uint32_t h[5]{};
  uint8_t buf[16]{};
  size_t buf_len = 0;

  explicit Poly1305(const uint8_t key[32]) noexcept {
    r[0] = (load_le32(key + 0)) & 0x3ffffffu;
    r[1] = (load_le32(key + 3) >> 2) & 0x3ffff03u;
    r[2] = (load_le32(key + 6) >> 4) & 0x3ffc0ffu;
    r[3] = (load_le32(key + 9) >> 6) & 0x3f03fffu;
    r[4] = (load_le32(key + 12) >> 8) & 0x00fffffu;
    for (int i = 0; i < 4; ++i) pad[i] = load_le32(key + 16 + i * 4);
  }

  void blocks(const uint8_t *m, size_t bytes, uint32_t hibit) noexcept {
    const uint32_t r0 = r[0], r1 = r[1], r2 = r[2], r3 = r[3], r4 = r[4];
    const uint32_t s1 = r1 * 5u, s2 = r2 * 5u, s3 = r3 * 5u, s4 = r4 * 5u;
    uint32_t h0 = h[0], h1 = h[1], h2 = h[2], h3 = h[3], h4 = h[4];
    while (bytes >= 16) {
      h0 += (load_le32(m + 0)) & 0x3ffffffu;
      h1 += (load_le32(m + 3) >> 2) & 0x3ffffffu;
      h2 += (load_le32(m + 6) >> 4) & 0x3ffffffu;
      h3 += (load_le32(m + 9) >> 6) & 0x3ffffffu;
      h4 += (load_le32(m + 12) >> 8) | hibit;

      const uint64_t d0 = uint64_t(h0) * r0 + uint64_t(h1) * s4 + uint64_t(h2) * s3 + uint64_t(h3) * s2 + uint64_t(h4) * s1;
      uint64_t d1 = uint64_t(h0) * r1 + uint64_t(h1) * r0 + uint64_t(h2) * s4 + uint64_t(h3) * s3 + uint64_t(h4) * s2;
      uint64_t d2 = uint64_t(h0) * r2 + uint64_t(h1) * r1 + uint64_t(h2) * r0 + uint64_t(h3) * s4 + uint64_t(h4) * s3;
      uint64_t d3 = uint64_t(h0) * r3 + uint64_t(h1) * r2 + uint64_t(h2) * r1 + uint64_t(h3) * r0 + uint64_t(h4) * s4;
      uint64_t d4 = uint64_t(h0) * r4 + uint64_t(h1) * r3 + uint64_t(h2) * r2 + uint64_t(h3) * r1 + uint64_t(h4) * r0;

      uint32_t c = static_cast<uint32_t>(d0 >> 26); h0 = static_cast<uint32_t>(d0) & 0x3ffffffu;
      d1 += c; c = static_cast<uint32_t>(d1 >> 26); h1 = static_cast<uint32_t>(d1) & 0x3ffffffu;
      d2 += c; c = static_cast<uint32_t>(d2 >> 26); h2 = static_cast<uint32_t>(d2) & 0x3ffffffu;
      d3 += c; c = static_cast<uint32_t>(d3 >> 26); h3 = static_cast<uint32_t>(d3) & 0x3ffffffu;
      d4 += c; c = static_cast<uint32_t>(d4 >> 26); h4 = static_cast<uint32_t>(d4) & 0x3ffffffu;
      h0 += c * 5u; c = h0 >> 26; h0 &= 0x3ffffffu;
      h1 += c;

      m += 16;
      bytes -= 16;
    }
    h[0] = h0; h[1] = h1; h[2] = h2; h[3] = h3; h[4] = h4;
  }

  void update(const uint8_t *m, size_t bytes) noexcept {
    if (bytes == 0 || m == nullptr) return;
    size_t off = 0;
    if (buf_len > 0) {
      const size_t want = 16 - buf_len;
      const size_t take = bytes < want ? bytes : want;
      std::memcpy(buf + buf_len, m, take);
      buf_len += take;
      off += take;
      if (buf_len == 16) {
        blocks(buf, 16, 1u << 24);
        buf_len = 0;
      }
    }
    if (bytes - off >= 16) {
      const size_t full = (bytes - off) & ~size_t(15);
      blocks(m + off, full, 1u << 24);
      off += full;
    }
    if (off < bytes) {
      buf_len = bytes - off;
      std::memcpy(buf, m + off, buf_len);
    }
  }

  void finish(uint8_t mac[16]) noexcept {
    if (buf_len > 0) {
      buf[buf_len] = 1u;
      for (size_t i = buf_len + 1; i < 16; ++i) buf[i] = 0u;
      blocks(buf, 16, 0u);
    }
    uint32_t h0 = h[0], h1 = h[1], h2 = h[2], h3 = h[3], h4 = h[4];
    uint32_t c = h1 >> 26; h1 &= 0x3ffffffu;
    h2 += c; c = h2 >> 26; h2 &= 0x3ffffffu;
    h3 += c; c = h3 >> 26; h3 &= 0x3ffffffu;
    h4 += c; c = h4 >> 26; h4 &= 0x3ffffffu;
    h0 += c * 5u; c = h0 >> 26; h0 &= 0x3ffffffu;
    h1 += c;

    uint32_t g0 = h0 + 5u; c = g0 >> 26; g0 &= 0x3ffffffu;
    uint32_t g1 = h1 + c;  c = g1 >> 26; g1 &= 0x3ffffffu;
    uint32_t g2 = h2 + c;  c = g2 >> 26; g2 &= 0x3ffffffu;
    uint32_t g3 = h3 + c;  c = g3 >> 26; g3 &= 0x3ffffffu;
    uint32_t g4 = h4 + c - (1u << 26);

    const uint32_t mask = (g4 >> 31) - 1u;
    g0 &= mask; g1 &= mask; g2 &= mask; g3 &= mask; g4 &= mask;
    const uint32_t nmask = ~mask;
    h0 = (h0 & nmask) | g0;
    h1 = (h1 & nmask) | g1;
    h2 = (h2 & nmask) | g2;
    h3 = (h3 & nmask) | g3;
    h4 = (h4 & nmask) | g4;

    const uint64_t f0 = uint64_t(h0 | (h1 << 26)) + uint64_t(pad[0]);
    const uint64_t f1 = uint64_t((h1 >> 6) | (h2 << 20)) + uint64_t(pad[1]) + (f0 >> 32);
    const uint64_t f2 = uint64_t((h2 >> 12) | (h3 << 14)) + uint64_t(pad[2]) + (f1 >> 32);
    const uint64_t f3 = uint64_t((h3 >> 18) | (h4 << 8)) + uint64_t(pad[3]) + (f2 >> 32);

    store_le32(mac + 0, static_cast<uint32_t>(f0));
    store_le32(mac + 4, static_cast<uint32_t>(f1));
    store_le32(mac + 8, static_cast<uint32_t>(f2));
    store_le32(mac + 12, static_cast<uint32_t>(f3));
    secure_zero(this, sizeof(*this));
  }
};

bool chacha20_poly1305_open(
    const uint8_t key[32],
    const uint8_t nonce[12],
    const uint8_t *aad,
    size_t aad_len,
    const uint8_t *ct,
    size_t ct_len,
    const uint8_t tag[16],
    std::vector<uint8_t> &out_plain) {
  uint8_t otk[64];
  chacha20_block(key, 0u, nonce, otk);
  Poly1305 poly(otk);
  secure_zero(otk, sizeof(otk));

  const uint8_t zeros[16]{};
  poly.update(aad, aad_len);
  if (aad_len % 16 != 0) poly.update(zeros, 16 - (aad_len % 16));
  poly.update(ct, ct_len);
  if (ct_len % 16 != 0) poly.update(zeros, 16 - (ct_len % 16));
  uint8_t lens[16];
  store_le64(lens, aad_len);
  store_le64(lens + 8, ct_len);
  poly.update(lens, 16);

  uint8_t calc_tag[16];
  poly.finish(calc_tag);
  uint8_t diff = 0;
  for (int i = 0; i < 16; ++i) diff |= static_cast<uint8_t>(calc_tag[i] ^ tag[i]);
  secure_zero(calc_tag, sizeof(calc_tag));
  if (diff != 0) return false;

  out_plain.resize(ct_len);
  uint8_t ks[64];
  uint32_t counter = 1u;
  size_t off = 0;
  while (off < ct_len) {
    chacha20_block(key, counter++, nonce, ks);
    const size_t take = (ct_len - off < 64u) ? (ct_len - off) : 64u;
    for (size_t i = 0; i < take; ++i) {
      out_plain[off + i] = ct[off + i] ^ ks[i];
    }
    off += take;
  }
  secure_zero(ks, sizeof(ks));
  return true;
}

// ============================================================================
// 2. Dual-Tier WASM Hot-Reload Runtime State
//    Tier 1: QuickJS-ng Bytecode VM (100% ES2023 + CommonJS + npm ecosystem)
//    Tier 2: Typed-TS Register & 128-bit WASM SIMD Superinstruction Kernel
// ============================================================================

constexpr uint32_t JSE_FLAG_TYPED_VM = 1u << 6;

extern "C" {
// Optional host callbacks imported from minigame WASM host (all zero-eval binary ABI!)
__attribute__((weak)) void jb_host_gd_set_pos3d(int32_t handle, float x, float y, float z) {
  (void)handle; (void)x; (void)y; (void)z;
}
__attribute__((weak)) void jb_host_gd_get_pos3d(int32_t handle, float *out_xyz) {
  (void)handle;
  if (out_xyz) { out_xyz[0] = out_xyz[1] = out_xyz[2] = 0.0f; }
}
__attribute__((weak)) void jb_host_gd_call_void_f64(int32_t handle, int32_t method_id, double v) {
  (void)handle; (void)method_id; (void)v;
}
}

struct HotModuleEntry {
  std::string module_id;
  std::vector<uint8_t> bytecode;
  JSValue exports_val = JS_UNDEFINED;
  bool loaded = false;
  bool loading = false;
};

struct ActiveInstanceRecord {
  int32_t instance_id = 0;
  int32_t node_handle = 0;
  JSValue js_instance = JS_UNDEFINED;
  int32_t fast_update_tvm_id = -1;
  int32_t fast_physics_tvm_id = -1;
  std::vector<double> fast_fields;
};

struct DualHotUpdateState {
  JSRuntime *rt = nullptr;
  JSContext *ctx = nullptr;
  uint8_t master_key[32]{};
  bool has_key = false;

  TvModuleProgram tvm;
  std::vector<JSAtom> tvm_atoms;
  JSAtom atom_jb_inst_id = JS_ATOM_NULL;
  std::unordered_map<std::string, size_t> module_index_by_id;
  std::vector<HotModuleEntry> modules;
  std::unordered_map<std::string, size_t> vendor_index_by_id;
  std::vector<HotModuleEntry> vendor_modules;
  std::string entry_module_id;
  std::string manifest_json;
  std::string script_meta_json;
  std::string last_error;

  std::unordered_map<int32_t, ActiveInstanceRecord> instances;
  std::vector<double *> fast_obj_fields_ptrs;
  std::vector<uint32_t> fast_obj_counts;
  int32_t next_instance_id = 1;

  // Shared mock/staging transform buffer for pure-WASM headless node transform benchmarks & tests
  std::vector<float> node_pos3d_table;
};

DualHotUpdateState *g_vm = nullptr;

void drain_jobs(JSContext *ctx) {
  if (ctx == nullptr) return;
  JSRuntime *rt = JS_GetRuntime(ctx);
  JSContext *pctx = nullptr;
  int guard = 0;
  while (JS_IsJobPending(rt) && guard < 4096) {
    const int rc = JS_ExecutePendingJob(rt, &pctx);
    if (rc < 0) {
      if (pctx != nullptr) {
        JSValue ex = JS_GetException(pctx);
        JS_FreeValue(pctx, ex);
      }
      break;
    }
    ++guard;
  }
}

// Host bridge callbacks for `this.<field>` & Godot Node3D transforms inside TvModuleProgram
double host_get_this_f64(void *opaque_ctx, void *opaque_this, uint32_t atom_slot) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || st->ctx == nullptr || opaque_this == nullptr || atom_slot >= st->tvm_atoms.size()) {
    return 0.0;
  }
  const JSValue *this_ptr = static_cast<const JSValue *>(opaque_this);
  JSValue prop = JS_GetProperty(st->ctx, *this_ptr, st->tvm_atoms[atom_slot]);
  double d = 0.0;
  (void)JS_ToFloat64(st->ctx, &d, prop);
  JS_FreeValue(st->ctx, prop);
  return d;
}

void host_set_this_f64(void *opaque_ctx, void *opaque_this, uint32_t atom_slot, double v) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || st->ctx == nullptr || opaque_this == nullptr || atom_slot >= st->tvm_atoms.size()) {
    return;
  }
  const JSValue *this_ptr = static_cast<const JSValue *>(opaque_this);
  (void)JS_SetProperty(st->ctx, *this_ptr, st->tvm_atoms[atom_slot], JS_NewFloat64(st->ctx, v));
}

int32_t host_get_this_i32(void *opaque_ctx, void *opaque_this, uint32_t atom_slot) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || st->ctx == nullptr || opaque_this == nullptr || atom_slot >= st->tvm_atoms.size()) {
    return 0;
  }
  const JSValue *this_ptr = static_cast<const JSValue *>(opaque_this);
  JSValue prop = JS_GetProperty(st->ctx, *this_ptr, st->tvm_atoms[atom_slot]);
  int32_t iv = 0;
  (void)JS_ToInt32(st->ctx, &iv, prop);
  JS_FreeValue(st->ctx, prop);
  return iv;
}

void host_set_this_i32(void *opaque_ctx, void *opaque_this, uint32_t atom_slot, int32_t v) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || st->ctx == nullptr || opaque_this == nullptr || atom_slot >= st->tvm_atoms.size()) {
    return;
  }
  const JSValue *this_ptr = static_cast<const JSValue *>(opaque_this);
  (void)JS_SetProperty(st->ctx, *this_ptr, st->tvm_atoms[atom_slot], JS_NewInt32(st->ctx, v));
}

void host_gd_set_pos3d(void *opaque_ctx, int32_t handle, float x, float y, float z) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st != nullptr && handle >= 0 && static_cast<size_t>(handle * 3 + 2) < st->node_pos3d_table.size()) {
    float *p = st->node_pos3d_table.data() + handle * 3;
    p[0] = x;
    p[1] = y;
    p[2] = z;
  }
  jb_host_gd_set_pos3d(handle, x, y, z);
}

void host_gd_get_pos3d(void *opaque_ctx, int32_t handle, float *out_xyz) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st != nullptr && handle >= 0 && static_cast<size_t>(handle * 3 + 2) < st->node_pos3d_table.size()) {
    const float *p = st->node_pos3d_table.data() + handle * 3;
    out_xyz[0] = p[0];
    out_xyz[1] = p[1];
    out_xyz[2] = p[2];
    return;
  }
  jb_host_gd_get_pos3d(handle, out_xyz);
}

void host_gd_call_void_f64(void *opaque_ctx, int32_t handle, int32_t method_id, double v) {
  (void)opaque_ctx;
  jb_host_gd_call_void_f64(handle, method_id, v);
}

std::string format_tvm_trap_token(const TvTrapInfo &trap) {
  return std::string("JB_TVM_TRAP:fn=") + std::to_string(trap.func_id) +
      ":pc=" + std::to_string(trap.pc) +
      ":op=" + std::to_string(static_cast<uint32_t>(trap.opcode)) +
      ":code=" + std::to_string(trap.trap_code);
}

int32_t extract_js_inst_id(JSContext *ctx, JSValueConst val) {
  if (g_vm == nullptr || !JS_IsObject(val)) return -1;
  JSValue id_val = g_vm->atom_jb_inst_id != JS_ATOM_NULL
      ? JS_GetProperty(ctx, val, g_vm->atom_jb_inst_id)
      : JS_GetPropertyStr(ctx, val, "__jbInstId");
  int32_t iid = -1;
  if (JS_IsNumber(id_val)) {
    (void)JS_ToInt32(ctx, &iid, id_val);
  }
  JS_FreeValue(ctx, id_val);
  return iid;
}

bool extract_js_buffer_view(JSContext *ctx, JSValueConst val, TvBufferView &out_view) {
  out_view = TvBufferView{};
  size_t byte_offset = 0;
  size_t byte_length = 0;
  size_t bpe = 0;
  JSValue ab = JS_GetTypedArrayBuffer(ctx, val, &byte_offset, &byte_length, &bpe);
  if (!JS_IsException(ab)) {
    size_t ab_size = 0;
    uint8_t *raw = JS_GetArrayBuffer(ctx, &ab_size, ab);
    JS_FreeValue(ctx, ab);
    if (raw != nullptr && byte_offset <= ab_size && byte_length <= ab_size - byte_offset) {
      out_view.data = raw + byte_offset;
      out_view.byte_length = static_cast<uint32_t>(byte_length);
      return true;
    }
    return false;
  }
  // Clear exception from non-TypedArray check
  JSValue ex = JS_GetException(ctx);
  JS_FreeValue(ctx, ex);

  if (JS_IsArrayBuffer(val)) {
    size_t ab_size = 0;
    uint8_t *raw = JS_GetArrayBuffer(ctx, &ab_size, val);
    if (raw != nullptr) {
      out_view.data = raw;
      out_view.byte_length = static_cast<uint32_t>(ab_size);
      return true;
    }
  }

  // Zero-copy StructArrayView unwrap (`view.bytes` Uint8Array)
  if (JS_IsObject(val)) {
    JSValue bytes_prop = JS_GetPropertyStr(ctx, val, "bytes");
    if (!JS_IsUndefined(bytes_prop) && !JS_IsException(bytes_prop)) {
      const bool ok = extract_js_buffer_view(ctx, bytes_prop, out_view);
      JS_FreeValue(ctx, bytes_prop);
      if (ok) return true;
    } else if (JS_IsException(bytes_prop)) {
      JSValue ex2 = JS_GetException(ctx);
      JS_FreeValue(ctx, ex2);
    } else {
      JS_FreeValue(ctx, bytes_prop);
    }
  }
  return false;
}

// Direct 1-hop QuickJS -> Typed-TS Register & SIMD Kernel trampoline (`magic` = func_id)
JSValue qjs_tvm_trampoline(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv, int magic) {
  if (g_vm == nullptr || magic < 0 || static_cast<size_t>(magic) >= g_vm->tvm.functions.size()) {
    return JS_ThrowInternalError(ctx, "Invalid TVM function slot");
  }
  const uint32_t func_id = static_cast<uint32_t>(magic);
  const TvFunction &fn = g_vm->tvm.functions[func_id];

  double arg_f64[16]{};
  int32_t arg_i32[16]{};
  TvBufferView arg_bufs[16]{};
  std::vector<int32_t> obj_array_scratch[4];
  uint32_t obj_scratch_used = 0;
  const uint32_t n = static_cast<uint32_t>(argc < 16 ? (argc < 0 ? 0 : argc) : 16);

  for (uint32_t i = 0; i < n && i < fn.param_count; ++i) {
    const uint8_t pkind = fn.param_kinds[i];
    if (pkind == TV_PARAM_F64) {
      (void)JS_ToFloat64(ctx, &arg_f64[i], argv[i]);
    } else if (pkind == TV_PARAM_I32) {
      (void)JS_ToInt32(ctx, &arg_i32[i], argv[i]);
    } else if (pkind == TV_PARAM_BOOL) {
      arg_i32[i] = JS_ToBool(ctx, argv[i]) > 0 ? 1 : 0;
    } else if (pkind == TV_PARAM_BUF_VIEW) {
      (void)extract_js_buffer_view(ctx, argv[i], arg_bufs[i]);
    } else if (pkind == TV_PARAM_OBJ_ID) {
      arg_i32[i] = extract_js_inst_id(ctx, argv[i]);
    } else if (pkind == TV_PARAM_OBJ_ARRAY) {
      // Accept either Int32Array of instance IDs or JS Array of `@gdclass` instances!
      if (!extract_js_buffer_view(ctx, argv[i], arg_bufs[i]) && JS_IsArray(argv[i]) && obj_scratch_used < 4u) {
        int64_t alen = 0;
        (void)JS_GetLength(ctx, argv[i], &alen);
        std::vector<int32_t> &slot_vec = obj_array_scratch[obj_scratch_used++];
        const size_t cap = alen > 0 ? static_cast<size_t>(alen) : 0u;
        slot_vec.resize(cap);
        for (size_t k = 0; k < cap; ++k) {
          JSValue elem = JS_GetPropertyUint32(ctx, argv[i], static_cast<uint32_t>(k));
          slot_vec[k] = extract_js_inst_id(ctx, elem);
          JS_FreeValue(ctx, elem);
        }
        arg_bufs[i].data = slot_vec.empty() ? nullptr : reinterpret_cast<uint8_t *>(slot_vec.data());
        arg_bufs[i].byte_length = static_cast<uint32_t>(slot_vec.size() * sizeof(int32_t));
      }
    }
  }

  JSValue this_copy = this_val;
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
  bridge.opaque_this = &this_copy;
  const int32_t self_id = extract_js_inst_id(ctx, this_val);
  if (self_id >= 0 && static_cast<size_t>(self_id) < g_vm->fast_obj_fields_ptrs.size()) {
    bridge.fast_this_fields = g_vm->fast_obj_fields_ptrs[static_cast<size_t>(self_id)];
    bridge.fast_this_count = g_vm->fast_obj_counts[static_cast<size_t>(self_id)];
  }
  bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
  bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
  bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
  bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
  bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
  bridge.get_this_f64 = &host_get_this_f64;
  bridge.set_this_f64 = &host_set_this_f64;
  bridge.get_this_i32 = &host_get_this_i32;
  bridge.set_this_i32 = &host_set_this_i32;
  bridge.gd_set_pos3d = &host_gd_set_pos3d;
  bridge.gd_get_pos3d = &host_gd_get_pos3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;

  TvCallResult res;
  if (!g_vm->tvm.execute(func_id, arg_f64, arg_i32, arg_bufs, n, &bridge, res, 0)) {
    const std::string tok = format_tvm_trap_token(g_vm->tvm.last_trap);
    g_vm->last_error = tok;
    return JS_ThrowInternalError(ctx, "%s", tok.c_str());
  }

  switch (res.kind) {
    case TV_RET_KIND_VOID: return JS_UNDEFINED;
    case TV_RET_KIND_F64:  return JS_NewFloat64(ctx, res.f64_val);
    case TV_RET_KIND_I32:  return JS_NewInt32(ctx, res.i32_val);
    case TV_RET_KIND_U32:  return JS_NewUint32(ctx, res.u32_val);
    case TV_RET_KIND_BOOL: return JS_NewBool(ctx, res.i32_val != 0);
    default:               return JS_UNDEFINED;
  }
}

std::string normalize_module_path(const std::string &base_dir, const std::string &spec) {
  if (spec.empty()) return spec;
  std::string raw;
  if (spec[0] == '.') {
    raw = base_dir.empty() ? spec : (base_dir + "/" + spec);
  } else {
    raw = spec;
  }
  std::vector<std::string> parts;
  size_t i = 0;
  while (i <= raw.size()) {
    const size_t slash = raw.find('/', i);
    const std::string seg = (slash == std::string::npos) ? raw.substr(i) : raw.substr(i, slash - i);
    if (seg.empty() || seg == ".") {
      // skip
    } else if (seg == "..") {
      if (!parts.empty()) parts.pop_back();
    } else {
      parts.push_back(seg);
    }
    if (slash == std::string::npos) break;
    i = slash + 1;
  }
  std::string joined;
  for (size_t k = 0; k < parts.size(); ++k) {
    if (k > 0) joined.push_back('/');
    joined += parts[k];
  }
  return joined;
}

JSValue load_commonjs_module_from_list(
    JSContext *ctx,
    std::vector<HotModuleEntry> &mod_list,
    size_t idx,
    int magic_offset);

JSValue qjs_commonjs_require(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv, int magic) {
  if (g_vm == nullptr || argc < 1) return JS_UNDEFINED;
  const char *spec_c = JS_ToCString(ctx, argv[0]);
  if (spec_c == nullptr) return JS_EXCEPTION;
  std::string spec(spec_c);
  JS_FreeCString(ctx, spec_c);

  std::string base_dir;
  if (magic >= 0 && static_cast<size_t>(magic) < g_vm->modules.size()) {
    const std::string &caller_id = g_vm->modules[static_cast<size_t>(magic)].module_id;
    const size_t last_slash = caller_id.rfind('/');
    if (last_slash != std::string::npos) {
      base_dir = caller_id.substr(0, last_slash);
    }
  } else if (magic >= 100000 && static_cast<size_t>(magic - 100000) < g_vm->vendor_modules.size()) {
    const std::string &caller_id = g_vm->vendor_modules[static_cast<size_t>(magic - 100000)].module_id;
    const size_t last_slash = caller_id.rfind('/');
    if (last_slash != std::string::npos) {
      base_dir = caller_id.substr(0, last_slash);
    }
  }

  const std::string norm = normalize_module_path(base_dir, spec);
  const std::string candidates[6] = {
      norm,
      norm + ".js",
      norm + "/index.js",
      "node_modules/" + spec,
      "node_modules/" + spec + ".js",
      "node_modules/" + spec + "/index.js",
  };
  for (const std::string &cand : candidates) {
    auto it = g_vm->module_index_by_id.find(cand);
    if (it != g_vm->module_index_by_id.end()) {
      return load_commonjs_module_from_list(ctx, g_vm->modules, it->second, 0);
    }
    auto vit = g_vm->vendor_index_by_id.find(cand);
    if (vit != g_vm->vendor_index_by_id.end()) {
      return load_commonjs_module_from_list(ctx, g_vm->vendor_modules, vit->second, 100000);
    }
  }
  return JS_ThrowReferenceError(ctx, "HotUpdate module not found: %s", spec.c_str());
}

// Each precompiled QuickJS module bytecode evaluates to `function(exports, require, module, __filename, __dirname) { ... }`
JSValue load_commonjs_module_from_list(
    JSContext *ctx,
    std::vector<HotModuleEntry> &mod_list,
    size_t idx,
    int magic_offset) {
  if (g_vm == nullptr || idx >= mod_list.size()) return JS_UNDEFINED;
  HotModuleEntry &mod = mod_list[idx];
  if (mod.loaded || mod.loading) {
    return JS_DupValue(ctx, mod.exports_val);
  }

  JSValue bc_obj = JS_ReadObject(ctx, mod.bytecode.data(), mod.bytecode.size(), JS_READ_OBJ_BYTECODE);
  if (JS_IsException(bc_obj)) {
    return JS_EXCEPTION;
  }
  JSValue factory_fn = JS_EvalFunction(ctx, bc_obj);
  if (JS_IsException(factory_fn)) {
    return JS_EXCEPTION;
  }
  if (!JS_IsFunction(ctx, factory_fn)) {
    JS_FreeValue(ctx, factory_fn);
    return JS_ThrowTypeError(ctx, "Module bytecode did not evaluate to factory function");
  }

  JSValue module_obj = JS_NewObject(ctx);
  JSValue exports_obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, module_obj, "exports", JS_DupValue(ctx, exports_obj));
  mod.exports_val = JS_DupValue(ctx, exports_obj);
  mod.loading = true;

  JSValue req_fn = JS_NewCFunctionMagic(
      ctx,
      &qjs_commonjs_require,
      "require",
      1,
      JS_CFUNC_generic_magic,
      magic_offset + static_cast<int>(idx));

  std::string dir_str;
  const size_t slash = mod.module_id.rfind('/');
  if (slash != std::string::npos) dir_str = mod.module_id.substr(0, slash);

  JSValue fn_str = JS_NewString(ctx, mod.module_id.c_str());
  JSValue dn_str = JS_NewString(ctx, dir_str.c_str());

  JSValue args[5] = {exports_obj, req_fn, module_obj, fn_str, dn_str};
  JSValue global = JS_GetGlobalObject(ctx);
  JSValue ret = JS_Call(ctx, factory_fn, global, 5, args);

  JS_FreeValue(ctx, global);
  JS_FreeValue(ctx, factory_fn);
  JS_FreeValue(ctx, exports_obj);
  JS_FreeValue(ctx, req_fn);
  JS_FreeValue(ctx, fn_str);
  JS_FreeValue(ctx, dn_str);

  mod.loading = false;
  if (JS_IsException(ret)) {
    JS_FreeValue(ctx, module_obj);
    return JS_EXCEPTION;
  }
  JS_FreeValue(ctx, ret);

  JSValue final_exports = JS_GetPropertyStr(ctx, module_obj, "exports");
  JS_FreeValue(ctx, module_obj);
  JS_FreeValue(ctx, mod.exports_val);
  mod.exports_val = JS_DupValue(ctx, final_exports);
  mod.loaded = true;

  drain_jobs(ctx);
  return final_exports;
}

JSValue load_commonjs_module_by_index(JSContext *ctx, size_t idx) {
  return load_commonjs_module_from_list(ctx, g_vm->modules, idx, 0);
}

JSValue qjs_gd_set_pos3d(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 4) return JS_UNDEFINED;
  int32_t h = 0;
  double x = 0.0, y = 0.0, z = 0.0;
  (void)JS_ToInt32(ctx, &h, argv[0]);
  (void)JS_ToFloat64(ctx, &x, argv[1]);
  (void)JS_ToFloat64(ctx, &y, argv[2]);
  (void)JS_ToFloat64(ctx, &z, argv[3]);
  host_gd_set_pos3d(g_vm, h, static_cast<float>(x), static_cast<float>(y), static_cast<float>(z));
  return JS_UNDEFINED;
}

JSValue qjs_gd_get_pos3d(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 1) return JS_UNDEFINED;
  int32_t h = 0;
  (void)JS_ToInt32(ctx, &h, argv[0]);
  float xyz[3]{};
  host_gd_get_pos3d(g_vm, h, xyz);
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, xyz[0]));
  JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, xyz[1]));
  JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, xyz[2]));
  return obj;
}

void cleanup_vendor_bundle_state(DualHotUpdateState *st) {
  if (st == nullptr) return;
  if (st->ctx != nullptr) {
    for (auto &m : st->vendor_modules) {
      JS_FreeValue(st->ctx, m.exports_val);
      if (!m.bytecode.empty()) {
        secure_zero(m.bytecode.data(), m.bytecode.size());
      }
    }
  }
  st->vendor_modules.clear();
  st->vendor_index_by_id.clear();
}

void cleanup_vm_bundle_state(DualHotUpdateState *st) {
  if (st == nullptr) return;
  if (st->ctx != nullptr) {
    for (auto &kv : st->instances) {
      JS_FreeValue(st->ctx, kv.second.js_instance);
    }
    for (auto &m : st->modules) {
      JS_FreeValue(st->ctx, m.exports_val);
      if (!m.bytecode.empty()) {
        secure_zero(m.bytecode.data(), m.bytecode.size());
      }
    }
    for (JSAtom a : st->tvm_atoms) {
      JS_FreeAtom(st->ctx, a);
    }
  }
  st->instances.clear();
  st->fast_obj_fields_ptrs.clear();
  st->fast_obj_counts.clear();
  st->next_instance_id = 1;
  st->modules.clear();
  st->module_index_by_id.clear();
  st->tvm_atoms.clear();
  st->tvm.clear();
  st->entry_module_id.clear();
  st->manifest_json.clear();
  st->script_meta_json.clear();
}

void install_tvm_global_bindings(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr) return;
  JSContext *ctx = st->ctx;
  for (JSAtom a : st->tvm_atoms) JS_FreeAtom(ctx, a);
  st->tvm_atoms.clear();
  st->tvm_atoms.reserve(st->tvm.atom_names.size());
  for (const auto &raw_name : st->tvm.atom_names) {
    const char *cstr = raw_name.empty() ? "" : reinterpret_cast<const char *>(raw_name.data());
    st->tvm_atoms.push_back(JS_NewAtom(ctx, cstr));
  }

  JSValue global = JS_GetGlobalObject(ctx);
  JSValue fn_table = JS_NewArray(ctx);
  for (size_t i = 0; i < st->tvm.functions.size(); ++i) {
    const TvFunction &fn = st->tvm.functions[i];
    if (fn.code.empty()) continue;
    JSValue cfn = JS_NewCFunctionMagic(
        ctx,
        &qjs_tvm_trampoline,
        "tvm_fn",
        fn.param_count,
        JS_CFUNC_generic_magic,
        static_cast<int>(i));
    JS_SetPropertyUint32(ctx, fn_table, static_cast<uint32_t>(i), cfn);
  }
  JS_SetPropertyStr(ctx, global, "__jb_tvm_fns", fn_table);
  JS_SetPropertyStr(ctx, global, "__jb_gd_set_pos3d", JS_NewCFunction(ctx, &qjs_gd_set_pos3d, "__jb_gd_set_pos3d", 4));
  JS_SetPropertyStr(ctx, global, "__jb_gd_get_pos3d", JS_NewCFunction(ctx, &qjs_gd_get_pos3d, "__jb_gd_get_pos3d", 1));

  JSValue registry = JS_GetPropertyStr(ctx, global, "__jb_gdclasses");
  if (JS_IsUndefined(registry)) {
    JS_SetPropertyStr(ctx, global, "__jb_gdclasses", JS_NewObject(ctx));
  } else {
    JS_FreeValue(ctx, registry);
  }
  JS_FreeValue(ctx, global);
}

} // namespace

// ============================================================================
// 3. Exported Pure-C WebAssembly ABI (Zero EM_ASM, Zero eval)
// ============================================================================

extern "C" {

int32_t jb_hu_init(uint32_t node_table_capacity) {
  if (g_vm == nullptr) {
    g_vm = new DualHotUpdateState();
  }
  if (g_vm->rt == nullptr) {
    g_vm->rt = JS_NewRuntime();
    if (g_vm->rt == nullptr) return -1;
    JS_SetMemoryLimit(g_vm->rt, 128u * 1024u * 1024u);
    JS_SetMaxStackSize(g_vm->rt, 1024u * 1024u);
  }
  if (g_vm->ctx == nullptr) {
    g_vm->ctx = JS_NewContext(g_vm->rt);
    if (g_vm->ctx == nullptr) return -2;
    g_vm->atom_jb_inst_id = JS_NewAtom(g_vm->ctx, "__jbInstId");
  }
  const size_t cap = node_table_capacity > 0 ? static_cast<size_t>(node_table_capacity) : 16384u;
  g_vm->node_pos3d_table.assign(cap * 3u, 0.0f);
  return 0;
}

void jb_hu_dispose() {
  if (g_vm == nullptr) return;
  cleanup_vm_bundle_state(g_vm);
  cleanup_vendor_bundle_state(g_vm);
  if (g_vm->ctx != nullptr) {
    if (g_vm->atom_jb_inst_id != JS_ATOM_NULL) {
      JS_FreeAtom(g_vm->ctx, g_vm->atom_jb_inst_id);
      g_vm->atom_jb_inst_id = JS_ATOM_NULL;
    }
    JS_FreeContext(g_vm->ctx);
    g_vm->ctx = nullptr;
  }
  if (g_vm->rt != nullptr) {
    JS_FreeRuntime(g_vm->rt);
    g_vm->rt = nullptr;
  }
  secure_zero(g_vm->master_key, sizeof(g_vm->master_key));
  delete g_vm;
  g_vm = nullptr;
}

uint8_t *jb_hu_alloc(uint32_t size) {
  if (size == 0 || size > (128u * 1024u * 1024u)) return nullptr;
  return static_cast<uint8_t *>(std::malloc(size));
}

void jb_hu_free(void *ptr) {
  if (ptr != nullptr) std::free(ptr);
}

float *jb_hu_get_node_pos3d_buffer() {
  return (g_vm != nullptr && !g_vm->node_pos3d_table.empty()) ? g_vm->node_pos3d_table.data() : nullptr;
}

int32_t jb_hu_set_master_key(const uint8_t *key32, uint32_t len) {
  if (g_vm == nullptr || key32 == nullptr || len != 32u) return -1;
  std::memcpy(g_vm->master_key, key32, 32);
  g_vm->has_key = true;
  return 0;
}

const char *jb_hu_get_last_error() {
  return g_vm != nullptr ? g_vm->last_error.c_str() : "vm_not_initialized";
}

const char *jb_hu_get_script_meta_json() {
  return g_vm != nullptr ? g_vm->script_meta_json.c_str() : "";
}

const char *jb_hu_get_last_trap_json() {
  static std::string s_trap_json;
  if (g_vm == nullptr || !g_vm->tvm.last_trap.trapped) return "{}";
  const TvTrapInfo &t = g_vm->tvm.last_trap;
  s_trap_json = std::string("{\"trapped\":true,\"funcId\":") + std::to_string(t.func_id) +
      ",\"pc\":" + std::to_string(t.pc) +
      ",\"opcode\":" + std::to_string(static_cast<uint32_t>(t.opcode)) +
      ",\"trapCode\":" + std::to_string(t.trap_code) +
      ",\"token\":\"" + format_tvm_trap_token(t) + "\"}";
  return s_trap_json.c_str();
}

int32_t decrypt_and_parse_jse_payload(
    const uint8_t *jse_bytes,
    uint32_t jse_len,
    std::string &out_manifest,
    std::string &out_meta,
    std::vector<HotModuleEntry> &out_mods,
    TvModuleProgram &out_tvm,
    bool &out_has_tvm) {
  out_has_tvm = false;
  if (g_vm == nullptr || g_vm->ctx == nullptr) return -1;
  if (!g_vm->has_key) {
    g_vm->last_error = "E_KEY_NOT_SET";
    return -2;
  }
  if (jse_bytes == nullptr || jse_len < 68u || jse_len > (128u * 1024u * 1024u)) {
    g_vm->last_error = "E_JSE_SIZE_INVALID";
    return -3;
  }

  const uint8_t *bundle_salt = jse_bytes + 0;
  const uint8_t *nonce = jse_bytes + 16;
  const uint8_t *masked_meta = jse_bytes + 28;
  const uint8_t *header_mac8 = jse_bytes + 44;

  uint8_t full_hdr_mac[32];
  hmac_sha256(g_vm->master_key, 32, jse_bytes, 44, full_hdr_mac);
  uint8_t hdiff = 0;
  for (int i = 0; i < 8; ++i) hdiff |= static_cast<uint8_t>(full_hdr_mac[i] ^ header_mac8[i]);
  secure_zero(full_hdr_mac, sizeof(full_hdr_mac));
  if (hdiff != 0) {
    g_vm->last_error = "E_JSE_HEADER_AUTH_FAILED";
    return -4;
  }

  uint8_t meta_mask[32];
  {
    const char mtag[5] = {'j', 'b', '-', 'm', '2'};
    Sha256 mctx;
    mctx.update(g_vm->master_key, 32);
    mctx.update(bundle_salt, 16);
    mctx.update(reinterpret_cast<const uint8_t *>(mtag), 5);
    mctx.finish(meta_mask);
  }
  uint8_t plain_meta[16];
  for (int i = 0; i < 16; ++i) plain_meta[i] = masked_meta[i] ^ meta_mask[i];
  secure_zero(meta_mask, sizeof(meta_mask));

  const uint32_t fmt_ver = load_le32(plain_meta + 0);
  const uint32_t flags = load_le32(plain_meta + 4);
  const uint32_t ct_len = load_le32(plain_meta + 12);
  secure_zero(plain_meta, sizeof(plain_meta));

  if (fmt_ver != 2u || uint64_t(52) + uint64_t(ct_len) + uint64_t(16) != uint64_t(jse_len)) {
    g_vm->last_error = "E_JSE_HEADER_INVALID";
    return -5;
  }

  uint8_t content_key[32];
  {
    const char cinfo[5] = {'j', 'b', '-', 'c', '2'};
    hkdf_sha256_32(g_vm->master_key, bundle_salt, cinfo, 5, content_key);
  }
  uint8_t expected_inner[32];
  sha256_once(content_key, 32, expected_inner);

  std::vector<uint8_t> plain;
  const bool aead_ok = chacha20_poly1305_open(
      content_key,
      nonce,
      jse_bytes,
      52,
      jse_bytes + 52,
      ct_len,
      jse_bytes + 52 + ct_len,
      plain);
  secure_zero(content_key, sizeof(content_key));

  if (!aead_ok || plain.size() < 16u) {
    secure_zero(expected_inner, sizeof(expected_inner));
    if (!plain.empty()) secure_zero(plain.data(), plain.size());
    g_vm->last_error = "E_JSE_AEAD_AUTH_FAILED";
    return -6;
  }

  uint8_t idiff = 0;
  for (int i = 0; i < 4; ++i) idiff |= static_cast<uint8_t>(plain[i] ^ expected_inner[i]);
  secure_zero(expected_inner, sizeof(expected_inner));
  if (idiff != 0) {
    secure_zero(plain.data(), plain.size());
    g_vm->last_error = "E_JSE_INNER_TAG_INVALID";
    return -7;
  }

  size_t cur = 4;
  const size_t total = plain.size();
  auto ru32 = [&](uint32_t &out) -> bool {
    if (cur + 4 > total) return false;
    out = load_le32(plain.data() + cur);
    cur += 4;
    return true;
  };
  auto rstr = [&](std::string &out) -> bool {
    uint32_t slen = 0;
    if (!ru32(slen) || cur + slen > total) return false;
    out.assign(reinterpret_cast<const char *>(plain.data() + cur), slen);
    cur += slen;
    return true;
  };

  uint32_t mod_count = 0;
  if (!rstr(out_manifest) || !rstr(out_meta) || !ru32(mod_count) || mod_count > 16384u) {
    secure_zero(plain.data(), plain.size());
    g_vm->last_error = "E_JSE_MANIFEST_TRUNCATED";
    return -8;
  }

  out_mods.clear();
  out_mods.reserve(mod_count);
  for (uint32_t i = 0; i < mod_count; ++i) {
    HotModuleEntry m;
    uint32_t utf16_len = 0, bc_len = 0;
    if (!rstr(m.module_id) || !ru32(utf16_len) || !ru32(bc_len) || bc_len == 0u || cur + bc_len > total) {
      secure_zero(plain.data(), plain.size());
      g_vm->last_error = "E_JSE_MODULE_CORRUPTED";
      return -9;
    }
    m.bytecode.assign(plain.data() + cur, plain.data() + cur + bc_len);
    cur += bc_len;
    out_mods.push_back(std::move(m));
  }

  if ((flags & JSE_FLAG_TYPED_VM) != 0u) {
    uint32_t tvm_len = 0;
    if (!ru32(tvm_len) || cur + tvm_len > total || !out_tvm.deserialize(plain.data() + cur, tvm_len)) {
      secure_zero(plain.data(), plain.size());
      g_vm->last_error = "E_JSE_TVM_SECTION_INVALID";
      return -10;
    }
    out_has_tvm = true;
    cur += tvm_len;
  }

  secure_zero(plain.data(), plain.size());
  return 0;
}

// Loads & caches `hotupdate.vendor.jse` (`node_modules` ecosystem bytecode) persistently across logic updates!
int32_t jb_hu_load_vendor_jse(const uint8_t *jse_bytes, uint32_t jse_len) {
  std::string manifest_str, meta_str;
  std::vector<HotModuleEntry> parsed_mods;
  TvModuleProgram unused_tvm;
  bool has_tvm = false;
  const int32_t rc = decrypt_and_parse_jse_payload(
      jse_bytes, jse_len, manifest_str, meta_str, parsed_mods, unused_tvm, has_tvm);
  if (rc != 0) return rc;

  cleanup_vendor_bundle_state(g_vm);
  g_vm->vendor_modules = std::move(parsed_mods);
  for (size_t i = 0; i < g_vm->vendor_modules.size(); ++i) {
    g_vm->vendor_index_by_id[g_vm->vendor_modules[i].module_id] = i;
  }
  return 0;
}

// Decrypts, authenticates, and boots a full-logic or split-logic `.jse` hot-update package inside WASM linear memory!
int32_t jb_hu_load_jse(const uint8_t *jse_bytes, uint32_t jse_len, const char *entry_module_hint) {
  std::string manifest_str, meta_str;
  std::vector<HotModuleEntry> parsed_mods;
  TvModuleProgram parsed_tvm;
  bool has_tvm = false;
  const int32_t rc = decrypt_and_parse_jse_payload(
      jse_bytes, jse_len, manifest_str, meta_str, parsed_mods, parsed_tvm, has_tvm);
  if (rc != 0) return rc;
  if (parsed_mods.empty()) {
    g_vm->last_error = "E_JSE_MANIFEST_TRUNCATED";
    return -8;
  }

  // Commit atomic swap of hot-update state
  cleanup_vm_bundle_state(g_vm);
  g_vm->manifest_json = std::move(manifest_str);
  g_vm->script_meta_json = std::move(meta_str);
  g_vm->tvm = std::move(parsed_tvm);
  g_vm->modules = std::move(parsed_mods);
  for (size_t i = 0; i < g_vm->modules.size(); ++i) {
    g_vm->module_index_by_id[g_vm->modules[i].module_id] = i;
  }

  install_tvm_global_bindings(g_vm);

  std::string entry_id = (entry_module_hint != nullptr && entry_module_hint[0] != '\0')
      ? std::string(entry_module_hint)
      : std::string("entry.js");
  if (g_vm->module_index_by_id.find(entry_id) == g_vm->module_index_by_id.end() && !g_vm->modules.empty()) {
    entry_id = g_vm->modules[0].module_id;
  }
  g_vm->entry_module_id = entry_id;

  auto entry_it = g_vm->module_index_by_id.find(entry_id);
  if (entry_it != g_vm->module_index_by_id.end()) {
    JSValue entry_exp = load_commonjs_module_by_index(g_vm->ctx, entry_it->second);
    if (JS_IsException(entry_exp)) {
      JSValue ex = JS_GetException(g_vm->ctx);
      const char *msg = JS_ToCString(g_vm->ctx, ex);
      g_vm->last_error = msg != nullptr ? msg : "entry_eval_exception";
      if (msg != nullptr) JS_FreeCString(g_vm->ctx, msg);
      JS_FreeValue(g_vm->ctx, ex);
      return -11;
    }
    JS_FreeValue(g_vm->ctx, entry_exp);
  }

  return 0;
}

// Direct C execution of Tier-2 Typed-TS function (bypasses QuickJS completely when called from C++/WASM!)
double jb_hu_call_tvm_f64(uint32_t func_id, double a0, double a1, double a2, double a3, uint32_t argc) {
  if (g_vm == nullptr) return NAN;
  const double args_f64[4] = {a0, a1, a2, a3};
  const int32_t args_i32[4] = {
      static_cast<int32_t>(a0),
      static_cast<int32_t>(a1),
      static_cast<int32_t>(a2),
      static_cast<int32_t>(a3),
  };
  TvCallResult res;
  if (!g_vm->tvm.execute(func_id, args_f64, args_i32, nullptr, argc > 4u ? 4u : argc, nullptr, res, 0)) {
    return NAN;
  }
  return res.f64_val;
}

// Direct zero-copy WASM buffer batch execution in Tier-2 Typed-TS SIMD Kernel
int32_t jb_hu_call_tvm_buf_step(
    uint32_t func_id,
    uint8_t *buf_ptr,
    uint32_t byte_len,
    int32_t count_arg,
    double dt_arg,
    double extra_arg) {
  if (g_vm == nullptr) return -1;
  TvBufferView bviews[4]{};
  bviews[0] = TvBufferView{buf_ptr, byte_len};
  const double args_f64[4] = {0.0, static_cast<double>(count_arg), dt_arg, extra_arg};
  const int32_t args_i32[4] = {0, count_arg, static_cast<int32_t>(dt_arg), static_cast<int32_t>(extra_arg)};
  TvCallResult res;
  return g_vm->tvm.execute(func_id, args_f64, args_i32, bviews, 4u, nullptr, res, 0) ? 0 : -2;
}

// Instantiate a hot-updated `@gdclass` class and bind its optional Tier-2 fast `_process` / `_physics_process` slots!
int32_t jb_hu_instantiate_gdclass(const char *class_name, int32_t node_handle, const char *props_json) {
  if (g_vm == nullptr || g_vm->ctx == nullptr || class_name == nullptr) return -1;
  JSContext *ctx = g_vm->ctx;
  JSValue global = JS_GetGlobalObject(ctx);
  JSValue reg = JS_GetPropertyStr(ctx, global, "__jb_gdclasses");
  JSValue ctor = JS_GetPropertyStr(ctx, reg, class_name);
  JS_FreeValue(ctx, reg);
  JS_FreeValue(ctx, global);

  if (!JS_IsFunction(ctx, ctor)) {
    JS_FreeValue(ctx, ctor);
    g_vm->last_error = std::string("gdclass_not_found:") + class_name;
    return -2;
  }

  JSValue inst = JS_CallConstructor(ctx, ctor, 0, nullptr);
  if (JS_IsException(inst)) {
    JSValue ex = JS_GetException(ctx);
    JS_FreeValue(ctx, ex);
    JS_FreeValue(ctx, ctor);
    return -3;
  }

  JS_SetPropertyStr(ctx, inst, "__nodeHandle", JS_NewInt32(ctx, node_handle));

  if (props_json != nullptr && props_json[0] != '\0') {
    JSValue parsed = JS_ParseJSON(ctx, props_json, std::strlen(props_json), "<props>");
    if (JS_IsObject(parsed)) {
      JSPropertyEnum *ptab = nullptr;
      uint32_t plen = 0;
      if (JS_GetOwnPropertyNames(ctx, &ptab, &plen, parsed, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) == 0) {
        for (uint32_t i = 0; i < plen; ++i) {
          JSValue pv = JS_GetProperty(ctx, parsed, ptab[i].atom);
          JS_SetProperty(ctx, inst, ptab[i].atom, pv);
        }
        JS_FreePropertyEnum(ctx, ptab, plen);
      }
    }
    JS_FreeValue(ctx, parsed);
  }

  int32_t fast_upd = -1;
  int32_t fast_phy = -1;
  JSValue upd_slot = JS_GetPropertyStr(ctx, ctor, "__tvmUpdateSlot");
  if (JS_IsNumber(upd_slot)) (void)JS_ToInt32(ctx, &fast_upd, upd_slot);
  JS_FreeValue(ctx, upd_slot);
  JSValue phy_slot = JS_GetPropertyStr(ctx, ctor, "__tvmPhysicsSlot");
  if (JS_IsNumber(phy_slot)) (void)JS_ToInt32(ctx, &fast_phy, phy_slot);
  JS_FreeValue(ctx, phy_slot);
  JS_FreeValue(ctx, ctor);

  const int32_t id = g_vm->next_instance_id++;
  JS_SetPropertyStr(ctx, inst, "__jbInstId", JS_NewInt32(ctx, id));

  ActiveInstanceRecord rec;
  rec.instance_id = id;
  rec.node_handle = node_handle;
  rec.js_instance = inst;
  rec.fast_update_tvm_id = fast_upd;
  rec.fast_physics_tvm_id = fast_phy;
  g_vm->instances[id] = std::move(rec);

  // Invoke _ready() if defined
  JSValue start_fn = JS_GetPropertyStr(ctx, inst, "_ready");
  if (JS_IsFunction(ctx, start_fn)) {
    JSValue r = JS_Call(ctx, start_fn, inst, 0, nullptr);
    JS_FreeValue(ctx, r);
    drain_jobs(ctx);
  }
  JS_FreeValue(ctx, start_fn);

  // Bind numeric TVM fields into contiguous C++ `fast_fields` slab with live QuickJS getter/setter sync!
  ActiveInstanceRecord &stored_rec = g_vm->instances[id];
  const size_t atom_count = g_vm->tvm_atoms.size();
  stored_rec.fast_fields.assign(atom_count, 0.0);
  for (size_t s = 0; s < atom_count; ++s) {
    JSValue cur = JS_GetProperty(ctx, inst, g_vm->tvm_atoms[s]);
    if (JS_IsNumber(cur)) {
      double dv = 0.0;
      (void)JS_ToFloat64(ctx, &dv, cur);
      stored_rec.fast_fields[s] = dv;

      auto fast_getter = [](JSContext *gctx, JSValueConst this_val, int magic) -> JSValue {
        if (g_vm == nullptr) return JS_UNDEFINED;
        JSValue id_val = JS_GetPropertyStr(gctx, this_val, "__jbInstId");
        int32_t iid = 0;
        (void)JS_ToInt32(gctx, &iid, id_val);
        JS_FreeValue(gctx, id_val);
        auto fit = g_vm->instances.find(iid);
        if (fit == g_vm->instances.end() || magic < 0 || static_cast<size_t>(magic) >= fit->second.fast_fields.size()) {
          return JS_UNDEFINED;
        }
        return JS_NewFloat64(gctx, fit->second.fast_fields[static_cast<size_t>(magic)]);
      };
      auto fast_setter = [](JSContext *sctx, JSValueConst this_val, JSValueConst val, int magic) -> JSValue {
        if (g_vm == nullptr) return JS_UNDEFINED;
        JSValue id_val = JS_GetPropertyStr(sctx, this_val, "__jbInstId");
        int32_t iid = 0;
        (void)JS_ToInt32(sctx, &iid, id_val);
        JS_FreeValue(sctx, id_val);
        auto fit = g_vm->instances.find(iid);
        if (fit != g_vm->instances.end() && magic >= 0 && static_cast<size_t>(magic) < fit->second.fast_fields.size()) {
          double dv2 = 0.0;
          (void)JS_ToFloat64(sctx, &dv2, val);
          fit->second.fast_fields[static_cast<size_t>(magic)] = dv2;
        }
        return JS_UNDEFINED;
      };

      JSCFunctionType gt{};
      gt.getter_magic = fast_getter;
      JSCFunctionType st{};
      st.setter_magic = fast_setter;
      JSValue getter_fn = JS_NewCFunction2(ctx, gt.generic, "get_fast", 0, JS_CFUNC_getter_magic, static_cast<int>(s));
      JSValue setter_fn = JS_NewCFunction2(ctx, st.generic, "set_fast", 1, JS_CFUNC_setter_magic, static_cast<int>(s));
      JS_DeleteProperty(ctx, inst, g_vm->tvm_atoms[s], 0);
      JS_DefinePropertyGetSet(ctx, inst, g_vm->tvm_atoms[s], getter_fn, setter_fn, JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE);
    }
    JS_FreeValue(ctx, cur);
  }
  if (static_cast<size_t>(id) >= g_vm->fast_obj_fields_ptrs.size()) {
    g_vm->fast_obj_fields_ptrs.resize(static_cast<size_t>(id) + 1u, nullptr);
    g_vm->fast_obj_counts.resize(static_cast<size_t>(id) + 1u, 0u);
  }
  g_vm->fast_obj_fields_ptrs[static_cast<size_t>(id)] =
      stored_rec.fast_fields.empty() ? nullptr : stored_rec.fast_fields.data();
  g_vm->fast_obj_counts[static_cast<size_t>(id)] =
      static_cast<uint32_t>(stored_rec.fast_fields.size());
  return id;
}

// High-speed per-frame _process(delta): automatically executes Tier-2 C++ Register/SIMD slot if available!
int32_t jb_hu_tick_instance_n(int32_t instance_id, double delta, int32_t ticks) {
  if (g_vm == nullptr || g_vm->ctx == nullptr || ticks <= 0) return -1;
  auto it = g_vm->instances.find(instance_id);
  if (it == g_vm->instances.end()) return -2;
  ActiveInstanceRecord &rec = it->second;

  if (rec.fast_update_tvm_id >= 0 &&
      static_cast<size_t>(rec.fast_update_tvm_id) < g_vm->tvm.functions.size()) {
    JSValue this_copy = rec.js_instance;
    TvHostBridge bridge;
    bridge.opaque_ctx = g_vm;
    bridge.opaque_this = &this_copy;
    bridge.fast_this_fields = rec.fast_fields.empty() ? nullptr : rec.fast_fields.data();
    bridge.fast_this_count = static_cast<uint32_t>(rec.fast_fields.size());
    bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
    bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
    bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
    bridge.get_this_f64 = &host_get_this_f64;
    bridge.set_this_f64 = &host_set_this_f64;
    bridge.get_this_i32 = &host_get_this_i32;
    bridge.set_this_i32 = &host_set_this_i32;
    bridge.gd_set_pos3d = &host_gd_set_pos3d;
    bridge.gd_get_pos3d = &host_gd_get_pos3d;
    bridge.gd_call_void_f64 = &host_gd_call_void_f64;

    const double af[1] = {delta};
    const int32_t ai[1] = {static_cast<int32_t>(delta)};
    TvCallResult res;
    const uint32_t fid = static_cast<uint32_t>(rec.fast_update_tvm_id);
    for (int32_t t = 0; t < ticks; ++t) {
      if (!g_vm->tvm.execute(fid, af, ai, nullptr, 1u, &bridge, res, 0)) {
        g_vm->last_error = format_tvm_trap_token(g_vm->tvm.last_trap);
        return -3;
      }
    }
    return 0;
  }

  JSContext *ctx = g_vm->ctx;
  JSValue upd_fn = JS_GetPropertyStr(ctx, rec.js_instance, "_process");
  if (JS_IsFunction(ctx, upd_fn)) {
    JSValue arg = JS_NewFloat64(ctx, delta);
    for (int32_t t = 0; t < ticks; ++t) {
      JSValue r = JS_Call(ctx, upd_fn, rec.js_instance, 1, &arg);
      if (JS_IsException(r)) {
        JSValue ex = JS_GetException(ctx);
        JS_FreeValue(ctx, ex);
        JS_FreeValue(ctx, arg);
        JS_FreeValue(ctx, upd_fn);
        return -4;
      }
      JS_FreeValue(ctx, r);
    }
    JS_FreeValue(ctx, arg);
    drain_jobs(ctx);
  }
  JS_FreeValue(ctx, upd_fn);
  return 0;
}

int32_t jb_hu_tick_instance(int32_t instance_id, double delta) {
  return jb_hu_tick_instance_n(instance_id, delta, 1);
}

// Call any method on an active `@gdclass` instance and return JSON-serialized result
const char *jb_hu_call_instance_json(int32_t instance_id, const char *method_name, const char *args_json) {
  static std::string s_ret_json;
  s_ret_json.clear();
  if (g_vm == nullptr || g_vm->ctx == nullptr || method_name == nullptr) return "";
  g_vm->last_error.clear();
  auto it = g_vm->instances.find(instance_id);
  if (it == g_vm->instances.end()) return "";

  JSContext *ctx = g_vm->ctx;
  JSValue fn = JS_GetPropertyStr(ctx, it->second.js_instance, method_name);
  if (!JS_IsFunction(ctx, fn)) {
    JS_FreeValue(ctx, fn);
    return "";
  }

  std::vector<JSValue> argv;
  if (args_json != nullptr && args_json[0] != '\0') {
    JSValue arr = JS_ParseJSON(ctx, args_json, std::strlen(args_json), "<args>");
    if (JS_IsArray(arr)) {
      int64_t len = 0;
      (void)JS_GetLength(ctx, arr, &len);
      for (int64_t i = 0; i < len && i < 16; ++i) {
        argv.push_back(JS_GetPropertyUint32(ctx, arr, static_cast<uint32_t>(i)));
      }
    }
    JS_FreeValue(ctx, arr);
  }

  JSValue res = JS_Call(ctx, fn, it->second.js_instance, static_cast<int>(argv.size()), argv.empty() ? nullptr : argv.data());
  for (JSValue v : argv) JS_FreeValue(ctx, v);
  JS_FreeValue(ctx, fn);

  if (JS_IsException(res)) {
    JSValue ex = JS_GetException(ctx);
    const char *emsg = JS_ToCString(ctx, ex);
    g_vm->last_error = emsg != nullptr ? emsg : "call_exception";
    if (emsg != nullptr) JS_FreeCString(ctx, emsg);
    JS_FreeValue(ctx, ex);
    return "";
  }
  drain_jobs(ctx);

  // If returned Promise, resolve its fulfilled value or capture rejection error
  if (JS_IsPromise(res)) {
    const JSPromiseStateEnum pstate = JS_PromiseState(ctx, res);
    if (pstate == JS_PROMISE_FULFILLED) {
      JSValue unwrapped = JS_PromiseResult(ctx, res);
      JS_FreeValue(ctx, res);
      res = unwrapped;
    } else if (pstate == JS_PROMISE_REJECTED) {
      JSValue reason = JS_PromiseResult(ctx, res);
      const char *rmsg = JS_ToCString(ctx, reason);
      g_vm->last_error = rmsg != nullptr ? rmsg : "promise_rejected";
      if (rmsg != nullptr) JS_FreeCString(ctx, rmsg);
      JS_FreeValue(ctx, reason);
      JS_FreeValue(ctx, res);
      return "";
    }
  }

  JSValue json_str = JS_JSONStringify(ctx, res, JS_UNDEFINED, JS_UNDEFINED);
  JS_FreeValue(ctx, res);
  if (!JS_IsException(json_str) && JS_IsString(json_str)) {
    const char *cstr = JS_ToCString(ctx, json_str);
    if (cstr != nullptr) {
      s_ret_json = cstr;
      JS_FreeCString(ctx, cstr);
    }
  } else if (JS_IsException(json_str)) {
    JSValue ex = JS_GetException(ctx);
    JS_FreeValue(ctx, ex);
  }
  JS_FreeValue(ctx, json_str);
  return s_ret_json.c_str();
}

// Call any exported function on a loaded module and return JSON-serialized result
const char *jb_hu_call_module_export_json(const char *module_id, const char *export_name, const char *args_json) {
  static std::string s_mod_ret;
  s_mod_ret.clear();
  if (g_vm == nullptr || g_vm->ctx == nullptr || module_id == nullptr || export_name == nullptr) return "";
  g_vm->last_error.clear();
  auto it = g_vm->module_index_by_id.find(module_id);
  if (it == g_vm->module_index_by_id.end()) return "";

  JSContext *ctx = g_vm->ctx;
  JSValue mod_exp = load_commonjs_module_by_index(ctx, it->second);
  if (JS_IsException(mod_exp)) {
    JSValue ex = JS_GetException(ctx);
    JS_FreeValue(ctx, ex);
    return "";
  }
  JSValue fn = JS_GetPropertyStr(ctx, mod_exp, export_name);
  if (!JS_IsFunction(ctx, fn)) {
    JS_FreeValue(ctx, fn);
    JS_FreeValue(ctx, mod_exp);
    return "";
  }

  std::vector<JSValue> argv;
  if (args_json != nullptr && args_json[0] != '\0') {
    JSValue arr = JS_ParseJSON(ctx, args_json, std::strlen(args_json), "<args>");
    if (JS_IsArray(arr)) {
      int64_t len = 0;
      (void)JS_GetLength(ctx, arr, &len);
      for (int64_t i = 0; i < len && i < 16; ++i) {
        argv.push_back(JS_GetPropertyUint32(ctx, arr, static_cast<uint32_t>(i)));
      }
    }
    JS_FreeValue(ctx, arr);
  }

  JSValue res = JS_Call(ctx, fn, mod_exp, static_cast<int>(argv.size()), argv.empty() ? nullptr : argv.data());
  for (JSValue v : argv) JS_FreeValue(ctx, v);
  JS_FreeValue(ctx, fn);
  JS_FreeValue(ctx, mod_exp);

  if (JS_IsException(res)) {
    JSValue ex = JS_GetException(ctx);
    const char *emsg = JS_ToCString(ctx, ex);
    g_vm->last_error = emsg != nullptr ? emsg : "module_call_exception";
    if (emsg != nullptr) JS_FreeCString(ctx, emsg);
    JS_FreeValue(ctx, ex);
    return "";
  }
  drain_jobs(ctx);

  if (JS_IsPromise(res) && JS_PromiseState(ctx, res) == JS_PROMISE_FULFILLED) {
    JSValue unwrapped = JS_PromiseResult(ctx, res);
    JS_FreeValue(ctx, res);
    res = unwrapped;
  }

  JSValue json_str = JS_JSONStringify(ctx, res, JS_UNDEFINED, JS_UNDEFINED);
  JS_FreeValue(ctx, res);
  if (!JS_IsException(json_str) && JS_IsString(json_str)) {
    const char *cstr = JS_ToCString(ctx, json_str);
    if (cstr != nullptr) {
      s_mod_ret = cstr;
      JS_FreeCString(ctx, cstr);
    }
  } else if (JS_IsException(json_str)) {
    JSValue ex = JS_GetException(ctx);
    JS_FreeValue(ctx, ex);
  }
  JS_FreeValue(ctx, json_str);
  return s_mod_ret.c_str();
}

#if defined(JB_ENABLE_QJS_COMPILER)
// Build-time ONLY export (compiled into tools/godottsx-hotupdate/bin/qjs_compiler.wasm, NOT present in shipping VM!)
// Compiles a CommonJS-wrapped JS module into stripped zero-source wasm32 QuickJS binary bytecode.
uint8_t *jb_qjs_compile_commonjs_bytecode(
    const char *js_source_utf8,
    uint32_t source_len,
    const char *filename_utf8,
    uint32_t *out_bc_len) {
  if (out_bc_len != nullptr) *out_bc_len = 0;
  if (js_source_utf8 == nullptr || out_bc_len == nullptr) return nullptr;
  if (g_vm == nullptr || g_vm->ctx == nullptr) {
    if (jb_hu_init(16) != 0) return nullptr;
  }
  JSContext *ctx = g_vm->ctx;
  std::string wrapped = "(function(exports,require,module,__filename,__dirname){";
  wrapped.append(js_source_utf8, source_len);
  wrapped.append("\n})");

  JSValue compiled = JS_Eval(
      ctx,
      wrapped.c_str(),
      wrapped.size(),
      filename_utf8 != nullptr ? filename_utf8 : "<mod>",
      JS_EVAL_TYPE_GLOBAL | JS_EVAL_FLAG_COMPILE_ONLY);
  if (JS_IsException(compiled)) {
    JSValue ex = JS_GetException(ctx);
    const char *msg = JS_ToCString(ctx, ex);
    g_vm->last_error = msg != nullptr ? msg : "qjs_compile_failed";
    if (msg != nullptr) JS_FreeCString(ctx, msg);
    JS_FreeValue(ctx, ex);
    return nullptr;
  }

  size_t bc_size = 0;
  uint8_t *bc_raw = JS_WriteObject(
      ctx,
      &bc_size,
      compiled,
      JS_WRITE_OBJ_BYTECODE | JS_WRITE_OBJ_STRIP_SOURCE | JS_WRITE_OBJ_STRIP_DEBUG);
  JS_FreeValue(ctx, compiled);
  if (bc_raw == nullptr || bc_size == 0) {
    if (bc_raw != nullptr) js_free(ctx, bc_raw);
    return nullptr;
  }

  auto *out_copy = static_cast<uint8_t *>(std::malloc(bc_size));
  if (out_copy == nullptr) {
    js_free(ctx, bc_raw);
    return nullptr;
  }
  std::memcpy(out_copy, bc_raw, bc_size);
  js_free(ctx, bc_raw);
  *out_bc_len = static_cast<uint32_t>(bc_size);
  return out_copy;
}
#endif

} // extern "C"
