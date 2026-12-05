#include "jsbradge_bundle_crypto.h"

#include <godot_cpp/classes/dir_access.hpp>
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/project_settings.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <intrin.h>
#endif

namespace godot {

namespace {

inline uint32_t load_le32(const uint8_t *p) noexcept {
  return static_cast<uint32_t>(p[0]) |
      (static_cast<uint32_t>(p[1]) << 8) |
      (static_cast<uint32_t>(p[2]) << 16) |
      (static_cast<uint32_t>(p[3]) << 24);
}

inline uint64_t load_le64(const uint8_t *p) noexcept {
  return static_cast<uint64_t>(load_le32(p)) |
      (static_cast<uint64_t>(load_le32(p + 4)) << 32);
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

#if JSBRADGE_SHIPPING
#define JSB_SEC_ERR(ship_code, dev_code, dev_msg) String(ship_code), String(ship_code)
#else
#define JSB_SEC_ERR(ship_code, dev_code, dev_msg) String(dev_code), String(dev_msg)
#endif

// ---------------- FindCrypt-Resistant Masked SHA-256 ----------------
// 编译期将全部 SHA-256 IV 与 64 个轮常数异或掩码化，配合运行期 volatile 种子还原，
// 使二进制中完全不存在 0x428a2f98 / 0x6a09e667 等静态 FindCrypt 特征码。

constexpr uint32_t sha_const_mask(uint32_t idx) noexcept {
  uint32_t x = (idx + 1u) * 0x9e3779b9u ^ 0x5bd1e995u;
  x ^= x >> 15;
  x *= 0x2c1b3c6du;
  x ^= x >> 12;
  return x;
}

constexpr std::array<uint32_t, 8> make_masked_sha256_iv() noexcept {
  constexpr uint32_t raw[8] = {
      0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
      0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u,
  };
  std::array<uint32_t, 8> out{};
  for (uint32_t i = 0; i < 8; ++i) {
    out[i] = raw[i] ^ sha_const_mask(i + 100u);
  }
  return out;
}

constexpr std::array<uint32_t, 64> make_masked_sha256_k() noexcept {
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
  for (uint32_t i = 0; i < 64; ++i) {
    out[i] = raw[i] ^ sha_const_mask(i);
  }
  return out;
}

constexpr auto SHA256_IV_MASKED = make_masked_sha256_iv();
constexpr auto SHA256_K_MASKED = make_masked_sha256_k();

struct Sha256Ctx {
  uint32_t state[8];
  uint64_t total_bytes = 0;
  uint8_t buffer[64];
  size_t buffer_len = 0;

  Sha256Ctx() noexcept {
    volatile uint32_t rt_zero = 0u;
    const uint32_t z = rt_zero;
    for (uint32_t i = 0; i < 8; ++i) {
      state[i] = SHA256_IV_MASKED[i] ^ (sha_const_mask(i + 100u) + z);
    }
  }

  void compress(const uint8_t block[64]) noexcept {
    volatile uint32_t rt_zero = 0u;
    const uint32_t z = rt_zero;
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) {
      w[i] = load_be32(block + i * 4);
    }
    for (int i = 16; i < 64; ++i) {
      const uint32_t s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
      const uint32_t s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }

    uint32_t a = state[0], b = state[1], c = state[2], d = state[3];
    uint32_t e = state[4], f = state[5], g = state[6], h = state[7];

    for (uint32_t i = 0; i < 64; ++i) {
      const uint32_t ki = SHA256_K_MASKED[i] ^ (sha_const_mask(i) + z);
      const uint32_t S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const uint32_t ch = (e & f) ^ ((~e) & g);
      const uint32_t temp1 = h + S1 + ch + ki + w[i];
      const uint32_t S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      const uint32_t temp2 = S0 + maj;

      h = g;
      g = f;
      f = e;
      e = d + temp1;
      d = c;
      c = b;
      b = a;
      a = temp1 + temp2;
    }

    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
    state[5] += f;
    state[6] += g;
    state[7] += h;
  }

  void update(const uint8_t *data, size_t len) noexcept {
    if (len == 0 || data == nullptr) return;
    total_bytes += len;
    size_t offset = 0;
    if (buffer_len > 0) {
      const size_t take = (64 - buffer_len < len) ? (64 - buffer_len) : len;
      std::memcpy(buffer + buffer_len, data, take);
      buffer_len += take;
      offset += take;
      if (buffer_len == 64) {
        compress(buffer);
        buffer_len = 0;
      }
    }
    while (offset + 64 <= len) {
      compress(data + offset);
      offset += 64;
    }
    if (offset < len) {
      buffer_len = len - offset;
      std::memcpy(buffer, data + offset, buffer_len);
    }
  }

  void finish(uint8_t out[32]) noexcept {
    const uint64_t bit_len = total_bytes * 8ull;
    buffer[buffer_len++] = 0x80u;
    if (buffer_len > 56) {
      std::memset(buffer + buffer_len, 0, 64 - buffer_len);
      compress(buffer);
      buffer_len = 0;
    }
    std::memset(buffer + buffer_len, 0, 56 - buffer_len);
    for (int i = 0; i < 8; ++i) {
      buffer[56 + i] = static_cast<uint8_t>((bit_len >> ((7 - i) * 8)) & 0xffu);
    }
    compress(buffer);
    for (int i = 0; i < 8; ++i) {
      store_be32(out + i * 4, state[i]);
    }
    jsbradge_secure_zero_memory(buffer, sizeof(buffer));
  }
};

void sha256_compute(const uint8_t *data, size_t len, uint8_t out[32]) noexcept {
  Sha256Ctx ctx;
  ctx.update(data, len);
  ctx.finish(out);
}

void hmac_sha256(
    const uint8_t *key,
    size_t key_len,
    const uint8_t *data,
    size_t data_len,
    uint8_t out[32]) noexcept {
  uint8_t k_pad[64] = {};
  if (key_len > 64) {
    sha256_compute(key, key_len, k_pad);
  } else if (key_len > 0 && key != nullptr) {
    std::memcpy(k_pad, key, key_len);
  }

  uint8_t ipad[64];
  uint8_t opad[64];
  for (int i = 0; i < 64; ++i) {
    ipad[i] = k_pad[i] ^ 0x36u;
    opad[i] = k_pad[i] ^ 0x5cu;
  }

  uint8_t inner_hash[32];
  Sha256Ctx inner;
  inner.update(ipad, 64);
  inner.update(data, data_len);
  inner.finish(inner_hash);

  Sha256Ctx outer;
  outer.update(opad, 64);
  outer.update(inner_hash, 32);
  outer.finish(out);

  jsbradge_secure_zero_memory(k_pad, sizeof(k_pad));
  jsbradge_secure_zero_memory(ipad, sizeof(ipad));
  jsbradge_secure_zero_memory(opad, sizeof(opad));
  jsbradge_secure_zero_memory(inner_hash, sizeof(inner_hash));
}

void hkdf_sha256_32(
    const uint8_t ikm[32],
    const uint8_t salt[16],
    const char *info_str,
    size_t info_len,
    uint8_t out_okm[32]) noexcept {
  uint8_t prk[32];
  hmac_sha256(salt, 16, ikm, 32, prk);

  std::vector<uint8_t> expand_input(info_len + 1);
  if (info_len > 0 && info_str != nullptr) {
    std::memcpy(expand_input.data(), info_str, info_len);
  }
  expand_input[info_len] = 0x01u;
  hmac_sha256(prk, 32, expand_input.data(), expand_input.size(), out_okm);

  jsbradge_secure_zero_memory(prk, sizeof(prk));
  jsbradge_secure_zero_memory(expand_input.data(), expand_input.size());
}

// ---------------- FindCrypt-Resistant RFC 8439 ChaCha20-Poly1305 ----------------

inline void chacha20_quarter_round(uint32_t &a, uint32_t &b, uint32_t &c, uint32_t &d) noexcept {
  a += b; d ^= a; d = rotl32(d, 16);
  c += d; b ^= c; b = rotl32(b, 12);
  a += b; d ^= a; d = rotl32(d, 8);
  c += d; b ^= c; b = rotl32(b, 7);
}

void chacha20_block(
    const uint8_t key[32],
    uint32_t counter,
    const uint8_t nonce[12],
    uint8_t out_block[64]) noexcept {
  // 动态合成 ChaCha20 常数，消除 "expand 32-byte k" (0x61707865) 明文特征
  volatile uint32_t vm = 0xa5c39e17u;
  const uint32_t m = vm;
  uint32_t state[16] = {
      (0x61707865u ^ 0xa5c39e17u) ^ m,
      (0x3320646eu ^ 0xa5c39e17u) ^ m,
      (0x79622d32u ^ 0xa5c39e17u) ^ m,
      (0x6b206574u ^ 0xa5c39e17u) ^ m,
      load_le32(key + 0), load_le32(key + 4), load_le32(key + 8), load_le32(key + 12),
      load_le32(key + 16), load_le32(key + 20), load_le32(key + 24), load_le32(key + 28),
      counter,
      load_le32(nonce + 0), load_le32(nonce + 4), load_le32(nonce + 8),
  };
  uint32_t working[16];
  std::memcpy(working, state, sizeof(state));

  for (int i = 0; i < 10; ++i) {
    chacha20_quarter_round(working[0], working[4], working[8], working[12]);
    chacha20_quarter_round(working[1], working[5], working[9], working[13]);
    chacha20_quarter_round(working[2], working[6], working[10], working[14]);
    chacha20_quarter_round(working[3], working[7], working[11], working[15]);

    chacha20_quarter_round(working[0], working[5], working[10], working[15]);
    chacha20_quarter_round(working[1], working[6], working[11], working[12]);
    chacha20_quarter_round(working[2], working[7], working[8], working[13]);
    chacha20_quarter_round(working[3], working[4], working[9], working[14]);
  }

  for (int i = 0; i < 16; ++i) {
    store_le32(out_block + i * 4, working[i] + state[i]);
  }
  jsbradge_secure_zero_memory(working, sizeof(working));
  jsbradge_secure_zero_memory(state, sizeof(state));
}

void chacha20_xor(
    const uint8_t key[32],
    uint32_t initial_counter,
    const uint8_t nonce[12],
    const uint8_t *in,
    uint8_t *out,
    size_t len) noexcept {
  uint8_t keystream[64];
  uint32_t counter = initial_counter;
  size_t offset = 0;
  while (offset < len) {
    chacha20_block(key, counter++, nonce, keystream);
    const size_t chunk = (len - offset < 64) ? (len - offset) : 64;
    for (size_t i = 0; i < chunk; ++i) {
      out[offset + i] = in[offset + i] ^ keystream[i];
    }
    offset += chunk;
  }
  jsbradge_secure_zero_memory(keystream, sizeof(keystream));
}

struct Poly1305State {
  uint32_t r[5] = {};
  uint32_t pad[4] = {};
  uint32_t h[5] = {};

  void init(const uint8_t key32[32]) noexcept {
    uint8_t clamped[16];
    std::memcpy(clamped, key32, 16);
    clamped[3] &= 15u;
    clamped[7] &= 15u;
    clamped[11] &= 15u;
    clamped[15] &= 15u;
    clamped[4] &= 252u;
    clamped[8] &= 252u;
    clamped[12] &= 252u;

    r[0] = load_le32(clamped + 0) & 0x3ffffffu;
    r[1] = (load_le32(clamped + 3) >> 2) & 0x3ffffffu;
    r[2] = (load_le32(clamped + 6) >> 4) & 0x3ffffffu;
    r[3] = (load_le32(clamped + 9) >> 6) & 0x3ffffffu;
    r[4] = (load_le32(clamped + 12) >> 8) & 0x3ffffffu;

    pad[0] = load_le32(key32 + 16);
    pad[1] = load_le32(key32 + 20);
    pad[2] = load_le32(key32 + 24);
    pad[3] = load_le32(key32 + 28);

    h[0] = h[1] = h[2] = h[3] = h[4] = 0;
    jsbradge_secure_zero_memory(clamped, sizeof(clamped));
  }

