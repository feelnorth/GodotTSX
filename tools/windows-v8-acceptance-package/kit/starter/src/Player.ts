// @jsbradge class Player
// @jsbradge manifest res://bundle/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge lifecycle start,update,dispose
// @jsbradge owner typescript

import { Label, Node3D, Vector2 } from "jsbradge/godot";

interface Context { object: Node3D; delta?: number; }

export class Player {
  private elapsed = 0;
  private readonly message = "Hello TypeScript 0390";

  start(context: Context) {
    const label = new Label();
    label.text = this.message;
    label.position = new Vector2(24, 24);
    context.object.addChild(label);
    return { message: this.message, event: "start" };
  }

  update(context: Context) {
    this.elapsed += context.delta || 0;
    const label = context.object.getChild(0) as Label;
    label.text = this.message;
    label.position = new Vector2(24 + Math.sin(this.elapsed) * 12, 24);
    return { message: this.message, event: "update" };
  }

  dispose() { /* 节点及子节点遵循Godot所有权和既有Runtime回收协议。 */ }
}
