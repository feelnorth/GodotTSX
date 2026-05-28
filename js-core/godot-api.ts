import { GodotBridgeHost } from "./bridge-host.js";
import { createBridgeCommand } from "./bridge-protocol.js";
import type { BridgeCommand, BridgeResult } from "./bridge-protocol.js";
import type { CommercialDiagnostics } from "./diagnostics.js";

export type GodotVariant =
  | null
  | boolean
  | number
  | string
  | GodotVector2
  | GodotVector2i
  | GodotVector3
  | GodotVector3i
  | GodotVector4
  | GodotVector4i
  | GodotRect2
  | GodotRect2i
  | GodotColor
  | GodotQuaternion
  | GodotPlane
  | GodotBasis
  | GodotTransform2D
  | GodotTransform3D
  | GodotProjection
  | GodotRID
  | GodotCallable
  | GodotSignal
  | GodotObjectHandle
  | readonly GodotVariant[]
  | { readonly [key: string]: GodotVariant };

export type GodotVariantInput =
  | null
  | undefined
  | boolean
  | number
  | string
  | GodotVector2
  | GodotVector2i
  | GodotVector3
  | GodotVector3i
  | GodotVector4
  | GodotVector4i
  | GodotRect2
  | GodotRect2i
  | GodotColor
  | GodotQuaternion
  | GodotPlane
  | GodotBasis
  | GodotTransform2D
  | GodotTransform3D
  | GodotProjection
  | GodotRID
  | GodotCallable
  | GodotSignal
  | GodotObjectHandle
  | ObjectRef
  | readonly GodotVariantInput[]
  | { readonly [key: string]: GodotVariantInput };

export interface GodotVector2 {
  readonly __godotType: "Vector2";
  readonly x: number;
  readonly y: number;
}

export interface GodotVector2i {
  readonly __godotType: "Vector2i";
  readonly x: number;
  readonly y: number;
}

