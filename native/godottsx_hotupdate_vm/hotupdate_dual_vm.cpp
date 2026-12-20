#include "ts_register_vm.h"
#include "p3_diag_counters.h"

extern "C" {
#include "quickjs.h"
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include "../godottsx_runtime/backends/quickjs/quickjs_typed_bindings.h"
#include "../godottsx_runtime/web/web_colocated_hotupdate_bridge.h"
#include "../godottsx_runtime/web/godottsx_typed_abi_v2.h"
#include "../godottsx_runtime/web/web_compact_bindings.h"
#include "../godottsx_runtime/core/godottsx_typed_binding_registry.h"
#include "../godottsx_runtime/core/godottsx_typed_call_frame.h"
#include "../godottsx_runtime/core/godottsx_typed_value_codec.h"
#include "../godottsx_runtime/generated/godot_typed_binding_ids.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/variant/char_string.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <unordered_set>
#ifndef GODOTTSX_COLOCATED_QJS_FAST_PATH
#define GODOTTSX_COLOCATED_QJS_FAST_PATH 1
#endif
#endif

#ifndef GODOTTSX_COLOCATED_DIRECT_PTRCALL
#define GODOTTSX_COLOCATED_DIRECT_PTRCALL 1
#endif

#include <array>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <unordered_set>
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
// Host callbacks for standalone hot-update WASM (zero-eval binary ABI):
// in standalone WASM builds, `jb_host_gd_set_pos3d` is imported from `env` so
// every TVM/QuickJS position write synchronously reaches the host engine in order.
#if !defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && defined(__wasm__)
__attribute__((import_module("env"), import_name("jb_host_gd_set_pos3d")))
extern void jb_host_gd_set_pos3d(int32_t handle, float x, float y, float z);
#else
__attribute__((weak)) void jb_host_gd_set_pos3d(int32_t handle, float x, float y, float z) {
  (void)handle; (void)x; (void)y; (void)z;
}
#endif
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint32_t created_epoch = 0u;
  uint32_t fast_update_tvm_epoch = 0u;
  uint32_t fast_physics_tvm_epoch = 0u;
#endif
  JSValue js_instance = JS_UNDEFINED;
  JSValue bound_owner_js = JS_UNDEFINED;
  bool has_bound_owner_js = false;
  int32_t fast_update_tvm_id = -1;
  int32_t fast_physics_tvm_id = -1;
  int32_t fast_update_guard_id = -1;
  int32_t fast_physics_guard_id = -1;
  std::vector<double> fast_fields;
};

struct GuardedGodotMethodCheck {
  JSValue declaring_proto = JS_UNDEFINED;
  JSAtom method_atom = JS_ATOM_NULL;
  std::string member_name;
  bool is_accessor = false;
  bool require_setter = false;
  JSValue expected_fn = JS_UNDEFINED;
  JSValue expected_getter = JS_UNDEFINED;
  JSValue expected_setter = JS_UNDEFINED;
};

struct GuardedHelperCheck {
  JSAtom helper_atom = JS_ATOM_NULL;
  JSValue expected_fn = JS_UNDEFINED;
};

struct GuardedObjArrayBoundCheck {
  uint8_t array_param_idx = 0;
  uint32_t min_len = 0;
  int8_t bound_param_idx = -1;
};

struct GuardedTvmEntry {
  uint32_t func_id = 0;
  uint32_t expected_epoch = 0;
  bool is_class_method = false;
  bool is_update = false;
  bool is_physics = false;
  bool has_prop_get = false;
  bool has_prop_set = false;
  uint8_t vec2_check_flags = 0;
  JSValue fallback_fn = JS_UNDEFINED;
  JSValue guarded_fn = JS_UNDEFINED;
  JSValue expected_proto = JS_UNDEFINED;
  JSAtom method_atom = JS_ATOM_NULL;
  JSValue behaviour_proto = JS_UNDEFINED;
  JSValue expected_owner_getter = JS_UNDEFINED;
  JSValue expected_get_native_node = JS_UNDEFINED;
  bool has_behaviour_owner_chain = false;
  std::vector<GuardedGodotMethodCheck> godot_method_checks;
  std::vector<GuardedHelperCheck> helper_checks;
  std::vector<GuardedObjArrayBoundCheck> array_bounds;
};

struct TrustedSdkMemberRecord {
  JSValue declaring_proto = JS_UNDEFINED;
  JSAtom member_atom = JS_ATOM_NULL;
  bool is_accessor = false;
  JSValue expected_fn = JS_UNDEFINED;
  JSValue expected_getter = JS_UNDEFINED;
  JSValue expected_setter = JS_UNDEFINED;
};

struct TrustedSdkSnapshot {
  // Tier A: JSContext-lifetime singletons (captured once when first created; freed only in jb_hu_dispose)
  bool typed_api_captured = false;
  JSValue typed_api_exports = JS_UNDEFINED;
  JSValue vector2_ctor = JS_UNDEFINED;
  JSValue vector2_proto = JS_UNDEFINED;
  JSValue typed_godot_object_proto = JS_UNDEFINED;
  JSValue expected_get_direct_native_object = JS_UNDEFINED;
  JSValue expected_call_direct_typed_method = JS_UNDEFINED;
  JSValue expected_get_direct_typed_property = JS_UNDEFINED;
  JSValue expected_get_typed_property = JS_UNDEFINED;
  JSValue expected_set_typed_property = JS_UNDEFINED;

  bool native_proto_captured = false;
  JSValue native_object_proto = JS_UNDEFINED;
  JSValue expected_native_object_getter = JS_UNDEFINED;
  JSValue expected_call_by_id = JS_UNDEFINED;
  JSValue expected_native_get_property = JS_UNDEFINED;
  JSValue expected_native_set_property = JS_UNDEFINED;

  // JS intrinsics captured once in jb_hu_init before any bundle executes
  JSValue js_array_proto = JS_UNDEFINED;
  JSValue js_array_proto_map = JS_UNDEFINED;
  JSValue js_function_proto = JS_UNDEFINED;
  JSValue js_function_proto_has_instance = JS_UNDEFINED;

  // Tier B: Bundle/Vendor-lifetime SDK exports & prototypes (cleared when owning bundle/vendor unloads)
  bool behaviour_captured = false;
  bool behaviour_from_vendor = false;
  JSValue behaviour_proto = JS_UNDEFINED;
  JSValue expected_owner_getter = JS_UNDEFINED;
  JSValue expected_get_native_node = JS_UNDEFINED;
  JSValue godot_object_ref_ctor = JS_UNDEFINED;

  bool generated_captured = false;
  bool generated_from_vendor = false;
  std::unordered_map<std::string, TrustedSdkMemberRecord> members;

  bool index_captured = false;
  bool index_from_vendor = false;
  JSValue index_exports = JS_UNDEFINED;

  bool godot_entry_captured = false;
  bool godot_entry_from_vendor = false;
  JSValue godot_exports = JS_UNDEFINED;
};

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
struct BoundGodotNodeHandle {
  uint64_t handle = 0;
  uint32_t class_id = 0;
};

struct QjsGodotObjPoolEntry {
  uint64_t handle = 0;
  uint32_t class_id = 0;
  godot::GodotTSXRuntime *owner_runtime = nullptr;
  bool owns_ref_handle = false;
  bool active = false;
  uint32_t next_free = 0xffffffffu;
};

struct ColocatedSignalEntry {
  bool active = false;
  uint32_t slot = 0;
  uint64_t target_handle = 0;
  uint64_t target_obj_id = 0;
  uint32_t target_class_id = 0;
  int32_t arg_count = 0;
  uint64_t signal_epoch = 0;
  std::string signal_name;
  std::string callback_id;
  JSValue fn = JS_UNDEFINED;
};

struct ColocatedSdkSignalConnKey {
  uint64_t target_obj_id = 0;
  int32_t clamped_arg_count = 0;
  std::string signal_name;

  bool operator==(const ColocatedSdkSignalConnKey &other) const noexcept {
    return target_obj_id == other.target_obj_id &&
        clamped_arg_count == other.clamped_arg_count &&
        signal_name == other.signal_name;
  }
};

struct ColocatedSdkSignalConnKeyHash {
  size_t operator()(const ColocatedSdkSignalConnKey &k) const noexcept {
    size_t h = std::hash<uint64_t>{}(k.target_obj_id);
    h ^= std::hash<int32_t>{}(k.clamped_arg_count) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<std::string>{}(k.signal_name) + 0x9e3779b9u + (h << 6) + (h >> 2);
    return h;
  }
};

struct ColocatedSdkHostSignalEntry {
  int32_t clamped_arg_count = 0;
  uint64_t signal_epoch = 0;
  std::string signal_name;
  std::string callback_id;

  bool operator==(const ColocatedSdkHostSignalEntry &other) const noexcept {
    return clamped_arg_count == other.clamped_arg_count &&
        signal_epoch == other.signal_epoch &&
        signal_name == other.signal_name &&
        callback_id == other.callback_id;
  }
};

struct ColocatedSdkHostSignalEntryHash {
  size_t operator()(const ColocatedSdkHostSignalEntry &e) const noexcept {
    size_t h = std::hash<int32_t>{}(e.clamped_arg_count);
    h ^= std::hash<uint64_t>{}(e.signal_epoch) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<std::string>{}(e.signal_name) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<std::string>{}(e.callback_id) + 0x9e3779b9u + (h << 6) + (h >> 2);
    return h;
  }
};
#endif

struct DualHotUpdateState {
  JSRuntime *rt = nullptr;
  JSContext *ctx = nullptr;
  uint8_t master_key[32]{};
  bool has_key = false;

  TvModuleProgram tvm;
  std::vector<JSAtom> tvm_atoms;
  JSAtom atom_jb_inst_id = JS_ATOM_NULL;
  JSAtom atom_node_handle = JS_ATOM_NULL;
  JSAtom atom_owner = JS_ATOM_NULL;
  JSAtom atom_node = JS_ATOM_NULL;
  JSAtom atom_get_native_node = JS_ATOM_NULL;
  JSAtom atom_get_direct_native_object = JS_ATOM_NULL;
  JSAtom atom_call_direct_typed_method = JS_ATOM_NULL;
  JSAtom atom_get_direct_typed_property = JS_ATOM_NULL;
  JSAtom atom_get_typed_property = JS_ATOM_NULL;
  JSAtom atom_set_typed_property = JS_ATOM_NULL;
  JSAtom atom_native_object = JS_ATOM_NULL;
  JSAtom atom_call_by_id = JS_ATOM_NULL;
  JSAtom atom_get_property = JS_ATOM_NULL;
  JSAtom atom_set_property = JS_ATOM_NULL;
  JSAtom atom_prototype = JS_ATOM_NULL;
  JSAtom atom_vector2 = JS_ATOM_NULL;
  JSAtom atom_x = JS_ATOM_NULL;
  JSAtom atom_y = JS_ATOM_NULL;
  JSAtom atom_map = JS_ATOM_NULL;
  JSAtom atom_has_instance = JS_ATOM_NULL;
  JSAtom atom_process = JS_ATOM_NULL;
  JSAtom atom_physics_process = JS_ATOM_NULL;
  uint32_t reload_epoch = 1u;
  TrustedSdkSnapshot trusted_sdk;
  std::vector<GuardedTvmEntry> guarded_tvm_entries;
  std::unordered_map<void *, int32_t> guarded_update_by_ctor_ptr;
  std::unordered_map<void *, int32_t> guarded_physics_by_ctor_ptr;
  std::unordered_set<uint32_t> guarded_tvm_func_ids;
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

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint32_t godot_runtime_id = 0;
  bool typed_bindings_installed = false;
  godot::GodotTSXTypedBindingRegistry *typed_bindings_registry = nullptr;
  std::vector<BoundGodotNodeHandle> godot_node_handles;
  std::vector<BoundGodotNodeHandle> transient_tvm_godot_handles;
  std::vector<JSValue> transient_tvm_pinned_values;
  uint32_t bound_godot_node_count = 0;
  std::vector<std::array<uint8_t, 16>> colocated_tvm_param_modes;
  uint32_t colocated_tvm_fn_epoch = 0u;
  std::vector<JSValue> colocated_tvm_fn_objs;
  std::unordered_map<void *, uint32_t> colocated_tvm_fn_slot_by_ptr;
#else
  std::unordered_map<uint64_t, std::array<double, 4>> standalone_generic_props;
  uint32_t standalone_generic_call_count = 0;
  std::vector<std::array<uint8_t, 16>> standalone_tvm_param_modes;
#endif
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)

  JSClassID godot_obj_class_id = 0;
  std::vector<QjsGodotObjPoolEntry> godot_obj_pool;
  uint32_t godot_obj_free_head = 0xffffffffu;

  std::vector<ColocatedSignalEntry> signal_slots;
  std::unordered_map<std::string, uint32_t> signal_slot_by_id;
  std::unordered_set<std::string> sdk_signal_callback_ids;
  std::unordered_map<std::string, std::unordered_set<ColocatedSdkSignalConnKey, ColocatedSdkSignalConnKeyHash>> sdk_signal_conns_by_cb;
  std::unordered_map<uint64_t, std::unordered_set<std::string>> sdk_signal_cbs_by_obj_id;
  std::unordered_map<uint64_t, std::unordered_set<ColocatedSdkHostSignalEntry, ColocatedSdkHostSignalEntryHash>> sdk_signal_host_conns_by_obj_id;
  uint32_t sdk_signal_prune_threshold = 32u;
  uint32_t sdk_signal_host_prune_threshold = 64u;
  uint32_t sdk_signal_cleanup_failures = 0u;
  uint64_t signal_epoch = 0ull;
  bool last_signal_cleanup_ok = true;
  std::vector<JSValue> sdk_signal_fn_by_num_id;
  std::unordered_map<std::string, JSValue> sdk_signal_fn_by_str_id;
  std::unordered_map<const void *, int32_t> colocated_lifecycle_instances;

  JSValue fn_wrap_native_object = JS_UNDEFINED;
  JSValue fn_get_sdk_signal_cb = JS_UNDEFINED;
  JSValue fn_dispatch_sdk_sig0 = JS_UNDEFINED;
  JSValue fn_dispatch_sdk_sig1 = JS_UNDEFINED;
  JSValue fn_dispatch_sdk_sigN = JS_UNDEFINED;
  JSValue fn_create_behaviour_context = JS_UNDEFINED;
#endif
};

DualHotUpdateState *g_vm = nullptr;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
uint32_t g_colocated_signal_handler_count = 0;
uint32_t g_colocated_lifecycle_count = 0;

// Module-static lightweight residual host cleanup ledger (holds ONLY numeric IDs and UTF-8 strings;
// zero JSValue, zero JSContext*, zero strong Object* references). Persists across jb_hu_dispose() so
// any failed host disconnect is never silently dropped on VM destruction and blocks reuse until drained.
struct ColocatedResidualHostConn {
  uint32_t runtime_id = 0;
  uint64_t target_obj_id = 0;
  int32_t clamped_arg_count = 0;
  uint64_t signal_epoch = 0;
  std::string signal_name;
  std::string callback_id;

  bool operator==(const ColocatedResidualHostConn &other) const noexcept {
    return runtime_id == other.runtime_id &&
        target_obj_id == other.target_obj_id &&
        clamped_arg_count == other.clamped_arg_count &&
        signal_epoch == other.signal_epoch &&
        signal_name == other.signal_name &&
        callback_id == other.callback_id;
  }
};

struct ColocatedResidualHostConnHash {
  size_t operator()(const ColocatedResidualHostConn &e) const noexcept {
    size_t h = std::hash<uint32_t>{}(e.runtime_id);
    h ^= std::hash<uint64_t>{}(e.target_obj_id) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<int32_t>{}(e.clamped_arg_count) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<uint64_t>{}(e.signal_epoch) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<std::string>{}(e.signal_name) + 0x9e3779b9u + (h << 6) + (h >> 2);
    h ^= std::hash<std::string>{}(e.callback_id) + 0x9e3779b9u + (h << 6) + (h >> 2);
    return h;
  }
};

std::unordered_set<ColocatedResidualHostConn, ColocatedResidualHostConnHash> g_colocated_residual_host_conns;
std::unordered_set<std::string> g_colocated_residual_blocked_cb_ids;
std::string g_colocated_last_cleanup_error;
uint32_t g_colocated_cleanup_failure_count = 0u;
#if defined(GODOTTSX_P3_DIAG_COUNTERS) && GODOTTSX_P3_DIAG_COUNTERS
bool g_diag_fail_signal_cleanup = false;
#endif

void rebuild_colocated_residual_blocked_cb_ids() {
  g_colocated_residual_blocked_cb_ids.clear();
  for (const ColocatedResidualHostConn &e : g_colocated_residual_host_conns) {
    if (!e.callback_id.empty()) {
      g_colocated_residual_blocked_cb_ids.insert(e.callback_id);
    }
  }
}

bool drain_colocated_residual_host_conns(uint32_t fallback_runtime_id) {
  if (g_colocated_residual_host_conns.empty()) {
    g_colocated_residual_blocked_cb_ids.clear();
    g_colocated_last_cleanup_error.clear();
    return true;
  }
  bool all_ok = true;
  std::unordered_set<ColocatedResidualHostConn, ColocatedResidualHostConnHash> remaining;
  for (const ColocatedResidualHostConn &entry : g_colocated_residual_host_conns) {
    if (entry.target_obj_id == 0 || entry.signal_epoch == 0ull) continue;
    godot::Object *receiver = godot::ObjectDB::get_instance(entry.target_obj_id);
    if (receiver == nullptr) {
      // Underlying Godot host object is already destroyed; no live host signal connection remains.
      continue;
    }
    uint32_t rid = entry.runtime_id != 0u ? entry.runtime_id : fallback_runtime_id;
    if (rid == 0u) {
      rid = godottsx_typed_abi_runtime_id();
    }
    godot::GodotTSXTypedBindingRegistry *reg =
        rid != 0u ? godot::godottsx_web_typed_abi_resolve_registry(rid) : nullptr;
    if (reg == nullptr) {
      all_ok = false;
      ++g_colocated_cleanup_failure_count;
      g_colocated_last_cleanup_error = "colocated_signal_cleanup_missing_registry";
      remaining.insert(entry);
      continue;
    }
#if defined(GODOTTSX_P3_DIAG_COUNTERS) && GODOTTSX_P3_DIAG_COUNTERS
    if (g_diag_fail_signal_cleanup) {
      all_ok = false;
      ++g_colocated_cleanup_failure_count;
      g_colocated_last_cleanup_error =
          "colocated_signal_cleanup_disconnect_failed:" + entry.signal_name + ":" + entry.callback_id;
      remaining.insert(entry);
      continue;
    }
#endif
    godot::ScopedColocatedTypedSignalCallableScope callable_scope(entry.signal_epoch);
    const godot::StringName sig_sn(
        godot::String::utf8(entry.signal_name.c_str(), static_cast<int64_t>(entry.signal_name.size())));
    const godot::String cb_gd =
        godot::String::utf8(entry.callback_id.c_str(), static_cast<int64_t>(entry.callback_id.size()));
    const godot::GodotTSXTypedCallResult d_res = reg->method_plan_handle_store().disconnect_signal(
        receiver, sig_sn, cb_gd, static_cast<int64_t>(entry.clamped_arg_count));
    if (d_res.error != godot::GodotTSXTypedError::OK) {
      all_ok = false;
      ++g_colocated_cleanup_failure_count;
      g_colocated_last_cleanup_error =
          "colocated_signal_cleanup_disconnect_failed:" + entry.signal_name + ":" + entry.callback_id;
      remaining.insert(entry);
    }
  }
  g_colocated_residual_host_conns.swap(remaining);
  rebuild_colocated_residual_blocked_cb_ids();
  if (g_colocated_residual_host_conns.empty()) {
    g_colocated_last_cleanup_error.clear();
  }
  return all_ok && g_colocated_residual_host_conns.empty();
}
#endif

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

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
inline godot::GodotTSXTypedBindingRegistry *colocated_resolve_registry(DualHotUpdateState *st) {
  if (st == nullptr) return nullptr;
  uint32_t rid = st->godot_runtime_id;
  if (rid == 0) {
    rid = godottsx_typed_abi_runtime_id();
    if (rid != 0) st->godot_runtime_id = rid;
  }
  return rid != 0 ? godot::godottsx_web_typed_abi_resolve_registry(rid) : nullptr;
}

bool parse_sdk_signal_num_id(const char *buf, size_t len, uint32_t &out_num) {
  // Strictly match only the QuickJS-isolated prefix ("jsb_qjs_signal_cb_") so
  // numeric slot lookups can never collide with host-JS ("jsb_signal_cb_") IDs.
  constexpr size_t kPrefixLen = 18u;
  if (len <= kPrefixLen || std::memcmp(buf, "jsb_qjs_signal_cb_", kPrefixLen) != 0) {
    return false;
  }
  uint32_t val = 0;
  for (size_t i = kPrefixLen; i < len; ++i) {
    const char ch = buf[i];
    if (ch < '0' || ch > '9') return false;
    const uint32_t digit = static_cast<uint32_t>(ch - '0');
    if (val > 4000000u) return false;
    val = val * 10u + digit;
  }
  out_num = val;
  return val > 0u && val < 65536u;
}

void remove_cached_sdk_signal_fn(DualHotUpdateState *st, const char *callback_id, size_t len) {
  if (st == nullptr || callback_id == nullptr || len == 0) return;
  uint32_t num_id = 0;
  if (parse_sdk_signal_num_id(callback_id, len, num_id)) {
    if (num_id < st->sdk_signal_fn_by_num_id.size()) {
      if (st->ctx != nullptr) {
        JS_FreeValue(st->ctx, st->sdk_signal_fn_by_num_id[num_id]);
      }
      st->sdk_signal_fn_by_num_id[num_id] = JS_UNDEFINED;
      while (!st->sdk_signal_fn_by_num_id.empty() &&
             JS_IsUndefined(st->sdk_signal_fn_by_num_id.back())) {
        st->sdk_signal_fn_by_num_id.pop_back();
      }
    }
    return;
  }
  auto it = st->sdk_signal_fn_by_str_id.find(std::string(callback_id, len));
  if (it != st->sdk_signal_fn_by_str_id.end()) {
    if (st->ctx != nullptr) {
      JS_FreeValue(st->ctx, it->second);
    }
    st->sdk_signal_fn_by_str_id.erase(it);
  }
}

void refresh_colocated_sdk_js_helpers(DualHotUpdateState *st);

bool cache_sdk_signal_fn_if_available(
    DualHotUpdateState *st,
    const char *callback_id,
    size_t len,
    bool *out_helper_available = nullptr) {
  if (out_helper_available != nullptr) *out_helper_available = false;
  if (st == nullptr || st->ctx == nullptr || callback_id == nullptr || len == 0) return false;
  refresh_colocated_sdk_js_helpers(st);
  if (!JS_IsFunction(st->ctx, st->fn_get_sdk_signal_cb)) return false;
  if (out_helper_available != nullptr) *out_helper_available = true;
  JSValue id_val = JS_NewStringLen(st->ctx, callback_id, len);
  JSValue fn_val = JS_Call(st->ctx, st->fn_get_sdk_signal_cb, JS_UNDEFINED, 1, &id_val);
  JS_FreeValue(st->ctx, id_val);
  if (JS_IsException(fn_val)) {
    JSValue ex = JS_GetException(st->ctx);
    JS_FreeValue(st->ctx, ex);
    return false;
  }
  if (!JS_IsFunction(st->ctx, fn_val)) {
    JS_FreeValue(st->ctx, fn_val);
    return false;
  }
  uint32_t num_id = 0;
  if (parse_sdk_signal_num_id(callback_id, len, num_id)) {
    if (num_id >= st->sdk_signal_fn_by_num_id.size()) {
      st->sdk_signal_fn_by_num_id.resize(num_id + 1u, JS_UNDEFINED);
    }
    JS_FreeValue(st->ctx, st->sdk_signal_fn_by_num_id[num_id]);
    st->sdk_signal_fn_by_num_id[num_id] = fn_val;
    return true;
  }
  std::string key(callback_id, len);
  auto it = st->sdk_signal_fn_by_str_id.find(key);
  if (it != st->sdk_signal_fn_by_str_id.end()) {
    JS_FreeValue(st->ctx, it->second);
    it->second = fn_val;
  } else {
    st->sdk_signal_fn_by_str_id.emplace(std::move(key), fn_val);
  }
  return true;
}

void deactivate_sdk_signal_dispatch_id(DualHotUpdateState *st, const std::string &cb_id) {
  if (st == nullptr || cb_id.empty()) return;
  remove_cached_sdk_signal_fn(st, cb_id.c_str(), cb_id.size());
  auto it = st->sdk_signal_callback_ids.find(cb_id);
  if (it != st->sdk_signal_callback_ids.end()) {
    st->sdk_signal_callback_ids.erase(it);
    if (g_colocated_signal_handler_count > 0) --g_colocated_signal_handler_count;
  }
}

void remove_sdk_signal_obj_cb_backref(DualHotUpdateState *st, uint64_t target_obj_id, const std::string &cb_id) {
  if (st == nullptr || target_obj_id == 0) return;
  auto oit = st->sdk_signal_cbs_by_obj_id.find(target_obj_id);
  if (oit == st->sdk_signal_cbs_by_obj_id.end()) return;
  oit->second.erase(cb_id);
  if (oit->second.empty()) {
    st->sdk_signal_cbs_by_obj_id.erase(oit);
  }
}

void prune_dead_sdk_signal_conns_until_live(
    DualHotUpdateState *st,
    const std::string &cb_id,
    std::unordered_set<ColocatedSdkSignalConnKey, ColocatedSdkSignalConnKeyHash> &conns) {
  if (st == nullptr) return;
  for (auto it = conns.begin(); it != conns.end();) {
    if (it->target_obj_id == 0 || godot::ObjectDB::get_instance(it->target_obj_id) == nullptr) {
      const uint64_t dead_obj_id = it->target_obj_id;
      it = conns.erase(it);
      remove_sdk_signal_obj_cb_backref(st, dead_obj_id, cb_id);
      if (dead_obj_id != 0) {
        st->sdk_signal_host_conns_by_obj_id.erase(dead_obj_id);
      }
    } else {
      break;
    }
  }
}

void remove_colocated_sdk_signal_object(DualHotUpdateState *st, uint64_t target_obj_id) {
  if (st == nullptr || target_obj_id == 0) return;
  auto oit = st->sdk_signal_cbs_by_obj_id.find(target_obj_id);
  if (oit == st->sdk_signal_cbs_by_obj_id.end()) return;
  std::vector<std::string> affected_cbs(oit->second.begin(), oit->second.end());
  st->sdk_signal_cbs_by_obj_id.erase(oit);
  for (const std::string &cb_id : affected_cbs) {
    auto cit = st->sdk_signal_conns_by_cb.find(cb_id);
    if (cit == st->sdk_signal_conns_by_cb.end()) continue;
    auto &conns = cit->second;
    for (auto kit = conns.begin(); kit != conns.end();) {
      if (kit->target_obj_id == target_obj_id) {
        kit = conns.erase(kit);
      } else {
        ++kit;
      }
    }
    prune_dead_sdk_signal_conns_until_live(st, cb_id, conns);
    if (conns.empty()) {
      st->sdk_signal_conns_by_cb.erase(cit);
      deactivate_sdk_signal_dispatch_id(st, cb_id);
    }
  }
}

void prune_all_dead_colocated_sdk_signal_objects(DualHotUpdateState *st) {
  if (st == nullptr) return;
  if (!st->sdk_signal_cbs_by_obj_id.empty()) {
    std::vector<uint64_t> dead_ids;
    for (const auto &kv : st->sdk_signal_cbs_by_obj_id) {
      if (kv.first == 0 || godot::ObjectDB::get_instance(kv.first) == nullptr) {
        dead_ids.push_back(kv.first);
      }
    }
    for (uint64_t dead_id : dead_ids) {
      remove_colocated_sdk_signal_object(st, dead_id);
      if (dead_id != 0) {
        st->sdk_signal_host_conns_by_obj_id.erase(dead_id);
      }
    }
    const size_t live_objs = st->sdk_signal_cbs_by_obj_id.size();
    const size_t next_thresh = live_objs * 2u;
    st->sdk_signal_prune_threshold = next_thresh > 32u ? static_cast<uint32_t>(next_thresh) : 32u;
  }
  if (!st->sdk_signal_host_conns_by_obj_id.empty()) {
    for (auto it = st->sdk_signal_host_conns_by_obj_id.begin(); it != st->sdk_signal_host_conns_by_obj_id.end();) {
      if (it->first == 0 || godot::ObjectDB::get_instance(it->first) == nullptr) {
        it = st->sdk_signal_host_conns_by_obj_id.erase(it);
      } else {
        ++it;
      }
    }
    const size_t live_host_objs = st->sdk_signal_host_conns_by_obj_id.size();
    const size_t next_host_thresh = live_host_objs * 2u;
    st->sdk_signal_host_prune_threshold =
        next_host_thresh > 64u ? static_cast<uint32_t>(next_host_thresh) : 64u;
  }
}

JSValue qjs_on_sdk_signal_callback_removed(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (g_vm == nullptr || argc < 1 || !JS_IsString(argv[0])) return JS_UNDEFINED;
  size_t len = 0;
  const char *cstr = JS_ToCStringLen(ctx, &len, argv[0]);
  if (cstr != nullptr) {
    const std::string cb_id(cstr, len);
    JS_FreeCString(ctx, cstr);
    // Immediately stop dispatch and release any cached JS closure (zero closure retention).
    // Keep real host connections in `sdk_signal_host_conns_by_obj_id` so reload/dispose disconnects them.
    deactivate_sdk_signal_dispatch_id(g_vm, cb_id);
    auto cit = g_vm->sdk_signal_conns_by_cb.find(cb_id);
    if (cit != g_vm->sdk_signal_conns_by_cb.end()) {
      for (const ColocatedSdkSignalConnKey &k : cit->second) {
        remove_sdk_signal_obj_cb_backref(g_vm, k.target_obj_id, cb_id);
      }
      g_vm->sdk_signal_conns_by_cb.erase(cit);
    }
  }
  return JS_UNDEFINED;
}

void on_colocated_sdk_object_disposed(uint64_t target_obj_id, bool host_destroyed) {
  if (g_vm == nullptr || target_obj_id == 0) return;
  // Disposing a QuickJS wrapper handle never destroys a live Godot Node/Object.
  // Only tear down dispatch & host cleanup entries when ObjectDB confirms the host object is gone.
  if (host_destroyed && godot::ObjectDB::get_instance(target_obj_id) == nullptr) {
    remove_colocated_sdk_signal_object(g_vm, target_obj_id);
    g_vm->sdk_signal_host_conns_by_obj_id.erase(target_obj_id);
  }
}

void on_colocated_sdk_signal_hook(
    const char *callback_id,
    uint64_t target_obj_id,
    const char *signal_name,
    int32_t clamped_arg_count,
    bool connected) {
  if (g_vm == nullptr || g_vm->signal_epoch == 0ull ||
      callback_id == nullptr || callback_id[0] == '\0' ||
      target_obj_id == 0 || signal_name == nullptr) {
    return;
  }
  const size_t len = std::strlen(callback_id);
  std::string cb_id(callback_id, len);
  std::string sig_str(signal_name);
  ColocatedSdkHostSignalEntry host_entry{clamped_arg_count, g_vm->signal_epoch, sig_str, cb_id};
  ColocatedSdkSignalConnKey conn_key{target_obj_id, clamped_arg_count, std::move(sig_str)};
  if (connected) {
    // Always record the real Godot host connection for generation-boundary cleanup.
    g_vm->sdk_signal_host_conns_by_obj_id[target_obj_id].insert(std::move(host_entry));
    // Only mark dispatchable when the callback is registered (do not reactivate unregistered IDs).
    bool helper_available = false;
    const bool has_js_fn = cache_sdk_signal_fn_if_available(g_vm, callback_id, len, &helper_available);
    if (!helper_available || has_js_fn) {
      auto &conns = g_vm->sdk_signal_conns_by_cb[cb_id];
      conns.insert(std::move(conn_key));
      g_vm->sdk_signal_cbs_by_obj_id[target_obj_id].insert(cb_id);
      if (g_vm->sdk_signal_callback_ids.insert(cb_id).second) {
        ++g_colocated_signal_handler_count;
      }
    }
    if (g_vm->sdk_signal_cbs_by_obj_id.size() >= g_vm->sdk_signal_prune_threshold ||
        g_vm->sdk_signal_host_conns_by_obj_id.size() >= g_vm->sdk_signal_host_prune_threshold) {
      prune_all_dead_colocated_sdk_signal_objects(g_vm);
    }
  } else {
    // Confirmed Godot host disconnect removes the real host cleanup record.
    auto hit = g_vm->sdk_signal_host_conns_by_obj_id.find(target_obj_id);
    if (hit != g_vm->sdk_signal_host_conns_by_obj_id.end()) {
      hit->second.erase(host_entry);
      if (hit->second.empty()) {
        g_vm->sdk_signal_host_conns_by_obj_id.erase(hit);
      }
    }
    auto cit = g_vm->sdk_signal_conns_by_cb.find(cb_id);
    if (cit != g_vm->sdk_signal_conns_by_cb.end()) {
      auto &conns = cit->second;
      if (conns.erase(conn_key) > 0) {
        bool target_still_present = false;
        for (const auto &rem : conns) {
          if (rem.target_obj_id == target_obj_id) {
            target_still_present = true;
            break;
          }
        }
        if (!target_still_present) {
          remove_sdk_signal_obj_cb_backref(g_vm, target_obj_id, cb_id);
        }
      }
      prune_dead_sdk_signal_conns_until_live(g_vm, cb_id, conns);
      if (conns.empty()) {
        g_vm->sdk_signal_conns_by_cb.erase(cit);
        deactivate_sdk_signal_dispatch_id(g_vm, cb_id);
      }
    }
  }
}

void capture_trusted_native_object_proto(DualHotUpdateState *st);

void ensure_colocated_typed_bindings_installed(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr) return;
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr) return;
  if (st->typed_bindings_installed && st->typed_bindings_registry == reg) return;
  godot::register_typed_godot_bindings(st->ctx, reg);
  godot::set_quickjs_colocated_signal_hook(&on_colocated_sdk_signal_hook);
  godot::set_quickjs_colocated_object_disposed_hook(&on_colocated_sdk_object_disposed);
  JSValue global = JS_GetGlobalObject(st->ctx);
  JS_SetPropertyStr(
      st->ctx,
      global,
      "__godottsxOnSdkSignalCallbackRemoved",
      JS_NewCFunction(st->ctx, qjs_on_sdk_signal_callback_removed, "__godottsxOnSdkSignalCallbackRemoved", 1));
  JS_FreeValue(st->ctx, global);
  st->typed_bindings_installed = true;
  st->typed_bindings_registry = reg;
  capture_trusted_native_object_proto(st);
}

void free_colocated_sdk_js_helpers(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr) return;
  JS_FreeValue(st->ctx, st->fn_wrap_native_object);
  JS_FreeValue(st->ctx, st->fn_get_sdk_signal_cb);
  JS_FreeValue(st->ctx, st->fn_dispatch_sdk_sig0);
  JS_FreeValue(st->ctx, st->fn_dispatch_sdk_sig1);
  JS_FreeValue(st->ctx, st->fn_dispatch_sdk_sigN);
  JS_FreeValue(st->ctx, st->fn_create_behaviour_context);
  st->fn_wrap_native_object = JS_UNDEFINED;
  st->fn_get_sdk_signal_cb = JS_UNDEFINED;
  st->fn_dispatch_sdk_sig0 = JS_UNDEFINED;
  st->fn_dispatch_sdk_sig1 = JS_UNDEFINED;
  st->fn_dispatch_sdk_sigN = JS_UNDEFINED;
  st->fn_create_behaviour_context = JS_UNDEFINED;
  for (JSValue &fn : st->sdk_signal_fn_by_num_id) {
    JS_FreeValue(st->ctx, fn);
    fn = JS_UNDEFINED;
  }
  std::vector<JSValue>().swap(st->sdk_signal_fn_by_num_id);
  for (auto &kv : st->sdk_signal_fn_by_str_id) {
    JS_FreeValue(st->ctx, kv.second);
  }
  st->sdk_signal_fn_by_str_id.clear();
}

void refresh_colocated_sdk_js_helpers(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr) return;
  JSContext *ctx = st->ctx;
  if (JS_IsFunction(ctx, st->fn_wrap_native_object) &&
      JS_IsFunction(ctx, st->fn_get_sdk_signal_cb) &&
      JS_IsFunction(ctx, st->fn_dispatch_sdk_sig0) &&
      JS_IsFunction(ctx, st->fn_dispatch_sdk_sig1) &&
      JS_IsFunction(ctx, st->fn_dispatch_sdk_sigN) &&
      JS_IsFunction(ctx, st->fn_create_behaviour_context)) {
    return;
  }
  JSValue global = JS_GetGlobalObject(ctx);
  auto grab = [&](const char *name, JSValue &slot) {
    if (JS_IsFunction(ctx, slot)) return;
    JSValue cand = JS_GetPropertyStr(ctx, global, name);
    if (JS_IsFunction(ctx, cand)) {
      JS_FreeValue(ctx, slot);
      slot = cand;
    } else {
      JS_FreeValue(ctx, cand);
    }
  };
  grab("__godottsxWrapNativeObject", st->fn_wrap_native_object);
  grab("__godottsxGetSdkSignalCallback", st->fn_get_sdk_signal_cb);
  grab("__godottsxDispatchSdkSignal0", st->fn_dispatch_sdk_sig0);
  grab("__godottsxDispatchSdkSignal1", st->fn_dispatch_sdk_sig1);
  grab("__godottsxDispatchSdkSignalN", st->fn_dispatch_sdk_sigN);
  grab("__godottsxCreateColocatedBehaviourContext", st->fn_create_behaviour_context);
  JS_FreeValue(ctx, global);
}

