#pragma once

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class JsBradgeGenericVariantCodec {
public:
  Variant decode_argument(const Variant &value) const;
  Array decode_arguments(const Array &values) const;
  Variant encode_return(const Variant &value) const;
};

} // namespace godot
