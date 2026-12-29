import {
  Color,
  GodotBehaviour,
  Polygon2D,
  RigidBody2D,
  Vector2,
  VisibleOnScreenNotifier2D,
  gdclass,
  gdnode,
} from "godottsx/godot";

@gdclass({ name: "Mob", base: "RigidBody2D" })
export class Mob extends GodotBehaviour<RigidBody2D> {
  @gdnode("BodyPolygon")
  bodyPolygon!: Polygon2D;

  @gdnode("VisibleOnScreenNotifier2D")
  visibilityNotifier!: VisibleOnScreenNotifier2D;

  private archetypeName = "swimmer";

  _ready(): void {
    this.configureArchetype(Math.floor(Math.random() * 3));
    this.listenSignal(this.visibilityNotifier, "screen_exited", () => {
      this.owner.queueFree();
    });
  }

  configureArchetype(kindIndex: number): void {
    const slot = ((kindIndex % 3) + 3) % 3;
    if (slot === 0) {
      this.archetypeName = "swimmer";
      this.bodyPolygon.color = new Color(0.95, 0.36, 0.32, 1);
      this.bodyPolygon.scale = new Vector2(1, 0.92);
    } else if (slot === 1) {
      this.archetypeName = "flyer";
      this.bodyPolygon.color = new Color(0.96, 0.68, 0.22, 1);
      this.bodyPolygon.scale = new Vector2(0.88, 1.15);
    } else {
      this.archetypeName = "walker";
      this.bodyPolygon.color = new Color(0.68, 0.42, 0.94, 1);
      this.bodyPolygon.scale = new Vector2(1.08, 1.05);
    }
  }

  getArchetypeName(): string {
    return this.archetypeName;
  }
}