  void blocks(const uint8_t *m, size_t bytes, uint32_t hibit) noexcept {
    const uint32_t r0 = r[0], r1 = r[1], r2 = r[2], r3 = r[3], r4 = r[4];
    const uint32_t s1 = r1 * 5u, s2 = r2 * 5u, s3 = r3 * 5u, s4 = r4 * 5u;
    uint32_t h0 = h[0], h1 = h[1], h2 = h[2], h3 = h[3], h4 = h[4];

    while (bytes >= 16) {
      h0 += load_le32(m + 0) & 0x3ffffffu;
      h1 += (load_le32(m + 3) >> 2) & 0x3ffffffu;
      h2 += (load_le32(m + 6) >> 4) & 0x3ffffffu;
      h3 += (load_le32(m + 9) >> 6) & 0x3ffffffu;
      h4 += (load_le32(m + 12) >> 8) | hibit;

      const uint64_t d0 = uint64_t(h0) * r0 + uint64_t(h1) * s4 + uint64_t(h2) * s3 + uint64_t(h3) * s2 + uint64_t(h4) * s1;
      uint64_t d1 = uint64_t(h0) * r1 + uint64_t(h1) * r0 + uint64_t(h2) * s4 + uint64_t(h3) * s3 + uint64_t(h4) * s2;
      uint64_t d2 = uint64_t(h0) * r2 + uint64_t(h1) * r1 + uint64_t(h2) * r0 + uint64_t(h3) * s4 + uint64_t(h4) * s3;
      uint64_t d3 = uint64_t(h0) * r3 + uint64_t(h1) * r2 + uint64_t(h2) * r1 + uint64_t(h3) * r0 + uint64_t(h4) * s4;
      uint64_t d4 = uint64_t(h0) * r4 + uint64_t(h1) * r3 + uint64_t(h2) * r2 + uint64_t(h3) * r1 + uint64_t(h4) * r0;

      uint32_t c = static_cast<uint32_t>(d0 >> 26); h0 = static_cast<uint32_t>(d0) & 0x3ffffffu; d1 += c;
      c = static_cast<uint32_t>(d1 >> 26); h1 = static_cast<uint32_t>(d1) & 0x3ffffffu; d2 += c;
      c = static_cast<uint32_t>(d2 >> 26); h2 = static_cast<uint32_t>(d2) & 0x3ffffffu; d3 += c;
      c = static_cast<uint32_t>(d3 >> 26); h3 = static_cast<uint32_t>(d3) & 0x3ffffffu; d4 += c;
      c = static_cast<uint32_t>(d4 >> 26); h4 = static_cast<uint32_t>(d4) & 0x3ffffffu; h0 += c * 5u;
      c = h0 >> 26; h0 &= 0x3ffffffu; h1 += c;

      m += 16;
      bytes -= 16;
    }

    h[0] = h0; h[1] = h1; h[2] = h2; h[3] = h3; h[4] = h4;
  }

  void update_padded_section(const uint8_t *data, size_t len) noexcept {
    if (len >= 16) {
      const size_t full = (len / 16) * 16;
      blocks(data, full, 1u << 24);
      data += full;
      len -= full;
    }
    if (len > 0) {
      uint8_t rem[16] = {};
      std::memcpy(rem, data, len);
      blocks(rem, 16, 1u << 24);
      jsbradge_secure_zero_memory(rem, sizeof(rem));
    }
  }

  void finish(uint8_t out_tag[16]) noexcept {
    uint32_t h0 = h[0], h1 = h[1], h2 = h[2], h3 = h[3], h4 = h[4];
    uint32_t c = h1 >> 26; h1 &= 0x3ffffffu; h2 += c;
    c = h2 >> 26; h2 &= 0x3ffffffu; h3 += c;
    c = h3 >> 26; h3 &= 0x3ffffffu; h4 += c;
    c = h4 >> 26; h4 &= 0x3ffffffu; h0 += c * 5u;
    c = h0 >> 26; h0 &= 0x3ffffffu; h1 += c;

    uint32_t g0 = h0 + 5u; c = g0 >> 26; g0 &= 0x3ffffffu;
    uint32_t g1 = h1 + c; c = g1 >> 26; g1 &= 0x3ffffffu;
    uint32_t g2 = h2 + c; c = g2 >> 26; g2 &= 0x3ffffffu;
    uint32_t g3 = h3 + c; c = g3 >> 26; g3 &= 0x3ffffffu;
    uint32_t g4 = h4 + c - (1u << 26);

    uint32_t mask = (g4 >> 31) - 1u;
    g0 &= mask; g1 &= mask; g2 &= mask; g3 &= mask; g4 &= mask;
    mask = ~mask;
    h0 = (h0 & mask) | g0;
    h1 = (h1 & mask) | g1;
    h2 = (h2 & mask) | g2;
    h3 = (h3 & mask) | g3;
    h4 = (h4 & mask) | g4;

    uint32_t w0 = h0 | (h1 << 26);
    uint32_t w1 = (h1 >> 6) | (h2 << 20);
    uint32_t w2 = (h2 >> 12) | (h3 << 14);
    uint32_t w3 = (h3 >> 18) | (h4 << 8);

    uint64_t f = uint64_t(w0) + pad[0]; w0 = static_cast<uint32_t>(f);
    f = uint64_t(w1) + pad[1] + (f >> 32); w1 = static_cast<uint32_t>(f);
    f = uint64_t(w2) + pad[2] + (f >> 32); w2 = static_cast<uint32_t>(f);
    f = uint64_t(w3) + pad[3] + (f >> 32); w3 = static_cast<uint32_t>(f);

    store_le32(out_tag + 0, w0);
    store_le32(out_tag + 4, w1);
    store_le32(out_tag + 8, w2);
    store_le32(out_tag + 12, w3);
  }
};

bool chacha20_poly1305_decrypt(
    const uint8_t key[32],
    const uint8_t nonce[12],
    const uint8_t *aad,
    size_t aad_len,
    const uint8_t *ciphertext,
    size_t ciphertext_len,
    const uint8_t expected_tag[16],
    std::vector<uint8_t> &out_plaintext) noexcept {
  uint8_t otk_block[64];
  chacha20_block(key, 0u, nonce, otk_block);

  Poly1305State poly;
  poly.init(otk_block);
  jsbradge_secure_zero_memory(otk_block, sizeof(otk_block));

  poly.update_padded_section(aad, aad_len);
  poly.update_padded_section(ciphertext, ciphertext_len);

  uint8_t lengths_block[16];
  store_le64(lengths_block + 0, static_cast<uint64_t>(aad_len));
  store_le64(lengths_block + 8, static_cast<uint64_t>(ciphertext_len));
  poly.blocks(lengths_block, 16, 1u << 24);

  uint8_t computed_tag[16];
  poly.finish(computed_tag);
  jsbradge_secure_zero_memory(&poly, sizeof(poly));

  uint8_t diff = 0;
  for (int i = 0; i < 16; ++i) {
    diff |= static_cast<uint8_t>(computed_tag[i] ^ expected_tag[i]);
  }
  jsbradge_secure_zero_memory(computed_tag, sizeof(computed_tag));
  if (diff != 0) {
    return false;
  }

  out_plaintext.resize(ciphertext_len);
  if (ciphertext_len > 0) {
    chacha20_xor(key, 1u, nonce, ciphertext, out_plaintext.data(), ciphertext_len);
  }
  return true;
}

// ---------------- PE .text Section ASLR-Normalized Digest & Rolling Chunk Guard ----------------

std::atomic<const void *> g_watched_prologues[8] = {};
std::atomic<uint32_t> g_shipping_security_tripped{0u};
std::atomic<uint32_t> g_periodic_tick_counter{0u};
std::atomic<uint32_t> g_rolling_chunk_cursor{0u};

struct ModuleTextIntegrityCache {
  bool initialized = false;
  uintptr_t text_addr = 0;
  size_t text_len = 0;
  uint64_t reloc_delta = 0;
  uint8_t full_sha256[32] = {};
  std::vector<uint32_t> dir64_reloc_offsets;
  std::vector<uint32_t> chunk_tags; // 64KB chunk folded tags for O(1) periodic runtime checks
};

std::mutex g_text_integrity_mutex;
ModuleTextIntegrityCache *g_self_text_cache = nullptr;
ModuleTextIntegrityCache *g_aot_text_cache = nullptr;

void register_watched_prologue_internal(const void *fn_ptr) noexcept {
  if (fn_ptr == nullptr) return;
  for (size_t i = 0; i < 8; ++i) {
    const void *cur = g_watched_prologues[i].load(std::memory_order_relaxed);
    if (cur == fn_ptr) return;
    if (cur == nullptr) {
      const void *expected = nullptr;
      if (g_watched_prologues[i].compare_exchange_strong(expected, fn_ptr, std::memory_order_release)) {
        return;
      }
      if (expected == fn_ptr) return;
    }
  }
}

#ifdef _WIN32
constexpr size_t TEXT_GUARD_CHUNK_SIZE = 65536u;

bool parse_module_text_and_relocs(
    const void *anchor_addr,
    uintptr_t &out_text_addr,
    size_t &out_text_len,
    uint64_t &out_delta,
    std::vector<uint32_t> &out_relocs) {
  out_relocs.clear();
  HMODULE hmod = nullptr;
  if (!GetModuleHandleExW(
          GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
          reinterpret_cast<LPCWSTR>(anchor_addr),
          &hmod) ||
      hmod == nullptr) {
    return false;
  }
  const auto *base = reinterpret_cast<const uint8_t *>(hmod);
  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(base);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE) return false;
  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(base + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE || nt->OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    return false;
  }

  const uint64_t actual_base = reinterpret_cast<uint64_t>(base);
  const uint64_t preferred_base = nt->OptionalHeader.ImageBase;
  out_delta = actual_base - preferred_base;

  const IMAGE_SECTION_HEADER *sec = IMAGE_FIRST_SECTION(nt);
  uint32_t text_rva = 0;
  uint32_t text_len = 0;
  for (WORD i = 0; i < nt->FileHeader.NumberOfSections; ++i) {
    if (sec[i].Name[0] == '.' && sec[i].Name[1] == 't' && sec[i].Name[2] == 'e' &&
        sec[i].Name[3] == 'x' && sec[i].Name[4] == 't' && sec[i].Name[5] == '\0') {
      text_rva = sec[i].VirtualAddress;
      text_len = (sec[i].Misc.VirtualSize < sec[i].SizeOfRawData)
          ? sec[i].Misc.VirtualSize
          : sec[i].SizeOfRawData;
      break;
    }
  }
  if (text_rva == 0 || text_len == 0) return false;

  out_text_addr = reinterpret_cast<uintptr_t>(base + text_rva);
  out_text_len = static_cast<size_t>(text_len);

