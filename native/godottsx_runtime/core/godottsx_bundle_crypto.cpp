#include "godottsx_bundle_crypto.h"
#include "godottsx_js_number_format.h"
#include "godottsx_ed25519.h"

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
#include <string>
#include <unordered_map>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <winternl.h>
#include <wintrust.h>
#include <softpub.h>
#include <intrin.h>
#elif defined(__ANDROID__) || defined(__linux__)
#include <cerrno>
#include <elf.h>
#include <fcntl.h>
#include <link.h>
#include <sys/mman.h>
#include <unistd.h>
#endif

namespace godot {

namespace {

inline uint16_t load_le16(const uint8_t *p) noexcept {
  return static_cast<uint16_t>(p[0]) |
      static_cast<uint16_t>(static_cast<uint16_t>(p[1]) << 8);
}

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

#if GODOTTSX_SHIPPING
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
    godottsx_secure_zero_memory(buffer, sizeof(buffer));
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

  godottsx_secure_zero_memory(k_pad, sizeof(k_pad));
  godottsx_secure_zero_memory(ipad, sizeof(ipad));
  godottsx_secure_zero_memory(opad, sizeof(opad));
  godottsx_secure_zero_memory(inner_hash, sizeof(inner_hash));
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

  godottsx_secure_zero_memory(prk, sizeof(prk));
  godottsx_secure_zero_memory(expand_input.data(), expand_input.size());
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
  godottsx_secure_zero_memory(working, sizeof(working));
  godottsx_secure_zero_memory(state, sizeof(state));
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
  godottsx_secure_zero_memory(keystream, sizeof(keystream));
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
    godottsx_secure_zero_memory(clamped, sizeof(clamped));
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
      godottsx_secure_zero_memory(rem, sizeof(rem));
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
  godottsx_secure_zero_memory(otk_block, sizeof(otk_block));

  poly.update_padded_section(aad, aad_len);
  poly.update_padded_section(ciphertext, ciphertext_len);

  uint8_t lengths_block[16];
  store_le64(lengths_block + 0, static_cast<uint64_t>(aad_len));
  store_le64(lengths_block + 8, static_cast<uint64_t>(ciphertext_len));
  poly.blocks(lengths_block, 16, 1u << 24);

  uint8_t computed_tag[16];
  poly.finish(computed_tag);
  godottsx_secure_zero_memory(&poly, sizeof(poly));

  uint8_t diff = 0;
  for (int i = 0; i < 16; ++i) {
    diff |= static_cast<uint8_t>(computed_tag[i] ^ expected_tag[i]);
  }
  godottsx_secure_zero_memory(computed_tag, sizeof(computed_tag));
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
ModuleTextIntegrityCache *g_exe_text_cache = nullptr;
ModuleTextIntegrityCache *g_aot_text_cache = nullptr;
std::atomic<uint32_t> g_entry_caller_verified{0u};
std::atomic<uint32_t> g_entry_caller_tamper_flags{0u};

std::mutex g_allowed_sibling_dlls_mutex;
std::atomic<const std::vector<std::string> *> g_allowed_sibling_dlls_ptr{nullptr};
std::vector<std::unique_ptr<const std::vector<std::string>>> g_allowed_sibling_dlls_retired;
std::atomic<uint32_t> g_pending_external_wintrust_audit{0u};

#if defined(_WIN32) && GODOTTSX_SHIPPING
std::mutex g_ldr_guard_mutex;
void *g_ldr_notification_cookie = nullptr;
std::mutex g_wintrust_cache_mutex;
std::unordered_map<std::string, bool> g_wintrust_cache;
#endif

uint32_t query_watched_prologues_tamper_flags() noexcept {
  uint32_t tamper = 0u;
  for (size_t i = 0; i < 8u; ++i) {
    const auto *p = static_cast<const uint8_t *>(g_watched_prologues[i].load(std::memory_order_acquire));
    if (p == nullptr) continue;
#if defined(_M_X64) || defined(__x86_64__)
    const uint8_t b0 = p[0];
    const uint8_t b1 = p[1];
    if (b0 == 0xccu || (b0 == 0xcdu && b1 == 0x03u) ||
        b0 == 0xe9u || b0 == 0xebu ||
        (b0 == 0xffu && b1 == 0x25u) ||
        (b0 == 0x68u && p[5] == 0xc3u) ||
        ((b0 == 0x48u || b0 == 0x49u) && (b1 >= 0xb8u && b1 <= 0xbfu) &&
         p[10] == 0xffu && (p[11] >= 0xe0u && p[11] <= 0xe7u))) {
      tamper ^= (0x71a2b3c4u + static_cast<uint32_t>(i * 0x9e3779b9u));
    }
#elif defined(__aarch64__)
    const uint32_t insn0 = load_le32(p);
    // ARM64 BRK #imm16 (0xD4200000..0xD43FFFFF) or unconditional B imm26 inline trampoline (0x14000000..0x17FFFFFF)
    if ((insn0 & 0xffe0001fu) == 0xd4200000u || (insn0 & 0xfc000000u) == 0x14000000u) {
      tamper ^= (0x71a2b3c4u + static_cast<uint32_t>(i * 0x9e3779b9u));
    }
#endif
  }
  return tamper;
}

#if GODOTTSX_SHIPPING
#if defined(_WIN32) && defined(_MSC_VER)
#define JSB_INLINE_SHIPPING_FAST_FAIL_TERM()                            \
  do {                                                                  \
    (void)::TerminateProcess(::GetCurrentProcess(), 0xc0000409u);       \
    ::__fastfail(7u);                                                   \
  } while (true)
#elif defined(_WIN32)
#define JSB_INLINE_SHIPPING_FAST_FAIL_TERM()                            \
  do {                                                                  \
    (void)::TerminateProcess(::GetCurrentProcess(), 0xc0000409u);       \
    __builtin_trap();                                                   \
  } while (true)
#elif defined(__ANDROID__) || defined(__linux__)
#define JSB_INLINE_SHIPPING_FAST_FAIL_TERM()                            \
  do {                                                                  \
    ::_exit(137);                                                       \
    __builtin_trap();                                                   \
  } while (true)
#else
#define JSB_INLINE_SHIPPING_FAST_FAIL_TERM()                            \
  do {                                                                  \
    std::abort();                                                       \
  } while (true)
#endif

#ifdef _WIN32
void emit_shipping_abort_stderr_marker() noexcept {
  JSB_SCOPED_OBF_STR(abort_line, "[E_ENV_799]\r\n", 0x69182736u);
  HANDLE h_err = GetStdHandle(STD_ERROR_HANDLE);
  if (h_err != nullptr && h_err != INVALID_HANDLE_VALUE) {
    DWORD written = 0;
    (void)WriteFile(h_err, abort_line.c_str(), static_cast<DWORD>(abort_line.length()), &written, nullptr);
  }
}
#endif

// 仅负责卸除内存模块与尝试输出诊断提示；真正的进程终止指令内联分散到各检测点，防止单点断点或 ret 补丁绕过
void notify_shipping_env_abort_ui_best_effort() noexcept {
  g_shipping_security_tripped.store(1u, std::memory_order_release);
  godottsx_unload_aot_module();

#ifdef _WIN32
  emit_shipping_abort_stderr_marker();

  bool suppress_modal = IsDebuggerPresent() != FALSE;
  if (!suppress_modal) {
    const wchar_t *wcmd = GetCommandLineW();
    if (wcmd != nullptr) {
      JSB_SCOPED_OBF_STR(hl_flag, "--headless", 0x48192a3bu);
      const size_t cmd_len = std::wcslen(wcmd);
      const size_t flen = hl_flag.length();
      for (size_t i = 0; cmd_len >= flen && i + flen <= cmd_len; ++i) {
        bool match = true;
        for (size_t j = 0; j < flen; ++j) {
          wchar_t wc = wcmd[i + j];
          if (wc >= L'A' && wc <= L'Z') wc = static_cast<wchar_t>(wc - L'A' + L'a');
          if (wc != static_cast<wchar_t>(static_cast<uint8_t>(hl_flag.c_str()[j]))) {
            match = false;
            break;
          }
        }
        if (match) {
          suppress_modal = true;
          break;
        }
      }
    }
  }
  if (!suppress_modal) {
    JSB_SCOPED_OBF_STR(env_no_alert, "GDC_SILENT_ENV_GUARD", 0x592a3b4cu);
    char env_val[8] = {};
    if (GetEnvironmentVariableA(env_no_alert.c_str(), env_val, sizeof(env_val)) > 0 && env_val[0] == '1') {
      suppress_modal = true;
    }
  }

  if (!suppress_modal) {
    JSB_SCOPED_OBF_STR(u32_dll, "user32.dll", 0x7a3b4c5du);
    JSB_SCOPED_OBF_STR(mbt_sym, "MessageBoxTimeoutW", 0x8b4c5d6eu);
    HMODULE h_u32 = LoadLibraryA(u32_dll.c_str());
    if (h_u32 != nullptr) {
      using MsgBoxTimeoutWFn = int(WINAPI *)(HWND, LPCWSTR, LPCWSTR, UINT, WORD, DWORD);
      auto fn_mbt = reinterpret_cast<MsgBoxTimeoutWFn>(GetProcAddress(h_u32, mbt_sym.c_str()));
      if (fn_mbt != nullptr) {
        static constexpr uint16_t kEncTitle[8] = {
            uint16_t(0x8fd0u ^ 0xa55au), uint16_t(0x884cu ^ 0xa691u),
            uint16_t(0x73afu ^ 0xa7c8u), uint16_t(0x5883u ^ 0xa8ffu),
            uint16_t(0x5b89u ^ 0xaa36u), uint16_t(0x5168u ^ 0xab6du),
            uint16_t(0x4fddu ^ 0xaca4u), uint16_t(0x62a4u ^ 0xaddbu),
        };
        static constexpr uint16_t kEncBody[36] = {
            uint16_t(0x68c0u ^ 0x5a5au), uint16_t(0x6d4bu ^ 0x5b91u), uint16_t(0x5230u ^ 0x5cc8u),
            uint16_t(0x5f02u ^ 0x5dffu), uint16_t(0x5e38u ^ 0x5f36u), uint16_t(0x8fd0u ^ 0x606du),
            uint16_t(0x884cu ^ 0x61a4u), uint16_t(0x73afu ^ 0x62dbu), uint16_t(0x5883u ^ 0x6412u),
            uint16_t(0x6216u ^ 0x6549u), uint16_t(0x52a8u ^ 0x6680u), uint16_t(0x6001u ^ 0x67b7u),
            uint16_t(0x6a21u ^ 0x68eeu), uint16_t(0x5757u ^ 0x6a25u), uint16_t(0x6ce8u ^ 0x6b5cu),
            uint16_t(0x5165u ^ 0x6c93u), uint16_t(0xff0cu ^ 0x6dcau), uint16_t(0x7a0bu ^ 0x6f01u),
            uint16_t(0x5e8fu ^ 0x7038u), uint16_t(0x5df2u ^ 0x716fu), uint16_t(0x5b89u ^ 0x72a6u),
            uint16_t(0x5168u ^ 0x73ddu), uint16_t(0x7ec8u ^ 0x7514u), uint16_t(0x6b62u ^ 0x764bu),
            uint16_t(0x3002u ^ 0x7782u), uint16_t(0x0028u ^ 0x78b9u), uint16_t(0x0045u ^ 0x79f0u),
            uint16_t(0x005fu ^ 0x7b27u), uint16_t(0x0045u ^ 0x7c5eu), uint16_t(0x004eu ^ 0x7d95u),
            uint16_t(0x0056u ^ 0x7eccu), uint16_t(0x005fu ^ 0x8003u), uint16_t(0x0037u ^ 0x813au),
            uint16_t(0x0039u ^ 0x8271u), uint16_t(0x0039u ^ 0x83a8u), uint16_t(0x0029u ^ 0x84dfu),
        };
        wchar_t w_title[9] = {};
        wchar_t w_body[37] = {};
        for (size_t i = 0; i < 8u; ++i) {
          w_title[i] = static_cast<wchar_t>(kEncTitle[i] ^ uint16_t(0xa55au + i * 0x137u));
        }
        for (size_t i = 0; i < 36u; ++i) {
          w_body[i] = static_cast<wchar_t>(kEncBody[i] ^ uint16_t(0x5a5au + i * 0x137u));
        }
        (void)fn_mbt(nullptr, w_body, w_title, 0x00050010u, 0, 2500u);
        godottsx_secure_zero_memory(w_title, sizeof(w_title));
        godottsx_secure_zero_memory(w_body, sizeof(w_body));
      }
    }
  }
#endif
}

#define JSB_INLINE_SHIPPING_FAST_FAIL(reason_code)                      \
  do {                                                                  \
    (void)(reason_code);                                                \
    notify_shipping_env_abort_ui_best_effort();                         \
    JSB_INLINE_SHIPPING_FAST_FAIL_TERM();                               \
  } while (true)
#endif

const uint8_t *ram_ephemeral_key_mask() noexcept {
  static uint8_t s_mask[32] = {};
  static std::once_flag s_once;
  std::call_once(s_once, []() {
    uint8_t seed_material[64] = {};
    const uintptr_t addr_a = reinterpret_cast<uintptr_t>(&s_mask);
    const uintptr_t addr_b = reinterpret_cast<uintptr_t>(&ram_ephemeral_key_mask);
    store_le64(seed_material + 0, static_cast<uint64_t>(addr_a));
    store_le64(seed_material + 8, static_cast<uint64_t>(addr_b));
#ifdef _WIN32
    LARGE_INTEGER qpc{};
    QueryPerformanceCounter(&qpc);
    store_le64(seed_material + 16, static_cast<uint64_t>(qpc.QuadPart));
    store_le64(seed_material + 24, static_cast<uint64_t>(GetCurrentProcessId()) ^ (static_cast<uint64_t>(GetTickCount64()) << 17u));
#if defined(_M_X64) || defined(__x86_64__)
    store_le64(seed_material + 32, static_cast<uint64_t>(__rdtsc()));
#endif
#else
    store_le64(seed_material + 16, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(&g_text_integrity_mutex)));
#endif
    sha256_compute(seed_material, sizeof(seed_material), s_mask);
    godottsx_secure_zero_memory(seed_material, sizeof(seed_material));
  });
  return s_mask;
}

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
  godottsx_secure_zero_memory(slice_digest, sizeof(slice_digest));
  return tag;
}

bool build_module_text_cache(
    const void *anchor_addr,
    ModuleTextIntegrityCache &out_cache,
    uint32_t *out_timing_anomaly_flag = nullptr) {
  out_cache = ModuleTextIntegrityCache{};
  if (!parse_module_text_and_relocs(
          anchor_addr,
          out_cache.text_addr,
          out_cache.text_len,
          out_cache.reloc_delta,
          out_cache.dir64_reloc_offsets)) {
    return false;
  }

  // 先将代码段各物理页读入内存（不计入哈希计时），消除机械盘冷启动缺页换入引发的误判
  {
    const auto *prefault_ptr = reinterpret_cast<const volatile uint8_t *>(out_cache.text_addr);
    volatile uint8_t prefault_sink = 0u;
    for (size_t page_off = 0u; page_off < out_cache.text_len; page_off += 4096u) {
      prefault_sink ^= prefault_ptr[page_off];
    }
    if (out_cache.text_len > 0u) {
      prefault_sink ^= prefault_ptr[out_cache.text_len - 1u];
    }
    (void)prefault_sink;
  }

  LARGE_INTEGER qpc_freq{}, qpc_start{}, qpc_end{};
  QueryPerformanceFrequency(&qpc_freq);
  QueryPerformanceCounter(&qpc_start);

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

  QueryPerformanceCounter(&qpc_end);
  out_cache.initialized = true;
  if (out_timing_anomaly_flag != nullptr && qpc_freq.QuadPart > 0) {
    const int64_t elapsed_ms = ((qpc_end.QuadPart - qpc_start.QuadPart) * 1000ll) / qpc_freq.QuadPart;
    // 正常内存哈希约数十至数百毫秒；若整个哈希区间超过 5000ms 说明正在遭遇调试器暂停、单步或页保护跟踪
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
      const bool hw_bp_active =
          (((ctx.Dr7 & 0x03ull) != 0ull) && (ctx.Dr0 != 0ull)) ||
          (((ctx.Dr7 & 0x0cull) != 0ull) && (ctx.Dr1 != 0ull)) ||
          (((ctx.Dr7 & 0x30ull) != 0ull) && (ctx.Dr2 != 0ull)) ||
          (((ctx.Dr7 & 0xc0ull) != 0ull) && (ctx.Dr3 != 0ull));
      if (hw_bp_active) {
        tamper ^= 0xc391e84bu;
      }
    }
  }
  tamper |= query_watched_prologues_tamper_flags();
  return tamper;
}

std::string normalize_win32_wide_path_lower(const wchar_t *raw_wpath, size_t raw_wlen) {
  if (raw_wpath == nullptr || raw_wlen == 0) return std::string();
  std::wstring winput(raw_wpath, raw_wlen);
  wchar_t long_buf[2048] = {};
  const DWORD long_len = (winput.find(L'~') != std::wstring::npos)
      ? GetLongPathNameW(winput.c_str(), long_buf, 2047)
      : 0u;
  const wchar_t *src = (long_len > 0 && long_len < 2047) ? long_buf : winput.c_str();
  const size_t src_len = (long_len > 0 && long_len < 2047) ? static_cast<size_t>(long_len) : winput.size();

  int utf8_len = WideCharToMultiByte(CP_UTF8, 0, src, static_cast<int>(src_len), nullptr, 0, nullptr, nullptr);
  if (utf8_len <= 0) return std::string();
  std::string out(static_cast<size_t>(utf8_len), '\0');
  WideCharToMultiByte(CP_UTF8, 0, src, static_cast<int>(src_len), out.data(), utf8_len, nullptr, nullptr);
  for (char &ch : out) {
    if (ch == '\\') ch = '/';
    else if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
  }
  if (out.rfind("//?/", 0) == 0 || out.rfind("/??/", 0) == 0) {
    out.erase(0, 4);
  }
  while (out.size() > 1 && out.back() == '/') {
    out.pop_back();
  }
  return out;
}

void split_dir_and_filename(const std::string &norm_path, std::string &out_dir, std::string &out_file) {
  const size_t slash = norm_path.find_last_of('/');
  if (slash == std::string::npos) {
    out_dir.clear();
    out_file = norm_path;
  } else {
    out_dir = norm_path.substr(0, slash);
    out_file = norm_path.substr(slash + 1);
  }
}

