import {
  AnimationPlayer,
  Area3D,
  Basis,
  CharacterBody3D,
  GodotBehaviour,
  Input,
  Node,
  Vector3,
  asScript,
  gdclass,
  gdexport,
  gdnode,
  gdsignal,
} from "godottsx/godot";
import { Mob } from "./Mob";
import { consumeVirtualJump, getVirtualMoveX, getVirtualMoveZ } from "./TouchControls";

@gdclass({ name: "Player", base: "CharacterBody3D" })
@gdsignal("hit")
export class Player extends GodotBehaviour<CharacterBody3D> {
  /** Horizontal movement speed in meters per second. */
  @gdexport({ type: "float", min: 1, max: 50, step: 0.5 })
  speed = 14;

  /** Downward gravity acceleration in meters per second squared. */
  @gdexport({ type: "float", min: 1, max: 200, step: 1 })
  fallAcceleration = 75;

  /** Upward impulse applied when jumping from the floor. */
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 })
  jumpImpulse = 20;

  /** Upward impulse applied after squashing a mob from above. */
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 })
  bounceImpulse = 16;

  @gdnode("AnimationPlayer")
  animationPlayer!: AnimationPlayer;

  @gdnode("MobDetector")
  mobDetector!: Area3D;

  private isDead = false;

  _ready(): void {
    this.listenSignal(this.mobDetector, "body_entered", () => {
      this.onMobDetectorBodyEntered();
    });
  }

  _physics_process(delta: number): void {
    let dirX = 0;
    let dirZ = 0;
    if (Input.isActionPressed("move_right")) dirX += 1;
    if (Input.isActionPressed("move_left")) dirX -= 1;
    if (Input.isActionPressed("move_back")) dirZ += 1;
    if (Input.isActionPressed("move_forward")) dirZ -= 1;
    if (dirX === 0 && dirZ === 0) {
      dirX = getVirtualMoveX();
      dirZ = getVirtualMoveZ();
    }

    if (dirX !== 0 || dirZ !== 0) {
      const direction = new Vector3(dirX, 0, dirZ).normalized();
      dirX = direction.x;
      dirZ = direction.z;
      this.owner.basis = Basis.lookingAt(direction);
      this.animationPlayer.speedScale = 4;
    } else {
      this.animationPlayer.speedScale = 1;
    }

    const currentVelocity = this.owner.velocity;
    let vy = currentVelocity.y;
    const jumpPressed = Input.isActionJustPressed("jump") || (this.owner.isOnFloor() && consumeVirtualJump());
    if (this.owner.isOnFloor() && jumpPressed) {
      vy += this.jumpImpulse;
    }
    vy -= this.fallAcceleration * delta;

    this.owner.velocity = new Vector3(dirX * this.speed, vy, dirZ * this.speed);
    this.owner.moveAndSlide();

    const collisionCount = Number(this.owner.getSlideCollisionCount());
    for (let index = 0; index < collisionCount; index += 1) {
      const collision = this.owner.getSlideCollision(index);
      const collider = collision ? (collision.getCollider() as Node | null) : null;
      if (collider && collider.isInGroup("mob")) {
        if (Vector3.UP.dot(collision.getNormal()) > 0.1) {
          const mob = asScript(collider, Mob);
          if (mob) {
            mob.squash();
          }
          const afterSlide = this.owner.velocity;
          this.owner.velocity = new Vector3(afterSlide.x, this.bounceImpulse, afterSlide.z);
          break;
        }
      }
    }

    const finalVelocity = this.owner.velocity;
    const currentRot = this.owner.rotation;
    this.owner.rotation = new Vector3(
      (Math.PI / 6) * (finalVelocity.y / Math.max(0.001, this.jumpImpulse)),
      currentRot.y,
      currentRot.z,
    );
  }

  die(): void {
    if (this.isDead) {
      return;
    }
    this.isDead = true;
    this.emitSignal("hit");
    this.owner.queueFree();
  }

  onMobDetectorBodyEntered(): void {
    this.die();
  }
}
