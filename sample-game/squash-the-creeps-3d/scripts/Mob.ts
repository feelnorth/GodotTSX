import {
  AnimationPlayer,
  CharacterBody3D,
  GodotBehaviour,
  Vector3,
  VisibleOnScreenNotifier3D,
  gdclass,
  gdexport,
  gdnode,
  gdsignal,
} from "godottsx/godot";

@gdclass({ name: "Mob", base: "CharacterBody3D" })
@gdsignal("squashed")
export class Mob extends GodotBehaviour<CharacterBody3D> {
  /** Minimum movement speed in meters per second. */
  @gdexport({ type: "float", min: 1, max: 50, step: 0.5 })
  minSpeed = 10;

  /** Maximum movement speed in meters per second. */
  @gdexport({ type: "float", min: 1, max: 50, step: 0.5 })
  maxSpeed = 18;

  @gdnode("AnimationPlayer")
  animationPlayer!: AnimationPlayer;

  @gdnode("VisibleOnScreenNotifier3D")
  visibilityNotifier!: VisibleOnScreenNotifier3D;

  private squashedFlag = false;

  _ready(): void {
    this.listenSignal(this.visibilityNotifier, "screen_exited", () => {
      this.onVisibleOnScreenNotifierScreenExited();
    });
  }

  _physics_process(_delta: number): void {
    this.owner.moveAndSlide();
  }

  /**
   * Positions the mob at `startPosition`, faces `playerPosition` on the XZ plane,
   * applies a random [-45deg, +45deg] heading spread, and assigns forward velocity.
   */
  initialize(startPosition: Vector3, playerPosition: Vector3): void {
    const target = new Vector3(playerPosition.x, startPosition.y, playerPosition.z);
    this.owner.lookAtFromPosition(startPosition, target, Vector3.UP);
    this.owner.rotateY((Math.random() - 0.5) * (Math.PI / 2));

    const randomSpeed = this.minSpeed + Math.random() * Math.max(0, this.maxSpeed - this.minSpeed);
    const forwardVelocity = new Vector3(0, 0, -randomSpeed).rotated(Vector3.UP, this.owner.rotation.y);
    this.owner.velocity = forwardVelocity;
    this.animationPlayer.speedScale = randomSpeed / Math.max(0.001, this.minSpeed);
  }

  squash(): void {
    if (this.squashedFlag) {
      return;
    }
    this.squashedFlag = true;
    this.emitSignal("squashed");
    this.owner.queueFree();
  }

  onVisibleOnScreenNotifierScreenExited(): void {
    this.owner.queueFree();
  }
}
