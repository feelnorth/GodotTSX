import { Node3D, PackedScene, ResourceLoader, RigidBody3D, Vector3 } from "jsbradge/godot";

export function start(root: Node3D): void {
  const runtimeRoot = new Node3D();
  runtimeRoot.name = "RuntimeRoot";
  root.addChild(runtimeRoot);

  const body = new RigidBody3D();
  body.name = "SpawnedBody";
  body.position = new Vector3(0, 1, 0);
  body.mass = 1;
  runtimeRoot.addChild(body);
  body.applyCentralImpulse(new Vector3(0, 4, -8));

  const packed = ResourceLoader.load("res://actors/enemy.tscn") as PackedScene;
  if (packed) {
    runtimeRoot.addChild(packed.instantiate() as Node3D);
  }
}
