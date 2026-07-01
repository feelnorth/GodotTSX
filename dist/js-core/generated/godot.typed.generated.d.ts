import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector2, Vector3, Color } from "../godot-typed-api.js";
export declare class Object extends TypedGodotObject {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getInstanceId(): number;
    hasSignal(signal: string): boolean;
    getClass(): string;
    toString(): string;
}
export declare class Node extends Object {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get name(): string;
    set name(value: string);
    getName(): string;
    setName(value: string): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectReady(callbackId: string): void;
    connectTreeExited(callbackId: string): void;
    getNode(path: string): Node;
    addChild(node: Node): void;
    removeChild(node: Node): void;
    queueFree(): void;
}
export declare class Node3D extends Node {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get position(): Vector3;
    set position(value: Vector3);
    getPosition(): Vector3;
    setPosition(value: Vector3): void;
    lookAt(target: Vector3): void;
}
export declare class Camera3D extends Node3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get current(): boolean;
    set current(value: boolean);
    getCurrent(): boolean;
    setCurrent(value: boolean): void;
}
export declare class MeshInstance3D extends Node3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get mesh(): Resource;
    set mesh(value: Resource);
    getMesh(): Resource;
    setMesh(value: Resource): void;
}
export declare class PhysicsBody3D extends Node3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
}
export declare class RigidBody3D extends PhysicsBody3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get mass(): number;
    set mass(value: number);
    getMass(): number;
    setMass(value: number): void;
    get freeze(): boolean;
    set freeze(value: boolean);
    getFreeze(): boolean;
    setFreeze(value: boolean): void;
    get linearVelocity(): Vector3;
    set linearVelocity(value: Vector3);
    getLinearVelocity(): Vector3;
    setLinearVelocity(value: Vector3): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectBodyEntered(callbackId: string): void;
    applyCentralImpulse(impulse: Vector3): void;
}
export declare class CharacterBody3D extends PhysicsBody3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get velocity(): Vector3;
    set velocity(value: Vector3);
    getVelocity(): Vector3;
    setVelocity(value: Vector3): void;
    moveAndSlide(): boolean;
}
export declare class RayCast3D extends Node3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get enabled(): boolean;
    set enabled(value: boolean);
    getEnabled(): boolean;
    setEnabled(value: boolean): void;
    get targetPosition(): Vector3;
    set targetPosition(value: Vector3);
    getTargetPosition(): Vector3;
    setTargetPosition(value: Vector3): void;
    isColliding(): boolean;
    getCollider(): Node3D;
}
export declare class Area3D extends Node3D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get monitoring(): boolean;
    set monitoring(value: boolean);
    getMonitoring(): boolean;
    setMonitoring(value: boolean): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectBodyEntered(callbackId: string): void;
}
export declare class CanvasItem extends Node {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get visible(): boolean;
    set visible(value: boolean);
    getVisible(): boolean;
    setVisible(value: boolean): void;
    get modulate(): Color;
    set modulate(value: Color);
    getModulate(): Color;
    setModulate(value: Color): void;
    show(): void;
    hide(): void;
}
export declare class Control extends CanvasItem {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get position(): Vector2;
    set position(value: Vector2);
    getPosition(): Vector2;
    setPosition(value: Vector2): void;
    get size(): Vector2;
    set size(value: Vector2);
    getSize(): Vector2;
    setSize(value: Vector2): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectGuiInput(callbackId: string): void;
    grabFocus(): void;
}
export declare class Label extends Control {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get text(): string;
    set text(value: string);
    getText(): string;
    setText(value: string): void;
}
export declare class Button extends Control {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get text(): string;
    set text(value: string);
    getText(): string;
    setText(value: string): void;
    get disabled(): boolean;
    set disabled(value: boolean);
    getDisabled(): boolean;
    setDisabled(value: boolean): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectPressed(callbackId: string): void;
}
export declare class Node2D extends CanvasItem {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get position(): Vector2;
    set position(value: Vector2);
    getPosition(): Vector2;
    setPosition(value: Vector2): void;
    get rotation(): number;
    set rotation(value: number);
    getRotation(): number;
    setRotation(value: number): void;
    get scale(): Vector2;
    set scale(value: Vector2);
    getScale(): Vector2;
    setScale(value: Vector2): void;
    lookAt(point: Vector2): void;
}
export declare class Sprite2D extends Node2D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get texture(): Texture2D;
    set texture(value: Texture2D);
    getTexture(): Texture2D;
    setTexture(value: Texture2D): void;
}
export declare class ColorRect extends Control {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get color(): Color;
    set color(value: Color);
    getColor(): Color;
    setColor(value: Color): void;
}
export declare class Resource extends Object {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get resourcePath(): string;
    set resourcePath(value: string);
    getResourcePath(): string;
    setResourcePath(value: string): void;
}
export declare class Texture2D extends Resource {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getWidth(): number;
    getHeight(): number;
}
export declare class CompressedTexture2D extends Texture2D {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
}
export declare class PackedScene extends Resource {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    instantiate(): Node;
}
export declare class Material extends Resource {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
}
export declare class StandardMaterial3D extends Material {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get albedoColor(): Color;
    set albedoColor(value: Color);
    getAlbedoColor(): Color;
    setAlbedoColor(value: Color): void;
}
export declare class ResourceLoader extends Object {
    static readonly typedClassId: number;
    private constructor();
    static load(path: string, typeHint?: string): Resource;
    static exists(path: string, typeHint?: string): boolean;
}
export declare class Engine extends Object {
    static readonly typedClassId: number;
    private constructor();
    static getFramesPerSecond(): number;
}
export declare class ProjectSettings extends Object {
    static readonly typedClassId: number;
    private constructor();
    static getSetting(name: string): GodotVariant;
}
export declare class Input extends Object {
    static readonly typedClassId: number;
    private constructor();
    static getMouseButtonDown(button: number): boolean;
    static getMouseButtonUp(button: number): boolean;
    static getMouseButton(button: number): boolean;
    static getTouchCount(): number;
    static getTouchPosition(index: number): Vector2;
    static getTouchPositions(): GodotVariant;
    static getMousePosition(): Vector2;
    static getKeyDown(keycode: number): boolean;
    static getKeyUp(keycode: number): boolean;
    static isKeyPressed(keycode: number): boolean;
    static isPhysicalKeyPressed(keycode: number): boolean;
    static isActionPressed(action: string): boolean;
    static getVector(negativeX: string, positiveX: string, negativeY: string, positiveY: string): Vector2;
}
export declare class Time extends Object {
    static readonly typedClassId: number;
    private constructor();
    static getTicksMsec(): number;
}
export declare class AnimationPlayer extends Node {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get currentAnimation(): string;
    set currentAnimation(value: string);
    getCurrentAnimation(): string;
    setCurrentAnimation(value: string): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectAnimationFinished(callbackId: string): void;
    play(name?: string): void;
    stop(): void;
    isPlaying(): boolean;
}
export declare class AudioStreamPlayer extends Node {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get stream(): Resource;
    set stream(value: Resource);
    getStream(): Resource;
    setStream(value: Resource): void;
    get volumeDb(): number;
    set volumeDb(value: number);
    getVolumeDb(): number;
    setVolumeDb(value: number): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectFinished(callbackId: string): void;
    play(fromPosition?: number): void;
    stop(): void;
}
export declare class Timer extends Node {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    get waitTime(): number;
    set waitTime(value: number);
    getWaitTime(): number;
    setWaitTime(value: number): void;
    get oneShot(): boolean;
    set oneShot(value: boolean);
    getOneShot(): boolean;
    setOneShot(value: boolean): void;
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectTimeout(callbackId: string): void;
    start(timeSec?: number): void;
    stop(): void;
}
