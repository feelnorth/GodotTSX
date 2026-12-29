import {
  Area2D,
  CollisionShape2D,
  GodotBehaviour,
  Input,
  InputEvent,
  Node,
  Polygon2D,
  Vector2,
  gdclass,
  gdexport,
  gdnode,
  gdsignal,
} from "godottsx/godot";

@gdclass({ name: "Player", base: "Area2D" })
@gdsignal("hit")
export class Player extends GodotBehaviour<Area2D> {
  @gdexport({ type: "float", min: 50, max: 1000, step: 10 })
  speed = 360;

  @gdexport({ type: "float", min: 200, max: 4096, step: 10 })
  arenaWidth = 480;

  @gdexport({ type: "float", min: 200, max: 4096, step: 10 })
  arenaHeight = 720;

  @gdnode("CollisionShape2D")
  collisionShape!: CollisionShape2D;

  @gdnode("BodyPolygon")
  bodyPolygon!: Polygon2D;

  private active = false;
  private pointerActive = false;
  private pointerTargetX = 240;
  private pointerTargetY = 450;

  _ready(): void {
    this.owner.hide();
    this.collisionShape.disabled = true;
    this.listenSignal(this.owner, "body_entered", (body: Node) => {
      this.onBodyEntered(body);
    });
  }

  _input(event: InputEvent): void {
    if (!this.active) {
      return;
    }
    const cls = typeof event.getClass === "function" ? event.getClass() : "";
    if (cls === "InputEventMouseButton" || cls === "InputEventScreenTouch") {
      const pressed = typeof event.isPressed === "function" && event.isPressed();
      this.pointerActive = pressed;
      if (pressed) {
        const pos = (event as unknown as { position?: Vector2 }).position;
        if (pos) {
          this.pointerTargetX = pos.x;
          this.pointerTargetY = pos.y;
        }
      }
    } else if ((cls === "InputEventMouseMotion" || cls === "InputEventScreenDrag") && this.pointerActive) {
      const pos = (event as unknown as { position?: Vector2 }).position;
      if (pos) {
        this.pointerTargetX = pos.x;
        this.pointerTargetY = pos.y;
      }
    }
  }

  _process(delta: number): void {
    if (!this.active) {
      return;
    }

    let vx = 0;
    let vy = 0;
    if (Input.isActionPressed("move_right")) vx += 1;
    if (Input.isActionPressed("move_left")) vx -= 1;
    if (Input.isActionPressed("move_down")) vy += 1;
    if (Input.isActionPressed("move_up")) vy -= 1;

    const currentPos = this.owner.position;
    if (vx === 0 && vy === 0 && this.pointerActive) {
      const dx = this.pointerTargetX - currentPos.x;
      const dy = this.pointerTargetY - currentPos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 6) {
        vx = dx / dist;
        vy = dy / dist;
      }
    }

    const len = Math.hypot(vx, vy);
    if (len > 0) {
      vx = (vx / len) * this.speed;
      vy = (vy / len) * this.speed;
      this.bodyPolygon.rotation = Math.atan2(vy, vx) + Math.PI * 0.5;
    }

    const margin = 22;
    const nextX = Math.max(margin, Math.min(this.arenaWidth - margin, currentPos.x + vx * delta));
    const nextY = Math.max(margin, Math.min(this.arenaHeight - margin, currentPos.y + vy * delta));
    this.owner.position = new Vector2(nextX, nextY);
  }

  start(spawnPos: Vector2): void {
    this.owner.position = spawnPos;
    this.bodyPolygon.rotation = 0;
    this.pointerActive = false;
    this.active = true;
    this.owner.show();
    this.collisionShape.disabled = false;
  }

  triggerHit(): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    this.pointerActive = false;
    this.owner.hide();
    this.collisionShape.setDeferred("disabled", true);
    this.emitSignal("hit");
  }

  onBodyEntered(_body: Node): void {
    this.triggerHit();
  }
}
