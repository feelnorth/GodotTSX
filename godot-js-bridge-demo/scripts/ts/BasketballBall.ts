import { gdclass } from "jsbradge/godot";
import { JSBallBehaviour as BaseBall } from "../../../sample-game/basketball/JSBallBehaviour";

@gdclass({
  name: "JSBallBehaviour",
  base: "RigidBody3D",
  manifest: "res://native-js/basketball/jsbradge.bundle.json",
  runtime: "../JsBradgeRuntime",
  autoProcess: false,
  lifecycle: ["start", "dispose"],
})
export class JSBallBehaviour extends BaseBall {}