JSValue make_colocated_sdk_wrapped_object(
    DualHotUpdateState *st,
    uint32_t class_id,
    uint64_t handle,
    bool retain_first) {
  if (st == nullptr || st->ctx == nullptr || handle == 0) return JS_NULL;
  ensure_colocated_typed_bindings_installed(st);
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr) return JS_NULL;
  if (retain_first && !reg->retain_object(handle)) {
    return JS_NULL;
  }
  JSValue raw = godot::quickjs_make_typed_godot_object_wrapper(st->ctx, reg, class_id, handle, true);
  if (JS_IsException(raw) || JS_IsNull(raw)) {
    if (retain_first) reg->release_object(handle);
    return raw;
  }
  refresh_colocated_sdk_js_helpers(st);
  if (JS_IsFunction(st->ctx, st->fn_wrap_native_object)) {
    JSValue wargs[2] = { raw, JS_NewUint32(st->ctx, class_id) };
    JSValue wrapped = JS_Call(st->ctx, st->fn_wrap_native_object, JS_UNDEFINED, 2, wargs);
    if (!JS_IsException(wrapped) && JS_IsObject(wrapped)) {
      JS_FreeValue(st->ctx, raw);
      return wrapped;
    }
    if (JS_IsException(wrapped)) {
      JSValue ex = JS_GetException(st->ctx);
      JS_FreeValue(st->ctx, ex);
    } else {
      JS_FreeValue(st->ctx, wrapped);
    }
  }
  return raw;
}

static constexpr int32_t kInvalidTvmObjHandle = (-2147483647 - 1);

inline bool colocated_lookup_bound_node(
    DualHotUpdateState *st,
    int32_t slot,
    uint32_t &out_class_id,
    uint64_t &out_handle) {
  if (st == nullptr || slot == kInvalidTvmObjHandle) return false;
  if (slot < 0) {
    const size_t tidx = static_cast<size_t>(-1 - slot);
    if (tidx >= st->transient_tvm_godot_handles.size()) return false;
    const BoundGodotNodeHandle &entry = st->transient_tvm_godot_handles[tidx];
    if (entry.handle == 0) return false;
    out_class_id = entry.class_id;
    out_handle = entry.handle;
    return true;
  }
  const size_t idx = static_cast<size_t>(slot);
  if (idx >= st->godot_node_handles.size()) return false;
  const BoundGodotNodeHandle &entry = st->godot_node_handles[idx];
  if (entry.handle == 0) return false;
  out_class_id = entry.class_id != 0 ? entry.class_id : JSB_CLASS_NODE3D;
  out_handle = entry.handle;
  return true;
}

inline bool colocated_gd_set_vec3_prop(
    DualHotUpdateState *st,
    uint32_t class_id,
    uint32_t prop_id,
    uint64_t handle,
    double x,
    double y,
    double z) {
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr || handle == 0) return false;
#if GODOTTSX_COLOCATED_DIRECT_PTRCALL
  return godot::web_compact_fast_set_vec3(*reg, class_id, prop_id, handle, x, y, z) == godot::JSB_TYPED_ABI_OK;
#else
  const godot::GodotTSXTypedValue val =
      godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z));
  const godot::GodotTSXTypedCallResult res =
      godot::web_compact_call_property_set(*reg, class_id, prop_id, handle, &val, 1);
  return res.error == godot::GodotTSXTypedError::OK;
#endif
}

inline bool colocated_gd_get_vec3_prop(
    DualHotUpdateState *st,
    uint32_t class_id,
    uint32_t prop_id,
    uint64_t handle,
    float *out_xyz) {
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr || handle == 0 || out_xyz == nullptr) return false;
#if GODOTTSX_COLOCATED_DIRECT_PTRCALL
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, class_id, prop_id, handle, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 5) {
    out_xyz[0] = static_cast<float>(out_f64[0]);
    out_xyz[1] = static_cast<float>(out_f64[1]);
    out_xyz[2] = static_cast<float>(out_f64[2]);
    return true;
  }
  return false;
#else
  const godot::GodotTSXTypedCallResult res =
      godot::web_compact_call_property_get(*reg, class_id, prop_id, handle);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VECTOR3) {
    out_xyz[0] = static_cast<float>(res.value.typed.vector3.x);
    out_xyz[1] = static_cast<float>(res.value.typed.vector3.y);
    out_xyz[2] = static_cast<float>(res.value.typed.vector3.z);
    return true;
  }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const godot::Vector3 v = res.value.variant_slow_path;
    out_xyz[0] = static_cast<float>(v.x);
    out_xyz[1] = static_cast<float>(v.y);
    out_xyz[2] = static_cast<float>(v.z);
    return true;
  }
  return false;
#endif
}

inline bool colocated_gd_get_string_prop(
    DualHotUpdateState *st,
    uint32_t class_id,
    uint32_t prop_id,
    uint64_t handle,
    char *buf,
    uint32_t buf_cap,
    uint32_t &out_len,
    std::string &out_heap_fallback) {
  out_len = 0;
  out_heap_fallback.clear();
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr || handle == 0) return false;
#if GODOTTSX_COLOCATED_DIRECT_PTRCALL
  double out_f64[4] = {};
  godot::Variant slow_var;
  uint8_t slow_tag = 0;
  uint32_t slow_cid = 0;
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, class_id, prop_id, handle, out_f64,
      reinterpret_cast<uint8_t *>(buf), buf_cap,
      &slow_var, &slow_tag, &slow_cid);
  if (tag == 11) {
    out_len = static_cast<uint32_t>(out_f64[0]);
    return true;
  }
  if (tag == godot::kWebFastRetSlowVariant) {
    const godot::String s = slow_var;
    const godot::CharString utf8 = s.utf8();
    out_heap_fallback.assign(utf8.get_data(), static_cast<size_t>(utf8.length()));
    return true;
  }
  return false;
#else
  const godot::GodotTSXTypedCallResult res =
      godot::web_compact_call_property_get(*reg, class_id, prop_id, handle);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  godot::String s;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::STRING) {
    s = res.value.typed.string_value;
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    s = godot::String(res.value.variant_slow_path);
  }
  const godot::CharString utf8 = s.utf8();
  const uint32_t len = static_cast<uint32_t>(utf8.length());
  if (len <= buf_cap) {
    if (len > 0) std::memcpy(buf, utf8.get_data(), len);
    out_len = len;
  } else {
    out_heap_fallback.assign(utf8.get_data(), len);
  }
  return true;
#endif
}

inline bool colocated_gd_emit_signal_obj1(
    DualHotUpdateState *st,
    uint32_t class_id,
    uint64_t handle,
    const char *sig_ptr,
    uint32_t sig_len,
    uint32_t arg_class_id,
    uint64_t arg_handle) {
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr || handle == 0 || sig_ptr == nullptr || sig_len == 0) return false;
#if GODOTTSX_COLOCATED_DIRECT_PTRCALL
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_str_obj(
      *reg, class_id, JSB_METHOD_OBJECT_EMIT_SIGNAL, handle,
      sig_ptr, sig_len, arg_class_id, arg_handle,
      out_f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  return tag >= 0;
#else
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_string(
      godot::String::utf8(sig_ptr, static_cast<int64_t>(sig_len))));
  frame.push(godot::GodotTSXTypedValueCodec::encode_object(arg_class_id, arg_handle));
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(
      *reg, class_id, JSB_METHOD_OBJECT_EMIT_SIGNAL, handle, frame,
      godot::GodotTSXTypedMethodCallKind::INSTANCE);
  return res.error == godot::GodotTSXTypedError::OK;
#endif
}
#endif

void host_gd_set_pos3d(void *opaque_ctx, int32_t handle, float x, float y, float z) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st != nullptr && st->bound_godot_node_count > 0) {
    uint32_t cid = 0;
    uint64_t gh = 0;
    if (colocated_lookup_bound_node(st, handle, cid, gh)) {
      (void)colocated_gd_set_vec3_prop(
          st, cid, JSB_PROPERTY_NODE3D_POSITION, gh,
          static_cast<double>(x), static_cast<double>(y), static_cast<double>(z));
      return;
    }
  }
#endif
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st != nullptr && st->bound_godot_node_count > 0) {
    uint32_t cid = 0;
    uint64_t gh = 0;
    if (colocated_lookup_bound_node(st, handle, cid, gh)) {
      if (!colocated_gd_get_vec3_prop(st, cid, JSB_PROPERTY_NODE3D_POSITION, gh, out_xyz)) {
        out_xyz[0] = out_xyz[1] = out_xyz[2] = 0.0f;
      }
      return;
    }
  }
#endif
  if (st != nullptr && handle >= 0 && static_cast<size_t>(handle * 3 + 2) < st->node_pos3d_table.size()) {
    const float *p = st->node_pos3d_table.data() + handle * 3;
    out_xyz[0] = p[0];
    out_xyz[1] = p[1];
    out_xyz[2] = p[2];
    return;
  }
  jb_host_gd_get_pos3d(handle, out_xyz);
}

void host_gd_set_rot3d(void *opaque_ctx, int32_t handle, float x, float y, float z) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st != nullptr && st->bound_godot_node_count > 0) {
    uint32_t cid = 0;
    uint64_t gh = 0;
    if (colocated_lookup_bound_node(st, handle, cid, gh)) {
      (void)colocated_gd_set_vec3_prop(
          st, cid, JSB_PROPERTY_NODE3D_ROTATION, gh,
          static_cast<double>(x), static_cast<double>(y), static_cast<double>(z));
      return;
    }
  }
#else
  (void)st; (void)handle; (void)x; (void)y; (void)z;
#endif
}

void host_gd_get_rot3d(void *opaque_ctx, int32_t handle, float *out_xyz) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st != nullptr && st->bound_godot_node_count > 0) {
    uint32_t cid = 0;
    uint64_t gh = 0;
    if (colocated_lookup_bound_node(st, handle, cid, gh)) {
      if (!colocated_gd_get_vec3_prop(st, cid, JSB_PROPERTY_NODE3D_ROTATION, gh, out_xyz)) {
        out_xyz[0] = out_xyz[1] = out_xyz[2] = 0.0f;
      }
      return;
    }
  }
#endif
  if (out_xyz != nullptr) {
    out_xyz[0] = out_xyz[1] = out_xyz[2] = 0.0f;
  }
}

void host_gd_call_void_f64(void *opaque_ctx, int32_t handle, int32_t method_id, double v) {
  (void)opaque_ctx;
  jb_host_gd_call_void_f64(handle, method_id, v);
}

// ---- Generic (class_id, member_id) TVM host callbacks (colocated web_compact_fast_* + standalone mock) ----
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
inline bool colocated_resolve_generic_target(
    DualHotUpdateState *st,
    int32_t slot,
    uint32_t expected_decl_cid,
    godot::GodotTSXTypedBindingRegistry *&out_reg,
    uint32_t &out_target_cid,
    uint64_t &out_gh) {
  uint32_t obj_cid = 0;
  uint64_t gh = 0;
  if (!colocated_lookup_bound_node(st, slot, obj_cid, gh) || obj_cid == 0) return false;
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st);
  if (reg == nullptr) return false;
  if (expected_decl_cid != 0 && obj_cid != expected_decl_cid) {
    godot::Object *obj = reg->resolve_object_ptr(gh, obj_cid);
    if (obj == nullptr || !reg->is_typed_object_compatible(obj, obj_cid, expected_decl_cid)) {
      return false;
    }
  }
  out_reg = reg;
  out_target_cid = obj_cid;
  out_gh = gh;
  return true;
}
#else
static constexpr int32_t kInvalidTvmObjHandle = (-2147483647 - 1);

inline uint64_t standalone_prop_key(int32_t handle, uint32_t class_id, uint32_t prop_id) noexcept {
  const uint64_t h = static_cast<uint64_t>(static_cast<uint32_t>(handle));
  const uint64_t m = (static_cast<uint64_t>(class_id) * 0x9e3779b1u) ^ static_cast<uint64_t>(prop_id);
  return (h << 32u) ^ m ^ (m >> 17u);
}
#endif

bool host_gd_generic_prop_get_vec3(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double *out_xyz) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || out_xyz == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, target_cid, prop_id, gh, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 5) {
    out_xyz[0] = out_f64[0];
    out_xyz[1] = out_f64[1];
    out_xyz[2] = out_f64[2];
    return true;
  }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, prop_id, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VECTOR3) {
    out_xyz[0] = res.value.typed.vector3.x;
    out_xyz[1] = res.value.typed.vector3.y;
    out_xyz[2] = res.value.typed.vector3.z;
    return true;
  }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const godot::Vector3 v = res.value.variant_slow_path;
    out_xyz[0] = v.x;
    out_xyz[1] = v.y;
    out_xyz[2] = v.z;
    return true;
  }
  return false;
#else
  if (slot < 0) return false;
  if (prop_id == 4001u) {
    float xyz[3] = {0.0f, 0.0f, 0.0f};
    host_gd_get_pos3d(opaque_ctx, slot, xyz);
    out_xyz[0] = static_cast<double>(xyz[0]);
    out_xyz[1] = static_cast<double>(xyz[1]);
    out_xyz[2] = static_cast<double>(xyz[2]);
    return true;
  }
  auto it = st->standalone_generic_props.find(standalone_prop_key(slot, class_id, prop_id));
  if (it != st->standalone_generic_props.end()) {
    out_xyz[0] = it->second[0];
    out_xyz[1] = it->second[1];
    out_xyz[2] = it->second[2];
  } else {
    out_xyz[0] = out_xyz[1] = out_xyz[2] = 0.0;
  }
  return true;
#endif
}

bool host_gd_generic_prop_set_vec3(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double x, double y, double z) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec3(*reg, target_cid, prop_id, gh, x, y, z);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue val = godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z));
  return godot::web_compact_call_property_set(*reg, target_cid, prop_id, gh, &val, 1).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  const float fx = static_cast<float>(x);
  const float fy = static_cast<float>(y);
  const float fz = static_cast<float>(z);
  if (prop_id == 4001u) {
    host_gd_set_pos3d(opaque_ctx, slot, fx, fy, fz);
  }
  st->standalone_generic_props[standalone_prop_key(slot, class_id, prop_id)] = {
      static_cast<double>(fx), static_cast<double>(fy), static_cast<double>(fz), 0.0};
  return true;
#endif
}

bool host_gd_generic_prop_get_vec2(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double *out_xy) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || out_xy == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, target_cid, prop_id, gh, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 4) {
    out_xy[0] = out_f64[0];
    out_xy[1] = out_f64[1];
    return true;
  }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, prop_id, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VECTOR2) {
    out_xy[0] = res.value.typed.vector2.x;
    out_xy[1] = res.value.typed.vector2.y;
    return true;
  }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const godot::Vector2 v = res.value.variant_slow_path;
    out_xy[0] = v.x;
    out_xy[1] = v.y;
    return true;
  }
  return false;
#else
  if (slot < 0) return false;
  auto it = st->standalone_generic_props.find(standalone_prop_key(slot, class_id, prop_id));
  if (it != st->standalone_generic_props.end()) {
    out_xy[0] = it->second[0];
    out_xy[1] = it->second[1];
  } else {
    out_xy[0] = out_xy[1] = 0.0;
  }
  return true;
#endif
}

bool host_gd_generic_prop_set_vec2(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double x, double y) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec2(*reg, target_cid, prop_id, gh, x, y);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue val = godot::GodotTSXTypedValueCodec::encode_vector2(godot::Vector2(x, y));
  return godot::web_compact_call_property_set(*reg, target_cid, prop_id, gh, &val, 1).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  st->standalone_generic_props[standalone_prop_key(slot, class_id, prop_id)] = {
      static_cast<double>(static_cast<float>(x)), static_cast<double>(static_cast<float>(y)), 0.0, 0.0};
  return true;
#endif
}

bool host_gd_generic_prop_get_f64(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double *out_val) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || out_val == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, target_cid, prop_id, gh, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 2 || tag == 3 || tag == 1) {
    *out_val = out_f64[0];
    return true;
  }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, prop_id, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) { *out_val = res.value.typed.float_value; return true; }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) { *out_val = static_cast<double>(res.value.typed.int_value); return true; }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) { *out_val = res.value.typed.bool_value ? 1.0 : 0.0; return true; }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) { *out_val = double(res.value.variant_slow_path); return true; }
  return false;
#else
  if (slot < 0) return false;
  auto it = st->standalone_generic_props.find(standalone_prop_key(slot, class_id, prop_id));
  *out_val = (it != st->standalone_generic_props.end()) ? it->second[0] : 0.0;
  return true;
#endif
}

bool host_gd_generic_prop_set_f64(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double val, bool is_int) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_number(*reg, target_cid, prop_id, gh, val, is_int);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = is_int
      ? godot::GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(val))
      : godot::GodotTSXTypedValueCodec::encode_float(val);
  return godot::web_compact_call_property_set(*reg, target_cid, prop_id, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  st->standalone_generic_props[standalone_prop_key(slot, class_id, prop_id)] = {
      is_int ? static_cast<double>(static_cast<int64_t>(val)) : val, 0.0, 0.0, 0.0};
  return true;
#endif
}

bool host_gd_generic_prop_get_bool(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, int32_t *out_val) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || out_val == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, target_cid, prop_id, gh, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 1) {
    *out_val = out_f64[0] != 0.0 ? 1 : 0;
    return true;
  }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, prop_id, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) { *out_val = res.value.typed.bool_value ? 1 : 0; return true; }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) { *out_val = bool(res.value.variant_slow_path) ? 1 : 0; return true; }
  return false;
#else
  if (slot < 0) return false;
  auto it = st->standalone_generic_props.find(standalone_prop_key(slot, class_id, prop_id));
  *out_val = (it != st->standalone_generic_props.end() && it->second[0] != 0.0) ? 1 : 0;
  return true;
#endif
}

bool host_gd_generic_prop_set_bool(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, bool val) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_bool(*reg, target_cid, prop_id, gh, val);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_bool(val);
  return godot::web_compact_call_property_set(*reg, target_cid, prop_id, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  st->standalone_generic_props[standalone_prop_key(slot, class_id, prop_id)] = {val ? 1.0 : 0.0, 0.0, 0.0, 0.0};
  return true;
#endif
}

bool host_gd_generic_prop_get_color(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double *out_rgba) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr || out_rgba == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double out_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(
      *reg, target_cid, prop_id, gh, out_f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 10) {
    out_rgba[0] = out_f64[0];
    out_rgba[1] = out_f64[1];
    out_rgba[2] = out_f64[2];
    out_rgba[3] = out_f64[3];
    return true;
  }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, prop_id, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::COLOR) {
    out_rgba[0] = res.value.typed.color.r;
    out_rgba[1] = res.value.typed.color.g;
    out_rgba[2] = res.value.typed.color.b;
    out_rgba[3] = res.value.typed.color.a;
    return true;
  }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const godot::Color c = res.value.variant_slow_path;
    out_rgba[0] = c.r;
    out_rgba[1] = c.g;
    out_rgba[2] = c.b;
    out_rgba[3] = c.a;
    return true;
  }
  return false;
#else
  if (slot < 0) return false;
  auto it = st->standalone_generic_props.find(standalone_prop_key(slot, class_id, prop_id));
  if (it != st->standalone_generic_props.end()) {
    for (int k = 0; k < 4; ++k) out_rgba[k] = it->second[k];
  } else {
    out_rgba[0] = out_rgba[1] = out_rgba[2] = out_rgba[3] = 1.0;
  }
  return true;
#endif
}

bool host_gd_generic_prop_set_color(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t prop_id, double r, double g, double b, double a) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec4(*reg, target_cid, prop_id, gh, r, g, b, a, 2);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_color(godot::Color(r, g, b, a));
  return godot::web_compact_call_property_set(*reg, target_cid, prop_id, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  st->standalone_generic_props[standalone_prop_key(slot, class_id, prop_id)] = {
      static_cast<double>(static_cast<float>(r)),
      static_cast<double>(static_cast<float>(g)),
      static_cast<double>(static_cast<float>(b)),
      static_cast<double>(static_cast<float>(a))};
  return true;
#endif
}

bool host_gd_generic_call_0(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t method_id, double *out_f64, int32_t *out_i32) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double buf_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_0(
      *reg, target_cid, method_id, gh, buf_f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) {
    if (out_f64 != nullptr) *out_f64 = (tag == 1 || tag == 2 || tag == 3) ? buf_f64[0] : 0.0;
    if (out_i32 != nullptr) *out_i32 = (tag == 1 || tag == 2 || tag == 3) ? static_cast<int32_t>(buf_f64[0]) : 0;
    return true;
  }
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(
      *reg, target_cid, method_id, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) {
    if (out_f64) *out_f64 = res.value.typed.float_value;
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.float_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) {
    if (out_f64) *out_f64 = static_cast<double>(res.value.typed.int_value);
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.int_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) {
    if (out_f64) *out_f64 = res.value.typed.bool_value ? 1.0 : 0.0;
    if (out_i32) *out_i32 = res.value.typed.bool_value ? 1 : 0;
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const double v = double(res.value.variant_slow_path);
    if (out_f64) *out_f64 = v;
    if (out_i32) *out_i32 = static_cast<int32_t>(v);
  }
  return true;
#else
  if (slot < 0) return false;
  st->standalone_generic_call_count += 1u;
  if (out_f64 != nullptr) *out_f64 = static_cast<double>(st->standalone_generic_call_count);
  if (out_i32 != nullptr) *out_i32 = static_cast<int32_t>(st->standalone_generic_call_count);
  return true;
#endif
}

bool host_gd_generic_call_1_num(
    void *opaque_ctx,
    int32_t slot,
    uint32_t class_id,
    uint32_t method_id,
    double arg,
    bool is_bool,
    bool is_int,
    double *out_f64,
    int32_t *out_i32) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double buf_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_num(
      *reg, target_cid, method_id, gh, arg, is_bool, is_int, buf_f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) {
    if (out_f64 != nullptr) *out_f64 = (tag == 1 || tag == 2 || tag == 3) ? buf_f64[0] : 0.0;
    if (out_i32 != nullptr) *out_i32 = (tag == 1 || tag == 2 || tag == 3) ? static_cast<int32_t>(buf_f64[0]) : 0;
    return true;
  }
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  if (is_bool) frame.push(godot::GodotTSXTypedValueCodec::encode_bool(arg != 0.0));
  else if (is_int) frame.push(godot::GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(arg)));
  else frame.push(godot::GodotTSXTypedValueCodec::encode_float(arg));
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(
      *reg, target_cid, method_id, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) {
    if (out_f64) *out_f64 = res.value.typed.float_value;
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.float_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) {
    if (out_f64) *out_f64 = static_cast<double>(res.value.typed.int_value);
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.int_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) {
    if (out_f64) *out_f64 = res.value.typed.bool_value ? 1.0 : 0.0;
    if (out_i32) *out_i32 = res.value.typed.bool_value ? 1 : 0;
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
    const double v = double(res.value.variant_slow_path);
    if (out_f64) *out_f64 = v;
    if (out_i32) *out_i32 = static_cast<int32_t>(v);
  }
  return true;
#else
  if (slot < 0) return false;
  st->standalone_generic_call_count += 1u;
  jb_host_gd_call_void_f64(slot, static_cast<int32_t>(method_id), arg);
  if (out_f64 != nullptr) *out_f64 = arg;
  if (out_i32 != nullptr) *out_i32 = static_cast<int32_t>(arg);
  return true;
#endif
}

bool host_gd_generic_call_1_vec2(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t method_id, double x, double y) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  return godot::web_compact_fast_call_1_vec2_void(*reg, target_cid, method_id, gh, x, y) == godot::JSB_TYPED_ABI_OK;
#else
  if (slot < 0 || class_id == 0u || method_id == 0u) return false;
  st->standalone_generic_call_count += 1u;
  if (class_id == 1017u && method_id == 202003u) {
    auto &cur = st->standalone_generic_props[standalone_prop_key(slot, class_id, 4020u)];
    cur[0] += x;
    cur[1] += y;
  }
  return true;
#endif
}

bool host_gd_generic_call_1_vec3(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t method_id, double x, double y, double z) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  double buf_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_vec3(
      *reg, target_cid, method_id, gh, x, y, z, buf_f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) return true;
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z)));
  return godot::web_compact_call_method(
      *reg, target_cid, method_id, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0) return false;
  st->standalone_generic_call_count += 1u;
  auto &cur = st->standalone_generic_props[standalone_prop_key(slot, class_id, 4001u)];
  cur[0] += x;
  cur[1] += y;
  cur[2] += z;
  return true;
#endif
}

bool host_gd_generic_call_1_obj(void *opaque_ctx, int32_t slot, uint32_t class_id, uint32_t method_id, int32_t arg_slot) {
  auto *st = static_cast<DualHotUpdateState *>(opaque_ctx);
  if (st == nullptr) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!colocated_resolve_generic_target(st, slot, class_id, reg, target_cid, gh)) return false;
  uint32_t arg_cid = 0;
  uint64_t arg_gh = 0;
  if (!colocated_lookup_bound_node(st, arg_slot, arg_cid, arg_gh)) return false;
  double buf_f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_obj(
      *reg, target_cid, method_id, gh, arg_cid, arg_gh, buf_f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) return true;
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_object(arg_cid, arg_gh));
  return godot::web_compact_call_method(
      *reg, target_cid, method_id, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE).error == godot::GodotTSXTypedError::OK;
#else
  if (slot < 0 || arg_slot < 0) return false;
  st->standalone_generic_call_count += 1u;
  return true;
#endif
}

void attach_generic_godot_tvm_callbacks(TvHostBridge &bridge) noexcept {
  bridge.gd_generic_prop_get_vec3 = &host_gd_generic_prop_get_vec3;
  bridge.gd_generic_prop_set_vec3 = &host_gd_generic_prop_set_vec3;
  bridge.gd_generic_prop_get_vec2 = &host_gd_generic_prop_get_vec2;
  bridge.gd_generic_prop_set_vec2 = &host_gd_generic_prop_set_vec2;
  bridge.gd_generic_prop_get_f64 = &host_gd_generic_prop_get_f64;
  bridge.gd_generic_prop_set_f64 = &host_gd_generic_prop_set_f64;
  bridge.gd_generic_prop_get_bool = &host_gd_generic_prop_get_bool;
  bridge.gd_generic_prop_set_bool = &host_gd_generic_prop_set_bool;
  bridge.gd_generic_prop_get_color = &host_gd_generic_prop_get_color;
  bridge.gd_generic_prop_set_color = &host_gd_generic_prop_set_color;
  bridge.gd_generic_call_0 = &host_gd_generic_call_0;
  bridge.gd_generic_call_1_num = &host_gd_generic_call_1_num;
  bridge.gd_generic_call_1_vec3 = &host_gd_generic_call_1_vec3;
  bridge.gd_generic_call_1_vec2 = &host_gd_generic_call_1_vec2;
  bridge.gd_generic_call_1_obj = &host_gd_generic_call_1_obj;
}

