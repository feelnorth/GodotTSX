#include "godot_ptrcall_bindings.h"

#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

namespace godot {

namespace {

static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value) {
  return JsBradgeTypedValueCodec::decode_bool(value, out_value);
}

static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value) {
  return JsBradgeTypedValueCodec::decode_int(value, out_value);
}

static bool decode_float(const JsBradgeTypedValue &value, double &out_value) {
  return JsBradgeTypedValueCodec::decode_float(value, out_value);
}

static bool decode_string(const JsBradgeTypedValue &value, String &out_value) {
  return JsBradgeTypedValueCodec::decode_string(value, out_value);
}

static bool decode_string_name(const JsBradgeTypedValue &value, StringName &out_value) {
  String text;
  if (!decode_string(value, text)) {
    return false;
  }
  out_value = StringName(text);
  return true;
}

static bool decode_node_path(const JsBradgeTypedValue &value, NodePath &out_value) {
  String text;
  if (!decode_string(value, text)) {
    return false;
  }
  out_value = NodePath(text);
  return true;
}

static JsBradgeTypedCallResult make_utility_type_mismatch() {
  JsBradgeTypedCallResult result;
  result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
  result.message = "Utility function argument type mismatch.";
  return result;
}

static JsBradgeTypedCallResult jsb_utility_call_sin(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double angle_rad = 0.0;
  if (!decode_float(args[0], angle_rad)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::sin(angle_rad);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_cos(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double angle_rad = 0.0;
  if (!decode_float(args[0], angle_rad)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::cos(angle_rad);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_tan(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double angle_rad = 0.0;
  if (!decode_float(args[0], angle_rad)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::tan(angle_rad);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_asin(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::asin(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_acos(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::acos(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_atan(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::atan(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_atan2(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double y = 0.0;
  if (!decode_float(args[0], y)) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[1], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::atan2(y, x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_sqrt(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::sqrt(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_fmod(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  double y = 0.0;
  if (!decode_float(args[1], y)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::fmod(x, y);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_fposmod(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  double y = 0.0;
  if (!decode_float(args[1], y)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::fposmod(x, y);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_posmod(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  int64_t x = 0;
  if (!decode_int(args[0], x)) {
    return make_utility_type_mismatch();
  }
  int64_t y = 0;
  if (!decode_int(args[1], y)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::posmod(x, y);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_floorf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::floorf(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_floori(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::floori(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_ceilf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::ceilf(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_ceili(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::ceili(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_roundf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::roundf(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_roundi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::roundi(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_absf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::absf(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_absi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  int64_t x = 0;
  if (!decode_int(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::absi(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_signf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::signf(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_signi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  int64_t x = 0;
  if (!decode_int(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::signi(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_snappedf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  double step = 0.0;
  if (!decode_float(args[1], step)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::snappedf(x, step);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_snappedi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  int64_t step = 0;
  if (!decode_int(args[1], step)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::snappedi(x, step);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_pow(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double base = 0.0;
  if (!decode_float(args[0], base)) {
    return make_utility_type_mismatch();
  }
  double exp = 0.0;
  if (!decode_float(args[1], exp)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::pow(base, exp);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_log(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::log(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_exp(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::exp(x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_is_nan(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const bool ret = UtilityFunctions::is_nan(x);
  result.value.kind = JsBradgeTypedReturnKind::BOOL;
  result.value.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_is_inf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const bool ret = UtilityFunctions::is_inf(x);
  result.value.kind = JsBradgeTypedReturnKind::BOOL;
  result.value.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_is_equal_approx(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double a = 0.0;
  if (!decode_float(args[0], a)) {
    return make_utility_type_mismatch();
  }
  double b = 0.0;
  if (!decode_float(args[1], b)) {
    return make_utility_type_mismatch();
  }
  const bool ret = UtilityFunctions::is_equal_approx(a, b);
  result.value.kind = JsBradgeTypedReturnKind::BOOL;
  result.value.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_is_zero_approx(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const bool ret = UtilityFunctions::is_zero_approx(x);
  result.value.kind = JsBradgeTypedReturnKind::BOOL;
  result.value.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_is_finite(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const bool ret = UtilityFunctions::is_finite(x);
  result.value.kind = JsBradgeTypedReturnKind::BOOL;
  result.value.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_ease(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  double curve = 0.0;
  if (!decode_float(args[1], curve)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::ease(x, curve);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_step_decimals(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[0], x)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::step_decimals(x);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_lerpf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[2], weight)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::lerpf(from, to, weight);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_cubic_interpolate(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 5) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double pre = 0.0;
  if (!decode_float(args[2], pre)) {
    return make_utility_type_mismatch();
  }
  double post = 0.0;
  if (!decode_float(args[3], post)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[4], weight)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::cubic_interpolate(from, to, pre, post, weight);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_cubic_interpolate_angle(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 5) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double pre = 0.0;
  if (!decode_float(args[2], pre)) {
    return make_utility_type_mismatch();
  }
  double post = 0.0;
  if (!decode_float(args[3], post)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[4], weight)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::cubic_interpolate_angle(from, to, pre, post, weight);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_cubic_interpolate_in_time(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 8) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double pre = 0.0;
  if (!decode_float(args[2], pre)) {
    return make_utility_type_mismatch();
  }
  double post = 0.0;
  if (!decode_float(args[3], post)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[4], weight)) {
    return make_utility_type_mismatch();
  }
  double to_t = 0.0;
  if (!decode_float(args[5], to_t)) {
    return make_utility_type_mismatch();
  }
  double pre_t = 0.0;
  if (!decode_float(args[6], pre_t)) {
    return make_utility_type_mismatch();
  }
  double post_t = 0.0;
  if (!decode_float(args[7], post_t)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::cubic_interpolate_in_time(from, to, pre, post, weight, to_t, pre_t, post_t);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_cubic_interpolate_angle_in_time(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 8) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double pre = 0.0;
  if (!decode_float(args[2], pre)) {
    return make_utility_type_mismatch();
  }
  double post = 0.0;
  if (!decode_float(args[3], post)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[4], weight)) {
    return make_utility_type_mismatch();
  }
  double to_t = 0.0;
  if (!decode_float(args[5], to_t)) {
    return make_utility_type_mismatch();
  }
  double pre_t = 0.0;
  if (!decode_float(args[6], pre_t)) {
    return make_utility_type_mismatch();
  }
  double post_t = 0.0;
  if (!decode_float(args[7], post_t)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::cubic_interpolate_angle_in_time(from, to, pre, post, weight, to_t, pre_t, post_t);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_bezier_interpolate(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 5) {
    return make_utility_type_mismatch();
  }
  double start = 0.0;
  if (!decode_float(args[0], start)) {
    return make_utility_type_mismatch();
  }
  double control_1 = 0.0;
  if (!decode_float(args[1], control_1)) {
    return make_utility_type_mismatch();
  }
  double control_2 = 0.0;
  if (!decode_float(args[2], control_2)) {
    return make_utility_type_mismatch();
  }
  double end = 0.0;
  if (!decode_float(args[3], end)) {
    return make_utility_type_mismatch();
  }
  double t = 0.0;
  if (!decode_float(args[4], t)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::bezier_interpolate(start, control_1, control_2, end, t);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_bezier_derivative(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 5) {
    return make_utility_type_mismatch();
  }
  double start = 0.0;
  if (!decode_float(args[0], start)) {
    return make_utility_type_mismatch();
  }
  double control_1 = 0.0;
  if (!decode_float(args[1], control_1)) {
    return make_utility_type_mismatch();
  }
  double control_2 = 0.0;
  if (!decode_float(args[2], control_2)) {
    return make_utility_type_mismatch();
  }
  double end = 0.0;
  if (!decode_float(args[3], end)) {
    return make_utility_type_mismatch();
  }
  double t = 0.0;
  if (!decode_float(args[4], t)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::bezier_derivative(start, control_1, control_2, end, t);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_angle_difference(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::angle_difference(from, to);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_lerp_angle(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[2], weight)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::lerp_angle(from, to, weight);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_inverse_lerp(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double weight = 0.0;
  if (!decode_float(args[2], weight)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::inverse_lerp(from, to, weight);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_remap(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 5) {
    return make_utility_type_mismatch();
  }
  double value = 0.0;
  if (!decode_float(args[0], value)) {
    return make_utility_type_mismatch();
  }
  double istart = 0.0;
  if (!decode_float(args[1], istart)) {
    return make_utility_type_mismatch();
  }
  double istop = 0.0;
  if (!decode_float(args[2], istop)) {
    return make_utility_type_mismatch();
  }
  double ostart = 0.0;
  if (!decode_float(args[3], ostart)) {
    return make_utility_type_mismatch();
  }
  double ostop = 0.0;
  if (!decode_float(args[4], ostop)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::remap(value, istart, istop, ostart, ostop);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_smoothstep(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double x = 0.0;
  if (!decode_float(args[2], x)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::smoothstep(from, to, x);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_move_toward(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double delta = 0.0;
  if (!decode_float(args[2], delta)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::move_toward(from, to, delta);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_rotate_toward(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  double delta = 0.0;
  if (!decode_float(args[2], delta)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::rotate_toward(from, to, delta);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_deg_to_rad(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double deg = 0.0;
  if (!decode_float(args[0], deg)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::deg_to_rad(deg);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_rad_to_deg(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double rad = 0.0;
  if (!decode_float(args[0], rad)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::rad_to_deg(rad);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_linear_to_db(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double lin = 0.0;
  if (!decode_float(args[0], lin)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::linear_to_db(lin);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_db_to_linear(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  double db = 0.0;
  if (!decode_float(args[0], db)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::db_to_linear(db);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_wrapi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  int64_t value = 0;
  if (!decode_int(args[0], value)) {
    return make_utility_type_mismatch();
  }
  int64_t min = 0;
  if (!decode_int(args[1], min)) {
    return make_utility_type_mismatch();
  }
  int64_t max = 0;
  if (!decode_int(args[2], max)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::wrapi(value, min, max);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_wrapf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double value = 0.0;
  if (!decode_float(args[0], value)) {
    return make_utility_type_mismatch();
  }
  double min = 0.0;
  if (!decode_float(args[1], min)) {
    return make_utility_type_mismatch();
  }
  double max = 0.0;
  if (!decode_float(args[2], max)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::wrapf(value, min, max);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_maxi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  int64_t a = 0;
  if (!decode_int(args[0], a)) {
    return make_utility_type_mismatch();
  }
  int64_t b = 0;
  if (!decode_int(args[1], b)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::maxi(a, b);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_maxf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double a = 0.0;
  if (!decode_float(args[0], a)) {
    return make_utility_type_mismatch();
  }
  double b = 0.0;
  if (!decode_float(args[1], b)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::maxf(a, b);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_mini(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  int64_t a = 0;
  if (!decode_int(args[0], a)) {
    return make_utility_type_mismatch();
  }
  int64_t b = 0;
  if (!decode_int(args[1], b)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::mini(a, b);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_minf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double a = 0.0;
  if (!decode_float(args[0], a)) {
    return make_utility_type_mismatch();
  }
  double b = 0.0;
  if (!decode_float(args[1], b)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::minf(a, b);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_clampi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  int64_t value = 0;
  if (!decode_int(args[0], value)) {
    return make_utility_type_mismatch();
  }
  int64_t min = 0;
  if (!decode_int(args[1], min)) {
    return make_utility_type_mismatch();
  }
  int64_t max = 0;
  if (!decode_int(args[2], max)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::clampi(value, min, max);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_clampf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 3) {
    return make_utility_type_mismatch();
  }
  double value = 0.0;
  if (!decode_float(args[0], value)) {
    return make_utility_type_mismatch();
  }
  double min = 0.0;
  if (!decode_float(args[1], min)) {
    return make_utility_type_mismatch();
  }
  double max = 0.0;
  if (!decode_float(args[2], max)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::clampf(value, min, max);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_nearest_po2(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  int64_t value = 0;
  if (!decode_int(args[0], value)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::nearest_po2(value);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_pingpong(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double value = 0.0;
  if (!decode_float(args[0], value)) {
    return make_utility_type_mismatch();
  }
  double length = 0.0;
  if (!decode_float(args[1], length)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::pingpong(value, length);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_randi(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 0) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::randi();
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_randf(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 0) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::randf();
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_randi_range(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  int64_t from = 0;
  if (!decode_int(args[0], from)) {
    return make_utility_type_mismatch();
  }
  int64_t to = 0;
  if (!decode_int(args[1], to)) {
    return make_utility_type_mismatch();
  }
  const int64_t ret = UtilityFunctions::randi_range(from, to);
  result.value.kind = JsBradgeTypedReturnKind::INT;
  result.value.typed = JsBradgeTypedValueCodec::encode_int(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_randf_range(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double from = 0.0;
  if (!decode_float(args[0], from)) {
    return make_utility_type_mismatch();
  }
  double to = 0.0;
  if (!decode_float(args[1], to)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::randf_range(from, to);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_randfn(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 2) {
    return make_utility_type_mismatch();
  }
  double mean = 0.0;
  if (!decode_float(args[0], mean)) {
    return make_utility_type_mismatch();
  }
  double deviation = 0.0;
  if (!decode_float(args[1], deviation)) {
    return make_utility_type_mismatch();
  }
  const double ret = UtilityFunctions::randfn(mean, deviation);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
static JsBradgeTypedCallResult jsb_utility_call_seed(const JsBradgeTypedValue *args, int arg_count) {
  JsBradgeTypedCallResult result;
  if (arg_count != 1) {
    return make_utility_type_mismatch();
  }
  int64_t base = 0;
  if (!decode_int(args[0], base)) {
    return make_utility_type_mismatch();
  }
  UtilityFunctions::seed(base);
  result.value.kind = JsBradgeTypedReturnKind::NIL;
  return result;
}

} // namespace

void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry) {
  // generated MethodBind::ptrcall hotspot metadata registrations
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_CharacterBody3D_velocity = {
      "CharacterBody3D",
      "velocity",
      "property",
      1010,
      4009,
      0,
      "Vector3",
      "property:Vector3",
      false,
      nullptr,
      "",
      0,
      "get_velocity",
      3360562783,
      nullptr,
      "set_velocity",
      3460891852,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_CharacterBody3D_velocity);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_RigidBody3D_apply_central_impulse = {
      "RigidBody3D",
      "apply_central_impulse",
      "method",
      1003,
      3001,
      1,
      "void",
      "method:void(Vector3)",
      false,
      nullptr,
      "apply_central_impulse",
      3460891852,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_RigidBody3D_apply_central_impulse);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_RigidBody3D_linear_velocity = {
      "RigidBody3D",
      "linear_velocity",
      "property",
      1003,
      4004,
      0,
      "Vector3",
      "property:Vector3",
      false,
      nullptr,
      "",
      0,
      "get_linear_velocity",
      3360562783,
      nullptr,
      "set_linear_velocity",
      3460891852,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_RigidBody3D_linear_velocity);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Node3D_look_at = {
      "Node3D",
      "look_at",
      "method",
      1002,
      3012,
      3,
      "void",
      "method:void(Vector3,Vector3,bool)",
      false,
      nullptr,
      "look_at",
      2882425029,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Node3D_look_at);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Node3D_position = {
      "Node3D",
      "position",
      "property",
      1002,
      4001,
      0,
      "Vector3",
      "property:Vector3",
      false,
      nullptr,
      "",
      0,
      "get_position",
      3360562783,
      nullptr,
      "set_position",
      3460891852,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Node3D_position);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Node_add_child = {
      "Node",
      "add_child",
      "method",
      1001,
      3003,
      3,
      "void",
      "method:void(Node,bool,enum::Node.InternalMode)",
      false,
      nullptr,
      "add_child",
      3863233950,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Node_add_child);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Node_get_node = {
      "Node",
      "get_node",
      "method",
      1001,
      3002,
      1,
      "Node",
      "method:Node(NodePath)",
      false,
      nullptr,
      "get_node",
      2734337346,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Node_get_node);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_AnimationPlayer_is_playing = {
      "AnimationPlayer",
      "is_playing",
      "method",
      1028,
      3040,
      0,
      "bool",
      "method:bool()",
      false,
      nullptr,
      "is_playing",
      36873697,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_AnimationPlayer_is_playing);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Object_get_class = {
      "Object",
      "get_class",
      "method",
      1000,
      3010,
      0,
      "String",
      "method:String()",
      false,
      nullptr,
      "get_class",
      201670096,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Object_get_class);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Object_get_instance_id = {
      "Object",
      "get_instance_id",
      "method",
      1000,
      3000,
      0,
      "int",
      "method:int()",
      false,
      nullptr,
      "get_instance_id",
      3905245786,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Object_get_instance_id);
  const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_Object_has_signal = {
      "Object",
      "has_signal",
      "method",
      1000,
      3009,
      1,
      "bool",
      "method:bool(StringName)",
      false,
      nullptr,
      "has_signal",
      2619796661,
      "",
      0,
      nullptr,
      "",
      0,
      nullptr,
      nullptr,
  };
  registry.register_methodbind_ptrcall_hotspot(jsb_methodbind_hotspot_Object_has_signal);
  // generated direct_call / ptrcall candidate compatibility registrations
  registry.mark_ptrcall_candidate("CharacterBody3D.velocity");
  registry.mark_ptrcall_candidate("RigidBody3D.apply_central_impulse");
  registry.mark_ptrcall_candidate("RigidBody3D.linear_velocity");
  registry.mark_ptrcall_candidate("Node3D.look_at");
  registry.mark_ptrcall_candidate("Node3D.position");
  registry.mark_ptrcall_candidate("Node.add_child");
  registry.mark_ptrcall_candidate("Node.get_node");
  registry.mark_ptrcall_candidate("AnimationPlayer.is_playing");
  registry.mark_ptrcall_candidate("Object.get_class");
  registry.mark_ptrcall_candidate("Object.get_instance_id");
  registry.mark_ptrcall_candidate("Object.has_signal");
  // generated utility function native fast path registrations
  registry.register_utility_function(720000, jsb_utility_call_sin);
  registry.register_utility_function(720001, jsb_utility_call_cos);
  registry.register_utility_function(720002, jsb_utility_call_tan);
  registry.register_utility_function(720006, jsb_utility_call_asin);
  registry.register_utility_function(720007, jsb_utility_call_acos);
  registry.register_utility_function(720008, jsb_utility_call_atan);
  registry.register_utility_function(720009, jsb_utility_call_atan2);
  registry.register_utility_function(720013, jsb_utility_call_sqrt);
  registry.register_utility_function(720014, jsb_utility_call_fmod);
  registry.register_utility_function(720015, jsb_utility_call_fposmod);
  registry.register_utility_function(720016, jsb_utility_call_posmod);
  registry.register_utility_function(720018, jsb_utility_call_floorf);
  registry.register_utility_function(720019, jsb_utility_call_floori);
  registry.register_utility_function(720021, jsb_utility_call_ceilf);
  registry.register_utility_function(720022, jsb_utility_call_ceili);
  registry.register_utility_function(720024, jsb_utility_call_roundf);
  registry.register_utility_function(720025, jsb_utility_call_roundi);
  registry.register_utility_function(720027, jsb_utility_call_absf);
  registry.register_utility_function(720028, jsb_utility_call_absi);
  registry.register_utility_function(720030, jsb_utility_call_signf);
  registry.register_utility_function(720031, jsb_utility_call_signi);
  registry.register_utility_function(720033, jsb_utility_call_snappedf);
  registry.register_utility_function(720034, jsb_utility_call_snappedi);
  registry.register_utility_function(720035, jsb_utility_call_pow);
  registry.register_utility_function(720036, jsb_utility_call_log);
  registry.register_utility_function(720037, jsb_utility_call_exp);
  registry.register_utility_function(720038, jsb_utility_call_is_nan);
  registry.register_utility_function(720039, jsb_utility_call_is_inf);
  registry.register_utility_function(720040, jsb_utility_call_is_equal_approx);
  registry.register_utility_function(720041, jsb_utility_call_is_zero_approx);
  registry.register_utility_function(720042, jsb_utility_call_is_finite);
  registry.register_utility_function(720043, jsb_utility_call_ease);
  registry.register_utility_function(720044, jsb_utility_call_step_decimals);
  registry.register_utility_function(720046, jsb_utility_call_lerpf);
  registry.register_utility_function(720047, jsb_utility_call_cubic_interpolate);
  registry.register_utility_function(720048, jsb_utility_call_cubic_interpolate_angle);
  registry.register_utility_function(720049, jsb_utility_call_cubic_interpolate_in_time);
  registry.register_utility_function(720050, jsb_utility_call_cubic_interpolate_angle_in_time);
  registry.register_utility_function(720051, jsb_utility_call_bezier_interpolate);
  registry.register_utility_function(720052, jsb_utility_call_bezier_derivative);
  registry.register_utility_function(720053, jsb_utility_call_angle_difference);
  registry.register_utility_function(720054, jsb_utility_call_lerp_angle);
  registry.register_utility_function(720055, jsb_utility_call_inverse_lerp);
  registry.register_utility_function(720056, jsb_utility_call_remap);
  registry.register_utility_function(720057, jsb_utility_call_smoothstep);
  registry.register_utility_function(720058, jsb_utility_call_move_toward);
  registry.register_utility_function(720059, jsb_utility_call_rotate_toward);
  registry.register_utility_function(720060, jsb_utility_call_deg_to_rad);
  registry.register_utility_function(720061, jsb_utility_call_rad_to_deg);
  registry.register_utility_function(720062, jsb_utility_call_linear_to_db);
  registry.register_utility_function(720063, jsb_utility_call_db_to_linear);
  registry.register_utility_function(720065, jsb_utility_call_wrapi);
  registry.register_utility_function(720066, jsb_utility_call_wrapf);
  registry.register_utility_function(720068, jsb_utility_call_maxi);
  registry.register_utility_function(720069, jsb_utility_call_maxf);
  registry.register_utility_function(720071, jsb_utility_call_mini);
  registry.register_utility_function(720072, jsb_utility_call_minf);
  registry.register_utility_function(720074, jsb_utility_call_clampi);
  registry.register_utility_function(720075, jsb_utility_call_clampf);
  registry.register_utility_function(720076, jsb_utility_call_nearest_po2);
  registry.register_utility_function(720077, jsb_utility_call_pingpong);
  registry.register_utility_function(720079, jsb_utility_call_randi);
  registry.register_utility_function(720080, jsb_utility_call_randf);
  registry.register_utility_function(720081, jsb_utility_call_randi_range);
  registry.register_utility_function(720082, jsb_utility_call_randf_range);
  registry.register_utility_function(720083, jsb_utility_call_randfn);
  registry.register_utility_function(720084, jsb_utility_call_seed);
}

} // namespace godot
