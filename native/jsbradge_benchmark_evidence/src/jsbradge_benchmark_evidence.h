#ifndef JSBRADGE_BENCHMARK_EVIDENCE_H
#define JSBRADGE_BENCHMARK_EVIDENCE_H

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeBenchmarkEvidence : public RefCounted {
  GDCLASS(JsBradgeBenchmarkEvidence, RefCounted)

 protected:
  static void _bind_methods();

 public:
  bool publish_raw_sample(const String &raw_json);
};

}  // namespace godot

#endif
