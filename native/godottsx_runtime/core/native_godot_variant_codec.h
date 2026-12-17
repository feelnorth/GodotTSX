#pragma once

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>
#include <vector>

namespace godot {

class Object;

class NativeGodotVariantCodec {
public:
  enum BinaryTag : uint8_t {
    BIN_NIL = 0,
    BIN_BOOL = 1,
    BIN_INT64 = 2,
    BIN_FLOAT64 = 3,
    BIN_STRING = 4,
    BIN_OBJECT = 5,
    BIN_VECTOR2 = 6,
    BIN_VECTOR2I = 7,
    BIN_VECTOR3 = 8,
    BIN_VECTOR3I = 9,
    BIN_VECTOR4 = 10,
    BIN_VECTOR4I = 11,
    BIN_RECT2 = 12,
    BIN_RECT2I = 13,
    BIN_COLOR = 14,
    BIN_QUATERNION = 15,
    BIN_AABB = 16,
    BIN_PLANE = 17,
    BIN_BASIS = 18,
    BIN_TRANSFORM2D = 19,
    BIN_TRANSFORM3D = 20,
    BIN_PROJECTION = 21,
    BIN_RID = 22,
    BIN_CALLABLE = 23,
    BIN_SIGNAL = 24,
    BIN_ARRAY = 25,
    BIN_DICTIONARY = 26,
    BIN_PACKED_BYTE_ARRAY = 27,
    BIN_PACKED_INT32_ARRAY = 28,
    BIN_PACKED_INT64_ARRAY = 29,
    BIN_PACKED_FLOAT32_ARRAY = 30,
    BIN_PACKED_FLOAT64_ARRAY = 31,
    BIN_PACKED_STRING_ARRAY = 32,
    BIN_PACKED_VECTOR2_ARRAY = 33,
    BIN_PACKED_VECTOR3_ARRAY = 34,
    BIN_PACKED_COLOR_ARRAY = 35,
    BIN_PACKED_VECTOR4_ARRAY = 36,
    BIN_JSON_FALLBACK = 37,
  };

  struct BinaryObjectInfo {
    uint32_t class_id = 0;
    uint64_t handle = 0;
    bool ref_counted = false;
  };

  using BinaryObjectResolver = bool (*)(Object *object, void *ctx, BinaryObjectInfo *out_info);

  NativeGodotVariantCodec() = default;

  Variant encode_variant(const Variant &value);
  Variant decode_variant(const Variant &value);
  Dictionary make_error(const String &code, const String &message) const;

  static void append_binary_string(std::vector<uint8_t> &out, const String &text);
  void append_binary_variant(
      std::vector<uint8_t> &out,
      const Variant &value,
      BinaryObjectResolver object_resolver = nullptr,
      void *object_ctx = nullptr,
      int depth = 0);

private:
  Dictionary encode_dictionary(const Dictionary &value);
  Array encode_array(const Array &value);
  Dictionary decode_dictionary(const Dictionary &value);
  Array decode_array(const Array &value);

};

} // namespace godot