  if (out_delta != 0 &&
      nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_BASERELOC) {
    const IMAGE_DATA_DIRECTORY &rel_dir =
        nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_BASERELOC];
    if (rel_dir.VirtualAddress != 0 && rel_dir.Size >= sizeof(IMAGE_BASE_RELOCATION)) {
      const uint8_t *rel_ptr = base + rel_dir.VirtualAddress;
      const uint8_t *rel_end = rel_ptr + rel_dir.Size;
      while (rel_ptr + sizeof(IMAGE_BASE_RELOCATION) <= rel_end) {
        const auto *blk = reinterpret_cast<const IMAGE_BASE_RELOCATION *>(rel_ptr);
        if (blk->SizeOfBlock < sizeof(IMAGE_BASE_RELOCATION) || rel_ptr + blk->SizeOfBlock > rel_end) {
          break;
        }
        const size_t entry_count = (blk->SizeOfBlock - sizeof(IMAGE_BASE_RELOCATION)) / sizeof(uint16_t);
        const auto *entries = reinterpret_cast<const uint16_t *>(rel_ptr + sizeof(IMAGE_BASE_RELOCATION));
        for (size_t j = 0; j < entry_count; ++j) {
          const uint16_t type = entries[j] >> 12;
          const uint32_t rva = blk->VirtualAddress + (entries[j] & 0x0fffu);
          if (type == IMAGE_REL_BASED_DIR64 &&
              rva >= text_rva &&
              uint64_t(rva) + 8ull <= uint64_t(text_rva) + uint64_t(text_len)) {
            out_relocs.push_back(rva - text_rva);
          }
        }
        rel_ptr += blk->SizeOfBlock;
      }
      std::sort(out_relocs.begin(), out_relocs.end());
    }
  }
  return true;
}

uint32_t hash_normalized_text_slice(
    uintptr_t text_addr,
    size_t slice_offset,
    size_t slice_len,
    uint64_t reloc_delta,
    const std::vector<uint32_t> &relocs,
    Sha256Ctx *optional_full_ctx) {
  std::vector<uint8_t> buf(slice_len);
  std::memcpy(buf.data(), reinterpret_cast<const uint8_t *>(text_addr) + slice_offset, slice_len);

  if (reloc_delta != 0 && !relocs.empty()) {
    auto it = std::lower_bound(relocs.begin(), relocs.end(), static_cast<uint32_t>(slice_offset));
    while (it != relocs.end() && static_cast<size_t>(*it) < slice_offset + slice_len) {
      const size_t local_off = static_cast<size_t>(*it) - slice_offset;
      if (local_off + 8u <= slice_len) {
        const uint64_t norm_val = load_le64(buf.data() + local_off) - reloc_delta;
        store_le64(buf.data() + local_off, norm_val);
      }
      ++it;
    }
  }

  if (optional_full_ctx != nullptr) {
    optional_full_ctx->update(buf.data(), buf.size());
  }
  uint8_t slice_digest[32];
  sha256_compute(buf.data(), buf.size(), slice_digest);
  const uint32_t tag = load_le32(slice_digest) ^ load_le32(slice_digest + 16);
  jsbradge_secure_zero_memory(slice_digest, sizeof(slice_digest));
  return tag;
}

bool build_module_text_cache(
    const void *anchor_addr,
    ModuleTextIntegrityCache &out_cache,
    uint32_t *out_timing_anomaly_flag = nullptr) {
  out_cache = ModuleTextIntegrityCache{};
  LARGE_INTEGER qpc_freq{}, qpc_start{}, qpc_end{};
  QueryPerformanceFrequency(&qpc_freq);
  QueryPerformanceCounter(&qpc_start);

  if (!parse_module_text_and_relocs(
          anchor_addr,
          out_cache.text_addr,
          out_cache.text_len,
          out_cache.reloc_delta,
          out_cache.dir64_reloc_offsets)) {
    return false;
  }

  Sha256Ctx full_ctx;
  size_t offset = 0;
  size_t rel_idx = 0;
  while (offset < out_cache.text_len) {
    size_t chunk_len = (out_cache.text_len - offset > TEXT_GUARD_CHUNK_SIZE)
        ? TEXT_GUARD_CHUNK_SIZE
        : (out_cache.text_len - offset);
    // Avoid splitting an 8-byte DIR64 relocation across two chunks
    while (rel_idx < out_cache.dir64_reloc_offsets.size() &&
           static_cast<size_t>(out_cache.dir64_reloc_offsets[rel_idx]) < offset + chunk_len) {
      const size_t roff = static_cast<size_t>(out_cache.dir64_reloc_offsets[rel_idx]);
      if (roff > offset && roff + 8u > offset + chunk_len) {
        chunk_len = roff - offset;
        break;
      }
      ++rel_idx;
    }
    const uint32_t ctag = hash_normalized_text_slice(
        out_cache.text_addr,
        offset,
        chunk_len,
        out_cache.reloc_delta,
        out_cache.dir64_reloc_offsets,
        &full_ctx);
    out_cache.chunk_tags.push_back(ctag);
    offset += chunk_len;
  }
  full_ctx.finish(out_cache.full_sha256);
  out_cache.initialized = true;

  QueryPerformanceCounter(&qpc_end);
  if (out_timing_anomaly_flag != nullptr && qpc_freq.QuadPart > 0) {
    const int64_t elapsed_ms = ((qpc_end.QuadPart - qpc_start.QuadPart) * 1000ll) / qpc_freq.QuadPart;
    // 正常哈希 45MB 内存约 15~40ms；若超过 5000ms 说明正在遭遇调试器单步或内存页保护跟踪
    if (elapsed_ms > 5000ll) {
      *out_timing_anomaly_flag |= 0x4b1d7f39u;
    }
  }
  return true;
}

uint32_t query_win32_debugger_flags() noexcept {
  uint32_t tamper = 0u;

#if defined(_M_X64) || defined(__x86_64__)
  const auto *peb = reinterpret_cast<const uint8_t *>(__readgsqword(0x60));
  if (peb != nullptr && peb[2] != 0u) {
    tamper ^= 0xa53c9e17u;
  }
#else
  if (IsDebuggerPresent()) {
    tamper ^= 0xa53c9e17u;
  }
#endif

  {
    JSB_SCOPED_OBF_STR(ntdll_name, "ntdll.dll", 0x319a7c51u);
    JSB_SCOPED_OBF_STR(ntq_name, "NtQueryInformationProcess", 0x62b4d893u);
    HMODULE h_ntdll = GetModuleHandleA(ntdll_name.c_str());
    if (h_ntdll != nullptr) {
      using NtQueryInfoProcFn = LONG(WINAPI *)(HANDLE, ULONG, PVOID, ULONG, PULONG);
      auto fn_ntq = reinterpret_cast<NtQueryInfoProcFn>(GetProcAddress(h_ntdll, ntq_name.c_str()));
      if (fn_ntq != nullptr) {
        // 1. ProcessDebugPort (0x07)
        ULONG_PTR debug_port = 0;
        if (fn_ntq(GetCurrentProcess(), 7ul, &debug_port, sizeof(debug_port), nullptr) >= 0 &&
            debug_port != 0) {
          tamper ^= 0x7f4a7c15u;
        }
        // 2. ProcessDebugObjectHandle (0x1E)
        HANDLE debug_obj = nullptr;
        if (fn_ntq(GetCurrentProcess(), 0x1eul, &debug_obj, sizeof(debug_obj), nullptr) >= 0 &&
            debug_obj != nullptr) {
          CloseHandle(debug_obj);
          tamper ^= 0x1d93b75fu;
        }
        // 3. ProcessDebugFlags (0x1F): NoDebugInherit == 0 indicates active debugger
        ULONG debug_inherit = 1ul;
        if (fn_ntq(GetCurrentProcess(), 0x1ful, &debug_inherit, sizeof(debug_inherit), nullptr) >= 0 &&
            debug_inherit == 0ul) {
          tamper ^= 0x68e2c4a9u;
        }
      }
    }
  }

  {
    CONTEXT ctx{};
    ctx.ContextFlags = CONTEXT_DEBUG_REGISTERS;
    if (GetThreadContext(GetCurrentThread(), &ctx)) {
      if ((ctx.Dr0 | ctx.Dr1 | ctx.Dr2 | ctx.Dr3) != 0ull) {
        tamper ^= 0xc391e84bu;
      }
    }
  }
  return tamper;
}
#endif

// ---------------- 4-Shard Dispersed Whitebox Key Slots + 12-Round Nonlinear ARX ----------------
// 4 个独立 64 字节分片（各含 16B 定位槽[烙印时覆写为随机噪声/验证标签] + 16B 分片随机盐 + 32B 掩码份额）

struct alignas(16) JsBradgeWhiteboxShard {
  uint8_t bytes[64];
};

volatile const JsBradgeWhiteboxShard g_jb_wb_shard_0 = {{
    0xd1u, 0x8au, 0x4fu, 0x23u, 0x9cu, 0x7eu, 0x11u, 0xb5u,
    0x62u, 0xf0u, 0x38u, 0xa9u, 0x54u, 0xc7u, 0x0eu, 0x83u,
}};

volatile const uint64_t g_jb_decoy_table_a[4] = {
    0x736f6d6570736575ull, 0x646f72616e646f6dull, 0x6c7967656e657261ull, 0x7465646279746573ull,
};

volatile const JsBradgeWhiteboxShard g_jb_wb_shard_1 = {{
    0x7bu, 0x35u, 0xe2u, 0x91u, 0x08u, 0xd4u, 0x6au, 0x5fu,
    0xc3u, 0x19u, 0x8eu, 0x47u, 0xf6u, 0x2cu, 0xb0u, 0x71u,
}};

volatile const uint64_t g_jb_decoy_table_b[4] = {
    0x243f6a8885a308d3ull, 0x13198a2e03707344ull, 0xa4093822299f31d0ull, 0x082efa98ec4e6c89ull,
};

volatile const JsBradgeWhiteboxShard g_jb_wb_shard_2 = {{
    0x4eu, 0xc9u, 0x17u, 0x86u, 0xb2u, 0x53u, 0xf8u, 0x3du,
    0x95u, 0x60u, 0x2au, 0xe1u, 0x7cu, 0x04u, 0xd8u, 0xabu,
}};

volatile const uint64_t g_jb_decoy_table_c[4] = {
    0x452821e638d01377ull, 0xbe5466cf34e90c6cull, 0xc0ac29b7c97c50ddull, 0x3f84d5b5b5470917ull,
};

volatile const JsBradgeWhiteboxShard g_jb_wb_shard_3 = {{
    0x93u, 0x26u, 0xbdu, 0x64u, 0xe7u, 0x1au, 0x75u, 0xc0u,
    0x3fu, 0x88u, 0xd2u, 0x59u, 0x0bu, 0xf4u, 0x41u, 0x9eu,
}};

void wb_derive_shard_mask(
    uint32_t shard_idx,
    const uint8_t shard_seed16[16],
    const uint8_t text_sha32[32],
    uint8_t out_mask32[32]) noexcept {
  uint32_t v[8];
  for (uint32_t i = 0; i < 8; ++i) {
    const uint32_t s_word = load_le32(shard_seed16 + (i & 3u) * 4u);
    const uint32_t t_word = load_le32(text_sha32 + i * 4u);
    const uint32_t rot_n = ((i * 5u + shard_idx * 3u) & 31u) | 1u;
    const uint32_t mix_c = (shard_idx + 1u) * 0x9e3779b1u + i * 0x85ebca77u;
    v[i] = t_word ^ rotl32(s_word, rot_n) ^ mix_c;
  }

  for (uint32_t r = 0; r < 12u; ++r) {
    const uint32_t rc = ((r + 1u) * 0x27d4eb2fu) ^ (shard_idx * 0x165667b1u);
    for (uint32_t i = 0; i < 8u; ++i) {
      uint32_t x = v[i] + rotl32(v[(i + 1u) & 7u], 7u) + rc;
      // 非线性模 2^32 双射 T-函数置换，对抗线性代数求解
      x ^= (x * (x | 5u)) >> 11u;
      const uint32_t r_amt = ((i * 3u + r * 5u) % 29u) + 1u;
      x = rotl32(x, r_amt);
      v[i] = x ^ v[(i + 3u) & 7u];
    }
  }

  for (uint32_t i = 0; i < 8u; ++i) {
    store_le32(out_mask32 + i * 4u, v[i]);
  }
  jsbradge_secure_zero_memory(v, sizeof(v));
}

