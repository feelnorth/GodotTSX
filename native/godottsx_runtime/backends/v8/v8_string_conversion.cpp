#include "v8_string_conversion.h"

#if defined(GODOTTSX_WITH_V8)

#include <godot_cpp/godot.hpp>

#if GODOTTSX_ENABLE_TEST_PROBES || GODOTTSX_NATIVE_CALL_SPEED
#include "v8_typed_object_arena.h"
#endif

#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <vector>

namespace godot {

namespace v8_sc_detail {}
using namespace v8_sc_detail;
namespace v8_sc_detail {

#if GODOTTSX_NATIVE_CALL_SPEED
constexpr int GODOTTSX_STRING_INPUT_CAPACITY = 256;

bool read_short_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value,
    String &out) {
  const int length = value->Length();
  if (length > GODOTTSX_STRING_INPUT_CAPACITY) return false;
  if (length == 0) {
    out = String();
    return true;
  }
  std::array<uint16_t, GODOTTSX_STRING_INPUT_CAPACITY + 1> units;
  value->WriteV2(isolate, 0, uint32_t(length), units.data());
  // Keep BOM/embedded-NUL/invalid-surrogate behavior on the legacy decoder.
  if (units[0] == 0xFEFFU || units[0] == 0xFFFEU) return false;
  int scalar_count = 0;
  for (int index = 0; index < length; ++index) {
    const uint16_t code = units[index];
    if (code == 0) return false;
    if (code >= 0xD800U && code <= 0xDBFFU) {
      if (index + 1 >= length) return false;
      const uint16_t trail = units[index + 1];
      if (trail < 0xDC00U || trail > 0xDFFFU) return false;
      ++index;
    } else if (code >= 0xDC00U && code <= 0xDFFFU) {
      return false;
    }
    ++scalar_count;
  }
  // String::resize uses the public SDK's uninitialized character-buffer API;
  // its size includes the terminator. Publish only after filling every cell.
  // The local String is not shared, and ptrw is acquired only after resizing.
  String converted;
  if (converted.resize(int64_t(scalar_count) + 1) != OK) return false;
  char32_t *destination = converted.ptrw();
  if (destination == nullptr) return false;
  int written = 0;
  for (int index = 0; index < length; ++index) {
    const uint32_t code = units[index];
    if (code >= 0xD800U && code <= 0xDBFFU) {
      const uint32_t trail = units[++index];
      destination[written++] = static_cast<char32_t>(
          0x10000U + ((code - 0xD800U) << 10U) + (trail - 0xDC00U));
    } else {
      destination[written++] = static_cast<char32_t>(code);
    }
  }
  destination[written] = U'\0';
  out = converted;
  return true;
}

bool read_short_onebyte_v8_primitive_string_fast(
    v8::Isolate *isolate,
    v8::Local<v8::String> value,
    int length,
    String &out) {
  if (length > GODOTTSX_STRING_INPUT_CAPACITY) return false;
  if (length == 0) {
    out = String();
    return true;
  }
  std::array<uint8_t, GODOTTSX_STRING_INPUT_CAPACITY> bytes;
  value->WriteOneByteV2(isolate, 0, uint32_t(length), bytes.data());
  if (V8_UNLIKELY(std::memchr(bytes.data(), 0, static_cast<size_t>(length)) != nullptr)) {
    return false;
  }
  out.~String();
  gdextension_interface::string_new_with_latin1_chars_and_len(
      out._native_ptr(),
      reinterpret_cast<const char *>(bytes.data()),
      int64_t(length));
  return true;
}

#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
struct V8StringShapeCalibration {
  std::atomic<int> state{0}; // 0: uninit, 1: verified, -1: disabled
  int cons_rep_tag = -1;
  int seq_rep_tag = -1;
  int not_internalized_mask = 0;
};
V8StringShapeCalibration g_v8_string_shape_cal{};

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
_NO_INLINE_ void calibrate_v8_string_shape_once(v8::Isolate *isolate) noexcept {
  if (g_v8_string_shape_cal.state.load(std::memory_order_acquire) != 0 ||
      isolate == nullptr) {
    return;
  }
#if !GODOTTSX_SHIPPING
  if (const char *force_fail = std::getenv("JSB_TEST_FORCE_V8_CALIBRATION_FAIL");
      force_fail != nullptr && force_fail[0] == '1' && force_fail[1] == '\0') {
    g_v8_string_shape_cal.state.store(-1, std::memory_order_release);
    return;
  }
#endif
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  constexpr int kRepMask = 0x07;
  v8::HandleScope scope(isolate);
  v8::Local<v8::String> lit_one;
  v8::Local<v8::String> norm_one;
  v8::Local<v8::String> two_byte;
  v8::Local<v8::String> int_two;
  static const uint16_t kTwoByteSample[16] = {
      0x4e2d, 0x6587, 0x4e2d, 0x6587, 0x4e2d, 0x6587, 0x4e2d, 0x6587,
      0x4e2d, 0x6587, 0x4e2d, 0x6587, 0x4e2d, 0x6587, 0x4e2d, 0x6587};
  if (!v8::String::NewFromUtf8(isolate, "abcdefghijklmnop", v8::NewStringType::kInternalized)
           .ToLocal(&lit_one) ||
      !v8::String::NewFromUtf8(isolate, "0123456789abcdef", v8::NewStringType::kNormal)
           .ToLocal(&norm_one) ||
      !v8::String::NewFromTwoByte(isolate, kTwoByteSample, v8::NewStringType::kNormal, 16)
           .ToLocal(&two_byte) ||
      !v8::String::NewFromTwoByte(isolate, kTwoByteSample, v8::NewStringType::kInternalized, 16)
           .ToLocal(&int_two)) {
    g_v8_string_shape_cal.state.store(-1, std::memory_order_release);
    return;
  }
  v8::Local<v8::String> cons_one = v8::String::Concat(isolate, lit_one, norm_one);
  v8::Local<v8::String> cons_two = v8::String::Concat(isolate, lit_one, two_byte);
  if (cons_one.IsEmpty() || cons_two.IsEmpty()) {
    g_v8_string_shape_cal.state.store(-1, std::memory_order_release);
    return;
  }
  const A raw_lit = v8::internal::ValueHelper::ValueAsAddress(*lit_one);
  const A raw_norm = v8::internal::ValueHelper::ValueAsAddress(*norm_one);
  const A raw_two = v8::internal::ValueHelper::ValueAsAddress(*two_byte);
  const A raw_int_two = v8::internal::ValueHelper::ValueAsAddress(*int_two);
  const A raw_cons1 = v8::internal::ValueHelper::ValueAsAddress(*cons_one);
  const A raw_cons2 = v8::internal::ValueHelper::ValueAsAddress(*cons_two);
  if (!I::HasHeapObjectTag(raw_lit) || !I::HasHeapObjectTag(raw_norm) ||
      !I::HasHeapObjectTag(raw_two) || !I::HasHeapObjectTag(raw_int_two) ||
      !I::HasHeapObjectTag(raw_cons1) || !I::HasHeapObjectTag(raw_cons2)) {
    g_v8_string_shape_cal.state.store(-1, std::memory_order_release);
    return;
  }
  const int t_lit = I::GetInstanceType(raw_lit);
  const int t_norm = I::GetInstanceType(raw_norm);
  const int t_two = I::GetInstanceType(raw_two);
  const int t_int_two = I::GetInstanceType(raw_int_two);
  const int t_cons1 = I::GetInstanceType(raw_cons1);
  const int t_cons2 = I::GetInstanceType(raw_cons2);
  const int cons_tag = t_cons1 & kRepMask;
  const int seq_tag = t_lit & kRepMask;
  const int diff_one = t_norm ^ t_lit;
  const int diff_two = t_two ^ t_int_two;
  const bool not_int_ok =
      diff_one != 0 &&
      (diff_one & (diff_one - 1)) == 0 &&
      diff_one == diff_two &&
      (t_lit & diff_one) == 0 &&
      (t_int_two & diff_one) == 0 &&
      (t_norm & diff_one) != 0 &&
      (t_two & diff_one) != 0 &&
      (t_cons1 & diff_one) != 0 &&
      (t_cons2 & diff_one) != 0;
  const bool ok =
      t_lit < I::kFirstNonstringType &&
      t_norm < I::kFirstNonstringType &&
      t_two < I::kFirstNonstringType &&
      t_int_two < I::kFirstNonstringType &&
      t_cons1 < I::kFirstNonstringType &&
      t_cons2 < I::kFirstNonstringType &&
      cons_tag != 0 &&
      cons_tag == (t_cons2 & kRepMask) &&
      seq_tag == (t_norm & kRepMask) &&
      seq_tag == (t_two & kRepMask) &&
      seq_tag == (t_int_two & kRepMask) &&
      seq_tag != cons_tag &&
      (t_lit & I::kStringEncodingMask) != 0 &&
      (t_norm & I::kStringEncodingMask) != 0 &&
      (t_cons1 & I::kStringEncodingMask) != 0 &&
      (t_two & I::kStringEncodingMask) == 0 &&
      (t_int_two & I::kStringEncodingMask) == 0 &&
      (t_cons2 & I::kStringEncodingMask) == 0;
  if (ok) {
    g_v8_string_shape_cal.cons_rep_tag = cons_tag;
    g_v8_string_shape_cal.seq_rep_tag = seq_tag;
    g_v8_string_shape_cal.not_internalized_mask = not_int_ok ? diff_one : 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    if (not_int_ok) {
      g_v8_string_shape_seq_rep_tag_pub = seq_tag;
      g_v8_string_shape_not_internalized_mask_pub = diff_one;
      g_v8_string_shape_state_pub.store(1, std::memory_order_release);
    } else {
      g_v8_string_shape_state_pub.store(-1, std::memory_order_release);
    }
#endif
    g_v8_string_shape_cal.state.store(1, std::memory_order_release);
  } else {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    g_v8_string_shape_state_pub.store(-1, std::memory_order_release);
#endif
    g_v8_string_shape_cal.state.store(-1, std::memory_order_release);
  }
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif
#endif
#endif

constexpr size_t GODOTTSX_STACK_UTF16_CAPACITY = 256;
constexpr uint32_t GODOTTSX_REPLACEMENT_CHARACTER = 0xFFFDU;

struct V8StringEncodingShape {
  size_t utf16_length = 0;
  bool latin1 = true;
};

uint32_t normalized_unicode_scalar(char32_t value) {
  const uint32_t code_point = static_cast<uint32_t>(value);
  if (code_point > 0x10FFFFU ||
      (code_point >= 0xD800U && code_point <= 0xDFFFU)) {
    return GODOTTSX_REPLACEMENT_CHARACTER;
  }
  return code_point;
}

V8StringEncodingShape inspect_encoding_shape(
    const char32_t *source,
    int64_t source_length) {
  V8StringEncodingShape shape;
  for (int64_t index = 0; index < source_length; index += 1) {
    const uint32_t code_point = normalized_unicode_scalar(source[index]);
    shape.utf16_length += code_point <= 0xFFFFU ? 1U : 2U;
    shape.latin1 = shape.latin1 && code_point <= 0xFFU;
  }
  return shape;
}

void write_latin1(
    const char32_t *source,
    int64_t source_length,
    uint8_t *destination) {
  for (int64_t index = 0; index < source_length; index += 1) {
    destination[index] = static_cast<uint8_t>(source[index]);
  }
}

void write_utf16(
    const char32_t *source,
    int64_t source_length,
    uint16_t *destination) {
  size_t destination_index = 0;
  for (int64_t index = 0; index < source_length; index += 1) {
    const uint32_t code_point = normalized_unicode_scalar(source[index]);
    if (code_point <= 0xFFFFU) {
      destination[destination_index++] = static_cast<uint16_t>(code_point);
      continue;
    }
    const uint32_t supplementary = code_point - 0x10000U;
    destination[destination_index++] = static_cast<uint16_t>(
        0xD800U + (supplementary >> 10U));
    destination[destination_index++] = static_cast<uint16_t>(
        0xDC00U + (supplementary & 0x3FFU));
  }
}

} // namespace v8_sc_detail

String read_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value) {
#if GODOTTSX_NATIVE_CALL_SPEED
  auto *arena = V8TypedObjectArena::from_isolate(isolate);
  bool bypass_input_cache = false;
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  int cal_state = g_v8_string_shape_cal.state.load(std::memory_order_acquire);
  if (V8_UNLIKELY(cal_state == 0)) {
    calibrate_v8_string_shape_once(isolate);
    cal_state = g_v8_string_shape_cal.state.load(std::memory_order_acquire);
  }
  bool is_cons_string = false;
  bool is_one_byte = false;
  bool is_non_internalized = false;
  if (V8_LIKELY(cal_state == 1)) {
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*value);
    const int instance_type = v8::internal::Internals::GetInstanceType(raw);
    const int rep_tag = instance_type & 0x07;
    is_cons_string = rep_tag == g_v8_string_shape_cal.cons_rep_tag;
    is_one_byte = (instance_type & v8::internal::Internals::kStringEncodingMask) != 0;
    const int not_int_mask = g_v8_string_shape_cal.not_internalized_mask;
    is_non_internalized = not_int_mask != 0 && (instance_type & not_int_mask) != 0;
  }
  bypass_input_cache =
