import { gdclass } from "godottsx/godot";
import { JSBallBehaviour as BaseBall } from "../../../sample-game/basketball/JSBallBehaviour";

@gdclass({
  name: "JSBallBehaviour",
  base: "RigidBody3D",
  manifest: "res://native-js/basketball/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  autoProcess: false,
  lifecycle: ["start", "dispose"],
})
export class JSBallBehaviour extends BaseBall {}
