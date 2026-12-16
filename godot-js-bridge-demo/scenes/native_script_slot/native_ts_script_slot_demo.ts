import { GodotBehaviour, InputEvent, gdclass, gdexport } from "godottsx/godot";

@gdclass({
  name: "native_ts_script_slot_demo",
  base: "Node3D",
})
export class native_ts_script_slot_demo extends GodotBehaviour {
  @gdexport("bool")
  enabled = true;

  private loggedFirstProcess = false;

  _ready(): void {
    console.log("[GodotTSX] native_ts_script_slot_demo._ready");
  }

  _process(_delta: number): void {
    if (!this.enabled) {
      return;
    }
    if (!this.loggedFirstProcess) {
      this.loggedFirstProcess = true;
      console.log("[GodotTSX] native_ts_script_slot_demo._process");
    }
  }

  _input(_event: InputEvent): void {}

  _exit_tree(): void {}
}