std::string format_tvm_trap_token(const TvTrapInfo &trap) {
  return std::string("JB_TVM_TRAP:fn=") + std::to_string(trap.func_id) +
      ":pc=" + std::to_string(trap.pc) +
      ":op=" + std::to_string(static_cast<uint32_t>(trap.opcode)) +
      ":code=" + std::to_string(trap.trap_code);
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
static constexpr uint8_t kColocParamScriptBit = 1u;
static constexpr uint8_t kColocParamNodeBit = 2u;

static inline bool colocated_js_same_obj(JSValueConst a, JSValueConst b) noexcept {
  return JS_IsObject(a) && JS_IsObject(b) && JS_VALUE_GET_PTR(a) == JS_VALUE_GET_PTR(b);
}

static inline bool colocated_extract_strict_nonneg_int32(
    JSContext *ctx,
    JSValueConst val,
    int32_t &out_val) noexcept {
  out_val = -1;
  if (!JS_IsNumber(val)) return false;
  double d = 0.0;
  if (JS_ToFloat64(ctx, &d, val) != 0) return false;
  if (!std::isfinite(d) || std::floor(d) != d || d < 0.0 || d > 2147483647.0) return false;
  out_val = static_cast<int32_t>(d);
  return true;
}

static inline uint8_t colocated_get_tvm_param_mode(
    const DualHotUpdateState *st,
    uint32_t func_id,
    uint32_t param_idx) noexcept {
  if (st == nullptr || func_id >= st->colocated_tvm_param_modes.size() || param_idx >= 16u) {
    return 0u;
  }
  return st->colocated_tvm_param_modes[func_id][param_idx];
}

static void compute_colocated_tvm_param_modes(DualHotUpdateState *st) {
  if (st == nullptr) return;
  const size_t fn_count = st->tvm.functions.size();
  st->colocated_tvm_param_modes.assign(fn_count, std::array<uint8_t, 16>{});
  if (fn_count == 0u) return;

  struct FnRegParamOrigins {
    std::array<uint16_t, 128> reg_mask{};
    std::array<uint16_t, 16> buf_mask{};
  };
  std::vector<FnRegParamOrigins> origins(fn_count);

  for (size_t fi = 0; fi < fn_count; ++fi) {
    const TvFunction &fn = st->tvm.functions[fi];
    if (fn.code.empty()) continue;
    auto &orig = origins[fi];
    const uint32_t pcnt = fn.param_count < 16u ? fn.param_count : 16u;
    for (uint32_t p = 0; p < pcnt; ++p) {
      const uint8_t pk = fn.param_kinds[p];
      const uint8_t pr = fn.param_regs[p];
      if (pk == TV_PARAM_OBJ_ID) {
        orig.reg_mask[pr & 127u] |= static_cast<uint16_t>(1u << p);
      } else if (pk == TV_PARAM_OBJ_ARRAY && pr < 16u) {
        orig.buf_mask[pr] |= static_cast<uint16_t>(1u << p);
      }
    }
    for (int pass = 0; pass < 4; ++pass) {
      bool changed = false;
      for (uint64_t inst : fn.code) {
        const uint8_t op = static_cast<uint8_t>(inst & 0xffu);
        const uint8_t r0 = static_cast<uint8_t>((inst >> 8) & 0x7fu);
        const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0x7fu);
        if (op == TV_OP_MOV_I32) {
          const uint16_t next = static_cast<uint16_t>(orig.reg_mask[r0] | orig.reg_mask[r1]);
          if (next != orig.reg_mask[r0]) {
            orig.reg_mask[r0] = next;
            changed = true;
          }
        } else if (op == TV_OP_I32_LOAD || op == TV_OP_BYTE_LOAD_I32) {
          const uint16_t next = static_cast<uint16_t>(orig.reg_mask[r0] | orig.buf_mask[r1 & 15u]);
          if (next != orig.reg_mask[r0]) {
            orig.reg_mask[r0] = next;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    uint16_t script_mask = 0u;
    uint16_t node_mask = 0u;
    for (uint64_t inst : fn.code) {
      const uint8_t op = static_cast<uint8_t>(inst & 0xffu);
      const uint8_t r0 = static_cast<uint8_t>((inst >> 8) & 0x7fu);
      const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0x7fu);
      const uint8_t r2 = static_cast<uint8_t>((inst >> 24) & 0x7fu);
      const uint32_t uimm = static_cast<uint32_t>(inst >> 32);
      switch (op) {
        case TV_OP_OBJ_GET_F64:
        case TV_OP_OBJ_SET_F64:
          script_mask |= orig.reg_mask[r1];
          break;
        case TV_OP_OBJ_FMA_F64:
        case TV_OP_OBJ_FMS_F64:
          script_mask |= orig.reg_mask[r0];
          break;
        case TV_OP_GD_SET_POS3D:
        case TV_OP_GD_SET_ROT3D:
        case TV_OP_GD_CALL_VOID_F64:
        case TV_OP_GD_PTRCALL_VOID_0:
        case TV_OP_GD_PTRCALL_VEC3:
        case TV_OP_GD_PROP_SET_F64:
        case TV_OP_GD_PROP_SET_VEC2:
        case TV_OP_GD_PROP_SET_F64_EX:
        case TV_OP_GD_PROP_SET_BOOL:
        case TV_OP_GD_PROP_SET_COLOR:
        case TV_OP_GD_CALL_1_VEC2_EX:
          node_mask |= orig.reg_mask[r0];
          break;
        case TV_OP_GD_PTRCALL_F64_1:
        case TV_OP_GD_PROP_GET_F64:
        case TV_OP_GD_PROP_GET_F64_EX:
        case TV_OP_GD_PROP_GET_BOOL:
        case TV_OP_GD_PROP_GET_COLOR:
        case TV_OP_GD_CALL_0_EX:
        case TV_OP_GD_CALL_1_F64_EX:
          node_mask |= orig.reg_mask[r1];
          break;
        case TV_OP_GD_PROP_GET_VEC2:
          node_mask |= orig.reg_mask[r2];
          break;
        case TV_OP_GD_GET_POS3D:
        case TV_OP_GD_GET_ROT3D:
        case TV_OP_GD_PROP_GET_VEC3:
        case TV_OP_GD_PROP_SET_VEC3:
        case TV_OP_GD_CALL_1_VEC3_EX:
          node_mask |= orig.reg_mask[static_cast<uint8_t>(uimm & 0x7fu)];
          break;
        case TV_OP_GD_CALL_1_OBJ_EX:
          node_mask |= orig.reg_mask[r0];
          node_mask |= orig.reg_mask[r1];
          break;
        default:
          break;
      }
    }
    for (uint32_t p = 0; p < pcnt; ++p) {
      uint8_t m = 0u;
      if ((script_mask & static_cast<uint16_t>(1u << p)) != 0u) m |= kColocParamScriptBit;
      if ((node_mask & static_cast<uint16_t>(1u << p)) != 0u) m |= kColocParamNodeBit;
      st->colocated_tvm_param_modes[fi][p] = m;
    }
  }

  for (size_t iter = 0; iter < fn_count; ++iter) {
    bool changed = false;
    for (size_t fi = 0; fi < fn_count; ++fi) {
      const TvFunction &fn = st->tvm.functions[fi];
      if (fn.code.empty()) continue;
      const auto &orig = origins[fi];
      const uint32_t pcnt = fn.param_count < 16u ? fn.param_count : 16u;
      for (uint64_t inst : fn.code) {
        if (static_cast<uint8_t>(inst & 0xffu) != TV_OP_CALL_TVM) continue;
        const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0xffu);
        const uint8_t call_argc = static_cast<uint8_t>((inst >> 24) & 0x0fu);
        const uint32_t callee_id = static_cast<uint32_t>(inst >> 32);
        if (callee_id >= fn_count) continue;
        for (uint32_t a = 0; a < call_argc && a < 16u; ++a) {
          const uint8_t cmode = st->colocated_tvm_param_modes[callee_id][a];
          if (cmode == 0u) continue;
          const uint8_t sreg = static_cast<uint8_t>(r1 + a);
          uint16_t pmask = sreg < 128u ? orig.reg_mask[sreg] : 0u;
          if (sreg < 16u) pmask |= orig.buf_mask[sreg];
          for (uint32_t p = 0; p < pcnt; ++p) {
            if ((pmask & static_cast<uint16_t>(1u << p)) != 0u) {
              const uint8_t next = static_cast<uint8_t>(st->colocated_tvm_param_modes[fi][p] | cmode);
              if (next != st->colocated_tvm_param_modes[fi][p]) {
                st->colocated_tvm_param_modes[fi][p] = next;
                changed = true;
              }
            }
          }
        }
      }
    }
    if (!changed) break;
  }
}

static bool resolve_colocated_script_instance(
    JSContext *ctx,
    JSValueConst val,
    bool &out_has_tag,
    int32_t &out_inst_id,
    int32_t &out_node_handle) {
  out_has_tag = false;
  out_inst_id = -1;
  out_node_handle = kInvalidTvmObjHandle;
  if (g_vm == nullptr || !JS_IsObject(val)) return true;
  JSValue id_val = g_vm->atom_jb_inst_id != JS_ATOM_NULL
      ? JS_GetProperty(ctx, val, g_vm->atom_jb_inst_id)
      : JS_GetPropertyStr(ctx, val, "__jbInstId");
  if (JS_IsException(id_val)) {
    return false;
  }
  if (!JS_IsUndefined(id_val)) {
    out_has_tag = true;
    int32_t iid = -1;
    const bool ok_num = colocated_extract_strict_nonneg_int32(ctx, id_val, iid);
    JS_FreeValue(ctx, id_val);
    if (ok_num && g_vm != nullptr) {
      auto it = g_vm->instances.find(iid);
      if (it != g_vm->instances.end() &&
          it->second.created_epoch == g_vm->reload_epoch &&
          colocated_js_same_obj(it->second.js_instance, val)) {
        out_inst_id = iid;
        out_node_handle = it->second.node_handle;
      }
    }
    return true;
  }
  JS_FreeValue(ctx, id_val);
  return true;
}
#else
bool extract_js_inst_id_checked(JSContext *ctx, JSValueConst val, int32_t &out_id) {
  out_id = -1;
  if (g_vm == nullptr || !JS_IsObject(val)) return true;
  JSValue id_val = g_vm->atom_jb_inst_id != JS_ATOM_NULL
      ? JS_GetProperty(ctx, val, g_vm->atom_jb_inst_id)
      : JS_GetPropertyStr(ctx, val, "__jbInstId");
  if (JS_IsException(id_val)) {
    return false;
  }
  if (JS_IsNumber(id_val)) {
    (void)JS_ToInt32(ctx, &out_id, id_val);
  }
  JS_FreeValue(ctx, id_val);
  return true;
}

static constexpr uint8_t kStandaloneParamScriptBit = 1u;
static constexpr uint8_t kStandaloneParamNodeBit = 2u;

static inline bool standalone_js_same_obj(JSValueConst a, JSValueConst b) noexcept {
  return JS_IsObject(a) && JS_IsObject(b) && JS_VALUE_GET_PTR(a) == JS_VALUE_GET_PTR(b);
}

static inline bool standalone_extract_strict_nonneg_int32(JSContext *ctx, JSValueConst val, int32_t &out_val) noexcept {
  out_val = -1;
  if (!JS_IsNumber(val)) return false;
  double d = 0.0;
  if (JS_ToFloat64(ctx, &d, val) != 0) return false;
  if (!std::isfinite(d) || std::floor(d) != d || d < 0.0 || d > 2147483647.0) return false;
  out_val = static_cast<int32_t>(d);
  return true;
}

static inline bool standalone_extract_strict_int32(JSContext *ctx, JSValueConst val, int32_t &out_val) noexcept {
  out_val = kInvalidTvmObjHandle;
  if (!JS_IsNumber(val)) return false;
  double d = 0.0;
  if (JS_ToFloat64(ctx, &d, val) != 0) return false;
  if (!std::isfinite(d) || std::floor(d) != d || d < -2147483648.0 || d > 2147483647.0) return false;
  out_val = static_cast<int32_t>(d);
  return true;
}

static inline uint8_t standalone_get_tvm_param_mode(
    const DualHotUpdateState *st,
    uint32_t func_id,
    uint32_t param_idx) noexcept {
  if (st == nullptr || func_id >= st->standalone_tvm_param_modes.size() || param_idx >= 16u) {
    return 0u;
  }
  return st->standalone_tvm_param_modes[func_id][param_idx];
}

static void compute_standalone_tvm_param_modes(DualHotUpdateState *st) {
  if (st == nullptr) return;
  const size_t fn_count = st->tvm.functions.size();
  st->standalone_tvm_param_modes.assign(fn_count, std::array<uint8_t, 16>{});
  if (fn_count == 0u) return;

  struct FnRegParamOrigins {
    std::array<uint16_t, 128> reg_mask{};
    std::array<uint16_t, 16> buf_mask{};
  };
  std::vector<FnRegParamOrigins> origins(fn_count);

  for (size_t fi = 0; fi < fn_count; ++fi) {
    const TvFunction &fn = st->tvm.functions[fi];
    if (fn.code.empty()) continue;
    auto &orig = origins[fi];
    const uint32_t pcnt = fn.param_count < 16u ? fn.param_count : 16u;
    for (uint32_t p = 0; p < pcnt; ++p) {
      const uint8_t pk = fn.param_kinds[p];
      const uint8_t pr = fn.param_regs[p];
      if (pk == TV_PARAM_OBJ_ID) {
        orig.reg_mask[pr & 127u] |= static_cast<uint16_t>(1u << p);
      } else if (pk == TV_PARAM_OBJ_ARRAY && pr < 16u) {
        orig.buf_mask[pr] |= static_cast<uint16_t>(1u << p);
      }
    }
    for (int pass = 0; pass < 4; ++pass) {
      bool changed = false;
      for (uint64_t inst : fn.code) {
        const uint8_t op = static_cast<uint8_t>(inst & 0xffu);
        const uint8_t r0 = static_cast<uint8_t>((inst >> 8) & 0x7fu);
        const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0x7fu);
        if (op == TV_OP_MOV_I32) {
          const uint16_t next = static_cast<uint16_t>(orig.reg_mask[r0] | orig.reg_mask[r1]);
          if (next != orig.reg_mask[r0]) {
            orig.reg_mask[r0] = next;
            changed = true;
          }
        } else if (op == TV_OP_I32_LOAD || op == TV_OP_BYTE_LOAD_I32) {
          const uint16_t next = static_cast<uint16_t>(orig.reg_mask[r0] | orig.buf_mask[r1 & 15u]);
          if (next != orig.reg_mask[r0]) {
            orig.reg_mask[r0] = next;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    uint16_t script_mask = 0u;
    uint16_t node_mask = 0u;
    for (uint64_t inst : fn.code) {
      const uint8_t op = static_cast<uint8_t>(inst & 0xffu);
      const uint8_t r0 = static_cast<uint8_t>((inst >> 8) & 0x7fu);
      const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0x7fu);
      const uint8_t r2 = static_cast<uint8_t>((inst >> 24) & 0x7fu);
      const uint32_t uimm = static_cast<uint32_t>(inst >> 32);
      switch (op) {
        case TV_OP_OBJ_GET_F64:
        case TV_OP_OBJ_SET_F64:
          script_mask |= orig.reg_mask[r1];
          break;
        case TV_OP_OBJ_FMA_F64:
        case TV_OP_OBJ_FMS_F64:
          script_mask |= orig.reg_mask[r0];
          break;
        case TV_OP_GD_SET_POS3D:
        case TV_OP_GD_SET_ROT3D:
        case TV_OP_GD_CALL_VOID_F64:
        case TV_OP_GD_PTRCALL_VOID_0:
        case TV_OP_GD_PTRCALL_VEC3:
        case TV_OP_GD_PROP_SET_F64:
        case TV_OP_GD_PROP_SET_VEC2:
        case TV_OP_GD_PROP_SET_F64_EX:
        case TV_OP_GD_PROP_SET_BOOL:
        case TV_OP_GD_PROP_SET_COLOR:
        case TV_OP_GD_CALL_1_VEC2_EX:
          node_mask |= orig.reg_mask[r0];
          break;
        case TV_OP_GD_PTRCALL_F64_1:
        case TV_OP_GD_PROP_GET_F64:
        case TV_OP_GD_PROP_GET_F64_EX:
        case TV_OP_GD_PROP_GET_BOOL:
        case TV_OP_GD_PROP_GET_COLOR:
        case TV_OP_GD_CALL_0_EX:
        case TV_OP_GD_CALL_1_F64_EX:
          node_mask |= orig.reg_mask[r1];
          break;
        case TV_OP_GD_PROP_GET_VEC2:
          node_mask |= orig.reg_mask[r2];
          break;
        case TV_OP_GD_GET_POS3D:
        case TV_OP_GD_GET_ROT3D:
        case TV_OP_GD_PROP_GET_VEC3:
        case TV_OP_GD_PROP_SET_VEC3:
        case TV_OP_GD_CALL_1_VEC3_EX:
          node_mask |= orig.reg_mask[static_cast<uint8_t>(uimm & 0x7fu)];
          break;
        case TV_OP_GD_CALL_1_OBJ_EX:
          node_mask |= orig.reg_mask[r0];
          node_mask |= orig.reg_mask[r1];
          break;
        default:
          break;
      }
    }
    for (uint32_t p = 0; p < pcnt; ++p) {
      uint8_t m = 0u;
      if ((script_mask & static_cast<uint16_t>(1u << p)) != 0u) m |= kStandaloneParamScriptBit;
      if ((node_mask & static_cast<uint16_t>(1u << p)) != 0u) m |= kStandaloneParamNodeBit;
      st->standalone_tvm_param_modes[fi][p] = m;
    }
  }

  for (size_t iter = 0; iter < fn_count; ++iter) {
    bool changed = false;
    for (size_t fi = 0; fi < fn_count; ++fi) {
      const TvFunction &fn = st->tvm.functions[fi];
      if (fn.code.empty()) continue;
      const auto &orig = origins[fi];
      const uint32_t pcnt = fn.param_count < 16u ? fn.param_count : 16u;
      for (uint64_t inst : fn.code) {
        if (static_cast<uint8_t>(inst & 0xffu) != TV_OP_CALL_TVM) continue;
        const uint8_t r1 = static_cast<uint8_t>((inst >> 16) & 0xffu);
        const uint8_t call_argc = static_cast<uint8_t>((inst >> 24) & 0x0fu);
        const uint32_t callee_id = static_cast<uint32_t>(inst >> 32);
        if (callee_id >= fn_count) continue;
        for (uint32_t a = 0; a < call_argc && a < 16u; ++a) {
          const uint8_t cmode = st->standalone_tvm_param_modes[callee_id][a];
          if (cmode == 0u) continue;
          const uint8_t sreg = static_cast<uint8_t>(r1 + a);
          uint16_t pmask = sreg < 128u ? orig.reg_mask[sreg] : 0u;
          if (sreg < 16u) pmask |= orig.buf_mask[sreg];
          for (uint32_t p = 0; p < pcnt; ++p) {
            if ((pmask & static_cast<uint16_t>(1u << p)) != 0u) {
              const uint8_t next = static_cast<uint8_t>(st->standalone_tvm_param_modes[fi][p] | cmode);
              if (next != st->standalone_tvm_param_modes[fi][p]) {
                st->standalone_tvm_param_modes[fi][p] = next;
                changed = true;
              }
            }
          }
        }
      }
    }
    if (!changed) break;
  }
}

static bool resolve_standalone_script_instance(
    JSContext *ctx,
    JSValueConst val,
    bool &out_has_tag,
    int32_t &out_inst_id,
    int32_t &out_node_handle) {
  out_has_tag = false;
  out_inst_id = -1;
  out_node_handle = kInvalidTvmObjHandle;
  if (g_vm == nullptr || !JS_IsObject(val)) return true;
  JSValue id_val = g_vm->atom_jb_inst_id != JS_ATOM_NULL
      ? JS_GetProperty(ctx, val, g_vm->atom_jb_inst_id)
      : JS_GetPropertyStr(ctx, val, "__jbInstId");
  if (JS_IsException(id_val)) {
    return false;
  }
  if (!JS_IsUndefined(id_val)) {
    out_has_tag = true;
    int32_t iid = -1;
    const bool ok_num = standalone_extract_strict_nonneg_int32(ctx, id_val, iid);
    JS_FreeValue(ctx, id_val);
    if (ok_num) {
      auto it = g_vm->instances.find(iid);
      if (it != g_vm->instances.end() && standalone_js_same_obj(it->second.js_instance, val)) {
        out_inst_id = iid;
        out_node_handle = it->second.node_handle;
      }
    }
    return true;
  }
  JS_FreeValue(ctx, id_val);
  return true;
}

static bool extract_standalone_tvm_obj_arg(
    JSContext *ctx,
    JSValueConst val,
    uint8_t param_mode,
    int32_t &out_handle) {
  out_handle = kInvalidTvmObjHandle;
  if (g_vm == nullptr) return true;
  if (JS_IsNumber(val)) {
    if (param_mode == kStandaloneParamScriptBit) {
      return true;
    }
    (void)standalone_extract_strict_int32(ctx, val, out_handle);
    return true;
  }
  if (!JS_IsObject(val)) {
    return true;
  }
  bool has_inst_tag = false;
  int32_t live_iid = -1;
  int32_t live_nh = kInvalidTvmObjHandle;
  if (!resolve_standalone_script_instance(ctx, val, has_inst_tag, live_iid, live_nh)) {
    return false;
  }
  if (has_inst_tag) {
    if (live_iid >= 0) {
      out_handle = (param_mode == kStandaloneParamNodeBit) ? live_nh : live_iid;
    }
    return true;
  }
  if (param_mode == kStandaloneParamScriptBit) {
    return true;
  }
  JSValue nh = g_vm->atom_node_handle != JS_ATOM_NULL
      ? JS_GetProperty(ctx, val, g_vm->atom_node_handle)
      : JS_GetPropertyStr(ctx, val, "__nodeHandle");
  if (JS_IsException(nh)) {
    return false;
  }
  (void)standalone_extract_strict_int32(ctx, nh, out_handle);
  JS_FreeValue(ctx, nh);
  return true;
}
#endif

bool extract_tvm_obj_handle_or_inst_id(
    JSContext *ctx,
    JSValueConst val,
    int32_t &out_handle,
    uint8_t param_mode = 0u) {
  out_handle = kInvalidTvmObjHandle;
  if (g_vm == nullptr) return true;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (JS_IsObject(val)) {
    godot::QuickJsPinnedTypedObject pin;
    const godot::QuickJsUnwrapStatus st = godot::quickjs_pin_typed_godot_object(ctx, val, pin);
    if (st == godot::QuickJsUnwrapStatus::EXCEPTION) {
      return false;
    }
    if (st == godot::QuickJsUnwrapStatus::DISPOSED) {
      out_handle = kInvalidTvmObjHandle;
      return true;
    }
    if (st == godot::QuickJsUnwrapStatus::OK && pin.object_handle != 0) {
      if (param_mode == kColocParamScriptBit) {
        return true;
      }
      if (g_vm != nullptr) {
        const size_t tidx = g_vm->transient_tvm_godot_handles.size();
        g_vm->transient_tvm_godot_handles.push_back(BoundGodotNodeHandle{pin.object_handle, pin.class_id});
        JSValue kept = pin.release_kept_value();
        if (!JS_IsUndefined(kept)) {
          g_vm->transient_tvm_pinned_values.push_back(kept);
        }
        out_handle = -1 - static_cast<int32_t>(tidx);
      }
      return true;
    }
    if (param_mode == kColocParamNodeBit) {
      return true;
    }
    bool has_inst_tag = false;
    int32_t live_iid = -1;
    int32_t live_nh = kInvalidTvmObjHandle;
    if (!resolve_colocated_script_instance(ctx, val, has_inst_tag, live_iid, live_nh)) {
      return false;
    }
    if (live_iid >= 0) {
      out_handle = live_iid;
    }
    return true;
  }
  return true;
#else
  (void)param_mode;
  return extract_standalone_tvm_obj_arg(ctx, val, 0u, out_handle);
#endif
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

// Direct 1-hop QuickJS -> Typed-TS Register & SIMD Kernel trampoline (`magic` = func_id, `func_data[0]` = reload_epoch)
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
JSValue qjs_tvm_trampoline(
    JSContext *ctx,
    JSValueConst this_val,
    int argc,
    JSValueConst *argv,
    int magic,
    JSValue *func_data) {
  uint32_t expected_epoch = 0u;
  if (func_data != nullptr) {
    (void)JS_ToUint32(ctx, &expected_epoch, func_data[0]);
  }
  if (g_vm == nullptr ||
      expected_epoch == 0u ||
      g_vm->reload_epoch != expected_epoch ||
      magic < 0 ||
      static_cast<size_t>(magic) >= g_vm->tvm.functions.size()) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale TVM function from previous bundle reload");
  }
  const uint32_t func_id = static_cast<uint32_t>(magic);
  const uint32_t start_epoch = g_vm->reload_epoch;
  JB_P3_DIAG_INC(trampoline_calls);
  JB_P3_DIAG_INC_FUNC(func_trampoline_counts, func_id);
  JB_P3_DIAG_SCOPE(LAYER_TRAMPOLINE);

  // Snapshot parameter metadata by value before any JS receiver/argument coercion so reentrant reloads cannot dangle `TvFunction&`.
  const TvFunction &fn_snap = g_vm->tvm.functions[func_id];
  const uint32_t param_count = fn_snap.param_count < 16u ? fn_snap.param_count : 16u;
  uint8_t param_kinds[16]{};
  uint8_t param_modes[16]{};
  for (uint32_t i = 0; i < param_count; ++i) {
    param_kinds[i] = fn_snap.param_kinds[i];
    param_modes[i] = colocated_get_tvm_param_mode(g_vm, func_id, i);
  }

  // Validate receiver identity BEFORE argument coercion so stale/mismatched script `this` fails fast with zero `valueOf` side effects.
  bool this_has_inst_tag = false;
  int32_t self_id = -1;
  int32_t self_nh = kInvalidTvmObjHandle;
  if (!resolve_colocated_script_instance(ctx, this_val, this_has_inst_tag, self_id, self_nh)) {
    return JS_EXCEPTION;
  }
  if (this_has_inst_tag && self_id < 0) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale or mismatched @gdclass instance");
  }
  if (g_vm == nullptr || g_vm->reload_epoch != start_epoch || func_id >= g_vm->tvm.functions.size()) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Bundle reloaded during TVM call");
  }

  double arg_f64[16]{};
  int32_t arg_i32[16]{};
  TvBufferView arg_bufs[16]{};
  std::vector<int32_t> obj_array_scratch[4];
  uint32_t obj_scratch_used = 0;
  const uint32_t n = static_cast<uint32_t>(argc < 16 ? (argc < 0 ? 0 : argc) : 16);
  struct ScopedTvmTransientPinGuard {
    DualHotUpdateState *vm = nullptr;
    JSContext *ctx = nullptr;
    size_t handle_base = 0;
    size_t pin_base = 0;
    ScopedTvmTransientPinGuard(DualHotUpdateState *v, JSContext *c)
        : vm(v),
          ctx(c),
          handle_base(v->transient_tvm_godot_handles.size()),
          pin_base(v->transient_tvm_pinned_values.size()) {}
    ~ScopedTvmTransientPinGuard() {
      if (vm == nullptr) return;
      if (ctx != nullptr && vm->transient_tvm_pinned_values.size() > pin_base) {
        for (size_t idx = vm->transient_tvm_pinned_values.size(); idx > pin_base; --idx) {
          JS_FreeValue(ctx, vm->transient_tvm_pinned_values[idx - 1u]);
        }
      }
      if (vm->transient_tvm_pinned_values.size() > pin_base) {
        vm->transient_tvm_pinned_values.resize(pin_base);
      }
      if (vm->transient_tvm_godot_handles.size() > handle_base) {
        vm->transient_tvm_godot_handles.resize(handle_base);
      }
    }
  };
  ScopedTvmTransientPinGuard transient_guard(g_vm, ctx);

  for (uint32_t i = 0; i < n && i < param_count; ++i) {
    const uint8_t pkind = param_kinds[i];
    if (pkind == TV_PARAM_F64) {
      if (JS_ToFloat64(ctx, &arg_f64[i], argv[i]) != 0) return JS_EXCEPTION;
    } else if (pkind == TV_PARAM_I32) {
      if (JS_ToInt32(ctx, &arg_i32[i], argv[i]) != 0) return JS_EXCEPTION;
    } else if (pkind == TV_PARAM_BOOL) {
      const int bv = JS_ToBool(ctx, argv[i]);
      if (bv < 0) return JS_EXCEPTION;
      arg_i32[i] = bv > 0 ? 1 : 0;
    } else if (pkind == TV_PARAM_BUF_VIEW) {
      (void)extract_js_buffer_view(ctx, argv[i], arg_bufs[i]);
    } else if (pkind == TV_PARAM_OBJ_ID) {
      if (!extract_tvm_obj_handle_or_inst_id(ctx, argv[i], arg_i32[i], param_modes[i])) {
        return JS_EXCEPTION;
      }
    } else if (pkind == TV_PARAM_OBJ_ARRAY) {
      // Only non-script object arrays may take zero-copy Int32Array handle buffers;
      // script-instance arrays MUST unpack live JS object identity element-by-element.
      const bool allow_raw_buf = ((param_modes[i] & kColocParamScriptBit) == 0u);
      if (!(allow_raw_buf && extract_js_buffer_view(ctx, argv[i], arg_bufs[i])) &&
          JS_IsArray(argv[i]) &&
          obj_scratch_used < 4u) {
        int64_t alen = 0;
        if (JS_GetLength(ctx, argv[i], &alen) != 0) {
          return JS_EXCEPTION;
        }
        std::vector<int32_t> &slot_vec = obj_array_scratch[obj_scratch_used++];
        const size_t cap = alen > 0 ? static_cast<size_t>(alen) : 0u;
        slot_vec.resize(cap);
        for (size_t k = 0; k < cap; ++k) {
          JSValue elem = JS_GetPropertyUint32(ctx, argv[i], static_cast<uint32_t>(k));
          if (JS_IsException(elem)) {
            return JS_EXCEPTION;
          }
          const bool elem_ok = extract_tvm_obj_handle_or_inst_id(ctx, elem, slot_vec[k], param_modes[i]);
          JS_FreeValue(ctx, elem);
          if (!elem_ok) {
            return JS_EXCEPTION;
          }
        }
        arg_bufs[i].data = slot_vec.empty() ? nullptr : reinterpret_cast<uint8_t *>(slot_vec.data());
        arg_bufs[i].byte_length = static_cast<uint32_t>(slot_vec.size() * sizeof(int32_t));
      }
    }
  }
  for (uint32_t i = n; i < param_count; ++i) {
    if (param_kinds[i] == TV_PARAM_OBJ_ID) {
      arg_i32[i] = kInvalidTvmObjHandle;
    }
  }

  if (g_vm == nullptr || g_vm->reload_epoch != start_epoch || func_id >= g_vm->tvm.functions.size()) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Bundle reloaded during TVM call");
  }

  JSValue this_copy = this_val;
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
  bridge.opaque_this = &this_copy;
  bridge.self_node_handle = kInvalidTvmObjHandle;
  if (self_id >= 0) {
    auto sit = g_vm->instances.find(self_id);
    if (sit != g_vm->instances.end() &&
        sit->second.created_epoch == start_epoch &&
        colocated_js_same_obj(sit->second.js_instance, this_val) &&
        static_cast<size_t>(self_id) < g_vm->fast_obj_fields_ptrs.size()) {
      bridge.fast_this_fields = g_vm->fast_obj_fields_ptrs[static_cast<size_t>(self_id)];
      bridge.fast_this_count = g_vm->fast_obj_counts[static_cast<size_t>(self_id)];
      bridge.self_node_handle = sit->second.node_handle;
    } else {
      return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale or mismatched @gdclass instance");
    }
  }
  bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
  bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
  bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
  if (g_vm->bound_godot_node_count > 0) {
    bridge.gd_pos3d_table = nullptr;
    bridge.gd_pos3d_cap = 0;
  } else {
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
  }
  bridge.get_this_f64 = &host_get_this_f64;
  bridge.set_this_f64 = &host_set_this_f64;
  bridge.get_this_i32 = &host_get_this_i32;
  bridge.set_this_i32 = &host_set_this_i32;
  bridge.gd_set_pos3d = &host_gd_set_pos3d;
  bridge.gd_get_pos3d = &host_gd_get_pos3d;
  bridge.gd_set_rot3d = &host_gd_set_rot3d;
  bridge.gd_get_rot3d = &host_gd_get_rot3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;
  attach_generic_godot_tvm_callbacks(bridge);

  TvCallResult res;
  const uint32_t exec_argc = n < param_count ? param_count : n;
  const bool exec_ok = g_vm->tvm.execute(func_id, arg_f64, arg_i32, arg_bufs, exec_argc, &bridge, res, 0);
  if (!exec_ok) {
    JB_P3_DIAG_INC(trampoline_traps);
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
#else
static JSValue qjs_tvm_trampoline_standalone(
    JSContext *ctx,
    JSValueConst this_val,
    int argc,
    JSValueConst *argv,
    int magic,
    JSValue *func_data) {
  uint32_t expected_epoch = 0u;
  if (func_data != nullptr) {
    (void)JS_ToUint32(ctx, &expected_epoch, func_data[0]);
  }
  if (g_vm == nullptr ||
      expected_epoch == 0u ||
      g_vm->reload_epoch != expected_epoch ||
      magic < 0 ||
      static_cast<size_t>(magic) >= g_vm->tvm.functions.size()) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale TVM function from previous bundle reload");
  }
  const uint32_t func_id = static_cast<uint32_t>(magic);
  const uint32_t start_epoch = g_vm->reload_epoch;
  JB_P3_DIAG_INC(trampoline_calls);
  JB_P3_DIAG_INC_FUNC(func_trampoline_counts, func_id);
  JB_P3_DIAG_SCOPE(LAYER_TRAMPOLINE);

  // Snapshot parameter metadata before argument coercion so reentrant reloads cannot dangle `TvFunction&`.
  const TvFunction &fn_snap = g_vm->tvm.functions[func_id];
  const uint32_t param_count = fn_snap.param_count < 16u ? fn_snap.param_count : 16u;
  uint8_t param_kinds[16]{};
  uint8_t param_modes[16]{};
  for (uint32_t i = 0; i < param_count; ++i) {
    param_kinds[i] = fn_snap.param_kinds[i];
    param_modes[i] = standalone_get_tvm_param_mode(g_vm, func_id, i);
  }

  double arg_f64[16]{};
  int32_t arg_i32[16]{};
  TvBufferView arg_bufs[16]{};
  std::vector<int32_t> obj_array_scratch[4];
  uint32_t obj_scratch_used = 0;
  const uint32_t n = static_cast<uint32_t>(argc < 16 ? (argc < 0 ? 0 : argc) : 16);

  for (uint32_t i = 0; i < n && i < param_count; ++i) {
    const uint8_t pkind = param_kinds[i];
    if (pkind == TV_PARAM_F64) {
      if (JS_ToFloat64(ctx, &arg_f64[i], argv[i]) != 0) return JS_EXCEPTION;
    } else if (pkind == TV_PARAM_I32) {
      if (JS_ToInt32(ctx, &arg_i32[i], argv[i]) != 0) return JS_EXCEPTION;
    } else if (pkind == TV_PARAM_BOOL) {
      const int bv = JS_ToBool(ctx, argv[i]);
      if (bv < 0) return JS_EXCEPTION;
      arg_i32[i] = bv > 0 ? 1 : 0;
    } else if (pkind == TV_PARAM_BUF_VIEW) {
      (void)extract_js_buffer_view(ctx, argv[i], arg_bufs[i]);
    } else if (pkind == TV_PARAM_OBJ_ID) {
      if (!extract_standalone_tvm_obj_arg(ctx, argv[i], param_modes[i], arg_i32[i])) {
        return JS_EXCEPTION;
      }
    } else if (pkind == TV_PARAM_OBJ_ARRAY) {
      // Only non-script-only object arrays may take zero-copy Int32Array handle buffers;
      // script-instance arrays MUST unpack live JS object identity element-by-element.
      const bool allow_raw_buf = (param_modes[i] != kStandaloneParamScriptBit);
      if (!(allow_raw_buf && extract_js_buffer_view(ctx, argv[i], arg_bufs[i])) &&
          JS_IsArray(argv[i]) &&
          obj_scratch_used < 4u) {
        int64_t alen = 0;
        if (JS_GetLength(ctx, argv[i], &alen) != 0) {
          return JS_EXCEPTION;
        }
        std::vector<int32_t> &slot_vec = obj_array_scratch[obj_scratch_used++];
        const size_t cap = alen > 0 ? static_cast<size_t>(alen) : 0u;
        slot_vec.resize(cap);
        for (size_t k = 0; k < cap; ++k) {
          JSValue elem = JS_GetPropertyUint32(ctx, argv[i], static_cast<uint32_t>(k));
          if (JS_IsException(elem)) {
            return JS_EXCEPTION;
          }
          const bool elem_ok = extract_standalone_tvm_obj_arg(ctx, elem, param_modes[i], slot_vec[k]);
          JS_FreeValue(ctx, elem);
          if (!elem_ok) {
            return JS_EXCEPTION;
          }
        }
        arg_bufs[i].data = slot_vec.empty() ? nullptr : reinterpret_cast<uint8_t *>(slot_vec.data());
        arg_bufs[i].byte_length = static_cast<uint32_t>(slot_vec.size() * sizeof(int32_t));
      }
    }
  }
  for (uint32_t i = n; i < param_count; ++i) {
    if (param_kinds[i] == TV_PARAM_OBJ_ID) {
      arg_i32[i] = kInvalidTvmObjHandle;
    }
  }

  bool this_has_inst_tag = false;
  int32_t self_id = -1;
  int32_t self_nh = kInvalidTvmObjHandle;
  if (!resolve_standalone_script_instance(ctx, this_val, this_has_inst_tag, self_id, self_nh)) {
    return JS_EXCEPTION;
  }
  if (this_has_inst_tag && self_id < 0) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale or mismatched @gdclass instance");
  }
  if (g_vm == nullptr || g_vm->reload_epoch != start_epoch || func_id >= g_vm->tvm.functions.size()) {
    return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Bundle reloaded during TVM call");
  }

  JSValue this_copy = this_val;
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
  bridge.opaque_this = &this_copy;
  bridge.self_node_handle = kInvalidTvmObjHandle;
  if (self_id >= 0 && static_cast<size_t>(self_id) < g_vm->fast_obj_fields_ptrs.size()) {
    auto sit = g_vm->instances.find(self_id);
    if (sit != g_vm->instances.end() && standalone_js_same_obj(sit->second.js_instance, this_val)) {
      bridge.fast_this_fields = g_vm->fast_obj_fields_ptrs[static_cast<size_t>(self_id)];
      bridge.fast_this_count = g_vm->fast_obj_counts[static_cast<size_t>(self_id)];
      bridge.self_node_handle = sit->second.node_handle;
    } else {
      return JS_ThrowTypeError(ctx, "JSB_OBJECT_DISPOSED: Stale or mismatched @gdclass instance");
    }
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
  bridge.gd_set_rot3d = &host_gd_set_rot3d;
  bridge.gd_get_rot3d = &host_gd_get_rot3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;
  attach_generic_godot_tvm_callbacks(bridge);

  TvCallResult res;
  const uint32_t exec_argc = n < param_count ? param_count : n;
  const bool exec_ok = g_vm->tvm.execute(func_id, arg_f64, arg_i32, arg_bufs, exec_argc, &bridge, res, 0);
  if (!exec_ok) {
    JB_P3_DIAG_INC(trampoline_traps);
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
#endif

struct ScopedJsPropDesc {
  JSContext *ctx = nullptr;
  JSPropertyDescriptor desc{};
  bool valid = false;

  ScopedJsPropDesc(JSContext *c) noexcept : ctx(c) {
    desc.value = JS_UNDEFINED;
    desc.getter = JS_UNDEFINED;
    desc.setter = JS_UNDEFINED;
    desc.flags = 0;
  }
  ~ScopedJsPropDesc() noexcept {
    reset();
  }
  void reset() noexcept {
    if (valid && ctx != nullptr) {
      JS_FreeValue(ctx, desc.value);
      JS_FreeValue(ctx, desc.getter);
      JS_FreeValue(ctx, desc.setter);
    }
    desc.value = JS_UNDEFINED;
    desc.getter = JS_UNDEFINED;
    desc.setter = JS_UNDEFINED;
    desc.flags = 0;
    valid = false;
  }
  int query(JSValueConst obj, JSAtom atom) noexcept {
    reset();
    const int r = JS_GetOwnProperty(ctx, &desc, obj, atom);
    if (r > 0) valid = true;
    return r;
  }
};

static inline bool js_same_obj(JSValueConst a, JSValueConst b) noexcept {
  return JS_IsObject(a) && JS_IsObject(b) && JS_VALUE_GET_PTR(a) == JS_VALUE_GET_PTR(b);
}

static void clear_pending_js_exception(JSContext *ctx) noexcept {
  if (ctx == nullptr) return;
  JSValue ex = JS_GetException(ctx);
  JS_FreeValue(ctx, ex);
}

static void free_guarded_tvm_entry(JSContext *ctx, GuardedTvmEntry &e) noexcept {
  if (ctx != nullptr) {
    JS_FreeValue(ctx, e.fallback_fn);
    JS_FreeValue(ctx, e.guarded_fn);
    JS_FreeValue(ctx, e.expected_proto);
    if (e.method_atom != JS_ATOM_NULL) JS_FreeAtom(ctx, e.method_atom);
    JS_FreeValue(ctx, e.behaviour_proto);
    JS_FreeValue(ctx, e.expected_owner_getter);
    JS_FreeValue(ctx, e.expected_get_native_node);
    for (auto &gc : e.godot_method_checks) {
      JS_FreeValue(ctx, gc.declaring_proto);
      if (gc.method_atom != JS_ATOM_NULL) JS_FreeAtom(ctx, gc.method_atom);
      JS_FreeValue(ctx, gc.expected_fn);
      JS_FreeValue(ctx, gc.expected_getter);
      JS_FreeValue(ctx, gc.expected_setter);
    }
    for (auto &hc : e.helper_checks) {
      if (hc.helper_atom != JS_ATOM_NULL) JS_FreeAtom(ctx, hc.helper_atom);
      JS_FreeValue(ctx, hc.expected_fn);
    }
  }
  e.fallback_fn = JS_UNDEFINED;
  e.guarded_fn = JS_UNDEFINED;
  e.expected_proto = JS_UNDEFINED;
  e.method_atom = JS_ATOM_NULL;
  e.behaviour_proto = JS_UNDEFINED;
  e.expected_owner_getter = JS_UNDEFINED;
  e.expected_get_native_node = JS_UNDEFINED;
  e.godot_method_checks.clear();
  e.helper_checks.clear();
  e.array_bounds.clear();
}

static void free_guarded_tvm_entries(DualHotUpdateState *st) {
  if (st == nullptr) return;
  if (st->ctx != nullptr) {
    JSContext *ctx = st->ctx;
    for (auto &e : st->guarded_tvm_entries) {
      free_guarded_tvm_entry(ctx, e);
    }
  }
  st->guarded_tvm_entries.clear();
  st->guarded_update_by_ctor_ptr.clear();
  st->guarded_physics_by_ctor_ptr.clear();
  st->guarded_tvm_func_ids.clear();
  st->reload_epoch += 1u;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st->reload_epoch == 0u) st->reload_epoch = 1u;
#endif
}

static void free_trusted_sdk_bundle_tier(DualHotUpdateState *st, bool clear_non_vendor, bool clear_vendor) {
  if (st == nullptr) return;
  JSContext *ctx = st->ctx;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;
  auto match_tier = [&](bool from_vendor) -> bool {
    return from_vendor ? clear_vendor : clear_non_vendor;
  };
  if (sdk.behaviour_captured && match_tier(sdk.behaviour_from_vendor)) {
    if (ctx != nullptr) {
      JS_FreeValue(ctx, sdk.behaviour_proto);
      JS_FreeValue(ctx, sdk.expected_owner_getter);
      JS_FreeValue(ctx, sdk.expected_get_native_node);
      JS_FreeValue(ctx, sdk.godot_object_ref_ctor);
    }
    sdk.behaviour_proto = JS_UNDEFINED;
    sdk.expected_owner_getter = JS_UNDEFINED;
    sdk.expected_get_native_node = JS_UNDEFINED;
    sdk.godot_object_ref_ctor = JS_UNDEFINED;
    sdk.behaviour_captured = false;
    sdk.behaviour_from_vendor = false;
  }
  if (sdk.generated_captured && match_tier(sdk.generated_from_vendor)) {
    if (ctx != nullptr) {
      for (auto &kv : sdk.members) {
        JS_FreeValue(ctx, kv.second.declaring_proto);
        if (kv.second.member_atom != JS_ATOM_NULL) JS_FreeAtom(ctx, kv.second.member_atom);
        JS_FreeValue(ctx, kv.second.expected_fn);
        JS_FreeValue(ctx, kv.second.expected_getter);
        JS_FreeValue(ctx, kv.second.expected_setter);
      }
    }
    sdk.members.clear();
    sdk.generated_captured = false;
    sdk.generated_from_vendor = false;
  }
  if (sdk.index_captured && match_tier(sdk.index_from_vendor)) {
    if (ctx != nullptr) {
      JS_FreeValue(ctx, sdk.index_exports);
    }
    sdk.index_exports = JS_UNDEFINED;
    sdk.index_captured = false;
    sdk.index_from_vendor = false;
  }
  if (sdk.godot_entry_captured && match_tier(sdk.godot_entry_from_vendor)) {
    if (ctx != nullptr) {
      JS_FreeValue(ctx, sdk.godot_exports);
    }
    sdk.godot_exports = JS_UNDEFINED;
    sdk.godot_entry_captured = false;
    sdk.godot_entry_from_vendor = false;
  }
}

static void free_trusted_sdk_context_tier(DualHotUpdateState *st) {
  if (st == nullptr) return;
  free_trusted_sdk_bundle_tier(st, true, true);
  JSContext *ctx = st->ctx;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;
  if (ctx != nullptr) {
    JS_FreeValue(ctx, sdk.typed_api_exports);
    JS_FreeValue(ctx, sdk.vector2_ctor);
    JS_FreeValue(ctx, sdk.vector2_proto);
    JS_FreeValue(ctx, sdk.typed_godot_object_proto);
    JS_FreeValue(ctx, sdk.expected_get_direct_native_object);
    JS_FreeValue(ctx, sdk.expected_call_direct_typed_method);
    JS_FreeValue(ctx, sdk.expected_get_direct_typed_property);
    JS_FreeValue(ctx, sdk.expected_get_typed_property);
    JS_FreeValue(ctx, sdk.expected_set_typed_property);
    JS_FreeValue(ctx, sdk.native_object_proto);
    JS_FreeValue(ctx, sdk.expected_native_object_getter);
    JS_FreeValue(ctx, sdk.expected_call_by_id);
    JS_FreeValue(ctx, sdk.expected_native_get_property);
    JS_FreeValue(ctx, sdk.expected_native_set_property);
    JS_FreeValue(ctx, sdk.js_array_proto);
    JS_FreeValue(ctx, sdk.js_array_proto_map);
    JS_FreeValue(ctx, sdk.js_function_proto);
    JS_FreeValue(ctx, sdk.js_function_proto_has_instance);
  }
  sdk.typed_api_captured = false;
  sdk.typed_api_exports = JS_UNDEFINED;
  sdk.vector2_ctor = JS_UNDEFINED;
  sdk.vector2_proto = JS_UNDEFINED;
  sdk.typed_godot_object_proto = JS_UNDEFINED;
  sdk.expected_get_direct_native_object = JS_UNDEFINED;
  sdk.expected_call_direct_typed_method = JS_UNDEFINED;
  sdk.expected_get_direct_typed_property = JS_UNDEFINED;
  sdk.expected_get_typed_property = JS_UNDEFINED;
  sdk.expected_set_typed_property = JS_UNDEFINED;
  sdk.native_proto_captured = false;
  sdk.native_object_proto = JS_UNDEFINED;
  sdk.expected_native_object_getter = JS_UNDEFINED;
  sdk.expected_call_by_id = JS_UNDEFINED;
  sdk.expected_native_get_property = JS_UNDEFINED;
  sdk.expected_native_set_property = JS_UNDEFINED;
  sdk.js_array_proto = JS_UNDEFINED;
  sdk.js_array_proto_map = JS_UNDEFINED;
  sdk.js_function_proto = JS_UNDEFINED;
  sdk.js_function_proto_has_instance = JS_UNDEFINED;
}

static void capture_js_intrinsics_snapshot(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr) return;
  JSContext *ctx = st->ctx;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;
  JSValue global = JS_GetGlobalObject(ctx);
  JSAtom atom_array = JS_NewAtom(ctx, "Array");
  JSAtom atom_function = JS_NewAtom(ctx, "Function");
  ScopedJsPropDesc arr_ctor(ctx);
  if (arr_ctor.query(global, atom_array) > 0 && (arr_ctor.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, arr_ctor.desc.value)) {
    ScopedJsPropDesc ap(ctx);
    if (ap.query(arr_ctor.desc.value, st->atom_prototype) > 0 && (ap.desc.flags & JS_PROP_GETSET) == 0 && JS_IsObject(ap.desc.value)) {
      ScopedJsPropDesc md(ctx);
      if (md.query(ap.desc.value, st->atom_map) > 0 && (md.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, md.desc.value)) {
        JS_FreeValue(ctx, sdk.js_array_proto);
        JS_FreeValue(ctx, sdk.js_array_proto_map);
        sdk.js_array_proto = JS_DupValue(ctx, ap.desc.value);
        sdk.js_array_proto_map = JS_DupValue(ctx, md.desc.value);
      }
    }
  }
  ScopedJsPropDesc fn_ctor(ctx);
  if (fn_ctor.query(global, atom_function) > 0 && (fn_ctor.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, fn_ctor.desc.value)) {
    ScopedJsPropDesc fp(ctx);
    if (fp.query(fn_ctor.desc.value, st->atom_prototype) > 0 && (fp.desc.flags & JS_PROP_GETSET) == 0 && JS_IsObject(fp.desc.value)) {
      if (st->atom_has_instance != JS_ATOM_NULL) {
        ScopedJsPropDesc hd(ctx);
        if (hd.query(fp.desc.value, st->atom_has_instance) > 0 && (hd.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, hd.desc.value)) {
          JS_FreeValue(ctx, sdk.js_function_proto);
          JS_FreeValue(ctx, sdk.js_function_proto_has_instance);
          sdk.js_function_proto = JS_DupValue(ctx, fp.desc.value);
          sdk.js_function_proto_has_instance = JS_DupValue(ctx, hd.desc.value);
        }
      }
    }
  }
  JS_FreeAtom(ctx, atom_array);
  JS_FreeAtom(ctx, atom_function);
  JS_FreeValue(ctx, global);
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
void capture_trusted_native_object_proto(DualHotUpdateState *st) {
  if (st == nullptr || st->ctx == nullptr || st->trusted_sdk.native_proto_captured) return;
  JSContext *ctx = st->ctx;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;
  JSValue global = JS_GetGlobalObject(ctx);
  JSAtom atom_ns = JS_NewAtom(ctx, "__godottsxTypedGodot");
  ScopedJsPropDesc ns_desc(ctx);
  if (ns_desc.query(global, atom_ns) > 0 &&
      (ns_desc.desc.flags & JS_PROP_GETSET) == 0 &&
      JS_IsObject(ns_desc.desc.value) &&
      !JS_IsProxy(ns_desc.desc.value)) {
    JSValue proto = JS_GetPrototype(ctx, ns_desc.desc.value);
    if (!JS_IsException(proto) && JS_IsObject(proto) && !JS_IsProxy(proto)) {
      ScopedJsPropDesc no_desc(ctx);
      ScopedJsPropDesc cbi_desc(ctx);
      ScopedJsPropDesc gp_desc(ctx);
      ScopedJsPropDesc sp_desc(ctx);
      if (no_desc.query(proto, st->atom_native_object) > 0 &&
          (no_desc.desc.flags & JS_PROP_GETSET) != 0 &&
          JS_IsFunction(ctx, no_desc.desc.getter) &&
          cbi_desc.query(proto, st->atom_call_by_id) > 0 &&
          (cbi_desc.desc.flags & JS_PROP_GETSET) == 0 &&
          JS_IsFunction(ctx, cbi_desc.desc.value) &&
          gp_desc.query(proto, st->atom_get_property) > 0 &&
          (gp_desc.desc.flags & JS_PROP_GETSET) == 0 &&
          JS_IsFunction(ctx, gp_desc.desc.value) &&
          sp_desc.query(proto, st->atom_set_property) > 0 &&
          (sp_desc.desc.flags & JS_PROP_GETSET) == 0 &&
          JS_IsFunction(ctx, sp_desc.desc.value)) {
        sdk.native_object_proto = JS_DupValue(ctx, proto);
        sdk.expected_native_object_getter = JS_DupValue(ctx, no_desc.desc.getter);
        sdk.expected_call_by_id = JS_DupValue(ctx, cbi_desc.desc.value);
        sdk.expected_native_get_property = JS_DupValue(ctx, gp_desc.desc.value);
        sdk.expected_native_set_property = JS_DupValue(ctx, sp_desc.desc.value);
        sdk.native_proto_captured = true;
      }
    } else if (JS_IsException(proto)) {
      clear_pending_js_exception(ctx);
    }
    JS_FreeValue(ctx, proto);
  }
  JS_FreeAtom(ctx, atom_ns);
  JS_FreeValue(ctx, global);
}
#endif

static void capture_trusted_sdk_typed_api(JSContext *ctx, DualHotUpdateState *st, JSValueConst final_exports) {
  if (ctx == nullptr || st == nullptr || st->trusted_sdk.typed_api_captured) return;
  if (!JS_IsObject(final_exports) || JS_IsProxy(final_exports)) return;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;

  JSAtom atom_tgo = JS_NewAtom(ctx, "TypedGodotObject");
  ScopedJsPropDesc v2_desc(ctx);
  ScopedJsPropDesc tgo_desc(ctx);
  const bool have_v2 = v2_desc.query(final_exports, st->atom_vector2) > 0 &&
      (v2_desc.desc.flags & JS_PROP_GETSET) == 0 &&
      JS_IsFunction(ctx, v2_desc.desc.value);
  const bool have_tgo = tgo_desc.query(final_exports, atom_tgo) > 0 &&
      (tgo_desc.desc.flags & JS_PROP_GETSET) == 0 &&
      JS_IsFunction(ctx, tgo_desc.desc.value);
  JS_FreeAtom(ctx, atom_tgo);
  if (!have_v2 || !have_tgo) return;

  ScopedJsPropDesc v2p_desc(ctx);
  ScopedJsPropDesc tgop_desc(ctx);
  if (v2p_desc.query(v2_desc.desc.value, st->atom_prototype) <= 0 ||
      (v2p_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !JS_IsObject(v2p_desc.desc.value) ||
      JS_IsProxy(v2p_desc.desc.value) ||
      tgop_desc.query(tgo_desc.desc.value, st->atom_prototype) <= 0 ||
      (tgop_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !JS_IsObject(tgop_desc.desc.value) ||
      JS_IsProxy(tgop_desc.desc.value)) {
    return;
  }

  ScopedJsPropDesc gdno_desc(ctx);
  ScopedJsPropDesc cdtm_desc(ctx);
  ScopedJsPropDesc gdtp_desc(ctx);
  ScopedJsPropDesc gtp_desc(ctx);
  ScopedJsPropDesc stp_desc(ctx);
  if (gdno_desc.query(tgop_desc.desc.value, st->atom_get_direct_native_object) <= 0 ||
      (gdno_desc.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsFunction(ctx, gdno_desc.desc.value) ||
      cdtm_desc.query(tgop_desc.desc.value, st->atom_call_direct_typed_method) <= 0 ||
      (cdtm_desc.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsFunction(ctx, cdtm_desc.desc.value) ||
      gdtp_desc.query(tgop_desc.desc.value, st->atom_get_direct_typed_property) <= 0 ||
      (gdtp_desc.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsFunction(ctx, gdtp_desc.desc.value) ||
      gtp_desc.query(tgop_desc.desc.value, st->atom_get_typed_property) <= 0 ||
      (gtp_desc.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsFunction(ctx, gtp_desc.desc.value) ||
      stp_desc.query(tgop_desc.desc.value, st->atom_set_typed_property) <= 0 ||
      (stp_desc.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsFunction(ctx, stp_desc.desc.value)) {
    return;
  }

  sdk.typed_api_exports = JS_DupValue(ctx, final_exports);
  sdk.vector2_ctor = JS_DupValue(ctx, v2_desc.desc.value);
  sdk.vector2_proto = JS_DupValue(ctx, v2p_desc.desc.value);
  sdk.typed_godot_object_proto = JS_DupValue(ctx, tgop_desc.desc.value);
  sdk.expected_get_direct_native_object = JS_DupValue(ctx, gdno_desc.desc.value);
  sdk.expected_call_direct_typed_method = JS_DupValue(ctx, cdtm_desc.desc.value);
  sdk.expected_get_direct_typed_property = JS_DupValue(ctx, gdtp_desc.desc.value);
  sdk.expected_get_typed_property = JS_DupValue(ctx, gtp_desc.desc.value);
  sdk.expected_set_typed_property = JS_DupValue(ctx, stp_desc.desc.value);
  sdk.typed_api_captured = true;
}

static void capture_trusted_sdk_behaviour(JSContext *ctx, DualHotUpdateState *st, JSValueConst final_exports, bool is_vendor) {
  if (ctx == nullptr || st == nullptr || st->trusted_sdk.behaviour_captured) return;
  if (!JS_IsObject(final_exports) || JS_IsProxy(final_exports)) return;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;

  JSAtom atom_gb = JS_NewAtom(ctx, "GodotBehaviour");
  JSAtom atom_gor = JS_NewAtom(ctx, "GodotObjectRef");
  ScopedJsPropDesc gb_desc(ctx);
  ScopedJsPropDesc gor_desc(ctx);
  const bool have_gb = gb_desc.query(final_exports, atom_gb) > 0 &&
      (gb_desc.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, gb_desc.desc.value);
  const bool have_gor = gor_desc.query(final_exports, atom_gor) > 0 &&
      (gor_desc.desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, gor_desc.desc.value);
  JS_FreeAtom(ctx, atom_gb);
  JS_FreeAtom(ctx, atom_gor);
  if (!have_gb) return;

  ScopedJsPropDesc gbp_desc(ctx);
  if (gbp_desc.query(gb_desc.desc.value, st->atom_prototype) <= 0 ||
      (gbp_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !JS_IsObject(gbp_desc.desc.value) ||
      JS_IsProxy(gbp_desc.desc.value)) {
    return;
  }
  ScopedJsPropDesc odesc(ctx);
  ScopedJsPropDesc gdesc(ctx);
  if (odesc.query(gbp_desc.desc.value, st->atom_owner) <= 0 ||
      (odesc.desc.flags & JS_PROP_GETSET) == 0 ||
      !JS_IsFunction(ctx, odesc.desc.getter) ||
      gdesc.query(gbp_desc.desc.value, st->atom_get_native_node) <= 0 ||
      (gdesc.desc.flags & JS_PROP_GETSET) != 0 ||
      !JS_IsFunction(ctx, gdesc.desc.value)) {
    return;
  }

  sdk.behaviour_proto = JS_DupValue(ctx, gbp_desc.desc.value);
  sdk.expected_owner_getter = JS_DupValue(ctx, odesc.desc.getter);
  sdk.expected_get_native_node = JS_DupValue(ctx, gdesc.desc.value);
  sdk.godot_object_ref_ctor = have_gor ? JS_DupValue(ctx, gor_desc.desc.value) : JS_UNDEFINED;
  sdk.behaviour_from_vendor = is_vendor;
  sdk.behaviour_captured = true;
}

static void capture_trusted_sdk_generated(JSContext *ctx, DualHotUpdateState *st, JSValueConst final_exports, bool is_vendor) {
  if (ctx == nullptr || st == nullptr || st->trusted_sdk.generated_captured) return;
  if (!JS_IsObject(final_exports) || JS_IsProxy(final_exports)) return;
  TrustedSdkSnapshot &sdk = st->trusted_sdk;

  JSPropertyEnum *cls_tab = nullptr;
  uint32_t cls_len = 0;
  if (JS_GetOwnPropertyNames(ctx, &cls_tab, &cls_len, final_exports, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) != 0) {
    clear_pending_js_exception(ctx);
    return;
  }

  for (uint32_t i = 0; i < cls_len; ++i) {
    ScopedJsPropDesc cdesc(ctx);
    if (cdesc.query(final_exports, cls_tab[i].atom) <= 0 ||
        (cdesc.desc.flags & JS_PROP_GETSET) != 0 ||
        !JS_IsFunction(ctx, cdesc.desc.value)) {
      continue;
    }
    ScopedJsPropDesc pdesc(ctx);
    if (pdesc.query(cdesc.desc.value, st->atom_prototype) <= 0 ||
        (pdesc.desc.flags & JS_PROP_GETSET) != 0 ||
        !JS_IsObject(pdesc.desc.value) ||
        JS_IsProxy(pdesc.desc.value)) {
      continue;
    }
    const char *cname_c = JS_AtomToCString(ctx, cls_tab[i].atom);
    if (cname_c == nullptr) continue;
    std::string cname(cname_c);
    JS_FreeCString(ctx, cname_c);

    JSPropertyEnum *mtab = nullptr;
    uint32_t mlen = 0;
    if (JS_GetOwnPropertyNames(ctx, &mtab, &mlen, pdesc.desc.value, JS_GPN_STRING_MASK) != 0) {
      clear_pending_js_exception(ctx);
      continue;
    }
    for (uint32_t j = 0; j < mlen; ++j) {
      ScopedJsPropDesc mdesc(ctx);
      if (mdesc.query(pdesc.desc.value, mtab[j].atom) <= 0) continue;
      const bool is_getset = (mdesc.desc.flags & JS_PROP_GETSET) != 0;
      if (!is_getset && !JS_IsFunction(ctx, mdesc.desc.value)) continue;
      if (is_getset && !JS_IsFunction(ctx, mdesc.desc.getter) && !JS_IsFunction(ctx, mdesc.desc.setter)) continue;
      const char *mname_c = JS_AtomToCString(ctx, mtab[j].atom);
      if (mname_c == nullptr) continue;
      std::string key = cname + "." + mname_c;
      JS_FreeCString(ctx, mname_c);
      if (sdk.members.find(key) != sdk.members.end()) continue;

      TrustedSdkMemberRecord rec;
      rec.declaring_proto = JS_DupValue(ctx, pdesc.desc.value);
      rec.member_atom = JS_DupAtom(ctx, mtab[j].atom);
      rec.is_accessor = is_getset;
      if (is_getset) {
        rec.expected_getter = JS_IsFunction(ctx, mdesc.desc.getter) ? JS_DupValue(ctx, mdesc.desc.getter) : JS_UNDEFINED;
        rec.expected_setter = JS_IsFunction(ctx, mdesc.desc.setter) ? JS_DupValue(ctx, mdesc.desc.setter) : JS_UNDEFINED;
      } else {
        rec.expected_fn = JS_DupValue(ctx, mdesc.desc.value);
      }
      sdk.members.emplace(std::move(key), std::move(rec));
    }
    JS_FreePropertyEnum(ctx, mtab, mlen);
  }
  JS_FreePropertyEnum(ctx, cls_tab, cls_len);
  sdk.generated_from_vendor = is_vendor;
  sdk.generated_captured = true;
}

static void capture_trusted_sdk_index(JSContext *ctx, DualHotUpdateState *st, JSValueConst final_exports, bool is_vendor) {
  if (ctx == nullptr || st == nullptr || st->trusted_sdk.index_captured) return;
  if (!JS_IsObject(final_exports) || JS_IsProxy(final_exports)) return;
  st->trusted_sdk.index_exports = JS_DupValue(ctx, final_exports);
  st->trusted_sdk.index_from_vendor = is_vendor;
  st->trusted_sdk.index_captured = true;
}

static void capture_trusted_sdk_godot_entry(JSContext *ctx, DualHotUpdateState *st, JSValueConst final_exports, bool is_vendor) {
  if (ctx == nullptr || st == nullptr || st->trusted_sdk.godot_entry_captured) return;
  if (!JS_IsObject(final_exports) || JS_IsProxy(final_exports)) return;
  st->trusted_sdk.godot_exports = JS_DupValue(ctx, final_exports);
  st->trusted_sdk.godot_entry_from_vendor = is_vendor;
  st->trusted_sdk.godot_entry_captured = true;
}

static bool has_own_prop_none(JSContext *ctx, JSValueConst obj, JSAtom atom) noexcept {
  ScopedJsPropDesc d(ctx);
  const int r = d.query(obj, atom);
  if (r < 0) {
    clear_pending_js_exception(ctx);
    return false;
  }
  return r == 0;
}

static bool has_own_data_same_obj(JSContext *ctx, JSValueConst obj, JSAtom atom, JSValueConst expected) noexcept {
  ScopedJsPropDesc d(ctx);
  const int r = d.query(obj, atom);
  if (r <= 0) {
    if (r < 0) clear_pending_js_exception(ctx);
    return false;
  }
  if ((d.desc.flags & JS_PROP_GETSET) != 0) return false;
  return js_same_obj(d.desc.value, expected);
}

static bool verify_trusted_sdk_call_chain(
    JSContext *ctx,
    DualHotUpdateState *st,
    uint8_t vec2_check_flags,
    bool check_behaviour_ref,
    bool check_prop_get,
    bool check_prop_set) {
  if (st == nullptr) return false;
  const TrustedSdkSnapshot &sdk = st->trusted_sdk;

  if (JS_IsObject(sdk.js_array_proto) && JS_IsFunction(ctx, sdk.js_array_proto_map)) {
    if (!has_own_data_same_obj(ctx, sdk.js_array_proto, st->atom_map, sdk.js_array_proto_map)) {
      return false;
    }
  }
  if (check_behaviour_ref) {
    if (st->atom_has_instance != JS_ATOM_NULL &&
        JS_IsObject(sdk.js_function_proto) &&
        JS_IsFunction(ctx, sdk.js_function_proto_has_instance)) {
      if (!has_own_data_same_obj(ctx, sdk.js_function_proto, st->atom_has_instance, sdk.js_function_proto_has_instance)) {
        return false;
      }
      if (JS_IsObject(sdk.godot_object_ref_ctor) &&
          !has_own_prop_none(ctx, sdk.godot_object_ref_ctor, st->atom_has_instance)) {
        return false;
      }
    }
  }
  if (vec2_check_flags != 0u) {
    if (!sdk.typed_api_captured) return false;
    if (!has_own_data_same_obj(ctx, sdk.typed_api_exports, st->atom_vector2, sdk.vector2_ctor)) {
      return false;
    }
    if (!has_own_prop_none(ctx, sdk.vector2_proto, st->atom_x) ||
        !has_own_prop_none(ctx, sdk.vector2_proto, st->atom_y)) {
      return false;
    }
    if ((vec2_check_flags & 1u) != 0u) {
      if (!sdk.index_captured || !has_own_data_same_obj(ctx, sdk.index_exports, st->atom_vector2, sdk.vector2_ctor)) {
        return false;
      }
      if (sdk.godot_entry_captured &&
          !has_own_data_same_obj(ctx, sdk.godot_exports, st->atom_vector2, sdk.vector2_ctor)) {
        return false;
      }
    }
    if ((vec2_check_flags & 2u) != 0u) {
      JSValue global = JS_GetGlobalObject(ctx);
      const bool ok_global_v2 = has_own_data_same_obj(ctx, global, st->atom_vector2, sdk.vector2_ctor);
      JS_FreeValue(ctx, global);
      if (!ok_global_v2) return false;
    }
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st->typed_bindings_installed) {
    if (!sdk.typed_api_captured || !sdk.native_proto_captured) return false;
    if (JS_IsProxy(sdk.typed_godot_object_proto) || JS_IsProxy(sdk.native_object_proto)) return false;
    if (!has_own_data_same_obj(ctx, sdk.typed_godot_object_proto, st->atom_get_direct_native_object, sdk.expected_get_direct_native_object) ||
        !has_own_data_same_obj(ctx, sdk.typed_godot_object_proto, st->atom_call_direct_typed_method, sdk.expected_call_direct_typed_method)) {
      return false;
    }
    if (check_prop_get &&
        (!has_own_data_same_obj(ctx, sdk.typed_godot_object_proto, st->atom_get_direct_typed_property, sdk.expected_get_direct_typed_property) ||
         !has_own_data_same_obj(ctx, sdk.typed_godot_object_proto, st->atom_get_typed_property, sdk.expected_get_typed_property) ||
         !has_own_prop_none(ctx, sdk.vector2_proto, st->atom_x) ||
         !has_own_prop_none(ctx, sdk.vector2_proto, st->atom_y))) {
      return false;
    }
    if (check_prop_set &&
        !has_own_data_same_obj(ctx, sdk.typed_godot_object_proto, st->atom_set_typed_property, sdk.expected_set_typed_property)) {
      return false;
    }
    if (!has_own_prop_none(ctx, sdk.typed_godot_object_proto, st->atom_native_object) ||
        !has_own_prop_none(ctx, sdk.typed_godot_object_proto, st->atom_call_by_id)) {
      return false;
    }
    JSValue tgo_parent = JS_GetPrototype(ctx, sdk.typed_godot_object_proto);
    if (JS_IsException(tgo_parent)) {
      clear_pending_js_exception(ctx);
      return false;
    }
    const bool linked_native = js_same_obj(tgo_parent, sdk.native_object_proto);
    JS_FreeValue(ctx, tgo_parent);
    if (!linked_native) return false;

    ScopedJsPropDesc no_desc(ctx);
    if (no_desc.query(sdk.native_object_proto, st->atom_native_object) <= 0 ||
        (no_desc.desc.flags & JS_PROP_GETSET) == 0 ||
        !js_same_obj(no_desc.desc.getter, sdk.expected_native_object_getter)) {
      return false;
    }
    if (!has_own_data_same_obj(ctx, sdk.native_object_proto, st->atom_call_by_id, sdk.expected_call_by_id)) {
      return false;
    }
    if (check_prop_get &&
        !has_own_data_same_obj(ctx, sdk.native_object_proto, st->atom_get_property, sdk.expected_native_get_property)) {
      return false;
    }
    if (check_prop_set &&
        !has_own_data_same_obj(ctx, sdk.native_object_proto, st->atom_set_property, sdk.expected_native_set_property)) {
      return false;
    }
  }
#else
  (void)check_prop_get;
  (void)check_prop_set;
#endif
  return true;
}

static bool has_no_shadowed_typed_dispatch_props(
    JSContext *ctx,
    DualHotUpdateState *st,
    JSValueConst obj,
    bool check_accessor_props) noexcept {
  if (!has_own_prop_none(ctx, obj, st->atom_get_direct_native_object) ||
      !has_own_prop_none(ctx, obj, st->atom_call_direct_typed_method) ||
      !has_own_prop_none(ctx, obj, st->atom_native_object) ||
      !has_own_prop_none(ctx, obj, st->atom_call_by_id)) {
    return false;
  }
  if (check_accessor_props) {
    if (!has_own_prop_none(ctx, obj, st->atom_get_direct_typed_property) ||
        !has_own_prop_none(ctx, obj, st->atom_get_typed_property) ||
        !has_own_prop_none(ctx, obj, st->atom_set_typed_property) ||
        !has_own_prop_none(ctx, obj, st->atom_get_property) ||
        !has_own_prop_none(ctx, obj, st->atom_set_property)) {
      return false;
    }
  }
  return true;
}

static bool check_godot_proto_unmodified(
    JSContext *ctx,
    DualHotUpdateState *st,
    const GuardedGodotMethodCheck &chk) {
  if (st == nullptr || chk.method_atom == JS_ATOM_NULL) return false;
  if (!JS_IsObject(chk.declaring_proto) || JS_IsProxy(chk.declaring_proto)) return false;
  ScopedJsPropDesc pdesc(ctx);
  const int pr = pdesc.query(chk.declaring_proto, chk.method_atom);
  if (pr <= 0) {
    if (pr < 0) clear_pending_js_exception(ctx);
    return false;
  }
  if (chk.is_accessor) {
    if ((pdesc.desc.flags & JS_PROP_GETSET) == 0) return false;
    bool accessor_ok = true;
    if (JS_IsFunction(ctx, chk.expected_getter) && !js_same_obj(pdesc.desc.getter, chk.expected_getter)) {
      accessor_ok = false;
    }
    if (accessor_ok && chk.require_setter &&
        (!JS_IsFunction(ctx, chk.expected_setter) || !js_same_obj(pdesc.desc.setter, chk.expected_setter))) {
      accessor_ok = false;
    }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (!accessor_ok && st->typed_bindings_installed && !chk.member_name.empty()) {
      accessor_ok = godot::quickjs_is_trusted_fast_prop_accessor(
          ctx,
          chk.declaring_proto,
          chk.member_name.c_str(),
          pdesc.desc.getter,
          pdesc.desc.setter,
          chk.expected_getter,
          chk.expected_setter,
          chk.require_setter);
    }
#endif
    if (!accessor_ok) return false;
  } else {
    if ((pdesc.desc.flags & JS_PROP_GETSET) != 0) return false;
    if (!js_same_obj(pdesc.desc.value, chk.expected_fn)) return false;
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (st->typed_bindings_installed) {
    if (!st->trusted_sdk.typed_api_captured) return false;
    JSValue cur = JS_DupValue(ctx, chk.declaring_proto);
    bool reached_tgo = false;
    for (int hop = 0; hop < 16; ++hop) {
      if (!JS_IsObject(cur) || JS_IsProxy(cur)) {
        JS_FreeValue(ctx, cur);
        return false;
      }
      if (js_same_obj(cur, st->trusted_sdk.typed_godot_object_proto)) {
        reached_tgo = true;
        JS_FreeValue(ctx, cur);
        break;
      }
      if (!has_no_shadowed_typed_dispatch_props(ctx, st, cur, chk.is_accessor)) {
        JS_FreeValue(ctx, cur);
        return false;
      }
      JSValue next = JS_GetPrototype(ctx, cur);
      JS_FreeValue(ctx, cur);
      if (JS_IsException(next)) {
        clear_pending_js_exception(ctx);
        return false;
      }
      cur = next;
    }
    if (!reached_tgo) return false;
  }
#endif
  return true;
}

static bool check_godot_receiver_unmodified(
    JSContext *ctx,
    DualHotUpdateState *st,
    JSValueConst recv_val,
    const GuardedGodotMethodCheck &chk) {
  if (st == nullptr || chk.method_atom == JS_ATOM_NULL) return false;
  if (!JS_IsObject(recv_val) || JS_IsProxy(recv_val)) return false;
#if !defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  // Standalone non-Godot VM: allow plain `{ __nodeHandle }` mock receivers while still
  // checking declaring prototype integrity against TrustedSdkSnapshot and rejecting own overrides/getters.
  if (!check_godot_proto_unmodified(ctx, st, chk)) return false;
  return has_own_prop_none(ctx, recv_val, chk.method_atom);
#else
  if (!JS_IsObject(chk.declaring_proto) || JS_IsProxy(chk.declaring_proto)) return false;
  JSValue cur = JS_DupValue(ctx, recv_val);
  for (int hop = 0; hop < 16; ++hop) {
    if (!JS_IsObject(cur) || JS_IsProxy(cur)) {
      JS_FreeValue(ctx, cur);
      return false;
    }
    if (js_same_obj(cur, chk.declaring_proto)) {
      JS_FreeValue(ctx, cur);
      return true;
    }
    if (!has_own_prop_none(ctx, cur, chk.method_atom) ||
        !has_no_shadowed_typed_dispatch_props(ctx, st, cur, chk.is_accessor)) {
      JS_FreeValue(ctx, cur);
      return false;
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      clear_pending_js_exception(ctx);
      return false;
    }
    cur = next;
  }
  JS_FreeValue(ctx, cur);
  return false;
#endif
}

static bool verify_guarded_class_instance(
    JSContext *ctx,
    DualHotUpdateState *st,
    const GuardedTvmEntry &entry,
    JSValueConst this_val,
    int32_t &out_inst_id,
    int32_t &out_node_handle) {
  out_inst_id = -1;
  out_node_handle = -1;
  if (st == nullptr || st->reload_epoch != entry.expected_epoch) return false;
  if (!JS_IsObject(this_val) || JS_IsProxy(this_val)) return false;

  // 0. Verify pristine SDK call-chain invariants before reading any instance/owner state
  if (!verify_trusted_sdk_call_chain(
          ctx, st, entry.vec2_check_flags, entry.has_behaviour_owner_chain, entry.has_prop_get, entry.has_prop_set)) {
    return false;
  }

  // 1. Live ActiveInstanceRecord identity (zero getter execution)
  ScopedJsPropDesc id_desc(ctx);
  if (id_desc.query(this_val, st->atom_jb_inst_id) <= 0 ||
      (id_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !JS_IsNumber(id_desc.desc.value)) {
    return false;
  }
  int32_t iid = -1;
  if (JS_ToInt32(ctx, &iid, id_desc.desc.value) != 0 || iid < 0) return false;
  auto it = st->instances.find(iid);
  if (it == st->instances.end()) return false;
  const ActiveInstanceRecord &rec = it->second;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (rec.created_epoch != st->reload_epoch) return false;
#endif
  if (!js_same_obj(rec.js_instance, this_val)) return false;

  // 2. Method & helper prototype-chain identity walk: this_val -> expected_proto (zero getter execution)
  bool reached_proto = false;
  JSValue cur = JS_DupValue(ctx, this_val);
  for (int hop = 0; hop < 16; ++hop) {
    if (!JS_IsObject(cur) || JS_IsProxy(cur)) {
      JS_FreeValue(ctx, cur);
      return false;
    }
    if (js_same_obj(cur, entry.expected_proto)) {
      if (!has_own_data_same_obj(ctx, cur, entry.method_atom, entry.guarded_fn)) {
        JS_FreeValue(ctx, cur);
        return false;
      }
      for (const auto &hc : entry.helper_checks) {
        if (!has_own_data_same_obj(ctx, cur, hc.helper_atom, hc.expected_fn)) {
          JS_FreeValue(ctx, cur);
          return false;
        }
      }
      reached_proto = true;
      JS_FreeValue(ctx, cur);
      break;
    }
    if (!has_own_prop_none(ctx, cur, entry.method_atom)) {
      JS_FreeValue(ctx, cur);
      return false;
    }
    for (const auto &hc : entry.helper_checks) {
      if (!has_own_prop_none(ctx, cur, hc.helper_atom)) {
        JS_FreeValue(ctx, cur);
        return false;
      }
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      clear_pending_js_exception(ctx);
      return false;
    }
    cur = next;
  }
  if (!reached_proto) return false;

  // 3. Owner / node chain check against PRISTINE GodotBehaviour.prototype captured at SDK load time
  if (entry.has_behaviour_owner_chain) {
    bool reached_beh = false;
    JSValue bcur = JS_DupValue(ctx, this_val);
    for (int hop = 0; hop < 16; ++hop) {
      if (!JS_IsObject(bcur) || JS_IsProxy(bcur)) {
        JS_FreeValue(ctx, bcur);
        return false;
      }
      if (js_same_obj(bcur, entry.behaviour_proto)) {
        ScopedJsPropDesc odesc(ctx);
        if (odesc.query(bcur, st->atom_owner) <= 0 ||
            (odesc.desc.flags & JS_PROP_GETSET) == 0 ||
            !js_same_obj(odesc.desc.getter, entry.expected_owner_getter)) {
          JS_FreeValue(ctx, bcur);
          return false;
        }
        if (!has_own_data_same_obj(ctx, bcur, st->atom_get_native_node, entry.expected_get_native_node)) {
          JS_FreeValue(ctx, bcur);
          return false;
        }
        reached_beh = true;
        JS_FreeValue(ctx, bcur);
        break;
      }
      if (!has_own_prop_none(ctx, bcur, st->atom_owner) ||
          !has_own_prop_none(ctx, bcur, st->atom_get_native_node)) {
        JS_FreeValue(ctx, bcur);
        return false;
      }
      JSValue next = JS_GetPrototype(ctx, bcur);
      JS_FreeValue(ctx, bcur);
      if (JS_IsException(next)) {
        clear_pending_js_exception(ctx);
        return false;
      }
      bcur = next;
    }
    if (!reached_beh) return false;
  } else {
    if (!has_own_prop_none(ctx, this_val, st->atom_owner)) return false;
  }

  // 4. Verify `this.node`, live non-disposed owner handle, and target Godot receiver method checks
  ScopedJsPropDesc ndesc(ctx);
  const int nr = ndesc.query(this_val, st->atom_node);
  if (nr < 0) {
    clear_pending_js_exception(ctx);
    return false;
  }
  if (nr > 0 && (ndesc.desc.flags & JS_PROP_GETSET) != 0) return false;

  if (rec.has_bound_owner_js) {
    if (nr <= 0 || !js_same_obj(ndesc.desc.value, rec.bound_owner_js)) return false;
    if (JS_IsProxy(rec.bound_owner_js)) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (st->typed_bindings_installed) {
      uint32_t peek_cid = 0;
      uint64_t peek_handle = 0;
      if (!godot::quickjs_peek_direct_typed_godot_object(rec.bound_owner_js, peek_cid, peek_handle)) {
        return false;
      }
      uint32_t bound_cid = 0;
      uint64_t bound_handle = 0;
      if (!colocated_lookup_bound_node(st, rec.node_handle, bound_cid, bound_handle) ||
          bound_handle != peek_handle) {
        return false;
      }
    }
#endif
    if (!has_no_shadowed_typed_dispatch_props(ctx, st, rec.bound_owner_js, entry.has_prop_get || entry.has_prop_set)) {
      return false;
    }
    for (const auto &gc : entry.godot_method_checks) {
      if (!check_godot_proto_unmodified(ctx, st, gc) ||
          !check_godot_receiver_unmodified(ctx, st, rec.bound_owner_js, gc)) {
        return false;
      }
    }
  } else {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (st->typed_bindings_installed &&
        (!entry.godot_method_checks.empty() || entry.has_behaviour_owner_chain)) {
      return false;
    }
#endif
    for (const auto &gc : entry.godot_method_checks) {
      if (!check_godot_proto_unmodified(ctx, st, gc)) return false;
    }
  }

  out_inst_id = iid;
  out_node_handle = rec.node_handle;
  return true;
}

static bool extract_js_buffer_view_strict(JSContext *ctx, JSValueConst val, TvBufferView &out_view) {
  out_view = TvBufferView{};
  if (!JS_IsObject(val) || JS_IsProxy(val)) return false;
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
  clear_pending_js_exception(ctx);
  if (JS_IsArrayBuffer(val)) {
    size_t ab_size = 0;
    uint8_t *raw = JS_GetArrayBuffer(ctx, &ab_size, val);
    if (raw != nullptr) {
      out_view.data = raw;
      out_view.byte_length = static_cast<uint32_t>(ab_size);
      return true;
    }
  }
  JSAtom atom_bytes = JS_NewAtom(ctx, "bytes");
  ScopedJsPropDesc bdesc(ctx);
  const int br = bdesc.query(val, atom_bytes);
  JS_FreeAtom(ctx, atom_bytes);
  if (br > 0 && (bdesc.desc.flags & JS_PROP_GETSET) == 0 && JS_IsObject(bdesc.desc.value) && !JS_IsProxy(bdesc.desc.value)) {
    return extract_js_buffer_view_strict(ctx, bdesc.desc.value, out_view);
  }
  if (br < 0) clear_pending_js_exception(ctx);
  return false;
}

static bool extract_own_int32_prop_strict(JSContext *ctx, JSValueConst obj, JSAtom atom, int32_t &out_val) noexcept {
  out_val = -1;
  if (!JS_IsObject(obj) || JS_IsProxy(obj) || atom == JS_ATOM_NULL) return false;
  ScopedJsPropDesc d(ctx);
  const int r = d.query(obj, atom);
  if (r <= 0) {
    if (r < 0) clear_pending_js_exception(ctx);
    return false;
  }
  if ((d.desc.flags & JS_PROP_GETSET) != 0 || !JS_IsNumber(d.desc.value)) return false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  return colocated_extract_strict_nonneg_int32(ctx, d.desc.value, out_val);
#else
  return JS_ToInt32(ctx, &out_val, d.desc.value) == 0;
#endif
}

#if !defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
// Zero-side-effect strict object identity & handle resolution for standalone qjs_tvm_guarded_trampoline.
static bool resolve_guarded_standalone_obj_arg(
    JSContext *ctx,
    JSValueConst obj,
    uint8_t param_mode,
    int32_t &out_handle) noexcept {
  out_handle = kInvalidTvmObjHandle;
  if (g_vm == nullptr || !JS_IsObject(obj) || JS_IsProxy(obj)) return false;

  ScopedJsPropDesc inst_desc(ctx);
  const int ir = inst_desc.query(obj, g_vm->atom_jb_inst_id);
  if (ir < 0) {
    clear_pending_js_exception(ctx);
    return false;
  }
  if (ir > 0) {
    if ((inst_desc.desc.flags & JS_PROP_GETSET) != 0) return false;
    int32_t iid = -1;
    if (!standalone_extract_strict_nonneg_int32(ctx, inst_desc.desc.value, iid)) return false;
    auto it = g_vm->instances.find(iid);
    if (it == g_vm->instances.end() || !standalone_js_same_obj(it->second.js_instance, obj)) return false;
    if (param_mode == kStandaloneParamNodeBit) {
      return false;
    }
    out_handle = iid;
    return true;
  }

  if (param_mode == kStandaloneParamScriptBit) {
    return false;
  }

  JSValue cur_proto = JS_GetPrototype(ctx, obj);
  for (int hop = 0; hop < 16 && JS_IsObject(cur_proto); ++hop) {
    if (JS_IsProxy(cur_proto)) {
      JS_FreeValue(ctx, cur_proto);
      return false;
    }
    if (!has_own_prop_none(ctx, cur_proto, g_vm->atom_jb_inst_id)) {
      JS_FreeValue(ctx, cur_proto);
      return false;
    }
    JSValue next = JS_GetPrototype(ctx, cur_proto);
    JS_FreeValue(ctx, cur_proto);
    if (JS_IsException(next)) {
      clear_pending_js_exception(ctx);
      return false;
    }
    cur_proto = next;
  }
  if (JS_IsException(cur_proto)) {
    clear_pending_js_exception(ctx);
    return false;
  }
  JS_FreeValue(ctx, cur_proto);

  ScopedJsPropDesc nh_desc(ctx);
  const int nr = nh_desc.query(obj, g_vm->atom_node_handle);
  if (nr <= 0) {
    if (nr < 0) clear_pending_js_exception(ctx);
    return false;
  }
  if ((nh_desc.desc.flags & JS_PROP_GETSET) != 0) return false;
  return standalone_extract_strict_int32(ctx, nh_desc.desc.value, out_handle);
}
#endif

static JSValue qjs_tvm_guarded_trampoline(
    JSContext *ctx,
    JSValueConst this_val,
    int argc,
    JSValueConst *argv,
    int magic,
    JSValue *func_data) {
  JSValueConst fallback_fn = func_data[0];
  auto invoke_fallback = [&]() -> JSValue {
    JB_P3_DIAG_INC(trampoline_guard_fallbacks);
    JSValue r = JS_Call(ctx, fallback_fn, this_val, argc, argv);
    if (JS_IsException(r)) {
      JB_P3_DIAG_INC(trampoline_qjs_exceptions);
    }
    return r;
  };
  uint32_t expected_epoch = 0;
  (void)JS_ToUint32(ctx, &expected_epoch, func_data[1]);
  if (g_vm == nullptr ||
      expected_epoch == 0u ||
      g_vm->reload_epoch != expected_epoch ||
      magic < 0 ||
      static_cast<size_t>(magic) >= g_vm->guarded_tvm_entries.size()) {
    return invoke_fallback();
  }
  const GuardedTvmEntry &entry = g_vm->guarded_tvm_entries[static_cast<size_t>(magic)];
  if (entry.expected_epoch != expected_epoch || entry.func_id >= g_vm->tvm.functions.size()) {
    return invoke_fallback();
  }
  const TvFunction &fn = g_vm->tvm.functions[entry.func_id];
  if (argc < static_cast<int>(fn.param_count) || fn.param_count > 16u) {
    return invoke_fallback();
  }

  // Zero-side-effect precondition checks BEFORE executing instruction 0
  int32_t verified_inst_id = -1;
  int32_t verified_node_handle = -1;
  if (entry.is_class_method) {
    if (!verify_guarded_class_instance(ctx, g_vm, entry, this_val, verified_inst_id, verified_node_handle)) {
      return invoke_fallback();
    }
  } else {
    if (!verify_trusted_sdk_call_chain(ctx, g_vm, entry.vec2_check_flags, false, entry.has_prop_get, entry.has_prop_set)) {
      return invoke_fallback();
    }
    for (const auto &gc : entry.godot_method_checks) {
      if (!check_godot_proto_unmodified(ctx, g_vm, gc)) {
        return invoke_fallback();
      }
    }
  }

  const uint32_t n = fn.param_count;
  // Verify statically proven object-array bounds BEFORE packing or executing TVM
  for (const auto &ab : entry.array_bounds) {
    if (ab.array_param_idx >= n) return invoke_fallback();
    JSValueConst arr = argv[ab.array_param_idx];
    if (!JS_IsObject(arr) || JS_IsProxy(arr) || !JS_IsArray(arr)) return invoke_fallback();
    int64_t alen = 0;
    if (JS_GetLength(ctx, arr, &alen) != 0 || alen < static_cast<int64_t>(ab.min_len) || alen > 1048576) {
      clear_pending_js_exception(ctx);
      return invoke_fallback();
    }
    if (ab.bound_param_idx >= 0) {
      const uint32_t bpi = static_cast<uint32_t>(ab.bound_param_idx);
      if (bpi >= n || !JS_IsNumber(argv[bpi])) return invoke_fallback();
      double bv = 0.0;
      if (JS_ToFloat64(ctx, &bv, argv[bpi]) != 0 ||
          !std::isfinite(bv) ||
          bv < 0.0 ||
          std::floor(bv) != bv ||
          bv > static_cast<double>(alen)) {
        return invoke_fallback();
      }
    }
  }

  double arg_f64[16]{};
  int32_t arg_i32[16]{};
  TvBufferView arg_bufs[16]{};
  std::vector<int32_t> obj_array_scratch[4];
  uint32_t obj_scratch_used = 0;

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  struct ScopedGuardedTvmTransientPinGuard {
    DualHotUpdateState *vm = nullptr;
    JSContext *ctx = nullptr;
    size_t handle_base = 0;
    size_t pin_base = 0;
    bool active = true;
    ScopedGuardedTvmTransientPinGuard(DualHotUpdateState *v, JSContext *c)
        : vm(v),
          ctx(c),
          handle_base(v->transient_tvm_godot_handles.size()),
          pin_base(v->transient_tvm_pinned_values.size()) {}
    void rollback() noexcept {
      if (!active || vm == nullptr) return;
      if (ctx != nullptr) {
        for (size_t idx = vm->transient_tvm_pinned_values.size(); idx > pin_base; --idx) {
          JS_FreeValue(ctx, vm->transient_tvm_pinned_values[idx - 1u]);
        }
      }
      vm->transient_tvm_pinned_values.resize(pin_base);
      vm->transient_tvm_godot_handles.resize(handle_base);
      active = false;
    }
    ~ScopedGuardedTvmTransientPinGuard() {
      rollback();
    }
  };
  ScopedGuardedTvmTransientPinGuard transient_guard(g_vm, ctx);
  auto fail_to_fallback = [&]() -> JSValue {
    transient_guard.rollback();
    return invoke_fallback();
  };
#else
  auto fail_to_fallback = [&]() -> JSValue {
    return invoke_fallback();
  };
#endif

  // Single-pass zero-side-effect argument validation & direct packing
  for (uint32_t i = 0; i < n; ++i) {
    const uint8_t pkind = fn.param_kinds[i];
    if (pkind == TV_PARAM_F64) {
      if (!JS_IsNumber(argv[i]) || JS_ToFloat64(ctx, &arg_f64[i], argv[i]) != 0) {
        return fail_to_fallback();
      }
    } else if (pkind == TV_PARAM_I32) {
      if (!JS_IsNumber(argv[i]) || JS_ToInt32(ctx, &arg_i32[i], argv[i]) != 0) {
        return fail_to_fallback();
      }
    } else if (pkind == TV_PARAM_BOOL) {
      if (!JS_IsBool(argv[i])) return fail_to_fallback();
      const int bv = JS_ToBool(ctx, argv[i]);
      if (bv < 0) return fail_to_fallback();
      arg_i32[i] = bv > 0 ? 1 : 0;
    } else if (pkind == TV_PARAM_BUF_VIEW) {
      if (!extract_js_buffer_view_strict(ctx, argv[i], arg_bufs[i])) {
        return fail_to_fallback();
      }
    } else if (pkind == TV_PARAM_OBJ_ID) {
      if (!JS_IsObject(argv[i]) || JS_IsProxy(argv[i])) {
        return fail_to_fallback();
      }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
      const uint8_t pmode = colocated_get_tvm_param_mode(g_vm, entry.func_id, i);
      if (pmode != kColocParamScriptBit && g_vm->typed_bindings_installed && !entry.godot_method_checks.empty()) {
        uint32_t cid = 0;
        uint64_t handle = 0;
        if (!godot::quickjs_peek_direct_typed_godot_object(argv[i], cid, handle)) {
          return fail_to_fallback();
        }
        for (const auto &gc : entry.godot_method_checks) {
          if (!check_godot_receiver_unmodified(ctx, g_vm, argv[i], gc)) {
            return fail_to_fallback();
          }
        }
        const size_t tidx = g_vm->transient_tvm_godot_handles.size();
        g_vm->transient_tvm_godot_handles.push_back(BoundGodotNodeHandle{handle, cid});
        g_vm->transient_tvm_pinned_values.push_back(JS_DupValue(ctx, argv[i]));
        arg_i32[i] = -1 - static_cast<int32_t>(tidx);
      } else {
        if (pmode == kColocParamNodeBit) {
          return fail_to_fallback();
        }
        int32_t iid = -1;
        if (!extract_own_int32_prop_strict(ctx, argv[i], g_vm->atom_jb_inst_id, iid) || iid < 0) {
          return fail_to_fallback();
        }
        auto fit = g_vm->instances.find(iid);
        if (fit == g_vm->instances.end() ||
            fit->second.created_epoch != expected_epoch ||
            !js_same_obj(fit->second.js_instance, argv[i])) {
          return fail_to_fallback();
        }
        arg_i32[i] = iid;
      }
#else
      const uint8_t pmode = !entry.godot_method_checks.empty()
          ? kStandaloneParamNodeBit
          : standalone_get_tvm_param_mode(g_vm, entry.func_id, i);
      for (const auto &gc : entry.godot_method_checks) {
        if (!check_godot_receiver_unmodified(ctx, g_vm, argv[i], gc)) {
          return fail_to_fallback();
        }
      }
      int32_t h = kInvalidTvmObjHandle;
      if (!resolve_guarded_standalone_obj_arg(ctx, argv[i], pmode, h)) {
        return fail_to_fallback();
      }
      arg_i32[i] = h;
#endif
    } else if (pkind == TV_PARAM_OBJ_ARRAY) {
      if (!JS_IsObject(argv[i]) || JS_IsProxy(argv[i]) || !JS_IsArray(argv[i]) || obj_scratch_used >= 4u) {
        return fail_to_fallback();
      }
      int64_t alen = 0;
      if (JS_GetLength(ctx, argv[i], &alen) != 0 || alen < 0 || alen > 1048576) {
        clear_pending_js_exception(ctx);
        return fail_to_fallback();
      }
      std::vector<int32_t> &slot_vec = obj_array_scratch[obj_scratch_used++];
      const size_t cap = static_cast<size_t>(alen);
      slot_vec.resize(cap);
      for (size_t k = 0; k < cap; ++k) {
        JSAtom katom = JS_NewAtomUInt32(ctx, static_cast<uint32_t>(k));
        ScopedJsPropDesc edesc(ctx);
        const int er = edesc.query(argv[i], katom);
        JS_FreeAtom(ctx, katom);
        if (er <= 0 || (edesc.desc.flags & JS_PROP_GETSET) != 0) {
          if (er < 0) clear_pending_js_exception(ctx);
          return fail_to_fallback();
        }
        JSValueConst elem = edesc.desc.value;
        if (!JS_IsObject(elem) || JS_IsProxy(elem)) {
          return fail_to_fallback();
        }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
        const uint8_t pmode = colocated_get_tvm_param_mode(g_vm, entry.func_id, i);
        if (pmode != kColocParamScriptBit && g_vm->typed_bindings_installed && !entry.godot_method_checks.empty()) {
          uint32_t cid = 0;
          uint64_t handle = 0;
          if (!godot::quickjs_peek_direct_typed_godot_object(elem, cid, handle)) {
            return fail_to_fallback();
          }
          for (const auto &gc : entry.godot_method_checks) {
            if (!check_godot_receiver_unmodified(ctx, g_vm, elem, gc)) {
              return fail_to_fallback();
            }
          }
          const size_t tidx = g_vm->transient_tvm_godot_handles.size();
          g_vm->transient_tvm_godot_handles.push_back(BoundGodotNodeHandle{handle, cid});
          g_vm->transient_tvm_pinned_values.push_back(JS_DupValue(ctx, elem));
          slot_vec[k] = -1 - static_cast<int32_t>(tidx);
        } else {
          if (pmode == kColocParamNodeBit) {
            return fail_to_fallback();
          }
          int32_t iid = -1;
          if (!extract_own_int32_prop_strict(ctx, elem, g_vm->atom_jb_inst_id, iid) || iid < 0) {
            return fail_to_fallback();
          }
          auto fit = g_vm->instances.find(iid);
          if (fit == g_vm->instances.end() ||
              fit->second.created_epoch != expected_epoch ||
              !js_same_obj(fit->second.js_instance, elem)) {
            return fail_to_fallback();
          }
          slot_vec[k] = iid;
        }
#else
        const uint8_t pmode = !entry.godot_method_checks.empty()
            ? kStandaloneParamNodeBit
            : standalone_get_tvm_param_mode(g_vm, entry.func_id, i);
        for (const auto &gc : entry.godot_method_checks) {
          if (!check_godot_receiver_unmodified(ctx, g_vm, elem, gc)) {
            return fail_to_fallback();
          }
        }
        int32_t h = kInvalidTvmObjHandle;
        if (!resolve_guarded_standalone_obj_arg(ctx, elem, pmode, h)) {
          return fail_to_fallback();
        }
        slot_vec[k] = h;
#endif
      }
      arg_bufs[i].data = slot_vec.empty() ? nullptr : reinterpret_cast<uint8_t *>(slot_vec.data());
      arg_bufs[i].byte_length = static_cast<uint32_t>(slot_vec.size() * sizeof(int32_t));
    } else {
      return fail_to_fallback();
    }
  }

  // All guards verified with zero observable side effects -> execute TVM!
  JB_P3_DIAG_INC(trampoline_calls);
  JB_P3_DIAG_INC_FUNC(func_trampoline_counts, entry.func_id);
  JB_P3_DIAG_SCOPE(LAYER_TRAMPOLINE);

  JSValue this_copy = this_val;
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
  bridge.opaque_this = &this_copy;
  if (entry.is_class_method && verified_inst_id >= 0) {
    if (static_cast<size_t>(verified_inst_id) < g_vm->fast_obj_fields_ptrs.size()) {
      bridge.fast_this_fields = g_vm->fast_obj_fields_ptrs[static_cast<size_t>(verified_inst_id)];
      bridge.fast_this_count = g_vm->fast_obj_counts[static_cast<size_t>(verified_inst_id)];
    }
    bridge.self_node_handle = verified_node_handle;
  }
  bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
  bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
  bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm->bound_godot_node_count > 0) {
    bridge.gd_pos3d_table = nullptr;
    bridge.gd_pos3d_cap = 0;
  } else {
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
  }
#else
  bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
  bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
#endif
  bridge.get_this_f64 = &host_get_this_f64;
  bridge.set_this_f64 = &host_set_this_f64;
  bridge.get_this_i32 = &host_get_this_i32;
  bridge.set_this_i32 = &host_set_this_i32;
  bridge.gd_set_pos3d = &host_gd_set_pos3d;
  bridge.gd_get_pos3d = &host_gd_get_pos3d;
  bridge.gd_set_rot3d = &host_gd_set_rot3d;
  bridge.gd_get_rot3d = &host_gd_get_rot3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;
  attach_generic_godot_tvm_callbacks(bridge);

  TvCallResult res;
  const bool exec_ok = g_vm->tvm.execute(entry.func_id, arg_f64, arg_i32, arg_bufs, n, &bridge, res, 0);
  if (!exec_ok) {
    JB_P3_DIAG_INC(trampoline_traps);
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

static bool parse_godot_method_checks_array(
    JSContext *ctx,
    DualHotUpdateState *st,
    JSValueConst specs_arr,
    std::vector<GuardedGodotMethodCheck> &out_checks,
    bool &out_has_prop_get,
    bool &out_has_prop_set) {
  out_has_prop_get = false;
  out_has_prop_set = false;
  if (st == nullptr || JS_IsUndefined(specs_arr) || JS_IsNull(specs_arr)) return true;
  if (!JS_IsArray(specs_arr) || JS_IsProxy(specs_arr)) return false;
  int64_t len = 0;
  if (JS_GetLength(ctx, specs_arr, &len) != 0 || len < 0 || len > 128) {
    clear_pending_js_exception(ctx);
    return false;
  }
  if (len == 0) return true;
  if (!st->trusted_sdk.generated_captured) return false;

  for (int64_t i = 0; i < len; ++i) {
    JSValue item = JS_GetPropertyUint32(ctx, specs_arr, static_cast<uint32_t>(i));
    if (JS_IsException(item) || !JS_IsArray(item) || JS_IsProxy(item)) {
      if (JS_IsException(item)) clear_pending_js_exception(ctx);
      JS_FreeValue(ctx, item);
      return false;
    }
    JSValue cls_val = JS_GetPropertyUint32(ctx, item, 0);
    JSValue mem_val = JS_GetPropertyUint32(ctx, item, 1);
    JSValue kind_val = JS_GetPropertyUint32(ctx, item, 2);
    JS_FreeValue(ctx, item);
    if (JS_IsException(cls_val) || JS_IsException(mem_val) || JS_IsException(kind_val) ||
        !JS_IsString(cls_val) || !JS_IsString(mem_val)) {
      clear_pending_js_exception(ctx);
      JS_FreeValue(ctx, cls_val);
      JS_FreeValue(ctx, mem_val);
      JS_FreeValue(ctx, kind_val);
      return false;
    }
    int32_t kind_flag = 0;
    if (JS_IsNumber(kind_val)) (void)JS_ToInt32(ctx, &kind_flag, kind_val);
    JS_FreeValue(ctx, kind_val);

    const char *cls_c = JS_ToCString(ctx, cls_val);
    const char *mem_c = JS_ToCString(ctx, mem_val);
    JS_FreeValue(ctx, cls_val);
    JS_FreeValue(ctx, mem_val);
    if (cls_c == nullptr || mem_c == nullptr) {
      if (cls_c != nullptr) JS_FreeCString(ctx, cls_c);
      if (mem_c != nullptr) JS_FreeCString(ctx, mem_c);
      return false;
    }
    std::string member_str(mem_c);
    std::string key = std::string(cls_c) + "." + member_str;
    JS_FreeCString(ctx, cls_c);
    JS_FreeCString(ctx, mem_c);

    auto mit = st->trusted_sdk.members.find(key);
    if (mit == st->trusted_sdk.members.end()) {
      return false;
    }
    const TrustedSdkMemberRecord &mrec = mit->second;
    const bool want_accessor = (kind_flag >= 1);
    if (mrec.is_accessor != want_accessor) {
      return false;
    }
    if (want_accessor) {
      if (!JS_IsFunction(ctx, mrec.expected_getter)) return false;
      if (kind_flag >= 2 && !JS_IsFunction(ctx, mrec.expected_setter)) return false;
      out_has_prop_get = true;
      if (kind_flag >= 2) out_has_prop_set = true;
    } else {
      if (!JS_IsFunction(ctx, mrec.expected_fn)) return false;
    }

    GuardedGodotMethodCheck chk;
    chk.declaring_proto = JS_DupValue(ctx, mrec.declaring_proto);
    chk.method_atom = JS_DupAtom(ctx, mrec.member_atom);
    chk.member_name = std::move(member_str);
    chk.is_accessor = mrec.is_accessor;
    chk.require_setter = (kind_flag >= 2);
    chk.expected_fn = JS_DupValue(ctx, mrec.expected_fn);
    chk.expected_getter = JS_DupValue(ctx, mrec.expected_getter);
    chk.expected_setter = JS_DupValue(ctx, mrec.expected_setter);
    out_checks.push_back(std::move(chk));
  }
  return true;
}

static bool parse_array_bounds_array(
    JSContext *ctx,
    JSValueConst bounds_arr,
    uint8_t param_count,
    std::vector<GuardedObjArrayBoundCheck> &out_bounds) {
  if (JS_IsUndefined(bounds_arr) || JS_IsNull(bounds_arr)) return true;
  if (!JS_IsArray(bounds_arr) || JS_IsProxy(bounds_arr)) return false;
  int64_t len = 0;
  if (JS_GetLength(ctx, bounds_arr, &len) != 0 || len < 0 || len > 32) {
    clear_pending_js_exception(ctx);
    return false;
  }
  for (int64_t i = 0; i < len; ++i) {
    JSValue item = JS_GetPropertyUint32(ctx, bounds_arr, static_cast<uint32_t>(i));
    if (JS_IsException(item) || !JS_IsArray(item) || JS_IsProxy(item)) {
      if (JS_IsException(item)) clear_pending_js_exception(ctx);
      JS_FreeValue(ctx, item);
      return false;
    }
    JSValue v0 = JS_GetPropertyUint32(ctx, item, 0);
    JSValue v1 = JS_GetPropertyUint32(ctx, item, 1);
    JSValue v2 = JS_GetPropertyUint32(ctx, item, 2);
    JS_FreeValue(ctx, item);
    int32_t aidx = -1, min_len = -1, bpidx = -1;
    const bool ok = !JS_IsException(v0) && !JS_IsException(v1) && !JS_IsException(v2) &&
        JS_IsNumber(v0) && JS_IsNumber(v1) && JS_IsNumber(v2) &&
        JS_ToInt32(ctx, &aidx, v0) == 0 &&
        JS_ToInt32(ctx, &min_len, v1) == 0 &&
        JS_ToInt32(ctx, &bpidx, v2) == 0;
    JS_FreeValue(ctx, v0);
    JS_FreeValue(ctx, v1);
    JS_FreeValue(ctx, v2);
    if (!ok || aidx < 0 || aidx >= static_cast<int32_t>(param_count) ||
        min_len < 0 || bpidx < -1 || bpidx >= static_cast<int32_t>(param_count)) {
      clear_pending_js_exception(ctx);
      return false;
    }
    GuardedObjArrayBoundCheck b;
    b.array_param_idx = static_cast<uint8_t>(aidx);
    b.min_len = static_cast<uint32_t>(min_len);
    b.bound_param_idx = static_cast<int8_t>(bpidx);
    out_bounds.push_back(b);
  }
  return true;
}

static JSValue qjs_tvm_wrap_guarded(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  // Args: (slotId, origFn, godotSpecs, vec2CheckFlags, arrayBounds)
  if (g_vm == nullptr || argc < 2) return argc >= 2 ? JS_DupValue(ctx, argv[1]) : JS_UNDEFINED;
  int32_t slot_id = -1;
  if (JS_ToInt32(ctx, &slot_id, argv[0]) != 0 || slot_id < 0 ||
      static_cast<size_t>(slot_id) >= g_vm->tvm.functions.size() ||
      g_vm->tvm.functions[static_cast<size_t>(slot_id)].code.empty() ||
      !JS_IsFunction(ctx, argv[1])) {
    return JS_DupValue(ctx, argv[1]);
  }
  const TvFunction &tv_fn = g_vm->tvm.functions[static_cast<size_t>(slot_id)];
  GuardedTvmEntry entry;
  entry.func_id = static_cast<uint32_t>(slot_id);
  entry.expected_epoch = g_vm->reload_epoch;
  entry.is_class_method = false;
  entry.fallback_fn = JS_DupValue(ctx, argv[1]);
  if (argc >= 4 && JS_IsNumber(argv[3])) {
    int32_t vflags = 0;
    if (JS_ToInt32(ctx, &vflags, argv[3]) == 0 && vflags >= 0) {
      entry.vec2_check_flags = static_cast<uint8_t>(vflags & 3);
    }
  }
  if (argc >= 3 && !parse_godot_method_checks_array(
          ctx, g_vm, argv[2], entry.godot_method_checks, entry.has_prop_get, entry.has_prop_set)) {
    free_guarded_tvm_entry(ctx, entry);
    return JS_DupValue(ctx, argv[1]);
  }
  if (argc >= 5 && !parse_array_bounds_array(ctx, argv[4], tv_fn.param_count, entry.array_bounds)) {
    free_guarded_tvm_entry(ctx, entry);
    return JS_DupValue(ctx, argv[1]);
  }
  const int guard_id = static_cast<int>(g_vm->guarded_tvm_entries.size());
  JSValue cdata[2] = { argv[1], JS_NewUint32(ctx, entry.expected_epoch) };
  JSValue wrapped = JS_NewCFunctionData(
      ctx,
      &qjs_tvm_guarded_trampoline,
      tv_fn.param_count,
      guard_id,
      2,
      cdata);
  JS_FreeValue(ctx, cdata[1]);
  if (JS_IsException(wrapped)) {
    clear_pending_js_exception(ctx);
    free_guarded_tvm_entry(ctx, entry);
    return JS_DupValue(ctx, argv[1]);
  }
  entry.guarded_fn = JS_DupValue(ctx, wrapped);
  g_vm->guarded_tvm_func_ids.insert(static_cast<uint32_t>(slot_id));
  g_vm->guarded_tvm_entries.push_back(std::move(entry));
  return wrapped;
}

static JSValue qjs_tvm_bind_guarded(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  // Args:
  // 0:slotId, 1:Ctor, 2:methodName, 3:godotSpecs, 4:helperNames, 5:isUpdate, 6:isPhysics,
  // 7:origCtor, 8:origProto, 9:origMethod, 10:vec2CheckFlags, 11:arrayBounds, 12:origHelpers, 13:usesSelfOwner
  if (g_vm == nullptr || argc < 10) return JS_FALSE;
  int32_t slot_id = -1;
  if (JS_ToInt32(ctx, &slot_id, argv[0]) != 0 || slot_id < 0 ||
      static_cast<size_t>(slot_id) >= g_vm->tvm.functions.size() ||
      g_vm->tvm.functions[static_cast<size_t>(slot_id)].code.empty() ||
      !JS_IsFunction(ctx, argv[1]) ||
      JS_IsProxy(argv[1]) ||
      !js_same_obj(argv[1], argv[7]) ||
      !JS_IsObject(argv[8]) ||
      JS_IsProxy(argv[8]) ||
      !JS_IsFunction(ctx, argv[9])) {
    return JS_FALSE;
  }

  // Verify Ctor.prototype is still own data property equal to origProto (zero getter invocation)
  ScopedJsPropDesc proto_desc(ctx);
  if (proto_desc.query(argv[1], g_vm->atom_prototype) <= 0 ||
      (proto_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !js_same_obj(proto_desc.desc.value, argv[8])) {
    return JS_FALSE;
  }
  JSValueConst proto = argv[8];

  JSAtom method_atom = JS_ValueToAtom(ctx, argv[2]);
  if (method_atom == JS_ATOM_NULL) {
    clear_pending_js_exception(ctx);
    return JS_FALSE;
  }
  // Verify live proto[methodName] is STILL own data property equal to origMethod (catches ALL pre-binding mutations!)
  ScopedJsPropDesc live_desc(ctx);
  if (live_desc.query(proto, method_atom) <= 0 ||
      (live_desc.desc.flags & JS_PROP_GETSET) != 0 ||
      !js_same_obj(live_desc.desc.value, argv[9])) {
    JS_FreeAtom(ctx, method_atom);
    return JS_FALSE;
  }

  const TvFunction &tv_fn = g_vm->tvm.functions[static_cast<size_t>(slot_id)];
  GuardedTvmEntry entry;
  entry.func_id = static_cast<uint32_t>(slot_id);
  entry.expected_epoch = g_vm->reload_epoch;
  entry.is_class_method = true;
  entry.is_update = (JS_ToBool(ctx, argv[5]) > 0);
  entry.is_physics = (JS_ToBool(ctx, argv[6]) > 0);
  entry.fallback_fn = JS_DupValue(ctx, argv[9]);
  entry.expected_proto = JS_DupValue(ctx, proto);
  entry.method_atom = method_atom; // transfers ownership
  if (argc >= 11 && JS_IsNumber(argv[10])) {
    int32_t vflags = 0;
    if (JS_ToInt32(ctx, &vflags, argv[10]) == 0 && vflags >= 0) {
      entry.vec2_check_flags = static_cast<uint8_t>(vflags & 3);
    }
  }
  const bool uses_self_owner = (argc >= 14) ? (JS_ToBool(ctx, argv[13]) > 0) : false;

  if (!parse_godot_method_checks_array(
          ctx, g_vm, argv[3], entry.godot_method_checks, entry.has_prop_get, entry.has_prop_set)) {
    free_guarded_tvm_entry(ctx, entry);
    return JS_FALSE;
  }
  if (argc >= 12 && !parse_array_bounds_array(ctx, argv[11], tv_fn.param_count, entry.array_bounds)) {
    free_guarded_tvm_entry(ctx, entry);
    return JS_FALSE;
  }

  // Verify inheritance from PRISTINE GodotBehaviour.prototype captured at SDK load time
  // (NEVER trust already-mutated GodotBehaviour.prototype!)
  const bool require_behaviour_chain = uses_self_owner || !entry.godot_method_checks.empty();
  if (g_vm->trusted_sdk.behaviour_captured) {
    JSValue bcur = JS_GetPrototype(ctx, proto);
    bool reached_beh = false;
    for (int hop = 0; hop < 16 && JS_IsObject(bcur) && !JS_IsProxy(bcur); ++hop) {
      if (js_same_obj(bcur, g_vm->trusted_sdk.behaviour_proto)) {
        entry.behaviour_proto = JS_DupValue(ctx, g_vm->trusted_sdk.behaviour_proto);
        entry.expected_owner_getter = JS_DupValue(ctx, g_vm->trusted_sdk.expected_owner_getter);
        entry.expected_get_native_node = JS_DupValue(ctx, g_vm->trusted_sdk.expected_get_native_node);
        entry.has_behaviour_owner_chain = true;
        reached_beh = true;
        break;
      }
      JSValue next = JS_GetPrototype(ctx, bcur);
      JS_FreeValue(ctx, bcur);
      if (JS_IsException(next)) {
        clear_pending_js_exception(ctx);
        bcur = JS_NULL;
        break;
      }
      bcur = next;
    }
    JS_FreeValue(ctx, bcur);
    if (require_behaviour_chain && !reached_beh) {
      free_guarded_tvm_entry(ctx, entry);
      return JS_FALSE;
    }
  } else if (require_behaviour_chain) {
    free_guarded_tvm_entry(ctx, entry);
    return JS_FALSE;
  }

  // Helper checks (for opt-in guarded same-class helper calls)
  if (JS_IsArray(argv[4]) && !JS_IsProxy(argv[4])) {
    int64_t hlen = 0;
    if (JS_GetLength(ctx, argv[4], &hlen) != 0 || hlen < 0 || hlen > 64) {
      clear_pending_js_exception(ctx);
      free_guarded_tvm_entry(ctx, entry);
      return JS_FALSE;
    }
    if (hlen > 0) {
      if (argc < 13 || !JS_IsArray(argv[12]) || JS_IsProxy(argv[12])) {
        free_guarded_tvm_entry(ctx, entry);
        return JS_FALSE;
      }
      for (int64_t i = 0; i < hlen; ++i) {
        JSValue hname = JS_GetPropertyUint32(ctx, argv[4], static_cast<uint32_t>(i));
        JSValue orig_h = JS_GetPropertyUint32(ctx, argv[12], static_cast<uint32_t>(i));
        if (JS_IsException(hname) || JS_IsException(orig_h) || !JS_IsFunction(ctx, orig_h)) {
          clear_pending_js_exception(ctx);
          JS_FreeValue(ctx, hname);
          JS_FreeValue(ctx, orig_h);
          free_guarded_tvm_entry(ctx, entry);
          return JS_FALSE;
        }
        JSAtom hatom = JS_ValueToAtom(ctx, hname);
        JS_FreeValue(ctx, hname);
        if (hatom == JS_ATOM_NULL) {
          clear_pending_js_exception(ctx);
          JS_FreeValue(ctx, orig_h);
          free_guarded_tvm_entry(ctx, entry);
          return JS_FALSE;
        }
        ScopedJsPropDesc hdesc(ctx);
        if (hdesc.query(proto, hatom) <= 0 ||
            (hdesc.desc.flags & JS_PROP_GETSET) != 0 ||
            !JS_IsFunction(ctx, hdesc.desc.value)) {
          JS_FreeAtom(ctx, hatom);
          JS_FreeValue(ctx, orig_h);
          free_guarded_tvm_entry(ctx, entry);
          return JS_FALSE;
        }
        bool helper_proven = js_same_obj(hdesc.desc.value, orig_h);
        if (!helper_proven) {
          // Pass-0 may have already bound this exact helper method via qjs_tvm_bind_guarded
          for (const auto &prev : g_vm->guarded_tvm_entries) {
            if (prev.is_class_method &&
                prev.expected_epoch == entry.expected_epoch &&
                prev.method_atom == hatom &&
                js_same_obj(prev.expected_proto, proto) &&
                js_same_obj(prev.fallback_fn, orig_h) &&
                js_same_obj(prev.guarded_fn, hdesc.desc.value)) {
              helper_proven = true;
              break;
            }
          }
        }
        JS_FreeValue(ctx, orig_h);
        if (!helper_proven) {
          JS_FreeAtom(ctx, hatom);
          free_guarded_tvm_entry(ctx, entry);
          return JS_FALSE;
        }
        GuardedHelperCheck hc;
        hc.helper_atom = hatom;
        hc.expected_fn = JS_DupValue(ctx, hdesc.desc.value);
        entry.helper_checks.push_back(std::move(hc));
      }
    }
  }

  const int guard_id = static_cast<int>(g_vm->guarded_tvm_entries.size());
  JSValue cdata[2] = { entry.fallback_fn, JS_NewUint32(ctx, entry.expected_epoch) };
  JSValue guarded_fn = JS_NewCFunctionData(
      ctx,
      &qjs_tvm_guarded_trampoline,
      tv_fn.param_count,
      guard_id,
      2,
      cdata);
  JS_FreeValue(ctx, cdata[1]);
  if (JS_IsException(guarded_fn)) {
    clear_pending_js_exception(ctx);
    free_guarded_tvm_entry(ctx, entry);
    return JS_FALSE;
  }
  entry.guarded_fn = JS_DupValue(ctx, guarded_fn);

  // Install guarded trampoline on Ctor.prototype[methodName]
  const int set_rc = JS_SetProperty(ctx, proto, entry.method_atom, guarded_fn); // consumes guarded_fn
  if (set_rc <= 0) {
    if (set_rc < 0) clear_pending_js_exception(ctx);
    free_guarded_tvm_entry(ctx, entry);
    return JS_FALSE;
  }

  g_vm->guarded_tvm_func_ids.insert(static_cast<uint32_t>(slot_id));
  void *ctor_ptr = JS_VALUE_GET_PTR(argv[1]);
  if (entry.is_update) {
    g_vm->guarded_update_by_ctor_ptr[ctor_ptr] = guard_id;
    // Informational non-writable metadata only (runtime dispatch NEVER trusts JS tags)
    if (JS_DefinePropertyValueStr(ctx, argv[1], "__tvmUpdateSlot", JS_NewInt32(ctx, slot_id), JS_PROP_ENUMERABLE) < 0) {
      clear_pending_js_exception(ctx);
    }
    if (JS_DefinePropertyValueStr(ctx, argv[1], "__tvmUpdateGuardId", JS_NewInt32(ctx, guard_id), JS_PROP_ENUMERABLE) < 0) {
      clear_pending_js_exception(ctx);
    }
  }
  if (entry.is_physics) {
    g_vm->guarded_physics_by_ctor_ptr[ctor_ptr] = guard_id;
    if (JS_DefinePropertyValueStr(ctx, argv[1], "__tvmPhysicsSlot", JS_NewInt32(ctx, slot_id), JS_PROP_ENUMERABLE) < 0) {
      clear_pending_js_exception(ctx);
    }
    if (JS_DefinePropertyValueStr(ctx, argv[1], "__tvmPhysicsGuardId", JS_NewInt32(ctx, guard_id), JS_PROP_ENUMERABLE) < 0) {
      clear_pending_js_exception(ctx);
    }
  }
  g_vm->guarded_tvm_entries.push_back(std::move(entry));
  return JS_TRUE;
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
    bool is_vendor);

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
  } else if (magic < 0) {
    // QuickJS JS_NewCFunctionMagic stores `magic` in an int16_t (-32768..32767);
    // encode vendor module indices as negative (-1 - idx) so they never overflow int16_t.
    const size_t vendor_idx = static_cast<size_t>(-1 - magic);
    if (vendor_idx < g_vm->vendor_modules.size()) {
      const std::string &caller_id = g_vm->vendor_modules[vendor_idx].module_id;
      const size_t last_slash = caller_id.rfind('/');
      if (last_slash != std::string::npos) {
        base_dir = caller_id.substr(0, last_slash);
      }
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
      return load_commonjs_module_from_list(ctx, g_vm->modules, it->second, false);
    }
    auto vit = g_vm->vendor_index_by_id.find(cand);
    if (vit != g_vm->vendor_index_by_id.end()) {
      return load_commonjs_module_from_list(ctx, g_vm->vendor_modules, vit->second, true);
    }
  }
  return JS_ThrowReferenceError(ctx, "HotUpdate module not found: %s", spec.c_str());
}

// Each precompiled QuickJS module bytecode evaluates to `function(exports, require, module, __filename, __dirname) { ... }`
JSValue load_commonjs_module_from_list(
    JSContext *ctx,
    std::vector<HotModuleEntry> &mod_list,
    size_t idx,
    bool is_vendor) {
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

  const int req_magic = is_vendor ? (-1 - static_cast<int>(idx)) : static_cast<int>(idx);
  JSValue req_fn = JS_NewCFunctionMagic(
      ctx,
      &qjs_commonjs_require,
      "require",
      1,
      JS_CFUNC_generic_magic,
      req_magic);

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

  // Capture pristine SDK module exports & prototypes right as each defining SDK module finishes,
  // BEFORE returning `final_exports` to any user module!
  if (mod.module_id == "node_modules/godottsx/godot-typed-api.js") {
    capture_trusted_sdk_typed_api(ctx, g_vm, final_exports);
  } else if (mod.module_id == "node_modules/godottsx/behaviour-runtime.js") {
    capture_trusted_sdk_behaviour(ctx, g_vm, final_exports, is_vendor);
  } else if (mod.module_id == "node_modules/godottsx/generated/godot.typed.generated.js") {
    capture_trusted_sdk_generated(ctx, g_vm, final_exports, is_vendor);
  } else if (mod.module_id == "node_modules/godottsx/index.js") {
    capture_trusted_sdk_index(ctx, g_vm, final_exports, is_vendor);
  } else if (mod.module_id == "node_modules/godottsx/godot.js") {
    capture_trusted_sdk_godot_entry(ctx, g_vm, final_exports, is_vendor);
  }

  drain_jobs(ctx);
  return final_exports;
}

JSValue load_commonjs_module_by_index(JSContext *ctx, size_t idx) {
  return load_commonjs_module_from_list(ctx, g_vm->modules, idx, false);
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

JSValue qjs_gd_set_rot3d(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 4) return JS_UNDEFINED;
  int32_t h = 0;
  double x = 0.0, y = 0.0, z = 0.0;
  (void)JS_ToInt32(ctx, &h, argv[0]);
  (void)JS_ToFloat64(ctx, &x, argv[1]);
  (void)JS_ToFloat64(ctx, &y, argv[2]);
  (void)JS_ToFloat64(ctx, &z, argv[3]);
  host_gd_set_rot3d(g_vm, h, static_cast<float>(x), static_cast<float>(y), static_cast<float>(z));
  return JS_UNDEFINED;
}

JSValue qjs_gd_get_pos3d(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 1) return JS_UNDEFINED;
  int32_t h = 0;
  (void)JS_ToInt32(ctx, &h, argv[0]);
  float xyz[3]{};
  host_gd_get_pos3d(g_vm, h, xyz);
  if (argc >= 3) {
    TvBufferView bv;
    int32_t off = 0;
    (void)JS_ToInt32(ctx, &off, argv[2]);
    if (off >= 0 && extract_js_buffer_view(ctx, argv[1], bv) &&
        static_cast<size_t>(off + 3) * sizeof(float) <= bv.byte_length) {
      float *dst = reinterpret_cast<float *>(bv.data) + off;
      dst[0] = xyz[0];
      dst[1] = xyz[1];
      dst[2] = xyz[2];
      return JS_UNDEFINED;
    }
  }
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, xyz[0]));
  JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, xyz[1]));
  JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, xyz[2]));
  return obj;
}

JSValue qjs_gd_get_rot3d(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 1) return JS_UNDEFINED;
  int32_t h = 0;
  (void)JS_ToInt32(ctx, &h, argv[0]);
  float xyz[3]{};
  host_gd_get_rot3d(g_vm, h, xyz);
  if (argc >= 3) {
    TvBufferView bv;
    int32_t off = 0;
    (void)JS_ToInt32(ctx, &off, argv[2]);
    if (off >= 0 && extract_js_buffer_view(ctx, argv[1], bv) &&
        static_cast<size_t>(off + 3) * sizeof(float) <= bv.byte_length) {
      float *dst = reinterpret_cast<float *>(bv.data) + off;
      dst[0] = xyz[0];
      dst[1] = xyz[1];
      dst[2] = xyz[2];
      return JS_UNDEFINED;
    }
  }
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, xyz[0]));
  JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, xyz[1]));
  JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, xyz[2]));
  return obj;
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
uint32_t alloc_qjs_godot_obj_slot(
    DualHotUpdateState *st,
    uint64_t handle,
    uint32_t class_id,
    godot::GodotTSXRuntime *owner_runtime,
    bool owns_ref_handle) {
  uint32_t idx = 0;
  if (st->godot_obj_free_head != 0xffffffffu) {
    idx = st->godot_obj_free_head;
    st->godot_obj_free_head = st->godot_obj_pool[idx].next_free;
  } else {
    idx = static_cast<uint32_t>(st->godot_obj_pool.size());
    st->godot_obj_pool.push_back(QjsGodotObjPoolEntry{});
  }
  QjsGodotObjPoolEntry &e = st->godot_obj_pool[idx];
  e.handle = handle;
  e.class_id = class_id;
  e.owner_runtime = owner_runtime;
  e.owns_ref_handle = owns_ref_handle;
  e.active = true;
  e.next_free = 0xffffffffu;
  return idx;
}

