import { Input, Node, Node3D, PackedScene, ResourceLoader, RigidBody3D, Vector3 } from "godot";

// These names are the only changes needed by the original emitted gameplay.
Object.defineProperty(Node.prototype, "getNode", { value: Node.prototype.get_node });
Object.defineProperty(Node.prototype, "addChild", { value: Node.prototype.add_child });
// GodotJS reserves "name" when exposing properties. Use its native methods.
Object.defineProperty(Node.prototype, "name", {
  get() { return this.get_name(); },
  set(name) { this.set_name(name); },
});
Object.defineProperty(RigidBody3D.prototype, "applyCentralImpulse", { value: RigidBody3D.prototype.apply_central_impulse });
Object.defineProperty(RigidBody3D.prototype, "linearVelocity", {
  get() { return this.linear_velocity; },
  set(velocity) { this.linear_velocity = velocity; },
});
Object.defineProperty(Vector3.prototype, "toGodotVariant", { value() { return this; } });

export class GodotBehaviour {
  constructor(public readonly node: { nativeObject: Node }, public readonly context: unknown) {}
}

export class GodotTypedApi {
  wrapObject<T>(type: new (...args: any[]) => T, object: unknown): T {
    if (!(object instanceof type)) {
      throw new TypeError("Incorrect basketball native object type");
    }
    return object;
  }

  unwrapObject<T>(object: T): T {
    return object;
  }
}

export function mouseEdge(previous: Map<number, boolean>, button: number, down: boolean): boolean {
  const pressed = Input.is_mouse_button_pressed(button);
  const last = previous.get(button) ?? false;
  previous.set(button, pressed);
  return down ? pressed && !last : !pressed && last;
}

export { Node3D, PackedScene, ResourceLoader, RigidBody3D, Vector3 };
