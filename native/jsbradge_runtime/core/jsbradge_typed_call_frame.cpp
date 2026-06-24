#include "jsbradge_typed_call_frame.h"

namespace godot {

bool JsBradgeTypedCallFrame::push(const JsBradgeTypedValue &value) {
  if (count >= JSBRADGE_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  values[count++] = value;
  return true;
}

const JsBradgeTypedValue *JsBradgeTypedCallFrame::data() const {
  return count == 0 ? nullptr : values;
}

int JsBradgeTypedCallFrame::size() const {
  return count;
}

bool JsBradgeTypedCallFrame::overflowed() const {
  return overflow;
}

void JsBradgeTypedCallFrame::reset() {
  count = 0;
  overflow = false;
}

} // namespace godot