void qjs_godot_obj_finalizer(JSRuntime *rt, JSValue val) {
  (void)rt;
  if (g_vm == nullptr || g_vm->godot_obj_class_id == 0) return;
  void *opaque = JS_GetOpaque(val, g_vm->godot_obj_class_id);
  const uintptr_t raw = reinterpret_cast<uintptr_t>(opaque);
  if (raw == 0) return;
  const uint32_t idx = static_cast<uint32_t>(raw - 1u);
  if (idx >= g_vm->godot_obj_pool.size()) return;
  QjsGodotObjPoolEntry &e = g_vm->godot_obj_pool[idx];
  if (!e.active) return;
  if (e.owns_ref_handle && e.owner_runtime != nullptr && e.handle != 0) {
    godot::godottsx_web_colocated_release_signal_ref_handle(e.owner_runtime, e.handle);
  }
  e.handle = 0;
  e.class_id = 0;
  e.owner_runtime = nullptr;
  e.owns_ref_handle = false;
  e.active = false;
  e.next_free = g_vm->godot_obj_free_head;
  g_vm->godot_obj_free_head = idx;
}

JSValue make_qjs_godot_obj(
    JSContext *ctx,
    uint64_t handle,
    uint32_t class_id,
    godot::GodotTSXRuntime *owner_runtime = nullptr,
    bool owns_ref_handle = false) {
  if (g_vm == nullptr || g_vm->godot_obj_class_id == 0 || handle == 0) {
    return JS_NULL;
  }
  JSValue obj = JS_NewObjectClass(ctx, g_vm->godot_obj_class_id);
  if (JS_IsException(obj)) return obj;
  const uint32_t idx = alloc_qjs_godot_obj_slot(g_vm, handle, class_id, owner_runtime, owns_ref_handle);
  JS_SetOpaque(obj, reinterpret_cast<void *>(static_cast<uintptr_t>(idx + 1u)));
  return obj;
}