#if GODOTTSX_ENABLE_TEST_PROBES
      is_cons_string;
#else
      is_cons_string || is_non_internalized;
#endif
#endif
  // Check the 8-slot pointer-equality ring BEFORE calling value->Length() ONLY
  // for internalized strings (e.g. Dictionary literal keys). Dynamic cons and
  // non-internalized strings (e.g. Array / PackedStringArray mutations) bypass
  // the pointer ring completely so they never pay an 8-slot linear miss.
  if (V8_LIKELY(!bypass_input_cache)) {
    if (arena != nullptr) {
      if (const String *fast_cached = arena->find_string_input_pointer_fast(value)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
#endif
        return *fast_cached;
      }
    }
  }
  const int length = value->Length();
  const bool cacheable_length = length <= GODOTTSX_STRING_INPUT_CAPACITY;
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (bypass_input_cache && cacheable_length) {
    String converted;
    const bool decoded = is_one_byte
        ? read_short_onebyte_v8_primitive_string_fast(isolate, value, length, converted)
        : read_short_v8_primitive_string(isolate, value, converted);
    if (decoded) {
#if GODOTTSX_ENABLE_TEST_PROBES
      if (arena != nullptr) {
        if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
      }
#endif
      return converted;
    }
  }
#endif
  const int hash = cacheable_length ? value->GetIdentityHash() : 0;
  if (arena != nullptr && cacheable_length) {
    if (const String *cached = arena->find_string_input(value, hash)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
#endif
      // Copy before a later parameter can reenter and evict the cache entry.
      return *cached;
    }
  }
  String converted;
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const bool decoded_short = is_one_byte
      ? read_short_onebyte_v8_primitive_string_fast(isolate, value, length, converted)
      : read_short_v8_primitive_string(isolate, value, converted);
