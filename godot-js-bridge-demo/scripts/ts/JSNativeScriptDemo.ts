import { gdclass } from "jsbradge/godot";

@gdclass({
  name: "JSNativeScriptDemo",
  base: "Node",
  manifest: "res://../sample-game/basketball/jsbradge.bundle.json",
  runtime: "../JsBradgeRuntime",
  autoProcess: true,
})
export class JSNativeScriptDemo {
  start(): void {}
  update(_delta: number): void {}
}
