import {
  Area2D,
  CanvasLayer,
  GodotBehaviour,
  Marker2D,
  Node,
  PackedScene,
  PathFollow2D,
  ResourceLoader,
  RigidBody2D,
  Timer,
  Vector2,
  asScript,
  gdclass,
  gdcomp,
  gdexport,
  gdnode,
} from "godottsx/godot";
import { Hud } from "./Hud";
import { Mob } from "./Mob";
import { Player } from "./Player";

@gdclass({ name: "Main", base: "Node" })
export class Main extends GodotBehaviour<Node> {
  @gdexport({ type: "resource", hintString: "PackedScene" })
  mobScene: PackedScene | null = null;

  @gdexport({ type: "float", min: 50, max: 600, step: 10 })
  minMobSpeed = 150;

  @gdexport({ type: "float", min: 50, max: 800, step: 10 })
  maxMobSpeed = 250;

  @gdexport({ type: "int", min: 0, max: 2000, step: 50 })
  stressMobBurst = 0;

  @gdnode("Player")
  playerNode!: Area2D;

  @gdcomp(Player, "Player")
  player!: Player;

  @gdnode("HUD")
  hudNode!: CanvasLayer;

  @gdcomp(Hud, "HUD")
  hud!: Hud;

  @gdnode("MobTimer")
  mobTimer!: Timer;

  @gdnode("ScoreTimer")
  scoreTimer!: Timer;

  @gdnode("StartTimer")
  startTimer!: Timer;

  @gdnode("StartPosition")
  startPosition!: Marker2D;

  @gdnode("MobPath/MobSpawnLocation")
  mobSpawnLocation!: PathFollow2D;

  private score = 0;
  private spawnedMobCount = 0;

  _ready(): void {
    this.listenSignal(this.playerNode, "hit", () => {
      this.gameOver();
    });
    this.listenSignal(this.hudNode, "start_game", () => {
      this.newGame();
    });
    this.listenSignal(this.startTimer, "timeout", () => {
      this.onStartTimerTimeout();
    });
    this.listenSignal(this.scoreTimer, "timeout", () => {
      this.onScoreTimerTimeout();
    });
    this.listenSignal(this.mobTimer, "timeout", () => {
      this.onMobTimerTimeout();
    });

    if (this.stressMobBurst > 0) {
      this.newGame();
      this.spawnStressWave(this.stressMobBurst);
    }
  }

  newGame(): void {
    this.owner.getTree().callGroup("mobs", "queue_free");
    this.score = 0;
    this.player.start(this.startPosition.position);
    this.startTimer.start();
    this.hud.updateScore(this.score);
    this.hud.showMessage("Get Ready");
  }

  gameOver(): void {
    this.scoreTimer.stop();
    this.mobTimer.stop();
    void this.hud.showGameOver();
  }

  onStartTimerTimeout(): void {
    this.mobTimer.start();
    this.scoreTimer.start();
  }

  onScoreTimerTimeout(): void {
    this.score += 1;
    this.hud.updateScore(this.score);
  }

  onMobTimerTimeout(): void {
    this.spawnMob();
  }

  spawnMob(): RigidBody2D | null {
    const scene = this.mobScene ?? (ResourceLoader.load("res://Mob.tscn") as PackedScene | null);
    if (!scene) {
      return null;
    }
    const mobNode = scene.instantiate() as RigidBody2D | null;
    if (!mobNode) {
      return null;
    }

    this.mobSpawnLocation.progressRatio = Math.random();
    const spawnPos = this.mobSpawnLocation.position;
    let direction = this.mobSpawnLocation.rotation + Math.PI * 0.5;
    direction += (Math.random() - 0.5) * (Math.PI * 0.5);

    const speed = this.minMobSpeed + Math.random() * Math.max(0, this.maxMobSpeed - this.minMobSpeed);
    mobNode.position = spawnPos;
    mobNode.rotation = direction;
    mobNode.linearVelocity = new Vector2(Math.cos(direction) * speed, Math.sin(direction) * speed);

    this.owner.addChild(mobNode);
    const mobComp = asScript(mobNode, Mob);
    if (mobComp) {
      mobComp.configureArchetype(this.spawnedMobCount);
    }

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

  getScore(): number {
    return this.score;
  }

  getSpawnedMobCount(): number {
    return this.spawnedMobCount;
  }
}
