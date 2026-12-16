import { GodotBehaviour, gdclass } from "godottsx/godot";

@gdclass({
  name: "JSNativeScriptDemo",
  base: "Node3D",
})
export class JSNativeScriptDemo extends GodotBehaviour {
  private loggedFirstProcess = false;

  _ready(): void {
    console.log("[GodotTSX] JSNativeScriptDemo._ready");
  }

  _process(_delta: number): void {
    if (!this.loggedFirstProcess) {
      this.loggedFirstProcess = true;
      console.log("[GodotTSX] JSNativeScriptDemo._process");
    }
  }
}
