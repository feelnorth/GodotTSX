#include "v8_runtime_internal.h"
#include "v8_fast_vector_bridge.h"
#include "v8_worker_pool.h"
#include "../../core/godottsx_bundle_crypto.h"

#include "../../core/godottsx_engine_object_host_client.h"
#include "../../core/godottsx_fast_singleton_ptrcall.h"
#include "../../core/godottsx_typed_class_id.h"
#include "../../generated/godot_typed_binding_ids.h"

#include <godot_cpp/classes/control.hpp>
#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/classes/node2d.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

#if defined(GODOTTSX_WITH_V8)
#include <libplatform/libplatform.h>
#include <v8.h>
#include <v8-fast-api-calls.h>
#include <v8-inspector.h>
#endif

#include <charconv>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <limits>
#include <mutex>
#include <new>
#include <unordered_map>

namespace godot {

#if defined(GODOTTSX_WITH_V8)

struct V8Runtime::ExportedInstances {
  struct Hash {
    size_t operator()(const String &handle) const { return handle.hash(); }
    size_t operator()(const StringName &field) const { return field.hash(); }
  };
  std::unordered_map<String, v8::Global<v8::Object>, Hash> objects;
  std::unordered_map<StringName, v8::Global<v8::String>, Hash> field_names;
};

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
// Preserve the old JSON input shape. Unsupported values use the original codec.
v8::MaybeLocal<v8::Value> make_script_instance_data(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    bool for_literal,
    size_t depth,
    size_t &visited) {
  if (depth > GODOTTSX_VARIANT_INPUT_MAX_DEPTH || ++visited > GODOTTSX_VARIANT_INPUT_MAX_NODES) return {};
  switch (value.get_type()) {
    case Variant::NIL:
      return v8::Null(isolate);
    case Variant::BOOL:
      return v8::Boolean::New(isolate, bool(value));
    case Variant::INT:
      return v8::Number::New(isolate, static_cast<double>(int64_t(value)));
    case Variant::FLOAT: {
      const double number = double(value);
      if (!std::isfinite(number)) return {};
      if (number == 0.0) return v8::Number::New(isolate, 0.0);
      // Godot's default stringify rounds finite reals to decimal before V8 parses them.
      const int precision = std::max(1, 14 - int(std::floor(std::log10(std::abs(number)))));
      const CharString text = String::num(number, precision).utf8();
      const char *end = text.get_data() + text.length();
      double rounded = 0.0;
#if defined(_MSC_VER)
      const auto parsed = std::from_chars(text.get_data(), end, rounded);
      if (parsed.ec != std::errc{} || parsed.ptr != end) return {};
#else
      char *parsed_end = nullptr;
      rounded = std::strtod(text.get_data(), &parsed_end);
      if (!std::isfinite(rounded) || parsed_end != end) return {};
#endif
      return v8::Number::New(isolate, rounded);
    }
    case Variant::STRING:
    case Variant::STRING_NAME:
      return make_v8_string(isolate, String(value));
    case Variant::ARRAY: {
      const Array array = value;
      if (size_t(array.size()) > GODOTTSX_VARIANT_INPUT_MAX_NODES - visited) return {};
      auto output = v8::Array::New(isolate, int(array.size()));
      for (int64_t index = 0; index < array.size(); ++index) {
        v8::Local<v8::Value> item;
        if (!make_script_instance_data(isolate, context, array[index], for_literal,
                depth + 1, visited).ToLocal(&item) ||
            !output->CreateDataProperty(context, uint32_t(index), item).FromMaybe(false)) return {};
      }
      return output;
    }
    case Variant::DICTIONARY: {
      const Dictionary dictionary = value;
      const Array keys = dictionary.keys();
      if (size_t(keys.size()) > GODOTTSX_VARIANT_INPUT_MAX_NODES - visited) return {};
      std::vector<std::pair<String, Variant>> properties;
      properties.reserve(size_t(keys.size()));
      for (int64_t index = 0; index < keys.size(); ++index) {
        const Variant key = keys[index];
        if (key.get_type() != Variant::STRING && key.get_type() != Variant::STRING_NAME) return {};
        String name(key);
        if (for_literal && name == "__proto__") return {};
        properties.emplace_back(std::move(name), key);
      }
      std::sort(properties.begin(), properties.end(), [](const auto &left, const auto &right) {
        return left.first < right.first;
      });
      auto output = v8::Object::New(isolate);
      for (size_t index = 0; index < properties.size(); ++index) {
        const auto &[name, key] = properties[index];
        if (index > 0 && properties[index - 1].first == name) return {};
        v8::Local<v8::Value> item;
        if (!make_script_instance_data(isolate, context, dictionary[key], for_literal,
                depth + 1, visited).ToLocal(&item) ||
            !output->CreateDataProperty(context, make_v8_string(isolate, name), item).FromMaybe(false)) return {};
      }
      return output;
    }
    default:
      return {};
  }
}

// Only inspect own data properties. Falling back must not run a getter or toJSON twice.
bool read_script_instance_result_string(
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    String &out) {
  if (!value->IsString() || !value.As<v8::String>()->ContainsOnlyOneByte()) return false;
  const v8::String::Utf8Value text(isolate, value);
  // The original Godot JSON reader reports and replaces embedded NUL instead of truncating.
  if (*text == nullptr || std::memchr(*text, '\0', size_t(text.length())) != nullptr) return false;
  out = String(*text);
  return true;
}

bool is_plain_script_instance_dictionary(
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> object_prototype,
    v8::Local<v8::String> to_json) {
  if (!value->IsObject() || value->IsArray() || value->IsProxy() || value->IsFunction() ||
      value->IsNumberObject() || value->IsStringObject() || value->IsBooleanObject() ||
      value->IsBigIntObject()) return false;
  const auto object = value.As<v8::Object>();
  return !object->IsApiWrapper() && object->InternalFieldCount() == 0 &&
      !object->HasNamedLookupInterceptor() && !object->HasIndexedLookupInterceptor() &&
      object->GetPrototype()->StrictEquals(object_prototype) &&
      !object->HasOwnProperty(context, to_json).FromMaybe(true);
}

#if GODOTTSX_RUNTIME_VARIANT_V8
void v8_mutator_hook_callback(const v8::FunctionCallbackInfo<v8::Value> &info) {
  auto *hook = static_cast<V8ContextGuardState::MutatorHook *>(
      info.Data().As<v8::External>()->Value());
  if (hook == nullptr || hook->owner == nullptr || hook->original.IsEmpty()) {
    return;
  }
  hook->owner->bump_epoch();
  v8::Isolate *iso = info.GetIsolate();
  v8::Local<v8::Context> ctx = iso->GetCurrentContext();
  const int argc = info.Length();
  v8::Local<v8::Value> stack_argv[4];
  std::vector<v8::Local<v8::Value>> heap_argv;
  v8::Local<v8::Value> *argv = stack_argv;
  if (argc > 4) {
    heap_argv.resize(size_t(argc));
    argv = heap_argv.data();
  }
  for (int i = 0; i < argc; ++i) {
    argv[i] = info[i];
  }
  v8::Local<v8::Value> res;
  if (hook->original.Get(iso)->Call(ctx, info.This(), argc, argv).ToLocal(&res)) {
    info.GetReturnValue().Set(res);
  }
}

bool read_script_instance_receipt(
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> prototype,
    v8::Local<v8::String> to_json,
    V8Runtime::ScriptInstanceReceipt &receipt) {
  if (!is_plain_script_instance_dictionary(context, value, prototype, to_json)) return false;
  const auto object = value.As<v8::Object>();
  const auto filter = static_cast<v8::PropertyFilter>(v8::ONLY_ENUMERABLE | v8::SKIP_SYMBOLS);
  v8::Local<v8::Array> keys;
  if (!object->GetOwnPropertyNames(context, filter, v8::KeyConversionMode::kConvertToString).ToLocal(&keys)) return false;
  const uint32_t count = keys->Length();
  if (count != 4 && count != 5) return false;

  auto *isolate = context->GetIsolate();
  const v8::Local<v8::String> fields[] = {
      v8::String::NewFromUtf8Literal(isolate, "ok"),
      v8::String::NewFromUtf8Literal(isolate, "registrationMode"),
      v8::String::NewFromUtf8Literal(isolate, "existed"),
      v8::String::NewFromUtf8Literal(isolate, "status"),
      v8::String::NewFromUtf8Literal(isolate, "handle"),
  };
  const bool unregistering = count == 5;
  v8::Local<v8::Value> values[5];
  for (uint32_t index = 0; index < count; ++index) {
    const uint32_t field = !unregistering && index >= 2 ? index + 1 : index;
    v8::Local<v8::Value> key;
    if (!keys->Get(context, index).ToLocal(&key) || !key->StrictEquals(fields[field]) ||
        !own_lifecycle_data(context, object, fields[field]).ToLocal(&values[field])) return false;
  }

  if (!values[0]->IsTrue() || !values[1]->StrictEquals(
          v8::String::NewFromUtf8Literal(isolate, "behaviour-host"))) return false;
  using Status = V8Runtime::ScriptInstanceReceipt::Status;
  Status status;
  if (!unregistering && values[3]->StrictEquals(v8::String::NewFromUtf8Literal(isolate, "registered"))) {
    status = Status::Registered;
  } else if (unregistering && values[2]->IsTrue() &&
      values[3]->StrictEquals(v8::String::NewFromUtf8Literal(isolate, "destroyed"))) {
    status = Status::Destroyed;
  } else if (unregistering && values[2]->IsFalse() &&
      values[3]->StrictEquals(v8::String::NewFromUtf8Literal(isolate, "missing_instance"))) {
    status = Status::Missing;
  } else {
    return false;
  }
  if (!read_script_instance_result_string(isolate, values[4], receipt.handle)) return false;
  receipt.status = status;
  return true;
}
#endif

bool read_script_instance_result(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> object_prototype,
    v8::Local<v8::String> to_json,
    v8::Local<v8::String> value_key,
    size_t depth,
    size_t &visited,
    Variant &out) {
  if (depth > GODOTTSX_VARIANT_INPUT_MAX_DEPTH || ++visited > GODOTTSX_VARIANT_INPUT_MAX_NODES) return false;
  if (value->IsNull()) {
    out = Variant();
  } else if (value->IsBoolean()) {
    out = value->IsTrue();
  } else if (value->IsInt32()) {
    // Godot JSON parses numbers into a floating Variant, including integral text.
    out = double(value.As<v8::Int32>()->Value());
  } else if (value->IsString()) {
    String string;
    if (!read_script_instance_result_string(isolate, value, string)) return false;
    out = string;
  } else {
    if (!is_plain_script_instance_dictionary(context, value, object_prototype, to_json)) return false;
    const auto object = value.As<v8::Object>();
    v8::Local<v8::Array> keys;
    const auto filter = static_cast<v8::PropertyFilter>(v8::ONLY_ENUMERABLE | v8::SKIP_SYMBOLS);
    if (!object->GetOwnPropertyNames(context, filter, v8::KeyConversionMode::kConvertToString).ToLocal(&keys) ||
        keys->Length() > GODOTTSX_VARIANT_INPUT_MAX_NODES - visited) return false;
    Dictionary dictionary;
    for (uint32_t index = 0; index < keys->Length(); ++index) {
      v8::Local<v8::Value> key;
      v8::Local<v8::Value> descriptor;
      v8::Local<v8::Value> item;
      String name;
      Variant converted;
      if (!keys->Get(context, index).ToLocal(&key) ||
          !read_script_instance_result_string(isolate, key, name) ||
          !object->GetOwnPropertyDescriptor(context, key.As<v8::String>()).ToLocal(&descriptor) ||
          !descriptor->IsObject() ||
          !descriptor.As<v8::Object>()->HasOwnProperty(context, value_key).FromMaybe(false) ||
          !descriptor.As<v8::Object>()->Get(context, value_key).ToLocal(&item) ||
          !read_script_instance_result(isolate, context, item, object_prototype, to_json,
              value_key, depth + 1, visited, converted)) return false;
      dictionary[name] = converted;
    }
    out = dictionary;
  }
  return true;
}
#endif

namespace {

std::mutex g_v8_platform_mutex;
std::unique_ptr<v8::Platform> g_v8_platform;
uint64_t g_v8_active_isolate_count = 0;
bool g_v8_platform_initialized = false;
bool g_v8_platform_shutdown = false;

bool is_ascii_whitespace(char ch) {
  return ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\f';
}

bool is_utf8_encoding_label(const std::string &raw) {
  size_t begin = 0;
  size_t end = raw.size();
  while (begin < end && is_ascii_whitespace(raw[begin])) begin += 1;
  while (end > begin && is_ascii_whitespace(raw[end - 1])) end -= 1;
  std::string normalized;
  normalized.reserve(end - begin);
  for (size_t i = begin; i < end; i += 1) {
    char c = raw[i];
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + ('a' - 'A'));
    normalized.push_back(c);
  }
  return normalized == "utf-8" ||
         normalized == "utf8" ||
         normalized == "unicode-1-1-utf-8" ||
         normalized == "unicode11utf8" ||
         normalized == "unicode20utf8" ||
         normalized == "x-unicode20utf8";
}

bool is_valid_utf8_bytes(const uint8_t *data, size_t len) {
  size_t i = 0;
  while (i < len) {
    const uint8_t b0 = data[i];
    if (b0 <= 0x7F) {
      i += 1;
      continue;
    }
    if (b0 >= 0xC2 && b0 <= 0xDF) {
      if (i + 1 >= len) return false;
      const uint8_t b1 = data[i + 1];
      if ((b1 & 0xC0) != 0x80) return false;
      i += 2;
      continue;
    }
    if (b0 == 0xE0) {
      if (i + 2 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      if (b1 < 0xA0 || b1 > 0xBF || (b2 & 0xC0) != 0x80) return false;
      i += 3;
      continue;
    }
    if ((b0 >= 0xE1 && b0 <= 0xEC) || b0 == 0xEE || b0 == 0xEF) {
      if (i + 2 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      if ((b1 & 0xC0) != 0x80 || (b2 & 0xC0) != 0x80) return false;
      i += 3;
      continue;
    }
    if (b0 == 0xED) {
      if (i + 2 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      if (b1 < 0x80 || b1 > 0x9F || (b2 & 0xC0) != 0x80) return false;
      i += 3;
      continue;
    }
    if (b0 == 0xF0) {
      if (i + 3 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      const uint8_t b3 = data[i + 3];
      if (b1 < 0x90 || b1 > 0xBF || (b2 & 0xC0) != 0x80 || (b3 & 0xC0) != 0x80) return false;
      i += 4;
      continue;
    }
    if (b0 >= 0xF1 && b0 <= 0xF3) {
      if (i + 3 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      const uint8_t b3 = data[i + 3];
      if ((b1 & 0xC0) != 0x80 || (b2 & 0xC0) != 0x80 || (b3 & 0xC0) != 0x80) return false;
      i += 4;
      continue;
    }
    if (b0 == 0xF4) {
      if (i + 3 >= len) return false;
      const uint8_t b1 = data[i + 1];
      const uint8_t b2 = data[i + 2];
      const uint8_t b3 = data[i + 3];
      if (b1 < 0x80 || b1 > 0x8F || (b2 & 0xC0) != 0x80 || (b3 & 0xC0) != 0x80) return false;
      i += 4;
      continue;
    }
    return false;
  }
  return true;
}

void throw_v8_type_error(v8::Isolate *isolate, const char *message) {
  isolate->ThrowException(
      v8::Exception::TypeError(
          v8::String::NewFromUtf8(isolate, message, v8::NewStringType::kNormal).ToLocalChecked()));
}

void throw_v8_range_error(v8::Isolate *isolate, const char *message) {
  isolate->ThrowException(
      v8::Exception::RangeError(
          v8::String::NewFromUtf8(isolate, message, v8::NewStringType::kNormal).ToLocalChecked()));
}

void v8_text_encoder_ctor(const v8::FunctionCallbackInfo<v8::Value> &info) {
  v8::Isolate *isolate = info.GetIsolate();
  if (!info.IsConstructCall()) {
    throw_v8_type_error(isolate, "Failed to construct 'TextEncoder': Please use the 'new' operator.");
    return;
  }
  info.GetReturnValue().Set(info.This());
}

void v8_text_encoder_encoding_getter(const v8::FunctionCallbackInfo<v8::Value> &info) {
  info.GetReturnValue().Set(v8::String::NewFromUtf8Literal(info.GetIsolate(), "utf-8"));
}

void v8_text_encoder_encode(const v8::FunctionCallbackInfo<v8::Value> &info) {
  v8::Isolate *isolate = info.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (info.Length() < 1 || info[0]->IsUndefined()) {
    v8::Local<v8::ArrayBuffer> empty_ab = v8::ArrayBuffer::New(isolate, 0);
    info.GetReturnValue().Set(v8::Uint8Array::New(empty_ab, 0, 0));
    return;
  }
  v8::Local<v8::String> input_str;
  if (!info[0]->ToString(context).ToLocal(&input_str)) {
    return;
  }
  const size_t capacity = input_str->Utf8LengthV2(isolate);
  if (capacity == 0) {
    v8::Local<v8::ArrayBuffer> empty_ab = v8::ArrayBuffer::New(isolate, 0);
    info.GetReturnValue().Set(v8::Uint8Array::New(empty_ab, 0, 0));
    return;
  }
  v8::Local<v8::ArrayBuffer> ab = v8::ArrayBuffer::New(isolate, capacity);
  void *raw_ptr = ab->Data();
  const size_t written = raw_ptr != nullptr
      ? input_str->WriteUtf8V2(
            isolate,
            static_cast<char *>(raw_ptr),
            capacity,
            v8::String::WriteFlags::kReplaceInvalidUtf8)
      : 0;
  info.GetReturnValue().Set(v8::Uint8Array::New(ab, 0, written));
}

void v8_text_encoder_encode_into(const v8::FunctionCallbackInfo<v8::Value> &info) {
  v8::Isolate *isolate = info.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (info.Length() < 2 || !info[1]->IsUint8Array()) {
    throw_v8_type_error(isolate, "Failed to execute 'encodeInto' on 'TextEncoder': parameter 2 is not of type 'Uint8Array'.");
    return;
  }
  v8::Local<v8::String> input_str = v8::String::Empty(isolate);
  if (!info[0]->IsUndefined()) {
    if (!info[0]->ToString(context).ToLocal(&input_str)) {
      return;
    }
  }
  v8::Local<v8::Uint8Array> dest = info[1].As<v8::Uint8Array>();
  v8::Local<v8::ArrayBuffer> ab = dest->Buffer();
  size_t written = 0;
  size_t read = 0;
  if (!ab->WasDetached()) {
    const size_t byte_offset = dest->ByteOffset();
    const size_t byte_len = dest->ByteLength();
    const size_t ab_len = ab->ByteLength();
    void *base_ptr = ab->Data();
    if (base_ptr != nullptr && byte_len > 0 && byte_offset <= ab_len && byte_len <= ab_len - byte_offset) {
      written = input_str->WriteUtf8V2(
          isolate,
          static_cast<char *>(base_ptr) + byte_offset,
          byte_len,
          v8::String::WriteFlags::kReplaceInvalidUtf8,
          &read);
    }
  }
  v8::Local<v8::Object> result = v8::Object::New(isolate);
  (void)result->CreateDataProperty(
      context,
      v8::String::NewFromUtf8Literal(isolate, "read"),
      v8::Number::New(isolate, static_cast<double>(read)));
  (void)result->CreateDataProperty(
      context,
      v8::String::NewFromUtf8Literal(isolate, "written"),
      v8::Number::New(isolate, static_cast<double>(written)));
  info.GetReturnValue().Set(result);
}

constexpr int kTextDecoderFlagFatal = 1 << 0;
constexpr int kTextDecoderFlagIgnoreBom = 1 << 1;

bool read_text_decoder_flags(v8::Local<v8::Value> receiver, int &out_flags) {
  if (!receiver->IsObject()) return false;
  v8::Local<v8::Object> obj = receiver.As<v8::Object>();
  if (obj->InternalFieldCount() < 1) return false;
  v8::Local<v8::Value> slot = obj->GetInternalField(0).As<v8::Value>();
  if (!slot->IsInt32()) return false;
  out_flags = slot.As<v8::Int32>()->Value();
  return true;
}

void v8_text_decoder_ctor(const v8::FunctionCallbackInfo<v8::Value> &info) {
  v8::Isolate *isolate = info.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (!info.IsConstructCall()) {
    throw_v8_type_error(isolate, "Failed to construct 'TextDecoder': Please use the 'new' operator.");
    return;
  }
  if (info.Length() >= 1 && !info[0]->IsUndefined()) {
    v8::Local<v8::String> label_str;
    if (!info[0]->ToString(context).ToLocal(&label_str)) {
      return;
    }
    const size_t label_len = label_str->Utf8LengthV2(isolate);
    std::string label(label_len, '\0');
    if (label_len > 0) {
      label_str->WriteUtf8V2(
          isolate,
          label.data(),
          label_len,
          v8::String::WriteFlags::kReplaceInvalidUtf8);
    }
    if (!is_utf8_encoding_label(label)) {
      throw_v8_range_error(isolate, "Failed to construct 'TextDecoder': The encoding label provided is not supported.");
      return;
    }
  }
  int flags = 0;
  if (info.Length() >= 2 && !info[1]->IsUndefined() && !info[1]->IsNull()) {
    if (!info[1]->IsObject()) {
      throw_v8_type_error(isolate, "Failed to construct 'TextDecoder': The provided value is not of type 'TextDecoderOptions'.");
      return;
    }
    v8::Local<v8::Object> opts = info[1].As<v8::Object>();
    v8::Local<v8::Value> fatal_val;
    if (!opts->Get(context, v8::String::NewFromUtf8Literal(isolate, "fatal")).ToLocal(&fatal_val)) {
      return;
    }
    if (fatal_val->BooleanValue(isolate)) flags |= kTextDecoderFlagFatal;
    v8::Local<v8::Value> bom_val;
    if (!opts->Get(context, v8::String::NewFromUtf8Literal(isolate, "ignoreBOM")).ToLocal(&bom_val)) {
      return;
    }
    if (bom_val->BooleanValue(isolate)) flags |= kTextDecoderFlagIgnoreBom;
  }
  info.This()->SetInternalField(0, v8::Int32::New(isolate, flags));
  info.GetReturnValue().Set(info.This());
}

void v8_text_decoder_encoding_getter(const v8::FunctionCallbackInfo<v8::Value> &info) {
  int flags = 0;
  if (!read_text_decoder_flags(info.This(), flags)) {
    throw_v8_type_error(info.GetIsolate(), "Illegal invocation");
    return;
  }
  (void)flags;
  info.GetReturnValue().Set(v8::String::NewFromUtf8Literal(info.GetIsolate(), "utf-8"));
}

void v8_text_decoder_fatal_getter(const v8::FunctionCallbackInfo<v8::Value> &info) {
  int flags = 0;
  if (!read_text_decoder_flags(info.This(), flags)) {
    throw_v8_type_error(info.GetIsolate(), "Illegal invocation");
    return;
  }
  info.GetReturnValue().Set((flags & kTextDecoderFlagFatal) != 0);
}

void v8_text_decoder_ignore_bom_getter(const v8::FunctionCallbackInfo<v8::Value> &info) {
  int flags = 0;
  if (!read_text_decoder_flags(info.This(), flags)) {
    throw_v8_type_error(info.GetIsolate(), "Illegal invocation");
    return;
  }
  info.GetReturnValue().Set((flags & kTextDecoderFlagIgnoreBom) != 0);
}

void v8_text_decoder_decode(const v8::FunctionCallbackInfo<v8::Value> &info) {
  v8::Isolate *isolate = info.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  int flags = 0;
  if (!read_text_decoder_flags(info.This(), flags)) {
    throw_v8_type_error(isolate, "Illegal invocation");
    return;
  }
  if (info.Length() >= 2 && !info[1]->IsUndefined() && !info[1]->IsNull()) {
    if (!info[1]->IsObject()) {
      throw_v8_type_error(isolate, "Failed to execute 'decode' on 'TextDecoder': parameter 2 is not of type 'TextDecodeOptions'.");
      return;
    }
    v8::Local<v8::Value> stream_val;
    if (!info[1].As<v8::Object>()
             ->Get(context, v8::String::NewFromUtf8Literal(isolate, "stream"))
             .ToLocal(&stream_val)) {
      return;
    }
  }
  if (info.Length() < 1 || info[0]->IsUndefined() || info[0]->IsNull()) {
    info.GetReturnValue().Set(v8::String::Empty(isolate));
    return;
  }

  std::array<uint8_t, 64> inline_storage{};
  const uint8_t *ptr = nullptr;
  size_t len = 0;
  if (info[0]->IsArrayBufferView()) {
    v8::Local<v8::ArrayBufferView> view = info[0].As<v8::ArrayBufferView>();
    v8::MemorySpan<uint8_t> span =
        view->GetContents(v8::MemorySpan<uint8_t>(inline_storage.data(), inline_storage.size()));
    ptr = span.data();
    len = span.size();
  } else if (info[0]->IsArrayBuffer()) {
    v8::Local<v8::ArrayBuffer> ab = info[0].As<v8::ArrayBuffer>();
    if (!ab->WasDetached()) {
      ptr = static_cast<const uint8_t *>(ab->Data());
      len = ab->ByteLength();
    }
  } else if (info[0]->IsSharedArrayBuffer()) {
    v8::Local<v8::SharedArrayBuffer> sab = info[0].As<v8::SharedArrayBuffer>();
    ptr = static_cast<const uint8_t *>(sab->Data());
    len = sab->ByteLength();
  } else {
    throw_v8_type_error(isolate, "Failed to execute 'decode' on 'TextDecoder': The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
    return;
  }

  if (ptr == nullptr || len == 0) {
    info.GetReturnValue().Set(v8::String::Empty(isolate));
    return;
  }
  if (len > size_t(std::numeric_limits<int>::max())) {
    throw_v8_range_error(isolate, "Failed to execute 'decode' on 'TextDecoder': Input exceeds maximum supported length.");
    return;
  }
  const bool fatal = (flags & kTextDecoderFlagFatal) != 0;
  const bool ignore_bom = (flags & kTextDecoderFlagIgnoreBom) != 0;
  if (fatal && !is_valid_utf8_bytes(ptr, len)) {
    throw_v8_type_error(isolate, "Failed to execute 'decode' on 'TextDecoder': The encoded data was not valid for encoding utf-8.");
    return;
  }
  if (!ignore_bom && len >= 3 && ptr[0] == 0xEF && ptr[1] == 0xBB && ptr[2] == 0xBF) {
    ptr += 3;
    len -= 3;
  }
  if (len == 0) {
    info.GetReturnValue().Set(v8::String::Empty(isolate));
    return;
  }
  v8::Local<v8::String> decoded;
  if (v8::String::NewFromUtf8(
          isolate,
          reinterpret_cast<const char *>(ptr),
          v8::NewStringType::kNormal,
          static_cast<int>(len))
          .ToLocal(&decoded)) {
    info.GetReturnValue().Set(decoded);
  }
}

void install_v8_utf8_text_codec(v8::Isolate *isolate, v8::Local<v8::Context> context) {
  if (isolate == nullptr || context.IsEmpty()) return;
  v8::Local<v8::Object> global = context->Global();

  auto install_if_missing = [&](const char *name, v8::Local<v8::Function> ctor) {
    v8::Local<v8::String> key =
        v8::String::NewFromUtf8(isolate, name, v8::NewStringType::kInternalized).ToLocalChecked();
    bool has_own = false;
    if (global->HasOwnProperty(context, key).To(&has_own) && has_own) {
      return;
    }
    (void)global->DefineOwnProperty(context, key, ctor, v8::DontEnum);
  };

  {
    v8::Local<v8::FunctionTemplate> encoder_tpl = v8::FunctionTemplate::New(isolate, v8_text_encoder_ctor);
    encoder_tpl->SetClassName(v8::String::NewFromUtf8Literal(isolate, "TextEncoder"));
    v8::Local<v8::ObjectTemplate> proto_tpl = encoder_tpl->PrototypeTemplate();
    proto_tpl->SetAccessorProperty(
        v8::String::NewFromUtf8Literal(isolate, "encoding"),
        v8::FunctionTemplate::New(isolate, v8_text_encoder_encoding_getter),
        v8::Local<v8::FunctionTemplate>(),
        static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontEnum));
    proto_tpl->Set(
        v8::String::NewFromUtf8Literal(isolate, "encode"),
        v8::FunctionTemplate::New(isolate, v8_text_encoder_encode),
        v8::DontEnum);
    proto_tpl->Set(
        v8::String::NewFromUtf8Literal(isolate, "encodeInto"),
        v8::FunctionTemplate::New(isolate, v8_text_encoder_encode_into),
        v8::DontEnum);
    v8::Local<v8::Function> encoder_ctor;
    if (encoder_tpl->GetFunction(context).ToLocal(&encoder_ctor)) {
      install_if_missing("TextEncoder", encoder_ctor);
    }
  }

  {
    v8::Local<v8::FunctionTemplate> decoder_tpl = v8::FunctionTemplate::New(isolate, v8_text_decoder_ctor);
    decoder_tpl->SetClassName(v8::String::NewFromUtf8Literal(isolate, "TextDecoder"));
    decoder_tpl->InstanceTemplate()->SetInternalFieldCount(1);
    v8::Local<v8::ObjectTemplate> proto_tpl = decoder_tpl->PrototypeTemplate();
    auto define_ro_getter = [&](const char *prop_name, v8::FunctionCallback getter) {
      proto_tpl->SetAccessorProperty(
          v8::String::NewFromUtf8(isolate, prop_name, v8::NewStringType::kInternalized).ToLocalChecked(),
          v8::FunctionTemplate::New(isolate, getter),
          v8::Local<v8::FunctionTemplate>(),
          static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontEnum));
    };
    define_ro_getter("encoding", v8_text_decoder_encoding_getter);
    define_ro_getter("fatal", v8_text_decoder_fatal_getter);
    define_ro_getter("ignoreBOM", v8_text_decoder_ignore_bom_getter);
    proto_tpl->Set(
        v8::String::NewFromUtf8Literal(isolate, "decode"),
        v8::FunctionTemplate::New(isolate, v8_text_decoder_decode),
        v8::DontEnum);
    v8::Local<v8::Function> decoder_ctor;
    if (decoder_tpl->GetFunction(context).ToLocal(&decoder_ctor)) {
      install_if_missing("TextDecoder", decoder_ctor);
    }
  }
}

#if GODOTTSX_ENABLE_TEST_PROBES
struct V8GcProbeState {
  uint64_t prologue_count = 0;
  uint64_t epilogue_count = 0;
  uint64_t scavenge_count = 0;
  uint64_t minor_mark_sweep_count = 0;
  uint64_t mark_sweep_compact_count = 0;
  uint64_t incremental_marking_count = 0;
  uint64_t process_weak_callbacks_count = 0;
  uint64_t total_pause_ns = 0;
  uint64_t max_pause_ns = 0;
  int64_t active_started_ns = 0;
  uint64_t last_heap_before_bytes = 0;
  uint64_t last_heap_after_bytes = 0;
  uint64_t max_used_heap_bytes = 0;
};

int64_t v8_gc_probe_now_ns() {
  return std::chrono::duration_cast<std::chrono::nanoseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
}

void v8_gc_probe_note_type(V8GcProbeState *state, v8::GCType type) {
  if ((type & v8::kGCTypeScavenge) != 0) state->scavenge_count += 1;
  if ((type & v8::kGCTypeMinorMarkSweep) != 0) {
    state->minor_mark_sweep_count += 1;
  }
  if ((type & v8::kGCTypeMarkSweepCompact) != 0) {
    state->mark_sweep_compact_count += 1;
  }
  if ((type & v8::kGCTypeIncrementalMarking) != 0) {
    state->incremental_marking_count += 1;
  }
  if ((type & v8::kGCTypeProcessWeakCallbacks) != 0) {
    state->process_weak_callbacks_count += 1;
  }
}

uint64_t v8_gc_probe_used_heap(v8::Isolate *isolate) {
  v8::HeapStatistics statistics;
  isolate->GetHeapStatistics(&statistics);
  return uint64_t(statistics.used_heap_size());
}

void v8_gc_probe_prologue(
    v8::Isolate *isolate,
    v8::GCType type,
    v8::GCCallbackFlags,
    void *data) {
  V8GcProbeState *state = static_cast<V8GcProbeState *>(data);
  if (state == nullptr) return;
  state->prologue_count += 1;
  v8_gc_probe_note_type(state, type);
  state->last_heap_before_bytes = v8_gc_probe_used_heap(isolate);
  if (state->last_heap_before_bytes > state->max_used_heap_bytes) {
    state->max_used_heap_bytes = state->last_heap_before_bytes;
  }
  state->active_started_ns = v8_gc_probe_now_ns();
}

void v8_gc_probe_epilogue(
    v8::Isolate *isolate,
    v8::GCType,
    v8::GCCallbackFlags,
    void *data) {
  V8GcProbeState *state = static_cast<V8GcProbeState *>(data);
  if (state == nullptr) return;
  state->epilogue_count += 1;
  const int64_t finished_ns = v8_gc_probe_now_ns();
  if (state->active_started_ns > 0 && finished_ns >= state->active_started_ns) {
    const uint64_t elapsed_ns = uint64_t(finished_ns - state->active_started_ns);
    state->total_pause_ns += elapsed_ns;
    if (elapsed_ns > state->max_pause_ns) state->max_pause_ns = elapsed_ns;
  }
  state->active_started_ns = 0;
  state->last_heap_after_bytes = v8_gc_probe_used_heap(isolate);
  if (state->last_heap_after_bytes > state->max_used_heap_bytes) {
    state->max_used_heap_bytes = state->last_heap_after_bytes;
  }
}

Dictionary v8_gc_probe_snapshot(const V8GcProbeState *state) {
  Dictionary result;
  result["available"] = state != nullptr;
  if (state == nullptr) return result;
  result["prologueCount"] = int64_t(state->prologue_count);
  result["epilogueCount"] = int64_t(state->epilogue_count);
  result["scavengeCount"] = int64_t(state->scavenge_count);
  result["minorMarkSweepCount"] = int64_t(state->minor_mark_sweep_count);
  result["markSweepCompactCount"] = int64_t(state->mark_sweep_compact_count);
  result["incrementalMarkingCount"] = int64_t(state->incremental_marking_count);
  result["processWeakCallbacksCount"] =
      int64_t(state->process_weak_callbacks_count);
  result["totalPauseNs"] = int64_t(state->total_pause_ns);
  result["maxPauseNs"] = int64_t(state->max_pause_ns);
  result["lastHeapBeforeBytes"] = int64_t(state->last_heap_before_bytes);
  result["lastHeapAfterBytes"] = int64_t(state->last_heap_after_bytes);
  result["maxUsedHeapBytes"] = int64_t(state->max_used_heap_bytes);
  return result;
}
#endif

void v8_memory_cache_gc_epilogue(
    v8::Isolate *,
    v8::GCType,
    v8::GCCallbackFlags,
    void *data) {
  if (data != nullptr) {
    *static_cast<bool *>(data) = true;
  }
}

void v8_native_trace(const char *message) {
#if GODOTTSX_SHIPPING
  (void)message;
#else
  const char *enabled = std::getenv("GODOTTSX_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[godottsx-v8-trace] %s\n", message);
  std::fflush(stderr);
#endif
}

int default_v8_max_old_space_mb() {
  return 4096;
}

int configured_v8_max_old_space_mb() {
#if GODOTTSX_SHIPPING
  return default_v8_max_old_space_mb();
#else
  const char *raw = std::getenv("GODOTTSX_V8_MAX_OLD_SPACE_MB");
  if (raw == nullptr || raw[0] == '\0') {
    return default_v8_max_old_space_mb();
  }
  const int parsed = std::atoi(raw);
  if (parsed < 256) {
    return default_v8_max_old_space_mb();
  }
  if (parsed > 8192) {
    return 8192;
  }
  return parsed;
#endif
}

bool is_v8_bytecode_startup_mode() noexcept {
#if GODOTTSX_SHIPPING
  return true;
#else
  const char *bc_env = std::getenv("GODOTTSX_V8_BYTECODE_MODE");
  return bc_env != nullptr && (std::strcmp(bc_env, "1") == 0 || std::strcmp(bc_env, "true") == 0);
#endif
}

std::string make_v8_startup_flags() {
  const bool bytecode_mode = is_v8_bytecode_startup_mode();
  const int max_old_mb = bytecode_mode ? default_v8_max_old_space_mb() : configured_v8_max_old_space_mb();
  const char *bytecode_suffix = bytecode_mode ? " --no-lazy --no-flush-bytecode" : "";
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  return std::string(
             "--stack_size=856 --min_semi_space_size=16 --max_semi_space_size=24 "
             "--invocation_count_for_feedback_allocation=2 "
             "--invocation_count_for_maglev=4 "
             "--invocation_count_for_turbofan=80 "
             "--maglev_inline_api_calls --turbo_fast_api_calls --max_old_space_size=") +
      std::to_string(max_old_mb) + bytecode_suffix;
#else
  return std::string("--stack_size=856 --max_old_space_size=") + std::to_string(max_old_mb) + bytecode_suffix;
#endif
}

Dictionary v8_platform_lifecycle_status(bool ok, const char *error_code = "") {
  Dictionary status;
  status["ok"] = ok;
  status["activeIsolateCount"] = int64_t(g_v8_active_isolate_count);
  status["lifecycle"] = g_v8_platform_shutdown ? "shutdown" : "running";
  status["platformInitialized"] = g_v8_platform_initialized;
  if (error_code[0] != '\0') {
    status["errorCode"] = error_code;
  }
  return status;
}

// Callers must hold g_v8_platform_mutex so initialization, isolate creation,
// and shutdown cannot observe a partially transitioned platform.
bool ensure_v8_platform_initialized() {
  if (g_v8_platform_shutdown) {
    return false;
  }
  if (g_v8_platform_initialized && g_v8_platform != nullptr) {
    return true;
  }
  bool platform_initialized = false;
  bool v8_initialized = false;
  try {
    v8_native_trace("platform:flags-before");
    const std::string flags = make_v8_startup_flags();
    v8::V8::SetFlagsFromString(flags.c_str(), static_cast<int>(flags.size()));
    v8_native_trace("platform:new-default-before");
    g_v8_platform = v8::platform::NewDefaultPlatform();
    if (g_v8_platform == nullptr) {
      return false;
    }
    v8_native_trace("platform:initialize-platform-before");
    v8::V8::InitializePlatform(g_v8_platform.get());
    platform_initialized = true;
    v8_native_trace("platform:initialize-v8-before");
    if (!v8::V8::Initialize()) {
      v8::V8::DisposePlatform();
      g_v8_platform.reset();
      return false;
    }
    v8_initialized = true;
    g_v8_platform_initialized = true;
    {
      using CompileUnbound4Fn = v8::MaybeLocal<v8::UnboundScript> (*)(
          v8::Isolate *,
          v8::ScriptCompiler::Source *,
          v8::ScriptCompiler::CompileOptions,
          v8::ScriptCompiler::NoCacheReason);
      const CompileUnbound4Fn fn_compile_unbound = &v8::ScriptCompiler::CompileUnboundScript;
      godottsx_register_prologue_watch(reinterpret_cast<const void *>(fn_compile_unbound));
    }
    v8_native_trace("platform:initialized");
    return true;
  } catch (...) {
    if (v8_initialized) {
      v8::V8::Dispose();
    }
    if (platform_initialized) {
      v8::V8::DisposePlatform();
    }
    g_v8_platform.reset();
    g_v8_platform_initialized = false;
    return false;
  }
}

} // namespace

bool v8_acquire_worker_isolate_slot() noexcept {
  std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
  if (g_v8_platform_shutdown || !ensure_v8_platform_initialized()) {
    return false;
  }
  g_v8_active_isolate_count += 1; v8_sync_live_isolate_count(g_v8_active_isolate_count);
  return true;
}

void v8_release_worker_isolate_slot() noexcept {
  std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
  if (g_v8_active_isolate_count > 0) {
    g_v8_active_isolate_count -= 1; v8_sync_live_isolate_count(g_v8_active_isolate_count);
  }
}

void v8_install_utf8_text_codec_for_isolate(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  install_v8_utf8_text_codec(isolate, context);
}

#endif // defined(GODOTTSX_WITH_V8)

void V8Runtime::configure_worker_pool_dev_bundle(
    const Dictionary &module_sources, const Dictionary &parsed_manifest, bool hot_update_only) {
  configure_v8_worker_pool_dev_bundle(this, module_sources, parsed_manifest, hot_update_only);
}

void V8Runtime::configure_worker_pool_protected_bundle(
    const String &archive_path, const Dictionary &parsed_manifest) {
  configure_v8_worker_pool_protected_bundle(this, archive_path, parsed_manifest);
}

#if defined(GODOTTSX_WITH_V8)
static thread_local V8Runtime *g_persistent_entered_v8_runtime = nullptr;
#endif

bool V8Runtime::can_use_persistent_owner_context_fast() const noexcept {
#if defined(GODOTTSX_WITH_V8)
  return persistent_context_entered &&
      active_v8_entry_depth == 0u &&
      isolate != nullptr && context != nullptr &&
      (typed_object_arena == nullptr ||
       (typed_object_arena->is_owner_thread() &&
#if GODOTTSX_NATIVE_CALL_SPEED
        !typed_object_arena->js_turn_journal_active_fast() &&
#endif
        !typed_object_arena->has_active_external_v8_entry_fast())) &&
      v8::Isolate::GetCurrent() == static_cast<v8::Isolate *>(isolate);
#else
  return false;
#endif
}

void V8Runtime::enter_persistent_owner_context() noexcept {
#if defined(GODOTTSX_WITH_V8)
  if (persistent_isolate_entered || isolate == nullptr || context == nullptr ||
      g_persistent_entered_v8_runtime != nullptr || v8::Isolate::GetCurrent() != nullptr) {
    return;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8_isolate->Enter();
  persistent_isolate_entered = true;
  static std::atomic<uint32_t> g_next_persistent_scope_epoch{1u};
  uint32_t epoch = g_next_persistent_scope_epoch.fetch_add(1u, std::memory_order_relaxed);
  if (epoch == 0u) epoch = g_next_persistent_scope_epoch.fetch_add(1u, std::memory_order_relaxed);
  auto *pscope = new (std::nothrow) V8PersistentOwnerScopeState(
      v8_isolate, static_cast<v8::Global<v8::Context> *>(context), epoch);
  if (pscope != nullptr && !pscope->local_context.IsEmpty()) {
    pscope->enter_and_publish(v8_isolate, &active_v8_entry_depth);
    persistent_owner_scope_state = pscope;
    persistent_context_entered = true;
    g_persistent_entered_v8_runtime = this;
  } else {
    delete pscope;
    v8_isolate->Exit();
    persistent_isolate_entered = false;
  }
#endif
}

void V8Runtime::exit_persistent_owner_context() noexcept {
#if defined(GODOTTSX_WITH_V8)
  if (!persistent_isolate_entered) return;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  auto *pscope = static_cast<V8PersistentOwnerScopeState *>(persistent_owner_scope_state);
  persistent_owner_scope_state = nullptr;
  if (v8_isolate != nullptr && v8::Isolate::GetCurrent() == v8_isolate) {
    if (persistent_context_entered) {
      if (pscope != nullptr) {
        pscope->exit_and_unpublish();
      } else if (context != nullptr) {
        v8::HandleScope hs(v8_isolate);
        v8::Local<v8::Context> lctx = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
        if (!lctx.IsEmpty()) lctx->Exit();
      }
      persistent_context_entered = false;
    }
    delete pscope;
    v8_isolate->Exit();
  } else {
    if (v8_isolate != nullptr && pscope != nullptr) {
      v8::Isolate::Scope tmp_iso(v8_isolate);
      if (persistent_context_entered) pscope->exit_and_unpublish();
      delete pscope;
    } else {
      delete pscope;
    }
    persistent_context_entered = false;
  }
  persistent_isolate_entered = false;
  if (g_persistent_entered_v8_runtime == this) g_persistent_entered_v8_runtime = nullptr;
#endif
}

bool V8Runtime::drain_worker_completions() {
  return drain_v8_worker_pool_completions(this);
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
void V8Runtime::flush_hookless_after_worker_turn() {
#if defined(GODOTTSX_WITH_V8)
  if (isolate != nullptr && context != nullptr) {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    if (v8::Isolate::GetCurrent() == v8_isolate && v8_isolate->InContext()) {
      v8::HandleScope hs(v8_isolate);
      flush_pending_hookless_state_in_scope(
          v8_isolate,
          v8_isolate->GetCurrentContext(),
          static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch),
          static_cast<V8ContextGuardState *>(context_guard_state),
          true);
    }
  }
#endif
}
#endif

V8Runtime::V8Runtime() = default;

V8Runtime::~V8Runtime() {
  dispose();
}

Dictionary shutdown_v8_runtime_platform() {
#if defined(GODOTTSX_WITH_V8)
  std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
  if (g_v8_active_isolate_count != 0) {
    v8_native_trace("platform:shutdown-blocked-active-isolates");
    return v8_platform_lifecycle_status(false, "v8_platform_active_isolates");
  }
  if (g_v8_platform_shutdown) {
    return v8_platform_lifecycle_status(true);
  }
  g_v8_platform_shutdown = true;
  if (g_v8_platform_initialized && g_v8_platform != nullptr) {
    v8_native_trace("platform:dispose-v8-before");
    v8::V8::Dispose();
    v8_native_trace("platform:dispose-platform-before");
    v8::V8::DisposePlatform();
    g_v8_platform.reset();
    g_v8_platform_initialized = false;
  }
  v8_native_trace("platform:disposed");
  return v8_platform_lifecycle_status(true);
#else
  Dictionary status;
  status["ok"] = true;
  status["activeIsolateCount"] = int64_t(0);
  status["lifecycle"] = "shutdown";
  status["platformInitialized"] = false;
  status["dependencyStatus"] = "missing";
  return status;
#endif
}

bool V8Runtime::initialize() {
#if defined(GODOTTSX_WITH_V8)
  v8_native_trace("initialize:begin");
  if (isolate != nullptr && context != nullptr) {
    v8_native_trace("initialize:already-ready");
    return true;
  }
  {
    std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
    if (isolate != nullptr && context != nullptr) {
      v8_native_trace("initialize:already-ready");
      return true;
    }
    if (g_v8_platform_shutdown) {
      last_error = make_error("v8_platform_shutdown", "V8 platform shutdown is terminal for this module lifecycle.");
      return false;
    }
    if (!ensure_v8_platform_initialized()) {
      last_error = make_error("v8_platform_initialize_failed", "V8 platform cannot be initialized.");
      return false;
    }
    v8_native_trace("initialize:platform-ready");
    platform = g_v8_platform.get();
    try {
      allocator = v8::ArrayBuffer::Allocator::NewDefaultAllocator();
      if (allocator == nullptr) {
        platform = nullptr;
        last_error = make_error("v8_allocator_create_failed", "V8 array buffer allocator cannot be created.");
        return false;
      }
      v8::Isolate::CreateParams create_params;
      create_params.array_buffer_allocator = static_cast<v8::ArrayBuffer::Allocator *>(allocator);
      // Preconditions for V8 13.6 direct embedder-slot write/clear: no custom
      // CppHeap and legacy 2-slot WrapperDescriptor indices remain disabled (-1).
      create_params.cpp_heap = nullptr;
      create_params.embedder_wrapper_type_index = -1;
      create_params.embedder_wrapper_object_index = -1;
      if (create_params.cpp_heap != nullptr || create_params.embedder_wrapper_type_index != -1 || create_params.embedder_wrapper_object_index != -1) {
        delete static_cast<v8::ArrayBuffer::Allocator *>(allocator); allocator = nullptr; platform = nullptr;
        last_error = make_error("v8_isolate_params_invalid", "V8 isolate wrapper/cpp_heap preconditions failed.");
        return false;
      }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
      create_params.constraints.set_initial_young_generation_size_in_bytes(32ULL * 1024ULL * 1024ULL);
      create_params.constraints.set_max_young_generation_size_in_bytes(48ULL * 1024ULL * 1024ULL);
      create_params.constraints.set_max_old_generation_size_in_bytes(
          static_cast<size_t>(configured_v8_max_old_space_mb()) * 1024ULL * 1024ULL);
#endif
      v8_native_trace("initialize:isolate-new-before");
      isolate = v8::Isolate::New(create_params);
      v8_native_trace("initialize:isolate-new-after");
      if (isolate == nullptr) {
        delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
        allocator = nullptr;
        platform = nullptr;
        last_error = make_error("v8_isolate_create_failed", "V8 isolate cannot be created.");
        return false;
      }
      if (static_cast<v8::Isolate *>(isolate)->GetMicrotasksPolicy() != v8::MicrotasksPolicy::kAuto) {
        static_cast<v8::Isolate *>(isolate)->Dispose();
        isolate = nullptr;
        delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
        allocator = nullptr;
        platform = nullptr;
        last_error = make_error("v8_microtasks_policy_invalid", "V8 isolate microtasks policy must remain kAuto.");
        return false;
      }
      // 仅本isolate保留有界原始异常栈；错误结果无需执行用户stack getter。
      static_cast<v8::Isolate *>(isolate)->SetCaptureStackTraceForUncaughtExceptions(
          true, 16, v8::StackTrace::kDetailed);
#if GODOTTSX_ENABLE_TEST_PROBES
      gc_probe_state = new (std::nothrow) V8GcProbeState();
      if (gc_probe_state == nullptr) {
        static_cast<v8::Isolate *>(isolate)->Dispose();
        isolate = nullptr;
        delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
        allocator = nullptr;
        platform = nullptr;
        last_error = make_error(
            "v8_gc_probe_create_failed",
            "V8 test-probe GC state cannot be allocated.");
        return false;
      }
      static_cast<v8::Isolate *>(isolate)->AddGCPrologueCallback(
          v8_gc_probe_prologue,
          gc_probe_state);
      static_cast<v8::Isolate *>(isolate)->AddGCEpilogueCallback(
          v8_gc_probe_epilogue,
          gc_probe_state);
#endif
      memory_sample_dirty = true;
      static_cast<v8::Isolate *>(isolate)->AddGCEpilogueCallback(
          v8_memory_cache_gc_epilogue,
          &memory_sample_dirty);
      memory_gc_epilogue_installed = true;
    } catch (...) {
      if (allocator != nullptr) {
        delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
      }
      allocator = nullptr;
      platform = nullptr;
      last_error = make_error("v8_isolate_create_failed", "V8 isolate cannot be created.");
      return false;
    }
    g_v8_active_isolate_count += 1; v8_sync_live_isolate_count(g_v8_active_isolate_count);
    isolate_counted = true;
  }
  bool context_created = false;
  try {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    {
      v8::Isolate::Scope isolate_scope(v8_isolate);
      v8::HandleScope handle_scope(v8_isolate);
      v8_native_trace("initialize:context-new-before");
      v8::Local<v8::Context> local_context = v8::Context::New(v8_isolate);
      if (!local_context.IsEmpty()) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
        v8::Context::Scope context_scope(local_context);
        v8::Local<v8::Function> wake_timers;
        JSB_SCOPED_OBF_STR(wake_sym, "__godottsxNativeWakeSessionTimers", 0x42b3c407u);
        const bool wake_installed = v8::Function::New(local_context,
            [](const v8::FunctionCallbackInfo<v8::Value> &args) {
              auto *runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
              int64_t due_ms = 0;
              if (args.Length() > 0 && args[0]->IsNumber()) {
                const double raw = args[0].As<v8::Number>()->Value();
                if (std::isfinite(raw) && raw > 0.0 && raw < double(INT64_MAX / 2)) {
                  due_ms = int64_t(std::floor(raw));
                }
              }
              const bool was_pending = runtime->session_timers_pending;
              if (!was_pending || due_ms < runtime->next_session_timer_due_ms) {
                runtime->next_session_timer_due_ms = due_ms;
                runtime->safe_not_due_until_tsc = 0;
              }
              runtime->session_timers_pending = true;
              if (!was_pending && runtime->session_timer_wake_cb != nullptr) {
                runtime->session_timer_wake_cb(runtime->session_timer_wake_ctx);
              }
            }, v8::External::New(v8_isolate, this)).ToLocal(&wake_timers) &&
            local_context->Global()->DefineOwnProperty(local_context,
                v8::String::NewFromUtf8(v8_isolate, wake_sym.c_str()).ToLocalChecked(),
                wake_timers, static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum))
                .FromMaybe(false);

        bool guard_installed = false;
        if (wake_installed) {
          auto guard = std::make_unique<V8ContextGuardState>();
          guard->epoch_backing = v8::ArrayBuffer::NewBackingStore(v8_isolate, 40);
          if (guard->epoch_backing && guard->epoch_backing->Data() != nullptr) {
            guard->epoch_words = static_cast<uint32_t *>(guard->epoch_backing->Data());
            std::memset(guard->epoch_words, 0, 40);
            guard->delta_word = reinterpret_cast<double *>(
                reinterpret_cast<uint8_t *>(guard->epoch_words) + 32);
            guard->epoch_words[0] = 1;
            v8::Local<v8::ArrayBuffer> ab = v8::ArrayBuffer::New(v8_isolate, guard->epoch_backing);
            v8::Local<v8::Uint32Array> u32 = v8::Uint32Array::New(ab, 0, 8);
            v8::Local<v8::Float64Array> f64 = v8::Float64Array::New(ab, 32, 1);
            guard->epoch_array.Reset(v8_isolate, u32);
            guard->delta_array.Reset(v8_isolate, f64);
            v8::Local<v8::String> pump_key;
            JSB_SCOPED_OBF_STR(pump_sym, "__godottsxNativePumpTimers", 0x42b3c406u);
            if (v8::String::NewFromUtf8(v8_isolate, pump_sym.c_str(), v8::NewStringType::kInternalized).ToLocal(&pump_key)) {
              guard->key_pump_timers.Reset(v8_isolate, pump_key);
            }

            auto make_wrapped_fn = [&](v8::Local<v8::Function> orig_fn, v8::Local<v8::String> fn_name, int length, v8::Local<v8::Function> &out_fn) -> bool {
              auto hook = std::make_unique<V8ContextGuardState::MutatorHook>();
              hook->owner = guard.get();
              hook->original.Reset(v8_isolate, orig_fn);
              v8::Local<v8::FunctionTemplate> tmpl = v8::FunctionTemplate::New(
                  v8_isolate,
                  v8_mutator_hook_callback,
                  v8::External::New(v8_isolate, hook.get()),
                  v8::Local<v8::Signature>(),
                  length,
                  v8::ConstructorBehavior::kThrow);
              if (!tmpl->GetFunction(local_context).ToLocal(&out_fn)) return false;
              out_fn->SetName(fn_name);
              guard->hooks.push_back(std::move(hook));
              return true;
            };

            auto hook_method = [&](v8::Local<v8::Object> holder, const char *prop_name, int length) -> bool {
              v8::Local<v8::String> key;
              if (!v8::String::NewFromUtf8(v8_isolate, prop_name, v8::NewStringType::kInternalized).ToLocal(&key)) return false;
              v8::Local<v8::Value> orig_val;
              if (!holder->Get(local_context, key).ToLocal(&orig_val) || !orig_val->IsFunction()) return true;
              v8::Local<v8::Function> wrapped;
              if (!make_wrapped_fn(orig_val.As<v8::Function>(), key, length, wrapped)) return false;
              return holder->DefineOwnProperty(local_context, key, wrapped, v8::DontEnum).FromMaybe(false);
            };

            const auto global_obj = local_context->Global();
            v8::Local<v8::Value> obj_ctor_val, reflect_val;
            bool hooks_ok = global_obj->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "Object")).ToLocal(&obj_ctor_val) &&
                obj_ctor_val->IsObject() &&
                global_obj->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "Reflect")).ToLocal(&reflect_val) &&
                reflect_val->IsObject();
            if (hooks_ok) {
              const auto obj_ctor = obj_ctor_val.As<v8::Object>();
              const auto reflect_obj = reflect_val.As<v8::Object>();
              v8::Local<v8::Value> obj_proto_val;
              hooks_ok = obj_ctor->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "prototype")).ToLocal(&obj_proto_val) &&
                  obj_proto_val->IsObject();
              if (hooks_ok) {
                const auto obj_proto = obj_proto_val.As<v8::Object>();
                const auto proto_key = v8::String::NewFromUtf8Literal(v8_isolate, "__proto__");
                v8::Local<v8::Value> proto_desc_val;
                if (obj_proto->GetOwnPropertyDescriptor(local_context, proto_key).ToLocal(&proto_desc_val) &&
                    proto_desc_val->IsObject()) {
                  const auto proto_desc = proto_desc_val.As<v8::Object>();
                  v8::Local<v8::Value> proto_get, proto_set;
                  if (proto_desc->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "get")).ToLocal(&proto_get) &&
                      proto_desc->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "set")).ToLocal(&proto_set) &&
                      proto_get->IsFunction() && proto_set->IsFunction()) {
                    v8::Local<v8::Function> wrapped_proto_set;
                    hooks_ok = make_wrapped_fn(
                        proto_set.As<v8::Function>(),
                        v8::String::NewFromUtf8Literal(v8_isolate, "set __proto__"),
                        1,
                        wrapped_proto_set);
                    if (hooks_ok) {
                      obj_proto->SetAccessorProperty(
                          proto_key,
                          proto_get.As<v8::Function>(),
                          wrapped_proto_set,
                          v8::DontEnum);
                    }
                  }
                }
                hooks_ok = hooks_ok &&
                    hook_method(obj_ctor, "defineProperty", 3) &&
                    hook_method(obj_ctor, "defineProperties", 2) &&
                    hook_method(obj_ctor, "setPrototypeOf", 2) &&
                    hook_method(obj_ctor, "freeze", 1) &&
                    hook_method(obj_ctor, "seal", 1) &&
                    hook_method(obj_ctor, "preventExtensions", 1) &&
                    hook_method(reflect_obj, "defineProperty", 3) &&
                    hook_method(reflect_obj, "setPrototypeOf", 2) &&
                    hook_method(reflect_obj, "preventExtensions", 1) &&
                    hook_method(obj_proto, "__defineGetter__", 2) &&
                    hook_method(obj_proto, "__defineSetter__", 2);
              }
            }
            if (hooks_ok) {
              context_guard_state = guard.release();
              guard_installed = true;
            }
          }
        }
        if (wake_installed && guard_installed)