bool parse_hex_bytes(const String &hex, uint8_t *out_bytes, size_t expected_bytes) noexcept {
  const String trimmed = hex.strip_edges();
  if (static_cast<size_t>(trimmed.length()) != expected_bytes * 2u) return false;
  for (size_t i = 0; i < expected_bytes; ++i) {
    auto hex_nibble = [](char32_t ch) -> int {
      if (ch >= '0' && ch <= '9') return int(ch - '0');
      if (ch >= 'a' && ch <= 'f') return int(ch - 'a' + 10);
      if (ch >= 'A' && ch <= 'F') return int(ch - 'A' + 10);
      return -1;
    };
    const int hi = hex_nibble(trimmed[static_cast<int64_t>(i * 2)]);
    const int lo = hex_nibble(trimmed[static_cast<int64_t>(i * 2 + 1)]);
    if (hi < 0 || lo < 0) return false;
    out_bytes[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

bool resolve_active_master_key(uint8_t out_master_key[32]) noexcept {
  (void)g_jb_decoy_table_a[0];
  (void)g_jb_decoy_table_b[0];
  (void)g_jb_decoy_table_c[0];

#if !JSBRADGE_SHIPPING
  if (OS *os = OS::get_singleton()) {
    JSB_SCOPED_OBF_STR(env_name, "JSBRADGE_BUNDLE_HEX_KEY", 0x4419ab21u);
    const String env_hex = os->get_environment(String::utf8(env_name.c_str()));
    if (!env_hex.is_empty() && parse_hex_bytes(env_hex, out_master_key, 32)) {
      return true;
    }
  }
#endif

  uint8_t snap[4][64];
  const volatile JsBradgeWhiteboxShard *shards[4] = {
      &g_jb_wb_shard_0, &g_jb_wb_shard_1, &g_jb_wb_shard_2, &g_jb_wb_shard_3,
  };
  bool all_zero_shares = true;
  for (int s = 0; s < 4; ++s) {
    for (int b = 0; b < 64; ++b) {
      snap[s][b] = shards[s]->bytes[b];
      if (b >= 16 && snap[s][b] != 0u) {
        all_zero_shares = false;
      }
    }
  }

  if (all_zero_shares) {
#if JSBRADGE_SHIPPING
    jsbradge_secure_zero_memory(snap, sizeof(snap));
    return false;
#else
    JSB_SCOPED_OBF_STR(dev_fallback, "jb-dev-unstamped-key-v3", 0x51a9c283u);
    sha256_compute(
        reinterpret_cast<const uint8_t *>(dev_fallback.c_str()),
        dev_fallback.length(),
        out_master_key);
    jsbradge_secure_zero_memory(snap, sizeof(snap));
    return true;
#endif
  }

  uint8_t text_sha32[32] = {};
  uint32_t anti_tamper = 0u;
#ifdef _WIN32
  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_self_text_cache == nullptr) {
      g_self_text_cache = new ModuleTextIntegrityCache();
    }
    if (!build_module_text_cache(
            reinterpret_cast<const void *>(&jsbradge_load_protected_bundle),
            *g_self_text_cache,
            &anti_tamper)) {
      jsbradge_secure_zero_memory(snap, sizeof(snap));
      return false;
    }
    std::memcpy(text_sha32, g_self_text_cache->full_sha256, 32);
  }
#if JSBRADGE_SHIPPING
  anti_tamper |= query_win32_debugger_flags();
#endif
#endif

  uint8_t shares[4][32];
  uint8_t mask_buf[32];
  std::memset(out_master_key, 0, 32);

  for (uint32_t s = 0; s < 4u; ++s) {
    wb_derive_shard_mask(s, snap[s] + 16, text_sha32, mask_buf);
    for (int i = 0; i < 32; ++i) {
      shares[s][i] = static_cast<uint8_t>(snap[s][32 + i] ^ mask_buf[i]);
      out_master_key[i] ^= shares[s][i];
    }
  }
  jsbradge_secure_zero_memory(mask_buf, sizeof(mask_buf));

  // Verify 64-bit PRF binding tag stored in shard_3[0..7]
  uint8_t mac_input[128];
  std::memcpy(mac_input + 0, shares[0], 32);
  std::memcpy(mac_input + 32, shares[1], 32);
  std::memcpy(mac_input + 64, shares[2], 32);
  std::memcpy(mac_input + 96, text_sha32, 32);
  uint8_t expected_tag[32];
  hmac_sha256(out_master_key, 32, mac_input, sizeof(mac_input), expected_tag);

  uint8_t tag_diff = 0;
  for (int i = 0; i < 8; ++i) {
    tag_diff |= static_cast<uint8_t>(expected_tag[i] ^ snap[3][i]);
  }
  jsbradge_secure_zero_memory(mac_input, sizeof(mac_input));
  jsbradge_secure_zero_memory(expected_tag, sizeof(expected_tag));
  jsbradge_secure_zero_memory(shares, sizeof(shares));
  jsbradge_secure_zero_memory(text_sha32, sizeof(text_sha32));
  jsbradge_secure_zero_memory(snap, sizeof(snap));

#if JSBRADGE_SHIPPING
  if (anti_tamper != 0u) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    uint8_t poisoned[36];
    std::memcpy(poisoned, out_master_key, 32);
    store_le32(poisoned + 32, anti_tamper);
    sha256_compute(poisoned, sizeof(poisoned), out_master_key);
    jsbradge_secure_zero_memory(poisoned, sizeof(poisoned));
    // Return true with poisoned key so failure occurs naturally inside AEAD Poly1305 verification
    return true;
  }
#endif

  if (tag_diff != 0u) {
    jsbradge_secure_zero_memory(out_master_key, 32);
    return false;
  }
  return true;
}

// ---------------- PCK Resource Integrity & Anti-GDScript-Injection Guard ----------------

#if JSBRADGE_SHIPPING
bool compute_res_file_sha256_hex(const String &res_path, char out_hex[65]) {
  Ref<FileAccess> f = FileAccess::open(res_path, FileAccess::READ);
  if (f.is_null()) return false;
  const uint64_t len = f->get_length();
  if (len > (128ull * 1024ull * 1024ull)) return false;

  Sha256Ctx ctx;
  uint8_t buf[16384];
  uint64_t rem = len;
  while (rem > 0) {
    const uint64_t ask = rem > sizeof(buf) ? sizeof(buf) : rem;
    const uint64_t got = f->get_buffer(buf, ask);
    if (got == 0) return false;
    ctx.update(buf, static_cast<size_t>(got));
    rem -= got;
  }
  uint8_t digest[32];
  ctx.finish(digest);
  static constexpr char kHex[] = "0123456789abcdef";
  for (int i = 0; i < 32; ++i) {
    out_hex[i * 2] = kHex[(digest[i] >> 4) & 0xf];
    out_hex[i * 2 + 1] = kHex[digest[i] & 0xf];
  }
  out_hex[64] = '\0';
  return true;
}

bool scan_res_tree_for_unauthorized_files(
    const String &dir_path,
    const Dictionary &allowed_gd,
    const Dictionary &allowed_scenes,
    int depth) {
  if (depth > 24) return false;
  Ref<DirAccess> dir = DirAccess::open(dir_path);
  if (dir.is_null()) return true;

  dir->list_dir_begin();
  while (true) {
    String name = dir->get_next();
    if (name.is_empty()) break;
    if (name == "." || name == "..") continue;

    const String full_path = (dir_path == "res://")
        ? (String("res://") + name)
        : (dir_path + String("/") + name);

    if (dir->current_is_dir()) {
      if (full_path == "res://.godot/imported" || full_path.begins_with("res://.godot/imported/")) {
        continue;
      }
      if (!scan_res_tree_for_unauthorized_files(full_path, allowed_gd, allowed_scenes, depth + 1)) {
        dir->list_dir_end();
        return false;
      }
      continue;
    }

    String logical_path = full_path;
    JSB_SCOPED_OBF_STR(remap_suf, ".remap", 0x6281a904u);
    const String s_remap = String::utf8(remap_suf.c_str());
    if (logical_path.ends_with(s_remap)) {
      logical_path = logical_path.trim_suffix(s_remap);
    }

    JSB_SCOPED_OBF_STR(gd_suf, ".gd", 0x18293a4bu);
    JSB_SCOPED_OBF_STR(gdc_suf, ".gdc", 0x5c6d7e8fu);
    const String s_gd = String::utf8(gd_suf.c_str());
    const String s_gdc = String::utf8(gdc_suf.c_str());

    if (logical_path.ends_with(s_gdc)) {
      const String as_gd = logical_path.trim_suffix(s_gdc) + s_gd;
      if (!allowed_gd.has(logical_path) && !allowed_gd.has(as_gd)) {
        dir->list_dir_end();
        return false;
      }
    } else if (logical_path.ends_with(s_gd)) {
      if (!allowed_gd.has(logical_path)) {
        dir->list_dir_end();
        return false;
      }
    } else if (logical_path.ends_with(".tscn") || logical_path.ends_with(".scn")) {
      if (!allowed_scenes.has(logical_path)) {
        dir->list_dir_end();
        return false;
      }
    }
  }
  dir->list_dir_end();
  return true;
}

