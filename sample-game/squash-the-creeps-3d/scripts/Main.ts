import {
  CharacterBody3D,
  Control,
  DirectionalLight3D,
  GodotBehaviour,
  InputEvent,
  Node,
  PackedScene,
  PathFollow3D,
  RenderingServer,
  ResourceLoader,
  Timer,
  Vector3,
  asScript,
  gdclass,
  gdcomp,
  gdexport,
  gdnode,
} from "godottsx/godot";
import { Mob } from "./Mob";
import { ScoreLabel } from "./ScoreLabel";
import { TouchControls, resetVirtualInput } from "./TouchControls";

@gdclass({ name: "Main", base: "Node" })
export class Main extends GodotBehaviour<Node> {
  @gdexport({ type: "resource", hintString: "PackedScene" })
  mobScene: PackedScene | null = null;

  /**
   * Optional burst spawn count at startup for reproducible 3-way
   * GDScript vs C# (.NET) vs GodotTSX (TypeScript) stress benchmarks (0 = official 1:1 gameplay).
   */
  @gdexport({ type: "int", min: 0, max: 2000, step: 50 })
  stressMobBurst = 0;

  @gdnode("UserInterface/Retry")
  retryOverlay!: Control;

  @gdnode("UserInterface/TouchControls")
  touchControlsOverlay!: Control | null;

  @gdcomp(TouchControls, "UserInterface/TouchControls")
  touchControls!: TouchControls | null;

  @gdnode("MobTimer")
  mobTimer!: Timer;

  @gdnode("SpawnPath/SpawnLocation")
  spawnLocation!: PathFollow3D;

  @gdnode("Player")
  playerNode!: CharacterBody3D;

  @gdcomp(ScoreLabel, "UserInterface/ScoreLabel")
  scoreLabel!: ScoreLabel;

  private spawnedMobCount = 0;

  _ready(): void {
    if (RenderingServer.getCurrentRenderingMethod() === "gl_compatibility") {
      // Match official Squash the Creeps (3D) Compatibility / WebGL2 lighting parity.
      RenderingServer.directionalSoftShadowFilterSetQuality(3);
      const sun = this.owner.getNodeOrNull("DirectionalLight3D") as DirectionalLight3D | null;
      if (sun) {
        sun.skyMode = 2; // SKY_MODE_SKY_ONLY
        const cloned = sun.duplicate() as DirectionalLight3D | null;
        if (cloned) {
          cloned.lightEnergy = 0.35;
          cloned.skyMode = 1; // SKY_MODE_LIGHT_ONLY
          this.owner.addChild(cloned);
        }
      }
    }

    this.retryOverlay.hide();
    resetVirtualInput();
    if (this.touchControls) {
      this.touchControls.resetAll();
    }
    if (this.touchControlsOverlay) {
      this.touchControlsOverlay.show();
    }
    this.listenSignal(this.mobTimer, "timeout", () => {
      this.onMobTimerTimeout();
    });
    this.listenSignal(this.playerNode, "hit", () => {
      this.onPlayerHit();
    });

    if (this.stressMobBurst > 0) {
      this.spawnStressWave(this.stressMobBurst);
    }
  }

  _input(event: InputEvent): void {
    if (!this.retryOverlay || !this.retryOverlay.visible) {
      return;
    }
    const acceptPressed = typeof event.isActionPressed === "function" && event.isActionPressed("ui_accept");
    const cls = typeof event.getClass === "function" ? event.getClass() : "";
    const pointerPressed =
      (cls === "InputEventMouseButton" || cls === "InputEventScreenTouch") &&
      typeof event.isPressed === "function" &&
      event.isPressed();
    if (acceptPressed || pointerPressed) {
      this.owner.getTree().reloadCurrentScene();
    }
  }

  spawnMob(): CharacterBody3D | null {
    const scene = this.mobScene ?? (ResourceLoader.load("res://Mob.tscn") as PackedScene | null);
    if (!scene) {
      return null;
    }
    const mobNode = scene.instantiate() as CharacterBody3D | null;
    if (!mobNode) {
      return null;
    }

    this.spawnLocation.progressRatio = Math.random();
    const spawnPos = this.spawnLocation.position;
    const player = this.owner.getNodeOrNull("Player") as CharacterBody3D | null;
    const playerPos = player ? player.position : Vector3.ZERO;

    mobNode.position = spawnPos;
    this.owner.addChild(mobNode);
    const mob = asScript(mobNode, Mob);
    if (mob) {
      mob.initialize(spawnPos, playerPos);
    }

    this.listenSignal(mobNode, "squashed", () => {
      if (this.scoreLabel) {
        this.scoreLabel.onMobSquashed();
      }
    });
    this.spawnedMobCount += 1;
    return mobNode;
  }

  spawnStressWave(count: number): number {
    let created = 0;
    for (let i = 0; i < count; i += 1) {
      if (this.spawnMob()) {
        created += 1;
      }
    }
    return created;
  }

  getSpawnedMobCount(): number {
    return this.spawnedMobCount;
  }

  onMobTimerTimeout(): void {
    this.spawnMob();
  }

  onPlayerHit(): void {
    this.mobTimer.stop();
    resetVirtualInput();
    if (this.touchControls) {
      this.touchControls.resetAll();
    }
    if (this.touchControlsOverlay) {
      this.touchControlsOverlay.hide();
    }
    this.retryOverlay.show();
  }
}