bool ascii_contains_ci(const char *hay, size_t hay_max_len, const char *needle_lower, size_t needle_len) noexcept {
  if (hay == nullptr || needle_lower == nullptr || needle_len == 0) return false;
  size_t actual_len = 0;
  while (actual_len < hay_max_len && hay[actual_len] != '\0') {
    ++actual_len;
  }
  if (actual_len < needle_len) return false;
  for (size_t i = 0; i + needle_len <= actual_len; ++i) {
    bool match = true;
    for (size_t j = 0; j < needle_len; ++j) {
      char c = hay[i + j];
      if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
      if (c != needle_lower[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

bool ascii_equals_ci(const char *s, size_t s_max_len, const char *target_lower, size_t target_len) noexcept {
  if (s == nullptr || target_lower == nullptr) return false;
  size_t actual_len = 0;
  while (actual_len < s_max_len && s[actual_len] != '\0') {
    ++actual_len;
  }
  if (actual_len != target_len) return false;
  for (size_t i = 0; i < target_len; ++i) {
    char c = s[i];
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
    if (c != target_lower[i]) return false;
  }
  return true;
}

bool is_known_re_module_filename(const std::string &mod_file) noexcept {
  if (mod_file.empty()) return false;
  JSB_SCOPED_OBF_STR(inj_frida, "frida", 0x19283701u);
  JSB_SCOPED_OBF_STR(inj_veh, "vehdebug", 0x19283702u);
  JSB_SCOPED_OBF_STR(inj_shk, "speedhack", 0x19283703u);
  JSB_SCOPED_OBF_STR(inj_mhk, "minhook", 0x19283704u);
  JSB_SCOPED_OBF_STR(inj_det, "detours", 0x19283705u);
  JSB_SCOPED_OBF_STR(inj_scy, "scylla", 0x19283706u);
  JSB_SCOPED_OBF_STR(inj_x64, "x64dbg", 0x19283707u);
  JSB_SCOPED_OBF_STR(inj_ce, "cheatengine", 0x19283708u);
  JSB_SCOPED_OBF_STR(inj_lua, "luaclient-", 0x19283709u);
  JSB_SCOPED_OBF_STR(inj_tit, "titanengine", 0x1928370au);
  JSB_SCOPED_OBF_STR(inj_hyp, "hyperhide", 0x1928370bu);
  return mod_file.find(inj_frida.c_str()) != std::string::npos ||
      mod_file.find(inj_veh.c_str()) != std::string::npos ||
      mod_file.find(inj_shk.c_str()) != std::string::npos ||
      mod_file.find(inj_mhk.c_str()) != std::string::npos ||
      mod_file.find(inj_det.c_str()) != std::string::npos ||
      mod_file.find(inj_scy.c_str()) != std::string::npos ||
      mod_file.find(inj_x64.c_str()) != std::string::npos ||
      mod_file.find(inj_ce.c_str()) != std::string::npos ||
      mod_file.find(inj_lua.c_str()) != std::string::npos ||
      mod_file.find(inj_tit.c_str()) != std::string::npos ||
      mod_file.find(inj_hyp.c_str()) != std::string::npos;
}

#if GODOTTSX_SHIPPING
struct Win32TrustedRootsCache {
  std::string win_dir_prefix;
  std::string prog_files_prefix;
  std::string prog_files_x86_prefix;
  std::string exe_dir_lower;
  std::string self_dir_lower;
  std::string self_dll_lower;
  HMODULE h_self = nullptr;
  HMODULE h_exe = nullptr;
  const void *fn_load_lib_a = nullptr;
  const void *fn_load_lib_w = nullptr;
  const void *fn_load_lib_ex_a = nullptr;
  const void *fn_load_lib_ex_w = nullptr;
  const void *fn_kb_load_lib_a = nullptr;
  const void *fn_kb_load_lib_w = nullptr;
  const void *fn_kb_load_lib_ex_a = nullptr;
  const void *fn_kb_load_lib_ex_w = nullptr;
  const void *fn_ldr_load_dll = nullptr;
  using NtQueryInfoThreadFn = LONG(NTAPI *)(HANDLE, ULONG, PVOID, ULONG, PULONG);
  NtQueryInfoThreadFn fn_nt_query_thread = nullptr;
};

const Win32TrustedRootsCache &get_win32_trusted_roots(const void *self_anchor_addr) noexcept {
  static Win32TrustedRootsCache s_roots;
  static std::once_flag s_once;
  std::call_once(s_once, [self_anchor_addr]() {
    wchar_t w_win[MAX_PATH + 8] = {};
    const UINT wlen = GetSystemWindowsDirectoryW(w_win, MAX_PATH);
    if (wlen > 0 && wlen < MAX_PATH) {
      s_roots.win_dir_prefix = normalize_win32_wide_path_lower(w_win, wlen);
      if (!s_roots.win_dir_prefix.empty() && s_roots.win_dir_prefix.back() != '/') {
        s_roots.win_dir_prefix.push_back('/');
      }
      // 直接从内核只读 NtSystemRoot 所在系统盘推导 Program Files 根路径，阻断环境变量伪造绕过
      if (s_roots.win_dir_prefix.size() >= 3u &&
          s_roots.win_dir_prefix[1] == ':' &&
          s_roots.win_dir_prefix[2] == '/') {
        const std::string sys_drive = s_roots.win_dir_prefix.substr(0, 3u);
        JSB_SCOPED_OBF_STR(pf_rel, "program files/", 0x3198a411u);
        JSB_SCOPED_OBF_STR(pf86_rel, "program files (x86)/", 0x3198a412u);
        s_roots.prog_files_prefix = sys_drive + pf_rel.c_str();
        s_roots.prog_files_x86_prefix = sys_drive + pf86_rel.c_str();
      }
    }

    s_roots.h_exe = GetModuleHandleW(nullptr);
    if (self_anchor_addr != nullptr) {
      (void)GetModuleHandleExW(
          GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
          reinterpret_cast<LPCWSTR>(self_anchor_addr),
          &s_roots.h_self);
    }
    wchar_t w_path[2048] = {};
    if (s_roots.h_exe != nullptr) {
      const DWORD elen = GetModuleFileNameW(s_roots.h_exe, w_path, 2047);
      if (elen > 0) {
        std::string exe_file;
        split_dir_and_filename(normalize_win32_wide_path_lower(w_path, elen), s_roots.exe_dir_lower, exe_file);
      }
    }
    if (s_roots.h_self != nullptr) {
      const DWORD slen = GetModuleFileNameW(s_roots.h_self, w_path, 2047);
      if (slen > 0) {
        split_dir_and_filename(normalize_win32_wide_path_lower(w_path, slen), s_roots.self_dir_lower, s_roots.self_dll_lower);
      }
    }

    JSB_SCOPED_OBF_STR(k32_name, "kernel32.dll", 0x4129b501u);
    JSB_SCOPED_OBF_STR(kb_name, "kernelbase.dll", 0x4129b502u);
    JSB_SCOPED_OBF_STR(nt_name, "ntdll.dll", 0x4129b503u);
    JSB_SCOPED_OBF_STR(lla_sym, "LoadLibraryA", 0x4129b504u);
    JSB_SCOPED_OBF_STR(llw_sym, "LoadLibraryW", 0x4129b505u);
    JSB_SCOPED_OBF_STR(llexa_sym, "LoadLibraryExA", 0x4129b506u);
    JSB_SCOPED_OBF_STR(llexw_sym, "LoadLibraryExW", 0x4129b507u);
    JSB_SCOPED_OBF_STR(ldr_ll_sym, "LdrLoadDll", 0x4129b508u);
    JSB_SCOPED_OBF_STR(ntq_thr_sym, "NtQueryInformationThread", 0x4129b509u);

    if (HMODULE hk32 = GetModuleHandleA(k32_name.c_str())) {
      s_roots.fn_load_lib_a = reinterpret_cast<const void *>(GetProcAddress(hk32, lla_sym.c_str()));
      s_roots.fn_load_lib_w = reinterpret_cast<const void *>(GetProcAddress(hk32, llw_sym.c_str()));
      s_roots.fn_load_lib_ex_a = reinterpret_cast<const void *>(GetProcAddress(hk32, llexa_sym.c_str()));
      s_roots.fn_load_lib_ex_w = reinterpret_cast<const void *>(GetProcAddress(hk32, llexw_sym.c_str()));
    }
    if (HMODULE hkb = GetModuleHandleA(kb_name.c_str())) {
      s_roots.fn_kb_load_lib_a = reinterpret_cast<const void *>(GetProcAddress(hkb, lla_sym.c_str()));
      s_roots.fn_kb_load_lib_w = reinterpret_cast<const void *>(GetProcAddress(hkb, llw_sym.c_str()));
      s_roots.fn_kb_load_lib_ex_a = reinterpret_cast<const void *>(GetProcAddress(hkb, llexa_sym.c_str()));
      s_roots.fn_kb_load_lib_ex_w = reinterpret_cast<const void *>(GetProcAddress(hkb, llexw_sym.c_str()));
    }
    if (HMODULE hnt = GetModuleHandleA(nt_name.c_str())) {
      s_roots.fn_ldr_load_dll = reinterpret_cast<const void *>(GetProcAddress(hnt, ldr_ll_sym.c_str()));
      s_roots.fn_nt_query_thread =
          reinterpret_cast<Win32TrustedRootsCache::NtQueryInfoThreadFn>(GetProcAddress(hnt, ntq_thr_sym.c_str()));
    }
  });
  return s_roots;
}

bool is_in_trusted_win32_system_root(
    const Win32TrustedRootsCache &roots,
    const std::string &mod_norm) noexcept {
  if (!roots.win_dir_prefix.empty() && mod_norm.rfind(roots.win_dir_prefix, 0) == 0) {
    return true;
  }
  if (!roots.prog_files_prefix.empty() && mod_norm.rfind(roots.prog_files_prefix, 0) == 0) {
    return true;
  }
  if (!roots.prog_files_x86_prefix.empty() && mod_norm.rfind(roots.prog_files_x86_prefix, 0) == 0) {
    return true;
  }
  return false;
}

bool pe_image_has_embedded_security_dir(const void *dll_base) noexcept {
  if (dll_base == nullptr) return false;
  const auto *base = static_cast<const uint8_t *>(dll_base);
  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(base);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 0x40 || dos->e_lfanew > 0x1000) {
    return false;
  }
  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(base + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE ||
      nt->OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC ||
      nt->OptionalHeader.NumberOfRvaAndSizes <= IMAGE_DIRECTORY_ENTRY_SECURITY) {
    return false;
  }
  const IMAGE_DATA_DIRECTORY &sdir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_SECURITY];
  return sdir.VirtualAddress != 0u && sdir.Size >= 0x80u;
}

bool verify_win32_authenticode_cached(const std::wstring &wpath, const std::string &mod_norm) {
  if (wpath.empty() || mod_norm.empty()) return false;
  {
    std::lock_guard<std::mutex> wlock(g_wintrust_cache_mutex);
    const auto it = g_wintrust_cache.find(mod_norm);
    if (it != g_wintrust_cache.end()) {
      return it->second;
    }
  }

  using WinVerifyTrustFn = LONG(WINAPI *)(HWND, GUID *, LPVOID);
  static WinVerifyTrustFn s_fn_wvt = nullptr;
  static std::once_flag s_wvt_once;
  std::call_once(s_wvt_once, []() {
    JSB_SCOPED_OBF_STR(wt_dll, "wintrust.dll", 0x5219c811u);
    JSB_SCOPED_OBF_STR(wvt_sym, "WinVerifyTrust", 0x5219c812u);
    if (HMODULE h_wt = LoadLibraryA(wt_dll.c_str())) {
      s_fn_wvt = reinterpret_cast<WinVerifyTrustFn>(GetProcAddress(h_wt, wvt_sym.c_str()));
    }
  });
  if (s_fn_wvt == nullptr) {
    return false;
  }

  // 动态还原 WINTRUST_ACTION_GENERIC_VERIFY_V2 GUID，避免静态常量特征
  volatile uint32_t gmask = 0x5a3c9e17u;
  const uint32_t gm = gmask;
  GUID action_guid{};
  action_guid.Data1 = (0x00aac56bu ^ 0x5a3c9e17u) ^ gm;
  action_guid.Data2 = static_cast<uint16_t>((0xcd44u ^ 0x9e17u) ^ (gm & 0xffffu));
  action_guid.Data3 = static_cast<uint16_t>((0x11d0u ^ 0x5a3cu) ^ ((gm >> 16u) & 0xffffu));
  const uint8_t d4[8] = {0x8cu, 0xc2u, 0x00u, 0xc0u, 0x4fu, 0xc2u, 0x95u, 0xeeu};
  std::memcpy(action_guid.Data4, d4, 8u);

  WINTRUST_FILE_INFO fi{};
  fi.cbStruct = sizeof(fi);
  fi.pcwszFilePath = wpath.c_str();

  WINTRUST_DATA wtd{};
  wtd.cbStruct = sizeof(wtd);
  wtd.dwUIChoice = WTD_UI_NONE;
  wtd.fdwRevocationChecks = WTD_REVOKE_NONE;
  wtd.dwUnionChoice = WTD_CHOICE_FILE;
  wtd.pFile = &fi;
  wtd.dwStateAction = WTD_STATEACTION_VERIFY;
  wtd.dwProvFlags = WTD_CACHE_ONLY_URL_RETRIEVAL;

  const LONG status = s_fn_wvt(static_cast<HWND>(INVALID_HANDLE_VALUE), &action_guid, &wtd);
  wtd.dwStateAction = WTD_STATEACTION_CLOSE;
  (void)s_fn_wvt(static_cast<HWND>(INVALID_HANDLE_VALUE), &action_guid, &wtd);

  const bool trusted = (status == 0);
  {
    std::lock_guard<std::mutex> wlock(g_wintrust_cache_mutex);
    g_wintrust_cache[mod_norm] = trusted;
  }
  return trusted;
}

struct JsbLdrUnicodeString {
  USHORT Length;
  USHORT MaximumLength;
  PWSTR Buffer;
};

struct JsbLdrDllLoadedNotificationData {
  ULONG Flags;
  const JsbLdrUnicodeString *FullDllName;
  const JsbLdrUnicodeString *BaseDllName;
  PVOID DllBase;
  ULONG SizeOfImage;
};

union JsbLdrDllNotificationData {
  JsbLdrDllLoadedNotificationData Loaded;
  JsbLdrDllLoadedNotificationData Unloaded;
};

using JsbLdrDllNotificationFn = VOID(CALLBACK *)(
    ULONG NotificationReason,
    const JsbLdrDllNotificationData *NotificationData,
    PVOID Context);

VOID CALLBACK win32_ldr_dll_notification_callback(
    ULONG notification_reason,
    const JsbLdrDllNotificationData *notification_data,
    PVOID context) {
  if (notification_reason != 1ul || notification_data == nullptr) {
    return;
  }
  static thread_local bool t_in_ldr_cb = false;
  if (t_in_ldr_cb) {
    return;
  }
  struct ScopedLdrReentryGuard {
    bool &flag;
    explicit ScopedLdrReentryGuard(bool &f) noexcept : flag(f) { flag = true; }
    ~ScopedLdrReentryGuard() { flag = false; }
  } guard(t_in_ldr_cb);

  const Win32TrustedRootsCache &roots = get_win32_trusted_roots(context);

  // 1. 拦截 CreateRemoteThread(LoadLibrary*) 与反射式 MEM_PRIVATE Shellcode 线程注入（在 DllMain 执行前熔断）
  if (roots.fn_nt_query_thread != nullptr) {
    const void *win32_start_addr = nullptr;
    if (roots.fn_nt_query_thread(
            GetCurrentThread(),
            9ul,
            &win32_start_addr,
            sizeof(win32_start_addr),
            nullptr) >= 0 &&
        win32_start_addr != nullptr) {
      if (win32_start_addr == roots.fn_load_lib_a ||
          win32_start_addr == roots.fn_load_lib_w ||
          win32_start_addr == roots.fn_load_lib_ex_a ||
          win32_start_addr == roots.fn_load_lib_ex_w ||
          win32_start_addr == roots.fn_kb_load_lib_a ||
          win32_start_addr == roots.fn_kb_load_lib_w ||
          win32_start_addr == roots.fn_kb_load_lib_ex_a ||
          win32_start_addr == roots.fn_kb_load_lib_ex_w ||
          win32_start_addr == roots.fn_ldr_load_dll) {
        g_shipping_security_tripped.store(1u, std::memory_order_release);
        emit_shipping_abort_stderr_marker();
        JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
      }
      MEMORY_BASIC_INFORMATION mbi{};
      if (VirtualQuery(win32_start_addr, &mbi, sizeof(mbi)) == sizeof(mbi) &&
          mbi.State == MEM_COMMIT &&
          mbi.Type == MEM_PRIVATE) {
        g_shipping_security_tripped.store(1u, std::memory_order_release);
        emit_shipping_abort_stderr_marker();
        JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
      }
    }
  }

  HMODULE h_mod = static_cast<HMODULE>(notification_data->Loaded.DllBase);
  if (h_mod == nullptr || h_mod == roots.h_self || h_mod == roots.h_exe) {
    return;
  }
  const JsbLdrUnicodeString *full_ustr = notification_data->Loaded.FullDllName;
  if (full_ustr == nullptr || full_ustr->Buffer == nullptr || full_ustr->Length < 2u) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    emit_shipping_abort_stderr_marker();
    JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
  }

  const std::string mod_norm = normalize_win32_wide_path_lower(
      full_ustr->Buffer,
      full_ustr->Length / sizeof(wchar_t));
  std::string mod_dir, mod_file;
  split_dir_and_filename(mod_norm, mod_dir, mod_file);

  if (is_known_re_module_filename(mod_file)) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    emit_shipping_abort_stderr_marker();
    JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
  }

  if (!roots.exe_dir_lower.empty() && mod_dir == roots.exe_dir_lower) {
    JSB_SCOPED_OBF_STR(jb_pfx, "godottsx", 0x61a2b301u);
    JSB_SCOPED_OBF_STR(gdn_pfx, "gd_native_", 0x61a2b302u);
    if (mod_file == roots.self_dll_lower ||
        mod_file.rfind(jb_pfx.c_str(), 0) == 0 ||
        mod_file.rfind(gdn_pfx.c_str(), 0) == 0) {
      g_shipping_security_tripped.store(1u, std::memory_order_release);
      emit_shipping_abort_stderr_marker();
      JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
    }
    if (const auto *allowed_siblings = g_allowed_sibling_dlls_ptr.load(std::memory_order_acquire);
        allowed_siblings != nullptr) {
      if (std::find(allowed_siblings->begin(), allowed_siblings->end(), mod_file) ==
          allowed_siblings->end()) {
        g_shipping_security_tripped.store(1u, std::memory_order_release);
        emit_shipping_abort_stderr_marker();
        JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
      }
    }
    return;
  }

  if (!roots.self_dir_lower.empty() && mod_dir == roots.self_dir_lower) {
    return;
  }

  if (is_in_trusted_win32_system_root(roots, mod_norm)) {
    return;
  }

  // 非系统目录的外部动态库：一律拒绝临时目录，且必须具备嵌入式 Authenticode 证书表并在加载锁外通过 WinVerifyTrust 校验
  JSB_SCOPED_OBF_STR(tmp_sub_a, "/appdata/local/temp/", 0x2a3b4c01u);
  JSB_SCOPED_OBF_STR(tmp_sub_b, "/windows/temp/", 0x2a3b4c02u);
  if (mod_norm.find(tmp_sub_a.c_str()) != std::string::npos ||
      mod_norm.find(tmp_sub_b.c_str()) != std::string::npos ||
      !pe_image_has_embedded_security_dir(h_mod)) {
    g_shipping_security_tripped.store(1u, std::memory_order_release);
    emit_shipping_abort_stderr_marker();
    JSB_INLINE_SHIPPING_FAST_FAIL_TERM();
  }
  g_pending_external_wintrust_audit.store(1u, std::memory_order_release);
}

void install_win32_ldr_dll_whitelist_guard(const void *self_anchor_addr) noexcept {
  (void)get_win32_trusted_roots(self_anchor_addr);
  std::lock_guard<std::mutex> lock(g_ldr_guard_mutex);
  if (g_ldr_notification_cookie != nullptr) {
    return;
  }
  HMODULE h_pinned_self = nullptr;
  (void)GetModuleHandleExW(
      GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
      reinterpret_cast<LPCWSTR>(self_anchor_addr),
      &h_pinned_self);

  JSB_SCOPED_OBF_STR(nt_name, "ntdll.dll", 0x71829301u);
  JSB_SCOPED_OBF_STR(reg_sym, "LdrRegisterDllNotification", 0x71829302u);
  if (HMODULE h_nt = GetModuleHandleA(nt_name.c_str())) {
    using LdrRegisterDllNotificationFn = LONG(NTAPI *)(ULONG, JsbLdrDllNotificationFn, PVOID, PVOID *);
    auto fn_reg = reinterpret_cast<LdrRegisterDllNotificationFn>(GetProcAddress(h_nt, reg_sym.c_str()));
    if (fn_reg != nullptr) {
      void *cookie = nullptr;
      if (fn_reg(0ul, &win32_ldr_dll_notification_callback, const_cast<void *>(self_anchor_addr), &cookie) >= 0) {
        g_ldr_notification_cookie = cookie;
      }
    }
  }
}

void uninstall_win32_ldr_dll_whitelist_guard() noexcept {
  std::lock_guard<std::mutex> lock(g_ldr_guard_mutex);
  if (g_ldr_notification_cookie == nullptr) {
    return;
  }
  JSB_SCOPED_OBF_STR(nt_name, "ntdll.dll", 0x71829303u);
  JSB_SCOPED_OBF_STR(unreg_sym, "LdrUnregisterDllNotification", 0x71829304u);
  if (HMODULE h_nt = GetModuleHandleA(nt_name.c_str())) {
    using LdrUnregisterDllNotificationFn = LONG(NTAPI *)(PVOID);
    auto fn_unreg = reinterpret_cast<LdrUnregisterDllNotificationFn>(GetProcAddress(h_nt, unreg_sym.c_str()));
    if (fn_unreg != nullptr) {
      (void)fn_unreg(g_ldr_notification_cookie);
    }
  }
  g_ldr_notification_cookie = nullptr;
}

// 收紧当前进程内核对象 DACL：剥夺外部普通用户进程的 PROCESS_VM_READ / PROCESS_CREATE_THREAD / WRITE_DAC 权限
void harden_win32_process_kernel_dacl() noexcept {
  static std::once_flag s_dacl_once;
  std::call_once(s_dacl_once, []() {
    JSB_SCOPED_OBF_STR(adv_dll, "advapi32.dll", 0x8291a401u);
    HMODULE h_adv = LoadLibraryA(adv_dll.c_str());
    if (h_adv == nullptr) return;

    JSB_SCOPED_OBF_STR(s_opt, "OpenProcessToken", 0x8291a402u);
    JSB_SCOPED_OBF_STR(s_gti, "GetTokenInformation", 0x8291a403u);
    JSB_SCOPED_OBF_STR(s_aais, "AllocateAndInitializeSid", 0x8291a404u);
    JSB_SCOPED_OBF_STR(s_fsid, "FreeSid", 0x8291a405u);
    JSB_SCOPED_OBF_STR(s_glsid, "GetLengthSid", 0x8291a406u);
    JSB_SCOPED_OBF_STR(s_iacl, "InitializeAcl", 0x8291a407u);
    JSB_SCOPED_OBF_STR(s_aaace, "AddAccessAllowedAce", 0x8291a408u);
    JSB_SCOPED_OBF_STR(s_ssi, "SetSecurityInfo", 0x8291a409u);

    using OpenProcTokFn = BOOL(WINAPI *)(HANDLE, DWORD, PHANDLE);
    using GetTokInfoFn = BOOL(WINAPI *)(HANDLE, TOKEN_INFORMATION_CLASS, LPVOID, DWORD, PDWORD);
    using AllocInitSidFn = BOOL(WINAPI *)(
        PSID_IDENTIFIER_AUTHORITY, BYTE, DWORD, DWORD, DWORD, DWORD, DWORD, DWORD, DWORD, DWORD, PSID *);
    using FreeSidFn = PVOID(WINAPI *)(PSID);
    using GetLenSidFn = DWORD(WINAPI *)(PSID);
    using InitAclFn = BOOL(WINAPI *)(PACL, DWORD, DWORD);
    using AddAllowAceFn = BOOL(WINAPI *)(PACL, DWORD, DWORD, PSID);
    using SetSecInfoFn = DWORD(WINAPI *)(HANDLE, int, SECURITY_INFORMATION, PSID, PSID, PACL, PACL);

    auto fn_opt = reinterpret_cast<OpenProcTokFn>(GetProcAddress(h_adv, s_opt.c_str()));
    auto fn_gti = reinterpret_cast<GetTokInfoFn>(GetProcAddress(h_adv, s_gti.c_str()));
    auto fn_aais = reinterpret_cast<AllocInitSidFn>(GetProcAddress(h_adv, s_aais.c_str()));
    auto fn_fsid = reinterpret_cast<FreeSidFn>(GetProcAddress(h_adv, s_fsid.c_str()));
    auto fn_glsid = reinterpret_cast<GetLenSidFn>(GetProcAddress(h_adv, s_glsid.c_str()));
    auto fn_iacl = reinterpret_cast<InitAclFn>(GetProcAddress(h_adv, s_iacl.c_str()));
    auto fn_aaace = reinterpret_cast<AddAllowAceFn>(GetProcAddress(h_adv, s_aaace.c_str()));
    auto fn_ssi = reinterpret_cast<SetSecInfoFn>(GetProcAddress(h_adv, s_ssi.c_str()));
    if (!fn_opt || !fn_gti || !fn_aais || !fn_fsid || !fn_glsid || !fn_iacl || !fn_aaace || !fn_ssi) {
      return;
    }

    HANDLE h_tok = nullptr;
    if (!fn_opt(GetCurrentProcess(), TOKEN_QUERY, &h_tok) || h_tok == nullptr) {
      return;
    }
    alignas(8) uint8_t tok_user_buf[256] = {};
    DWORD ret_len = 0;
    const BOOL got_user = fn_gti(h_tok, TokenUser, tok_user_buf, sizeof(tok_user_buf), &ret_len);
    CloseHandle(h_tok);
    if (!got_user) {
      return;
    }
    PSID user_sid = reinterpret_cast<TOKEN_USER *>(tok_user_buf)->User.Sid;
    if (user_sid == nullptr) {
      return;
    }

    SID_IDENTIFIER_AUTHORITY nt_auth = SECURITY_NT_AUTHORITY;
    SID_IDENTIFIER_AUTHORITY creator_auth = SECURITY_CREATOR_SID_AUTHORITY;
    PSID sys_sid = nullptr;
    PSID owner_rights_sid = nullptr;
    if (!fn_aais(&nt_auth, 1, SECURITY_LOCAL_SYSTEM_RID, 0, 0, 0, 0, 0, 0, 0, &sys_sid)) {
      return;
    }
    if (!fn_aais(&creator_auth, 1, 4u /*SECURITY_CREATOR_OWNER_RIGHTS_RID*/, 0, 0, 0, 0, 0, 0, 0, &owner_rights_sid)) {
      fn_fsid(sys_sid);
      return;
    }

    const DWORD acl_bytes =
        sizeof(ACL) +
        3u * (sizeof(ACCESS_ALLOWED_ACE) - sizeof(DWORD)) +
        fn_glsid(sys_sid) +
        fn_glsid(user_sid) +
        fn_glsid(owner_rights_sid) +
        32u;
    std::vector<uint8_t> acl_buf(acl_bytes, 0u);
    auto *pacl = reinterpret_cast<PACL>(acl_buf.data());

    // 仅保留 SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE (0x00101001u)
    // 并通过 OWNER_RIGHTS (S-1-3-4 = READ_CONTROL) 覆盖所有者隐式 WRITE_DAC 权限，防止外部恢复 DACL
    constexpr DWORD kMinimalUserProcessAccess =
        SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE;
    if (fn_iacl(pacl, acl_bytes, ACL_REVISION) &&
        fn_aaace(pacl, ACL_REVISION, PROCESS_ALL_ACCESS, sys_sid) &&
        fn_aaace(pacl, ACL_REVISION, kMinimalUserProcessAccess, user_sid) &&
        fn_aaace(pacl, ACL_REVISION, READ_CONTROL, owner_rights_sid)) {
      constexpr int kSeKernelObject = 6;
      constexpr SECURITY_INFORMATION kSecFlags =
          DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION;
      (void)fn_ssi(GetCurrentProcess(), kSeKernelObject, kSecFlags, nullptr, nullptr, pacl, nullptr);
    }

    fn_fsid(owner_rights_sid);
    fn_fsid(sys_sid);
  });
}
#endif

uint32_t query_win32_module_and_proxy_tamper_flags(
    const void *self_anchor_addr,
    std::vector<std::string> *out_extra_local_dlls = nullptr) {
  uint32_t tamper = 0u;
  if (out_extra_local_dlls != nullptr) {
    out_extra_local_dlls->clear();
  }

  if (g_entry_caller_verified.load(std::memory_order_acquire) != 1u ||
      g_entry_caller_tamper_flags.load(std::memory_order_acquire) != 0u) {
    tamper ^= (0x37c91e5bu ^ g_entry_caller_tamper_flags.load(std::memory_order_relaxed));
  }

  HMODULE h_self = nullptr;
  if (!GetModuleHandleExW(
          GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
          reinterpret_cast<LPCWSTR>(self_anchor_addr),
          &h_self) ||
      h_self == nullptr) {
    return tamper ^ 0x41b2c3d4u;
  }
  HMODULE h_exe = GetModuleHandleW(nullptr);
  if (h_exe == nullptr || h_exe == h_self) {
    return tamper ^ 0x49c2d3e4u;
  }

  wchar_t w_self_path[2048] = {};
  wchar_t w_exe_path[2048] = {};
  const DWORD self_plen = GetModuleFileNameW(h_self, w_self_path, 2047);
  const DWORD exe_plen = GetModuleFileNameW(h_exe, w_exe_path, 2047);
  if (self_plen == 0 || exe_plen == 0) {
    return tamper ^ 0x4fd2e3f4u;
  }

  const std::string self_norm = normalize_win32_wide_path_lower(w_self_path, self_plen);
  const std::string exe_norm = normalize_win32_wide_path_lower(w_exe_path, exe_plen);
  std::string self_dir, self_file, exe_dir, exe_file;
  split_dir_and_filename(self_norm, self_dir, self_file);
  split_dir_and_filename(exe_norm, exe_dir, exe_file);

  // Extract expected DLL filename & single export symbol directly from h_self's own PE Export Directory
  std::string self_exp_dll_lower;
  std::string self_exp_sym_lower;
  {
    const auto *sbase = reinterpret_cast<const uint8_t *>(h_self);
    const auto *sdos = reinterpret_cast<const IMAGE_DOS_HEADER *>(sbase);
    if (sdos->e_magic == IMAGE_DOS_SIGNATURE && sdos->e_lfanew >= 0x40 && sdos->e_lfanew < 0x1000) {
      const auto *snt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(sbase + sdos->e_lfanew);
      if (snt->Signature == IMAGE_NT_SIGNATURE &&
          snt->OptionalHeader.Magic == IMAGE_NT_OPTIONAL_HDR64_MAGIC &&
          snt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_EXPORT) {
        const size_t simg = snt->OptionalHeader.SizeOfImage;
        const IMAGE_DATA_DIRECTORY &sedir = snt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
        if (sedir.VirtualAddress != 0 &&
            sedir.Size >= sizeof(IMAGE_EXPORT_DIRECTORY) &&
            uint64_t(sedir.VirtualAddress) + uint64_t(sedir.Size) <= uint64_t(simg)) {
          const auto *sexp = reinterpret_cast<const IMAGE_EXPORT_DIRECTORY *>(sbase + sedir.VirtualAddress);
          if (sexp->NumberOfFunctions != 1u || sexp->NumberOfNames != 1u) {
            tamper ^= 0x50112233u;
          }
          if (sexp->Name != 0 && sexp->Name < simg) {
            const char *dn = reinterpret_cast<const char *>(sbase + sexp->Name);
            for (size_t k = 0; k < 64u && sexp->Name + k < simg && dn[k] != '\0'; ++k) {
              char c = dn[k];
              if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
              self_exp_dll_lower.push_back(c);
            }
          }
          if (sexp->AddressOfNames != 0 && uint64_t(sexp->AddressOfNames) + 4ull <= uint64_t(simg) &&
              sexp->NumberOfNames >= 1u) {
            const uint32_t snrva = *reinterpret_cast<const uint32_t *>(sbase + sexp->AddressOfNames);
            if (snrva != 0 && snrva < simg) {
              const char *sn = reinterpret_cast<const char *>(sbase + snrva);
              for (size_t k = 0; k < 96u && snrva + k < simg && sn[k] != '\0'; ++k) {
                char c = sn[k];
                if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
                self_exp_sym_lower.push_back(c);
              }
            }
          }
        }
      }
    }
  }
  if (self_exp_dll_lower.empty() || self_exp_sym_lower.empty()) {
    tamper ^= 0x50998877u;
  }

  JSB_SCOPED_OBF_STR(exp_brand_sub, "godottsx", 0x73a4b5c6u);
  JSB_SCOPED_OBF_STR(exp_stealth_sub, "gd_native_", 0x8192a3b4u);
  JSB_SCOPED_OBF_STR(exp_init_sub, "_library_init", 0x84b5c6d7u);
  JSB_SCOPED_OBF_STR(exp_addon_sub, "/addons/godottsx_runtime/bin/windows/release", 0x95c6d7e8u);

  // 1. Exact filename check: renaming gd_native_core.dll / godottsx_runtime.dll -> *_orig.dll immediately trips!
  if (!self_exp_dll_lower.empty() && self_file != self_exp_dll_lower) {
    tamper ^= 0x51a2b3c4u;
  }

  // 2. Named module handle identity check: detects proxy forwarder DLL loaded ahead of h_self
  if (!self_exp_dll_lower.empty() && self_exp_dll_lower.size() < 63u) {
    wchar_t w_dll_name[64] = {};
    for (size_t i = 0; i < self_exp_dll_lower.size(); ++i) {
      w_dll_name[i] = static_cast<wchar_t>(static_cast<uint8_t>(self_exp_dll_lower[i]));
    }
    HMODULE h_named = GetModuleHandleW(w_dll_name);
    godottsx_secure_zero_memory(w_dll_name, sizeof(w_dll_name));
    if (h_named != h_self) {
      tamper ^= 0x62b3c4d5u;
    }
  }

  // 3. Directory check: h_self must sit beside Game.exe (or standard addon bin dir)
  const bool in_exe_root = (!exe_dir.empty() && self_dir == exe_dir);
  const bool in_addon_rel = (!exe_dir.empty() && self_dir == (exe_dir + exp_addon_sub.c_str()));
  if (!in_exe_root && !in_addon_rel) {
    tamper ^= 0x73c4d5e6u;
  }

  // 4. Walk PEB->Ldr->InMemoryOrderModuleList synchronized with OS loader lock.
  //    Never allocate heap memory, lock mutexes, or call WinVerifyTrust while holding the loader lock.
#if defined(_M_X64) || defined(__x86_64__)
  const auto *peb = reinterpret_cast<const PEB *>(__readgsqword(0x60));
  if (peb != nullptr && peb->Ldr != nullptr) {
    using LdrLockLoaderLockFn = LONG(NTAPI *)(ULONG, ULONG *, PVOID *);
    using LdrUnlockLoaderLockFn = LONG(NTAPI *)(ULONG, PVOID);
    LdrLockLoaderLockFn fn_ldr_lock = nullptr;
    LdrUnlockLoaderLockFn fn_ldr_unlock = nullptr;
    {
      JSB_SCOPED_OBF_STR(nt_mod_name, "ntdll.dll", 0x518293a1u);
      JSB_SCOPED_OBF_STR(lock_sym, "LdrLockLoaderLock", 0x518293a2u);
      JSB_SCOPED_OBF_STR(unlock_sym, "LdrUnlockLoaderLock", 0x518293a3u);
      if (HMODULE h_nt = GetModuleHandleA(nt_mod_name.c_str())) {
        fn_ldr_lock = reinterpret_cast<LdrLockLoaderLockFn>(GetProcAddress(h_nt, lock_sym.c_str()));
        fn_ldr_unlock = reinterpret_cast<LdrUnlockLoaderLockFn>(GetProcAddress(h_nt, unlock_sym.c_str()));
      }
    }

    struct LdrModuleSnapItem {
      HMODULE h_mod = nullptr;
      size_t wpath_off = 0;
      size_t wpath_len = 0;
      bool has_sec_dir = false;
    };
    std::vector<LdrModuleSnapItem> snap_items(160u);
    std::vector<wchar_t> snap_wchars(160u * 260u);
    size_t snap_count = 0u;
    uint32_t export_tamper = 0u;
    bool snapshot_ok = false;

    if (fn_ldr_lock != nullptr && fn_ldr_unlock != nullptr) {
      constexpr int kMaxLdrAttempts = 4;
      for (int attempt = 0; attempt < kMaxLdrAttempts; ++attempt) {
        snap_count = 0u;
        export_tamper = 0u;
        size_t used_wchars = 0u;
        size_t needed_items = 0u;
        size_t needed_wchars = 0u;
        bool need_grow = false;
        bool list_consistent = true;

        ULONG disp = 0ul;
        PVOID cookie = nullptr;
        const ULONG lock_flags = (attempt + 1 < kMaxLdrAttempts) ? 0x02ul : 0x00ul;
        const LONG lock_st = fn_ldr_lock(lock_flags, &disp, &cookie);
        const bool locked = (lock_st >= 0) && (lock_flags == 0x00ul || disp == 1ul);
        if (!locked) {
          Sleep(1);
          continue;
        }

        struct ScopedLdrUnlock {
          LdrUnlockLoaderLockFn fn;
          PVOID ck;
          ~ScopedLdrUnlock() {
            if (fn != nullptr && ck != nullptr) {
              (void)fn(0ul, ck);
            }
          }
        } unlock_guard{fn_ldr_unlock, cookie};

        const LIST_ENTRY *head = &peb->Ldr->InMemoryOrderModuleList;
        const LIST_ENTRY *prev = head;
        const LIST_ENTRY *curr = head->Flink;
        size_t guard_steps = 0u;
        while (curr != nullptr && curr != head) {
          if (curr->Blink != prev || ++guard_steps > 2048u) {
            list_consistent = false;
            break;
          }
          const auto *ldr_entry = CONTAINING_RECORD(curr, LDR_DATA_TABLE_ENTRY, InMemoryOrderLinks);
          prev = curr;
          curr = curr->Flink;

          HMODULE h_mod = static_cast<HMODULE>(ldr_entry->DllBase);
          if (h_mod == nullptr || h_mod == h_self) continue;

          const auto *base = reinterpret_cast<const uint8_t *>(h_mod);
          const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(base);
          if (dos->e_magic == IMAGE_DOS_SIGNATURE && dos->e_lfanew >= 0x40 && dos->e_lfanew < 0x1000) {
            const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(base + dos->e_lfanew);
            if (nt->Signature == IMAGE_NT_SIGNATURE &&
                nt->OptionalHeader.Magic == IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
              const size_t img_size = nt->OptionalHeader.SizeOfImage;
              if (nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_EXPORT) {
                const IMAGE_DATA_DIRECTORY &edir =
                    nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
                if (edir.VirtualAddress != 0 &&
                    edir.Size >= sizeof(IMAGE_EXPORT_DIRECTORY) &&
                    uint64_t(edir.VirtualAddress) + uint64_t(edir.Size) <= uint64_t(img_size)) {
                  const auto *exp = reinterpret_cast<const IMAGE_EXPORT_DIRECTORY *>(base + edir.VirtualAddress);
                  if (exp->Name != 0 && exp->Name < img_size && !self_exp_dll_lower.empty()) {
                    if (ascii_equals_ci(
                            reinterpret_cast<const char *>(base + exp->Name),
                            img_size - exp->Name,
                            self_exp_dll_lower.c_str(),
                            self_exp_dll_lower.size())) {
                      export_tamper ^= 0x84d5e6f7u;
                    }
                  }
                  const uint32_t n_names = exp->NumberOfNames < 8192u ? exp->NumberOfNames : 8192u;
                  if (exp->AddressOfNames != 0 && !self_exp_sym_lower.empty() &&
                      uint64_t(exp->AddressOfNames) + uint64_t(n_names) * 4ull <= uint64_t(img_size)) {
                    const auto *name_rvas = reinterpret_cast<const uint32_t *>(base + exp->AddressOfNames);
                    for (uint32_t i = 0; i < n_names; ++i) {
                      const uint32_t nrva = name_rvas[i];
                      if (nrva != 0 && nrva < img_size) {
                        if (ascii_equals_ci(
                                reinterpret_cast<const char *>(base + nrva),
                                img_size - nrva,
                                self_exp_sym_lower.c_str(),
                                self_exp_sym_lower.size())) {
                          export_tamper ^= 0x95e6f708u;
                          break;
                        }
                      }
                    }
                  }
                  const uint32_t n_funcs = exp->NumberOfFunctions < 8192u ? exp->NumberOfFunctions : 8192u;
                  if (exp->AddressOfFunctions != 0 &&
                      uint64_t(exp->AddressOfFunctions) + uint64_t(n_funcs) * 4ull <= uint64_t(img_size)) {
                    const auto *func_rvas = reinterpret_cast<const uint32_t *>(base + exp->AddressOfFunctions);
                    for (uint32_t i = 0; i < n_funcs; ++i) {
                      const uint32_t frva = func_rvas[i];
                      if (frva >= edir.VirtualAddress && frva < edir.VirtualAddress + edir.Size) {
                        const size_t max_fwd = (edir.VirtualAddress + edir.Size) - frva;
                        const char *fwd_str = reinterpret_cast<const char *>(base + frva);
                        if ((!self_exp_sym_lower.empty() &&
                             ascii_contains_ci(fwd_str, max_fwd, self_exp_sym_lower.c_str(), self_exp_sym_lower.size())) ||
                            ascii_contains_ci(fwd_str, max_fwd, exp_brand_sub.c_str(), exp_brand_sub.length()) ||
                            ascii_contains_ci(fwd_str, max_fwd, exp_stealth_sub.c_str(), exp_stealth_sub.length()) ||
                            ascii_contains_ci(fwd_str, max_fwd, exp_init_sub.c_str(), exp_init_sub.length())) {
                          export_tamper ^= 0xa6f70819u;
                          break;
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          if (h_mod != h_exe && ldr_entry->FullDllName.Buffer != nullptr && ldr_entry->FullDllName.Length >= 2u) {
            const size_t wlen = static_cast<size_t>(ldr_entry->FullDllName.Length) / sizeof(wchar_t);
            ++needed_items;
            needed_wchars += wlen;
            if (!need_grow && snap_count < snap_items.size() && used_wchars + wlen <= snap_wchars.size()) {
              LdrModuleSnapItem &dst = snap_items[snap_count++];
              dst.h_mod = h_mod;
              dst.wpath_off = used_wchars;
              dst.wpath_len = wlen;
#if GODOTTSX_SHIPPING
              dst.has_sec_dir = pe_image_has_embedded_security_dir(h_mod);
#else
              dst.has_sec_dir = true;
#endif
              std::memcpy(snap_wchars.data() + used_wchars, ldr_entry->FullDllName.Buffer, wlen * sizeof(wchar_t));
              used_wchars += wlen;
            } else {
              need_grow = true;
            }
          }
        }
        if (curr == nullptr) {
          list_consistent = false;
        }

        // Release loader lock BEFORE any heap resize, path I/O, mutex, or WinVerifyTrust call!
        (void)fn_ldr_unlock(0ul, cookie);
        unlock_guard.ck = nullptr;

        if (!list_consistent) {
          Sleep(1);
          continue;
        }
        if (need_grow) {
          if (needed_items >= snap_items.size()) {
            snap_items.resize(needed_items + 64u);
          }
          if (needed_wchars >= snap_wchars.size()) {
            snap_wchars.resize(needed_wchars + 64u * 260u);
          }
          continue;
        }
        snapshot_ok = true;
        break;
      }
    }

    if (!snapshot_ok) {
      tamper ^= 0xe71a2b3cu;
    } else {
      tamper ^= export_tamper;
      for (size_t idx = 0u; idx < snap_count; ++idx) {
        const LdrModuleSnapItem &item = snap_items[idx];
        const wchar_t *raw_wptr = snap_wchars.data() + item.wpath_off;
        const std::string mod_norm = normalize_win32_wide_path_lower(raw_wptr, item.wpath_len);
        std::string mod_dir, mod_file;
        split_dir_and_filename(mod_norm, mod_dir, mod_file);
        if (is_known_re_module_filename(mod_file)) {
          tamper ^= 0xe13579bdu;
        }
        if (!exe_dir.empty() && mod_dir == exe_dir && !mod_file.empty()) {
          JSB_SCOPED_OBF_STR(gdn_pfx, "gd_native_", 0x3b4c5d01u);
          if (mod_file.rfind(exp_brand_sub.c_str(), 0) == 0 ||
              mod_file.rfind(gdn_pfx.c_str(), 0) == 0) {
            tamper ^= 0xb708192au;
          } else if (out_extra_local_dlls != nullptr) {
            out_extra_local_dlls->push_back(mod_file);
          }
        } else if (!mod_dir.empty() && mod_dir != self_dir) {
          JSB_SCOPED_OBF_STR(tmp_sub_a, "/appdata/local/temp/", 0x2a3b4c01u);
          JSB_SCOPED_OBF_STR(tmp_sub_b, "/windows/temp/", 0x2a3b4c02u);
          if (mod_norm.find(tmp_sub_a.c_str()) != std::string::npos ||
              mod_norm.find(tmp_sub_b.c_str()) != std::string::npos) {
            tamper ^= 0xd92a3b4cu;
          } else {
#if GODOTTSX_SHIPPING
            const Win32TrustedRootsCache &roots = get_win32_trusted_roots(self_anchor_addr);
            if (!is_in_trusted_win32_system_root(roots, mod_norm)) {
              const std::wstring w_mod_full(raw_wptr, item.wpath_len);
              if (!item.has_sec_dir ||
                  !verify_win32_authenticode_cached(w_mod_full, mod_norm)) {
                tamper ^= 0xd92a3b4cu;
              }
            }
#endif
          }
        }
      }
    }
  }
#endif

  // 5. Scan exe_dir on disk for renamed gd_native_*.dll / godottsx*.dll or sideloaded hijacker DLLs
  if (in_exe_root) {
    std::wstring w_exe_str(w_exe_path, exe_plen);
    const size_t last_sep = w_exe_str.find_last_of(L"\\/");
    if (last_sep != std::wstring::npos) {
      JSB_SCOPED_OBF_STR(dll_glob_ascii, "\\*.dll", 0xa1b2c3d4u);
      JSB_SCOPED_OBF_STR(gdn_pfx2, "gd_native_", 0x3b4c5d01u);
      std::wstring pattern = w_exe_str.substr(0, last_sep);
      for (size_t i = 0; i < dll_glob_ascii.length(); ++i) {
        pattern.push_back(static_cast<wchar_t>(static_cast<uint8_t>(dll_glob_ascii.c_str()[i])));
      }
      WIN32_FIND_DATAW ffd{};
      HANDLE h_find = FindFirstFileW(pattern.c_str(), &ffd);
      if (h_find != INVALID_HANDLE_VALUE) {
        do {
          if ((ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0) {
            const std::string disk_file = normalize_win32_wide_path_lower(ffd.cFileName, std::wcslen(ffd.cFileName));
            if (!disk_file.empty() && disk_file != self_exp_dll_lower) {
              if (disk_file.rfind(exp_brand_sub.c_str(), 0) == 0 ||
                  disk_file.rfind(gdn_pfx2.c_str(), 0) == 0) {
                tamper ^= 0xc8192a3bu;
              } else if (out_extra_local_dlls != nullptr) {
                out_extra_local_dlls->push_back(disk_file);
              }
            }
          }
        } while (FindNextFileW(h_find, &ffd));
        FindClose(h_find);
      }
    }
  }

  return tamper;
}
#elif defined(__ANDROID__) || defined(__linux__)

struct ElfSelfRxProbeCtx {
  uintptr_t anchor = 0;
  bool found = false;
  uint8_t sha256[32] = {};
};

static int locate_self_elf_rx_phdr_cb(struct dl_phdr_info *info, size_t, void *data) {
  auto *ctx = static_cast<ElfSelfRxProbeCtx *>(data);
  if (info == nullptr || info->dlpi_phdr == nullptr || ctx == nullptr) {
    return 0;
  }
  const uintptr_t load_bias = static_cast<uintptr_t>(info->dlpi_addr);
  for (uint16_t i = 0; i < info->dlpi_phnum; ++i) {
    const auto &ph = info->dlpi_phdr[i];
    if (ph.p_type != PT_LOAD || (ph.p_flags & PF_X) == 0u || ph.p_filesz == 0u) {
      continue;
    }
    const uintptr_t seg_start = load_bias + static_cast<uintptr_t>(ph.p_vaddr);
    const uintptr_t seg_end = seg_start + static_cast<uintptr_t>(ph.p_memsz);
    if (ctx->anchor >= seg_start && ctx->anchor < seg_end) {
      sha256_compute(
          reinterpret_cast<const uint8_t *>(seg_start),
          static_cast<size_t>(ph.p_filesz),
          ctx->sha256);
      ctx->found = true;
      return 1;
    }
  }
  return 0;
}

bool compute_elf_self_rx_sha256(const void *anchor_addr, uint8_t out_sha256[32]) noexcept {
  ElfSelfRxProbeCtx ctx;
  ctx.anchor = reinterpret_cast<uintptr_t>(anchor_addr);
  (void)dl_iterate_phdr(&locate_self_elf_rx_phdr_cb, &ctx);
  if (!ctx.found) {
    return false;
  }
  std::memcpy(out_sha256, ctx.sha256, 32);
  godottsx_secure_zero_memory(ctx.sha256, sizeof(ctx.sha256));
  return true;
}

uint32_t query_android_debugger_flags() noexcept {
  JSB_SCOPED_OBF_STR(proc_status, "/proc/self/status", 0x57a913e2u);
  JSB_SCOPED_OBF_STR(tracer_key, "TracerPid:", 0x2c48f19bu);
  const int fd = ::open(proc_status.c_str(), O_RDONLY | O_CLOEXEC);
  if (fd < 0) return 0u;
  char buf[2048];
  const ssize_t n = ::read(fd, buf, sizeof(buf) - 1);
  ::close(fd);
  if (n <= 0) return 0u;
  buf[n] = '\0';
  const char *hit = std::strstr(buf, tracer_key.c_str());
  if (hit != nullptr) {
    hit += tracer_key.length();
    while (*hit == ' ' || *hit == '\t') ++hit;
    if (*hit >= '1' && *hit <= '9') {
      godottsx_secure_zero_memory(buf, sizeof(buf));
      return 0x73b9d15fu | query_watched_prologues_tamper_flags();
    }
  }
  godottsx_secure_zero_memory(buf, sizeof(buf));
  return query_watched_prologues_tamper_flags();
}
#endif

// ---------------- 4-Shard Dispersed Whitebox Key Slots + 12-Round Nonlinear ARX ----------------
// 4 个独立 64 字节分片（各含 16B 定位槽[烙印时覆写为随机噪声/验证标签] + 16B 分片随机盐 + 32B 掩码份额）

struct alignas(16) GodotTSXWhiteboxShard {
  uint8_t bytes[64];
};

volatile const GodotTSXWhiteboxShard g_jb_wb_shard_0 = {{
    0xd1u, 0x8au, 0x4fu, 0x23u, 0x9cu, 0x7eu, 0x11u, 0xb5u,
    0x62u, 0xf0u, 0x38u, 0xa9u, 0x54u, 0xc7u, 0x0eu, 0x83u,
}};

volatile const uint64_t g_jb_decoy_table_a[4] = {
    0x736f6d6570736575ull, 0x646f72616e646f6dull, 0x6c7967656e657261ull, 0x7465646279746573ull,
};

volatile const GodotTSXWhiteboxShard g_jb_wb_shard_1 = {{
    0x7bu, 0x35u, 0xe2u, 0x91u, 0x08u, 0xd4u, 0x6au, 0x5fu,
    0xc3u, 0x19u, 0x8eu, 0x47u, 0xf6u, 0x2cu, 0xb0u, 0x71u,
}};

volatile const uint64_t g_jb_decoy_table_b[4] = {
    0x243f6a8885a308d3ull, 0x13198a2e03707344ull, 0xa4093822299f31d0ull, 0x082efa98ec4e6c89ull,
};

volatile const GodotTSXWhiteboxShard g_jb_wb_shard_2 = {{
    0x4eu, 0xc9u, 0x17u, 0x86u, 0xb2u, 0x53u, 0xf8u, 0x3du,
    0x95u, 0x60u, 0x2au, 0xe1u, 0x7cu, 0x04u, 0xd8u, 0xabu,
}};

volatile const uint64_t g_jb_decoy_table_c[4] = {
    0x452821e638d01377ull, 0xbe5466cf34e90c6cull, 0xc0ac29b7c97c50ddull, 0x3f84d5b5b5470917ull,
};

volatile const GodotTSXWhiteboxShard g_jb_wb_shard_3 = {{
    0x93u, 0x26u, 0xbdu, 0x64u, 0xe7u, 0x1au, 0x75u, 0xc0u,
    0x3fu, 0x88u, 0xd2u, 0x59u, 0x0bu, 0xf4u, 0x41u, 0x9eu,
}};

volatile const GodotTSXWhiteboxShard g_jb_wb_ed25519_pub = {{
    0x5eu, 0xa1u, 0x7cu, 0x39u, 0xd4u, 0x0bu, 0x82u, 0xf6u,
    0x19u, 0x6du, 0xc5u, 0x48u, 0xebu, 0x20u, 0x97u, 0x3au,
}};

// ---------------- Randomized-ISA Polymorphic Micro-VM (GtxMicroVm) ----------------
// 768B 加密程序槽（16B 定位魔数[烙印时覆写为随机 Nonce] + 256B 同态操作码映射表 + 16B 头 + 64B 常量池 + 416B 滚动加密字节码）
// C++ 代码段内不含任何固定白盒派生或反洗牌算法公式，每包独立随机生成指令集编码、寄存器分配与轮拓扑

struct alignas(16) GodotTSXWhiteboxVmSlot {
  uint8_t bytes[768];
};

volatile const GodotTSXWhiteboxVmSlot g_jb_wb_vm_prog = {{
    0xa7u, 0x4du, 0xe9u, 0x1cu, 0x63u, 0xb8u, 0x25u, 0xf2u,
    0x59u, 0x8eu, 0xd4u, 0x31u, 0xc6u, 0x70u, 0x1bu, 0x9au,
}};

struct GtxUnwrappedVmProg {
  uint8_t op_lut[256]{};
  uint16_t insn_count = 0;
  uint16_t param_a = 0;
  uint16_t param_b = 0;
  uint16_t param_c = 0;
  uint32_t seed0 = 0;
  uint32_t seed1 = 0;
  uint32_t consts[16]{};
  uint32_t enc_insns[104]{};

  ~GtxUnwrappedVmProg() {
    godottsx_secure_zero_memory(this, sizeof(*this));
  }
};

inline uint32_t gtx_vm_pc_mask(uint32_t pc, uint32_t s0, uint32_t s1) noexcept {
  uint32_t m = static_cast<uint32_t>(uint64_t(s0) + uint64_t(pc + 1u) * uint64_t(s1 | 1u));
  m ^= m >> 15u;
  m = static_cast<uint32_t>(uint64_t(m) * 0x2c1b3c6du);
  const uint32_t r = (pc & 15u) + 1u;
  m ^= rotl32(m, r);
  return m;
}

void gtx_vm_unwrap_program(
    const uint8_t raw_image768[768],
    const uint8_t bind_key32[32],
    GtxUnwrappedVmProg &out_prog) noexcept {
  uint8_t plain[752];
  const uint32_t init_ctr = load_le32(raw_image768 + 12);
  chacha20_xor(bind_key32, init_ctr, raw_image768, raw_image768 + 16, plain, sizeof(plain));

  std::memcpy(out_prog.op_lut, plain, 256u);
  out_prog.insn_count = load_le16(plain + 256u);
  if (out_prog.insn_count > 104u) {
    out_prog.insn_count = 104u;
  }
  out_prog.param_a = load_le16(plain + 258u);
  out_prog.param_b = load_le16(plain + 260u);
  out_prog.param_c = load_le16(plain + 262u);
  out_prog.seed0 = load_le32(plain + 264u);
  out_prog.seed1 = load_le32(plain + 268u);

  for (uint32_t i = 0; i < 16u; ++i) {
    out_prog.consts[i] = load_le32(plain + 272u + i * 4u);
  }
  for (uint32_t i = 0; i < 104u; ++i) {
    out_prog.enc_insns[i] = load_le32(plain + 336u + i * 4u);
  }
  godottsx_secure_zero_memory(plain, sizeof(plain));
}

void gtx_vm_run_unwrapped(
    const GtxUnwrappedVmProg &prog,
    uint32_t init_r0,
    uint32_t init_r1,
    const uint32_t K[12],
    uint32_t V[8]) noexcept {
  uint32_t R[16];
  R[0] = init_r0;
  R[1] = init_r1;
  for (uint32_t i = 2u; i < 16u; ++i) {
    R[i] = prog.consts[i] ^ K[i % 12u];
  }

  const uint32_t n_insns = (prog.insn_count <= 104u) ? prog.insn_count : 104u;
  uint32_t pc = 0u;
  uint32_t steps = 0u;

  while (pc < n_insns && steps++ < 4096u) {
    const uint32_t cur_pc = pc++;
    const uint32_t insn = prog.enc_insns[cur_pc] ^ gtx_vm_pc_mask(cur_pc, prog.seed0, prog.seed1);
    const uint8_t op_alias = static_cast<uint8_t>(insn & 0xffu);
    const uint32_t op_id = static_cast<uint32_t>(prog.op_lut[op_alias]) % 24u;
    const uint32_t dst = (insn >> 8u) & 15u;
    const uint32_t src = (insn >> 12u) & 15u;
    const uint32_t imm16 = (insn >> 16u) & 0xffffu;

    switch (op_id) {
      case 0u:
        R[dst] = imm16;
        break;
      case 1u:
        R[dst] = R[src];
        break;
      case 2u:
        R[dst] = prog.consts[imm16 & 15u];
        break;
      case 3u:
        R[dst] = K[(R[src] + imm16) % 12u];
        break;
      case 4u:
        R[dst] = V[(R[src] + imm16) & 7u];
        break;
      case 5u:
        V[(R[src] + imm16) & 7u] = R[dst];
        break;
      case 6u:
        R[dst] = R[dst] + R[src] + imm16;
        break;
      case 7u:
        R[dst] = R[dst] - R[src] - imm16;
        break;
      case 8u:
        R[dst] = R[dst] ^ R[src] ^ imm16;
        break;
      case 9u:
        R[dst] = R[dst] | R[src] | imm16;
        break;
      case 10u:
        R[dst] = R[dst] & (imm16 != 0u ? imm16 : R[src]);
        break;
      case 11u:
        R[dst] = static_cast<uint32_t>(uint64_t(R[dst]) * uint64_t(R[src]));
        break;
      case 12u:
        R[dst] = static_cast<uint32_t>(uint64_t(R[dst]) * uint64_t(prog.consts[imm16 & 15u] | 1u));
        break;
      case 13u: {
        const uint32_t n = (R[src] + imm16) & 31u;
        if (n != 0u) R[dst] = rotl32(R[dst], n);
        break;
      }
      case 14u: {
        const uint32_t n = imm16 & 31u;
        if (n != 0u) R[dst] = rotr32(R[dst], n);
        break;
      }
      case 15u: {
        const uint32_t n = imm16 & 31u;
        R[dst] ^= (n == 0u) ? R[src] : (R[src] << n);
        break;
      }
      case 16u: {
        const uint32_t n = imm16 & 31u;
        R[dst] ^= (n == 0u) ? R[src] : (R[src] >> n);
        break;
      }
      case 17u: {
        uint32_t x = R[dst] + R[src];
        const uint32_t odd = (imm16 & 31u) | 1u;
        const uint32_t sh = 7u + ((imm16 >> 5u) & 7u);
        x ^= static_cast<uint32_t>(uint64_t(x) * uint64_t(x | odd)) >> sh;
        R[dst] = x;
        break;
      }
      case 18u: {
        const uint32_t a = R[dst];
        const uint32_t b = R[src] ^ prog.consts[imm16 & 15u];
        R[dst] = (a ^ b) + ((a & b) << 1u);
        break;
      }
      case 19u: {
        const uint32_t a = R[dst];
        const uint32_t b = R[src] + imm16;
        R[dst] = (a | b) - (a & b);
        break;
      }
      case 20u: {
        const uint32_t idx = (R[src] + (imm16 & 7u)) & 7u;
        const uint32_t mate = (idx + (((imm16 >> 3u) & 7u) | 1u)) & 7u;
        uint32_t f = V[idx] + R[dst] + prog.consts[(imm16 >> 6u) & 15u];
        f ^= static_cast<uint32_t>(uint64_t(f) * uint64_t(f | 5u)) >> 11u;
        const uint32_t rn = ((imm16 >> 10u) & 15u) + 3u;
        f = rotl32(f, rn);
        V[mate] ^= f;
        R[dst] = V[mate];
        break;
      }
      case 21u: {
        const uint32_t m = (imm16 != 0u) ? imm16 : 1u;
        R[dst] = R[src] % m;
        break;
      }
      case 22u: {
        if (R[dst] > 0u) {
          R[dst] -= 1u;
          if (imm16 < n_insns) {
            pc = imm16;
          }
        }
        break;
      }
      default: {
        R[15] = rotl32(R[15] ^ R[src] ^ imm16, 5u) + 0x9e3779b9u;
        break;
      }
    }
  }
  godottsx_secure_zero_memory(R, sizeof(R));
}

void wb_derive_shard_mask_via_vm(
    const GtxUnwrappedVmProg &kdf_vm,
    uint32_t shard_idx,
    const uint8_t shard_seed16[16],
    const uint8_t text_sha32[32],
    uint8_t out_mask32[32]) noexcept {
  uint32_t K[12];
  uint32_t V[8];
  for (uint32_t i = 0; i < 8u; ++i) {
    K[i] = load_le32(text_sha32 + i * 4u);
  }
  for (uint32_t i = 0; i < 4u; ++i) {
    K[8u + i] = load_le32(shard_seed16 + i * 4u);
  }
  for (uint32_t i = 0; i < 8u; ++i) {
    V[i] = K[i] ^ K[8u + (i & 3u)];
  }
  gtx_vm_run_unwrapped(kdf_vm, shard_idx, K[8u + (shard_idx & 3u)], K, V);
  for (uint32_t i = 0; i < 8u; ++i) {
    store_le32(out_mask32 + i * 4u, V[i]);
  }
  godottsx_secure_zero_memory(K, sizeof(K));
  godottsx_secure_zero_memory(V, sizeof(V));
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

bool resolve_active_master_key(
    uint8_t out_master_key[32],
    uint32_t *out_required_flags = nullptr,
    uint8_t *out_ed25519_pub32 = nullptr,
    bool *out_has_ed25519_pub = nullptr) noexcept {
  if (out_required_flags != nullptr) {
    *out_required_flags = 0u;
  }
  if (out_ed25519_pub32 != nullptr) {
    std::memset(out_ed25519_pub32, 0, 32);
  }
  if (out_has_ed25519_pub != nullptr) {
    *out_has_ed25519_pub = false;
  }
  (void)g_jb_decoy_table_a[0];
  (void)g_jb_decoy_table_b[0];
  (void)g_jb_decoy_table_c[0];

#if !GODOTTSX_SHIPPING
  if (OS *os = OS::get_singleton()) {
    JSB_SCOPED_OBF_STR(env_name, "GODOTTSX_BUNDLE_HEX_KEY", 0x4419ab21u);
    const String env_hex = os->get_environment(String::utf8(env_name.c_str()));
    if (!env_hex.is_empty() && parse_hex_bytes(env_hex, out_master_key, 32)) {
      return true;
    }
  }
#endif

  uint8_t snap[4][64];
  uint8_t vm_snap[768];
  const volatile GodotTSXWhiteboxShard *shards[4] = {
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
  bool vm_zero_tail = true;
  for (size_t b = 0; b < sizeof(vm_snap); ++b) {
    vm_snap[b] = g_jb_wb_vm_prog.bytes[b];
    if (b >= 16u && vm_snap[b] != 0u) {
      vm_zero_tail = false;
    }
  }

  if (all_zero_shares || vm_zero_tail) {
#if GODOTTSX_SHIPPING
    godottsx_secure_zero_memory(snap, sizeof(snap));
    godottsx_secure_zero_memory(vm_snap, sizeof(vm_snap));
    return false;
#else
    JSB_SCOPED_OBF_STR(dev_fallback, "jb-dev-unstamped-key-v3", 0x51a9c283u);
    sha256_compute(
        reinterpret_cast<const uint8_t *>(dev_fallback.c_str()),
        dev_fallback.length(),
        out_master_key);
    godottsx_secure_zero_memory(snap, sizeof(snap));
    godottsx_secure_zero_memory(vm_snap, sizeof(vm_snap));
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
            reinterpret_cast<const void *>(&godottsx_load_protected_bundle),
            *g_self_text_cache,
            &anti_tamper)) {
      godottsx_secure_zero_memory(snap, sizeof(snap));
      godottsx_secure_zero_memory(vm_snap, sizeof(vm_snap));
      return false;
    }
    std::memcpy(text_sha32, g_self_text_cache->full_sha256, 32);

#if GODOTTSX_SHIPPING
    if (HMODULE h_exe = GetModuleHandleW(nullptr)) {
      if (g_exe_text_cache == nullptr) {
        g_exe_text_cache = new ModuleTextIntegrityCache();
      }
      if (!g_exe_text_cache->initialized) {
        if (!build_module_text_cache(reinterpret_cast<const void *>(h_exe), *g_exe_text_cache, &anti_tamper)) {
          anti_tamper |= 0x29a1b3c5u;
        }
      }
    } else {
      anti_tamper |= 0x29a1b3c5u;
    }
    if (g_exe_text_cache != nullptr && g_exe_text_cache->initialized) {
      Sha256Ctx host_bind_ctx;
      host_bind_ctx.update(text_sha32, 32u);
      host_bind_ctx.update(g_exe_text_cache->full_sha256, 32u);
      host_bind_ctx.finish(text_sha32);
    } else {
      anti_tamper |= 0x29a1b3c5u;
    }
#endif
  }
#if GODOTTSX_SHIPPING
  anti_tamper |= query_win32_debugger_flags();
  anti_tamper |= query_win32_module_and_proxy_tamper_flags(
      reinterpret_cast<const void *>(&godottsx_load_protected_bundle),
      nullptr);
#endif
#elif defined(__ANDROID__) || defined(__linux__)
  if (!compute_elf_self_rx_sha256(
          reinterpret_cast<const void *>(&godottsx_load_protected_bundle),
          text_sha32)) {
    godottsx_secure_zero_memory(snap, sizeof(snap));
    godottsx_secure_zero_memory(vm_snap, sizeof(vm_snap));
    return false;
  }
#if GODOTTSX_SHIPPING
  anti_tamper |= query_android_debugger_flags();
#endif
#endif

  // 无分支将 anti_tamper 混入全部 256 位代码段摘要：正常环境 anti_tamper==0 为恒等变换，
  // 任何调试器、硬件断点、钩子或异常模块均使微虚拟机操作码映射表与字节码指令流解出随机噪声，彻底封堵静态/动态分离提密钥
  {
    volatile uint32_t vt = anti_tamper;
    const uint32_t t = vt;
    for (uint32_t wi = 0; wi < 8u; ++wi) {
      uint32_t pw = static_cast<uint32_t>(uint64_t(t) * (0x9e3779b1u + wi * 0x85ebca77u));
      pw ^= rotl32(t, ((wi * 3u + 5u) & 31u) | 1u);
      pw ^= static_cast<uint32_t>(uint64_t(pw >> 15u) * 0x2c1b3c6du);
      const uint32_t cur = load_le32(text_sha32 + wi * 4u);
      store_le32(text_sha32 + wi * 4u, cur ^ pw);
    }
  }

  GtxUnwrappedVmProg kdf_vm;
  gtx_vm_unwrap_program(vm_snap, text_sha32, kdf_vm);
  godottsx_secure_zero_memory(vm_snap, sizeof(vm_snap));

  uint8_t shares[4][32];
  uint8_t mask_buf[32];
  std::memset(out_master_key, 0, 32);

  for (uint32_t s = 0; s < 4u; ++s) {
    wb_derive_shard_mask_via_vm(kdf_vm, s, snap[s] + 16, text_sha32, mask_buf);
    for (int i = 0; i < 32; ++i) {
      shares[s][i] = static_cast<uint8_t>(snap[s][32 + i] ^ mask_buf[i]);
      out_master_key[i] ^= shares[s][i];
    }
  }
  uint8_t pub_snap[64];
  bool pub_stamped = false;
  for (int b = 0; b < 64; ++b) {
    pub_snap[b] = g_jb_wb_ed25519_pub.bytes[b];
    if (b >= 16 && pub_snap[b] != 0u) {
      pub_stamped = true;
    }
  }
  uint8_t decoded_ed25519_pub[32] = {};
  if (pub_stamped) {
    wb_derive_shard_mask_via_vm(kdf_vm, 4u, pub_snap + 16, text_sha32, mask_buf);
    for (int i = 0; i < 32; ++i) {
      decoded_ed25519_pub[i] = static_cast<uint8_t>(pub_snap[32 + i] ^ mask_buf[i]);
    }
  }
  bool pub_non_zero = false;
  for (int i = 0; i < 32; ++i) {
    if (decoded_ed25519_pub[i] != 0u) {
      pub_non_zero = true;
      break;
    }
  }
  godottsx_secure_zero_memory(pub_snap, sizeof(pub_snap));
  godottsx_secure_zero_memory(mask_buf, sizeof(mask_buf));

  const uint32_t req_flags_mask =
      load_le32(shares[0]) ^ load_le32(shares[1] + 4u) ^ load_le32(shares[2] + 8u) ^ 0x9e3779b1u;
  const uint32_t decoded_req_flags = load_le32(snap[3] + 8u) ^ req_flags_mask;

  // Verify 64-bit PRF binding tag stored in shard_3[0..7] (authenticating shares + required_flags + ed25519_pub + bound .text digest)
  uint8_t mac_input[164];
  std::memcpy(mac_input + 0, shares[0], 32);
  std::memcpy(mac_input + 32, shares[1], 32);
  std::memcpy(mac_input + 64, shares[2], 32);
  store_le32(mac_input + 96, decoded_req_flags);
  std::memcpy(mac_input + 100, decoded_ed25519_pub, 32);
  std::memcpy(mac_input + 132, text_sha32, 32);
  uint8_t expected_tag[32];
  hmac_sha256(out_master_key, 32, mac_input, sizeof(mac_input), expected_tag);

  uint8_t tag_diff = 0;
  for (int i = 0; i < 8; ++i) {
    tag_diff |= static_cast<uint8_t>(expected_tag[i] ^ snap[3][i]);
  }
  godottsx_secure_zero_memory(mac_input, sizeof(mac_input));
  godottsx_secure_zero_memory(expected_tag, sizeof(expected_tag));
  godottsx_secure_zero_memory(shares, sizeof(shares));
  godottsx_secure_zero_memory(text_sha32, sizeof(text_sha32));
  godottsx_secure_zero_memory(snap, sizeof(snap));

#if GODOTTSX_SHIPPING
  if (anti_tamper != 0u || tag_diff != 0u) {
    godottsx_secure_zero_memory(decoded_ed25519_pub, sizeof(decoded_ed25519_pub));
    godottsx_secure_zero_memory(out_master_key, 32);
    JSB_INLINE_SHIPPING_FAST_FAIL(anti_tamper != 0u ? anti_tamper : 0x704u);
  }
#endif

  if (tag_diff != 0u) {
    godottsx_secure_zero_memory(decoded_ed25519_pub, sizeof(decoded_ed25519_pub));
    godottsx_secure_zero_memory(out_master_key, 32);
    return false;
  }
  if (out_required_flags != nullptr) {
    *out_required_flags = decoded_req_flags;
  }
  if (out_ed25519_pub32 != nullptr && pub_non_zero) {
    std::memcpy(out_ed25519_pub32, decoded_ed25519_pub, 32);
  }
  if (out_has_ed25519_pub != nullptr) {
    *out_has_ed25519_pub = pub_non_zero;
  }
  godottsx_secure_zero_memory(decoded_ed25519_pub, sizeof(decoded_ed25519_pub));
  return true;
}

// ---------------- PCK Resource Integrity & Anti-GDScript-Injection Guard ----------------

#if GODOTTSX_SHIPPING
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

#ifdef _WIN32
  // 5. Block unauthorized sibling/sideloaded DLLs in exe_dir & verify host Game.exe .text SHA-256 if sealed
  std::vector<std::string> extra_local_dlls;
  const uint32_t mod_tamper = query_win32_module_and_proxy_tamper_flags(
      reinterpret_cast<const void *>(&godottsx_load_protected_bundle),
      &extra_local_dlls);
  if (mod_tamper != 0u) {
    return false;
  }
  const Dictionary allowed_dlls =
      (pi.has("dl") && Variant(pi["dl"]).get_type() == Variant::DICTIONARY)
      ? Dictionary(pi["dl"])
      : Dictionary();
  for (const std::string &extra_dll : extra_local_dlls) {
    const String dll_key = String::utf8(extra_dll.c_str());
    if (!allowed_dlls.has(dll_key)) {
      return false;
    }
  }
  {
    auto fresh_allowed = std::make_unique<std::vector<std::string>>();
    const Array dl_keys = allowed_dlls.keys();
    fresh_allowed->reserve(static_cast<size_t>(dl_keys.size()));
    for (int64_t i = 0; i < dl_keys.size(); ++i) {
      const CharString ku8 = String(dl_keys[i]).to_lower().utf8();
      if (ku8.length() > 0) {
        fresh_allowed->emplace_back(ku8.get_data(), static_cast<size_t>(ku8.length()));
      }
    }
    const std::vector<std::string> *published_ptr = fresh_allowed.get();
    std::lock_guard<std::mutex> alock(g_allowed_sibling_dlls_mutex);
    g_allowed_sibling_dlls_retired.emplace_back(std::move(fresh_allowed));
    g_allowed_sibling_dlls_ptr.store(published_ptr, std::memory_order_release);
  }

  const String expected_exe_hex = String(pi.get("eh", "")).strip_edges().to_lower();
  if (!expected_exe_hex.is_empty()) {
    if (expected_exe_hex.length() != 64) return false;
    uint8_t expected_exe_sha[32] = {};
    if (!parse_hex_bytes(expected_exe_hex, expected_exe_sha, 32)) return false;
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_exe_text_cache == nullptr || !g_exe_text_cache->initialized) {
      return false;
    }
    if (std::memcmp(g_exe_text_cache->full_sha256, expected_exe_sha, 32) != 0) {
      return false;
    }
  }
#endif

  return true;
}
#endif

// ---------------- Protected Script Metadata Deserialize & Cache ----------------

struct ProtectedMetadataCache {
  String archive_path;
  HashMap<String, GodotTSXScriptMetadata> map;
};

std::mutex g_protected_metadata_mutex;
ProtectedMetadataCache *g_protected_metadata_cache = nullptr;

#if !GODOTTSX_SHIPPING
GodotTSXScriptMetadata metadata_from_dictionary(const Dictionary &dict) {
  GodotTSXScriptMetadata meta;
  meta.owner = String(dict.get("owner", "typescript"));
  meta.class_name = String(dict.get("className", ""));
  meta.base_type = String(dict.get("baseType", "Node"));
  meta.bundle_manifest_path = String(
      dict.get("bundleManifestPath", JSB_OBF_GD_STR("res://bundle/godottsx.bundle.json", 0x41a2b3c4u)));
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
      GodotTSXScriptExportMetadata em;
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
      GodotTSXScriptSignalMetadata sm;
      sm.name = String(sd.get("name", ""));
      sm.line = int32_t(int64_t(sd.get("line", 0)));
      if (sd.has("args") && Variant(sd["args"]).get_type() == Variant::ARRAY) {
        const Array sargs = sd["args"];
        for (int64_t j = 0; j < sargs.size(); ++j) {
          if (Variant(sargs[j]).get_type() != Variant::DICTIONARY) continue;
          const Dictionary ad = sargs[j];
          GodotTSXScriptSignalArg sarg;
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
      GodotTSXScriptMethodMetadata mm;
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
#endif

void cache_script_metadata_direct_map(
    const String &archive_path,
    HashMap<String, GodotTSXScriptMetadata> &&direct_map) {
  std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
  if (g_protected_metadata_cache == nullptr) {
    g_protected_metadata_cache = new ProtectedMetadataCache();
  }
  g_protected_metadata_cache->map = std::move(direct_map);
  g_protected_metadata_cache->archive_path = archive_path;
}

void unscramble_v8_cached_data_v4(
    std::vector<uint8_t> &data,
    const uint8_t mod_key32[32],
    uint32_t module_index,
    const GtxUnwrappedVmProg &uvm) noexcept {
  const size_t len = data.size();
  if (len == 0) return;

  uint32_t base_k[12];
  for (uint32_t i = 0; i < 8u; ++i) {
    base_k[i] = load_le32(mod_key32 + i * 4u);
  }
  base_k[8] = module_index;
  base_k[9] = 0u;
  base_k[10] = uvm.seed0;
  base_k[11] = uvm.seed1;

  uint32_t prng_batch[8] = {};
  uint32_t prng_cursor = 8u;
  uint32_t prng_counter = 0u;
  auto next_vm_u32 = [&]() noexcept -> uint32_t {
    if (prng_cursor >= 8u) {
      base_k[9] = prng_counter;
      for (uint32_t i = 0; i < 8u; ++i) {
        prng_batch[i] = base_k[i] ^ (prng_counter + i);
      }
      gtx_vm_run_unwrapped(uvm, module_index, prng_counter, base_k, prng_batch);
      ++prng_counter;
      prng_cursor = 0u;
    }
    return prng_batch[prng_cursor++];
  };

  const uint32_t min_blk = (uvm.param_a >= 8u && uvm.param_a <= 64u) ? uvm.param_a : 16u;
  const uint32_t span_blk = (uvm.param_b >= 16u && uvm.param_b <= 128u) ? uvm.param_b : 64u;

  struct BlockSpan {
    uint32_t start;
    uint32_t length;
  };
  std::vector<BlockSpan> blocks;
  blocks.reserve((len / 32u) + 8u);
  size_t pos = 0;
  while (pos < len) {
    const size_t step = static_cast<size_t>(min_blk + (next_vm_u32() % span_blk));
    const size_t blen = (len - pos < step) ? (len - pos) : step;
    blocks.push_back({static_cast<uint32_t>(pos), static_cast<uint32_t>(blen)});
    pos += blen;
  }

  const size_t k = blocks.size();
  std::vector<uint32_t> perm(k);
  for (size_t i = 0; i < k; ++i) {
    perm[i] = static_cast<uint32_t>(i);
  }
  for (size_t i = k; i > 1u; --i) {
    const size_t idx = i - 1u;
    const size_t j = static_cast<size_t>(next_vm_u32() % static_cast<uint32_t>(i));
    const uint32_t tmp = perm[idx];
    perm[idx] = perm[j];
    perm[j] = tmp;
  }

  std::vector<uint8_t> restored(len);
  size_t src_off = 0;
  for (size_t m = 0; m < k; ++m) {
    const BlockSpan &span = blocks[perm[m]];
    std::memcpy(restored.data() + span.start, data.data() + src_off, span.length);
    src_off += span.length;
  }
  godottsx_secure_zero_memory(data.data(), data.size());

  const uint32_t mix_c = uvm.param_c & 15u;
  uint32_t chunk_v[8] = {};
  const size_t num_chunks = (len + 255u) / 256u;
  for (size_t ci = 0; ci < num_chunks; ++ci) {
    const uint32_t tag_counter = 0x80000000u | static_cast<uint32_t>(ci);
    base_k[9] = tag_counter;
    for (uint32_t i = 0; i < 8u; ++i) {
      chunk_v[i] = base_k[i] ^ (tag_counter + i);
    }
    gtx_vm_run_unwrapped(uvm, module_index, tag_counter, base_k, chunk_v);

    const size_t c_start = ci * 256u;
    const size_t c_len = (len - c_start < 256u) ? (len - c_start) : 256u;
    uint32_t w_mask = 0u;
    for (size_t b = 0; b < c_len; ++b) {
      if ((b & 3u) == 0u) {
        const uint32_t wi = static_cast<uint32_t>(b >> 2u);
        const uint32_t rot_amt = ((wi * 3u + mix_c) & 15u) + 1u;
        const uint32_t step_mul = static_cast<uint32_t>(
            uint64_t(wi) * uint64_t(uvm.consts[wi & 15u] | 1u));
        w_mask = rotl32(chunk_v[wi & 7u], rot_amt) ^ (chunk_v[(wi + 3u) & 7u] + step_mul);
      }
      restored[c_start + b] ^= static_cast<uint8_t>((w_mask >> ((b & 3u) * 8u)) & 0xffu);
    }
  }

  godottsx_secure_zero_memory(prng_batch, sizeof(prng_batch));
  godottsx_secure_zero_memory(chunk_v, sizeof(chunk_v));
  godottsx_secure_zero_memory(base_k, sizeof(base_k));
  data = std::move(restored);
}

std::string bytes_to_lower_hex(const uint8_t *raw, size_t n) {
  static constexpr char kHex[] = "0123456789abcdef";
  std::string out(n * 2u, '0');
  for (size_t i = 0; i < n; ++i) {
    out[i * 2u] = kHex[(raw[i] >> 4) & 0xf];
    out[i * 2u + 1u] = kHex[raw[i] & 0xf];
  }
  return out;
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
  const uint32_t ulen = static_cast<uint32_t>(godottsx_format_js_number(v, tls_num_buf));
  if (out_len != nullptr) {
    *out_len = ulen;
  }
  return tls_num_buf;
}

std::mutex g_aot_module_mutex;
uint8_t *g_aot_mapped_base = nullptr;
size_t g_aot_mapped_size = 0;
uint8_t g_loaded_aot_sha256[32] = {};
std::atomic<GodotTSXAotDispatchFn> g_active_aot_dispatcher{nullptr};
GodotTSXAotDispatchFn g_static_aot_dispatcher = nullptr;
uint32_t g_static_aot_slot_mask = 0u;
uint64_t g_static_aot_const_key = 0ull;
std::atomic<uint32_t> g_active_aot_invocations{0};
std::atomic<bool> g_aot_unmap_waiting{false};
std::mutex g_aot_unmap_wait_mutex;
std::condition_variable g_aot_unmap_cv;

GodotTSXAotHostApi g_aot_host_api = {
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
  if (g_active_aot_invocations.load(std::memory_order_seq_cst) != 0u) {
    std::unique_lock<std::mutex> wlock(g_aot_unmap_wait_mutex);
    g_aot_unmap_waiting.store(true, std::memory_order_seq_cst);
    g_aot_unmap_cv.wait(wlock, []() {
      return g_active_aot_invocations.load(std::memory_order_seq_cst) == 0u;
    });
    g_aot_unmap_waiting.store(false, std::memory_order_seq_cst);
  }
  g_aot_host_api.session_slot_mask = 0u;
  g_aot_host_api.rt_zero = 0u;
  g_aot_host_api.const_unmask_key = 0ull;
  godottsx_secure_zero_memory(g_loaded_aot_sha256, sizeof(g_loaded_aot_sha256));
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
        godottsx_secure_zero_memory(g_aot_mapped_base, g_aot_mapped_size);
      }
    }
    VirtualFree(g_aot_mapped_base, 0, MEM_RELEASE);
    g_aot_mapped_base = nullptr;
    g_aot_mapped_size = 0;
  }
#elif defined(__ANDROID__) || defined(__linux__)
  if (g_aot_mapped_base != nullptr) {
    if (g_aot_mapped_size > 0) {
      if (mprotect(g_aot_mapped_base, g_aot_mapped_size, PROT_READ | PROT_WRITE) == 0) {
        godottsx_secure_zero_memory(g_aot_mapped_base, g_aot_mapped_size);
      }
      (void)munmap(g_aot_mapped_base, g_aot_mapped_size);
    }
    g_aot_mapped_base = nullptr;
    g_aot_mapped_size = 0;
  }
#endif
  if (g_static_aot_dispatcher != nullptr) {
    g_aot_host_api.session_slot_mask = g_static_aot_slot_mask;
    g_aot_host_api.rt_zero = 0u;
    g_aot_host_api.const_unmask_key = g_static_aot_const_key;
    g_active_aot_dispatcher.store(g_static_aot_dispatcher, std::memory_order_release);
  }
}

bool map_encrypted_aot_pe_in_memory(
    const uint8_t *pe_bytes,
    size_t pe_len,
    uint32_t entry_rva,
    uint32_t session_slot_mask,
    uint64_t const_unmask_key,
    String &out_error_code) {
#if !defined(_WIN32) && (defined(__ANDROID__) || defined(__linux__))
  if (pe_bytes == nullptr || pe_len < sizeof(Elf64_Ehdr) || pe_len > (32u * 1024u * 1024u)) {
    out_error_code = "E_721";
    return false;
  }

  // If a cross-platform bundle carries a PE64 x64 image on Android/Linux and static AOT is registered, keep static AOT
  if (pe_bytes[0] == 0x4du && pe_bytes[1] == 0x5au) {
    std::lock_guard<std::mutex> lock(g_aot_module_mutex);
    if (g_static_aot_dispatcher != nullptr) {
      return true;
    }
    out_error_code = "E_722";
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
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    return true;
  }

  unmap_aot_module_locked();

  const auto *ehdr = reinterpret_cast<const Elf64_Ehdr *>(pe_bytes);
  if (ehdr->e_ident[EI_MAG0] != ELFMAG0 ||
      ehdr->e_ident[EI_MAG1] != ELFMAG1 ||
      ehdr->e_ident[EI_MAG2] != ELFMAG2 ||
      ehdr->e_ident[EI_MAG3] != ELFMAG3 ||
      ehdr->e_ident[EI_CLASS] != ELFCLASS64 ||
      ehdr->e_ident[EI_DATA] != ELFDATA2LSB ||
      ehdr->e_type != ET_DYN) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_722";
    return false;
  }

#if defined(__aarch64__)
  constexpr uint16_t kExpectedMachine = EM_AARCH64;
  constexpr uint32_t kExpectedRelRelative = 1027u; // R_AARCH64_RELATIVE
#elif defined(__x86_64__)
  constexpr uint16_t kExpectedMachine = EM_X86_64;
  constexpr uint32_t kExpectedRelRelative = 8u; // R_X86_64_RELATIVE
#else
  constexpr uint16_t kExpectedMachine = 0u;
  constexpr uint32_t kExpectedRelRelative = 0u;
#endif

  if (kExpectedMachine == 0u || ehdr->e_machine != kExpectedMachine) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_723";
    return false;
  }

  if (ehdr->e_phnum == 0 || ehdr->e_phentsize != sizeof(Elf64_Phdr) ||
      uint64_t(ehdr->e_phoff) + uint64_t(ehdr->e_phnum) * sizeof(Elf64_Phdr) > uint64_t(pe_len)) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_726";
    return false;
  }

  const long sys_page = sysconf(_SC_PAGESIZE);
  const size_t page_size = (sys_page > 0) ? static_cast<size_t>(sys_page) : 16384u;
  const auto align_down = [page_size](uint64_t v) -> uint64_t {
    return v & ~(static_cast<uint64_t>(page_size) - 1ull);
  };
  const auto align_up = [page_size](uint64_t v) -> uint64_t {
    const uint64_t mask = static_cast<uint64_t>(page_size) - 1ull;
    return (v + mask) & ~mask;
  };

  const auto *phdrs = reinterpret_cast<const Elf64_Phdr *>(pe_bytes + ehdr->e_phoff);
  bool has_load = false;
  uint64_t min_vaddr = UINT64_MAX;
  uint64_t max_vaddr = 0;
  const Elf64_Phdr *dyn_phdr = nullptr;

  for (uint16_t i = 0; i < ehdr->e_phnum; ++i) {
    const Elf64_Phdr &ph = phdrs[i];
    if (ph.p_type == PT_DYNAMIC) {
      dyn_phdr = &ph;
      continue;
    }
    if (ph.p_type != PT_LOAD || ph.p_memsz == 0) {
      continue;
    }
    if ((ph.p_flags & PF_X) != 0u && (ph.p_flags & PF_W) != 0u) {
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_730";
      return false;
    }
    if (ph.p_filesz > ph.p_memsz || uint64_t(ph.p_offset) + uint64_t(ph.p_filesz) > uint64_t(pe_len)) {
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_728";
      return false;
    }
    const uint64_t lo = align_down(ph.p_vaddr);
    const uint64_t hi = align_up(ph.p_vaddr + ph.p_memsz);
    if (!has_load || lo < min_vaddr) min_vaddr = lo;
    if (!has_load || hi > max_vaddr) max_vaddr = hi;
    has_load = true;
  }

  if (!has_load || max_vaddr <= min_vaddr || (max_vaddr - min_vaddr) > (32u * 1024u * 1024u)) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_726";
    return false;
  }

  const size_t total_span = static_cast<size_t>(max_vaddr - min_vaddr);
  if (uint64_t(entry_rva) < min_vaddr || uint64_t(entry_rva) >= max_vaddr) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_731";
    return false;
  }

  void *raw_map = mmap(nullptr, total_span, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  if (raw_map == MAP_FAILED || raw_map == nullptr) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_727";
    return false;
  }

  auto *image_base = static_cast<uint8_t *>(raw_map);
  const uintptr_t load_bias = reinterpret_cast<uintptr_t>(image_base) - static_cast<uintptr_t>(min_vaddr);

  for (uint16_t i = 0; i < ehdr->e_phnum; ++i) {
    const Elf64_Phdr &ph = phdrs[i];
    if (ph.p_type != PT_LOAD || ph.p_filesz == 0) continue;
    std::memcpy(image_base + (ph.p_vaddr - min_vaddr), pe_bytes + ph.p_offset, static_cast<size_t>(ph.p_filesz));
  }

  // Wipe ELF header signature bytes in mapped memory if PT_LOAD covered vaddr 0
  if (min_vaddr == 0 && total_span >= sizeof(Elf64_Ehdr) && entry_rva >= sizeof(Elf64_Ehdr)) {
    godottsx_secure_zero_memory(image_base, sizeof(Elf64_Ehdr));
  }

  if (dyn_phdr != nullptr && dyn_phdr->p_memsz >= sizeof(Elf64_Dyn)) {
    if (dyn_phdr->p_vaddr < min_vaddr || dyn_phdr->p_vaddr + dyn_phdr->p_memsz > max_vaddr) {
      godottsx_secure_zero_memory(image_base, total_span);
      (void)munmap(image_base, total_span);
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_729";
      return false;
    }
    const auto *dyn = reinterpret_cast<const Elf64_Dyn *>(image_base + (dyn_phdr->p_vaddr - min_vaddr));
    const size_t max_dyn = static_cast<size_t>(dyn_phdr->p_memsz / sizeof(Elf64_Dyn));
    uint64_t rela_vaddr = 0;
    uint64_t rela_sz = 0;
    uint64_t rela_ent = sizeof(Elf64_Rela);
    bool has_rela = false;

    for (size_t d = 0; d < max_dyn; ++d) {
      if (dyn[d].d_tag == DT_NULL) break;
      if (dyn[d].d_tag == DT_NEEDED) {
        godottsx_secure_zero_memory(image_base, total_span);
        (void)munmap(image_base, total_span);
        godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
        out_error_code = "E_724";
        return false;
      }
      if (dyn[d].d_tag == DT_RELA) {
        rela_vaddr = dyn[d].d_un.d_ptr;
        has_rela = true;
      } else if (dyn[d].d_tag == DT_RELASZ) {
        rela_sz = dyn[d].d_un.d_val;
      } else if (dyn[d].d_tag == DT_RELAENT) {
        rela_ent = dyn[d].d_un.d_val;
      }
    }

    if (has_rela && rela_sz > 0) {
      if (rela_ent != sizeof(Elf64_Rela) || rela_vaddr < min_vaddr || rela_vaddr + rela_sz > max_vaddr) {
        godottsx_secure_zero_memory(image_base, total_span);
        (void)munmap(image_base, total_span);
        godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
        out_error_code = "E_729";
        return false;
      }
      const auto *rela = reinterpret_cast<const Elf64_Rela *>(image_base + (rela_vaddr - min_vaddr));
      const size_t rela_count = static_cast<size_t>(rela_sz / sizeof(Elf64_Rela));
      for (size_t r = 0; r < rela_count; ++r) {
        const uint32_t rtype = static_cast<uint32_t>(ELF64_R_TYPE(rela[r].r_info));
        if (rtype == 0u) continue;
        if (rtype != kExpectedRelRelative ||
            rela[r].r_offset < min_vaddr ||
            rela[r].r_offset + 8ull > max_vaddr) {
          godottsx_secure_zero_memory(image_base, total_span);
          (void)munmap(image_base, total_span);
          godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
          out_error_code = "E_729";
          return false;
        }
        const uint64_t patched = static_cast<uint64_t>(load_bias) + static_cast<uint64_t>(rela[r].r_addend);
        store_le64(image_base + (rela[r].r_offset - min_vaddr), patched);
      }
    }
  }

  bool entry_in_exec = false;
  for (uint16_t i = 0; i < ehdr->e_phnum; ++i) {
    const Elf64_Phdr &ph = phdrs[i];
    if (ph.p_type != PT_LOAD || ph.p_memsz == 0) continue;
    const uint64_t seg_lo = align_down(ph.p_vaddr);
    const uint64_t seg_hi = align_up(ph.p_vaddr + ph.p_memsz);
    uint8_t *seg_ptr = image_base + (seg_lo - min_vaddr);
    const size_t seg_len = static_cast<size_t>(seg_hi - seg_lo);
    const bool is_exec = (ph.p_flags & PF_X) != 0u;
    const bool is_write = (ph.p_flags & PF_W) != 0u;
    const int prot = is_exec ? (PROT_READ | PROT_EXEC) : (is_write ? (PROT_READ | PROT_WRITE) : PROT_READ);

    if (mprotect(seg_ptr, seg_len, prot) != 0) {
      const int err = errno;
      godottsx_secure_zero_memory(image_base, total_span);
      (void)munmap(image_base, total_span);
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      // If SELinux strict W^X denies anonymous PROT_EXEC, keep static/JS fallback alive without failing bundle load
      if (is_exec && (err == EACCES || err == EPERM)) {
        return true;
      }
      out_error_code = "E_730";
      return false;
    }

    if (is_exec) {
      __builtin___clear_cache(reinterpret_cast<char *>(seg_ptr), reinterpret_cast<char *>(seg_ptr + seg_len));
      if (uint64_t(entry_rva) >= ph.p_vaddr && uint64_t(entry_rva) < ph.p_vaddr + ph.p_memsz) {
        entry_in_exec = true;
      }
    }
  }

  if (!entry_in_exec) {
    (void)munmap(image_base, total_span);
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_731";
    return false;
  }

  const uintptr_t entry_addr = load_bias + static_cast<uintptr_t>(entry_rva);
  g_aot_mapped_base = image_base;
  g_aot_mapped_size = total_span;
  std::memcpy(g_loaded_aot_sha256, incoming_sha, 32);
  godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));

  g_aot_host_api.session_slot_mask = session_slot_mask;
  g_aot_host_api.rt_zero = 0u;
  g_aot_host_api.const_unmask_key = const_unmask_key;

  auto fn_dispatch = reinterpret_cast<GodotTSXAotDispatchFn>(entry_addr);
  g_active_aot_dispatcher.store(fn_dispatch, std::memory_order_release);
  return true;
#elif !defined(_WIN32)
  (void)pe_bytes;
  (void)pe_len;
  (void)entry_rva;
  (void)session_slot_mask;
  (void)const_unmask_key;
  std::lock_guard<std::mutex> lock(g_aot_module_mutex);
  if (g_static_aot_dispatcher != nullptr) {
    return true;
  }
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
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    return true;
  }

  unmap_aot_module_locked();

  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(pe_bytes);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 0x40 ||
      static_cast<size_t>(dos->e_lfanew) + sizeof(IMAGE_NT_HEADERS64) > pe_len) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_722";
    return false;
  }

  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(pe_bytes + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE ||
      nt->FileHeader.Machine != IMAGE_FILE_MACHINE_AMD64 ||
      nt->OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_723";
    return false;
  }

  // Enforce zero external imports & zero named exports on raw embedded AOT image
  if (nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_IMPORT) {
    const IMAGE_DATA_DIRECTORY &imp_dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (imp_dir.VirtualAddress != 0 || imp_dir.Size != 0) {
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_724";
      return false;
    }
  }
  if (nt->OptionalHeader.NumberOfRvaAndSizes > IMAGE_DIRECTORY_ENTRY_EXPORT) {
    const IMAGE_DATA_DIRECTORY &exp_dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
    if (exp_dir.VirtualAddress != 0 || exp_dir.Size != 0) {
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
    out_error_code = "E_726";
    return false;
  }

  auto *image_base = static_cast<uint8_t *>(
      VirtualAlloc(nullptr, size_of_image, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE));
  if (image_base == nullptr) {
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
      godottsx_secure_zero_memory(image_base, size_of_image);
      VirtualFree(image_base, 0, MEM_RELEASE);
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_728";
      return false;
    }
    if (va < min_section_va) {
      min_section_va = va;
    }
    if (rs > 0 && raw_off > 0) {
      if (uint64_t(raw_off) + uint64_t(rs) > uint64_t(pe_len)) {
        godottsx_secure_zero_memory(image_base, size_of_image);
        VirtualFree(image_base, 0, MEM_RELEASE);
        godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
        godottsx_secure_zero_memory(image_base, size_of_image);
        VirtualFree(image_base, 0, MEM_RELEASE);
        godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
        out_error_code = "E_729";
        return false;
      }
      const uint8_t *rel_ptr = image_base + rel_dir.VirtualAddress;
      const uint8_t *rel_end = rel_ptr + rel_dir.Size;
      while (rel_ptr + sizeof(IMAGE_BASE_RELOCATION) <= rel_end) {
        const auto *blk = reinterpret_cast<const IMAGE_BASE_RELOCATION *>(rel_ptr);
        if (blk->VirtualAddress == 0 && blk->SizeOfBlock == 0) break;
        if (blk->SizeOfBlock < sizeof(IMAGE_BASE_RELOCATION) || rel_ptr + blk->SizeOfBlock > rel_end) {
          godottsx_secure_zero_memory(image_base, size_of_image);
          VirtualFree(image_base, 0, MEM_RELEASE);
          godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
            godottsx_secure_zero_memory(image_base, size_of_image);
            VirtualFree(image_base, 0, MEM_RELEASE);
            godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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

    // Wipe and unmap .reloc, .pdata, and .xdata sections so relocation & function-boundary unwind tables leave zero footprint in RAM
    const bool is_reloc = (sec[i].Name[0] == '.' && sec[i].Name[1] == 'r' && sec[i].Name[2] == 'e' &&
                           sec[i].Name[3] == 'l' && sec[i].Name[4] == 'o' && sec[i].Name[5] == 'c');
    const bool is_pdata = (sec[i].Name[0] == '.' && sec[i].Name[1] == 'p' && sec[i].Name[2] == 'd' &&
                           sec[i].Name[3] == 'a' && sec[i].Name[4] == 't' && sec[i].Name[5] == 'a');
    const bool is_xdata = (sec[i].Name[0] == '.' && sec[i].Name[1] == 'x' && sec[i].Name[2] == 'd' &&
                           sec[i].Name[3] == 'a' && sec[i].Name[4] == 't' && sec[i].Name[5] == 'a');
    if (is_reloc || is_pdata || is_xdata) {
      godottsx_secure_zero_memory(image_base + va, sec_span);
      (void)VirtualProtect(image_base + va, sec_span, PAGE_NOACCESS, &old_prot);
      continue;
    }

    const uint32_t ch = sec[i].Characteristics;
    const bool is_exec = (ch & IMAGE_SCN_MEM_EXECUTE) != 0u;
    const bool is_write = (ch & IMAGE_SCN_MEM_WRITE) != 0u;
    if (is_exec && is_write) {
      // Never permit RWX pages
      VirtualFree(image_base, 0, MEM_RELEASE);
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
      out_error_code = "E_730";
      return false;
    }

    const DWORD prot = is_exec
        ? PAGE_EXECUTE_READ
        : (is_write ? PAGE_READWRITE : PAGE_READONLY);
    if (!VirtualProtect(image_base + va, sec_span, prot, &old_prot)) {
      VirtualFree(image_base, 0, MEM_RELEASE);
      godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
    godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));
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
  godottsx_secure_zero_memory(incoming_sha, sizeof(incoming_sha));

  g_aot_host_api.session_slot_mask = session_slot_mask;
  g_aot_host_api.rt_zero = 0u;
  g_aot_host_api.const_unmask_key = const_unmask_key;

  auto fn_dispatch = reinterpret_cast<GodotTSXAotDispatchFn>(entry_addr);
  g_active_aot_dispatcher.store(fn_dispatch, std::memory_order_release);
  register_watched_prologue_internal(reinterpret_cast<const void *>(fn_dispatch));
  return true;
#endif
}

} // namespace

void godottsx_secure_zero_memory(void *ptr, size_t len) noexcept {
  if (ptr == nullptr || len == 0) return;
  volatile uint8_t *vp = static_cast<volatile uint8_t *>(ptr);
  while (len-- > 0) {
    *vp++ = 0;
  }
}

void godottsx_register_prologue_watch(const void *fn_ptr) noexcept {
  register_watched_prologue_internal(fn_ptr);
}

void godottsx_verify_entry_caller_trust(
    const void *caller_ret_addr,
    const void *get_proc_addr) noexcept {
#if defined(_WIN32) && GODOTTSX_SHIPPING
  HMODULE h_exe = GetModuleHandleW(nullptr);
  if (h_exe == nullptr || caller_ret_addr == nullptr || get_proc_addr == nullptr) {
    g_entry_caller_tamper_flags.fetch_or(0x11a2b3c4u, std::memory_order_release);
    JSB_INLINE_SHIPPING_FAST_FAIL(0x11a2b3c4u);
  }
  const auto *base = reinterpret_cast<const uint8_t *>(h_exe);
  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(base);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 0x40 || dos->e_lfanew > 0x1000) {
    g_entry_caller_tamper_flags.fetch_or(0x22b3c4d5u, std::memory_order_release);
    JSB_INLINE_SHIPPING_FAST_FAIL(0x22b3c4d5u);
  }
  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS64 *>(base + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE ||
      nt->OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    g_entry_caller_tamper_flags.fetch_or(0x33c4d5e6u, std::memory_order_release);
    JSB_INLINE_SHIPPING_FAST_FAIL(0x33c4d5e6u);
  }
  const uintptr_t exe_start = reinterpret_cast<uintptr_t>(base);
  const uintptr_t exe_end = exe_start + static_cast<uintptr_t>(nt->OptionalHeader.SizeOfImage);
  const uintptr_t ret_u = reinterpret_cast<uintptr_t>(caller_ret_addr);
  const uintptr_t gpa_u = reinterpret_cast<uintptr_t>(get_proc_addr);
  if (ret_u < exe_start || ret_u >= exe_end || gpa_u < exe_start || gpa_u >= exe_end) {
    g_entry_caller_tamper_flags.fetch_or(0x44d5e6f7u, std::memory_order_release);
    JSB_INLINE_SHIPPING_FAST_FAIL(0x44d5e6f7u);
  }
  HMODULE h_ret_mod = nullptr;
  HMODULE h_gpa_mod = nullptr;
  if (!GetModuleHandleExW(
          GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
          reinterpret_cast<LPCWSTR>(caller_ret_addr),
          &h_ret_mod) ||
      !GetModuleHandleExW(
          GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
          reinterpret_cast<LPCWSTR>(get_proc_addr),
          &h_gpa_mod) ||
      h_ret_mod != h_exe ||
      h_gpa_mod != h_exe) {
    g_entry_caller_tamper_flags.fetch_or(0x55e6f708u, std::memory_order_release);
    JSB_INLINE_SHIPPING_FAST_FAIL(0x55e6f708u);
  }
  g_entry_caller_verified.store(1u, std::memory_order_release);
  const void *self_anchor = reinterpret_cast<const void *>(&godottsx_load_protected_bundle);
  harden_win32_process_kernel_dacl();
  install_win32_ldr_dll_whitelist_guard(self_anchor);
  const uint32_t early_tamper =
      query_win32_debugger_flags() |
      query_win32_module_and_proxy_tamper_flags(self_anchor, nullptr);
  if (early_tamper != 0u || g_entry_caller_tamper_flags.load(std::memory_order_acquire) != 0u) {
    JSB_INLINE_SHIPPING_FAST_FAIL(early_tamper != 0u ? early_tamper : 0x37c91e5bu);
  }
#else
  (void)caller_ret_addr;
  (void)get_proc_addr;
#endif
}