bool verify_shipping_pck_and_environment(const Dictionary &manifest_dict) {
  // 1. Reject external override.cfg & dangerous CLI injection flags
  if (OS *os = OS::get_singleton()) {
    const String exe_dir = os->get_executable_path().get_base_dir();
    if (!exe_dir.is_empty()) {
      JSB_SCOPED_OBF_STR(ovr_name, "override.cfg", 0x89a1b2c3u);
      if (FileAccess::file_exists(exe_dir.path_join(String::utf8(ovr_name.c_str())))) {
        return false;
      }
    }

    const PackedStringArray cmd_args = os->get_cmdline_args();
    JSB_SCOPED_OBF_STR(f_s, "-s", 0x11223301u);
    JSB_SCOPED_OBF_STR(f_script, "--script", 0x11223302u);
    JSB_SCOPED_OBF_STR(f_e, "-e", 0x11223303u);
    JSB_SCOPED_OBF_STR(f_editor, "--editor", 0x11223304u);
    JSB_SCOPED_OBF_STR(f_rdbg, "--remote-debug", 0x11223305u);
    JSB_SCOPED_OBF_STR(f_mpack, "--main-pack", 0x11223306u);
    JSB_SCOPED_OBF_STR(f_path, "--path", 0x11223307u);

    for (int64_t i = 0; i < cmd_args.size(); ++i) {
      const String arg = cmd_args[i].strip_edges();
      if (arg == String::utf8(f_s.c_str()) ||
          arg == String::utf8(f_script.c_str()) ||
          arg.begins_with(String::utf8(f_script.c_str()) + "=") ||
          arg == String::utf8(f_e.c_str()) ||
          arg == String::utf8(f_editor.c_str()) ||
          arg == String::utf8(f_rdbg.c_str()) ||
          arg.begins_with(String::utf8(f_rdbg.c_str()) + "=") ||
          arg == String::utf8(f_mpack.c_str()) ||
          arg.begins_with(String::utf8(f_mpack.c_str()) + "=") ||
          arg == String::utf8(f_path.c_str()) ||
          arg.begins_with(String::utf8(f_path.c_str()) + "=")) {
        return false;
      }
    }
  }

  JSB_SCOPED_OBF_STR(k_pi, "_pi", 0x47382910u);
  const String pi_key = String::utf8(k_pi.c_str());
  if (!manifest_dict.has(pi_key) || Variant(manifest_dict[pi_key]).get_type() != Variant::DICTIONARY) {
    return false;
  }
  const Dictionary pi = manifest_dict[pi_key];

  // 2. Pin application/run/main_scene and block unauthorized [autoload/*] singletons
  const String expected_main = String(pi.get("ms", ""));
  if (ProjectSettings *ps = ProjectSettings::get_singleton()) {
    if (!expected_main.is_empty()) {
      JSB_SCOPED_OBF_STR(ms_prop, "application/run/main_scene", 0x718293a4u);
      const String actual_main = String(ps->get_setting(String::utf8(ms_prop.c_str()), ""));
      if (actual_main != expected_main) {
        return false;
      }
    }

    const Dictionary allowed_autoloads =
        (pi.has("al") && Variant(pi["al"]).get_type() == Variant::DICTIONARY)
        ? Dictionary(pi["al"])
        : Dictionary();
    JSB_SCOPED_OBF_STR(al_prefix, "autoload/", 0x55667711u);
    const String s_al_prefix = String::utf8(al_prefix.c_str());
    const TypedArray<Dictionary> prop_list = ps->get_property_list();
    for (int64_t i = 0; i < prop_list.size(); ++i) {
      const Dictionary pinfo = prop_list[i];
      const String pname = String(pinfo.get("name", ""));
      if (pname.begins_with(s_al_prefix)) {
        if (!allowed_autoloads.has(pname)) {
          return false;
        }
        if (String(ps->get_setting(pname, "")) != String(allowed_autoloads[pname])) {
          return false;
        }
      }
    }
  }

  // 3. Scan entire mounted res:// tree to block injected .gd / .gdc / .tscn files
  const Dictionary allowed_gd =
      (pi.has("gd") && Variant(pi["gd"]).get_type() == Variant::DICTIONARY)
      ? Dictionary(pi["gd"])
      : Dictionary();
  const Dictionary allowed_sc =
      (pi.has("sc") && Variant(pi["sc"]).get_type() == Variant::DICTIONARY)
      ? Dictionary(pi["sc"])
      : Dictionary();

  if (!scan_res_tree_for_unauthorized_files("res://", allowed_gd, allowed_sc, 0)) {
    return false;
  }

  // 4. Verify SHA-256 digests of critical PCK resources (.tscn, allowed .gd, .gdextension, project.godot)
  const bool strict_raw_files = bool(Variant(pi.get("strict", false)));
  const Dictionary required_files =
      (pi.has("rf") && Variant(pi["rf"]).get_type() == Variant::DICTIONARY)
      ? Dictionary(pi["rf"])
      : Dictionary();
  const Dictionary file_hashes =
      (pi.has("fh") && Variant(pi["fh"]).get_type() == Variant::DICTIONARY)
      ? Dictionary(pi["fh"])
      : Dictionary();
  const Array fh_keys = file_hashes.keys();
  JSB_SCOPED_OBF_STR(remap_suf, ".remap", 0x6281a904u);
  const String s_remap = String::utf8(remap_suf.c_str());

  for (int64_t i = 0; i < fh_keys.size(); ++i) {
    const String res_path = String(fh_keys[i]);
    const String expected_hex = String(file_hashes[fh_keys[i]]).strip_edges().to_lower();
    if (expected_hex.length() != 64) return false;

    if (!FileAccess::file_exists(res_path)) {
      const bool has_remap = FileAccess::file_exists(res_path + s_remap) ||
          (res_path == "res://project.godot" && FileAccess::file_exists("res://project.binary"));
      if (!strict_raw_files && has_remap) {
        continue;
      }
      const bool must_exist =
          res_path == "res://project.godot" ||
          (!expected_main.is_empty() && res_path == expected_main) ||
          res_path.ends_with(".gdextension") ||
          required_files.has(res_path);
      if (must_exist) {
        return false;
      }
      // Excluded from .pck during export (absent files cannot execute)
      continue;
    }
    char actual_hex[65] = {};
    if (!compute_res_file_sha256_hex(res_path, actual_hex)) {
      return false;
    }
    if (expected_hex != String::utf8(actual_hex)) {
      return false;
    }
  }

  return true;
}
#endif

// ---------------- Protected Script Metadata Deserialize & Cache ----------------

struct ProtectedMetadataCache {
  String archive_path;
  HashMap<String, JsBradgeScriptMetadata> map;
};

std::mutex g_protected_metadata_mutex;
ProtectedMetadataCache *g_protected_metadata_cache = nullptr;

JsBradgeScriptMetadata metadata_from_dictionary(const Dictionary &dict) {
  JsBradgeScriptMetadata meta;
  meta.owner = String(dict.get("owner", "typescript"));
  meta.class_name = String(dict.get("className", ""));
  meta.base_type = String(dict.get("baseType", "Node"));
  meta.bundle_manifest_path = String(dict.get("bundleManifestPath", "res://bundle/jsbradge.bundle.json"));
  meta.runtime_path = String(dict.get("runtimePath", ""));
  meta.auto_process = bool(Variant(dict.get("autoProcess", true)));
  meta.is_tool = bool(Variant(dict.get("isTool", false)));
  meta.has_process_hook = bool(Variant(dict.get("hasProcessHook", true)));
  meta.has_physics_process_hook = bool(Variant(dict.get("hasPhysicsProcessHook", true)));
  meta.has_input_hook = bool(Variant(dict.get("hasInputHook", false)));
  meta.is_commercial = bool(Variant(dict.get("isCommercial", false)));

  if (dict.has("lifecycle") && Variant(dict["lifecycle"]).get_type() == Variant::ARRAY) {
    const Array lc = dict["lifecycle"];
    for (int64_t i = 0; i < lc.size(); ++i) {
      meta.lifecycle.push_back(String(lc[i]));
    }
  }
  if (dict.has("exports") && Variant(dict["exports"]).get_type() == Variant::ARRAY) {
    const Array exps = dict["exports"];
    for (int64_t i = 0; i < exps.size(); ++i) {
      if (Variant(exps[i]).get_type() != Variant::DICTIONARY) continue;
      const Dictionary ed = exps[i];
      JsBradgeScriptExportMetadata em;
      em.name = String(ed.get("name", ""));
      em.type = String(ed.get("type", "Variant"));
      if (ed.has("defaultValue")) {
        em.default_value = ed["defaultValue"];
      }
      em.property_hint = static_cast<PropertyHint>(int64_t(ed.get("propertyHint", int64_t(PROPERTY_HINT_NONE))));
      em.hint_string = String(ed.get("hintString", ""));
      em.usage = static_cast<uint32_t>(int64_t(ed.get("usage", int64_t(PROPERTY_USAGE_DEFAULT))));
      if (!em.name.is_empty()) {
        meta.exports.push_back(em);
      }
    }
  }
  if (dict.has("signals") && Variant(dict["signals"]).get_type() == Variant::ARRAY) {
    const Array sigs = dict["signals"];
    for (int64_t i = 0; i < sigs.size(); ++i) {
      if (Variant(sigs[i]).get_type() != Variant::DICTIONARY) continue;
      const Dictionary sd = sigs[i];
      JsBradgeScriptSignalMetadata sm;
      sm.name = String(sd.get("name", ""));
      sm.line = int32_t(int64_t(sd.get("line", 0)));
      if (sd.has("args") && Variant(sd["args"]).get_type() == Variant::ARRAY) {
        const Array sargs = sd["args"];
        for (int64_t j = 0; j < sargs.size(); ++j) {
          if (Variant(sargs[j]).get_type() != Variant::DICTIONARY) continue;
          const Dictionary ad = sargs[j];
          JsBradgeScriptSignalArg sarg;
          sarg.name = String(ad.get("name", ""));
          sarg.type = String(ad.get("type", "Variant"));
          sm.args.push_back(sarg);
        }
      }
      if (!sm.name.is_empty()) {
        meta.signals.push_back(sm);
      }
    }
  }
  if (dict.has("customMethods") && Variant(dict["customMethods"]).get_type() == Variant::ARRAY) {
    const Array methods = dict["customMethods"];
    for (int64_t i = 0; i < methods.size(); ++i) {
      if (Variant(methods[i]).get_type() != Variant::DICTIONARY) continue;
      const Dictionary md = methods[i];
      JsBradgeScriptMethodMetadata mm;
      mm.name = String(md.get("name", ""));
      mm.arg_count = int32_t(int64_t(md.get("argCount", 0)));
      mm.line = int32_t(int64_t(md.get("line", 0)));
      if (!mm.name.is_empty()) {
        meta.custom_methods.push_back(mm);
      }
    }
  }
  return meta;
}

void cache_script_metadata_dictionary(const String &archive_path, const Dictionary &meta_table) {
  std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
  if (g_protected_metadata_cache == nullptr) {
    g_protected_metadata_cache = new ProtectedMetadataCache();
  }
  g_protected_metadata_cache->map.clear();
  const Array keys = meta_table.keys();
  for (int64_t i = 0; i < keys.size(); ++i) {
    const String key = String(keys[i]);
    if (Variant(meta_table[keys[i]]).get_type() == Variant::DICTIONARY) {
      g_protected_metadata_cache->map[key] = metadata_from_dictionary(Dictionary(meta_table[keys[i]]));
    }
  }
  g_protected_metadata_cache->archive_path = archive_path;
}

// ---------------- Headerless W^X In-Memory Native AOT Module State ----------------

constexpr uint32_t JSE_FLAG_NATIVE_AOT = 1u << 4;

double aot_m1_fabs(double x) { return std::fabs(x); }
double aot_m1_floor(double x) { return std::floor(x); }
double aot_m1_ceil(double x) { return std::ceil(x); }
double aot_m1_trunc(double x) { return std::trunc(x); }
double aot_m1_sqrt(double x) { return std::sqrt(x); }
double aot_m1_sin(double x) { return std::sin(x); }
double aot_m1_cos(double x) { return std::cos(x); }
double aot_m1_tan(double x) { return std::tan(x); }
double aot_m1_asin(double x) { return std::asin(x); }
double aot_m1_acos(double x) { return std::acos(x); }
double aot_m1_atan(double x) { return std::atan(x); }
double aot_m1_exp(double x) { return std::exp(x); }
double aot_m1_log(double x) { return std::log(x); }
double aot_m1_log2(double x) { return std::log2(x); }
double aot_m1_log10(double x) { return std::log10(x); }

double aot_m2_fmod(double a, double b) { return std::fmod(a, b); }
double aot_m2_pow(double a, double b) { return std::pow(a, b); }
double aot_m2_atan2(double a, double b) { return std::atan2(a, b); }
double aot_m2_fmin(double a, double b) { return std::fmin(a, b); }
double aot_m2_fmax(double a, double b) { return std::fmax(a, b); }

void *aot_host_alloc(size_t n) {
  return n == 0 ? nullptr : std::malloc(n);
}

void aot_host_free(void *p) {
  if (p != nullptr) {
    std::free(p);
  }
}

