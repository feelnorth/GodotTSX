import {
  GodotBehaviour,
  GodotBehaviourContext,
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

  constructor(node: GodotObjectRef, context: GodotBehaviourContext) {
    super(node, context);
    this.typedApi = new GodotTypedApi(context.typedBridge);
    this.root = this.typedApi.wrapObject(Node3D, node.nativeObject);
  }

  async Start(): Promise<void> {
    JSGameManager.instance = this;
    await this.spawnBall();
  }

  OnExitTree(): void {
    this.recordEvent("basketball-ts-manager-exit-tree", {
      ball: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
    });
  }

  OnDestroy(): void {
    this.recordEvent("basketball-ts-manager-destroyed", {
      ball: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
    });
    if (JSGameManager.instance === this) {
      JSGameManager.instance = null;
    }
    this.currentBall = null;
    this.currentScoringBall = null;
    this.prescoreBalls.clear();
  }

  async Update(): Promise<void> {
    const expectPressTimeMax = 1000;
    const input = this.context.CS.Input;
    const contacts = await input.getTouchCount();
    const primaryDown = await input.GetMouseButtonDown(godotMouseButtonLeft);
    if (!this.pressed && (primaryDown || contacts !== 0)) {
      this.pressed = this.context.now();
      this.useTouch = contacts !== 0;
    }
    const primaryUp = await input.GetMouseButtonUp(godotMouseButtonLeft);
    if (this.pressed && (this.useTouch ? contacts === 0 : primaryUp)) {
      const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
      await this.shootBall(power);
      this.pressed = 0;
      this.useTouch = false;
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
    const shotId = ++this.shotSequence;
    this.currentBall = null;
    this.currentScoringBall = shotBall;
    const velocity = await this.getShotVelocity(power);
    shotBall.freeze = false;
    shotBall.linearVelocity = new Vector3(0, 0, 0);
    shotBall.applyCentralImpulse(velocity);
    this.recordEvent("basketball-ts-shot", {
      power,
      velocity: velocity.toGodotVariant(),
      ball: this.ballEventRef(shotBall),
    });
    this.context.setTimeout(() => {
      if (this.shotSequence === shotId && this.currentBall === null) {
        void this.spawnBall();
      } else {
        this.recordEvent("basketball-ts-stale-respawn-skipped", {
          shotId,
          shotBall: this.ballEventRef(shotBall),
          currentBall: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
        });
      }
    }, 500);
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
      shotId,
      ball: this.ballEventRef(shotBall),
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
    const loadedScene = ResourceLoader.load(basketballBallScenePath, "PackedScene");
    const packedScene = this.typedApi.wrapObject(PackedScene, loadedScene);
    const ballNode = packedScene.instantiate();
    const ball = this.typedApi.wrapObject(RigidBody3D, ballNode);
    const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
    ball.name = ballHandle;
    this.root.addChild(ball);
    const spawnPoint = this.asNode3D(this.root.getNode("../BallSpawnPoint"));
    ball.position = this.toVector3(spawnPoint.position);
    this.currentBall = ball;
    this.currentBall.freeze = true;
    this.currentBall.mass = 1.0;
    this.recordEvent("basketball-ts-ball-spawned", {
      ball: this.ballEventRef(this.currentBall),
    });
  }

  async getShotVelocity(power: number): Promise<Vector3> {
    const clampedPower = Math.max(0, Math.min(1, power));
    const horizontalSpeed = 1.0 + 2.0 * clampedPower;
    const verticalSpeed = 3.0 + 6.0 * clampedPower;
    const spawnPosition = this.toVector3(this.asNode3D(this.root.getNode("../BallSpawnPoint")).position);
    const targetPosition = this.toVector3(this.asNode3D(this.root.getNode("../ScoredTrigger")).position);
    const deltaX = targetPosition.x - spawnPosition.x;
    const deltaZ = targetPosition.z - spawnPosition.z;
    const horizontalLength = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);
    const directionX = horizontalLength > 0.0001 ? deltaX / horizontalLength : 1.0;
    const directionZ = horizontalLength > 0.0001 ? deltaZ / horizontalLength : 0.0;
    return new Vector3(directionX * horizontalSpeed, verticalSpeed, directionZ * horizontalSpeed);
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

  protected ballEventRef(ball: RigidBody3D): GodotVariantInput {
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