bool godottsx_decrypt_protected_module_entry(
    GodotTSXProtectedModuleEntry &entry,
    std::vector<uint8_t> &out_plain_cached_data) noexcept {
  out_plain_cached_data.clear();
  if (!entry.is_encrypted_v3) {
    out_plain_cached_data = std::move(entry.bytecode);
    entry.wipe_in_place();
    return !out_plain_cached_data.empty();
  }
  if (godottsx_is_shipping_security_tripped() || entry.bytecode.empty()) {
    entry.wipe_in_place();
    return false;
  }

  uint8_t mod_key[32];
  const uint8_t *ram_mask = ram_ephemeral_key_mask();
  for (size_t i = 0; i < 32u; ++i) {
    mod_key[i] = static_cast<uint8_t>(entry.masked_mod_key[i] ^ ram_mask[i]);
  }
  uint8_t aad[20];
  std::memcpy(aad + 0, entry.mod_salt, 16);
  store_le32(aad + 16, entry.module_index);
  const uint32_t mod_idx = entry.module_index;
  const bool req_sourceless_bc = entry.require_sourceless_bytecode;
  const bool forbid_bc = entry.forbid_bytecode;

  std::shared_ptr<GodotTSXMaskedVmImage> uvm_ref = std::move(entry.uvm_ctx);
  std::vector<uint8_t> record_plain;
  const bool auth_ok = chacha20_poly1305_decrypt(
      mod_key,
      entry.mod_nonce,
      aad,
      sizeof(aad),
      entry.bytecode.data(),
      entry.bytecode.size(),
      entry.mod_tag,
      record_plain);
  godottsx_secure_zero_memory(aad, sizeof(aad));
  entry.wipe_in_place();

  if (!auth_ok || record_plain.size() < 12u) {
    godottsx_secure_zero_memory(mod_key, sizeof(mod_key));
    if (!record_plain.empty()) {
      godottsx_secure_zero_memory(record_plain.data(), record_plain.size());
    }
    return false;
  }

  const size_t total = record_plain.size();
  const uint32_t id_len = load_le32(record_plain.data() + 0);
  if (id_len == 0u || 4u + static_cast<size_t>(id_len) + 8u > total) {
    godottsx_secure_zero_memory(mod_key, sizeof(mod_key));
    godottsx_secure_zero_memory(record_plain.data(), record_plain.size());
    return false;
  }
  entry.module_id = String::utf8(
      reinterpret_cast<const char *>(record_plain.data() + 4),
      static_cast<int64_t>(id_len));
  const size_t meta_off = 4u + static_cast<size_t>(id_len);
  entry.wrapped_utf16_length = load_le32(record_plain.data() + meta_off);
  const uint32_t bc_len = load_le32(record_plain.data() + meta_off + 4u);
  const size_t bc_off = meta_off + 8u;
  if (bc_len == 0u ||
      bc_off + static_cast<size_t>(bc_len) != total ||
      (req_sourceless_bc && entry.wrapped_utf16_length == 0u) ||
      (forbid_bc && entry.wrapped_utf16_length > 0u)) {
    godottsx_secure_zero_memory(mod_key, sizeof(mod_key));
    godottsx_secure_zero_memory(record_plain.data(), record_plain.size());
    return false;
  }

  out_plain_cached_data.resize(bc_len);
  std::memcpy(out_plain_cached_data.data(), record_plain.data() + bc_off, bc_len);
  godottsx_secure_zero_memory(record_plain.data(), record_plain.size());
  record_plain.clear();

  if (entry.wrapped_utf16_length > 0u) {
    if (uvm_ref == nullptr || !uvm_ref->valid) {
      godottsx_secure_zero_memory(mod_key, sizeof(mod_key));
      godottsx_secure_zero_memory(out_plain_cached_data.data(), out_plain_cached_data.size());
      out_plain_cached_data.clear();
      return false;
    }
    uint8_t raw_vm_img[768];
    uint8_t uvm_bind_key[32];
    for (size_t i = 0; i < 768u; ++i) {
      raw_vm_img[i] = static_cast<uint8_t>(uvm_ref->masked_image[i] ^ ram_mask[i & 31u]);
    }
    for (size_t i = 0; i < 32u; ++i) {
      uvm_bind_key[i] = static_cast<uint8_t>(uvm_ref->masked_bind_key[i] ^ ram_mask[i]);
    }
    GtxUnwrappedVmProg uvm;
    gtx_vm_unwrap_program(raw_vm_img, uvm_bind_key, uvm);
    godottsx_secure_zero_memory(raw_vm_img, sizeof(raw_vm_img));
    godottsx_secure_zero_memory(uvm_bind_key, sizeof(uvm_bind_key));
    unscramble_v8_cached_data_v4(out_plain_cached_data, mod_key, mod_idx, uvm);
  }
  godottsx_secure_zero_memory(mod_key, sizeof(mod_key));
  return true;
}

