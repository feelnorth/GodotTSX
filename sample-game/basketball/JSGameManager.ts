import {
  GodotBehaviour,
  GodotBehaviourContext,
  NOTIFICATION_PREDELETE,
  GodotObjectRef,
  GodotTypedApi,
  GodotVariantInput,
  NativeTypedGodotObject,
  Node,
  Node3D,
  PackedScene,
  ResourceLoader,
  RigidBody3D,
  Vector3,
} from "godottsx/godot";

const godotMouseButtonLeft = 1;
const basketballBallScenePath = "res://scenes/basketball/basketball_ball.tscn";
const basketballBallName = /^basketball_ball_(\d+)$/;
const ZERO_VECTOR3 = new Vector3(0, 0, 0);

type BallEvent = { readonly name: string; readonly className: string; readonly typedClassId: number };

class JSGameManager extends GodotBehaviour<GodotObjectRef> {
  public static instance: JSGameManager | null = null;

  public currentBall: RigidBody3D | null = null;
  public currentScoringBall: RigidBody3D | null = null;
  protected readonly root: Node3D;
  protected readonly typedApi: GodotTypedApi;
  protected pressed = 0;
  protected useTouch = false;
  protected spawningBall: Promise<void> | null = null;
  protected shotSequence = 0;
  protected spawnedBallSequence = 0;
  protected score = 0;
  protected prescoreBalls = new Set<NativeTypedGodotObject>();
  private readyBallEvent: BallEvent | null = null;
  private resumeRespawn = false;
  private cachedBallScene: PackedScene | null = null;
  private cachedSpawnPosition: Vector3 | null = null;
  private cachedTargetPosition: Vector3 | null = null;

  constructor(node: GodotObjectRef, context: GodotBehaviourContext) {
    super(node, context);
    this.typedApi = new GodotTypedApi(context.typedBridge);
    this.root = this.typedApi.wrapObject(Node3D, node.nativeObject);
  }

  async _ready(): Promise<void> {
    JSGameManager.instance = this;
    await this.spawnBall();
  }

  OnReload(): void {
    JSGameManager.instance = this;
    this.cachedBallScene = null;
    this.cachedSpawnPosition = null;
    this.cachedTargetPosition = null;
    let newestReady = 0;
    const childCount = Number(this.root.getChildCount());
    for (let index = 0; index < childCount; index += 1) {
      const child = this.root.getChild(index);
      const name = basketballBallName.exec(child.name);
      if (!name || !child.isClass("RigidBody3D")) continue;
      const sequence = Number(name[1]);
      this.spawnedBallSequence = Math.max(this.spawnedBallSequence, sequence);
      const ball = this.typedApi.wrapObject(RigidBody3D, child);
      if (ball.freeze && sequence > newestReady) {
        newestReady = sequence;
        this.currentBall = ball;
        this.readyBallEvent = this.ballEventRef(ball);
      }
    }
    this.resumeRespawn = this.currentBall === null;
  }

  _exit_tree(): void {
    this.pressed = 0;
    this.useTouch = false;
    this.resumeRespawn = this.currentBall === null;
    this.recordEvent("basketball-ts-manager-exit-tree", {
      ball: this.readyBallEvent,
    });
  }

  _notification(what: number): void {
    if (what !== NOTIFICATION_PREDELETE) return;
    const ball = this.readyBallEvent;
    if (JSGameManager.instance === this) {
      JSGameManager.instance = null;
    }
    this.currentBall = null;
    this.currentScoringBall = null;
    this.prescoreBalls.clear();
    this.readyBallEvent = null;
    this.cachedBallScene = null;
    this.cachedSpawnPosition = null;
    this.cachedTargetPosition = null;
    this.recordEvent("basketball-ts-manager-destroyed", { ball });
  }

  _process(): void {
    if (this.resumeRespawn && this.root.isInsideTree()) {
      this.resumeRespawn = false;
      this.scheduleRespawn(this.shotSequence, null);
    }
    const expectPressTimeMax = 1000;
    const input = this.context.CS.Input;
    const contacts = typeof input.getTouchCountSync === "function" ? input.getTouchCountSync() : 0;
    const primaryDown = typeof input.isMouseButtonDownSync === "function"
      ? input.isMouseButtonDownSync(godotMouseButtonLeft)
      : false;
    if (!this.pressed && (primaryDown || contacts !== 0)) {
      this.pressed = this.context.now();
      this.useTouch = contacts !== 0;
    }
    const primaryUp = typeof input.isMouseButtonUpSync === "function"
      ? input.isMouseButtonUpSync(godotMouseButtonLeft)
      : false;
    if (this.pressed && (this.useTouch ? contacts === 0 : primaryUp)) {
      const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
      this.pressed = 0;
      this.useTouch = false;
      void this.shootBall(power);
    }
  }

