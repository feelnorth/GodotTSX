#include "godot_generic_bindings.h"

#include <godot_cpp/core/class_db.hpp>

namespace godot {

void register_generated_godot_generic_bindings(JsBradgeGenericBindingRegistry &registry) {
  // Full API generic path resolves MethodBind/ClassDB at call time.
  // The generated entry point exists so native runtime wiring has a stable symbol.
  (void)registry;
  (void)ClassDB::class_exists(StringName("Object"));
}

} // namespace godot