#endif
        {
          context = new v8::Global<v8::Context>(v8_isolate, local_context);
          context_created = true;
        }
      }
    }
  } catch (...) {
  }
  if (!context_created) {
    dispose();
    last_error = make_error("v8_context_create_failed", "V8 context cannot be created.");
    return false;
  }
  try {
    {
      auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
      v8::Isolate::Scope isolate_scope(v8_isolate);
      v8::HandleScope handle_scope(v8_isolate);
      v8::Local<v8::Context> local_context =
          static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
      v8::Context::Scope context_scope(local_context);
      install_v8_utf8_text_codec(v8_isolate, local_context);
      (void)ensure_v8_worker_and_parallel_aot_installed(this, v8_isolate, local_context);
    }
    v8_native_trace("initialize:console-capture-before");
    inject_console_capture();
  } catch (...) {
    dispose();
    last_error = make_error("v8_runtime_initialize_failed", "V8 runtime setup cannot be completed.");
    return false;
  }
  enter_persistent_owner_context();
  v8_native_trace("initialize:end");
  return true;
#else
  last_error = make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.");
  return false;
#endif
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
bool godottsx_public_begin_transient_ref_return();
void godottsx_public_end_transient_ref_return();
void godottsx_public_begin_transient_ref_adopt_drop(GodotTSXEngineObjectV1 object);
void godottsx_public_end_transient_ref_adopt_drop();
#endif

