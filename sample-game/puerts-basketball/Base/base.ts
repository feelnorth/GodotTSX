import type { GodotObjectRef } from "./godot";

class GodotJsBehaviour<TNode extends GodotObjectRef> {
  public _mb: TNode;

  constructor(mb: TNode) {
    this._mb = mb;
  }

  Start(): void | Promise<void> {}

  Update(): void | Promise<void> {}

  OnTriggerEnter(_other: GodotObjectRef): void | Promise<void> {}
}

export { GodotJsBehaviour };