bool godottsx_is_shipping_security_tripped() noexcept {
  return g_shipping_security_tripped.load(std::memory_order_acquire) != 0u;
}

bool godottsx_verify_hotpatch_ed25519_signature(
    const uint8_t *payload,
    size_t payload_len,
    const uint8_t sig64[64]) noexcept {
  if (payload == nullptr || sig64 == nullptr || godottsx_is_shipping_security_tripped()) {
    return false;
  }
  uint8_t master_key[32];
  uint8_t ed_pub[32];
  bool has_ed_pub = false;
  const bool ok = resolve_active_master_key(master_key, nullptr, ed_pub, &has_ed_pub);
  godottsx_secure_zero_memory(master_key, sizeof(master_key));
  if (!ok || !has_ed_pub) {
    godottsx_secure_zero_memory(ed_pub, sizeof(ed_pub));
    return false;
  }
  JSB_SCOPED_OBF_STR(hp_domain, "jb-hotpatch-ed25519-v1", 0x61b2c3d4u);
  const GodotTSXEd25519Span spans[2] = {
      {reinterpret_cast<const uint8_t *>(hp_domain.c_str()), hp_domain.length()},
      {payload, payload_len},
  };
  const bool sig_ok = godottsx_ed25519_verify_spans(sig64, spans, 2u, ed_pub);
  godottsx_secure_zero_memory(ed_pub, sizeof(ed_pub));
  return sig_ok;
}