  async shootBall(power: number): Promise<void> {
    if (!this.currentBall) {
      this.recordEvent("basketball-ts-shot-skipped", {
        reason: "no-ready-ball",
      });
      if (!this.currentScoringBall) {
        await this.spawnBall();
      }
      return;
    }
    const shotBall = this.currentBall;
    const shotBallEvent = this.readyBallEvent ?? this.ballEventRef(shotBall);
    const shotId = ++this.shotSequence;
    this.currentBall = null;
    this.readyBallEvent = null;
    this.currentScoringBall = shotBall;
    const velocity = await this.getShotVelocity(power);
    shotBall.freeze = false;
    shotBall.linearVelocity = ZERO_VECTOR3;
    shotBall.applyCentralImpulse(velocity);
    this.recordEvent("basketball-ts-shot", {
      power,
      velocity: velocity.toGodotVariant(),
      ball: shotBallEvent,
    });
    this.scheduleRespawn(shotId, shotBallEvent);
  }

  private scheduleRespawn(shotId: number, shotBall: BallEvent | null): void {
    this.context.setTimeout(() => {
      if (this.shotSequence === shotId && this.currentBall === null) {
        void this.spawnBall();
      } else {
        this.recordEvent("basketball-ts-stale-respawn-skipped", {
          shotId,
          shotBall,
          currentBall: this.readyBallEvent,
        });
      }
    }, 500);
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
      shotId,
      ball: shotBall,
    });
  }

  async spawnBall(): Promise<void> {
    if (this.currentBall) {
      return;
    }
    if (this.spawningBall) {
      await this.spawningBall;
      return;
    }
    this.spawningBall = this.createBall();
    try {
      await this.spawningBall;
    } finally {
      this.spawningBall = null;
    }
  }

  protected async createBall(): Promise<void> {
    let packedScene = this.cachedBallScene;
    if (packedScene === null) {
      const loadedScene = ResourceLoader.load(basketballBallScenePath, "PackedScene");
      packedScene = this.typedApi.wrapObject(PackedScene, loadedScene);
      this.cachedBallScene = packedScene;
    }
    const ballNode = packedScene.instantiate();
    const ball = this.typedApi.wrapObject(RigidBody3D, ballNode);
    const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
    ball.name = ballHandle;
    this.root.addChild(ball);
    ball.position = this.getSpawnPosition();
    this.currentBall = ball;
    this.currentBall.freeze = true;
    this.currentBall.mass = 1.0;
    this.readyBallEvent = this.ballEventRef(ball);
    this.recordEvent("basketball-ts-ball-spawned", {
      ball: this.readyBallEvent,
    });
  }

  async getShotVelocity(power: number): Promise<Vector3> {
    const clampedPower = Math.max(0, Math.min(1, power));
    const horizontalSpeed = 1.0 + 2.0 * clampedPower;
    const verticalSpeed = 3.0 + 6.0 * clampedPower;
    const spawnPosition = this.getSpawnPosition();
    const targetPosition = this.getTargetPosition();
    const deltaX = targetPosition.x - spawnPosition.x;
    const deltaZ = targetPosition.z - spawnPosition.z;
    const horizontalLength = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);
    const directionX = horizontalLength > 0.0001 ? deltaX / horizontalLength : 1.0;
    const directionZ = horizontalLength > 0.0001 ? deltaZ / horizontalLength : 0.0;
    return new Vector3(directionX * horizontalSpeed, verticalSpeed, directionZ * horizontalSpeed);
  }

  protected getSpawnPosition(): Vector3 {
    if (this.cachedSpawnPosition === null) {
      this.cachedSpawnPosition = this.toVector3(this.asNode3D(this.root.getNode("../BallSpawnPoint")).position);
    }
    return this.cachedSpawnPosition;
  }

  protected getTargetPosition(): Vector3 {
    if (this.cachedTargetPosition === null) {
      this.cachedTargetPosition = this.toVector3(this.asNode3D(this.root.getNode("../ScoredTrigger")).position);
    }
    return this.cachedTargetPosition;
  }

  recordPrescore(ball: GodotObjectRef): void {
    this.prescoreBalls.add(ball.nativeObject);
    this.recordEvent("basketball-ts-prescore-recorded", {
      ball: ball.toVariant(),
    });
  }

  recordScore(ball: GodotObjectRef): void {
    const nativeObject = ball.nativeObject;
    if (!this.prescoreBalls.has(nativeObject)) {
      return;
    }
    this.prescoreBalls.delete(nativeObject);
    this.score += 1;
    if (
      this.currentScoringBall !== null &&
      this.typedApi.unwrapObject(this.currentScoringBall) === nativeObject
    ) {
      this.currentScoringBall = null;
    }
    this.recordEvent("basketball-ts-score-recorded", {
      score: this.score,
      ball: ball.toVariant(),
    });
  }

  contextForEvents(): GodotBehaviourContext {
    return this.context;
  }

  protected recordEvent(type: string, detail?: GodotVariantInput): void {
    if (typeof this.context.recordEvent === "function") {
      this.context.recordEvent(type, detail);
    }
  }

  protected asNode3D(node: Node): Node3D {
    return this.typedApi.wrapObject(Node3D, node);
  }

  protected ballEventRef(ball: RigidBody3D): BallEvent {
    return {
      name: ball.name,
      className: "RigidBody3D",
      typedClassId: ball.typedClassId,
    };
  }

  protected toVector3(value: Vector3 | { readonly x: number; readonly y: number; readonly z: number }): Vector3 {
    return value instanceof Vector3 ? value : new Vector3(value.x, value.y, value.z);
  }
}

export { JSGameManager };
