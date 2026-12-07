import { gdclass } from "godottsx/godot";
import { JSGameManager as BaseManager } from "../../../sample-game/basketball/JSGameManager";

@gdclass({
  name: "JSGameManager",
  base: "Node3D",
  manifest: "res://native-js/basketball/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  autoProcess: true,
  lifecycle: ["start", "update", "dispose"],
})
export class JSGameManager extends BaseManager {}