bool godottsx_periodic_shipping_security_tick() noexcept {
#if defined(_WIN32) && GODOTTSX_SHIPPING
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return true;
  }
  const bool urgent_wintrust =
      g_pending_external_wintrust_audit.exchange(0u, std::memory_order_acq_rel) != 0u;
  const uint32_t tick = g_periodic_tick_counter.fetch_add(1u, std::memory_order_relaxed);
  if (!urgent_wintrust && (tick & 0x3fu) != 0x20u) {
    return false;
  }

  uint32_t flags = query_win32_debugger_flags();
  std::vector<std::string> runtime_extra_dlls;
  flags |= query_win32_module_and_proxy_tamper_flags(
      reinterpret_cast<const void *>(&godottsx_load_protected_bundle),
      &runtime_extra_dlls);
  if (!runtime_extra_dlls.empty()) {
    if (const auto *allowed_siblings = g_allowed_sibling_dlls_ptr.load(std::memory_order_acquire);
        allowed_siblings != nullptr) {
      for (const std::string &ed : runtime_extra_dlls) {
        if (std::find(allowed_siblings->begin(), allowed_siblings->end(), ed) ==
            allowed_siblings->end()) {
          flags |= 0xc4b3a291u;
          break;
        }
      }
    }
  }

  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    const uint32_t roll_step = g_rolling_chunk_cursor.fetch_add(1u, std::memory_order_relaxed);
    auto verify_one_rolling_chunk = [&](const ModuleTextIntegrityCache *cache, uint32_t fail_flag) {
      if (cache == nullptr || !cache->initialized || cache->chunk_tags.empty()) return;
      const size_t idx = roll_step % cache->chunk_tags.size();
      size_t offset = 0;
      size_t rel_idx = 0;
      size_t cur_chunk = 0;
      while (offset < cache->text_len) {
        size_t chunk_len = (cache->text_len - offset > TEXT_GUARD_CHUNK_SIZE)
            ? TEXT_GUARD_CHUNK_SIZE
            : (cache->text_len - offset);
        while (rel_idx < cache->dir64_reloc_offsets.size() &&
               static_cast<size_t>(cache->dir64_reloc_offsets[rel_idx]) < offset + chunk_len) {
          const size_t roff = static_cast<size_t>(cache->dir64_reloc_offsets[rel_idx]);
          if (roff > offset && roff + 8u > offset + chunk_len) {
            chunk_len = roff - offset;
            break;
          }
          ++rel_idx;
        }
        if (cur_chunk == idx) {
          const uint32_t live_tag = hash_normalized_text_slice(
              cache->text_addr,
              offset,
              chunk_len,
              cache->reloc_delta,
              cache->dir64_reloc_offsets,
              nullptr);
          if (live_tag != cache->chunk_tags[idx]) {
            flags |= fail_flag;
          }
          break;
        }
        offset += chunk_len;
        ++cur_chunk;
      }
    };
    verify_one_rolling_chunk(g_self_text_cache, 0xe1d2c3b4u);
    verify_one_rolling_chunk(g_exe_text_cache, 0xd4c3b2a1u);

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
      godottsx_secure_zero_memory(live_aot_sha, sizeof(live_aot_sha));
    }
  }

  if (flags != 0u) {
    JSB_INLINE_SHIPPING_FAST_FAIL(flags);
  }
