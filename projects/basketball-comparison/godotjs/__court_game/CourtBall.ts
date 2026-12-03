import { RigidBody3D } from "godot";
import { JSBallBehaviour } from "./JSBallBehaviour";

export default class CourtBall extends RigidBody3D {
  private game?: JSBallBehaviour;

  _ready(): void {
    this.game = new JSBallBehaviour({ nativeObject: this }, undefined);
  }

  _exit_tree(): void {
    this.game = undefined;
  }
}
