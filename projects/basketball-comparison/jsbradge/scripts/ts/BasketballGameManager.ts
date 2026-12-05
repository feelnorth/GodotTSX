import { gdclass } from "jsbradge/godot";
import { JSGameManager as BaseManager } from "../../../sample-game/basketball/JSGameManager";

@gdclass({
  name: "JSGameManager",
  base: "Node3D",
  manifest: "res://native-js/basketball/jsbradge.bundle.json",
  runtime: "../JsBradgeRuntime",
  autoProcess: true,
  lifecycle: ["start", "update", "dispose"],
})
export class JSGameManager extends BaseManager {}