godot::QuickJsUnwrapStatus extract_qjs_godot_handle(
    JSContext *ctx,
    JSValueConst val,
    godot::QuickJsPinnedTypedObject &out_pin,
    uint32_t &out_class_id,
    uint64_t &out_handle) {
  out_pin.reset();
  out_class_id = 0;
  out_handle = 0;
  if (g_vm == nullptr) return godot::QuickJsUnwrapStatus::NOT_TYPED_OBJECT;
  const godot::QuickJsUnwrapStatus st = godot::quickjs_pin_typed_godot_object(ctx, val, out_pin);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION || st == godot::QuickJsUnwrapStatus::DISPOSED) {
    return st;
  }
  if (st == godot::QuickJsUnwrapStatus::OK && out_pin.object_handle != 0) {
    out_class_id = out_pin.class_id;
    out_handle = out_pin.object_handle;
    return godot::QuickJsUnwrapStatus::OK;
  }
  if (JS_IsObject(val) && g_vm->godot_obj_class_id != 0) {
    void *opaque = JS_GetOpaque(val, g_vm->godot_obj_class_id);
    const uintptr_t raw = reinterpret_cast<uintptr_t>(opaque);
    if (raw != 0) {
      const uint32_t idx = static_cast<uint32_t>(raw - 1u);
      if (idx < g_vm->godot_obj_pool.size() && g_vm->godot_obj_pool[idx].active &&
          g_vm->godot_obj_pool[idx].handle != 0) {
        out_class_id = g_vm->godot_obj_pool[idx].class_id;
        out_handle = g_vm->godot_obj_pool[idx].handle;
        return godot::QuickJsUnwrapStatus::OK;
      }
      return godot::QuickJsUnwrapStatus::DISPOSED;
    }
  }
  if (JS_IsNumber(val)) {
    int32_t slot = -1;
    if (JS_ToInt32(ctx, &slot, val) == 0 &&
        colocated_lookup_bound_node(g_vm, slot, out_class_id, out_handle)) {
      return godot::QuickJsUnwrapStatus::OK;
    }
  }
  return godot::QuickJsUnwrapStatus::NOT_TYPED_OBJECT;
}