const char *aot_host_stage_return_str(const char *p, uint32_t len) {
  thread_local char *tls_str_buf = nullptr;
  thread_local size_t tls_str_cap = 0;
  const size_t need = static_cast<size_t>(len) + 1u;
  if (need > tls_str_cap) {
    const size_t next_cap = need < 256u ? 256u : need * 2u;
    auto *nbuf = static_cast<char *>(std::realloc(tls_str_buf, next_cap));
    if (nbuf == nullptr) return "";
    tls_str_buf = nbuf;
    tls_str_cap = next_cap;
  }
  if (p != nullptr && len > 0u) {
    std::memcpy(tls_str_buf, p, len);
  }
  tls_str_buf[len] = '\0';
  return tls_str_buf;
}

const char *aot_host_f64_to_str(double v, uint32_t *out_len) {
  thread_local char tls_num_buf[64] = {};
  const int n = std::snprintf(tls_num_buf, sizeof(tls_num_buf), "%.17g", v);
  const uint32_t ulen = (n > 0 && static_cast<size_t>(n) < sizeof(tls_num_buf))
      ? static_cast<uint32_t>(n)
      : 0u;
  if (out_len != nullptr) {
    *out_len = ulen;
  }
  return tls_num_buf;
}

std::mutex g_aot_module_mutex;
uint8_t *g_aot_mapped_base = nullptr;
size_t g_aot_mapped_size = 0;
uint8_t g_loaded_aot_sha256[32] = {};
std::atomic<JsBradgeAotDispatchFn> g_active_aot_dispatcher{nullptr};
std::atomic<uint32_t> g_active_aot_invocations{0};
std::mutex g_aot_unmap_wait_mutex;
std::condition_variable g_aot_unmap_cv;

JsBradgeAotHostApi g_aot_host_api = {
    0u,
    0u,
    0ull,
    {
        &aot_m1_fabs,
        &aot_m1_floor,
        &aot_m1_ceil,
        &aot_m1_trunc,
        &aot_m1_sqrt,
        &aot_m1_sin,
        &aot_m1_cos,
        &aot_m1_tan,
        &aot_m1_asin,
        &aot_m1_acos,
        &aot_m1_atan,
        &aot_m1_exp,
        &aot_m1_log,
        &aot_m1_log2,
        &aot_m1_log10,
    },
    {
        &aot_m2_fmod,
        &aot_m2_pow,
        &aot_m2_atan2,
        &aot_m2_fmin,
        &aot_m2_fmax,
    },
    &aot_host_alloc,
    &aot_host_free,
    &aot_host_stage_return_str,
    &aot_host_f64_to_str,
};

void unmap_aot_module_locked() noexcept {
  g_active_aot_dispatcher.store(nullptr, std::memory_order_seq_cst);
  if (g_active_aot_invocations.load(std::memory_order_acquire) != 0u) {
    std::unique_lock<std::mutex> wlock(g_aot_unmap_wait_mutex);
    g_aot_unmap_cv.wait(wlock, []() {
      return g_active_aot_invocations.load(std::memory_order_acquire) == 0u;
    });
  }
  g_aot_host_api.session_slot_mask = 0u;
  g_aot_host_api.rt_zero = 0u;
  g_aot_host_api.const_unmask_key = 0ull;
  jsbradge_secure_zero_memory(g_loaded_aot_sha256, sizeof(g_loaded_aot_sha256));
  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_aot_text_cache != nullptr) {
      delete g_aot_text_cache;
      g_aot_text_cache = nullptr;
    }
  }
#ifdef _WIN32
  if (g_aot_mapped_base != nullptr) {
    if (g_aot_mapped_size > 0) {
      DWORD old_prot = 0;
      if (VirtualProtect(g_aot_mapped_base, g_aot_mapped_size, PAGE_READWRITE, &old_prot)) {
        jsbradge_secure_zero_memory(g_aot_mapped_base, g_aot_mapped_size);
      }
    }
    VirtualFree(g_aot_mapped_base, 0, MEM_RELEASE);
    g_aot_mapped_base = nullptr;
    g_aot_mapped_size = 0;
  }
#endif
}

bool map_encrypted_aot_pe_in_memory(
    const uint8_t *pe_bytes,
    size_t pe_len,
    uint32_t entry_rva,
    uint32_t session_slot_mask,
    uint64_t const_unmask_key,
    String &out_error_code) {
#ifndef _WIN32
  (void)pe_bytes;
  (void)pe_len;
  (void)entry_rva;
  (void)session_slot_mask;
  (void)const_unmask_key;
  out_error_code = "E_720";
  return false;
#else
  if (pe_bytes == nullptr || pe_len < 0x200 || pe_len > (32u * 1024u * 1024u)) {
    out_error_code = "E_721";
    return false;
  }

  uint8_t incoming_sha[32];
  sha256_compute(pe_bytes, pe_len, incoming_sha);

  std::lock_guard<std::mutex> lock(g_aot_module_mutex);
  if (g_active_aot_dispatcher.load(std::memory_order_acquire) != nullptr &&
      g_aot_mapped_base != nullptr &&
      std::memcmp(g_loaded_aot_sha256, incoming_sha, 32) == 0 &&
      g_aot_host_api.session_slot_mask == session_slot_mask &&
      g_aot_host_api.const_unmask_key == const_unmask_key) {
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    return true;
  }

  unmap_aot_module_locked();

  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(pe_bytes);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 0x40 ||
      static_cast<size_t>(dos->e_lfanew) + sizeof(IMAGE_NT_HEADERS64) > pe_len) {
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_722";
    return false;
  }

  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(pe_bytes + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE ||
      nt->FileHeader.Machine != IMAGE_FILE_MACHINE_AMD64 ||
      nt->OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_723";
    return false;
  }

  // Enforce zero external imports & zero named exports on raw embedded AOT image
  if (nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_IMPORT) {
    const IMAGE_DATA_DIRECTORY &imp_dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (imp_dir.VirtualAddress != 0 || imp_dir.Size != 0) {
      jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_724";
      return false;
    }
  }
  if (nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_EXPORT) {
    const IMAGE_DATA_DIRECTORY &exp_dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
    if (exp_dir.VirtualAddress != 0 || exp_dir.Size != 0) {
      jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_725";
      return false;
    }
  }

  const size_t size_of_image = nt->OptionalHeader.SizeOfImage;
  const size_t size_of_headers = nt->OptionalHeader.SizeOfHeaders;
  const WORD num_sections = nt->FileHeader.NumberOfSections;
  const size_t sec_table_end = static_cast<size_t>(dos->e_lfanew) +
      offsetof(IMAGE_NT_HEADERS64, OptionalHeader) +
      nt->FileHeader.SizeOfOptionalHeader +
      static_cast<size_t>(num_sections) * sizeof(IMAGE_SECTION_HEADER);
  if (num_sections == 0 || sec_table_end > pe_len ||
      size_of_image < 0x2000 || size_of_image > (32u * 1024u * 1024u) ||
      entry_rva < size_of_headers || entry_rva >= size_of_image) {
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_726";
    return false;
  }

  auto *image_base = static_cast<uint8_t *>(
      VirtualAlloc(nullptr, size_of_image, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE));
  if (image_base == nullptr) {
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_727";
    return false;
  }

  // Deliberately DO NOT copy [0 .. SizeOfHeaders) into image_base so zero MZ/PE signatures exist in RAM!
  const IMAGE_SECTION_HEADER *sec = IMAGE_FIRST_SECTION(nt);
  uint32_t min_section_va = static_cast<uint32_t>(size_of_image);
  for (WORD i = 0; i < num_sections; ++i) {
    const uint32_t va = sec[i].VirtualAddress;
    const uint32_t vs = sec[i].Misc.VirtualSize;
    const uint32_t rs = sec[i].SizeOfRawData;
    const uint32_t raw_off = sec[i].PointerToRawData;
    const uint32_t span = vs > rs ? vs : rs;

    if (va < size_of_headers || uint64_t(va) + uint64_t(span) > uint64_t(size_of_image)) {
      jsbradge_secure_zero_memory(image_base, size_of_image);
      VirtualFree(image_base, 0, MEM_RELEASE);
      jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_728";
      return false;
    }
    if (va < min_section_va) {
      min_section_va = va;
    }
    if (rs > 0 && raw_off > 0) {
      if (uint64_t(raw_off) + uint64_t(rs) > uint64_t(pe_len)) {
        jsbradge_secure_zero_memory(image_base, size_of_image);
        VirtualFree(image_base, 0, MEM_RELEASE);
        jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
        out_error_code = "E_728";
        return false;
      }
      const uint32_t copy_len = (vs != 0 && vs < rs) ? vs : rs;
      std::memcpy(image_base + va, pe_bytes + raw_off, copy_len);
    }
  }

  // Apply 64-bit base relocations (IMAGE_REL_BASED_DIR64)
  const uint64_t reloc_delta = reinterpret_cast<uint64_t>(image_base) - nt->OptionalHeader.ImageBase;
  if (reloc_delta != 0 && nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_BASERELOC) {
    const IMAGE_DATA_DIRECTORY &rel_dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_BASERELOC];
    if (rel_dir.VirtualAddress != 0 && rel_dir.Size >= sizeof(IMAGE_BASE_RELOCATION)) {
      if (uint64_t(rel_dir.VirtualAddress) + uint64_t(rel_dir.Size) > uint64_t(size_of_image)) {
        jsbradge_secure_zero_memory(image_base, size_of_image);
        VirtualFree(image_base, 0, MEM_RELEASE);
        jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
        out_error_code = "E_729";
        return false;
      }
      const uint8_t *rel_ptr = image_base + rel_dir.VirtualAddress;
      const uint8_t *rel_end = rel_ptr + rel_dir.Size;
      while (rel_ptr + sizeof(IMAGE_BASE_RELOCATION) <= rel_end) {
        const auto *blk = reinterpret_cast<const IMAGE_BASE_RELOCATION *>(rel_ptr);
        if (blk->VirtualAddress == 0 && blk->SizeOfBlock == 0) break;
        if (blk->SizeOfBlock < sizeof(IMAGE_BASE_RELOCATION) || rel_ptr + blk->SizeOfBlock > rel_end) {
          jsbradge_secure_zero_memory(image_base, size_of_image);
          VirtualFree(image_base, 0, MEM_RELEASE);
          jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
          out_error_code = "E_729";
          return false;
        }
        const size_t count = (blk->SizeOfBlock - sizeof(IMAGE_BASE_RELOCATION)) / sizeof(uint16_t);
        const auto *entries = reinterpret_cast<const uint16_t *>(rel_ptr + sizeof(IMAGE_BASE_RELOCATION));
        for (size_t j = 0; j < count; ++j) {
          const uint16_t type = entries[j] >> 12;
          const uint32_t rva = blk->VirtualAddress + (entries[j] & 0x0fffu);
          if (type == IMAGE_REL_BASED_ABSOLUTE) continue;
          if (type != IMAGE_REL_BASED_DIR64 || uint64_t(rva) + 8ull > uint64_t(size_of_image)) {
            jsbradge_secure_zero_memory(image_base, size_of_image);
            VirtualFree(image_base, 0, MEM_RELEASE);
            jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
            out_error_code = "E_729";
            return false;
          }
          const uint64_t patched = load_le64(image_base + rva) + reloc_delta;
          store_le64(image_base + rva, patched);
        }
        rel_ptr += blk->SizeOfBlock;
      }
    }
  }

  // Seal header guard pages as PAGE_NOACCESS and apply strict W^X per section
  DWORD old_prot = 0;
  if (min_section_va > 0 && min_section_va <= size_of_image) {
    (void)VirtualProtect(image_base, min_section_va, PAGE_NOACCESS, &old_prot);
  }

  uintptr_t text_addr = 0;
  size_t text_len = 0;

  for (WORD i = 0; i < num_sections; ++i) {
    const uint32_t va = sec[i].VirtualAddress;
    const uint32_t vs = sec[i].Misc.VirtualSize;
    const uint32_t rs = sec[i].SizeOfRawData;
    const size_t sec_span = vs != 0 ? vs : rs;
    if (sec_span == 0) continue;

    // Wipe and unmap .reloc section so relocation metadata leaves zero footprint in RAM
    if (sec[i].Name[0] == '.' && sec[i].Name[1] == 'r' && sec[i].Name[2] == 'e' &&
        sec[i].Name[3] == 'l' && sec[i].Name[4] == 'o' && sec[i].Name[5] == 'c') {
      jsbradge_secure_zero_memory(image_base + va, sec_span);
      (void)VirtualProtect(image_base + va, sec_span, PAGE_NOACCESS, &old_prot);
      continue;
    }

    const uint32_t ch = sec[i].Characteristics;
    const bool is_exec = (ch & IMAGE_SCN_MEM_EXECUTE) != 0u;
    const bool is_write = (ch & IMAGE_SCN_MEM_WRITE) != 0u;
    if (is_exec && is_write) {
      // Never permit RWX pages
      VirtualFree(image_base, 0, MEM_RELEASE);
      jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_730";
      return false;
    }

    const DWORD prot = is_exec
        ? PAGE_EXECUTE_READ
        : (is_write ? PAGE_READWRITE : PAGE_READONLY);
    if (!VirtualProtect(image_base + va, sec_span, prot, &old_prot)) {
      VirtualFree(image_base, 0, MEM_RELEASE);
      jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_730";
      return false;
    }

    if (is_exec) {
      FlushInstructionCache(GetCurrentProcess(), image_base + va, sec_span);
      if (sec[i].Name[0] == '.' && sec[i].Name[1] == 't' && sec[i].Name[2] == 'e' &&
          sec[i].Name[3] == 'x' && sec[i].Name[4] == 't') {
        text_addr = reinterpret_cast<uintptr_t>(image_base + va);
        text_len = (vs != 0 && vs < rs) ? vs : rs;
      }
    }
  }

  const uintptr_t entry_addr = reinterpret_cast<uintptr_t>(image_base + entry_rva);
  if (text_addr == 0 || text_len == 0 || entry_addr < text_addr || entry_addr >= text_addr + text_len) {
    VirtualFree(image_base, 0, MEM_RELEASE);
    jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_731";
    return false;
  }

  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_aot_text_cache == nullptr) {
      g_aot_text_cache = new ModuleTextIntegrityCache();
    }
    *g_aot_text_cache = ModuleTextIntegrityCache{};
    g_aot_text_cache->text_addr = text_addr;
    g_aot_text_cache->text_len = text_len;
    sha256_compute(reinterpret_cast<const uint8_t *>(text_addr), text_len, g_aot_text_cache->full_sha256);
    g_aot_text_cache->initialized = true;
  }

  g_aot_mapped_base = image_base;
  g_aot_mapped_size = size_of_image;
  std::memcpy(g_loaded_aot_sha256, incoming_sha, 32);
  jsbradge_secure_zero_memory(incoming_sha, sizeof(incoming_sha));

  g_aot_host_api.session_slot_mask = session_slot_mask;
  g_aot_host_api.rt_zero = 0u;
  g_aot_host_api.const_unmask_key = const_unmask_key;

  auto fn_dispatch = reinterpret_cast<JsBradgeAotDispatchFn>(entry_addr);
  g_active_aot_dispatcher.store(fn_dispatch, std::memory_order_release);
  register_watched_prologue_internal(reinterpret_cast<const void *>(fn_dispatch));
  return true;
