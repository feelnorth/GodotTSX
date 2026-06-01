#pragma once

#include "quickjs_runtime.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeRuntime : public Node {
  GDCLASS(JsBradgeRuntime, Node)

public:
  JsBradgeRuntime();
  ~JsBradgeRuntime() override;

  void initialize_runtime(const Dictionary &options);
  void load_bundle_manifest(const Dictionary &manifest);
  Dictionary dispatch_behaviour_event(const Dictionary &event);
  Dictionary get_runtime_snapshot() const;
  Dictionary debug_snapshot() const;
  void record_commercial_script_diagnostic(const Dictionary &diagnostic);
  void register_script_instance();
  void unregister_script_instance();
  void dispose_runtime();

protected:
  static void _bind_methods();

private:
  bool initialized = false;
  String bundle_name;
  int instance_count = 0;
  Array recent_events;
  Array commercial_script_diagnostics;
  QuickJsRuntime quickjs;
};

} // namespace godot