JSValue qjs_godot_obj_get_name(JSContext *ctx, JSValueConst this_val) {
  godot::QuickJsPinnedTypedObject pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK) {
    return JS_NewStringLen(ctx, "", 0);
  }
  char stack_buf[256];
  uint32_t len = 0;
  std::string heap_fallback;
  if (!colocated_gd_get_string_prop(
          g_vm, cid, JSB_PROPERTY_NODE_NAME, handle,
          stack_buf, sizeof(stack_buf), len, heap_fallback)) {
    return JS_NewStringLen(ctx, "", 0);
  }
  if (!heap_fallback.empty()) {
    return JS_NewStringLen(ctx, heap_fallback.data(), heap_fallback.size());
  }
  return JS_NewStringLen(ctx, stack_buf, len);
}

JSValue qjs_godot_obj_get_position(JSContext *ctx, JSValueConst this_val) {
  godot::QuickJsPinnedTypedObject pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK) return JS_UNDEFINED;
  float xyz[3]{};
  (void)colocated_gd_get_vec3_prop(g_vm, cid, JSB_PROPERTY_NODE3D_POSITION, handle, xyz);
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, xyz[0]));
  JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, xyz[1]));
  JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, xyz[2]));
  return obj;
}

JSValue qjs_godot_obj_set_position(JSContext *ctx, JSValueConst this_val, JSValueConst val) {
  godot::QuickJsPinnedTypedObject pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK || !JS_IsObject(val)) return JS_UNDEFINED;
  JSValue vx = JS_GetPropertyStr(ctx, val, "x");
  if (JS_IsException(vx)) return JS_EXCEPTION;
  JSValue vy = JS_GetPropertyStr(ctx, val, "y");
  if (JS_IsException(vy)) { JS_FreeValue(ctx, vx); return JS_EXCEPTION; }
  JSValue vz = JS_GetPropertyStr(ctx, val, "z");
  if (JS_IsException(vz)) { JS_FreeValue(ctx, vx); JS_FreeValue(ctx, vy); return JS_EXCEPTION; }
  double x = 0.0, y = 0.0, z = 0.0;
  const bool conv_ok = JS_ToFloat64(ctx, &x, vx) == 0 &&
      JS_ToFloat64(ctx, &y, vy) == 0 &&
      JS_ToFloat64(ctx, &z, vz) == 0;
  JS_FreeValue(ctx, vx);
  JS_FreeValue(ctx, vy);
  JS_FreeValue(ctx, vz);
  if (!conv_ok) return JS_EXCEPTION;
  (void)colocated_gd_set_vec3_prop(g_vm, cid, JSB_PROPERTY_NODE3D_POSITION, handle, x, y, z);
  return JS_UNDEFINED;
}

JSValue qjs_godot_obj_get_rotation(JSContext *ctx, JSValueConst this_val) {
  godot::QuickJsPinnedTypedObject pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK) return JS_UNDEFINED;
  float xyz[3]{};
  (void)colocated_gd_get_vec3_prop(g_vm, cid, JSB_PROPERTY_NODE3D_ROTATION, handle, xyz);
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, xyz[0]));
  JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, xyz[1]));
  JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, xyz[2]));
  return obj;
}

JSValue qjs_godot_obj_set_rotation(JSContext *ctx, JSValueConst this_val, JSValueConst val) {
  godot::QuickJsPinnedTypedObject pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK || !JS_IsObject(val)) return JS_UNDEFINED;
  JSValue vx = JS_GetPropertyStr(ctx, val, "x");
  if (JS_IsException(vx)) return JS_EXCEPTION;
  JSValue vy = JS_GetPropertyStr(ctx, val, "y");
  if (JS_IsException(vy)) { JS_FreeValue(ctx, vx); return JS_EXCEPTION; }
  JSValue vz = JS_GetPropertyStr(ctx, val, "z");
  if (JS_IsException(vz)) { JS_FreeValue(ctx, vx); JS_FreeValue(ctx, vy); return JS_EXCEPTION; }
  double x = 0.0, y = 0.0, z = 0.0;
  const bool conv_ok = JS_ToFloat64(ctx, &x, vx) == 0 &&
      JS_ToFloat64(ctx, &y, vy) == 0 &&
      JS_ToFloat64(ctx, &z, vz) == 0;
  JS_FreeValue(ctx, vx);
  JS_FreeValue(ctx, vy);
  JS_FreeValue(ctx, vz);
  if (!conv_ok) return JS_EXCEPTION;
  (void)colocated_gd_set_vec3_prop(g_vm, cid, JSB_PROPERTY_NODE3D_ROTATION, handle, x, y, z);
  return JS_UNDEFINED;
}

JSValue colocated_connect_signal_impl(
    JSContext *ctx,
    uint32_t cid,
    uint64_t handle,
    JSValueConst sig_val,
    JSValueConst argc_val,
    JSValueConst fn_val) {
  if (g_vm == nullptr || !JS_IsFunction(ctx, fn_val)) {
    return JS_ThrowTypeError(ctx, "connectSignal requires a function callback");
  }
  godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(g_vm);
  if (reg == nullptr) {
    return JS_ThrowInternalError(ctx, "Godot typed binding registry is not ready");
  }
  godot::Object *receiver = reg->resolve_object_ptr(handle, cid);
  if (receiver == nullptr) {
    return JS_ThrowInternalError(ctx, "Godot object handle is disposed");
  }
  size_t sig_len = 0;
  const char *sig_c = JS_ToCStringLen(ctx, &sig_len, sig_val);
  if (sig_c == nullptr || sig_len == 0) {
    if (sig_c != nullptr) JS_FreeCString(ctx, sig_c);
    return JS_ThrowTypeError(ctx, "connectSignal requires a non-empty signal name");
  }
  std::string sig_str(sig_c, sig_len);
  JS_FreeCString(ctx, sig_c);

  int32_t sig_argc = 0;
  (void)JS_ToInt32(ctx, &sig_argc, argc_val);
  if (sig_argc < 0) sig_argc = 0;
  if (sig_argc > 4) sig_argc = 4;

  // Allocate 1-based slot ID for O(1) dispatch without hash lookup or string alloc.
  if (g_vm->signal_slots.empty()) {
    g_vm->signal_slots.push_back(ColocatedSignalEntry{}); // sentinel 0
  }
  uint32_t slot = 0;
  for (uint32_t i = 1; i < static_cast<uint32_t>(g_vm->signal_slots.size()); ++i) {
    if (!g_vm->signal_slots[i].active) {
      slot = i;
      break;
    }
  }
  if (slot == 0) {
    slot = static_cast<uint32_t>(g_vm->signal_slots.size());
    g_vm->signal_slots.push_back(ColocatedSignalEntry{});
  }

  std::string cb_id = "__qjs_sig_" + std::to_string(slot);
  const uint64_t receiver_obj_id = static_cast<uint64_t>(receiver->get_instance_id());
  const godot::StringName sig_sn(godot::String::utf8(sig_str.c_str(), static_cast<int64_t>(sig_str.size())));
  const godot::String cb_gd = godot::String::utf8(cb_id.c_str(), static_cast<int64_t>(cb_id.size()));
  godot::GodotTSXTypedCallResult cr;
  {
    godot::ScopedColocatedTypedSignalCallableScope callable_scope;
    cr = reg->method_plan_handle_store().connect_signal(receiver, sig_sn, cb_gd, sig_argc);
  }
  if (cr.error != godot::GodotTSXTypedError::OK) {
    return JS_ThrowInternalError(ctx, "Godot connect_signal failed");
  }

  ColocatedSignalEntry &entry = g_vm->signal_slots[slot];
  entry.active = true;
  entry.slot = slot;
  entry.target_handle = handle;
  entry.target_obj_id = receiver_obj_id;
  entry.target_class_id = cid;
  entry.arg_count = sig_argc;
  entry.signal_epoch = g_vm->signal_epoch;
  entry.signal_name = std::move(sig_str);
  entry.callback_id = cb_id;
  entry.fn = JS_DupValue(ctx, fn_val);
  g_vm->signal_slot_by_id[cb_id] = slot;
  ++g_colocated_signal_handler_count;
  return JS_NewStringLen(ctx, cb_id.data(), cb_id.size());
}

void colocated_disconnect_signal_by_id(DualHotUpdateState *st, const std::string &cb_id) {
  if (st == nullptr || cb_id.empty()) return;
  auto it = st->signal_slot_by_id.find(cb_id);
  if (it == st->signal_slot_by_id.end()) return;
  const uint32_t slot = it->second;
  st->signal_slot_by_id.erase(it);
  if (slot < st->signal_slots.size() && st->signal_slots[slot].active) {
    ColocatedSignalEntry &entry = st->signal_slots[slot];
    if (godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st)) {
      godot::Object *receiver = reg->resolve_object_ptr(entry.target_handle, entry.target_class_id);
      if (receiver == nullptr && entry.target_obj_id != 0) {
        receiver = godot::ObjectDB::get_instance(entry.target_obj_id);
      }
      if (receiver != nullptr && entry.signal_epoch != 0ull) {
        godot::ScopedColocatedTypedSignalCallableScope callable_scope(entry.signal_epoch);
        const godot::StringName sig_sn(
            godot::String::utf8(entry.signal_name.c_str(), static_cast<int64_t>(entry.signal_name.size())));
        const godot::String cb_gd =
            godot::String::utf8(entry.callback_id.c_str(), static_cast<int64_t>(entry.callback_id.size()));
        (void)reg->method_plan_handle_store().disconnect_signal(receiver, sig_sn, cb_gd, entry.arg_count);
      }
    }
    if (st->ctx != nullptr) {
      JS_FreeValue(st->ctx, entry.fn);
    }
    entry.fn = JS_UNDEFINED;
    entry.active = false;
    entry.target_handle = 0;
    entry.target_obj_id = 0;
    entry.signal_epoch = 0;
    entry.signal_name.clear();
    entry.callback_id.clear();
    if (g_colocated_signal_handler_count > 0) --g_colocated_signal_handler_count;
  }
}

JSValue qjs_godot_obj_emit_signal(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  if (argc < 2) return JS_FALSE;
  godot::QuickJsPinnedTypedObject recv_pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus recv_st = extract_qjs_godot_handle(ctx, this_val, recv_pin, cid, handle);
  if (recv_st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (recv_st != godot::QuickJsUnwrapStatus::OK) return JS_FALSE;
  size_t sig_len = 0;
  const char *sig_c = JS_ToCStringLen(ctx, &sig_len, argv[0]);
  if (sig_c == nullptr) return JS_EXCEPTION;
  if (sig_len == 0) {
    JS_FreeCString(ctx, sig_c);
    return JS_FALSE;
  }
  godot::QuickJsPinnedTypedObject arg_pin;
  uint32_t arg_cid = 0;
  uint64_t arg_handle = 0;
  const godot::QuickJsUnwrapStatus arg_st = extract_qjs_godot_handle(ctx, argv[1], arg_pin, arg_cid, arg_handle);
  if (arg_st == godot::QuickJsUnwrapStatus::EXCEPTION) {
    JS_FreeCString(ctx, sig_c);
    return JS_EXCEPTION;
  }
  const bool ok = arg_st == godot::QuickJsUnwrapStatus::OK && colocated_gd_emit_signal_obj1(
      g_vm, cid, handle, sig_c, static_cast<uint32_t>(sig_len), arg_cid, arg_handle);
  JS_FreeCString(ctx, sig_c);
  return JS_NewBool(ctx, ok);
}

JSValue qjs_godot_obj_connect_signal(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  if (argc < 3) return JS_ThrowTypeError(ctx, "connectSignal(signalName, argCount, fn)");
  godot::QuickJsPinnedTypedObject recv_pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, this_val, recv_pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK) {
    return JS_ThrowInternalError(ctx, "Invalid Godot object");
  }
  return colocated_connect_signal_impl(ctx, cid, handle, argv[0], argv[1], argv[2]);
}

JSValue qjs_godot_obj_disconnect_signal(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (g_vm == nullptr || argc < 1) return JS_UNDEFINED;
  const char *id_c = JS_ToCString(ctx, argv[0]);
  if (id_c != nullptr) {
    colocated_disconnect_signal_by_id(g_vm, std::string(id_c));
    JS_FreeCString(ctx, id_c);
  }
  return JS_UNDEFINED;
}

JSValue qjs_gd_get_bound_object(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (g_vm == nullptr || argc < 1) return JS_NULL;
  int32_t slot = -1;
  if (JS_ToInt32(ctx, &slot, argv[0]) != 0) return JS_NULL;
  uint32_t cid = 0;
  uint64_t handle = 0;
  if (!colocated_lookup_bound_node(g_vm, slot, cid, handle)) return JS_NULL;
  ensure_colocated_typed_bindings_installed(g_vm);
  if (g_vm->typed_bindings_installed) {
    return make_colocated_sdk_wrapped_object(g_vm, cid, handle, true);
  }
  return make_qjs_godot_obj(ctx, handle, cid);
}

JSValue qjs_gd_get_node_name(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 1) return JS_NewStringLen(ctx, "", 0);
  return qjs_godot_obj_get_name(ctx, argv[0]);
}

JSValue qjs_gd_emit_signal_obj1(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 3) return JS_FALSE;
  godot::QuickJsPinnedTypedObject recv_pin;
  godot::QuickJsPinnedTypedObject arg_pin;
  uint32_t cid = 0, arg_cid = 0;
  uint64_t handle = 0, arg_handle = 0;
  const godot::QuickJsUnwrapStatus recv_st = extract_qjs_godot_handle(ctx, argv[0], recv_pin, cid, handle);
  if (recv_st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (recv_st != godot::QuickJsUnwrapStatus::OK) return JS_FALSE;
  const godot::QuickJsUnwrapStatus arg_st = extract_qjs_godot_handle(ctx, argv[2], arg_pin, arg_cid, arg_handle);
  if (arg_st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (arg_st != godot::QuickJsUnwrapStatus::OK) return JS_FALSE;
  size_t sig_len = 0;
  const char *sig_c = JS_ToCStringLen(ctx, &sig_len, argv[1]);
  if (sig_c == nullptr) return JS_EXCEPTION;
  if (sig_len == 0) {
    JS_FreeCString(ctx, sig_c);
    return JS_FALSE;
  }
  const bool ok = colocated_gd_emit_signal_obj1(
      g_vm, cid, handle, sig_c, static_cast<uint32_t>(sig_len), arg_cid, arg_handle);
  JS_FreeCString(ctx, sig_c);
  return JS_NewBool(ctx, ok);
}

JSValue qjs_gd_connect_signal(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 4) return JS_ThrowTypeError(ctx, "__jb_gd_connect_signal(target, sigName, argCount, fn)");
  godot::QuickJsPinnedTypedObject recv_pin;
  uint32_t cid = 0;
  uint64_t handle = 0;
  const godot::QuickJsUnwrapStatus st = extract_qjs_godot_handle(ctx, argv[0], recv_pin, cid, handle);
  if (st == godot::QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
  if (st != godot::QuickJsUnwrapStatus::OK) {
    return JS_ThrowInternalError(ctx, "Invalid Godot target slot/object");
  }
  return colocated_connect_signal_impl(ctx, cid, handle, argv[1], argv[2], argv[3]);
}

JSValue qjs_gd_disconnect_signal(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  return qjs_godot_obj_disconnect_signal(ctx, JS_UNDEFINED, argc, argv);
}

void ensure_qjs_godot_obj_class(DualHotUpdateState *st) {
  if (st == nullptr || st->rt == nullptr || st->ctx == nullptr || st->godot_obj_class_id != 0) return;
  JS_NewClassID(st->rt, &st->godot_obj_class_id);
  JSClassDef def{};
  def.class_name = "GodotObject";
  def.finalizer = &qjs_godot_obj_finalizer;
  JS_NewClass(st->rt, st->godot_obj_class_id, &def);

  JSContext *ctx = st->ctx;
  JSValue proto = JS_NewObject(ctx);

  {
    JSCFunctionType gt{};
    gt.getter = &qjs_godot_obj_get_name;
    JSValue gfn = JS_NewCFunction2(ctx, gt.generic, "get name", 0, JS_CFUNC_getter, 0);
    JSAtom a = JS_NewAtom(ctx, "name");
    JS_DefinePropertyGetSet(ctx, proto, a, gfn, JS_UNDEFINED, JS_PROP_CONFIGURABLE);
    JS_FreeAtom(ctx, a);
  }
  {
    JSCFunctionType gt{}, stf{};
    gt.getter = &qjs_godot_obj_get_position;
    stf.setter = &qjs_godot_obj_set_position;
    JSValue gfn = JS_NewCFunction2(ctx, gt.generic, "get position", 0, JS_CFUNC_getter, 0);
    JSValue sfn = JS_NewCFunction2(ctx, stf.generic, "set position", 1, JS_CFUNC_setter, 0);
    JSAtom a = JS_NewAtom(ctx, "position");
    JS_DefinePropertyGetSet(ctx, proto, a, gfn, sfn, JS_PROP_CONFIGURABLE);
    JS_FreeAtom(ctx, a);
  }
  {
    JSCFunctionType gt{}, stf{};
    gt.getter = &qjs_godot_obj_get_rotation;
    stf.setter = &qjs_godot_obj_set_rotation;
    JSValue gfn = JS_NewCFunction2(ctx, gt.generic, "get rotation", 0, JS_CFUNC_getter, 0);
    JSValue sfn = JS_NewCFunction2(ctx, stf.generic, "set rotation", 1, JS_CFUNC_setter, 0);
    JSAtom a = JS_NewAtom(ctx, "rotation");
    JS_DefinePropertyGetSet(ctx, proto, a, gfn, sfn, JS_PROP_CONFIGURABLE);
    JS_FreeAtom(ctx, a);
  }
  JS_SetPropertyStr(ctx, proto, "emitSignal", JS_NewCFunction(ctx, &qjs_godot_obj_emit_signal, "emitSignal", 2));
  JS_SetPropertyStr(ctx, proto, "connectSignal", JS_NewCFunction(ctx, &qjs_godot_obj_connect_signal, "connectSignal", 3));
  JS_SetPropertyStr(ctx, proto, "disconnectSignal", JS_NewCFunction(ctx, &qjs_godot_obj_disconnect_signal, "disconnectSignal", 1));

  JS_SetClassProto(ctx, st->godot_obj_class_id, proto);
}

void cleanup_colocated_signal_state(DualHotUpdateState *st) {
  if (st == nullptr) return;
  const uint32_t runtime_id = st->godot_runtime_id != 0u ? st->godot_runtime_id : godottsx_typed_abi_runtime_id();
  if (runtime_id != 0u && st->godot_runtime_id == 0u) {
    st->godot_runtime_id = runtime_id;
  }
  for (size_t i = 1; i < st->signal_slots.size(); ++i) {
    ColocatedSignalEntry &entry = st->signal_slots[i];
    if (!entry.active) continue;
    uint64_t obj_id = entry.target_obj_id;
    if (obj_id == 0) {
      if (godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(st)) {
        godot::Object *receiver = reg->resolve_object_ptr(entry.target_handle, entry.target_class_id);
        if (receiver != nullptr) {
          obj_id = static_cast<uint64_t>(receiver->get_instance_id());
        }
      }
    }
    if (obj_id != 0 && entry.signal_epoch != 0ull && !entry.signal_name.empty() && !entry.callback_id.empty()) {
      g_colocated_residual_host_conns.insert(ColocatedResidualHostConn{
          runtime_id,
          obj_id,
          entry.arg_count,
          entry.signal_epoch,
          entry.signal_name,
          entry.callback_id,
      });
    }
    if (st->ctx != nullptr) {
      JS_FreeValue(st->ctx, entry.fn);
    }
    entry.fn = JS_UNDEFINED;
    entry.active = false;
    entry.target_obj_id = 0;
    entry.signal_epoch = 0;
  }
  st->signal_slots.clear();
  st->signal_slot_by_id.clear();

  for (const auto &obj_kv : st->sdk_signal_host_conns_by_obj_id) {
    const uint64_t target_obj_id = obj_kv.first;
    if (target_obj_id == 0) continue;
    for (const ColocatedSdkHostSignalEntry &entry : obj_kv.second) {
      if (entry.signal_epoch == 0ull) continue;
      g_colocated_residual_host_conns.insert(ColocatedResidualHostConn{
          runtime_id,
          target_obj_id,
          entry.clamped_arg_count,
          entry.signal_epoch,
          entry.signal_name,
          entry.callback_id,
      });
    }
  }
  st->sdk_signal_host_conns_by_obj_id.clear();

  // Immediately revoke the outgoing script generation before draining host connections so
  // external host copies (metadata, relays, deferred queues) become invalid even if cleanup fails.
  godot::godottsx_colocated_signal_invalidate_epoch();
  st->signal_epoch = 0ull;

  const bool host_cleanup_ok = drain_colocated_residual_host_conns(runtime_id);
  for (const ColocatedResidualHostConn &rem : g_colocated_residual_host_conns) {
    st->sdk_signal_host_conns_by_obj_id[rem.target_obj_id].insert(
        ColocatedSdkHostSignalEntry{rem.clamped_arg_count, rem.signal_epoch, rem.signal_name, rem.callback_id});
  }
  st->sdk_signal_cleanup_failures = g_colocated_cleanup_failure_count;
  if (!host_cleanup_ok && !g_colocated_last_cleanup_error.empty()) {
    st->last_error = g_colocated_last_cleanup_error;
  }
  st->sdk_signal_host_prune_threshold = 64u;
  st->last_signal_cleanup_ok = host_cleanup_ok;
  st->sdk_signal_conns_by_cb.clear();
  st->sdk_signal_cbs_by_obj_id.clear();
  st->sdk_signal_prune_threshold = 32u;
  st->sdk_signal_callback_ids.clear();
  g_colocated_signal_handler_count = 0;
  st->colocated_lifecycle_instances.clear();
  g_colocated_lifecycle_count = 0;
  free_colocated_sdk_js_helpers(st);
}

static void clear_colocated_tvm_fn_registry(DualHotUpdateState *st) {
  if (st == nullptr) return;
  if (st->ctx != nullptr) {
    for (JSValue v : st->colocated_tvm_fn_objs) {
      JS_FreeValue(st->ctx, v);
    }
  }
  st->colocated_tvm_fn_objs.clear();
  st->colocated_tvm_fn_slot_by_ptr.clear();
  st->colocated_tvm_fn_epoch = 0u;
}

static bool resolve_colocated_proven_tvm_lifecycle_slot(
    JSContext *ctx,
    DualHotUpdateState *st,
    JSValue inst,
    JSAtom method_atom,
    int32_t &out_slot,
    uint32_t &out_epoch) {
  out_slot = -1;
  out_epoch = 0u;
  if (ctx == nullptr || st == nullptr ||
      st->colocated_tvm_fn_epoch == 0u ||
      st->colocated_tvm_fn_epoch != st->reload_epoch ||
      st->colocated_tvm_fn_slot_by_ptr.empty() ||
      !JS_IsObject(inst) || JS_IsProxy(inst)) {
    return false;
  }
  JSValue cur = JS_DupValue(ctx, inst);
  bool resolved = false;
  for (int hop = 0; hop < 32; ++hop) {
    if (!JS_IsObject(cur) || JS_IsProxy(cur)) break;
    ScopedJsPropDesc desc(ctx);
    const int q = desc.query(cur, method_atom);
    if (q < 0) {
      break;
    }
    if (q > 0) {
      if ((desc.desc.flags & JS_PROP_GETSET) == 0 && JS_IsObject(desc.desc.value)) {
        auto fit = st->colocated_tvm_fn_slot_by_ptr.find(JS_VALUE_GET_PTR(desc.desc.value));
        if (fit != st->colocated_tvm_fn_slot_by_ptr.end()) {
          const uint32_t slot = fit->second;
          if (slot < st->tvm.functions.size() &&
              st->guarded_tvm_func_ids.find(slot) == st->guarded_tvm_func_ids.end()) {
            const TvFunction &tv_fn = st->tvm.functions[slot];
            const bool sig_ok =
                !tv_fn.code.empty() &&
                tv_fn.param_count <= 1u &&
                (tv_fn.param_count == 0u ||
                 tv_fn.param_kinds[0] == TV_PARAM_F64 ||
                 tv_fn.param_kinds[0] == TV_PARAM_I32 ||
                 tv_fn.param_kinds[0] == TV_PARAM_BOOL);
            if (sig_ok) {
              bool uses_guarded_only_op = false;
              for (uint64_t insn : tv_fn.code) {
                if (static_cast<uint8_t>(insn & 0xffu) == static_cast<uint8_t>(TV_OP_GD_CALL_1_VEC2_EX)) {
                  uses_guarded_only_op = true;
                  break;
                }
              }
              if (!uses_guarded_only_op) {
                out_slot = static_cast<int32_t>(slot);
                out_epoch = st->colocated_tvm_fn_epoch;
                resolved = true;
              }
            }
          }
        }
      }
      // Stop on the first own property (whether proven TVM, JS override, getter, or stale function).
      break;
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      clear_pending_js_exception(ctx);
      cur = JS_UNDEFINED;
      break;
    }
    cur = next;
  }
  JS_FreeValue(ctx, cur);
  return resolved;
}
#endif

void cleanup_vendor_bundle_state(DualHotUpdateState *st) {
  if (st == nullptr) return;
  free_trusted_sdk_bundle_tier(st, false, true);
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  cleanup_colocated_signal_state(st);
#endif
  free_guarded_tvm_entries(st);
  free_trusted_sdk_bundle_tier(st, true, false);
  if (st->ctx != nullptr) {
    for (auto &kv : st->instances) {
      JS_FreeValue(st->ctx, kv.second.js_instance);
      JS_FreeValue(st->ctx, kv.second.bound_owner_js);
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  clear_colocated_tvm_fn_registry(st);
  st->colocated_tvm_param_modes.clear();
#else
  st->standalone_tvm_param_modes.clear();
#endif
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  // Keep previous epoch's CFunctionData refs alive until all new ones are allocated so no
  // recycled heap address can collide during table installation, then free them immediately.
  std::vector<JSValue> prev_tvm_fn_objs;
  prev_tvm_fn_objs.swap(st->colocated_tvm_fn_objs);
  st->colocated_tvm_fn_slot_by_ptr.clear();
  st->colocated_tvm_fn_epoch = st->reload_epoch;
  st->colocated_tvm_fn_objs.reserve(st->tvm.functions.size());
  st->colocated_tvm_fn_slot_by_ptr.reserve(st->tvm.functions.size());
  compute_colocated_tvm_param_modes(st);
  JSValue epoch_val = JS_NewUint32(ctx, st->reload_epoch);
  if (JS_IsException(epoch_val)) {
    clear_pending_js_exception(ctx);
    epoch_val = JS_UNDEFINED;
  }
#else
  compute_standalone_tvm_param_modes(st);
  JSValue epoch_val = JS_NewUint32(ctx, st->reload_epoch);
#endif
  for (size_t i = 0; i < st->tvm.functions.size(); ++i) {
    const TvFunction &fn = st->tvm.functions[i];
    if (fn.code.empty()) continue;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (JS_IsUndefined(epoch_val) || i > 0x7fffffffu) continue;
    JSValue cfn = JS_NewCFunctionData(
        ctx,
        &qjs_tvm_trampoline,
        fn.param_count,
        static_cast<int>(i),
        1,
        &epoch_val);
    if (JS_IsException(cfn)) {
      clear_pending_js_exception(ctx);
      continue;
    }
    st->colocated_tvm_fn_objs.push_back(JS_DupValue(ctx, cfn));
    st->colocated_tvm_fn_slot_by_ptr[JS_VALUE_GET_PTR(cfn)] = static_cast<uint32_t>(i);
#else
    JSValue cfn = JS_NewCFunctionData(
        ctx,
        &qjs_tvm_trampoline_standalone,
        fn.param_count,
        static_cast<int>(i),
        1,
        &epoch_val);
#endif
    JS_SetPropertyUint32(ctx, fn_table, static_cast<uint32_t>(i), cfn);
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  for (JSValue old_fn : prev_tvm_fn_objs) {
    JS_FreeValue(ctx, old_fn);
  }
#endif
  JS_FreeValue(ctx, epoch_val);
  JS_SetPropertyStr(ctx, global, "__jb_tvm_fns", fn_table);
  JS_SetPropertyStr(ctx, global, "__jb_gd_set_pos3d", JS_NewCFunction(ctx, &qjs_gd_set_pos3d, "__jb_gd_set_pos3d", 4));
  JS_SetPropertyStr(ctx, global, "__jb_gd_get_pos3d", JS_NewCFunction(ctx, &qjs_gd_get_pos3d, "__jb_gd_get_pos3d", 3));
  JS_SetPropertyStr(ctx, global, "__jb_gd_set_rot3d", JS_NewCFunction(ctx, &qjs_gd_set_rot3d, "__jb_gd_set_rot3d", 4));
  JS_SetPropertyStr(ctx, global, "__jb_gd_get_rot3d", JS_NewCFunction(ctx, &qjs_gd_get_rot3d, "__jb_gd_get_rot3d", 3));
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  ensure_qjs_godot_obj_class(st);
  JS_SetPropertyStr(ctx, global, "__jb_gd_get_bound_object", JS_NewCFunction(ctx, &qjs_gd_get_bound_object, "__jb_gd_get_bound_object", 1));
  JS_SetPropertyStr(ctx, global, "__jb_gd_get_node_name", JS_NewCFunction(ctx, &qjs_gd_get_node_name, "__jb_gd_get_node_name", 1));
  JS_SetPropertyStr(ctx, global, "__jb_gd_emit_signal_obj1", JS_NewCFunction(ctx, &qjs_gd_emit_signal_obj1, "__jb_gd_emit_signal_obj1", 3));
  JS_SetPropertyStr(ctx, global, "__jb_gd_connect_signal", JS_NewCFunction(ctx, &qjs_gd_connect_signal, "__jb_gd_connect_signal", 4));
  JS_SetPropertyStr(ctx, global, "__jb_gd_disconnect_signal", JS_NewCFunction(ctx, &qjs_gd_disconnect_signal, "__jb_gd_disconnect_signal", 1));
#endif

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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (!g_colocated_residual_host_conns.empty()) {
    const uint32_t fallback_rid = g_vm != nullptr ? g_vm->godot_runtime_id : 0u;
    if (!drain_colocated_residual_host_conns(fallback_rid)) {
      if (g_vm != nullptr) {
        g_vm->last_error = g_colocated_last_cleanup_error;
        g_vm->last_signal_cleanup_ok = false;
        g_vm->sdk_signal_cleanup_failures = g_colocated_cleanup_failure_count;
      }
      return -12;
    }
  }
#endif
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
    g_vm->atom_node_handle = JS_NewAtom(g_vm->ctx, "__nodeHandle");
    g_vm->atom_owner = JS_NewAtom(g_vm->ctx, "owner");
    g_vm->atom_node = JS_NewAtom(g_vm->ctx, "node");
    g_vm->atom_get_native_node = JS_NewAtom(g_vm->ctx, "getNativeNode");
    g_vm->atom_get_direct_native_object = JS_NewAtom(g_vm->ctx, "getDirectNativeObject");
    g_vm->atom_call_direct_typed_method = JS_NewAtom(g_vm->ctx, "callDirectTypedMethod");
    g_vm->atom_get_direct_typed_property = JS_NewAtom(g_vm->ctx, "getDirectTypedProperty");
    g_vm->atom_get_typed_property = JS_NewAtom(g_vm->ctx, "getTypedProperty");
    g_vm->atom_set_typed_property = JS_NewAtom(g_vm->ctx, "setTypedProperty");
    g_vm->atom_native_object = JS_NewAtom(g_vm->ctx, "nativeObject");
    g_vm->atom_call_by_id = JS_NewAtom(g_vm->ctx, "__godottsxCallById");
    g_vm->atom_get_property = JS_NewAtom(g_vm->ctx, "getProperty");
    g_vm->atom_set_property = JS_NewAtom(g_vm->ctx, "setProperty");
    g_vm->atom_prototype = JS_NewAtom(g_vm->ctx, "prototype");
    g_vm->atom_vector2 = JS_NewAtom(g_vm->ctx, "Vector2");
    g_vm->atom_x = JS_NewAtom(g_vm->ctx, "x");
    g_vm->atom_y = JS_NewAtom(g_vm->ctx, "y");
    g_vm->atom_map = JS_NewAtom(g_vm->ctx, "map");
    g_vm->atom_process = JS_NewAtom(g_vm->ctx, "_process");
    g_vm->atom_physics_process = JS_NewAtom(g_vm->ctx, "_physics_process");
    {
      JSValue global = JS_GetGlobalObject(g_vm->ctx);
      JSValue sym_ctor = JS_GetPropertyStr(g_vm->ctx, global, "Symbol");
      if (JS_IsObject(sym_ctor)) {
        JSValue sym_hi = JS_GetPropertyStr(g_vm->ctx, sym_ctor, "hasInstance");
        if (JS_IsSymbol(sym_hi)) {
          g_vm->atom_has_instance = JS_ValueToAtom(g_vm->ctx, sym_hi);
        }
        JS_FreeValue(g_vm->ctx, sym_hi);
      }
      JS_FreeValue(g_vm->ctx, sym_ctor);
      // Install guarded TVM binders once as non-writable, non-configurable globals so user code cannot forge/replace them.
      if (JS_DefinePropertyValueStr(
              g_vm->ctx,
              global,
              "__jb_tvm_wrap_guarded",
              JS_NewCFunction(g_vm->ctx, &qjs_tvm_wrap_guarded, "__jb_tvm_wrap_guarded", 5),
              0) < 0) {
        clear_pending_js_exception(g_vm->ctx);
      }
      if (JS_DefinePropertyValueStr(
              g_vm->ctx,
              global,
              "__jb_tvm_bind_guarded",
              JS_NewCFunction(g_vm->ctx, &qjs_tvm_bind_guarded, "__jb_tvm_bind_guarded", 14),
              0) < 0) {
        clear_pending_js_exception(g_vm->ctx);
      }
      JS_FreeValue(g_vm->ctx, global);
    }
    capture_js_intrinsics_snapshot(g_vm);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    ensure_qjs_godot_obj_class(g_vm);
    ensure_colocated_typed_bindings_installed(g_vm);
#endif
  }
  const size_t cap = node_table_capacity > 0 ? static_cast<size_t>(node_table_capacity) : 16384u;
  if (g_vm->node_pos3d_table.size() < cap * 3u) {
    g_vm->node_pos3d_table.assign(cap * 3u, 0.0f);
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (godot::godottsx_colocated_signal_active_epoch() == 0ull) {
    g_vm->signal_epoch = godot::godottsx_colocated_signal_begin_epoch();
  } else if (g_vm->signal_epoch == 0ull) {
    g_vm->signal_epoch = godot::godottsx_colocated_signal_active_epoch();
  }
#endif
  return 0;
}

void jb_hu_run_gc() {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm != nullptr) {
    prune_all_dead_colocated_sdk_signal_objects(g_vm);
  }
#endif
  if (g_vm != nullptr && g_vm->rt != nullptr) {
    JS_RunGC(g_vm->rt);
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm != nullptr) {
    if (godot::GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(g_vm)) {
      (void)reg->variant_cells().flush_release_queue_at_safepoint();
    }
  }
#endif
}

void jb_hu_dispose() {
  if (g_vm == nullptr) return;
  cleanup_vm_bundle_state(g_vm);
  cleanup_vendor_bundle_state(g_vm);
  free_trusted_sdk_context_tier(g_vm);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm->ctx != nullptr) {
    for (JSValue &pinned : g_vm->transient_tvm_pinned_values) {
      JS_FreeValue(g_vm->ctx, pinned);
    }
  }
  g_vm->transient_tvm_pinned_values.clear();
  g_vm->transient_tvm_godot_handles.clear();
  g_vm->godot_node_handles.clear();
  g_vm->bound_godot_node_count = 0;
  godot::set_quickjs_colocated_signal_hook(nullptr);
  godot::set_quickjs_colocated_object_disposed_hook(nullptr);
  if (g_vm->ctx != nullptr) {
    godot::dispose_quickjs_typed_array_intrinsics(g_vm->ctx);
  }
  godot::GodotTSXTypedBindingRegistry *bound_reg = g_vm->typed_bindings_registry;
  g_vm->typed_bindings_installed = false;
  g_vm->typed_bindings_registry = nullptr;
#endif
  if (g_vm->ctx != nullptr) {
    if (g_vm->atom_jb_inst_id != JS_ATOM_NULL) {
      JS_FreeAtom(g_vm->ctx, g_vm->atom_jb_inst_id);
      g_vm->atom_jb_inst_id = JS_ATOM_NULL;
    }
    auto free_atom_slot = [](JSContext *c, JSAtom &a) {
      if (a != JS_ATOM_NULL) { JS_FreeAtom(c, a); a = JS_ATOM_NULL; }
    };
    free_atom_slot(g_vm->ctx, g_vm->atom_node_handle);
    free_atom_slot(g_vm->ctx, g_vm->atom_owner);
    free_atom_slot(g_vm->ctx, g_vm->atom_node);
    free_atom_slot(g_vm->ctx, g_vm->atom_get_native_node);
    free_atom_slot(g_vm->ctx, g_vm->atom_get_direct_native_object);
    free_atom_slot(g_vm->ctx, g_vm->atom_call_direct_typed_method);
    free_atom_slot(g_vm->ctx, g_vm->atom_get_direct_typed_property);
    free_atom_slot(g_vm->ctx, g_vm->atom_get_typed_property);
    free_atom_slot(g_vm->ctx, g_vm->atom_set_typed_property);
    free_atom_slot(g_vm->ctx, g_vm->atom_native_object);
    free_atom_slot(g_vm->ctx, g_vm->atom_call_by_id);
    free_atom_slot(g_vm->ctx, g_vm->atom_get_property);
    free_atom_slot(g_vm->ctx, g_vm->atom_set_property);
    free_atom_slot(g_vm->ctx, g_vm->atom_prototype);
    free_atom_slot(g_vm->ctx, g_vm->atom_vector2);
    free_atom_slot(g_vm->ctx, g_vm->atom_x);
    free_atom_slot(g_vm->ctx, g_vm->atom_y);
    free_atom_slot(g_vm->ctx, g_vm->atom_map);
    free_atom_slot(g_vm->ctx, g_vm->atom_has_instance);
    free_atom_slot(g_vm->ctx, g_vm->atom_process);
    free_atom_slot(g_vm->ctx, g_vm->atom_physics_process);
    JS_FreeContext(g_vm->ctx);
    g_vm->ctx = nullptr;
  }
  if (g_vm->rt != nullptr) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    godot::dispose_quickjs_typed_godot_bindings(g_vm->rt, bound_reg);
#endif
    JS_FreeRuntime(g_vm->rt);
    g_vm->rt = nullptr;
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (bound_reg != nullptr) {
    (void)bound_reg->variant_cells().flush_release_queue_at_safepoint();
  }
#endif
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm == nullptr && !g_colocated_last_cleanup_error.empty()) {
    return g_colocated_last_cleanup_error.c_str();
  }
#endif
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
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (!g_vm->last_signal_cleanup_ok) {
    for (auto &m : parsed_mods) {
      if (!m.bytecode.empty()) {
        secure_zero(m.bytecode.data(), m.bytecode.size());
      }
    }
    return -12;
  }
  g_vm->signal_epoch = godot::godottsx_colocated_signal_begin_epoch();
  ensure_colocated_typed_bindings_installed(g_vm);
#endif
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

// Decrypts & authenticates a TVM-only (or dual-tier) `.jse` v2 package and installs ONLY its Tier-2 TVM
// bytecode into the active VM without clobbering already-loaded QuickJS modules.
int32_t jb_hu_load_tvm_jse(const uint8_t *jse_bytes, uint32_t jse_len) {
  std::string manifest_str, meta_str;
  std::vector<HotModuleEntry> parsed_mods;
  TvModuleProgram parsed_tvm;
  bool has_tvm = false;
  const int32_t rc = decrypt_and_parse_jse_payload(
      jse_bytes, jse_len, manifest_str, meta_str, parsed_mods, parsed_tvm, has_tvm);
  for (auto &m : parsed_mods) {
    if (!m.bytecode.empty()) {
      secure_zero(m.bytecode.data(), m.bytecode.size());
    }
  }
  if (rc != 0) return rc;
  if (!has_tvm) {
    g_vm->last_error = "E_JSE_TVM_SECTION_MISSING";
    return -10;
  }
  free_guarded_tvm_entries(g_vm);
  g_vm->tvm = std::move(parsed_tvm);
  install_tvm_global_bindings(g_vm);
  return 0;
}

int32_t jb_hu_bind_godot_runtime(uint32_t runtime_id) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm == nullptr) return -1;
  g_vm->godot_runtime_id = runtime_id != 0 ? runtime_id : godottsx_typed_abi_runtime_id();
  ensure_colocated_typed_bindings_installed(g_vm);
  return g_vm->godot_runtime_id != 0 ? 0 : -2;
#else
  (void)runtime_id;
  return -1;
#endif
}

