import {
  GodotBehaviour,
  GodotBehaviourContext,
  GodotObjectRef,
  GodotVariantInput,
  Node,
  Node3D,
  PackedScene,
  ResourceLoader,
  RigidBody3D,
  Vector3,
  createGodotBehaviourContext,
} from "jsbradge/godot";

const godotMouseButtonLeft = 1;
const basketballBallScenePath = "res://scenes/basketball/basketball_ball.tscn";

class JSGameManager extends GodotBehaviour<GodotObjectRef> {
  public static instance: JSGameManager;

  public currentBall: RigidBody3D | null = null;
  public currentScoringBall: RigidBody3D | null = null;
  protected readonly root: Node3D;
  protected pressed = 0;
  protected useTouch = false;
  protected spawningBall: Promise<void> | null = null;
  protected shotSequence = 0;
  protected spawnedBallSequence = 0;
  protected score = 0;
  protected prescoreBallHandles = new Set<string>();

  constructor(node: GodotObjectRef, context?: GodotBehaviourContext) {
    super(node, createGodotBehaviourContext(node.bridge, context));
    this.root = new Node3D(node.handle);
  }

  async Start(): Promise<void> {
    JSGameManager.instance = this;
    await this.spawnBall();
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
      ball: shotBall.toVariant(),
    });
    this.context.setTimeout(() => {
      if (this.shotSequence === shotId && this.currentBall === null) {
        void this.spawnBall();
      } else {
        this.recordEvent("basketball-ts-stale-respawn-skipped", {
          shotId,
          shotBall: shotBall.toVariant(),
          currentBall: this.currentBall?.toVariant(),
        });
      }
    }, 500);
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
      shotId,
      ball: shotBall.toVariant(),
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
    const packedScene = new PackedScene(loadedScene.typedObjectHandle);
    const ballNode = packedScene.instantiate();
    const ball = new RigidBody3D(ballNode.typedObjectHandle);
    const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
    ball.name = ballHandle;
    this.root.addChild(ball);
    const spawnPoint = this.asNode3D(this.root.getNode("../BallSpawnPoint"));
    ball.position = this.toVector3(spawnPoint.position);
    this.currentBall = ball;
    this.currentBall.freeze = true;
    this.currentBall.mass = 1.0;
    this.recordEvent("basketball-ts-ball-spawned", {
      ball: this.currentBall.toVariant(),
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
    this.prescoreBallHandles.add(String(ball.handle));
    this.recordEvent("basketball-ts-prescore-recorded", {
      ball: ball.toVariant(),
    });
  }

  recordScore(ball: GodotObjectRef): void {
    const handle = String(ball.handle);
    if (!this.prescoreBallHandles.has(handle)) {
      return;
    }
    this.prescoreBallHandles.delete(handle);
    this.score += 1;
    if (this.currentScoringBall && String(this.currentScoringBall.typedObjectHandle) === handle) {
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
    return new Node3D(node.typedObjectHandle);
  }

  protected toVector3(value: Vector3 | { readonly x: number; readonly y: number; readonly z: number }): Vector3 {
    return value instanceof Vector3 ? value : new Vector3(value.x, value.y, value.z);
  }
}

export { JSGameManager };
