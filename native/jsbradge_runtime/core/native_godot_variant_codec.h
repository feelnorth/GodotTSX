#pragma once

#include "native_godot_object_store.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class NativeGodotVariantCodec {
public:
  explicit NativeGodotVariantCodec(NativeGodotObjectStore *object_store);

  Variant encode_variant(const Variant &value);
  Variant decode_variant(const Variant &value);
  Dictionary make_error(const String &code, const String &message) const;

private:
  Dictionary encode_dictionary(const Dictionary &value);
  Array encode_array(const Array &value);
  Dictionary decode_dictionary(const Dictionary &value);
  Array decode_array(const Array &value);

  NativeGodotObjectStore *store = nullptr;
};

} // namespace godot