int32_t jb_hu_bind_godot_node_handle(
    int32_t slot,
    uint32_t class_id,
    uint32_t handle_lo,
    uint32_t handle_hi) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm == nullptr || slot < 0 || slot >= 65536) return -1;
  const size_t idx = static_cast<size_t>(slot);
  if (idx >= g_vm->godot_node_handles.size()) {
    g_vm->godot_node_handles.resize(idx + 1u);
  }
  const uint64_t new_handle =
      (static_cast<uint64_t>(handle_hi) << 32u) | static_cast<uint64_t>(handle_lo);
  const bool was_bound = g_vm->godot_node_handles[idx].handle != 0;
  const bool now_bound = new_handle != 0;
  g_vm->godot_node_handles[idx].handle = new_handle;
  g_vm->godot_node_handles[idx].class_id = class_id;
  if (!was_bound && now_bound) ++g_vm->bound_godot_node_count;
  else if (was_bound && !now_bound && g_vm->bound_godot_node_count > 0) --g_vm->bound_godot_node_count;
  return 0;
#else
  (void)slot; (void)class_id; (void)handle_lo; (void)handle_hi;
  return -1;
#endif
}

int32_t jb_hu_clear_godot_node_handles() {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm == nullptr) return -1;
  g_vm->godot_node_handles.clear();
  g_vm->bound_godot_node_count = 0;
  return 0;
#else
  return -1;
#endif
}

uint32_t jb_hu_get_colocated_capabilities() {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint32_t caps = 1u | 2u | 4u | 16u; // 1=colocated QJS+TVM, 2=direct Godot handles, 4=direct signals/lifecycles, 16=full typed SDK bindings
#if GODOTTSX_COLOCATED_DIRECT_PTRCALL
  caps |= 8u; // 8=direct ptrcall fast path (skip Typed ABI encoding)
#endif
#if GODOTTSX_COLOCATED_QJS_FAST_PATH
  caps |= 32u; // 32=colocated QuickJS generic ptrcall fast path
#endif
  return caps;
#else
  return 0u;
#endif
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
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm->bound_godot_node_count > 0) {
    bridge.gd_pos3d_table = nullptr;
    bridge.gd_pos3d_cap = 0;
  } else {
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
  }
#else
  bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
  bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
#endif
  bridge.gd_set_pos3d = &host_gd_set_pos3d;
  bridge.gd_get_pos3d = &host_gd_get_pos3d;
  bridge.gd_set_rot3d = &host_gd_set_rot3d;
  bridge.gd_get_rot3d = &host_gd_get_rot3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;
  attach_generic_godot_tvm_callbacks(bridge);
  TvCallResult res;
  if (!g_vm->tvm.execute(func_id, args_f64, args_i32, nullptr, argc > 4u ? 4u : argc, &bridge, res, 0)) {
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
  TvHostBridge bridge;
  bridge.opaque_ctx = g_vm;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_vm->bound_godot_node_count > 0) {
    bridge.gd_pos3d_table = nullptr;
    bridge.gd_pos3d_cap = 0;
  } else {
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
  }
#else
  bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
  bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
#endif
  bridge.gd_set_pos3d = &host_gd_set_pos3d;
  bridge.gd_get_pos3d = &host_gd_get_pos3d;
  bridge.gd_set_rot3d = &host_gd_set_rot3d;
  bridge.gd_get_rot3d = &host_gd_get_rot3d;
  bridge.gd_call_void_f64 = &host_gd_call_void_f64;
  attach_generic_godot_tvm_callbacks(bridge);
  TvCallResult res;
  return g_vm->tvm.execute(func_id, args_f64, args_i32, bviews, 4u, &bridge, res, 0) ? 0 : -2;
}

