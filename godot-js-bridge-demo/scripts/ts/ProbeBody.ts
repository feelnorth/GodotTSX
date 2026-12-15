import { gdclass } from "godottsx/godot";
import { ProbeBody as BaseBody } from "../../../sample-game/runtime-probe/ProbeBody";

@gdclass({
  name: "ProbeBody",
  base: "RigidBody3D",
  manifest: "res://native-js/runtime-probe/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  autoProcess: false,
  lifecycle: ["start", "dispose"],
})
export class ProbeBody extends BaseBody {}