#else
  const bool decoded_short = read_short_v8_primitive_string(isolate, value, converted);
#endif
  if (decoded_short) {
#if GODOTTSX_ENABLE_TEST_PROBES
    if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
      if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
    }
#endif
    if (arena != nullptr) {
      std::array<uint16_t, GODOTTSX_STRING_INPUT_CAPACITY + 1> snapshot;
      value->WriteV2(isolate, 0, uint32_t(length), snapshot.data());
      v8::Local<v8::String> independent_key;
      // NewFromTwoByte copies our buffer; no sliced/cons/external parent root.
      if (v8::String::NewFromTwoByte(isolate, snapshot.data(),
              v8::NewStringType::kInternalized, length).ToLocal(&independent_key)) {
        arena->store_string_input(independent_key, hash, converted);
      }
    }
    return converted;
  }
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
    if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(false);
  }
#endif
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String() : String::utf8(*text);
}

v8::Local<v8::String> make_v8_string(
    v8::Isolate *isolate,
    const String &value) {
  const int64_t source_length = value.length();
  if (source_length <= 0) return v8::String::Empty(isolate);

  const char32_t *source = value.ptr();
  if (source_length <= static_cast<int64_t>(GODOTTSX_STACK_UTF16_CAPACITY)) {
    std::array<uint8_t, GODOTTSX_STACK_UTF16_CAPACITY> latin1_buf;
    uint32_t or_acc = 0;
    for (int64_t index = 0; index < source_length; ++index) {
      const uint32_t cp = static_cast<uint32_t>(source[index]);
      or_acc |= cp;
      latin1_buf[static_cast<size_t>(index)] = static_cast<uint8_t>(cp);
    }
    if (V8_LIKELY((or_acc & ~0xFFU) == 0U)) {
      return v8::String::NewFromOneByte(
          isolate,
          latin1_buf.data(),
          v8::NewStringType::kNormal,
          static_cast<int>(source_length)).ToLocalChecked();
    }
  }

  const V8StringEncodingShape shape = inspect_encoding_shape(
      source, source_length);
  const size_t target_length = shape.utf16_length;
  if (target_length > static_cast<size_t>(v8::String::kMaxLength) ||
      target_length > static_cast<size_t>(std::numeric_limits<int>::max())) {
    isolate->ThrowException(v8::Exception::RangeError(
        v8::String::NewFromUtf8Literal(
            isolate,
            "JSB_STRING_TOO_LONG: Godot String exceeds the V8 string limit.")));
    return v8::String::Empty(isolate);
  }

  if (shape.latin1) {
    std::array<uint8_t, GODOTTSX_STACK_UTF16_CAPACITY> stack_buffer;
    if (target_length <= stack_buffer.size()) {
      write_latin1(source, source_length, stack_buffer.data());
      return v8::String::NewFromOneByte(
          isolate,
          stack_buffer.data(),
          v8::NewStringType::kNormal,
          static_cast<int>(target_length)).ToLocalChecked();
    }
    std::vector<uint8_t> dynamic_buffer(target_length);
    write_latin1(source, source_length, dynamic_buffer.data());
    return v8::String::NewFromOneByte(
        isolate,
        dynamic_buffer.data(),
        v8::NewStringType::kNormal,
        static_cast<int>(target_length)).ToLocalChecked();
  }

  std::array<uint16_t, GODOTTSX_STACK_UTF16_CAPACITY> stack_buffer;
  if (target_length <= stack_buffer.size()) {
    write_utf16(source, source_length, stack_buffer.data());
    return v8::String::NewFromTwoByte(
        isolate,
        stack_buffer.data(),
        v8::NewStringType::kNormal,
        static_cast<int>(target_length)).ToLocalChecked();
  }

  std::vector<uint16_t> dynamic_buffer(target_length);
  write_utf16(source, source_length, dynamic_buffer.data());
  return v8::String::NewFromTwoByte(
      isolate,
      dynamic_buffer.data(),
      v8::NewStringType::kNormal,
      static_cast<int>(target_length)).ToLocalChecked();
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
std::atomic<int> g_v8_string_shape_state_pub{0};
int g_v8_string_shape_seq_rep_tag_pub = -1;
int g_v8_string_shape_not_internalized_mask_pub = 0;

bool is_v8_flat_internalized_short_string_fast(
    v8::Isolate *isolate,
    v8::Local<v8::String> value) noexcept {
  if (isolate == nullptr || value.IsEmpty()) return false;
  int cal_state = g_v8_string_shape_cal.state.load(std::memory_order_acquire);
  if (V8_UNLIKELY(cal_state == 0)) {
    calibrate_v8_string_shape_once(isolate);
    cal_state = g_v8_string_shape_cal.state.load(std::memory_order_acquire);
  }
  if (V8_UNLIKELY(cal_state != 1)) return false;
  const int not_int_mask = g_v8_string_shape_cal.not_internalized_mask;
  if (V8_UNLIKELY(not_int_mask == 0)) return false;
  const v8::internal::Address raw =
      v8::internal::ValueHelper::ValueAsAddress(*value);
  if (V8_UNLIKELY(!v8::internal::Internals::HasHeapObjectTag(raw))) return false;
  const int instance_type = v8::internal::Internals::GetInstanceType(raw);
  if (V8_UNLIKELY(instance_type >= v8::internal::Internals::kFirstNonstringType)) {
    return false;
  }
  if ((instance_type & 0x07) != g_v8_string_shape_cal.seq_rep_tag) return false;
  if ((instance_type & not_int_mask) != 0) return false;
  return value->Length() <= GODOTTSX_STRING_INPUT_CAPACITY;
}

void read_v8_primitive_string_into_fast(
    v8::Isolate *isolate,
    v8::Local<v8::String> value,
    int instance_type,
    String &out) {
  const int length = value->Length();
  if (V8_LIKELY(length <= GODOTTSX_STRING_INPUT_CAPACITY)) {
    const bool is_one_byte =
        (instance_type & v8::internal::Internals::kStringEncodingMask) != 0;
    if (is_one_byte) {
      if (V8_LIKELY(read_short_onebyte_v8_primitive_string_fast(
              isolate, value, length, out))) {
#if GODOTTSX_ENABLE_TEST_PROBES
        if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
          if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
        }
#endif
        return;
      }
    } else if (read_short_v8_primitive_string(isolate, value, out)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
        if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
      }
#endif
      return;
    }
  }
  out = read_v8_primitive_string(isolate, value);
}
#endif

#if !GODOTTSX_SHIPPING
void get_v8_string_shape_calibration_for_diagnostics(
    int &out_state,
    int &out_cons_rep_tag,
    int &out_seq_rep_tag,
    int &out_not_internalized_mask) noexcept {
#if GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  out_state = g_v8_string_shape_cal.state.load(std::memory_order_acquire);
  out_cons_rep_tag = g_v8_string_shape_cal.cons_rep_tag;
  out_seq_rep_tag = g_v8_string_shape_cal.seq_rep_tag;
  out_not_internalized_mask = g_v8_string_shape_cal.not_internalized_mask;
#else
  out_state = 0;
  out_cons_rep_tag = -1;
  out_seq_rep_tag = -1;
  out_not_internalized_mask = 0;
#endif
}
#endif

} // namespace godot

#endif
