#ifndef GODOTTSX_BENCHMARK_EVIDENCE_H
#define GODOTTSX_BENCHMARK_EVIDENCE_H

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class GodotTSXBenchmarkEvidence : public RefCounted {
  GDCLASS(GodotTSXBenchmarkEvidence, RefCounted)

 protected:
  static void _bind_methods();

 public:
  bool publish_raw_sample(const String &raw_json);
};

}  // namespace godot

#endif