#endif
}

} // namespace

void jsbradge_secure_zero_memory(void *ptr, size_t len) noexcept {
  if (ptr == nullptr || len == 0) return;
  volatile uint8_t *vp = static_cast<volatile uint8_t *>(ptr);
  while (len-- > 0) {
    *vp++ = 0;
  }
}

void jsbradge_register_prologue_watch(const void *fn_ptr) noexcept {
  register_watched_prologue_internal(fn_ptr);
}

bool jsbradge_is_shipping_security_tripped() noexcept {
  return g_shipping_security_tripped.load(std::memory_order_acquire) != 0u;
}

bool jsbradge_periodic_shipping_security_tick() noexcept {
#if defined(_WIN32) && JSBRADGE_SHIPPING
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return true;
  }
  const uint32_t tick = g_periodic_tick_counter.fetch_add(1u, std::memory_order_relaxed);
  if ((tick & 0xffu) != 0x80u) {
    return false;
  }

  uint32_t flags = query_win32_debugger_flags();

  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_self_text_cache != nullptr && g_self_text_cache->initialized &&
        !g_self_text_cache->chunk_tags.empty()) {
      const size_t total_chunks = g_self_text_cache->chunk_tags.size();
      const size_t idx = g_rolling_chunk_cursor.fetch_add(1u, std::memory_order_relaxed) % total_chunks;
      // Recompute exact chunk boundaries matching startup build_module_text_cache
      size_t offset = 0;
      size_t rel_idx = 0;
      size_t cur_chunk = 0;
      while (offset < g_self_text_cache->text_len) {
        size_t chunk_len = (g_self_text_cache->text_len - offset > TEXT_GUARD_CHUNK_SIZE)
            ? TEXT_GUARD_CHUNK_SIZE
            : (g_self_text_cache->text_len - offset);
        while (rel_idx < g_self_text_cache->dir64_reloc_offsets.size() &&
               static_cast<size_t>(g_self_text_cache->dir64_reloc_offsets[rel_idx]) < offset + chunk_len) {
          const size_t roff = static_cast<size_t>(g_self_text_cache->dir64_reloc_offsets[rel_idx]);
          if (roff > offset && roff + 8u > offset + chunk_len) {
            chunk_len = roff - offset;
            break;
          }
          ++rel_idx;
        }
        if (cur_chunk == idx) {
          const uint32_t live_tag = hash_normalized_text_slice(
              g_self_text_cache->text_addr,
              offset,
              chunk_len,
              g_self_text_cache->reloc_delta,
              g_self_text_cache->dir64_reloc_offsets,
              nullptr);
          if (live_tag != g_self_text_cache->chunk_tags[idx]) {
            flags |= 0xe1d2c3b4u;
          }
          break;
        }
        offset += chunk_len;
        ++cur_chunk;
      }
    }

    if (g_aot_text_cache != nullptr && g_aot_text_cache->initialized &&
        g_aot_text_cache->text_addr != 0 && g_aot_text_cache->text_len > 0) {
      uint8_t live_aot_sha[32];
      sha256_compute(
          reinterpret_cast<const uint8_t *>(g_aot_text_cache->text_addr),
          g_aot_text_cache->text_len,
          live_aot_sha);
      if (std::memcmp(live_aot_sha, g_aot_text_cache->full_sha256, 32) != 0) {
        flags |= 0xf0e1d2c3u;
      }
      jsbradge_secure_zero_memory(live_aot_sha, sizeof(live_aot_sha));
    }
  }

  if (flags != 0u) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    g_active_aot_dispatcher.store(nullptr, std::memory_order_release);
    return true;
  }
#endif
  return false;
}

String jsbradge_default_protected_bundle_path() {
  JSB_SCOPED_OBF_STR(def_path, "res://bundle/jsbradge.bundle.jse", 0x59a2e317u);
  return String::utf8(def_path.c_str());
}

bool jsbradge_is_protected_script_stub(const String &content) noexcept {
  JSB_SCOPED_OBF_STR(stub_magic, "JSBPSTUB1", 0x7719c48du);
  return content.begins_with(String::utf8(stub_magic.c_str()));
}

String jsbradge_resolve_protected_bundle_path(const String &manifest_path) {
  if (manifest_path.is_empty()) {
    return jsbradge_default_protected_bundle_path();
  }
  JSB_SCOPED_OBF_STR(ext_jse, ".jse", 0x18273645u);
  const String jse_suffix = String::utf8(ext_jse.c_str());
  if (manifest_path.ends_with(jse_suffix)) {
    return manifest_path;
  }
  if (manifest_path.ends_with(".json")) {
    return manifest_path.trim_suffix(".json") + jse_suffix;
  }
  return manifest_path + jse_suffix;
}

JsBradgeAotDispatchFn jsbradge_get_active_aot_dispatcher() noexcept {
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return nullptr;
  }
  return g_active_aot_dispatcher.load(std::memory_order_acquire);
}

const JsBradgeAotHostApi *jsbradge_get_active_aot_host_api() noexcept {
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return nullptr;
  }
  return &g_aot_host_api;
}

bool jsbradge_try_acquire_aot_invocation(
    JsBradgeAotDispatchFn &out_dispatch,
    const JsBradgeAotHostApi *&out_host) noexcept {
  out_dispatch = nullptr;
  out_host = nullptr;
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return false;
  }
  g_active_aot_invocations.fetch_add(1u, std::memory_order_acq_rel);
  if (g_shipping_security_tripped.load(std::memory_order_acquire) != 0u) {
    jsbradge_release_aot_invocation();
    return false;
  }
  JsBradgeAotDispatchFn fn = g_active_aot_dispatcher.load(std::memory_order_acquire);
  if (fn == nullptr) {
    jsbradge_release_aot_invocation();
    return false;
  }
  out_dispatch = fn;
  out_host = &g_aot_host_api;
  return true;
}

void jsbradge_release_aot_invocation() noexcept {
  if (g_active_aot_invocations.fetch_sub(1u, std::memory_order_acq_rel) == 1u) {
    std::lock_guard<std::mutex> wlock(g_aot_unmap_wait_mutex);
    g_aot_unmap_cv.notify_all();
  }
}

void jsbradge_unload_aot_module() noexcept {
  std::lock_guard<std::mutex> lock(g_aot_module_mutex);
  unmap_aot_module_locked();
}

