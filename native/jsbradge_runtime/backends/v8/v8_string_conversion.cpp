#include "v8_string_conversion.h"

#if defined(JSBRADGE_WITH_V8)

#if JSBRADGE_ENABLE_TEST_PROBES
#include "v8_typed_object_arena.h"
#endif

#include <array>
#include <cstdint>
#include <limits>
#include <vector>

namespace godot {

namespace {

#if JSBRADGE_NATIVE_CALL_SPEED
constexpr int JSBRADGE_STRING_INPUT_CAPACITY = 256;

bool read_short_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value,
    String &out) {
  const int length = value->Length();
  if (length > JSBRADGE_STRING_INPUT_CAPACITY) return false;
  if (length == 0) {
    out = String();
    return true;
  }
  std::array<uint16_t, JSBRADGE_STRING_INPUT_CAPACITY + 1> units;
  std::array<char16_t, JSBRADGE_STRING_INPUT_CAPACITY + 1> characters;
  value->WriteV2(isolate, 0, uint32_t(length), units.data());
  // Keep BOM/embedded-NUL/invalid-surrogate behavior on the legacy decoder.
  if (units[0] == 0xFEFFU || units[0] == 0xFFFEU) return false;
  for (int index = 0; index < length; ++index) {
    const uint16_t code = units[index];
    if (code == 0) return false;
    characters[index] = static_cast<char16_t>(code);
    if (code >= 0xD800U && code <= 0xDBFFU) {
      if (index + 1 >= length) return false;
      const uint16_t trail = units[index + 1];
      if (trail < 0xDC00U || trail > 0xDFFFU) return false;
      characters[++index] = static_cast<char16_t>(trail);
    } else if (code >= 0xDC00U && code <= 0xDFFFU) {
      return false;
    }
  }
  characters[length] = 0;
  out = String::utf16(characters.data(), length);
  return true;
}
#endif

constexpr size_t JSBRADGE_STACK_UTF16_CAPACITY = 256;
constexpr uint32_t JSBRADGE_REPLACEMENT_CHARACTER = 0xFFFDU;

struct V8StringEncodingShape {
  size_t utf16_length = 0;
  bool latin1 = true;
};

uint32_t normalized_unicode_scalar(char32_t value) {
  const uint32_t code_point = static_cast<uint32_t>(value);
  if (code_point > 0x10FFFFU ||
      (code_point >= 0xD800U && code_point <= 0xDFFFU)) {
    return JSBRADGE_REPLACEMENT_CHARACTER;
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

} // namespace

String read_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value) {
#if JSBRADGE_NATIVE_CALL_SPEED
  String converted;
  if (read_short_v8_primitive_string(isolate, value, converted)) {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
      if (auto *registry = arena->binding_registry()) registry->note_v8_string_input(true);
    }
#endif
    return converted;
  }
#endif
#if JSBRADGE_ENABLE_TEST_PROBES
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
    std::array<uint8_t, JSBRADGE_STACK_UTF16_CAPACITY> stack_buffer;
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

  std::array<uint16_t, JSBRADGE_STACK_UTF16_CAPACITY> stack_buffer;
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

} // namespace godot

#endif
