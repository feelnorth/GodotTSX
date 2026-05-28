import { GodotBehaviour } from "./godot";
import type { GodotBehaviourContext, GodotObjectRef } from "./godot";

class GodotJsBehaviour<TNode extends GodotObjectRef> extends GodotBehaviour<TNode> {
  constructor(mb: TNode, context: GodotBehaviourContext) {
    super(mb, context);
  }
}

export { GodotJsBehaviour };
