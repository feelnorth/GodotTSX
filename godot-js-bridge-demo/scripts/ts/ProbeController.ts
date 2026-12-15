import { gdclass } from "godottsx/godot";
import { ProbeController as BaseController } from "../../../sample-game/runtime-probe/ProbeController";

@gdclass({
  name: "ProbeController",
  base: "Node3D",
  manifest: "res://native-js/runtime-probe/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  autoProcess: true,
  lifecycle: ["start", "update", "dispose"],
})
export class ProbeController extends BaseController {
  override _notification(what: number): void {
    super._notification(what);
  }
}
