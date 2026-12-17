#include "native_godot_variant_codec.h"
#include "godottsx_bundle_crypto.h"

#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <cstring>

namespace godot {

namespace {

String get_string(const Dictionary &dictionary, const String &key, const String &fallback = String()) {
  return String(dictionary.get(key, fallback));
}

real_t get_real(const Dictionary &dictionary, const String &key, real_t fallback = 0.0) {
  return static_cast<real_t>(double(Variant(dictionary.get(key, fallback))));
}

int32_t get_int(const Dictionary &dictionary, const String &key, int32_t fallback = 0) {
  return static_cast<int32_t>(int64_t(Variant(dictionary.get(key, fallback))));
}

bool get_bool(const Dictionary &dictionary, const String &key, bool fallback = false) {
  return bool(Variant(dictionary.get(key, fallback)));
}

Dictionary encoded_vector2(real_t x, real_t y) {
  Dictionary encoded;
  encoded["__godotType"] = "Vector2";
  encoded["x"] = x;
  encoded["y"] = y;
  return encoded;
}

Dictionary encoded_vector2i(int32_t x, int32_t y) {
  Dictionary encoded;
  encoded["__godotType"] = "Vector2i";
  encoded["x"] = x;
  encoded["y"] = y;
  return encoded;
}

Dictionary encoded_vector3(real_t x, real_t y, real_t z) {
  Dictionary encoded;
  encoded["__godotType"] = "Vector3";
  encoded["x"] = x;
  encoded["y"] = y;
  encoded["z"] = z;
  return encoded;
}

Dictionary encoded_vector4(real_t x, real_t y, real_t z, real_t w) {
  Dictionary encoded;
  encoded["__godotType"] = "Vector4";
  encoded["x"] = x;
  encoded["y"] = y;
  encoded["z"] = z;
  encoded["w"] = w;
  return encoded;
}

Vector2 decode_vector2_value(const Variant &value, const Vector2 &fallback = Vector2()) {
  if (value.get_type() != Variant::VECTOR2) {
    return fallback;
  }
  return Vector2(value);
}

Vector2i decode_vector2i_value(const Variant &value, const Vector2i &fallback = Vector2i()) {
  if (value.get_type() != Variant::VECTOR2I) {
    return fallback;
  }
  return Vector2i(value);
}

Vector3 decode_vector3_value(const Variant &value, const Vector3 &fallback = Vector3()) {
  if (value.get_type() != Variant::VECTOR3) {
    return fallback;
  }
  return Vector3(value);
}

Vector4 decode_vector4_value(const Variant &value, const Vector4 &fallback = Vector4()) {
  if (value.get_type() != Variant::VECTOR4) {
    return fallback;
  }
  return Vector4(value);
}

Object *object_from_variant(const Variant &value) {
  if (value.get_type() != Variant::OBJECT) {
    return nullptr;
  }
  Object *object = value;
  return object;
}

} // namespace

Variant NativeGodotVariantCodec::encode_variant(const Variant &value) {
  switch (value.get_type()) {
    case Variant::VECTOR2: {
      const Vector2 vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector2";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      return encoded;
    }
    case Variant::VECTOR2I: {
      const Vector2i vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector2i";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      return encoded;
    }
    case Variant::VECTOR3: {
      const Vector3 vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector3";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      encoded["z"] = vector.z;
      return encoded;
    }
    case Variant::VECTOR3I: {
      const Vector3i vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector3i";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      encoded["z"] = vector.z;
      return encoded;
    }
    case Variant::VECTOR4: {
      const Vector4 vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector4";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      encoded["z"] = vector.z;
      encoded["w"] = vector.w;
      return encoded;
    }
    case Variant::VECTOR4I: {
      const Vector4i vector = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector4i";
      encoded["x"] = vector.x;
      encoded["y"] = vector.y;
      encoded["z"] = vector.z;
      encoded["w"] = vector.w;
      return encoded;
    }
    case Variant::RECT2: {
      const Rect2 rect = value;
      Dictionary encoded;
      encoded["__godotType"] = "Rect2";
      encoded["position"] = encode_variant(rect.position);
      encoded["size"] = encode_variant(rect.size);
      return encoded;
    }
    case Variant::RECT2I: {
      const Rect2i rect = value;
      Dictionary encoded;
      encoded["__godotType"] = "Rect2i";
      encoded["position"] = encode_variant(rect.position);
      encoded["size"] = encode_variant(rect.size);
      return encoded;
    }
    case Variant::AABB: {
      const AABB aabb = value;
      Dictionary encoded;
      encoded["__godotType"] = "AABB";
      encoded["position"] = encode_variant(aabb.position);
      encoded["size"] = encode_variant(aabb.size);
      return encoded;
    }
    case Variant::COLOR: {
      const Color color = value;
      Dictionary encoded;
      encoded["__godotType"] = "Color";
      encoded["r"] = color.r;
      encoded["g"] = color.g;
      encoded["b"] = color.b;
      encoded["a"] = color.a;
      return encoded;
    }
    case Variant::QUATERNION: {
      const Quaternion quaternion = value;
      Dictionary encoded;
      encoded["__godotType"] = "Quaternion";
      encoded["x"] = quaternion.x;
      encoded["y"] = quaternion.y;
      encoded["z"] = quaternion.z;
      encoded["w"] = quaternion.w;
      return encoded;
    }
    case Variant::PLANE: {
      const Plane plane = value;
      Dictionary encoded;
      encoded["__godotType"] = "Plane";
      encoded["normal"] = encode_variant(plane.normal);
      encoded["d"] = plane.d;
      return encoded;
    }
    case Variant::BASIS: {
      const Basis basis = value;
      Dictionary encoded;
      encoded["__godotType"] = "Basis";
      encoded["x"] = encode_variant(basis.get_column(0));
      encoded["y"] = encode_variant(basis.get_column(1));
      encoded["z"] = encode_variant(basis.get_column(2));
      return encoded;
    }
    case Variant::TRANSFORM2D: {
      const Transform2D transform = value;
      Dictionary encoded;
      encoded["__godotType"] = "Transform2D";
      encoded["x"] = encode_variant(transform[0]);
      encoded["y"] = encode_variant(transform[1]);
      encoded["origin"] = encode_variant(transform.get_origin());
      return encoded;
    }
    case Variant::TRANSFORM3D: {
      const Transform3D transform = value;
      Dictionary encoded;
      encoded["__godotType"] = "Transform3D";
      encoded["basis"] = encode_variant(transform.basis);
      encoded["origin"] = encode_variant(transform.origin);
      return encoded;
    }
    case Variant::PROJECTION: {
      const Projection projection = value;
      Dictionary encoded;
      encoded["__godotType"] = "Projection";
      encoded["x"] = encode_variant(projection[0]);
      encoded["y"] = encode_variant(projection[1]);
      encoded["z"] = encode_variant(projection[2]);
      encoded["w"] = encode_variant(projection[3]);
      return encoded;
    }
    case Variant::RID: {
      const RID rid = value;
      Dictionary encoded;
      encoded["__godotType"] = "RID";
      encoded["id"] = rid.get_id();
      encoded["valid"] = rid.is_valid();
      return encoded;
    }
    case Variant::CALLABLE: {
      const Callable callable = value;
      Dictionary encoded;
      encoded["__godotType"] = "Callable";
      encoded["method"] = String(callable.get_method());
      encoded["objectId"] = callable.get_object_id();
      encoded["custom"] = callable.is_custom();
      Object *callable_object = callable.get_object();
      if (callable_object != nullptr) {
        encoded["target"] = encode_variant(callable_object);
      }
      return encoded;
    }
    case Variant::SIGNAL: {
      const Signal signal = value;
      Dictionary encoded;
      encoded["__godotType"] = "Signal";
      encoded[JSB_OBF_GD_STR("signalName", 0x53a2b301u)] = String(signal.get_name());
      encoded["objectId"] = signal.get_object_id();
      Object *signal_object = signal.get_object();
      if (signal_object != nullptr) {
        encoded["target"] = encode_variant(signal_object);
      }
      return encoded;
    }
    case Variant::OBJECT: {
      Object *object = object_from_variant(value);
      if (object == nullptr) {
        return Variant();
      }
      return make_error(
          "typed_object_path_required",
          "Godot Object values must use the typed object binding path.");
    }
    case Variant::ARRAY:
      return encode_array(value);
    case Variant::DICTIONARY:
      return encode_dictionary(value);
    default:
      return value;
  }
}

Variant NativeGodotVariantCodec::decode_variant(const Variant &value) {
  if (value.get_type() == Variant::ARRAY) {
    return decode_array(value);
  }

  if (value.get_type() != Variant::DICTIONARY) {
    return value;
  }

  const Dictionary dict = value;
  const String godot_type = get_string(dict, "__godotType");

  if (godot_type == "Vector2") {
    return Vector2(get_real(dict, "x"), get_real(dict, "y"));
  }
  if (godot_type == "Vector2i") {
    return Vector2i(get_int(dict, "x"), get_int(dict, "y"));
  }
  if (godot_type == "Vector3") {
    return Vector3(get_real(dict, "x"), get_real(dict, "y"), get_real(dict, "z"));
  }
  if (godot_type == "Vector3i") {
    return Vector3i(get_int(dict, "x"), get_int(dict, "y"), get_int(dict, "z"));
  }
  if (godot_type == "Vector4") {
    return Vector4(get_real(dict, "x"), get_real(dict, "y"), get_real(dict, "z"), get_real(dict, "w"));
  }
  if (godot_type == "Vector4i") {
    return Vector4i(get_int(dict, "x"), get_int(dict, "y"), get_int(dict, "z"), get_int(dict, "w"));
  }
  if (godot_type == "Rect2") {
    const Variant position = decode_variant(dict.get("position", encoded_vector2(0.0, 0.0)));
    const Variant size = decode_variant(dict.get("size", encoded_vector2(0.0, 0.0)));
    return Rect2(decode_vector2_value(position), decode_vector2_value(size));
  }
  if (godot_type == "Rect2i") {
    const Variant position = decode_variant(dict.get("position", encoded_vector2i(0, 0)));
    const Variant size = decode_variant(dict.get("size", encoded_vector2i(0, 0)));
    return Rect2i(decode_vector2i_value(position), decode_vector2i_value(size));
  }
  if (godot_type == "AABB") {
    const Variant position = decode_variant(dict.get("position", encoded_vector3(0.0, 0.0, 0.0)));
    const Variant size = decode_variant(dict.get("size", encoded_vector3(0.0, 0.0, 0.0)));
    return AABB(decode_vector3_value(position), decode_vector3_value(size));
  }
  if (godot_type == "Color") {
    return Color(get_real(dict, "r"), get_real(dict, "g"), get_real(dict, "b"), get_real(dict, "a", 1.0));
  }
  if (godot_type == "Quaternion") {
    return Quaternion(get_real(dict, "x"), get_real(dict, "y"), get_real(dict, "z"), get_real(dict, "w", 1.0));
  }
  if (godot_type == "Plane") {
    const Variant normal = decode_variant(dict.get("normal", encoded_vector3(0.0, 1.0, 0.0)));
    return Plane(decode_vector3_value(normal, Vector3(0.0, 1.0, 0.0)), get_real(dict, "d"));
  }
  if (godot_type == "Basis") {
    const Variant x = decode_variant(dict.get("x", encoded_vector3(1.0, 0.0, 0.0)));
    const Variant y = decode_variant(dict.get("y", encoded_vector3(0.0, 1.0, 0.0)));
    const Variant z = decode_variant(dict.get("z", encoded_vector3(0.0, 0.0, 1.0)));
    return Basis(
        decode_vector3_value(x, Vector3(1.0, 0.0, 0.0)),
        decode_vector3_value(y, Vector3(0.0, 1.0, 0.0)),
        decode_vector3_value(z, Vector3(0.0, 0.0, 1.0)));
  }
  if (godot_type == "Transform2D") {
    const Variant x = decode_variant(dict.get("x", encoded_vector2(1.0, 0.0)));
    const Variant y = decode_variant(dict.get("y", encoded_vector2(0.0, 1.0)));
    const Variant origin = decode_variant(dict.get("origin", encoded_vector2(0.0, 0.0)));
    return Transform2D(
        decode_vector2_value(x, Vector2(1.0, 0.0)),
        decode_vector2_value(y, Vector2(0.0, 1.0)),
        decode_vector2_value(origin, Vector2(0.0, 0.0)));
  }
  if (godot_type == "Transform3D") {
    Dictionary default_basis;
    default_basis["__godotType"] = "Basis";
    const Variant basis = decode_variant(dict.get("basis", default_basis));
    const Variant origin = decode_variant(dict.get("origin", encoded_vector3(0.0, 0.0, 0.0)));
    const Basis decoded_basis = basis.get_type() == Variant::BASIS ? Basis(basis) : Basis();
    return Transform3D(decoded_basis, decode_vector3_value(origin, Vector3(0.0, 0.0, 0.0)));
  }
  if (godot_type == "Projection") {
    const Variant x = decode_variant(dict.get("x", encoded_vector4(1.0, 0.0, 0.0, 0.0)));
    const Variant y = decode_variant(dict.get("y", encoded_vector4(0.0, 1.0, 0.0, 0.0)));
    const Variant z = decode_variant(dict.get("z", encoded_vector4(0.0, 0.0, 1.0, 0.0)));
    const Variant w = decode_variant(dict.get("w", encoded_vector4(0.0, 0.0, 0.0, 1.0)));
    return Projection(
        decode_vector4_value(x, Vector4(1.0, 0.0, 0.0, 0.0)),
        decode_vector4_value(y, Vector4(0.0, 1.0, 0.0, 0.0)),
        decode_vector4_value(z, Vector4(0.0, 0.0, 1.0, 0.0)),
        decode_vector4_value(w, Vector4(0.0, 0.0, 0.0, 1.0)));
  }
  if (godot_type == "RID") {
    return RID();
  }
  if (godot_type == "Callable") {
    const Variant target_variant = decode_variant(dict.get("target", Variant()));
    Object *target = object_from_variant(target_variant);
    const String method = get_string(dict, "method");
    if (target != nullptr && !method.is_empty()) {
      return Callable(target, StringName(method));
    }
    return Callable();
  }
  if (godot_type == "Signal") {
    const Variant target_variant = decode_variant(dict.get("target", Variant()));
    Object *target = object_from_variant(target_variant);
    const String signal_name = get_string(dict, JSB_OBF_GD_STR("signalName", 0x53a2b301u));
    if (target != nullptr && !signal_name.is_empty()) {
      return Signal(target, StringName(signal_name));
    }
    return Signal();
  }
  return decode_dictionary(dict);
}

Dictionary NativeGodotVariantCodec::make_error(const String &code, const String &message) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["error"] = code;
  error["message"] = message;
  return error;
}