static int32_t instantiate_gdclass_internal(
    const char *class_name,
    int32_t node_handle,
    const char *props_json,
    JSValueConst owner_val,
    JSValueConst behaviour_ctx_val,
    bool has_owner_args) {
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

  JSValue ctor_args[2] = { owner_val, behaviour_ctx_val };
  JSValue inst = JS_CallConstructor(ctx, ctor, has_owner_args ? 2 : 0, has_owner_args ? ctor_args : nullptr);
  if (JS_IsException(inst)) {
    JSValue ex = JS_GetException(ctx);
    const char *emsg = JS_ToCString(ctx, ex);
    g_vm->last_error = emsg != nullptr ? emsg : "gdclass_ctor_exception";
    if (emsg != nullptr) JS_FreeCString(ctx, emsg);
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

  // Resolve guarded update/physics entries EXCLUSIVELY from C++-only ctor maps (NEVER trust writable JS tags).
  int32_t fast_upd = -1;
  int32_t fast_phy = -1;
  int32_t fast_upd_guard = -1;
  int32_t fast_phy_guard = -1;
  auto resolve_guarded_ctor_chain = [&](const std::unordered_map<void *, int32_t> &map, JSAtom method_atom) -> int32_t {
    if (map.empty() || !JS_IsObject(ctor) || JS_IsProxy(ctor)) return -1;
    JSValue cur = JS_DupValue(ctx, ctor);
    int32_t found_gid = -1;
    for (int hop = 0; hop < 16; ++hop) {
      if (!JS_IsObject(cur) || JS_IsProxy(cur)) break;
      auto mit = map.find(JS_VALUE_GET_PTR(cur));
      if (mit != map.end()) {
        found_gid = mit->second;
        break;
      }
      // If a subclass prototype defines its own `_process` / `_physics_process`, stop walking up!
      ScopedJsPropDesc pdesc(ctx);
      if (pdesc.query(cur, g_vm->atom_prototype) > 0 &&
          (pdesc.desc.flags & JS_PROP_GETSET) == 0 &&
          JS_IsObject(pdesc.desc.value) &&
          !JS_IsProxy(pdesc.desc.value)) {
        if (!has_own_prop_none(ctx, pdesc.desc.value, method_atom)) {
          break;
        }
      }
      JSValue next = JS_GetPrototype(ctx, cur);
      JS_FreeValue(ctx, cur);
      if (JS_IsException(next)) {
        clear_pending_js_exception(ctx);
        cur = JS_UNDEFINED;
        break;
      }
      cur = next;
    }
    JS_FreeValue(ctx, cur);
    return found_gid;
  };
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint32_t fast_upd_epoch = 0u;
  uint32_t fast_phy_epoch = 0u;
#else
  auto is_guarded_only_tvm_slot = [&](int32_t slot) -> bool {
    if (slot < 0 || static_cast<size_t>(slot) >= g_vm->tvm.functions.size()) return true;
    const uint32_t u = static_cast<uint32_t>(slot);
    if (g_vm->guarded_tvm_func_ids.find(u) != g_vm->guarded_tvm_func_ids.end()) return true;
    for (uint64_t inst : g_vm->tvm.functions[u].code) {
      if (static_cast<uint8_t>(inst & 0xffu) == static_cast<uint8_t>(TV_OP_GD_CALL_1_VEC2_EX)) {
        return true;
      }
    }
    return false;
  };
#endif

  fast_upd_guard = resolve_guarded_ctor_chain(g_vm->guarded_update_by_ctor_ptr, g_vm->atom_process);
  if (fast_upd_guard >= 0 &&
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
      static_cast<size_t>(fast_upd_guard) < g_vm->guarded_tvm_entries.size() &&
      g_vm->guarded_tvm_entries[static_cast<size_t>(fast_upd_guard)].expected_epoch == g_vm->reload_epoch) {
#else
      static_cast<size_t>(fast_upd_guard) < g_vm->guarded_tvm_entries.size()) {
#endif
    fast_upd = static_cast<int32_t>(g_vm->guarded_tvm_entries[static_cast<size_t>(fast_upd_guard)].func_id);
  } else {
    fast_upd_guard = -1;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    // Prove runtime method identity directly against current-epoch TVM bindings (never trust numeric ctor tags).
    (void)resolve_colocated_proven_tvm_lifecycle_slot(
        ctx, g_vm, inst, g_vm->atom_process, fast_upd, fast_upd_epoch);
#else
    JSValue upd_slot = JS_GetPropertyStr(ctx, ctor, "__tvmUpdateSlot");
    if (JS_IsNumber(upd_slot)) {
      int32_t cand = -1;
      if (JS_ToInt32(ctx, &cand, upd_slot) == 0 && !is_guarded_only_tvm_slot(cand)) {
        fast_upd = cand;
      }
    }
    JS_FreeValue(ctx, upd_slot);
#endif
  }

  fast_phy_guard = resolve_guarded_ctor_chain(g_vm->guarded_physics_by_ctor_ptr, g_vm->atom_physics_process);
  if (fast_phy_guard >= 0 &&
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
      static_cast<size_t>(fast_phy_guard) < g_vm->guarded_tvm_entries.size() &&
      g_vm->guarded_tvm_entries[static_cast<size_t>(fast_phy_guard)].expected_epoch == g_vm->reload_epoch) {
#else
      static_cast<size_t>(fast_phy_guard) < g_vm->guarded_tvm_entries.size()) {
#endif
    fast_phy = static_cast<int32_t>(g_vm->guarded_tvm_entries[static_cast<size_t>(fast_phy_guard)].func_id);
  } else {
    fast_phy_guard = -1;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    (void)resolve_colocated_proven_tvm_lifecycle_slot(
        ctx, g_vm, inst, g_vm->atom_physics_process, fast_phy, fast_phy_epoch);
#else
    JSValue phy_slot = JS_GetPropertyStr(ctx, ctor, "__tvmPhysicsSlot");
    if (JS_IsNumber(phy_slot)) {
      int32_t cand = -1;
      if (JS_ToInt32(ctx, &cand, phy_slot) == 0 && !is_guarded_only_tvm_slot(cand)) {
        fast_phy = cand;
      }
    }
    JS_FreeValue(ctx, phy_slot);
#endif
  }
  JS_FreeValue(ctx, ctor);

  const int32_t id = g_vm->next_instance_id++;
  JS_SetPropertyStr(ctx, inst, "__jbInstId", JS_NewInt32(ctx, id));

  ActiveInstanceRecord rec;
  rec.instance_id = id;
  rec.node_handle = node_handle;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  const uint32_t created_epoch = g_vm->reload_epoch;
  rec.created_epoch = created_epoch;
  rec.fast_update_tvm_epoch = fast_upd_epoch;
  rec.fast_physics_tvm_epoch = fast_phy_epoch;
#endif
  rec.js_instance = inst;
  rec.has_bound_owner_js = has_owner_args && JS_IsObject(owner_val);
  rec.bound_owner_js = rec.has_bound_owner_js ? JS_DupValue(ctx, owner_val) : JS_UNDEFINED;
  rec.fast_update_tvm_id = fast_upd;
  rec.fast_physics_tvm_id = fast_phy;
  rec.fast_update_guard_id = fast_upd_guard;
  rec.fast_physics_guard_id = fast_phy_guard;
  g_vm->instances[id] = std::move(rec);

  // Invoke _ready() if defined
  JSValue start_fn = JS_GetPropertyStr(ctx, inst, "_ready");
  if (JS_IsFunction(ctx, start_fn)) {
    JSValue r = JS_Call(ctx, start_fn, inst, 0, nullptr);
    if (JS_IsException(r)) {
      JSValue ex = JS_GetException(ctx);
      const char *emsg = JS_ToCString(ctx, ex);
      g_vm->last_error = emsg != nullptr ? emsg : "ready_exception";
      if (emsg != nullptr) JS_FreeCString(ctx, emsg);
      JS_FreeValue(ctx, ex);
    } else {
      JS_FreeValue(ctx, r);
    }
    drain_jobs(ctx);
  }
  JS_FreeValue(ctx, start_fn);

  // Bind numeric TVM fields into contiguous C++ `fast_fields` slab with live QuickJS getter/setter sync!
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  auto stored_it = g_vm->instances.find(id);
  if (stored_it == g_vm->instances.end() ||
      g_vm->reload_epoch != created_epoch ||
      stored_it->second.created_epoch != created_epoch ||
      !colocated_js_same_obj(stored_it->second.js_instance, inst)) {
    return id;
  }
  // Re-verify unguarded lifecycle bindings after `_ready()` in case `_ready()` overrode methods.
  if (stored_it->second.fast_update_guard_id < 0) {
    (void)resolve_colocated_proven_tvm_lifecycle_slot(
        ctx, g_vm, inst, g_vm->atom_process,
        stored_it->second.fast_update_tvm_id,
        stored_it->second.fast_update_tvm_epoch);
  }
  if (stored_it->second.fast_physics_guard_id < 0) {
    (void)resolve_colocated_proven_tvm_lifecycle_slot(
        ctx, g_vm, inst, g_vm->atom_physics_process,
        stored_it->second.fast_physics_tvm_id,
        stored_it->second.fast_physics_tvm_epoch);
  }
  const size_t atom_count = g_vm->tvm_atoms.size();
  stored_it->second.fast_fields.assign(atom_count, 0.0);
  for (size_t s = 0; s < atom_count; ++s) {
    if (g_vm == nullptr || g_vm->reload_epoch != created_epoch || s >= g_vm->tvm_atoms.size()) break;
    JSAtom field_atom = JS_DupAtom(ctx, g_vm->tvm_atoms[s]);
    JSValue cur = JS_GetProperty(ctx, inst, field_atom);
    if (JS_IsException(cur)) {
      clear_pending_js_exception(ctx);
      JS_FreeAtom(ctx, field_atom);
      continue;
    }
    if (JS_IsNumber(cur)) {
      double dv = 0.0;
      const int to_f64_rc = JS_ToFloat64(ctx, &dv, cur);
      JS_FreeValue(ctx, cur);
      if (to_f64_rc != 0) {
        clear_pending_js_exception(ctx);
        JS_FreeAtom(ctx, field_atom);
        continue;
      }
      if (g_vm == nullptr || g_vm->reload_epoch != created_epoch) {
        JS_FreeAtom(ctx, field_atom);
        return id;
      }
      auto cur_rec_it = g_vm->instances.find(id);
      if (cur_rec_it == g_vm->instances.end() ||
          cur_rec_it->second.created_epoch != created_epoch ||
          !colocated_js_same_obj(cur_rec_it->second.js_instance, inst) ||
          s >= cur_rec_it->second.fast_fields.size()) {
        JS_FreeAtom(ctx, field_atom);
        return id;
      }
      cur_rec_it->second.fast_fields[s] = dv;

      // Privately bind creation-time 32-bit reload_epoch + field slot in CFunctionData so stale
      // descriptors or Reflect.get/set(oldObj, prop, newObj) cannot access new slots or run valueOf.
      auto fast_getter = [](JSContext *gctx, JSValueConst this_val, int /*argc*/, JSValueConst * /*argv*/, int magic, JSValue *func_data) -> JSValue {
        if (g_vm == nullptr || func_data == nullptr) return JS_UNDEFINED;
        uint32_t expected_epoch = 0u;
        if (JS_ToUint32(gctx, &expected_epoch, func_data[0]) != 0 ||
            expected_epoch == 0u ||
            g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        bool has_tag = false;
        int32_t iid = -1;
        int32_t unused_nh = kInvalidTvmObjHandle;
        if (!resolve_colocated_script_instance(gctx, this_val, has_tag, iid, unused_nh)) {
          return JS_EXCEPTION;
        }
        if (iid < 0 || g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        auto fit = g_vm->instances.find(iid);
        if (fit == g_vm->instances.end() ||
            fit->second.created_epoch != expected_epoch ||
            !colocated_js_same_obj(fit->second.js_instance, this_val) ||
            magic < 0 ||
            static_cast<size_t>(magic) >= fit->second.fast_fields.size()) {
          return JS_UNDEFINED;
        }
        return JS_NewFloat64(gctx, fit->second.fast_fields[static_cast<size_t>(magic)]);
      };
      auto fast_setter = [](JSContext *sctx, JSValueConst this_val, int argc, JSValueConst *argv, int magic, JSValue *func_data) -> JSValue {
        if (g_vm == nullptr || func_data == nullptr) return JS_UNDEFINED;
        uint32_t expected_epoch = 0u;
        if (JS_ToUint32(sctx, &expected_epoch, func_data[0]) != 0 ||
            expected_epoch == 0u ||
            g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        bool has_tag = false;
        int32_t iid = -1;
        int32_t unused_nh = kInvalidTvmObjHandle;
        if (!resolve_colocated_script_instance(sctx, this_val, has_tag, iid, unused_nh)) {
          return JS_EXCEPTION;
        }
        if (iid < 0 || g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        JSValueConst val = (argc > 0 && argv != nullptr) ? argv[0] : JS_UNDEFINED;
        double dv2 = 0.0;
        if (JS_ToFloat64(sctx, &dv2, val) != 0) {
          return JS_EXCEPTION;
        }
        if (g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        auto fit = g_vm->instances.find(iid);
        if (fit != g_vm->instances.end() &&
            fit->second.created_epoch == expected_epoch &&
            colocated_js_same_obj(fit->second.js_instance, this_val) &&
            magic >= 0 &&
            static_cast<size_t>(magic) < fit->second.fast_fields.size()) {
          fit->second.fast_fields[static_cast<size_t>(magic)] = dv2;
        }
        return JS_UNDEFINED;
      };

      if (s <= 0x7fffffffu) {
        JSValue epoch_val = JS_NewUint32(ctx, created_epoch);
        if (JS_IsException(epoch_val)) {
          clear_pending_js_exception(ctx);
        } else {
          JSValue getter_fn = JS_NewCFunctionData2(
              ctx, fast_getter, "get_fast", 0, static_cast<int>(s), 1, &epoch_val);
          JSValue setter_fn = JS_NewCFunctionData2(
              ctx, fast_setter, "set_fast", 1, static_cast<int>(s), 1, &epoch_val);
          JS_FreeValue(ctx, epoch_val);
          if (JS_IsException(getter_fn) || JS_IsException(setter_fn)) {
            if (!JS_IsException(getter_fn)) JS_FreeValue(ctx, getter_fn);
            if (!JS_IsException(setter_fn)) JS_FreeValue(ctx, setter_fn);
            clear_pending_js_exception(ctx);
          } else {
            const int del_rc = JS_DeleteProperty(ctx, inst, field_atom, 0);
            if (del_rc < 0) {
              JS_FreeValue(ctx, getter_fn);
              JS_FreeValue(ctx, setter_fn);
              clear_pending_js_exception(ctx);
            } else {
              const int def_rc = JS_DefinePropertyGetSet(
                  ctx,
                  inst,
                  field_atom,
                  getter_fn,
                  setter_fn,
                  JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE);
              if (def_rc < 0) {
                clear_pending_js_exception(ctx);
                JSValue restore_val = JS_NewFloat64(ctx, dv);
                if (!JS_IsException(restore_val)) {
                  if (JS_DefinePropertyValue(ctx, inst, field_atom, restore_val, JS_PROP_C_W_E) < 0) {
                    clear_pending_js_exception(ctx);
                  }
                } else {
                  clear_pending_js_exception(ctx);
                }
              }
            }
          }
        }
      }
      JS_FreeAtom(ctx, field_atom);
    } else {
      JS_FreeValue(ctx, cur);
      JS_FreeAtom(ctx, field_atom);
    }
  }
  if (g_vm == nullptr || g_vm->reload_epoch != created_epoch) {
    return id;
  }
  auto final_rec_it = g_vm->instances.find(id);
  if (final_rec_it == g_vm->instances.end() ||
      final_rec_it->second.created_epoch != created_epoch ||
      !colocated_js_same_obj(final_rec_it->second.js_instance, inst)) {
    return id;
  }
  ActiveInstanceRecord &stored_rec = final_rec_it->second;
#else
  ActiveInstanceRecord &stored_rec = g_vm->instances[id];
  const size_t atom_count = g_vm->tvm_atoms.size();
  stored_rec.fast_fields.assign(atom_count, 0.0);
  for (size_t s = 0; s < atom_count; ++s) {
    JSValue cur = JS_GetProperty(ctx, inst, g_vm->tvm_atoms[s]);
    if (JS_IsNumber(cur)) {
      double dv = 0.0;
      (void)JS_ToFloat64(ctx, &dv, cur);
      stored_rec.fast_fields[s] = dv;

      // Privately bind creation-time 32-bit reload_epoch + field slot in CFunctionData so stale
      // descriptors or Reflect.get/set(oldObj, prop, newObj) cannot access new slots or run valueOf.
      auto fast_getter = [](JSContext *gctx, JSValueConst this_val, int /*argc*/, JSValueConst * /*argv*/, int magic, JSValue *func_data) -> JSValue {
        if (g_vm == nullptr || func_data == nullptr) return JS_UNDEFINED;
        uint32_t expected_epoch = 0u;
        if (JS_ToUint32(gctx, &expected_epoch, func_data[0]) != 0 ||
            expected_epoch == 0u ||
            g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        bool has_tag = false;
        int32_t iid = -1;
        int32_t unused_nh = kInvalidTvmObjHandle;
        if (!resolve_standalone_script_instance(gctx, this_val, has_tag, iid, unused_nh)) {
          return JS_EXCEPTION;
        }
        if (iid < 0 || g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        auto fit = g_vm->instances.find(iid);
        if (fit == g_vm->instances.end() ||
            !standalone_js_same_obj(fit->second.js_instance, this_val) ||
            magic < 0 ||
            static_cast<size_t>(magic) >= fit->second.fast_fields.size()) {
          return JS_UNDEFINED;
        }
        return JS_NewFloat64(gctx, fit->second.fast_fields[static_cast<size_t>(magic)]);
      };
      auto fast_setter = [](JSContext *sctx, JSValueConst this_val, int argc, JSValueConst *argv, int magic, JSValue *func_data) -> JSValue {
        if (g_vm == nullptr || func_data == nullptr) return JS_UNDEFINED;
        uint32_t expected_epoch = 0u;
        if (JS_ToUint32(sctx, &expected_epoch, func_data[0]) != 0 ||
            expected_epoch == 0u ||
            g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        bool has_tag = false;
        int32_t iid = -1;
        int32_t unused_nh = kInvalidTvmObjHandle;
        if (!resolve_standalone_script_instance(sctx, this_val, has_tag, iid, unused_nh)) {
          return JS_EXCEPTION;
        }
        if (iid < 0 || g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        JSValueConst val = (argc > 0 && argv != nullptr) ? argv[0] : JS_UNDEFINED;
        double dv2 = 0.0;
        if (JS_ToFloat64(sctx, &dv2, val) != 0) {
          return JS_EXCEPTION;
        }
        if (g_vm == nullptr || g_vm->reload_epoch != expected_epoch) {
          return JS_UNDEFINED;
        }
        auto fit = g_vm->instances.find(iid);
        if (fit != g_vm->instances.end() &&
            standalone_js_same_obj(fit->second.js_instance, this_val) &&
            magic >= 0 &&
            static_cast<size_t>(magic) < fit->second.fast_fields.size()) {
          fit->second.fast_fields[static_cast<size_t>(magic)] = dv2;
        }
        return JS_UNDEFINED;
      };

      if (s <= 0x7fffffffu) {
        JSValue epoch_val = JS_NewUint32(ctx, g_vm->reload_epoch);
        if (JS_IsException(epoch_val)) {
          clear_pending_js_exception(ctx);
        } else {
          JSValue getter_fn = JS_NewCFunctionData2(
              ctx, fast_getter, "get_fast", 0, static_cast<int>(s), 1, &epoch_val);
          JSValue setter_fn = JS_NewCFunctionData2(
              ctx, fast_setter, "set_fast", 1, static_cast<int>(s), 1, &epoch_val);
          JS_FreeValue(ctx, epoch_val);
          if (JS_IsException(getter_fn) || JS_IsException(setter_fn)) {
            if (!JS_IsException(getter_fn)) JS_FreeValue(ctx, getter_fn);
            if (!JS_IsException(setter_fn)) JS_FreeValue(ctx, setter_fn);
            clear_pending_js_exception(ctx);
          } else {
            const int del_rc = JS_DeleteProperty(ctx, inst, g_vm->tvm_atoms[s], 0);
            if (del_rc < 0) {
              JS_FreeValue(ctx, getter_fn);
              JS_FreeValue(ctx, setter_fn);
              clear_pending_js_exception(ctx);
            } else {
              const int def_rc = JS_DefinePropertyGetSet(
                  ctx,
                  inst,
                  g_vm->tvm_atoms[s],
                  getter_fn,
                  setter_fn,
                  JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE);
              if (def_rc < 0) {
                clear_pending_js_exception(ctx);
                JSValue restore_val = JS_NewFloat64(ctx, dv);
                if (!JS_IsException(restore_val)) {
                  if (JS_DefinePropertyValue(ctx, inst, g_vm->tvm_atoms[s], restore_val, JS_PROP_C_W_E) < 0) {
                    clear_pending_js_exception(ctx);
                  }
                } else {
                  clear_pending_js_exception(ctx);
                }
              }
            }
          }
        }
      }
    }
    JS_FreeValue(ctx, cur);
  }
#endif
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

// Instantiate a hot-updated `@gdclass` class and bind its optional Tier-2 fast `_process` / `_physics_process` slots!
int32_t jb_hu_instantiate_gdclass(const char *class_name, int32_t node_handle, const char *props_json) {
  return instantiate_gdclass_internal(class_name, node_handle, props_json, JS_UNDEFINED, JS_UNDEFINED, false);
}

// High-speed per-frame _process(delta): automatically executes Tier-2 C++ Register/SIMD slot if available!
int32_t jb_hu_tick_instance_n(int32_t instance_id, double delta, int32_t ticks) {
  if (g_vm == nullptr || g_vm->ctx == nullptr || ticks <= 0) return -1;
  auto it = g_vm->instances.find(instance_id);
  if (it == g_vm->instances.end()) return -2;
  JB_P3_DIAG_INC(instance_tick_calls);
  JB_P3_DIAG_ADD(instance_tick_requested_ticks, ticks);
  ActiveInstanceRecord &rec = it->second;

  if (rec.fast_update_guard_id >= 0) {
    JSContext *ctx = g_vm->ctx;
    const double af[1] = {delta};
    const int32_t ai[1] = {static_cast<int32_t>(delta)};
    TvCallResult res;
    for (int32_t t = 0; t < ticks; ++t) {
      // Re-lookup before EVERY tick to handle mid-batch destruction, reload, or mutation cleanly!
      auto cur_it = g_vm->instances.find(instance_id);
      if (cur_it == g_vm->instances.end()) return -2;
      ActiveInstanceRecord &cur_rec = cur_it->second;
      const int32_t gid = cur_rec.fast_update_guard_id;
      bool guard_ok = false;
      int32_t v_iid = -1;
      int32_t v_nh = -1;
      uint32_t fid = 0;
      if (gid >= 0 && static_cast<size_t>(gid) < g_vm->guarded_tvm_entries.size()) {
        const GuardedTvmEntry &gentry = g_vm->guarded_tvm_entries[static_cast<size_t>(gid)];
        if (gentry.func_id < g_vm->tvm.functions.size() &&
            verify_guarded_class_instance(ctx, g_vm, gentry, cur_rec.js_instance, v_iid, v_nh)) {
          guard_ok = true;
          fid = gentry.func_id;
        }
      }
      if (guard_ok) {
        JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_TVM);
        JB_P3_DIAG_INC(instance_tick_tvm_direct_ticks);
        JSValue this_copy = cur_rec.js_instance;
        TvHostBridge bridge;
        bridge.opaque_ctx = g_vm;
        bridge.opaque_this = &this_copy;
        bridge.self_node_handle = v_nh;
        bridge.fast_this_fields = cur_rec.fast_fields.empty() ? nullptr : cur_rec.fast_fields.data();
        bridge.fast_this_count = static_cast<uint32_t>(cur_rec.fast_fields.size());
        bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
        bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
        bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
        if (g_vm->bound_godot_node_count > 0) {
          bridge.gd_pos3d_table = nullptr;
          bridge.gd_pos3d_cap = 0;
        } else {
          bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
          bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
        }
#else
        bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
        bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
#endif
        bridge.get_this_f64 = &host_get_this_f64;
        bridge.set_this_f64 = &host_set_this_f64;
        bridge.get_this_i32 = &host_get_this_i32;
        bridge.set_this_i32 = &host_set_this_i32;
        bridge.gd_set_pos3d = &host_gd_set_pos3d;
        bridge.gd_get_pos3d = &host_gd_get_pos3d;
        bridge.gd_set_rot3d = &host_gd_set_rot3d;
        bridge.gd_get_rot3d = &host_gd_get_rot3d;
        bridge.gd_call_void_f64 = &host_gd_call_void_f64;
        attach_generic_godot_tvm_callbacks(bridge);
        if (!g_vm->tvm.execute(fid, af, ai, nullptr, 1u, &bridge, res, 0)) {
          JB_P3_DIAG_INC(instance_tick_traps);
          g_vm->last_error = format_tvm_trap_token(g_vm->tvm.last_trap);
          return -3;
        }
      } else {
        // Guard failed BEFORE tick `t` executed: run tick `t` via QuickJS without replaying `0..t-1`.
        JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_QJS);
        JB_P3_DIAG_INC(instance_tick_guard_fallbacks);
        JB_P3_DIAG_INC(instance_tick_qjs_ticks);
        JSValue inst_copy = JS_DupValue(ctx, cur_rec.js_instance);
        JSValue upd_fn = JS_GetProperty(ctx, inst_copy, g_vm->atom_process);
        if (JS_IsException(upd_fn)) {
          JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
          JSValue ex = JS_GetException(ctx);
          const char *emsg = JS_ToCString(ctx, ex);
          g_vm->last_error = emsg != nullptr ? emsg : "process_getter_exception";
          if (emsg != nullptr) JS_FreeCString(ctx, emsg);
          JS_FreeValue(ctx, ex);
          JS_FreeValue(ctx, inst_copy);
          return -4;
        }
        if (JS_IsFunction(ctx, upd_fn)) {
          JSValue arg = JS_NewFloat64(ctx, delta);
          JSValue r = JS_Call(ctx, upd_fn, inst_copy, 1, &arg);
          JS_FreeValue(ctx, arg);
          if (JS_IsException(r)) {
            JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
            JSValue ex = JS_GetException(ctx);
            const char *emsg = JS_ToCString(ctx, ex);
            g_vm->last_error = emsg != nullptr ? emsg : "process_call_exception";
            if (emsg != nullptr) JS_FreeCString(ctx, emsg);
            JS_FreeValue(ctx, ex);
            JS_FreeValue(ctx, upd_fn);
            JS_FreeValue(ctx, inst_copy);
            return -4;
          }
          JS_FreeValue(ctx, r);
          if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
        }
        JS_FreeValue(ctx, upd_fn);
        JS_FreeValue(ctx, inst_copy);
      }
    }
    return 0;
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  int32_t remaining_ticks = ticks;
#endif
  if (rec.fast_update_tvm_id >= 0 &&
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
      rec.created_epoch == g_vm->reload_epoch &&
      rec.fast_update_tvm_epoch != 0u &&
      rec.fast_update_tvm_epoch == g_vm->reload_epoch &&
#endif
      static_cast<size_t>(rec.fast_update_tvm_id) < g_vm->tvm.functions.size()) {
    JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_TVM);
    JSValue this_copy = rec.js_instance;
    TvHostBridge bridge;
    bridge.opaque_ctx = g_vm;
    bridge.opaque_this = &this_copy;
    bridge.self_node_handle = rec.node_handle;
    bridge.fast_this_fields = rec.fast_fields.empty() ? nullptr : rec.fast_fields.data();
    bridge.fast_this_count = static_cast<uint32_t>(rec.fast_fields.size());
    bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
    bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
    bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (g_vm->bound_godot_node_count > 0) {
      bridge.gd_pos3d_table = nullptr;
      bridge.gd_pos3d_cap = 0;
    } else {
      bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
      bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
    }
#else
    bridge.gd_pos3d_table = g_vm->node_pos3d_table.empty() ? nullptr : g_vm->node_pos3d_table.data();
    bridge.gd_pos3d_cap = static_cast<uint32_t>(g_vm->node_pos3d_table.size() / 3u);
#endif
    bridge.get_this_f64 = &host_get_this_f64;
    bridge.set_this_f64 = &host_set_this_f64;
    bridge.get_this_i32 = &host_get_this_i32;
    bridge.set_this_i32 = &host_set_this_i32;
    bridge.gd_set_pos3d = &host_gd_set_pos3d;
    bridge.gd_get_pos3d = &host_gd_get_pos3d;
    bridge.gd_set_rot3d = &host_gd_set_rot3d;
    bridge.gd_get_rot3d = &host_gd_get_rot3d;
    bridge.gd_call_void_f64 = &host_gd_call_void_f64;
    attach_generic_godot_tvm_callbacks(bridge);

    const double af[1] = {delta};
    const int32_t ai[1] = {static_cast<int32_t>(delta)};
    TvCallResult res;
    const uint32_t fid = static_cast<uint32_t>(rec.fast_update_tvm_id);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    const uint32_t expected_epoch = rec.fast_update_tvm_epoch;
    bool fell_back_mid_batch = false;
#endif
    for (int32_t t = 0; t < ticks; ++t) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
      if (t > 0) {
        if (g_vm == nullptr || g_vm->reload_epoch != expected_epoch || fid >= g_vm->tvm.functions.size()) {
          remaining_ticks = ticks - t;
          fell_back_mid_batch = true;
          break;
        }
        auto cur_it = g_vm->instances.find(instance_id);
        if (cur_it == g_vm->instances.end()) return -2;
        ActiveInstanceRecord &cur_rec = cur_it->second;
        if (cur_rec.created_epoch != expected_epoch || cur_rec.fast_update_tvm_epoch != expected_epoch) {
          remaining_ticks = ticks - t;
          fell_back_mid_batch = true;
          break;
        }
        this_copy = cur_rec.js_instance;
        bridge.self_node_handle = cur_rec.node_handle;
        bridge.fast_this_fields = cur_rec.fast_fields.empty() ? nullptr : cur_rec.fast_fields.data();
        bridge.fast_this_count = static_cast<uint32_t>(cur_rec.fast_fields.size());
        bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
        bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
        bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
      }
#endif
      JB_P3_DIAG_INC(instance_tick_tvm_direct_ticks);
      if (!g_vm->tvm.execute(fid, af, ai, nullptr, 1u, &bridge, res, 0)) {
        JB_P3_DIAG_INC(instance_tick_traps);
        g_vm->last_error = format_tvm_trap_token(g_vm->tvm.last_trap);
        return -3;
      }
    }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (!fell_back_mid_batch) {
      return 0;
    }
#else
    return 0;
#endif
  }

  JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_QJS);
  JSContext *ctx = g_vm->ctx;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  for (int32_t t = 0; t < remaining_ticks; ++t) {
#else
  for (int32_t t = 0; t < ticks; ++t) {
#endif
    auto cur_it = g_vm->instances.find(instance_id);
    if (cur_it == g_vm->instances.end()) return -2;
    JB_P3_DIAG_INC(instance_tick_qjs_ticks);
    JSValue inst_copy = JS_DupValue(ctx, cur_it->second.js_instance);
    JSValue upd_fn = JS_GetProperty(ctx, inst_copy, g_vm->atom_process);
    if (JS_IsException(upd_fn)) {
      JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
      JSValue ex = JS_GetException(ctx);
      const char *emsg = JS_ToCString(ctx, ex);
      g_vm->last_error = emsg != nullptr ? emsg : "process_getter_exception";
      if (emsg != nullptr) JS_FreeCString(ctx, emsg);
      JS_FreeValue(ctx, ex);
      JS_FreeValue(ctx, inst_copy);
      return -4;
    }
    if (JS_IsFunction(ctx, upd_fn)) {
      JSValue arg = JS_NewFloat64(ctx, delta);
      JSValue r = JS_Call(ctx, upd_fn, inst_copy, 1, &arg);
      JS_FreeValue(ctx, arg);
      if (JS_IsException(r)) {
        JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
        JSValue ex = JS_GetException(ctx);
        const char *emsg = JS_ToCString(ctx, ex);
        g_vm->last_error = emsg != nullptr ? emsg : "process_call_exception";
        if (emsg != nullptr) JS_FreeCString(ctx, emsg);
        JS_FreeValue(ctx, ex);
        JS_FreeValue(ctx, upd_fn);
        JS_FreeValue(ctx, inst_copy);
        return -4;
      }
      JS_FreeValue(ctx, r);
      if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
    }
    JS_FreeValue(ctx, upd_fn);
    JS_FreeValue(ctx, inst_copy);
  }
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
  JB_P3_DIAG_INC(instance_call_json_calls);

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
  JB_P3_DIAG_INC(module_export_calls);
  JB_P3_DIAG_SCOPE(LAYER_MODULE_EXPORT);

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

#if defined(GODOTTSX_P3_DIAG_COUNTERS) && GODOTTSX_P3_DIAG_COUNTERS
int32_t jb_hu_p3_diag_control(int32_t action) {
  if (action == 0) {
    godottsx::p3diag::set_mode(0u);
  } else if (action == 1) {
    godottsx::p3diag::set_mode(1u);
  } else if (action == 2) {
    godottsx::p3diag::set_mode(2u);
  } else if (action == 3) {
    godottsx::p3diag::reset();
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  } else if (action == 10) {
    g_diag_fail_signal_cleanup = true;
  } else if (action == 11) {
    g_diag_fail_signal_cleanup = false;
  } else if (action == 12) {
    if (g_colocated_residual_host_conns.empty()) {
      g_colocated_cleanup_failure_count = 0u;
      g_colocated_last_cleanup_error.clear();
      if (g_vm != nullptr) {
        g_vm->sdk_signal_cleanup_failures = 0u;
      }
    }
#endif
  }
  return static_cast<int32_t>(godottsx::p3diag::state().mode);
}

const char *jb_hu_p3_diag_json() {
  static std::string s_diag_json;
  s_diag_json = godottsx::p3diag::to_json();
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (!s_diag_json.empty() && s_diag_json.back() == '}') {
    size_t sdk_cb_ids = 0;
    size_t sdk_tracked_cbs = 0;
    size_t sdk_tracked_conns = 0;
    size_t sdk_tracked_objs = 0;
    size_t sdk_cached_num = 0;
    size_t sdk_cached_str = 0;
    size_t sdk_host_conns = 0;
    size_t sdk_host_objs = 0;
    size_t sdk_pending_host_cleanup = 0;
    const size_t sdk_residual_host_conns = g_colocated_residual_host_conns.size();
    const uint32_t sdk_callable_live = godot::godottsx_colocated_signal_callable_live_count();
    const uint32_t sdk_cleanup_failures = g_colocated_cleanup_failure_count;
    if (g_vm != nullptr) {
      sdk_cb_ids = g_vm->sdk_signal_callback_ids.size();
      sdk_tracked_cbs = g_vm->sdk_signal_conns_by_cb.size();
      for (const auto &kv : g_vm->sdk_signal_conns_by_cb) {
        sdk_tracked_conns += kv.second.size();
      }
      sdk_tracked_objs = g_vm->sdk_signal_cbs_by_obj_id.size();
      for (const JSValue &v : g_vm->sdk_signal_fn_by_num_id) {
        if (!JS_IsUndefined(v)) ++sdk_cached_num;
      }
      sdk_cached_str = g_vm->sdk_signal_fn_by_str_id.size();
      sdk_host_objs = g_vm->sdk_signal_host_conns_by_obj_id.size();
      for (const auto &obj_kv : g_vm->sdk_signal_host_conns_by_obj_id) {
        sdk_host_conns += obj_kv.second.size();
        for (const ColocatedSdkHostSignalEntry &e : obj_kv.second) {
          bool active = false;
          auto cit = g_vm->sdk_signal_conns_by_cb.find(e.callback_id);
          if (cit != g_vm->sdk_signal_conns_by_cb.end()) {
            ColocatedSdkSignalConnKey k{obj_kv.first, e.clamped_arg_count, e.signal_name};
            active = (cit->second.find(k) != cit->second.end());
          }
          if (!active) ++sdk_pending_host_cleanup;
        }
      }
    }
    s_diag_json.pop_back();
    s_diag_json +=
        ",\"colocatedSignalHandlerCount\":" + std::to_string(g_colocated_signal_handler_count) +
        ",\"sdkSignalCallbackIds\":" + std::to_string(sdk_cb_ids) +
        ",\"sdkSignalTrackedCallbackCount\":" + std::to_string(sdk_tracked_cbs) +
        ",\"sdkSignalTrackedConnCount\":" + std::to_string(sdk_tracked_conns) +
        ",\"sdkSignalTrackedObjectCount\":" + std::to_string(sdk_tracked_objs) +
        ",\"sdkSignalCachedNumFnCount\":" + std::to_string(sdk_cached_num) +
        ",\"sdkSignalCachedStrFnCount\":" + std::to_string(sdk_cached_str) +
        ",\"sdkSignalHostConnCount\":" + std::to_string(sdk_host_conns) +
        ",\"sdkSignalHostObjectCount\":" + std::to_string(sdk_host_objs) +
        ",\"sdkSignalPendingHostCleanupCount\":" + std::to_string(sdk_pending_host_cleanup) +
        ",\"sdkSignalResidualHostConnCount\":" + std::to_string(sdk_residual_host_conns) +
        ",\"sdkSignalCallableLiveCount\":" + std::to_string(sdk_callable_live) +
        ",\"sdkSignalCleanupFailureCount\":" + std::to_string(sdk_cleanup_failures) + "}";
  }
#endif
  return s_diag_json.c_str();
}
#endif

} // extern "C"

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
namespace godot {

bool godottsx_web_colocated_has_signal_handlers() noexcept {
  const bool active_vm = g_colocated_signal_handler_count > 0 &&
      g_vm != nullptr &&
      g_vm->ctx != nullptr &&
      g_vm->signal_epoch != 0ull &&
      g_vm->signal_epoch == godottsx_colocated_signal_active_epoch();
  return active_vm || !g_colocated_residual_blocked_cb_ids.empty();
}

static JSValue colocated_variant_to_jsvalue(
    JSContext *ctx,
    GodotTSXRuntime *runtime,
    const Variant &v) {
  switch (v.get_type()) {
    case Variant::NIL:
      return JS_NULL;
    case Variant::BOOL:
      return JS_NewBool(ctx, static_cast<bool>(v));
    case Variant::INT: {
      const int64_t iv = static_cast<int64_t>(v);
      if (iv >= -2147483648LL && iv <= 2147483647LL) {
        return JS_NewInt32(ctx, static_cast<int32_t>(iv));
      }
      return JS_NewFloat64(ctx, static_cast<double>(iv));
    }
    case Variant::FLOAT:
      return JS_NewFloat64(ctx, static_cast<double>(v));
    case Variant::STRING:
    case Variant::STRING_NAME:
    case Variant::NODE_PATH: {
      const String s = v;
      char stack_buf[256];
      const GDExtensionInt utf8_len = ::godot::gdextension_interface::string_to_utf8_chars(
          s._native_ptr(), stack_buf, static_cast<GDExtensionInt>(sizeof(stack_buf)));
      if (utf8_len >= 0 && static_cast<size_t>(utf8_len) <= sizeof(stack_buf)) {
        return JS_NewStringLen(ctx, stack_buf, static_cast<size_t>(utf8_len));
      }
      const CharString cs = s.utf8();
      return JS_NewStringLen(ctx, cs.get_data(), static_cast<size_t>(cs.length()));
    }
    case Variant::VECTOR3: {
      const Vector3 vec = v;
      JSValue obj = JS_NewObject(ctx);
      JS_SetPropertyStr(ctx, obj, "x", JS_NewFloat64(ctx, vec.x));
      JS_SetPropertyStr(ctx, obj, "y", JS_NewFloat64(ctx, vec.y));
      JS_SetPropertyStr(ctx, obj, "z", JS_NewFloat64(ctx, vec.z));
      return obj;
    }
    case Variant::OBJECT: {
      Object *obj = v;
      if (obj == nullptr) return JS_NULL;
      uint32_t class_id = 0;
      bool is_ref = false;
      const uint64_t handle =
          godottsx_web_colocated_acquire_signal_object_handle(runtime, obj, &class_id, &is_ref);
      if (handle == 0) return JS_NULL;
      return make_qjs_godot_obj(ctx, handle, class_id, runtime, is_ref);
    }
    default:
      return JS_UNDEFINED;
  }
}

bool godottsx_web_colocated_try_dispatch_signal(
    GodotTSXRuntime *runtime,
    const String &callback_id,
    const String &signal_name,
    const Variant *const *arg_ptrs,
    int64_t arg_count) {
  (void)signal_name;
  const bool has_live_vm = (g_colocated_signal_handler_count > 0 &&
      g_vm != nullptr &&
      g_vm->ctx != nullptr &&
      g_vm->signal_epoch != 0ull &&
      g_vm->signal_epoch == godottsx_colocated_signal_active_epoch());
  if (!has_live_vm && g_colocated_residual_blocked_cb_ids.empty()) {
    return false;
  }

  // Zero-allocation stack UTF-8 extraction for O(1) SDK & legacy signal callback lookup.
  char id_buf[96];
  const GDExtensionInt id_len = ::godot::gdextension_interface::string_to_utf8_chars(
      callback_id._native_ptr(), id_buf, static_cast<GDExtensionInt>(sizeof(id_buf) - 1u));
  if (id_len <= 0 || static_cast<size_t>(id_len) >= sizeof(id_buf)) {
    return false;
  }
  id_buf[id_len] = '\0';

  if (!g_colocated_residual_blocked_cb_ids.empty() &&
      g_colocated_residual_blocked_cb_ids.find(std::string(id_buf, static_cast<size_t>(id_len))) !=
          g_colocated_residual_blocked_cb_ids.end()) {
    // Defense-in-depth: never dispatch a callback ID whose prior-generation host cleanup failed,
    // even if the old VM was already disposed (g_vm == nullptr).
    return true;
  }
  if (!has_live_vm) {
    return false;
  }

  if (g_vm->godot_runtime_id == 0 && runtime != nullptr) {
    g_vm->godot_runtime_id = godottsx_web_colocated_get_runtime_id(runtime);
  }

  // First check fast direct SDK signal callback table (O(1) stack-parsed numeric ID, zero JS Map.get / string alloc).
  if (!g_vm->sdk_signal_callback_ids.empty()) {
    JSContext *ctx = g_vm->ctx;
    JSValue direct_cb = JS_UNDEFINED;
    uint32_t sdk_num_id = 0;
    if (parse_sdk_signal_num_id(id_buf, static_cast<size_t>(id_len), sdk_num_id)) {
      if (sdk_num_id < g_vm->sdk_signal_fn_by_num_id.size() &&
          JS_IsFunction(ctx, g_vm->sdk_signal_fn_by_num_id[sdk_num_id])) {
        direct_cb = JS_DupValue(ctx, g_vm->sdk_signal_fn_by_num_id[sdk_num_id]);
      }
    } else if (!g_vm->sdk_signal_fn_by_str_id.empty()) {
      auto sit = g_vm->sdk_signal_fn_by_str_id.find(std::string(id_buf, static_cast<size_t>(id_len)));
      if (sit != g_vm->sdk_signal_fn_by_str_id.end() && JS_IsFunction(ctx, sit->second)) {
        direct_cb = JS_DupValue(ctx, sit->second);
      }
    }

    if (JS_IsFunction(ctx, direct_cb)) {
      JB_P3_DIAG_INC(qjs_signal_dispatch);
      GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(g_vm);
      const int argc = arg_count <= 0 ? 0 : (arg_count > 16 ? 16 : static_cast<int>(arg_count));
      JSValue ret = JS_UNDEFINED;
      if (argc == 0) {
        ret = JS_Call(ctx, direct_cb, JS_UNDEFINED, 0, nullptr);
      } else if (argc == 1) {
        const Variant &v0 = (arg_ptrs != nullptr && arg_ptrs[0] != nullptr) ? *arg_ptrs[0] : Variant();
        JSValue js_a0 = godot::quickjs_variant_to_js_value(ctx, reg, v0);
        ret = JS_Call(ctx, direct_cb, JS_UNDEFINED, 1, &js_a0);
        JS_FreeValue(ctx, js_a0);
      } else {
        JSValue call_args[16];
        for (int i = 0; i < argc; ++i) {
          const Variant &v = (arg_ptrs != nullptr && arg_ptrs[i] != nullptr) ? *arg_ptrs[i] : Variant();
          call_args[i] = godot::quickjs_variant_to_js_value(ctx, reg, v);
        }
        ret = JS_Call(ctx, direct_cb, JS_UNDEFINED, argc, call_args);
        for (int i = 0; i < argc; ++i) {
          JS_FreeValue(ctx, call_args[i]);
        }
      }
      JS_FreeValue(ctx, direct_cb);
      if (JS_IsException(ret)) {
        JSValue ex = JS_GetException(ctx);
        const char *emsg = JS_ToCString(ctx, ex);
        g_vm->last_error = emsg != nullptr ? emsg : "colocated_sdk_signal_exception";
        if (emsg != nullptr) JS_FreeCString(ctx, emsg);
        JS_FreeValue(ctx, ex);
      } else {
        JS_FreeValue(ctx, ret);
      }
      if (JS_IsJobPending(g_vm->rt)) {
        drain_jobs(ctx);
      }
      return true;
    }

    const std::string id_str(id_buf, static_cast<size_t>(id_len));
    if (g_vm->sdk_signal_callback_ids.find(id_str) != g_vm->sdk_signal_callback_ids.end()) {
      ensure_colocated_typed_bindings_installed(g_vm);
      refresh_colocated_sdk_js_helpers(g_vm);
      GodotTSXTypedBindingRegistry *reg = colocated_resolve_registry(g_vm);
      const int argc = arg_count <= 0 ? 0 : (arg_count > 16 ? 16 : static_cast<int>(arg_count));
      JSValue cb_id_val = JS_NewStringLen(ctx, id_buf, static_cast<size_t>(id_len));
      JSValue ret = JS_UNDEFINED;
      if (argc == 0 && JS_IsFunction(ctx, g_vm->fn_dispatch_sdk_sig0)) {
        JSValue fn = JS_DupValue(ctx, g_vm->fn_dispatch_sdk_sig0);
        ret = JS_Call(ctx, fn, JS_UNDEFINED, 1, &cb_id_val);
        JS_FreeValue(ctx, fn);
      } else if (argc == 1 && JS_IsFunction(ctx, g_vm->fn_dispatch_sdk_sig1)) {
        const Variant &v0 = (arg_ptrs != nullptr && arg_ptrs[0] != nullptr) ? *arg_ptrs[0] : Variant();
        JSValue js_a0 = godot::quickjs_variant_to_js_value(ctx, reg, v0);
        JSValue call_args[2] = { cb_id_val, js_a0 };
        JSValue fn = JS_DupValue(ctx, g_vm->fn_dispatch_sdk_sig1);
        ret = JS_Call(ctx, fn, JS_UNDEFINED, 2, call_args);
        JS_FreeValue(ctx, fn);
        JS_FreeValue(ctx, js_a0);
      } else if (JS_IsFunction(ctx, g_vm->fn_dispatch_sdk_sigN)) {
        JSValue args_arr = JS_NewArray(ctx);
        for (int i = 0; i < argc; ++i) {
          const Variant &v = (arg_ptrs != nullptr && arg_ptrs[i] != nullptr) ? *arg_ptrs[i] : Variant();
          JS_SetPropertyUint32(ctx, args_arr, static_cast<uint32_t>(i), godot::quickjs_variant_to_js_value(ctx, reg, v));
        }
        JSValue call_args[2] = { cb_id_val, args_arr };
        JSValue fn = JS_DupValue(ctx, g_vm->fn_dispatch_sdk_sigN);
        ret = JS_Call(ctx, fn, JS_UNDEFINED, 2, call_args);
        JS_FreeValue(ctx, fn);
        JS_FreeValue(ctx, args_arr);
      }
      JS_FreeValue(ctx, cb_id_val);
      if (JS_IsException(ret)) {
        JSValue ex = JS_GetException(ctx);
        const char *emsg = JS_ToCString(ctx, ex);
        g_vm->last_error = emsg != nullptr ? emsg : "colocated_sdk_signal_exception";
        if (emsg != nullptr) JS_FreeCString(ctx, emsg);
        JS_FreeValue(ctx, ex);
      } else {
        JS_FreeValue(ctx, ret);
      }
      if (JS_IsJobPending(g_vm->rt)) {
        drain_jobs(ctx);
      }
      return true;
    }
  }

  uint32_t slot = 0;
  // Fast prefix parse: "__qjs_sig_<digits>" (length >= 11)
  if (id_len >= 11 &&
      id_buf[0] == '_' && id_buf[1] == '_' && id_buf[2] == 'q' &&
      std::memcmp(id_buf, "__qjs_sig_", 10) == 0) {
    uint32_t parsed = 0;
    bool ok = true;
    for (GDExtensionInt i = 10; i < id_len; ++i) {
      const char ch = id_buf[i];
      if (ch < '0' || ch > '9') {
        ok = false;
        break;
      }
      parsed = parsed * 10u + static_cast<uint32_t>(ch - '0');
    }
    if (ok && parsed > 0 && parsed < g_vm->signal_slots.size() && g_vm->signal_slots[parsed].active) {
      slot = parsed;
    }
  }
  if (slot == 0) {
    auto it = g_vm->signal_slot_by_id.find(std::string(id_buf, static_cast<size_t>(id_len)));
    if (it == g_vm->signal_slot_by_id.end()) {
      return false;
    }
    slot = it->second;
    if (slot == 0 || slot >= g_vm->signal_slots.size() || !g_vm->signal_slots[slot].active) {
      return false;
    }
  }

  if (g_vm->godot_runtime_id == 0 && runtime != nullptr) {
    g_vm->godot_runtime_id = godottsx_web_colocated_get_runtime_id(runtime);
  }

  JSContext *ctx = g_vm->ctx;
  // Dup callback before JS_Call so re-entrant disconnectSignal cannot free it mid-call.
  JSValue fn = JS_DupValue(ctx, g_vm->signal_slots[slot].fn);
  JB_P3_DIAG_INC(qjs_signal_dispatch);
  const int argc = arg_count <= 0 ? 0 : (arg_count > 16 ? 16 : static_cast<int>(arg_count));
  JSValue js_args[16];
  for (int i = 0; i < argc; ++i) {
    const Variant &v = (arg_ptrs != nullptr && arg_ptrs[i] != nullptr) ? *arg_ptrs[i] : Variant();
    js_args[i] = colocated_variant_to_jsvalue(ctx, runtime, v);
  }

  JSValue ret = JS_Call(ctx, fn, JS_UNDEFINED, argc, argc > 0 ? js_args : nullptr);
  for (int i = 0; i < argc; ++i) {
    JS_FreeValue(ctx, js_args[i]);
  }
  JS_FreeValue(ctx, fn);

  if (JS_IsException(ret)) {
    JSValue ex = JS_GetException(ctx);
    const char *emsg = JS_ToCString(ctx, ex);
    g_vm->last_error = emsg != nullptr ? emsg : "colocated_signal_exception";
    if (emsg != nullptr) JS_FreeCString(ctx, emsg);
    JS_FreeValue(ctx, ex);
  } else {
    JS_FreeValue(ctx, ret);
  }
  if (JS_IsJobPending(g_vm->rt)) {
    drain_jobs(ctx);
  }
  return true;
}

bool godottsx_web_colocated_try_direct_start(
    const void *instance_ptr,
    const char *class_name_utf8,
    int32_t class_name_len,
    uint32_t typed_class_id,
    uint64_t typed_object_handle) {
  if (instance_ptr == nullptr || class_name_utf8 == nullptr || class_name_len <= 0 ||
      g_vm == nullptr || g_vm->ctx == nullptr || g_vm->modules.empty()) {
    return false;
  }
  JSContext *ctx = g_vm->ctx;
  std::string cname(class_name_utf8, static_cast<size_t>(class_name_len));
  JSValue global = JS_GetGlobalObject(ctx);
  JSValue reg = JS_GetPropertyStr(ctx, global, "__jb_gdclasses");
  JSValue ctor = JS_GetPropertyStr(ctx, reg, cname.c_str());
  JS_FreeValue(ctx, reg);
  JS_FreeValue(ctx, global);
  if (!JS_IsFunction(ctx, ctor)) {
    JS_FreeValue(ctx, ctor);
    return false;
  }
  JS_FreeValue(ctx, ctor);

  // Bind Godot object handle to a dedicated node slot so the hot-update @gdclass can access it directly.
  const int32_t slot = static_cast<int32_t>(g_vm->godot_node_handles.size());
  (void)jb_hu_bind_godot_node_handle(
      slot,
      typed_class_id,
      static_cast<uint32_t>(typed_object_handle & 0xffffffffull),
      static_cast<uint32_t>(typed_object_handle >> 32u));

  ensure_colocated_typed_bindings_installed(g_vm);
  refresh_colocated_sdk_js_helpers(g_vm);

  JSValue sdk_owner = g_vm->typed_bindings_installed
      ? make_colocated_sdk_wrapped_object(g_vm, typed_class_id, typed_object_handle, true)
      : make_qjs_godot_obj(ctx, typed_object_handle, typed_class_id);
  JSValue behaviour_ctx = JS_UNDEFINED;
  if (JS_IsFunction(ctx, g_vm->fn_create_behaviour_context)) {
    JSValue res = JS_Call(ctx, g_vm->fn_create_behaviour_context, JS_UNDEFINED, 0, nullptr);
    if (!JS_IsException(res)) {
      behaviour_ctx = res;
    } else {
      JSValue ex = JS_GetException(ctx);
      JS_FreeValue(ctx, ex);
    }
  }

  const int32_t inst_id = instantiate_gdclass_internal(
      cname.c_str(), slot, "", sdk_owner, behaviour_ctx, true);
  JS_FreeValue(ctx, sdk_owner);
  JS_FreeValue(ctx, behaviour_ctx);
  if (inst_id <= 0) {
    (void)jb_hu_bind_godot_node_handle(slot, 0, 0, 0);
    return false;
  }
  g_vm->colocated_lifecycle_instances[instance_ptr] = inst_id;
  ++g_colocated_lifecycle_count;
  return true;
}

bool godottsx_web_colocated_try_direct_tick(
    const void *instance_ptr,
    int32_t method_id,
    double delta) {
  if (g_colocated_lifecycle_count == 0 || instance_ptr == nullptr || g_vm == nullptr || g_vm->ctx == nullptr) {
    return false;
  }
  auto it = g_vm->colocated_lifecycle_instances.find(instance_ptr);
  if (it == g_vm->colocated_lifecycle_instances.end()) {
    return false;
  }
  const int32_t inst_id = it->second;
  if (method_id == 2) {
    JB_P3_DIAG_INC(direct_lifecycle_ticks);
    // Return true whenever this colocated instance was dispatched (including JS exception rc==-4
    // or TVM trap rc==-3) so the host Godot runtime never double-dispatches `_process` on error.
    const int32_t rc = jb_hu_tick_instance(inst_id, delta);
    return rc != -2;
  }
  if (method_id == 3) {
    auto rec_it = g_vm->instances.find(inst_id);
    if (rec_it == g_vm->instances.end()) return false;
    JB_P3_DIAG_INC(direct_lifecycle_physics_ticks);
    ActiveInstanceRecord &rec = rec_it->second;
    if (rec.fast_physics_guard_id >= 0) {
      JSContext *ctx = g_vm->ctx;
      const int32_t gid = rec.fast_physics_guard_id;
      int32_t v_iid = -1;
      int32_t v_nh = -1;
      if (gid >= 0 && static_cast<size_t>(gid) < g_vm->guarded_tvm_entries.size()) {
        const GuardedTvmEntry &gentry = g_vm->guarded_tvm_entries[static_cast<size_t>(gid)];
        if (gentry.func_id < g_vm->tvm.functions.size() &&
            verify_guarded_class_instance(ctx, g_vm, gentry, rec.js_instance, v_iid, v_nh)) {
          JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_TVM);
          JB_P3_DIAG_INC(instance_tick_tvm_direct_ticks);
          JSValue this_copy = rec.js_instance;
          TvHostBridge bridge;
          bridge.opaque_ctx = g_vm;
          bridge.opaque_this = &this_copy;
          bridge.self_node_handle = v_nh;
          bridge.fast_this_fields = rec.fast_fields.empty() ? nullptr : rec.fast_fields.data();
          bridge.fast_this_count = static_cast<uint32_t>(rec.fast_fields.size());
          bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
          bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
          bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
          bridge.gd_pos3d_table = nullptr;
          bridge.gd_pos3d_cap = 0;
          bridge.get_this_f64 = &host_get_this_f64;
          bridge.set_this_f64 = &host_set_this_f64;
          bridge.get_this_i32 = &host_get_this_i32;
          bridge.set_this_i32 = &host_set_this_i32;
          bridge.gd_set_pos3d = &host_gd_set_pos3d;
          bridge.gd_get_pos3d = &host_gd_get_pos3d;
          bridge.gd_set_rot3d = &host_gd_set_rot3d;
          bridge.gd_get_rot3d = &host_gd_get_rot3d;
          bridge.gd_call_void_f64 = &host_gd_call_void_f64;
          attach_generic_godot_tvm_callbacks(bridge);
          const double af[1] = {delta};
          const int32_t ai[1] = {static_cast<int32_t>(delta)};
          TvCallResult res;
          if (!g_vm->tvm.execute(gentry.func_id, af, ai, nullptr, 1u, &bridge, res, 0)) {
            JB_P3_DIAG_INC(instance_tick_traps);
            g_vm->last_error = format_tvm_trap_token(g_vm->tvm.last_trap);
          }
          return true;
        }
      }
      JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_QJS);
      JB_P3_DIAG_INC(instance_tick_guard_fallbacks);
      JB_P3_DIAG_INC(instance_tick_qjs_ticks);
      JSValue inst_copy = JS_DupValue(ctx, rec.js_instance);
      JSValue fn = JS_GetProperty(ctx, inst_copy, g_vm->atom_physics_process);
      if (!JS_IsException(fn) && JS_IsFunction(ctx, fn)) {
        JSValue arg = JS_NewFloat64(ctx, delta);
        JSValue r = JS_Call(ctx, fn, inst_copy, 1, &arg);
        JS_FreeValue(ctx, arg);
        if (JS_IsException(r)) {
          JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
          JSValue ex = JS_GetException(ctx);
          const char *emsg = JS_ToCString(ctx, ex);
          g_vm->last_error = emsg != nullptr ? emsg : "physics_process_call_exception";
          if (emsg != nullptr) JS_FreeCString(ctx, emsg);
          JS_FreeValue(ctx, ex);
        } else {
          JS_FreeValue(ctx, r);
        }
        if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
      } else if (JS_IsException(fn)) {
        JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
        JSValue ex = JS_GetException(ctx);
        const char *emsg = JS_ToCString(ctx, ex);
        g_vm->last_error = emsg != nullptr ? emsg : "physics_process_getter_exception";
        if (emsg != nullptr) JS_FreeCString(ctx, emsg);
        JS_FreeValue(ctx, ex);
      }
      JS_FreeValue(ctx, fn);
      JS_FreeValue(ctx, inst_copy);
      return true;
    }
    if (rec.fast_physics_tvm_id >= 0 &&
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
        rec.created_epoch == g_vm->reload_epoch &&
        rec.fast_physics_tvm_epoch != 0u &&
        rec.fast_physics_tvm_epoch == g_vm->reload_epoch &&
#endif
        static_cast<size_t>(rec.fast_physics_tvm_id) < g_vm->tvm.functions.size()) {
      JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_TVM);
      JB_P3_DIAG_INC(instance_tick_tvm_direct_ticks);
      JSValue this_copy = rec.js_instance;
      TvHostBridge bridge;
      bridge.opaque_ctx = g_vm;
      bridge.opaque_this = &this_copy;
      bridge.self_node_handle = rec.node_handle;
      bridge.fast_this_fields = rec.fast_fields.empty() ? nullptr : rec.fast_fields.data();
      bridge.fast_this_count = static_cast<uint32_t>(rec.fast_fields.size());
      bridge.fast_obj_fields_table = g_vm->fast_obj_fields_ptrs.empty() ? nullptr : g_vm->fast_obj_fields_ptrs.data();
      bridge.fast_obj_counts_table = g_vm->fast_obj_counts.empty() ? nullptr : g_vm->fast_obj_counts.data();
      bridge.fast_obj_table_cap = static_cast<uint32_t>(g_vm->fast_obj_fields_ptrs.size());
      bridge.gd_pos3d_table = nullptr;
      bridge.gd_pos3d_cap = 0;
      bridge.get_this_f64 = &host_get_this_f64;
      bridge.set_this_f64 = &host_set_this_f64;
      bridge.get_this_i32 = &host_get_this_i32;
      bridge.set_this_i32 = &host_set_this_i32;
      bridge.gd_set_pos3d = &host_gd_set_pos3d;
      bridge.gd_get_pos3d = &host_gd_get_pos3d;
      bridge.gd_set_rot3d = &host_gd_set_rot3d;
      bridge.gd_get_rot3d = &host_gd_get_rot3d;
      bridge.gd_call_void_f64 = &host_gd_call_void_f64;
      attach_generic_godot_tvm_callbacks(bridge);
      const double af[1] = {delta};
      const int32_t ai[1] = {static_cast<int32_t>(delta)};
      TvCallResult res;
      if (!g_vm->tvm.execute(static_cast<uint32_t>(rec.fast_physics_tvm_id), af, ai, nullptr, 1u, &bridge, res, 0)) {
        JB_P3_DIAG_INC(instance_tick_traps);
        g_vm->last_error = format_tvm_trap_token(g_vm->tvm.last_trap);
      }
      return true;
    }
    JB_P3_DIAG_SCOPE(LAYER_INSTANCE_TICK_QJS);
    JB_P3_DIAG_INC(instance_tick_qjs_ticks);
    JSContext *ctx = g_vm->ctx;
    JSValue inst_copy = JS_DupValue(ctx, rec.js_instance);
    JSValue fn = JS_GetProperty(ctx, inst_copy, g_vm->atom_physics_process);
    if (JS_IsException(fn)) {
      JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
      JSValue ex = JS_GetException(ctx);
      const char *emsg = JS_ToCString(ctx, ex);
      g_vm->last_error = emsg != nullptr ? emsg : "physics_process_getter_exception";
      if (emsg != nullptr) JS_FreeCString(ctx, emsg);
      JS_FreeValue(ctx, ex);
    } else if (JS_IsFunction(ctx, fn)) {
      JSValue arg = JS_NewFloat64(ctx, delta);
      JSValue r = JS_Call(ctx, fn, inst_copy, 1, &arg);
      JS_FreeValue(ctx, arg);
      if (JS_IsException(r)) {
        JB_P3_DIAG_INC(instance_tick_qjs_exceptions);
        JSValue ex = JS_GetException(ctx);
        const char *emsg = JS_ToCString(ctx, ex);
        g_vm->last_error = emsg != nullptr ? emsg : "physics_process_call_exception";
        if (emsg != nullptr) JS_FreeCString(ctx, emsg);
        JS_FreeValue(ctx, ex);
      } else {
        JS_FreeValue(ctx, r);
      }
      if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
    }
    JS_FreeValue(ctx, fn);
    JS_FreeValue(ctx, inst_copy);
    return true;
  }
  return false;
}

bool godottsx_web_colocated_try_direct_enter_tree(const void *instance_ptr) {
  if (g_colocated_lifecycle_count == 0 || instance_ptr == nullptr || g_vm == nullptr || g_vm->ctx == nullptr) {
    return false;
  }
  auto it = g_vm->colocated_lifecycle_instances.find(instance_ptr);
  if (it == g_vm->colocated_lifecycle_instances.end()) return false;
  auto rec_it = g_vm->instances.find(it->second);
  if (rec_it == g_vm->instances.end()) return false;
  JSContext *ctx = g_vm->ctx;
  JSValue fn = JS_GetPropertyStr(ctx, rec_it->second.js_instance, "_enter_tree");
  if (JS_IsFunction(ctx, fn)) {
    JSValue r = JS_Call(ctx, fn, rec_it->second.js_instance, 0, nullptr);
    if (JS_IsException(r)) {
      JSValue ex = JS_GetException(ctx);
      JS_FreeValue(ctx, ex);
    } else {
      JS_FreeValue(ctx, r);
    }
    if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
  }
  JS_FreeValue(ctx, fn);
  return true;
}

bool godottsx_web_colocated_try_direct_exit_tree(const void *instance_ptr) {
  if (g_colocated_lifecycle_count == 0 || instance_ptr == nullptr || g_vm == nullptr || g_vm->ctx == nullptr) {
    return false;
  }
  auto it = g_vm->colocated_lifecycle_instances.find(instance_ptr);
  if (it == g_vm->colocated_lifecycle_instances.end()) return false;
  auto rec_it = g_vm->instances.find(it->second);
  if (rec_it == g_vm->instances.end()) return false;
  JSContext *ctx = g_vm->ctx;
  JSValue fn = JS_GetPropertyStr(ctx, rec_it->second.js_instance, "_exit_tree");
  if (JS_IsFunction(ctx, fn)) {
    JSValue r = JS_Call(ctx, fn, rec_it->second.js_instance, 0, nullptr);
    if (JS_IsException(r)) {
      JSValue ex = JS_GetException(ctx);
      JS_FreeValue(ctx, ex);
    } else {
      JS_FreeValue(ctx, r);
    }
    if (JS_IsJobPending(g_vm->rt)) drain_jobs(ctx);
  }
  JS_FreeValue(ctx, fn);
  return true;
}

void godottsx_web_colocated_direct_destroy(const void *instance_ptr) {
  if (g_colocated_lifecycle_count == 0 || instance_ptr == nullptr || g_vm == nullptr) {
    return;
  }
  auto it = g_vm->colocated_lifecycle_instances.find(instance_ptr);
  if (it == g_vm->colocated_lifecycle_instances.end()) return;
  const int32_t inst_id = it->second;
  g_vm->colocated_lifecycle_instances.erase(it);
  if (g_colocated_lifecycle_count > 0) --g_colocated_lifecycle_count;

  auto rec_it = g_vm->instances.find(inst_id);
  if (rec_it != g_vm->instances.end()) {
    if (rec_it->second.node_handle >= 0) {
      (void)jb_hu_bind_godot_node_handle(rec_it->second.node_handle, 0, 0, 0);
    }
    if (g_vm->ctx != nullptr) {
      JS_FreeValue(g_vm->ctx, rec_it->second.js_instance);
      JS_FreeValue(g_vm->ctx, rec_it->second.bound_owner_js);
    }
    g_vm->instances.erase(rec_it);
    if (static_cast<size_t>(inst_id) < g_vm->fast_obj_fields_ptrs.size()) {
      g_vm->fast_obj_fields_ptrs[static_cast<size_t>(inst_id)] = nullptr;
      g_vm->fast_obj_counts[static_cast<size_t>(inst_id)] = 0;
    }
  }
}

} // namespace godot
#endif