export interface GodotVector3 {
  readonly __godotType: "Vector3";
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GodotVector3i {
  readonly __godotType: "Vector3i";
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GodotVector4 {
  readonly __godotType: "Vector4";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface GodotVector4i {
  readonly __godotType: "Vector4i";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface GodotRect2 {
  readonly __godotType: "Rect2";
  readonly position: GodotVector2;
  readonly size: GodotVector2;
}

export interface GodotRect2i {
  readonly __godotType: "Rect2i";
  readonly position: GodotVector2i;
  readonly size: GodotVector2i;
}

export interface GodotColor {
  readonly __godotType: "Color";
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface GodotQuaternion {
  readonly __godotType: "Quaternion";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface GodotPlane {
  readonly __godotType: "Plane";
  readonly normal: GodotVector3;
  readonly d: number;
}

export interface GodotBasis {
  readonly __godotType: "Basis";
  readonly x: GodotVector3;
  readonly y: GodotVector3;
  readonly z: GodotVector3;
}

export interface GodotTransform2D {
  readonly __godotType: "Transform2D";
  readonly x: GodotVector2;
  readonly y: GodotVector2;
  readonly origin: GodotVector2;
}

export interface GodotTransform3D {
  readonly __godotType: "Transform3D";
  readonly basis: GodotBasis;
  readonly origin: GodotVector3;
}

export interface GodotProjection {
  readonly __godotType: "Projection";
  readonly x: GodotVector4;
  readonly y: GodotVector4;
  readonly z: GodotVector4;
  readonly w: GodotVector4;
}

export interface GodotRID {
  readonly __godotType: "RID";
  readonly id: number;
  readonly valid?: boolean;
  readonly handle?: string;
}

export interface GodotCallable {
  readonly __godotType: "Callable";
  readonly method: string;
  readonly target?: GodotObjectHandle | null;
  readonly objectId?: number;
  readonly custom?: boolean;
  readonly handle?: string;
}

export interface GodotSignal {
  readonly __godotType: "Signal";
  readonly signalName: string;
  readonly target?: GodotObjectHandle | null;
  readonly objectId?: number;
  readonly handle?: string;
}

export interface GodotObjectHandle {
  readonly __godotType: "ObjectRef";
  readonly handle: string;
  readonly className?: string;
  readonly resourcePath?: string;
}

export interface GodotApiRequest {
  readonly requestId: string;
  readonly op: GodotApiOperation;
  readonly params: Record<string, GodotVariant>;
}

export type GodotApiOperation =
  | "api_batch"
  | "papi.node.get"
  | "papi.node.get_child"
  | "papi.node.get_parent"
  | "papi.node.get_tree"
  | "papi.class.create"
  | "papi.object.set"
  | "papi.object.get"
  | "papi.object.call"
  | "papi.object.release"
  | "papi.object.is_valid"
  | "papi.resource.load"
  | "papi.scene.instantiate"
  | "papi.scene.change_to_file"
  | "papi.scene.reload_current"
  | "papi.singleton.get"
  | "papi.signal.connect"
  | "papi.signal.disconnect";

export interface GodotSignalEvent {
  readonly callbackId: string;
  readonly signalName: string;
  readonly args: readonly GodotVariant[];
}

export type GodotSignalCallback = (event: GodotSignalEvent) => void;
export type GodotSignalConnectOperation = "papi.signal.connect";
export type GodotSignalDisconnectOperation = "papi.signal.disconnect";

export interface GodotApiClientOptions {
  readonly diagnostics?: CommercialDiagnostics;
}

let nextRequestId = 1;
let nextHandleId = 1;
let nextCallbackId = 1;

const NODE_CLASS_NAMES = new Set([
  "Node",
  "CanvasItem",
  "Control",
  "Node2D",
  "Sprite2D",
  "Label",
  "Button",
  "ColorRect",
  "TextureRect",
  "Node3D",
  "Camera3D",
  "MeshInstance3D",
  "StaticBody3D",
  "RigidBody3D",
  "CharacterBody3D",
  "Area3D",
  "CollisionShape3D",
  "CollisionObject3D",
  "PhysicsBody3D",
]);

const RESOURCE_CLASS_NAMES = new Set([
  "Resource",
  "Texture2D",
  "CompressedTexture2D",
  "ImageTexture",
  "Material",
  "StandardMaterial3D",
  "ShaderMaterial",
  "Mesh",
  "ArrayMesh",
  "PackedScene",
]);

function isNodeClassName(className: string): boolean {
  return NODE_CLASS_NAMES.has(className);
}

function isResourceClassName(className: string): boolean {
  return RESOURCE_CLASS_NAMES.has(className);
}

export function Vector2(x: number, y: number): GodotVector2 {
  return { __godotType: "Vector2", x, y };
}

export function Vector2i(x: number, y: number): GodotVector2i {
  return { __godotType: "Vector2i", x, y };
}

export function Vector3(x: number, y: number, z: number): GodotVector3 {
  return { __godotType: "Vector3", x, y, z };
}

export function Vector3i(x: number, y: number, z: number): GodotVector3i {
  return { __godotType: "Vector3i", x, y, z };
}

export function Vector4(x: number, y: number, z: number, w: number): GodotVector4 {
  return { __godotType: "Vector4", x, y, z, w };
}

export function Vector4i(x: number, y: number, z: number, w: number): GodotVector4i {
  return { __godotType: "Vector4i", x, y, z, w };
}

export function Rect2(x: number, y: number, width: number, height: number): GodotRect2 {
  return { __godotType: "Rect2", position: Vector2(x, y), size: Vector2(width, height) };
}

export function Rect2i(x: number, y: number, width: number, height: number): GodotRect2i {
  return { __godotType: "Rect2i", position: Vector2i(x, y), size: Vector2i(width, height) };
}

export function Color(r: number, g: number, b: number, a = 1): GodotColor {
  return { __godotType: "Color", r, g, b, a };
}

export function Quaternion(x: number, y: number, z: number, w: number): GodotQuaternion {
  return { __godotType: "Quaternion", x, y, z, w };
}

export function Plane(normal: GodotVector3, d: number): GodotPlane {
  return { __godotType: "Plane", normal, d };
}

export function Basis(x: GodotVector3, y: GodotVector3, z: GodotVector3): GodotBasis {
  return { __godotType: "Basis", x, y, z };
}

export function Transform2D(x: GodotVector2, y: GodotVector2, origin: GodotVector2): GodotTransform2D {
  return { __godotType: "Transform2D", x, y, origin };
}

export function Transform3D(basis: GodotBasis, origin: GodotVector3): GodotTransform3D {
  return { __godotType: "Transform3D", basis, origin };
}

export function Projection(x: GodotVector4, y: GodotVector4, z: GodotVector4, w: GodotVector4): GodotProjection {
  return { __godotType: "Projection", x, y, z, w };
}

export function RID(id = 0, valid = id !== 0): GodotRID {
  return { __godotType: "RID", id, valid };
}

export function CallableVariant(target: GodotObjectHandle | ObjectRef | null, method: string): GodotCallable {
  const normalizedTarget = target instanceof ObjectRef ? target.toVariant() : target;
  return { __godotType: "Callable", target: normalizedTarget, method };
}

export function SignalVariant(target: GodotObjectHandle | ObjectRef | null, signalName: string): GodotSignal {
  const normalizedTarget = target instanceof ObjectRef ? target.toVariant() : target;
  return { __godotType: "Signal", target: normalizedTarget, signalName };
}

export function toGodotVariant(value: GodotVariantInput): GodotVariant {
  if (value === undefined) {
    return null;
  }
  if (value instanceof ObjectRef) {
    return value.toVariant();
  }
  if (Array.isArray(value)) {
    return value.map(item => toGodotVariant(item));
  }
  if (value && typeof value === "object" && "__godotType" in value) {
    return value as GodotVariant;
  }
  if (value && typeof value === "object") {
    const result: Record<string, GodotVariant> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = toGodotVariant(item);
    }
    return result;
  }
  return value;
}

export class GodotApiError extends Error {
  readonly op: GodotApiOperation;
  readonly target?: unknown;

  constructor(
    message: string,
    readonly operation: GodotApiOperation,
    readonly requestId: string,
    readonly errorCode = "godot_api_error",
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "GodotApiError";
    this.op = operation;
    this.target = details && typeof details === "object" && "target" in details ? (details as { target?: unknown }).target : undefined;
  }
}

export class GodotApiClient {
  private readonly callbacks = new Map<string, { readonly target: ObjectRef; readonly signalName: string; readonly callback: GodotSignalCallback }>();

  constructor(
    private readonly host: GodotBridgeHost,
    private readonly options: GodotApiClientOptions = {},
  ) {}

  async getNode<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode> {
    const handle = this.createHandle("Node");
    const value = await this.callApi<GodotObjectHandle>("papi.node.get", { path, handle: handle.handle, typeHint: "Node" });
    return this.wrapObjectHandle<TNode>(value, "Node");
  }

  async createNode<TNode extends NodeRef = NodeRef>(className: string): Promise<TNode> {
    const handle = this.createHandle(className);
    const value = await this.callApi<GodotObjectHandle>("papi.class.create", {
      className,
      handle: handle.handle,
      args: [],
    });
    return this.wrapObjectHandle<TNode>(value, className);
  }

  async loadResource<TResource extends ResourceRef = ResourceRef>(path: string, typeHint = "Resource"): Promise<TResource> {
    const handle = this.createHandle(typeHint);
    const value = await this.callApi<GodotObjectHandle>("papi.resource.load", {
      path,
      typeHint,
      handle: handle.handle,
    });
    return this.wrapObjectHandle<TResource>(value, typeHint);
  }

  async instantiateScene<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode> {
    const handle = this.createHandle("Node");
    const value = await this.callApi<GodotObjectHandle>("papi.scene.instantiate", {
      path,
      handle: handle.handle,
    });
    return this.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }

  async getSingleton<TObject extends SingletonRef = SingletonRef>(name: string, typeHint = name): Promise<TObject> {
    const handle = this.createHandle(typeHint);
    const value = await this.callApi<GodotObjectHandle>("papi.singleton.get", {
      name,
      typeHint,
      handle: handle.handle,
    });
    return this.wrapObjectHandle<TObject>(value, typeHint);
  }

  async getSceneTree(): Promise<SceneTreeRef> {
    const handle = this.createHandle("SceneTree");
    const value = await this.callApi<GodotObjectHandle>("papi.node.get_tree", {
      handle: handle.handle,
    });
    return this.wrapObjectHandle<SceneTreeRef>(value, "SceneTree");
  }

  async changeSceneToFile(path: string): Promise<void> {
    await this.callApi("papi.scene.change_to_file", { path });
  }

  async reloadCurrentScene(): Promise<void> {
    await this.callApi("papi.scene.reload_current", {});
  }

  async set(target: ObjectRef, property: string, value: GodotVariantInput): Promise<void> {
    await this.callApi("papi.object.set", {
      target: target.handle,
      property,
      value,
    });
  }

  async get<TValue extends GodotVariant>(target: ObjectRef, property: string): Promise<TValue> {
    return this.callApi<TValue>("papi.object.get", {
      target: target.handle,
      property,
    });
  }

  async call<TValue extends GodotVariant>(
    target: ObjectRef,
    method: string,
    args: readonly GodotVariantInput[] = [],
  ): Promise<TValue> {
    return this.callApi<TValue>("papi.object.call", {
      target: target.handle,
      method,
      args,
    });
  }

  async release(target: ObjectRef): Promise<void> {
    await this.callApi("papi.object.release", {
      target: target.handle,
    });
    this.removeCallbacksForTarget(target);
  }

  async isValid(target: ObjectRef): Promise<boolean> {
    return this.callApi<boolean>("papi.object.is_valid", {
      target: target.handle,
    });
  }

  async connectSignal(target: ObjectRef, signalName: string, callback: GodotSignalCallback): Promise<string> {
    return this.connectSignalWithOperation(target, signalName, callback);
  }

  async connectSignalWithOperation(
    target: ObjectRef,
    signalName: string,
    callback: GodotSignalCallback,
    operation: GodotSignalConnectOperation = "papi.signal.connect",
  ): Promise<string> {
    const callbackId = `callback_${nextCallbackId}`;
    nextCallbackId += 1;
    this.callbacks.set(callbackId, { target, signalName, callback });
    await this.callApi(operation, {
      target: target.handle,
      signalName,
      callbackId,
    });
    return callbackId;
  }

  async connectSignalRef(target: ObjectRef, signalName: string, callback: GodotSignalCallback): Promise<SignalConnection> {
    return this.connectSignalRefWithOperation(target, signalName, callback);
  }

  async connectSignalRefWithOperation(
    target: ObjectRef,
    signalName: string,
    callback: GodotSignalCallback,
    connectOperation: GodotSignalConnectOperation = "papi.signal.connect",
    disconnectOperation: GodotSignalDisconnectOperation = "papi.signal.disconnect",
  ): Promise<SignalConnection> {
    const callbackId = await this.connectSignalWithOperation(target, signalName, callback, connectOperation);
    return new SignalConnection(this, target, signalName, callbackId, disconnectOperation);
  }

  async disconnectSignal(callbackId: string): Promise<void> {
    return this.disconnectSignalWithOperation(callbackId);
  }

  async disconnectSignalWithOperation(
    callbackId: string,
    operation: GodotSignalDisconnectOperation = "papi.signal.disconnect",
  ): Promise<void> {
    const registration = this.callbacks.get(callbackId);
    if (!registration) {
      return;
    }
    await this.callApi(operation, {
      target: registration.target.handle,
      signalName: registration.signalName,
      callbackId,
    });
    this.callbacks.delete(callbackId);
  }

  handleSignalEvent(event: GodotSignalEvent): boolean {
    const registration = this.callbacks.get(event.callbackId);
    if (!registration) {
      return false;
    }
    registration.callback(event);
    return true;
  }

  async callApi<TValue = unknown>(
    op: GodotApiOperation,
    params: Record<string, GodotVariantInput>,
  ): Promise<TValue> {
    const command = this.createApiCommand(op, params);
    const request = command.payload;
    const startedAt = Date.now();
    let result: BridgeResult;
    try {
      result = await this.host.send(command);
    } catch (error) {
      this.traceApi(request, Date.now() - startedAt, false, this.errorCodeFromUnknown(error));
      this.captureDiagnosticsError(error, "papi");
      throw error;
    }
    if (!result.ok) {
      const error = new GodotApiError(
        result.error ?? `Godot API call failed: ${op}`,
        op,
        request.requestId,
        result.errorCode ?? "godot_api_error",
        result.details,
      );
      this.traceApi(request, Date.now() - startedAt, false, result.errorCode ?? "godot_api_error");
      this.captureDiagnosticsError(error, "papi");
      throw error;
    }
    this.traceApi(request, Date.now() - startedAt, true);
    return result.value as TValue;
  }

  createApiCommand(op: GodotApiOperation, params: Record<string, GodotVariantInput>): BridgeCommand<GodotApiRequest> {
    const request: GodotApiRequest = {
      requestId: `api_${nextRequestId}`,
      op,
      params: this.normalizeParams(params),
    };
    nextRequestId += 1;
    return createBridgeCommand("api_call", request);
  }

  async callBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]> {
    const command = createBridgeCommand("api_batch", { commands });
    const result = await this.host.send(command);
    if (!result.ok) {
      throw new GodotApiError(
        result.error ?? "Godot API batch failed",
        "api_batch",
        command.id,
        result.errorCode ?? "godot_api_error",
        result.details,
      );
    }
    if (!Array.isArray(result.value)) {
      throw new GodotApiError(
        "Godot API batch returned a malformed result",
        "api_batch",
        command.id,
        "malformed_batch_result",
        { expected: "array", actual: result.value },
      );
    }
    if (result.value.length !== commands.length) {
      throw new GodotApiError(
        "Godot API batch result count did not match command count",
        "api_batch",
        command.id,
        "batch_result_count_mismatch",
        { expected: commands.length, actual: result.value.length },
      );
    }
    return result.value as BridgeResult[];
  }

  wrapObjectHandle<TRef extends ObjectRef = ObjectRef>(value: GodotObjectHandle, fallbackClass = "Object"): TRef {
    const className = value.className ?? fallbackClass;
    switch (className) {
      case "SceneTree":
        return new SceneTreeRef(this, value.handle, className) as unknown as TRef;
      case "PackedScene":
        return new PackedSceneRef(this, value.handle, className, value.resourcePath ?? value.handle) as unknown as TRef;
      case "Label":
        return new LabelRef(this, value.handle, className) as unknown as TRef;
      case "Button":
        return new ButtonRef(this, value.handle, className) as unknown as TRef;
      case "ColorRect":
        return new ColorRectRef(this, value.handle, className) as unknown as TRef;
      default:
        if (isNodeClassName(className)) {
          return new NodeRef(this, value.handle, className) as unknown as TRef;
        }
        if (isResourceClassName(className)) {
          return new ResourceRef(this, value.handle, className) as unknown as TRef;
        }
        return new ObjectRef(this, value.handle, className) as unknown as TRef;
    }
  }

  private createHandle(className: string): GodotObjectHandle {
    const handle = `obj_${nextHandleId}`;
    nextHandleId += 1;
    return { __godotType: "ObjectRef", handle, className };
  }

  private normalizeParams(params: Record<string, GodotVariantInput>): Record<string, GodotVariant> {
    const normalized: Record<string, GodotVariant> = {};
    for (const [key, value] of Object.entries(params)) {
      normalized[key] = toGodotVariant(value);
    }
    return normalized;
  }

  private removeCallbacksForTarget(target: ObjectRef): void {
    for (const [callbackId, registration] of this.callbacks.entries()) {
      if (registration.target.handle === target.handle) {
        this.callbacks.delete(callbackId);
      }
    }
  }

  private traceApi(request: GodotApiRequest, durationMs: number, ok: boolean, errorCode?: string): void {
    try {
      const params = request.params;
      const target = params.target ?? params.path ?? params.parent ?? params.child ?? params.name;
      this.options.diagnostics?.tracePapi({
        op: request.op,
        target: typeof target === "string" ? target : undefined,
        method: typeof params.method === "string" ? params.method : undefined,
        property: typeof params.property === "string" ? params.property : undefined,
        durationMs,
        ok,
        errorCode,
      });
    } catch {}
  }

  private captureDiagnosticsError(error: unknown, phase: string): void {
    try {
      this.options.diagnostics?.captureError(error, { phase });
    } catch {}
  }

  private errorCodeFromUnknown(error: unknown): string {
    if (error && typeof error === "object" && "errorCode" in error) {
      const errorCode = (error as { readonly errorCode?: unknown }).errorCode;
      if (typeof errorCode === "string") {
        return errorCode;
      }
    }
    return "godot_api_error";
  }
}

export class ObjectRef {
  constructor(
    protected readonly client: GodotApiClient,
    readonly handle: string,
    readonly className: string,
  ) {}

  toVariant(): GodotObjectHandle {
    return { __godotType: "ObjectRef", handle: this.handle, className: this.className };
  }

  equals(other: ObjectRef | GodotObjectHandle): boolean {
    return this.handle === ("handle" in other ? other.handle : "");
  }

  set(property: string, value: GodotVariantInput): Promise<void> {
    return this.client.set(this, property, value);
  }

  get<TValue extends GodotVariant>(property: string): Promise<TValue> {
    return this.client.get<TValue>(this, property);
  }

  call<TValue extends GodotVariant>(method: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    return this.client.call<TValue>(this, method, args);
  }

  release(): Promise<void> {
    return this.client.release(this);
  }

  isValid(): Promise<boolean> {
    return this.client.isValid(this);
  }

  connect(signalName: string, callback: GodotSignalCallback): Promise<string> {
    return this.client.connectSignal(this, signalName, callback);
  }

  connectRef(signalName: string, callback: GodotSignalCallback): Promise<SignalConnection> {
    return this.client.connectSignalRef(this, signalName, callback);
  }

  signal(signalName: string): SignalRef {
    return new SignalRef(this.client, this.handle, signalName);
  }
}

export class SignalConnection {
  constructor(
    private readonly client: GodotApiClient,
    readonly target: ObjectRef,
    readonly signalName: string,
    readonly callbackId: string,
    private readonly disconnectOperation: GodotSignalDisconnectOperation = "papi.signal.disconnect",
  ) {}

  disconnect(): Promise<void> {
    return this.client.disconnectSignalWithOperation(this.callbackId, this.disconnectOperation);
  }
}

export class ResourceRef extends ObjectRef {
  get resourcePath(): Promise<string> {
    return this.get<string>("resource_path");
  }
}

export class PackedSceneRef extends ResourceRef {
  constructor(
    client: GodotApiClient,
    handle: string,
    className: string,
    private readonly packedSceneResourcePath = handle,
  ) {
    super(client, handle, className);
  }

  async instantiate<TNode extends NodeRef = NodeRef>(handle = `${this.handle}_instance`): Promise<TNode> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.scene.instantiate", {
      path: this.packedSceneResourcePath,
      handle,
    });
    return this.client.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }
}

export class SingletonRef extends ObjectRef {}

export class SceneTreeRef extends ObjectRef {
  async root<TNode extends NodeRef = NodeRef>(handle = "root"): Promise<TNode> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get", {
      path: "/root",
      handle,
      typeHint: "Node",
    });
    return this.client.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }

  async currentScene<TNode extends NodeRef = NodeRef>(handle = "current_scene"): Promise<TNode> {
    const value = await this.get<GodotObjectHandle>("current_scene");
    return this.client.wrapObjectHandle<TNode>(
      { __godotType: "ObjectRef", handle: value.handle || handle, className: value.className ?? "Node" },
      value.className ?? "Node",
    );
  }

  changeToFile(path: string): Promise<void> {
    return this.changeSceneToFile(path);
  }

  reloadCurrent(): Promise<void> {
    return this.reloadCurrentScene();
  }

  changeSceneToFile(path: string): Promise<void> {
    return this.client.changeSceneToFile(path);
  }

  reloadCurrentScene(): Promise<void> {
    return this.client.reloadCurrentScene();
  }
}

