import {
  GodotBehaviour,
  GodotBehaviourContext,
  NOTIFICATION_PREDELETE,
  GodotObjectRef,
  GodotTypedApi,
  GodotVariantInput,
  Node3D,
  PackedScene,
  ResourceLoader,
  RigidBody3D,
  Vector3,
} from "godottsx/godot";

// 运行时验证工程使用的 TS 行为：启动时生成一个刚体；鼠标左键或触屏按下再松开时发射它，
// 然后重新生成。每一步都通过 recordEvent 写入运行时控制台，供各平台的验证脚本检查。
const mouseButtonLeft = 1;
const bodyScenePath = "res://scenes/runtime_probe/probe_body.tscn";
const pressTimeMaxMs = 1000;
const respawnDelayMs = 500;
const ZERO_VECTOR3 = new Vector3(0, 0, 0);

type BodyEvent = { readonly name: string; readonly className: string; readonly typedClassId: number };

class ProbeController extends GodotBehaviour<GodotObjectRef> {
  public static instance: ProbeController | null = null;

  public currentBody: RigidBody3D | null = null;
  protected readonly root: Node3D;
  protected readonly typedApi: GodotTypedApi;
  protected pressedAt = 0;
  protected useTouch = false;
  protected spawning: Promise<void> | null = null;
  protected actionSequence = 0;
  protected spawnedSequence = 0;
  private readyBodyEvent: BodyEvent | null = null;
  private resumeRespawn = false;
  private cachedBodyScene: PackedScene | null = null;

  constructor(node: GodotObjectRef, context: GodotBehaviourContext) {
    super(node, context);
    this.typedApi = new GodotTypedApi(context.typedBridge);
    this.root = this.typedApi.wrapObject(Node3D, node.nativeObject);
  }

  async _ready(): Promise<void> {
    ProbeController.instance = this;
    await this.spawnBody();
  }

  OnReload(): void {
    ProbeController.instance = this;
    this.cachedBodyScene = null;
    this.resumeRespawn = this.currentBody === null;
  }

  _exit_tree(): void {
    this.pressedAt = 0;
    this.useTouch = false;
    this.resumeRespawn = this.currentBody === null;
    this.recordEvent("probe-ts-manager-exit-tree", { body: this.readyBodyEvent });
  }

  _notification(what: number): void {
    if (what !== NOTIFICATION_PREDELETE) return;
    const body = this.readyBodyEvent;
    if (ProbeController.instance === this) {
      ProbeController.instance = null;
    }
    this.currentBody = null;
    this.readyBodyEvent = null;
    this.cachedBodyScene = null;
    this.recordEvent("probe-ts-manager-destroyed", { body });
  }

  _process(): void {
    if (this.resumeRespawn && this.root.isInsideTree()) {
      this.resumeRespawn = false;
      this.scheduleRespawn(this.actionSequence);
    }
    const input = this.context.CS.Input;
    const contacts = typeof input.getTouchCountSync === "function" ? input.getTouchCountSync() : 0;
    const primaryDown = typeof input.isMouseButtonDownSync === "function"
      ? input.isMouseButtonDownSync(mouseButtonLeft)
      : false;
    if (!this.pressedAt && (primaryDown || contacts !== 0)) {
      this.pressedAt = this.context.now();
      this.useTouch = contacts !== 0;
    }
    const primaryUp = typeof input.isMouseButtonUpSync === "function"
      ? input.isMouseButtonUpSync(mouseButtonLeft)
      : false;
    if (this.pressedAt && (this.useTouch ? contacts === 0 : primaryUp)) {
      const power = Math.min(pressTimeMaxMs, this.context.now() - this.pressedAt) / pressTimeMaxMs;
      this.pressedAt = 0;
      this.useTouch = false;
      this.launch(power);
    }
  }

  launch(power: number): void {
    const body = this.currentBody;
    if (body === null) {
      this.recordEvent("probe-ts-action-skipped", { reason: "no-ready-body" });
      void this.spawnBody();
      return;
    }
    const bodyEvent = this.readyBodyEvent ?? this.bodyEventRef(body);
    const actionId = ++this.actionSequence;
    this.currentBody = null;
    this.readyBodyEvent = null;
    const clamped = Math.max(0, Math.min(1, power));
    const impulse = new Vector3(0, 3 + 6 * clamped, -(1 + 2 * clamped));
    body.freeze = false;
    body.linearVelocity = ZERO_VECTOR3;
    body.applyCentralImpulse(impulse);
    this.recordEvent("probe-ts-action", {
      power: clamped,
      impulse: impulse.toGodotVariant(),
      body: bodyEvent,
    });
    this.scheduleRespawn(actionId);
  }

  private scheduleRespawn(actionId: number): void {
    this.context.setTimeout(() => {
      if (this.actionSequence === actionId && this.currentBody === null) {
        void this.spawnBody();
      } else {
        this.recordEvent("probe-ts-stale-respawn-skipped", { actionId });
      }
    }, respawnDelayMs);
    this.recordEvent("probe-ts-respawn-scheduled", { delayMs: respawnDelayMs, actionId });
  }

  async spawnBody(): Promise<void> {
    if (this.currentBody) return;
    if (this.spawning) {
      await this.spawning;
      return;
    }
    this.spawning = this.createBody();
    try {
      await this.spawning;
    } finally {
      this.spawning = null;
    }
  }

  protected async createBody(): Promise<void> {
    let scene = this.cachedBodyScene;
    if (scene === null) {
      scene = this.typedApi.wrapObject(PackedScene, ResourceLoader.load(bodyScenePath, "PackedScene"));
      this.cachedBodyScene = scene;
    }
    const body = this.typedApi.wrapObject(RigidBody3D, scene.instantiate());
    body.name = `probe_body_${++this.spawnedSequence}`;
    this.root.addChild(body);
    body.position = new Vector3(0, 1, 0);
    body.freeze = true;
    this.currentBody = body;
    this.readyBodyEvent = this.bodyEventRef(body);
    this.recordEvent("probe-ts-body-spawned", { body: this.readyBodyEvent });
  }

  protected recordEvent(type: string, detail?: GodotVariantInput): void {
    if (typeof this.context.recordEvent === "function") {
      this.context.recordEvent(type, detail);
    }
  }

  protected bodyEventRef(body: RigidBody3D): BodyEvent {
    return {
      name: body.name,
      className: "RigidBody3D",
      typedClassId: body.typedClassId,
    };
  }
}

export { ProbeController };
