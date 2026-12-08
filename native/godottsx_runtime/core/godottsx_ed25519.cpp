#include "godottsx_ed25519.h"

#include <array>
#include <cstring>

namespace godot {

namespace {

constexpr uint64_t kSha512Mask = 0x9e3779b97f4a7c15ull;

constexpr std::array<uint64_t, 80> make_masked_sha512_k() noexcept {
  constexpr uint64_t raw[80] = {
      0x428a2f98d728ae22ull, 0x7137449123ef65cdull, 0xb5c0fbcfec4d3b2full, 0xe9b5dba58189dbbcull,
      0x3956c25bf348b538ull, 0x59f111f1b605d019ull, 0x923f82a4af194f9bull, 0xab1c5ed5da6d8118ull,
      0xd807aa98a3030242ull, 0x12835b0145706fbeull, 0x243185be4ee4b28cull, 0x550c7dc3d5ffb4e2ull,
      0x72be5d74f27b896full, 0x80deb1fe3b1696b1ull, 0x9bdc06a725c71235ull, 0xc19bf174cf692694ull,
      0xe49b69c19ef14ad2ull, 0xefbe4786384f25e3ull, 0x0fc19dc68b8cd5b5ull, 0x240ca1cc77ac9c65ull,
      0x2de92c6f592b0275ull, 0x4a7484aa6ea6e483ull, 0x5cb0a9dcbd41fbd4ull, 0x76f988da831153b5ull,
      0x983e5152ee66dfabull, 0xa831c66d2db43210ull, 0xb00327c898fb213full, 0xbf597fc7beef0ee4ull,
      0xc6e00bf33da88fc2ull, 0xd5a79147930aa725ull, 0x06ca6351e003826full, 0x142929670a0e6e70ull,
      0x27b70a8546d22ffcull, 0x2e1b21385c26c926ull, 0x4d2c6dfc5ac42aedull, 0x53380d139d95b3dfull,
      0x650a73548baf63deull, 0x766a0abb3c77b2a8ull, 0x81c2c92e47edaee6ull, 0x92722c851482353bull,
      0xa2bfe8a14cf10364ull, 0xa81a664bbc423001ull, 0xc24b8b70d0f89791ull, 0xc76c51a30654be30ull,
      0xd192e819d6ef5218ull, 0xd69906245565a910ull, 0xf40e35855771202aull, 0x106aa07032bbd1b8ull,
      0x19a4c116b8d2d0c8ull, 0x1e376c085141ab53ull, 0x2748774cdf8eeb99ull, 0x34b0bcb5e19b48a8ull,
      0x391c0cb3c5c95a63ull, 0x4ed8aa4ae3418acbull, 0x5b9cca4f7763e373ull, 0x682e6ff3d6b2b8a3ull,
      0x748f82ee5defb2fcull, 0x78a5636f43172f60ull, 0x84c87814a1f0ab72ull, 0x8cc702081a6439ecull,
      0x90befffa23631e28ull, 0xa4506cebde82bde9ull, 0xbef9a3f7b2c67915ull, 0xc67178f2e372532bull,
      0xca273eceea26619cull, 0xd186b8c721c0c207ull, 0xeada7dd6cde0eb1eull, 0xf57d4f7fee6ed178ull,
      0x06f067aa72176fbaull, 0x0a637dc5a2c898a6ull, 0x113f9804bef90daeull, 0x1b710b35131c471bull,
      0x28db77f523047d84ull, 0x32caab7b40c72493ull, 0x3c9ebe0a15c9bebcull, 0x431d67c49c100d4cull,
      0x4cc5d4becb3e42b6ull, 0x597f299cfc657e2aull, 0x5fcb6fab3ad6faecull, 0x6c44198c4a475817ull,
  };
  std::array<uint64_t, 80> out{};
  for (size_t i = 0; i < 80; ++i) {
    out[i] = raw[i] ^ kSha512Mask;
  }
  return out;
}

constexpr auto kMaskedSha512K = make_masked_sha512_k();

inline uint64_t rotr64(uint64_t x, unsigned int n) noexcept {
  return (x >> n) | (x << (64u - n));
}

inline uint64_t load_be64(const uint8_t *p) noexcept {
  return (static_cast<uint64_t>(p[0]) << 56u) |
      (static_cast<uint64_t>(p[1]) << 48u) |
      (static_cast<uint64_t>(p[2]) << 40u) |
      (static_cast<uint64_t>(p[3]) << 32u) |
      (static_cast<uint64_t>(p[4]) << 24u) |
      (static_cast<uint64_t>(p[5]) << 16u) |
      (static_cast<uint64_t>(p[6]) << 8u) |
      static_cast<uint64_t>(p[7]);
}

inline void store_be64(uint8_t *p, uint64_t v) noexcept {
  p[0] = static_cast<uint8_t>(v >> 56u);
  p[1] = static_cast<uint8_t>(v >> 48u);
  p[2] = static_cast<uint8_t>(v >> 40u);
  p[3] = static_cast<uint8_t>(v >> 32u);
  p[4] = static_cast<uint8_t>(v >> 24u);
  p[5] = static_cast<uint8_t>(v >> 16u);
  p[6] = static_cast<uint8_t>(v >> 8u);
  p[7] = static_cast<uint8_t>(v);
}

struct Sha512State {
  uint64_t h[8]{};
  uint8_t buf[128]{};
  size_t buf_len = 0;
  uint64_t total_lo = 0;
  uint64_t total_hi = 0;

