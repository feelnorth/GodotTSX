import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";

@gdclass({ name: "FrameNode", base: "Node3D" })
export class FrameNode extends GodotBehaviour<Node3D> {
  private sum = 0;
  _process(_delta: number): void {
    this.sum += this.getNativeNode<Node3D>().getProcessPriority();
  }
  readSum(): number { return this.sum; }
}