#elif (defined(__ANDROID__) || defined(__linux__)) && GODOTTSX_SHIPPING
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return true;
  }
  const uint32_t tick = g_periodic_tick_counter.fetch_add(1u, std::memory_order_relaxed);
  if ((tick & 0x3fu) != 0x20u) {
    return false;
  }
  if (const uint32_t aflags = query_android_debugger_flags(); aflags != 0u) {
    JSB_INLINE_SHIPPING_FAST_FAIL(aflags);
  }
#endif
  return false;
}

String godottsx_default_protected_bundle_path() {
  JSB_SCOPED_OBF_STR(stealth_path, "res://_r/core_data.pak", 0x48b1c206u);
  const String s_stealth = String::utf8(stealth_path.c_str());
  if (FileAccess::file_exists(s_stealth)) {
    return s_stealth;
  }
  JSB_SCOPED_OBF_STR(def_path, "res://bundle/godottsx.bundle.jse", 0x59a2e317u);
  return String::utf8(def_path.c_str());
}

bool godottsx_is_protected_script_stub(const String &content) noexcept {
  JSB_SCOPED_OBF_STR(stealth_magic, "GDR_SC01", 0x6608b37cu);
  if (content.begins_with(String::utf8(stealth_magic.c_str()))) {
    return true;
  }
  JSB_SCOPED_OBF_STR(stub_magic, "JSBPSTUB1", 0x7719c48du);
  return content.begins_with(String::utf8(stub_magic.c_str()));
}