  void init() noexcept {
    volatile uint64_t m = kSha512Mask;
    h[0] = (0x6a09e667f3bcc908ull ^ kSha512Mask) ^ m;
    h[1] = (0xbb67ae8584caa73bull ^ kSha512Mask) ^ m;
    h[2] = (0x3c6ef372fe94f82bull ^ kSha512Mask) ^ m;
    h[3] = (0xa54ff53a5f1d36f1ull ^ kSha512Mask) ^ m;
    h[4] = (0x510e527fade682d1ull ^ kSha512Mask) ^ m;
    h[5] = (0x9b05688c2b3e6c1full ^ kSha512Mask) ^ m;
    h[6] = (0x1f83d9abfb41bd6bull ^ kSha512Mask) ^ m;
    h[7] = (0x5be0cd19137e2179ull ^ kSha512Mask) ^ m;
    buf_len = 0;
    total_lo = 0;
    total_hi = 0;
  }

  void compress(const uint8_t block[128]) noexcept {
    uint64_t w[80];
    for (int i = 0; i < 16; ++i) {
      w[i] = load_be64(block + i * 8);
    }
    for (int i = 16; i < 80; ++i) {
      const uint64_t s0 = rotr64(w[i - 15], 1) ^ rotr64(w[i - 15], 8) ^ (w[i - 15] >> 7u);
      const uint64_t s1 = rotr64(w[i - 2], 19) ^ rotr64(w[i - 2], 61) ^ (w[i - 2] >> 6u);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint64_t a = h[0], b = h[1], c = h[2], d = h[3];
    uint64_t e = h[4], f = h[5], g = h[6], hh = h[7];
    volatile uint64_t m = kSha512Mask;
    for (int i = 0; i < 80; ++i) {
      const uint64_t S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
      const uint64_t ch = (e & f) ^ ((~e) & g);
      const uint64_t temp1 = hh + S1 + ch + (kMaskedSha512K[static_cast<size_t>(i)] ^ m) + w[i];
      const uint64_t S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
      const uint64_t maj = (a & b) ^ (a & c) ^ (b & c);
      const uint64_t temp2 = S0 + maj;
      hh = g;
      g = f;
      f = e;
      e = d + temp1;
      d = c;
      c = b;
      b = a;
      a = temp1 + temp2;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
    h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  void update(const uint8_t *data, size_t len) noexcept {
    if (data == nullptr || len == 0) return;
    const uint64_t bits = static_cast<uint64_t>(len) << 3u;
    total_lo += bits;
    if (total_lo < bits) total_hi += 1u;
    total_hi += static_cast<uint64_t>(len) >> 61u;

    size_t pos = 0;
    if (buf_len > 0) {
      const size_t take = (128u - buf_len) < len ? (128u - buf_len) : len;
      std::memcpy(buf + buf_len, data, take);
      buf_len += take;
      pos += take;
      if (buf_len == 128u) {
        compress(buf);
        buf_len = 0;
      }
    }
    while (pos + 128u <= len) {
      compress(data + pos);
      pos += 128u;
    }
    if (pos < len) {
      buf_len = len - pos;
      std::memcpy(buf, data + pos, buf_len);
    }
  }

  void finalize(uint8_t out[64]) noexcept {
    buf[buf_len++] = 0x80u;
    if (buf_len > 112u) {
      std::memset(buf + buf_len, 0, 128u - buf_len);
      compress(buf);
      buf_len = 0;
    }
    std::memset(buf + buf_len, 0, 112u - buf_len);
    store_be64(buf + 112, total_hi);
    store_be64(buf + 120, total_lo);
    compress(buf);
    for (int i = 0; i < 8; ++i) {
      store_be64(out + i * 8, h[i]);
    }
  }
};

// Curve25519 / Edwards25519 GF(2^255 - 19) limb arithmetic (16 x int64_t)
using gf = int64_t[16];

constexpr gf kGf0 = {0};
constexpr gf kGf1 = {1};
constexpr gf kD = {
    0x78a3, 0x1359, 0x4dca, 0x75eb, 0xd8ab, 0x4141, 0x0a4d, 0x0070,
    0xe898, 0x7779, 0x4079, 0x8cc7, 0xfe73, 0x2b6f, 0x6cee, 0x5203};
constexpr gf kD2 = {
    0xf159, 0x26b2, 0x9b94, 0xebd6, 0xb156, 0x8283, 0x149a, 0x00e0,
    0xd130, 0xeef3, 0x80f2, 0x198e, 0xfce7, 0x56df, 0xd9dc, 0x2406};
constexpr gf kX = {
    0xd51a, 0x8f25, 0x2d60, 0xc956, 0xa7b2, 0x9525, 0xc760, 0x692c,
    0xdc5c, 0xfdd6, 0xe231, 0xc0a4, 0x53fe, 0xcd6e, 0x36d3, 0x2169};
constexpr gf kY = {
    0x6658, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666,
    0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666};
constexpr gf kI = {
    0xa0b0, 0x4a0e, 0x1b27, 0xc4ee, 0xe478, 0xad2f, 0x1806, 0x2f43,
    0xd7a7, 0x3dfb, 0x0099, 0x2b4d, 0xdf0b, 0x4fc1, 0x2480, 0x2b83};

constexpr uint64_t kL[32] = {
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58,
    0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10};

inline void set25519(gf r, const gf a) noexcept {
  for (int i = 0; i < 16; ++i) r[i] = a[i];
}

inline void car25519(gf o) noexcept {
  for (int i = 0; i < 16; ++i) {
    o[i] += (1ll << 16);
    const int64_t c = o[i] >> 16;
    o[(i + 1) * (i < 15)] += c - 1 + 37 * (c - 1) * (i == 15);
    o[i] -= static_cast<int64_t>(static_cast<uint64_t>(c) << 16);
  }
}

inline void sel25519(gf p, gf q, int b) noexcept {
  const int64_t c = ~(static_cast<int64_t>(b) - 1);
  for (int i = 0; i < 16; ++i) {
    const int64_t t = c & (p[i] ^ q[i]);
    p[i] ^= t;
    q[i] ^= t;
  }
}

inline void pack25519(uint8_t o[32], const gf n) noexcept {
  gf m, t;
  set25519(t, n);
  car25519(t);
  car25519(t);
  car25519(t);
  for (int j = 0; j < 2; ++j) {
    m[0] = t[0] - 0xffed;
    for (int i = 1; i < 15; ++i) {
      m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
      m[i - 1] &= 0xffff;
    }
    m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
    const int b = static_cast<int>((m[15] >> 16) & 1);
    m[14] &= 0xffff;
    sel25519(t, m, 1 - b);
  }
  for (int i = 0; i < 16; ++i) {
    o[2 * i] = static_cast<uint8_t>(t[i] & 0xff);
    o[2 * i + 1] = static_cast<uint8_t>(t[i] >> 8);
  }
}

inline int neq25519(const gf a, const gf b) noexcept {
  uint8_t c[32], d[32];
  pack25519(c, a);
  pack25519(d, b);
  uint32_t diff = 0;
  for (int i = 0; i < 32; ++i) diff |= static_cast<uint32_t>(c[i] ^ d[i]);
  return diff != 0u ? 1 : 0;
}

inline uint8_t par25519(const gf a) noexcept {
  uint8_t d[32];
  pack25519(d, a);
  return static_cast<uint8_t>(d[0] & 1u);
}

inline void unpack25519(gf o, const uint8_t n[32]) noexcept {
  for (int i = 0; i < 16; ++i) {
    o[i] = static_cast<int64_t>(n[2 * i]) + (static_cast<int64_t>(n[2 * i + 1]) << 8);
  }
  o[15] &= 0x7fff;
}

inline void A(gf o, const gf a, const gf b) noexcept {
  for (int i = 0; i < 16; ++i) o[i] = a[i] + b[i];
}

inline void Z(gf o, const gf a, const gf b) noexcept {
  for (int i = 0; i < 16; ++i) o[i] = a[i] - b[i];
}

inline void M(gf o, const gf a, const gf b) noexcept {
  int64_t t[31]{};
  for (int i = 0; i < 16; ++i) {
    for (int j = 0; j < 16; ++j) {
      t[i + j] += a[i] * b[j];
    }
  }
  for (int i = 0; i < 15; ++i) {
    t[i] += 38 * t[i + 16];
  }
  for (int i = 0; i < 16; ++i) o[i] = t[i];
  car25519(o);
  car25519(o);
}

inline void S(gf o, const gf a) noexcept {
  M(o, a, a);
}

inline void inv25519(gf o, const gf i) noexcept {
  gf c;
  set25519(c, i);
  for (int a = 253; a >= 0; --a) {
    S(c, c);
    if (a != 2 && a != 4) M(c, c, i);
  }
  set25519(o, c);
}

inline void pow2523(gf o, const gf i) noexcept {
  gf c;
  set25519(c, i);
  for (int a = 250; a >= 0; --a) {
    S(c, c);
    if (a != 1) M(c, c, i);
  }
  set25519(o, c);
}

inline void add_pt(gf p[4], gf q[4]) noexcept {
  gf a, b, c, d, t, e, f, g, h;
  Z(a, p[1], p[0]);
  Z(t, q[1], q[0]);
  M(a, a, t);
  A(b, p[0], p[1]);
  A(t, q[0], q[1]);
  M(b, b, t);
  M(c, p[3], q[3]);
  A(t, kD, kD);
  M(c, c, t);
  M(d, p[2], q[2]);
  A(d, d, d);
  Z(e, b, a);
  Z(f, d, c);
  A(g, d, c);
  A(h, b, a);

  M(p[0], e, f);
  M(p[1], h, g);
  M(p[2], g, f);
  M(p[3], e, h);
}

inline void cswap_pt(gf p[4], gf q[4], uint8_t b) noexcept {
  for (int i = 0; i < 4; ++i) {
    sel25519(p[i], q[i], b);
  }
}

inline void pack_pt(uint8_t r[32], gf p[4]) noexcept {
  gf tx, ty, zi;
  inv25519(zi, p[2]);
  M(tx, p[0], zi);
  M(ty, p[1], zi);
  pack25519(r, ty);
  r[31] ^= static_cast<uint8_t>(par25519(tx) << 7u);
}

inline void scalarmult_pt(gf p[4], gf q[4], const uint8_t s[32]) noexcept {
  set25519(p[0], kGf0);
  set25519(p[1], kGf1);
  set25519(p[2], kGf1);
  set25519(p[3], kGf0);
  for (int i = 255; i >= 0; --i) {
    const uint8_t b = static_cast<uint8_t>((s[i / 8] >> (i & 7)) & 1u);
    cswap_pt(p, q, b);
    add_pt(q, p);
    add_pt(p, p);
    cswap_pt(p, q, b);
  }
}

inline void scalarbase_pt(gf p[4], const uint8_t s[32]) noexcept {
  gf q[4];
  set25519(q[0], kX);
  set25519(q[1], kY);
  set25519(q[2], kGf1);
  M(q[3], kX, kY);
  scalarmult_pt(p, q, s);
}

inline int unpackneg_pt(gf r[4], const uint8_t p[32]) noexcept {
  gf t, chk, num, den, den2, den4, den6;
  set25519(r[2], kGf1);
  unpack25519(r[1], p);
  S(num, r[1]);
  M(den, num, kD);
  Z(num, num, r[2]);
  A(den, r[2], den);

  S(den2, den);
  S(den4, den2);
  M(den6, den4, den2);
  M(t, den6, num);
  M(t, t, den);

  pow2523(t, t);
  M(t, t, num);
  M(t, t, den);
  M(t, t, den);
  M(r[0], t, den);

  S(chk, r[0]);
  M(chk, chk, den);
  if (neq25519(chk, num)) M(r[0], r[0], kI);

  S(chk, r[0]);
  M(chk, chk, den);
  if (neq25519(chk, num)) return -1;

  if (par25519(r[0]) == (p[31] >> 7u)) Z(r[0], kGf0, r[0]);

  M(r[3], r[0], r[1]);
  return 0;
}

inline void modL_reduce(uint8_t r[32], int64_t x[64]) noexcept {
  for (int i = 63; i >= 32; --i) {
    int64_t carry = 0;
    for (int j = i - 32; j < i - 12; ++j) {
      x[j] += carry - 16 * x[i] * static_cast<int64_t>(kL[j - (i - 32)]);
      carry = (x[j] + 128) >> 8;
      x[j] -= static_cast<int64_t>(static_cast<uint64_t>(carry) << 8);
    }
    x[i - 12] += carry;
    x[i] = 0;
  }
  int64_t carry = 0;
  for (int j = 0; j < 32; ++j) {
    x[j] += carry - (x[31] >> 4) * static_cast<int64_t>(kL[j]);
    carry = x[j] >> 8;
    x[j] &= 255;
  }
  for (int j = 0; j < 32; ++j) {
    x[j] -= carry * static_cast<int64_t>(kL[j]);
  }
  for (int i = 0; i < 32; ++i) {
    x[i + 1] += x[i] >> 8;
    r[i] = static_cast<uint8_t>(x[i] & 255);
  }
}

inline bool scalar_is_canonical(const uint8_t s[32]) noexcept {
  for (int i = 31; i >= 0; --i) {
    if (s[i] < kL[i]) return true;
    if (s[i] > kL[i]) return false;
  }
  return false;
}

} // namespace

bool godottsx_ed25519_verify_spans(
    const uint8_t sig[64],
    const GodotTSXEd25519Span *spans,
    size_t span_count,
    const uint8_t pubkey[32]) noexcept {
  if (sig == nullptr || pubkey == nullptr) {
    return false;
  }
  if (!scalar_is_canonical(sig + 32)) {
    return false;
  }
  gf p[4], q[4];
  if (unpackneg_pt(q, pubkey) != 0) {
    return false;
  }

  Sha512State st;
  st.init();
  st.update(sig, 32u);
  st.update(pubkey, 32u);
  for (size_t i = 0; i < span_count; ++i) {
    if (spans != nullptr && spans[i].data != nullptr && spans[i].len > 0u) {
      st.update(spans[i].data, spans[i].len);
    }
  }
  uint8_t h64[64];
  st.finalize(h64);

  int64_t x[64];
  for (int i = 0; i < 64; ++i) {
    x[i] = static_cast<int64_t>(h64[i]);
  }
  uint8_t h32[32];
  modL_reduce(h32, x);

  gf q_scaled[4];
  scalarbase_pt(p, sig + 32);
  scalarmult_pt(q_scaled, q, h32);
  add_pt(p, q_scaled);
  uint8_t check_r[32];
  pack_pt(check_r, p);

  uint32_t diff = 0u;
  for (int i = 0; i < 32; ++i) {
    diff |= static_cast<uint32_t>(sig[i] ^ check_r[i]);
  }
  return diff == 0u;
}

bool godottsx_ed25519_verify(
    const uint8_t sig[64],
    const uint8_t *msg,
    size_t msg_len,
    const uint8_t pubkey[32]) noexcept {
  const GodotTSXEd25519Span span{msg, msg_len};
  return godottsx_ed25519_verify_spans(sig, &span, msg_len > 0u ? 1u : 0u, pubkey);
}

} // namespace godot
