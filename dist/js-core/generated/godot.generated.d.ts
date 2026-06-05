import { GodotApiClient, GodotColor, GodotObjectHandle, GodotSignalCallback, GodotVariant, GodotVector2, GodotVector3, ObjectRef, SignalConnection } from "../godot-api.js";
import { GodotPapiObjectProxy, GodotPapiRuntime, type GodotPapiClassDefinition } from "../puerts-style-runtime.js";
export declare class ObjectApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class NodeApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class Node3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class Camera3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get current(): Promise<boolean>;
    getCurrent(): Promise<boolean>;
    setCurrentProperty(value: boolean): Promise<void>;
    setCurrent(value: boolean): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class MeshInstance3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get mesh(): Promise<ResourceApi>;
    getMesh(): Promise<ResourceApi>;
    setMeshProperty(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    setMesh(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class PhysicsBody3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class RigidBody3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get mass(): Promise<number>;
    getMass(): Promise<number>;
    setMassProperty(value: number): Promise<void>;
    setMass(value: number): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onBodyEntered(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class CharacterBody3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get velocity(): Promise<GodotVector3>;
    getVelocity(): Promise<GodotVector3>;
    setVelocityProperty(value: GodotVector3): Promise<void>;
    setVelocity(value: GodotVector3): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    callMoveAndSlide(): Promise<boolean>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class RayCast3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get enabled(): Promise<boolean>;
    getEnabled(): Promise<boolean>;
    setEnabledProperty(value: boolean): Promise<void>;
    setEnabled(value: boolean): Promise<void>;
    get target_position(): Promise<GodotVector3>;
    getTargetPosition(): Promise<GodotVector3>;
    setTargetPositionProperty(value: GodotVector3): Promise<void>;
    setTargetPosition(value: GodotVector3): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    callIsColliding(): Promise<boolean>;
    callGetCollider(): Promise<Node3DApi>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class Area3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get position(): Promise<GodotVector3>;
    getPosition(): Promise<GodotVector3>;
    setPositionProperty(value: GodotVector3): Promise<void>;
    setPosition(value: GodotVector3): Promise<void>;
    get monitoring(): Promise<boolean>;
    getMonitoring(): Promise<boolean>;
    setMonitoringProperty(value: boolean): Promise<void>;
    setMonitoring(value: boolean): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callLookAt(target: GodotVector3): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onBodyEntered(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class AnimationPlayerApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get current_animation(): Promise<string>;
    getCurrentAnimation(): Promise<string>;
    setCurrentAnimationProperty(value: string): Promise<void>;
    setCurrentAnimation(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callPlay(name?: string): Promise<void>;
    callStop(): Promise<void>;
    callIsPlaying(): Promise<boolean>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onAnimationFinished(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class AudioStreamPlayerApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get stream(): Promise<ResourceApi>;
    getStream(): Promise<ResourceApi>;
    setStreamProperty(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    setStream(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    get volume_db(): Promise<number>;
    getVolumeDb(): Promise<number>;
    setVolumeDbProperty(value: number): Promise<void>;
    setVolumeDb(value: number): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callPlay(from_position?: number): Promise<void>;
    callStop(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onFinished(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class TimerApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get wait_time(): Promise<number>;
    getWaitTime(): Promise<number>;
    setWaitTimeProperty(value: number): Promise<void>;
    setWaitTime(value: number): Promise<void>;
    get one_shot(): Promise<boolean>;
    getOneShot(): Promise<boolean>;
    setOneShotProperty(value: boolean): Promise<void>;
    setOneShot(value: boolean): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callStart(time_sec?: number): Promise<void>;
    callStop(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTimeout(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class ControlApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    getVisible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    getModulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    getPosition(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    getSize(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callGrabFocus(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class LabelApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    getVisible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    getModulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    getPosition(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    getSize(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get text(): Promise<string>;
    getText(): Promise<string>;
    setTextProperty(value: string): Promise<void>;
    setText(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callGrabFocus(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class ButtonApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    getVisible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    getModulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    getPosition(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    getSize(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get text(): Promise<string>;
    getText(): Promise<string>;
    setTextProperty(value: string): Promise<void>;
    setText(value: string): Promise<void>;
    get disabled(): Promise<boolean>;
    getDisabled(): Promise<boolean>;
    setDisabledProperty(value: boolean): Promise<void>;
    setDisabled(value: boolean): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callGrabFocus(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<SignalConnection>;
    onPressed(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class ColorRectApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get name(): Promise<string>;
    getName(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    getVisible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    getModulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    getPosition(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    getSize(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get color(): Promise<GodotColor>;
    getColor(): Promise<GodotColor>;
    setColorProperty(value: GodotColor): Promise<void>;
    setColor(value: GodotColor): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callGrabFocus(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<SignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<SignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<SignalConnection>;
}
export declare class ResourceApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class Texture2DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetWidth(): Promise<number>;
    callGetHeight(): Promise<number>;
}
export declare class CompressedTexture2DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetWidth(): Promise<number>;
    callGetHeight(): Promise<number>;
}
export declare class PackedSceneApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callInstantiate(): Promise<NodeApi>;
}
export declare class MaterialApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class StandardMaterial3DApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    get resource_path(): Promise<string>;
    getResourcePath(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    get albedo_color(): Promise<GodotColor>;
    getAlbedoColor(): Promise<GodotColor>;
    setAlbedoColorProperty(value: GodotColor): Promise<void>;
    setAlbedoColor(value: GodotColor): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class ResourceLoaderApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callLoad(path: string, type_hint?: string): Promise<ResourceApi>;
    callExists(path: string, type_hint?: string): Promise<boolean>;
}
export declare class EngineApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetFramesPerSecond(): Promise<number>;
}
export declare class ProjectSettingsApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetSetting(name: string): Promise<GodotVariant>;
}
export declare class InputApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetMouseButtonDown(button: number): Promise<boolean>;
    callGetMouseButtonUp(button: number): Promise<boolean>;
    callGetMouseButton(button: number): Promise<boolean>;
    callGetTouchCount(): Promise<number>;
    callGetTouchPosition(index: number): Promise<GodotVector2>;
    callGetTouchPositions(): Promise<readonly GodotVariant[]>;
    callGetMousePosition(): Promise<GodotVector2>;
    callGetKeyDown(keycode: number): Promise<boolean>;
    callGetKeyUp(keycode: number): Promise<boolean>;
    callIsKeyPressed(keycode: number): Promise<boolean>;
    callIsPhysicalKeyPressed(keycode: number): Promise<boolean>;
    callIsActionPressed(action: string): Promise<boolean>;
    callGetVector(negative_x: string, positive_x: string, negative_y: string, positive_y: string): Promise<GodotVector2>;
}
export declare class TimeApi extends ObjectRef {
    constructor(client: GodotApiClient, handle: string, className: string);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetTicksMsec(): Promise<number>;
}
export declare const GODOT_GENERATED_PAPI_CLASS_DEFINITIONS: readonly GodotPapiClassDefinition[];
export declare const GeneratedGodotClassRegistry: {
    readonly Object: {
        readonly className: "Object";
        readonly inherits: null;
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Node: {
        readonly className: "Node";
        readonly inherits: "Object";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free"];
        readonly properties: readonly ["name"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly Node3D: {
        readonly className: "Node3D";
        readonly inherits: "Node";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly Camera3D: {
        readonly className: "Camera3D";
        readonly inherits: "Node3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position", "current"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly MeshInstance3D: {
        readonly className: "MeshInstance3D";
        readonly inherits: "Node3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position", "mesh"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly PhysicsBody3D: {
        readonly className: "PhysicsBody3D";
        readonly inherits: "Node3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly RigidBody3D: {
        readonly className: "RigidBody3D";
        readonly inherits: "PhysicsBody3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position", "mass"];
        readonly signals: readonly ["ready", "tree_exited", "body_entered"];
        readonly enums: readonly [];
    };
    readonly CharacterBody3D: {
        readonly className: "CharacterBody3D";
        readonly inherits: "PhysicsBody3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at", "move_and_slide"];
        readonly properties: readonly ["name", "position", "velocity"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly RayCast3D: {
        readonly className: "RayCast3D";
        readonly inherits: "Node3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at", "is_colliding", "get_collider"];
        readonly properties: readonly ["name", "position", "enabled", "target_position"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly Area3D: {
        readonly className: "Area3D";
        readonly inherits: "Node3D";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "look_at"];
        readonly properties: readonly ["name", "position", "monitoring"];
        readonly signals: readonly ["ready", "tree_exited", "body_entered"];
        readonly enums: readonly [];
    };
    readonly AnimationPlayer: {
        readonly className: "AnimationPlayer";
        readonly inherits: "Node";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "play", "stop", "is_playing"];
        readonly properties: readonly ["name", "current_animation"];
        readonly signals: readonly ["ready", "tree_exited", "animation_finished"];
        readonly enums: readonly [];
    };
    readonly AudioStreamPlayer: {
        readonly className: "AudioStreamPlayer";
        readonly inherits: "Node";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "play", "stop"];
        readonly properties: readonly ["name", "stream", "volume_db"];
        readonly signals: readonly ["ready", "tree_exited", "finished"];
        readonly enums: readonly [];
    };
    readonly Timer: {
        readonly className: "Timer";
        readonly inherits: "Node";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "start", "stop"];
        readonly properties: readonly ["name", "wait_time", "one_shot"];
        readonly signals: readonly ["ready", "tree_exited", "timeout"];
        readonly enums: readonly [];
    };
    readonly Control: {
        readonly className: "Control";
        readonly inherits: "CanvasItem";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input"];
        readonly enums: readonly [];
    };
    readonly Label: {
        readonly className: "Label";
        readonly inherits: "Control";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size", "text"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input"];
        readonly enums: readonly [];
    };
    readonly Button: {
        readonly className: "Button";
        readonly inherits: "Control";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size", "text", "disabled"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input", "pressed"];
        readonly enums: readonly [{
            readonly name: "ActionMode";
            readonly values: readonly [{
                readonly name: "ACTION_MODE_BUTTON_PRESS";
                readonly value: 0;
            }, {
                readonly name: "ACTION_MODE_BUTTON_RELEASE";
                readonly value: 1;
            }];
        }];
    };
    readonly ColorRect: {
        readonly className: "ColorRect";
        readonly inherits: "Control";
        readonly kind: "node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size", "color"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input"];
        readonly enums: readonly [];
    };
    readonly Resource: {
        readonly className: "Resource";
        readonly inherits: "Object";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Texture2D: {
        readonly className: "Texture2D";
        readonly inherits: "Resource";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string", "get_width", "get_height"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly CompressedTexture2D: {
        readonly className: "CompressedTexture2D";
        readonly inherits: "Texture2D";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string", "get_width", "get_height"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly PackedScene: {
        readonly className: "PackedScene";
        readonly inherits: "Resource";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string", "instantiate"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Material: {
        readonly className: "Material";
        readonly inherits: "Resource";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly StandardMaterial3D: {
        readonly className: "StandardMaterial3D";
        readonly inherits: "Material";
        readonly kind: "resource";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly ["resource_path", "albedo_color"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly ResourceLoader: {
        readonly className: "ResourceLoader";
        readonly inherits: "Object";
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string", "load", "exists"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Engine: {
        readonly className: "Engine";
        readonly inherits: "Object";
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string", "get_frames_per_second"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly ProjectSettings: {
        readonly className: "ProjectSettings";
        readonly inherits: "Object";
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string", "get_setting"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Input: {
        readonly className: "Input";
        readonly inherits: "Object";
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string", "get_mouse_button_down", "get_mouse_button_up", "get_mouse_button", "get_touch_count", "get_touch_position", "get_touch_positions", "get_mouse_position", "get_key_down", "get_key_up", "is_key_pressed", "is_physical_key_pressed", "is_action_pressed", "get_vector"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Time: {
        readonly className: "Time";
        readonly inherits: "Object";
        readonly kind: "object";
        readonly methods: readonly ["get_class", "to_string", "get_ticks_msec"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
};
export declare const GeneratedGodotInheritanceRegistry: {
    readonly Object: readonly ["Object"];
    readonly Node: readonly ["Node", "Object"];
    readonly Node3D: readonly ["Node3D", "Node", "Object"];
    readonly Camera3D: readonly ["Camera3D", "Node3D", "Node", "Object"];
    readonly MeshInstance3D: readonly ["MeshInstance3D", "Node3D", "Node", "Object"];
    readonly PhysicsBody3D: readonly ["PhysicsBody3D", "Node3D", "Node", "Object"];
    readonly RigidBody3D: readonly ["RigidBody3D", "PhysicsBody3D", "Node3D", "Node", "Object"];
    readonly CharacterBody3D: readonly ["CharacterBody3D", "PhysicsBody3D", "Node3D", "Node", "Object"];
    readonly RayCast3D: readonly ["RayCast3D", "Node3D", "Node", "Object"];
    readonly Area3D: readonly ["Area3D", "Node3D", "Node", "Object"];
    readonly AnimationPlayer: readonly ["AnimationPlayer", "Node", "Object"];
    readonly AudioStreamPlayer: readonly ["AudioStreamPlayer", "Node", "Object"];
    readonly Timer: readonly ["Timer", "Node", "Object"];
    readonly Control: readonly ["Control", "CanvasItem", "Node", "Object"];
    readonly Label: readonly ["Label", "Control", "CanvasItem", "Node", "Object"];
    readonly Button: readonly ["Button", "Control", "CanvasItem", "Node", "Object"];
    readonly ColorRect: readonly ["ColorRect", "Control", "CanvasItem", "Node", "Object"];
    readonly Resource: readonly ["Resource", "Object"];
    readonly Texture2D: readonly ["Texture2D", "Resource", "Object"];
    readonly CompressedTexture2D: readonly ["CompressedTexture2D", "Texture2D", "Resource", "Object"];
    readonly PackedScene: readonly ["PackedScene", "Resource", "Object"];
    readonly Material: readonly ["Material", "Resource", "Object"];
    readonly StandardMaterial3D: readonly ["StandardMaterial3D", "Material", "Resource", "Object"];
    readonly ResourceLoader: readonly ["ResourceLoader", "Object"];
    readonly Engine: readonly ["Engine", "Object"];
    readonly ProjectSettings: readonly ["ProjectSettings", "Object"];
    readonly Input: readonly ["Input", "Object"];
    readonly Time: readonly ["Time", "Object"];
};
export declare const GODOT_GENERATED_CLASS_REGISTRY: {
    readonly Object: typeof ObjectApi;
    readonly Node: typeof NodeApi;
    readonly Node3D: typeof Node3DApi;
    readonly Camera3D: typeof Camera3DApi;
    readonly MeshInstance3D: typeof MeshInstance3DApi;
    readonly PhysicsBody3D: typeof PhysicsBody3DApi;
    readonly RigidBody3D: typeof RigidBody3DApi;
    readonly CharacterBody3D: typeof CharacterBody3DApi;
    readonly RayCast3D: typeof RayCast3DApi;
    readonly Area3D: typeof Area3DApi;
    readonly AnimationPlayer: typeof AnimationPlayerApi;
    readonly AudioStreamPlayer: typeof AudioStreamPlayerApi;
    readonly Timer: typeof TimerApi;
    readonly Control: typeof ControlApi;
    readonly Label: typeof LabelApi;
    readonly Button: typeof ButtonApi;
    readonly ColorRect: typeof ColorRectApi;
    readonly Resource: typeof ResourceApi;
    readonly Texture2D: typeof Texture2DApi;
    readonly CompressedTexture2D: typeof CompressedTexture2DApi;
    readonly PackedScene: typeof PackedSceneApi;
    readonly Material: typeof MaterialApi;
    readonly StandardMaterial3D: typeof StandardMaterial3DApi;
    readonly ResourceLoader: typeof ResourceLoaderApi;
    readonly Engine: typeof EngineApi;
    readonly ProjectSettings: typeof ProjectSettingsApi;
    readonly Input: typeof InputApi;
    readonly Time: typeof TimeApi;
};
export declare const GODOT_GENERATED_SINGLETONS: {
    readonly ResourceLoader: "ResourceLoader";
    readonly Engine: "Engine";
    readonly ProjectSettings: "ProjectSettings";
    readonly Input: "Input";
    readonly Time: "Time";
};
export declare function registerGeneratedGodotClasses(runtime: GodotPapiRuntime): void;
export declare function wrapGeneratedPapiObject<TRef extends ObjectRef = ObjectRef>(runtime: GodotPapiRuntime, value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): TRef;
export declare function wrapGeneratedObjectRef<TRef extends ObjectRef = ObjectRef>(client: GodotApiClient, value: ObjectRef | GodotObjectHandle): TRef;
export declare class GeneratedGodotApi {
    private readonly runtime;
    constructor(runtime: GodotPapiRuntime);
    getNode(path: string): Promise<NodeApi>;
    createNode(): Promise<NodeApi>;
    createNode3D(): Promise<Node3DApi>;
    createCamera3D(): Promise<Camera3DApi>;
    createMeshInstance3D(): Promise<MeshInstance3DApi>;
    createPhysicsBody3D(): Promise<PhysicsBody3DApi>;
    createRigidBody3D(): Promise<RigidBody3DApi>;
    createCharacterBody3D(): Promise<CharacterBody3DApi>;
    createRayCast3D(): Promise<RayCast3DApi>;
    createArea3D(): Promise<Area3DApi>;
    createAnimationPlayer(): Promise<AnimationPlayerApi>;
    createAudioStreamPlayer(): Promise<AudioStreamPlayerApi>;
    createTimer(): Promise<TimerApi>;
    createControl(): Promise<ControlApi>;
    createLabel(): Promise<LabelApi>;
    createButton(): Promise<ButtonApi>;
    createColorRect(): Promise<ColorRectApi>;
    loadResource(resourcePath: string): Promise<ResourceApi>;
    loadTexture2D(resourcePath: string): Promise<Texture2DApi>;
    loadCompressedTexture2D(resourcePath: string): Promise<CompressedTexture2DApi>;
    loadPackedScene(resourcePath: string): Promise<PackedSceneApi>;
    loadMaterial(resourcePath: string): Promise<MaterialApi>;
    loadStandardMaterial3D(resourcePath: string): Promise<StandardMaterial3DApi>;
    getResourceLoader(): Promise<ResourceLoaderApi>;
    getEngine(): Promise<EngineApi>;
    getProjectSettings(): Promise<ProjectSettingsApi>;
    getInput(): Promise<InputApi>;
    getTime(): Promise<TimeApi>;
}
