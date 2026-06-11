// @jsbradge class native_ts_script_slot_demo
// @jsbradge manifest res://../sample-game/editor-commercial-flow/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge owner typescript
// @jsbradge lifecycle start,update,input,dispose
// @jsbradge exports enabled:boolean=true
// Godot base: Node3D

export class native_ts_script_slot_demo {
  enabled = true;

  start(context) {
	console.log("[JsBradge] native_ts_script_slot_demo.start", context.nodePath);
  }

  update(context) {
	
	if (!this.enabled) {
	  return;
	}
  }

  input(context) {
  }

  dispose(context) {
  }
}