String godottsx_resolve_protected_bundle_path(const String &manifest_path) {
  if (manifest_path.is_empty()) {
    return godottsx_default_protected_bundle_path();
  }
  JSB_SCOPED_OBF_STR(ext_pak, ".pak", 0x29384756u);
  const String pak_suffix = String::utf8(ext_pak.c_str());
  if (manifest_path.ends_with(pak_suffix)) {
    return manifest_path;
  }
  JSB_SCOPED_OBF_STR(ext_jse, ".jse", 0x18273645u);
  const String jse_suffix = String::utf8(ext_jse.c_str());
  if (manifest_path.ends_with(jse_suffix)) {
    return manifest_path;
  }
#if GODOTTSX_SHIPPING
  {
    JSB_SCOPED_OBF_STR(stealth_path, "res://_r/core_data.pak", 0x48b1c206u);
    const String s_stealth = String::utf8(stealth_path.c_str());
    if (FileAccess::file_exists(s_stealth)) {
      return s_stealth;
    }
  }
#endif
  if (manifest_path.ends_with(".json")) {
    return manifest_path.trim_suffix(".json") + jse_suffix;
  }
  return manifest_path + jse_suffix;
}

GodotTSXAotDispatchFn godottsx_get_active_aot_dispatcher() noexcept {
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return nullptr;
  }
  return g_active_aot_dispatcher.load(std::memory_order_acquire);
}

const GodotTSXAotHostApi *godottsx_get_active_aot_host_api() noexcept {
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return nullptr;
  }
  return &g_aot_host_api;
}

bool godottsx_try_acquire_aot_invocation(
    GodotTSXAotDispatchFn &out_dispatch,
    const GodotTSXAotHostApi *&out_host) noexcept {
  out_dispatch = nullptr;
  out_host = nullptr;
  if (g_shipping_security_tripped.load(std::memory_order_relaxed) != 0u) {
    return false;
  }
  g_active_aot_invocations.fetch_add(1u, std::memory_order_seq_cst);
  if (g_shipping_security_tripped.load(std::memory_order_acquire) != 0u) {
    godottsx_release_aot_invocation();
    return false;
  }
  GodotTSXAotDispatchFn fn = g_active_aot_dispatcher.load(std::memory_order_seq_cst);
  if (fn == nullptr) {
    godottsx_release_aot_invocation();
    return false;
  }
  out_dispatch = fn;
  out_host = &g_aot_host_api;
  return true;
}

void godottsx_release_aot_invocation() noexcept {
  if (g_active_aot_invocations.fetch_sub(1u, std::memory_order_seq_cst) == 1u &&
      g_aot_unmap_waiting.load(std::memory_order_seq_cst)) {
    std::lock_guard<std::mutex> wlock(g_aot_unmap_wait_mutex);
    g_aot_unmap_cv.notify_all();
  }
}

void godottsx_register_static_aot_module(
    GodotTSXAotDispatchFn dispatch_fn,
    uint32_t session_slot_mask,
    uint64_t const_unmask_key) noexcept {
  std::lock_guard<std::mutex> lock(g_aot_module_mutex);
  g_static_aot_dispatcher = dispatch_fn;
  g_static_aot_slot_mask = session_slot_mask;
  g_static_aot_const_key = const_unmask_key;
  if (g_aot_mapped_base == nullptr) {
    g_aot_host_api.session_slot_mask = session_slot_mask;
    g_aot_host_api.rt_zero = 0u;
    g_aot_host_api.const_unmask_key = const_unmask_key;
    g_active_aot_dispatcher.store(dispatch_fn, std::memory_order_release);
  }
}

extern "C" void godottsx_register_static_aot_module_c(
    void *dispatch_fn,
    uint32_t session_slot_mask,
    uint64_t const_unmask_key) noexcept {
  godottsx_register_static_aot_module(
      reinterpret_cast<GodotTSXAotDispatchFn>(dispatch_fn),
      session_slot_mask,
      const_unmask_key);
}

void godottsx_unload_aot_module() noexcept {
  std::lock_guard<std::mutex> lock(g_aot_module_mutex);
  unmap_aot_module_locked();
}

