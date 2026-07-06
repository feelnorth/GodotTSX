#include "native_godot_variant_codec.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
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

NativeGodotVariantCodec::NativeGodotVariantCodec(NativeGodotObjectStore *object_store) :
    store(object_store) {
}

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
      if (store != nullptr) {
        const Dictionary ref = store->register_variant(String(), value, "RID");
        encoded["handle"] = ref.get("handle", String());
      }
      return encoded;
    }
    case Variant::CALLABLE: {
      const Callable callable = value;
      Dictionary encoded;
      encoded["__godotType"] = "Callable";
      encoded["method"] = String(callable.get_method());
      encoded["objectId"] = callable.get_object_id();
      encoded["custom"] = callable.is_custom();
      if (store != nullptr) {
        const Dictionary ref = store->register_variant(String(), value, "Callable");
        encoded["handle"] = ref.get("handle", String());
      }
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
      encoded["signalName"] = String(signal.get_name());
      encoded["objectId"] = signal.get_object_id();
      if (store != nullptr) {
        const Dictionary ref = store->register_variant(String(), value, "Signal");
        encoded["handle"] = ref.get("handle", String());
      }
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
      if (store == nullptr) {
        return make_error("object_store_missing", "Native Godot variant codec cannot encode ObjectRef without an object store.");
      }
      Dictionary ref = store->register_object(String(), object);
      if (!ref.has("__godotType")) {
        ref["__godotType"] = "ObjectRef";
      }
      return ref;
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
    const String handle = get_string(dict, "handle");
    if (store != nullptr && !handle.is_empty()) {
      const Variant retained = store->resolve_variant(handle);
      if (retained.get_type() == Variant::RID) {
        return retained;
      }
    }
    return RID();
  }
  if (godot_type == "Callable") {
    const String handle = get_string(dict, "handle");
    if (store != nullptr && !handle.is_empty()) {
      const Variant retained = store->resolve_variant(handle);
      if (retained.get_type() == Variant::CALLABLE) {
        return retained;
      }
    }

    const Variant target_variant = decode_variant(dict.get("target", Variant()));
    Object *target = object_from_variant(target_variant);
    const String method = get_string(dict, "method");
    if (target != nullptr && !method.is_empty()) {
      return Callable(target, StringName(method));
    }
    return Callable();
  }
  if (godot_type == "Signal") {
    const String handle = get_string(dict, "handle");
    if (store != nullptr && !handle.is_empty()) {
      const Variant retained = store->resolve_variant(handle);
      if (retained.get_type() == Variant::SIGNAL) {
        return retained;
      }
    }

    const Variant target_variant = decode_variant(dict.get("target", Variant()));
    Object *target = object_from_variant(target_variant);
    const String signal_name = get_string(dict, "signalName");
    if (target != nullptr && !signal_name.is_empty()) {
      return Signal(target, StringName(signal_name));
    }
    return Signal();
  }
  if (godot_type == "ObjectRef") {
    if (store == nullptr) {
      return Variant();
    }
    return store->resolve_object(get_string(dict, "handle"));
  }
  if (godot_type == "VariantRef") {
    if (store == nullptr) {
      return Variant();
    }
    return store->resolve_variant(get_string(dict, "handle"));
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

} // namespace godot