export class NodeRef extends ObjectRef {
  addChild(child: ObjectRef): Promise<void> {
    return this.call("add_child", [child]).then(() => undefined);
  }

  removeChild(child: ObjectRef): Promise<void> {
    return this.call("remove_child", [child]).then(() => undefined);
  }

  async getNode<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode> {
    const value = await this.call<GodotObjectHandle>("get_node", [path]);
    return this.client.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }

  async getChild<TNode extends NodeRef = NodeRef>(index: number, handle = `${this.handle}_child_${index}`): Promise<TNode> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_child", {
      parent: this.handle,
      index,
      handle,
    });
    return this.client.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }

  async getParent<TNode extends NodeRef = NodeRef>(handle = `${this.handle}_parent`): Promise<TNode> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_parent", {
      child: this.handle,
      handle,
    });
    return this.client.wrapObjectHandle<TNode>(value, value.className ?? "Node");
  }

  async getTree(handle = "scene_tree"): Promise<SceneTreeRef> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_tree", { handle });
    return this.client.wrapObjectHandle<SceneTreeRef>(value, value.className ?? "SceneTree");
  }

  queueFree(): Promise<void> {
    return this.call("queue_free", []).then(() => undefined);
  }

  setName(name: string): Promise<void> {
    return this.set("name", name);
  }

  setVisible(visible: boolean): Promise<void> {
    return this.set("visible", visible);
  }

  setPosition(x: number, y: number): Promise<void> {
    return this.set("position", Vector2(x, y));
  }
}

