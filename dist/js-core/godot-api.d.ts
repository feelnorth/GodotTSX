import { GodotBridgeHost } from "./bridge-host.js";
import type { BridgeCommand, BridgeResult } from "./bridge-protocol.js";
import type { CommercialDiagnostics } from "./diagnostics.js";
export declare type GodotVariant = null | boolean | number | string | GodotVector2 | GodotVector2i | GodotVector3 | GodotVector3i | GodotVector4 | GodotVector4i | GodotRect2 | GodotRect2i | GodotColor | GodotQuaternion | GodotPlane | GodotBasis | GodotTransform2D | GodotTransform3D | GodotProjection | GodotRID | GodotCallable | GodotSignal | GodotObjectHandle | readonly GodotVariant[] | {
    readonly [key: string]: GodotVariant;
};
export declare type GodotVariantInput = null | undefined | boolean | number | string | GodotVector2 | GodotVector2i | GodotVector3 | GodotVector3i | GodotVector4 | GodotVector4i | GodotRect2 | GodotRect2i | GodotColor | GodotQuaternion | GodotPlane | GodotBasis | GodotTransform2D | GodotTransform3D | GodotProjection | GodotRID | GodotCallable | GodotSignal | GodotObjectHandle | ObjectRef | readonly GodotVariantInput[] | {
    readonly [key: string]: GodotVariantInput;
};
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
export declare type GodotApiOperation = "api_batch" | "papi.node.get" | "papi.node.get_child" | "papi.node.get_parent" | "papi.node.get_tree" | "papi.class.create" | "papi.object.set" | "papi.object.get" | "papi.object.call" | "papi.object.release" | "papi.object.is_valid" | "papi.resource.load" | "papi.scene.instantiate" | "papi.scene.change_to_file" | "papi.scene.reload_current" | "papi.singleton.get" | "papi.signal.connect" | "papi.signal.disconnect";
export interface GodotSignalEvent {
    readonly callbackId: string;
    readonly signalName: string;
    readonly args: readonly GodotVariant[];
}
export declare type GodotSignalCallback = (event: GodotSignalEvent) => void;
export declare type GodotSignalConnectOperation = "papi.signal.connect";
export declare type GodotSignalDisconnectOperation = "papi.signal.disconnect";
export interface GodotApiClientOptions {
    readonly diagnostics?: CommercialDiagnostics;
}
export declare function Vector2(x: number, y: number): GodotVector2;
export declare function Vector2i(x: number, y: number): GodotVector2i;
export declare function Vector3(x: number, y: number, z: number): GodotVector3;
export declare function Vector3i(x: number, y: number, z: number): GodotVector3i;
export declare function Vector4(x: number, y: number, z: number, w: number): GodotVector4;
export declare function Vector4i(x: number, y: number, z: number, w: number): GodotVector4i;
export declare function Rect2(x: number, y: number, width: number, height: number): GodotRect2;
export declare function Rect2i(x: number, y: number, width: number, height: number): GodotRect2i;
export declare function Color(r: number, g: number, b: number, a?: number): GodotColor;
export declare function Quaternion(x: number, y: number, z: number, w: number): GodotQuaternion;
export declare function Plane(normal: GodotVector3, d: number): GodotPlane;
export declare function Basis(x: GodotVector3, y: GodotVector3, z: GodotVector3): GodotBasis;
export declare function Transform2D(x: GodotVector2, y: GodotVector2, origin: GodotVector2): GodotTransform2D;
export declare function Transform3D(basis: GodotBasis, origin: GodotVector3): GodotTransform3D;
export declare function Projection(x: GodotVector4, y: GodotVector4, z: GodotVector4, w: GodotVector4): GodotProjection;
export declare function RID(id?: number, valid?: boolean): GodotRID;
export declare function CallableVariant(target: GodotObjectHandle | ObjectRef | null, method: string): GodotCallable;
export declare function SignalVariant(target: GodotObjectHandle | ObjectRef | null, signalName: string): GodotSignal;
export declare function toGodotVariant(value: GodotVariantInput): GodotVariant;
export declare class GodotApiError extends Error {
    readonly operation: GodotApiOperation;
    readonly requestId: string;
    readonly errorCode: string;
    readonly details?: unknown;
    readonly op: GodotApiOperation;
    readonly target?: unknown;
    constructor(message: string, operation: GodotApiOperation, requestId: string, errorCode?: string, details?: unknown);
}
export declare class GodotApiClient {
    private readonly host;
    private readonly options;
    private readonly callbacks;
    constructor(host: GodotBridgeHost, options?: GodotApiClientOptions);
    getNode<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode>;
    createNode<TNode extends NodeRef = NodeRef>(className: string): Promise<TNode>;
    loadResource<TResource extends ResourceRef = ResourceRef>(path: string, typeHint?: string): Promise<TResource>;
    instantiateScene<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode>;
    getSingleton<TObject extends SingletonRef = SingletonRef>(name: string, typeHint?: string): Promise<TObject>;
    getSceneTree(): Promise<SceneTreeRef>;
    changeSceneToFile(path: string): Promise<void>;
    reloadCurrentScene(): Promise<void>;
    set(target: ObjectRef, property: string, value: GodotVariantInput): Promise<void>;
    get<TValue extends GodotVariant>(target: ObjectRef, property: string): Promise<TValue>;
    call<TValue extends GodotVariant>(target: ObjectRef, method: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    release(target: ObjectRef): Promise<void>;
    isValid(target: ObjectRef): Promise<boolean>;
    connectSignal(target: ObjectRef, signalName: string, callback: GodotSignalCallback): Promise<string>;
    connectSignalWithOperation(target: ObjectRef, signalName: string, callback: GodotSignalCallback, operation?: GodotSignalConnectOperation): Promise<string>;
    connectSignalRef(target: ObjectRef, signalName: string, callback: GodotSignalCallback): Promise<SignalConnection>;
    connectSignalRefWithOperation(target: ObjectRef, signalName: string, callback: GodotSignalCallback, connectOperation?: GodotSignalConnectOperation, disconnectOperation?: GodotSignalDisconnectOperation): Promise<SignalConnection>;
    disconnectSignal(callbackId: string): Promise<void>;
    disconnectSignalWithOperation(callbackId: string, operation?: GodotSignalDisconnectOperation): Promise<void>;
    handleSignalEvent(event: GodotSignalEvent): boolean;
    callApi<TValue = unknown>(op: GodotApiOperation, params: Record<string, GodotVariantInput>): Promise<TValue>;
    createApiCommand(op: GodotApiOperation, params: Record<string, GodotVariantInput>): BridgeCommand<GodotApiRequest>;
    callBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]>;
    wrapObjectHandle<TRef extends ObjectRef = ObjectRef>(value: GodotObjectHandle, fallbackClass?: string): TRef;
    private createHandle;
    private normalizeParams;
    private removeCallbacksForTarget;
    private traceApi;
    private captureDiagnosticsError;
    private errorCodeFromUnknown;
}
export declare class ObjectRef {
    protected readonly client: GodotApiClient;
    readonly handle: string;
    readonly className: string;
    constructor(client: GodotApiClient, handle: string, className: string);
    toVariant(): GodotObjectHandle;
    equals(other: ObjectRef | GodotObjectHandle): boolean;
    set(property: string, value: GodotVariantInput): Promise<void>;
    get<TValue extends GodotVariant>(property: string): Promise<TValue>;
    call<TValue extends GodotVariant>(method: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    release(): Promise<void>;
    isValid(): Promise<boolean>;
    connect(signalName: string, callback: GodotSignalCallback): Promise<string>;
    connectRef(signalName: string, callback: GodotSignalCallback): Promise<SignalConnection>;
    signal(signalName: string): SignalRef;
}
export declare class SignalConnection {
    private readonly client;
    readonly target: ObjectRef;
    readonly signalName: string;
    readonly callbackId: string;
    private readonly disconnectOperation;
    constructor(client: GodotApiClient, target: ObjectRef, signalName: string, callbackId: string, disconnectOperation?: GodotSignalDisconnectOperation);
    disconnect(): Promise<void>;
}
export declare class ResourceRef extends ObjectRef {
    get resourcePath(): Promise<string>;
}
export declare class PackedSceneRef extends ResourceRef {
    private readonly packedSceneResourcePath;
    constructor(client: GodotApiClient, handle: string, className: string, packedSceneResourcePath?: string);
    instantiate<TNode extends NodeRef = NodeRef>(handle?: string): Promise<TNode>;
}
export declare class SingletonRef extends ObjectRef {
}
export declare class SceneTreeRef extends ObjectRef {
    root<TNode extends NodeRef = NodeRef>(handle?: string): Promise<TNode>;
    currentScene<TNode extends NodeRef = NodeRef>(handle?: string): Promise<TNode>;
    changeToFile(path: string): Promise<void>;
    reloadCurrent(): Promise<void>;
    changeSceneToFile(path: string): Promise<void>;
    reloadCurrentScene(): Promise<void>;
}
export declare class NodeRef extends ObjectRef {
    addChild(child: ObjectRef): Promise<void>;
    removeChild(child: ObjectRef): Promise<void>;
    getNode<TNode extends NodeRef = NodeRef>(path: string): Promise<TNode>;
    getChild<TNode extends NodeRef = NodeRef>(index: number, handle?: string): Promise<TNode>;
    getParent<TNode extends NodeRef = NodeRef>(handle?: string): Promise<TNode>;
    getTree(handle?: string): Promise<SceneTreeRef>;
    queueFree(): Promise<void>;
    setName(name: string): Promise<void>;
    setVisible(visible: boolean): Promise<void>;
    setPosition(x: number, y: number): Promise<void>;
}
export declare class LabelRef extends NodeRef {
    setText(text: string): Promise<void>;
}
export declare class ButtonRef extends NodeRef {
    setText(text: string): Promise<void>;
    setDisabled(disabled: boolean): Promise<void>;
    onPressed(callback: GodotSignalCallback): Promise<string>;
}
export declare class ColorRectRef extends NodeRef {
    setColor(r: number, g: number, b: number, a?: number): Promise<void>;
}
export declare class SignalRef {
    private readonly client;
    readonly target: string;
    readonly signalName: string;
    constructor(client: GodotApiClient, target: string, signalName: string);
    connect(callbackId: string): Promise<void>;
    disconnect(callbackId: string): Promise<void>;
}
export declare class GodotCommercialApi {
    private readonly client;
    readonly node: {
        get: (nodePath: string, handle?: string) => Promise<NodeRef>;
    };
    readonly resource: {
        load: (resourcePath: string, handle?: string) => Promise<ResourceRef>;
        loadPackedScene: (resourcePath: string, handle?: string) => Promise<PackedSceneRef>;
    };
    readonly sceneTree: {
        get: (handle?: string) => Promise<SceneTreeRef>;
    };
    readonly singleton: {
        get: (name: string, handle?: string) => Promise<SingletonRef>;
        engine: () => Promise<SingletonRef>;
        projectSettings: () => Promise<SingletonRef>;
        input: () => Promise<SingletonRef>;
        time: () => Promise<SingletonRef>;
    };
    readonly command: {
        objectSet: (target: string | ObjectRef, property: string, value: GodotVariantInput) => BridgeCommand<GodotApiRequest>;
        objectCall: (target: string | ObjectRef, method: string, args?: readonly GodotVariantInput[]) => BridgeCommand<GodotApiRequest>;
    };
    constructor(client: GodotApiClient);
    batch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]>;
    callBatch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]>;
}
export declare function createGodotApiClient(host: GodotBridgeHost, options?: GodotApiClientOptions): GodotApiClient;
export declare function createGodotCommercialApi(client: GodotApiClient): GodotCommercialApi;
