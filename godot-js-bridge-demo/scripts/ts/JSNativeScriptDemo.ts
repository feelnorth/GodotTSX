import { gdclass } from "godottsx/godot";

@gdclass({
  name: "JSNativeScriptDemo",
  base: "Node",
  manifest: "res://../sample-game/runtime-probe/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  autoProcess: true,
})
export class JSNativeScriptDemo {
  start(): void {}
  update(_delta: number): void {}
}
