#include "jsbradge_generic_variant_codec.h"

namespace godot {

Variant JsBradgeGenericVariantCodec::decode_argument(const Variant &value) const {
  return value;
}

Array JsBradgeGenericVariantCodec::decode_arguments(const Array &values) const {
  Array decoded;
  for (int64_t index = 0; index < values.size(); index++) {
    decoded.push_back(decode_argument(values[index]));
  }
  return decoded;
}

Variant JsBradgeGenericVariantCodec::encode_return(const Variant &value) const {
  return value;
}

} // namespace godot