Dictionary NativeGodotVariantCodec::encode_dictionary(const Dictionary &value) {
  Dictionary encoded;
  const Array keys = value.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys.get(index);
    encoded[key] = encode_variant(value[key]);
  }
  return encoded;
}

Array NativeGodotVariantCodec::encode_array(const Array &value) {
  Array encoded;
  for (int64_t index = 0; index < value.size(); index += 1) {
    encoded.append(encode_variant(value.get(index)));
  }
  return encoded;
}

Dictionary NativeGodotVariantCodec::decode_dictionary(const Dictionary &value) {
  Dictionary decoded;
  const Array keys = value.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys.get(index);
    decoded[key] = decode_variant(value[key]);
  }
  return decoded;
}

Array NativeGodotVariantCodec::decode_array(const Array &value) {
  Array decoded;
  for (int64_t index = 0; index < value.size(); index += 1) {
    decoded.append(decode_variant(value.get(index)));
  }
  return decoded;
}

namespace {

inline void bin_write_u8(std::vector<uint8_t> &out, uint8_t v) {
  out.push_back(v);
}

inline void bin_write_u32(std::vector<uint8_t> &out, uint32_t v) {
  const size_t off = out.size();
  out.resize(off + 4);
  std::memcpy(out.data() + off, &v, 4);
}

inline void bin_write_i32(std::vector<uint8_t> &out, int32_t v) {
  const size_t off = out.size();
  out.resize(off + 4);
  std::memcpy(out.data() + off, &v, 4);
}

inline void bin_write_i64(std::vector<uint8_t> &out, int64_t v) {
  const size_t off = out.size();
  out.resize(off + 8);
  std::memcpy(out.data() + off, &v, 8);
}

inline void bin_write_u64(std::vector<uint8_t> &out, uint64_t v) {
  const size_t off = out.size();
  out.resize(off + 8);
  std::memcpy(out.data() + off, &v, 8);
}

inline void bin_write_f64(std::vector<uint8_t> &out, double v) {
  const size_t off = out.size();
  out.resize(off + 8);
  std::memcpy(out.data() + off, &v, 8);
}

inline void bin_write_bytes(std::vector<uint8_t> &out, const void *src, size_t n) {
  if (n == 0 || src == nullptr) return;
  const size_t off = out.size();
  out.resize(off + n);
  std::memcpy(out.data() + off, src, n);
}

} // namespace

