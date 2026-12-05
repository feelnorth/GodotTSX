import { gdclass, gdexport } from "jsbradge/godot";

@gdclass({
  name: "native_ts_script_slot_demo",
  base: "Node3D",
  manifest: "res://../sample-game/editor-commercial-flow/jsbradge.bundle.json",
  runtime: "../JsBradgeRuntime",
  lifecycle: ["start", "update", "input", "dispose"],
})
export class native_ts_script_slot_demo {
  @gdexport("boolean")
  enabled = true;

  start(context: Record<string, unknown>) {
	console.log("[JsBradge] native_ts_script_slot_demo.start", context.nodePath);
  }

  update(_context: Record<string, unknown>) {
	
	if (!this.enabled) {
	  return;
	}
  }

  input(_context: Record<string, unknown>) {
  }

  dispose(_context: Record<string, unknown>) {
  }
}
