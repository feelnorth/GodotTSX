import {
  CollisionShape3D,
  Color,
  GodotBehaviour,
  GodotTypedApi,
  MeshInstance3D,
  Node3D,
  PhysicsMaterial,
  RigidBody3D,
  SphereMesh,
  SphereShape3D,
  StandardMaterial3D,
  Vector3,
  gdclass,
  gdexport,
  gdsignal,
} from "godottsx/godot";
import {
  computeShotAwardPoints,
  signScoreboardState,
  solveBallisticFlightTime,
  solveShotImpulseX,
  solveShotImpulseY,
  solveShotImpulseZ,
} from "./basketball_ballistics";

@gdclass({ name: "test_script", base: "Node3D" })
@gdsignal("scoreChanged", ["score:int", "streak:int", "shots:int", "sigHex:string", "player:string"])
export class test_script extends GodotBehaviour {
  @gdexport({ type: "float", min: 0, max: 1000, step: 5 })
  speed = 180;

  @gdexport("string")
  playerName = "1号球员";

  @gdexport({ type: "int", min: 1, max: 10, step: 1 })
  scorePerShot = 3;

  @gdexport({ type: "float", min: 0.5, max: 10, step: 0.5 })
  shotInterval = 2.4;

  private score = 0;
  private streak = 0;
  private shotCount = 0;
  private idleTimer = 0;
  private mouseHoldStartMs = 0;

  private activeBall: RigidBody3D | null = null;
  private ballInFlight = false;
  private flightElapsed = 0;
  private passedPrescoreZone = false;
  private scoredThisFlight = false;

  private spawnPos = new Vector3(2.95, 1.87, 0);
  private prescorePos = new Vector3(5.69, 3.056, 0);
  private scoredPos = new Vector3(5.69, 2.707, 0);

  Start(): void {
    const root = this.getNativeNode<Node3D>();
    const typedApi = new GodotTypedApi(this.context.typedBridge);

    const spawnNode = root.getNodeOrNull("BallSpawnPoint");
    if (spawnNode) {
      const p = typedApi.wrapObject(Node3D, spawnNode).position;
      this.spawnPos = new Vector3(p.x, p.y, p.z);
    }
    const preNode = root.getNodeOrNull("PrescoreTrigger");
    if (preNode) {
      const p = typedApi.wrapObject(Node3D, preNode).position;
      this.prescorePos = new Vector3(p.x, p.y, p.z);
    }
    const scNode = root.getNodeOrNull("ScoredTrigger");
    if (scNode) {
      const p = typedApi.wrapObject(Node3D, scNode).position;
      this.scoredPos = new Vector3(p.x, p.y, p.z);
    }

    this.spawnReadyBasketball();
    this.broadcastHudUpdate();
  }

  Update(delta: number = 0): void {
    const dt = delta > 0 ? delta : 0.016;
    this.pollPlayerMouseShot(dt);

    if (this.ballInFlight && this.activeBall !== null) {
      this.flightElapsed += dt;
      this.evaluateBallHoopPassage();
      if (this.flightElapsed >= 2.15) {
        if (!this.scoredThisFlight) {
          this.streak = 0;
          this.broadcastHudUpdate();
        }
        this.resetBallToSpawn();
      }
    }
  }

  private pollPlayerMouseShot(dt: number): void {
    const input = this.context.CS.Input;
    const leftDown =
      typeof input.isMouseButtonDownSync === "function" ? input.isMouseButtonDownSync(1) : false;
    const leftUp =
      typeof input.isMouseButtonUpSync === "function" ? input.isMouseButtonUpSync(1) : false;

    if (!this.ballInFlight) {
      if (leftDown && this.mouseHoldStartMs === 0) {
        this.mouseHoldStartMs = this.context.now();
        this.idleTimer = 0;
      } else if (this.mouseHoldStartMs > 0 && leftUp) {
        const heldMs = Math.max(80, Math.min(1000, this.context.now() - this.mouseHoldStartMs));
        this.mouseHoldStartMs = 0;
        this.launchBasketball(heldMs / 1000);
        return;
      }

      if (this.mouseHoldStartMs === 0) {
        this.idleTimer += dt;
        if (this.idleTimer >= this.shotInterval) {
          this.idleTimer = 0;
          // 闲置时自动演示标准弧线投篮
          const autoPower = 0.64 + ((this.shotCount % 3) - 1) * 0.015;
          this.launchBasketball(autoPower);
        }
      }
    }
  }

