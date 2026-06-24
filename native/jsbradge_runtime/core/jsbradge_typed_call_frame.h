#pragma once

#include "jsbradge_typed_value_codec.h"

#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_TYPED_MAX_ARGS = 16;

class JsBradgeTypedCallFrame {
public:
  bool push(const JsBradgeTypedValue &value);
  const JsBradgeTypedValue *data() const;
  int size() const;
  bool overflowed() const;
  void reset();

private:
  JsBradgeTypedValue values[JSBRADGE_TYPED_MAX_ARGS];
  int count = 0;
  bool overflow = false;
};

} // namespace godot