bool godottsx_load_protected_bundle(
    const String &archive_path,
    uint32_t expected_v8_version_tag,
    GodotTSXDecodedProtectedBundle &out_bundle) {
  out_bundle.wipe_modules();
  out_bundle = GodotTSXDecodedProtectedBundle{};
  out_bundle.archive_path = archive_path;

  auto set_fail = [&](const String &code, const String &msg) -> bool {
    out_bundle.error_code = code;
    out_bundle.error_message = msg;
    return false;
  };

  if (godottsx_is_shipping_security_tripped()) {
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
        godottsx_secure_zero_memory(v.data(), v.size());
      }
    }
  } raw_wiper{raw_vec};

  if (got_len != raw_len) {
    return set_fail(JSB_SEC_ERR("E_703", "protected_bundle_read_failed", "Protected bundle archive read incomplete."));
  }

  uint8_t master_key[32];
  uint32_t required_bundle_flags = 0u;
  uint8_t ed25519_pub32[32] = {};
  bool has_ed25519_pub = false;
  if (!resolve_active_master_key(master_key, &required_bundle_flags, ed25519_pub32, &has_ed25519_pub)) {
    godottsx_secure_zero_memory(ed25519_pub32, sizeof(ed25519_pub32));
    return set_fail(JSB_SEC_ERR("E_704", "protected_bundle_key_slot_tampered", "Key slot verification failed."));
  }
  struct EdPubWiper {
    uint8_t (&p)[32];
    ~EdPubWiper() { godottsx_secure_zero_memory(p, sizeof(p)); }
  } ed_pub_wiper{ed25519_pub32};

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
  godottsx_secure_zero_memory(full_hdr_mac, sizeof(full_hdr_mac));
  if (hdr_diff != 0) {
    godottsx_secure_zero_memory(master_key, sizeof(master_key));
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
  godottsx_secure_zero_memory(meta_mask_digest, sizeof(meta_mask_digest));

  const uint32_t format_version = load_le32(plain_meta + 0);
  const uint32_t flags = load_le32(plain_meta + 4);
  const uint32_t v8_version_tag = load_le32(plain_meta + 8);
  const uint32_t ciphertext_len = load_le32(plain_meta + 12);
  godottsx_secure_zero_memory(plain_meta, sizeof(plain_meta));

#if GODOTTSX_SHIPPING
  if (format_version != 4u) {
    godottsx_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_706", "protected_bundle_version_unsupported", "Unsupported bundle format version."));
  }
#else
  if (format_version != 2u && format_version != 4u) {
    godottsx_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_706", "protected_bundle_version_unsupported", "Unsupported bundle format version."));
  }
#endif
  if (required_bundle_flags != 0u &&
      archive_path == godottsx_default_protected_bundle_path() &&
      (flags & required_bundle_flags) != required_bundle_flags) {
    godottsx_secure_zero_memory(master_key, sizeof(master_key));
#if GODOTTSX_SHIPPING
    JSB_INLINE_SHIPPING_FAST_FAIL(0x706u);
#endif
    return set_fail(JSB_SEC_ERR("E_706", "protected_bundle_flags_downgraded", "Required shipping security flags missing."));
  }
  constexpr uint32_t kJseFlagEd25519Signed = 1u << 6u;
  constexpr uint32_t kJseFlagMonolithicCpp20 = 1u << 7u;
  size_t payload_end = raw_vec.size();
  const bool must_verify_ed25519 =
      ((flags & kJseFlagEd25519Signed) != 0u) ||
      (has_ed25519_pub && archive_path == godottsx_default_protected_bundle_path());
  if (must_verify_ed25519) {
    if (!has_ed25519_pub || payload_end < (68u + 64u)) {
      godottsx_secure_zero_memory(master_key, sizeof(master_key));
      return set_fail(JSB_SEC_ERR("E_705", "protected_bundle_ed25519_missing", "Missing Ed25519 signature or public key."));
    }
    const uint8_t *sig64 = buf + (payload_end - 64u);
    payload_end -= 64u;
    JSB_SCOPED_OBF_STR(pak_domain, "jb-pak-ed25519-v5", 0x72c3d4e5u);
    const GodotTSXEd25519Span spans[2] = {
        {reinterpret_cast<const uint8_t *>(pak_domain.c_str()), pak_domain.length()},
        {buf, payload_end},
    };
    if (!godottsx_ed25519_verify_spans(sig64, spans, 2u, ed25519_pub32)) {
      godottsx_secure_zero_memory(master_key, sizeof(master_key));
#if GODOTTSX_SHIPPING
      JSB_INLINE_SHIPPING_FAST_FAIL(0x705u);
#endif
      return set_fail(JSB_SEC_ERR("E_705", "protected_bundle_ed25519_invalid", "Asymmetric Ed25519 signature verification failed."));
    }
  }

  if (format_version == 2u) {
    if (uint64_t(52) + uint64_t(ciphertext_len) + uint64_t(16) != uint64_t(payload_end)) {
      godottsx_secure_zero_memory(master_key, sizeof(master_key));
      return set_fail(JSB_SEC_ERR("E_707", "protected_bundle_length_mismatch", "Bundle ciphertext length mismatch."));
    }
  } else {
    if (uint64_t(52) + uint64_t(ciphertext_len) + uint64_t(16) > uint64_t(payload_end)) {
      godottsx_secure_zero_memory(master_key, sizeof(master_key));
      return set_fail(JSB_SEC_ERR("E_707", "protected_bundle_length_mismatch", "Control ciphertext length mismatch."));
    }
  }
  if (expected_v8_version_tag != 0 && v8_version_tag != 0 && v8_version_tag != expected_v8_version_tag) {
    godottsx_secure_zero_memory(master_key, sizeof(master_key));
    return set_fail(JSB_SEC_ERR("E_708", "protected_bundle_v8_version_mismatch", "V8 bytecode version tag mismatch."));
  }

  uint8_t content_key[32];
  uint8_t mod_master_secret[32] = {};
  {
    JSB_SCOPED_OBF_STR(c_info, "jb-c2", 0x67f2a109u);
    hkdf_sha256_32(master_key, bundle_salt, c_info.c_str(), c_info.length(), content_key);
    if (format_version == 4u) {
      JSB_SCOPED_OBF_STR(ms_info, "jb-ms3", 0x7803b21au);
      hkdf_sha256_32(master_key, bundle_salt, ms_info.c_str(), ms_info.length(), mod_master_secret);
    }
  }
  godottsx_secure_zero_memory(master_key, sizeof(master_key));
  struct ModSecretWiper {
    uint8_t (&sec)[32];
    ~ModSecretWiper() { godottsx_secure_zero_memory(sec, sizeof(sec)); }
  } mod_secret_wiper{mod_master_secret};

  uint8_t expected_inner_tag[32];
  sha256_compute(content_key, 32, expected_inner_tag);

  std::vector<uint8_t> plaintext;
  struct PlaintextWiper {
    std::vector<uint8_t> &p;
    ~PlaintextWiper() {
      if (!p.empty()) {
        godottsx_secure_zero_memory(p.data(), p.size());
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
  godottsx_secure_zero_memory(content_key, sizeof(content_key));

  if (!auth_ok) {
    godottsx_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
    return set_fail(JSB_SEC_ERR("E_709", "protected_bundle_auth_failed", "AEAD tag verification failed."));
  }

  const size_t total_plain = plaintext.size();
  if (total_plain < 16) {
    godottsx_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
    return set_fail(JSB_SEC_ERR("E_710", "protected_bundle_inner_truncated", "Inner payload too short."));
  }

  uint8_t inner_diff = 0;
  for (int i = 0; i < 4; ++i) {
    inner_diff |= static_cast<uint8_t>(plaintext[i] ^ expected_inner_tag[i]);
  }
  const uint64_t def_val_mask64 = load_le64(expected_inner_tag + 8);
  godottsx_secure_zero_memory(expected_inner_tag, sizeof(expected_inner_tag));
  if (inner_diff != 0) {
    return set_fail(JSB_SEC_ERR("E_711", "protected_bundle_inner_magic_invalid", "Inner payload tag invalid."));
  }

  size_t cursor = 4;
  auto read_u8 = [&](uint8_t &out_b) -> bool {
    if (cursor + 1 > total_plain) return false;
    out_b = plaintext[cursor++];
    return true;
  };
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

  if (format_version == 4u) {
    // -------- v4 Segmented On-Demand Encrypted Container + Per-Bundle Polymorphic Micro-VM --------
    if (cursor + 768u > total_plain) {
      return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Embedded micro-VM image truncated."));
    }
    const uint8_t *ram_mask_init = ram_ephemeral_key_mask();
    auto shared_uvm = std::make_shared<GodotTSXMaskedVmImage>();
    for (size_t i = 0; i < 768u; ++i) {
      shared_uvm->masked_image[i] = static_cast<uint8_t>(plaintext[cursor + i] ^ ram_mask_init[i & 31u]);
    }
    cursor += 768u;
    {
      JSB_SCOPED_OBF_STR(uvm_tag, "gtx-uvm4", 0x91a2b3c4u);
      uint8_t uvm_bind_key[32];
      Sha256Ctx uctx;
      uctx.update(mod_master_secret, 32u);
      uctx.update(reinterpret_cast<const uint8_t *>(uvm_tag.c_str()), uvm_tag.length());
      uctx.finish(uvm_bind_key);
      for (size_t i = 0; i < 32u; ++i) {
        shared_uvm->masked_bind_key[i] = static_cast<uint8_t>(uvm_bind_key[i] ^ ram_mask_init[i]);
      }
      godottsx_secure_zero_memory(uvm_bind_key, sizeof(uvm_bind_key));
      shared_uvm->valid = true;
    }

    String entry_mod;
    uint32_t manifest_mod_count = 0;
    if (!read_utf8_string(entry_mod) || !read_u32(manifest_mod_count) || manifest_mod_count > 16384u) {
      return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Binary manifest header truncated."));
    }
    Array mod_names_arr;
    for (uint32_t i = 0; i < manifest_mod_count; ++i) {
      String mname;
      if (!read_utf8_string(mname)) {
        return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Binary manifest module list truncated."));
      }
      mod_names_arr.push_back(mname);
    }

    Dictionary manifest_dict;
    manifest_dict["entry"] = entry_mod;
    manifest_dict["modules"] = mod_names_arr;

    uint8_t has_pi = 0;
    if (!read_u8(has_pi)) {
      return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Binary _pi flag truncated."));
    }
    if (has_pi != 0u) {
      uint8_t strict_b = 0;
      String main_scene_str;
      uint8_t has_eh = 0;
      if (!read_u8(strict_b) || !read_utf8_string(main_scene_str) || !read_u8(has_eh)) {
        return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Binary _pi header truncated."));
      }
      Dictionary pi_dict;
      pi_dict["strict"] = (strict_b != 0u);
      pi_dict["ms"] = main_scene_str;
      if (has_eh != 0u) {
        if (cursor + 32u > total_plain) {
          return set_fail(JSB_SEC_ERR("E_712", "protected_bundle_payload_truncated", "Binary _pi eh truncated."));
        }
        const std::string eh_hex = bytes_to_lower_hex(plaintext.data() + cursor, 32u);
        cursor += 32u;
        pi_dict["eh"] = String::utf8(eh_hex.c_str());
      }

      uint32_t al_cnt = 0;
      if (!read_u32(al_cnt) || al_cnt > 4096u) return set_fail(String("E_712"), String("E_712"));
      Dictionary al_dict;
      for (uint32_t i = 0; i < al_cnt; ++i) {
        String k, v;
        if (!read_utf8_string(k) || !read_utf8_string(v)) return set_fail(String("E_712"), String("E_712"));
        al_dict[k] = v;
      }
      pi_dict["al"] = al_dict;

      auto read_flag_set_dict = [&](Dictionary &out_d) -> bool {
        uint32_t cnt = 0;
        if (!read_u32(cnt) || cnt > 65536u) return false;
        for (uint32_t i = 0; i < cnt; ++i) {
          String p;
          if (!read_utf8_string(p)) return false;
          out_d[p] = 1;
        }
        return true;
      };
      Dictionary gd_dict, sc_dict, rf_dict;
      if (!read_flag_set_dict(gd_dict) || !read_flag_set_dict(sc_dict) || !read_flag_set_dict(rf_dict)) {
        return set_fail(String("E_712"), String("E_712"));
      }
      pi_dict["gd"] = gd_dict;
      pi_dict["sc"] = sc_dict;
      pi_dict["rf"] = rf_dict;

      uint32_t dl_cnt = 0;
      if (!read_u32(dl_cnt) || dl_cnt > 1024u) return set_fail(String("E_712"), String("E_712"));
      Dictionary dl_dict;
      for (uint32_t i = 0; i < dl_cnt; ++i) {
        String dname;
        if (!read_utf8_string(dname) || cursor + 32u > total_plain) return set_fail(String("E_712"), String("E_712"));
        const std::string dhex = bytes_to_lower_hex(plaintext.data() + cursor, 32u);
        cursor += 32u;
        dl_dict[dname] = String::utf8(dhex.c_str());
      }
      pi_dict["dl"] = dl_dict;

      uint32_t fh_cnt = 0;
      if (!read_u32(fh_cnt) || fh_cnt > 65536u) return set_fail(String("E_712"), String("E_712"));
      Dictionary fh_dict;
      for (uint32_t i = 0; i < fh_cnt; ++i) {
        String fpath;
        if (!read_utf8_string(fpath) || cursor + 32u > total_plain) return set_fail(String("E_712"), String("E_712"));
        const std::string fhex = bytes_to_lower_hex(plaintext.data() + cursor, 32u);
        cursor += 32u;
        fh_dict[fpath] = String::utf8(fhex.c_str());
      }
      pi_dict["fh"] = fh_dict;

      JSB_SCOPED_OBF_STR(k_pi, "_pi", 0x47382910u);
      manifest_dict[String::utf8(k_pi.c_str())] = pi_dict;
    }

#if GODOTTSX_SHIPPING
    if (!verify_shipping_pck_and_environment(manifest_dict)) {
      if (!plaintext.empty()) godottsx_secure_zero_memory(plaintext.data(), plaintext.size());
      godottsx_secure_zero_memory(mod_master_secret, sizeof(mod_master_secret));
      if (!raw_vec.empty()) godottsx_secure_zero_memory(raw_vec.data(), raw_vec.size());
      JSB_INLINE_SHIPPING_FAST_FAIL(0x716u);
    }
#endif
    {
      JSB_SCOPED_OBF_STR(k_pi, "_pi", 0x47382910u);
      manifest_dict.erase(String::utf8(k_pi.c_str()));
    }

    uint32_t meta_count = 0;
    if (!read_u32(meta_count) || meta_count > 16384u) {
      return set_fail(String("E_713"), String("E_713"));
    }
    HashMap<String, GodotTSXScriptMetadata> direct_meta_map;
    const String def_man_path = JSB_OBF_GD_STR("res://bundle/godottsx.bundle.json", 0x41a2b3c4u);
    const String owner_ts = JSB_OBF_GD_STR("typescript", 0x52b3c4d5u);
    const String owner_js = JSB_OBF_GD_STR("javascript", 0x63c4d5e6u);

    for (uint32_t i = 0; i < meta_count; ++i) {
      String res_path;
      GodotTSXScriptMetadata smeta;
      uint8_t bit_flags = 0;
      if (!read_utf8_string(res_path) ||
          !read_utf8_string(smeta.class_name) ||
          !read_utf8_string(smeta.base_type) ||
          !read_u8(bit_flags)) {
        return set_fail(String("E_713"), String("E_713"));
      }
      smeta.bundle_manifest_path = def_man_path;
      smeta.auto_process = (bit_flags & (1u << 0)) != 0u;
      smeta.is_tool = (bit_flags & (1u << 1)) != 0u;
      smeta.has_process_hook = (bit_flags & (1u << 2)) != 0u;
      smeta.has_physics_process_hook = (bit_flags & (1u << 3)) != 0u;
      smeta.has_input_hook = (bit_flags & (1u << 4)) != 0u;
      smeta.is_commercial = (bit_flags & (1u << 5)) != 0u;
      smeta.owner = ((bit_flags & (1u << 6)) != 0u) ? owner_js : owner_ts;

      uint32_t lc_cnt = 0;
      if (!read_u32(lc_cnt) || lc_cnt > 256u) return set_fail(String("E_713"), String("E_713"));
      for (uint32_t j = 0; j < lc_cnt; ++j) {
        String lc;
        if (!read_utf8_string(lc)) return set_fail(String("E_713"), String("E_713"));
        smeta.lifecycle.push_back(lc);
      }

      uint32_t exp_cnt = 0;
      if (!read_u32(exp_cnt) || exp_cnt > 4096u) return set_fail(String("E_713"), String("E_713"));
      for (uint32_t j = 0; j < exp_cnt; ++j) {
        GodotTSXScriptExportMetadata em;
        uint32_t raw_hint = 0;
        uint32_t raw_usage = 0;
        uint8_t def_kind = 0;
        if (!read_utf8_string(em.name) ||
            !read_utf8_string(em.type) ||
            !read_u32(raw_hint) ||
            !read_utf8_string(em.hint_string) ||
            !read_u32(raw_usage) ||
            !read_u8(def_kind)) {
          return set_fail(String("E_713"), String("E_713"));
        }
        em.property_hint = static_cast<PropertyHint>(static_cast<int32_t>(raw_hint));
        em.usage = raw_usage;
        if (def_kind == 1u) {
          uint8_t bv = 0;
          if (!read_u8(bv)) return set_fail(String("E_713"), String("E_713"));
          em.default_value = (bv != 0u);
        } else if (def_kind == 2u) {
          if (cursor + 8u > total_plain) return set_fail(String("E_713"), String("E_713"));
          const uint64_t raw_i64 = load_le64(plaintext.data() + cursor) ^ def_val_mask64;
          cursor += 8u;
          em.default_value = static_cast<int64_t>(raw_i64);
        } else if (def_kind == 3u) {
          if (cursor + 8u > total_plain) return set_fail(String("E_713"), String("E_713"));
          const uint64_t raw_f64 = load_le64(plaintext.data() + cursor) ^ def_val_mask64;
          cursor += 8u;
          double dv = 0.0;
          std::memcpy(&dv, &raw_f64, sizeof(double));
          em.default_value = dv;
        } else if (def_kind == 4u) {
          String sv;
          if (!read_utf8_string(sv)) return set_fail(String("E_713"), String("E_713"));
          em.default_value = sv;
        } else if (def_kind == 5u) {
          String jv;
          if (!read_utf8_string(jv)) return set_fail(String("E_713"), String("E_713"));
          em.default_value = JSON::parse_string(jv);
        }
        if (!em.name.is_empty()) {
          smeta.exports.push_back(em);
        }
      }

      uint32_t sig_cnt = 0;
      if (!read_u32(sig_cnt) || sig_cnt > 1024u) return set_fail(String("E_713"), String("E_713"));
      for (uint32_t j = 0; j < sig_cnt; ++j) {
        GodotTSXScriptSignalMetadata sm;
        sm.line = 0;
        uint32_t sarg_cnt = 0;
        if (!read_utf8_string(sm.name) || !read_u32(sarg_cnt) || sarg_cnt > 64u) {
          return set_fail(String("E_713"), String("E_713"));
        }
        for (uint32_t a = 0; a < sarg_cnt; ++a) {
          GodotTSXScriptSignalArg sarg;
          if (!read_utf8_string(sarg.name) || !read_utf8_string(sarg.type)) {
            return set_fail(String("E_713"), String("E_713"));
          }
          sm.args.push_back(sarg);
        }
        if (!sm.name.is_empty()) {
          smeta.signals.push_back(sm);
        }
      }

      uint32_t m_cnt = 0;
      if (!read_u32(m_cnt) || m_cnt > 4096u) return set_fail(String("E_713"), String("E_713"));
      for (uint32_t j = 0; j < m_cnt; ++j) {
        GodotTSXScriptMethodMetadata mm;
        mm.line = 0;
        uint32_t raw_ac = 0;
        if (!read_utf8_string(mm.name) || !read_u32(raw_ac)) {
          return set_fail(String("E_713"), String("E_713"));
        }
        mm.arg_count = static_cast<int32_t>(raw_ac);
        if (!mm.name.is_empty()) {
          smeta.custom_methods.push_back(mm);
        }
      }

      if (!res_path.is_empty()) {
        direct_meta_map[res_path] = smeta;
      }
    }
    cache_script_metadata_direct_map(archive_path, std::move(direct_meta_map));

    uint32_t module_count = 0;
    const bool allow_zero_modules = ((flags & kJseFlagMonolithicCpp20) != 0u);
    if (!read_u32(module_count) || (!allow_zero_modules && module_count == 0u) || module_count > 16384u) {
      return set_fail(JSB_SEC_ERR("E_714", "protected_bundle_module_count_invalid", "Module count invalid."));
    }

    if ((flags & JSE_FLAG_NATIVE_AOT) != 0u) {
      uint32_t entry_rva = 0;
      uint32_t session_slot_mask = 0;
      uint32_t aot_pe_len = 0;
      if (!read_u32(entry_rva) || !read_u32(session_slot_mask) || cursor + 8u > total_plain) {
        return set_fail(JSB_SEC_ERR("E_721", "protected_bundle_aot_header_truncated", "Embedded AOT header truncated."));
      }
      const uint64_t const_unmask_key = load_le64(plaintext.data() + cursor);
      cursor += 8u;
      if (!read_u32(aot_pe_len) || aot_pe_len < 0x200u || cursor + aot_pe_len > total_plain) {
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
        const String safe_code = aot_err.is_empty() ? String("E_727") : aot_err;
        const String safe_msg = GODOTTSX_SHIPPING
            ? String("E_727")
            : String("Embedded native AOT image failed in-memory W^X mapping.");
        return set_fail(safe_code, safe_msg);
      }
      cursor += aot_pe_len;
    }

    // Wipe decrypted Section 1 control + AOT buffer immediately BEFORE reading still-encrypted module records!
    godottsx_secure_zero_memory(plaintext.data(), plaintext.size());
    plaintext.clear();
    plaintext.shrink_to_fit();

    size_t file_cursor = 52u + static_cast<size_t>(ciphertext_len) + 16u;
    const uint8_t *ram_mask = ram_ephemeral_key_mask();
    JSB_SCOPED_OBF_STR(mk_info, "jb-mk3", 0x8914c32bu);

    std::vector<GodotTSXProtectedModuleEntry> modules;
    modules.reserve(module_count);
    for (uint32_t i = 0; i < module_count; ++i) {
      if (file_cursor + 32u > payload_end) {
        for (auto &m : modules) m.wipe_in_place();
        return set_fail(JSB_SEC_ERR("E_715", "protected_bundle_module_entry_invalid", "Module record header truncated."));
      }
      GodotTSXProtectedModuleEntry entry;
      entry.is_encrypted_v3 = true;
      entry.require_sourceless_bytecode = ((flags & 1u) != 0u || v8_version_tag != 0u);
      entry.forbid_bytecode = ((flags & 1u) == 0u && v8_version_tag == 0u);
      entry.module_index = i;
      entry.uvm_ctx = shared_uvm;
      std::memcpy(entry.mod_salt, buf + file_cursor, 16u);
      std::memcpy(entry.mod_nonce, buf + file_cursor + 16u, 12u);
      const uint32_t rec_cipher_len = load_le32(buf + file_cursor + 28u);
      file_cursor += 32u;
      if (rec_cipher_len < 12u || file_cursor + static_cast<size_t>(rec_cipher_len) + 16u > payload_end) {
        for (auto &m : modules) m.wipe_in_place();
        return set_fail(JSB_SEC_ERR("E_715", "protected_bundle_module_entry_invalid", "Module record ciphertext truncated."));
      }
      uint8_t mod_key[32];
      hkdf_sha256_32(mod_master_secret, entry.mod_salt, mk_info.c_str(), mk_info.length(), mod_key);
      for (size_t k = 0; k < 32u; ++k) {
        entry.masked_mod_key[k] = static_cast<uint8_t>(mod_key[k] ^ ram_mask[k]);
      }
      godottsx_secure_zero_memory(mod_key, sizeof(mod_key));

      entry.bytecode.resize(rec_cipher_len);
      std::memcpy(entry.bytecode.data(), buf + file_cursor, rec_cipher_len);
      file_cursor += rec_cipher_len;
      std::memcpy(entry.mod_tag, buf + file_cursor, 16u);
      file_cursor += 16u;
      modules.push_back(std::move(entry));
    }

    if (file_cursor != payload_end) {
      for (auto &m : modules) m.wipe_in_place();
      return set_fail(JSB_SEC_ERR("E_707", "protected_bundle_length_mismatch", "Trailing bytes after segmented modules."));
    }

    out_bundle.ok = true;
    out_bundle.format_version = format_version;
    out_bundle.flags = flags;
    out_bundle.v8_version_tag = v8_version_tag;
    out_bundle.parsed_manifest = manifest_dict;
    out_bundle.modules = std::move(modules);
    return true;
  }

#if GODOTTSX_SHIPPING
  return set_fail(String("E_706"), String("E_706"));
#else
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

#if GODOTTSX_SHIPPING
  // 在缓存元数据与提取字节码前强制校验 PCK 完整性清单与运行环境，阻断 .tscn/.gd 注入
  if (!verify_shipping_pck_and_environment(manifest_dict)) {
    if (!plaintext.empty()) godottsx_secure_zero_memory(plaintext.data(), plaintext.size());
    if (!raw_vec.empty()) godottsx_secure_zero_memory(raw_vec.data(), raw_vec.size());
    JSB_INLINE_SHIPPING_FAST_FAIL(0x716u);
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

  std::vector<GodotTSXProtectedModuleEntry> modules;
  modules.reserve(module_count);
  for (uint32_t i = 0; i < module_count; ++i) {
    GodotTSXProtectedModuleEntry entry;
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
      const String safe_msg = GODOTTSX_SHIPPING
          ? String("E_727")
          : String("Embedded native AOT image failed in-memory W^X mapping.");
      return set_fail(safe_code, safe_msg);
    }
    cursor += aot_pe_len;
  }

  // Plaintext vector (including decrypted bytecode & raw AOT PE image) is wiped in-place immediately
  godottsx_secure_zero_memory(plaintext.data(), plaintext.size());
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
#endif
}

bool godottsx_try_resolve_protected_script_metadata(
    const String &script_path,
    GodotTSXScriptMetadata &out_metadata) {
  if (script_path.is_empty()) {
    return false;
  }
  if (godottsx_is_shipping_security_tripped()) {
    return false;
  }
  {
    std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
    if (g_protected_metadata_cache != nullptr && g_protected_metadata_cache->map.has(script_path)) {
      out_metadata = g_protected_metadata_cache->map[script_path];
      return true;
    }
  }

  const String default_archive = godottsx_default_protected_bundle_path();
  if (!FileAccess::file_exists(default_archive)) {
    return false;
  }
  GodotTSXDecodedProtectedBundle bundle;
  if (!godottsx_load_protected_bundle(default_archive, 0u, bundle)) {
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

void godottsx_clear_protected_bundle_cache() {
  {
    std::lock_guard<std::mutex> lock(g_protected_metadata_mutex);
    if (g_protected_metadata_cache != nullptr) {
      delete g_protected_metadata_cache;
      g_protected_metadata_cache = nullptr;
    }
  }
  godottsx_unload_aot_module();
  {
    std::lock_guard<std::mutex> tlock(g_text_integrity_mutex);
    if (g_self_text_cache != nullptr) {
      delete g_self_text_cache;
      g_self_text_cache = nullptr;
    }
    if (g_exe_text_cache != nullptr) {
      delete g_exe_text_cache;
      g_exe_text_cache = nullptr;
    }
  }
#if defined(_WIN32) && GODOTTSX_SHIPPING
  uninstall_win32_ldr_dll_whitelist_guard();
#endif
  {
    std::lock_guard<std::mutex> alock(g_allowed_sibling_dlls_mutex);
    g_allowed_sibling_dlls_ptr.store(nullptr, std::memory_order_release);
    g_allowed_sibling_dlls_retired.clear();
  }
#if defined(_WIN32) && GODOTTSX_SHIPPING
  {
    std::lock_guard<std::mutex> wlock(g_wintrust_cache_mutex);
    g_wintrust_cache.clear();
  }
#endif
}

} // namespace godot