bool jsbradge_load_protected_bundle(
    const String &archive_path,
    uint32_t expected_v8_version_tag,
    JsBradgeDecodedProtectedBundle &out_bundle) {
  out_bundle.wipe_modules();
  out_bundle = JsBradgeDecodedProtectedBundle{};
  out_bundle.archive_path = archive_path;

  auto set_fail = [&](const String &code, const String &msg) -> bool {
    out_bundle.error_code = code;
    out_bundle.error_message = msg;
    return false;
  };

  if (jsbradge_is_shipping_security_tripped()) {
    return set_fail(JSB_SEC_ERR("E_700", "security_tripped", "Runtime security tripped."));
  }

  Ref<FileAccess> file = FileAccess::open(archive_path, FileAccess::READ);
  if (file.is_null()) {
    return set_fail(JSB_SEC_ERR("E_701", "protected_bundle_missing", "Protected bundle archive cannot be opened."));
  }

  const uint64_t raw_len = file->get_length();
  if (raw_len < 68 || raw_len > (256ull * 1024ull * 1024ull)) {
    return set_fail(JSB_SEC_ERR("E_702", "protected_bundle_corrupted", "Protected bundle archive size is invalid."));
  }

  // 使用独占 std::vector<uint8_t> 读取密文并在退出时清零，避免 Godot PackedByteArray CoW 副本
  std::vector<uint8_t> raw_vec(static_cast<size_t>(raw_len));
  const uint64_t got_len = file->get_buffer(raw_vec.data(), raw_len);
  struct RawVecWiper {
    std::vector<uint8_t> &v;
    ~RawVecWiper() {
      if (!v.empty()) {
        jsbradge_secure_zero_memory(v.data(), v.size());
      }
    }
  } raw_wiper{raw_vec};

  if (got_len != raw_len) {
    return set_fail(JSB_SEC_ERR("E_703", "protected_bundle_read_failed", "Protected bundle archive read incomplete."));
  }

  uint8_t master_key[32];
  if (!resolve_active_master_key(master_key)) {
    return set_fail(JSB_SEC_ERR("E_704", "protected_bundle_key_slot_tampered", "Key slot verification failed."));
  }

  const uint8_t *buf = raw_vec.data();
  const uint8_t *bundle_salt = buf + 0;
  const uint8_t *nonce = buf + 16;
  const uint8_t *masked_meta = buf + 28;
  const uint8_t *header_mac8 = buf + 44;

  uint8_t full_hdr_mac[32];
  hmac_sha256(master_key, 32, buf, 44, full_hdr_mac);
  uint8_t hdr_diff = 0;
  for (int i = 0; i < 8; ++i) {
    hdr_diff |= static_cast<uint8_t>(full_hdr_mac[i] ^ header_mac8[i]);
  }
  jsbradge_secure_zero_memory(full_hdr_mac, sizeof(full_hdr_mac));
  if (hdr_diff != 0) {
    jsbradge_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_705", "protected_bundle_auth_failed", "Header authentication or key mismatch."));
  }

  uint8_t meta_mask_digest[32];
  {
    JSB_SCOPED_OBF_STR(meta_tag, "jb-m2", 0x3b71d29eu);
    Sha256Ctx mctx;
    mctx.update(master_key, 32);
    mctx.update(bundle_salt, 16);
    mctx.update(reinterpret_cast<const uint8_t *>(meta_tag.c_str()), meta_tag.length());
    mctx.finish(meta_mask_digest);
  }

  uint8_t plain_meta[16];
  for (int i = 0; i < 16; ++i) {
    plain_meta[i] = static_cast<uint8_t>(masked_meta[i] ^ meta_mask_digest[i]);
  }
  jsbradge_secure_zero_memory(meta_mask_digest, sizeof(meta_mask_digest));

  const uint32_t format_version = load_le32(plain_meta + 0);
  const uint32_t flags = load_le32(plain_meta + 4);
  const uint32_t v8_version_tag = load_le32(plain_meta + 8);
  const uint32_t ciphertext_len = load_le32(plain_meta + 12);
  jsbradge_secure_zero_memory(plain_meta, sizeof(plain_meta));

  if (format_version != 2u) {
    jsbradge_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_706", "protected_bundle_version_unsupported", "Unsupported bundle format version."));
  }
  if (uint64_t(52) + uint64_t(ciphertext_len) + uint64_t(16) != raw_len) {
    jsbradge_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_707", "protected_bundle_length_mismatch", "Bundle ciphertext length mismatch."));
  }
  if (expected_v8_version_tag != 0 && v8_version_tag != 0 && v8_version_tag != expected_v8_version_tag) {
    jsbradge_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_708", "protected_bundle_v8_version_mismatch", "V8 bytecode version tag mismatch."));
  }

  uint8_t content_key[32];
  {
    JSB_SCOPED_OBF_STR(c_info, "jb-c2", 0x67f2a109u);
    hkdf_sha256_32(master_key, bundle_salt, c_info.c_str(), c_info.length(), content_key);
  }
  jsbradge_secure_zero_memory(master_key, sizeof(master_key));

  uint8_t expected_inner_tag[32];
  sha256_compute(content_key, 32, expected_inner_tag);

  std::vector<uint8_t> plaintext;
  struct PlaintextWiper {
    std::vector<uint8_t> &p;
    ~PlaintextWiper() {
      if (!p.empty()) {
        jsbradge_secure_zero_memory(p.data(), p.size());
      }
    }
  } plain_wiper{plaintext};

  const bool auth_ok = chacha20_poly1305_decrypt(
      content_key,
      nonce,
      buf,
      52,
      buf + 52,
      ciphertext_len,
      buf + 52 + ciphertext_len,
      plaintext);
  jsbradge_secure_zero_memory(content_key, sizeof(content_key));

  if (!auth_ok) {
    jsbradge_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
    return set_fail(JSB_SEC_ERR("E_709", "protected_bundle_auth_failed", "AEAD tag verification failed."));
  }

  const size_t total_plain = plaintext.size();
  if (total_plain < 16) {
    jsbradge_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
    return set_fail(JSB_SEC_ERR("E_710", "protected_bundle_inner_truncated", "Inner payload too short."));
  }

  uint8_t inner_diff = 0;
  for (int i = 0; i < 4; ++i) {
    inner_diff |= static_cast<uint8_t>(plaintext[i] ^ expected_inner_tag[i]);
  }
  jsbradge_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
  if (inner_diff != 0) {
    return set_fail(JSB_SEC_ERR("E_711", "protected_bundle_inner_magic_invalid", "Inner payload tag invalid."));
  }

  size_t cursor = 4;
  auto read_u32 = [&](uint32_t &out_v) -> bool {
    if (cursor + 4 > total_plain) return false;
    out_v = load_le32(plaintext.data() + cursor);
    cursor += 4;
    return true;
  };
  auto read_utf8_string = [&](String &out_s) -> bool {
    uint32_t slen = 0;
    if (!read_u32(slen) || cursor + slen > total_plain) return false;
    out_s = slen == 0
        ? String()
        : String::utf8(reinterpret_cast<const char *>(plaintext.data() + cursor), static_cast<int64_t>(slen));
    cursor += slen;
    return true;
  };

  String manifest_json;
  String script_meta_json;
  if (!read_utf8_string(manifest_json) || !read_utf8_string(script_meta_json)) {
    return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Manifest section truncated."));
  }

  Variant parsed_manifest_var = JSON::parse_string(manifest_json);
  if (!manifest_json.is_empty()) {
    manifest_json = String();
  }
  if (parsed_manifest_var.get_type() != Variant::DICTIONARY) {
    return set_fail(JSB_SEC_ERR("E_713", "protected_bundle_manifest_invalid", "Manifest JSON invalid."));
  }

  Dictionary manifest_dict = Dictionary(parsed_manifest_var);

#if JSBRADGE_SHIPPING
  // 在缓存元数据与提取字节码前强制校验 PCK 完整性清单与运行环境，阻断 .tscn/.gd 注入
  if (!verify_shipping_pck_and_environment(manifest_dict)) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    return set_fail(String("E_716"), String("E_716"));
  }
#endif

  Variant parsed_meta_var = JSON::parse_string(script_meta_json);
  script_meta_json = String();
  if (parsed_meta_var.get_type() == Variant::DICTIONARY) {
    cache_script_metadata_dictionary(archive_path, Dictionary(parsed_meta_var));
  }

  uint32_t module_count = 0;
  if (!read_u32(module_count) || module_count == 0u || module_count > 16384u) {
    return set_fail(JSB_SEC_ERR("E_714", "protected_bundle_module_count_invalid", "Module count invalid."));
  }

  std::vector<JsBradgeProtectedModuleEntry> modules;
  modules.reserve(module_count);
  for (uint32_t i = 0; i < module_count; ++i) {
    JsBradgeProtectedModuleEntry entry;
    uint32_t bc_len = 0;
    if (!read_utf8_string(entry.module_id) ||
        !read_u32(entry.wrapped_utf16_length) ||
        !read_u32(bc_len) ||
        cursor + bc_len > total_plain ||
        entry.module_id.is_empty() ||
        bc_len == 0) {
      for (auto &m : modules) m.wipe_in_place();
      return set_fail(JSB_SEC_ERR("E_715", "protected_bundle_module_entry_invalid", "Module entry malformed."));
    }
    entry.bytecode.resize(bc_len);
    std::memcpy(entry.bytecode.data(), plaintext.data() + cursor, bc_len);
    cursor += bc_len;
    modules.push_back(std::move(entry));
  }

  if ((flags & JSE_FLAG_NATIVE_AOT) != 0u) {
    uint32_t entry_rva = 0;
    uint32_t session_slot_mask = 0;
    uint32_t aot_pe_len = 0;
    if (!read_u32(entry_rva) || !read_u32(session_slot_mask) || cursor + 8u > total_plain) {
      for (auto &m : modules) m.wipe_in_place();
      return set_fail(JSB_SEC_ERR("E_721", "protected_bundle_aot_header_truncated", "Embedded AOT header truncated."));
    }
    const uint64_t const_unmask_key = load_le64(plaintext.data() + cursor);
    cursor += 8u;
    if (!read_u32(aot_pe_len) || aot_pe_len < 0x200u || cursor + aot_pe_len > total_plain) {
      for (auto &m : modules) m.wipe_in_place();
      return set_fail(JSB_SEC_ERR("E_721", "protected_bundle_aot_payload_truncated", "Embedded AOT payload truncated."));
    }

    String aot_err;
    if (!map_encrypted_aot_pe_in_memory(
            plaintext.data() + cursor,
            aot_pe_len,
            entry_rva,
            session_slot_mask,
            const_unmask_key,
            aot_err)) {
      for (auto &m : modules) m.wipe_in_place();
      const String safe_code = aot_err.is_empty() ? String("E_727") : aot_err;
      const String safe_msg = JSBRADGE_SHIPPING
          ? String("E_727")
          : String("Embedded native AOT image failed in-memory W^X mapping.");
      return set_fail(safe_code, safe_msg);
    }
    cursor += aot_pe_len;
  }

  // Plaintext vector (including decrypted bytecode & raw AOT PE image) is wiped in-place immediately
  jsbradge_secure_zero_memory(plaintext.data(), plaintext.size());
  plaintext.clear();

  // Strip internal _pi field before exposing manifest to JS runtime
  {
    JSB_SCOPED_OBF_STR(k_pi, "_pi", 0x47382910u);
    manifest_dict.erase(String::utf8(k_pi.c_str()));
  }

  out_bundle.ok = true;
  out_bundle.format_version = format_version;
  out_bundle.flags = flags;
  out_bundle.v8_version_tag = v8_version_tag;
  out_bundle.parsed_manifest = manifest_dict;
  out_bundle.modules = std::move(modules);
  return true;
}

bool jsbradge_try_resolve_protected_script_metadata(
    const String &script_path,
    JsBradgeScriptMetadata &out_metadata) {
  if (script_path.is_empty()) {
    return false;
  }
  if (jsbradge_is_shipping_security_tripped()) {
    return false;
  }
  {
    std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
    if (g_protected_metadata_cache != nullptr && g_protected_metadata_cache->map.has(script_path)) {
      out_metadata = g_protected_metadata_cache->map[script_path];
      return true;
    }
  }

  const String default_archive = jsbradge_default_protected_bundle_path();
  if (!FileAccess::file_exists(default_archive)) {
    return false;
  }
  JsBradgeDecodedProtectedBundle bundle;
  if (!jsbradge_load_protected_bundle(default_archive, 0u, bundle)) {
    bundle.wipe_modules();
    return false;
  }
  bundle.wipe_modules();

  std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
  if (g_protected_metadata_cache != nullptr && g_protected_metadata_cache->map.has(script_path)) {
    out_metadata = g_protected_metadata_cache->map[script_path];
    return true;
  }
  return false;
}

void jsbradge_clear_protected_bundle_cache() {
  {
    std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
    if (g_protected_metadata_cache != nullptr) {
      delete g_protected_metadata_cache;
      g_protected_metadata_cache = nullptr;
    }
  }
  jsbradge_unload_aot_module();
  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_self_text_cache != nullptr) {
      delete g_self_text_cache;
      g_self_text_cache = nullptr;
    }
  }
}

} // namespace godot