bool V8Runtime::install_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr) {
    last_error = make_error(
        "v8_typed_binding_install_input_invalid",
        "V8 typed binding installation requires a live isolate, context, and registry.");
    return false;
  }
  const GodotTSXEngineObjectHostClientSnapshot object_host =
      godottsx_engine_object_host_client_snapshot();
  if (!object_host.available) {
    last_error = make_error(
        "v8_engine_object_host_unavailable",
        "The Engine Object Host interface is required before V8 typed bindings can start.");
    return false;
  }
  if (!object_host.abi_valid) {
    last_error = make_error(
        "v8_engine_object_host_abi_invalid",
        "The Engine Object Host ABI, capabilities, version, or build fingerprint does not match this Runtime.");
    return false;
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  if (native_variant_wrapper_state == nullptr) {
    native_variant_wrapper_state = create_v8_native_variant_wrapper_state(
        v8_isolate,
        registry);
    if (native_variant_wrapper_state == nullptr) {
      last_error = make_error(
          "v8_native_variant_wrapper_state_create_failed",
          "V8 native Variant wrapper state could not be created.");
      return false;
    }
  }
  if (typed_object_arena == nullptr) {
    typed_object_arena = create_v8_typed_object_arena(v8_isolate, registry);
    if (typed_object_arena == nullptr) {
      last_error = make_error(
          "v8_typed_object_arena_create_failed",
          "V8 typed object arena could not be created.");
      return false;
    }
  }
  if (!install_v8_native_container_factory(
          native_variant_wrapper_state,
          v8_isolate,
          local_context)) {
    const bool rollback_ok =
        teardown_v8_typed_object_arena(typed_object_arena);
    last_error = make_error(
        rollback_ok
            ? String("v8_native_container_factory_install_failed")
            : String("v8_native_container_factory_install_rollback_failed"),
        rollback_ok
            ? String("V8 native container factory installation failed before typed registration.")
            : String("V8 native container factory installation failed and the fresh typed arena could not roll back."));
    return false;
  }
  String registration_diagnostic;
  if (!register_typed_godot_bindings(
          isolate,
          &local_context,
          registry,
          native_variant_wrapper_state,
          typed_object_arena,
          &registration_diagnostic)) {
    last_error = make_error(
        "typed_binding_registration_failed",
        registration_diagnostic.is_empty()
            ? String("Typed binding registration failed without a diagnostic.")
            : registration_diagnostic);
    return false;
  }
  typed_binding_registry = registry;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  {
    delete static_cast<v8::Global<v8::Symbol> *>(fast_singleton_decline_symbol);
    fast_singleton_decline_symbol = nullptr;
#if GODOTTSX_SHIPPING
    v8::Local<v8::Symbol> decline_sym = v8::Symbol::New(v8_isolate);
#else
    v8::Local<v8::Symbol> decline_sym = v8::Symbol::New(
        v8_isolate,
        v8::String::NewFromUtf8Literal(v8_isolate, "godottsx.fastSingletonDecline"));
#endif
    fast_singleton_decline_symbol = new v8::Global<v8::Symbol>(v8_isolate, decline_sym);

    const auto fast_cb = [](const v8::FunctionCallbackInfo<v8::Value> &args) {
      v8::Isolate *iso = args.GetIsolate();
      auto *rt = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
      auto *decline_global = static_cast<v8::Global<v8::Symbol> *>(rt->fast_singleton_decline_symbol);
      const auto decline = [&]() {
        if (decline_global != nullptr && !decline_global->IsEmpty()) {
          args.GetReturnValue().Set(decline_global->Get(iso));
        }
      };
      GodotTSXTypedBindingRegistry *reg = rt->typed_binding_registry;
      V8TypedObjectArena *arena = rt->typed_object_arena;
      const int argc = args.Length();
      if (reg == nullptr || arena == nullptr || !arena->is_owner_thread() ||
          argc < 2 || argc > 6 || !args[0]->IsUint32() || !args[1]->IsUint32()) {
        decline();
        return;
      }
      const uint32_t class_id = args[0].As<v8::Uint32>()->Value();
      const uint32_t method_id = args[1].As<v8::Uint32>()->Value();
      if (class_id == 0 || method_id == 0) {
        if (class_id == 0 && method_id == 0x7ffffffeu) {
          args.GetReturnValue().Set(0);
          return;
        }
        decline();
        return;
      }
      struct TlFastSingletonPlanSlot {
        GodotTSXTypedBindingRegistry *reg = nullptr;
        uint32_t arena_runtime_id = 0;
        uint32_t class_id = 0;
        uint32_t method_id = 0;
        bool resolved = false;
        GodotTSXFastSingletonPlan plan{};
      };
      thread_local std::array<TlFastSingletonPlanSlot, 16> tl_singleton_plans{};
      const uint32_t cur_arena_rid = arena->runtime_id();
      auto &plan_slot = tl_singleton_plans[((class_id * 2654435761u) ^ method_id) & 15u];
      if (plan_slot.reg != reg || plan_slot.arena_runtime_id != cur_arena_rid ||
          plan_slot.class_id != class_id || plan_slot.method_id != method_id) {
        plan_slot.reg = reg;
        plan_slot.arena_runtime_id = cur_arena_rid;
        plan_slot.class_id = class_id;
        plan_slot.method_id = method_id;
        plan_slot.resolved = godottsx_resolve_fast_singleton_ptrcall_plan(
            reg, class_id, method_id, plan_slot.plan);
      }
      const GodotTSXFastSingletonPlan &fast_plan = plan_slot.plan;
      const int call_args = argc - 2;
      if (plan_slot.resolved &&
          call_args >= int(fast_plan.min_arg_count) &&
          call_args <= int(fast_plan.max_arg_count)) {
        const auto decode_i64 = [](v8::Local<v8::Value> v, int64_t &out) -> bool {
          if (v->IsInt32()) {
            out = v.As<v8::Int32>()->Value();
            return true;
          }
          if (v->IsNumber()) {
            const double d = v.As<v8::Number>()->Value();
            if (std::isfinite(d) && std::trunc(d) == d && std::abs(d) <= 9007199254740991.0) {
              out = static_cast<int64_t>(d);
              return true;
            }
          }
          return false;
        };
        const auto decode_f64 = [](v8::Local<v8::Value> v, double &out) -> bool {
          if (v->IsNumber()) {
            const double d = v.As<v8::Number>()->Value();
            if (std::isfinite(d)) {
              out = d;
              return true;
            }
          }
          return false;
        };
        const auto set_i64_return = [&](int64_t iv) {
          if (iv >= INT32_MIN && iv <= INT32_MAX) {
            args.GetReturnValue().Set(static_cast<int32_t>(iv));
            return;
          }
          v8::HandleScope hs(iso);
          const GodotTSXTypedReturnValue rv{
            GodotTSXTypedReturnKind::INT,
            GodotTSXTypedValueCodec::encode_int(iv),
            Variant()
          };
          v8::Local<v8::Value> wrapped;
          if (godot_typed_return_to_v8_value(iso, iso->GetCurrentContext(), reg, rv).ToLocal(&wrapped)) {
            args.GetReturnValue().Set(wrapped);
          }
        };
        struct ScopedTransientRefGuard {
          bool active = false;
          ScopedTransientRefGuard() noexcept
              : active(godottsx_public_begin_transient_ref_return()) {}
          void finish() noexcept {
            if (active) {
              active = false;
              godottsx_public_end_transient_ref_return();
            }
          }
          ~ScopedTransientRefGuard() {
            finish();
          }
        };
        const auto set_ref_obj_return = [&](GDExtensionObjectPtr ret_owner, ScopedTransientRefGuard &transient_ref_guard) {
          if (ret_owner == nullptr) {
            transient_ref_guard.finish();
            args.GetReturnValue().SetNull();
            return;
          }
          auto *disp = static_cast<RegisteredLifecycleDispatch *>(rt->registered_lifecycle_dispatch);
          const uint32_t cur_arena_rt_id = arena->runtime_id();
          if (disp != nullptr) {
            for (const auto &m : disp->ref_return_mru) {
              if (m.ret_owner == ret_owner && m.ret_obj != nullptr && m.record != nullptr &&
                  m.arena_runtime_id == cur_arena_rt_id &&
                  m.record->opaque.arena == arena &&
                  m.record->opaque.runtime_id == cur_arena_rt_id &&
                  m.record->opaque.generation == m.generation &&
                  m.record->active && !m.record->finalization_complete &&
                  !m.record->native_destroyed.load(std::memory_order_acquire) &&
                  !m.record->js_object.IsEmpty()) {
                {
                  {
                    Ref<RefCounted> adopted_ref = Ref<RefCounted>::_gde_internal_constructor(
                        static_cast<RefCounted *>(m.ret_obj));
                    args.GetReturnValue().SetNonEmpty(m.record->js_object);
                    godottsx_public_begin_transient_ref_adopt_drop(ret_owner);
                  }
                  godottsx_public_end_transient_ref_adopt_drop();
                }
                transient_ref_guard.finish();
                return;
              }
            }
          }
          struct ScopedAdoptDropEnd {
            bool active = false;
            ~ScopedAdoptDropEnd() {
              if (active) {
                godottsx_public_end_transient_ref_adopt_drop();
              }
            }
          } adopt_drop_end;
          Object *ret_obj = internal::get_object_instance_binding(
              reinterpret_cast<GodotObject *>(ret_owner));
          if (ret_obj == nullptr) {
            transient_ref_guard.finish();
            v8::HandleScope hs(iso);
            v8::Local<v8::String> msg = v8::String::NewFromUtf8Literal(
                iso, "JSB_HANDLE_ALLOCATION_FAILED: failed to bind returned Godot Object.");
            iso->ThrowException(v8::Exception::Error(msg));
            return;
          }
          Ref<RefCounted> adopted_ref = Ref<RefCounted>::_gde_internal_constructor(
              static_cast<RefCounted *>(ret_obj));
          if (V8TypedObjectRecord *existing = arena->find_identity_record(ret_obj)) {
            if (existing->active && !existing->finalization_complete &&
                !existing->native_destroyed.load(std::memory_order_acquire) &&
                !existing->js_object.IsEmpty()) {
              if (disp != nullptr) {
                auto &m = disp->ref_return_mru[disp->next_ref_return_mru++ & 3u];
                m = { ret_owner, ret_obj, existing, existing->opaque.generation, cur_arena_rt_id };
              }
              args.GetReturnValue().SetNonEmpty(existing->js_object);
              adopt_drop_end.active = true;
              godottsx_public_begin_transient_ref_adopt_drop(ret_owner);
              return;
            }
          }
          transient_ref_guard.finish();
          v8::HandleScope hs(iso);
          const uint32_t ret_cid = godottsx_typed_class_id_for_object(ret_obj);
          GodotTSXTypedReturnValue rv;
          rv.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;
          rv.typed = GodotTSXTypedValueCodec::encode_object_pointer(
              ret_cid == 0 ? fast_plan.return_class_id : ret_cid, ret_obj);
          rv.object_lifetime_guard = adopted_ref;
          v8::Local<v8::Value> wrapped;
          if (godot_typed_return_to_v8_value(iso, iso->GetCurrentContext(), reg, rv).ToLocal(&wrapped)) {
            if (disp != nullptr) {
              if (V8TypedObjectRecord *created_rec = arena->find_identity_record(ret_obj)) {
                if (created_rec->active && !created_rec->finalization_complete &&
                    !created_rec->native_destroyed.load(std::memory_order_acquire) &&
                    !created_rec->js_object.IsEmpty()) {
                  auto &m = disp->ref_return_mru[disp->next_ref_return_mru++ & 3u];
                  m = { ret_owner, ret_obj, created_rec, created_rec->opaque.generation, cur_arena_rt_id };
                }
              }
            }
            args.GetReturnValue().Set(wrapped);
          }
        };

        switch (fast_plan.sig) {
          case GodotTSXFastSingletonSig::BOOL_INT1: {
            int64_t a0 = 0;
            if (decode_i64(args[2], a0)) {
              const void *pargs[1] = { &a0 };
              uint8_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret != 0);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::VOID_0: {
            {
              ScopedV8JsTurn turn_scope(arena);
              gdextension_interface::object_method_bind_ptrcall(
                  fast_plan.method_bind, fast_plan.singleton_owner, nullptr, nullptr);
            }
            reg->note_generated_method_dispatch();
            args.GetReturnValue().SetUndefined();
            return;
          }
          case GodotTSXFastSingletonSig::BOOL_0: {
            uint8_t ret = 0;
            {
              ScopedV8JsTurn turn_scope(arena);
              gdextension_interface::object_method_bind_ptrcall(
                  fast_plan.method_bind, fast_plan.singleton_owner, nullptr, &ret);
            }
            reg->note_generated_method_dispatch();
            args.GetReturnValue().Set(ret != 0);
            return;
          }
          case GodotTSXFastSingletonSig::INT_0: {
            int64_t ret = 0;
            {
              ScopedV8JsTurn turn_scope(arena);
              gdextension_interface::object_method_bind_ptrcall(
                  fast_plan.method_bind, fast_plan.singleton_owner, nullptr, &ret);
            }
            reg->note_generated_method_dispatch();
            set_i64_return(ret);
            return;
          }
          case GodotTSXFastSingletonSig::FLOAT_0: {
            double ret = 0.0;
            {
              ScopedV8JsTurn turn_scope(arena);
              gdextension_interface::object_method_bind_ptrcall(
                  fast_plan.method_bind, fast_plan.singleton_owner, nullptr, &ret);
            }
            reg->note_generated_method_dispatch();
            args.GetReturnValue().Set(ret);
            return;
          }
          case GodotTSXFastSingletonSig::STRING_0: {
            String ret;
            {
              ScopedV8JsTurn turn_scope(arena);
              gdextension_interface::object_method_bind_ptrcall(
                  fast_plan.method_bind, fast_plan.singleton_owner, nullptr, ret._native_ptr());
            }
            reg->note_generated_method_dispatch();
            v8::HandleScope hs(iso);
            args.GetReturnValue().Set(make_v8_string(iso, ret));
            return;
          }
          case GodotTSXFastSingletonSig::VOID_BOOL1: {
            if (args[2]->IsBoolean()) {
              uint8_t a0 = args[2]->BooleanValue(iso) ? 1u : 0u;
              const void *pargs[1] = { &a0 };
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, nullptr);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().SetUndefined();
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::VOID_INT1: {
            int64_t a0 = 0;
            if (decode_i64(args[2], a0)) {
              const void *pargs[1] = { &a0 };
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, nullptr);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().SetUndefined();
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::VOID_FLOAT1: {
            double a0 = 0.0;
            if (decode_f64(args[2], a0)) {
              const void *pargs[1] = { &a0 };
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, nullptr);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().SetUndefined();
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::INT_INT1: {
            int64_t a0 = 0;
            if (decode_i64(args[2], a0)) {
              const void *pargs[1] = { &a0 };
              int64_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              set_i64_return(ret);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::FLOAT_INT1: {
            int64_t a0 = 0;
            if (decode_i64(args[2], a0)) {
              const void *pargs[1] = { &a0 };
              double ret = 0.0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::BOOL_STRING1: {
            if (args[2]->IsString()) {
              String a0 = read_v8_primitive_string(iso, args[2].As<v8::String>());
              const void *pargs[1] = { a0._native_ptr() };
              uint8_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret != 0);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::BOOL_STRINGNAME1: {
            if (args[2]->IsString()) {
              StringName a0;
              if (!arena->string_name_from_v8(args[2].As<v8::String>(), a0)) {
                a0 = StringName(read_v8_primitive_string(iso, args[2].As<v8::String>()));
              }
              const void *pargs[1] = { a0._native_ptr() };
              uint8_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret != 0);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::BOOL_INT2: {
            int64_t a0 = 0, a1 = 0;
            if (decode_i64(args[2], a0) && decode_i64(args[3], a1)) {
              const void *pargs[2] = { &a0, &a1 };
              uint8_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret != 0);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::INT_INT2: {
            int64_t a0 = 0, a1 = 0;
            if (decode_i64(args[2], a0) && decode_i64(args[3], a1)) {
              const void *pargs[2] = { &a0, &a1 };
              int64_t ret = 0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              set_i64_return(ret);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::FLOAT_STRINGNAME2: {
            if (args[2]->IsString() && args[3]->IsString()) {
              StringName a0;
              if (!arena->string_name_from_v8(args[2].As<v8::String>(), a0)) {
                a0 = StringName(read_v8_primitive_string(iso, args[2].As<v8::String>()));
              }
              StringName a1;
              if (!arena->string_name_from_v8(args[3].As<v8::String>(), a1)) {
                a1 = StringName(read_v8_primitive_string(iso, args[3].As<v8::String>()));
              }
              const void *pargs[2] = { a0._native_ptr(), a1._native_ptr() };
              double ret = 0.0;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret);
              }
              reg->note_generated_method_dispatch();
              args.GetReturnValue().Set(ret);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::REF_OBJ_STR1: {
            if (args[2]->IsString()) {
              std::optional<String> fallback_a0;
              const String *a0_ptr = nullptr;
              const auto str_v8 = args[2].As<v8::String>();
              auto *disp = static_cast<RegisteredLifecycleDispatch *>(rt->registered_lifecycle_dispatch);
              if (disp != nullptr) {
                for (const auto &m : disp->singleton_str_mru) {
                  if (!m.v8_key.IsEmpty() && m.v8_key == str_v8) {
                    a0_ptr = &m.str;
                    break;
                  }
                }
              }
              if (a0_ptr == nullptr) {
                const int slen = str_v8->Length();
                if (disp != nullptr && slen > 0 && slen <= 118) {
                  char u8[120];
                  int nchars = 0;
                  const int w = str_v8->WriteUtf8(
                      iso, u8, 119, &nchars,
                      v8::String::NO_NULL_TERMINATION | v8::String::REPLACE_INVALID_UTF8);
                  if (w >= 0 && w <= 119 && nchars == slen) {
                    uint32_t h = 2166136261u;
                    for (int i = 0; i < w; ++i) {
                      h ^= static_cast<uint8_t>(u8[i]);
                      h *= 16777619u;
                    }
                    auto &slot = disp->singleton_strings[(h ^ (h >> 12)) & 31u];
                    if (!slot.valid || slot.len != uint32_t(w) || slot.hash != h ||
                        std::memcmp(slot.utf8, u8, size_t(w)) != 0) {
                      u8[w] = '\0';
                      slot.str = String::utf8(u8, w);
                      slot.len = uint32_t(w);
                      slot.hash = h;
                      std::memcpy(slot.utf8, u8, size_t(w));
                      slot.valid = true;
                    }
                    if (w == slen) {
                      v8::Local<v8::String> interned;
                      if (v8::String::NewFromOneByte(
                              iso, reinterpret_cast<const uint8_t *>(u8),
                              v8::NewStringType::kInternalized, w).ToLocal(&interned)) {
                        auto &m = disp->singleton_str_mru[disp->next_singleton_str_mru++ & 3u];
                        m.v8_key.Reset(iso, interned);
                        m.str = slot.str;
                      }
                    }
                    a0_ptr = &slot.str;
                  }
                }
              }
              if (a0_ptr == nullptr) {
                fallback_a0.emplace(read_v8_primitive_string(iso, str_v8));
                a0_ptr = &(*fallback_a0);
              }
              const void *pargs[1] = { a0_ptr->_native_ptr() };
              GDExtensionObjectPtr ret_owner = nullptr;
              ScopedTransientRefGuard transient_ref_guard;
              {
                ScopedV8JsTurn turn_scope(arena);
                gdextension_interface::object_method_bind_ptrcall(
                    fast_plan.method_bind, fast_plan.singleton_owner, pargs, &ret_owner);
              }
              reg->note_generated_method_dispatch();
              set_ref_obj_return(ret_owner, transient_ref_guard);
              return;
            }
            break;
          }
          case GodotTSXFastSingletonSig::UNSUPPORTED:
          default:
            break;
        }
      }
      if (!reg->can_fast_call_non_packed_singleton(class_id, method_id)) {
        decline();
        return;
      }
      std::unique_ptr<GodotTSXTypedCallFrame> fallback_frame;
      GodotTSXTypedCallFrame *frame_ptr = nullptr;
      bool borrowed_reusable = false;
      if (!rt->singleton_frame_in_use) {
        if (rt->reusable_singleton_frame == nullptr) {
          rt->reusable_singleton_frame = new GodotTSXTypedCallFrame();
        }
        frame_ptr = static_cast<GodotTSXTypedCallFrame *>(rt->reusable_singleton_frame);
        if (frame_ptr->size() > 0 || frame_ptr->mutation_size() > 0 || frame_ptr->overflowed()) {
          frame_ptr->reset();
        }
        rt->singleton_frame_in_use = true;
        borrowed_reusable = true;
      } else {
        fallback_frame = std::make_unique<GodotTSXTypedCallFrame>();
        frame_ptr = fallback_frame.get();
      }
      struct FrameBorrowScope {
        V8Runtime *runtime_self;
        GodotTSXTypedCallFrame *borrowed_frame;
        bool active;
        ~FrameBorrowScope() {
          if (active) {
            if (borrowed_frame->size() > 0 || borrowed_frame->mutation_size() > 0 || borrowed_frame->overflowed()) {
              borrowed_frame->reset();
            }
            runtime_self->singleton_frame_in_use = false;
          }
        }
      } borrow_scope{ rt, frame_ptr, borrowed_reusable };
      GodotTSXTypedCallFrame &frame = *frame_ptr;
      for (int i = 2; i < argc; ++i) {
        const v8::Local<v8::Value> v = args[i];
        if (v->IsInt32()) {
          if (!frame.push(GodotTSXTypedValueCodec::encode_int(v.As<v8::Int32>()->Value()))) {
            decline();
            return;
          }
        } else if (v->IsBoolean()) {
          if (!frame.push(GodotTSXTypedValueCodec::encode_bool(v->BooleanValue(iso)))) {
            decline();
            return;
          }
        } else if (v->IsUndefined() || v->IsNull()) {
          if (!frame.push(GodotTSXTypedValue())) {
            decline();
            return;
          }
        } else if (v->IsNumber()) {
          const double d = v.As<v8::Number>()->Value();
          if (!std::isfinite(d)) {
            decline();
            return;
          }
          if (std::trunc(d) == d) {
            if (std::abs(d) > 9007199254740991.0 ||
                !frame.push(GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(d)))) {
              decline();
              return;
            }
          } else {
            if (!frame.push(GodotTSXTypedValueCodec::encode_float(d))) {
              decline();
              return;
            }
          }
        } else if (v->IsString()) {
          if (!frame.push(GodotTSXTypedValueCodec::encode_string(
                  read_v8_primitive_string(iso, v.As<v8::String>())))) {
            decline();
            return;
          }
        } else {
          decline();
          return;
        }
      }
      GodotTSXValidatedObjectCall validated;
      validated.registry = reg;
      validated.receiver = { nullptr, class_id, true };
      validated.method_call_kind = GodotTSXTypedMethodCallKind::SINGLETON;
      GodotTSXTypedCallResult res;
      {
        ScopedV8JsTurn turn_scope(arena);
        res = reg->call_singleton_typed_method_v2_validated(class_id, method_id, validated, frame);
      }
      if (res.error != GodotTSXTypedError::OK) {
        v8::HandleScope hs(iso);
        const String code = GodotTSXTypedHandleStore::error_message(res.error);
        const String msg = res.message.is_empty() ? code : res.message;
        if (!iso->HasPendingException()) {
          iso->ThrowException(v8::Exception::TypeError(make_v8_string(
              iso,
              String("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + String(":") + msg)));
        }
        return;
      }
      const GodotTSXTypedReturnValue &rv = res.value;
      switch (rv.kind) {
        case GodotTSXTypedReturnKind::NIL:
          args.GetReturnValue().SetUndefined();
          return;
        case GodotTSXTypedReturnKind::BOOL:
          args.GetReturnValue().Set(rv.typed.bool_value);
          return;
        case GodotTSXTypedReturnKind::INT: {
          const int64_t iv = rv.typed.int_value;
          if (iv >= INT32_MIN && iv <= INT32_MAX) {
            args.GetReturnValue().Set(static_cast<int32_t>(iv));
            return;
          }
          break;
        }
        case GodotTSXTypedReturnKind::FLOAT:
          args.GetReturnValue().Set(rv.typed.float_value);
          return;
        case GodotTSXTypedReturnKind::STRING: {
          v8::HandleScope hs(iso);
          args.GetReturnValue().Set(make_v8_string(iso, rv.typed.string_value));
          return;
        }
        default:
          break;
      }
      v8::HandleScope hs(iso);
      v8::Local<v8::Value> wrapped;
      if (godot_typed_return_to_v8_value(iso, iso->GetCurrentContext(), reg, rv).ToLocal(&wrapped)) {
        args.GetReturnValue().Set(wrapped);
      }
    };
    v8::Local<v8::Function> fast_fn;
    const auto ro_attrs = static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum);
    const auto external_self = v8::External::New(v8_isolate, this);
    v8::Local<v8::FunctionTemplate> fast_tmpl = v8::FunctionTemplate::New(
        v8_isolate,
        fast_cb,
        external_self,
        v8::Local<v8::Signature>(),
        0,
        v8::ConstructorBehavior::kThrow);

    static const auto exec_bool_int1 = [](V8Runtime *rt, uint32_t cid, uint32_t mid, int32_t arg0) -> int32_t {
      if (rt == nullptr) return -1;
      GodotTSXTypedBindingRegistry *reg = rt->typed_binding_registry;
      V8TypedObjectArena *arena = rt->typed_object_arena;
      if (reg == nullptr || arena == nullptr || !arena->is_owner_thread() || cid == 0 || mid == 0) {
        return -1;
      }
      static thread_local const GodotTSXTypedBindingRegistry *tl_last_reg = nullptr;
      static thread_local uint32_t tl_last_cid = 0;
      static thread_local uint32_t tl_last_mid = 0;
      static thread_local GodotTSXFastSingletonPlan tl_last_plan{};
      const GodotTSXFastSingletonPlan *plan_ptr = nullptr;
      if (tl_last_reg == reg && tl_last_cid == cid && tl_last_mid == mid &&
          tl_last_plan.method_bind != nullptr) {
        plan_ptr = &tl_last_plan;
      } else {
        GodotTSXFastSingletonPlan resolved;
        if (!godottsx_resolve_fast_singleton_ptrcall_plan(reg, cid, mid, resolved) ||
            resolved.sig != GodotTSXFastSingletonSig::BOOL_INT1 ||
            1 < int(resolved.min_arg_count) || 1 > int(resolved.max_arg_count)) {
          return -1;
        }
        tl_last_reg = reg;
        tl_last_cid = cid;
        tl_last_mid = mid;
        tl_last_plan = resolved;
        plan_ptr = &tl_last_plan;
      }
      const int64_t a0 = static_cast<int64_t>(arg0);
      const void *pargs[1] = { &a0 };
      uint8_t ret = 0;
      gdextension_interface::object_method_bind_ptrcall(
          plan_ptr->method_bind, plan_ptr->singleton_owner, pargs, &ret);
      reg->note_generated_method_dispatch();
      return ret != 0 ? 1 : 0;
    };
    int32_t (*const fast_c_bool_int1)(
        v8::Local<v8::Object>,
        uint32_t,
        uint32_t,
        int32_t,
        v8::FastApiCallbackOptions &) =
        [](v8::Local<v8::Object>,
           uint32_t cid,
           uint32_t mid,
           int32_t arg0,
           v8::FastApiCallbackOptions &opts) -> int32_t {
      if (opts.data.IsEmpty() || !opts.data->IsExternal()) return -1;
      auto *rt = static_cast<V8Runtime *>(opts.data.As<v8::External>()->Value());
      return exec_bool_int1(rt, cid, mid, arg0);
    };
    static const v8::CFunction cfunc_bool_int1 = v8::CFunction::Make(fast_c_bool_int1);
    const auto slow_bool_int1 = [](const v8::FunctionCallbackInfo<v8::Value> &args) {
      if (args.Length() != 3 || !args[2]->IsInt32()) {
        args.GetReturnValue().Set(-1);
        return;
      }
      uint32_t cid = 0;
      uint32_t mid = 0;
      if (args[0]->IsInt32()) {
        const int32_t v0 = args[0].As<v8::Int32>()->Value();
        if (v0 <= 0) { args.GetReturnValue().Set(-1); return; }
        cid = static_cast<uint32_t>(v0);
      } else if (args[0]->IsUint32()) {
        cid = args[0].As<v8::Uint32>()->Value();
      } else {
        args.GetReturnValue().Set(-1);
        return;
      }
      if (args[1]->IsInt32()) {
        const int32_t v1 = args[1].As<v8::Int32>()->Value();
        if (v1 <= 0) { args.GetReturnValue().Set(-1); return; }
        mid = static_cast<uint32_t>(v1);
      } else if (args[1]->IsUint32()) {
        mid = args[1].As<v8::Uint32>()->Value();
      } else {
        args.GetReturnValue().Set(-1);
        return;
      }
      auto *rt = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
      args.GetReturnValue().Set(exec_bool_int1(rt, cid, mid, args[2].As<v8::Int32>()->Value()));
    };
    v8::Local<v8::ObjectTemplate> fast_host_obj_tmpl = v8::ObjectTemplate::New(v8_isolate);
    fast_host_obj_tmpl->Set(
        v8::String::NewFromUtf8Literal(v8_isolate, "boolInt1"),
        v8::FunctionTemplate::New(
            v8_isolate,
            slow_bool_int1,
            external_self,
            v8::Local<v8::Signature>(),
            3,
            v8::ConstructorBehavior::kThrow,
            v8::SideEffectType::kHasSideEffect,
            &cfunc_bool_int1),
        ro_attrs);

    if (fast_tmpl->GetFunction(local_context).ToLocal(&fast_fn)) {
      JSB_SCOPED_OBF_STR(k_fast_dec, "__godottsxFastSingletonDecline", 0x55a2b301u);
      JSB_SCOPED_OBF_STR(k_fast_call, "__godottsxFastSingletonCall", 0x55a2b302u);
      JSB_SCOPED_OBF_STR(k_fast_host, "__godottsxFastSingletonHost", 0x55a2b303u);
      (void)local_context->Global()->DefineOwnProperty(
          local_context,
          v8::String::NewFromUtf8(v8_isolate, k_fast_dec.c_str()).ToLocalChecked(),
          decline_sym,
          ro_attrs);
      (void)local_context->Global()->DefineOwnProperty(
          local_context,
          v8::String::NewFromUtf8(v8_isolate, k_fast_call.c_str()).ToLocalChecked(),
          fast_fn,
          ro_attrs);
      v8::Local<v8::Object> fast_host_inst;
      if (fast_host_obj_tmpl->NewInstance(local_context).ToLocal(&fast_host_inst)) {
        (void)local_context->Global()->DefineOwnProperty(
            local_context,
            v8::String::NewFromUtf8(v8_isolate, k_fast_host.c_str()).ToLocalChecked(),
            fast_host_inst,
            ro_attrs);
      }
    }
    {
      v8::MicrotasksScope suppress_mt(
          local_context, v8::MicrotasksScope::kDoNotRunMicrotasks);
      v8::TryCatch fast_ns_tc(v8_isolate);
      v8::Local<v8::Script> fast_ns_sc;
      JSB_SCOPED_OBF_STR(
          k_fast_ns_warm,
          "(function(o){if(o&&typeof o==='object'){function F(){}F.prototype=o;new F();new F();}})(globalThis.__godottsxTypedGodot);",
          0x55a2b304u);
      if (v8::Script::Compile(
              local_context,
              v8::String::NewFromUtf8(v8_isolate, k_fast_ns_warm.c_str()).ToLocalChecked())
              .ToLocal(&fast_ns_sc)) {
        (void)fast_ns_sc->Run(local_context);
      }
    }
  }
#endif
  install_v8_fast_vector_transform_bridge(v8_isolate, local_context, typed_object_arena);
  last_error.clear();
  return true;
#else
  (void)registry;
  return false;
#endif
}

bool V8Runtime::dispose_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) {
  if (is_in_use()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    last_dispose_failure_stage = "typed-bindings.in-use";
#endif
    last_error = make_error("runtime_session_busy", "Cannot tear down bindings while V8 is entered.");
    return false;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  dispose_typed_bindings_call_count += 1;
  last_dispose_failure_stage = "typed-bindings.begin";
#endif
#if defined(GODOTTSX_WITH_V8)
  if (typed_object_arena != nullptr && !typed_object_arena->is_owner_thread()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    last_dispose_failure_stage = "typed-bindings.not-owner-thread";
#endif
    last_error = make_error(
        "v8_typed_binding_teardown_failed",
        "V8 typed binding teardown must run on the Godot main owner thread.");
    return false;
  }
  if (native_variant_wrapper_state != nullptr && isolate != nullptr && context != nullptr) {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    v8::Local<v8::Context> local_context =
        static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    v8::Context::Scope context_scope(local_context);
    if (!uninstall_v8_native_container_factory(
            native_variant_wrapper_state,
            v8_isolate,
            local_context)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      last_dispose_failure_stage = "typed-bindings.uninstall-container-factory";
#endif
      return false;
    }
  }
#endif
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (registered_lifecycle_dispatch != nullptr) {
    static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch)->clear_engine_refs();
  }
#endif
#if defined(GODOTTSX_WITH_V8)
  dispose_v8_fast_vector_transform_bridge(typed_object_arena);
#endif
  if (!dispose_v8_typed_godot_bindings(registry, typed_object_arena)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    last_dispose_failure_stage = "typed-bindings.helper";
#endif
    last_error = make_error(
        "v8_typed_binding_teardown_failed",
        "V8 typed binding teardown failed before the arena could be released.");
    return false;
  }
  if (typed_binding_registry == registry) {
    typed_binding_registry = nullptr;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  last_dispose_failure_stage = "typed-bindings.success";
#endif
  return true;
}

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary V8Runtime::run_native_variant_cross_runtime_typed_call_probe(
    V8Runtime *source_runtime,
    GodotTSXTypedBindingRegistry *source_registry,
    GodotTSXTypedBindingRegistry *target_registry) {
  if (source_runtime == nullptr || source_runtime == this ||
      source_registry == nullptr || target_registry == nullptr ||
      source_runtime->isolate == nullptr || source_runtime->context == nullptr ||
      isolate == nullptr || context == nullptr ||
      source_runtime->typed_binding_registry != source_registry ||
      typed_binding_registry != target_registry) {
    Dictionary report;
    report["ok"] = false;
    report["attempted"] = false;
    report["errorCode"] = "JSB_V8_CROSS_RUNTIME_PROBE_UNAVAILABLE";
    return report;
  }
  ScopedV8RuntimeEntry self_entry(this);
  ScopedV8RuntimeEntry src_entry(source_runtime);
  return ::godot::run_v8_native_variant_cross_runtime_typed_call_probe(
      source_runtime->isolate,
      source_runtime->context,
      source_registry,
      isolate,
      context,
      target_registry);
}

Dictionary V8Runtime::run_typed_object_arena_probe(
    V8Runtime *other_runtime,
    GodotTSXTypedBindingRegistry *target_registry,
    GodotTSXTypedBindingRegistry *other_registry,
    Object *signal_reconnect_target) {
  if (other_runtime == nullptr || other_runtime == this ||
      target_registry == nullptr || other_registry == nullptr ||
      isolate == nullptr || context == nullptr || typed_object_arena == nullptr ||
      other_runtime->isolate == nullptr || other_runtime->context == nullptr ||
      other_runtime->typed_object_arena == nullptr) {
    Dictionary report;
    report["ok"] = false;
    report["errorCode"] = "JSB_TASK7_TYPED_OBJECT_PROBE_UNAVAILABLE";
    return report;
  }
  ScopedV8RuntimeEntry self_entry(this);
  ScopedV8RuntimeEntry other_entry(other_runtime);
  Dictionary report = ::godot::run_v8_typed_object_arena_probe(
      isolate,
      context,
      target_registry,
      typed_object_arena,
      other_runtime->isolate,
      other_runtime->context,
      other_registry,
      other_runtime->typed_object_arena,
      signal_reconnect_target);
  const Dictionary callable_dispose =
      ::godot::run_v8_runtime_function_callable_dispose_probe();
  report["directBackendDisposeClosesFunctionCallablesBeforeIsolate"] =
      callable_dispose.get(
          "directBackendDisposeClosesFunctionCallablesBeforeIsolate",
          false);
  report["coreTypedThenRuntimeDoubleDisposeIdempotent"] =
      callable_dispose.get(
          "coreTypedThenRuntimeDoubleDisposeIdempotent",
          false);
  report["ordinaryCallableReturnPreserved"] =
      callable_dispose.get("ordinaryCallableReturnPreserved", false);
  report["ordinaryCallableForeignContextFallback"] =
      callable_dispose.get(
          "ordinaryCallableForeignContextFallback",
          false);
  report["signalCallableReturnDiscarded"] =
      callable_dispose.get("signalCallableReturnDiscarded", false);
  report["sharedFunctionStateReused"] =
      callable_dispose.get("sharedFunctionStateReused", false);
  report["sharedFunctionStateSurvivesOneWrapper"] =
      callable_dispose.get("sharedFunctionStateSurvivesOneWrapper", false);
  report["sharedFunctionStateCleansAfterLastWrapper"] =
      callable_dispose.get("sharedFunctionStateCleansAfterLastWrapper", false);
  report["callableFactoryInstalled"] =
      callable_dispose.get("callableFactoryInstalled", false);
  report["callableFactoryReturnsNativeCallable"] =
      callable_dispose.get("callableFactoryReturnsNativeCallable", false);
  report["callableFactoryCallableCopiesPreserved"] =
      callable_dispose.get("callableFactoryCallableCopiesPreserved", false);
  report["callableFactoryWrapperDisposesSafely"] =
      callable_dispose.get("callableFactoryWrapperDisposesSafely", false);
  report["callableFactoryBoundary"] =
      callable_dispose.get("callableFactoryBoundary", Dictionary());
  report["ok"] = bool(Variant(report.get("ok", false))) &&
      bool(Variant(callable_dispose.get("ok", false)));
  return report;
}
#endif

#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
Dictionary V8Runtime::run_native_variant_container_self_test(
    GodotTSXTypedBindingRegistry *registry,
    int stress_wrapper_count) {
  Dictionary report;
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr ||
      native_variant_wrapper_state == nullptr ||
      typed_binding_registry != registry) {
    report["ok"] = false;
    report["errorCode"] =
        "JSB_V8_NATIVE_VARIANT_CONTAINER_FIXTURE_UNAVAILABLE";
    return report;
  }
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context =
      static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  return ::godot::run_v8_native_variant_container_self_test(
      native_variant_wrapper_state,
      v8_isolate,
      local_context,
      registry,
      stress_wrapper_count);
#else
  (void)registry;
  (void)stress_wrapper_count;
  report["ok"] = false;
  report["errorCode"] = "JSB_V8_BACKEND_UNAVAILABLE";
  return report;
#endif
}
#endif

#ifdef DEBUG_ENABLED
Dictionary V8Runtime::run_native_variant_lifetime_self_test(
    GodotTSXTypedBindingRegistry *registry) {
  Dictionary report;
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr ||
      native_variant_wrapper_state == nullptr || typed_binding_registry != registry) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context =
      static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  report = ::godot::run_v8_native_variant_lifetime_self_test(
      native_variant_wrapper_state,
      v8_isolate,
      local_context,
      registry);
  const Dictionary registration_failure =
      run_v8_typed_binding_registration_failure_probe(
          v8_isolate,
          registry);
  for (const char *key : {
           "typedRegistrationFailureReturnsFalse",
           "typedRegistrationFailurePreservesStaleGlobal",
           "typedRegistrationFailureArenaZeroResidual",
           "typedRegistrationFailureDeactivatesFactory",
           "registrationFailureDiagnosticHasStage",
           "registrationFailureDiagnosticHasException",
           "registrationFailureClearsPendingException",
       }) {
    report[key] = registration_failure.get(key, false);
  }
  report["ok"] = bool(Variant(report.get("ok", false))) &&
      bool(Variant(registration_failure.get("ok", false)));
  return report;
#else
  (void)registry;
  report["ok"] = false;
  report["errorCode"] = "v8_runtime_dependency_missing";
  return report;
#endif
}

Dictionary V8Runtime::prepare_native_variant_teardown_fixture(
    GodotTSXTypedBindingRegistry *registry,
    int wrapper_count) {
  Dictionary report;
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr ||
      native_variant_wrapper_state == nullptr || typed_binding_registry != registry) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context =
      static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  return ::godot::prepare_v8_native_variant_teardown_fixture(
      native_variant_wrapper_state,
      v8_isolate,
      local_context,
      registry,
      wrapper_count);
#else
  (void)registry;
  (void)wrapper_count;
  report["ok"] = false;
  report["errorCode"] = "v8_runtime_dependency_missing";
  return report;
#endif
}
#endif

Dictionary V8Runtime::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = "v8";
  descriptor["implemented"] = true;
  descriptor["active"] = isolate != nullptr && context != nullptr;
  descriptor["selectionStatus"] = isolate != nullptr && context != nullptr ? String("selected") : String("available");
  descriptor["selectionPolicy"] = "no-fallback";
#if defined(GODOTTSX_WITH_V8)
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "present";
#else
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "missing";
  descriptor["selectionStatus"] = "v8_runtime_dependency_missing";
#endif
  descriptor["artifactKind"] = "gdextension-dynamic-library";
#if GODOTTSX_SHIPPING
  descriptor["buildGate"] = "";
#else
  descriptor["buildGate"] = "test:windows-v8-development-stage";
#endif
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = true;
  descriptor["runtimeContract"] = JSB_OBF_GD_STR("godottsx-jsenv-v1", 0x59a2b301u);
  Dictionary inspector;
#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING
  inspector["enabled"] = true;
  inspector["protocol"] = "v8-inspector";
  inspector["debugHookSchema"] = "godottsx-v8-inspector-debug-hook-v1";
  inspector["targetEvidence"] = "native-v8-windows-target-evidence";
#else
  inspector["enabled"] = false;
#endif
  descriptor["inspector"] = inspector;
  Dictionary source_map;
#if GODOTTSX_SHIPPING
  source_map["enabled"] = false;
#else
  source_map["enabled"] = true;
  source_map["locationMapping"] = "x_godottsxLineMappings";
  source_map["runtimeResolution"] = "v8-inspector-generated-to-ts-source";
#endif
  descriptor["sourceMap"] = source_map;
  return descriptor;
}

String V8Runtime::evaluate(const String &source, const String &filename) {
  return evaluate_internal(source, filename, false);
}

String V8Runtime::evaluate_internal(const String &source, const String &filename, bool console_drain) {
#if !defined(GODOTTSX_WITH_V8) || !GODOTTSX_V8_PUBLIC_TARGET || !GODOTTSX_NATIVE_CALL_SPEED
  (void)console_drain;
#endif
#if defined(GODOTTSX_WITH_V8)
  last_error.clear();
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return "v8_runtime_not_initialized";
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  v8::Local<v8::Context> &local_context = owner_ctx.local_context;
  if (!drain_pending_jobs()) {
    return String(last_error.get("message", "v8_typed_object_safepoint_failed"));
  }
  v8::TryCatch try_catch(v8_isolate);
  v8::Local<v8::Script> script;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  // Keep the debugger's per-evaluation script publication when its hook is active.
  const bool reuse_console_drain = console_drain && !debug_hook_enabled;
#if GODOTTSX_ENABLE_TEST_PROBES
  const bool cache_console_script = reuse_console_drain && !use_legacy_console_drain_for_probe();
#else
  const bool cache_console_script = reuse_console_drain;
#endif
  if (cache_console_script && console_drain_script != nullptr) {
    script = static_cast<v8::Global<v8::Script> *>(console_drain_script)->Get(v8_isolate);
#if GODOTTSX_ENABLE_TEST_PROBES
    ++console_drain_cache_hits;
#endif
  }
#endif
  if (script.IsEmpty()) {
    v8::ScriptOrigin origin(make_v8_string(v8_isolate, filename));
    if (!v8::Script::Compile(local_context, make_v8_string(v8_isolate, source), &origin).ToLocal(&script)) {
      last_error = make_exception_error("v8_script_compile_failed", try_catch, filename);
      return String(last_error.get("message", "v8_script_compile_failed"));
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    if (cache_console_script) {
      console_drain_script = new v8::Global<v8::Script>(v8_isolate, script);
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    if (console_drain) ++console_drain_compiles;
#endif
#endif
  }
  v8::Local<v8::Value> value;
#if GODOTTSX_NATIVE_CALL_SPEED
  bool script_ran = false;
  {
    struct EvalJsTurnScope final {
      V8TypedObjectArena *arena_;
      explicit EvalJsTurnScope(V8TypedObjectArena *arena) : arena_(arena) {
        if (arena_ != nullptr) arena_->begin_js_turn_fast();
      }
      ~EvalJsTurnScope() {
        if (arena_ != nullptr) arena_->end_js_turn_fast();
      }
    } turn_scope(typed_object_arena);
    script_ran = script->Run(local_context).ToLocal(&value);
  }
#else
  const bool script_ran = script->Run(local_context).ToLocal(&value);
#endif
  if (!script_ran) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (!console_drain) {
      bump_descriptor_mutation_epoch();
    }
#endif
    last_error = make_exception_error("v8_exception", try_catch, filename);
    (void)drain_pending_jobs();
    return String(last_error.get("message", "v8_exception"));
  }
  if (!drain_pending_jobs()) {
    return String(last_error.get("message", "v8_typed_object_safepoint_failed"));
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (!console_drain) {
    bump_descriptor_mutation_epoch();
  }
#endif
  memory_sample_dirty = true;
  evaluation_count += 1;
  return v8_string_to_godot(v8_isolate, value);
#else
  last_error = make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.", filename);
  return "v8_runtime_dependency_missing";
#endif
}

Dictionary V8Runtime::call_function(const String &function_name, const Dictionary &payload) {
  return call_function_internal(function_name, payload, false);
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
Dictionary V8Runtime::ScriptInstanceReceipt::to_dictionary() const {
  Dictionary result;
  if (!succeeded()) return result;
  result["ok"] = true;
  result["registrationMode"] = "behaviour-host";
  if (status == Status::Registered) {
    result["status"] = "registered";
  } else {
    const bool destroyed = status == Status::Destroyed;
    result["existed"] = destroyed;
    result["status"] = destroyed ? "destroyed" : "missing_instance";
  }
  result["handle"] = handle;
  return result;
}

#endif

Dictionary V8Runtime::call_script_instance_function(
    const String &function_name,
    const Dictionary &payload,
    bool native_lifecycle,
    ScriptInstanceReceipt *receipt, const Variant *input_event) {
  if (receipt != nullptr) *receipt = {};
  return call_function_internal(function_name, payload, true, native_lifecycle, receipt, nullptr, input_event);
}

bool V8Runtime::cache_exported_instance(const String &handle) {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || typed_binding_registry == nullptr) return false;
  auto *iso = static_cast<v8::Isolate *>(isolate);
  const bool nested = is_in_use();
  ScopedV8OwnerContext owner_ctx(this, iso, context);
  auto &ctx = owner_ctx.local_context;
  if (!nested && !enter_js_turn_safepoint()) return false;
  v8::TryCatch caught(iso);
  v8::Local<v8::Object> registered;
  const auto find_instance = [&]() -> bool {
#if GODOTTSX_NATIVE_CALL_SPEED
    ScopedV8JsTurn turn(typed_object_arena);
#endif
    v8::Local<v8::Value> host, instance;
    auto handle_key = make_v8_string(iso, handle);
    if (!ctx->Global()->Get(ctx, make_v8_string(iso, JSB_OBF_GD_STR("__godottsxNativeBehaviourHost", 0x58a2b303u))).ToLocal(&host)) return false;
    if (host->IsObject()) {
      v8::Local<v8::Value> lookup;
      auto object = host.As<v8::Object>();
      if (!object->Get(ctx, v8::String::NewFromUtf8Literal(iso, "getInstanceForExport")).ToLocal(&lookup)) return false;
      if (!lookup->IsFunction() &&
          !object->Get(ctx, v8::String::NewFromUtf8Literal(iso, "getInstance")).ToLocal(&lookup)) return false;
      v8::Local<v8::Value> args[] = {handle_key};
      if (lookup->IsFunction() && !lookup.As<v8::Function>()->Call(ctx, object, 1, args).ToLocal(&instance)) return false;
    }
    if (instance.IsEmpty() || !instance->IsObject()) {
      v8::Local<v8::Value> instances;
      if (!ctx->Global()->Get(ctx, make_v8_string(iso, JSB_OBF_GD_STR("__godottsxNativeInstances", 0x58a2b303u))).ToLocal(&instances) ||
          !instances->IsObject() || !instances.As<v8::Object>()->Get(ctx, handle_key).ToLocal(&instance) ||
          !instance->IsObject()) return false;
    }
    registered = instance.As<v8::Object>();
    return true;
  };
  const bool ok = find_instance();
  if (ok && !caught.HasCaught()) {
    if (!exported_instances) exported_instances = std::make_unique<ExportedInstances>();
    exported_instances->objects[handle].Reset(iso, registered);
  }
  if (!nested && !exit_js_turn_safepoint()) return false;
  return ok && !caught.HasCaught();
#else
  return false;
#endif
}

size_t V8Runtime::exported_instance_cache_count() const {
#if defined(GODOTTSX_WITH_V8)
  return exported_instances ? exported_instances->objects.size() : 0;
#else
  return 0;
#endif
}

void V8Runtime::forget_exported_instance(const String &handle) {
#if defined(GODOTTSX_WITH_V8)
  if (exported_instances) exported_instances->objects.erase(handle);
  forget_compact_lifecycle_handle(handle);
#else
  (void)handle;
#endif
}

bool V8Runtime::read_exported_field(const String &handle, const StringName &name, Variant::Type type, Variant &out) {
#if defined(GODOTTSX_WITH_V8)
  if (!isolate || !context || !typed_binding_registry) return false;
  const auto cached_object = [&](const String &key) -> const v8::Global<v8::Object> * {
    if (!exported_instances) return nullptr;
    const auto it = exported_instances->objects.find(key);
    return it == exported_instances->objects.end() ? nullptr : &it->second;
  };
  const auto *persistent = cached_object(handle);
  if (!persistent) {
    // 热重载可以给已注册的类添加第一个导出字段。只在此时物化并保留一份 handle。
    const String registration_handle = handle;
    if (!cache_exported_instance(registration_handle)) return false;
    persistent = cached_object(registration_handle);
    if (!persistent) return false;
  }
  auto *iso = static_cast<v8::Isolate *>(isolate);
  const bool nested = is_in_use();
  ScopedV8OwnerContext owner_ctx(this, iso, context);
  auto &ctx = owner_ctx.local_context;
  auto instance = persistent->Get(iso);
  if (!nested && !enter_js_turn_safepoint()) return false;
  v8::TryCatch caught(iso);
  Variant converted;
  const auto read = [&]() -> bool {
#if GODOTTSX_NATIVE_CALL_SPEED
    ScopedV8JsTurn turn(typed_object_arena);
#endif
    auto &key = exported_instances->field_names[name];
    if (key.IsEmpty()) key.Reset(iso, exported_field_key(iso, typed_object_arena, name));
    v8::Local<v8::Value> field;
    if (!instance->Get(ctx, key.Get(iso)).ToLocal(&field) ||
        field->IsUndefined() || !v8_value_to_godot_variant(iso, ctx, typed_binding_registry, field, converted)) return false;
    if (type == Variant::NIL || type == converted.get_type() ||
        (type == Variant::OBJECT && converted.get_type() == Variant::NIL)) return true;
    if (!Variant::can_convert(converted.get_type(), type)) return false;
    converted = UtilityFunctions::type_convert(converted, type);
    return converted.get_type() == type;
  };
  const bool ok = read();
  if (!nested && !exit_js_turn_safepoint()) return false;
  if (!ok || caught.HasCaught()) return false;
  out = converted;
  return true;
#else
  return false;
#endif
}

Dictionary V8Runtime::call_function_internal(
    const String &function_name,
    const Dictionary &payload,
    bool script_instance_data,
    bool native_lifecycle,
    ScriptInstanceReceipt *receipt,
    const String *native_destroy_handle, const Variant *input_event) {
#if !defined(GODOTTSX_WITH_V8) || !GODOTTSX_V8_PUBLIC_TARGET || !GODOTTSX_NATIVE_CALL_SPEED
  (void)script_instance_data;
#endif
#if !defined(GODOTTSX_WITH_V8) || !GODOTTSX_V8_PUBLIC_TARGET || !GODOTTSX_NATIVE_CALL_SPEED || !GODOTTSX_RUNTIME_VARIANT_V8
  (void)native_lifecycle;
  (void)receipt;
  (void)native_destroy_handle;
#endif
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return make_error("v8_runtime_not_initialized", "V8 runtime is not initialized.", function_name);
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  v8::Local<v8::Context> &local_context = owner_ctx.local_context;
  const bool fast_turn_safepoint =
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      native_destroy_handle != nullptr;
#else
      false;
#endif
  if (!(fast_turn_safepoint ? enter_js_turn_safepoint() : drain_pending_jobs())) {
    return last_error.duplicate(true);
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (fast_turn_safepoint) {
    flush_pending_hookless_state_in_scope(
        v8_isolate,
        local_context,
        static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch),
        static_cast<V8ContextGuardState *>(context_guard_state),
        true);
  }
#endif
  v8::TryCatch try_catch(v8_isolate);
  v8::Local<v8::Value> raw_function;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  auto *dispatch_for_name = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  const v8::Local<v8::String> fn_key =
      (native_destroy_handle != nullptr && dispatch_for_name != nullptr &&
          !dispatch_for_name->key_unregister_by_handle.IsEmpty())
      ? dispatch_for_name->key_unregister_by_handle.Get(v8_isolate)
      : make_v8_string(v8_isolate, function_name);
#else
  const v8::Local<v8::String> fn_key = make_v8_string(v8_isolate, function_name);
#endif
  if (!local_context->Global()->Get(local_context, fn_key).ToLocal(&raw_function) || !raw_function->IsFunction()) {
    return make_error("v8_function_missing", "V8 global function is missing.", function_name);
  }
  v8::Local<v8::Value> call_result;
  const auto invoke = [&](v8::Local<v8::Function> function, int argc, v8::Local<v8::Value> *argv) {
#if GODOTTSX_NATIVE_CALL_SPEED
    ScopedV8JsTurn turn_scope(typed_object_arena);
#endif
    return function->Call(local_context, local_context->Global(), argc, argv).ToLocal(&call_result);
  };
  bool function_called = false;
  bool use_full_payload = true;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (native_destroy_handle != nullptr) {
    auto *cached = static_cast<v8::Global<v8::Function> *>(native_destroy_adapter);
    if (cached == nullptr || !raw_function->StrictEquals(cached->Get(v8_isolate))) {
      Dictionary fallback;
      fallback["nativeDestroyFallback"] = true;
      return fallback;
    }
    auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
    v8::Local<v8::Value> argument = get_cached_dispatch_string(v8_isolate, dispatch, *native_destroy_handle);
    function_called = invoke(raw_function.As<v8::Function>(), 1, &argument);
    use_full_payload = false;
  }
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  if (native_lifecycle && dispatch != nullptr && (!dispatch->checked_sdk || dispatch->sdk_has_entry) &&
      raw_function->StrictEquals(dispatch->canonical.Get(v8_isolate))) {
    v8::Local<v8::Value> argv[4];
    const bool has_entry = registered_lifecycle_entry(local_context).ToLocal(&argv[0]) && argv[0]->IsFunction();
    if (!dispatch->checked_sdk) {
      dispatch->checked_sdk = true;
      dispatch->sdk_has_entry = has_entry;
    }
    v8::Local<v8::Object> owner_wrapper;
    if (has_entry && prepare_registered_lifecycle_arguments(local_context, typed_binding_registry,
            typed_object_arena, payload, argv, owner_wrapper)) {
      function_called = invoke(dispatch->adapter.Get(v8_isolate), 4, argv);
      // Undefined is the SDK's explicit pre-call decline. An exception must never replay a hook.
      use_full_payload = function_called && call_result->IsUndefined();
#if GODOTTSX_ENABLE_TEST_PROBES
      if (use_full_payload) ++registered_lifecycle_declines;
      else ++registered_lifecycle_calls;
#endif
    } else if (try_catch.HasCaught()) {
      use_full_payload = false;
    }
  }
#endif
  if (use_full_payload) {
    v8::Local<v8::Value> argument;
    if (input_event != nullptr && typed_binding_registry != nullptr) {
      // SDK 组件只需要实例句柄、事件编号与参数。旧式 bundle 仍由原适配器构造 context。
      v8::Local<v8::Value> host;
      if (!local_context->Global()->Get(local_context,
              make_v8_string(v8_isolate, JSB_OBF_GD_STR("__godottsxNativeBehaviourHost", 0x58a2b310u))).ToLocal(&host)) {
        return make_exception_error("v8_exception", try_catch, function_name);
      }
      v8::Local<v8::Value> typed_dispatch;
      if (host->IsObject() && !host.As<v8::Object>()->Get(local_context,
              make_v8_string(v8_isolate, JSB_OBF_GD_STR("dispatchNativeTypedLifecycle", 0x58a2b311u))).ToLocal(&typed_dispatch)) {
        return make_exception_error("v8_exception", try_catch, function_name);
      }
      if (!typed_dispatch.IsEmpty() && typed_dispatch->IsFunction()) {
        v8::Local<v8::Value> wrapped;
        if (!godot_variant_to_v8_value(v8_isolate, local_context, typed_binding_registry, *input_event).ToLocal(&wrapped)) {
          return make_error("input_event_wrap_failed", "Failed to wrap native InputEvent.", function_name);
        }
        auto input = v8::Object::New(v8_isolate);
        auto argv = v8::Array::New(v8_isolate, &wrapped, 1);
        if (!input->CreateDataProperty(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "handle"),
                make_v8_string(v8_isolate, String(payload["handle"]))).FromMaybe(false) ||
            !input->CreateDataProperty(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "methodId"),
                v8::Integer::New(v8_isolate, 4)).FromMaybe(false) ||
            !input->CreateDataProperty(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "args"), argv).FromMaybe(false)) {
          return make_error("input_event_wrap_failed", "Failed to prepare native InputEvent.", function_name);
        }
        argument = input;
      }
    }
    const bool typed_input = !argument.IsEmpty();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    if (!typed_input && script_instance_data) {
      size_t visited = 0;
      const bool direct = make_script_instance_data(v8_isolate, local_context, payload,
          false, 0, visited).ToLocal(&argument);
      if (!direct && try_catch.HasCaught()) {
        return make_error("v8_payload_parse_failed", "Failed to prepare V8 script instance data.", function_name);
      }
#if GODOTTSX_ENABLE_TEST_PROBES
      if (direct) script_instance_data_inputs += 1;
#endif
    }
#endif
    if (argument.IsEmpty() &&
        !v8::JSON::Parse(local_context, make_v8_string(v8_isolate, dictionary_to_json(payload))).ToLocal(&argument)) {
      return make_error("v8_payload_parse_failed", "Failed to parse payload JSON.", function_name);
    }
    v8::Local<v8::Value> materialized_argument;
    if (!typed_input && typed_binding_registry != nullptr &&
        !materialize_v8_backend_typed_object_payload(
             v8_isolate, local_context, typed_binding_registry, argument).ToLocal(&materialized_argument)) {
      return make_error(
          "v8_payload_typed_object_materialization_failed",
          "Failed to materialize a backend-private typed object payload.", function_name);
    }
    if (!materialized_argument.IsEmpty()) argument = materialized_argument;
    function_called = invoke(raw_function.As<v8::Function>(), 1, &argument);
  }
  if (!function_called) {
    last_error = make_exception_error("v8_exception", try_catch, function_name);
    (void)(fast_turn_safepoint ? exit_js_turn_safepoint() : drain_pending_jobs());
    return last_error.duplicate(true);
  }
  if (!(fast_turn_safepoint ? exit_js_turn_safepoint() : drain_pending_jobs())) {
    return last_error.duplicate(true);
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (script_instance_data && call_result->IsObject()) {
    const auto prototype = v8::Object::New(v8_isolate)->GetPrototype();
    const auto to_json = v8::String::NewFromUtf8Literal(v8_isolate, "toJSON");
    if (prototype->IsObject() && prototype.As<v8::Object>()->GetPrototype()->IsNull() &&
        !prototype.As<v8::Object>()->HasOwnProperty(local_context, to_json).FromMaybe(true)) {
#if GODOTTSX_RUNTIME_VARIANT_V8
      if (receipt != nullptr && read_script_instance_receipt(local_context, call_result,
              prototype.As<v8::Object>(), to_json, *receipt)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
        if (receipt->status == ScriptInstanceReceipt::Status::Registered) {
          native_registration_status_replies += 1;
        } else {
          native_unregistration_status_replies += 1;
        }
#endif
        function_call_count += 1;
        return {};
      }
#endif
      Variant decoded;
      size_t visited = 0;
      if (!try_catch.HasCaught() && read_script_instance_result(v8_isolate, local_context, call_result,
              prototype.As<v8::Object>(), to_json,
              v8::String::NewFromUtf8Literal(v8_isolate, "value"), 0, visited, decoded)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
#endif
        function_call_count += 1;
        Dictionary result;
        result["ok"] = true;
        result["value"] = decoded;
        return result;
      }
    }
    if (try_catch.HasCaught()) {
      return make_error("v8_result_stringify_failed", "Failed to read V8 script instance result.", function_name);
    }
  }
#endif
  v8::Local<v8::String> json_result;
  if (!v8::JSON::Stringify(local_context, call_result).ToLocal(&json_result)) {
    return make_error("v8_result_stringify_failed", "Failed to stringify V8 result.", function_name);
  }
  function_call_count += 1;
  Dictionary result;
  result["ok"] = true;
  result["value"] = json_to_dictionary(v8_string_to_godot(v8_isolate, json_result));
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.", function_name);
#endif
}

Dictionary V8Runtime::set_global_json(const String &name, const Dictionary &value) {
#if defined(GODOTTSX_WITH_V8)
  const String source = "globalThis[" + JSON::stringify(name) + "] = " + dictionary_to_json(value) + "; ({ ok: true })";
#if GODOTTSX_SHIPPING
  return evaluate_checked(source, "<g>");
#else
  return evaluate_checked(source, "godottsx-v8-set-global-json.js");
#endif
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.", name);
#endif
}

Dictionary V8Runtime::set_module_sources(const String &name, const Dictionary &value) {
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  Array keys = value.keys();
  // This internal channel is deliberately not a general Variant/JSON converter.
  for (int64_t index = 0; index < keys.size(); ++index) {
    const Variant source = value[keys[index]];
    if (Variant(keys[index]).get_type() != Variant::STRING ||
        (source.get_type() != Variant::STRING &&
            source.get_type() != Variant::PACKED_BYTE_ARRAY)) {
      return set_global_json(name, value);
    }
  }
  keys.sort(); // JSON::stringify sorts these String keys before literal creation.
#if GODOTTSX_SHIPPING
  const String filename = "<g>";
#else
  const String filename = "godottsx-v8-set-global-json.js";
#endif
  last_error.clear();
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) return last_error.duplicate(true);
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  v8::Local<v8::Context> &local_context = owner_ctx.local_context;
  if (!drain_pending_jobs()) return last_error.duplicate(true);
  v8::TryCatch try_catch(v8_isolate);
  v8::ScriptOrigin origin(make_v8_string(v8_isolate, filename));
  // Keep JS global lexical lookup and sloppy assignment; never compile source data.
  v8::ScriptCompiler::Source control_source(
      v8::String::NewFromUtf8Literal(v8_isolate,
          "globalThis[name] = sources; return ({ ok: true });"), origin);
  v8::Local<v8::String> parameters[] = {
      v8::String::NewFromUtf8Literal(v8_isolate, "name"),
      v8::String::NewFromUtf8Literal(v8_isolate, "sources") };
  v8::Local<v8::Function> installer;
  if (!v8::ScriptCompiler::CompileFunction(
          local_context, &control_source, 2, parameters).ToLocal(&installer)) {
    last_error = make_exception_error("v8_script_compile_failed", try_catch, filename);
    return last_error.duplicate(true);
  }
  v8::Local<v8::Value> installed;
  bool installed_ok = false;
  {
    ScopedV8JsTurn turn_scope(typed_object_arena);
    v8::Local<v8::Object> sources = v8::Object::New(v8_isolate);
    bool properties_ok = true;
    try {
      // Conversion-local alias index, destroyed before executing any JS setter.
      // The input dictionary owns all immutable buffers throughout this loop.
      std::unordered_map<const uint8_t *, std::pair<int64_t, v8::Local<v8::String>>> texts;
      for (int64_t index = 0; index < keys.size(); ++index) {
        const String key = keys[index];
        // A String-valued __proto__ in the previous object literal is not an own key.
        if (key == "__proto__") continue;
        const v8::Local<v8::String> property = make_v8_string(v8_isolate, key);
        if (try_catch.HasCaught()) { properties_ok = false; break; }
        const Variant source = value[keys[index]];
        v8::Local<v8::String> text;
        if (source.get_type() == Variant::PACKED_BYTE_ARRAY) {
          const PackedByteArray bytes = source;
          const int64_t length = bytes.size();
          const uint8_t *data = bytes.ptr();
          const auto previous = texts.find(data);
          if (previous != texts.end() && previous->second.first == length) {
            text = previous->second.second;
          } else {
            if (length > std::numeric_limits<int>::max()) {
              v8_isolate->ThrowException(v8::Exception::RangeError(
                  v8::String::NewFromUtf8Literal(v8_isolate,
                      "JSB_MODULE_SOURCE_TOO_LONG: UTF-8 source exceeds the V8 input limit.")));
              properties_ok = false;
              break;
            }
            if (length == 0) {
              text = v8::String::Empty(v8_isolate);
            } else if (!v8::String::NewFromUtf8(v8_isolate,
                           reinterpret_cast<const char *>(data), v8::NewStringType::kNormal,
                           static_cast<int>(length)).ToLocal(&text)) {
              properties_ok = false;
              break;
            }
            texts.emplace(data, std::make_pair(length, text));
          }
        } else {
          text = make_v8_string(v8_isolate, String(source));
          if (try_catch.HasCaught()) { properties_ok = false; break; }
        }
        const v8::Maybe<bool> defined = sources->CreateDataProperty(local_context, property, text);
        if (defined.IsNothing() || !defined.FromJust()) {
          properties_ok = false;
          break;
        }
      }
    } catch (const std::bad_alloc &) {
      v8_isolate->ThrowException(v8::Exception::Error(
          v8::String::NewFromUtf8Literal(v8_isolate,
              "JSB_MODULE_SOURCE_DATA_ALLOCATION_FAILED: source aliases were not installed.")));
      properties_ok = false;
    }
    if (properties_ok) {
      v8::Local<v8::Value> arguments[] = { make_v8_string(v8_isolate, name), sources };
      installed_ok = installer->Call(local_context, local_context->Global(),
          2, arguments).ToLocal(&installed);
    }
  }
  if (!installed_ok) {
    last_error = try_catch.HasCaught()
        ? make_exception_error("v8_exception", try_catch, filename)
        : make_error("v8_exception", String("V8 module source data property could not be created."), filename);
    (void)drain_pending_jobs();
    return last_error.duplicate(true);
  }
  if (!drain_pending_jobs()) return last_error.duplicate(true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bump_descriptor_mutation_epoch();
#endif
  memory_sample_dirty = true;
  evaluation_count += 1;
  const String text = v8_string_to_godot(v8_isolate, installed);
  if (!last_error.is_empty()) return last_error.duplicate(true);
  Dictionary result;
  result["ok"] = true;
  result["value"] = text;
  result["filename"] = filename;
  return result;
#else
  return set_global_json(name, value);
#endif
}

uint32_t V8Runtime::get_cached_data_version_tag() const {
#if defined(GODOTTSX_WITH_V8)
  {
    std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
    if (!ensure_v8_platform_initialized()) {
      return 0u;
    }
  }
  return v8::ScriptCompiler::CachedDataVersionTag();
#else
  return 0u;
#endif
}

Dictionary V8Runtime::get_last_error() const {
  return last_error.duplicate(true);
}

void V8Runtime::dispatch_debug_protocol(const Dictionary &message) {
#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING
  if (inspector_session == nullptr || isolate == nullptr) {
    return;
  }
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  const String text = dictionary_to_json(message);
  InspectorStringView protocol_message(text);
  static_cast<v8_inspector::V8InspectorSession *>(inspector_session)->dispatchProtocolMessage(protocol_message.view());
#else
  (void)message;
#endif
}

void V8Runtime::run_gc() {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr) return;
  // 清理/析构也可能同步进入 JS；整个执行区间禁止关闭 session。
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (registered_lifecycle_dispatch != nullptr) {
    auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
    if (context != nullptr &&
        (typed_object_arena == nullptr || typed_object_arena->is_owner_thread())) {
      const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
      v8::Context::Scope context_scope(local_context);
      flush_pending_hookless_state_in_scope(
          v8_isolate,
          local_context,
          dispatch,
          static_cast<V8ContextGuardState *>(context_guard_state),
          true);
    }
  }
#endif
#endif
  if (typed_binding_registry != nullptr) {
    drain_v8_function_callable_cleanup(typed_binding_registry);
  }
#if defined(GODOTTSX_WITH_V8)
  if (isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->LowMemoryNotification();
  }
#endif
  if (typed_binding_registry != nullptr) {
    typed_binding_registry->native_variant_safepoint();
  }
#if defined(GODOTTSX_WITH_V8)
  if (typed_object_arena != nullptr) typed_object_arena->drain_gc_queue_at_safepoint();
#endif
  memory_sample_dirty = true;
}

Dictionary V8Runtime::evaluate_checked(
    const String &source,
    const String &filename) {
  const String value = evaluate(source, filename);
  if (!last_error.is_empty()) {
    return last_error.duplicate(true);
  }
  Dictionary result;
  result["ok"] = true;
  result["value"] = value;
  result["filename"] = filename;
  return result;
}

Dictionary V8Runtime::get_runtime_stats() const {
  Dictionary stats;
  stats["engine"] = "v8";
#if GODOTTSX_ENABLE_TEST_PROBES
  stats["exportedInstanceCacheCount"] = int64_t(exported_instance_cache_count());
#endif
  stats["initialized"] = isolate != nullptr && context != nullptr;
#if defined(GODOTTSX_WITH_V8)
  stats["version"] = String("v8 ") + String(v8::V8::GetVersion());
  {
    std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
    stats["platformLifecycle"] = v8_platform_lifecycle_status(true);
  }
#else
  Dictionary platform_lifecycle;
  platform_lifecycle["ok"] = true;
  platform_lifecycle["activeIsolateCount"] = int64_t(0);
  platform_lifecycle["lifecycle"] = "dependency_missing";
  platform_lifecycle["platformInitialized"] = false;
  stats["platformLifecycle"] = platform_lifecycle;
#endif
  stats["evaluationCount"] = int64_t(evaluation_count);
  stats["functionCallCount"] = int64_t(function_call_count);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  stats["scriptInstanceDataInputs"] = int64_t(script_instance_data_inputs);
  stats["scriptInstanceDataResults"] = int64_t(script_instance_data_results);
  stats["nativeRegistrationStatusReplies"] = int64_t(native_registration_status_replies);
  stats["nativeUnregistrationStatusReplies"] = int64_t(native_unregistration_status_replies);
  stats["scriptInstanceDebugStateInstalls"] = int64_t(script_instance_debug_state_installs);
  stats["scriptInstanceDebugSetterCompiles"] = int64_t(script_instance_debug_setter_compiles);
  stats["registeredLifecycleCalls"] = int64_t(registered_lifecycle_calls);
  stats["registeredLifecycleDeclines"] = int64_t(registered_lifecycle_declines);
  stats["consoleDrainCompiles"] = int64_t(console_drain_compiles);
  stats["consoleDrainCacheHits"] = int64_t(console_drain_cache_hits);
  stats["consoleDrainEmptyReplies"] = int64_t(console_drain_empty_replies);
  stats["consoleDrainTimeNs"] = int64_t(console_drain_time_ns);
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  Dictionary dispose_diagnostics;
  dispose_diagnostics["lastFailureStage"] = last_dispose_failure_stage;
  dispose_diagnostics["typedBindingsCallCount"] = int64_t(dispose_typed_bindings_call_count);
  dispose_diagnostics["disposeCallCount"] = int64_t(dispose_call_count);
  stats["disposeDiagnostics"] = dispose_diagnostics;
  stats["v8GcProbe"] = v8_gc_probe_snapshot(
      static_cast<const V8GcProbeState *>(gc_probe_state));
#endif
#if defined(GODOTTSX_WITH_V8)
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (typed_object_arena != nullptr && isolate != nullptr &&
      typed_object_arena->is_owner_thread() && !is_in_use()) {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    (void)typed_object_arena->drain_gc_queue_at_safepoint_fast();
  }
#endif
  stats["typedObjectArena"] = typed_object_arena == nullptr
      ? last_typed_object_arena_teardown.duplicate(true)
      : typed_object_arena->snapshot();
#else
  stats["typedObjectArena"] = last_typed_object_arena_teardown.duplicate(true);
#endif
  stats["sourceMapCount"] = source_maps.size();
  Dictionary debug_hook;
  debug_hook["enabled"] = debug_hook_enabled;
  debug_hook["eventCount"] = int64_t(debug_hook_event_count);
  debug_hook["pendingEventCount"] = int64_t(debug_hook_events.size());
  debug_hook["capacity"] = int64_t(200);
  debug_hook["engine"] = "v8";
#if !GODOTTSX_SHIPPING
  debug_hook["schemaVersion"] = "godottsx-v8-inspector-debug-hook-v1";
#endif
  debug_hook["breakpointCount"] = int64_t(debug_hook_breakpoints.size());
  debug_hook["stepMode"] = debug_hook_step_mode;
  debug_hook["sourceLineStepMode"] = debug_hook_source_line_step_mode;
  debug_hook["sourceLineStepOrigin"] = debug_hook_source_line_step_origin.duplicate(true);
  debug_hook["lastPause"] = last_debug_hook_pause.duplicate(true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (debug_hook_enabled) {
    // 负载外经既有health快照取回；不扩容、不消费或另建通知队列。
    debug_hook["protocolEvents"] = debug_hook_events.duplicate(true);
  }
#endif
  Dictionary local_variables;
  local_variables["nativeLocalsAvailable"] = true;
  local_variables["nativeLocalsCompleteness"] = "inspector-scope-chain-remote-objects";
  local_variables["commercialBlocker"] = "";
  debug_hook["localVariables"] = local_variables;
  stats["v8InspectorDebugHook"] = debug_hook;
  return stats;
}

V8Runtime::MemorySample V8Runtime::sample_memory() const {
  if (isolate == nullptr) {
    cached_memory_sample = MemorySample{};
    memory_sample_dirty = true;
    return cached_memory_sample;
  }
#if defined(GODOTTSX_WITH_V8)
  if (memory_sample_dirty || !cached_memory_sample.available) {
    MemorySample sample;
    sample.available = true;
    v8::HeapStatistics statistics;
    static_cast<v8::Isolate *>(isolate)->GetHeapStatistics(&statistics);
    sample.total_heap_size = int64_t(statistics.total_heap_size());
    sample.total_heap_size_executable = int64_t(statistics.total_heap_size_executable());
    sample.total_physical_size = int64_t(statistics.total_physical_size());
    sample.total_available_size = int64_t(statistics.total_available_size());
    sample.used_heap_size = int64_t(statistics.used_heap_size());
    sample.heap_size_limit = int64_t(statistics.heap_size_limit());
    sample.malloced_memory = int64_t(statistics.malloced_memory());
    sample.external_memory = int64_t(statistics.external_memory());
    cached_memory_sample = sample;
    memory_sample_dirty = false;
    if (++cached_memory_sample_seq == 0) cached_memory_sample_seq = 1;
  }
  return cached_memory_sample;
#else
  MemorySample sample;
  sample.available = true;
  return sample;
#endif
}

Dictionary V8Runtime::MemorySample::to_dictionary() const {
  Dictionary memory;
  memory["engine"] = "v8";
  memory["available"] = available;
  if (available) {
#if !GODOTTSX_SHIPPING
    memory["memorySchemaVersion"] = "godottsx-runtime-memory-v1";
#endif
    memory["memoryUsedSize"] = used_heap_size;
    memory["mallocSize"] = total_physical_size + malloced_memory + external_memory;
    memory["memoryUsedMetric"] = "v8.used_heap_size";
    memory["mallocMetric"] = "v8.total_physical_size+malloced_memory+external_memory";
    memory["totalHeapSize"] = total_heap_size;
    memory["totalHeapSizeExecutable"] = total_heap_size_executable;
    memory["totalPhysicalSize"] = total_physical_size;
    memory["totalAvailableSize"] = total_available_size;
    memory["usedHeapSize"] = used_heap_size;
    memory["heapSizeLimit"] = heap_size_limit;
    memory["mallocedMemory"] = malloced_memory;
    memory["externalMemory"] = external_memory;
  }
  return memory;
}

Dictionary V8Runtime::get_memory_usage() const {
  memory_sample_dirty = true;
  return sample_memory().to_dictionary();
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
bool V8Runtime::enter_fast_turn_safepoint() {
  if (typed_binding_registry != nullptr &&
      has_pending_v8_function_callable_cleanup() &&
      !drain_v8_function_callable_cleanup(typed_binding_registry)) {
    last_error = make_error(
        "v8_function_callable_safepoint_failed",
        "V8 function callable cleanup must run on the runtime owner thread.");
    return false;
  }
#if defined(GODOTTSX_WITH_V8)
  if (typed_object_arena != nullptr &&
      !typed_object_arena->refresh_js_owned_node_states_at_safepoint_fast()) {
    last_error = make_error(
        "v8_typed_node_state_safepoint_failed",
        "V8 JS-owned Node states must converge before entering JavaScript.");
    return false;
  }
  if (typed_object_arena != nullptr &&
      !typed_object_arena->drain_gc_queue_at_safepoint_deferred_native_destroy()) {
    last_error = make_error(
        "v8_typed_object_safepoint_failed",
        "V8 typed object safepoints must run on the Godot main owner thread.");
    return false;
  }
#endif
  return true;
}

bool V8Runtime::exit_fast_turn_safepoint(bool checkpoint_already_ran) {
#if defined(GODOTTSX_WITH_V8)
  if (!checkpoint_already_ran && isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->PerformMicrotaskCheckpoint();
  }
  if (typed_object_arena != nullptr && !typed_object_arena->drain_gc_queue_at_safepoint_deferred_native_destroy()) {
    last_error = make_error("v8_typed_object_safepoint_failed", "V8 typed object safepoints must run on the Godot main owner thread.");
    return false;
  }
#else
  (void)checkpoint_already_ran;
#endif
  if (typed_binding_registry != nullptr
#if defined(GODOTTSX_WITH_V8)
      && has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state)
#endif
      ) {
    typed_binding_registry->native_variant_safepoint();
  }
  if (typed_binding_registry != nullptr && has_pending_v8_function_callable_cleanup() && !drain_v8_function_callable_cleanup(typed_binding_registry)) {
    last_error = make_error("v8_function_callable_safepoint_failed", "V8 function callable cleanup must run on the runtime owner thread.");
    return false;
  }
  return true;
}
#endif

bool V8Runtime::enter_js_turn_safepoint() {
  if (typed_binding_registry != nullptr && has_pending_v8_function_callable_cleanup() && !drain_v8_function_callable_cleanup(typed_binding_registry)) {
    last_error = make_error("v8_function_callable_safepoint_failed", "V8 function callable cleanup must run on the runtime owner thread.");
    return false;
  }
#if defined(GODOTTSX_WITH_V8)
  if (typed_object_arena != nullptr && !typed_object_arena->refresh_js_owned_node_states_at_safepoint_fast()) {
    last_error = make_error("v8_typed_node_state_safepoint_failed", "V8 JS-owned Node states must converge before entering JavaScript.");
    return false;
  }
  if (typed_object_arena != nullptr && !typed_object_arena->drain_gc_queue_at_safepoint_fast()) {
    last_error = make_error("v8_typed_object_safepoint_failed", "V8 typed object safepoints must run on the Godot main owner thread.");
    return false;
  }
#endif
  if (typed_binding_registry != nullptr) typed_binding_registry->native_variant_safepoint();
  return true;
}

bool V8Runtime::exit_js_turn_safepoint(bool checkpoint_already_ran) {
#if defined(GODOTTSX_WITH_V8)
  if (!checkpoint_already_ran && isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->PerformMicrotaskCheckpoint();
  }
  if (typed_object_arena != nullptr && !typed_object_arena->drain_gc_queue_at_safepoint_fast()) {
    last_error = make_error("v8_typed_object_safepoint_failed", "V8 typed object safepoints must run on the Godot main owner thread.");
    return false;
  }
#else
  (void)checkpoint_already_ran;
#endif
  if (typed_binding_registry != nullptr) {
    typed_binding_registry->native_variant_safepoint();
  }
  if (typed_binding_registry != nullptr &&
      has_pending_v8_function_callable_cleanup() &&
      !drain_v8_function_callable_cleanup(typed_binding_registry)) {
    last_error = make_error(
        "v8_function_callable_safepoint_failed",
        "V8 function callable cleanup must run on the runtime owner thread.");
    return false;
  }
  return true;
}

bool V8Runtime::drain_pending_jobs() {
  if (!enter_js_turn_safepoint()) {
    return false;
  }
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (isolate != nullptr && context != nullptr) {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    if (v8::Isolate::GetCurrent() == v8_isolate && v8_isolate->InContext()) {
      v8::HandleScope hs(v8_isolate);
      flush_pending_hookless_state_in_scope(
          v8_isolate,
          v8_isolate->GetCurrentContext(),
          static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch),
          static_cast<V8ContextGuardState *>(context_guard_state),
          true);
    }
  }
#endif
  return exit_js_turn_safepoint();
}

bool V8Runtime::is_deferred_free_only_needed() const noexcept {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || !persistent_isolate_entered || active_v8_entry_depth != 0u) return false;
  if (typed_object_arena != nullptr &&
      (!typed_object_arena->is_owner_thread() ||
#if GODOTTSX_NATIVE_CALL_SPEED
       typed_object_arena->js_turn_journal_active_fast() ||
#endif
       typed_object_arena->has_active_external_v8_entry_fast())) {
    return false;
  }
  return v8::Isolate::GetCurrent() != static_cast<v8::Isolate *>(isolate);
#else
  return false;
#endif
}

bool V8Runtime::is_in_use() const {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr) return false;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (active_v8_entry_depth != 0u) return true;
  if (typed_object_arena != nullptr &&
      (
#if GODOTTSX_NATIVE_CALL_SPEED
       typed_object_arena->js_turn_journal_active_fast() ||
#endif
       typed_object_arena->has_active_external_v8_entry_fast())) {
    return true;
  }
  if (persistent_isolate_entered) {
    if (typed_object_arena != nullptr && !typed_object_arena->is_owner_thread()) {
      return true;
    }
    return v8::Isolate::GetCurrent() != v8_isolate;
  }
  // 查询目标 isolate 的所有 Enter，不能只比较当前 isolate（A→B 嵌套）。
  return v8_isolate->IsInUse();
#else
  return false;
#endif
}

void V8Runtime::dispose() {
  if (is_in_use()) {
#if GODOTTSX_ENABLE_TEST_PROBES
    last_dispose_failure_stage = "dispose.in-use";
#endif
    last_error = make_error("runtime_session_busy", "Cannot dispose an entered V8 isolate.");
    return;
  }
#if defined(GODOTTSX_WITH_V8)
  exit_persistent_owner_context();
  stop_cdp_server();
  shutdown_v8_worker_pool(this);
  exported_instances.reset();
  clear_compact_lifecycle_cache();
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  dispose_call_count += 1;
  last_dispose_failure_stage = "dispose.begin";
#endif
#if defined(GODOTTSX_WITH_V8)
  V8TypedObjectArena *arena_after_isolate_dispose = typed_object_arena;
#if GODOTTSX_ENABLE_TEST_PROBES
  bool isolate_dispose_completed = false;
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (registered_lifecycle_dispatch != nullptr) {
    static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch)->clear_engine_refs();
  }
#endif
  if (typed_object_arena != nullptr || typed_binding_registry != nullptr) {
#if defined(GODOTTSX_WITH_V8)
    dispose_v8_fast_vector_transform_bridge(typed_object_arena);
#endif
    if (!dispose_v8_typed_godot_bindings(
            typed_binding_registry,
            typed_object_arena)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      last_dispose_failure_stage = "dispose.typed-bindings-helper";
#endif
      last_error = make_error(
          "v8_typed_object_arena_teardown_failed",
          "V8 native signals, function callables, and typed object arena must tear down in order on the Godot main owner thread.");
      return;
    }
  }
  if (typed_object_arena != nullptr) {
    last_typed_object_arena_teardown = typed_object_arena->snapshot();
    if (!typed_object_arena->detach_for_isolate_dispose()) {
#if GODOTTSX_ENABLE_TEST_PROBES
      last_dispose_failure_stage = "dispose.arena-detach";
#endif
      last_error = make_error(
          "v8_typed_object_arena_detach_failed",
          "V8 typed object arena detach must complete before isolate disposal.");
      return;
    }
#if GODOTTSX_ENABLE_TEST_PROBES
    slot_storage_detached_before_isolate_dispose = true;
#endif
  }
#if !GODOTTSX_SHIPPING
  if (inspector != nullptr && context != nullptr && isolate != nullptr) {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    static_cast<v8_inspector::V8Inspector *>(inspector)->contextDestroyed(local_context);
  }
  if (inspector_session != nullptr) {
    delete static_cast<v8_inspector::V8InspectorSession *>(inspector_session);
  }
  if (inspector != nullptr) {
    delete static_cast<v8_inspector::V8Inspector *>(inspector);
  }
  if (inspector_channel != nullptr) {
    delete static_cast<V8InspectorChannelBridge *>(inspector_channel);
  }
  if (inspector_client != nullptr) {
    delete static_cast<V8InspectorClientBridge *>(inspector_client);
  }
#endif
  if (native_variant_wrapper_state != nullptr && isolate != nullptr) {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    if (context != nullptr) {
      v8::Local<v8::Context> local_context =
          static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
      v8::Context::Scope context_scope(local_context);
      uninstall_v8_native_container_factory(
          native_variant_wrapper_state,
          v8_isolate,
          local_context);
    }
    dispose_v8_native_variant_wrapper_state(native_variant_wrapper_state);
    native_variant_wrapper_state = nullptr;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  delete static_cast<v8::Global<v8::Function> *>(script_instance_debug_setter);
  script_instance_debug_setter = nullptr;
  delete static_cast<v8::Global<v8::Script> *>(console_drain_script);
  console_drain_script = nullptr;
#if GODOTTSX_RUNTIME_VARIANT_V8
  session_timers_pending = false;
  next_session_timer_due_ms = 0;
  safe_not_due_until_tsc = 0;
  singleton_frame_in_use = false;
  if (context_guard_state != nullptr) {
    delete static_cast<V8ContextGuardState *>(context_guard_state);
    context_guard_state = nullptr;
  }
  delete static_cast<GodotTSXTypedCallFrame *>(reusable_singleton_frame);
  reusable_singleton_frame = nullptr;
  delete static_cast<v8::Global<v8::Symbol> *>(fast_singleton_decline_symbol);
  fast_singleton_decline_symbol = nullptr;
  delete static_cast<v8::Global<v8::Function> *>(native_destroy_adapter);
  native_destroy_adapter = nullptr;
  delete static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  registered_lifecycle_dispatch = nullptr;
#endif
#endif
  if (context != nullptr && isolate != nullptr) {
    delete static_cast<v8::Global<v8::Context> *>(context);
  }
  if (isolate != nullptr) {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    if (memory_gc_epilogue_installed) {
      v8_isolate->RemoveGCEpilogueCallback(
          v8_memory_cache_gc_epilogue,
          &memory_sample_dirty);
      memory_gc_epilogue_installed = false;
    }
    cached_memory_sample = MemorySample{};
    memory_sample_dirty = true;
#if GODOTTSX_ENABLE_TEST_PROBES
    if (gc_probe_state != nullptr) {
      v8_isolate->RemoveGCPrologueCallback(
          v8_gc_probe_prologue,
          gc_probe_state);
      v8_isolate->RemoveGCEpilogueCallback(
          v8_gc_probe_epilogue,
          gc_probe_state);
    }
#endif
    if (platform != nullptr) {
      v8::platform::NotifyIsolateShutdown(static_cast<v8::Platform *>(platform), v8_isolate);
    }
    v8_isolate->Dispose();
#if GODOTTSX_ENABLE_TEST_PROBES
    delete static_cast<V8GcProbeState *>(gc_probe_state);
    gc_probe_state = nullptr;
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
    isolate_dispose_completed = true;
#endif
  }
  if (arena_after_isolate_dispose != nullptr) {
#if GODOTTSX_ENABLE_TEST_PROBES
    isolate_dispose_completed_before_slot_storage_destroy =
        isolate_dispose_completed;
#endif
    if (!destroy_v8_typed_object_arena(arena_after_isolate_dispose)) {
#if GODOTTSX_ENABLE_TEST_PROBES
      last_dispose_failure_stage = "dispose.arena-destroy";
#endif
      last_error = make_error(
          "v8_typed_object_arena_destroy_failed",
          "Detached V8 typed object arena destruction failed after isolate disposal.");
      return;
    }
    typed_object_arena = nullptr;
#if GODOTTSX_ENABLE_TEST_PROBES
    slot_storage_destroyed_after_isolate_dispose =
        isolate_dispose_completed &&
        isolate_dispose_completed_before_slot_storage_destroy;
    last_typed_object_arena_teardown[
        "slotStorageDetachedBeforeIsolateDispose"] =
        slot_storage_detached_before_isolate_dispose;
    last_typed_object_arena_teardown[
        "isolateDisposeCompletedBeforeSlotStorageDestroy"] =
        isolate_dispose_completed_before_slot_storage_destroy;
    last_typed_object_arena_teardown[
        "slotStorageDestroyedAfterIsolateDispose"] =
        slot_storage_destroyed_after_isolate_dispose;
#endif
  }
  if (allocator != nullptr) {
    delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
  }
  if (isolate_counted) {
    std::lock_guard<std::mutex> lock(g_v8_platform_mutex);
    if (g_v8_active_isolate_count > 0) {
      g_v8_active_isolate_count -= 1; v8_sync_live_isolate_count(g_v8_active_isolate_count);
    }
  }
#endif
  context = nullptr;
  isolate = nullptr;
  platform = nullptr;
  allocator = nullptr;
  isolate_counted = false;
  typed_binding_registry = nullptr;
  inspector_client = nullptr;
  inspector_channel = nullptr;
  inspector = nullptr;
  inspector_session = nullptr;
  native_variant_wrapper_state = nullptr;
  typed_object_arena = nullptr;
  last_error.clear();
  source_maps.clear();
  debug_hook_enabled = false;
  debug_hook_events.clear();
  debug_hook_event_count = 0;
  debug_hook_breakpoints.clear();
  debug_hook_script_urls.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_turn_counted_breakpoints.clear();
  last_debug_hook_pause.clear();
#if GODOTTSX_ENABLE_TEST_PROBES
  last_dispose_failure_stage = "dispose.success";
#endif
}

Dictionary V8Runtime::make_error(const String &code, const String &message, const String &filename) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["message"] = message;
  error["filename"] = filename;
  error["engine"] = "v8";
  return error;
}

#if defined(GODOTTSX_WITH_V8)
Dictionary V8Runtime::make_exception_error(
    const String &code, const v8::TryCatch &caught, const String &filename) const {
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  const v8::Local<v8::Value> exception = caught.Exception();
  Dictionary error = make_error(code, v8_string_to_godot(v8_isolate, exception), filename);
  if (exception.IsEmpty()) return error;

  // 只在既有失败分支、原HandleScope／Context Scope仍有效时读取保存的栈。
  // GetStackTrace不访问error.stack或Error.prepareStackTrace，不执行用户JS。
  Array frames;
  String stack = String(error.get("message", ""));
  const String k_source_path = JSB_OBF_GD_STR("sourcePath", 0x55a2b305u);
  const v8::Local<v8::StackTrace> trace = v8::Exception::GetStackTrace(exception);
  const int count = trace.IsEmpty() ? 0 : std::min(trace->GetFrameCount(), 16);
  for (int index = 0; index < count; index += 1) {
    const v8::Local<v8::StackFrame> frame = trace->GetFrame(v8_isolate, index);
    Dictionary location;
    location[k_source_path] = v8_string_to_godot(v8_isolate, frame->GetScriptNameOrSourceURL());
    location["line"] = int64_t(frame->GetLineNumber());
    location["column"] = int64_t(frame->GetColumn());
    location["functionName"] = v8_string_to_godot(v8_isolate, frame->GetFunctionName());
    location["function"] = location["functionName"];
    frames.push_back(apply_source_map(location));
    stack += String("\n    at ") + String(location["functionName"]) + String(" (") +
        String(location[k_source_path]) + String(":") + String::num_int64(int64_t(location["line"])) +
        String(":") + String::num_int64(int64_t(location["column"])) + String(")");
  }
  // SyntaxError等无保存栈时，仅保留Message给出的真实生成位置。
  if (frames.is_empty()) {
    const v8::Local<v8::Message> message = caught.Message();
    if (!message.IsEmpty()) {
      const v8::Local<v8::Context> local_context = v8_isolate->GetCurrentContext();
      const int line = message->GetLineNumber(local_context).FromMaybe(0);
      const v8::Local<v8::Value> resource = message->GetScriptResourceName();
      const String source = resource.IsEmpty() || resource->IsNullOrUndefined()
          ? String() : v8_string_to_godot(v8_isolate, resource);
      if (line > 0 && !source.is_empty()) {
        Dictionary location;
        location[k_source_path] = source;
        location["line"] = int64_t(line);
        location["column"] = int64_t(message->GetStartColumn(local_context).FromMaybe(-1) + 1);
        location["locationOnly"] = true;
        frames.push_back(apply_source_map(location));
      }
    }
  }
  error["stack"] = stack;
  error["stackFrames"] = frames;
  if (!frames.is_empty()) {
    const Dictionary first = frames[0];
    if (first.has(k_source_path)) error[k_source_path] = first[k_source_path];
    for (const char *key : {"sourceMapIdentity", "line", "column"}) {
      if (first.has(key)) error[key] = first[key];
    }
  }
  return error;
}
#endif

String V8Runtime::dictionary_to_json(const Dictionary &value) const { return JSON::stringify(value); }

Dictionary V8Runtime::json_to_dictionary(const String &value) const {
  Variant parsed = JSON::parse_string(value);
  if (parsed.get_type() == Variant::DICTIONARY) return parsed;
  Dictionary wrapped;
  wrapped["value"] = parsed;
  return wrapped;
}

} // namespace godot