void NativeGodotVariantCodec::append_binary_string(std::vector<uint8_t> &out, const String &text) {
  const int64_t len = text.length();
  if (len <= 0) {
    bin_write_u32(out, 0u);
    return;
  }
  const char32_t *chars = text.ptr();
  if (chars != nullptr) {
    bool all_ascii = true;
    for (int64_t i = 0; i < len; ++i) {
      if (chars[i] >= 0x80u) {
        all_ascii = false;
        break;
      }
    }
    if (all_ascii) {
      bin_write_u32(out, static_cast<uint32_t>(len));
      const size_t off = out.size();
      out.resize(off + static_cast<size_t>(len));
      uint8_t *dst = out.data() + off;
      for (int64_t i = 0; i < len; ++i) {
        dst[i] = static_cast<uint8_t>(chars[i]);
      }
      return;
    }
  }
  const CharString utf8 = text.utf8();
  const uint32_t byte_len = utf8.length() > 0 ? static_cast<uint32_t>(utf8.length()) : 0u;
  bin_write_u32(out, byte_len);
  bin_write_bytes(out, utf8.get_data(), byte_len);
}

void NativeGodotVariantCodec::append_binary_variant(
    std::vector<uint8_t> &out,
    const Variant &value,
    BinaryObjectResolver object_resolver,
    void *object_ctx,
    int depth) {
  if (depth > 12) {
    bin_write_u8(out, BIN_NIL);
    return;
  }
  switch (value.get_type()) {
    case Variant::NIL:
      bin_write_u8(out, BIN_NIL);
      return;
    case Variant::BOOL:
      bin_write_u8(out, BIN_BOOL);
      bin_write_u8(out, static_cast<bool>(value) ? 1u : 0u);
      return;
    case Variant::INT:
      bin_write_u8(out, BIN_INT64);
      bin_write_i64(out, static_cast<int64_t>(value));
      return;
    case Variant::FLOAT:
      bin_write_u8(out, BIN_FLOAT64);
      bin_write_f64(out, static_cast<double>(value));
      return;
    case Variant::STRING:
    case Variant::STRING_NAME:
    case Variant::NODE_PATH:
      bin_write_u8(out, BIN_STRING);
      append_binary_string(out, String(value));
      return;
    case Variant::OBJECT: {
      Object *obj = value;
      BinaryObjectInfo info;
      if (obj == nullptr || object_resolver == nullptr || !object_resolver(obj, object_ctx, &info) || info.handle == 0) {
        bin_write_u8(out, BIN_NIL);
        return;
      }
      bin_write_u8(out, BIN_OBJECT);
      bin_write_u32(out, info.class_id);
      bin_write_u32(out, static_cast<uint32_t>(info.handle & 0xFFFFFFFFull));
      bin_write_u32(out, static_cast<uint32_t>(info.handle >> 32u));
      bin_write_u8(out, info.ref_counted ? 1u : 0u);
      return;
    }
    case Variant::VECTOR2: {
      const Vector2 v = value;
      bin_write_u8(out, BIN_VECTOR2);
      bin_write_f64(out, static_cast<double>(v.x));
      bin_write_f64(out, static_cast<double>(v.y));
      return;
    }
    case Variant::VECTOR2I: {
      const Vector2i v = value;
      bin_write_u8(out, BIN_VECTOR2I);
      bin_write_i32(out, v.x);
      bin_write_i32(out, v.y);
      return;
    }
    case Variant::VECTOR3: {
      const Vector3 v = value;
      bin_write_u8(out, BIN_VECTOR3);
      bin_write_f64(out, static_cast<double>(v.x));
      bin_write_f64(out, static_cast<double>(v.y));
      bin_write_f64(out, static_cast<double>(v.z));
      return;
    }
    case Variant::VECTOR3I: {
      const Vector3i v = value;
      bin_write_u8(out, BIN_VECTOR3I);
      bin_write_i32(out, v.x);
      bin_write_i32(out, v.y);
      bin_write_i32(out, v.z);
      return;
    }
    case Variant::VECTOR4: {
      const Vector4 v = value;
      bin_write_u8(out, BIN_VECTOR4);
      bin_write_f64(out, static_cast<double>(v.x));
      bin_write_f64(out, static_cast<double>(v.y));
      bin_write_f64(out, static_cast<double>(v.z));
      bin_write_f64(out, static_cast<double>(v.w));
      return;
    }
    case Variant::VECTOR4I: {
      const Vector4i v = value;
      bin_write_u8(out, BIN_VECTOR4I);
      bin_write_i32(out, v.x);
      bin_write_i32(out, v.y);
      bin_write_i32(out, v.z);
      bin_write_i32(out, v.w);
      return;
    }
    case Variant::RECT2: {
      const Rect2 r = value;
      bin_write_u8(out, BIN_RECT2);
      bin_write_f64(out, static_cast<double>(r.position.x));
      bin_write_f64(out, static_cast<double>(r.position.y));
      bin_write_f64(out, static_cast<double>(r.size.x));
      bin_write_f64(out, static_cast<double>(r.size.y));
      return;
    }
    case Variant::RECT2I: {
      const Rect2i r = value;
      bin_write_u8(out, BIN_RECT2I);
      bin_write_i32(out, r.position.x);
      bin_write_i32(out, r.position.y);
      bin_write_i32(out, r.size.x);
      bin_write_i32(out, r.size.y);
      return;
    }
    case Variant::COLOR: {
      const Color c = value;
      bin_write_u8(out, BIN_COLOR);
      bin_write_f64(out, static_cast<double>(c.r));
      bin_write_f64(out, static_cast<double>(c.g));
      bin_write_f64(out, static_cast<double>(c.b));
      bin_write_f64(out, static_cast<double>(c.a));
      return;
    }
    case Variant::QUATERNION: {
      const Quaternion q = value;
      bin_write_u8(out, BIN_QUATERNION);
      bin_write_f64(out, static_cast<double>(q.x));
      bin_write_f64(out, static_cast<double>(q.y));
      bin_write_f64(out, static_cast<double>(q.z));
      bin_write_f64(out, static_cast<double>(q.w));
      return;
    }
    case Variant::AABB: {
      const AABB a = value;
      bin_write_u8(out, BIN_AABB);
      bin_write_f64(out, static_cast<double>(a.position.x));
      bin_write_f64(out, static_cast<double>(a.position.y));
      bin_write_f64(out, static_cast<double>(a.position.z));
      bin_write_f64(out, static_cast<double>(a.size.x));
      bin_write_f64(out, static_cast<double>(a.size.y));
      bin_write_f64(out, static_cast<double>(a.size.z));
      return;
    }
    case Variant::PLANE: {
      const Plane p = value;
      bin_write_u8(out, BIN_PLANE);
      bin_write_f64(out, static_cast<double>(p.normal.x));
      bin_write_f64(out, static_cast<double>(p.normal.y));
      bin_write_f64(out, static_cast<double>(p.normal.z));
      bin_write_f64(out, static_cast<double>(p.d));
      return;
    }
    case Variant::BASIS: {
      const Basis b = value;
      const Vector3 c0 = b.get_column(0);
      const Vector3 c1 = b.get_column(1);
      const Vector3 c2 = b.get_column(2);
      bin_write_u8(out, BIN_BASIS);
      bin_write_f64(out, static_cast<double>(c0.x));
      bin_write_f64(out, static_cast<double>(c0.y));
      bin_write_f64(out, static_cast<double>(c0.z));
      bin_write_f64(out, static_cast<double>(c1.x));
      bin_write_f64(out, static_cast<double>(c1.y));
      bin_write_f64(out, static_cast<double>(c1.z));
      bin_write_f64(out, static_cast<double>(c2.x));
      bin_write_f64(out, static_cast<double>(c2.y));
      bin_write_f64(out, static_cast<double>(c2.z));
      return;
    }
    case Variant::TRANSFORM2D: {
      const Transform2D t = value;
      const Vector2 o = t.get_origin();
      bin_write_u8(out, BIN_TRANSFORM2D);
      bin_write_f64(out, static_cast<double>(t[0].x));
      bin_write_f64(out, static_cast<double>(t[0].y));
      bin_write_f64(out, static_cast<double>(t[1].x));
      bin_write_f64(out, static_cast<double>(t[1].y));
      bin_write_f64(out, static_cast<double>(o.x));
      bin_write_f64(out, static_cast<double>(o.y));
      return;
    }
    case Variant::TRANSFORM3D: {
      const Transform3D t = value;
      const Vector3 c0 = t.basis.get_column(0);
      const Vector3 c1 = t.basis.get_column(1);
      const Vector3 c2 = t.basis.get_column(2);
      bin_write_u8(out, BIN_TRANSFORM3D);
      bin_write_f64(out, static_cast<double>(c0.x));
      bin_write_f64(out, static_cast<double>(c0.y));
      bin_write_f64(out, static_cast<double>(c0.z));
      bin_write_f64(out, static_cast<double>(c1.x));
      bin_write_f64(out, static_cast<double>(c1.y));
      bin_write_f64(out, static_cast<double>(c1.z));
      bin_write_f64(out, static_cast<double>(c2.x));
      bin_write_f64(out, static_cast<double>(c2.y));
      bin_write_f64(out, static_cast<double>(c2.z));
      bin_write_f64(out, static_cast<double>(t.origin.x));
      bin_write_f64(out, static_cast<double>(t.origin.y));
      bin_write_f64(out, static_cast<double>(t.origin.z));
      return;
    }
    case Variant::PROJECTION: {
      const Projection pr = value;
      bin_write_u8(out, BIN_PROJECTION);
      for (int col = 0; col < 4; ++col) {
        const Vector4 v = pr[col];
        bin_write_f64(out, static_cast<double>(v.x));
        bin_write_f64(out, static_cast<double>(v.y));
        bin_write_f64(out, static_cast<double>(v.z));
        bin_write_f64(out, static_cast<double>(v.w));
      }
      return;
    }
    case Variant::RID: {
      const RID rid = value;
      bin_write_u8(out, BIN_RID);
      bin_write_u64(out, static_cast<uint64_t>(rid.get_id()));
      bin_write_u8(out, rid.is_valid() ? 1u : 0u);
      return;
    }
    case Variant::CALLABLE: {
      const Callable cb = value;
      Object *cb_obj = cb.get_object();
      bin_write_u8(out, BIN_CALLABLE);
      if (cb_obj != nullptr) {
        bin_write_u8(out, 1u);
        append_binary_variant(out, Variant(cb_obj), object_resolver, object_ctx, depth + 1);
      } else {
        bin_write_u8(out, 0u);
      }
      append_binary_string(out, String(cb.get_method()));
      return;
    }
    case Variant::SIGNAL: {
      const Signal sig = value;
      Object *sig_obj = sig.get_object();
      bin_write_u8(out, BIN_SIGNAL);
      if (sig_obj != nullptr) {
        bin_write_u8(out, 1u);
        append_binary_variant(out, Variant(sig_obj), object_resolver, object_ctx, depth + 1);
      } else {
        bin_write_u8(out, 0u);
      }
      append_binary_string(out, String(sig.get_name()));
      return;
    }
    case Variant::ARRAY: {
      const Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        append_binary_variant(out, src[static_cast<int64_t>(i)], object_resolver, object_ctx, depth + 1);
      }
      return;
    }
    case Variant::DICTIONARY: {
      const Dictionary src = value;
      const Array keys = src.keys();
      const uint32_t count = keys.size() > 0 ? static_cast<uint32_t>(keys.size()) : 0u;
      bin_write_u8(out, BIN_DICTIONARY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        const Variant k = keys[static_cast<int64_t>(i)];
        append_binary_string(out, String(k));
        append_binary_variant(out, src[k], object_resolver, object_ctx, depth + 1);
      }
      return;
    }
    case Variant::PACKED_BYTE_ARRAY: {
      const PackedByteArray src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_BYTE_ARRAY);
      bin_write_u32(out, count);
      bin_write_bytes(out, src.ptr(), count);
      return;
    }
    case Variant::PACKED_INT32_ARRAY: {
      const PackedInt32Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_INT32_ARRAY);
      bin_write_u32(out, count);
      bin_write_bytes(out, src.ptr(), static_cast<size_t>(count) * 4u);
      return;
    }
    case Variant::PACKED_INT64_ARRAY: {
      const PackedInt64Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_INT64_ARRAY);
      bin_write_u32(out, count);
      bin_write_bytes(out, src.ptr(), static_cast<size_t>(count) * 8u);
      return;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      const PackedFloat32Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_FLOAT32_ARRAY);
      bin_write_u32(out, count);
      bin_write_bytes(out, src.ptr(), static_cast<size_t>(count) * 4u);
      return;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      const PackedFloat64Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_FLOAT64_ARRAY);
      bin_write_u32(out, count);
      bin_write_bytes(out, src.ptr(), static_cast<size_t>(count) * 8u);
      return;
    }
    case Variant::PACKED_STRING_ARRAY: {
      const PackedStringArray src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_STRING_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        append_binary_string(out, src[static_cast<int64_t>(i)]);
      }
      return;
    }
    case Variant::PACKED_VECTOR2_ARRAY: {
      const PackedVector2Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_VECTOR2_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        const Vector2 v = src[static_cast<int64_t>(i)];
        bin_write_f64(out, static_cast<double>(v.x));
        bin_write_f64(out, static_cast<double>(v.y));
      }
      return;
    }
    case Variant::PACKED_VECTOR3_ARRAY: {
      const PackedVector3Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_VECTOR3_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        const Vector3 v = src[static_cast<int64_t>(i)];
        bin_write_f64(out, static_cast<double>(v.x));
        bin_write_f64(out, static_cast<double>(v.y));
        bin_write_f64(out, static_cast<double>(v.z));
      }
      return;
    }
    case Variant::PACKED_COLOR_ARRAY: {
      const PackedColorArray src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_COLOR_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        const Color c = src[static_cast<int64_t>(i)];
        bin_write_f64(out, static_cast<double>(c.r));
        bin_write_f64(out, static_cast<double>(c.g));
        bin_write_f64(out, static_cast<double>(c.b));
        bin_write_f64(out, static_cast<double>(c.a));
      }
      return;
    }
    case Variant::PACKED_VECTOR4_ARRAY: {
      const PackedVector4Array src = value;
      const uint32_t count = src.size() > 0 ? static_cast<uint32_t>(src.size()) : 0u;
      bin_write_u8(out, BIN_PACKED_VECTOR4_ARRAY);
      bin_write_u32(out, count);
      for (uint32_t i = 0; i < count; ++i) {
        const Vector4 v = src[static_cast<int64_t>(i)];
        bin_write_f64(out, static_cast<double>(v.x));
        bin_write_f64(out, static_cast<double>(v.y));
        bin_write_f64(out, static_cast<double>(v.z));
        bin_write_f64(out, static_cast<double>(v.w));
      }
      return;
    }
    default: {
      const Variant encoded = encode_variant(value);
      bin_write_u8(out, BIN_JSON_FALLBACK);
      append_binary_string(out, JSON::stringify(encoded));
      return;
    }
  }
}

} // namespace godot