export class LabelRef extends NodeRef {
  setText(text: string): Promise<void> {
    return this.set("text", text);
  }
}

export class ButtonRef extends NodeRef {
  setText(text: string): Promise<void> {
    return this.set("text", text);
  }

  setDisabled(disabled: boolean): Promise<void> {
    return this.set("disabled", disabled);
  }

  onPressed(callback: GodotSignalCallback): Promise<string> {
    return this.connect("pressed", callback);
  }
}

export class ColorRectRef extends NodeRef {
  setColor(r: number, g: number, b: number, a = 1): Promise<void> {
    return this.set("color", Color(r, g, b, a));
  }
}

export class SignalRef {
  constructor(
    private readonly client: GodotApiClient,
    readonly target: string,
    readonly signalName: string,
  ) {}

  async connect(callbackId: string): Promise<void> {
    await this.client.callApi("papi.signal.connect", {
      target: this.target,
      signalName: this.signalName,
      callbackId,
    });
  }

  async disconnect(callbackId: string): Promise<void> {
    await this.client.callApi("papi.signal.disconnect", {
      target: this.target,
      signalName: this.signalName,
      callbackId,
    });
  }
}

export class GodotCommercialApi {
  readonly node = {
    get: async (nodePath: string, handle = nodePath): Promise<NodeRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.node.get", {
        path: nodePath,
        handle,
        typeHint: "Node",
      });
      return this.client.wrapObjectHandle<NodeRef>(value, value.className ?? "Node");
    },
  };

  readonly resource = {
    load: async (resourcePath: string, handle = resourcePath): Promise<ResourceRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.resource.load", {
        path: resourcePath,
        typeHint: "Resource",
        handle,
      });
      return this.client.wrapObjectHandle<ResourceRef>(value, value.className ?? "Resource");
    },
    loadPackedScene: async (resourcePath: string, handle = resourcePath): Promise<PackedSceneRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.resource.load", {
        path: resourcePath,
        typeHint: "PackedScene",
        handle,
      });
      return new PackedSceneRef(this.client, value.handle, value.className ?? "PackedScene", value.resourcePath ?? resourcePath);
    },
  };

  readonly sceneTree = {
    get: async (handle = "scene_tree"): Promise<SceneTreeRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_tree", { handle });
      return this.client.wrapObjectHandle<SceneTreeRef>(value, value.className ?? "SceneTree");
    },
  };

  readonly singleton = {
    get: async (name: string, handle = name): Promise<SingletonRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.singleton.get", {
        name,
        typeHint: name,
        handle,
      });
      return new SingletonRef(this.client, value.handle, value.className ?? name);
    },
    engine: (): Promise<SingletonRef> => this.singleton.get("Engine"),
    projectSettings: (): Promise<SingletonRef> => this.singleton.get("ProjectSettings"),
    input: (): Promise<SingletonRef> => this.singleton.get("Input"),
    time: (): Promise<SingletonRef> => this.singleton.get("Time"),
  };

  readonly command = {
    objectSet: (target: string | ObjectRef, property: string, value: GodotVariantInput): BridgeCommand<GodotApiRequest> =>
      this.client.createApiCommand("papi.object.set", {
        target: target instanceof ObjectRef ? target.handle : target,
        property,
        value,
      }),
    objectCall: (
      target: string | ObjectRef,
      method: string,
      args: readonly GodotVariantInput[] = [],
    ): BridgeCommand<GodotApiRequest> =>
      this.client.createApiCommand("papi.object.call", {
        target: target instanceof ObjectRef ? target.handle : target,
        method,
        args,
      }),
  };

  constructor(private readonly client: GodotApiClient) {}

  batch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]> {
    return this.client.callBatch(commands);
  }

  callBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]> {
    return this.batch(commands);
  }
}

export function createGodotApiClient(host: GodotBridgeHost, options?: GodotApiClientOptions): GodotApiClient {
  return new GodotApiClient(host, options);
}

export function createGodotCommercialApi(client: GodotApiClient): GodotCommercialApi {
  return new GodotCommercialApi(client);
}
