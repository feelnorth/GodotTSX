#pragma once

#include <cstddef>
#include <cstdint>

namespace godot {

// RFC 8032 Ed25519 constant-time signature verification (zero external dependencies)
bool godottsx_ed25519_verify(
    const uint8_t sig[64],
    const uint8_t *msg,
    size_t msg_len,
    const uint8_t pubkey[32]) noexcept;

// Multi-span Ed25519 verification without extra heap copies
struct GodotTSXEd25519Span {
  const uint8_t *data = nullptr;
  size_t len = 0;
};

bool godottsx_ed25519_verify_spans(
    const uint8_t sig[64],
    const GodotTSXEd25519Span *spans,
    size_t span_count,
    const uint8_t pubkey[32]) noexcept;

} // namespace godot
