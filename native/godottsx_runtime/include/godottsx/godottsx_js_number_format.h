#pragma once

#include <charconv>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

// 先取能往返到同一 double 的最短有效数字，再按 ECMAScript 的十进制指数边界排版。
inline size_t godottsx_format_js_number(double value, char (&out)[64]) noexcept {
  if (!std::isfinite(value) || value == 0.0) {
    const char *literal = std::isnan(value) ? "NaN" : value == 0.0 ? "0" : value < 0 ? "-Infinity" : "Infinity";
    std::strcpy(out, literal);
    return std::strlen(literal);
  }
  char scientific[64]{};
  const double abs_value = std::fabs(value);
#if defined(__APPLE__) && ( \
    (defined(__IPHONE_OS_VERSION_MIN_REQUIRED) && (__IPHONE_OS_VERSION_MIN_REQUIRED < 160300)) || \
    (defined(__MAC_OS_X_VERSION_MIN_REQUIRED) && (__MAC_OS_X_VERSION_MIN_REQUIRED < 130300)))
  bool formatted = false;
  for (int precision = 0; precision <= 16; ++precision) {
    std::snprintf(scientific, sizeof(scientific), "%.*e", precision, abs_value);
    if (std::strtod(scientific, nullptr) == abs_value) {
      formatted = true;
      break;
    }
  }
  if (!formatted) {
    std::snprintf(scientific, sizeof(scientific), "%.17e", abs_value);
  }
#else
  std::to_chars(scientific, scientific + sizeof(scientific) - 1, abs_value, std::chars_format::scientific);
#endif
  const char *exponent_start = std::strchr(scientific, 'e');
  const int exponent = std::atoi(exponent_start + 1);
  char digits[24];
  int count = 0;
  for (const char *p = scientific; p < exponent_start; ++p) {
    if (*p != '.' && *p != ',') digits[count++] = *p;
  }
  while (count > 1 && digits[count - 1] == '0') --count;
  char *dst = out;
  if (value < 0.0) *dst++ = '-';
  if (exponent < -6 || exponent >= 21) {
    *dst++ = digits[0];
    if (count > 1) {
      *dst++ = '.';
      std::memcpy(dst, digits + 1, count - 1);
      dst += count - 1;
    }
    *dst++ = 'e';
    if (exponent >= 0) *dst++ = '+';
    dst = std::to_chars(dst, out + 63, exponent).ptr;
  } else if (exponent < 0) {
    *dst++ = '0';
    *dst++ = '.';
    for (int i = -1; i > exponent; --i) *dst++ = '0';
    std::memcpy(dst, digits, count);
    dst += count;
  } else {
    for (int i = 0; i < count || i <= exponent; ++i) {
      if (i == exponent + 1) *dst++ = '.';
      *dst++ = i < count ? digits[i] : '0';
    }
  }
  *dst = '\0';
  return static_cast<size_t>(dst - out);
}