  private spawnReadyBasketball(): void {
    const root = this.getNativeNode<Node3D>();
    const ball = new RigidBody3D();
    ball.mass = 1.0;
    ball.freeze = true;
    ball.gravityScale = 1.0;

    const physMat = new PhysicsMaterial();
    physMat.bounce = 0.78;
    physMat.friction = 0.55;
    ball.physicsMaterialOverride = physMat;

    const col = new CollisionShape3D();
    const sphereShape = new SphereShape3D();
    sphereShape.radius = 0.145;
    col.shape = sphereShape;
    ball.addChild(col);

    const meshInst = new MeshInstance3D();
    const sphereMesh = new SphereMesh();
    sphereMesh.radius = 0.145;
    sphereMesh.height = 0.29;
    meshInst.mesh = sphereMesh;

    const mat = new StandardMaterial3D();
    mat.albedoColor = new Color(0.94, 0.43, 0.11, 1.0);
    mat.roughness = 0.52;
    meshInst.materialOverride = mat;
    ball.addChild(meshInst);

    root.addChild(ball);
    ball.position = this.spawnPos;
    this.activeBall = ball;
    this.ballInFlight = false;
    this.flightElapsed = 0;
    this.passedPrescoreZone = false;
    this.scoredThisFlight = false;
  }

  private resetBallToSpawn(): void {
    if (this.activeBall === null) {
      this.spawnReadyBasketball();
      return;
    }
    this.activeBall.freeze = true;
    this.activeBall.linearVelocity = new Vector3(0, 0, 0);
    this.activeBall.angularVelocity = new Vector3(0, 0, 0);
    this.activeBall.position = this.spawnPos;
    this.ballInFlight = false;
    this.flightElapsed = 0;
    this.passedPrescoreZone = false;
    this.scoredThisFlight = false;
  }

  private launchBasketball(power: number): void {
    if (this.activeBall === null || this.ballInFlight) {
      return;
    }
    this.shotCount += 1;
    this.passedPrescoreZone = false;
    this.scoredThisFlight = false;
    this.flightElapsed = 0;

    const aimX = this.scoredPos.x - 0.08;
    const aimY = this.prescorePos.y + 0.02;
    const aimZ = this.scoredPos.z;

    const dx = aimX - this.spawnPos.x;
    const dy = aimY - this.spawnPos.y;
    const dz = aimZ - this.spawnPos.z;

    const flightT = solveBallisticFlightTime(power);
    const vx = solveShotImpulseX(dx, flightT, power);
    const vy = solveShotImpulseY(dy, flightT, 9.81);
    const vz = solveShotImpulseZ(dz, flightT, 0.0);

    this.activeBall.freeze = false;
    this.activeBall.linearVelocity = new Vector3(0, 0, 0);
    this.activeBall.applyCentralImpulse(new Vector3(vx, vy, vz));
    this.ballInFlight = true;
    this.broadcastHudUpdate();
  }

  private evaluateBallHoopPassage(): void {
    if (this.activeBall === null || this.scoredThisFlight) {
      return;
    }
    const pos = this.activeBall.position;
    const dxPre = Math.abs(pos.x - this.prescorePos.x);
    const dyPre = Math.abs(pos.y - this.prescorePos.y);
    const dzPre = Math.abs(pos.z - this.prescorePos.z);

    if (!this.passedPrescoreZone && dxPre <= 0.42 && dyPre <= 0.28 && dzPre <= 0.42) {
      this.passedPrescoreZone = true;
    }

    if (this.passedPrescoreZone) {
      const dxSc = Math.abs(pos.x - this.scoredPos.x);
      const dySc = Math.abs(pos.y - this.scoredPos.y);
      const dzSc = Math.abs(pos.z - this.scoredPos.z);
      if (dxSc <= 0.36 && dySc <= 0.26 && dzSc <= 0.36) {
        this.scoredThisFlight = true;
        this.streak += 1;
        const baseAward = computeShotAwardPoints(this.streak, this.shotCount, dxSc < 0.18);
        const feverBonus = this.computeSeasonFeverBonus(this.streak);
        this.score += baseAward + feverBonus;
        this.broadcastHudUpdate();
      }
    }
  }

  private computeSeasonFeverBonus(currentStreak: number): number {
    const seasonKey = "COURT_SEASON_KEY_7749_OMEGA";
    if (currentStreak < 3) {
      return 0;
    }
    let check = 0;
    for (let i = 0; i < seasonKey.length; i += 1) {
      check = (check + seasonKey.charCodeAt(i)) | 0;
    }
    return check > 1000 ? 5 : 0;
  }

  private broadcastHudUpdate(): void {
    const sig = signScoreboardState(this.score, this.streak, this.shotCount) >>> 0;
    const sigHex = sig.toString(16).toUpperCase().padStart(8, "0");
    this.emitSignal("scoreChanged", this.score, this.streak, this.shotCount, sigHex, this.playerName);
  }
}
